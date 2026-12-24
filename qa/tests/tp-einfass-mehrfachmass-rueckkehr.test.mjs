// Mehrere Masse (?masse=200x300,150x200) nach Browser-Zurueck: Die Adresse kennt nur die
// Liste, nicht, welches Mass schon im Warenkorb liegt. Ohne Abgleich trug der Konfigurator
// nach 200x300 kaufen -> Zurueck -> 150x200 kaufen wieder 200x300 als naechstes Mass ein
// (Doppelkauf-Gefahr). Jetzt gleicht er nach dem Laden mit /cart.js ab.
// Echtes Asset in Chromium, Seite und Warenkorb lokal nachgebaut (keine Storefront).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const { executablePath } = resolveBrowserExecutable({ playwrightChromium: chromium });
const skip = executablePath ? false : 'kein Chromium vorhanden';
const asset = name => fs.readFileSync(new URL(`../../assets/${name}`, import.meta.url), 'utf8');
const BASIS = 'http://tp.test';

const DATEN = {
  art: 'ketteln', rollenrichtung: '', max_breite_cm: 400, max_laenge_cm: 1000, min_seite_cm: 50, wort: 'teppich',
  mindestpreis_cent: 12900, erster_schritt: 2, kettel: { id: 9, price: 19 }, kettel_service_failed: false,
  kante_inklusive: false, pauschale: null, formzuschlag: null, formzuschlag_produkt: null, zuschnitt: null,
  rollen: [400], formen: ['rechteck', 'oval'], anfrage_formen: [], produkt: 'Testteppich nach Maß', handle: 'test',
  produkt_id: 77, produkt_url: '/products/test', selected_id: 1, baender: [], band_fest: '',
  varianten: [{ id: 1, price: 39, available: true, max_breite_cm: 400, farbe: 'Grau', farbnummer: '01' },
    { id: 2, price: 39, available: true, max_breite_cm: 400, farbe: 'Beige', farbnummer: '02' }],
};

const SEITE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<div data-tp-ek id="ek">
  <div data-schritt="form"><label><input type="radio" name="tp-ek-form-x" value="rechteck" checked> Rechteck</label>
    <label><input type="radio" name="tp-ek-form-x" value="oval"> Oval</label></div>
  <div data-konfig>
    <label><span data-label-breite>Breite</span> <input type="number" data-breite></label>
    <label data-feld-laenge>Länge <input type="number" data-laenge></label>
    <p data-fehler hidden></p>
    <div data-groessen-wrap><p data-groessen-label>Beliebte Größen</p><div data-groessen></div></div>
    <button type="button" data-plus-mass>+ Weiteres Maß</button>
    <p data-grenzen></p>
    <details data-vorschau><svg viewBox="0 0 360 250" data-svg></svg><p data-legende></p></details>
    <div data-rechnung hidden><span data-summe-label></span><s data-summe-alt hidden></s><strong data-summe>–</strong>
      <p data-rechenzeile></p><p data-uvp-ersparnis hidden></p><p data-zuschlag-hinweis hidden></p>
      <p data-rund-hinweis hidden></p><p data-mindest-hinweis hidden></p></div>
    <p data-service-hinweis hidden></p>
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

