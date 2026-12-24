// AB-Zuordnung ohne Bestellnummer (w-505). Alle Beispiele erfunden: Artikel, Nummern, Masse und Daten frei gewaehlt,
// keine Namen, keine echten Belege; Lieferanten nur als Kuerzel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ordneAbZu, offenePositionenAus, abFuerAblage, abVorschlaege } from '../lib/ab-zuordnung.mjs';

const abPos = teil => ({ pos: '00500', artikel: null, bezeichnung: null, zusatz: null, farbe: null, farbname: null, menge: null, einheit: null, mass: null, masse: [], stueck: null, nebenkosten: false, ...teil });
const ab = (positionen, teil = {}) => ({ layout: 'vorgang', belegnummer: 'XX001/0001', bestellreferenz: null, referenzText: null, lieferant: 'A', datum: '2026-12-10', positionen, ...teil });
const offen = teil => ({ orderName: '#9001', lineItemId: 'L1', lieferant: 'A', bestelltAm: '2026-12-08T09:00:00Z', artikel: 'TESTA4', farbnummer: '82', farbname: null, produktname: 'Teppichboden Testa 400 cm Testlinie 27', kollektion: 'Testlinie 27', titel: 'Testa Kettelteppich nach Maß', menge: { m2: 13.4, lfm: 3.35, stueck: null }, masse: [{ laengeCm: 335, breiteCm: 400 }], ...teil });

const TEPPICH = abPos({ bezeichnung: 'Teppichboden TESTA 400cm', zusatz: 'Testlinie 27', farbe: '082', menge: 13.4, einheit: 'm2', masse: [{ stueck: 1, laengeCm: 335, breiteCm: 400 }] });

test('eindeutiger Treffer: Lieferant, Bezeichnung, Farbe, Menge und Mass passen -> sicher', () => {
  const r = ordneAbZu(ab([TEPPICH]), [offen(), offen({ orderName: '#9002', lineItemId: 'L2', artikel: 'ANDERS4', farbnummer: '11', produktname: 'Teppichboden Anders 400 cm', kollektion: 'Anderslinie', menge: { m2: 8, lfm: 2, stueck: null }, masse: [{ laengeCm: 200, breiteCm: 400 }] })]);
  assert.equal(r.status, 'sicher');
  assert.equal(r.bestellung, '#9001');
  assert.deepEqual(r.positionen.map(p => [p.abPos, p.lineItemId]), [['00500', 'L1']]);
  assert.ok(r.positionen[0].belege.includes('bezeichnung') && r.positionen[0].belege.includes('mass') && r.positionen[0].belege.includes('farbe'));
});

test('Schreibweisen: Umlaute, Gross/Klein, fuehrende Nullen und Trennzeichen stoeren nicht', () => {
  const p = abPos({ bezeichnung: 'TEPPICHBODEN MÜSTER-VELOURS 400 CM', farbe: '0007', menge: 10, einheit: 'm2', masse: [{ stueck: 1, laengeCm: 250, breiteCm: 400 }] });
  const r = ordneAbZu(ab([p]), [offen({ artikel: null, farbnummer: '7', produktname: 'Teppichboden Muester Velours 400cm', kollektion: null, menge: { m2: 10, lfm: 2.5, stueck: null }, masse: [{ laengeCm: 400, breiteCm: 250 }] })]);
  assert.equal(r.status, 'sicher');
});

test('Artikelnummer: gleiche Nummer mit anderer Schreibweise zaehlt als Artikel', () => {
  const p = abPos({ artikel: '700-0001', bezeichnung: 'Testkleber 500 ml', menge: 3, einheit: 'stk', stueck: 3 });
  const r = ordneAbZu(ab([p]), [offen({ artikel: '7000001', farbnummer: null, produktname: null, kollektion: null, titel: 'Kleber', menge: { m2: null, lfm: null, stueck: 3 }, masse: [] })]);
  assert.equal(r.status, 'sicher');
  assert.ok(r.positionen[0].belege.includes('artikel'));
});

test('zwei gleiche Artikel in verschiedenen Bestellungen -> mehrdeutig mit beiden Kandidaten', () => {
  const r = ordneAbZu(ab([TEPPICH]), [offen(), offen({ orderName: '#9003', lineItemId: 'L3', bestelltAm: '2026-12-09T10:00:00Z' })]);
  assert.equal(r.status, 'mehrdeutig');
  assert.equal(r.bestellung, null);
  assert.deepEqual(r.kandidaten.map(k => k.orderName).sort(), ['#9001', '#9003']);
  assert.ok(r.kandidaten.every(k => k.gruende.length));
  assert.match(r.grund, /2 Bestellungen/);
});

