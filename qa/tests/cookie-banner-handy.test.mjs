import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// Cookie-Hinweis (Issue 2996): Fenster ueber der ganzen Seite, bis entschieden
// ist (Benutzer 26.12.2026); nur Rechtstexte behalten die schmale Leiste, damit
// sie ohne Entscheidung lesbar sind. Geprueft wird der Block zwischen den
// Markern in snippets/tp-mobil.liquid.
const root = path.resolve(import.meta.dirname, '../..');
const quelle = fs.readFileSync(path.join(root, 'snippets/tp-mobil.liquid'), 'utf8');
const block = quelle.slice(quelle.indexOf('/* cookie-hinweis-anfang */'), quelle.indexOf('/* cookie-hinweis-ende */')).replace(/\/\*[\s\S]*?\*\//g, '');
const [, rest] = block.split('{%- if tp_cookie_leiste %}');
const [leiste, fenster] = rest.split('{%- else %}');
const regel = (css, selektor) => {
  const i = css.indexOf(selektor + ' {');
  assert.ok(i >= 0, `Regel fehlt: ${selektor}`);
  return css.slice(i, css.indexOf('}', i));
};
const HINWEIS = '#shopify-pc__banner.shopify-pc__banner__dialog';
const KNOEPFE = '#shopify-pc__banner button.shopify-pc__banner__btn-accept,\n  #shopify-pc__banner button.shopify-pc__banner__btn-decline';

test('Fenster deckt die ganze Seite ab und scrollt bei wenig Hoehe in sich', () => {
  const r = regel(fenster, HINWEIS);
  assert.match(r, /position:\s*fixed\s*!important/);
  assert.match(r, /inset:\s*0\s*!important/);
  assert.match(r, /overflow-y:\s*auto/);
  assert.match(r, /align-content:\s*safe center/);
});

test('Rechtstexte bleiben ohne Entscheidung lesbar: dort die Leiste, die Vorlagen gibt es wirklich', () => {
  assert.match(block, /request\.page_type == 'policy'/);
  const namen = /when ([^\n]+)/.exec(block)[1].split(',').map((n) => n.trim().replace(/'/g, ''));
  for (const n of ['agbs', 'datenschutzerklarung', 'impressum2', 'vertrag-widerrufen']) assert.ok(namen.includes(n), n);
  for (const n of namen) assert.ok(fs.existsSync(path.join(root, 'templates', `page.${n}.json`)), `Vorlage page.${n}.json fehlt`);
  assert.match(regel(leiste, HINWEIS), /inset:\s*auto 0 0 0\s*!important/);
  assert.match(regel(leiste, "body:has(> #shopify-pc__banner[style*='block']) > footer"), /padding-block-end:\s*1[2-9]\dpx/);
  const kontakt = regel(leiste, `body:has(.tp-sticky--show) ${HINWEIS}`);
  assert.ok(Number(/bottom:\s*calc\((\d+)px/.exec(kontakt)?.[1]) >= 53, 'Kontaktleiste (53 px) bleibt frei');
});

test('Akzeptieren und Ablehnen exakt gleich geregelt, Tippziele mindestens 44 px, nichts versteckt', () => {
  assert.match(regel(fenster, KNOEPFE), /flex: 1 1 0;/);
  assert.match(regel(leiste, KNOEPFE.replace('\n  ', '\n    ')), /flex: 1 1 0;/);
  for (const css of [fenster, leiste]) {
    assert.ok(Number(/min-height:\s*(\d+)px/.exec(regel(css, '#shopify-pc__banner button'))[1]) >= 44);
    const einzeln = css.split('\n').filter((z) => /btn-(accept|decline)/.test(z) && !/btn-accept,|btn-decline\s*\{/.test(z));
    assert.deepEqual(einzeln, [], 'Akzeptieren und Ablehnen nur gemeinsam gestalten');
    assert.ok(!/display:\s*none|visibility:\s*hidden|opacity:\s*0/.test(css), 'kein Knopf darf versteckt werden');
  }
});

test('Ausblenden bleibt moeglich: Schublade (scroll-lock), Warenkorbwache, Verkaufstest', () => {
  assert.ok(!/display:[^;]*!important/.test(fenster), 'ein eigenes display !important schluege deren Regeln');
  assert.match(fs.readFileSync(path.join(root, 'assets/tp-nav.css'), 'utf8'), /:root\[scroll-lock\] \.shopify-pc__banner__dialog \{\s*display: none !important/);
});

// Tastatur: das echte Skript aus der Datei, mit nachgebauter Seite
const tab = ({ fokus = 'seite', shiftKey = false, offen = true, dialogOffen = false, eigenerDialog = false, key = 'Tab' } = {}) => {
  const skript = /<script>([\s\S]*?)<\/script>/.exec(quelle)[1];
  let horcher, verhindert = false, gestoppt = false, ziel = null;
  const el = (name) => ({ name, focus: () => { ziel = name; } });
  const ziele = [el('link'), el('verwalten'), el('akzeptieren'), el('ablehnen')];
  const flaeche = (an) => ({ getClientRects: () => (an ? [1] : []) });
  const hinweis = { ...flaeche(offen), querySelectorAll: () => ziele, contains: (x) => ziele.includes(x) };
  const document = {
    activeElement: ziele.find((z) => z.name === fokus) ?? el('seite'),
    addEventListener: (_, f, fangphase) => { assert.equal(fangphase, true); horcher = f; },
    getElementById: (id) => (id === 'shopify-pc__banner' ? hinweis : flaeche(dialogOffen)),
    querySelector: (wahl) => { assert.equal(wahl, 'dialog[open]'); return eigenerDialog ? {} : null; },
  };
  vm.runInNewContext(skript, { document });
  horcher({ key, shiftKey, preventDefault: () => { verhindert = true; }, stopPropagation: () => { gestoppt = true; } });
  if (key !== 'Tab') assert.equal(gestoppt, verhindert);
  return verhindert ? ziel : null;
};

test('Tab fuehrt ins Fenster und bleibt darin', () => {
  assert.equal(tab(), 'link');
  assert.equal(tab({ shiftKey: true }), 'ablehnen');
  assert.equal(tab({ fokus: 'ablehnen' }), 'link');
  assert.equal(tab({ fokus: 'link', shiftKey: true }), 'ablehnen');
  assert.equal(tab({ fokus: 'verwalten' }), 'akzeptieren');
  assert.equal(tab({ fokus: 'akzeptieren', shiftKey: true }), 'verwalten');
});

test('Tab bleibt unberuehrt: Fenster zu, Einstellungsdialog offen, andere Taste', () => {
  assert.equal(tab({ offen: false }), null);
  assert.equal(tab({ dialogOffen: true }), null);
  assert.equal(tab({ key: 'a' }), null);
  for (const key of ['Enter', ' ']) {
    assert.equal(tab({ key, offen: false }), null);
    assert.equal(tab({ key, dialogOffen: true }), null);
  }
});

test('Eigener Dialog liegt schon offen (Boden-Finder): Tastatur gehoert dem Dialog', () => {
  for (const key of ['Tab', 'Enter', ' ']) assert.equal(tab({ key, eigenerDialog: true }), null);
});

test('Enter und Leertaste loesen hinter dem Fenster nichts aus, im Fenster wirken sie normal', () => {
  for (const key of ['Enter', ' ']) {
    assert.equal(tab({ key }), 'link');
    for (const fokus of ['link', 'verwalten', 'akzeptieren', 'ablehnen']) assert.equal(tab({ key, fokus }), null);
  }
});

// Tempo am Handy (gemessen 22.12.2026, Produktseite, 6 Sekunden nach dem Laden):
// Mit fuenf Regeln "html:has(...)" lief die Stilberechnung rund 900 ms, mit
// "body:has(...)" 24 ms. Am html-Element zaehlt der <head> mit, in den Shopify
// und die Messskripte laufend Elemente einfuegen; jede Einfuegung liess die
// ganze Seite neu berechnen. Darum: :has nie am html-Element oder an :root.
test('Keine Stilregel haengt mit :has am html-Element', () => {
  const treffer = [];
  for (const ordner of ['assets', 'sections', 'blocks', 'snippets', 'layout']) {
    for (const datei of fs.readdirSync(path.join(root, ordner)).filter((n) => /\.(css|liquid)$/.test(n))) {
      const css = fs.readFileSync(path.join(root, ordner, datei), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, '');
      for (const m of css.matchAll(/(?:^|[\s,}])(?:html|:root)(?:[.#[][^\s,{]*)?:has\(/g)) treffer.push(`${ordner}/${datei}: ${m[0].trim()}`);
    }
  }
  assert.deepEqual(treffer, [], 'stattdessen body:has(...) oder eine Klasse am html-Element setzen');
});
