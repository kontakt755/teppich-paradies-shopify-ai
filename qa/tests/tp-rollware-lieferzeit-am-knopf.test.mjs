// Kaufweg (Inhaber 2026-12-04): Im Rollenware-Rechner steht die Zeile mit
// Lieferzeit und Versand zwischen Gesamtpreis und Kaufknopf - nicht mehr
// unter Verlegung, Skizze und Muster.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const rechner = readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8');

test('Rollenware: Gesamtpreis, dann Lieferzeit-Zeile, dann Kaufknopf', () => {
  const gesamt = rechner.indexOf('data-total>');
  const zeile = rechner.indexOf('<p class="tp-rwc-infozeile"');
  const knopf = rechner.indexOf('data-cta data-add-to-cart');
  assert.ok(gesamt > 0 && zeile > 0 && knopf > 0, 'Anker fehlt');
  assert.ok(gesamt < zeile && zeile < knopf, 'Lieferzeit-Zeile steht zwischen Gesamtpreis und Kaufknopf');
  assert.equal(rechner.split('<p class="tp-rwc-infozeile"').length - 1, 1, 'Zeile steht genau einmal');
  const inhalt = rechner.slice(zeile, rechner.indexOf('</p>', zeile));
  assert.match(inhalt, /render 'tp-lieferzeit', text: block\.settings\.lieferzeit, product: product, kontext: 'rechner'/);
});
