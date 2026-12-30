// Erfundene Kunden, kein Netz: fetch und Schluesselbund sind ersetzt.
import '../../scripts/test-kein-netz.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspect } from 'node:util';
import { gelKandidat, gelLauf, gelHochladen, leseGelJournal, gelMeldungenQuittieren, gelMeldungenPortion, alsWin1252, gelPasswort, leseGelZugang, GEL_PORTAL } from '../lib/gel-portal.mjs';
import { gelAbholungLauf, gelListeHolen } from '../lib/gel-abholung.mjs';

const jetzt = new Date('2026-12-09T10:00:00Z');
// Erfundene Anmeldeangaben; die echten stehen nur in der privaten Konfiguration.
const ZUGANG = Object.freeze({ depot: '901', kunde: '90011', benutzer: 'Testkonto Beispiel' });
const KONFIG = JSON.stringify({ aktiv: true, ...ZUGANG });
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
  assert.equal(gelKandidat({ auftrag: auftrag({ datum: '2026-08-01T08:00:00Z' }), roh, datenFuer: daten, jetzt }), null);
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
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  let hoch = 0;
  await gelLauf({ privat: dir, kandidaten: [k], hochladen: async () => { hoch += 1; }, passwortLesen: () => 'x', jetzt });
  await gelLauf({ privat: dir, kandidaten: [k], hochladen: async () => { hoch += 1; }, passwortLesen: () => 'x', jetzt });
  assert.equal(hoch, 1);
  assert.equal(leseGelJournal(dir).sendungen[k.orderId].status, 'hochgeladen');

  const dir2 = privat();
  fs.mkdirSync(path.join(dir2, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir2, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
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
  const r = await gelHochladen({ csv: 'a;b', dateiname: 'x.csv', zugang: ZUGANG, passwort: 'geheim', fetchImpl });
  assert.deepEqual(r.sendungsnummern, ['1775550999']);
  assert.ok(aufrufe.some(a => a.url.includes('a=store&id=1')), 'SPEICHERN muss aufgerufen werden');
  assert.ok(!aufrufe.some(a => /freig|release/i.test(a.url)), 'nie freigeben');
  const login = new URLSearchParams(aufrufe[0].opt.body);
  assert.equal(login.get('depot'), ZUGANG.depot);
  assert.equal(login.get('knr'), ZUGANG.kunde);
  assert.equal(login.get('username'), ZUGANG.benutzer);
  assert.equal(aufrufe[1].opt.headers.cookie, 'JSESSIONID=abc');
  assert.ok(aufrufe[1].opt.body.get('shipment_data_file_name'));

  const abgelehnt = async () => new Response('Login-Informationen inkorrekt', { status: 200, headers: { 'set-cookie': 'JSESSIONID=x' } });
  await assert.rejects(gelHochladen({ csv: 'a', dateiname: 'x.csv', zugang: ZUGANG, passwort: 'p', fetchImpl: abgelehnt }), /Anmeldung abgelehnt/);

  // Vorschau ohne gueltige Zeile: nicht als hochgeladen werten.
  const ohneZeile = async (url) => (url.endsWith('/gel/dologinCustomer') ? new Response('', { status: 302, headers: { location: '/gel/customer/start.jsp', 'set-cookie': 'JSESSIONID=abc' } })
    : url.endsWith('/SShipmentUpload') ? new Response('', { status: 302, headers: { location: 'shipmentimport_display.jsp' } })
      : new Response('<td id="sts_1" class="backgroundRed invalid">Fehler</td>Anzahl Sendungsdaten: 1', { status: 200 }));
  await assert.rejects(gelHochladen({ csv: 'a', dateiname: 'x.csv', zugang: ZUGANG, passwort: 'p', fetchImpl: ohneZeile }), /keine importierbare Zeile/);
});

// ----- Luecken vom 10.12.2026: Weg ueber Kettler, Alter, Sonderform, Regel 205 cm ---------------------------------

const pos = (id, extra = {}) => ({ lineItemId: id, titel: 'Teppich', menge: 1, nettoGesamt: 400, wegVorschlag: 'uns', ...extra });
const status = (id, s) => ({ [`gid://shopify/Order/1::${id}`]: s });

test('Kandidat: Weg ueber Kettler zaehlt, auch drei Wochen nach der Bestellung', () => {
  const a = auftrag({ datum: '2026-11-18T08:00:00Z', positionen: [pos('L1', { wegVorschlag: 'kettler' })] });
  assert.ok(gelKandidat({ auftrag: a, roh, datenFuer: daten, jetzt })?.csv);
  const mitVermerk = gelKandidat({ auftrag: a, roh, datenFuer: daten, jetzt, statusAlle: status('L1', { status: 'bestellt', ueber: 'kettler' }) });
  assert.ok(mitVermerk?.csv);
});

