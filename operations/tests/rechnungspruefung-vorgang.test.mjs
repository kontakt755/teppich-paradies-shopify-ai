// Rechnungspruefer: Zuordnung ueber Vorgangsnummern (Sammelrechnung von Lieferant A), Gutschriften an der Rechnung
// und Satzpruefung beim Kettler. Alle Belege, Nummern, Namen, Preise und Saetze sind frei erfunden (kein echter Einkaufspreis).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  vorgangHinweis, positionenAusText, pruefeRechnung, vorgaengeIn, warenlieferant, abNachVorgang, rechnungenZurGutschrift, schonBerechnet,
  pruefeSatz, kettlerEinstellung, kettlerHinweis, leseErgebnisse, ergebnissePfad, einstellungenPfad,
} from '../lib/rechnungspruefung.mjs';
import { rechnungenPruefen } from '../scripts/rechnungen-pruefen.mjs';
import { rechnungsStand, rechnungTodos, rechnungLadenZeilen, wochenZeile, abweichungText, lieferantEntwurf, ohneBetraege } from '../../docs/ai-dashboard/lib/rechnungspruefung.mjs';

const VORGANG = { rechnung: 'VORGANG:\\s*(\\d{3,})', ab: 'KD777/(\\d{3,})' };
const EINST = { warenlieferanten: { 'rechnung-a.example': { ab: 'lieferant-a.example', vorgang: VORGANG } } };
const vorgang = warenlieferant(EINST, 'rechnung-a.example').vorgang;

// Sammelrechnung ueber zwei Vorgaenge; jede Position steht mit Betrag im Kopf und wird am Ende wiederholt.
const sammelrechnung = ({ preis = '12,00', betrag = '96,00', warenwert = '113,00' } = {}) => `  Musterhandel Boden GmbH - Teststrasse 1 - 00000 Teststadt
  Testkunde GmbH                               R E C H N U N G
                                               Nr: 900111 KD777 2026
  Ihre Auftragsnummer: #9001 - TESTKUNDE
  Bezeichnung        Einheit         Preis               Betrag
  Geliefert am: 02.11.26 Liefersch.: 555001 per LKW
  Tour: XX01 täglich                VORGANG:  0101
  Pos. 00500             8,00  m2      ${preis}                 ${betrag} EUR
  Testvelours Sand 400 cm
  Testvelours Sand 400 cm
  Rolle               Charge    Menge   lang breit
  111111 000001    222222222     8,00   2,00 400,0
                         8,00  m2      ${preis}                 ${betrag} EUR
  Pos. 91000*                  St      11,00                 11,00 EUR
  Mindermengenzuschlag Test
  Mindermengenzuschlag Test
                               St      11,00                 11,00 EUR
  -----------------------------------------------------------------
  Ihre Auftragsnummer: MUSTERBESTELLUNG TEST
  Tour: GLS                         VORGANG:  0102
  Pos. 00500*               2  St       3,00                  6,00 EUR
  Handmuster Testfarbe
  Handmuster Testfarbe
                            2  St       3,00                  6,00 EUR
                                       Warenwert     :      ${warenwert} EUR
                                       19,00 % MwSt. :       21,47 EUR`;

const AB_101 = `  Testkunde GmbH                        ** AUFTRAGSBESTÄTIGUNG **
                                        VORGANG:  KD777/0101
  Ihre Auftragsnummer: #9001
  Bezeichnung             Einheit   Preis                 Betrag
  Pos. 00500
  Testvelours Sand 400 cm
                          8,00  m2      12,00                 96,00 EUR
  Pos. 91000*
  Mindermengenzuschlag Test
                               St      11,00                 11,00 EUR
  Pos. 95000
  Lademittelrückgabe:
                                         Warenwert     :      107,00 EUR`;

const AB_102 = `  ** AUFTRAGSBESTÄTIGUNG **
  VORGANG:  KD777/0102
  Pos. 00500*
  Handmuster Testfarbe
                            2  St       3,00                  6,00 EUR
                                         Warenwert     :        6,00 EUR`;

// Lieferschein "auch AB" ohne Preise: spaeter gekommen, aber nicht lesbar.
const LIEFERSCHEIN_101 = `  *L I E F E R S C H E I N*   AUCH AUFTRAGSBESTÄTIGUNG
  NR:555001 KD777/0101
  Pos. 00500
  Testvelours Sand 400 cm
                                   8,00 m2             BA`;

const ab = (id, texte, datum = '2026-11-01T08:00:00Z', nummern = []) => ({ id, datum, texte, nummern });

test('Layout Vorgangsbloecke: Position je Vorgang, wiederholte Betragszeile zaehlt nicht, Summe gegen Warenwert', () => {
  const r = positionenAusText(sammelrechnung());
  assert.equal(r.probe, true, r.grund);
  assert.deepEqual(r.positionen.map(p => [p.vorgang, p.kennungen.zeile[0], p.art, p.menge ?? null, p.betrag]),
    [['101', '101/500', null, 8, 96], ['101', '101/91000', 'mindermenge', null, 11], ['102', '102/500', null, 2, 6]]);
  // AB: Betrag unter dem Positionskopf, Position ohne Betrag (Lademittel) faellt weg.
  const a = positionenAusText(AB_101);
  assert.equal(a.probe, true, a.grund);
  assert.deepEqual(a.positionen.map(p => p.kennungen.zeile[0]), ['101/500', '101/91000']);
  assert.equal(positionenAusText(LIEFERSCHEIN_101).probe, false, 'ohne Preise nicht lesbar');
  // Fehlt eine Position in der Summe, ist der Beleg nicht lesbar.
  assert.equal(positionenAusText(sammelrechnung({ warenwert: '130,00' })).probe, false);
});

test('Layout Vorgangsbloecke: Seitenumbruch zwischen Positionskopf und Bezeichnung macht aus einem Zuschlag keine Ware', () => {
  const umbruch = AB_101.replace('  Mindermengenzuschlag Test\n', `  011126/0900 XYZ                          Seite  2
  Testkunde GmbH          ** AUFTRAGSBESTÄTIGUNG **     Seite  2
  Teststadt               Vorgang  : KD777/0101   DATUM: 01.11.26
  ------------------------------------------------------------------
  Bezeichnung             Einheit   Preis                 Betrag
  ------------------------------------------------------------------
  Mindermengenzuschlag Test\n`);
  assert.notEqual(umbruch, AB_101);
  const a = positionenAusText(umbruch);
  assert.equal(a.probe, true, a.grund);
  assert.deepEqual(a.positionen.map(p => [p.art, p.text]), [[null, 'Testvelours Sand 400 cm'], ['mindermenge', 'Mindermengenzuschlag Test']]);
  const abs = [ab('a1', [umbruch], undefined, ['KD777/0101']), ab('a2', [AB_102], undefined, ['KD777/0102'])];
  assert.equal(pruefeRechnung({ text: sammelrechnung() }, abs, { vorgang }).ergebnis, 'passt');
});

test('warenlieferant: null und fehlend wie bisher, Domain als Text, Objekt mit Vorgangsmustern, kaputtes Muster schaltet nur die Vorgaenge ab', () => {
  assert.deepEqual(warenlieferant({ warenlieferanten: { 'rechnung-a.example': null } }, 'rechnung-a.example'), { abDomain: 'rechnung-a.example', vorgang: null });
  assert.deepEqual(warenlieferant({}, 'x.example'), { abDomain: 'x.example', vorgang: null });
  assert.deepEqual(warenlieferant({ warenlieferanten: { 'r.example': 'ab.example' } }, 'r.example'), { abDomain: 'ab.example', vorgang: null });
  assert.equal(warenlieferant(EINST, 'rechnung-a.example').abDomain, 'lieferant-a.example');
  assert.ok(vorgang.rechnung instanceof RegExp);
  const kaputt = warenlieferant({ warenlieferanten: { 'r.example': { ab: 'ab.example', vorgang: { rechnung: 'VORGANG:(', ab: 'KD777/(\\d+)' } } } }, 'r.example');
  assert.deepEqual(kaputt, { abDomain: 'ab.example', vorgang: null });
  const ohneGruppe = warenlieferant({ warenlieferanten: { 'r.example': { ab: 'ab.example', vorgang: { rechnung: 'VORGANG:\\s*\\d+', ab: 'KD777/(\\d+)' } } } }, 'r.example');
  assert.equal(ohneGruppe.vorgang, null, 'ohne Klammergruppe keine Vorgangsnummer');
  assert.deepEqual(vorgaengeIn(sammelrechnung(), vorgang.rechnung), ['101', '102']);
  assert.deepEqual(vorgaengeIn('KD777/0101 und KD777/101', vorgang.ab), ['101']);
});

test('pruefeRechnung: ohne Vorgangsmuster bleibt die Sammelrechnung ohne AB (heutiges Verhalten)', () => {
  const e = pruefeRechnung({ text: sammelrechnung() }, [ab('a1', [AB_101], undefined, ['KD777/0101']), ab('a2', [AB_102], undefined, ['KD777/0102'])]);
  assert.equal(e.ergebnis, 'nicht_pruefbar');
  assert.equal(e.grund, 'keine AB gefunden');
});

