// Teppich nach Mass im Warenkorb kompakt (Inhaber 2026-12-04): eine Zeile je Teppich
// mit einem Gesamtpreis. snippets/tp-cart-mass-kompakt entscheidet, welche Zeile
// Hauptzeile ist, welche Servicezeile mitlaeuft, und rechnet die Gruppensumme.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const quelle = readFileSync(path.join(root, 'snippets/tp-cart-mass-kompakt.liquid'), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid();

const teppich = (gruppe, o = {}) => ({
  key: 't' + gruppe, final_line_price: o.final ?? 24600, original_line_price: o.original ?? 30000,
  properties: { _Gruppe: gruppe, 'Maße': o.masse ?? '200 × 300 cm' },
  product: { type: 'Teppich nach Maß', metafields: { custom: { preis_pro_001_qm: { value: true } }, service: { einfassung: { value: 'Ketteln' } } } },
});
const service = (gruppe, o = {}) => ({
  key: 's' + gruppe + (o.nr ?? ''), final_line_price: o.final ?? 19000, original_line_price: o.original ?? 19000,
  properties: gruppe ? { _Gruppe: gruppe, 'Kante umlaufend': '10,00 m' } : {},
  product: { type: 'Service', metafields: { custom: {}, service: {} } },
});
const rollenware = (gruppe) => ({
  key: 'r' + gruppe, final_line_price: 5000, original_line_price: 5000,
  properties: { _Gruppe: gruppe, 'Gewünschte Länge': '350 cm' },
  product: { type: 'Teppichboden', metafields: { custom: { preis_pro_001_qm: { value: true } }, service: {} } },
});
const lauf = (line_item, items, teil) => engine.parseAndRender(quelle, { line_item, cart: { items }, teil }).then((s) => s.trim());

test('Hauptzeile und ihre Servicezeilen werden erkannt', async () => {
  const t = teppich('A'); const s = service('A'); const items = [t, s];
  assert.equal(await lauf(t, items, 'art'), 'haupt');
  assert.equal(await lauf(s, items, 'art'), 'service');
});

test('Gruppensumme: Flaeche plus Servicezeilen derselben Gruppe, nach und vor Rabatt', async () => {
  const t = teppich('A'); const items = [t, service('A'), service('A', { nr: 2, final: 1499, original: 1499 }), teppich('B'), service('B', { final: 5000, original: 5000 })];
  assert.equal(await lauf(t, items, 'summe'), `${24600 + 19000 + 1499}|${30000 + 19000 + 1499}`);
});

test('Nicht kompakt: Waise, Service anderer Gruppen, Rollenware, Zeilen ohne Gruppe oder Mass', async () => {
  const waise = service('X');
  assert.equal(await lauf(waise, [waise, teppich('A')], 'art'), '');
  const r = rollenware('R'); const leiste = service('R');
  assert.equal(await lauf(r, [r, leiste], 'art'), '');
  assert.equal(await lauf(leiste, [r, leiste], 'art'), '');
  const ohneGruppe = service('');
  assert.equal(await lauf(ohneGruppe, [ohneGruppe, teppich('A')], 'art'), '');
  const ohneMass = teppich('A', { masse: '' });
  assert.equal(await lauf(ohneMass, [ohneMass], 'art'), '');
  assert.equal(await lauf(service('A'), [ohneMass, service('A')], 'summe'), '');
});

// Codex-Review PR 2591: Das Zuschnitt-Bundle hat keinen Produkttyp - erkannt wird es an "Zu Teppich".
test('Zuschnitt-Bundle ohne Produkttyp zaehlt zur Gruppe und zur Summe', async () => {
  const t = teppich('A');
  const bundle = { key: 'zA', final_line_price: 57, original_line_price: 57,
    properties: { _Gruppe: 'A', 'Zu Teppich': 'Beispiel', Rollenzuschnitt: '350 cm' }, product: { type: '', metafields: { custom: {}, service: {} } } };
  const items = [t, service('A'), bundle];
  assert.equal(await lauf(bundle, items, 'art'), 'service');
  assert.equal(await lauf(t, items, 'summe'), `${24600 + 19000 + 57}|${30000 + 19000 + 57}`);
});

// Shop Next Level, Paket 8: Die Groesse steht in der Mengenspalte der Hauptzeile.
test('Masse: nur die Hauptzeile gibt ihre gespeicherten Fertigmasse aus', async () => {
  const t = teppich('A', { masse: '160 × 230 cm' }); const s = service('A'); const items = [t, s];
  assert.equal(await lauf(t, items, 'masse'), '160 × 230 cm');
  assert.equal(await lauf(s, items, 'masse'), '');
  const r = rollenware('R');
  assert.equal(await lauf(r, [r], 'masse'), '');
});
