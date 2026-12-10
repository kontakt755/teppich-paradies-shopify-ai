// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (siehe _testumgebung.mjs).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { postfachPfad, lieferterminVersandPfad, leseVersand } from '../../../operations/lib/nachfass-versand.mjs';
import { auftragsstatusPfad, setzeStatus, setzeBelegvermerke } from '../../../operations/lib/auftragsstatus.mjs';
import { starteSmtpAttrappe, rumpfText, betreffText } from '../../../operations/tests/smtp-attrappe.mjs';

// Nur erfundene Daten: Testkunden unter example.invalid, Produktnamen erfunden, Platzhalter statt Passwort.
const mf = (namespace, key, value) => ({ namespace, key, value });
const position = id => ({
  id: `gid://shopify/LineItem/${id}`, sku: `TEST-D-${id}`, title: `Testteppich ${id}`, variantTitle: 'Natur', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/${id}`, sku: `TEST-D-${id}`, title: 'Natur', metafields: { nodes: [mf('einkauf', 'lieferant', 'D')] }, lieferant: { nodes: [] },
    product: { id: `gid://shopify/Product/${id}`, handle: `testteppich-${id}`, title: `Testteppich ${id}`, metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
});
const bestellung = (nr, positionen, extra = {}) => ({
  id: `gid://shopify/Order/${nr}`, name: `#${nr}`, createdAt: '2026-11-17T10:00:00Z', cancelledAt: null, test: false,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: `gid://shopify/Customer/${nr}`, displayName: 'Erika Mustermann', email: `kunde${nr}@example.invalid` },
  totalPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: positionen }, ...extra,
});
const ORDER = n => `gid://shopify/Order/${n}`;
const LINE = n => `gid://shopify/LineItem/${n}`;
const VERMERK = 'Kunde über Liefertermin informiert';
const ANGABEN = { kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } };

function umgebung() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-liefertermin-mail-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [
    bestellung(9001, [position(9001)]),
    bestellung(9002, [position(9002)]),
    bestellung(9003, [position(9003)], { customer: { id: 'gid://shopify/Customer/9003', displayName: 'Max Mustermann', email: null } }),
    bestellung(9004, [position(9041), position(9042)]),
  ] }));
  const uhr = { jetzt: new Date('2026-11-20T10:00:00Z') };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, env: {}, now: () => uhr.jetzt });
  const f = auftragsstatusPfad(dir);
  // `line`: Position der Bestellung (Standard: die einzige, gleiche Nummer wie die Bestellung).
  const bestellt = (n, line = n) => setzeStatus(f, { orderId: ORDER(n), lineItemId: LINE(line), status: 'bestellt', actor: 'Person Eins', ueber: 'kunde', jetzt: new Date('2026-11-18T09:00:00Z') });
  const geliefert = (n, line = n) => setzeStatus(f, { orderId: ORDER(n), lineItemId: LINE(line), status: 'geliefert', actor: 'Person Eins', jetzt: uhr.jetzt });
  const ab = (n, liefertermin = '2026-12-18', angaben = ANGABEN, line = n) => setzeBelegvermerke(f, [{ orderId: ORDER(n), lineItemId: LINE(line), art: 'ab', belegId: `b${line}-${liefertermin}`,
    datum: '2026-11-19T08:00:00.000Z', menge: null, liefertermin, angaben, grund: `#${n} im PDF` }], { jetzt: uhr.jetzt });
  const zeile = n => api.kundenBestellungen().zeilen.find(z => z.orderId === ORDER(n));
  const postfach = (port, extra = {}) => {
    fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
    fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: '127.0.0.1', port, sicherheit: 'keine', benutzer: 'kontakt@example.invalid', passwort: 'platzhalter-1',
      absender: 'kontakt@example.invalid', unterschrift: 'Ihr Team von Teppich Paradies', ...extra }), { mode: 0o600 });
  };
  const protokoll = () => leseVersand(lieferterminVersandPfad(dir));
  return { dir, uhr, api, bestellt, geliefert, ab, zeile, postfach, protokoll };
}
const anna = { name: 'Anna', rolle: 'mitarbeiter' };

