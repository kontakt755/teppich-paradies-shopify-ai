// Direkte Weiterleitung freigegebener Suchbegriffe (w-760): Liste im Snippet,
// Adresse und Ausnahmen im Skript, Einbau in die Trefferseite.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (code) => code.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid({ templates: { 'tp-suche-umleitung': ohneDoc(lies('snippets/tp-suche-umleitung.liquid')) } });

const kat = (h, n = 5) => ({ all_products_count: n, url: `/collections/${h}` });
const seite = (h) => ({ url: `/pages/${h}` });
const kategorien = ['jab-anstoetz-teppichboden', 'vorwerk-teppichboden', 'teppichboden-schlinge', 'teppichboden-buero-gewerbe', 'laeufer-nach-mass', 'sisal-kokos-teppiche-nach-mass', 'kunstrasen', 'teppichboden'];
const globals = {
  collections: Object.fromEntries(kategorien.map((h) => [h, kat(h)])),
  pages: { kontakt: seite('kontakt'), teppichreinigung: seite('teppichreinigung'), muster: seite('muster') },
};
const ziel = async (b, g = globals) => (await engine.parseAndRender("{% render 'tp-suche-umleitung', begriff: b %}", { b }, { globals: g })).trim();

const FALL = [
  [['jab', 'JAB', ' Jab '], '/collections/jab-anstoetz-teppichboden'],
  [['vorwerk'], '/collections/vorwerk-teppichboden'],
  [['schlinge', 'Schlingenware', 'schlingen ware'], '/collections/teppichboden-schlinge'],
  [['büro', 'Buero', 'BÜRO'], '/collections/teppichboden-buero-gewerbe'],
  [['läufer', 'Laeufer', 'flurläufer', 'Flur-Läufer', 'teppichläufer', 'Teppich Läufer'], '/collections/laeufer-nach-mass'],
  [['sisal'], '/collections/sisal-kokos-teppiche-nach-mass'],
  [['kunstrasen', 'Kunst rasen'], '/collections/kunstrasen'],
  [['teppichboden', 'Teppich Boden', 'TEPPICHBODEN'], '/collections/teppichboden'],
  [['kugelgarn', 'Kugelgarn'], '/pages/kontakt'],
  [['teppichreinigung'], '/pages/teppichreinigung'],
  [['muster', 'Muster'], '/pages/muster'],
  [['öffnungszeiten', 'Oeffnungszeiten', 'kontakt', 'adresse', 'Adresse'], '/pages/kontakt'],
];

test('jeder freigegebene Begriff fuehrt zum Ziel, Schreibweise egal', async () => {
  for (const [begriffe, erwartet] of FALL) for (const b of begriffe) assert.equal(await ziel(b), erwartet, b);
  assert.equal(await ziel('flur\u00a0läufer'), '/collections/laeufer-nach-mass');
});

test('Zusatzwoerter, Berber und fremde Begriffe bleiben in der normalen Suche', async () => {
  for (const b of ['schlinge grau', 'teppichboden grau', 'jab teppich', 'muster bestellen', 'berber', 'schlinge berber', 'läufer 80x200', 'kontakt aufnehmen', 'kugelgarn teppich', 'vinyl', 'jabo', '', '   ']) {
    assert.equal(await ziel(b), '', JSON.stringify(b));
  }
});

test('fehlendes oder leeres Ziel: keine Weiterleitung', async () => {
  const ohne = { collections: { ...globals.collections, kunstrasen: kat('kunstrasen', 0) }, pages: { kontakt: seite('kontakt') } };
  delete ohne.collections.sisal;
  assert.equal(await ziel('kunstrasen', ohne), '');
  assert.equal(await ziel('muster', ohne), '');
  assert.equal(await ziel('kontakt', ohne), '/pages/kontakt');
  assert.equal(await ziel('vorwerk', { collections: {}, pages: {} }), '');
});

function skript(ziel, suche) {
  const aufrufe = [];
  const win = {
    location: { search: suche, replace: (u) => aufrufe.push(u) },
    setTimeout: (f) => f(),
    addEventListener: (_, f) => f(),
  };
  win.window = win;
  const doc = { readyState: 'complete', currentScript: { dataset: { ziel } } };
  vm.runInNewContext(lies('assets/tp-suche-umleitung.js').replace(/typeof window !== 'undefined' \? window : globalThis/, 'window'), { window: win, document: doc, URLSearchParams });
  return { win, aufrufe };
}

test('Adresse: Suchparameter fallen weg, Werbe- und Messparameter bleiben', () => {
  const { win, aufrufe } = skript('/collections/kunstrasen', '?q=kunstrasen&type=product%2Ccollection&utm_source=google&gclid=abc');
  assert.deepEqual(aufrufe, ['/collections/kunstrasen?utm_source=google&gclid=abc']);
  assert.equal(win.tpSucheUmleitung.umleitungsUrl('/pages/kontakt', '?q=kontakt'), '/pages/kontakt');
});

test('volle Liste bleibt erreichbar: tp_voll, Filter, Sortierung, Seitenwechsel, kein Fremdziel', () => {
  for (const s of ['?q=jab&tp_voll=1', '?q=jab&filter.p.vendor=x', '?q=jab&sort_by=price-ascending', '?q=jab&page=2']) {
    assert.deepEqual(skript('/collections/jab', s).aufrufe, [], s);
  }
  for (const z of ['', '//boese.example', 'https://boese.example', 'javascript:1']) assert.deepEqual(skript(z, '?q=jab').aufrufe, [], z);
});

test('Einbau: Trefferseite laedt das Skript nur bei Treffer, Alle-Ergebnisse-Link traegt tp_voll', () => {
  const s = lies('sections/search-results.liquid');
  assert.match(s, /render 'tp-suche-umleitung', begriff: search\.terms/);
  assert.match(s, /<script src="\{\{ 'tp-suche-umleitung\.js' \| asset_url \}\}" data-ziel="\{\{ tp_sr_umleitung \| escape \}\}" defer>/);
  assert.match(lies('snippets/tp-suche-ergebnisse.liquid'), /tp_voll=1/);
});