test('pruefeRechnung mit Vorgaengen: passt, Abweichung je Vorgang, fehlende AB', () => {
  const abs = [ab('a1', [AB_101], undefined, ['KD777/0101']), ab('a2', [AB_102], undefined, ['KD777/0102'])];
  const gut = pruefeRechnung({ text: sammelrechnung() }, abs, { vorgang });
  assert.equal(gut.ergebnis, 'passt', gut.grund);
  assert.deepEqual(gut.berechnet, [{ kennung: '101/500', menge: 8, betrag: 96 }, { kennung: '101/91000', betrag: 11 }, { kennung: '102/500', menge: 2, betrag: 6 }]);
  assert.deepEqual(gut.vorgaenge, ['101', '102']);
  assert.deepEqual(gut.abIds, ['a1', 'a2']);

  const teuer = pruefeRechnung({ text: sammelrechnung({ preis: '12,50', betrag: '100,00', warenwert: '117,00' }) }, abs, { vorgang });
  assert.equal(teuer.ergebnis, 'abweichung');
  assert.deepEqual(teuer.abweichungen.map(a => [a.vorgang, a.art, a.ab, a.rechnung, a.differenz]), [['101', 'preis', 12, 12.5, 4]]);

  const ohne102 = pruefeRechnung({ text: sammelrechnung() }, [abs[0]], { vorgang });
  assert.equal(ohne102.ergebnis, 'nicht_pruefbar');
  assert.match(ohne102.grund, /1 von 2 Vorgängen ohne AB \(z\. B\. 102\)/);
  assert.deepEqual(ohne102.vorgaengePasst, ['101'], 'der Vorgang mit AB ist geprueft');
  // Eine belegte Abweichung bleibt sichtbar, auch wenn ein anderer Vorgang keine AB hat.
  const teilweise = pruefeRechnung({ text: sammelrechnung({ preis: '12,50', betrag: '100,00', warenwert: '117,00' }) }, [abs[0]], { vorgang });
  assert.deepEqual([teilweise.ergebnis, teilweise.teilweise, teilweise.ohneAb], ['abweichung', true, ['102']]);

  assert.equal(pruefeRechnung({ text: sammelrechnung() }, [], { vorgang }).grund, 'keine AB gefunden');

  // ohneAbBis: kleine Vorgaenge (Muster, 6 EUR) duerfen ohne AB bleiben und stehen als ungeprueft da; groessere nicht.
  const mitGrenze = { ...vorgang, ohneAbBis: 10 };
  const klein = pruefeRechnung({ text: sammelrechnung() }, [abs[0]], { vorgang: mitGrenze });
  assert.deepEqual([klein.ergebnis, klein.ungeprueft], ['passt', [{ vorgang: '102', netto: 6 }]]);
  assert.equal(pruefeRechnung({ text: sammelrechnung() }, [abs[1]], { vorgang: mitGrenze }).grund, '1 von 2 Vorgängen ohne AB (z. B. 101)');
  assert.equal(pruefeRechnung({ text: sammelrechnung() }, [], { vorgang: mitGrenze }).grund, 'keine AB gefunden');
  assert.equal(warenlieferant({ warenlieferanten: { r: { ab: 'a', vorgang: { ...VORGANG, ohneAbBis: 25 } } } }, 'r').vorgang.ohneAbBis, 25);
});

test('abNachVorgang: ein spaeterer Lieferschein ohne Preise verdraengt die lesbare AB nicht; neuere lesbare AB gilt', () => {
  const alt = ab('a1', [AB_101], '2026-11-01T08:00:00Z', ['KD777/0101']);
  const schein = ab('s1', [LIEFERSCHEIN_101], '2026-11-03T08:00:00Z', ['KD777/0101']);
  assert.equal(abNachVorgang(sammelrechnung(), [alt, schein], vorgang).jeVorgang.get('101').id, 'a1');
  const neu = ab('a3', [AB_101], '2026-11-02T08:00:00Z', ['KD777/0101']);
  assert.equal(abNachVorgang(sammelrechnung(), [alt, schein, neu], vorgang).jeVorgang.get('101').id, 'a3');
});

test('rechnungenZurGutschrift: ueber die Rechnungsnummer oder einen Vorgang, nur derselbe Absender', () => {
  const rechnungen = [
    { schluessel: 'r1', anbieterSchluessel: 'rechnung-a.example', nummer: '900111', vorgaenge: ['101', '102'] },
    { schluessel: 'r2', anbieterSchluessel: 'lieferant-b.example', nummer: 'RE7000123', vorgaenge: [] },
    { schluessel: 'r3', anbieterSchluessel: 'lieferant-b.example', nummer: 'RE7000999' },
  ];
  const perVorgang = rechnungenZurGutschrift({ text: 'Rechnungskorrektur Menge\nTour: Abholung   VORGANG:  0102\nWarenwert : 6,00', anbieterSchluessel: 'rechnung-a.example', nummer: '900555' }, rechnungen, vorgang.rechnung);
  assert.deepEqual(perVorgang.map(e => e.schluessel), ['r1']);
  const perNummer = rechnungenZurGutschrift({ text: 'Bezugnehmend auf LS1234567 / RE7000123', anbieterSchluessel: 'lieferant-b.example' }, rechnungen);
  assert.deepEqual(perNummer.map(e => e.schluessel), ['r2']);
  assert.deepEqual(rechnungenZurGutschrift({ text: 'RE7000123', anbieterSchluessel: 'andere.example' }, rechnungen), []);
  assert.deepEqual(rechnungenZurGutschrift({ text: 'VORGANG: 0102', anbieterSchluessel: 'rechnung-a.example' }, rechnungen), [], 'ohne Muster keine Vorgangszuordnung');
});

// Nachbau beliebiger Sammelrechnungen und ABs: [Vorgang, [[Position, Menge | null, Einheit, Preis, Text], ...]].
const f = n => n.toFixed(2).replace('.', ',');
const summeVon = pos => pos.reduce((x, [, m, , p]) => x + (m ?? 1) * p, 0);
const zeileVon = ([, m, einheit, p]) => `${m != null ? f(m) : ''}  ${einheit}      ${f(p)}                 ${f((m ?? 1) * p)} EUR`;
const bauRechnung = bloecke => `  R E C H N U N G\n  Nr: 900111 KD777 2026\n  Bezeichnung        Einheit         Preis               Betrag\n${bloecke
  .map(([v, pos]) => `  Tour: XX01 täglich                VORGANG:  ${v}\n${pos.map(p => `  Pos. ${p[0]}   ${zeileVon(p)}\n  ${p[4]}\n  ${p[4]}\n                 ${zeileVon(p)}`).join('\n')}`).join('\n  ------------------------\n')}
                                       Warenwert     :      ${f(bloecke.reduce((x, [, pos]) => x + summeVon(pos), 0))} EUR\n`;
const bauAb = (v, pos, id = `ab-${v}`) => ab(id, [`  ** AUFTRAGSBESTÄTIGUNG **\n  VORGANG:  KD777/${v}\n${pos.map(p => `  Pos. ${p[0]}\n  ${p[4]}\n                          ${zeileVon(p)}`).join('\n')}
                                         Warenwert     :      ${f(summeVon(pos))} EUR\n`], undefined, [`KD777/${v}`]);
const WARE = ['00500', 8, 'm2', 12, 'Testvelours Sand 400 cm'];
const MINDER = (betrag = 11) => ['91000*', null, 'St', betrag, 'Mindermengenzuschlag Test'];
const FRACHT = (betrag = 13, nr = '92000') => [nr, null, 'St', betrag, 'Logistikbeitrag Test'];
const pruefe = (bloecke, abs, o = {}) => pruefeRechnung({ text: bauRechnung(bloecke) }, abs, { vorgang: { ...vorgang, ...(o.bis ? { ohneAbBis: o.bis } : {}) }, frueher: o.frueher });
const kurz = e => e.abweichungen.map(a => [a.art, a.ab, a.rechnung, a.differenz]);

test('Zuschlaege: der Betrag zaehlt, nicht nur ob die AB die Art nennt', () => {
  assert.equal(pruefe([['0101', [WARE, MINDER(), FRACHT()]]], [bauAb('0101', [WARE, MINDER(), FRACHT()])]).ergebnis, 'passt', 'Kontrolle: gleiche Zuschlaege');
  assert.equal(pruefe([['0101', [WARE, MINDER(9)]]], [bauAb('0101', [WARE, MINDER()])]).ergebnis, 'passt', 'niedriger ist keine Abweichung');
  assert.deepEqual(kurz(pruefe([['0101', [WARE, MINDER(21)]]], [bauAb('0101', [WARE, MINDER()])])), [['zuschlag-betrag', 11, 21, 10]]);
  assert.deepEqual(kurz(pruefe([['0101', [WARE, FRACHT(33)]]], [bauAb('0101', [WARE, FRACHT()])])), [['zuschlag-betrag', 13, 33, 20]]);
  // Andere Positionsnummer auf der Rechnung: dieselbe Art zaehlt als Gegenstueck, wieder mit Betrag.
  assert.equal(pruefe([['0101', [WARE, FRACHT(13, '92100')]]], [bauAb('0101', [WARE, FRACHT()])]).ergebnis, 'passt');
  assert.deepEqual(kurz(pruefe([['0101', [WARE, FRACHT(14, '92100')]]], [bauAb('0101', [WARE, FRACHT()])])), [['zuschlag-betrag', 13, 14, 1]]);
});

test('Zuschlag ohne Gegenstueck in der AB heisst nie "passt"', () => {
  // Die AB kennt die Art gar nicht: Abweichung ueber den ganzen Betrag.
  assert.deepEqual(kurz(pruefe([['0101', [WARE, FRACHT(25)]]], [bauAb('0101', [WARE])])), [['zuschlag', null, 25, 25]]);
  // Die AB nennt Fracht, aber ein Porto dazu steht nur auf der Rechnung: ansehen (frueher "passt").
  const porto = pruefe([['0101', [WARE, FRACHT(), ['93000', null, 'St', 1.2, 'Porto Test']]]], [bauAb('0101', [WARE, FRACHT()])]);
  assert.equal(porto.ergebnis, 'nicht_pruefbar');
  assert.match(porto.grund, /Vorgang 101: Zuschlag „Porto Test“ steht nicht mit Betrag in der AB/);
  // Ein fester Abzug der AB, der auf der Rechnung fehlt.
  const abzug = pruefe([['0101', [WARE]]], [bauAb('0101', [WARE, ['94000', null, 'St', -10, 'Sonderrabatt Test']])]);
  assert.equal(abzug.ergebnis, 'nicht_pruefbar');
  assert.match(abzug.grund, /Abzug „Sonderrabatt Test“/);
});

test('Ware je Vorgang: zusaetzliche Position, mehr Menge, hoeherer Preis, zwei Teilmengen', () => {
  assert.equal(pruefe([['0101', [WARE, ['01000', 2, 'm2', 20, 'Andere Ware Test']]]], [bauAb('0101', [WARE])]).ergebnis, 'nicht_pruefbar');
  assert.deepEqual(kurz(pruefe([['0101', [['00500', 9, 'm2', 12, 'Testvelours Sand 400 cm']]]], [bauAb('0101', [WARE])])), [['menge', 8, 9, 12]]);
  assert.deepEqual(kurz(pruefe([['0101', [['00500', 8, 'm2', 12.5, 'Testvelours Sand 400 cm']]]], [bauAb('0101', [WARE])])), [['preis', 12, 12.5, 4]]);
  const teil = ['00500', 4, 'm2', 12, 'Testvelours Sand 400 cm'];
  assert.equal(pruefe([['0101', [teil, teil]]], [bauAb('0101', [WARE])]).ergebnis, 'passt', 'zwei Teilmengen bis zur AB-Menge');
  // Eine belegte Abweichung bleibt sichtbar, auch wenn eine andere Position desselben Vorgangs in keiner AB steht.
  const beides = pruefe([['0101', [['00500', 9, 'm2', 12, 'Testvelours Sand 400 cm'], ['01000', 2, 'm2', 20, 'Andere Ware Test']]]], [bauAb('0101', [WARE])]);
  assert.deepEqual([beides.ergebnis, beides.teilweise], ['abweichung', true]);
});

