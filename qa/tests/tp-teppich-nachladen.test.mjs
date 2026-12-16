// Verspaetete Antworten mit kuenstlichem DOM und kontrolliertem fetch:
// Kundeninteraktion, Formular-Default und Fokus statt Quelltext-Invarianten.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';

const read = file => fs.readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const rechner = read('assets/tp-teppich-rechner.js');
const section = read('sections/tp-zubehoer-produkte.liquid');
const reihenScript = section.split('{% javascript %}')[1].split('{% endjavascript %}')[0];
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
  constructor(tag = 'div', attrs = {}, doc) {
    this.tag = tag; this.attrs = { ...attrs }; this.doc = doc; this.children = [];
    this.listeners = {}; this.value = ''; this.textContent = ''; this.hidden = false;
    this.classes = new Set((attrs.class || '').split(' '));
    this.classList = { add: c => this.classes.add(c), remove: c => this.classes.delete(c), contains: c => this.classes.has(c) };
  }
  getAttribute(k) { return this.attrs[k] ?? null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
  removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(x => x !== fn); }
  dispatchEvent(e) { e.target ||= this; for (const fn of [...(this.listeners[e.type] || [])]) fn(e); return !e.defaultPrevented; }
  requestSubmit() { const e = { type: 'submit', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; if (this.dispatchEvent(e)) this.navigations = (this.navigations || 0) + 1; }
  appendChild(n) { n.parent = this; this.children.push(n); return n; }
  get firstChild() { return this.children[0]; }
  removeChild(n) { this.children = this.children.filter(x => x !== n); n.parent = null; }
  contains(n) { return n === this || this.children.some(c => c.contains(n)); }
  matches(s) {
    if (s.endsWith(':checked')) return !!this.checked && this.matches(s.slice(0, -8));
    if (s.startsWith('.')) return this.classes.has(s.slice(1));
    const m = s.match(/^(\w+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])?$/);
    return m && (!m[1] || this.tag === m[1]) && (!m[2] || (this.hasAttribute(m[2]) && (m[3] === undefined || this.getAttribute(m[2]) === m[3])));
  }
  querySelectorAll(s) { return this.children.flatMap(c => [...(c.matches(s) ? [c] : []), ...c.querySelectorAll(s)]); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  closest(s) { return this.matches(s) ? this : this.parent?.closest(s) || null; }
  focus() { if (this.getClientRects().length) this.doc.activeElement = this; }
  scrollIntoView() {}
  getBoundingClientRect() { return { top: 0, bottom: 100, width: 100, height: 100 }; }
  getClientRects() { return this.getAttribute('style') === 'display: contents' || this.hidden ? [] : [this.getBoundingClientRect()]; }
  replaceWith(n) {
    if (this.contains(this.doc.activeElement)) this.doc.activeElement = this.doc.body;
    n.parent = this.parent; this.parent.children[this.parent.children.indexOf(this)] = n; this.parent = null;
  }
}
function documentHarness() {
  const doc = { readyState: 'complete', listeners: {}, addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }, createElement(tag) { return new Element(tag, {}, doc); } };
  doc.body = new Element('body', {}, doc); doc.documentElement = new Element('html', {}, doc); doc.activeElement = doc.body;
  doc.querySelectorAll = s => doc.body.querySelectorAll(s); doc.querySelector = s => doc.body.querySelector(s);
  doc.importNode = n => {
    const copy = new Element(n.tag, n.attrs, doc); copy.hidden = n.hidden; copy.textContent = n.textContent;
    n.children.forEach(c => copy.appendChild(doc.importNode(c))); return copy;
  };
  const requests = [];
  const fetch = url => new Promise((resolve, reject) => requests.push({ url, resolve, reject }));
  return { doc, requests, fetch, node: (tag, attrs) => new Element(tag, attrs, doc) };
}
// Produktionsaufbau aus tp-teppich-rechner-daten.liquid, ohne echte Katalogdaten.
// Beide Listen enden absichtlich mit null statt einem nachgestellten Komma.
const daten = JSON.stringify({ kettel: null, pauschale: null, gesamt: 1, teppiche: [{
  id: 1, titel: 'Test', url: '/test', bild: null, qualitaet: '', art: 'cover', kante_inkl: false,
  max_l: 600, mindest: 0, kg_qm: 0, max_kg: 0, farben: [{ id: 1, p: 100, alt: 0, w: 400 }, null],
}, null] });
function rechnerHarness(saved = { w: 200, l: 300 }) {
  const h = documentHarness(); const root = h.doc.body.appendChild(h.node('div', { 'data-tp-rechner-root': '' }));
  const form = root.appendChild(h.node('form', { 'data-tp-rechner': '' }));
  const w = form.appendChild(h.node('input', { 'data-tp-rechner-breite': '' }));
  const l = form.appendChild(h.node('input', { 'data-tp-rechner-laenge': '' }));
  const mehr = form.appendChild(h.node('div', { 'data-tp-rechner-mehr': '' }));
  const plus = form.appendChild(h.node('button', { 'data-tp-rechner-plus': '' }));
  const wahl = {};
  for (const [name, value, farben] of [['farbe', '', ''], ['farbe', 'grau', '8,5'], ['art', '', ''], ['art', 'flauschig', ''], ['art', 'robust', '']]) {
    const feld = wahl[name] ||= form.appendChild(Object.assign(h.node('select', { 'data-tp-rechner-wahl': name }), { selectedIndex: 0 }));
    feld.options = feld.children;
    feld.appendChild(Object.assign(h.node('option', farben ? { 'data-tp-farben': farben } : {}), { value }));
  }
  for (const key of ['daten', 'fehler', 'ergebnis', 'liste', 'summe']) root.appendChild(h.node('div', { [`data-tp-rechner-${key}`]: '' }));
  root.querySelector('[data-tp-rechner-daten]').setAttribute('data-tp-rechner-quelle', '/data');
  let storage = JSON.stringify(saved);
  const context = vm.createContext({ document: h.doc, URL, URLSearchParams, fetch: h.fetch, setTimeout: fn => fn(), sessionStorage: { getItem: () => storage, setItem: (_, v) => { storage = v; }, removeItem: () => { storage = 'null'; } }, window: { location: { href: 'https://example.test/collection', search: '', replace() {} } } });
  vm.runInContext(read('assets/tp-masstepich-rechnung.js'), context); vm.runInContext(rechner, context);
  const waehle = (name, value) => { wahl[name].selectedIndex = wahl[name].children.findIndex(o => o.value === value); wahl[name].dispatchEvent({ type: 'change' }); };
  return { ...h, root, form, w, l, mehr, plus, wahl, waehle, storage: () => JSON.parse(storage), async answer(text = daten, ok = true) { h.requests.at(-1).resolve({ ok, status: ok ? 200 : 503, text: async () => text }); await tick(); } };
}

