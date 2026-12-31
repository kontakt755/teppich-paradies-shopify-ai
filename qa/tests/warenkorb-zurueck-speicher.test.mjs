// Issue 3616: Kam der Warenkorb mit Browser-Zurueck aus dem Zurueck-Speicher (bfcache),
// zeigte er die alte Menge, und "Zur Kasse" schickte sie (2 statt 8). Echte Skripte und
// echtes CSS; Warenkorb, Server und Kasse sind Attrappen. Chromium holt die Seite wirklich
// aus dem Speicher. WebKit laesst sich dazu nicht bringen: Dort loest der Test die
// Ereignisse pagehide und pageshow (persisted) auf der stehenden Seite selbst aus.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lies = (datei) => fs.readFileSync(new URL(`../../${datei}`, import.meta.url), 'utf8');
const css = ['cart-products', 'cart-summary']
  .map((name) => lies(`snippets/${name}.liquid`).match(/{% stylesheet %}([\s\S]*?){% endstylesheet %}/)[1]).join('\n');
const importmap = JSON.stringify({ imports: Object.fromEntries(fs.readdirSync(new URL('../../assets/', import.meta.url))
  .filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });

const zeile = ({ key, menge }, i) => `<tr class="cart-items__table-row" ref="cartItemRows[]" data-key="${key}"><td>
  <cart-quantity-selector-component class="quantity-selector" data-variant-id="${i + 1}" ref="quantitySelectors[]">
    <button type="button" name="minus" ref="minusButton" on:click="/decreaseQuantity">-</button>
    <input type="number" name="updates[${key}]" value="${menge}" min="1" data-cart-line="${i + 1}" ref="quantityInput" on:blur="/setQuantity" on:focus="/selectInputValue">
    <button type="button" name="plus" ref="plusButton" on:click="/increaseQuantity">+</button>
  </cart-quantity-selector-component>
  <button type="button" class="weg" on:click="/onLineItemRemove/${i + 1}">x</button></td></tr>`;
const inhalt = (korb, fenster) => `<cart-items-component class="cart-items-component" data-section-id="korb" ${fenster ? 'data-drawer' : ''}>
  ${fenster ? '<button type="button" id="x" class="button close-button" on:click="dialog-component/closeDialog">X</button>' : ''}
  <span ref="cartItemCount">${korb.length}</span>
  <form action="/cart" id="cart-form" method="post"><table><tbody>${korb.map(zeile).join('')}</tbody></table></form>
  <div class="cart__ctas"><button type="submit" id="checkout" class="cart__checkout-button button" name="checkout" form="cart-form"><span class="button-text">Zur Kasse</span></button></div>
</cart-items-component>`;
// Fenster wie in snippets/header-actions.liquid: Der Schluessel sitzt innerhalb des dialog,
// Klasse und Beschriftung fuer "leer" am dialog selbst, das X im gesperrten Bereich.
const abschnitt = (korb, fenster) => `<div id="shopify-section-korb">${fenster
  ? `<dialog-component id="fenster"><dialog ref="dialog" class="${korb.length ? '' : 'cart-drawer--empty'}" aria-labelledby="titel${korb.length ? '' : '-leer'}"><div data-hydration-key="cart-drawer-inner">${inhalt(korb, true)}</div></dialog></dialog-component>`
  : inhalt(korb)}</div>`;
const seite = (korb, fenster) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap">${importmap}</script><script>window.Theme={routes:{cart_url:'/korb',cart_change_url:'/cart/change',cart_update_url:'/cart/update'}};window.Shopify={};
addEventListener('pageshow',(e)=>{window.ausSpeicher=e.persisted;});</script><style>${css} .hidden{display:none}</style></head><body>${abschnitt(korb, fenster)}
<script type="module">import '@theme/component-cart-quantity-selector';import '@theme/component-cart-items';import '@theme/dialog';window.bereit=true;</script></body></html>`;

const BROWSER = [
  ['Chromium, echter Zurueck-Speicher', chromium, true, { executablePath: resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath, ignoreDefaultArgs: ['--disable-back-forward-cache'] }],
  ['WebKit, Ereignisse nachgestellt', webkit, false, { executablePath: (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })() }],
];

for (const [name, typ, echt, start] of BROWSER) {
  test(`Warenkorb nach Browser-Zurueck (${name})`, { skip: start.executablePath ? false : 'Browser nicht vorhanden' }, async (t) => {
    const browser = await typ.launch(start);
    t.after(() => browser.close());

    const fall = (titel, ablauf, { fenster = false, leer = false } = {}) => t.test(titel, async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(6000);
        const s = { page, korb: leer ? [] : [{ key: 'a:1', menge: 2 }, { key: 'b:2', menge: 1 }], anfragen: [], kasse: [], abrufe: 0, seiten: 0, antwort: null };
        await context.route('**/*', async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          const html = (body, status = 200) => route.fulfill({ status, contentType: 'text/html; charset=utf-8', body }).catch(() => {});
          if (url.pathname === '/korb' && url.searchParams.has('section_id')) {
            s.abrufe++;
            const art = await s.antwort?.();
            if (art === 'netz') return route.abort().catch(() => {});
            if (art === '500') return html('<h1>500</h1>', 500);
            const alt = s.alteAntwort;
            s.alteAntwort = null;
            return html(alt ?? abschnitt(s.korb, fenster));
          }
          if (url.pathname === '/korb') { s.seiten++; return html(seite(s.korb, fenster)); }
          if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lies(url.pathname.slice(1)) });
          if (url.pathname === '/cart/change') {
            const { id, quantity } = request.postDataJSON();
            s.anfragen.push([id, quantity]);
            const i = s.korb.findIndex((z) => z.key === id);
            if (quantity) s.korb[i].menge = quantity; else s.korb.splice(i, 1);
            const json = { items: [], sections: { korb: abschnitt(s.korb, fenster) } };
            await s.aenderungHaelt;
            return route.fulfill({ json }).catch(() => {});
          }
          if (url.pathname === '/cart' && request.method() === 'POST') {
            // In die Kasse geht der gespeicherte Warenkorb, ueberschrieben von mitgeschickten Mengen.
            const mit = new URLSearchParams(request.postData() ?? '');
            s.kasse.push(s.korb.map(({ key, menge }) => `${key[0]}=${mit.get(`updates[${key}]`) ?? menge}`).join(' '));
            return html('<h1>Kasse</h1>');
          }
          return html('<h2>Produkt</h2>');
        });
        await page.goto('http://korb.test/korb');
        await page.waitForFunction(() => window.bereit);
        s.anzeige = () => page.evaluate(() => [...document.querySelectorAll('[data-key]')].map((r) => `${r.dataset.key[0]}=${r.querySelector('input').value}`).join(' '));
        s.zeigt = (soll) => page.waitForFunction((x) => [...document.querySelectorAll('[data-key]')].map((r) => `${r.dataset.key[0]}=${r.querySelector('input').value}`).join(' ') === x, soll);
        s.frei = () => page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
        s.gesperrt = () => page.evaluate(() => getComputedStyle(document.querySelector('[name=plus]')).pointerEvents === 'none');
        s.plus = () => page.locator('[data-key="a:1"] [name=plus]').click();
        // Echter Tipp auf die Knopfmitte: locator.tap wuerde warten, bis der Knopf frei ist.
        s.zurKasse = async () => {
          const b = await page.locator('#checkout').boundingBox();
          await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        };
        s.inKasse = () => page.waitForSelector('h1');
        s.zurueck = async (aendern, nachgestellt = !echt) => {
          if (!nachgestellt) {
            await page.goto('http://korb.test/produkt');
            aendern?.();
            await page.evaluate(() => { setTimeout(() => history.back(), 0); });
            await page.waitForFunction(() => window.bereit);
            assert.equal(await page.evaluate(() => window.ausSpeicher), true, 'Vorbedingung: Seite kam aus dem Speicher');
          } else {
            await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
            aendern?.();
            await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
          }
        };
        await ablauf(s);
      } finally { await context.close(); }
    });
    // Antwort auf den frischen Stand festhalten; Rueckgabe gibt sie frei.
    const halten = (s) => { let frei; const p = new Promise((r) => { frei = r; }); s.antwort = () => p; return frei; };

    await fall('Menge 2, auf der Produktseite 6 dazu: gezeigt und geschickt werden 8', async (s) => {
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await s.zeigt('a=8 b=1');
      await s.frei();
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['a=8 b=1']);
    });

    await fall('Menge vorher selbst geaendert (3), dann 5 dazu: 8', async (s) => {
      await s.plus();
      await s.page.waitForFunction(() => document.querySelector('[data-key="a:1"] input').defaultValue === '3' && !document.querySelector('.cart-items-disabled'));
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await s.zeigt('a=8 b=1');
      await s.frei();
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['a=8 b=1']);
      assert.deepEqual(s.anfragen, [['a:1', 3]]);
    });

    await fall('neu gelegte Zeile erscheint und geht mit', async (s) => {
      await s.zurueck(() => { s.korb.unshift({ key: 'n:9', menge: 7 }); });
      await s.zeigt('n=7 a=2 b=1');
      await s.frei();
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['n=7 a=2 b=1']);
    });

    await fall('anderswo entfernte Zeile verschwindet und wird nicht mitgeschickt (sonst Fehlerseite)', async (s) => {
      await s.zurueck(() => { s.korb.shift(); });
      await s.zeigt('b=1');
      await s.frei();
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['b=1']);
    });

    await fall('Plus und sofort weg: die alte Aenderung ueberschreibt den neuen Stand nicht', async (s) => {
      await s.plus();
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await s.zeigt('a=8 b=1');
      await s.page.waitForTimeout(500);
      assert.deepEqual(s.anfragen, []);
      assert.equal(await s.anzeige(), 'a=8 b=1');
    });

    await fall('"Zur Kasse" waehrend des Holens, Inhalt neu: nicht weiter, erst nach dem naechsten Tipp', async (s) => {
      const frei = halten(s);
      await s.zurueck(() => { s.korb[0].menge = 8; });
      assert.equal(await s.gesperrt(), true);
      await s.zurKasse();
      assert.equal(await s.page.locator('#checkout').getAttribute('aria-busy'), 'true');
      frei();
      await s.zeigt('a=8 b=1');
      await s.frei();
      await s.page.waitForTimeout(300);
      assert.deepEqual(s.kasse, []);
      assert.equal(await s.page.locator('#checkout').getAttribute('aria-busy'), null);
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['a=8 b=1']);
    });

    await fall('"Zur Kasse" waehrend des Holens, Inhalt gleich: der Tipp geht nicht verloren', async (s) => {
      const frei = halten(s);
      await s.zurueck();
      await s.zurKasse();
      await s.page.waitForTimeout(200);
      assert.deepEqual(s.kasse, []);
      frei();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['a=2 b=1']);
    });

    for (const art of ['netz', '500']) {
      await fall(`frischer Stand nicht zu bekommen (${art}): nichts Altes zur Kasse, der Tipp laedt den Warenkorb neu`, async (s) => {
        s.antwort = () => art;
        await s.zurueck(() => { s.korb[0].menge = 8; });
        await s.page.waitForTimeout(500);
        assert.equal(s.abrufe, 1, 'kein automatischer zweiter Versuch');
        assert.equal(await s.gesperrt(), true);
        const seiten = s.seiten;
        await s.zurKasse();
        await s.zeigt('a=8 b=1');
        await s.page.waitForFunction(() => window.bereit);
        assert.equal(s.seiten, seiten + 1);
        assert.deepEqual(s.kasse, []);
        await s.zurKasse();
        await s.inKasse();
        assert.deepEqual(s.kasse, ['a=8 b=1']);
      });
    }

    await fall('normal geladene Seite: kein zusaetzlicher Abruf, keine Sperre', async (s) => {
      await s.page.waitForTimeout(300);
      assert.equal(s.abrufe, 0);
      assert.equal(await s.gesperrt(), false);
    });

    const oeffnen = (s) => s.page.evaluate(() => document.getElementById('fenster').showDialog());
    await fall('Warenkorb-Fenster: holt den Stand beim Oeffnen, nicht schon beim Zurueck', async (s) => {
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await s.page.waitForTimeout(300);
      assert.equal(s.abrufe, 0);
      await oeffnen(s);
      await s.zeigt('a=8 b=1');
      await s.frei();
      assert.equal(s.abrufe, 1);
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['a=8 b=1']);
    }, { fenster: true });

    await fall('Warenkorb-Fenster war beim Verlassen offen: sofort frisch, bleibt offen', async (s) => {
      await oeffnen(s);
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await s.zeigt('a=8 b=1');
      assert.equal(await s.page.evaluate(() => document.querySelector('dialog').open), true);
    }, { fenster: true });

    // Nachgestellt: Mit einer offenen Anfrage kommt die Seite nicht sicher in den Speicher.
    await fall('Antwort von vor dem Verlassen kommt erst nach der Rueckkehr: gilt nicht als frisch', async (s) => {
      let los;
      s.aenderungHaelt = new Promise((r) => { los = r; });
      await s.plus();
      await s.page.waitForRequest('**/cart/change');
      await s.zurueck(() => { s.korb[0].menge = 8; }, true);
      los();
      await s.zeigt('a=8 b=1');
      await s.frei();
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['a=8 b=1']);
    });

    const eingelegt = (s) => s.page.evaluate((html) => document.dispatchEvent(new CustomEvent('cart:update', { bubbles: true, detail: { resource: {}, sourceId: 'x', data: { itemCount: 2, sections: { korb: html } } } })), abschnitt(s.korb, s.fenster));
    await fall('waehrend des Holens etwas eingelegt: die aeltere Antwort ueberschreibt es nicht', async (s) => {
      const alt = abschnitt(s.korb);
      const frei = halten(s);
      await s.zurueck();
      await s.page.waitForTimeout(200);
      s.alteAntwort = alt;
      s.korb[0].menge = 8;
      await eingelegt(s);
      assert.equal(await s.gesperrt(), true);
      frei();
      await s.frei();
      assert.equal(await s.anzeige(), 'a=8 b=1');
      assert.equal(s.abrufe, 2);
    });

    await fall('Warenkorb-Fenster: zwischendurch etwas eingelegt, beim Oeffnen einmal geprueft', async (s) => {
      s.fenster = true;
      await s.zurueck();
      s.korb[0].menge = 8;
      await eingelegt(s);
      await s.zeigt('a=8 b=1');
      await oeffnen(s);
      await s.frei();
      assert.equal(s.abrufe, 1);
      assert.equal(await s.anzeige(), 'a=8 b=1');
    }, { fenster: true });

    // Pruefung PR 3619: P2-1 bis P2-3 und die kleinen Punkte dazu.
    const schliessen = (s) => s.page.evaluate(() => document.getElementById('fenster').closeDialog());
    await fall('Warenkorb-Fenster, zweimal Zurueck waehrend der erste Abruf laeuft: seine alte Antwort zaehlt nicht', async (s) => {
      const frei = halten(s);
      s.alteAntwort = abschnitt(s.korb, true);
      await s.zurueck();
      await oeffnen(s);
      await s.page.waitForTimeout(200);
      assert.equal(s.abrufe, 1);
      await schliessen(s);
      await s.zurueck(() => { s.korb[0].menge = 8; });
      frei();
      await s.page.waitForTimeout(300);
      await oeffnen(s);
      await s.zeigt('a=8 b=1');
      await s.frei();
      await s.zurKasse();
      await s.inKasse();
      assert.deepEqual(s.kasse, ['a=8 b=1']);
    }, { fenster: true });

    // Nachgestellt: der erste Abruf haengt, der zweite scheitert.
    await fall('Warenkorbseite, zweimal Zurueck, zweiter Abruf scheitert: bleibt gesperrt, nichts Altes zur Kasse', async (s) => {
      let frei;
      const haelt = new Promise((r) => { frei = r; });
      s.antwort = () => (s.abrufe === 1 ? haelt : 'netz');
      s.alteAntwort = abschnitt(s.korb);
      await s.zurueck(undefined, true);
      await s.page.waitForTimeout(200);
      await s.zurueck(() => { s.korb[0].menge = 8; }, true);
      frei();
      await s.page.waitForTimeout(500);
      assert.equal(await s.gesperrt(), true);
      s.antwort = null;
      await s.zurKasse();
      await s.zeigt('a=8 b=1');
      assert.deepEqual(s.kasse, []);
    });

    await fall('Warenkorb-Fenster, Stand nicht zu bekommen: das X schliesst, erneutes Oeffnen holt noch einmal', async (s) => {
      s.antwort = () => 'netz';
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await oeffnen(s);
      await s.page.waitForTimeout(300);
      assert.equal(await s.gesperrt(), true);
      const x = await s.page.locator('#x').boundingBox();
      await s.page.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2);
      await s.page.waitForFunction(() => !document.querySelector('dialog').open);
      s.antwort = null;
      await oeffnen(s);
      await s.zeigt('a=8 b=1');
      await s.frei();
    }, { fenster: true });

    await fall('Warenkorb-Fenster war leer, dann etwas gelegt: Aussehen und Beschriftung wie frisch geladen', async (s) => {
      await s.zurueck(() => { s.korb.push({ key: 'n:9', menge: 7 }); });
      await oeffnen(s);
      await s.zeigt('n=7');
      assert.deepEqual(await s.page.evaluate(() => { const d = document.querySelector('dialog'); return [d.open, d.className, d.getAttribute('aria-labelledby')]; }), [true, '', 'titel']);
    }, { fenster: true, leer: true });

    await fall('Abruf gescheitert, Kunde kommt zur Seite zurueck: ein stiller neuer Versuch', async (s) => {
      s.antwort = () => 'netz';
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await s.page.waitForTimeout(300);
      s.antwort = null;
      const sichtbar = () => s.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await sichtbar();
      await s.zeigt('a=8 b=1');
      await s.frei();
      const abrufe = s.abrufe;
      await sichtbar();
      await s.page.waitForTimeout(200);
      assert.equal(s.abrufe, abrufe, 'mit frischem Stand kein weiterer Abruf');
    });

    await fall('"Zur Kasse" getippt, dann zeichnet ein anderes Skript neuen Inhalt: erst zeigen', async (s) => {
      const frei = halten(s);
      await s.zurueck();
      await s.zurKasse();
      s.korb[0].menge = 8;
      await eingelegt(s);
      frei();
      await s.frei();
      await s.page.waitForTimeout(300);
      assert.deepEqual(s.kasse, []);
      assert.equal(await s.anzeige(), 'a=8 b=1');
    });

    await fall('Rabatt zeichnet nach gescheitertem Abruf neu: die Sperre bleibt sichtbar', async (s) => {
      s.antwort = () => 'netz';
      await s.zurueck(() => { s.korb[0].menge = 8; });
      await s.page.waitForTimeout(300);
      s.antwort = null;
      await s.page.evaluate(async () => { const { DiscountUpdateEvent } = await import('@theme/events'); document.dispatchEvent(new DiscountUpdateEvent({}, 'x')); });
      await s.zeigt('a=8 b=1');
      await s.page.waitForTimeout(100);
      assert.equal(await s.gesperrt(), true);
    });
  });
}
