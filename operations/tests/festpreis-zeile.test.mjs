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
  assert.deepEqual(festpreisSku('FP-777-R-200x300-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'rechteck', formName: 'Rechteck', w: 200, l: 300, radius: 0 });
  assert.deepEqual(festpreisSku('FP-777-RU-120x120-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'rund', formName: 'Rund', w: 120, l: 120, radius: 0 });
  assert.deepEqual(festpreisSku('FP-777-OV-80x150-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'oval', formName: 'Oval', w: 80, l: 150, radius: 0 });
  assert.deepEqual(festpreisSku('FP-777-HR-101x51-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'halbrund', formName: 'Halbrund', w: 101, l: 51, radius: 0 });
  assert.deepEqual(festpreisSku('FP-777-AE20-200x300-K'), { quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'abgerundete-ecken', formName: 'Abgerundete Ecken', w: 200, l: 300, radius: 20 });
  for (const s of ['FP-777-R-200x300', 'FP-x-R-200x300-K', 'KT-SAND', 'FP-777-R-0x300-K', 'FP-777-RU-120x130-K', 'FP-777-HR-100x200-K', 'FP-777-VK-100x90-K', 'FP-777-AE-200x300-K', 'FP-777-AE15-200x300-K', 'FP-777-AE30-50x100-K', 'FP-777-AE30-59x300-K', 'FP-777-OV10-80x150-K', 'FP-777-XX-80x150-K', null]) assert.equal(festpreisSku(s), null);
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
  assert.deepEqual(z.festpreis, { sku: 'FP-777-R-200x300-K', variantId: 'gid://shopify/ProductVariant/9001', handle: 'fp-testteppich-nach-mass', quellvarianteId: 'gid://shopify/ProductVariant/777', form: 'rechteck', radiusCm: 0, breiteCm: 200, laengeCm: 300, quelleFehlt: false });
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

const SONDER_REGEL = JSON.stringify({ rund_oval: { fest_cent: 0 }, sonder: { je_lfm_cent: 300 } });
const quelleSonder = () => {
  const q = quelleRoh();
  q.product.metafields.nodes.push(mf('service', 'formzuschlag', SONDER_REGEL));
  return q;
};
async function sonderzeile(sku, form, masse) {
  const orders = [{ id: 'gid://shopify/Order/1', lineItems: { nodes: [formZeile(sku, form, masse)] } }];
  await ergaenzeFestpreisQuellen({ execute: async () => ({ nodes: [quelleSonder()] }) }, orders);
  const li = orders[0].lineItems.nodes[0];
  return { li, p: propertiesMap(li.customAttributes), item: resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: [li] }) };
}

test('Sonderformen: Form, Maß der Box, Eckradius und Kante nach Kontur aus der Artikelnummer; keine Fehlmeldung zum Zuschlag', async () => {
  const faelle = [
    ['FP-777-HR-120x60-K', 'Halbrund', '120 × 60 cm', null, '1,89 m + 1,20 m', 'Fertigmaß: 120 × 60 cm (Halbrund)'],
    ['FP-777-DR-100x150-K', 'Dreieck', '100 × 150 cm', null, '4,3 m', 'Fertigmaß: 100 × 150 cm (Dreieck)'],
    ['FP-777-SE-100x100-K', 'Sechseck', '100 × 100 cm', null, '3 m', 'Fertigmaß: 100 × 100 cm (Sechseck)'],
    ['FP-777-AE20-200x300-K', 'Abgerundete Ecken', '200 × 300 cm', '20 cm', '9,66 m', 'Fertigmaß: 200 × 300 cm (Abgerundete Ecken)'],
    ['FP-777-OG-100x200-K', 'Oval mit geraden Seiten', '100 × 200 cm', null, '5,14 m', 'Fertigmaß: 100 × 200 cm (Oval mit geraden Seiten)'],
  ];
  for (const [sku, form, masse, radius, kante, fertig] of faelle) {
    const { li, p, item } = await sonderzeile(sku, form, 'Ø 999 cm');
    assert.deepEqual([p.Form, p['Maße'], p.Eckradius ?? null], [form, masse, radius], sku);
    if (!kante.includes('+')) assert.equal(p['Kante umlaufend'], kante, sku);
    assert.equal(item.formzuschlag, null, sku);
    assert.equal(item.masspruefung.status, 'ok', sku);
    assert.equal(ausfuehrungFuer(p)[0], fertig, sku);
    assert.equal(li.festpreis.form.length > 0, true);
    assert.equal(li.festpreis.radiusCm, radius ? 20 : 0);
  }
});

test('Halbrund 120: Kante = Halbbogen 1,885 m + gerade Seite 1,20 m = 3,08 m', async () => {
  const { p } = await sonderzeile('FP-777-HR-120x60-K', 'Halbrund', '120 × 60 cm');
  assert.equal(p['Kante umlaufend'], '3,08 m');
});

test('Ein vom Kunden eingeschleuster Eckradius an einer Festpreis-Zeile ohne AE-Nummer faellt weg', async () => {
  const li0 = formZeile('FP-777-DR-100x150-K', 'Dreieck', '100 × 150 cm');
  li0.customAttributes.push({ key: 'Eckradius', value: '30 cm' }, { key: '_Eckradius', value: '30 cm' });
  const orders = [{ id: 'gid://shopify/Order/1', lineItems: { nodes: [li0] } }];
  await ergaenzeFestpreisQuellen({ execute: async () => ({ nodes: [quelleSonder()] }) }, orders);
  assert.equal(propertiesMap(orders[0].lineItems.nodes[0].customAttributes).Eckradius, undefined);
});
