import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  freigabeNummer, entwurfVorschlaege, ausschreibungVorschlaege, einkaufVorschlaege, ausschreibungFristen, offeneFreigaben, hakeAb, liesAbgehakt,
  freigabenAuswertung, freigabenPfad, FreigabeFehler, FreigabeVerboten, ENTWURF_TAGE, ART, GRUENDE, uebernimm, quellenFuerBenutzer, QUELLEN_MITARBEITER, istAbgehakt,
} from '../lib/freigabe-liste.mjs';
import { messungPfad } from '../lib/postfach-entwuerfe.mjs';
import { schreibStatus } from '../lib/routinen.mjs';
import { einkaufOffenErgebnis, ZAHLSTATUS_FEHLT } from '../lib/einkauf-offen.mjs';
import { main as auswerten } from '../scripts/freigaben-auswerten.mjs';

// Nur erfundene Daten. Donnerstag, 03.12.2026, 10:00 Uhr Berlin.
const JETZT = new Date('2026-12-03T09:00:00Z');
const vorTagen = t => new Date(JETZT.getTime() - t * 86_400_000).toISOString();

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-freigaben-'));
const zeile = (mailId, extra = {}) => ({
  datum: '2026-12-01', erfasst: vorTagen(1), mailId, threadId: `${mailId}ff`, klasse: 'F1', stufe: 'ENTWURF', vertrauen: 0.9, grund: null, entwurf: true, ...extra,
});
function schreibeMessung(privat, zeilen) {
  const datei = messungPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, zeilen.map(z => `${JSON.stringify(z)}\n`).join(''));
}
function schreibeStatus(privat, status) {
  fs.mkdirSync(path.join(privat, 'ausschreibungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), JSON.stringify(status));
}

// Einkauf: erfundene Bestellungen (ein Artikel ohne Einkaufsdaten = ungeklaert, einer mit = geklaert).
const mf = (namespace, key, value) => ({ namespace, key, value });
function artikel({ id, einkauf = [], lieferant = [], custom = [] }) {
  return {
    id: `gid://shopify/LineItem/${id}`, sku: `T-${id}`, title: 'Testteppich', variantTitle: 'Grau', quantity: 3, currentQuantity: 3, unfulfilledQuantity: 3, customAttributes: [],
    variant: {
      id: `gid://shopify/ProductVariant/${id}`, sku: `T-${id}`, title: 'Grau', metafields: { nodes: einkauf.map(([k, v]) => mf('einkauf', k, v)) }, lieferant: { nodes: lieferant.map(([k, v]) => mf('lieferant', k, v)) },
      product: { id: `gid://shopify/Product/${id}`, handle: 'testprodukt', title: 'Testteppich', metafields: { nodes: custom.map(([k, v]) => mf('custom', k, v)) }, grosshandel: { nodes: [] } },
    },
  };
}
const klar = id => artikel({ id, einkauf: [['lieferant', 'B'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], lieferant: [['lieferant_b_artikelnummer', 'B-4711']], custom: [['qm_pro_paket', '2,2']] });
const unklar = id => artikel({ id });
const bestellung = (nr, zeilen, extra = {}) => ({
  id: `gid://shopify/Order/9000${nr}`, name: `#${nr}`, createdAt: vorTagen(1), cancelledAt: null, closedAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED',
  customAttributes: [], tags: [], shippingAddress: { name: 'Erika Mustermann', address1: 'Geheimweg 7' }, email: 'erika@example.net', lineItems: { nodes: zeilen }, ...extra,
});
function schreibeExport(privat, orders, extra = {}) {
  const datei = path.join(privat, 'bestelluebersicht', 'orders.json');
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, JSON.stringify({ orders, ...extra }));
  return datei;
}

test('Nummer: stabil, aus Quelle und Kennung, Form F- plus 6 Hex', () => {
  assert.match(freigabeNummer('entwurf', 'abc123'), /^F-[0-9a-f]{6}$/);
  assert.equal(freigabeNummer('entwurf', 'abc123'), freigabeNummer('entwurf', 'abc123'));
  assert.notEqual(freigabeNummer('entwurf', 'abc123'), freigabeNummer('ausschreibung', 'abc123'), 'Quelle gehört zur Nummer');
  assert.notEqual(freigabeNummer('entwurf', 'abc123'), freigabeNummer('entwurf', 'abc124'));
});

test('fehlende Dateien: leere Liste, kein Fehler, kein Anlegen', () => {
  const privat = tmp();
  const r = offeneFreigaben(privat, JETZT);
  assert.deepEqual({ offen: r.offen, erledigtHeute: r.erledigtHeute, fehler: r.fehler }, { offen: [], erledigtHeute: 0, fehler: [] });
  assert.deepEqual(r.quellen.map(q => [q.name, q.zuletzt, q.ok]), [['Antwort-Entwürfe', null, false], ['Ausschreibungen', null, false], ['Einkauf', null, false], ['Bestell-Nachlauf', null, false], ['Ausschreibungs-Nachträge', null, false], ['Sammelüberweisung', null, false]], 'ohne Läufe ist keine Quelle aktuell');
  assert.equal(fs.existsSync(path.join(privat, 'sekretaer')), false, 'Lesen legt nichts an');
});

test('Entwürfe: nur Mails mit wirklich angelegtem Entwurf, nur die letzten 14 Tage, Link auf den Verlauf', () => {
  const privat = tmp();
  schreibeMessung(privat, [
    zeile('aa0001'),
    zeile('aa0002', { entwurf: false, grund: 'schon-beantwortet' }),
    zeile('aa0003', { erfasst: vorTagen(ENTWURF_TAGE - 0.5) }),
    zeile('aa0004', { erfasst: vorTagen(ENTWURF_TAGE + 0.5) }),
    zeile('aa0005', { erfasst: 'kein-datum' }),
    zeile('aa0006', { threadId: 'kein hex' }),
  ]);
  const v = entwurfVorschlaege(privat, JETZT);
  assert.deepEqual(v.map(x => x.nummer), ['aa0001', 'aa0003', 'aa0006'].map(id => freigabeNummer('entwurf', id)));
  assert.equal(v[0].art, ART.entwurf);
  assert.equal(v[0].zusatz, 'Klasse F1');
  assert.equal(v[0].link, 'https://mail.google.com/mail/u/0/#all/aa0001ff');
  assert.equal(v[0].intern, false);
  assert.equal(v[2].link, null, 'ohne gültige Verlaufskennung kein Link');
});

test('Entwürfe: kaputte Messung ist ein Fehler, nie still leer; die andere Quelle läuft weiter', () => {
  const privat = tmp();
  fs.mkdirSync(path.dirname(messungPfad(privat)), { recursive: true });
  fs.writeFileSync(messungPfad(privat), '{"mailId": "aa0001", "entwurf": tr\n');
  assert.throws(() => entwurfVorschlaege(privat, JETZT), FreigabeFehler);
  schreibeStatus(privat, { geprueftAm: vorTagen(1), neu: [{ id: 'x-1', titel: 'Bodenbelag Schule' }] });
  const r = offeneFreigaben(privat, JETZT);
  assert.equal(r.offen.length, 1, 'Ausschreibung bleibt sichtbar');
  assert.equal(r.fehler.length, 1);
  assert.match(r.fehler[0], /Antwort-Entwürfe/);
});

test('Ausschreibungen: aus "neu", Titel und interner Link, abgelaufene Frist und leere Kennung fallen weg', () => {
  const privat = tmp();
  schreibeStatus(privat, {
    geprueftAm: '2026-12-02T05:00:00Z',
    treffer: [{ id: 'nur-treffer', titel: 'Kein Neu-Eintrag' }],
    neu: [
      { id: 'a-1', titel: 'Bodenbelag Rathaus', frist: '2026-12-20 10:00' },
      { link: 'https://portal.example/n/2', titel: 'Linoleum Turnhalle' },
      { id: 'a-3', titel: 'Abgelaufen', frist: '2026-12-02' },
      { titel: 'Ohne Kennung' },
      'kein Objekt',
    ],
  });
  const v = ausschreibungVorschlaege(privat, JETZT);
  assert.deepEqual(v.map(x => x.zusatz), ['Bodenbelag Rathaus', 'Linoleum Turnhalle']);
  assert.equal(v[0].link, '#/ausschreibungen');
  assert.equal(v[0].intern, true);
  assert.equal(v[0].seit, '2026-12-02T05:00:00.000Z');
  assert.equal(v[0].nummer, freigabeNummer('ausschreibung', 'a-1'));
  assert.equal(v[1].nummer, freigabeNummer('ausschreibung', 'https://portal.example/n/2'), 'ohne id zählt der Link');
});

test('Ausschreibungen: beschädigtes status.json ist ein Fehler', () => {
  const privat = tmp();
  fs.mkdirSync(path.join(privat, 'ausschreibungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), '{"neu": [');
  assert.throws(() => ausschreibungVorschlaege(privat, JETZT), /beschädigt/);
  assert.equal(offeneFreigaben(privat, JETZT).fehler.length, 1);
});

test('offene Liste: älteste zuerst, nach dem Abhaken weg, erledigt heute gezählt', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('bb0002', { erfasst: vorTagen(1) }), zeile('bb0001', { erfasst: vorTagen(5) })]);
  schreibeStatus(privat, { geprueftAm: vorTagen(3), neu: [{ id: 'c-1', titel: 'Fliesen Halle' }] });
  const vorher = offeneFreigaben(privat, JETZT);
  assert.deepEqual(vorher.offen.map(v => v.quelle), ['entwurf', 'ausschreibung', 'entwurf']);
  assert.deepEqual(vorher.offen.map(v => v.seit), [vorTagen(5), vorTagen(3), vorTagen(1)]);
  assert.equal(vorher.erledigtHeute, 0);

  const nummer = vorher.offen[0].nummer;
  assert.deepEqual(hakeAb(privat, { nummer, status: 'erledigt', von: 'Ina Inhaber', jetzt: JETZT }), { ok: true, nummer, status: 'erledigt' });
  const nachher = offeneFreigaben(privat, JETZT);
  assert.equal(nachher.offen.length, 2);
  assert.ok(!nachher.offen.some(v => v.nummer === nummer));
  assert.equal(nachher.erledigtHeute, 1);

  hakeAb(privat, { nummer: nachher.offen[0].nummer, status: 'nicht-noetig', von: 'Ina Inhaber', jetzt: JETZT });
  assert.equal(offeneFreigaben(privat, JETZT).erledigtHeute, 2);
  // Ein Haken von gestern zählt nicht als "heute".
  const spaeter = new Date(JETZT.getTime() + 86_400_000);
  assert.equal(offeneFreigaben(privat, spaeter).erledigtHeute, 0);
});

test('Abhaken: Stand mit Status, Zeit und Benutzer; Datei 0600, Ordner 0700, kein Rest-tmp', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('cc0001')]);
  const nummer = freigabeNummer('entwurf', 'cc0001');
  hakeAb(privat, { nummer, status: 'nicht-noetig', von: 'Ina Inhaber', jetzt: JETZT });
  assert.deepEqual(liesAbgehakt(privat), { [nummer]: { status: 'nicht-noetig', quelle: 'entwurf', am: JETZT.toISOString(), von: 'Ina Inhaber' } });
  assert.equal(fs.statSync(freigabenPfad(privat)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(freigabenPfad(privat))).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(path.dirname(freigabenPfad(privat))), ['freigaben.json']);
  // Erneutes Abhaken darf den Status ändern.
  hakeAb(privat, { nummer, status: 'erledigt', von: 'Ina Inhaber', jetzt: JETZT });
  assert.equal(liesAbgehakt(privat)[nummer].status, 'erledigt');
});