// Warenkorb wie bei Shopify: jede Zeile aus /cart/add.js liegt danach in /cart.js.
async function mitShop(pruefung, { cartJsFehler = false, korbStart = [], korbWarten = null } = {}) {
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const korb = [...korbStart];
    const fehler = [];
    page.on('pageerror', (e) => fehler.push(e.stack.split('\n').slice(0, 3).join(' ')));
    const gesendet = [];
    let korbAbrufe = 0;
    await page.route(`${BASIS}/**`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/products/test') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: SEITE });
      if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'application/javascript', body: asset(url.pathname.slice(8)) });
      if (url.pathname === '/cart/add.js') {
        const k = JSON.parse(route.request().postData());
        gesendet.push(k);
        for (const z of k.items || [k]) korb.push({ id: z.id, product_id: z.id <= 2 ? 77 : 99, quantity: z.quantity, properties: z.properties || {} });
        return route.fulfill({ contentType: 'application/json', body: '{"id":1}' });
      }
      if (url.pathname === '/cart.js') {
        korbAbrufe += 1;
        if (cartJsFehler) return route.fulfill({ status: 500, body: '' });
        const antwort = () => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: korb }) });
        return korbWarten ? korbWarten.then(antwort) : antwort();
      }
      return route.fulfill({ contentType: 'text/html', body: '<p>andere Seite</p>' });
    });
    await page.clock.install();
    // Mit eingebauter Uhr ruht waitForFunction; deshalb selbst nachsehen und die Uhr weiterdrehen.
    const warteBis = async (fn) => {
      for (let i = 0; i < 300; i++) {
        if (await page.evaluate(fn)) return;
        await page.clock.runFor(20);
        await new Promise((r) => setTimeout(r, 10));
      }
      const knopf = await page.evaluate(() => { const c = document.querySelector('[data-cta]'); return c && [c.textContent, c.disabled, c.hidden, c.className].join('|'); });
      throw new Error('Zustand nicht erreicht: ' + fn + ' Knopf: ' + knopf + ' gesendet: ' + gesendet.length + ' Fehler: ' + fehler.join(' / '));
    };
    const istFertig = () => document.querySelector('[data-cta]').classList.contains('is-done');
    const api = {
      warteBis, istFertig,
      page, gesendet, korb,
      korbAbrufe: () => korbAbrufe,
      laden: async (suche) => { await page.goto(`${BASIS}/products/test${suche}`); await api.bereit(); },
      bereit: async () => {
        await warteBis(() => !!document.querySelector('[data-tp-ek-bereit]'));
        // Abgleich mit /cart.js laeuft im Hintergrund: kurz Zeit lassen.
        for (let i = 0; i < 5; i++) { await page.clock.runFor(50); await new Promise((r) => setTimeout(r, 30)); }
      },
      felder: () => page.evaluate(() => [document.querySelector('[data-breite]').value, document.querySelector('[data-laenge]').value].join('x')),
      fertig: () => page.evaluate(() => [...document.querySelectorAll('[data-groessen] .is-fertig')].map((b) => b.dataset.w + 'x' + b.dataset.l)),
      kaufen: async () => {
        const n = gesendet.length;
        await page.evaluate(() => document.querySelector('[data-cta]').click());
        await warteBis(istFertig);
        assert.equal(gesendet.length, n + 1);
        await page.clock.runFor(3500); // Bestaetigung "Im Warenkorb" endet, naechstes Mass
        return gesendet[n].items.find((z) => z.properties['Maße']).properties['Maße'];
      },
      zurueck: async () => {
        await page.goto(`${BASIS}/weg`);
        await page.goBack();
        await api.bereit();
      },
      // Zurueck-Speicher (bfcache), der Normalfall in Safari: dieselbe Seite lebt weiter,
      // kein Skript laeuft neu, es kommt nur pageshow. Playwright schaltet den Speicher ab,
      // deshalb loest der Test das Ereignis selbst aus.
      pageshow: async (persisted) => {
        await page.evaluate((p) => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: p })), persisted);
        await api.bereit();
      },
    };
    return await pruefung(api);
  } finally { await browser.close(); }
}

const MASSE = '?breite=200&laenge=300&form=rechteck&masse=200x300,150x200';

test('200x300 kaufen, Zurueck, 150x200 kaufen: 200x300 wird nicht erneut als offenes Mass angeboten', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    assert.equal(await s.kaufen(), '200 × 300 cm');
    assert.equal(await s.felder(), '150x200');
    await s.zurueck();
    assert.equal(await s.felder(), '150x200');
    assert.deepEqual(await s.fertig(), ['200x300'], 'Haken "schon im Warenkorb" nach dem Neuladen');
    assert.equal(await s.kaufen(), '150 × 200 cm');
    assert.notEqual(await s.felder(), '200x300', 'das gekaufte Mass steht nicht wieder als naechstes da');
    assert.deepEqual(await s.fertig(), ['200x300', '150x200']);
  });
});

test('Zurueck vor dem Weiterschalten: das gekaufte Mass steht in der Adresse, das naechste offene kommt ins Feld', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    await s.page.evaluate(() => document.querySelector('[data-cta]').click());
    await s.warteBis(s.istFertig);
    await s.zurueck(); // innerhalb der 3 s: Adresse traegt noch breite=200&laenge=300
    assert.equal(await s.felder(), '150x200');
    assert.deepEqual(await s.fertig(), ['200x300']);
  });
});

test('Gegenprobe: dasselbe Mass bewusst ein zweites Mal (eigene Eingabe) bleibt moeglich', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    await s.kaufen();
    await s.zurueck();
    await s.page.fill('[data-breite]', '200');
    await s.page.fill('[data-laenge]', '300');
    await s.page.clock.runFor(50);
    assert.equal(await s.kaufen(), '200 × 300 cm');
    assert.equal(s.gesendet.length, 2);
  });
});

test('Warenkorb nicht lesbar: alles wie bisher (kein Haken, Liste unveraendert)', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    await s.kaufen();
    await s.zurueck();
    assert.deepEqual(await s.fertig(), []);
    assert.equal(await s.kaufen(), '150 × 200 cm');
    assert.equal(await s.felder(), '200x300', 'heutiges Verhalten ohne Abgleich');
  }, { cartJsFehler: true });
});

