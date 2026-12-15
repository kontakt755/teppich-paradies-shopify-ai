import test from 'node:test';
import assert from 'node:assert/strict';
import { festpreisSku, istFestpreisZeile, alsQuellzeile } from '../lib/festpreis-zeile.mjs';
import { ergaenzeFestpreisQuellen, normalisiereLineItem, FESTPREIS_QUELLEN_QUERY } from '../sync/orders.mjs';
import { resolveLineItem, propertiesMap } from '../lib/resolve.mjs';
import { ausfuehrungFuer, einkaufsmenge } from '../lib/bestelluebersicht.mjs';

const mf = (namespace, key, value) => ({ namespace, key, type: 'single_line_text_field', value });

// Quellvariante, wie die Admin API sie liefert (Fixture ohne echte Daten).
const quelleRoh = () => ({
  id: 'gid://shopify/ProductVariant/777', sku: 'KT-SAND', title: 'Sand Hell',
  metafields: { nodes: [mf('einkauf', 'lieferant', 'A'), mf('einkauf', 'artikelnummer', 'A-400')] },
  lieferant: { nodes: [] },
  custom: { nodes: [] },
  product: {
    id: 'gid://shopify/Product/7', handle: 'testteppich-nach-mass', title: 'Testteppich nach Maß', productType: 'Teppich',
    metafields: { nodes: [mf('custom', 'preis_pro_001_qm', 'true')] },
    grosshandel: { nodes: [] },
  },
});

const festpreisZeile = (extra = {}) => normalisiereLineItem({
  id: 'gid://shopify/LineItem/1', sku: 'FP-777-R-200x300-K', title: 'Testteppich nach Maß',
  variantTitle: 'Sand Hell · 200 × 300 cm, gekettelt', quantity: 1,
  customAttributes: [
    { key: '_Maße', value: '200 × 300 cm' }, { key: '_Einfassung', value: 'Gekettelt' }, { key: '_Form', value: 'Rechteck' },
    { key: '_Fläche (abgerechnet)', value: '6 m²' }, { key: '_Kante umlaufend', value: '10 m' }, { key: '_Garn', value: 'Ton in Ton' },
    { key: '_Farbnummer', value: '12' }, { key: '_Quellprodukt', value: 'testteppich-nach-mass' }, { key: '_Quellvariante', value: '777' },
    { key: '_Flaeche', value: '600' }, { key: '_Kante', value: '1000' },
  ],
  variant: {
    id: 'gid://shopify/ProductVariant/9001', sku: 'FP-777-R-200x300-K', title: 'Sand Hell · 200 × 300 cm, gekettelt',
    metafields: { nodes: [] }, lieferant: { nodes: [] }, custom: { nodes: [] },
    product: { id: 'gid://shopify/Product/90', handle: 'fp-testteppich-nach-mass', title: 'Testteppich nach Maß', metafields: { nodes: [] }, grosshandel: { nodes: [] } },
  },
  ...extra,
});

