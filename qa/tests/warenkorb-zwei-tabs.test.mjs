// Issue 3566: Warenkorb in zwei Tabs. Tab 1 zeigt einen alten Stand, Tab 2 aendert ihn, dann
// "Zur Kasse" in Tab 1. HAELT DEN IST-STAND FEST, keine Sollvorgabe: Befund und Vorschlag in
// docs/audits/2026-12-31-warenkorb-zwei-tabs.md. Wird #3566 behoben, aendern sich die mit
// BEFUND markierten Erwartungen. Die Kasse ist simuliert (fixtures/warenkorb-attrappe.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { faelle } from './fixtures/warenkorb-attrappe.mjs';

// Tab 1 wieder nach vorn: Der Browser meldet visibilitychange, pageshow kommt nicht.
const zurueckZuTab1 = async (tab) => {
  await tab.page.bringToFront();
  await tab.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await tab.page.waitForTimeout(300);
};

faelle(test, { chromium, webkit }, 'Warenkorb in zwei Tabs', (fall) => {
  for (const breite of [390, 1440]) {
    fall(`${breite} px, Menge in Tab 2 erhoeht`, { breite }, async (s, tab1) => {
      const tab2 = await s.tab();
      await tab2.plus('b');
      await tab2.ruhe(1);
      assert.equal(s.inhalt(), 'a=600 k=1000 b=2');
      await zurueckZuTab1(tab1);
      assert.equal(s.abrufe, 0, 'BEFUND: Tab 1 holt den neuen Stand nicht');
      assert.equal(await tab1.sieht(), 'a=600 k=1000 b=1', 'BEFUND: Tab 1 zeigt den alten Stand');
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.formular, [{ 'b:3': 1 }]);
      assert.deepEqual(s.kasse, ['a=600 k=1000 b=1'], 'BEFUND: die Menge aus Tab 2 ist ueberschrieben');
    });

    fall(`${breite} px, Stueckware in Tab 2 entfernt`, { breite }, async (s, tab1) => {
      const tab2 = await s.tab();
      await tab2.weg('b');
      await tab2.ruhe(1);
      await zurueckZuTab1(tab1);
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), '422', 'BEFUND: Fehlerseite statt Kasse');
      assert.deepEqual(s.kasse, []);
      assert.equal(s.inhalt(), 'a=600 k=1000', 'der Warenkorb bleibt richtig');
    });

    fall(`${breite} px, Teppich nach Mass in Tab 2 entfernt`, { breite }, async (s, tab1) => {
      const tab2 = await s.tab();
      await tab2.weg('a');
      await tab2.ruhe(1);
      await zurueckZuTab1(tab1);
      assert.equal(await tab1.sieht(), 'a=600 k=1000 b=1');
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['b=1'], 'BEFUND: Kasse ohne den Teppich, den Tab 1 noch zeigt');
    });

    fall(`${breite} px, Artikel in Tab 2 dazugelegt`, { breite }, async (s, tab1) => {
      s.korb.unshift({ key: 'n:9', menge: 4 });
      await zurueckZuTab1(tab1);
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['n=4 a=600 k=1000 b=1'], 'BEFUND: der neue Artikel geht mit, ohne dass Tab 1 ihn zeigt; keine Menge verrutscht');
    });

    fall(`${breite} px, Tab 1 aendert selbst etwas: danach zeigt er den ganzen aktuellen Stand`, { breite }, async (s, tab1) => {
      s.korb.unshift({ key: 'n:9', menge: 4 });
      await tab1.plus('b');
      await tab1.ruhe(1);
      assert.equal(await tab1.sieht(), 'n=4 a=600 k=1000 b=2');
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['n=4 a=600 k=1000 b=2']);
    });
  }
});
