// AB-Leser (w-505). Fixtures sind anonymisiert und gekuerzt: Aufbau und Spaltenlage wie im echten Beleg,
// Artikel, Zahlen und Nummern erfunden, keine Namen oder Adressen; Absender nur als Layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leseAb, vergleicheBestellung, montagDerKw } from '../lib/ab-parser.mjs';

// ------------------------------------------------------------------ Fixtures

const VORGANG = `
            Testkunde GmbH                            ** AUFTRAGSBESTÄTIGUNG **
            Musterstr. 1                              VORGANG:  XX001/0001
            00000 Musterstadt                         DATUM  :    14.12.26
            Ihre Auftragsnummer: #9001 - Muster
            ------------------------------------------------------------------
            Bezeichnung             Einheit   Preis                 Betrag
            ------------------------------------------------------------------
            Liefertermin: ca. Mittwoch am: 9.12.26
            Pos. 00500

            Teppichboden TESTA 400cm
            Testlinie 27
            (Empf. VKPREIS inkl. MwST = 25,90 EUR)
            Farbe 082
               1       3,35 X 400,0
                                13,40  m2      10,00                134,00 EUR
            Gewicht kg:      21,708
            Pos. 01000
            Testkleber 500 ml             7000001
                                    3  St      40,00                120,00 EUR
            Pos. 92000*
            Logistikkostenbeitrag Boden
            Information zum Logistikkostenbeitrag:
            141226/1130 XXX                                          Seite  2
            Testkunde                 ** AUFTRAGSBESTÄTIGUNG **      Seite  2
            Musterstadt               Vorgang  : XX001/0001   DATUM: 14.12.26
            ------------------------------------------------------------------
            Bezeichnung             Einheit   Preis                 Betrag
            ------------------------------------------------------------------
            wird nur einmal pro Liefertag berechnet.
                                       St      19,90                 19,90 EUR
                                                                --------------
                                               Warenwert     :      273,90 EUR
            Lieferung   : per LKW
`;

const VORGANG_SONDER = `
            Testkunde GmbH                            ** AUFTRAGSBESTÄTIGUNG **
                                                      VORGANG:  XX001/0002
                                                      DATUM  :    28.12.26
            Ihre Auftragsnummer: Lager
            Liefertermin: ca. LT ca. KW02
            Pos. 00500
            Teppichboden Testfliese 50 x 50 cm
            Fb.072
               11    Paket a     5,00 m2
                                55,00  m2 V    10,00                550,00 EUR
            Pos. 01000
            Testunterlage 80 cm br.
               1      25,00
                                25,00  m        4,00
                              Dieselzuschlag           2,00 %       102,00 EUR
                                               Warenwert     :      652,00 EUR
`;

const SPALTENKOPF = `
                                                                                    Auftragsbestätigung                                                  Seite 1
       Testkunde GmbH                                                               Belegnummer:          AT0000001
       Musterstr. 1                                                                 Auftragsdatum:        21.09.2026
       00000 Musterstadt                                                            Voraussichtl.
                                                                                    Lieferdatum:          23.09.2026
Versandart:              Zufuhr
Ihre Referenz:           AG 999 - LT 23.09.26
                                                                                                                                         Gesamtpreis       Mw-
Pos        Artikelnr.    Beschreibung                                                            MengeME             Preis EUR     PE        Netto EUR     St%
1              100001    Testprofil flex 60                                                     100,000MTR                  2,00   EIN            200,00      19
                         1013 weiss                                                                   (40STK)
2              100002    Testa 2030 Fels 224 500cm                                               25,500M2                 10,00   EIN            255,00      19
                                                                                                    (5,10LFM)
                         Charge: 0000000A-A00001
                         1 STK 5,1m x 5,00 m; AG 999
Bestellartikel (BE) sind von einer Rücknahme ausgeschlossen.
- Lieferpauschale 15,90 €
Bei Bestellungen unter 250 € :                                                                                     Netto:          MwSt.:          Brutto:
- Mindermengenzuschlag 9,90 €                                                               19% MwSt.:            455,00            86,45          541,45
                                                                                                 Summe:           455,00            86,45          541,45
                                                                               Auftragssumme EUR:                                                 541,45
`;

