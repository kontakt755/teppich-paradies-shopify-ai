// T11#2: lexikon_zuordnung in blocks/tp-produktinfo-tabelle.liquid vergleicht
// exakt mit row_label aus table_config. Jede Bezeichnung muss deshalb genau einer
// Tabellenzeile entsprechen und auf eine Datei unter content/lexikon/ zeigen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';

const block = readFileSync(new URL('../../blocks/tp-produktinfo-tabelle.liquid', import.meta.url), 'utf8');
const capture = (name) => block.match(new RegExp(`{% capture ${name} %}([\\s\\S]*?){% endcapture %}`))[1]
  .trim().split('|').map((z) => z.trim().split('::').map((t) => t.trim()));

const zeilen = capture('table_config').map((t) => t[0]);
const zuordnung = capture('lexikon_zuordnung');

test('jede Lexikon-Bezeichnung entspricht exakt einer Tabellenzeile', () => {
  const ohneZeile = zuordnung.map((t) => t[0]).filter((b) => !zeilen.includes(b));
  assert.deepEqual(ohneZeile, []);
});

test('jeder Lexikon-Handle hat eine Datei unter content/lexikon/', () => {
  for (const [, handle] of zuordnung) {
    assert.ok(existsSync(new URL(`../../content/lexikon/${handle}.json`, import.meta.url)), handle);
  }
});

test('Nutzungsklasse, Fussbodenheizung und Ruecken sind zugeordnet', () => {
  const handles = new Map(zuordnung.map(([b, h]) => [b, h]));
  assert.equal(handles.get('Nutzungsklasse (EN ISO 10874)'), 'nutzungsklasse');
  assert.equal(handles.get('Fußbodenheizung geeignet'), 'fussbodenheizung');
  assert.equal(handles.get('Rücken'), 'ruecken');
});
