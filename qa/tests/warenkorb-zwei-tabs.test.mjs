// Issue 3566: Warenkorb in zwei Tabs. Tab 1 zeigt einen alten Stand, Tab 2 aendert ihn, dann
// "Zur Kasse" in Tab 1. Bis Januar 2027 schickte Tab 1 seine alten Mengen mit und setzte die
// neuen still zurueck. Die Kasse ist simuliert (fixtures/warenkorb-attrappe.mjs), ihre Antworten
// sind am 31.12.2026 im echten Shop gemessen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { STUECK, faelle } from './fixtures/warenkorb-attrappe.mjs';

// Tab 1 wieder nach vorn: Der Browser meldet visibilitychange, pageshow kommt nicht.
const zurueckZuTab1 = async (tab) => {
  await tab.page.bringToFront();
  await tab.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await tab.page.waitForTimeout(300);
};
const ZWEI = [STUECK, { key: 'c:4', menge: 1 }];

faelle(test, { chromium, webkit }, 'Warenkorb in zwei Tabs', (fall) => {
  for (const breite of [390, 1440]) {
    fall(`${breite} px, Menge in Tab 2 erhoeht: sie bleibt`, { breite }, async (s, tab1) => {
      const tab2 = await s.tab();
      await tab2.plus('b');
      await tab2.ruhe(1);
      assert.equal(s.inhalt(), 'a=600 k=1000 b=2');
      await zurueckZuTab1(tab1);
      assert.equal(s.abrufe, 0, 'kein zusaetzlicher Abruf');
      assert.equal(await tab1.sieht(), 'a=600 k=1000 b=1', 'bekannte Grenze: Tab 1 zeigt noch den alten Stand');
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.formular, [{}]);
      assert.deepEqual(s.kasse, ['a=600 k=1000 b=2']);
    });

    fall(`${breite} px, in Tab 2 eine Zeile entfernt und eine andere geaendert: Kasse statt Fehlerseite`, { breite, korb: ZWEI }, async (s, tab1) => {
      const tab2 = await s.tab();
      await tab2.weg('b');
      await tab2.ruhe(1);
      await tab2.plus('c');
      await tab2.ruhe(2);
      await zurueckZuTab1(tab1);
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['c=2']);
    });

    fall(`${breite} px, Warenkorb in Tab 2 geleert: keine Fehlerseite, keine Kasse`, { breite, korb: [STUECK] }, async (s, tab1) => {
      const tab2 = await s.tab();
      await tab2.weg('b');
      await tab2.ruhe(1);
      await zurueckZuTab1(tab1);
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Startseite');
      assert.deepEqual(s.kasse, []);
    });

    fall(`${breite} px, Teppich nach Mass in Tab 2 entfernt`, { breite }, async (s, tab1) => {
      const tab2 = await s.tab();
      await tab2.weg('a');
      await tab2.ruhe(1);
      await zurueckZuTab1(tab1);
      assert.equal(await tab1.sieht(), 'a=600 k=1000 b=1');
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['b=1']);
    });

    fall(`${breite} px, Artikel in Tab 2 dazugelegt`, { breite }, async (s, tab1) => {
      s.korb.unshift({ key: 'n:9', menge: 4 });
      await zurueckZuTab1(tab1);
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['n=4 a=600 k=1000 b=1'], 'keine Menge verrutscht');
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

    // Nur ein Tab: Was der Kunde sieht, aber nicht sicher gespeichert ist, geht weiter mit.
    fall(`${breite} px, ein Tab, Plus und sofort "Zur Kasse"`, { breite }, async (s, tab1) => {
      await tab1.plus('b');
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['a=600 k=1000 b=2']);
    });

    fall(`${breite} px, ein Tab, Menge gespeichert, Antwort verloren: es gilt die gezeigte Menge`, { breite, antworten: [{ art: 'verloren' }] }, async (s, tab1) => {
      await tab1.plus('b');
      await tab1.ruhe(1);
      assert.equal(s.inhalt(), 'a=600 k=1000 b=2');
      assert.match(await tab1.sieht(), /b=1/);
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.formular, [{ 'b:3': 1 }]);
      assert.deepEqual(s.kasse, ['a=600 k=1000 b=1']);
    });

    fall(`${breite} px, Antwort zu b verloren, Tab 2 aendert c: nur b geht mit, c bleibt neu`, { breite, korb: ZWEI, antworten: [{ art: 'verloren' }] }, async (s, tab1) => {
      await tab1.plus('b');
      await tab1.ruhe(1);
      const tab2 = await s.tab();
      await tab2.plus('c');
      await tab2.ruhe(2);
      assert.equal(s.inhalt(), 'b=2 c=2');
      await zurueckZuTab1(tab1);
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.formular, [{ 'b:3': 1 }]);
      assert.deepEqual(s.kasse, ['b=1 c=2']);
    });

    fall(`${breite} px, ein Tab, Menge getippt, ohne dass der Mengenwaehler sie meldet: sie geht mit`, { breite }, async (s, tab1) => {
      await tab1.page.evaluate(() => { document.querySelector('[data-key^="b:"] input').value = '7'; });
      await tab1.zurKasse();
      assert.equal(await tab1.ziel(), 'Kasse');
      assert.deepEqual(s.formular, [{ 'b:3': 7 }]);
      assert.deepEqual(s.kasse, ['a=600 k=1000 b=7']);
    });
  }
});
