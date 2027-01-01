// Kundentest 30.12.2026: Wer nur die Fussleiste entfernte, verlor den Boden mit (462,40 €).
// Echte Skripte in Chromium, Warenkorb und Server sind Attrappen. Die Attribute an der Zeile
// schreibt snippets/tp-cart-gruppe.liquid (geprueft in cart-waisen.test.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lies = (datei) => fs.readFileSync(new URL(`../../${datei}`, import.meta.url), 'utf8');
const importmap = JSON.stringify({ imports: Object.fromEntries(fs.readdirSync(new URL('../../assets/', import.meta.url))
  .filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });
const KORB = [['boden', 'G1', ''], ['leiste', 'G1', 'Rivena'], ['anderer', 'G2', ''], ['service', 'G2', '']];
const zeile = ([key, gruppe, abwaehlbar], i) => `<tr class="cart-items__table-row" ref="cartItemRows[]" data-key="${key}"><td>
  <div data-tp-gruppe="${gruppe}" data-tp-abwaehlbar="${abwaehlbar}"></div>
  <button type="button" class="weg" on:click="/onLineItemRemove/${i + 1}">x</button></td></tr>`;
const abschnitt = (korb) => `<div id="shopify-section-korb"><cart-items-component data-section-id="korb">
  <table><tbody>${korb.map(zeile).join('')}</tbody></table></cart-items-component></div>`;
const seite = () => `<!doctype html><html><head><meta charset="utf-8"><script type="importmap">${importmap}</script>
<script>window.Theme={routes:{cart_url:'/korb',cart_change_url:'/cart/change',cart_update_url:'/cart/update'},translations:{}};window.Shopify={};</script>
<script src="/assets/tp-cart-gruppen.js"></script></head><body>${abschnitt(KORB)}<template id="empty-cart-template"></template>
<script type="module">import '@theme/component-cart-items';window.bereit=true;</script></body></html>`;

const { executablePath } = resolveBrowserExecutable({ playwrightChromium: chromium });

test('Entfernen im Warenkorb: freiwilliger Zusatz geht allein, Boden und Service nehmen die Gruppe mit', { skip: executablePath ? false : 'Browser nicht vorhanden' }, async (t) => {
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  for (const [klick, bleibt] of [
    ['leiste', ['boden', 'anderer', 'service']],
    ['boden', ['anderer', 'service']],
    ['service', ['boden', 'leiste']],
  ]) {
    await t.test(klick, async () => {
      const page = await browser.newPage();
      page.setDefaultTimeout(6000);
      const anfragen = [];
      await page.route('**/*', async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/korb') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite() });
        if (pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lies(pathname.slice(1)) });
        if (pathname.startsWith('/cart/')) {
          const { id, updates } = route.request().postDataJSON();
          const weg = updates ? Object.keys(updates).filter((k) => updates[k] === 0) : [id];
          anfragen.push(weg);
          return route.fulfill({ json: { items: [], sections: { korb: abschnitt(KORB.filter(([k]) => !weg.includes(k))) } } });
        }
        return route.fulfill({ status: 404, body: '' });
      });
      await page.goto('http://korb.test/korb');
      await page.waitForFunction(() => window.bereit && window.TPCartGruppen);
      await page.evaluate((k) => document.querySelector(`[data-key="${k}"] .weg`).click(), klick);
      await page.waitForFunction((n) => document.querySelectorAll('[data-key]').length === n, bleibt.length);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-key]')].map((r) => r.dataset.key)), bleibt);
      assert.equal(anfragen.length, 1, 'eine Anfrage');
      await page.close();
    });
  }
});
