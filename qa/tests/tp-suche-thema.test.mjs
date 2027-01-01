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
    'tp-suche-thema-links': ohneDoc(lies('snippets/tp-suche-thema-links.liquid')),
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
    'wollteppich-nach-mass': kategorie(['woll-mass-a']),
    'teppichboden-wolle': kategorie(['woll-boden-a']),
    kunstrasen: kategorie(['rasen-a']),
    ...Object.fromEntries(['vorwerk-teppichboden', 'vorwerk-teppiche-nach-mass', 'jab-anstoetz-teppichboden', 'jab-anstoetz-teppiche-nach-mass',
      'laminat', 'parkett', 'laminat-parkett', 'kinderteppiche', 'waschbare-teppiche', 'zubehoer-sauberlauf'].map((h) => [h, kategorie([`${h}-a`])])),
    'runde-teppiche': { ...kategorie(['rund-a']), url: '/collections/runde-teppiche', title: 'Runde Teppiche' },
    sisallaeufer: kategorie(['sisal-lauf-a']),
    kokoslaeufer: kategorie(['kokos-lauf-a']),
    laeuferstangen: kategorie(['stange-a']),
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
  for (const b of ['sisal', 'Sisalteppich', 'Sisal-Teppich', 'sisalteppich nach maß']) {
    assert.equal(await thema(b), 'sisal-kokos-teppiche-nach-mass,teppichboden-sisal,|sisal-mass-a,', b);
  }
  for (const b of ['sisal teppichboden', 'Sisalteppichboden', 'Teppichboden Sisal', 'sisal auslegware', 'Auslegeware Sisal']) {
    assert.equal(await thema(b), 'teppichboden-sisal,sisal-kokos-teppiche-nach-mass,|sisal-boden-a,', b);
  }
  for (const b of ['kunstrasen', 'Kunstrasenteppich', 'rasenteppich', 'Kunstrasenmatte', 'Kunstrasen Balkon']) {
    assert.equal(await thema(b), 'kunstrasen,|rasen-a,', b);
  }
  for (const b of ['treppenläufer', 'Treppenlaeufer', 'Treppenteppich', 'treppen läufer', 'Treppen-Läufer']) {
    assert.ok((await thema(b)).startsWith('laeufer-nach-mass,teppich-nach-mass,laeuferstangen,|'), b);
  }
});

test('wollteppich fuehrt zu Wollteppich nach Mass, Wolle als Teppichboden zu Teppichboden Wolle (29.12.)', async () => {
  for (const b of ['wollteppich', 'Wollteppiche', 'schurwollteppich', 'Woll-Teppich', 'Teppich aus Wolle', 'teppich schurwolle', 'wollteppich nach maß',
    'wollteppich 200x300', 'Wollteppich 200 x 300 cm', 'wollteppich 200×300cm', 'wollteppich 2m x 3m', 'wollteppich 2 x 3 m', 'Wollteppich 1,60 x 2,30 m', 'wollteppich 2,00m×3,00m', 'wollteppich 2 mal 3 Meter', '200cm x 300cm wollteppich']) {
    assert.equal(await thema(b), 'wollteppich-nach-mass,teppichboden-wolle,|woll-mass-a,', b);
  }
  for (const b of ['teppichboden wolle', 'Teppichböden aus Schurwolle', 'wollteppichboden', 'Auslegware Wolle']) {
    assert.equal(await thema(b), 'teppichboden-wolle,wollteppich-nach-mass,|woll-boden-a,', b);
  }
  assert.equal(await thema('wollteppich grau'), 'wollteppich-nach-mass,teppichboden-wolle,|', 'Farbwort: Shopifys Treffer bleiben');
  assert.equal(await thema('wollteppich reste'), 'restposten,reste-sonderposten,|rest-a,');
  for (const b of ['wolle', 'schurwolle', 'baumwollteppich', 'wollteppich reinigen', 'wollteppich rund', 'wollteppich xyz', 'wollteppich 200x300 shampoo', 'teppichboden wolle 400 cm', 'wollsiegel', 'sisal wolle', 'sisalteppich 200x300']) {
    assert.equal(await thema(b), '', b);
  }
});

