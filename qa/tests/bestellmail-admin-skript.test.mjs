import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Das Konsolen-Script fuer die interne Bestellmail (Admin, "Neue Bestellung")
// muss genau den Block aus interne-bestellmail-block.liquid einsetzen. Veraltet
// es, meldet es trotzdem "Repo-Stand" und ueberschreibt neuere Logik im Admin.
// Neu erzeugen: node operations/scripts/build-bestellmail-console.mjs

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const roh = readFileSync(join(root, 'domains', 'shopify', 'benachrichtigungen', 'interne-bestellmail-block.liquid'), 'utf8');
const skript = readFileSync(join(root, 'operations', 'scripts', 'bestellmail-admin-einsetzen.console.js'), 'utf8');

// Dieselbe Logik wie build-bestellmail-console.mjs.
const marker = '{%- endcomment -%}';
const block = roh.slice(roh.indexOf(marker) + marker.length).replace(/^\s+/, '').trimEnd();
let hash = 5381;
for (const c of block) hash = ((hash * 33) ^ c.codePointAt(0)) >>> 0;

function neuAusSkript() {
  const zeile = skript.split('\n').find(z => z.trimStart().startsWith('const NEU = '));
  assert.ok(zeile, 'const NEU im Script nicht gefunden');
  return JSON.parse(zeile.trimStart().slice('const NEU = '.length).replace(/;\s*$/, ''));
}

test('Admin-Script enthaelt genau den aktuellen Liquid-Block', () => {
  const neu = neuAusSkript();
  if (neu !== block) {
    let i = 0;
    while (i < neu.length && i < block.length && neu[i] === block[i]) i++;
    const umfeld = s => JSON.stringify(s.slice(Math.max(0, i - 60), i + 120));
    assert.fail(`Script veraltet ab Zeichen ${i} (Script ${neu.length}, Liquid ${block.length}, Hash ${hash}).\nScript: ${umfeld(neu)}\nLiquid: ${umfeld(block)}\nNeu erzeugen: node operations/scripts/build-bestellmail-console.mjs`);
  }
});

test('Kopfkommentar nennt Laenge und Hash des aktuellen Blocks', () => {
  const kopf = skript.match(/Blocklaenge (\d+), Hash (\d+)/);
  assert.ok(kopf, 'Kopfkommentar ohne Blocklaenge/Hash');
  assert.equal(Number(kopf[1]), block.length, 'Blocklaenge');
  assert.equal(Number(kopf[2]), hash, 'Hash');
});

test('Festpreis-Rollenteppich und Wunschmass-Pauschale sind im Admin-Script enthalten', () => {
  const neu = neuAusSkript();
  assert.ok(neu.includes("'festpreis-rolle'"));
  assert.ok(neu.includes('tp_fp_rolle'));
  assert.ok(neu.includes("line.product.handle == 'wunschmass-pauschale'"));
});
