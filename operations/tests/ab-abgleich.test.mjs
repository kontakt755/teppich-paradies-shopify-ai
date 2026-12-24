// AB-Abgleich: gelesene Auftragsbestaetigung gegen die Bestellposition. Alle Artikel, Nummern, Masse und Daten sind erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abAbgleich, abAbgleichText, befundTexte, befundZeilen, ungeklaerteAeltere } from '../lib/ab-abgleich.mjs';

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
  const mass = einer(beleg([abPos({ menge: 3.6, masse: [{ laengeCm: 90, breiteCm: 400 }] })]), position({ menge: { m2: 1.26, lfm: null, stueck: null }, masse: [{ laengeCm: 210, breiteCm: 60 }] }));
  assert.ok(arten(mass.abweichungen).includes('mass'));
  assert.match(befundTexte(mass).join(' '), /Maß weicht ab: AB 400 × 90 cm, unser Maß 60 × 210 cm/);
  const farbe = einer(beleg([abPos({ farbe: '045' })]), position());
  assert.deepEqual(arten(farbe.abweichungen), ['farbe']);
});

test('Zuschnitt in voller Rollenbreite deckt das Fertigmass: keine falsche Meldung', () => {
  const f = einer(beleg([abPos({ menge: 11.32, masse: [{ laengeCm: 283, breiteCm: 400 }] })]), position({ menge: { m2: 5.6, lfm: null, stueck: null }, masse: [{ laengeCm: 280, breiteCm: 200 }] }));
  assert.equal(f.stand, 'passt', JSON.stringify(f));
});

