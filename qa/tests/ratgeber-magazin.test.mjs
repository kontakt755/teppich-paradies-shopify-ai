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
const blaetternCss = lies('assets/tp-magazin-blaettern.css');
const metaTags = lies('snippets/meta-tags.liquid');
const pixel = lies('domains/marketing/tp-funnel-pixel.js');

function engine() {
  const eng = new Liquid({ strictFilters: false, strictVariables: false });
  // Shopify-Filter, die LiquidJS nicht kennt
  eng.registerFilter('image_url', v => (v && v.src ? `${v.src}?b` : v ? `${v}?b` : ''));
  eng.registerFilter('asset_img_url', v => `asset:${v}`);
  eng.registerFilter('asset_url', v => `asset:${v}`);
  eng.registerFilter('image_tag', v => `<img src="${v}">`);
  eng.registerFilter('stylesheet_tag', v => `<link rel="stylesheet" href="${v}">`);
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

test('Heftfolge: Teppich auf dem Balkon steht unter „Für welchen Raum?“, nicht bei Vinyl', async () => {
  const f = await folge({ blogs: { ...blogs, 'ratgeber-weitere-boeden': { articles: [
    artikel('ratgeber-weitere-boeden', 'teppich-auf-dem-balkon', 'Teppich auf dem Balkon', ['Auswahl & Kaufberatung']),
  ] } } });
  assert.equal(f.find(s => s[0].endsWith('/teppich-auf-dem-balkon'))[2], 'Für welchen Raum?');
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
  assert.deepEqual([...auf.matchAll(/· Seite (\d+)</g)].map(m => Number(m[1])), [4, 1], 'Aufmacher nennen die Seitenzahl aus dem Verzeichnis');
  assert.deepEqual(zahlen.trim().split('¦'), ['/blogs/ratgeber-teppichboden/schlinge-oder-velours', '7', '7']);
});

test('Heftfolge paginiert die Blogs (ohne paginate fehlt still jeder Artikel ab dem 51.)', () => {
  assert.match(folgeQuelle, /paginate blogs\[hf_handle\]\.articles by 250/);
});

// Gegenpruefung SEO 22.12. (P2-3): vorher lief die Paginierung je Thema (10 x 4 Blogs),
// auf jeder Artikelseite. Jetzt ein Durchlauf je Blog, sortiert wird danach.
test('Heftfolge: ein Durchlauf je Blog statt je Thema', async () => {
  assert.equal((folgeQuelle.match(/\{%-?\s*paginate\s/g) || []).length, 1, 'genau eine paginate-Stelle');
  assert.doesNotMatch(folgeQuelle, /for hf_gruppe in hf_gruppen/, 'keine Schleife ueber die Themen um die Blogs');
  for (const modus of ['folge', 'karten']) {
    let zugriffe = 0;
    const gezaehlt = Object.fromEntries(Object.entries(blogs).map(([h, b]) => [h, { get articles() { zugriffe += 1; return b.articles; } }]));
    await engine().parseAndRender(folgeQuelle, { modus, blogs: gezaehlt });
    assert.equal(zugriffe, 4, `${modus}: jeder der vier Blogs wird genau einmal gelesen`);
  }
});

test('Heftfolge: Reihenfolge bleibt Thema, dann Blog, dann Artikel - auch ab dem 10. Artikel', async () => {
  const viele = Array.from({ length: 12 }, (_, i) => artikel('ratgeber-teppichboden', `pflege-${i + 1}`, `Pflege ${i + 1}`, ['Pflege']));
  const gross = {
    'ratgeber-teppichboden': { articles: [artikel('ratgeber-teppichboden', 'spaet', 'Spaet', ['Fehler vermeiden']), ...viele] },
    'ratgeber-vinylboden': { articles: [
      artikel('ratgeber-vinylboden', 'vinyl-pflege', 'Vinyl pflegen', ['Pflege']),
      artikel('ratgeber-vinylboden', 'vinyl-wahl', 'Vinyl waehlen', ['Auswahl & Kaufberatung']),
    ] },
    'ratgeber-untergrund': { articles: [artikel('ratgeber-untergrund', 'grund-pflege', 'Untergrund pflegen', ['Pflege'])] },
    'ratgeber-weitere-boeden': { articles: [artikel('ratgeber-weitere-boeden', 'sauberlauf-richtig-auslegen-und-pflegen', 'Sauberlauf', [])] },
  };
  const erwartet = ['vinyl-wahl', ...viele.map(a => a.handle.split('/').pop()), 'vinyl-pflege', 'grund-pflege', 'sauberlauf-richtig-auslegen-und-pflegen', 'spaet'];
  const f = await folge({ blogs: gross });
  assert.deepEqual(f.map(s => s[0].split('/').pop()), erwartet);
  const out = await engine().parseAndRender(folgeQuelle, { modus: 'karten', blogs: gross, aufmacher: 'spaet, pflege-11' });
  const [toc, , auf] = out.split('<!--mg-->');
  assert.deepEqual([...toc.matchAll(/<a class="tp-mg__zeile[^"]*" href="([^"]+)"/g)].map(m => m[1].split('/').pop()), erwartet);
  assert.deepEqual([...toc.matchAll(/Seite <\/span>(\d+)<\/span>/g)].map(m => Number(m[1])), erwartet.map((_, i) => i + 1));
  assert.match(toc, /<h3 class="tp-mg__rubriktitel">Reinigen und Pflegen<\/h3>\s*<p class="tp-mg__rubrikzahl">15 Beiträge<\/p>/);
  // Aufmacher: der erstgenannte zuerst, Seitenzahl wie im Verzeichnis
  assert.deepEqual([...auf.matchAll(/href="[^"]+\/([^"/]+)" data-heft-seite>[\s\S]*?· Seite (\d+)</g)].map(m => [m[1], Number(m[2])]), [['spaet', 17], ['pflege-11', 12]]);
  assert.doesNotMatch(out, /hf-nr|<!--hf/, 'keine Platzhalter und Trenner in der Ausgabe');
});

test('Blaetterleiste: Vor/Zurueck serverseitig aus derselben Folge, kein Nachladen', async () => {
  assert.doesNotMatch(blaettern, /fetch\(|<script[^>]+src/, 'die Leiste laedt nichts nach');
  assert.match(blaettern, /render 'tp-ratgeber-heftfolge', modus: 'folge'/);
  const eng = engine();
  const liquid = blaettern.replace(/\{% schema %\}[\s\S]*$/, '')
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
  assert.doesNotMatch(heftJs, /'#heft\/' \+ slug\(/, 'keine Anker-Adresse je Heftseite mehr');
  assert.match(heftJs, /\^#heft\(\?:\\\/\(\[a-z0-9-\]\+\)\)\?\$/, 'alte Links #heft/<handle> werden weiter verstanden');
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
  // Trittschall und Laminat kaufen waren ohne Herkunftsnachweis entfernt; seit der Sichtfreigabe des
  // Inhabers (2026-12-22) haben sie und vier weitere Artikel belegte Herstellerbilder.
  for (const slug of ['teppichboden-trittschall', 'vinyl-oder-teppich', 'vinylboden-im-bad', 'laminat-kaufen', 'schlinge-oder-velours', 'teppichboden-homeoffice-buerostuhl']) {
    assert.ok(start.split(',').includes(slug), `${slug} fehlt in der Bilderliste`);
  }
});

// --- Gegenpruefung SEO 22.12. ---
// P2-2: Jede Heftseite traegt die echte Artikeladresse (pushState). Die Verlaufslogik ist eine
// reine Funktion ueber history/location und laeuft hier gegen eine Attrappe des Browser-Verlaufs.
function verlaufAttrappe(start) {
  const eintraege = [{ url: start, state: null }];
  let i = 0;
  const pfad = () => eintraege[i].url.split('#')[0].split('?')[0];
  return {
    eintraege,
    url: () => eintraege[i].url,
    ort: { get pathname() { return pfad(); } },
    h: {
      get state() { return eintraege[i].state; },
      pushState(state, _t, url) { eintraege.splice(i + 1); eintraege.push({ url, state }); i += 1; },
      go(d) { i = Math.max(0, Math.min(eintraege.length - 1, i + d)); },
    },
  };
}

test('Heft-Adresse: echte Artikeladresse je Seite, Zurueck blaettert, Schliessen fuehrt vor das Heft', () => {
  const pfade = ['/blogs/a/eins', '/blogs/a/zwei', '/blogs/b/drei'];
  const b = verlaufAttrappe('/pages/ratgeber?x=1');
  const lauf = suche().verlauf(b.h, b.ort, pfade, '/pages/ratgeber?x=1');
  assert.equal(lauf.seite(), -1, 'ohne Hefteintrag ist das Heft zu');
  assert.equal(lauf.raus(), false);
  lauf.setze(2);
  assert.equal(b.url(), '/blogs/a/zwei', 'keine Anker-Adresse der Uebersicht');
  assert.equal(lauf.seite(), 2);
  lauf.setze(3);
  lauf.setze(0);
  assert.equal(b.url(), '/pages/ratgeber?x=1#heft', 'der Inhalt bleibt ein Anker der Uebersicht');
  assert.equal(lauf.seite(), 0);
  b.h.go(-1); // Zurueck-Taste
  assert.equal(lauf.seite(), 3);
  b.h.go(-1);
  assert.equal(lauf.seite(), 2);
  lauf.setze(1); // nach Zurueck weiterblaettern: die Tiefe zaehlt ab dem Eintrag davor
  assert.equal(b.eintraege.length, 3);
  assert.equal(lauf.raus(), true);
  assert.equal(b.url(), '/pages/ratgeber?x=1', 'Schliessen landet vor dem Heft, egal wie weit geblaettert wurde');
  assert.equal(lauf.seite(), -1);
  b.h.go(2); // Vorwaerts-Taste nach dem Schliessen
  assert.equal(lauf.seite(), 1);
});

test('Heft-Adresse im Skript: pushState und popstate, Artikelseite laedt bei fremdem Verlaufseintrag neu', () => {
  assert.match(heftJs, /addEventListener\('popstate', abgleich/);
  assert.match(heftJs, /addEventListener\('pageshow'/, 'auch nach Rueckkehr aus dem Seitencache stimmt das Heft mit der Adresse');
  assert.match(heftJs, /lauf\.setze\(n\)/);
  assert.doesNotMatch(heftJs, /history\.replaceState\(history\.state, '', n \?/);
  // Nach dem Neuladen gehoeren die pushState-Eintraege zur Artikelseite: Zurueck aendert dort nur die Adresse.
  assert.match(blaettern, /addEventListener\('popstate'[\s\S]{0,120}location\.pathname !== pfad[\s\S]{0,40}location\.reload\(\)/);
});

test('Heft-Messung (P2-1): Ereignis je Heftseite, Einwilligung wie tp-lead-events, CTA-Attribute, Link zur Artikelseite', () => {
  assert.match(heftJs, /melden\('tp_ratgeber_heft_seite', \{ ziel: pfade\[n - 1\], seite: n \}\)/);
  assert.match(heftJs, /Shopify\?\.analytics\?\.publish/);
  assert.match(heftJs, /analyticsProcessingAllowed\(\)/, 'dataLayer nur mit Analyse-Einwilligung');
  assert.match(heftJs, /consent-tracking-api/);
  const abMelden = heftJs.slice(heftJs.indexOf('const melden'));
  const vorDataLayer = abMelden.slice(0, abMelden.indexOf('window.dataLayer'));
  assert.match(vorDataLayer, /analyticsProcessingAllowed/, 'die Pruefung steht vor dem Eintrag in den dataLayer');
  assert.match(pixel, /'tp_ratgeber_heft_seite'/, 'das Custom Pixel abonniert das Ereignis');
  assert.match(heftJs, /dataset\.tpRgCta = c\.closest\('\[data-tp-rg-cta\]'\)/, 'Passend dazu traegt den CTA-Typ der Artikelseite');
  assert.match(heftJs, /dataset\.tpRgOrt = 'heft'/);
  assert.match(heftJs, /'Ganzen Beitrag öffnen'/);
  assert.match(heftJs, /a\[href\]:not\(\[data-heft-ganz\]\)/, 'der Link zur Artikelseite wird nicht vom Heft abgefangen');
  assert.match(heftCss, /\.tp-heft__ganz a \{/);
});

test('CSS (P2-4): keine stylesheet-Bloecke in den Heft-Sections, Regeln liegen in den Asset-Dateien', () => {
  assert.doesNotMatch(magazin, /\{%-?\s*stylesheet\s*-?%\}/);
  assert.doesNotMatch(blaettern, /\{%-?\s*stylesheet\s*-?%\}/);
  assert.ok(magazin.indexOf("'tp-magazin-heft.css' | asset_url | stylesheet_tag") < magazin.indexOf('<div class="tp-mg"'), 'CSS vor dem Inhalt: kein ungestalteter Moment');
  assert.ok(blaettern.indexOf("'tp-magazin-blaettern.css' | asset_url | stylesheet_tag") < blaettern.indexOf('<nav class="tp-mgb"'));
  for (const regel of ['.tp-mg__kopf {', '.tp-mg__zeile {', '.tp-mg__auflink {', '.tp-mg__frage {']) assert.ok(heftCss.includes(regel), `${regel} fehlt in tp-magazin-heft.css`);
  for (const regel of ['.tp-mgb {', '.tp-mgb__karte {', '.tp-mgb__inhalt {']) assert.ok(blaetternCss.includes(regel), `${regel} fehlt in tp-magazin-blaettern.css`);
  assert.doesNotMatch(heftCss + blaetternCss, /font-size:\s*[0-9.]+(px|rem|em)/, 'Schriftgroessen nur aus der Skala');
});

test('Canonical (P3-1): ?page= auf Ratgeber-Uebersicht und Artikeln zeigt auf die Seite ohne Parameter', async () => {
  const block = metaTags.match(/ {2}if tp_ratgeber_ohne_seite[\s\S]*?\n {2}endif\n/);
  const bedingung = metaTags.match(/ {2}assign tp_ratgeber_ohne_seite = false[\s\S]*?(?= {2}if tp_ratgeber_ohne_seite)/);
  assert.ok(block && bedingung, 'Canonical-Regel fuer den Ratgeber fehlt');
  const canonical = ctx => new Liquid().parseAndRender(`{%- liquid\n  assign tp_canonical_url = canonical_url\n${bedingung[0]}${block[0]}  echo tp_canonical_url\n-%}`, ctx);
  const basis = 'https://www.teppich-paradies.net';
  assert.equal(await canonical({ canonical_url: `${basis}/pages/ratgeber?page=2`, request: { page_type: 'page' }, template: { suffix: 'ratgeber-start' } }), `${basis}/pages/ratgeber`);
  assert.equal(await canonical({ canonical_url: `${basis}/blogs/ratgeber-teppichboden/x?page=2`, request: { page_type: 'article' }, template: { suffix: 'ratgeber' } }), `${basis}/blogs/ratgeber-teppichboden/x`);
  assert.equal(await canonical({ canonical_url: `${basis}/pages/andere?page=2`, request: { page_type: 'page' }, template: { suffix: 'reste' } }), `${basis}/pages/andere?page=2`, 'andere Seiten bleiben unberuehrt');
  assert.equal(await canonical({ canonical_url: `${basis}/collections/teppichboden?page=2`, request: { page_type: 'collection' }, template: { suffix: '' } }), `${basis}/collections/teppichboden?page=2`, 'Kategorien blaettern weiter mit eigenem Canonical');
});
