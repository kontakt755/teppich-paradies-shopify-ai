import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { raummassPreis as raummassPreisLib, maxBreiteCm as maxBreiteLib } from '../../scripts/masstepich/lib.mjs';

// Das Asset ist ein Browser-Skript (UMD an globalThis) - einmal laden.
createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const M = globalThis.TPMass;

test('A: 4,00 x 2,50 m ergibt 10 m² und 13 lfm Kante', () => {
  assert.equal(M.flaecheM2(400, 250), 10);
  assert.equal(M.umfangM('rechteck', 400, 250), 13);
});

test('B: rund und oval nach umschliessendem Rechteck abgerechnet', () => {
  assert.equal(M.abrechnungsflaecheM2('rund', 200, 999), 4);
  assert.equal(M.abrechnungsflaecheM2('oval', 200, 300), 6);
  assert.ok(M.echteFlaecheM2('rund', 200) < 4);
  assert.equal(M.umfangM('rund', 200).toFixed(4), (Math.PI * 2).toFixed(4));
  // Ellipse 3 x 2 m: Ramanujan ~ 7,93 m
  assert.equal(M.umfangM('oval', 200, 300).toFixed(2), '7.93');
});

test('C: Mengen - volle m² aufgerundet, 0,01 m² ohne Gleitkommafehler', () => {
  assert.equal(M.mengeVolleM2(6.66), 7);
  assert.equal(M.mengeVolleM2(7), 7);
  assert.equal(M.mengeVolleM2(0.2), 1);
  assert.equal(M.mengeHundertstelM2(4 * 1.5), 600);
  assert.equal(M.mengeHundertstelM2(0.07 * 100 / 100), 7);
  assert.equal(M.mengeHundertstelM2((333 * 200) / 10000), 666);
});

test('D: Raummass +35 % auf Cent gerundet - Asset und Skript identisch', () => {
  assert.equal(M.raummassPreis(84.9, 35), 114.62);
  for (const p of [9.99, 19.9, 34.5, 49.95, 84.9, 129]) {
    assert.equal(M.raummassPreis(p, 35), raummassPreisLib(p, 35), String(p));
  }
});

test('E: Cover 10 cm schmaler als die Rolle, sonst volle Breite', () => {
  assert.equal(M.maxBreiteCm(400, 'cover'), 390);
  assert.equal(M.maxBreiteCm(500, 'cover'), 490);
  assert.equal(M.maxBreiteCm(400, 'ketteln'), 400);
  for (const art of ['cover', 'ketteln', 'einfassband', 'paspelband']) {
    assert.equal(M.maxBreiteCm(400, art), maxBreiteLib(400, art));
  }
});

test('F: Masspruefung - kurze Seite in die Rolle, lange bis 10 m', () => {
  const g = { maxW: 400, maxL: 1000 };
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 250, l: 400, ...g }), []);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 500, l: 300, ...g }), [], 'gedreht passt');
  assert.equal(M.pruefeMasse({ form: 'rechteck', w: 450, l: 500, ...g }).length, 1);
  assert.equal(M.pruefeMasse({ form: 'rechteck', w: 300, l: 1001, ...g }).length, 1);
  assert.equal(M.pruefeMasse({ form: 'rechteck', w: 40, l: 300, ...g }).length, 1);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 250, l: 0, ...g }), ['Bitte die Länge eingeben.']);
  assert.deepEqual(M.pruefeMasse({ form: 'rund', w: 390, maxW: 390 }), []);
  assert.equal(M.pruefeMasse({ form: 'rund', w: 400, maxW: 390 }).length, 1);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 0, l: 0, ...g }), ['Bitte Maße eingeben.']);
});

test('G: Mindestpreis hebt die Menge an, sonst nicht', () => {
  // 1 m² bei 0,50 € je 0,01 m² = 50 €; Mindestpreis 79 € -> 158 Einheiten
  assert.equal(M.mengeMitMindestpreis(1, 50, 7900), 158);
  assert.equal(M.mengeMitMindestpreis(10, 50, 7900), 1000);
  assert.equal(M.mengeMitMindestpreis(1, 50, 0), 100);
});

