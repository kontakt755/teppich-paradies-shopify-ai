import assert from 'node:assert/strict';
import test from 'node:test';
import { musterKauf, warengruppe, kundenSchluessel } from '../lib/muster-kauf.mjs';
import { argumente, bericht } from '../scripts/muster-kauf.mjs';

const TAG = 24 * 60 * 60 * 1000;
const JETZT = Date.parse('2026-10-28T12:00:00Z');
const vor = (tage) => new Date(JETZT - tage * TAG).toISOString();

const muster = (titel, o = {}) => ({ title: titel, sku: o.sku ?? 'M-123', variant: { product: { productType: 'Musterservice' } }, customAttributes: o.attr ?? [], priceAfterAllDiscountsBeforeTaxesSet: { shopMoney: { amount: '0.0' } } });
const ware = (typ, betrag = 120) => ({ title: 'Ware', sku: 'W-1', variant: { product: { productType: typ } }, customAttributes: [], priceAfterAllDiscountsBeforeTaxesSet: { shopMoney: { amount: String(betrag) } } });
const bestellung = (name, tage, kunde, positionen, o = {}) => ({ name, createdAt: vor(tage), customer: kunde ? { id: kunde } : null, email: o.email ?? null, tags: o.tags ?? [], test: false, cancelledAt: o.storno ? vor(tage) : null, lineItems: positionen });

test('Warengruppe aus Mustertitel und Angaben', () => {
  assert.equal(warengruppe('Muster Wovena Teppich nach Maß'), 'Teppich nach Maß');
  assert.equal(warengruppe('Muster Nuvara Teppichboden'), 'Teppichboden');
  assert.equal(warengruppe('Kostenloses Muster Eichwald Eiche Greige – Vinylboden von der Rolle'), 'Vinyl');
  assert.equal(warengruppe('Muster Sisano Sisalläufer nach Maß'), 'Teppich nach Maß');
  assert.equal(warengruppe('Muster Kokosläufer Panama'), 'Läufer');
  assert.equal(warengruppe('Muster Belmora Sockelleiste'), 'Sockelleisten');
  assert.equal(warengruppe('Kostenloses Muster'), 'Sonstiges');
});

test('Kunde: Kennung und E-Mail, ohne beides nicht zuordenbar', () => {
  assert.deepEqual(kundenSchluessel({ customer: { id: 'gid://shopify/Customer/1' }, email: 'a@b.de' }), ['id:gid://shopify/Customer/1', 'mail:a@b.de']);
  assert.deepEqual(kundenSchluessel({ customer: { id: 'K', email: 'A@b.de' }, email: 'a@b.de ' }), ['id:K', 'mail:a@b.de']);
  assert.deepEqual(kundenSchluessel({ customer: null, email: ' A@B.de ' }), ['mail:a@b.de']);
  assert.deepEqual(kundenSchluessel({ customer: null, email: null }), []);
});

test('Muster mit Kennung, Kauf nur mit E-Mail (und umgekehrt) gehoeren zusammen', () => {
  const mitKunde = (id, email) => ({ id, email });
  const orders = [
    // Muster mit Kennung (Kundenkonto kennt die E-Mail), Kauf als Gast nur mit E-Mail
    { ...bestellung('#1', 60, null, [muster('Muster Wovena Teppich nach Maß')]), customer: mitKunde('k1', 'eins@beispiel.de') },
    bestellung('#2', 55, null, [ware('Teppich nach Maß', 300)], { email: 'EINS@beispiel.de' }),
    // Muster als Gast, Kauf mit Kundenkonto derselben E-Mail
    bestellung('#3', 60, null, [muster('Muster Nuvara Teppichboden')], { email: 'zwei@beispiel.de' }),
    { ...bestellung('#4', 50, null, [ware('Teppichboden')]), customer: mitKunde('k2', null), email: 'zwei@beispiel.de' },
  ];
  const e = musterKauf(orders, { jetzt: JETZT });
  assert.equal(e.gesamt.musterkunden, 2);
  assert.equal(e.gesamt.kaufReif, 2);
});

