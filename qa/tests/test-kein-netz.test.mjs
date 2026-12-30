// Ohne ausdruecklichen Ersatz kommt kein Test ins Netz (scripts/test-kein-netz.mjs). Ziele sind reservierte Beispielnamen.
import '../../scripts/test-kein-netz.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { entwurfAblegen } from '../../operations/lib/mail-entwuerfe.mjs';

const GESPERRT = { code: 'TP_TEST_OHNE_NETZ' };
/** Fehler aus Aufruf oder 'error'-Ereignis. */
const fehlerVon = auf => new Promise((ok) => { try { const s = auf(); s.on('error', ok); s.on('connect', () => ok(new Error('verbunden'))); } catch (e) { ok(e); } });

for (const [name, auf] of Object.entries({
  'net (Optionen)': () => net.connect({ host: 'server.example.invalid', port: 993 }),
  'net (Port, Host)': () => net.connect(993, 'server.example.invalid'),
  'net (IP-Adresse)': () => net.connect(993, '192.0.2.1'),
  tls: () => tls.connect({ host: 'server.example.invalid', port: 993 }),
  http: () => http.get('http://server.example.invalid/'),
  https: () => https.get('https://server.example.invalid/'),
})) test(`abgebrochen statt verbunden: ${name}`, async () => { assert.equal((await fehlerVon(auf)).code, GESPERRT.code); });

test('abgebrochen statt verbunden: fetch', async () => {
  const e = await fetch('https://server.example.invalid/').then(() => null, x => x);
  assert.equal((e?.cause ?? e)?.code, GESPERRT.code);
});

test('der eigene Rechner bleibt erreichbar (Testserver)', async (t) => {
  const s = http.createServer((_q, r) => r.end('ok'));
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  t.after(() => s.close());
  for (const host of ['127.0.0.1', 'localhost']) assert.equal(await (await fetch(`http://${host}:${s.address().port}/`)).text(), 'ok');
});

test('Postfach: ohne Ersatz kein Aufruf beim Mailserver, erfundenes Konto auch ohne Sperre nicht', async () => {
  await assert.rejects(entwurfAblegen({ benutzer: 'laden@teppich.invalid', passwort: 'x' }, Buffer.from('x')), /Erfundenes Konto/);
  for (const benutzer of ['a@example.com', 'a@b.example.org', 'a@b.test']) await assert.rejects(entwurfAblegen({ benutzer, passwort: 'x' }, Buffer.from('x')), /Erfundenes Konto/);
});

test('der Starter der Testskripte gibt die Sperre an Test- und Kindprozesse weiter', () => {
  const env = { ...process.env }; delete env.NODE_OPTIONS; delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/test-temp.mjs', import.meta.url)), '--test', fileURLToPath(new URL('../fixtures/kein-netz-kind.mjs', import.meta.url))], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
