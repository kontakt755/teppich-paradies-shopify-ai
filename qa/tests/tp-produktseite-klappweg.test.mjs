// Produktseite Teppich nach Mass und Teppichboden (Benutzer 2026-12-23, Variante A):
// Farbe und Form/Zuschnitt als Zeilen zum Aufklappen, Massfelder immer offen, keine festen
// Groessen oder Laengen zum Antippen, "Raum eingeben" nur als leiser Link unter den Feldern.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const lies = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const vorlage = (n) => JSON.parse(lies(`templates/product.${n}.json`).replace(/^\s*\/\*[\s\S]*?\*\/\s*/, '')).sections.main.blocks;
const rolle = lies('blocks/tp-rollware-rechner.liquid');
const rechner = lies('assets/tp-rollware-rechner.js');
const konfigurator = lies('assets/tp-einfass-konfigurator.js');

test('Schritt 1 heisst auf beiden Seiten "Wählen Sie Ihre Farbe" und steht direkt vor der Farbzeile', () => {
  const d = vorlage('einfassung')['product-details'];
  const farbe = d.block_order.findIndex((id) => d.blocks[id].type === 'color-swatch-picker');
  const schritt = d.blocks[d.block_order[farbe - 1]];
  const gruppe = vorlage('rolle')['product-details'].blocks.group_farbwahl.blocks.tp_step_farbe_sales1;
  for (const s of [schritt, gruppe]) {
    assert.equal(s.type, 'tp-step');
    assert.equal(s.settings.number, 1);
    assert.equal(s.settings.label, 'Wählen Sie Ihre Farbe');
    assert.equal(s.settings.nur_mit_farboption, true);
  }
});

test('Handy: keine Vorschaubilder ueber den Farben, am Desktop bleiben sie', () => {
  for (const n of ['einfassung', 'rolle']) {
    const s = vorlage(n)['media-gallery'].settings;
    assert.equal(s.slideshow_mobile_controls_style, 'counter', n);
    assert.equal(s.slideshow_controls_style, 'thumbnails', n);
  }
});

test('Form und Zuschnitt: echte Radio-Gruppe in einer Aufklappzeile, die ohne Skript bedienbar ist', () => {
  assert.match(lies('snippets/tp-mass-formen-wahl.liquid'), /<details class="tp-klappzeile" data-tp-klappzeile data-form-zeile>[\s\S]+role="radiogroup"[\s\S]+<\/details>/);
  const zeile = rolle.slice(rolle.indexOf('data-art-zeile>'), rolle.indexOf('</details>', rolle.indexOf('data-art-zeile>')));
  assert.equal((zeile.match(/type="radio"/g) || []).length, 2);
  assert.match(lies('snippets/tp-klappzeile-kopf.liquid'), /<summary class="tp-klappzeile__kopf">/);
});

test('Keine festen Laengen und keine festen Groessen mehr zum Antippen', () => {
  for (const q of [rolle, rechner, lies('snippets/tp-funnel-events.liquid')]) assert.doesNotMatch(q, /laengen-schnell|SCHNELL_CM/);
  assert.match(konfigurator, /if \(klappweg\) liste = \[\];\n\s+\/\/ Eigene Masse/);
  // Mehrere eigene Masse nacheinander bleiben moeglich.
  assert.match(konfigurator, /if \(eigene\) liste = eigeneMasse\.map/);
});

test('Raumhilfe steht unter den Massfeldern, nicht davor', () => {
  assert.ok(rolle.indexOf("render 'tp-raummass'") > rolle.indexOf('data-length-input'));
  assert.ok(rolle.indexOf("render 'tp-raummass'") < rolle.indexOf('data-calc hidden'));
});

function massSchritt({ raum = false, breiten = [400], fest = false } = {}) {
  const el = () => ({ textContent: '', hidden: true, appendChild(k) { this.textContent += k.textContent; } });
  const titel = { textContent: 'Breite und Länge' };
  const satz = el();
  const ctx = vm.createContext({
    root: { querySelector: () => ({ querySelector: (s) => (s === '[data-mass-satz]' ? satz : titel) }) },
    lengthInput: { readOnly: fest },
    document: { createElement: el, createTextNode: (t) => ({ textContent: t }) },
  });
  const ab = rechner.indexOf('  // "4 m" bzw. "4 oder 5 m"');
  vm.runInContext(rechner.slice(ab, rechner.indexOf('  // Kopf der Aufklappzeile', ab)), ctx);
  ctx.syncMassSchritt(raum, breiten);
  return [titel.textContent, satz.hidden ? null : satz.textContent.replace(/\u00a0/g, ' ')];
}

