// Kaufbereich als Stichpunkte (Inhaber 2026-12-06, ersetzt die Regel vom
// 2026-12-04 "Lieferzeit zwischen Gesamtpreis und Kaufknopf"): Unter dem
// Gesamtpreis folgt direkt der Kaufknopf, darunter der Musterknopf und dann
// eine Haekchen-Liste mit Lieferzeit, Versand, Abholung/Zahlung und Verlegung.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const rechner = (readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8'));

test('Rollenware: Gesamtpreis, Kaufknopf, Muster, dann Haekchen-Liste mit Lieferzeit', () => {
  const gesamt = rechner.indexOf('data-total>');
  const knopf = rechner.indexOf('data-cta data-add-to-cart');
  const muster = rechner.indexOf('<a class="tp-rwc-muster"');
  const liste = rechner.indexOf('<ul class="tp-rwc-haken"');
  assert.ok(gesamt > 0 && knopf > 0 && muster > 0 && liste > 0, 'Anker fehlt');
  assert.ok(gesamt < knopf && knopf < muster && muster < liste, 'Reihenfolge Gesamt > Kaufknopf > Muster > Liste');
  assert.equal(rechner.split('<ul class="tp-rwc-haken"').length - 1, 1, 'Liste steht genau einmal');
  assert.ok(!rechner.includes('<p class="tp-rwc-infozeile"'), 'keine Infozeile mehr ueber dem Kaufknopf');
  const inhalt = rechner.slice(liste, rechner.indexOf('</ul>', liste));
  assert.match(inhalt, /render 'tp-lieferzeit', text: block\.settings\.lieferzeit, product: product, kontext: 'rechner'/);
  assert.match(inhalt, /render 'tp-zahlung-abholung', kontext: 'liste'/);
  assert.match(inhalt, /data-rwc-verlegung/);
});

test('Angebotskasten erst ab 25 m2, Link zur Kontaktseite mit thema=angebot', () => {
  assert.match(rechner, /<a class="tp-rwc-angebot" href="\/pages\/kontakt\?thema=angebot&amp;produkt=[^"]*" data-rwc-angebot data-tp-produktberatung="auswahl"[^>]* hidden>/);
  assert.match(rechner, /var ANGEBOT_AB_QM = 25;/);
  assert.match(rechner, /angebotBox\.hidden = !\(billedArea >= ANGEBOT_AB_QM\);/);
});
