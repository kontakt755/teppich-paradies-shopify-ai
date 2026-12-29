// Kundentest 29.12.2026, Darstellung auf Tablet und Rechner. Echte Stile aus dem Theme,
// gemessen in Chromium:
// - Filtertexte unten abgeschnitten (16-px-Zeile, 18-px-Schrift)
// - viele Rollenbreiten liefen aus der schmalen Karte
// - Kopf und Raster der Kategorie standen 16 px links von den Brotkrumen
// Dazu: Marke aus mehreren Woertern in der Vinylkarte, Zugabe-Satz bei Meterware.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const ohneDoc = (code) => code.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const stylesheet = (datei) => lies(datei).match(/{%-?\s*stylesheet\s*-?%}([\s\S]*?){%-?\s*endstylesheet\s*-?%}/)[1];
const ohneStylesheet = (code) => code.replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '');
const pfad = resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath;
const skip = pfad ? false : 'kein Chromium vorhanden';

async function messen(breite, css, body, fn) {
  const browser = await chromium.launch({ executablePath: pfad });
  try {
    const page = await browser.newPage({ viewport: { width: breite, height: 800 } });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}:root{--tp-fs-sm:14px}${css}</style>${body}`);
    return await page.evaluate(fn);
  } finally { await browser.close(); }
}

test('Filtertext wird unten nicht abgeschnitten, die Zeile bleibt gleich hoch', { skip }, async () => {
  const base = lies('assets/base.css');
  const css = ['.checkbox__label {', '.checkbox__label-text {'].map((s) => base.slice(base.indexOf(`\n${s}`), base.indexOf('\n}', base.indexOf(`\n${s}`)) + 2)).join('');
  const r = await messen(1440, `:root{--checkbox-size:16px;--checkbox-label-padding:8px}${css}`,
    '<label class="checkbox__label" style="font-size:16px"><span class="checkbox__label-text">Langflor, gewebt (12)</span></label>', () => {
      const t = document.querySelector('span');
      return { innen: t.clientHeight, text: t.scrollHeight, zeile: document.querySelector('label').offsetHeight };
    });
  assert.ok(r.innen >= 18, `sichtbar ${r.innen} px`);
  assert.ok(r.text <= r.innen, `Text ${r.text} px, sichtbar ${r.innen} px`);
  assert.equal(r.zeile, 16);
});

test('Sechs Rollenbreiten bleiben in der schmalen Karte, zwei stehen in einer Zeile', { skip }, async () => {
  const engine = new Liquid();
  const code = ohneStylesheet(ohneDoc(lies('snippets/tp-card-roll-widths.liquid')));
  const karte = (breiten) => engine.parseAndRender(code, {
    ohne_art: true,
    product_resource: { type: 'Vinyl von der Rolle', variants: breiten.map((b) => ({ title: `${b}`, metafields: { custom: { rollenbreite: { value: b } } } })), metafields: { custom: {} } },
  });
  const body = `<div id="viele" style="width:180px">${await karte([1, 1.5, 2, 2.5, 3, 4])}</div><div id="zwei" style="width:180px">${await karte([4, 5])}</div>`;
  const r = await messen(768, stylesheet('snippets/tp-card-roll-widths.liquid'), body, () => {
    const werte = document.querySelector('#viele .tp-card-roll-widths__values');
    return { ueber: werte.getBoundingClientRect().right - 180, zeilen: document.querySelector('#zwei .tp-card-roll-widths__values').getClientRects().length,
      hoehe: document.querySelector('#zwei .tp-card-roll-widths__values').offsetHeight, text: werte.textContent.replace(/\s+/g, ' ').trim() };
  });
  assert.ok(r.ueber <= 0.5, `ragt ${r.ueber} px hinaus`);
  assert.equal(r.text, '100 · 150 · 200 · 250 · 300 · 400 cm');
  assert.ok(r.hoehe < 25, 'zwei Breiten bleiben einzeilig');
});

test('Tablet: Brotkrumen, Kategoriekopf und Raster beginnen an derselben Kante', { skip }, async () => {
  const kopf = lies('sections/hero_split.liquid').match(/{% style %}([\s\S]*?){% endstyle %}/)[1]
    .replace(/{% if[\s\S]*?{% endif %}/g, '').replaceAll('{{ hero_id }}', 'x').replace(/{{[^}]*}}/g, '20');
  const css = ':root{--tp-pad:24px}' + lies('assets/tp-breadcrumb.css') + stylesheet('sections/main-collection.liquid') + kopf
    + '.section--page-width{padding-inline:var(--page-margin)}';
  const body = '<main data-template="collection.test"><nav class="tp-bc tp-bc--raster"><b>a</b></nav><div class="hero-feature-split__inner-x"><b>b</b></div><div class="section--page-width"><b>c</b></div></main>';
  const kanten = (breite) => messen(breite, css, body, () => [...document.querySelectorAll('b')].map((b) => b.getBoundingClientRect().left));
  assert.deepEqual(await kanten(768), [40, 40, 40]);
  assert.deepEqual(await kanten(1024), [40, 40, 40]);
  assert.equal(new Set((await kanten(1100)).slice(0, 2)).size, 1);
});

test('Vinylkarte: Marke aus zwei Woertern bleibt ganz, einwortige Linien wie bisher', async () => {
  const quelle = lies('blocks/tp-card-title.liquid');
  const anfang = quelle.indexOf('    assign tp_ct_typ = closest.product.type | downcase');
  const regel = quelle.slice(anfang, quelle.indexOf('-%}', anfang));
  const engine = new Liquid();
  const zeile = async (vendor, title) => (await engine.parseAndRender(
    `{%- liquid\n${regel}\n-%}{{ tp_ct_linie }} · {{ tp_ct_art }} / {{ tp_card_title_display }}`,
    { closest: { product: { vendor, title, type: 'Klickvinyl' } }, tp_card_title_display: title })).trim();
  assert.equal(await zeile('Muster Marke', 'Muster Marke Sondrio Eiche'), 'Muster Marke · Klickvinyl / Sondrio Eiche');
  assert.equal(await zeile('Muster Marke', 'Lyon Eiche Mandel'), 'Lyon · Klickvinyl / Eiche Mandel');
  assert.equal(await zeile('Lyon', 'Lyon Eiche Mandel'), 'Lyon · Klickvinyl / Eiche Mandel');
});

test('Meterware ohne Raumhilfe: Zugabe nur zur Laenge, entfaellt mit sichtbarer Raumhilfe', { skip }, async () => {
  const block = lies('blocks/tp-rollware-rechner.liquid').match(/<div data-rwc-body>({% render 'tp-raummass'[^%]*%})<\/div>/)[1];
  const engine = new Liquid({ templates: { 'tp-skript-spaet': '', 'tp-raummass': ohneStylesheet(ohneDoc(lies('snippets/tp-raummass.liquid'))) } });
  const mit = await engine.parseAndRender(block, { tp_rc_ohne_raum: true, tp_rc_id: 'x' });
  assert.match(mit, /Zimmermaß gemessen\? Zur Länge etwa 10&nbsp;cm zugeben\./);
  assert.doesNotMatch(await engine.parseAndRender(block, { tp_rc_ohne_raum: false, tp_rc_id: 'x' }), /Zimmermaß gemessen/);
  const sichtbar = (html) => messen(390, stylesheet('snippets/tp-raummass.liquid'), html, () => document.querySelector('[data-mess-laenge]').offsetHeight > 0);
  assert.equal(await sichtbar(mit), true);
  assert.equal(await sichtbar(mit.replace('data-rm-nur-finder hidden', 'data-rm-nur-finder')), false, 'Raumhilfe aus dem Finder sichtbar');
  assert.match(lies('assets/tp-rollware-rechner.js'), /if \(messLaenge\) messLaenge\.hidden = raum;/);
});
