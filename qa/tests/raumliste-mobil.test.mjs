import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import puppeteer from 'puppeteer';

test('Paketware mobil: direkte Eingabe vor Skriptstart und zwei Räume nach dem Laden', async () => {
  const lesen = pfad => readFileSync(new URL('../../' + pfad, import.meta.url), 'utf8');
  const quelle = lesen('snippets/tp-raummass.liquid');
  const html = quelle.match(/<details class="tp-rm tp-rm--paket"[\s\S]*?<\/details>/)[0].replaceAll('{{ id }}', 'test');
  const css = quelle.split('{% stylesheet %}')[1].split('{% endstylesheet %}')[0];
  const browser = await puppeteer.launch({ headless: true });
  try {
    for (const width of [375, 390]) {
      const page = await browser.newPage();
      await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true });
      await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}' + css +
        '</style><div class="tp-paket-auswahl"><input data-sqm-input>' + html + '</div>');
      await page.tap('summary');
      const sichtbar = sel => page.$eval(sel, el => el.getClientRects().length > 0);
      assert.equal(await sichtbar('[data-rm-add]'), false);
      assert.equal(await sichtbar('.tp-rm__ladehinweis'), true);
      await page.type('[data-sqm-input]', '12');
      await page.addScriptTag({ content: lesen('assets/tp-raummass.js') });
      const flaeche = () => page.$eval('[data-sqm-input]', el => el.value);
      assert.equal(await flaeche(), '12');
      assert.equal(await sichtbar('.tp-rm__ladehinweis'), false);
      assert.equal(await sichtbar('[data-rm-add]'), true);
      await page.tap('[data-rm-add]');
      const zeilen = await page.$$('[data-rm-zeile]');
      assert.equal(zeilen.length, 2);
      for (const [i, b, l] of [[0, '350', '400'], [1, '200', '200']]) {
        await (await zeilen[i].$('[data-rm-b]')).type(b);
        await (await zeilen[i].$('[data-rm-l]')).type(l);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.tap('[data-rm-uebernehmen]');
      assert.equal(Number((await flaeche()).replace(',', '.')), 18);
      assert.equal(await page.$eval('details', el => el.open), false);
      await page.close();
    }
  } finally { await browser.close(); }
});
