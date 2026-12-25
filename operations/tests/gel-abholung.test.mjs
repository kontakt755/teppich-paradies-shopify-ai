// GEL-Abholung automatisch buchen (operations/lib/gel-abholung.mjs) - nur erfundene Daten, kein Portal, kein Shopify.
import '../../scripts/test-kein-netz.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leseGelListe, istFreigegeben, planeAbholung, gelAbholungLauf, listenUrl, leseAbholZustand, gelListeHolen } from '../lib/gel-abholung.mjs';
import { trageSendungNach } from '../lib/versand.mjs';
import { versandAttrappe, BESTELLUNG } from './versand-attrappe.mjs';

const zeile = (snr, ref, status) => `<tr class="x"><td id="tdSts1" title="Sendungsstatus: ${status}">A</td><td title="Sendungsdatum: 10.12.2026">10.12.2026</td>`
  + `<td class="minWidth " title="Auftragsnummer: ${snr}">${snr}</td><td title="Referenz: ${ref}">${ref}</td><td title="Empfänger">Max Muster</td></tr>`;
const LISTE = `<table><tr><th>S</th><th title="Referenz">Referenz</th></tr>
${zeile('1000000001', '#5001', 'Versandauftrag ist abholbereit')}
${zeile('1000000002', '#5002', 'In Bearbeitung')}
${zeile('1000000003', '', 'Versandauftrag ist abholbereit')}
<tr><td>Summe: 3 Sendungen</td></tr></table>`;

test('liest Sendungsnummer, Referenz und Status je Zeile; Kopf- und Summenzeilen fallen weg', () => {
  const z = leseGelListe(LISTE);
  assert.deepEqual(z.map(x => [x.snr, x.referenz, istFreigegeben(x)]), [['1000000001', '#5001', true], ['1000000002', '#5002', false], ['1000000003', '', true]]);
});

test('Listenadresse: letzte 45 Tage, alle Status, ohne geloeschte', () => {
  const u = new URL(listenUrl(new Date('2026-12-10T10:00:00Z')));
  assert.equal(u.searchParams.get('p_date_from'), '26.10.2026');
  assert.equal(u.searchParams.get('p_date_to'), '10.12.2026');
  assert.equal(u.searchParams.get('p_status_type'), '0');
});

const auftrag = (o = {}) => ({ id: BESTELLUNG, name: '#5001', positionen: [
  { lineItemId: 'L1', menge: 1, wegVorschlag: 'uns' }, { lineItemId: 'L2', menge: 1, istMuster: true }, { lineItemId: 'L3', menge: 1, eigenleistung: true },
], ...o });
const key = id => `${BESTELLUNG}::${id}`;
const zeilen = leseGelListe(LISTE);

test('freigegeben + Ware noch nicht raus: buchen mit Ware und Eigenleistung, ohne Muster', () => {
  const p = planeAbholung({ zeilen, auftraege: [auftrag()] });
  assert.equal(p.length, 1);
  assert.deepEqual([p[0].art, p[0].snr, p[0].lineItemIds], ['buchen', '1000000001', ['L1', 'L3']]);
});

test('In Bearbeitung und Sendung ohne Bestellreferenz bleiben unberuehrt', () => {
  const p = planeAbholung({ zeilen, auftraege: [auftrag(), auftrag({ id: 'gid://shopify/Order/5002', name: '#5002' })] });
  assert.ok(!p.some(x => x.snr === '1000000002' || x.snr === '1000000003'));
});

test('schon raus ohne Nummer: nachtragen; mit Nummer: nichts; schon erledigte Sendung: gar nicht', () => {
  const raus = { [key('L1')]: { orderId: BESTELLUNG, lineItemId: 'L1', status: 'raus' }, [key('L3')]: { orderId: BESTELLUNG, lineItemId: 'L3', status: 'raus' } };
  assert.deepEqual(planeAbholung({ zeilen, auftraege: [auftrag()], statusAlle: raus }).map(x => [x.art, x.lineItemIds]), [['nachtragen', ['L1']]]);
  raus[key('L1')].sendungsnummer = '1000000001';
  assert.equal(planeAbholung({ zeilen, auftraege: [auftrag()], statusAlle: raus })[0].art, 'nichts');
  assert.equal(planeAbholung({ zeilen, auftraege: [auftrag()], erledigt: { 1000000001: {} } }).length, 0);
});

