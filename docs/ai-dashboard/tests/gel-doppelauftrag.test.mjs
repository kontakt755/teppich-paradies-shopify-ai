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
import { gelLauf, gelMeldungenQuittieren, leseGelJournal, mailauftragText } from '../../../operations/lib/gel-portal.mjs';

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
async function umgebung(t, { konfig, portal, entwurf = false, telefon = '030 1234567', bestellung = () => {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-gel-doppel-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const schreibe = (datei, inhalt) => {
    const f = path.join(dir, datei);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt), { mode: 0o600 });
  };
  const geld = amount => ({ shopMoney: { amount, currencyCode: 'EUR' } });
  const auftrag = {
    id: BESTELLUNG, name: '#T5001', createdAt: '2026-12-01T10:00:00Z', tags: [], displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], shippingLine: { title: 'Standard' },
    customer: { id: 'gid://shopify/Customer/1', displayName: 'Testkunde', email: 'testkunde@example.invalid', phone: null },
    shippingAddress: { name: 'Testkunde', address1: 'Testweg 1', zip: '10115', city: 'Berlin', country: 'Germany', countryCodeV2: 'DE', phone: telefon }, totalPriceSet: geld('60.00'), fulfillments: [],
    lineItems: { nodes: [{ id: li(1), sku: 'T-TEST-1', title: 'Testboden', quantity: 1200, currentQuantity: 1200, unfulfilledQuantity: 1200, customAttributes: [{ key: 'Maße', value: '300 × 400 cm' }, { key: 'Form', value: 'Rechteck' }], originalUnitPriceSet: geld('0.50'),
      variant: { id: 'gid://shopify/ProductVariant/1', sku: 'T-TEST-1', title: 'Grau', metafields: { nodes: [] }, lieferant: { nodes: [] },
        product: { id: 'gid://shopify/Product/1', handle: 'testboden-1', title: 'Testboden', productType: 'Teppichboden', grosshandel: { nodes: [] }, metafields: { nodes: [{ namespace: 'custom', key: 'preis_pro_001_qm', value: 'true' }] } } } }] },
  };
  bestellung(auftrag);
  schreibe('bestelluebersicht/orders.json', { orders: [auftrag] });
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
  const u = {}; // `u.api` laesst sich austauschen (Neustart)
  const takt = () => u.api.versandVorbereitungNachziehen({ senden: async () => {} });
  const karte = () => u.api.einkaufVersandVorbereitung(CHEF).kandidaten[0];
  const knopf = () => u.api.einkaufAuftragsstatusSetzen({ aktion: 'versandEntwurf', orderId: BESTELLUNG }, CHEF);
  /** Portal-Lauf mit Attrappe: Zahl der Uploads und die Meldungen (gleich quittiert, wie nach der Zustellung). */
  const portalLauf = async (fehler = null) => {
    let uploads = 0;
    const r = await gelLauf({ privat: dir, kandidaten: u.api._gelKandidaten(dir), jetzt: JETZT, passwortLesen: () => 'x', ablegen, hochladen: async () => { uploads += 1; if (fehler) throw fehler; return { sendungsnummern: ['1'] }; } });
    gelMeldungenQuittieren(dir, r.meldungen);
    return { uploads, meldungen: r.meldungen, fehler: r.fehler };
  };
  const speditionsmails = () => entwuerfe.filter(d => /spedition@example\.invalid/.test(d)).length;
  Object.assign(u, { dir, api, schreibe, takt, karte, knopf, portalLauf, speditionsmails });
  return u;
}

