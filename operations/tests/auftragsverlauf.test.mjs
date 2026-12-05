import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aufbereiten } from '../lib/bestelluebersicht.mjs';
import { auftragsstatusPfad, leseAlle, setzeStatus, setzeBelegvermerke } from '../lib/auftragsstatus.mjs';
import { fortschritt } from '../lib/bestellliste.mjs';
import { WARTE_NACHHAKEN_TAGE, WARTE_PROBLEM_TAGE } from '../lib/lieferanten.mjs';
import {
  auftragsverlaufPfad, leseVerlauf, haengeEreignisAn, zeitleiste, naechsterSchritt, zeitleistenFuerModell, folgebestellung,
  auftragsart, dringendsterSchritt, setzbareSchritte, AuftragsverlaufFehler, gepacktAmFuer,
  NACHFASSEN_NACH_TAGEN, MUSTER_ANGEKOMMEN_ANNAHME_TAGE, ERGEBNIS_KLAEREN_NACH_TAGEN,
  kettelwegText,
} from '../lib/auftragsverlauf.mjs';

// Nur erfundene Daten: Pseudonym-Lieferant A, Testkunden.
const mf = (namespace, key, value) => ({ namespace, key, value });
const tag = n => new Date(Date.UTC(2026, 0, n, 10)).toISOString(); // n-ter Januar 2026, 10 Uhr
const am = n => new Date(Date.UTC(2026, 0, n, 12));

function ware(id, route = 'SUPPLIER_TO_TP') {
  return {
    id: `gid://shopify/LineItem/${id}`, sku: `TEST-A-${id}`, title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 2, currentQuantity: 2, unfulfilledQuantity: 2,
    customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } },
    variant: { id: `gid://shopify/ProductVariant/${id}`, sku: `TEST-A-${id}`, title: 'Natur',
      metafields: { nodes: [mf('einkauf', 'lieferant', 'A'), mf('einkauf', 'artikelnummer', 'A-4711'), mf('einkauf', 'bestelleinheit', 'paket'), mf('einkauf', 'route', route)] },
      lieferant: { nodes: [] }, product: { id: 'gid://shopify/Product/1', handle: 'testdiele', title: 'Testdiele Eiche', metafields: { nodes: [mf('custom', 'qm_pro_paket', '2,2')] }, grosshandel: { nodes: [] } } },
  };
}
function muster(id) {
  return {
    id: `gid://shopify/LineItem/${id}`, sku: `M-TEST-${id}`, title: 'Muster Testteppich', variantTitle: 'Grau', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
    customAttributes: [{ key: 'Produkt', value: 'Testteppich' }], originalUnitPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } },
    variant: { id: `gid://shopify/ProductVariant/9${id}`, sku: `M-TEST-${id}`, title: 'Grau', metafields: { nodes: [] }, lieferant: { nodes: [] },
      product: { id: 'gid://shopify/Product/9', handle: 'muster', title: 'Muster', productType: 'Musterservice', metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
  };
}
function bestellung(nr, zeilen, { kunde = 1, erstellt = 1, erfuellt = 'UNFULFILLED', fulfillments = [], cancelledAt = null } = {}) {
  return {
    id: `gid://shopify/Order/${nr}`, name: `#T${nr}`, createdAt: tag(erstellt), cancelledAt,
    displayFinancialStatus: 'PAID', displayFulfillmentStatus: erfuellt, customAttributes: [], tags: [],
    customer: { id: `gid://shopify/Customer/${kunde}`, displayName: `Testkunde ${kunde}`, email: `testkunde${kunde}@example.invalid` },
    totalPriceSet: { shopMoney: { amount: '20.00', currencyCode: 'EUR' } },
    fulfillments, lineItems: { nodes: zeilen },
  };
}
const modellAus = (...orders) => aufbereiten({ orders }, { jetzt: am(1) });
const einAuftrag = (order) => modellAus(order).auftraege[0];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-verlauf-'));
const zustaende = z => Object.fromEntries(z.verlauf.map(s => [s.schritt, s.zustand]));

function statusBis(auftrag, bis, { ab = 2 } = {}) {
  // Legt den Positionsstatus wie der bestehende Einkauf-Tab an: bestellt (Tag ab), geliefert (+2), raus (+3).
  const dir = tmp(); const file = auftragsstatusPfad(dir);
  const plan = { bestellt: ab, geliefert: ab + 2, raus: ab + 3, erledigt: ab + 4 };
  for (const s of ['bestellt', 'geliefert', 'raus', 'erledigt']) {
    for (const p of auftrag.positionen) setzeStatus(file, { orderId: auftrag.id, lineItemId: p.lineItemId, status: s, actor: 'Mitarbeiter 1', jetzt: new Date(tag(plan[s])) });
    if (s === bis) break;
  }
  return leseAlle(file);
}

test('Auftragsart: nur Muster = Musterstrecke, sonst Warenstrecke', () => {
  assert.equal(auftragsart(einAuftrag(bestellung(1, [muster(1), muster(2)]))), 'muster');
  assert.equal(auftragsart(einAuftrag(bestellung(2, [ware(1)]))), 'ware');
  assert.equal(auftragsart(einAuftrag(bestellung(3, [ware(1), muster(2)]))), 'ware');
  assert.deepEqual(setzbareSchritte('ware'), ['bestellt', 'geliefert', 'kunde_informiert', 'raus', 'erledigt']);
});

test('Musterstrecke ohne Status: angefragt automatisch, naechster Schritt "bei Lieferant bestellen" (wir)', () => {
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const z = zeitleiste(a, { jetzt: am(3) });
  assert.deepEqual(z.verlauf.map(s => s.schritt), ['angefragt', 'bestellt', 'geliefert', 'raus', 'kunde_hat_muster', 'nachgefasst', 'ergebnis']);
  assert.equal(z.verlauf[0].zustand, 'erledigt');
  assert.equal(z.verlauf[0].automatisch, true);
  assert.equal(z.verlauf[0].am, tag(1));
  assert.equal(z.verlauf[1].zustand, 'aktuell');
  assert.equal(z.verlauf[3].label, 'Gelabelt und an Kunden verschickt');
  assert.deepEqual({ wer: z.naechsterSchritt.wer, aktion: z.naechsterSchritt.aktion, stufe: z.naechsterSchritt.stufe, faelligSeitTagen: z.naechsterSchritt.faelligSeitTagen },
    { wer: 'wir', aktion: 'bestellt', stufe: 'faellig', faelligSeitTagen: 2 });
  assert.deepEqual(Object.keys(z.naechsterSchritt).sort(), ['aktion', 'annahme', 'detail', 'faelligSeitTagen', 'knopf', 'rot', 'stufe', 'text', 'wartetSeitTagen', 'wer']);
});

test('Muster beim Lieferanten: warten, ab 7 Tagen nachhaken, ab 14 Tagen Problem (Schwellen aus lieferanten.mjs)', () => {
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const statusAlle = statusBis(a, 'bestellt');
  const bei = t => zeitleiste(a, { statusAlle, jetzt: am(2 + t) }).naechsterSchritt;
  assert.deepEqual([bei(3).wer, bei(3).stufe, bei(3).faelligSeitTagen, bei(3).aktion], ['lieferant', 'warten', null, 'geliefert']);
  assert.equal(bei(WARTE_NACHHAKEN_TAGE - 1).stufe, 'warten');
  assert.equal(bei(WARTE_NACHHAKEN_TAGE).stufe, 'nachhaken');
  assert.equal(bei(WARTE_NACHHAKEN_TAGE).faelligSeitTagen, 0);
  assert.match(bei(WARTE_NACHHAKEN_TAGE).text, /nachhaken/);
  assert.equal(bei(WARTE_PROBLEM_TAGE).stufe, 'problem');
  assert.equal(bei(WARTE_PROBLEM_TAGE).faelligSeitTagen, WARTE_PROBLEM_TAGE - WARTE_NACHHAKEN_TAGE);
});

