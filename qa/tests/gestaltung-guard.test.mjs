// Tests fuer qa/gestaltung-guard.mjs - feste Farben und Radien gegen die Baseline.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hexIn, radiusIstFest, zaehle, vergleiche, alsBaseline, bestand, AUSGENOMMEN } from '../gestaltung-guard.mjs';

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('feste Hex-Farben werden erkannt', () => {
  assert.deepEqual(hexIn('.a { color: #c8102e; border: 1px solid #E6E0D8 }'), ['#c8102e', '#E6E0D8']);
  assert.deepEqual(hexIn('.a{background:#1d1a17cc}'), ['#1d1a17cc']);
});

test('Tokens mit Rueckfallwert, Weiss, Schwarz und Einstellungen zaehlen nicht', () => {
  assert.deepEqual(hexIn('.a { color: var(--tp-ink, #1d1a17); }'), []);
  assert.deepEqual(hexIn('.a { color: var(--tp-kauf, var(--tp-hauptaktion, #b0303f)); }'), []);
  assert.deepEqual(hexIn('.a { background: #fff; color: #000000; }'), []);
  assert.deepEqual(hexIn(".a { color: {{ settings.farbe | default: '#B0303F' }}; }"), []);
});

test('Hex in Anfuehrungszeichen und Sprungmarken sind keine CSS-Farben', () => {
  assert.deepEqual(hexIn('"default": "#f6f2ec"'), []);
  assert.deepEqual(hexIn('<a href="#faq">Fragen</a> <path fill="#abc"/>'), []);
  assert.deepEqual(hexIn('<a href="/pages/x#bad">'), []);
  assert.deepEqual(hexIn('&#8203; #MainContent:focus { outline: none; }'), []);
});

test('feste Radien werden erkannt, Tokens und Kreis nicht', () => {
  assert.equal(radiusIstFest('8px'), true);
  assert.equal(radiusIstFest('999px'), true);
  assert.equal(radiusIstFest('10px 10px 0 0'), true);
  assert.equal(radiusIstFest('var(--tp-r-karte, 10px)'), false);
  assert.equal(radiusIstFest('var(--tp-r-karte, 10px) var(--tp-r-karte, 10px) 0 0'), false);
  assert.equal(radiusIstFest('50%'), false);
  assert.equal(radiusIstFest('0'), false);
  assert.equal(radiusIstFest('inherit'), false);
  assert.equal(radiusIstFest('{{ block.settings.radius }}px'), false);
});

test('zaehle: Zahlen und Fundstellen mit Zeile', () => {
  const css = '.a { color: #c8102e; }\n.b { border-radius: 12px; border-top-left-radius: var(--tp-r-knopf, 6px); }\n.c { color: var(--tp-ink, #1d1a17); }';
  const z = zaehle(css);
  assert.equal(z.hex, 1);
  assert.equal(z.radius, 1);
  assert.deepEqual(z.stellen.map((s) => [s.art, s.zeile, s.wert]), [['hex', 1, '#c8102e'], ['radius', 2, '12px']]);
});

test('vergleiche: mehr als die Baseline ist ein Fehler, weniger ein Hinweis, neue Datei hat 0', () => {
  const dateien = {
    'assets/a.css': zaehle('.a { color: #111111; color: #222222; }'),
    'assets/b.css': zaehle('.b { border-radius: 4px; }'),
    'assets/neu.css': zaehle('.n { color: #333333; }'),
    'assets/sauber.css': zaehle('.s { color: var(--tp-ink, #1d1a17); }'),
  };
  const { fehler, gesunken } = vergleiche(dateien, {
    'assets/a.css': { hex: 1, radius: 0 },
    'assets/b.css': { hex: 0, radius: 2 },
    'assets/weg.css': { hex: 3, radius: 0 },
  });
  assert.deepEqual(fehler.map((f) => [f.datei, f.art, f.ist, f.soll]), [['assets/a.css', 'hex', 2, 1], ['assets/neu.css', 'hex', 1, 0]]);
  assert.deepEqual(gesunken.map((g) => [g.datei, g.art]), [['assets/b.css', 'radius'], ['assets/weg.css', 'datei']]);
});

