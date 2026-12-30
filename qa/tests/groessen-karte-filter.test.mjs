import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Liquid } from 'liquidjs';

// #3004: Kartenbereich der Groessen (kleinste bis groesste Flaeche, nicht erster/letzter
// Wert der Option) und Reihenfolge der Groessenliste im Filter (nach Zahl, nicht Text).
const root = path.resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const engine = new Liquid({ root: path.join(root, 'snippets'), extname: '.liquid' });
engine.registerTag('doc', {
  parse(token, tokens) {
    while (tokens.length && tokens.shift().name !== 'enddoc') {}
  },
  render() {
    return '';
  },
});
engine.registerTag('stylesheet', {
  parse(token, tokens) {
    while (tokens.length && tokens.shift().name !== 'endstylesheet') {}
  },
  render() {
    return '';
  },
});

async function karte(werte) {
  const product = {
    options_by_name: { Größe: { values: werte } },
    metafields: { custom: { rollenbreite: { value: null } } },
  };
  const out = await engine.parseAndRender(read('snippets/tp-card-fixgroessen.liquid'), { product });
  return out.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

async function folge(labels, collection) {
  const filter = { param_name: 'filter.v.option.größe', values: labels.map((label) => ({ label })) };
  const out = await engine.parseAndRender(read('snippets/tp-filter-folge.liquid'), { filter, collection });
  return out.split(';').filter(Boolean).map((i) => labels[Number(i)]);
}

test('Karte: Pompei 1613 zeigt kleinste bis groesste Groesse, nicht erste bis letzte', async () => {
  const text = await karte(['80 × 150 cm', '80 × 250 cm', '120 × 170 cm', '160 × 230 cm', '200 × 290 cm', '240 × 340 cm', '80 × 300 cm']);
  assert.equal(text, '7 Größen · 80 × 150 bis 240 × 340 cm');
});

test('Karte: runde Groessen zaehlen mit, Bereich nur ueber eckige, Hinweis "auch rund"', async () => {
  const text = await karte(['Ø 200 cm rund', '160 × 230 cm', '80 × 150 cm', 'Ø 150 cm rund']);
  assert.equal(text, '4 Größen · 80 × 150 bis 160 × 230 cm · auch rund');
});

test('Karte: nur runde oder Fellformen zeigen keinen Bereich', async () => {
  assert.equal(await karte(['Ø 100 cm rund', 'Ø 150 cm rund']), '2 Größen · auch rund');
  assert.equal(await karte(['40 × 60 cm Fellform', '55 × 80 cm Fellform']), '2 Größen');
});

test('Filter: eckige nach Breite und Laenge, dann rund nach Durchmesser, dann Fellform', async () => {
  const labels = [
    '80 × 300 cm', '80 × 200 cm', '67 × 133 cm', '67 × 130 cm', 'Ø 200 cm rund', 'Ø 150 cm rund',
    '300 × 400 cm', '100 × 150 cm', '40 × 60 cm Fellform', '55 × 80 cm Fellform', 'Ø 35 cm rund', '240 × 340 cm',
  ];
  assert.deepEqual(await folge(labels), [
    '67 × 130 cm', '67 × 133 cm', '80 × 200 cm', '80 × 300 cm', '100 × 150 cm', '240 × 340 cm', '300 × 400 cm',
    'Ø 35 cm rund', 'Ø 150 cm rund', 'Ø 200 cm rund',
    '40 × 60 cm Fellform', '55 × 80 cm Fellform',
  ]);
});

test('Filter: in "Runde Teppiche" stehen runde Groessen vorn, sonst nicht', async () => {
  const labels = ['160 × 230 cm', 'Ø 200 cm rund', '60 × 100 cm', 'Ø 80 cm rund', '55 × 80 cm Fellform'];
  assert.deepEqual(await folge(labels, { handle: 'runde-teppiche' }),
    ['Ø 80 cm rund', 'Ø 200 cm rund', '60 × 100 cm', '160 × 230 cm', '55 × 80 cm Fellform']);
  assert.deepEqual((await folge(labels, { handle: 'kinderteppiche' }))[0], '60 × 100 cm');
});

test('Filter: 160 × 230 cm steht nie hinter "Mehr anzeigen"', async () => {
  const quelle = read('snippets/list-filter.liquid');
  const anfang = quelle.indexOf('capture hidden_class');
  const regel = quelle.slice(anfang, quelle.indexOf('%}', anfang));
  const klasse = async (label, pos, param = 'filter.v.option.größe', stil = 'vertical') => (await engine.parseAndRender(
    `{% liquid\n${regel}\n%}{% if hidden_class %}{{ hidden_class }}{% endif %}`,
    { value: { label }, tp_wg_pos: pos, inital_visible_values: 10, render_show_more: true, filter: { param_name: param }, filter_style: stil },
  )).trim();
  assert.equal(await klasse('160 × 230 cm', 19), '');
  assert.equal(await klasse('160\u00a0×\u00a0230\u00a0cm', 19), '');
  assert.equal(await klasse('160 × 230 cm', 19, undefined, 'horizontal'), '');
  assert.equal(await klasse('160 × 220 cm', 18), 'hidden');
  assert.equal(await klasse('160 × 220 cm', 18, undefined, 'horizontal'), 'mobile:hidden');
  assert.equal(await klasse('80 × 150 cm', 7), '');
  assert.equal(await klasse('160 × 230 cm', 19, 'filter.v.m.custom.laeufermass'), 'hidden');
});

test('Filter: Werte mit geschuetzten Leerzeichen werden wie normale einsortiert', async () => {
  const nb = (t) => t.replaceAll(' ', '\u00a0');
  const labels = ['80 × 300 cm', nb('80 × 200 cm'), nb('Ø 150 cm rund'), 'Ø 35 cm rund', nb('170 × 240 cm'), '100 × 150 cm'];
  assert.deepEqual(await folge(labels), [nb('80 × 200 cm'), '80 × 300 cm', '100 × 150 cm', nb('170 × 240 cm'), 'Ø 35 cm rund', nb('Ø 150 cm rund')]);
});

test('Karte: Werte mit geschuetzten Leerzeichen zaehlen im Bereich', async () => {
  const text = await karte(['80\u00a0×\u00a0150 cm', '240\u00a0×\u00a0340 cm', '120 × 170 cm']);
  assert.equal(text, '3 Größen · 80 × 150 bis 240 × 340 cm');
});

test('Filter: Form steht in fester Folge Rechteckig, Läufer, Rund, Fellform', async () => {
  const filter = { param_name: 'filter.p.m.custom.form', values: [{ label: 'Rund' }, { label: 'Fellform' }, { label: 'Läufer' }, { label: 'Rechteckig' }] };
  const out = await engine.parseAndRender(read('snippets/tp-filter-folge.liquid'), { filter });
  assert.equal(out.trim(), '3;2;0;1;');
});

test('Filter: Laeufer-Masse stehen nach Breite, dann Laenge (nicht 100 vor 60)', async () => {
  const labels = ['100 × 200 cm', '60 × 100 cm', '60 × 110 cm', '80 × 120 cm', '80 × 150 cm', '80 × 250 cm', '80 × 300 cm'];
  const filter = { param_name: 'filter.v.m.custom.laeufermass', values: labels.map((label) => ({ label })) };
  const out = await engine.parseAndRender(read('snippets/tp-filter-folge.liquid'), { filter });
  const sortiert = out.split(';').filter((i) => i.trim()).map((i) => labels[Number(i)]);
  assert.deepEqual(sortiert, [...labels.slice(1), '100 × 200 cm']);
});

test('Filter: andere Filter behalten ihre Reihenfolge (leer)', async () => {
  const filter = { param_name: 'filter.p.m.custom.arten', values: [{ label: 'B' }, { label: 'A' }] };
  const out = await engine.parseAndRender(read('snippets/tp-filter-folge.liquid'), { filter });
  assert.equal(out.trim(), '');
});