test('Marke, Klickvinyl, Laminat, Parkett, Kinder, waschbar, rund: nur Kategorie-Links (29.12.)', async () => {
  for (const [begriffe, ziel] of [
    [['vorwerk', 'Vorwerk Teppichboden', 'vorwek', 'Vowerk Teppichboden'], 'vorwerk-teppichboden,vorwerk-teppiche-nach-mass,|'],
    [['Vorwerk Teppich', 'vorwerk teppiche nach maß'], 'vorwerk-teppiche-nach-mass,vorwerk-teppichboden,|'],
    [['jab', 'JAB Anstoetz', 'jab anstötz', 'JAB Teppichboden'], 'jab-anstoetz-teppichboden,jab-anstoetz-teppiche-nach-mass,|'],
    [['jab teppich'], 'jab-anstoetz-teppiche-nach-mass,jab-anstoetz-teppichboden,|'],
    [['klickvinyl', 'Klick-Vinyl', 'vinylboden klick'], 'vinylboden-klickvinyl,|'],
    [['laminat', 'Laminatboden'], 'laminat,|'],
    [['parkett', 'Parkettboden'], 'parkett,|'],
    [['laminat und parkett'], 'laminat-parkett,|'],
    [['kinderteppich', 'Kinderteppiche'], 'kinderteppiche,|'],
    [['waschbar', 'waschbarer Teppich', 'teppich waschbar'], 'waschbare-teppiche,|'],
    [['fußmatte', 'fussmatte', 'Fußmatten', 'Schmutzfangmatte', 'schmutzfang-matten', 'Türmatte', 'Fußmatte nach Maß',
      'fußmatte 60x90', 'Schmutzfangmatte 60 x 90 cm', 'fußmatte 0,6 x 0,9 m', 'türmatte 40×60cm',
      'Fußmatte außen', 'fußmatte innen', 'Fußmatte für außen', 'fußmatte eingang', 'Fußmatte Haustür', 'fußmatte für die haustür', 'haustürmatte', 'Schmutzfangmatte Eingangsbereich', 'fußmatte außen 60x90'], 'zubehoer-sauberlauf,|'],
    [['waschbarer Kinderteppich'], 'kinderteppiche,waschbare-teppiche,|'],
    [['rund', 'runder teppich', 'Teppich rund 240 cm', 'teppich rund 150'], 'runde-teppiche,|'],
    [['teppich rund 200cm', 'Runder Teppich 200', 'runder teppich ø200 cm', 'teppich rund Ø 200cm'], 'runde-teppiche,||200'],
  ]) for (const b of begriffe) assert.equal(await thema(b), ziel, b);
  for (const b of ['vorwerk staubsauger', 'jab 123', 'jacke', 'parkett kleber', 'Parkettkleber', 'laminat gewerbe', 'klick', 'klickvinyl eiche', 'waschbarer teppichboden', 'fußmatte auto', 'fußmatte 60x90 auto', 'fußmatte xl', 'stufenmatte', 'automatte',
    'grundierung', 'rundung', 'teppich rund 200 300', 'kinderteppich 120', 'parkett 200', 'rund um den garten']) {
    assert.equal(await thema(b), '', b);
  }
  const ohne = { ...globals, collections: { ...globals.collections, laminat: { all_products_count: 0, products: [] }, 'runde-teppiche': { all_products_count: 0, products: [] } } };
  for (const b of ['laminat', 'teppich rund 200cm']) assert.equal(await thema(b, ohne), '', b);
});

test('runder Teppich mit Durchmesser: Ergebnisseite und Schnellsuche verlinken den Groessenfilter gleich', async () => {
  for (const [datei, p] of [['sections/search-results.liquid', 'sr'], ['snippets/tp-suche-ergebnisse.liquid', 'se']]) {
    const teil = lies(datei).match(new RegExp(`{%-? for tp_${p}_th in tp_${p}_thema_k -?%}[\\s\\S]*?{%-? endfor -?%}`))[0];
    const link = async (thema) => {
      const html = await engine.parseAndRender(teil, { [`tp_${p}_thema`]: thema.split('|'), [`tp_${p}_thema_k`]: ['runde-teppiche'] }, { globals });
      return html.match(/href="([^"]*)">([^<]*)</).slice(1).map((x) => x.replaceAll('&amp;', '&'));
    };
    const [adresse, text] = await link('runde-teppiche,||200');
    assert.equal(new URL(adresse, 'https://shop.example').searchParams.get('filter.v.option.größe'), 'Ø 200 cm rund', datei);
    assert.equal(new URL(adresse, 'https://shop.example').searchParams.get('filter.v.availability'), '1', `${datei}: nur lieferbare`);
    assert.equal(text, 'Runde Teppiche, Ø 200 cm');
    assert.deepEqual(await link('runde-teppiche,|'), ['/collections/runde-teppiche', 'Runde Teppiche']);
  }
});

