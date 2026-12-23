// Rechnungspruefer: Zuordnung ueber Vorgangsnummern (Sammelrechnung von Lieferant A), Gutschriften an der Rechnung
// und Satzpruefung beim Kettler. Alle Belege, Nummern, Namen und Preise sind erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  positionenAusText, pruefeRechnung, vorgaengeIn, warenlieferant, abNachVorgang, rechnungenZurGutschrift,
  pruefeSatz, kettlerEinstellung, KETTEL_SOLLSATZ_STANDARD, leseErgebnisse, ergebnissePfad, einstellungenPfad,
} from '../lib/rechnungspruefung.mjs';
import { rechnungenPruefen } from '../scripts/rechnungen-pruefen.mjs';
import { rechnungsStand, rechnungTodos, abweichungText, lieferantEntwurf, ohneBetraege } from '../../docs/ai-dashboard/lib/rechnungspruefung.mjs';

const VORGANG = { rechnung: 'VORGANG:\\s*(\\d{3,})', ab: 'KD777/(\\d{3,})' };
const EINST = { warenlieferanten: { 'rechnung-a.example': { ab: 'lieferant-a.example', vorgang: VORGANG } } };
const vorgang = warenlieferant(EINST, 'rechnung-a.example').vorgang;

// Sammelrechnung ueber zwei Vorgaenge; jede Position steht mit Betrag im Kopf und wird am Ende wiederholt.
const sammelrechnung = ({ preis = '12,00', betrag = '96,00', warenwert = '120,00' } = {}) => `  Musterhandel Boden GmbH - Teststrasse 1 - 00000 Teststadt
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
  Pos. 91000*                  St      18,00                 18,00 EUR
  Mindermengenzuschlag Test
  Mindermengenzuschlag Test
                               St      18,00                 18,00 EUR
  -----------------------------------------------------------------
  Ihre Auftragsnummer: MUSTERBESTELLUNG TEST
  Tour: GLS                         VORGANG:  0102
  Pos. 00500*               2  St       3,00                  6,00 EUR
  Handmuster Testfarbe
  Handmuster Testfarbe
                            2  St       3,00                  6,00 EUR
                                       Warenwert     :      ${warenwert} EUR
                                       19,00 % MwSt. :       22,80 EUR`;

const AB_101 = `  Testkunde GmbH                        ** AUFTRAGSBESTÄTIGUNG **
                                        VORGANG:  KD777/0101
  Ihre Auftragsnummer: #9001
  Bezeichnung             Einheit   Preis                 Betrag
  Pos. 00500
  Testvelours Sand 400 cm
                          8,00  m2      12,00                 96,00 EUR
  Pos. 91000*
  Mindermengenzuschlag Test
                               St      18,00                 18,00 EUR
  Pos. 95000
  Lademittelrückgabe:
                                         Warenwert     :      114,00 EUR`;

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
    [['101', '101/500', null, 8, 96], ['101', '101/91000', 'mindermenge', null, 18], ['102', '102/500', null, 2, 6]]);
  // AB: Betrag unter dem Positionskopf, Position ohne Betrag (Lademittel) faellt weg.
  const a = positionenAusText(AB_101);
  assert.equal(a.probe, true, a.grund);
  assert.deepEqual(a.positionen.map(p => p.kennungen.zeile[0]), ['101/500', '101/91000']);
  assert.equal(positionenAusText(LIEFERSCHEIN_101).probe, false, 'ohne Preise nicht lesbar');
  // Fehlt eine Position in der Summe, ist der Beleg nicht lesbar.
  assert.equal(positionenAusText(sammelrechnung({ warenwert: '130,00' })).probe, false);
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
  assert.deepEqual(gut.vorgaenge, ['101', '102']);
  assert.deepEqual(gut.abIds, ['a1', 'a2']);

  const teuer = pruefeRechnung({ text: sammelrechnung({ preis: '12,50', betrag: '100,00', warenwert: '124,00' }) }, abs, { vorgang });
  assert.equal(teuer.ergebnis, 'abweichung');
  assert.deepEqual(teuer.abweichungen.map(a => [a.vorgang, a.art, a.ab, a.rechnung, a.differenz]), [['101', 'preis', 12, 12.5, 4]]);

  const ohne102 = pruefeRechnung({ text: sammelrechnung() }, [abs[0]], { vorgang });
  assert.equal(ohne102.ergebnis, 'nicht_pruefbar');
  assert.match(ohne102.grund, /1 von 2 Vorgängen ohne AB \(z\. B\. 102\)/);
  assert.deepEqual(ohne102.vorgaengePasst, ['101'], 'der Vorgang mit AB ist geprueft');
  // Eine belegte Abweichung bleibt sichtbar, auch wenn ein anderer Vorgang keine AB hat.
  const teilweise = pruefeRechnung({ text: sammelrechnung({ preis: '12,50', betrag: '100,00', warenwert: '124,00' }) }, [abs[0]], { vorgang });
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

const KETTLER_RECHNUNG = (satz = '3,45', betrag = '345,00') => `TESTKETTLER GmbH
Rechnung   Nr. RE-0001
Arbeiten von 01.11.2026 - 30.11.2026
   Tebo Ketteln bis 6 m² größe          100,00   lfdm   ${satz}    ${betrag}   EUR
   Kettelleiste bis 7 cm höhe            20,00   lfdm   2,95     59,00   EUR
Betrag netto                                                   404,00   EUR`;

