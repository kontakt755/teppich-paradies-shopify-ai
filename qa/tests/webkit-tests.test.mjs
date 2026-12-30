// Auswahl und Urteil des Safari-Laufs (scripts/webkit-tests.mjs). Die ganzen Laeufe unten
// benutzen Attrappen mit den Dateinamen echter Browser, es startet kein Browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindetWebkitEin, zusammenfassung } from '../../scripts/browser-zaehlung.mjs';
import { beurteile, leseVerlauf, testOrdner, webkitDateien } from '../../scripts/webkit-tests.mjs';
import { wegwerfOrdner } from '../../scripts/test-temp.mjs';

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('WebKit-Tests werden an der Einbindung erkannt, nicht am CSS oder an Beispieltext', () => {
  for (const ja of [
    "import test from 'node:test';\nimport { chromium, webkit } from 'playwright-core';",
    "import {\n  webkit,\n} from 'playwright-core';",
    "import { webkit, starte } from './_browser.mjs';",
    "const { webkit } = await import('playwright-core');",
    "test('x', async () => {\n  const { webkit } = await import('playwright-core');\n});",
    "import * as pw from 'playwright-core';\nawait pw.webkit.launch();",
    "import pw from 'playwright-core';\nconst b = await pw.webkit.launch();",
    "const pw = await import('playwright-core');\npw.webkit.launch();",
    "const webkit = (await import('playwright-core')).webkit;",
  ]) assert.equal(bindetWebkitEin(ja), true, ja);
  for (const nein of [
    "import { chromium } from 'playwright-core';\nassert.match(css, /-webkit-line-clamp: 2/);",
    "import * as pw from 'playwright-core';\nassert.match(css, /-webkit-line-clamp: 2/);\npw.chromium.launch();",
    "import puppeteer from 'puppeteer';",
    "import { webkitDateien } from '../../scripts/webkit-tests.mjs';",
    "const beide = \"import { webkit } from 'playwright-core';\";",
  ]) assert.equal(bindetWebkitEin(nein), false, nein);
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

test('Urteil: rot nur bei rotem Test in laufendem WebKit, jede Luecke ist offen, nie gruen', () => {
  const zeile = (webkit) => `BROWSER-TESTS: Chromium 1 gelaufen, 0 uebersprungen | WebKit ${webkit}\n`;
  const ROT = '✖ WebKit: Menge (12.5ms)\n✖ failing tests:\n✖ WebKit: Menge (12.5ms)\n';
  const faelle = [
    ['gruen', '', 0, zeile('6 gelaufen, 0 uebersprungen')],
    ['gruen', '', 0, zeile('mindestens 0 gelaufen, 0 uebersprungen (Start ausserhalb eines Tests: a)')],
    ['rot', '1 rot', 1, ROT + zeile('6 gelaufen, 0 uebersprungen')],
    ['rot', '1 rot, 2 uebersprungen', 1, ROT + zeile('4 gelaufen, 2 uebersprungen (x)')],
    ['offen', 'kein Test lief in WebKit, 6 uebersprungen', 0, zeile('0 gelaufen, 6 uebersprungen (kein WebKit vorhanden)')],
    ['offen', '1 uebersprungen ohne Angabe des Browsers', 0, zeile('5 gelaufen, 0 uebersprungen | nicht zuordenbar uebersprungen: 1')],
    ['offen', '1 abgebrochen', 0, zeile('5 gelaufen, 1 abgebrochen, 0 uebersprungen')],
    ['offen', '1 rot, kein Test lief in WebKit, 6 abgebrochen', 1, ROT + zeile('0 gelaufen, 6 abgebrochen, 0 uebersprungen')],
    ['offen', 'unbekannt, wie viele in WebKit liefen', 0, 'BROWSER-TESTS: Zaehlung nicht moeglich (Node 24.1.0) - unbekannt, welche liefen.\n'],
    ['offen', 'unbekannt, wie viele in WebKit liefen', 0, 'BROWSER-TESTS: Zaehlung unvollstaendig (x) - Chromium mindestens 1 gelaufen, 0 uebersprungen | WebKit mindestens 1 gelaufen, 0 uebersprungen\n'],
    ['offen', 'Lauf endet mit Exit null, unbekannt, wie viele in WebKit liefen', null, ''],
  ];
  for (const [urteil, befund, exitCode, ausgabe] of faelle) {
    const e = beurteile({ exitCode, ausgabe });
    assert.deepEqual([e.urteil, e.befund], [urteil, befund], ausgabe);
  }
  assert.deepEqual(beurteile({ exitCode: 1, ausgabe: ROT + zeile('6 gelaufen, 0 uebersprungen') }).rot, ['WebKit: Menge']);
  const abbruch = (rotBisher) => { const e = beurteile({ exitCode: 143, ausgabe: ROT, abgelaufen: true, rotBisher }); return [e.urteil, e.befund, e.rot]; };
  assert.deepEqual(abbruch(['a', 'a']), ['rot', '1 rot, Lauf nicht beendet', ['a']], 'ein roter Test bleibt rot, auch wenn danach die Zeit ablaeuft');
  assert.deepEqual(abbruch([]), ['offen', 'Lauf nicht beendet', []], 'was erst beim Abbrechen scheitert, zaehlt nicht');
});

test('Enden alle WebKit-Browser erst beim Schliessen per Signal oder mit Fehlercode, gilt WebKit als gelaufen', () => {
  // Die Zeile kommt aus der echten Zaehlung: Aendert sich dort das Format, faellt es hier auf.
  const urteil = (exitCode, enden) => beurteile({ exitCode, ausgabe: (exitCode ? '✖ WebKit: Menge (12.5ms)\n' : '')
    + zusammenfassung({ starts: enden.map((e, i) => ({ motor: 'WebKit', datei: 'a.test.mjs', test: `t${i}`, ...e })) }).join('\n') }).urteil;
  const signal = { signal: 'SIGKILL', schliesst: true };
  const code = { code: 1, schliesst: true };
  for (const enden of [[signal, signal], [code], [signal, code], [{ signal: 'SIGKILL' }]]) {
    assert.equal(urteil(1, enden), 'rot', 'ein roter Safari-Test wird nicht grau');
    assert.equal(urteil(0, enden), 'gruen');
  }
  assert.equal(urteil(1, [{ code: 127 }]), 'offen', 'WebKit startet nicht: weiter kein Urteil');
  // Nur Chromium endete so: das sagt nichts ueber WebKit.
  assert.equal(beurteile({ exitCode: 1, ausgabe: `✖ x (1ms)\n${zusammenfassung({ starts: [{ motor: 'Chromium', datei: 'a', test: 't', ...signal }] })[0]}` }).urteil, 'offen');
});

test('Verlauf nennt den Test, der beim Abbruch noch lief, und die schon roten', () => {
  const z = (ende, name, tiefe, rot = false) => JSON.stringify({ ende, rot, name, tiefe });
  assert.deepEqual(leseVerlauf([z(false, 'a', 0), z(true, 'a', 0), z(false, 'b', 0), z(false, 'b1', 1), z(true, 'b1', 1, true), z(false, 'b2', 1), '{"halb'].join('\n')),
    { offen: ['b', 'b2'], rotBisher: ['b1'] });
});

/** Kopie von scripts/ mit einer Testdatei und Browser-Attrappen, danach der echte Aufruf. */
function probe(quelltext, frist = '') {
  const dir = fs.realpathSync(wegwerfOrdner('webkit-lauf-'));
  // Der ganze Ordner statt einer Liste: der Teststarter laedt weitere Dateien daraus (z. B. test-kein-netz.mjs).
  fs.cpSync(path.join(wurzel, 'scripts'), path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test t/*.test.mjs' } }));
  const attrappe = (rel, code) => {
    const datei = path.join(dir, rel);
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    fs.writeFileSync(datei, `#!/bin/sh\nexit ${code}\n`, { mode: 0o755 });
    return JSON.stringify(datei);
  };
  fs.mkdirSync(path.join(dir, 't'));
  fs.writeFileSync(path.join(dir, 't/_browser.mjs'), `
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const starte = (p) => async () => { await once(spawn(p), 'close'); };
export const webkit = starte(${attrappe('webkit-1/pw_run.sh', 0)});
export const chromium = starte(${attrappe('chromium-1/chrome', 0)});
export const defekt = starte(${attrappe('webkit-2/pw_run.sh', 127)});
`);
  fs.writeFileSync(path.join(dir, 't/x.test.mjs'), `import test from 'node:test';\nimport { chromium, webkit, defekt } from './_browser.mjs';\n${quelltext}`);
  const env = { ...process.env, TP_WEBKIT_FRIST_MS: frist, GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '', GITHUB_OUTPUT: path.join(dir, 'output') };
  delete env.NODE_TEST_CONTEXT; // eigenstaendiger Lauf, kein Worker des aeusseren
  const r = spawnSync(process.execPath, ['scripts/webkit-tests.mjs'], { cwd: dir, env, encoding: 'utf8' });
  const urteil = /^urteil<<(\S+)\n(.*)\n\1$/m.exec(fs.readFileSync(env.GITHUB_OUTPUT, 'utf8'))?.[2];
  return { status: r.status, urteil, alles: r.stdout + r.stderr, schluss: r.stdout.trimEnd().split('\n').at(-1) };
}
const LAUF = { skip: process.platform === 'win32' && 'Attrappen sind Shell-Skripte', timeout: 60_000 };

test('ganzer Lauf: roter Safari-Test ist rot (Exit 1), Stoerung und Uebersprungenes sind offen (Exit 3)', LAUF, () => {
  const GUT = "test('w (WebKit)', () => webkit());\n";
  for (const [quelltext, status, urteil, schluss] of [
    [GUT, 0, 'gruen', 'alle gelaufen und gruen'],
    [`${GUT}test('r (WebKit)', async () => { await webkit(); throw new Error('rot'); });`, 1, 'rot', 'ROT - 1 rot'],
    ["test('d (WebKit)', async () => { await defekt(); throw new Error('Browser startet nicht'); });", 3, 'offen', 'KEIN URTEIL - 1 rot, kein Test lief in WebKit, 1 abgebrochen'],
    [`${GUT}test('still', { skip: 'Programm fehlt' }, () => {});`, 3, 'offen', 'KEIN URTEIL - 1 uebersprungen ohne Angabe des Browsers'],
    [`${GUT}test('u', { skip: 'kein WebKit vorhanden' }, () => {});`, 3, 'offen', 'KEIN URTEIL - 1 uebersprungen'],
  ]) {
    const r = probe(quelltext);
    assert.deepEqual([r.status, r.urteil, r.schluss], [status, urteil, `WEBKIT-TESTS: ${schluss}`], r.alles);
  }
});

test('ganzer Lauf: ein haengender Test endet offen und steht mit Namen da, Fertiges bleibt sichtbar', LAUF, () => {
  const r = probe("test('fertig (WebKit)', () => webkit());\ntest('haengt (WebKit)', () => new Promise((ok) => setTimeout(ok, 50_000)));", '3000');
  assert.deepEqual([r.status, r.urteil, r.schluss], [3, 'offen', 'WEBKIT-TESTS: KEIN URTEIL - Lauf nicht beendet'], r.alles);
  assert.match(r.alles, /✔ fertig \(WebKit\)/);
  assert.match(r.alles, /Zeitgrenze 3 s\. Zuletzt lief: .*haengt \(WebKit\)/);
});

test('ganzer Lauf: ein roter Untertest bleibt rot, wenn danach ein anderer haengt', LAUF, () => {
  const r = probe(`test('Kauf (WebKit)', async (t) => {
  await webkit();
  await t.test('Klick', () => { throw new Error('rot'); });
  await t.test('haengt', () => new Promise((ok) => setTimeout(ok, 50_000)));
});`, '3000');
  assert.deepEqual([r.status, r.urteil, r.schluss], [1, 'rot', 'WEBKIT-TESTS: ROT - 1 rot, Lauf nicht beendet'], r.alles);
  assert.match(r.alles, /Zuletzt lief: .*Kauf \(WebKit\) > haengt/);
});

const YML = fs.readFileSync(path.join(wurzel, '.github/workflows/webkit-tests.yml'), 'utf8');

/** Verstoesse gegen: PR-Code nur mit Leserecht, schreibender Job ohne PR-Code, keine Werte direkt in der Shell. */
function verstoesse(yml) {
  const funde = [];
  const code = yml.split('\n').filter((z) => !/^\s*#/.test(z));
  if (code.some((z) => /pull_request_target|workflow_run|secrets\./.test(z))) funde.push('Ausloeser oder Secret');
  if (!/^permissions:\n {2}contents: read\n(?! {2}\S)/m.test(yml)) funde.push('Leserecht');
  const [erster, zweiter = ''] = code.join('\n').split(/^ {2}offen:$/m);
  if (/: write\b|write-all/.test(erster)) funde.push('Schreibrecht im ersten Job');
  if (!zweiter || /uses:|\bnpm\b|\bnode\b|\bgit\b/.test(zweiter)) funde.push('Code im schreibenden Job');
  // Werte aus dem PR duerfen nur ueber env in die Shell, nie als Ausdruck in run.
  if (code.some((z) => z.includes('${{') && !/^\s*(?:group|offen|text|[A-Z_]+): /.test(z))) funde.push('Ausdruck ausserhalb von env');
  return funde;
}

test('Workflow: PR-Code laeuft nur mit Leserecht, der schreibende Job holt keinen PR-Code', () => {
  assert.deepEqual(verstoesse(YML), []);
  const umbau = (a, b) => { assert.ok(YML.includes(a), a); return verstoesse(YML.replace(a, b)); };
  assert.deepEqual(umbau('  pull_request:\n', '  pull_request_target:\n'), ['Ausloeser oder Secret']);
  assert.deepEqual(umbau('GH_TOKEN: ${{ github.token }}', 'GH_TOKEN: ${{ secrets.X }}'), ['Ausloeser oder Secret']);
  assert.deepEqual(umbau('  contents: read', '  contents: write'), ['Leserecht', 'Schreibrecht im ersten Job']);
  assert.deepEqual(umbau('name="WebKit ohne Urteil: $BEFUND"', 'name="${{ needs.webkit.outputs.offen }}"'), ['Ausdruck ausserhalb von env']);
  assert.deepEqual(umbau('          gh api', '          npm ci\n          gh api'), ['Code im schreibenden Job']);
});

/** Testdateien, bei deren Aenderung der Workflow nicht startet. */
const ohneAusloeser = (dateien) => dateien.filter((d) => !YML.includes(`\n      - '${path.posix.dirname(d)}/**'\n`));

test('Workflow startet bei jedem Ordner, in dem ein WebKit-Test liegt', () => {
  assert.deepEqual(ohneAusloeser(webkitDateien(wurzel)), [], 'Ordner in webkit-tests.yml unter paths ergaenzen');
  assert.deepEqual(ohneAusloeser(['qa/tests/a.test.mjs', 'operations/tests/b.test.mjs']), ['operations/tests/b.test.mjs']);
});

test('Workflow: rot wird der Job nur durch das Urteil "rot", jede Stoerung davor laeuft weiter', () => {
  const schritte = YML.split(/^ {2}offen:$/m)[0].split(/^ {4}steps:$/m)[1].split(/^ {6}- /m).slice(1);
  const hart = schritte.filter((s) => !s.includes('continue-on-error: true'));
  assert.equal(hart.length, 1, 'genau ein Schritt darf den Job rot machen');
  assert.match(hart[0], /if: steps\.lauf\.outputs\.urteil == 'rot'\n[\s\S]*exit 1/);
});
