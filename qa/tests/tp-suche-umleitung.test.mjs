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

// Steuerbare Umgebung: Zeit und Ereignisse laufen von Hand, damit der Ablauf
// (nach DOMContentLoaded, Abbruch bei Kundenhandlung, Adresse erst beim Ausloesen) pruefbar ist.
function umgebung(ziel, suche, readyState = 'interactive', vorher = () => {}) {
  const aufrufe = [];
  const lauscher = [];
  const timer = [];
  let jetzt = 0;
  const win = {
    location: { search: suche, pathname: '/search', replace: (u) => aufrufe.push(u) },
    setTimeout: (f, ms) => { timer.push({ f, an: jetzt + ms, aktiv: true }); return timer.length - 1; },
    clearTimeout: (id) => { if (timer[id]) timer[id].aktiv = false; },
    addEventListener: (name, f) => lauscher.push({ name, f }),
    removeEventListener: (name, f) => { const i = lauscher.findIndex((l) => l.name === name && l.f === f); if (i >= 0) lauscher.splice(i, 1); },
  };
  win.window = win;
  vorher(win, lauscher);
  const doc = { readyState, currentScript: { dataset: { ziel } }, addEventListener: win.addEventListener, removeEventListener: win.removeEventListener };
  vm.runInNewContext(lies('assets/tp-suche-umleitung.js').replace(/typeof window !== 'undefined' \? window : globalThis/, 'window'), { window: win, document: doc, URLSearchParams });
  return {
    win,
    aufrufe,
    ereignis: (name) => lauscher.filter((l) => l.name === name).forEach((l) => l.f({ type: name })),
    hoert: (name) => lauscher.some((l) => l.name === name),
    // Zeit um ms vorspulen und alle faelligen, noch aktiven Zeitgeber ausloesen
    weiter: (ms) => { jetzt += ms; timer.filter((t) => t.aktiv && t.an <= jetzt).forEach((t) => { t.aktiv = false; t.f(); }); },
  };
}

function skript(ziel, suche) {
  const u = umgebung(ziel, suche, 'complete');
  u.weiter(5000);
  return { win: u.win, aufrufe: u.aufrufe };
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

test('Zeitpunkt: kurz nach DOMContentLoaded mit fester Obergrenze, nicht erst nach load', () => {
  const u = umgebung('/collections/jab', '?q=jab', 'loading');
  assert.ok(u.hoert('DOMContentLoaded'));
  u.weiter(5000);
  assert.deepEqual(u.aufrufe, [], 'vor DOMContentLoaded nie');
  u.ereignis('DOMContentLoaded');
  u.weiter(100);
  assert.deepEqual(u.aufrufe, []);
  u.weiter(900);
  assert.deepEqual(u.aufrufe, ['/collections/jab'], 'spaetestens 1 s nach DOMContentLoaded, ohne load abzuwarten');
  u.ereignis('load');
  u.weiter(5000);
  assert.equal(u.aufrufe.length, 1, 'nur einmal');
});

test('Zeitpunkt: kommt load frueher, folgt der Wechsel gleich danach', () => {
  const u = umgebung('/collections/jab', '?q=jab');
  u.ereignis('DOMContentLoaded');
  u.weiter(50);
  u.ereignis('load');
  u.weiter(150);
  assert.deepEqual(u.aufrufe, ['/collections/jab']);
});

test('Abbruch bei jeder Kundenhandlung vor dem Wechsel', () => {
  for (const name of ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll']) {
    const u = umgebung('/collections/jab', '?q=jab');
    u.ereignis('DOMContentLoaded');
    u.weiter(200);
    u.ereignis(name);
    u.ereignis('load');
    u.weiter(5000);
    assert.deepEqual(u.aufrufe, [], name);
  }
});

test('Handlung vor dem Start des defer-Skripts zaehlt: das Inline-Skript der Trefferseite merkt sie sich', () => {
  const s = lies('sections/search-results.liquid');
  const inline = s.match(/<script>\s*(\[[\s\S]*?)<\/script>/)[1];
  assert.ok(s.indexOf(inline) < s.indexOf("'tp-suche-umleitung.js' | asset_url"), 'steht vor dem defer-Skript');
  assert.ok(s.indexOf(inline) < s.indexOf('<results-list'), 'und vor der ersten Karte');
  const namen = lies('assets/tp-suche-umleitung.js').match(/HANDLUNGEN = \[([^\]]*)\]/)[1].match(/'(\w+)'/g).map((n) => n.slice(1, -1));
  const laeuft = (win) => vm.runInNewContext(inline, { window: win });
  for (const name of namen) {
    const u = umgebung('/collections/jab', '?q=jab', 'loading', (win, lauscher) => {
      laeuft(win);
      lauscher.filter((l) => l.name === name).forEach((l) => l.f({ type: name }));
    });
    u.ereignis('DOMContentLoaded');
    u.ereignis('load');
    u.weiter(5000);
    assert.deepEqual(u.aufrufe, [], name);
  }
  const ruhig = umgebung('/collections/jab', '?q=jab', 'loading', laeuft);
  ruhig.ereignis('DOMContentLoaded');
  ruhig.weiter(5000);
  assert.deepEqual(ruhig.aufrufe, ['/collections/jab'], 'ohne Handlung wird gewechselt');
});

test('Adresse wird erst beim Ausloesen neu geprueft: Filter per pushState vor dem Wechsel', () => {
  for (const spaeter of ['?q=jab&filter.p.vendor=x', '?q=jab&sort_by=price-ascending', '?q=jab&page=2', '?q=jab&tp_voll=1']) {
    const u = umgebung('/collections/jab', '?q=jab');
    u.ereignis('DOMContentLoaded');
    u.weiter(200);
    u.win.location.search = spaeter;
    u.weiter(5000);
    assert.deepEqual(u.aufrufe, [], spaeter);
  }
  const u = umgebung('/collections/jab', '?q=jab');
  u.ereignis('DOMContentLoaded');
  u.win.location.search = '?q=jab&utm_source=g';
  u.weiter(5000);
  assert.deepEqual(u.aufrufe, ['/collections/jab?utm_source=g'], 'neue Adresse zaehlt, nicht die vom Start');
  const v = umgebung('/collections/jab', '?q=jab');
  v.ereignis('DOMContentLoaded');
  v.win.location.pathname = '/collections/x';
  v.weiter(5000);
  assert.deepEqual(v.aufrufe, [], 'anderer Pfad: nichts tun');
});
