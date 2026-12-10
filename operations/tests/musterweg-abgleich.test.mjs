// Abgleich offener Herstellermuster mit ihren Bestellnachrichten: nur belegte Wege, nie pauschal.
// Nur erfundene Kunden, Artikel und Adressen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lieferzielAusMail, planeAbgleich } from '../lib/musterweg-abgleich.mjs';
import { lauf, argumente, leseMails } from '../scripts/musterweg-abgleich.mjs';
import { leseAlle, positionKey } from '../lib/auftragsstatus.mjs';

const MAIL_KUNDE = `Guten Tag,

bitte senden Sie folgende Muster direkt an unsere Kunden:

Lieferanschrift (Kommission #T1247):
Anna Test
Testweg 1
00000 Musterstadt

1. Art.-Nr. TL-100 · Farb-Nr. 7
   Menge: 1 Muster

Vielen Dank.`;
const MAIL_LADEN = `Guten Tag,

bitte senden Sie uns folgende Muster:

1× Testlinea Sand, Farbe 7

Vielen Dank.`;

test('Mailtext: Lieferziel Kunde nennt die Kommissionen, Lieferziel Laden hat keine und ordnet nichts zu', () => {
  assert.deepEqual(lieferzielAusMail(MAIL_KUNDE), { lieferziel: 'kunde', kommissionen: ['#T1247'] });
  assert.deepEqual(lieferzielAusMail(MAIL_LADEN), { lieferziel: 'laden', kommissionen: [] });
  assert.deepEqual(lieferzielAusMail('Hallo, wann kommt die Rechnung?'), { lieferziel: null, kommissionen: [] });
  assert.deepEqual(lieferzielAusMail(null), { lieferziel: null, kommissionen: [] });
});

const pos = (n, extra = {}) => ({ orderId: `o${n}`, orderName: `#T${n}`, lineItemId: `p${n}`, istMuster: true, titel: 'Muster Testlinea', farbe: 'Sand', grosshaendlerId: 'TL-100', musterQuelle: { farbnummer: '7' }, lieferant: 'A', ...extra });
const bestellt = (n, extra = {}) => [positionKey(`o${n}`, `p${n}`), { orderId: `o${n}`, lineItemId: `p${n}`, status: 'bestellt', bestelltAm: '2026-10-19T08:00:00Z', bestelltVon: 'tester', ...extra }];

test('Plan: Journal und Kommissions-Mail belegen, alles andere bleibt ungeklaert - die Route ist nur ein Vorschlag', () => {
  const positionen = [pos(1), pos(2), pos(3, { route: 'SUPPLIER_DIRECT' }), pos(4), pos(5), pos(6, { restposten: true }), pos(7), pos(8, { musterHerkunft: 'eigen_versand' })];
  const statusAlle = Object.fromEntries([bestellt(1), bestellt(2), bestellt(3), bestellt(4, { ueber: 'laden' }), bestellt(5), bestellt(6), [positionKey('o7', 'p7'), { status: 'geliefert' }], bestellt(8)]);
  const journal = { sendungen: [
    { status: 'gesendet', orderId: 'o1', lieferziel: 'kunde', an: 'muster@lieferant-a.example', am: '2026-10-19T09:00:00Z', positionen: [{ lineItemId: 'p1' }] },
    { status: 'unklar', orderId: 'o5', lieferziel: 'kunde', an: 'muster@lieferant-a.example', am: '2026-10-19T09:00:00Z', positionen: [{ lineItemId: 'p5' }] },
  ] };
  const mails = [{ datei: 'mail1.txt', text: MAIL_KUNDE.replace('#T1247', '#T2'), an: ['Muster@Lieferant-A.example'], am: '2026-10-19T09:30:00Z' }, { datei: 'fremd.txt', text: MAIL_KUNDE.replace('#T1247', '#T3'), an: ['anderer@lieferant-b.example'] }, { datei: 'laden.txt', text: MAIL_LADEN, an: ['muster@lieferant-a.example'] }];
  const r = planeAbgleich({ positionen, statusAlle, journal, mails, empfaengerVon: () => 'muster@lieferant-a.example' });
  assert.deepEqual(r.setzen.map(s => [s.orderName, s.ueber, s.quelle]), [['#T1', 'kunde', 'abgleich-journal'], ['#T2', 'kunde', 'abgleich-mail']]);
  assert.equal(r.schonBelegt, 1, '#T4 hatte den Vermerk schon');
  assert.deepEqual(r.offen.map(o => o.orderName), ['#T3', '#T5'], 'Mail an einen anderen Empfaenger, unsicher gesendetes Journal: kein Beleg');
  assert.match(r.offen[0].vorschlag, /nur ein Vorschlag/);
  assert.equal(r.offen[1].vorschlag, undefined);
  assert.deepEqual(r.restpostenBestellt.map(o => o.orderName), ['#T6']);
  // Eine Mail an den Laden belegt keine Bestellung; geliefert und eigener Bestand sind nichts zu belegen.
  assert.ok(!r.setzen.some(s => ['#T7', '#T8'].includes(s.orderName)));
});

