// Ratgeber-Heft: Reihenfolge (snippets/tp-ratgeber-heftfolge.liquid), Uebersicht
// (sections/tp-ratgeber-magazin.liquid), Blaetterleiste der Artikelseite
// (sections/tp-ratgeber-blaettern.liquid) und Suche/Heft (assets/tp-magazin-heft.js).
//
// Grenze: LiquidJS ist nicht Shopifys Liquid. Gerendert wird die Reihenfolge
// mit nachgebauten Blogs; Bildfilter (image_url, asset_img_url) sind hier nur
// Durchreicher. Aussehen und Blaettern im Browser prueft die Vorschau.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lies = rel => readFileSync(join(root, rel), 'utf8');
const ohneDoc = s => s.replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, '');

const folgeQuelle = ohneDoc(lies('snippets/tp-ratgeber-heftfolge.liquid'));
const magazin = lies('sections/tp-ratgeber-magazin.liquid');
const blaettern = lies('sections/tp-ratgeber-blaettern.liquid');
const heftJs = lies('assets/tp-magazin-heft.js');
const heftCss = lies('assets/tp-magazin-heft.css');

function engine() {
  const eng = new Liquid({ strictFilters: false, strictVariables: false });
  // Shopify-Filter, die LiquidJS nicht kennt
  eng.registerFilter('image_url', v => (v && v.src ? `${v.src}?b` : v ? `${v}?b` : ''));
  eng.registerFilter('asset_img_url', v => `asset:${v}`);
  eng.registerFilter('asset_url', v => `asset:${v}`);
  eng.registerFilter('image_tag', v => `<img src="${v}">`);
  eng.registerFilter('handleize', v => String(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  eng.registerFilter('at_least', (v, m) => Math.max(Number(v), Number(m)));
  // paginate gibt es nur bei Shopify: hier ein durchlaessiger Block
  eng.registerTag('paginate', { parse() {}, render() {} });
  eng.registerTag('endpaginate', { parse() {}, render() {} });
  return eng;
}

const artikel = (blog, slug, title, tags, extra = {}) => ({
  handle: `${blog}/${slug}`, url: `/blogs/${blog}/${slug}`, title, tags, content: '<p>eins zwei drei</p>',
  metafields: { ratgeber: { kurzantwort: { value: extra.kurz || '' } } }, image: extra.image || null,
});
const blogs = {
  'ratgeber-teppichboden': { articles: [
    artikel('ratgeber-teppichboden', 'teppichboden-wirft-wellen', 'Teppichboden wirft Wellen', ['Fehler vermeiden']),
    artikel('ratgeber-teppichboden', 'teppichboden-richtig-ausmessen', 'Teppichboden richtig ausmessen: So geht es', ['Planen & Messen'], { image: { src: 'mess.jpg', alt: 'Mann misst' }, kurz: 'Breiteste Stelle messen.' }),
    artikel('ratgeber-teppichboden', 'teppichboden-flur', 'Teppichboden im Flur', ['Auswahl & Kaufberatung']),
    artikel('ratgeber-teppichboden', 'schlinge-oder-velours', 'Schlinge oder Velours', ['Auswahl & Kaufberatung']),
  ] },
  'ratgeber-vinylboden': { articles: [
    artikel('ratgeber-vinylboden', 'vinylboden-im-bad', 'Vinylboden im Bad', ['Vorbereiten']),
    artikel('ratgeber-vinylboden', 'klebevinyl-verlegen', 'Klebevinyl verlegen', ['Auswahl & Kaufberatung']),
  ] },
  'ratgeber-untergrund': { articles: [] },
  'ratgeber-weitere-boeden': { articles: [
    artikel('ratgeber-weitere-boeden', 'kork-ohne-tag', 'Kork ohne Tag', []),
  ] },
};
// Erwartete Heftfolge: Themen in fester Reihenfolge, darin Blog- und Artikelreihenfolge
const ERWARTET = [
  ['schlinge-oder-velours', 'Welcher Teppichboden?'],
  ['teppichboden-flur', 'Für welchen Raum?'],
  ['vinylboden-im-bad', 'Vinyl, Laminat und Parkett'],
  ['teppichboden-richtig-ausmessen', 'Ausmessen und Planen'],
  ['klebevinyl-verlegen', 'Selbst verlegen oder verlegen lassen'],
  ['teppichboden-wirft-wellen', 'Wenn etwas nicht stimmt'],
  ['kork-ohne-tag', 'Sonstiges'],
];

async function folge(ctx = {}) {
  const out = await engine().parseAndRender(folgeQuelle, { modus: 'folge', blogs, ...ctx });
  return out.trim().split('§').filter(Boolean).map(s => s.split('¦'));
}

test('Heftfolge: jeder Artikel genau einmal, Themen in fester Reihenfolge', async () => {
  const f = await folge();
  assert.deepEqual(f.map(s => [s[0].split('/').pop(), s[2]]), ERWARTET);
  assert.equal(new Set(f.map(s => s[0])).size, 7);
});

test('Heftfolge: Bild = Titelbild, sonst freigegebenes Ersatzbild, sonst keins', async () => {
  const f = await folge({ ersatzbilder: 'teppichboden-flur, kork-ohne-tag' });
  const bild = Object.fromEntries(f.map(s => [s[0].split('/').pop(), s[3] || '']));
  assert.match(bild['teppichboden-richtig-ausmessen'], /^mess\.jpg/);
  assert.match(bild['teppichboden-flur'], /^asset:tp-magazin-teppichboden-flur\.jpg/);
  assert.equal(bild['schlinge-oder-velours'], '', 'ohne Bild bleibt das Feld leer (kein Lueckenfueller)');
});

test('Verzeichnis: Seitenzahlen fortlaufend, echte Links, Themenanker, Aufmacher zuerst der erstgenannte', async () => {
  const out = await engine().parseAndRender(folgeQuelle, {
    modus: 'karten', blogs, aufmacher: 'teppichboden-richtig-ausmessen, schlinge-oder-velours',
  });
  const [toc, chips, auf, zahlen] = out.split('<!--mg-->');
  const hrefs = [...toc.matchAll(/<a class="tp-mg__zeile[^"]*" href="([^"]+)"/g)].map(m => m[1].split('/').pop());
  assert.deepEqual(hrefs, ERWARTET.map(e => e[0]));
  const nrn = [...toc.matchAll(/Seite <\/span>(\d+)<\/span>/g)].map(m => Number(m[1]));
  assert.deepEqual(nrn, [1, 2, 3, 4, 5, 6, 7]);
  assert.equal((toc.match(/<section class="tp-mg__gruppe" id="thema-/g) || []).length, 7);
  assert.equal((chips.match(/<li><a href="#thema-/g) || []).length, 7);
  assert.match(toc, /tp-mg__zeile tp-mg__zeile--ohne" href="\/blogs\/ratgeber-teppichboden\/schlinge-oder-velours"/);
  assert.doesNotMatch(toc, /<span class="tp-mg__bild"><\/span>/, 'kein leerer Bildkasten');
  const karten = [...auf.matchAll(/class="tp-mg__auflink" href="([^"]+)"/g)].map(m => m[1].split('/').pop());
  assert.deepEqual(karten, ['teppichboden-richtig-ausmessen', 'schlinge-oder-velours']);
  assert.deepEqual(zahlen.trim().split('¦'), ['/blogs/ratgeber-teppichboden/schlinge-oder-velours', '7', '7']);
});

test('Heftfolge paginiert die Blogs (ohne paginate fehlt still jeder Artikel ab dem 51.)', () => {
  assert.match(folgeQuelle, /paginate blogs\[hf_handle\]\.articles by 250/);
});

test('Blaetterleiste: Vor/Zurueck serverseitig aus derselben Folge, kein Nachladen', async () => {
  assert.doesNotMatch(blaettern, /fetch\(|<script/, 'die Leiste laedt nichts nach und braucht kein Skript');
  assert.match(blaettern, /render 'tp-ratgeber-heftfolge', modus: 'folge'/);
  const eng = engine();
  const liquid = blaettern.replace(/\{% stylesheet %\}[\s\S]*$/, '')
    .replace(/render 'tp-ratgeber-heftfolge', modus: 'folge', ersatzbilder: section\.settings\.ersatzbilder/, 'echo folge_roh');
  const folge_roh = await eng.parseAndRender(folgeQuelle, { modus: 'folge', blogs });
  const html = async slug => eng.parseAndRender(liquid, {
    folge_roh, section: { settings: {} }, article: { url: `/blogs/ratgeber-teppichboden/${slug}` },
  });
  const mitte = await html('teppichboden-richtig-ausmessen');
  assert.match(mitte, /Seite 4 von 7/);
  assert.match(mitte, /href="\/blogs\/ratgeber-vinylboden\/vinylboden-im-bad" rel="prev"/);
  assert.match(mitte, /href="\/blogs\/ratgeber-vinylboden\/klebevinyl-verlegen" rel="next"/);
  const erster = await eng.parseAndRender(liquid, { folge_roh, section: { settings: {} }, article: { url: '/blogs/ratgeber-teppichboden/schlinge-oder-velours' } });
  assert.doesNotMatch(erster, /rel="prev"/);
  assert.match(erster, /rel="next"/);
  const fremd = await eng.parseAndRender(liquid, { folge_roh, section: { settings: {} }, article: { url: '/blogs/news/x' } });
  assert.doesNotMatch(fremd, /rel="(prev|next)"/);
  assert.match(fremd, /href="\/pages\/ratgeber">Zum Inhalt/);
});

test('Uebersicht: genau eine H1, Breadcrumb, Suche fuehrt ohne Skript zur Shop-Suche', () => {
  assert.equal((magazin.match(/<h1[\s>]/g) || []).length, 1);
  assert.equal((folgeQuelle.match(/<h1[\s>]/g) || []).length, 0);
  assert.match(magazin, /render 'tp-ratgeber-breadcrumb'/);
  assert.match(magazin, /<form class="tp-mg__suchform" role="search" action="\{\{ routes\.search_url \}\}" method="get"/);
  assert.match(magazin, /<input[^>]+type="search" name="q"/);
  assert.match(magazin, /<label class="tp-mg__suchlabel" for=/);
  assert.doesNotMatch(magazin, /<script>/, 'kein Inline-Skript: die Logik liegt im Asset');
});

// --- Suche: reine Funktionen aus dem Asset ---
function suche() {
  const window = {};
  vm.runInNewContext(heftJs, { window });
  return window.tpMagazinSuche;
}

test('Suche: Fuellwoerter fallen weg, Synonyme und Wortstaemme treffen', () => {
  const s = suche();
  assert.deepEqual(s.suchwoerter('Wie bekomme ich einen Rotweinfleck raus?').some(g => g.includes('fleck')), true);
  assert.equal(s.trifft('Teppichboden pflegen und Flecken entfernen Pflege', s.suchwoerter('Rotwein')), true);
  assert.equal(s.trifft('Teppichboden richtig ausmessen Planen & Messen', s.suchwoerter('wie messe ich aus')), true);
  assert.equal(s.trifft('Vinylboden im Bad', s.suchwoerter('Feuchtraum')), true);
  assert.equal(s.trifft('Laminat verlegen', s.suchwoerter('Rotwein')), false);
  assert.equal(s.trifft('Laminat verlegen', s.suchwoerter('und')), false, 'nur Fuellwoerter = keine Suche');
  assert.equal(s.trifft('Größe wählen', s.suchwoerter('grosse')), true, 'Umlaute und ß werden angeglichen');
});

test('Suche: Titeltreffer zaehlen mehr, Shop-Suche bekommt den Begriff kodiert', () => {
  const s = suche();
  const w = s.suchwoerter('Wellen');
  assert.ok(s.punkte('Teppichboden wirft Wellen', w) > s.punkte('Teppichboden verlegen', w));
  assert.equal(s.shopsuche('/search', ' Rotwein & Kaffee '), '/search?type=article%2Cpage%2Cproduct&q=Rotwein%20%26%20Kaffee');
});

test('Heft: Tastatur, Fokus, Adresse, Schliessen (Quelltext)', () => {
  assert.match(heftJs, /closest\('input, textarea, select, \[contenteditable\], \.tp-heft__tabelle'\)/, 'Pfeiltasten blaettern nicht in Feldern und Tabellen');
  assert.match(heftJs, /e\.altKey \|\| e\.metaKey \|\| e\.ctrlKey/);
  assert.match(heftJs, /aria-live="polite"/);
  assert.match(heftJs, /\.tp-heft__titel'\)\?\.focus\(/, 'nach dem Blaettern liegt der Fokus auf der neuen Seite');
  assert.match(heftJs, /'#heft\/' \+ slug\(/, 'Adresse mit dem Handle, nicht mit der Seitenzahl');
  assert.doesNotMatch(heftJs, /#seite-/);
  assert.match(heftJs, /addEventListener\('close'/, 'overflow wird auch beim nativen Schliessen zurueckgesetzt');
  assert.match(heftJs, /tpMagazinHeftEnde/, 'Schutz gegen doppelte Initialisierung');
  assert.doesNotMatch(heftJs, /fetch\([^)]*location\.search/, 'Anzeigen-Parameter gehen nicht in den Abruf');
});

test('Heft: Aufzaehlungen behalten ihre Punkte, Bewegung ist abschaltbar, kein Kippen', () => {
  assert.match(heftCss, /\.tp-heft__rumpf ul \{ list-style: disc outside; \}/);
  assert.match(heftCss, /\.tp-heft__rumpf ol \{ list-style: decimal outside; \}/);
  assert.doesNotMatch(heftCss, /\.tp-heft ul \{[^}]*list-style: none/, 'kein pauschales Zuruecksetzen aller Listen im Heft');
  assert.match(heftCss, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(heftCss, /rotateY/);
});

test('Ersatzbilder: jede genannte Datei liegt in assets/, beide Vorlagen nennen dieselbe Liste', () => {
  const json = rel => { const roh = lies(rel); return JSON.parse(roh.slice(roh.indexOf('{', roh.indexOf('*/')))); };
  const start = json('templates/page.ratgeber-start.json').sections.magazin.settings.ersatzbilder;
  const artikelSeite = json('templates/article.ratgeber.json').sections.blaettern.settings.ersatzbilder;
  assert.equal(artikelSeite, start, 'Uebersicht und Blaetterleiste muessen dieselben Bilder zeigen');
  for (const slug of start.split(',')) {
    assert.doesNotThrow(() => readFileSync(join(root, 'assets', `tp-magazin-${slug}.jpg`)), `assets/tp-magazin-${slug}.jpg fehlt`);
  }
  // Ohne Herkunftsnachweis aus dem Heft genommen (Benutzer 2026-12-22)
  assert.doesNotMatch(start, /teppichboden-trittschall|laminat-kaufen/);
});
