// Teppich nach Mass mit Kommawert (300.5): Der erste Klick auf "In den Warenkorb" zaehlt
// auch, wenn der Kunde direkt aus dem Massfeld kommt. Beim Verlassen rundet das Feld auf
// und rechnet neu; schrieb das die gleiche Knopfschrift noch einmal, meldete Safari
// (WebKit) keinen Klick und der Kauf blieb aus (gemessen 24.12.2026).
// Echtes Asset, Seite und Warenkorb lokal. Chromium zeigt den Fehler nicht, deshalb prueft
// der Test dort die Ursache und den Klick selbst in WebKit, wo es installiert ist.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const asset = (name) => fs.readFileSync(new URL(`../../assets/${name}`, import.meta.url), 'utf8');
const BASIS = 'http://tp.test';
const chromiumPfad = resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath;
const webkitPfad = (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })();

const DATEN = {
  art: 'ketteln', rollenrichtung: '', max_breite_cm: 400, max_laenge_cm: 1000, min_seite_cm: 50, wort: 'teppich',
  mindestpreis_cent: 12900, erster_schritt: 2, kettel: { id: 9, price: 19 }, kettel_service_failed: false,
  kante_inklusive: false, pauschale: null, formzuschlag: null, formzuschlag_produkt: null, zuschnitt: null,
  rollen: [400], formen: ['rechteck'], anfrage_formen: [], produkt: 'Testteppich nach Maß', handle: 'test',
  produkt_id: 77, produkt_url: '/products/test', selected_id: 1, baender: [], band_fest: '',
  varianten: [{ id: 1, price: 39, available: true, max_breite_cm: 400, farbe: 'Grau', farbnummer: '01' }],
};
const SEITE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<div data-tp-ek>
  <div data-schritt="form"><label><input type="radio" name="tp-ek-form-x" value="rechteck" checked> Rechteck</label></div>
  <div data-konfig>
    <label><span data-label-breite>Breite</span> <input type="number" data-breite></label>
    <label data-feld-laenge>Länge <input type="number" data-laenge></label>
    <p data-fehler hidden></p><p data-grenzen></p>
    <details data-vorschau><svg viewBox="0 0 360 250" data-svg></svg><p data-legende></p></details>
    <div data-rechnung hidden><strong data-summe>–</strong></div>
    <button type="button" data-cta disabled>In den Warenkorb</button>
    <a href="/cart" data-warenkorb hidden>Warenkorb</a>
  </div>
  <div data-anfrage hidden></div>
  <script type="application/json" data-tp-ek-daten>${JSON.stringify(DATEN)}</script>
</div>
<script>window.TPZuschnitt = { abgleichen: () => Promise.resolve() };</script>
<script src="/assets/tp-masstepich-rechnung.js"></script>
<script src="/assets/tp-einfass-konfigurator.js" defer></script>
</body></html>`;

async function mitSeite(browserTyp, executablePath, pruefung) {
  const browser = await browserTyp.launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const gesendet = [];
    await page.route(`${BASIS}/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/products/test') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: SEITE });
      if (pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'application/javascript', body: asset(pathname.slice(8)) });
      if (pathname === '/cart/add.js') { gesendet.push(JSON.parse(route.request().postData())); return route.fulfill({ contentType: 'application/json', body: '{"id":1}' }); }
      return route.fulfill({ contentType: 'application/json', body: '{"items":[]}' });
    });
    await page.goto(`${BASIS}/products/test`);
    await page.locator('[data-tp-ek-bereit]').waitFor();
    // Wie ein Kunde: ins Feld tippen, Wert schreiben, das letzte Feld nicht verlassen.
    for (const [feld, wert] of [['[data-breite]', '200'], ['[data-laenge]', '300.5']]) {
      await page.locator(feld).click();
      await page.evaluate(() => document.activeElement.select()); // Feld kann vorbelegt sein
      await page.keyboard.type(wert);
    }
    const knopf = page.locator('[data-cta]');
    assert.equal(await knopf.isEnabled(), true, 'Knopf ist schon beim Tippen frei');
    return await pruefung({ page, gesendet, knopf });
  } finally { await browser.close(); }
}

// Bestellt wird wie bisher das aufgerundete Mass.
const pruefeZeilen = (k) => {
  const teppich = k.items.find((z) => z.id === 1);
  assert.equal(teppich.properties['Maße'], '200 × 301 cm');
  assert.equal(teppich.quantity, 602);
  assert.equal(k.items.find((z) => z.id === 9).quantity, 1002);
};

test('300.5 zuletzt: Druecken auf den Kaufknopf schreibt die Knopfschrift nicht neu', { skip: chromiumPfad ? false : 'kein Chromium vorhanden' }, async () => {
  await mitSeite(chromium, chromiumPfad, async (s) => {
    await s.knopf.scrollIntoViewIfNeeded();
    const summe = await s.page.locator('[data-summe]').textContent();
    const k = await s.knopf.boundingBox();
    await s.page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
    await s.page.evaluate(() => {
      window.neu = 0;
      new MutationObserver((liste) => { window.neu += liste.length; }).observe(document.querySelector('[data-cta]'), { childList: true, characterData: true, subtree: true });
    });
    await s.page.mouse.down();
    assert.equal(await s.page.locator('[data-laenge]').inputValue(), '301', 'das Feld zeigt nach dem Verlassen das bestellte Mass');
    assert.equal(await s.page.locator('[data-summe]').textContent(), summe, 'Preis bleibt gleich');
    assert.equal(await s.page.evaluate(() => window.neu), 0);
    await s.page.mouse.up();
    await s.page.locator('[data-cta].is-done').waitFor();
    assert.equal(s.gesendet.length, 1);
    pruefeZeilen(s.gesendet[0]);
  });
});

test('300.5 zuletzt: der erste Klick legt in den Warenkorb (WebKit)', { skip: webkitPfad ? false : 'kein WebKit vorhanden' }, async () => {
  await mitSeite(webkit, webkitPfad, async (s) => {
    await s.knopf.click();
    await s.page.waitForTimeout(300);
    assert.equal(s.gesendet.length, 1, 'genau ein Zugang nach dem ersten Klick');
    pruefeZeilen(s.gesendet[0]);
  });
});