test('Muster direkt vom Lieferanten (ueber=kunde): kein "bei uns angekommen", warten auf seinen Versand, danach Nachfassen', () => {
  const a = einAuftrag(bestellung(1, [muster(1), muster(2)]));
  const statusAlle = statusBis(a, 'bestellt');
  for (const e of Object.values(statusAlle)) e.ueber = 'kunde';
  const z = zeitleiste(a, { statusAlle, jetzt: am(4) });
  assert.equal(z.direktversand, true);
  assert.deepEqual(z.verlauf.map(s => s.schritt), ['angefragt', 'bestellt', 'raus', 'kunde_hat_muster', 'nachgefasst', 'ergebnis']);
  assert.equal(z.verlauf[2].label, 'Vom Lieferanten direkt an den Kunden verschickt');
  assert.deepEqual([z.naechsterSchritt.wer, z.naechsterSchritt.aktion, z.naechsterSchritt.stufe], ['lieferant', 'raus', 'warten']);
  assert.match(z.naechsterSchritt.text, /direkt an den Kunden/);
  assert.equal(zeitleiste(a, { statusAlle, jetzt: am(2 + WARTE_NACHHAKEN_TAGE) }).naechsterSchritt.stufe, 'nachhaken', 'ohne Versand nach einer Woche nachhaken');

  // Nach "raus" (Versanddialog) laeuft die Musterstrecke weiter wie gewohnt.
  const dir = tmp(); const file = auftragsstatusPfad(dir);
  for (const p of a.positionen) {
    setzeStatus(file, { orderId: a.id, lineItemId: p.lineItemId, status: 'bestellt', ueber: 'kunde', actor: 'Mitarbeiter 1', jetzt: new Date(tag(2)) });
    setzeStatus(file, { orderId: a.id, lineItemId: p.lineItemId, status: 'raus', actor: 'Mitarbeiter 1', jetzt: new Date(tag(5)) });
  }
  const raus = zeitleiste(a, { statusAlle: leseAlle(file), jetzt: am(6) });
  assert.equal(zustaende(raus).raus, 'erledigt');
  assert.equal(zustaende(raus).kunde_hat_muster, 'aktuell');

  // Ohne Vermerk (an uns bestellt) bleibt "angekommen" Pflicht - auch wenn nur ein Muster direkt geht.
  const gemischt = statusBis(a, 'bestellt');
  Object.values(gemischt)[0].ueber = 'kunde';
  assert.deepEqual(zeitleiste(a, { statusAlle: gemischt, jetzt: am(4) }).verlauf.map(s => s.schritt).slice(0, 3), ['angefragt', 'bestellt', 'geliefert']);
});

test('Muster bei uns: labeln und verschicken (wir); wer und wann stehen am erledigten Schritt', () => {
  const a = einAuftrag(bestellung(1, [muster(1), muster(2)]));
  const z = zeitleiste(a, { statusAlle: statusBis(a, 'geliefert'), jetzt: am(5) });
  assert.equal(z.verlauf[2].zustand, 'erledigt');
  assert.equal(z.verlauf[2].von, 'Mitarbeiter 1');
  assert.equal(z.verlauf[2].am, tag(4));
  assert.equal(z.verlauf[2].automatisch, false);
  assert.deepEqual([z.naechsterSchritt.wer, z.naechsterSchritt.aktion, z.naechsterSchritt.stufe], ['wir', 'raus', 'faellig']);
});

test('Umschlag gepackt (#1709): naechster Schritt sagt "zur Post und eintragen", Ablauf bleibt gleich', () => {
  const a = einAuftrag(bestellung(1, [muster(1), muster(2)]));
  const statusAlle = statusBis(a, 'geliefert');
  const ohne = zeitleiste(a, { statusAlle, jetzt: am(8) });
  assert.match(ohne.naechsterSchritt.text, /^Muster labeln und an den Kunden schicken/);
  assert.equal('gepacktAm' in ohne, false);
  const fremd = { [`gid://shopify/Order/99`]: { zeit: tag(5) } };
  assert.equal(gepacktAmFuer(a.id, fremd), null, 'fremder Umschlag');
  const gepackt = { [`gid://shopify/Order/0,${a.id}`]: { zeit: tag(5) }, [a.id]: { zeit: tag(4) }, ...fremd };
  assert.equal(gepacktAmFuer(a.id, gepackt), tag(5), 'neuester Umschlag mit diesem Auftrag');
  const z = zeitleistenFuerModell({ auftraege: [a] }, { statusAlle, gepackt, jetzt: am(8) }).get(a.id);
  assert.equal(z.gepacktAm, tag(5));
  assert.deepEqual(z.verlauf.map(s => [s.schritt, s.zustand]), ohne.verlauf.map(s => [s.schritt, s.zustand]));
  assert.equal(z.naechsterSchritt.text, 'Umschlag gepackt am 05.01. – zur Post bringen und als verschickt eintragen');
  assert.deepEqual([z.naechsterSchritt.wer, z.naechsterSchritt.aktion, z.naechsterSchritt.knopf, z.naechsterSchritt.faelligSeitTagen], ['wir', 'raus', 'Muster sind verschickt…', 3]);
  // Ware kennt keinen Umschlag; ein verschickter Musterauftrag hat einen anderen naechsten Schritt.
  const w = einAuftrag(bestellung(2, [ware(1)]));
  assert.equal('gepacktAm' in zeitleiste(w, { gepacktAm: tag(5), jetzt: am(8) }), false);
  const raus = zeitleiste(a, { statusAlle: statusBis(a, 'raus'), gepacktAm: tag(5), jetzt: am(8) });
  assert.doesNotMatch(raus.naechsterSchritt?.text || '', /Umschlag gepackt/);
});

test('Teilweise bestellt: Schritt bleibt offen und nennt den Teilstand', () => {
  const a = einAuftrag(bestellung(1, [muster(1), muster(2)]));
  const dir = tmp(); const file = auftragsstatusPfad(dir);
  setzeStatus(file, { orderId: a.id, lineItemId: a.positionen[0].lineItemId, status: 'bestellt', actor: 'Mitarbeiter 1', jetzt: new Date(tag(2)) });
  const z = zeitleiste(a, { statusAlle: leseAlle(file), jetzt: am(3) });
  assert.equal(z.verlauf[1].zustand, 'aktuell');
  assert.deepEqual(z.verlauf[1].teil, { erledigt: 1, gesamt: 2 });
  assert.equal(z.naechsterSchritt.aktion, 'bestellt');
  assert.match(z.naechsterSchritt.text, /1 von 2/);
});

test('Auftragsbestaetigung: was sie zur Lieferung sagt, steht am Schritt "bestellt" - nur solange die Ware beim Lieferanten ist', () => {
  const a = einAuftrag(bestellung(1, [ware(1, 'DROPSHIP'), ware(2, 'DROPSHIP')]));
  const dir = tmp(); const file = auftragsstatusPfad(dir);
  const [p1, p2] = a.positionen;
  const ab = (p, extra = {}) => ({ orderId: a.id, lineItemId: p.lineItemId, art: 'ab', belegId: 'b1', datum: tag(5), menge: null, grund: 'Test', ...extra });
  const angaben = { kw: { woche: 4, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } };
  const bestelltSchritt = () => zeitleiste(a, { statusAlle: leseAlle(file), jetzt: am(6) }).verlauf.find(s => s.schritt === 'bestellt');

  // Erst eine Position bestellt, die AB ist schon da: der Hinweis steht am Schritt, obwohl er noch "aktuell" ist.
  setzeStatus(file, { orderId: a.id, lineItemId: p1.lineItemId, status: 'bestellt', ueber: 'kunde', actor: 'Mitarbeiter 1', jetzt: new Date(tag(2)) });
  setzeBelegvermerke(file, [ab(p1, { liefertermin: '2026-01-23', angaben })], { jetzt: new Date(tag(5)) });
  assert.deepEqual([bestelltSchritt().zustand, bestelltSchritt().hinweis], ['aktuell', 'Laut Auftragsbestätigung vom 05.01.: Versand ab Werk ca. Ende KW 4 (bis 23.01.) · UPS Standard']);

  // Beide bestellt, zweite AB mit anderem Termin: je Artikel eine Angabe.
  setzeStatus(file, { orderId: a.id, lineItemId: p2.lineItemId, status: 'bestellt', ueber: 'kunde', actor: 'Mitarbeiter 1', jetzt: new Date(tag(2)) });
  setzeBelegvermerke(file, [ab(p2, { belegId: 'b2', liefertermin: '2026-01-30' })], { jetzt: new Date(tag(5)) });
  const beide = bestelltSchritt();
  assert.equal(beide.zustand, 'erledigt');
  assert.match(beide.hinweis, /^Testdiele Eiche: Laut Auftragsbestätigung vom 05\.01\.: Versand ab Werk ca\. Ende KW 4 .* · Testdiele Eiche: Laut Auftragsbestätigung vom 05\.01\.: Liefertermin 30\.01\.2026$/);
  assert.equal(leseAlle(file)[`${a.id}::${p1.lineItemId}`].beschaffung, undefined, 'der Hinweis bestaetigt nichts');

  // Ware ist raus: die Angabe der AB ist erledigt und steht nicht mehr da.
  for (const p of a.positionen) setzeStatus(file, { orderId: a.id, lineItemId: p.lineItemId, status: 'raus', actor: 'Mitarbeiter 1', jetzt: new Date(tag(6)) });
  assert.equal(bestelltSchritt().hinweis, undefined);
});

