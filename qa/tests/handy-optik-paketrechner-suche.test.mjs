// Handy-Rundgang 29.12.2026: Darstellungsfehler bei 390 px im Paketrechner und in den
// Suchvorschlaegen. Echte Stile aus dem Theme, gemessen in Chromium.
// - "z. B. 18,00" sah aus wie eine eingetragene Flaeche (fett, fast schwarz)
// - Fokusrahmen des Flaechenfelds lief durch die Einheit "m²"
// - "Gesamtfläche" klebte bei mehreren Raeumen am Ergebnis
// - "inkl. Zuschnitt und Pauschale" war in den Suchvorschlaegen rechts abgeschnitten
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const pfad = resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath;
const SKALA = ':root{--tp-fs-xs:13px;--tp-fs-sm:14px;--tp-fs-md:16px;--tp-fs-lg:18px;--color-foreground-rgb:51 51 51;--color-foreground:rgb(0 0 0 / .81)}'
  + '*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}'
  // Grundregeln aus assets/base.css
  + 'input::placeholder{color:#333}*:focus-visible{outline:1px solid currentcolor;outline-offset:3px}';
const stylesheet = (datei) => lies(datei).match(/{%-?\s*stylesheet\s*-?%}([\s\S]*?){%-?\s*endstylesheet\s*-?%}/)[1];

async function seite(css, body, messen) {
  const browser = await chromium.launch({ executablePath: pfad });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${SKALA}${css}</style>${body}`);
    return await messen(page);
  } finally { await browser.close(); }
}
const skip = pfad ? false : 'kein Chromium vorhanden';

test('Paketrechner: Beispielwert ist hell und normal, der Fokusrahmen bleibt im Feld', { skip }, async () => {
  const css = lies('blocks/paket-auswahl.liquid').match(/(?:<style>|{%-?\s*style\s*-?%})([\s\S]*?)(?:<\/style>|{%-?\s*endstyle\s*-?%})/)[1].replaceAll('{{ package_selector_id }}', 'x');
  const r = await seite(css, `<div class="carpet-package-x"><div class="carpet-package__input-row-x">
    <button class="carpet-package__button-x">−</button><input class="carpet-package__input-x" placeholder="z. B. 18,00">
    <span class="carpet-package__input-unit-x">m²</span><button class="carpet-package__button-x">+</button></div></div>`, async (page) => {
    await page.locator('input').focus();
    return page.evaluate(() => {
      const feld = document.querySelector('input');
      const p = getComputedStyle(feld, '::placeholder');
      const s = getComputedStyle(feld);
      const rahmen = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
      return { farbe: p.color.match(/[\d.]+/g).map(Number), gewicht: p.fontWeight, wert: s.fontWeight, rahmen, art: s.outlineStyle,
        rechts: feld.getBoundingClientRect().right + rahmen, einheit: document.querySelector('span').getBoundingClientRect().left };
    });
  });
  assert.equal(r.gewicht, '400');
  assert.equal(r.wert, '700', 'eingetragene Werte bleiben fett');
  // Kontrast auf weissem Feld
  const [rot, , , alpha = 1] = r.farbe;
  const grau = (rot * alpha + 255 * (1 - alpha)) / 255;
  const hell = grau <= 0.03928 ? grau / 12.92 : ((grau + 0.055) / 1.055) ** 2.4;
  const kontrast = 1.05 / (hell + 0.05);
  assert.ok(kontrast >= 4.5, `Kontrast ${kontrast.toFixed(2)}`);
  assert.ok(grau * 255 > 80, 'deutlich heller als ein eingetragener Wert');
  assert.equal(r.art, 'solid', 'Fokusrahmen bleibt sichtbar');
  assert.ok(r.rechts <= r.einheit, `Rahmen endet bei ${r.rechts}, "m²" beginnt bei ${r.einheit}`);
});

test('Raumliste: Abstand zwischen "Gesamtfläche" und dem Ergebnis aus zwei Flaechen', { skip }, async () => {
  const luecke = await seite(stylesheet('snippets/tp-raummass.liquid'),
    '<div style="width:304px"><div class="tp-rm__summe"><span>Gesamtfläche</span><strong>22,45 m² aus 2 Flächen, zusammen gerechnet</strong></div></div>',
    (page) => page.evaluate(() => document.querySelector('strong').getBoundingClientRect().left - document.querySelector('span').getBoundingClientRect().right));
  assert.ok(luecke >= 8, `Abstand ${luecke} px`);
});

test('Suchvorschlaege: Beispielmass bricht um, der Preis bleibt zusammen', { skip }, async () => {
  const r = await seite(stylesheet('snippets/tp-suche-ergebnisse.liquid') + stylesheet('blocks/price.liquid'),
    `<div id="kasten" style="width:290px"><span class="tp-se__preis" style="display:block"><span class="tp-ab-preis">
      <span class="tp-ab-preis__haupt"><span class="tp-ab-preis__ab">ab</span><span class="tp-ab-preis__betrag">60,89 €</span></span>
      <span class="tp-ab-preis__grund">z.&nbsp;B. 60&nbsp;×&nbsp;90&nbsp;cm, <span class="tp-ab-preis__inkl">inkl. Zuschnitt und Pauschale</span></span></span></span></div>`,
    (page) => page.evaluate(() => {
      const kasten = document.querySelector('#kasten').getBoundingClientRect();
      return { rechts: kasten.right, inkl: document.querySelector('.tp-ab-preis__inkl').getBoundingClientRect().right,
        betrag: getComputedStyle(document.querySelector('.tp-ab-preis__betrag')).whiteSpace };
    }));
  assert.ok(r.inkl <= r.rechts + 0.5, `Text endet bei ${r.inkl}, Kasten bei ${r.rechts}`);
  assert.equal(r.betrag, 'nowrap');
});