const SPALTENKOPF_OHNE_PREIS = `
                                                                                    Auftragsbestätigung                                                  Seite 1
                                                                                    Belegnummer:          AT0000002
                                                                                    Auftragsdatum:        29.09.2026
                                                                                    Voraussichtl.
                                                                                    Lieferdatum:          (Auf Abruf)
Pos        Artikelnr.     Beschreibung                                                           MengeME
1              100003     Testa 2030 Fels 224 500cm                                               46,250M2
                                                                                                    (9,25LFM)
                          Charge: NACH WARENEINGANG
                          1 STK 6,65m x 5,00 m; AG999
                          1 STK 2,6m x 5,00 m; AG999
Bestellartikel (BE) sind von einer Rücknahme ausgeschlossen.
`;

const BXL = `
                                                                              Auftragsbestätigung
                                                                              Nummer / Datum
 Testwerk GmbH, Musterstr. 1, 00000 Musterstadt                               2400001 / 12.10.2026
                                                                              Referenznummer
Testkunde GmbH                                                                Muster (Auftrag #9002):
Musterstr. 1                                                                  Kundennummer
_______________________________________________________________________________________________
Pos.   Artikel                  Bezeichnung                      Farbe              Partie
_______________________________________________________________BxL (cm)                         Menge________________________________Einh.Basis/EURBetrag/EUR
_______________________________________________________________________________________________
001    4000000000011            Testa                            8L82               A0001
                                                                 400x500                          20,00    m²                  10,00                   200,00
                                Nettogewicht                                                        26,20  KG
                                Rohstoffaufschlag                                                   10,00  %                200,00                      20,00
                                                                                              Positionswert:            220,00
       vsl. Liefertermin : Anfang KW 43/2026
002    4000000000028            Testb 4m Farbe 5000                                 A0002
       RUGS inkl. Kettelung                                      200x300                           6,00    m²                  20,00                   120,00
                                Nettogewicht                                                         9,24  KG
                                Fracht -Gesamt                                                                                                          30,00
                                Rohstoffaufschlag                                                   10,00  %                150,00                      15,00
                                                                                              Positionswert:            165,00
_______________________________________________________________vsl. Liefertermin : Ende   KW 44/2026    ________________________________
Summe Positionen netto                                                                                                                                 385,00
zuzüglich der gesetzlichen Umsatzsteuer
`;

const KOPF_TERMIN = `
                                                                      Auftragsbestätigung                        2100000001
                                                                      Datum                                                 Seite
Testhandel GmbH · Postfach 1 · 00000 Musterstadt                      28.09.2026                                            1  /  1
Testkunde GmbH                                                        Kundennummer                      Telefon Kunde
                                                                      Ihre Referenz
                                                                      #9003
                                                                      Außendienst                       Innendienst
voraussichtlicher Liefertermin: 18.12.2026
__________________________________________________________________________Währung: EUR
Pos.     Material-Nr.                   Geb.fakt.            Menge in ME            Menge in VPME           E-Preis       Gesamtwert
__________________________________________________________________________
>10      1000-000001                           4,00            4,250  LMT   =          17,000     QMT         6,00            102,00
         Testware 400 cm
         Rohstoffzuschlag %                                                                                   10,00 %             10,20
20       1000-000002                           1,00                                    20,000     STK          4,00             80,00
         Testprofil 100 cm
__________________________________________________________________________
Summe Positionen                                                                                                                 192,20
Mehrwertsteuer            19,00 %                          aus      192,20                                           __________        36,52
`;