test('I: Kettelteppich - Kante zentimetergenau, Preis aus beiden Zeilen', () => {
  // 2,00 x 3,00 m: Umfang 10,00 m -> 1000 Einheiten a 0,19 EUR = 190,00 EUR
  assert.equal(M.kanteEinheiten(M.umfangM('rechteck', 200, 300)), 1000);
  // 2,37 x 3,68 m: 12,10 m -> 1210 Einheiten, kein Aufrunden auf 13 m
  assert.equal(M.kanteEinheiten(M.umfangM('rechteck', 237, 368)), 1210);
  assert.equal(M.kanteEinheiten(0), 0);

  // Material 6,00 m2 zu 0,89 EUR je 0,01 m2 = 534,00 EUR, Kante 190,00 EUR
  const material = M.mengeHundertstelM2(M.abrechnungsflaecheM2('rechteck', 200, 300)) * 89;
  const kante = M.kanteEinheiten(M.umfangM('rechteck', 200, 300)) * 19;
  assert.equal(material, 53400);
  assert.equal(kante, 19000);

  // Mindestauftragswert 99 EUR gilt fuer beide Zeilen zusammen: die Kante
  // zaehlt mit, nur der Rest hebt die Materialmenge an.
  const kleinKante = M.kanteEinheiten(M.umfangM('rechteck', 50, 100)) * 19; // 3,00 m = 57,00 EUR
  assert.equal(kleinKante, 5700);
  const menge = M.mengeMitMindestpreis(0.5, 89, Math.max(0, 9900 - kleinKante));
  assert.equal(menge * 89 + kleinKante >= 9900, true);
  // ohne Kettelzeile bliebe der volle Mindestpreis stehen
  assert.ok(M.mengeMitMindestpreis(0.5, 89, 9900) * 89 >= 9900);
});

test('J: Piumera-Faelle - Mindestpreis 50x50, Kettel 200x300, Rotation 350x420', () => {
  // 50 x 50 cm: 0,25 m² = 25 x 0,89 = 22,25 EUR, Kante 2,00 m = 38,00 EUR.
  // 60,25 < 99 -> Material auf ceil((9900 - 3800) / 89) = 69 Einheiten
  // (0,69 m²) angehoben; 69 x 0,89 + 38,00 = 99,41 EUR.
  const fl = M.abrechnungsflaecheM2('rechteck', 50, 50);
  assert.equal(M.mengeHundertstelM2(fl), 25);
  const kante = M.kanteEinheiten(M.umfangM('rechteck', 50, 50));
  assert.equal(kante, 200);
  const menge = M.mengeMitMindestpreis(fl, 89, Math.max(0, 9900 - kante * 19));
  assert.equal(menge, 69);
  assert.equal(menge * 89 + kante * 19, 9941);
  // Abgerechnete Flaeche (Warenkorb-Property) ist die Menge, nicht der Wunsch.
  assert.equal(menge / 100, 0.69);
  assert.equal(menge > M.mengeHundertstelM2(fl), true, 'Mindestpreis angewendet');

  // 200 x 300 gekettelt: 600 Einheiten Material, 1000 Einheiten Kante.
  assert.equal(M.mengeMitMindestpreis(M.abrechnungsflaecheM2('rechteck', 200, 300), 89, 9900), 600);
  assert.equal(M.kanteEinheiten(M.umfangM('rechteck', 200, 300)), 1000);

  // 350 x 420 und 420 x 350 bei max 400 x 600: beide gueltig (kurze Seite in
  // die Rolle), 14,70 m² = 1470 Einheiten, Kante 15,40 m = 1540 Einheiten.
  const g = { maxW: 400, maxL: 600 };
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 350, l: 420, ...g }), []);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 420, l: 350, ...g }), []);
  assert.equal(M.mengeHundertstelM2(M.abrechnungsflaecheM2('rechteck', 350, 420)), 1470);
  assert.equal(M.kanteEinheiten(M.umfangM('rechteck', 420, 350)), 1540);
  assert.equal(M.pruefeMasse({ form: 'rechteck', w: 401, l: 420, ...g }).length, 1);
});

test('H: Rolle und Rollenanzahl', () => {
  assert.equal(M.rolleFuer(380, [500, 400, 200]), 400);
  assert.equal(M.rolleFuer(401, [400, 500]), 500);
  assert.equal(M.rolleFuer(501, [400, 500]), null);
  assert.equal(M.rollenAnzahl(10, 18.75), 1);
  assert.equal(M.rollenAnzahl(18.76, 18.75), 2);
  assert.equal(M.rollenAnzahl(10, 0), 0);
});

