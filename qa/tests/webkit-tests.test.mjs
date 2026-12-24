// Auswahl und Urteil des informativen WebKit-Laufs (scripts/webkit-tests.mjs). Startet keinen Browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beurteile, hatWebkitTest, testOrdner, webkitDateien } from '../../scripts/webkit-tests.mjs';
import { wegwerfOrdner } from '../../scripts/test-temp.mjs';

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('WebKit-Tests werden an der Einbindung erkannt, nicht am CSS oder an Beispieltext', () => {
  assert.equal(hatWebkitTest("import test from 'node:test';\nimport { chromium, webkit } from 'playwright-core';"), true);
  assert.equal(hatWebkitTest("import {\n  webkit,\n} from 'playwright-core';"), true);
  assert.equal(hatWebkitTest("import { webkit, starte } from './_browser.mjs';"), true);
  assert.equal(hatWebkitTest("const { webkit } = await import('playwright-core');"), true);
  assert.equal(hatWebkitTest("import { chromium } from 'playwright-core';\nassert.match(css, /-webkit-line-clamp: 2/);"), false);
  assert.equal(hatWebkitTest("import { webkitDateien } from '../../scripts/webkit-tests.mjs';"), false);
  assert.equal(hatWebkitTest("const beide = \"import { webkit } from 'playwright-core';\";"), false);
});

test('Auswahl durchsucht dieselben Ordner wie npm test', () => {
  assert.ok(testOrdner(wurzel).includes('qa/tests') && testOrdner(wurzel).includes('operations/tests'));
  const dir = wegwerfOrdner('webkit-auswahl-');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node x.mjs --test a/tests/*.test.mjs fehlt/*.test.mjs' } }));
  fs.mkdirSync(path.join(dir, 'a/tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a/tests/w.test.mjs'), "import { webkit } from 'playwright-core';");
  fs.writeFileSync(path.join(dir, 'a/tests/o.test.mjs'), "import test from 'node:test';");
  assert.deepEqual(webkitDateien(dir), ['a/tests/w.test.mjs']);
});

test('Urteil: nur ein voller gruener WebKit-Lauf ist ohne Befund', () => {
  const zeile = (webkit) => `BROWSER-TESTS: Chromium 1 gelaufen, 0 uebersprungen | WebKit ${webkit}\n`;
  const urteil = (exitCode, ausgabe) => beurteile({ exitCode, ausgabe }).befund;
  assert.equal(urteil(0, zeile('6 gelaufen, 0 uebersprungen')), '');
  assert.equal(urteil(0, zeile('0 gelaufen, 6 uebersprungen (kein WebKit vorhanden)')), 'kein Test lief in WebKit, 6 uebersprungen');
  assert.equal(urteil(0, zeile('5 gelaufen, 1 abgebrochen, 0 uebersprungen')), '1 abgebrochen');
  assert.equal(urteil(0, 'BROWSER-TESTS: Zaehlung nicht moeglich (Node 24.1.0) - unbekannt, welche liefen.\n'), 'unbekannt, wie viele in WebKit liefen');
  assert.equal(urteil(null, ''), 'Lauf endet mit Exit null, unbekannt, wie viele in WebKit liefen');
  const rot = beurteile({ exitCode: 1, ausgabe: `✖ WebKit: Menge (12.5ms)\n✖ failing tests:\n✖ WebKit: Menge (12.5ms)\n${zeile('6 gelaufen, 0 uebersprungen')}` });
  assert.deepEqual([rot.befund, rot.rot], ['1 rot', ['WebKit: Menge']]);
});

test('Workflow: PR-Code laeuft nur mit Leserecht, der schreibende Job holt keinen PR-Code', () => {
  const yml = fs.readFileSync(path.join(wurzel, '.github/workflows/webkit-tests.yml'), 'utf8');
  assert.match(yml, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(yml, /^\s*[^#\s].*(?:pull_request_target|secrets\.)/m);
  const [ersterJob, zweiterJob] = yml.split('\n  befund:\n    name:');
  assert.doesNotMatch(ersterJob, /: write/);
  assert.doesNotMatch(zweiterJob, /uses:|npm |node /);
});