test('pruefeSatz: Kettelzeilen gegen den Sollsatz, Kettelleisten zaehlen nicht, ohne Kettelzeile nichts zu pruefen', () => {
  const k = kettlerEinstellung({ kettler: { absender: 'kettler@example.test' } });
  assert.equal(k.sollJeLfm, KETTEL_SOLLSATZ_STANDARD);
  assert.equal(KETTEL_SOLLSATZ_STANDARD, 2.49);
  const e = pruefeSatz(KETTLER_RECHNUNG(), { sollJeEinheit: k.sollJeLfm, zeile: k.zeile });
  assert.equal(e.ergebnis, 'abweichung');
  assert.deepEqual(e.abweichungen.map(a => [a.art, a.ab, a.rechnung, a.menge, a.differenz]), [['satz', 2.49, 3.45, 100, 96]]);
  assert.equal(e.quelle, 'satz');
  assert.equal(pruefeSatz(KETTLER_RECHNUNG('2,49', '249,00'), { sollJeEinheit: 2.49, zeile: k.zeile }).ergebnis, 'passt');
  assert.equal(pruefeSatz('Kettelleiste bis 7 cm  20,00 lfdm 2,95 59,00 EUR', { sollJeEinheit: 2.49, zeile: k.zeile }), null);
  assert.equal(pruefeSatz('Tebo Ketteln bis 6 m² größe   lfdm   EUR', { sollJeEinheit: 2.49, zeile: k.zeile }).ergebnis, 'nicht_pruefbar');
  // Eigener Satz und eigenes Muster aus der Einstellung; ohne Absender ist die Pruefung aus.
  assert.equal(kettlerEinstellung({ kettler: { absender: 'k@example.test', sollJeLfm: 3 } }).sollJeLfm, 3);
  assert.equal(kettlerEinstellung({}), null);
  assert.equal(kettlerEinstellung({ kettler: { sollJeLfm: 2 } }), null);
});

test('Control Center: Satzabweichung, Gutschrift-Hinweis, ohne Betraege keine Gutschriftsumme', () => {
  assert.match(abweichungText({ position: 'Tebo Ketteln', art: 'satz', ab: 2.49, rechnung: 3.45, differenz: 96 }, { mitBetraegen: true }), /3,45 € je Meter berechnet, vereinbart 2,49 € – 96,00 € mehr/);
  assert.match(abweichungText({ position: 'Tebo Ketteln', art: 'satz' }), /höherer Satz als vereinbart/);
  const e = { schluessel: 'k1', anbieter: 'Kettler', nummer: 'RE-0001', eingang: '2026-12-01T08:00:00Z', ergebnis: 'abweichung', quelle: 'satz', brutto: 480.76,
    abweichungen: [{ position: 'Tebo Ketteln', art: 'satz', ab: 2.49, rechnung: 3.45, menge: 100, differenz: 96 }],
    gutschriften: [{ schluessel: 'g1', nummer: 'GS-1', brutto: 20 }] };
  const stand = rechnungsStand({ rechnungen: { k1: e } }, { jetzt: new Date('2026-12-02T08:00:00Z'), mitBetraegen: true });
  const [todo] = rechnungTodos(stand, { jetzt: new Date('2026-12-02T08:00:00Z') });
  assert.equal(todo.titel, 'Rechnung RE-0001 von Kettler weicht vom vereinbarten Satz ab');
  assert.match(todo.kontext, /Gutschrift GS-1 \(20,00 € brutto\) liegt vor/);
  assert.match(lieferantEntwurf(e).text, /vom vereinbarten Preis ab/);
  assert.deepEqual(ohneBetraege(e).gutschriften, [{ schluessel: 'g1', nummer: 'GS-1' }]);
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

  // Neue Einstellung (Vorschlag im Bericht): Vorgangszuordnung und Kettler mit Standard-Sollsatz; Mail-Schalter an.
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ ...EINST, kettler: { absender: 'kettler@example.test' }, mailAnVerkauf: true, verkaufAn: 'verkauf@example.test' }));
  fs.mkdirSync(path.join(dir, 'nachfassen'));
  fs.writeFileSync(path.join(dir, 'nachfassen', 'postfach.json'), JSON.stringify({ host: 'smtp.example.test', port: 465, benutzer: 'x', passwort: 'test', absender: 'laden@example.test' }), { mode: 0o600 });
  const neu = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  assert.deepEqual([neu.geprueft, neu.passt, neu.abweichung, neu.gutschriften], [2, 1, 1, 1]);
  assert.deepEqual([...new Set(geholt)].sort(), ['a1', 'a2'], 'nur die ABs der Vorgaenge auf der Rechnung');
  const e = Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen);
  const r = e.find(x => x.anbieterSchluessel === 'rechnung-a.example');
  assert.deepEqual([r.ergebnis, r.vorgaenge, r.gutschriften.map(g => g.nummer)], ['passt', ['101', '102'], ['900555']]);
  const k = e.find(x => x.anbieterSchluessel === 'kettler@example.test');
  assert.deepEqual([k.ergebnis, k.quelle, k.abweichungen[0].differenz], ['abweichung', 'satz', 96]);
  assert.equal(gesendet.length, 0, 'Satzabweichung geht nicht per Mail');

  // Gutschrift haengt nur einmal.
  await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  const r2 = Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen).find(x => x.anbieterSchluessel === 'rechnung-a.example');
  assert.equal(r2.gutschriften.length, 1);
});