test('gleicher Artikel in zwei Bestellungen, aber nur ein Mass passt -> sicher', () => {
  const r = ordneAbZu(ab([TEPPICH]), [offen(), offen({ orderName: '#9003', lineItemId: 'L3', menge: { m2: 8, lfm: 2, stueck: null }, masse: [{ laengeCm: 200, breiteCm: 400 }] })]);
  assert.equal(r.status, 'sicher');
  assert.equal(r.bestellung, '#9001');
});

test('abweichende Menge -> nie sicher, Kandidat mit Begruendung', () => {
  const r = ordneAbZu(ab([TEPPICH]), [offen({ menge: { m2: 16, lfm: 4, stueck: null }, masse: [{ laengeCm: 400, breiteCm: 400 }] })]);
  assert.equal(r.status, 'mehrdeutig');
  assert.equal(r.kandidaten.length, 1);
  assert.ok(r.kandidaten[0].dagegen.some(d => /Menge|Maß/.test(d)));
  assert.deepEqual(r.kandidaten[0].abweichend, ['mass']);
});

test('abweichende Farbe -> nie sicher', () => {
  const r = ordneAbZu(ab([TEPPICH]), [offen({ farbnummer: '45' })]);
  assert.equal(r.status, 'mehrdeutig');
  assert.ok(r.kandidaten[0].dagegen.some(d => /farbe/i.test(d)));
});

test('anderer Lieferant -> keine', () => {
  const r = ordneAbZu(ab([TEPPICH]), [offen({ lieferant: 'C' })]);
  assert.equal(r.status, 'keine');
  assert.deepEqual(r.kandidaten, []);
});

test('ausserhalb des Zeitfensters -> keine (AB vor der Bestellung oder zu spaet)', () => {
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: '2026-12-12T09:00:00Z', bestellungVom: '2026-12-12T08:00:00Z' })]).status, 'keine');
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: '2026-11-01T09:00:00Z' })]).status, 'keine');
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: '2026-11-01T09:00:00Z' })], { fensterTage: 60 }).status, 'sicher');
});

test('Haken "bestellt" kommt oft spaeter: AB bis 7 Tage davor zaehlt, aber nie vor der Bestellung des Kunden', () => {
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: '2026-12-14T09:00:00Z', bestellungVom: '2026-12-09T08:00:00Z' })]).status, 'sicher');
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: '2026-12-14T09:00:00Z', bestellungVom: '2026-12-11T08:00:00Z' })]).status, 'keine');
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: '2026-12-19T09:00:00Z' })]).status, 'keine');
});

test('noch kein Haken "bestellt": Zeitfenster ab der Bestellung des Kunden', () => {
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: null, bestellungVom: '2026-12-01T08:00:00Z' })]).status, 'sicher');
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: null, bestellungVom: '2026-11-01T08:00:00Z' })]).status, 'keine');
});

test('ohne Bestellzeitpunkt, ohne Lieferant oder ohne Datum der AB wird nichts zugeordnet', () => {
  assert.equal(ordneAbZu(ab([TEPPICH]), [offen({ bestelltAm: null })]).status, 'keine');
  assert.equal(ordneAbZu(ab([TEPPICH], { lieferant: null }), [offen()]).status, 'keine');
  assert.equal(ordneAbZu(ab([TEPPICH], { datum: null }), [offen()]).status, 'keine');
});

test('nur Bezeichnung passt, Menge nicht vergleichbar -> mehrdeutig, nie sicher', () => {
  const p = abPos({ bezeichnung: 'Teppichboden TESTA 400cm', zusatz: 'Testlinie 27', menge: 1, einheit: 'rolle' });
  const r = ordneAbZu(ab([p]), [offen({ farbnummer: null })]);
  assert.equal(r.status, 'mehrdeutig');
});

test('nur Menge passt, Artikel und Bezeichnung nicht -> keine', () => {
  const p = abPos({ bezeichnung: 'Vinylboden Ganzanders Klick', menge: 13.4, einheit: 'm2' });
  assert.equal(ordneAbZu(ab([p]), [offen()]).status, 'keine');
});

test('AB mit zwei Warenpositionen derselben Bestellung -> sicher, Nebenkosten zaehlen nicht', () => {
  const kleber = abPos({ pos: '01000', artikel: '7000001', bezeichnung: 'Testkleber 500 ml', menge: 3, einheit: 'stk', stueck: 3 });
  const fracht = abPos({ pos: '92000', bezeichnung: 'Logistikkostenbeitrag', menge: 1, einheit: 'stk', nebenkosten: true });
  const r = ordneAbZu(ab([TEPPICH, kleber, fracht]), [offen(), offen({ lineItemId: 'L2', artikel: '7000001', farbnummer: null, produktname: 'Testkleber 500 ml', kollektion: null, titel: 'Testkleber', menge: { m2: null, lfm: null, stueck: 3 }, masse: [] })]);
  assert.equal(r.status, 'sicher');
  assert.deepEqual(r.positionen.map(p => p.lineItemId), ['L1', 'L2']);
});

