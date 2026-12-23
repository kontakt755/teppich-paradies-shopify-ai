// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (siehe _testumgebung.mjs).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zeitfenster, avisTermin, planeAvisMails, AVIS_VERMERK } from '../lib/avis-termin.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { uebernehmen } from '../../../operations/lib/lieferbelege.mjs';
import { postfachPfad, avisVersandPfad, leseVersand } from '../../../operations/lib/nachfass-versand.mjs';
import { auftragsstatusPfad, leseAlle } from '../../../operations/lib/auftragsstatus.mjs';
import { starteSmtpAttrappe, rumpfText, betreffText } from '../../../operations/tests/smtp-attrappe.mjs';

// Nur erfundene Daten.
const KUNDE = 'Beispielweg 7a 12345 Musterdorf';
const avisText = (zeit = '12:54', { ort = KUNDE, tag = '17.12.26', zusatz = '' } = {}) => `Sehr geehrte Damen und Herren, Ihr bestellter Auftrag AB12 / 0007 wird Ihnen angeliefert! Adresse: Anlieferung Erika Muster ${ort} Siehe angehängtes PDF-Dokument. Anlieferung am ${tag}${zeit ? ` um ca. ${zeit} Uhr` : ''} ${zusatz}`;
const JETZT = new Date('2026-12-16T16:35:00Z');
const stammdaten = { lieferanten: { A: { avisIstVersand: true }, D: {} } };
const avis = (extra = {}) => ({ id: 'a1', art: 'avis', datum: '2026-12-16T16:00:00Z', lieferant: 'A', betreff: 'Avisierung Vorgang: AB12 0007 Ihre AuftragsNr: #1001', auszug: avisText(), zuordnung: { stufe: 'sicher', orderIds: ['o1'] }, ...extra });
const ware = (extra = {}) => ({ lineItemId: 'l1', lieferant: 'A', istMuster: false, eigenleistung: false, ...extra });
const kandidat = (extra = {}) => ({ orderId: 'o1', orderName: '#1001', kundenname: 'Erika Muster', plz: '12345', strasse: 'Beispielweg 7a', positionen: [ware()], ...extra });
const plane = (belege, { k = kandidat(), sendungen = [], jetzt = JETZT } = {}) => planeAvisMails({ belege, kandidaten: [k], stammdaten, sendungen, jetzt });

test('Zeitfenster: zwei volle Stunden, die Karenz von 30 Minuten liegt immer darin', () => {
  const f = z => { const x = zeitfenster(z); return x && `${x.von}-${x.bis}`; };
  assert.deepEqual(['12:54', '08:53', '11:47', '12:05', '12:30', '12:00'].map(f), ['12-14', '8-10', '11-13', '11-13', '12-14', '11-13']);
  for (let min = 60; min < 22 * 60; min += 1) {
    const x = zeitfenster(`${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`);
    assert.ok(x.von * 60 <= min - 30 && x.bis * 60 >= min + 30 && x.bis - x.von === 2, String(min));
  }
  assert.deepEqual([f('25:00'), f('0:10'), f('')], [null, null, null]);
});

test('Termin lesen: nur mit Uhrzeit, nie bei "am nächsten Werktag zugestellt" oder unmöglichem Datum', () => {
  assert.deepEqual(avisTermin(avis()), { tag: '2026-12-17', zeit: '12:54', von: 12, bis: 14 });
  assert.equal(avisTermin(avis({ auszug: avisText(null) })), null);
  assert.equal(avisTermin(avis({ auszug: avisText('12:54', { tag: '31.02.26' }) })), null);
  assert.equal(avisTermin(avis({ auszug: avisText('12:54', { zusatz: 'ihre Ware wird Ihnen am nächsten Werktag zugestellt' }) })), null);
});

