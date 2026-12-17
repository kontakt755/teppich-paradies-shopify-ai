import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { seitenLesen, vergleichen, alsCsv } from '../lib/lexware-umsaetze.mjs';
import { lexwareLauf } from '../scripts/bank-lexware.mjs';
import { csvLesen } from '../lib/belege-bank.mjs';
import { exporteZusammenfuehren } from '../scripts/zahlung-sammeldatei.mjs';
import { neuesterExport } from '../scripts/belege-eingang.mjs';

const zeile = (name, datum, zweck, betrag, stand = 'Manuell zuordnen') => [name, datum, ...(zweck ? [zweck] : []), betrag, stand].join('\n\n');
const seite = (zeilen, von, gesamt = 900) => `Finanzen\nSuche\nKonto\nUmsatz\nBetrag\nZuordnung\n\n${zeilen.join('\n\n')}\n\nZeilen pro Seite:\n\n50\n\n${von}–${von + zeilen.length - 1} von ${gesamt}\n\n1\n2`;

const S1 = [
  zeile('Muster GmbH', '16.12.2026', 'RE 1001; Kd "7"', '-1.464,74 €'),
  zeile('Tankstelle Berlin DE', '14.12.2026', '', '-85,04 €'),
  zeile('Kunde A', '11.12.2026', 'RE3000', '200,00 €', '1 Zuordnung'),
];
const S2 = [
  zeile('Lieferant B', '10.12.2026', 'RG 5', '-50,00 €'),
  zeile('Lieferant B', '10.12.2026', 'RG 6', '-50,00 €'),
  zeile('Hinweis', '09.12.2026', '', '0,00 €', 'Ausblenden'),
  zeile('Kunde C', '09.12.2026', 'RE2999', '10,00 €'),
];

test('seitenLesen: Buchungen mit und ohne Zweck, Nullzeilen fallen weg', () => {
  const b = seitenLesen([seite(S1, 1), seite(S2, 4)]);
  assert.equal(b.length, 6);
  assert.deepEqual(b[0], { datum: '2026-12-16', betrag: -1464.74, name: 'Muster GmbH', zweck: 'RE 1001; Kd "7"' });
  assert.equal(b[1].zweck, '');
});

test('seitenLesen: mehrere Seiten in einem Text, Reihenfolge egal, gleiche Seite doppelt zaehlt einmal', () => {
  assert.equal(seitenLesen([`${seite(S2, 4)}\n${seite(S1, 1)}`, seite(S1, 1)]).length, 6);
});

test('seitenLesen: fehlende Seite, verschobene Liste und fremde Zeilen brechen ab', () => {
  assert.throws(() => seitenLesen([seite(S2, 4)]), /Seite fehlt/);
  assert.throws(() => seitenLesen([seite(S1, 1), seite(S2, 5)]), /Seite fehlt/);
  assert.throws(() => seitenLesen([seite(S1, 1), seite(S2, 4, 901)]), /geändert/);
  assert.throws(() => seitenLesen([seite(S1, 1).replace('1–3', '1–4')]), /erwartet/);
  assert.throws(() => seitenLesen([seite(S1, 1).replace('14.12.2026', 'gestern')]), /nicht lesbar|erwartet/);
  assert.throws(() => seitenLesen(['Willkommen bei Lexware']), /keine Umsatzliste/);
});

const bank = [
  { datum: '2026-12-11', betrag: 200, name: 'KUNDE A', iban: 'DE1', zweck: 'RE3000 End-to-End' },
  { datum: '2026-12-10', betrag: -50, name: 'LIEFERANT B GMBH', iban: 'DE2', zweck: 'RG 5 Mandat' },
  { datum: '2026-12-10', betrag: -50, name: 'LIEFERANT B GMBH', iban: 'DE2', zweck: 'RG 6 Mandat' },
  { datum: '2026-12-09', betrag: 10, name: '', iban: '', zweck: 'RE2999 End-to-End' },
  { datum: '2026-12-09', betrag: 99, name: 'vor der ersten Lexware-Zeile', iban: '', zweck: 'x' },
];

test('vergleichen: angeschnittener erster Tag und letzter Banktag sind kein Widerspruch', () => {
  const v = vergleichen(seitenLesen([seite(S1, 1), seite(S2, 4)]), bank);
  assert.deepEqual({ gleich: v.gleich, neu: v.neu, f: v.fehltInLexware.length, b: v.fehltInBank.length }, { gleich: 4, neu: 2, f: 0, b: 0 });
});

test('vergleichen: was nur eine Seite kennt, wird gemeldet', () => {
  const lex = seitenLesen([seite(S1, 1), seite(S2, 4)]);
  assert.equal(vergleichen(lex, [...bank, { datum: '2026-12-10', betrag: -7, name: 'x', zweck: '' }]).fehltInLexware.length, 1);
  assert.equal(vergleichen(lex, bank.filter((_, i) => i !== 2)).fehltInBank.length, 1);
});

test('Zusammenfuehren: Lexware ergaenzt nur, was im Bank-Export fehlt, egal in welcher Reihenfolge', () => {
  const lex = csvLesen(alsCsv(seitenLesen([seite(S1, 1), seite(S2, 4)])));
  assert.equal(lex.unlesbareBuchungen, 0);
  assert.equal(lex.buchungen[0].zweck, 'RE 1001; Kd "7"');
  for (const dateien of [[bank, lex.buchungen], [lex.buchungen, bank], [lex.buchungen, bank, lex.buchungen]]) {
    const r = exporteZusammenfuehren(dateien);
    assert.equal(r.buchungen.length, 7);
    assert.equal(r.buchungen.filter(b => b.betrag === -50).length, 2);
    assert.ok(r.buchungen.filter(b => b.betrag === -50).every(b => b.iban === 'DE2'), 'Bankzeile gewinnt');
    assert.equal(r.luecke, null);
  }
});

