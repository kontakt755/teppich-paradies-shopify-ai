import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  technikAlarm, alarmText, macText, leseAlarmKonfig, imFenster, istTechnikStoerung, alarmKonfigPfad, alarmZustandPfad, WICHTIGE_DIENSTE,
} from '../lib/technik-alarm.mjs';
import { technikAlarmLauf, main } from '../scripts/sekretaer.mjs';
import { STATUS_DATEIEN, liesStatus } from '../lib/routinen.mjs';
import { mitteilung, MITTEILUNG_MAX } from '../lib/mac-mitteilung.mjs';

// Nur synthetische Daten; es wird nie gesendet (melde/holen sind Attrappen).
// Mittwoch, 02.12.2026: 09:00 Berlin = 08:00 UTC.
const MI = (stunde, min = 0) => new Date(Date.UTC(2026, 11, 2, stunde - 1, min));
const SA = stunde => new Date(Date.UTC(2026, 11, 5, stunde - 1));
const DO = stunde => new Date(Date.UTC(2026, 11, 3, stunde - 1));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-technik-alarm-'));
const sync = (ok, seit, art = 'alt') => ({ id: 'daten-gesundheit', titel: 'Datenstand des Sync-Dienstes', ok, art: ok ? null : art, seit, letzterErfolg: ok ? seit : null, stumm: false });
const alarmEin = (privat, konfig) => { fs.mkdirSync(path.dirname(alarmKonfigPfad(privat)), { recursive: true }); fs.writeFileSync(alarmKonfigPfad(privat), JSON.stringify(konfig)); };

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

test('Empfänger: Voreinstellung ist die Mac-Mitteilung (q-chat-17, 25.12.2026); Kaputtes ebenso, aber mit Hinweis', () => {
  const privat = tmp();
  assert.deepEqual(leseAlarmKonfig(privat), { empfaenger: 'mac', hinweis: null });
  fs.mkdirSync(path.dirname(alarmKonfigPfad(privat)), { recursive: true });
  for (const ein of [{ empfaenger: 'mac' }, { empfaenger: 'inhaber' }, { empfaenger: 'telegram', chatId: '-100123' }, { empfaenger: 'aus' }]) {
    fs.writeFileSync(alarmKonfigPfad(privat), JSON.stringify(ein));
    assert.deepEqual(leseAlarmKonfig(privat), ein);
  }
  for (const aus of ['Aus', ' AUS ']) {
    fs.writeFileSync(alarmKonfigPfad(privat), JSON.stringify({ empfaenger: aus }));
    assert.deepEqual(leseAlarmKonfig(privat), { empfaenger: 'aus' }, 'Schreibweise schaltet nicht ein');
  }
  for (const kaputt of ['{"empfaenger":"telegram"}', '{"empfaenger":"alle"}', 'kaputt', '{}']) {
    fs.writeFileSync(alarmKonfigPfad(privat), kaputt);
    const k = leseAlarmKonfig(privat);
    assert.equal(k.empfaenger, 'mac', kaputt);
    assert.ok(k.hinweis, kaputt);
  }
});

test('Lauf ohne technik-alarm.json: genau eine Mac-Mitteilung, kein Netz; der Status nennt nur "aus" und Kaputtes', async () => {
  const privat = tmp();
  const meldungen = [];
  const netz = async () => { throw new Error('darf nicht senden'); };
  const lauf = stunde => main([], {
    env: { TP_PRIVAT_DIR: privat, HOME: privat }, jetzt: MI(stunde, 20), aus: () => {}, fehler: () => {}, holen: netz,
    melde: (titel) => { if (titel === 'Technik-Alarm') meldungen.push(titel); return true; },
    quellen: { dienste: () => [sync(false, MI(8).toISOString())] }, abschnitte: {},
  });
  const status = () => liesStatus(privat, 'sekretaer').meldung;
  await lauf(12);
  await lauf(13);
  assert.deepEqual(meldungen, ['Technik-Alarm'], 'einmal je Störung');
  assert.doesNotMatch(status(), /Technik-Alarm/);
  alarmEin(privat, { empfaenger: 'alle' });
  await lauf(14);
  assert.match(status(), /Technik-Alarm: unbekannter Empfänger "alle", geht an mac/);
  // Ausdruecklich aus: nichts geht hinaus, auch nicht bei einer noch nicht gemeldeten Stoerung.
  fs.rmSync(alarmZustandPfad(privat));
  alarmEin(privat, { empfaenger: 'aus' });
  await lauf(15);
  assert.deepEqual(meldungen, ['Technik-Alarm']);
  assert.equal(fs.existsSync(alarmZustandPfad(privat)), false);
  assert.match(status(), /Technik-Alarm aus \(so eingestellt\)/);
});

