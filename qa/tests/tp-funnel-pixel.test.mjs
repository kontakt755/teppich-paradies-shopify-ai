// Custom Pixel "TP Funnel und Musterbestellung" (domains/marketing/tp-funnel-pixel.js):
// Ads-Conversion "Kauf Ware" nur, wenn mindestens ein Artikel kein Muster ist
// (Inhaber 26.11.2026). Muster mit 4,99 EUR Versand (ab 01.12.) zaehlen nicht.
// Kein eigenes GA4-purchase (kommt von der Google-&-YouTube-App).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const quelle = readFileSync(new URL('../../domains/marketing/tp-funnel-pixel.js', import.meta.url), 'utf8');

function lauf(checkout, label = 'TESTLABEL', musterLabel = 'MUSTERLABEL') {
  const code = quelle
    .replace(/const ADS_KAUF_WARE_LABEL = '[^']*'/, `const ADS_KAUF_WARE_LABEL = '${label}'`)
    .replace(/const ADS_MUSTER_LABEL = '[^']*'/, `const ADS_MUSTER_LABEL = '${musterLabel}'`);
  const handler = {};
  const el = { parentNode: { insertBefore() {} } };
  const ctx = {
    document: { createElement: () => ({}), head: { appendChild() {} }, getElementsByTagName: () => [el] },
    init: { customerPrivacy: { marketingAllowed: true, analyticsProcessingAllowed: true }, context: { document: { location: { href: 'https://x/' } } } },
    analytics: { subscribe: (name, fn) => { handler[name] = fn; } },
  };
  ctx.window = ctx;
  vm.runInNewContext(code, ctx);
  handler.checkout_completed({ data: { checkout }, context: { document: { location: { href: 'https://x/thank-you' } } } });
  return Array.from(ctx.dataLayer, (a) => Array.from(a));
}

const zeile = (typ, sku) => ({ title: 't', quantity: 1, variant: { sku, product: { type: typ } } });
const bestellung = (items, betrag) => ({ lineItems: items, totalPrice: { amount: betrag }, currencyCode: 'EUR', order: { id: '7001' } });
const conversions = (dl, label) => dl.filter((a) => a[0] === 'event' && a[1] === 'conversion' && a[2].send_to === `AW-10991759596/${label}`);
const kaeufe = (dl) => conversions(dl, 'TESTLABEL');
const musterConv = (dl) => conversions(dl, 'MUSTERLABEL');

test('Warenkauf: eine Conversion mit Bruttobetrag und transaction_id', () => {
  const k = kaeufe(lauf(bestellung([zeile('Teppichboden', 'TEPDERB4_039')], 1980.8)));
  assert.equal(k.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(k[0][2])), { send_to: 'AW-10991759596/TESTLABEL', value: 1980.8, currency: 'EUR', transaction_id: '7001' });
});

test('Ware ohne SKU (Teppich nach Mass) zaehlt', () => {
  assert.equal(kaeufe(lauf(bestellung([zeile('Teppich nach Maß', null), zeile('Service', null)], 772))).length, 1);
});

test('Musterbestellung mit 4,99 EUR Versand: keine Conversion', () => {
  assert.equal(kaeufe(lauf(bestellung([zeile('Musterservice', 'M-JAB-3769-264'), zeile('Musterservice', 'M-TEPLARA04_173')], 4.99))).length, 0);
});

test('Gratismuster und Sammelmuster: keine Conversion', () => {
  assert.equal(kaeufe(lauf(bestellung([zeile('Musterservice', 'TP-MUSTER-000')], 0))).length, 0);
});

test('Mischkorb Muster + Ware: Conversion mit Gesamtbetrag', () => {
  const k = kaeufe(lauf(bestellung([zeile('Musterservice', 'M-X'), zeile('Bauchemie', 'ZUBSARHAVS_43')], 28.88)));
  assert.equal(k.length, 1);
  assert.equal(k[0][2].value, 28.88);
});

test('ohne Label nichts an Ads, nie ein eigenes GA4-purchase', () => {
  const dl = lauf(bestellung([zeile('Teppichboden', 'A')], 100), '', '');
  assert.equal(kaeufe(dl).length, 0);
  assert.ok(!dl.some((a) => a[0] === 'config' && a[1] === 'AW-10991759596'));
  assert.ok(!lauf(bestellung([zeile('Teppichboden', 'A')], 100)).some((a) => a[1] === 'purchase'));
});

// w-602 (10.12.2026): eigene sekundaere Aktion Musterbestellung.
test('reine Musterbestellung: eine Conversion Musterbestellung mit 1 EUR, auch mit Versandkosten', () => {
  for (const betrag of [0, 4.99]) {
    const m = musterConv(lauf(bestellung([zeile('Musterservice', 'M-X'), zeile('Musterservice', 'M-Y')], betrag)));
    assert.equal(m.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(m[0][2])), { send_to: 'AW-10991759596/MUSTERLABEL', value: 1, currency: 'EUR', transaction_id: '7001' });
  }
});

test('Warenkauf, Mischkorb und 0-EUR-Ware: keine Conversion Musterbestellung', () => {
  for (const [items, betrag] of [
    [[zeile('Teppichboden', 'A')], 100],
    [[zeile('Musterservice', 'M-X'), zeile('Bauchemie', 'B')], 28.88],
    [[zeile('Teppichboden', 'A')], 0],
  ]) assert.equal(musterConv(lauf(bestellung(items, betrag))).length, 0);
});

test('hinterlegtes Muster-Label entspricht der Ads-Aktion', () => {
  assert.match(quelle, /const ADS_MUSTER_LABEL = 'dESMCJnqysgdEOzho_ko'/);
});

// w-609 (09.12.2026): Formular geoeffnet und Preisklassen-Klick gehen an GA4.
test('Pixel abonniert tp_lead_form_open und tp_preisklasse_klick', () => {
  for (const name of ['tp_lead_form_open', 'tp_preisklasse_klick']) {
    assert.match(quelle, new RegExp(`'${name}'`));
  }
  const theme = readFileSync(new URL('../../snippets/tp-lead-events.liquid', import.meta.url), 'utf8')
    + readFileSync(new URL('../../snippets/tp-funnel-events.liquid', import.meta.url), 'utf8');
  assert.match(theme, /publish\('tp_lead_form_open'/);
  assert.match(theme, /publish\('tp_preisklasse_klick'/);
});
