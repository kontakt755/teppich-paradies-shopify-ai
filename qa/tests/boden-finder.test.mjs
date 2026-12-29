import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Browser-Skripte (UMD an globalThis) - erst die Regeln des Rollenware-Rechners,
// dann der Finder, der sie benutzt.
const require = createRequire(import.meta.url);
require('../../assets/tp-rollware-art.js');
require('../../assets/tp-raummass.js');
require('../../assets/tp-boden-finder.js');
const L = globalThis.TPBodenFinder.logik;

// Preise wie aus der Datenansicht: Cent, je m².
const produkt = (varianten, extra = {}) => ({
  handle: 'test',
  cm_exact: false,
  min_cm: 0,
  options: [{ name: 'Farbe', values: ['Grau'] }, { name: 'Breite', values: varianten.map(v => v[0]) }],
  variants: varianten.map(([breite, preis, extraV = {}]) => ({
    options: ['Grau', breite], price: preis, available: true, wunschmass: true, ...extraV
  })),
  ...extra
});

test('Raummass in Metern oder Zentimetern, ohne Einheit erkannt', () => {
  assert.equal(L.raumMass('4'), 400);
  assert.equal(L.raumMass('4,5'), 450);
  assert.equal(L.raumMass('3.55 m'), 355);
  assert.equal(L.raumMass('450 cm'), 450);
  // Ohne Einheit: unter 30 sind Meter, ab 30 Zentimeter.
  assert.equal(L.raumMass('450'), 450);
  assert.equal(L.raumMass('380'), 380);
  assert.equal(L.raumMass('29,5'), 2950);
  assert.equal(L.raumMass('30'), 30);
  assert.deepEqual(L.raumMassInfo('450'), { cm: 450, einheit: 'cm' });
  assert.deepEqual(L.raumMassInfo('4,5'), { cm: 450, einheit: 'm' });
  assert.deepEqual(L.raumMassInfo('4 m'), { cm: 400, einheit: 'm' });
  assert.equal(L.raumMass(''), null);
  assert.equal(L.raumMass('abc'), null);
  // Unter 10 cm oder ueber 50 m ist kein Raum.
  assert.equal(L.raumMass('5 cm'), null);
  assert.equal(L.raumMass('60 m'), null);
  assert.equal(L.raumMass('6000'), null);
});

test('Raumflaeche in m²', () => {
  assert.equal(L.qmFlaeche('18'), 18);
  assert.equal(L.qmFlaeche('18,5'), 18.5);
  assert.equal(L.qmFlaeche('18 m²'), 18);
  assert.equal(L.qmFlaeche('18qm'), 18);
  assert.equal(L.qmFlaeche(''), null);
  assert.equal(L.qmFlaeche('0'), null);
  assert.equal(L.qmFlaeche('5000'), null);
});

test('Geldbetraege mit Komma, Tausenderpunkt und Euro-Zeichen', () => {
  assert.equal(L.betrag('500'), 500);
  assert.equal(L.betrag('500,50'), 500.5);
  assert.equal(L.betrag('1.200'), 1200);
  assert.equal(L.betrag('1.200,50 €'), 1200.5);
  assert.equal(L.betrag('20 Euro'), 20);
  assert.equal(L.betrag(''), null);
  assert.equal(L.betrag('0'), null);
  assert.equal(L.betrag('zwanzig'), null);
});

test('Preisstufen aus der Einstellung: sortiert, ohne Doppelte, Dezimalkomma', () => {
  assert.deepEqual(L.preisStufen('20, 30, 45, 70'), [20, 30, 45, 70]);
  assert.deepEqual(L.preisStufen('45; 20 30 30'), [20, 30, 45]);
  assert.deepEqual(L.preisStufen('19,90, 29,90'), [19.9, 29.9]);
  assert.deepEqual(L.preisStufen(''), []);
});

test('Flaeche am Preisrahmen: Rollenbreite und Zugabe eingerechnet, volle m²', () => {
  // 3,5 x 4,2 m: 4-m-Rolle quer zu 3,5 m -> 4,0 x (4,2 + 0,1 Zugabe) = 17,2 -> 18 m².
  assert.equal(L.rollenFlaeche(350, 420), 18);
  // 4,5 x 6 m: 5-m-Rolle quer zu 4,5 m -> 5 x 6,1 = 30,5 -> 31 m².
  assert.equal(L.rollenFlaeche(450, 600), 31);
  // Breiter als 5 m in beiden Richtungen: Raumflaeche samt Zugabe, 7 x 6,1 = 42,7.
  assert.equal(L.rollenFlaeche(600, 700), 43);
  assert.equal(L.rollenFlaeche(null, 420), null);
});

test('Raum 4 x 5 m aus 400er-Rolle: 4 x 5,1 m = 21 m² Meterware', () => {
  const p = produkt([['400cm', 3300], ['500cm', 3300], ['Wunschmaß', 4490]]);
  const a = L.raumAngebot(p, 500, 400);
  assert.equal(a.art, 'meterware');
  assert.equal(a.laenge, 510);
  assert.equal(a.qm, 21);
  assert.equal(a.betrag, 693);
  assert.equal(a.naht, false);
});

// Inhaber 29.12.2026: Der Finder nannte fuer 4,5 x 3,8 m ca. 520 EUR (4,0 x 4,5 m),
// die Produktseite empfahl 400 x 460 cm fuer 549,10 EUR.
test('Zugabe der Produktseite ist eingerechnet: 4,5 x 3,8 m aus der 4-m-Rolle kostet 549,10 EUR', () => {
  const p = produkt([['400 cm', 2890]]);
  const w = L.raumWege(p, 450, 380).meterware;
  assert.deepEqual([w.rolle, w.laenge, w.quer, w.zugabe, w.betrag], [400, 460, 380, globalThis.TPRaummass.ZUGABE_CM, 549.1]);
  assert.doesNotMatch(lesen('assets/tp-boden-finder.js'), /ZUGABE_CM\s*=/, 'keine eigene Kopie der Zugabe');
});