const KONFIGURATION = `
   TESTKUNDE GMBH                                                                          Auftragsbestätigung
   MUSTERSTRASSE 1                                                                         AW Nummer                               50000001
   00000 MUSTERSTADT                                                                       Datum                                   13.10.2026
   DEUTSCHLAND                                                                             Referenznummer                          TL 13.10.
Pos.                                                                                                             Positionsdetail
10       Material:                           TESTAGA29100                                          TESTA/100           ( LAGUNE )
         Menge:                               1  ST
         Preis:                                                                           Betrag             pro                                                        Wert
                                                                                            10,00   EUR         per         1  M2                                     240,00
                                              MEC-Zuschlag                                  5,000   %                                                                  12,00
         Konfiguration:                       Merkmal                                               Wert
                                              Breite                                                4,000 m
                                              Länge                                                 6,000 m
                                              Oberfläche                                            24,000 M2
                                              Material Farbe                                        29
         Liefertermin:                       43.2026    Woche
20       Material:                           TESTBVA30028075                                       TESTB               ( ALMOND )
         Menge:                               24   PAK
         Preis:                                                                           Betrag             pro                                                        Wert
                                                                                            10,00   EUR         per         1  M2                                     806,40
         Konfiguration:                       Merkmal                                               Wert
                                              Material Std Breite                                   0,280 m
                                              Material Std Länge                                    0,750 m
                                              Material Farbe                                        30
                                              Oberfläche                                            80,640 M2
         Liefertermin:                       44.2026    Woche
                                                                                                                    Total           EUR                                 1.058,40
`;

// Verklebter Text (anderer PDF-Leser), aus der Skizze.
const B_VERKLEBT = `Auftragsbestätigung
12345678AW Nummer
51.2026Liefertermin Woche
10 CSTEST40Material: TESTWARE ( GRAU )
Preis: Betrag pro Wert
20,00 EUR 1per M2 160,00
MEC-Zuschlag 5,000 % 8,00
Konfiguration: Merkmal Wert
Oberfläche 8,000 M2
Total EUR 168,00
`;
const C = `Auftragsbestätigung Nr.: 10000001 vom 14.12.2026
Vertriebsauftrag 50000001
EAN-Nummer: 4000000000011
Stück: 1,00
Versandtermin 22.12.2026
EAN-Nummer: 4000000000028
Stück: 2,00
Versandtermin 19.12.2026
Endbetrag 300,00
`;
const D = `Auftragsbestätigung
Auftrags-Nr. Testname
418000
Lagersituation Lieferung in Woche:
2 silber ca. KW 52
09.12.2026
`;
const E = `Auftragsbestätigung
Artikelnr.Beschreibung
AT0000001
Voraussichtl.
Lieferdatum: 16.12.2026
`;

const ware = r => r.positionen.filter(p => !p.nebenkosten);

// ------------------------------------------------------------------ vorgang

test('vorgang: Kopf, Zuschnitt, Farbe, Artikelnummer am Zeilenende, Nebenkosten ueber den Seitenwechsel', () => {
  const r = leseAb(VORGANG);
  assert.equal(r.layout, 'vorgang');
  assert.equal(r.belegnummer, 'XX001/0001');
  assert.equal(r.belegdatum, '2026-12-14');
  assert.equal(r.bestellreferenz, '#9001');
  assert.deepEqual(r.liefertermin, { art: 'datum', iso: '2026-12-09', bis: '2026-12-09', kw: null, ungefaehr: true });
  assert.equal(r.probe, true);
  assert.deepEqual(r.unklar, []);
  const [a, b, nk] = r.positionen;
  assert.deepEqual([a.bezeichnung, a.farbe, a.menge, a.einheit, a.artikel], ['Teppichboden TESTA 400cm', '082', 13.4, 'm2', null]);
  assert.deepEqual(a.mass, { stueck: 1, laengeCm: 335, breiteCm: 400 });
  assert.deepEqual(a.unklar, ['artikel']);
  assert.deepEqual([b.artikel, b.bezeichnung, b.menge, b.einheit, b.mass], ['7000001', 'Testkleber 500 ml', 3, 'stk', null]);
  assert.deepEqual([nk.nebenkosten, nk.menge, nk.betrag], [true, 1, 19.9]);
});