test('Ein alter Beleg belegt keine neue Bestellung, eine Mail nur das Muster, das sie nennt', () => {
  const statusAlle = Object.fromEntries([bestellt(1, { bestelltAm: '2026-11-30T12:00:00Z' }), bestellt(2), bestellt(3, { bestelltAm: '2026-11-30T12:00:00Z' })]);
  const journal = { sendungen: [{ status: 'vermerkt', orderId: 'o1', lieferziel: 'laden', an: 'muster@lieferant-a.example', am: '2026-11-01T18:30:00Z', positionen: [{ lineItemId: 'p1' }] }] };
  const mail = nr => ({ text: MAIL_KUNDE.replace('#T1247', nr), an: ['muster@lieferant-a.example'], am: '2026-10-19T09:00:00Z' });
  const r = planeAbgleich({ positionen: [pos(1), pos(2, { musterQuelle: { farbnummer: '9' } }), pos(3)], statusAlle, journal, mails: [mail('#T2'), mail('#T3')], empfaengerVon: () => 'muster@lieferant-a.example' });
  assert.deepEqual(r.setzen, []);
  assert.deepEqual(r.offen.map(o => o.orderName), ['#T1', '#T2', '#T3']);
});

test('Sammelmail: jedes Muster zaehlt nur im Abschnitt seiner Kommission, mit Artikel und Farbe', () => {
  const abschnitt = (nr, zeile) => `Lieferanschrift (Kommission ${nr}):\nAnna Test\nTestweg 9\n00000 Musterstadt\n\n${zeile}\n   Menge: 1 Muster\n`;
  const text = `bitte senden Sie folgende Muster direkt an unsere Kunden:\n\n${abschnitt('#T1', '1. Art.-Nr. TL-100 · Farb-Nr. 7')}\n${abschnitt('#T2', '2. Art.-Nr. TL-100 · Farb-Nr. 9')}\nVielen Dank.`;
  const grau = { farbnummer: '9' };
  const positionen = [pos(1, { musterQuelle: grau }), pos(2, { musterQuelle: grau }), pos(3, { orderName: '#T1', orderId: 'o1', lineItemId: 'p3' }), pos(4, { orderName: '#T1', orderId: 'o1', lineItemId: 'p4', grosshaendlerId: 'ANDERS' })];
  const statusAlle = Object.fromEntries([bestellt(1), bestellt(2), [positionKey('o1', 'p3'), { status: 'bestellt', bestelltAm: '2026-10-19T08:00:00Z' }], [positionKey('o1', 'p4'), { status: 'bestellt', bestelltAm: '2026-10-19T08:00:00Z' }]]);
  const r = planeAbgleich({ positionen, statusAlle, mails: [{ text, an: ['muster@lieferant-a.example'], am: '2026-10-19T09:00:00Z' }], empfaengerVon: () => 'muster@lieferant-a.example' });
  assert.deepEqual(r.setzen.map(s => s.lineItemId), ['p2', 'p3'], '#T1 nennt weder Farbe 9 noch den anderen Artikel');
});

