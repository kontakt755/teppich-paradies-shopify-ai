import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Liquid } from 'liquidjs';

// Shop Next Level, Paket 4: Kategorie-Kopf, Filter, Sortierung, Leerzustand.
const root = path.resolve(import.meta.dirname, '../..');
const lies = (d) => fs.readFileSync(path.join(root, d), 'utf8');
const engine = new Liquid();
const SICHTBAR = lies('snippets/tp-filter-sichtbar.liquid').replace(/\{%- doc -%\}[\s\S]*?\{%- enddoc -%\}/, '');

const sichtbar = async (filter, handle = 'teppiche', pageType = 'collection') =>
  (await engine.parseAndRender(SICHTBAR, { filter, collection: { handle }, request: { page_type: pageType } })).trim();
const wert = (count, active = false) => ({ count, active, label: 'x' });

test('ein Listenfilter mit nur einem Wert mit Treffern entfaellt in der Kategorie', async () => {
  const verfuegbarkeit = { type: 'list', param_name: 'filter.v.availability', active_values: [], values: [wert(120), wert(0)] };
  assert.equal(await sichtbar(verfuegbarkeit), 'nein');
  const farbe = { type: 'list', param_name: 'filter.p.m.custom.farbe', active_values: [], values: [wert(0), wert(5), wert(0)] };
  assert.equal(await sichtbar(farbe), 'nein');
});

test('mit zwei Werten mit Treffern oder gesetztem Wert bleibt der Filter', async () => {
  const zwei = { type: 'list', param_name: 'filter.p.m.custom.farbe', active_values: [], values: [wert(3), wert(5)] };
  assert.equal(await sichtbar(zwei), '');
  const gesetzt = { type: 'list', param_name: 'filter.p.m.custom.farbe', active_values: [{ value: 'x' }], values: [wert(5, true), wert(0)] };
  assert.equal(await sichtbar(gesetzt), '');
});

// Paket E (Shop-Qualitaet 2027): die Regel gilt seit 06.12. auch in der Suche.
test('in der Suche entfaellt ein Listenfilter mit nur einem Wert mit Treffern ebenfalls', async () => {
  const einer = { type: 'list', param_name: 'filter.p.m.custom.farbe', active_values: [], values: [wert(5), wert(0)] };
  assert.equal(await sichtbar(einer, 'teppiche', 'search'), 'nein');
});

test('Suche: Fachfilter einzelner Bereiche entfallen, Grundfilter und gesetzte Werte bleiben', async () => {
  const mehr = [wert(3), wert(5)];
  for (const name of ['filter.p.m.custom.optik', 'filter.v.option.größe', 'filter.v.m.custom.rollenbreite', 'filter.p.m.custom.kleinste_bestellmenge',
    'filter.p.m.custom.gesamtstarke', 'filter.p.m.custom.nutzschicht', 'filter.p.m.custom.konstruktion', 'filter.v.t.shopify.door-mat-base-color']) {
    assert.equal(await sichtbar({ type: 'list', param_name: name, active_values: [], values: mehr }, '', 'search'), 'nein', name);
    assert.equal(await sichtbar({ type: 'list', param_name: name, active_values: [{ value: 'x' }], values: mehr }, '', 'search'), '', name + ' gesetzt');
  }
  for (const name of ['filter.p.m.custom.arten', 'filter.v.availability', 'filter.p.m.custom.meterpreis_bereich', 'filter.v.t.shopify.color-pattern',
    'filter.p.m.custom.zimmer', 'filter.p.m.custom.fasermaterial', 'filter.p.m.custom.florhoehe_mm']) {
    assert.equal(await sichtbar({ type: 'list', param_name: name, active_values: [], values: mehr }, '', 'search'), '', name);
  }
  // In der Kategorie bleiben die Fachfilter
  assert.equal(await sichtbar({ type: 'list', param_name: 'filter.p.m.custom.nutzschicht', active_values: [], values: mehr }, 'vinylboden', 'collection'), '');
});

test('Nicht vorraetig wird in der Filterliste uebersprungen, solange leer und nicht gewaehlt', () => {
  const lf = lies('snippets/list-filter.liquid');
  assert.match(lf, /filter\.param_name == 'filter\.v\.availability' and value\.count == 0 and value\.active == false\s*\n\s*continue/);
});

test('das Filterfenster am Handy beginnt auch in der Kategorie zugeklappt', () => {
  const lf = lies('snippets/list-filter.liquid');
  assert.match(lf, /if in_drawer and filter\.active_values\.size == 0\s*\n\s*assign tp_lf_offen = false/);
  assert.doesNotMatch(lf, /in_drawer and request\.page_type == 'search'/);
});

test('die Filter-Ueberschrift ist eine h2 im Aussehen einer h4, der Zaehler eine Status-Region', () => {
  const f = lies('blocks/filters.liquid');
  assert.match(f, /<h2 class="facets--filters-title h4">/);
  assert.doesNotMatch(f, /<h[1345] class="facets--filters-title/);
  assert.match(f, /data-testid="products-count"\s*>\s*<span role="status">/);
});

test('die Sortierung nennt die gewaehlte Option in der Zeile', () => {
  const s = lies('snippets/sorting.liquid');
  assert.match(s, /class="tp-sort-aktuell">: \{\{ status \}\}/);
});

test('der Leerzustand der Kategorie siezt, hat einen Zuruecksetzen-Knopf und Auswege', () => {
  const g = lies('snippets/product-grid.liquid');
  assert.match(g, /main-collection-grid__empty-reset" href="\{\{ collection\.url \}\}">Alle Filter zurücksetzen/);
  assert.match(g, /Kostenlose Muster bestellen/);
  const de = JSON.parse(lies('locales/de.json').replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
  const satz = de.content.use_fewer_filters_html;
  assert.match(satz, /Ihrer Auswahl/);
  assert.doesNotMatch(satz, /Versuche/);
});

// Shop Next Level, Runde 2: die schmale Kachel gilt auf jeder Breite (am Handy
// stand die erste Produktkarte sonst erst bei 806 px), nicht mehr nur ab 1025 px.
test('Typ-Kacheln sind schmal, Preisklassen am Desktop schmal', () => {
  const uk = lies('snippets/tp-unterkategorien-leiste.liquid');
  assert.match(uk, /tp-uk--schmal/);
  assert.match(uk, /\n  \.tp-uk--bildkarten\.tp-uk--schmal \.tp-uk__pill \{/);
  const pk = lies('assets/tp-preisklassen.css');
  assert.match(pk, /min-width: 1025px\) \{\s*\.tp-pk__kopf/);
});

test('die Zwei-Zeilen-Kuerzung der Einleitung gilt auch am Desktop', () => {
  const css = lies('blocks/tp-mobil-kompakt.liquid');
  const stil = css.slice(css.indexOf('{% stylesheet %}'));
  const vorMedia = stil.slice(0, stil.indexOf('@media'));
  assert.match(vorMedia, /-webkit-line-clamp: 2/);
  assert.match(vorMedia, /\.tp-mk-mehr \{\s*display: inline-flex/);
});
