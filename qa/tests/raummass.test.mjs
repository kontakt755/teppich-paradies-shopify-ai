/*
  Tests fuer den Raummass-Helfer (assets/tp-raummass.js): Bestellmass aus
  Raummassen fuer Rollenware und Raumliste fuer Paketware. Das Asset haengt
  sich unter Node an globalThis, der DOM-Teil laeuft nur im Browser.
*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

createRequire(import.meta.url)('../../assets/tp-raummass.js');
const RM = globalThis.TPRaummass;

test('leseCm: ohne Einheit immer cm, Meter nur mit m (#3014)', () => {
  assert.equal(RM.leseCm('350').cm, 350);
  assert.equal(RM.leseCm('3,5 m').cm, 350);
  assert.equal(RM.leseCm('3.5 m').cm, 350);
  assert.equal(RM.leseCm('5m').cm, 500);
  assert.equal(RM.leseCm('420cm').cm, 420);
  assert.equal(RM.leseCm('50').cm, 50);
  assert.equal(RM.leseCm('5000').cm, 5000);
  assert.ok(RM.leseCm('').leer);
  assert.ok(RM.leseCm('abc').fehler);
  // Keine Heuristik "kleine Zahl = Meter": 1, 3,5, 10, 20, 30 und 49 sind
  // alle Zentimeter und damit alle gleich zu klein.
  for (const t of ['0', '1', '3,5', '10', '20', '30', '49', '5001']) {
    assert.ok(RM.leseCm(t).fehler, t + ' ist ausserhalb 50 bis 5000 cm');
  }
  assert.ok(RM.leseCm('0,4 m').fehler, '40 cm');
});

test('fehlerText: nennt bei kleiner Zahl ohne Einheit die Meter-Schreibweise', () => {
  assert.match(RM.fehlerText(['3,5', '']), /zwischen 50 und 5000 cm.*„3,5 m“/);
  assert.match(RM.fehlerText(['', '20']), /„20 m“/);
  for (const t of [['0', ''], ['9999', ''], ['abc', ''], ['0,4 m', ''], ['', '']]) {
    assert.doesNotMatch(RM.fehlerText(t), /Meter/);
    assert.match(RM.fehlerText(t), /zwischen 50 und 5000 cm/);
  }
});

test('Meterware: Artikelbeispiel 350 x 550 -> 400 x 560 mit 10 cm Zugabe', () => {
  const v = RM.rolleVorschlag({ breite: 350, laenge: 550, rollen: [400, 500], raum: false });
  assert.deepEqual([v.empfohlen.art, v.empfohlen.breite, v.empfohlen.laenge], ['meter', 400, 560]);
  assert.deepEqual([v.genau.breite, v.genau.laenge], [400, 550]);
  assert.equal(v.raumM2, 19.25);
});

test('Meterware: gedreht auf 500 gewinnt bei 350 x 480', () => {
  const v = RM.rolleVorschlag({ breite: 350, laenge: 480, rollen: [400, 500], raum: false });
  assert.equal(v.empfohlen.breite, 500);
  assert.equal(v.empfohlen.laenge, 360);
  assert.equal(v.empfohlen.gedreht, true);
});

test('Raummass: mit Zugabe je Seite, ohne Zugabe exakt', () => {
  const v = RM.rolleVorschlag({ breite: 350, laenge: 550, rollen: [400, 500], raum: true, maxRaum: 495 });
  assert.deepEqual([v.empfohlen.art, v.empfohlen.breite, v.empfohlen.laenge], ['raum', 360, 560]);
  assert.deepEqual([v.genau.art, v.genau.breite, v.genau.laenge], ['raum', 350, 550]);
});

test('Raummass: laengere Seite als Breite wird gedreht', () => {
  const v = RM.rolleVorschlag({ breite: 600, laenge: 300, rollen: [400, 500], raum: true, maxRaum: 495 });
  assert.equal(v.genau.breite, 300);
  assert.equal(v.genau.laenge, 600);
  assert.equal(v.genau.gedreht, true);
});

test('Raummass zu breit mit Zugabe -> Meterware; 490 bei 500er-Rolle auch genau kein Raummass', () => {
  const v = RM.rolleVorschlag({ breite: 490, laenge: 600, rollen: [400, 500], raum: true, maxRaum: 495 });
  assert.equal(v.empfohlen.art, 'meter');
  assert.equal(v.empfohlen.breite, 500);
  // Seit 2026-10-02: 490 ist fast die volle 500er-Rolle -> Meterware, nicht Raummass.
  assert.deepEqual([v.genau.art, v.genau.breite, v.genau.laenge], ['meter', 500, 600]);
});

test('Beide Seiten breiter als jede Rolle -> Naht', () => {
  const v = RM.rolleVorschlag({ breite: 600, laenge: 700, rollen: [400, 500], raum: true, maxRaum: 495 });
  assert.equal(v.naht, true);
});

test('Raumliste: Summe, leere Zeilen, Fehler', () => {
  assert.deepEqual(RM.summeRaeume([{ breite: '350', laenge: '420' }, { breite: '2,5 m', laenge: '3 m' }]), { m2: 22.2, raeume: 2, fehler: false });
  assert.equal(RM.summeRaeume([{ breite: '', laenge: '' }]).raeume, 0);
  // Issue 3571: aufrunden, sonst fehlt am Rand ein Gebinde (10,0033 m² bei 10 m² je Gebinde).
  assert.equal(RM.summeRaeume([{ breite: '167', laenge: '599' }]).m2, 10.01);
  assert.equal(RM.summeRaeume([{ breite: '167', laenge: '599' }, { breite: '1 m', laenge: '1 m' }]).m2, 11.01);
  // Glatte Flaechen bleiben glatt, auch wo Gleitkomma knapp daneben laege (4,86 m²).
  for (const [b, l, qm] of [['400', '250', 10], ['243', '200', 4.86], ['350', '420', 14.7], ['50', '50', 0.25]]) {
    assert.equal(RM.summeRaeume([{ breite: b, laenge: l }]).m2, qm);
  }
  assert.equal(RM.summeRaeume([{ breite: '350', laenge: '' }]).fehler, true);
});

// Preise wie Piumera (2026-10-02): Meterware 55,90 €/m², Raummass 75,00 €/m²,
// abgerechnet in vollen m² (kein preis_pro_001_qm).
const piumera = (art, b, l) => Math.ceil(b * l / 10000) * (art === 'raum' ? 75 : 55.9);

test('Preisvergleich: 350 x 450 -> Meterware gedreht auf der 500er-Rolle statt Raummass', () => {
  // Fall aus der Rueckmeldung des Inhabers: vorher Raummass 360 x 460 (1.275 EUR).
  const v = RM.rolleVorschlag({ breite: 350, laenge: 450, rollen: [400, 500], raum: true, maxRaum: 495, preis: piumera });
  assert.deepEqual([v.empfohlen.art, v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.gedreht], ['meter', 500, 360, true]);
  assert.equal(v.empfohlen.preis, 18 * 55.9);
  assert.deepEqual([v.alternative.art, v.alternative.breite, v.alternative.laenge], ['raum', 360, 460]);
  assert.equal(v.alternative.preis, 17 * 75);
});

test('Preisvergleich: schmaler Flur 120 x 600 -> Raummass lohnt sich', () => {
  const v = RM.rolleVorschlag({ breite: 120, laenge: 600, rollen: [400, 500], raum: true, maxRaum: 495, preis: piumera });
  assert.equal(v.empfohlen.art, 'raum');
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge], [130, 610]);
  assert.equal(v.alternative.art, 'meter');
  assert.ok(v.alternative.preis > v.empfohlen.preis);
});

test('Preisvergleich: Variante ohne Preis faellt raus', () => {
  const ohneRaum = (art, b, l) => (art === 'raum' ? 0 : piumera(art, b, l));
  const v = RM.rolleVorschlag({ breite: 120, laenge: 600, rollen: [400, 500], raum: true, maxRaum: 495, preis: ohneRaum });
  assert.equal(v.empfohlen.art, 'meter');
  assert.equal(v.alternative, null);
});

test('Sweetspot Piumera: Raummass erst unter etwa 3/4 der Rollenbreite', () => {
  // Raum laenger als jede Rolle (kein Drehen): (Breite + 10) * 75 < 400 * 55,90
  // -> Raummass lohnt bis etwa 288 cm Breite.
  const bei = (b) => RM.rolleVorschlag({ breite: b, laenge: 650, rollen: [400, 500], raum: true, maxRaum: 495, preis: piumera }).empfohlen.art;
  assert.equal(bei(250), 'raum');
  assert.equal(bei(320), 'meter');
});

// Dielenoptik (Vinyl von der Rolle, 200/400 cm, ohne Raummass): das Muster
// laeuft entlang der Rollenlaenge, der Helfer darf nicht drehen.
const vinyl = (art, b, l) => (art === 'meter' ? Math.round(b * l / 100) / 100 * 24.9 : 0);

test('Dielen entlang der Raumlaenge: 180 x 400 -> 200er-Rolle, 200 x 410', () => {
  const v = RM.rolleVorschlag({ breite: 180, laenge: 400, rollen: [200, 400], raum: false, preis: vinyl, richtung: 'laenge' });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.gedreht], [200, 410, false]);
  // Quer waere billiger (400 x 190), steht aber nur als andere Richtung da.
  assert.deepEqual([v.andereRichtung.breite, v.andereRichtung.laenge, v.andereRichtung.gedreht], [400, 190, true]);
  assert.equal(v.alternative, null);
});

test('Dielen entlang der Raumbreite: 400 x 500 -> 400er-Rolle quer, 400 x 510 gedreht ist falsch', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 500, rollen: [200, 400], raum: false, preis: vinyl, richtung: 'breite' });
  // Muster entlang der Breite (400): geschnittene Laenge 410, Rolle muss 500 abdecken -> gibt es nicht.
  assert.equal(v.naht, true);
  assert.deepEqual([v.andereRichtung.breite, v.andereRichtung.laenge], [400, 510]);
});

test('Dielen entlang der Raumlaenge: 400 x 500 -> 400 x 510', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 500, rollen: [200, 400], raum: false, preis: vinyl, richtung: 'laenge' });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.gedreht], [400, 510, false]);
  assert.deepEqual([v.genau.breite, v.genau.laenge], [400, 500]);
});

// Inhaber 2026-10-02: volle Rollenbreite -> kein Raummass; Raum ueber einer
// Rollenbreite -> ein Stueck mit der kuerzeren Seite quer, dazu Bahnen.
test('Volle Rollenbreite 400 x 500: kein Raummass, auch nicht zentimetergenau', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 500, rollen: [400, 500], raum: true, maxRaum: 495, preis: piumera });
  assert.deepEqual([v.empfohlen.art, v.empfohlen.breite, v.empfohlen.laenge], ['meter', 400, 510]);
  assert.equal(v.alternative, null);
  assert.deepEqual([v.genau.art, v.genau.breite, v.genau.laenge], ['meter', 400, 500]);
});

test('Knapp unter Rollenbreite 395 x 600: Raummass faellt weg, schmaler 350 bleibt', () => {
  const a = RM.rolleVorschlag({ breite: 395, laenge: 600, rollen: [400, 500], raum: true, maxRaum: 495, preis: piumera });
  assert.ok(![a.empfohlen, a.alternative, a.genau].some((k) => k && k.art === 'raum'));
  const c = RM.rolleVorschlag({ breite: 350, laenge: 600, rollen: [400, 500], raum: true, maxRaum: 495, preis: piumera });
  assert.equal(c.alternative.art, 'raum');
});

test('Automatische Dielenrichtung entlang der laengeren Seite', () => {
  assert.equal(RM.autoRichtung(550, 360), 'breite');
  assert.equal(RM.autoRichtung(360, 550), 'laenge');
});

test('Vinyl 550 x 360: ein Stueck 400 x 560, dazu 2 Bahnen a 200 cm', () => {
  const v = RM.rolleVorschlag({ breite: 550, laenge: 360, rollen: [200, 400], raum: false, preis: vinyl, richtung: RM.autoRichtung(550, 360) });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.gedreht], [400, 560, true]);
  assert.deepEqual([v.teilung.breite, v.teilung.laenge, v.teilung.bahnen, v.teilung.bahnLaenge], [200, 1120, 2, 560]);
});

test('Keine Teilung, wenn sie mehr Material braucht (360 quer, Rollen 300/400)', () => {
  const v = RM.rolleVorschlag({ breite: 360, laenge: 550, rollen: [300, 400], raum: false, preis: vinyl, richtung: 'laenge' });
  assert.equal(v.empfohlen.breite, 400);
  assert.equal(v.teilung, null);
});

// Inhaber 2026-10-03: Raum breiter als jede Rolle -> 2 passende Stuecke.
test('550 x 650 Vinyl (200/400), Dielen entlang der Laenge: 400 + 200, je 660 lang', () => {
  const v = RM.rolleVorschlag({ breite: 550, laenge: 650, rollen: [200, 400], raum: false, preis: vinyl, richtung: 'laenge' });
  assert.equal(v.empfohlen, null);
  assert.deepEqual(v.zwei.stuecke.map((s) => [s.breite, s.laenge]), [[400, 660], [200, 660]]);
  assert.equal(v.zwei.gemischt, true);
  assert.equal(v.zwei.gedreht, false);
});

test('Gleiche Breiten gewinnen bei gleichem Preis (300 + 300 statt 400 + 200)', () => {
  const v = RM.zweiStuecke(550, 650, [200, 300, 400], 10, vinyl, false);
  assert.deepEqual(v.stuecke.map((s) => s.breite), [300, 300]);
  assert.equal(v.gemischt, false);
});

test('Teppichboden 550 x 650 (400/500), freie Lage: 2 x 400 quer, 560 lang', () => {
  const v = RM.rolleVorschlag({ breite: 550, laenge: 650, rollen: [400, 500], raum: false, preis: piumera });
  assert.equal(v.naht, true);
  assert.deepEqual(v.zwei.stuecke.map((s) => [s.breite, s.laenge]), [[400, 560], [400, 560]]);
  assert.equal(v.zwei.gedreht, true);
});

test('Passt in ein Stueck -> keine Zwei-Stuecke-Loesung', () => {
  const v = RM.rolleVorschlag({ breite: 350, laenge: 650, rollen: [200, 400], raum: false, preis: vinyl, richtung: 'laenge' });
  assert.equal(v.zwei, null);
});

// Shop-Analyse 13.10.2026: Zuschnitt und berechnete Menge getrennt zeigen,
// leere Zusatzraeume benennen. Nur Anzeige, die Rechnung bleibt.
test('flaecheText: Zuschnitt und berechnete m² nur getrennt, wenn verschieden', () => {
  assert.equal(RM.flaecheText(22.4, 23), '22,4 m² Zuschnitt · berechnet 23 m²');
  assert.equal(RM.flaecheText(20, 20), '20,00 m²');
  assert.equal(RM.flaecheText(22.4, 0), '22,40 m²', 'ohne Abfrage wie bisher');
  assert.equal(RM.flaecheText(22.4, 22.4), '22,40 m²', '0,01-m²-Abrechnung');
});

test('flaecheText/stueckeRundungText: Eichwald 300 x 460 + 200 x 460', () => {
  assert.equal(RM.flaecheText(23, [14, 10]), '23 m² Zuschnitt · berechnet 24 m²');
  assert.equal(RM.stueckeRundungText([14, 10]), 'Jedes Stück wird einzeln auf volle m² aufgerundet: 14 + 10 = 24 m² berechnet.');
  assert.equal(RM.stueckeRundungText([14]), '');
});

test('leereRaeume: Raum 2 ohne Maße wird gemeldet, halb ausgefuellte nicht', () => {
  assert.deepEqual(RM.leereRaeume([{ breite: '3,5 m', laenge: '4 m' }, { breite: '', laenge: '' }]), [2]);
  assert.deepEqual(RM.leereRaeume([{ breite: '3,5 m', laenge: '4 m' }, { breite: '200', laenge: '' }]), []);
});

test('Rollenrechner stellt Mengen- und Bestellmass-Abfrage fuer den Helfer bereit', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8'));
  assert.match(src, /root\.tpRwcBerechnetM2 = function \(wCm, lenCm, art\)/);
  assert.match(src, /root\.tpRwcBestellmass = function \(\)/);
});

test('Paketware: erst nach Raum 1 bedienbar, auch nach verzögertem Laden nur ein Klick je Raum', async () => {
  const { readFileSync } = await import('node:fs');
  const { runInNewContext } = await import('node:vm');
  const html = readFileSync(new URL('../../snippets/tp-raummass.liquid', import.meta.url), 'utf8');
  const src = readFileSync(new URL('../../assets/tp-raummass.js', import.meta.url), 'utf8');
  const knopftag = html.match(/<button[^>]*data-rm-add[^>]*>/)[0];
  const add = new EventTarget();
  add.disabled = /\bdisabled\b/.test(knopftag);
  const klick = () => { if (!add.disabled) add.dispatchEvent(new Event('click')); };
  const zeilen = [];
  const feld = () => Object.assign(new EventTarget(), { value: '', focus() {} });
  function zeile() {
    const b = feld(), l = feld();
    const teile = { '[data-rm-b]': b, '[data-rm-l]': l, input: b, '[data-rm-weg]': feld(), '[data-rm-name]': {} };
    return { querySelector: s => teile[s], querySelectorAll: s => s === 'input' ? [b, l] : [] };
  }
  const teile = {
    '[data-rm-add]': add, '[data-rm-liste]': { appendChild: z => zeilen.push(z), querySelectorAll: () => zeilen },
    '[data-rm-zeile-vorlage]': { content: { firstElementChild: { cloneNode: zeile } } },
    '[data-rm-summe]': {}, '[data-rm-fehler]': { parentNode: { insertBefore() {} } }, '[data-rm-uebernehmen]': feld(),
  };
  const box = { closest: () => ({ querySelector: () => feld() }), querySelector: s => teile[s],
    getAttribute: k => box[k], setAttribute: (k, v) => { box[k] = v; } };
  const document = Object.assign(new EventTarget(), { readyState: 'complete',
    querySelectorAll: s => s === '[data-tp-rm-paket]' ? [box] : [], createElement: () => ({ setAttribute() {} }) });
  assert.equal(add.disabled, true);
  klick();
  runInNewContext(src, { document, window: { location: { search: '' } }, URLSearchParams });
  assert.equal(zeilen.length, 1);
  assert.equal(add.disabled, false);
  document.dispatchEvent(new Event('shopify:section:load'));
  klick();
  assert.equal(zeilen.length, 2);
});

// Paket SHOP-FIX-G (2026-12-23): Die Zugabe steckt bei Meterware nur in der
// Laenge. Bleibt quer zu wenig Reserve, sagt der Helfer das ehrlich, statt
// "10 cm Zugabe" zu versprechen. Der guenstigste Vorschlag bleibt.
test('Reserve quer: 400 x 420 aus 400er Rolle hat 0 cm, Warnung ohne breitere Rolle', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 420, rollen: [400], raum: false, preis: piumera });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.reserveQuer], [400, 430, 0]);
  assert.equal(RM.knapp(v.empfohlen, 10), true);
  assert.equal(v.mitReserve, null);
  assert.equal(RM.reserveText(v.empfohlen, 10, v.mitReserve),
    'Achtung: In der Breite bleibt keine Reserve – die Rolle (400 cm) ist genau so breit wie Ihr Raum. ' +
    'Wände sind selten ganz gerade: bitte genau nachmessen oder beraten lassen. Breiter gibt es diesen Boden nicht aus einem Stück.');
});

test('Reserve quer: mit 500er Rolle bleibt 400 x 430 empfohlen, die breitere Rolle wird genannt', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 420, rollen: [400, 500], raum: false, preis: piumera });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge], [400, 430]);
  assert.deepEqual([v.mitReserve.breite, v.mitReserve.laenge, v.mitReserve.gedreht, v.mitReserve.reserveQuer], [500, 410, true, 80]);
  assert.match(RM.reserveText(v.empfohlen, 10, v.mitReserve),
    /Mit Reserve: Meterware 500 × 410 cm von der breiteren Rolle, quer zum Raum verlegt\.$/);
});

test('Reserve quer: 398 cm bei 400er Rolle nennt die 2 cm, 360 cm ist nicht knapp', () => {
  const k = RM.rolleVorschlag({ breite: 398, laenge: 420, rollen: [400], raum: false, preis: piumera }).empfohlen;
  assert.match(RM.reserveText(k, 10, null), /^Achtung: In der Breite bleiben nur 2 cm Reserve \(Rolle 400 cm\)\./);
  const ok = RM.rolleVorschlag({ breite: 360, laenge: 420, rollen: [400], raum: false, preis: piumera });
  assert.equal(ok.empfohlen.reserveQuer, 40);
  assert.equal(ok.mitReserve, null);
  assert.equal(RM.reserveText(ok.empfohlen, 10, ok.mitReserve), '');
});

test('Reserve quer: Dielenrichtung fest, Reserve-Vorschlag in derselben Richtung', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 500, rollen: [400, 500], raum: false, preis: piumera, richtung: 'laenge' });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.gedreht], [400, 510, false]);
  assert.deepEqual([v.mitReserve.breite, v.mitReserve.laenge, v.mitReserve.gedreht], [500, 510, false]);
});

test('Zwei Stuecke 400 + 200 fuer 600 cm: keine Reserve fuer Wand und Naht, Warnung mit Beratung', () => {
  const v = RM.rolleVorschlag({ breite: 600, laenge: 420, rollen: [200, 400], raum: false, preis: vinyl });
  assert.deepEqual(v.zwei.stuecke.map((s) => [s.breite, s.laenge]), [[400, 430], [200, 430]]);
  assert.equal(v.zwei.reserveQuer, 0);
  assert.equal(RM.reserveText(v.zwei, 10),
    'Achtung: Zusammen sind die Stücke nur 600 cm breit – keine Reserve für Wände und Nahtschnitt. ' +
    'Bitte lassen Sie sich beraten oder vereinbaren Sie ein Aufmaß.');
  const breit = RM.rolleVorschlag({ breite: 550, laenge: 650, rollen: [200, 400], raum: false, preis: vinyl, richtung: 'laenge' });
  assert.equal(breit.zwei.reserveQuer, 50);
  assert.equal(RM.reserveText(breit.zwei, 10), '');
});

test('Bahnen 2 x 200 fuer 400 cm quer: Warnung, 2 x 200 fuer 360 cm nicht', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 500, rollen: [200, 400], raum: false, preis: vinyl, richtung: 'laenge' });
  assert.deepEqual([v.teilung.bahnen, v.teilung.breite, v.teilung.reserveQuer], [2, 200, 0]);
  assert.match(RM.reserveText(v.teilung, 10), /^Achtung: Zusammen sind die Stücke nur 400 cm breit – keine Reserve/);
  const ok = RM.rolleVorschlag({ breite: 550, laenge: 360, rollen: [200, 400], raum: false, preis: vinyl, richtung: RM.autoRichtung(550, 360) });
  assert.equal(ok.teilung.reserveQuer, 40);
  assert.equal(RM.reserveText(ok.teilung, 10), '');
});

test('Raumhilfe-Texte: Zugabe nur in der Laenge, wenn quer knapp; Raum fuer die Leiste wird gemerkt', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../assets/tp-raummass.js', import.meta.url), 'utf8');
  assert.match(src, /RM\.knapp\(v, z\) \? 'Inkl\. ' \+ z \+ ' cm Zugabe in der Länge\.'/);
  assert.match(src, /Naht\. Inkl\. ' \+ RM\.ZUGABE_CM \+ ' cm Zugabe in der Länge\.'\);/);
  assert.doesNotMatch(src, /Naht\. Inkl\. ' \+ RM\.ZUGABE_CM \+ ' cm Zugabe\.'\)/);
  assert.match(src, /rechner\.setAttribute\('data-raum-b'/);
  assert.match(src, /rechner\.setAttribute\('data-raum-stueck', v\.art \+ ':' \+ v\.breite \+ ':' \+ v\.laenge\)/);
  // Raummasse tippen ohne Uebernehmen aendert den Rechner nicht (Codex-Review #3489).
  assert.doesNotMatch(src, /removeAttribute\('data-raum-b'\)/);
});

// Codex-Review #3489 (P2): 400 x 360, nur 400er Rolle, hoechstens 400 cm lang.
// Gedreht (360 quer) waere die Laenge auf 400 gekuerzt - laengs ohne Zugabe,
// also keine "Mit Reserve"-Loesung.
test('Mit Reserve: gekuerzte Stuecke zaehlen nicht', () => {
  const v = RM.rolleVorschlag({ breite: 400, laenge: 360, rollen: [400], raum: false, preis: piumera, maxLaenge: 400 });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.reserveQuer], [400, 370, 0]);
  assert.equal(v.mitReserve, null);
  assert.match(RM.reserveText(v.empfohlen, 10, v.mitReserve), /Breiter gibt es diesen Boden nicht aus einem Stück\.$/);
});

// Codex-Review #3489 Runde 2 (P3): Richtung der Reserve-Loesung aus ihr selbst.
test('Mit Reserve: "quer zum Raum verlegt" nur, wenn die Reserve-Loesung gedreht ist', () => {
  // 420 x 400: 400er Rolle nur gedreht (400 quer), 500er ungedreht (420 quer).
  const a = RM.rolleVorschlag({ breite: 420, laenge: 400, rollen: [400, 500], raum: false, preis: piumera });
  assert.deepEqual([a.empfohlen.breite, a.empfohlen.gedreht, a.mitReserve.breite, a.mitReserve.gedreht], [400, true, 500, false]);
  assert.match(RM.reserveText(a.empfohlen, 10, a.mitReserve), /Mit Reserve: Meterware 500 × 410 cm von der breiteren Rolle\.$/);
  // 400 x 420: 400er ungedreht, 500er gedreht.
  const b = RM.rolleVorschlag({ breite: 400, laenge: 420, rollen: [400, 500], raum: false, preis: piumera });
  assert.deepEqual([b.empfohlen.gedreht, b.mitReserve.gedreht], [false, true]);
  assert.match(RM.reserveText(b.empfohlen, 10, b.mitReserve), /500 × 410 cm von der breiteren Rolle, quer zum Raum verlegt\.$/);
});

// Codex-Review #3489 Runde 2 (P2): Raummasse aendern ohne Uebernehmen.
test('Entwurfshinweis: gemerkter Raum weicht ab, auch wenn das Bestellmass gleich bleibt', () => {
  const cur = { art: 'meter', breite: 400, laenge: 430 };
  const gemerkt = { b: 360, l: 420, stueck: 'meter:400:430' };
  const angebote = [{ art: 'meter', breite: 400, laenge: 430 }];
  // Uebernommen, nichts geaendert: kein Hinweis.
  assert.equal(RM.entwurfText(cur, angebote, gemerkt, { b: 360, l: 420 }), '');
  // 390 x 420 ergibt wieder 400 x 430: Hinweis auf den alten Raum.
  assert.equal(RM.entwurfText(cur, angebote, gemerkt, { b: 390, l: 420 }),
    'Ihr Bestellmaß gehört noch zum Raum 360 × 420 cm. Neue Raummaße gelten erst nach „Übernehmen“.');
  // Feld geleert oder fehlerhaft (keine Vorschlaege): Hinweis bleibt.
  assert.match(RM.entwurfText(cur, [], gemerkt, null), /^Ihr Bestellmaß gehört noch zum Raum 360 × 420 cm/);
  // Anderes Bestellmass: bisheriger Hinweis.
  assert.equal(RM.entwurfText(cur, [{ art: 'meter', breite: 400, laenge: 500 }], gemerkt, { b: 390, l: 490 }),
    'Aktuelles Bestellmaß: Meterware 400 × 430 cm');
  // Stueck im Rechner von Hand geaendert: gemerkter Raum gilt nicht mehr, kein Raum-Hinweis.
  assert.equal(RM.entwurfText({ art: 'meter', breite: 400, laenge: 500 }, [], gemerkt, { b: 390, l: 420 }), '');
  // Nie uebernommen: kein Hinweis.
  assert.equal(RM.entwurfText(cur, angebote, null, { b: 390, l: 420 }), '');
});
