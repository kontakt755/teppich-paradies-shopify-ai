// Verschnitt je Bestellposition. Alle Bestellungen, Artikel und Masse sind erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verschnittJePosition, verschnittSummen, verschnittText, abFlaechen } from '../lib/verschnitt.mjs';
import { leseBelegsammlung, main } from '../scripts/verschnitt.mjs';

const GEKETTELT = 'Einfassung: Gekettelt';
const pos = (id, teil = {}) => ({ lineItemId: id, orderId: 'o1', titel: 'Testteppich', farbe: 'Grau', lieferant: 'A', istMuster: false, eigenleistung: false, mengeBestellt: 560,
  masspruefung: { einheit: '× 0,01 m²' }, ausfuehrung: ['Fertigmaß: 200 × 280 cm (Rechteck)', GEKETTELT], ausRolleCm: 400, florVerlauf: false, bestellmenge: null, ...teil });
const auftrag = (positionen, teil = {}) => ({ id: 'o1', name: '#T1', datum: '2099-03-05T10:00:00Z', positionen, ...teil });
const lauf = (positionen, opt, teil) => verschnittJePosition([auftrag(positionen, teil)], opt);
const kauf = (qm_verkauft, qm_berechnet, klasse = 'R') => ({ '#T1': { klasse, qm_verkauft, qm_berechnet } });

test('Volle Rollenbreite laut Rechnung: Mehrflaeche und rechnerisches Reststueck', () => {
  // laut Rechnung 400 x 283: die 280 lagen laengs, neben den 200 cm bleibt ein Streifen
  const [z] = lauf([pos('l1')], { kaeufe: kauf(5.6, 11.32) });
  assert.deepEqual([z.verkauftM2, z.bestelltM2, z.mehrM2, z.quelle, z.anteilig], [5.6, 11.32, 5.72, 'beleg', false]);
  assert.deepEqual(z.rest, { breiteCm: 197, laengeCm: 283 }, '400 - 200 - 3 cm Kettelzugabe');
  assert.equal(z.florGedreht, false);
});

test('Velours quer zur Rolle wird nur gemeldet, nicht vorgeschlagen', () => {
  const gedreht = lauf([pos('l1', { florVerlauf: true })], { kaeufe: kauf(5.6, 8.12) });
  assert.deepEqual(gedreht[0].rest, { breiteCm: 117, laengeCm: 203 });
  assert.equal(gedreht[0].florGedreht, true);
  assert.equal(lauf([pos('l1', { florVerlauf: true })], { kaeufe: kauf(5.6, 11.32) })[0].florGedreht, false);
  assert.equal(verschnittSummen(gedreht).florGedreht, 1);
  assert.match(verschnittText(gedreht), /quer zur Rolle gelegt: 1 \(Regel „nicht drehen“ prüfen\)/);
});

test('Quellen: Rechnung vor gelesener AB vor Bestellmass vor abgeleitet; ohne Beleg gerechnet', () => {
  const statusAlle = { 'o1::l1': { status: 'bestellt', bestellmass: { bestellt: { b: 400, l: 250 }, kettel: { b: 200, l: 280 } } } };
  const abM2 = new Map([['l1', 11]]);
  const q = opt => { const [z] = lauf([pos('l1')], opt); return [z.quelle, z.bestelltM2]; };
  assert.deepEqual(q({ statusAlle, abM2, kaeufe: kauf(5.6, 12) }), ['beleg', 12]);
  assert.deepEqual(q({ statusAlle, abM2, kaeufe: kauf(5.6, 12, 'A') }), ['ab', 11]);
  assert.deepEqual(q({ statusAlle, kaeufe: kauf(5.6, 12, 'A') }), ['vermerk', 10]);
  assert.deepEqual(q({ kaeufe: kauf(5.6, 12, 'A') }), ['abgeleitet', 12]);
  assert.equal(q({ kaeufe: kauf(5.6, 12, 'U') })[0], 'gerechnet', 'unklare Belege zaehlen nicht');
  assert.equal(q({ kaeufe: kauf(9, 12) })[0], 'gerechnet', 'nennt der Beleg eine andere verkaufte Flaeche, fehlt ihm eine Position');
});

test('Raummass schneidet der Lieferant: bestellt ist das Stueck, kein Verschnitt; Meterware rechnet mit Laufmetern', () => {
  const [raum] = lauf([pos('l1', { ausfuehrung: ['Fertigmaß: 200 × 280 cm (Rechteck)', 'Einfassung: ohne Einfassung'] })]);
  assert.deepEqual([raum.bestelltM2, raum.mehrM2, raum.quelle, raum.rest], [5.6, 0, 'gerechnet', null]);
  const [meter] = lauf([pos('l1', { mengeBestellt: 18, masspruefung: { einheit: 'm²' }, ausfuehrung: [], bestellmenge: { menge: 4.35, einheit: 'lfm', text: '4,35 lfm × 4,00 m' } })]);
  assert.deepEqual([meter.verkauftM2, meter.bestelltM2, meter.mehrM2], [18, 17.4, -0.6]);
  const s = verschnittSummen([raum, meter]).gesamt;
  assert.deepEqual([s.mehrM2, s.wenigerM2], [0, 0.6], 'das Aufrunden verdeckt keinen Verschnitt');
});

