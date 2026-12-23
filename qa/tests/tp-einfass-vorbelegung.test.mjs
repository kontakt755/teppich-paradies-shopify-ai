// Kaufweg (Inhaber 2026-12-04): Der Konfigurator "Teppich nach Mass" startet mit dem
// Einstiegsmass 80 x 150 cm, damit Preis, Lieferzeit und Kaufknopf sofort da sind.
// Geprueft wird die Regel dahinter:
//  - vorbelegt wird nur das Rechteck, nur in leere Felder, nie bei Raummass und nur,
//    wenn das Mass fuer das Produkt zulaessig ist;
//  - solange das Mass vorbelegt ist, meldet der Konfigurator kein Mass (Adresse,
//    Unterlagen-Vorschlag), der ab-Preis im Kopf bleibt stehen und die Kaufleiste
//    fuehrt zum Massfeld statt zu kaufen;
//  - es ist dasselbe Mass, fuer das der ab-Preis im Seitenkopf gilt.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');

const read = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const source = read('assets/tp-einfass-konfigurator.js');
const start = source.indexOf('    function vorbelegen() {');
const end = source.indexOf('    function massMelden(mass) {', start);
assert.ok(start > 0 && end > start, 'vorbelegen/vorbelegungEnde stehen vor massMelden');
const funktionen = source.slice(start, end);
const VORBELEGUNG = JSON.parse(source.match(/var VORBELEGUNG = (\{.+\});/)[1].replace(/(\w+):/g, '"$1":'));

function konfigurator({ art = 'ketteln', wort = 'teppich', form = 'rechteck', breite = '', laenge = '', maxW = 400, maxL = 1000, min = 50, konfigAus = false, klappweg = false } = {}) {
  const attribute = new Set();
  const ctx = vm.createContext({
    M: globalThis.TPMass, String, VORBELEGUNG, art, minCm: min, maxW, maxL, rollenRichtung: '',
    vorbelegt: false, klappweg, vorMass: null, d: { wort }, form: () => form, konfig: { hidden: konfigAus },
    inBreite: { value: breite }, inLaenge: { value: laenge },
    root: { setAttribute: (n) => attribute.add(n), removeAttribute: (n) => attribute.delete(n) },
  });
  vm.runInContext(funktionen, ctx);
  return { ctx, attribute };
}

test('Einstiegsmass ist das Mass des ab-Preises im Seitenkopf', () => {
  const ab = read('snippets/tp-teppich-ab-preis.liquid');
  const [teppich, matte] = ab.split("if tp_ab_wort == 'matte'");
  assert.match(teppich, new RegExp(`assign tp_ab_breite_cm = ${VORBELEGUNG.teppich.w}\\b`));
  assert.match(teppich, new RegExp(`assign tp_ab_laenge_cm = ${VORBELEGUNG.teppich.l}\\b`));
  assert.match(matte, new RegExp(`assign tp_ab_breite_cm = ${VORBELEGUNG.matte.w}\\b`));
  assert.match(matte, new RegExp(`assign tp_ab_laenge_cm = ${VORBELEGUNG.matte.l}\\b`));
});

test('Matte: vorbelegt wird ihr eigenes Einstiegsmass 60 x 90 cm (Codex-Review PR 2602)', () => {
  const k = konfigurator({ wort: 'matte', min: 30 });
  k.ctx.vorbelegen();
  assert.equal(k.ctx.inBreite.value, '60');
  assert.equal(k.ctx.inLaenge.value, '90');
  assert.equal(k.ctx.vorbelegt, true);
});

