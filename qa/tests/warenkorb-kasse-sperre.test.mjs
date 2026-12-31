// Messung 24.12.2026: Solange eine Mengenaenderung lief, war "Zur Kasse" stumm
// gesperrt (.cart-items-disabled), jeder Tipp ging verloren. Schon das Verlassen
// des Mengenfelds ohne Aenderung loeste das aus. Gefahren mit den echten Skripten
// und dem echten CSS in Chromium; Warenkorb, Server und Kasse sind Attrappen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test, { after, before } from 'node:test';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const { executablePath } = resolveBrowserExecutable({ playwrightChromium: chromium });
const skip = executablePath ? false : 'kein Chromium vorhanden';
const wurzel = new URL('../../', import.meta.url);
const lies = (datei) => fs.readFileSync(new URL(datei, wurzel), 'utf8');
const css = ['cart-products', 'cart-summary']
  .map((name) => lies(`snippets/${name}.liquid`).match(/{% stylesheet %}([\s\S]*?){% endstylesheet %}/)[1])
  .join('\n');
const importmap = JSON.stringify({
  imports: Object.fromEntries(
    fs.readdirSync(new URL('assets/', wurzel)).filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])
  ),
});

const zeile = ({ key, menge }, i) => `
  <tr class="cart-items__table-row" ref="cartItemRows[]" data-key="${key}"><td>
    <cart-quantity-selector-component class="quantity-selector" data-variant-id="${i + 1}" ref="quantitySelectors[]">
      <button type="button" name="minus" ref="minusButton" on:click="/decreaseQuantity">-</button>
      <input type="number" name="updates[${key}]" value="${menge}" min="1" data-cart-line="${i + 1}"
        ref="quantityInput" on:blur="/setQuantity" on:focus="/selectInputValue">
      <button type="button" name="plus" ref="plusButton" on:click="/increaseQuantity">+</button>
    </cart-quantity-selector-component>
    <button type="button" class="weg" on:click="/onLineItemRemove/${i + 1}">x</button>
    <div class="cart-items__error hidden" ref="cartItemErrorContainer-${i + 1}"><small class="cart-item__error-text" ref="cartItemError-${i + 1}"></small></div>
  </td></tr>`;
const abschnitt = (korb) => `<div id="shopify-section-korb"><cart-items-component data-section-id="korb">
  <span ref="cartItemCount">${korb.length}</span>
  <form action="/cart" id="cart-form" method="post"><table><tbody>${korb.map(zeile).join('')}</tbody></table></form>
  <div class="cart__ctas"><button type="submit" id="checkout" class="cart__checkout-button button" name="checkout" form="cart-form"><span class="button-text">Zur Kasse</span></button></div>
</cart-items-component></div>`;
const fenster = (inhalt) => `<dialog-component id="fenster"><dialog ref="dialog">${inhalt}</dialog></dialog-component>`;
const messung = lies('snippets/tp-funnel-events.liquid').match(/<script>([\s\S]*)<\/script>/)[1];
const seite = (korb, { imFenster, ohneRequestSubmit, ohneBeforeunload }) => `<!doctype html><html><head><meta charset="utf-8"><script type="importmap">${importmap}</script>
  <script>window.Theme={routes:{cart_change_url:'/cart/change',cart_update_url:'/cart/update'}};window.gezaehlt=[];window.Shopify={analytics:{publish:(n)=>gezaehlt.push(n)}};
  ${ohneBeforeunload ? "addEventListener('beforeunload', (e) => e.stopImmediatePropagation());" : ''}
  ${ohneRequestSubmit ? 'delete HTMLFormElement.prototype.requestSubmit;' : ''}</script><script>${messung}</script>
  <style>${css} :root{--animation-speed:.125s;--animation-easing:ease} .hidden{display:none} @keyframes zu{to{opacity:0}} .dialog-closing{animation:zu .2s}</style></head><body>${imFenster ? fenster(abschnitt(korb)) : abschnitt(korb)}
  <a id="link" href="/ziel">Teppiche</a><a id="sprung" href="#oben">Menue</a><form id="suche" action="/ziel"><button>Suchen</button></form>
  <script type="module">import '@theme/component-cart-quantity-selector'; import '@theme/component-cart-items'; import '@theme/dialog';
  ${imFenster ? "document.getElementById('fenster').showDialog();" : ''} window.bereit = true;</script></body></html>`;

