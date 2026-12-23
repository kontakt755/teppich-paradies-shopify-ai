// Mass-Liste der Kategorie "Teppich nach Mass" (assets/tp-teppich-rechner.js,
// Daten aus snippets/tp-teppich-rechner-daten.liquid): Laeuft fuer einen Teppich eine
// zentral gesteuerte Aktion (snippets/tp-aktion-laufend), zeigt die Karte den Preis,
// den Produktseite und Warenkorb fuer dieses Mass ergeben - gerechnet mit demselben
// Rechenkern (TPMass.aktionAbzugCent: Abzug je Einheit auf den Cent abgerundet), der
// volle Preis steht als Streichpreis daneben. Ohne Aktion bleibt alles wie vorher.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const M = globalThis.TPMass;
const lies = (datei) => readFileSync(new URL('../../' + datei, import.meta.url), 'utf8');
const src = lies('assets/tp-teppich-rechner.js');
const start = src.indexOf('  function preisFuer(');
const ende = src.indexOf('\n  }\n', start) + 4;
assert.ok(start > 0 && ende > start, 'preisFuer nicht gefunden');
const preisFuer = vm.runInNewContext('(' + src.slice(start, ende).trim().replace(/^function preisFuer/, 'function') + ')');

// Winterdeals 2026: 19 % beworben, abgerechnet mit 191 Promille, Servicezeilen inklusive.
const WINTER = '19|2026-12-31|191|ja';
const KETTEL = 19;
const PAUSCHALE = 1499;
// Beispiel aus dem Auftrag: Gerbera, gekettelt, 0,21 EUR je 0,01 m2, 185 x 260 cm.
const gerbera = { art: 'ketteln', kante_inkl: false, max_l: 1000, mindest: 9900, kg_qm: 0, max_kg: 0, farben: [{ id: 11, p: 21, alt: 0, w: 400 }] };

test('Mass-Liste: gekettelt in der Aktion = Preis des Warenkorbs (224,17 statt 270,11)', () => {
  const r = preisFuer(M, { ...gerbera, aktion: WINTER }, KETTEL, 185, 260, null);
  // Teppich 481 x (21 - 4) Cent, Kettelservice 890 x (19 - 3) Cent.
  assert.equal(r.summe, 481 * 17 + 890 * 16);
  assert.equal(r.summe, 22417);
  assert.equal(r.alt, 27011, 'der volle Preis wird zum Streichpreis');
  assert.equal(r.variante, 11);
});

test('Mass-Liste: ohne Aktion exakt wie vorher (kein Streichpreis, gleiche Summe)', () => {
  for (const aktion of [undefined, '', '0||0|', '19|2026-12-31|0|', 'kaputt']) {
    const t = aktion === undefined ? gerbera : { ...gerbera, aktion };
    const r = preisFuer(M, t, KETTEL, 185, 260, null);
    assert.deepEqual({ ...r }, { summe: 27011, alt: 0, variante: 11, mindest: false, passt: true }, String(aktion));
  }
});

test('Mass-Liste: Rabatt ohne Servicezeilen laesst den Kettelservice voll', () => {
  const r = preisFuer(M, { ...gerbera, aktion: '19|2026-12-31|191|' }, KETTEL, 185, 260, null);
  assert.equal(r.summe, 481 * 17 + 890 * 19);
  assert.equal(r.alt, 27011);
});

test('Mass-Liste: andere Einfassung (Kante im m2-Preis) - nur die Flaeche wird rabattiert', () => {
  for (const art of ['cover', 'paspelband', 'einfassband']) {
    const t = { art, max_l: 1000, mindest: 0, kg_qm: 0, max_kg: 0, aktion: WINTER, farben: [{ id: 5, p: 88, alt: 0, w: 400 }] };
    const r = preisFuer(M, t, KETTEL, 185, 260, PAUSCHALE);
    // 0,88 EUR x 19,1 % = 16,8 -> 16 Cent je 0,01 m2 (Beispiel im Rechenkern).
    assert.equal(r.summe, 481 * (88 - 16), art);
    assert.equal(r.alt, 481 * 88, art);
  }
  const inkl = preisFuer(M, { ...gerbera, kante_inkl: true, aktion: WINTER }, null, 185, 260, null);
  assert.equal(inkl.summe, 481 * 17);
  assert.equal(inkl.alt, 481 * 21);
});

