import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planeVersand, kettelWhatsappLauf, gesendetPfad, heuteBerlin, uhrzeitBerlin } from '../scripts/kettel-whatsapp.mjs';
import { e164, sendeVorlage, leseZugang } from '../lib/whatsapp-api.mjs';

const V = name => ({ name, params: ['a', 'b'] });
const kandidat = (tag, mehr = {}) => ({
  orderId: 'gid://1', name: '#1001', abholTag: tag,
  abholer: { nummer: '0151 00000001', vorlage: V('kettel_abholen') },
  kettler: { nummer: '0151 00000002', vorlage: V('kettel_auftrag'), fehlt: [] }, ...mehr,
});

test('Plan: einmal je Auftrag und Abholtag, nie fuer vergangene Tage', () => {
  const p = planeVersand([kandidat('2026-12-10')], {}, '2026-12-08');
  assert.deepEqual(p.senden.map(s => s.schluessel), ['gid://1|2026-12-10|abholer', 'gid://1|2026-12-10|kettler']);
  assert.equal(planeVersand([kandidat('2026-12-07')], {}, '2026-12-08').senden.length, 0);
  const schon = { 'gid://1|2026-12-10|abholer': '2026-12-08T08:00:00Z', 'gid://1|2026-12-10|kettler': '2026-12-08T08:00:00Z' };
  assert.equal(planeVersand([kandidat('2026-12-10')], schon, '2026-12-09').senden.length, 0);
  // Neue AB mit anderem Tag: geht neu raus.
  assert.equal(planeVersand([kandidat('2026-12-11')], schon, '2026-12-09').senden.length, 2);
});

test('Plan: Erinnerung am Abholtag nur an den Abholer und nur einmal', () => {
  const schon = { 'gid://1|2026-12-10|abholer': '2026-12-08T08:00:00Z', 'gid://1|2026-12-10|kettler': '2026-12-08T08:00:00Z' };
  const p = planeVersand([kandidat('2026-12-10')], schon, '2026-12-10');
  assert.deepEqual(p.senden.map(s => s.schluessel), ['gid://1|2026-12-10|abholer|erinnerung']);
  assert.equal(planeVersand([kandidat('2026-12-10')], { ...schon, 'gid://1|2026-12-10|abholer|erinnerung': 'x' }, '2026-12-10').senden.length, 0);
  // Erst am Abholtag gesendet: keine zweite Nachricht am selben Tag.
  assert.equal(planeVersand([kandidat('2026-12-10')], { 'gid://1|2026-12-10|abholer': '2026-12-10T07:30:00Z', 'gid://1|2026-12-10|kettler': 'x' }, '2026-12-10').senden.length, 0);
});

test('Plan: Abholer ab 6 Uhr, Kettler erst ab 8 Uhr (Benutzer 10.12.2026)', () => {
  const rollen = uhr => planeVersand([kandidat('2026-12-10')], {}, '2026-12-08', uhr).senden.map(s => s.rolle);
  assert.deepEqual(rollen('05:59'), []);
  assert.deepEqual(rollen('06:00'), ['abholer']);
  assert.deepEqual(rollen('07:45'), ['abholer']);
  assert.deepEqual(rollen('08:00'), ['abholer', 'kettler']);
  // Abholer schon um 6 bedient: um 8 geht nur noch der Kettler raus.
  const p = planeVersand([kandidat('2026-12-10')], { 'gid://1|2026-12-10|abholer': '2026-12-08T05:00:00Z' }, '2026-12-08', '08:00');
  assert.deepEqual(p.senden.map(s => s.rolle), ['kettler']);
  // Erinnerung am Abholtag schon ab 6 Uhr.
  const schon = { 'gid://1|2026-12-10|abholer': '2026-12-08T08:00:00Z', 'gid://1|2026-12-10|kettler': '2026-12-08T08:00:00Z' };
  assert.deepEqual(planeVersand([kandidat('2026-12-10')], schon, '2026-12-10', '06:00').senden.map(s => s.rolle), ['abholer (Erinnerung)']);
  assert.equal(uhrzeitBerlin(new Date('2026-12-10T05:00:00Z')), '06:00');
  assert.equal(uhrzeitBerlin(new Date('2026-07-10T06:00:00Z')), '08:00');
});