const UNKLAR = datei => new RegExp(`^Unklar, ob die Sendung schon im GEL-Portal angelegt ist .*muss die Datei ${datei.replaceAll('.', '\\.')} .*Ordner „sekretaer“.*Claude oder Codex`);
const KONF = UNKLAR('gel-portal-konfig.json'); const JOUR = UNKLAR('gel-portal.json');
const IM_PORTAL = /^Für diese Bestellung ist schon eine Sendung im GEL-Portal angelegt/;
const UEBER_PORTAL = /^Der Auftrag läuft über das GEL-Portal, nicht per Mail\.$/;
const PASSWORT = /noch nicht angelegt, Störung: GEL-Passwort fehlt im Schlüsselbund\. Solange wird nichts hochgeladen/;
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
  ['Passwort fehlt', { konfig: KONFIG }, PASSWORT],
  ['Schalter an, schon im Portal', { konfig: KONFIG, portal: journal('hochgeladen') }, IM_PORTAL],
  ['Schalter an, Upload unterbrochen', { konfig: KONFIG, portal: journal('hochladen') }, /^Upload wurde unterbrochen/],
  ['Schalter an, Telefon fehlt', { konfig: KONFIG, telefon: null }, /^GEL-Sendung noch nicht angelegt, es fehlt: .*Telefon/],
  ['Import fehlgeschlagen, Bestellung danach geändert (neuer Versuch)', { konfig: KONFIG, portal: journal('import-fehler') }, PASSWORT],
  ['Anmeldung abgelehnt', { konfig: KONFIG, portal: journal('csv-bereit', { anmeldungAbgelehnt: '2026-12-04T09:00:00Z' }) }, /noch nicht angelegt, Störung: GEL-Anmeldung abgelehnt/],
  ['Anmeldeangabe fehlt', { konfig: { ...KONFIG, kunde: '' } }, /noch nicht angelegt, Störung: GEL-Zugang unvollständig: in gel-portal-konfig\.json fehlt kunde\./],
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

test('Schalter an, nichts hält den Upload auf: Karte sagt "läuft über das GEL-Portal"', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG });
  assert.match(u.karte().gel.text, UEBER_PORTAL);
  assert.equal(u.karte().gel.kurz, null);
  assert.equal((await u.portalLauf()).uploads, 1);
});

/** Was im Versandbericht (Schnappschuss des letzten Takts) zur Sendung steht. */
const imBericht = u => JSON.parse(fs.readFileSync(path.join(u.dir, 'sekretaer', 'versand-vorbereitung.json'), 'utf8')).kandidaten[0].gel;

for (const [name, lage, grund, beheben] of [
  ['Anmeldung abgelehnt', { konfig: KONFIG, portal: journal('csv-bereit', { anmeldungAbgelehnt: 'x' }) }, /Anmeldung abgelehnt/, u => u.schreibe('sekretaer/gel-portal.json', journal('csv-bereit'))],
  ['Anmeldung bei der Abholung abgelehnt', { konfig: KONFIG, abholung: { version: 1, sendungen: {}, anmeldungAbgelehnt: 'x' } }, /Anmeldung abgelehnt/, u => fs.rmSync(path.join(u.dir, 'sekretaer/gel-abholung.json'))],
  ['Ablage der Abholung kaputt', { konfig: KONFIG, abholung: KAPUTT }, /gel-abholung\.json nicht lesbar/, u => fs.rmSync(path.join(u.dir, 'sekretaer/gel-abholung.json'))],
  ['Anmeldeangabe fehlt', { konfig: { ...KONFIG, depot: '' } }, /fehlt depot/, u => u.schreibe('sekretaer/gel-portal-konfig.json', KONFIG)],
  ['Passwort fehlt', { konfig: KONFIG }, /Passwort fehlt/, () => {}],
  ['Konfiguration kaputt', { konfig: KAPUTT }, /gel-portal-konfig\.json repariert|GEL-Portal unklar/, u => u.schreibe('sekretaer/gel-portal-konfig.json', KONFIG)],
]) {
  test(`Stoerung (${name}): steht auf Karte und im Bericht, solange sie besteht, danach ein Upload`, async (t) => {
    const u = await umgebung(t, lage);
    if (lage.abholung) u.schreibe('sekretaer/gel-abholung.json', lage.abholung);
    for (let i = 0; i < 4; i += 1) await u.takt();
    assert.match(u.karte().gel.text, grund);
    assert.match(imBericht(u), grund);
    beheben(u);
    assert.equal((await u.portalLauf()).uploads, 1);
    assert.match(u.karte().gel.text, IM_PORTAL);
    assert.equal(u.speditionsmails(), 0);
  });
}

