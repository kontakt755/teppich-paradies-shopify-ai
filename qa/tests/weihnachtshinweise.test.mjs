// Shop-Analyse 22.12.2026: Vor den Feiertagen stand nur Heiligabend im Hinweis, der 25. und 26.12.
// fehlten; und Maßteppiche mit Lieferzeit in Wochen zeigten den Satz zur Herstellerpause nicht.
import assert from 'node:assert/strict';
import path from 'node:path';
import test, { mock } from 'node:test';
import { Liquid } from 'liquidjs';

const root = path.resolve(import.meta.dirname, '../..');
const engine = new Liquid({ root: path.join(root, 'snippets'), extname: '.liquid', timezoneOffset: 'Europe/Berlin' });
for (const tag of ['doc', 'stylesheet']) engine.registerTag(tag, {
  parse(token, tokens) { while (tokens.length && tokens.shift().name !== `end${tag}`) {} },
  render() { return ''; },
});
engine.registerFilter('asset_url', name => `/cdn/${name}`);

const settings = { tp_lieferpause_von: '2026-12-24', tp_lieferpause_bis: '2027-01-03', tp_lieferdatum_annahmeschluss: '14:00' };
async function am(zeit, vorlage, daten = {}) {
  mock.timers.enable({ apis: ['Date'], now: new Date(zeit) });
  try { return await engine.parseAndRender(vorlage, daten, { globals: { settings } }); } finally { mock.timers.reset(); }
}
const hinweis = "{% render 'tp-sondertage', ausgabe: 'hinweis' %}";

test('Feiertagshinweis nennt alle geschlossenen Tage der naechsten 10 Tage in einem Satz', async () => {
  const html = await am('2026-12-22T09:00:00+01:00', hinweis);
  assert.match(html, /geschlossen am 24\.12\. \(Heiligabend\), 25\.12\. \(1\. Weihnachtsfeiertag\), 26\.12\. \(2\. Weihnachtsfeiertag\), 31\.12\. \(Silvester\) und 01\.01\. \(Neujahr\)\./);
  assert.ok(!html.includes('12:00 Uhr'));
  assert.ok(!(await am('2026-12-10T09:00:00+01:00', hinweis)).includes('geschlossen'));
});

test('Top-Leiste meldet Heiligabend und Silvester als geschlossen', async () => {
  const leiste = "{% render 'tp-sondertage', ausgabe: 'leiste' %}";
  assert.match(await am('2026-12-22T09:00:00+01:00', leiste), /24\.12\. und 31\.12\. geschlossen/);
  assert.match(await am('2026-12-25T09:00:00+01:00', leiste), />31\.12\. geschlossen/);
  assert.ok(!(await am('2027-01-01T09:00:00+01:00', leiste)).includes('geschlossen'));
});

const mass = "{% render 'tp-lieferzeit', text: text, product: product, kontext: 'mass' %}";
const produkt = (tags = []) => ({ available: true, tags });
test('Maßteppich mit Lieferzeit in Wochen zeigt die Herstellerpause, aber kein Datum', async () => {
  const text = 'ca. 2–3 Wochen (Fertigung beim Hersteller)';
  const html = await am('2026-12-22T09:00:00+01:00', mass, { text, product: produkt() });
  assert.match(html, /Weihnachtspause: Vom 24\.12\. bis 3\.1\./);
  assert.ok(!html.includes('data-tp-lieferdatum'));
  // Werktage: genau einmal, mit Datum. Nach der Pause und bei Ware aus eigenem Bestand: nichts.
  const werktage = await am('2026-12-22T09:00:00+01:00', mass, { text: 'ca. 5–8 Werktage inkl. Ketteln', product: produkt() });
  assert.equal(werktage.split('Weihnachtspause:').length, 2);
  assert.ok(werktage.includes('data-tp-lieferdatum'));
  assert.ok(!(await am('2027-01-05T09:00:00+01:00', mass, { text, product: produkt() })).includes('Weihnachtspause'));
  assert.ok(!(await am('2026-12-22T09:00:00+01:00', mass, { text, product: produkt(['sonderposten']) })).includes('Weihnachtspause'));
});

test('Kaufweg einfassung: Lieferung und Pause als kurze Punkte, eine Zeile je Punkt (Benutzer 22.12.2026)', async () => {
  const kurz = "{% render 'tp-lieferzeit', text: text, product: product, kontext: 'mass-kurz' %}";
  const html = await am('2026-12-22T09:00:00+01:00', kurz, { text: 'ca. 5–8 Werktage inkl. Ketteln', product: produkt() });
  assert.match(html, /Weihnachtspause 24\.12\. – 3\.1\.: keine Auslieferung/);
  assert.ok(html.includes('data-tp-lieferdatum'));
  assert.ok(!html.includes('Fachgeschäft'));
  const wochen = await am('2026-12-22T09:00:00+01:00', kurz, { text: 'ca. 2–3 Wochen', product: produkt() });
  assert.match(wochen, /Lieferzeit: ca\. 2–3 Wochen/);
  assert.ok(!wochen.includes('data-tp-lieferdatum'));
  assert.ok(!(await am('2027-01-05T09:00:00+01:00', kurz, { text: 'ca. 2–3 Wochen', product: produkt() })).includes('Weihnachtspause'));
});
