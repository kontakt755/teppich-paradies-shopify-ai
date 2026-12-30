// Rechnungspruefer (Benutzer 24.11.2026, w-414). Belege, Nummern und Preise erfunden; der Aufbau der Zeilen
// folgt typischen Lieferanten-PDFs (Menge mit Einheit, verdrehte Spalten, Prozentzuschlag in eigener Zeile).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  zeileLesen, positionenAusText, positionenAusXml, abNummern, nummerImText, abFuerRechnung, vergleichen, pruefeRechnung,
  leseErgebnisse, ergebnissePfad, einstellungenPfad,
} from '../lib/rechnungspruefung.mjs';
import { rechnungenPruefen } from '../scripts/rechnungen-pruefen.mjs';
import { rechnungsStand, rechnungTodos, rechnungLadenZeilen, wochenZeile, rechnungMail, lieferantEntwurf } from '../../docs/ai-dashboard/lib/rechnungspruefung.mjs';
import { setzeTelefonisch } from '../lib/laden.mjs';

const AB = `Auftragsbestätigung Nr. 7700123
Pos  Artikel        Bezeichnung                Menge        Preis     Betrag
1    4000000000017  Testvelours Sand 400 cm    20,00 m²     10,00     200,00
     Rohstoffzuschlag   5,00 %                                           10,00
2    4000000000024  Testkleber 10 kg           2 Stk        15,50      31,00
     Fracht pauschal                                                     12,90
Summe Positionen netto                                                  253,90`;

const rechnung = ({ preis1 = '10,50', betrag1 = '210,00', menge1 = '20,00', extra = '', summe = '253,90' } = {}) => `Rechnung 5500999
Auftrag: 7 700 123 vom 01.11.2026
Pos  Artikel        Bezeichnung                Menge        Preis     Betrag
1    4000000000017  Testvelours Sand 400 cm    ${menge1} m²     ${preis1}     ${betrag1}
2    4000000000024  Testkleber 10 kg           2 Stk        15,50      31,00
     Fracht pauschal                                                     12,90
${extra}Summe Positionen                                                        ${summe}
Umsatzsteuer 19,00 % ${summe}`;

test('zeileLesen: Menge x Preis = Betrag, Einheit entscheidet bei Verwechslung, verdrehte Spalten', () => {
  assert.deepEqual(zeileLesen('1  4711  Testware  20,00 m²  10,00  200,00'), { menge: 20, preis: 10, betrag: 200 });
  // Preis vor Menge: "1,00 stk" ist die Menge, nicht der Preis.
  assert.deepEqual(zeileLesen('10  TEST-1  34,50  1,00  stk  47/2026  34,50  EUR'), { menge: 1, preis: 34.50, betrag: 34.50 });
  // Betrag zuerst, Menge ohne Einheit (zusammengeklebte Spalten im PDF-Text).
  assert.deepEqual(zeileLesen('1   94,00  EUR2   6600000000001 / 12345Stk47,00 EUR'), { menge: 2, preis: 47, betrag: 94 });
  // Gerundeter Einzelpreis: 127,55 x 6,95 = 886,47, gedruckt 886,45 - zaehlt noch.
  assert.equal(zeileLesen('127,55 m²  6,95  886,45').betrag, 886.45);
  assert.equal(zeileLesen('Umsatzsteuer 19,00 % 200,00 38,00'), null, 'Steuer ist keine Position');
  assert.deepEqual(zeileLesen('Rohstoffaufschlag 8,75 % 157,20 13,76'), { prozent: 8.75, basis: 157.2, betrag: 13.76 });
  assert.deepEqual(zeileLesen('Rohstoffzuschlag %  11,00 %  62,60'), { prozent: 11, betrag: 62.6, basisFehlt: true });
  assert.deepEqual(zeileLesen('GLS Frachtkosten standard  16,00  EUR'), { betrag: 16, fest: true });
  assert.equal(zeileLesen('Lieferung frei Haus ab Werk'), null);
});

test('positionenAusText: Rechenprobe gegen die gedruckte Summe, Prozentzuschlag in den Effektivpreis', () => {
  const ab = positionenAusText(AB);
  assert.equal(ab.probe, true);
  const ware = ab.positionen.filter(p => !p.art);
  assert.equal(ware.length, 2);
  assert.equal(ware[0].betrag, 210, 'Rohstoffzuschlag gehoert zur Position');
  assert.equal(ware[0].text, 'Testvelours Sand 400 cm', 'ohne Positions- und EAN-Nummer');
  assert.deepEqual(ab.positionen.filter(p => p.art).map(p => [p.art, p.betrag]), [['fracht', 12.9]]);
  // Eine Zeile unlesbar (Betrag fehlt): die Summe stimmt nicht mehr - nicht pruefbar statt halber Zahlen.
  const kaputt = positionenAusText(AB.replace('2 Stk        15,50      31,00', '2 Stk        15,50'));
  assert.equal(kaputt.probe, false);
  assert.match(kaputt.grund, /steht nicht auf dem Beleg/);
  assert.equal(positionenAusText('Sehr geehrte Damen und Herren').probe, false);
  // Ohne gedruckte Summe reicht der Bruttobetrag aus dem Archiv (19 %).
  const ohneSumme = positionenAusText('1 4711 Testware 2 Stk 50,00 100,00', { brutto: 119 });
  assert.equal(ohneSumme.probe, true);
});

const CII = (zeilen, summe) => `<?xml version="1.0"?><rsm:CrossIndustryInvoice xmlns:rsm="x" xmlns:ram="y">
${zeilen.map(([id, name, menge, preis, betrag]) => `<ram:IncludedSupplyChainTradeLineItem><ram:SpecifiedTradeProduct><ram:SellerAssignedID>${id}</ram:SellerAssignedID><ram:Name>${name}</ram:Name></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${preis}</ram:ChargeAmount><ram:BasisQuantity unitCode="MTK">1</ram:BasisQuantity></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="MTK">${menge}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${betrag}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`).join('\n')}
<ram:ApplicableHeaderTradeSettlement><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${summe}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement>
<ram:IncludedNote><ram:Content>Auftrag: 7700123</ram:Content></ram:IncludedNote></rsm:CrossIndustryInvoice>`;