test('Plan: fehlendes Mass oder Nummer bleibt beim Knopf und wird gemeldet', () => {
  const p = planeVersand([kandidat('2026-12-10', { kettler: { nummer: 'x', vorlage: null, fehlt: ['Läufer'] }, abholer: { nummer: null, vorlage: V('kettel_abholen') } })], {}, '2026-12-08');
  assert.equal(p.senden.length, 0);
  assert.equal(p.offen.length, 2);
  assert.match(p.offen.join(' '), /Fertigmaß fehlt \(Läufer\)/);
});

test('Mobilnummer: deutsche Schreibweisen werden zu E.164, Festnetz nicht', () => {
  assert.equal(e164('0152 1234 5678'), '4915212345678');
  assert.equal(e164('+49 176 1234567'), '491761234567');
  assert.equal(e164('0049 157 12345678'), '4915712345678');
  assert.equal(e164('03301 123456'), null);
});

test('Senden: Vorlage geht an Meta, der Token taucht in keiner Fehlermeldung auf', async () => {
  const zugang = { token: 'geheimer-test-token', phoneNumberId: '42' };
  let anfrage;
  const ok = await sendeVorlage({ zugang, an: '0152 1234 5678', name: 'kettel_auftrag', params: ['Ali'], fetchFn: async (url, o) => { anfrage = { url, body: JSON.parse(o.body) }; return { ok: true, json: async () => ({ messages: [{ id: 'wamid.1' }] }) }; } });
  assert.deepEqual(ok, { ok: true, id: 'wamid.1' });
  assert.match(anfrage.url, /\/42\/messages$/);
  assert.equal(anfrage.body.to, '4915212345678');
  assert.deepEqual(anfrage.body.template.components[0].parameters, [{ type: 'text', text: 'Ali' }]);
  const nein = await sendeVorlage({ zugang, an: '0152 1234 5678', name: 'x', fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 131042, message: 'Zahlung fehlt fuer geheimer-test-token' } }) }) });
  assert.equal(nein.ok, false);
  assert.match(nein.fehler, /131042/);
  assert.doesNotMatch(nein.fehler, /geheimer-test-token/);
});

test('Lauf: sendet, merkt sich jede Nachricht, zweiter Lauf sendet nichts', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'kettel-wa-'));
  fs.mkdirSync(path.join(privat, 'whatsapp'));
  fs.writeFileSync(path.join(privat, 'whatsapp', 'zugang.json'), JSON.stringify({ token: 'test-token', phoneNumberId: '42' }));
  assert.equal(leseZugang(privat).phoneNumberId, '42');
  const jetzt = new Date('2026-12-08T07:30:00Z');
  const api = { kettelWhatsappKandidaten: () => ({ kandidaten: [kandidat(heuteBerlin(new Date('2026-12-10T12:00:00Z')))] }) };
  let n = 0;
  const fetchFn = async () => { n++; return { ok: true, json: async () => ({ messages: [{ id: `w${n}` }] }) }; };
  const log = () => {};
  assert.equal(await kettelWhatsappLauf({ privat, senden: false, jetzt, api, fetchFn, log }), 0);
  assert.equal(n, 0, 'Trockenlauf sendet nie');
  assert.equal(await kettelWhatsappLauf({ privat, senden: true, jetzt, api, fetchFn, log }), 0);
  assert.equal(n, 2);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(gesendetPfad(privat), 'utf8'))).length, 2);
  assert.equal(await kettelWhatsappLauf({ privat, senden: true, jetzt, api, fetchFn, log }), 0);
  assert.equal(n, 2);
  fs.writeFileSync(gesendetPfad(privat), '{kaputt');
  await assert.rejects(kettelWhatsappLauf({ privat, senden: true, jetzt, api, fetchFn, log }), 'kaputte Merkliste darf nicht als leer gelten');
  fs.rmSync(privat, { recursive: true, force: true });
});

test('Sammelstueck: keine erfundenen Liefermasse je Teppich', async () => {
  const { abholerStueck, kettlerVorlage } = await import('../lib/kettel-nachrichten.mjs');
  const zuschnitt = { fertig: '67 x 310 cm', zuschnitt: '70 x 313 cm' };
  const a = abholerStueck({ etikett: '#1302-1', zuschnitt, sammel: true });
  assert.match(a, /ein Stück für alle/);
  assert.doesNotMatch(a, /313/);
  const v = kettlerVorlage({ kommission: '#1302', kettlerName: 'K', abholTag: '2026-12-16', positionen: [{ titel: 'T', zuschnitt, sammel: true }] });
  assert.match(v.params[2], /in einem Stück/);
  assert.doesNotMatch(v.params[2], /313/);
});