let browser;
before(async () => { if (!skip) browser = await chromium.launch({ executablePath }); });
after(async () => { await browser?.close(); });

// antwort(n): undefined = speichern, 'abgelehnt' = 422 mit Meldung, 'netz' = Verbindung bricht ab
async function warenkorb(lauf, { verzug = 700, antwort = () => undefined, zielVerzug = 0, dritteZeile, fremderZugang, ...aufbau } = {}) {
  const korb = [{ key: 'a:1', menge: 2 }, { key: 'b:2', menge: 1 }];
  if (dritteZeile) korb.push({ key: 'c:3', menge: 1 });
  const anfragen = [];
  const kasse = [];
  let gespeichert = 0;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.route('**/*', async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname === '/korb') return route.fulfill({ contentType: 'text/html', body: seite(korb, aufbau) });
      if (pathname === '/ziel') {
        // Langsame Zielseite: Die Antwort auf die Mengenaenderung ist vorher da
        await new Promise((r) => setTimeout(r, zielVerzug));
        return route.fulfill({ contentType: 'text/html', body: '<h2>Ziel</h2>' }).catch(() => {});
      }
      if (pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lies(pathname.slice(1)) });
      if (pathname === '/cart/change') {
        const { id, quantity } = request.postDataJSON();
        const art = antwort(anfragen.push([id, quantity]));
        await new Promise((r) => setTimeout(r, verzug));
        if (art === 'netz') return route.abort().catch(() => {});
        if (art === 'abgelehnt') return route.fulfill({ status: 422, json: { errors: 'Nur 2 verfuegbar' } }).catch(() => {});
        if (fremderZugang && gespeichert === 0) korb.unshift({ key: 'n:9', menge: 4 });
        const i = korb.findIndex((z) => z.key === id);
        if (quantity) korb[i].menge = quantity;
        else korb.splice(i, 1);
        gespeichert++;
        return route.fulfill({ json: { items: [], sections: { korb: abschnitt(korb) } } }).catch(() => {});
      }
      if (pathname === '/cart' && request.method() === 'POST') {
        // In die Kasse geht der gespeicherte Warenkorb, ueberschrieben von mitgeschickten Mengen.
        const felder = { ...Object.fromEntries(korb.map(({ key, menge }) => [`updates[${key}]`, String(menge)])), ...Object.fromEntries(new URLSearchParams(request.postData() ?? '')) };
        kasse.push({ felder, gespeichert });
        return route.fulfill({ contentType: 'text/html', body: '<h1>Kasse</h1>' });
      }
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://korb.test/ziel');
    await page.goto('http://korb.test/korb');
    await page.waitForFunction(() => window.bereit);
    // Echter Mausklick auf die Knopfmitte: page.click wuerde warten, bis der Knopf frei ist.
    const tippKasse = async () => {
      const box = await page.locator('#checkout').boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    const inZeile = (key, was) => page.locator(`[data-key="${key}"] ${was}`);
    const beschaeftigt = () => page.locator('#checkout').getAttribute('aria-busy');
    const inKasse = () => page.waitForSelector('h1');
    await lauf({ page, anfragen, kasse, tippKasse, inZeile, beschaeftigt, inKasse });
  } finally {
    await context.close();
  }
}

test('Mengenfeld verlassen ohne Aenderung: keine Anfrage, keine Sperre', { skip }, () =>
  warenkorb(async ({ page, anfragen, inZeile }) => {
    await inZeile('a:1', 'input').focus();
    await inZeile('a:1', 'input').blur();
    await page.waitForTimeout(450);
    assert.deepEqual(anfragen, []);
    assert.equal(await page.locator('.cart-items-disabled').count(), 0);
  }));

test('Zurueck auf die alte Menge getippt, waehrend die neue noch wartet: die letzte Eingabe gilt', { skip }, () =>
  warenkorb(async ({ page, anfragen, inZeile }) => {
    const feld = inZeile('a:1', 'input');
    await feld.focus();
    // iOS nimmt dem Feld beim Tipp auf Plus den Fokus nicht: Klick ohne Fokuswechsel
    await inZeile('a:1', '[name=plus]').evaluate((b) => b.click());
    await feld.fill('2');
    await feld.blur();
    await page.waitForTimeout(450);
    assert.deepEqual(anfragen.at(-1), ['a:1', 2]);
  }));

