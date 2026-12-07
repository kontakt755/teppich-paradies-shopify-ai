import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auswahl, istEchteMarke, abfrageText } from '../scripts/marke-dachmarke.mjs';

test('echte Fremdmarken behalten ihren Namen, Eigennamen und Hausware bekommen die Dachmarke', () => {
  const echte = ['marke a', 'marke b'];
  assert.equal(istEchteMarke('Marke A', echte), true);
  assert.equal(istEchteMarke(' marke b ', echte), true);
  assert.equal(istEchteMarke('Lizenz-Kollektion', echte), true);
  assert.equal(istEchteMarke('Palura', echte), false);
  assert.equal(istEchteMarke('TeppichParadies', echte), false);
});

test('auswahl laesst gesetzte Produkte aus und trennt Fremdmarken', () => {
  const p = [
    { id: '1', vendor: 'Cavero', dachmarke: null },
    { id: '2', vendor: 'Cavero', dachmarke: { value: 'Hausmarke' } },
    { id: '3', vendor: 'Marke A', dachmarke: null },
  ];
  const { rein, fremd } = auswahl(p, 'Hausmarke', ['marke a']);
  assert.deepEqual(rein.map((x) => x.id), ['1']);
  assert.deepEqual(fremd.map((x) => x.id), ['3']);
});

test('Abfrage nimmt nur aktive und Entwurfs-Produkte der Bodenbelag-Typen', () => {
  const q = abfrageText();
  assert.match(q, /product_type:"Teppichboden"/);
  assert.match(q, /status:active OR status:draft/);
  assert.doesNotMatch(q, /Musterservice|Bauchemie/);
});

test('Theme gibt die Dachmarke nur aus dem Metafeld aus', () => {
  const snippet = readFileSync(new URL('../../snippets/tp-dachmarke.liquid', import.meta.url), 'utf8');
  assert.match(snippet, /metafields\.custom\.dachmarke\.value/);
  assert.doesNotMatch(snippet, /\.vendor/);
  const sd = readFileSync(new URL('../../snippets/tp-product-structured-data.liquid', import.meta.url), 'utf8');
  assert.match(sd, /metafields\.custom\.dachmarke\.value != blank/);
});

test('eanZeilen nimmt nur Varianten mit EAN und haelt die Zuordnung fuer den Rueckweg fest', async () => {
  const { eanZeilen } = await import('../scripts/marke-dachmarke.mjs');
  const z = eanZeilen({ id: 'p1', title: 'Velora', productType: 'Wohnteppich' }, [
    { id: 'v1', barcode: ' 4000000000001 ' }, { id: 'v2', barcode: '' }, { id: 'v3', barcode: null },
  ]);
  assert.deepEqual(z, [{ produktId: 'p1', titel: 'Velora', typ: 'Wohnteppich', varianteId: 'v1', ean: '4000000000001' }]);
});

test('Produkttabelle zeigt die Herstellerzeile nur bei gesetzter Dachmarke', () => {
  const t = readFileSync(new URL('../../blocks/tp-produktinfo-tabelle.liquid', import.meta.url), 'utf8');
  const i = t.indexOf('product.metafields.custom.dachmarke.value != blank');
  assert.ok(i > 0);
  assert.match(t.slice(i, i + 600), />Hersteller</);
  assert.match(t.slice(i, i + 600), /shop\.address\.address1/);
});