test('Kettler-Weg wird gebucht, Referenz mit Namenszusatz zaehlt', () => {
  const z = leseGelListe(zeile('1000000009', '#5001 - Muster', 'Versandauftrag ist abholbereit'));
  const p = planeAbholung({ zeilen: z, auftraege: [auftrag({ positionen: [{ lineItemId: 'L1', menge: 1, wegVorschlag: 'kettler' }, { lineItemId: 'L3', menge: 0, eigenleistung: true }] })] });
  assert.deepEqual([p[0].art, p[0].lineItemIds], ['buchen', ['L1', 'L3']]);
});

test('Direktlieferung des Herstellers, Testbestellung und Storno werden nicht gebucht', () => {
  assert.equal(planeAbholung({ zeilen, auftraege: [auftrag({ positionen: [{ lineItemId: 'L1', menge: 1, wegVorschlag: 'hersteller' }] })] })[0].grund, 'keine Ware, die wir verschicken');
  assert.equal(planeAbholung({ zeilen, auftraege: [auftrag({ testbestellung: true })] })[0].art, 'nichts');
  assert.equal(planeAbholung({ zeilen, auftraege: [auftrag({ storniert: true })] })[0].art, 'nichts');
});

// Erfundene Anmeldeangaben; die echten stehen nur in der privaten Konfiguration.
const ZUGANG = Object.freeze({ depot: '901', kunde: '90011', benutzer: 'Testkonto Beispiel' });
function privatDir({ aktiv = true, zugang = ZUGANG } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gel-abholung-'));
  fs.mkdirSync(path.join(d, 'sekretaer'));
  fs.writeFileSync(path.join(d, 'sekretaer', 'gel-portal-konfig.json'), JSON.stringify({ aktiv, ...zugang }));
  return d;
}
const TAG = new Date('2026-12-10T09:00:00Z'); // 10 Uhr Berlin

test('Lauf bucht je Sendung genau einmal, haelt den Abstand und ruft nachts nicht ab', async () => {
  const privat = privatDir();
  const gebucht = [];
  const lauf = jetzt => gelAbholungLauf({ privat, jetzt, auftraege: [auftrag()], statusAlle: {}, passwortLesen: () => 'x', listeHolen: async () => zeilen,
    buchen: async s => { gebucht.push(s.snr); return { status: 'gebucht', text: 'gebucht' }; }, nachtragen: async () => ({ status: 'nachgetragen' }) });
  const r = await lauf(TAG);
  assert.deepEqual([r.abgerufen, r.gebucht, gebucht], [true, 1, ['1000000001']]);
  assert.equal((await lauf(new Date(TAG.getTime() + 10 * 60_000))).abgerufen, false, 'vor Ablauf des Abstands');
  assert.equal((await lauf(new Date(TAG.getTime() + 31 * 60_000))).gebucht, 0, 'zweiter Abruf bucht nicht erneut');
  assert.equal((await lauf(new Date('2026-12-10T22:00:00Z'))).abgerufen, false, 'nachts');
  assert.deepEqual(gebucht, ['1000000001']);
  assert.equal(leseAbholZustand(privat).sendungen['1000000001'].status, 'gebucht');
});

test('ohne Schalter nichts; abgelehnte Anmeldung wird nie wiederholt', async () => {
  let abrufe = 0;
  const holen = async () => { abrufe += 1; throw new Error('GEL-Anmeldung abgelehnt (HTTP 200)'); };
  const basis = { auftraege: [], statusAlle: {}, passwortLesen: () => 'x', listeHolen: holen, buchen: async () => ({}), nachtragen: async () => ({}) };
  assert.equal((await gelAbholungLauf({ ...basis, privat: privatDir({ aktiv: false }), jetzt: TAG })).abgerufen, false);
  const privat = privatDir();
  await gelAbholungLauf({ ...basis, privat, jetzt: TAG });
  await gelAbholungLauf({ ...basis, privat, jetzt: new Date(TAG.getTime() + 3_600_000) });
  assert.equal(abrufe, 1);
});

