// TP-001/TP-002: Paketrechner darf ungültige, gemischte oder unsicher große
// Zahlen weder still umdeuten noch in den Warenkorb übernehmen.
// Führt das echte <script> aus blocks/paket-auswahl.liquid in einem
// Node-VM-DOM-Adapter aus (gleicher Ansatz wie audit/scripts/reproduce-pricing.mjs).
// Kein Netzwerk, kein Shopify-Zugriff, keine Produktdatenänderung.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const packageFile = 'blocks/paket-auswahl.liquid';
const packageSource = readFileSync(path.join(root, packageFile), 'utf8');
const [, packageScript] = packageSource.match(/<script>\s*([\s\S]*?)<\/script>/);

class Element {
  constructor(value = '') {
    this.value = value;
    this.textContent = '';
    this.hidden = false;
    this.checked = false;
    this.disabled = false;
    this.options = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  addEventListener(type, callback) { this.listeners.set(type, callback); }
  focus(options) { this.focused = true; this.focusOptions = options; }
  scrollIntoView(options) { this.scrolledIntoView = options; }
  emit(type, event = {}) { return this.listeners.get(type)?.(event); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(node) { this.options.push(node); }
}

async function packageCase(raw, { waste = true, blur = true, action = null, submit = true, correction = null, rail = null } = {}) {
  const selectors = ['sqm-input', 'need-label', 'need-display', 'sqm-display',
    'package-display', 'package-word', 'unit-hint', 'pieces-line', 'total-display',
    'waste-checkbox', 'add-to-cart', 'cart-message', 'rail-check', 'rail-fields', 'rail-meters', 'rail-variant', 'rail-result', 'rail-error'];
  const nodes = Object.fromEntries(selectors.map((s) => [`[data-${s}]`, new Element()]));
  nodes['[data-waste-checkbox]'].checked = waste;
  if (rail) {
    nodes['[data-rail-check]'].checked = true;
    nodes['[data-rail-meters]'].value = rail.meters;
    nodes['[data-rail-variant]'].selectedOptions = [rail.variant === false
      ? { value: '', dataset: {} }
      : { value: '61105510809934', dataset: { price: '2988' } }];
  }
  const component = new Element();
  // Fixture identisch zum Audit (historischer Marlow-Cart-Payload).
  component.dataset = { sqmPerPackage: '2.08', packagePriceCents: '10598',
    variantId: '60332523127118', initialPackages: '1', pieceCount: '6', pieceLabel: 'Planken', railLength: rail ? '2.5' : '' };
  component.querySelector = (selector) => nodes[selector] ?? null;
  component.closest = () => null;
  const doc = new Element();
  doc.querySelector = (selector) => selector.startsWith('carpet-package-selector-') ? component : null;
  doc.dispatchEvent = () => {};
  const requests = [];
  const context = vm.createContext({
    document: doc, window: { location: {} }, setTimeout() {},
    CustomEvent: class { constructor(type, detail) { Object.assign(this, { type, ...detail }); } },
    fetch: async (url, options) => {
      requests.push({ url, method: options.method, body: JSON.parse(options.body) });
      return { ok: true, json: async () => ({}) };
    },
  });
  vm.runInContext(packageScript, context, { filename: packageFile, timeout: 1000 });
  const input = nodes['[data-sqm-input]'];
  if (raw !== null) {
    input.value = raw;
    input.emit('input');
    if (blur) input.emit('blur');
  }
  const invalidBeforeCorrection = input.getAttribute('aria-invalid');
  if (correction !== null) {
    input.value = correction;
    input.emit('input');
    input.emit('blur');
  }
  const click = (selector) => component.emit('click', {
    target: { closest: (query) => query === selector ? nodes[query] ?? {} : null },
    preventDefault() {}, stopPropagation() {},
  });
  if (action) click(`[data-${action}]`);
  if (submit) click('[data-add-to-cart]');
  await new Promise((resolve) => setImmediate(resolve));
  return {
    requests,
    normalizedInput: input.value,
    errorMessage: nodes['[data-cart-message]'].textContent,
    isError: nodes['[data-cart-message]'].getAttribute('data-error') === 'true',
    ariaInvalid: input.getAttribute('aria-invalid'),
    invalidBeforeCorrection,
    packages: nodes['[data-package-display]'].textContent,
    total: nodes['[data-total-display]'].textContent,
    knopf: nodes['[data-add-to-cart]'].textContent,
    railError: nodes['[data-rail-error]'].textContent,
    railMetersFocused: !!nodes['[data-rail-meters]'].focused,
    railVariantFocused: !!nodes['[data-rail-variant]'].focused,
    railMetersInvalid: nodes['[data-rail-meters]'].getAttribute('aria-invalid'),
    railVariantInvalid: nodes['[data-rail-variant]'].getAttribute('aria-invalid'),
    // Wie das Fehlerfeld in den Blick kommt: [scrollIntoView, focus]-Optionen.
    sqmFocusWay: JSON.parse(JSON.stringify([input.scrolledIntoView, input.focusOptions])),
    railVariantFocusWay: JSON.parse(JSON.stringify([nodes['[data-rail-variant]'].scrolledIntoView, nodes['[data-rail-variant]'].focusOptions])),
  };
}

test('gültige Eingaben bleiben unverändert (Regression)', async () => {
  const normal = await packageCase('20');
  assert.equal(normal.requests.length, 1);
  assert.equal(normal.requests[0].body.quantity, 11);
  assert.equal(normal.total, '1.165,78 €');

  assert.equal((await packageCase('20', { waste: false })).requests[0].body.quantity, 10);
  assert.equal((await packageCase('20.8', { waste: false })).requests[0].body.quantity, 10);
  assert.equal((await packageCase('20.8')).requests[0].body.quantity, 11);
  assert.equal((await packageCase(null, { action: 'increase-packages' })).requests[0].body.quantity, 2);
});

test('"1,5" und "1.5" verhalten sich identisch', async () => {
  for (const raw of ['1,5', '1.5']) {
    const result = await packageCase(raw);
    assert.equal(result.requests.length, 1);
    assert.equal(result.requests[0].body.properties._bedarf_qm, '1,50');
    assert.equal(result.requests[0].body.quantity, 1);
  }
});

test('leeres Feld bleibt der bewusste Ein-Paket-Ruhezustand', async () => {
  for (const raw of [null, '']) {
    const result = await packageCase(raw);
    assert.equal(result.requests.length, 1, `raw=${raw}`);
    assert.equal(result.requests[0].body.quantity, 1, `raw=${raw}`);
    assert.equal(result.isError, false, `raw=${raw}`);
  }
});

// Funktionstest 17.12.: 0 und negative Werte wurden stumm geleert und kauften
// ein Paket. Jetzt wie unlesbare Eingabe: Meldung, Feld markiert, kein Kauf.
test('0 und negative Flaeche werden abgelehnt, kein Cart-Request', async () => {
  for (const raw of ['0', '-1', '-5', '0,00', '-2,5']) {
    for (const blur of [true, false]) {
      const result = await packageCase(raw, { blur });
      assert.equal(result.requests.length, 0, `raw=${raw} blur=${blur}`);
      assert.equal(result.isError, true, `raw=${raw} blur=${blur}`);
      assert.equal(result.ariaInvalid, 'true', `raw=${raw} blur=${blur}`);
      assert.match(result.errorMessage, /nicht gelesen werden/, `raw=${raw}`);
      assert.equal(result.normalizedInput, raw, 'Eingabe bleibt stehen statt still geleert');
    }
  }
});

test('nach 0 ist die korrigierte Flaeche wieder kaufbar', async () => {
  const corrected = await packageCase('0', { correction: '20' });
  assert.equal(corrected.invalidBeforeCorrection, 'true');
  assert.equal(corrected.requests.length, 1);
  assert.equal(corrected.requests[0].body.quantity, 11);
  assert.equal(corrected.ariaInvalid, null);
});

test('TP-001: "1.234,56" wird vollständig interpretiert statt am ersten Punkt abgeschnitten', async () => {
  const result = await packageCase('1.234,56');
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].body.quantity, 624, '1.234,56 m² + 5% Verschnitt / 2,08 m² pro Paket = 624 Pakete');
  assert.equal(result.requests[0].body.properties._bedarf_qm, '1234,56');
});