// Was der Dienst nie anlegt, darf nicht still liegen bleiben: Auftragstext und Entwurf wie ohne Portal.
const masse = (b, l) => (a) => { const p = a.lineItems.nodes[0]; p.customAttributes[0].value = `${b} × ${l} cm`; p.quantity = p.currentQuantity = p.unfulfilledQuantity = Math.round(b * l / 100); };
const vorTagen = n => (a) => { a.createdAt = new Date(JETZT - n * 86_400_000).toISOString(); };
const NICHT_IM_DIENST = {
  'Bestellung älter als 90 Tage': vorTagen(91),
  'Stück zu groß, 400 × 1500 cm': masse(400, 1500),
  'Stück zu groß, 205 × 2500 cm': masse(205, 2500),
};
for (const [name, bestellung] of Object.entries(NICHT_IM_DIENST)) {
  for (const [lage, konfig] of [['Schalter an', KONFIG], ['Konfiguration kaputt', KAPUTT]]) {
    test(`kein Fall fuer den Dienst (${name}, ${lage}): Auftragstext und ein Entwurf, kein Upload`, async (t) => {
      const u = await umgebung(t, { konfig, bestellung });
      assert.deepEqual(u.api._gelKandidaten(u.dir), []);
      assert.equal(u.karte().gel, null);
      await u.takt();
      await u.takt();
      assert.match(u.karte().unterlagen.spedition.text, /bitte um Abholung und Zustellung/);
      assert.equal((await u.knopf()).schon, true);
      assert.deepEqual([(await u.portalLauf()).uploads, u.speditionsmails()], [0, 1]);
    });
  }
}

test('jeder Ausschluss des Dienstes: Karte zeigt Auftragstext oder Grund, "läuft über das Portal" nur mit Upload', async (t) => {
  const lieferung = (a, o) => { Object.assign(a.shippingAddress, o); };
  const faelle = {
    ...NICHT_IM_DIENST,
    'genau 90 Tage': vorTagen(90),
    'normal': () => {},
    'Testbestellung': (a) => { a.test = true; },
    'storniert': (a) => { a.cancelledAt = '2026-12-02T10:00:00Z'; },
    'Abholung im Laden': (a) => { a.shippingLine.title = 'Abholung im Laden'; },
    'Packstation': a => lieferung(a, { address1: 'Packstation 101' }),
    'klein genug fuer GLS': masse(100, 150),
    'ohne Mass': (a) => { a.lineItems.nodes[0].customAttributes = []; },
    'Sonderform': (a) => { a.lineItems.nodes[0].customAttributes[1].value = 'Sonderform'; },
    'Telefon fehlt': a => lieferung(a, { phone: null }),
    'Strasse fehlt': a => lieferung(a, { address1: null }),
    'PLZ fehlt': a => lieferung(a, { zip: null }),
    'Name fehlt': a => lieferung(a, { name: null }),
  };
  const pruefe = async (name, u) => {
    const k = u.karte();
    if (!k || !['GEL', 'Spedition'].includes(k.weg?.weg)) return 'keine Speditionskarte';
    const uploads = (await u.portalLauf()).uploads;
    if (k.gel === null) {
      assert.ok(k.unterlagen.spedition?.text, `${name}: weder Auftragstext noch Grund`);
      assert.equal(uploads, 0, `${name}: Auftragstext und Upload zugleich`);
      return 'Auftragstext';
    }
    assert.equal(UEBER_PORTAL.test(k.gel.text), uploads === 1, `${name}: ${k.gel.text}`);
    if (!uploads) assert.ok(k.gel.kurz, `${name}: Grund fehlt im Versandbericht`);
    return uploads ? 'Portal' : 'Grund';
  };
  const ergebnis = {};
  for (const [name, bestellung] of Object.entries(faelle)) ergebnis[name] = await pruefe(name, await umgebung(t, { konfig: KONFIG, bestellung }));
  assert.equal(ergebnis.normal, 'Portal');
  assert.equal(ergebnis['Telefon fehlt'], 'Grund');
  for (const name of Object.keys(NICHT_IM_DIENST)) assert.equal(ergebnis[name], 'Auftragstext', name);

  // Ein kuenftiger Ausschluss, den hier noch niemand kennt: der Dienst laesst die Bestellung aus oder scheitert daran.
  const neu = await umgebung(t, { konfig: KONFIG });
  neu.api._gelKandidaten = () => [];
  assert.equal(await pruefe('neuer Ausschluss', neu), 'Auftragstext');
  const kaputt = await umgebung(t, { konfig: KONFIG });
  const echt = kaputt.api._gelKandidaten;
  kaputt.api._gelKandidaten = (_d, _k, unberechnet) => { unberechnet?.add(BESTELLUNG); return []; };
  assert.equal(await pruefe('nicht berechenbar', kaputt), 'Grund');
  kaputt.api._gelKandidaten = () => { throw new Error('x'); };
  assert.match(kaputt.karte().gel.text, /konnte diese Sendung nicht für das GEL-Portal berechnen/);
  kaputt.api._gelKandidaten = echt;
  t.diagnostic(JSON.stringify(ergebnis));
});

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
    assert.deepEqual([a.meldungen, b.meldungen], [[`#T5001: ${mailauftragText({ art: 'entwurf' })}`], []]);
    const k = u.karte();
    assert.equal(k.gel.text, mailauftragText({ art: 'entwurf' }));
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

