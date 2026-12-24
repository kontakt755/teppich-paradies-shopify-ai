// Kaufklick, waehrend die neue Variante noch laedt: Bis 24.12.2026 ging die neue
// Variante mit der alten Menge hinaus (Zubehoer 10 statt 22 lfd. Meter) und ohne
// Farbnummer. Scheiterte das Laden, zeigte der Knopf "hinzugefuegt", gesendet wurde
// nichts. Echte Skripte auf einer nachgebauten Seite; der Test haelt die Antwort des
// Shops fest und gibt sie frei, deshalb haengt nichts an Wartezeiten.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lesen = (pfad) => fs.readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const BASIS = 'http://tp.test';
const FEHLER = JSON.parse(lesen('locales/de.json').replace(/^\s*\/\*[\s\S]*?\*\//, '')).products.product.add_to_cart_error;
const IMPORTE = JSON.stringify({ imports: Object.fromEntries(fs.readdirSync(new URL('../../assets', import.meta.url))
  .filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });
const MENGENHILFE = lesen('blocks/tp-zubehoer-menge.liquid').match(/<script>[\s\S]*?<\/script>/)[0];

// Bahnenbreite je Variante; 17,2 m² sind 10 lfm (180 cm), 22 lfm (80 cm), 18 lfm (100 cm).
const BREITEN = [180, 80, 100];
const farben = Object.fromEntries(BREITEN.map((b) => [b, { name: `F${b}`, nummer: `N${b}`, intern: `I${b}` }]));
const karte = Object.fromEntries(BREITEN.map((b) => [b, { m: 'lfm', w: b, a: 0, n: '' }]));

const seite = (v, { hilfe = true, ausverkauft } = {}) => {
  const da = v !== ausverkauft;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap">${IMPORTE}</script>
<script>window.Theme={routes:{cart_add_url:'/cart/add.js'},translations:{added:'Hinzugefügt',add_to_cart_error:${JSON.stringify(FEHLER)}}};window.Shopify={};</script>
<style>.hidden{display:none}</style></head><body><div class="shopify-section" id="shopify-section-x">
<variant-picker data-product-id="1" data-product-url="/products/x" data-template-product-match="true"><form><fieldset ref="fieldsets[]" data-fieldset-index="0">
${BREITEN.map((b, i) => `<label id="v${b}"><input type="radio" name="b" value="${b}" data-fieldset-index="0" data-input-index="${i}" data-option-value-id="${b}" data-variant-id="${b}" data-connected-product-url="" data-current-checked="${b === v}" ${b === v ? 'checked' : ''}>${b} cm breit</label>`).join('')}
</fieldset><script type="application/json">${JSON.stringify({ id: v, available: da })}</script></form></variant-picker>
${hilfe ? `<tp-zubehoer-menge id="tp-zm-x" data-map='${JSON.stringify(karte)}' data-selected="${v}"><div data-box hidden><label data-label></label><input data-input><span data-unit></span><p data-result></p><p data-hint></p></div></tp-zubehoer-menge>${MENGENHILFE}` : ''}
<div class="buy-buttons-block"><product-form-component data-product-id="1" on:submit="/handleSubmit" data-quantity-default="1"><div ref="liveRegion"></div>
<form action="/cart/add" method="post" id="f"><input type="hidden" name="id" ref="variantId" value="${v}">
<tp-farbe-properties data-product-id="1"><input type="hidden" name="properties[Farbnummer]" value="${farben[v].nummer}" data-tp-farbe-nummer><input type="hidden" name="properties[_Farbe intern]" value="${farben[v].intern}" data-tp-farbe-intern><script type="application/json" data-tp-farbe-map>${JSON.stringify(farben)}</script></tp-farbe-properties>
<div class="product-form-buttons" ref="productFormButtons"><span class="product-form-text__error hidden" ref="addToCartTextError">
<span class="svg-wrapper"></span>
</span>
<quantity-selector-component ref="quantitySelector"><button type="button" name="minus" ref="minusButton" on:click="/decreaseQuantity">-</button><input type="number" name="quantity" value="1" min="1" step="1" data-cart-quantity="0" ref="quantityInput" on:blur="/setQuantity" on:focus="/selectInputValue"><button type="button" name="plus" ref="plusButton" on:click="/increaseQuantity">+</button></quantity-selector-component>
<add-to-cart-component ref="addToCartButtonContainer" data-add-to-cart-animation="false"><button type="submit" name="add" id="kauf" ref="addToCartButton" on:click="/handleClick" ${da ? '' : 'disabled'}>${da ? 'In den Warenkorb legen' : 'Ausverkauft'}</button></add-to-cart-component>
</div></form></product-form-component></div>
<sticky-add-to-cart data-product-id="1" data-variant-available="${da}" data-initial-quantity="1"><div ref="stickyBar" data-stuck="false"><img ref="productImage" alt="">
<button type="button" id="leiste" ref="addToCartButton" on:click="/handleAddToCartClick">In den Warenkorb<span ref="quantityDisplay">(<span ref="quantityNumber">1</span>)</span></button></div></sticky-add-to-cart>
</div><footer></footer>
<script type="module">import '@theme/component-quantity-selector';import '@theme/product-form';import '@theme/variant-picker';import '@theme/tp-farbe';import '@theme/sticky-add-to-cart';window.bereit=true;</script></body></html>`;
};

const feld = (koerper, name) => koerper.split(`name="${name}"\r\n\r\n`)[1]?.split('\r\n')[0];

const BROWSER = [
  ['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath],
  ['WebKit', webkit, (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })()],
];

for (const [name, typ, executablePath] of BROWSER) {
  test(`Kauf waehrend des Variantenwechsels (${name})`, { skip: executablePath ? false : `kein ${name} vorhanden` }, async (t) => {
    const browser = await typ.launch({ executablePath });
    t.after(() => browser.close());

    const fall = (titel, optionen, ablauf) => t.test(titel, async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
      try {
        const page = await context.newPage();
        if (optionen.uhr) await page.clock.install();
        const gesendet = [];
        const offen = [];       // festgehaltene Varianten-Abrufe
        let addHalten = null;   // Promise: Antwort von /cart/add.js zurueckhalten
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lesen(url.pathname.slice(1)) });
          if (url.pathname === '/products/x') {
            const v = Number(url.searchParams.get('option_values')) || 180;
            if (url.searchParams.has('option_values')) {
              const antwort = await new Promise((frei) => offen.push({ v, frei }));
              if (antwort === 'ausfall') return route.abort().catch(() => {});
              if (antwort === 'fehlerseite') return route.fulfill({ status: 503, contentType: 'text/html', body: '<h1>503</h1>' }).catch(() => {});
            }
            return route.fulfill({ contentType: 'text/html', body: seite(v, optionen) }).catch(() => {});
          }
          if (url.pathname === '/cart/add.js') {
            const k = route.request().postData();
            gesendet.push(k.startsWith('{') ? JSON.parse(k).items.map((i) => `${i.id} x ${i.quantity} ohne Angaben`).join()
              : `${feld(k, 'id')} x ${feld(k, 'quantity')} ${feld(k, 'properties[Farbnummer]')} ${feld(k, 'properties[_Farbe intern]')}`);
            await addHalten;
            return route.fulfill({ json: { id: 1, items: [] } });
          }
          return route.fulfill({ json: { items: [] } });
        });
        await page.goto(`${BASIS}/products/x`);
        await page.waitForFunction(() => window.bereit);
        if (optionen.hilfe !== false) {
          await page.locator('[data-input]').fill('17,2');
          assert.equal(await page.locator('[name=quantity]').inputValue(), '10');
        }
        const bis = async (bedingung) => { for (let i = 0; i < 100 && !bedingung(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(bedingung()); };
        await ablauf({
          page, gesendet, offen, bis,
          kauf: page.locator('#kauf'),
          halteAdd: () => { let frei; addHalten = new Promise((r) => { frei = r; }); return frei; },
          waehle: async (v) => { const n = offen.length; await page.locator(`#v${v}`).tap(); await bis(() => offen.length > n); },
          antworten: (art) => offen.at(-1).frei(art),
          ruhe: () => page.waitForTimeout(250),
          fertig: (v) => page.waitForFunction((id) => document.querySelector('[name=id]').value === String(id), v),
          hinzugefuegt: () => page.locator('#kauf').getAttribute('data-added'),
          fehlertext: async () => ((await page.locator('.product-form-text__error').isVisible()) ? (await page.locator('.product-form-text__error').textContent()).trim() : ''),
        });
      } finally { await context.close(); }
    });

    await fall('gesendet wird genau einmal, was nach dem Laden dasteht', {}, async (s) => {
      await s.waehle(80);
      for (let i = 0; i < 3; i++) await s.kauf.tap(); // ungeduldig getippt
      await s.ruhe();
      assert.deepEqual(s.gesendet, [], 'waehrend des Ladens geht nichts hinaus');
      assert.equal(await s.hinzugefuegt(), null, 'und der Knopf behauptet es auch nicht');
      s.antworten();
      await s.bis(() => s.gesendet.length);
      await s.ruhe();
      assert.equal(await s.page.locator('[name=quantity]').inputValue(), '22');
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
    });

    await fall('ohne Mengenhilfe bleibt die eigene Menge, die Farbnummer folgt', { hilfe: false }, async (s) => {
      await s.page.locator('[name=quantity]').fill('3');
      await s.waehle(80);
      await s.kauf.tap();
      s.antworten();
      await s.bis(() => s.gesendet.length);
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['80 x 3 N80 I80']);
    });

    await fall('klebende Leiste: gleicher Weg, Bestaetigung erst nach dem Einlegen', {}, async (s) => {
      await s.waehle(80);
      await s.page.locator('#leiste').tap();
      await s.ruhe();
      assert.equal(await s.page.locator('#leiste').getAttribute('data-added'), null);
      s.antworten();
      await s.page.locator('#leiste[data-added="true"]').waitFor();
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
    });

    await fall('nach dem Klick noch einmal umgewaehlt: der Klick gilt nicht fuer die andere Variante', {}, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      await s.waehle(100);
      s.antworten();
      await s.fertig(100);
      await s.ruhe();
      assert.deepEqual(s.gesendet, []);
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['100 x 18 N100 I100']);
    });

    await fall('voriger Artikel noch unterwegs: der zweite folgt, keiner geht verloren', {}, async (s) => {
      const addFrei = s.halteAdd();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      await s.waehle(80);
      await s.kauf.tap();
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      assert.equal(s.gesendet.length, 1);
      addFrei();
      await s.bis(() => s.gesendet.length === 2);
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['180 x 10 N180 I180', '80 x 22 N80 I80']);
    });

    await fall('neue Variante ausverkauft: nichts gesendet, der Knopf sagt es', { ausverkauft: 80 }, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      s.antworten();
      await s.page.locator('#kauf', { hasText: 'Ausverkauft' }).waitFor();
      await s.ruhe();
      assert.deepEqual(s.gesendet, []);
      assert.equal(await s.kauf.isDisabled(), true);
      assert.equal(await s.hinzugefuegt(), null);
    });

    for (const art of ['ausfall', 'fehlerseite']) {
      await fall(`Laden scheitert nach dem Klick (${art}): Meldung, kein spaeter Kauf`, {}, async (s) => {
        await s.waehle(80);
        await s.kauf.tap();
        s.antworten(art);
        await s.page.locator('.product-form-text__error').waitFor();
        assert.equal(await s.fehlertext(), FEHLER);
        assert.equal(await s.hinzugefuegt(), null);
        // Der gescheiterte Wunsch darf beim naechsten Wechsel nicht mit hinaus.
        await s.waehle(100);
        s.antworten();
        await s.fertig(100);
        await s.ruhe();
        assert.deepEqual(s.gesendet, []);
      });

      await fall(`Klick nach gescheitertem Laden (${art}): laedt neu und kauft dann richtig`, {}, async (s) => {
        await s.waehle(80);
        s.antworten(art);
        await s.ruhe();
        await s.kauf.tap();
        await s.bis(() => s.offen.length === 2);
        assert.equal(await s.hinzugefuegt(), null);
        s.antworten(art);
        await s.page.locator('.product-form-text__error').waitFor();
        assert.equal(await s.fehlertext(), FEHLER);
        assert.deepEqual(s.gesendet, []);
        await s.kauf.tap();
        await s.bis(() => s.offen.length === 3);
        s.antworten();
        await s.bis(() => s.gesendet.length);
        await s.ruhe();
        assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
      });
    }

    await fall('Laden haengt: nach 20 Sekunden Meldung statt eines ueberraschenden Kaufs', { uhr: true }, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      await s.page.clock.runFor(19000);
      assert.equal(await s.fehlertext(), '');
      await s.page.clock.runFor(1500);
      assert.equal(await s.fehlertext(), FEHLER);
      s.antworten();
      await s.fertig(80);
      await s.page.clock.runFor(1000);
      assert.deepEqual(s.gesendet, []);
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
    });

    await fall('ohne laufenden Wechsel bleibt alles wie bisher', {}, async (s) => {
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      assert.equal(await s.hinzugefuegt(), 'true');
      assert.deepEqual(s.gesendet, ['180 x 10 N180 I180']);
    });
  });
}

test('Die Fehlermeldung ist ein vorhandener Theme-Text und kommt im Skript an', () => {
  assert.equal(FEHLER, 'Fehler beim Hinzufügen zum Warenkorb');
  assert.match(lesen('snippets/scripts.liquid'), /add_to_cart_error: `{{ 'products\.product\.add_to_cart_error' \| t }}`/);
});