test('AB-Positionen zeigen sicher auf verschiedene Bestellungen -> mehrdeutig (Sammel-AB entscheidet ein Mensch)', () => {
  const kleber = abPos({ pos: '01000', artikel: '7000001', bezeichnung: 'Testkleber 500 ml', menge: 3, einheit: 'stk', stueck: 3 });
  const r = ordneAbZu(ab([TEPPICH, kleber]), [offen(), offen({ orderName: '#9004', lineItemId: 'L4', artikel: '7000001', farbnummer: null, produktname: 'Testkleber 500 ml', kollektion: null, titel: 'Testkleber', menge: { m2: null, lfm: null, stueck: 3 }, masse: [] })]);
  assert.equal(r.status, 'mehrdeutig');
  assert.equal(r.bestellung, null);
});

test('AB-Position ohne jeden Bezug (Ketteln, Zubehoer) entscheidet nicht mit und steht in ohneBezug', () => {
  const fremd = abPos({ pos: '01000', bezeichnung: 'Ketteln Musterstadt', menge: 14.7, einheit: 'm' });
  const r = ordneAbZu(ab([TEPPICH, fremd]), [offen()]);
  assert.equal(r.status, 'sicher');
  assert.deepEqual(r.positionen.map(p => p.abPos), ['00500']);
  assert.deepEqual(r.ohneBezug, ['01000']);
});

test('Zuschnitt von der Rolle: AB nennt Laenge mit Zugabe mal Rollenbreite, bestellt ist das Fertigmass -> sicher ueber zuschnitt', () => {
  const schnitt = abPos({ bezeichnung: 'Teppichboden TESTA 400cm', farbe: '82', menge: 23.52, einheit: 'm2', masse: [{ stueck: 1, laengeCm: 588, breiteCm: 400 }] });
  const fertig = { menge: { m2: 14.63, lfm: null, stueck: null }, masse: [{ laengeCm: 250, breiteCm: 585 }] };
  const r = ordneAbZu(ab([schnitt]), [offen(fertig), offen({ orderName: '#9003', lineItemId: 'L3', menge: { m2: 6, lfm: null, stueck: null }, masse: [{ laengeCm: 200, breiteCm: 300 }] })]);
  assert.equal(r.status, 'sicher');
  assert.equal(r.bestellung, '#9001');
  assert.ok(r.positionen[0].belege.includes('zuschnitt'));
  // zu viel Zugabe oder Rolle zu schmal: kein Zuschnitt fuer dieses Mass
  assert.equal(ordneAbZu(ab([schnitt]), [offen({ ...fertig, masse: [{ laengeCm: 250, breiteCm: 570 }] })]).status, 'mehrdeutig');
  assert.equal(ordneAbZu(ab([schnitt]), [offen({ ...fertig, masse: [{ laengeCm: 420, breiteCm: 585 }] })]).status, 'mehrdeutig');
});

test('zwei Fertigmasse passen in denselben Zuschnitt -> mehrdeutig', () => {
  const schnitt = abPos({ bezeichnung: 'Teppichboden TESTA 400cm', farbe: '82', menge: 8.92, einheit: 'm2', masse: [{ stueck: 1, laengeCm: 223, breiteCm: 400 }] });
  const r = ordneAbZu(ab([schnitt]), [offen({ masse: [{ laengeCm: 220, breiteCm: 300 }] }), offen({ orderName: '#9003', lineItemId: 'L3', masse: [{ laengeCm: 220, breiteCm: 250 }] })]);
  assert.equal(r.status, 'mehrdeutig');
});

test('AB nennt den Artikel kuerzer als unser Produktname (ohne Kollektion), andere Rollenbreite stoert nicht', () => {
  const p = abPos({ bezeichnung: 'Teppichboden TESTA 500 cm', farbe: '82', menge: 13.4, einheit: 'm2' });
  const r = ordneAbZu(ab([p]), [offen({ produktname: 'Teppichboden Testa 400 cm Testlinie 27', masse: [] })]);
  assert.equal(r.status, 'sicher');
});

test('Meterware: Laufmeter gegen die Schnittlaenge, ganze m2 des Shops gegen die echte Flaeche', () => {
  const p = abPos({ bezeichnung: 'Teppichboden TESTA 400cm', farbe: '82', menge: 6.4, einheit: 'm2', masse: [{ stueck: 1, laengeCm: 160, breiteCm: 400 }] });
  assert.equal(ordneAbZu(ab([p]), [offen({ menge: { m2: 7, lfm: 1.6, stueck: null }, masse: [] })]).status, 'sicher');
  const q = abPos({ bezeichnung: 'Teppichboden TESTA 500cm', farbe: '82', menge: 30.5, einheit: 'm2' });
  assert.equal(ordneAbZu(ab([q]), [offen({ menge: { m2: 31, lfm: null, stueck: null }, masse: [] })]).status, 'sicher');
  assert.equal(ordneAbZu(ab([q]), [offen({ menge: { m2: 32, lfm: null, stueck: null }, masse: [] })]).status, 'mehrdeutig');
  assert.equal(ordneAbZu(ab([q]), [offen({ menge: { m2: 30.9, lfm: null, stueck: null }, masse: [] })]).status, 'mehrdeutig');
});