test('Liefertermin senden: eine Mail mit dem Text aus dem Dialog, Empfaenger aus den Bestelldaten, Vermerk im Verlauf, derselbe Termin nie zweimal', async () => {
  const u = umgebung();
  u.bestellt(9001); u.ab(9001);
  // Rolle, Anmeldung, Postfach: ohne geht nichts raus.
  await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, { name: 'Lena', rolle: 'lesen' }), e => e.status === 403);
  await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, null), e => e.status === 403);
  await assert.rejects(u.api.kundenLieferterminSenden({}, anna), e => e.status === 400);
  await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna), e => e.status === 409 && /postfach\.json/.test(e.message));

  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    const vermerk = `${VERMERK}: Versand ab Werk ca. Ende KW 51 (bis 18.12.)`;
    // Pruefungen vor dem Versand: Platzhalter, Betreff in einer Zeile, veralteter Dialog, unbekannte Bestellung.
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001), betreff: 'Hallo', text: 'Guten Tag {Nachname}' }, anna), e => e.status === 400 && /Platzhalter/.test(e.message));
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001), betreff: 'Zwei\nZeilen', text: 'Hallo' }, anna), e => e.status === 400);
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001), vermerk: `${VERMERK}: Liefertermin 01.12.2026`, betreff: 'x', text: 'y' }, anna), e => e.status === 409 && /neu laden/.test(e.message));
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(4711) }, anna), e => e.status === 404);
    assert.equal(s.nachrichten.length, 0);
    assert.deepEqual(u.protokoll().sendungen, []);

    // Eine Adresse aus dem Browser zaehlt nicht: der Empfaenger kommt aus der Bestellung.
    const r = await u.api.kundenLieferterminSenden({ orderId: ORDER(9001), vermerk, an: 'fremd@example.invalid', betreff: ' Liefertermin für Ihre Bestellung #9001 ', text: 'Guten Tag Frau Mustermann,\r\n\r\nangepasster Text.\r\n\r\nAnna' }, anna);
    assert.deepEqual([r.ok, r.an, r.kopie, r.vermerk, r.verlaufFehler], [true, 'kunde9001@example.invalid', 'kontakt@example.invalid', vermerk, null]);
    assert.equal(s.nachrichten.length, 1);
    const n = s.nachrichten[0];
    assert.deepEqual(n.an, ['kunde9001@example.invalid', 'kontakt@example.invalid']);
    assert.equal(betreffText(n.daten), 'Liefertermin für Ihre Bestellung #9001');
    assert.equal(rumpfText(n.daten).replace(/\r\n/g, '\n'), 'Guten Tag Frau Mustermann,\n\nangepasster Text.\n\nAnna');
    // Vermerk im Verlauf mit dem Namen des Absenders; Protokoll "vermerkt".
    const notiz = u.zeile(9001).verlaufNotizen.at(-1);
    assert.deepEqual([notiz.text, notiz.von], [vermerk, 'Anna']);
    assert.deepEqual(u.protokoll().sendungen.map(x => [x.orderName, x.stufe, x.status, x.von, x.an]), [['#9001', vermerk, 'vermerkt', 'Anna', 'kunde9001@example.invalid']]);

    // Zweiter Klick: derselbe Termin geht nicht noch einmal raus.
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna), e => e.status === 409 && /schon am 20\.11\.2026/.test(e.message));
    assert.equal(s.nachrichten.length, 1);

    // Neue AB mit anderem Termin: der neue Termin darf raus - ohne Text mit dem Vorschlag aus der AB.
    u.uhr.jetzt = new Date('2026-12-10T10:00:00Z');
    u.ab(9001, '2027-01-15', { kw: { woche: 2, jahr: 2027 }, art: 'versand' });
    const r2 = await u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna);
    assert.equal(r2.vermerk, `${VERMERK}: Versand ab Werk KW 2 (11.01.–15.01.)`);
    assert.equal(r2.kopie, null, 'die Woche mit Kopie ist vorbei');
    assert.match(rumpfText(s.nachrichten.at(-1).daten).replace(/\r\n/g, '\n'), /^Guten Tag Erika Mustermann,\n\nzu Ihrer Bestellung #9001 haben wir die Auftragsbestätigung des Herstellers erhalten\.\n\nIhr Artikel „[^“]+“ verlässt das Werk voraussichtlich in der Kalenderwoche 2 /);
    assert.equal(s.nachrichten.length, 2);
  } finally { await s.schliessen(); }
});

test('Liefertermin senden: ohne Termin, ohne Adresse, storniert oder schon von Hand vermerkt geht nichts raus', async () => {
  const u = umgebung();
  u.bestellt(9001); u.ab(9001);
  u.bestellt(9002);
  u.bestellt(9003); u.ab(9003);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9002) }, anna), e => e.status === 409 && /keine Auftragsbestätigung/.test(e.message));
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9003) }, anna), e => e.status === 409 && /keine E-Mail-Adresse/.test(e.message));
    // Am Telefon mitgeteilt und von Hand vermerkt: dieselbe Auskunft geht nicht noch per Mail raus.
    await u.api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId: ORDER(9001), schritt: 'notiz', notiz: `${VERMERK}: Versand ab Werk ca. Ende KW 51 (bis 18.12.)` }, anna);
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna), e => e.status === 409 && /schon am 20\.11\.2026 mitgeteilt/.test(e.message));
    assert.equal(s.nachrichten.length, 0);
    assert.deepEqual(u.protokoll().sendungen, []);
  } finally { await s.schliessen(); }
});

