// Tests fuer scripts/pruefen.mjs - die gemeinsame Pruefung fuer lokal und CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SCHRITTE, auswahl, aufruf, bericht, fehlerzeilen, brauchtWarteschlange, anstellen } from '../../scripts/pruefen.mjs';
import { zusammenfassung } from '../../scripts/browser-zaehlung.mjs';

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scripts = JSON.parse(fs.readFileSync(path.join(wurzel, 'package.json'), 'utf8')).scripts;

test('jeder npm-Schritt existiert in package.json', () => {
  const fehlend = SCHRITTE.filter((s) => s.npm && !scripts[s.npm]).map((s) => s.npm);
  assert.deepEqual(fehlend, []);
});

test('jeder Guard aus package.json, den AGENTS.md vor dem Commit verlangt, ist ein Schritt', () => {
  const npm = new Set(SCHRITTE.map((s) => s.npm).filter(Boolean));
  for (const g of ['test', 'liquid:guard', 'schema:guard', 'template:guard', 'theme:guard', 'schrift:guard', 'gestaltung:guard', 'changelog:guard', 'bewertung:guard', 'themecheck:guard', 'secret:scan', 'vertraulich:guard']) {
    assert.ok(npm.has(g), `${g} fehlt in pruefen`);
  }
});

test('die PR-Validierung ruft pruefen auf, statt eine eigene Liste zu fuehren', () => {
  const yml = fs.readFileSync(path.join(wurzel, '.github/workflows/pr-validation.yml'), 'utf8');
  assert.match(yml, /npm run -s pruefen/);
  assert.doesNotMatch(yml, /--ohne/, 'die CI darf keinen Schritt auslassen');
});

test('ohne Optionen laeuft jeder Schritt', () => {
  assert.ok(auswahl([]).every((s) => !s.ausgelassen));
});

test('--ohne und --nur waehlen Schritte, Unbekanntes bricht ab', () => {
  const ohne = auswahl(['--ohne', 'themecheck']);
  assert.deepEqual(ohne.filter((s) => s.ausgelassen).map((s) => s.name), ['themecheck']);
  const nur = auswahl(['--nur', 'tests,schrift']);
  assert.deepEqual(nur.filter((s) => !s.ausgelassen).map((s) => s.name), ['tests', 'schrift']);
  assert.throws(() => auswahl(['--ohne', 'gibtsnicht']), /Unbekannter Schritt/);
  assert.throws(() => auswahl(['--ohne']), /braucht eine Liste/);
  assert.throws(() => auswahl(['--static']), /Unbekannte Option/);
});

test('npm wird ueber npm_execpath gestartet, sonst ueber npm', () => {
  const s = { name: 'x', npm: 'schrift:guard' };
  assert.deepEqual(aufruf(s, { npm_execpath: '/pfad/npm-cli.js' }).args, ['/pfad/npm-cli.js', 'run', '-s', 'schrift:guard']);
  assert.deepEqual(aufruf(s, {}).args, ['run', '-s', 'schrift:guard']);
});

test('Bericht: alle Zeilen, Fehler mit Ausgabe, Exit 1', () => {
  const { text, exitCode } = bericht([
    { name: 'tests', ok: true, ms: 1200 },
    { name: 'schrift', ok: false, ms: 300, grund: 'Exit 1', ausgabe: 'a\nb\nFEHLER font-size 13px in blocks/x.liquid\n' },
    { name: 'themecheck', ausgelassen: true },
  ]);
  assert.equal(exitCode, 1);
  assert.match(text, /^OK +tests \(1 s\)/m);
  assert.match(text, /^FEHLER +schrift \(0 s\) - Exit 1/m);
  assert.match(text, /^AUSGELASSEN themecheck/m);
  assert.match(text, /--- schrift: letzte Zeilen ---\na\nb\nFEHLER font-size/);
  assert.match(text, /1 von 2 Schritten fehlgeschlagen/);
});

