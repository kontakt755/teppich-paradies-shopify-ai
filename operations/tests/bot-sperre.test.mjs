import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { istBotSperre, antwortIstBotSperre, mitStorefrontSperre } from '../lib/bot-sperre.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-botsperre-'));

test('istBotSperre: Kopf cf-mitigated oder Seitentitel', () => {
  assert.equal(istBotSperre({ headers: new Headers({ 'cf-mitigated': 'challenge' }) }), true);
  assert.equal(istBotSperre({ headers: { 'cf-mitigated': 'Challenge' } }), true);
  assert.equal(istBotSperre({ text: '<!DOCTYPE html><html><head><title>Verifying your connection</title>' }), true);
  assert.equal(istBotSperre({ text: '<title>Just a moment...</title>' }), true);
  assert.equal(istBotSperre({ headers: new Headers(), text: '<title>Teppich Paradies</title>' }), false);
  assert.equal(istBotSperre({}), false);
  assert.equal(istBotSperre(), false);
});

test('antwortIstBotSperre: liest den Text nur per clone, Antwort bleibt lesbar', async () => {
  const r = new Response('<title>Verifying your connection</title>', { status: 200, headers: { 'content-type': 'text/html' } });
  assert.equal(await antwortIstBotSperre(r), true);
  assert.match(await r.text(), /Verifying/);
  assert.equal(await antwortIstBotSperre(new Response('{}', { headers: { 'content-type': 'application/json' } })), false);
  assert.equal(await antwortIstBotSperre(new Response('x', { status: 403, headers: { 'cf-mitigated': 'challenge' } })), true);
  assert.equal(await antwortIstBotSperre({ status: 200 }), false);
});

test('Sperre: zweite Pruefung wartet, bis die erste fertig ist; danach ist die Datei weg', async () => {
  const datei = path.join(tmp(), 's', 'storefront.lock');
  const ablauf = [];
  let frei;
  const erste = mitStorefrontSperre(async () => { ablauf.push('a-start'); await new Promise(r => { frei = r; }); ablauf.push('a-ende'); }, { datei, takt: 5 });
  await new Promise(r => setTimeout(r, 20));
  const zweite = mitStorefrontSperre(async () => { ablauf.push('b'); }, { datei, takt: 5, melde: m => ablauf.push('melde') });
  await new Promise(r => setTimeout(r, 40));
  const zwischen = [...ablauf];
  frei();
  assert.deepEqual(zwischen, ['a-start', 'melde']);
  await Promise.all([erste, zweite]);
  assert.deepEqual(ablauf.filter(x => !x.startsWith('melde')), ['a-start', 'a-ende', 'b']);
  assert.equal(fs.existsSync(datei), false);
});

test('Sperre: verwaiste Sperre (toter Prozess) wird uebernommen', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  fs.writeFileSync(datei, JSON.stringify({ pid: 2 ** 22 + 12345, seit: Date.now() }));
  assert.equal(await mitStorefrontSperre(async () => 'ok', { datei, takt: 5 }), 'ok');
});

test('Sperre: zu alte Sperre eines lebenden Prozesses wird uebernommen', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  fs.writeFileSync(datei, JSON.stringify({ pid: process.pid, seit: 0 }));
  assert.equal(await mitStorefrontSperre(async () => 'ok', { datei, takt: 5, veraltetMs: 1000 }), 'ok');
});

test('Sperre: Zeitlimit - laeuft ohne Sperre weiter, fremde Sperre bleibt unberuehrt', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  const fremd = JSON.stringify({ pid: process.pid, seit: Date.now() });
  fs.writeFileSync(datei, fremd);
  const meldungen = [];
  const r = await mitStorefrontSperre(async () => 'trotzdem', { datei, takt: 5, zeitlimitMs: 30, melde: m => meldungen.push(m) });
  assert.equal(r, 'trotzdem');
  assert.ok(meldungen.some(m => /Zeitlimit/.test(m)));
  assert.equal(fs.readFileSync(datei, 'utf8'), fremd);
});

test('Sperre: Fehler in der Arbeit geben die Sperre frei', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  await assert.rejects(mitStorefrontSperre(async () => { throw new Error('kaputt'); }, { datei }), /kaputt/);
  assert.equal(fs.existsSync(datei), false);
});
