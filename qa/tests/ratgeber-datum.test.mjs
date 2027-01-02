// "Aktualisiert" und dateModified der Ratgeber-Artikel (Issue 3530): beide
// kommen aus dem Metafeld ratgeber.ueberarbeitet_am, nie aus updated_at. Das
// sprang bei jedem Speichern, auch wenn nur ein Link dazukam.
//
// Gerendert werden der echte Artikelkopf (sections/tp-ratgeber-beitrag) und das
// echte JSON-LD-Snippet. Grenze: LiquidJS ist nicht Shopifys Liquid.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lies = rel => readFileSync(join(root, rel), 'utf8');
const ohneDoc = s => s.replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/, '');
const snippet = name => (existsSync(join(root, `snippets/${name}.liquid`)) ? ohneDoc(lies(`snippets/${name}.liquid`)) : '');

const ZONE = 'Europe/Berlin';
const eng = new Liquid({
  strictFilters: false,
  strictVariables: false,
  timezoneOffset: ZONE,
  templates: {
    'tp-ratgeber-datum': snippet('tp-ratgeber-datum'),
    'tp-ratgeber-ersatzbild': '',
    'tp-ratgeber-breadcrumb': '',
  },
});
// Shopify-Filter, den LiquidJS nicht kennt
eng.registerFilter('time_tag', function (wert, format) {
  return `<time datetime="${wert}">${this.liquid.filters.date.call(this, wert, format)}</time>`;
});

const section = lies('sections/tp-ratgeber-beitrag.liquid');
// Die erste {% liquid %}-Zuweisung und der <header> - der Rest der Section braucht Shopify-Objekte.
const zuweisungen = section.slice(section.indexOf('{%- liquid'), section.indexOf('-%}', section.indexOf('{%- liquid')) + 3);
const kopf = zuweisungen + section.slice(section.indexOf('<header class="tp-rg-kopf">'), section.indexOf('</header>') + 9);
const jsonLd = snippet('tp-ratgeber-structured-data');

const tag = verschiebung => new Date(Date.now() + verschiebung * 864e5).toLocaleDateString('sv-SE', { timeZone: ZONE });
const deutsch = iso => iso.split('-').reverse().join('.');

async function zeige({ veroeffentlicht = `${tag(-30)}T10:00:00Z`, geaendert = `${tag(-1)}T10:00:00Z`, feld } = {}) {
  const article = {
    title: 'Testartikel', published_at: veroeffentlicht, updated_at: geaendert, excerpt_or_content: '<p>Text</p>',
    metafields: { ratgeber: feld === undefined ? {} : { ueberarbeitet_am: { value: feld } } },
  };
  const blog = { title: 'Ratgeber', handle: 'ratgeber-teppichboden' };
  const daten = { article, artikel: article, blog, shop: { name: 'Teppich Paradies' }, request: { origin: 'https://x.test' }, canonical_url: 'https://x.test/a', settings: {}, section: { settings: {} } };
  const html = await eng.parseAndRender(kopf, daten);
  const ld = JSON.parse((await eng.parseAndRender(jsonLd, daten)).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  return {
    veroeffentlicht: html.match(/Veröffentlicht <time[^>]*>([^<]*)/)?.[1],
    aktualisiert: html.match(/Aktualisiert <time[^>]*>([^<]*)/)?.[1] ?? null,
    zeitangabe: html.match(/Aktualisiert <time datetime="([^"]*)"/)?.[1] ?? null,
    ld,
    roh: html + JSON.stringify(ld),
  };
}

const ohneFeld = async (opt, warum) => {
  const r = await zeige(opt);
  assert.equal(r.aktualisiert, null, `${warum}: "Aktualisiert" darf nicht erscheinen`);
  assert.equal(r.ld.dateModified, r.ld.datePublished, `${warum}: dateModified muss die Veroeffentlichung sein`);
  assert.equal(r.veroeffentlicht, deutsch(r.ld.datePublished.slice(0, 10)), warum);
};

test('sichtbares Datum = dateModified', async () => {
  for (const versatz of [-29, -5, 0]) {
    const r = await zeige({ feld: tag(versatz) });
    assert.equal(r.ld.dateModified.slice(0, 10), tag(versatz));
    assert.equal(r.aktualisiert, deutsch(tag(versatz)));
    assert.equal(r.zeitangabe, tag(versatz));
  }
});

test('dateModified traegt wie datePublished Uhrzeit und Offset der Shop-Zeitzone', async () => {
  const muster = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+0[12]:00$/;
  const gefuellt = await zeige({ feld: tag(-5) });
  assert.match(gefuellt.ld.dateModified, muster);
  assert.match(gefuellt.ld.datePublished, muster);
  // Winter- und Sommerzeit in Berlin
  assert.match((await zeige({ veroeffentlicht: '2026-09-21T12:00:00Z', feld: '2026-12-10' })).ld.dateModified, /^2026-12-10T.*\+01:00$/);
  assert.match((await zeige({ veroeffentlicht: '2026-09-21T12:00:00Z', feld: '2026-10-02' })).ld.dateModified, /^2026-10-02T.*\+02:00$/);
  assert.match((await zeige()).ld.dateModified, muster);
});

test('leeres oder nicht angelegtes Feld: Veroeffentlichungsdatum', async () => {
  await ohneFeld({}, 'Feld nicht angelegt');
  await ohneFeld({ feld: null }, 'Feld null');
  await ohneFeld({ feld: '' }, 'Feld leer');
});

test('geaendertes updated_at aendert die Ausgabe nicht', async () => {
  for (const feld of [undefined, tag(-5)]) {
    const a = await zeige({ feld, geaendert: `${tag(-20)}T10:00:00Z` });
    const b = await zeige({ feld, geaendert: `${tag(0)}T10:00:00Z` });
    assert.equal(a.roh, b.roh);
  }
});

test('nie vor der Veroeffentlichung, nie in der Zukunft', async () => {
  await ohneFeld({ feld: tag(-31) }, 'Tag vor der Veroeffentlichung');
  await ohneFeld({ feld: tag(-30) }, 'Tag der Veroeffentlichung');
  await ohneFeld({ feld: tag(1) }, 'morgen');
  await ohneFeld({ feld: tag(400) }, 'naechstes Jahr');
});

test('Tagesgrenze zaehlt in der Shop-Zeitzone, nicht in UTC', async () => {
  // 23:30 UTC am 1. Dezember ist in Berlin schon der 2. Dezember
  await ohneFeld({ veroeffentlicht: '2026-12-01T23:30:00Z', feld: '2026-12-02' }, 'gleicher Berliner Tag');
});

test('kein Ratgeber-Baustein liest updated_at', () => {
  for (const datei of ['sections/tp-ratgeber-beitrag.liquid', 'snippets/tp-ratgeber-structured-data.liquid', 'snippets/tp-ratgeber-datum.liquid']) {
    const code = ohneDoc(lies(datei)).replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, '').replace(/^\s*#.*$/gm, '');
    assert.doesNotMatch(code, /updated_at/, datei);
  }
});
