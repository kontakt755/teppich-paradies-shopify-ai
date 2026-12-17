// Hero-Rechner (assets/tp-teppich-rechner.js): Art "fertig" rechnet die Pauschale
// mit und beachtet die Gewichtsgrenze - wie der Konfigurator auf der Produktseite.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const M = globalThis.TPMass;
const src = readFileSync(new URL('../../assets/tp-teppich-rechner.js', import.meta.url), 'utf8');
const start = src.indexOf('  function preisFuer(');
const ende = src.indexOf('\n  }\n', start) + 4;
assert.ok(start > 0 && ende > start, 'preisFuer nicht gefunden');
const preisFuer = vm.runInNewContext('(' + src.slice(start, ende).trim().replace(/^function preisFuer/, 'function') + ')');

// pauschale_ja: true = Art "fertig" ausserhalb der Vorlage einfassung (Daten-Snippet).
const fertig = { art: 'fertig', pauschale_ja: true, max_l: 600, mindest: 0, kg_qm: 4.4, max_kg: 30, farben: [{ id: 1, p: 99, alt: 0, w: 200 }] };

test('Hero-Rechner: fertig rechnet die Pauschale je Teppich mit', () => {
  const r = preisFuer(M, fertig, null, 150, 200, 1499);
  assert.equal(r.summe, 300 * 99 + 1499);
});

test('Hero-Rechner: fertig ohne kaufbare Pauschale hat keinen Preis', () => {
  assert.equal(preisFuer(M, fertig, null, 150, 200, null).passt, false);
});

test('Hero-Rechner: fertig ueber 30 kg passt nicht', () => {
  const r = preisFuer(M, fertig, null, 200, 400, 1499);
  assert.equal(r.passt, false);
  assert.equal(r.grund, 'mass');
});

test('Hero-Rechner: andere Arten unveraendert (keine Pauschale)', () => {
  const t = { ...fertig, art: 'cover', kg_qm: 0, max_kg: 0 };
  assert.equal(preisFuer(M, t, null, 150, 200, 1499).summe, 300 * 99);
});

// Premium-Teppiche mit Vorlage einfassung (Issue 2929): Art "fertig", aber der Konfigurator
// hat kein pauschale_produkt - der Warenkorb berechnet keine Pauschale (T04#0).
const premium = { art: 'fertig', pauschale_ja: false, max_l: 600, mindest: 12900, kg_qm: 4.4, max_kg: 30, farben: [{ id: 3, p: 129, alt: 0, w: 400 }] };

test('Hero-Rechner: fertig mit Vorlage einfassung - keine Pauschale, auch ohne kaufbare Pauschale ein Preis', () => {
  const r = preisFuer(M, premium, null, 200, 300, 1499);
  assert.equal(r.passt, true);
  assert.equal(r.summe, 77400);
  const ohnePauschale = preisFuer(M, premium, null, 200, 300, null);
  assert.equal(ohnePauschale.passt, true);
  assert.equal(ohnePauschale.summe, 77400);
});

test('Hero-Rechner: fertig mit Pauschale und Mindestpreis = M.rechnung (Pauschale nicht im Mindestpreis)', () => {
  const t = { ...premium, pauschale_ja: true };
  const rg = M.rechnung({ form: 'rechteck', w: 50, l: 50, preisCent: 129, mindestCent: 12900, kettelCent: 0, pauschaleCent: 1499 });
  const r = preisFuer(M, t, null, 50, 50, 1499);
  assert.equal(r.summe, rg.summeCent);
  assert.equal(r.summe, 12900 + 1499);
  assert.equal(r.mindest, true);
  // Inhaber: "99 € plus Pauschale" bei Mindestpreis 9900 ct.
  const neunundneunzig = preisFuer(M, { ...fertig, mindest: 9900 }, null, 50, 50, 1499);
  assert.equal(neunundneunzig.summe, 9900 + 1499);
});

test('Hero-Rechner: fertig ohne Pauschale mit Mindestpreis = 129 EUR', () => {
  const r = preisFuer(M, premium, null, 50, 50, 1499);
  assert.equal(r.summe, 12900);
  assert.equal(r.mindest, true);
});

