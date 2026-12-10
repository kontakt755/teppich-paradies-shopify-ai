// Strenge Layout-Leser des Rechnungspruefers (w-414). Belege, Nummern, Namen und Preise sind erfunden und von
// Hand nachgerechnet; nur der Aufbau der Zeilen (auch verklebte Spalten im PDF-Text) folgt echten Mustern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { positionenAusText, pruefeRechnung, vergleichen } from '../lib/rechnungspruefung.mjs';

const ware = r => r.positionen.filter(p => !p.art).map(p => [p.menge, p.preis, p.betrag]);
const abs = text => [{ id: 'ab1', datum: '2026-11-01T08:00:00Z', nummern: ['77001234'], texte: [text] }];
const pruefe = (re, ab) => pruefeRechnung({ text: re }, abs(ab));

// ---------------------------------------------------------------- Layout 1: Preis je m2, Flaeche in eigener Zeile

const AB1 = `   Auftragsbestätigung                  Nummer 77001234
Pos.                                                              Positionsdetail
10       Material:        QTESTAA11122233X44                        MUSTERFLOR      ( SAND )
         Menge:           12   PAK
         Preis:                                        Betrag     pro                              Wert
                                                       12,00      EUR        per      1   M2      483,84
                                          Test-Zuschlag                      4,000    %             19,35
         Konfiguration:   Merkmal                      Wert
                          Material Std Breite          0,280 m
                          Oberfläche                   40,320 M2
         Liefertermin:    44.2026     Woche
20       Material:        FTESTBB55501                              TESTKUPFER      ( KOHLE )
         Menge:           1  ST
         Preis:                                        Betrag     pro                              Wert
                                                       5,00       EUR        per      1  M2       300,00
                                          Test-Zuschlag                      4,000    %             12,00
         Konfiguration:   Merkmal                      Wert
                          Material Std Länge           20,000 m
                          Oberfläche                   60,000 M2
                                                                              Total   EUR       815,19
Preistyp                                  Betrag        pro                                      Basis
MWST                                      0,000                                                  815,19   0,00
Endbetrag                                                                                        815,19`;

const AB1_RESTE = `Pos.                                      Positionsdetail
10       Material:        QRESTCC00NS                        TESTRESTE
         Menge:           20,50   M2
         Preis:                          Betrag     pro                    Wert
                                         4,00       EUR     per   1   M2    82,00
         Konfiguration:   Merkmal        Wert
                                                            Total   EUR     82,00
Endbetrag                                                                   82,00`;

// Zeile 2 ist etwas groesser geliefert (60,30 statt 60 m2), die Kundenreferenz klebt vor der Artikelnummer.
const re1 = ({ preis = '5,00', zeile = '313,56', zuschlag = '12,06', summe = '816,75' } = {}) => `Rechnung                      Nummer 900001
Auftrags -       Pos.     Kundenreferenz       Qualität                Farbe    Qualitätsbezeichnung      Menge      Preis        ME             Gesamtpreis
Nr.                                                                                                                                        (EUR)
        Batch                EAN-code            Ext. Lieferung    Charge        Breite       Länge       Oberfläc   VE           Herkunft
77001234        000010    Tel. Frau Muster 21QTESTAA11122233X               35    MUSTERFLOR       ( SAND )           12  PAK     12,00  / M2                503,19
                                               Test-Zuschlag                                                            4,00 %                        19,35
        100000001            4000000000017       00000001          100000011     0,000        0,000       40,32                   BE                N           5700000000
77001234        000020    Mail                 FTESTBB55501                  98    TESTKUPFER   ( KOHLE )               1    ${preis} 1M2                ${zeile}
                                               Test-Zuschlag                                                            4,00 %                        ${zuschlag}
        100000002            4000000000024       00000001          PR12345675,000      6,030       30,150                  BE                N           5700000000
        100000003            4000000000024       00000001          100000013     5,000       6,030       30,150                  BE                N           5700000000
Positionen gesamt:                                                                                                                                         ${summe}
Preistyp                                                Betrag                                                     Basis
MWST                                                      0,00                                                   ${summe}                          0,00
Gesamtbetrag:                                                                                                                                              ${summe}`;

