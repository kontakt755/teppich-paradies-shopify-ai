// w-526 (01.12.2026): Handy-Menue. Die Zwischenueberschrift "Bodenbelaege &
// Zubehoer" stand zweimal, weil "Verlegung & Service" mitten im Menue steht;
// drei Punkte zeigten einen Buchstaben statt eines Bildes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const root = new URL('../../', import.meta.url);
const lese = (pfad) => readFileSync(new URL(pfad, root), 'utf8');
const ohneDoc = (s) => s.replace(/\{%-? doc -?%\}[\s\S]*?\{%-? enddoc -?%\}/, '').replace(/\{% schema %\}[\s\S]*?\{% endschema %\}/, '');

// Echte Snippets fuer Zuordnung und Kurztext, alle uebrigen Unter-Snippets leer.
const echt = ['tp-menu-kachel-index', 'tp-menu-kurztext'];
const leer = ['tp-menu-link-sichtbar', 'tp-menu-bild', 'tp-menu-label', 'tp-produktzahl', 'tp-menu-spalten', 'tp-vinyl-nav',
  'tp-leisten-nav', 'tp-linoleum-nav', 'tp-kontakt-nav', 'tp-drawer-liste', 'tp-drawer-zeile', 'tp-drawer-icon'];
const templates = Object.fromEntries([
  ...echt.map((n) => [n, ohneDoc(lese(`snippets/${n}.liquid`))]),
  ...leer.map((n) => [n, n === 'tp-menu-label' ? '{{ link.title }}' : '']),
]);
const engine = new Liquid({ templates });

const punkt = (title, type) => ({ title, type, handle: title.toLowerCase().replace(/\W+/g, '-'), url: `/x/${title}`, links: [], object: {} });
const menue = [
  punkt('Teppichboden', 'collection_link'),
  punkt('Teppiche', 'collection_link'),
  punkt('Verlegung & Service', 'page_link'),
  punkt('Vinylboden', 'collection_link'),
  punkt('Angebote & Reste', 'collection_link'),
];

test('Handy-Menue: Service steht am Ende, jede Zwischenueberschrift genau einmal', async () => {
  const html = await engine.parseAndRender(ohneDoc(lese('snippets/tp-drawer-nav.liquid')), { linklist: { links: menue }, pages: {} });
  const labels = [...html.matchAll(/class="tp-dn__label"[^>]*>\s*([^<]+?)\s*</g)].map((m) => m[1]);
  assert.deepEqual(labels, ['Bodenbeläge &amp; Zubehör', 'Service &amp; Beratung']);
  const reihe = [...html.matchAll(/id="HeaderDrawer-([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(reihe, ['teppichboden', 'teppiche', 'vinylboden', 'angebote-reste', 'verlegung-service']);
});

const header = JSON.parse(lese('sections/header-group.json').replace(/^\s*\/\*[\s\S]*?\*\//, '')).sections.header_section;
const kachelBloecke = header.block_order.filter((id) => header.blocks[id].type === '_tp-menu-kachel').map((id) => header.blocks[id].settings);

async function kachelDaten() {
  const quelle = ohneDoc(lese('blocks/_tp-menu-kachel.liquid'));
  const bildEngine = new Liquid();
  bildEngine.registerFilter('image_url', (v) => `${v}?width=800`);
  let daten = '';
  for (const settings of kachelBloecke) daten += (await bildEngine.parseAndRender(quelle, { block: { settings } })).trim();
  return daten;
}

test('Kachel "nur Bild auch fuer": dasselbe Bild, kein Kurztext', async () => {
  const kacheln = await kachelDaten();
  const feld = async (title) => {
    const nr = Number((await engine.parseAndRender(templates['tp-menu-kachel-index'], { kacheln, link: { title, url: '/x' } })).trim());
    assert.ok(nr > 0, `${title} ohne Kachel`);
    const [, bild] = kacheln.split('~~')[nr - 1].split('|~|');
    const kurz = (await engine.parseAndRender(templates['tp-menu-kurztext'], { kacheln, link: { title, url: '/x' } })).trim();
    return { bild, kurz };
  };
  const erwartet = {
    'Kettelservice anfragen': /teppich-nach-mass-kante-massband\.jpg/,
    'Firmen- & Mengenangebot anfragen': /IMG_20230926_095237\.jpg/,
    'Angebote & Reste': /restrolle-/,
  };
  for (const [title, bild] of Object.entries(erwartet)) {
    const f = await feld(title);
    assert.match(f.bild, bild, title);
    assert.equal(f.kurz, '', `${title} darf keinen neuen Kurztext bekommen`);
  }
  // Die Ursprungspunkte behalten Bild und Kurztext
  assert.equal((await feld('Teppich nach Maß')).kurz, 'Wunschmaß, rundum eingefasst');
  assert.equal((await feld('Für Firmenkunden')).kurz, 'Gewerbliche Räume &amp; Objekte');
});

test('Header: kein Menuepunkt doppelt vergeben, auch nicht ueber "nur Bild"', () => {
  const punkte = kachelBloecke.flatMap((s) => [s.menu_match, s.image_only_match || ''].join('||').split('||').map((x) => x.trim()).filter(Boolean));
  assert.equal(new Set(punkte).size, punkte.length);
});