test('Liefertermin senden: Postfach lehnt ab -> 502, Protokoll "fehler", kein Vermerk, erneuter Versuch geht', async () => {
  const u = umgebung();
  u.bestellt(9001); u.ab(9001);
  const kaputt = await starteSmtpAttrappe({ authFehlschlag: true });
  try {
    u.postfach(kaputt.port);
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna), e => e.status === 502 && !/platzhalter-1/.test(e.message));
    assert.deepEqual(u.protokoll().sendungen.map(x => x.status), ['fehler']);
    assert.equal((u.zeile(9001).verlaufNotizen || []).length, 0);
  } finally { await kaputt.schliessen(); }
  const heil = await starteSmtpAttrappe();
  try {
    u.postfach(heil.port);
    const r = await u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna);
    assert.equal(r.ok, true);
    assert.equal(heil.nachrichten.length, 1);
    assert.deepEqual(u.protokoll().sendungen.map(x => x.status), ['fehler', 'vermerkt']);
  } finally { await heil.schliessen(); }
});

test('Liefertermin senden: nach einer Teillieferung geht der unveraenderte Termin der uebrigen Position nicht noch einmal raus', async () => {
  const u = umgebung();
  u.bestellt(9004, 9041); u.ab(9004, '2026-11-27', { art: 'ankunft' }, 9041);
  u.bestellt(9004, 9042); u.ab(9004, '2026-12-18', ANGABEN, 9042);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    const r = await u.api.kundenLieferterminSenden({ orderId: ORDER(9004) }, anna);
    assert.equal(r.vermerk, `${VERMERK}: Anlieferung beim Kunden 27.11.2026 · Versand ab Werk ca. Ende KW 51 (bis 18.12.)`);
    assert.equal(s.nachrichten.length, 1);
    // Position 1 ist da: der Vermerk nennt nur noch KW 51 - den kennt der Kunde schon.
    u.uhr.jetzt = new Date('2026-11-27T12:00:00Z');
    u.geliefert(9004, 9041);
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9004) }, anna), e => e.status === 409 && /schon am 20\.11\.2026/.test(e.message));
    assert.equal(s.nachrichten.length, 1);
    // Aendert sich der Termin der uebrigen Position, darf der neue raus.
    u.ab(9004, '2027-01-15', { kw: { woche: 2, jahr: 2027 }, art: 'versand' }, 9042);
    const r2 = await u.api.kundenLieferterminSenden({ orderId: ORDER(9004) }, anna);
    assert.equal(r2.vermerk, `${VERMERK}: Versand ab Werk KW 2 (11.01.–15.01.)`);
    assert.equal(s.nachrichten.length, 2);
  } finally { await s.schliessen(); }
});

test('Liefertermin senden: kehrt ein Termin zurueck (A, B, wieder A), darf er raus - gesperrt ist nur, was der Kunde zuletzt bekam', async () => {
  const u = umgebung();
  u.bestellt(9001); u.ab(9001);
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    await u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna);
    u.uhr.jetzt = new Date('2026-11-25T10:00:00Z');
    u.ab(9001, '2027-01-15', { kw: { woche: 2, jahr: 2027 }, art: 'versand' });
    await u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna);
    u.uhr.jetzt = new Date('2026-11-27T10:00:00Z');
    u.ab(9001);
    const r = await u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna);
    assert.equal(r.vermerk, `${VERMERK}: Versand ab Werk ca. Ende KW 51 (bis 18.12.)`);
    assert.equal(s.nachrichten.length, 3);
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna), e => e.status === 409 && /schon am 27\.11\.2026/.test(e.message));
    assert.equal(s.nachrichten.length, 3);
  } finally { await s.schliessen(); }
});

test('Liefertermin senden: ein abgelaufener Termin geht nicht mehr als "voraussichtlich" raus', async () => {
  const u = umgebung();
  u.bestellt(9001); u.ab(9001, '2026-11-27', { art: 'ankunft' });
  const s = await starteSmtpAttrappe();
  try {
    u.postfach(s.port);
    // Am Tag selbst noch erlaubt, am Tag danach nicht mehr (Berlin).
    u.uhr.jetzt = new Date('2026-11-27T23:30:00Z');
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna), e => e.status === 409 && /27\.11\.2026\) ist schon vorbei/.test(e.message));
    await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001), betreff: 'x', text: 'eigener Text' }, anna), e => e.status === 409);
    assert.equal(s.nachrichten.length, 0);
    assert.deepEqual(u.protokoll().sendungen, []);
    u.uhr.jetzt = new Date('2026-11-27T08:00:00Z');
    assert.equal((await u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna)).ok, true);
    assert.equal(s.nachrichten.length, 1);
  } finally { await s.schliessen(); }
});