test('positionenAusXml: factur-x-Zeilen ohne KI, Rechenprobe gegen die Belegsumme', () => {
  const x = positionenAusXml(CII([['4000000000017', 'Testvelours Sand 400 cm', '20.00', '10.50', '210.00'], ['999', 'Lieferpauschale', '1', '12.90', '12.90']], '222.90'));
  assert.equal(x.probe, true);
  assert.deepEqual(x.positionen.map(p => [p.art, p.menge, p.betrag]), [[null, 20, 210], ['fracht', 1, 12.9]]);
  assert.equal(positionenAusXml(CII([['1', 'Ware', '2', '5', '10']], '99.00')).probe, false, 'Summe passt nicht');
  assert.equal(positionenAusXml('<Invoice/>'), null, 'UBL laeuft ueber den PDF-Text');
});

test('Zuordnung: nur ueber die Auftragsnummer des Lieferanten; juengste AB gilt; Nummer nur im Betreff zaehlt nicht', () => {
  assert.equal(nummerImText('7700123', 'Auftrag: 7 700 123/10'), true);
  assert.equal(nummerImText('100-1004712', 'zu 100 - 1004712 Pos.: 2'), true);
  assert.equal(nummerImText('9353278', 'Orderno: 09353278'), true, 'fuehrende Nullen');
  assert.equal(nummerImText('7700123', 'Kunde 77001234'), false, 'keine Teilnummer');
  assert.deepEqual(abNummern({ belegnummer: '7700123', anhaenge: ['AB 7700123.pdf'], texte: [AB] }), ['7700123']);
  // "Re: Auftragsbestaetigung 7700123" mit einem anderen PDF: die Nummer aus dem Betreff gehoert nicht dazu.
  assert.deepEqual(abNummern({ belegnummer: '7700123', anhaenge: ['8800999.PDF'], texte: ['Angebot 8800999\nSumme 10,00'] }), ['8800999']);
  const abs = [
    { id: 'alt', datum: '2026-11-01T08:00:00Z', nummern: ['7700123'] },
    { id: 'neu', datum: '2026-11-02T08:00:00Z', nummern: ['7700123'] },
    { id: 'fremd', datum: '2026-11-02T08:00:00Z', nummern: ['7700555'] },
  ];
  assert.deepEqual(abFuerRechnung('Auftrag 7700123', abs).map(a => a.id), ['neu'], 'geaenderte AB');
  assert.deepEqual(abFuerRechnung('Auftrag 7700123, Auftrag 7700555', abs).map(a => a.id).sort(), ['fremd', 'neu'], 'Sammelrechnung');
  assert.deepEqual(abFuerRechnung('Auftrag 1234567', abs), []);
});

const abListe = [{ id: 'ab1', datum: '2026-11-01T08:00:00Z', nummern: ['7700123'], texte: [AB] }];

test('pruefeRechnung: passt', () => {
  const e = pruefeRechnung({ text: rechnung() }, abListe);
  assert.equal(e.ergebnis, 'passt', e.grund);
  assert.deepEqual(e.abIds, ['ab1']);
  assert.equal(e.quelle, 'pdf-text');
  // Teillieferung (weniger Menge) ist keine Abweichung.
  assert.equal(pruefeRechnung({ text: rechnung({ menge1: '10,00', betrag1: '105,00', summe: '148,90' }) }, abListe).ergebnis, 'passt');
});

test('pruefeRechnung: Abweichung mit Position, AB-Wert, Rechnungswert und Differenz in Euro', () => {
  const preis = pruefeRechnung({ text: rechnung({ preis1: '11,00', betrag1: '220,00', summe: '263,90' }) }, abListe);
  assert.equal(preis.ergebnis, 'abweichung');
  assert.deepEqual(preis.abweichungen, [{ position: 'Testvelours Sand 400 cm', art: 'preis', ab: 10.5, rechnung: 11, differenz: 10, menge: 20 }]);
  const menge = pruefeRechnung({ text: rechnung({ menge1: '22,00', betrag1: '231,00', summe: '274,90' }) }, abListe);
  assert.deepEqual(menge.abweichungen.map(a => [a.art, a.ab, a.rechnung, a.differenz]), [['menge', 20, 22, 21]]);
  // Zuschlag, den die AB nicht kennt; Fracht kennt sie und bleibt still.
  const zuschlag = pruefeRechnung({ text: rechnung({ extra: '     Mindermengenzuschlag                                                18,00\n', summe: '271,90' }) }, abListe);
  assert.deepEqual(zuschlag.abweichungen.map(a => [a.art, a.ab, a.rechnung, a.differenz]), [['zuschlag', null, 18, 18]]);
  // factur-x: gleiche Pruefung, Quelle xml.
  const xml = pruefeRechnung({ xml: CII([['4000000000017', 'Testvelours Sand 400 cm', '20.00', '11.00', '220.00']], '220.00') }, abListe);
  assert.equal(xml.ergebnis, 'abweichung');
  assert.equal(xml.quelle, 'xml');
  assert.equal(xml.abweichungen[0].differenz, 10);
});

test('pruefeRechnung: nicht pruefbar - keine AB, Rechnung nicht lesbar, Position in keiner AB', () => {
  assert.deepEqual(pruefeRechnung({ text: rechnung().replace('7 700 123', '9 999 999') }, abListe).grund, 'keine AB gefunden');
  const unlesbar = pruefeRechnung({ text: rechnung({ summe: '999,99' }) }, abListe);
  assert.equal(unlesbar.ergebnis, 'nicht_pruefbar');
  assert.match(unlesbar.grund, /Rechnung nicht sicher lesbar/);
  const fremd = pruefeRechnung({ text: rechnung({ extra: '3    4000000000099  Fremdware Grau            1 Stk       40,00      40,00\n', summe: '293,90' }) }, abListe);
  assert.equal(fremd.ergebnis, 'nicht_pruefbar');
  assert.match(fremd.grund, /in keiner gefundenen AB/);
  assert.match(pruefeRechnung({ text: rechnung() }, [{ ...abListe[0], texte: ['Bitte beachten Sie unsere AGB'] }]).grund, /AB nicht sicher lesbar/);
});

