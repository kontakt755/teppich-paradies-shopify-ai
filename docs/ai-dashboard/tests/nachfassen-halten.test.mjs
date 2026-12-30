// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (siehe _testumgebung.mjs).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { postfachPfad, hinweisePfad, leseHinweise, leseVersand, schreibeVersand, versandPfad } from '../../../operations/lib/nachfass-versand.mjs';
import { auftragsstatusPfad, setzeStatus } from '../../../operations/lib/auftragsstatus.mjs';
import { LADEN_ZU, feiertageBrandenburg } from '../../../operations/lib/ladentage.mjs';
import * as frist from '../lib/muster-frist.mjs';

/*
 * Issue #3694: Die Nachfrage "Ihre Muster sollten angekommen sein" ging an Kunden, denen noch Muster fehlten, die
 * schon geantwortet hatten oder deren Umschlag ueber die Feiertage noch unterwegs war. Im Zweifel geht nichts raus,
 * und der Fall steht mit Grund unter "Bitte prüfen". Nur erfundene Daten.
 */
const ORDER = n => `gid://shopify/Order/${n}`;
const LINE = n => `gid://shopify/LineItem/${n}`;
const position = (id, farbe) => ({
  id: LINE(id), sku: `M-TEST-${id}`, title: 'Muster Testvelours Teppich nach Maß', variantTitle: farbe, quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/9${id}`, sku: `M-TEST-${id}`, title: farbe, metafields: { nodes: [] }, lieferant: { nodes: [] },
    product: { id: 'gid://shopify/Product/9', handle: 'muster-testvelours', title: 'Muster Testvelours', productType: 'Musterservice', metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
});
const bestellung = (nr, positionen, mehr = {}) => ({
  id: ORDER(nr), name: `#T${nr}`, createdAt: '2026-11-02T10:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: `gid://shopify/Customer/${nr}`, displayName: `Testkunde ${nr}`, email: `testkunde${nr}@example.invalid`, phone: null },
  totalPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: positionen }, ...mehr,
});
const VORLAGE = `## Text 1 – E-Mail

**Betreff:** Ihre Muster von Teppich Paradies – passt die Farbe?

Guten Tag {Anrede} {Nachname},

Ihre Muster sollten inzwischen bei Ihnen angekommen sein.

---

## Text 2 – Kurze Erinnerung

**Betreff:** Noch Fragen zu Ihrem neuen Boden?

Guten Tag {Anrede} {Nachname},

haben Sie sich schon entschieden?
`;

function umgebung(orders) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-nachfass-halten-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  const schreibeOrders = o => fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: o }));
  schreibeOrders(orders);
  fs.writeFileSync(path.join(dir, 'muster-nachfassen-texte.md'), VORLAGE);
  fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
  fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: '127.0.0.1', port: 1, sicherheit: 'keine', benutzer: 'kontakt@example.invalid', passwort: 'platzhalter-1', absender: 'kontakt@example.invalid' }), { mode: 0o600 });
  const uhr = { jetzt: new Date('2026-11-02T10:00:00Z') };
  const post = { mails: [], suchen: [], fehlerAb: Infinity };
  const lesen = async (_zugang, suchen, { auswahl }) => {
    post.suchen.push(suchen);
    if (post.suchen.length >= post.fehlerAb) throw new Error('IMAP: Suche abgelehnt');
    return { nachrichten: post.mails.filter(n => auswahl(n.roh)), ohneOrdner: [] };
  };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => uhr.jetzt, nachfassPostfachLesen: lesen });
  const status = (nr, id, s, am, mehr = {}) => setzeStatus(auftragsstatusPfad(dir), { orderId: ORDER(nr), lineItemId: LINE(id), status: s, actor: 'Mitarbeiter 1', jetzt: new Date(am), ...mehr });
  const verschickt = [];
  const senden = async (_z, mail) => { verschickt.push(mail.an[0]); return { messageId: `<nf-${verschickt.length}@example.invalid>` }; };
  const lauf = async (am, o = {}) => { uhr.jetzt = new Date(am); return api.kundenNachfassenSenden({ senden, ...o }); };
  return { dir, uhr, api, post, status, lauf, verschickt, schreibeOrders };
}
const mail = (id, von, betreff, text, { am = 'Tue, 10 Nov 2026 08:00:00 +0100', kopf = [] } = {}) => ({ id, suche: 0, roh: Buffer.from([`From: Testkunde <${von}>`, 'To: kontakt@example.invalid', `Date: ${am}`, `Subject: ${betreff}`, ...kopf, 'Content-Type: text/plain; charset=utf-8', '', text].join('\r\n')) });
const gruende = r => r.uebersprungen.map(e => [e.orderName, e.grund]);