test('Normalfall ohne mehrere Masse: Kauf, Zurueck, gleicher Kauf - unveraendert', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden('');
    await s.page.fill('[data-breite]', '200');
    await s.page.fill('[data-laenge]', '300');
    await s.page.clock.runFor(50);
    assert.equal(await s.kaufen(), '200 × 300 cm');
    await s.zurueck();
    assert.equal(await s.felder(), '200x300');
    assert.equal(await s.kaufen(), '200 × 300 cm');
    assert.equal(await s.page.evaluate(() => document.querySelectorAll('[data-groessen] .is-fertig').length), 0);
  });
});

test('Festpreis-Zeile zaehlt, ein anderer Teppich mit demselben Mass nicht', { skip }, async () => {
  const festpreis = { id: 500, product_id: 501, quantity: 1, properties: { '_Maße': '200 × 300 cm', _Form: 'Rechteck', _Zuschnitt: 'Testteppich nach Maß · Grau · 200 × 300 cm · Gekettelt · 6,00 m²' } };
  const fremd = { id: 600, product_id: 601, quantity: 600, properties: { 'Maße': '150 × 200 cm', Form: 'Rechteck', _Zuschnitt: 'Anderer Teppich nach Maß · Rot · 150 × 200 cm' } };
  await mitShop(async (s) => {
    await s.laden(MASSE);
    assert.deepEqual(await s.fertig(), ['200x300']);
    assert.equal(await s.felder(), '150x200', 'das naechste offene Mass statt des gekauften');
  }, { korbStart: [festpreis, fremd] });
});

// Zeile, die waehrend der Abwesenheit in den Warenkorb kam (andere Seite, anderer Tab).
const zeile = (masse, { id = 1, form = 'Rechteck' } = {}) => ({ id, product_id: 77, quantity: 600, properties: { 'Maße': masse, Form: form } });

test('Safari, Zurueck-Speicher: inzwischen gekauftes Mass wird abgehakt, das naechste offene kommt ins Feld', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    assert.equal(await s.felder(), '200x300');
    s.korb.push(zeile('200 × 300 cm'));
    await s.pageshow(true);
    assert.deepEqual(await s.fertig(), ['200x300']);
    assert.equal(await s.felder(), '150x200');
    assert.equal(await s.kaufen(), '150 × 200 cm', 'der Knopf legt das angezeigte Mass, nicht das gekaufte');
    assert.equal(s.gesendet.length, 1);
    assert.deepEqual(await s.fertig(), ['200x300', '150x200']);
  });
});

test('Safari, Zurueck-Speicher: eine eigene Eingabe bleibt stehen, nur der Haken kommt dazu', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    await s.page.fill('[data-breite]', '200');
    await s.page.fill('[data-laenge]', '300');
    s.korb.push(zeile('200 × 300 cm'));
    await s.pageshow(true);
    assert.deepEqual(await s.fertig(), ['200x300']);
    assert.equal(await s.felder(), '200x300');
  });
});

test('pageshow beim normalen Laden (persisted: false) liest den Warenkorb nicht noch einmal', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    const abrufe = s.korbAbrufe();
    await s.pageshow(false);
    assert.equal(s.korbAbrufe(), abrufe);
    await s.pageshow(true);
    assert.equal(s.korbAbrufe(), abrufe + 1);
  });
});

// Pruefung PR 3496: Kam der Abgleich waehrend "Im Warenkorb" (3 s nach dem Kauf), trug er das
// naechste Mass ein, und das Ende der Bestaetigung hakte dann dieses nie gekaufte Mass ab.
const DREI = '?breite=200&laenge=300&form=rechteck&masse=200x300,150x200,120x180';
for (const weg of ['Zurueck-Speicher', 'spaete Antwort von /cart.js']) {
  test(`Abgleich waehrend der Kaufbestaetigung (${weg}): nur das gekaufte Mass bekommt den Haken`, { skip }, async () => {
    let freigeben;
    const korbWarten = weg === 'Zurueck-Speicher' ? null : new Promise((r) => { freigeben = r; });
    await mitShop(async (s) => {
      await s.laden(DREI);
      await s.page.evaluate(() => document.querySelector('[data-cta]').click());
      await s.warteBis(s.istFertig);
      if (freigeben) { freigeben(); await s.bereit(); } else await s.pageshow(true);
      assert.equal(await s.page.evaluate(() => document.querySelector('[data-cta]').disabled), true, 'Bestaetigung laeuft weiter');
      await s.page.clock.runFor(3500);
      assert.deepEqual(await s.fertig(), ['200x300']);
      assert.equal(await s.felder(), '150x200');
      assert.equal(s.gesendet.length, 1);
    }, { korbWarten });
  });
}