test('vergleichen: fehlt ein Rabatt der AB auf der Rechnung, ist das eine Abweichung', () => {
  const ab = [{ art: null, menge: 10, betrag: 100, text: 'Ware', kennungen: { zeile: ['4711'], danach: [], davor: [] } }, { art: 'rabatt', prozent: 5, betrag: -5, text: 'Rabatt 5 %' }];
  const r = [{ art: null, menge: 10, betrag: 100, text: 'Ware', kennungen: { zeile: ['4711'], danach: [], davor: [] } }];
  assert.deepEqual(vergleichen(r, ab).abweichungen, [{ position: 'Rabatt 5 %', art: 'rabatt', ab: 5, rechnung: null, differenz: 5 }]);
});

const ERG = {
  laeufe: [{ am: '2026-11-20T09:00:00Z' }],
  rechnungen: {
    a: { schluessel: 'aaaa', anbieter: 'Lieferant X', nummer: 'R-1', eingang: '2026-11-19T08:00:00Z', ergebnis: 'abweichung', brutto: 300, abweichungen: [{ position: 'Testvelours', art: 'preis', ab: 10.5, rechnung: 11, differenz: 10 }] },
    b: { schluessel: 'bbbb', anbieter: 'Lieferant X', nummer: 'R-2', eingang: '2026-11-19T08:00:00Z', ergebnis: 'passt', abweichungen: [] },
    c: { schluessel: 'cccc', anbieter: 'Lieferant Y', nummer: 'R-3', eingang: '2026-11-18T08:00:00Z', ergebnis: 'nicht_pruefbar', grund: 'keine AB gefunden', abweichungen: [] },
    d: { schluessel: 'dddd', anbieter: 'Lieferant Y', nummer: 'R-0', eingang: '2026-10-01T08:00:00Z', ergebnis: 'nicht_pruefbar', grund: 'alt', abweichungen: [] },
  },
};
const jetzt = new Date('2026-11-21T10:00:00Z');

test('Control Center: Wochenzeile, rote Zeilen ohne Einkaufspreise, Entwurf nur mit Betraegen', () => {
  const s = rechnungsStand(ERG, { jetzt });
  assert.deepEqual(s.woche, { geprueft: 3, passt: 1, offen: 2 });
  assert.equal(s.abweichungen[0].abweichungen[0].ab, undefined, 'ohne Betraege');
  assert.equal(s.abweichungen[0].brutto, undefined);
  assert.equal(s.abweichungen[0].entwurf, undefined);
  assert.deepEqual(s.nichtPruefbar.map(e => e.schluessel), ['cccc'], 'aeltere als 14 Tage stehen nicht mehr da');
  assert.equal(wochenZeile(s, { jetzt }).text, 'Rechnungsprüfung, letzte 7 Tage: 3 geprüft · 1 passt · 2 offen');
  const gesehen = rechnungsStand(ERG, { jetzt, gesehen: { 'rechnung:aaaa': {} } });
  assert.equal(gesehen.abweichungen.length, 0, '"Erledigt" im Laden nimmt sie heraus');
  const laden = rechnungLadenZeilen(s, { jetzt });
  assert.equal(laden[0].schluessel, 'rechnung:aaaa');
  assert.equal(laden[0].rot, true);
  assert.equal(laden[0].ton, 'crit', 'Plakette nach Frist einer Laden-Aufgabe: nach 2 Tagen rot');
  assert.equal(rechnungLadenZeilen(s, { jetzt: new Date('2026-11-19T12:00:00Z') })[0].ton, '', 'frisch: Zeile rot, Plakette noch nicht');
  assert.doesNotMatch(laden[0].hinweis, /€/, 'ohne mitBetraegen keine Betraege');
  assert.match(rechnungLadenZeilen(rechnungsStand(ERG, { jetzt, mitBetraegen: true }), { jetzt })[0].hinweis, /zusammen 10,00 € zu viel/);
  const todos = rechnungTodos(s, { jetzt });
  assert.deepEqual(todos.map(t => [t.id, t.ton]), [['rechnung-aaaa', 'crit'], ['rechnungen-nicht-pruefbar', '']]);
  assert.equal(todos[0].knopf.href, '#/laden');
  const inhaber = rechnungTodos(rechnungsStand(ERG, { jetzt, mitBetraegen: true }), { jetzt });
  assert.equal(inhaber[0].knopf.vertreter, 'rechnung-aaaa');
  assert.match(inhaber[0].kontext, /10,00 € mehr/);
  assert.match(lieferantEntwurf(ERG.rechnungen.a).text, /Gutschrift über 10,00 € netto/);
  assert.match(rechnungMail(ERG.rechnungen.a).text, /Zusammen 10,00 € netto zu viel/, 'Mail an verkauf@ mit Betraegen (Benutzer 24.11.)');
  // Lebenszeichen: bleibt der Lauf aus, steht es auf Heute.
  const spaet = new Date('2026-12-05T10:00:00Z');
  assert.ok(rechnungTodos(rechnungsStand(ERG, { jetzt: spaet }), { jetzt: spaet }).some(t => t.id === 'rechnungen-lauf'));
  assert.match(wochenZeile({ letzterLauf: null }).text, /noch kein Lauf/);
  assert.deepEqual(rechnungTodos(null), []);
});