test('Farbnummer zaehlt nur aus dem Farbfeld oder der Bezeichnung, nie aus Listen- oder Artikelnummer', () => {
  const mail = zeile => ({ text: `bitte senden Sie folgende Muster direkt an unsere Kunden:\n\nLieferanschrift (Kommission #T1):\nAnna Test\n\n${zeile}\n   Menge: 1 Muster\n`, an: ['muster@lieferant-a.example'], am: '2026-10-19T09:00:00Z' });
  const belegt = (zeile, extra) => planeAbgleich({ positionen: [pos(1, extra)], statusAlle: Object.fromEntries([bestellt(1)]), mails: [mail(zeile)], empfaengerVon: () => 'muster@lieferant-a.example' }).setzen.length === 1;
  const farbe = farbnummer => ({ musterQuelle: { farbnummer } });
  assert.equal(belegt('1. Art.-Nr. TL-100 · Farb-Nr. 7', farbe('7')), true);
  assert.equal(belegt('1. Art.-Nr. TL-100 · Farb-Nr. 7', farbe('1')), false, 'Listennummer');
  assert.equal(belegt('1. Art.-Nr. TL-100 · Farb-Nr. 7', farbe('100')), false, 'Teil der Artikelnummer');
  assert.equal(belegt('1. Art.-Nr. TL-100 · Farb-Nr. 7', { grosshaendlerId: 'TL', ...farbe('7') }), false, 'anderer Artikel');
  const flor = { grosshaendlerId: 'UNGEKLAERT', musterQuelle: { bezeichnung: 'Testflor 3786/072', farbnummer: '072' } };
  assert.equal(belegt('1. Testflor 3786/072', flor), true);
  assert.equal(belegt('1. Testflor 3786/072', { grosshaendlerId: 'UNGEKLAERT', musterQuelle: { bezeichnung: 'Testflor 3786/072', farbnummer: '1' } }), false);
});

function privat(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-weg-abgleich-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const li = (n, qv) => ({ id: `gid://shopify/LineItem/${n}`, sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1, customAttributes: [{ key: '_Quellvariante_ID', value: String(qv) }],
    originalUnitPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } },
    variant: { id: 'gid://shopify/ProductVariant/900', sku: 'TP-MUSTER-000', title: 'Default Title', metafields: { nodes: [] }, product: { handle: 'kostenloses-muster', title: 'Kostenloses Muster', productType: 'Musterservice', metafields: { nodes: [] } } } });
  const order = (n, name, zeilen) => ({ id: `gid://shopify/Order/${n}`, name: `#T${n}`, createdAt: '2026-10-18T06:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', tags: [], customAttributes: [],
    customer: { id: `gid://shopify/Customer/${n}`, displayName: name, email: `k${n}@example.invalid` }, shippingAddress: { name, address1: `Testweg ${n}`, zip: '00000', city: 'Musterstadt', country: 'Germany' },
    totalPriceSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: zeilen } });
  const qv = (id, sku) => ({ id: `gid://shopify/ProductVariant/${id}`, sku, title: 'Sand', metafields: { nodes: [{ namespace: 'einkauf', key: 'lieferant', type: 'single_line_text_field', value: 'A' }] }, product: { id: `gid://shopify/Product/${id}`, handle: `q${id}`, title: 'Quelle', metafields: { nodes: [] } } });
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders: [order(1, 'Kunde Eins', [li(1, 100)]), order(2, 'Kunde Zwei', [li(2, 100)]), order(3, 'Kunde Drei', [li(3, 200)])], quellvarianten: [qv(100, 'HERSTELLER-SAND'), qv(200, 'REST-1-VOR-ROLLE')] }));
  const e = (n, extra = {}) => [`gid://shopify/Order/${n}::gid://shopify/LineItem/${n}`, { orderId: `gid://shopify/Order/${n}`, lineItemId: `gid://shopify/LineItem/${n}`, status: 'bestellt', bestelltAm: '2026-10-19T08:00:00Z', bestelltVon: 'tester', ...extra }];
  fs.writeFileSync(path.join(dir, 'auftragsstatus.json'), JSON.stringify({ positionen: Object.fromEntries([e(1), e(2), e(3)]) }));
  fs.mkdirSync(path.join(dir, 'muster-bestellung'));
  fs.writeFileSync(path.join(dir, 'muster-bestellung/versand.json'), JSON.stringify({ version: 1, sendungen: [
    { id: 's1', status: 'vermerkt', orderId: 'gid://shopify/Order/1', lieferziel: 'laden', an: 'muster@lieferant-a.example', am: '2026-10-19T09:00:00Z', positionen: [{ lineItemId: 'gid://shopify/LineItem/1' }] }] }));
  return dir;
}

