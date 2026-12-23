// AB-Abgleich: gelesene Auftragsbestaetigung gegen die Bestellposition. Alle Artikel, Nummern, Masse und Daten sind erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abAbgleich, abAbgleichText, befundTexte } from '../lib/ab-abgleich.mjs';

const JETZT = new Date('2099-03-20T10:00:00Z');
const O1 = 'gid://shopify/Order/9001';
const abPos = teil => ({ pos: '00500', artikel: 'TESTA4', bezeichnung: 'Teppichboden TESTA 400cm', zusatz: null, farbe: '082', farbname: null, menge: 13.4, einheit: 'm2', stueck: null, masse: [{ laengeCm: 335, breiteCm: 400 }], nebenkosten: false, ...teil });
const beleg = (positionen, { id = 'm1', nummer = 'XX001/0001', stufe = 'sicher', orderIds = [O1], ...teil } = {}) => ({
  id, art: 'ab', datum: '2099-03-10T08:00:00Z', lieferant: 'A', liefertermin: '2099-03-17', zuordnung: { stufe, orderIds }, pdf: { ab: { belegnummer: nummer, positionen } }, ...teil });
const position = teil => ({ orderId: O1, orderName: '#9001', lineItemId: 'L1', lieferant: 'A', bestelltAm: '2099-03-08T09:00:00Z', bestellungVom: '2099-03-07T10:00:00Z', artikel: 'TESTA4', farbnummer: '82', farbname: null,
  produktname: 'Teppichboden Testa 400 cm', kollektion: null, titel: 'Testa Teppichboden', menge: { m2: 13.4, lfm: 3.35, stueck: null }, gebinde: null, masse: [{ laengeCm: 335, breiteCm: 400 }], ...teil });
const lauf = (belege, positionen, opt = {}) => abAbgleich(belege, positionen, { jetzt: JETZT, ...opt });
const einer = (b, p) => { const r = lauf([].concat(b), [].concat(p)); assert.equal(r.befunde.length, 1); return r.befunde[0]; };
const arten = l => l.map(x => x.art);

test('Artikel, Farbe, Mass und Menge passen: nichts zu melden', () => {
  const f = einer(beleg([abPos()]), position());
  assert.equal(f.stand, 'passt');
  assert.deepEqual([f.abweichungen, f.hinweise, f.offen], [[], [], []]);
  assert.deepEqual(f.flaechen, [{ lineItemId: 'L1', m2: 13.4 }], 'die bestaetigte Flaeche geht an die Verschnitt-Auswertung');
});

test('Menge, Mass und Farbe weichen ab: je eine Meldung mit beiden Werten', () => {
  const menge = einer(beleg([abPos({ menge: 20, masse: [] })]), position({ masse: [] }));
  assert.equal(menge.stand, 'abweichung');
  assert.deepEqual(arten(menge.abweichungen), ['menge']);
  assert.match(menge.abweichungen[0].text, /^Testa Teppichboden: Menge weicht ab/);
  const mass = einer(beleg([abPos({ menge: 3, masse: [{ laengeCm: 75, breiteCm: 400 }] })]), position({ menge: { m2: 0.9, lfm: null, stueck: null }, masse: [{ laengeCm: 180, breiteCm: 50 }] }));
  assert.ok(arten(mass.abweichungen).includes('mass'));
  assert.match(befundTexte(mass).join(' '), /Maß weicht ab: AB 400 × 75 cm, unser Maß 50 × 180 cm/);
  const farbe = einer(beleg([abPos({ farbe: '045' })]), position());
  assert.deepEqual(arten(farbe.abweichungen), ['farbe']);
});

test('Zuschnitt in voller Rollenbreite deckt das Fertigmass: keine falsche Meldung', () => {
  const f = einer(beleg([abPos({ menge: 11.32, masse: [{ laengeCm: 283, breiteCm: 400 }] })]), position({ menge: { m2: 5.6, lfm: null, stueck: null }, masse: [{ laengeCm: 280, breiteCm: 200 }] }));
  assert.equal(f.stand, 'passt', JSON.stringify(f));
});

test('Zwei Teilstuecke fuer dieselbe Position zaehlen zusammen; doppeltes Stueck in Bestellmass bleibt als Hinweis stehen', () => {
  const teile = [abPos({ pos: '00500', menge: 6, masse: [] }), abPos({ pos: '00600', menge: 7.4, masse: [] })];
  const f = einer(beleg(teile), position({ masse: [] }));
  assert.equal(f.stand, 'passt', JSON.stringify(f));
  assert.deepEqual(f.flaechen, [{ lineItemId: 'L1', m2: 13.4 }]);
  const doppelt = einer(beleg([abPos({ pos: '00500' }), abPos({ pos: '00600' })]), position());
  assert.deepEqual(arten(doppelt.hinweise), ['mehrfach']);
  assert.match(doppelt.hinweise[0].text, /00500\+00600 nennen 2 Stücke/);
});

test('Liefertermin: spaeter als eingetragen oder deutlich spaeter als im Shop; frueher ist keine Meldung', () => {
  const eingetragen = einer(beleg([abPos()]), position({ termin: '2099-03-12' }));
  assert.deepEqual(arten(eingetragen.abweichungen), ['termin']);
  assert.match(eingetragen.abweichungen[0].text, /Liefertermin 17\.03\.2099, eingetragen war 12\.03\.2099/);
  assert.equal(einer(beleg([abPos()]), position({ termin: '2099-03-18' })).stand, 'passt');
  const shop = einer(beleg([abPos()], { liefertermin: '2099-05-15' }), position({ shopLieferzeit: '5–7 Werktage' }));
  assert.deepEqual(arten(shop.abweichungen), ['termin']);
  assert.match(shop.abweichungen[0].text, /Liefertermin 15\.05\.2099, im Shop steht .*Tage länger/);
  const fehlt = einer(beleg([abPos()], { liefertermin: null }), position());
  assert.deepEqual([fehlt.stand, ...arten(fehlt.hinweise)], ['hinweis', 'termin_fehlt']);
});