test('Laden-Ablage nimmt "rechnung:" an', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-laden-'));
  setzeTelefonisch(path.join(dir, 't.json'), { schluessel: 'rechnung:aaaa1111', jetzt });
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 't.json'), 'utf8'))['rechnung:aaaa1111']);
});

test('rechnungenPruefen: Warenrechnung aus dem Archiv, AB aus der Lieferbeleg-Ablage, Mail nur mit Schalter', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-lauf-'));
  const ordner = path.join(dir, 'belege-archiv', '2026', '11');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'r1.pdf'), 'r1');
  fs.writeFileSync(path.join(ordner, 'r2.pdf'), 'r2');
  const beleg = (datei, sha, anbieterSchluessel) => ({ datei, sha256: sha.repeat(16), rolle: 'rechnung', art: 'rechnung', format: 'pdf', anbieter: 'Lieferant X', anbieterSchluessel, datum: '2026-11-19T08:00:00Z', rechnungsnummer: 'R-1', brutto: null, mailId: 'm1' });
  fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege: [beleg('r1.pdf', 'a', 'lieferant-x.example'), beleg('r2.pdf', 'b', 'strom.example')] }));
  fs.mkdirSync(path.join(dir, 'lieferbelege'));
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: {
    ab1: { id: 'ab1', art: 'ab', domain: 'lieferant-x.example', von: 'ab@lieferant-x.example', datum: '2026-11-01T08:00:00Z', refs: { belegnummer: '7700123' }, anhaenge: ['7700123.pdf'] },
  }, absender: {}, geprueft: {}, laeufe: [] }));
  const texte = async offen => Object.fromEntries(offen.map(o => [o.id, [AB]]));
  const analyse = inhalt => ({ text: String(inhalt) === 'r1' ? rechnung({ preis1: '11,00', betrag1: '220,00', summe: '263,90' }) : 'Stromrechnung' });
  const gesendet = [];
  const senden = async (zugang, mail) => gesendet.push(mail);

  const probe = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', jetzt, analyse, texte, senden });
  assert.deepEqual([probe.geprueft, probe.abweichung], [1, 1], 'nur die Warenrechnung');
  assert.equal(fs.existsSync(ergebnissePfad(dir)), false, 'Probelauf schreibt nichts');

  await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  const e = Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen);
  assert.deepEqual(e.map(x => [x.ergebnis, x.abweichungen[0].differenz, x.gemeldetAm]), [['abweichung', 10, null]]);
  assert.equal(gesendet.length, 0, 'Schalter aus: keine Mail');
  const nochmal = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  assert.equal(nochmal.geprueft, 0, 'schon gepruefte Rechnungen bleiben');

  // Schalter an (Ja des Benutzers 24.11.): die schon gefundene Abweichung geht genau einmal an verkauf@, mit Betraegen.
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ mailAnVerkauf: true, verkaufAn: 'verkauf@example.test' }));
  fs.mkdirSync(path.join(dir, 'nachfassen'));
  fs.writeFileSync(path.join(dir, 'nachfassen', 'postfach.json'), JSON.stringify({ host: 'smtp.example.test', port: 465, benutzer: 'x', passwort: 'test', absender: 'laden@example.test' }), { mode: 0o600 });
  // Ein beschaedigtes Manifest eines anderen Monats haelt das Nachholen der Einkaufspreise an, nicht das Speichern.
  const alt = path.join(dir, 'belege-archiv', '2026', '09');
  fs.mkdirSync(alt, { recursive: true });
  fs.writeFileSync(path.join(alt, 'manifest.json'), JSON.stringify({ belege: {} }));
  const mitMail = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  assert.deepEqual([mitMail.geprueft, mitMail.gemeldet], [0, 1], 'nachgeholt, ohne neu zu pruefen');
  assert.deepEqual(gesendet[0].an, ['verkauf@example.test']);
  assert.match(gesendet[0].text, /10,00 €/);
  assert.ok(Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen)[0].gemeldetAm);
  assert.ok(mitMail.belegpreiseFehler, 'Fehler steht im Ergebnis');
  assert.ok(leseErgebnisse(ergebnissePfad(dir)).laeufe.at(-1).belegpreiseFehler, 'und im Laufprotokoll');
  fs.writeFileSync(path.join(alt, 'manifest.json'), 'null');
  const danach = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  assert.equal(danach.gemeldet, 0, 'nur einmal je Rechnung');
  assert.equal(gesendet.length, 1);
  assert.equal(danach.belegpreiseFehler, undefined, 'ein leeres Manifest stoert nicht');
});

