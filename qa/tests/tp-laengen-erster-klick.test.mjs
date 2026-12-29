// Laeufer und Treppenkante nach Mass: Der erste Klick auf "In den Warenkorb" zaehlt auch,
// wenn der Kunde direkt aus dem Laengen- oder Anzahlfeld kommt. change am Feld faellt
// zwischen Druecken und Loslassen; schrieb der Rechner dabei die Knopfschrift neu, meldete
// Safari (WebKit) keinen Klick und der Kauf blieb aus (gemessen 24.12.2026).
// Echter Block (Liquid), echtes Asset. Chromium zeigt den Fehler nicht, deshalb prueft
// der Test dort die Ursache (kein Neuschreiben zwischen mousedown und mouseup) und den
// Klick selbst in WebKit, wo es installiert ist.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lesen = (pfad) => fs.readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const BASIS = 'http://tp.test';
const chromiumPfad = resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath;
const webkitPfad = (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })();

const engine = new Liquid({ templates: { 'tp-aktion-service': '0', 'tp-rabatt-sichtbar': '', 'tp-step-heading': '{{ label }}', 'tp-widerruf-massanfertigung': '' } });
engine.registerFilter('json', (v) => JSON.stringify(v ?? null));
engine.registerFilter('money', (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`);
engine.registerFilter('asset_url', (v) => `/assets/${v}`);
engine.registerFilter('stylesheet_tag', () => '');
const BLOCK = ['doc', 'stylesheet', 'schema'].reduce((t, tag) => t.replace(new RegExp(`{%-?\\s*${tag}\\s*-?%}[\\s\\S]*?{%-?\\s*end${tag}\\s*-?%}`, 'g'), ''),
  lesen('blocks/tp-laengen-zuschnitt.liquid'));

const werte = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));
const service = (id, price, rest = {}) => ({ selected_or_first_available_variant: { id, price, available: true }, variants: [], metafields: { service: {} }, ...rest });
function html(settings, produkt, variante) {
  const v = { available: true, compare_at_price: null, ...variante, metafields: { service: werte(variante.service || {}) } };
  const product = { id: 2, tags: [], variants: [v], selected_or_first_available_variant: v, ...produkt,
    metafields: { service: werte(produkt.service), custom: werte({ preis_pro_001_lfm: true }) } };
  const block = engine.parseAndRenderSync(BLOCK, { block: { id: 'x', settings }, product, settings: {}, routes: { cart_url: '/cart' }, pages: {} });
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${block}</body></html>`;
}
const LAEUFER = html({
  modus: 'laeufer', max_stueck: 20, titel_masse: 'Länge und Anzahl', label_laenge: 'Länge', pauschale_produkt: service(600, 1499),
  einfass_produkt: service(501, 1053, { variants: [{ id: 501, price: 1053, available: true, option1: '80 cm', option2: 'Baumwollband' }], metafields: { service: werte({ bandfarben: { Baumwollband: ['Mohn', 'Natur'] } }) } }),
}, { title: 'Läufer Test', options_with_values: [{ name: 'Breite' }], service: { max_laenge_cm: 1000, min_seite_cm: 50 } }, { id: 21, price: 25, title: '80 cm', options: ['80 cm'] });
const KANTE = html({ stangen: true, min_gesamt_cm: 300, max_stueck: 50, titel_masse: 'Stange oder Zuschnitt', label_laenge: 'Länge' },
  { title: 'Treppenkante Test', options_with_values: [{ name: 'Farbe' }], service: { max_laenge_cm: 270, min_seite_cm: 20, bohrung: ['gebohrt'] } },
  { id: 11, price: 10, title: 'Silber', options: ['Silber'], service: { stange_cm: 270 } });

// Endet der Browser waehrend newPage(), antwortet Playwright nie (gemessen 25.12.2026). Ohne Obergrenze
// haengt dann der ganze Lauf statt rot zu werden. Normal unter 2 s, unter Volllast wenige Sekunden.
const LAUF_MS = 90_000;
const mitFrist = (vorgang, ms) => {
  let uhr;
  return Promise.race([vorgang, new Promise((_, fehler) => { uhr = setTimeout(() => fehler(new Error(`Test nach ${ms / 1000} s nicht fertig`)), ms); })]).finally(() => clearTimeout(uhr));
};

async function mitSeite(browserTyp, executablePath, body, pruefung, { laufMs = LAUF_MS } = {}) {
  const browser = await browserTyp.launch({ executablePath });
  try { return await mitFrist(aufSeite(browser, body, pruefung), laufMs); } finally { await browser.close(); }
}

async function aufSeite(browser, body, pruefung) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const gesendet = [];
  await page.route(`${BASIS}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/p') return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
    if (pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'application/javascript', body: lesen(pathname.slice(1)) });
    if (pathname === '/cart/add.js') { gesendet.push(JSON.parse(route.request().postData())); return route.fulfill({ contentType: 'application/json', body: '{"id":1}' }); }
    return route.fulfill({ contentType: 'application/json', body: '{"items":[]}' });
  });
  await page.goto(`${BASIS}/p`);
  // Wie ein Kunde: ins Feld tippen, Wert schreiben, Feld nicht verlassen.
  const tippen = async (feld, wert) => {
    await page.locator(feld).click();
    await page.evaluate(() => document.activeElement.select());
    await page.keyboard.type(wert);
  };
  return await pruefung({ page, gesendet, tippen, knopf: page.locator('[data-cta]') });
}

const WEGE = [
  ['Laeufer, Laenge zuletzt', LAEUFER, async (s) => {
    await s.page.locator('[data-kacheln="einfassung"] label').first().click();
    await s.page.locator('[data-kacheln="bandfarbe"] label').first().click();
    await s.tippen('[data-laenge]', '300');
  }, (k) => k.items.find((z) => z.id === 21).quantity, 300],
  // Kommawert: gilt schon beim Tippen aufgerundet, sonst waere der Knopf noch gesperrt.
  ['Laeufer, Laenge 300.5 zuletzt', LAEUFER, async (s) => {
    await s.page.locator('[data-kacheln="einfassung"] label').first().click();
    await s.page.locator('[data-kacheln="bandfarbe"] label').first().click();
    await s.tippen('[data-laenge]', '300.5');
    assert.equal(await s.knopf.isEnabled(), true, 'Knopf ist schon beim Tippen frei');
  }, (k) => k.items.find((z) => z.id === 21).quantity, 301],
  ['Treppenkante, Anzahl zuletzt', KANTE, async (s) => {
    await s.page.locator('[data-art-feld] label').nth(1).click();
    await s.tippen('[data-laenge]', '100');
    await s.tippen('[data-anzahl]', '4');
  }, (k) => k.quantity, 400],
];

for (const [name, body, vorher, menge, soll] of WEGE) {
  test(`${name}: Druecken auf den Kaufknopf schreibt Knopf und Preis nicht neu`, { skip: chromiumPfad ? false : 'kein Chromium vorhanden' }, async () => {
    await mitSeite(chromium, chromiumPfad, body, async (s) => {
      await vorher(s);
      await s.knopf.scrollIntoViewIfNeeded();
      const k = await s.knopf.boundingBox();
      await s.page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
      await s.page.evaluate(() => {
        window.ablauf = [];
        const m = new MutationObserver((liste) => liste.forEach((x) => window.ablauf.push(x.target.matches?.('[data-cta]') ? 'Knopf' : 'Preis')));
        for (const wahl of ['[data-cta]', '[data-rechnung]']) m.observe(document.querySelector(wahl), { childList: true, characterData: true, subtree: true });
        document.addEventListener('change', () => window.ablauf.push('change'), true);
      });
      await s.page.mouse.down();
      assert.deepEqual(await s.page.evaluate(() => window.ablauf), ['change']);
      await s.page.mouse.up();
      await s.page.locator('[data-cta].is-done').waitFor();
      assert.equal(s.gesendet.length, 1);
      assert.equal(menge(s.gesendet[0]), soll);
    });
  });

  test(`${name}: der erste Klick legt in den Warenkorb (WebKit)`, { skip: webkitPfad ? false : 'kein WebKit vorhanden' }, async () => {
    await mitSeite(webkit, webkitPfad, body, async (s) => {
      await vorher(s);
      await s.knopf.click();
      await s.page.waitForTimeout(300);
      assert.equal(s.gesendet.length, 1, 'genau ein Zugang nach dem ersten Klick');
      assert.equal(menge(s.gesendet[0]), soll);
    });
  });
}

test('Steht im Feld ein anderer Wert als zuletzt gerechnet, rechnet change weiter', { skip: chromiumPfad ? false : 'kein Chromium vorhanden' }, async () => {
  await mitSeite(chromium, chromiumPfad, KANTE, async (s) => {
    const summe = () => s.page.locator('[data-summe]').textContent();
    assert.equal(await summe(), '27,00 €');
    // Vom Browser oder einem Passworthelfer gesetzt: Wert ohne input, nur change.
    await s.page.evaluate(() => {
      const feld = document.querySelector('[data-anzahl]');
      feld.value = '3';
      feld.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await summe(), '81,00 €');
  });
});

test('Treppenkante: ein Kommawert bleibt gesperrt und wird nicht aufgerundet', { skip: chromiumPfad ? false : 'kein Chromium vorhanden' }, async () => {
  await mitSeite(chromium, chromiumPfad, KANTE, async (s) => {
    await s.page.locator('[data-art-feld] label').nth(1).click();
    await s.tippen('[data-anzahl]', '4');
    await s.tippen('[data-laenge]', '100.5');
    await s.page.evaluate(() => document.activeElement.blur());
    assert.equal(await s.knopf.isEnabled(), false);
    assert.equal(await s.page.locator('[data-laenge]').inputValue(), '100.5');
  });
});

// Rundgang 29.12.2026: "Bitte Einfassung waehlen" war gesperrt, ein Tipp blieb ohne Wirkung.
// Jetzt fuehrt der Knopf zur offenen Angabe - gekauft wird erst, wenn nichts mehr fehlt.
for (const [name, typ, pfad] of [['Chromium', chromium, chromiumPfad], ['WebKit', webkit, webkitPfad]]) {
  test(`Laeufer: Knopf fuehrt nacheinander zu Laenge, Einfassung und Bandfarbe, ohne zu kaufen (${name})`, { skip: pfad ? false : `kein ${name} vorhanden` }, async () => {
    await mitSeite(typ, pfad, LAEUFER, async (s) => {
      const stand = () => s.page.evaluate(() => {
        const knopf = document.querySelector('[data-cta]');
        const aktiv = document.activeElement;
        const lage = (aktiv.closest('label') || aktiv).getBoundingClientRect();
        const rot = (n) => document.querySelector(`[data-kacheln="${n}"]`).getAttribute('aria-invalid');
        return { text: knopf.textContent, gesperrt: knopf.disabled, aria: knopf.getAttribute('aria-disabled'),
          fokus: aktiv.closest('[data-kacheln]')?.dataset.kacheln || (aktiv.matches('[data-laenge]') ? 'laenge' : ''),
          imBild: lage.top >= 0 && lage.bottom <= window.innerHeight, rot: [rot('einfassung'), rot('bandfarbe')] };
      });
      // Tipp auf den Knopf und gleich danach wie ueber die Kaufleiste (Klick per Skript).
      const tippen = async () => {
        await s.knopf.dispatchEvent('click');
        await s.page.evaluate(() => document.querySelector('[data-cta]').click());
        await s.page.waitForTimeout(700);
      };
      await tippen();
      assert.deepEqual(await stand(), { text: 'Bitte Länge eingeben', gesperrt: false, aria: 'true', fokus: 'laenge', imBild: true, rot: [null, null] });
      await s.tippen('[data-laenge]', '300');
      await tippen();
      assert.deepEqual(await stand(), { text: 'Bitte Einfassung wählen', gesperrt: false, aria: 'true', fokus: 'einfassung', imBild: true, rot: ['true', null] });
      assert.equal(await s.page.locator('[data-kacheln] input:checked').count(), 0, 'der Sprung waehlt nichts aus');
      await s.page.locator('[data-kacheln="einfassung"] label').first().click();
      assert.deepEqual((await stand()).rot, [null, null], 'nach der Wahl nicht mehr rot');
      await tippen();
      assert.deepEqual(await stand(), { text: 'Bitte Bandfarbe wählen', gesperrt: false, aria: 'true', fokus: 'bandfarbe', imBild: true, rot: [null, 'true'] });
      assert.equal(s.gesendet.length, 0, 'ohne vollstaendige Angaben nie ein Kauf');
      await s.page.locator('[data-kacheln="bandfarbe"] label').first().click();
      assert.equal((await stand()).aria, null);
      await s.knopf.click();
      await s.page.locator('[data-cta].is-done').waitFor();
      assert.equal(s.gesendet.length, 1);
      assert.equal(s.gesendet[0].items.find((z) => z.id === 21).properties.Bandfarbe, 'Mohn');
    });
  });
}

test('Gegenprobe: antwortet der Browser nie, endet der Test nach der Obergrenze rot', { skip: chromiumPfad ? false : 'kein Chromium vorhanden', timeout: 180_000 }, async () => {
  await assert.rejects(mitSeite(chromium, chromiumPfad, KANTE, () => new Promise(() => {}), { laufMs: 50 }), /nicht fertig/);
});
