import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aufbereiten, kopierText } from '../lib/bestelluebersicht.mjs';
import { positionKey } from '../lib/auftragsstatus.mjs';
import { UNGEKLAERT } from '../lib/umrechnung.mjs';
import {
  pruefeStammdaten, leseStammdaten, stammdatenPfad, stammdatenFuer, lieferantenUebersicht, lieferantDetail,
  bestellmail, etikettReferenz, mailtoLink, wartetage, warnstufe, LieferantenFehler,
  WARTE_NACHHAKEN_TAGE, WARTE_PROBLEM_TAGE, MAILTO_MAX,
  kennungAusLexikon, lexikonSchnellzugriff, lexikonProduktMitSchnellzugriff, kettlerGrund, bezugswegHinweis, kettlerAutomatisch, kuerzereSeiteCm, leseKettelwege,
  kettelZuschnitt, KETTEL_PUFFER_CM, gemeinsameZuschnitte, gemeinsameZuschnitteAusModell, kettlerBestellmass, schnittLage, zuschnittAusGruppenmass, bestellmassFuerAuswahl,
} from '../lib/lieferanten.mjs';
import { WARTESCHWELLEN } from '../../docs/ai-dashboard/lib/ampel.mjs';
import { befundBeleg, sauberesBestellmass } from '../../docs/ai-dashboard/lib/kettel-masspruefung.mjs';
import { volleBreiteZuschnitt, gemeinsamerZuschnitt, florVerlaufErhalten } from '../lib/kettelpuffer.mjs';
import { markiereLagerware } from '../lib/lagerware.mjs';
import { schwaerzeMailText } from '../lib/bestell-assistent.mjs';

// Nur synthetische Testdaten: Pseudonyme (Lieferant A/B, *.example), erfundene Kunden.
const mf = (namespace, key, value) => ({ namespace, key, value });

function zeile({ id, sku, title, variantTitle = null, quantity = 1, attrs = [], einkauf = [], lieferant = [], custom = [], productType = null, preis = '19.90' }) {
  return {
    id: `gid://shopify/LineItem/${id}`, sku, title, variantTitle, quantity, currentQuantity: quantity, unfulfilledQuantity: quantity,
    customAttributes: attrs,
    originalUnitPriceSet: { shopMoney: { amount: preis, currencyCode: 'EUR' } },
    variant: {
      id: `gid://shopify/ProductVariant/${id}`, sku, title: variantTitle ?? 'Default Title',
      metafields: { nodes: einkauf.map(([k, v]) => mf('einkauf', k, v)) },
      lieferant: { nodes: lieferant.map(([k, v]) => mf('lieferant', k, v)) },
      product: {
        id: `gid://shopify/Product/${id}`, handle: `testprodukt-${id}`, title, productType,
        metafields: { nodes: custom.map(([k, v]) => mf('custom', k, v)) },
        grosshandel: { nodes: [] },
      },
    },
  };
}

function bestellung(nr, zeilen, extra = {}) {
  return {
    id: `gid://shopify/Order/9000${nr}`, name: `#T${nr}`, createdAt: `2026-01-0${nr}T10:00:00Z`, cancelledAt: null,
    displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
    customer: { id: `gid://shopify/Customer/500${nr}`, displayName: `Testkunde ${nr}`, email: `testkunde${nr}@example.invalid` },
    shippingAddress: { name: `Testkunde ${nr}`, address1: `Testweg ${nr}`, zip: '00000', city: 'Musterstadt', country: 'Deutschland' },
    lineItems: { nodes: zeilen }, ...extra,
  };
}

const paket = zeile({ id: 1, sku: 'TEST-A-1', title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 3,
  einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-4711'], ['farbnummer', '012'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']],
  custom: [['qm_pro_paket', '2,2']] });
