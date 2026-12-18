// Eigene Dachmarke (Metafeld custom.dachmarke): Ohne gesetztes Feld darf sich im Shop nichts
// aendern. Mit Feld sind wir der Hersteller - dann keine "UVP des Herstellers", keine
// Brandklasse (Leistungsangabe des Herstellers) und kein "vom Hersteller" im Wortlaut.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (datei) => lies(datei).replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

const engine = new Liquid({ timezoneOffset: 0, templates: {
  'tp-rabatt-sichtbar': ohneDoc('snippets/tp-rabatt-sichtbar.liquid'),
  'tp-aktion-aktiv': ohneDoc('snippets/tp-aktion-aktiv.liquid'),
  'tp-aktion-laufend': ohneDoc('snippets/tp-aktion-laufend.liquid'),
  'tp-ist-sonderposten': ohneDoc('snippets/tp-ist-sonderposten.liquid'),
  'tp-sonderposten-preisbeleg': ohneDoc('snippets/tp-sonderposten-preisbeleg.liquid'),
  'tp-sonderposten-flaeche': ohneDoc('snippets/tp-sonderposten-flaeche.liquid'),
  'tp-mass-kante-wort': ohneDoc('snippets/tp-mass-kante-wort.liquid'),
  'tp-uvp-basis-m2': ohneDoc('snippets/tp-uvp-basis-m2.liquid'),
  'tp-dachmarke-wort': ohneDoc('snippets/tp-dachmarke-wort.liquid'),
} });
const render = async (snippet, product) => (await engine.parseAndRender(`{% render '${snippet}', product: product %}`, { product })).trim();
const marke = (wert) => (wert === undefined ? {} : { dachmarke: { value: wert } });

test('UVP-Zeile: ohne Feld wie bisher "uvp", mit Dachmarke nichts', async () => {
  const produkt = (wert) => ({ tags: [], variants: [], metafields: { preis: { vergleich_ist_uvp: { value: true } }, aktion: {}, custom: marke(wert) } });
  assert.equal(await render('tp-rabatt-sichtbar', produkt(undefined)), 'uvp');
  assert.equal(await render('tp-rabatt-sichtbar', produkt('')), 'uvp', 'leeres Feld zaehlt wie kein Feld');
  assert.equal(await render('tp-rabatt-sichtbar', produkt('Hausmarke')), '');
});

test('Dauerrabatt bleibt auch unter der Dachmarke ein Streichpreis (nur die UVP faellt weg)', async () => {
  const produkt = (wert) => ({ tags: [], variants: [], metafields: { preis: {}, aktion: { klasse: { value: 'preisanker' } }, custom: marke(wert) } });
  assert.equal(await render('tp-rabatt-sichtbar', produkt(undefined)), 'ja');
  assert.equal(await render('tp-rabatt-sichtbar', produkt('Hausmarke')), 'ja');
});

test('UVP der Rolle am Kettelteppich: ohne Feld wie bisher, mit Dachmarke 0', async () => {
  const rolle = { tags: ['sonderposten'], type: 'Teppichboden', variants: [{ title: '400 cm', option1: '400 cm', price: 2990, compare_at_price: 4995 }], metafields: { preis: { vergleich_ist_uvp: { value: true } }, aktion: {}, custom: {} } };
  rolle.variants.first = rolle.variants[0];
  const kettel = (wert) => ({ tags: ['sonderposten'], metafields: { service: { einfass_basis: { value: rolle } }, custom: marke(wert) } });
  const ohne = await render('tp-uvp-basis-m2', kettel(undefined));
  assert.equal(await render('tp-uvp-basis-m2', kettel('Hausmarke')), '0');
  // Ohne Feld entscheidet allein tp-rabatt-sichtbar der Rolle - der Wert ist derselbe wie vor der Aenderung.
  const direkt = await render('tp-rabatt-sichtbar', rolle);
  assert.equal(direkt, 'uvp');
  assert.equal(ohne, '4995');
});

test('Wortlaut Wunschmass: ohne Feld "vom Hersteller eingefasst", mit Dachmarke ohne Hersteller', async () => {
  const produkt = (art, wert) => ({ metafields: { service: { einfassung: { value: art }, einfass_label: {} }, custom: marke(wert) } });
  assert.equal(await render('tp-mass-kante-wort', produkt('fertig')), 'vom Hersteller eingefasst|Einfassung sowie Fertigungspauschale');
  const mit = await render('tp-mass-kante-wort', produkt('fertig', 'Hausmarke'));
  assert.equal(mit, 'nach Maß eingefasst|Einfassung sowie Fertigungspauschale');
  assert.doesNotMatch(mit, /Hersteller/i);
  for (const art of ['ketteln', 'paspelband', 'einfassband', 'cover']) {
    assert.equal(await render('tp-mass-kante-wort', produkt(art, 'Hausmarke')), await render('tp-mass-kante-wort', produkt(art)), `${art} bleibt gleich`);
  }
});

