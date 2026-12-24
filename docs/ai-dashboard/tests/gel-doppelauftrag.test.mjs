// Je Sendung hoechstens ein Auftragsweg: GEL-Portal oder Mail-Entwurf an die Spedition, nie beides.
// Nur erfundene Daten; Postfach, Portal, Telegram und Schluesselbund sind ersetzt.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { versandAttrappe, BESTELLUNG, li } from '../../../operations/tests/versand-attrappe.mjs';
import { postfachPfad } from '../../../operations/lib/nachfass-versand.mjs';
import { gelLauf, gelMeldungenQuittieren, leseGelJournal, ENTWURF_DA } from '../../../operations/lib/gel-portal.mjs';

const JETZT = new Date('2026-12-04T10:00:00Z');
const CHEF = { name: 'Chef', rolle: 'inhaber' };
const KONFIG = { aktiv: true, depot: '901', kunde: '90011', benutzer: 'Testkonto Beispiel' };
const KAPUTT = '{kaputt';
const journal = (status, extra = {}, id = BESTELLUNG) => ({ version: 1, sendungen: { [id]: { bestellung: '#T5001', status, stand: 'x' } }, ...extra });

// `security` durch eine Attrappe ersetzen: der echte Schluesselbund wird nie gefragt.
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-gel-bin-'));
fs.writeFileSync(path.join(bin, 'security'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
test.after(() => fs.rmSync(bin, { recursive: true, force: true }));
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;

/** Ein versandbereiter Teppich 300 x 400 cm (Weg GEL), Auftragsmail und Postfach hinterlegt. */
async function umgebung(t, { konfig, portal, entwurf = false, telefon = '030 1234567' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-gel-doppel-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const schreibe = (datei, inhalt) => {
    const f = path.join(dir, datei);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt), { mode: 0o600 });
  };
  const geld = amount => ({ shopMoney: { amount, currencyCode: 'EUR' } });
  schreibe('bestelluebersicht/orders.json', { orders: [{
    id: BESTELLUNG, name: '#T5001', createdAt: '2026-12-01T10:00:00Z', tags: [], displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], shippingLine: { title: 'Standard' },
    customer: { id: 'gid://shopify/Customer/1', displayName: 'Testkunde', email: 'testkunde@example.invalid', phone: null },
    shippingAddress: { name: 'Testkunde', address1: 'Testweg 1', zip: '10115', city: 'Berlin', country: 'Germany', countryCodeV2: 'DE', phone: telefon }, totalPriceSet: geld('60.00'), fulfillments: [],
    lineItems: { nodes: [{ id: li(1), sku: 'T-TEST-1', title: 'Testboden', quantity: 1200, currentQuantity: 1200, unfulfilledQuantity: 1200, customAttributes: [{ key: 'Maße', value: '300 × 400 cm' }, { key: 'Form', value: 'Rechteck' }], originalUnitPriceSet: geld('0.50'),
      variant: { id: 'gid://shopify/ProductVariant/1', sku: 'T-TEST-1', title: 'Grau', metafields: { nodes: [] }, lieferant: { nodes: [] },
        product: { id: 'gid://shopify/Product/1', handle: 'testboden-1', title: 'Testboden', productType: 'Teppichboden', grosshandel: { nodes: [] }, metafields: { nodes: [{ namespace: 'custom', key: 'preis_pro_001_qm', value: 'true' }] } } } }] },
  }] });
  schreibe('lexikon/produkte.json', { produkte: [{ handle: 'testboden-1', eigenschaften: { gesamtgewicht: '2 kg/m²', gesamtstaerke: '9 mm' } }] });
  schreibe('versandkosten/portale.json', { auftragsmail: { GEL: 'spedition@example.invalid' } });
  schreibe(path.relative(dir, postfachPfad(dir)), { host: 'mail.example.invalid', port: 465, benutzer: 'laden@example.invalid', passwort: 'erfunden', absender: 'laden@example.invalid' });
  if (konfig !== undefined) schreibe('sekretaer/gel-portal-konfig.json', konfig);
  if (portal !== undefined) schreibe('sekretaer/gel-portal.json', portal);
  if (entwurf) schreibe('sekretaer/versand-vorbereitung.json', { version: 1, nummern: {}, entwuerfe: { [BESTELLUNG]: { am: '2026-12-03T10:00:00Z', weg: 'GEL', stand: 'x', basis: 'x', fehlt: [] } } });
  const entwuerfe = [];
  const ablegen = async (_z, d) => { entwuerfe.push(String(d)); };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => JETZT, entwurfAblegen: ablegen, shopifyZugang: async () => ({ proxy: versandAttrappe().proxy, art: 'client-credentials', scope: 'read_orders' }) });
  await api.einkaufAuftragsstatusSetzen({ orderId: BESTELLUNG, lineItemId: li(1), status: 'geliefert' }, CHEF);
  const takt = () => api.versandVorbereitungNachziehen({ senden: async () => {} });
  const karte = () => api.einkaufVersandVorbereitung(CHEF).kandidaten[0];
  const knopf = () => api.einkaufAuftragsstatusSetzen({ aktion: 'versandEntwurf', orderId: BESTELLUNG }, CHEF);
  /** Portal-Lauf mit Attrappe: Zahl der Uploads und die Meldungen (gleich quittiert, wie nach der Zustellung). */
  const portalLauf = async (fehler = null) => {
    let uploads = 0;
    const r = await gelLauf({ privat: dir, kandidaten: api._gelKandidaten(dir), jetzt: JETZT, passwortLesen: () => 'x', ablegen, hochladen: async () => { uploads += 1; if (fehler) throw fehler; return { sendungsnummern: ['1'] }; } });
    gelMeldungenQuittieren(dir, r.meldungen);
    return { uploads, meldungen: r.meldungen, fehler: r.fehler };
  };
  const speditionsmails = () => entwuerfe.filter(d => /spedition@example\.invalid/.test(d)).length;
  return { dir, api, schreibe, takt, karte, knopf, portalLauf, speditionsmails };
}

