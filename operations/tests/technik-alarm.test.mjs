import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  technikAlarm, alarmText, leseAlarmKonfig, imFenster, istTechnikStoerung, alarmKonfigPfad, alarmZustandPfad, WICHTIGE_DIENSTE,
} from '../lib/technik-alarm.mjs';
import { technikAlarmLauf } from '../scripts/sekretaer.mjs';
import { STATUS_DATEIEN } from '../lib/routinen.mjs';

// Nur synthetische Daten; es wird nie gesendet (melde/holen sind Attrappen).
// Mittwoch, 02.12.2026: 09:00 Berlin = 08:00 UTC.
const MI = (stunde, min = 0) => new Date(Date.UTC(2026, 11, 2, stunde - 1, min));
const SA = stunde => new Date(Date.UTC(2026, 11, 5, stunde - 1));
const DO = stunde => new Date(Date.UTC(2026, 11, 3, stunde - 1));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-technik-alarm-'));
const sync = (ok, seit, art = 'alt') => ({ id: 'daten-gesundheit', titel: 'Datenstand des Sync-Dienstes', ok, art: ok ? null : art, seit, stumm: false });

test('jeder wichtige Dienst ist eine bekannte Status-id', () => {
  const ids = new Set(STATUS_DATEIEN.map(s => s.id));
  for (const id of Object.keys(WICHTIGE_DIENSTE)) assert.ok(ids.has(id), id);
});

test('technisch: nur wichtige Dienste; Musterautomatik "aus" oder "unklar" ist keine Technikstörung', () => {
  assert.equal(istTechnikStoerung(sync(false, MI(8).toISOString())), true);
  assert.equal(istTechnikStoerung({ id: 'gel-diesel', ok: false, art: 'netz' }), false, 'nicht wichtig');
  assert.equal(istTechnikStoerung({ id: 'muster-versand', ok: false, art: 'aus' }), false);
  assert.equal(istTechnikStoerung({ id: 'muster-versand', ok: false, art: 'unklar' }), false);
  assert.equal(istTechnikStoerung({ id: 'muster-versand', ok: false, art: 'steht' }), true);
  assert.equal(istTechnikStoerung({ id: 'dienst-sicherung', ok: true, stumm: true }), true, 'stumm zählt');
});

test('Alarm erst nach 3 Stunden, genau einmal, dann Entwarnung', () => {
  const beginn = MI(9).toISOString();
  const r1 = technikAlarm({ dienste: [sync(false, beginn)], zustand: {}, jetzt: MI(11, 20) });
  assert.equal(r1.senden, false, 'nach 2 Std. 20 noch nicht');
  const r2 = technikAlarm({ dienste: [sync(false, beginn)], zustand: r1.zustand, jetzt: MI(12, 20) });
  assert.equal(r2.senden, true);
  assert.deepEqual(r2.zeilen, ['- gestört seit 3 Std.: Datenstand des Sync-Dienstes (alt)']);
  const r3 = technikAlarm({ dienste: [sync(false, beginn)], zustand: r2.nachSenden, jetzt: MI(13, 20) });
  assert.equal(r3.senden, false, 'einmal je Störung');
  const r4 = technikAlarm({ dienste: [sync(true, MI(13, 30).toISOString())], zustand: r3.zustand, jetzt: MI(14, 20) });
  assert.equal(r4.senden, true);
  assert.deepEqual(r4.zeilen, ['- wieder in Ordnung: Datenstand des Sync-Dienstes (war 5 Std. gestört)']);
  assert.deepEqual(r4.nachSenden, { stoerungen: {}, entwarnungen: [] });
});

test('kurze Störung unter 3 Stunden: weder Alarm noch Entwarnung', () => {
  const r1 = technikAlarm({ dienste: [sync(false, MI(9).toISOString())], zustand: {}, jetzt: MI(10, 20) });
  const r2 = technikAlarm({ dienste: [sync(true, MI(10, 30).toISOString())], zustand: r1.zustand, jetzt: MI(11, 20) });
  assert.equal(r2.senden, false);
  assert.deepEqual(r2.zustand, { stoerungen: {}, entwarnungen: [] });
});

test('stumm: Frist zählt ab dem ersten Lauf, der es sah', () => {
  const stumm = { id: 'dienst-sicherung', titel: 'Datensicherung (täglich)', ok: true, stumm: true, seit: MI(1).toISOString() };
  const r1 = technikAlarm({ dienste: [stumm], zustand: {}, jetzt: MI(9, 20) });
  assert.equal(r1.senden, false, 'Status-seit eines ok-Standes ist nicht der Störungsbeginn');
  const r2 = technikAlarm({ dienste: [stumm], zustand: r1.zustand, jetzt: MI(12, 20) });
  assert.deepEqual(r2.zeilen, ['- gestört seit 3 Std.: Datensicherung (täglich) (stumm)']);
});

