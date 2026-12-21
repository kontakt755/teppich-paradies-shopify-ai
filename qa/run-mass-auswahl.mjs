// Vom Shop unabhaengiger Bedienungstest. Lokal mit node qa/run-mass-auswahl.mjs.
import { chromium, firefox, webkit } from 'playwright-core';
import assert from 'node:assert/strict';

const engines = process.argv.includes('--firefox') ? [chromium, webkit, firefox] : [chromium, webkit];
for (const engine of engines) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    for (const width of [390, 1360]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true });
      page.setDefaultTimeout(3000);
      await page.route('https://beispiel.test/**', route => route.fulfill({
        contentType: 'text/html',
        body: `<a href="#tp-ek-kanten">Vergleich</a>
        <tp-farbauswahl data-host="tp-farben"><div data-tp-fa-option data-wert="Sand"><span data-tp-fa-bild><img src="/flach.jpg"></span></div></tp-farbauswahl>
        <tp-farben data-tp-farbwahl data-product-id="1">
          <label data-farb-item><input type="radio" name="farbe" value="Sand" checked><img src="/raum.jpg"></label>
          <label data-farb-item><input type="radio" name="farbe" value="Grau"><img src="/grau.jpg"></label>
          <label data-farb-item><input type="radio" name="farbe" value="Gesperrt" disabled></label>
        </tp-farben>
        <div class="tp-ek" data-tp-ek data-tp-ek-bereit="1">
          <script data-tp-auswahl-id="1" type="application/json" data-tp-ek-daten>{"varianten":[]}</script>
          <div data-schritt="form"><div data-formen>
            <label><input name="form" type="radio" value="oval" checked><span>Oval</span></label>
            <label><input name="form" type="radio" value="organisch"><span>Organisch</span></label>
          </div></div>
          <div data-konfig><div data-schritt="masse"><input data-breite><input data-laenge></div>
            <div id="tp-ek-kanten" data-schritt="kante">Vergleichsbilder</div>
          </div>
          <div data-anfrage hidden>Anfrage</div>
          <script>document.onchange = () => {
            document.querySelector('[data-anfrage]').hidden = !document.querySelector('[value=organisch]').checked;
            document.querySelector('[data-konfig]').hidden = !document.querySelector('[data-anfrage]').hidden;
          };</script>
        </div>`,
      }));
      async function laden(query = '') {
        await page.goto('https://beispiel.test/' + query);
        await page.addStyleTag({ path: 'assets/tp-mass-auswahl.css' });
        await page.addScriptTag({ path: 'assets/tp-mass-auswahl.js' });
      }
      await laden();
      assert.equal(await page.locator('.tp-wahl__farbe').count(), 2);
      assert.match(await page.getAttribute('.tp-wahl__foto img', 'src'), /flach.jpg/);
      await page.tap('.tp-wahl__farbe');
      await page.tap('[data-formen] label:first-child span');
      await page.fill('[data-breite]', '160');
      await page.tap('[data-ziel=farbe]');
      await page.tap('.tp-wahl__farbe:last-child');
      assert.equal(await page.inputValue('[data-breite]'), '160');
      await page.tap('[data-ziel=form]');
      await page.tap('[data-formen] label:last-child span');
      await page.waitForSelector('[data-anfrage]');
      assert.equal(await page.isVisible('[data-breite]'), false);
      await laden('?breite=160&laenge=230');
      assert(await page.isVisible('[data-breite]'));
      await laden();
      await page.tap('a');
      await page.waitForSelector('#tp-ek-kanten');
      await page.close();
      console.log(engine.name(), 'Auswahl bestanden bei', width);
    }
  } finally {
    await browser.close();
  }
}