test('mitteilung() sagt, ob macOS sie angenommen hat', () => {
  assert.equal(mitteilung('T', 'x', { ausfuehren: () => {} }), true);
  assert.equal(mitteilung('T', 'x', { ausfuehren: () => { throw new Error('keine Bildschirmsitzung'); } }), false);
});

test('Lauf: still gescheiterte Mac-Mitteilung gilt nicht als gemeldet, der nächste Lauf versucht es erneut', async () => {
  const privat = tmp();
  alarmEin(privat, { empfaenger: 'mac' });
  const fehler = [];
  const zustand = () => JSON.parse(fs.readFileSync(alarmZustandPfad(privat), 'utf8')).stoerungen['daten-gesundheit'];
  const deps = { privat, dienste: [sync(false, MI(8).toISOString())], trocken: false, holen: null, aus: () => {}, fehler: t => fehler.push(t) };
  const kaputt = (t, x) => mitteilung(t, x, { ausfuehren: () => { throw new Error('keine Bildschirmsitzung'); } });
  assert.equal(await technikAlarmLauf({ ...deps, melde: kaputt, jetzt: MI(11, 20) }), 'fehler');
  assert.equal(zustand().gemeldet, null);
  assert.ok(zustand().faellig);
  assert.match(fehler.join('\n'), /Mac-Mitteilung nicht zugestellt/);
  assert.equal(await technikAlarmLauf({ ...deps, melde: (t, x) => mitteilung(t, x, { ausfuehren: () => {} }), jetzt: MI(12, 20) }), 'gesendet');
  assert.ok(zustand().gemeldet);
});

test('Dienst fällt aus der Liste: keine Entwarnung und keine neue Meldung; erst ein echter Erfolg entwarnt', () => {
  const beginn = MI(8).toISOString();
  const r1 = technikAlarm({ dienste: [sync(false, beginn)], zustand: {}, jetzt: MI(11, 20) });
  assert.equal(r1.senden, true);
  // Plist geloescht oder umbenannt: routinenStand() ueberspringt den Dienst.
  const r2 = technikAlarm({ dienste: [], zustand: r1.nachSenden, jetzt: MI(12, 20) });
  assert.equal(r2.senden, false, r2.zeilen.join());
  // Wieder da und weiter gestoert: schon gemeldet.
  const r3 = technikAlarm({ dienste: [sync(false, beginn)], zustand: r2.zustand, jetzt: MI(13, 20) });
  assert.equal(r3.senden, false);
  // Statusdatei verloren (ok ohne jeden Erfolg) ist kein Beleg.
  const r4 = technikAlarm({ dienste: [{ ...sync(true, null), letzterErfolg: null }], zustand: r3.zustand, jetzt: MI(14, 20) });
  assert.equal(r4.senden, false);
  const r5 = technikAlarm({ dienste: [sync(true, MI(15).toISOString())], zustand: r4.zustand, jetzt: MI(15, 20) });
  assert.deepEqual(r5.zeilen, ['- wieder in Ordnung: Datenstand des Sync-Dienstes (war 7 Std. gestört)']);
});

test('Dienst fällt aus der Liste, bevor gemeldet wurde: am Morgen weder Alarm noch Entwarnung', () => {
  const r1 = technikAlarm({ dienste: [sync(false, MI(22).toISOString())], zustand: {}, jetzt: DO(2, 20) });
  assert.ok(r1.zustand.stoerungen['daten-gesundheit'].faellig);
  assert.equal(technikAlarm({ dienste: [], zustand: r1.zustand, jetzt: DO(8, 20) }).senden, false);
});