test('Kandidat: Regel 205 cm - kurze Seite entscheidet, darunter kein GEL-Fall', () => {
  const mit = kurz => gelKandidat({ auftrag: auftrag(), roh, datenFuer: () => ({ ...daten(), breiteCm: kurz, laengeCm: 260, dickeMm: 4 }), jetzt });
  assert.equal(mit(204), null);
  assert.equal(mit(200), null);
  assert.ok(mit(205)?.csv);
  // Unter 205 cm, aber zu dick fuer das GLS-Gurtmass: trotzdem GEL.
  assert.ok(gelKandidat({ auftrag: auftrag(), roh, datenFuer: () => ({ ...daten(), breiteCm: 204, laengeCm: 400 }), jetzt })?.csv);
  // Zwei Stuecke: das groessere bestimmt die Rolle.
  const zwei = auftrag({ positionen: [pos('L1'), pos('L2')] });
  const k = gelKandidat({ auftrag: zwei, roh, jetzt, datenFuer: p => ({ ...daten(), breiteCm: p.lineItemId === 'L1' ? 150 : 245, laengeCm: 350 }) });
  assert.ok(k?.csv);
});

test('Kandidat: Direktlieferung und schon Verschicktes sperren den Rest nicht, zaehlen aber nicht mit', () => {
  const a = auftrag({ positionen: [pos('L1'), pos('L2', { wegVorschlag: 'hersteller', nettoGesamt: 900 }), pos('L3', { nettoGesamt: 700 })] });
  const k = gelKandidat({ auftrag: a, roh, datenFuer: daten, jetzt, statusAlle: status('L3', { status: 'raus', ueber: 'laden' }) });
  assert.ok(k?.csv);
  assert.equal(k.csv.split(';')[28], '47600', 'nur die eine Position ueber uns');
  assert.equal(gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt, statusAlle: status('L1', { status: 'raus', ueber: 'laden' }) }), null);
});

test('Kandidat: Kettelservice und Formzuschlag gehoeren zum Versicherungswert, Versandzeilen nicht', () => {
  const a = auftrag({ positionen: [pos('L1'), { lineItemId: 'E1', titel: 'Kettelservice', eigenleistung: true, menge: 985, nettoGesamt: 100 }, { lineItemId: 'E2', titel: 'Sperrgut-Versand', eigenleistung: true, menge: 1, nettoGesamt: 50 }] });
  assert.equal(gelKandidat({ auftrag: a, roh, datenFuer: daten, jetzt }).csv.split(';')[28], '59500');
});

test('Kandidat: Sonderform als Rechteck (Obergrenze) mit Hinweis; ohne Dicke keine CSV', () => {
  const oval = gelKandidat({ auftrag: auftrag(), roh, datenFuer: () => ({ ...daten(), breiteCm: 250, laengeCm: 350, form: 'andere' }), jetzt });
  assert.ok(oval.csv);
  assert.match(oval.hinweise.join(' '), /Sonderform/);
  // Ohne Dicke kein Durchmesser, und ohne Durchmesser haengt der Import im Portal (10.12.2026): melden statt hochladen.
  const ohneDicke = gelKandidat({ auftrag: auftrag(), roh, datenFuer: () => ({ ...daten(), dickeMm: null }), jetzt });
  assert.equal(ohneDicke.csv, null);
  assert.match(ohneDicke.fehlt.join(), /Dicke in mm fehlt/);
});

test('Lauf: fehlende Daten und Anlegen werden genau einmal gemeldet', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  const ohne = gelKandidat({ auftrag: auftrag(), roh, datenFuer: () => ({ ...daten(), gewichtGm2: null }), jetzt });
  const r1 = await gelLauf({ privat: dir, kandidaten: [ohne], passwortLesen: () => 'x', hochladen: async () => { throw new Error('darf nicht'); }, jetzt });
  assert.match(r1.meldungen.join(), /#9001: GEL-Sendung noch nicht angelegt, es fehlt: Gesamtgewicht/);
  // Nicht zugestellt (Telegram weg): die Meldung kommt wieder, bis sie quittiert ist - aber nie doppelt.
  assert.deepEqual((await gelLauf({ privat: dir, kandidaten: [ohne], passwortLesen: () => 'x', jetzt })).meldungen, r1.meldungen);
  gelMeldungenQuittieren(dir, r1.meldungen);
  assert.equal((await gelLauf({ privat: dir, kandidaten: [ohne], passwortLesen: () => 'x', jetzt })).meldungen.length, 0);
  // Gewicht nachgetragen: derselbe Lauf zieht von selbst nach.
  const mit = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  const r2 = await gelLauf({ privat: dir, kandidaten: [mit], passwortLesen: () => 'x', hochladen: async () => ({ sendungsnummern: ['123'] }), jetzt });
  assert.equal(r2.hochgeladen, 1);
  assert.match(r2.meldungen.join(), /im GEL-Portal angelegt \(123\), noch nicht freigegeben/);
});