test('Kollektion allein belegt keinen Artikel - nur zusammen mit der Farbe', () => {
  const p = abPos({ bezeichnung: 'Hausmarke Testlinie 2415-082 VR 500 cm', menge: 13.4, einheit: 'm2' });
  const basis = { artikel: null, produktname: 'Beige Hell 500 cm', kollektion: 'Testlinie', masse: [] };
  assert.equal(ordneAbZu(ab([p]), [offen(basis)]).status, 'sicher');
  assert.equal(ordneAbZu(ab([p]), [offen({ ...basis, farbnummer: '45' })]).status, 'keine');
});

test('AB mit Bestellnummer wird hier nicht noch einmal geraten: Nummer gewinnt, fehlt sie in der Liste -> keine', () => {
  const r = ordneAbZu(ab([TEPPICH], { bestellreferenz: '#9001' }), [offen(), offen({ orderName: '#9003', lineItemId: 'L3' })]);
  assert.equal(r.status, 'sicher');
  assert.equal(r.bestellung, '#9001');
  assert.equal(r.ueber, 'bestellnummer');
  assert.equal(ordneAbZu(ab([TEPPICH], { bestellreferenz: '#9999' }), [offen()]).status, 'keine');
});

test('Bestellnummer ohne # im Referenzfeld: mit Artikel zusammen stark, abweichende Menge bleibt als Hinweis stehen', () => {
  const p = abPos({ bezeichnung: 'Teppichboden TESTA 400cm', farbe: '82', menge: 8, einheit: 'm2' });
  const andere = offen({ orderName: '#9003', lineItemId: 'L3', masse: [], menge: { m2: 5, lfm: null, stueck: null } });
  const eigene = offen({ masse: [], menge: { m2: 9.5, lfm: null, stueck: null } });
  const r = ordneAbZu(ab([p], { referenzText: 'Kom. 9001 LT 10.12.2026' }), [eigene, andere]);
  assert.equal(r.status, 'sicher');
  assert.equal(r.bestellung, '#9001');
  assert.ok(r.positionen[0].belege.includes('referenz'));
  assert.ok(r.kandidaten.find(k => k.orderName === '#9001').dagegen.some(d => /Menge/.test(d)));
  // ohne Nummer im Referenzfeld bleibt es beim Zweifel; ein Datum ist keine Bestellnummer; die Nummer allein (anderer Artikel) reicht nie
  assert.equal(ordneAbZu(ab([p], { referenzText: 'Kom. Lager' }), [eigene, andere]).status, 'mehrdeutig');
  assert.equal(ordneAbZu(ab([p], { referenzText: 'LT 10.12.9001' }), [eigene, andere]).status, 'mehrdeutig');
  assert.equal(ordneAbZu(ab([p], { referenzText: '9001' }), [offen({ produktname: 'Vinylboden Ganzanders', kollektion: null, artikel: null })]).status, 'keine');
});

test('nur Bezeichnung und Stueckzahl (Zubehoer ohne Artikelnummer, Farbe, Mass) -> mehrdeutig, nie sicher', () => {
  const p = abPos({ bezeichnung: 'Testsilikon Standard', menge: 3, einheit: 'stk' });
  const o = offen({ artikel: 'ZUB_03', farbnummer: null, produktname: 'Testsilikon Standard 310 ml Kartusche', kollektion: null, menge: { m2: null, lfm: null, stueck: 3 }, masse: [] });
  const r = ordneAbZu(ab([p]), [o]);
  assert.equal(r.status, 'mehrdeutig');
  assert.match(r.grund, /nur Bezeichnung und Menge/);
});

const PAKETWARE = teil => offen({ artikel: 'VIN-4711', farbnummer: null, produktname: 'Vinylboden Testeiche', kollektion: null, titel: 'Testeiche', menge: { m2: null, lfm: null, stueck: 5 }, masse: [], ...teil });
const PAKETE = teil => abPos({ artikel: 'VIN4711', bezeichnung: 'Vinylboden Testeiche', einheit: 'paket', ...teil });

test('Teillieferung: AB bestaetigt nur eine von zwei bestellten Positionen -> sicher fuer diese, die andere bleibt ohne Zuordnung', () => {
  const kleber = PAKETWARE({ lineItemId: 'L2', artikel: 'KLE-0001', produktname: 'Testkleber 500 ml', titel: 'Testkleber', menge: { m2: null, lfm: null, stueck: 2 } });
  const r = ordneAbZu(ab([PAKETE({ menge: 5, stueck: 5 })]), [PAKETWARE(), kleber]);
  assert.equal(r.status, 'sicher');
  assert.equal(r.bestellung, '#9001');
  assert.deepEqual(r.positionen.map(p => p.lineItemId), ['L1']);
});

