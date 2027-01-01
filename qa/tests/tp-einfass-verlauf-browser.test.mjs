// Teppich nach Mass im echten Browser: Farbe, Sprunglink zu den Bewertungen, Zurueck und Vor.
// Vorher (31.12.2026): Nach Sprunglink, Farbwechsel und Zurueck zeigte das Farbfeld die neue
// Farbe, Preis und Warenkorb nahmen die alte aus der Adresse. qa/tests/tp-einfass-verlauf-auswahl
// prueft dasselbe mit nachgebautem Verlauf; hier laufen Verlauf, Sprunglink und die Reihenfolge
// der popstate-Hoerer im Browser selbst (Chromium und WebKit, 390 und 1440 px).
// Echtes Skript der Farbwahl (aus dem Liquid-Block), echter Konfigurator, Seite und Warenkorb
// lokal. Varianten und Preise sind erfunden.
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

const VARIANTEN = [{ id: 1, farbe: 'Grau', price: 39 }, { id: 2, farbe: 'Beige', price: 59 }];
const farbblock = lesen('blocks/color-swatch-picker.liquid');
const farbStart = farbblock.indexOf('(function() {', farbblock.indexOf("const picker = document.querySelector('color-swatch-picker-") - 40);
const farbEnde = farbblock.indexOf('</script>', farbStart);
assert.ok(farbStart > 0 && farbEnde > farbStart, 'Skript der Farbwahl gefunden');
const liquid = new Liquid();
liquid.registerFilter('json', (wert) => JSON.stringify(wert ?? null));
const farbskript = (geladen) => liquid.parseAndRenderSync(farbblock.slice(farbStart, farbEnde), {
  color_picker_id: 'x', color_option: { name: 'Farbe' }, color_option_index: 0, selected_color: geladen.farbe,
  selected_variant: { id: geladen.id, options: [geladen.farbe] },
  product: { id: 77, url: '/products/test', options: ['Farbe'], variants: VARIANTEN.map((v) => ({ id: v.id, options: [v.farbe], available: true })) },
});

// spaet: Die Farbwahl meldet sich erst nach dem Konfigurator an (wie nach einem neu geladenen
// Abschnitt). In WebKit stellt sie dank "capture" trotzdem zuerst die Adresse richtig, in Chromium
// ist der Konfigurator vorher dran: Dort zaehlt, dass sie die sichtbare Farbe danach noch meldet.
function seite(suche, spaet) {
  const geladen = VARIANTEN.find((v) => String(v.id) === new URLSearchParams(suche).get('variant')) ?? VARIANTEN[0];
  const daten = {
    art: 'ketteln', rollenrichtung: '', max_breite_cm: 400, max_laenge_cm: 1000, min_seite_cm: 50, wort: 'teppich',
    mindestpreis_cent: 0, erster_schritt: 2, kettel: { id: 9, price: 19 }, kettel_service_failed: false,
    kante_inklusive: false, pauschale: null, formzuschlag: null, formzuschlag_produkt: null, zuschnitt: null,
    rollen: [400], formen: ['rechteck'], anfrage_formen: [], produkt: 'Testteppich nach Maß', handle: 'test',
    produkt_id: 77, produkt_url: '/products/test', selected_id: geladen.id, baender: [], band_fest: '',
    varianten: VARIANTEN.map((v) => ({ ...v, available: true, max_breite_cm: 400, farbnummer: '0' + v.id })),
  };
  const farbwahl = `<script${spaet ? ' type="text/plain" data-farbskript' : ''}>${farbskript(geladen)}</script>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<a href="#bewertungen" data-sprung>Bewertungen</a>
<color-swatch-picker-x>
  ${VARIANTEN.map((v) => `<label><input type="radio" class="color-swatch-picker__input-x" name="color-swatch-x" value="${v.farbe}"${v === geladen ? ' checked' : ''}> ${v.farbe}</label>`).join('')}
  <p data-active-color></p>
</color-swatch-picker-x>
${farbwahl}
<form action="/cart/add"><input type="hidden" name="id" value="${geladen.id}"></form>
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
  <script type="application/json" data-tp-ek-daten>${JSON.stringify(daten)}</script>
</div>
<div style="height: 3000px"></div><h2 id="bewertungen">Bewertungen</h2>
<script>window.TPZuschnitt = { abgleichen: () => Promise.resolve() };</script>
<script src="/assets/tp-masstepich-rechnung.js"></script>
<script src="/assets/tp-einfass-konfigurator.js" defer></script>
</body></html>`;
}

