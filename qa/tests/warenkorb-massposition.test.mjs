// Issue 2996: Teppich nach Mass am Handy entfernen (Teppich und Kettelservice gehen
// zusammen), auch bei Netzabbruch und direkt nach dem Einlegen; dazu die Messung
// "Zur Kasse" bei Neuzeichnung. Aufbau: fixtures/warenkorb-attrappe.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { MASS, STUECK, faelle } from './fixtures/warenkorb-attrappe.mjs';

faelle(test, { chromium, webkit }, 'Massposition im Warenkorb', (fall) => {
  for (const breite of [390, 1440]) {
    fall(`${breite} px, Teppich entfernt: Kettelservice geht mit, eine Anfrage, Stueckware bleibt`, { breite }, async (s, tab) => {
      await tab.weg('a');
      await tab.ruhe(1);
      assert.deepEqual(s.anfragen, [{ 'a:1': 0, 'k:2': 0 }]);
      assert.equal(await tab.sieht(), 'b=1');
      await tab.zurKasse();
      assert.equal(await tab.ziel(), 'Kasse');
      assert.deepEqual(s.kasse, ['b=1']);
    });
  }

  fall('Netzabbruch: beide Zeilen zurueck, Meldung am Teppich, nicht erneut gesendet', { antworten: [{ art: 'netz', ms: 700 }] }, async (s, tab) => {
    await tab.weg('a');
    await tab.ruhe(1);
    assert.equal(await tab.sieht(), 'a=600! k=1000 b=1');
    assert.equal(s.abrufe, 0);
  });

  fall('Gespeichert, Antwort verloren: erster Tipp zeigt den echten Warenkorb, erst der zweite geht zur Kasse', { antworten: [{ art: 'verloren' }] }, async (s, tab) => {
    await tab.weg('a');
    await tab.ruhe(1);
    assert.equal(await tab.sieht(), 'a=600! k=1000 b=1');
    const geladen = tab.page.waitForEvent('domcontentloaded');
    await tab.zurKasse();
    await geladen;
    await tab.page.waitForFunction(() => window.bereit);
    assert.deepEqual(s.formular, []);
    assert.equal(await tab.sieht(), 'b=1');
    await tab.zurKasse();
    assert.equal(await tab.ziel(), 'Kasse');
    assert.deepEqual(s.kasse, ['b=1']);
  });

  // component.js beobachtet Aenderungen erst, wenn der Browser Leerlauf hatte. Davor kannte
  // refs die gerade dazugekommenen Zeilen nicht: Der Kettelservice blieb allein zurueck und
  // sperrte die Kasse, ein Plus ging verloren.
  fall('Seite noch beschaeftigt, Teppich gerade dazugekommen und gleich entfernt: Kettelservice geht mit', { korb: [STUECK], ohneLeerlauf: true }, async (s, tab) => {
    s.korb.unshift(...MASS.map((z) => ({ ...z })));
    await tab.fremdZeichnen();
    await tab.weg('a');
    await tab.ruhe(1);
    assert.deepEqual(s.anfragen, [{ 'a:1': 0, 'k:2': 0 }]);
    assert.equal(await tab.sieht(), 'b=1');
  });

  fall('Seite noch beschaeftigt, Artikel gerade dazugekommen: Plus geht nicht verloren', { korb: [STUECK], ohneLeerlauf: true }, async (s, tab) => {
    s.korb.push({ key: 'n:9', menge: 1 });
    await tab.fremdZeichnen();
    await tab.plus('n');
    await tab.ruhe(1);
    assert.deepEqual(s.anfragen, [{ 'n:9': 2 }]);
    assert.equal(await tab.sieht(), 'b=1 n=2');
  });

  // Das Neuzeichnen nahm den Ladekreis weg, an dem die Messung "schon gezaehlt" erkennt.
  fall('Tipp auf "Zur Kasse" wartet, der Warenkorb wird neu gezeichnet, noch ein Tipp: zaehlt einmal', { halten: 'aenderung' }, async (s, tab) => {
    await tab.plus('b');
    await tab.zurKasse();
    await s.bis(() => s.anfragen.length === 1, 'Menge unterwegs');
    await tab.fremdZeichnen();
    assert.equal(await tab.beschaeftigt(), 'true', 'Ladekreis weg, obwohl der Tipp noch wartet');
    await tab.zurKasse();
    assert.deepEqual(s.formular, [], 'zu frueh zur Kasse');
    s.freigeben();
    assert.equal(await tab.ziel(), 'Kasse');
    assert.equal(s.klicks, 1);
    assert.deepEqual(s.kasse, ['a=600 k=1000 b=2']);
  });

  fall('Kasse laedt langsam, der Warenkorb wird neu gezeichnet, noch ein Tipp: zaehlt einmal', { halten: 'kasse' }, async (s, tab) => {
    await tab.nachKassentipp();
    await tab.zurKasse();
    await s.bis(() => s.formular.length && s.probe, 'Kasse angefragt, neu gezeichnet und noch einmal getippt');
    assert.equal(s.probe, 'true', 'Ladekreis weg, obwohl die Kasse noch laedt');
    s.freigeben();
    assert.equal(await tab.ziel(), 'Kasse');
    assert.equal(s.klicks, 1);
  });

  fall('Neu gezeichnet ohne Tipp auf "Zur Kasse": kein Ladekreis', {}, async (s, tab) => {
    await tab.fremdZeichnen();
    assert.equal(await tab.beschaeftigt(), null);
    await tab.zurKasse();
    assert.equal(await tab.ziel(), 'Kasse');
    assert.equal(s.klicks, 1);
  });

  fall('Zweites Entfernen waehrend der Sperre: trifft nie einen anderen Artikel, danach geht es', { korb: [...MASS, STUECK, { key: 'c:4', menge: 1 }], halten: 'aenderung' }, async (s, tab) => {
    await tab.weg('a');
    await s.bis(() => s.anfragen.length === 1, 'Entfernen unterwegs');
    await tab.weg('b');
    s.freigeben();
    await tab.ruhe(1);
    assert.equal(await tab.sieht(), 'b=1 c=1');
    await tab.weg('b');
    await tab.ruhe(2);
    assert.deepEqual(s.anfragen[1], { 'b:3': 0 });
    assert.equal(await tab.sieht(), 'c=1');
  });
});
