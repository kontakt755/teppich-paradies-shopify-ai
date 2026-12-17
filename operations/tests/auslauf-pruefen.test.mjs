import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, neuheitenProdukte, pruefeNeuheitenA, vergleichsliste } from '../scripts/auslauf-pruefen.mjs';

// Nur erfundene Daten, kein Netz: die Schnellsuche von A ist eine Attrappe.
const produkt = (handle, status, ...nummern) => ({ handle, status, varianten: nummern.map(artikelnummer => ({ einkauf: { lieferant: 'A', artikelnummer } })) });
const attrappe = (treffer) => ({
  suche: (stamm) => ({ data: (treffer[stamm] ?? []).map(material_number => ({ material_number, name: `Artikel ${material_number}` })), meta: { last_page: 1 } }),
  schliessen() {},
});

async function imPrivatordner(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auslauf-pruefen-'));
  const alt = process.env.TP_PRIVAT_DIR;
  const log = console.log;
  process.env.TP_PRIVAT_DIR = dir;
  console.log = () => {};
  try {
    fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ erstellt: '2026-11-01', produkte: [] }));
    await fn(dir);
  } finally {
    console.log = log;
    if (alt === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = alt;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Teillauf ohne Neuheitensuche (--nur I, --ohne-neuheiten) laesst die Vergleichsliste stehen', async () => {
  await imPrivatordner(async (dir) => {
    const datei = path.join(dir, 'auslauf', 'status.json');
    const neuheiten = { lieferant: 'A', geprueft: 2, fehler: 0, ausfall: null, kandidaten: [{ stamm: 'ABC', nr: 'ABC_7', name: 'x' }], neu: [], grundbestand: false };
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    fs.writeFileSync(datei, JSON.stringify({ neuheiten }));
    await main(['--nur', 'I']);
    assert.deepEqual(JSON.parse(fs.readFileSync(datei, 'utf8')).neuheiten, neuheiten);
    // A ohne Zugangsdatei: kein Netz, Befund "fehler"; die Neuheitensuche ist abgeschaltet
    await main(['--nur', 'A', '--ohne-neuheiten']);
    assert.deepEqual(JSON.parse(fs.readFileSync(datei, 'utf8')).neuheiten, neuheiten);
  });
});

test('vergleichsliste: Teillauf ergaenzt nur die geprueften Staemme, ohne Vorlauf nichts speichern', () => {
  const vorlauf = [{ stamm: 'ABC', nr: 'ABC_1' }, { stamm: 'XYZ', nr: 'XYZ_1' }];
  const neu = [{ stamm: 'ABC', nr: 'ABC_2' }];
  assert.deepEqual(vergleichsliste(neu, vorlauf, ['ABC'], true), neu);
  assert.deepEqual(vergleichsliste(neu, vorlauf, ['ABC'], false), [{ stamm: 'XYZ', nr: 'XYZ_1' }, { stamm: 'ABC', nr: 'ABC_2' }]);
  assert.equal(vergleichsliste(neu, null, ['ABC'], false), null);
});

test('pruefeNeuheitenA mit --hoechstens: Kandidaten der ungeprueften Staemme bleiben aus dem Vorlauf', async () => {
  const produkte = [produkt('p1', 'ACTIVE', 'ABC_1'), produkt('p2', 'ACTIVE', 'XYZ_1')];
  const vorlauf = [{ stamm: 'ABC', nr: 'ABC_5', name: 'a' }, { stamm: 'XYZ', nr: 'XYZ_5', name: 'x' }];
  const s = attrappe({ ABC: ['ABC_1', 'ABC_5', 'ABC_6'], XYZ: ['XYZ_1', 'XYZ_5'] });
  const n = await pruefeNeuheitenA(produkte, null, vorlauf, 1, s);
  assert.equal(n.geprueft, 1);
  assert.deepEqual(n.kandidaten.map(k => k.nr).sort(), ['ABC_5', 'ABC_6', 'XYZ_5']);
  assert.deepEqual(n.neu.map(k => k.nr), ['ABC_6']);
  // Ohne Vorlauf speichert ein Teillauf keine Vergleichsliste
  assert.equal((await pruefeNeuheitenA(produkte, null, null, 1, s)).kandidaten, null);
});

test('Neuheiten: archivierte Nummern aus lex.archiviert sind bekannt und kommen nie als neu zurueck', async () => {
  const lex = { produkte: [produkt('aktiv', 'ACTIVE', 'ABC_1')], archiviert: [produkt('weg', 'ARCHIVED', 'ABC_2')] };
  assert.equal(neuheitenProdukte(lex).length, 2);
  assert.equal(neuheitenProdukte({ produkte: [] }).length, 0);
  const n = await pruefeNeuheitenA(neuheitenProdukte(lex), null, [], Infinity, attrappe({ ABC: ['ABC_1', 'ABC_2', 'ABC_3'] }));
  assert.deepEqual(n.kandidaten.map(k => k.nr), ['ABC_3']);
  assert.deepEqual(n.neu.map(k => k.nr), ['ABC_3']);
});

test('pruefeNeuheitenA: einzelne gescheiterte Suche unter der Ausfallgrenze behaelt ihre Kandidaten', async () => {
  const namen = Array.from({ length: 20 }, (_, i) => `ST${String.fromCharCode(65 + i)}`);
  const produkte = namen.map(n => produkt(n, 'ACTIVE', `${n}_1`));
  const vorlauf = [{ stamm: 'STB', nr: 'STB_5', name: 'b' }];
  const s = attrappe({ STB: ['STB_1', 'STB_5'] });
  const kaputt = { ...s, suche: (stamm, seite) => { if (stamm === 'STB') throw new Error('Zeitueberschreitung'); return s.suche(stamm, seite); } };
  const n = await pruefeNeuheitenA(produkte, null, vorlauf, Infinity, kaputt);
  assert.equal(n.ausfall, null);
  assert.equal(n.fehler, 1);
  assert.deepEqual(n.kandidaten.map(k => k.nr), ['STB_5']);
  assert.deepEqual((await pruefeNeuheitenA(produkte, null, n.kandidaten, Infinity, s)).neu, []);
});

test('Neuheiten: Ausfall beim Erstlauf legt keine leere Vergleichsliste an, der naechste Lauf meldet nichts als neu', async () => {
  const produkte = [produkt('p1', 'ACTIVE', 'ABC_1')];
  const gut = attrappe({ ABC: ['ABC_1', 'ABC_5'] });
  const kaputt = { ...gut, suche() { throw new Error('Zeitueberschreitung'); } };
  for (const sitzung of [kaputt, { fehler: 'kein Zugang' }]) {
    const erst = await pruefeNeuheitenA(produkte, null, null, Infinity, sitzung);
    assert.ok(erst.ausfall);
    assert.equal(erst.kandidaten, null);
    const danach = await pruefeNeuheitenA(produkte, null, erst.kandidaten, Infinity, gut);
    assert.deepEqual([danach.neu.length, danach.kandidaten.map(k => k.nr)], [0, ['ABC_5']]);
  }
});

test('Neuheiten: Ausfall beim Erstlauf steht mit Grund in der Ablage', async () => {
  await imPrivatordner(async (dir) => {
    await main(['--nur', 'A']); // ohne Zugangsdatei
    const { neuheiten } = JSON.parse(fs.readFileSync(path.join(dir, 'auslauf', 'status.json'), 'utf8'));
    assert.ok(neuheiten.ausfall);
    assert.equal(neuheiten.kandidaten, null);
  });
});