test('Abhaken: unbekannte Nummer und unbekannter Status werden abgelehnt, nichts wird geschrieben', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('dd0001')]);
  const nummer = freigabeNummer('entwurf', 'dd0001');
  assert.throws(() => hakeAb(privat, { nummer: 'F-000000', status: 'erledigt', jetzt: JETZT }), /Nummer unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer: '../x', status: 'erledigt', jetzt: JETZT }), /Nummer unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer: undefined, status: 'erledigt', jetzt: JETZT }), /Nummer unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer, status: 'offen', jetzt: JETZT }), /Status unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer, jetzt: JETZT }), /Status unbekannt/);
  assert.equal(fs.existsSync(freigabenPfad(privat)), false);
});

test('Abhak-Stand beschädigt: Fehler, Datei bleibt Byte für Byte stehen', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('ee0001')]);
  const kaputt = '{"F-123456": {"status": "erledigt"';
  fs.mkdirSync(path.dirname(freigabenPfad(privat)), { recursive: true });
  fs.writeFileSync(freigabenPfad(privat), kaputt);
  assert.throws(() => offeneFreigaben(privat, JETZT), /beschädigt/);
  assert.throws(() => hakeAb(privat, { nummer: freigabeNummer('entwurf', 'ee0001'), status: 'erledigt', jetzt: JETZT }), /beschädigt/);
  assert.equal(fs.readFileSync(freigabenPfad(privat), 'utf8'), kaputt);
  // Ein Array statt eines Objekts ist ebenso beschädigt.
  fs.writeFileSync(freigabenPfad(privat), '[]');
  assert.throws(() => liesAbgehakt(privat), /beschädigt/);
});

test('Datensparsamkeit: die Liste enthält weder Mail-Kennungen im Klartext noch Inhalte', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('ff0001', { betreff: 'Geheimer Betreff', absender: 'erika@example.net' })]);
  const v = entwurfVorschlaege(privat, JETZT);
  const json = JSON.stringify(v);
  assert.ok(!/Geheim|erika@/.test(json));
  assert.ok(!json.includes('ff0001"'), 'mailId steht nicht in der Liste, nur die Nummer');
});