test('Finder und Raumhilfe nennen fuer jeden Raum dasselbe Stueck, denselben Betrag', () => {
  const RM = globalThis.TPRaummass;
  const RA = globalThis.TPRollwareArt;
  const p = produkt([['400cm', 3300], ['500cm', 3500], ['Wunschmaß', 4490]]);
  const preis = (art, b, l) => Math.ceil(b * l / 10000 - 1e-9) * (art === 'raum' ? 44.9 : b === 400 ? 33 : 35);
  for (let a = 100; a <= 900; a += 45) for (let b = 100; b <= 700; b += 35) {
    const v = RM.rolleVorschlag({ breite: b, laenge: a, rollen: [400, 500], raum: true, maxRaum: RA.maxRaumBreite([400, 500]), minLaenge: 100, maxLaenge: 5000, preis });
    const f = L.raumAngebot(p, a, b);
    if (v.empfohlen) {
      assert.equal(f.naht, false);
      assert.equal(f.betrag, Math.round(v.empfohlen.preis * 100) / 100, `${a} x ${b}`);
      assert.deepEqual([f.art === 'raummass' ? f.quer : f.rolle, f.laenge], [v.empfohlen.breite, v.empfohlen.laenge], `${a} x ${b}`);
    } else assert.equal(f.naht, true, `${a} x ${b}`);
  }
});

test('Dielenoptik: Laenge laeuft wie in der Raumhilfe entlang der laengeren Seite', () => {
  const breiten = [['400 cm', 2000], ['500 cm', 2000]];
  const frei = L.raumWege(produkt(breiten), 480, 290).meterware;
  assert.deepEqual([frei.rolle, frei.laenge, frei.betrag], [500, 300, 300]);
  const dielen = L.raumWege(produkt(breiten, { dielen: true }), 480, 290).meterware;
  assert.deepEqual([dielen.rolle, dielen.laenge, dielen.betrag], [400, 490, 400]);
  const liste = L.preisEintraege([['a', 2000, 0, 2000, 0, [['400 cm', 2000]], 0, 0, 1], ['b', 2000, 0, 2000, 0, [['400 cm', 2000]], 0, 0, 0]]);
  assert.deepEqual(liste.map((e) => e.rolle.dielen), [true, false]);
  // Beide Ansichten melden Dielenoptik nach derselben Regel wie der Rechner.
  const daten = lesen('sections/tp-boden-finder-daten.liquid');
  assert.equal(daten.match(/system\.handle == 'holzdekore'/g).length, 2);
  assert.match(lesen('blocks/tp-rollware-rechner.liquid'), /tp_rc_optik\.system\.handle == 'holzdekore'/);
});

test('Zwei verschieden breite Bahnen: beide Breiten, je Stueck gerundet wie in der Raumhilfe', () => {
  const a = L.raumAngebot(produkt([['400cm', 2000], ['200cm', 2000]]), 650, 600);
  assert.deepEqual([a.breiten, a.laenge, a.qm, a.betrag], [[400, 200], 660, 41, 820]);
});

test('Der Lader holt die Raumhilfe vor dem Finder', () => {
  const s = lesen('sections/tp-boden-finder.liquid');
  assert.match(s, /raum: \{\{ 'tp-raummass\.js' \| asset_url \| json \}\}/);
  assert.ok(s.indexOf('skript(dateien.raum)') > 0 && s.indexOf('skript(dateien.raum)') < s.indexOf('skript(dateien.js)'));
});

test('Raum 3,5 x 4,5 m: guenstigste Lage und Rolle, Verschnitt eingerechnet', () => {
  // Meterware: 400er quer 3,5 m -> 4,0 x 4,6 = 18,4 -> 19 m²; 500er quer 4,5 m -> 5,0 x 3,6 = 18 m².
  // Raummass: 3,6 x 4,6 = 16,56 -> 17 m² zu 44,90 = 763,30 - teurer als 18 x 33 = 594.
  const p = produkt([['400cm', 3300], ['500cm', 3300], ['Wunschmaß', 4490]]);
  const a = L.raumAngebot(p, 350, 450);
  assert.equal(a.art, 'meterware');
  assert.equal(a.qm, 18);
  assert.equal(a.betrag, 594);
});

test('Raummass gewinnt, wenn die Meterware viel Verschnitt haette', () => {
  // 2,5 x 3 m bei nur 500er-Rolle: Meterware 5 x 2,6 = 13 m² x 30 = 390;
  // Raummass 2,6 x 3,1 = 8,06 -> 9 m² x 40 = 360.
  const p = produkt([['500cm', 3000], ['Wunschmaß', 4000]]);
  const a = L.raumAngebot(p, 250, 300);
  assert.equal(a.art, 'raummass');
  assert.equal(a.qm, 9);
  assert.equal(a.betrag, 360);
});

test('Beide Zuschnittarten fuer die Anzeige: genau zugeschnitten und von der Rolle', () => {
  // 3,5 x 4,5 m: von der Rolle 18 m² x 33 = 594; zugeschnitten 17 m² x 44,90 = 763,30.
  const p = produkt([['400cm', 3300], ['500cm', 3300], ['Wunschmaß', 4490]]);
  const w = L.raumWege(p, 350, 450);
  assert.equal(w.meterware.betrag, 594);
  assert.equal(w.meterware.rolle, 500);
  assert.equal(w.meterware.quer, 450);
  assert.equal(w.meterware.laenge, 360);
  assert.equal(w.raummass.qm, 17);
  assert.equal(w.raummass.betrag, 763.3);
  // Ohne erlaubte Wunschmass-Variante gibt es nur die Rolle.
  const ohne = produkt([['400cm', 3300], ['Wunschmaß', 4490, { wunschmass: false }]]);
  assert.equal(L.raumWege(ohne, 350, 450).raummass, null);
  assert.ok(L.raumWege(ohne, 350, 450).meterware);
});