// U03#1: scheitert eine Mail mitten in der Schleife, bleiben die schon gesendeten vermerkt und gehen nicht noch einmal raus.
test('rechnungenPruefen: SMTP-Fehler bei der zweiten Mail - erste bleibt vermerkt, Ergebnisse werden geschrieben', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-mailfehler-'));
  const ordner = path.join(dir, 'belege-archiv', '2026', '11');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'r1.pdf'), 'r1');
  fs.writeFileSync(path.join(ordner, 'r2.pdf'), 'r2');
  const beleg = (datei, sha, nr) => ({ datei, sha256: sha.repeat(64), rolle: 'rechnung', art: 'rechnung', format: 'pdf', anbieter: 'Lieferant X', anbieterSchluessel: 'lieferant-x.example', datum: '2026-11-19T08:00:00Z', rechnungsnummer: nr, brutto: null, mailId: 'm1' });
  fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege: [beleg('r1.pdf', 'a', 'R-1'), beleg('r2.pdf', 'b', 'R-2')] }));
  fs.mkdirSync(path.join(dir, 'lieferbelege'));
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: {
    ab1: { id: 'ab1', art: 'ab', domain: 'lieferant-x.example', von: 'ab@lieferant-x.example', datum: '2026-11-01T08:00:00Z', refs: { belegnummer: '7700123' }, anhaenge: ['7700123.pdf'] },
  }, absender: {}, geprueft: {}, laeufe: [] }));
  fs.mkdirSync(path.dirname(einstellungenPfad(dir)), { recursive: true });
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ mailAnVerkauf: true, verkaufAn: 'verkauf@example.test' }));
  fs.mkdirSync(path.join(dir, 'nachfassen'));
  fs.writeFileSync(path.join(dir, 'nachfassen', 'postfach.json'), JSON.stringify({ host: 'smtp.example.test', port: 465, benutzer: 'x', passwort: 'test', absender: 'laden@example.test' }), { mode: 0o600 });
  const texte = async offen => Object.fromEntries(offen.map(o => [o.id, [AB]]));
  const analyse = () => ({ text: rechnung({ preis1: '11,00', betrag1: '220,00', summe: '263,90' }) });
  const gesendet = [];
  let versuche = 0;
  const wackelig = async (zugang, mail) => { versuche += 1; if (versuche > 1) throw new Error('Zeitueberschreitung (Test)'); gesendet.push(mail); };

  const lauf = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden: wackelig });
  assert.deepEqual([lauf.geprueft, lauf.abweichung, lauf.gemeldet], [2, 2, 1]);
  assert.match(lauf.mailFehler, /Zeitueberschreitung/);
  assert.equal(versuche, 2, 'nach dem Fehler keine weiteren Versuche');
  const ablage = leseErgebnisse(ergebnissePfad(dir));
  assert.equal(Object.values(ablage.rechnungen).filter(x => x.gemeldetAm).length, 1, 'die gesendete Mail ist vermerkt');
  assert.match(ablage.laeufe.at(-1).mailFehler, /Zeitueberschreitung/);

  // Naechster Lauf mit funktionierendem Versand: nur die noch nicht gemeldete Abweichung geht raus.
  const senden = async (zugang, mail) => gesendet.push(mail);
  const danach = await rechnungenPruefen({ privatDir: dir, monat: '2026-11', schreiben: true, jetzt, analyse, texte, senden });
  assert.deepEqual([danach.geprueft, danach.gemeldet, danach.mailFehler], [0, 1, undefined]);
  assert.equal(gesendet.length, 2);
  assert.ok(Object.values(leseErgebnisse(ergebnissePfad(dir)).rechnungen).every(x => x.gemeldetAm));
});

test('Zuschlag laut AB-Hinweis zaehlt nicht als Ueberberechnung: keine Summe, Entwurf ohne Gutschrift (Review Runde 4)', () => {
  const e = { nummer: 'R1', anbieter: 'Test', abweichungen: [{ position: 'Ware', art: 'zuschlag-hinweis', ab: 100, rechnung: 104, differenz: 8, menge: 2 }] };
  assert.ok(!/zu viel/.test(rechnungMail(e).text), rechnungMail(e).text);
  const d = lieferantEntwurf(e).text;
  assert.ok(!/Gutschrift|8,00/.test(d), d);
  assert.ok(/Zuschlag/.test(d));
  const mit = { ...e, abweichungen: [...e.abweichungen, { position: 'Teuer', art: 'preis', ab: 1, rechnung: 2, differenz: 3, menge: 3 }] };
  assert.ok(/Zusammen 3,00 .* zu viel/.test(rechnungMail(mit).text));
});

// Zweiter Fehlalarm im Probebetrieb (11.12.2026, w-414): Rechnung mit Spalten "Preis, Menge, Betrag" und der Einheit
// hinter dem Betrag. Beide Lesarten gehen auf (Menge x Preis ist vertauschbar); die Reihenfolge Menge-Preis-Betrag
// las 8,95 als Menge und 30,10 als Preis und meldete 189,30 EUR zu viel, obwohl der Betrag 269,40 der AB entspricht.
const AB_PREIS_MENGE = `Auftragsbestätigung Nr. 7700456
Pos  Artikel          Bezeichnung               Menge        Preis     Betrag
1    TST1000Muster    Muster 12345 Plank        30,10 m²     8,95      269,40
     Fracht pauschal                                                     28,00
Summe Positionen netto                                                  297,40`;

const rechnungPreisMenge = ({ preis = '8,95', menge = '30,10', betrag = '269,40', summe = '297,40' } = {}) => `Factuur 260000001
Uw order 7700456
TST1000Muster                TestFLOOR       10-01 Muster       12345 | Plank 100.00 x                14          ${preis} ${menge}                 ${betrag}m2
AddTransport                 Frachtkosten                                  1       28,00 1,00                  28,00Stück
Gesamt                                                                                              ${summe}`;
const abPreisMenge = [{ id: 'ab2', datum: '2026-12-01T08:00:00Z', nummern: ['7700456'], texte: [AB_PREIS_MENGE] }];

test('zeileLesen: Preis vor Menge, Einheit hinter dem Betrag - beide Lesarten bleiben erhalten', () => {
  const z = zeileLesen('TST1000Muster  TestFLOOR  10-01 Muster  12345 | Plank 100.00 x   14   8,95  30,10   269,40m2');
  assert.equal(z.betrag, 269.4);
  assert.deepEqual([z.menge, z.preis].sort((a, b) => a - b), [8.95, 30.1]);
  assert.deepEqual([z.alternativ.menge, z.alternativ.preis].sort((a, b) => a - b), [8.95, 30.1]);
  assert.notEqual(z.alternativ.menge, z.menge, 'die Gegenlesart ist vertauscht');
  // Menge mit Einheit dahinter ist eindeutig: keine Gegenlesart.
  assert.equal(zeileLesen('1  4711  Testware  20,00 m²  10,00  200,00').alternativ, undefined);
  // Ganzzahlige Menge kann kein Preis sein: keine Gegenlesart.
  assert.equal(zeileLesen('1   94,00  EUR2   6600000000001 / 12345Stk47,00 EUR').alternativ, undefined);
});