const b = (name, zweck, quelle) => ({ datum: '2026-12-11', betrag: -50, name, iban: '', zweck, ...(quelle ? { quelle } : {}) });
const beide = (bankListe, lexListe) => [[bankListe, lexListe], [lexListe, bankListe]].map(d => exporteZusammenfuehren(d));

test('gleich hohe Zahlungen: die zweite geht in keiner Reihenfolge verloren (Codex P1 zu #3206)', () => {
  const A = b('A', 'RE 1001');
  for (const lex of [[b('A', 'RE 1001', 'Lexware'), b('B', 'RE 2002', 'Lexware')], [b('B', 'RE 2002', 'Lexware'), b('A', 'RE 1001', 'Lexware')]]) {
    for (const r of beide([A], lex)) {
      assert.deepEqual(r.buchungen.map(x => x.name).sort(), ['A', 'B']);
      assert.equal(r.luecke, null);
    }
  }
});

test('gleich hohe Zahlungen ohne eindeutigen Zweck sperren und behalten alles', () => {
  const faelle = [
    [[b('A', 'ganz anderer Text')], [b('A', 'RE 1001', 'Lexware'), b('B', 'RE 2002', 'Lexware')]],
    [[b('', 'RE 1001 2026')], [b('A', 'RE 1001', 'Lexware'), b('B', 'RE 10012', 'Lexware')]],
    [[b('', 'RE 1001')], [b('B', 'RE 1001', 'Lexware'), b('A', 'RE 1001', 'Lexware')]],
    // Gleiche Anzahl, aber ein anderer Umsatz (Codex P1, Runde 2).
    [[b('A', 'RE 1001')], [b('B', 'RE 2002', 'Lexware')]],
    [[b('A', 'RE 1001')], [b('A', 'RE 2002', 'Lexware')]],
    // Nummer nur als Anfang oder Ende einer laengeren (Codex P1, Runde 3), auch umgebrochen.
    [[b('A', 'RE 10012')], [b('A', 'RE 1001', 'Lexware')]],
    [[b('A', 'RE 1001 2')], [b('A', 'RE 1001', 'Lexware')]],
    [[b('A', 'RG 21001')], [b('A', '1001', 'Lexware')]],
  ];
  for (const [bankListe, lex] of faelle) {
    for (const r of beide(bankListe, lex)) {
      assert.match(r.luecke, /nicht eindeutig/);
      assert.equal(r.buchungen.length, bankListe.length + lex.length);
    }
  }
});

test('gleicher Zweck, anderer Empfaenger: beide bleiben, ohne Sperre (Codex P1, Runde 2)', () => {
  for (const lex of [[b('B', 'RE 1001', 'Lexware'), b('A', 'RE 1001', 'Lexware')], [b('A', 'RE 1001', 'Lexware'), b('B', 'RE 1001', 'Lexware')]]) {
    for (const r of beide([b('A', 'RE 1001')], lex)) {
      assert.deepEqual(r.buchungen.map(x => x.name).sort(), ['A', 'B']);
      assert.equal(r.luecke, null);
    }
  }
});

test('zwei voellig gleiche Zeilen in Lexware, eine bei der Bank: eine kommt dazu', () => {
  for (const r of beide([b('PayPal', 'PP Mandat')], [b('PayPal', 'PP', 'Lexware'), b('PayPal', 'PP', 'Lexware')])) {
    assert.equal(r.buchungen.length, 2);
    assert.equal(r.luecke, null);
  }
});

function ordner() {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'lexware-'));
  const ziel = path.join(privat, 'laden-entlastung-2026-11', 'bank-export');
  fs.mkdirSync(ziel, { recursive: true });
  const csv = ['Buchungstag;Betrag;Empfänger;Verwendungszweck', ...bank.map(b => `${b.datum.split('-').reverse().join('.')};${String(b.betrag).replace('.', ',')};${b.name};${b.zweck}`)].join('\n');
  fs.writeFileSync(path.join(ziel, 'umsaetze.csv'), csv);
  return { privat, ziel };
}

test('Lauf: Probe schreibt nichts, --schreiben legt eine Datei ab, belege:eingang nimmt weiter den Bank-Export', () => {
  const { privat, ziel } = ordner();
  const texte = [seite(S1, 1), seite(S2, 4)];
  assert.equal(lexwareLauf({ privat, texte }).datei, null);
  assert.deepEqual(fs.readdirSync(ziel), ['umsaetze.csv']);
  const r = lexwareLauf({ privat, texte, schreiben: true });
  assert.equal(r.datei, 'lexware_2026-12-09_2026-12-16.csv');
  assert.equal(path.basename(neuesterExport(ziel)), 'umsaetze.csv');
});

test('Lauf: Widerspruch oder fehlende Ueberlappung sperren das Schreiben', () => {
  const a = ordner();
  fs.appendFileSync(path.join(a.ziel, 'umsaetze.csv'), '\n10.12.2026;-7,00;x;y');
  const r = lexwareLauf({ privat: a.privat, texte: [seite(S1, 1), seite(S2, 4)], schreiben: true });
  assert.equal(r.datei, null);
  assert.match(r.gesperrt, /passt nicht/);
  const b = ordner();
  const nur = lexwareLauf({ privat: b.privat, texte: [seite(S1.slice(0, 2), 1)], schreiben: true });
  assert.match(nur.gesperrt, /Überlappung/);
});
