// Issue 3571: Die Mengenhilfe fuer Zubehoer liest getippte Zahlen wie der
// Paketrechner, und der Paketrechner kauft so viele Pakete, wie er anzeigt.
// Fuehrt die echten Skripte beider Bloecke in einer Node-VM aus, ohne Netz.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const lies = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const paketSkript = lies('blocks/paket-auswahl.liquid');
const mengenSkript = lies('blocks/tp-zubehoer-menge.liquid');

function knoten(value = '') {
  return {
    value, textContent: '', dataset: {}, checked: false, on: {}, attribute: {},
    addEventListener(name, fn) { this.on[name] = fn; },
    setAttribute(name, wert) { this.attribute[name] = wert; },
    getAttribute(name) { return this.attribute[name] ?? null; },
    removeAttribute(name) { delete this.attribute[name]; },
    dispatchEvent() {}, contains: () => false, focus() {}, scrollIntoView() {},
  };
}

function zubehoer(eintrag) {
  let Klasse;
  vm.runInNewContext(mengenSkript, {
    HTMLElement: class {}, Event: class {}, URLSearchParams, setTimeout: () => 0,
    window: { location: { search: '' } },
    document: { addEventListener() {}, removeEventListener() {} },
    customElements: { get: () => null, define: (_name, klasse) => { Klasse = klasse; } },
  });
  const teile = Object.fromEntries(['box', 'label', 'input', 'unit', 'result', 'hint'].map(n => [`[data-${n}]`, knoten()]));
  const kauf = knoten('1');
  const el = new Klasse();
  el.dataset = { map: JSON.stringify({ 7: eintrag }), selected: '7' };
  el.querySelector = s => teile[s];
  el.closest = () => ({ querySelector: s => (s.includes('quantity') ? kauf : null) });
  el.connectedCallback();
  return eingabe => {
    teile['[data-input]'].value = eingabe;
    teile['[data-input]'].on.input();
    return { menge: kauf.value, text: teile['[data-result]'].textContent };
  };
}

const GEBINDE = { m: 'gebinde', w: 0, a: 10, n: 'reichweite' };

test('Mengenhilfe liest 1.234,56 als Tausender: 124 Gebinde zu 10 m²', () => {
  assert.equal(zubehoer(GEBINDE)('1.234,56').menge, '124');
  assert.equal(zubehoer({ m: 'qm', w: 0, a: 0, n: '' })('1.234,56').menge, '1235');
  assert.equal(zubehoer({ m: 'lfm', w: 200, a: 0, n: '' })('1.234,56').menge, '618');
  assert.equal(zubehoer({ m: 'stange', w: 0, a: 2.5, n: 'stange' })('1.234,56').menge, '494');
});

test('Mengenhilfe: uebliche Eingaben rechnen wie bisher, auch waehrend des Tippens', () => {
  for (const [eingabe, soll] of [['18', '2'], ['12,5', '2'], ['12.5', '2'], [' 12,5 ', '2'], ['10', '1'], ['10,01', '2'], ['20,', '2'], ['20.', '2'], ['1234,56', '124']]) {
    assert.equal(zubehoer(GEBINDE)(eingabe).menge, soll, `"${eingabe}"`);
  }
});

test('Mengenhilfe: Unlesbares wird gemeldet statt halb gelesen, die alte Menge verschwindet', () => {
  for (const eingabe of ['18abc', '1,234.56', '1e3', '12 34', '0', '-3']) {
    const tippen = zubehoer(GEBINDE);
    assert.equal(tippen('45').menge, '5');
    const { menge, text } = tippen(eingabe);
    assert.equal(menge, '1', `"${eingabe}"`);
    assert.equal(text, 'Bitte eine Zahl größer als 0 eingeben.', `"${eingabe}"`);
  }
});

for (const einheit of ['m²', 'm2', 'qm', 'm', 'lfm', 'lfdm', 'lm', 'lfd. m', 'lfd m', 'lfd. Meter', 'laufende Meter', 'Meter', 'Quadratmeter', 'm^2']) {
  test(`Mengenhilfe: mitgetippte Einheit "${einheit}" stoert nicht`, () => {
    for (const [zahl, soll] of [['25', '3'], ['12,5', '2'], ['1.234,56', '124']]) {
      for (const form of [einheit, einheit.toLowerCase(), einheit.toUpperCase()]) {
        for (const text of [zahl + form, `${zahl} ${form}`, `${zahl} ${form}.`]) {
          assert.equal(zubehoer(GEBINDE)(text).menge, soll, text);
        }
      }
    }
  });
}

test('Mengenhilfe: Leisten mit Einheit rechnen, Unbekanntes bleibt abgelehnt', () => {
  assert.equal(zubehoer({ m: 'stange', w: 0, a: 2.5, n: 'stange' })('25 m').menge, '10');
  for (const eingabe of ['m²', '0 m²', '-3 m', '18abc', '25 stk', '2500 cm', '25 mm', '25 m x', '25 m³']) {
    const { menge, text } = zubehoer(GEBINDE)(eingabe);
    assert.deepEqual([menge, text], ['1', 'Bitte eine Zahl größer als 0 eingeben.'], eingabe);
  }
});

test('Mengenhilfe: Bahnenware rechnet eine Laengenangabe nicht als m²', () => {
  const bahn = zubehoer({ m: 'lfm', w: 200, a: 0, n: '' });
  for (const text of ['25 lfm', '25 lfd. Meter', '25 lfd. m', '25 Meter', '24,3 lfm']) {
    const r = bahn(text);
    assert.equal(r.menge, '25', text);
    assert.match(r.text, /^25 lfd\. Meter bestellen \(deckt 50 m²\)/);
  }
  for (const text of ['25', '25 m²', '25m2', '25 qm', '25 Quadratmeter', '25 m^2', '25 m', '25 m.']) assert.equal(bahn(text).menge, '13', text);
  // Blosses "m" im m²-Feld: schmale Bahnen duerfen nicht zu knapp werden.
  for (const [w, soll] of [[80, '32'], [120, '21'], [180, '14']]) {
    assert.equal(zubehoer({ m: 'lfm', w, a: 0, n: '' })('25 m').menge, soll, `${w} cm breit`);
  }
});

