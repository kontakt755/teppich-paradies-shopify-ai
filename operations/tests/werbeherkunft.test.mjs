import assert from 'node:assert/strict';
import test from 'node:test';
import { googleHerkunft } from '../lib/werbeherkunft.mjs';

// Erfundene Kampagnen-IDs; die echten liefert Google Ads (docs/google/utm-regeln.md).
const EIGENE = ['111', '222'];
const SHOP = 'https://www.teppich-paradies.net';
const FEED = 'variant=1&utm_medium=product_sync&utm_source=google&utm_content=sag_organic&utm_campaign=sag_organic';
const art = (besuch) => googleHerkunft(besuch, EIGENE);

test('Shopping-Anzeige zählt als bezahlt, auch wenn die Adresse nur sag_organic trägt', () => {
  const adresse = `${SHOP}/products/x?${FEED}&utm_term=&gad_source=1&gad_campaignid=111&gclid=abc`;
  assert.equal(art({ adresse, utmCampaign: 'sag_organic' }), 'anzeige');
});

test('Such-Anzeige ohne utm_source zählt als bezahlt', () => {
  const adresse = `${SHOP}/collections/teppichboden?utm_term=auslegware&gad_source=1&gad_campaignid=222`;
  assert.equal(art({ adresse, utmCampaign: null }), 'anzeige');
});

test('Alte Adresse mit doppelten utm-Werten zählt als bezahlt', () => {
  const adresse = `${SHOP}/products/x?${FEED}&utm_source=google&utm_medium=cpc&utm_campaign=111&gad_source=1&gad_campaignid=111`;
  assert.equal(art({ adresse }), 'anzeige');
});

test('Anzeige aus einem fremden Konto wird getrennt gezählt', () => {
  const adresse = `${SHOP}/pages/verlegen?gad_source=1&gad_campaignid=999`;
  assert.equal(art({ adresse }), 'anzeige-fremdes-konto');
});

test('Kostenloser Eintrag: sag_organic in der vollen Adresse ohne gad_campaignid', () => {
  assert.equal(art({ adresse: `${SHOP}/products/x?${FEED}`, utmCampaign: 'sag_organic' }), 'gratis-eintrag');
});

test('Bestelldaten ohne Abfrageteil: sag_organic allein ist nicht entscheidbar', () => {
  // Die Admin-API liefert landingPage ohne den Teil ab dem Fragezeichen.
  assert.equal(art({ adresse: `${SHOP}/products/x`, utmCampaign: 'sag_organic' }), 'unklar');
  assert.equal(art({ utmCampaign: 'sag_organic' }), 'unklar');
});

test('Eigene Kampagnen-ID in utm_campaign reicht ohne volle Adresse', () => {
  assert.equal(art({ adresse: `${SHOP}/products/x`, utmCampaign: '111' }), 'anzeige');
});

test('Alles andere ist keine erkennbare Google-Werbung', () => {
  assert.equal(art({ adresse: `${SHOP}/?utm_source=newsletter&utm_campaign=aktion-2026-10` }), 'sonstige');
  assert.equal(art({ utmCampaign: '999' }), 'sonstige');
  assert.equal(art({ adresse: 'keine Adresse' }), 'sonstige');
  assert.equal(art({}), 'sonstige');
});

test('Ohne Liste der eigenen Kampagnen gibt es keine Aussage', () => {
  assert.throws(() => googleHerkunft({ utmCampaign: '111' }, []), /Kampagnen/);
});
