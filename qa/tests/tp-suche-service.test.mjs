// Suche nach Service-Woertern (Rundgang 2026-10-26, Kundin am Handy):
// "Oeffnungszeiten" zeigte Sauberlaufmatten, "Verlegung" Verlegekeile, nie die
// Kontakt- oder Verlegeseite. snippets/tp-suche-service-ziele.liquid liefert feste
// Seitentreffer, Schnellsuche und Ergebnisseite zeigen sie oben.
// Dazu: Bei unsicherer Suche keine "1000 Suchtreffer" in der Filterleiste.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (code) => code.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const ohneStylesheet = (code) => code.replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '');

const engine = new Liquid({
  templates: {
    'tp-suche-service-ziele': ohneDoc(lies('snippets/tp-suche-service-ziele.liquid')),
    'tp-suche-thema': ohneDoc(lies('snippets/tp-suche-thema.liquid')),
    'tp-suche-thema-links': ohneDoc(lies('snippets/tp-suche-thema-links.liquid')),
    'tp-suche-masse': ohneDoc(lies('snippets/tp-suche-masse.liquid')),
    'tp-suche-produktzeile': '',
    price: '',
    'tp-suchfarbe-variante': '',
  },
});

const ziele = async (begriff) =>
  (await engine.parseAndRender("{% render 'tp-suche-service-ziele', begriff: b %}", { b: begriff })).trim();

test('Service-Woerter fuehren zu Kontakt und Verlegeservice', async () => {
  for (const b of ['öffnungszeiten', 'Öffnungszeiten', 'oeffnungszeiten', 'wann geöffnet', 'adresse', 'Anfahrt', 'anschrift', 'standort', 'Standorte', 'filiale', 'filialen']) {
    assert.equal(await ziele(b), 'kontakt,', b);
  }
  for (const b of ['versandkosten', 'Versandkosten Teppich', 'lieferkosten']) {
    assert.equal(await ziele(b), 'versand-lieferung,', b);
  }
  for (const b of ['verlegung', 'Verlegung Teppichboden', 'teppich verlegen lassen', 'Aufmaß', 'aufmass']) {
    assert.equal(await ziele(b), 'liefer-verlegeservice,', b);
  }
});

// Kundentest 29.12.2026: "treppe verlegen" zeigte nur Produkte.
test('Treppe belegen oder verlegen fuehrt zuerst zur Treppenseite', async () => {
  for (const b of ['treppe verlegen', 'Treppe belegen', 'treppen belegen lassen', 'treppenstufen verlegen']) {
    assert.equal(await ziele(b), 'treppenverlegung,', b);
  }
  for (const b of ['Treppenverlegung', 'treppe verlegen lassen']) {
    assert.equal(await ziele(b), 'treppenverlegung,liefer-verlegeservice,', b);
  }
  for (const b of ['treppenkante', 'treppenbelag', 'treppe', 'teppich verlegen']) assert.equal(await ziele(b), '', b);
});

// Suchzahlen 31.12.2026: "teppichreinigung" zeigte zuerst "Keine genauen Treffer".
test('Teppichreinigung fuehrt zur Reinigungsseite, Reinigungsmittel bleiben Produktsuche', async () => {
  for (const b of ['teppichreinigung', 'Teppichreinigung Oranienburg', 'teppich reinigen lassen', 'Teppich waschen lassen']) {
    assert.equal(await ziele(b), 'teppichreinigung,', b);
  }
  for (const b of ['teppichreiniger', 'teppichreinigungsmittel', 'reinigungsmittel', 'waschbarer teppich']) assert.equal(await ziele(b), '', b);
});

// Runde 2, #82: Wer zurueckgeben oder reklamieren will, bekam nur Produkte.
test('Widerruf und Ruecksendung fuehren zu Widerruf, Belehrung und Kontakt', async () => {
  const woerter = ['Rücksendung', 'retoure', 'Umtausch', 'zurückgeben', 'Rückgabe',
    'widerrufsbelehrung', 'Widerruf', 'rueckgabe', 'zurueckgeben'];
  for (const b of woerter) {
    assert.equal(await ziele(b), 'vertrag-widerrufen,refund-policy,kontakt,', b);
  }
  // Kontakt nur einmal, auch wenn beide Gruppen passen.
  assert.equal(await ziele('adresse für rücksendung'), 'kontakt,vertrag-widerrufen,refund-policy,');
});

test('Mangel und Schaden fuehren zuerst zur Reklamationsseite (Pruefung 22.12.2026)', async () => {
  for (const b of ['reklamation', 'mangel', 'ware beschädigt', 'beschaedigt', 'Transportschaden']) {
    assert.equal(await ziele(b), 'reklamation,kontakt,', b);
  }
});

test('Produktsuchen bleiben ohne feste Seitentreffer', async () => {
  for (const b of ['teppichboden grau', 'klickvinyl', 'verlegekeile', 'sockelleiste weiß', 'kettelband', 'rückenkissen', 'teppich rund', '']) {
    assert.equal(await ziele(b), '', b);
  }
});

const seiten = {
  'versand-lieferung': { handle: 'versand-lieferung', url: '/pages/versand-lieferung', title: 'Versand & Lieferung' },
  kontakt: { handle: 'kontakt', url: '/pages/kontakt', title: 'Kontakt' },
  'liefer-verlegeservice': { handle: 'liefer-verlegeservice', url: '/pages/liefer-verlegeservice', title: 'Liefer- & Verlegeservice' },
  'vertrag-widerrufen': { handle: 'vertrag-widerrufen', url: '/pages/vertrag-widerrufen', title: 'Vertrag widerrufen' },
  reklamation: { handle: 'reklamation', url: '/pages/reklamation', title: 'Reklamation' },
};