test('Kantenlinks tragen kein nur vorbelegtes Mass (Codex-Review PR 2602)', () => {
  assert.match(source, /if \(mass && !nurPreise\) \{\n\s+url\.searchParams\.set\('breite', String\(mass\.w\)\);/);
  assert.match(source, /kantenAktualisieren\(eingegeben && !eingabeFehler \? \{[^\n]+\} : null, vorbelegt\);/);
});

test('Rechteck mit leeren Feldern: Einstiegsmass steht in den Feldern, Merkmal am Konfigurator', () => {
  const k = konfigurator();
  k.ctx.vorbelegen();
  assert.equal(k.ctx.inBreite.value, '80');
  assert.equal(k.ctx.inLaenge.value, '150');
  assert.equal(k.ctx.vorbelegt, true);
  assert.ok(k.attribute.has('data-tp-ek-vorbelegt'));
});

test('Nicht vorbelegt: Mass aus der Adresse, andere Form, Raummass, verborgener Konfigurator, zu schmale Ware', () => {
  for (const fall of [{ breite: '200' }, { laenge: '300' }, { form: 'rund' }, { art: 'raummass' }, { konfigAus: true }, { maxW: 70, maxL: 120 }, { min: 100 }]) {
    const k = konfigurator(fall);
    k.ctx.vorbelegen();
    assert.equal(k.ctx.vorbelegt, false, JSON.stringify(fall));
    assert.equal(k.ctx.inBreite.value, fall.breite || '', JSON.stringify(fall));
    assert.equal(k.attribute.size, 0, JSON.stringify(fall));
  }
});

// Vorlage einfassung (Benutzer 2026-12-23, Variante A): leere Felder. Ein vorbelegtes
// Mass las sich, als gaebe es nur feste Groessen.
test('Vorlage einfassung: kein Beispielmass, Matten und Wunschmasse bleiben wie bisher', () => {
  const k = konfigurator({ klappweg: true });
  k.ctx.vorbelegen();
  assert.deepEqual([k.ctx.inBreite.value, k.ctx.inLaenge.value, k.ctx.vorbelegt, k.attribute.size], ['', '', false, 0]);
  const block = read('blocks/tp-einfass-konfigurator.liquid');
  assert.match(block, /if product\.template_suffix == 'einfassung' -%\}\{%- assign tp_ek_neu = true/);
  assert.match(block, /\{% if tp_ek_neu %\} data-tp-klappweg\{% endif %\}/);
  assert.match(source, /tpKlappweg !== undefined/);
});

test('Ende der Vorbelegung: eigene Eingabe behaelt die Felder, Formwechsel leert sie', () => {
  const k = konfigurator();
  k.ctx.vorbelegen();
  k.ctx.vorbelegungEnde(false);
  assert.equal(k.ctx.vorbelegt, false);
  assert.equal(k.ctx.inBreite.value, '80');
  assert.equal(k.attribute.size, 0);
  k.ctx.inBreite.value = '';
  k.ctx.inLaenge.value = '';
  k.ctx.vorbelegen();
  k.ctx.vorbelegungEnde(true);
  assert.equal(k.ctx.inBreite.value, '');
  assert.equal(k.ctx.inLaenge.value, '');
});

test('Solange vorbelegt: kein gemeldetes Mass, ab-Preis bleibt, Eingabe/Vorschlag/Formwechsel beenden es', () => {
  assert.match(source, /massMelden\(gueltig && !vorbelegt \? \{ f: f, w: b\.wert, l: l\.wert \} : null\);/);
  assert.match(source, /startpreis\.hidden = gueltig && !vorbelegt && /);
  assert.match(source, /addEventListener\('input', function \(\) \{ vorbelegungEnde\(false\); rechnen\(\); \}\)/);
  assert.match(source, /addEventListener\('click', function \(\) \{\n\s+vorbelegungEnde\(false\);\n\s+inBreite\.value = p\[0\];/);
  assert.match(source, /if \(\/\^tp-ek-form-\/\.test\(e\.target\.name\)\) vorbelegungEnde\(true\);/);
  assert.match(source, /if \(vorbelegt && \(inBreite\.value !== String\(vorMass\.w\) \|\| inLaenge\.value !== String\(vorMass\.l\)\)\) vorbelegungEnde\(false\);/);
});

test('Kaufleiste: vorbelegtes Mass zaehlt als fehlendes Mass und wird beobachtet', () => {
  const leiste = read('assets/sticky-add-to-cart.js');
  const feld = leiste.slice(leiste.indexOf('  #ekMassFeld(target) {'), leiste.indexOf('  /**', leiste.indexOf('  #ekMassFeld(target) {')));
  assert.ok(feld.indexOf("hasAttribute('data-tp-ek-vorbelegt')") < feld.indexOf('if (!target.hidden) return null;'), 'Vorbelegung wird vor dem sichtbaren Knopf geprueft');
  assert.match(leiste, /attributeFilter: \['data-tp-breite', 'data-tp-laenge', 'data-tp-ek-vorbelegt'\]/);
});
