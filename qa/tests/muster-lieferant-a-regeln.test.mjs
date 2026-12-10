// Musterregeln nach dem Vertretergespraech mit dem Hauptlieferanten (12.10.2026):
// Laminat, Parkett, Kork nur auf Anfrage (Inhaber 14.10.2026), Klickvinyl-Muster kommt als Klebe-Ausfuehrung.
// Vinyl von der Rolle und Linoleum: ohne Muster seit 12.10., vom 13.10. an
// wieder mit Muster aus selbst gekauften Probestuecken, seit 01.12.2026 wieder
// ohne (Tag ohne-muster; keine Einstiege und keine Musterzusage in den Kategorien).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = path => readFileSync(join(root, path), 'utf8');
const liquid = new Liquid();

const option = read('snippets/tp-musteroption.liquid');
const optionSource = option.slice(option.indexOf('{%- liquid'), option.lastIndexOf('-%}') + 4);

// Block ohne doc/schema; der Snippet-Aufruf wird durch das vorab berechnete Ergebnis ersetzt.
const block = read('blocks/tp-muster-cta.liquid')
  .replace(/\{% doc %\}[\s\S]*?\{% enddoc %\}/, '')
  .replace(/\{% schema %\}[\s\S]*?\{% endschema %\}/, '')
  .replace(/\{% stylesheet %\}[\s\S]*?\{% endstylesheet %\}/, '')
  .replace("render 'tp-musteroption', product: product", 'echo tp_test_url')
  .replace("render 'tp-muster-grenze', product: product", 'echo tp_test_grenze')
  .replace("render 'tp-muster-hinweis', kontext: 'produkt'", "echo ''")
  .replace("render 'tp-muster-lager', product: product", "echo ''")
  .replace("render 'tp-muster-satz', product: product", "echo ''")
  .replace("render 'tp-kein-muster', product: product", "echo 'TP-KEIN-MUSTER'");
assert.ok(block.includes('echo tp_test_url'), 'Snippet-Aufruf im Block nicht gefunden');
assert.ok(block.includes('echo tp_test_grenze'), 'Grenze-Aufruf im Block nicht gefunden');
assert.ok(block.includes("echo 'TP-KEIN-MUSTER'"), 'Kein-Muster-Hinweis im Block nicht gefunden');
// Ohne Musterweg steht nur der Hinweis (snippets/tp-kein-muster), kein Link zu Muster oder Anfrage
const OHNE_WEG = /pages\/(muster|kontakt)/;

async function cta(product) {
  const tp_test_url = (await liquid.parseAndRender(optionSource, { product })).trim();
  return liquid.parseAndRender(block, {
    product: { template_suffix: '', title: 'Beispiel', ...product },
    tp_test_url,
    tp_test_grenze: '',
    block: { id: 'tp_muster_cta_1', shopify_attributes: '', settings: { label: 'Kostenloses Muster anfragen', hinweis: 'Bis zu 3 Farben, versandkostenfrei' } },
  });
}

test('Laminat, Parkett, Kork: Muster nur per Anfrage zum Kontaktformular, Knopf ohne "kostenlos" (w-161)', async () => {
  const html = await cta({ handle: 'eiche-natur-parkett', type: 'Parkett', tags: [], title: 'Eiche Natur Parkett' });
  assert.match(html, /href="\/pages\/kontakt\?thema=musteranfrage&produkt=Eiche\+Natur\+Parkett&handle=eiche-natur-parkett"/);
  assert.match(html, />\s*Muster anfragen\s*</);
  assert.match(html, /nach kurzer Anfrage/);
  assert.doesNotMatch(html, /[Kk]ostenlos/, 'Inhaber 28.10.2026: ohne "kostenlos"');
  assert.doesNotMatch(html, /pages\/muster\?/);
  for (const type of ['Laminat', 'Kork']) {
    const h = await cta({ handle: 'beispiel', type, tags: [], title: 'Beispiel' });
    assert.match(h, /thema=musteranfrage/, type);
    assert.doesNotMatch(h, /pages\/muster\?/, type);
  }
});

test('Parkett mit ohne-muster oder zubehoer bleibt ganz ohne Knopf', async () => {
  assert.doesNotMatch(await cta({ handle: 'p', type: 'Parkett', tags: ['ohne-muster'] }), OHNE_WEG);
  assert.doesNotMatch(await cta({ handle: 'p', type: 'Parkett', tags: ['zubehoer'] }), OHNE_WEG);
});