test('nachts und an Schließtagen gesammelt, am nächsten Morgen gesendet (auch eine nachts beendete Störung)', () => {
  const nacht = MI(22).toISOString();
  const r1 = technikAlarm({ dienste: [sync(false, nacht)], zustand: {}, jetzt: DO(2, 20) });
  assert.equal(r1.senden, false, 'nachts nicht');
  assert.ok(r1.zustand.stoerungen['daten-gesundheit'].faellig, 'Frist erreicht und gemerkt');
  const r2 = technikAlarm({ dienste: [sync(true, DO(5).toISOString())], zustand: r1.zustand, jetzt: DO(6, 20) });
  assert.equal(r2.senden, false, 'vor 8 Uhr nicht');
  const r3 = technikAlarm({ dienste: [sync(true, DO(5).toISOString())], zustand: r2.zustand, jetzt: DO(8, 20) });
  assert.equal(r3.senden, true);
  assert.deepEqual(r3.zeilen, ['- wieder in Ordnung: Datenstand des Sync-Dienstes (war 8 Std. gestört)']);
  assert.equal(imFenster(SA(10)), false, 'Samstag ist laut ladentage.mjs geschlossen');
  assert.equal(imFenster(new Date('2026-12-24T09:00:00Z')), false, 'Heiligabend geschlossen');
  assert.equal(imFenster(MI(19)), false);
  assert.equal(imFenster(MI(8)), true);
});

test('Text: nur Titel, Art und Dauer', () => {
  const text = alarmText(['- gestört seit 4 Std.: Sync (alt)'], MI(12));
  assert.match(text, /^Technik-Alarm 02\.12\.: Dienst gestört/);
  const kaputt = technikAlarm({ dienste: [{ ...sync(false, MI(1).toISOString()), art: 'Fehler: kunde@example.com', meldung: 'Geheim' }], jetzt: MI(12) });
  assert.ok(!kaputt.zeilen.join('').includes('example.com'), 'freie Texte nie im Alarm');
});

test('Empfänger: Voreinstellung Mac, ein Wert genügt, Kaputtes fällt auf die Voreinstellung zurück', () => {
  const privat = tmp();
  assert.deepEqual(leseAlarmKonfig(privat), { empfaenger: 'mac' });
  fs.mkdirSync(path.dirname(alarmKonfigPfad(privat)), { recursive: true });
  fs.writeFileSync(alarmKonfigPfad(privat), '{"empfaenger":"inhaber"}');
  assert.deepEqual(leseAlarmKonfig(privat), { empfaenger: 'inhaber' });
  fs.writeFileSync(alarmKonfigPfad(privat), '{"empfaenger":"telegram","chatId":"-100123"}');
  assert.deepEqual(leseAlarmKonfig(privat), { empfaenger: 'telegram', chatId: '-100123' });
  fs.writeFileSync(alarmKonfigPfad(privat), '{"empfaenger":"telegram"}');
  assert.equal(leseAlarmKonfig(privat).empfaenger, 'mac');
  fs.writeFileSync(alarmKonfigPfad(privat), 'kaputt');
  assert.equal(leseAlarmKonfig(privat).empfaenger, 'mac');
  assert.ok(leseAlarmKonfig(privat).hinweis);
});

test('Lauf: Mac-Mitteilung statt Telegram, Zustand erst nach dem Senden gemeldet, nie echtes Netz', async () => {
  const privat = tmp();
  const meldungen = [];
  const netz = async () => { throw new Error('darf nicht senden'); };
  const deps = { privat, dienste: [sync(false, MI(8).toISOString())], trocken: false, melde: (...m) => meldungen.push(m), holen: netz, aus: () => {}, fehler: () => {} };
  assert.equal(await technikAlarmLauf({ ...deps, jetzt: MI(9, 20) }), 'nichts');
  assert.equal(await technikAlarmLauf({ ...deps, jetzt: MI(11, 20) }), 'gesendet');
  assert.deepEqual(meldungen, [['Technik-Alarm', 'gestört seit 3 Std.: Datenstand des Sync-Dienstes (alt)']]);
  assert.ok(JSON.parse(fs.readFileSync(alarmZustandPfad(privat), 'utf8')).stoerungen['daten-gesundheit'].gemeldet);
  assert.equal(await technikAlarmLauf({ ...deps, jetzt: MI(12, 20) }), 'nichts', 'kein zweites Mal');
  assert.equal(await technikAlarmLauf({ ...deps, trocken: true, jetzt: MI(13, 20) }), 'nichts');
});

test('Lauf: Telegram-Empfänger; misslingt das Senden, versucht es der nächste Lauf erneut', async () => {
  const privat = tmp();
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(alarmKonfigPfad(privat), '{"empfaenger":"telegram","chatId":"4242"}');
  fs.writeFileSync(path.join(privat, 'sekretaer', 'telegram.json'), JSON.stringify({ token: '1:geheim', chatId: '1111' }), { mode: 0o600 });
  const gesendet = [];
  let klappt = false;
  const holen = async (url, opt) => {
    if (!klappt) throw new Error('offline');
    gesendet.push(JSON.parse(opt.body));
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const fehler = [];
  const deps = { privat, dienste: [sync(false, MI(8).toISOString())], trocken: false, melde: () => { throw new Error('kein Mac'); }, holen, aus: () => {}, fehler: t => fehler.push(t) };
  assert.equal(await technikAlarmLauf({ ...deps, jetzt: MI(11, 20) }), 'fehler');
  assert.match(fehler.join('\n'), /Senden fehlgeschlagen/);
  klappt = true;
  assert.equal(await technikAlarmLauf({ ...deps, jetzt: MI(12, 20) }), 'gesendet');
  assert.equal(gesendet.length, 1);
  assert.equal(gesendet[0].chat_id, '4242', 'an den eingestellten Chat, nicht den des Inhabers');
  fs.writeFileSync(alarmKonfigPfad(privat), '{"empfaenger":"aus"}');
  assert.equal(await technikAlarmLauf({ ...deps, jetzt: MI(13, 20) }), 'aus');
});