test('Lauf: Netzfehler vor dem Speichern wird wiederholt (hoechstens drei Mal), unterbrochener Upload nie', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  let n = 0;
  const netz = async () => { n += 1; throw Object.assign(new Error('fetch failed'), { wiederholbar: true }); };
  await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', hochladen: netz, jetzt });
  assert.equal(leseGelJournal(dir).sendungen[k.orderId].status, 'csv-bereit');
  await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', hochladen: netz, jetzt });
  const r3 = await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', hochladen: netz, jetzt });
  assert.equal(n, 3);
  assert.equal(leseGelJournal(dir).sendungen[k.orderId].status, 'import-fehler');
  assert.match(r3.meldungen.join(), /von Hand anlegen/);
  await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', hochladen: netz, jetzt });
  assert.equal(n, 3);
  // Dienst stirbt mitten im Upload: "hochladen" bleibt stehen, kein zweiter Versuch, eine Meldung.
  const dir2 = privat();
  fs.mkdirSync(path.join(dir2, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir2, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  fs.writeFileSync(path.join(dir2, 'sekretaer', 'gel-portal.json'), JSON.stringify({ version: 1, sendungen: { [k.orderId]: { bestellung: '#9001', stand: k.stand, status: 'hochladen', datei: 'x.csv' } } }));
  let hoch = 0;
  const r = await gelLauf({ privat: dir2, kandidaten: [k], passwortLesen: () => 'x', hochladen: async () => { hoch += 1; }, jetzt });
  assert.equal(hoch, 0);
  assert.match(r.meldungen.join(), /unterbrochen/);
  gelMeldungenQuittieren(dir2, r.meldungen);
  assert.equal((await gelLauf({ privat: dir2, kandidaten: [k], passwortLesen: () => 'x', hochladen: async () => { hoch += 1; }, jetzt })).meldungen.length, 0);
});

test('Lauf: abgelehnte Anmeldung der Abholung sperrt auch den Upload', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-abholung.json'), JSON.stringify({ version: 1, sendungen: {}, anmeldungAbgelehnt: '2026-12-09T09:00:00Z' }));
  let hoch = 0;
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', hochladen: async () => { hoch += 1; }, jetzt });
  assert.equal(hoch, 0);
});

test('Lauf: beim Speichern abgebrochen bleibt fuer immer gesperrt, auch nach geaenderter Bestellung', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  let n = 0;
  const r = await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', jetzt, hochladen: async () => { n += 1; throw Object.assign(new Error('Zeitlimit'), { unklar: true }); } });
  assert.equal(leseGelJournal(dir).sendungen[k.orderId].status, 'hochladen');
  assert.match(r.meldungen.join(), /beim Speichern abgebrochen/);
  const anders = gelKandidat({ auftrag: auftrag(), roh, datenFuer: () => ({ ...daten(), laengeCm: 500 }), jetzt });
  assert.notEqual(anders.stand, k.stand);
  await gelLauf({ privat: dir, kandidaten: [anders], passwortLesen: () => 'x', jetzt, hochladen: async () => { n += 1; } });
  assert.equal(n, 1);
});

test('Hochladen: 5xx vor dem Speichern ist wiederholbar, Abbruch beim Speichern ist unklar', async () => {
  const kopf = (extra = {}) => ({ get: k => extra[k] ?? null, getSetCookie: () => ['JSESSIONID=a; Path=/'] });
  const antwort = (status, text = '', extra = {}) => ({ status, headers: kopf(extra), text: async () => text, arrayBuffer: async () => Buffer.from(text, 'latin1') });
  const vorschau = '<td id="sts_1" class="x valid"></td><td id="sts_1_idx">1<</td> Anzahl Sendungsdaten: 1';
  const lauf = async (bei) => {
    let i = 0;
    const fetchImpl = async (url) => {
      i += 1;
      if (/dologin/.test(url)) return antwort(302, '', { location: 'customer_main.jsp' });
      if (/SShipmentUpload/.test(url)) return bei === 'upload' ? antwort(503) : antwort(302, '', { location: 'shipmentimport_display.jsp' });
      if (/display/.test(url)) return bei === 'vorschau' ? antwort(502) : antwort(200, vorschau);
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    };
    try { await gelHochladen({ csv: 'x', dateiname: 'x.csv', zugang: ZUGANG, passwort: 'p', fetchImpl }); return null; } catch (e) { return e; }
  };
  assert.equal((await lauf('upload')).wiederholbar, true);
  assert.equal((await lauf('vorschau')).wiederholbar, true);
  const beimSpeichern = await lauf('speichern');
  assert.equal(beimSpeichern.wiederholbar, false);
  assert.equal(beimSpeichern.unklar, true);
});

test('Windows-1252: Umlaute und 1252-Zeichen korrekt, Fremdes lesbar ersetzt statt unteres Byte', () => {
  const b = t => [...alsWin1252(t)];
  assert.deepEqual(alsWin1252('Jürgen Müller, Straße, München'), Buffer.from('Jürgen Müller, Straße, München', 'latin1'));
  assert.deepEqual(b('Łukasz Wójcik'), [...Buffer.from('Lukasz Wójcik', 'latin1')], 'Ł nicht "A"');
  assert.deepEqual(b('Gülşen Yılmaz'), [...Buffer.from('Gülsen Yilmaz', 'latin1')], 'ş nicht "_", ı nicht "1"');
  assert.deepEqual(b('Dvořák'), [...Buffer.from('Dvorák', 'latin1')], 'ř nicht "Y"');
  assert.deepEqual(b('O’Neill'), [0x4f, 0x92, 0x4e, 0x65, 0x69, 0x6c, 0x6c], '’ ist 0x92, kein Steuerzeichen 0x19');
  assert.deepEqual(b('€„“–ŠŽŒŸ'), [0x80, 0x84, 0x93, 0x96, 0x8a, 0x8e, 0x8c, 0x9f]);
  assert.deepEqual(b('Đ đ'), [0x44, 0x20, 0x64]);
  assert.deepEqual(b('a😀b'), [0x61, 0x3f, 0x62], 'Emoji ist ein "?", nicht zwei');
  assert.deepEqual(b('Mu\u0308ller'), [...Buffer.from('Müller', 'latin1')], 'zerlegtes ü (macOS) wird zu 0xFC');
});