test('Laminat und Kork mit ohne-muster bleiben ganz ohne Knopf', async () => {
  assert.doesNotMatch(await cta({ handle: 'l', type: 'Laminat', tags: ['ohne-muster'] }), OHNE_WEG);
  assert.doesNotMatch(await cta({ handle: 'k', type: 'Kork', tags: ['zubehoer'] }), OHNE_WEG);
});

test('Klickvinyl mit Tag muster-klebevariante: Zusatzzeile, Musterweg bleibt', async () => {
  const html = await cta({ handle: 'eiche-klick', type: 'Klickvinyl', tags: ['muster-klebevariante'] });
  assert.match(html, /href="\/pages\/muster\?produkt=eiche-klick"/);
  assert.match(html, /Das Muster zeigt dasselbe Dekor in der Klebeausführung\./);
  const ohne = await cta({ handle: 'eiche-klick', type: 'Klickvinyl', tags: [] });
  assert.doesNotMatch(ohne, /Klebeausführung/);
  assert.match(ohne, /Kostenloses Muster anfragen/);
});

test('Marken-Einfassung: Zusatzzeile "Muster zeigt den Teppich" (w-381)', async () => {
  const html = await cta({ handle: 'x-paspel', type: 'Teppich nach Maß', tags: ['marken-einfassung'] });
  assert.match(html, /href="\/pages\/muster\?produkt=x-paspel"/);
  assert.match(html, /Das Muster zeigt den Teppich, nicht die Einfassung\./);
  assert.doesNotMatch(await cta({ handle: 'x', type: 'Teppich nach Maß', tags: [] }), /nicht die Einfassung/);
  assert.doesNotMatch(await cta({ handle: 'x', type: 'Teppich nach Maß', tags: ['marken-einfassung', 'ohne-muster'] }), OHNE_WEG);
});

test('Vinyl von der Rolle und Linoleum mit ohne-muster: kein Musterknopf', async () => {
  for (const type of ['Vinyl von der Rolle', 'Linoleumboden']) {
    const html = await cta({ handle: 'x', type, tags: ['ohne-muster'] });
    assert.doesNotMatch(html, OHNE_WEG, type);
    assert.match(html, /TP-KEIN-MUSTER/, type);
  }
});

test('Musterseite, Startseite und Kategorien versprechen bei Rollenvinyl und Linoleum kein Muster (01.12.2026)', () => {
  const s = read('sections/tp-sample-checkout.liquid');
  const def = JSON.parse(s.slice(s.indexOf('{% schema %}') + 12, s.indexOf('{% endschema %}'))).settings.find(x => x.id === 'kategorien').default;
  assert.match(def, /Teppichboden\|/);
  assert.match(def, /Klickvinyl\|/);
  assert.doesNotMatch(def, /Vinyl von der Rolle|Linoleum/);
  for (const datei of ['sections/tp-start-muster.liquid', 'templates/index.json']) {
    assert.match(read(datei), /Teppichboden oder Vinyl – /, datei);
    assert.doesNotMatch(read(datei), /Vinyl oder Linoleum – /, datei);
  }
  for (const datei of ['templates/collection.linoleumboden.json', 'templates/collection.vinylboden-rollenvinyl.json']) {
    assert.doesNotMatch(read(datei), /[Kk]ostenlose[sn]? Muster/, datei);
  }
});

test('Kontaktformular kennt das Thema musteranfrage', () => {
  const js = read('assets/tp-sample-request.js');
  assert.match(js, /musteranfrage: 'Musteranfrage'/);
  assert.match(js, /thema === 'musteranfrage'/);
});

test('Musterseite und Anfragetext nennen bei Laminat, Parkett, Kork kein "kostenlos" (w-161)', () => {
  const seite = read('sections/tp-sample-checkout.liquid');
  const gruppe = seite.slice(seite.indexOf('Parkett, Laminat und Kork</h2>'), seite.indexOf('</section>', seite.indexOf('Parkett, Laminat und Kork</h2>')));
  assert.match(gruppe, /„Muster anfragen“/);
  assert.doesNotMatch(gruppe, /[Kk]ostenlos/);
  const skript = read('assets/tp-sample-request.js');
  const zeile = skript.split('\n').find(z => z.includes("thema === 'musteranfrage') zeilen.push"));
  assert.ok(zeile, 'Vorbelegung fuer musteranfrage fehlt');
  assert.doesNotMatch(zeile, /kostenlos/);
});
