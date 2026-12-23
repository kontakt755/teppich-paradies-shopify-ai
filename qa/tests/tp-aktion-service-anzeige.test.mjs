// Issue 2656: Die Anzeige (ab-Preis auf Karte/Produktseite, Preisbeispiele der
// Masslisten) rechnet Kettelservice und Wunschmass-Pauschale mit derselben Regel wie
// Konfigurator und Masslistenrechner (Satz = Maximum aus zentralem Servicesatz und
// dem Satz der Teppich-Aktion, sofern deren Rabatt die Servicezeilen trifft; Abzug je
// Einheit auf den Cent abgerundet). Die Tests rendern die echten Snippets mit
// LiquidJS und vergleichen mit von Hand vorgerechneten Cent-Betraegen.
//
// Gemeinsames Beispiel (80 x 150 cm = 120 Einheiten, Variantenpreis 50 ct je 0,01 m2,
// kein Mindestpreis):
//   Material 120 x 50 = 6000 ct
//   Art Fertig:  Pauschale 1499 ct              -> voll 7499 ct
//   Art Ketteln: 460 Einheiten x 19 ct = 8740 ct -> voll 14740 ct
//
// Aktion A (Teppich liegt in ihrer Kollektion): 191 Promille, service_rabattiert
//   Material  je Einheit floor(50 x 191 / 1000) = 9      x 120 = 1080
//   Pauschale floor(1499 x 191 / 1000) = 286
//   Kettel    je Einheit floor(19 x 191 / 1000) = 3      x 460 = 1380
// Aktion B (Teppich liegt NICHT in der Kollektion): 191 Promille, service_rabattiert
//   trifft nur die Servicezeilen: Pauschale 286, Kettel 1380, Material 0
// Aktion C (Teppich liegt drin): 100 Promille, service_rabattiert
//   Material je Einheit floor(50 x 100 / 1000) = 5 x 120 = 600; Service 100 Promille
//   (Pauschale 149, Kettel 1,9 -> 1 x 460 = 460)
//
// Erwartung (alt = voller Preis, steht als Streichpreis):
//   (a) keine Aktion                     Fertig 7499           Ketteln 14740
//   (b) nur A (Produkt-Aktion)           7499 - 1080 - 286 = 6133   14740 - 1080 - 1380 = 12280
//   (c) nur B (Produkt ausserhalb)       7499 - 286 = 7213          14740 - 1380 = 13360
//   (d) C am Produkt, B zentral hoeher   7499 - 600 - 286 = 6613    14740 - 600 - 1380 = 12760
//       (Service nimmt das Maximum 191 aus B, Material bleibt bei C mit 100)
//   (e) A (191) am Produkt, B (100) zentral niedriger: Maximum 191, wie (b)
//   (f) Produkt-Aktion ohne service_rabattiert: nur Material (6419 bzw. 13660), kein Service
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ohneDoc = (datei) => readFileSync(path.join(root, datei), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const M = globalThis.TPMass;

const SNIPPETS = ['tp-teppich-qualitaet', 'tp-teppich-max-breite', 'tp-aktion-aktiv', 'tp-rabatt-sichtbar',
  'tp-aktion-laufend', 'tp-aktion-service', 'tp-aktion-service-satz', 'tp-ist-sonderposten',
  'tp-sonderposten-preisbeleg', 'tp-restrolle-freigegeben', 'tp-mass-lieferzeit', 'tp-mass-formen'];
const engine = new Liquid({ templates: { ...Object.fromEntries(SNIPPETS.map((s) => [s, ohneDoc(`snippets/${s}.liquid`)])), 'tp-lieferpause': '' } });
engine.registerFilter('asset_url', (a) => '/assets/' + a);
engine.registerFilter('divided_by', (a, b) => Math.floor(Number(a) / Number(b)));
engine.registerFilter('money', (c) => (Number(c) / 100).toFixed(2).replace('.', ',') + ' €');
engine.registerFilter('money_without_currency', (c) => (Number(c) / 100).toFixed(2).replace('.', ','));
engine.registerFilter('money_without_trailing_zeros', (c) =>
  ((Number(c) / 100).toFixed(2).replace('.', ',') + ' €').replace(',00 €', ' €'));

const abPreis = ohneDoc('snippets/tp-teppich-ab-preis.liquid');
const massBeispiel = ohneDoc('snippets/tp-mass-beispiel.liquid');

const KOLL_DRIN = { id: 7 };
const KOLL_DRAUSSEN = { id: 8 };
const aktion = (kollektion, promille, felder = {}) => ({
  aktiv: { value: true }, start: { value: '2000-01-01' }, ende: { value: '2999-12-31' },
  prozent: { value: Math.floor(promille / 10) }, kollektion: { value: kollektion },
  abrechnung_promille: { value: promille }, service_rabattiert: { value: true }, ...felder,
});
const globals = (aktionen) => ({ globals: { shop: { metaobjects: { tp_aktion: { values: aktionen } } } } });

const shopProdukte = {
  kettelservice: { selected_or_first_available_variant: { available: true, price: 19 } },
  'wunschmass-pauschale': { selected_or_first_available_variant: { available: true, price: 1499 } },
};

function produkt(art) {
  const v = { price: 50, available: true, option1: 'Sand', metafields: { service: { einfassen: { value: 'Verfügbar' } } } };
  return {
    type: 'Teppich nach Maß', tags: [], collections: [KOLL_DRIN], variants: [v],
    price_min: 50, price_max: 50,
    metafields: {
      custom: { preis_pro_001_qm: { value: true } },
      service: { einfassung: { value: art }, max_breite_cm: { value: 400 }, max_laenge_cm: { value: 600 } },
      aktion: {},
    },
  };
}

const cent = (h, attr) => { const m = h.match(new RegExp(attr + '="(\\d+)"')); return m ? Number(m[1]) : null; };
async function ab(art, aktionen) {
  const p = produkt(art);
  const h = await engine.parseAndRender(abPreis, { product: p, all_products: shopProdukte, variant: null, kopf: false }, globals(aktionen));
  return { cent: cent(h, 'data-tp-ab-cent'), alt: cent(h, 'data-tp-ab-alt-cent') };
}
async function beispiel(art, aktionen) {
  const p = produkt(art);
  const out = (await engine.parseAndRender(massBeispiel,
    { product: p, variant: p.variants[0], all_products: shopProdukte, groessen: '80x150', zentral: true, aktion: 'nein' }, globals(aktionen))).trim();
  const t = out.split('|').map(Number);
  return { cent: t[2], alt: t[3] };
}

const FAELLE = [
  ['Fertig', 'a) keine Aktion', [], 7499, 0],
  ['Fertig', 'b) Produkt-Aktion A trifft Service', [aktion(KOLL_DRIN, 191)], 6133, 7499],
  ['Fertig', 'c) nur zentrale Service-Aktion B, Produkt ausserhalb', [aktion(KOLL_DRAUSSEN, 191)], 7213, 7499],
  ['Fertig', 'd) C am Produkt, B zentral hoeher', [aktion(KOLL_DRIN, 100), aktion(KOLL_DRAUSSEN, 191)], 6613, 7499],
  ['Fertig', 'e) A am Produkt hoeher als zentrale B', [aktion(KOLL_DRIN, 191), aktion(KOLL_DRAUSSEN, 100)], 6133, 7499],
  ['Fertig', 'f) Produkt-Aktion trifft Service nicht (kein service_rabattiert)',
    [aktion(KOLL_DRIN, 191, { service_rabattiert: { value: false } })], 7499 - 1080, 7499],
  ['Ketteln', 'a) keine Aktion', [], 14740, 0],
  ['Ketteln', 'b) Produkt-Aktion A trifft Service', [aktion(KOLL_DRIN, 191)], 12280, 14740],
  ['Ketteln', 'c) nur zentrale Service-Aktion B, Produkt ausserhalb', [aktion(KOLL_DRAUSSEN, 191)], 13360, 14740],
  ['Ketteln', 'd) C am Produkt, B zentral hoeher', [aktion(KOLL_DRIN, 100), aktion(KOLL_DRAUSSEN, 191)], 12760, 14740],
];

for (const [art, name, aktionen, erwartetCent, erwartetAlt] of FAELLE) {
  test(`ab-Preis ${art}: ${name}`, async () => {
    const r = await ab(art, aktionen);
    assert.equal(r.cent, erwartetCent);
    assert.equal(r.alt ?? 0, erwartetAlt);
  });
  test(`Preisbeispiel (mass-beispiel, zentral) ${art}: ${name}`, async () => {
    const r = await beispiel(art, aktionen);
    assert.equal(r.cent, erwartetCent);
    assert.equal(r.alt ?? 0, erwartetAlt);
  });
}

test('Anzeige entspricht dem Rechenkern (aktionAbzugCent) fuer Fall d) Ketteln', async () => {
  const r = M.rechnung({ form: 'rechteck', w: 80, l: 150, preisCent: 50, mindestCent: 0, kettelCent: 19 });
  assert.equal(r.summeCent, 14740);
  const abzug = M.aktionAbzugCent({ menge: r.menge, preisCent: 50, promille: 100, service: false })
    + M.aktionAbzugCent({ menge: 0, preisCent: 0, kanteEinheiten: r.kanteEinheiten, kettelCent: 19, promille: 191, service: true });
  assert.equal(14740 - abzug, 12760);
});

test('Servicesatz-Snippet: Maximum, Parameter spart den Lauf ueber die Aktionen', async () => {
  const satz = async (zentral, extra = {}, aktionen = []) =>
    Number((await engine.parseAndRender(ohneDoc('snippets/tp-aktion-service-satz.liquid'), { zentral, ...extra }, globals(aktionen))).trim());
  assert.equal(await satz('', {}, []), 0);
  assert.equal(await satz('', {}, [aktion(KOLL_DRAUSSEN, 191)]), 191);
  assert.equal(await satz('10|2999-12-31|100|ja', {}, [aktion(KOLL_DRAUSSEN, 191)]), 191);
  assert.equal(await satz('19|2999-12-31|191|ja', {}, [aktion(KOLL_DRAUSSEN, 100)]), 191);
  assert.equal(await satz('19|2999-12-31|191|', {}, [aktion(KOLL_DRAUSSEN, 100)]), 100, 'Aktion trifft Service nicht');
  // Uebergebener Satz: die Aktionen werden nicht noch einmal gelesen.
  assert.equal(await satz('', { service_promille: 150 }, [aktion(KOLL_DRAUSSEN, 191)]), 150);
  assert.equal(await satz('', { service_promille: 0 }, [aktion(KOLL_DRAUSSEN, 191)]), 0);
  // Ab 100 % kein Abzug (wie aktionAbzugCent).
  assert.equal(await satz('', { service_promille: 1000 }), 0);
});

test('Konfigurator-Kanten-Kacheln: Servicesatz wie beim Endpreis', () => {
  const js = readFileSync(path.join(root, 'assets/tp-einfass-konfigurator.js'), 'utf8');
  assert.match(js, /var kachelServicePromille = Math\.max\(servicePromille, parseInt\(k\.aktion_service_promille, 10\) \|\| 0\);/);
  assert.match(js, /promille: kachelServicePromille, service: true/);
  const kanten = readFileSync(path.join(root, 'snippets/tp-einfass-kanten.liquid'), 'utf8');
  assert.match(kanten, /"aktion_service_promille": \{\{ tk_service_promille \}\}/);
});

// Kachel "Gekettelt" fuer 80 x 150 cm bei Preis 50 ct: voll 14740 ct (Rechnung oben).
// Servicesatz 191 an der Seite, Teppich der Kachel nicht in der Aktion -> Kettelung
// 460 x floor(19 x 191 / 1000) = 460 x 3 = 1380 ct weniger = 13360 ct (wie Fall c).
// Liegt der Teppich der Kachel in einer 100-Promille-Aktion mit Service (aktion gesetzt),
// sinkt das Material um 600 ct, die Kettelung mit Maximum 191 um 1380 ct = 12760 ct (Fall d).
function kachelPreis({ servicePromille, aktion = '', serviceAktion = 0 }) {
  const summe = { textContent: '', hidden: true };
  const kachel = {
    hidden: false, getAttribute: () => '0', setAttribute: () => {},
    querySelector: (s) => (s === '[data-kante-summe]' ? summe : null),
    classList: { add: () => {}, remove: () => {} },
  };
  const ziel = { art: 'ketteln', url: '/products/k', aktiv: false, inkl: false, mindest_cent: 0, max_l: 1000,
    aktion, aktion_service_promille: serviceAktion, v: { b1: [22, 50] } };
  const context = vm.createContext({
    URL, String, Number, parseInt, Math,
    kd: { eigen: { 11: 'b1' }, kettel_cent: 19 }, kantenListe: [ziel], target: { id: 11, max_breite_cm: 400 },
    art: 'ketteln', minCm: 50, rollenRichtung: false, M, kantenHinweis: null, fzProduktOk: true, servicePromille,
    fmt: (n) => String(n), euro: (c) => c, q: () => null,
    root: { querySelectorAll: (s) => (s === '[data-kante]' ? [kachel] : []) },
    window: { location: { href: 'https://shop.example/products/kettel?variant=11' } },
  });
  const js = readFileSync(path.join(root, 'assets/tp-einfass-konfigurator.js'), 'utf8');
  const a = js.indexOf('    function kantenAktualisieren(mass, nurPreise) {');
  const b = js.indexOf('    // Gueltiges Mass an den Befestigungs-Tipp', a);
  vm.runInContext(js.slice(a, b), context);
  context.kantenAktualisieren({ f: 'rechteck', w: 80, l: 150, r: 0 });
  return summe.textContent;
}

test('Kante-Kachel: Servicesatz der Seite senkt die Kettelung auch ohne Aktion am Teppich', () => {
  assert.equal(kachelPreis({ servicePromille: 0 }), 14740);
  assert.equal(kachelPreis({ servicePromille: 191 }), 13360);
});

test('Kante-Kachel: Teppich-Aktion 100 Promille, Seite 191 -> Material 100, Kettelung 191', () => {
  assert.equal(kachelPreis({ servicePromille: 191, aktion: '10|2999-12-31|100|ja', serviceAktion: 100 }), 12760);
  // Teppich-Aktion ohne Service: nur Material.
  assert.equal(kachelPreis({ servicePromille: 0, aktion: '10|2999-12-31|100|', serviceAktion: 0 }), 14740 - 600);
});