test('Teillieferung: AB bestaetigt nur eine Teilmenge -> nie sicher, Kandidat nennt die abweichende Menge', () => {
  const r = ordneAbZu(ab([PAKETE({ menge: 3, stueck: 3 })]), [PAKETWARE()]);
  assert.equal(r.status, 'mehrdeutig');
  assert.equal(r.bestellung, null);
  assert.deepEqual(r.kandidaten.map(k => [k.orderName, k.lineItemId, k.stufe]), [['#9001', 'L1', 'widerspruch']]);
  assert.equal(r.kandidaten[0].dagegen[0], 'Menge weicht ab (AB 3 Pak., bestellt 5)');
  assert.deepEqual(r.kandidaten[0].abweichend, ['menge']);
  // auch in zwei Teilmengen auf einer AB (3 + 2 von 5) wird nicht zusammengezaehlt: das entscheidet ein Mensch
  const geteilt = ordneAbZu(ab([PAKETE({ menge: 3, stueck: 3 }), PAKETE({ pos: '00600', menge: 2, stueck: 2 })]), [PAKETWARE()]);
  assert.equal(geteilt.status, 'mehrdeutig');
  assert.equal(geteilt.kandidaten.length, 2);
});

test('Gebindeware: AB in kg gegen bestellte Gebinde - mit Artikelnummer sicher, nur mit Bezeichnung nie', () => {
  const spachtel = offen({ artikel: '8000-0001', farbnummer: null, farbname: '25 kg', produktname: 'Testspachtel Standard 25 kg', kollektion: null, titel: 'Testspachtel', menge: { m2: null, lfm: null, stueck: 3 }, gebinde: { menge: 25, einheit: 'kg' }, masse: [] });
  const p = teil => abPos({ artikel: '8000-0001', bezeichnung: 'Testspachtel Standard', menge: 75, einheit: 'kg', ...teil });
  const r = ordneAbZu(ab([p()]), [spachtel]);
  assert.equal(r.status, 'sicher');
  assert.deepEqual(r.positionen[0].belege, ['artikel', 'bezeichnung', 'menge']);
  // 3 x 25 kg sind nicht 50 kg
  assert.ok(ordneAbZu(ab([p({ menge: 50 })]), [spachtel]).kandidaten[0].dagegen.some(d => /Menge weicht ab/.test(d)));
  // ohne Artikelnummer bleibt es Bezeichnung plus blosse Menge
  const ohne = ordneAbZu(ab([p({ artikel: null })]), [spachtel]);
  assert.equal(ohne.status, 'mehrdeutig');
  assert.match(ohne.grund, /nur Bezeichnung und Menge/);
  // ohne Gebindegroesse oder in anderer Einheit ist die Menge nicht vergleichbar
  assert.equal(ordneAbZu(ab([p()]), [{ ...spachtel, gebinde: null }]).status, 'mehrdeutig');
  assert.equal(ordneAbZu(ab([p({ einheit: 'l' })]), [spachtel]).status, 'mehrdeutig');
});

test('AB ohne gelesene Positionen -> keine', () => {
  assert.equal(ordneAbZu(ab([]), [offen()]).status, 'keine');
  assert.equal(ordneAbZu(null, [offen()]).status, 'keine');
});

test('Eingabe wird nicht veraendert', () => {
  const a = ab([TEPPICH]); const o = [offen()];
  const vorher = JSON.stringify([a, o]);
  ordneAbZu(a, o);
  assert.equal(JSON.stringify([a, o]), vorher);
});

