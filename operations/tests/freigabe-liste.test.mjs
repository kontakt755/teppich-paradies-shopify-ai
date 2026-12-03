import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  freigabeNummer, entwurfVorschlaege, ausschreibungVorschlaege, einkaufVorschlaege, ausschreibungFristen, offeneFreigaben, hakeAb, liesAbgehakt,
  freigabenAuswertung, freigabenPfad, FreigabeFehler, ENTWURF_TAGE, ART, GRUENDE,
} from '../lib/freigabe-liste.mjs';
import { messungPfad } from '../lib/postfach-entwuerfe.mjs';
import { schreibStatus } from '../lib/routinen.mjs';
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
  assert.deepEqual(r.quellen.map(q => [q.name, q.zuletzt, q.ok]), [['Antwort-Entwürfe', null, false], ['Ausschreibungen', null, false], ['Einkauf', null, false]], 'ohne Läufe ist keine Quelle aktuell');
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
