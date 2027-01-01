// Issue 3692, Kundentest 29.12.2026:
// 1. "4,5 m" geht mit der Zifferntastatur am Handy nicht: Knopf "4,50 m übernehmen".
// 2. Groessenfilter 200 × 300 cm zeigte 1 Artikel ohne Weg zu 200 × 290 cm.
// 3. "Nicht hinzugefügt" verschwand bei Massteppich und Rolle nach 3 s.
// Echte Bloecke (liquidjs) und Skripte in Chromium und WebKit; der Shop ist eine Attrappe.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';
import { Liquid } from 'liquidjs';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const WURZEL = new URL('../../', import.meta.url);
const lies = (datei) => fs.readFileSync(new URL(datei, WURZEL), 'utf8');
const js = fs.readdirSync(new URL('assets/', WURZEL)).filter((f) => f.endsWith('.js'));
const importmap = JSON.stringify({ imports: Object.fromEntries(js.map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });

// Nur was liquidjs nicht kennt, kommt weg; ein paar Beigaben ohne Kaufwirkung bleiben leer.
const putzen = (text) => ['doc', 'stylesheet', 'schema', 'javascript']
  .reduce((t, tag) => t.replace(new RegExp(`{%-?\\s*${tag}\\s*-?%}[\\s\\S]*?{%-?\\s*end${tag}\\s*-?%}`, 'g'), ''), text)
  .replace(/{%-?\s*style\s*-?%}/g, '<style>').replace(/{%-?\s*endstyle\s*-?%}/g, '</style>')
  .replace(/{%-?\s*(content_for|sections?|layout)\b[\s\S]*?-?%}/g, '')
  .replace(/{%-?\s*form\b[\s\S]*?-?%}/g, '<form>').replace(/{%-?\s*endform\s*-?%}/g, '</form>');
const leer = new Set(['tp-mass-vertrauen', 'tp-angebot-kasten', 'tp-lieferdatum', 'tp-einfass-kanten']);
const engine = new Liquid({ templates: Object.fromEntries(fs.readdirSync(new URL('snippets/', WURZEL)).filter((f) => f.endsWith('.liquid'))
  .map((f) => [f.slice(0, -7), leer.has(f.slice(0, -7)) ? '' : putzen(lies(`snippets/${f}`))])) });
for (const [name, filter] of Object.entries({
  asset_url: (v) => `/assets/${v}`, image_url: () => '', image_tag: () => '', stylesheet_tag: () => '', inline_asset_content: () => '',
  t: String, json: (v) => JSON.stringify(v ?? null), money: (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`,
})) engine.registerFilter(name, filter);

const felder = (gruppen = {}) => ({ service: {}, custom: {}, preis: {}, aktion: {}, lieferant: {}, ...Object.fromEntries(Object.entries(gruppen)
  .map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([n, value]) => [n, { value }]))])) });
const produkt = (type, optionen, werte, gruppen, preis) => {
  const variants = werte.map((options, i) => ({ id: 8001 + i, title: options.join(' / '), options, option1: options[0], option2: options[1] ?? null,
    price: preis, available: true, compare_at_price: null, metafields: felder({ service: { einfassen: 'Verfügbar' } }) }));
  return { id: 8, handle: 'x', title: 'Test', type, url: '/products/x', tags: [], available: true, options: optionen, variants, price: preis,
    has_only_default_variant: false, selected_or_first_available_variant: variants[0], media: [], images: [], collections: [], metafields: felder(gruppen),
    options_with_values: optionen.map((name, i) => ({ name, position: i + 1, values: [...new Set(werte.map((w) => w[i]))], selected_value: werte[0][i] })) };
};
// Gruen gibt es nur 500 cm breit.
const rolle = produkt('Teppichboden', ['Farbe', 'Breite'], [
  ['Natur', '400 cm'], ['Natur', '500 cm'], ['Natur', 'Wunschmaß'], ['Grau', '400 cm'], ['Grau', '500 cm'], ['Grau', 'Wunschmaß'], ['Grün', '500 cm'],
], { service: { einfassen: 'Verfügbar' }, custom: { rollenbreite: 4 } }, 5000);
const paket = produkt('Teppichfliesen', ['Farbe'], [['Blau']], { custom: { qm_pro_paket: 5 } }, 10000);
const block = (name, product, settings) => engine.parseAndRenderSync(putzen(lies(`blocks/${name}.liquid`)), {
  block: { id: 'b', settings, shopify_attributes: '' }, product, closest: { product }, settings: {}, section: { id: 'x', settings: {} },
  routes: { cart_url: '/cart', root_url: '/' }, cart: { items: [], item_count: 0 }, pages: {}, collections: {}, all_products: {},
  request: { design_mode: false, page_type: 'product' }, template: { name: 'product' }, shop: { metafields: felder(), address: {} } });
// Konfigurator: Markup wie im Block, soweit das Skript es braucht. Skripte in der Reihenfolge des Blocks.
const skripte = (name) => [...lies(`blocks/${name}.liquid`).matchAll(/<script src="{{ '([\w-]+\.js)' \| asset_url }}"/g)].map(([, f]) => `<script src="/assets/${f}" defer></script>`).join('');
const EK = { art: 'fertig', rollenrichtung: '', max_breite_cm: 200, max_laenge_cm: 300, min_seite_cm: 30, wort: 'matte', mindestpreis_cent: 0, erster_schritt: 2, kettel: null, kettel_service_failed: false, kante_inklusive: false, pauschale: null, formzuschlag: null, formzuschlag_produkt: null, zuschnitt: null, rollen: [], formen: ['rechteck'], anfrage_formen: [], produkt: 'Test', handle: 'x', produkt_id: 4, produkt_url: '/products/x', selected_id: 4001, baender: [], band_fest: '',
  varianten: [{ id: 4001, price: 85, available: true, max_breite_cm: 200, farbe: 'Natur', farbnummer: 'N1', optionen: ['Natur'] }] };
const UNTERLAGE = { plaetze: [{ key: 'rolle', produkte: [{ key: 'rolle', art: 'rolle', varianten: [{ id: 1, title: '1 mm, 80 cm breit (je lfm)', price: 890, available: true }] }] }] };
const konfigurator = () => `<div data-tp-ek id="ek"><div data-schritt="form"><label><input type="radio" name="tp-ek-form-x" value="rechteck" checked> Rechteck</label></div><div data-konfig><label><span data-label-breite>Breite</span><input type="number" data-breite></label><label data-feld-laenge>Länge<input type="number" data-laenge></label><p data-fehler hidden></p><p data-grenzen></p><details data-vorschau><svg viewBox="0 0 360 250" data-svg></svg><p data-legende></p></details><div data-rechnung hidden><strong data-summe>–</strong></div><button type="button" data-cta disabled>In den Warenkorb</button><a href="/cart" data-warenkorb hidden>Warenkorb</a></div><div data-anfrage hidden></div>
  <div class="tp-ek__tipp"><div data-unterlage-vorschlag="rolle" hidden><span data-uv-text></span><span data-uv-preis></span><button type="button" data-uv-knopf>Mit in den Warenkorb</button></div></div>
  <script type="application/json" data-tp-unterlage-daten>${JSON.stringify(UNTERLAGE)}</script><script type="application/json" data-tp-ek-daten>${JSON.stringify(EK)}</script></div>
  <script>window.TPZuschnitt={abgleichen:()=>Promise.resolve()};</script>${skripte('tp-einfass-konfigurator')}`;


const laden = createRequire(import.meta.url);
laden('../../assets/tp-rollware-art.js');
laden('../../assets/tp-raummass.js');

test('meterVorschlag: nur kleine Zahl ohne Einheit, nur in den Grenzen des Feldes', () => {
  const A = globalThis.TPRollwareArt;
  for (const [text, cm] of [['4,5', 450], ['4.5', 450], ['4', 400], ['9', 900], ['10', 0], ['45', 0], ['50', 0], ['12,5', 1250], ['0,5', 0], ['60', 0], ['450', 0], ['4,5 m', 0], ['', 0], ['abc', 0], ['1.500', 0]]) {
    assert.equal(A.meterVorschlag(text, 100, 5000), cm, text);
  }
  assert.equal(A.meterVorschlag('9', 100, 800), 0, 'laenger als die Rolle');
  const R = globalThis.TPRaummass;
  for (const [text, cm] of [['3,5', 350], ['4', 400], ['10', 0], ['20', 0], ['12,5', 1250], ['0,5', 50], ['0,4', 0], ['0', 0], ['350', 0], ['3,5 m', 0], ['9999', 0], ['abc', 0], ['', 0]]) {
    assert.equal(R.meterVorschlag(text), cm, text);
  }
});

const G = 'filter.v.option.größe';
const wert = (label) => ({ label, value: label });
const hinweis = (filters, sort_by = '', handle = 'teppiche-standardgroessen') => engine.parseAndRender("{% render 'tp-groessenfilter-hinweis' %}", {}, {
  globals: { collection: { handle, filters, sort_by }, collections: { 'teppiche-standardgroessen': { url: '/collections/teppiche-standardgroessen', title: 'T' } } },
});
const groesse = (...labels) => ({ type: 'list', param_name: G, active_values: labels.map(wert) });
const lager = { type: 'boolean', param_name: 'filter.v.availability', active_values: [wert('Auf Lager')] };

test('Groessenfilter mit wenigen Teppichen nennt die naechste gut bestueckte Groesse', async () => {
  const nbsp = '\u00a0';
  for (const f of [[groesse('200 × 300 cm')], [groesse('200 × 300 cm'), lager], [groesse('200 × 300 cm', `200${nbsp}×${nbsp}300 cm`), lager]]) {
    const html = await hinweis(f);
    assert.match(html, /<p class="tp-groessen-hinweis"><a href="\/collections\/teppiche-standardgroessen\?[^"]*200\+%C3%97\+290\+cm[^"]*filter\.v\.availability=1">Größere Auswahl in 200 × 290 cm<\/a><\/p>/);
    assert.equal(html.match(/<a /g).length, 1);
  }
});

test('Groessenfilter-Hinweis behaelt die gewaehlte Sortierung', async () => {
  const f = [groesse('200 × 300 cm'), lager];
  assert.match(await hinweis(f, 'price-ascending'), /filter\.v\.availability=1&(amp;)?sort_by=price-ascending">/);
  assert.doesNotMatch(await hinweis(f), /sort_by/);
});

test('Groessenfilter: kein Hinweis bei guter Groesse, mehreren Groessen, weiterem Filter oder ohne Groesse', async () => {
  const farbe = { type: 'list', param_name: 'filter.v.t.shopify.color-pattern', active_values: [wert('Beige')] };
  const preis = (min, max) => ({ type: 'price_range', param_name: 'filter.v.price', min_value: { value: min }, max_value: { value: max }, active_values: [] });
  for (const f of [[], [lager], [groesse()], [groesse('200 × 290 cm')], [groesse('200 × 300 cm', '160 × 230 cm')], [groesse('Ø 160 cm rund')],
    [groesse('200 × 300 cm'), farbe], [groesse('200 × 300 cm'), preis(null, 20000)]]) {
    assert.equal((await hinweis(f)).trim(), '', JSON.stringify(f));
  }
  assert.match(await hinweis([groesse('200 × 300 cm'), preis(null, null), { ...farbe, active_values: [] }]), /200 × 290 cm/);
});

const SEITEN = {
  rolle: () => block('tp-rollware-rechner', rolle, { muster_anzeigen: false }),
  paket: () => block('paket-auswahl', paket, {}),
  matte: konfigurator,
};
const seite = (art) => `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>[hidden]{display:none!important}${lies('snippets/tp-raummass.liquid').match(/{% stylesheet %}([\s\S]*?){% endstylesheet %}/)[1]}</style>
  <script type="importmap">${importmap}</script><script>window.Theme={routes:{},translations:{}};window.Shopify={};
  // Die alten Fristen (3 und 8 s) laufen verkuerzt ab.
  const warte=window.setTimeout;window.setTimeout=(f,ms,...a)=>warte(f,ms>=2500?300:ms,...a);</script></head>
  <body><main><div class="shopify-section">${SEITEN[art]().replace(/type="text\/tp-spaet" data-src=/g, 'defer src=')}</div></main></body></html>`;

const pfad = (typ) => { try { const p = typ.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } };
const BROWSER = [['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath], ['WebKit', webkit, pfad(webkit)]];

for (const [name, typ, executablePath] of BROWSER) {
  test(`Kaufhuerden 3692 (${name})`, { skip: executablePath ? false : 'Browser nicht vorhanden' }, async (t) => {
    const browser = await typ.launch({ executablePath });
    t.after(() => browser.close());
    const fall = (titel, art, ablauf, { breite = 390, antwort } = {}) => t.test(titel, async () => {
      const page = await browser.newPage({ viewport: { width: breite, height: 844 } });
      page.setDefaultTimeout(6000);
      const fehler = [];
      const s = { page, gesendet: 0, antwort };
      page.on('pageerror', (e) => fehler.push(e.message));
      await page.route('**/*', async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/products/x') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite(art) });
        if (pathname.startsWith('/assets/') && fs.existsSync(new URL(pathname.slice(1), WURZEL))) return route.fulfill({ contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: lies(pathname.slice(1)) });
        if (pathname === '/cart/add.js') { s.gesendet += 1; if (s.warten) await s.warten; return s.antwort ? route.fulfill(s.antwort) : route.fulfill({ json: { id: 1, items: [] } }); }
        if (pathname === '/cart.js') return route.fulfill({ json: { items: [], item_count: 0 } });
        return route.fulfill({ status: 404, body: '' });
      });
      try {
        await page.goto('http://tp.test/products/x');
        await ablauf(s);
        assert.deepEqual(fehler, []);
      } finally { await page.close(); }
    });
    const antippbar = async (knopf) => {
      const r = await knopf.boundingBox();
      assert.ok(r.height >= 44 && r.x >= 0, 'Tippflaeche');
      assert.equal(await knopf.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'kein Ueberlauf');
    };

    for (const breite of [390, 768, 1024, 1440]) {
      await fall(`Rolle ${breite} px: 4,5 getippt, "4,50 m übernehmen" setzt 450 cm`, 'rolle', async ({ page }) => {
        const feld = page.locator('[data-length-input]');
        const knopf = page.locator('[data-length-meter]');
        await feld.pressSequentially('4,5');
        assert.match(await knopf.textContent(), /^4,50\sm übernehmen$/);
        assert.equal(await feld.inputValue(), '4,5', 'nichts von selbst umgerechnet');
        await antippbar(knopf);
        await knopf.click();
        assert.equal(await feld.inputValue(), '450');
        assert.equal(await knopf.isVisible(), false);
        assert.match(await page.locator('[data-length-echo]').textContent(), /450\scm = 4,50\sm/);
        assert.equal(await feld.evaluate((e) => e === document.activeElement), true);
        assert.equal(await page.locator('.tp-rwc-cta').getAttribute('aria-disabled'), 'false');
      }, { breite });

      await fall(`Raumhilfe Rolle ${breite} px: beide Felder in Metern, ein Tipp`, 'rolle', async ({ page }) => {
        await page.locator('.tp-rm > summary').click();
        await page.locator('[data-rm-breite]').pressSequentially('3,5');
        await page.locator('[data-rm-laenge]').pressSequentially('4,5');
        const knopf = page.locator('[data-rm-meter]');
        assert.match(await knopf.textContent(), /^3,50\sm × 4,50\sm übernehmen$/);
        await antippbar(knopf);
        await knopf.click();
        assert.deepEqual([await page.locator('[data-rm-breite]').inputValue(), await page.locator('[data-rm-laenge]').inputValue()], ['350', '450']);
        assert.equal(await knopf.isVisible(), false);
        assert.equal(await page.locator('[data-rm-fehler]').isVisible(), false);
        assert.match(await page.locator('[data-rm-ergebnis]').textContent(), /400 × 460 cm|360 × 460 cm|500 × 360 cm/);
      }, { breite });

      await fall(`Raumhilfe Paket ${breite} px: Zeile fuer Zeile`, 'paket', async ({ page }) => {
        await page.locator('.tp-rm > summary').click();
        await page.locator('[data-rm-b]').fill('3,5');
        await page.locator('[data-rm-l]').fill('4');
        await page.locator('[data-rm-add]').click();
        await page.locator('[data-rm-b]').nth(1).fill('2');
        await page.locator('[data-rm-l]').nth(1).fill('300');
        const knopf = page.locator('[data-rm-meter]');
        await knopf.filter({ hasText: '4,00' }).waitFor();
        assert.match(await knopf.textContent(), /^3,50\sm × 4,00\sm übernehmen$/);
        await antippbar(knopf);
        await knopf.click();
        await knopf.waitFor();
        assert.match(await knopf.textContent(), /^2,00\sm übernehmen$/);
        await knopf.click();
        assert.equal(await knopf.isVisible(), false);
        assert.match(await page.locator('[data-rm-summe]').textContent(), /^20,00 m² aus 2 Flächen$/);
      }, { breite });
    }

    await fall('Raummass: Breite 3,6 bekommt denselben Knopf, 49 nicht', 'rolle', async ({ page }) => {
      await page.evaluate(() => document.querySelector('input[name^="tp-rwc-art-"][value="raum"]').click());
      const knopf = page.locator('[data-wunsch-meter]');
      await page.locator('[data-wunsch-input]').fill('49');
      assert.equal(await knopf.isVisible(), false);
      await page.locator('[data-wunsch-input]').fill('3,6');
      assert.match(await knopf.textContent(), /^3,60\sm übernehmen$/);
      await knopf.click();
      assert.equal(await page.locator('[data-wunsch-input]').inputValue(), '360');
      assert.equal(await page.locator('[data-wunsch-error]').isVisible(), false);
    });

    for (const [art, feld, knopf] of [['rolle', '[data-length-input]', '[data-length-meter]'], ['paket', '[data-rm-b]', '[data-rm-meter]']]) {
      await fall(`${art}: 350 tippen ohne Aufblitzen, 45 ohne Knopf, 4 nach Pause; Knopf wird angesagt`, art, async ({ page }) => {
        if (art === 'paket') await page.locator('.tp-rm > summary').click();
        await page.evaluate((sel) => {
          const k = document.querySelector(sel);
          window.sichtbar = 0;
          new MutationObserver(() => { if (!k.hidden) window.sichtbar += 1; }).observe(k, { attributes: true, childList: true });
        }, knopf);
        await page.locator(feld).pressSequentially('350', { delay: 60 });
        await page.waitForTimeout(900);
        await page.locator(feld).fill('45');
        await page.waitForTimeout(900);
        assert.equal(await page.evaluate(() => window.sichtbar), 0);
        await page.locator(feld).fill('4');
        await page.locator(knopf).waitFor();
        assert.match(await page.locator(knopf).textContent(), /^4,00\sm übernehmen$/);
        // Der Bereich steht schon vor dem Knopf im Baum, sonst sagt ihn niemand an.
        assert.equal(await page.locator(knopf).evaluate((k) => k.parentElement.getAttribute('aria-live') === 'polite' && !k.parentElement.hidden), true);
      });
    }

    const WEGE = {
      rolle: { knopf: '.tp-rwc-cta', feld: '[data-length-input]', ausfuellen: (page) => page.locator('[data-length-input]').fill('420'), grund: '[data-cta-hint]' },
      matte: { knopf: '[data-cta]', feld: '[data-laenge]', grund: '[data-cta] + p', ausfuellen: async (page) => { await page.locator('[data-breite]').fill('60'); await page.locator('[data-laenge]').fill('90'); await page.locator('[data-laenge]').blur(); } },
    };
    const ANTWORTEN = { 429: [{ status: 429, json: {} }, 'Nicht hinzugefügt – erneut versuchen'], 422: [{ status: 422, json: { status: 422, description: 'Nur 3 auf Lager.' } }, 'Nicht hinzugefügt'] };
    for (const [art, W] of Object.entries(WEGE)) {
      for (const eingabe of ['', '5']) {
        await fall(`${art}: Feld waehrend des Sendens auf "${eingabe}" gesetzt, der Schritttext geht vor`, art, async (s) => {
          const { page } = s;
          let weiter;
          s.warten = new Promise((r) => { weiter = r; });
          await W.ausfuellen(page);
          const unterwegs = page.waitForRequest('**/cart/add.js');
          await page.locator(W.knopf).click();
          await unterwegs;
          await page.locator(W.feld).fill(eingabe);
          await page.locator(W.feld).blur();
          const antwort = page.waitForResponse('**/cart/add.js');
          weiter();
          await antwort;
          await page.waitForFunction((sel) => document.querySelector(sel).textContent !== 'Wird hinzugefügt …' || document.querySelector(sel).hidden, W.knopf);
          await page.waitForTimeout(400);
          const text = await page.locator('main').innerText();
          assert.doesNotMatch(text, /Nicht hinzugefügt|Nur 3 auf Lager/);
          // Der Konfigurator verbirgt den Kaufknopf dann; seinen Hinweisknopf hat die Attrappe nicht.
          if (art === 'matte') assert.equal(await page.locator(W.knopf).isVisible(), false);
          else assert.match(text, eingabe ? /Bitte Länge prüfen/ : /Bitte Länge eingeben/);
          assert.equal(await page.locator(W.knopf).evaluate((k) => k.classList.contains('is-error')), false);
        }, { antwort: ANTWORTEN[422][0] });
      }
      for (const [status, [antwort, text]] of Object.entries(ANTWORTEN)) {
        await fall(`${art}, ${status}: Meldung bleibt, Knopf ist frei, der naechste Tipp sendet`, art, async (s) => {
          const { page } = s;
          const knopf = page.locator(W.knopf);
          const steht = async (wann) => {
            assert.equal(await knopf.textContent(), text, wann);
            assert.equal(await knopf.evaluate((k) => k.classList.contains('is-error') && !k.disabled && k.getAttribute('aria-disabled') !== 'true'), true, wann);
            if (status === '422') assert.match(await page.locator(W.grund).textContent(), /^Nur 3 auf Lager\./, wann);
          };
          await W.ausfuellen(page);
          await knopf.click();
          await page.waitForFunction(([sel, x]) => document.querySelector(sel).textContent === x, [W.knopf, text]);
          await steht('sofort');
          await page.waitForTimeout(700);
          await steht('nach der alten Frist');
          // Aendern raeumt die Meldung weg.
          await page.locator(W.feld).fill('110');
          assert.equal(await knopf.textContent(), 'In den Warenkorb');
          assert.equal(await knopf.evaluate((k) => k.classList.contains('is-error')), false);
          if (status === '422') assert.equal(await page.locator(W.grund).isVisible(), false);
          // Noch einmal scheitern, dann ohne Aenderung erneut tippen.
          await knopf.click();
          await page.waitForFunction(([sel, x]) => document.querySelector(sel).textContent === x, [W.knopf, text]);
          s.antwort = null;
          await knopf.click();
          await page.waitForFunction((sel) => /hinzugefügt$|^Im Warenkorb/.test(document.querySelector(sel).textContent), W.knopf);
          assert.equal(await knopf.evaluate((k) => k.classList.contains('is-error')), false);
          assert.equal(s.gesendet, 3);
        }, { antwort });
      }
    }
  });
}