test('CSV-Datei und Upload: dieselben Windows-1252-Bytes', async () => {
  const dir = privat();
  const rohUmlaut = { ...roh, shippingAddress: { ...roh.shippingAddress, name: 'Jürgen Müller', address1: 'Hauptstraße 3', city: 'München' } };
  const k = gelKandidat({ auftrag: auftrag(), roh: rohUmlaut, datenFuer: daten, jetzt });
  assert.ok(k.csv);
  await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', jetzt });
  const [datei] = fs.readdirSync(path.join(dir, 'gel'));
  const bytes = fs.readFileSync(path.join(dir, 'gel', datei));
  assert.ok(bytes.includes(Buffer.from('Jürgen Müller', 'latin1')), 'Umlaut als ein Byte 0xFC');
  assert.ok(bytes.includes(Buffer.from('München', 'latin1')));
  assert.ok(!bytes.includes(Buffer.from([0xc3, 0xbc])), 'kein UTF-8 (wird im Portal "Ã¼")');
  let hochgeladen = null;
  const fetchImpl = async (url, opt) => {
    if (url.endsWith('/gel/dologinCustomer')) return new Response('', { status: 302, headers: { location: '/gel/customer/start.jsp', 'set-cookie': 'JSESSIONID=abc; Path=/gel' } });
    if (url.endsWith('/SShipmentUpload')) { hochgeladen = Buffer.from(await opt.body.get('shipment_data_file_name').arrayBuffer()); return new Response('', { status: 302, headers: { location: 'shipmentimport_display.jsp' } }); }
    if (url.endsWith('/gel/customer/shipmentimport_display.jsp')) return new Response('<td id="sts_1_idx">1</td><td id="sts_1" class="valid">OK</td>Anzahl Sendungsdaten: 1', { status: 200 });
    if (url.includes('a=store&id=1')) return new Response('<r><status>OK</status><snr>1</snr></r>', { status: 200 });
    return new Response('unerwartet', { status: 404 });
  };
  await gelHochladen({ csv: k.csv, dateiname: datei, zugang: ZUGANG, passwort: 'p', fetchImpl });
  assert.deepEqual(hochgeladen, bytes, 'von Hand hochgeladene Datei = automatischer Upload');
});

test('Lauf: fehlendes Passwort verhindert nur den Upload, die Bestellungen dahinter laufen weiter', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  const mitCsv = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  const ohneTelefon = gelKandidat({ auftrag: auftrag({ id: 'gid://shopify/Order/2', name: '#9002' }), roh: { ...roh, shippingAddress: { ...roh.shippingAddress, phone: null } }, datenFuer: daten, jetzt });
  const ohneGewicht = gelKandidat({ auftrag: auftrag({ id: 'gid://shopify/Order/3', name: '#9003' }), roh, datenFuer: () => ({ ...daten(), gewichtGm2: null }), jetzt });
  const nochEine = gelKandidat({ auftrag: auftrag({ id: 'gid://shopify/Order/4', name: '#9004' }), roh, datenFuer: daten, jetzt });
  assert.ok(mitCsv.csv && nochEine.csv && !ohneTelefon.csv && ohneTelefon.telefonFehlt && !ohneGewicht.csv);
  let gelesen = 0; let hoch = 0;
  const abgelegt = [];
  const r = await gelLauf({
    privat: dir, kandidaten: [mitCsv, ohneTelefon, ohneGewicht, nochEine], jetzt,
    passwortLesen: () => { gelesen += 1; return null; }, hochladen: async () => { hoch += 1; },
    zugangLesen: () => ({ absender: 'laden@example.com', absenderName: 'Laden' }), ablegen: async (_z, d) => { abgelegt.push(String(d)); },
  });
  assert.deepEqual([gelesen, hoch], [1, 0], 'Schluesselbund nur einmal je Lauf gefragt, nichts hochgeladen');
  assert.deepEqual(r.fehler, ['GEL-Passwort fehlt im Schlüsselbund']);
  const j = leseGelJournal(dir).sendungen;
  assert.deepEqual([j[mitCsv.orderId].status, j[ohneTelefon.orderId].status, j[ohneGewicht.orderId].status, j[nochEine.orderId].status],
    ['csv-bereit', 'telefon-angefragt', 'daten-fehlen', 'csv-bereit']);
  assert.equal(abgelegt.length, 1, 'Telefon-Anfrage trotz fehlendem Passwort');
  assert.match(r.meldungen.join(), /#9003: GEL-Sendung noch nicht angelegt, es fehlt: Gesamtgewicht/);
  assert.equal(fs.readdirSync(path.join(dir, 'gel')).length, 2);
});