test('Frueher Submit erhaelt 350 x 350 statt gespeicherter 200 x 300', async () => {
  const h = rechnerHarness(); h.w.value = '350'; h.l.value = '350'; h.form.requestSubmit(); await h.answer();
  assert.deepEqual(h.storage(), { w: 350, l: 350 }); assert.equal(h.form.navigations || 0, 0);
  assert.match(h.root.querySelector('[data-tp-rechner-summe]').textContent, /350 × 350/);
});
test('Teilweise Eingabe und bewusstes Leeren bleiben erhalten; unberuehrter Rueckweg restauriert', async () => {
  const partial = rechnerHarness(); partial.w.value = '350'; await partial.answer(); assert.equal(partial.w.value, '350'); assert.equal(partial.l.value, '');
  const cleared = rechnerHarness(); cleared.form.dispatchEvent({ type: 'input' }); await cleared.answer(); assert.equal(cleared.w.value, ''); assert.equal(cleared.l.value, '');
  const untouched = rechnerHarness(); await untouched.answer(); assert.equal(untouched.w.value, 200); assert.equal(untouched.l.value, 300);
});
for (const payload of ['ungueltiges JSON', '{}', '{"teppiche":{}}', '{"teppiche":[false]}', '{"teppiche":[5]}', '{"teppiche":[{"farben":[false]}]}']) {
  test('Ungueltige Antwort schuetzt Submit und kann wiederholt werden: ' + payload, async () => {
    const h = rechnerHarness(); h.w.value = '350'; h.l.value = '350'; h.form.requestSubmit(); await h.answer(payload);
    assert.equal(h.form.navigations || 0, 0); assert.equal(h.root.hasAttribute('data-tp-rechner-bereit'), false);
    assert.equal(h.root.querySelector('[data-tp-rechner-fehler]').hidden, false);
    h.form.requestSubmit(); assert.equal(h.requests.length, 2); await h.answer();
    assert.deepEqual(h.storage(), { w: 350, l: 350 }); assert.equal(h.form.navigations || 0, 0);
  });
}
test('Rechner uebersteht zwei 503 und rechnet nach dem dritten Versuch', async () => {
  const h = rechnerHarness(null); h.w.value = '350'; h.l.value = '350'; h.form.requestSubmit(); await h.answer('', false);
  h.form.requestSubmit(); await h.answer('', false); h.form.requestSubmit(); await h.answer();
  assert.equal(h.requests.length, 3); assert.deepEqual(h.storage(), { w: 350, l: 350 }); assert.equal(h.form.navigations || 0, 0);
});

