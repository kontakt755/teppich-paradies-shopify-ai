// Gemeinsamer Zuschnitt ueber den echten HTTP-Weg (Issue #3050, Rest aus PR #3049): Einzelklick, Sammelaktion,
// Klick im Bestellmail-Dialog und die Nachrichten an Kettler und Abholer - gegen den Server, nicht gegen einzelne Funktionen.
// Nur synthetische Daten: Pseudonyme (Lieferant A), erfundene Kunden, *.example.
import { PRIVAT_DIR } from './_testumgebung.mjs';
import './_gh-attrappe.mjs';   // CI: kein gh angemeldet, Mac: kein Aufruf an GitHub
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { requestHandler } from '../../../scripts/serve-dashboard.mjs';

const ORDER = 'gid://shopify/Order/90004';
const LI = n => `gid://shopify/LineItem/${30 + n}`;
const mf = (key, value) => ({ namespace: 'einkauf', key, value });

// Drei Kettelteppiche derselben Ware/Farbe ohne Raummass (Testlinie): gemeinsam 400 x 323 cm, einzeln 400 x 53 / 400 x 75 / 400 x 243.
function teppich(n, masse) {
  const einkauf = [['lieferant', 'A'], ['artikelnummer', 'A-TNM'], ['farbnummer', '262'], ['bestelleinheit', 'lfm'], ['route', 'SUPPLIER_TO_TP'],
    ['lieferant_produktname', 'Teppichboden Testflor 400 cm Testlinie 901'], ['lieferant_kollektion', 'Testlinie 901'], ['artikelnummer', 'TEPASTR4_262']];
  return {
    id: LI(n), sku: null, title: 'Testteppich nach Maß', variantTitle: 'Taupe (262)', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
    customAttributes: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Form', value: 'Rechteck' }, { key: 'Maße', value: masse }, { key: '_Zuschnitt aus Rolle', value: '400 cm' }, { key: '_Gruppe', value: 'Kabc' }],
    originalUnitPriceSet: { shopMoney: { amount: '0.39', currencyCode: 'EUR' } },
    variant: {
      id: `gid://shopify/ProductVariant/${30 + n}`, sku: null, title: 'Taupe (262)',
      metafields: { nodes: einkauf.map(([k, v]) => mf(k, v)) },
      lieferant: { nodes: [] },
      product: { id: `gid://shopify/Product/${30 + n}`, handle: `testteppich-${n}`, title: 'Testteppich nach Maß', productType: null, metafields: { nodes: [{ namespace: 'custom', key: 'preis_pro_001_qm', value: 'true' }] }, grosshandel: { nodes: [] } },
    },
  };
}

const MASSE = ['50 × 80 cm', '80 × 90 cm', '240 × 320 cm'];
const IDS = [LI(0), LI(1), LI(2)];

function datenAnlegen() {
  fs.mkdirSync(path.join(PRIVAT_DIR, 'bestelluebersicht'), { recursive: true });
  fs.mkdirSync(path.join(PRIVAT_DIR, 'lieferanten'), { recursive: true });
  fs.writeFileSync(path.join(PRIVAT_DIR, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [{
    id: ORDER, name: '#T4', createdAt: '2026-01-04T10:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
    customer: { id: 'gid://shopify/Customer/5004', displayName: 'Testkunde 4', email: 'testkunde4@example.invalid' },
    shippingAddress: { name: 'Testkunde 4', address1: 'Testweg 4', zip: '00000', city: 'Musterstadt', country: 'Deutschland', phone: '+49 000 0000' },
    lineItems: { nodes: MASSE.map((m, n) => teppich(n, m)) },
  }] }));
  const roh = JSON.parse(fs.readFileSync(new URL('../../../operations/lib/lieferanten.beispiel.json', import.meta.url), 'utf8'));
  roh.absender.kettelservice.ansprechpartner = 'Frau Kettler';
  roh.absender.abholer = { name: 'Herr Abholer' };
  roh.lieferanten.A.ware = { ...roh.lieferanten.A.ware, kettlerAbholort: 'Musterstadt', ohneRaummass: ['Testlinie'] };
  fs.writeFileSync(path.join(PRIVAT_DIR, 'lieferanten', 'stammdaten.json'), JSON.stringify(roh));
  fs.rmSync(path.join(PRIVAT_DIR, 'auftragsstatus.json'), { force: true });
}