test('Artikel, den wir nicht bestellt haben, und bestellte Position, die fehlt', () => {
  const kleber = position({ lineItemId: 'L2', artikel: '7000001', farbnummer: null, produktname: 'Testkleber', titel: 'Testkleber', menge: { m2: null, lfm: null, stueck: 3 }, masse: [] });
  const fremd = abPos({ pos: '00700', artikel: '9999', bezeichnung: 'Prüfleiste', farbe: null, menge: 4, einheit: 'stk', masse: [] });
  const f = einer(beleg([abPos(), fremd, abPos({ pos: '91000', bezeichnung: 'Frachtanteil', nebenkosten: true })]), [position(), kleber]);
  assert.equal(f.stand, 'hinweis');
  assert.deepEqual(arten(f.hinweise).sort(), ['fehlt_in_ab', 'nicht_bestellt'], 'Nebenkosten zaehlen nicht');
  // noch nicht bestellt oder erst nach der AB bestellt: fehlt zu Recht
  for (const bestelltAm of [null, '2099-03-15T09:00:00Z']) assert.equal(einer(beleg([abPos()]), [position(), { ...kleber, bestelltAm }]).stand, 'passt');
});

test('Zweite AB mit anderer Nummer fragt nach doppelter Bestellung; dieselbe Nummer noch einmal zaehlt nur als neueste Fassung', () => {
  const erste = beleg([abPos()]);
  const zweite = beleg([abPos()], { id: 'm2', nummer: 'XX001/0002', datum: '2099-03-11T08:00:00Z' });
  const r = lauf([erste, zweite], [position()]);
  assert.deepEqual(r.befunde.map(f => [f.belegId, f.stand]), [['m2', 'hinweis'], ['m1', 'passt']]);
  assert.match(r.befunde[0].hinweise[0].text, /XX001\/0001, XX001\/0002.*doppelt bestellt\?/);
  const korrigiert = lauf([beleg([abPos({ menge: 99, masse: [] })]), beleg([abPos()], { id: 'm3', datum: '2099-03-12T08:00:00Z' })], [position()]);
  assert.deepEqual(korrigiert.befunde.map(f => [f.belegId, f.stand]), [['m3', 'passt']]);
});

test('Nur fest zugeordnete, gelesene AB im Zeitraum werden geprueft - der Rest wird gezaehlt, nicht geraten', () => {
  const r = lauf([
    beleg([abPos({ menge: 99 })], { id: 'v', nummer: 'V', stufe: 'vorschlag' }),
    beleg([abPos({ menge: 99 })], { id: 'k', nummer: 'K', stufe: 'keine', orderIds: [] }),
    beleg([], { id: 'l', nummer: 'L' }),
    beleg([abPos({ menge: 99 })], { id: 'alt', nummer: 'ALT', datum: '2098-12-01T08:00:00Z' }),
    beleg([abPos({ menge: 99 })], { id: 'c', nummer: 'C', lieferant: 'C' }),
    { ...beleg([abPos({ menge: 99 })], { id: 'r', nummer: 'R' }), art: 'rechnung' },
    beleg([abPos()], { id: 'b', stufe: 'bestaetigt' }),
  ], [position()]);
  assert.deepEqual(r.befunde.map(f => f.belegId), ['b']);
  assert.deepEqual(r.zahlen, { ab: 5, geprueft: 1, ohneBestellung: 3, nichtGelesen: 1, passt: 1, abweichung: 0, hinweis: 0, offen: 0 });
});

test('Nicht vergleichbare Einheit ist offen, keine Abweichung', () => {
  const f = einer(beleg([abPos({ artikel: '7000002', bezeichnung: 'Testleiste', farbe: null, menge: 25, einheit: 'm', masse: [] })]),
    position({ artikel: '7000002', farbnummer: null, produktname: 'Testleiste', titel: 'Testleiste', menge: { m2: null, lfm: null, stueck: 10 }, masse: [] }));
  assert.equal(f.stand, 'offen');
  assert.equal(f.offen.length, 1);
});

test('Ausgabe: Zahlen und Bestellnummern, passende nur mit --alle; Eingabe bleibt unveraendert', () => {
  const b = [beleg([abPos({ farbe: '045' })]), beleg([abPos()], { id: 'm2', nummer: 'XX2', orderIds: ['O2'] })];
  const p = [position({ kundenname: 'Erika Beispiel' }), position({ orderId: 'O2', orderName: '#9002', lineItemId: 'L2' })];
  const vorher = JSON.stringify([b, p]);
  const r = lauf(b, p);
  assert.equal(JSON.stringify([b, p]), vorher);
  const kurz = abAbgleichText(r);
  assert.match(kurz, /2 gegen die Bestellung geprüft – 1 mit Abweichung/);
  assert.match(kurz, /ABWEICHUNG {2}#9001 · Lieferant A · AB XX001\/0001 vom 10\.03\.2099/);
  assert.doesNotMatch(kurz, /#9002|Erika/);
  assert.match(abAbgleichText(r, { alle: true }), /passt {2}#9002/);
});