test('Versandzeit wird nie zum Empfangsnachweis; faellige Nachfrage verlinkt den bestehenden Ablauf', () => {
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const statusAlle = statusBis(a, 'raus'); // verschickt am 5.
  const frueh = zeitleiste(a, { statusAlle, jetzt: am(5 + MUSTER_ANGEKOMMEN_ANNAHME_TAGE - 1) });
  assert.deepEqual([frueh.naechsterSchritt.wer, frueh.naechsterSchritt.stufe, frueh.naechsterSchritt.annahme], ['kunde', 'warten', false]);
  const spaet = zeitleiste(a, { statusAlle, jetzt: am(5 + 20) });
  assert.equal(zustaende(spaet).kunde_hat_muster, 'aktuell', 'auch nach 20 Tagen nicht automatisch gesetzt');
  assert.deepEqual([spaet.naechsterSchritt.wer, spaet.naechsterSchritt.aktion, spaet.naechsterSchritt.stufe, spaet.naechsterSchritt.annahme], ['wir', null, 'faellig', false]);
  assert.equal(zustaende(spaet).nachgefasst, 'offen');
});

test('Nachfassen verwendet denselben Versandbeginn und dieselbe Frist wie der moderne Ablauf', () => {
  assert.equal(NACHFASSEN_NACH_TAGEN, 4);
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const statusAlle = statusBis(a, 'raus');
  const ereignisse = [{ schritt: 'kunde_hat_muster', am: tag(7), von: 'Mitarbeiter 2' }];
  const frueh = zeitleiste(a, { statusAlle, ereignisse, jetzt: am(8) });
  assert.equal(frueh.naechsterSchritt.stufe, 'warten');
  const faellig = zeitleiste(a, { statusAlle, ereignisse, jetzt: am(9) });
  assert.equal(faellig.naechsterSchritt.href, '#/kunden?tab=anrufe&mn=1');
  assert.equal(faellig.naechsterSchritt.aktion, null, 'keine manuelle Schein-Nachfrage');
  assert.equal(faellig.naechsterSchritt.faelligSeitTagen, 0);
  assert.equal(faellig.verlauf[4].von, 'Mitarbeiter 2');
});

test('Nach erster Nachfrage bleibt die moderne Erinnerung fuehrend; echtes Ergebnis schliesst ab', () => {
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const statusAlle = statusBis(a, 'raus');
  const basis = [{ schritt: 'kunde_hat_muster', am: tag(7), von: 'Mitarbeiter 2' }, { schritt: 'nachgefasst', am: tag(13), von: 'Mitarbeiter 2', notiz: 'überlegt noch' }];
  const wartet = zeitleiste(a, { statusAlle, ereignisse: basis, jetzt: am(15) });
  assert.deepEqual([wartet.naechsterSchritt.wer, wartet.naechsterSchritt.aktion, wartet.naechsterSchritt.stufe], ['kunde', null, 'warten']);
  assert.equal(wartet.verlauf[5].notiz, 'überlegt noch');
  const lang = zeitleiste(a, { statusAlle, ereignisse: basis, jetzt: am(13 + ERGEBNIS_KLAEREN_NACH_TAGEN) });
  assert.deepEqual([lang.naechsterSchritt.wer, lang.naechsterSchritt.stufe], ['wir', 'faellig']);
  const fertig = zeitleiste(a, { statusAlle, ereignisse: [...basis, { schritt: 'kein_interesse', am: tag(16), von: 'Mitarbeiter 2' }], jetzt: am(17) });
  assert.equal(fertig.abgeschlossen, true);
  assert.equal(fertig.naechsterSchritt, null);
  assert.deepEqual([fertig.verlauf.at(-1).ergebnis, fertig.verlauf.at(-1).label, fertig.verlauf.at(-1).zustand], ['kein_interesse', 'Kein Interesse', 'erledigt']);
});

test('Automatisch erkannt: Shopify-Versand = an Kunden verschickt, Zustellung = Kunde hat Muster', () => {
  const sendung = status => [{ status: 'SUCCESS', displayStatus: status, createdAt: tag(4), updatedAt: tag(6), trackingInfo: [{ number: 'TEST123', company: 'Testpost', url: null }] }];
  const unterwegs = einAuftrag(bestellung(1, [muster(1)], { erfuellt: 'FULFILLED', fulfillments: sendung('IN_TRANSIT') }));
  const z = zeitleiste(unterwegs, { jetzt: am(5) });
  assert.deepEqual(zustaende(z), { angefragt: 'erledigt', bestellt: 'uebersprungen', geliefert: 'uebersprungen', raus: 'erledigt', kunde_hat_muster: 'aktuell', nachgefasst: 'offen', ergebnis: 'offen' });
  assert.deepEqual([z.verlauf[3].automatisch, z.verlauf[3].quelle, z.verlauf[3].am, z.verlauf[3].hinweis], [true, 'Shopify-Versand', tag(4), 'Sendung TEST123 (Testpost)']);
  assert.equal(z.naechsterSchritt.wer, 'kunde');

  const zugestellt = einAuftrag(bestellung(1, [muster(1)], { erfuellt: 'FULFILLED', fulfillments: sendung('DELIVERED') }));
  const z2 = zeitleiste(zugestellt, { jetzt: am(8) });
  assert.deepEqual([z2.verlauf[4].zustand, z2.verlauf[4].automatisch, z2.verlauf[4].quelle, z2.verlauf[4].am], ['erledigt', true, 'Sendungsverfolgung', tag(6)]);
  assert.equal(z2.naechsterSchritt.aktion, null);
  assert.equal(z2.naechsterSchritt.href, '#/kunden?tab=anrufe&mn=1');

  // Teilversand ist kein sicherer Beleg, stornierte Sendungen zaehlen nicht.
  const teil = einAuftrag(bestellung(1, [muster(1)], { erfuellt: 'PARTIALLY_FULFILLED', fulfillments: sendung('IN_TRANSIT') }));
  assert.equal(zustaende(zeitleiste(teil, { jetzt: am(5) })).raus, 'offen');
});

