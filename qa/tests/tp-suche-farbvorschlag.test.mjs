// Suchvorschlaege mit fremder Farbe (w-493, live nachgestellt 2026-11-30):
// Shopifys tippfehlertolerante Vorschlaege boten zu "teppich blau",
// "teppich braun" und "teppich gruen" jeweils "teppich grau" an, am 25.11. zu
// "teppichboden grau" auch "teppichboden braun". Nennt der Suchbegriff eine
// Farbe, entfallen Vorschlaege, die nur eine andere Farbe nennen.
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
    'tp-suchfarbe-variante': '',
    'tp-suche-produktzeile': '',
  },
});

test('Matte mit Mass: Sauberlauf steht vor den Teppichgroessen, sonst das Mass zuerst (29.12.)', async () => {
  const k = (title) => ({ title, url: `/collections/${title}`, all_products_count: 1, products: [{ handle: 'x', available: true }] });
  const collections = { 'zubehoer-sauberlauf': k('Sauberlauf'), 'wollteppich-nach-mass': k('Wolle'), 'teppiche-standardgroessen': k('Groessen'), 'teppich-nach-mass': k('Mass') };
  const chips = async (terms) => {
    const html = await engine.parseAndRender(ohneStylesheet(ohneDoc(lies('snippets/tp-suche-ergebnisse.liquid'))), {
      predictive_search: { terms, resources: { products: [], collections: [], pages: [], articles: [], queries: [] } },
      pages: {}, shop: {}, routes: { search_url: '/search' },
    }, { globals: { collections } });
    return [...html.matchAll(/data-tp-typ="(thema|masse)"/g)].map((m) => m[1]);
  };
  assert.deepEqual(await chips('fußmatte 60x90'), ['thema', 'masse', 'masse']);
  assert.deepEqual(await chips('fußmatte'), ['thema']);
  assert.deepEqual(await chips('teppich 160x230'), ['masse', 'masse']);
  assert.deepEqual(await chips('wollteppich 160x230'), ['masse', 'masse', 'thema']);
});

// Angezeigte Vorschlaege zu einem Suchbegriff.
async function vorschlaege(begriff, texte) {
  const queries = texte.map((text) => ({ text, styled_text: text, url: '/search?q=x' }));
  const html = await engine.parseAndRender(ohneStylesheet(ohneDoc(lies('snippets/tp-suche-ergebnisse.liquid'))), {
    predictive_search: { terms: begriff, resources: { products: [], collections: [], pages: [], articles: [], queries } },
    pages: {},
    shop: {},
    collections: {},
    routes: { search_url: '/search' },
  });
  return [...html.matchAll(/data-tp-typ="vorschlag"[^>]*><span>(.*?)<\/span>/g)].map((m) => m[1]);
}

test('Vorschlag mit anderer Farbe als gesucht entfaellt', async () => {
  const faelle = [
    ['teppich blau', 'teppich grau'],
    ['teppich braun', 'teppich grau'],
    ['teppich grün', 'teppich grau'],
    ['teppich rot', 'teppich oliv'],
    ['teppichboden grau', 'teppichboden braun'],
    ['grauer teppichboden', 'teppichboden braun'],
    ['Teppichboden Weiss', 'teppichboden beige'],
    ['teppichboden weiß', 'teppichboden beige'],
    ['Teppich GRÜN', 'teppich grau'],
  ];
  for (const [begriff, falsch] of faelle) {
    assert.deepEqual(await vorschlaege(begriff, [falsch]), [], `${begriff} -> ${falsch}`);
  }
});

test('Gleiche Farbe bleibt, auch gebeugt oder zusammengesetzt', async () => {
  const faelle = [
    ['teppich grau', 'teppich grau'],
    ['grauer teppich', 'teppich grau'],
    ['hellgrau', 'teppich grau'],
    ['teppich anthrazit', 'teppich grau'],
    ['teppichboden grau', 'beige grau uni'],
    ['blau', 'bellagio blau nach maß'],
    ['teppich weiss', 'teppich weiß'],
    ['teppich blau grau', 'teppich grau'],
    // Zusammengesetzt, gesuchte Farbe vorn (Fund im Arbeitstheme).
    ['grau', 'malmö eiche graubraun'],
    ['teppich blau', 'blaugrau teppich'],
  ];
  for (const [begriff, richtig] of faelle) {
    assert.deepEqual(await vorschlaege(begriff, [richtig]), [richtig], `${begriff} -> ${richtig}`);
  }
});

test('Ohne Farbwort im Suchbegriff oder Vorschlag aendert sich nichts', async () => {
  assert.deepEqual(await vorschlaege('teppichboden', ['teppichboden beige']), ['teppichboden beige']);
  // Angefangenes Wort ist noch keine Farbe.
  assert.deepEqual(await vorschlaege('teppichboden gra', ['teppichboden beige']), ['teppichboden beige']);
  assert.deepEqual(await vorschlaege('teppichboden grau', ['teppichboden passion']), ['teppichboden passion']);
});

test('Entfallene Vorschlaege zaehlen nicht zur Obergrenze von fuenf', async () => {
  const gezeigt = await vorschlaege('teppich grau', [
    'teppich braun', 'teppich blau', 'teppich a', 'teppich b', 'teppich c', 'teppich d', 'teppich e', 'teppich f',
  ]);
  assert.deepEqual(gezeigt, ['teppich a', 'teppich b', 'teppich c', 'teppich d', 'teppich e']);
});