test('Einkauf: je offene Bestellung ein Vorschlag mit nur der Nummer, interner Link, Bestellzeit, nicht abhakbar', () => {
  const privat = tmp();
  schreibeExport(privat, [
    bestellung(1067, [unklar(2)], { createdAt: vorTagen(2) }),
    bestellung(1066, [klar(1)]),
    bestellung(1068, [unklar(3)], { cancelledAt: vorTagen(1) }),
    bestellung(1069, [unklar(4)], { tags: ['TESTBESTELLUNG'] }),
  ]);
  const v = einkaufVorschlaege(privat, JETZT);
  assert.equal(v.length, 1, 'kein Test, nicht storniert, Einkauf nicht geklärt');
  assert.equal(v[0].art, ART.einkauf);
  assert.equal(v[0].zusatz, '#1067');
  assert.equal(v[0].seit, vorTagen(2));
  assert.equal(v[0].link, '#/einkauf?abq=%231067');
  assert.equal(v[0].intern, true);
  assert.equal(v[0].abhakbar, false);
  assert.equal(v[0].nummer, freigabeNummer('einkauf', '1067'));
  const json = JSON.stringify(v);
  for (const g of ['Erika', 'Geheimweg', 'example.net', 'Testteppich', 'T-2']) assert.ok(!json.includes(g), `"${g}" darf nicht in der Liste stehen`);
});

test('Einkauf: dieselbe Ermittlung wie der Sekretär (keine zweite Logik)', async () => {
  const { bewerteBestellungen } = await import('../lib/sekretaer.mjs');
  const privat = tmp();
  const orders = [bestellung(1067, [unklar(2)]), bestellung(1070, [unklar(5), klar(6)]), bestellung(1066, [klar(1)])];
  schreibeExport(privat, orders);
  const ausListe = einkaufVorschlaege(privat, JETZT).map(x => x.zusatz).sort();
  const ausBericht = bewerteBestellungen({ orders }, { jetzt: JETZT, seit: vorTagen(30) }).einkaufOffen.sort();
  assert.deepEqual(ausListe, ausBericht);
  assert.deepEqual(ausListe, ['#1067', '#1070']);
});

