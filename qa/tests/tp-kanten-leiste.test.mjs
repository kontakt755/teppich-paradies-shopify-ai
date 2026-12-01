// Kantenleiste unter dem Preis (snippets/tp-kanten-leiste) und Etiketten auf den
// Galeriebildern (snippets/tp-serena-galerie-label). Anlass 2026-12-01: Auf
// Paspel- und Cover-Teppichen war oben weder die gewaehlte Kante noch ein
// Wechsel zu sehen. Rendert das echte Liquid mit LiquidJS, ohne Netzwerk.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lies = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ohneDoc = (s) => s.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid();
engine.registerFilter('money_without_currency', (cent) => (Number(cent) / 100).toFixed(2).replace('.', ','));

const val = (value) => ({ value });
function produkt(id, art, { label, preis = 94, basis = 500, verfuegbar = true } = {}) {
  const service = { einfassung: val(art) };
  if (label) service.einfass_label = val(label);
  const variante = { id: id * 10 + 1, price: preis, available: verfuegbar,
    metafields: { service: { einfassen: val('Verfügbar'), basisvariante: val({ id: basis }) } } };
  return { id, url: `/products/p${id}`, available: true, variants: [variante], metafields: { service } };
}
function seite(liste, aktiv = 0) {
  const product = { ...liste[aktiv], selected_or_first_available_variant: liste[aktiv].variants[0] };
  product.metafields = { service: { ...liste[aktiv].metafields.service, einfass_gruppe: val(liste) } };
  return product;
}
const leiste = ohneDoc(lies('snippets/tp-kanten-leiste.liquid'));
async function chips(product) {
  const html = await engine.parseAndRender(leiste, { product });
  const liste = [...html.matchAll(/<a\s+class="tp-kl__chip( is-aktiv)?"([^>]*)>\s*<span class="tp-kl__name">([^<]*)<\/span>\s*<span class="tp-kl__preis">([^<]*)<\/span>/g)]
    .map((m) => ({ aktiv: !!m[1], attr: m[2], name: m[3], preis: m[4].replace('&nbsp;', ' ') }));
  return { html, liste };
}

test('Leiste: feste Reihenfolge, gewählte Kante markiert, Preis je m²', async () => {
  const gruppe = [produkt(3, 'Cover', { preis: 279 }), produkt(1, 'Ketteln', { preis: 94 }), produkt(2, 'Paspelband', { preis: 114 })];
  const { liste } = await chips(seite(gruppe, 0));
  assert.deepEqual(liste.map((c) => [c.name, c.preis, c.aktiv]), [
    ['Gekettelt', '94 €/m²', false],
    ['Paspel', '114 €/m²', false],
    ['Cover', '279 €/m²', true],
  ]);
  assert.match(liste[2].attr, /aria-current="true"/);
});

test('Leiste: Link nimmt die Variante derselben Farbe mit und springt nicht nach unten', async () => {
  const { liste } = await chips(seite([produkt(1, 'Ketteln'), produkt(2, 'Cover')]));
  assert.match(liste[1].attr, /href="\/products\/p2\?variant=21"/);
  assert.match(liste[1].attr, /data-kl-ziel="\/products\/p2"/);
});

test('Leiste: eigene Bezeichnung des Produkts ersetzt die feste', async () => {
  const gruppe = [produkt(1, 'Ketteln'), produkt(2, 'Paspelband', { label: 'Paspel (Kontrast)' })];
  const { liste } = await chips(seite(gruppe));
  assert.deepEqual(liste.map((c) => c.name), ['Gekettelt', 'Paspel (Kontrast)']);
});

test('Leiste: Kante ohne diese Farbe ist versteckt, eine einzige Kante zeigt nichts', async () => {
  const gruppe = [produkt(1, 'Ketteln'), produkt(2, 'Cover', { basis: 999 })];
  const { liste } = await chips(seite(gruppe));
  assert.match(liste[1].attr, /hidden/);
  assert.doesNotMatch(liste[0].attr, /hidden/);
  assert.equal((await chips(seite([produkt(1, 'Ketteln')]))).html.trim(), '');
});

const etikettQuelle = lies('snippets/tp-serena-galerie-label.liquid');
async function etikett(alt, { material = 7, id = 1, suffix = 'einfassung' } = {}) {
  const html = await engine.parseAndRender(etikettQuelle, {
    product: { template_suffix: suffix }, material_id: material, media: { id, alt, media_type: 'image' } });
  return (html.match(/>([^<]*)</) || [, ''])[1];
}

test('Etikett: Kantenbild und Vergleich nennen sich selbst, auch ohne Materialfoto', async () => {
  for (const alt of ['Kante: Cover · Skizze, nicht maßstäblich', 'Kantenvergleich · Skizze, nicht maßstäblich']) {
    assert.equal(await etikett(alt), alt);
    assert.equal(await etikett(alt, { material: 0 }), alt);
  }
});

test('Etikett: Raumbild sagt, dass auch die Kante abweichen kann', async () => {
  const alt = 'Linie Teppich nach Maß | Farbe: Sand (1) | Raumbild 1 (Beispielbild, Farbe kann abweichen)';
  assert.equal(await etikett(alt), 'Raumbeispiel · Kante und Farbe können abweichen');
});

test('Etikett: übrige Bilder und andere Vorlagen bleiben wie bisher', async () => {
  assert.equal(await etikett('Linie | Detailansicht'), 'Produktansicht · Farbe kann abweichen');
  assert.equal(await etikett('Linie | Detailansicht', { id: 7 }), 'Echtes Materialfoto');
  assert.equal(await etikett('Linie | Detailansicht', { material: 0 }), '');
  assert.equal(await etikett('Kante: Cover · Skizze', { suffix: 'teppich' }), '');
});