test('Meldungen: Portion passt in eine Nachricht, nichts geht verloren', () => {
  const viele = Array.from({ length: 60 }, (_, i) => `#${9000 + i}: ${'x'.repeat(90)}`);
  const teil = gelMeldungenPortion(viele);
  assert.ok(teil.length > 1 && teil.length < 60);
  assert.ok(teil.join('\n').length <= 3500);
  assert.deepEqual(teil, viele.slice(0, teil.length));
  assert.equal(gelMeldungenPortion(['y'.repeat(9000)]).length, 1);
});

// ----- Anmeldeangaben nur aus der privaten Konfiguration -----------------------------------------------------------

test('Anmeldeangabe fehlt: Fehler mit Feldname, kein Portalaufruf und kein Ersatzwert', async () => {
  assert.deepEqual(['depot', 'kunde', 'benutzer'].filter(f => f in GEL_PORTAL), [], 'keine Angabe fest im Code');
  let aufrufe = 0;
  const fetchImpl = async () => { aufrufe += 1; return new Response('', { status: 200 }); };
  for (const feld of ['depot', 'kunde', 'benutzer']) {
    for (const wert of [undefined, '', '  ', null, {}]) {
      // eslint-disable-next-line no-await-in-loop
      await assert.rejects(gelHochladen({ csv: 'a', dateiname: 'x.csv', zugang: { ...ZUGANG, [feld]: wert }, passwort: 'p', fetchImpl }), (e) => {
        assert.equal(e.message, `GEL-Zugang unvollständig: in gel-portal-konfig.json fehlt ${feld}`);
        assert.equal(e.wiederholbar, false);
        return true;
      });
    }
  }
  await assert.rejects(gelHochladen({ csv: 'a', dateiname: 'x.csv', passwort: 'p', fetchImpl }), /fehlt depot, kunde, benutzer$/);
  assert.equal(aufrufe, 0);
});

test('Lauf ohne vollstaendige Anmeldeangaben: ein Fehler, kein Upload, kein Versuch verbraucht; danach laeuft es weiter', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  const datei = path.join(dir, 'sekretaer', 'gel-portal-konfig.json');
  fs.writeFileSync(datei, JSON.stringify({ aktiv: true, depot: ZUGANG.depot, benutzer: ZUGANG.benutzer }));
  const kandidaten = [1, 2].map(n => gelKandidat({ auftrag: auftrag({ id: `gid://shopify/Order/${n}`, name: `#900${n}` }), roh, datenFuer: daten, jetzt }));
  const gefragt = []; const hoch = [];
  const lauf = () => gelLauf({ privat: dir, kandidaten, jetzt, passwortLesen: z => { gefragt.push(z); return 'x'; }, hochladen: async (o) => { hoch.push(o); return { sendungsnummern: ['1'] }; } });
  const r = await lauf();
  assert.deepEqual(r.fehler, ['GEL-Zugang unvollständig: in gel-portal-konfig.json fehlt kunde']);
  assert.deepEqual([gefragt.length, hoch.length], [0, 0], 'weder Schluesselbund noch Portal');
  const j = leseGelJournal(dir);
  assert.deepEqual(Object.values(j.sendungen).map(e => [e.status, e.versuche]), [['csv-bereit', undefined], ['csv-bereit', undefined]]);
  assert.equal(j.anmeldungAbgelehnt, undefined);
  fs.writeFileSync(datei, KONFIG);
  assert.equal((await lauf()).hochgeladen, 2);
  assert.deepEqual(gefragt, [{ ...ZUGANG }]);
  assert.deepEqual(hoch.map(o => o.zugang), [{ ...ZUGANG }, { ...ZUGANG }]);
});

test('Anmeldeangabe fehlt: eine Meldung je Stoerung mit Feldname, auch ohne wartende Sendung; nie ein Wert', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  const schreibe = konfig => fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), JSON.stringify(konfig));
  const lauf = () => gelLauf({ privat: dir, kandidaten: [], jetzt, passwortLesen: () => assert.fail('Schluesselbund'), hochladen: async () => assert.fail('Portal') });
  const { kunde, ...ohneKunde } = ZUGANG;
  // Schalter aus: niemand wartet auf das Portal, also auch keine Meldung.
  schreibe({ aktiv: false, ...ohneKunde });
  assert.deepEqual((await lauf()).meldungen, []);
  schreibe({ aktiv: true, ...ohneKunde });
  const { meldungen } = await lauf();
  assert.equal(meldungen.length, 1);
  assert.match(meldungen[0], /^GEL-Zugang unvollständig: in gel-portal-konfig\.json fehlt kunde – /);
  for (const wert of Object.values(ZUGANG)) assert.ok(!meldungen[0].includes(wert));
  assert.deepEqual((await lauf()).meldungen, meldungen, 'nicht zugestellt: dieselbe Meldung bleibt, keine zweite');
  gelMeldungenQuittieren(dir, meldungen);
  assert.deepEqual((await lauf()).meldungen, [], 'zugestellt: im naechsten Takt still');
  // Behoben und spaeter wieder kaputt: das ist eine neue Stoerung.
  schreibe({ aktiv: true, ...ohneKunde, kunde });
  assert.deepEqual((await lauf()).meldungen, []);
  schreibe({ aktiv: true, ...ohneKunde });
  assert.equal((await lauf()).meldungen.length, 1);
  // Gesperrte Anmeldung ist schon gemeldet und der ernstere Fall.
  const dir2 = privat();
  fs.mkdirSync(path.join(dir2, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir2, 'sekretaer', 'gel-portal-konfig.json'), JSON.stringify({ aktiv: true, ...ohneKunde }));
  fs.writeFileSync(path.join(dir2, 'sekretaer', 'gel-portal.json'), JSON.stringify({ version: 1, sendungen: {}, anmeldungAbgelehnt: '2026-12-09T09:00:00Z' }));
  assert.deepEqual((await gelLauf({ privat: dir2, kandidaten: [], jetzt })).meldungen, []);
});