test('Median nur aus abgeschlossenen Fenstern', () => {
  const orders = [
    bestellung('#1', 60, 'k1', [muster('Muster Halina Teppichboden')]),
    bestellung('#2', 40, 'k1', [ware('Teppichboden')]), // reif, 20 Tage
    bestellung('#3', 10, 'k2', [muster('Muster Halina Teppichboden')]),
    bestellung('#4', 9, 'k2', [ware('Teppichboden')]), // Fenster offen, 1 Tag
  ];
  const e = musterKauf(orders, { jetzt: JETZT });
  assert.equal(e.gesamt.medianTage, 20);
  assert.deepEqual(e.gesamt.tageBisKaufOffen, [1]);
  assert.match(bericht(e), /Median 20 Tage bis zum Kauf \(nur reife\)/);
});

test('Kauf binnen 30 Tagen zaehlt, spaeter oder vorher nicht', () => {
  const orders = [
    bestellung('#1', 60, 'k1', [muster('Muster Wovena Teppich nach Maß')]),
    bestellung('#2', 50, 'k1', [ware('Teppich nach Maß', 300)]), // 10 Tage spaeter -> Kauf
    bestellung('#3', 70, 'k2', [muster('Muster Nuvara Teppichboden')]),
    bestellung('#4', 20, 'k2', [ware('Teppichboden')]), // 50 Tage spaeter -> zu spaet
    bestellung('#5', 80, 'k3', [ware('Klebevinyl')]), // Ware vor dem Muster zaehlt nicht
    bestellung('#6', 75, 'k3', [muster('Kostenloses Muster', { sku: 'TP-MUSTER-000', attr: [{ key: 'Produkt', value: 'Solenta Eiche – Klebevinyl' }] })]),
  ];
  const e = musterKauf(orders, { jetzt: JETZT });
  assert.equal(e.gesamt.musterkunden, 3);
  assert.equal(e.gesamt.reif, 3);
  assert.equal(e.gesamt.kaufReif, 1);
  assert.equal(e.gesamt.quote, 33.3);
  assert.equal(e.gesamt.medianTage, 10);
  assert.deepEqual(e.gesamt.gekauft, { 'Teppich nach Maß': 1 });
  assert.equal(e.gruppen['Teppich nach Maß'].kaufReif, 1);
  assert.equal(e.gruppen.Vinyl.musterkunden, 1);
});

test('Junge Muster: Fenster offen, nicht in der Quote', () => {
  const orders = [
    bestellung('#1', 10, 'k1', [muster('Muster Halina Teppichboden')]),
    bestellung('#2', 5, 'k1', [ware('Teppichboden')]),
    bestellung('#3', 3, 'k2', [muster('Muster Halina Teppichboden')]),
  ];
  const e = musterKauf(orders, { jetzt: JETZT });
  assert.equal(e.gesamt.reif, 0);
  assert.equal(e.gesamt.quote, null);
  assert.equal(e.gesamt.fensterOffen, 2);
  assert.equal(e.gesamt.kaufOffen, 1);
});

test('Nicht gezaehlt: Ware mit beigelegtem Muster, Storno, Test, Service, 0-Euro-Ware', () => {
  const orders = [
    bestellung('#1', 60, 'k1', [ware('Teppichboden'), muster('Muster Halina Teppichboden')]), // keine reine Musterbestellung
    bestellung('#2', 60, 'k2', [muster('Muster Halina Teppichboden')]),
    bestellung('#3', 55, 'k2', [ware('Teppichboden')], { storno: true }),
    bestellung('#4', 54, 'k2', [ware('Teppichboden')], { tags: ['TESTBESTELLUNG'] }),
    bestellung('#5', 53, 'k2', [ware('Service', 90)]),
    bestellung('#6', 52, 'k2', [ware('Teppichboden', 0)]),
    bestellung('#7', 61, null, [muster('Muster Halina Teppichboden')]),
  ];
  const e = musterKauf(orders, { jetzt: JETZT });
  assert.equal(e.gesamt.musterkunden, 1);
  assert.equal(e.gesamt.kaufReif, 0);
  assert.equal(e.bestellungen.musterOhneKunde, 1);
  assert.equal(e.bestellungen.gezaehlt, 5);
});

