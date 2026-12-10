// Mails des Sekretaers im Dashboard-Dienst (operations/lib/sekretaer-mail.mjs) - nur erfundene Daten.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { legeVorschlagAn, merkeMailEntscheidung } from '../../../operations/lib/sekretaer-mail.mjs';

const TEXT = 'Guten Tag Frau Kundin,\n\nIhre Ware ist da.\n\nMit freundlichen Grüßen\nTeppich Paradies';

function umgebung() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-sek-mail-'));
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'nachfassen'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer/telegram.json'), JSON.stringify({ token: '123456:test-token', chatId: '4242' }), { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'nachfassen/postfach.json'), JSON.stringify({ host: 'smtp.example.invalid', port: 465, benutzer: 'test', passwort: 'test-passwort', absender: 'kontakt@teppich-paradies.net' }), { mode: 0o600 });
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', shopifyZugang: async () => { throw new Error('Shopify darf nicht aufgerufen werden'); } });
  legeVorschlagAn(dir, { an: 'kundin@kunde.example.invalid', anzeige: 'Kundin · kunde.example.invalid', betreff: 'Ihre Bestellung #1285', text: TEXT, ziel: 'bestellung:1285', quelle: 'bestellung' });
  return { dir, api };
}

test('Dienst: „M1 ja“ sendet genau einmal aus dem Firmenpostfach und meldet per Telegram', async () => {
  const u = umgebung();
  merkeMailEntscheidung(u.dir, { nr: 1, aktion: 'ja', herkunft: 'tg1' });
  const mails = []; const tg = [];
  const r = await u.api.mailsNachziehen({ senden: async m => { tg.push(m); }, mailSenden: async (zugang, mail) => { mails.push({ zugang, mail }); } });
  assert.deepEqual([r.entscheidungen, r.gemeldet, r.offen], [1, 1, 0]);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].zugang.host, 'smtp.example.invalid');
  assert.deepEqual([mails[0].mail.an, mails[0].mail.betreff, mails[0].mail.von.adresse], [['kundin@kunde.example.invalid'], 'Ihre Bestellung #1285', 'kontakt@teppich-paradies.net']);
  assert.match(tg[0].text, /^✓ M1: gesendet an Kundin/);
  assert.match(merkeMailEntscheidung(u.dir, { nr: 1, aktion: 'ja', herkunft: 'tg2' }).text, /schon gesendet/);
  await u.api.mailsNachziehen({ senden: async m => { tg.push(m); }, mailSenden: async (zugang, mail) => { mails.push({ zugang, mail }); } });
  assert.equal(mails.length, 1);
  assert.equal(tg.length, 1);
});

test('Dienst: faellt Telegram aus, kommt die Rueckmeldung im naechsten Lauf - gesendet wird nur einmal', async () => {
  const u = umgebung();
  merkeMailEntscheidung(u.dir, { nr: 1, aktion: 'ja', herkunft: 'tg1' });
  let n = 0;
  const r1 = await u.api.mailsNachziehen({ senden: async () => { throw new Error('Telegram nicht erreichbar'); }, mailSenden: async () => { n += 1; } });
  assert.deepEqual([r1.entscheidungen, r1.gemeldet, r1.offen, n], [1, 0, 1, 1]);
  const tg = [];
  const r2 = await u.api.mailsNachziehen({ senden: async m => { tg.push(m); }, mailSenden: async () => { n += 1; } });
  assert.deepEqual([r2.entscheidungen, r2.gemeldet, r2.offen, n], [0, 1, 0, 1]);
  assert.match(tg[0].text, /M1: gesendet/);
});
