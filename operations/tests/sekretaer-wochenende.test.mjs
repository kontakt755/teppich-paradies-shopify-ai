// „Was Schoenes planen“ (operations/lib/sekretaer-wochenende.mjs) - erfundene Daten, Wetter als Attrappe.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { erkenneWochenende, fuehreWochenendeAus, wochenendTakt, wochenendTage, wetterLesen, waehle, leseWochenende, wochenendePfad, wocheVon } from '../lib/sekretaer-wochenende.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';

const ordner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sek-wochenende-'));
const DO = new Date(2026, 11, 10, 13, 0); // Donnerstag 10.12.2026
const WETTER = { '2026-12-12': { code: 1, max: 4, regen: 10 }, '2026-12-13': { code: 61, max: 3, regen: 80 } };
const wetterHolen = async () => WETTER;
const ohneWetter = async () => { throw new Error('offline'); };

test('Erkennen: Vorschlag, Sofa, an/aus, eigene Ideen; Alltagssaetze bleiben frei', () => {
  for (const t of ['Wochenende', 'Was Schönes planen?', 'Andere Idee', 'Was machen wir am Wochenende?']) assert.deepEqual(erkenneWochenende(t), { befehl: 'vorschlag' }, t);
  assert.deepEqual(erkenneWochenende('Diesmal Sofa'), { befehl: 'sofa' });
  assert.deepEqual(erkenneWochenende('Wochenendplan aus'), { befehl: 'aus' });
  assert.deepEqual(erkenneWochenende('Ausflugsidee: Bowling (drinnen)'), { befehl: 'idee', text: 'Bowling', art: 'drinnen' });
  assert.deepEqual(erkenneWochenende('Ausflugsidee: Liepnitzsee baden'), { befehl: 'idee', text: 'Liepnitzsee baden', art: 'draussen' });
  assert.deepEqual(erkenneWochenende('Ausflugsidee 3 löschen'), { befehl: 'loeschen', nr: 3 });
  for (const t of ['Am Wochenende ist der Laden zu', 'Notiz: Wochenende', 'Blumen', 'M3 ja']) assert.equal(erkenneWochenende(t), null, t);
});

test('Tage und Wetter: Do -> Sa+So, Sa -> Sa+So, So -> nur So; Open-Meteo lesen', () => {
  const t = d => wochenendTage(d).map(x => x.getDate());
  assert.deepEqual(t(DO), [12, 13]);
  assert.deepEqual(t(new Date(2026, 11, 12, 9)), [12, 13]);
  assert.deepEqual(t(new Date(2026, 11, 13, 9)), [13]);
  assert.deepEqual(wetterLesen({ daily: { time: ['2026-12-12'], weather_code: [3], temperature_2m_max: [5.4], precipitation_probability_max: [30] } }), { '2026-12-12': { code: 3, max: 5.4, regen: 30 } });
  assert.equal(wetterLesen({}), null);
});

test('Auswahl: draussen bei gutem Wetter, drinnen bei Regen, nie zweimal dieselbe, zuletzt Gezeigtes zuletzt', () => {
  const d = leseWochenende(ordner());
  const plan = waehle(d, wochenendTage(DO), WETTER, () => 0);
  assert.equal(plan[0].idee.art, 'draussen');
  assert.equal(plan[1].idee.art, 'drinnen');
  d.zuletzt = [plan[0].idee.nr];
  assert.notEqual(waehle(d, wochenendTage(DO), WETTER, () => 0)[0].idee.nr, plan[0].idee.nr);
});

