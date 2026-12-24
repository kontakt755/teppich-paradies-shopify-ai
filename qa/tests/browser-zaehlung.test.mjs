// Zaehlung der Browser-Tests (scripts/browser-zaehlung.mjs). Der Lauf unten benutzt
// Attrappen mit den Dateinamen echter Browser, es startet kein Browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { motorAusProgramm, motorAusSkip, zusammenfassung } from '../../scripts/browser-zaehlung.mjs';
import { mitBrowserZaehlung, wegwerfOrdner } from '../../scripts/test-temp.mjs';

const STARTER = fileURLToPath(new URL('../../scripts/test-temp.mjs', import.meta.url));

test('Programm -> Browser: Playwright, Puppeteer und System-Chrome auf Mac, Linux, Windows', () => {
  for (const p of [
    '/c/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    '/c/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/google-chrome', '/usr/bin/chromium-browser', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ]) assert.equal(motorAusProgramm(p), 'Chromium', p);
  assert.equal(motorAusProgramm('/c/ms-playwright/webkit-2370/pw_run.sh'), 'WebKit');
  assert.equal(motorAusProgramm('C:\\ms-playwright\\webkit-2370\\Playwright.exe'), 'WebKit');
  for (const p of ['/c/ms-playwright/ffmpeg-1011/ffmpeg-mac', '/usr/bin/git', process.execPath, undefined]) assert.equal(motorAusProgramm(p), null, p);
});

test('uebersprungen: Browser aus Grund, Name oder Einbindung; andere Uebersprungene zaehlen nicht', () => {
  const beide = "import { chromium, webkit } from 'playwright-core';\n";
  assert.equal(motorAusSkip({ grund: 'kein WebKit vorhanden' }), 'WebKit');
  assert.equal(motorAusSkip({ grund: 'kein Chromium vorhanden', quelltext: beide }), 'Chromium');
  assert.equal(motorAusSkip({ grund: 'kein Browser gefunden', quelltext: "import { chromium } from 'playwright-core';" }), 'Chromium');
  assert.equal(motorAusSkip({ name: 'erster Klick (WebKit)', quelltext: beide }), 'WebKit');
  assert.equal(motorAusSkip({ name: 'ohne Hinweis', quelltext: beide }), 'Browser unbekannt');
  assert.equal(motorAusSkip({ name: 'Rechte', grund: 'als root greift chmod nicht' }), null);
});

test('Zusammenfassung: mehrere Starts eines Tests zaehlen einmal, fehlender Grund steht da', () => {
  const start = { motor: 'Chromium', datei: 'a.test.mjs', test: 'eins' };
  assert.deepEqual(zusammenfassung({ starts: [start, start, { ...start, test: 'zwei' }, { ...start, test: '' }], skips: [{ motor: 'WebKit', datei: 'a.test.mjs', grund: '' }] }), [
    'BROWSER-TESTS: Chromium 2 gelaufen, 0 uebersprungen (Start ausserhalb eines Tests: a.test.mjs) | WebKit 0 gelaufen, 1 uebersprungen (ohne Grundangabe)',
    'BROWSER-TESTS: NICHT GEPRUEFT in WebKit: a.test.mjs (1)',
  ]);
  assert.match(zusammenfassung({})[0], /WebKit 0 gelaufen, 0 uebersprungen \(kein solcher Test in diesem Lauf\)$/);
});

test('nur --test-Laeufe ohne eigenen Reporter bekommen die Zaehlung', () => {
  assert.deepEqual(mitBrowserZaehlung(['-e', '1']), ['-e', '1']);
  assert.deepEqual(mitBrowserZaehlung(['--test', '--test-reporter=tap', 'a']), ['--test', '--test-reporter=tap', 'a']);
  assert.deepEqual(mitBrowserZaehlung(['--test', 'a']).slice(-2), ['--test', 'a']);
});

test('ganzer Lauf: echte Starts und Uebersprungene stehen am Ende, rote Tests bleiben rot', { skip: process.platform === 'win32' && 'Attrappen sind Shell-Skripte', timeout: 30_000 }, () => {
  const dir = fs.realpathSync(wegwerfOrdner('browser-zaehlung-'));
  const attrappe = (rel) => {
    const datei = path.join(dir, rel);
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    fs.writeFileSync(datei, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    return datei;
  };
  const chrome = attrappe('chromium-1/chrome');
  const webkit = attrappe('webkit-1/pw_run.sh');
  fs.writeFileSync(path.join(dir, 'x.test.mjs'), `
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const starte = async (p) => { await new Promise(setImmediate); await once(spawn(p), 'close'); };
test('c1', () => starte(${JSON.stringify(chrome)}));
test('c2', async () => { await starte(${JSON.stringify(chrome)}); await starte(${JSON.stringify(chrome)}); });
test('w1', () => starte(${JSON.stringify(webkit)}));
test('w2', { skip: 'kein WebKit vorhanden' }, () => {});
test('ohne Browser', () => {});
test('fremd uebersprungen', { skip: 'nur nachts' }, () => {});
if (process.env.ROT) test('rot', () => { throw new Error('rot'); });
`);
  const lauf = (extra = {}) => {
    const env = { ...process.env, ...extra };
    delete env.NODE_TEST_CONTEXT; // eigenstaendiger Lauf, kein Worker des aeusseren
    return spawnSync(process.execPath, [STARTER, '--test', 'x.test.mjs'], { cwd: dir, env, encoding: 'utf8' });
  };
  const r = lauf();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(r.stdout.split('\n').filter((z) => z.startsWith('BROWSER-TESTS:')), [
    'BROWSER-TESTS: Chromium 2 gelaufen, 0 uebersprungen | WebKit 1 gelaufen, 1 uebersprungen (kein WebKit vorhanden)',
    'BROWSER-TESTS: NICHT GEPRUEFT in WebKit: x.test.mjs (1)',
  ]);
  assert.match(r.stdout, /✔ c1/, 'die gewohnte Testausgabe bleibt');
  assert.equal(lauf({ ROT: '1' }).status, 1);
});