test('Doppelt auf einer Rechnung: derselbe Vorgang, dieselbe Position oder derselbe Zuschlag zweimal', () => {
  assert.deepEqual(kurz(pruefe([['0101', [WARE]], ['0101', [WARE]]], [bauAb('0101', [WARE])])), [['menge', 8, 16, 96]]);
  assert.deepEqual(kurz(pruefe([['0101', [WARE, WARE]]], [bauAb('0101', [WARE])])), [['menge', 8, 16, 96]]);
  assert.deepEqual(kurz(pruefe([['0101', [WARE, MINDER(), MINDER()]]], [bauAb('0101', [WARE, MINDER()])])), [['zuschlag-betrag', 11, 22, 11]]);
});

test('Doppelt ueber mehrere Rechnungen: die zweite meldet Vorgang und erste Rechnung, eine echte Teilrechnung nicht', () => {
  const abs = [bauAb('0101', [WARE, MINDER()])];
  const gespeichert = (schluessel, nummer, e, eingang = '2026-11-10T08:00:00Z') => ({ schluessel, nummer, anbieterSchluessel: 'rechnung-a.example', eingang, ...e });
  const kopf = { schluessel: 'r2', anbieterSchluessel: 'rechnung-a.example', nummer: '900222', eingang: '2026-11-12T08:00:00Z' };
  const halb = ['00500', 4, 'm2', 12, 'Testvelours Sand 400 cm'];
  const erste = gespeichert('r1', '900111', pruefe([['0101', [halb, MINDER()]]], abs));
  assert.equal(erste.ergebnis, 'passt');

  // Zweite Teilmenge ohne Zuschlag: 4 + 4 von 8 m2 - in Ordnung.
  assert.equal(pruefe([['0101', [halb]]], abs, { frueher: schonBerechnet([erste], kopf) }).ergebnis, 'passt');
  // Derselbe Zuschlag noch einmal: Abweichung mit Verweis auf die erste Rechnung.
  const zweite = pruefe([['0101', [halb, MINDER()]]], abs, { frueher: schonBerechnet([erste], kopf) });
  assert.deepEqual(zweite.abweichungen, [{ position: 'Mindermengenzuschlag Test', art: 'doppelt', ab: 11, rechnung: 11, frueher: ['900111'], differenz: 11, vorgang: '101' }]);
  assert.deepEqual(zweite.doppelt, ['101/91000']);
  assert.match(abweichungText(zweite.abweichungen[0], { mitBetraegen: true }), /Vorgang 101, „Mindermengenzuschlag Test“: schon auf Rechnung 900111 berechnet, zusammen mehr als in der AB – 11,00 € mehr/);
  // Die ganze Menge noch einmal: 4 + 8 von 8 m2, also 4 m2 zu viel.
  assert.deepEqual(kurz(pruefe([['0101', [WARE]]], abs, { frueher: schonBerechnet([erste], kopf) })), [['doppelt', 8, 8, 48]]);

  // Von zwei Rechnungen meldet genau eine, auch wenn die erste danach noch einmal geprueft wird.
  const zweiteGespeichert = gespeichert('r2', '900222', zweite, kopf.eingang);
  const ersteNochmal = pruefe([['0101', [halb, MINDER()]]], abs, { frueher: schonBerechnet([erste, zweiteGespeichert], { ...kopf, schluessel: 'r1', nummer: '900111' }) });
  assert.equal(ersteNochmal.ergebnis, 'passt');

  // Ohne lesbare AB laesst sich Teilrechnung und Doppelberechnung nicht unterscheiden: ansehen, auch unter ohneAbBis.
  const muster = [['0102', [['00500', 2, 'St', 3, 'Handmuster Test']]]];
  const ersteOhneAb = gespeichert('r3', '900333', pruefe(muster, [], { bis: 10 }));
  const zweiteOhneAb = pruefe(muster, [], { bis: 10, frueher: schonBerechnet([ersteOhneAb], kopf) });
  assert.deepEqual([zweiteOhneAb.ergebnis, zweiteOhneAb.grund], ['nicht_pruefbar', 'Vorgang 102: schon auf Rechnung 900333 berechnet']);

  // Nicht verglichen: anderer Lieferant, dieselbe Rechnung noch einmal geschickt, Nummernkreis aus dem Vorjahr.
  assert.equal(schonBerechnet([{ ...erste, anbieterSchluessel: 'andere.example' }], kopf).size, 0);
  assert.equal(schonBerechnet([{ ...erste, nummer: '900222' }], kopf).size, 0);
  assert.equal(schonBerechnet([{ ...erste, eingang: '2026-02-01T08:00:00Z' }], kopf).size, 0);
});

test('ohneAbBis: Minuszeile macht keinen grossen Vorgang klein, zusammen hoechstens das Doppelte der Grenze', () => {
  const abs = [bauAb('0101', [WARE])];
  const klein = (n, preis) => Array.from({ length: n }, (_, i) => [`02${String(i).padStart(2, '0')}`, [['00500', 1, 'St', preis, 'Handmuster Test']]]);
  const zwei = pruefe([['0101', [WARE]], ...klein(2, 25)], abs, { bis: 25 });
  assert.deepEqual([zwei.ergebnis, zwei.ungeprueft], ['passt', [{ vorgang: '200', netto: 25 }, { vorgang: '201', netto: 25 }]], 'genau an der Grenze');
  const drei = pruefe([['0101', [WARE]], ...klein(3, 24)], abs, { bis: 25 });
  assert.equal(drei.ergebnis, 'nicht_pruefbar');
  assert.match(drei.grund, /3 kleine Vorgänge ohne AB, zusammen über der Grenze/);
  const minus = pruefe([['0101', [WARE]], ['0300', [['00500', 50, 'm2', 10, 'Teure Ware Test'], ['99000', null, 'St', -480, 'Korrektur Test']]]], abs, { bis: 25 });
  assert.deepEqual([minus.ergebnis, minus.ohneAb, minus.ungeprueft], ['nicht_pruefbar', ['300'], undefined]);
});

// Drei Rechnungen nacheinander, jede kennt die Ergebnisse der frueheren.
const ANBIETER = 'rechnung-a.example';
const ware = (menge, preis = 12) => ['00500', menge, 'm2', preis, 'Testvelours Sand 400 cm'];
const kopfVon = n => ({ schluessel: `r${n}`, nummer: `90000${n}`, anbieterSchluessel: ANBIETER, eingang: `2026-11-1${n}T08:00:00Z` });
const reihe = (abs, positionen) => positionen.reduce((alt, pos, i) => {
  const kopf = kopfVon(i + 1);
  return [...alt, { ...kopf, ...pruefe([['0101', pos]], abs, { frueher: schonBerechnet(alt, kopf) }) }];
}, []);

test('Teilrechnungen: eine gemeldete Rechnung zaehlt mit ihrem berechtigten Teil weiter, das Zuviel wird genau einmal gemeldet', () => {
  const abs = [bauAb('0101', [ware(8), MINDER()])];
  const zuViel = e => e.abweichungen.map(a => [a.art, a.differenz]);
  // AB 8 m2, berechnet 4 + 8 + 4 = 16: zu viel sind 4 und 4 m2 zu 12.
  const drei = reihe(abs, [[ware(4)], [ware(8)], [ware(4)]]);
  assert.deepEqual(drei.map(zuViel), [[], [['doppelt', 48]], [['doppelt', 48]]]);
  assert.deepEqual(reihe(abs, [[ware(4)], [ware(6)], [ware(2)]]).map(zuViel), [[], [['doppelt', 24]], [['doppelt', 24]]]);
  // Die zweite liegt schon allein ueber der AB: 4 + 12 + 4 = 20, zu viel 4 (Menge) + 4 (doppelt) + 4.
  const allein = reihe(abs, [[ware(4)], [ware(12)], [ware(4)]]);
  assert.deepEqual(allein.map(zuViel), [[], [['menge', 48], ['doppelt', 48]], [['doppelt', 48]]]);
  assert.deepEqual(reihe(abs, [[ware(4)], [ware(2)], [ware(2)]]).map(e => e.ergebnis), ['passt', 'passt', 'passt'], 'echte Teilrechnungen');
  // Zuschlag dreimal: zweimal zu viel.
  assert.deepEqual(reihe(abs, [[ware(4), MINDER()], [ware(2), MINDER()], [ware(2), MINDER()]]).map(zuViel), [[], [['doppelt', 11]], [['doppelt', 11]]]);
  // Noch einmal geprueft aendert sich an keiner etwas.
  for (const alle of [drei, allein]) {
    alle.forEach((e, i) => assert.deepEqual(zuViel(pruefe([['0101', [ware(e.berechnet[0].menge)]]], abs, { frueher: schonBerechnet(alle, kopfVon(i + 1)) })), zuViel(e), `Rechnung ${i + 1} erneut`));
  }
});

test('Teilrechnungen: war die zweite ohne lesbare AB offen, zaehlt sie fuer die dritte mit, aber nicht rueckwaerts fuer die erste', () => {
  const abs = [bauAb('0101', [ware(8)])];
  const eins = { ...kopfVon(1), ...pruefe([['0101', [ware(4)]]], abs) };
  const zwei = { ...kopfVon(2), ...pruefe([['0101', [ware(4)]]], [], { frueher: schonBerechnet([eins], kopfVon(2)) }) };
  assert.match(zwei.grund, /schon auf Rechnung 900001 berechnet/);
  assert.deepEqual(kurz(pruefe([['0101', [ware(4)]]], abs, { frueher: schonBerechnet([eins, zwei], kopfVon(3)) })), [['doppelt', 8, 4, 48]]);
  assert.equal(schonBerechnet([eins, zwei], kopfVon(1)).size, 0);
});

test('Doppelter Zuschlag mit anderer Positionsnummer auf der zweiten Rechnung', () => {
  const abs = [bauAb('0101', [ware(8), FRACHT()])];
  const e = reihe(abs, [[ware(4), FRACHT(13, '92100')], [ware(4), FRACHT(13, '92200')]]);
  assert.deepEqual(e.map(kurz), [[], [['doppelt', 13, 13, 13]]]);
  assert.deepEqual(e[0].berechnet.map(b => b.kennung), ['101/500', '101/92000'], 'gemerkt wird die Kennung der AB');
});