const UNKLAR = datei => new RegExp(`^Unklar, ob die Sendung schon im GEL-Portal angelegt ist .*muss die Datei ${datei.replaceAll('.', '\\.')} .*Ordner „sekretaer“.*Claude oder Codex`);
const KONF = UNKLAR('gel-portal-konfig.json'); const JOUR = UNKLAR('gel-portal.json');
const IM_PORTAL = /^Für diese Bestellung ist schon eine Sendung im GEL-Portal angelegt/;
const UEBER_PORTAL = /^Der Auftrag läuft über das GEL-Portal, nicht per Mail\.$/;
const aus = { aktiv: false };

// Gesperrt: kein Speditionsentwurf (Takt und Knopf), Karte nennt den Grund statt des Auftragstextes.
for (const [name, lage, grund] of [
  ['Konfiguration kaputt, Sendung schon im Portal', { konfig: KAPUTT, portal: journal('hochgeladen') }, KONF],
  ['Konfiguration kaputt, Upload war unterbrochen', { konfig: KAPUTT, portal: journal('hochladen') }, KONF],
  ['Konfiguration kaputt, Sendung wartet auf den Upload', { konfig: KAPUTT, portal: journal('csv-bereit') }, KONF],
  ['Konfiguration kaputt, neue Bestellung', { konfig: KAPUTT }, KONF],
  ['Journal kaputt', { konfig: KONFIG, portal: KAPUTT }, JOUR],
  ['Journal ohne Sendungen lesbar', { konfig: KONFIG, portal: 'null' }, JOUR],
  ['Journal kaputt, Schalter aus', { konfig: aus, portal: KAPUTT }, JOUR],
  ['Konfiguration verschwunden, Portal war in Betrieb', { portal: journal('hochgeladen', {}, 'gid://shopify/Order/77') }, KONF],
  ['Schalter an, Upload folgt', { konfig: KONFIG }, UEBER_PORTAL],
  ['Schalter an, schon im Portal', { konfig: KONFIG, portal: journal('hochgeladen') }, IM_PORTAL],
  ['Schalter an, Upload unterbrochen', { konfig: KONFIG, portal: journal('hochladen') }, /^Upload wurde unterbrochen/],
  ['Schalter an, Telefon fehlt', { konfig: KONFIG, telefon: null }, /^GEL-Sendung noch nicht angelegt, es fehlt: .*Telefon/],
  ['Import fehlgeschlagen, Bestellung danach geändert (neuer Versuch)', { konfig: KONFIG, portal: journal('import-fehler') }, UEBER_PORTAL],
  ['Anmeldung abgelehnt', { konfig: KONFIG, portal: journal('csv-bereit', { anmeldungAbgelehnt: '2026-12-04T09:00:00Z' }) }, UEBER_PORTAL],
  ['Anmeldeangabe fehlt', { konfig: { ...KONFIG, kunde: '' } }, UEBER_PORTAL],
  ['Schalter an, Entwurf schon da', { konfig: KONFIG, entwurf: true }, /^Für diese Sendung gibt es schon einen Mail-Entwurf an die Spedition – erst klären, dann anlegen\./],
  ['Schalter aus, schon im Portal', { konfig: aus, portal: journal('hochgeladen') }, IM_PORTAL],
  ['Schalter aus, Upload unterbrochen', { konfig: aus, portal: journal('hochladen') }, /^Upload wurde unterbrochen/],
  ['im Portal und trotzdem ein Entwurf', { konfig: KONFIG, portal: journal('hochgeladen'), entwurf: true }, /Mail-Entwurf an die Spedition bereit – nicht absenden\.$/],
]) {
  test(`gesperrt (${name}): kein Speditionsentwurf, Karte nennt den Grund, Knopf legt nichts an`, async (t) => {
    const u = await umgebung(t, lage);
    await u.takt();
    await u.takt();
    const k = u.karte();
    assert.equal(k.weg.weg, 'GEL');
    assert.match(k.gel.text, grund);
    assert.doesNotMatch(k.gel.text, /\/Users\/|\/home\//);
    assert.equal(k.unterlagen.spedition, null, 'kein fertiger Auftragstext zum Kopieren');
    await assert.rejects(u.knopf, { message: k.gel.text });
    assert.equal(u.speditionsmails(), 0);
  });
}

for (const [name, lage] of [
  ['Schalter aus, nicht im Portal', { konfig: aus }],
  ['Portal nie eingerichtet', {}],
]) {
  test(`ohne Portal (${name}): genau ein Entwurf wie bisher`, async (t) => {
    const u = await umgebung(t, lage);
    await u.takt();
    await u.takt();
    assert.equal((await u.knopf()).schon, true, 'der Knopf legt keinen zweiten an');
    assert.equal(u.speditionsmails(), 1);
    assert.equal(u.karte().gel, null);
    assert.match(u.karte().unterlagen.spedition.text, /bitte um Abholung und Zustellung/);
  });
}

// Die vier Wege, auf denen frueher zwei Auftraege entstanden.
for (const [name, start, danach] of [
  ['Konfiguration kaputt, dann repariert', { konfig: KAPUTT }, u => u.schreibe('sekretaer/gel-portal-konfig.json', KONFIG)],
  ['Telefon fehlt, dann nachgetragen', { konfig: KONFIG, telefon: null }, (u) => {
    const f = path.join(u.dir, 'bestelluebersicht', 'orders.json');
    const o = JSON.parse(fs.readFileSync(f, 'utf8')); o.orders[0].shippingAddress.phone = '030 1234567';
    u.schreibe('bestelluebersicht/orders.json', o);
  }],
]) {
  test(`Folge (${name}): genau ein Auftrag, der im Portal`, async (t) => {
    const u = await umgebung(t, start);
    await u.takt();
    assert.equal((await u.portalLauf()).uploads, 0);
    danach(u);
    assert.equal((await u.portalLauf()).uploads, 1);
    await u.takt();
    assert.equal((await u.portalLauf()).uploads, 0);
    assert.equal(u.speditionsmails(), 0);
    assert.match(u.karte().gel.text, IM_PORTAL);
  });
}
for (const [name, start, zwischen] of [
  ['Schalter aus, dann an', { konfig: aus }, null],
  ['Konfiguration nie da, dann angelegt', {}, null],
  ['Entwurf, dann Stoerung, dann behoben', { konfig: aus }, KAPUTT],
]) {
  test(`Folge (${name}): genau ein Auftrag, der Entwurf; kein stiller Upload, einmal gemeldet`, async (t) => {
    const u = await umgebung(t, start);
    await u.takt();
    if (zwischen) { u.schreibe('sekretaer/gel-portal-konfig.json', zwischen); await u.takt(); await u.portalLauf(); }
    u.schreibe('sekretaer/gel-portal-konfig.json', KONFIG);
    const a = await u.portalLauf(); const b = await u.portalLauf();
    assert.deepEqual([a.uploads, b.uploads, u.speditionsmails()], [0, 0, 1]);
    assert.deepEqual([a.meldungen, b.meldungen], [[`#T5001: ${ENTWURF_DA}`], []]);
    const k = u.karte();
    assert.equal(k.gel.text, ENTWURF_DA);
    assert.equal(k.gel.entwurf, true);
  });
}

test('Import fehlgeschlagen: kein Entwurf, Karte schickt ins Portal, kein zweiter Versuch', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG });
  assert.equal((await u.portalLauf(new Error('GEL-Import: keine importierbare Zeile (eingelesen 1)'))).uploads, 1);
  await u.takt();
  assert.equal((await u.portalLauf()).uploads, 0);
  assert.equal(u.karte().gel.text, 'GEL-Import fehlgeschlagen – bitte im Portal von Hand anlegen.');
  await assert.rejects(u.knopf, /im Portal von Hand anlegen/);
  assert.equal(u.speditionsmails(), 0);
});

