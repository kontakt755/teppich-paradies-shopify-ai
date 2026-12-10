// Erfundene Kunden, kein Netz: fetch und Schluesselbund sind ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gelKandidat, gelLauf, gelHochladen, leseGelJournal, gelMeldungenQuittieren, gelMeldungenPortion } from '../lib/gel-portal.mjs';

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
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), '{"aktiv":true}');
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
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), '{"aktiv":true}');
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
  fs.writeFileSync(path.join(dir2, 'sekretaer', 'gel-portal-konfig.json'), '{"aktiv":true}');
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
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), '{"aktiv":true}');
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-abholung.json'), JSON.stringify({ version: 1, sendungen: {}, anmeldungAbgelehnt: '2026-12-09T09:00:00Z' }));
  let hoch = 0;
  const k = gelKandidat({ auftrag: auftrag(), roh, datenFuer: daten, jetzt });
  await gelLauf({ privat: dir, kandidaten: [k], passwortLesen: () => 'x', hochladen: async () => { hoch += 1; }, jetzt });
  assert.equal(hoch, 0);
});

test('Lauf: beim Speichern abgebrochen bleibt fuer immer gesperrt, auch nach geaenderter Bestellung', async () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sekretaer', 'gel-portal-konfig.json'), '{"aktiv":true}');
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
    try { await gelHochladen({ csv: 'x', dateiname: 'x.csv', passwort: 'p', fetchImpl }); return null; } catch (e) { return e; }
  };
  assert.equal((await lauf('upload')).wiederholbar, true);
  assert.equal((await lauf('vorschau')).wiederholbar, true);
  const beimSpeichern = await lauf('speichern');
  assert.equal(beimSpeichern.wiederholbar, false);
  assert.equal(beimSpeichern.unklar, true);
});

test('Meldungen: Portion passt in eine Nachricht, nichts geht verloren', () => {
  const viele = Array.from({ length: 60 }, (_, i) => `#${9000 + i}: ${'x'.repeat(90)}`);
  const teil = gelMeldungenPortion(viele);
  assert.ok(teil.length > 1 && teil.length < 60);
  assert.ok(teil.join('\n').length <= 3500);
  assert.deepEqual(teil, viele.slice(0, teil.length));
  assert.equal(gelMeldungenPortion(['y'.repeat(9000)]).length, 1);
});