test('Gewichtsgrenze: kg nach abgerechneter Flaeche, ohne kg/m2 keine Grenze', () => {
  assert.equal(M.gewichtKg('rechteck', 200, 300, 4.4).toFixed(2), '26.40');
  assert.equal(M.gewichtKg('rechteck', 200, 300, 0), 0);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 200, l: 300, maxW: 200, maxL: 600, maxKg: 30, kgProQm: 4.4 }), []);
  const f = M.pruefeMasse({ form: 'rechteck', w: 200, l: 400, maxW: 200, maxL: 600, maxKg: 30, kgProQm: 4.4 });
  assert.equal(f.length, 1);
  assert.match(f[0], /30 kg/);
  assert.match(f[0], /6,81 m²/);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 200, l: 400, maxW: 200, maxL: 600 }), []);
});

test('Kettelung als eigene Zeile nur bei Ketteln ohne Inklusiv-Kante (service.kante_inklusive)', () => {
  assert.equal(M.kettelSeparat('ketteln'), true, 'Feld fehlt: wie bisher');
  assert.equal(M.kettelSeparat('ketteln', null), true);
  assert.equal(M.kettelSeparat('ketteln', false), true);
  assert.equal(M.kettelSeparat('ketteln', true), false);
  assert.equal(M.kettelSeparat('ketteln', 'true'), true, 'nur echtes true zaehlt - fail closed');
  for (const art of ['cover', 'einfassband', 'paspelband', 'fertig']) {
    assert.equal(M.kettelSeparat(art, false), false, art);
    assert.equal(M.kettelSeparat(art, true), false, art);
  }
});

test('summeCent: Endpreis der Kantenkacheln rechnet wie der Konfigurator', () => {
  // Gekettelt inklusive, 79 EUR/m2 = 79 Cent je 0,01 m2: 200 x 300 cm = 600 Einheiten.
  assert.equal(M.summeCent({ form: 'rechteck', w: 200, l: 300, preisCent: 79, mindestCent: 9900, kettelCent: 0 }), 47400);
  // Kettelung separat (19 Cent je 0,01 lfm): 10 m Kante = 1000 Einheiten.
  assert.equal(M.summeCent({ form: 'rechteck', w: 200, l: 300, preisCent: 44, mindestCent: 9900, kettelCent: 19 }), 26400 + 19000);
  // Mindestpreis hebt nur das Material an, die Kante zaehlt mit - wie Test G.
  assert.equal(M.summeCent({ form: 'rechteck', w: 50, l: 50, preisCent: 89, mindestCent: 9900, kettelCent: 19 }), 9941);
  assert.equal(M.summeCent({ form: 'rechteck', w: 50, l: 50, preisCent: 79, mindestCent: 9900, kettelCent: 0 }), 126 * 79);
  // Pauschale je Teppich kommt obendrauf, rund nach umschliessendem Quadrat.
  assert.equal(M.summeCent({ form: 'rechteck', w: 100, l: 100, preisCent: 50, mindestCent: 0, kettelCent: 0, pauschaleCent: 1499 }), 6499);
  assert.equal(M.summeCent({ form: 'rund', w: 200, l: 0, preisCent: 79, mindestCent: 0, kettelCent: 0 }), 400 * 79);
});