test('Layout 1: Menge ist die Flaeche, der Zuschlag steckt im Preis; AB und Rechnung passen', () => {
  const ab = positionenAusText(AB1);
  assert.equal(ab.probe, true, ab.grund);
  assert.deepEqual(ware(ab), [[40.32, 12, 503.19], [60, 5, 312]]);
  const re = positionenAusText(re1());
  assert.equal(re.probe, true, re.grund);
  assert.deepEqual(ware(re), [[40.32, 12, 503.19], [60.3, 5, 313.56]], 'zwei Teilstuecke zusammen 60,30 m2');
  assert.deepEqual(re.positionen[0].kennungen.zeile, ab.positionen[0].kennungen.zeile, 'Artikelnummer ohne verklebte Referenz und ohne Anhang');
  assert.equal(pruefe(re1(), AB1).ergebnis, 'passt');
  const reste = positionenAusText(AB1_RESTE);
  assert.equal(reste.probe, true, reste.grund);
  assert.deepEqual(ware(reste), [[20.5, 4, 82]], 'ohne Zeile "Oberflaeche" zaehlt die Menge in m2');
});

test('Layout 1: hoeherer m2-Preis ist eine Abweichung', () => {
  // 60,30 x 5,50 = 331,65; Zuschlag 4 % = 13,27; zusammen 344,92.
  const e = pruefe(re1({ preis: '5,50', zeile: '344,92', zuschlag: '13,27', summe: '848,11' }), AB1);
  assert.equal(e.ergebnis, 'abweichung', e.grund);
  assert.deepEqual(e.abweichungen.map(a => [a.art, a.ab, a.rechnung]), [['preis', 5.2, 5.72]]);
});

test('Layout 1: geht eine Zahl nicht auf, ist der Beleg nicht lesbar', () => {
  const nicht = (t, was) => assert.equal(positionenAusText(t).probe, false, was);
  nicht(re1({ zeile: '314,56', summe: '817,75' }), 'Flaeche x Preis + Zuschlag passt nicht zur Zeile');
  nicht(re1({ summe: '840,75' }), 'Zeilen ergeben nicht die Positionssumme');
  nicht(re1().replace(/^\s+10000000[23].*$/gm, ''), 'ohne Teilstuecke keine Flaeche');
  nicht(re1().replace(/(Gesamtbetrag:\s+)816,75/, '$1846,75'), 'Gesamtbetrag mit unbekanntem Aufschlag');
  nicht(AB1.replace('483,84', '438,84'), 'AB: Flaeche x Preis passt nicht');
  nicht(AB1.replace('19,35', '23,35'), 'AB: Zuschlag passt nicht zum Prozentsatz');
  nicht(AB1.replace('815,19\nPreistyp', '915,19\nPreistyp'), 'AB: Total passt nicht');
});

// ---------------------------------------------------------------- Layout 2: verklebte Spalten, Preis je m2 ueber "Flaeche:"

const AB2 = `Auftragsbestätigung Nr.: 77001234 vom 01.11.2026
   Pos.   ArtikelMenge   Einzelpreis   Betrag
1   1 Stk   3000000222 / 11111
   Testrug 400cm Coupon
   Breite in cm: 400   Eingefasste Länge: 0
   Länge in cm: 250   Imprägnieren: Nein
   Einfassung Farbe: Ohne Einfassung   Fläche: 8
1-1   1 Stk   240,00Grundware / 1111130,00 EUREUR
   Positionsrabatt 1   10,00 %   -24,00   EUR
1-2   3,40 m   17,00ZUSATZ_9 / 000095,00 EUREUR
   Einfassen mit Testband
2   1 Stk   180,006800000000000023 / 2222260,00 EUREUR
   Testkreis Wunschmaß
   Einfassung Farbe: silber   Fläche: 3
   temporärer Preisaufschlag   5,00 %   9,00   EUR
   Positionsrabatt 1   10,00 %   -18,90   EUR
3   15,0008000000 / 33333EUR
   Kostenanteil Kleinsendungen
   Position ist nicht rabattfähig
   Gesamt   EUR418,10
   Umsatzsteuer 19%   79,44  EUR
   Endbetrag   497,54   EUR
 1   30000002220,0 Stk
   Irrtum Bestellung`;

