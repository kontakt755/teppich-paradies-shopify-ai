import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ergaenzeUmGls, glsMeldung, merkeMeldung, planeGlsBuchungen } from '../lib/gls-meldung.mjs';

const VON = 'GLS Paket <no-reply@gls-pakete.de>';
const LINK = `( https://url1.gls-pakete.de/ls/click?upn=${'x'.repeat(900)} )`;
const unterwegs = (nr = '40000000001', { an = 'Erika Muster\nBeispielstraße 14, 10115 Berlin', versender = 'Hersteller I GmbH' } = {}) => ({
  von: VON, betreff: '📦 Dein GLS Paket ist unterwegs!',
  text: `Versendet\n\nSendung verfolgen ${LINK}\n\nDeine Paketinfos\nSendungsnummer\n${nr} ${LINK} (Z0AAAAAA)\nVersender\n${versender}\nWerkstr. 2, 12345 Musterstadt\nEmpfänger\n${an}\n\nPermanente Abstellerlaubnis`,
});
const zugestellt = nr => ({ von: VON, betreff: '📦 Dein GLS Paket wurde an deinem Wunschort zugestellt.', text: `Zugestellt\nZustellort\nWunschort\nDeine Paketinfos\nSendungsnummer\n${nr} (Z0AAAAAA)\nVersender\nHersteller I GmbH` });
const TAG = '2026-12-15T17:00:00.000Z';
const ablageAus = (...paare) => { const a = {}; paare.forEach(([m, datum], i) => merkeMeldung(a, glsMeldung(m), { id: `m${i}`, datum })); return a; };
const pos = (id, extra = {}) => ({ lineItemId: id, lieferant: 'I', istMuster: false, eigenleistung: false, shopifyOffen: true, eintrag: { status: 'bestellt' }, ...extra });
const auftrag = (id, positionen, extra = {}) => ({ orderId: id, orderName: `#${id}`, plz: '10115', strasse: 'Beispielstr. 14', datum: '2026-12-12T10:00:00Z', positionen, ...extra });
const STAMM = { lieferanten: { A: { anzeigename: 'Grossmann Handel' }, I: { anzeigename: 'Hersteller I' } } };
const plane = (kandidaten, meldungen = ablageAus([unterwegs(), TAG]), extra = {}) => planeGlsBuchungen({ meldungen, kandidaten, stammdaten: STAMM, ...extra });

test('Meldung lesen: Nummer, Stand, Versender und Anschrift, kein Empfaengername', () => {
  assert.deepEqual(glsMeldung(unterwegs()), { nummer: '40000000001', status: 'unterwegs', versender: 'Hersteller I GmbH', plz: '10115', strasse: 'beispielstr14' });
  assert.equal(glsMeldung(zugestellt('40000000001')).status, 'zugestellt');
  assert.equal(glsMeldung({ ...unterwegs(), von: 'a@gls-pakete.de.fremd.example' }), null, 'nur die echte Absenderdomain');
  assert.equal(glsMeldung({ ...unterwegs(), betreff: 'Dein Paket verspätet sich.' }), null);
  assert.equal(glsMeldung({ ...unterwegs(), betreff: 'Dein GLS Paket konnte nicht zugestellt werden' }), null);
});

test('unterwegs: genau diese Bestellung mit Sendungsnummer, Versandmail erlaubt', () => {
  const r = plane([auftrag('1', [pos('a'), pos('b')]), auftrag('2', [pos('c')], { strasse: 'Beispielstr. 140' })], undefined, { mehrere: true });
  assert.deepEqual(r.liste.map(x => [x.orderId, x.lineItemId, x.sendung.nummer, x.sendung.dienst, x.zugestellt]), [['1', 'a', '40000000001', 'GLS', false], ['1', 'b', '40000000001', 'GLS', false]]);
});