test('alsBaseline: nur Dateien mit Befund, sortiert', () => {
  const b = alsBaseline({ 'b.css': zaehle('.b{color:#123456}'), 'a.css': zaehle('.a{border-radius:3px}'), 'c.css': zaehle('.c{}') });
  assert.deepEqual(Object.keys(b), ['a.css', 'b.css']);
  assert.deepEqual(b['a.css'], { hex: 0, radius: 1 });
});

test('Repository: kein Baustein liegt ueber der Baseline', () => {
  const baseline = JSON.parse(fs.readFileSync(path.join(wurzel, 'qa/gestaltung-baseline.json'), 'utf8'));
  const { fehler } = vergleiche(bestand(wurzel), baseline);
  assert.deepEqual(fehler.map((f) => `${f.datei}: ${f.ist} ${f.art} statt ${f.soll}`), []);
});

test('die Token-Quelle traegt die vorab festgelegten Namen', () => {
  assert.ok(AUSGENOMMEN.has('snippets/tp-gestaltung.liquid'));
  const quelle = fs.readFileSync(path.join(wurzel, 'snippets/tp-gestaltung.liquid'), 'utf8');
  const namen = ['ink', 'muted', 'flaeche-2', 'linie', 'linie-2', 'linie-eingabe', 'kauf', 'preis', 'fehler', 'status',
    'r-knopf', 'r-karte', 'r-pille', 'schatten', 'kurve', 'knopf-h', 'knopf-h-klein',
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `abstand-${n}`), ...[1, 2, 3].map((n) => `dauer-${n}`)];
  for (const n of namen) assert.match(quelle, new RegExp(`^\\s*--tp-${n}:`, 'm'), `--tp-${n} fehlt`);
  // Die alten Namen aus tp-startseite.css bleiben als Verweise bestehen.
  for (const n of ['red', 'line', 'line-2', 'bg-2', 'bg-3', 'r', 'r-lg', 'shadow', 'green', 'container', 'pad', 'sec']) {
    assert.match(quelle, new RegExp(`^\\s*--tp-${n}:`, 'm'), `--tp-${n} fehlt`);
  }
  const css = fs.readFileSync(path.join(wurzel, 'assets/tp-startseite.css'), 'utf8');
  assert.doesNotMatch(css, /:root\s*\{/, 'tp-startseite.css definiert keine Tokens mehr');
});

test('tp-teppiche.css ueberschreibt keine seitenweiten Tokens mehr', () => {
  const css = fs.readFileSync(path.join(wurzel, 'assets/tp-teppiche.css'), 'utf8');
  assert.doesNotMatch(css, /^\s*--tp-(ink|ink-2|line|line-2|sand|r|shadow)\s*:/m);
  for (const m of css.matchAll(/var\(--tp-tep-([a-z0-9-]+)/g)) {
    assert.match(css, new RegExp(`^\\s*--tp-tep-${m[1]}\\s*:`, 'm'), `--tp-tep-${m[1]} ist nicht definiert`);
  }
});

test('Bewegung und Fokus: Rueckfallregel, Sprungziel, freie Raender', () => {
  const quelle = fs.readFileSync(path.join(wurzel, 'snippets/tp-gestaltung.liquid'), 'utf8');
  assert.match(quelle, /@media \(prefers-reduced-motion: reduce\) \{\s*html \{ scroll-behavior: auto; \}/);
  assert.match(quelle, /html \{ scroll-padding-bottom: \d+px; \}/);
  const layout = fs.readFileSync(path.join(wurzel, 'layout/theme.liquid'), 'utf8');
  assert.match(layout, /id="MainContent"[^>]*tabindex="-1"/);
});