test('Plan: Text wie vom Benutzer gewählt, ohne Lieferantennamen', () => {
  const [m] = plane([avis()]);
  assert.equal(m.betreff, 'Ihre Lieferung kommt am 17.12.2026 – Bestellung #1001');
  assert.equal(m.text, ['Guten Tag Erika Muster,', '', 'Ihre Bestellung #1001 wird laut Spedition angeliefert:', '', 'Donnerstag, 17.12.2026, zwischen 12 und 14 Uhr', '',
    'Bitte sorgen Sie dafür, dass jemand die Lieferung annehmen kann.', '', 'Durch Verkehr oder Wetter kann sich die Zeit verschieben.', '', 'Viele Grüße', 'Teppich Paradies Oranienburg'].join('\n'));
  assert.match(plane([avis()], { k: kandidat({ positionen: [ware(), ware({ lineItemId: 'l2', lieferant: 'D' })] }) })[0].text, /ein Teil Ihrer Bestellung #1001 wird laut Spedition/);
});

test('Plan: keine Mail ohne sichere Zuordnung, an fremde Adresse, zu spät, für Muster, bei Storno oder anderem Lieferanten', () => {
  const leer = (b, o) => assert.deepEqual(plane([].concat(b), o), []);
  leer(avis({ zuordnung: { stufe: 'vorschlag', orderIds: ['o1'] } }));
  leer(avis({ zuordnung: { stufe: 'sicher', orderIds: ['o1', 'o2'] } }));
  leer(avis({ auszug: avisText('12:54', { ort: 'Werkstatt Fremd Ringstr. 105 12345 Musterdorf' }) }));
  leer(avis({ lieferant: 'D' }));
  leer(avis(), { k: kandidat({ positionen: [ware({ istMuster: true })] }) });
  leer([avis(), avis({ id: 's1', art: 'storno' })]);
  leer(avis(), { jetzt: new Date('2026-12-17T11:00:00Z') }); // 12 Uhr Berlin: Fenster beginnt
  assert.equal(plane([avis()], { jetzt: new Date('2026-12-17T10:59:00Z') }).length, 1);
});

test('Plan: dieselbe Zeit nie doppelt, geänderte Zeit als Korrektur, nur die neueste Avisierung zählt', () => {
  const raus = { orderId: 'o1', vorgang: 'ab120007', stufe: '2026-12-17 12-14', status: 'vermerkt' };
  assert.equal(plane([avis()])[0].vorgang, raus.vorgang);
  assert.deepEqual(plane([avis(), avis({ id: 'a2' })], { sendungen: [raus] }), []);
  assert.deepEqual(plane([avis({ auszug: avisText('12:45') })], { sendungen: [{ ...raus, status: 'sendet' }] }), [], 'andere Minute, gleiches Fenster');
  const neu = plane([avis(), avis({ id: 'a2', datum: '2026-12-16T16:20:00Z', auszug: avisText('15:10') })], { sendungen: [raus] });
  assert.equal(neu.length, 1);
  assert.match(neu[0].betreff, /^Neue Lieferzeit: 17\.12\.2026, zwischen 14 und 16 Uhr/);
  assert.match(neu[0].text, /neue Lieferzeit genannt/);
  const fehler = { ...raus, status: 'fehler' };
  assert.equal(plane([avis()], { sendungen: [fehler, fehler] }).length, 1);
  assert.deepEqual(plane([avis()], { sendungen: [fehler, fehler, fehler] }), []);
});

function umgebung() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-avis-mail-'));
  const schreibe = (teil, daten) => { const f = path.join(dir, teil); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(daten), { mode: 0o600 }); };
  const mf = (key, value) => ({ namespace: 'einkauf', key, value });
  schreibe('bestelluebersicht/orders.json', { orders: [{
    id: 'gid://shopify/Order/9001', name: '#9001', createdAt: '2026-12-10T10:00:00Z', cancelledAt: null, test: false, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
    customer: { id: 'gid://shopify/Customer/1', displayName: 'Erika Muster', email: 'kunde@example.invalid' },
    shippingAddress: { name: 'Erika Muster', address1: 'Beispielweg 7a', zip: '12345', city: 'Musterdorf', country: 'Germany', countryCodeV2: 'DE' },
    totalPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } }, fulfillments: [],
    lineItems: { nodes: [{ id: 'gid://shopify/LineItem/1', sku: 'TEST-A-1', title: 'Testboden', variantTitle: 'Natur', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1, customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } },
      variant: { id: 'gid://shopify/ProductVariant/1', sku: 'TEST-A-1', title: 'Natur', metafields: { nodes: [mf('lieferant', 'A')] }, lieferant: { nodes: [] }, product: { id: 'gid://shopify/Product/1', handle: 'testboden', title: 'Testboden', metafields: { nodes: [] }, grosshandel: { nodes: [] } } } }] },
  }] });
  schreibe('lieferanten/stammdaten.json', { version: 1, lieferanten: { A: { name: 'Lieferant A', postfachDomains: ['lieferant-a.example'], avisIstVersand: true } } });
  const uhr = { jetzt: JETZT };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, env: {}, now: () => uhr.jetzt });
  const mail = (id, zeit, datum) => uebernehmen([{ id, threadId: id, von: 'innendienst@lieferant-a.example', datum, betreff: 'Avisierung Vorgang: AB12 0007 Ihre AuftragsNr: #9001', text: avisText(zeit), anhaenge: [], quelle: 'lieferant' }], { privatDir: dir, jetzt: uhr.jetzt, lieferantenDomains: ['lieferant-a.example'] });
  return { dir, uhr, api, mail, schreibe, schalter: avisMail => schreibe('lieferbelege/einstellungen.json', { vermerke: 'scharf', still: 'aus', avisMail }),
    postfach: port => schreibe(path.relative(dir, postfachPfad(dir)), { host: '127.0.0.1', port, sicherheit: 'keine', benutzer: 'kontakt@example.invalid', passwort: 'platzhalter-1', absender: 'kontakt@example.invalid' }),
    protokoll: () => leseVersand(avisVersandPfad(dir)).sendungen };
}

