import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR auf einen Testordner
import test from 'node:test';
import assert from 'node:assert/strict';
import { warenbestellungenBlock } from '../ansichten/heute/warenbestellungen.mjs';

// Erfundene Bestellungen.
const zeile = (n, tage) => ({ orderId: `o${n}`, orderName: `#T${n}`, kundenname: `Kunde ${n}`, datum: new Date(Date.now() - tage * 86400000).toISOString(), gesamtbetrag: 100, waehrung: 'EUR',
  zahlungsstatus: 'PAID', fulfillmentstatus: 'UNFULFILLED', testbestellung: false, storniert: false, tags: { typ: ['TYP-WARE'] }, positionen: [{ lineItemId: `l${n}`, titel: 'Testteppich', istMuster: false, mengeBestellt: 1 }], positionsstatus: {} });
const daten = { verfuegbar: true, zeilen: Array.from({ length: 7 }, (_, i) => zeile(i + 1, 20 - i)) };
const g = (n, o) => ({ orderId: `o${n}`, name: `#T${n}`, stufe: null, unbekannt: false, wort: 'Bleibt etwa 40 € (40 %)', titel: 'Schätzung', ...o });

test('Heute: rot und offen stehen an der Bestellung, Unauffaelliges nicht, Verdecktes als eine Zeile', () => {
  const ohne = warenbestellungenBlock({ daten });
  const html = warenbestellungenBlock({ daten, gewinn: { verfuegbar: true, bestellungen: [
    g(1, { stufe: 'rot', wort: 'Verlust: etwa −20 €', titel: 'vor allem <Lieferzuschläge>' }), g(2), g(3, { unbekannt: true, wort: 'Gewinn nicht berechenbar', titel: 'Einkaufspreis fehlt' }), g(7, { stufe: 'gelb', wort: 'Bleibt wenig' }),
  ] } });
  assert.match(html, /ampel-rot[^]*Verlust: etwa −20 €/);
  assert.match(html, /&lt;Lieferzuschläge&gt;/);
  assert.match(html, /Gewinn nicht berechenbar/);
  assert.doesNotMatch(html, /Bleibt etwa 40/);
  assert.match(html, /Weitere mit wenig Gewinn<\/span> #T7/);
  for (const leer of [null, { verfuegbar: false, nurInhaber: true }]) assert.equal(warenbestellungenBlock({ daten, gewinn: leer }), ohne);
});

test('Heute: nicht gerechnete Bestellung (z. B. unbezahlt) steht als ungeprueft da, nicht still', () => {
  const html = warenbestellungenBlock({ daten, gewinn: { verfuegbar: true, bestellungen: [g(1), g(2), g(3), g(4)] } });
  assert.equal(html.match(/Gewinn noch nicht geprüft/g)?.length, 1, 'nur #T5 unter den fuenf sichtbaren');
});

test('Heute: Einkauf nur aus dem Kostenfeld steht als "Vorläufig" da, ohne Farbe', () => {
  const html = warenbestellungenBlock({ daten, gewinn: { verfuegbar: true, bestellungen: [g(1, { vorlaeufig: true, wort: 'Vorläufig: bleibt etwa 40 € (40 %)', titel: 'ohne Beleg' })] } });
  assert.match(html, /class="muted" title="ohne Beleg">Vorläufig: bleibt etwa 40 €/);
  assert.doesNotMatch(html, /ampel-/);
});

test('API: ohne Recht keine Betraege, ohne Bestelldaten ein Hinweis', async () => {
  const { createApi } = await import('../../../scripts/dashboard-api.mjs');
  const api = createApi({ privatDirPath: PRIVAT_DIR });
  assert.equal(api.bestellAmpel({ rolle: 'mitarbeiter', name: 'Mona' }).nurInhaber, true);
  assert.equal(api.bestellAmpel(null).verfuegbar, false);
});

test('API: offene Bestellung bleibt nach 45 Tagen dabei, versendete faellt heraus, unbezahlte fehlt', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const { createApi } = await import('../../../scripts/dashboard-api.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ampel-'));
  const geld = x => ({ shopMoney: { amount: String(x), currencyCode: 'EUR' } });
  const o = (n, versand, zahlung) => ({ id: `gid://shopify/Order/${n}`, name: `#T${n}`, createdAt: '2099-01-01T10:00:00Z', cancelledAt: null, test: false, tags: [], displayFinancialStatus: zahlung, displayFulfillmentStatus: versand,
    totalPriceSet: geld(119), currentTotalPriceSet: geld(119), currentTotalTaxSet: geld(19), fulfillments: [],
    lineItems: { nodes: [{ id: `gid://shopify/LineItem/${n}`, title: 'Testkleber', quantity: 1, currentQuantity: 1, sku: 'T-1', customAttributes: [], originalUnitPriceSet: geld(119), discountedUnitPriceSet: geld(119), product: { handle: 'testkleber', title: 'Testkleber', productType: 'Zubehör', tags: [] }, variant: { id: 'gid://shopify/ProductVariant/1', title: 'Default Title' } }] } });
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'));
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ erstellt: '2099-06-01T10:00:00Z', orders: [o(1, 'UNFULFILLED', 'PAID'), o(2, 'FULFILLED', 'PAID'), o(3, 'UNFULFILLED', 'PENDING')] }));
  const r = createApi({ privatDirPath: dir, now: () => new Date('2099-06-01T10:00:00Z') }).bestellAmpel(null);
  assert.deepEqual(r.bestellungen.map(b => b.name), ['#T1']);
  assert.match(r.bestellungen[0].titel, /Einkaufspreis fehlt/);
  fs.mkdirSync(path.join(dir, 'lexikon'));
  fs.writeFileSync(path.join(dir, 'lexikon', 'einkaufskosten.json'), JSON.stringify({ kosten: { 'gid://shopify/ProductVariant/1': 10 } }));
  const mit = createApi({ privatDirPath: dir, now: () => new Date('2099-06-01T10:00:00Z') });
  assert.ok(!JSON.stringify(mit.bestellAmpel(null)).includes('"kosten"'), 'Kostenblatt nur fuer Skript und Probe');
  const b = mit.bestellAmpel(null, { kosten: true }).bestellungen[0];
  assert.doesNotMatch(b.titel, /Einkaufspreis fehlt/, 'Kostenfeld gefunden');
  assert.equal(b.kosten.dbVorWerbung, null, 'andere Angaben fehlen: weiter keine Zahl');
  fs.rmSync(dir, { recursive: true, force: true });
});