test('Lauf: zeigen schreibt nichts; --schreiben traegt nur Belegtes ein, mit Sicherung und ohne Versandereignis', t => {
  const dir = privat(t);
  const datei = path.join(dir, 'auftragsstatus.json');
  const vorher = fs.readFileSync(datei, 'utf8');
  const zeigen = lauf({ dir });
  assert.deepEqual(zeigen.plan.setzen.map(s => [s.orderName, s.ueber]), [['#T1', 'laden']]);
  assert.deepEqual(zeigen.plan.offen.map(o => o.orderName), ['#T2']);
  assert.deepEqual(zeigen.plan.restpostenBestellt.map(o => o.orderName), ['#T3'], 'Restposten steht als beim Hersteller bestellt: Befund, keine Aenderung');
  assert.equal(fs.readFileSync(datei, 'utf8'), vorher, 'nur zeigen aendert nichts');
  const echt = lauf({ dir, schreiben: true });
  assert.equal(echt.geschrieben, 1);
  assert.ok(fs.existsSync(echt.sicherung));
  assert.equal(fs.readFileSync(echt.sicherung, 'utf8'), vorher);
  const alle = leseAlle(datei);
  const eins = alle['gid://shopify/Order/1::gid://shopify/LineItem/1'];
  assert.deepEqual([eins.status, eins.ueber, eins.ueberQuelle, eins.herstellerVersand, eins.rausAm, eins.shopifyVersand], ['bestellt', 'laden', 'abgleich-journal', undefined, undefined, undefined]);
  assert.equal(alle['gid://shopify/Order/2::gid://shopify/LineItem/2'].ueber, undefined, 'ohne Beleg bleibt der Weg ungeklaert');
  assert.equal(alle['gid://shopify/Order/3::gid://shopify/LineItem/3'].ueber, undefined, 'der Restposten wird nicht angefasst');
  // Zweiter Lauf: nichts Neues.
  assert.equal(lauf({ dir, schreiben: true }).geschrieben, 0);
});

test('Lauf mit Mails: nur die Mail an die Musteradresse mit passender Kommission belegt', t => {
  const dir = privat(t);
  const mails = path.join(dir, 'mails');
  fs.mkdirSync(mails);
  fs.writeFileSync(path.join(mails, 'a.txt'), `To: Lieferant <muster@lieferant-a.example>\nDate: Mon, 19 Oct 2026 09:30:00 +0000\n\n${MAIL_KUNDE.replace('#T1247', '#T2')}`);
  fs.writeFileSync(path.join(dir, 'lieferanten.json'), '{}');
  const gelesen = leseMails(mails);
  assert.deepEqual([gelesen.length, gelesen[0].an, gelesen[0].am], [1, ['muster@lieferant-a.example'], '2026-10-19T09:30:00.000Z']);
  // Ohne Stammdaten kennt das Skript die Musteradresse des Lieferanten nicht: dann belegt eine Mail nichts.
  assert.deepEqual(lauf({ dir, mailsOrdner: mails }).plan.offen.map(o => o.orderName), ['#T2']);
});

test('Argumente: unbekannte Angaben brechen ab', () => {
  assert.deepEqual(argumente(['--schreiben', '--mails', 'x']), { schreiben: true, mails: 'x', hilfe: false });
  assert.throws(() => argumente(['--alle']), /Unbekannte Angabe/);
});

test('Lauf: unlesbare Stammdaten brechen ab statt still "kein Beleg" zu melden (Issue 2776)', t => {
  const dir = privat(t);
  fs.mkdirSync(path.join(dir, 'lieferanten'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lieferanten', 'stammdaten.json'), '{kaputt');
  assert.throws(() => lauf({ dir }), /Lieferanten-Stammdaten/);
});

test('leseMails: ein unlesbarer Date-Kopf wirft nicht, das Datum fehlt dann (Issue 2776)', t => {
  const dir = privat(t);
  const mails = path.join(dir, 'mails');
  fs.mkdirSync(mails);
  fs.writeFileSync(path.join(mails, 'a.txt'), 'To: x@lieferant-a.example\nDate: gestern abend\n\nText');
  const g = leseMails(mails);
  assert.deepEqual([g.length, g[0].am], [1, null]);
});
