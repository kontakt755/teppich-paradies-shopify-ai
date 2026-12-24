// Zweiter Speditionsauftrag per Mail-Entwurf, obwohl die Sendung im GEL-Portal liegt oder dort noch angelegt wird.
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
import { gelLauf, GEL_UNKLAR } from '../../../operations/lib/gel-portal.mjs';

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
async function umgebung(t, { konfig, portal } = {}) {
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
    shippingAddress: { name: 'Testkunde', address1: 'Testweg 1', zip: '10115', city: 'Berlin', country: 'Germany', countryCodeV2: 'DE', phone: '030 1234567' }, totalPriceSet: geld('60.00'), fulfillments: [],
    lineItems: { nodes: [{ id: li(1), sku: 'T-TEST-1', title: 'Testboden', quantity: 1200, currentQuantity: 1200, unfulfilledQuantity: 1200, customAttributes: [{ key: 'Maße', value: '300 × 400 cm' }, { key: 'Form', value: 'Rechteck' }], originalUnitPriceSet: geld('0.50'),
      variant: { id: 'gid://shopify/ProductVariant/1', sku: 'T-TEST-1', title: 'Grau', metafields: { nodes: [] }, lieferant: { nodes: [] },
        product: { id: 'gid://shopify/Product/1', handle: 'testboden-1', title: 'Testboden', productType: 'Teppichboden', grosshandel: { nodes: [] }, metafields: { nodes: [{ namespace: 'custom', key: 'preis_pro_001_qm', value: 'true' }] } } } }] },
  }] });
  schreibe('lexikon/produkte.json', { produkte: [{ handle: 'testboden-1', eigenschaften: { gesamtgewicht: '2 kg/m²', gesamtstaerke: '9 mm' } }] });
  schreibe('versandkosten/portale.json', { auftragsmail: { GEL: 'spedition@example.invalid' } });
  schreibe(path.relative(dir, postfachPfad(dir)), { host: 'mail.example.invalid', port: 465, benutzer: 'laden@example.invalid', passwort: 'erfunden', absender: 'laden@example.invalid' });
  if (konfig !== undefined) schreibe('sekretaer/gel-portal-konfig.json', konfig);
  if (portal !== undefined) schreibe('sekretaer/gel-portal.json', portal);
  const entwuerfe = [];
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => JETZT, shopifyZugang: async () => ({ proxy: versandAttrappe().proxy, art: 'client-credentials', scope: 'read_orders' }) });
  await api.einkaufAuftragsstatusSetzen({ orderId: BESTELLUNG, lineItemId: li(1), status: 'geliefert' }, CHEF);
  const takt = () => api.versandVorbereitungNachziehen({ senden: async () => {}, ablegen: async (_z, d) => { entwuerfe.push(String(d)); } });
  const karte = () => api.einkaufVersandVorbereitung(CHEF).kandidaten[0];
  return { dir, api, schreibe, entwuerfe, takt, karte };
}

for (const [name, lage] of Object.entries({
  'Konfiguration kaputt, Sendung schon im Portal': { konfig: KAPUTT, portal: journal('hochgeladen') },
  'Konfiguration kaputt, Upload war unterbrochen': { konfig: KAPUTT, portal: journal('hochladen') },
  'Konfiguration kaputt, Sendung wartet auf den Upload': { konfig: KAPUTT, portal: journal('csv-bereit') },
  'Konfiguration kaputt, neue Bestellung': { konfig: KAPUTT },
  'Journal kaputt': { konfig: KONFIG, portal: KAPUTT },
  'Journal ohne Sendungen lesbar': { konfig: KONFIG, portal: 'null' },
  'Konfiguration verschwunden, Portal war in Betrieb': { portal: journal('hochgeladen', {}, 'gid://shopify/Order/77') },
})) {
  test(`unklar (${name}): kein Entwurf, Karte sagt es, Knopf legt nichts an`, async (t) => {
    const u = await umgebung(t, lage);
    await u.takt();
    await u.takt();
    assert.equal(u.entwuerfe.length, 0);
    const k = u.karte();
    assert.equal(k.weg.weg, 'GEL');
    assert.equal(k.gelUnklar, GEL_UNKLAR);
    assert.equal(k.unterlagen.spedition, null, 'kein fertiger Auftragstext zum Kopieren');
    await assert.rejects(() => u.api.einkaufAuftragsstatusSetzen({ aktion: 'versandEntwurf', orderId: BESTELLUNG }, CHEF), { message: GEL_UNKLAR });
  });
}

test('Folge der kaputten Konfiguration: nach der Reparatur genau ein Auftrag, der im Portal', async (t) => {
  const u = await umgebung(t, { konfig: KAPUTT });
  await u.takt();
  u.schreibe('sekretaer/gel-portal-konfig.json', KONFIG);
  let uploads = 0;
  await gelLauf({ privat: u.dir, kandidaten: u.api._gelKandidaten(u.dir), jetzt: JETZT, passwortLesen: () => 'x', hochladen: async () => { uploads += 1; return { sendungsnummern: ['1'] }; } });
  await u.takt();
  assert.deepEqual([uploads, u.entwuerfe.length], [1, 0]);
  assert.equal(u.karte().gelUnklar, undefined);
});

for (const [name, lage, entwuerfe] of [
  ['Schalter an, Upload folgt', { konfig: KONFIG }, 0],
  ['Schalter an, schon im Portal', { konfig: KONFIG, portal: journal('hochgeladen') }, 0],
  ['Portal nicht erreichbar, Import aufgegeben', { konfig: KONFIG, portal: journal('import-fehler') }, 0],
  ['Anmeldung abgelehnt', { konfig: KONFIG, portal: journal('csv-bereit', { anmeldungAbgelehnt: '2026-12-04T09:00:00Z' }) }, 0],
  ['Anmeldeangabe fehlt', { konfig: { ...KONFIG, kunde: '' } }, 0],
  ['Schalter aus, nicht im Portal', { konfig: { aktiv: false } }, 1],
  ['Schalter aus, schon im Portal', { konfig: { aktiv: false }, portal: journal('hochgeladen') }, 0],
  ['Portal nie eingerichtet', {}, 1],
]) {
  test(`klar (${name}): ${entwuerfe} Entwurf wie bisher, Karte unveraendert`, async (t) => {
    const u = await umgebung(t, lage);
    await u.takt();
    await u.takt();
    assert.equal(u.entwuerfe.length, entwuerfe);
    const k = u.karte();
    assert.equal(k.gelUnklar, undefined);
    assert.match(k.unterlagen.spedition.text, /bitte um Abholung und Zustellung/);
  });
}