// Der Kunde hat das angezeigte Mass schon angetippt, der Kauf wartet noch auf die neue Variante
// (assets/tp-kauf-warten.js setzt aria-busy="true"). Antwortete /cart.js erst jetzt, stand das
// naechste Mass im Feld und wurde gekauft.
test('Abgleich waehrend eines wartenden Kaufs: das angetippte Mass bleibt stehen', { skip }, async () => {
  let freigeben;
  await mitShop(async (s) => {
    await s.laden(MASSE);
    await s.page.evaluate(() => document.querySelector('[data-cta]').setAttribute('aria-busy', 'true'));
    freigeben();
    await s.bereit();
    assert.equal(s.korbAbrufe(), 1);
    assert.equal(await s.felder(), '200x300');
    await s.page.evaluate(() => document.querySelector('[data-cta]').removeAttribute('aria-busy'));
    assert.equal(await s.kaufen(), '200 × 300 cm');
    assert.deepEqual(await s.fertig(), ['200x300']);
    assert.equal(await s.felder(), '150x200', 'nach dem Kauf geht es wie sonst weiter');
  }, { korbStart: [zeile('200 × 300 cm')], korbWarten: new Promise((r) => { freigeben = r; }) });
});

// Nach jedem Kauf steht aria-busy="false" am Knopf: Der Abgleich muss weiterlaufen.
test('Nach einem Kauf gleicht der Zurueck-Speicher weiter ab', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(DREI);
    assert.equal(await s.kaufen(), '200 × 300 cm');
    assert.equal(await s.page.evaluate(() => document.querySelector('[data-cta]').getAttribute('aria-busy')), 'false');
    assert.equal(await s.felder(), '150x200');
    s.korb.push(zeile('150 × 200 cm'));
    await s.pageshow(true);
    assert.deepEqual(await s.fertig(), ['200x300', '150x200']);
    assert.equal(await s.felder(), '120x180');
  });
});

const FESTPREIS_BEIGE = { id: 500, product_id: 501, quantity: 1, properties: { '_Maße': '200 × 300 cm', _Form: 'Rechteck', _Zuschnitt: 'Testteppich nach Maß · Beige · 200 × 300 cm · Gekettelt · 6,00 m²' } };
for (const [name, korbStart] of [
  ['andere Farbe', [zeile('200 × 300 cm', { id: 2 })]],
  ['andere Farbe als Festpreis-Zeile', [FESTPREIS_BEIGE]],
  ['andere Form', [zeile('200 × 300 cm', { form: 'Oval' })]],
]) {
  test(`Derselbe Teppich in anderer Ausfuehrung zaehlt nicht als gekauft: ${name}`, { skip }, async () => {
    await mitShop(async (s) => {
      await s.laden(MASSE);
      assert.deepEqual(await s.fertig(), []);
      assert.equal(await s.felder(), '200x300');
    }, { korbStart });
  });
}

test('Bringt der Abgleich nichts Neues, wird der Kaufknopf nicht neu geschrieben (Safari verliert sonst den Tipp)', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    await s.page.evaluate(() => {
      window.neu = 0;
      new MutationObserver((liste) => { window.neu += liste.length; }).observe(document.querySelector('[data-cta]'), { childList: true, characterData: true, subtree: true });
    });
    await s.pageshow(true);
    assert.equal(await s.page.evaluate(() => window.neu), 0);
  });
});

test('Haken aus dem Warenkorb folgen der Farbe und der Form', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    assert.deepEqual(await s.fertig(), ['200x300']);
    const farbe = (id) => s.page.evaluate((variantId) => document.dispatchEvent(new CustomEvent('tp:farbe-wechsel', { detail: { variantId } })), id);
    await farbe(2);
    assert.deepEqual(await s.fertig(), []);
    await farbe(1);
    assert.deepEqual(await s.fertig(), ['200x300']);
    await s.page.evaluate(() => document.querySelector('[value="oval"]').click());
    assert.deepEqual(await s.fertig(), []);
  }, { korbStart: [zeile('200 × 300 cm')] });
});

test('In diesem Aufruf gekauft bleibt abgehakt, auch wenn das naechste Mass eine andere Farbe bekommt', { skip }, async () => {
  await mitShop(async (s) => {
    await s.laden(MASSE);
    await s.kaufen();
    await s.page.evaluate(() => document.dispatchEvent(new CustomEvent('tp:farbe-wechsel', { detail: { variantId: 2 } })));
    await s.kaufen();
    assert.deepEqual(await s.fertig(), ['200x300', '150x200']);
    assert.notEqual(await s.felder(), '200x300');
  });
});