const widerrufsrecht = { url: '/policies/refund-policy', title: 'Widerrufsrecht' };

async function schnellsuche(begriff, { pages = [], queries = [], shop = { refund_policy: widerrufsrecht } } = {}) {
  const code = ohneStylesheet(ohneDoc(lies('snippets/tp-suche-ergebnisse.liquid')));
  return engine.parseAndRender(code, {
    predictive_search: { terms: begriff, resources: { products: [], collections: [], pages, articles: [], queries } },
    pages: seiten,
    shop,
    collections: {},
    routes: { search_url: '/search' },
  });
}

test('Schnellsuche: Service-Seite steht oben, auch ohne Shopify-Treffer', async () => {
  const html = await schnellsuche('öffnungszeiten', { queries: [{ text: 'öffnungszeiten', styled_text: 'öffnungszeiten', url: '/search?q=x' }] });
  assert.doesNotMatch(html, /nichts Passendes gefunden/);
  const service = html.indexOf('href="/pages/kontakt"');
  const vorschlaege = html.indexOf('>Vorschläge<');
  assert.ok(service > -1, 'Kontaktseite verlinkt');
  assert.ok(vorschlaege > service, 'Service vor den Vorschlaegen');
  const leer = await schnellsuche('verlegung');
  assert.match(leer, /href="\/pages\/liefer-verlegeservice"/);
  assert.doesNotMatch(leer, /nichts Passendes gefunden/);
});

test('Schnellsuche: Versandkosten zeigt die Versandseite', async () => {
  assert.match(await schnellsuche('versandkosten'), /href="\/pages\/versand-lieferung"/);
});

test('Schnellsuche: dieselbe Seite steht nicht doppelt da', async () => {
  const html = await schnellsuche('adresse kontakt', { pages: [seiten.kontakt] });
  assert.equal(html.match(/href="\/pages\/kontakt"/g).length, 1);
  // Kein leerer zweiter Service-Block, wenn Shopify nur die feste Seite fand.
  assert.equal(html.match(/>Service</g).length, 1);
});

test('Schnellsuche: Reklamation zeigt die eigene Seite, dann Kontakt', async () => {
  const html = await schnellsuche('reklamation');
  const a = html.indexOf('href="/pages/reklamation"');
  assert.ok(a > -1 && a < html.indexOf('href="/pages/kontakt"'));
  assert.doesNotMatch(html, /vertrag-widerrufen/);
});

test('Schnellsuche: Widerruf zeigt Vertrag widerrufen, Widerrufsrecht und Kontakt', async () => {
  const html = await schnellsuche('widerruf');
  assert.doesNotMatch(html, /nichts Passendes gefunden/);
  const reihe = ['/pages/vertrag-widerrufen', '/policies/refund-policy', '/pages/kontakt'].map((u) => html.indexOf('href="' + u + '"'));
  assert.ok(reihe.every((i) => i > -1), 'alle drei verlinkt');
  assert.ok(reihe[0] < reihe[1] && reihe[1] < reihe[2], 'in dieser Reihenfolge');
  assert.match(html, />Widerrufsrecht</);
  // Ohne Richtlinie im Shop bleibt nur der Seitentreffer, kein leerer Link.
  const ohne = await schnellsuche('widerruf', { shop: {} });
  assert.doesNotMatch(ohne, /refund-policy|href=""/);
  assert.match(ohne, /href="\/pages\/vertrag-widerrufen"/);
});

test('Ergebnisseite: Widerrufsbelehrung kommt aus shop.refund_policy', () => {
  const sektion = lies('sections/search-results.liquid');
  assert.match(sektion, /if tp_sr_fh == 'refund-policy'\s+if shop\.refund_policy != blank/);
  assert.match(sektion, /assign tp_sr_fs = shop\.refund_policy/);
  assert.doesNotMatch(sektion, /pages\[tp_sr_fh\]\.url/);
});

test('Ergebnisseite: feste Seiten im Abschnitt Seiten & Service, Trefferzahl nur bei sicherer Suche', () => {
  const sektion = lies('sections/search-results.liquid');
  assert.match(sektion, /render 'tp-suche-service-ziele', begriff: search\.terms/);
  assert.match(sektion, /content_for 'block', type: 'filters'[^%]*tp_unsicher: tp_sr_unsicher/);
  const filter = lies('blocks/filters.liquid');
  assert.equal((filter.match(/request\.page_type == 'search' and tp_unsicher/g) ?? []).length, 2);
});

test('Filterleiste: "Passende Vorschlaege" statt Trefferzahl bei unsicherer Suche', async () => {
  const filter = lies('blocks/filters.liquid');
  const stelle = filter.match(/{% if request\.page_type == 'search' and tp_unsicher %}[\s\S]*?{% endif %}/)[0];
  const r = (tp_unsicher) =>
    engine.parseAndRender(stelle, { request: { page_type: 'search' }, tp_unsicher, results: { results_count: 1000 }, products_count: 24 });
  assert.match(await r(true), /Passende Vorschläge/);
  assert.doesNotMatch(await r(true), /1000/);
  assert.match(await r(false), /1000 Suchtreffer/);
});