test('Mass-Liste: Art "fertig" - Pauschale nur mit Service-Rabatt rabattiert', () => {
  const t = { art: 'fertig', pauschale_ja: true, max_l: 600, mindest: 0, kg_qm: 0, max_kg: 0, farben: [{ id: 7, p: 99, alt: 0, w: 200 }] };
  const je = Math.floor((99 * 191) / 1000);
  const mit = preisFuer(M, { ...t, aktion: WINTER }, null, 150, 200, PAUSCHALE);
  assert.equal(mit.summe, 300 * (99 - je) + PAUSCHALE - Math.floor((PAUSCHALE * 191) / 1000));
  assert.equal(mit.alt, 300 * 99 + PAUSCHALE);
  const ohne = preisFuer(M, { ...t, aktion: '19|2026-12-31|191|' }, null, 150, 200, PAUSCHALE);
  assert.equal(ohne.summe, 300 * (99 - je) + PAUSCHALE);
});

test('Mass-Liste: dieselbe Rechnung wie der Rechenkern der Produktseite (Stichproben)', () => {
  const faelle = [
    { t: { ...gerbera, aktion: WINTER }, w: 185, l: 260 },
    { t: { ...gerbera, aktion: WINTER }, w: 50, l: 50 },
    { t: { ...gerbera, aktion: '15|2026-12-31|150|' }, w: 201, l: 301 },
    { t: { ...gerbera, mindest: 0, aktion: '25|2026-12-31|253|ja', farben: [{ id: 1, p: 133, alt: 0, w: 400 }] }, w: 333, l: 77 },
  ];
  for (const { t, w, l } of faelle) {
    const teile = t.aktion.split('|');
    const rg = M.rechnung({ form: 'rechteck', w, l, preisCent: t.farben[0].p, mindestCent: t.mindest, kettelCent: KETTEL, pauschaleCent: 0 });
    const abzug = M.aktionAbzugCent({
      menge: rg.menge, preisCent: t.farben[0].p, kanteEinheiten: rg.kanteEinheiten, kettelCent: KETTEL,
      pauschaleCent: 0, promille: Number(teile[2]), service: teile[3] === 'ja',
    });
    const r = preisFuer(M, t, KETTEL, w, l, null);
    assert.equal(r.summe, rg.summeCent - abzug, `${w} x ${l}`);
    assert.equal(r.alt, rg.summeCent, `${w} x ${l}`);
    assert.equal(r.mindest, rg.menge > M.mengeHundertstelM2(M.flaecheM2(w, l)));
  }
});

test('Mass-Liste: eigener Streichpreis der Farbe - kein zweiter Abzug auf die Flaeche (wie im Konfigurator)', () => {
  const ohneService = { ...gerbera, mindest: 0, aktion: '19|2026-12-31|191|', farben: [{ id: 3, p: 21, alt: 30, w: 400 }] };
  const r = preisFuer(M, ohneService, KETTEL, 185, 260, null);
  assert.equal(r.summe, 481 * 21 + 890 * 19);
  assert.equal(r.alt, 481 * 30 + 890 * 19);
  // Die Servicezeile rabattiert Shopify unabhaengig vom Teppich - der Streichpreis bleibt der alte Preis.
  const mitService = preisFuer(M, { ...ohneService, aktion: WINTER }, KETTEL, 185, 260, null, 191);
  assert.equal(mitService.summe, 481 * 21 + 890 * 16);
  assert.equal(mitService.alt, 481 * 30 + 890 * 19);
});

