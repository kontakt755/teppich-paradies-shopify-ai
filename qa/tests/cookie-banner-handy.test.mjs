import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Cookie-Banner am Handy (Issue 2996): fest unten im Bild, bis entschieden ist,
// ohne die Rueckfaelle (Zur Kasse verdeckt, Kopfzeile verdeckt, Layoutsprung)
// und mit gleichwertigen Knoepfen Akzeptieren/Ablehnen. Geprueft wird der
// CSS-Block zwischen den Markern in snippets/tp-mobil.liquid.
const root = path.resolve(import.meta.dirname, '../..');
const quelle = fs.readFileSync(path.join(root, 'snippets/tp-mobil.liquid'), 'utf8');
const block = quelle.slice(quelle.indexOf('/* cookie-hinweis-anfang */'), quelle.indexOf('/* cookie-hinweis-ende */'));
const ohneKommentar = block.replace(/\/\*[\s\S]*?\*\//g, '');
const handyStart = ohneKommentar.indexOf('@media screen and (max-width: 749px)');
const desktop = ohneKommentar.slice(0, handyStart);
const handy = ohneKommentar.slice(handyStart);
const regel = (css, selektor) => {
  const i = css.indexOf(selektor + ' {');
  assert.ok(i >= 0, `Regel fehlt: ${selektor}`);
  return css.slice(i, css.indexOf('}', i));
};

test('Block ist vorhanden, Handy-Regeln stehen im Media-Query bis 749 px', () => {
  assert.ok(handyStart > 0, 'Media-Query bis 749 px fehlt');
});

test('Alle Breiten: schmale Leiste fest unten, nie oben ueber Logo, Suche und Menue (Benutzer 22.12.2026)', () => {
  const r = regel(desktop, '#shopify-pc__banner.shopify-pc__banner__dialog');
  assert.match(r, /position:\s*fixed\s*!important/);
  assert.match(r, /inset:\s*auto 0 0 0\s*!important/);
  assert.ok(!/position:\s*absolute/.test(r), 'absolut scrollt weg (PR 3266)');
  assert.ok(!/(?:^|[\s;{])top:\s*0/.test(ohneKommentar), 'oben verdeckt der Hinweis den Seitenkopf');
});

test('Desktop: Kaufleiste (77 px) bleibt frei, Seitenfuss bekommt Platz', () => {
  const r = regel(desktop, "body:has(.sticky-add-to-cart__bar[data-stuck='true']) #shopify-pc__banner.shopify-pc__banner__dialog");
  assert.ok(Number(/bottom:\s*(\d+)px/.exec(r)?.[1]) >= 77);
  assert.match(regel(desktop, "body:has(> #shopify-pc__banner[style*='block']) > footer"), /padding-block-end:\s*1[2-9]\dpx/);
});

test('Handy: Warenkorbseite und Kaufleiste bleiben frei (Banner steht darueber)', () => {
  const korb = regel(handy, "body:has(.tp-cart-kasse) #shopify-pc__banner.shopify-pc__banner__dialog");
  // Die Kasse-Leiste ist bei 320 px 124 px hoch: die gemessene Hoehe (blocks/_cart-summary.liquid) nutzen, nicht eine feste Zahl
  assert.match(korb, /bottom:\s*calc\(var\(--tp-cart-kasse-hoehe,\s*10[5-9]px\)\s*\+\s*\d+px\)\s*!important/, 'Kasse-Leiste: gemessene Hoehe plus Luft');
  const leiste = regel(handy, "body:has(.sticky-add-to-cart__bar[data-stuck='true']) #shopify-pc__banner.shopify-pc__banner__dialog");
  assert.ok(Number(/calc\((\d+)px/.exec(leiste)?.[1]) >= 71, 'Abstand muss die Kaufleiste (71 px) einschliessen');
});

test('Handy: kein Platzhalter am Body oder html (Layoutsprung), Text nicht groesser als 12 px', () => {
  assert.ok(!/(body|html)[^{]*\{[^}]*padding/.test(handy.replace(/#shopify-pc__banner[^{]*\{/g, '#x{')), 'Body-Platz waere ein Layoutsprung');
  for (const m of handy.matchAll(/font-size:\s*([^;]+);/g)) assert.equal(m[1], 'var(--tp-fs-xs)', 'nur Schriftskala, 12 px');
});

test('Tippziele mindestens 44 px, Akzeptieren und Ablehnen exakt gleich geregelt', () => {
  assert.match(regel(handy, '#shopify-pc__banner button'), /min-height:\s*44px/);
  const a = 'flex: 1 1 0;';
  const gemeinsam = regel(handy, '#shopify-pc__banner button.shopify-pc__banner__btn-accept,\n    #shopify-pc__banner button.shopify-pc__banner__btn-decline');
  assert.ok(gemeinsam.includes(a));
  // keine Regel nur fuer einen der beiden Knoepfe: Farbe, Rahmen, Groesse bleiben Shopifys gleiche Vorgabe
  const einzeln = handy.split('\n').filter((z) => /btn-(accept|decline)/.test(z) && !/btn-accept,|btn-decline\s*\{/.test(z));
  assert.deepEqual(einzeln, [], 'Akzeptieren und Ablehnen nur gemeinsam gestalten');
  assert.ok(!/display:\s*none|visibility:\s*hidden|opacity:\s*0/.test(handy), 'kein Knopf darf versteckt werden');
});

test('Handy: Kontaktleiste (#tp-sticky, 53 px) bleibt frei, sobald sie eingeblendet ist', () => {
  const r = regel(handy, 'body:has(.tp-sticky--show) #shopify-pc__banner.shopify-pc__banner__dialog');
  const m = /bottom:\s*calc\((\d+)px/.exec(r);
  assert.ok(m && Number(m[1]) >= 53, 'Abstand muss die Kontaktleiste (4 + 44 + 4 + 1 px Rand) einschliessen');
  assert.match(r, /!important/);
  assert.match(r, /safe-area-inset-bottom/);
});

test('Alle unten festen Leisten des Themes sind beim Banner erfasst', () => {
  const lies = (d) => fs.readFileSync(path.join(root, d), 'utf8');
  // 1. Kontaktleiste: fest unten bis 767 px -> Regel oben
  assert.match(lies('sections/tp-sticky-kontakt.liquid'), /\.tp-sticky \{ position: fixed;[^}]*bottom: 0/);
  // 2. Kaufleiste der Produktseite, 3. Kasse im Warenkorb -> Regeln oben
  assert.match(lies('sections/product-information.liquid'), /\.sticky-add-to-cart__bar \{\s*position: fixed;\s*inset: auto 0 0/);
  assert.match(lies('blocks/_cart-summary.liquid'), /\.cart-page__summary \.tp-cart-kasse \{\s*position: fixed;[^}]*bottom: 0/);
  for (const sel of ['.tp-sticky--show', '.sticky-add-to-cart__bar', '.tp-cart-kasse']) assert.ok(handy.includes(sel), `Banner kennt ${sel} nicht`);
  // 4. Nach-oben-Knopf: unter 768 px gar nicht da, darueber weicht er dem Hinweis selbst aus (MEIDEN)
  assert.match(lies('snippets/tp-nach-oben.liquid'), /@media \(max-width: 767px\) \{\s*\.tp-nach-oben \{ display: none; \}/);
  // 5. Boden-Finder-Fusszeile (.tp-bf-fuss): klebt nur innerhalb des Vollbild-Dialogs, der per showModal in der obersten Ebene liegt
  assert.match(lies('assets/tp-boden-finder.js'), /\.showModal\(\)/);
  assert.match(lies('assets/tp-boden-finder.css'), /\.tp-bf-fuss \{\s*position: sticky; bottom: 0/);
});

test('Handy: klebender Knopf der Musterseite bleibt frei', () => {
  const r = regel(handy, 'body:has(.tp-sample__submit:not([hidden])) #shopify-pc__banner.shopify-pc__banner__dialog');
  assert.ok(Number(/bottom:\s*calc\((\d+)px/.exec(r)?.[1]) >= 60, '8 px Abstand + 44 px Knopf + 8 px Rand muessen frei bleiben');
  assert.match(r, /!important/);
  assert.match(r, /safe-area-inset-bottom/);
});

// Sucht selbst: Wer eine neue Leiste unten festsetzt, muss sie beim Banner
// eintragen oder hier begruenden, warum sie ihn am Handy nicht trifft.
test('Keine unten feste Leiste im Theme ist dem Banner unbekannt', () => {
  const unkritisch = {
    '.drawer': 'Schublade, das Banner ist bei scroll-lock aus',
    '.tp-drawer-kasse': 'Schublade, das Banner ist bei scroll-lock aus',
    '.facets__drawer-actions': 'Filterschublade, das Banner ist bei scroll-lock aus',
    '.tp-bf-fuss': 'nur im Vollbild-Dialog (showModal, oberste Ebene)',
    '.dialog-thumbnails-list-container': 'nur in der Bild-Lupe (Dialog)',
    '.dialog-thumbnails-list': 'nur in der Bild-Lupe (Dialog)',
    '.tp-nach-oben': 'unter 768 px ausgeblendet',
    '.quick-order-list-total': 'Horizon-Abschnitt, in keinem Template eingebaut',
  };
  const gefunden = new Set();
  for (const ordner of ['assets', 'sections', 'blocks', 'snippets', 'layout']) {
    for (const datei of fs.readdirSync(path.join(root, ordner)).filter((n) => /\.(css|liquid)$/.test(n))) {
      const css = fs.readFileSync(path.join(root, ordner, datei), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, selektor, rumpf] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/position:\s*(sticky|fixed)/.test(rumpf) || selektor.includes('#shopify-pc__banner')) continue;
        const unten = /(?:^|[;\s])bottom:\s*([^;]+)/.exec(rumpf)?.[1].trim() ?? 'auto';
        const inset = /(?:^|[;\s])inset:\s*([^;]+)/.exec(rumpf)?.[1].trim() ?? '';
        if (unten === 'auto' && !inset) continue;
        gefunden.add(selektor.trim().split(/[\s,]+/).at(-1));
      }
    }
  }
  for (const pflicht of ['.tp-sample__submit', '.tp-sticky', '.tp-cart-kasse']) assert.ok(gefunden.has(pflicht), `Suche findet ${pflicht} nicht mehr`);
  const unbekannt = [...gefunden].filter((s) => !(s in unkritisch) && !handy.includes(s));
  assert.deepEqual(unbekannt, [], 'neue feste Leiste: beim Cookie-Banner (snippets/tp-mobil.liquid) freihalten');
  // Begruendung "in keinem Template eingebaut" nachrechnen
  for (const n of fs.readdirSync(path.join(root, 'templates')).filter((x) => x.endsWith('.json')))
    assert.ok(!fs.readFileSync(path.join(root, 'templates', n), 'utf8').includes('"quick-order-list"'), `${n} nutzt quick-order-list`);
});

// Tempo am Handy (gemessen 22.12.2026, Produktseite, 6 Sekunden nach dem Laden):
// Mit fuenf Regeln "html:has(...)" lief die Stilberechnung rund 900 ms, mit
// "body:has(...)" 24 ms. Am html-Element zaehlt der <head> mit, in den Shopify
// und die Messskripte laufend Elemente einfuegen; jede Einfuegung liess die
// ganze Seite neu berechnen. Darum: :has nie am html-Element oder an :root.
test('Keine Stilregel haengt mit :has am html-Element', () => {
  const treffer = [];
  for (const ordner of ['assets', 'sections', 'blocks', 'snippets', 'layout']) {
    for (const datei of fs.readdirSync(path.join(root, ordner)).filter((n) => /\.(css|liquid)$/.test(n))) {
      const css = fs.readFileSync(path.join(root, ordner, datei), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, '');
      for (const m of css.matchAll(/(?:^|[\s,}])(?:html|:root)(?:[.#[][^\s,{]*)?:has\(/g)) treffer.push(`${ordner}/${datei}: ${m[0].trim()}`);
    }
  }
  assert.deepEqual(treffer, [], 'stattdessen body:has(...) oder eine Klasse am html-Element setzen');
  assert.ok(handy.includes('body:has(.tp-cart-kasse)'), 'die Leisten-Regeln des Hinweises haengen an body:has');
});