for (const ms of [100, 500, 900]) {
  test(`Plus, nach ${ms} ms "Zur Kasse": ein Tipp genuegt, die neue Menge ist vorher gespeichert`, { skip }, () =>
    warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, beschaeftigt, inKasse }) => {
      await inZeile('a:1', '[name=plus]').click();
      await page.waitForTimeout(ms);
      await tippKasse();
      assert.equal(await beschaeftigt(), 'true', 'Ladekreis fehlt');
      assert.equal(kasse.length, 0, 'zu frueh zur Kasse');
      await inKasse();
      assert.deepEqual(anfragen, [['a:1', 3]]);
      assert.equal(kasse.length, 1);
      assert.equal(kasse[0].gespeichert, 1);
      assert.equal(kasse[0].felder['updates[a:1]'], '3');
      assert.ok('checkout' in kasse[0].felder, 'ohne checkout landet der Kunde wieder im Warenkorb');
    }, { verzug: 900 }));
}

test('Entfernen, dann "Zur Kasse": erst wenn der Artikel weg ist, und nur einmal', { skip }, () =>
  warenkorb(async ({ page, kasse, tippKasse, inZeile, inKasse }) => {
    await inZeile('a:1', '.weg').click();
    await page.waitForTimeout(200);
    await tippKasse();
    await tippKasse();
    await inKasse();
    assert.equal(kasse.length, 1);
    assert.equal(kasse[0].gespeichert, 1);
    assert.deepEqual(Object.keys(kasse[0].felder).filter((n) => n.startsWith('updates')), ['updates[b:2]']);
  }));

test('Zwei Zeilen schnell geaendert: Sperre und Kasse warten auf beide Antworten', { skip }, () =>
  warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, beschaeftigt, inKasse }) => {
    await inZeile('a:1', '[name=plus]').click();
    await inZeile('b:2', '[name=plus]').click();
    await page.waitForTimeout(500);
    await tippKasse();
    // Erste Antwort ist da, die zweite Anfrage laeuft noch
    await page.waitForFunction(() => document.querySelector('[data-key="a:1"] input').defaultValue === '3');
    assert.equal(await page.locator('.cart-items-disabled').count(), 1, 'Sperre endet zu frueh');
    assert.equal(await beschaeftigt(), 'true', 'Ladekreis verschwindet nach der ersten Antwort');
    assert.equal(kasse.length, 0);
    await inKasse();
    assert.deepEqual(anfragen, [['a:1', 3], ['b:2', 2]]);
    assert.equal(kasse[0].gespeichert, 2);
    assert.equal(kasse[0].felder['updates[a:1]'], '3');
    assert.equal(kasse[0].felder['updates[b:2]'], '2');
  }));

for (const art of ['abgelehnt', 'netz']) {
  test(`Aenderung scheitert (${art}): nicht von selbst zur Kasse, Knopf wieder frei`, { skip }, () =>
    warenkorb(async ({ page, kasse, tippKasse, inZeile, beschaeftigt, inKasse }) => {
      await inZeile('a:1', '[name=plus]').click();
      await page.waitForTimeout(500);
      await tippKasse();
      assert.equal(await beschaeftigt(), 'true');
      await page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
      await page.waitForTimeout(200);
      assert.equal(kasse.length, 0);
      assert.equal(await beschaeftigt(), null);
      if (art === 'abgelehnt') {
        assert.ok(await page.getByText('Nur 2 verfuegbar').isVisible());
        assert.equal(await inZeile('a:1', 'input').inputValue(), '2');
      }
      await tippKasse();
      await inKasse();
      assert.equal(kasse.length, 1);
    }, { antwort: () => art }));
}

test('Seite verlassen, waehrend der Tipp wartet: kein spaeter Sprung zur Kasse', { skip }, () =>
  warenkorb(async ({ page, kasse, tippKasse, inZeile, beschaeftigt }) => {
    await inZeile('a:1', '[name=plus]').click();
    await page.waitForTimeout(500);
    await tippKasse();
    // Safari legt die Seite in den Speicher und holt sie bei "Zurueck" wieder hervor
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    assert.equal(await beschaeftigt(), null);
    await page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
    await page.waitForTimeout(200);
    assert.equal(kasse.length, 0);
  }));