test('Versand: trocken sendet nichts, scharf genau eine Mail mit Vermerk, geänderte Zeit eine Korrektur', async () => {
  const u = umgebung();
  u.mail('m1', '12:54', '2026-12-16T16:00:00Z');
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    u.schalter(undefined);
    assert.deepEqual([(await u.api.avisMailsSenden()).modus, (await u.api.avisMailsSenden()).geplant, s.nachrichten.length], ['trocken', 1, 0]);
    u.schalter('scharf');
    assert.equal((await u.api.avisMailsSenden()).gesendet, 1);
    assert.ok(s.nachrichten[0].an.some(a => a.includes('kunde@example.invalid')));
    assert.match(betreffText(s.nachrichten[0].daten), /17\.12\.2026 – Bestellung #9001/);
    assert.match(rumpfText(s.nachrichten[0].daten), /zwischen 12 und 14 Uhr/);
    assert.deepEqual(u.protokoll().map(x => [x.status, x.von, x.stufe]), [['vermerkt', 'Belegdienst', '2026-12-17 12-14']]);
    assert.ok(JSON.stringify(leseAlle(auftragsstatusPfad(u.dir))).includes(AVIS_VERMERK) || JSON.stringify(u.api.kundenBestellungen()).includes(AVIS_VERMERK), 'Vermerk im Verlauf');
    u.mail('m2', '12:54', '2026-12-16T16:10:00Z');
    assert.equal((await u.api.avisMailsSenden()).geplant, 0);
    u.mail('m3', '15:10', '2026-12-16T16:20:00Z');
    assert.equal((await u.api.avisMailsSenden()).gesendet, 1);
    assert.match(betreffText(s.nachrichten[1].daten), /Neue Lieferzeit/);
    u.schalter('aus');
    assert.equal((await u.api.avisMailsSenden()).modus, 'aus');
  } finally { await s.schliessen(); }
});

test('Versand: unklarer Ausgang sperrt, eine eindeutige Ablehnung wird wiederholt', async () => {
  for (const [unklar, erwartet] of [[true, 0], [false, 1]]) {
    const u = umgebung();
    u.mail('m1', '12:54', '2026-12-16T16:00:00Z');
    u.postfach(1); u.schalter('scharf');
    const r = await u.api.avisMailsSenden({ senden: async () => { throw Object.assign(new Error('Testfehler'), { unklar }); } });
    assert.deepEqual([r.unklar, r.fehler], unklar ? [1, 0] : [0, 1]);
    assert.equal((await u.api.avisMailsSenden({ modus: 'trocken' })).geplant, erwartet);
  }
});