test('vorgang: Paketware, Kennbuchstabe hinter der Einheit, Zuschlag in eigener Zeile, Woche im Wortlaut (Jahreswechsel)', () => {
  const r = leseAb(VORGANG_SONDER);
  assert.equal(r.probe, true);
  assert.equal(r.bestellreferenz, null);
  assert.equal(r.referenzText, 'Lager');
  assert.deepEqual(r.liefertermin, { art: 'kw', iso: '2027-01-11', bis: '2027-01-15', kw: 2, ungefaehr: true });
  assert.deepEqual([r.positionen[0].farbe, r.positionen[0].stueck, r.positionen[0].menge, r.positionen[0].mass], ['072', 11, 55, null]);
  assert.deepEqual([r.positionen[1].menge, r.positionen[1].einheit, r.positionen[1].betrag, r.positionen[1].zuschlag], [25, 'm', 100, 2]);
});

test('vorgang: Termin ohne Datum bleibt unklar, der Wortlaut bleibt erhalten', () => {
  const r = leseAb(VORGANG.replace('ca. Mittwoch am: 9.12.26', 'ca. Abruf'));
  assert.equal(r.liefertermin, null);
  assert.equal(r.terminWortlaut, 'ca. Abruf');
  assert.deepEqual(r.unklar, ['liefertermin']);
  assert.equal(r.positionen.length, 3);
});

test('vorgang: falscher Warenwert, falscher Zuschnitt und Zeile ohne Betrag werden nie geraten', () => {
  const summe = leseAb(VORGANG.replace('273,90 EUR', '999,00 EUR'));
  assert.deepEqual([summe.positionen, summe.probe, summe.unklar], [[], false, ['positionen']]);
  assert.match(summe.grund, /Summe/);
  assert.equal(summe.belegnummer, 'XX001/0001');
  const schnitt = leseAb(VORGANG.replace('3,35 X 400,0', '3,35 X 500,0'));
  assert.deepEqual([schnitt.positionen[0].mass, schnitt.positionen[0].masse, schnitt.positionen[0].unklar], [null, [], ['artikel', 'mass']]);
  const kostenlos = leseAb(VORGANG.replace(/3  St      40,00 +120,00 EUR/, '3  St   kostenlos'));
  assert.deepEqual(kostenlos.positionen, []);
  assert.match(kostenlos.grund, /Menge nicht lesbar/);
});

// ------------------------------------------------------------------ spaltenkopf

test('spaltenkopf: Zeilen mit Preis, zweite Einheit in Klammern, Zuschnitt, Nettosumme', () => {
  const r = leseAb(SPALTENKOPF);
  assert.equal(r.layout, 'spaltenkopf');
  assert.deepEqual([r.belegnummer, r.belegdatum, r.liefertermin.iso, r.bestellreferenz, r.referenzText], ['AT0000001', '2026-09-21', '2026-09-23', null, 'AG 999 - LT 23.09.26']);
  assert.deepEqual([r.summe, r.probe], [455, true]);
  const [a, b] = r.positionen;
  assert.deepEqual([a.artikel, a.menge, a.einheit, a.stueck, a.zusatz, a.farbe], ['100001', 100, 'm', 40, '1013 weiss', null]);
  assert.deepEqual([b.menge, b.einheit, b.mass], [25.5, 'm2', { stueck: 1, laengeCm: 510, breiteCm: 500 }]);
});

test('spaltenkopf: Beleg ohne Preise - Mengen gelesen, zwei Zuschnitte, keine Rechenprobe, Termin "Auf Abruf" unklar', () => {
  const r = leseAb(SPALTENKOPF_OHNE_PREIS);
  assert.equal(r.probe, false);
  assert.match(r.grund, /ohne Preise/);
  assert.equal(r.liefertermin, null);
  assert.equal(r.terminWortlaut, '(Auf Abruf)');
  const p = r.positionen[0];
  assert.deepEqual([p.menge, p.mass, p.masse.length, p.preis], [46.25, null, 2, null]);
});