test('offenePositionenAus: Form der Bestelluebersicht plus Auftragsstatus -> Eingabe der Zuordnung', () => {
  const auftraege = [{ storniert: false, testbestellung: false, positionen: [
    { orderId: 'O1', orderName: '#9001', orderDatum: '2026-12-07T10:00:00Z', lineItemId: 'L1', titel: 'Testa Kettelteppich nach Maß', farbe: 'Anthrazit', lieferant: 'A', istMuster: false, eigenleistung: false, mengeBestellt: 1340,
      ausfuehrung: ['Fertigmaß: 335 × 400 cm (Rechteck)'], masspruefung: { einheit: '× 0,01 m²' }, bestellmenge: { menge: 3.35, einheit: 'lfm' },
      einkauf: { artikelnummer: 'TESTA4_082', farbnummer: '82', farbname: 'UNGEKLAERT', lieferant_produktname: 'Teppichboden Testa 400 cm', lieferant_kollektion: 'Testlinie 27' } },
    { orderId: 'O1', orderName: '#9001', lineItemId: 'L2', titel: 'Kettelservice', lieferant: 'UNGEKLAERT', eigenleistung: true, mengeBestellt: 1470, einkauf: {} },
    { orderId: 'O1', orderName: '#9001', lineItemId: 'L3', titel: 'Muster', lieferant: 'A', istMuster: true, mengeBestellt: 1, einkauf: {} },
    { orderId: 'O1', orderName: '#9001', lineItemId: 'L4', titel: 'Testkleber', lieferant: 'A', mengeBestellt: 3, einkauf: { artikelnummer: '7000001' } },
  ] }, { storniert: true, positionen: [{ orderId: 'O2', orderName: '#9002', lineItemId: 'L9', lieferant: 'A', mengeBestellt: 1, einkauf: {} }] }];
  const status = { 'O1::L1': { status: 'bestellt', bestelltAm: '2026-12-08T09:00:00Z', bestellmass: { bestellt: { b: 403, l: 338 }, kettel: { b: 400, l: 335 } } }, 'O1::L4': { status: 'offen' } };
  const r = offenePositionenAus(auftraege, status);
  assert.deepEqual(r.map(p => p.lineItemId), ['L1', 'L4']);
  assert.deepEqual(r[0], { orderId: 'O1', orderName: '#9001', lineItemId: 'L1', lieferant: 'A', bestelltAm: '2026-12-08T09:00:00Z', bestellungVom: '2026-12-07T10:00:00Z', artikel: 'TESTA4_082', farbnummer: '82', farbname: 'Anthrazit',
    produktname: 'Teppichboden Testa 400 cm', kollektion: 'Testlinie 27', titel: 'Testa Kettelteppich nach Maß', menge: { m2: 13.4, lfm: 3.35, stueck: null },
    gebinde: null, masse: [{ laengeCm: 335, breiteCm: 400 }],
    bestellmass: { v: 1, referenz: null, stueck: 1, bestellt: { b: 403, l: 338 }, kettel: { b: 400, l: 335 }, text: '' }, gekettelt: false, florVerlauf: false });
  // Bis 24.12.2026 gespeichert: die Flaeche in 0,01 m2 als Stueckzahl. Eine echte Stueckzahl bleibt.
  const mitStueck = stueck => offenePositionenAus(auftraege, { 'O1::L1': { ...status['O1::L1'], bestellmass: { ...status['O1::L1'].bestellmass, stueck } } })[0].bestellmass.stueck;
  assert.deepEqual([mitStueck(1340), mitStueck(2)], [1, 2]);
  const kettel = structuredClone(auftraege);
  Object.assign(kettel[0].positionen[0], { ausfuehrung: ['Fertigmaß: 335 × 400 cm (Rechteck)', 'Einfassung: Gekettelt, umlaufend 14,70 m'], florVerlauf: true });
  assert.deepEqual((({ gekettelt, florVerlauf }) => [gekettelt, florVerlauf])(offenePositionenAus(kettel)[0]), [true, true]);
  assert.equal(offenePositionenAus(auftraege, { 'O1::L1': { ...status['O1::L1'], status: null } })[0].bestellmass, null, 'nach Rueckgaengig gilt das alte Bestellmass nicht mehr');
  assert.equal(r[1].bestelltAm, null);
  assert.deepEqual(r[1].menge, { m2: null, lfm: null, stueck: 3 });
});

test('offenePositionenAus: Farbnummer aus der einen Klammernummer im Variantennamen, Gebindegroesse aus dem Variantennamen', () => {
  const pos = teil => ({ orderId: 'O1', orderName: '#9001', lineItemId: 'L1', titel: 'Testa', lieferant: 'A', mengeBestellt: 2, einkauf: {}, ...teil });
  const [klammer, belegt, zwei, gebinde, keins] = offenePositionenAus([{ positionen: [
    pos({ farbe: 'Testgruen (040) / Wunschmaß' }),
    pos({ lineItemId: 'L2', farbe: 'Testgruen (040)', einkauf: { farbnummer: '41' } }),
    pos({ lineItemId: 'L3', farbe: 'Testgruen (040) (12)' }),
    pos({ lineItemId: 'L4', farbe: '12,5 kg' }),
    pos({ lineItemId: 'L5', farbe: 'Eimer 12,5 kg, weiss' }),
  ] }]);
  assert.equal(klammer.farbnummer, '040');
  assert.equal(belegt.farbnummer, '41', 'die Einkaufsdaten gehen vor');
  assert.equal(zwei.farbnummer, null, 'zwei Klammernummern: keine davon wird geraten');
  assert.deepEqual(gebinde.gebinde, { menge: 12.5, einheit: 'kg' });
  assert.equal(keins.gebinde, null, 'Gebinde nur, wenn der Variantenname nichts anderes nennt');
});

// ------------------------------------------------------------------ Ablage am Beleg und Hinweis in der Bestellliste