async function mitServer(run) {
  datenAnlegen();
  const server = http.createServer(requestHandler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (pfad, body) => fetch(`${base}${pfad}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const get = pfad => fetch(`${base}${pfad}`);
  const bestellt = (lineItemId, extra = {}) => post('/api/einkauf/auftragsstatus', { orderId: ORDER, lineItemId, status: 'bestellt', ueber: 'kettler', ...extra });
  const stand = async id => (await (await get('/api/einkauf/auftragsstatus')).json()).positionen?.[`${ORDER}::${id}`];
  try { return await run({ base, post, get, bestellt, stand }); }
  finally { await new Promise(r => server.close(r)); }
}

test('Einzelklick auf einen von drei Teppichen: Bestellmass einzeln (400 x 53), keine Gruppe', async () => mitServer(async ({ bestellt, stand }) => {
  const r = await bestellt(IDS[0]);
  assert.equal(r.status, 200);
  const bm = (await stand(IDS[0])).bestellmass;
  assert.deepEqual(bm.bestellt, { b: 400, l: 53 });
  assert.equal(bm.gemeinsam, undefined);
}));

test('Sammelaktion: alle drei zusammen = EIN Stueck 400 x 323, jede Position kennt die Gruppe', async () => mitServer(async ({ bestellt, stand }) => {
  for (const id of IDS) assert.equal((await bestellt(id, { ueberQuelle: 'sammelaktion', auswahl: IDS })).status, 200);
  for (const id of IDS) {
    const bm = (await stand(id)).bestellmass;
    assert.deepEqual(bm.bestellt, { b: 400, l: 323 }, id);
    assert.equal(bm.gemeinsam, true);
    assert.deepEqual([...bm.gruppeIds].sort(), [...IDS].sort());
  }
}));

test('Klick im Bestellmail-Dialog: das Bestellmass der Mail aus der Server-Rechnung wird uebernommen', async () => mitServer(async ({ get, bestellt, stand }) => {
  const mail = (await (await get('/api/einkauf/bestellmail?lieferant=A&ziel=kettler')).json());
  const bms = mail.mails?.[0]?.bestellmasse;
  assert.ok(bms && Object.keys(bms).length === 3, `Mail liefert drei Bestellmasse: ${JSON.stringify(Object.keys(bms ?? {}))}`);
  assert.equal((await bestellt(IDS[2], { ueberQuelle: 'bestellnachricht', bestellmass: bms[IDS[2]] })).status, 200);
  const bm = (await stand(IDS[2])).bestellmass;
  assert.deepEqual(bm.bestellt, { b: 400, l: 323 });
  assert.equal(bm.gemeinsam, true);
}));

test('Klick im Bestellmail-Dialog: ein verfaelschtes Bestellmass wird verworfen, die Server-Rechnung gilt (#3050 Punkt 3)', async () => mitServer(async ({ bestellt, stand }) => {
  const erfunden = { v: 1, referenz: '#T4-3', stueck: 1, bestellt: { b: 400, l: 100 }, kettel: { b: 240, l: 320 }, volleBreite: true, lfm: 1, text: 'erfunden' };
  assert.equal((await bestellt(IDS[2], { ueberQuelle: 'bestellnachricht', bestellmass: erfunden })).status, 200);
  const bm = (await stand(IDS[2])).bestellmass;
  assert.notDeepEqual(bm.bestellt, { b: 400, l: 100 }, 'das verfaelschte Mass darf nicht gespeichert werden');
  assert.deepEqual(bm.bestellt, { b: 400, l: 243 }, 'Einzelklick ohne Auswahl: Server rechnet 400 x 243 fuer 240 x 320');
}));

test('Klick im Bestellmail-Dialog: passende Masse, aber manipulierte Zusatzfelder - gespeichert wird die Server-Rechnung (Review #3132)', async () => mitServer(async ({ get, bestellt, stand }) => {
  const mail = await (await get('/api/einkauf/bestellmail?lieferant=A&ziel=kettler')).json();
  const echt = mail.mails[0].bestellmasse[IDS[2]];
  const falsch = { ...echt, einzige: true, referenz: 'fremd-1', gruppenRefs: ['fremd-1'], mitglieder: [{ b: 240, l: 320 }], lage: 'Lage: erfunden' };
  assert.equal((await bestellt(IDS[2], { ueberQuelle: 'bestellnachricht', bestellmass: falsch })).status, 200);
  const bm = (await stand(IDS[2])).bestellmass;
  assert.equal(bm.einzige, true === echt.einzige ? true : undefined);
  assert.notEqual(bm.referenz, 'fremd-1');
  assert.deepEqual(bm.gruppenRefs, echt.gruppenRefs);
  assert.deepEqual(bm.mitglieder, echt.mitglieder);
  assert.equal(bm.lage, echt.lage);
}));

test('Kettler- und Abholer-Nachricht nennen das gespeicherte Gruppenmass und die Lage', async () => mitServer(async ({ get, bestellt }) => {
  for (const id of IDS) await bestellt(id, { ueberQuelle: 'sammelaktion', auswahl: IDS });
  // Der Abholer bekommt seine Nachricht erst, wenn die AB einen Abholtag nennt (bestaetigter Liefertermin).
  const datei = path.join(PRIVAT_DIR, 'auftragsstatus.json');
  const roh = JSON.parse(fs.readFileSync(datei, 'utf8'));
  for (const e of Object.values(roh.positionen ?? roh)) if (e?.status === 'bestellt') e.beschaffung = { ...(e.beschaffung ?? {}), liefertermin: '2027-01-12' };
  fs.writeFileSync(datei, JSON.stringify(roh));
  const k = await (await get(`/api/einkauf/kettelversand?orderId=${encodeURIComponent(ORDER)}`)).json();
  const kettler = k.nachrichten?.kettler?.text ?? '';
  const abholer = k.nachrichten?.abholer?.text ?? '';
  assert.match(kettler, /gemeinsamen Stücks 400 × 323 cm/, kettler);
  assert.match(kettler, /Lage: /, kettler);
  assert.match(abholer, /400 × 323/, abholer);
}));