test('spaltenkopf: Rueckholbestaetigung ist keine AB', () => {
  assert.equal(leseAb(SPALTENKOPF.replace('Auftragsbestätigung', 'Rückholbestätigung').replace('AT0000001', 'RN0000001')).layout, null);
});

// ------------------------------------------------------------------ bxl

test('bxl: Farbe nur unter ihrer Spalte, Mass BxL, Fracht und Aufschlag, Termin je Position als Woche', () => {
  const r = leseAb(BXL);
  assert.equal(r.layout, 'bxl');
  assert.deepEqual([r.belegnummer, r.belegdatum, r.bestellreferenz, r.summe, r.probe], ['2400001', '2026-10-12', '#9002', 385, true]);
  const [a, b] = r.positionen;
  assert.deepEqual([a.artikel, a.bezeichnung, a.farbe, a.partie, a.menge, a.einheit, a.zuschlag], ['4000000000011', 'Testa', '8L82', 'A0001', 20, 'm2', 20]);
  assert.deepEqual(a.mass, { stueck: 1, laengeCm: 500, breiteCm: 400 });
  assert.deepEqual(a.termin, { art: 'kw', iso: '2026-10-19', bis: '2026-10-20', kw: 43, ungefaehr: true });
  // Die Farbe steht hier im Namen, die Spalte ist leer: nicht aus der Partie ableiten.
  assert.deepEqual([b.bezeichnung, b.farbe, b.partie, b.zusatz, b.zuschlag], ['Testb 4m Farbe 5000', null, 'A0002', 'RUGS inkl. Kettelung', 45]);
  assert.deepEqual(r.liefertermin, { art: 'kw', iso: '2026-10-29', bis: '2026-10-30', kw: 44, ungefaehr: true });
});

test('bxl: Mindestmenge in der Mengenspalte ("1,90 / 3 m²*") ist nicht lesbar', () => {
  const r = leseAb(BXL.replace('20,00    m²   ', '1,90 / 3 m²*'));
  assert.deepEqual(r.positionen, []);
  assert.match(r.grund, /Position 001: Menge nicht lesbar/);
});

// ------------------------------------------------------------------ kopf-termin

test('kopf-termin: Zeile mit und ohne Umrechnung, Zuschlag, Referenz aus der Spalte', () => {
  const r = leseAb(KOPF_TERMIN);
  assert.equal(r.layout, 'kopf-termin');
  assert.deepEqual([r.belegnummer, r.belegdatum, r.bestellreferenz, r.summe, r.probe], ['2100000001', '2026-09-28', '#9003', 192.2, true]);
  assert.deepEqual(r.liefertermin, { art: 'datum', iso: '2026-12-18', bis: '2026-12-18', kw: null, ungefaehr: true });
  const [a, b] = r.positionen;
  assert.deepEqual([a.artikel, a.bezeichnung, a.menge, a.einheit, a.stueck, a.zuschlag], ['1000-000001', 'Testware 400 cm', 17, 'm2', 4.25, 10.2]);
  assert.deepEqual([b.artikel, b.menge, b.einheit, b.stueck], ['1000-000002', 20, 'stk', null]);
  assert.deepEqual(a.unklar, ['farbe', 'mass']);
});

test('kopf-termin: falsche Summe macht den Beleg unlesbar; ein Angebot ist keine AB', () => {
  const r = leseAb(KOPF_TERMIN.replace('192,20\n', '999,00\n'));
  assert.equal(r.probe, false);
  assert.deepEqual(r.positionen, []);
  assert.match(r.grund, /Summe/);
  assert.equal(leseAb(KOPF_TERMIN.replace('Auftragsbestätigung ', 'Angebot             ')).layout, null);
});

// ------------------------------------------------------------------ konfiguration

