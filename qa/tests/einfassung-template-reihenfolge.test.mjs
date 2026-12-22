// templates/product.einfassung.json ist die gemeinsame Vorlage aller Teppiche nach Mass.
// Der Theme-Editor ist nur eine Oberflaeche ueber diese Datei - die Reihenfolge der Bloecke
// ist deshalb testbar:
//  - Kaufweg (Inhaber 2026-12-04, "zu viel davor bevor es zum Warenkorb kommt"): Zwischen
//    Farbwahl und Konfigurator steht nichts, was nicht zum Kauf noetig ist. Muster-Aufruf,
//    Preisbeispiele und Bewertungsbeleg folgen hinter dem Kaufknopf; am Handy bleibt der
//    Muster-Knopf in der Kaufleiste.
//  - Die technischen Daten stehen in einer Akkordeonzeile "Technische Daten" wie auf der
//    Meterware-Seite, vor dem Beschreibungstext, und nicht mehr unsichtbar am Seitenende.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const roh = readFileSync(path.join(root, 'templates/product.einfassung.json'), 'utf8');
const doc = JSON.parse(roh.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
const details = doc.sections.main.blocks['product-details'];
const order = details.block_order;
const typ = (id) => details.blocks[id]?.type;
const index = (t) => order.findIndex((id) => typ(id) === t);
const konfiguratorBlock = details.blocks[order[index('tp-einfass-konfigurator')]];

test('jede Blockreferenz in block_order hat einen Block und umgekehrt', () => {
  assert.deepEqual([...order].sort(), Object.keys(details.blocks).sort());
});

test('Kaufweg: zwischen Farbwahl und Konfigurator nur Farbanzeige und Struktur, Muster und Bewertung dahinter', () => {
  const farbwahl = index('color-swatch-picker');
  const konfigurator = index('tp-einfass-konfigurator');
  assert.ok(farbwahl >= 0 && konfigurator >= 0 && index('buy-buttons') >= 0, 'Block fehlt');
  const dazwischen = order.slice(farbwahl + 1, konfigurator).map(typ);
  assert.deepEqual(dazwischen, ['tp-farbanzeige', 'tp-teppich-struktur'], 'vor dem Konfigurator steht nur, was zur Auswahl gehoert');
  // Muster und Bewertung haengen fest im Konfigurator, direkt unter dem Kaufknopf (2026-12-22).
  assert.equal(index('tp-muster-cta'), -1);
  assert.equal(index('tp-bewertungsbeleg'), -1);
  assert.equal(konfiguratorBlock.blocks['kaufweg-muster'].type, 'tp-muster-cta');
  assert.equal(konfiguratorBlock.blocks['kaufweg-bewertung'].type, 'tp-bewertungsbeleg');
  for (const id of ['kaufweg-muster', 'kaufweg-bewertung']) assert.equal(konfiguratorBlock.blocks[id].static, true, `${id} ist statisch`);
  const quelle = readFileSync(path.join(root, 'blocks/tp-einfass-konfigurator.liquid'), 'utf8');
  const kauf = quelle.indexOf('data-cta-hinweis');
  const fuss = quelle.indexOf('data-kaufweg-fuss>{{ tp_ek_fuss }}');
  const ohneRechner = quelle.indexOf('{%- elsif tp_ek_fuss != blank -%}');
  const muster = quelle.indexOf("content_for 'block', type: 'tp-muster-cta', id: 'kaufweg-muster'");
  const bewertung = quelle.indexOf("content_for 'block', type: 'tp-bewertungsbeleg', id: 'kaufweg-bewertung'");
  const vertrauen = quelle.indexOf("render 'tp-mass-vertrauen'");
  assert.ok(muster > 0 && muster < bewertung && bewertung < vertrauen, 'Reihenfolge Muster, Bewertung, Haekchen');
  assert.ok(kauf > 0 && kauf < fuss, 'Der Fuss steht unter dem Kaufknopf');
  // closest.product liefert in diesem Block kein template_suffix: der Fuss waere ueberall leer.
  assert.match(quelle, /\{%- if product\.template_suffix == 'einfassung' -%\}\s*\{%- capture tp_ek_fuss -%\}/);
  // Laesst sich der Artikel nicht konfigurieren, bleiben Muster und Beratung trotzdem stehen.
  assert.ok(ohneRechner > fuss);
  assert.match(quelle.slice(ohneRechner + 40, ohneRechner + 200), /{{ tp_ek_fuss }}/);
});

test('Muster-Aufruf behaelt seine Einstellungen (nur die Position aendert sich)', () => {
  assert.deepEqual(konfiguratorBlock.blocks['kaufweg-muster'].settings, {
    label: 'Kostenloses Muster anfragen',
    hinweis: 'Bis zu zwei Muster je Bestellung kostenlos, versandkostenfrei',
  });
});

test('Technische Daten: Tabelle liegt in der Akkordeonzeile, vor dem Beschreibungstext', () => {
  const akkordeon = order.find((id) => typ(id) === 'accordion');
  assert.ok(akkordeon, 'Akkordeon fehlt');
  const zeile = details.blocks[akkordeon].blocks[details.blocks[akkordeon].block_order[0]];
  assert.equal(zeile.type, '_accordion-row');
  assert.equal(zeile.settings.heading, 'Technische Daten');
  assert.deepEqual(zeile.block_order.map((id) => zeile.blocks[id].type), ['tp-produktinfo-tabelle']);
  // Die Tabelle steht nicht zusaetzlich noch einmal lose im Detailbereich.
  assert.equal(order.filter((id) => typ(id) === 'tp-produktinfo-tabelle').length, 0);
  const beschreibung = order.findIndex((id) => typ(id) === 'text' && String(details.blocks[id].settings.text).includes('closest.product.description'));
  assert.ok(beschreibung > order.indexOf(akkordeon), 'Technische Daten gehoeren vor den Beschreibungstext');
});

test('Block-IDs sind im ganzen Template eindeutig', () => {
  const ids = [];
  const sammeln = (knoten) => {
    for (const [id, b] of Object.entries(knoten ?? {})) {
      ids.push(id);
      sammeln(b.blocks);
    }
  };
  for (const s of Object.values(doc.sections)) sammeln(s.blocks);
  assert.equal(new Set(ids).size, ids.length, 'doppelte Block-ID');
});

test('alle verwendeten eigenen Block-Typen existieren als Datei', () => {
  const typen = new Set();
  const sammeln = (knoten) => {
    for (const b of Object.values(knoten ?? {})) {
      if (/^tp-/.test(b.type)) typen.add(b.type);
      sammeln(b.blocks);
    }
  };
  for (const s of Object.values(doc.sections)) sammeln(s.blocks);
  for (const t of typen) assert.ok(existsSync(path.join(root, 'blocks', `${t}.liquid`)), `blocks/${t}.liquid fehlt`);
});