test('Zwei Teilstuecke fuer dieselbe Position zaehlen zusammen; ein Stueck zu viel ist eine Abweichung', () => {
  const teile = [abPos({ pos: '00500', menge: 6, masse: [] }), abPos({ pos: '00600', menge: 7.4, masse: [] })];
  const f = einer(beleg(teile), position({ masse: [] }));
  assert.equal(f.stand, 'passt', JSON.stringify(f));
  assert.deepEqual(f.flaechen, [{ lineItemId: 'L1', m2: 13.4 }]);
  const doppelt = einer(beleg([abPos({ pos: '00500' }), abPos({ pos: '00600' })]), position());
  assert.deepEqual(arten(doppelt.abweichungen), ['menge']);
  assert.match(doppelt.abweichungen[0].text, /AB 2 Stück, bestellt 1/);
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
  assert.deepEqual(korrigiert.befunde.map(f => [f.belegId, f.stand]), [['m3', 'hinweis']]);
  assert.deepEqual(arten(korrigiert.befunde[0].hinweise), ['fassung'], 'die falsche Menge der alten Fassung ist keine Abweichung mehr, die Aenderung steht da');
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
  assert.match(abAbgleichText(r, { alle: true }), /passt \(Artikel, Farbe, Maß, Menge\) {2}#9002/);
});

const BM = teil => ({ v: 1, referenz: '#9001-1', stueck: 1, bestellt: { b: 233, l: 313 }, kettel: { b: 230, l: 310 }, text: '', ...teil });
const mitBm = (bm = {}, teil = {}) => position({ masse: [{ laengeCm: 310, breiteCm: 230 }], menge: { m2: 7.13, lfm: null, stueck: null }, bestellmass: BM(bm), ...teil });
const stueck = (b, l, n = 1) => abPos({ masse: [{ laengeCm: l, breiteCm: b }], menge: Math.round(b * l * n / 100) / 100 });

test('Gespeichertes Bestellmass: nur dieses zaehlt - Kettelmass, falsche Rollenbreite oder fehlende Zugabe sind Abweichungen', () => {
  assert.equal(einer(beleg([stueck(233, 313)]), mitBm()).stand, 'passt');
  const kettel = einer(beleg([stueck(230, 310)]), mitBm());
  assert.deepEqual(arten(kettel.abweichungen), ['mass']);
  assert.match(kettel.abweichungen[0].text, /Kettelmaß, bestellt war 233 × 313 cm/);
  const rolle = mitBm({ bestellt: { b: 400, l: 313 }, volleBreite: true });
  assert.equal(einer(beleg([stueck(400, 313)]), rolle).stand, 'passt');
  for (const [b, l] of [[400, 310], [500, 313]]) assert.equal(einer(beleg([stueck(b, l)]), rolle).stand, 'abweichung', `${b} x ${l}`);
});

test('Nach passendem Mass zaehlt die Stueckzahl; nicht ablesbar heisst offen, nie passt', () => {
  assert.equal(einer(beleg([stueck(233, 313)]), mitBm({ stueck: 2 }, { menge: { m2: 14.26, lfm: null, stueck: null } })).abweichungen[0].art, 'menge');
  const drei = einer(beleg([stueck(233, 313, 3)]), mitBm());
  assert.match(drei.abweichungen[0].text, /AB 3 Stück, bestellt 1/);
  assert.equal(einer(beleg([stueck(230, 310)]), mitBm({}, { bestellmass: null, menge: { m2: 14.26, lfm: null, stueck: null } })).stand, 'abweichung', 'auch ohne Bestellmass, ueber die verkaufte Flaeche');
  const unklar = einer(beleg([{ ...stueck(233, 313), menge: null }]), mitBm());
  assert.equal(unklar.stand, 'offen');
  assert.match(unklar.offen[0].text, /Stückzahl nicht prüfbar/);
});

test('Zwei gleiche Positionen, eine AB-Zeile: die zweite fehlt; zwei Zeilen oder zwei AB bestaetigen beide', () => {
  const zwei = [position(), position({ lineItemId: 'L2' })];
  assert.deepEqual(arten(einer(beleg([abPos()]), zwei).hinweise), ['fehlt_in_ab']);
  assert.equal(einer(beleg([abPos(), abPos({ pos: '00600' })]), zwei).stand, 'passt');
  assert.deepEqual(lauf([beleg([abPos()]), beleg([abPos()], { id: 'm2', nummer: 'XX2', datum: '2099-03-11T08:00:00Z' })], zwei).befunde.map(f => f.stand), ['passt', 'passt']);
});

test('Mehr bestaetigt als bestellt faellt auch bei mehreren Positionen auf, nie passt', () => {
  const zwei = [position(), position({ lineItemId: 'L2' })];
  const drei = einer(beleg([abPos(), abPos({ pos: '00600' }), abPos({ pos: '00700' })]), zwei);
  assert.deepEqual([drei.stand, ...arten(drei.hinweise)], ['hinweis', 'zu_viel']);
  assert.match(befundTexte(drei)[0], /AB-Position 00700 .*mehr bestätigt als bestellt/);
  // verschiedene Masse: nur das eine Stueck ist doppelt
  const gross = position({ lineItemId: 'L2', menge: { m2: 20, lfm: 5, stueck: null }, masse: [{ laengeCm: 500, breiteCm: 400 }] });
  const f = einer(beleg([abPos(), abPos({ pos: '00600' }), abPos({ pos: '00700', menge: 20, masse: [{ laengeCm: 500, breiteCm: 400 }] })]), [position(), gross]);
  assert.deepEqual(arten(f.hinweise), ['zu_viel']);
  // eine Position, zwei Zeilen mit verschiedenem Zusatztext: werden nicht zusammengezaehlt, sind aber trotzdem eine zu viel
  assert.deepEqual(arten(einer(beleg([abPos({ zusatz: 'Lager 1' }), abPos({ pos: '00600', zusatz: 'Lager 2' })]), position()).hinweise), ['zu_viel']);
  // ist die zweite Position nur nicht vergleichbar, gehoert ihr die zweite Zeile: offen, kein "zu viel"
  const unklar = einer(beleg([abPos(), abPos({ pos: '00600' })]), [position(), position({ lineItemId: 'L2', menge: { m2: null, lfm: null, stueck: null } })]);
  assert.deepEqual([unklar.stand, unklar.hinweise.length], ['offen', 0], JSON.stringify(unklar));
});

test('Zwei Zeilen "je 1 Stueck" ohne Menge zaehlen zusammen: passt zu 2 bestellten, zu viel fuer 1', () => {
  const zeile = pos => abPos({ pos, menge: null, einheit: null, stueck: 1 });
  const bestellt = n => position({ menge: { m2: 13.4 * n, lfm: null, stueck: null } });
  const zwei = einer(beleg([zeile('00500'), zeile('00600')]), bestellt(2));
  assert.equal(zwei.stand, 'passt', JSON.stringify(zwei));
  assert.match(einer(beleg([zeile('00500'), zeile('00600')]), bestellt(1)).abweichungen[0].text, /AB 2 Stück, bestellt 1/);
  assert.equal(einer(beleg([zeile('00500'), { ...zeile('00600'), stueck: null }]), bestellt(2)).stand, 'offen', 'eine Zeile ohne Stueckzahl: nicht pruefbar');
});

test('Meterware ohne Fertigmass: passt die Schnittlaenge zu den Laufmetern, zaehlt trotzdem die Stueckzahl', () => {
  const meterware = position({ masse: [] });
  assert.equal(einer(beleg([abPos()]), meterware).stand, 'passt');
  for (const teil of [{ menge: 40.2 }, { menge: null, einheit: null, stueck: 3 }]) {
    assert.match(einer(beleg([abPos(teil)]), meterware).abweichungen[0]?.text ?? '', /AB 3 Stück, bestellt 1/, JSON.stringify(teil));
  }
  assert.equal(einer(beleg([abPos({ menge: null, einheit: null })]), meterware).stand, 'offen');
});

test('Meterware: neben den Laufmetern zaehlt die Flaeche - falsche Rollenbreite ist eine Abweichung', () => {
  const ware = (lfm, m2) => position({ masse: [], menge: { m2, lfm, stueck: null } });
  const ab = (l, b, menge = l * b / 1e4) => beleg([abPos({ menge, masse: [{ laengeCm: l, breiteCm: b }] })]);
  assert.match(einer(ab(400, 250), ware(4, 20)).abweichungen[0]?.text ?? '', /AB 10 m², bestellt 20/);
  assert.deepEqual(arten(einer(ab(300, 500), ware(3, 12)).abweichungen), ['menge']);
  assert.equal(einer(ab(170, 400), ware(1.7, 7)).stand, 'passt', 'der Shop rundet auf ganze m2 auf');
  // Flaeche gleich, aber andere Laenge oder in Stuecken: nicht pruefbar
  assert.equal(einer(ab(1000, 200), ware(5, 20)).stand, 'offen');
  assert.equal(einer(beleg([abPos({ menge: 20, masse: [{ laengeCm: 250, breiteCm: 400 }, { laengeCm: 250, breiteCm: 400 }] })]), ware(5, 20)).stand, 'offen');
  assert.match(einer(ab(400, 250), ware(4, null)).offen[0]?.text ?? '', /Breite nicht prüfbar/);
});

test('Farbcode mit Buchstaben: ein Zeichen anders ist eine Abweichung, andere Schreibweise nicht pruefbar', () => {
  const farbe = (ab, bestellt) => einer(beleg([abPos({ farbe: ab })]), position({ farbnummer: bestellt }));
  assert.match(farbe('7Q16', '7Q15').abweichungen[0]?.text ?? '', /Farbe weicht ab \(AB 7Q16, bestellt 7Q15\)/);
  assert.equal(farbe('7Q15', '7q15').stand, 'passt');
  const anders = farbe('Q15', '7Q15');
  assert.deepEqual([anders.stand, anders.verglichen.includes('Farbe')], ['offen', false]);
  assert.match(anders.offen[0].text, /Farbe nicht prüfbar \(AB Q15, bestellt 7Q15\)/);
});

test('Andere Artikelnummer bei gleichem Namen: nicht pruefbar, und "Artikel" gilt nicht als verglichen', () => {
  const f = einer(beleg([abPos({ artikel: 'TESTA8' })]), position());
  assert.deepEqual([f.stand, f.verglichen], ['offen', ['Farbe', 'Maß', 'Menge']]);
  assert.match(f.offen[0].text, /Artikel nicht prüfbar \(AB TESTA8, bestellt TESTA4\)/);
  assert.equal(einer(beleg([abPos({ artikel: null })]), position()).stand, 'passt', 'ohne Nummer auf der AB zaehlt der Name');
  // Stehen beide Artikel in der Bestellung, gehoert jede Zeile zu ihrer Nummer - in jeder Reihenfolge
  const zwei = [position(), position({ lineItemId: 'L2', artikel: 'TESTA8' })];
  for (const nummern of [['TESTA4', 'TESTA8'], ['TESTA8', 'TESTA4']]) assert.equal(einer(beleg(nummern.map((artikel, i) => abPos({ pos: `0${i}`, artikel }))), zwei).stand, 'passt', nummern.join());
  // zu viel bestaetigt faellt auch dann auf
  assert.ok(arten(einer(beleg([1, 2, 3].map(i => abPos({ pos: `0${i}`, artikel: 'EAN77' }))), [position(), position({ lineItemId: 'L2' })]).hinweise).includes('zu_viel'));
});

test('Nur der Name verglichen: "Artikelname" statt "Artikel"; verschiedene Groessen im Namen sind nicht pruefbar', () => {
  const ohneNummer = (ab, bestellt, teil = {}) => einer(beleg([abPos({ artikel: null, bezeichnung: ab, ...teil })]), position({ produktname: bestellt }));
  assert.deepEqual(ohneNummer('Teppichboden TESTA 400cm', 'Teppichboden Testa 400 cm Testlinie 27').verglichen, ['Artikelname', 'Farbe', 'Maß', 'Menge']);
  assert.deepEqual(einer(beleg([abPos()]), position()).verglichen, ['Artikel', 'Farbe', 'Maß', 'Menge'], 'mit Nummer bleibt es beim Artikel');
  for (const [ab, bestellt] of [['Prüfleiste 80 mm', 'Prüfleiste 60 mm'], ['Prüfleiste 80x16 mm', 'Prüfleiste 60 x 16 mm'], ['Prüfleiste 80', 'Prüfleiste 60 mm'], ['Teppichboden TESTA 500cm', 'Teppichboden Testa 400 cm Testlinie 27'], ['Testa 927', 'Testa 926'], ['Testa 25KGS', 'Testa 20KGS']]) {
    const f = ohneNummer(ab, bestellt);
    assert.deepEqual([f.stand, f.verglichen], ['offen', ['Farbe', 'Maß', 'Menge']], `${ab} / ${bestellt}`);
    assert.match(f.offen[0].text, /Artikel nicht prüfbar: andere Größe oder Nummer im Namen \(AB „.*“, bestellt „.*“\)/);
  }
  // gleiche Groesse in anderer Einheit, eine Seite nennt mehr oder nichts, oder die Zahl ist die Farbe
  for (const [ab, bestellt] of [['Prüfleiste 6 cm', 'Prüfleiste 60 mm'], ['Prüfleiste 6 x 1,6 cm', 'Prüfleiste 60x16 mm'], ['Prüfleiste 2,5 m', 'Prüfleiste 250 cm'], ['Testa', 'Testa 400 cm'], ['Testa 082', 'Testa 400 cm']]) assert.equal(ohneNummer(ab, bestellt).stand, 'passt', `${ab} / ${bestellt}`);
  // gleiche Artikelnummer: die belegt den Artikel, der Name entscheidet dann nicht
  assert.equal(einer(beleg([abPos({ bezeichnung: 'Teppichboden TESTA 500cm' })]), position()).stand, 'passt');
  // stehen beide Groessen in der Bestellung, gehoert jede Zeile zu ihrer
  const zwei = [position({ produktname: 'Prüfleiste 60 mm' }), position({ lineItemId: 'L2', produktname: 'Prüfleiste 80 mm' })];
  assert.equal(einer(beleg([80, 60].map(n => abPos({ pos: `0${n}`, artikel: null, bezeichnung: `Prüfleiste ${n} mm` }))), zwei).stand, 'passt');
  // eine Zeile mit Nummer, eine nur mit Namen: gemeinsam verglichen ist nur der Name
  assert.deepEqual(einer(beleg([abPos(), abPos({ pos: '00600', artikel: null })]), [position(), position({ lineItemId: 'L2' })]).verglichen, ['Artikelname', 'Farbe', 'Maß', 'Menge']);
});

test('EAN auf der AB gegen unsere Einkaufsnummer: kein offener Punkt, aber "nicht verglichen" steht dabei', () => {
  const EAN = '2099000000019';
  const r = lauf([beleg([abPos({ artikel: EAN })])], [position()]);
  const [f] = r.befunde;
  assert.deepEqual([f.stand, f.verglichen, f.nichtVerglichen], ['passt', ['Artikelname', 'Farbe', 'Maß', 'Menge'], ['Artikelnummer']]);
  assert.match(abAbgleichText(r, { alle: true }), /passt \(Artikelname, Farbe, Maß, Menge; nicht verglichen: Artikelnummer\)/);
  assert.deepEqual(einer(beleg([abPos()]), position()).nichtVerglichen, []);
  // 13 Ziffern ohne gueltige Pruefziffer oder zwei verschiedene EAN: weiter nicht pruefbar
  assert.equal(einer(beleg([abPos({ artikel: '2099000000013' })]), position()).stand, 'offen');
  assert.equal(einer(beleg([abPos({ artikel: EAN })]), position({ artikel: '2099000000026' })).stand, 'offen');
  // andere Groesse im Namen bleibt auch mit EAN nicht pruefbar
  assert.equal(einer(beleg([abPos({ artikel: EAN, bezeichnung: 'Testa 500 cm' })]), position()).stand, 'offen');
});

test('Zahl ohne Gegenstueck im Namen bleibt nicht pruefbar, auch hinter Serie, Klasse oder vor %; nur andere Schreibweisen sind gleich', () => {
  const urteil = (ab, bestellt, teil = {}, best = {}) => { const f = einer(beleg([abPos({ artikel: null, bezeichnung: ab, ...teil })]), position({ produktname: bestellt, ...best })); return [f.stand, f.nichtVerglichen]; };
  const code = [{ farbe: '1P15' }, { farbnummer: '1P15' }];
  assert.deepEqual(urteil('Testa', 'Testa Serie 2000 400 cm'), ['passt', []]);
  assert.deepEqual(urteil('Testa Serie 2000 400 cm', 'Testa 400 cm'), ['passt', []]);
  assert.deepEqual(urteil('Prüfleiste 60/16', 'Prüfleiste 60x16 mm'), ['passt', []], 'dieselben Zahlen, einmal ohne Einheit');
  for (const [ab, bestellt] of [['Testa 4,00 mtr', 'Testa 400 cm'], ['Testa 4 Meter', 'Testa 400 cm'], ['Prüfleiste 1.000 mm', 'Prüfleiste 1 m']]) assert.deepEqual(urteil(ab, bestellt), ['passt', []], ab);
  for (const [ab, bestellt] of [
    // abweichende Zahl ohne Einheit, auch neben einer gemeinsamen Groesse
    ['Prüfleiste 80 2,5 m', 'Prüfleiste 60 mm 2,5 m'], ['Prüfleiste H80 2,5 m', 'Prüfleiste 60 mm 2,5 m'], ['Prüfleiste 80/16 mm', 'Prüfleiste 60x16 mm'], ['Testa 6 mm 500', 'Testa 6 mm 400 cm'],
    ['Prüfkleber 14 L', 'Prüfkleber 14 kg'], ['Prüfleiste 80 mm', 'Prüfleiste 2 kg'], ['Prüfleiste 80', 'Prüfleiste 60 mm'], ['Testa 500', 'Testa 400 cm'], ['Testa 5,00', 'Testa 400 cm'], ['Prüfkleber 14', 'Prüfkleber 6 kg'],
    // Was wie eine Kennzahl aussieht, kann eine Groesse sein: keine Ausnahme
    ...['Testa Serie 2000', 'Testa Nutzungsklasse 33', 'Testa 550 g/m2', 'Testa 550 g/m²', 'Testa 100% PA', 'Testa Serie 500 breit'].map(ab => [ab, 'Testa 400 cm']),
    ['Prüfleiste Serie 80-16 mm', 'Prüfleiste 60x16 mm'], ['Prüfleiste Serie 80 2,5 m', 'Prüfleiste 60 mm 2,5 m'], ['Prüfleiste Serie 80', 'Prüfleiste 60 mm'],
    ['Testa Serie 2000 500 cm', 'Testa 400 cm'], ['Testa Serie 2000 80', 'Testa 60 mm'], ['Testa Serie 80 mm', 'Testa 60 mm'], ['Testa Serie 80x16 mm', 'Testa 60x16 mm'], ['Testa Serie 80/16 mm', 'Testa 60/16 mm'],
    // Kennzahl gegen Kennzahl oder gegen eine Zahl, die eine sein kann
    ['Testa Klasse 33', 'Testa Klasse 23'], ['Testa Serie 2000', 'Testa 3000'], ['Testa Serie 2000 400 cm', 'Testa Serie 3000 400 cm'],
    ['Testa 1P15', 'Testa 400 cm'], ['Testa 5 m2', 'Testa 5 cm'], ['Testa 1.200 m2', 'Testa 1.200 mm'], ['Testa 1,2 qm', 'Testa 1,2 m'], ['Testa 33 m2', 'Testa Klasse 33 400 cm'], ['Testa 33 m2', 'Testa 33'], ['Testa 5,00 mtr', 'Testa 400 cm'], ['Prüfleiste 1.200 mm', 'Prüfleiste 1 m'], ['Prüfbelag 0.550 mm', 'Prüfbelag 550 mm'],
  ]) for (const [x, y] of [[ab, bestellt], [bestellt, ab]]) assert.equal(urteil(x, y)[0], 'offen', `${x} / ${y}`);
  for (const bestellt of ['Testa 16', 'Testa 400 cm']) assert.equal(urteil('Testa 1P15', bestellt, ...code)[0], 'offen', bestellt);
  for (const [x, y] of [['Testa 60 % 250 cm', 'Testa 80 % 2,5 m 4 mtr'], ['Testa 80 % 2,5 m 4 mtr', 'Testa 60 % 250 cm']]) assert.equal(urteil(x, y, { farbe: '80' }, { farbnummer: '80' })[0], 'offen', x);
});

test('Groesse im Zusatz der AB zaehlt wie eine im Namen', () => {
  const f = (zusatz, bestellt = 'Prüfleiste 60 mm') => einer(beleg([abPos({ artikel: null, bezeichnung: 'Prüfleiste', zusatz })]), position({ produktname: bestellt }));
  assert.equal(f('80 mm').stand, 'offen');
  assert.match(f('80 mm').offen[0].text, /AB „Prüfleiste 80 mm“, bestellt „Prüfleiste 60 mm“/);
  assert.deepEqual(['60 mm', '6 cm', null].map(z => f(z).stand), ['passt', 'passt', 'passt']);
  // eine passende Groesse im Zusatz macht die abweichende Zahl im Namen nicht gut
  assert.equal(einer(beleg([abPos({ artikel: null, bezeichnung: 'Prüfleiste 80', zusatz: '60 mm' })]), position({ produktname: 'Prüfleiste 60 mm' })).stand, 'offen');
  // nackte Zahlen im Zusatz (Dessin, Vorgang) sind kein Teil des Namens
  assert.deepEqual([f('Vorgang 4711', 'Prüfleiste 12').stand, f('Vorgang 4711').nichtVerglichen], ['passt', []]);
});

test('Neben der EAN steht eine andere Nummer unserer Bauart: nicht pruefbar', () => {
  const f = (teil, bestellt = {}) => einer(beleg([abPos({ artikel: '2099000000019', ...teil })]), position(bestellt));
  for (const teil of [{ zusatz: 'Art.-Nr. TESTA5' }, { bezeichnung: 'Teppichboden TESTA 400cm TESTA-5' }]) {
    assert.equal(f(teil).stand, 'offen', JSON.stringify(teil));
    assert.match(f(teil).offen[0].text, /Artikel nicht prüfbar \(AB TESTA-?5, bestellt TESTA4\)/);
    assert.ok(!f(teil).verglichen.includes('Artikelname'));
  }
  assert.equal(f({ zusatz: 'Nr. 700124' }, { artikel: '700123' }).stand, 'offen');
  // unsere Nummer selbst, auch ohne die Farbe am Ende, oder andere Angaben
  assert.equal(f({ zusatz: 'Art.-Nr. TESTA4' }).stand, 'passt');
  assert.equal(f({ zusatz: 'TESTA4' }, { artikel: 'TESTA4_082' }).stand, 'passt');
  for (const zusatz of ['550 g/m2', 'Breite 400 cm', 'Klasse 33', 'EAN 2099000000019']) assert.equal(f({ zusatz }).stand, 'passt', zusatz);
  for (const zusatz of ['Auftrag 700124', 'Auftrags-Nr. 700124', 'Tel.: 700124', 'Telefax 700124']) assert.equal(f({ zusatz }, { artikel: '700123' }).stand, 'passt', zusatz);
  assert.equal(f({ zusatz: '123456 mm, 70 Stück' }, { artikel: '700123' }).stand, 'passt');
});

test('Zeilen fuer die Anzeige tragen ihre Art: Abweichung zuerst, nicht Pruefbares bleibt als solches kenntlich', () => {
  const f = einer(beleg([abPos({ menge: 40.2 }), abPos({ pos: '00600', artikel: 'ANDERS9' })]), [position(), position({ lineItemId: 'L2', menge: { m2: 13.4, lfm: null, stueck: null } })]);
  assert.deepEqual([...new Set(befundZeilen(f).map(z => z.art))], ['abweichung', 'offen'], JSON.stringify(befundZeilen(f)));
  assert.deepEqual(befundZeilen(f).map(z => z.text), befundTexte(f));
});

test('Kleine Flaechen: das Aufrunden auf ganze m2 erklaert nur eine kleine Luecke', () => {
  const m2 = (ab, bestellt) => einer(beleg([abPos({ menge: ab, masse: [] })]), position({ masse: [], menge: { m2: bestellt, lfm: null, stueck: null } })).stand;
  assert.deepEqual([m2(0.2, 1), m2(1.01, 2), m2(1.8, 2), m2(6.4, 7), m2(1, 1), m2(5.9, 7)], ['offen', 'offen', 'passt', 'passt', 'passt', 'abweichung']);
  const lfm = einer(beleg([abPos({ menge: 1.5, masse: [{ laengeCm: 300, breiteCm: 50 }] })]), position({ masse: [], menge: { m2: 2, lfm: 0.5, stueck: null } }));
  assert.equal(lfm.stand, 'offen');
});

test('Ein Stueck mit passendem Mass, aber unpassender Flaeche: nicht pruefbar', () => {
  assert.equal(einer(beleg([abPos({ stueck: 1, menge: 17 })]), position()).stand, 'offen');
});

test('Gemeinsamer Zuschnitt: das eine Stueck bestaetigt alle Teppiche daraus', () => {
  const bm = { gemeinsam: true, bestellt: { b: 400, l: 313 }, gruppeIds: ['L1', 'L2'], gruppenRefs: [], mitglieder: [{ b: 230, l: 310 }, { b: 150, l: 310 }] };
  const f = einer(beleg([stueck(400, 313)]), [mitBm(bm), mitBm({ ...bm, kettel: { b: 150, l: 310 } }, { lineItemId: 'L2', masse: [{ laengeCm: 310, breiteCm: 150 }], menge: { m2: 4.65, lfm: null, stueck: null } })]);
  assert.equal(f.stand, 'passt', JSON.stringify(f));
});

test('Termin: ist die Ware schon unterwegs, gibt es keine Terminmeldung mehr', () => {
  const spaet = teil => einer(beleg([abPos()], { liefertermin: '2099-05-15' }), position({ termin: '2099-03-12', ...teil }));
  assert.equal(spaet({}).stand, 'abweichung');
  assert.equal(spaet({ unterwegs: true }).stand, 'passt');
  assert.equal(einer(beleg([abPos()], { liefertermin: null }), position({ unterwegs: true })).stand, 'passt');
});

test('Lieferanschrift: falsche Postleitzahl bei Direktlieferung; unsere und die des Kettlers sagen nichts', () => {
  const plz = (liste, teil = {}) => abAbgleich([{ ...beleg([abPos()]), pdf: { ...beleg([abPos()]).pdf, lieferPlz: liste } }], [position({ direkt: true, lieferPlz: '01234', ...teil })], { jetzt: JETZT, eigenePlz: ['09991', '09992'] }).befunde[0];
  const falsch = plz(['01243']);
  assert.deepEqual(arten(falsch.abweichungen), ['anschrift']);
  assert.match(falsch.abweichungen[0].text, /AB nennt Postleitzahl 01243, in der Bestellung steht 01234/);
  assert.ok(plz(['09991', '01234']).verglichen.includes('Postleitzahl'));
  for (const f of [plz([]), plz(['09992'], { direkt: false }), plz(['09991'], { direkt: null }), plz(['01234', '00500'], { direkt: null })]) {
    assert.equal(f.stand, 'passt');
    assert.ok(!f.verglichen.includes('Postleitzahl'), 'nicht verglichen, also auch nicht behauptet');
  }
});

test('Lieferanschrift nicht pruefbar steht als offen da: nur unsere Postleitzahl trotz Direktlieferung, kein Lieferziel, Lieferweg nicht vermerkt', () => {
  for (const [liste, teil] of [[['09991'], {}], [['09992'], {}], [['01243'], { lieferPlz: null }], [['01243'], { direkt: null }]]) {
    const f = abAbgleich([{ ...beleg([abPos()]), pdf: { ...beleg([abPos()]).pdf, lieferPlz: liste } }], [position({ direkt: true, lieferPlz: '01234', ...teil })], { jetzt: JETZT, eigenePlz: ['09991', '09992'] }).befunde[0];
    assert.deepEqual([f.stand, f.abweichungen.length, f.offen.length], ['offen', 0, 1], JSON.stringify([liste, teil]));
    assert.match(befundTexte(f)[0], /^Lieferanschrift nicht prüfbar: AB nennt Postleitzahl 0/);
    assert.ok(!f.verglichen.includes('Postleitzahl'));
  }
});

test('Sammel-AB fuer mehrere Kunden: jede Postleitzahl zaehlt - alle da passt, eine fehlt ist offen, eine fremde weicht ab', () => {
  const zwei = [position({ direkt: true, lieferPlz: '01234' }), position({ orderId: 'O2', orderName: '#9002', lineItemId: 'L2', direkt: true, lieferPlz: '05678' })];
  const mit = (liste, positionen = zwei) => { const b = beleg([abPos(), abPos({ pos: '00600' })], { orderIds: [O1, 'O2'] }); return abAbgleich([{ ...b, pdf: { ...b.pdf, lieferPlz: liste } }], positionen, { jetzt: JETZT, eigenePlz: ['09991'] }).befunde[0]; };
  assert.equal(mit(['01234', '05678']).stand, 'passt');
  assert.ok(mit(['01234', '05678']).verglichen.includes('Postleitzahl'));
  const fehlt = mit(['09991', '01234']);
  assert.deepEqual([fehlt.stand, fehlt.verglichen.includes('Postleitzahl')], ['offen', false]);
  assert.match(fehlt.offen[0].text, /in der Bestellung steht 05678/);
  const fremd = mit(['01234', '05687']);
  assert.deepEqual(arten(fremd.abweichungen), ['anschrift']);
  assert.match(fremd.abweichungen[0].text, /AB nennt Postleitzahl 05687, in der Bestellung steht 05678/);
  // "00500" ist die Positionsnummer aus der Zeile darunter, keine Postleitzahl.
  assert.equal(mit(['01234', '00500']).stand, 'offen');
  // Die andere Position geht ueber uns und steht nicht auf der AB: ihr Lieferziel zaehlt hier nicht.
  assert.equal(abAbgleich([{ ...beleg([abPos()]), pdf: { ...beleg([abPos()]).pdf, lieferPlz: ['09991'] } }], [position({ direkt: false, lieferPlz: '01234' }), position({ lineItemId: 'L3', artikel: '7000001', produktname: 'Testkleber', farbnummer: null, bestelltAm: null, direkt: true, lieferPlz: '01234' })], { jetzt: JETZT, eigenePlz: ['09991'] }).befunde[0].stand, 'passt');
});

const anschrift = (liste, positionen, lieferangaben = null) => { const b = beleg(positionen.map((_, i) => abPos({ pos: `0${i}` })), { lieferangaben }); return abAbgleich([{ ...b, pdf: { ...b.pdf, lieferPlz: liste } }], positionen, { jetzt: JETZT, eigenePlz: ['09991', '09992'] }).befunde[0]; };

test('Ware fuer Kettler oder Laden, die AB nennt die Kundenadresse: Abweichung', () => {
  const ueberUns = position({ direkt: false, lieferPlz: '01234' });
  const falsch = anschrift(['01234'], [ueberUns]);
  assert.deepEqual(arten(falsch.abweichungen), ['anschrift']);
  assert.match(falsch.abweichungen[0].text, /AB nennt Postleitzahl 01234 des Kunden, die Ware soll zuerst zu uns oder zum Kettler/);
  assert.equal(anschrift(['09992'], [ueberUns]).stand, 'passt');
  assert.equal(anschrift(['09992', '01234'], [ueberUns]).stand, 'offen', 'beide stehen da: nicht pruefbar');
  assert.equal(anschrift(['05555'], [ueberUns]).stand, 'offen', 'eine Adresse, die niemand kennt');
  assert.equal(anschrift(['01234'], [position({ direkt: null, lieferPlz: '01234' })]).stand, 'passt', 'Lieferweg nicht vermerkt');
  assert.equal(anschrift(['09991'], [position({ direkt: false, lieferPlz: '09991' })]).stand, 'passt', 'Kunde im selben Ort wie wir');
  // eine Position direkt, eine ueber uns: beide Adressen muessen dastehen
  const gemischt = [position({ direkt: true, lieferPlz: '01234' }), position({ lineItemId: 'L2', direkt: false, lieferPlz: '01234' })];
  assert.equal(anschrift(['01234', '09991'], gemischt).stand, 'passt');
  assert.equal(anschrift(['01234'], gemischt).stand, 'offen');
});

test('Abholung: die Adresse auf der AB zaehlt nicht - soll die Ware direkt zum Kunden, ist Abholung eine Abweichung', () => {
  const abholung = { art: 'abholung', versandart: { text: 'Abholung', weg: 'abholung' } };
  for (const direkt of [null, false]) for (const plz of ['05555', '01234']) {
    const f = anschrift([plz], [position({ direkt, lieferPlz: '01234' })], abholung);
    assert.deepEqual([f.stand, f.verglichen.includes('Postleitzahl')], ['passt', false], `${direkt} ${plz}`);
  }
  const direkt = anschrift(['05555'], [position({ direkt: true, lieferPlz: '01234' })], abholung);
  assert.match(direkt.abweichungen[0].text, /AB sagt Abholung, die Ware soll direkt zum Kunden/);
  // "abholbereit" als Terminwort allein aendert an der Direktlieferung nichts; ein ausdruecklicher Versandweg geht vor
  assert.equal(anschrift(['01234'], [position({ direkt: true, lieferPlz: '01234' })], { art: 'abholung' }).stand, 'passt');
  assert.equal(anschrift(['01234'], [position({ direkt: false, lieferPlz: '01234' })], { art: 'abholung', versandart: { text: 'per Paket', weg: 'paket' } }).stand, 'abweichung');
});

test('Vier Postleitzahlen am Beleg sind vielleicht nicht alle: eine fehlende ist dann nicht pruefbar', () => {
  assert.equal(anschrift(['05551', '05552', '05553', '05554'], [position({ direkt: true, lieferPlz: '01234' })]).stand, 'offen');
});

test('Neue Fassung derselben AB nennt, was sich geaendert hat; unveraendert nachgeschickt bleibt still', () => {
  const alt = beleg([abPos({ menge: 12, masse: [{ laengeCm: 300, breiteCm: 400 }] })], { liefertermin: '2099-03-15' });
  const neu = beleg([abPos()], { id: 'm2', datum: '2099-03-12T08:00:00Z' });
  for (const belege of [[alt, neu], [neu, alt]]) {
    const [f] = lauf(belege, [position()]).befunde;
    assert.deepEqual([f.belegId, ...arten(f.hinweise)], ['m2', 'fassung']);
    assert.match(f.hinweise[0].text, /Menge 12 m2 → 13,4 m2; Position 00500 Maß 400 × 300 cm → 400 × 335 cm; Liefertermin 15\.03\.2099 → 17\.03\.2099/);
  }
  assert.equal(lauf([beleg([abPos()]), neu], [position()]).befunde[0].stand, 'passt');
});

test('passt nennt nur, was wirklich verglichen wurde', () => {
  assert.deepEqual(einer(beleg([abPos({ farbe: null })]), position()).verglichen, ['Artikel', 'Maß', 'Menge']);
  assert.deepEqual(einer(beleg([abPos()]), position({ termin: '2099-03-18' })).verglichen, ['Artikel', 'Farbe', 'Maß', 'Menge', 'Liefertermin']);
  // Mehrere Zeilen: genannt wird nur, was bei jeder verglichen wurde - egal, welche zuerst kommt.
  const zwei = [position(), position({ lineItemId: 'L2' })];
  for (const farben of [['082', null], [null, '082']]) {
    assert.deepEqual(einer(beleg(farben.map((farbe, i) => abPos({ pos: `0${i}`, farbe }))), zwei).verglichen, ['Artikel', 'Maß', 'Menge'], String(farben));
  }
});

test('Aeltere Abweichung: geklaert nur, wenn eine neuere AB dieselbe Position nennt, ganz pruefbar ist und genau diesen Punkt verglichen hat', () => {
  const alt = beleg([abPos({ farbe: '099' })], { id: 'alt', nummer: 'XX1', datum: '2099-03-10T08:00:00Z' });
  const neu = (teil, mehr = {}) => beleg([abPos(teil)], { id: 'neu', nummer: 'XX2', datum: '2099-03-14T08:00:00Z', ...mehr });
  const p2 = position({ lineItemId: 'L2', artikel: 'ANDERS9', titel: 'Zweites', produktname: 'Zweites', farbnummer: '11' });
  const offen = (belege, positionen = [position()], neueste = {}) => ungeklaerteAeltere(lauf(belege, positionen).befunde, { belegId: 'neu', datum: '2099-03-14T08:00:00Z', orderId: O1, lieferant: 'A', ...neueste })
    .map(f => [f.belegId, f.abweichungen.map(x => x.art).join()]);
  const bleibt = [['alt', 'farbe']];
  assert.deepEqual(offen([alt]), bleibt, 'neueste ungelesen: kein Befund');
  assert.deepEqual(offen([alt, neu({})]), [], 'gleiche Position, Farbe passt');
  assert.deepEqual(offen([alt, neu({ farbe: '098' })]), [], 'weicht selbst in der Farbe ab: ihr Punkt steht schon da');
  assert.deepEqual(offen([alt, neu({ farbe: null })]), bleibt, 'neuere nennt keine Farbe');
  const andereNummer = neu({ artikel: 'TESTB7' });
  assert.deepEqual([einer(andereNummer, position()).stand, einer(andereNummer, position()).verglichen.includes('Farbe')], ['offen', true]);
  assert.deepEqual(offen([alt, andereNummer]), bleibt, 'neuere nicht ganz pruefbar, auch wenn die Farbe passt');
  assert.deepEqual(offen([alt, neu({ artikel: 'ANDERS9', bezeichnung: 'Zweites', farbe: '11' })], [position(), p2]), bleibt, 'neuere nennt eine andere Position');
  assert.deepEqual(offen([alt], undefined, { orderId: 'gid://shopify/Order/9002' }), [], 'andere Bestellung');
  assert.deepEqual(offen([alt], undefined, { lieferant: 'B' }), [], 'anderer Lieferant');
  assert.deepEqual(offen([alt], undefined, { belegId: 'alt', datum: '2099-03-10T08:00:00Z' }), [], 'nie die neueste selbst');
  // Lieferanschrift gilt der ganzen AB: geklaert erst mit verglichener Postleitzahl
  const direkt = [position({ direkt: true, lieferPlz: '01234' })];
  const mitPlz = (b, plz) => ({ ...b, pdf: { ...b.pdf, lieferPlz: plz } });
  const falsch = mitPlz(beleg([abPos({})], { id: 'alt', nummer: 'XX1', datum: '2099-03-10T08:00:00Z' }), ['09999']);
  assert.deepEqual(offen([falsch, neu({})], direkt), [['alt', 'anschrift']], 'neuere ohne Postleitzahl');
  assert.deepEqual(offen([falsch, mitPlz(neu({}), ['01234'])], direkt), []);
});

test('Aeltere Abweichung: offene Punkte einer anderen Position halten sie nicht fest, die der eigenen schon', () => {
  const p2 = position({ lineItemId: 'L2', artikel: 'ANDERS9', titel: 'Zweites', produktname: 'Zweites', farbnummer: '11' });
  const zwei = [position(), p2];
  const z2 = teil => abPos({ pos: '02', artikel: 'ANDERS9', bezeichnung: 'Zweites', farbe: '11', ...teil });
  const ab = (id, tagImMaerz, pos) => beleg(pos, { id, nummer: id, datum: `2099-03-${tagImMaerz}T08:00:00Z` });
  const offen = (...belege) => ungeklaerteAeltere(lauf(belege, zwei).befunde, { belegId: 'neu', datum: '2099-03-14T08:00:00Z', orderId: O1, lieferant: 'A' })
    .map(f => [f.belegId, f.abweichungen.map(x => `${x.lineItemId}:${x.art}`).join()]);
  const alt = ab('alt', '10', [abPos({ farbe: '099' }), z2()]);
  const l1 = position().lineItemId;
  assert.equal(lauf([ab('neu', '14', [abPos(), z2({ artikel: 'FREMD1' })])], zwei).befunde[0].offen.length, 1, 'die zweite Position ist nicht ganz pruefbar');
  assert.deepEqual(offen(alt, ab('neu', '14', [abPos(), z2({ artikel: 'FREMD1' })])), [], 'Farbe der ersten passt jetzt - geklaert');
  assert.deepEqual(offen(alt, ab('neu', '14', [abPos({ artikel: 'TESTB7' }), z2()])), [['alt', `${l1}:farbe`]], 'offener Punkt an derselben Position: bleibt');
  // Verglichen zaehlt je Position: nennt die neue bei der ersten keine Farbe, hilft die Farbe der zweiten nicht.
  assert.deepEqual(offen(alt, ab('neu', '14', [abPos({ farbe: null }), z2()])), [['alt', `${l1}:farbe`]]);
  const altMenge = ab('alt', '10', [abPos({ menge: 20, masse: [] }), z2()]);
  assert.deepEqual(offen(altMenge, ab('neu', '14', [abPos({ farbe: '099', menge: 2, einheit: 'rolle', masse: [] }), z2()])), [['alt', `${l1}:menge`]], 'erste weicht in der Farbe ab, ihre Menge ist nicht vergleichbar');
});

test('Neue Fassung mit gleicher AB-Nummer: die Abweichung der alten bleibt, bis die neue genau diesen Punkt geprueft hat', () => {
  const alt = beleg([abPos({ menge: 20, masse: [] })], { id: 'v1', datum: '2099-03-10T08:00:00Z' });
  const neu = (pos, mehr = {}) => beleg(pos, { id: 'v2', datum: '2099-03-14T08:00:00Z', ...mehr });
  const kurz = r => r.befunde.map(f => [f.belegId, f.stand, f.neuereFassung ?? null]);
  const bleibt = ['v1', 'abweichung', '2099-03-14T08:00:00Z'];
  assert.deepEqual(kurz(lauf([alt], [position()])), [['v1', 'abweichung', null]], 'allein wie bisher');
  // ohne lesbare Positionen
  const ungelesen = lauf([alt, neu([])], [position()]);
  assert.deepEqual(kurz(ungelesen), [bleibt]);
  assert.match(ungelesen.befunde[0].abweichungen[0].text, /Menge weicht ab/);
  assert.deepEqual(ungelesen.befunde[0].hinweise.map(h => h.text), ['Neuere Fassung vom 14.03.2099 noch nicht prüfbar']);
  assert.deepEqual([ungelesen.zahlen.ab, ungelesen.zahlen.geprueft, ungelesen.zahlen.nichtGelesen, ungelesen.zahlen.abweichung], [2, 1, 1, 1]);
  assert.match(abAbgleichText(ungelesen), /ABWEICHUNG[^]*Neuere Fassung vom 14\.03\.2099 noch nicht prüfbar/);
  // lesbar, aber Menge nicht vergleichbar: beides steht da
  const rolle = lauf([alt, neu([abPos({ menge: 2, einheit: 'rolle', masse: [] })])], [position()]);
  assert.deepEqual(kurz(rolle).find(x => x[0] === 'v1'), bleibt);
  assert.ok(rolle.befunde.some(f => f.belegId === 'v2' && f.offen.length && f.stand !== 'passt'));
  assert.ok(!rolle.befunde.flatMap(f => f.hinweise).some(h => h.art === 'zweite_ab'), 'zwei Fassungen sind keine doppelte Bestellung');
  // geklaert: neue passt oder weicht selbst in der Menge ab
  assert.deepEqual(kurz(lauf([alt, neu([abPos()])], [position()])).map(x => x[0]), ['v2']);
  assert.deepEqual(kurz(lauf([alt, neu([abPos({ menge: 30, masse: [] })])], [position()])), [['v2', 'abweichung', null]]);
  // drei Fassungen: die mittlere hat den Punkt geklaert, die letzte ist unlesbar - auch dann keine alte Warnung
  const mitte = beleg([abPos()], { id: 'v1b', datum: '2099-03-12T08:00:00Z' });
  assert.deepEqual(kurz(lauf([alt, mitte, neu([])], [position()])), []);
  // gleiche Uhrzeit (dieselbe Mail in zwei Postfaechern), unlesbare dritte: genau eine Warnung
  assert.equal(lauf([alt, { ...alt, id: 'v1c' }, neu([])], [position()]).befunde.length, 1);
  // die Flaeche fuer die Verschnitt-Auswertung bleibt die der neuesten Fassung
  assert.deepEqual(ungelesen.befunde[0].flaechen, []);
  // an der Bestellung: steht als fruehere Fassung unter der neuesten AB
  assert.deepEqual(ungeklaerteAeltere(ungelesen.befunde, { belegId: 'v2', datum: '2099-03-14T08:00:00Z', orderId: O1, lieferant: 'A' }).map(f => [f.belegId, f.neuereFassung]), [['v1', '2099-03-14T08:00:00Z']]);
});

// Rohstueck-Regel (w-505): ein bestaetigtes Stueck, aus dem unser Kettler mehrere Teppiche schneidet.
const teppich = (id, w, l, teil = {}) => position({ lineItemId: id, titel: 'Testa Kettelteppich', gekettelt: true, masse: [{ laengeCm: w, breiteCm: l }], menge: { m2: Math.ceil(w * l / 100) / 100, lfm: null, stueck: null }, ...teil });

test('Rohstueck: alle Fertigmasse passen zusammen in das bestaetigte Stueck - passt, und jede Position gilt als bestaetigt', () => {
  const vier = [teppich('L1', 67, 310), teppich('L2', 67, 380), teppich('L3', 67, 190), teppich('L4', 67, 120, { menge: { m2: 0.94, lfm: null, stueck: null } })];
  const f = einer(beleg([stueck(400, 280)]), vier);
  assert.equal(f.stand, 'passt', JSON.stringify(f));
  assert.deepEqual(f.positionen, ['L1', 'L2', 'L3', 'L4']);
  assert.ok(f.verglichen.includes('Maß') && f.verglichen.includes('Farbe'));
  // Der groesste passt schon allein (Laenge + Zugabe), die kleinen liegen daneben: sie fehlen dann nicht "auf keiner AB".
  const daneben = einer(beleg([stueck(400, 323)]), [teppich('L1', 50, 80), teppich('L2', 80, 90), teppich('L3', 240, 320)]);
  assert.equal(daneben.stand, 'passt', JSON.stringify(daneben));
});

test('Rohstueck zu klein, ohne Zugabe, falsche Farbe oder nicht gekettelt: bleibt eine Abweichung', () => {
  const zwei = [teppich('L1', 140, 300), teppich('L2', 150, 300)];
  assert.equal(einer(beleg([stueck(400, 296)]), zwei).stand, 'passt');
  assert.deepEqual(arten(einer(beleg([stueck(400, 290)]), zwei).abweichungen), ['mass'], 'ohne die 3 cm Zugabe je Teppich reicht es nicht');
  assert.deepEqual(arten(einer(beleg([{ ...stueck(400, 296), farbe: '045' }]), zwei).abweichungen).sort(), ['farbe', 'mass']);
  assert.deepEqual(arten(einer(beleg([stueck(400, 296)]), zwei.map(p => ({ ...p, gekettelt: false }))).abweichungen), ['mass']);
  assert.equal(einer(beleg([stueck(400, 296, 2)]), zwei).stand, 'abweichung', 'zwei solche Stuecke sind doppelt so viel');
  const doppelt = [teppich('L1', 140, 300, { menge: { m2: 8.4, lfm: null, stueck: null } }), zwei[1]];
  assert.equal(einer(beleg([stueck(400, 296)]), doppelt).stand, 'abweichung', 'drei Teppiche passen nicht in das Stueck fuer zwei');
});

test('Rohstueck groesser als noetig: bis 50 cm ein Hinweis, darueber weiter eine Abweichung', () => {
  const einTeppich = teppich('L1', 50, 180);
  assert.equal(einer(beleg([stueck(400, 53)]), einTeppich).stand, 'passt');
  const f = einer(beleg([stueck(400, 75)]), einTeppich);
  assert.deepEqual([f.stand, ...arten(f.hinweise)], ['hinweis', 'rohstueck_gross']);
  assert.match(f.hinweise[0].text, /400 × 75 cm reicht, ist aber 22 cm länger als nötig/);
  assert.equal(einer(beleg([stueck(400, 153)]), einTeppich).stand, 'abweichung');
});

test('Rohstueck: Flor-Verlauf wird nicht stillschweigend gedreht', () => {
  const f = einer(beleg([stueck(400, 146)]), [teppich('L1', 70, 300, { florVerlauf: true }), teppich('L2', 70, 310, { florVerlauf: true })]);
  assert.equal(f.stand, 'offen');
  assert.match(f.offen[0].text, /gegen die Florrichtung/);
});

test('Rohstueck: eigene AB-Zeilen je Teppich und spaeter bestellte Teppiche bleiben getrennt', () => {
  const zwei = [teppich('L1', 140, 200), teppich('L2', 70, 190)];
  const je = einer(beleg([{ ...stueck(400, 143), pos: '1' }, { ...stueck(400, 73), pos: '2' }]), zwei);
  assert.equal(je.stand, 'passt', JSON.stringify(je));
  const spaeter = einer(beleg([stueck(400, 143)]), [zwei[0], { ...zwei[1], bestelltAm: '2099-03-15T09:00:00Z' }]);
  assert.deepEqual(spaeter.positionen, ['L1'], 'nach der AB bestellt: nicht aus diesem Stueck');
});

test('Rohstueck mit gespeichertem Bestellmass: mehrere Raummasse in einem Stueck passen, ein einzelnes bleibt streng', () => {
  const zwei = [mitBm({ bestellt: { b: 63, l: 250 }, kettel: { b: 60, l: 247 } }, { gekettelt: true, masse: [{ laengeCm: 60, breiteCm: 247 }], menge: { m2: 3, lfm: null, stueck: null } }),
    mitBm({ bestellt: { b: 63, l: 447 }, kettel: { b: 60, l: 444 } }, { lineItemId: 'L2', gekettelt: true, masse: [{ laengeCm: 60, breiteCm: 444 }], menge: { m2: 3, lfm: null, stueck: null } })];
  assert.equal(einer(beleg([stueck(500, 130)]), zwei).stand, 'passt');
  assert.equal(einer(beleg([stueck(400, 130)]), zwei).stand, 'abweichung', '447 cm passen nicht in die Rollenbreite 400');
  for (const [b, l] of [[230, 310], [243, 323]]) assert.equal(einer(beleg([stueck(b, l)]), mitBm({}, { gekettelt: true })).stand, 'abweichung', `${b} x ${l}`);
});

test('Ohne Mass auf der AB zaehlt die Flaeche des Bestellmasses, nicht die verkaufte Flaeche', () => {
  const p = mitBm({ bestellt: { b: 400, l: 253 }, kettel: { b: 250, l: 350 }, volleBreite: true }, { masse: [{ laengeCm: 250, breiteCm: 350 }], menge: { m2: 8.75, lfm: null, stueck: null } });
  assert.equal(einer(beleg([abPos({ menge: 10.12, masse: [] })]), p).stand, 'passt');
  const zuWenig = einer(beleg([abPos({ menge: 8.75, masse: [] })]), p);
  assert.deepEqual(arten(zuWenig.abweichungen), ['menge']);
  assert.match(zuWenig.abweichungen[0].text, /AB 8,75 m², bestellt 10,12/);
});
