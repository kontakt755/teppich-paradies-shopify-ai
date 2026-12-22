// w-761: Laengen-Schnellwahl (3, 4, 5, 6 m) unter dem Laengenfeld.
// Echte Funktionen aus dem Rechner (vm): Preise auf den Cent wie die Preisbox,
// Grenzen, Aktion, Fokus bleibt erhalten, Markup und Tippziele.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const funnel = readFileSync(new URL('../../snippets/tp-funnel-events.liquid', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8');
const liquid = readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8');

function slice(a, b) {
  const s = js.indexOf(a);
  const e = js.indexOf(b, s);
  assert.ok(s >= 0 && e > s, 'Grenzen nicht gefunden: ' + a);
  return js.slice(s, e);
}

function el(tag) {
  return {
    tag, children: [], attrs: {}, hidden: false, textContent: '', listeners: {},
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(t, f) { this.listeners[t] = f; },
  };
}

function baue({ preisCent = 3249, breite = 400, cmExact = false, aktion = 0, min = 0, max = 5000,
  target, preisFn, readOnly = false, aktuellCm = 0, art = 'Teppichboden' } = {}) {
  const box = el('div'); box.hidden = true;
  const input = { value: String(aktuellCm || ''), readOnly, disabled: false, dispatched: [], dispatchEvent(e) { this.dispatched.push(e.type); } };
  const ctx = vm.createContext({
    root: { querySelector: () => box, tpRwcPreis: undefined },
    document: { createElement: el },
    Event: class { constructor(t) { this.type = t; } },
    data: { produkt_art: art },
    cmExact, aktionProzent: aktion, MIN_BESTELL_CM: min, MAX_LENGTH_CM: max,
    lengthInput: input,
    target: target === undefined ? { price: preisCent, available: true } : target,
    getEffectiveLengthCm: () => Number(input.value) || 0,
    fmt: (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  });
  vm.runInContext(slice('  function roundedHundredthsQty', '\n\n  // Preisabfrage'), ctx);
  vm.runInContext('function aktionAbzugJe(cent) { return Math.floor(cent * aktionProzent / 100); }', ctx);
  // Preis wie root.tpRwcPreis fuer eine einfache Meterware-Variante
  ctx.root.tpRwcPreis = preisFn || ((art, w, cm) => {
    const qty = cmExact ? Math.round((w * cm) / 100) : Math.ceil((w * cm) / 10000);
    return (cmExact ? qty / 100 : qty) * (cmExact ? preisCent : preisCent / 100);
  });
  vm.runInContext(slice('  var schnellBox = ', '  function calculate() {'), ctx);
  return { ctx, box, input, chips: () => box.children };
}

const sichtbar = (b) => b.chips().filter((c) => !c.hidden);
const preisText = (c) => c.children[1].textContent;

test('Preise stimmen auf den Cent mit der Preisbox (volle m2, Rollenbreite 4 m: 12 m2 x 32,49)', () => {
  const b = baue({ preisCent: 3249, breite: 400 });
  b.ctx.updateSchnell(400, false, '');
  assert.equal(b.box.hidden, false);
  assert.deepEqual(sichtbar(b).map(preisText), ['389,88\u00a0€', '519,84\u00a0€', '649,80\u00a0€', '779,76\u00a0€']);
});

test('Rechnung der Preisbox: Menge x Satz, ungerade Breite rundet auf volle m2', () => {
  const b = baue({ preisCent: 2290, breite: 250 });
  b.ctx.updateSchnell(250, false, '');
  // 250 x 300 = 7,5 m2 -> 8 m2 x 22,90 = 183,20
  assert.equal(preisText(b.chips()[0]), '183,20\u00a0€');
});

test('cm-genauer Modus: Hundertstel-Rundung wie die Preisbox', () => {
  const b = baue({ cmExact: true, preisCent: 1999 / 10 * 10 / 10 });
  b.ctx.root.tpRwcPreis = (a, w, cm) => Math.round((w * cm) / 100) / 100 * (1999 / 100);
  b.ctx.updateSchnell(333, false, '');
  assert.equal(preisText(b.chips()[0]), b.ctx.fmt(Math.round((333 * 300) / 100) / 100 * 19.99) + '\u00a0€');
});

test('Aktion: Abzug je Einheit abgerundet wie in der Preisbox', () => {
  const b = baue({ preisCent: 5890, aktion: 15 });
  b.ctx.updateSchnell(200, false, '');
  // 200 x 300 = 6 m2; Abzug je m2 = floor(5890*15/100) = 883 ct; 6*58,90 - 6*8,83 = 300,42
  assert.equal(preisText(b.chips()[0]), '300,42\u00a0€');
});

test('Mindest- und Hoechstlaenge: unmoegliche Laengen werden nicht angeboten', () => {
  let b = baue({ min: 800 });
  b.ctx.updateSchnell(200, false, '');
  assert.equal(b.box.hidden, true);
  b = baue({ min: 450 });
  b.ctx.updateSchnell(200, false, '');
  assert.deepEqual(sichtbar(b).map((c) => c.children[0].textContent), ['5\u00a0m', '6\u00a0m']);
  // Restrolle mit 4,2 m Restlaenge
  b = baue({ max: 420 });
  b.ctx.updateSchnell(200, false, '');
  assert.deepEqual(sichtbar(b).map((c) => c.children[0].textContent), ['3\u00a0m', '4\u00a0m']);
});

test('Keine Chips bei Angebotsware, Restzuschnitt, nicht lieferbar, Fehler, festem Feld', () => {
  for (const opt of [
    { target: { price: 100, available: true, quote_only: true } },
    { target: { price: 100, available: true, rest_raum: true } },
    { target: { price: 100, available: false } },
    { target: null },
    { readOnly: true },
  ]) {
    const b = baue(opt);
    b.ctx.updateSchnell(200, false, '');
    assert.equal(b.box.hidden, true, JSON.stringify(opt));
  }
  const b = baue();
  b.ctx.updateSchnell(200, true, 'Breite fehlt');
  assert.equal(b.box.hidden, true);
  b.ctx.updateSchnell(0, false, '');
  assert.equal(b.box.hidden, true);
});

test('Raummass ohne Preis (0) blendet die Chips aus', () => {
  const b = baue({ preisFn: () => 0 });
  b.ctx.updateSchnell(250, true, '');
  assert.equal(b.box.hidden, true);
});

test('Gewaehlter Zustand und Screenreader-Text; Knoepfe bleiben bestehen (Fokus)', () => {
  const b = baue({ preisCent: 3249, aktuellCm: 400 });
  b.ctx.updateSchnell(400, false, '');
  const vorher = b.chips().slice();
  assert.deepEqual(b.chips().map((c) => c.attrs['aria-pressed']), ['false', 'true', 'false', 'false']);
  assert.match(b.chips()[1].attrs['aria-label'], /^4 Meter Länge, 519,84 € Teppichboden$/);
  b.input.value = '500';
  b.ctx.updateSchnell(400, false, '');
  assert.deepEqual(b.chips().map((c) => c.attrs['aria-pressed']), ['false', 'false', 'true', 'false']);
  assert.ok(b.chips().every((c, i) => c === vorher[i]), 'Knoepfe duerfen nicht neu gebaut werden');
  assert.equal(b.chips().length, 4);
});

test('Tipp schreibt die Laenge in cm ins Feld und loest input aus', () => {
  const b = baue();
  b.ctx.updateSchnell(200, false, '');
  b.chips()[2].listeners.click();
  assert.equal(b.input.value, '500');
  assert.deepEqual(b.input.dispatched, ['input']);
});

test('Markup: Gruppe mit Label, echte Buttons, 44 px Tippziel, Skala, hidden-Regel', () => {
  assert.match(liquid, /data-laengen-schnell hidden/);
  assert.match(liquid, /role="group" aria-label="[^"]*Längen[^"]*"/);
  assert.match(liquid, /\.tp-rwc-schnell__chip \{[^}]*min-height: 52px/);
  assert.match(liquid, /\.tp-rwc-schnell__chip\[hidden\] \{ display: none; \}/);
  assert.match(liquid, /\.tp-rwc-schnell__chip:focus-visible/);
  assert.match(liquid, /\.tp-rwc-schnell__laenge \{ font-size: var\(--tp-fs-md\)/);
  assert.match(liquid, /\.tp-rwc-schnell__preis \{ font-size: var\(--tp-fs-sm\)/);
  assert.match(js, /updateSchnell\(w, raum, wErr\);/);
  assert.doesNotMatch(js, /schnellBox\.removeChild/);
});

test('Sprechtext nennt die Produktart aus den Daten, nicht fest "Teppichboden"', () => {
  const b = baue({ preisCent: 3249, art: 'Vinylboden' });
  b.ctx.updateSchnell(400, false, '');
  assert.match(b.chips()[1].attrs['aria-label'], /^4 Meter Länge, 519,84 € Vinylboden$/);
  assert.doesNotMatch(liquid, /aria-label="Häufige Längen[^"]*Teppichboden/);
  assert.match(liquid, /data-laengen-schnell/);
  assert.match(liquid, /aria-label="Häufige Längen mit Gesamtpreis für \{\{ product\.type/);
});

test('Messung: Tipp auf einen Laengen-Knopf zaehlt als Masseingabe (rollware)', () => {
  const zeile = funnel.split('\n').find((l) => l.includes("n: 'rollware', r: '.tp-kaufweg"));
  assert.ok(zeile, 'MESSEN-Eintrag rollware fehlt');
  assert.match(zeile, /k: '[^']*\[data-laengen-schnell\] button/);
});

test('Layout: Knopfreihe liegt direkt in der Masszeile ueber die volle Breite, Preis bricht nie aus dem Knopf', () => {
  // Verschachtelung mitzaehlen: das Elternelement der Reihe muss .tp-rwc-masse sein,
  // sonst greift grid-column nicht und die Reihe bleibt in der halben Spalte.
  const ab = liquid.slice(liquid.indexOf('<div class="tp-rwc-masse"'));
  const offen = [];
  let eltern = null;
  for (const [tag, attribute] of ab.matchAll(/<div\b([^>]*)>|<\/div>/g)) {
    if (tag === '</div>') { offen.pop(); if (!offen.length) break; continue; }
    if (attribute.includes('data-laengen-schnell')) { eltern = offen.at(-1); break; }
    offen.push(attribute);
  }
  assert.match(eltern ?? '', /class="tp-rwc-masse"/);
  assert.match(liquid, /\.tp-rwc-masse > \.tp-rwc-schnell \{ grid-column: 1 \/ -1;/);
  const chip = liquid.match(/\.tp-rwc-schnell__chip \{[^}]*\}/)[0];
  assert.match(chip, /min-width: 0/);
  assert.match(chip, /overflow: hidden/);
  const preis = liquid.match(/\.tp-rwc-schnell__preis \{[^}]*\}/)[0];
  assert.match(preis, /white-space: nowrap/);
  assert.doesNotMatch(liquid, /\.tp-rwc-schnell \{[^}]*repeat\(4/);
});
