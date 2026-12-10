// Faktura-Erkennung, Bestellnummer im Anhangsnamen, Bezug aus dem Belegarchiv, Nachlauf-Skript. Nur erfundene Werte.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { klassifiziere, referenzen, anhangNummern, ordneZu, neuBewertet, kandidatenAus } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';
import { archivBezuege, mitArchiv, nummernAusXml } from '../lib/lieferbeleg-archiv.mjs';
import { bewerteNeu } from '../scripts/lieferbelege-neu-bewerten.mjs';

const kand = (nr, lieferant = 'A') => kandidatenAus([{
  orderId: `o${nr}`, orderName: `#${nr}`, datum: '2026-11-02T10:00:00Z', kundenname: 'Erika Mustermann',
  auftrag: { positionen: [{ lineItemId: `l${nr}`, lieferant, istMuster: false }] },
}], {});
const FAKTURA = { von: 'rechnung@lieferant-a.example', betreff: 'Faktura 921000000 vom 13.11.2026', text: 'Anbei Ihre Rechnung/Kreditnote.', anhaenge: ['Faktura 921000000-#1078 Mustermann.pdf'] };

test('Faktura ist eine Rechnung; "Rechnung/Kreditnote" im Text ebenso; reine Gutschrift/Kreditnote nicht', () => {
  assert.equal(klassifiziere(FAKTURA).art, 'rechnung');
  assert.equal(klassifiziere({ von: 'x@lieferant-a.example', betreff: 'Unterlagen', text: 'Faktura und Rechnung/Kreditnote im Anhang', anhaenge: ['a.pdf'] }).art, 'rechnung');
  const gs = klassifiziere({ von: 'x@lieferant-a.example', betreff: 'Kreditnote 77 vom 13.11.2026', text: '', anhaenge: ['Kreditnote 77.pdf'] });
  assert.deepEqual([gs.art, /Gutschrift/.test(gs.grund)], ['beleg', true]);
  assert.equal(klassifiziere({ von: 'x@lieferant-a.example', betreff: 'Gutschrift GS1', text: '', anhaenge: ['GS1.pdf'] }).art, 'beleg');
  assert.equal(klassifiziere({ von: 'x@lieferant-a.example', betreff: 'Rechnung R1 mit Gutschrift', text: '', anhaenge: [] }).art, 'rechnung');
});

test('Bestellnummer im Anhangsnamen: nur "#" plus 3 bis 8 Ziffern', () => {
  assert.deepEqual(anhangNummern(['Faktura 921000000-#1078 Mustermann.pdf', 'x #12.pdf', 'Rechnung 4711.pdf', 'y #1078 #2001.pdf']), ['#1078', '#2001']);
  assert.deepEqual(referenzen(FAKTURA).anhangNummern, ['#1078']);
  assert.deepEqual(referenzen({ betreff: 'Hallo', anhaenge: [] }).anhangNummern, []);
});

test('Zuordnung: Nummer im Anhangsnamen ist sicher bei passendem Lieferanten, sonst nur Vorschlag; kein Treffer ohne exakte Nummer', () => {
  const b = { datum: '2026-11-13T08:00:00Z', refs: referenzen(FAKTURA), lieferant: 'A' };
  const z = ordneZu(b, kand(1078));
  assert.deepEqual([z.stufe, z.orderIds, z.grund], ['sicher', ['o1078'], '#1078 im Anhangsnamen']);
  assert.equal(ordneZu({ ...b, lieferant: 'B' }, kand(1078)).stufe, 'vorschlag');
  assert.equal(ordneZu(b, kand(1079)).stufe, 'keine', 'andere Nummer, kein Namensraten');
});

test('XML: Bezug nur aus Bestellbezug, Kaeuferreferenz und Anmerkung; nur "#"-Nummern', () => {
  const xml = '<x><ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>Kommission # 1142</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument><ram:BuyerReference>4037816</ram:BuyerReference><ram:Content>Lieferung #2001 folgt</ram:Content><ram:Name>#9999 steht im Namen</ram:Name></x>';
  assert.deepEqual(nummernAusXml(xml).sort(), ['#1142', '#2001']);
  assert.deepEqual(nummernAusXml('<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>nicht angegeben</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>'), []);
});