test('Brandklasse: Zeile steht ohne Feld in der Tabelle und faellt mit Dachmarke weg', async () => {
  const code = lies('blocks/tp-teppich-produktdetails.liquid');
  const zeilen = code.slice(code.indexOf('{% capture tp_pd_table_config %}'), code.indexOf('{% assign tp_pd_rows'));
  const schleife = code.slice(code.indexOf('{% for row in tp_pd_rows %}'), code.indexOf('{%- if tp_pd_wunschmass_active -%}'));
  const vorlage = `${zeilen}{% assign tp_pd_rows = tp_pd_table_config | strip | split: '|' %}${schleife}`;
  const produkt = (wert) => ({ metafields: { custom: { brandverhalten: { type: 'single_line_text_field', value: 'Cfl-s1' }, material: { type: 'single_line_text_field', value: 'Polyester' }, ...marke(wert) } } });
  const ohne = await engine.parseAndRender(vorlage, { product: produkt(undefined) });
  assert.match(ohne, /Brandklasse \(EN 13501-1\)[\s\S]*Cfl-s1/);
  const mit = await engine.parseAndRender(vorlage, { product: produkt('Hausmarke') });
  assert.doesNotMatch(mit, /Brandklasse|Cfl-s1/);
  assert.match(mit, /Material[\s\S]*Polyester/, 'andere Zeilen bleiben');
  // Zweite Tabelle (Bodenbelaege): dieselbe Sperre an derselben Stelle der Zeilenschleife.
  assert.match(lies('blocks/tp-produktinfo-tabelle.liquid'), /if metafield_key == 'brandverhalten' and product\.metafields\.custom\.dachmarke\.value != blank %}\s*{% continue %}/);
});

test('Preiskasten und Skript: "Vom Hersteller" bleibt der Normalfall, die Dachmarke schaltet nur um', async () => {
  const block = lies('blocks/tp-einfass-konfigurator.liquid');
  assert.match(block, /{% render 'tp-dachmarke-wort', product: product, teil: 'satz' %} {{ tp_ek_ph\[4\] }}/);
  assert.match(block, /{%- render 'tp-dachmarke-wort', product: product, teil: 'json' %}/);
  const wort = (teil, wert) => engine.parseAndRender("{% render 'tp-dachmarke-wort', product: product, teil: teil %}", { teil, product: { metafields: { custom: marke(wert) } } });
  assert.equal(await wort('satz'), 'Vom Hersteller nach Ihrem Maß');
  assert.equal(await wort('satz', ''), 'Vom Hersteller nach Ihrem Maß');
  assert.equal(await wort('satz', 'Hausmarke'), 'Nach Ihrem Maß');
  assert.equal(await wort('json'), '', 'ohne Feld keine zusaetzliche Zeile in den Rechner-Daten');
  assert.equal(await wort('json', 'Hausmarke'), '"eigenmarke": true,');
  const js = lies('assets/tp-einfass-konfigurator.js');
  assert.match(js, /fertig: 'vom Hersteller eingefasst'/);
  assert.match(js, /\(art === 'fertig' && d\.eigenmarke\) \? 'nach Maß eingefasst' : KANTE\[art\]/);
});

test('jede Theme-Stelle zur Dachmarke haengt am Metafeld - ohne Feld aendert sich nichts', () => {
  const dateien = ['blocks', 'snippets', 'sections'].flatMap((ordner) =>
    readdirSync(path.join(root, ordner)).filter((n) => n.endsWith('.liquid')).map((n) => `${ordner}/${n}`));
  const treffer = [];
  for (const datei of dateien) {
    lies(datei).split('\n').forEach((zeile, i) => {
      if (!/metafields\.custom\.dachmarke/.test(zeile)) return;
      // Erlaubt: Bedingung auf das Feld oder Zuweisung des Werts, der danach auf blank geprueft wird.
      const bedingt = /\b(if|elsif|unless)\b[^\n]*metafields\.custom\.dachmarke\.value (!=|==) blank/.test(zeile)
        || /assign \w+ = \w+\.metafields\.custom\.dachmarke\.value \| strip/.test(zeile);
      if (!bedingt) treffer.push(`${datei}:${i + 1}: ${zeile.trim()}`);
    });
  }
  assert.deepEqual(treffer, []);
  // Der Markenname selbst steht nie im Theme: er kommt nur aus dem Metafeld.
  assert.match(lies('snippets/tp-dachmarke.liquid'), /{%- if tp_dm != blank -%}/);
});
