// Kleine Funde aus der Shop-Pruefung 30.11./01.12. (Werkbank w-526).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (datei) => lies(datei).replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const require = createRequire(import.meta.url);
require('../../assets/tp-masstepich-rechnung.js');
require('../../assets/tp-rollware-art.js');
const M = globalThis.TPMass;
const A = globalThis.TPRollwareArt;
const az = await import(
  `data:text/javascript;base64,${Buffer.from(lies('assets/tp-cart-artikelzahl.js')).toString('base64')}`
);

// --- Punkt 3: ein Teppich ist ein Artikel ----------------------------------
const zeile = (properties = {}) => ({ quantity: 1, properties });
const teppich = (g) => [
  zeile({ _Gruppe: g, Maße: '200 × 300 cm' }),
  zeile({ _Gruppe: g, 'Zu Teppich': 'Eiger', 'Kante umlaufend': '10,00 m' }),
  zeile({ _Gruppe: g, 'Zu Teppich': 'Eiger', Rollenzuschnitt: '300 cm' }),
];
const faelle = [
  ['Teppich mit Kettel und Zuschnitt', teppich('K1'), 1],
  ['zwei konfigurierte Teppiche', [...teppich('K1'), ...teppich('K2')], 2],
  ['Teppichboden mit Fussleiste bleibt zwei', [zeile({ _Gruppe: 'R1' }), zeile({ _Gruppe: 'R1', 'Zu Teppichboden': 'Eiger', Länge: '10 m' })], 2],
  ['Service ohne Teppich wird gezaehlt', [zeile({ _Gruppe: 'K1', 'Zu Teppich': 'Eiger' })], 1],
  ['Zeilen ohne Gruppe', [zeile(), zeile({ 'Zu Teppich': 'Eiger' })], 2],
  ['leerer Warenkorb', [], 0],
];

test('Artikelzahl: Server und Browser zaehlen Bestandteile eines Teppichs nicht mit', async () => {
  const engine = new Liquid();
  const quelle = ohneDoc('snippets/tp-cart-artikelzahl.liquid');
  for (const [name, items, soll] of faelle) {
    const liquid = (await engine.parseAndRender(quelle, { cart: { items } })).trim();
    assert.equal(liquid, String(soll), `Liquid: ${name}`);
    assert.equal(az.artikelzahlAusEreignis({ resource: { item_count: 9, items } }), soll, `JS: ${name}`);
  }
});

test('Artikelzahl: Zeile ohne Properties (null aus /cart.js) zaehlt', () => {
  assert.equal(az.artikelzahlAusEreignis({ resource: { item_count: 1, items: [{ properties: null }] } }), 1);
});

test('Zuschnittzeile zeigt keine Bundle-Bestandteile (Lagerbuchung "× 12")', async () => {
  const engine = new Liquid();
  const render = (properties) => engine.parseAndRender(ohneDoc('snippets/tp-cart-bundle-teile.liquid'), {
    line_item: { properties, item_components: [{ title: 'Restposten, 400 cm', quantity: 12 }] },
  });
  assert.equal((await render({ Rollenzuschnitt: '300 cm' })).trim(), '');
  assert.match(await render({}), /Restposten, 400 cm\s*<span> × 12<\/span>/);
  assert.match(lies('snippets/cart-products.liquid'), /render 'tp-cart-bundle-teile', line_item: item/);
  // Festpreis-Teppich von der Restrolle: der Bestandteil ist ebenso nur die Lagerbuchung.
  const fest = await engine.parseAndRender(ohneDoc('snippets/tp-cart-bundle-teile.liquid'), {
    line_item: { properties: {}, product: { tags: ['tp-festpreis', 'tp-rollen-festpreis'] }, item_components: [{ title: 'Restposten, 400 cm', quantity: 4 }] },
  });
  assert.equal(fest.trim(), '');
});

// --- Punkt 6: Hinweis zum Masstausch ---------------------------------------
const pruefe = (w, l, extra = {}) => M.pruefeMasse({ form: 'rechteck', w, l, maxW: 400, maxL: 1000, richtung: 'laengs', ...extra });

test('Einfass-Konfigurator: zu breit, andersherum moeglich - Hinweis nennt die getauschten Masse', () => {
  const f = pruefe(500, 300).join(' ');
  assert.match(f, /Breite höchstens 400 cm quer zur Rolle\./);
  assert.match(f, /Andersherum passt es: Breite 300 cm, Länge 500 cm\./);
});

test('Einfass-Konfigurator: kein Hinweis, wenn auch getauscht nicht passt', () => {
  assert.doesNotMatch(pruefe(500, 450).join(' '), /Andersherum/);
  assert.doesNotMatch(pruefe(500, 300, { maxL: 450 }).join(' '), /Andersherum/);
  assert.doesNotMatch(pruefe(500, 40).join(' '), /Andersherum/);
  assert.deepEqual(pruefe(300, 500), []);
});

test('Raummass im Rollenrechner: derselbe Hinweis', () => {
  // (Breite, Laenge, kleinste Breite, groesste Breite, kleinste Laenge, groesste Laenge)
  assert.equal(A.tauschHinweis(500, 300, 50, 400, 100, 1000), 'Andersherum passt es: Breite 300 cm, Länge 500 cm. Bitte prüfen, ob die Florrichtung so passt.');
  assert.equal(A.tauschHinweis(500, 450, 50, 400, 100, 1000), '');
  assert.equal(A.tauschHinweis(500, 300, 50, 400, 100, 450), '');
  assert.equal(A.tauschHinweis(500, 40, 50, 400, 100, 1000), '');
  assert.equal(A.tauschHinweis(300, 500, 50, 400, 100, 1000), '');
  assert.equal(A.tauschHinweis(500, 0, 50, 400, 100, 1000), '');
  assert.match((lies('blocks/tp-rollware-rechner.liquid') + '\n' + lies('assets/tp-rollware-rechner.js')), /ART\.tauschHinweis\(/);
});

// --- Punkt 4: nur eine Ueberschrift "Haeufige Fragen" ------------------------
const vorlage = (datei) => JSON.parse(lies(datei).replace(/^\s*\/\*[\s\S]*?\*\//, ''));

test('Kategorien mit FAQ im Kategorietext setzen keine zweite FAQ-Ueberschrift', () => {
  const betroffen = [];
  for (const name of readdirSync(path.join(root, 'templates'))) {
    if (!/^collection\..*\.json$/.test(name)) continue;
    const t = vorlage(`templates/${name}`);
    const aktive = t.order.map((k) => t.sections[k]).filter((s) => !s.disabled);
    const text = aktive.some((s) => JSON.stringify(s).includes('"tp-kategorie-text"'));
    for (const s of aktive) {
      if (!text || s.type !== 'tp-boden-kategorie-ratgeber') continue;
      if (!Object.values(s.blocks ?? {}).some((b) => b.type === 'faq')) continue;
      betroffen.push(name);
      assert.equal(s.settings.faq_heading, '', `${name}: zweite Ueberschrift "Häufige Fragen"`);
    }
  }
  assert.deepEqual(betroffen.sort(), ['collection.kork.json', 'collection.laminat.json', 'collection.linoleumboden.json', 'collection.parkett.json', 'collection.vinylboden-fischgraet.json']);
  assert.match(lies('sections/tp-boden-kategorie-ratgeber.liquid'), /{%- if section\.settings\.faq_heading != blank -%}\s*<h3>/);
});