test('Einkauf: fehlt nur der Lieferant, steht die Bestellung mit diesem Grund in der Liste - auch beim Sekretär', async () => {
  const { bewerteBestellungen } = await import('../lib/sekretaer.mjs');
  const ohneLieferant = id => {
    const z = artikel({ id, einkauf: [['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], custom: [['qm_pro_paket', '2,2']] });
    z.variant.product.grosshandel = { nodes: [{ namespace: 'grosshandel', key: 'sku', value: 'GH-TEXT-1' }] };
    return z;
  };
  const privat = tmp();
  const orders = [bestellung(1081, [ohneLieferant(1), klar(2)]), bestellung(1082, [klar(3)]), bestellung(1084, [unklar(6)])];
  schreibeExport(privat, orders);
  const liste = einkaufVorschlaege(privat, JETZT);
  assert.deepEqual(liste.map(v => v.zusatz).sort(), ['#1081', '#1084']);
  assert.match(liste.find(v => v.zusatz === '#1081').klartext, /Lieferant nicht zugeordnet/);
  assert.doesNotMatch(liste.find(v => v.zusatz === '#1084').klartext, /Lieferant nicht zugeordnet/);
  assert.deepEqual(bewerteBestellungen({ orders }, { jetzt: JETZT, seit: vorTagen(30) }).einkaufOffen.sort(), ['#1081', '#1084']);
  // Im Control Center schon als bestellt abgehakt: niemand muss den Lieferanten vor dem Bestellen klaeren.
  const { leseBestellExportMitStand } = await import('../lib/einkauf-offen.mjs');
  const { setzeStatus, auftragsstatusPfad } = await import('../lib/auftragsstatus.mjs');
  setzeStatus(auftragsstatusPfad(privat), { orderId: orders[0].id, lineItemId: orders[0].lineItems.nodes[0].id, status: 'bestellt', actor: 'Person Eins', jetzt: JETZT });
  assert.deepEqual(einkaufVorschlaege(privat, JETZT).map(v => v.zusatz), ['#1084']);
  assert.deepEqual(bewerteBestellungen(leseBestellExportMitStand(privat), { jetzt: JETZT, seit: vorTagen(30) }).einkaufOffen, ['#1084']);
});

test('Einkauf: Lagerware ohne Lieferant steht nicht in der Liste, bei unlesbarer Regeldatei schon', () => {
  const z = artikel({ id: 1, einkauf: [['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], custom: [['qm_pro_paket', '2,2']] });
  z.variant.product.grosshandel = { nodes: [mf('grosshandel', 'sku', 'GH-TEXT-1')] };
  const privat = tmp();
  schreibeExport(privat, [bestellung(1085, [z])]);
  const nummern = () => einkaufVorschlaege(privat, JETZT).map(v => v.zusatz);
  const regeln = inhalt => { fs.mkdirSync(path.join(privat, 'lieferanten'), { recursive: true }); fs.writeFileSync(path.join(privat, 'lieferanten', 'lagerware.json'), inhalt); };
  assert.deepEqual(nummern(), ['#1085'], 'keine Regeldatei');
  regeln(JSON.stringify({ regeln: [{ skuPraefix: 'T-1' }] }));
  assert.deepEqual(nummern(), []);
  regeln(JSON.stringify({ regeln: [{ skuPraefix: 'T-1' }], ohneRolle: [{ skuPraefix: 'T-1' }] }));
  assert.deepEqual(nummern(), ['#1085'], 'keine Rolle im Laden: wird normal bestellt');
  regeln('{kaputt');
  assert.deepEqual(nummern(), ['#1085'], 'unlesbar: lieber einmal zu viel melden');
});

test('Einkauf: Teilversand steht nur in der Liste, wenn eine noch offene Position unklar ist - auch beim Sekretär', async () => {
  const { bewerteBestellungen } = await import('../lib/sekretaer.mjs');
  const versendet = { ...klar(1), unfulfilledQuantity: 0 };
  const mengeUnklar = artikel({ id: 2, einkauf: [['lieferant', 'B'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], lieferant: [['lieferant_b_artikelnummer', 'B-4712']] });
  const teil = { displayFulfillmentStatus: 'PARTIALLY_FULFILLED' };
  const privat = tmp();
  const orders = [bestellung(1091, [versendet, klar(3)], teil), bestellung(1092, [versendet, mengeUnklar], teil)];
  schreibeExport(privat, orders);
  assert.deepEqual(einkaufVorschlaege(privat, JETZT).map(v => v.zusatz), ['#1092']);
  assert.deepEqual(bewerteBestellungen({ orders }, { jetzt: JETZT, seit: vorTagen(30) }).einkaufOffen, ['#1092']);
});

test('Einkauf: versendete Ware ohne Artikelnummer steht nicht in der Liste, offene schon', () => {
  const privat = tmp();
  const teil = { displayFulfillmentStatus: 'PARTIALLY_FULFILLED' };
  schreibeExport(privat, [bestellung(1095, [{ ...unklar(1), unfulfilledQuantity: 0 }, klar(2)], teil), bestellung(1096, [{ ...unklar(3), unfulfilledQuantity: 1 }, klar(4)], teil)]);
  assert.deepEqual(einkaufVorschlaege(privat, JETZT).map(v => v.zusatz), ['#1096']);
});

test('Einkauf: nur BEZAHLTE Bestellungen (PAID, teilweise erstattet); ausstehend, teilbezahlt, erstattet, storniert nicht', async () => {
  const privat = tmp();
  const mit = (nr, status) => bestellung(nr, [unklar(nr)], { displayFinancialStatus: status });
  schreibeExport(privat, [
    mit(1101, 'PAID'), mit(1102, 'PARTIALLY_REFUNDED'),
    mit(1103, 'PENDING'), mit(1104, 'PARTIALLY_PAID'), mit(1105, 'REFUNDED'), mit(1106, 'AUTHORIZED'), mit(1107, 'VOIDED'), mit(1108, 'EXPIRED'),
  ]);
  assert.deepEqual(einkaufVorschlaege(privat, JETZT).map(v => v.zusatz).sort(), ['#1101', '#1102']);
  // Dieselbe Funktion beim Sekretaer-Befund: gleiche Menge (Stand-Datei zaehlt ueber ihn).
  const { bewerteBestellungen } = await import('../lib/sekretaer.mjs');
  assert.deepEqual(bewerteBestellungen({ orders: JSON.parse(fs.readFileSync(path.join(privat, 'bestelluebersicht', 'orders.json'), 'utf8')).orders }, { jetzt: JETZT, seit: vorTagen(30) }).einkaufOffen.sort(), ['#1101', '#1102']);
});

test('Einkauf: eine kostenlose Bestellung (Betrag 0), die der Export als bezahlt fuehrt, bleibt; fuehrt er sie als ausstehend, nicht', () => {
  const privat = tmp();
  schreibeExport(privat, [
    bestellung(1111, [unklar(1)], { displayFinancialStatus: 'PAID', totalPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } } }),
    bestellung(1112, [unklar(2)], { displayFinancialStatus: 'PENDING', totalPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } } }),
  ]);
  assert.deepEqual(einkaufVorschlaege(privat, JETZT).map(v => v.zusatz), ['#1111']);
});

test('Einkauf: alter Export ohne Zahlstatus - wie bisher alle offenen, mit Hinweis, Quelle nicht "ok", kein stilles Leeren', () => {
  const privat = tmp();
  schreibeExport(privat, [bestellung(1121, [unklar(1)], { displayFinancialStatus: undefined }), bestellung(1122, [unklar(2)], { displayFinancialStatus: undefined })]);
  assert.deepEqual(einkaufVorschlaege(privat, JETZT).map(v => v.zusatz).sort(), ['#1121', '#1122']);
  const q = offeneFreigaben(privat, JETZT).quellen.find(x => x.name === 'Einkauf');
  assert.equal(q.ok, false);
  assert.equal(q.hinweis, ZAHLSTATUS_FEHLT);
  // Mischfall: ein Zahlstatus ist da -> der Export kennt das Feld, die Bestellung ohne Wert zaehlt als nicht bezahlt.
  const gemischt = tmp();
  schreibeExport(gemischt, [bestellung(1123, [unklar(3)]), bestellung(1124, [unklar(4)], { displayFinancialStatus: undefined })]);
  assert.deepEqual(einkaufVorschlaege(gemischt, JETZT).map(v => v.zusatz), ['#1123']);
  assert.equal(offeneFreigaben(gemischt, JETZT).quellen.find(x => x.name === 'Einkauf').hinweis, '');
  // Leerer Export: kein Hinweis (es gibt nichts zu beurteilen).
  assert.equal(einkaufOffenErgebnis([]).hinweis, null);
});

test('Einkauf: verschwindet von selbst, sobald geklärt; Abhaken wird abgelehnt (nichts geschrieben)', () => {
  const privat = tmp();
  schreibeExport(privat, [bestellung(1067, [unklar(2)])]);
  const nummer = freigabeNummer('einkauf', '1067');
  assert.deepEqual(offeneFreigaben(privat, JETZT).offen.map(v => v.nummer), [nummer]);
  assert.throws(() => hakeAb(privat, { nummer, status: 'erledigt', jetzt: JETZT }), /nicht von Hand abgehakt/);
  assert.throws(() => hakeAb(privat, { nummer, status: 'nicht-noetig', grund: 'doppelt', jetzt: JETZT }), /nicht von Hand abgehakt/);
  assert.equal(fs.existsSync(freigabenPfad(privat)), false);
  schreibeExport(privat, [bestellung(1067, [klar(2)])]);
  assert.deepEqual(offeneFreigaben(privat, JETZT).offen, []);
});

test('Einkauf: fehlender Export ist keine Fehlermeldung, kaputter schon; die anderen Quellen laufen weiter', () => {
  const privat = tmp();
  assert.deepEqual(einkaufVorschlaege(privat, JETZT), []);
  schreibeMessung(privat, [zeile('aa0001')]);
  fs.mkdirSync(path.join(privat, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'bestelluebersicht', 'orders.json'), '{"orders": [');
  assert.throws(() => einkaufVorschlaege(privat, JETZT), FreigabeFehler);
  const r = offeneFreigaben(privat, JETZT);
  assert.equal(r.offen.length, 1, 'Entwurf bleibt sichtbar');
  assert.equal(r.fehler.length, 1);
  assert.match(r.fehler[0], /^Einkauf: Bestelldaten nicht lesbar/);
  assert.deepEqual(r.quellen.find(q => q.name === 'Einkauf'), { name: 'Einkauf', zuletzt: null, ok: false, hinweis: 'nicht lesbar' });
});

test('Quellenstand: Entwürfe nach letztem Erfolg des Laufs und dessen Fenster, Ausschreibungen 8 Tage, Einkauf 26 Stunden', () => {
  const privat = tmp();
  const q = (jetzt = JETZT) => Object.fromEntries(offeneFreigaben(privat, jetzt).quellen.map(x => [x.name, x]));
  // Donnerstag 03.12.2026, 10:00 Berlin. Entwürfe: Erfolg vor 2 Stunden.
  schreibStatus(privat, 'postfach-entwuerfe', { ok: true }, new Date(JETZT.getTime() - 2 * 3_600_000));
  schreibeStatus(privat, { geprueftAm: vorTagen(3), neu: [] });
  const datei = schreibeExport(privat, [], { exportiertAm: new Date(JETZT.getTime() - 40 * 60_000).toISOString() });
  let s = q();
  assert.equal(s['Antwort-Entwürfe'].ok, true);
  assert.equal(s['Antwort-Entwürfe'].zuletzt, new Date(JETZT.getTime() - 2 * 3_600_000).toISOString());
  assert.equal(s['Ausschreibungen'].ok, true);
  assert.equal(s.Einkauf.ok, true);
  assert.equal(s.Einkauf.zuletzt, new Date(JETZT.getTime() - 40 * 60_000).toISOString(), 'Zeit des Exports, nicht der Datei');
  assert.equal(s.Einkauf.hinweis, '');
  // Später: Entwürfe stumm (mehr als 5 Stunden im Fenster), Ausschreibungen 9 Tage alt, Export 27 Stunden alt.
  const spaet = new Date(JETZT.getTime() + 27 * 3_600_000);
  s = q(spaet);
  assert.equal(s['Antwort-Entwürfe'].ok, false);
  assert.equal(s['Antwort-Entwürfe'].hinweis, 'zu alt');
  assert.equal(s['Ausschreibungen'].ok, true, '3 Tage + 27 Stunden sind noch keine 8 Tage');
  s = q(new Date(JETZT.getTime() + 6 * 86_400_000));
  assert.equal(s['Ausschreibungen'].ok, false, '9 Tage alt');
  assert.equal(offeneFreigaben(privat, spaet).quellen.find(x => x.name === 'Einkauf').ok, false, '27 Stunden alt');
  fs.writeFileSync(datei, JSON.stringify({ orders: [] }));
  fs.utimesSync(datei, spaet, spaet);
  assert.equal(q(spaet).Einkauf.ok, true, 'ohne exportiertAm zählt die Dateizeit');
});

test('Quellenstand: Nacht und Sonntag sind für die Entwürfe kein Alarm (Fenster Mo-Sa 7-19 Uhr)', () => {
  const privat = tmp();
  // Samstag 05.12.2026, 18:30 Berlin: letzter Erfolg.
  const samstag = new Date('2026-12-05T17:30:00Z');
  schreibStatus(privat, 'postfach-entwuerfe', { ok: true }, samstag);
  const montagFrueh = new Date('2026-12-07T05:30:00Z');
  assert.equal(offeneFreigaben(privat, montagFrueh).quellen[0].ok, true, 'Montag 06:30: dazwischen fast nur Nacht und Sonntag');
  const montagSpaet = new Date('2026-12-07T14:00:00Z');
  assert.equal(offeneFreigaben(privat, montagSpaet).quellen[0].ok, false, 'Montag 15:00: Lauf fehlt seit Stunden im Fenster');
});

test('Quellenstand: Status ohne Erfolg oder unlesbar -> zuletzt null mit Hinweis', () => {
  const privat = tmp();
  assert.equal(offeneFreigaben(privat, JETZT).quellen[0].hinweis, 'noch kein Lauf');
  schreibStatus(privat, 'postfach-entwuerfe', { ok: false, art: 'x' }, JETZT);
  assert.deepEqual(offeneFreigaben(privat, JETZT).quellen[0], { name: 'Antwort-Entwürfe', zuletzt: null, ok: false, hinweis: 'noch kein Lauf' });
  fs.writeFileSync(path.join(privat, 'routinen', 'postfach-entwuerfe', 'status.json'), '{kaputt');
  assert.equal(offeneFreigaben(privat, JETZT).quellen[0].hinweis, 'Status nicht lesbar');
});

test('Gründe: nur feste Werte bei "nicht nötig", bei "erledigt" keiner; gespeichert mit Art; ohne Grund bleibt gültig', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('aa0010'), zeile('aa0011'), zeile('aa0012')]);
  const [n1, n2, n3] = ['aa0010', 'aa0011', 'aa0012'].map(id => freigabeNummer('entwurf', id));
  assert.deepEqual([...GRUENDE], ['schon-erledigt', 'unbrauchbar', 'nicht-relevant', 'doppelt']);
  assert.throws(() => hakeAb(privat, { nummer: n1, status: 'nicht-noetig', grund: 'Freitext Erika', jetzt: JETZT }), /Grund unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer: n1, status: 'nicht-noetig', grund: '', jetzt: JETZT }), /Grund unbekannt/);
  assert.throws(() => hakeAb(privat, { nummer: n1, status: 'erledigt', grund: 'doppelt', jetzt: JETZT }), /keinen Grund/);
  assert.equal(fs.existsSync(freigabenPfad(privat)), false, 'abgelehnte Aufrufe schreiben nichts');
  hakeAb(privat, { nummer: n1, status: 'nicht-noetig', grund: 'unbrauchbar', von: 'Ina Inhaber', jetzt: JETZT });
  hakeAb(privat, { nummer: n2, status: 'erledigt', von: 'Ina Inhaber', jetzt: JETZT });
  hakeAb(privat, { nummer: n3, status: 'nicht-noetig', von: 'Ina Inhaber', jetzt: JETZT });
  const stand = liesAbgehakt(privat);
  assert.deepEqual(stand[n1], { status: 'nicht-noetig', grund: 'unbrauchbar', quelle: 'entwurf', am: JETZT.toISOString(), von: 'Ina Inhaber' });
  assert.equal('grund' in stand[n2], false);
  assert.equal('grund' in stand[n3], false);
});

