// Scheitert eine Aenderung im Warenkorb, darf nie etwas anderes zur Kasse gehen, als der
// Kunde sieht. Bis 24.12.2026 verschwand die Zeile, lag aber weiter im Shop und ging mit.
// Echte Skripte und echtes CSS in Chromium und WebKit; Warenkorb, Server und Kasse sind
// Attrappen. Es wird nie von selbst nachgeladen.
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
const MELDUNG = JSON.parse(lies('locales/de.json').replace(/^\/\*[\s\S]*?\*\//, '')).tp_warenkorb.netzfehler_aendern;

const BESTAND = 'Sie können nur 84 Stück in den Warenkorb legen.';

const zeile = ({ key, menge }, i) => `<tr class="cart-items__table-row" ref="cartItemRows[]" data-key="${key}"><td>
  <cart-quantity-selector-component class="quantity-selector" data-variant-id="${i + 1}" ref="quantitySelectors[]">
    <button type="button" name="minus" ref="minusButton" on:click="/decreaseQuantity">-</button>
    <input type="number" name="updates[${key}]" value="${menge}" min="1" data-cart-line="${i + 1}" ref="quantityInput" on:blur="/setQuantity" on:focus="/selectInputValue">
    <button type="button" name="plus" ref="plusButton" on:click="/increaseQuantity">+</button>
  </cart-quantity-selector-component>
  <button type="button" class="weg cart-items__remove" on:click="/onLineItemRemove/${i + 1}">x</button></td>
  <td class="cart-items__error hidden" ref="cartItemErrorContainer-${i + 1}"><div class="cart-item__error" role="alert"><small class="cart-item__error-text" ref="cartItemError-${i + 1}"></small></div></td></tr>`;
const summe = (korb) => korb.reduce((s, z) => s + z.menge * 10, 0);
const inhalt = (korb, fenster) => `<cart-items-component data-section-id="korb" ${fenster ? 'data-drawer' : ''}>
  ${fenster && korb.length ? '<h2 class="cart-drawer__heading" tabindex="-1">Warenkorb</h2>' : ''}
  <span ref="cartItemCount">${korb.length}</span>
  ${korb.length ? `<form action="/cart" id="cart-form" method="post"><table><tbody>
  ${korb.map(zeile).join('\n')}
  </tbody></table></form><b id="summe">${summe(korb)}</b>
  <div class="cart__ctas"><button type="submit" id="checkout" class="cart__checkout-button button" name="checkout" form="cart-form">Zur Kasse</button></div>` : '<p class="leer">Leer</p>'}
</cart-items-component>`;
// Fenster wie in snippets/header-actions.liquid: Der Schluessel sitzt innerhalb des dialog.
const abschnitt = (korb, fenster) => `<div id="shopify-section-korb">${fenster
  ? `<dialog open><div data-hydration-key="cart-drawer-inner">${inhalt(korb, true)}</div></dialog>`
  : inhalt(korb)}</div>`;
const seite = (korb, fenster, kurzeFrist) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap">${importmap}</script><script>
window.Theme={routes:{cart_url:'/korb',cart_change_url:'/cart/change',cart_update_url:'/cart/update'},translations:{tp_warenkorb_netzfehler_aendern:${JSON.stringify(MELDUNG)}}};window.Shopify={};
${kurzeFrist ? 'const frist=AbortSignal.timeout;AbortSignal.timeout=()=>frist.call(AbortSignal,1500); // statt 20 s' : ''}
</script><style>${css} :root{--animation-speed:.125s;--animation-easing:ease} .hidden{display:none}</style></head><body>${abschnitt(korb, fenster)}
<template id="empty-cart-template"><p class="leer">Leer</p></template>
<script type="module">import '@theme/component-cart-quantity-selector';import '@theme/component-cart-items';window.bereit=true;</script></body></html>`;

const pfad = (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })();
const BROWSER = [
  ['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath],
  ['WebKit', webkit, pfad],
];

for (const [name, typ, executablePath] of BROWSER) {
  test(`Warenkorb nach gescheiterter Aenderung (${name})`, { skip: executablePath ? false : 'Browser nicht vorhanden', concurrency: 3 }, async (t) => {
    const browser = await typ.launch({ executablePath });
    t.after(() => browser.close());

    // Drei Faelle zugleich: Sie warten fast nur, und die Safari-Pruefung auf GitHub endet nach 7 Minuten.
    const faelle = [];
    // antworten: je Anfrage { art, ms }. art: netz (nicht gespeichert), verloren (gespeichert,
    // Antwort kommt nie an), ohneAbschnitt (gespeichert, aber nichts zum Zeichnen), haengt (gespeichert, keine Antwort bis zur Frist), 500,
    // bestand (422, uebernommen wird die Hoechstmenge 84), sonst Erfolg.
    const fall = (titel, antworten, ablauf, { korb: start = [2, 1, 1], fenster = false, ohneLeerlauf = false } = {}) => faelle.push(t.test(titel, async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
      try {
        const page = await context.newPage();
        if (ohneLeerlauf) await page.addInitScript(() => { window.requestIdleCallback = () => 0; });
        page.setDefaultTimeout(6000);
        const korb = start.map((menge, i) => ({ key: `${'abc'[i]}:${i + 1}`, menge }));
        // Nur wo die Frist geprueft wird: Unter Last laufen sonst auch normale Antworten hinein.
        const kurzeFrist = antworten.some(({ art }) => art === 'haengt');
        const s = { page, korb, anfragen: [], kasse: [], seiten: 0, abrufe: 0 };
        await context.route('**/*', async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.searchParams.has('section_id')) {
            s.abrufe++;
            if (s.abrufScheitert) return route.abort().catch(() => {});
            await new Promise((r) => setTimeout(r, s.abrufMs ?? 0));
            return route.fulfill({ contentType: 'text/html; charset=utf-8', body: abschnitt(korb, fenster) }).catch(() => {});
          }
          if (url.pathname === '/korb') { s.seiten++; return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite(korb, fenster, kurzeFrist) }); }
          if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lies(url.pathname.slice(1)) });
          if (url.pathname === '/cart/change') {
            const { id, quantity } = request.postDataJSON();
            const { art, ms = 100 } = antworten[s.anfragen.push(`${id[0]}=${quantity}`) - 1] ?? {};
            await new Promise((r) => setTimeout(r, ms));
            if (art === 'netz') return route.abort().catch(() => {});
            if (art === '500') return route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>500</h1>' }).catch(() => {});
            const i = korb.findIndex((z) => z.key === id);
            if (art === 'bestand') {
              korb[i].menge = 84;
              return route.fulfill({ status: 422, json: { status: 422, errors: BESTAND } }).catch(() => {});
            }
            if (quantity) korb[i].menge = quantity; else korb.splice(i, 1);
            if (art === 'verloren') return route.abort().catch(() => {});
            if (art === 'haengt') return undefined;
            if (art === 'ohneAbschnitt') return route.fulfill({ json: { items: [], sections: { korb: null } } }).catch(() => {});
            return route.fulfill({ json: { items: [], sections: { korb: abschnitt(korb, fenster) } } }).catch(() => {});
          }
          if (url.pathname === '/cart' && request.method() === 'POST') {
            // In die Kasse geht der gespeicherte Warenkorb, ueberschrieben von mitgeschickten Mengen.
            const mit = new URLSearchParams(request.postData() ?? '');
            s.kasse.push(korb.map(({ key, menge }) => `${key[0]}=${mit.get(`updates[${key}]`) ?? menge}`).join(' '));
            return route.fulfill({ contentType: 'text/html', body: '<h1>Kasse</h1>' });
          }
          return route.fulfill({ status: 404, body: '' });
        });
        await page.goto('http://korb.test/korb');
        await page.waitForFunction(() => window.bereit);
        // Suchen und klicken in einem Zug: In zwei Schritten kann die Liste dazwischen neu
        // gezeichnet werden, dann trifft der Klick die falsche Zeile.
        const knopf = async (key, sel) => {
          const auswahl = `[data-key^="${key}:"] ${sel}`;
          await page.waitForFunction((q) => document.querySelector(q), auswahl);
          await page.evaluate((q) => document.querySelector(q).click(), auswahl);
        };
        s.plus = (key) => knopf(key, '[name=plus]');
        s.weg = (key) => knopf(key, '.weg');
        s.unterwegs = async () => { for (let i = 0; !s.anfragen.length && i < 200; i++) await page.waitForTimeout(10); };
        s.zurueck = () => page.evaluate(() => {
          window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        });
        // Alle Antworten da, dazu die Animation (0,4 s) abwarten. Nicht auf das Erscheinen der
        // Sperre warten: Auf einem langsamen Rechner ist sie hier schon wieder weg.
        s.ruhe = async (n) => {
          for (let i = 0; s.anfragen.length < n && i < 60; i++) await page.waitForTimeout(50);
          await page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
          await page.waitForTimeout(600);
          assert.equal(s.anfragen.length, n, 'nie erneut gesendet');
          assert.equal(s.abrufe, 0, 'nie von selbst nachgeladen');
          assert.equal(s.seiten, 1);
        };
        // Sichtbare Zeilen mit Menge, Summe und Meldung
        s.sieht = () => page.evaluate((text) => [...document.querySelectorAll('[data-key]')].filter((r) => r.getBoundingClientRect().height > 20)
          .map((r) => `${r.dataset.key[0]}=${r.querySelector('input').value}${r.querySelector('.cart-items__error').checkVisibility() && r.querySelector('.cart-item__error-text').textContent === text ? '!' : ''}`)
          .join(' ') + ` Summe ${document.querySelector('#summe')?.textContent ?? '-'}`, MELDUNG);
        s.zurKasse = async () => {
          const knopfKasse = page.locator('#checkout');
          await knopfKasse.scrollIntoViewIfNeeded();
          const b = await knopfKasse.boundingBox();
          await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        };
        s.inKasse = async (soll) => { await s.zurKasse(); await page.waitForSelector('h1'); assert.deepEqual(s.kasse, [soll]); };
        // Entfernen ohne Antwort: Der erste Tipp zeigt den echten Warenkorb, erst der zweite geht weiter.
        s.erstZeigen = async (soll) => {
          const geladen = page.waitForEvent('domcontentloaded');
          await s.zurKasse();
          await geladen;
          await page.waitForFunction(() => window.bereit);
          assert.deepEqual(s.kasse, []);
          assert.equal(await s.sieht(), soll);
        };
        await ablauf(s);
      } finally { await context.close(); }
    }));

    for (const art of ['netz', '500']) {
      fall(`Entfernen scheitert (${art}): Zeile und Meldung da, zur Kasse geht, was zu sehen ist`, [{ art }], async (s) => {
        await s.weg('a');
        await s.ruhe(1);
        assert.equal(await s.sieht(), 'a=2! b=1 c=1 Summe 40');
        await s.erstZeigen('a=2 b=1 c=1 Summe 40');
        await s.inKasse('a=2 b=1 c=1');
      });
      fall(`Plus scheitert (${art}): alte Menge zur alten Summe, Meldung, genau die geht zur Kasse`, [{ art }], async (s) => {
        await s.plus('b');
        await s.ruhe(1);
        assert.equal(await s.sieht(), 'a=2 b=1! c=1 Summe 40');
        assert.equal(await s.page.locator('[data-key="b:2"] [name=minus]').isDisabled(), true, 'Minus bei Menge 1');
        await s.inKasse('a=2 b=1 c=1');
      });
    }

    fall('Antwort langsamer als die Animation: ausgeblendete Zeile kommt an ihren Platz zurueck', [{ art: 'netz', ms: 900 }], async (s) => {
      await s.weg('b');
      await s.page.waitForFunction(() => !document.querySelector('[data-key="b:2"]'));
      await s.ruhe(1);
      assert.equal(await s.sieht(), 'a=2 b=1! c=1 Summe 40');
    });

    fall('Entfernen gespeichert, Antwort verloren: die Kasse bekommt nie eine Zeile, die es nicht mehr gibt', [{ art: 'verloren' }], async (s) => {
      await s.weg('a');
      await s.ruhe(1);
      assert.equal(await s.sieht(), 'a=2! b=1 c=1 Summe 40');
      await s.erstZeigen('b=1 c=1 Summe 20');
      await s.inKasse('b=1 c=1');
    });

    fall('Plus gespeichert, Antwort verloren: es gilt die angezeigte Menge', [{ art: 'verloren' }], async (s) => {
      await s.plus('a');
      await s.ruhe(1);
      assert.equal(await s.sieht(), 'a=2! b=1 c=1 Summe 40');
      await s.inKasse('a=2 b=1 c=1');
    });

    fall('Keine Antwort bis zur Frist: Stand zurueck, keine Behauptung, erst der echte Warenkorb', [{ art: 'haengt' }], async (s) => {
      await s.weg('a');
      await s.ruhe(1);
      assert.equal(await s.sieht(), 'a=2 b=1 c=1 Summe 40');
      await s.erstZeigen('b=1 c=1 Summe 20');
    });

    for (const [art, soll] of [['netz', 'a=2 b=1 c=1'], ['verloren', 'b=1 c=1']]) {
      fall(`Entfernen scheitert (${art}) erst nach der Rueckkehr per Browser-Zurueck: ein Abruf, der frische Stand gilt`, [{ art, ms: 500 }], async (s) => {
        await s.page.evaluate(() => {
          window.gemeldet = false;
          new MutationObserver(() => { window.gemeldet ||= !!document.querySelector('.cart-items__error:not(.hidden)'); })
            .observe(document.body, { subtree: true, attributes: true, childList: true });
        });
        await s.weg('a');
        await s.unterwegs();
        await s.zurueck();
        await s.page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
        await s.page.waitForTimeout(600);
        assert.equal(s.abrufe, 1);
        assert.equal(await s.sieht(), `${soll} Summe ${soll.includes('a') ? 40 : 20}`);
        assert.equal(await s.page.evaluate(() => window.gemeldet), false, 'keine Meldung, die gleich wieder verschwindet');
        await s.inKasse(soll);
      });
    }

    for (const ms of [60, 900]) {
      fall(`Entfernen gelingt nach ${ms} ms, aber die Antwort bringt den Abschnitt nicht mit: nichts Unsichtbares zur Kasse`, [{ art: 'ohneAbschnitt', ms }], async (s) => {
        await s.weg('a');
        await s.ruhe(1);
        assert.equal(await s.sieht(), 'b=1 c=1 Summe 40');
        assert.equal(await s.page.locator('[data-key="a:1"]').count(), 0, 'Zeile steckt noch im Formular');
        await s.erstZeigen('b=1 c=1 Summe 20');
        await s.inKasse('b=1 c=1');
      });
    }

    fall('Etwas anderes zeichnet den Warenkorb neu, bevor das Entfernen scheitert: Zeile nicht doppelt', [{ art: 'netz', ms: 1200 }], async (s) => {
      await s.weg('a');
      await s.page.waitForFunction(() => !document.querySelector('[data-key="a:1"]'));
      await s.page.evaluate((korb) => document.dispatchEvent(new CustomEvent('cart:update', { bubbles: true, detail: { resource: {}, sourceId: 'x', data: { itemCount: 3, sections: { korb } } } })), abschnitt(s.korb));
      await s.page.waitForSelector('.cart-items__error:not(.hidden)');
      await s.page.waitForTimeout(300);
      assert.equal(await s.sieht(), 'a=2! b=1 c=1 Summe 40');
    });

    fall('Entfernen waehrend des Neu-Holens nach Browser-Zurueck, dann scheitert es: Zeile nicht doppelt', [{ art: 'netz', ms: 300 }], async (s) => {
      s.abrufMs = 900;
      await s.zurueck();
      await s.weg('a');
      await s.page.waitForFunction(() => !document.querySelector('[data-key="a:1"]'));
      for (let i = 0; !s.anfragen.length && i < 300; i++) await s.page.waitForTimeout(10);
      await s.page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
      await s.page.waitForTimeout(300);
      assert.equal(s.abrufe, 1);
      assert.equal(await s.sieht(), 'a=2! b=1 c=1 Summe 40');
    });

    fall('Plus gespeichert, Antwort verloren, die naechste Antwort zeigt die neue Menge: keine falsche Meldung', [{ art: 'verloren' }], async (s) => {
      await s.plus('a');
      await s.plus('b');
      await s.ruhe(2);
      assert.equal(await s.sieht(), 'a=3 b=2 c=1 Summe 60');
      await s.inKasse('a=3 b=2 c=1');
    });

    fall('Zweiter Versuch gelingt: Meldung weg, ein Tipp genuegt bis zur Kasse', [{ art: 'netz' }], async (s) => {
      await s.weg('a');
      await s.ruhe(1);
      await s.weg('a');
      await s.ruhe(2);
      assert.equal(await s.sieht(), 'b=1 c=1 Summe 20');
      await s.inKasse('b=1 c=1');
    });

    fall('Zwei schnelle Aenderungen, die erste scheitert: ihre Meldung uebersteht die zweite Antwort', [{ art: 'netz', ms: 900 }], async (s) => {
      // In einem Zug: Zwischen zwei Aufrufen kann auf einem langsamen Rechner die erste Antwort kommen.
      await s.page.evaluate(() => { for (const key of 'ab') document.querySelector(`[data-key^="${key}:"] [name=plus]`).click(); });
      await s.ruhe(2);
      assert.equal(await s.sieht(), 'a=2! b=2 c=1 Summe 50');
      await s.inKasse('a=2 b=2 c=1');
    });

    fall('Antwort auf Plus kommt, waehrend eine andere Zeile verschwindet, deren Entfernen scheitert: keine fehlt, keine doppelt', [{ ms: 500 }, { art: 'netz', ms: 900 }], async (s) => {
      await s.plus('b');
      await s.unterwegs();
      await s.weg('a');
      await s.ruhe(2);
      assert.equal(await s.sieht(), 'a=2! b=2 c=1 Summe 50');
    });

    fall('dieselbe Lage, Zeile beim Eintreffen noch in der Animation', [{ ms: 200 }, { art: 'netz', ms: 900 }], async (s) => {
      await s.plus('b');
      await s.unterwegs();
      await s.weg('a');
      await s.ruhe(2);
      assert.equal(await s.sieht(), 'a=2! b=2 c=1 Summe 50');
    });

    fall('Entfernen gelingt schnell: Die naechste Zeile bleibt stehen', [{ ms: 60 }], async (s) => {
      await s.weg('a');
      await s.ruhe(1);
      assert.equal(await s.sieht(), 'b=1 c=1 Summe 20');
      await s.inKasse('b=1 c=1');
    });

    // Issue 2996 (24.12.2026): Die Antwort kam waehrend der Animation, das Neuzeichnen machte aus
    // der verschwindenden Zeile die naechste, und die wurde dann geloescht.
    for (const fenster of [false, true]) {
      for (const ms of [0, 150, 250, 330]) {
        fall(`Entfernen gelingt nach ${ms} ms, mitten in der Animation (${fenster ? 'Fenster' : 'Seite'}): genau eine Zeile geht`, [{ ms }], async (s) => {
          await s.weg('a');
          await s.ruhe(1);
          assert.equal(await s.sieht(), 'b=1 c=1 Summe 20');
          assert.equal(await s.page.locator('[data-key]').count(), 2);
        }, { fenster });
      }
    }

    fall('Zwei Zeilen kurz nacheinander entfernt, beide Antworten waehrend der Animation: die dritte bleibt', [{ ms: 100 }, { ms: 100 }], async (s) => {
      await s.weg('a');
      await s.weg('b');
      await s.ruhe(2);
      assert.equal(await s.sieht(), 'c=1 Summe 10');
    });

    for (const fenster of [false, true]) {
      fall(`Seite noch beschaeftigt (kein Leerlauf), a entfernt, dann c (${fenster ? 'Fenster' : 'Seite'}): b bleibt`, [{ ms: 900 }, { ms: 100 }], async (s) => {
        await s.weg('a');
        await s.ruhe(1);
        await s.weg('c');
        await s.ruhe(2);
        assert.deepEqual(s.anfragen, ['a=0', 'c=0']);
        assert.equal(await s.sieht(), 'b=1 Summe 10');
      }, { fenster, ohneLeerlauf: true });
    }

    for (const fenster of [false, true]) {
      const wo = fenster ? 'Fenster' : 'Seite';
      fall(`Letzter Artikel, Entfernen scheitert (${wo}): kein leerer Warenkorb`, [{ art: 'netz', ms: 700 }], async (s) => {
        await s.weg('a');
        await s.page.waitForSelector('cart-items-component .leer');
        await s.ruhe(1);
        assert.equal(await s.sieht(), 'a=2! Summe 20');
        await s.erstZeigen('a=2 Summe 20');
        await s.inKasse('a=2');
      }, { korb: [2], fenster });

      fall(`Letzter Artikel, vorher noch Plus unterwegs (${wo}): es gilt der gezeichnete Stand`, [{ ms: 500 }, { art: 'netz', ms: 700 }], async (s) => {
        await s.plus('a');
        await s.unterwegs();
        await s.weg('a');
        await s.ruhe(2);
        assert.equal(await s.sieht(), 'a=3! Summe 30');
      }, { korb: [2], fenster });
    }

    // Fokus nach "Entfernen" im Fenster: bisher fiel er auf die Seite dahinter.
    const fokus = (s) => s.page.evaluate(() => {
      const e = document.activeElement;
      return e.matches('.cart-items__remove') ? `Entfernen ${e.closest('[data-key]').dataset.key[0]}` : e.matches('.cart-drawer__heading') ? 'Überschrift' : e.tagName;
    });
    const perTaste = async (s, key) => {
      await s.page.locator(`[data-key^="${key}:"] .cart-items__remove`).focus();
      await s.page.keyboard.press('Enter');
    };
    for (const [ms, wann] of [[60, 'waehrend der Animation'], [900, 'nach der Animation']]) {
      for (const [key, ziel] of [['a', 'Entfernen b'], ['b', 'Entfernen c'], ['c', 'Überschrift']]) {
        fall(`Fenster, ${key} per Taste entfernt, Antwort ${wann}: Fokus auf "${ziel}"`, [{ ms }], async (s) => {
          await perTaste(s, key);
          await s.ruhe(1);
          assert.equal(await fokus(s), ziel);
        }, { fenster: true });
      }
    }

    // Pruefung PR 3673: Mit dem Fokus auf dem naechsten Knopf leerte gehaltenes Enter den Warenkorb.
    for (const [taste, titel] of [['Enter', 'Enter'], ['Space', 'Leertaste']]) {
      for (const ms of [60, 900]) {
        fall(`Fenster, ${titel} auf Entfernen gehalten (Antwort nach ${ms} ms): nur diese Zeile geht, bewusst noch einmal auch die naechste`, [{ ms }, { ms: 100 }], async (s) => {
          await s.page.locator('[data-key^="a:"] .cart-items__remove').focus();
          // Wiederholtes down ohne up meldet Playwright als event.repeat
          for (let i = 0; i < 45; i++) { await s.page.keyboard.down(taste); await s.page.waitForTimeout(30); }
          await s.page.keyboard.up(taste);
          await s.ruhe(1);
          assert.deepEqual(s.anfragen, ['a=0']);
          assert.equal(await s.sieht(), 'b=1 c=1 Summe 20');
          assert.equal(await fokus(s), 'Entfernen b');
          await s.page.keyboard.press(taste);
          await s.ruhe(2);
          assert.deepEqual(s.anfragen, ['a=0', 'b=0']);
          assert.equal(await s.sieht(), 'c=1 Summe 10');
        }, { fenster: true });
      }
    }

    fall('Fenster, Fokus inzwischen in einem Mengenfeld: er wird nicht weggeholt', [{ ms: 900 }], async (s) => {
      await perTaste(s, 'a');
      await s.page.locator('[data-key^="c:"] input').focus();
      await s.page.waitForFunction(() => !document.querySelector('[data-key^="a:"]'));
      assert.equal(await fokus(s), 'INPUT');
      await s.ruhe(1);
      assert.doesNotMatch(await fokus(s), /Entfernen|Überschrift/);
    }, { fenster: true });

    fall('Fenster, naechste Zeile ohne sichtbaren Entfernen-Knopf (Servicezeile): die uebernaechste', [{ ms: 900 }], async (s) => {
      await s.page.locator('[data-key^="b:"] .cart-items__remove').evaluate((b) => { b.hidden = true; });
      await perTaste(s, 'a');
      await s.page.waitForFunction(() => !document.querySelector('[data-key^="a:"]'));
      assert.equal(await fokus(s), 'Entfernen c');
    }, { fenster: true });

    // Live belegt am 29.12.2026: 250 getippt, Meldung nannte 84, Feld und Summe zeigten 1,
    // und "Zur Kasse" schickte diese 1.
    const viel = async (s) => {
      await s.page.locator('[data-key^="a:"] input').fill('250');
      await s.page.locator('[data-key^="a:"] input').blur();
    };
    const grund = (s) => s.page.evaluate(() => [...document.querySelectorAll('.cart-items__error:not(.hidden)')]
      .map((e) => `${e.closest('[data-key]').dataset.key[0]}: ${e.textContent.trim()}`));
    for (const fenster of [false, true]) {
      fall(`Menge ueber Bestand (${fenster ? 'Fenster' : 'Seite'}): Hoechstmenge in Feld und Summe, Grund steht da, zur Kasse geht das Gezeigte`, [{ art: 'bestand' }], async (s) => {
        await viel(s);
        await s.page.waitForFunction(() => document.querySelector('#summe').textContent === '850');
        await s.page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
        assert.equal(await s.sieht(), 'a=84 b=1 Summe 850');
        assert.deepEqual(await grund(s), [`a: ${BESTAND}`]);
        assert.equal(s.abrufe, 1);
        await s.inKasse('a=84 b=1');
      }, { korb: [1, 1], fenster });
    }

    fall('Menge ueber Bestand, frischer Stand nicht zu bekommen: Grund steht da, nichts Altes zur Kasse', [{ art: 'bestand' }], async (s) => {
      s.abrufScheitert = true;
      await viel(s);
      await s.page.waitForFunction(() => document.querySelector('.cart-items__error:not(.hidden)'));
      assert.deepEqual(await grund(s), [`a: ${BESTAND}`]);
      await s.erstZeigen('a=84 b=1 Summe 850');
      await s.inKasse('a=84 b=1');
    }, { korb: [1, 1] });

    fall('Seite noch beschaeftigt, a entfernt, dann kommt n dazu: Entfernen von c trifft c', [{ ms: 900 }, { ms: 100 }], async (s) => {
      await s.weg('a');
      await s.ruhe(1);
      s.korb.unshift({ key: 'n:9', menge: 1 });
      await s.page.evaluate((html) => document.dispatchEvent(new CustomEvent('cart:update', { bubbles: true, detail: { resource: {}, sourceId: 'x', data: { itemCount: 3, sections: { korb: html } } } })), abschnitt(s.korb));
      await s.weg('c');
      await s.ruhe(2);
      assert.deepEqual(s.anfragen, ['a=0', 'c=0']);
    }, { ohneLeerlauf: true });

    fall('"Zur Kasse" getippt, waehrend das Entfernen laeuft und scheitert: nicht von selbst weiter', [{ art: 'netz', ms: 700 }], async (s) => {
      await s.weg('a');
      await s.page.waitForTimeout(100);
      await s.zurKasse();
      await s.ruhe(1);
      assert.equal(await s.page.locator('#checkout').getAttribute('aria-busy'), null);
      assert.deepEqual(s.kasse, []);
      assert.equal(await s.sieht(), 'a=2! b=1 c=1 Summe 40');
    });
    await Promise.all(faelle);
  });
}
