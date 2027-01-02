import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const lies = datei => readFileSync(new URL('../../' + datei, import.meta.url), 'utf8');
const quelle = lies('assets/tp-mass-teilen.js');
const block = lies('blocks/tp-einfass-konfigurator.liquid');

function seite(url, navigator = {}) {
  const hoerer = {};
  const element = () => ({
    hidden: true, textContent: '', attr: {},
    getAttribute(n) { return this.attr[n] ?? null; }, setAttribute(n, w) { this.attr[n] = w; },
    addEventListener(n, f) { this[n] = f; },
  });
  const knopf = element(), status = element();
  knopf.attr['data-titel'] = 'Testteppich';
  const root = {
    querySelector: s => (s === '[data-mass-teilen]' ? knopf : s === '[data-mass-teilen-status]' ? status : null),
    addEventListener: (n, f) => { (hoerer[n] ||= []).push(f); },
  };
  const window = { location: new URL(url) };
  const document = { readyState: 'interactive', title: 'Seite', querySelectorAll: () => [root], addEventListener() {} };
  vm.runInNewContext(quelle, { window, document, navigator, URL, URLSearchParams });
  return {
    knopf, status, hoerer,
    mass: detail => hoerer['tp-ek:mass'].forEach(f => f({ detail })),
    klick: async () => { knopf.click(); await new Promise(r => setImmediate(r)); },
  };
}
const VOLL = 'https://shop.example/products/test?variant=2&breite=180&laenge=260&form=abgerundete-ecken&radius=20&band=17+Sand&masse=180x260%2C80x150&utm_source=x&gclid=y&preview_theme_id=123#details';

test('Der geteilte Link enthaelt genau die Konfiguration, keine Werbe- oder Vorschau-Kennungen', async () => {
  let geteilt;
  const s = seite(VOLL, { share: async d => { geteilt = d; } });
  s.mass({ f: 'abgerundete-ecken', w: 180, l: 260 });
  assert.equal(s.knopf.hidden, false);
  await s.klick();
  const link = new URL(geteilt.url);
  assert.deepEqual([...link.searchParams.keys()], ['variant', 'breite', 'laenge', 'form', 'radius', 'band', 'masse']);
  assert.equal(link.searchParams.get('band'), '17 Sand');
  assert.equal(link.hash, '');
  assert.equal(geteilt.title, 'Testteppich');
  assert.equal(s.status.hidden, true);
});

test('Ohne gueltiges Mass oder ohne Mass in der Adresse bleibt der Knopf weg', () => {
  const s = seite(VOLL); s.mass({ f: 'rechteck', w: 180, l: 260 }); s.mass(null);
  assert.equal(s.knopf.hidden, true);
  const schnellkauf = seite('https://shop.example/collections/teppiche'); schnellkauf.mass({ f: 'rechteck', w: 80, l: 150 });
  assert.equal(schnellkauf.knopf.hidden, true);
});

test('Ohne Teilen-Fenster wird kopiert, ohne Zwischenablage steht der Link da', async () => {
  let kopiert;
  const mit = seite(VOLL, { clipboard: { writeText: async t => { kopiert = t; } } });
  await mit.klick();
  assert.match(kopiert, /breite=180/); assert.equal(mit.status.textContent, 'Link kopiert');
  const gesperrt = seite(VOLL, { clipboard: { writeText: async () => { throw new Error('gesperrt'); } } });
  await gesperrt.klick();
  assert.match(gesperrt.status.textContent, /^Link zum Kopieren: https:/);
  const ohne = seite(VOLL); await ohne.klick();
  assert.match(ohne.status.textContent, /^Link zum Kopieren: https:/);
});

test('Selbst abgebrochen meldet nichts, ein echter Teilen-Fehler kopiert', async () => {
  const ab = seite(VOLL, { share: async () => { throw Object.assign(new Error(), { name: 'AbortError' }); } });
  await ab.klick(); assert.equal(ab.status.textContent, '');
  let kopiert;
  const fehler = seite(VOLL, { share: async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); }, clipboard: { writeText: async t => { kopiert = t; } } });
  await fehler.klick(); assert.ok(kopiert); assert.equal(fehler.status.textContent, 'Link kopiert');
});

test('Eingebunden in beiden Kaufwegen und vor dem Konfigurator geladen (sonst fehlt das erste Ereignis)', () => {
  assert.equal(block.split("render 'tp-mass-teilen'").length - 1, 2);
  assert.ok(block.indexOf("'tp-mass-teilen.js'") < block.indexOf("'tp-einfass-konfigurator.js' | asset_url"));
});