test('Zurueck aus der Kasse: Knopf ist frei und fuehrt wieder zur Kasse', { skip }, () =>
  warenkorb(async ({ page, kasse, tippKasse, inZeile, beschaeftigt, inKasse }) => {
    await inZeile('a:1', '[name=plus]').click();
    await page.waitForTimeout(500);
    await tippKasse();
    await inKasse();
    await page.goBack();
    await page.waitForFunction(() => window.bereit);
    assert.equal(await beschaeftigt(), null);
    assert.equal(kasse.length, 1);
    await tippKasse();
    await inKasse();
    assert.equal(kasse.length, 2);
    assert.equal(kasse[1].felder['updates[a:1]'], '3');
  }));

test('Menge in Zeile B getippt, Feld behaelt den Fokus, Zeile A speichert noch: B geht mit der neuen Menge', { skip }, () =>
  warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, inKasse }) => {
    // iPhone: Der Tipp auf den Knopf nimmt dem Feld den Fokus nicht
    await page.evaluate(() => document.addEventListener('mousedown', (e) => e.preventDefault()));
    await inZeile('b:2', 'input').focus();
    await inZeile('b:2', 'input').fill('5');
    await inZeile('a:1', '[name=plus]').evaluate((b) => b.click());
    await page.waitForTimeout(450);
    await tippKasse();
    await inKasse();
    assert.deepEqual(anfragen, [['a:1', 3], ['b:2', 5]]);
    assert.equal(kasse[0].gespeichert, 2);
    assert.equal(kasse[0].felder['updates[a:1]'], '3');
    assert.equal(kasse[0].felder['updates[b:2]'], '5');
  }));

for (const wieder of [true, false]) {
  test(`Fenster ${wieder ? 'zu und vor der Antwort wieder auf' : 'schliesst gerade, als die Antwort kommt'}: der Tipp verfaellt`, { skip }, () =>
    warenkorb(async ({ page, kasse, tippKasse, inZeile, beschaeftigt }) => {
      await page.waitForSelector('dialog[open]');
      await inZeile('a:1', '[name=plus]').click();
      await page.waitForTimeout(400);
      await tippKasse();
      assert.equal(await beschaeftigt(), 'true');
      if (wieder) {
        await page.evaluate(async () => { await document.getElementById('fenster').closeDialog(); document.getElementById('fenster').showDialog(); });
        await page.waitForSelector('dialog[open]');
      } else {
        await page.addStyleTag({ content: '.dialog-closing{animation-duration:3s!important}' });
        await page.evaluate(() => { document.getElementById('fenster').closeDialog(); });
      }
      assert.equal(await page.locator('.cart-items-disabled').count(), 1, 'Antwort kam zu frueh fuer diesen Test');
      await page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
      await page.waitForTimeout(200);
      assert.equal(kasse.length, 0);
      assert.equal(await beschaeftigt(), null);
    }, { imFenster: true, verzug: 1200 }));
}

for (const ohneRequestSubmit of [false, true]) {
  test(`Vier Tipps beim Warten zaehlen als ein Kassenklick${ohneRequestSubmit ? ' (Browser ohne requestSubmit)' : ''}`, { skip }, () =>
    warenkorb(async ({ page, kasse, tippKasse, inZeile, inKasse }) => {
      const klicks = [];
      await page.exposeFunction('melden', (name) => { if (name === 'tp_kasse_klick') klicks.push(name); });
      await page.evaluate(() => { window.Shopify.analytics.publish = window.melden; });
      await inZeile('a:1', '[name=plus]').click();
      await page.waitForTimeout(400);
      for (let i = 0; i < 4; i++) await tippKasse();
      await inKasse();
      assert.equal(kasse.length, 1);
      assert.equal(klicks.length, 1);
    }, { ohneRequestSubmit }));
}