test('Meterware-Satz nur aus der Variante der Rollenbreite, nie aus Wunschmass', () => {
  // 4,5 x 5 m: 500er quer zu 5 m, 4,6 m lang = 23 m² x 49,00 = 1.127.
  // Frueher zaehlte das guenstigere Wunschmass (44,90) als Rollensatz mit.
  const p = produkt([['400cm', 3300], ['500cm', 4900], ['Wunschmaß', 4490]]);
  const w = L.raumWege(p, 450, 500);
  assert.equal(w.meterware.betrag, 1127);
  assert.equal(w.meterware.rolle, 500);
  assert.equal(w.meterware.qm, 23);
  assert.equal(w.raummass.betrag, 1077.6); // 4,6 x 5,1 m -> 24 m²
  // Auch eine nicht erlaubte Wunschmass-Variante drueckt den Rollensatz nicht.
  const ohne = produkt([['400cm', 3300], ['500cm', 4900], ['Wunschmaß', 4490, { wunschmass: false }]]);
  const wo = L.raumWege(ohne, 450, 500);
  assert.equal(wo.meterware.betrag, 1127);
  assert.equal(wo.raummass, null);
});

test('Raummass nur ueber eine erlaubte Wunschmass-Variante (fail closed wie im Rechner)', () => {
  const ohne = produkt([['500cm', 3000], ['Wunschmaß', 4000, { wunschmass: false }]]);
  assert.equal(L.raumAngebot(ohne, 250, 300).art, 'meterware');
  const nichtLieferbar = produkt([['500cm', 3000], ['Wunschmaß', 4000, { available: false }]]);
  assert.equal(L.raumAngebot(nichtLieferbar, 250, 300).art, 'meterware');
});

test('Raummass nur bis Rolle minus Zugabe: 4,98 m Breite geht nicht aus der 500er', () => {
  // quer 498 > 495 -> kein Raummass in dieser Lage; quer 300 (andere Lage) geht.
  const p = produkt([['500cm', 3000], ['Wunschmaß', 4000]]);
  const a = L.raumAngebot(p, 498, 300);
  assert.ok(a.art === 'meterware' || a.quer === 300);
});

test('Raum breiter als jede Rolle: Bahnen mit Naht', () => {
  const p = produkt([['400cm', 2000]]);
  const a = L.raumAngebot(p, 600, 700);
  assert.equal(a.naht, true);
  assert.equal(a.bahnen, 2);
  // 2 Bahnen x 4 m x 6,1 m = 48,8 -> 49 m² (guenstigere Lage: Bahnen quer zur 7-m-Seite)
  assert.equal(a.laenge, 610);
  assert.equal(a.qm, 49);
  assert.equal(a.betrag, 980);
});

test('Mindestlaenge hebt die Laenge an wie im Rechner', () => {
  const p = produkt([['400cm', 2000]], { min_cm: 800 });
  const a = L.raumAngebot(p, 300, 400);
  assert.equal(a.laenge, 800);
  assert.equal(a.qm, 32);
});

test('Bahnen mit Naht: Mindestlaenge gilt fuer die Gesamtlaenge, nicht je Bahn', () => {
  // 2-m-Rolle, 8 m Mindestlaenge, Raum 4 x 3 m: 2 Bahnen x 4 m = 8 m am
  // Stueck = 16 m² (frueher je Bahn 8 m = 32 m²).
  const p = produkt([['200cm', 4750]], { min_cm: 800 });
  const a = L.raumAngebot(p, 400, 300);
  assert.equal(a.naht, true);
  assert.equal(a.bahnen, 2);
  assert.equal(a.gesamt, 800);
  assert.equal(a.qm, 16);
  assert.equal(a.betrag, 760);
  // Gesamtlaenge unter der Mindestlaenge: auf 8 m angehoben, nicht 2 x 8 m.
  const b = L.raumAngebot(p, 300, 250);
  assert.equal(b.gesamt, 800);
  assert.equal(b.qm, 16);
  // Gesamtlaenge darueber: nichts angehoben. Wie die Raumhilfe 2 Stuecke
  // nebeneinander (quer zu 3 m) x 5,1 m = 10,2 m = 20,4 -> 21 m².
  const c = L.raumAngebot(produkt([['200cm', 4750]], { min_cm: 500 }), 500, 300);
  assert.equal(c.bahnen, 2);
  assert.equal(c.laenge, 510);
  assert.equal(c.gesamt, 1020);
  assert.equal(c.qm, 21);
  // Erst ab drei Bahnen die Naeherung: 3 x 4,6 m = 13,8 m = 27,6 -> 28 m².
  const d = L.raumAngebot(produkt([['200cm', 4750]], { min_cm: 500 }), 500, 450);
  assert.equal(d.bahnen, 3);
  assert.equal(d.gesamt, 1380);
  assert.equal(d.qm, 28);
});

test('Bahnen mit Naht: auf volle m² gerundet wird die Gesamtlaenge wie eine Zeile im Rechner', () => {
  // 2 Bahnen x 3,25 m von der 2-m-Rolle = 13 m² (je Bahn gerundet waeren es 2 x 7).
  const a = L.raumAngebot(produkt([['200cm', 2000]]), 315, 330);
  assert.equal(a.naht, true);
  assert.equal(a.gesamt, 650);
  assert.equal(a.qm, 13);
  assert.equal(a.betrag, 260);
});

test('Ohne Rollenbreiten kein Raumangebot', () => {
  const p = { options: [{ name: 'Groesse', values: ['200x300'] }], variants: [{ options: ['200x300'], price: 10000, available: true }] };
  assert.equal(L.raumAngebot(p, 200, 300), null);
});

test('Optik-Namen: Filterwert = Name | Beschreibung, Stufe nach Zeile', () => {
  const n = L.optikNamen('Bis 5 mm = Kurzflor | flach und ruhig\nÜber 5 bis unter 10 mm = Mittelflor | spürbar weicher\nAb 10 mm = Hochflor');
  assert.deepEqual(n['bis 5 mm'], { name: 'Kurzflor', text: 'flach und ruhig', stufe: 1, bild: '' });
  assert.equal(n['über 5 bis unter 10 mm'].name, 'Mittelflor');
  assert.equal(n['ab 10 mm'].stufe, 3);
  assert.equal(n['ab 10 mm'].text, '');
});