test('Fristen: Ausschreibungen mit Frist in höchstens 3 Tagen, nur Nummer und Tage, abgelaufene und ferne nicht', () => {
  const privat = tmp();
  schreibeStatus(privat, {
    geprueftAm: vorTagen(1),
    treffer: [
      { id: 'a-1', titel: 'Geheimer Titel', frist: '2026-12-03 12:00' },
      { id: 'a-2', titel: 'Übermorgen', frist: '2026-12-05' },
      { id: 'a-3', titel: 'Zu fern', frist: '2026-12-07' },
      { id: 'a-4', titel: 'Abgelaufen', frist: '2026-12-02' },
      { id: 'a-5', titel: 'Ohne Frist' },
      { link: 'https://portal.example/n/9', titel: 'Nur Link', frist: '2026-12-06' },
    ],
    neu: [{ id: 'a-2', titel: 'Übermorgen', frist: '2026-12-05' }],
  });
  const f = ausschreibungFristen(privat, JETZT, 3);
  assert.deepEqual(f, [
    { nummer: freigabeNummer('ausschreibung', 'a-1'), tage: 0 },
    { nummer: freigabeNummer('ausschreibung', 'a-2'), tage: 2 },
    { nummer: freigabeNummer('ausschreibung', 'https://portal.example/n/9'), tage: 3 },
  ]);
  assert.ok(!JSON.stringify(f).includes('Geheim'));
  assert.deepEqual(ausschreibungFristen(tmp(), JETZT), [], 'ohne Datei keine Fristen');
});

test('Fristen: als "nicht nötig" abgehakte Ausschreibung ohne Fristwarnung, "erledigt" weiter gemeldet, kaputte freigaben.json meldet alle', () => {
  const privat = tmp();
  schreibeStatus(privat, {
    geprueftAm: vorTagen(1),
    treffer: [
      { id: 'a-7', titel: 'Abgelehnt', frist: '2026-12-03' },
      { id: 'a-8', titel: 'Angesehen', frist: '2026-12-04' },
    ],
    neu: [{ id: 'a-7', titel: 'Abgelehnt', frist: '2026-12-03' }],
  });
  const n7 = freigabeNummer('ausschreibung', 'a-7');
  const n8 = freigabeNummer('ausschreibung', 'a-8');
  fs.mkdirSync(path.dirname(freigabenPfad(privat)), { recursive: true });
  fs.writeFileSync(freigabenPfad(privat), JSON.stringify({
    [n7]: { status: 'nicht-noetig', grund: 'nicht-relevant', quelle: 'ausschreibung', am: vorTagen(1), von: 'Ina Inhaber' },
    [n8]: { status: 'erledigt', quelle: 'ausschreibung', am: vorTagen(1), von: 'Ina Inhaber' },
  }));
  assert.deepEqual(ausschreibungFristen(privat, JETZT, 3), [{ nummer: n8, tage: 1 }]);
  fs.writeFileSync(freigabenPfad(privat), '{kaputt');
  assert.deepEqual(ausschreibungFristen(privat, JETZT, 3), [{ nummer: n7, tage: 0 }, { nummer: n8, tage: 1 }].sort((a, b) => a.tage - b.tage));
});

