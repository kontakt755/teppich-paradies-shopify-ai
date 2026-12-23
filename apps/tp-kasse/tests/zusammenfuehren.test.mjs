import assert from 'node:assert/strict';
import test from 'node:test';
import { zusammenfuehren, MAX_MENGE } from '../extensions/kasse-zeile/src/zusammenfuehren.mjs';

const a = (value) => (value === undefined ? null : { value });
let nr = 0;
function zeile({ menge = 1, gruppe, zuTeppich, masse, einfassung, form, titel = 'Linguria 174 silbergrau Kettelteppich nach Maß', istMass = false, typ = 'ProductVariant' }) {
  nr += 1;
  return {
    id: `gid://shopify/CartLine/${nr}`, quantity: menge,
    gruppe: a(gruppe), zuTeppich: a(zuTeppich), masse: a(masse), einfassung: a(einfassung), form: a(form),
    merchandise: typ === 'ProductVariant'
      ? { __typename: typ, id: `gid://shopify/ProductVariant/${nr}`, product: { title: titel, istMass } }
      : { __typename: typ }
  };
}
const teppich = (x = {}) => zeile({ menge: 599, gruppe: 'K1', masse: '200 × 300 cm', einfassung: 'Gekettelt', form: 'Rechteck', istMass: true, ...x });
const kettel = (x = {}) => zeile({ menge: 1000, gruppe: 'K1', zuTeppich: 'Linguria', titel: 'Kettelservice', ...x });
const zuschnitt = (x = {}) => zeile({ menge: 1, gruppe: 'K1', zuTeppich: 'Linguria', titel: 'Zuschnitt von der Rolle', ...x });
const ops = (lines) => zusammenfuehren({ cart: { lines } }).operations;

test('Kettelteppich, Kettelservice und Zuschnitt werden eine Zeile mit Mass im Titel', () => {
  const t = teppich(); const k = kettel(); const z = zuschnitt();
  const [op, ...rest] = ops([z, k, t]);
  assert.equal(rest.length, 0);
  assert.equal(op.linesMerge.title, 'Linguria 174 silbergrau Kettelteppich nach Maß – 200 × 300 cm');
  assert.equal(op.linesMerge.parentVariantId, t.merchandise.id);
  assert.deepEqual(op.linesMerge.cartLines, [
    { cartLineId: t.id, quantity: 599 }, { cartLineId: z.id, quantity: 1 }, { cartLineId: k.id, quantity: 1000 }
  ]);
  // Sichtbar bleibt nur der Titel; Angaben fuer die Abwicklung sind versteckt.
  assert.ok(op.linesMerge.attributes.every((x) => x.key.startsWith('_')));
  assert.deepEqual(op.linesMerge.attributes[0], { key: '_Gruppe', value: 'K1' });
  assert.equal(op.linesMerge.price, undefined, 'die Funktion aendert keinen Preis');
});

test('zwei Teppiche bleiben zwei getrennte Zeilen', () => {
  const r = ops([teppich(), kettel(), teppich({ gruppe: 'K2', masse: '100 × 100 cm' }), kettel({ gruppe: 'K2' })]);
  assert.equal(r.length, 2);
  assert.notEqual(r[0].linesMerge.title, r[1].linesMerge.title);
});

test('unveraendert: ohne Zusatzzeile, ohne Gruppe, fremde Ware, Waise', () => {
  assert.deepEqual(ops([teppich()]), []);
  assert.deepEqual(ops([teppich({ gruppe: undefined }), kettel({ gruppe: undefined })]), []);
  assert.deepEqual(ops([zeile({ menge: 2, titel: 'Vinylboden' })]), []);
  assert.deepEqual(ops([kettel()]), [], 'Kettelservice ohne Teppich');
  assert.deepEqual(ops([teppich({ istMass: false }), kettel()]), [], 'Hauptzeile ohne Tag teppich-nach-mass');
});

test('unveraendert: zwei Hauptzeilen oder eine fremde Zeile in derselben Gruppe', () => {
  assert.deepEqual(ops([teppich(), teppich(), kettel()]), []);
  assert.deepEqual(ops([teppich(), kettel(), zeile({ gruppe: 'K1', titel: 'Fremd' })]), []);
});

test('unveraendert: Menge ueber der Shopify-Grenze oder keine Variante', () => {
  assert.deepEqual(ops([teppich({ menge: MAX_MENGE + 1 }), kettel()]), []);
  assert.equal(ops([teppich({ menge: MAX_MENGE }), kettel()]).length, 1);
  assert.deepEqual(ops([teppich(), kettel({ typ: 'CustomProduct' })]), []);
});

test('leere und kaputte Eingaben geben keine Operation', () => {
  assert.deepEqual(zusammenfuehren({}).operations, []);
  assert.deepEqual(zusammenfuehren({ cart: { lines: [] } }).operations, []);
});