test('festpreisSku liest Quellvariante und Mass nur aus der Server-Artikelnummer', () => {
  assert.deepEqual(festpreisSku('FP-777-R-200x300-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'rechteck', formName: 'Rechteck', w: 200, l: 300 });
  assert.deepEqual(festpreisSku('FP-777-RU-120x120-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'rund', formName: 'Rund', w: 120, l: 120 });
  assert.deepEqual(festpreisSku('FP-777-OV-80x150-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'oval', formName: 'Oval', w: 80, l: 150 });
  for (const s of ['FP-777-R-200x300', 'FP-x-R-200x300-K', 'KT-SAND', 'FP-777-R-0x300-K', 'FP-777-RU-120x130-K', 'FP-777-HR-100x200-K', null]) assert.equal(festpreisSku(s), null);
});

test('istFestpreisZeile verlangt Artikelnummer und Festpreis-Produkt', () => {
  assert.equal(istFestpreisZeile(festpreisZeile()), true);
  const fremd = festpreisZeile();
  fremd.variant.product.handle = 'irgendein-produkt';
  assert.equal(istFestpreisZeile(fremd), false);
});

test('alsQuellzeile: Quellvariante, sichtbare Angaben, Mass aus der Artikelnummer statt aus geaenderten Angaben', () => {
  const li = festpreisZeile();
  li.customAttributes.find(a => a.key === '_Maße').value = '400 × 900 cm'; // vom Kunden veraendert
  const z = alsQuellzeile(li, normalisiereLineItem({ variant: quelleRoh() }).variant);
  const p = propertiesMap(z.customAttributes);
  assert.equal(p['Maße'], '200 × 300 cm');
  assert.equal(p.Einfassung, 'Gekettelt');
  assert.equal(p['Kante umlaufend'], '10 m');
  assert.equal(p.Garn, 'Ton in Ton');
  assert.equal(p.Farbnummer, '12');
  assert.equal(z.sku, 'KT-SAND');
  assert.equal(z.variantTitle, 'Sand Hell');
  assert.equal(z.variant.product.handle, 'testteppich-nach-mass');
  assert.equal(z.id, 'gid://shopify/LineItem/1');
  assert.deepEqual(z.festpreis, { sku: 'FP-777-R-200x300-K', variantId: 'gid://shopify/ProductVariant/9001', handle: 'fp-testteppich-nach-mass', quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'rechteck', breiteCm: 200, laengeCm: 300, quelleFehlt: false });
  assert.equal(istFestpreisZeile(z), false);
});

test('ergaenzeFestpreisQuellen stellt die Zeile um und die Abwicklung liest sie wie einen Kettelteppich', async () => {
  const orders = [{ id: 'gid://shopify/Order/1', lineItems: { nodes: [festpreisZeile()] } }];
  const aufrufe = [];
  const proxy = { execute: async (q, v) => { aufrufe.push([q, v]); return { nodes: [quelleRoh()] }; } };
  const r = await ergaenzeFestpreisQuellen(proxy, orders);
  assert.deepEqual(r, { zeilen: 1, fehler: null });
  assert.equal(aufrufe[0][0], FESTPREIS_QUELLEN_QUERY);
  assert.deepEqual(aufrufe[0][1], { ids: ['gid://shopify/ProductVariant/777'] });
  const li = orders[0].lineItems.nodes[0];
  const item = resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: [li] });
  assert.equal(item.sku, 'KT-SAND');
  assert.equal(item.einkauf.artikelnummer, 'A-400');
  assert.equal(item.produkt.handle, 'testteppich-nach-mass');
  assert.deepEqual(item.eingaben.masse, { breiteCm: 200, laengeCm: 300 });
  assert.equal(item.masspruefung.status, 'ok');
  assert.equal(item.produkt.festpreis, true);
  assert.deepEqual(ausfuehrungFuer(propertiesMap(li.customAttributes)), ['Fertigmaß: 200 × 300 cm (Rechteck)', 'Einfassung: Gekettelt, umlaufend 10 m, Garn Ton in Ton']);
});

test('Quellvariante nicht lesbar: Zeile bleibt mit Mass stehen und die Masspruefung meldet es', async () => {
  const orders = [{ id: 'gid://shopify/Order/1', lineItems: { nodes: [festpreisZeile()] } }];
  const r = await ergaenzeFestpreisQuellen({ execute: async () => { throw new Error('kaputt'); } }, orders);
  assert.equal(r.fehler, 'kaputt');
  const li = orders[0].lineItems.nodes[0];
  assert.equal(li.festpreis.quelleFehlt, true);
  assert.equal(propertiesMap(li.customAttributes)['Maße'], '200 × 300 cm');
  const item = resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: [li] });
  assert.equal(item.masspruefung.status, 'unlesbar');
});

test('Bestellung ohne Festpreis-Zeile: kein Abruf', async () => {
  const proxy = { execute: async () => { throw new Error('darf nicht laufen'); } };
  assert.deepEqual(await ergaenzeFestpreisQuellen(proxy, [{ lineItems: { nodes: [{ sku: 'KT-SAND', variant: { product: { handle: 'x' } } }] } }]), { zeilen: 0, fehler: null });
});

test('Zwei gleiche Festpreis-Teppiche: der Einkauf bestellt zwei Stueck (Codex-Review #2983)', async () => {
  const orders = [{ id: 'gid://shopify/Order/1', lineItems: { nodes: [festpreisZeile({ quantity: 2 })] } }];
  await ergaenzeFestpreisQuellen({ execute: async () => ({ nodes: [quelleRoh()] }) }, orders);
  const li = orders[0].lineItems.nodes[0];
  const item = resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: [li] });
  assert.equal(item.masspruefung.status, 'ok');
  const e = einkaufsmenge(item, 2, { massanfertigung: true });
  assert.deepEqual([e.menge, e.text], [2, '2 Stück nach Maß · 200 × 300 cm']);
  assert.equal(einkaufsmenge(item, 1, { massanfertigung: true }).menge, 1);
  // Klassische Zeile: Menge ist Flaeche in 0,01 m2, bestellt wird ein Stueck.
  assert.equal(einkaufsmenge({ ...item, produkt: { ...item.produkt, festpreis: false } }, 600, { massanfertigung: true }).menge, 1);
});