// Auftragstext kopiert = vielleicht selbst verschickt: sperrt wie ein Entwurf, bis ein Mensch es aufhebt.
const setze = (u, was, wer = CHEF) => u.api.einkaufAuftragsstatusSetzen({ orderId: BESTELLUNG, ...was }, wer);
const KOPIERT = mailauftragText({ art: 'kopiert', am: JETZT.toISOString() });
const kopiere = u => setze(u, { aktion: 'versandVorbereitet', art: 'kopiert', weg: 'GEL' });
const hebeAuf = (u, wer) => setze(u, { aktion: 'versandMailAufheben', am: u.karte().gel?.mail?.am ?? null }, wer);
/** Neuer Dienst auf demselben Ordner: was nur im Speicher stand, ist weg. */
const neustart = (u) => { u.api = createApi({ gh: async () => '', root: u.dir, privatDirPath: u.dir, now: () => JETZT, entwurfAblegen: async () => { throw new Error('kein Entwurf erwartet'); }, shopifyZugang: async () => ({ proxy: versandAttrappe().proxy, art: 'client-credentials', scope: 'read_orders' }) }); };
const zustandVon = u => JSON.parse(fs.readFileSync(path.join(u.dir, 'sekretaer', 'versand-vorbereitung.json'), 'utf8'));