test('Fehleingabe nach gueltigem Mass verbirgt das alte Ergebnis', async () => {
  for (const [w, l] of [['30', '30'], ['abc', '300'], ['', '300']]) {
    const h = rechnerHarness(null); h.w.value = '200'; h.l.value = '300'; h.form.requestSubmit(); await h.answer();
    const ergebnis = h.root.querySelector('[data-tp-rechner-ergebnis]');
    assert.equal(ergebnis.hidden, false); assert.equal(h.doc.documentElement.classList.contains('tp-rechner-aktiv'), true);
    h.w.value = w; h.l.value = l; h.form.requestSubmit();
    assert.equal(h.root.querySelector('[data-tp-rechner-fehler]').hidden, false, `${w} x ${l}: Fehlermeldung`);
    assert.equal(ergebnis.hidden, true, `${w} x ${l}: altes Ergebnis 200 x 300 verborgen`);
    assert.equal(h.doc.documentElement.classList.contains('tp-rechner-aktiv'), false, 'Raster wieder sichtbar');
    h.w.value = '250'; h.l.value = '300'; h.form.requestSubmit();
    assert.equal(ergebnis.hidden, false); assert.match(h.root.querySelector('[data-tp-rechner-summe]').textContent, /250 × 300 cm/);
  }
});
test('Komma und Punkt: auf ganze cm aufgerundet und sichtbar gesagt, wie auf der Produktseite', async () => {
  const h = rechnerHarness(null); h.w.value = '200,5'; h.l.value = '300.2'; h.form.requestSubmit(); await h.answer();
  assert.equal(h.root.querySelector('[data-tp-rechner-fehler]').hidden, true);
  assert.equal(h.w.value, '201'); assert.equal(h.l.value, '301');
  const summe = h.root.querySelector('[data-tp-rechner-summe]').textContent;
  assert.match(summe, /201 × 301 cm \(aufgerundet: 200,5 → 201 cm, 300,2 → 301 cm\)/);
  assert.deepEqual(h.storage(), { w: 201, l: 301 });
  const glatt = rechnerHarness(null); glatt.w.value = '200,0'; glatt.l.value = '300'; glatt.form.requestSubmit(); await glatt.answer();
  assert.equal(glatt.w.value, '200');
  assert.doesNotMatch(glatt.root.querySelector('[data-tp-rechner-summe]').textContent, /aufgerundet/);
  for (const falsch of ['200,', ',5', '2,0,0', '200 cm']) {
    const f = rechnerHarness(null); f.w.value = falsch; f.l.value = '300'; f.form.requestSubmit(); await f.answer();
    assert.equal(f.root.querySelector('[data-tp-rechner-fehler]').hidden, false, falsch);
  }
});

test('Querverweise unter dem Ergebnis nehmen das gerechnete Mass mit', async () => {
  const h = rechnerHarness(null);
  const ergebnis = h.root.querySelector('[data-tp-rechner-ergebnis]');
  const link = ergebnis.appendChild(h.node('a', { 'data-tp-mass-link': '/collections/jab-anstoetz-teppiche-nach-mass' }));
  h.w.value = '200'; h.l.value = '300'; h.form.requestSubmit(); await h.answer();
  assert.equal(link.href, '/collections/jab-anstoetz-teppiche-nach-mass?breite=200&laenge=300');
  h.w.value = '250,4'; h.form.requestSubmit();
  assert.equal(link.href, '/collections/jab-anstoetz-teppiche-nach-mass?breite=251&laenge=300');
});

