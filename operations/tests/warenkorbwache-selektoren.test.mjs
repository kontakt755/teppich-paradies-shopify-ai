/**
 * Die Wache bedient die Kaufwege ueber Selektoren. Dieser Test prueft, dass jede Angabe, auf die sie sich
 * stuetzt, im Quelltext des echten Blocks (und seines Skripts) steht. Aendert jemand einen Block,
 * schlaegt dieser Test an - nicht erst der taegliche Lauf mit einem Fehlalarm.
 * Bei Teppich nach Mass und Meterware laufen ausserdem die echten Skripte gegen aufgezeichnetes Markup
 * (warenkorbwache-browser.test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SELEKTOREN } from '../lib/warenkorbwache-browser.mjs';
import { REPO } from './hilfen/falscher-shop.mjs';

for (const [weg, def] of Object.entries(SELEKTOREN)) {
  test(`Selektoren der Wache fuer ${weg} stehen im echten Block`, () => {
    const text = def.quellen.map(q => fs.readFileSync(path.join(REPO, q), 'utf8')).join('\n');
    const gesucht = [...(def.attribute || []), ...(def.texte || [])];
    assert.ok(gesucht.length > 0);
    for (const g of gesucht) assert.ok(text.includes(g), `${weg}: „${g}“ steht nicht mehr in ${def.quellen.join(' / ')}`);
  });
}
