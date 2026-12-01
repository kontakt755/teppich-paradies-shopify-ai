import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entfalleneErmitteln, mitEntfallenen, mitVerlauf, entfallenPfad } from '../lib/lexikon-verlauf.mjs';
import { lexikonTreffer, suchbegriffe, positionSuchtext } from '../../docs/ai-dashboard/lib/lexikon-suche.mjs';

const farbe = (id, sku, titel) => ({ id, sku, titel, farbe: titel, einkauf: { farbnummer: sku.slice(-3) } });
const produkt = (handle, varianten) => ({ handle, titel: `Testboden ${handle}`, adminUrl: `https://admin.example/${handle}`, status: 'ACTIVE', varianten });
const modell = (produkte, erstellt = '2026-11-01T00:00:00Z') => ({ erstellt, produkte });
const alt = modell([produkt('velin', [farbe('1', 'AB-097', 'Graphit'), farbe('2', 'AB-100', 'Sand')]), produkt('weg', [farbe('3', 'CD-200', 'Moos')])]);
const neu = modell([produkt('velin', [farbe('2', 'AB-100', 'Sand')]), produkt('anderes', [farbe('9', 'EF-001', 'Blau')])], '2026-11-02T00:00:00Z');

test('geloeschte Farbe und geloeschtes Produkt bleiben mit Datum erhalten', () => {
  const e = entfalleneErmitteln({ neu, aeltere: [alt] });
  assert.deepEqual(e.map(p => [p.handle, p.ganzWeg, p.varianten.map(v => v.id)]), [['velin', false, ['1']], ['weg', true, ['3']]]);
  assert.equal(e[0].varianten[0].zuletztGesehen, alt.erstellt);
});

test('gemerktes bleibt auch ohne alten Stand und verschwindet, wenn die Farbe zurueckkommt', () => {
  const bisher = entfalleneErmitteln({ neu, aeltere: [alt] });
  assert.equal(entfalleneErmitteln({ neu, bisher }).length, 2);
  assert.deepEqual(entfalleneErmitteln({ neu: alt, bisher }), []);
});

test('neu angelegte Variante mit gleicher SKU gilt nicht als entfallen', () => {
  const um = modell([produkt('velin', [farbe('11', 'AB-097', 'Graphit neu'), farbe('2', 'AB-100', 'Sand')]), produkt('weg', [farbe('3', 'CD-200', 'Moos')])]);
  assert.deepEqual(entfalleneErmitteln({ neu: um, aeltere: [alt] }), []);
});

test('unvollstaendiger Export und Testprodukte fuellen die Liste nicht', () => {
  assert.deepEqual(entfalleneErmitteln({ neu: modell([]), aeltere: [alt] }), []);
  const mitTest = modell([...alt.produkte, produkt('test-x', [farbe('7', 'T-001', 'Rot')])]);
  assert.deepEqual(entfalleneErmitteln({ neu: alt, aeltere: [mitTest] }), []);
});

test('Suche findet Ausgelaufenes, die aktuellen Varianten bleiben unveraendert', () => {
  const alle = mitEntfallenen(neu.produkte, entfalleneErmitteln({ neu, aeltere: [alt] }));
  assert.equal(alle[0].varianten.length, 1);
  assert.equal(lexikonTreffer(alle[0], suchbegriffe('graphit 97')).passt, true);
  const geloescht = alle.find(p => p.handle === 'weg');
  assert.equal(geloescht.status, 'ARCHIVED');
  assert.deepEqual(geloescht.varianten, []);
  assert.equal(lexikonTreffer(geloescht, suchbegriffe('moos')).passt, true);
  assert.match(positionSuchtext(alle)({ sku: 'CD-200' }), /moos/);
});

test('mitVerlauf schreibt entfallen.json und ueberschreibt keine kaputte Datei', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-verlauf-'));
  const ziel = path.join(dir, 'produkte.json');
  fs.writeFileSync(ziel, JSON.stringify(alt));
  assert.equal(mitVerlauf(neu, ziel).entfallen.length, 2);
  fs.writeFileSync(ziel, JSON.stringify(neu));
  assert.equal(mitVerlauf(neu, ziel).entfallen.length, 2);
  fs.writeFileSync(entfallenPfad(ziel), '{kaputt');
  assert.throws(() => mitVerlauf(neu, ziel), /nicht lesbar/);
  assert.equal(fs.readFileSync(entfallenPfad(ziel), 'utf8'), '{kaputt');
  fs.rmSync(dir, { recursive: true, force: true });
});