test('Teilversand: ein Muster wurde nicht mitgeschickt -> keine Mail, Fall steht unter "Bitte prüfen"; vollstaendige Bestellung geht raus', async () => {
  const u = umgebung([bestellung(1, [position(1, 'Sand'), position(2, 'Greige')]), bestellung(2, [position(3, 'Sand')])]);
  // Packstation: das zweite Muster ist nicht lieferbar, der Rest geht raus.
  u.status(1, 1, 'raus', '2026-11-02T12:00:00Z');
  u.status(1, 2, 'erledigt', '2026-11-02T12:00:00Z', { notiz: 'Muster nicht lieferbar – ohne dieses Muster weiter gepackt' });
  u.status(2, 3, 'raus', '2026-11-02T12:00:00Z');
  const r = await u.lauf('2026-11-06T09:30:00Z');
  assert.deepEqual(u.verschickt, ['testkunde2@example.invalid']);
  assert.deepEqual(gruende(r), [['#T1', '1 von 2 Mustern nicht verschickt']]);
  // Der Laden darf nach Pruefung selbst senden.
  await u.api.kundenNachfassenEinzeln({ orderId: ORDER(1) }, { name: 'Anna', rolle: 'mitarbeiter' }, { senden: async (_z, m) => { u.verschickt.push(m.an[0]); return {}; } });
  assert.deepEqual(u.verschickt.at(-1), 'testkunde1@example.invalid');
});

test('Hersteller schickt direkt und nur Shopify sagt "versendet": kein Beleg, keine Mail', async () => {
  const o = bestellung(1, [position(1, 'Sand')]);
  const u = umgebung([o]);
  u.status(1, 1, 'bestellt', '2026-11-02T10:00:00Z', { ueber: 'kunde', ueberQuelle: 'musterautomatik', actor: 'Musterautomatik' });
  const p = { ...position(1, 'Sand'), unfulfilledQuantity: 0 };
  u.schreibeOrders([{ ...o, displayFulfillmentStatus: 'FULFILLED', fulfillments: [{ status: 'SUCCESS', displayStatus: 'FULFILLED', createdAt: '2026-11-03T10:00:00Z', updatedAt: '2026-11-03T10:00:00Z', trackingInfo: [] }], lineItems: { nodes: [p] } }]);
  const r = await u.lauf('2026-11-16T09:30:00Z');
  assert.deepEqual(u.verschickt, []);
  assert.deepEqual(gruende(r), [['#T1', 'Versand durch den Hersteller nicht belegt']]);
});

test('Hersteller schickt direkt, der Laden bucht "raus" zu frueh: erst ab der 5-Werktage-Frist zaehlen', async () => {
  const u = umgebung([bestellung(1, [position(1, 'Sand')])]);
  u.status(1, 1, 'bestellt', '2026-11-02T10:00:00Z', { ueber: 'kunde', ueberQuelle: 'musterautomatik', actor: 'Musterautomatik' });
  u.status(1, 1, 'raus', '2026-11-02T12:00:00Z');
  await u.lauf('2026-11-12T09:30:00Z');
  assert.deepEqual(u.verschickt, [], 'Frist Mo 09.11., vierter Werktag danach ist Fr 13.11.');
  await u.lauf('2026-11-13T09:30:00Z');
  assert.deepEqual(u.verschickt, ['testkunde1@example.invalid']);
});