for (const [name, start, danach] of [
  ['Schalter aus, dann an', { konfig: aus }, u => u.schreibe('sekretaer/gel-portal-konfig.json', KONFIG)],
  ['zu groß, dann Maß berichtigt', { konfig: KONFIG, bestellung: masse(400, 1500) }, (u) => {
    const f = path.join(u.dir, 'bestelluebersicht', 'orders.json');
    const o = JSON.parse(fs.readFileSync(f, 'utf8')); masse(400, 300)(o.orders[0]);
    u.schreibe('bestelluebersicht/orders.json', o);
  }],
]) {
  test(`Auftragstext kopiert (${name}): kein Upload, einmal gemeldet; aufgehoben: genau ein Upload, auch mit Neustart`, async (t) => {
    const u = await umgebung(t, start);
    assert.match(u.karte().unterlagen.spedition.text, /bitte um Abholung/);
    await kopiere(u);
    danach(u);
    neustart(u);
    const a = await u.portalLauf(); const b = await u.portalLauf();
    assert.deepEqual([a.uploads, b.uploads, a.meldungen, b.meldungen], [0, 0, [`#T5001: ${KOPIERT}`], []]);
    const k = u.karte();
    assert.equal(k.gel.text, KOPIERT);
    assert.equal(k.unterlagen.spedition, null);

    await hebeAuf(u);
    assert.deepEqual(zustandVon(u).mailAufgehoben[BESTELLUNG], { am: JETZT.toISOString(), wer: 'Chef', art: 'kopiert' });
    neustart(u);
    assert.match(u.karte().gel.text, UEBER_PORTAL);
    assert.match(u.karte().gel.vermerk, /^Von Chef am 04\.12\.2026.* 11:00 bestätigt: nicht per Mail beauftragt\.$/);
    assert.equal((await u.portalLauf()).uploads, 1);
    neustart(u);
    assert.equal((await u.portalLauf()).uploads, 0);
    assert.match(u.karte().gel.text, IM_PORTAL);
    await assert.rejects(hebeAuf(u), /schon eine Sendung im GEL-Portal/);
    assert.equal(u.speditionsmails(), 0);
  });
}

test('nach dem Aufheben neu kopiert: Sperre nennt den Zeitpunkt, alte Bestaetigung steht nicht mehr daneben', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG, entwurf: true });
  await hebeAuf(u);
  assert.match(u.karte().gel.vermerk, /nicht per Mail beauftragt/);
  await kopiere(u);
  const { gel } = u.karte();
  assert.match(gel.text, /^Der Auftragstext für die Spedition wurde am 04\.12\.2026, 11:00 kopiert – erst klären/);
  assert.equal(gel.vermerk, null);
  assert.equal(gel.mail.art, 'kopiert');
  await hebeAuf(u);
  assert.match(u.karte().gel.vermerk, /nicht per Mail beauftragt/);
  assert.match(mailauftragText({ art: 'kopiert', am: null }), /wurde kopiert – erst/, 'alter Vermerk ohne Zeit');
});

test('Entwurf aufgehoben: genau ein Upload, kein neuer Entwurf', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG, entwurf: true });
  assert.equal((await u.portalLauf()).uploads, 0);
  await hebeAuf(u);
  await u.takt();
  assert.deepEqual([(await u.portalLauf()).uploads, (await u.portalLauf()).uploads, u.speditionsmails()], [1, 0, 0]);
});

test('Aufheben: nur bei Mail-Sperre, nur mit dem gezeigten Stand, nicht mit Rolle lesen', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG, entwurf: true });
  await assert.rejects(hebeAuf(u, { name: 'Leser', rolle: 'lesen' }), /lesen/);
  await assert.rejects(setze(u, { aktion: 'versandMailAufheben', am: '2026-01-01T00:00:00Z' }), /Stand hat sich geändert/);
  await assert.rejects(setze(u, { aktion: 'versandMailAufheben' }), /Stand hat sich geändert/);
  assert.equal((await u.portalLauf()).uploads, 0);
  await hebeAuf(u);
  await assert.rejects(hebeAuf(u), /läuft über das GEL-Portal/, 'zweiter Klick aendert nichts');
});

