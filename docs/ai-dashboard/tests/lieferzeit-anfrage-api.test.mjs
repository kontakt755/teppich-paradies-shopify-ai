import { PRIVAT_DIR } from './_testumgebung.mjs'; // vor Server-Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApi } from '../../../scripts/dashboard-api.mjs';

const O = 'gid://shopify/Order/993';
function api() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-lieferzeit-api-')); fs.mkdirSync(path.join(dir, 'bestelluebersicht'));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders: [{ id: O, name: '#ATTRAPPE', createdAt: '2026-12-01T10:00:00Z', displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', lineItems: { nodes: [] } }] }));
  const neu = () => createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', shopifyZugang: async () => { throw new Error('Shopify darf nicht aufgerufen werden'); } });
  return { neu, dir };
}

test('Lieferzeit-Anfrage bleibt nach Neuladen erhalten und laesst sich zuruecknehmen - ohne Shopify', () => {
  const u = api();
  assert.equal(u.neu().kundenBestellungen().zeilen[0].lieferzeitAnfrage, null);
  u.neu().bestellungLieferzeitAnfrage({ orderId: O, angefragt: true, weg: 'beide' }, { benutzer: { name: 'Lena' } });
  const a = u.neu().kundenBestellungen().zeilen[0].lieferzeitAnfrage;
  assert.equal(a.von, 'Lena');
  assert.equal(a.weg, 'beide');
  u.neu().bestellungLieferzeitAnfrage({ orderId: O, angefragt: true, weg: 'zu_uns', antwort: 'Rückmeldung: 2 Wochen' });
  const b = u.neu().kundenBestellungen().zeilen[0].lieferzeitAnfrage;
  assert.equal(b.zeit, a.zeit, 'Antwort nachtragen setzt die Tage nicht zurueck');
  assert.equal(b.antwort, 'Rückmeldung: 2 Wochen');
  u.neu().bestellungLieferzeitAnfrage({ orderId: O, angefragt: false });
  assert.equal(u.neu().kundenBestellungen().zeilen[0].lieferzeitAnfrage, null);
});

test('Eingabefehler sind 400', () => {
  assert.throws(() => api().neu().bestellungLieferzeitAnfrage({}), e => e.status === 400);
  assert.throws(() => api().neu().bestellungLieferzeitAnfrage({ orderId: O, angefragt: true, weg: 'quer' }), e => e.status === 400);
  assert.throws(() => api().neu().bestellungLieferzeitAnfrage({ orderId: O, angefragt: true, weg: 'beide', antwort: 'x'.repeat(201) }), e => e.status === 400);
});

test('beschaedigte Ablage ist kein Eingabefehler und bleibt erhalten', () => {
  const u = api();
  fs.writeFileSync(path.join(u.dir, 'lieferzeitanfragen.json'), '{kaputt');
  assert.throws(() => u.neu().bestellungLieferzeitAnfrage({ orderId: O, angefragt: true }), e => e.status !== 400 && /beschädigt/.test(e.message));
  assert.equal(fs.readFileSync(path.join(u.dir, 'lieferzeitanfragen.json'), 'utf8'), '{kaputt');
});

test('HTTP: Rolle "lesen" bekommt 403, "mitarbeiter" darf setzen, fremde Herkunft nicht', async t => {
  const u = api();
  const { benutzerAnlegen, schreibeBenutzer } = await import('../../../operations/lib/benutzer.mjs');
  let benutzer = [];
  for (const rolle of ['mitarbeiter', 'lesen']) benutzer = benutzerAnlegen(benutzer, { name: rolle, kuerzel: rolle, rolle, passwort: `test-lieferzeit-${rolle}` });
  schreibeBenutzer(benutzer, path.join(u.dir, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = u.dir;
  const { requestHandler } = await import('../../../scripts/serve-dashboard.mjs?case=lieferzeit-anfrage');
  t.after(() => { process.env.TP_PRIVAT_DIR = PRIVAT_DIR; });
  const server = http.createServer(requestHandler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cookies = {};
  for (const rolle of ['mitarbeiter', 'lesen']) {
    const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: rolle, passwort: `test-lieferzeit-${rolle}` }) });
    cookies[rolle] = r.headers.get('set-cookie').split(';')[0];
  }
  const post = (rolle, extras = {}) => fetch(`${base}/api/kunden/lieferzeit-anfrage`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: cookies[rolle], origin: base, ...extras }, body: JSON.stringify({ orderId: O, angefragt: true, weg: 'beide' }) });
  assert.equal((await post('lesen')).status, 403);
  assert.equal((await post('mitarbeiter', { origin: 'https://fremd.example' })).status, 403);
  const ok = await post('mitarbeiter');
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).lieferzeitAnfrage.von, 'mitarbeiter');
});
