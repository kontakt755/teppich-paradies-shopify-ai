import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Liquid } from 'liquidjs';

// Rendert das echte snippets/tp-galerie-fremde-farbe.liquid. Zwei Zweige gelten nur fuer
// die Lieferantenkollektion mit der Kennung ' 027 ' in grosshandel.sku (Namen erfunden).
const root = path.resolve(import.meta.dirname, '../..');
const quelle = fs.readFileSync(path.join(root, 'snippets/tp-galerie-fremde-farbe.liquid'), 'utf8');
const engine = new Liquid();

const variante = (farbe, code) => ({ options: [farbe], sku: `TEST4_${code}` });
const produkt = (kollektion) => ({
  options_with_values: [{ name: 'Farbe', position: 1, values: ['Rot', 'Blau'] }],
  selected_or_first_available_variant: variante('Rot', '011'),
  variants: [variante('Rot', '011'), variante('Blau', '022')],
  media: [{ alt: 'Testflor | Farbe: Rot | Muster' }],
  metafields: { grosshandel: { sku: { value: kollektion } } },
});
const fremd = async (kollektion, alt) => (await engine.parseAndRender(quelle, { product: produkt(kollektion), alt })).trim();

const NUMMER_FREMD = 'Testflor (Farbnr. 022)';
const NUMMER_EIGEN = 'Testflor (Farbnr. 011)';
const ALTES_MUSTER = 'Testflor Teppichboden Rot (011)';

test('Kollektion 027: die Farbnummer im Alt-Text entscheidet', async () => {
  assert.equal(await fremd('Testlinie 027 Testflor', NUMMER_FREMD), 'ja');
  assert.equal(await fremd('Testlinie 027 Testflor', NUMMER_EIGEN), '');
});

test('Kollektion 027: altes Musterbild weicht, sobald ein Originalbild der Farbe da ist', async () => {
  assert.equal(await fremd('Testlinie 027 Testflor', ALTES_MUSTER), 'ja');
});

test('andere Kollektionen bleiben unberuehrt, auch mit angehaengter 027 oder Farbe 027', async () => {
  for (const kollektion of ['Testlinie 026 Testflor', 'Anderelinie027 Testflor', 'Testvinyl 141 (Farbe 027)', '']) {
    assert.equal(await fremd(kollektion, NUMMER_FREMD), '', kollektion);
    assert.equal(await fremd(kollektion, ALTES_MUSTER), '', kollektion);
  }
});