test('Rechnung ohne Nummer: dieselbe noch einmal geschickt ist nicht doppelt, eine andere schon', () => {
  const abs = [bauAb('0101', [ware(8)])];
  const kopf = { schluessel: 'x', nummer: null, anbieterSchluessel: ANBIETER, eingang: '2026-11-10T08:00:00Z', rechnungsdatum: '2026-11-09', brutto: 114.24 };
  const erste = { ...kopf, ...pruefe([['0101', [ware(8)]]], abs) };
  const nochmal = o => pruefe([['0101', [ware(8)]]], abs, { frueher: schonBerechnet([erste], { ...kopf, schluessel: 'y', ...o }) }).ergebnis;
  assert.equal(nochmal({}), 'passt');
  assert.equal(nochmal({ rechnungsdatum: '2026-11-10' }), 'abweichung', 'anderes Datum');
  assert.equal(nochmal({ brutto: 100 }), 'abweichung', 'anderer Betrag');
  assert.equal(nochmal({ rechnungsdatum: null }), 'abweichung', 'ohne Datum nicht belegbar');
});

test('AB fuehrt dieselbe Position mit verschiedenen Preisen: sicher zu viel ist eine Abweichung, eine moegliche Teilmenge nicht pruefbar', () => {
  const abs = [bauAb('0101', [ware(4, 10), ware(4, 14)])];
  for (const pos of [[ware(4, 12)], [ware(4, 14)], [ware(2, 10)]]) {
    const e = pruefe([['0101', pos]], abs);
    assert.equal(e.ergebnis, 'nicht_pruefbar');
    assert.match(e.grund, /Vorgang 101: „Testvelours Sand 400 cm“ steht in der AB mit verschiedenen Preisen/);
  }
  assert.equal(pruefe([['0101', [ware(4, 10), ware(4, 14)]]], abs).ergebnis, 'passt', 'ganze Menge, gleiche Summe');
  assert.deepEqual(kurz(pruefe([['0101', [ware(4, 20)]]], abs)), [['preis', 14, 20, 24]], 'teurer als der hoechste AB-Preis');
  assert.deepEqual(kurz(pruefe([['0101', [ware(8, 14)]]], abs)), [['preis', 12, 14, 16]], 'nur die Haelfte darf 14 kosten');
  assert.deepEqual(kurz(pruefe([['0101', [ware(20, 12)]]], abs)), [['menge', 8, 20, 144]]);
  assert.deepEqual(reihe(abs, [[ware(4, 10), ware(4, 14)], [ware(4, 10), ware(4, 14)]]).map(kurz), [[], [['doppelt', 8, 8, 96]]]);
  assert.equal(pruefe([['0101', [ware(8)]]], [bauAb('0101', [ware(4), ware(4)])]).ergebnis, 'passt', 'gleicher Preis in zwei Teilmengen');
});

test('Minuszeile auf derselben Position: verdeckt keinen hoeheren Preis; ein Storno zum selben Preis hebt sich auf', () => {
  const abs = [bauAb('0101', [ware(10)])];
  const verdeckt = pruefe([['0101', [ware(8, 13), ware(1, -12)]]], abs);
  assert.deepEqual([kurz(verdeckt), verdeckt.teilweise], [[['preis', 12, 13, 8]], true]);
  assert.match(verdeckt.vorgaengeOffen[0], /Minuszeile „Testvelours Sand 400 cm“/);
  assert.equal(pruefe([['0101', [ware(8), ware(1, -10)]]], abs).ergebnis, 'nicht_pruefbar', 'nie "passt" mit offener Minuszeile');
  const storno = pruefe([['0101', [ware(10), ware(10, -12), ware(10)]]], abs);
  assert.deepEqual([storno.ergebnis, storno.berechnet], ['passt', [{ kennung: '101/500', menge: 10, betrag: 120 }]]);
});

test('vorgangHinweis: Tippfehler in der Einstellung fallen auf, ohne den Lieferanten zu nennen', () => {
  const mit = w => ({ warenlieferanten: { 'rechnung-a.example': w } });
  for (const gut of [null, 'ab.example', { ab: 'ab.example' }, { ab: 'ab.example', vorgang: { ...VORGANG, ohneAbBis: 5, _notiz: 'x' } }]) assert.equal(vorgangHinweis(mit(gut)), null);
  assert.equal(vorgangHinweis({}), null);
  const schlecht = { 'vorgang.rechnung in': { vorgang: { ...VORGANG, rechnung: 'VORGANG:(' } }, 'vorgang.rechnung und vorgang.ab in': { vorgang: { rechnug: 'x' } }, '„vorgnag“': { vorgnag: VORGANG }, '„vorgang.ohneAbbis“': { vorgang: { ...VORGANG, ohneAbbis: 5 } } };
  for (const [text, w] of Object.entries(schlecht)) {
    const h = vorgangHinweis(mit(w));
    assert.ok(h?.includes(text), `${text}: ${h}`);
    assert.equal(h.includes('rechnung-a.example'), false);
  }
  const jetzt = new Date('2026-11-12T08:00:00Z');
  const stand = rechnungsStand({ laeufe: [{ am: jetzt.toISOString(), vorgangHinweis: 'Vorgangsprüfung aus: Test' }] }, { jetzt });
  assert.deepEqual(wochenZeile(stand, { jetzt }), { ton: 'warn', text: 'Rechnungsprüfung, letzte 7 Tage: 0 geprüft · 0 passt · 0 offen. Vorgangsprüfung aus: Test' });
  assert.deepEqual(rechnungTodos(stand, { jetzt }).map(x => [x.ton, x.titel, x.kontext]), [['warn', 'Rechnungsprüfung: Einstellung prüfen', 'Vorgangsprüfung aus: Test']]);
});

test('abNachVorgang: eine nach der Rechnung gekommene AB zaehlt nur ohne fruehere lesbare', () => {
  const [alt] = [bauAb('0101', [WARE], 'alt')];
  const spaet = { ...bauAb('0101', [ware(8, 20)], 'spaet'), datum: '2026-11-14T08:00:00Z', nachgereicht: true };
  const nimmt = abs => abNachVorgang(bauRechnung([['0101', [WARE]]]), abs, vorgang).jeVorgang.get('101').id;
  assert.deepEqual([nimmt([alt, spaet]), nimmt([spaet, alt]), nimmt([spaet])], ['alt', 'alt', 'spaet']);
});

test('Nur kleine Vorgaenge ohne AB: "nicht verglichen", nie "passt" - in der Wochenzeile getrennt und keine Aufgabe', () => {
  const klein = v => [v, [['00500', 1, 'St', 9, 'Handmuster Test']]];
  const e = pruefe([klein('0201'), klein('0202')], [], { bis: 10 });
  assert.deepEqual([e.ergebnis, e.grund, e.vorgaengePasst], ['nicht_verglichen', 'nur kleine Vorgänge ohne AB, unter der Grenze', []]);
  assert.equal(pruefe([klein('0201'), ['0101', [WARE]]], [bauAb('0101', [WARE])], { bis: 10 }).ergebnis, 'passt', 'ein Vorgang ist verglichen');
  const jetzt = new Date('2026-11-12T08:00:00Z');
  const kopf = n => ({ schluessel: `s${n}`, nummer: `90000${n}`, anbieter: 'Lieferant A', eingang: '2026-11-10T08:00:00Z' });
  const ablage = { rechnungen: { a: { ...kopf(1), ...e }, b: { ...kopf(2), ergebnis: 'passt', abweichungen: [] } }, laeufe: [{ am: jetzt.toISOString() }] };
  const stand = rechnungsStand(ablage, { jetzt, mitBetraegen: true });
  assert.deepEqual(wochenZeile(stand, { jetzt }), { ton: '', text: 'Rechnungsprüfung, letzte 7 Tage: 2 geprüft · 1 passt · 1 nicht verglichen, unter Grenze · 0 offen. Nicht verglichen (nur kleine Vorgänge ohne AB): Rechnung 900001 (2 Vorgänge, 18,00 € netto)' });
  assert.deepEqual(rechnungTodos(stand, { jetzt }), []);
  assert.equal(JSON.stringify(rechnungsStand(ablage, { jetzt })).includes('netto'), false, 'ohne Betraege');
});

test('Control Center: Ungeprueftes steht in der Wochenzeile und an der Abweichung; Betraege je Position bleiben in der Ablage', () => {
  const jetzt = new Date('2026-11-12T08:00:00Z');
  const basis = { anbieter: 'Lieferant A', eingang: '2026-11-10T08:00:00Z', abweichungen: [], berechnet: [{ kennung: '102/500', menge: 2, betrag: 6 }], ungeprueft: [{ vorgang: '102', netto: 6 }] };
  const rechnungen = {
    a: { ...basis, schluessel: 'a', nummer: '900111', ergebnis: 'passt' },
    b: { ...basis, schluessel: 'b', nummer: '900222', ergebnis: 'abweichung', teilweise: true, abweichungen: [{ position: 'Logistikbeitrag Test', art: 'zuschlag-betrag', ab: 13, rechnung: 33, differenz: 20, vorgang: '101' }] },
    c: { ...basis, schluessel: 'c', nummer: '900333', ergebnis: 'nicht_pruefbar', grund: 'x' },
  };
  const stand = rechnungsStand({ rechnungen, laeufe: [{ am: jetzt.toISOString() }] }, { jetzt, mitBetraegen: true });
  assert.match(wochenZeile(stand, { jetzt }).text, /nicht geprüft sind: Rechnung 900111 \(1 Vorgang, 6,00 € netto\)$/);
  assert.match(rechnungTodos(stand, { jetzt })[0].kontext, /^Vorgang 101, „Logistikbeitrag Test“: 33,00 € berechnet, 13,00 € laut AB – 20,00 € mehr · zusammen 20,00 € zu viel · Rest der Rechnung nicht vollständig geprüft · 1 kleiner Vorgang ohne AB nicht geprüft$/);
  assert.equal(JSON.stringify(stand).includes('berechnet"'), false, 'Feld berechnet verlaesst die Ablage nicht');
  const ohne = rechnungsStand({ rechnungen, laeufe: [] }, { jetzt });
  assert.equal(/"netto"|"betrag"|"differenz"|"ab"/.test(JSON.stringify(ohne)), false, 'ohne Betraege');
  // Alles vollstaendig geprueft: die Wochenzeile bleibt wie bisher.
  const alt = rechnungsStand({ rechnungen: { a: { ...rechnungen.a, ungeprueft: undefined } }, laeufe: [{ am: jetzt.toISOString() }] }, { jetzt, mitBetraegen: true });
  assert.equal(wochenZeile(alt, { jetzt }).text, 'Rechnungsprüfung, letzte 7 Tage: 1 geprüft · 1 passt · 0 offen');
});

