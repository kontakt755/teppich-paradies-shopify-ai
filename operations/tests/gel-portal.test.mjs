// Erfundene Kunden, kein Netz: fetch und Schluesselbund sind ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gelKandidat, gelLauf, gelHochladen, leseGelJournal } from '../lib/gel-portal.mjs';

const jetzt = new Date('2026-12-09T10:00:00Z');
const privat = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gel-portal-'));
const auftrag = (extra = {}) => ({
  id: 'gid://shopify/Order/1', name: '#9001', datum: '2026-12-09T08:00:00Z',
  details: { versandart: 'Standard', lieferadresse: { name: 'Erika Muster', strasse: 'Weg 1', plz: '80331', ort: 'München', land: 'Germany' } },
  positionen: [{ lineItemId: 'L1', titel: 'Teppich', menge: 1, nettoGesamt: 400, wegVorschlag: 'uns' }],
  ...extra,
});
const roh = { shippingAddress: { name: 'Erika Muster', address1: 'Weg 1', zip: '80331', city: 'München', countryCodeV2: 'DE', phone: '0171 1234567' }, email: 'erika@example.com' };
const daten = () => ({ breiteCm: 300, laengeCm: 400, form: 'rechteck', menge: 1, gewichtGm2: 2000, dickeMm: 10 });

test('Kandidat: lange Rolle geht per GEL, CSV mit Depot-Avis und Warenwert brutto in Cent', () => {
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  assert.equal(k.gel, true);
  assert.ok(k.csv);
  const s = k.csv.split(';');
  assert.equal(s[9], '#9001');
  assert.equal(s[34], '01711234567');
  assert.equal(s[37], '0');
  assert.equal(s[28], '47600'); // 400 netto x 1,19
});

test('Kandidat: Muster, Abholung, Direktlieferung und Altbestand sind kein Fall', () => {
  assert.equal(gelKandidat({ auftrag: auftrag({ details: { versandart: 'Abholung im Laden' } }), roh, datenFuer: daten, jetzt }), null);
  assert.equal(gelKandidat({ auftrag: auftrag({ positionen: [{ lineItemId: 'L1', menge: 1, wegVorschlag: 'hersteller' }] }), roh, datenFuer: daten, jetzt }), null);
  assert.equal(gelKandidat({ auftrag: auftrag({ datum: '2026-11-01T08:00:00Z' }), roh, datenFuer: daten, jetzt }), null);
  assert.equal(gelKandidat({ auftrag: auftrag({ positionen: [{ lineItemId: 'L1', istMuster: true }] }), roh, datenFuer: daten, jetzt }), null);
});

test('Kandidat: ohne Flaechengewicht nach Laenge GEL, aber ohne CSV', () => {
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: () => ({ ...daten(), gewichtGm2: null }), jetzt });
  assert.equal(k.gel, true);
  assert.equal(k.csv, null);
  assert.match(k.fehlt.join(), /Gesamtgewicht/);
});

test('Lauf ohne Schalter: nur CSV ablegen, nichts hochladen, einmal je Bestellung', async () => {
  const dir = privat();
  let hoch = 0;
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  const r = await gelLauf({ privat: dir, kandidaten: [k], hochladen: async () => { hoch += 1; }, passwortLesen: () => 'x', jetzt });
  assert.equal(hoch, 0);
  assert.equal(r.neu, 1);
  assert.equal(leseGelJournal(dir).sendungen[k.orderId].status, 'csv-bereit');
  assert.equal(fs.readdirSync(path.join(dir, 'gel')).length, 1);
  const r2 = await gelLauf({ privat: dir, kandidaten: [k], hochladen: async () => { hoch += 1; }, passwortLesen: () => 'x', jetzt });
  assert.equal(r2.neu, 0);
});

test('Lauf mit Schalter: hochgeladen genau einmal; abgelehnte Anmeldung sperrt weitere Versuche', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), '{"aktiv": true}');
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  let hoch = 0;
  await gelLauf({ privat: dir, kandidaten: [k], hochladen: async () => { hoch += 1; }, passwortLesen: () => 'x', jetzt });
  await gelLauf({ privat: dir, kandidaten: [k], hochladen: async () => { hoch += 1; }, passwortLesen: () => 'x', jetzt });
  assert.equal(hoch, 1);
  assert.equal(leseGelJournal(dir).sendungen[k.orderId].status, 'hochgeladen');

  const dir2 = privat();
  fs.mkdirSync(path.join(dir2, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir2, 'sekretaer', 'gel-portal-konfig.json'), '{"aktiv": true}');
  let versuche = 0;
  const ablehnen = async () => { versuche += 1; throw new Error('GEL-Anmeldung abgelehnt (HTTP 200)'); };
  await gelLauf({ privat: dir2, kandidaten: [k], hochladen: ablehnen, passwortLesen: () => 'x', jetzt });
  await gelLauf({ privat: dir2, kandidaten: [k], hochladen: ablehnen, passwortLesen: () => 'x', jetzt });
  assert.equal(versuche, 1);
  assert.ok(leseGelJournal(dir2).anmeldungAbgelehnt);
});

