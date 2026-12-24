// Was der Kunde oder ein Skript tut, waehrend ein gemerkter Kaufklick auf die neue
// Variante wartet. Dieselben Faelle laufen gegen den normalen Kaufknopf
// (kauf-waehrend-variantenwechsel.test.mjs) und gegen die eigenen Rechner
// (kauf-eigene-wege-variantenwechsel.test.mjs), damit beide gleich bleiben.
// `kauft`: Bleibt der Klick gueltig? `vor`: nach der Variantenwahl, vor dem Kaufklick. `feld`: Zahlenfeld des Weges, `zwischen`: gueltiger Wert auf dem Weg zum naechsten.
const alles = async (page, feld, text) => {
  await feld.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
};

export const EINGABEN = [
  { name: 'Kunde tippt eine Ziffer', kauft: false, tun: async ({ page, feld }) => { await feld.focus(); await page.keyboard.type('1'); } },
  { name: 'Kunde ersetzt den Wert und ist noch nicht fertig', kauft: false, tun: ({ page, feld, zwischen }) => alles(page, feld, zwischen) },
  { name: 'Kunde leert das Feld', kauft: false, tun: async ({ page, feld }) => { await feld.focus(); await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.press('Backspace'); } },
  { name: 'Kunde tippt auf Plus', kauft: false, plus: true, tun: ({ plus }) => plus.tap() },
  { name: 'Skript schreibt das Feld', kauft: true, tun: ({ feld }) => feld.evaluate((e) => {
    for (const art of ['input', 'change']) e.dispatchEvent(new Event(art, { bubbles: true }));
  }) },
  { name: 'Feld wird erst nach dem Klick verlassen (spaetes change)', kauft: true,
    vor: async ({ page, feld }) => {
      const wert = await feld.inputValue();
      await feld.evaluate((e, w) => { e.value = w; e.dispatchEvent(new Event('input', { bubbles: true })); }, wert.slice(0, -1));
      await alles(page, feld, wert);
      await page.evaluate(() => { window.spaet = false; document.addEventListener('change', (e) => { window.spaet ||= e.isTrusted; }, true); });
    },
    tun: async ({ page, feld }) => {
      if (await page.evaluate(() => window.spaet)) throw new Error('Vorbedingung fehlt: das Feld war schon verlassen');
      await feld.evaluate((e) => e.blur());
      await page.waitForFunction(() => window.spaet); // Vorbedingung: ein echtes change beim Verlassen
    } },
  { name: 'Kunde oeffnet einen Aufklapper neben dem Feld', kauft: true, tun: async ({ page, feld }) => {
    await feld.evaluate((e) => e.insertAdjacentHTML('afterend', '<button type="button" id="mehr" aria-expanded="false">Mehr</button>'));
    await page.locator('#mehr').tap();
  } },
  { name: 'Kunde tippt in einem anderen Seitenbereich', kauft: true, tun: async ({ page }) => {
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="shopify-section"><input id="fremd"></div>'));
    await page.locator('#fremd').focus();
    await page.keyboard.type('x');
  } },
];
