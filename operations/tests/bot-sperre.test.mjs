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

test('Sperre: mehrere Prozesse uebernehmen dieselbe verwaiste Sperre, nie laufen zwei gleichzeitig', async () => {
  const dir = tmp();
  const datei = path.join(dir, 'storefront.lock');
  fs.writeFileSync(datei, JSON.stringify({ pid: 2 ** 22 + 12345, seit: Date.now() }));
  const lib = new URL('../lib/bot-sperre.mjs', import.meta.url).href;
  const kind = `
    import fs from 'node:fs';
    import { mitStorefrontSperre } from ${JSON.stringify(lib)};
    const [datei, drin, doppelt] = process.argv.slice(1);
    await mitStorefrontSperre(async () => {
      if (fs.existsSync(drin)) fs.appendFileSync(doppelt, 'x');
      fs.writeFileSync(drin, '1');
      await new Promise(r => setTimeout(r, 40));
      fs.rmSync(drin, { force: true });
    }, { datei, takt: 2, zeitlimitMs: 20000 });
  `;
  const { spawn } = await import('node:child_process');
  const drin = path.join(dir, 'drin');
  const doppelt = path.join(dir, 'doppelt');
  const lauf = () => new Promise((res, rej) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', kind, datei, drin, doppelt], { stdio: 'inherit' });
    p.on('exit', c => (c === 0 ? res() : rej(new Error(`Exit ${c}`))));
  });
  await Promise.all(Array.from({ length: 8 }, lauf));
  assert.equal(fs.existsSync(doppelt), false);
  assert.equal(fs.existsSync(datei), false);
});

test('Sperre: liegengebliebene Uebernahme-Datei (Absturz) wird nach Frist entfernt, danach Uebernahme', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  fs.writeFileSync(datei, JSON.stringify({ pid: 2 ** 22 + 12345, seit: Date.now() }));
  fs.writeFileSync(`${datei}.uebernahme`, '1');
  const alt = new Date(Date.now() - 60_000);
  fs.utimesSync(`${datei}.uebernahme`, alt, alt);
  assert.equal(await mitStorefrontSperre(async () => 'ok', { datei, takt: 2, uebernahmeMs: 1000 }), 'ok');
  assert.equal(fs.existsSync(datei), false);
  assert.equal(fs.existsSync(`${datei}.uebernahme`), false);
});

test('Sperre: frische Sperre eines lebenden Prozesses wird bei der Uebernahme-Pruefung nicht weggeraeumt', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  const fremd = JSON.stringify({ pid: process.pid, seit: Date.now() });
  fs.writeFileSync(datei, fremd);
  await mitStorefrontSperre(async () => 'x', { datei, takt: 2, zeitlimitMs: 20 });
  assert.equal(fs.readFileSync(datei, 'utf8'), fremd);
  assert.equal(fs.existsSync(`${datei}.uebernahme`), false);
});

test('Sperre: Stand aendert sich waehrend der Uebernahme (C erwirbt frisch) - wird nicht weggeraeumt', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  fs.writeFileSync(datei, JSON.stringify({ pid: 2 ** 22 + 12345, seit: Date.now() }));
  const fremd = JSON.stringify({ pid: process.ppid, seit: Date.now() });
  const haken = { nachLesen: () => { fs.rmSync(datei, { force: true }); fs.writeFileSync(datei, fremd, { flag: 'wx' }); } };
  await mitStorefrontSperre(async () => 'x', { datei, takt: 2, zeitlimitMs: 40, haken });
  assert.equal(fs.readFileSync(datei, 'utf8'), fremd);
  assert.equal(fs.existsSync(`${datei}.uebernahme`), false);
});

test('Sperre: Datei verschwindet vor der Uebernahme-Pruefung - nichts geloescht, danach normal erworben', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  fs.writeFileSync(datei, JSON.stringify({ pid: 2 ** 22 + 12345, seit: Date.now() }));
  const haken = { vorLesen: () => fs.rmSync(datei, { force: true }) };
  assert.equal(await mitStorefrontSperre(async () => 'ok', { datei, takt: 2, haken }), 'ok');
});

test('Sperre: belegte Uebernahme-Datei haelt Zeitlimit und Takt ein (keine synchrone Dauerschleife)', async () => {
  const datei = path.join(tmp(), 'storefront.lock');
  fs.writeFileSync(datei, JSON.stringify({ pid: 2 ** 22 + 12345, seit: Date.now() }));
  fs.writeFileSync(`${datei}.uebernahme`, '1');
  const meldungen = [];
  const t0 = Date.now();
  await mitStorefrontSperre(async () => 'x', { datei, takt: 5, zeitlimitMs: 60, uebernahmeMs: 10_000, melde: m => meldungen.push(m) });
  assert.ok(Date.now() - t0 < 2000);
  assert.ok(meldungen.some(m => /Zeitlimit/.test(m)));
});