const re2 = ({ flaeche = '8', grund = '240,00', rabatt = '-24,00', summe = '418,10', extra = '' } = {}) => `Rechnung Nr.: 900002 Datum: 10.11.2026
   Pos.   ArtikelMenge   Einzelpreis   Betrag
Vertriebsauftrag: 77001234 vom 01.11.2026
1   Stk1   3000000222 / 11111
   Testrug 400cm Coupon
   Breite in cm: 400   Eingefasste Länge: 0
   Einfassung Farbe: Ohne Einfassung   Fläche: ${flaeche}
1-1   ${grund}  EUR1   Grundware / 11111Stk30,00 EUR
${rabatt ? `   Positionsrabatt 1   10,00 %   ${rabatt}   EUR\n` : ''}1-2   17,00  EUR3,40   ZUSATZ_9 / 00009m5,00 EUR
   Einfassen mit Testband
   Übertrag   EUR233,00
Seite 2
   Übertrag   EUR233,00
2   180,00  EUR1   6800000000000023 / 22222Stk60,00 EUR
   Testkreis Wunschmaß
   Einfassung Farbe: silber   Fläche: 3
   Positionsrabatt 1   10,00 %   -18,90   EUR
   temporärer Preisaufschlag   5,00 %   9,00   EUR
3   15,00  EUR08000000 / 33333
   Kostenanteil Kleinsendungen
${extra}   Gesamt   ${summe}  EUR
   Umsatzsteuer 19%   79,44  EUR
Zahlungsbetrag: 482,61 EUR = 14,93 EUR`;

test('Layout 2: Preis je m2 ueber die gedruckte Flaeche, Zuschlag und Rabatt in beliebiger Reihenfolge', () => {
  const ab = positionenAusText(AB2);
  assert.equal(ab.probe, true, ab.grund);
  assert.deepEqual(ware(ab), [[8, 30, 216], [3.4, 5, 17], [3, 60, 170.1]]);
  assert.deepEqual(ab.positionen.filter(p => p.art).map(p => [p.art, p.betrag]), [['mindermenge', 15]]);
  const re = positionenAusText(re2());
  assert.equal(re.probe, true, re.grund);
  assert.deepEqual(ware(re), ware(ab));
  assert.match(re.positionen[0].text, /Testrug 400cm Coupon/, 'Grundware traegt den Namen der Position');
  assert.equal(pruefe(re2(), AB2).ergebnis, 'passt');
});

test('Layout 2: groessere Flaeche und fehlender Rabatt sind Abweichungen', () => {
  const groesser = pruefe(re2({ flaeche: '9', grund: '270,00', rabatt: '-27,00', summe: '445,10' }), AB2);
  assert.deepEqual(groesser.abweichungen.map(a => [a.art, a.ab, a.rechnung]), [['menge', 8, 9]], groesser.grund);
  const ohneRabatt = pruefe(re2({ rabatt: '', summe: '442,10' }), AB2);
  assert.deepEqual(ohneRabatt.abweichungen.map(a => [a.art, a.ab, a.rechnung]), [['preis', 27, 30]], ohneRabatt.grund);
});