test('zugestellt (auch am Wunschort ohne Anschrift): gebucht wird, aber ohne Kundenmail', () => {
  const m = ablageAus([unterwegs(), TAG], [zugestellt('40000000001'), '2026-12-16T09:00:00.000Z']);
  const r = plane([auftrag('1', [pos('a')])], m);
  assert.equal(r.liste[0].zugestellt, true);
  assert.equal(r.liste[0].datum, TAG);
});

test('Namenszusatz hinter der Hausnummer passt, andere Hausnummer nicht', () => {
  const m = an => ablageAus([unterwegs('40000000001', { an }), TAG]);
  const k = [auftrag('1', [pos('a')])];
  assert.equal(plane(k, m('Will\nBeispielstraße 14 Will, 10115 Berlin')).liste.length, 1);
  assert.equal(plane(k, m('Will\nBeispielstraße 14a, 10115 Berlin')).liste.length, 0);
  assert.equal(plane(k, m('Will\nBeispielstraße 14a Will, 10115 Berlin')).liste.length, 0);
  assert.equal(plane(k, m('Will\nBeispielstraße 14 a, 10115 Berlin')).liste.length, 0);
  assert.equal(plane([auftrag('1', [pos('a')], { strasse: 'Beispielstr. 14 A' })], m('Will\nBeispielstraße 14a Will, 10115 Berlin')).liste.length, 1);
  assert.equal(plane(k, m('Will\nBeispielstraße 140, 10115 Berlin')).liste.length, 0);
});

test('nie buchen, wenn es nicht eindeutig ist', () => {
  const grund = (k, ...rest) => { const r = plane(k, ...rest); assert.equal(r.liste.length, 0); return r.offen[0]?.grund; };
  assert.match(grund([auftrag('1', [pos('a')]), auftrag('2', [pos('b')])]), /mehrere offene Bestellungen/);
  assert.match(grund([auftrag('1', [pos('a')]), auftrag('2', [pos('b', { istMuster: true })])]), /Muster offen/);
  assert.match(grund([auftrag('1', [pos('a'), pos('b', { lieferant: 'C' })])]), /mehreren Lieferanten/);
  assert.match(grund([auftrag('1', [pos('a')])], ablageAus([unterwegs('40000000001', { versender: 'Grossmann Handel NL Nord' }), TAG])), /nicht als Lieferant/);
  assert.match(grund([auftrag('1', [pos('a', { lagerware: true })])]), /Lagerware/);
  assert.match(grund([auftrag('1', [pos('a')])], undefined, { plan: { gestoppt: [{ orderId: '1', art: 'storno', grund: 'Storno' }] } }), /Storno/);
  assert.equal(grund([auftrag('1', [pos('a')], { datum: '2026-12-16T10:00:00Z' })]), undefined, 'Bestellung nach der Meldung');
  assert.equal(grund([auftrag('1', [pos('a', { eintrag: { status: 'raus' } })])]), undefined, 'schon raus');
  assert.equal(grund([auftrag('1', [pos('a')])], ablageAus([unterwegs('40000000001', { versender: 'Teppich Paradies Oranienburg GmbH' }), TAG])), undefined, 'eigenes Paket');
});