// Soll 1,10 EUR je lfm (erfunden).
const SOLL = 1.1;
const KETTLER_RECHNUNG = (satz = '1,70', betrag = '170,00', einheit = 'lfdm') => `TESTKETTLER GmbH
Rechnung   Nr. RE-0001
Arbeiten von 01.11.2026 - 30.11.2026
   Ketteln Teppich bis 6 m² Fläche      100,00   ${einheit}   ${satz}    ${betrag}   EUR
   Kettelleiste Test                     20,00   lfdm   0,80     16,00   EUR
Betrag netto                                                   186,00   EUR`;

test('Kettlereinstellung: kein Satz im Code - ohne Satz oder Absender ist die Pruefung aus und sagt warum', () => {
  const voll = { kettler: { absender: 'kettler@example.test', sollJeLfm: SOLL } };
  assert.equal(kettlerEinstellung(voll).sollJeLfm, SOLL);
  assert.equal(kettlerHinweis(voll), null);
  assert.equal(kettlerEinstellung({}), null);
  assert.equal(kettlerHinweis({}), 'Kettlerprüfung aus: nicht eingerichtet');
  for (const sollJeLfm of [undefined, 0, -1, NaN, '1,10']) {
    const e = { kettler: { absender: 'kettler@example.test', sollJeLfm } };
    assert.equal(kettlerEinstellung(e), null, `Satz ${sollJeLfm}`);
    assert.match(kettlerHinweis(e), /Satz je Meter \(kettler\.sollJeLfm\) fehlt in der privaten Einstellung/);
  }
  assert.match(kettlerHinweis({ kettler: { sollJeLfm: SOLL } }), /Absender \(kettler\.absender\) fehlt/);
});

test('pruefeSatz: Kettelzeilen gegen den Satz, Kettelleisten zaehlen nicht, ohne Kettelzeile nichts zu pruefen', () => {
  const k = kettlerEinstellung({ kettler: { absender: 'kettler@example.test', sollJeLfm: SOLL } });
  const e = pruefeSatz(KETTLER_RECHNUNG(), k);
  assert.deepEqual([e.ergebnis, e.quelle], ['abweichung', 'satz']);
  assert.deepEqual(e.abweichungen.map(a => [a.art, a.ab, a.rechnung, a.menge, a.differenz]), [['satz', SOLL, 1.7, 100, 60]]);
  assert.equal(pruefeSatz(KETTLER_RECHNUNG('1,10', '110,00'), k).ergebnis, 'passt');
  assert.equal(pruefeSatz('Kettelleiste Test  20,00 lfdm 0,80 16,00 EUR', k), null);
  assert.equal(pruefeSatz('Ketteln Teppich bis 6 m² Fläche   lfdm   EUR', k).ergebnis, 'nicht_pruefbar');
  assert.equal(pruefeSatz('Ketteln Teppich 10,00 lfdm 1,10 99,00 EUR', k).ergebnis, 'nicht_pruefbar', 'Menge x Preis geht nicht auf');
});

test('pruefeSatz: nur laufende Meter zaehlen - Stueck, m2, fehlende oder unbekannte Einheit ist nie "passt"', () => {
  const k = kettlerEinstellung({ kettler: { absender: 'kettler@example.test', sollJeLfm: SOLL } });
  for (const einheit of ['lfdm', 'lfm', 'lfd. m', 'lfd.m', 'm', 'Meter']) assert.equal(pruefeSatz(KETTLER_RECHNUNG('1,10', '110,00', einheit), k).ergebnis, 'passt', einheit);
  for (const einheit of ['Stück', 'Stk', 'm²', 'm2', 'qm', 'Psch', '']) {
    // Unter dem Satz (sonst "passt") und darueber (sonst eine Differenz in falschen Metern).
    for (const [satz, betrag] of [['1,00', '100,00'], ['1,70', '170,00']]) {
      const e = pruefeSatz(KETTLER_RECHNUNG(satz, betrag, einheit), k);
      assert.deepEqual([e.ergebnis, e.abweichungen], ['nicht_pruefbar', []], `${einheit} ${satz}`);
      assert.match(e.grund, einheit ? new RegExp(`Einheit „${einheit}“`) : /ohne Einheit/);
    }
  }
  // Eine Zeile in Metern weicht ab, eine in Stueck ist offen: die Abweichung bleibt, die Stueckzeile zaehlt nicht mit.
  const gemischt = pruefeSatz(`${KETTLER_RECHNUNG()}\nKetteln Teppich ab 6 m² Fläche  40,00 Stück 2,10 84,00 EUR`, k);
  assert.deepEqual([gemischt.ergebnis, gemischt.teilweise, gemischt.abweichungen.length, gemischt.zeilenOffen.length], ['abweichung', true, 1, 1]);
});

test('pruefeSatz: "passt" gilt nur fuer die Kettelzeilen, die uebrigen Zeilen mit Betrag sind genannt', () => {
  const k = kettlerEinstellung({ kettler: { absender: 'kettler@example.test', sollJeLfm: SOLL } });
  const text = `${KETTLER_RECHNUNG('1,10', '110,00')}
   Ketteln mit Baumwollband              10,00   lfdm   2,30     23,00   EUR
   Eilzuschlag                                                    9,00   EUR
   Zahlbar bis 09.12.2026: 221,34 EUR    Betrag MwSt. 19%        35,34   EUR
   Summe                                                         221,34  EUR`;
  const e = pruefeSatz(text, k);
  assert.deepEqual([e.ergebnis, e.zeilenUngeprueft], ['passt', ['Kettelleiste Test', 'Ketteln mit Baumwollband', 'Eilzuschlag']]);
  assert.equal(pruefeSatz('Ketteln Teppich 10,00 lfdm 1,10 11,00 EUR\nBetrag netto 11,00 EUR', k).zeilenUngeprueft, undefined);
  const jetzt = new Date('2026-12-02T08:00:00Z');
  const rechnungen = { k: { ...e, schluessel: 'k', nummer: 'RE-0001', eingang: '2026-12-01T08:00:00Z' } };
  assert.match(wochenZeile(rechnungsStand({ rechnungen, laeufe: [{ am: jetzt.toISOString() }] }, { jetzt }), { jetzt }).text,
    /1 passt · 0 offen\. „Passt“ nur für die Kettelzeilen, Rest nicht geprüft: Rechnung RE-0001 \(3 weitere Zeilen\)$/);
});

test('Control Center: Satzabweichung, Gutschrift-Hinweis, fehlender Satz, ohne Betraege keine Gutschriftsumme', () => {
  assert.match(abweichungText({ position: 'Ketteln Teppich', art: 'satz', ab: 1.1, rechnung: 1.7, differenz: 60 }, { mitBetraegen: true }), /1,70 € je Meter berechnet, vereinbart 1,10 € – 60,00 € mehr/);
  assert.match(abweichungText({ position: 'Ketteln Teppich', art: 'satz' }), /höherer Satz als vereinbart/);
  const e = { schluessel: 'k1', anbieter: 'Kettler', nummer: 'RE-0001', eingang: '2026-12-01T08:00:00Z', ergebnis: 'abweichung', quelle: 'satz', brutto: 221.34,
    abweichungen: [{ position: 'Ketteln Teppich', art: 'satz', ab: 1.1, rechnung: 1.7, menge: 100, differenz: 60 }],
    gutschriften: [{ schluessel: 'g1', nummer: 'GS-1', brutto: 20 }] };
  const jetzt = new Date('2026-12-02T08:00:00Z');
  const stand = rechnungsStand({ rechnungen: { k1: e } }, { jetzt, mitBetraegen: true });
  const [todo] = rechnungTodos(stand, { jetzt });
  assert.equal(todo.titel, 'Rechnung RE-0001 von Kettler weicht vom vereinbarten Satz ab');
  assert.match(todo.kontext, /Gutschrift GS-1 \(20,00 € brutto\) liegt vor/);
  assert.match(lieferantEntwurf(e).text, /vom vereinbarten Preis ab/);
  assert.deepEqual(ohneBetraege(e).gutschriften, [{ schluessel: 'g1', nummer: 'GS-1' }]);
  const halb = rechnungsStand({ laeufe: [{ am: '2026-12-01T08:00:00Z', kettlerHinweis: 'Kettlerprüfung aus: Satz fehlt' }] }, { jetzt });
  assert.deepEqual(wochenZeile(halb, { jetzt }), { text: 'Rechnungsprüfung, letzte 7 Tage: 0 geprüft · 0 passt · 0 offen. Kettlerprüfung aus: Satz fehlt', ton: 'warn' });
});

// belege_pdf.py: der Layout-Modus von pypdf laesst gedrehten Text weg. Steht so (fast) die ganze Seite, blieb nur der
// Briefkopf uebrig - dann gilt der einfache Text. Eine normale Seite behaelt ihren Layout-Text samt Spaltenabstand.
const PYTHON = [path.join(os.homedir(), '.venvs', 'analyse', 'bin', 'python'), 'python3'].find(p => spawnSync(p, ['-c', 'import pypdf']).status === 0);
const pdfSeite = (inhalt) => {
  const teile = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'];
  let pdf = '%PDF-1.4\n';
  const orte = teile.map((t, i) => { const ort = pdf.length; pdf += `${i + 1} 0 obj\n${t}\nendobj\n`; return ort; });
  const xref = pdf.length;
  return Buffer.from(`${pdf}xref\n0 6\n0000000000 65535 f \n${orte.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`, 'latin1');
};
test('belege_pdf.py: liefert der Layout-Modus nur den Briefkopf, gilt der einfache Text; sonst bleibt der Layout-Text', { skip: !PYTHON && 'kein Python mit pypdf' }, () => {
  const helfer = fileURLToPath(new URL('../scripts/belege_pdf.py', import.meta.url));
  const lies = inhalt => JSON.parse(spawnSync(PYTHON, [helfer, 'analyse'], { input: pdfSeite(inhalt) }).stdout).text;
  const zeilen = matrix => Array.from({ length: 12 }, (_, i) => `${matrix(i)} Tm (Pos. 00${500 + i} Testware 8,00 m2 12,00 96,00 EUR) Tj`).join('\n');
  const kopf = '1 0 0 1 50 800 Tm (Testhandel Briefkopf) Tj';
  const gedreht = lies(`BT /F1 8 Tf\n${kopf}\n${zeilen(i => `0 1 -1 0 ${100 + i * 20} 100`)}\nET`);
  assert.match(gedreht, /Pos\. 00511 Testware 8,00 m2/, 'Positionen kommen an');
  const normal = lies(`BT /F1 8 Tf\n${kopf}\n${zeilen(i => `1 0 0 1 50 ${700 - i * 20}`)}\n1 0 0 1 400 700 Tm (Spalte rechts) Tj\nET`);
  assert.match(normal, /96,00 EUR {5,}Spalte rechts/, 'Layout-Text mit Spaltenabstand');
});