test('Bericht: Ausgelassenes steht auch beim Erfolg da', () => {
  const { text, exitCode } = bericht([{ name: 'tests', ok: true, ms: 0 }, { name: 'themecheck', ausgelassen: true }]);
  assert.equal(exitCode, 0);
  assert.match(text, /alle 1 Schritte bestanden\. Ausgelassen: themecheck\./);
});

// 24.12.2026: Die CI hat kein WebKit, die Safari-Tests fielen dort weg und der Lauf blieb wortlos gruen.
test('Bericht: die letzten Zeilen nennen gelaufene und uebersprungene Browser-Tests', () => {
  const zeilen = zusammenfassung({ starts: [{ motor: 'Chromium', datei: 'a', test: 'x' }], skips: [{ motor: 'WebKit', datei: 'a', grund: 'kein WebKit vorhanden' }] });
  const mit = bericht([{ name: 'tests', ok: true, ms: 0, ausgabe: `✔ x (1ms)\n${zeilen.join('\n')}\n` }]);
  assert.equal(mit.exitCode, 0);
  assert.deepEqual(mit.text.split('\n').slice(-2), zeilen);
  assert.match(bericht([{ name: 'tests', ok: true, ms: 0, ausgabe: '✔ x' }]).text, /BROWSER-TESTS: Zaehlung fehlt/);
  assert.match(bericht([{ name: 'tests', ausgelassen: true }]).text, /BROWSER-TESTS: nicht gelaufen \(Schritt tests ausgelassen\)\.$/);
});

// Codex-Review #1667: `import.meta.url === file://argv[1]` war bei Leerzeichen im
// Pfad und unter Windows nie wahr - main() lief nicht, Exit 0 ohne Pruefung.
test('der Programmeinstieg laeuft auch aus einem Pfad mit Leerzeichen (falsche Option -> Exit 2)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp pruefen '));
  const kopie = path.join(dir, 'pruefen.mjs');
  fs.copyFileSync(path.join(wurzel, 'scripts/pruefen.mjs'), kopie);
  const r = spawnSync(process.execPath, [kopie, '--nur', 'gibtsnicht'], { encoding: 'utf8' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /Unbekannter Schritt/);
});

test('Fehlerzeilen: Testnamen und Abbruchgrund stehen vor dem Stacktrace', () => {
  const ausgabe = [
    '✔ alles gut (1ms)',
    '✖ Browser-Uebergabe zeigt das Formular (120ms)',
    '[1234:5678:1024/082756.123:FATAL:zygote_host_impl_linux.cc(128)] No usable sandbox!',
    'Error: Failed to launch the browser process!',
    ...Array.from({ length: 40 }, (_, i) => `  #${i} 0x55ec8f799db3 (/home/runner/chrome+0x6ec4db2)`),
    '✖ Browser-Uebergabe zeigt das Formular (120ms)',
  ].join('\n');
  assert.deepEqual(fehlerzeilen(ausgabe), [
    '✖ Browser-Uebergabe zeigt das Formular (120ms)',
    '[1234:5678:1024/082756.123:FATAL:zygote_host_impl_linux.cc(128)] No usable sandbox!',
    'Error: Failed to launch the browser process!',
  ]);
  const { text } = bericht([{ name: 'tests', ok: false, ms: 0, grund: 'Exit 1', ausgabe }]);
  assert.ok(text.indexOf('Fehlerzeilen') < text.indexOf('letzte Zeilen'));
  assert.match(text, /No usable sandbox/);
});

// 30.11.2026: drei gleichzeitige Prueflaeufe, Last 53 bei 10 Kernen - seitdem
// stellt sich jeder schwere Lauf an. Jeder Test nimmt einen eigenen freien Port,
// damit er den echten Lauf nicht beruehrt, in dem er selbst steckt.
const freierPort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const kurz = (port, meldungen, mehr = {}) => ({ port, pauseMs: 20, melde: (m) => meldungen.push(m), ...mehr });

