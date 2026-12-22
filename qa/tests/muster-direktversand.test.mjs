// Muster, die der Hersteller direkt an den Kunden schickt und die sich nicht an
// der Marke erkennen lassen (Hausmarke): Produkt-Tag muster-direktversand.
// Warenkorb und Musterseite nennen dann den Hersteller, ohne Tageszahl
// (Inhaber 01.12.2026, w-513).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const TAG = 'muster-direktversand';

function ladeCore() {
  const window = {};
  vm.runInNewContext(read('assets/tp-sample-checkout-core.js'), { window });
  return window.TPSampleCheckoutCore;
}

async function zeile({ quelle = {}, muster = {}, eigenschaften = { _Muster_ID: 'a--b', _Quellprodukt: 'probe' }, sku = 'M-TEST-1', lager = [] } = {}) {
  const engine = new Liquid({ templates: { 'tp-muster-position': read('snippets/tp-muster-position.liquid') } });
  for (const tag of ['doc', 'stylesheet']) engine.registerTag(tag, {
    parse(token, tokens) { while (tokens.length && tokens.shift().name !== `end${tag}`) {} },
    render() { return ''; },
  });
  const globals = {
    all_products: { probe: { tags: [], ...quelle } },
    shop: { metafields: { custom: { muster_sofort: { value: lager.length ? { stand: new Date().toISOString(), skus: lager } : null } } } },
  };
  const line_item = { sku, properties: eigenschaften, product: { handle: 'muster-probe', vendor: 'TeppichParadies', tags: [], type: 'Musterservice', ...muster } };
  const html = await engine.parseAndRender(read('snippets/tp-muster-lieferzeit.liquid'), { line_item }, { globals });
  return html.replace(/<[^>]+>/g, '').replace(/⁠|&#8288;/g, '').replace(/\s+/g, ' ').trim();
}

test('Warenkorb: Tag am Quellprodukt nennt den Hersteller ohne Tageszahl', async () => {
  assert.equal(await zeile({ quelle: { tags: [TAG] } }), 'Kommt vom Hersteller.');
});

test('Warenkorb: Sammelmuster findet das Quellprodukt, Muster ohne Property ueber den Handle', async () => {
  assert.equal(await zeile({ quelle: { tags: [TAG] }, muster: { handle: 'kostenloses-muster' } }), 'Kommt vom Hersteller.');
  assert.equal(await zeile({ quelle: { tags: [TAG] }, eigenschaften: {} }), 'Kommt vom Hersteller.');
});

test('Warenkorb: ohne Tag, als Sonderposten oder auf Lager bleibt es beim bisherigen Weg', async () => {
  // Wortlaut seit Shop Next Level, Paket 8 ohne "beim Lieferanten"
  assert.match(await zeile(), /^Wir besorgen Ihr Muster – Versand meist nach 3–8 Werktagen\.$/);
  assert.match(await zeile({ quelle: { tags: [TAG, 'sonderposten'] } }), /^Wir besorgen Ihr Muster/);
  assert.doesNotMatch(await zeile(), /Lieferant/);
  assert.match(await zeile({ quelle: { tags: [TAG] }, lager: ['TEST-1'] }), /Muster auf Lager/);
});

test('Warenkorb: Marken mit Direktversand behalten ihre Zeitangabe', async () => {
  assert.match(await zeile({ muster: { vendor: 'Vorwerk' } }), /Kommt vom Hersteller – Versand meist nach 4–10 Werktagen/);
});

test('Warenkorb: Sammelmuster nimmt Marke und Sonderposten vom Quellprodukt wie der Konfigurator', async () => {
  const sammel = { handle: 'kostenloses-muster', vendor: 'TeppichParadies' };
  for (const vendor of ['Vorwerk', 'JAB Anstoetz']) {
    assert.match(await zeile({ quelle: { vendor }, muster: sammel, sku: 'TP-MUSTER-000' }), /^Kommt vom Hersteller – Versand meist nach 4–10 Werktagen\.$/);
  }
  assert.match(await zeile({ quelle: { vendor: 'Vorwerk', tags: ['sonderposten'] }, muster: sammel, sku: 'TP-MUSTER-000' }), /^Wir besorgen Ihr Muster/);
  // Lagerzusage aus dem Konfigurator geht weiter vor
  assert.match(await zeile({ quelle: { vendor: 'Vorwerk' }, muster: sammel, sku: 'TP-MUSTER-000', lager: ['ANDERE-1'], eigenschaften: { _Muster_ID: 'a--b', _Quellprodukt: 'probe', _Muster_Lager: '1' } }), /^Muster auf Lager/);
});

test('Musterseite: Tag zaehlt als Herstellermuster, Karte ohne Tageszahl', () => {
  const core = ladeCore();
  assert.equal(core.isHerstellerMuster({ vendor: 'TeppichParadies', tags: [TAG] }), true);
  assert.equal(core.isHerstellerMuster({ vendor: 'TeppichParadies', tags: [TAG, 'Sonderposten'] }), false);
  assert.equal(core.musterLieferzeit({ vendor: 'TeppichParadies', tags: [TAG] }), 'Kommt vom Hersteller');
  assert.equal(core.musterLieferzeit({ vendor: 'Vorwerk', tags: [] }), 'vom Hersteller, Versand meist nach 4–⁠10 Werktagen');
  assert.equal(core.musterLieferzeit({ vendor: 'TeppichParadies', tags: [] }), 'Versand meist nach 3–⁠8 Werktagen');
  assert.match(read('assets/tp-sample-checkout.js'), /core\.musterLieferzeit\(product\)/);
});

test('Kasten "So geht es weiter" nennt beide Absender', () => {
  const ablauf = read('snippets/tp-muster-ablauf.liquid');
  assert.match(ablauf, /<li>Ihre Muster kommen von uns oder direkt vom Hersteller\.<\/li>/);
  assert.doesNotMatch(ablauf, /Wir packen Ihre Muster/);
  // w-527: Direktversand vom Hersteller schickt keine sichere Versandmail
  assert.match(ablauf, /<li>Für Muster, die wir selbst verschicken, bekommen Sie eine Versandmail\.<\/li>/);
  assert.doesNotMatch(ablauf, /Sobald die Muster unterwegs sind/);
});

test('Kasten "So geht es weiter": im Warenkorb steht zuerst der offene Schritt (Issue 2996)', () => {
  const ablauf = read('snippets/tp-muster-ablauf.liquid');
  assert.match(ablauf, /if kontext == 'warenkorb'[\s\S]*Noch nicht bestellt:[\s\S]*endif[\s\S]*Ihre Muster kommen von uns/);
  assert.match(ablauf, /if cart\.total_price == 0 %} – ohne Zahlung/);
  const korb = read('snippets/tp-cart-versandhinweis.liquid');
  assert.equal(korb.match(/render 'tp-muster-ablauf', kontext: 'warenkorb'/g).length, 2);
  // Auf der Musterseite liegt noch nichts im Warenkorb: dort ohne diesen Schritt
  assert.match(read('sections/tp-sample-checkout.liquid'), /render 'tp-muster-ablauf' -%}/);
});
