import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { durchgang, eigeneNummern, entwerfe, leseZustand, zustandPfad, RUHE_MS, HOECHSTALTER_MS } from '../lib/whatsapp-antworten.mjs';
import worker from '../whatsapp-eingang/worker.mjs';

const SECRET = 'geheim';
const KUNDE = '4915100000001';
const KETTLER = '4915100000002';
const T0 = Date.parse('2026-12-16T10:00:00Z');
const roh = (von, text, id, zeit = T0) => JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: {
  metadata: { phone_number_id: '1' }, contacts: [{ wa_id: von, profile: { name: 'Max Muster' } }],
  messages: [{ id, from: von, timestamp: String(zeit / 1000), type: 'text', text: { body: text } }] } }] }] });
const ev = (id, r) => ({ id, roh: r, signatur: 'sha256=' + crypto.createHmac('sha256', SECRET).update(r).digest('hex') });
const zugang = { token: 't', appSecret: SECRET, phoneNumberId: '1', eingang: { url: 'https://w.test', schluessel: 'k' } };
const ki = antwort => [['test', async () => JSON.stringify({ antwort })]];

function aufbau(ereignisse) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-wa-antworten-'));
  fs.mkdirSync(path.join(privat, 'lieferanten'));
  fs.writeFileSync(path.join(privat, 'lieferanten', 'stammdaten.json'), JSON.stringify({ absender: { kettelservice: { whatsapp: KETTLER } } }));
  let offen = ereignisse;
  const aufrufe = []; const meldungen = [];
  const fetchFn = async (url, init) => {
    const pfad = new URL(url).pathname;
    aufrufe.push({ pfad, body: init.body ? JSON.parse(init.body) : null });
    let daten = {};
    if (pfad === '/kunden') daten = { ereignisse: offen };
    if (pfad === '/kunden-quittieren') offen = [];
    if (pfad === '/link') daten = { pfad: '/a/abc' };
    return new Response(JSON.stringify(daten));
  };
  const lauf = (jetzt, extra = {}) => durchgang({ privat, zugang, fetchFn, ki: ki('Guten Tag, gern.'), melde: async m => { meldungen.push(m); }, log: () => {}, jetzt, ...extra });
  return { privat, aufrufe, meldungen, lauf };
}

test('Vorschlag erst nach einer Minute Ruhe, genau einmal, Hinweis ohne Name, Nummer und Text', async () => {
  const a = aufbau([ev(1, roh(KUNDE, 'Koennen Sie 25 qm verlegen?', 'm1'))]);
  assert.equal(await a.lauf(T0 + 5_000), 0);
  assert.equal(await a.lauf(T0 + RUHE_MS + 1), 1);
  assert.equal(await a.lauf(T0 + 5 * RUHE_MS), 0);
  assert.equal(a.meldungen.length, 1);
  assert.deepEqual(a.meldungen[0], { text: 'Neue WhatsApp auf der 0176. Die Antwort ist vorbereitet.', url: 'https://w.test/a/abc' });
  assert.deepEqual(a.aufrufe.find(x => x.pfad === '/link').body, { an: KUNDE, text: 'Guten Tag, gern.' });
  assert.equal(fs.statSync(zustandPfad(a.privat)).mode & 0o077, 0);
});

test('Eigene Nummern, Rueckstau und falsche Signatur loesen nichts aus', async () => {
  const falsch = { ...ev(3, roh(KUNDE, 'x', 'm3')), signatur: 'sha256=' + '0'.repeat(64) };
  const a = aufbau([ev(1, roh(KETTLER, 'ist fertig', 'm1')), ev(2, roh(KUNDE, 'alt', 'm2', T0 - HOECHSTALTER_MS - 60_000)), falsch]);
  assert.equal(await a.lauf(T0 + 2 * RUHE_MS), 0);
  assert.equal(a.meldungen.length, 0);
  assert.equal(leseZustand(zustandPfad(a.privat)).chats[KETTLER], undefined);
});

test('Keine Antwort noetig: kein Hinweis', async () => {
  const a = aufbau([ev(1, roh(KUNDE, 'Danke', 'm1'))]);
  assert.equal(await a.lauf(T0 + 2 * RUHE_MS, { ki: ki(null) }), 0);
  assert.equal(a.meldungen.length, 0);
});

test('KI scheitert dreimal: ein Hinweis ohne Link, danach Ruhe', async () => {
  const a = aufbau([ev(1, roh(KUNDE, 'Hallo', 'm1'))]);
  const kaputt = { ki: [['test', async () => { throw new Error('aus'); }]] };
  for (let i = 2; i < 8; i++) await a.lauf(T0 + i * RUHE_MS, kaputt);
  assert.equal(a.meldungen.length, 1);
  assert.equal(a.meldungen[0].url, undefined);
});

test('Rueckfall auf die zweite KI; Stammdaten-Nummern werden verschachtelt gefunden', async () => {
  const chat = { nachrichten: [{ zeit: T0, name: null, text: 'Hallo' }] };
  const e = await entwerfe(chat, { jetzt: T0, ki: [['a', async () => 'kein json'], ...ki('Hallo zurueck')] });
  assert.deepEqual(e, { ok: true, antwort: 'Hallo zurueck' });
  assert.deepEqual([...eigeneNummern({ abholer: { whatsapp: '+49 151 00000003' }, verkaeufer: [{ whatsapp: KETTLER }] })].sort(), [KETTLER, '4915100000003'].sort());
});

test('Worker: Link anlegen, Seite oeffnet WhatsApp mit Text, HTML wird maskiert, nach 48 h abgelaufen', async () => {
  let zeile = null;
  const DB = { prepare: sql => ({ bind: (...a) => ({
    run: async () => { if (/INSERT INTO links/.test(sql)) zeile = { token: a[0], an: a[1], text: a[2], erstellt: a[3] }; },
    first: async () => (zeile && zeile.token === a[0] ? zeile : null) }) }) };
  const env = { ABHOL_SCHLUESSEL: 'ak', DB };
  const r = await worker.fetch(new Request('https://w/link', { method: 'POST', headers: { authorization: 'Bearer ak' }, body: JSON.stringify({ an: KUNDE, text: 'Hallo <b>"Sie"</b> & Grüße' }) }), env);
  const { pfad } = await r.json();
  assert.match(pfad, /^\/a\/[0-9a-f]{48}$/);
  const html = await (await worker.fetch(new Request('https://w' + pfad), env)).text();
  assert.ok(html.includes(`https://wa.me/${KUNDE}?text=Hallo%20`));
  assert.ok(html.includes('whatsapp-smb://send?phone='));
  assert.ok(!html.includes('<b>'));
  zeile.erstellt -= 49 * 3600_000;
  assert.equal((await worker.fetch(new Request('https://w' + pfad), env)).status, 410);
  assert.equal((await worker.fetch(new Request('https://w/a/' + 'f'.repeat(48)), env)).status, 410);
});