// Endet der Browser waehrend newPage(), antwortet Playwright nie (wie qa/tests/tp-laengen-erster-klick).
// Ohne Obergrenze haengt dann der ganze Lauf statt rot zu werden. Normal rund 5 s.
const LAUF_MS = 90_000;
const mitFrist = (vorgang, ms) => {
  let uhr;
  return Promise.race([vorgang, new Promise((_, fehler) => { uhr = setTimeout(() => fehler(new Error(`Test nach ${ms / 1000} s nicht fertig`)), ms); })]).finally(() => clearTimeout(uhr));
};

async function mitSeite(browserTyp, executablePath, breite, pruefung, mehr = {}) {
  const browser = await browserTyp.launch({ executablePath });
  try { return await mitFrist(aufSeite(browser, breite, pruefung, mehr), LAUF_MS); } finally { await browser.close(); }
}

async function aufSeite(browser, breite, pruefung, { spaet = false } = {}) {
  {
    const page = await browser.newPage({ viewport: { width: breite, height: 844 } });
    page.setDefaultTimeout(8000);
    const fehler = [];
    page.on('pageerror', (e) => fehler.push(String(e)));
    const gesendet = [];
    await page.route(`${BASIS}/**`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/products/test') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite(url.search, spaet) });
      if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'application/javascript', body: lesen(url.pathname.slice(1)) });
      if (url.pathname === '/cart/add.js') { gesendet.push(JSON.parse(route.request().postData())); return route.fulfill({ contentType: 'application/json', body: '{"id":1}' }); }
      return route.fulfill({ contentType: 'application/json', body: '{"items":[]}' });
    });
    const laden = async (suche) => {
      await page.goto(`${BASIS}/products/test${suche}`);
      await page.locator('[data-tp-ek-bereit]').waitFor();
      if (spaet) await page.evaluate(() => { const s = document.createElement('script'); s.textContent = document.querySelector('[data-farbskript]').textContent; document.body.appendChild(s); });
    };
    const tippen = async (feld, wert) => {
      await page.locator(feld).click();
      await page.evaluate(() => document.activeElement.select());
      await page.keyboard.type(wert);
    };
    const stand = () => page.evaluate(() => ({
      farbfeld: document.querySelector('color-swatch-picker-x input:checked').value,
      adresse: new URLSearchParams(location.search).get('variant'),
      formular: document.querySelector('form[action*="/cart/add"] input[name="id"]').value,
      preis: document.querySelector('[data-summe]').textContent,
      mass: [document.querySelector('[data-breite]').value, document.querySelector('[data-laenge]').value].join('x'),
      anker: location.hash,
    }));
    // Preis wie bei direktem Aufruf dieser Farbe mit diesem Mass, auf einer zweiten Seite.
    const preise = new Map();
    const sollPreis = async (id, b, l) => {
      const merk = [id, b, l].join('-');
      if (!preise.has(merk)) preise.set(merk, await direktPreis(id, b, l));
      return preise.get(merk);
    };
    const direktPreis = async (id, b, l) => {
      const zweite = await browser.newPage({ viewport: { width: breite, height: 844 } });
      try {
        await zweite.route(`${BASIS}/**`, (route) => {
          const url = new URL(route.request().url());
          if (url.pathname === '/products/test') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite(url.search, false) });
          if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'application/javascript', body: lesen(url.pathname.slice(1)) });
          return route.fulfill({ contentType: 'application/json', body: '{"items":[]}' });
        });
        await zweite.goto(`${BASIS}/products/test?variant=${id}&breite=${b}&laenge=${l}`);
        await zweite.locator('[data-tp-ek-bereit]').waitFor();
        await zweite.waitForFunction(() => /\d/.test(document.querySelector('[data-summe]').textContent));
        return await zweite.locator('[data-summe]').textContent();
      } finally { await zweite.close(); }
    };
    // Farbfeld, Adresse, Formular und Preis nennen dieselbe Variante.
    const allesGleich = async (id, b, l, wo) => {
      const v = VARIANTEN.find((x) => x.id === id);
      const soll = { farbfeld: v.farbe, adresse: String(id), formular: String(id), preis: await sollPreis(id, b, l), mass: `${b}x${l}` };
      await page.waitForFunction((preis) => document.querySelector('[data-summe]').textContent === preis, soll.preis).catch(() => {});
      const { anker, ...ist } = await stand();
      assert.deepEqual(ist, soll, wo);
    };
    // Der Konfigurator rechnet 120 ms nach der Farbwahl noch einmal. Erst danach weiter: Lief dieser
    // Nachlauf erst nach dem Zurueck, verdeckte er am 01.01.2027 einen falschen Preis (424 statt 544 €).
    const farbe = async (name) => {
      await page.locator(`color-swatch-picker-x input[value="${name}"]`).check();
      await page.evaluate(() => new Promise((fertig) => { setTimeout(fertig, 200); }));
    };
    const ergebnis = await pruefung({ page, gesendet, laden, tippen, stand, allesGleich, farbe });
    assert.deepEqual(fehler, [], 'keine Skriptfehler');
    return ergebnis;
  }
}