test('pruefeRechnung: Preis und Menge in vertauschter Spaltenfolge sind kein Preisfehler (Fehlalarm 11.12.)', () => {
  const e = pruefeRechnung({ text: rechnungPreisMenge() }, abPreisMenge);
  assert.equal(e.ergebnis, 'passt', JSON.stringify(e.abweichungen));
  assert.deepEqual(e.abweichungen, []);
});

test('pruefeRechnung: ein echter Preisfehler bleibt auch bei vertauschter Spaltenfolge sichtbar - mit dem richtigen Preis', () => {
  // 9,50 statt 8,95 je m2: 30,10 x 9,50 = 285,95.
  const e = pruefeRechnung({ text: rechnungPreisMenge({ preis: '9,50', betrag: '285,95', summe: '313,95' }) }, abPreisMenge);
  assert.equal(e.ergebnis, 'abweichung');
  assert.deepEqual(e.abweichungen.map(a => [a.art, a.ab, a.rechnung, a.differenz]), [['preis', 8.95, 9.5, 16.55]]);
  // Mehr Menge bleibt ebenfalls sichtbar: 35,00 m2 x 8,95 = 313,25.
  const m = pruefeRechnung({ text: rechnungPreisMenge({ menge: '35,00', betrag: '313,25', summe: '341,25' }) }, abPreisMenge);
  assert.equal(m.ergebnis, 'abweichung');
  assert.deepEqual(m.abweichungen.map(a => [a.art, a.ab, a.rechnung]), [['menge', 30.1, 35]]);
});

// Codex-Review Runde 1 (PR #3108): die vertauschte Lesart darf nie einen Fehler zudecken.
const kennung = { zeile: ['K12345'], danach: [], davor: [] };
test('vergleichen: eine billigere Gegenlesart deckt keinen Preisfehler zu (5 x 12 gegen 12 x 5 bei 10 laut AB)', () => {
  const ab = [{ menge: 20, preis: 10, betrag: 200, art: null, text: 'Ware', kennungen: kennung }];
  const re = [{ menge: 5, preis: 12, betrag: 60, alternativ: { menge: 12, preis: 5 }, art: null, text: 'Ware', kennungen: kennung }];
  const e = vergleichen(re, ab);
  assert.equal(e.ergebnis, 'abweichung');
  assert.deepEqual(e.abweichungen.map(x => [x.art, x.ab, x.rechnung]), [['preis', 10, 12]]);
  // Trifft die Gegenlesart nur den Preis (10 St. laut Rechnung, AB 20 x 10 EUR), ist das kein Beleg: 120 gegen 200 EUR,
  // die Menge der Gegenlesart (12) ist nicht die der AB. Die Abweichung bleibt (Review PR #3108, Befund 1).
  const nurPreis = [{ menge: 10, preis: 12, betrag: 120, alternativ: { menge: 12, preis: 10 }, art: null, text: 'Ware', kennungen: kennung }];
  const e2 = vergleichen(nurPreis, ab);
  assert.equal(e2.ergebnis, 'abweichung');
  assert.deepEqual(e2.abweichungen.map(x => [x.art, x.ab, x.rechnung]), [['preis', 10, 12]]);
  // Trifft die Gegenlesart die AB ganz (Preis 10 UND Menge 12 von 12), ist der Betrag gleich: die Vertauschung ist der Beleg, passt.
  const abGleich = [{ menge: 12, preis: 10, betrag: 120, art: null, text: 'Ware', kennungen: kennung }];
  assert.equal(vergleichen(nurPreis, abGleich).ergebnis, 'passt');
});

test('vergleichen: Preis und Menge zugleich hoeher - Mehrmenge zum AB-Preis, nichts doppelt (U03#2)', () => {
  // AB 10 m2 x 20,00 = 200,00; Rechnung 12 m2 x 25,00 = 300,00: zu viel sind 100,00, nicht 110,00.
  const ab = [{ menge: 10, preis: 20, betrag: 200, art: null, text: 'Ware', kennungen: kennung }];
  const re = [{ menge: 12, preis: 25, betrag: 300, art: null, text: 'Ware', kennungen: kennung }];
  const e = vergleichen(re, ab);
  assert.deepEqual(e.abweichungen.map(x => [x.art, x.differenz]), [['preis', 60], ['menge', 40]]);
  assert.equal(e.abweichungen.reduce((s, x) => s + x.differenz, 0), 100);
});

test('vergleichen: mehr geliefert, aber billiger - Mehrmenge zum berechneten Preis', () => {
  const ab = [{ menge: 10, preis: 20, betrag: 200, art: null, text: 'Ware', kennungen: kennung }];
  const re = [{ menge: 12, preis: 15, betrag: 180, art: null, text: 'Ware', kennungen: kennung }];
  assert.deepEqual(vergleichen(re, ab).abweichungen.map(x => [x.art, x.differenz]), [['menge', 30]]);
});

test('vergleichen: Preis je Stueck in der AB - die vertauschte Lesart darf die Stueckzahl treffen', () => {
  const ab = [{ menge: 1, preis: 50, betrag: 50, nurStueck: true, art: null, text: 'Zuschnitt', kennungen: kennung }];
  const re = [{ menge: 50, preis: 1, betrag: 50, alternativ: { menge: 1, preis: 50 }, art: null, text: 'Zuschnitt', kennungen: kennung }];
  assert.equal(vergleichen(re, ab).ergebnis, 'passt');
  // Ohne Gegenlesart bleibt es wie bisher: Mengenangabe verschieden, nicht pruefbar.
  assert.equal(vergleichen([{ ...re[0], alternativ: undefined }], ab).ergebnis, 'nicht_pruefbar');
});

test('vergleichen: gleiche Kennung und Bezeichnung in der AB - die Zuordnung folgt der naechsten Lesart (Review Runde 2)', () => {
  const ab = [
    { menge: 5, preis: 30, betrag: 150, art: null, text: 'Ware', kennungen: kennung },
    { menge: 30.1, preis: 8.95, betrag: 269.4, art: null, text: 'Ware', kennungen: kennung },
  ];
  const re = [{ menge: 8.95, preis: 30.1, betrag: 269.4, alternativ: { menge: 30.1, preis: 8.95 }, art: null, text: 'Ware', kennungen: kennung }];
  assert.equal(vergleichen(re, ab).ergebnis, 'passt');
  assert.equal(vergleichen(re, [...ab].reverse()).ergebnis, 'passt');
});

