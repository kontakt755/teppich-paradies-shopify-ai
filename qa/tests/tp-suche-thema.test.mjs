// Feste Suchthemen (Rundgang 2026-11-05): Kundenwoerter, die Shopifys Suche nicht dem
// Sortiment zuordnet. Synonyme gibt es in Search & Discovery nicht mehr, die Regeln
// stehen in snippets/tp-suche-thema.liquid. Dazu die Handysuche: "Meinten Sie" im
// Suchfenster, Filtergruppen im Filterfenster der Suche zugeklappt.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (code) => code.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

const engine = new Liquid({
  templates: {
    'tp-suche-thema': ohneDoc(lies('snippets/tp-suche-thema.liquid')),
    // Farbwort "grau": nur die graue Karte meldet eine Variante.
    'tp-suchfarbe-variante': "{% if product.grau %}0|0{% endif %}",
  },
});

const produkt = (handle, extra = {}) => ({ handle, available: true, ...extra });
const kategorie = (handles) => ({ all_products_count: handles.length, products: handles.map((h) => (typeof h === 'string' ? produkt(h) : h)) });
const globals = {
  collections: {
    teppichboden: kategorie(['boden-a', 'boden-b']),
    'laeufer-nach-mass': kategorie(['kokos', produkt('sisal-grau', { grau: true }), produkt('weg', { available: false })]),
    'teppich-nach-mass': kategorie(['nach-mass']),
    restposten: kategorie(['rest-a']),
    'reste-sonderposten': kategorie(['rest-a']),
    'zubehoer-verlegeunterlagen': kategorie(['egal']),
    'teppichboden-velours': kategorie(['vel-a']),
    'teppichboden-schlinge': kategorie(['schl-a']),
    'teppichboden-hochflor': kategorie(['hoch-a']),
    'hochflor-teppiche': kategorie(['wohn-a']),
    'vinylboden-klickvinyl': kategorie(['klick-a']),
    'vinylboden-klebevinyl': kategorie(['klebe-a']),
    'vinylboden-holzoptik': kategorie(['holz-a']),
    bodenleisten: kategorie(['leiste-a']),
    teppichleisten: kategorie(['tleiste-a']),
    'teppichboden-buero-gewerbe': kategorie(['gew-a']),
    'sisal-kokos-teppiche-nach-mass': kategorie(['sisal-mass-a']),
    'teppichboden-sisal': kategorie(['sisal-boden-a']),
    kunstrasen: kategorie(['rasen-a']),
    sisallaeufer: kategorie(['sisal-lauf-a']),
    kokoslaeufer: kategorie(['kokos-lauf-a']),
  },
  all_products: {
    'antirutsch-unterlage-fuer-teppiche-rollenware': produkt('antirutsch-unterlage-fuer-teppiche-rollenware'),
    'teppichbremse-fuer-teppiche-rollenware': produkt('teppichbremse-fuer-teppiche-rollenware', { available: false }),
    'teppichunterlage-elastisch-rollenware': produkt('teppichunterlage-elastisch-rollenware'),
    'cocora-kokosteppich-nach-mass': produkt('cocora-kokosteppich-nach-mass'),
    'cocora-kokoslaeufer-panama-nach-mass': produkt('cocora-kokoslaeufer-panama-nach-mass'),
  },
};

const thema = async (begriff, g = globals) =>
  (await engine.parseAndRender("{% render 'tp-suche-thema', begriff: b %}", { b: begriff }, { globals: g })).trim();

test('Kundenwoerter fuehren zu Kategorie und Produkten, Schreibweise egal', async () => {
  for (const b of ['auslegware', 'Auslegeware', 'AUSLEGWARE']) assert.equal(await thema(b), 'teppichboden,|boden-a,boden-b,', b);
  for (const b of ['teppichreste', 'Teppichrest', 'teppich reste', 'restrolle', 'restposten', 'Reststück']) {
    assert.equal(await thema(b), 'restposten,reste-sonderposten,|rest-a,', b);
  }
  for (const b of ['teppichläufer', 'Teppichlaeufer', 'flurläufer', 'FLURLÄUFER', 'teppichläufer nach maß']) {
    assert.ok((await thema(b)).startsWith('laeufer-nach-mass,teppich-nach-mass,|'), b);
  }
});

