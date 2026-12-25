// "Text kopieren" auf der Versandkarte: Meldet der Server eine veraltete Seite, muss die Warnung zu sehen sein und die
// Karte neu geladen werden. Klick durch den echten Handler, Seite und Server nachgebaut, erfundene Daten.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const element = () => ({ className: '', textContent: '', dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, children: [], append() {}, remove() {}, setAttribute() {}, contains: () => false,
  querySelector: () => null, querySelectorAll: () => [], appendChild(k) { this.children.push(k); }, get firstElementChild() { return this.children[0]; } });
const toastRoot = element(); const main = element();
globalThis.document = { title: '', activeElement: null, body: element(), documentElement: element(), addEventListener() {}, getElementById: () => null, createElement: element,
  querySelectorAll: () => [], querySelector: s => ({ '#toastRoot': toastRoot, '#main': main })[s] ?? null };
let kopiert; let posts; let abrufe; let antwort;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (t) => { kopiert.push(t); } } } });
globalThis.fetch = async (url, opt = {}) => {
  if (opt.method === 'POST') { posts.push(JSON.parse(opt.body)); return { ok: antwort.status === 200, status: antwort.status, json: async () => antwort.rumpf }; }
  abrufe.push(String(url));
  return { ok: true, status: 200, json: async () => ({ verfuegbar: false, kandidaten: [] }) };
};
const { versandVorbereiten, versandVorbereitenKlick } = await import('../ansichten/einkauf/versand-vorbereiten.mjs');

const ORDER = 'gid://shopify/Order/1';
/** Klick auf den Kopierknopf einer Karte, die der Browser schon laenger zeigt. */
async function klicke(server, daten = { vvKopieren: ORDER, vvWeg: 'GEL' }) {
  kopiert = []; posts = []; abrufe = []; antwort = server; toastRoot.children = [];
  versandVorbereiten.daten = { verfuegbar: true, kandidaten: [{ alt: true }] };
  const knopf = { dataset: daten, closest: () => ({ querySelector: () => ({ value: 'Auftragstext' }) }) };
  assert.equal(versandVorbereitenKlick({ target: { closest: s => (s === '[data-vv-kopieren]' ? knopf : null) }, preventDefault() {} }), true);
  for (let i = 0; i < 5; i += 1) await new Promise(ok => setTimeout(ok, 5));
  return { hinweise: toastRoot.children.map(e => [e.className.trim(), e.textContent]), neuGeladen: abrufe.some(u => u.includes('/api/einkauf/versand-vorbereitung')) };
}

test('veraltete Seite: Warnung des Servers ist zu sehen, die Karte wird neu geladen', async () => {
  const r = await klicke({ status: 200, rumpf: { ok: true, warnung: 'Bitte nicht verschicken: Testgrund.' } });
  assert.deepEqual(kopiert, ['Auftragstext']);
  assert.deepEqual(posts, [{ aktion: 'versandVorbereitet', orderId: ORDER, art: 'kopiert', weg: 'GEL' }]);
  assert.deepEqual(r.hinweise, [['toast', 'Kopiert'], ['toast warn', 'Bitte nicht verschicken: Testgrund.']]);
  assert.equal(r.neuGeladen, true);
  assert.notEqual(versandVorbereiten.daten?.kandidaten?.[0]?.alt, true, 'die alte Karte ist verworfen');
});

test('aktuelle Seite: nur "Kopiert", nichts wird neu geladen', async () => {
  const r = await klicke({ status: 200, rumpf: { ok: true } });
  assert.deepEqual(r, { hinweise: [['toast', 'Kopiert']], neuGeladen: false });
});

test('Vermerk nicht gespeichert: beim Auftragstext gemeldet, bei Portalfeldern still', async () => {
  const kaputt = { status: 500, rumpf: { error: 'Testfehler' } };
  const text = await klicke(kaputt);
  assert.match(text.hinweise[1].join(' '), /^toast crit Kopiert, aber nicht vermerkt \(Testfehler\)/);
  const felder = await klicke(kaputt, { vvKopieren: ORDER, vvWeg: 'GEL', vvArt: 'felder' });
  assert.equal(posts[0].art, 'felder');
  assert.deepEqual(felder.hinweise, [['toast', 'Kopiert']]);
});