test('konfiguration: Zuschnitt nur bei Rollenware, Farbnummer und Farbname, spaetester Wochentermin', () => {
  const r = leseAb(KONFIGURATION);
  assert.equal(r.layout, 'konfiguration');
  assert.deepEqual([r.belegnummer, r.belegdatum, r.referenzText, r.bestellreferenz, r.summe, r.probe], ['50000001', '2026-10-13', 'TL 13.10.', null, 1058.4, true]);
  const [a, b] = r.positionen;
  assert.deepEqual([a.artikel, a.bezeichnung, a.farbe, a.farbname, a.menge, a.einheit, a.zuschlag], ['TESTAGA29100', 'TESTA/100', '29', 'LAGUNE', 24, 'm2', 12]);
  assert.deepEqual(a.mass, { stueck: 1, laengeCm: 600, breiteCm: 400 });
  assert.deepEqual([b.stueck, b.menge, b.mass, b.farbe], [24, 80.64, null, '30']);
  assert.deepEqual(r.liefertermin, { art: 'kw', iso: '2026-10-26', bis: '2026-10-30', kw: 44, ungefaehr: true });
});

test('konfiguration: unbestaetigter Termin einer Position macht den Liefertermin unklar', () => {
  const r = leseAb(KONFIGURATION.replace('44.2026    Woche', 'Datum muss noch bestätigt werden'));
  assert.equal(r.liefertermin, null);
  assert.ok(r.unklar.includes('liefertermin'));
  assert.equal(r.positionen[0].termin.kw, 43);
  assert.equal(r.positionen[1].termin, null);
});

// ------------------------------------------------------------------ verklebter Text und Grundsaetzliches

test('verklebter Text: Woche wird zum Montag, Flaeche mal Preis stimmt', () => {
  const r = leseAb(B_VERKLEBT);
  assert.equal(r.layout, 'konfiguration');
  assert.equal(r.belegnummer, '12345678');
  assert.deepEqual([r.liefertermin.iso, r.liefertermin.kw], ['2026-12-14', 51]);
  assert.equal(r.positionen[0].menge, 8);
  assert.equal(r.probe, true);
});

test('verklebter Text: Menge und Termin je Position, spaetester Termin zaehlt, Betraege ungelesen', () => {
  const r = leseAb(C);
  assert.equal(r.layout, 'vertriebsauftrag');
  assert.equal(r.positionen.length, 2);
  assert.equal(r.liefertermin.iso, '2026-12-22');
  assert.equal(r.probe, false);
  assert.equal(r.positionen[0].betrag, null);
});

test('verklebter Text: nur Nummer und Termin, Positionen ausdruecklich unklar', () => {
  const d = leseAb(D);
  assert.deepEqual([d.layout, d.belegnummer, d.liefertermin.iso], ['lagersituation', '418000', '2026-12-21']);
  const e = leseAb(E);
  assert.deepEqual([e.layout, e.belegnummer, e.liefertermin.iso], ['spaltenkopf-rev', 'AT0000001', '2026-12-16']);
  for (const x of [d, e]) { assert.equal(x.probe, false); assert.deepEqual(x.positionen, []); assert.ok(x.unklar.includes('positionen')); }
});

test('unbekannter Text und Muell werfen nie, alles bleibt unklar', () => {
  const r = leseAb('irgendein Text');
  assert.equal(r.layout, null);
  assert.deepEqual(r.unklar, ['belegnummer', 'bestellreferenz', 'liefertermin', 'positionen']);
  assert.equal(leseAb(null).grund, 'Layout nicht bekannt');
  assert.equal(leseAb(undefined).layout, null);
});

test('unmoegliches Datum und mehrere Bestellnummern werden nicht gedeutet', () => {
  assert.equal(leseAb(KOPF_TERMIN.replace('Liefertermin: 18.12.2026', 'Liefertermin: 31.02.2026')).liefertermin, null);
  const zwei = leseAb(VORGANG.replace('#9001 - Muster', '#9001 und #9004'));
  assert.equal(zwei.bestellreferenz, null);
  assert.equal(zwei.referenzText, '#9001 und #9004');
});