test('Auswertung: Zahlen je Art, Gründe, Quote; alter Stand und Einträge ohne Art zählen unter "unbekannt"', () => {
  const am = tage => new Date(JETZT.getTime() - tage * 86_400_000).toISOString();
  const stand = {
    'F-000001': { status: 'erledigt', quelle: 'entwurf', am: am(1), von: 'x' },
    'F-000002': { status: 'erledigt', quelle: 'entwurf', am: am(2), von: 'x' },
    'F-000003': { status: 'nicht-noetig', grund: 'doppelt', quelle: 'entwurf', am: am(3), von: 'x' },
    'F-000004': { status: 'nicht-noetig', quelle: 'entwurf', am: am(3), von: 'x' },
    'F-000005': { status: 'nicht-noetig', grund: 'nicht-relevant', quelle: 'ausschreibung', am: am(1), von: 'x' },
    'F-000006': { status: 'erledigt', quelle: 'entwurf', am: am(20), von: 'x' },
    'F-000007': { status: 'erledigt', am: am(1), von: 'x' },
  };
  const offen = [{ quelle: 'entwurf' }, { quelle: 'einkauf' }, { quelle: 'einkauf' }];
  const r = freigabenAuswertung(stand, offen, { jetzt: JETZT, tage: 14 });
  const art = k => r.arten.find(a => a.quelle === k);
  assert.deepEqual([art('entwurf').vorgelegt, art('entwurf').offen, art('entwurf').abgehakt, art('entwurf').erledigt, art('entwurf').nichtNoetig, art('entwurf').quote], [5, 1, 4, 2, 2, 50]);
  assert.deepEqual(art('entwurf').gruende, { 'schon-erledigt': 0, unbrauchbar: 0, 'nicht-relevant': 0, doppelt: 1, 'ohne-angabe': 1 });
  assert.equal(art('ausschreibung').gruende['nicht-relevant'], 1);
  assert.equal(art('ausschreibung').quote, 0);
  assert.deepEqual([art('einkauf').vorgelegt, art('einkauf').abgehakt, art('einkauf').quote], [2, 0, null], 'Einkauf wird nie abgehakt: keine Quote');
  assert.equal(art('unbekannt').erledigt, 1);
  assert.equal(freigabenAuswertung(stand, [], { jetzt: JETZT, tage: 30 }).arten.find(a => a.quelle === 'entwurf').abgehakt, 5, 'längerer Zeitraum');
});

test('Skript: gibt nur Zahlen aus, prüft den Aufruf, liest nichts Fremdes', () => {
  const privat = tmp();
  schreibeMessung(privat, [zeile('aa0020', { betreff: 'Geheimer Betreff' })]);
  hakeAb(privat, { nummer: freigabeNummer('entwurf', 'aa0020'), status: 'nicht-noetig', grund: 'doppelt', von: 'Ina Inhaber', jetzt: JETZT });
  const aus = []; const fehler = [];
  assert.equal(auswerten(['--tage', '7'], { privat, jetzt: JETZT, aus: t => aus.push(t), fehler: t => fehler.push(t) }), 0);
  const text = aus.join('\n');
  assert.match(text, /letzte 7 Tage/);
  assert.match(text, /Antwort-Entwurf prüfen/);
  assert.match(text, /nicht nötig 1 \(doppelt 1\)/);
  assert.match(text, /Quote erledigt ÷ abgehakt: 0 %/);
  for (const g of ['Geheim', 'Ina', 'aa0020', 'F-']) assert.ok(!text.includes(g), `"${g}" darf nicht ausgegeben werden`);
  for (const falsch of [['--tage'], ['--tage', 'x'], ['--tage', '0'], ['--was']]) {
    assert.equal(auswerten(falsch, { privat, jetzt: JETZT, aus() {}, fehler: t => fehler.push(t) }), 2, falsch.join(' '));
  }
  // Kaputter Abhak-Stand: Exit 1 statt leerer Zahlen.
  fs.writeFileSync(freigabenPfad(privat), '{"F-');
  assert.equal(auswerten([], { privat, jetzt: JETZT, aus() {}, fehler: t => fehler.push(t) }), 1);
  assert.equal(auswerten([], { privat: tmp(), jetzt: JETZT, aus: t => aus.push(t), fehler() {} }), 0);
});

// --- Mitarbeiter und Uebernehmen (Inhaber 2026-12-03) ------------------------------------------------

function ausschreibungUndEntwurf(privat) {
  schreibeMessung(privat, [zeile('aa0001')]);
  schreibeStatus(privat, { geprueftAm: vorTagen(1), neu: [{ id: 'a-1', titel: 'Testausschreibung', frist: '2099-01-01' }] });
  schreibeExport(privat, [bestellung(1067, [unklar(2)])]);
  return { entwurf: freigabeNummer('entwurf', 'aa0001'), ausschreibung: freigabeNummer('ausschreibung', 'a-1'), einkauf: freigabeNummer('einkauf', '1067') };
}

test('Rollen: Quellen je Benutzer - Inhaber und Notzugang alle, Mitarbeiter Entwurf und Einkauf, alles andere nichts', () => {
  assert.equal(quellenFuerBenutzer(null), null);
  assert.equal(quellenFuerBenutzer({ rolle: 'inhaber' }), null);
  assert.deepEqual([...quellenFuerBenutzer({ rolle: 'mitarbeiter' })], ['entwurf', 'einkauf', 'nachlauf', 'laden', 'bestellung', 'sendung']);
  assert.deepEqual(quellenFuerBenutzer({ rolle: 'lesen' }), []);
  assert.deepEqual(quellenFuerBenutzer({ rolle: 'irgendwas' }), []);
  assert.ok(!QUELLEN_MITARBEITER.includes('ausschreibung'));
});

test('Mitarbeiter-Sicht: nur ihre Arten, auch Quellenstand und Zähler; die gesperrte Quelle wird nicht einmal gelesen', () => {
  const privat = tmp();
  const n = ausschreibungUndEntwurf(privat);
  const alle = offeneFreigaben(privat, JETZT);
  assert.deepEqual(alle.offen.map(v => v.nummer).sort(), [n.entwurf, n.ausschreibung, n.einkauf].sort());
  const ma = offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER });
  assert.deepEqual(ma.offen.map(v => v.nummer).sort(), [n.entwurf, n.einkauf].sort());
  assert.deepEqual(ma.quellen.map(q => q.name), ['Antwort-Entwürfe', 'Einkauf', 'Bestell-Nachlauf'], 'Quellenstand nur zu den sichtbaren Arten');
  // Kaputte Ausschreibungs-Datei: der Inhaber sieht den Fehler, der Mitarbeiter bleibt davon unberührt.
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), '{kaputt');
  assert.equal(offeneFreigaben(privat, JETZT).fehler.length, 1);
  assert.deepEqual(offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER }).fehler, []);
  // Keine Quelle (Rolle "lesen"): nichts.
  assert.deepEqual(offeneFreigaben(privat, JETZT, { quellen: [] }).offen, []);
});