test('Filteradresse: Farbe, Optik, Raum, Preis bis und Ansicht', () => {
  const url = L.filterUrl('/collections/teppichboden', {
    farbe: 'gid://shopify/TaxonomyValue/3',
    optikFilter: 'filter.p.m.custom.florhoehe_mm',
    optik: 'gid://shopify/FilterSettingGroup/380240206',
    raumFilter: 'filter.p.m.custom.zimmer',
    zimmer: ['gid://shopify/Metaobject/1720806834510']
  }, { view: 'boden-finder', preisBis: 25 });
  const u = new URL(url, 'https://example.test');
  assert.equal(u.pathname, '/collections/teppichboden');
  assert.equal(u.searchParams.get('view'), 'boden-finder');
  assert.equal(u.searchParams.get('filter.v.t.shopify.color-pattern'), 'gid://shopify/TaxonomyValue/3');
  assert.equal(u.searchParams.get('filter.p.m.custom.florhoehe_mm'), 'gid://shopify/FilterSettingGroup/380240206');
  assert.equal(u.searchParams.get('filter.p.m.custom.zimmer'), 'gid://shopify/Metaobject/1720806834510');
  assert.equal(u.searchParams.get('filter.v.price.lte'), '25.00');
  // Ohne Auswahl bleibt die Adresse nackt.
  assert.equal(L.filterUrl('/collections/teppichboden', {}, {}), '/collections/teppichboden');
});

test('Filteradresse mit mehreren Farben und Optiken (Shopify: oder)', () => {
  const url = L.filterUrl('/collections/teppichboden', {
    farben: ['gid://shopify/TaxonomyValue/6', 'gid://shopify/TaxonomyValue/8'],
    optikFilter: 'filter.p.m.custom.florhoehe_mm',
    optiken: ['gid://shopify/FilterSettingGroup/380207438', 'gid://shopify/FilterSettingGroup/380240206']
  }, { view: 'boden-finder' });
  const u = new URL(url, 'https://example.test');
  assert.deepEqual(u.searchParams.getAll('filter.v.t.shopify.color-pattern'), ['gid://shopify/TaxonomyValue/6', 'gid://shopify/TaxonomyValue/8']);
  assert.deepEqual(u.searchParams.getAll('filter.p.m.custom.florhoehe_mm'), ['gid://shopify/FilterSettingGroup/380207438', 'gid://shopify/FilterSettingGroup/380240206']);
});

test('Aufzaehlung mit "oder"', () => {
  assert.equal(L.oderListe(['Beige']), 'Beige');
  assert.equal(L.oderListe(['Beige', 'Grau']), 'Beige oder Grau');
  assert.equal(L.oderListe(['Beige', 'Grau', 'Blau']), 'Beige, Grau oder Blau');
  assert.equal(L.oderListe([]), '');
});

test('Euro-Anzeige: ab 100 EUR ganze Euro', () => {
  assert.equal(L.euro(660), '660 €');
  assert.equal(L.euro(1234.4), '1.234 €');
  assert.equal(L.euro(25), '25 €');
  assert.equal(L.euro(24.9), '24,90 €');
});

// ---------------------------------------------------------------------------
// Paketware (Vinyl): Preis je m² und Raumpreis in ganzen Paketen
// ---------------------------------------------------------------------------

const repo = new URL('../../', import.meta.url);
const lesen = (pfad) => readFileSync(new URL(pfad, repo), 'utf8');
const template = (pfad) => {
  const text = lesen(pfad);
  return JSON.parse(text.slice(text.indexOf('{')));
};

// Paketprodukt wie aus der Treffer-Ansicht: eine Variante, Preis = Paketpreis in Cent.
const paket = (qm, preis, extraV = {}) => ({
  handle: 'klick', qm_paket: qm, cm_exact: false, min_cm: 0,
  options: [{ name: 'Title', values: ['Default Title'] }],
  variants: [{ options: ['Default Title'], price: preis, available: true, wunschmass: true, ...extraV }]
});

test('Verschnitt wie der Paketrechner (blocks/paket-auswahl.liquid)', () => {
  const rechner = lesen('blocks/paket-auswahl.liquid');
  const m = rechner.match(/const WASTE_FACTOR = ([\d.]+);/);
  assert.ok(m, 'WASTE_FACTOR im Paketrechner nicht gefunden');
  assert.equal(L.PAKET_VERSCHNITT, Number(m[1]));
  // Dieselbe Formel: Flaeche x Verschnitt, auf volle Pakete aufgerundet, mindestens eines.
  assert.match(rechner, /Math\.max\(1, Math\.ceil\(requiredSqm \/ sqmPerPackage - FLOAT_EPSILON\)\)/);
});

test('Raum 4 x 5 m in Paketen zu 1,988 m²: 21 m² mit Verschnitt -> 11 Pakete', () => {
  const a = L.paketAngebot(paket(1.988, 10534), 20);
  assert.equal(a.pakete, 11);
  assert.equal(a.betrag, 1158.74);
  assert.equal(Math.round(a.qm * 1000) / 1000, 21.868);
  assert.equal(L.paketText(a), '11 Pakete à 1,988 m² = 21,868 m², inkl. 5 % Verschnitt');
});

test('Pakete, die genau aufgehen, werden nicht um eines aufgerundet', () => {
  // 2 x 2 m = 4 m², mit 5 % = 4,2 m² = genau 2 Pakete zu 2,1 m².
  assert.equal(L.paketRechnung(2.1, 50, 4).pakete, 2);
  // Kleiner Raum: mindestens ein Paket.
  const klein = L.paketRechnung(2.1, 50, 0.25);
  assert.equal(klein.pakete, 1);
  assert.equal(L.paketText(klein), '1 Paket à 2,10 m² = 2,10 m², inkl. 5 % Verschnitt');
  // Gegenprobe Paketrechner: 12 m² Klebevinyl zu 4,87 m² je Paket = 3 Pakete.
  assert.equal(L.paketRechnung(4.87, 155.79, 12).pakete, 3);
});

test('Paketangebot: guenstigstes lieferbares Paket, Rollenware ist keine Paketware', () => {
  const p = paket(2, 12000);
  p.variants.push({ options: ['B'], price: 9000, available: false });
  assert.equal(L.paketAngebot(p, 4).betrag, 3 * 120);
  assert.equal(L.paketAngebot(produkt([['400cm', 3300]]), 20), null);
  assert.equal(L.paketAngebot(p, null), null);
});