test('velours, schlinge, hochflor: jeweilige Teppichboden-Kategorie zuerst', async () => {
  assert.equal(await thema('Velours Teppichboden'), 'teppichboden-velours,|vel-a,');
  assert.equal(await thema('schlingenteppich'), 'teppichboden-schlinge,|schl-a,');
  assert.equal(await thema('Hochflor grau'), 'teppichboden-hochflor,hochflor-teppiche,|hoch-a,');
  assert.equal(await thema('Hochflorteppich grau'), 'hochflor-teppiche,teppichboden-hochflor,|wohn-a,');
  for (const b of ['Hochflor Flurläufer', 'Velours Flurläufer']) assert.ok((await thema(b)).startsWith('laeufer-nach-mass,'), b);
});

test('vinyl mit Holzdekor: nur die Kategorien, keine Produkte vor die Treffer', async () => {
  const ziel = 'vinylboden-klickvinyl,vinylboden-klebevinyl,vinylboden-holzoptik,|';
  for (const b of ['vinyl eiche', 'Vinyl Eiche', 'Vinylboden Eiche grau', 'vinyl wildeiche', 'vinyl buche', 'Vinyl Nussbaum', 'vinylboden holzoptik', 'vinyl landhausdiele', 'vinyl weiche eiche']) {
    assert.equal(await thema(b), ziel, b);
  }
  const ohne = { ...globals, collections: { ...globals.collections, 'vinylboden-klebevinyl': { all_products_count: 0, products: [] } } };
  assert.equal(await thema('vinyl eiche', ohne), 'vinylboden-klickvinyl,vinylboden-holzoptik,|');
  assert.equal(await thema('auslegware'), 'teppichboden,|boden-a,boden-b,', 'andere Regeln liefern weiter Produkte');
});

test('reste und sonderposten fuehren zu den Restposten (Kundenreise 23.12., B4)', async () => {
  for (const b of ['reste', 'Reste', 'teppich reste', 'Sonderposten', 'sonderposten teppichboden']) {
    assert.equal(await thema(b), 'restposten,reste-sonderposten,|rest-a,', b);
  }
  for (const b of ['Klebereste entfernen', 'kleberreste', 'Farbreste']) assert.equal(await thema(b), '', b);
});

test('Buero, Objekt, Gewerbe fuehren zu Teppichboden Buero & Gewerbe, andere Boeden nicht (B5)', async () => {
  for (const b of ['büro teppichboden', 'Bueroteppich', 'objektteppich', 'Objekt Teppich', 'gewerbe', 'Teppichboden Gewerbe']) {
    assert.equal(await thema(b), 'teppichboden-buero-gewerbe,|gew-a,', b);
  }
  for (const b of ['vinyl büro', 'PVC Objektware', 'Teppichfliesen Büro', 'laminat gewerbe', 'designboden objekt', 'Treppe Büro', 'Kleber Gewerbe', 'Zubehör Büro', 'Sauberlaufmatte Gewerbe']) {
    assert.equal(await thema(b), '', b);
  }
});

test('sisal, kunstrasen, treppenlaeufer fuehren zur passenden Kategorie (Paket C, 23.12.)', async () => {
  for (const b of ['sisal', 'Sisalteppich', 'sisalteppich nach maß', 'Sisal Sand']) {
    assert.equal(await thema(b), 'sisal-kokos-teppiche-nach-mass,teppichboden-sisal,|sisal-mass-a,', b);
  }
  for (const b of ['sisal teppichboden', 'Sisalteppichboden', 'Teppichboden Sisal', 'sisal auslegware', 'Auslegeware Sisal']) {
    assert.equal(await thema(b), 'teppichboden-sisal,sisal-kokos-teppiche-nach-mass,|sisal-boden-a,', b);
  }
  for (const b of ['kunstrasen', 'Kunstrasen grün', 'Kunstrasenteppich', 'rasenteppich']) {
    assert.equal(await thema(b), 'kunstrasen,|rasen-a,', b);
  }
  for (const b of ['treppenläufer', 'Treppenlaeufer', 'Treppenteppich', 'treppen läufer']) {
    assert.ok((await thema(b)).startsWith('laeufer-nach-mass,teppich-nach-mass,|'), b);
  }
  // Zubehoer und Dienstleistung bleiben bei Shopifys Suche.
  for (const b of ['kunstrasen kleber', 'Kunstrasen Klebeband', 'Kunstrasen Quarzsand', 'treppenläufer stange', 'Ösen Treppenläufer', 'Läuferstange Treppe', 'Treppenkante', 'treppe verlegen']) {
    assert.equal(await thema(b), '', b);
  }
});