test('vergleichen: Preis und Menge der Gegenlesart zaehlen zusammen, nicht einzeln (Review Runde 3)', () => {
  const ab = [
    { menge: 5, preis: 5, betrag: 25, art: null, text: 'Ware', kennungen: kennung },
    { menge: 12, preis: 5, betrag: 60, art: null, text: 'Ware', kennungen: kennung },
  ];
  const re = [{ menge: 5, preis: 12, betrag: 60, alternativ: { menge: 12, preis: 5 }, art: null, text: 'Ware', kennungen: kennung }];
  assert.equal(vergleichen(re, ab).ergebnis, 'passt');
  assert.equal(vergleichen(re, [...ab].reverse()).ergebnis, 'passt');
});

// Ein behobener Fehlalarm darf nicht stehen bleiben (w-414, 15.12.2026): die Abweichung vom 11.12. stammt aus der
// alten Spaltenreihenfolge und wurde nie neu geprueft, weil nur neue und nicht pruefbare Rechnungen drankommen.
test('rechnungenPruefen: Abweichung aus aelteren Leseregeln wird einmal neu geprueft, Fehlalarm verschwindet, Meldestand bleibt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-stand-'));
  const ordner = path.join(dir, 'belege-archiv', '2026', '12');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'r1.pdf'), 'r1');
  const sha = 'c'.repeat(64);
  fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege: [{ datei: 'r1.pdf', sha256: sha, rolle: 'rechnung', art: 'rechnung', format: 'pdf', anbieter: 'Lieferant X', anbieterSchluessel: 'lieferant-x.example', datum: '2026-12-09T15:00:00Z', rechnungsnummer: 'R-9', brutto: 297.4, mailId: 'm9' }] }));
  fs.mkdirSync(path.join(dir, 'lieferbelege'));
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: {
    ab2: { id: 'ab2', art: 'ab', domain: 'lieferant-x.example', von: 'ab@lieferant-x.example', datum: '2026-12-01T08:00:00Z', refs: { belegnummer: '7700456' }, anhaenge: ['7700456.pdf'] },
  }, absender: {}, geprueft: {}, laeufe: [] }));
  // Gespeichert von der alten Fassung: Fehlalarm "189,30 EUR zu viel", schon gemeldet, ohne pruefStand.
  fs.mkdirSync(path.dirname(ergebnissePfad(dir)), { recursive: true });
  const alt = { schluessel: sha.slice(0, 16), monat: '2026-12', datei: 'r1.pdf', anbieter: 'Lieferant X', anbieterSchluessel: 'lieferant-x.example', eingang: '2026-12-09T15:00:00Z', nummer: 'R-9', brutto: 297.4, mailId: 'm9', ergebnis: 'abweichung', abweichungen: [{ position: 'Ware', art: 'preis', ab: 8.95, rechnung: 30.1, differenz: 189.3, menge: 8.95 }], abIds: ['ab2'], quelle: 'pdf-text', geprueftAm: '2026-12-11T09:00:00Z', gemeldetAm: '2026-12-11T09:00:00Z' };
  fs.writeFileSync(ergebnissePfad(dir), JSON.stringify({ version: 1, rechnungen: { [sha]: alt }, laeufe: [] }));
  const texte = async offen => Object.fromEntries(offen.map(o => [o.id, [AB_PREIS_MENGE]]));
  const analyse = () => ({ text: rechnungPreisMenge() });
  const heute = new Date('2026-12-15T12:00:00Z');

  const lauf = await rechnungenPruefen({ privatDir: dir, monat: '2026-12', schreiben: true, jetzt: heute, analyse, texte });
  assert.deepEqual([lauf.geprueft, lauf.passt, lauf.abweichung], [1, 1, 0]);
  const neu = leseErgebnisse(ergebnissePfad(dir)).rechnungen[sha];
  assert.equal(neu.ergebnis, 'passt');
  assert.deepEqual(neu.abweichungen, []);
  assert.equal(neu.gemeldetAm, '2026-12-11T09:00:00Z', 'die schon verschickte Meldung bleibt vermerkt');
  assert.ok(neu.pruefStand >= 2);
  // Danach bleibt das Ergebnis stehen, keine Dauerschleife.
  assert.equal((await rechnungenPruefen({ privatDir: dir, monat: '2026-12', schreiben: true, jetzt: heute, analyse, texte })).geprueft, 0);
  // Eine echte Abweichung aus der alten Fassung bleibt eine (nur der Stand wird nachgezogen) und geht nicht noch einmal raus.
  const echt = () => ({ text: rechnungPreisMenge({ preis: '9,50', betrag: '285,95', summe: '313,95' }) });
  fs.writeFileSync(ergebnissePfad(dir), JSON.stringify({ version: 1, rechnungen: { [sha]: alt }, laeufe: [] }));
  await rechnungenPruefen({ privatDir: dir, monat: '2026-12', schreiben: true, jetzt: heute, analyse: echt, texte });
  const e2 = leseErgebnisse(ergebnissePfad(dir)).rechnungen[sha];
  assert.deepEqual([e2.ergebnis, e2.abweichungen[0].differenz, e2.gemeldetAm], ['abweichung', 16.55, '2026-12-11T09:00:00Z']);
});