function archivMit(zeilen, dateien = {}) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-archiv-'));
  const dir = path.join(privat, 'belege-archiv', '2026', '11');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ belege: zeilen }));
  for (const [n, t] of Object.entries(dateien)) fs.writeFileSync(path.join(dir, n), t);
  return privat;
}

test('Archiv: Verbindung nur ueber die Mail-ID; Nummer aus der XML wird Bezug; Gutschrift laut Manifest ist keine Rechnung', () => {
  const xml = '<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>Kommission # 1142</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>';
  const privat = archivMit([
    { mailId: 'm1', datei: 'a.pdf', xmlDatei: 'a.xml', art: 'rechnung' },
    { mailId: 'm2', datei: 'b.pdf', art: 'gutschrift' },
    { mailId: null, datei: 'c.pdf', xmlDatei: 'a.xml' },
    { mailId: 'm3', datei: 'd.pdf', xmlDatei: '../a.xml' },
  ], { 'a.xml': xml });
  const archiv = archivBezuege(privat);
  assert.deepEqual(archiv.get('m1'), { nummern: ['#1142'], art: 'rechnung' });
  assert.equal(archiv.get('m3').nummern.length, 0, 'kein Pfad aus dem Archiv heraus');
  assert.equal(archiv.has('unbekannt'), false);
  const m1 = mitArchiv({ id: 'm1', art: 'rechnung', refs: { betreffNummern: [] } }, archiv);
  assert.deepEqual(m1.refs.archivNummern, ['#1142']);
  assert.equal(mitArchiv({ id: 'm2', art: 'rechnung', refs: {} }, archiv).art, 'beleg');
  assert.equal(mitArchiv({ id: 'x', art: 'rechnung', refs: {} }, archiv).art, 'rechnung');
  const z = ordneZu({ datum: '2026-11-13T08:00:00Z', lieferant: 'A', refs: m1.refs }, kand(1142));
  assert.deepEqual([z.stufe, z.grund], ['sicher', '#1142 in der Rechnungsdatei']);
  assert.equal(archivBezuege(path.join(privat, 'leer')).size, 0, 'ohne Archiv: leer, kein Fehler');
});

test('Neu bewerten: Faktura wird Rechnung, Gutschrift wird Beleg, Entscheidungen und alte Refs bleiben', () => {
  const alt = { id: 'm1', art: 'beleg', artGrund: 'Mail mit Anhang ohne klare Belegart', von: FAKTURA.von, betreff: FAKTURA.betreff, auszug: '', anhaenge: FAKTURA.anhaenge,
    refs: { betreffNummern: [], textNummern: ['#1'], kommission: 'X' }, entscheidung: { art: 'zugeordnet', orderIds: ['o1'], von: 'test' }, erledigt: { am: 'x' } };
  const { beleg, geaendert } = neuBewertet(alt);
  assert.deepEqual([beleg.art, geaendert.art, beleg.refs.anhangNummern, beleg.refs.textNummern, beleg.refs.kommission], ['rechnung', true, ['#1078'], ['#1'], 'X']);
  assert.deepEqual([beleg.entscheidung, beleg.erledigt], [alt.entscheidung, alt.erledigt]);
  const gs = neuBewertet({ ...alt, art: 'rechnung', betreff: 'Kreditnote 5', anhaenge: ['Kreditnote 5.pdf'] });
  assert.equal(gs.beleg.art, 'beleg');
  assert.equal(neuBewertet({ ...alt, art: 'storno' }).geaendert.art, false, 'Storno bleibt Storno');
  assert.equal(neuBewertet(beleg).geaendert.art || neuBewertet(beleg).geaendert.anhangNummern, false, 'zweiter Lauf aendert nichts');
});

