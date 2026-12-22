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
const BEISPIEL_FORM = JSON.parse(source.match(/var BEISPIEL_FORM = (\{.+\});/)[1].replace(/(\w+):/g, '"$1":'));
const VORBELEGUNG = JSON.parse(source.match(/var VORBELEGUNG = (\{.+\});/)[1].replace(/(\w+):/g, '"$1":'));

function konfigurator({ art = 'ketteln', wort = 'teppich', form = 'rechteck', breite = '', laenge = '', maxW = 400, maxL = 1000, min = 50, konfigAus = false, fragen = false } = {}) {
  const attribute = new Set();
  const ctx = vm.createContext({
    M: globalThis.TPMass, String, VORBELEGUNG, BEISPIEL_FORM, art, minCm: min, maxW, maxL, rollenRichtung: '',
    vorbelegt: false, beispielFragen: fragen, vorMass: null, d: { wort }, form: () => form, konfig: { hidden: konfigAus },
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

// Vorlage einfassung (2026-12-22): Das Beispielmass zeigt nur den Preis. Gekauft wird erst
// mit selbst gesetztem Mass, damit niemand versehentlich 80 x 150 cm bestellt.
test('Beispielmass mit hoeherem Mindestmass: rueckt wie der ab-Preis auf die Mindestseite nach', () => {
  const k = konfigurator({ min: 100, fragen: true });
  k.ctx.vorbelegen();
  assert.equal(k.ctx.inBreite.value, '100');
  assert.equal(k.ctx.inLaenge.value, '150');
  assert.equal(k.ctx.vorbelegt, true);
});

test('Beispielmass bei Rund und Oval: eigenes Beispiel, aber nur wo es nicht kaufbar ist', () => {
  const rund = konfigurator({ form: 'rund', fragen: true });
  rund.ctx.vorbelegen();
  assert.deepEqual([rund.ctx.inBreite.value, rund.ctx.inLaenge.value, rund.ctx.vorbelegt], ['120', '', true]);
  const oval = konfigurator({ form: 'oval', fragen: true });
  oval.ctx.vorbelegen();
  assert.deepEqual([oval.ctx.inBreite.value, oval.ctx.inLaenge.value], ['120', '170']);
  for (const fall of [{ form: 'rund' }, { form: 'oval' }, { form: 'sechseck', fragen: true }, { form: 'rund', fragen: true, maxW: 100, maxL: 100 }]) {
    const k = konfigurator(fall);
    k.ctx.vorbelegen();
    assert.equal(k.ctx.vorbelegt, false, JSON.stringify(fall));
  }
  // Kein Beispiel gleicht einem Groessenvorschlag: der saehe sonst wie angetippt aus.
  const vorschlaege = source.slice(source.indexOf('rund: [160'), source.indexOf(']', source.indexOf('rund: [160')));
  assert.ok(!vorschlaege.includes(String(BEISPIEL_FORM.rund.w)));
});

test('Beispielmass ist nicht kaufbar: Kaufknopf verborgen, kein Stand, Knopf fuehrt zum Massfeld', () => {
  const ab = source.indexOf('if (vorbelegt && beispielFragen) {');
  const zweig = source.slice(ab, source.indexOf('return;', ab));
  assert.ok(ab > 0);
  assert.match(zweig, /stand = null;/);
  assert.match(zweig, /cta\.hidden = true;/);
  assert.match(zweig, /cta\.disabled = true;/);
  assert.match(zweig, /hinweisKnopf\('Ihr Maß eingeben'\);/);
  assert.match(source, /preisTitel\(vorbelegt \? 'Beispiel ' \+ masse : 'Ihr Preis für ' \+ masse\);/);
});

test('Nur die Vorlage einfassung fragt erst nach dem Mass; Matten und Wunschmasse bleiben wie bisher', () => {
  const block = read('blocks/tp-einfass-konfigurator.liquid');
  assert.match(block, /if product\.template_suffix == 'einfassung' -%\}\{%- assign tp_ek_neu = true/);
  assert.match(block, /\{% if tp_ek_neu %\} data-tp-ek-beispiel="fragen"\{% endif %\}/);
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