test('kokosteppich zeigt Kokosware, nicht den Sisalteppich am Anfang der Kategorie (Pruefung 24.12.)', async () => {
  for (const b of ['Kokosteppich', 'kokos teppich']) {
    assert.equal(await thema(b), 'sisal-kokos-teppiche-nach-mass,|cocora-kokosteppich-nach-mass,cocora-kokoslaeufer-panama-nach-mass,', b);
  }
});

test('kokos teppichboden bleibt bei Shopifys Suche, nicht bei Sisal (Nachpruefung 24.12.)', async () => {
  for (const b of ['kokos teppichboden', 'Kokosteppichboden', 'Teppichboden Kokos']) assert.equal(await thema(b), '', b);
});

test('Fliesen, Matten, Sauberlauf: Sisal, Kokos und Laeufer verdraengen sie nicht (Nachpruefung 24.12.)', async () => {
  for (const b of ['sisal fliesen', 'Sisal Teppichfliesen', 'Kokosteppich Fliesen']) assert.equal(await thema(b), '', b);
  for (const b of ['sisal stufenmatte', 'Treppenläufer Stufenmatten']) assert.equal(await thema(b), '', b);
  for (const b of ['kokos sauberläufer', 'Kokos Sauberlauf']) assert.equal(await thema(b), '', b);
  for (const b of ['Kunstrasenmatte', 'Kunstrasen Fliesen']) assert.equal(await thema(b), 'kunstrasen,|rasen-a,', b);
});

test('Laeufer mit genannter Faser: zuerst nur diese Sorte (Pruefung 24.12.)', async () => {
  for (const b of ['sisalläufer', 'Sisal Läufer', 'Sisallaeufer', 'Treppenläufer Sisal']) {
    assert.equal(await thema(b), 'sisallaeufer,laeufer-nach-mass,|sisal-lauf-a,', b);
  }
  for (const b of ['kokosläufer', 'Kokos Läufer', 'Kokoslaeufer', 'Treppenläufer Kokos']) {
    assert.equal(await thema(b), 'kokoslaeufer,laeufer-nach-mass,|kokos-lauf-a,', b);
  }
  assert.ok((await thema('Läufer Sisal Kokos')).startsWith('laeufer-nach-mass,'), 'beide Fasern: alle Laeufer');
});

test('stufenmatte bleibt bei Shopifys Suche, Laeufer verdraengen die Matte nicht (Pruefung 24.12.)', async () => {
  for (const b of ['stufenmatte', 'Stufenmatten', 'gradina stufenmatte', 'Stufenmatte Treppe']) assert.equal(await thema(b), '', b);
});

test('Fussleisten fuehren zu Bodenleisten, Teppichleisten nur mit Teppich im Begriff', async () => {
  for (const b of ['fussleisten weiss', 'Fußleiste', 'Sockelleiste weiß']) assert.equal(await thema(b), 'bodenleisten,|leiste-a,', b);
  assert.equal(await thema('Teppich Fußleiste'), 'teppichleisten,bodenleisten,|tleiste-a,');
  // Review PR 3493: die Gewerberegel verdraengt die Leisten nicht.
  for (const b of ['Fußleisten Büro', 'Sockelleisten Gewerbe']) assert.equal(await thema(b), 'bodenleisten,|leiste-a,', b);
  assert.ok((await thema('Flurläufer Büro')).startsWith('laeufer-nach-mass,'), 'Laeufer bleibt Laeufer');
  assert.ok((await thema('Teppichunterlage Büro')).startsWith('zubehoer-verlegeunterlagen,'), 'Unterlage bleibt Unterlage');
});

