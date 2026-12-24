// Shop-Analyse 22.12.2026: Vor den Feiertagen stand nur Heiligabend im Hinweis, der 25. und 26.12.
// fehlten; und Maßteppiche mit Lieferzeit in Wochen zeigten den Satz zur Herstellerpause nicht.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { mock } from 'node:test';
import { Liquid } from 'liquidjs';
import { feiertageBrandenburg } from '../../operations/lib/ladentage.mjs';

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

// Der Mechanismus bleibt fuer die naechsten Feiertage: geprueft mit einer Liste nur fuer diesen Test.
const quelle = fs.readFileSync(path.join(root, 'snippets/tp-sondertage.liquid'), 'utf8');
const LISTE = '2026-12-24|Heiligabend|00:00|00:00,2026-12-25|1. Weihnachtsfeiertag|00:00|00:00,2026-12-26|2. Weihnachtsfeiertag|00:00|00:00,2026-12-31|Silvester|00:00|00:00,2027-01-01|Neujahr|00:00|00:00';
const mitListe = quelle.replace(/assign tpst_liste = '[^']*'/, `assign tpst_liste = '${LISTE}'`);

test('Feiertagshinweis nennt alle geschlossenen Tage der naechsten 10 Tage in einem Satz', async () => {
  assert.ok(mitListe.includes(LISTE));
  const html = await am('2026-12-22T09:00:00+01:00', mitListe, { ausgabe: 'hinweis' });
  assert.match(html, /geschlossen am 24\.12\. \(Heiligabend\), 25\.12\. \(1\. Weihnachtsfeiertag\), 26\.12\. \(2\. Weihnachtsfeiertag\), 31\.12\. \(Silvester\) und 01\.01\. \(Neujahr\)\./);
  assert.ok(!(await am('2026-12-10T09:00:00+01:00', mitListe, { ausgabe: 'hinweis' })).includes('geschlossen'));
});

test('Nach dem Jahreswechsel: keine Texte vom Dezember 2026 mehr', async () => {
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'config/settings_schema.json'), 'utf8'));
  const fenster = schema.flatMap(g => g.settings || []).filter(s => s.id?.startsWith('tp_lieferpause_'));
  assert.equal(fenster.length, 2);
  // Ein kuenftiges Fenster als Vorgabe ist erlaubt (so lief es 2026), nur ein abgelaufenes nicht.
  const abgelaufen = liste => liste.some(s => s.default && s.default < '2027-01-04');
  const mit = (von, bis) => [{ id: 'tp_lieferpause_von', default: von }, { id: 'tp_lieferpause_bis', default: bis }];
  assert.equal(abgelaufen(mit('2026-12-24', '2027-01-03')), true);
  assert.equal(abgelaufen(mit('2027-12-24', '2028-01-02')), false);
  assert.equal(abgelaufen(fenster), false, 'Vorgabe der Lieferpause 2026/27 ist noch gesetzt');
  assert.equal((await am('2027-01-04T09:00:00+01:00', hinweis)).trim(), '');
  const pause = fs.readFileSync(path.join(root, 'snippets/tp-lieferpause.liquid'), 'utf8');
  for (const text of [quelle, pause]) assert.ok(!/28\.12\.|30\.12\.|bis zum 03\.01/.test(text), 'fester Tag im Kundentext');
});

test('Feiertage 2027: genau die gesetzlichen in Brandenburg, an denen der Laden sonst offen waere', async () => {
  const kopf = fs.readFileSync(path.join(root, 'sections/header.liquid'), 'utf8');
  const zeiten = kopf.slice(kopf.indexOf('"openingHoursSpecification"'), kopf.indexOf("render 'tp-sondertage', ausgabe: 'schema'"));
  const offen = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(tag => zeiten.includes(`"${tag}"`));
  assert.deepEqual(offen, [false, true, true, true, true, true, true]);
  // Ohne Jahresende: 24., 25., 31.12. und 01.01. kommen gemeinsam in die Liste, sobald der Inhaber sie ansagt.
  const soll = [...feiertageBrandenburg(2027)].filter(d => d > '2027-01-04' && d < '2027-12-24' && offen[new Date(`${d}T12:00:00Z`).getUTCDay()]).sort();
  assert.deepEqual(soll, ['2027-03-26', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17']);
  // Daten fuer Google: jeder Eintrag beginnt mit einem Komma, wie in sections/header.liquid angehaengt.
  const daten = JSON.parse(`[{}${await am('2027-01-04T09:00:00+01:00', "{% render 'tp-sondertage', ausgabe: 'schema' %}")}]`).slice(1);
  assert.deepEqual(daten.filter(e => e.validFrom < '2027-12-24'), soll.map(d => ({ '@type': 'OpeningHoursSpecification', validFrom: d, validThrough: d, opens: '00:00', closes: '00:00' })));
});

// Tageszeiten statt Mitternacht: liquidjs liest ein Datum ohne Uhrzeit als UTC, also ein bis zwei Stunden spaeter als Berlin.
test('Feiertage 2027: Hinweis erst zehn Tage vorher, nach dem Tag wieder weg', async () => {
  assert.equal((await am('2027-03-15T21:00:00+01:00', hinweis)).trim(), '');
  assert.match(await am('2027-03-16T09:00:00+01:00', hinweis), /Unser Fachgeschäft ist geschlossen am 26\.03\. \(Karfreitag\)\./);
  assert.match(await am('2027-03-22T09:00:00+01:00', hinweis), /geschlossen am 26\.03\. \(Karfreitag\) und 29\.03\. \(Ostermontag\)\./);
  assert.match(await am('2027-03-27T09:00:00+01:00', hinweis), /geschlossen am 29\.03\. \(Ostermontag\)\./);
  assert.equal((await am('2027-03-30T09:00:00+02:00', hinweis)).trim(), '');
});

test('Jahresende 2027: kein halber Hinweis - 24., 25. und 31.12. stehen alle in der Liste oder keiner', async () => {
  const tage = ['2027-12-24', '2027-12-25', '2027-12-31'].filter(d => quelle.includes(`${d}|`));
  assert.ok(tage.length === 0 || tage.length === 3, `nur ${tage.join(', ')} eingetragen`);
  if (!tage.length) assert.equal((await am('2027-12-15T09:00:00+01:00', hinweis)).trim(), '');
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