test('nur Laeufe mit Tests oder Theme Check stellen sich an', () => {
  assert.equal(brauchtWarteschlange(auswahl([])), true);
  assert.equal(brauchtWarteschlange(auswahl(['--nur', 'themecheck'])), true);
  assert.equal(brauchtWarteschlange(auswahl(['--nur', 'theme,changelog,bewertung,secrets'])), false);
  assert.equal(brauchtWarteschlange(auswahl(['--ohne', 'tests,themecheck'])), false);
});

test('Warteschlange: der zweite Lauf beginnt erst, wenn der erste fertig ist', async () => {
  const port = await freierPort();
  const meldungen = [];
  const ersterFertig = await anstellen(kurz(port, meldungen, { inhaber: 'erster Lauf' }));
  let zweiterDran = false;
  const zweiter = anstellen(kurz(port, meldungen)).then((frei) => { zweiterDran = true; return frei; });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(zweiterDran, false);
  assert.match(meldungen.join('\n'), /WARTET.*erster Lauf/);
  ersterFertig();
  (await zweiter)();
  assert.match(meldungen.join('\n'), /an der Reihe/);
});

test('Warteschlange: ein abgeschossener Lauf blockiert niemanden', async () => {
  const port = await freierPort();
  const ziel = pathToFileURL(path.join(wurzel, 'scripts/pruefen.mjs')).href;
  const kind = spawn(process.execPath, ['--input-type=module', '-'], { stdio: ['pipe', 'pipe', 'inherit'] });
  kind.stdin.end(`import { anstellen } from ${JSON.stringify(ziel)}; await anstellen({ port: ${port} }); console.log('belegt'); setInterval(() => {}, 1000);`);
  await new Promise((r) => kind.stdout.once('data', r));
  const weg = new Promise((r) => kind.once('close', r));
  kind.kill('SIGKILL');
  await weg;
  const meldungen = [];
  (await anstellen(kurz(port, meldungen)))();
  assert.deepEqual(meldungen, []);
});

test('Warteschlange: ein fremdes Programm auf dem Port haelt die Pruefung nicht auf', async () => {
  const fremd = net.createServer((v) => v.end('HTTP/1.1 400\r\n'));
  await new Promise((r) => fremd.listen(0, '127.0.0.1', r));
  const meldungen = [];
  (await anstellen(kurz(fremd.address().port, meldungen)))();
  fremd.close();
  assert.match(meldungen.join('\n'), /anderen Programm/);
});

test('Warteschlange: die Hoechstwartezeit zaehlt je Inhaber, nicht ab dem eigenen Anstellen', async () => {
  // Der Platz ist 400 ms lang belegt, aber alle 80 ms von einem anderen Lauf: zusammen weit
  // laenger als maxWarteMs (200 ms), doch keiner haengt. Der Wartende darf sich nicht vordraengeln.
  const start = Date.now();
  const belegt = net.createServer((v) => { v.on('error', () => {}); v.end(`tp-pruefen Lauf ${Math.floor((Date.now() - start) / 80)}\n`); });
  await new Promise((r) => belegt.listen({ port: 0, host: '127.0.0.1', exclusive: true }, r));
  const meldungen = [];
  let dran = false;
  const wartender = anstellen(kurz(belegt.address().port, meldungen, { maxWarteMs: 200, pauseMs: 10 })).then((f) => { dran = true; return f; });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(dran, false, meldungen.join('\n'));
  await new Promise((r) => belegt.close(r));
  (await wartender)();
  assert.doesNotMatch(meldungen.join('\n'), /trotzdem/);
  assert.match(meldungen.join('\n'), /an der Reihe/);
});

test('Warteschlange: nach der Hoechstwartezeit laeuft die Pruefung trotzdem', async () => {
  const port = await freierPort();
  const meldungen = [];
  const haengt = await anstellen(kurz(port, meldungen));
  (await anstellen(kurz(port, meldungen, { maxWarteMs: 80 })))();
  haengt();
  assert.match(meldungen.join('\n'), /trotzdem/);
});