test('Liefertermin senden: bleibt die Antwort des Mailservers nach der Uebergabe aus, sperrt der Termin - kein zweiter Versuch per Klick', async () => {
  const u = umgebung();
  u.bestellt(9001); u.ab(9001);
  u.postfach(2525);
  const gesendet = [];
  const unklar = async (zugang, mail) => { gesendet.push(mail); throw Object.assign(new Error('Keine Antwort vom Mailserver innerhalb von 30 s'), { unklar: true }); };
  await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna, { senden: unklar }), e => e.status === 502 && /Unklar, ob die E-Mail rausging/.test(e.message));
  assert.deepEqual(u.protokoll().sendungen.map(x => x.status), ['sendet']);
  assert.equal(u.protokoll().ersterVersandAm, null);
  await assert.rejects(u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna, { senden: unklar }), e => e.status === 409 && /offen, ob sie rausging/.test(e.message));
  assert.equal(gesendet.length, 1);
  // Hat sich der Termin geaendert, ist der neue eine neue Auskunft und darf raus.
  u.ab(9001, '2027-01-15', { kw: { woche: 2, jahr: 2027 }, art: 'versand' });
  assert.equal((await u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna, { senden: async () => ({ messageId: '<1@example.invalid>' }) })).ok, true);
  assert.deepEqual(u.protokoll().sendungen.map(x => x.status), ['sendet', 'vermerkt']);
});

test('Liefertermin senden: zwei Sendungen zur selben Zeit behalten beide ihren Protokolleintrag', async () => {
  const u = umgebung();
  u.bestellt(9001); u.ab(9001);
  u.bestellt(9002); u.ab(9002);
  u.postfach(2525);
  const warte = ms => new Promise(r => setTimeout(r, ms));
  const senden = ms => async () => { await warte(ms); return { messageId: `<${ms}@example.invalid>` }; };
  const ben = { name: 'Ben', rolle: 'mitarbeiter' };
  const [a, b] = await Promise.all([
    u.api.kundenLieferterminSenden({ orderId: ORDER(9001) }, anna, { senden: senden(60) }),
    u.api.kundenLieferterminSenden({ orderId: ORDER(9002) }, ben, { senden: senden(5) }),
  ]);
  assert.deepEqual([a.ok, b.ok], [true, true]);
  assert.deepEqual(u.protokoll().sendungen.map(x => [x.orderName, x.status, x.von]).sort(), [['#9001', 'vermerkt', 'Anna'], ['#9002', 'vermerkt', 'Ben']]);
  assert.ok(u.protokoll().ersterVersandAm);
});

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('Server: POST /api/kunden/liefertermin-senden steht in der write-Liste (ohne Anmeldung 401, lesen 403, mitarbeiter erreicht die Pruefung)', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-liefertermin-server-'));
  let liste = benutzerAnlegen([], { name: 'Lena Lesend', kuerzel: 'lena', passwort: 'platzhalter-lesen-1', rolle: 'lesen' });
  liste = benutzerAnlegen(liste, { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mitarbeiter-1', rolle: 'mitarbeiter' });
  schreibeBenutzer(liste, path.join(privat, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = privat;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=liefertermin');
  delete process.env.TP_DASHBOARD_PASSWORT;
  await mitServer(mod.requestHandler, async (base) => {
    const anmelden = async (name, passwort) => {
      const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort }) });
      assert.equal(r.status, 200);
      return r.headers.get('set-cookie').split(';')[0];
    };
    const senden = (keks, methode = 'POST') => fetch(`${base}/api/kunden/liefertermin-senden`, { method: methode, headers: { 'content-type': 'application/json', ...(keks ? { cookie: keks } : {}) },
      ...(methode === 'POST' ? { body: JSON.stringify({ orderId: 'gid://shopify/Order/7' }) } : {}) });
    assert.equal((await senden(null)).status, 401);
    assert.equal((await senden(await anmelden('lena', 'platzhalter-lesen-1'))).status, 403);
    const mona = await anmelden('mona', 'platzhalter-mitarbeiter-1');
    // Ohne Postfach antwortet der Server 409 statt zu senden; per GET gibt es die Route nicht.
    const nein = await senden(mona);
    assert.equal(nein.status, 409);
    assert.match((await nein.json()).error || '', /postfach\.json/);
    assert.notEqual((await senden(mona, 'GET')).status, 200);
  });
});