test('Je Kunde zaehlt die erste Musterbestellung im Zeitraum', () => {
  const orders = [
    bestellung('#1', 100, 'k1', [muster('Muster Halina Teppichboden')]), // ausserhalb von 90 Tagen
    bestellung('#2', 60, 'k1', [muster('Muster Wovena Teppich nach Maß')]),
    bestellung('#3', 40, 'k1', [muster('Muster Halina Teppichboden')]),
  ];
  const e = musterKauf(orders, { jetzt: JETZT });
  assert.equal(e.gesamt.musterkunden, 1);
  assert.ok(e.gruppen['Teppich nach Maß']);
});

test('Argumente und Bericht ohne Kundendaten', () => {
  assert.deepEqual(argumente([]), { tage: 90, nach: 30, input: null, json: null, status: null, hilfe: false });
  assert.throws(() => argumente(['--tage', '0']));
  assert.throws(() => argumente(['--irgendwas']));
  const e = musterKauf([bestellung('#1', 60, 'k1', [muster('Muster Wovena Teppich nach Maß')])], { jetzt: JETZT });
  const text = bericht(e);
  assert.match(text, /Gesamt\s+1 Musterkunden · reif 1, davon gekauft 0 = 0 %/);
  assert.doesNotMatch(text, /k1|#1/);
});

// #1056: totalPriceSet behielt nach dem Positionstausch das Doppelte. Die Auswertung rechnet aus
// den Positionen, entfernte Mengen stehen dort mit 0: der Fehler betraf sie nicht und soll es nicht.
test('nachtraeglich entfernte Position zaehlt nicht als Warenkauf und nicht im Wert', () => {
  const orders = [
    bestellung('#M', 20, 'k', { nodes: [muster('Muster A')] }),
    { ...bestellung('#W', 10, 'k', { nodes: [ware('Bauchemie', 0), ware('Bauchemie', 80)] }), totalPriceSet: { shopMoney: { amount: '200' } } },
    bestellung('#N', 10, 'n', { nodes: [muster('Muster B')] }),
    bestellung('#X', 5, 'n', { nodes: [ware('Bauchemie', 0)] }),
  ];
  const r = musterKauf(orders, { jetzt: JETZT, tage: 40, nachTagen: 30 });
  assert.equal(r.gesamt.musterkunden, 2);
  assert.equal(r.gesamt.kaufOffen + r.gesamt.kaufReif, 1, 'nur der Kauf mit bezahlter Position');
});

// MUSTER-TEMPO (23.12.2026): Aufteilung nach Versanddauer des Musters und nach Monat.
// Alle Daten erfunden.
import { werktage, versandAm, versandStufe, VERSAND_STUFEN } from '../lib/muster-kauf.mjs';
import { ladeLive, MUSTER_KAUF_QUERY } from '../scripts/muster-kauf.mjs';

const mitId = (id, o) => ({ ...o, id, lineItems: (o.lineItems.nodes ?? o.lineItems).map((li, i) => ({ ...li, id: `${id}-L${i}`, quantity: 1, currentQuantity: 1 })) });
const raus = (orderId, n, am, status = 'raus') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${orderId}::${orderId}-L${i}`, { status, ...(am ? { rausAm: am } : {}) }]));

test('Werktage: Wochenende zaehlt nicht, Datum nach Berliner Zeit', () => {
  assert.equal(werktage('2026-10-02T10:00:00Z', '2026-10-02T15:00:00Z'), 0); // Freitag, gleicher Tag
  assert.equal(werktage('2026-10-02T10:00:00Z', '2026-10-05T08:00:00Z'), 1); // Freitag -> Montag
  assert.equal(werktage('2026-10-02T10:00:00Z', '2026-10-09T08:00:00Z'), 5); // Freitag -> Freitag
  assert.equal(werktage('2026-10-02T22:30:00Z', '2026-10-05T08:00:00Z'), 1); // Samstag 00:30 Berlin -> Montag
  assert.equal(werktage('2026-10-05T08:00:00Z', '2026-10-01T08:00:00Z'), 0); // nie negativ
});

test('Versandzeit: Positionsstatus zuerst, sonst Shopify-Versand, sonst keiner', () => {
  const o = mitId('O1', bestellung('#1', 60, 'k1', [muster('Muster A'), muster('Muster B')]));
  // alle Positionen raus: spaeteste Zeit
  assert.deepEqual(versandAm(o, { ...raus('O1', 1, '2026-09-01T10:00:00Z'), 'O1::O1-L1': { status: 'raus', rausAm: '2026-09-02T10:00:00Z' } }), { am: '2026-09-02T10:00:00Z', quelle: 'status' });
  // nur eine Position mit Datum: dieses Datum (wie die Zeitleiste)
  assert.deepEqual(versandAm(o, { ...raus('O1', 1, '2026-09-01T10:00:00Z'), 'O1::O1-L1': { status: 'erledigt' } }), { am: '2026-09-01T10:00:00Z', quelle: 'status' });
  // abgeschlossen ohne Versanddatum
  assert.deepEqual(versandAm(o, raus('O1', 2, null, 'erledigt')), { am: null, quelle: 'status' });
  // nur eine Position raus, Shopify meldet versendet: Shopify-Datum, stornierte Sendung zaehlt nicht
  const f = { ...o, displayFulfillmentStatus: 'FULFILLED', fulfillments: [{ status: 'SUCCESS', createdAt: '2026-09-03T09:00:00Z' }, { status: 'CANCELLED', createdAt: '2026-09-09T09:00:00Z' }] };
  assert.deepEqual(versandAm(f, raus('O1', 1, '2026-09-01T10:00:00Z')), { am: '2026-09-03T09:00:00Z', quelle: 'shopify' });
  // nichts belegt
  assert.equal(versandAm(o, raus('O1', 1, '2026-09-01T10:00:00Z')), null);
  assert.equal(versandAm(o, null), null);
  // Stufen
  assert.equal(versandStufe('2026-10-02T10:00:00Z', { am: '2026-10-06T10:00:00Z' }), VERSAND_STUFEN[0]); // 2 Werktage
  assert.equal(versandStufe('2026-10-02T10:00:00Z', { am: '2026-10-07T10:00:00Z' }), VERSAND_STUFEN[1]); // 3
  assert.equal(versandStufe('2026-10-02T10:00:00Z', { am: '2026-10-16T10:00:00Z' }), VERSAND_STUFEN[2]); // 10
  assert.equal(versandStufe('2026-10-02T10:00:00Z', { am: '2026-10-19T10:00:00Z' }), VERSAND_STUFEN[3]); // 11
  assert.equal(versandStufe('2026-10-02T10:00:00Z', { am: null }), VERSAND_STUFEN[4]);
  assert.equal(versandStufe('2026-10-02T10:00:00Z', null), VERSAND_STUFEN[5]);
});

test('Aufteilung nach Versanddauer und Monat, Quote nur ueber reife', () => {
  // JETZT = 28.10.2026; reif heisst: Muster mindestens 30 Tage alt
  const orders = [
    mitId('A', { ...bestellung('#A', 60, 'k1', [muster('Muster Wovena Teppich nach Maß')]), createdAt: '2026-08-31T08:00:00Z' }), // Montag
    { ...bestellung('#A2', 50, 'k1', [ware('Teppich nach Maß', 300)]), id: 'A2' },
    mitId('B', { ...bestellung('#B', 50, 'k2', [muster('Muster Nuvara Teppichboden')]), createdAt: '2026-09-07T08:00:00Z' }),
    mitId('C', { ...bestellung('#C', 45, 'k3', [muster('Muster Nuvara Teppichboden')]), createdAt: '2026-09-14T08:00:00Z' }),
    mitId('D', { ...bestellung('#D', 10, 'k4', [muster('Muster Nuvara Teppichboden')]), createdAt: '2026-10-18T08:00:00Z' }), // Fenster offen
  ];
  const statusAlle = {
    ...raus('A', 1, '2026-09-01T15:00:00Z'), // 1 Werktag
    ...raus('B', 1, '2026-09-18T15:00:00Z'), // 9 Werktage
    ...raus('D', 1, '2026-10-19T15:00:00Z'), // 1 Werktag, aber nicht reif
  };
  const e = musterKauf(orders, { jetzt: JETZT, statusAlle });
  const [schnell, mittel, langsam, sehrLangsam, ohneDatum, ohne] = VERSAND_STUFEN;
  assert.equal(e.versandQuelle, 'Positionsstatus + Shopify-Versand');
  assert.equal(e.versand[schnell].musterkunden, 2);
  assert.equal(e.versand[schnell].reif, 1);
  assert.equal(e.versand[schnell].kaufReif, 1);
  assert.equal(e.versand[schnell].quote, 100);
  assert.equal(e.versand[schnell].fensterOffen, 1);
  assert.equal(e.versand[langsam].reif, 1);
  assert.equal(e.versand[langsam].quote, 0);
  assert.equal(e.versand[ohne].musterkunden, 1);
  for (const s of [mittel, sehrLangsam, ohneDatum]) assert.equal(e.versand[s].musterkunden, 0, s);
  assert.deepEqual(Object.keys(e.versand), VERSAND_STUFEN, 'alle Stufen in fester Reihenfolge, auch leere');
  assert.deepEqual(Object.keys(e.monate), ['2026-08', '2026-09', '2026-10']);
  assert.equal(e.monate['2026-09'].musterkunden, 2);
  assert.equal(e.monate['2026-10'].fensterOffen, 1);
  // ohne Statusdatei: nur Shopify-Versand, ehrlich benannt
  const nurShopify = musterKauf(orders, { jetzt: JETZT });
  assert.equal(nurShopify.versandQuelle, 'nur Shopify-Versand (ohne Positionsstatus)');
  assert.equal(nurShopify.versand[ohne].musterkunden, 4);
});

test('Bericht: Fallzahl je Gruppe, Hinweis auf kleine Gruppen und keinen Ursachenschluss', () => {
  const orders = [
    mitId('A', { ...bestellung('#A', 60, 'k1', [muster('Muster Wovena Teppich nach Maß')]), createdAt: '2026-08-31T08:00:00Z' }),
    { ...bestellung('#A2', 50, 'k1', [ware('Teppich nach Maß', 300)]), id: 'A2' },
  ];
  const text = bericht(musterKauf(orders, { jetzt: JETZT, statusAlle: raus('A', 1, '2026-09-01T15:00:00Z') }));
  assert.match(text, /Nach Versanddauer des Musters/);
  assert.match(text, /bis 2 Werktage\s+1 Musterkunden · reif 1, davon gekauft 1 = 100 % \(kleine Fallzahl\)/);
  assert.match(text, /Nach Monat der ersten Musterbestellung/);
  assert.match(text, /2026-08\s+1 Musterkunden/);
  assert.match(text, /keine Ursache/);
  assert.doesNotMatch(text, /k1|#A/);
});

test('Live-Abruf: kleine Feldliste, seitenweise, wartet bei knappem Guthaben', async () => {
  assert.doesNotMatch(MUSTER_KAUF_QUERY, /metafield|image|shippingAddress|billingAddress|phone/, 'nur die Felder, die die Auswertung braucht');
  assert.match(MUSTER_KAUF_QUERY, /fulfillments/);
  const seiten = [
    { orders: { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [{ id: 'O1', lineItems: { pageInfo: { hasNextPage: false }, nodes: [] } }] } },
    { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ id: 'O2', lineItems: { pageInfo: { hasNextPage: false }, nodes: [] } }] } },
  ];
  const aufrufe = [];
  const proxy = {
    requestLog: [],
    async execute(query, variablen) {
      aufrufe.push(variablen);
      // knappes Guthaben nach Seite 1: vor Seite 2 muss gewartet werden
      this.requestLog.push({ requestedCost: 200, throttleStatus: { currentlyAvailable: 50, restoreRate: 100, maximumAvailable: 2000 } });
      return seiten[aufrufe.length - 1];
    },
  };
  const gewartet = [];
  const r = await ladeLive(proxy, 90, { jetzt: JETZT, warten: async (ms) => { gewartet.push(ms); } });
  assert.deepEqual(r.orders.map((o) => o.id), ['O1', 'O2']);
  assert.equal(aufrufe.length, 2);
  assert.equal(aufrufe[1].after, 'c1');
  assert.match(aufrufe[0].query, /^created_at:>='2026-07-30/);
  assert.deepEqual(gewartet, [1500]);
  assert.equal(r.unvollstaendig, 0);
});