test('Konfiguration kaputt: Meldung ohne Dateiinhalt, kein Upload', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  const datei = path.join(dir, 'sekretaer', 'gel-portal-konfig.json');
  let aufrufe = 0;
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  for (const kaputt of [`{"kunde": ${ZUGANG.benutzer}}`, ZUGANG.kunde + ZUGANG.benutzer, KONFIG.slice(0, -1), `${KONFIG}${ZUGANG.kunde}`]) {
    fs.writeFileSync(datei, kaputt);
    // eslint-disable-next-line no-await-in-loop
    const r = await gelLauf({ privat: dir, kandidaten: [k], jetzt, passwortLesen: () => { aufrufe += 1; return 'x'; }, hochladen: async () => { aufrufe += 1; } });
    assert.deepEqual(r.fehler, ['gel-portal-konfig.json nicht lesbar: kein gültiges JSON']);
    assert.deepEqual(r.meldungen, ['gel-portal-konfig.json nicht lesbar: kein gültiges JSON – bis das behoben ist, wird nichts hochgeladen und kein Abholauftrag erkannt.'], 'eine Meldung, auch nach mehreren Takten');
    assert.throws(() => leseGelZugang(dir), { message: 'gel-portal-konfig.json nicht lesbar: kein gültiges JSON' });
  }
  assert.equal(aufrufe, 0);
});

test('Passwort fehlt: eine Meldung je Stoerung aus Upload und Abholung zusammen, zurueckgesetzt, sobald es wieder da ist', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  let pw = null; let gefragt = 0;
  const passwortLesen = () => { gefragt += 1; return pw; };
  const upload = (kandidaten = []) => gelLauf({ privat: dir, kandidaten, jetzt, passwortLesen, hochladen: async () => ({ sendungsnummern: ['1'] }) });
  const abholung = () => gelAbholungLauf({ privat: dir, jetzt, erzwingen: true, auftraege: [], statusAlle: {}, passwortLesen, listeHolen: async () => [] });
  await upload();
  assert.equal(gefragt, 0, 'ohne Anlass keine Abfrage im Schluesselbund');
  assert.deepEqual((await abholung()).fehler, ['GEL-Passwort fehlt im Schlüsselbund']);
  const { meldungen } = await upload([k]);
  assert.deepEqual(meldungen, ['GEL-Passwort fehlt im Schlüsselbund – bis das behoben ist, wird nichts hochgeladen und kein Abholauftrag erkannt.']);
  gelMeldungenQuittieren(dir, meldungen);
  await abholung();
  assert.deepEqual((await upload([k])).meldungen, [], 'zugestellt: still');
  pw = 'x';
  await abholung();
  assert.equal(leseGelJournal(dir).zugangGemeldet, undefined);
  pw = null;
  await abholung();
  assert.equal((await upload()).meldungen.length, 1, 'neue Stoerung');
  pw = 'x';
  assert.equal((await upload([k])).hochgeladen, 1);
  assert.equal(leseGelJournal(dir).zugangGemeldet, undefined, 'auch der Upload setzt zurueck');
});