test('TP-001: "20abc" wird abgelehnt, kein Cart-Request, kein stiller Teilwert', async () => {
  const result = await packageCase('20abc');
  assert.equal(result.requests.length, 0);
  assert.equal(result.isError, true);
  assert.equal(result.ariaInvalid, 'true');
  assert.match(result.errorMessage, /nicht gelesen werden/);
});

test('Kundentest 30.12.2026: Flaeche mit Einheit wird gelesen, andere Zusaetze nicht', async () => {
  const ohne = await packageCase('24');
  for (const raw of ['24 m²', '24m2', '24 qm', '24,0 QM', '24 Quadratmeter']) {
    const r = await packageCase(raw);
    assert.equal(r.requests.length, 1, raw);
    assert.deepEqual(r.requests[0].body, ohne.requests[0].body, raw);
  }
  for (const raw of ['24 m', '24 stk', 'm²', '24 cm²', '-24 m²', '0 qm', '1.250 m²', '1.250qm']) {
    assert.equal((await packageCase(raw)).requests.length, 0, raw);
  }
});

test('TP-002: "Infinity" wird abgelehnt, kein Cart-Request', async () => {
  const result = await packageCase('Infinity');
  assert.equal(result.requests.length, 0);
  assert.equal(result.isError, true);
});