test('teppichunterlage rutschfest: Antirutsch-Unterlage zuerst, nur Lieferbares', async () => {
  assert.equal(
    await thema('Teppichunterlage rutschfest'),
    'zubehoer-verlegeunterlagen,|antirutsch-unterlage-fuer-teppiche-rollenware,teppichunterlage-elastisch-rollenware,'
  );
});

test('Farbwort: Produkte in dieser Farbe zuerst, nicht lieferbare entfallen', async () => {
  const produkte = (await thema('flurläufer grau')).split('|')[1];
  assert.equal(produkte, 'sisal-grau,kokos,');
});

test('andere Suchen bleiben Shopifys Suche ueberlassen', async () => {
  for (const b of ['teppich', 'teppichboden', 'läufer', 'läuferstange', 'unterlage', 'rest', 'restaurant', 'antirutsch', 'rutschfest', 'vinyl', 'eiche', 'vinyl grau', 'vinyl weiche oberfläche', 'vinyl eiche von der rolle', 'klickvinyl eiche', 'klebevinyl eiche']) {
    assert.equal(await thema(b), '', b);
  }
});

test('leere oder fehlende Kategorie: kein toter Link', async () => {
  const ohne = { ...globals, collections: { ...globals.collections, teppichboden: { all_products_count: 0, products: [] } } };
  assert.equal(await thema('auslegware', ohne), '');
  assert.equal(await thema('auslegware', { all_products: {}, collections: {} }), '');
});

test('jede Regel zeigt auf Kategorien, die Theme-Code schon kennt, ohne Lieferantennamen', () => {
  const regeln = lies('snippets/tp-suche-thema.liquid');
  assert.doesNotMatch(regeln, /lieferant-[a-z]\b/i);
  assert.match(regeln, /'restposten,reste-sonderposten'/);
});

test('Ergebnisseite: Themenprodukte nur ohne Filter und eigene Sortierung, keine Doppelten', () => {
  const seite = lies('sections/search-results.liquid');
  assert.match(seite, /tp_sr_filter_aktiv or search\.sort_by != search\.default_sort_by/);
  assert.match(seite, /tp_sr_thema_kette contains tp_sr_pkey/);
  assert.match(seite, /{% if tp_sr_unsicher and tp_sr_thema_k\.size == 0 %}/);
});

test('Schnellsuche nutzt das Thema, Kategorie steht nicht doppelt', () => {
  const code = lies('snippets/tp-suche-ergebnisse.liquid');
  assert.match(code, /render 'tp-suche-thema'/);
  assert.match(code, /data-tp-typ="thema"/);
  assert.match(code, /tp_se_k_aus = tp_se_k_aus \| append: tp_se_th/);
});

test('Handy-Suchfenster: Treffer melden sich, "Meinten Sie" kommt aus demselben Code', () => {
  const fenster = lies('assets/predictive-search.js');
  const suche = lies('assets/tp-suche.js');
  assert.match(fenster, /'tp:suchfenster:treffer'/);
  assert.match(suche, /addEventListener\('tp:suchfenster:treffer'/);
  assert.equal(suche.match(/function meintenTeile/g).length, 1);
  assert.match(fenster, /import \{[^}]*requestIdleCallback[^}]*\} from '@theme\/utilities'/);
});

test('Filterfenster am Handy beginnt zugeklappt (Suche und seit Paket 4 Kollektionen), die Leiste am Desktop bleibt offen', async () => {
  const code = lies('snippets/list-filter.liquid');
  const stelle = code.match(/assign tp_lf_offen = is_vertical[\s\S]*?endif\n/)[0];
  const offen = async (in_drawer, page_type, aktiv) =>
    (await engine.parseAndRender(`{% liquid\n${stelle}\necho tp_lf_offen\n%}`, {
      is_vertical: true, in_drawer, request: { page_type }, filter: { active_values: Array(aktiv) },
    })).trim();
  assert.equal(await offen(true, 'search', 0), 'false');
  assert.equal(await offen(true, 'search', 1), 'true', 'Gruppe mit aktivem Wert bleibt offen');
  assert.equal(await offen(true, 'collection', 0), 'false');
  assert.equal(await offen(true, 'collection', 1), 'true', 'Gruppe mit aktivem Wert bleibt offen');
  assert.equal(await offen(false, 'collection', 0), 'true');
  assert.equal(await offen(false, 'search', 0), 'true');
});