test('Automatisch erkannt: spaetere Warenbestellung desselben Kunden = "Kunde hat bestellt"', () => {
  const modell = modellAus(
    bestellung(1, [muster(1)], { kunde: 1, erstellt: 1 }),
    bestellung(2, [muster(2)], { kunde: 1, erstellt: 3 }),      // weitere Musterbestellung zaehlt nicht
    bestellung(3, [ware(3)], { kunde: 1, erstellt: 9 }),
    bestellung(4, [ware(4)], { kunde: 2, erstellt: 5 }),        // anderer Kunde
    bestellung(5, [muster(5)], { kunde: 2, erstellt: 6 }),      // Muster NACH der Ware: kein Ergebnis
  );
  assert.equal(folgebestellung(modell.auftraege[0], modell.auftraege.slice(0, 3)).name, '#T3');
  const zl = zeitleistenFuerModell(modell, { jetzt: am(10) });
  const m1 = zl.get('gid://shopify/Order/1');
  const e = m1.verlauf.at(-1);
  assert.deepEqual([e.zustand, e.automatisch, e.ergebnis, e.quelle, e.folgeOrderName, e.am], ['erledigt', true, 'kunde_hat_bestellt', 'Spätere Bestellung', '#T3', tag(9)]);
  assert.equal(m1.abgeschlossen, false, 'erkannt, aber nicht still abgeschlossen');
  assert.deepEqual([m1.naechsterSchritt.wer, m1.naechsterSchritt.aktion, m1.naechsterSchritt.stufe], ['wir', 'kunde_hat_bestellt', 'faellig']);
  assert.match(m1.naechsterSchritt.text, /#T3/);
  assert.equal(zl.get('gid://shopify/Order/5').verlauf.at(-1).zustand, 'offen');
  assert.equal(zl.get('gid://shopify/Order/3').auftragsart, 'ware');
});

test('Warenstrecke: bestellen -> Lieferant -> an Kunden raus -> abschliessen; Direktversand ohne "Geliefert an uns"', () => {
  const a = einAuftrag(bestellung(1, [ware(1)]));
  const offen = zeitleiste(a, { jetzt: am(2) });
  assert.deepEqual(offen.verlauf.map(s => s.schritt), ['kunde_hat_bestellt', 'bestellt', 'geliefert', 'raus', 'erledigt']);
  assert.deepEqual([offen.naechsterSchritt.wer, offen.naechsterSchritt.aktion], ['wir', 'bestellt']);
  const bestellt = zeitleiste(a, { statusAlle: statusBis(a, 'bestellt'), jetzt: am(2 + 8) });
  assert.deepEqual([bestellt.naechsterSchritt.wer, bestellt.naechsterSchritt.aktion, bestellt.naechsterSchritt.stufe], ['lieferant', 'geliefert', 'nachhaken']);
  const da = zeitleiste(a, { statusAlle: statusBis(a, 'geliefert'), jetzt: am(5) });
  assert.deepEqual([da.naechsterSchritt.wer, da.naechsterSchritt.aktion], ['wir', 'raus']);
  const raus = statusBis(a, 'raus');
  assert.deepEqual([zeitleiste(a, { statusAlle: raus, jetzt: am(6) }).naechsterSchritt.wer, zeitleiste(a, { statusAlle: raus, jetzt: am(6) }).naechsterSchritt.stufe], ['kunde', 'warten']);
  assert.deepEqual([zeitleiste(a, { statusAlle: raus, jetzt: am(13) }).naechsterSchritt.wer, zeitleiste(a, { statusAlle: raus, jetzt: am(13) }).naechsterSchritt.aktion], ['wir', 'erledigt']);
  const fertig = zeitleiste(a, { statusAlle: statusBis(a, 'erledigt'), jetzt: am(9) });
  assert.equal(fertig.abgeschlossen, true);
  assert.equal(fertig.naechsterSchritt, null);

  const direkt = einAuftrag(bestellung(2, [ware(2, 'SUPPLIER_TO_SITE')]));
  const zd = zeitleiste(direkt, { statusAlle: statusBis(direkt, 'bestellt'), jetzt: am(4) });
  assert.deepEqual(zd.verlauf.map(s => s.schritt), ['kunde_hat_bestellt', 'bestellt', 'raus', 'erledigt']);
  assert.deepEqual([zd.naechsterSchritt.wer, zd.naechsterSchritt.aktion], ['lieferant', 'raus']);

  // Direktversand, aber nach der Kettler-Regel ueber unseren Kettler bestellt (#1453): Ware kommt zu uns.
  const kettler = einAuftrag(bestellung(3, [ware(3, 'SUPPLIER_DIRECT')]));
  const st = statusBis(kettler, 'bestellt');
  for (const e of Object.values(st)) e.ueber = 'kettler';
  const zk = zeitleiste(kettler, { statusAlle: st, jetzt: am(4) });
  assert.equal(zk.direktversand, false);
  assert.deepEqual(zk.verlauf.map(s => s.schritt), ['kunde_hat_bestellt', 'bestellt', 'geliefert', 'raus', 'erledigt']);
  assert.deepEqual([zk.naechsterSchritt.wer, zk.naechsterSchritt.aktion], ['lieferant', 'geliefert']);
});

test('Storniert: nichts mehr zu tun', () => {
  const a = modellAus(bestellung(1, [ware(1)], { cancelledAt: tag(2) })).auftraege[0];
  const z = zeitleiste(a, { jetzt: am(5) });
  assert.equal(z.abgeschlossen, true);
  assert.equal(z.naechsterSchritt, null);
});

test('Abwaertskompatibel: Statusdatei im alten Format wird unveraendert gelesen und ergibt denselben Fortschritt', () => {
  const a = einAuftrag(bestellung(1, [ware(1), ware(2)]));
  const m = einAuftrag(bestellung(2, [muster(3)]));
  const dir = tmp(); const file = auftragsstatusPfad(dir);
  // Altes Format, wie es der Einkauf-Tab seit jeher schreibt - inklusive "Ohne Einkauf abschliessen" (erledigt ohne Vorstufen).
  const alt = { version: 1, positionen: {
    [`${a.id}::${a.positionen[0].lineItemId}`]: { orderId: a.id, lineItemId: a.positionen[0].lineItemId, status: 'geliefert', aktualisiertAm: tag(5), aktualisiertVon: 'tester', bestelltAm: tag(2), bestelltVon: 'tester', lieferantBestellnummer: 'AB-1', geliefertAm: tag(5), geliefertVon: 'tester' },
    [`${a.id}::${a.positionen[1].lineItemId}`]: { orderId: a.id, lineItemId: a.positionen[1].lineItemId, status: 'bestellt', aktualisiertAm: tag(3), aktualisiertVon: 'tester', bestelltAm: tag(3), bestelltVon: 'tester' },
    [`${m.id}::${m.positionen[0].lineItemId}`]: { orderId: m.id, lineItemId: m.positionen[0].lineItemId, status: 'erledigt', aktualisiertAm: tag(4), aktualisiertVon: 'tester', erledigtAm: tag(4), erledigtVon: 'tester', erledigtNotiz: 'Ohne Einkauf abgeschlossen' },
  } };
  const roh = JSON.stringify(alt, null, 2);
  fs.writeFileSync(file, roh);
  const statusAlle = leseAlle(file);

  const z = zeitleiste(a, { statusAlle, jetzt: am(6) });
  assert.deepEqual(zustaende(z), { kunde_hat_bestellt: 'erledigt', bestellt: 'erledigt', geliefert: 'aktuell', raus: 'offen', erledigt: 'offen' });
  assert.equal(z.verlauf[1].am, tag(3), 'Datum der Position, die den Schritt zuletzt erreicht hat');
  assert.deepEqual(z.verlauf[2].teil, { erledigt: 1, gesamt: 2 });
  assert.equal(fortschritt(a, statusAlle).stufe, 'bestellt', 'bestehende Auswertung unveraendert');

  const zm = zeitleiste(m, { statusAlle, jetzt: am(30) });
  assert.equal(zm.abgeschlossen, true, 'im alten Modell abgeschlossene Musterbestellung erzeugt keine neue Aufgabe');
  assert.equal(zm.naechsterSchritt, null);
  assert.deepEqual([zm.verlauf.at(-1).ergebnis, zm.verlauf.at(-1).notiz], ['erledigt', 'Ohne Einkauf abgeschlossen']);

  // Ereignisse landen in einer eigenen Datei - die Statusdatei bleibt Byte fuer Byte gleich.
  haengeEreignisAn(auftragsverlaufPfad(dir), { orderId: m.id, schritt: 'notiz', actor: 'Mitarbeiter 1', notiz: 'Test' });
  assert.equal(fs.readFileSync(file, 'utf8'), roh);
  // Und der bestehende Schreibweg funktioniert auf der alten Datei weiter.
  const neu = setzeStatus(file, { orderId: a.id, lineItemId: a.positionen[1].lineItemId, status: 'geliefert', actor: 'tester', jetzt: new Date(tag(6)) });
  assert.equal(neu.bestelltAm, tag(3));
  assert.equal(zeitleiste(a, { statusAlle: leseAlle(file), jetzt: am(6) }).naechsterSchritt.aktion, 'raus');
});

test('Ablage: nur anhaengen, wer und wann je Ereignis, "zurueck" hebt auf statt zu loeschen', () => {
  const dir = tmp(); const file = auftragsverlaufPfad(dir);
  assert.deepEqual(leseVerlauf(file), {});
  haengeEreignisAn(file, { orderId: 'o1', schritt: 'kunde_hat_muster', actor: 'Mitarbeiter 1', jetzt: new Date(tag(7)) });
  haengeEreignisAn(file, { orderId: 'o1', schritt: 'notiz', actor: 'Mitarbeiter 2', notiz: 'Kunde ist bis Freitag im Urlaub', jetzt: new Date(tag(8)) });
  haengeEreignisAn(file, { orderId: 'o1', schritt: 'zurueck', bezug: 'kunde_hat_muster', actor: 'Mitarbeiter 1', jetzt: new Date(tag(9)) });
  const e = leseVerlauf(file).o1.ereignisse;
  assert.deepEqual(e.map(x => [x.schritt, x.von, x.am]), [['kunde_hat_muster', 'Mitarbeiter 1', tag(7)], ['notiz', 'Mitarbeiter 2', tag(8)], ['zurueck', 'Mitarbeiter 1', tag(9)]]);
  assert.ok(!fs.readdirSync(dir).some(f => f.endsWith('.tmp')));

  const a = einAuftrag(bestellung(1, [muster(1)]));
  const z = zeitleiste(a, { statusAlle: statusBis(a, 'raus'), ereignisse: e, jetzt: am(9) });
  assert.equal(zustaende(z).kunde_hat_muster, 'aktuell', 'zurueckgenommen');
  assert.deepEqual(z.verlaufNotizen, [{ am: tag(8), von: 'Mitarbeiter 2', text: 'Kunde ist bis Freitag im Urlaub' }]);

  assert.throws(() => haengeEreignisAn(file, { orderId: 'o1', schritt: 'bestellt', actor: 'x' }), AuftragsverlaufFehler);
  assert.throws(() => haengeEreignisAn(file, { orderId: 'o1', schritt: 'notiz', actor: 'x', notiz: '  ' }), AuftragsverlaufFehler);
  assert.throws(() => haengeEreignisAn(file, { orderId: 'o1', schritt: 'nachgefasst' }), AuftragsverlaufFehler);
  assert.throws(() => haengeEreignisAn(file, { orderId: '', schritt: 'nachgefasst', actor: 'x' }), AuftragsverlaufFehler);
  fs.writeFileSync(file, '{kaputt');
  assert.deepEqual(leseVerlauf(file), {});
});

test('naechsterSchritt ist rein und waehlbar: dringendster Schritt ueber mehrere Auftraege', () => {
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const statusAlle = statusBis(a, 'bestellt');
  const z = zeitleiste(a, { statusAlle, jetzt: am(20) });
  const { naechsterSchritt: n, ...stand } = z;
  assert.deepEqual(naechsterSchritt(stand, { auftrag: a, jetzt: am(20) }), n);
  assert.deepEqual(naechsterSchritt(stand, { auftrag: a, jetzt: am(20) }), n, 'zweiter Aufruf, gleiches Ergebnis');
  assert.equal(naechsterSchritt({ ...stand, abgeschlossen: true }), null);
  const warten = { stufe: 'warten', faelligSeitTagen: null, wartetSeitTagen: 3 };
  const faellig = { stufe: 'faellig', faelligSeitTagen: 2 };
  assert.equal(dringendsterSchritt([warten, null, faellig, n]), n);
  assert.equal(n.stufe, 'problem');
  assert.equal(dringendsterSchritt([warten, faellig]), faellig);
  assert.equal(dringendsterSchritt([]), null);
});

test('Muster nicht verfuegbar: Ergebnis-Schritt mit Pflichtnotiz, schliesst ab (Stufe erledigt), auch ganz am Anfang', () => {
  const a = einAuftrag(bestellung(1, [muster(1), muster(2)]));
  assert.ok(setzbareSchritte('muster').includes('muster_nicht_verfuegbar'));
  assert.ok(!setzbareSchritte('ware').includes('muster_nicht_verfuegbar'));
  // Noch nichts beim Lieferanten bestellt: Musterstrecke steht auf "bestellen".
  const offen = zeitleiste(a, { jetzt: am(2) });
  assert.equal(offen.naechsterSchritt.aktion, 'bestellt');
  // Ohne Notiz lehnt die Ablage ab - die Notiz nennt die Farben.
  const file = auftragsverlaufPfad(tmp());
  assert.throws(() => haengeEreignisAn(file, { orderId: a.id, schritt: 'muster_nicht_verfuegbar', actor: 'Mitarbeiter 1', notiz: '  ' }), e => e instanceof AuftragsverlaufFehler && /Farben/.test(e.message));
  const ev = haengeEreignisAn(file, { orderId: a.id, schritt: 'muster_nicht_verfuegbar', actor: 'Mitarbeiter 1', notiz: 'Nicht verfügbar: Testteppich: Grau', jetzt: new Date(tag(3)) });
  const z = zeitleiste(a, { ereignisse: leseVerlauf(file)[a.id].ereignisse, jetzt: am(4) });
  assert.equal(z.abgeschlossen, true);
  assert.equal(z.naechsterSchritt, null, 'faellt aus "Muster bestellen"/"nachhaken" - kein naechster Schritt');
  const ergebnis = z.verlauf.at(-1);
  assert.deepEqual([ergebnis.ergebnis, ergebnis.label, ergebnis.zustand, ergebnis.von, ergebnis.am, ergebnis.notiz],
    ['muster_nicht_verfuegbar', 'Muster nicht verfügbar – Kunde informiert', 'erledigt', 'Mitarbeiter 1', ev.am, 'Nicht verfügbar: Testteppich: Grau']);
  // Zuruecknehmen oeffnet den Auftrag wieder.
  haengeEreignisAn(file, { orderId: a.id, schritt: 'zurueck', bezug: 'muster_nicht_verfuegbar', actor: 'Mitarbeiter 1', jetzt: new Date(tag(4)) });
  assert.equal(zeitleiste(a, { ereignisse: leseVerlauf(file)[a.id].ereignisse, jetzt: am(4) }).abgeschlossen, false);
});

test('Muster nicht verfuegbar: beim Lieferanten bestellt und seit 14 Tagen nicht da -> nach dem Ergebnis kein Nachhaken mehr', () => {
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const statusAlle = statusBis(a, 'bestellt');
  const vorher = zeitleiste(a, { statusAlle, jetzt: am(2 + WARTE_PROBLEM_TAGE) });
  assert.equal(vorher.naechsterSchritt.stufe, 'problem');
  const nachher = zeitleiste(a, { statusAlle, ereignisse: [{ schritt: 'muster_nicht_verfuegbar', am: tag(10), von: 'Mitarbeiter 2', notiz: 'Grau' }], jetzt: am(2 + WARTE_PROBLEM_TAGE) });
  assert.equal(nachher.abgeschlossen, true);
  assert.equal(nachher.naechsterSchritt, null);
  assert.equal(dringendsterSchritt([vorher.naechsterSchritt, nachher.naechsterSchritt]), vorher.naechsterSchritt);
});


test('Eigenbestand: Postversand fuehrt nur zum Versanddialog, persoenliche Uebergabe darf Empfang bestaetigen', () => {
  for (const [herkunft, aktion] of [['eigen_versand', 'raus'], ['eigen_vorbei', 'kunde_hat_muster']]) {
    const a = einAuftrag(bestellung(1, [muster(1)]));
    a.positionen[0].musterHerkunft = herkunft;
    const z = zeitleiste(a, { jetzt: am(2) });
    assert.equal(z.naechsterSchritt.aktion, aktion);
    assert.equal(z.verlauf.find(s => s.schritt === 'kunde_hat_muster').zustand, 'offen');
  }
});

test('kettelwegText: nur bei gekettelter, bestellter Ware und nie geraten', () => {
  const p = { route: 'SUPPLIER_DIRECT', ausfuehrung: ['Fertigmaß: 250 × 220 cm', 'Einfassung: Gekettelt'] };
  assert.equal(kettelwegText(p, { status: 'bestellt', ueber: 'kettler' }), 'Unser Kettler');
  assert.equal(kettelwegText(p, { status: 'bestellt', ueber: 'kunde' }), 'Lieferant, direkt an den Kunden');
  assert.equal(kettelwegText(p, { status: 'bestellt' }), 'Nicht vermerkt, bitte klären', 'ohne Vermerk ist der Weg nicht belegt');
  assert.equal(kettelwegText(p, null), null, 'vor der Bestellung ist noch nichts entschieden');
  assert.equal(kettelwegText(p, { status: null, ueber: 'kettler' }), null, 'nach Rueckgaengig zaehlt der alte Vermerk nicht');
  assert.equal(kettelwegText({ ...p, route: 'SUPPLIER_TO_TP' }, { status: 'bestellt' }), null);
  assert.equal(kettelwegText({ ...p, ausfuehrung: ['Einfassung: ohne Einfassung'] }, { status: 'bestellt' }), null);
});

test('zeitleiste: mitgekaufter Kettelservice stoert den Direktversand nicht', () => {
  const auftrag = { id: 'gid://shopify/Order/1', datum: '2026-01-01T10:00:00Z', auftragsart: 'ware', positionen: [
    { lineItemId: 'gid://shopify/LineItem/1', route: 'SUPPLIER_DIRECT', menge: 1, ausfuehrung: ['Einfassung: Gekettelt'] },
    { lineItemId: 'gid://shopify/LineItem/2', route: 'UNGEKLAERT', eigenleistung: true, menge: 0, ausfuehrung: [] },
  ] };
  assert.equal(zeitleiste(auftrag).direktversand, true);
  const statusAlle = { 'gid://shopify/Order/1::gid://shopify/LineItem/1': { status: 'bestellt', ueber: 'kettler' } };
  assert.equal(zeitleiste(auftrag, { statusAlle }).direktversand, false);
});

// Gemischte Lieferwege (#1995) - erfundene Kennungen, Lagerware als TEST-LAGER-1.
const WEG_ID = 'gid://test/Order/WEG-1';
const wegAuftrag = positionen => ({ id: WEG_ID, datum: '2026-11-01T09:00:00Z', auftragsart: 'ware', positionen });
const lagerPos = { lineItemId: 'l1', sku: 'TEST-LAGER-1', route: 'SUPPLIER_TO_TP', menge: 1, lagerware: true };
const direktPos = { lineItemId: 'd1', sku: 'TEST-WARE-1', route: 'SUPPLIER_TO_TP', menge: 1 };
const wegStatus = eintraege => Object.fromEntries(Object.entries(eintraege).map(([id, e]) => [`${WEG_ID}::${id}`, e]));
const JETZT_WEG = new Date('2026-11-06T12:00:00Z');

test('#1119: Direktware bestellt, Lagerware offen - nie "Lieferant liefert die Ware an uns", Lagerware wird nicht bestellt', () => {
  const statusAlle = wegStatus({ d1: { status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-11-02T09:00:00Z' }, l1: { status: 'bestellt', bestelltAm: '2026-11-02T09:00:00Z' } });
  const z = zeitleiste(wegAuftrag([lagerPos, direktPos]), { statusAlle, jetzt: JETZT_WEG });
  assert.equal(z.direktversand, false);
  assert.deepEqual(z.wege, { lager: 1, direkt: 1, gesamt: 2, direktOffen: 1, zuschneiden: 1, zuUnsUnterwegs: 0, vonUnsRaus: 0 });
  assert.equal(z.naechsterSchritt.wer, 'wir');
  assert.equal(z.naechsterSchritt.text, 'Hersteller liefert direkt · 1 Position von uns zuschneiden und abschicken');
  assert.doesNotMatch(JSON.stringify(z.naechsterSchritt), /liefert die Ware an uns/);
  // Noch nichts bestellt: bestellt wird nur die Direktware, die Lagerware steht im Hinweis.
  const neu = zeitleiste(wegAuftrag([lagerPos, direktPos]), { jetzt: JETZT_WEG }).naechsterSchritt;
  assert.equal(neu.text, 'Ware beim Lieferanten bestellen');
  assert.match(neu.detail, /1 Position von uns aus eigenem Lager – nicht bestellen/);
});

test('#1119 nach dem Zuschnitt: "1 Position von uns verschicken"; ist sie raus, wartet nur noch der Hersteller', () => {
  const zugeschnitten = { status: 'geliefert', ueber: 'lager', geliefertAm: '2026-11-05T09:00:00Z', selbstversand: { zugeschnitten: { am: '2026-11-05T09:00:00Z', von: 'test', vorher: null } } };
  const bestellt = { status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-11-02T09:00:00Z' };
  const beide = zeitleiste(wegAuftrag([lagerPos, direktPos]), { statusAlle: wegStatus({ l1: zugeschnitten, d1: bestellt }), jetzt: JETZT_WEG });
  assert.equal(beide.naechsterSchritt.text, 'Hersteller liefert direkt · 1 Position von uns verschicken');
  assert.equal(beide.naechsterSchritt.aktion, 'raus');
  // B5: an uns wurde nichts geliefert - der Schritt heisst wie der Zuschnitt.
  assert.deepEqual(beide.verlauf.map(s => s.label), ['Kunde hat bestellt', 'Ware beim Lieferanten bestellt', 'Aus eigenem Lager zugeschnitten', 'An Kunden raus', 'Erledigt']);
  const nurHersteller = zeitleiste(wegAuftrag([lagerPos, direktPos]), { statusAlle: wegStatus({ l1: { ...zugeschnitten, status: 'raus' }, d1: bestellt }), jetzt: JETZT_WEG });
  assert.equal(nurHersteller.naechsterSchritt.wer, 'lieferant');
  assert.equal(nurHersteller.naechsterSchritt.text, 'Hersteller liefert direkt an den Kunden (1 von 2 Artikeln schon)');
});

test('nur Lagerware: kein Bestellschritt, "Aus eigenem Lager zugeschnitten" statt "Geliefert an uns"', () => {
  const offen = zeitleiste(wegAuftrag([lagerPos]), { jetzt: JETZT_WEG });
  assert.deepEqual(offen.verlauf.map(s => s.label), ['Kunde hat bestellt', 'Aus eigenem Lager zugeschnitten', 'An Kunden raus', 'Erledigt']);
  assert.equal(offen.naechsterSchritt.text, 'Aus eigenem Lager zuschneiden und abschicken');
  assert.equal(offen.naechsterSchritt.wer, 'wir');
  const da = zeitleiste(wegAuftrag([lagerPos]), { statusAlle: wegStatus({ l1: { status: 'geliefert', ueber: 'lager', geliefertAm: '2026-11-05T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.equal(da.naechsterSchritt.text, 'Ware an den Kunden übergeben oder verschicken');
});

test('Kettler-Weg mit Abholort: der naechste Schritt nennt die Abholung, ohne Abholort bleibt er wie bisher', () => {
  const ORT = 'Niederlassung Musterstadt';
  const teppich = { lineItemId: 'k1', sku: 'TEST-WARE-2', route: 'SUPPLIER_DIRECT', menge: 1, ausfuehrung: ['Einfassung: Gekettelt'] };
  const bestellt = extra => ({ status: 'bestellt', ueber: 'kettler', bestelltAm: '2026-11-05T09:00:00Z', ...extra });
  const mit = zeitleiste(wegAuftrag([teppich]), { statusAlle: wegStatus({ k1: bestellt({ abholort: ORT }) }), jetzt: JETZT_WEG });
  assert.deepEqual(mit.abholung, { ort: ORT, alle: true });
  assert.equal(mit.naechsterSchritt.text, `Lieferant stellt die Ware zur Abholung bereit (${ORT}) – abholen und zum Kettler bringen`);
  assert.deepEqual([mit.naechsterSchritt.wer, mit.naechsterSchritt.aktion, mit.naechsterSchritt.stufe], ['lieferant', 'geliefert', 'warten']);
  // Ohne Abholort liefert der Lieferant an den Kettler - Text und Felder wie vor dem 05.12.
  const ohne = zeitleiste(wegAuftrag([teppich]), { statusAlle: wegStatus({ k1: bestellt() }), jetzt: JETZT_WEG });
  assert.equal(ohne.abholung, undefined);
  assert.equal(ohne.naechsterSchritt.text, 'Lieferant liefert die Ware an uns');
  // Nur ein Teil wird abgeholt, der Rest kommt zu uns.
  const beides = zeitleiste(wegAuftrag([teppich, direktPos]), { statusAlle: wegStatus({ k1: bestellt({ abholort: ORT }), d1: { status: 'bestellt', ueber: 'laden', bestelltAm: '2026-11-05T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.deepEqual(beides.abholung, { ort: ORT, alle: false });
  assert.match(beides.naechsterSchritt.text, /^Lieferant stellt einen Teil der Ware zur Abholung bereit \(Niederlassung Musterstadt\) – abholen und zum Kettler bringen/);
  // Beim Kettler abgeholt ("geliefert"): die Abholung beim Lieferanten ist erledigt.
  const fertig = zeitleiste(wegAuftrag([teppich]), { statusAlle: wegStatus({ k1: { ...bestellt({ abholort: ORT }), status: 'geliefert', geliefertAm: '2026-11-06T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.equal(fertig.abholung, undefined);
  assert.doesNotMatch(fertig.naechsterSchritt.text, /Abholung bereit/);
  // Ein stehen gebliebener Abholort an Ware, die doch zu uns kommt, zaehlt nicht.
  const laden = zeitleiste(wegAuftrag([teppich]), { statusAlle: wegStatus({ k1: bestellt({ ueber: 'laden', abholort: ORT }) }), jetzt: JETZT_WEG });
  assert.equal(laden.abholung, undefined);
  // Wartet es zu lange, geht das Nachhaken vor - wie bei jeder Bestellung.
  const spaet = zeitleiste(wegAuftrag([teppich]), { statusAlle: wegStatus({ k1: bestellt({ abholort: ORT, bestelltAm: '2026-10-20T09:00:00Z' }) }), jetzt: JETZT_WEG });
  assert.match(spaet.naechsterSchritt.text, /nachhaken|Problem/);
});

test('#1078 und reine Auftraege unveraendert: Direktware per Vermerk ohne "bei uns", Ware an uns wie bisher', () => {
  const direkt = zeitleiste(wegAuftrag([direktPos]), { statusAlle: wegStatus({ d1: { status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-11-02T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.equal(direkt.direktversand, true, 'Vermerk "direkt an Kunden" schlaegt die Stammroute "an uns"');
  assert.equal(direkt.wege, undefined);
  assert.equal(direkt.naechsterSchritt.text, 'Lieferant liefert direkt an den Kunden');
  const anUns = zeitleiste(wegAuftrag([direktPos]), { statusAlle: wegStatus({ d1: { status: 'bestellt', bestelltAm: '2026-11-02T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.equal(anUns.naechsterSchritt.text, 'Lieferant liefert die Ware an uns');
});

test('E4: echte Lage #1104 - Unterlage vor der Regel geliefert, Teppich unterwegs, Kettelservice: "1 Position von uns verschicken"', () => {
  const kettel = { lineItemId: 'k1', titel: 'Kettelservice', eigenleistung: true, menge: 1 };
  const statusAlle = wegStatus({
    l1: { status: 'geliefert', bestelltAm: '2026-11-03T09:00:00Z', geliefertAm: '2026-11-05T09:00:00Z' },
    d1: { status: 'bestellt', bestelltAm: '2026-11-03T09:00:00Z' },
    k1: { status: 'bestellt', bestelltAm: '2026-11-03T09:00:00Z' },
  });
  const z = zeitleiste(wegAuftrag([direktPos, kettel, lagerPos]), { statusAlle, jetzt: JETZT_WEG });
  assert.equal(z.naechsterSchritt.text, 'Lieferant liefert die Ware an uns (1 von 2 Artikeln schon) · 1 Position von uns verschicken');
  assert.equal(z.naechsterSchritt.aktion, 'geliefert');
  assert.equal(z.wege.vonUnsRaus, 1);
});

test('E4: Lagerware zaehlt nie als "vom Lieferanten an uns geliefert"', () => {
  const zugeschnitten = { status: 'geliefert', ueber: 'lager', geliefertAm: '2026-11-05T09:00:00Z', selbstversand: { zugeschnitten: { am: '2026-11-05T09:00:00Z', von: 'test', vorher: null } } };
  const z = zeitleiste(wegAuftrag([lagerPos, direktPos]), { statusAlle: wegStatus({ l1: zugeschnitten, d1: { status: 'bestellt', ueber: 'laden', bestelltAm: '2026-11-02T09:00:00Z' } }), jetzt: JETZT_WEG });
  const geliefert = z.verlauf.find(s => s.schritt === 'geliefert');
  assert.equal(geliefert.label, 'Geliefert an uns');
  assert.equal(geliefert.teil, null, 'kein "1 von 2 schon" - die Lagerware kam nicht vom Lieferanten');
  assert.equal(z.naechsterSchritt.text, 'Lieferant liefert die Ware an uns · 1 Position von uns verschicken');
  // G1: Lagerware noch offen, Ware ueber uns bestellt - der Knopf "Ware ist angekommen" meint nur die Ware.
  const offen = zeitleiste(wegAuftrag([lagerPos, direktPos]), { statusAlle: wegStatus({ d1: { status: 'bestellt', ueber: 'laden', bestelltAm: '2026-11-02T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.equal(offen.naechsterSchritt.text, 'Lieferant liefert die Ware an uns · 1 Position von uns zuschneiden');
  // Ware vom Lieferanten da und raus, Lagerware noch nicht geschnitten: kein Versand-Dialog, sondern "Von uns abschicken".
  const nurZuschnitt = zeitleiste(wegAuftrag([lagerPos, direktPos]), { statusAlle: wegStatus({ d1: { status: 'raus', ueber: 'laden', bestelltAm: '2026-11-02T09:00:00Z', geliefertAm: '2026-11-03T09:00:00Z', rausAm: '2026-11-04T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.equal(nurZuschnitt.naechsterSchritt.text, '1 Position von uns zuschneiden und abschicken');
  assert.equal(nurZuschnitt.naechsterSchritt.aktion, null);
  assert.equal(nurZuschnitt.naechsterSchritt.href, '#/heute');
  // Ware da, Lagerware noch offen: verschicken mit Hinweis auf den Zuschnitt.
  const beides = zeitleiste(wegAuftrag([lagerPos, direktPos]), { statusAlle: wegStatus({ d1: { status: 'geliefert', ueber: 'laden', bestelltAm: '2026-11-02T09:00:00Z', geliefertAm: '2026-11-03T09:00:00Z' } }), jetzt: JETZT_WEG });
  assert.equal(beides.naechsterSchritt.text, 'Ware an den Kunden übergeben oder verschicken · 1 Position von uns zuschneiden');
});

test('reine Auftraege ohne Teillieferung bleiben unveraendert (keine wege)', () => {
  const zwei = [direktPos, { ...direktPos, lineItemId: 'd2' }];
  const bestellt = { status: 'bestellt', bestelltAm: '2026-11-02T09:00:00Z' };
  const z = zeitleiste(wegAuftrag(zwei), { statusAlle: wegStatus({ d1: bestellt, d2: bestellt }), jetzt: JETZT_WEG });
  assert.equal(z.wege, undefined);
  assert.equal(z.naechsterSchritt.text, 'Lieferant liefert die Ware an uns');
  const da = { status: 'geliefert', bestelltAm: '2026-11-02T09:00:00Z', geliefertAm: '2026-11-04T09:00:00Z' };
  const alle = zeitleiste(wegAuftrag(zwei), { statusAlle: wegStatus({ d1: da, d2: da }), jetzt: JETZT_WEG });
  assert.equal(alle.wege, undefined);
  assert.equal(alle.naechsterSchritt.text, 'Ware an den Kunden übergeben oder verschicken');
});

// --- Gesperrte Muster und rot (#1996, 06.11.2026) ---
test('Gesperrtes Muster: "Muster kommt nicht – Kunde informieren" vor "bestellen" und vor dem Lieferanten, rot', () => {
  const a = einAuftrag(bestellung(1, [muster(1), muster(2)]));
  const [m1, m2] = a.positionen.map(p => p.lineItemId);
  // Beide seit 15 Tagen bestellt.
  const statusAlle = statusBis(a, 'bestellt');
  const ohne = zeitleiste(a, { statusAlle, jetzt: am(17) }).naechsterSchritt;
  assert.match(ohne.text, /^Problem: Muster seit 15 Tagen bestellt/);
  assert.equal(ohne.rot, true, 'ab 14 Tagen beim Lieferanten: rot');
  // m2 gesperrt, m1 echt im Verzug (Review 06.11.2026, E5): der Verzug bleibt sichtbar - beim Lieferanten
  // muss nachgefragt werden -, der Hinweis auf das gesperrte Muster kommt dazu.
  const n = zeitleiste(a, { statusAlle, gesperrt: [m2], jetzt: am(17) }).naechsterSchritt;
  assert.deepEqual([n.wer, n.text, n.rot], ['lieferant', 'Problem: Muster seit 15 Tagen bestellt und nicht da · 1 Muster kommt nicht – Kunde informieren', true]);
  // m1 schon da, m2 (bestellt) gesperrt: m1 kann raus, der Hinweis steht dabei.
  const halb = { ...statusAlle, [`${a.id}::${m1}`]: { ...statusAlle[`${a.id}::${m1}`], status: 'geliefert', geliefertAm: tag(5) } };
  const teil = zeitleiste(a, { statusAlle: halb, gesperrt: [m2], jetzt: am(17) }).naechsterSchritt;
  assert.deepEqual([teil.wer, teil.text, teil.rot], ['wir', 'Muster labeln und an den Kunden schicken · 1 Muster kommt nicht – Kunde informieren', true]);
  // Alle fehlenden Muster gesperrt (beide bestellt): dann ersetzt "kommt nicht" den Schritt.
  const ersetzt = zeitleiste(a, { statusAlle, gesperrt: [m1, m2], jetzt: am(17) }).naechsterSchritt;
  assert.deepEqual([ersetzt.wer, ersetzt.text, ersetzt.rot, ersetzt.href], ['wir', 'Muster kommt nicht – Kunde informieren (2 von 2 Mustern)', true, '#/kunden?tab=muster&mpbereich=klaeren']);
  // Noch nichts bestellt: nie "Muster beim Lieferanten bestellen".
  const offen = zeitleiste(a, { statusAlle: {}, gesperrt: new Set([m1, m2]), jetzt: am(3) }).naechsterSchritt;
  assert.equal(offen.text, 'Muster kommt nicht – Kunde informieren (2 von 2 Mustern)');
  // Ist das gesperrte Muster doch angekommen, laeuft alles normal.
  const da = zeitleiste(a, { statusAlle: statusBis(a, 'geliefert'), gesperrt: [m2], jetzt: am(5) }).naechsterSchritt;
  assert.match(da.text, /^Muster labeln und an den Kunden schicken/);
  assert.equal(da.rot, false, 'Routine: nicht rot');
  // Ohne Sperrliste unveraendert.
  assert.equal(zeitleiste(a, { statusAlle: {}, jetzt: am(3) }).naechsterSchritt.text, 'Muster beim Lieferanten bestellen');
});

test('Automatisch erkannt: Ware mit anderer E-Mail, aber gleichem Namen und gleicher PLZ', () => {
  const mitAdresse = (order, { email, name, zip }) => ({ ...order, email, customer: { ...order.customer, email, displayName: name },
    shippingAddress: { name, address1: 'Teststrasse 1', zip, city: 'Testort', country: 'Germany' } });
  const modell = modellAus(
    mitAdresse(bestellung(1, [muster(1)], { kunde: 1, erstellt: 1 }), { email: 'privat@example.invalid', name: 'Frau Test-Kundin', zip: '01234' }),
    mitAdresse(bestellung(2, [ware(2)], { kunde: 2, erstellt: 8 }), { email: 'firma@example.invalid', name: 'Test-Kundin', zip: '01234' }),
    // gleicher Name, andere PLZ: keine Zuordnung
    mitAdresse(bestellung(3, [muster(3)], { kunde: 3, erstellt: 1 }), { email: 'drei@example.invalid', name: 'Max Muster', zip: '11111' }),
    mitAdresse(bestellung(4, [ware(4)], { kunde: 4, erstellt: 8 }), { email: 'vier@example.invalid', name: 'Max Muster', zip: '22222' }),
  );
  const zl = zeitleistenFuerModell(modell, { jetzt: am(10) });
  const e1 = zl.get('gid://shopify/Order/1').verlauf.at(-1);
  assert.deepEqual([e1.zustand, e1.ergebnis, e1.folgeOrderName], ['erledigt', 'kunde_hat_bestellt', '#T2']);
  assert.equal(zl.get('gid://shopify/Order/3').verlauf.at(-1).zustand, 'offen');
});

test('zeitleistenFuerModell reicht die Sperrliste je Auftrag weiter', () => {
  const m = modellAus(bestellung(1, [muster(1)]), bestellung(2, [muster(2)], { kunde: 2 }));
  const gesperrt = m.auftraege[0].positionen[0].lineItemId;
  const zl = zeitleistenFuerModell(m, { gesperrtFuer: a => (a.id === m.auftraege[0].id ? [gesperrt] : null), jetzt: am(3) });
  assert.match(zl.get(m.auftraege[0].id).naechsterSchritt.text, /^Muster kommt nicht/);
  assert.equal(zl.get(m.auftraege[1].id).naechsterSchritt.text, 'Muster beim Lieferanten bestellen');
});

test('rot nur aus Ampelgruenden: Termin vorbei ja, Nachhaken (gelb) und Routine nein', () => {
  const a = einAuftrag(bestellung(1, [muster(1)]));
  const statusAlle = statusBis(a, 'bestellt');
  assert.equal(zeitleiste(a, { statusAlle, jetzt: am(2 + WARTE_NACHHAKEN_TAGE) }).naechsterSchritt.rot, false, 'gelb ist nicht rot');
  assert.equal(zeitleiste(a, { statusAlle, jetzt: am(2 + WARTE_PROBLEM_TAGE) }).naechsterSchritt.rot, true);
  const key = Object.keys(statusAlle)[0];
  const termin = { ...statusAlle, [key]: { ...statusAlle[key], beschaffung: { liefertermin: '2026-01-04' } } };
  const n = zeitleiste(a, { statusAlle: termin, jetzt: am(6) }).naechsterSchritt;
  assert.deepEqual([n.text, n.rot], ['Bestätigter Liefertermin überschritten – nachhaken', true]);
  assert.equal(zeitleiste(einAuftrag(bestellung(2, [ware(1)])), { statusAlle: {}, jetzt: am(5) }).naechsterSchritt.rot, false, 'Ware bestellen: Routine');
});

test('Gemischter Auftrag mit gesperrtem Muster ohne Stand: nicht "bestellen", rot mit "Muster kommt nicht" (E4)', () => {
  const a = einAuftrag(bestellung(1, [ware(1), muster(2)]));
  const [w1, m2] = a.positionen.map(p => p.lineItemId);
  const statusAlle = { [`${a.id}::${w1}`]: { status: 'bestellt', bestelltAm: tag(3), aktualisiertAm: tag(3) } };
  const ohneSperre = zeitleiste(a, { statusAlle, jetzt: am(5) }).naechsterSchritt;
  assert.match(ohneSperre.text, /^Ware beim Lieferanten bestellen \(1 von 2 Artikeln schon\)/, 'Ausgangslage: das Muster ist noch zu bestellen');
  const n = zeitleiste(a, { statusAlle, gesperrt: [m2], jetzt: am(5) }).naechsterSchritt;
  assert.doesNotMatch(n.text, /bestellen/);
  assert.equal(n.text, 'Lieferant liefert die Ware an uns · 1 Muster kommt nicht – Kunde informieren');
  assert.equal(n.rot, true);
});

test('Rot beim Lieferanten je Position ab ihrem Bestelldatum, nicht ab dem letzten Schritt (E6)', () => {
  const a = einAuftrag(bestellung(1, [ware(1), ware(2)]));
  const [w1, w2] = a.positionen.map(p => p.lineItemId);
  // w1 seit 17.10. (20 Tage), w2 erst seit 03.11. bestellt - der Schritt "bestellt" ist am 03.11. getan.
  const statusAlle = {
    [`${a.id}::${w1}`]: { status: 'bestellt', bestelltAm: '2026-10-17T09:00:00Z', aktualisiertAm: '2026-10-17T09:00:00Z' },
    [`${a.id}::${w2}`]: { status: 'bestellt', bestelltAm: '2026-11-03T09:00:00Z', aktualisiertAm: '2026-11-03T09:00:00Z' },
  };
  const n = zeitleiste(a, { statusAlle, jetzt: new Date('2026-11-06T12:00:00Z') }).naechsterSchritt;
  assert.equal(n.text, 'Problem: Ware seit 20 Tagen bestellt und nicht da');
  assert.deepEqual([n.stufe, n.rot, n.wartetSeitTagen], ['problem', true, 20]);
  // Bestaetigter Termin vorbei bei einer Position: rot, wir haken nach.
  const termin = { ...statusAlle, [`${a.id}::${w2}`]: { ...statusAlle[`${a.id}::${w2}`], beschaffung: { liefertermin: '2026-11-04' } } };
  const t = zeitleiste(a, { statusAlle: termin, jetzt: new Date('2026-11-06T12:00:00Z') }).naechsterSchritt;
  assert.deepEqual([t.wer, t.text, t.rot], ['wir', 'Bestätigter Liefertermin überschritten – nachhaken', true]);
});

test('Ware beim Lieferanten: mit Termin laut Auftragsbestaetigung kein "nachhaken", bis die Ware da sein sollte', () => {
  const a = einAuftrag(bestellung(1, [ware(1)]));
  const file = auftragsstatusPfad(tmp());
  for (const p of a.positionen) setzeStatus(file, { orderId: a.id, lineItemId: p.lineItemId, status: 'bestellt', actor: 'Mitarbeiter 1', jetzt: new Date(tag(2)) });
  const ohne = t => zeitleiste(a, { statusAlle: leseAlle(file), jetzt: am(t) }).naechsterSchritt;
  assert.equal(ohne(14).stufe, 'nachhaken', 'ohne AB ruft der Schritt nach 12 Tagen zum Nachhaken');
  setzeBelegvermerke(file, a.positionen.map(p => ({ orderId: a.id, lineItemId: p.lineItemId, art: 'ab', belegId: 'b1', datum: tag(3), menge: null, liefertermin: '2026-01-30', angaben: { art: 'ankunft' }, grund: 'Test' })), { jetzt: new Date(tag(3)) });
  const bei = t => zeitleiste(a, { statusAlle: leseAlle(file), jetzt: am(t) }).naechsterSchritt;
  assert.deepEqual([bei(14).wer, bei(14).stufe, bei(14).faelligSeitTagen], ['lieferant', 'warten', null]);
  assert.match(bei(14).detail, /Im Plan – laut Auftragsbestätigung bis 30\.01\.2026 erwartet\./);
  assert.equal(bei(30).stufe, 'warten', 'am Tag selbst noch ruhig');
  // Tag vorbei und die Ware fehlt: jetzt zaehlt wieder die Wartezeit.
  assert.equal(bei(31).stufe, 'problem');
});
