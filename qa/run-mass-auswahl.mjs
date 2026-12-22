// Vom Shop unabhaengiger Bedienungstest fuer assets/tp-mass-auswahl.js (Kaufweg der
// Vorlage einfassung): Preise auf den Groessenvorschlaegen, Farbstruktur in den
// Formkacheln, Formbild in derselben Galerie, Kantenvergleich ueber den Sprunglink,
// Muster und Beratung bei Anfrageformen, eigene Masse ohne Vorschlagspreis.
// Lokal mit node qa/run-mass-auswahl.mjs (npm run qa:mass-auswahl).
import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SEITE = `<!doctype html><meta charset="utf-8"><div class="shopify-section">
  <a class="sprung" href="#tp-ek-kanten">Vergleich</a>
  <media-gallery><slideshow-component>
    <slideshow-slide><div class="product-media"><img src="/raum.png?width=800" srcset="/raum.png?width=800 800w" sizes="100vw" data_max_resolution="/raum.png?width=3840" alt="Sand im Raum"></div></slideshow-slide>
    <slideshow-slide><div class="product-media"><img src="/material.png" alt="Material"></div></slideshow-slide>
  </slideshow-component></media-gallery>
  <label data-farb-item><input type="radio" name="farbe" value="Sand" checked><img src="/sand.png"></label>
  <label data-farb-item><input type="radio" name="farbe" value="Grau"><img src="/grau.png"></label>
  <div class="tp-ek tp-kaufweg-neu" id="tp-ek-1">
    <div data-formen>
      <label><input name="form" type="radio" value="rechteck" checked><span class="tp-ek__form-karte"><svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg><span>Rechteck</span></span></label>
      <label><input name="form" type="radio" value="rund"><span class="tp-ek__form-karte"><svg viewBox="0 0 10 10"><circle r="5"/></svg><span>Rund</span></span></label>
      <label><input name="form" type="radio" value="oval"><span class="tp-ek__form-karte"><svg viewBox="0 0 10 10"><circle r="5"/></svg><span>Oval</span></span></label>
    </div>
    <div data-konfig>
    <input data-breite><input data-laenge>
    <div data-groessen><button type="button" data-w="160" data-l="230">160 × 230</button><button type="button" data-w="999" data-l="999">999 × 999</button></div>
    <details data-kante-klappe><summary>Kante</summary><div id="tp-ek-kanten">Vergleich</div></details>
    <div data-kaufweg-fuss>Muster bestellen</div>
    <p class="danach">Preishinweis</p>
    </div>
    <div data-anfrage hidden>Anfrage</div>
    <div data-formbeispiel data-titel="Muster nach Maß" data-rund="/form-rund.png" data-oval="/fehlt.png"></div>
  </div>
  <div data-tp-mass-neu><table><tr><td><a href="?variant=1&amp;breite=160&amp;laenge=230">160 × 230 cm</a></td><td><strong>423,20 €</strong></td></tr></table></div>
</div>
<script>
  // Wie der Konfigurator: data-auswahl nennt die Form, zu der es ein freigegebenes Bild gibt.
  document.addEventListener('change', () => { document.querySelector('[data-formbeispiel]').dataset.auswahl = document.querySelector('[name=form]:checked').value; });
</script>`;