test('Massschritt sagt in einem Satz, was einzutragen ist', () => {
  assert.deepEqual(massSchritt(), ['Geben Sie Ihre Länge ein', 'Die Breite steht fest. Sie bestimmen nur die Länge.']);
  assert.deepEqual(massSchritt({ breiten: [400, 500] }), ['Breite wählen, Länge eingeben', 'Die Rolle ist 4 oder 5 m breit. Die Länge bestimmen Sie.']);
  assert.deepEqual(massSchritt({ breiten: [200, 300, 400] })[1], 'Die Rolle ist 2, 3 oder 4 m breit. Die Länge bestimmen Sie.');
  assert.deepEqual(massSchritt({ raum: true }), ['Geben Sie Ihr Maß ein', 'Jedes Maß ist möglich. Wir schneiden auf den Zentimeter genau zu.']);
  // Ganze Rolle mit fester Laenge: nichts versprechen, was es nicht gibt.
  // Die Breitenwahl ist bei nur einer Breite ausgeblendet, also nennt sie der Satz.
  assert.deepEqual(massSchritt({ fest: true }), ['Breite und Länge', 'Die Rolle ist 4 m breit.']);
  assert.deepEqual(massSchritt({ fest: true, breiten: [400, 500] }), ['Breite und Länge', null]);
});

test('Eine Rollenbreite: feste Breite neben der Laenge, darunter das fertige Stueck', () => {
  const lauf = ({ raum = false, breiten = [400], w = 400, len = 350, bahnen = null } = {}) => {
    const teile = { '[data-breite-fest-wert]': {}, '[data-laenge-label]': {}, '[data-stueck]': {} };
    teile['[data-breite-fest]'] = { querySelector: (s) => teile[s] };
    const fmt = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const ctx = vm.createContext({ root: { querySelector: (s) => teile[s] }, lengthInput: { readOnly: false }, lengthEcho: { hidden: false },
      bahnenAktiv: () => bahnen, fmt, fmtArea: (n) => (Number.isInteger(n) ? String(n) : fmt(n)) });
    const ab = rechner.indexOf('  // Eine einzige Rollenbreite steht');
    vm.runInContext(rechner.slice(ab, rechner.indexOf('  // Kopf der Aufklappzeile', ab)), ctx);
    ctx.syncBreiteFest(raum, breiten);
    ctx.zeigeStueck(w, len);
    return [teile['[data-breite-fest-wert]'].textContent, teile['[data-laenge-label]'].textContent, teile['[data-stueck]'].textContent.replace(/\u00a0/g, ' '), ctx.lengthEcho.hidden];
  };
  assert.deepEqual(lauf(), ['400', 'Ihre Länge', 'Ihr Stück: 4,00 m breit × 3,50 m lang = 14 m²', true]);
  assert.equal(lauf({ breiten: [500], w: 500, len: 333 })[2], 'Ihr Stück: 5,00 m breit × 3,33 m lang = 16,65 m²');
  assert.deepEqual(lauf({ len: 0 }), ['400', 'Ihre Länge', '', false]);
  // Zwei Breiten, Raummass und Bahnen behalten die bisherige Gegenprobe.
  assert.deepEqual(lauf({ breiten: [400, 500] }), ['', 'Länge des Stücks', '', false]);
  assert.deepEqual(lauf({ raum: true }), ['', 'Länge des Stücks', '', false]);
  assert.deepEqual(lauf({ bahnen: { n: 2 } }), ['400', 'Ihre Länge', '', false]);
});

test('Fehlt nur ein Mass, nennt der Knopf den naechsten Schritt; kaufbereit bleibt "In den Warenkorb"', () => {
  assert.match(rechner, /schritt = nurLeer && !cta\.tpGesperrt;\n\s+if \(schritt\) cta\.textContent = ctaHint\.textContent;/);
  assert.match(rechner, /cta\.classList\.toggle\('ist-schritt', schritt\);/);
  assert.match(konfigurator, /klappweg \? 'Bitte ' \+ \(b\.wert > 0 \? 'Länge' : massWort\) \+ ' eingeben'/);
  assert.match(konfigurator, /'In den Warenkorb'/);
});

test('Startnummer im Konfigurator passt zu Schritt 1 aus tp-step', async () => {
  const quelle = lies('snippets/tp-mass-erster-schritt.liquid').replace(/\{%- doc -%\}[\s\S]*?\{%- enddoc -%\}/, '');
  const nr = async (name, farben, suffix = 'einfassung') => (await new Liquid().parseAndRender(quelle, { product: {
    template_suffix: suffix, options_with_values: name ? [{ name, values: Array(farben).fill('x') }] : [{ name: 'Größe', values: ['a', 'b'] }],
  } })).trim();
  for (const name of ['Farbe', 'Color', 'Dekor']) {
    assert.equal(await nr(name, 3), '2', name);
    assert.equal(await nr(name, 1), '1', name);
  }
  assert.equal(await nr(null), '1', 'ohne Farboption zeigt tp-step keinen Schritt 1');
  assert.equal(await nr('Ausführung', 2, 'matte-nach-mass'), '1');
  assert.equal(await nr('Farbe', 6, 'matte-nach-mass'), '2', 'Farbkreise der Matte tragen schon die 1');
});