test('Anmeldeangabe fehlt: Fehler mit Feldname, weder Schluesselbund noch Portal, keine Sperre, erst nach dem Abstand wieder', async () => {
  const privat = privatDir({ zugang: { ...ZUGANG, benutzer: '' } });
  let aufrufe = 0;
  const lauf = jetzt => gelAbholungLauf({ privat, jetzt, auftraege: [auftrag()], statusAlle: {}, passwortLesen: () => { aufrufe += 1; return 'x'; }, listeHolen: async () => { aufrufe += 1; return zeilen; }, buchen: async () => { aufrufe += 1; }, nachtragen: async () => { aufrufe += 1; } });
  const r = await lauf(TAG);
  assert.deepEqual([r.abgerufen, r.fehler], [false, ['GEL-Zugang unvollständig: in gel-portal-konfig.json fehlt benutzer']]);
  assert.deepEqual((await lauf(new Date(TAG.getTime() + 60_000))).fehler, [], 'nicht jede Minute');
  assert.equal(aufrufe, 0);
  assert.equal(leseAbholZustand(privat).anmeldungAbgelehnt, undefined);
});

test('Liste holen: Anmeldung mit den Angaben aus der Konfiguration', async () => {
  const aufrufe = [];
  const fetchImpl = async (url, opt) => {
    aufrufe.push({ url, opt });
    return url.endsWith('/gel/dologinCustomer') ? new Response('', { status: 302, headers: { location: '/gel/customer/start.jsp', 'set-cookie': 'JSESSIONID=abc' } }) : new Response(LISTE, { status: 200 });
  };
  assert.equal((await gelListeHolen({ zugang: ZUGANG, passwort: 'x', fetchImpl, jetzt: TAG })).length, 3);
  const login = new URLSearchParams(aufrufe[0].opt.body);
  assert.deepEqual([login.get('depot'), login.get('knr'), login.get('username')], [ZUGANG.depot, ZUGANG.kunde, ZUGANG.benutzer]);
  await assert.rejects(gelListeHolen({ passwort: 'x', fetchImpl, jetzt: TAG }), /GEL-Zugang unvollständig/);
  assert.equal(aufrufe.length, 2, 'ohne Angaben kein Aufruf');
});

test('Bestellung (noch) nicht im Export: kommt beim naechsten Abruf wieder', async () => {
  const privat = privatDir();
  const basis = { privat, statusAlle: {}, passwortLesen: () => 'x', listeHolen: async () => zeilen, nachtragen: async () => ({}) };
  let n = 0;
  await gelAbholungLauf({ ...basis, jetzt: TAG, auftraege: [], buchen: async () => { n += 1; return { status: 'gebucht' }; } });
  await gelAbholungLauf({ ...basis, jetzt: new Date(TAG.getTime() + 31 * 60_000), auftraege: [auftrag()], buchen: async () => { n += 1; return { status: 'gebucht' }; } });
  assert.equal(n, 1);
});

test('trageSendungNach: genau eine Sendung ohne Nummer bekommt Nummer und GEL-Link, ohne Kundenmail', async () => {
  const a = versandAttrappe({ sendungen: [{ id: 'gid://shopify/Fulfillment/1' }] });
  const r = await trageSendungNach(a.proxy, { orderId: BESTELLUNG, sendungsnummer: '1000000001', versanddienst: 'GEL' });
  assert.equal(r.status, 'nachgetragen');
  const link = a.aufrufe.find(x => x.name === 'VersandLink');
  assert.equal(link.variables.trackingInfoInput.url, 'https://www.gel-express.de/de/sendungsverfolgung/?snr=1000000001');
  assert.ok(!a.aufrufe.some(x => x.name === 'VersandBuchen'));
});

test('trageSendungNach: zwei Sendungen ohne Nummer = mehrdeutig, nichts geschrieben', async () => {
  const a = versandAttrappe({ sendungen: [{ id: 'gid://shopify/Fulfillment/1' }, { id: 'gid://shopify/Fulfillment/2' }] });
  assert.equal((await trageSendungNach(a.proxy, { orderId: BESTELLUNG, sendungsnummer: '1000000001', versanddienst: 'GEL' })).status, 'mehrdeutig');
  assert.ok(!a.aufrufe.some(x => x.name === 'VersandLink'));
});