// Der Browser schliesst das Fenster selbst, closeDialog() und dialog:close laufen dabei nicht.
const nativ = {
  'dialog.close()': (page) => page.evaluate(() => document.querySelector('dialog').close()),
  'dialog.requestClose()': (page) => page.evaluate(() => {
    const dialog = document.querySelector('dialog');
    if (dialog.requestClose) dialog.requestClose();
    else dialog.close();
  }),
  'Esc mit Fokus auf body': async (page) => {
    await page.evaluate(() => document.activeElement.blur());
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
    await page.keyboard.press('Escape');
  },
};
for (const [weg, schliessen] of Object.entries(nativ)) {
  for (const wieder of [false, true]) {
    test(`Fenster zu per ${weg}${wieder ? ', vor der Antwort wieder auf' : ''}: der Tipp verfaellt`, { skip }, () =>
      warenkorb(async ({ page, kasse, tippKasse, inZeile, beschaeftigt }) => {
        await page.waitForSelector('dialog[open]');
        await inZeile('a:1', '[name=plus]').click();
        await page.waitForTimeout(400);
        await tippKasse();
        assert.equal(await beschaeftigt(), 'true');
        await schliessen(page);
        await page.waitForFunction(() => !document.querySelector('dialog').open);
        if (wieder) {
          await page.evaluate(() => { document.getElementById('fenster').showDialog(); });
          await page.waitForSelector('dialog[open]');
        }
        assert.equal(await page.locator('.cart-items-disabled').count(), 1, 'Antwort kam zu frueh fuer diesen Test');
        await page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
        await page.waitForTimeout(200);
        assert.equal(kasse.length, 0);
        assert.equal(await beschaeftigt(), null);
      }, { imFenster: true, verzug: 1200 }));
  }
}

// ohneBeforeunload: iPhone, dort kommt beforeunload nicht verlaesslich
const weggehen = {
  'Link im Kopf': [(page) => page.click('#link', { noWaitAfter: true }), true],
  'Suche abgeschickt': [(page) => page.click('#suche button', { noWaitAfter: true }), true],
  'Browser-Zurueck': [(page) => page.evaluate(() => { history.back(); }), false],
};
for (const [weg, [gehen, ohneBeforeunload]] of Object.entries(weggehen)) {
  test(`${weg} nach dem Tipp, Antwort kommt vor der neuen Seite: Kunde landet am Ziel, nicht an der Kasse`, { skip }, () =>
    warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile }) => {
      await inZeile('a:1', '[name=plus]').click();
      await page.waitForTimeout(400);
      await tippKasse();
      await gehen(page);
      await page.waitForSelector('h1, h2');
      assert.equal(new URL(page.url()).pathname, '/ziel');
      assert.deepEqual(anfragen, [['a:1', 3]]);
      assert.equal(kasse.length, 0);
    }, { ohneBeforeunload, zielVerzug: 1500 }));
}

test('Sprungmarke oder Menue-Umschalter nach dem Tipp: es geht weiter zur Kasse', { skip }, () =>
  warenkorb(async ({ page, kasse, tippKasse, inZeile, inKasse }) => {
    await inZeile('a:1', '[name=plus]').click();
    await page.waitForTimeout(400);
    await tippKasse();
    await page.click('#sprung', { noWaitAfter: true });
    await inKasse();
    assert.equal(kasse.length, 1);
  }));

test('Plus bei Fokus im Feld, gespeichert, dann "Zur Kasse": keine zweite Anfrage', { skip }, () =>
  warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, inKasse }) => {
    await page.evaluate(() => document.addEventListener('mousedown', (e) => e.preventDefault()));
    await inZeile('a:1', 'input').focus();
    await inZeile('a:1', '[name=plus]').click();
    await page.waitForFunction(() => document.querySelector('[data-key="a:1"] input').defaultValue === '3' && !document.querySelector('.cart-items-disabled'));
    await tippKasse();
    await inKasse();
    assert.deepEqual(anfragen, [['a:1', 3]]);
    assert.equal(kasse[0].felder['updates[a:1]'], '3');
  }));