for (const [name, lage, grund] of [
  ['Journal kaputt', { konfig: KONFIG, portal: KAPUTT }, JOUR],
  ['Konfiguration kaputt', { konfig: KAPUTT }, KONF],
  ['Upload unterbrochen', { konfig: KONFIG, portal: journal('hochladen') }, /^Upload wurde unterbrochen/],
]) {
  test(`Aufheben (${name}): bleibt gesperrt, Spur bleibt stehen`, async (t) => {
    const u = await umgebung(t, { ...lage, entwurf: true });
    await kopiere(u);
    await assert.rejects(hebeAuf(u), { message: u.karte().gel.text });
    assert.match(u.karte().gel.text, grund);
    assert.equal((await u.portalLauf()).uploads, 0);
    const z = zustandVon(u);
    assert.ok(z.entwuerfe[BESTELLUNG] && z.textKopiert[BESTELLUNG]);
    assert.equal(z.mailAufgehoben?.[BESTELLUNG], undefined);
  });
}

test('Auftragstext auf alter Seite kopiert, Sendung schon im Portal: Warnung, keine neue Mail-Spur', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG, portal: journal('hochgeladen') });
  const vorher = u.karte().gel.text;
  assert.match((await kopiere(u)).warnung, /^Bitte nicht verschicken: Die Seite war nicht mehr aktuell\. Für diese Bestellung ist schon eine Sendung im GEL-Portal angelegt/);
  const z = zustandVon(u);
  assert.deepEqual([z.textKopiert?.[BESTELLUNG], z.vorbereitet?.[BESTELLUNG]], [undefined, undefined]);
  assert.equal(u.karte().gel.text, vorher);
  // Schon als verschickt gebucht: keine Karte mehr, das Journal weiss es trotzdem.
  await setze(u, { lineItemId: li(1), status: 'raus' });
  assert.equal(u.karte(), undefined);
  assert.match((await kopiere(u)).warnung, /schon eine Sendung im GEL-Portal angelegt/);
  assert.equal(zustandVon(u).textKopiert?.[BESTELLUNG], undefined);
  await assert.rejects(setze(u, { aktion: 'versandVorbereitet', art: 'kopiert', weg: 'GEL' }, { name: 'Leser', rolle: 'lesen' }), /lesen/);
});

for (const [name, lage, grund] of [
  ['Portal inzwischen an', { konfig: KONFIG }, /Auftragstext für die Spedition wurde am .* kopiert/],
  ['Upload unterbrochen', { konfig: KONFIG, portal: journal('hochladen') }, /Upload wurde unterbrochen/],
  ['Journal kaputt', { konfig: KONFIG, portal: KAPUTT }, /Unklar, ob die Sendung/],
]) {
  test(`Auftragstext auf alter Seite kopiert (${name}): Warnung, Spur bleibt, kein Upload`, async (t) => {
    const u = await umgebung(t, lage);
    const { warnung } = await kopiere(u);
    assert.match(warnung, /^Bitte nicht verschicken/);
    assert.match(warnung, grund);
    assert.ok(zustandVon(u).textKopiert[BESTELLUNG]);
    assert.equal((await u.portalLauf()).uploads, 0);
  });
}

test('Auftragstext auf alter Seite kopiert, Sendung ohne Portal verschickt oder Ware nicht mehr da: Warnung', async (t) => {
  for (const status of ['raus', 'bestellt']) {
    const u = await umgebung(t, { konfig: aus });
    assert.deepEqual(await kopiere(u), { ok: true }, 'vorher aktuell: keine Warnung');
    await setze(u, { lineItemId: li(1), status });
    assert.notEqual(u.karte()?.bereit, true);
    assert.match((await kopiere(u)).warnung, /^Bitte nicht verschicken: Die Seite war nicht mehr aktuell\. Diese Bestellung ist nicht mehr versandbereit\. Bitte in der Bestellung nachsehen, warum \(z\. B\. schon verschickt, storniert oder Angaben fehlen\)\.$/);
    assert.deepEqual(await setze(u, { aktion: 'versandVorbereitet', art: 'felder', weg: 'GEL' }), { ok: true });
  }
});