test('Stopps und Sperren gelten auch fuer GLS; mehrere Positionen nur mit Schalter', () => {
  const grund = (k, extra) => { const r = plane(k, undefined, extra); assert.equal(r.liste.length, 0); return r.offen[0]?.grund; };
  const eine = [auftrag('1', [pos('a')])];
  assert.match(grund(eine, { plan: { gestoppt: [{ orderId: '1', lineItemId: 'a', art: 'versand', grund: 'Teilmenge: weniger als bestellt' }] } }), /Teilmenge/);
  assert.match(grund(eine, { plan: { gestoppt: [{ orderId: '1', lineItemId: null, art: 'rechnung', grund: 'Widerspruch' }] } }), /Widerspruch/);
  assert.equal(plane(eine, undefined, { plan: { gestoppt: [{ orderId: '1', lineItemId: null, art: 'ab', grund: 'x' }] } }).liste.length, 1, 'AB-Stopp sagt nichts zum Versand');
  assert.match(grund([auftrag('1', [pos('a', { eintrag: { status: 'bestellt', belegvermerke: { versand: { gesperrt: { grund: 'x' } } } } })])]), /gesperrt/);
  assert.match(grund([auftrag('1', [pos('a'), pos('e', { eigenleistung: true })])]), /Eigenleistung/);
  assert.match(grund(eine, { stammdaten: { lieferanten: {} } }), /nicht als Lieferant/);
  assert.equal(plane(eine, undefined, { stammdaten: { lieferanten: {} }, glsVersender: { I: ['Hersteller I'] } }).liste.length, 1, 'Name aus der privaten Zuordnung');
  assert.match(grund([auftrag('1', [pos('a', { lieferant: 'UNGEKLAERT' })])]), /nicht als Lieferant/);
  const zwei = plane([auftrag('1', [pos('a'), pos('b')])]);
  assert.equal(zwei.liste.length, 0);
  assert.equal(zwei.info.length, 2, 'ergaenzt aber eine Buchung laut Beleg');
  assert.match(zwei.offen[0].grund, /mehrere Positionen/);
});

test('Versendername: hinterlegte Namen gelten allein, ein gemeinsames erstes Wort reicht nicht', () => {
  const m = ablageAus([unterwegs('40000000001', { versender: 'Hersteller B GmbH' }), TAG]);
  assert.equal(plane([auftrag('1', [pos('a')])], m).liste.length, 0);
  assert.equal(plane([auftrag('1', [pos('a')])], undefined, { glsVersender: { I: ['Anderer Name'] } }).liste.length, 0);
});

test('Lieferweg zu uns, Teilversand und mehrere Stueck werden nicht gebucht', () => {
  const grund = p => { const r = plane([auftrag('1', [p])]); assert.equal(r.liste.length, 0); return r.offen[0].grund; };
  assert.match(grund(pos('a', { eintrag: { status: 'bestellt', ueber: 'laden' } })), /Lieferweg/);
  assert.match(grund(pos('a', { shopifyTeil: true })), /schon versendet/);
  assert.match(grund(pos('a', { mengeBestellt: 2 })), /mehrere/);
  assert.equal(plane([auftrag('1', [pos('a', { mengeBestellt: 1, eintrag: { status: 'bestellt', ueber: 'kunde' } })])]).liste.length, 1);
});

test('Buchung laut Beleg: GLS-Zustellung nur bei gleicher oder fehlender Sendungsnummer', () => {
  const info = [{ orderId: '1', lineItemId: 'a', sendung: { nummer: '40000000001', dienst: 'GLS' }, zugestellt: true }];
  const mit = sendung => ergaenzeUmGls([{ orderId: '1', lineItemId: 'a', sendung }], info)[0];
  assert.deepEqual([mit(null).zugestellt, mit(null).sendung.nummer], [true, '40000000001']);
  assert.equal(mit({ nummer: '4000 0000 001', dienst: 'GLS' }).zugestellt, true);
  assert.equal(mit({ nummer: '49999999999', dienst: 'GLS' }).zugestellt, undefined);
});

test('Mehrere Stueck nie, auch mit Schalter; zwei Sendungen zur selben Bestellung heben sich auf', () => {
  assert.equal(plane([auftrag('1', [pos('a', { mengeBestellt: 2 })])], undefined, { mehrere: true }).liste.length, 0);
  const zwei = plane([auftrag('1', [pos('a')])], ablageAus([unterwegs(), TAG], [unterwegs('40000000002'), '2026-12-16T17:00:00.000Z']));
  assert.deepEqual([zwei.liste.length, zwei.info.length], [0, 0]);
  assert.match(zwei.offen.at(-1).grund, /mehrere GLS-Sendungen/);
});
