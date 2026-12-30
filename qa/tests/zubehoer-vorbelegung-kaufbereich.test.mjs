// Zubehoerseite mit ?flaeche=: Vorbelegung, Mengenwaehler und klebende Kaufleiste
// muessen dieselbe Menge zeigen, und eine von Hand gewaehlte Menge bleibt stehen
// (Pruefung PR 3518, 24.12.2026). Echte Skripte im echten Browser, ohne Netz. Die
// Kaufleiste laedt wie im Shop spaeter (snippets/tp-skript-spaet).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lesen = (pfad) => fs.readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const BASIS = 'http://tp.test';
const mengenhilfe = lesen('blocks/tp-zubehoer-menge.liquid').match(/<script>([\s\S]*?)<\/script>/)[0];
const KARTE = { 7: { m: 'gebinde', w: 0, a: 10, n: 'reichweite' }, 8: { m: 'gebinde', w: 0, a: 5, n: 'reichweite' },
  180: { m: 'lfm', w: 180, a: 0, n: '' }, 80: { m: 'lfm', w: 80, a: 0, n: '' } };

const SEITE = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{${['component', 'events', 'morph', 'utilities'].map((n) => `"@theme/${n}":"/assets/${n}.js"`).join(',')}}}</script>
<script type="module" src="/assets/component-quantity-selector.js"></script></head><body>
<div class="shopify-section" id="shopify-section-x">
  <sticky-add-to-cart data-product-id="1" data-initial-quantity="1" data-variant-available="true"><div ref="stickyBar">
    <button ref="addToCartButton"><span class="add-to-cart-text__content"><span>In den Warenkorb</span><span ref="quantityDisplay" style="display:none"> (<span ref="quantityNumber">1</span>)</span></span></button>
  </div></sticky-add-to-cart>
  <tp-zubehoer-menge id="tp-zm-x" data-map='${JSON.stringify(KARTE)}' data-selected="7"><div data-box hidden>
    <label data-label></label><input data-input><span data-unit></span><p data-result></p><p data-hint></p></div></tp-zubehoer-menge>
  ${mengenhilfe}
  <input name="id" value="7" type="hidden">
  <quantity-selector-component><button name="minus" type="button" on:click="/decreaseQuantity" ref="minusButton">-</button>
    <input type="number" name="quantity" value="1" min="1" step="1" data-cart-quantity="0" on:blur="/setQuantity" ref="quantityInput">
    <button name="plus" type="button" on:click="/increaseQuantity" ref="plusButton">+</button></quantity-selector-component>
  <input id="fremd">
</div><footer></footer></body></html>`;

async function mitSeite(typ, executablePath, search, pruefung) {
  const browser = await typ.launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const fehler = [];
    page.on('pageerror', (e) => fehler.push(e.message));
    await page.route(`${BASIS}/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      return pathname.startsWith('/assets/')
        ? route.fulfill({ contentType: 'application/javascript', body: lesen(pathname.slice(1)) })
        : route.fulfill({ contentType: 'text/html; charset=utf-8', body: SEITE });
    });
    await page.goto(`${BASIS}/products/x${search}`);
    const s = {
      page,
      leisteLaden: () => page.evaluate(() => import('/assets/sticky-add-to-cart.js').then(() => new Promise((r) => { setTimeout(r, 0); }))),
      stand: () => page.evaluate(() => {
        const q = (w) => document.querySelector(w);
        return {
          menge: q('[name=quantity]').value, minusFrei: !q('[name=minus]').disabled,
          leiste: q('[ref=quantityDisplay]').style.display === 'none' ? '' : q('[ref=quantityNumber]').textContent,
          eingetragen: / Die Menge ist eingetragen\.$/.test(q('[data-result]').textContent),
        };
      }),
      // Fremdes change; die Mengenhilfe sieht nach 80 und 500 ms nach.
      fremd: async (variante) => {
        await page.evaluate((v) => { if (v) document.querySelector('[name=id]').value = v; }, variante);
        await page.locator('#fremd').fill(`x${Math.random()}`);
        await page.locator('#fremd').blur();
        await page.waitForTimeout(650);
      },
    };
    await pruefung(s);
    assert.deepEqual(fehler, []);
  } finally { await browser.close(); }
}

const chromiumPfad = resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath;
const webkitPfad = (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })();