test('montagDerKw: ISO-Wochen, Jahreswechsel', () => {
  assert.equal(montagDerKw(1, 2027), '2027-01-04');
  assert.equal(montagDerKw(52, 2026), '2026-12-21');
  assert.equal(montagDerKw(0, 2026), null);
});

// ------------------------------------------------------------------ Vergleich Bestellung <-> AB

test('Vergleich: alles passt - Farbe mit fuehrender Null, Mass gedreht, Nebenkosten zaehlen nicht als unbestellt', () => {
  const v = vergleicheBestellung({ referenz: '#9001', termin: '2026-12-10', positionen: [
    { suchwort: 'Testa', farbe: '82', menge: 13.4, einheit: 'm2', laengeCm: 400, breiteCm: 335 },
    { artikel: '7000001', menge: 3, einheit: 'St' },
  ] }, leseAb(VORGANG));
  assert.deepEqual(v, { status: 'passt', probe: true, abweichungen: [], unklar: [], zuordnung: [{ position: 1, abPos: '01000', ueber: 'artikel' }, { position: 0, abPos: '00500', ueber: 'suchwort' }] });
});

test('Vergleich: Menge, Mass, Farbe, Termin und Referenz weichen ab - als Liste', () => {
  const v = vergleicheBestellung({ referenz: '#9009', termin: '2026-12-08', positionen: [
    { suchwort: 'Testa', farbe: '83', menge: 12, einheit: 'm2', laengeCm: 300, breiteCm: 400 },
    { artikel: '7000001', menge: 3 },
  ] }, leseAb(VORGANG));
  assert.equal(v.status, 'abweichung');
  assert.deepEqual(v.abweichungen.map(a => a.art), ['referenz', 'termin', 'menge', 'mass', 'farbe']);
  assert.deepEqual(v.abweichungen[2], { art: 'menge', position: 0, abPos: '00500', bestellt: { menge: 12, einheit: 'm2' }, ab: { menge: 13.4, einheit: 'm2' } });
  assert.deepEqual(v.abweichungen[3].ab, [{ stueck: 1, laengeCm: 335, breiteCm: 400 }]);
  assert.deepEqual([v.abweichungen[4].bestellt, v.abweichungen[4].ab], ['83', '082']);
  assert.deepEqual(v.unklar, []);
});

test('Vergleich: fehlt in der AB, nicht bestellt', () => {
  const v = vergleicheBestellung({ positionen: [{ artikel: '1000-000001', menge: 17, einheit: 'm2' }, { artikel: 'X-1', menge: 3 }] }, leseAb(KOPF_TERMIN));
  assert.deepEqual(v.abweichungen.map(a => [a.art, a.position, a.abPos]), [['fehlt_in_ab', 1, null], ['nicht_bestellt', null, '20']]);
});

test('Vergleich: Bestellung in laufenden Metern gegen AB in m2 rechnet ueber die Breite um', () => {
  const ab = leseAb(BXL);
  const passt = vergleicheBestellung({ positionen: [{ artikel: '4000000000011', farbe: '8L82', menge: 5, einheit: 'lfm' }, { artikel: '4000000000028', menge: 6, einheit: 'm2' }] }, ab);
  assert.equal(passt.status, 'passt');
  const weicht = vergleicheBestellung({ positionen: [{ artikel: '4000000000011', menge: 4.5, einheit: 'lfm' }, { artikel: '4000000000028', menge: 6, einheit: 'm2' }] }, ab);
  assert.deepEqual(weicht.abweichungen, [{ art: 'menge', position: 0, abPos: '001', bestellt: { menge: 4.5, einheit: 'm' }, ab: { menge: 5, einheit: 'm' } }]);
});