// Pruefung 24.12.2026: Die Antwort auf Zeile A setzt das Feld von B auf den alten
// Serverstand (1), waehrend B=2 noch laeuft. Beim Verlassen galt diese 1 als Eingabe.
// Der Fokus bleibt in B wie am iPhone.
const ersteAntwort = (page) => page.waitForFunction(() => document.querySelector('[data-key="a:1"] input').defaultValue === '3');
const zweiSchnelle = async (page, inZeile) => {
  await page.evaluate(() => document.addEventListener('mousedown', (e) => e.preventDefault()));
  await inZeile('b:2', 'input').focus();
  await inZeile('a:1', '[name=plus]').click();
  await inZeile('b:2', '[name=plus]').click();
};
for (const fertig of [false, true]) {
  test(`Plus A, Plus B, ${fertig ? '"Fertig" und ' : ''}"Zur Kasse" zwischen den Antworten, Fokus in B: B geht mit 2`, { skip }, () =>
    warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, inKasse }) => {
      await zweiSchnelle(page, inZeile);
      await ersteAntwort(page);
      assert.equal(await inZeile('b:2', 'input').inputValue(), '1', 'Ausgangslage: B ist zurueckgesetzt');
      if (fertig) await inZeile('b:2', 'input').blur();
      await tippKasse();
      await inKasse();
      assert.deepEqual(anfragen, [['a:1', 3], ['b:2', 2]]);
      assert.equal(kasse.length, 1);
      assert.equal(kasse[0].gespeichert, 2);
      assert.equal(kasse[0].felder['updates[b:2]'], '2');
    }));
}

test('Zwischen den Antworten bewusst wieder die alte Menge getippt: die Eingabe gilt', { skip }, () =>
  warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, inKasse }) => {
    await zweiSchnelle(page, inZeile);
    await ersteAntwort(page);
    await inZeile('b:2', 'input').fill('1');
    await tippKasse();
    await inKasse();
    assert.deepEqual(anfragen, [['a:1', 3], ['b:2', 2], ['b:2', 1]]);
    assert.equal(kasse[0].felder['updates[b:2]'], '1');
  }));

test('In B getippt, Antwort auf A ueberschreibt das Feld, dann "Zur Kasse": die Eingabe geht mit', { skip }, () =>
  warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, inKasse }) => {
    await page.evaluate(() => document.addEventListener('mousedown', (e) => e.preventDefault()));
    await inZeile('b:2', 'input').focus();
    await inZeile('a:1', '[name=plus]').click();
    await inZeile('b:2', 'input').fill('5');
    await ersteAntwort(page);
    await tippKasse();
    await inKasse();
    assert.deepEqual(anfragen, [['a:1', 3], ['b:2', 5]]);
    assert.equal(kasse[0].felder['updates[b:2]'], '5');
  }));

// Nachpruefung 24.12.2026: Die Zeilen haben keine id, morph.js ordnet sie nach
// Position zu. Verschieben sie sich, gehoert das Feld danach dem Nachbarartikel.
for (const [fall, was, aufbau, kasseErwartet] of [
  ['A entfernt, Antwort noch waehrend der Animation', '.weg', { verzug: 60 }, { 'updates[c:3]': '1' }],
  ['Artikel aus zweitem Tab steht jetzt vorn, Plus in A', '[name=plus]', { fremderZugang: true, verzug: 300 },
    { 'updates[n:9]': '4', 'updates[a:1]': '3', 'updates[b:2]': '1', 'updates[c:3]': '1' }],
]) {
  test(`In B getippt, dann verschieben sich die Zeilen (${fall}): kein anderer Artikel bekommt die Menge`, { skip }, () =>
    warenkorb(async ({ page, anfragen, kasse, tippKasse, inZeile, inKasse }) => {
      await page.evaluate(() => document.addEventListener('mousedown', (e) => e.preventDefault()));
      await inZeile('b:2', 'input').focus();
      await inZeile('b:2', 'input').fill('5');
      await inZeile('a:1', was).click();
      await page.waitForFunction(() => document.querySelector('.cart-items-disabled'));
      await page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
      await tippKasse();
      await inKasse();
      assert.deepEqual(anfragen, [['a:1', was === '.weg' ? 0 : 3]]);
      assert.equal(kasse.length, 1);
      for (const [feld, menge] of Object.entries(kasseErwartet)) assert.equal(kasse[0].felder[feld], menge, feld);
      assert.ok(!Object.values(kasse[0].felder).includes('5'));
    }, { dritteZeile: true, ...aufbau }));
}