test('rechnungenPruefen: heutige Einstellung unveraendert, Vorgangszuordnung mit neuer Einstellung, Gutschrift haengt an, Kettler ohne Mail', async () => {
  const jetzt = new Date('2026-11-20T08:00:00Z');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-vorgang-'));
  const ordner = path.join(dir, 'belege-archiv', '2026', '11');
  fs.mkdirSync(ordner, { recursive: true });
  for (const n of ['r1', 'g1', 'k1']) fs.writeFileSync(path.join(ordner, `${n}.pdf`), n);
  const beleg = (datei, sha, anbieterSchluessel, art = 'rechnung', nummer = '900111') => ({ datei, sha256: sha.repeat(64), rolle: 'rechnung', art, format: 'pdf', anbieter: 'Lieferant A', anbieterSchluessel, datum: '2026-11-10T08:00:00Z', rechnungsnummer: nummer, brutto: null, mailId: `m-${sha}` });
  fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege: [
    beleg('r1.pdf', 'a', 'rechnung-a.example'), beleg('g1.pdf', 'b', 'rechnung-a.example', 'gutschrift', '900555'), beleg('k1.pdf', 'c', 'kettler@example.test', 'rechnung', 'RE-0001'),
  ] }));
  fs.mkdirSync(path.join(dir, 'lieferbelege'));
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: {
    a1: { id: 'a1', art: 'ab', domain: 'lieferant-a.example', von: 'ab@lieferant-a.example', datum: '2026-11-01T08:00:00Z', betreff: 'Auftr.-Best. KD777/0101', refs: { belegnummer: 'KD777/0101' }, anhaenge: ['KD777_0101.pdf'] },
    a2: { id: 'a2', art: 'ab', domain: 'lieferant-a.example', von: 'ab@lieferant-a.example', datum: '2026-11-01T09:00:00Z', betreff: 'Auftr.-Best. KD777/0102', refs: { belegnummer: 'KD777/0102' }, anhaenge: ['KD777_0102.pdf'] },
    a9: { id: 'a9', art: 'ab', domain: 'lieferant-a.example', von: 'ab@lieferant-a.example', datum: '2026-11-01T09:00:00Z', betreff: 'Auftr.-Best. KD777/0199', refs: { belegnummer: 'KD777/0199' }, anhaenge: ['KD777_0199.pdf'] },
  }, absender: {}, geprueft: {}, laeufe: [] }));
  const geholt = [];
  const texte = async (offen) => { geholt.push(...offen.map(o => o.id)); return Object.fromEntries(offen.map(o => [o.id, [o.id === 'a1' ? AB_101 : AB_102]])); };
  const inhalte = { r1: sammelrechnung(), g1: 'Rechnungskorrektur Menge\n  Tour: Abholung   VORGANG:  0102\n  Warenwert : 6,00 EUR', k1: KETTLER_RECHNUNG() };
  const analyse = inhalt => ({ text: inhalte[String(inhalt)] });
  const gesendet = [];
  const senden = async (zugang, mail) => gesendet.push(mail);

  // Heute: "rechnung-a.example": null - die Rechnung bleibt ohne AB, der Kettler wird nicht geprueft.
  fs.mkdirSync(path.dirname(einstellungenPfad(dir)), { recursive: true });
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ warenlieferanten: { 'rechnung-a.example': null } }));
  const heute = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', jetzt, analyse, texte, senden });
  assert.deepEqual([heute.geprueft, heute.nicht_pruefbar, heute.abweichung], [1, 1, 0]);
  assert.equal(geholt.length, 0, 'keine AB geholt');

  assert.equal(heute.kettler, 'Kettlerprüfung aus: nicht eingerichtet');
  // Kettler eingetragen, aber ohne Satz: er wird nicht geprueft, und der Lauf sagt es.
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ warenlieferanten: { 'rechnung-a.example': null }, kettler: { absender: 'kettler@example.test' } }));
  const ohneSatz = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', jetzt, analyse, texte, senden });
  assert.equal(ohneSatz.geprueft, 1);
  assert.match(ohneSatz.kettlerHinweis, /kettler\.sollJeLfm\) fehlt/);

  // Neue Einstellung (Vorschlag im Bericht): Vorgangszuordnung und Kettler mit Satz; Mail-Schalter an.
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ ...EINST, kettler: { absender: 'kettler@example.test', sollJeLfm: SOLL }, mailAnVerkauf: true, verkaufAn: 'verkauf@example.test' }));
  fs.mkdirSync(path.join(dir, 'nachfassen'));
  fs.writeFileSync(path.join(dir, 'nachfassen', 'postfach.json'), JSON.stringify({ host: 'smtp.example.test', port: 465, benutzer: 'x', passwort: 'test', absender: 'laden@example.test' }), { mode: 0o600 });
  const neu = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  assert.deepEqual([neu.geprueft, neu.passt, neu.abweichung, neu.gutschriften], [2, 1, 1, 1]);
  assert.deepEqual([...new Set(geholt)].sort(), ['a1', 'a2'], 'nur die ABs der Vorgaenge auf der Rechnung');
  const e = Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen);
  const r = e.find(x => x.anbieterSchluessel === 'rechnung-a.example');
  assert.deepEqual([r.ergebnis, r.vorgaenge, r.gutschriften.map(g => g.nummer)], ['passt', ['101', '102'], ['900555']]);
  const k = e.find(x => x.anbieterSchluessel === 'kettler@example.test');
  assert.deepEqual([k.ergebnis, k.quelle, k.abweichungen[0].differenz], ['abweichung', 'satz', 60]);
  assert.equal(gesendet.length, 0, 'Satzabweichung geht nicht per Mail');

  // Gutschrift haengt nur einmal.
  await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  const r2 = Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen).find(x => x.anbieterSchluessel === 'rechnung-a.example');
  assert.equal(r2.gutschriften.length, 1);
});

test('rechnungenPruefen: derselbe Vorgang auf zwei Rechnungen - die spaetere meldet es, unabhaengig von der Reihenfolge im Archiv; Gutschrift ueberlebt die erneute Pruefung', async () => {
  const jetzt = new Date('2026-11-20T08:00:00Z');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-doppelt-'));
  const ordner = path.join(dir, 'belege-archiv', '2026', '11');
  fs.mkdirSync(ordner, { recursive: true });
  for (const n of ['r1', 'r2']) fs.writeFileSync(path.join(ordner, `${n}.pdf`), n);
  const beleg = (n, sha, tag, nummer) => ({ datei: `${n}.pdf`, sha256: sha.repeat(64), rolle: 'rechnung', art: 'rechnung', format: 'pdf', anbieter: 'Lieferant A', anbieterSchluessel: 'rechnung-a.example', datum: `2026-11-${tag}T08:00:00Z`, rechnungsnummer: nummer, brutto: null, mailId: n });
  fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege: [beleg('r2', 'b', 12, '900222'), beleg('r1', 'a', 10, '900111')] }));
  fs.mkdirSync(path.join(dir, 'lieferbelege'));
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: {
    a1: { id: 'a1', art: 'ab', domain: 'lieferant-a.example', von: 'ab@lieferant-a.example', datum: '2026-11-01T08:00:00Z', betreff: 'KD777/0101', refs: { belegnummer: 'KD777/0101' }, anhaenge: ['KD777_0101.pdf'] },
  }, absender: {}, geprueft: {}, laeufe: [] }));
  fs.mkdirSync(path.dirname(einstellungenPfad(dir)), { recursive: true });
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify(EINST));
  const halb = ['00500', 4, 'm2', 12, 'Testvelours Sand 400 cm'];
  const analyse = () => ({ text: bauRechnung([['0101', [halb, MINDER()]]]) });
  const lauf = texte => rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden: async () => assert.fail('keine Mail') });
  const ergebnisse = () => Object.fromEntries(Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen).map(e => [e.nummer, e]));

  // Erster Lauf: die AB ist nicht lesbar. Schon jetzt steht an der zweiten Rechnung, dass der Vorgang berechnet war.
  await lauf(async () => ({ a1: [LIEFERSCHEIN_101] }));
  assert.match(ergebnisse()['900111'].grund, /AB nicht sicher lesbar/);
  assert.match(ergebnisse()['900222'].grund, /schon auf Rechnung 900111 berechnet/);
  const d = leseErgebnisse(ergebnissePfad(dir));
  d.rechnungen['a'.repeat(64)].gutschriften = [{ schluessel: 'g1', nummer: '900555' }];
  fs.writeFileSync(ergebnissePfad(dir), JSON.stringify({ version: 1, ...d }));

  // Zweiter Lauf mit lesbarer AB: die erste passt, die zweite weicht um den zweiten Zuschlag ab.
  await lauf(async () => ({ a1: bauAb('0101', [WARE, MINDER()]).texte }));
  const e = ergebnisse();
  assert.deepEqual([e['900111'].ergebnis, e['900222'].ergebnis], ['passt', 'abweichung']);
  assert.deepEqual(e['900222'].abweichungen.map(a => [a.art, a.frueher, a.differenz]), [['doppelt', ['900111'], 11]]);
  assert.deepEqual(e['900111'].gutschriften.map(g => g.nummer), ['900555']);
});