test('Mehrere Positionen teilen sich Rechnung oder gemeinsames Stueck nach verkaufter Flaeche, ohne erfundenes Reststueck', () => {
  const zwei = [pos('l1', { mengeBestellt: 600 }), pos('l2', { mengeBestellt: 300, ausfuehrung: ['Fertigmaß: 150 × 200 cm (Rechteck)', GEKETTELT] })];
  const z = lauf(zwei, { kaeufe: kauf(9, 12) });
  assert.deepEqual(z.map(x => [x.bestelltM2, x.anteilig, x.rest]), [[8, true, null], [4, true, null]]);
  const bestellmass = { gemeinsam: true, gruppeIds: ['l1', 'l2'], bestellt: { b: 400, l: 300 } };
  const g = lauf(zwei, { statusAlle: { 'o1::l1': { status: 'bestellt', bestellmass }, 'o1::l2': { status: 'bestellt', bestellmass } } });
  assert.deepEqual(g.map(x => [x.bestelltM2, x.quelle]), [[8, 'vermerk'], [4, 'vermerk']], 'das eine Stueck zaehlt nicht doppelt');
});

test('Storno, Test, Muster, Nebenleistung und Stueckware zaehlen nicht; unplausible Menge bekommt keine Zahl', () => {
  assert.equal(lauf([pos('l1')], {}, { storniert: true }).length, 0);
  assert.equal(lauf([pos('l1')], {}, { testbestellung: true }).length, 0);
  assert.equal(lauf([pos('a', { istMuster: true }), pos('b', { eigenleistung: true }), pos('c', { masspruefung: null })]).length, 0);
  const [z] = lauf([pos('l1', { mengeBestellt: 56000 })], { kaeufe: kauf(560, 600) });
  assert.equal(z.bestelltM2, null);
  assert.match(z.grund, /passt nicht zum Fertigmaß/);
  assert.equal(verschnittSummen([z]).ohneAngabe, 1);
});

test('Summen je Monat und Lieferant, Reste nach Groesse, Text ohne Kundennamen', () => {
  const zeilen = verschnittJePosition([
    auftrag([pos('l1')], { kundenname: 'Erika Beispiel' }),
    { id: 'o2', name: '#T2', datum: '2099-04-01T10:00:00Z', positionen: [pos('l2', { orderId: 'o2', lieferant: 'B', titel: 'Anderer' })] },
  ], { kaeufe: { '#T1': { klasse: 'R', qm_verkauft: 5.6, qm_berechnet: 11.32 }, '#T2': { klasse: 'AB', qm_verkauft: 5.6, qm_berechnet: 5.6 } } });
  const s = verschnittSummen(zeilen);
  assert.deepEqual(s.jeMonat.map(x => [x.schluessel, x.mehrM2]), [['2099-03', 5.72], ['2099-04', 0]]);
  assert.deepEqual(s.jeLieferant.map(x => [x.schluessel, x.mitMehr]), [['A', 1], ['B', 0]]);
  assert.deepEqual([s.belegt, s.reste.stuecke, s.reste.ab1m2, s.reste.ab100cm], [2, 1, 1, 1]);
  const text = verschnittText(zeilen);
  assert.match(text, /5,72 m² mehr bei 1 von 2 Positionen \(51 % der verkauften 11,20 m²\)/);
  assert.match(text, /#T1 .*Rest 197 × 283 cm/);
  assert.doesNotMatch(text, /#T2|Erika/);
  assert.match(verschnittText(zeilen, { alle: true }), /#T2/);
});

test('abFlaechen: je Position gilt die neueste AB', () => {
  const m = abFlaechen([{ datum: '2099-03-09', flaechen: [{ lineItemId: 'l1', m2: 9 }] }, { datum: '2099-03-01', flaechen: [{ lineItemId: 'l1', m2: 7 }, { lineItemId: 'l2', m2: 3 }] }]);
  assert.deepEqual([...m.entries()].sort(), [['l1', 9], ['l2', 3]]);
});

test('Skript: neueste Belegsammlung, ohne Bestelldaten Exit 2, --json nie ins Repository', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verschnitt-'));
  try {
    assert.deepEqual(leseBelegsammlung(dir), {});
    for (const [n, q] of [['rentabilitaet-2099-01-01', 1], ['rentabilitaet-2099-02-01', 2]]) {
      fs.mkdirSync(path.join(dir, n));
      fs.writeFileSync(path.join(dir, n, 'belege-daten.json'), JSON.stringify({ kauefe: { '#T1': { qm_berechnet: q } } }));
    }
    fs.mkdirSync(path.join(dir, 'rentabilitaet-2099-03-01'));
    assert.equal(leseBelegsammlung(dir)['#T1'].qm_berechnet, 2, 'ein Ordner ohne Belegdaten zaehlt nicht');
    const fehler = console.error; console.error = () => {};
    try { assert.equal(await main([], { privatDir: dir }), 2); assert.equal(await main(['--json'], { privatDir: dir }), 2); } finally { console.error = fehler; }
    const ziel = new URL('../../verschnitt-test.json', import.meta.url).pathname;
    await assert.rejects(main(['--json', ziel], { privatDir: dir }));
    assert.equal(fs.existsSync(ziel), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
