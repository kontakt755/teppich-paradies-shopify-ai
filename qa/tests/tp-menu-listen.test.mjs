import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Benutzer 2026-12-22: Teppiche im Menue mit Filterspalten (Farbe, Raum, Flor).
// Die Unterpunkte der Arten (Vorwerk, Kinderteppiche ...) muessen dabei erhalten bleiben.
const root = path.resolve(import.meta.dirname, '..', '..');
const lies = (datei) => readFileSync(path.join(root, 'snippets', datei), 'utf8');

test('Desktop: Arten mit Unterpunkten plus Filterspalten nutzen die Listenansicht', () => {
  const s = lies('mega-menu-list.liquid');
  assert.match(s, /if tp_spalten_nav != blank and tp_sp_unter\s+assign tp_spalten_nav = 'tp-menu-listen'/);
  assert.match(s, /render 'tp-menu-listen'/);
  const listen = lies('tp-menu-listen.liquid');
  assert.match(listen, /render 'tp-menu-gruppen'/);
  assert.match(listen, /tp-ml__unter[\s\S]*for l in c\.links/, 'Unterpunkte der weiteren Arten stehen im Menue');
});

test('Handy: Teppiche behaelt die Liste, die Filter stehen als Chips darin, "#" ist keine Zeile', () => {
  assert.match(lies('tp-drawer-nav.liquid'), /if tp_dn_gruppen and tp_dn_unter\s+assign tp_dn_kind = 'liste'/);
  const s = lies('tp-drawer-liste.liquid');
  assert.match(s, /or c\.url == '#'/);
  assert.match(s, /render 'tp-menu-gruppen', parent_link: parent_link, variant: 'drawer'/);
});