test('Rollenzuschnitt: Verbrauch der 4-m-Rolle und passende Bundle-Variante (25-cm-Raster)', () => {
  const v = [];
  for (let cm = 50; cm <= 1000; cm += 25) v.push({ id: cm, cm, available: cm <= 2000 });
  // 2 x 3 m passt quer: nur die kuerzere Seite wird abgeschnitten.
  assert.deepEqual(M.rollenZuschnitt('rechteck', 200, 300, 400, v), { verbrauchCm: 200, variante: v[6], ausreichend: true });
  assert.equal(M.rollenZuschnitt('rechteck', 300, 200, 400, v).verbrauchCm, 200);
  // 4 x 2 m: laengere Seite = Rollenbreite, 2 m Verbrauch.
  assert.equal(M.rollenZuschnitt('rechteck', 400, 200, 400, v).verbrauchCm, 200);
  // 2,5 x 7 m: laengere Seite passt nicht quer, 7 m Verbrauch.
  assert.equal(M.rollenZuschnitt('rechteck', 250, 700, 400, v).variante.cm, 700);
  // Angefangene 25 cm reservieren die naechste Variante: 201 cm -> 225 cm.
  assert.equal(M.rollenZuschnitt('rechteck', 201, 301, 400, v).variante.cm, 225);
  // Mindestmass 50 cm, rund nach umschliessendem Quadrat.
  assert.equal(M.rollenZuschnitt('rechteck', 50, 50, 400, v).variante.cm, 50);
  assert.equal(M.rollenZuschnitt('rund', 180, 999, 400, v).variante.cm, 200);
  // Breiter als die Rolle: kein Zuschnitt.
  assert.equal(M.rollenZuschnitt('rechteck', 410, 500, 400, v), null);
  // Laenger als das Bundle-Raster (10 m): Variante fehlt, nicht ausreichend.
  const zuLang = M.rollenZuschnitt('rechteck', 300, 1010, 400, v);
  assert.equal(zuLang.variante, null);
  assert.equal(zuLang.ausreichend, false);
  // Bestand reicht nicht: Variante ist nicht verfuegbar.
  const knapp = v.map(x => ({ ...x, available: x.cm <= 300 }));
  assert.equal(M.rollenZuschnitt('rechteck', 250, 700, 400, knapp).ausreichend, false);
  assert.equal(M.rollenZuschnitt('rechteck', 300, 400, 400, knapp).ausreichend, true);
  // Ungueltige Eingaben.
  assert.equal(M.rollenZuschnitt('rechteck', 0, 300, 400, v), null);
  assert.equal(M.rollenZuschnitt('rechteck', 200, 300, 0, v), null);
});

test('Gerichtete Restrolle: feste Quer-/Längsmaße und breitenabhängiges m²-Raster', () => {
  const v = [200, 300, 325].map(cm => ({ id: cm, cm, available: true }));
  assert.equal(M.rollenZuschnitt('rechteck', 200, 300, 400, v, 'laengs').verbrauchCm, 300);
  assert.equal(M.rollenZuschnitt('rechteck', 200, 301, 400, v, 'laengs').variante.cm, 325);
  assert.equal(M.rollenZuschnitt('rechteck', 500, 300, 400, v, 'laengs'), null);
  assert.equal(M.rollenZuschnitt('rechteck', 200, 300, 400, v, 'unbekannt'), null);
  const v5 = [300, 320].map(cm => ({ id: cm, cm, available: true }));
  assert.equal(M.rollenZuschnitt('rechteck', 200, 301, 500, v5, 'laengs').variante.cm, 320);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 400, l: 100, maxW: 400, maxL: 150, richtung: 'laengs' }), []);
  assert.notDeepEqual(M.pruefeMasse({ form: 'rechteck', w: 500, l: 300, maxW: 400, maxL: 1000, richtung: 'laengs' }), []);
  assert.notDeepEqual(M.pruefeMasse({ form: 'rund', w: 200, maxW: 400, maxL: 150, richtung: 'laengs' }), []);
});

// Zentrale Aktion: Abzug wie Shopify im Warenkorb - je Einheit auf den Cent abgerundet.
test('Aktionsabzug: je Einheit abgerundet, Service nur wenn der Rabatt ihn trifft', () => {
  // Gemessen am Live-Warenkorb 03.12.2026: 368 x 0,88 EUR bei 19,1 % = 58,88 EUR Abzug.
  assert.equal(M.aktionAbzugCent({ menge: 368, preisCent: 88, promille: 191 }), 5888);
  // 0,26 EUR x 15 % = 3,9 -> 3 Cent je Einheit (deshalb rechnet Shopify mit 19,1 %).
  assert.equal(M.aktionAbzugCent({ menge: 600, preisCent: 26, promille: 150 }), 1800);
  assert.equal(M.aktionAbzugCent({ menge: 600, preisCent: 26, promille: 191 }), 2400);
  const o = { menge: 120, preisCent: 50, kanteEinheiten: 460, kettelCent: 19, pauschaleCent: 4900, promille: 191 };
  assert.equal(M.aktionAbzugCent(o), 120 * 9);
  assert.equal(M.aktionAbzugCent({ ...o, service: true }), 120 * 9 + 460 * 3 + 935);
  for (const promille of [0, -5, 1000, undefined, 'x']) assert.equal(M.aktionAbzugCent({ ...o, promille }), 0);
});