test('abFuerAblage: nur was die Zuordnung braucht - keine Preise, kein Name aus dem Referenzfeld, kein Datum als Nummer', () => {
  const gelesen = { layout: 'vorgang', belegnummer: 'XX001/0001', belegdatum: '2026-12-10', bestellreferenz: null, referenzText: 'KOM. MUSTERMANN 9001 LT 10.12.2026 Banf 12345678',
    liefertermin: { art: 'datum', iso: '2026-12-15' }, summe: 99.5, probe: true,
    positionen: [{ ...TEPPICH, preis: 9.55, betrag: 127.97, zuschlag: 3, termin: null, unklar: [] }, abPos({ pos: 91000, bezeichnung: 'Logistikkostenbeitrag', menge: 1, einheit: 'stk', nebenkosten: true, preis: 19.9 })] };
  const a = abFuerAblage(gelesen);
  assert.deepEqual(Object.keys(a), ['layout', 'belegnummer', 'bestellreferenz', 'referenzText', 'positionen']);
  assert.equal(a.referenzText, '9001', 'vom Referenzfeld bleiben nur Zahlen mit vier bis sechs Stellen');
  assert.ok(!/MUSTERMANN|9\.55|127|19\.9/.test(JSON.stringify(a)));
  assert.deepEqual(a.positionen[0], { pos: '00500', artikel: null, bezeichnung: 'Teppichboden TESTA 400cm', zusatz: 'Testlinie 27', farbe: '082', farbname: null, menge: 13.4, einheit: 'm2', stueck: null,
    masse: [{ laengeCm: 335, breiteCm: 400 }], nebenkosten: false });
  assert.equal(a.positionen[1].pos, '91000');
  // die abgelegte Form ordnet genauso zu wie die gelesene - auch ueber die Nummer im Referenzfeld
  assert.equal(ordneAbZu({ ...a, lieferant: 'A', datum: '2026-12-10' }, [offen()]).status, 'sicher');
  assert.ok(ordneAbZu({ ...a, lieferant: 'A', datum: '2026-12-10' }, [offen({ menge: { m2: 20, lfm: 5, stueck: null }, masse: [] })]).positionen[0].belege.includes('referenz'));
  // keine AB gelesen: nichts ablegen
  for (const nichts of [null, {}, { layout: null, belegnummer: null, positionen: [] }, { layout: 'vorgang', belegnummer: null }]) assert.equal(abFuerAblage(nichts), null);
});

const JETZT = new Date('2026-12-12T09:00:00Z');
const beleg = (teil = {}) => ({ id: 'm1', art: 'ab', datum: '2026-12-10T08:00:00Z', lieferant: 'A', viewUrl: 'https://mail.example/m1', erledigt: null, entscheidung: null,
  zuordnung: { stufe: 'keine', orderIds: [], grund: '' }, pdf: { ab: abFuerAblage({ layout: 'vorgang', belegnummer: 'XX001/0001', positionen: [TEPPICH] }) }, ...teil });
const mitId = teil => offen({ orderId: 'O1', ...teil });

test('abVorschlaege: eindeutig -> ein Hinweis an genau dieser Bestellung, mit Belegen in Worten', () => {
  const v = abVorschlaege([beleg()], [mitId(), mitId({ orderId: 'O2', orderName: '#9002', lineItemId: 'L2', artikel: 'ANDERS4', farbnummer: '11', produktname: 'Teppichboden Anders 400 cm', kollektion: null })], { jetzt: JETZT });
  assert.deepEqual(v, { O1: { belegId: 'm1', datum: '2026-12-10T08:00:00Z', art: 'eindeutig', passt: ['Bezeichnung', 'Farbe', 'Maß'], dagegen: [], auch: [], link: 'https://mail.example/m1' } });
});

test('abVorschlaege: gleicher Artikel in zwei Bestellungen -> mehrdeutig an beiden, jede nennt die andere', () => {
  const v = abVorschlaege([beleg()], [mitId(), mitId({ orderId: 'O3', orderName: '#9003', lineItemId: 'L3' })], { jetzt: JETZT });
  assert.deepEqual([v.O1.art, v.O1.auch, v.O3.art, v.O3.auch], ['mehrdeutig', ['#9003'], 'mehrdeutig', ['#9001']]);
});

test('abVorschlaege: abweichende Menge bleibt als Kandidat mit Gegengrund stehen, abweichende Farbe oder Mass nicht', () => {
  const pakete = beleg({ pdf: { ab: abFuerAblage({ layout: 'vorgang', belegnummer: 'XX1', positionen: [PAKETE({ menge: 3, stueck: 3 })] }) } });
  const v = abVorschlaege([pakete], [PAKETWARE({ orderId: 'O1' })], { jetzt: JETZT });
  assert.deepEqual([v.O1.art, v.O1.passt, v.O1.dagegen], ['mehrdeutig', ['Artikelnummer', 'Bezeichnung'], ['Menge weicht ab (AB 3 Pak., bestellt 5)']]);
  assert.deepEqual(abVorschlaege([beleg()], [mitId({ farbnummer: '45' })], { jetzt: JETZT }), {});
  assert.deepEqual(abVorschlaege([beleg()], [mitId({ menge: { m2: 16, lfm: 4, stueck: null }, masse: [{ laengeCm: 400, breiteCm: 400 }] })], { jetzt: JETZT }), {});
});