// Ganzer Lauf ueber mehrere Lieferanten und Belegarten ohne Vorgangsmuster und ohne Kettler-Eintrag. Die erwarteten
// Eintraege stammen aus dem Stand vor der Vorgangszuordnung; dieser Test lief dort unveraendert gruen. Er faellt auch,
// wenn ein Leser fuer einen Lieferanten die Belege eines anderen abfaengt ("Vorgang:" und "Warenwert:" stehen auf vielen).
test('rechnungenPruefen: Einstellung ohne Vorgangsmuster und Kettler - jeder Eintrag Feld fuer Feld wie bisher', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-heute-'));
  const ordner = path.join(dir, 'belege-archiv', '2026', '11');
  fs.mkdirSync(ordner, { recursive: true });
  const mitVorgang = t => t.replace('Auftrag: 7 700 123', 'Vorgang: 7700123').replace('Summe Positionen ', 'Warenwert: ');
  const abMitVorgang = AB.replace('Auftragsbestätigung Nr. 7700123', 'Auftragsbestätigung  Vorgang: 7700123').replace('Summe Positionen netto', 'Warenwert:');
  const sammel = '  VORGANG:  0101\n  Pos. 00500    8,00  m2   12,00    96,00 EUR\n  Testvelours\n  Warenwert :  96,00 EUR';
  const faelle = {
    passt: { text: rechnung() },
    teurer: { text: rechnung({ preis1: '11,00', betrag1: '220,00', summe: '263,90' }) },
    xml: { text: '', xml: CII([['4000000000017', 'Testvelours Sand 400 cm', '20.00', '10.50', '210.00']], '210.00') },
    vorgangPasst: { text: mitVorgang(rechnung()), von: 'lieferant-y.example' },
    vorgangTeurer: { text: mitVorgang(rechnung({ preis1: '11,00', betrag1: '220,00', summe: '263,90' })), von: 'lieferant-y.example' },
    andereDomain: { text: rechnung(), von: 'rechnung-z.example' },
    sammel: { text: sammel, von: 'rechnung-a.example' },
    kettler: { text: 'Ketteln Teppich 10,00 lfdm 1,70 17,00 EUR', von: 'kettler.example' },
  };
  const belege = Object.entries(faelle).map(([name, x], i) => {
    fs.writeFileSync(path.join(ordner, `${name}.pdf`), name);
    if (x.xml) fs.writeFileSync(path.join(ordner, `${name}.xml`), x.xml);
    return { datei: `${name}.pdf`, ...(x.xml ? { xmlDatei: `${name}.xml` } : {}), sha256: String(i).repeat(64), rolle: 'rechnung', art: 'rechnung', format: 'pdf', anbieter: 'Lieferant', anbieterSchluessel: x.von || 'lieferant-x.example', datum: '2026-11-19T08:00:00Z', rechnungsnummer: `R-${i}`, brutto: null, mailId: `m${i}` };
  });
  fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege }));
  fs.mkdirSync(path.join(dir, 'lieferbelege'));
  const abMail = (id, domain, nummer) => ({ id, art: 'ab', domain, von: `ab@${domain}`, datum: '2026-11-01T08:00:00Z', refs: { belegnummer: nummer }, anhaenge: [`${nummer.replace('/', '_')}.pdf`] });
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'belege.json'), JSON.stringify({ version: 1, belege: {
    x1: abMail('x1', 'lieferant-x.example', '7700123'), y1: abMail('y1', 'lieferant-y.example', '7700123'), a1: abMail('a1', 'lieferant-a.example', 'KD777/0101'),
  }, absender: {}, geprueft: {}, laeufe: [] }));
  fs.mkdirSync(path.dirname(einstellungenPfad(dir)), { recursive: true });
  fs.writeFileSync(einstellungenPfad(dir), JSON.stringify({ warenlieferanten: { 'rechnung-z.example': 'lieferant-x.example', 'rechnung-a.example': null } }));
  await rechnungenPruefen({
    privatDir: dir, monat: '2026-11', schreiben: true, jetzt, senden: async () => assert.fail('keine Mail'),
    analyse: inhalt => ({ text: faelle[String(inhalt)].text }), texte: async offen => Object.fromEntries(offen.map(o => [o.id, [o.id === 'y1' ? abMitVorgang : AB]])),
  });
  const rechnungen = leseErgebnisse(ergebnissePfad(dir)).rechnungen;
  const preis = { position: 'Testvelours Sand 400 cm', art: 'preis', ab: 10.5, rechnung: 11, differenz: 10, menge: 20 };
  const soll = {
    passt: { ergebnis: 'passt', abweichungen: [], abIds: ['x1'], quelle: 'pdf-text' },
    teurer: { ergebnis: 'abweichung', abweichungen: [preis], abIds: ['x1'], quelle: 'pdf-text' },
    xml: { ergebnis: 'passt', abweichungen: [], abIds: ['x1'], quelle: 'xml' },
    vorgangPasst: { ergebnis: 'passt', abweichungen: [], abIds: ['y1'], quelle: 'pdf-text' },
    vorgangTeurer: { ergebnis: 'abweichung', abweichungen: [preis], abIds: ['y1'], quelle: 'pdf-text' },
    andereDomain: { ergebnis: 'passt', abweichungen: [], abIds: ['x1'], quelle: 'pdf-text' },
    sammel: { ergebnis: 'nicht_pruefbar', grund: 'keine AB gefunden', abweichungen: [], abIds: [], quelle: null },
  };
  assert.deepEqual(Object.values(rechnungen).map(e => e.datei).sort(), Object.keys(soll).map(n => `${n}.pdf`).sort(), 'der Kettler wird nicht geprueft');
  for (const b of belege.filter(x => soll[x.datei.slice(0, -4)])) {
    const { pruefStand, ...e } = rechnungen[b.sha256];
    assert.deepEqual(e, {
      schluessel: b.sha256.slice(0, 16), monat: '2026-11', datei: b.datei, anbieter: b.anbieter, anbieterSchluessel: b.anbieterSchluessel,
      eingang: b.datum, nummer: b.rechnungsnummer, brutto: null, mailId: b.mailId, ...soll[b.datei.slice(0, -4)], geprueftAm: jetzt.toISOString(), gemeldetAm: null,
    }, b.datei);
  }
});