test('Layout 2: fehlende Flaeche, unbekannte Betragszeile oder falsche Summe - nicht lesbar', () => {
  const nicht = (t, was) => assert.equal(positionenAusText(t).probe, false, was);
  nicht(re2().replace('Fläche: 8', ''), 'ohne Flaeche geht 1 x 30,00 nicht auf 240,00 auf');
  nicht(re2({ summe: '428,10' }), 'Summe passt nicht');
  nicht(re2({ extra: '   Sonderleistung ohne Nummer   12,00  EUR\n', summe: '430,10' }), 'unbekannte Betragszeile');
  nicht(re2({ rabatt: '-32,00', summe: '410,10' }), 'Rabatt passt zu keinem Prozentbetrag');
  nicht(re2().replace('Kostenanteil Kleinsendungen', 'Testkissen'), 'Betrag ohne Menge ist nur als Zuschlag erlaubt');
});

// ---------------------------------------------------------------- Layout 3: AB mit Stueckpreis je Massanfertigung

const ab3 = ({ preis = '300,00', summe = '332,00' } = {}) => `Auftragsbestätigung
Auftragsnr.:   77001234
Teppich (gekettelt)
Grundware                 Material-Nr.     Breite   x Länge
TESTFLOR                  1111/222         ca. 2,50 m   x 2,00 m                      ${preis}   EUR
                                           Logistikpauschale                            20,00     EUR
           4,00  %   temp. Preisaufschlag   _______________                            12,00 EUR
                                           Exklusive MwSt                              ${summe}   EUR
Liefertermin   ca. Ende KW 47.2026 abgehend`;

const re3 = ({ menge = '1,00St.', preis = '300,00', betrag = '300,00', zuschlag = '12,00', waren = '312,00', summe = '332,00' } = {}) => `Rechnung:   900003
   Auftrag: 77 001 234/10
   Teppich (gekettelt)   2,50   m   2,00   m   ${menge}   ${preis}   ${betrag}
   4% temp. Preisaufschlag   ${zuschlag}
   1111/222   TESTFLOR
   Warenwert:   ${waren}
   Logistikpauschale:   20,00
   Summe:   ${summe}
   19% MWSt.:   63,08`;

test('Layout 3: AB mit Stueckpreis, Fracht und Prozentaufschlag; passt zur Rechnung', () => {
  const ab = positionenAusText(ab3());
  assert.equal(ab.probe, true, ab.grund);
  assert.deepEqual(ware(ab), [[1, 300, 312]]);
  assert.deepEqual(ab.positionen.filter(p => p.art).map(p => [p.art, p.betrag]), [['fracht', 20]]);
  assert.equal(pruefe(re3(), ab3()).ergebnis, 'passt');
  const teurer = pruefe(re3({ preis: '320,00', betrag: '320,00', zuschlag: '12,80', waren: '332,80', summe: '352,80' }), ab3());
  assert.deepEqual(teurer.abweichungen.map(a => a.art), ['preis'], teurer.grund);
});

test('Layout 3: Rechnung in anderer Mengeneinheit wird nicht als Mehrmenge gemeldet', () => {
  const e = pruefe(re3({ menge: '5,000m²', preis: '60,00' }), ab3());
  assert.equal(e.ergebnis, 'nicht_pruefbar');
  assert.match(e.grund, /Mengenangabe/);
  assert.deepEqual(e.abweichungen, []);
});

test('Layout 3: Summe oder Aufschlag passen nicht - AB nicht lesbar', () => {
  assert.equal(positionenAusText(ab3({ summe: '342,00' })).probe, false);
  assert.equal(positionenAusText(ab3({ preis: '400,00', summe: '432,00' })).probe, false, '12,00 sind nicht 4 % von 400');
  assert.equal(positionenAusText(ab3().replace('Logistikpauschale ', 'Testzubehör ')).probe, false, 'Betrag, den der Leser nicht kennt');
});

