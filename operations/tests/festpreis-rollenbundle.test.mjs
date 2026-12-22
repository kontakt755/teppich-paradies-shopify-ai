import test from 'node:test';
import assert from 'node:assert/strict';
import { ergaenzeFestpreisQuellen, normalisiereLineItem, ORDERS_QUERY, FESTPREIS_QUELLEN_QUERY } from '../sync/orders.mjs';
import { resolveLineItem } from '../lib/resolve.mjs';

const mf = (key, value) => ({ namespace: 'custom', key, value });
const sku = 'FP-777-R-80x150-K';
const quelle = { id: 'gid://shopify/ProductVariant/777', title: 'Sand', product: { title: 'Test',
  handle: 'test', einfassBasis: { namespace: 'service', key: 'einfass_basis', value: 'Rolle' }, metafields: { nodes: [mf('zuschnitt_von_rolle', 'bundle')] } } };
const eltern = { id: 'v', sku, product: { id: 'p', handle: 'fp-rolle-' + sku.toLowerCase() } };
const zeile = () => ({
  id: 'original', quantity: 8, currentQuantity: 4, unfulfilledQuantity: 4,
  originalUnitPriceSet: { shopMoney: { amount: '38.95', currencyCode: 'EUR' } },
  variant: { metafields: [mf('rollenbreite', '4')], product: { id: 'Rolle', metafields: [mf('max_roll_laenge_cm', '800')] } },
  lineItemGroup: { id: 'g', productId: 'p', variantId: 'v', variantSku: sku, quantity: 2,
    customAttributes: [{ key: '_RollenverbrauchCm', value: '100' }, { key: '_Maße', value: '1 × 1 cm' }] },
});
async function umstellen(nodes, daten = [eltern, quelle]) {
  // Wie Shopify: nur liefern, was angefragt wurde - sonst bliebe eine vergessene ID unbemerkt.
  const execute = async (_abfrage, { ids }) => ({ nodes: daten.filter(d => ids.includes(d.id)) });
  await ergaenzeFestpreisQuellen({ execute }, [{ lineItems: { nodes } }]);
  return nodes[0];
}
function status(li) {
  return resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: [li] }).masspruefung.status;
}
test('FP-Rolle liefert Stück statt m², Maß aus SKU, Teilerstattung und ursprüngliche Komponente', async () => {
  const alt = zeile();
  const li = await umstellen([alt]);
  assert.deepEqual([li.id, li.quantity, li.currentQuantity, li.unfulfilledQuantity], ['original', 2, 1, 1]);
  assert.equal(li.originalUnitPriceSet.shopMoney.amount, '155.80');
  assert.equal(li.customAttributes.find(a => a.key === 'Maße').value, '80 × 150 cm');
  assert.equal(li.festpreis.komponente, alt);
  assert.equal(status(li), 'ok');
  assert.equal(await umstellen([li]), li);
});
test('FP-Rolle ohne sichere Zuordnung oder mit Teilstück nie freigeben', async () => {
  for (const li of [await umstellen([zeile()], [quelle]), await umstellen([zeile(), zeile()]),
    await umstellen([{ ...zeile(), currentQuantity: 3 }]), await umstellen([{ ...zeile(), quantity: 10 }])]) {
    assert.equal(li.festpreis.quelleFehlt, true);
    assert.equal(status(li), 'unlesbar');
  }
});
test('Klassischer Zuschnitt bleibt unberührt', async () => {
  const alt = zeile();
  alt.lineItemGroup.variantSku = 'Z-100';
  assert.equal(await umstellen([alt]), alt);
});

test('Gleiche Breite reicht nicht, die Rolle muss zum Teppich gehören', async () => {
  const alt = zeile();
  alt.variant.product.id = 'Fremde Rolle';
  assert.equal(status(await umstellen([alt])), 'unlesbar');
});

test('500-cm-Rolle: 20 cm je Einheit', async () => {
  const alt = zeile();
  alt.variant.metafields = [mf('rollenbreite', '5')];
  alt.lineItemGroup.customAttributes[0].value = '80';
  const li = await umstellen([alt]);
  assert.deepEqual([li.quantity, li.currentQuantity, status(li)], [2, 1, 'ok']);
});

test('Unklare Rollenzeile bleibt mit mindestens 1 Stück sichtbar, 0 bleibt 0', async () => {
  const doppelt = await umstellen([zeile(), zeile()]);
  assert.deepEqual([doppelt.quantity, doppelt.currentQuantity, status(doppelt)], [1, null, 'unlesbar']);
  const weg = await umstellen([{ ...zeile(), currentQuantity: 0, unfulfilledQuantity: 0 }, zeile()]);
  assert.deepEqual([weg.quantity, weg.currentQuantity, weg.unfulfilledQuantity], [1, 0, 0]);
});

test('Mehr als 20 custom-Felder: gezielt nachgelesene Rollenfelder reichen (Codex-Befund PR #3185)', async () => {
  // Shopify kuerzt die Sammelabfrage auf 20 Felder; dann stehen die Pflichtfelder nur noch in den Einzelabfragen.
  const voll = { nodes: Array.from({ length: 20 }, (_, i) => mf('feld_' + i, 'x')) };
  const q = { ...quelle, product: { ...quelle.product, metafields: voll, rollenBezug: mf('zuschnitt_von_rolle', 'bundle') } };
  const roh = zeile();
  roh.variant = { id: 'r', sku: 'TPR', title: '400', metafields: { nodes: [] }, custom: voll,
    product: { id: 'Rolle', handle: 'rolle', title: 'Rolle', metafields: voll } };
  const rolle = { ...roh.variant, rollenBreite: mf('rollenbreite', '4'),
    product: { ...roh.variant.product, rollenLaenge: mf('max_roll_laenge_cm', '800') } };
  const li = await umstellen([normalisiereLineItem(roh)], [eltern, q, rolle]);
  assert.deepEqual([li.quantity, li.currentQuantity, status(li)], [2, 1, 'ok']);
  // Gegenprobe: Ohne die nachgelesene Rolle bliebe dieselbe Bestellung unlesbar.
  assert.equal(status(await umstellen([normalisiereLineItem(roh)], [eltern, q])), 'unlesbar');
  // Laengsrichtung aus der Einzelabfrage: 80 x 150 laengs braucht 150 cm Rolle, die 100 cm der Zeile reichen nicht.
  const laengs = { ...q, product: { ...q.product, rollenRichtung: mf('rollenzuschnitt_richtung', 'laengs') } };
  assert.equal(status(await umstellen([normalisiereLineItem(roh)], [eltern, laengs, rolle])), 'unlesbar');
  // Die grosse Bestellabfrage bleibt schlank: Rollenfelder nur in der kleinen Zusatzabfrage.
  for (const [alias, key] of [['rollenBreite', 'rollenbreite'], ['rollenBezug', 'zuschnitt_von_rolle'],
    ['rollenRichtung', 'rollenzuschnitt_richtung'], ['rollenLaenge', 'max_roll_laenge_cm']]) {
    assert.ok(FESTPREIS_QUELLEN_QUERY.includes(`${alias}: metafield(namespace: "custom", key: "${key}")`), alias);
    assert.ok(!ORDERS_QUERY.includes(alias), alias);
  }
});