// Befund im Warenkorb (cart.js, 2026-12-05): Kettelservice und Wunschmass-Pauschale liegen
// in einer eigenen Kollektion des Rabatts. Shopify reduziert diese Zeilen deshalb auch bei
// Teppichen, die selbst nicht in der Aktion sind (snippets/tp-aktion-service, Daten
// "service_promille"). Beispiel Ornata 185 x 260 cm: 784,78 -> 758,08 EUR.
test('Mass-Liste: Teppich ausserhalb der Aktion - nur die Servicezeile ist reduziert, wie im Warenkorb', () => {
  const ornata = { ...gerbera, farben: [{ id: 24, p: 128, alt: 0, w: 400 }] };
  const r = preisFuer(M, ornata, KETTEL, 185, 260, null, 191);
  assert.equal(r.summe, 481 * 128 + 890 * 16);
  assert.equal(r.summe, 75808);
  assert.equal(r.alt, 78478);
  // Kante im m2-Preis: keine Servicezeile, also kein Abzug und kein Streichpreis.
  const inkl = preisFuer(M, { ...ornata, kante_inkl: true }, KETTEL, 185, 260, null, 191);
  assert.deepEqual({ ...inkl }, { summe: 481 * 128, alt: 0, variante: 24, mindest: false, passt: true });
  // Art "fertig": die Pauschale je Teppich.
  const fertig = { art: 'fertig', pauschale_ja: true, max_l: 600, mindest: 0, kg_qm: 0, max_kg: 0, farben: [{ id: 7, p: 99, alt: 0, w: 200 }] };
  const f = preisFuer(M, fertig, null, 150, 200, PAUSCHALE, 191);
  assert.equal(f.summe, 300 * 99 + PAUSCHALE - 286);
  assert.equal(f.alt, 300 * 99 + PAUSCHALE);
  // Vorlage einfassung (pauschale_ja: false): keine Pauschale, also auch kein Abzug darauf.
  const premium = preisFuer(M, { ...fertig, pauschale_ja: false }, null, 150, 200, PAUSCHALE, 191);
  assert.equal(premium.summe, 300 * 99);
  assert.equal(premium.alt, 0);
});

test('Mass-Liste: Teppich in der Aktion - Servicezeilen werden nicht doppelt abgezogen', () => {
  assert.equal(preisFuer(M, { ...gerbera, aktion: WINTER }, KETTEL, 185, 260, null, 191).summe, 22417);
  // Aktion des Teppichs ohne Servicezeilen, eine zweite Aktion trifft sie: je Zeile ihr Satz.
  const r = preisFuer(M, { ...gerbera, aktion: '15|2026-12-31|150|' }, KETTEL, 185, 260, null, 191);
  assert.equal(r.summe, 481 * (21 - 3) + 890 * 16);
  assert.equal(r.alt, 27011);
});

test('Mass-Liste: ohne Service-Satz in den Daten rechnet der Teppich wie zuvor', () => {
  for (const satz of [undefined, null, 0, '', 'x', 1000, -5]) {
    assert.equal(preisFuer(M, gerbera, KETTEL, 185, 260, null, satz).summe, 27011, String(satz));
    assert.equal(preisFuer(M, gerbera, KETTEL, 185, 260, null, satz).alt, 0, String(satz));
  }
});

test('Mass-Liste: guenstigste Farbe zaehlt nach dem angezeigten Preis', () => {
  // Farbe 1 ist je Einheit billiger, hat aber einen eigenen Streichpreis (kein Abzug);
  // Farbe 2 bekommt den Aktionsabzug und ist danach guenstiger.
  const t = { ...gerbera, mindest: 0, aktion: WINTER, farben: [{ id: 1, p: 20, alt: 25, w: 400 }, { id: 2, p: 21, alt: 0, w: 400 }] };
  const r = preisFuer(M, t, KETTEL, 185, 260, null);
  assert.equal(r.variante, 2);
  assert.equal(r.summe, 22417);
  assert.equal(r.alt, 27011);
});

test('Mass-Liste: Rollenzuschnitt mit Preis - eine Einheit steht ausserhalb der Aktion', () => {
  const t = { ...gerbera, mindest: 0, aktion: WINTER, zs: true };
  const r = preisFuer(M, t, KETTEL, 185, 260, null);
  assert.equal(r.summe, 27011 - (480 * 4 + 890 * 3));
  assert.equal(r.alt, 27011);
});