// Bestelleinheit fehlt -> Menge UNGEKLAERT -> darf nicht in die Mail.
const ohneMenge = zeile({ id: 2, sku: 'TEST-A-2', title: 'Testteppich Wolke', variantTitle: 'Grau',
  einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-0815'], ['route', 'SUPPLIER_TO_TP']] });
// Keine Artikelnummer beim Lieferanten.
const ohneNummer = zeile({ id: 3, sku: null, title: 'Testleiste', variantTitle: 'Weiß',
  einkauf: [['lieferant', 'A'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_TO_TP']] });
const stueckB = zeile({ id: 4, sku: 'TEST-B-1', title: 'Testmatte', variantTitle: 'Anthrazit', quantity: 2,
  einkauf: [['lieferant', 'B'], ['artikelnummer', 'B-77'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_TO_TP']] });
const muster1 = zeile({ id: 5, sku: 'M-TEST-1', title: 'Muster Testteppich', variantTitle: 'Grau', preis: '0.00',
  attrs: [{ key: '_Quellvariante_ID', value: '777' }, { key: 'Produkt', value: 'Testteppich Wolke' }, { key: 'Farbe', value: 'Grau' }] });
const muster2 = zeile({ id: 6, sku: 'M-TEST-2', title: 'Muster Testteppich', variantTitle: 'Blau', preis: '0.00',
  attrs: [{ key: '_Quellvariante_ID', value: '778' }, { key: 'Produkt', value: 'Testteppich Wolke' }, { key: 'Farbe', value: 'Blau' }] });

const quellvariante = (id, artikel, farbnr) => ({
  id: `gid://shopify/ProductVariant/${id}`, sku: `TEST-Q-${id}`, title: 'Quelle',
  metafields: { nodes: [mf('einkauf', 'lieferant', 'A'), mf('einkauf', 'artikelnummer', artikel), ...(farbnr ? [mf('einkauf', 'farbnummer', farbnr)] : [])] },
  lieferant: { nodes: [] },
  product: { id: `gid://shopify/Product/${id}`, handle: 'testteppich-wolke', title: 'Testteppich Wolke', metafields: { nodes: [] }, grosshandel: { nodes: [] } },
});

const JETZT = new Date('2026-01-20T10:00:00Z');

function modell(extra = {}) {
  return aufbereiten({
    orders: [
      bestellung(1, [paket, ohneMenge, ohneNummer]),
      bestellung(2, [stueckB, muster1]),
      bestellung(3, [muster2], { shippingAddress: null }),
    ],
    quellvarianten: [quellvariante(777, 'A-0815', '020'), quellvariante(778, 'A-0815', null)],
    ...extra,
  }, { jetzt: JETZT });
}

const STAMM = pruefeStammdaten(JSON.parse(fs.readFileSync(new URL('../lib/lieferanten.beispiel.json', import.meta.url), 'utf8')));

// ---------------------------------------------------------------- Stammdaten

test('Beispieldatei ist gueltig und traegt nur Pseudonyme', () => {
  assert.deepEqual(STAMM.fehler, []);
  assert.deepEqual(Object.keys(STAMM.lieferanten), ['A', 'B']);
  const a = STAMM.lieferanten.A;
  assert.equal(a.name, 'Lieferant A');
  assert.equal(a.ware.weg, 'portal');
  assert.equal(a.muster.ansprechperson, 'Frau Muster');
  assert.equal(a.lieferzeitWerktage, 5);
  assert.deepEqual(a.fehlend, []);
  assert.equal(a.hinterlegt, true);
  const roh = fs.readFileSync(new URL('../lib/lieferanten.beispiel.json', import.meta.url), 'utf8');
  for (const adresse of roh.match(/[\w.-]+@[\w.-]+/g)) assert.match(adresse, /\.example$/, `${adresse} ist keine .example-Adresse`);
  for (const url of roh.match(/https?:\/\/[^\s"]+/g)) assert.match(new URL(url).hostname, /\.example$/);
});

test('fehlende Datei: nichts hinterlegt, kein Fehler', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-lief-'));
  const s = leseStammdaten(stammdatenPfad(dir));
  assert.equal(s.vorhanden, false);
  assert.deepEqual(s.fehler, []);
  assert.deepEqual(s.lieferanten, {});
  const a = stammdatenFuer(s, 'a');
  assert.equal(a.id, 'A');
  assert.equal(a.hinterlegt, false);
  assert.equal(a.kundennummer, null);
  assert.equal(a.ware.weg, null);
  assert.equal(a.name, 'Lieferant A');
  assert.ok(a.fehlend.includes('kundennummer') && a.fehlend.includes('ware.weg') && a.fehlend.includes('muster.lieferung'));
});

test('kaputte Datei wird gemeldet statt geworfen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-lief-'));
  fs.mkdirSync(path.join(dir, 'lieferanten'));
  fs.writeFileSync(stammdatenPfad(dir), '{ kein json');
  const s = leseStammdaten(stammdatenPfad(dir));
  assert.equal(s.vorhanden, true);
  assert.match(s.fehler[0], /beschädigt/);
  assert.deepEqual(s.lieferanten, {});
});

test('Validierung: ungueltige Werte werden zu "nicht hinterlegt" und stehen in fehler', () => {
  const s = pruefeStammdaten({
    lieferanten: {
      a: {
        anzeigename: '  Lieferant A ', kundennummer: 4711,
        ware: { weg: 'Fax', portalUrl: 'javascript:alert(1)', mail: 'kein-at.example', telefon: 'ruf an' },
        muster: { weg: 'MAIL', mail: 'muster@lieferant-a.example?bcc=fremd@boese.example', lieferung: 'mond' },
        lieferzeitWerktage: 'bald',
        einkaufspreisRabatt: '40 %',
      },
      'zu lange kennung mit leerzeichen': {},
      _kommentar: 'wird ignoriert',
      B: 'kein objekt',
    },
  });
  const a = s.lieferanten.A;
  assert.equal(a.anzeigename, 'Lieferant A');
  assert.equal(a.kundennummer, '4711');
  assert.equal(a.ware.weg, null);
  assert.equal(a.ware.portalUrl, null);
  assert.equal(a.ware.mail, null);
  assert.equal(a.ware.telefon, null);
  assert.equal(a.muster.weg, 'mail');
  assert.equal(a.muster.mail, null, 'Adresse mit ?bcc= darf nie in einen mailto:-Link');
  assert.equal(a.muster.lieferung, null);
  assert.equal(a.lieferzeitWerktage, null);
  assert.equal(JSON.stringify(a).includes('40 %'), false, 'unbekannte Felder (Konditionen) werden nicht durchgereicht');
  assert.equal(s.fehler.length, 9);
  assert.ok(s.fehler.some(f => /lieferanten\.A\.ware\.weg/.test(f)));
  assert.ok(s.fehler.some(f => /Kennung ungueltig/.test(f)));
  assert.equal(s.lieferanten.B, undefined);
  assert.ok(a.fehlend.includes('ware.weg') && a.fehlend.includes('muster.mail'));
});

test('kein Objekt als Datei-Inhalt', () => {
  assert.equal(pruefeStammdaten([]).fehler.length, 1);
  assert.equal(pruefeStammdaten({ lieferanten: [] }).fehler.length, 1);
  assert.deepEqual(pruefeStammdaten({}).fehler, []);
});

// ---------------------------------------------------------------- Schwellen

test('Wartetage und Warnstufen wie im Frontend', () => {
  const vor = tage => new Date(JETZT.getTime() - tage * 864e5).toISOString();
  assert.equal(wartetage({ status: 'bestellt', bestelltAm: vor(8) }, JETZT), 8);
  assert.equal(wartetage({ status: 'geliefert', bestelltAm: vor(20), geliefertAm: vor(2) }, JETZT), 2);
  assert.equal(wartetage({ status: 'raus', bestelltAm: vor(20) }, JETZT), null);
  assert.equal(wartetage(null, JETZT), null);
  assert.equal(warnstufe(6), null);
  assert.equal(warnstufe(7), 'nachhaken');
  assert.equal(warnstufe(13), 'nachhaken');
  assert.equal(warnstufe(14), 'problem');
  assert.equal(warnstufe(null), null);
});

test('Schwellen kommen aus der einen Konstante im Frontend (lib/ampel.mjs) - keine zweite Kopie', () => {
  assert.equal(WARTE_NACHHAKEN_TAGE, WARTESCHWELLEN.nachhakenTage);
  assert.equal(WARTE_PROBLEM_TAGE, WARTESCHWELLEN.problemTage);
  // Frueher standen 7/14 bzw. 10 Werktage in vier Dateien; eine neue Kopie faellt hier auf.
  const wurzel = new URL('../../docs/ai-dashboard/', import.meta.url);
  const dateien = fs.readdirSync(wurzel, { recursive: true }).filter(f => /\.(m?js)$/.test(String(f)) && !String(f).includes('tests'));
  const kopien = dateien.filter(f => /(nachhakenTage|problemTage)\s*:\s*\d+|AF_WARTE_(WARN|CRIT)\s*=\s*\d+|VERZUG_WERKTAGE\s*=\s*\d+/.test(fs.readFileSync(new URL(String(f), wurzel), 'utf8')));
  assert.deepEqual(kopien.map(String), ['lib/ampel.mjs']);
});

// --------------------------------------------------------------- Uebersicht

function statusFuer(m, eintraege) {
  const alle = {};
  for (const [orderNr, lineNr, e] of eintraege) {
    const orderId = `gid://shopify/Order/9000${orderNr}`; const lineItemId = `gid://shopify/LineItem/${lineNr}`;
    alle[positionKey(orderId, lineItemId)] = { orderId, lineItemId, ...e };
  }
  return alle;
}

test('Uebersicht: Stufen, aelteste Bestellung, ueberfaellige, Muster - je Lieferant', () => {
  const m = modell();
  const statusAlle = statusFuer(m, [
    [1, 1, { status: 'bestellt', bestelltAm: '2026-01-04T10:00:00Z', lieferantBestellnummer: 'AB-1' }], // 16 Tage -> Problem
    [1, 2, { status: 'geliefert', bestelltAm: '2026-01-02T10:00:00Z', geliefertAm: '2026-01-12T10:00:00Z' }], // 8 Tage -> Nachhaken
    [2, 5, { status: 'bestellt', bestelltAm: '2026-01-18T10:00:00Z' }],
    [2, 4, { status: 'erledigt', erledigtAm: '2026-01-10T10:00:00Z' }],
  ]);
  const u = lieferantenUebersicht(m, { statusAlle, stammdaten: STAMM, jetzt: JETZT });
  assert.deepEqual(u.schwellen, { nachhakenTage: 7, problemTage: 14 });
  assert.deepEqual(u.lieferanten.map(l => l.id), ['A', 'B']);
  const a = u.lieferanten[0];
  assert.deepEqual(a.positionen, { zuBestellen: 1, bestellt: 1, unterwegs: 1 });
  assert.deepEqual(a.muster, { zuBestellen: 1, bestellt: 1, unterwegs: 0 });
  assert.equal(a.aeltesteOffeneBestellungTage, 16);
  assert.equal(a.aeltesteUnbestellteTage, 19);
  assert.deepEqual(a.ueberfaellig, { nachhaken: 1, problem: 1 });
  assert.equal(a.stammdaten.kundennummer, 'K-000001');
  assert.deepEqual(a.gruppen, [{ schluessel: 'A|SUPPLIER_TO_TP|TP', route: 'SUPPLIER_TO_TP', lieferziel: 'TP', zuBestellen: 1 }]);
  const b = u.lieferanten[1];
  assert.deepEqual(b.positionen, { zuBestellen: 0, bestellt: 0, unterwegs: 0 }, 'erledigte Position zaehlt nicht mehr');
  assert.equal(b.aeltesteOffeneBestellungTage, null);
});

test('Uebersicht ohne Bestelldaten und ohne Stammdaten: leer statt Fehler', () => {
  assert.deepEqual(lieferantenUebersicht(null).lieferanten, []);
  const nurStamm = lieferantenUebersicht(null, { stammdaten: STAMM });
  assert.deepEqual(nurStamm.lieferanten.map(l => [l.id, l.positionen.zuBestellen]), [['A', 0], ['B', 0]]);
  const ohneStamm = lieferantenUebersicht(modell(), { jetzt: JETZT });
  assert.equal(ohneStamm.lieferanten[0].stammdaten.hinterlegt, false);
  assert.equal(ohneStamm.lieferanten[0].name, 'Lieferant A');
});

test('nicht zugeordnete Positionen erscheinen als eigener Eintrag am Ende', () => {
  const frei = zeile({ id: 9, sku: 'TEST-X', title: 'Testware ohne Lieferant', einkauf: [['bestelleinheit', 'stueck']] });
  const m = aufbereiten({ orders: [bestellung(4, [frei]), bestellung(2, [stueckB])] }, { jetzt: JETZT });
  const u = lieferantenUebersicht(m, { stammdaten: STAMM, jetzt: JETZT });
  const letzter = u.lieferanten.at(-1);
  assert.equal(letzter.id, 'UNGEKLAERT');
  assert.equal(letzter.zugeordnet, false);
  assert.equal(letzter.name, 'Lieferant nicht zugeordnet');
  assert.equal(letzter.positionen.zuBestellen, 1);
});

test('Detail liefert Positionslisten, unbekannte Kennung null', () => {
  const m = modell();
  const d = lieferantDetail(m, 'a', { stammdaten: STAMM, jetzt: JETZT });
  assert.equal(d.ware.zuBestellen.length, 3);
  assert.equal(d.musterPositionen.zuBestellen.length, 2);
  assert.deepEqual(d.ueberfaelligePositionen, []);
  const p = d.ware.zuBestellen.find(x => x.artikelnummer === 'A-4711');
  assert.equal(p.farbnummer, '012');
  assert.equal(p.menge, 3);
  assert.equal(p.einheit, 'paket');
  assert.equal(lieferantDetail(m, 'Z', { stammdaten: STAMM }), null);
  assert.equal(lieferantDetail(m, '', { stammdaten: STAMM }), null);
});

test('keine Preise und kein einkauf-Block in Uebersicht, Detail und Mail', () => {
  const m = modell();
  const alles = JSON.stringify([
    lieferantenUebersicht(m, { stammdaten: STAMM, jetzt: JETZT }),
    lieferantDetail(m, 'A', { stammdaten: STAMM, jetzt: JETZT }),
    bestellmail({ modell: m, lieferant: 'A', art: 'ware', stammdaten: STAMM, jetzt: JETZT }),
    bestellmail({ modell: m, lieferant: 'A', art: 'muster', stammdaten: STAMM, jetzt: JETZT }),
  ]);
  assert.equal(/"preis"|"betrag"|19\.9|"einkauf"|"waehrung"|marge/i.test(alles), false);
});

// --------------------------------------------------------------- Bestellmail

test('Ware: fertige Mail, ungeklaerte Positionen getrennt als fehlt', () => {
  const r = bestellmail({ modell: modell(), lieferant: 'A', art: 'ware', gruppe: 'A|SUPPLIER_TO_TP|TP', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT });
  assert.equal(r.automatischGesendet, false);
  assert.equal(r.mails.length, 1);
  const mail = r.mails[0];
  assert.equal(mail.weg, 'portal');
  assert.equal(mail.portalUrl, 'https://lieferant-a.example/haendler');
  assert.equal(mail.an, 'bestellung@lieferant-a.example');
  assert.equal(mail.betreff, 'Bestellung – Kd.-Nr. K-000001 – #T1');
  assert.equal(mail.positionen.length, 1);
  assert.match(mail.text, /^Guten Tag Frau Muster,\n\nbitte an unsere Lieferanschrift \(unten\) liefern\. Kd\.-Nr\. K-000001\.\n\n/);
  assert.equal(/Testdiele|Natur/.test(mail.text), false, 'keine Shop-Produktnamen in der Mail an den Lieferanten');
  assert.match(mail.text, /1\. A-4711, Farbe 012\n {3}3 Paket\(e\) = 6,60 m²\n {3}Kommission #T1 · Testkunde 1\n/);
  assert.match(mail.text, /Lieferanschrift:\nBeispielhandel GmbH\nMusterweg 1\n00000 Musterstadt/);
  assert.match(mail.text, /Viele Grüße\nErika Beispiel\nBeispielhandel GmbH$/);
  assert.equal(mail.text.includes('A-0815'), false, 'Position ohne Menge darf nicht in der Mail stehen');
  assert.equal(mail.text.includes('Testleiste'), false);
  assert.deepEqual(mail.fehlt.map(f => [f.titel, f.gruende.length]), [['Testteppich Wolke', 1], ['Testleiste', 1]]);
  assert.match(mail.fehlt[0].gruende[0], /Bestellmenge ungeklärt \(Bestelleinheit fehlt/);
  assert.match(mail.fehlt[1].gruende[0], /Artikelnummer beim Lieferanten fehlt/);
  assert.deepEqual(mail.stammdatenFehlt, []);
  assert.equal(mail.lieferziel, 'laden');
  assert.ok(mail.mailto.startsWith('mailto:bestellung@lieferant-a.example?subject=Bestellung%20'));
  assert.equal(mail.mailtoGekuerzt, false);
});

test('Ware: bereits bestellte Positionen werden nicht noch einmal bestellt', () => {
  const m = modell();
  const statusAlle = statusFuer(m, [[1, 1, { status: 'bestellt', bestelltAm: '2026-01-19T10:00:00Z' }]]);
  const mail = bestellmail({ modell: m, lieferant: 'A', statusAlle, stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 0);
  assert.equal(mail.bereitsBestellt, 1);
  assert.equal(mail.text, null);
  assert.equal(mail.mailto, null);
  assert.equal(mail.fehlt.length, 2);
});

test('Ware ohne Stammdaten: Text zum Kopieren, kein Empfaenger, Luecken benannt', () => {
  const mail = bestellmail({ modell: modell(), lieferant: 'A', ziel: 'laden', jetzt: JETZT }).mails[0];
  assert.equal(mail.an, null);
  assert.equal(mail.mailto, null);
  assert.equal(mail.weg, null);
  assert.deepEqual(mail.stammdatenFehlt, ['kundennummer', 'ware.weg', 'ware.mail']);
  assert.equal(mail.betreff, 'Bestellung – #T1');
  assert.match(mail.text, /^Sehr geehrte Damen und Herren,/);
  assert.match(mail.text, /bitte an unsere bekannte Geschäftsadresse liefern\./);
  assert.equal(/Kd\.-Nr\./.test(mail.text), false);
  assert.match(mail.text, /Mit freundlichen Grüßen\nTeppich Paradies$/);
});

test('Ware Direktversand: Kundenanschrift steht in der Mail, ohne Anschrift fehlt die Position', () => {
  const direkt = zeile({ id: 7, sku: 'TEST-B-2', title: 'Testmatte', variantTitle: 'Rot',
    einkauf: [['lieferant', 'B'], ['artikelnummer', 'B-78'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_DIRECT'], ['neutralversand', 'VERIFIED']] });
  const m = aufbereiten({ orders: [bestellung(5, [direkt]), bestellung(6, [{ ...direkt, id: 'gid://shopify/LineItem/8' }], { shippingAddress: null })] }, { jetzt: JETZT });
  const r = bestellmail({ modell: m, lieferant: 'B', stammdaten: STAMM, jetzt: JETZT });
  assert.equal(r.mails.length, 2, 'Direktversand verschiedener Kunden wird nie gemischt');
  const [mit, ohne] = r.mails;
  assert.equal(mit.lieferziel, 'kunde');
  assert.match(mit.text, /Lieferung direkt an unseren Kunden:\nTestkunde 5\nTestweg 5\n00000 Musterstadt\nDeutschland/);
  assert.equal(mit.an, 'order@lieferant-b.example');
  assert.deepEqual(mit.stammdatenFehlt, ['kundennummer']);
  assert.equal(ohne.positionen.length, 0);
  assert.deepEqual(ohne.fehlt[0].gruende, ['Lieferanschrift des Kunden fehlt']);
});

test('Muster direkt an Kunden: Anschrift je Bestellung, fehlende Anschrift und Farbnummer werden gemeldet', () => {
  const r = bestellmail({ modell: modell(), lieferant: 'A', art: 'muster', stammdaten: STAMM, jetzt: JETZT });
  assert.equal(r.mails.length, 1);
  const mail = r.mails[0];
  assert.equal(mail.an, 'muster@lieferant-a.example');
  assert.equal(mail.ansprechperson, 'Frau Muster');
  assert.equal(mail.lieferziel, 'kunde');
  assert.equal(mail.betreff, 'Musterbestellung – Kd.-Nr. K-000001 – 1 Muster – #T2');
  assert.match(mail.text, /bitte senden Sie folgende Muster direkt an unsere Kunden:/);
  assert.match(mail.text, /Lieferanschrift \(Kommission #T2\):\nTestkunde 2\nTestweg 2\n00000 Musterstadt\nDeutschland\n\n1\. Art\.-Nr\. A-0815 · Farb-Nr\. 020\n {3}Menge: 1 Muster/);
  assert.deepEqual(mail.fehlt.map(f => f.gruende), [['Lieferanschrift des Kunden fehlt']]);
  assert.deepEqual(mail.ohneBestellung, []);
});

test('Muster an den Laden (ziel ueberstimmt Stammdaten): alle in einer Liste, Farbe ohne Nummer als Hinweis', () => {
  const mail = bestellmail({ modell: modell(), lieferant: 'A', art: 'muster', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'laden');
  assert.equal(mail.positionen.length, 2);
  assert.deepEqual(mail.fehlt, []);
  assert.match(mail.text, /bitte senden Sie uns folgende Muster:/);
  assert.match(mail.text, /\n1× Art\.-Nr\. A-0815\n/);
  assert.equal(mail.betreff, 'Musterbestellung');
  assert.equal(mail.text.includes('Testteppich'), false);
  assert.equal(/Kommission|Lieferanschrift|Geschäftsadresse/.test(mail.text), false);
  assert.match(mail.hinweise[0], /1 Position\(en\) ohne Farbnummer/);
});

// Hersteller, bei denen einkauf.artikelnummer unsere eigene SKU ist: die Mustermail nennt
// ihre Bezeichnung (einkauf.farbname), sonst erkennt der Hersteller das Muster nicht.
const herstellerQuelle = (id, { lieferant = 'E', artikel, farbnr, farbname = null }) => ({
  id: `gid://shopify/ProductVariant/${id}`, sku: artikel, title: 'Quelle',
  metafields: { nodes: [mf('einkauf', 'lieferant', lieferant), mf('einkauf', 'artikelnummer', artikel), mf('einkauf', 'farbnummer', farbnr), ...(farbname ? [mf('einkauf', 'farbname', farbname)] : [])] },
  lieferant: { nodes: [] },
  product: { id: `gid://shopify/Product/${id}`, handle: `herstellerprodukt-${id}`, title: 'Herstellerprodukt', metafields: { nodes: [] }, grosshandel: { nodes: [] } },
});
const herstellerMuster = (id, quelle) => zeile({ id, sku: `M-H-${id}`, title: 'Muster Herstellerprodukt', variantTitle: 'Farbe', preis: '0.00',
  attrs: [{ key: '_Quellvariante_ID', value: String(quelle) }] });
function herstellerModell(lieferant = 'E') {
  return aufbereiten({
    orders: [bestellung(4, [herstellerMuster(41, 901), herstellerMuster(42, 902), herstellerMuster(43, 903)])],
    quellvarianten: [
      herstellerQuelle(901, { lieferant, artikel: 'TEST-QUALI-1Q00-400', farbnr: '1Q00', farbname: 'Testquali 1Q00' }),
      herstellerQuelle(902, { lieferant, artikel: 'TEST-3786-072', farbnr: '072', farbname: 'Testflor 3786/072' }),
      // Ohne Bezeichnung (Vinyl): die Artikelnummer ist die echte, die gleiche Farbnummer nicht doppelt.
      herstellerQuelle(903, { lieferant, artikel: 'J-0000-03', farbnr: 'J-0000-03' }),
    ],
  }, { jetzt: JETZT });
}
const herstellerStamm = nachBezeichnung => pruefeStammdaten({ lieferanten: { E: { kundennummer: 'K-5', muster: { weg: 'mail', mail: 'muster@lieferant-e.example', ansprechperson: 'Frau Beispiel', lieferung: 'kunde', nachBezeichnung } } } });

test('Herstellermuster (muster.nachBezeichnung): Mail nennt die Bezeichnung des Herstellers statt unserer SKU', () => {
  const st = herstellerStamm(true);
  assert.deepEqual(st.fehler, []);
  assert.equal(st.lieferanten.E.muster.nachBezeichnung, true);
  const mail = bestellmail({ modell: herstellerModell(), lieferant: 'E', art: 'muster', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.equal(mail.an, 'muster@lieferant-e.example');
  assert.equal(mail.positionen.length, 3);
  assert.match(mail.text, /^Guten Tag Frau Beispiel,/);
  assert.match(mail.text, /Lieferanschrift \(Kommission #T4\):\nTestkunde 4\nTestweg 4\n00000 Musterstadt/);
  assert.match(mail.text, /\n1\. Testquali 1Q00\n {3}Menge: 1 Muster\n/);
  assert.match(mail.text, /\n2\. Testflor 3786\/072\n/);
  assert.match(mail.text, /\n3\. Art\.-Nr\. J-0000-03\n/);
  assert.equal(/TEST-QUALI|TEST-3786|Farbe /.test(mail.text), false, 'keine eigene SKU, keine doppelte Farbnummer');
  const laden = bestellmail({ modell: herstellerModell(), lieferant: 'E', art: 'muster', ziel: 'laden', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.match(laden.text, /\n1× Testquali 1Q00\n1× Testflor 3786\/072\n1× Art\.-Nr\. J-0000-03\n/);
});

test('Ohne muster.nachBezeichnung bleibt es bei Artikel- und Farbnummer, auch wenn ein Farbname da ist', () => {
  const st = herstellerStamm(false);
  assert.equal(st.lieferanten.E.muster.nachBezeichnung, false);
  const mail = bestellmail({ modell: herstellerModell(), lieferant: 'E', art: 'muster', ziel: 'laden', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.match(mail.text, /\n1× Art\.-Nr\. TEST-QUALI-1Q00-400 · Farb-Nr\. 1Q00\n1× Art\.-Nr\. TEST-3786-072 · Farb-Nr\. 072\n1× Art\.-Nr\. J-0000-03\n/);
  assert.equal(mail.text.includes('Testquali'), false);
  // Teilstring ist kein Treffer: Farbnummer "4" bleibt bei "TEPDOLCE4_004" stehen (eigener Fall A).
  const a = aufbereiten({ orders: [bestellung(2, [muster1])], quellvarianten: [quellvariante(777, 'TEST4_004', '4')] }, { jetzt: JETZT });
  assert.match(bestellmail({ modell: a, lieferant: 'A', art: 'muster', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0].text, /\n1× Art\.-Nr\. TEST4_004 · Farb-Nr\. 4\n/);
});

// Dieselben Hersteller bei Ware: einkauf.artikelnummer ist unsere SKU je Breite, die
// Bezeichnung steht in einkauf.farbname. Menge, Rollenbreite und Fertigmass bleiben, wie sie sind.
function herstellerWareModell(lieferant = 'E') {
  const e = (artikel, farbnr, farbname, einheit) => [['lieferant', lieferant], ['artikelnummer', artikel], ['farbnummer', farbnr], ...(farbname ? [['farbname', farbname]] : []), ['bestelleinheit', einheit], ['route', 'SUPPLIER_TO_TP']];
  const rolle = zeile({ id: 30, sku: 'TEST-QUALI-1Q00-400', title: 'Testquali Teppichboden', variantTitle: '400 cm', quantity: 1,
    einkauf: e('TEST-QUALI-1Q00-400', '1Q00', 'Testquali 1Q00', 'lfm'), custom: [['rollenbreite', '4']],
    attrs: [{ key: 'Gewünschte Länge', value: '500 cm' }] });
  const mass = zeile({ id: 31, sku: null, title: 'Testflor nach Maß', variantTitle: 'Blau', quantity: 775, preis: '0.39',
    einkauf: e('TEST-3786-072', '072', 'Testflor 3786/072', 'lfm'), custom: [['preis_pro_001_qm', 'true']],
    attrs: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Form', value: 'Rechteck' }, { key: 'Maße', value: '250 × 310 cm' }] });
  // Ohne Bezeichnung (Vinyl): die Artikelnummer ist schon die echte, die gleiche Farbnummer nicht doppelt.
  const vinyl = zeile({ id: 32, sku: 'J-0000-03', title: 'Testvinyl', variantTitle: 'Eiche', quantity: 2,
    einkauf: e('J-0000-03', 'J-0000-03', null, 'paket'), custom: [['qm_pro_paket', '2,2']] });
  return aufbereiten({ orders: [bestellung(4, [rolle, mass, vinyl], { shippingAddress: { name: 'Testkunde 4', address1: 'Testweg 4', zip: '00000', city: 'Musterstadt', country: 'Deutschland', phone: '+49 000 0000' } })] }, { jetzt: JETZT });
}
const herstellerWareStamm = nachBezeichnung => pruefeStammdaten({ lieferanten: { E: { kundennummer: 'K-5', ware: { weg: 'mail', mail: 'bestellung@lieferant-e.example', nachBezeichnung } } } });

test('Herstellerware (ware.nachBezeichnung): Mail nennt die Bezeichnung des Herstellers statt unserer SKU', () => {
  const st = herstellerWareStamm(true);
  assert.deepEqual(st.fehler, []);
  assert.equal(st.lieferanten.E.ware.nachBezeichnung, true);
  assert.equal(st.lieferanten.E.muster.nachBezeichnung, false, 'Ware und Muster getrennt');
  // Standard: direkt an den Kunden, je Kommission ein Block.
  const mail = bestellmail({ modell: herstellerWareModell(), lieferant: 'E', art: 'ware', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.equal(mail.an, 'bestellung@lieferant-e.example');
  assert.equal(mail.lieferziel, 'kunde');
  assert.equal(mail.positionen.length, 3);
  assert.deepEqual(mail.fehlt, []);
  assert.match(mail.text, /\n1\. Testquali 1Q00\n {3}5,00 lfm × 4,00 m\n {3}Kommission #T4\n/);
  assert.match(mail.text, /\n2\. Testflor 3786\/072\n {3}1 Stück nach Maß, Fertigmaß 250 × 310 cm \(Rechteck\)\n {3}Einfassung: Gekettelt\n/);
  assert.match(mail.text, /\n3\. J-0000-03\n {3}2 Paket\(e\) = 4,40 m²\n/);
  assert.equal(/TEST-QUALI|TEST-3786|Farbe /.test(mail.text), false, 'keine eigene SKU, keine doppelte Farbnummer');
  // An den Laden: dieselben Kopfzeilen, die Kommission bleibt.
  const laden = bestellmail({ modell: herstellerWareModell(), lieferant: 'E', art: 'ware', ziel: 'laden', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.match(laden.text, /\n1\. Testquali 1Q00\n {3}5,00 lfm × 4,00 m\n {3}Kommission #T4 · Testkunde 4\n/);
  assert.match(laden.text, /\n3\. J-0000-03\n/);
  assert.equal(/TEST-QUALI|TEST-3786/.test(laden.text), false);
});

test('Ohne ware.nachBezeichnung bleibt es bei Artikel- und Farbnummer; Lieferant A unveraendert', () => {
  for (const wert of [false, 'ja', undefined]) {
    const st = herstellerWareStamm(wert);
    assert.deepEqual(st.fehler, []);
    assert.equal(st.lieferanten.E.ware.nachBezeichnung, false, String(wert));
    const mail = bestellmail({ modell: herstellerWareModell(), lieferant: 'E', art: 'ware', ziel: 'laden', stammdaten: st, jetzt: JETZT }).mails[0];
    assert.match(mail.text, /\n1\. TEST-QUALI-1Q00-400, Farbe 1Q00\n {3}5,00 lfm × 4,00 m\n/);
    assert.match(mail.text, /\n2\. TEST-3786-072, Farbe 072\n/);
    assert.match(mail.text, /\n3\. J-0000-03\n/);
    assert.equal(/Testquali|Testflor/.test(mail.text), false, String(wert));
  }
  // Lieferant A fuellt einkauf.farbname ebenfalls (Dekorwoerter): ohne Feld bleibt die Mail, wie sie war.
  assert.equal(STAMM.lieferanten.A.ware.nachBezeichnung, false);
  const mitFarbname = { ...paket, variant: { ...paket.variant, metafields: { nodes: [...paket.variant.metafields.nodes, mf('einkauf', 'farbname', 'Testdekor Eiche')] } } };
  const a = aufbereiten({ orders: [bestellung(1, [mitFarbname])] }, { jetzt: JETZT });
  const text = bestellmail({ modell: a, lieferant: 'A', art: 'ware', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0].text;
  assert.match(text, /\n1\. A-4711, Farbe 012\n {3}3 Paket\(e\) = 6,60 m²\n/);
  assert.equal(text.includes('Testdekor'), false);
});

test('Muster ohne festgelegtes Lieferziel: nichts wird aufgenommen', () => {
  const mail = bestellmail({ modell: modell(), lieferant: 'A', art: 'muster', jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 0);
  assert.equal(mail.text, null);
  assert.equal(mail.fehlt.length, 2);
  assert.match(mail.fehlt[0].gruende[0], /Lieferziel für Muster nicht festgelegt/);
});

test('Muster ohne Quellvariante (keine Artikelnummer) landet in fehlt', () => {
  const m = aufbereiten({ orders: [bestellung(2, [muster1])], quellvarianten: [] }, { jetzt: JETZT });
  const r = bestellmail({ modell: m, lieferant: 'UNGEKLAERT', art: 'muster', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT });
  assert.deepEqual(r.mails[0].fehlt[0].gruende, ['Artikelnummer beim Lieferanten fehlt']);
  assert.equal(r.mails[0].an, null);
});

test('Eingaben werden geprueft; unbekannter Lieferant liefert keine Mail', () => {
  const m = modell();
  assert.throws(() => bestellmail({ modell: m, lieferant: '' }), LieferantenFehler);
  assert.throws(() => bestellmail({ modell: m, lieferant: 'A', art: 'fax' }), LieferantenFehler);
  assert.throws(() => bestellmail({ modell: m, lieferant: 'A', art: 'muster', ziel: 'mond' }), LieferantenFehler);
  assert.throws(() => bestellmail({ modell: m, lieferant: 'A', gruppe: 'A|X|Y' }), /Gruppe nicht gefunden/);
  assert.deepEqual(bestellmail({ modell: m, lieferant: 'C' }).mails, []);
});

// -------------------------------------------------------------------- mailto

test('mailto: Umlaute, Zeilenumbrueche und Sonderzeichen korrekt kodiert', () => {
  const { mailto, gekuerzt } = mailtoLink({ an: 'muster@lieferant-a.example', betreff: 'Bestellung – Größe & Maß #T1', text: 'Zeile 1\nZeile 2 + 50%?' });
  assert.equal(gekuerzt, false);
  assert.equal(mailto, 'mailto:muster@lieferant-a.example?subject=Bestellung%20%E2%80%93%20Gr%C3%B6%C3%9Fe%20%26%20Ma%C3%9F%20%23T1&body=Zeile%201%0D%0AZeile%202%20%2B%2050%25%3F');
  const u = new URL(mailto);
  assert.equal(u.searchParams.get('subject'), 'Bestellung – Größe & Maß #T1');
  assert.equal(decodeURIComponent(mailto.split('&body=')[1]), 'Zeile 1\r\nZeile 2 + 50%?');
});

test('mailto: bei Ueberlaenge nur Empfaenger und Betreff', () => {
  const text = 'Position mit langer Bezeichnung äöü\n'.repeat(80);
  const { mailto, gekuerzt } = mailtoLink({ an: 'muster@lieferant-a.example', betreff: 'Musterbestellung', text });
  assert.equal(gekuerzt, true);
  assert.equal(mailto, 'mailto:muster@lieferant-a.example?subject=Musterbestellung');
  assert.ok(mailto.length <= MAILTO_MAX);
});

test('mailto: ohne oder mit ungueltigem Empfaenger kein Link', () => {
  assert.deepEqual(mailtoLink({ an: null, betreff: 'x', text: 'y' }), { mailto: null, gekuerzt: false });
  assert.equal(mailtoLink({ an: 'a@b.example?cc=x@y.example', betreff: 'x' }).mailto, null);
});

test('lange Musterbestellung: Link gekuerzt, Text vollstaendig', () => {
  const viele = Array.from({ length: 30 }, (_, i) => zeile({ id: 100 + i, sku: `M-TEST-${i}`, title: 'Muster Testteppich', variantTitle: `Farbe ${i}`, preis: '0.00',
    attrs: [{ key: '_Quellvariante_ID', value: '777' }, { key: 'Produkt', value: 'Testteppich Wolke' }] }));
  const m = aufbereiten({ orders: [bestellung(2, viele)], quellvarianten: [quellvariante(777, 'A-0815', '020')] }, { jetzt: JETZT });
  const mail = bestellmail({ modell: m, lieferant: 'A', art: 'muster', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 30);
  assert.equal(mail.mailtoGekuerzt, true);
  assert.match(mail.mailto, /^mailto:muster@lieferant-a\.example\?subject=Musterbestellung[^&]*$/);
  assert.match(mail.text, /30\. Art\.-Nr\. A-0815/);
});

// ------------------------------------------------- Muster "haben wir da" (musterherkunft.mjs)

test('Muster aus eigenem Bestand: nicht in der Mail, nicht "zu bestellen", mit Grund unter ohneBestellung', async () => {
  const { wendeAufModellAn } = await import('../lib/musterherkunft.mjs');
  const m = modell();
  // Bestellung #T2 (Muster 1): persoenlich vorbeibringen - Wahl fuer die ganze Bestellung.
  wendeAufModellAn(m, [{ orderId: 'gid://shopify/Order/90002', lineItemId: null, herkunft: 'eigen_vorbei', am: '2026-01-15T10:00:00Z', von: 'Mitarbeiter 1' }]);
  const mail = bestellmail({ modell: m, lieferant: 'A', art: 'muster', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 1, 'nur das zweite Muster bleibt in der Mail');
  assert.equal(mail.text.includes('Farb-Nr. 020'), false);
  assert.deepEqual(mail.ohneBestellung.map(f => [f.orderName, f.gruende]), [['#T2', ['aus eigenem Bestand – wird persönlich vorbeigebracht']]]);
  const a = lieferantenUebersicht(m, { stammdaten: STAMM, jetzt: JETZT }).lieferanten.find(l => l.id === 'A');
  assert.deepEqual(a.muster, { zuBestellen: 1, bestellt: 0, unterwegs: 0 });
  assert.equal(a.musterEigenerBestand, 1);
});

// ------------------------------------------------------ Schnellzugriff (Lexikon)

const ARTIKEL_B = { artikelnummer: 'B-6924', farbnummer: '004', produktname: 'Testfell 35 rund silber' };

test('Lexikon-Kuerzel: "B" und "Lieferant B" ergeben B, Leeres und UNGEKLAERT nichts', () => {
  assert.equal(kennungAusLexikon('B'), 'B');
  assert.equal(kennungAusLexikon('Lieferant b'), 'B');
  assert.equal(kennungAusLexikon(''), null);
  assert.equal(kennungAusLexikon(null), null);
  assert.equal(kennungAusLexikon('UNGEKLAERT'), null);
  assert.equal(kennungAusLexikon('irgendein Freitext'), null);
});

test('Schnellzugriff: Lieferant nur mit Mail -> fertige Bestellmail mit Artikel- und Farbnummer, ohne Shop-Namen', () => {
  const st = pruefeStammdaten({ lieferanten: { B: { kundennummer: 'K-42', ware: { weg: 'mail', mail: 'order@lieferant-b.example', telefon: '+49 30 2222222' }, mail: { anrede: 'Hallo,' } } } });
  const sz = lexikonSchnellzugriff(st, 'B', { artikel: ARTIKEL_B });
  assert.equal(sz.lieferant, 'B');
  assert.equal(sz.weg, 'mail');
  assert.equal(sz.hinweis, null);
  assert.equal(sz.kundennummer, 'K-42');
  assert.deepEqual(sz.aktionen.map(a => a.weg), ['mail', 'telefon'], 'Hauptweg zuerst, dann die weiteren Kontakte');
  const mail = sz.aktionen[0];
  assert.equal(mail.label, 'Bestellmail an Lieferant B');
  assert.equal(mail.an, 'order@lieferant-b.example');
  assert.equal(mail.betreff, 'Bestellung – Kd.-Nr. K-42 – Art.-Nr. B-6924');
  assert.match(mail.text, /^Hallo,\n/);
  assert.match(mail.text, /Unsere Kundennummer: K-42/);
  assert.match(mail.text, /Art\.-Nr\. B-6924 · Farb-Nr\. 004\n {3}Testfell 35 rund silber\n {3}Menge: /);
  assert.match(mail.text, /Lieferanschrift: /);
  assert.ok(mail.mailto.startsWith('mailto:order@lieferant-b.example?subject='));
  assert.equal(sz.aktionen[1].label, 'Anrufen');
  assert.equal(sz.aktionen[1].nummer, '+49 30 2222222');
});

test('Schnellzugriff: Hauptweg Portal bzw. Telefon steht vorn', () => {
  const portal = lexikonSchnellzugriff(STAMM, 'A', { artikel: { artikelnummer: 'A-1' } });
  assert.deepEqual(portal.aktionen.map(a => a.weg), ['portal', 'mail', 'telefon']);
  assert.equal(portal.aktionen[0].label, 'Im Portal bestellen');
  assert.equal(portal.aktionen[0].href, 'https://lieferant-a.example/haendler');
  const tel = pruefeStammdaten({ lieferanten: { C: { ware: { weg: 'telefon', telefon: '+49 30 3333333', mail: 'c@lieferant-c.example' } } } });
  assert.deepEqual(lexikonSchnellzugriff(tel, 'C').aktionen.map(a => a.weg), ['telefon', 'mail']);
});

test('Schnellzugriff ohne Stammdaten: keine Aktion, Hinweis sagt was fehlt - nichts geraten', () => {
  const sz = lexikonSchnellzugriff(pruefeStammdaten({}), 'B', { artikel: ARTIKEL_B });
  assert.deepEqual(sz.aktionen, []);
  assert.equal(sz.weg, null);
  assert.match(sz.hinweis, /Bestellweg von Lieferant B nicht hinterlegt/);
  assert.equal(sz.stammdatenEintrag, false);
  assert.match(sz.hinweis, /Inhaber am Büro-Mac/, 'ohne Eintrag fuehrt keine Lieferantenseite weiter - der Hinweis sagt, wer ihn anlegt');
  assert.doesNotMatch(sz.hinweis, /\.json/, 'kein Dateipfad in der Oberflaeche');
  const leer = lexikonSchnellzugriff(pruefeStammdaten({ lieferanten: { B: { muster: { lieferung: 'laden' } } } }), 'B');
  assert.equal(leer.stammdatenEintrag, true, 'mit Eintrag zeigt der Einkauf, was fehlt');
  assert.doesNotMatch(leer.hinweis, /Inhaber am Büro-Mac/);
  assert.equal(lexikonSchnellzugriff(null, 'B').aktionen.length, 0, 'auch ohne Stammdatendatei');
  assert.equal(lexikonSchnellzugriff(STAMM, null), null, 'ohne Lieferant kein Schnellzugriff');
});

test('Schnellzugriff fuer Muster nutzt den Musterweg und schreibt eine Musterbestellung', () => {
  const sz = lexikonSchnellzugriff(STAMM, 'A', { artikel: { artikelnummer: 'A-4711', farbnummer: '023' }, art: 'muster' });
  assert.equal(sz.art, 'muster');
  assert.equal(sz.aktionen[0].weg, 'mail');
  assert.equal(sz.aktionen[0].label, 'Musterbestellung an Lieferant A');
  assert.equal(sz.aktionen[0].an, 'muster@lieferant-a.example');
  assert.match(sz.aktionen[0].text, /1× Art\.-Nr\. A-4711 · Farb-Nr\. 023/);
  assert.ok(sz.aktionen[0].betreff.startsWith('Musterbestellung'));
});

test('Lexikon-Produkt: Schnellzugriff nur an Varianten ohne Direkt- und Suchlink, Export bleibt unveraendert', () => {
  const produkt = {
    handle: 'testteppich',
    varianten: [
      { id: 'v1', einkauf: { lieferant: 'A', artikelnummer: 'A-1', url: 'https://lieferant-a.example/a-1' }, link: { status: 'vorhanden', grund: null, suchlink: null } },
      { id: 'v2', einkauf: { lieferant: 'A', artikelnummer: 'A-2' }, link: { status: 'nur_artikelnummer', grund: 'x', suchlink: 'https://lieferant-a.example/suche?q=A-2' } },
      { id: 'v3', einkauf: { lieferant: 'B', ...ARTIKEL_B }, link: { status: 'nur_artikelnummer', grund: 'Artikelnummer vorhanden, aber kein Link hinterlegt (Lieferant B)', suchlink: null } },
      { id: 'v4', einkauf: { lieferant: null }, link: { status: 'fehlt', grund: 'keine Einkaufsdaten', suchlink: null } },
      { id: 'm1', original: { gefunden: true, lieferant: 'B', artikelnummer: 'B-6924', url: null, suchlink: null } },
      { id: 'm2', original: { gefunden: true, lieferant: 'A', artikelnummer: 'A-1', url: 'https://lieferant-a.example/a-1' } },
    ],
  };
  const vorher = JSON.stringify(produkt);
  const r = lexikonProduktMitSchnellzugriff(produkt, STAMM);
  assert.equal(JSON.stringify(produkt), vorher, 'das Exportobjekt wird nicht veraendert');
  const [v1, v2, v3, v4, m1, m2] = r.varianten;
  assert.equal(v1.link.schnellzugriff, undefined);
  assert.equal(v2.link.schnellzugriff, undefined, 'Suchlink reicht als Schnellzugriff');
  assert.equal(v3.link.schnellzugriff.aktionen[0].label, 'Bestellmail an Lieferant B');
  assert.equal(v4.link.schnellzugriff, undefined, 'ohne Lieferant bleibt der Grund stehen');
  assert.equal(m1.original.schnellzugriff.art, 'muster');
  assert.equal(m1.original.schnellzugriff.aktionen[0].an, 'order@lieferant-b.example');
  assert.equal(m2.original.schnellzugriff, undefined);
});

// ------------------------------------------- Teppich nach Mass: Zuschnitt, Ketteln, Kunde

function massteppichModell({ mitEinfassungAmTeppich = true, masse = '250 × 310 cm', form = 'Rechteck', quantity = 775, route = 'SUPPLIER_TO_TP', einkaufExtra = [], mitRolle = true } = {}) {
  const teppich = zeile({ id: 20, sku: null, title: 'Testteppich nach Maß', variantTitle: 'Sandbeige (036)', quantity, preis: '0.39',
    einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-TNM'], ['farbnummer', '036'], ['bestelleinheit', 'lfm'], ['route', route], ...einkaufExtra],
    custom: [['preis_pro_001_qm', 'true']],
    attrs: [
      ...(mitEinfassungAmTeppich ? [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Kante umlaufend', value: '11,20 m' }, { key: 'Garn', value: 'Ton in Ton' }] : []),
      { key: 'Form', value: form }, { key: 'Maße', value: masse },
      ...(mitRolle ? [{ key: '_Zuschnitt aus Rolle', value: '400 cm' }] : []), { key: '_Gruppe', value: 'Kabc' },
    ] });
  const kettel = zeile({ id: 21, sku: null, title: 'Kettelservice', variantTitle: 'je 0,01 laufender Meter', quantity: 1120,
    attrs: [{ key: 'Kante umlaufend', value: '11,20 m' }, { key: '_Gruppe', value: 'Kabc' }] });
  kettel.variant.product.handle = 'kettelservice';
  return aufbereiten({ orders: [bestellung(4, [teppich, kettel], { shippingAddress: { name: 'Testkunde 4', address1: 'Testweg 4', zip: '00000', city: 'Musterstadt', country: 'Deutschland', phone: '+49 000 0000' } })] }, { jetzt: JETZT });
}

test('Massteppich: Fertigmass, Rolle, Ketteln und Kunde stehen in der Mail, kein interner Rastervermerk', () => {
  const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.match(mail.text, /1 Stück nach Maß, Fertigmaß 250 × 310 cm \(Rechteck\)\n {3}Einfassung: Gekettelt, umlaufend 11,20 m, Garn Ton in Ton\n {3}Kommission #T4 · Testkunde 4/);
  assert.equal(mail.text.includes('Lieferantenraster'), false);
  assert.equal(/Rolle|lfm/.test(mail.text.replace(/Bitte jedes Stück auf die kurze Seite rollen[^\n]*/, '')), false, 'Rollenbreite entscheidet der Lieferant (der Rollhinweis zaehlt nicht)');
  assert.equal(mail.text.includes('Kettelservice'), false, 'Kettelservice ist keine eigene Bestellposition');
  assert.equal(mail.zielWaehlbar, true);
});

test('Massteppich: unlesbare und nichtpositive Maße fehlen im Bestelltext mit Klärgrund', () => {
  for (const masse of ['unbekannt', '0 × 310 cm', '250 × 0 cm', '-250 × 310 cm', '250 × -310 cm', 'Infinity × 310 cm', '250 × Infinity cm']) {
    const modell = massteppichModell({ masse });
    const p = modell.auftraege[0].positionen[0];
    assert.equal(p.bestellmenge.menge, UNGEKLAERT, masse);
    assert.match(p.bestellmenge.grund, /Fertigmaß.*Breite und Länge prüfen/, masse);
    const mail = bestellmail({ modell, lieferant: 'A', stammdaten: STAMM, jetzt: JETZT }).mails[0];
    assert.equal(mail.positionen.length, 0, masse);
    assert.equal(mail.fehlt.length, 1, masse);
    assert.equal(mail.fehlt[0].lineItemId, p.lineItemId, masse);
    assert.match(mail.fehlt[0].gruende.join(' · '), /Bestellmenge ungeklärt.*Fertigmaß/, masse);
    assert.equal(mail.text, null, masse);
    assert.equal(mail.mailto, null, masse);
  }
});

test('Massteppich: gültiger runder Teppich bleibt ein Stück mit unverändertem Durchmesser im Bestelltext', () => {
  const modell = massteppichModell({ masse: 'Ø 200 cm', form: 'Rund', quantity: 400 });
  const p = modell.auftraege[0].positionen[0];
  assert.equal(p.bestellmenge.menge, 1);
  assert.equal(p.bestellmenge.einheit, 'stueck');
  // Ziel Laden: der Lieferant kettelt selbst, also ohne Kettelpuffer (den deckt ein eigener Test ab).
  const mail = bestellmail({ modell, lieferant: 'A', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 1);
  assert.equal(mail.fehlt.length, 0);
  assert.match(mail.text, /1 Stück nach Maß, Fertigmaß Ø 200 cm \(Rund\)/);
  assert.equal(/Rolle|lfm/.test(mail.text.replace(/Bitte jedes Stück auf die kurze Seite rollen[^\n]*/, '')), false);
});

test('Massteppich: Kettelung nur an der Kettelservice-Zeile wird trotzdem bestellt', () => {
  // Ziel Laden: der Lieferant kettelt selbst (ohne Ziel ginge es nach der Regel zum Kettler).
  const mail = bestellmail({ modell: massteppichModell({ mitEinfassungAmTeppich: false }), lieferant: 'A', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.match(mail.text, /Einfassung: Gekettelt, umlaufend 11,20 m/);
});

test('Ware an den Kunden: Anschrift mit Telefon je Kommission statt Ladenanschrift', () => {
  // Standard ist direkt an die Kunden (Inhaber 2026-10-14); gekettelte Massteppiche gingen ohne
  // ziel nach der Regel zum Kettler, deshalb hier ausdruecklich "kunde".
  const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kunde', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kunde');
  assert.match(mail.text, /direkt an unsere Kunden liefern/);
  assert.match(mail.text, /Kommission #T4 – Lieferanschrift:\n {3}Testkunde 4\n {3}Testweg 4\n {3}00000 Musterstadt\n {3}Deutschland\n {3}Tel\. \+49 000 0000/);
  assert.equal(mail.text.includes('Beispielhandel GmbH\nMusterweg 1'), false);
});

test('Ware: ware.lieferung "laden" in den Stammdaten macht den Laden zum Standard', () => {
  const st = pruefeStammdaten({ lieferanten: { A: { ware: { lieferung: 'laden' } } } });
  assert.deepEqual(st.fehler, []);
  const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'laden');
  assert.equal(bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kunde', stammdaten: st, jetzt: JETZT }).mails[0].lieferziel, 'kunde');
});

test('Ware: duzen in den Stammdaten - die ganze Mail ohne "Sie"', () => {
  const st = pruefeStammdaten({ lieferanten: { A: { mail: { anrede: 'Hallo Testperson,', duzen: true } } } });
  const text = bestellmail({ modell: massteppichModell(), lieferant: 'A', stammdaten: st, jetzt: JETZT }).mails[0].text;
  assert.match(text, /^Hallo Testperson,/);
  assert.match(text, /Bitte mit Liefertermin und unserer Kommission bestätigen/);
  assert.equal(/\bSie\b/.test(text), false, text);
  assert.match(text, /Viele Grüße/);
});

const nurA = () => { const m = modell(); m.gruppen = m.gruppen.filter(g => g.lieferant === 'A'); return m; };
test('Ware: ware.fakturasperre bittet in der Mail um Fakturasperre und Weiterleitung an den Aussendienst', () => {
  const ohne = bestellmail({ modell: nurA(), lieferant: 'A', stammdaten: pruefeStammdaten({ lieferanten: { A: {} } }), jetzt: JETZT }).mails[0];
  assert.equal(/Fakturasperre/.test(ohne.text), false);
  assert.equal(ohne.fakturasperre, false);
  const sie = bestellmail({ modell: nurA(), lieferant: 'A', stammdaten: pruefeStammdaten({ lieferanten: { A: { ware: { fakturasperre: true } } } }), jetzt: JETZT }).mails[0];
  assert.equal(sie.fakturasperre, true);
  assert.match(sie.text, /Bitte Fakturasperre setzen und an den Außendienst weiterleiten, damit er unsere Preise vor der Rechnung hinterlegt\./);
  assert.ok(sie.text.indexOf('Fakturasperre') < sie.text.indexOf('Bitte mit Liefertermin und unserer Kommission bestätigen'), 'vor der Bitte um Bestaetigung');
  const du = bestellmail({ modell: nurA(), lieferant: 'A', stammdaten: pruefeStammdaten({ lieferanten: { A: { ware: { fakturasperre: true }, mail: { duzen: true } } } }), jetzt: JETZT }).mails[0];
  assert.match(du.text, /Bitte Fakturasperre setzen/);
  assert.equal(/\bSie\b/.test(du.text), false);
});

test('Fakturasperre entfaellt beim Massteppich aus der Rolle (Teppichboden, Preise beim Lieferanten hinterlegt)', () => {
  const st = pruefeStammdaten({ lieferanten: { A: { ware: { fakturasperre: true } } } });
  const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.equal(mail.fakturasperre, false);
  assert.equal(/Fakturasperre/.test(mail.text), false);
});

// ------------------------------------------- Ware ueber unseren Kettelservice (2026-10-19)

const ROH = JSON.parse(fs.readFileSync(new URL('../lib/lieferanten.beispiel.json', import.meta.url), 'utf8'));
// Die Beispieldatei traegt den Kettelservice; fuer "nicht hinterlegt" wird er herausgenommen.
const STAMM_KETTLER = STAMM;
const STAMM_OHNE_KETTLER = pruefeStammdaten({ ...ROH, absender: { ...ROH.absender, kettelservice: undefined } });

test('Kettler: ohne Anschrift in den Stammdaten nicht waehlbar, mit Anschrift schon', () => {
  const ohne = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_OHNE_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(ohne.kettlerMoeglich, false);
  assert.deepEqual(ohne.kettlerVorschlag, []);
  const mit = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mit.kettlerMoeglich, true);
  assert.deepEqual(lieferantenUebersicht(null, { stammdaten: STAMM_KETTLER }).kettelservice, { name: 'Beispiel-Kettelei', ort: 'Musterstadt' });
  assert.equal(lieferantenUebersicht(null, { stammdaten: STAMM_OHNE_KETTLER }).kettelservice, null);
});

test('Kettler: Massteppich geht im Fertigmass, aber ungekettelt an die Kettler-Anschrift', () => {
  const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kettler');
  assert.equal(mail.kettlerAutomatisch, false, 'von Hand gewaehlt');
  assert.equal(mail.positionen.length, 1);
  assert.match(mail.text, /bitte an unseren Kettelservice liefern/);
  // Zuschnittmass bestellen (Fertigmass + 3 cm je Laenge und Breite, #1684), nur ohne Ketteln.
  assert.match(mail.text, /Bestellmaß: 1 Stück 253 × 313 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln\n {3}Referenz aufs Etikett: #T4-1 Info Kettler 250x310\n/);
  assert.equal(mail.text.includes('250 × 310'), false, 'der Lieferant sieht nur das Zuschnittmass');
  assert.deepEqual(mail.kettelPuffer.map(v => [v.orderName, v.fertigmass, v.zuschnittmass]), [['#T4', '250 × 310 cm', '253 × 313 cm']]);
  assert.equal(/Einfassung: Gekettelt|lfm von der/.test(mail.text), false, 'weder ketteln noch Meterware');
  assert.equal(mail.text.includes('Testkunde 4'), false);
  assert.match(mail.text, /an unseren Kettelservice:\nBeispiel-Kettelei\nKettelweg 5\n00001 Musterstadt\nTel\. \+49 30 2222222/);
  assert.match(mail.betreff, /Lieferung an Kettelservice/);
});

// ------------------------------------------- Kettler-Weg mit Abholung beim Lieferanten (Inhaber 05.12.2026)

const mitA = extra => pruefeStammdaten({ ...ROH, lieferanten: { ...ROH.lieferanten, A: { ...ROH.lieferanten.A, ...extra } } });
const STAMM_ABHOLUNG = mitA({ ware: { ...ROH.lieferanten.A.ware, kettlerAbholort: ' Niederlassung\n  Musterstadt ' } });

test('Kettler-Weg mit Abholung: die Mail bittet um Bereitstellung am Abholort statt um Lieferung an den Kettler', () => {
  const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_ABHOLUNG, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kettler', 'der Weg bleibt der Kettler-Weg');
  assert.equal(mail.abholort, 'Niederlassung Musterstadt', 'eine Zeile, ohne Umbruch');
  assert.match(mail.betreff, /^Bestellung – Kd\.-Nr\. K-000001 – Abholung Niederlassung Musterstadt – #T4$/);
  assert.match(mail.text, /^Guten Tag Frau Muster,\n\nbitte zur Abholung bereitlegen \(Niederlassung Musterstadt\), nicht liefern\. Kd\.-Nr\. K-000001\.\n\nHinweis: „Info Kettler“ in der Referenz ist das Fertigmaß für unseren Kettler, nur zur Kennzeichnung – bitte nicht ketteln\. Geschnitten und berechnet wird nur das Bestellmaß\. Alle Maße in cm\.\n\n1\. /);
  // Keine Anschrift des Kettlers - sonst liefert der Lieferant doch dorthin.
  assert.equal(/Beispiel-Kettelei|Kettelweg 5|00001 Musterstadt|Kettelservice liefern|an unseren Kettelservice:/.test(mail.text), false);
  // Der Zuschnitt bleibt wie auf dem Kettler-Weg: Zuschnittmass, nicht ketteln, kein Kundenname.
  assert.match(mail.text, /Bestellmaß: 1 Stück 253 × 313 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln/);
  assert.equal(mail.text.includes('Testkunde 4'), false);
  assert.deepEqual(mail.kettelPuffer.map(v => [v.orderName, v.zuschnittmass]), [['#T4', '253 × 313 cm']]);
  // Gefragt ist der Tag, ab dem die Ware bereitliegt - nicht ein Liefertermin.
  assert.match(mail.text, /Bitte die Referenz je Stück vollständig aufs Etikett schreiben; Bestätigung mit Referenz und Tag, ab dem die Ware abholbereit ist\.\n\nViele Grüße|Bitte die Referenz je Stück vollständig aufs Etikett schreiben; Bestätigung mit Referenz und Tag, ab dem die Ware abholbereit ist\.\n\nMit freundlichen Grüßen/);
  assert.equal(/Liefertermin/.test(mail.text), false);
  assert.ok(mail.mailto.includes(encodeURIComponent('Abholung Niederlassung Musterstadt')));
});

test('Kettler-Weg mit Abholung: Du-Form, Regel-Abtrennung und die anderen Ziele', () => {
  const du = mitA({ ware: { ...ROH.lieferanten.A.ware, kettlerAbholort: 'Niederlassung Musterstadt', fakturasperre: true }, mail: { duzen: true } });
  const m = massteppichModell({ masse: '150 × 230 cm' });
  m.gruppen[0].positionen.push(...modell().gruppen.find(g => g.lieferant === 'A').positionen);
  // Nach der Regel abgetrennt (ohne Wahl im Dialog): auch diese Mail bittet um Abholung, der Rest bleibt, wie er ist.
  const [kettler, rest] = bestellmail({ modell: m, lieferant: 'A', stammdaten: du, jetzt: JETZT }).mails;
  assert.equal(kettler.kettlerAutomatisch, true);
  assert.equal(kettler.abholort, 'Niederlassung Musterstadt');
  assert.match(kettler.text, /bitte zur Abholung bereitlegen \(Niederlassung Musterstadt\), nicht liefern\./);
  assert.match(kettler.text, /Bestätigung mit Referenz und Tag, ab dem die Ware abholbereit ist\./);
  assert.equal(/\bSie\b/.test(kettler.text), false);
  assert.equal(/Fakturasperre/.test(kettler.text), false, 'Massteppich aus der Rolle: keine Fakturasperre');
  assert.equal(rest.abholort, null);
  assert.equal(rest.lieferziel, 'kunde');
  assert.equal(/Abholung|abholbereit/.test(`${rest.betreff} ${rest.text}`), false, 'Ware an den Kunden ist nicht betroffen');
  // In den Laden bestellt: Lieferung wie bisher - der Abholort gilt nur fuer den Kettler-Weg.
  const laden = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: du, jetzt: JETZT }).mails[0];
  assert.equal(laden.abholort, null);
  assert.equal(/Abholung|abholbereit/.test(`${laden.betreff} ${laden.text}`), false);
  assert.match(laden.text, /Bitte mit Liefertermin und unserer Kommission bestätigen/);
});

test('Kettler-Weg ohne Abholort bleibt die Lieferung an den Kettler; der alte Kostenschalter allein faellt in den Stammdaten auf', () => {
  const ohne = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(ohne.abholort, null);
  assert.match(ohne.betreff, /Lieferung an Kettelservice/);
  assert.equal(STAMM_KETTLER.lieferanten.A.ware.kettlerAbholort, null);
  assert.equal(stammdatenFuer(STAMM_KETTLER, 'Z').ware.kettlerAbholort, null, 'unbekannter Lieferant');
  // Leerer Text und falscher Typ gelten als nicht hinterlegt.
  assert.equal(mitA({ ware: { ...ROH.lieferanten.A.ware, kettlerAbholort: '   ' } }).lieferanten.A.ware.kettlerAbholort, null);
  const falsch = mitA({ ware: { ...ROH.lieferanten.A.ware, kettlerAbholort: { ort: 'x' } } });
  assert.equal(falsch.lieferanten.A.ware.kettlerAbholort, null);
  assert.ok(falsch.fehler.some(f => /lieferanten\.A\.ware\.kettlerAbholort: muss Text sein/.test(f)));
  // Kostenrechnung rechnet mit Abholung, die Mail wuerde aber liefern lassen: das steht bei den Stammdaten-Fehlern.
  const nurSchalter = mitA({ kosten: { ...ROH.lieferanten.A.kosten, abholungZumKettler: true } });
  assert.ok(nurSchalter.fehler.some(f => /lieferanten\.A\.ware\.kettlerAbholort: fehlt, obwohl kosten\.abholungZumKettler gesetzt ist/.test(f)));
  const beides = mitA({ ware: { ...ROH.lieferanten.A.ware, kettlerAbholort: 'Niederlassung Musterstadt' }, kosten: { ...ROH.lieferanten.A.kosten, abholungZumKettler: true } });
  assert.deepEqual(beides.fehler, STAMM_KETTLER.fehler, 'mit Abholort kein zusaetzlicher Fehler');
});

test('Kettler-Regel: gekettelter Massteppich kommt ohne Auswahl in eine eigene Kettler-Mail, der Rest bleibt', () => {
  const m = massteppichModell({ masse: '150 × 230 cm' });
  m.gruppen[0].positionen.push(...modell().gruppen.find(g => g.lieferant === 'A').positionen);
  const r = bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT });
  assert.equal(r.mails.length, 2);
  const [kettler, rest] = r.mails;
  assert.equal(kettler.lieferziel, 'kettler');
  assert.equal(kettler.kettlerAutomatisch, true);
  assert.deepEqual(kettler.positionen.map(p => p.orderName), ['#T4']);
  assert.match(kettler.text, /Bestellmaß: 1 Stück 153 × 233 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln/);
  assert.equal(rest.lieferziel, 'kunde');
  assert.deepEqual(rest.kettelPuffer, [], 'ohne Kettler kein Puffer');
  assert.equal(rest.positionen.some(p => p.orderName === '#T4'), false);
  // Ein Ziel aus dem Dialog gilt fuer alles - keine Aufteilung.
  assert.equal(bestellmail({ modell: m, lieferant: 'A', ziel: 'kunde', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails.length, 1);
  // Ohne hinterlegten Kettler keine Aufteilung.
  assert.equal(bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_OHNE_KETTLER, jetzt: JETZT }).mails.length, 1);
  // Schon bestellt: keine eigene Kettler-Mail mehr, der Artikel zaehlt in der normalen Mail.
  const t4 = m.gruppen[0].positionen.find(p => p.orderName === '#T4');
  const statusAlle = { [positionKey(t4.orderId, t4.lineItemId)]: { status: 'bestellt', bestelltAm: '2026-01-19T10:00:00Z' } };
  const nachher = bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, statusAlle, jetzt: JETZT });
  assert.equal(nachher.mails.length, 1);
  assert.equal(nachher.mails[0].lieferziel, 'kunde');
  // Auch 2 m und mehr geht zum Kettler (Inhaber 2026-10-19 abends: alle gekettelten).
  const gross = bestellmail({ modell: massteppichModell({ masse: '390 × 500 cm' }), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(gross.lieferziel, 'kettler');
  assert.equal(gross.kettlerAutomatisch, true);
  assert.match(gross.text, /Bestellmaß: 1 Stück 393 × 503 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln/);
});

test('Kettler-Regel auch bei Direktversand des Lieferanten: Kettler-Mail statt Lieferung an den Kunden', () => {
  const m = massteppichModell({ masse: '150 × 230 cm', route: 'SUPPLIER_DIRECT' });
  const [kettler] = bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails;
  assert.equal(kettler.lieferziel, 'kettler');
  assert.equal(kettler.kettlerAutomatisch, true);
  assert.equal(kettler.positionen.length, 1);
  assert.match(kettler.text, /Bestellmaß: 1 Stück 153 × 233 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln/);
  assert.match(kettler.text, /an unseren Kettelservice:\nBeispiel-Kettelei/);
  assert.equal(/direkt an unseren Kunden|Testkunde 4/.test(kettler.text), false, 'nicht an den Kunden');
  assert.equal(kettler.zielWaehlbar, false, 'Umschalten wuerde in den Direktversand zurueckfallen');
  // Ein Ziel fuer andere Gruppen desselben Lieferanten hebt die Regel bei Direktversand nicht auf.
  assert.equal(bestellmail({ modell: m, lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0].lieferziel, 'kettler');
  // Auch 2 m und mehr geht zum Kettler statt direkt an den Kunden.
  const gross = bestellmail({ modell: massteppichModell({ masse: '200 × 300 cm', route: 'SUPPLIER_DIRECT' }), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(gross.lieferziel, 'kettler');
  assert.equal(/direkt an unseren Kunden/.test(gross.text), false);
  // Ohne hinterlegten Kettler bleibt es beim Direktversand.
  assert.equal(bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_OHNE_KETTLER, jetzt: JETZT }).mails[0].lieferziel, 'kunde');
  // Baustellenlieferungen bleiben, wie sie sind.
  const bau = bestellmail({ modell: massteppichModell({ masse: '150 × 230 cm', route: 'SUPPLIER_TO_SITE' }), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(bau.lieferziel, 'baustelle');
});

test('Kettler gewaehlt, aber keine Anschrift hinterlegt: Position fehlt mit Grund', () => {
  const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_OHNE_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 0);
  assert.match(mail.fehlt[0].gruende.join(' '), /Anschrift unseres Kettelservice fehlt/);
});

// ------------------------------------------- Kettelpuffer +3 cm (Inhaber 2026-10-25, #1684)

test('Kettelpuffer: Zuschnittmass ist Fertigmass + 3 cm je Laenge und Breite, einmal - nicht je Kante', () => {
  assert.equal(KETTEL_PUFFER_CM, 3);
  assert.deepEqual(kettelZuschnitt(['Fertigmaß: 180 × 250 cm (Rechteck)']), { fertig: '180 × 250 cm', zuschnitt: '183 × 253 cm', form: 'Rechteck', breiteCm: 183, laengeCm: 253 });
  assert.deepEqual(kettelZuschnitt(['Fertigmaß: Ø 200 cm (Rund)']), { fertig: 'Ø 200 cm', zuschnitt: 'Ø 203 cm', form: 'Rund', breiteCm: 203, laengeCm: 203 });
  assert.equal(kettelZuschnitt(['Fertigmaß: 180 × 250 cm']).form, null, 'ohne Form');
  assert.equal(kettelZuschnitt(['Einfassung: Gekettelt']), null, 'ohne Fertigmass kein Zuschnittmass');
  assert.equal(kettelZuschnitt(['Fertigmaß: unbekannt']), null);
  assert.equal(kettelZuschnitt(['Fertigmaß: 0 × 250 cm']), null);
});

test('Kettelpuffer: 180 × 250 wird beim Kettler-Weg als 183 × 253 bestellt, Quelle und Wiederholung bleiben unveraendert', () => {
  const m = massteppichModell({ masse: '180 × 250 cm' });
  const erst = bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(erst.lieferziel, 'kettler');
  assert.match(erst.text, /Bestellmaß: 1 Stück 183 × 253 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln/);
  assert.deepEqual(erst.kettelPuffer.map(v => [v.fertigmass, v.zuschnittmass]), [['180 × 250 cm', '183 × 253 cm']]);
  // Fertigmass bleibt in den Daten (Kettler, Kundenansicht, Packhilfe) - getrennt vom Zuschnittmass.
  assert.deepEqual(erst.positionen[0].ausfuehrung.filter(z => z.startsWith('Fertigmaß:')), ['Fertigmaß: 180 × 250 cm (Rechteck)']);
  assert.deepEqual(m.gruppen[0].positionen[0].ausfuehrung.filter(z => z.startsWith('Fertigmaß:')), ['Fertigmaß: 180 × 250 cm (Rechteck)']);
  // Neu oeffnen, neu erzeugen: der Puffer kommt nicht ein zweites Mal dazu.
  for (let i = 0; i < 3; i += 1) assert.equal(bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0].text, erst.text);
  assert.equal(/186|256/.test(erst.text), false);
  // Von Hand "Kettler" gewaehlt: dieselbe Regel.
  const hand = bestellmail({ modell: m, lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.match(hand.text, /Bestellmaß: 1 Stück 183 × 253 cm \(Rechteck\)/);
});

test('Kettelpuffer: kettelt der Lieferant selbst, bleibt das Fertigmass mit Einfassung', () => {
  const mail = bestellmail({ modell: massteppichModell({ masse: '180 × 250 cm' }), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.match(mail.text, /1 Stück nach Maß, Fertigmaß 180 × 250 cm \(Rechteck\)\n {3}Einfassung: Gekettelt/);
  assert.equal(/Zuschnittmaß|183 × 253/.test(mail.text), false);
  assert.deepEqual(mail.kettelPuffer, []);
  // Ohne hinterlegten Kettler kettelt der Lieferant - auch dann kein Puffer.
  const ohne = bestellmail({ modell: massteppichModell({ masse: '180 × 250 cm' }), lieferant: 'A', stammdaten: STAMM_OHNE_KETTLER, jetzt: JETZT }).mails[0];
  assert.match(ohne.text, /1 Stück nach Maß, Fertigmaß 180 × 250 cm \(Rechteck\)\n {3}Einfassung: Gekettelt/);
});

test('Kettelpuffer: Ware ohne Ketteln bekommt auch beim Kettler-Weg keinen Puffer', () => {
  const mail = bestellmail({ modell: modell(), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kettler');
  assert.ok(mail.positionen.length > 0);
  assert.equal(/Zuschnittmaß|Kettelpuffer/.test(mail.text), false);
  assert.deepEqual(mail.kettelPuffer, []);
});

test('Kettelpuffer: runder Teppich wird mit Durchmesser + 3 cm bestellt', () => {
  const mail = bestellmail({ modell: massteppichModell({ masse: 'Ø 200 cm', form: 'Rund', quantity: 400 }), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kettler');
  assert.match(mail.text, /Bestellmaß: 1 Stück Ø 203 cm \(Rund\)[^\n]*\n {3}Referenz aufs Etikett: #T\d+-\d+ Info Kettler 200 rund\n/);
});

test('Kettelpuffer: passt das Zuschnittmass nicht mehr in die Rolle, wird geklaert statt still gekuerzt', () => {
  // Rolle 400 cm (Property "_Zuschnitt aus Rolle"): 400 × 500 waere 403 × 503 - zu breit.
  const mail = bestellmail({ modell: massteppichModell({ masse: '400 × 500 cm' }), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kettler');
  assert.equal(mail.positionen.length, 0);
  assert.equal(mail.text, null);
  assert.match(mail.fehlt[0].gruende.join(' · '), /Zuschnittmaß 403 × 503 cm \(Fertigmaß \+ 3 cm Kettelpuffer\) passt nicht in die Rollenbreite 400 cm – vor der Bestellung klären/);
  // Gedreht passt es: die kuerzere Seite zaehlt (397 + 3 = 400).
  const passt = bestellmail({ modell: massteppichModell({ masse: '500 × 397 cm' }), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(passt.fehlt.length, 0);
  assert.match(passt.text, /Bestellmaß: 1 Stück 503 × 400 cm/);
  // Kettelt der Lieferant selbst, gilt die Pruefung nicht.
  const lieferant = bestellmail({ modell: massteppichModell({ masse: '400 × 500 cm' }), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(lieferant.fehlt.length, 0);
});

test('Kettelpuffer: nur echtes Ketteln - Raummass, Matte, Band und Herstellereinfassung bleiben im Fertigmass', () => {
  for (const einfassung of ['ohne Einfassung', 'Zugeschnitten', 'Fertig eingefasst', 'Einfassband', 'Paspelband', 'Cover']) {
    const m = massteppichModell({ masse: '180 × 250 cm' });
    m.gruppen[0].positionen[0].ausfuehrung = ['Fertigmaß: 180 × 250 cm (Rechteck)', `Einfassung: ${einfassung}`];
    const mail = bestellmail({ modell: m, lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
    assert.equal(mail.fehlt.length, 0, einfassung);
    assert.match(mail.text, /Bestellmaß: 1 Stück 180 × 250 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln/, einfassung);
    assert.equal(/Zuschnittmaß|183/.test(mail.text), false, einfassung);
    assert.deepEqual(mail.kettelPuffer, [], einfassung);
    assert.equal(kopierText(m.gruppen[0]).includes('Zuschnitt'), false, einfassung);
  }
});

test('Kettelpuffer: andere Schreibweisen werden richtig gelesen oder geklaert, nie falsch gerechnet', () => {
  const z = t => kettelZuschnitt([`Fertigmaß: ${t}`])?.zuschnitt ?? null;
  assert.equal(z('180x250 cm'), '183 × 253 cm');
  assert.equal(z('180 x 250 cm (Rechteck)'), '183 × 253 cm');
  assert.equal(z('180,5 × 250 cm'), '183,5 × 253 cm');
  assert.equal(z('180 ×\n250 cm (Rechteck)'), '183 × 253 cm', 'Zeilenumbruch aus einer Bestellbearbeitung');
  assert.equal(z('1,80 × 2,50 m'), null, 'Meter: klaeren statt 4 × 5 cm');
  assert.equal(z('200 cm'), null, 'einzelnes Mass ohne Ø ist mehrdeutig');
  assert.equal(z('Ø 200 × 300 cm'), null);
  const m = massteppichModell({ masse: '180 × 250 cm' });
  m.gruppen[0].positionen[0].ausfuehrung = ['Fertigmaß: 1,80 × 2,50 m (Rechteck)', 'Einfassung: Gekettelt'];
  const mail = bestellmail({ modell: m, lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 0);
  assert.match(mail.fehlt[0].gruende.join(' · '), /Kein lesbares Fertigmaß .* von Hand klären/);
});

test('Kettelpuffer: auch die Kopierliste fuer Portal und eigene Mail nennt das Zuschnittmass', () => {
  const m = massteppichModell({ masse: '180 × 250 cm' });
  const p = m.gruppen[0].positionen[0];
  assert.equal(p.kettelZusatz, ' · über unseren Kettler: Zuschnitt 183 × 253 cm (+3 cm je Länge und Breite)');
  assert.match(kopierText(m.gruppen[0]), /1 Stück nach Maß · 180 × 250 cm · über unseren Kettler: Zuschnitt 183 × 253 cm \(\+3 cm je Länge und Breite\) \| Kd\.-Best\. #T4/);
});

test('Kettelpuffer: ohne bekannte Rollenbreite meldet der Dialog es, statt still zu bestellen', () => {
  const m = massteppichModell({ masse: '180 × 250 cm' });
  m.gruppen[0].positionen[0].ausRolleCm = null;
  const mail = bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.kettelPuffer[0].rolleUnbekannt, true);
  const mit = bestellmail({ modell: massteppichModell({ masse: '180 × 250 cm' }), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mit.kettelPuffer[0].rolleUnbekannt, false);
});

test('Kettler nur fuer Ware, nicht fuer Muster', () => {
  assert.throws(() => bestellmail({ modell: modell(), lieferant: 'A', art: 'muster', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }), LieferantenFehler);
});

test('Kettler-Regel und Vorschlag: gekettelt mit Fertigmass automatisch, ohne Fertigmass nur bei Kunden in der Naehe', () => {
  assert.equal(kettlerAutomatisch({ ausfuehrung: ['Fertigmaß: 150 × 230 cm', 'Einfassung: Gekettelt'] }), true);
  assert.equal(kettlerAutomatisch({ ausfuehrung: ['Fertigmaß: 400 × 500 cm', 'Einfassung: Gekettelt'] }), true, 'auch ueber 2 m');
  assert.equal(kettlerAutomatisch({ ausfuehrung: ['Fertigmaß: Ø 300 cm (Rund)', 'Einfassung: Gekettelt'] }), true, 'auch rund');
  assert.equal(kettlerAutomatisch({ ausfuehrung: ['Fertigmaß: 100 × 150 cm'] }), false, 'ohne Einfassung kein Kettler');
  for (const einfassung of ['ohne Einfassung', 'Zugeschnitten', 'Fertig eingefasst']) {
    assert.equal(kettlerAutomatisch({ ausfuehrung: ['Fertigmaß: 100 × 150 cm', `Einfassung: ${einfassung}`] }), false, einfassung);
  }
  for (const einfassung of ['Einfassband', 'Paspelband', 'Cover']) {
    assert.equal(kettlerAutomatisch({ ausfuehrung: ['Fertigmaß: 100 × 150 cm', `Einfassung: ${einfassung}`] }), true, einfassung);
  }
  assert.equal(kettlerAutomatisch({ ausfuehrung: ['Einfassung: Gekettelt'] }), false, 'ohne Fertigmass kann der Lieferant nicht zuschneiden');
  // Ziel im Dialog von Hand gewaehlt: die gekettelte Position wird fuer den Kettler vorgeschlagen.
  const gross = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.deepEqual(gross.kettlerVorschlag.map(v => [v.orderName, v.grund]), [['#T4', 'gekettelt – Ketteln beim Kettler']]);
  const p = { ausfuehrung: ['Einfassung: Gekettelt'] };
  assert.match(kettlerGrund(p, { plz: '13585', ort: 'Berlin' }), /in der Nähe \(13585 Berlin\)/);
  assert.match(kettlerGrund(p, { plz: '16515', ort: 'Oranienburg' }), /in der Nähe/);
  assert.equal(kettlerGrund(p, { plz: '80331', ort: 'München' }), null);
  assert.equal(kuerzereSeiteCm(['Fertigmaß: Ø 160 cm (Rund)']), 160);
  assert.equal(kuerzereSeiteCm(['Fertigmaß: 300 × 180 cm']), 180);
  assert.equal(kuerzereSeiteCm([]), null);
});

test('Uebersicht: Lieferant mit ueberfaelligen Posten steht vor A-Z', () => {
  const m = modell();
  const statusAlle = statusFuer(m, [
    [1, 1, { status: 'bestellt', bestelltAm: '2026-01-18T10:00:00Z' }],
    [2, 4, { status: 'bestellt', bestelltAm: '2026-01-01T10:00:00Z' }], // Lieferant B, 19 Tage -> Problem
  ]);
  const u = lieferantenUebersicht(m, { statusAlle, stammdaten: STAMM, jetzt: JETZT });
  assert.deepEqual(u.lieferanten.map(l => [l.id, l.ueberfaellig.problem]), [['B', 1], ['A', 0]]);
});

// ---- Wer kettelt: je Teppich, wenn der Lieferant selbst ketteln kann (Inhaber 2026-11-03)

const STAMM_KETTELT = pruefeStammdaten({ ...ROH, lieferanten: { ...ROH.lieferanten, A: { ...ROH.lieferanten.A, ware: { ...ROH.lieferanten.A.ware, kettelnMoeglich: true } } } });
const direktTeppich = (masse = '250 × 220 cm') => massteppichModell({ masse, quantity: 550, route: 'SUPPLIER_DIRECT' });
const idVon = m => m.gruppen[0].positionen[0].lineItemId;

test('Kettelweg: ohne Wahl entsteht keine Mail fuer den Teppich, der Dialog fragt', () => {
  const r = bestellmail({ modell: direktTeppich(), lieferant: 'A', stammdaten: STAMM_KETTELT, jetzt: JETZT });
  assert.equal(r.mails.length, 0, 'nichts darf auf einem nicht gewaehlten Weg bestellt werden');
  assert.equal(r.kettelwege.length, 1);
  assert.equal(r.kettelwege[0].orderName, '#T4');
  assert.equal(r.kettelwege[0].fertigmass, '250 × 220 cm');
  assert.equal(r.kettelwege[0].wahl, null);
});

test('Kettelweg: Lieferant kettelt - Fertigmass, Einfassung und Kundenanschrift, kein Zuschnitt', () => {
  const m = direktTeppich();
  const r = bestellmail({ modell: m, lieferant: 'A', kettelwege: `${idVon(m)}=lieferant`, stammdaten: STAMM_KETTELT, jetzt: JETZT });
  assert.equal(r.mails.length, 1);
  const mail = r.mails[0];
  assert.equal(mail.lieferziel, 'kunde');
  assert.equal(mail.kettelnBeimLieferanten, true);
  assert.equal(mail.kettelwegGewaehlt, false);
  assert.match(mail.text, /Fertigmaß 250 × 220 cm \(Rechteck\)\n {3}Einfassung: Gekettelt, umlaufend 11,20 m, Garn Ton in Ton\n {3}Bitte fertig gekettelt im Fertigmaß liefern\./);
  assert.match(mail.text, /direkt an unseren Kunden:\nTestkunde 4/);
  assert.equal(/Zuschnittmaß|Ohne Einfassung|Kettelservice/.test(mail.text), false);
  assert.deepEqual(mail.kettelPuffer, []);
  assert.equal(r.kettelwege[0].wahl, 'lieferant', 'die Wahl bleibt sichtbar und aenderbar');
});

test('Kettelweg: unser Kettler - Zuschnittmass an den Kettler, wie gewaehlt vermerkt', () => {
  const m = direktTeppich();
  const mail = bestellmail({ modell: m, lieferant: 'A', kettelwege: `${idVon(m)}=kettler`, stammdaten: STAMM_KETTELT, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kettler');
  assert.equal(mail.kettelwegGewaehlt, true);
  assert.equal(mail.kettelnBeimLieferanten, false);
  assert.match(mail.text, /Bestellmaß: 1 Stück 253 × 223 cm \(Rechteck\) – bitte so zuschneiden und berechnen, nicht ketteln/);
  assert.equal(/Testkunde 4|Bitte fertig gekettelt/.test(mail.text), false);
});

test('Kettelweg: ueber 200 cm kurzer Seite ist der Lieferant die Empfehlung, bis 200 cm gibt es keine', () => {
  const empfehlung = masse => bestellmail({ modell: direktTeppich(masse), lieferant: 'A', stammdaten: STAMM_KETTELT, jetzt: JETZT }).kettelwege[0].empfehlung;
  assert.equal(empfehlung('250 × 220 cm'), 'lieferant');
  assert.equal(empfehlung('201 × 400 cm'), 'lieferant');
  assert.equal(empfehlung('200 × 400 cm'), null);
  assert.equal(empfehlung('150 × 230 cm'), null);
});

test('Kettelweg: anderer offener Artikel bleibt bestellbar, solange der Teppich wartet', () => {
  const m = direktTeppich();
  m.gruppen[0].positionen.push(...modell().gruppen.find(g => g.lieferant === 'A').positionen);
  const r = bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTELT, jetzt: JETZT });
  assert.equal(r.kettelwege.length, 1);
  assert.equal(r.mails.length, 1);
  assert.equal(r.mails[0].positionen.some(p => p.orderName === '#T4'), false);
  assert.ok(r.mails[0].positionen.length > 0);
});

test('Kettelweg: schon bestellter Teppich wird nicht mehr gefragt', () => {
  const m = direktTeppich();
  const t4 = m.gruppen[0].positionen[0];
  const statusAlle = { [positionKey(t4.orderId, t4.lineItemId)]: { status: 'bestellt', bestelltAm: '2026-01-19T10:00:00Z' } };
  const r = bestellmail({ modell: m, lieferant: 'A', statusAlle, stammdaten: STAMM_KETTELT, jetzt: JETZT });
  assert.deepEqual(r.kettelwege, []);
  assert.equal(r.mails[0].text, null);
  assert.equal(r.mails[0].bereitsBestellt, 1);
});

test('Kettelweg: ohne eigenes Ketteln des Lieferanten bleibt die Kettler-Regel, ohne Kettler keine Frage', () => {
  const r = bestellmail({ modell: direktTeppich(), lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT });
  assert.deepEqual(r.kettelwege, []);
  assert.equal(r.mails[0].lieferziel, 'kettler');
  assert.equal(r.mails[0].kettelwegGewaehlt, false);
  const ohneKettler = pruefeStammdaten({ ...ROH, absender: { ...ROH.absender, kettelservice: undefined }, lieferanten: { ...ROH.lieferanten, A: { ...ROH.lieferanten.A, ware: { ...ROH.lieferanten.A.ware, kettelnMoeglich: true } } } });
  const direkt = bestellmail({ modell: direktTeppich(), lieferant: 'A', stammdaten: ohneKettler, jetzt: JETZT });
  assert.deepEqual(direkt.kettelwege, []);
  assert.equal(direkt.mails[0].lieferziel, 'kunde');
});

test('Kettelweg: Baustelle und Muster werden nie gefragt, unbekannte Wahl gilt als nicht gewaehlt', () => {
  const bau = massteppichModell({ masse: '250 × 220 cm', route: 'SUPPLIER_TO_SITE' });
  assert.deepEqual(bestellmail({ modell: bau, lieferant: 'A', stammdaten: STAMM_KETTELT, jetzt: JETZT }).kettelwege, []);
  assert.deepEqual(bestellmail({ modell: direktTeppich(), lieferant: 'A', art: 'muster', stammdaten: STAMM_KETTELT, jetzt: JETZT }).kettelwege, []);
  assert.deepEqual(leseKettelwege('gid://x/1=lieferant,gid://x/2=quatsch,=kettler,nur-text,'), { 'gid://x/1': 'lieferant' });
  const m = direktTeppich();
  assert.equal(bestellmail({ modell: m, lieferant: 'A', kettelwege: `${idVon(m)}=quatsch`, stammdaten: STAMM_KETTELT, jetzt: JETZT }).mails.length, 0);
});

test('Kettelweg: Ware, die sonst zu uns kommt, wird nicht gefragt und waehlt ihr Ziel wie bisher', () => {
  const m = massteppichModell({ masse: '250 × 220 cm' });
  const r = bestellmail({ modell: m, lieferant: 'A', kettelwege: `${idVon(m)}=lieferant`, stammdaten: STAMM_KETTELT, jetzt: JETZT });
  assert.deepEqual(r.kettelwege, []);
  assert.equal(r.mails[0].lieferziel, 'kettler');
  assert.equal(r.mails[0].kettelnBeimLieferanten, false);
  assert.equal(r.mails[0].zielWaehlbar, true);
  assert.equal(bestellmail({ modell: m, lieferant: 'A', ziel: 'kunde', stammdaten: STAMM_KETTELT, jetzt: JETZT }).mails[0].lieferziel, 'kunde');
});

test('Kettelweg: die Kopierliste legt sich bei Direktversand nicht auf den Kettler fest', () => {
  const m = direktTeppich();
  assert.equal(m.gruppen[0].positionen[0].kettelZusatz, ' · gekettelt, Weg vor der Bestellung klären: Fertigmaß 250 × 220 cm, für unseren Kettler Zuschnitt 253 × 223 cm');
});

test('bezugswegHinweis: Massware aus der Rolle nach PLZ getrennt, je Auftrag einmal', () => {
  const adressen = new Map([
    ['o1', { plz: '16515', ort: 'Teststadt' }],
    ['o2', { plz: '80331', ort: 'Fernstadt' }],
    ['o3', { plz: '', ort: 'Ohneplz' }],
    ['o4', { plz: '10115', ort: 'Berlin' }],
  ]);
  const hinweis = bezugswegHinweis([
    { orderId: 'o1', orderName: '#T1', ausRolleCm: 400 },
    { orderId: 'o1', orderName: '#T1', ausRolleCm: 400 },
    { orderId: 'o2', orderName: '#T2', ausRolleCm: 400 },
    { orderId: 'o3', orderName: '#T3', ausRolleCm: 400 },
    { orderId: 'o4', orderName: '#T4', ausRolleCm: null },
  ], adressen);
  assert.deepEqual(hinweis.nah, [{ orderName: '#T1', ort: '16515 Teststadt' }]);
  assert.deepEqual(hinweis.weit, [{ orderName: '#T2', ort: '80331 Fernstadt' }]);
  assert.deepEqual(bezugswegHinweis(), { nah: [], weit: [] });
});

test('bezugsweg in der Bestellmail: zum Kettler ist der Weg schon entschieden', () => {
  const offen = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.ok(Array.isArray(offen.bezugsweg.nah) && Array.isArray(offen.bezugsweg.weit));
  const kettler = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.deepEqual(kettler.bezugsweg, { nah: [], weit: [] });
});

// ---------------------------------------------------------------- Lagerware (#1995)

test('Lagerware: nie in der Bestellmail an den Lieferanten, sondern als "aus eigenem Lager – nicht bestellen"', () => {
  const m = modell();
  assert.equal(markiereLagerware(m, [{ skuPraefix: 'TEST-A-1', hinweis: 'Rolle im Lager' }]), 1);
  const mail = bestellmail({ modell: m, lieferant: 'A', art: 'ware', gruppe: 'A|SUPPLIER_TO_TP|TP', ziel: 'laden', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 0, 'die einzige bestellbare Position ist Lagerware');
  assert.equal(mail.text, null);
  assert.equal(mail.mailto, null);
  assert.equal(mail.bereitsBestellt, 0, 'Lagerware ist nicht "schon bestellt"');
  assert.deepEqual(mail.ohneBestellung.map(f => [f.titel, f.gruende]), [['Testdiele Eiche', ['aus eigenem Lager – nicht bestellen']]]);
  const d = lieferantDetail(m, 'A', { stammdaten: STAMM, jetzt: JETZT });
  assert.equal(d.ware.zuBestellen.some(x => x.artikelnummer === 'A-4711'), false);
  const eigen = d.ware.eigenerBestand.find(x => x.artikelnummer === 'A-4711');
  assert.equal(eigen?.lagerware, true);
  assert.equal(eigen?.lagerHinweis, 'Rolle im Lager');
});

test('Lagerware per Vermerk "aus Lager" (ohne Regel) und als Altfall "bestellt": keine Mail, kein Nachfassen', () => {
  const m = modell();
  const statusAlle = statusFuer(m, [[1, 1, { status: 'bestellt', ueber: 'lager', bestelltAm: '2026-01-01T10:00:00Z' }]]);
  const mail = bestellmail({ modell: m, lieferant: 'A', statusAlle, stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.equal(mail.positionen.length, 0);
  const d = lieferantDetail(m, 'A', { statusAlle, stammdaten: STAMM, jetzt: JETZT });
  assert.deepEqual(d.ueberfaelligePositionen, [], 'seit 19 Tagen "bestellt", aber nichts beim Lieferanten nachzufragen');
  assert.ok(d.ware.eigenerBestand.some(x => x.artikelnummer === 'A-4711'));
});

// ---- Kettelpuffer bei mehreren Stuecken und gemischten Kettelwegen (#1684)

/** Zwei gleiche Massteppiche 180 × 250 in einer Bestellung: jedes Stueck ist eine eigene Position. */
function zweiStueckeModell(route = 'SUPPLIER_TO_TP') {
  const stueck = (id, gruppe) => zeile({ id, sku: null, title: 'Testteppich nach Maß', variantTitle: 'Sandbeige (036)', quantity: 450, preis: '0.39',
    einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-TNM'], ['farbnummer', '036'], ['bestelleinheit', 'lfm'], ['route', route]],
    custom: [['preis_pro_001_qm', 'true']],
    attrs: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Form', value: 'Rechteck' }, { key: 'Maße', value: '180 × 250 cm' },
      { key: '_Zuschnitt aus Rolle', value: '400 cm' }, { key: '_Gruppe', value: gruppe }] });
  return aufbereiten({ orders: [bestellung(5, [stueck(30, 'Kx1'), stueck(31, 'Kx2')])] }, { jetzt: JETZT });
}

test('Kettelpuffer: zwei gleiche Stuecke - jedes einzeln 183 × 253, nie aufaddiert oder doppelt', () => {
  const m = zweiStueckeModell();
  const mail = bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(mail.lieferziel, 'kettler');
  assert.deepEqual(mail.kettelPuffer.map(v => [v.fertigmass, v.zuschnittmass]), [['180 × 250 cm', '183 × 253 cm'], ['180 × 250 cm', '183 × 253 cm']]);
  assert.equal(mail.text.match(/Bestellmaß: 1 Stück 183 × 253 cm/g)?.length, 2);
  assert.equal(/186|256|363|366|503|506/.test(mail.text), false, 'keine Doppelzugabe, nichts zusammengezaehlt');
  // Wiederholt erzeugt: gleiches Ergebnis, Fertigmass in den Quelldaten unveraendert.
  assert.equal(bestellmail({ modell: m, lieferant: 'A', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0].text, mail.text);
  for (const p of m.gruppen[0].positionen) assert.ok(p.ausfuehrung.includes('Fertigmaß: 180 × 250 cm (Rechteck)'));
});

test('Kettelpuffer: gemischte Kettelwege - nur das Stueck fuer unseren Kettler bekommt +3 cm', () => {
  const m = zweiStueckeModell('SUPPLIER_DIRECT');
  const [a, b] = m.gruppen[0].positionen.map(p => p.lineItemId);
  const r = bestellmail({ modell: m, lieferant: 'A', kettelwege: `${a}=kettler,${b}=lieferant`, stammdaten: STAMM_KETTELT, jetzt: JETZT });
  const kettler = r.mails.find(x => x.lieferziel === 'kettler');
  const direkt = r.mails.find(x => x.lieferziel !== 'kettler');
  assert.deepEqual(kettler.kettelPuffer.map(v => [v.lineItemId, v.zuschnittmass]), [[a, '183 × 253 cm']]);
  assert.equal(kettler.text.match(/Bestellmaß: 1 Stück 183 × 253 cm/g)?.length, 1);
  assert.deepEqual(direkt.kettelPuffer, []);
  assert.match(direkt.text, /1 Stück nach Maß, Fertigmaß 180 × 250 cm \(Rechteck\)\n {3}Einfassung: Gekettelt/);
  assert.equal(/Zuschnittmaß|183 × 253/.test(direkt.text), false);
});

test('Kettelpuffer: weitere Formen bekommen die Zugabe auf das umschliessende Rechteck', () => {
  const z = t => kettelZuschnitt([`Fertigmaß: ${t}`])?.zuschnitt ?? null;
  assert.equal(z('200 × 100 cm (Halbrund)'), '203 × 103 cm');
  assert.equal(z('150 × 150 cm (Viertelkreis)'), '153 × 153 cm');
  assert.equal(z('200 × 300 cm (Oval mit geraden Seiten)'), '203 × 303 cm');
  assert.equal(kettelZuschnitt(['Fertigmaß: 200 × 200 cm (Sechseck)']).form, 'Sechseck');
});

// ------------------------------------------- Grosshandelsname und Kollektionen ohne Raummass (Inhaber 06.12.2026)

const TESTLINIE = [['lieferant_produktname', 'Teppichboden Testflor 400 cm Testlinie 901'], ['lieferant_kollektion', 'Testlinie 901']];
const STAMM_TESTLINIE = mitA({ ware: { ...ROH.lieferanten.A.ware, ohneRaummass: ['Testlinie'] } });

test('Grosshandelsname steht in jeder Warenposition, ohne ihn bleibt die Mail wie bisher', () => {
  const mit = bestellmail({ modell: massteppichModell({ einkaufExtra: TESTLINIE }), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.match(mit.text, /\n1\. A-TNM, Farbe 036 – Teppichboden Testflor 400 cm Testlinie 901\n {3}/);
  const ohne = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'laden', stammdaten: STAMM_KETTLER, jetzt: JETZT }).mails[0];
  assert.equal(ohne.text.includes('Bezeichnung:'), false);
});

test('Kollektion ohne Raummass: volle Rollenbreite + 3 cm Puffer auf der Laenge, in Laufmetern', () => {
  const m = massteppichModell({ masse: '306 × 419 cm', einkaufExtra: TESTLINIE });
  const mail = bestellmail({ modell: m, lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_TESTLINIE, jetzt: JETZT }).mails[0];
  assert.match(mail.text, /Bestellmaß: 1 Stück, 4,22 lfm volle Rollenbreite \(400 × 422 cm\) – bitte so zuschneiden und berechnen, nicht ketteln\n {3}Referenz aufs Etikett: #T4-1 Info Kettler 306x419\n/);
  assert.equal(/309 × 422 cm \(Rechteck\)|Fertigmaß: 306/.test(mail.text), false, 'kein Raummass-Zuschnitt, kein Fertigmass beim Lieferanten');
  assert.deepEqual(mail.kettelPuffer.map(v => v.zuschnittmass), ['volle Rollenbreite 400 cm × 422 cm Länge']);
  assert.deepEqual(mail.fehlt, []);
  // Andere Kollektion beim selben Lieferanten: Raummass wie bisher (Fertigmass + 3 cm).
  const normal = bestellmail({ modell: massteppichModell({ masse: '306 × 419 cm' }), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_TESTLINIE, jetzt: JETZT }).mails[0];
  assert.match(normal.text, /Bestellmaß: 1 Stück 309 × 422 cm \(Rechteck\)/);
});

test('Kollektion ohne Raummass: passt das Fertigmass nicht in die Rolle, wird nicht bestellt', () => {
  const mail = bestellmail({ modell: massteppichModell({ masse: '450 × 500 cm', einkaufExtra: TESTLINIE }), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_TESTLINIE, jetzt: JETZT }).mails[0];
  assert.match(mail.fehlt.flatMap(f => f.gruende).join(' '), /Kollektion ohne Raummaß: Fertigmaß .* passt nicht in die Rollenbreite 400 cm/);
});

test('Stammdaten: ohneRaummass nur als Textliste, Puffer 0-30 cm, sonst 3 cm', () => {
  assert.deepEqual(STAMM_TESTLINIE.lieferanten.A.ware.ohneRaummass, ['Testlinie']);
  assert.equal(STAMM_TESTLINIE.lieferanten.A.ware.ohneRaummassPufferCm, 3);
  assert.deepEqual(mitA({ ware: { ...ROH.lieferanten.A.ware, ohneRaummass: 'Testlinie' } }).lieferanten.A.ware.ohneRaummass, []);
  assert.equal(mitA({ ware: { ...ROH.lieferanten.A.ware, ohneRaummassPufferCm: 8 } }).lieferanten.A.ware.ohneRaummassPufferCm, 8);
  assert.equal(mitA({ ware: { ...ROH.lieferanten.A.ware, ohneRaummassPufferCm: 99 } }).lieferanten.A.ware.ohneRaummassPufferCm, 3);
  for (const leer of [null, '', '  ', false, []]) {
    assert.equal(mitA({ ware: { ...ROH.lieferanten.A.ware, ohneRaummassPufferCm: leer } }).lieferanten.A.ware.ohneRaummassPufferCm, 3, `leer (${JSON.stringify(leer)}) = Standard, nie 0`);
  }
  assert.equal(mitA({ ware: { ...ROH.lieferanten.A.ware, ohneRaummassPufferCm: '0' } }).lieferanten.A.ware.ohneRaummassPufferCm, 0, 'ausdruecklich 0 bleibt 0');
});

test('volle Rollenbreite: quer braucht den Kettelpuffer, Laenge wird auf ganze cm aufgerundet', () => {
  const aus = m => [`Fertigmaß: ${m} (Rechteck)`, 'Einfassung: Gekettelt'];
  assert.match(volleBreiteZuschnitt(aus('398 × 500 cm'), 400).fehler, /passt nicht in die Rollenbreite 400 cm/, '398 + 3 cm Puffer > 400');
  const ok = volleBreiteZuschnitt(aus('397 × 500 cm'), 400);
  assert.equal(ok.zuschnitt, 'volle Rollenbreite 400 cm × 503 cm Länge');
  const halb = volleBreiteZuschnitt(aus('306 × 419 cm'), 400, 2.4);
  assert.equal(halb.laengeCm, 422, '421,4 cm wird 422 cm, nie 421');
  assert.equal(halb.lfm, 4.22);
});

// ------------------------------------------- Kurzfassung der Warenmail (Inhaber 07.12.2026)

const ALTE_SAETZE = /Menge:|Bezeichnung:|Unsere Kundennummer|Ohne Einfassung|Bitte die Kommission gut lesbar|wir bestellen folgende Ware|Art\.-Nr\.|Farb-Nr\.|Wir holen selbst ab|Bitte bestätigen Sie|Bitte bestätige/;
const STAMM_ABHOLUNG_DU = mitA({ ware: { ...ROH.lieferanten.A.ware, kettlerAbholort: 'Musterstadt', ohneRaummass: ['Testlinie'] }, mail: { anrede: 'Hallo Mira,', duzen: true }, kundennummer: 'KD050' });

test('Kurzmail Abholung: genau der Aufbau aus der Vorgabe des Inhabers, Du-Form, Kettler-Weg mit voller Rollenbreite', () => {
  const m = massteppichModell({ masse: '306 × 419 cm', einkaufExtra: [...TESTLINIE, ['artikelnummer', 'TEPSOLI04_011'], ['farbnummer', '11']] });
  const mail = bestellmail({ modell: m, lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_ABHOLUNG_DU, jetzt: JETZT }).mails[0];
  assert.equal(mail.text, [
    'Hallo Mira,', '',
    'bitte zur Abholung bereitlegen (Musterstadt), nicht liefern. Kd.-Nr. KD050.', '',
    // Benutzer 09.12.2026: Bestellmass eindeutig, Referenz mit Kettelmass ausdruecklich als Info fuer unseren Kettler.
    'Hinweis: „Info Kettler“ in der Referenz ist das Fertigmaß für unseren Kettler, nur zur Kennzeichnung – bitte nicht ketteln. Geschnitten und berechnet wird nur das Bestellmaß. Alle Maße in cm.', '',
    '1. TEPSOLI04_011, Farbe 11 – Teppichboden Testflor 400 cm Testlinie 901',
    '   Bestellmaß: 1 Stück, 4,22 lfm volle Rollenbreite (400 × 422 cm) – bitte so zuschneiden und berechnen, nicht ketteln',
    '   Referenz aufs Etikett: #T4-1 Info Kettler 306x419', '',
    'Bitte jedes Stück auf die kurze Seite rollen (z. B. 220 × 400 cm: Rolle 220 cm lang).',
    'Bitte die Referenz je Stück vollständig aufs Etikett schreiben; Bestätigung mit Referenz und Tag, ab dem die Ware abholbereit ist.', '',
    'Viele Grüße', 'Erika Beispiel', 'Beispielhandel GmbH',
  ].join('\n'));
});

test('Kurzmail je Ziel: Einleitungszeile mit Ziel und Kundennummer, Position in vier Zeilen, Kommission in Position und Schlusssatz, keine alten Sätze', () => {
  const ziele = [
    ['kunde', STAMM, /^bitte direkt an unsere Kunden liefern \(Anschrift je Kommission unten\)\. Kd\.-Nr\. K-000001\.$/, /Kommission #T4 – Lieferanschrift:\n {3}Testkunde 4\n {3}Testweg 4\n {3}00000 Musterstadt\n {3}Deutschland\n {3}Tel\. \+49 000 0000/],
    ['laden', STAMM, /^bitte an unsere Lieferanschrift \(unten\) liefern\. Kd\.-Nr\. K-000001\.$/, /Lieferanschrift:\nBeispielhandel GmbH\nMusterweg 1\n00000 Musterstadt/],
    ['kettler', STAMM, /^bitte an unseren Kettelservice liefern \(Anschrift unten\)\. Kd\.-Nr\. K-000001\.$/, /Lieferung an unseren Kettelservice:\nBeispiel-Kettelei\nKettelweg 5\n00001 Musterstadt\nTel\. \+49 30 2222222/],
    ['kettler', STAMM_ABHOLUNG, /^bitte zur Abholung bereitlegen \(Niederlassung Musterstadt\), nicht liefern\. Kd\.-Nr\. K-000001\.$/, /^(?![\s\S]*Kettelweg)/],
  ];
  for (const [ziel, stamm, einleitung, anschrift] of ziele) {
    const mail = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel, stammdaten: stamm, jetzt: JETZT }).mails[0];
    const zeilen = mail.text.split('\n');
    assert.match(zeilen[2], einleitung, ziel);
    assert.match(mail.text, anschrift, ziel);
    assert.equal(ALTE_SAETZE.test(mail.text), false, `${ziel}: ${mail.text}`);
    // Position: Kopf, Menge/Zuschnitt, Ausfuehrung, Kommission.
    // Kettler-Weg: Bestellmass-Zeile und Referenz mit Kettelmass statt Kommission (Benutzer 09.12.2026).
    if (ziel === 'kettler') assert.match(mail.text, /\n1\. A-TNM, Farbe 036\n {3}Bestellmaß: 1 Stück [^\n]+\n {3}Referenz aufs Etikett: #T4-1 Info Kettler 250x310\n/, ziel);
    else assert.match(mail.text, /\n1\. A-TNM, Farbe 036\n {3}1 Stück nach Maß, (Fertig|Zuschnitt)maß [^\n]+\n(?: {3}Einfassung[^\n]*\n)? {3}Kommission #T4/, ziel);
    // Schlusssatz: Bestaetigung mit Kommission bzw. Referenz (die AB-Zuordnung braucht sie).
    assert.match(zeilen[zeilen.length - 5], ziel === 'kettler' ? /^Bitte .*Referenz/ : /^Bitte .*Kommission/, ziel);
    assert.ok(mail.text.split('\n\n').length <= (ziel === 'kettler' ? 8 : 7), `${ziel}: kurze Mail`);
  }
  // Sie und Du bekommen denselben Aufbau, ohne Anrede-Formen im Text.
  const sie = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kunde', stammdaten: STAMM, jetzt: JETZT }).mails[0].text;
  const du = bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kunde', stammdaten: mitA({ mail: { duzen: true } }), jetzt: JETZT }).mails[0].text;
  assert.equal(/\b(Sie|Ihre?[mnrs]?|euch?|euer|dir|dich)\b/.test(sie.replace(/^[^\n]*\n/, '')), false);
  assert.equal(/\b(Sie|Ihre?[mnrs]?|euch?|euer|dir|dich)\b/.test(du), false);
});

test('Kurzmail Direktversand: Anschrift bleibt vollstaendig, Ziel steht in der Einleitung', () => {
  const direkt = zeile({ id: 7, sku: 'TEST-B-2', title: 'Testmatte', variantTitle: 'Rot',
    einkauf: [['lieferant', 'B'], ['artikelnummer', 'B-78'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_DIRECT'], ['neutralversand', 'VERIFIED']] });
  const m = aufbereiten({ orders: [bestellung(5, [direkt])] }, { jetzt: JETZT });
  const mail = bestellmail({ modell: m, lieferant: 'B', stammdaten: STAMM, jetzt: JETZT }).mails[0];
  assert.match(mail.text, /\n\nbitte direkt an unseren Kunden liefern \(Anschrift unten\)\.\n\n1\. B-78\n {3}1 Stück\n {3}Kommission #T5 · Testkunde 5\n\nLieferung direkt an unseren Kunden:\nTestkunde 5\nTestweg 5\n00000 Musterstadt\nDeutschland\n\nBitte mit Liefertermin und unserer Kommission bestätigen\./);
  assert.equal(ALTE_SAETZE.test(mail.text), false, mail.text);
});

const rollenModell = () => aufbereiten({ orders: [bestellung(4, [zeile({ id: 30, sku: 'TEST-QUALI-1Q00-400', title: 'Testquali Teppichboden', variantTitle: '400 cm', quantity: 1,
  einkauf: [['lieferant', 'A'], ['artikelnummer', 'TEST-QUALI-1Q00-400'], ['farbnummer', '1Q00'], ['bestelleinheit', 'lfm'], ['route', 'SUPPLIER_TO_TP']], custom: [['rollenbreite', '4']],
  attrs: [{ key: 'Gewünschte Länge', value: '500 cm' }] })])] }, { jetzt: JETZT });

test('Fakturasperre: entfaellt bei reiner Rollenware (Teppichboden), bleibt bei anderer Ware als ein kurzer Satz', () => {
  const stamm = pruefeStammdaten({ lieferanten: { A: { ware: { fakturasperre: true } } } });
  const rolle = bestellmail({ modell: rollenModell(), lieferant: 'A', ziel: 'laden', stammdaten: stamm, jetzt: JETZT }).mails[0];
  assert.equal(rolle.positionen.length, 1);
  assert.equal(rolle.positionen[0].rollenware, true, 'Warengruppe Rolle erkannt');
  assert.equal(/Fakturasperre/.test(rolle.text), false);
  assert.equal(rolle.fakturasperre, false, 'die Oberflaeche zeigt dann keinen Hinweis "steht in der Mail"');
  // Andere Ware (Pakete) beim selben Lieferanten: Satz bleibt, ein Satz.
  const paket = bestellmail({ modell: modell(), lieferant: 'A', gruppe: 'A|SUPPLIER_TO_TP|TP', ziel: 'laden', stammdaten: stamm, jetzt: JETZT }).mails[0];
  assert.equal(paket.positionen[0].rollenware, false);
  assert.equal(paket.text.match(/Fakturasperre/g)?.length, 1);
  assert.match(paket.text, /\nBitte Fakturasperre setzen und an den Außendienst weiterleiten, damit er unsere Preise vor der Rechnung hinterlegt\.\n/);
  assert.equal(paket.fakturasperre, true);
  // Gemischt: eine Position ohne Rollenware reicht, damit der Satz bleibt.
  const mix = bestellmail({ modell: herstellerWareModell('A'), lieferant: 'A', ziel: 'laden', stammdaten: stamm, jetzt: JETZT }).mails[0];
  assert.ok(mix.positionen.some(p => p.rollenware) && mix.positionen.some(p => !p.rollenware));
  assert.match(mix.text, /Fakturasperre/);
});

test('Kurzmail: die Schwaerzung fuers Telegram entfernt auch in der neuen Form alle Kundendaten', () => {
  const text = schwaerzeMailText(bestellmail({ modell: massteppichModell(), lieferant: 'A', ziel: 'kunde', stammdaten: STAMM, jetzt: JETZT }).mails[0].text);
  for (const verboten of ['Testkunde', 'Testweg', '00000 Musterstadt', '+49 000 0000', 'Tel.']) assert.equal(text.includes(verboten), false, `"${verboten}" in ${text}`);
  assert.match(text, /Kommission #T4\n/);
  const direkt = zeile({ id: 7, sku: 'TEST-B-2', title: 'Testmatte', variantTitle: 'Rot',
    einkauf: [['lieferant', 'B'], ['artikelnummer', 'B-78'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_DIRECT'], ['neutralversand', 'VERIFIED']] });
  const d = schwaerzeMailText(bestellmail({ modell: aufbereiten({ orders: [bestellung(5, [direkt])] }, { jetzt: JETZT }), lieferant: 'B', stammdaten: STAMM, jetzt: JETZT }).mails[0].text);
  for (const verboten of ['Testkunde', 'Testweg', 'Musterstadt']) assert.equal(d.includes(verboten), false, `"${verboten}" in ${d}`);
});

test('Fakturasperre entfaellt auch beim Massteppich ohne bekannte Rollenbreite', () => {
  const st = pruefeStammdaten({ lieferanten: { A: { ware: { fakturasperre: true } } } });
  const m = massteppichModell({ mitRolle: false });
  assert.ok(m.gruppen.flatMap(g => g.positionen).some(p => p.ausRolleCm === null && p.rollenware === true), 'ohne Rollenbreite trotzdem Rollenware');
  const mail = bestellmail({ modell: m, lieferant: 'A', ziel: 'laden', stammdaten: st, jetzt: JETZT }).mails[0];
  assert.equal(/Fakturasperre/.test(mail.text), false);
});

test('Rollenware: Bestellmail bittet immer, auf die kurze Seite zu rollen (Inhaber 09.12.2026), Pakete nicht', () => {
  const stamm = pruefeStammdaten({ lieferanten: { A: { ware: {} } } });
  const rolle = bestellmail({ modell: rollenModell(), lieferant: 'A', ziel: 'laden', stammdaten: stamm, jetzt: JETZT }).mails[0];
  assert.match(rolle.text, /\nBitte jedes Stück auf die kurze Seite rollen \(z\. B\. 220 × 400 cm: Rolle 220 cm lang\)\.\n/);
  assert.ok(rolle.text.indexOf('kurze Seite') < rolle.text.indexOf('Bitte mit Liefertermin'), 'vor der Bitte um Bestaetigung');
  const paket = bestellmail({ modell: modell(), lieferant: 'A', gruppe: 'A|SUPPLIER_TO_TP|TP', ziel: 'laden', stammdaten: stamm, jetzt: JETZT }).mails[0];
  assert.equal(/kurze Seite/.test(paket.text), false);
});

test('Etikett-Referenz (Benutzer 09.12.2026): Nummer und Position getrennt vom Kettelmass, Form, ohne Ketteln nur die Nummer', () => {
  const z = t => kettelZuschnitt([`Fertigmaß: ${t}`]);
  assert.equal(etikettReferenz({ orderName: '#1292', positionNr: 1 }, z('200 × 300 cm (Rechteck)')), '#1292-1 Info Kettler 200x300');
  assert.equal(etikettReferenz({ orderName: '#1292', positionNr: 2 }, z('200 × 300 cm (Oval)')), '#1292-2 Info Kettler 200x300 oval');
  assert.equal(etikettReferenz({ orderName: '#1292', positionNr: 3 }, z('Ø 200 cm (Rund)')), '#1292-3 Info Kettler 200 rund');
  assert.equal(etikettReferenz({ orderName: '#1292', positionNr: 4 }, null), '#1292-4');
  assert.equal(etikettReferenz({ orderName: '#1292', positionNr: 5 }, { fehler: 'passt nicht' }), '#1292-5');
  // Ohne Positionsnummer (alte Daten) nur die Kommission; das Kettelmass kommt nie aus dem Zuschnitt.
  assert.equal(etikettReferenz({ orderName: '#1292' }, z('180 × 250,5 cm')), '#1292 Info Kettler 180x250,5');
  // Volle Rollenbreite: Kettelmass bleibt das Fertigmass, nicht 400 × 203.
  const vb = volleBreiteZuschnitt(['Fertigmaß: 200 × 300 cm'], 400);
  assert.equal(etikettReferenz({ orderName: '#1292', positionNr: 1 }, vb), '#1292-1 Info Kettler 200x300');
});

// ------------------------------------------- Gemeinsamer Zuschnitt (Inhaber 14.12.2026, Fall #1303)

function dreiTeppicheModell(stuecke = [['50 × 80 cm', 40], ['80 × 90 cm', 72], ['240 × 320 cm', 768]], extra = [...TESTLINIE, ['artikelnummer', 'TEPASTR4_262'], ['farbnummer', '262']], produktFelder = []) {
  const teile = stuecke.map(([masse, quantity], i) => zeile({ id: 30 + i, sku: null, title: 'Testteppich nach Maß', variantTitle: 'Taupe (262)', quantity, preis: '0.39',
    einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-TNM'], ['farbnummer', '262'], ['bestelleinheit', 'lfm'], ['route', 'SUPPLIER_TO_TP'], ...extra],
    custom: [['preis_pro_001_qm', 'true'], ...produktFelder],
    attrs: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Form', value: 'Rechteck' }, { key: 'Maße', value: masse }, { key: '_Zuschnitt aus Rolle', value: '400 cm' }, { key: '_Gruppe', value: 'Kabc' }] }));
  return aufbereiten({ orders: [bestellung(4, teile, { shippingAddress: { name: 'Testkunde 4', address1: 'Testweg 4', zip: '00000', city: 'Musterstadt', country: 'Deutschland', phone: '+49 000 0000' } })] }, { jetzt: JETZT });
}

test('Gemeinsamer Zuschnitt (#1303): drei Kettelteppiche Testlinie = EIN Stück 400 × 323 cm statt 3,79 lfm einzeln', () => {
  const mail = bestellmail({ modell: dreiTeppicheModell(), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_ABHOLUNG_DU, jetzt: JETZT }).mails[0];
  assert.match(mail.text, /\n1\. [^\n]+\n {3}Bestellmaß: 1 Stück 400 × 323 cm \(volle Rollenbreite, 3,23 lfm\) – bitte als EIN zusammenhängendes Stück zuschneiden und berechnen, nicht ketteln\n/);
  assert.match(mail.text, /Daraus macht unser Kettler 3 Teppiche \(Fertigmaße in cm\): 50 × 80, 80 × 90, 240 × 320\n/);
  assert.equal((mail.text.match(/Bestellmaß:/g) ?? []).length, 1, 'nur eine Bestellposition');
  assert.equal((mail.text.match(/Referenz aufs Etikett: #T4-\d Info Kettler/g) ?? []).length, 3, 'je Position eine Referenzzeile');
  assert.match(mail.text, /Referenz aufs Etikett: #T4-1 Info Kettler 50x80\n/);
  assert.match(mail.text, /Info Kettler“ in der Referenz ist das Fertigmaß/);
  // Pruefung AB/Lieferschein: alle drei Positionen tragen dasselbe Bestellmass 400 x 323.
  const bms = Object.values(mail.bestellmasse);
  assert.equal(bms.length, 3);
  for (const bm of bms) { assert.deepEqual(bm.bestellt, { b: 400, l: 323 }); assert.equal(bm.gemeinsam, true); }
  // AB nennt das Gesamtstueck (und evtl. die Fertigmasse als Zusatzinfo): passt, nie "Kettelmass statt Bestellmass".
  assert.equal(befundBeleg(sauberesBestellmass(bms[0]), [{ b: 400, l: 323 }]).ergebnis, 'passt');
  assert.equal(befundBeleg(sauberesBestellmass(bms[0]), [{ b: 323, l: 400 }, { b: 240, l: 320 }, { b: 50, l: 80 }]).ergebnis, 'passt');
  // Schneidet der Lieferant dagegen nur ein Fertigmass, schlaegt die Pruefung an.
  assert.equal(befundBeleg(sauberesBestellmass(bms[0]), [{ b: 240, l: 320 }]).ergebnis, 'kettelmass');
});

test('Gemeinsamer Zuschnitt: ein einzelner Teppich und Ware mit Raummass bleiben wie bisher', () => {
  const einzeln = bestellmail({ modell: dreiTeppicheModell([['240 × 320 cm', 768]]), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_ABHOLUNG_DU, jetzt: JETZT }).mails[0];
  assert.match(einzeln.text, /Bestellmaß: 1 Stück, 2,43 lfm volle Rollenbreite \(400 × 243 cm\)/);
  const raummass = bestellmail({ modell: dreiTeppicheModell(undefined, []), lieferant: 'A', ziel: 'kettler', stammdaten: STAMM_ABHOLUNG, jetzt: JETZT }).mails[0];
  assert.equal(raummass.text.includes('Daraus macht unser Kettler'), false);
  assert.equal((raummass.text.match(/Bestellmaß:/g) ?? []).length, 3, 'Raummass: je Teppich ein Zuschnitt');
});

test('Gemeinsamer Zuschnitt: Modell-Variante (Vermerk "bestellt") rechnet wie die Mail, auch ab neun Stücken beide Ausrichtungen', () => {
  const modell = dreiTeppicheModell();
  const stA = stammdatenFuer(STAMM_ABHOLUNG_DU, 'A');
  const positionen = modell.auftraege[0].positionen;
  const gruppen = gemeinsameZuschnitteAusModell(positionen, stA);
  assert.equal(gruppen.size, 3);
  const b = [...gruppen.values()][0];
  assert.deepEqual([b.plan.rolleCm, b.plan.laengeCm], [400, 323]);
  assert.match(schnittLage(b, positionen[2].lineItemId), /^Lage: 0 cm von links, 0 cm vom Anfang, Platz 243 × 323 cm$/);
  const bm = kettlerBestellmass(positionen[2], stA, { einzige: true, gemeinsam: gruppen.get(positionen[2].lineItemId) });
  assert.deepEqual(bm.bestellt, { b: 400, l: 323 });
  assert.equal(bm.gruppeIds.length, 3);
  assert.match(bm.lage, /^Lage: /);
  // einzige darf ein uebergebenes false nicht ueberschreiben (mehrere Gruppen je Bestellung).
  assert.equal(kettlerBestellmass(positionen[2], stA, { einzige: false, gemeinsam: gruppen.get(positionen[2].lineItemId) }).einzige, undefined);
  // Neun Teppiche 200 x 100: gedreht 3 Reihen je 203 cm = 609, nicht 927.
  const neun = gemeinsamerZuschnitt(Array.from({ length: 9 }, () => ({ w: 200, l: 100 })), 400);
  assert.equal(neun.laengeCm, 609);
});

test('schnittLage (#3050 Punkt 2): bei Menge > 1 nennt die Lage jeden Platz der Position, nicht nur den ersten', () => {
  const stA = stammdatenFuer(STAMM_ABHOLUNG_DU, 'A');
  const pos = (id, menge, masse) => ({ lineItemId: id, orderId: 'O1', artikelnummer: 'A-TNM', farbnummer: '262', menge, kollektion: 'Testlinie 901', ausRolleCm: 400,
    ausfuehrung: ['Einfassung: Gekettelt', `Fertigmaß: ${masse} (Rechteck)`] });
  const gruppen = gemeinsameZuschnitte([pos('L1', 2, '100 × 200 cm'), pos('L2', 1, '150 × 100 cm')], stA);
  assert.equal(gruppen.size, 1);
  const b = [...gruppen.values()][0];
  assert.equal(b.stuecke.filter(s => s.lineItemId === 'L1').length, 2, 'zwei Stuecke gehoeren zu L1');
  const lage = schnittLage(b, 'L1');
  assert.equal((lage.match(/cm von links/g) ?? []).length, 2, `beide Plaetze von L1 stehen in der Lage: ${lage}`);
  assert.equal((schnittLage(b, 'L2').match(/cm von links/g) ?? []).length, 1);
  // Gespeichertes Bestellmass behaelt die ganze Lage (nicht auf 120 Zeichen gekuerzt).
  const bm = sauberesBestellmass(kettlerBestellmass({ ...pos('L1', 2, '100 × 200 cm'), orderName: '#T1', positionNr: 1 }, stA, { gemeinsam: b }));
  assert.equal(bm.lage, lage);
});

test('Flor-Verlauf (#3050 Punkt 1): Velours und Hochflor werden im gemeinsamen Zuschnitt nie gedreht, anderer Flor wie bisher', () => {
  // Erkennung nur aus den Produktfeldern custom.konstruktion (Velours) und custom.florklasse (Hochflor).
  assert.equal(florVerlaufErhalten({ konstruktion: 'Velours' }), true);
  assert.equal(florVerlaufErhalten({ konstruktion: '["Velours"]' }), true);
  assert.equal(florVerlaufErhalten({ florklasse: 'Hochflor' }), true);
  assert.equal(florVerlaufErhalten({ konstruktion: 'Schlinge', florklasse: 'Mittelflor' }), false);
  assert.equal(florVerlaufErhalten({ konstruktion: 'Nadelvlies' }), false);
  assert.equal(florVerlaufErhalten({}), false, 'ohne belegte Angabe wie bisher');
  assert.equal(florVerlaufErhalten(null), false);
  // Packrechnung: neun Teppiche 200 x 100 - frei gedreht 609 cm, mit Flor-Verlauf alle gleich ausgerichtet (Breite quer) 927 cm.
  const frei = Array.from({ length: 9 }, () => ({ w: 200, l: 100 }));
  assert.equal(gemeinsamerZuschnitt(frei, 400).laengeCm, 609);
  const fest = gemeinsamerZuschnitt(frei.map(s => ({ ...s, fest: true })), 400);
  assert.equal(fest.laengeCm, 927);
  assert.ok(fest.plaetze.every(x => x.quer === 203 && x.laengs === 103), 'kein Stueck gedreht');
  // Passt ein Stueck nur gedreht in die Rolle, gibt es mit Flor-Verlauf keine gemeinsame Rechnung.
  assert.match(gemeinsamerZuschnitt([{ w: 450, l: 100, fest: true }], 400).fehler, /passt nicht/);
  // Bis in die Positionen: dieselben Teppiche, einmal mit Velours am Produkt.
  const stA = stammdatenFuer(STAMM_ABHOLUNG_DU, 'A');
  const pos = flor => Array.from({ length: 3 }, (_, i) => ({ lineItemId: `L${i}`, orderId: 'O1', artikelnummer: 'A-TNM', farbnummer: '262', menge: 3, kollektion: 'Testlinie 901', ausRolleCm: 400, florVerlauf: flor,
    ausfuehrung: ['Einfassung: Gekettelt', 'Fertigmaß: 200 × 100 cm (Rechteck)'] }));
  assert.equal([...gemeinsameZuschnitte(pos(false), stA).values()][0].plan.laengeCm, 609);
  // Mit Flor-Verlauf spart das ungedrehte Stueck nichts gegenueber den Einzelzuschnitten (9,27 lfm): keine Gruppe.
  assert.equal(gemeinsameZuschnitte(pos(true), stA).size, 0);
  // Wo die ungedrehte Gruppe trotzdem spart (Fall #1303), bleibt sie bestehen und ist nicht gedreht.
  const drei = [['50 × 80 cm'], ['80 × 90 cm'], ['240 × 320 cm']].map(([m], i) => ({ ...pos(true)[i], ausfuehrung: ['Einfassung: Gekettelt', `Fertigmaß: ${m} (Rechteck)`], menge: 1 }));
  const b = [...gemeinsameZuschnitte(drei, stA).values()][0];
  assert.deepEqual([b.plan.rolleCm, b.plan.laengeCm], [400, 323]);
  assert.ok(b.plan.plaetze.every(x => b.stuecke[x.i].w + 3 === x.quer), 'Breite liegt quer zur Rolle, nichts gedreht');
});

test('Flor-Verlauf: das Produktfeld kommt aus der Bestelluebersicht in die Position und in die Mail-Rechnung', () => {
  const modell = c => dreiTeppicheModell(undefined, [...TESTLINIE, ['artikelnummer', 'TEPASTR4_262'], ['farbnummer', '262']], c);
  assert.equal(modell([['konstruktion', 'Velours']]).auftraege[0].positionen[0].florVerlauf, true);
  assert.equal(modell([['florklasse', 'Hochflor']]).auftraege[0].positionen[0].florVerlauf, true);
  assert.equal(modell([['florklasse', 'Kurzflor']]).auftraege[0].positionen[0].florVerlauf, false);
  assert.equal(modell([]).auftraege[0].positionen[0].florVerlauf, false);
});

test('Bestellmass fuer den Vermerk: nur aus der tatsaechlichen Auswahl, manuelle Einzel- und Teilbestellungen bleiben einzeln', () => {
  const stA = stammdatenFuer(STAMM_ABHOLUNG_DU, 'A');
  const pos = dreiTeppicheModell().auftraege[0].positionen.map(p => ({ ...p, lieferant: 'A' }));
  const [p1, p2, p3] = pos;
  // Einzelklick auf 50 x 80, die anderen sind noch offen: 400 x 53 (Rolle quer, laengere Seite), nicht 400 x 323.
  const einzel = bestellmassFuerAuswahl(p1, stA, pos, { statusAlle: {} });
  assert.deepEqual(einzel.bestellt, { b: 400, l: 53 });
  assert.equal(einzel.gemeinsam, undefined);
  // Im Bestellmodell ist `menge` die Shopify-Menge (Flaeche in 0,01 m2): sie ist keine Stueckzahl.
  assert.equal(bestellmassFuerAuswahl({ ...p1, menge: 300, bestellmenge: { menge: 1, einheit: 'stueck' } }, stA, pos, {}).stueck, 1);
  // Teilauswahl aus zwei Teppichen: gemeinsam nur dieser beiden.
  const zwei = bestellmassFuerAuswahl(p1, stA, pos, { nur: new Set([p1.lineItemId, p2.lineItemId]) });
  assert.deepEqual(zwei.gruppeIds.sort(), [p1.lineItemId, p2.lineItemId].map(String).sort());
  // Ganze Auswahl: 400 x 323; spaeterer Klick auf den dritten (ohne Auswahl) uebernimmt die gespeicherte Gruppe.
  const alle = bestellmassFuerAuswahl(p1, stA, pos, { nur: new Set(pos.map(p => p.lineItemId)) });
  assert.deepEqual(alle.bestellt, { b: 400, l: 323 });
  const statusAlle = { [`${p1.orderId}::${p1.lineItemId}`]: { status: 'bestellt', bestellmass: alle } };
  assert.deepEqual(bestellmassFuerAuswahl(p3, stA, pos, { statusAlle }).bestellt, { b: 400, l: 323 });
  // Ein Teppich ohne gespeicherte Gruppe, andere schon einzeln bestellt: bleibt einzeln.
  const einzelBestellt = { [`${p1.orderId}::${p1.lineItemId}`]: { status: 'bestellt', bestellmass: einzel } };
  assert.equal(bestellmassFuerAuswahl(p3, stA, pos, { statusAlle: einzelBestellt }).gemeinsam, undefined);
});

test('Gemeinsamer Zuschnitt: einzige zaehlt ueber alle Kettel-Positionen der Bestellung, Gruppe nur mit geklaerter Farbnummer', () => {
  const stA = stammdatenFuer(STAMM_ABHOLUNG_DU, 'A');
  const pos = dreiTeppicheModell().auftraege[0].positionen.map(p => ({ ...p, lieferant: 'A' }));
  // Einzelklick auf eine von drei Kettel-Positionen: nie "einzige" (sonst Fehlalarm der Belegpruefung statt "unklar").
  assert.equal(bestellmassFuerAuswahl(pos[0], stA, pos, {}).einzige, undefined);
  // Ganze Gruppe, aber noch eine weitere Kettel-Position in der Bestellung: Gruppe zaehlt als ein Stueck, die andere als zweites.
  const zweiGruppe = bestellmassFuerAuswahl(pos[0], stA, pos, { nur: new Set([pos[0].lineItemId, pos[1].lineItemId]) });
  assert.equal(zweiGruppe.einzige, undefined);
  assert.equal(bestellmassFuerAuswahl(pos[0], stA, pos, { nur: new Set(pos.map(p => p.lineItemId)) }).einzige, true);
  // Ohne Farbnummer (Farbe ungeklaert) wird nie gebuendelt.
  const ohneFarbe = pos.map(p => ({ ...p, einkauf: { ...p.einkauf, farbnummer: 'UNGEKLAERT' } }));
  assert.equal(gemeinsameZuschnitteAusModell(ohneFarbe, stA).size, 0);
});

test('Gespeicherte Gruppe gilt nur bei Eintraegen mit Status (nach Rueckgaengig nicht mehr)', () => {
  const stA = stammdatenFuer(STAMM_ABHOLUNG_DU, 'A');
  const pos = dreiTeppicheModell().auftraege[0].positionen.map(p => ({ ...p, lieferant: 'A' }));
  const alle = bestellmassFuerAuswahl(pos[0], stA, pos, { nur: new Set(pos.map(p => p.lineItemId)) });
  const schluessel = p => `${p.orderId}::${p.lineItemId}`;
  const bestellt = { [schluessel(pos[0])]: { status: 'bestellt', bestellmass: alle } };
  assert.deepEqual(bestellmassFuerAuswahl(pos[2], stA, pos, { statusAlle: bestellt }).bestellt, { b: 400, l: 323 });
  const zurueck = { [schluessel(pos[0])]: { status: null, bestellmass: alle } };
  assert.equal(bestellmassFuerAuswahl(pos[2], stA, pos, { statusAlle: zurueck }).gemeinsam, undefined, 'Rueckgaengig: alte Gruppe zaehlt nicht');
});

test('Nachricht an Kettler/Abholer: gespeichertes Gruppenmass bleibt, fehlt ein Mitglied (rueckgaengig), steht eine Warnung', () => {
  const stA = stammdatenFuer(STAMM_ABHOLUNG_DU, 'A');
  const pos = dreiTeppicheModell().auftraege[0].positionen.map(p => ({ ...p, lieferant: 'A' }));
  const bm = bestellmassFuerAuswahl(pos[2], stA, pos, { nur: new Set(pos.map(p => p.lineItemId)) });
  const z0 = { fehler: null, zuschnitt: 'x', fertig: '240 × 320 cm' };
  const voll = zuschnittAusGruppenmass(z0, bm, () => true);
  assert.deepEqual([voll.rolleCm, voll.laengeCm], [400, 323]);
  assert.match(voll.zuschnitt, /Teil des gemeinsamen Stücks 400 × 323 cm \(3 Teppiche/);
  assert.equal(voll.zuschnitt.includes('ACHTUNG'), false);
  const fehlt = zuschnittAusGruppenmass(z0, bm, id => String(id) !== String(pos[0].lineItemId));
  assert.deepEqual([fehlt.rolleCm, fehlt.laengeCm], [400, 323], 'Gruppenmass bleibt, nicht still 400 x 53');
  assert.match(fehlt.zuschnitt, /ACHTUNG: 1 von 3 Teilen/);
  // Ohne Gruppe unveraendert.
  assert.equal(zuschnittAusGruppenmass(z0, { bestellt: { b: 400, l: 53 } }, () => true), z0);
});

test('postfachDienstleister: nur Domain mit Kennzeichen; Domain allein ist ungueltig und steht in fehler', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lieferanten-dl-'));
  fs.mkdirSync(path.join(dir, 'lieferanten'), { recursive: true });
  fs.writeFileSync(stammdatenPfad(dir), JSON.stringify({ version: 1, lieferanten: { A: { postfachDienstleister: [
    { domain: 'rechnungsportal.example', kennzeichen: ['KD-4711', 'ab', ' Beispielmarke '] },
    { domain: 'nur-domain.example' },
  ] } } }));
  const s = leseStammdaten(stammdatenPfad(dir));
  assert.deepEqual(s.lieferanten.A.postfachDienstleister, [{ domain: 'rechnungsportal.example', kennzeichen: ['KD-4711', 'Beispielmarke'] }]);
  assert.ok(s.fehler.some(f => /postfachDienstleister/.test(f)));
});