for (const [name, typ, pfad] of [['Chromium', chromium, chromiumPfad], ['WebKit', webkit, webkitPfad]]) {
  const skip = pfad ? false : `kein ${name} vorhanden`;

  test(`${name}: vorbelegte Menge steht auch in der spaet geladenen Kaufleiste, Minus ist frei`, { skip }, async () => {
    await mitSeite(typ, pfad, '?flaeche=18,5', async (s) => {
      assert.deepEqual(await s.stand(), { menge: '2', minusFrei: true, leiste: '', eingetragen: true });
      await s.leisteLaden();
      assert.equal((await s.stand()).leiste, '2');
      await s.page.locator('[name=minus]').click();
      assert.deepEqual(await s.stand(), { menge: '1', minusFrei: false, leiste: '', eingetragen: true });
    });
  });

  test(`${name}: getippte Flaeche meldet ihre Menge ebenso, leer ohne Vorbelegung bleibt 1`, { skip }, async () => {
    await mitSeite(typ, pfad, '', async (s) => {
      await s.leisteLaden();
      assert.deepEqual(await s.stand(), { menge: '1', minusFrei: false, leiste: '', eingetragen: false });
      await s.page.locator('[data-input]').fill('35');
      assert.deepEqual(await s.stand(), { menge: '4', minusFrei: true, leiste: '4', eingetragen: true });
    });
  });

  test(`${name}: von Hand gewaehlte Menge bleibt bei fremdem change stehen, eine andere Variante rechnet neu`, { skip }, async () => {
    for (const weg of ['plus', 'tippen']) {
      await mitSeite(typ, pfad, '?flaeche=18,5', async (s) => {
        await s.leisteLaden();
        if (weg === 'plus') await s.page.locator('[name=plus]').click();
        else { await s.page.locator('[name=quantity]').fill('3'); await s.page.locator('[name=quantity]').blur(); }
        await s.fremd();
        assert.deepEqual(await s.stand(), { menge: '3', minusFrei: true, leiste: '3', eingetragen: false }, weg);
        await s.fremd('8');
        assert.deepEqual(await s.stand(), { menge: '4', minusFrei: true, leiste: '4', eingetragen: true }, `${weg}, andere Variante`);
        // Eine neu getippte Flaeche rechnet wieder.
        await s.page.locator('[data-input]').fill('30');
        assert.deepEqual(await s.stand(), { menge: '6', minusFrei: true, leiste: '6', eingetragen: true }, weg);
      });
    }
  });

  test(`${name}: Bahnenware, Plus auf 11 lfm bei 180 cm, dann 80 cm Bahn: 22 statt zu wenig Ware`, { skip }, async () => {
    await mitSeite(typ, pfad, '?flaeche=17,2', async (s) => {
      await s.leisteLaden();
      await s.fremd('180');
      assert.equal((await s.stand()).menge, '10');
      await s.page.locator('[name=plus]').click();
      await s.fremd();
      assert.equal((await s.stand()).menge, '11');
      await s.fremd('80');
      assert.deepEqual(await s.stand(), { menge: '22', minusFrei: true, leiste: '22', eingetragen: true });
    });
  });

  test(`${name}: Variante ohne belegte Reichweite nimmt die eingetragene Menge zurueck, eine Handmenge nicht`, { skip }, async () => {
    await mitSeite(typ, pfad, '?flaeche=18,5', async (s) => {
      await s.leisteLaden();
      await s.fremd('9');
      assert.deepEqual(await s.stand(), { menge: '1', minusFrei: false, leiste: '', eingetragen: false });
      await s.fremd('7');
      assert.equal((await s.stand()).menge, '2');
      await s.page.locator('[name=plus]').click();
      await s.fremd('9');
      assert.equal((await s.stand()).menge, '3');
    });
  });

  test(`${name}: ohne Handwahl rechnet der Variantenwechsel weiter, auch nach blossem Antippen des Mengenfelds`, { skip }, async () => {
    await mitSeite(typ, pfad, '?flaeche=18,5', async (s) => {
      await s.page.locator('[name=quantity]').focus();
      await s.page.locator('[name=quantity]').blur();
      await s.fremd('8');
      assert.equal((await s.stand()).menge, '4');
    });
    // Selbst getippte Flaeche: die neue Variante braucht eine andere Menge, wie bisher.
    await mitSeite(typ, pfad, '', async (s) => {
      await s.page.locator('[data-input]').fill('18,5');
      await s.page.locator('[name=plus]').click();
      await s.fremd();
      assert.equal((await s.stand()).menge, '3');
      await s.fremd('8');
      assert.equal((await s.stand()).menge, '4');
    });
  });
}
