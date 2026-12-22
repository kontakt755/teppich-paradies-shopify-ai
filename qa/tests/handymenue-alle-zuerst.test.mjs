// Benutzer 22.12.2026: Unter "Teppich nach Maß" standen im Handy-Menue nur Marken und
// Arten; dass die Zeile selbst zu allen Teppichen fuehrt, war nicht zu sehen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const quelle = readFileSync(new URL('../../snippets/tp-drawer-liste.liquid', import.meta.url), 'utf8').replace(/\{%-? doc -?%\}[\s\S]*?\{%-? enddoc -?%\}/, '');
const engine = new Liquid({ templates: {
  'tp-menu-label': '{{ link.title }}', 'tp-menu-link-sichtbar': '', 'tp-menu-kurztext': '', 'tp-menu-bild': '', 'tp-produktzahl': '', 'tp-menu-gruppen': '', 'tp-drawer-zeile': '<li>{{ title }}</li>',
} });
const punkt = (title, url, links = [], n = 0) => ({ title, url, links, type: 'collection_link', object: { all_products_count: n } });

test('Handy-Menue: "Alle ..." steht als Erstes vor der Auswahl, mit Ziel und Anzahl', async () => {
  const parent_link = punkt('Teppiche', '/t', [
    punkt('Teppich nach Maß', '/mass', [punkt('Vorwerk', '/v'), punkt('Sisal & Kokos', '/s')], 296),
    punkt('Korkboden', '/kork', [punkt('Klick-Kork', '/k')], 5),
    punkt('Werkzeug', '/w', [], 3),
  ]);
  const html = await engine.parseAndRender(quelle, { parent_link });
  const links = [...html.matchAll(/class="tp-dn-wahl__link[^"]*" href="([^"]+)"[^>]*>\s*<span>([^<]+)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(links, [['/mass', 'Alle Teppiche nach Maß'], ['/v', 'Vorwerk'], ['/s', 'Sisal & Kokos'], ['/kork', 'Alle Korkböden'], ['/k', 'Klick-Kork']]);
  assert.match(html, />296<span/);
});