test('Auftragstext kopiert, Bestellung nicht versandbereit: Vermerk entsteht trotzdem und sperrt den Upload', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG });
  assert.equal(u.karte().bereit, true);
  await setze(u, { lineItemId: li(1), status: 'bestellt' });
  assert.equal(u.karte(), undefined);
  assert.equal(u.api._gelKandidaten(u.dir).length, 1, 'der Dienst wuerde sie anlegen');
  assert.ok((await kopiere(u)).warnung);
  assert.ok(zustandVon(u).textKopiert?.[BESTELLUNG], 'Vermerk');
  neustart(u);
  assert.equal((await u.portalLauf()).uploads, 0);
});

test('Auftragstext auf alter Seite kopiert, Karte steht inzwischen auf "wird bald fertig": Warnung', async (t) => {
  const u = await umgebung(t, { konfig: aus });
  // Ware aus dem eigenen Lager, der Zuschnitt wird zurueckgenommen.
  u.schreibe('lieferanten/lagerware.json', { regeln: [{ skuPraefix: 'T-TEST' }] });
  assert.equal(u.karte().bereit, true);
  await setze(u, { aktion: 'zurueckAufOffen', lineItemId: li(1) });
  const k = u.karte();
  assert.deepEqual([k?.bereit, k?.bald], [false, true]);
  assert.match((await kopiere(u)).warnung, /Diese Bestellung ist nicht mehr versandbereit\./);
});

test('aktuelle Seite: Kopieren des Auftragstexts ohne Warnung', async (t) => {
  for (const lage of [{ konfig: aus }, {}, { konfig: KONFIG, bestellung: vorTagen(91) }]) {
    const u = await umgebung(t, lage);
    assert.deepEqual(await kopiere(u), { ok: true });
    assert.ok(zustandVon(u).textKopiert[BESTELLUNG]);
  }
});

for (const art of ['felder', 'entwurf']) {
  test(`alter Vermerk "kopiert" ueberlebt den naechsten Klick (${art}): weiter gesperrt, aufgehoben genau ein Upload`, async (t) => {
    const u = await umgebung(t, { konfig: KONFIG });
    u.karte();
    const z = zustandVon(u);
    z.vorbereitet[BESTELLUNG] = { am: '2026-12-03T10:00:00Z', art: 'kopiert', weg: 'GEL', basis: 'x', stand: null };
    u.schreibe('sekretaer/versand-vorbereitung.json', z);
    for (let i = 0; i < 2; i += 1) assert.deepEqual(await setze(u, { aktion: 'versandVorbereitet', art, weg: 'GEL' }), { ok: true });
    assert.deepEqual(u.karte().gel.mail, { art: 'kopiert', am: '2026-12-03T10:00:00Z' }, 'mit dem urspruenglichen Zeitpunkt');
    neustart(u);
    assert.equal((await u.portalLauf()).uploads, 0);
    await hebeAuf(u);
    assert.deepEqual([(await u.portalLauf()).uploads, (await u.portalLauf()).uploads], [1, 0]);
  });
}

test('Portalfelder kopieren ist kein Auftrag; alter Vermerk "kopiert" (vor textKopiert) sperrt', async (t) => {
  const u = await umgebung(t, { konfig: KONFIG });
  await setze(u, { aktion: 'versandVorbereitet', art: 'felder', weg: 'GEL' });
  assert.match(u.karte().gel.text, UEBER_PORTAL);
  await kopiere(u);
  await setze(u, { aktion: 'versandVorbereitet', art: 'felder', weg: 'GEL' });
  assert.equal(u.karte().gel.mail.art, 'kopiert', 'spaeteres Kopieren der Felder loescht die Sperre nicht');
  const z = zustandVon(u); delete z.textKopiert; delete z.mailAufgehoben;
  z.vorbereitet[BESTELLUNG] = { am: '2026-12-03T10:00:00Z', art: 'kopiert', weg: 'GEL', basis: 'x', stand: null };
  u.schreibe('sekretaer/versand-vorbereitung.json', z);
  assert.equal((await u.portalLauf()).uploads, 0);
  await hebeAuf(u);
  assert.equal((await u.portalLauf()).uploads, 1);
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