test('TP-002: extrem große Zahl wird als unsicher abgelehnt, kein Cart-Request', async () => {
  const result = await packageCase('999999999999999999999');
  assert.equal(result.requests.length, 0);
  assert.equal(result.isError, true);
  assert.match(result.errorMessage, /zu groß/);
});

test('TP-001/TP-002: unmittelbarer Klick ohne Blur wird ebenfalls geprüft', async () => {
  const result = await packageCase('20abc', { blur: false });
  assert.equal(result.requests.length, 0);
  assert.equal(result.isError, true);
});

test('nach Korrektur ist die Eingabe wieder kaufbar', async () => {
  // Im selben Rechner erst Fehler ausloesen, dann Feld korrigieren.
  const corrected = await packageCase('20abc', { correction: '20' });
  assert.equal(corrected.invalidBeforeCorrection, 'true');
  assert.equal(corrected.requests.length, 1);
  assert.equal(corrected.requests[0].body.quantity, 11);
  assert.equal(corrected.isError, false);
  assert.equal(corrected.ariaInvalid, null);
});

test('Flaechenfeld verweist auf die live angesagte Fehlermeldung', () => {
  const input = packageSource.match(/<input\b[^>]*data-sqm-input[^>]*>/s)?.[0];
  const message = packageSource.match(/<div\b[^>]*data-cart-message[^>]*>/s)?.[0];
  assert.ok(input);
  assert.ok(message);
  const describedBy = input.match(/aria-describedby="([^"]+)"/)?.[1];
  const messageId = message.match(/\bid="([^"]+)"/)?.[1];
  assert.ok(messageId);
  assert.equal(describedBy, messageId);
  assert.match(message, /aria-live="polite"/);
});

test('Sockelleiste: Meter werden auf ganze Stangen gerundet und gemeinsam bestellt', async () => {
  const result = await packageCase('20', { rail: { meters: '18,5' } });
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].body.items[0].quantity, 11);
  assert.equal(result.requests[0].body.items[1].id, 61105510809934);
  assert.equal(result.requests[0].body.items[1].quantity, 8);
  assert.equal(result.total, '1.404,82 €');
});

test('Sockelleiste: ohne Meterangabe wird kein Warenkorb-Aufruf gesendet', async () => {
  const result = await packageCase('20', { rail: { meters: '' } });
  assert.equal(result.requests.length, 0);
  assert.match(result.railError, /gültige Länge/);
  assert.equal(result.railMetersFocused, true);
  assert.equal(result.railMetersInvalid, 'true');
});

test('Sockelleiste: fehlende Farbe fokussiert die Farbauswahl', async () => {
  const result = await packageCase('20', { rail: { meters: '18,5', variant: false } });
  assert.equal(result.requests.length, 0);
  assert.equal(result.railVariantFocused, true);
  assert.equal(result.railMetersFocused, false);
  assert.equal(result.railVariantInvalid, 'true');
});

// Live-Gegenprobe w-061: focus() allein scrollt nicht, wenn das Feld knapp
// unter der Oberkante liegt - es blieb unter dem klebenden Kopf verdeckt.
// Erst mittig einblenden, dann ohne zweiten Browser-Scroll fokussieren.
test('Fehlerfokus: Flaechenfeld und Leistenfarbe werden mittig eingeblendet', async () => {
  const flaeche = await packageCase('20abc');
  assert.deepEqual(flaeche.sqmFocusWay, [{ block: 'center' }, { preventScroll: true }]);
  const farbe = await packageCase('20', { rail: { meters: '12,5', variant: false } });
  assert.equal(farbe.requests.length, 0);
  assert.deepEqual(farbe.railVariantFocusWay, [{ block: 'center' }, { preventScroll: true }]);
});

test('Knopf sagt bei ungueltiger Flaeche "Bitte Fläche prüfen", legt nichts in den Warenkorb und kommt nach Korrektur zurueck', async () => {
  for (const raw of ['0', '-3', 'abc']) {
    const falsch = await packageCase(raw);
    assert.equal(falsch.knopf, 'Bitte Fläche prüfen', raw);
    assert.equal(falsch.requests.length, 0, raw);
    assert.equal((await packageCase(raw, { submit: false, correction: '20' })).knopf, 'In den Warenkorb', raw);
  }
  assert.notEqual((await packageCase('20', { submit: false })).knopf, 'Bitte Fläche prüfen');
});
