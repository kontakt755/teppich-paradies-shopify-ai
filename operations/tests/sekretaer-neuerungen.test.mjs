import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NEUERUNGEN, erkenneBefehl, antwortAufBefehl, neuerungenTakt, gemeldetPfad } from '../lib/sekretaer-neuerungen.mjs';
import { telegramPfad } from '../lib/sekretaer.mjs';
import { istFesterBefehl } from '../lib/sekretaer-fragen.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'neu-'));

test('Neuerungen: eindeutige ids, Datum, kein Satz zu lang', () => {
  assert.equal(new Set(NEUERUNGEN.map(e => e.id)).size, NEUERUNGEN.length);
  for (const e of NEUERUNGEN) { assert.match(e.datum, /^\d{4}-\d{2}-\d{2}$/); assert.ok(e.text.length <= 200, e.id); }
});

test('Befehle: Hilfe und Was ist neu, sonst nichts; zaehlen als fester Befehl', () => {
  for (const t of ['Hilfe', 'Was kannst du?', 'was kannst du alles', '/start', '/help']) assert.equal(erkenneBefehl(t), 'hilfe', t);
  for (const t of ['Was ist neu?', 'Neuerungen', 'was gibts neues']) assert.equal(erkenneBefehl(t), 'neu', t);
  for (const t of ['Was ist mit #1268?', '1 ja', 'Hilfe bei Bestellung 12']) assert.equal(erkenneBefehl(t), null, t);
  assert.equal(istFesterBefehl('Was kannst du?'), true);
  assert.match(antwortAufBefehl('hilfe'), /^Das kann ich/);
  assert.match(antwortAufBefehl('neu'), /^Neu beim Sekretär/);
});

test('Takt: einmal melden, nur 8-20 Uhr, nur mit echtem Zugang', async () => {
  const privat = temp();
  const gesendet = [];
  const senden = async t => gesendet.push(t);
  assert.equal((await neuerungenTakt({ privat, jetzt: new Date(2026, 11, 7, 10), senden })).gemeldet, 0, 'ohne Zugangsdatei nie');
  fs.mkdirSync(path.dirname(telegramPfad(privat)), { recursive: true });
  fs.writeFileSync(telegramPfad(privat), '{}');
  assert.equal((await neuerungenTakt({ privat, jetzt: new Date(2026, 11, 7, 7), senden })).gemeldet, 0, 'nachts nie');
  assert.equal((await neuerungenTakt({ privat, jetzt: new Date(2026, 11, 7, 10), senden })).gemeldet, NEUERUNGEN.length);
  assert.match(gesendet[0], /^Neu beim Sekretär \(\d+\)/);
  assert.equal((await neuerungenTakt({ privat, jetzt: new Date(2026, 11, 7, 11), senden })).gemeldet, 0, 'nie doppelt');
  assert.equal(JSON.parse(fs.readFileSync(gemeldetPfad(privat), 'utf8')).ids.length, NEUERUNGEN.length);
});

test('Abholer: „Was kannst du?“ beantwortet ohne KI', async () => {
  const privat = temp();
  const gesendet = [];
  const holen = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: [{ update_id: 1, message: { message_id: 5, chat: { id: 42 }, text: 'Was kannst du?' } }] }) });
  const r = await auszugAbholen({ privat, iban: 'DE00', holen, senden: async x => gesendet.push(x.text), telegram: { ok: true, token: 't', chatId: '42' }, lernTakt: async () => ({}), bestell: null });
  assert.equal(r.hilfe, 1);
  assert.equal(r.fragen, undefined);
  assert.match(gesendet[0], /^Das kann ich/);
});