test('kokosteppich zeigt Kokosware, nicht den Sisalteppich am Anfang der Kategorie (Pruefung 24.12.)', async () => {
  for (const b of ['Kokosteppich', 'kokos teppich']) {
    assert.equal(await thema(b), 'sisal-kokos-teppiche-nach-mass,|cocora-kokosteppich-nach-mass,cocora-kokoslaeufer-panama-nach-mass,', b);
  }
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

test('Farbwort bei Sisal, Kokos, Kunstrasen, Treppenlaeufer: nur Kategorien, Shopifys Treffer bleiben', async () => {
  assert.equal(await thema('Sisal Sand'), 'sisal-kokos-teppiche-nach-mass,teppichboden-sisal,|');
  assert.equal(await thema('Kunstrasen grün'), 'kunstrasen,|');
  assert.equal(await thema('Kokosteppich natur'), 'sisal-kokos-teppiche-nach-mass,|');
  assert.equal(await thema('Treppenläufer grau'), 'laeufer-nach-mass,teppich-nach-mass,laeuferstangen,|');
  assert.equal(await thema('auslegware grau'), 'teppichboden,|boden-a,boden-b,', 'aeltere Regeln unveraendert');
});

test('Restposten: Kokosteppich Reste zeigt Restposten, keine Massware (Review 24.12., P2-1)', async () => {
  for (const b of ['Kokosteppich Reste', 'kokos teppich rest', 'Kokosteppich Restposten', 'Sisalteppich Reste']) {
    assert.equal(await thema(b), 'restposten,reste-sonderposten,|rest-a,', b);
  }
});

test('Leisten: Sisal, Kokos und Kunstrasen verdraengen sie nicht (Review 24.12., P2-2)', async () => {
  for (const b of ['Sisal Fußleiste', 'Sockelleiste Sisal', 'Sisal Fussleisten']) assert.equal(await thema(b), 'bodenleisten,|leiste-a,', b);
  assert.equal(await thema('Kokosteppich Fußleiste'), 'teppichleisten,bodenleisten,|tleiste-a,');
});

test('Zubehoer, Befestigung und andere Ware bleiben bei Shopifys Suche (Review 24.12., P2-3)', async () => {
  for (const b of [
    'treppenläufer befestigung', 'Treppenläufer Messing', 'treppenläufer schienen', 'treppenläufer stange', 'Ösen Treppenläufer', 'Läuferstange Treppe',
    'kunstrasen kleber', 'Kunstrasen Klebeband', 'Kunstrasen Quarzsand', 'kunstrasen verlegen', 'kunstrasen unterlage', 'unterlage sisalteppich', 'sisalteppich reinigen',
    'sisal fliesen', 'Kokosteppich Fliesen', 'sisal stufenmatte', 'Treppenläufer Stufenmatten', 'kokos sauberläufer', 'Kokos Sauberlauf',
    'stufenmatte', 'Stufenmatten', 'gradina stufenmatte', 'kokos teppichboden', 'Kokosteppichboden', 'Teppichboden Kokos',
    'vinylboden sisal', 'Vinyl Sisaloptik', 'Treppenkante', 'treppe verlegen',
  ]) {
    assert.equal(await thema(b), '', b);
  }
  assert.ok((await thema('vinyl sisal eiche')).startsWith('vinylboden-klickvinyl,'));
  assert.ok((await thema('Sisal Büro')).startsWith('teppichboden-buero-gewerbe,'), 'Gewerberegel bleibt');
});

test('jedes fremde Wort laesst die neuen Themen aus: Ergebnis wie ohne Sisal-/Kokos-/Rasenwort-Regel', async () => {
  const themen = ['sisal', 'sisalteppich', 'kokosteppich', 'kokosläufer', 'sisalläufer', 'kunstrasen', 'rasenteppich', 'treppenläufer', 'treppen-läufer'];
  const neu = /^(sisal|kokoslaeufer|sisallaeufer|kunstrasen|laeufer-nach-mass|teppichboden-sisal)/;
  const fremd = ['befestigung', 'messing', 'unterlagen', 'reste', 'restposten', 'fußleiste', 'sockelleisten', 'kleber', 'fliesen', 'matte', 'muster', 'xyz', '80x300'];
  for (const t of themen) for (const f of fremd) for (const b of [`${t} ${f}`, `${f} ${t}`, `${t}-${f}`]) {
    // "teppich laeufer"-Regeln aus main greifen bei keinem dieser Begriffe.
    assert.doesNotMatch(await thema(b), neu, b);
  }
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
