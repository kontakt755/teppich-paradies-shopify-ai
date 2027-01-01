// Warenkorb zum Anfassen: echte Skripte, echtes CSS und echte Messung aus dem Theme;
// Seite, Shop und Kasse sind Attrappen. Es geht nie eine Anfrage nach aussen.
// Genutzt von warenkorb-massposition.test.mjs und warenkorb-zwei-tabs.test.mjs.
//
// Zeilen: a = Teppich nach Mass, k = sein Kettelservice (eine _Gruppe), b = Stueckware.
// Masszeilen haben wie im Theme ein gesperrtes Mengenfeld und gehen deshalb nicht mit
// dem Formular zur Kasse.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveBrowserExecutable } from '../../browser-resolver.mjs';

const wurzel = new URL('../../../', import.meta.url);
const lies = (datei) => fs.readFileSync(new URL(datei, wurzel), 'utf8');
const css = ['cart-products', 'cart-summary']
  .map((name) => lies(`snippets/${name}.liquid`).match(/{% stylesheet %}([\s\S]*?){% endstylesheet %}/)[1]).join('\n');
const messung = lies('snippets/tp-funnel-events.liquid').match(/<script>([\s\S]*)<\/script>/)[1];
const importmap = JSON.stringify({ imports: Object.fromEntries(fs.readdirSync(new URL('assets/', wurzel))
  .filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });
const MELDUNG = JSON.parse(lies('locales/de.json').replace(/^\/\*[\s\S]*?\*\//, '')).tp_warenkorb.netzfehler_aendern;

export const MASS = [{ key: 'a:1', menge: 600, gruppe: 'g1' }, { key: 'k:2', menge: 1000, gruppe: 'g1' }];
export const STUECK = { key: 'b:3', menge: 1 };

const zeile = ({ key, menge, gruppe }, i) => `<tr class="cart-items__table-row" ref="cartItemRows[]" data-parent-key="" data-key="${key}"><td>
  ${gruppe ? `<span data-tp-gruppe="${gruppe}"></span>` : ''}
  <cart-quantity-selector-component class="quantity-selector" data-variant-id="${i + 1}" ref="quantitySelectors[]">
    <button type="button" name="minus" ref="minusButton" on:click="/decreaseQuantity">-</button>
    <input type="number" name="updates[${key}]" value="${menge}" min="1" data-cart-line="${i + 1}" ref="quantityInput" on:blur="/setQuantity" on:focus="/selectInputValue" ${gruppe ? 'disabled' : ''}>
    <button type="button" name="plus" ref="plusButton" on:click="/increaseQuantity">+</button>
  </cart-quantity-selector-component>
  <button type="button" class="cart-items__remove" on:click="/onLineItemRemove/${i + 1}">x</button></td>
  <td class="cart-items__error hidden" ref="cartItemErrorContainer-${i + 1}"><small class="cart-item__error-text" ref="cartItemError-${i + 1}"></small></td></tr>`;
const abschnitt = (korb) => `<div id="shopify-section-korb"><cart-items-component data-section-id="korb">
  <span ref="cartItemCount">${korb.length}</span>
  ${korb.length ? `<form action="/cart" id="cart-form" method="post"><table><tbody>${korb.map(zeile).join('\n')}</tbody></table></form>
  <div class="cart__ctas"><button type="submit" id="checkout" class="cart__checkout-button button" name="checkout" form="cart-form"><span class="button-text">Zur Kasse</span></button></div>` : '<p class="leer">Leer</p>'}
</cart-items-component></div>`;
const seite = (korb) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap">${importmap}</script><script>
window.Theme={routes:{cart_url:'/korb',cart_change_url:'/cart/change',cart_update_url:'/cart/update'},translations:{tp_warenkorb_netzfehler_aendern:${JSON.stringify(MELDUNG)}}};
window.Shopify={analytics:{publish:(name)=>window.melden?.(name)}};
</script><script>${messung}</script><script src="/assets/tp-cart-gruppen.js"></script>
<style>${css} :root{--animation-speed:.125s;--animation-easing:ease} .hidden{display:none}</style></head><body>${abschnitt(korb)}
<template id="empty-cart-template"><p class="leer">Leer</p></template>
<script type="module">import '@theme/component-cart-quantity-selector';import '@theme/component-cart-items';window.bereit=true;</script></body></html>`;

/**
 * Ein Kunde mit einem Warenkorb; mehrere tab() teilen ihn sich wie im echten Browser.
 * antworten: je Aenderung { art, ms }. art: netz (nicht gespeichert), verloren (gespeichert,
 * Antwort kommt nie an), sonst Erfolg.
 * halten: 'aenderung' oder 'kasse' - deren Antwort kommt erst nach s.freigeben(). Wer etwas
 * "waehrenddessen" prueft, nimmt das statt einer Wartezeit: Unter Last war die Antwort sonst
 * vor dem zweiten Tipp da und die Warenkorbseite schon weg.
 */
async function laden(browser, { korb: start = [...MASS, STUECK], antworten = [], breite = 390, ohneLeerlauf = false, halten = '' } = {}) {
  const context = await browser.newContext({ viewport: { width: breite, height: breite < 800 ? 844 : 900 }, hasTouch: breite < 800 });
  const korb = start.map((z) => ({ ...z }));
  const s = { context, korb, anfragen: [], formular: [], kasse: [], klicks: 0, abrufe: 0, seiten: 0 };
  const tor = new Promise((frei) => { s.freigeben = frei; });
  s.bis = async (bedingung, was) => {
    for (let i = 0; i < 300 && !bedingung(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(bedingung(), was);
  };
  const setzen = (updates) => {
    for (const [key, menge] of Object.entries(updates)) {
      const i = korb.findIndex((z) => z.key === key);
      if (i < 0) continue;
      if (menge) korb[i].menge = menge; else korb.splice(i, 1);
    }
  };
  const html = (body) => ({ contentType: 'text/html; charset=utf-8', body });
  await context.exposeFunction('melden', (name) => { if (name === 'tp_kasse_klick') s.klicks++; });
  await context.exposeFunction('probe', (wert) => { s.probe = wert; });
  if (ohneLeerlauf) await context.addInitScript(() => { window.requestIdleCallback = () => 0; });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.searchParams.has('section_id')) { s.abrufe++; return route.fulfill(html(abschnitt(korb))).catch(() => {}); }
    if (url.pathname === '/korb') { s.seiten++; return route.fulfill(html(seite(korb))); }
    if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lies(url.pathname.slice(1)) });
    if (url.pathname === '/cart/change' || url.pathname === '/cart/update') {
      const { id, quantity, updates = { [id]: quantity } } = request.postDataJSON();
      const { art, ms = 100 } = antworten[s.anfragen.push(updates) - 1] ?? {};
      await new Promise((r) => setTimeout(r, ms));
      if (halten === 'aenderung') await tor;
      if (art === 'netz') return route.abort().catch(() => {});
      setzen(updates);
      if (art === 'verloren') return route.abort().catch(() => {});
      return route.fulfill({ json: { items: [], sections: { korb: abschnitt(korb) } } }).catch(() => {});
    }
    // "Zur Kasse": Shopify uebernimmt erst die Mengen aus dem Formular. Kennt es eine Zeile
    // nicht mehr, antwortet es mit 422, wenn der Warenkorb leer ist oder zugleich eine andere
    // Menge abweicht; sonst geht es weiter. Ohne Mengen und leer: Startseite (gemessen 31.12.2026).
    if (url.pathname === '/cart' && request.method() === 'POST') {
      const updates = Object.fromEntries([...new URLSearchParams(request.postData() ?? '')]
        .filter(([k]) => k.startsWith('updates[')).map(([k, v]) => [k.slice(8, -1), Number(v)]));
      s.formular.push(updates);
      if (halten === 'kasse') await tor;
      const fremd = Object.keys(updates).some((key) => !korb.some((z) => z.key === key));
      const weichtAb = korb.some((z) => z.key in updates && updates[z.key] !== z.menge);
      if (fremd && (!korb.length || weichtAb)) return route.fulfill({ status: 422, ...html('<h1>422</h1>') }).catch(() => {});
      setzen(updates);
      if (!korb.length) return route.fulfill(html('<h1>Startseite</h1>')).catch(() => {});
      s.kasse.push(s.inhalt());
      return route.fulfill(html('<h1>Kasse</h1>')).catch(() => {});
    }
    if (url.pathname === '/cart.js') return route.fulfill({ json: { items: korb.map(() => ({ product_type: 'Teppich', sku: 'X' })) } });
    return route.fulfill({ status: 404, body: '' });
  });
  s.inhalt = () => korb.map((z) => `${z.key[0]}=${z.menge}`).join(' ');
  s.tab = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(20000); // laeuft neben allen anderen Suiten: Unter Last braucht schon das Laden der Seite mehrere Sekunden
    await page.goto('http://korb.test/korb');
    await page.waitForFunction(() => window.bereit);
    // Echter Tipp auf die Stelle: Playwrights click() wartete, bis das Element frei ist.
    const tippen = async (locator) => {
      await locator.scrollIntoViewIfNeeded();
      const b = await locator.boundingBox();
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
      return breite < 800 ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    };
    const inZeile = (key, sel) => page.locator(`[data-key^="${key}:"] ${sel}`);
    return {
      page,
      weg: (key) => tippen(inZeile(key, '.cart-items__remove')),
      plus: (key) => tippen(inZeile(key, '[name=plus]')),
      zurKasse: () => tippen(page.locator('#checkout')),
      ziel: () => page.waitForSelector('h1').then((h) => h.textContent()),
      beschaeftigt: () => page.locator('#checkout').getAttribute('aria-busy'),
      // Ein anderer Teil der Seite (Unterlagen-Tipp, Rechner) hat den Warenkorb geaendert
      fremdZeichnen: () => page.evaluate((korbHtml) => document.dispatchEvent(new CustomEvent('cart:update', {
        bubbles: true, detail: { resource: {}, sourceId: 'x', data: { itemCount: 3, sections: { korb: korbHtml } } },
      })), abschnitt(korb)),
      // Dasselbe und danach ein zweiter Tipp auf "Zur Kasse", waehrend die Kasse schon laedt. Laeuft
      // in der Seite: Playwright fuehrt evaluate() bei offenem Seitenwechsel erst auf der neuen
      // Seite aus. s.probe = aria-busy des Knopfs vor dem zweiten Tipp.
      nachKassentipp: () => page.evaluate((korbHtml) => {
        document.addEventListener('submit', () => setTimeout(() => {
          document.dispatchEvent(new CustomEvent('cart:update', {
            bubbles: true, detail: { resource: {}, sourceId: 'x', data: { itemCount: 3, sections: { korb: korbHtml } } },
          }));
          const knopf = document.querySelector('#checkout');
          const marke = String(knopf.getAttribute('aria-busy'));
          knopf.click();
          window.probe(marke);
        }, 100), { once: true });
      }, abschnitt(korb)),
      ruhe: async (n) => {
        for (let i = 0; s.anfragen.length < n && i < 200; i++) await page.waitForTimeout(50);
        await page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
        await page.waitForTimeout(600); // Animation 0,4 s
        assert.equal(s.anfragen.length, n, 'Zahl der Anfragen');
      },
      // Zeilen mit Menge, "!" = Meldung sichtbar
      sieht: () => page.evaluate(() => [...document.querySelectorAll('[data-key]')].filter((r) => r.getBoundingClientRect().height > 20)
        .map((r) => `${r.dataset.key[0]}=${r.querySelector('input').value}${r.querySelector('.cart-items__error').checkVisibility() ? '!' : ''}`).join(' ')),
    };
  };
  return s;
}

/**
 * Dieselben Faelle in Chromium und WebKit, hoechstens drei zugleich (sie warten fast nur).
 * Die Browser gibt die Testdatei herein: scripts/webkit-tests.mjs findet Safari-Tests an deren Import.
 */
export function faelle(test, { chromium, webkit }, titel, einrichten) {
  const pfad = (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })();
  for (const [name, typ, executablePath] of [
    ['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath],
    ['WebKit', webkit, pfad],
  ]) {
    test(`${titel} (${name})`, { skip: executablePath ? false : 'Browser nicht vorhanden', concurrency: 3 }, async (t) => {
      const browser = await typ.launch({ executablePath });
      t.after(() => browser.close());
      const alle = [];
      einrichten((fall, optionen, ablauf) => alle.push(t.test(fall, async () => {
        const s = await laden(browser, optionen);
        try { await ablauf(s, await s.tab()); } finally { await s.context.close(); }
      })));
      await Promise.all(alle);
    });
  }
}