test('Vergleich: was die AB nicht sicher traegt, ist unklar und keine Abweichung', () => {
  // Farbe ohne Farbfeld: als eigenes Wort im Text belegt sie die Uebereinstimmung, sonst bleibt sie unklar.
  const ab = leseAb(SPALTENKOPF);
  const b = farbe => ({ positionen: [{ artikel: '100001', menge: 100, einheit: 'm' }, { artikel: '100002', farbe, menge: 5.1, einheit: 'kg', laengeCm: 510, breiteCm: 500 }] });
  assert.deepEqual(vergleicheBestellung(b('224'), ab).unklar.map(u => u.art), ['menge']);
  assert.deepEqual(vergleicheBestellung(b('225'), ab).unklar.map(u => u.art), ['menge', 'farbe']);
  assert.equal(vergleicheBestellung(b('225'), ab).status, 'unklar');
  // Kein Mass, kein Termin, keine Bestellnummer auf der AB.
  const v = vergleicheBestellung({ referenz: '#9003', termin: '2026-12-31', positionen: [{ artikel: '100003', laengeCm: 665, breiteCm: 500 }] }, leseAb(SPALTENKOPF_OHNE_PREIS));
  assert.deepEqual([v.status, v.probe, v.abweichungen], ['unklar', false, []]);
  assert.deepEqual(v.unklar.map(u => u.art), ['referenz', 'termin']);
  assert.match(v.unklar[1].grund, /Auf Abruf/);
});

test('Vergleich: Woche, die ueber den Wunschtag hinausreicht, ist unklar; spaetere Woche weicht ab', () => {
  const ab = leseAb(KONFIGURATION);
  const b = termin => ({ termin, positionen: [{ artikel: 'TESTAGA29100', farbe: 'Lagune' }, { artikel: 'TESTBVA30028075', farbe: '30', menge: 24, einheit: 'Paket' }] });
  assert.equal(vergleicheBestellung(b('2026-10-30'), ab).status, 'passt');
  assert.deepEqual(vergleicheBestellung(b('2026-10-28'), ab).unklar.map(u => u.art), ['termin']);
  assert.deepEqual(vergleicheBestellung(b('2026-10-23'), ab).abweichungen.map(a => a.art), ['termin']);
});

test('Vergleich: unlesbare AB liefert nie Abweichungen; einzige Position wird kenntlich zugeordnet; mehrdeutiges Suchwort bleibt offen', () => {
  const kaputt = vergleicheBestellung({ positionen: [{ artikel: 'A', menge: 1 }] }, leseAb(VORGANG.replace('273,90 EUR', '999,00 EUR')));
  assert.deepEqual([kaputt.status, kaputt.abweichungen, kaputt.unklar[0].art], ['unklar', [], 'positionen']);
  assert.equal(vergleicheBestellung({ positionen: [] }, leseAb('Muell')).status, 'unklar');
  const eine = vergleicheBestellung({ positionen: [{ menge: 46.25, einheit: 'm2' }] }, leseAb(SPALTENKOPF_OHNE_PREIS));
  assert.deepEqual([eine.status, eine.zuordnung], ['passt', [{ position: 0, abPos: '1', ueber: 'einzige_position' }]]);
  const doppelt = vergleicheBestellung({ positionen: [{ suchwort: 'Rustico', menge: 1 }] }, { positionen: [1, 2].map(n => ({ pos: String(n), artikel: null, bezeichnung: 'Rustico', farbe: null, menge: 1, einheit: 'm2', masse: [], stueck: null, nebenkosten: false })), probe: true });
  assert.deepEqual(doppelt.unklar.map(u => u.art), ['zuordnung']);
  assert.deepEqual([doppelt.status, doppelt.abweichungen], ['unklar', []]);
});

test('abAusPdfs (Belegdienst): die eine AB unter den PDFs einer Mail, sonst nichts', async () => {
  const { abAusPdfs } = await import('../scripts/lieferbelege.mjs');
  assert.equal(abAusPdfs([VORGANG, 'Allgemeine Geschaeftsbedingungen', '', null]).layout, 'vorgang');
  assert.equal(abAusPdfs([VORGANG, KOPF_TERMIN]), null, 'zwei AB in einer Mail: keine wird geraten');
  assert.equal(abAusPdfs(['irgendein Text']), null);
  assert.equal(abAusPdfs([]), null);
});