test('Preis je m² von Paketware wie auf der Karte: Paketpreis / m² je Paket, auf Cent', () => {
  assert.equal(L.abPreisQm(paket(1.988, 10534)), 52.99);
  assert.equal(L.abPreisQm(paket(5.02, 14302)), 28.49);
  // Rollenware unveraendert: guenstigste Rollenbreite.
  assert.equal(L.abPreisQm(produkt([['400cm', 1799], ['500cm', 2299]])), 17.99);
});

test('Preisliste: Eintraege mit Stelle, Preisstufe je m², Auslauf zuletzt', () => {
  const liste = L.preisEintraege([
    ['rolle-guenstig', 1799, 0, 1799, 0],
    ['klick-teuer', 5299, 1.988, 10534, 0],
    ['klebe-guenstig', 2849, 5.02, 14302, 0],
    ['auslauf', 2000, 2.1, 4200, 1],
    ['ohne-preis', 0, 0, 0, 0]
  ]);
  assert.deepEqual(liste.map((e) => e.pos), [0, 1, 2, 3, 4]);
  assert.equal(liste[2].qm, 28.49);
  assert.equal(liste[2].paket, 5.02);
  assert.equal(liste[2].preis, 143.02);
  assert.equal(liste[3].auslauf, true);
  assert.equal(liste[4].qm, null);

  // Stufe bis 30 EUR/m²; ohne Preis faellt das Produkt heraus.
  assert.deepEqual(L.imBudget(liste, 30).map((e) => e.handle), ['rolle-guenstig', 'klebe-guenstig', 'auslauf']);
  // Grenze genau auf der Stufe gehoert dazu.
  assert.deepEqual(L.imBudget(liste, 28.49).map((e) => e.handle), ['rolle-guenstig', 'klebe-guenstig', 'auslauf']);
  assert.deepEqual(L.imBudget(liste, 17.99).map((e) => e.handle), ['rolle-guenstig']);
  // Regulaere Ware vor Auslauf.
  assert.deepEqual(L.regulaerZuerst(liste.slice(2, 4).reverse(), (e) => e.auslauf).map((e) => e.handle), ['klebe-guenstig', 'auslauf']);
});

// Preisliste wie aus ?view=boden-finder-preise (Klebe-, Klickvinyl, Rolle, teuer).
const vinylListe = () => L.preisEintraege([
  ['klebe-a', 3199, 4.87, 15579, 0],
  ['klick-b', 2490, 1.77, 4407, 0],
  ['rolle-c', 2999, 0, 2999, 0],
  ['klick-teuer', 5299, 1.988, 10534, 0]
]);

test('ca.-Betrag der Preisstufe bei Paketware: teuerster Raumpreis der Stufe in ganzen Paketen', () => {
  const liste = vinylListe();
  // Live 16.10.: 4 x 3 m bis 35 EUR/m². Flaeche x 1,05 x Stufe waeren ca. 440 EUR,
  // der Klebevinyl-Vorschlag kostet 3 Pakete a 4,87 m² = 467,37 EUR.
  const qmRolle = L.rollenFlaeche(400, 300);
  assert.equal(qmRolle, 13);
  assert.equal(L.paketRechnung(4.87, 155.79, 12).betrag, 467.37);
  assert.equal(L.stufenMaximum(liste, 35, 12, qmRolle), 470);
  // Bis 25 EUR/m² nur Klickvinyl: 12,6 m² / 1,77 = 8 Pakete = 352,56 EUR.
  assert.equal(L.stufenMaximum(liste, 25, 12, qmRolle), 360);
  // Rollenware ohne Raumseiten: Preis je m² x Rollenflaeche.
  assert.equal(L.stufenMaximum(liste.filter((e) => e.paket === 0), 35, 12, qmRolle), 390);
  // Glatte Betraege werden nicht um 10 EUR angehoben: 2 Pakete a 50 EUR.
  assert.equal(L.stufenMaximum(L.preisEintraege([['p', 2381, 2.1, 5000, 0]]), 25, 4, 4), 100);
  // Ohne Raumgroesse, ohne Liste oder ohne Treffer in der Stufe kein Betrag.
  assert.equal(L.stufenMaximum(liste, 35, null, null), null);
  assert.equal(L.stufenMaximum(null, 35, 12, 12), null);
  assert.equal(L.stufenMaximum(liste, 20, 12, 12), null);
});

test('ca.-Betrag der Preisstufe liegt nie unter einem Paketvorschlag der Stufe', () => {
  const liste = vinylListe();
  [25, 35, 45, 60].forEach((stufe) => {
    for (let qm = 0.5; qm <= 60; qm += 0.5) {
      const betrag = L.stufenMaximum(liste, stufe, qm, qm);
      const preise = L.imBudget(liste, stufe).filter((e) => e.paket > 0)
        // Wie der Vorschlag unter der Karte: paketAngebot() mit dem Paketpreis.
        .map((e) => L.paketAngebot(paket(e.paket, Math.round(e.preis * 100)), qm).betrag);
      preise.forEach((p) => assert.ok(betrag >= p, `bis ${stufe} €/m², ${qm} m²: ${betrag} < ${p}`));
      if (preise.length) assert.ok(betrag < Math.max(...preise, qm * 29.99) + 10);
    }
  });
});