test('Vergleich ohne Layout-Merkmal bleibt wie bisher: Mehrmenge wird gemeldet', () => {
  const p = (menge, betrag) => ({ menge, betrag, art: null, text: 'Testware', kennungen: { zeile: ['4711000'], danach: [], davor: [] } });
  assert.deepEqual(vergleichen([p(3, 30)], [p(2, 20)]).abweichungen.map(a => a.art), ['menge']);
});

// Allgemeine Leseweise: unter dem eingerechneten Zuschlag steht schon die naechste Position. Ihre Masse duerfen
// die Zuordnung nicht ueber Kreuz drehen (sonst eine erfundene Mehrmenge).
test('Zwei Positionen derselben Ware: Masse unter dem Zuschlag gehoeren nicht zur Ware darueber', () => {
  // Rechnung: Mass in eigener Zeile; AB: Mass in der Mengenzeile.
  const block = (trenner, nr, mass, menge, netto, zuschlag, wert) => `00${nr}   4000000000017   Testware   X100
   ${mass}${trenner}${menge} m²   20,00   ${netto}
   Rohstoffaufschlag   10,00%   ${netto}   ${zuschlag}
   Positionswert:   ${wert}`;
  const beleg = (kopf, trenner) => `${kopf}
${block(trenner, 1, '400x800', '32,00', '640,00', '64,00', '704,00')}
${block(trenner, 2, '400x400', '16,00', '320,00', '32,00', '352,00')}
Summe Positionen   1.056,00`;
  const e = pruefe(beleg('Rechnung\nAuftrag 77001234', '\n   '), beleg('Auftragsbestätigung 77001234', '   '));
  assert.equal(e.ergebnis, 'passt', e.grund || JSON.stringify(e.abweichungen));
});

// "Versandart: Spedition" und "Versandtermin" sind Angaben zur Lieferung, keine vereinbarte Fracht.
test('Fracht, die nur in Versandangaben der AB vorkommt, gilt nicht als vereinbart', () => {
  const ab = ab3({ summe: '312,00' }).replace(/^.*Logistikpauschale.*\n/m, '').replace('Teppich (gekettelt)', 'Versandart:   Spedition Testfracht\nVersandtermin   09.11.2026\nTeppich (gekettelt)');
  const e = pruefe(re3(), ab);
  assert.deepEqual(e.abweichungen.map(a => [a.art, a.differenz]), [['zuschlag', 20]], e.grund);
});

// Allgemein gelesene AB: "Versandart: Zufuhr" bleibt wie bisher der Hinweis auf die uebliche Lieferpauschale.
test('Allgemeine Leseweise: Zufuhr als Versandart deckt die Lieferpauschale weiter ab', () => {
  const zeile = '1   4000000000017   Testware   2 Stk   50,00   100,00';
  const re = `Rechnung\nAuftrag 77001234\n${zeile}\nLieferpauschale   12,90\nSumme Positionen   112,90`;
  const e = pruefe(re, `Auftragsbestätigung 77001234\nVersandart:   Zufuhr\n${zeile}\nSumme Positionen   100,00`);
  assert.equal(e.ergebnis, 'passt', e.grund || JSON.stringify(e.abweichungen));
});

test('Layout 1: Zuschlag steckt nur auf der Rechnung - als allgemeiner AB-Hinweis angekuendigt keine Preisabweichung (Probebetrieb 10.12.)', () => {
  // AB ohne Zuschlagszeile je Position (Preis 12,00 und 5,00 netto), dafuer der Hinweis auf einen befristeten Zuschlag.
  const abOhne = AB1.replace(/^\s+Test-Zuschlag.*\n/gm, '').replace('483,84', '483,84').replace(/815,19/g, '783,84')
    .replace(/(Endbetrag\s+)815,19/, '$1783,84') + '\nWichtiger Hinweis: ab 1. Mai gilt ein temporärer Zuschlag auf alle Rechnungen.';
  assert.equal(positionenAusText(abOhne).probe, true, positionenAusText(abOhne).grund);
  // Zeile 2 mit 60,30 m2 geliefert (Mehrmenge wird separat gemeldet), Preis netto 5,00 + 4 % Zuschlag.
  const e = pruefe(re1(), abOhne);
  assert.deepEqual(e.abweichungen.filter(a => a.art === 'preis'), [], 'Zuschlag ist angekuendigt');
  // Ohne den Hinweis bleibt es eine Abweichung.
  const o = pruefe(re1(), abOhne.replace(/\nWichtiger Hinweis.*$/, ''));
  assert.ok(o.abweichungen.some(a => a.art === 'preis'), 'ohne Hinweis weiter gemeldet');
});