test('Vorschlag: Wetter, WhatsApp-Text, andere Idee wechselt, ohne Wetter je drinnen und draussen; privat 600', async () => {
  const p = ordner();
  const a = await fuehreWochenendeAus(p, { befehl: 'vorschlag' }, { jetzt: DO, wetterHolen, zufall: () => 0 });
  assert.match(a, /^Was Schönes am Wochenende\?\nSa 12\.12\.: 4 °C, sonnig → /);
  assert.match(a, /So 13\.12\.: 3 °C, Regen \(Regen 80 %\) → /);
  assert.match(a, /Zum Weiterleiten an deine Frau.*\nHast du Lust, am Samstag .*\? Oder lieber am Sonntag .*\? Würde mich freuen\./);
  const b = await fuehreWochenendeAus(p, { befehl: 'vorschlag' }, { jetzt: DO, wetterHolen, zufall: () => 0 });
  assert.notEqual(a.split('\n')[1], b.split('\n')[1], 'andere Idee');
  const c = await fuehreWochenendeAus(p, { befehl: 'vorschlag' }, { jetzt: DO, wetterHolen: ohneWetter, zufall: () => 0 });
  assert.match(c, /Wetter gerade nicht abrufbar/);
  assert.equal((fs.statSync(wochenendePfad(p)).mode & 0o777).toString(8), '600');
  assert.match(await fuehreWochenendeAus(p, { befehl: 'idee', text: 'Bowling', art: 'drinnen' }, { jetzt: DO }), /Ausflugsidee 12 gemerkt \(drinnen\)/);
  assert.match(await fuehreWochenendeAus(p, { befehl: 'ideen' }, { jetzt: DO }), /12\. Bowling \(drinnen\)/);
  assert.match(await fuehreWochenendeAus(p, { befehl: 'loeschen', nr: 1 }, { jetzt: DO }), /gelöscht/);
});

test('Takt: nur Donnerstag 12-18 Uhr, einmal je Woche, Sofa und aus halten still, Fehler wird wiederholt', async () => {
  const p = ordner();
  const raus = [];
  const senden = async t => { raus.push(t); };
  assert.equal((await wochenendTakt({ privat: p, senden, jetzt: new Date(2026, 11, 9, 13), wetterHolen })).gemeldet, 0, 'Mittwoch');
  assert.equal((await wochenendTakt({ privat: p, senden, jetzt: new Date(2026, 11, 10, 11), wetterHolen })).gemeldet, 0, 'vor 12 Uhr');
  assert.match((await wochenendTakt({ privat: p, senden: async () => { throw new Error('Telegram weg'); }, jetzt: DO, wetterHolen })).fehler, /Telegram weg/);
  assert.equal((await wochenendTakt({ privat: p, senden, jetzt: DO, wetterHolen })).gemeldet, 1);
  assert.equal((await wochenendTakt({ privat: p, senden, jetzt: new Date(2026, 11, 10, 15), wetterHolen })).gemeldet, 0, 'einmal je Woche');
  assert.equal(leseWochenende(p).gemeldetWoche, wocheVon(DO));
  await fuehreWochenendeAus(p, { befehl: 'sofa' }, { jetzt: new Date(2026, 11, 14, 9) });
  assert.equal((await wochenendTakt({ privat: p, senden, jetzt: new Date(2026, 11, 17, 13), wetterHolen })).gemeldet, 0, 'Sofa-Woche');
  await fuehreWochenendeAus(p, { befehl: 'aus' }, { jetzt: DO });
  assert.equal((await wochenendTakt({ privat: p, senden, jetzt: new Date(2026, 11, 24, 13), wetterHolen })).gemeldet, 0, 'aus');
  assert.equal(raus.length, 1);
});

test('Abholer: „Wochenende“ und „Diesmal Sofa“ ohne KI', async () => {
  const p = ordner();
  const updates = [
    { update_id: 1, message: { message_id: 10, chat: { id: 4711 }, text: 'Wochenende' } },
    { update_id: 2, message: { message_id: 11, chat: { id: 4711 }, text: 'Diesmal Sofa' } },
  ];
  const holen = async (url, opt = {}) => ({ ok: true, status: 200, json: async () => ({ ok: true, result: url.endsWith('/getUpdates') ? updates.filter(u => u.update_id >= JSON.parse(opt.body).offset) : true }) });
  const gesendet = [];
  let gestartet = 0;
  const r = await auszugAbholen({
    privat: p, iban: 'DE00', holen, senden: async m => { gesendet.push(m.text); }, telegram: { ok: true, token: '1:x', chatId: '4711' },
    jetzt: () => DO, bestell: null, fragenStarten: () => { gestartet += 1; }, nebentakte: false,
  });
  assert.equal(r.wochenende, 2);
  assert.equal(gestartet, 0);
  assert.match(gesendet[0], /^Was Schönes am Wochenende\?/);
  assert.match(gesendet[1], /diese Woche Sofa/);
});