test('Kundenantwort ohne "Abmelden": keine Erinnerung, die Antwort steht als Hinweis; Abwesenheitsnotiz haelt nichts auf', async () => {
  const u = umgebung([bestellung(1, [position(1, 'Sand')]), bestellung(2, [position(2, 'Sand')])]);
  u.status(1, 1, 'raus', '2026-11-02T12:00:00Z'); u.status(2, 2, 'raus', '2026-11-02T12:00:00Z');
  await u.lauf('2026-11-06T09:30:00Z');
  assert.equal(u.verschickt.length, 2);
  u.post.mails = [
    mail('m1', 'testkunde1@example.invalid', 'Aw: Ihre Muster', 'Nein ist nix da'),
    mail('m2', 'testkunde2@example.invalid', 'Abwesend', 'Bin im Urlaub', { kopf: ['Auto-Submitted: auto-replied'] }),
  ];
  const r = await u.lauf('2026-11-17T09:30:00Z');
  assert.deepEqual(u.verschickt.slice(2), ['testkunde2@example.invalid']);
  assert.deepEqual(gruende(r), [['#T1', 'Kunde hat geschrieben']]);
  assert.ok(u.post.suchen.flat().some(s => /^from:\(testkunde1@example\.invalid/.test(s)));
  const h = leseHinweise(hinweisePfad(u.dir)).hinweise;
  assert.deepEqual(h.map(x => [x.orderName, x.art, x.auszug]), [['#T1', 'antwort', 'Nein ist nix da']]);
  // Die Karte bekommt denselben Grund aus dem letzten Lauf.
  assert.deepEqual(leseVersand(versandPfad(u.dir)).letzterLauf.gehalten, [{ orderId: ORDER(1), grund: 'Kunde hat geschrieben' }]);
  // Probe: gleiches Ergebnis, schreibt nichts.
  assert.deepEqual(gruende(await u.lauf('2026-11-18T09:30:00Z', { probe: true })), [['#T1', 'Kunde hat geschrieben']]);
});

test('Reklamation vor der ersten Nachfrage, per Mail oder Kontaktformular: keine Mail; aeltere Post vor dem Versand zaehlt nicht', async () => {
  const u = umgebung([1, 2, 3].map(n => bestellung(n, [position(n, 'Sand')])));
  for (const n of [1, 2, 3]) u.status(n, n, 'raus', '2026-11-02T12:00:00Z');
  u.post.mails = [
    mail('r1', 'testkunde1@example.invalid', 'Falsches Muster', 'Die Farbe ist falsch.', { am: 'Thu, 05 Nov 2026 08:00:00 +0100' }),
    mail('r2', 'mailer@shopify.com', 'Neue Kundennachricht', 'Kontaktformular', { am: 'Thu, 05 Nov 2026 08:00:00 +0100', kopf: ['Reply-To: testkunde2@example.invalid'] }),
    mail('r3', 'testkunde3@example.invalid', 'Frage', 'Wann kommt es?', { am: 'Sun, 01 Nov 2026 08:00:00 +0100' }),
  ];
  const r = await u.lauf('2026-11-06T09:30:00Z');
  assert.deepEqual(u.verschickt, ['testkunde3@example.invalid']);
  assert.deepEqual(gruende(r), [['#T1', 'Kunde hat geschrieben'], ['#T2', 'Kunde hat geschrieben']]);
});

test('Suche nach Kundenpost scheitert: nichts geht raus', async () => {
  const u = umgebung([bestellung(1, [position(1, 'Sand')])]);
  u.status(1, 1, 'raus', '2026-11-02T12:00:00Z');
  u.post.fehlerAb = 2;
  const r = await u.lauf('2026-11-06T09:30:00Z');
  assert.equal(r.status, 'stoerung');
  assert.match(r.hinweis, /Postfach-Suche fehlgeschlagen – nichts verschickt/);
  assert.deepEqual(u.verschickt, []);
  assert.match(leseHinweise(hinweisePfad(u.dir)).abgleich.fehler, /Suche abgelehnt/);
});

test('Werktage statt Kalendertage: Versand am 23.12. -> erste Nachfrage erst am 04.01.; an Schliesstagen und Feiertagen geht nichts raus', async () => {
  const u = umgebung([bestellung(1, [position(1, 'Sand')]), bestellung(2, [position(2, 'Sand')])]);
  u.status(1, 1, 'raus', '2026-12-23T12:00:00Z');
  u.status(2, 2, 'raus', '2026-12-14T12:00:00Z');
  for (const tag of ['2026-12-24', '2026-12-31', '2027-01-01']) {
    const r = await u.lauf(`${tag}T09:30:00Z`);
    assert.deepEqual(gruende(r), [['#T2', 'Laden geschlossen']], tag);
    assert.deepEqual(u.verschickt, [], tag);
  }
  await u.lauf('2027-01-04T09:30:00Z'); // 28., 29., 30.12. und 04.01. = vier Werktage
  assert.deepEqual(u.verschickt.sort(), ['testkunde1@example.invalid', 'testkunde2@example.invalid']);
});

test('Jeder Schliesstag und Feiertag des Ladens zaehlt nicht als Zustelltag; dazu der 08.03. (Berlin)', () => {
  for (const tag of [...LADEN_ZU, ...feiertageBrandenburg(2026), ...feiertageBrandenburg(2027), '2027-03-08']) assert.equal(frist.istZustelltag(tag), false, tag);
  assert.equal(frist.istZustelltag('2026-12-23'), true);
  assert.equal(frist.werktageSeit('2026-12-23T12:00:00Z', new Date('2026-12-28T08:30:00Z')), 1, 'am 28.12.2026 ging so eine Mail raus');
});

test('Hoechstens eine Mail je Adresse in 10 Tagen, auch fuer die Erinnerung', async () => {
  const zwei = bestellung(2, [position(2, 'Sand')], { customer: { id: 'gid://shopify/Customer/1', displayName: 'Testkunde 1', email: 'Testkunde1@example.invalid', phone: null } });
  const u = umgebung([bestellung(1, [position(1, 'Sand')]), zwei]);
  u.status(1, 1, 'raus', '2026-11-02T12:00:00Z'); u.status(2, 2, 'raus', '2026-11-09T12:00:00Z');
  // Erste Nachfrage zu #T1 am Telefon (kein Eintrag im Versandprotokoll), die zu #T2 per Mail.
  u.uhr.jetzt = new Date('2026-11-06T09:30:00Z');
  await u.api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId: ORDER(1), schritt: 'nachgefasst' }, { name: 'Anna', rolle: 'mitarbeiter' });
  schreibeVersand(versandPfad(u.dir), { sendungen: [] });
  await u.lauf('2026-11-13T09:30:00Z');
  assert.equal(u.verschickt.length, 1);
  const r = await u.lauf('2026-11-17T09:30:00Z');
  assert.equal(u.verschickt.length, 1, 'vier Tage nach der letzten Mail keine zweite');
  assert.match(gruende(r)[0][1], /weniger als 10 Tagen/);
});