async function ablauf(s) {
  await s.laden('?variant=1');
  await s.tippen('[data-breite]', '200');
  await s.tippen('[data-laenge]', '300');
  await s.farbe('Beige');
  await s.allesGleich(2, 200, 300, 'Farbwechsel ohne Zurueck');

  await s.page.locator('[data-sprung]').click();
  await s.page.waitForFunction(() => location.hash === '#bewertungen');
  await s.allesGleich(2, 200, 300, 'der Sprunglink laesst Mass und Farbe stehen');
  await s.farbe('Grau');
  const eintraege = await s.page.evaluate(() => history.length);

  // Der Eintrag davor traegt noch ?variant=2 (Beige), sichtbar ist Grau.
  await s.page.goBack();
  await s.page.waitForFunction(() => location.hash === '');
  await s.allesGleich(1, 200, 300, 'Zurueck: es gilt die sichtbare Farbe');

  await s.page.goForward();
  await s.page.waitForFunction(() => location.hash === '#bewertungen');
  await s.allesGleich(1, 200, 300, 'Vor');

  await s.farbe('Beige');
  await s.page.goBack();
  await s.page.waitForFunction(() => location.hash === '');
  await s.allesGleich(2, 200, 300, 'Zurueck nach neuer Farbe');
  for (let i = 0; i < 2; i++) { await s.page.goForward(); await s.page.goBack(); }
  await s.page.waitForFunction(() => location.hash === '');
  await s.allesGleich(2, 200, 300, 'mehrmals vor und zurueck');
  assert.equal(await s.page.evaluate(() => history.length), eintraege, 'Zurueck und Vor legen keine Eintraege an');

  await s.tippen('[data-breite]', '250');
  await s.allesGleich(2, 250, 300, 'neues Mass');
  await s.page.locator('[data-cta]').click();
  await s.page.locator('[data-cta].is-done').waitFor();
  assert.equal(s.gesendet.length, 1, 'genau eine Anfrage');
  const zeile = s.gesendet[0].items.find((z) => z.properties['Maße']);
  assert.equal(zeile.id, 2, 'bestellt wird die sichtbare Farbe');
  assert.equal(zeile.properties['Maße'], '250 × 300 cm');
  assert.ok(zeile.properties._Zuschnitt.includes('Beige'), zeile.properties._Zuschnitt);
}

const MOTOREN = [['Chromium', chromium, chromiumPfad], ['WebKit', webkit, webkitPfad]];
for (const [name, typ, pfad] of MOTOREN) {
  const skip = pfad ? false : `kein ${name} vorhanden`;
  for (const breite of [390, 1440]) {
    test(`${name} ${breite} px: Farbe, Bewertungen, Farbe, Zurueck, Vor, Mass, Warenkorb - bestellt wird die sichtbare Farbe`, { skip }, async () => {
      await mitSeite(typ, pfad, breite, ablauf);
    });
  }
  test(`${name}: Farbwahl meldet sich nach dem Konfigurator an - Zurueck nimmt trotzdem die sichtbare Farbe`, { skip }, async () => {
    await mitSeite(typ, pfad, 390, ablauf, { spaet: true });
  });
}