test('rechnungenPruefen: Einschalten der Vorgaenge schickt keine Mails ueber aeltere Rechnungen, spaetere melden sich; nicht Verglichenes wird erneut versucht', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-einschalten-'));
  const ordner = path.join(dir, 'belege-archiv', '2026', '11');
  fs.mkdirSync(ordner, { recursive: true });
  const beleg = (n, sha, tag) => ({ datei: `${n}.pdf`, sha256: sha.repeat(64), rolle: 'rechnung', art: 'rechnung', format: 'pdf', anbieter: 'Lieferant A', anbieterSchluessel: 'rechnung-a.example', datum: `2026-11-${tag}T08:00:00Z`, rechnungsnummer: n, brutto: null, mailId: n });
  const archiv = belege => {
    for (const b of belege) fs.writeFileSync(path.join(ordner, b.datei), b.rechnungsnummer);
    fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege }));
  };
  fs.mkdirSync(path.join(dir, 'lieferbelege'));
  const abMail = v => ({ id: `a${v}`, art: 'ab', domain: 'lieferant-a.example', von: 'ab@lieferant-a.example', datum: '2026-11-01T08:00:00Z', betreff: `KD777/${v}`, refs: { belegnummer: `KD777/${v}` }, anhaenge: [`KD777_${v}.pdf`] });
  const abBelege = (...v) => fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: Object.fromEntries(v.map(x => [`a${x}`, abMail(x)])), absender: {}, geprueft: {}, laeufe: [] }));
  abBelege('0101');
  fs.mkdirSync(path.dirname(einstellungenPfad(dir)), { recursive: true });
  const einst = structuredClone(EINST);
  einst.warenlieferanten['rechnung-a.example'].vorgang.ohneAbBis = 10;
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ ...einst, mailAnVerkauf: true, verkaufAn: 'verkauf@example.test' }));
  fs.mkdirSync(path.join(dir, 'nachfassen'));
  fs.writeFileSync(path.join(dir, 'nachfassen', 'postfach.json'), JSON.stringify({ host: 'smtp.example.test', port: 465, benutzer: 'x', passwort: 'test', absender: 'laden@example.test' }), { mode: 0o600 });

  const muster = ['00500', 1, 'St', 9, 'Handmuster Test'];
  const teurer = [['0101', [['00500', 8, 'm2', 12.5, 'Testvelours Sand 400 cm']]]];
  const inhalte = { 900111: teurer, 900112: [['0102', [muster]]], 900222: teurer };
  const abTexte = { a0101: bauAb('0101', [WARE]).texte, a0102: bauAb('0102', [muster]).texte };
  const gesendet = [];
  const lauf = jetzt => rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt: new Date(jetzt), analyse: inhalt => ({ text: bauRechnung(inhalte[String(inhalt)]) }),
    texte: async offen => Object.fromEntries(offen.map(o => [o.id, abTexte[o.id]])), senden: async (zugang, mail) => gesendet.push(mail.betreff) });

  archiv([beleg('900111', 'a', 10), beleg('900112', 'c', 11)]);
  const erster = await lauf('2026-11-20T08:00:00Z');
  assert.deepEqual([erster.abweichung, erster.nicht_verglichen, erster.passt, erster.gemeldet], [1, 1, 0, 0]);
  assert.deepEqual(leseErgebnisse(ergebnissePfad(dir)).vorgangSeit, { 'rechnung-a.example': '2026-11-20T08:00:00.000Z' });

  // Eine Rechnung nach dem Einschalten meldet sich per Mail, die alte weiter nicht. Fuer die Muster ist jetzt eine AB da.
  abBelege('0101', '0102');
  archiv([beleg('900111', 'a', 10), beleg('900112', 'c', 11), beleg('900222', 'b', 21)]);
  const zweiter = await lauf('2026-11-24T08:00:00Z');
  assert.deepEqual([zweiter.geprueft, zweiter.passt, zweiter.abweichung], [2, 1, 1]);
  assert.equal(gesendet.length, 1);
  assert.match(gesendet[0], /900222/);
  assert.equal(leseErgebnisse(ergebnissePfad(dir)).vorgangSeit['rechnung-a.example'], '2026-11-20T08:00:00.000Z', 'der Beginn bleibt stehen');
});

// Ein Betrieb im Wegwerf-Ordner: Archiv, ABs und Einstellung lassen sich zwischen den Laeufen aendern, Mails landen in `mails`.
function betrieb(einst = EINST) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-betrieb-'));
  const mails = [];
  const inhalte = {};
  const abTexte = {};
  const archiv = {};
  const abBelege = {};
  for (const o of ['lieferbelege', 'nachfassen', 'rechnungspruefung']) fs.mkdirSync(path.join(dir, o));
  fs.writeFileSync(path.join(dir, 'nachfassen', 'postfach.json'), JSON.stringify({ host: 'smtp.example.test', port: 465, benutzer: 'x', passwort: 'test', absender: 'laden@example.test' }), { mode: 0o600 });
  const b = {
    mails, abTexte,
    einstellung: e => fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ ...e, mailAnVerkauf: true, verkaufAn: 'verkauf@example.test' })),
    rechnung(nummer, tag, bloecke) {
      const monat = tag.slice(0, 7);
      const ordner = path.join(dir, 'belege-archiv', ...monat.split('-'));
      fs.mkdirSync(ordner, { recursive: true });
      fs.writeFileSync(path.join(ordner, `${nummer}.pdf`), nummer);
      inhalte[nummer] = bloecke;
      (archiv[monat] ||= []).push({ datei: `${nummer}.pdf`, sha256: nummer.padEnd(64, '0'), rolle: 'rechnung', art: 'rechnung', format: 'pdf', anbieter: 'Lieferant A', anbieterSchluessel: 'rechnung-a.example', datum: `${tag}T08:00:00.000Z`, rechnungsnummer: nummer, brutto: null, mailId: nummer });
      fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege: archiv[monat] }));
    },
    ab(v, tag, pos) {
      abBelege[`a${v}`] = { id: `a${v}`, art: 'ab', domain: 'lieferant-a.example', von: 'ab@lieferant-a.example', datum: `${tag}T08:00:00Z`, betreff: `KD777/${v}`, refs: { belegnummer: `KD777/${v}` }, anhaenge: [`KD777_${v}.pdf`] };
      abTexte[`a${v}`] = bauAb(v, pos).texte;
      fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: abBelege, absender: {}, geprueft: {}, laeufe: [] }));
    },
    lauf: tag => rechnungenPruefen({ privatDir: dir, monat: tag.slice(0, 7), schreiben: true, jetzt: new Date(`${tag}T09:00:00Z`), analyse: i => ({ text: bauRechnung(inhalte[String(i)]) }),
      texte: async offen => Object.fromEntries(offen.map(o => [o.id, abTexte[o.id]])), senden: async (z, m) => { mails.push(m); } }),
    ablage: () => leseErgebnisse(ergebnissePfad(dir)),
    schreibe: d => fs.writeFileSync(ergebnissePfad(dir), JSON.stringify({ version: 1, ...d })),
    e: nummer => leseErgebnisse(ergebnissePfad(dir)).rechnungen[nummer.padEnd(64, '0')],
  };
  b.einstellung(einst);
  return b;
}
const EINST_KLEIN = { warenlieferanten: { 'rechnung-a.example': { ab: 'lieferant-a.example', vorgang: { ...VORGANG, ohneAbBis: 30 } } } };

test('nachgereichte AB: eine teilweise gepruefte Rechnung wird 14 Tage lang nachgeprueft und meldet sich noch einmal', async () => {
  const b = betrieb();
  b.ab('0101', '2026-11-01', [ware(8)]);
  b.rechnung('700000', '2026-11-20', [['0101', [ware(1)]]]);
  await b.lauf('2026-11-27');   // haelt den Beginn fest
  b.rechnung('700001', '2026-11-28', [['0101', [ware(4, 13)]], ['0104', [ware(50, 20)]]]);
  assert.equal(b.mails.length, 0);
  await b.lauf('2026-11-29');
  assert.deepEqual([b.e('700001').ergebnis, b.e('700001').teilweise, b.mails.length], ['abweichung', true, 1]);
  assert.match(b.mails[0].text, /Zusammen 4,00 € netto zu viel\.\n\nNoch nicht geprüft ist der Rest dieser Rechnung:\n- Vorgang 104: noch keine AB\nKommt eine lesbare AB innerhalb von 14 Tagen/);
  await b.lauf('2026-11-30');
  assert.equal(b.mails.length, 1, 'ohne neue Abweichung keine zweite Mail');

  // Die AB kommt nach der Rechnung und erst im naechsten Monat.
  b.rechnung('700009', '2026-12-02', [['0101', [ware(1)]]]);
  b.ab('0104', '2026-12-02', [ware(50, 12)]);
  await b.lauf('2026-12-04');
  const e = b.e('700001');
  assert.deepEqual([e.abweichungen.map(a => [a.vorgang, a.differenz, a.neu ?? false]), e.teilweise, e.monat], [[['101', 4, false], ['104', 400, true]], undefined, '2026-11']);
  assert.equal(b.mails.length, 2);
  assert.match(b.mails[1].betreff, /^Nachtrag/);
  assert.match(b.mails[1].text, /neu dazugekommen ist:\n\n- Vorgang 104.*400,00 € mehr\n\nSchon gemeldet:\n- Vorgang 101/);
  assert.equal(b.mails[1].text.includes('Noch nicht geprüft'), false);
  await b.lauf('2026-12-11');
  assert.equal(b.mails.length, 2);

  // "Erledigt" im Laden galt der ersten Meldung: die Zeile kommt wieder und laesst sich erneut abhaken.
  const zeilen = gesehen => rechnungLadenZeilen(rechnungsStand(b.ablage(), { jetzt: new Date('2026-12-11T10:00:00Z'), gesehen })).map(z => z.schluessel);
  const alt = `rechnung:${e.schluessel}`;
  assert.deepEqual(zeilen({ [alt]: {} }), [`${alt}N1`]);
  assert.deepEqual(zeilen({ [alt]: {}, [`${alt}N1`]: {} }), []);
});

test('nachgereichte AB: scheitert die Mail, bleibt der Nachtrag vorgemerkt; fehlt eine schon benutzte AB, bleibt das Ergebnis stehen; eine AB nach 14 Tagen zaehlt nicht mehr', async () => {
  const b = betrieb();
  b.ab('0101', '2026-11-01', [ware(8)]);
  b.rechnung('700002', '2026-11-05', [['0101', [ware(1)]]]);
  await b.lauf('2026-11-06');
  b.rechnung('700001', '2026-11-10', [['0101', [ware(4, 13)]], ['0104', [ware(50, 20)]], ['0105', [ware(9)]]]);
  await b.lauf('2026-11-11');
  const push = b.mails.push;
  b.mails.push = () => { throw new Error('kein Netz'); };
  b.ab('0104', '2026-11-12', [ware(50, 12)]);
  assert.match((await b.lauf('2026-11-13')).mailFehler, /kein Netz/);
  b.mails.push = push;
  await b.lauf('2026-11-14');
  assert.match(b.mails[1].text, /neu dazugekommen ist:\n\n- Vorgang 104/);
  // Das Postfach liefert eine AB nicht: nichts geht verloren.
  const texte = b.abTexte.a0104;
  b.abTexte.a0104 = [];
  await b.lauf('2026-11-15');
  assert.equal(b.e('700001').abweichungen.length, 2);
  b.abTexte.a0104 = texte;
  b.ab('0105', '2026-11-25', [ware(1)]);
  await b.lauf('2026-11-25');
  assert.deepEqual([b.e('700001').ohneAb, b.mails.length], [['105'], 2]);
});