// Gegenpruefung 29.12.2026: 4,5 x 6 m nannte die Stufe bis 70 EUR/m² "bis ca. 2.170 €" (Stufe x
// Flaeche), ein Vorschlag darin kostete ca. 2.586 €. Preise der Teppichboeden im Shop vom selben
// Tag, je Rollenbreiten Cent je m²[/Wunschmass], ohne Doppelte.
const TEPPICHBODEN = {
  '200': '2890 2990 3990 4290 4390 5190 6190 7995 8995',
  '200 400': '2290 2590 2790 3390 3799',
  '400': '2290/3090 2890 3295/3795 3890/5190 3990/5390 4090 4095/5095 4190/5690 4390/5890 4399/5890 4549/6090 4590/6190 4849/6490 4890 4890/6590 4990/6690 5090/6790 5099/6890 5199/6990 5495/6595 5590 5590/7490 5649/7590 5690/7690 5790/7790 5849/7890 5890 5990 5990/8090 5995/7595 6090/8190 6099 6190 6195/7795 6290/8490 6549/8790 6590 6590/8890 6595/8195 6690/8990 6749/9090 6990 6990/9490 7090/9490 7095/8695 7099 7099/9590 7290/9790 7549/10190 7590/10190 7590/10290 7690/10390 7790/10490 7849/10590 7899 7990 7990/10790 8195/10395 8199 8390/11290 8490/11490 8590/11590 8595/10795 8599/11590 8695/10895 8699 8890 8899 8990 8990/12090 8999',
  '400 500': '1649/2190 1990 2090 2590 2649/3590 2690 2790 2890/3890 2990 3090/4090 3099/4190 3190 3290 3295/3795 3390 3390/4490 3449/4590 3590/4790 3790/5090 3890 3890/5190 3990/5390 3999/5390 4090 4090/5490 4190 4395/5495 4490 4490/5990 4790/6390 5090/6790 5095/6395 5390/7290 5490/7390 5495/6595 5590/7490 5649/7590 5690/7590 5799 5995/7595 6090/8190 6290/8490 6490/8690 6495/8195 6590/8890 6690/8990 6749/9090 6890/9290 7099 7390/9890 7390/9990 7590/10190 7595/9295 7790/10490 7899 8199 8390/11290 8590/11590 8599 8695/10895 8790/11790 8899',
  '500': '3890/5290 3990/5390 5299/7190 5399/7290 5490/7390 5790/7790 5990/8090 7390/9990 7490/10090 7990/10790 8990/12090',
};
const teppiche = Object.entries(TEPPICHBODEN).flatMap(([breiten, preise]) => preise.split(' ').map((p) => {
  const [cent, wunsch] = p.split('/').map(Number);
  const paare = breiten.split(' ').map((b) => [`${b} cm`, cent]).concat(wunsch ? [['Wunschmaß', wunsch]] : []);
  return { cent, roh: ['t', cent, 0, cent, 0, paare, 0, 0, 0], karte: produkt(paare) };
}));

// Originale Methoden: Preisfrage oeffnen (die Antworten filtert wie bei Shopify der Preis) und Betraege lesen.
async function preisfrage(art, antworten) {
  const js = lesen('assets/tp-boden-finder.js');
  const knoten = (text = '') => ({
    kinder: [], attr: {}, textContent: text,
    appendChild(k) { this.kinder.push(k); }, setAttribute(k, v) { this.attr[k] = v; }, getAttribute(k) { return this.attr[k]; },
    removeAttribute() {}, addEventListener() {}, querySelector() { return this.kinder[1]; }
  });
  const context = vm.createContext({ ...L, URLSearchParams, Promise, el: (tag, klasse, text) => knoten(text), stufeText: String,
    holen: async (url) => antworten(new URL(url, 'https://shop.example').searchParams) });
  const ziel = knoten();
  const self = {
    s: { art, preis: null }, preisNr: 0, preisDaten: null, q: () => ziel, qa: () => ziel.kinder, auswahl: () => ({}),
    fehlerZeigen: () => assert.fail('Preisfrage gescheitert')
  };
  for (const name of ['rechnet', 'daten', 'preisListe', 'preisFlaeche', 'preiseZeigen', 'preiseBetraege']) {
    self[name] = vm.runInContext(`(${js.match(new RegExp(`Finder\\.prototype\\.${name} = (function \\([^)]*\\) \\{[\\s\\S]*?\\n  \\});`))[1]})`, context);
  }
  let raum = null;
  self.raum = () => raum;
  self.flaeche = () => raum && raum.laenge * raum.breite / 10000;
  self.preiseZeigen();
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  return (laenge, breite) => {
    raum = { laenge, breite };
    self.preiseBetraege();
    return Object.fromEntries(ziel.kinder.map((k) => [k.attr['data-bf-stufe'], k.kinder[1].textContent]));
  };
}

test('Preisstufen Teppichboden: kein Vorschlag liegt ueber dem Betrag seiner Stufe, bei keinem Raummass', async () => {
  const betraege = await preisfrage({ url: '/collections/teppichboden', wort: 'Teppichböden' }, (p) => {
    const bis = Number(p.get('filter.v.price.lte') || Infinity) * 100;
    const drin = teppiche.filter((x) => x.cent <= bis);
    const seite = Number(p.get('page') || 1);
    return { anzahl: drin.length, pro_seite: 50, preise: drin.slice((seite - 1) * 50, seite * 50).map((x) => x.roh) };
  });
  assert.equal(betraege(450, 600)[70], 'Ihr Raum: bis ca. 2.590 €');
  assert.equal(betraege(450, 600).egal, '');
  for (let a = 100; a <= 1000; a += 45) for (let b = 100; b <= a; b += 35) {
    const zeigt = betraege(a, b);
    for (const stufe of [20, 30, 45, 70]) {
      const teuer = Math.max(...teppiche.filter((x) => x.cent <= stufe * 100).map((x) => L.raumAngebot(x.karte, a, b).betrag));
      const bis = Number(zeigt[stufe].replace(/\D/g, ''));
      assert.ok(bis >= teuer, `${a} x ${b} cm, bis ${stufe} €/m²: "${zeigt[stufe]}", ein Vorschlag kostet ${teuer} €`);
    }
  }
});

test('Preisstufen Vinyl: Betrag weiter aus der einen Preisliste, Stufe im Browser gefiltert', async () => {
  const abrufe = [];
  const betraege = await preisfrage({ url: '/collections/vinyl', preis: 'rechnen', preis_stufen: '25, 35' }, (p) => {
    abrufe.push(p.toString());
    return { anzahl: 3, pro_seite: 250, preise: [['klick', 2490, 1.77, 4407, 0], ['klebe', 3199, 4.87, 15579, 0], ['teuer', 5299, 1.988, 10534, 0]] };
  });
  assert.deepEqual(abrufe, ['view=boden-finder-preise']);
  assert.deepEqual([betraege(400, 300)[25], betraege(400, 300)[35]], ['Ihr Raum: bis ca. 360 €', 'Ihr Raum: bis ca. 470 €']);
});