test('Layout 1: Zuschlag auf beiden Seiten - hoeherer Basispreis bleibt eine Abweichung (Review P2)', () => {
  // AB 5,00 + 4 %, Rechnung 5,20 + 4 % (Betraege wie im Test "hoeherer m2-Preis"): AB-Zuschlag muss mitgelesen werden.
  const ab = positionenAusText(AB1);
  assert.ok(ab.positionen.filter(p => !p.art).every(p => p.eingerechnet?.length), 'AB-Zuschlag als eingerechnet gemerkt');
  const e = pruefe(re1({ preis: '5,20', zeile: '326,10', zuschlag: '12,54', summe: '829,29' }), AB1);
  assert.equal(e.ergebnis, 'abweichung', e.grund);
});

test('Layout 1: AB-Hinweis nennt 2 % - berechnete 4 % bleiben eine Abweichung (Review P2)', () => {
  const basis = AB1.replace(/^\s+Test-Zuschlag.*\n/gm, '').replace(/815,19/g, '783,84').replace(/(Endbetrag\s+)815,19/, '$1783,84');
  const mit = pct => `${basis}\nWichtiger Hinweis: ab 1. Mai gilt ein temporärer Zuschlag ${pct}auf alle Rechnungen.`;
  assert.deepEqual(pruefe(re1(), mit('von 4 % ')).abweichungen.filter(a => a.art === 'preis'), [], 'genannte 4 % passen');
  assert.ok(pruefe(re1(), mit('von 2 % ')).abweichungen.some(a => a.art === 'preis'), 'genannte 2 % decken 4 % nicht');
});

test('Layout 1: Zuschlag nur bei einer AB-Position deckt keine weitere ab; Hinweis ueber zwei Zeilen (Review Runde 2)', () => {
  // AB: Zuschlag nur bei Position 1, dazu ein allgemeiner Hinweis - Position 2 hat auf der Rechnung 4 % mehr.
  const nurEins = AB1.replace(/^\s+Test-Zuschlag.*4,000    %             12,00\n/m, '')
    .replace(/815,19/g, '803,19').replace(/(Endbetrag\s+)815,19/, '$1803,19') + '\nWichtiger Hinweis: temporärer Zuschlag auf alle Rechnungen.';
  assert.equal(positionenAusText(nurEins).probe, true, positionenAusText(nurEins).grund);
  assert.ok(pruefe(re1(), nurEins).abweichungen.some(a => a.art === 'preis'), 'Zuschlag bei Position 2 nicht abgedeckt');
  // Hinweis auf zwei Zeilen: "Zuschlag" in der einen, "von 2 %" in der naechsten.
  const basis = AB1.replace(/^\s+Test-Zuschlag.*\n/gm, '').replace(/815,19/g, '783,84').replace(/(Endbetrag\s+)815,19/, '$1783,84');
  const zwei = pct => `${basis}\nWichtiger Hinweis: befristeter Zuschlag\n${pct} auf alle Rechnungen.`;
  assert.ok(pruefe(re1(), zwei('von 2 %')).abweichungen.some(a => a.art === 'preis'), '2 % deckt 4 % nicht');
  assert.deepEqual(pruefe(re1(), zwei('von 4 %')).abweichungen.filter(a => a.art === 'preis'), [], '4 % passt');
});
