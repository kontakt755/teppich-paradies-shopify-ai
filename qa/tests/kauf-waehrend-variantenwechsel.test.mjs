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
import { EINGABEN } from './fixtures/kauf-eingabe.mjs';

const lesen = (pfad) => fs.readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const BASIS = 'http://tp.test';
const TEXTE = JSON.parse(lesen('locales/de.json').replace(/^\s*\/\*[\s\S]*?\*\//, '')).products.product;
const FEHLER = TEXTE.add_to_cart_error;
const WARTET = TEXTE.adding_to_cart;
const KAUFEN = TEXTE.add_to_cart;
const IMPORTE = JSON.stringify({ imports: Object.fromEntries(fs.readdirSync(new URL('../../assets', import.meta.url))
  .filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });
const MENGENHILFE = lesen('blocks/tp-zubehoer-menge.liquid').match(/<script>[\s\S]*?<\/script>/)[0];

// Bahnenbreite je Variante; 17,2 m² sind 10 lfm (180 cm), 22 lfm (80 cm), 18 lfm (100 cm).
const BREITEN = [180, 80, 100];
const farben = Object.fromEntries(BREITEN.map((b) => [b, { name: `F${b}`, nummer: `N${b}`, intern: `I${b}` }]));
const karte = Object.fromEntries(BREITEN.map((b) => [b, { m: 'lfm', w: b, a: 0, n: '' }]));

const seite = (v, { hilfe = true, ausverkauft, hoechstens, imKorb = {} } = {}) => {
  const da = v !== ausverkauft;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap">${IMPORTE}</script>
<script>window.Theme={routes:{cart_add_url:'/cart/add.js'},translations:{added:'Hinzugefügt',add_to_cart_error:${JSON.stringify(FEHLER)},adding_to_cart:${JSON.stringify(WARTET)}}};window.Shopify={};</script>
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
<quantity-selector-component ref="quantitySelector"><button type="button" name="minus" ref="minusButton" on:click="/decreaseQuantity">-</button><input type="number" name="quantity" value="1" min="1" step="1" ${hoechstens ? `max="${hoechstens}"` : ''} data-cart-quantity="${imKorb[v] ?? 0}" ${da ? '' : 'disabled'} ref="quantityInput" on:blur="/setQuantity" on:focus="/selectInputValue"><button type="button" name="plus" ref="plusButton" on:click="/increaseQuantity">+</button></quantity-selector-component>
<add-to-cart-component ref="addToCartButtonContainer" data-add-to-cart-animation="false"><button type="submit" name="add" id="kauf" ref="addToCartButton" on:click="/handleClick" ${da ? '' : 'disabled'}><span class="add-to-cart-text">${da ? '<span aria-hidden="true" class="svg-wrapper add-to-cart-icon"></span>' : ''}<span class="add-to-cart-text__content"><span><span>${da ? KAUFEN : 'Ausverkauft'}</span></span></span></span></button></add-to-cart-component>
</div></form></product-form-component></div>
<sticky-add-to-cart data-product-id="1" data-variant-available="${da}" data-initial-quantity="1"><div ref="stickyBar" data-stuck="false"><img ref="productImage" alt="">
<button type="button" id="leiste" ref="addToCartButton" on:click="/handleAddToCartClick" ${da ? '' : 'disabled'}><span class="add-to-cart-text"><span class="add-to-cart-text__content"><span>${da ? KAUFEN : 'Ausverkauft'}</span><span ref="quantityDisplay">(<span ref="quantityNumber">1</span>)</span></span></span></button></div></sticky-add-to-cart>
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
        page.setDefaultTimeout(5000);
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
            if (await addHalten === 'ausfall') return route.abort().catch(() => {});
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
          text: (id) => page.locator(`#${id} .add-to-cart-text__content > span:first-child`).textContent(),
          ansage: () => page.locator('[ref=liveRegion]').textContent(),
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
      assert.equal(await s.text('kauf'), WARTET);
      assert.equal(await s.ansage(), WARTET);
      assert.equal(await s.kauf.getAttribute('aria-busy'), 'true');
      s.antworten();
      await s.bis(() => s.gesendet.length);
      await s.ruhe();
      assert.equal(await s.page.locator('[name=quantity]').inputValue(), '22');
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
      assert.equal(await s.text('kauf'), KAUFEN);
      assert.equal(await s.kauf.getAttribute('aria-busy'), null);
      assert.notEqual(await s.ansage(), WARTET);
    });

    // Auf der ausverkauften Variante ist auch der Kaufknopf gesperrt. Im Ladefenster
    // kaufen geht deshalb erst beim zweiten Wechsel - das Mengenfeld blieb da gesperrt.
    await fall('Start auf ausverkaufter Variante: nach dem Laden geht die angezeigte Menge hinaus', { hilfe: false, ausverkauft: 180 }, async (s) => {
      await s.page.locator('[name=plus]').tap();
      await s.waehle(80);
      assert.equal(await s.kauf.isDisabled(), true);
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      assert.equal(await s.page.locator('[name=quantity]').inputValue(), '2');
      assert.deepEqual(s.gesendet, ['80 x 2 N80 I80']);
    });

    await fall('Start auf ausverkaufter Variante, zweiter Wechsel, Kauf waehrend des Ladens: angezeigte Menge', { hilfe: false, ausverkauft: 180 }, async (s) => {
      await s.page.locator('[name=plus]').tap();
      await s.waehle(80);
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      await s.waehle(100);
      await s.kauf.tap();
      s.antworten();
      await s.bis(() => s.gesendet.length);
      assert.equal(await s.page.locator('[name=quantity]').inputValue(), '2');
      assert.deepEqual(s.gesendet, ['100 x 2 N100 I100']);
    });

    await fall('von verfuegbar ueber ausverkauft zurueck: Mengenfeld wieder frei', { hilfe: false, ausverkauft: 80 }, async (s) => {
      await s.page.locator('[name=quantity]').fill('3');
      await s.waehle(80);
      s.antworten();
      await s.fertig(80);
      await s.waehle(100);
      s.antworten();
      await s.fertig(100);
      await s.ruhe();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      assert.deepEqual(s.gesendet, ['100 x 3 N100 I100']);
    });

    await fall('Hoechstmenge: gezaehlt wird der Warenkorb der neuen Variante', { hilfe: false, hoechstens: 5, imKorb: { 180: 5 } }, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      s.antworten();
      await s.bis(() => s.gesendet.length);
      assert.equal(await s.fehlertext(), '');
      assert.deepEqual(s.gesendet, ['80 x 1 N80 I80']);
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
      assert.equal(await s.text('leiste'), WARTET);
      s.antworten();
      await s.page.locator('#leiste[data-added="true"]').waitFor();
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
    });

    await fall('Leiste und Hauptknopf getippt: ein Kauf', {}, async (s) => {
      await s.waehle(80);
      await s.page.locator('#leiste').tap();
      await s.kauf.tap();
      await s.page.locator('#leiste').tap();
      s.antworten();
      await s.bis(() => s.gesendet.length);
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
      assert.equal(await s.text('leiste'), KAUFEN);
    });

    await fall('Ladefehler ueber die Leiste: Meldung im Bild, Leiste nicht bestaetigt', {}, async (s) => {
      await s.page.evaluate(() => { document.querySelector('sticky-add-to-cart').style.cssText = 'position:fixed;bottom:0;left:0'; document.querySelector('.buy-buttons-block').style.cssText = 'display:block;margin-top:3000px'; });
      await s.waehle(80);
      await s.page.evaluate(() => document.querySelector('#leiste').click());
      s.antworten('ausfall');
      await s.page.locator('.product-form-text__error').waitFor();
      await s.ruhe();
      assert.equal(await s.fehlertext(), FEHLER);
      assert.equal(await s.page.locator('.product-form-text__error').evaluate((e) => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), true);
      assert.equal(await s.page.locator('#leiste').getAttribute('data-added'), null);
      assert.equal(await s.text('leiste'), KAUFEN);
      assert.deepEqual(s.gesendet, []);
    });

    // Der Zurueck-Speicher selbst laesst sich mit abgefangenen Abrufen nicht
    // herstellen; geprueft wird das Ereignis, das der Browser davor ausloest.
    await fall('Seite verlassen (pagehide): nach der Rueckkehr kauft der alte Klick nichts', {}, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      await s.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
      assert.equal(await s.text('kauf'), KAUFEN);
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      assert.deepEqual(s.gesendet, []);
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
    });

    await fall('Handy lag in der Tasche: Antwort nach mehr als 20 Sekunden kauft nicht', { uhr: true }, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      await s.page.evaluate(() => { const echt = Date.now; Date.now = () => echt() + 60000; }); // Uhr weiter, Timer standen
      s.antworten();
      await s.fertig(80);
      await s.page.clock.runFor(1000);
      assert.equal(await s.fehlertext(), FEHLER);
      assert.deepEqual(s.gesendet, []);
    });

    await fall('nach dem Klick noch einmal umgewaehlt: der Klick gilt nicht fuer die andere Variante', {}, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      await s.waehle(100);
      assert.equal(await s.text('kauf'), KAUFEN, 'der Knopf wartet nicht mehr');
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
      await s.page.evaluate((x) => { window.ansagen = 0; const r = document.querySelector('[ref=liveRegion]'); new MutationObserver(() => { if (r.textContent === x) window.ansagen++; }).observe(r, { childList: true, characterData: true, subtree: true }); }, WARTET);
      await s.kauf.tap();
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      assert.equal(await s.page.evaluate(() => window.ansagen), 1, 'nur eine Ansage beim Warten');
      assert.equal(s.gesendet.length, 1);
      addFrei();
      await s.bis(() => s.gesendet.length === 2);
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['180 x 10 N180 I180', '80 x 22 N80 I80']);
    });

    // Bis 31.12.2026 zeigte der Knopf hier "hinzugefuegt", gesendet wurde nichts.
    await fall('voriger Artikel noch unterwegs, neue Variante schon da: der zweite folgt, keiner geht verloren', {}, async (s) => {
      const addFrei = s.halteAdd();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      await s.waehle(80);
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      await s.kauf.tap();
      await s.kauf.tap(); // ungeduldig: bleibt ein Kauf
      await s.ruhe();
      assert.equal(await s.text('kauf'), WARTET);
      assert.equal(s.gesendet.length, 1);
      addFrei();
      await s.bis(() => s.gesendet.length === 2);
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['180 x 10 N180 I180', '80 x 22 N80 I80']);
      assert.equal(await s.text('kauf'), KAUFEN);
    });

    await fall('voriger Artikel noch unterwegs und scheitert: Meldung bleibt stehen, der zweite wird nicht nachgeschoben', {}, async (s) => {
      const addFrei = s.halteAdd();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      await s.waehle(80);
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      await s.kauf.tap();
      addFrei('ausfall');
      await s.page.locator('.product-form-text__error').waitFor();
      await s.ruhe();
      assert.match(await s.fehlertext(), /Warenkorb nach/);
      assert.equal(s.gesendet.length, 1);
      assert.equal(await s.text('kauf'), KAUFEN);
      assert.equal(await s.hinzugefuegt(), null);
    });

    // Der zweite Klick wartet auf den vorigen Artikel. Aendert sich bis dahin die Auswahl, hat der
    // Kunde sie nie bestaetigt: Es darf weder die neue noch die alte gekauft werden.
    const wartenderKlick = async (s) => {
      const addFrei = s.halteAdd();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      await s.waehle(80);
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      await s.kauf.tap();
      assert.equal(await s.text('kauf'), WARTET);
      return addFrei;
    };
    // Ohne Mengenhilfe: Sie rechnet bis 500 ms nach dem Wechsel nach und ueberschriebe die gesetzten Mengen.
    const ERSTER = '180 x 1 N180 I180';
    const stillGesetzt = (menge) => (s) => s.page.evaluate((m) => { document.querySelector('[name=quantity]').value = m; }, menge);
    for (const [was, aendern, danach] of [
      ['Menge getippt, Feld noch offen', async (s) => { await s.page.locator('[name=quantity]').focus(); await s.page.keyboard.type('5'); }],
      ['Plus getippt', (s) => s.page.locator('[name=plus]').tap(), '80 x 2 N80 I80'],
      ['ein Skript setzt die Menge ohne Ereignis', stillGesetzt('7'), '80 x 7 N80 I80'],
      ['ein Skript tauscht die Variante ohne Ereignis', (s) => s.page.evaluate(() => { document.querySelector('[name=id]').value = '100'; }), '100 x 1 N80 I80'],
      ['andere Variante gewaehlt und geladen', async (s) => { await s.waehle(100); s.antworten(); await s.fertig(100); }, '100 x 1 N100 I100'],
    ]) {
      await fall(`Klick wartet auf den vorigen Artikel, dann ${was}: nichts Unbestaetigtes gekauft`, { hilfe: false }, async (s) => {
        const addFrei = await wartenderKlick(s);
        await aendern(s);
        await s.ruhe();
        assert.notEqual(await s.text('kauf'), WARTET, 'Knopf behauptet noch, es werde eingelegt');
        addFrei();
        await s.ruhe();
        await s.ruhe();
        assert.deepEqual(s.gesendet, [ERSTER]);
        if (!danach) return;
        await s.kauf.tap(); // jetzt bestaetigt
        await s.bis(() => s.gesendet.length === 2);
        await s.ruhe();
        assert.deepEqual(s.gesendet, [ERSTER, danach]);
      });
    }

    await fall('Klick wartet auf den vorigen Artikel, andere Variante laedt noch: weder alte noch neue gekauft', { hilfe: false }, async (s) => {
      const addFrei = await wartenderKlick(s);
      await s.waehle(100);
      addFrei();
      await s.ruhe();
      assert.deepEqual(s.gesendet, [ERSTER]);
      s.antworten();
      await s.fertig(100);
      await s.ruhe();
      assert.deepEqual(s.gesendet, [ERSTER]);
    });

    await fall('Klick wartet, Menge geaendert, sofort neu geklickt: nur die neu bestaetigte Menge, einmal', { hilfe: false }, async (s) => {
      const addFrei = await wartenderKlick(s);
      await s.page.evaluate(() => { document.querySelector('[name=quantity]').value = '7'; document.querySelector('[name=quantity]').dispatchEvent(new CustomEvent('tp:kauf-eingabe', { bubbles: true })); document.querySelector('#kauf').click(); });
      await s.ruhe();
      assert.equal(await s.text('kauf'), WARTET);
      addFrei();
      await s.bis(() => s.gesendet.length === 2);
      await s.ruhe();
      assert.deepEqual(s.gesendet, [ERSTER, '80 x 7 N80 I80']);
    });

    // Zwischen der Antwort auf den vorigen Artikel und dem naechsten Takt der Warteschleife (100 ms)
    // ging ein weiterer Klick sofort hinaus, der gemerkte folgte danach noch einmal.
    await fall('Klick wartet, voriger Artikel gerade durch, noch einmal geklickt vor dem naechsten Takt: bleibt ein Kauf', { hilfe: false }, async (s) => {
      await s.page.evaluate(() => {
        const echt = window.setTimeout;
        window.setTimeout = (f, ms, ...rest) => (ms === 100 ? ((window.takt = f), 0) : echt(f, ms, ...rest));
      });
      const addFrei = await wartenderKlick(s);
      addFrei();
      await s.ruhe();
      assert.deepEqual(s.gesendet, [ERSTER], 'der Takt steht noch aus');
      await s.kauf.tap();
      await s.ruhe();
      assert.equal(await s.hinzugefuegt(), null, 'Knopf behauptet schon, es sei eingelegt');
      await s.page.evaluate(() => window.takt());
      await s.bis(() => s.gesendet.length >= 2);
      await s.ruhe();
      assert.deepEqual(s.gesendet, [ERSTER, '80 x 1 N80 I80']);
      assert.equal(await s.text('kauf'), KAUFEN);
    });

    // Zwei Warteschleifen liefen nebeneinander; die aeltere hob die Sperre fuer die ladende Variante auf.
    await fall('Klick wartet, geaendert, neu geklickt, andere Variante laedt: der naechste Klick kauft erst nach dem Laden', { hilfe: false }, async (s) => {
      const addFrei = await wartenderKlick(s);
      await s.page.evaluate(() => { document.querySelector('[name=quantity]').value = '7'; document.querySelector('[name=quantity]').dispatchEvent(new CustomEvent('tp:kauf-eingabe', { bubbles: true })); document.querySelector('#kauf').click(); });
      await s.waehle(100);
      addFrei();
      await s.ruhe();
      await s.kauf.tap();
      await s.ruhe();
      assert.deepEqual(s.gesendet, [ERSTER], 'alte Variante gekauft, waehrend die neue laedt');
      s.antworten();
      await s.bis(() => s.gesendet.length === 2);
      await s.ruhe();
      assert.match(s.gesendet[1], /^100 x \d+ N100 I100$/);
      assert.equal(s.gesendet.length, 2);
    });

    await fall('Klick im Ladefenster, Variante da, voriger Artikel noch unterwegs, dann Menge still geaendert: nichts Unbestaetigtes', { hilfe: false }, async (s) => {
      const addFrei = s.halteAdd();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      await s.waehle(80);
      await s.kauf.tap();
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      await stillGesetzt('7')(s);
      await s.ruhe();
      addFrei();
      await s.ruhe();
      await s.ruhe();
      assert.deepEqual(s.gesendet, [ERSTER]);
    });

    await fall('voriger Artikel noch unterwegs, dieselbe Auswahl noch einmal getippt: bleibt ein Kauf', {}, async (s) => {
      const addFrei = s.halteAdd();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      await s.kauf.tap();
      await s.ruhe();
      addFrei();
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['180 x 10 N180 I180']);
      assert.equal(await s.text('kauf'), KAUFEN);
    });

    await fall('neue Variante ausverkauft: nichts gesendet, der Knopf sagt es', { ausverkauft: 80 }, async (s) => {
      await s.waehle(80);
      await s.kauf.tap();
      s.antworten();
      await s.page.locator('#kauf', { hasText: 'Ausverkauft' }).waitFor();
      await s.ruhe();
      assert.deepEqual(s.gesendet, []);
      assert.equal(await s.kauf.isDisabled(), true);
      assert.equal(await s.kauf.getAttribute('aria-busy'), null);
      assert.equal(await s.hinzugefuegt(), null);
    });

    for (const art of ['ausfall', 'fehlerseite']) {
      await fall(`Laden scheitert nach dem Klick (${art}): Meldung, kein spaeter Kauf`, {}, async (s) => {
        await s.waehle(80);
        await s.kauf.tap();
        s.antworten(art);
        await s.page.locator('.product-form-text__error').waitFor();
        assert.equal(await s.fehlertext(), FEHLER);
        assert.equal(await s.ansage(), FEHLER);
        assert.equal(await s.text('kauf'), KAUFEN);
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

    await fall('Laden haengt: der naechste Tipp laedt neu', { uhr: true }, async (s) => {
      await s.waehle(80);
      await s.page.clock.runFor(21000);
      assert.equal(await s.fehlertext(), '', 'ohne Tipp keine Meldung');
      await s.kauf.tap();
      await s.bis(() => s.offen.length === 2);
      s.antworten();
      await s.fertig(80);
      await s.page.clock.runFor(1000);
      await s.bis(() => s.gesendet.length);
      assert.deepEqual(s.gesendet, ['80 x 22 N80 I80']);
    });

    for (const [weg, hilfe, feldName, wert, zwischen] of [['Mengenfeld', false, '[name=quantity]', '12', '1'], ['Mengenhilfe', true, '[data-input]', '17,2', '2']]) {
      for (const eingabe of EINGABEN) {
        if (eingabe.plus && hilfe) continue; // Plus gehoert zum Mengenfeld
        await fall(`${weg}: ${eingabe.name} - ${eingabe.kauft ? 'der Klick gilt weiter' : 'der Klick verfaellt'}`, { hilfe }, async (s) => {
          const wo = { page: s.page, feld: s.page.locator(feldName), plus: s.page.locator('[name=plus]'), zwischen };
          const menge = s.page.locator('[name=quantity]');
          await wo.feld.fill(wert);
          await wo.feld.blur();
          await s.waehle(80);
          await eingabe.vor?.(wo); // nach der Wahl: sie nimmt dem Feld den Fokus
          await s.kauf.evaluate((e) => e.click()); // wie am iPhone: das Feld behaelt den Fokus
          assert.equal(await s.text('kauf'), WARTET);
          await eingabe.tun(wo);
          if (!eingabe.kauft) {
            assert.equal(await s.text('kauf'), KAUFEN, 'der Knopf wartet nicht mehr');
            assert.equal(await s.kauf.getAttribute('aria-busy'), null);
            assert.notEqual(await s.ansage(), WARTET);
          }
          s.antworten();
          await s.fertig(80);
          await s.ruhe();
          if (!eingabe.kauft) {
            assert.deepEqual(s.gesendet, [], 'der Zwischenstand geht nicht hinaus');
            assert.equal(await s.hinzugefuegt(), null);
            await wo.feld.fill(wert);
            await wo.feld.blur();
            await s.kauf.tap();
            await s.bis(() => s.gesendet.length);
          }
          await s.ruhe();
          assert.deepEqual(s.gesendet, [`80 x ${hilfe ? 22 : 12} N80 I80`]);
          assert.equal(await menge.inputValue(), hilfe ? '22' : '12');
        });
      }
    }

    // Pruefung Paket B, 29.12.2026: Die Mengenhilfe schrieb nach dem Laden ihre Menge darueber.
    const tippe = async (s, text) => {
      await s.page.locator('[name=quantity]').tap();
      await s.page.keyboard.press('ControlOrMeta+A');
      await s.page.keyboard.type(text);
    };
    await fall('Menge im Ladefenster getippt und gekauft: die getippte geht hinaus', {}, async (s) => {
      await s.waehle(80);
      await tippe(s, '15');
      await s.kauf.tap();
      s.antworten();
      await s.bis(() => s.gesendet.length);
      await s.ruhe();
      assert.deepEqual(s.gesendet, ['80 x 15 N80 I80']);
    });

    for (const [text, titel] of [['15', 'eine andere Menge'], ['10', 'dieselbe Zahl wie der alte Vorschlag']]) {
      for (const verlassen of [true, false]) {
        await fall(`Im Ladefenster ${titel} getippt, Feld ${verlassen ? 'verlassen' : 'noch offen'}: sie bleibt nach dem Laden stehen`, {}, async (s) => {
          await s.waehle(80);
          await tippe(s, text);
          if (verlassen) await s.page.keyboard.press('Tab');
          s.antworten();
          await s.fertig(80);
          await s.ruhe();
          assert.equal(await s.page.locator('[name=quantity]').inputValue(), text);
          // Die naechste Variante rechnet wieder neu.
          await s.waehle(100);
          s.antworten();
          await s.fertig(100);
          await s.ruhe();
          assert.equal(await s.page.locator('[name=quantity]').inputValue(), '18');
        });
      }
    }

    await fall('Im Ladefenster getippt, dann noch einmal umgewaehlt: die Hilfe rechnet neu', {}, async (s) => {
      await s.waehle(80);
      await tippe(s, '15');
      await s.waehle(100);
      s.antworten();
      await s.fertig(100);
      await s.ruhe();
      assert.equal(await s.page.locator('[name=quantity]').inputValue(), '18');
    });

    await fall('Im Ladefenster getippt, dann zurueck zur ersten Variante: die Hilfe rechnet neu', {}, async (s) => {
      await s.waehle(80);
      await tippe(s, '15');
      await s.waehle(180);
      s.antworten();
      await s.fertig(180);
      await s.ruhe();
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      assert.deepEqual(s.gesendet, ['180 x 10 N180 I180']);
    });

    await fall('Plus im Ladefenster ist kein Tippen: die Hilfe rechnet fuer die neue Bahn', {}, async (s) => {
      await s.waehle(80);
      await s.page.locator('[name=plus]').tap();
      s.antworten();
      await s.fertig(80);
      await s.ruhe();
      assert.equal(await s.page.locator('[name=quantity]').inputValue(), '22');
    });

    await fall('ohne laufenden Wechsel bleibt alles wie bisher', {}, async (s) => {
      await s.kauf.tap();
      await s.bis(() => s.gesendet.length);
      assert.equal(await s.hinzugefuegt(), 'true');
      assert.deepEqual(s.gesendet, ['180 x 10 N180 I180']);
    });
  });
}

test('Fehler- und Wartemeldung sind vorhandene Theme-Texte und kommen im Skript an', () => {
  assert.equal(FEHLER, 'Fehler beim Hinzufügen zum Warenkorb');
  assert.equal(WARTET, 'Wird hinzugefügt...');
  for (const name of ['add_to_cart_error', 'adding_to_cart']) {
    assert.ok(lesen('snippets/scripts.liquid').includes(`${name}: \`{{ 'products.product.${name}' | t }}\``), name);
  }
});