test('Telefon fehlt: ein Gmail-Entwurf an den Kunden, kein CSV, kein zweiter Entwurf', async () => {
  const dir = privat();
  const k = gelKandidat({ auftrag: auftrag(), roh: { ...roh, shippingAddress: { ...roh.shippingAddress, phone: null } }, datenFuer: daten, jetzt });
  assert.equal(k.csv, null);
  assert.equal(k.telefonFehlt, true);
  const abgelegt = [];
  const zugangLesen = () => ({ absender: 'laden@example.com', absenderName: 'Laden' });
  await gelLauf({ privat: dir, kandidaten: [k], zugangLesen, ablegen: async (_z, d) => { abgelegt.push(String(d)); }, jetzt });
  await gelLauf({ privat: dir, kandidaten: [k], zugangLesen, ablegen: async (_z, d) => { abgelegt.push(String(d)); }, jetzt });
  assert.equal(abgelegt.length, 1);
  assert.match(abgelegt[0], /erika@example\.com/);
  assert.equal(leseGelJournal(dir).sendungen[k.orderId].status, 'telefon-angefragt');
});

test('Hochladen: Anmeldung mit Depot und Kundennummer, Upload mit Sitzungscookie; Ablehnung wirft', async () => {
  const aufrufe = [];
  const fetchImpl = async (url, opt) => {
    aufrufe.push({ url, opt });
    if (url.endsWith('/gel/dologinCustomer')) return new Response('', { status: 302, headers: { location: '/gel/customer/start.jsp', 'set-cookie': 'JSESSIONID=abc; Path=/gel' } });
    if (url.endsWith('/SShipmentUpload')) return new Response('', { status: 302, headers: { location: 'shipmentimport_display.jsp' } });
    if (url.endsWith('/gel/customer/shipmentimport_display.jsp')) return new Response('<tr><td id="sts_1_idx">1</td><td id="sts_1"   class="backgroundLightGreenDark valid">OK</td></tr>Anzahl Sendungsdaten: 1', { status: 200 });
    if (url.includes('shipmentimport_ajax.jsp?a=store&id=1')) return new Response('<r><status>OK</status><snr>1775550999</snr><sid>9</sid></r>', { status: 200 });
    return new Response('unerwartet', { status: 404 });
  };
  const r = await gelHochladen({ csv: 'a;b', dateiname: 'x.csv', passwort: 'geheim', fetchImpl });
  assert.deepEqual(r.sendungsnummern, ['1775550999']);
  assert.ok(aufrufe.some(a => a.url.includes('a=store&id=1')), 'SPEICHERN muss aufgerufen werden');
  assert.ok(!aufrufe.some(a => /freig|release/i.test(a.url)), 'nie freigeben');
  const login = new URLSearchParams(aufrufe[0].opt.body);
  assert.equal(login.get('depot'), '177');
  assert.equal(login.get('knr'), '22627');
  assert.equal(aufrufe[1].opt.headers.cookie, 'JSESSIONID=abc');
  assert.ok(aufrufe[1].opt.body.get('shipment_data_file_name'));

  const abgelehnt = async () => new Response('Login-Informationen inkorrekt', { status: 200, headers: { 'set-cookie': 'JSESSIONID=x' } });
  await assert.rejects(gelHochladen({ csv: 'a', dateiname: 'x.csv', passwort: 'p', fetchImpl: abgelehnt }), /Anmeldung abgelehnt/);

  // Vorschau ohne gueltige Zeile: nicht als hochgeladen werten.
  const ohneZeile = async (url) => (url.endsWith('/gel/dologinCustomer') ? new Response('', { status: 302, headers: { location: '/gel/customer/start.jsp', 'set-cookie': 'JSESSIONID=abc' } })
    : url.endsWith('/SShipmentUpload') ? new Response('', { status: 302, headers: { location: 'shipmentimport_display.jsp' } })
      : new Response('<td id="sts_1" class="backgroundRed invalid">Fehler</td>Anzahl Sendungsdaten: 1', { status: 200 }));
  await assert.rejects(gelHochladen({ csv: 'a', dateiname: 'x.csv', passwort: 'p', fetchImpl: ohneZeile }), /keine importierbare Zeile/);
});