test('Nachlauf-Skript: Trockenlauf zaehlt, schreibt nichts; --schreiben-Logik ersetzt nur Geaendertes', () => {
  const mk = () => ({ belege: {
    a: { id: 'a', art: 'beleg', von: FAKTURA.von, betreff: FAKTURA.betreff, auszug: '', anhaenge: FAKTURA.anhaenge, refs: { betreffNummern: [], textNummern: [] }, entscheidung: { art: 'kein_shop' } },
    b: { id: 'b', art: 'ab', von: 'x@lieferant-a.example', betreff: 'AB 1', auszug: '', anhaenge: [], refs: { anhangNummern: [] } },
  } });
  const d = mk();
  const z = bewerteNeu(d, { archiv: new Map([['b', { nummern: ['#5'], art: null }]]) });
  assert.deepEqual(z, { gesamt: 2, artGeaendert: 1, zuRechnung: 1, zuBeleg: 0, anhangNummern: 1, mitBestellbezug: 1, archivBestellbezug: 1 });
  assert.deepEqual(d, mk(), 'Trockenlauf aendert nichts');
  bewerteNeu(d, { aendern: true });
  assert.equal(d.belege.a.art, 'rechnung');
  assert.deepEqual(d.belege.a.entscheidung, { art: 'kein_shop' });
  assert.equal(d.belege.b.art, 'ab');
});

test('Gutschrift mit Bezug auf eine Rechnung ist keine Rechnung; echter Doppelkopf bleibt Rechnung', () => {
  const m = betreff => klassifiziere({ von: 'x@lieferant-a.example', betreff, text: '', anhaenge: ['a.pdf'] }).art;
  assert.equal(m('Gutschrift zur Rechnung 4711'), 'beleg');
  assert.equal(m('Credit note for invoice 12'), 'beleg');
  assert.equal(m('Rechnungskorrektur zu Rechnung 5'), 'beleg');
  assert.equal(m('Stornorechnung 9'), 'beleg');
  assert.equal(m('Rechnung/Gutschrift 88'), 'rechnung');
  for (const kopf of ['Faktura/Kreditnote 7', 'Invoice / Credit note 7', 'Factuur / creditnota 7', 'Rechnung/Kreditnote 7', 'Kreditnote/Faktura 7']) assert.equal(m(kopf), 'rechnung', kopf);
  assert.equal(m('Gutschrift / Rechnung 88'), 'rechnung');
  assert.equal(m('Rechnung R1 mit Gutschrift'), 'rechnung');
  assert.equal(m('Rechnungskorrektur mit Gutschrift 5'), 'beleg');
  assert.equal(m('Stornorechnung mit Gutschrift'), 'beleg');
  assert.equal(m('Gutschrift zur Rechnung 4711 mit Gutschriftbetrag'), 'beleg');
  assert.equal(m('Verkaufsgutschrift GS1'), 'beleg');
  assert.equal(m('Rechnung 4711'), 'rechnung');
  // Zwei Anhaenge: Rechnung und Gutschrift bleibt Rechnung; nennt der Betreff die Gutschrift, nicht.
  const zwei = (betreff, anhaenge) => klassifiziere({ von: 'x@lieferant-a.example', betreff, text: '', anhaenge }).art;
  assert.equal(zwei('Rechnung 4711', ['Rechnung_4711.pdf', 'Gutschrift_4712.pdf']), 'rechnung');
  assert.equal(zwei('Ihre Belege', ['Gutschrift_4712.pdf', 'Rechnung_4711.pdf']), 'rechnung');
  assert.equal(zwei('Gutschrift zur Rechnung 4711', ['Rechnung_4711.pdf']), 'beleg');
  assert.equal(zwei('Ihre Belege', ['Gutschrift_zur_Rechnung_4711.pdf']), 'beleg');
  assert.equal(zwei('Rechnung 4711', ['Gutschrift_4712.pdf']), 'beleg');
});