function reihenHarness() {
  const h = documentHarness(); const row = h.doc.body.appendChild(h.node('section', { class: 'tp-zubehoer-produkte--teppich-gruppe', 'data-tp-reihe-gruppe': 'weich', 'data-tp-reihe-nachladen': '/rows' }));
  function cards(count) {
    const area = h.node('div', { 'data-tp-reihe-karten': '' });
    for (let i = 0; i < count; i++) {
      const card = area.appendChild(h.node('div', { class: 'resource-list__item' }));
      // Horizon-Karten: der umschliessende Link hat display: contents;
      // der spaetere CTA kann mit derselben Zieladresse wirklich Fokus tragen.
      card.appendChild(h.node('a', { href: '/product-' + i, style: 'display: contents' }));
      card.appendChild(h.node('a', { href: '/product-' + i, class: 'qa-visible-cta' }));
      card.appendChild(h.node('img', { src: '/bild.jpg?width=3840', srcset: '/bild.jpg?width=600 600w, /bild.jpg?width=1440 1440w', loading: 'lazy', sizes: 'auto, (min-width: 750px) 25.0vw, 50vw' }));
    }
    area.appendChild(h.node('button', { 'data-tp-gruppe-mehr': '' })); return area;
  }
  row.appendChild(cards(4));
  const fallback = row.appendChild(h.node('div', { 'data-tp-reihe-ersatz': '' }));
  const status = fallback.appendChild(h.node('p', { 'data-tp-reihe-fehler': '' })); status.hidden = true;
  const retry = fallback.appendChild(h.node('button', { 'data-tp-reihe-erneut': '' })); retry.hidden = true;
  fallback.appendChild(h.node('a', { href: '/collections/teppich-nach-mass?view=teppiche-alle' }));
  const loaded = { querySelector: () => cards(7) };
  let idle;
  const css = { supports: () => true };
  vm.runInNewContext(reihenScript, { document: h.doc, CSS: css, window: { CSS: css, requestIdleCallback(fn) { idle = fn; } }, fetch: h.fetch, DOMParser: class { parseFromString() { return loaded; } } });
  idle();
  return { ...h, row, fallback, status, retry, click(target) { for (const fn of h.doc.listeners.click) fn({ target }); }, async answer(ok = true) { h.requests.at(-1).resolve({ ok, status: ok ? 200 : 503, text: async () => 'synthetische Reihen' }); await tick(); } };
}
test('Reihen: wiederholter 503 laesst Retry und Liste erreichbar, Erfolg beendet Fehlerzustand', async () => {
  const h = reihenHarness(); await h.answer(false);
  assert.equal(h.retry.hidden, false); assert.equal(h.status.hidden, false); assert.equal(h.fallback.hidden, false);
  h.retry.focus(); h.click(h.retry); await h.answer(false); assert.equal(h.retry.hidden, false);
  h.click(h.retry); await h.answer(); assert.equal(h.requests.length, 3); assert.equal(h.fallback.hidden, true);
  assert.equal(h.row.querySelectorAll('.resource-list__item').length, 7); assert.equal(h.doc.activeElement.getAttribute('href'), '/product-0');
});
test('Reihen: nachgeladene Kartenbilder kommen ohne sizes=auto (kein 1440-px-Abruf vor dem Layout)', async () => {
  const h = reihenHarness();
  assert.equal(h.row.querySelectorAll('img')[0].getAttribute('sizes'), 'auto, (min-width: 750px) 25.0vw, 50vw');
  await h.answer();
  const bilder = h.row.querySelectorAll('img');
  assert.equal(bilder.length, 7);
  for (const img of bilder) {
    assert.equal(img.getAttribute('sizes'), '(min-width: 750px) 25.0vw, 50vw');
    // importNode kopiert in Attributreihenfolge: srcset erst nach loading und sizes.
    const reihenfolge = Object.keys(img.attrs);
    assert.deepEqual(reihenfolge.slice(-2), ['src', 'srcset']);
    assert.ok(reihenfolge.indexOf('loading') < reihenfolge.indexOf('srcset'));
    assert.equal(img.getAttribute('srcset'), '/bild.jpg?width=600 600w, /bild.jpg?width=1440 1440w');
  }
});
test('Reihen: fokussierter vorhandener Produktlink bleibt nach Ersatz beim selben Produkt', async () => {
  const h = reihenHarness(); h.row.querySelectorAll('.qa-visible-cta')[2].focus(); await h.answer();
  assert.equal(h.doc.activeElement.getAttribute('href'), '/product-2'); assert.equal(h.row.contains(h.doc.activeElement), true);
  assert.equal(h.doc.activeElement.classList.contains('qa-visible-cta'), true);
});
test('Reihen: frueher Mehrklick fuehrt Fokus zur ersten neu sichtbaren Karte', async () => {
  const h = reihenHarness(); const more = h.row.querySelector('[data-tp-gruppe-mehr]'); more.focus(); h.click(more);
  assert.equal(h.row.classList.contains('is-offen'), false, 'Noch keine neuen Karten: Mobile muss den Mehrknopf weiter zeigen');
  assert.equal(h.doc.activeElement, more);
  await tick(); assert.equal(h.row.classList.contains('is-offen'), false);
  await h.answer();
  assert.equal(h.doc.activeElement.getAttribute('href'), '/product-4'); assert.equal(h.row.classList.contains('is-offen'), true);
});
test('Reihen: nach fruehem Mehrklick wird zwischenzeitlich anderer Fokus nicht zurueckgezogen', async () => {
  const h = reihenHarness(); const more = h.row.querySelector('[data-tp-gruppe-mehr]'); more.focus(); h.click(more);
  const outside = h.doc.body.appendChild(h.node('input')); outside.focus(); await h.answer();
  assert.equal(h.doc.activeElement, outside); assert.equal(h.row.classList.contains('is-offen'), true);
});
test('Reihen: frueher Mehrklick und 503 lassen denselben Mehrknopf fuer erneuten Versuch stehen', async () => {
  const h = reihenHarness(); const more = h.row.querySelector('[data-tp-gruppe-mehr]'); more.focus(); h.click(more); await h.answer(false);
  assert.equal(h.row.classList.contains('is-offen'), false); assert.equal(h.doc.activeElement, more); assert.equal(h.row.contains(more), true);
  h.click(more); await h.answer(false); assert.equal(h.row.classList.contains('is-offen'), false);
  h.click(more); await h.answer(); assert.equal(h.doc.activeElement.getAttribute('href'), '/product-4'); assert.equal(h.row.classList.contains('is-offen'), true);
});
test('Reihen: nur fokussierter Mehrknopf bleibt bei geschlossener Reihe erhalten', async () => {
  const h = reihenHarness(); h.row.querySelector('[data-tp-gruppe-mehr]').focus(); await h.answer();
  assert.equal(h.doc.activeElement.hasAttribute('data-tp-gruppe-mehr'), true); assert.equal(h.row.contains(h.doc.activeElement), true);
});
test('Reihen: Mehrklick nach abgeschlossenem Nachladen fuehrt Fokus zur fuenften Karte', async () => {
  const h = reihenHarness(); await h.answer();
  const more = h.row.querySelector('[data-tp-gruppe-mehr]'); more.focus();
  // Wie im nativen Mobile-Fall: ein per CSS verborgener Knopf verliert Fokus.
  const add = h.row.classList.add;
  h.row.classList.add = cls => { add(cls); if (cls === 'is-offen' && h.doc.activeElement === more) h.doc.activeElement = h.doc.body; };
  h.click(more);
  assert.equal(h.doc.activeElement.getAttribute('href'), '/product-4'); assert.equal(h.row.classList.contains('is-offen'), true);
});
test('Reihen: Mehrklick nach Nachladen stiehlt keinen anderswo stehenden Fokus', async () => {
  const h = reihenHarness(); await h.answer();
  const outside = h.doc.body.appendChild(h.node('input')); outside.focus(); h.click(h.row.querySelector('[data-tp-gruppe-mehr]'));
  assert.equal(h.doc.activeElement, outside); assert.equal(h.row.classList.contains('is-offen'), true);
});
test('Reihen: Fokus ausserhalb wird nicht entzogen', async () => {
  const h = reihenHarness(); const outside = h.doc.body.appendChild(h.node('input')); outside.focus(); await h.answer(); assert.equal(h.doc.activeElement, outside);
});
test('Ohne JavaScript rendert der Ersatzweg eine ehrliche normale Liste, keine toten Filter', async () => {
  const fallback = section.match(/{%- if tp_tg_gesamt > list_items_array.size -%}[\s\S]*?data-tp-reihe-ersatz[\s\S]*?{%- endif -%}/)[0];
  const engine = new Liquid();
  for (const url of ['/collections/teppich-nach-mass', '/de/collections/teppich-nach-mass']) {
    const html = await engine.parseAndRender(fallback, { tp_tg_gesamt: 7, list_items_array: [1, 2, 3, 4], collection: { url } });
    assert.match(html, /Alle Maßteppiche als Liste ansehen/);
    assert.ok(html.includes(`href="${url}?view=teppiche-alle"`));
    assert.doesNotMatch(html, /filter\.|<noscript/);
  }
});
test('Ersatzansicht rendert serverseitige Folgeseiten statt JavaScript-Nachladen', async () => {
  const template = JSON.parse(read('templates/collection.teppiche-alle.json').replace(/^\s*\/\*[\s\S]*?\*\//, ''));
  const section = Object.values(template.sections).find(s => s.type === 'main-collection');
  const engine = new Liquid({ root: fileURLToPath(new URL('../../snippets/', import.meta.url)), extname: '.liquid' });
  for (const tag of ['doc', 'style', 'stylesheet']) {
    engine.registerTag(tag, { parse(token, tokens) { while (tokens.length && tokens.shift().name !== 'end' + tag) {} }, render() { return ''; } });
  }
  engine.registerFilter('inline_asset_content', () => '');
  engine.registerFilter('t', value => value);
  const next = '/collections/teppich-nach-mass?view=teppiche-alle&page=2';
  const html = await engine.parseAndRender(read('snippets/product-grid.liquid'), {
    section: { ...section, id: 'qa-list' }, products: [{}], children: '<li>Testqualität</li>', request: { design_mode: true },
    enable_infinite_scroll: section.settings.enable_infinite_scroll,
    paginate: { pages: 6, current_page: 1, next: { url: next }, parts: [{ title: '1', is_link: false }, { title: '2', is_link: true, url: next }] },
  });
  assert.match(html, /class="pagination"/); assert.ok(html.includes(`href="${next}"`));
  assert.doesNotMatch(html, /ref="viewMoreNext"/);
});

// Zentrale Aktion (snippets/tp-aktion-laufend, Daten "aktion"): die Karte nennt den Preis
// nach Abzug wie Konfigurator und Warenkorb, der volle Preis steht als Streichpreis daneben.
// Beispiel aus dem Auftrag: gekettelt, 0,21 EUR je 0,01 m2, 185 x 260 cm, Winterdeals.
test('Mass-Liste: Karte mit laufender Aktion zeigt Aktionspreis und Streichpreis, ohne Aktion wie bisher', async () => {
  const teppich = (id, aktion) => ({ id, titel: 'T' + id, url: '/t' + id, bild: null, qualitaet: '', art: 'ketteln', kante_inkl: false,
    max_l: 1000, mindest: 9900, kg_qm: 0, max_kg: 0, ...(aktion ? { aktion, zs: false } : {}), farben: [{ id: id * 10, p: 21, alt: 0, w: 400 }, null] });
  const text = JSON.stringify({ kettel: 19, pauschale: null, gesamt: 2, teppiche: [teppich(1), teppich(2, '19|2026-12-31|191|ja'), null] });
  const h = rechnerHarness(null); h.w.value = '185'; h.l.value = '260'; h.form.requestSubmit(); await h.answer(text);
  const karten = h.root.querySelector('[data-tp-rechner-liste]').children;
  const texte = k => { const out = []; (function walk(n) { if (n.textContent) out.push(n.tag + ':' + n.textContent); n.children.forEach(walk); })(k); return out; };
  // Guenstigste zuerst: der Teppich in der Aktion.
  assert.match(karten[0].querySelector('a').href, /^\/t2\?variant=20&breite=185&laenge=260$/);
  assert.ok(texte(karten[0]).includes('span:224,17 €'), texte(karten[0]).join(' | '));
  assert.ok(texte(karten[0]).includes('s:270,11 €'));
  assert.equal(karten[0].querySelector('s').getAttribute('aria-label'), 'statt 270,11 €');
  assert.ok(texte(karten[0]).includes('span:ab'), '"ab" bleibt: guenstigste Farbe');
  assert.ok(texte(karten[1]).includes('span:270,11 €'));
  assert.equal(karten[1].querySelector('s'), null, 'ohne Aktion kein Streichpreis');
  assert.match(h.root.querySelector('[data-tp-rechner-summe]').textContent, /2 von 2 Qualitäten gibt es in 185 × 260 cm – ab 224,17 €/);
  // Trifft der Rabatt die Servicezeilen (Daten "service_promille"), ist der Kettelservice
  // auch beim Teppich ausserhalb der Aktion reduziert - wie im Warenkorb (890 x 3 Cent).
  const mitService = JSON.stringify({ ...JSON.parse(text), service_promille: 191 });
  const s = rechnerHarness(null); s.w.value = '185'; s.l.value = '260'; s.form.requestSubmit(); await s.answer(mitService);
  const sk = s.root.querySelector('[data-tp-rechner-liste]').children;
  assert.ok(texte(sk[0]).includes('span:224,17 €'), 'in der Aktion kein doppelter Abzug');
  assert.ok(texte(sk[1]).includes('span:243,41 €'), texte(sk[1]).join(' | '));
  assert.ok(texte(sk[1]).includes('s:270,11 €'));
});

// --- Mehrere Masse und Schnellauswahl (Inhaber 2026-12-06) ---
const zwei = JSON.stringify({ kettel: null, pauschale: null, gesamt: 2, teppiche: [
  { id: 1, titel: 'Flausch', url: '/flausch', bild: null, qualitaet: '', g: 'flauschig', art: 'cover', kante_inkl: false, max_l: 600, mindest: 0, kg_qm: 0, max_kg: 0, farben: [{ id: 11, p: 100, alt: 0, w: 400 }, null] },
  { id: 2, titel: 'Schmal', url: '/schmal', bild: null, qualitaet: '', g: 'weich', art: 'cover', kante_inkl: false, max_l: 600, mindest: 0, kg_qm: 0, max_kg: 0, farben: [{ id: 21, p: 50, alt: 0, w: 120 }, null] },
  null] });
const karteText = k => { const out = []; (function walk(n) { if (n.textContent) out.push(n.textContent); n.children.forEach(walk); })(k); return out.join(' | '); };

test('Plus: zweites Mass, Preis zusammen, je Mass ein Link, Speicher mit "mehr"', async () => {
  const h = rechnerHarness(null); await h.answer(zwei);
  h.plus.dispatchEvent({ type: 'click' });
  const zeile = h.mehr.querySelector('[data-tp-rechner-zusatz]');
  assert.ok(zeile, 'zweite Zeile angelegt');
  assert.equal(zeile.getAttribute('aria-label'), 'Maß 2');
  h.w.value = '200'; h.l.value = '300';
  zeile.querySelector('[data-tp-zusatz-breite]').value = '100';
  zeile.querySelector('[data-tp-zusatz-laenge]').value = '150';
  h.form.requestSubmit();
  const karten = h.root.querySelector('[data-tp-rechner-liste]').children;
  // Flausch: 600 + 150 Einheiten x 1 EUR = 750 EUR. Schmal ist nur 120 cm breit -> passt nicht.
  assert.match(karteText(karten[0]), /Flausch \| ab \| 750 € \| 2 Teppiche zusammen, inkl\. Einfassung/);
  assert.deepEqual(karten[0].querySelectorAll('a').map(a => a.href), ['/flausch?variant=11&breite=200&laenge=300&masse=200x300,100x150', '/flausch?variant=11&breite=200&laenge=300&masse=200x300,100x150', '/flausch?variant=11&breite=100&laenge=150&masse=200x300,100x150']);
  assert.match(karteText(karten[0]), /100 × 150 cm \| 150 €/);
  assert.match(karteText(karten[1]), /Nur bis 120 × 600 cm/);
  assert.match(h.root.querySelector('[data-tp-rechner-summe]').textContent, /1 von 2 Qualitäten gibt es in allen 2 Maßen \(200 × 300, 100 × 150 cm\) – zusammen ab 750 €/);
  assert.deepEqual(h.storage(), { w: 200, l: 300, mehr: [{ w: 100, l: 150 }] });
  // Leere Zusatzzeile zaehlt nicht, fehlerhafte nennt die Nummer.
  zeile.querySelector('[data-tp-zusatz-breite]').value = '30';
  h.form.requestSubmit();
  assert.match(h.root.querySelector('[data-tp-rechner-fehler]').textContent, /^Maß 2: Beide Seiten mindestens 50 cm\./);
  zeile.querySelector('[data-tp-zusatz-breite]').value = ''; zeile.querySelector('[data-tp-zusatz-laenge]').value = '';
  h.form.requestSubmit();
  assert.deepEqual(h.storage(), { w: 200, l: 300 });
});

test('Plus: gespeicherte weitere Masse kommen beim Rueckweg wieder', async () => {
  const h = rechnerHarness({ w: 200, l: 300, mehr: [{ w: 100, l: 150 }, { w: 20, l: 20 }] }); await h.answer(zwei);
  const zeilen = h.mehr.querySelectorAll('[data-tp-rechner-zusatz]');
  assert.equal(zeilen.length, 1, 'ungueltiges Mass aus dem Speicher wird verworfen');
  assert.equal(zeilen[0].querySelector('[data-tp-zusatz-breite]').value, 100);
  assert.match(h.root.querySelector('[data-tp-rechner-summe]').textContent, /in allen 2 Maßen/);
});

test('Plus: hoechstens fuenf Masse, danach verschwindet der Knopf', async () => {
  const h = rechnerHarness(null); await h.answer(zwei);
  for (let i = 0; i < 6; i++) h.plus.dispatchEvent({ type: 'click' });
  assert.equal(h.mehr.querySelectorAll('[data-tp-rechner-zusatz]').length, 4);
  assert.equal(h.plus.hidden, true);
  h.mehr.querySelectorAll('[data-tp-rechner-weg]')[0].dispatchEvent({ type: 'click' });
  assert.equal(h.mehr.querySelectorAll('[data-tp-rechner-zusatz]').length, 3);
  assert.equal(h.plus.hidden, false);
});

test('Schnellauswahl Art filtert die Liste sofort, ohne neue Anfrage', async () => {
  const h = rechnerHarness(null); await h.answer(zwei);
  h.w.value = '100'; h.l.value = '100'; h.form.requestSubmit();
  assert.equal(h.root.querySelector('[data-tp-rechner-liste]').children.length, 2);
  h.waehle('art', 'flauschig');
  const liste = h.root.querySelector('[data-tp-rechner-liste]').children;
  assert.equal(liste.length, 1); assert.match(karteText(liste[0]), /Flausch/);
  assert.match(h.root.querySelector('[data-tp-rechner-summe]').textContent, /^1 von 1 Qualitäten Ihrer Auswahl gibt es in 100 × 100 cm/);
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.wahl.art.children.map(o => o.value), ['', 'flauschig'], 'Art ohne Treffer steht nicht zur Auswahl');
  h.waehle('farbe', 'grau'); await h.answer(JSON.stringify({ ...JSON.parse(zwei), teppiche: [null] }));
  assert.match(h.root.querySelector('[data-tp-rechner-summe]').textContent, /Keine Qualität passt zu Ihrer Auswahl/);
});

test('Schnellauswahl Farbe holt die Liste mit Shopify-Farbfilter und rechnet mit den gefilterten Teppichen', async () => {
  const h = rechnerHarness(null); await h.answer(zwei);
  h.w.value = '100'; h.l.value = '100'; h.form.requestSubmit();
  h.waehle('farbe', 'grau');
  assert.equal(h.requests.length, 2);
  const url = new URL(h.requests[1].url, 'https://example.test');
  assert.equal(url.pathname, '/data');
  assert.deepEqual(url.searchParams.getAll('filter.v.t.shopify.color-pattern'), ['gid://shopify/TaxonomyValue/8', 'gid://shopify/TaxonomyValue/5']);
  const grau = JSON.stringify({ kettel: null, pauschale: null, gesamt: 2, teppiche: [{ ...JSON.parse(zwei).teppiche[0], farben: [{ id: 12, p: 120, alt: 0, w: 400 }, null] }, null] });
  await h.answer(grau);
  const liste = h.root.querySelector('[data-tp-rechner-liste]').children;
  assert.equal(liste.length, 1);
  assert.equal(liste[0].querySelector('a').href, '/flausch?variant=12&breite=100&laenge=100');
  assert.match(karteText(liste[0]), /120 €/);
  // Zurueck auf "Alle": wieder der geladene Bestand, keine Anfrage.
  h.waehle('farbe', '');
  assert.equal(h.requests.length, 2); assert.equal(h.root.querySelector('[data-tp-rechner-liste]').children.length, 2);
});