test('Entwurfsliste nicht lesbar: kein Upload, Fehler im Protokoll', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG });
  u.schreibe('sekretaer/versand-vorbereitung.json', KAPUTT);
  const r = await u.portalLauf();
  assert.equal(r.uploads, 0);
  assert.match(r.fehler.join(), /versand-vorbereitung\.json nicht lesbar – nicht hochgeladen/);
});

test('Versandbericht nennt die Sperre', async (t) => {
  const u = await umgebung(t, { konfig: KAPUTT });
  await u.takt();
  const z = JSON.parse(fs.readFileSync(path.join(u.dir, 'sekretaer', 'versand-vorbereitung.json'), 'utf8'));
  assert.equal(z.kandidaten[0].gel, 'GEL-Portal unklar – nachsehen');
});

test('Telegram: kaputtes Journal und verschwundene Konfiguration je Stoerung einmal, Journal bleibt unberuehrt', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG, portal: KAPUTT });
  const journalDatei = path.join(u.dir, 'sekretaer', 'gel-portal.json');
  const a = await u.portalLauf(); const b = await u.portalLauf();
  assert.equal(a.uploads + b.uploads, 0);
  assert.match(a.meldungen.join('|'), /^gel-portal\.json nicht lesbar: kein gültiges JSON – bis das behoben ist/);
  assert.deepEqual(b.meldungen, []);
  assert.ok(b.fehler.length, 'im Protokoll bleibt der Fehler sichtbar');
  assert.equal(fs.readFileSync(journalDatei, 'utf8'), KAPUTT);
  u.schreibe('sekretaer/gel-portal.json', journal('hochgeladen'));
  await u.portalLauf();
  u.schreibe('sekretaer/gel-portal.json', KAPUTT);
  assert.equal((await u.portalLauf()).meldungen.length, 1, 'neue Stoerung, neue Meldung');

  u.schreibe('sekretaer/gel-portal.json', journal('hochgeladen'));
  fs.rmSync(path.join(u.dir, 'sekretaer', 'gel-portal-konfig.json'));
  const weg = (await u.portalLauf()).meldungen;
  assert.equal(weg.filter(m => /^gel-portal-konfig\.json fehlt, obwohl schon Sendungen hochgeladen wurden/.test(m)).length, 1);
  assert.equal((await u.portalLauf()).meldungen.length, 0);
  // Schalter bewusst aus: still, und eine spaetere Stoerung ist wieder neu.
  u.schreibe('sekretaer/gel-portal-konfig.json', aus);
  assert.equal((await u.portalLauf()).meldungen.length, 0);
  assert.equal(leseGelJournal(u.dir).zugangGemeldet, undefined);
  u.schreibe('sekretaer/gel-portal-konfig.json', KAPUTT);
  assert.equal((await u.portalLauf()).meldungen.length, 1);
});