test('Hero-Rechner: Karte nennt die Pauschale nur, wo sie gerechnet wird', () => {
  assert.match(src, /t\.art === 'fertig' && t\.pauschale_ja === true \? 'inkl\. Einfassung und Pauschale' : 'inkl\. Einfassung'/);
  assert.doesNotMatch(src, /t\.art === 'fertig' \? 'inkl\. Einfassung und Pauschale'/);
});

// service.kante_inklusive (Daten: "kante_inkl"): Kettelung steckt im m2-Preis.
const gekettelt = { art: 'ketteln', max_l: 600, mindest: 9900, kg_qm: 0, max_kg: 0, farben: [{ id: 2, p: 89, alt: 0, w: 400 }] };

test('Hero-Rechner: Ketteln ohne kante_inkl rechnet die Kante wie bisher', () => {
  assert.equal(preisFuer(M, gekettelt, 19, 200, 300, null).summe, 600 * 89 + 1000 * 19);
  assert.equal(preisFuer(M, gekettelt, null, 200, 300, null).passt, false, 'ohne Kettelpreis kein Preis');
  assert.equal(preisFuer(M, { ...gekettelt, kante_inkl: false }, 19, 200, 300, null).summe, 600 * 89 + 1000 * 19);
});

test('Hero-Rechner: kante_inkl rechnet nur die Flaeche, auch ohne Kettelpreis', () => {
  const t = { ...gekettelt, kante_inkl: true };
  assert.equal(preisFuer(M, t, 19, 200, 300, null).summe, 600 * 89);
  assert.equal(preisFuer(M, t, null, 200, 300, null).summe, 600 * 89);
});

test('Hero-Rechner: kante_inkl - Mindestpreis allein ueber die Flaeche', () => {
  const r = preisFuer(M, { ...gekettelt, kante_inkl: true }, 19, 50, 50, null);
  assert.equal(r.summe, Math.ceil(9900 / 89) * 89);
  assert.equal(r.mindest, true);
});

const startAdresse = src.indexOf('  function lesenAusAdresse(');
const endeAdresse = src.indexOf('\n  }\n', startAdresse) + 4;
const lesenAusAdresse = vm.runInNewContext('var MIN_CM = 50, MAX_EINGABE_CM = 2000; (' + src.slice(startAdresse, endeAdresse).trim().replace(/^function lesenAusAdresse/, 'function') + ')', { URLSearchParams });

test('Hero-Rechner: Mass aus der Adresse gilt nur vollstaendig und im erlaubten Bereich', () => {
  assert.equal(JSON.stringify(lesenAusAdresse('?breite=200&laenge=300')), '{"w":200,"l":300}');
  assert.equal(lesenAusAdresse('?breite=200'), null);
  assert.equal(lesenAusAdresse('?breite=40&laenge=300'), null);
  assert.equal(lesenAusAdresse('?breite=2001&laenge=300'), null);
  assert.equal(lesenAusAdresse('?breite=2x0&laenge=300'), null);
  assert.equal(lesenAusAdresse(''), null);
});

const startBereinigen = src.indexOf('  function adresseBereinigen(');
const endeBereinigen = src.indexOf('\n  }\n', startBereinigen) + 4;
function bereinigen(href, weitergabe) {
  const geschrieben = [];
  const fn = vm.runInNewContext('(' + src.slice(startBereinigen, endeBereinigen).trim().replace(/^function adresseBereinigen/, 'function') + ')', {
    URL,
    document: { querySelector: () => (weitergabe ? {} : null) },
    window: { location: { href }, history: { state: null, replaceState: (_, __, ziel) => geschrieben.push(ziel) } },
  });
  fn();
  return geschrieben;
}

test('Hero-Rechner: Mass verlaesst die Adresse, andere Parameter bleiben', () => {
  assert.deepEqual(bereinigen('https://shop.example/collections/teppich-nach-mass?breite=200&laenge=300&utm_source=google#auswahl'), ['/collections/teppich-nach-mass?utm_source=google#auswahl']);
  assert.deepEqual(bereinigen('https://shop.example/collections/teppich-nach-mass?breite=200&laenge=300'), ['/collections/teppich-nach-mass']);
});

test('Hero-Rechner: Kollektion mit Mass-Weitergabe behaelt das Mass in der Adresse', () => {
  assert.deepEqual(bereinigen('https://shop.example/collections/x?breite=200&laenge=300', true), []);
});
