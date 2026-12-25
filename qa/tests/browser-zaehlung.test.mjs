// Zaehlung der Browser-Tests (scripts/browser-zaehlung.mjs). Der Lauf unten benutzt
// Attrappen mit den Dateinamen echter Browser, es startet kein Browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zaehlReporter, { KEIN_BROWSER_TEST, motorAusProgramm, motorAusSkip, stiller, veralteteEintraege, zusammenfassung } from '../../scripts/browser-zaehlung.mjs';
import { mitBrowserZaehlung, wegwerfOrdner } from '../../scripts/test-temp.mjs';

const STARTER = fileURLToPath(new URL('../../scripts/test-temp.mjs', import.meta.url));

test('Programm -> Browser: Playwright, Puppeteer und System-Chrome auf Mac, Linux, Windows', () => {
  for (const p of [
    '/c/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    '/c/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/google-chrome', '/usr/bin/chromium-browser', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ]) assert.equal(motorAusProgramm(p), 'Chromium', p);
  assert.equal(motorAusProgramm('/c/ms-playwright/webkit-2370/pw_run.sh'), 'WebKit');
  assert.equal(motorAusProgramm('/c/ms-playwright/webkit_mac14_arm64_special-2251/pw_run.sh'), 'WebKit');
  assert.equal(motorAusProgramm('C:\\ms-playwright\\webkit-2370\\Playwright.exe'), 'WebKit');
  for (const p of ['/c/ms-playwright/ffmpeg-1011/ffmpeg-mac', '/usr/bin/git', process.execPath, undefined]) assert.equal(motorAusProgramm(p), null, p);
});

test('uebersprungen: Browser aus Grund, Name oder Einbindung; sonst nicht zuordenbar', () => {
  const beide = "import { chromium, webkit } from 'playwright-core';\n";
  assert.equal(motorAusSkip({ grund: 'kein WebKit vorhanden' }), 'WebKit');
  assert.equal(motorAusSkip({ grund: 'kein Chromium vorhanden', quelltext: beide }), 'Chromium');
  assert.equal(motorAusSkip({ grund: 'kein Browser gefunden', quelltext: "import { chromium } from 'playwright-core';" }), 'Chromium');
  assert.equal(motorAusSkip({ name: 'Kaufleiste (WebKit)' }), 'WebKit', 'Browser aus einem Helfer: der Name reicht');
  assert.equal(motorAusSkip({ name: 'Kaufleiste in Safari', grund: 'Pfad fehlt' }), 'WebKit');
  assert.equal(motorAusSkip({ name: 'x', quelltext: "import fs from 'node:fs';\nimport {\n  webkit,\n} from 'playwright-core';" }), 'WebKit', 'mehrzeiliger Import');
  assert.equal(motorAusSkip({ name: 'x', quelltext: "const { webkit } = await import('playwright-core');" }), 'WebKit');
  assert.equal(motorAusSkip({ name: 'x', quelltext: "import puppeteer from 'puppeteer';" }), 'Chromium');
  assert.equal(motorAusSkip({ name: 'x', quelltext: "import * as pw from 'playwright-core';" }), null);
  assert.equal(motorAusSkip({ name: 'ohne Hinweis', quelltext: beide }), null);
  assert.equal(motorAusSkip({ name: 'Rechte', grund: 'als root greift chmod nicht' }), null);
});

test('Zusammenfassung: mehrere Starts eines Tests zaehlen einmal, fehlender Grund steht da', () => {
  const start = { motor: 'Chromium', datei: 'a.test.mjs', test: 'eins' };
  assert.deepEqual(zusammenfassung({ starts: [start, start, { ...start, test: 'zwei' }, { ...start, test: '' }], skips: [{ motor: 'WebKit', datei: 'a.test.mjs', grund: '' }, { motor: null, datei: 'b.test.mjs', grund: '' }] }), [
    'BROWSER-TESTS: Chromium mindestens 2 gelaufen, 0 uebersprungen (Start ausserhalb eines Tests: a.test.mjs) | WebKit 0 gelaufen, 1 uebersprungen (ohne Grundangabe) | nicht zuordenbar uebersprungen: 1',
    'BROWSER-TESTS: NICHT GEPRUEFT in WebKit: a.test.mjs (1)',
    'BROWSER-TESTS: nicht zuordenbar uebersprungen: b.test.mjs (1)',
  ]);
  assert.match(zusammenfassung({})[0], /WebKit 0 gelaufen, 0 uebersprungen \(keiner erkannt\)$/);
  assert.match(zusammenfassung({ stoerungen: ['x'] })[0], /Zaehlung unvollstaendig \(x\) - Chromium unbekannt viele gelaufen/, 'mit Luecke nie "0 gelaufen"');
});

test('nur --test-Laeufe ohne eigenen Reporter bekommen die Zaehlung', () => {
  assert.deepEqual(mitBrowserZaehlung(['-e', '1']), ['-e', '1']);
  assert.deepEqual(mitBrowserZaehlung(['--test', '--test-reporter=tap', 'a']), ['--test', '--test-reporter=tap', 'a']);
  assert.deepEqual(mitBrowserZaehlung(['--test', 'a']).slice(-2), ['--test', 'a']);
});

const OHNE_WINDOWS = { skip: process.platform === 'win32' && 'Attrappen sind Shell-Skripte', timeout: 30_000 };

/** Legt Testdatei und Browser-Attrappen in einen Wegwerf-Ordner und startet den echten Starter. */
function probe(quelltext, { starter = STARTER, env: extra = {} } = {}) {
  const dir = fs.realpathSync(wegwerfOrdner('browser-zaehlung-'));
  const attrappe = (rel, code, davor = '') => {
    const datei = path.join(dir, rel);
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    fs.writeFileSync(datei, `#!/bin/sh\n${davor}\nexit ${code}\n`, { mode: 0o755 });
    return JSON.stringify(datei);
  };
  fs.writeFileSync(path.join(dir, 'x.test.mjs'), `
import test, { before, describe } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
const CHROME = ${attrappe('chromium-1/chrome', 0)};
const WEBKIT = ${attrappe('webkit-1/pw_run.sh', 0)};
const KAPUTT = ${attrappe('webkit-2/pw_run.sh', 127)};
// Verhalten echter Browser am Ende: SIGKILL, Exit 2 mit der Meldung von Chromium, Befehle ueber Leitung 3, Antworten ueber 4 (Playwright).
const SIGNAL = ${attrappe('chromium-2/chrome', 0, 'kill -KILL $$')};
const TEARDOWN = ${attrappe('chromium-3/chrome', 2, 'echo "Teardown watchdog expired; recording dump and terminating." >&2')};
const LEITUNG_SIGNAL = ${attrappe('chromium-4/chrome', 0, 'echo {} >&4; read x <&3; kill -KILL $$')};
const STUMM = ${attrappe('chromium-7/chrome', 0, 'read x <&3; kill -KILL $$')};
const LEITUNG_FEHLER = ${attrappe('chromium-5/chrome', 1, 'echo {} >&4; read x <&3')};
// Ein Hilfsprozess haelt die Leitung nach dem Ende noch offen, wie bei echtem Chromium.
const LEITUNG_OFFEN = ${attrappe('chromium-6/chrome', 1, 'echo {} >&4; read x <&3; sleep 2 &')};
const ueberLeitung = async (p, befehl) => {
  const kind = spawn(p, { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  kind.stdio[3].on('error', () => {});
  await once(kind, 'spawn');
  await (p === STUMM ? new Promise(setImmediate) : once(kind.stdio[4], 'data'));
  kind.stdio[3].write(JSON.stringify({ method: befehl, id: 1 }) + '\\n');
  await once(kind, 'exit');
  return kind;
};
const starte = async (p) => { await new Promise(setImmediate); await once(spawn(p), 'close'); };
${quelltext}`);
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT; // eigenstaendiger Lauf, kein Worker des aeusseren
  // Verschluckt die Zaehlung ein Ereignis, wartet der Lauf ewig; dann lieber rot. Normal unter 1 s.
  const r = spawnSync(process.execPath, [starter, '--test', 'x.test.mjs'], { cwd: dir, env, encoding: 'utf8', timeout: 60_000 });
  return { ...r, alles: r.stdout + r.stderr, zeilen: r.stdout.split('\n').filter((z) => z.startsWith('BROWSER-TESTS:')) };
}

test('ganzer Lauf: echte Starts und Uebersprungene stehen am Ende, rote Tests bleiben rot', OHNE_WINDOWS, () => {
  const quelltext = `
test('c1', () => starte(CHROME));
test('c2', async () => { await starte(CHROME); await starte(CHROME); });
test('w1', () => starte(WEBKIT));
test('w2', { skip: 'kein WebKit vorhanden' }, () => {});
test('Kaufleiste (WebKit)', { skip: true }, () => {});
test('ohne Browser', () => {});
test('fremd uebersprungen', { skip: 'nur nachts' }, () => {});
if (process.env.ROT) test('rot', () => { throw new Error('rot'); });
`;
  const r = probe(quelltext);
  assert.equal(r.status, 0, r.alles);
  assert.deepEqual(r.zeilen, [
    'BROWSER-TESTS: Chromium 2 gelaufen, 0 uebersprungen | WebKit 1 gelaufen, 2 uebersprungen (kein WebKit vorhanden; ohne Grundangabe) | nicht zuordenbar uebersprungen: 1',
    'BROWSER-TESTS: NICHT GEPRUEFT in WebKit: x.test.mjs (2)',
    'BROWSER-TESTS: nicht zuordenbar uebersprungen: x.test.mjs (1)',
  ]);
  assert.match(r.stdout, /✔ c1/, 'die gewohnte Testausgabe bleibt');
  assert.equal(probe(quelltext, { env: { ROT: '1' } }).status, 1);
});

test('Start in before() steht als Start ausserhalb eines Tests da', OHNE_WINDOWS, () => {
  for (const quelltext of [
    "before(() => starte(CHROME)); test('a', () => {}); test('b', () => {});",
    "describe('G', () => { before(() => starte(CHROME)); test('a', () => {}); test('b', () => {}); });",
  ]) {
    const r = probe(quelltext);
    assert.equal(r.status, 0, r.alles);
    assert.match(r.zeilen[0], /Chromium mindestens 0 gelaufen, 0 uebersprungen \(Start ausserhalb eines Tests: x\.test\.mjs\)/);
  }
});

test('ein mit Fehlercode beendeter Browser steht als abgebrochen da, nicht als gelaufen', OHNE_WINDOWS, () => {
  const r = probe("test('w', async (t) => { await starte(KAPUTT); t.skip('WebKit startet nicht'); });");
  assert.equal(r.status, 0, r.alles);
  assert.match(r.zeilen[0], /WebKit 0 gelaufen, 1 abgebrochen, 1 uebersprungen \(WebKit startet nicht\)$/);
  const beide = probe("test('a', () => starte(KAPUTT)); test('b', async () => { await starte(KAPUTT); await starte(WEBKIT); });");
  assert.match(beide.zeilen[0], /WebKit 1 gelaufen, 1 abgebrochen, 0 uebersprungen$/, 'nicht verschwunden, und ein sauberer zweiter Start zaehlt');
});

test('Zusammenfassung: gelaufen, per Signal beendet und nach dem Schliessen abgebrochen stehen getrennt da', () => {
  const start = (test, ende = {}) => ({ motor: 'Chromium', datei: 'a.test.mjs', test, ...ende });
  const zeile = (...starts) => zusammenfassung({ starts })[0].split(' | ')[0].replace('BROWSER-TESTS: ', '');
  const signalZu = { signal: 'SIGKILL', schliesst: true };
  const codeZu = { code: 2, schliesst: true };
  assert.equal(zeile(start('a'), start('b', signalZu), start('c', signalZu), start('d', codeZu)),
    'Chromium 1 gelaufen, 0 uebersprungen, 2 per Signal beendet, 1 nach dem Schliessen abgebrochen');
  assert.equal(zeile(start('a', { signal: 'SIGKILL' }), start('b', signalZu), start('c', { code: 127 })),
    'Chromium 0 gelaufen, 1 abgebrochen, 0 uebersprungen, 2 per Signal beendet (davon 1 vor dem Schliessen oder unklar)');
  assert.equal(zeile(start('a', signalZu), start('a', { code: 1 })), 'Chromium 0 gelaufen, 1 abgebrochen, 0 uebersprungen', 'ein Test zaehlt einmal, mit dem ernstesten Ende');
  assert.equal(zeile(start('a', signalZu), start('a')), 'Chromium 1 gelaufen, 0 uebersprungen', 'ein sauber beendeter Browser im selben Test genuegt');
  assert.equal(zeile(start('', signalZu)), 'Chromium mindestens 0 gelaufen, 0 uebersprungen, 1 per Signal beendet (Start ausserhalb eines Tests: a.test.mjs)');
  assert.deepEqual(zusammenfassung({ starts: [start('a', signalZu), start('b', codeZu)] }).length, 1, 'nach dem Schliessen: keine eigene Zeile');
  assert.equal(zusammenfassung({ starts: [start('a', { signal: 'SIGKILL' }), start('b', { code: 2 }), start('c', codeZu)] })[1],
    'BROWSER-TESTS: Browser endete vor dem Schliessen oder unklar: a.test.mjs (2)');
});

test('ganzer Lauf: Ende per Signal und nach dem Schliessen wird am Prozess erkannt, der Exit-Code haengt nicht daran', OHNE_WINDOWS, () => {
  const mitSchliessen = probe(`
test('sauber', () => starte(CHROME));
test('signal nach Schliessbefehl', () => ueberLeitung(LEITUNG_SIGNAL, 'Browser.close'));
test('Fehlercode nach Schliessbefehl', () => ueberLeitung(LEITUNG_FEHLER, 'Browser.close'));
test('Aufraeumfrist von Chromium', () => starte(TEARDOWN));`);
  assert.equal(mitSchliessen.status, 0, mitSchliessen.alles);
  assert.match(mitSchliessen.zeilen[0], /Chromium 1 gelaufen, 0 uebersprungen, 1 per Signal beendet, 2 nach dem Schliessen abgebrochen \|/);
  assert.equal(mitSchliessen.zeilen.length, 1);

  const mitten = probe(`
test('Signal ohne Schliessen', () => starte(SIGNAL));
test('Signal nach anderem Befehl', () => ueberLeitung(LEITUNG_SIGNAL, 'Page.navigate'));
test('Schliessbefehl an einen Browser, der nie antwortete', () => ueberLeitung(STUMM, 'Browser.close'));
test('Schliessbefehl erst nach dem Ende', async () => {
  const kind = await ueberLeitung(LEITUNG_OFFEN, 'Page.navigate');
  kind.stdio[3].write('{"method":"Browser.close"}');
});`);
  assert.equal(mitten.status, 0, mitten.alles);
  assert.match(mitten.zeilen[0], /Chromium 0 gelaufen, 1 abgebrochen, 0 uebersprungen, 3 per Signal beendet \(davon 3 vor dem Schliessen oder unklar\)/);
  assert.equal(mitten.zeilen[1], 'BROWSER-TESTS: Browser endete vor dem Schliessen oder unklar: x.test.mjs (4)');
});

test('das Mithoeren nimmt dem Test nichts weg: Befehle und Fehlerausgabe kommen vollstaendig an', OHNE_WINDOWS, () => {
  const r = probe(`
test('durchgereicht', async () => {
  const kind = spawn(TEARDOWN);
  let text = '';
  kind.stderr.on('data', (d) => { text += d; });
  await once(kind, 'close');
  if (!text.startsWith('Teardown watchdog expired')) throw new Error('verloren: ' + text);
});`);
  assert.equal(r.status, 0, r.alles);
  assert.match(r.zeilen[0], /1 nach dem Schliessen abgebrochen/);
});

test('Node ohne getTestContext: die Tests laufen, die Zaehlung sagt, dass sie ausfaellt', OHNE_WINDOWS, () => {
  // Kopie mit einem Namen, den node:test nicht kennt - wie getTestContext vor Node 24.19 und 26.1.
  const scripts = fs.realpathSync(wegwerfOrdner('browser-zaehlung-alt-'));
  fs.copyFileSync(STARTER, path.join(scripts, 'test-temp.mjs'));
  fs.copyFileSync(new URL('../../scripts/test-kein-netz.mjs', import.meta.url), path.join(scripts, 'test-kein-netz.mjs'));
  const quelle = fs.readFileSync(new URL('../../scripts/browser-zaehlung.mjs', import.meta.url), 'utf8');
  fs.writeFileSync(path.join(scripts, 'browser-zaehlung.mjs'), quelle.replaceAll('getTestContext', 'gibtEsHierNicht'));
  const starter = path.join(scripts, 'test-temp.mjs');
  const r = probe("test('c1', () => starte(CHROME)); test('w', { skip: 'kein WebKit vorhanden' }, () => {});", { starter });
  assert.equal(r.status, 0, r.alles);
  assert.match(r.stdout, /✔ c1/);
  assert.deepEqual(r.zeilen.slice(0, 2), [
    `BROWSER-TESTS: Zaehlung nicht moeglich (Node ${process.versions.node}) - unbekannt, welche liefen.`,
    'BROWSER-TESTS: NICHT GEPRUEFT in WebKit: x.test.mjs (1)',
  ]);
});

test('kaputtes, fehlendes oder nicht schreibbares Protokoll: Lauf bleibt gruen, Zaehlung heisst unvollstaendig', OHNE_WINDOWS, () => {
  const P = 'process.env.TP_BROWSER_PROTOKOLL';
  const kaputt = probe(`test('c1', () => starte(CHROME)); test('k', () => fs.appendFileSync(${P}, '{halb\\n'));`);
  assert.equal(kaputt.status, 0, kaputt.alles);
  assert.match(kaputt.zeilen[0], /Zaehlung unvollstaendig \(1 Protokollzeilen nicht lesbar\) - Chromium mindestens 1 gelaufen.*WebKit unbekannt viele gelaufen/);
  const weg = probe(`test('k', () => fs.rmSync(${P}));`);
  assert.equal(weg.status, 0, weg.alles);
  assert.match(weg.zeilen[0], /Zaehlung unvollstaendig \(Protokoll nicht lesbar: ENOENT\) - Chromium unbekannt viele gelaufen/);
  const gesperrt = probe(`test('k', async () => { fs.rmSync(${P}); fs.mkdirSync(${P}); await starte(CHROME); fs.rmdirSync(${P}); fs.writeFileSync(${P}, ''); });`);
  assert.equal(gesperrt.status, 0, gesperrt.alles);
  assert.match(gesperrt.zeilen[0], /Zaehlung unvollstaendig \(Browserstart nicht aufgezeichnet\)/);
});

test('Fehler im Reporter reisst den Lauf nicht mit', async () => {
  async function* ereignisse() {
    yield { type: 'test:pass', get data() { throw new TypeError('kaputt'); } };
    yield { type: 'test:pass', data: { name: 'w', skip: 'kein WebKit vorhanden', file: undefined } };
  }
  let text = '';
  for await (const teil of zaehlReporter(ereignisse())) text += teil;
  assert.match(text, /Zaehlung unvollstaendig \(Testergebnis nicht lesbar: TypeError/);
  assert.match(text, /NICHT GEPRUEFT in WebKit: Datei unbekannt \(1\)/);
});

const wurzel = path.resolve(path.dirname(STARTER), '..');
const gelistet = Object.keys(KEIN_BROWSER_TEST);
async function meldung(datei) {
  let text = '';
  async function* ereignisse() { yield { type: 'test:pass', data: { name: 'x', skip: true, file: datei } }; }
  for await (const teil of zaehlReporter(ereignisse())) text += teil;
  return text;
}

test('gelistete Dateien ohne Browser-Test bleiben still, jede andere Datei wird gemeldet', async () => {
  for (const d of gelistet) assert.doesNotMatch(await meldung(path.join(wurzel, d)), /nicht zuordenbar|veraltet/, d);
  const neu = path.join(fs.realpathSync(wegwerfOrdner('browser-liste-')), 'neu.test.mjs');
  fs.writeFileSync(neu, "import test from 'node:test';\n");
  assert.match(await meldung(neu), /nicht zuordenbar uebersprungen: \S*neu\.test\.mjs \(1\)/);
});

test('gelistete Datei mit Browserbegriff oder ohne Datei wird wieder gemeldet', () => {
  const [d] = gelistet;
  const datei = path.join(wurzel, d);
  assert.equal(stiller(datei, "import test from 'node:test';"), true);
  for (const t of ["import { webkit } from 'playwright-core';", '// Safari', 'const browser = await starte();']) assert.equal(stiller(datei, t), false, t);
  assert.equal(stiller(datei, ''), false, 'nicht lesbar: nicht still');
  const leer = fs.realpathSync(wegwerfOrdner('browser-liste-'));
  assert.deepEqual(veralteteEintraege(leer), gelistet);
  assert.match(zusammenfassung({ veraltet: [d] }).at(-1), /KEIN_BROWSER_TEST .* veraltet, Datei fehlt: docs\//);
});