test('abVorschlaege: kein Hinweis bei fester Zuordnung, erledigt, AB mit Nummer, ohne Lieferant, ohne gelesene AB, zu alt', () => {
  const p = [mitId()];
  for (const b of [beleg({ zuordnung: { stufe: 'sicher', orderIds: ['O1'] } }), beleg({ zuordnung: { stufe: 'bestaetigt', orderIds: ['O9'] } }), beleg({ zuordnung: { stufe: 'kein_shop', orderIds: [] } }),
    beleg({ erledigt: { am: 'x' } }), beleg({ art: 'lieferschein' }), beleg({ lieferant: null }), beleg({ pdf: { ab: null } }), beleg({ pdf: {} }), beleg({ pdf: undefined }),
    beleg({ pdf: { ab: { ...beleg().pdf.ab, bestellreferenz: '#9001' } } }), beleg({ datum: '2026-10-01T08:00:00Z' })]) {
    assert.deepEqual(abVorschlaege([b], p, { jetzt: JETZT }), {});
  }
  // ein Namensvorschlag der alten Zuordnung hindert nicht
  assert.equal(abVorschlaege([beleg({ zuordnung: { stufe: 'vorschlag', orderIds: ['O7'] } })], p, { jetzt: JETZT }).O1.art, 'eindeutig');
});

test('abVorschlaege: verworfene Bestellung kommt nicht wieder, gelieferte bekommt keinen Hinweis, eindeutig schlaegt mehrdeutig', () => {
  const zwei = [mitId(), mitId({ orderId: 'O3', orderName: '#9003', lineItemId: 'L3' })];
  const verworfen = abVorschlaege([beleg({ entscheidung: { art: 'abgelehnt', orderIds: ['O3'] } })], zwei, { jetzt: JETZT });
  assert.deepEqual([Object.keys(verworfen), verworfen.O1.art], [['O1'], 'eindeutig'], 'ohne die verworfene Bestellung bleibt genau eine');
  assert.deepEqual(abVorschlaege([beleg()], [mitId()], { jetzt: JETZT, offen: () => false }), {});
  const nurZubehoer = beleg({ id: 'm2', datum: '2026-12-11T08:00:00Z', pdf: { ab: abFuerAblage({ layout: 'vorgang', belegnummer: 'XX2', positionen: [abPos({ bezeichnung: 'Teppichboden TESTA 400cm', menge: 5, einheit: 'stk' })] }) } });
  assert.equal(abVorschlaege([nurZubehoer, beleg()], [mitId()], { jetzt: JETZT }).O1.belegId, 'm1');
  assert.deepEqual(abVorschlaege(null, null), {});
});

test('Vorschlag mit gespeichertem Bestellmass: gleich zaehlt, die Zugabe des Lieferanten gilt nur fuers Fertigmass', () => {
  const pos = offen({ menge: { m2: 7.13, lfm: null, stueck: null }, masse: [{ laengeCm: 310, breiteCm: 230 }], bestellmass: { v: 1, stueck: 1, bestellt: { b: 400, l: 313 }, kettel: { b: 230, l: 310 } } });
  const mit = l => ordneAbZu(ab([{ ...TEPPICH, menge: 4 * l / 100, masse: [{ laengeCm: l, breiteCm: 400 }] }]), [pos]).status;
  assert.equal(mit(313), 'sicher');
  assert.equal(mit(322), 'mehrdeutig', '322 waere nur Bestellmass plus Zugabe');
});

test('Vorschlag: das Bestellmass zaehlt auch, wenn das Fertigmass allein nicht passen wuerde', () => {
  // 18 cm laenger als das Fertigmass - mehr als die Zugabe, aber genau so bestellt
  const pos = bestellmass => offen({ menge: { m2: 7.13, lfm: null, stueck: null }, masse: [{ laengeCm: 310, breiteCm: 230 }], bestellmass });
  const a = ab([{ ...TEPPICH, menge: 7.64, masse: [{ laengeCm: 328, breiteCm: 233 }] }]);
  const r = ordneAbZu(a, [pos({ v: 1, stueck: 1, bestellt: { b: 233, l: 328 }, kettel: { b: 230, l: 310 } })]);
  assert.equal(r.status, 'sicher');
  assert.ok(r.positionen[0].belege.includes('mass'));
  assert.equal(ordneAbZu(a, [pos(null)]).status, 'mehrdeutig', 'ohne Bestellmass weicht das Mass ab');
});