// Rollenware wie aus ?view=boden-finder-preise: [..., [[Breite, Cent]], Mindestlaenge cm, je 0,01 m²].
// Daneben das Produkt, wie es die Treffer-Ansicht fuer die Karte liefert.
const rollen = [
  // Nur 2 m breit, Mindestlaenge 8 m (homogener PVC-Boden, live 16.10.).
  { roh: ['pvc-2m', 4749, 0, 4749, 0, [['200cm', 4749]], 800, 0], karte: produkt([['200cm', 4749]], { min_cm: 800 }) },
  // 2 m und 4 m, ohne Mindestlaenge.
  { roh: ['rolle-2-4', 1999, 0, 1999, 0, [['200 cm', 1999], ['400 cm', 1999]], 0, 0], karte: produkt([['200 cm', 1999], ['400 cm', 1999]]) },
  // 5-m-Rolle teurer als die 4-m-Rolle.
  { roh: ['rolle-4-5', 1799, 0, 1799, 0, [['400 cm', 1799], ['500 cm', 2299]], 0, 0], karte: produkt([['400 cm', 1799], ['500 cm', 2299]]) },
  // Nur 4 m.
  { roh: ['rolle-4', 3290, 0, 3290, 0, [['400 cm', 3290]], 0, 0], karte: produkt([['400 cm', 3290]]) },
  // Preis je 0,01 m² (cm-genau abgerechnet).
  { roh: ['rolle-cm', 2500, 0, 25, 0, [['400 cm', 25]], 0, 1], karte: produkt([['400 cm', 25]], { cm_exact: true }) }
];

test('Preisliste: Rollenware bringt Breiten, Preise und Mindestlaenge fuer raumKandidaten mit', () => {
  const liste = L.preisEintraege(rollen.map((r) => r.roh).concat([
    ['klick', 2490, 1.77, 4407, 0],
    ['rolle-alt', 1799, 0, 1799, 0],
    ['rolle-wunsch', 3000, 0, 3000, 0, [['Wunschmaß', 4000], ['500cm', 3000]], 0, 0],
    ['ohne-breite', 3000, 0, 3000, 0, [['Wunschmaß', 4000]], 0, 0]
  ]));
  assert.equal(liste[0].rolle.min_cm, 800);
  assert.equal(liste[0].rolle.cm_exact, false);
  assert.deepEqual(liste[0].rolle.variants, [{ options: ['200cm'], price: 4749, available: true }]);
  assert.equal(liste[4].rolle.cm_exact, true);
  // Paketware und alte Eintraege ohne Rollendaten: kein Rollenprodukt.
  assert.equal(liste[5].rolle, null);
  assert.equal(liste[6].rolle, null);
  // Wunschmass faellt heraus; ohne Rollenbreite bleibt nichts.
  assert.deepEqual(liste[7].rolle.options[0].values, ['500cm']);
  assert.equal(liste[8].rolle, null);
  // Je Eintrag derselbe Raumpreis wie unter der Karte.
  rollen.forEach((r, i) => {
    assert.equal(L.raumAngebot(liste[i].rolle, 400, 300).betrag, L.raumAngebot(r.karte, 400, 300).betrag, r.roh[0]);
  });
});

test('ca.-Betrag der Preisstufe bei Rollenware: guenstigster Weg je Rolle, auch Bahnen mit Naht', () => {
  const liste = L.preisEintraege(rollen.map((r) => r.roh));
  const raum = { laenge: 400, breite: 300 };
  const qmRolle = L.rollenFlaeche(400, 300);
  // Live 16.10., 4 x 3 m bis 60 EUR/m²: Preis je m² x 13 m² waeren ca. 620 EUR,
  // die 2-m-Rolle kostet aber 2 Bahnen mit Naht x 3,1 m, angehoben auf 8 m am Stueck (die
  // Mindestlaenge) x 2 m = 16 m² = 759,84 EUR.
  const naht = L.raumAngebot(liste[0].rolle, 400, 300);
  assert.equal(naht.naht, true);
  assert.equal(naht.qm, 16);
  assert.equal(L.stufenMaximum(liste, 60, 12, qmRolle), 620);
  assert.equal(L.stufenMaximum(liste, 60, 12, qmRolle, raum), 760);
  // Bis 35 EUR/m²: 4-m-Rolle zu 32,90 x 4 x 3,1 m -> 13 m² = 427,70 EUR.
  assert.equal(L.stufenMaximum(liste, 35, 12, qmRolle, raum), 430);
  // 3,5 x 4,5 m: rollenFlaeche rechnet mit der 5-m-Rolle (5 x 3,6 = 18 m²), die
  // Rollen ohne 5 m brauchen 4 x 4,6 = 18,4 -> 19 m².
  assert.equal(L.rollenFlaeche(350, 450), 18);
  assert.equal(L.stufenMaximum(liste, 20, 15.75, 18, { laenge: 350, breite: 450 }), 380);
  // 7 x 5 m: nur die 5-m-Rolle passt quer, und die kostet 22,99 statt 17,99.
  assert.equal(L.stufenMaximum(liste.slice(2, 3), 20, 35, L.rollenFlaeche(700, 500), { laenge: 700, breite: 500 }), 830);
  // Nur Flaeche ohne Laenge und Breite: Preis je m² x Flaeche wie unter der Karte.
  assert.equal(L.stufenMaximum(liste, 35, 12, 12, null), 400);
});

test('ca.-Betrag der Preisstufe liegt nie unter einem Rollen- oder Paketvorschlag der Stufe', () => {
  const liste = L.preisEintraege(rollen.map((r) => r.roh).concat([
    ['klebe-a', 3199, 4.87, 15579, 0],
    ['klick-b', 2490, 1.77, 4407, 0],
    ['klick-teuer', 5299, 1.988, 10534, 0]
  ]));
  const karten = rollen.map((r) => r.karte);
  for (const stufe of [20, 25, 35, 45, 60]) {
    for (let a = 100; a <= 1000; a += 70) {
      for (let b = 100; b <= 800; b += 90) {
        const flaeche = (a * b) / 10000;
        const betrag = L.stufenMaximum(liste, stufe, flaeche, L.rollenFlaeche(a, b), { laenge: a, breite: b });
        const drin = L.imBudget(liste, stufe);
        const preise = drin.filter((e) => e.paket > 0)
          .map((e) => L.paketAngebot(paket(e.paket, Math.round(e.preis * 100)), flaeche).betrag)
          .concat(drin.filter((e) => e.rolle).map((e) => L.raumAngebot(karten[e.pos], a, b).betrag));
        preise.forEach((p) => assert.ok(betrag >= p, `bis ${stufe} €/m², ${a} x ${b} cm: ${betrag} < ${p}`));
        // Hoechstens bis zur naechsten vollen 10 EUR darueber.
        if (preise.length) assert.ok(betrag < Math.max(...preise) + 10, `bis ${stufe} €/m², ${a} x ${b} cm: ${betrag}`);
      }
    }
  }
});