test('Mitarbeiter: Ausschreibung weder abhaken noch übernehmen - Antwort wie bei einer unbekannten Nummer', () => {
  const privat = tmp();
  const n = ausschreibungUndEntwurf(privat);
  const fehler = f => { try { f(); } catch (e) { return e.message; } return null; };
  const unbekannt = fehler(() => hakeAb(privat, { nummer: 'F-000000', status: 'erledigt', jetzt: JETZT, quellen: QUELLEN_MITARBEITER }));
  assert.equal(fehler(() => hakeAb(privat, { nummer: n.ausschreibung, status: 'erledigt', jetzt: JETZT, quellen: QUELLEN_MITARBEITER })), unbekannt);
  assert.equal(fehler(() => uebernimm(privat, { nummer: n.ausschreibung, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: JETZT, quellen: QUELLEN_MITARBEITER })), unbekannt);
  assert.equal(fs.existsSync(freigabenPfad(privat)), false, 'nichts geschrieben');
  // Der Inhaber darf beides.
  assert.equal(hakeAb(privat, { nummer: n.ausschreibung, status: 'erledigt', von: 'test-inhaber', jetzt: JETZT }).ok, true);
  // Ihre eigene Art darf ein Mitarbeiter abhaken.
  assert.equal(hakeAb(privat, { nummer: n.entwurf, status: 'erledigt', von: 'test-mitarbeiter', jetzt: JETZT, quellen: QUELLEN_MITARBEITER }).ok, true);
});

test('Übernehmen: nehmen, wieder nehmen, überschreiben (Vorgänger im Ergebnis), abgeben nur die eigene, Inhaber jede', () => {
  const privat = tmp();
  const n = ausschreibungUndEntwurf(privat);
  const nummer = n.einkauf;   // auch "Einkauf klaeren" ist uebernehmbar, obwohl nie abhakbar
  const t1 = new Date(JETZT.getTime() + 60_000);
  const a = uebernimm(privat, { nummer, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: JETZT, quellen: QUELLEN_MITARBEITER });
  assert.deepEqual(a, { ok: true, nummer, aktion: 'nehmen', zustaendig: { wer: 'test-mitarbeiter', seit: JETZT.toISOString() }, vorher: null });
  assert.deepEqual(JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'))[nummer], { zustaendig: { wer: 'test-mitarbeiter', seit: JETZT.toISOString() } });
  // Zweimal nehmen aendert nichts (Zeit bleibt).
  assert.equal(uebernimm(privat, { nummer, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: t1, quellen: QUELLEN_MITARBEITER }).zustaendig.seit, JETZT.toISOString());
  // Zustaendigkeit steht in der Liste, `ich` nach Anfragendem.
  const fuerMa = offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER, ich: 'test-mitarbeiter' }).offen.find(v => v.nummer === nummer);
  assert.deepEqual(fuerMa.zustaendig, { wer: 'test-mitarbeiter', seit: JETZT.toISOString(), ich: true, liegt: false, werktage: 0 });
  assert.equal(offeneFreigaben(privat, JETZT, { ich: 'test-inhaber' }).offen.find(v => v.nummer === nummer).zustaendig.ich, false);
  // Jemand anderes uebernimmt: Vorgaenger im Ergebnis.
  const b = uebernimm(privat, { nummer, aktion: 'nehmen', von: 'test-inhaber', jetzt: t1 });
  assert.equal(b.vorher, 'test-mitarbeiter');
  assert.equal(b.zustaendig.wer, 'test-inhaber');
  // Abgeben: eine fremde Karte nicht (Verboten -> 403 im Server), eigene ja, der Inhaber jede.
  assert.throws(() => uebernimm(privat, { nummer, aktion: 'abgeben', von: 'test-mitarbeiter', jetzt: t1, quellen: QUELLEN_MITARBEITER }), FreigabeVerboten);
  assert.equal(JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'))[nummer].zustaendig.wer, 'test-inhaber', 'abgelehnt: nichts geändert');
  assert.equal(uebernimm(privat, { nummer, aktion: 'abgeben', von: 'test-inhaber', jetzt: t1 }).zustaendig, null);
  assert.equal(liesAbgehakt(privat)[nummer], undefined, 'leerer Eintrag verschwindet');
  uebernimm(privat, { nummer, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: t1, quellen: QUELLEN_MITARBEITER });
  assert.equal(uebernimm(privat, { nummer, aktion: 'abgeben', von: 'test-inhaber', jetzt: t1, istInhaber: true }).vorher, 'test-mitarbeiter');
  // Abgeben ohne Zustaendigkeit ist kein Fehler und schreibt nichts.
  assert.equal(uebernimm(privat, { nummer, aktion: 'abgeben', von: 'test-mitarbeiter', jetzt: t1, quellen: QUELLEN_MITARBEITER }).zustaendig, null);
  // Falsche Eingaben.
  assert.throws(() => uebernimm(privat, { nummer, aktion: 'vielleicht', von: 'x', jetzt: JETZT }), /Aktion unbekannt/);
  assert.throws(() => uebernimm(privat, { nummer: 'F-000000', aktion: 'nehmen', von: 'x', jetzt: JETZT }), /Nummer unbekannt/);
  assert.throws(() => uebernimm(privat, { nummer: 'zzz', aktion: 'nehmen', von: 'x', jetzt: JETZT }), /Nummer unbekannt/);
});

test('Ein Eintrag nur mit Zuständigkeit zählt nicht als abgehakt: bleibt offen, nicht in "heute abgehakt", nicht in der Auswertung', () => {
  const privat = tmp();
  const n = ausschreibungUndEntwurf(privat);
  uebernimm(privat, { nummer: n.entwurf, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: JETZT });
  assert.equal(istAbgehakt(liesAbgehakt(privat)[n.entwurf]), false);
  const r = offeneFreigaben(privat, JETZT);
  assert.ok(r.offen.some(v => v.nummer === n.entwurf), 'bleibt offen');
  assert.equal(r.erledigtHeute, 0);
  const aw = freigabenAuswertung(liesAbgehakt(privat), r.offen, { jetzt: JETZT });
  assert.deepEqual(aw.arten.map(x => [x.quelle, x.abgehakt, x.vorgelegt]).sort(), [['ausschreibung', 0, 1], ['einkauf', 0, 1], ['entwurf', 0, 1]], 'keine unbekannte Art, kein Abgehakt');
  // Ein kaputter Zustaendig-Eintrag (ohne Namen/Zeit) gilt als niemand.
  fs.writeFileSync(freigabenPfad(privat), JSON.stringify({ [n.entwurf]: { zustaendig: { wer: '', seit: 'kaputt' } } }));
  assert.equal(offeneFreigaben(privat, JETZT).offen.find(v => v.nummer === n.entwurf).zustaendig, null);
  // Verschwindet die Karte aus der Quelle, bleibt der Eintrag stehen, zaehlt aber nirgends mit.
  fs.writeFileSync(freigabenPfad(privat), JSON.stringify({ 'F-abcdef': { zustaendig: { wer: 'test-mitarbeiter', seit: JETZT.toISOString() } } }));
  const r2 = offeneFreigaben(privat, JETZT);
  assert.equal(r2.offen.length, 3);
  assert.equal(r2.erledigtHeute, 0);
  assert.equal(liesAbgehakt(privat)['F-abcdef'].zustaendig.wer, 'test-mitarbeiter', 'kein Aufräumen nötig');
});

