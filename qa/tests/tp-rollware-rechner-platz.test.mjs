// Layoutsprung im Rechner "Vinyl von der Rolle" (Lighthouse/Playwright 23.12.2026, Desktop CLS 0,032):
// Die Breiten-Chips legt das Skript erst nach dem Laden an. Vorher stand die leere Breitenwahl neben der
// Laenge, danach ab drei Breiten ueber der vollen Zeile - das Massfeld wuchs von 82 auf 165 px. Ausserdem
// erschien der Satz unter "Breite und Laenge" erst mit dem Skript. Jetzt ist der Platz von Anfang an da.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const quelle = readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8');
const snippet = readFileSync(new URL('../../snippets/tp-rollware-breiten-anzahl.liquid', import.meta.url), 'utf8');
// liquidjs kennt {% doc %} nicht: Kopfkommentar fuer den Test weglassen.
const engine = new Liquid({ templates: { 'tp-rollware-breiten-anzahl': snippet.replace(/\{%- doc -%\}[\s\S]*?\{%- enddoc -%\}/, '') } });

// Nur die Zaehlung und das Breitenfeld rendern, mit erfundenen Optionen.
const feld = /<div class="tp-rwc-field" data-width-field.*$/m.exec(quelle)[0];
const satz = /<p class="tp-rwc-satz" data-mass-satz.*?<\/p>/.exec(quelle)[0];
const opt = (name, values) => ({ name, values });
async function breiten(options) {
  const html = await engine.parseAndRender(feld, { product: { options_with_values: options } });
  return /data-breiten="(\d+)"/.exec(html)?.[1];
}

test('ab drei Rollenbreiten steht die Breitenwahl schon im HTML ueber der vollen Zeile', async () => {
  assert.equal(await breiten([opt('Breite', ['200 cm', '300 cm', '400 cm'])]), '3');
  assert.equal(await breiten([opt('Farbe', ['Eiche Beige', 'Grau']), opt('Breite', ['200 cm', '300 cm', '400 cm', 'Wunschmaß'])]), '3');
  assert.equal(await breiten([opt('Breite', ['200,5 cm', '300cm', '400 CM', '500 cm'])]), '4');
});

test('zwei Breiten, Wunschmass allein oder keine Breitenoption: keine volle Zeile', async () => {
  for (const options of [
    [opt('Breite', ['400 cm', '500 cm'])],
    [opt('Breite', ['400 cm', '500 cm', 'Wunschmaß'])],
    [opt('Breite', ['Wunschmaß'])],
    [opt('Farbe', ['10 Grau', '20 Beige', '30 Sand'])],
    [opt('Paket', ['2 m²', '3 m²', '4 m²'])],
    [opt('Breite', ['200 cm', '300 cm', 'Rest'])],
  ]) assert.ok(Number(await breiten(options)) < 3, JSON.stringify(options));
  assert.equal(await breiten([opt('Breite', ['400 cm', '500 cm'])]), '2');
  assert.equal(await breiten([opt('Farbe', ['10 Grau', '20 Beige'])]), '0');
});

test('CSS haelt die Hoehe der Chipzeile und spannt die Wahl bei vielen Breiten', () => {
  assert.match(quelle, /\.tp-rwc-masse \[data-width-seg\]:empty \{ min-height: 46px; \}/);
  assert.match(quelle, /\.tp-rwc-masse \[data-width-field\]:not\(\[data-breiten="0"\], \[data-breiten="1"\], \[data-breiten="2"\]\) \{ grid-column: 1 \/ -1; \}/);
  // gleiche Hoehe wie ein Chip (.tp-rwc-masse .tp-rwc-opt)
  assert.match(quelle, /\.tp-rwc-masse \.tp-rwc-opt \{[^}]*min-height: 46px;/);
});

test('Satz unter "Breite und Laenge": ohne feste Rollenlaenge von Anfang an reserviert', () => {
  assert.equal(satz, '<p class="tp-rwc-satz" data-mass-satz></p>');
  // Horizon blendet leere Absaetze aus (p:empty); nur ohne feste Rollenlaenge (data-laenge-fest leer) Platz halten.
  assert.match(quelle, /\.tp-rwc-\{\{ tp_rc_id \}\}\[data-laenge-fest=""\] \.tp-rwc-satz:empty:not\(\[hidden\]\) \{ display: block; min-height: 2\.8em; \}/);
  assert.match(quelle, /class="tp-rwc-\{\{ tp_rc_id \}\} tp-kaufweg"[^>]*data-laenge-fest="\{\{ tp_rc_rolle_cm \}\}"/);
});
