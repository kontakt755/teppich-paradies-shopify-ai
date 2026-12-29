// Größenfilter und Lager (Fund 2026-12-29): /collections/teppiche-standardgroessen zeigte in
// 200 × 290 cm 309 Teppiche, lieferbar waren 221. Mit der ersten Größe wird "Auf Lager" mit
// angehakt, eine Abwahl durch den Kunden bleibt bestehen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../assets/facets.js', import.meta.url), 'utf8');
const helper = source.slice(source.indexOf('function tpLagerMitsetzen('), source.indexOf('function restoreFilterDialogFocus('));
const context = vm.createContext({ URLSearchParams });
vm.runInContext(`${helper}\nglobalThis.setzen = tpLagerMitsetzen;`, context);

const GROESSE = 'filter.v.option.größe';
const LAGER = 'filter.v.availability';
const feld = (name, value, checked = false, disabled = false) => ({ name, value, checked, disabled });
// Nur die drei Selektorformen, die der Helfer braucht.
const formular = (...felder) => ({
  querySelector(sel) {
    const name = sel.match(/name="([^"]+)"/)[1];
    const value = sel.match(/value="([^"]+)"/)?.[1];
    return felder.find((f) => f.name === name && (value === undefined || f.value === value) &&
      (!sel.includes(':checked') || f.checked) && (!sel.includes(':not(:disabled)') || !f.disabled)) ?? null;
  },
});
const lauf = (search, ...felder) => { context.setzen(formular(...felder), search); return felder.find((f) => f.name === LAGER && f.value === '1')?.checked; };

test('erste Größe: "Auf Lager" wird mit angehakt, auch beim Läufermaß', () => {
  assert.equal(lauf('', feld(GROESSE, '200 × 290 cm', true), feld(LAGER, '1'), feld(LAGER, '0')), true);
  assert.equal(lauf('?sort_by=manual', feld('filter.v.m.custom.laeufermass', '80 × 150 cm', true), feld(LAGER, '1')), true);
});

test('abgewählt bleibt abgewählt, auch bei einer weiteren Größe', () => {
  const vorher = `?${new URLSearchParams([[GROESSE, '200 × 290 cm'], [LAGER, '1']])}`;
  assert.equal(lauf(vorher, feld(GROESSE, '200 × 290 cm', true), feld(LAGER, '1')), false);
  assert.equal(lauf('?filter.v.option.gr%C3%B6%C3%9Fe=a', feld(GROESSE, 'a', true), feld(GROESSE, 'b', true), feld(LAGER, '1')), false);
});

test('ohne Größe, ohne Lagerfilter oder mit eigener Wahl ändert sich nichts', () => {
  assert.equal(lauf('', feld('filter.v.m.custom.rollenbreite', '4', true), feld(LAGER, '1')), false);
  assert.equal(lauf('', feld(GROESSE, 'a', true)), undefined);
  assert.equal(lauf('', feld(GROESSE, 'a', true), feld(LAGER, '1', false, true)), false);
  assert.equal(lauf('', feld(GROESSE, 'a', true), feld(LAGER, '1'), feld(LAGER, '0', true)), false);
});

test('Format-Seite 200 × 300: der Link auf 200 × 290 zeigt nur Lieferbares', () => {
  const seite = readFileSync(new URL('../../sections/tp-format-seite.liquid', import.meta.url), 'utf8');
  assert.match(seite, /'200 × 290 cm' \| url_encode }}&amp;filter\.v\.availability=1"/);
});
