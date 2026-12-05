// Teppich nach Mass ausserhalb der Aktion: der automatische Rabatt trifft die
// Servicezeilen trotzdem (Shopify rechnet je Warenkorbzeile). Der Konfigurator
// zeigt deshalb den Service-Abzug auch dort (Befund 05.12.2026: Velory 90 x 140,
// Seite 151,66 EUR, Warenkorb 137,86 EUR).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const lies = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const js = lies('assets/tp-einfass-konfigurator.js');
const daten = lies('snippets/tp-mass-formzuschlag-daten.liquid');

test('Daten liefern den Service-Satz unabhaengig vom Produkt', () => {
  assert.match(daten, /render 'tp-aktion-service'/);
  assert.match(daten, /"aktion_service_promille": \{\{ tmfz_service \}\}/);
});

test('Material- und Serviceabzug werden getrennt gerechnet', () => {
  assert.match(js, /var servicePromille = parseInt\(d\.aktion_service_promille, 10\) \|\| 0;/);
  assert.match(js, /var materialPromille = \(aktionPromille > 0 && !\(parseInt\(target\.compare_at_price, 10\) > preis\)\) \? aktionPromille : 0;/);
  assert.match(js, /promille: materialPromille, service: false/);
  assert.match(js, /promille: aktionService \? aktionPromille : servicePromille, service: true/);
});

test('Rechnung: Kettelservice 4,60 lfm zu 0,19 EUR je 0,01 lfm, 191 Promille', () => {
  const require = createRequire(import.meta.url);
  const g = {};
  new Function('window', 'module', lies('assets/tp-masstepich-rechnung.js') + '\nreturn window;')(g, undefined);
  const M = g.TPMass || globalThis.TPMass;
  // 460 Einheiten x floor(19 x 0,191) = 460 x 3 = 1380 Cent = 13,80 EUR (87,40 -> 73,60)
  assert.equal(M.aktionAbzugCent({ menge: 0, preisCent: 0, kanteEinheiten: 460, kettelCent: 19, pauschaleCent: 0, promille: 191, service: true }), 1380);
});
