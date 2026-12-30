// Kaufklick, waehrend eine andere Variante laedt - Rechner mit eigenem Warenkorbaufruf
// (Laeufer, Matte nach Mass, Teppichfliesen). Bis 24.12.2026 ging die vorige Variante
// hinaus: Laeufer 90 statt 120 cm, Matte in der alten Staerke, Fliese in der alten Farbe.
// Echte Bloecke und Skripte; der Test haelt die Antwort des Shops fest und gibt sie frei.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';
import { EINGABEN } from './fixtures/kauf-eingabe.mjs';

const lesen = (pfad) => fs.readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const IMPORTE = JSON.stringify({ imports: Object.fromEntries(fs.readdirSync(new URL('../../assets', import.meta.url))
  .filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });
const WARTET = 'Wird hinzugefügt …';
const GESCHEITERT = 'Nicht hinzugefügt – erneut versuchen';
const FLIESE_GESCHEITERT = 'Produkt konnte nicht hinzugefügt werden.';

const engine = new Liquid({ relativeReference: false, fs: {
  exists: async () => true, existsSync: () => true, contains: async () => true, containsSync: () => true, readFile: async () => '',
  readFileSync: (f) => (/tp-step-heading/.test(f) ? '{{ label }}' : /tp-aktion/.test(f) ? '0' : ''), resolve: (d, f) => f, dirname: () => '', sep: '/',
} });
engine.registerFilter('json', (v) => JSON.stringify(v ?? null));
engine.registerFilter('money', (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`);
engine.registerFilter('asset_url', (v) => `/assets/${v}`);
engine.registerFilter('stylesheet_tag', () => '');
for (const f of ['image_url', 'image_tag', 't']) engine.registerFilter(f, (v) => String(v ?? ''));
engine.registerTag('style', {
  parse(_, rest) { const s = this.liquid.parser.parseStream(rest); s.on('template', () => {}).on('tag:endstyle', () => s.stop()); s.start(); },
  * render() { return ''; },
});
const rendern = (name, kontext) => engine.parseAndRenderSync(['doc', 'stylesheet', 'schema', 'javascript'].reduce((t, tag) => t.replace(
  new RegExp(`{%-?\\s*${tag}\\s*-?%}[\\s\\S]*?{%-?\\s*end${tag}\\s*-?%}`, 'g'), ''), lesen(`blocks/${name}.liquid`)), kontext);
const felder = (o = {}) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));

const PRODUKTE = {
  laeufer: { id: 2, type: 'Läufer nach Maß', suffix: 'laeufer-nach-mass', optionen: [['Farbe', ['Natur', 'Grau']], ['Breite', ['65 cm', '90 cm', '120 cm']]],
    preis: (o) => ({ '65 cm': 26, '90 cm': 36, '120 cm': 48 })[o[1]], service: { max_laenge_cm: 1000, min_seite_cm: 50 }, custom: { preis_pro_001_lfm: true } },
  matte: { id: 4, type: 'Matte', suffix: 'matte-nach-mass', optionen: [['Farbe', ['Natur', 'Grau']], ['Stärke', ['17 mm', '20 mm', '23 mm']]],
    preis: (o) => ({ '17 mm': 85, '20 mm': 92, '23 mm': 110 })[o[1]] },
  fliese: { id: 5, type: 'Teppichfliese', suffix: 'fliese', optionen: [['Farbe', ['Blau', 'Taupe', 'Schwarz']]], preis: () => 29450, custom: { qm_pro_paket: 5 } },
};
for (const P of Object.values(PRODUKTE)) {
  P.varianten = P.optionen.reduce((a, [, w]) => a.flatMap((x) => w.map((y) => [...x, y])), [[]]).map((o, i) => ({
    id: P.id * 1000 + i + 1, title: o.join(' / '), options: o, option1: o[0], option2: o[1] ?? null, price: P.preis(o), available: true, metafields: { service: {}, custom: {} } }));
  P.finde = (o) => P.varianten.find((v) => v.options.every((x, i) => x === o[i]));
}

const waehler = (P, v, gibtEs) => `<variant-picker data-product-id="${P.id}" data-product-url="/products/x" data-template-product-match="true"><form class="variant-picker__form">${P.optionen.map(([n, werte], fi) => `<fieldset ref="fieldsets[]" data-fieldset-index="${fi}"><legend>${n}</legend>${werte.map((x, i) => {
  const o = [...v.options]; o[fi] = x; const da = x === v.options[fi];
  return `<label data-w="${x}"><input type="radio" name="${n}-blk-${P.id}" value="${x}" data-fieldset-index="${fi}" data-input-index="${i}" data-option-value-id="${fi}-${i}" data-variant-id="${P.finde(o).id}" data-connected-product-url="" data-current-checked="${da}" ${da ? 'checked' : ''}><span>${x}</span></label>`;
}).join('')}</fieldset>`).join('')}<script type="application/json">${gibtEs ? JSON.stringify(v) : 'null'}</script></form></variant-picker>`;

const leiste = (P) => `<cart-drawer-component></cart-drawer-component><script>if(!customElements.get('cart-drawer-component'))customElements.define('cart-drawer-component',class extends HTMLElement{open(){}});</script>
<sticky-add-to-cart data-product-id="${P.id}" data-variant-available="true" data-initial-quantity="1"><div ref="stickyBar" data-stuck="false"><img ref="productImage" alt=""><button type="button" id="leiste" ref="addToCartButton" on:click="/handleAddToCartClick"><span class="add-to-cart-text"><span class="add-to-cart-text__content"><span>In den Warenkorb</span><span ref="quantityDisplay">(<span ref="quantityNumber">1</span>)</span></span></span></button></div></sticky-add-to-cart>`;

const matte = (P, v) => {
  const daten = { art: 'fertig', rollenrichtung: '', max_breite_cm: 200, max_laenge_cm: 300, min_seite_cm: 30, wort: 'matte', mindestpreis_cent: 0, erster_schritt: 2, kettel: null, kettel_service_failed: false, kante_inklusive: false, pauschale: null, formzuschlag: null, formzuschlag_produkt: null, zuschnitt: null, rollen: [], formen: ['rechteck'], anfrage_formen: [], produkt: 'Test', handle: 'x', produkt_id: P.id, produkt_url: '/products/x', selected_id: v.id, baender: [], band_fest: '',
    varianten: P.varianten.map((x) => ({ id: x.id, price: x.price, available: true, max_breite_cm: 200, farbe: x.options[0], farbnummer: `N-${x.title}`, optionen: x.options })) };
  return `<div data-tp-ek id="ek"><div data-schritt="form"><label><input type="radio" name="tp-ek-form-x" value="rechteck" checked> Rechteck</label></div><div data-konfig><label><span data-label-breite>Breite</span><input type="number" data-breite></label><label data-feld-laenge>Länge<input type="number" data-laenge></label><p data-fehler hidden></p><p data-grenzen></p><details data-vorschau><svg viewBox="0 0 360 250" data-svg></svg><p data-legende></p></details><div data-rechnung hidden><strong data-summe>–</strong></div><button type="button" data-cta disabled>In den Warenkorb</button><a href="/cart" data-warenkorb hidden>Warenkorb</a></div><div data-anfrage hidden></div><script type="application/json" data-tp-ek-daten>${JSON.stringify(daten)}</script></div>
<script>window.TPZuschnitt={abgleichen:()=>Promise.resolve()};</script><script src="/assets/tp-masstepich-rechnung.js"></script>${(lesen('blocks/tp-einfass-konfigurator.liquid').match(/'tp-(kauf-warten|warenkorb-abschnitte|einfass-konfigurator)\.js'/g) || []).map((s) => `<script src="/assets/${s.slice(1, -1)}" defer></script>`).join('')}`;
};

const seite = (art, v, gibtEs = true) => {
  const P = PRODUKTE[art];
  const product = { id: P.id, handle: 'x', title: 'Test', type: P.type, template_suffix: P.suffix, url: '/products/x', tags: [], options: P.optionen.map((o) => o[0]),
    options_with_values: P.optionen.map(([name, values], i) => ({ name, position: i + 1, values, selected_value: v.options[i] })), variants: P.varianten, selected_or_first_available_variant: v, metafields: { service: felder(P.service), custom: felder(P.custom) } };
  const dienst = (id, price, rest) => ({ selected_or_first_available_variant: { id, price, available: true }, variants: [], metafields: { service: {} }, ...rest });
  const kontext = (settings, id) => ({ block: { id, settings }, product, settings: {}, section: { id: 'x', settings: {} }, routes: { cart_url: '/cart' }, pages: {}, template: { suffix: P.suffix }, shop: { metafields: { tp_kasse: {} } } });
  const rechner = {
    laeufer: () => rendern('tp-laengen-zuschnitt', kontext({ modus: 'laeufer', max_stueck: 20, titel_masse: 'M', label_laenge: 'L', pauschale_produkt: dienst(600, 1499),
      einfass_produkt: dienst(501, 1053, { variants: ['65 cm', '90 cm', '120 cm'].map((w, i) => ({ id: 501 + i, price: 900 + i * 200, available: true, option1: w, option2: 'Baumwollband' })), metafields: { service: felder({ bandfarben: { Baumwollband: ['Mohn', 'Natur'] } }) } }) }, 'lz')),
    fliese: () => rendern('paket-auswahl', kontext({ raummass_helfer: false }, 'pa')),
    matte: () => matte(P, v),
  }[art]();
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script type="importmap">${IMPORTE}</script><script>window.Theme={routes:{cart_add_url:'/cart/add.js'},translations:{}};window.Shopify={};</script></head><body><div class="shopify-section" id="shopify-section-x">${rendern('color-swatch-picker', kontext({}, 'sw'))}${waehler(P, v, gibtEs)}${rechner}${art === 'fliese' ? leiste(P) : ''}</div><footer></footer><script type="module">import '@theme/variant-picker';import '@theme/sticky-add-to-cart';window.bereit=true;</script></body></html>`;
};

const BROWSER = [
  ['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath],
  ['WebKit', webkit, (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })()],
];

for (const [name, typ, executablePath] of BROWSER) {
  test(`Kauf in den eigenen Rechnern waehrend des Variantenwechsels (${name})`, { skip: executablePath ? false : `kein ${name} vorhanden` }, async (t) => {
    const browser = await typ.launch({ executablePath });
    t.after(() => browser.close());

    const fall = (art, titel, ablauf, { uhr, fehlt, fenster = { viewport: { width: 390, height: 844 }, hasTouch: true } } = {}) => t.test(`${art}: ${titel}`, async () => {
      const P = PRODUKTE[art];
      const context = await browser.newContext(fenster);
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        if (uhr) await page.clock.install();
        const gesendet = []; const offen = []; const fehler = [];
        let addHalten = null; // Promise: Antwort von /cart/add.js zurueckhalten
        page.on('pageerror', (e) => fehler.push(e.message));
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lesen(url.pathname.slice(1)) });
          if (url.pathname === '/products/x') {
            const o = url.searchParams.get('option_values');
            if (!o) return route.fulfill({ contentType: 'text/html', body: seite(art, P.varianten[0]) });
            const v = P.finde(o.split(',').map((x) => { const [a, b] = x.split('-'); return P.optionen[a][1][b]; }));
            const antwort = await new Promise((frei) => offen.push(frei));
            if (antwort === 'ausfall') return route.abort().catch(() => {});
            return route.fulfill({ contentType: 'text/html', body: seite(art, v, v.title !== fehlt) }).catch(() => {});
          }
          if (url.pathname === '/cart/add.js') {
            const k = JSON.parse(route.request().postData());
            const zeilen = k.items || [k];
            gesendet.push(zeilen);
            await addHalten;
            return route.fulfill({ json: { items: zeilen.map((i) => ({ variant_id: i.id })) } }).catch(() => {});
          }
          return route.fulfill({ json: { items: [] } });
        });
        await page.goto('http://tp.test/products/x');
        await page.waitForFunction(() => window.bereit);
        if (art === 'laeufer') {
          await page.locator('[data-laenge]').fill('300');
          for (const s of ['[data-einfassung]', '[data-bandfarbe]']) await page.locator(s).evaluate((e) => { e.value = e.options[1].value; e.dispatchEvent(new Event('change', { bubbles: true })); });
        } else if (art === 'matte') {
          await page.locator('[data-breite]').fill('60');
          await page.locator('[data-laenge]').fill('90');
          await page.locator('[data-laenge]').blur();
        } else {
          await page.locator('[data-sqm-input]').fill('12');
          await page.locator('[data-sqm-input]').blur();
        }
        const knopf = page.locator('[data-cta],[data-add-to-cart]').first();
        await page.waitForFunction(() => !document.querySelector('[data-cta],[data-add-to-cart]').disabled);
        const bis = async (b) => { for (let i = 0; i < 150 && !b(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(b()); };
        const waehle = async (w) => {
          const n = offen.length;
          if (art === 'fliese' || w === 'Grau') await page.locator(`[data-farb-item][data-farb-name="${w.toLowerCase()}"]`).click();
          else await page.locator(`variant-picker label[data-w="${w}"]`).tap();
          await bis(() => offen.length > n);
        };
        const geladen = async (v) => {
          offen.at(-1)();
          await page.waitForFunction((id) => JSON.parse(document.querySelector('variant-picker script').textContent)?.id === id, v);
          await page.waitForTimeout(200);
        };
        await ablauf({
          page, knopf, gesendet, offen, bis, waehle, geladen,
          antworten: (a) => offen.at(-1)(a),
          halteAdd: () => { let frei; addHalten = new Promise((f) => { frei = f; }); return frei; },
          ruhe: () => page.waitForTimeout(300),
          id: (titelV) => P.varianten.find((v) => v.title === titelV).id,
          ware: () => gesendet.map((z) => z.filter((i) => P.varianten.some((v) => v.id === Number(i.id))).map((i) => `${P.varianten.find((v) => v.id === Number(i.id)).title} x ${i.quantity}`).join()),
        });
        assert.deepEqual(fehler, []);
      } finally { await context.close(); }
    });

    // Zweiter Wechsel: der Rechner kennt noch die Variante des ersten.
    const WEGE = {
      laeufer: { erst: '90 cm', dann: '120 cm', vorher: 'Natur / 90 cm', ziel: 'Natur / 120 cm', x: 300, feld: '[data-laenge]', wert: '300', zwischen: '100' },
      matte: { erst: '20 mm', dann: '23 mm', vorher: 'Natur / 20 mm', ziel: 'Natur / 23 mm', x: 54, feld: '[data-laenge]', wert: '90', zwischen: '30' },
      fliese: { dann: 'Taupe', ziel: 'Taupe', x: 3, feld: '[data-sqm-input]', wert: '12', zwischen: '1', plus: '[data-increase-sqm]' },
    };
    for (const [art, w] of Object.entries(WEGE)) {
      const vorbereiten = async (s) => {
        if (w.erst) { await s.waehle(w.erst); await s.geladen(s.id(w.vorher)); }
        await s.waehle(w.dann);
      };
      const soll = [`${w.ziel} x ${w.x}`];
      const text = (s) => s.knopf.evaluate((e) => e.textContent.trim());

      await fall(art, 'gekauft wird genau einmal, was nach dem Laden dasteht', async (s) => {
        await vorbereiten(s);
        for (let i = 0; i < 3; i++) await s.knopf.tap();
        await s.ruhe();
        assert.deepEqual(s.ware(), [], 'waehrend des Ladens geht nichts hinaus');
        assert.equal(await text(s), WARTET);
        assert.equal(await s.knopf.getAttribute('aria-busy'), 'true');
        s.antworten();
        await s.bis(() => s.gesendet.length);
        await s.page.waitForTimeout(300).catch(() => {});
        assert.deepEqual(s.ware(), soll);
        if (art === 'laeufer') {
          assert.ok(s.gesendet[0].some((i) => Number(i.id) === 503), 'Einfassung fuer 120 cm');
          assert.ok(!s.gesendet[0].some((i) => [501, 502].includes(Number(i.id))), 'keine Einfassung einer anderen Breite');
        }
        if (art === 'matte') assert.match(JSON.stringify(s.gesendet[0]), /N-Natur \/ 23 mm/);
      });

      await fall(art, 'Klick nach dem Laden kauft wie bisher', async (s) => {
        await vorbereiten(s);
        await s.geladen(s.id(w.ziel));
        await s.knopf.tap();
        await s.bis(() => s.gesendet.length);
        assert.deepEqual(s.ware(), soll);
      });

      await fall(art, 'Laden scheitert: nichts geht hinaus, der naechste Klick laedt neu', async (s) => {
        await vorbereiten(s);
        await s.knopf.tap();
        s.antworten('ausfall');
        await s.page.waitForFunction((x) => document.body.textContent.includes(x), art === 'fliese' ? FLIESE_GESCHEITERT : GESCHEITERT);
        await s.ruhe();
        assert.deepEqual(s.ware(), []);
        assert.equal(await s.knopf.getAttribute('aria-busy'), null);
        const n = s.offen.length;
        await s.knopf.tap();
        await s.bis(() => s.offen.length > n);
        assert.deepEqual(s.ware(), []);
        s.antworten();
        await s.bis(() => s.gesendet.length);
        assert.deepEqual(s.ware(), soll);
      });

      await fall(art, 'Laden scheitert vor dem Klick: die alte Variante geht nicht hinaus', async (s) => {
        await vorbereiten(s);
        s.antworten('ausfall');
        await s.ruhe();
        await s.knopf.tap();
        await s.ruhe();
        assert.deepEqual(s.ware(), []);
      });

      await fall(art, 'Umwaehlen und Verlassen der Seite verwerfen den Klick', async (s) => {
        await vorbereiten(s);
        await s.knopf.tap();
        await s.waehle(w.erst || 'Schwarz');
        assert.notEqual(await text(s), WARTET);
        await s.knopf.tap();
        await s.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
        assert.notEqual(await text(s), WARTET);
        s.antworten();
        await s.ruhe();
        assert.deepEqual(s.ware(), []);
      });

      // Dieselben Faelle wie beim normalen Kaufknopf (fixtures/kauf-eingabe.mjs).
      for (const eingabe of EINGABEN) {
        if (eingabe.plus && !w.plus) continue; // Laeufer und Matte haben kein Plus
        await fall(art, `${eingabe.name} - ${eingabe.kauft ? 'der Klick gilt weiter' : 'der Klick verfaellt'}`, async (s) => {
          const wo = { page: s.page, feld: s.page.locator(w.feld), plus: w.plus && s.page.locator(w.plus), zwischen: w.zwischen };
          await vorbereiten(s);
          await eingabe.vor?.(wo);
          await s.knopf.evaluate((e) => e.click()); // wie am iPhone: das Feld behaelt den Fokus
          assert.equal(await text(s), WARTET);
          await eingabe.tun(wo);
          if (!eingabe.kauft) {
            assert.notEqual(await text(s), WARTET);
            assert.equal(await s.knopf.getAttribute('aria-busy'), null);
            await s.geladen(s.id(w.ziel));
            assert.deepEqual(s.ware(), [], 'der Zwischenstand geht nicht hinaus');
            await wo.feld.fill(w.wert);
            await wo.feld.blur();
            await s.knopf.tap();
          } else s.antworten();
          await s.bis(() => s.gesendet.length);
          await s.ruhe();
          assert.deepEqual(s.ware(), soll);
        });
      }

      await fall(art, 'nach 20 Sekunden verfaellt der Klick', async (s) => {
        await vorbereiten(s);
        await s.knopf.tap();
        await s.page.clock.runFor(20500);
        assert.notEqual(await text(s), WARTET);
        s.antworten();
        await s.page.clock.runFor(1000);
        await s.page.waitForTimeout(300);
        await s.page.clock.runFor(1000);
        assert.deepEqual(s.ware(), []);
      }, { uhr: true });
    }

    await fall('fliese', 'klebende Leiste: gleicher Weg, sie wartet mit und bestaetigt danach', async (s) => {
      await s.waehle('Taupe');
      await s.page.locator('#leiste').evaluate((e) => { e.click(); e.click(); });
      await s.ruhe();
      const text = () => s.page.locator('#leiste .add-to-cart-text__content > span:first-child').evaluate((e) => e.textContent.trim());
      assert.deepEqual(s.ware(), []);
      assert.equal(await text(), WARTET);
      s.antworten();
      await s.page.locator('#leiste[data-added="true"]').waitFor({ state: 'attached' });
      await s.ruhe();
      assert.deepEqual(s.ware(), ['Taupe x 3']);
      assert.notEqual(await text(), WARTET);
    });

    for (const [groesse, viewport] of [['390 px', { width: 390, height: 844 }], ['1440 px', { width: 1440, height: 900 }]]) {
      for (const reducedMotion of ['reduce', 'no-preference']) {
        await fall('fliese', `Laden scheitert nach Klick auf die Leiste: Meldung im Bild (${groesse}, ${reducedMotion})`, async (s) => {
          await s.page.evaluate(() => {
            document.querySelector('sticky-add-to-cart').style.cssText = 'position:fixed;bottom:0;left:0';
            document.body.insertAdjacentHTML('beforeend', '<div style="height:4000px"></div>');
            window.arten = [];
            const echt = Element.prototype.scrollIntoView;
            Element.prototype.scrollIntoView = function (o) { window.arten.push(o?.behavior); return echt.call(this, o); };
          });
          await s.waehle('Taupe');
          await s.page.evaluate(() => window.scrollTo(0, 3500));
          await s.page.locator('#leiste').click();
          s.antworten('ausfall');
          await s.page.waitForFunction(() => {
            const m = document.querySelector('[data-cart-message]');
            const { top, bottom } = m.getBoundingClientRect();
            const leiste = document.querySelector('#leiste').getBoundingClientRect();
            return m.textContent && top >= 0 && bottom <= leiste.top;
          });
          assert.deepEqual(await s.page.evaluate(() => window.arten), [reducedMotion === 'reduce' ? 'instant' : 'smooth']);
          assert.equal(await s.page.locator('[role=status]', { hasText: FLIESE_GESCHEITERT }).count(), 1, 'nur eine Ansage');
          assert.deepEqual(s.ware(), []);
        }, { fenster: { viewport, reducedMotion } });
      }
    }

    await fall('fliese', 'Meldung steht schon im Bild: die Seite springt nicht', async (s) => {
      await s.waehle('Taupe');
      await s.knopf.tap();
      await s.page.evaluate(() => { document.querySelector('[data-cart-message]').scrollIntoView({ block: 'center' }); window.vorher = window.scrollY; });
      s.antworten('ausfall');
      await s.page.waitForFunction(() => document.querySelector('[data-cart-message]').textContent);
      await s.ruhe();
      assert.equal(await s.page.evaluate(() => window.scrollY === window.vorher), true);
    });

    await fall('fliese', 'Farbe gewechselt, waehrend der Kauf ueber die Leiste laeuft: sie bestaetigt ihn trotzdem', async (s) => {
      const frei = s.halteAdd();
      await s.page.locator('#leiste').evaluate((e) => e.click());
      await s.bis(() => s.gesendet.length);
      await s.waehle('Taupe');
      await s.geladen(s.id('Taupe'));
      frei();
      await s.page.locator('#leiste[data-added="true"]').waitFor({ state: 'attached' });
      assert.deepEqual(s.ware(), ['Blau x 3']);
    });

    await fall('laeufer', 'erst Farbfeld, dann Breite', async (s) => {
      await s.waehle('Grau');
      await s.geladen(s.id('Grau / 65 cm'));
      await s.waehle('90 cm');
      await s.knopf.tap();
      s.antworten();
      await s.bis(() => s.gesendet.length);
      assert.deepEqual(s.ware(), ['Grau / 90 cm x 300']);
    });

    await fall('matte', 'sofort nach dem ersten Wechsel', async (s) => {
      await s.waehle('20 mm');
      await s.knopf.tap();
      s.antworten();
      await s.bis(() => s.gesendet.length);
      assert.deepEqual(s.ware(), ['Natur / 20 mm x 54']);
    });

    await fall('laeufer', 'Kombination gibt es nicht: weder gemerkter noch spaeterer Klick kauft', async (s) => {
      await s.waehle('90 cm');
      await s.geladen(s.id('Natur / 90 cm'));
      await s.waehle('120 cm');
      await s.knopf.tap();
      s.antworten();
      await s.ruhe();
      if (await s.knopf.isEnabled()) await s.knopf.tap();
      await s.ruhe();
      assert.deepEqual(s.ware(), []);
    }, { fehlt: 'Natur / 120 cm' });
  });
}