test('kein Wert aus Zugangsdatei oder Schluesselbund in Fehler, Meldung, Journal oder Konsole', async (t) => {
  const GEHEIM = { depot: 'PLATZHALTER-D1', kunde: 'PLATZHALTER-K2', benutzer: 'PLATZHALTER B3+ä' };
  const PW = 'PLATZHALTER/P4 (x)';
  const formen = [...Object.values(GEHEIM), PW].flatMap(w => [w, encodeURIComponent(w), new URLSearchParams({ w }).toString().slice(2)]);
  const alleWerte = formen.join(' | ');
  const konsole = [];
  for (const art of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, art, (...a) => { konsole.push(a); });
  const ok = () => new Response('', { status: 302, headers: { location: '/gel/customer/x.jsp', 'set-cookie': 'JSESSIONID=x' } });
  const vorschau = '<td id="sts_1" class="valid"></td><td id="sts_1_idx">1</td>';
  // Das Portal wirft die Angaben an jeder Stelle zurueck, an der ein Fehler entstehen kann.
  const portale = {
    netz: async () => { throw new TypeError(`fetch failed ${alleWerte}`, { cause: new Error(alleWerte) }); },
    nurUrsache: async () => { throw new TypeError('fetch failed', { cause: new Error(alleWerte) }); },
    abgelehnt: async () => new Response(`inkorrekt ${alleWerte}`, { status: 200, headers: { 'set-cookie': 'x=1' } }),
    speichern: async (url) => (String(url).includes('a=store') ? new Response(Buffer.from(`<status>FEHLER</status><error>${formen.join(' ')}</error>`, 'latin1')) : String(url).endsWith('x.jsp') ? new Response(vorschau) : ok()),
    liste: async (url) => { if (String(url).includes('dologin')) return ok(); throw new Error(`Seite ${alleWerte}`); },
  };
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  const ausgaben = [];
  for (const [name, fetchImpl] of Object.entries(portale)) {
    const dir = privat();
    fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), JSON.stringify({ aktiv: true, ...GEHEIM }));
    /* eslint-disable no-await-in-loop -- nacheinander, je Portal ein eigener Ordner */
    const ab = await gelAbholungLauf({ privat: dir, jetzt, erzwingen: true, auftraege: [], statusAlle: {}, passwortLesen: () => PW, listeHolen: o => gelListeHolen({ ...o, fetchImpl }) });
    assert.equal(ab.fehler.length, 1, name);
    fs.rmSync(path.join(dir, 'sekretaer', 'gel-abholung.json'));
    const r = await gelLauf({ privat: dir, kandidaten: [k], jetzt, passwortLesen: () => PW, hochladen: o => gelHochladen({ ...o, fetchImpl }) });
    const direkt = await gelHochladen({ csv: 'a', dateiname: 'x.csv', zugang: GEHEIM, passwort: PW, fetchImpl }).catch(e => e);
    assert.ok(direkt instanceof Error, name);
    if (name === 'netz') assert.equal(direkt.wiederholbar, true, 'Netzfehler bleibt wiederholbar');
    /* eslint-enable no-await-in-loop */
    ausgaben.push(name, inspect([ab, r, direkt], { depth: 9 }), fs.readFileSync(path.join(dir, 'sekretaer', 'gel-portal.json'), 'utf8'));
  }
  // Je ein Feld fehlt oder hat den falschen Typ, die uebrigen tragen Werte; dazu kaputte Dateien.
  const kaputt = [...Object.keys(GEHEIM).flatMap(f => [{ ...GEHEIM, [f]: '' }, { ...GEHEIM, [f]: { x: GEHEIM[f] } }]).map(z => JSON.stringify({ aktiv: true, ...z })), GEHEIM.benutzer, `{"aktiv": true, "benutzer": ${GEHEIM.benutzer}}`];
  for (const inhalt of kaputt) {
    const dir = privat();
    fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), inhalt);
    // eslint-disable-next-line no-await-in-loop
    const r = await gelLauf({ privat: dir, kandidaten: [k], jetzt, passwortLesen: () => PW, hochladen: async () => assert.fail('Portal') });
    assert.equal(r.meldungen.length, 1);
    // eslint-disable-next-line no-await-in-loop
    const ab = await gelAbholungLauf({ privat: dir, jetzt, erzwingen: true, auftraege: [], statusAlle: {}, passwortLesen: () => PW, listeHolen: async () => assert.fail('Portal') }).catch(e => e);
    ausgaben.push(inspect([r, ab], { depth: 9 }), fs.readFileSync(path.join(dir, 'sekretaer', 'gel-portal.json'), 'utf8'));
  }
  // execFileSync nennt im Fehler den ganzen Aufruf samt Konto.
  assert.equal(gelPasswort({ benutzer: GEHEIM.benutzer, ausfuehren: () => { throw new Error(`Command failed: security -a ${GEHEIM.benutzer}`); } }), null);
  assert.deepEqual(konsole, []);
  assert.doesNotMatch(ausgaben.join('\n'), /PLATZHALTER/i);
  assert.match(ausgaben.join('\n'), /\[benutzer\]/);
});