test('Haken beendet die Zuständigkeit und die Karte lässt sich danach nicht mehr übernehmen', () => {
  const privat = tmp();
  const n = ausschreibungUndEntwurf(privat);
  uebernimm(privat, { nummer: n.entwurf, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: JETZT });
  hakeAb(privat, { nummer: n.entwurf, status: 'erledigt', von: 'test-mitarbeiter', jetzt: JETZT });
  const e = liesAbgehakt(privat)[n.entwurf];
  assert.equal(e.status, 'erledigt');
  assert.equal(e.zustaendig, undefined);
  assert.throws(() => uebernimm(privat, { nummer: n.entwurf, aktion: 'nehmen', von: 'test-inhaber', jetzt: JETZT }), /Nummer unbekannt/);
  assert.equal(offeneFreigaben(privat, JETZT).erledigtHeute, 1);
});

test('Vertretung: übernommen und 2 Werktage ohne Haken = liegt; Sonntag zählt nicht; Haken beendet es', async () => {
  const { werktageSeit, LIEGT_AB_WERKTAGEN } = await import('../lib/freigabe-liste.mjs');
  assert.equal(LIEGT_AB_WERKTAGEN, 2);
  // Do 03.12. -> Fr 04.12. = 1, Sa 05.12. = 2, So 06.12. = 2, Mo 07.12. = 3
  assert.equal(werktageSeit(JETZT, new Date('2026-12-03T22:00:00Z')), 0, 'derselbe Tag (Berlin 23 Uhr)');
  assert.equal(werktageSeit(JETZT, new Date('2026-12-04T09:00:00Z')), 1);
  assert.equal(werktageSeit(JETZT, new Date('2026-12-05T09:00:00Z')), 2);
  assert.equal(werktageSeit(JETZT, new Date('2026-12-06T09:00:00Z')), 2, 'Sonntag zählt nicht');
  assert.equal(werktageSeit(JETZT, new Date('2026-12-07T09:00:00Z')), 3);
  const privat = tmp();
  const n = ausschreibungUndEntwurf(privat);
  uebernimm(privat, { nummer: n.einkauf, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: JETZT, quellen: QUELLEN_MITARBEITER });
  const karte = jetzt => offeneFreigaben(privat, jetzt, { quellen: QUELLEN_MITARBEITER, ich: 'test-inhaber' }).offen.find(v => v.nummer === n.einkauf);
  assert.equal(karte(new Date('2026-12-04T09:00:00Z')).zustaendig.liegt, false);
  assert.deepEqual(karte(new Date('2026-12-05T09:00:00Z')).zustaendig, { wer: 'test-mitarbeiter', seit: JETZT.toISOString(), ich: false, liegt: true, werktage: 2 });
  // Jemand anderes uebernimmt: die Uhr beginnt neu.
  uebernimm(privat, { nummer: n.einkauf, aktion: 'nehmen', von: 'test-inhaber', jetzt: new Date('2026-12-05T09:00:00Z') });
  assert.equal(karte(new Date('2026-12-05T10:00:00Z')).zustaendig.liegt, false);
});

// --- Fluffy-Aktionen bestaetigen (Inhaber 2026-12-09, w-605) ---
function schreibeFluffy(privat, liste) {
  fs.mkdirSync(path.join(privat, 'fluffy'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'fluffy', 'bestaetigen.json'), typeof liste === 'string' ? liste : JSON.stringify(liste));
}
const fluffyEintrag = (id, extra = {}) => ({
  id, aktion: 'kundenmail-senden', aussenwirkung: 'Mail an Kunden', daten: { vorgang: '#1067', text: 'Ihre Ware ist da', email: 'erika@example.net', telefon: '+49 3301 123456', kontakt: 'erika@example.net' },
  begruendung: 'Kunde fragt nach Lieferstand', angelegt: vorTagen(1), angehalten: vorTagen(1), status: 'wartet', ...extra,
});

test('Fluffy: Karte je wartendem Eintrag, ohne Mail/Telefon; Nummer stabil (Vektor gilt auch in tp-fluffy)', () => {
  const privat = tmp();
  schreibeFluffy(privat, [fluffyEintrag('f-1'), fluffyEintrag('f-2', { status: 'ausgefuehrt' }), fluffyEintrag('f-3', { status: 'abgelehnt' })]);
  const { offen, fehler } = offeneFreigaben(privat, JETZT);
  assert.deepEqual(fehler, []);
  assert.equal(offen.length, 1);
  const k = offen[0];
  assert.equal(k.quelle, 'fluffy');
  assert.equal(k.art, 'Fluffy-Aktion bestätigen');
  assert.equal(k.nummer, freigabeNummer('fluffy', 'f-1'));
    assert.equal(k.nummer, 'F-3a6789', 'Vektor: sha256("fluffy:f-1"), gleich in tp-fluffy');
  assert.match(k.zusatz, /kundenmail-senden/);
  assert.match(k.zusatz, /Mail an Kunden/);
  assert.match(k.zusatz, /vorgang: #1067/);
  assert.match(k.zusatz, /Grund: Kunde fragt/);
  assert.ok(!/@|\+49|123456/.test(JSON.stringify(k)), 'keine Mail, kein Telefon auf der Karte');
});

test('Fluffy: nur Inhaber (nicht in QUELLEN_MITARBEITER); fehlende Datei leer, beschädigte ein Fehler', () => {
  assert.ok(!QUELLEN_MITARBEITER.includes('fluffy'));
  const privat = tmp();
  assert.deepEqual(offeneFreigaben(privat, JETZT).offen, []);
  assert.deepEqual(offeneFreigaben(privat, JETZT).fehler, []);
  schreibeFluffy(privat, [fluffyEintrag('f-1')]);
  assert.equal(offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER }).offen.length, 0, 'Mitarbeiter sieht nichts');
  assert.throws(() => hakeAb(privat, { nummer: freigabeNummer('fluffy', 'f-1'), status: 'erledigt', quellen: QUELLEN_MITARBEITER }), FreigabeFehler, 'Mitarbeiter darf nicht abhaken');
  schreibeFluffy(privat, '{kaputt');
  const r = offeneFreigaben(privat, JETZT);
  assert.equal(r.offen.length, 0);
  assert.match(r.fehler[0], /Fluffy-Aktionen.*beschädigt/);
  assert.equal(fs.readFileSync(path.join(privat, 'fluffy', 'bestaetigen.json'), 'utf8'), '{kaputt', 'nichts überschrieben');
});

test('Fluffy: Haken "erledigt" = ausführen, "nicht nötig" = ablehnen; beides schreibt nur den Abhak-Stand', () => {
  const privat = tmp();
  schreibeFluffy(privat, [fluffyEintrag('f-1'), fluffyEintrag('f-2')]);
  const n1 = freigabeNummer('fluffy', 'f-1');
  const n2 = freigabeNummer('fluffy', 'f-2');
  hakeAb(privat, { nummer: n1, status: 'erledigt', von: 'Inhaber', jetzt: JETZT });
  hakeAb(privat, { nummer: n2, status: 'nicht-noetig', von: 'Inhaber', jetzt: JETZT });
  const stand = liesAbgehakt(privat);
  assert.equal(stand[n1].status, 'erledigt');
  assert.equal(stand[n2].status, 'nicht-noetig');
  assert.equal(stand[n1].quelle, 'fluffy');
  assert.equal(offeneFreigaben(privat, JETZT).offen.length, 0);
});