test('"passt" mit kleinen Luecken ist nicht endgueltig: die spaetere AB zaehlt', async () => {
  const b = betrieb(EINST_KLEIN);
  b.ab('0101', '2026-11-01', [ware(8)]);
  b.rechnung('700002', '2026-11-05', [['0101', [ware(1)]]]);
  await b.lauf('2026-11-06');
  b.rechnung('700001', '2026-11-10', [['0101', [ware(4)]], ['0102', [ware(1, 29)]]]);
  await b.lauf('2026-11-11');
  assert.deepEqual([b.e('700001').ergebnis, b.e('700001').ungeprueft.length], ['passt', 1]);
  b.ab('0102', '2026-11-09', [ware(1, 9)]);
  await b.lauf('2026-11-18');
  assert.deepEqual([b.e('700001').ergebnis, kurz(b.e('700001')), b.mails.length], ['abweichung', [['preis', 9, 29, 20]], 1]);
});

test('Tippfehler im Muster: der Lauf sagt es, Geprueftes und der Beginn bleiben stehen, nach der Reparatur meldet sich die Zwischenzeit', async () => {
  const b = betrieb();
  b.ab('0101', '2026-11-01', [ware(8)]);
  b.rechnung('700001', '2026-11-05', [['0101', [ware(1)]], ['0104', [ware(9)]]]);
  await b.lauf('2026-11-06');
  const beginn = b.ablage().vorgangSeit;
  const vorher = b.e('700001');
  b.einstellung({ warenlieferanten: { 'rechnung-a.example': { ab: 'lieferant-a.example', vorgang: { ...VORGANG, ab: 'KD777/(' } } } });
  b.rechnung('700002', '2026-11-10', [['0101', [ware(4, 13)]]]);
  const r = await b.lauf('2026-11-11');
  assert.match(r.vorgangHinweis, /vorgang\.ab in der privaten Einstellung/);
  assert.deepEqual([b.ablage().vorgangSeit, b.e('700001')], [beginn, vorher]);
  b.einstellung(EINST);
  assert.equal((await b.lauf('2026-11-13')).vorgangHinweis, undefined);
  assert.deepEqual([b.mails.length, b.ablage().vorgangSeit], [1, beginn]);
});

test('Beginn bei falsch gehender Uhr: nachgehend keine Mails ueber alte Rechnungen, vorgehend oder unlesbar nicht stumm', async () => {
  const teuer = [['0101', [ware(4, 13)]]];
  const neu = () => { const b = betrieb(); b.ab('0101', '2026-11-01', [ware(8)]); b.rechnung('700001', '2026-11-10', teuer); return b; };
  // Die Uhr steht einen Tag vor der Rechnung.
  const nach = neu();
  assert.match((await nach.lauf('2026-11-08')).vorgangHinweis, /Uhr des Rechners geht nach/);
  assert.deepEqual([nach.mails.length, nach.ablage().vorgangSeit], [0, {}]);
  assert.equal((await nach.lauf('2026-11-12')).vorgangHinweis, undefined);
  assert.deepEqual([nach.mails.length, nach.ablage().vorgangSeit['rechnung-a.example']], [0, '2026-11-12T09:00:00.000Z']);
  for (const seit of ['2027-11-12T09:00:00.000Z', 'Unsinn']) {
    const b = neu();
    b.schreibe({ rechnungen: {}, laeufe: [], vorgangSeit: { 'rechnung-a.example': seit } });
    await b.lauf('2026-11-12');
    assert.equal(b.mails.length, 0, `${seit}: alte Rechnung`);
    b.rechnung('700003', '2026-11-13', [['0101', [ware(1, 14)]]]);
    await b.lauf('2026-11-14');
    assert.deepEqual(b.mails.map(m => /700003/.test(m.betreff)), [true], seit);
  }
});

test('Nach dem Einschalten prueft ein Lauf auch schon gespeicherte Rechnungen einmal je Vorgang und behaelt die Meldung', async () => {
  const b = betrieb({ warenlieferanten: { 'rechnung-a.example': null } });
  b.ab('0101', '2026-10-01', [ware(8)]);
  b.rechnung('700001', '2026-11-01', [['0101', [ware(8)]]]);
  b.rechnung('700002', '2026-11-02', [['0101', [ware(8)]]]);
  await b.lauf('2026-11-03');
  assert.equal(b.e('700001').ergebnis, 'nicht_pruefbar');
  b.einstellung(EINST);
  const r = await b.lauf('2026-11-28');
  assert.deepEqual([r.geprueft, r.passt, r.abweichung, b.mails.length], [2, 1, 1, 0]);
  assert.deepEqual(b.e('700002').abweichungen.map(a => [a.art, a.frueher]), [['doppelt', ['700001']]]);
  assert.equal((await b.lauf('2026-11-28')).faellig, 0);
});

test('Wochenzeile: eine kurz nach dem letzten Lauf eingegangene Rechnung ist nach ihrer Pruefung eine Woche lang zu sehen', () => {
  const jetzt = new Date('2026-12-30T12:00:00Z');
  const rechnungen = { a: { schluessel: 'a', nummer: '900111', eingang: '2026-12-18T12:00:00Z', geprueftAm: '2026-12-30T10:00:00Z', ergebnis: 'nicht_verglichen', ungeprueft: [{ vorgang: '1', netto: 5 }], abweichungen: [] } };
  assert.equal(rechnungsStand({ rechnungen }, { jetzt }).woche.nichtVerglichen.length, 1);
});

test('Nachpruefen haengt nicht am Abstand der Laeufe: nach dem letzten moeglichen AB-Tag folgt immer noch ein Lauf, dann ist Schluss', async () => {
  // Laeufe in Wochenschritten bzw. mit 9 und 20 Tagen Abstand; die AB kommt jeweils nach dem vorletzten Lauf.
  for (const [ersterLauf, abTag, naechster] of [['2026-12-15', '2026-12-16', '2026-12-22'], ['2026-12-10', '2026-12-11', '2026-12-19'], ['2026-12-11', '2026-12-18', '2026-12-31'], ['2026-12-11', '2026-12-18', '2027-01-08']]) {
    // teilweise mit Abweichung - und ganz ohne AB ("nicht pruefbar"): beides muss die 400 melden.
    for (const kopf of [[['0101', [ware(4, 13)]]], []]) {
      const b = betrieb();
      b.ab('0101', '2026-11-01', [ware(8)]);
      b.rechnung('700002', '2026-12-01', [['0101', [ware(1)]]]);
      await b.lauf('2026-12-02');
      b.rechnung('700001', '2026-12-04', [...kopf, ['0104', [ware(50, 20)]]]);
      await b.lauf('2026-12-08');
      await b.lauf(ersterLauf);
      b.ab('0104', abTag, [ware(50, 12)]);
      b.rechnung('700003', '2027-01-02', [['0101', [ware(1)]]]);
      await b.lauf(naechster);
      const fall = `${abTag} -> ${naechster}, ${kopf.length ? 'teilweise' : 'ohne AB'}`;
      assert.ok(b.e('700001').abweichungen.some(a => a.differenz === 400), fall);
      assert.match(b.mails.at(-1).text, /Vorgang 104.*400,00 € mehr/, fall);
    }
  }
  // Nie eine AB: der Lauf nach der Frist ist der letzte.
  const b = betrieb();
  b.ab('0101', '2026-11-01', [ware(8)]);
  b.rechnung('700001', '2026-12-04', [['0104', [ware(50, 20)]]]);
  const faellig = [];
  for (const tag of ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26', '2026-12-31']) faellig.push((await b.lauf(tag)).faellig);
  assert.deepEqual(faellig, [1, 1, 1, 1, 0]);
});

test('Nachtragsmail kommt auch, wenn die Rechnung beim naechsten Lauf schon aelter als 30 Tage ist', async () => {
  const b = betrieb();
  b.ab('0101', '2026-11-01', [ware(8)]);
  b.rechnung('700002', '2026-12-01', [['0101', [ware(1)]]]);
  await b.lauf('2026-12-02');
  b.rechnung('700001', '2026-12-04', [['0101', [ware(4, 13)]], ['0104', [ware(50, 20)]]]);
  await b.lauf('2026-12-11');
  b.ab('0104', '2026-12-16', [ware(50, 12)]);
  b.rechnung('700003', '2027-01-02', [['0101', [ware(1)]]]);
  await b.lauf('2027-01-08');
  assert.deepEqual(b.mails.map(m => /^Nachtrag/.test(m.betreff)), [false, true]);
});

test('Wochenzeile: "offen" ist genau die Zahl der sichtbaren Zeilen', () => {
  const jetzt = new Date('2026-12-30T12:00:00Z');
  const vor = tage => new Date(jetzt.getTime() - tage * 86400000).toISOString();
  const e = (schluessel, eingang, geprueft, ergebnis) => [schluessel, { schluessel, nummer: schluessel, anbieter: 'Lieferant A', eingang: vor(eingang), geprueftAm: vor(geprueft), ergebnis, grund: 'x', abweichungen: [] }];
  const stand = (...liste) => rechnungsStand({ rechnungen: Object.fromEntries(liste), laeufe: [{ am: vor(1) }] }, { jetzt, gesehen: { 'rechnung:weg': {} } });
  // Vor zwei Tagen geprueft, aber aus der Liste der letzten 14 Tage schon heraus: nicht offen, kein Warnton.
  const leer = stand(e('a', 16, 2, 'nicht_pruefbar'), e('weg', 3, 2, 'nicht_pruefbar'));
  assert.deepEqual(wochenZeile(leer, { jetzt }), { ton: '', text: 'Rechnungsprüfung, letzte 7 Tage: 2 geprüft · 0 passt · 0 offen' });
  assert.deepEqual([leer.nichtPruefbar, leer.abweichungen], [[], []]);
  const voll = stand(e('b', 3, 2, 'nicht_pruefbar'), e('c', 12, 9, 'nicht_pruefbar'), e('d', 40, 35, 'abweichung'));
  assert.equal(voll.woche.offen, voll.nichtPruefbar.length + voll.abweichungen.length);
  assert.deepEqual(wochenZeile(voll, { jetzt }), { ton: 'warn', text: 'Rechnungsprüfung, letzte 7 Tage: 1 geprüft · 0 passt · 3 offen (2 davon älter)' });
});

test('Eine erst nach der Rechnung gekommene AB ist in der Wochenzeile vermerkt', async () => {
  const b = betrieb();
  b.ab('0101', '2026-11-14', [ware(8)]);
  b.rechnung('700001', '2026-11-10', [['0101', [ware(8)]]]);
  await b.lauf('2026-11-18');
  assert.deepEqual([b.e('700001').ergebnis, b.e('700001').spaeteAb], ['passt', ['101']]);
  const jetzt = new Date('2026-11-18T10:00:00Z');
  assert.match(wochenZeile(rechnungsStand(b.ablage(), { jetzt }), { jetzt }).text, /AB kam erst nach der Rechnung: Rechnung 700001 \(1 Vorgang\)$/);
});
