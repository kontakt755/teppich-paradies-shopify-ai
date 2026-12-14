// Issue 3078, Weg "frueher anlegen" (Inhaber 2026-12-14): Der Rechner fragt den
// Festpreis-Dienst schon nach der Masseingabe, damit der Artikel beim Tipp auf
// "In den Warenkorb" kaufbar ist. Jedes Mass einmal, hoechstens 3 je Seitenaufruf,
// erst nach einer Tipp-Pause und nur nach eigener Eingabe.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const vorher = { window: globalThis.window, document: globalThis.document };
globalThis.window = globalThis;
globalThis.document = { readyState: 'complete', querySelectorAll: () => [], addEventListener() {} };
require('../../assets/tp-einfass-konfigurator.js');
after(() => {
  for (const [k, v] of Object.entries(vorher)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }
});

const quelle = readFileSync(new URL('../../assets/tp-einfass-konfigurator.js', import.meta.url), 'utf8');

function aufbau(max = 3) {
  const uhren = new Map();
  let nr = 0;
  const gefragt = [];
  const planer = globalThis.TPEinfassVorab({
    max, pauseMs: 2000,
    frage: (a) => { gefragt.push(a); return Promise.resolve({ ok: true, variante: 1, preisCent: 100, fuer: a }); },
    setTimeout: (f, ms) => { nr += 1; uhren.set(nr, { f, ms }); return nr; },
    clearTimeout: (u) => { uhren.delete(u); },
  });
  const ablaufen = () => { const offen = [...uhren.entries()]; uhren.clear(); offen.forEach(([, u]) => u.f()); };
  return { planer, gefragt, uhren, ablaufen };
}
const a1 = { w: 87, l: 163 };

test('Erst nach der Tipp-Pause wird gefragt, dann liegt die Antwort bereit', async () => {
  const t = aufbau();
  t.planer.melden('v|87|163', a1);
  assert.equal(t.gefragt.length, 0);
  assert.equal([...t.uhren.values()][0].ms, 2000);
  assert.equal(t.planer.holen('v|87|163'), null);
  t.ablaufen();
  assert.deepEqual(t.gefragt, [a1]);
  assert.equal((await t.planer.holen('v|87|163')).fuer, a1);
});

test('Weitertippen verwirft die laufende Wartezeit: nur das letzte Mass wird angelegt', () => {
  const t = aufbau();
  t.planer.melden('v|8|1', { w: 8, l: 1 });
  t.planer.melden('v|87|1', { w: 87, l: 1 });
  t.planer.melden('v|87|163', a1);
  assert.equal(t.uhren.size, 1);
  t.ablaufen();
  assert.deepEqual(t.gefragt, [a1]);
});

test('Ungueltige Eingabe (leerer Schluessel) beendet die Wartezeit', () => {
  const t = aufbau();
  t.planer.melden('v|87|163', a1);
  t.planer.melden('', null);
  assert.equal(t.uhren.size, 0);
  t.ablaufen();
  assert.equal(t.gefragt.length, 0);
});

test('Dasselbe Mass wird nur einmal gefragt', () => {
  const t = aufbau();
  t.planer.melden('v|87|163', a1); t.ablaufen();
  t.planer.melden('v|87|163', a1);
  assert.equal(t.uhren.size, 0);
  t.ablaufen();
  assert.equal(t.gefragt.length, 1);
});

test('Hoechstens drei Masse je Seitenaufruf', () => {
  const t = aufbau(3);
  for (let i = 1; i <= 5; i += 1) { t.planer.melden('v|' + i, { w: i }); t.ablaufen(); }
  assert.equal(t.gefragt.length, 3);
  assert.equal(t.planer.holen('v|4'), null);
});