test('Preis-Ansicht liefert Rollenbreiten und Mindestlaenge wie die Treffer-Ansicht', () => {
  const daten = lesen('sections/tp-boden-finder-daten.liquid');
  const preise = daten.slice(daten.indexOf('"preise": ['), daten.indexOf('{%- endpaginate -%}'));
  // Breitenoption nur bei Rollenware, Paare ohne Doppelte, Mindestlaenge wie in der Treffer-Ansicht.
  assert.match(preise, /if bf_qm == 0\s+for bf_opt in product\.options_with_values/);
  assert.match(preise, /unless bf_rolle contains bf_paar/);
  assert.match(preise, /mindestlaenge_lfm\.value \| times: 100 \| round/);
  assert.match(preise, /\[\{\{ bf_rolle \}\}\], \{\{ bf_min_cm \| json \}\}, \{% if product\.metafields\.custom\.preis_pro_001_qm\.value == true %\}1/);
});

test('Kartenseite der Treffer-Ansicht aus der Stelle in der Kollektion', () => {
  assert.equal(L.kartenSeite(0, 8), 1);
  assert.equal(L.kartenSeite(7, 8), 1);
  assert.equal(L.kartenSeite(8, 8), 2);
  assert.equal(L.kartenSeite(250, 8), 32);
});

test('Optik-Namen mit Dekorbild', () => {
  const n = L.optikNamen('Holzdekore = Holzoptik | Dielen | holz\nSalz und Pfeffer = Salz und Pfeffer | fein gesprenkelt | Punkte');
  assert.equal(n['holzdekore'].bild, 'holz');
  assert.equal(n['salz und pfeffer'].bild, 'punkte');
  assert.equal(L.optikNamen('Bis 5 mm = Kurzflor')['bis 5 mm'].bild, '');
});

test('Optiken in der Reihenfolge der Namen, nicht alphabetisch wie Shopify', () => {
  const namen = L.optikNamen('Holzdekore = Holzoptik | | holz\nSteindekore = Steinoptik | | stein');
  const werte = ['Fliesendekore', 'Holzdekore', 'Salz und Pfeffer', 'Steindekore'].map((label) => ({ label }));
  assert.deepEqual(L.optikReihenfolge(werte, namen).map((w) => w.label), ['Holzdekore', 'Steindekore', 'Fliesendekore', 'Salz und Pfeffer']);
  // Teppichboden: Filterreihenfolge = Namensreihenfolge, bleibt also gleich.
  const flor = L.optikNamen('Bis 5 mm = Kurzflor\nÜber 5 bis unter 10 mm = Mittelflor\nAb 10 mm = Hochflor');
  const fw = ['Bis 5 mm', 'Über 5 bis unter 10 mm', 'Ab 10 mm'].map((label) => ({ label }));
  assert.deepEqual(L.optikReihenfolge(fw, flor), fw);
});

test('Filteradresse mit Seite fuer die Treffer- und Preis-Ansicht', () => {
  const u = new URL(L.filterUrl('/collections/vinylboden-1', {}, { view: 'boden-finder-preise', seite: 3 }), 'https://example.test');
  assert.equal(u.searchParams.get('page'), '3');
  assert.equal(L.filterUrl('/collections/vinylboden-1', {}, { seite: 1 }), '/collections/vinylboden-1');
});

test('Vinyl im Finder: gleiche Bodenarten in allen Templates, Preis je m² gerechnet', () => {
  const finder = ['templates/index.json', 'templates/collection.teppichboden.json', 'templates/collection.vinylboden.json']
    .map((pfad) => [pfad, template(pfad).sections.tp_boden_finder]);
  const vinyl = finder.map(([pfad, s]) => {
    assert.ok(s, pfad + ': Boden-Finder fehlt');
    return s.blocks.art_vinyl.settings;
  });
  vinyl.forEach((v) => assert.deepEqual(v, vinyl[0]));
  const v = vinyl[0];
  assert.equal(v.status, 'aktiv');
  assert.equal(v.kollektion, 'vinylboden-1');
  // Paketpreis ist kein Preis je m²: nie per Shopify-Preisfilter.
  assert.equal(v.budget_preis, 'rechnen');
  assert.deepEqual(L.preisStufen(v.preis_stufen), [25, 35, 45, 60]);
  assert.equal(v.optik_filter, 'filter.p.m.custom.optik');
  assert.equal(v.raum_filter, 'filter.p.m.custom.arten');
  // Teppichboden bleibt beim Shopify-Preisfilter.
  finder.forEach(([, s]) => assert.notEqual(s.blocks.art_teppichboden.settings.budget_preis, 'rechnen'));
  // Der Preisfilter der Vinyl-Kategorie bleibt ausgeblendet.
  assert.match(lesen('snippets/tp-preisfilter-versteckt.liquid'), /tp_pv_aus = '[^']*\bvinylboden-1\b/);
});

test('Ansichten des Finders: Preise je m² in eigener Ansicht, Treffer-Seitengroesse bekannt', () => {
  const preise = template('templates/collection.boden-finder-preise.json');
  assert.equal(preise.layout, false);
  assert.equal(preise.sections.daten.settings.preise, true);
  const treffer = template('templates/collection.boden-finder-treffer.json');
  assert.equal(treffer.sections.daten.settings.treffer, true);
  const daten = lesen('sections/tp-boden-finder-daten.liquid');
  assert.match(daten, /"pro_seite": \{\{ bf_max \| json \}\}/);
  assert.match(daten, /"qm_paket":/);
  // Preis je m² wie snippets/price.liquid: Paketpreis / qm_pro_paket, gerundet.
  assert.match(daten, /divided_by: bf_qm \| round/);
  assert.match(lesen('snippets/price.liquid'), /divided_by: sqm_per_package \| round/);
});