test('Mengenhilfe: beim Tippen einer Einheit springt die Menge nicht auf 1', () => {
  for (const ganz of ['25 lfm', '25 lfd. Meter', '25 laufende Meter', '25 qm', '25 Quadratmeter', '25 m²']) {
    const tippen = zubehoer({ m: 'stange', w: 0, a: 2.5, n: 'stange' });
    for (let i = 2; i <= ganz.length; i += 1) assert.equal(tippen(ganz.slice(0, i)).menge, '10', ganz.slice(0, i));
  }
});

test('Mengenhilfe: ",5" ist ein halber, "1.234," ein Tausender', () => {
  assert.match(zubehoer(GEBINDE)(',5').text, /^1 Gebinde bestellen/);
  assert.equal(zubehoer(GEBINDE)('1.234,').menge, '124');
  assert.equal(zubehoer(GEBINDE)('1.234').menge, '1');
  assert.equal(zubehoer(GEBINDE)('12,5,').menge, '2');
});

test('Beide Bloecke lesen Zahlen mit wortgleichem Code', () => {
  const leser = quelle => quelle.match(/const SQM_NUMBER_PATTERN = [\s\S]*?return Number\.isFinite\(parsed\) \? parsed : null;/)[0].replace(/^\s+/gm, '');
  assert.equal(leser(mengenSkript), leser(paketSkript));
});

// Klickt wie ein Kunde: tippen, Feld (mehrfach) verlassen, in den Warenkorb.
function paket(eingaben, { jePaket = '2.5', verlassen = 1, verschnitt = false } = {}) {
  const teile = Object.fromEntries(['sqm-input', 'package-display', 'total-display', 'waste-checkbox', 'add-to-cart', 'cart-message'].map(n => [`[data-${n}]`, knoten()]));
  teile['[data-waste-checkbox]'].checked = verschnitt;
  const el = Object.assign(knoten(), {
    dataset: { sqmPerPackage: jePaket, packagePriceCents: '1000', variantId: '7', initialPackages: '1' },
    closest: () => null, querySelector: s => teile[s] ?? null,
  });
  const gekauft = [];
  vm.runInNewContext(paketSkript, {
    window: { location: {} }, setTimeout() {}, CustomEvent: class {},
    document: { addEventListener() {}, dispatchEvent() {}, querySelector: s => (s.startsWith('carpet-package-selector-') ? el : null) },
    fetch: async (_url, { body }) => { gekauft.push(JSON.parse(body)); return { ok: true, json: async () => ({}) }; },
  });
  const feld = teile['[data-sqm-input]'];
  for (const eingabe of [eingaben].flat()) {
    feld.value = eingabe;
    feld.on.input();
    for (let i = 0; i < verlassen; i += 1) feld.on.blur();
  }
  const angezeigt = Number(teile['[data-package-display]'].textContent);
  const preis = teile['[data-total-display]'].textContent;
  el.on.click({ target: { closest: s => (s === '[data-add-to-cart]' ? {} : null) }, preventDefault() {}, stopPropagation() {} });
  return { angezeigt, preis, gekauft: gekauft[0].quantity, bedarf: gekauft[0].properties._bedarf_qm, preisDanach: teile['[data-total-display]'].textContent, feld: feld.value };
}

test('Paketrechner: 10,0033 m² bei 2,5 m² je Paket zeigt und kauft fuenf Pakete', () => {
  for (const verlassen of [0, 1, 2]) {
    const r = paket('10,0033', { verlassen });
    assert.deepEqual([r.angezeigt, r.gekauft], [5, 5], `Feld ${verlassen}-mal verlassen`);
    assert.equal(r.preisDanach, r.preis);
  }
});

test('Paketrechner: gekauft wird, was angezeigt ist, und die Ware reicht', () => {
  for (const jePaket of ['2.5', '2.08', '1.988', '0.794']) {
    for (const verschnitt of [false, true]) {
      for (let n = 1; n <= 40000; n += 173) {
        const flaeche = n / 1000;
        const r = paket(String(flaeche).replace('.', ','), { jePaket, verschnitt });
        const fall = `${flaeche} m², ${jePaket} je Paket, Verschnitt ${verschnitt}`;
        assert.equal(r.gekauft, r.angezeigt, fall);
        assert.ok(r.gekauft * Number(jePaket) >= flaeche * (verschnitt ? 1.05 : 1) - 1e-6, fall);
      }
    }
  }
});

test('Paketrechner: der Bedarf in der Bestellung passt zur Paketzahl, uebliche Werte bleiben', () => {
  assert.equal(paket('10,0033').bedarf, '10,0033');
  for (const [eingabe, soll] of [['10', '10,00'], ['12,5', '12,50'], ['18,55', '18,55'], ['1.234,56', '1234,56']]) {
    assert.equal(paket(eingabe).bedarf, soll);
  }
  assert.equal(paket('18', { jePaket: '1.988' }).bedarf, '18,000');
});

test('Paketrechner: eine neu getippte Flaeche ersetzt die genaue alte', () => {
  const r = paket(['10,0033', '10,00']);
  assert.deepEqual([r.angezeigt, r.gekauft], [4, 4]);
  assert.equal(paket(['10,0033', '20']).gekauft, 8);
});
