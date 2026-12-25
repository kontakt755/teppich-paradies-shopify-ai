import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';
import { hauptKaufknopf } from '../kaufknopf.mjs';

const { executablePath } = resolveBrowserExecutable({ playwrightChromium: chromium });
const skip = executablePath ? false : 'kein Chromium vorhanden';
const lesen = pfad => fs.readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');

const leiste = '<div role="region" aria-label="Leiste" style="position:fixed;bottom:0"><button data-ort="leiste">In den Warenkorb</button></div>';
const kaufbereich = knoepfe => `<div data-testid="product-information-details" style="margin:2000px 0">${knoepfe}</div>`;

// Endet der Browser waehrend newPage(), antwortet Playwright nie (gemessen 25.12.2026). Ohne Obergrenze
// haengt dann der ganze Lauf statt rot zu werden. Normal unter 1 s, unter Volllast wenige Sekunden.
const LAUF_MS = 90_000;
const mitFrist = (vorgang, ms) => {
  let uhr;
  return Promise.race([vorgang, new Promise((_, fehler) => { uhr = setTimeout(() => fehler(new Error(`Test nach ${ms / 1000} s nicht fertig`)), ms); })]).finally(() => clearTimeout(uhr));
};

async function mitSeite(body, pruefung, { laufMs = LAUF_MS } = {}) {
  const browser = await chromium.launch({ executablePath });
  try {
    return await mitFrist((async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.setContent(`<!doctype html><main>${body}</main>`);
      return pruefung(page);
    })(), laufMs);
  } finally { await browser.close(); }
}

test('sichtbare Kaufleiste mit gleichem Namen: der Hauptknopf wird eindeutig getroffen', { skip }, async () => {
  await mitSeite(leiste + kaufbereich('<button data-ort="haupt">In den Warenkorb</button>'), async page => {
    assert.equal(await page.getByRole('button', { name: 'In den Warenkorb', exact: true }).count(), 2);
    const knopf = hauptKaufknopf(page);
    assert.equal(await knopf.count(), 1);
    assert.equal(await knopf.getAttribute('data-ort'), 'haupt');
    await knopf.click({ timeout: 5_000 });
  });
});

// Nur die abgelaufene Wartezeit belegt, dass der Knopf fehlt. Endet der Browser vorher, scheitert der
// Klick auch, aber mit "Target ... closed" - das muss den Test rot machen (Issue #3637).
async function klickFindetNichts(page, wartezeit = 500) {
  const fehler = await hauptKaufknopf(page).click({ timeout: wartezeit }).then(() => null, e => e);
  assert.equal(fehler?.name, 'TimeoutError', `Klick endete anders als erwartet: ${fehler ? fehler.message : 'er gelang'}`);
}

test('fehlt der Hauptknopf, ersetzt ihn die Leiste nicht', { skip }, async () => {
  await mitSeite(leiste + kaufbereich('<button>Anfragen</button>'), async page => {
    assert.equal(await hauptKaufknopf(page).count(), 0);
    await klickFindetNichts(page);
  });
});

test('Gegenprobe: endet der Browser waehrend des Wartens, gilt das nicht als fehlender Hauptknopf', { skip }, async () => {
  await mitSeite(leiste + kaufbereich('<button>Anfragen</button>'), async page => {
    // Lange Wartezeit: Ein ueberlasteter Browser braucht nach dem Schliessbefehl auch einmal ueber 500 ms.
    const pruefung = klickFindetNichts(page, 30_000);
    const ende = page.context().browser().close();
    await assert.rejects(pruefung, /closed/);
    await ende;
  });
});

test('Gegenprobe: antwortet der Browser nie, endet der Test nach der Obergrenze rot', { skip, timeout: 180_000 }, async () => {
  await assert.rejects(mitSeite('', () => new Promise(() => {}), { laufMs: 50 }), /nicht fertig/);
});

test('Kaufbereich im Theme traegt die Kennung, der Verkaufstest nutzt den Hauptknopf', () => {
  assert.match(lesen('blocks/_product-details.liquid'), /data-testid="product-information-details"/);
  const sales = lesen('qa/run-sales-readiness.mjs');
  assert.match(sales, /zentriertKlicken\(hauptKaufknopf\(page\)/);
  assert.doesNotMatch(sales, /page\.getByRole\('button', \{ name: 'In den Warenkorb'/);
});
