import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Liquid } from 'liquidjs';
import { umbauen } from '../../scripts/menue-umbau.mjs';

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
  assert.match(s, /render 'tp-menu-gruppen', parent_link: parent_link, variant: 'drawer', marken_felder: true/);
});

// Benutzer 2026-12-23: im Menue Teppiche zuerst die Arten, Marken und Angebote zuletzt.
test('Menueplan Teppiche: Arten unter "Teppich nach Maß", dann Farbe, Raum, Marken; Premium nach unten', () => {
  const lade = (datei) => JSON.parse(readFileSync(path.join(root, datei), 'utf8'));
  const neu = umbauen(lade('docs/weiterentwicklung/sicherung/2026-12-23-hauptmenue.json'), lade('domains/shopify/menue-teppiche-reihenfolge-2026-12.json'));
  const teppiche = neu.items.find((i) => i.title === 'Teppiche').items;
  const titel = (t) => teppiche.find((i) => i.title === t).items.map((i) => i.title);
  assert.deepEqual(teppiche.map((i) => i.title), ['Teppich nach Maß', 'Farbe', 'Raum', 'Marken & Angebote', 'Teppiche in Standardgrößen', 'Läufer nach Maß', 'Premium-Teppiche', 'Alle Teppiche']);
  assert.deepEqual(titel('Teppich nach Maß'), ['Hochflor', 'Velours', 'Schlinge', 'Kurzflor', 'Wolle', 'Sisal & Kokos']);
  assert.deepEqual(titel('Marken & Angebote'), ['Vorwerk', 'JAB Anstoetz', 'Designteppiche', 'Sonderposten']);
});

test('Handy: Ueberschrift "Art" nur im Bereich mit Filterspalten, Marken als Felder statt Chips', async () => {
  const ohneDoc = (datei) => lies(datei).replace(/\{%-? doc -?%\}[\s\S]*?\{%-? enddoc -?%\}/, '');
  const leer = Object.fromEntries(['tp-menu-link-sichtbar', 'tp-menu-kurztext', 'tp-menu-bild', 'tp-produktzahl', 'tp-drawer-zeile'].map((n) => [n, '']));
  const engine = new Liquid({ templates: { ...leer, 'tp-menu-label': '{{ link.title }}', 'tp-menu-gruppen': ohneDoc('tp-menu-gruppen.liquid') } });
  const punkt = (title, url, links = []) => ({ title, url, links });
  const html = await engine.parseAndRender(ohneDoc('tp-drawer-liste.liquid'), { parent_link: punkt('Teppiche', '/t', [
    punkt('Teppich nach Maß', '/mass', [punkt('Hochflor', '/h'), punkt('Velours', '/v')]),
    punkt('Farbe', '#', [punkt('Grau', '/g')]),
    punkt('Marken & Angebote', '#', [punkt('Vorwerk', '/vw')]),
    punkt('Läufer nach Maß', '/l', [punkt('Kokosläufer', '/k')]),
  ]) });
  assert.equal((html.match(/>Art</g) || []).length, 1);
  const folge = ['Alle Teppiche nach Maß', '>Art<', 'Hochflor', 'Farbe', 'Marken &', 'Alle Läufer nach Maß'].map((t) => html.indexOf(t));
  assert.deepEqual(folge, [...folge].sort((a, b) => a - b));
  assert.ok(folge[0] > 0);
  assert.match(html, /class="tp-dn-wahl__link" href="\/vw"/);
  assert.match(html, /class="tp-nav-chip" href="\/g"/);
});