// --- Rund und Oval mit Formzuschlag (Issue 2998) ---
const FZ_REGEL = JSON.stringify({ rund_oval: { fest_cent: 4900 } });
const quelleMitZuschlag = () => {
  const q = quelleRoh();
  q.product.metafields.nodes.push(mf('service', 'formzuschlag', FZ_REGEL));
  return q;
};
const formZeile = (sku, form, masse) => festpreisZeile({
  sku,
  customAttributes: [
    { key: '_Maße', value: masse }, { key: '_Einfassung', value: 'Gekettelt' }, { key: '_Form', value: form },
    { key: '_Garn', value: 'Ton in Ton' }, { key: '_Quellprodukt', value: 'testteppich-nach-mass' }, { key: '_Quellvariante', value: '777' },
  ],
  variant: { ...festpreisZeile().variant, sku },
});

test('Rund: Form, Durchmesser und Kante nach der Kontur aus der Artikelnummer; der Zuschlag im Festpreis ist keine Fehlmeldung', async () => {
  const li0 = formZeile('FP-777-RU-120x120-K', 'Rund', 'Ø 999 cm'); // Angabe vom Kunden veraendert
  const orders = [{ id: 'gid://shopify/Order/1', lineItems: { nodes: [li0] } }];
  await ergaenzeFestpreisQuellen({ execute: async () => ({ nodes: [quelleMitZuschlag()] }) }, orders);
  const li = orders[0].lineItems.nodes[0];
  const p = propertiesMap(li.customAttributes);
  assert.deepEqual([p.Form, p['Maße'], p['Kante umlaufend']], ['Rund', 'Ø 120 cm', '3,77 m']);
  assert.equal(li.festpreis.form, 'rund');
  const item = resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: [li] });
  assert.deepEqual(item.eingaben.masse, { breiteCm: 120, laengeCm: 120 });
  assert.equal(item.masspruefung.status, 'ok');
  assert.equal(item.formzuschlag, null, 'der Zuschlag steckt im Festpreis, es gibt keine Zuschlagzeile zu pruefen');
  // Gegenprobe: dieselbe Zeile als klassische Zeile ohne Zuschlagzeile haette die Warnung "Formzuschlag fehlt".
  const klassisch = { ...li, festpreis: undefined };
  const alt = resolveLineItem({ lineItem: klassisch, variant: li.variant, alleZeilen: [klassisch] });
  assert.equal(alt.formzuschlag.status, 'fehlt');
  assert.deepEqual(ausfuehrungFuer(p).slice(0, 1), ['Fertigmaß: Ø 120 cm (Rund)']);
});

test('Oval: Maße, Form und Kante (Ellipse) aus der Artikelnummer', async () => {
  const orders = [{ id: 'gid://shopify/Order/1', lineItems: { nodes: [formZeile('FP-777-OV-200x300-K', 'Oval', '200 × 300 cm')] } }];
  await ergaenzeFestpreisQuellen({ execute: async () => ({ nodes: [quelleMitZuschlag()] }) }, orders);
  const li = orders[0].lineItems.nodes[0];
  const p = propertiesMap(li.customAttributes);
  assert.deepEqual([p.Form, p['Maße'], p['Kante umlaufend']], ['Oval', '200 × 300 cm', '7,93 m']);
  const item = resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: [li] });
  assert.deepEqual(item.eingaben.masse, { breiteCm: 200, laengeCm: 300 });
  assert.equal(item.formzuschlag, null);
});