test('Mass-Liste: Karte, Sortierung und Zusammenfassung nehmen den angezeigten Preis', () => {
  // Streichpreis und Preisrot haengen allein an r.alt (assets/tp-teppiche.css).
  assert.match(src, /if \(r\.alt > 0\) \{\s*var s = el\('s', 'tp-tep-rechner__alt', euro\(r\.alt\)\);/);
  assert.match(src, /el\('span', 'tp-tep-rechner__betrag', euro\(r\.summe\)\)/);
  assert.match(src, /passend\.sort\(function \(a, b\) \{ return a\.r\.summe - b\.r\.summe; \}\);/);
  assert.match(src, /M\.aktionAbzugCent\(/, 'Abzug kommt aus dem Rechenkern, nicht nachgebaut');
  // Seit 2026-12-06 ueber preisFuerMasse (mehrere Masse), das je Mass preisFuer aufruft.
  assert.match(src, /preisFuerMasse\(M, t, daten\.kettel, masse, daten\.pauschale, daten\.service_promille\)/);
  assert.match(src, /var r = preisFuer\(M, nurFarbe, kettel, masse\[i\]\.w, masse\[i\]\.l, pauschale, servicePromille\);/);
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /191|\/ ?1000/, 'kein eigener Satz, keine eigene Promille-Rechnung');
  const css = lies('assets/tp-teppiche.css');
  assert.match(css, /\.tp-tep-rechner__preis:has\(\.tp-tep-rechner__alt\) \.tp-tep-rechner__betrag \{ color: var\(--tp-preis, #c8102e\); \}/);
});

// --- Daten: das echte Snippet mit LiquidJS (paginate gibt es dort nicht) ---
const ohneDoc = (datei) => lies(datei).replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const datenQuelle = ohneDoc('snippets/tp-teppich-rechner-daten.liquid').replace(/{%-?\s*(end)?paginate[^%]*%}/g, '');
const engine = new Liquid({ templates: {
  'tp-aktion-laufend': ohneDoc('snippets/tp-aktion-laufend.liquid'),
  'tp-aktion-service': ohneDoc('snippets/tp-aktion-service.liquid'),
  'tp-rabatt-sichtbar': '{{ product.rabatt_sichtbar }}',
  'tp-teppich-qualitaet': '',
  'tp-teppich-max-breite': '400',
  'tp-teppich-gruppe': '{{ product.gruppe_live }}',
} });
engine.registerFilter('image_url', (v) => String(v));

const AKTIONS_KOLLEKTION = { id: 900 };
function produktDaten({ id, inAktion, zuschnittCent = null, compare = 0, rabattSichtbar = '' }) {
  return {
    id, title: 'Teppich ' + id, url: '/products/t' + id, featured_image: null, rabatt_sichtbar: rabattSichtbar,
    collections: inAktion ? [{ id: 1 }, AKTIONS_KOLLEKTION] : [{ id: 1 }],
    metafields: {
      custom: {
        preis_pro_001_qm: { value: true },
        zuschnitt_von_rolle: zuschnittCent === null ? null : { value: { variants: [{ price: zuschnittCent }] } },
      },
      service: { einfassung: { value: 'Ketteln' }, max_laenge_cm: { value: 1000 }, mindestpreis: { value: 99 } },
    },
    variants: [{ id: id * 10, price: 21, compare_at_price: compare, available: true, option1: 'Sand', metafields: { service: { einfassen: { value: 'Verfügbar' } } } }],
  };
}
function aktion({ aktiv = true, start = '2000-01-01', ende = '2099-12-31', prozent = 19, promille = 191, service = true }) {
  return { aktiv: { value: aktiv }, start: { value: start }, ende: { value: ende }, kollektion: { value: AKTIONS_KOLLEKTION }, prozent: { value: prozent }, abrechnung_promille: { value: promille }, service_rabattiert: { value: service } };
}
async function daten(produkte, aktionen) {
  // shop ist in Shopify global; render-Snippets (tp-aktion-laufend) sehen in LiquidJS nur globals.
  const text = await engine.parseAndRender(datenQuelle, {
    collection: { products: produkte, products_count: produkte.length },
    all_products: {
      kettelservice: { selected_or_first_available_variant: { available: true, price: KETTEL } },
      'wunschmass-pauschale': { selected_or_first_available_variant: { available: true, price: PAUSCHALE } },
    },
  }, { globals: { shop: { metaobjects: { tp_aktion: { values: aktionen } } } } });
  return { text, json: JSON.parse(text) };
}

test('Daten: Teppich in laufender Aktion traegt Satz, Promille und Service - der andere nichts', async () => {
  const { json } = await daten([produktDaten({ id: 1, inAktion: true }), produktDaten({ id: 2, inAktion: false })], [aktion({})]);
  const [a, b] = json.teppiche.filter(Boolean);
  assert.equal(json.service_promille, 191, 'Satz der Servicezeilen, unabhaengig vom Teppich');
  assert.equal(a.aktion, '19|2099-12-31|191|ja');
  assert.equal(a.zs, false);
  assert.equal('aktion' in b, false);
  assert.equal('zs' in b, false);
  // Daten und Rechner zusammen: genau der Warenkorbpreis aus dem Auftrag.
  assert.equal(preisFuer(M, a, json.kettel, 185, 260, json.pauschale, json.service_promille).summe, 22417);
  // Der Teppich ausserhalb der Aktion: nur der Kettelservice ist reduziert (890 x 3 Cent).
  const rb = preisFuer(M, b, json.kettel, 185, 260, json.pauschale, json.service_promille);
  assert.equal(rb.summe, 27011 - 890 * 3);
  assert.equal(rb.alt, 27011);
});

test('Daten: ohne laufende Aktion keine neuen Felder (Ausgabe wie vorher)', async () => {
  const produkte = [produktDaten({ id: 1, inAktion: true, zuschnittCent: 21 })];
  for (const aktionen of [[], [aktion({ aktiv: false })], [aktion({ ende: '2000-01-02' })], [aktion({ start: '2099-01-01' })]]) {
    const { text, json } = await daten(produkte, aktionen);
    assert.doesNotMatch(text, /"aktion"|"zs"|"service_promille"/);
    assert.deepEqual(Object.keys(json), ['kettel', 'pauschale', 'gesamt', 'teppiche']);
    assert.equal(json.teppiche[0].farben[0].p, 21);
  }
});

test('Daten: Rollenzuschnitt mit Preis wird gemeldet, eigener Streichpreis bleibt bei der Farbe', async () => {
  const { json } = await daten([
    produktDaten({ id: 1, inAktion: true, zuschnittCent: 21 }),
    produktDaten({ id: 2, inAktion: true, zuschnittCent: 0 }),
    produktDaten({ id: 3, inAktion: true, compare: 30, rabattSichtbar: 'ja' }),
  ], [aktion({ service: false, promille: 0, prozent: 15 })]);
  const [a, b, c] = json.teppiche.filter(Boolean);
  assert.equal(a.zs, true);
  assert.equal(b.zs, false);
  // Leerer Abrechnungssatz = beworbener Satz, ohne Servicezeilen.
  assert.equal(a.aktion, '15|2099-12-31|150|');
  assert.equal('service_promille' in json, false, 'Aktion ohne Servicezeilen: kein Service-Satz');
  assert.equal(c.farben[0].alt, 30);
  assert.equal(preisFuer(M, c, json.kettel, 185, 260, null, json.service_promille).summe, 481 * 21 + 890 * 19, 'kein Doppelrabatt');
});

// T04#0: Pauschale nur bei Art "fertig" ausserhalb der Vorlage einfassung (Issue 2929).
test('Daten: pauschale_ja nur fuer fertig ohne Vorlage einfassung', async () => {
  const mitArt = (id, art, suffix) => {
    const p = produktDaten({ id });
    p.metafields.service.einfassung = { value: art };
    p.template_suffix = suffix;
    return p;
  };
  const { json } = await daten([
    mitArt(1, 'Fertig', 'wunschmass-fertig'),
    mitArt(2, 'Fertig', 'einfassung'),
    mitArt(3, 'Ketteln', 'einfassung'),
    mitArt(4, 'Fertig', null),
  ], []);
  const [a, b, c, d] = json.teppiche.filter(Boolean);
  assert.deepEqual([a, b, c, d].map((t) => t.pauschale_ja), [true, false, false, true]);
  // Daten und Rechner zusammen: Premium-Teppich 200 x 300 cm ohne Pauschale, wie der Warenkorb.
  const fertigB = { ...b, mindest: 0, farben: [{ id: 20, p: 129, alt: 0, w: 400 }] };
  assert.equal(preisFuer(M, fertigB, json.kettel, 200, 300, json.pauschale).summe, 77400);
  assert.equal(preisFuer(M, { ...fertigB, pauschale_ja: a.pauschale_ja }, json.kettel, 200, 300, json.pauschale).summe, 77400 + PAUSCHALE);
});

// Schnellauswahl (2026-12-06): Gruppe je Teppich fuer die Art.
test('Daten: Gruppe aus den Basisdaten, sonst aus dem Snippet', async () => {
  const mitDaten = produktDaten({ id: 1 });
  mitDaten.metafields.custom.teppich_basis_daten = { value: { v: 1, gruppe: 'flauschig' } };
  const ohne = { ...produktDaten({ id: 2 }), gruppe_live: 'robust' };
  const leer = produktDaten({ id: 3 });
  const { json } = await daten([mitDaten, ohne, leer], []);
  assert.deepEqual(json.teppiche.filter(Boolean).map((t) => t.g), ['flauschig', 'robust', '']);
});