test('stummer Dienst, Plist neu eingespielt: nicht mehr stumm, aber ohne Erfolg keine Entwarnung', () => {
  const alterErfolg = new Date(Date.UTC(2026, 10, 28)).toISOString();
  const dienst = (stumm, letzterErfolg = alterErfolg) => ({ id: 'dienst-sicherung', titel: 'Datensicherung (täglich)', ok: true, art: null, seit: alterErfolg, letzterErfolg, stumm });
  const r1 = technikAlarm({ dienste: [dienst(true)], zustand: {}, jetzt: MI(8, 20) });
  const r2 = technikAlarm({ dienste: [dienst(true)], zustand: r1.zustand, jetzt: MI(11, 20) });
  assert.equal(r2.senden, true);
  const r3 = technikAlarm({ dienste: [dienst(false)], zustand: r2.nachSenden, jetzt: MI(12, 20) });
  assert.equal(r3.senden, false, r3.zeilen.join());
  const r4 = technikAlarm({ dienste: [dienst(false, MI(13).toISOString())], zustand: r3.zustand, jetzt: MI(13, 20) });
  assert.match(r4.zeilen.join(), /wieder in Ordnung: Datensicherung/);
});

test('Nachsenden bei Abwesenheit ist ein wichtiger Dienst (betrifft Bestellungen)', () => {
  assert.equal(istTechnikStoerung({ id: 'dienst-abwesenheit', ok: false, art: 'exit' }), true);
  assert.equal(istTechnikStoerung({ id: 'dienst-abwesenheit', ok: true, stumm: true }), true);
});

test('Lauf: Mac-Mitteilung statt Telegram, Zustand erst nach dem Senden gemeldet, nie echtes Netz', async () => {
  const privat = tmp();
  alarmEin(privat, { empfaenger: 'mac' });
  const meldungen = [];
  const netz = async () => { throw new Error('darf nicht senden'); };
  const deps = { privat, dienste: [sync(false, MI(8).toISOString())], trocken: false, melde: (...m) => { meldungen.push(m); return true; }, holen: netz, aus: () => {}, fehler: () => {} };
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

test('Mac-Mitteilung bei vielen Ausfällen: Anzahl zuerst, ganze Namen, Rest gezählt - nichts wird abgeschnitten', async () => {
  const privat = tmp();
  const ids = Object.keys(WICHTIGE_DIENSTE).filter(id => id !== 'muster-versand').slice(0, 6);
  const dienste = ids.map((id, i) => ({ ...sync(false, MI(8).toISOString(), 'exit'), id, titel: `Dienst ${i + 1} mit einem recht langen Titel im Control Center` }));
  const texte = [];
  const melde = (t, x) => mitteilung(t, x, { ausfuehren: (_b, args) => texte.push(args.at(-1)) });
  assert.equal(await technikAlarmLauf({ privat, dienste, trocken: false, melde, holen: null, aus: () => {}, fehler: () => {}, jetzt: MI(12, 20) }), 'gesendet');
  assert.equal(texte.length, 1);
  assert.match(texte[0], /^6 Dienste gestört \(Details: Control Center\): Dienst 1 /);
  assert.ok(texte[0].length <= MITTEILUNG_MAX);
  const genannt = (texte[0].match(/Center \(exit\)/g) || []).length;
  assert.equal(genannt + Number(texte[0].match(/; \+(\d+) weitere$/)[1]), 6, texte[0]);
  assert.equal(macText(['- gestört seit 3 Std.: A (alt)', '- wieder in Ordnung: B (war 4 Std. gestört)']), '1 Dienst gestört, 1 wieder in Ordnung (Details: Control Center): A (alt)');
  assert.equal(macText(['- wieder in Ordnung: A', '- wieder in Ordnung: B']), '2 wieder in Ordnung (Details: Control Center): A; B');
});