test('Zugangswert steckt im Fehlertext: eingestuft wird am Original, ausgegeben ohne Wert', async () => {
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  const ordner = (zugang) => {
    const dir = privat();
    fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), JSON.stringify({ aktiv: true, ...zugang }));
    return dir;
  };
  const journalText = dir => fs.readFileSync(path.join(dir, 'sekretaer', 'gel-portal.json'), 'utf8');
  const lauf = (dir, passwort, fetchImpl) => gelLauf({ privat: dir, kandidaten: [k], jetzt, passwortLesen: () => passwort, hochladen: o => gelHochladen({ ...o, fetchImpl }) });
  /* eslint-disable no-await-in-loop -- nacheinander */
  // Serverfehler beim Import: dreimal versuchen, auch wenn die Depotnummer wie der Statuscode aussieht.
  for (const status of [500, 503]) {
    const zugang = { ...ZUGANG, depot: String(status) };
    const fetchImpl = async url => (String(url).includes('dologin') ? new Response('', { status: 302, headers: { location: '/x', 'set-cookie': 'x=1' } }) : new Response('', { status }));
    const direkt = await gelHochladen({ csv: 'a', dateiname: 'x.csv', zugang, passwort: 'p', fetchImpl }).catch(e => e);
    assert.deepEqual([direkt.wiederholbar, direkt.unklar, direkt.message], [true, false, 'GEL-Import nicht angenommen (HTTP [depot])']);
    const dir = ordner(zugang);
    const laeufe = [];
    for (const [versuche, stand] of [[1, 'csv-bereit'], [2, 'csv-bereit'], [3, 'import-fehler']]) {
      laeufe.push(await lauf(dir, 'p', fetchImpl));
      const e = leseGelJournal(dir).sendungen[k.orderId];
      assert.deepEqual([e.versuche, e.status], [versuche, stand]);
    }
    assert.match(laeufe[2].meldungen.join(), /GEL-Import fehlgeschlagen/);
    assert.doesNotMatch(inspect([direkt, laeufe], { depth: 9 }) + journalText(dir), new RegExp(`(?<!\\d)${status}(?!\\d)`));
  }
  // Abgelehnte Anmeldung sperrt immer (Kontosperre), auch wenn das Passwort ein Wort aus der Meldung ist.
  const ablehnen = async () => { aufrufe += 1; return new Response('inkorrekt', { status: 200, headers: { 'set-cookie': 'x=1' } }); };
  let aufrufe = 0;
  const dir = ordner(ZUGANG);
  for (let i = 0; i < 2; i += 1) await lauf(dir, 'abgelehnt', ablehnen);
  assert.ok(leseGelJournal(dir).anmeldungAbgelehnt);
  const dir2 = ordner(ZUGANG);
  for (let i = 0; i < 2; i += 1) {
    const r = await gelAbholungLauf({ privat: dir2, jetzt, erzwingen: true, auftraege: [], statusAlle: {}, passwortLesen: () => 'abgelehnt', listeHolen: o => gelListeHolen({ ...o, fetchImpl: ablehnen }) });
    assert.doesNotMatch(r.fehler.join(), /abgelehnt/);
  }
  assert.equal(aufrufe, 2, 'je Weg genau ein Anmeldeversuch');
  /* eslint-enable no-await-in-loop */
});

test('Schluesselbund: Konto kommt aus der Konfiguration, ohne Konto keine Abfrage', () => {
  const aufrufe = [];
  const ausfuehren = (...a) => { aufrufe.push(a); return 'geheim\n'; };
  assert.equal(gelPasswort({ ...ZUGANG, ausfuehren }), 'geheim');
  assert.equal(aufrufe[0][1][aufrufe[0][1].indexOf('-a') + 1], ZUGANG.benutzer);
  assert.equal(gelPasswort({ ausfuehren }), null);
  assert.equal(aufrufe.length, 1);
});

test('Angelegte Sendung, die kein GEL-Fall mehr ist, wird genau einmal gemeldet', async () => {
  const angelegt = (extra = {}) => {
    const dir = privat();
    fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), KONFIG);
    fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal.json'), JSON.stringify({ schema: 1, sendungen: { 'gid://shopify/Order/1': { bestellung: '#9001', stand: 'alt', status: 'hochgeladen', sendungsnummern: ['4711'], ...extra } } }));
    return dir;
  };
  const lauf = (dir, extra = {}) => gelLauf({ privat: dir, kandidaten: [null], auftraege: [auftrag()], passwortLesen: () => 'x', hochladen: async () => { throw new Error('darf nicht'); }, jetzt, ...extra });

  const dir = angelegt();
  const r1 = await lauf(dir);
  assert.equal(r1.neu, 1);
  assert.match(r1.meldungen.join(), /#9001: Bestellung nach dem Anlegen geändert.*4711.*Nicht freigeben/);
  assert.ok(leseGelJournal(dir).sendungen['gid://shopify/Order/1'].geaendert);
  const r2 = await lauf(dir);
  assert.equal(r2.neu, 0);
  assert.equal(r2.meldungen.length, 1);

  assert.match((await lauf(angelegt(), { auftraege: [auftrag({ storniert: true })] })).meldungen.join(), /storniert/);
  // Nichts belegt: verschickt, nicht berechenbar, unbekannt, zu alt, nie angelegt.
  assert.equal((await lauf(angelegt(), { statusAlle: { 'gid://shopify/Order/1::L1': { status: 'raus' } } })).meldungen.length, 0);
  assert.equal((await lauf(angelegt(), { unberechnet: new Set(['gid://shopify/Order/1']) })).meldungen.length, 0);
  assert.equal((await lauf(angelegt(), { auftraege: [] })).meldungen.length, 0);
  assert.equal((await lauf(angelegt(), { auftraege: [auftrag({ datum: '2026-01-01T08:00:00Z' })] })).meldungen.length, 0);
  assert.equal((await lauf(angelegt({ status: 'csv-bereit' }))).meldungen.length, 0);
});