test('Rechner: Vorab-Anlage nur nach eigener Eingabe, nicht vorbelegt, nur wenn kaufbar', () => {
  const teil = quelle.slice(quelle.indexOf('    function festpreisVorab() {'), quelle.indexOf('    function festpreisZeile(zeilen, p) {'));
  assert.match(teil, /massEingegeben && !vorbelegt && !inFlight && festpreisMoeglich\(\) && target\.available && !\(bandWahl && !band\)/);
  assert.match(teil, /else vorab\.melden\('', null\);/);
  assert.match(quelle, /frage: festpreisFragen, max: 3, pauseMs: 2000,/);
  assert.match(quelle, /addEventListener\('input', function \(\) \{ massEingegeben = true; \}\);/);
  // Jede Rechnung beendet zuerst die Wartezeit; nur die gueltige startet sie neu.
  const rechnen = quelle.slice(quelle.indexOf('    function rechnen() {'), quelle.indexOf('    function festpreisMoeglich() {'));
  assert.match(rechnen, /musterFarbeAktualisieren\(d\.produkt_id, target\);\s*\/\/[^\n]*\n\s*if \(vorab\) vorab\.melden\('', null\);/);
  assert.match(rechnen, /festpreisVorab\(\);\n    \}\n/);
});

test('Kauf vor Ablauf der Pause: Wartezeit endet, genau eine Anfrage (keine zweite durch die Uhr)', async () => {
  const t = aufbau();
  t.planer.melden('v|87|163', a1);
  const v = t.planer.sofort('v|87|163', a1);
  assert.equal(t.uhren.size, 0, 'Vorab-Uhr ist abgebrochen');
  t.ablaufen();
  assert.equal(t.gefragt.length, 1);
  assert.equal((await v).fuer, a1);
});

test('Kauf waehrend die Vorab-Anfrage laeuft: dieselbe Anfrage wird geteilt', () => {
  const t = aufbau();
  t.planer.melden('v|87|163', a1); t.ablaufen();
  const laufend = t.planer.holen('v|87|163');
  assert.equal(t.planer.sofort('v|87|163', a1), laufend);
  assert.equal(t.gefragt.length, 1);
});

test('Leere Vorab-Antwort bleibt nicht liegen: der Kauf fragt neu', async () => {
  const gefragt = [];
  const planer = globalThis.TPEinfassVorab({
    max: 3, pauseMs: 2000, setTimeout: (f) => { f(); return 1; }, clearTimeout() {},
    frage: (a) => { gefragt.push(a); return Promise.resolve(gefragt.length === 1 ? null : { ok: true, variante: 2 }); },
  });
  planer.melden('v|87|163', a1);
  await Promise.resolve(); await Promise.resolve();
  assert.equal(planer.holen('v|87|163'), null);
  assert.equal((await planer.sofort('v|87|163', a1)).variante, 2);
  assert.equal(gefragt.length, 2);
});

test('Frist ab dem Tipp: haengt der Dienst, kommt nach 4 s null (Rueckfall), nicht erst nach 8 s', async () => {
  const uhren = [];
  const haengt = new Promise(() => {});
  const v = globalThis.TPEinfassFrist(haengt, 4000, (f, ms) => { uhren.push({ f, ms }); });
  assert.equal(uhren.length, 1);
  assert.equal(uhren[0].ms, 4000);
  uhren[0].f();
  assert.equal(await v, null);
  // Antwortet der Dienst rechtzeitig, gilt seine Antwort; ein Fehler wird zu null.
  assert.deepEqual(await globalThis.TPEinfassFrist(Promise.resolve({ ok: true }), 4000, () => {}), { ok: true });
  assert.equal(await globalThis.TPEinfassFrist(Promise.reject(new Error('x')), 4000, () => {}), null);
});

test('Beim Kauf: geteilte Anfrage mit Frist, Preis weiter auf den Cent geprueft', () => {
  const teil = quelle.slice(quelle.indexOf('    function festpreisZeile(zeilen, p) {'), quelle.indexOf('    function zuschnittText(p) {'));
  assert.match(teil, /mitFrist\(vorab\.sofort\(festpreisSchluessel\(\), anfrage\), 4000,/);
  assert.ok(!/festpreisFragen\(anfrage\)/.test(teil), 'keine zweite Anfrage neben der geteilten');
  assert.match(teil, /if \(!r \|\| r\.preisCent !== soll\) return null;/);
  assert.match(quelle, /var soll = stand\.endCent;/);
});
