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

async function mitSeite(body, pruefung) {
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`<!doctype html><main>${body}</main>`);
    return await pruefung(page);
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

test('fehlt der Hauptknopf, ersetzt ihn die Leiste nicht', { skip }, async () => {
  await mitSeite(leiste + kaufbereich('<button>Anfragen</button>'), async page => {
    assert.equal(await hauptKaufknopf(page).count(), 0);
    await assert.rejects(hauptKaufknopf(page).click({ timeout: 500 }));
  });
});

test('Kaufbereich im Theme traegt die Kennung, der Verkaufstest nutzt den Hauptknopf', () => {
  assert.match(lesen('blocks/_product-details.liquid'), /data-testid="product-information-details"/);
  const sales = lesen('qa/run-sales-readiness.mjs');
  assert.match(sales, /zentriertKlicken\(hauptKaufknopf\(page\)/);
  assert.doesNotMatch(sales, /page\.getByRole\('button', \{ name: 'In den Warenkorb'/);
});