const engines = process.argv.includes('--firefox') ? [chromium, webkit, firefox] : [chromium, webkit];
for (const engine of engines) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    for (const width of [390, 1360]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true });
      page.setDefaultTimeout(3000);
      await page.route('https://beispiel.test/**', (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/fehlt.png') return route.fulfill({ status: 404, body: '' });
        if (pathname.endsWith('.png')) return route.fulfill({ contentType: 'image/png', body: PIXEL });
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: SEITE });
      });
      const laden = async (query = '') => {
        await page.goto('https://beispiel.test/' + query);
        await page.addStyleTag({ path: 'assets/tp-mass-auswahl.css' });
        await page.addScriptTag({ path: 'assets/tp-mass-auswahl.js' });
      };
      const erstes = () => page.locator('slideshow-slide img').first();
      const waehle = (form) => page.locator(`[name=form][value=${form}]`).dispatchEvent('click');

      await laden();
      // Preis kommt woertlich aus der Servertabelle; ohne Serverpreis kein Vorschlag.
      assert.equal(await page.textContent('[data-w="160"] .tp-ek__groesse-preis'), '423,20 €');
      assert.equal(await page.locator('[data-w="999"]').getAttribute('hidden'), '');
      await page.waitForFunction(() => /sand\.png/.test(document.querySelector('.tp-ek__form-karte pattern image').getAttribute('href')));
      assert.equal(await page.locator('[data-kante-klappe]').getAttribute('open'), null);

      // Rund: freigegebenes Formbild an erster Stelle derselben Galerie, Rechteckpreise weg.
      await waehle('rund');
      await page.waitForSelector('img[data-tp-form=rund]');
      assert.match(await erstes().getAttribute('src'), /form-rund\.png/);
      assert.equal(await erstes().getAttribute('alt'), 'Muster nach Maß – Rund');
      assert.equal(await page.locator('slideshow-slide').count(), 2);
      // Das Zoomfenster darf nicht die grosse Fassung des rechteckigen Originals nachladen.
      assert.equal(await erstes().getAttribute('data_max_resolution'), null);
      assert.equal(await page.locator('.tp-ek__groesse-preis').count(), 0);

      // Oval: Bild laesst sich nicht laden - das Original steht wieder da, keine leere Flaeche.
      await waehle('oval');
      await page.waitForFunction(() => !document.querySelector('img[data-tp-form]'));
      assert.match(await erstes().getAttribute('src'), /raum\.png/);
      assert.equal(await erstes().getAttribute('srcset'), '/raum.png?width=800 800w');
      assert.equal(await erstes().getAttribute('alt'), 'Sand im Raum');
      assert.equal(await erstes().getAttribute('data_max_resolution'), '/raum.png?width=3840');
      await waehle('rechteck');
      await page.waitForSelector('[data-w="160"] .tp-ek__groesse-preis');

      // Farbwechsel: die Formkacheln zeigen die neue Farbe. Bis die Serverausgabe der neuen
      // Farbe da ist, steht kein Preis auf den Vorschlaegen - nie der Preis der alten Farbe.
      await page.locator('[value=Grau]').dispatchEvent('click');
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('tp:farbe-wechsel', { detail: { variantId: '2' } })));
      await page.waitForFunction(() => /grau\.png/.test(document.querySelector('pattern image').getAttribute('href')));
      assert.equal(await page.locator('.tp-ek__groesse-preis').count(), 0);
      assert.equal(await page.locator('[data-w="160"]').getAttribute('hidden'), null);
      await page.evaluate(() => {
        const el = document.querySelector('[data-tp-mass-neu]');
        el.innerHTML = el.innerHTML.replace('variant=1', 'variant=2').replace('423,20', '399,00');
      });
      await page.waitForSelector('[data-w="160"] .tp-ek__groesse-preis');
      assert.equal(await page.textContent('[data-w="160"] .tp-ek__groesse-preis'), '399,00 €');

      // Eigenes Mass des Kunden (mehrere Raeume): bleibt stehen, auch ohne Preis in der Tabelle.
      await page.evaluate(() => {
        document.querySelector('[data-groessen]').innerHTML = '<button type="button" data-w="187" data-l="243" data-eigen>187 × 243</button>';
      });
      await page.waitForTimeout(50);
      assert.equal(await page.locator('[data-w="187"]').getAttribute('hidden'), null);

      // Anfrageform: Konfigurator verborgen, Muster und Beratung stehen unter der Anfrage.
      const davor = () => page.evaluate(() => document.querySelector('[data-kaufweg-fuss]').previousElementSibling.getAttributeNames().join());
      const verbergen = (an) => page.evaluate((v) => {
        document.querySelector('[data-konfig]').hidden = v;
        document.querySelector('[data-anfrage]').hidden = !v;
      }, an);
      await verbergen(true);
      await page.waitForFunction(() => document.querySelector('[data-kaufweg-fuss]').previousElementSibling.matches('[data-anfrage]'));
      assert.equal(await page.locator('[data-kaufweg-fuss]').isVisible(), true);
      await verbergen(false);
      await page.waitForFunction(() => document.querySelector('[data-konfig]').contains(document.querySelector('[data-kaufweg-fuss]')));
      assert.equal(await davor(), 'data-kante-klappe');
      assert.equal(await page.evaluate(() => document.querySelector('[data-kaufweg-fuss]').nextElementSibling.className), 'danach');

      // Kantenvergleich: geschlossen, oeffnet sich ueber den Sprunglink und per Adresse.
      await page.locator('.sprung').click();
      assert.equal(await page.locator('[data-kante-klappe]').getAttribute('open'), '');
      await laden('?x=1#tp-ek-kanten');
      assert.equal(await page.locator('[data-kante-klappe]').getAttribute('open'), '');
      await page.close();
      console.log(engine.name(), 'Kaufweg bestanden bei', width);
    }
  } finally {
    await browser.close();
  }
}
