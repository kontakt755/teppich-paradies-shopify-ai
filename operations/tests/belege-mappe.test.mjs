import test from 'node:test';
import assert from 'node:assert/strict';
import { mappePlanen, imMonat } from '../lib/belege-mappe.mjs';
import { sammelZuordnen, sammeldateiZuordnen, belegpflichtMarkieren } from '../lib/belege-bank.mjs';

// Alle Daten erfunden.
const R = (datei, extra = {}) => ({ datei, sha256: datei, rolle: 'rechnung', anbieter: 'Muster Teppich GmbH', anbieterSchluessel: 'muster.example', tag: '2026-11-10', brutto: 100, ...extra });
const B = (datum, betrag, name = 'Muster Teppich GmbH', extra = {}) => ({ datum, betrag, name, iban: '', zweck: '', art: 'lastschrift', beleg: null, ...extra });

test('Sammellastschrift: eindeutige Teilmenge mit passendem Namen, sonst nichts', () => {
  const belege = [R('a', { brutto: 609.15, tag: '2026-10-02' }), R('b', { brutto: 728.17, tag: '2026-10-12' }), R('c', { brutto: 415.42, tag: '2026-10-13' }), R('d', { brutto: 50, anbieter: 'Andere AG', anbieterSchluessel: 'andere.example' })];
  const [x] = sammelZuordnen([B('2026-11-30', -1337.32)], belege);
  assert.deepEqual(x.sammel.map(s => s.datei).sort(), ['a', 'b']);
  // Mehrdeutig (zwei gleiche Rechnungen) oder nur eine Rechnung: nichts
  assert.equal(sammelZuordnen([B('2026-11-30', -150)], [R('e', { brutto: 50 }), R('f', { brutto: 100 }), R('g', { brutto: 100 })])[0].sammel, undefined);
  assert.equal(sammelZuordnen([B('2026-11-30', -609.15)], belege)[0].sammel, undefined);
  // Fremder Name, spaeter datiert, schon vergeben: nicht
  assert.equal(sammelZuordnen([B('2026-11-30', -1337.32, 'Fremd GmbH')], belege)[0].sammel, undefined);
  assert.equal(sammelZuordnen([B('2026-10-05', -1337.32)], belege)[0].sammel, undefined);
  assert.equal(sammelZuordnen([B('2026-11-29', -609.15, 'X', { beleg: { datei: 'a' } }), B('2026-11-30', -1337.32)], belege)[1].sammel, undefined);
});

test('Mappe: Rechnungsdatum im Monat, mit Abbuchung nach Kontoauszug, ohne Abbuchung hinten, Berichte zuletzt', () => {
  assert.equal(imMonat({ rechnungsdatum: '2026-10-30', tag: '2026-11-02' }, '2026-11', '2026-11'), false);
  assert.equal(imMonat({ tag: '2026-12-01' }, '2026-11', '2026-12'), false);
  assert.equal(imMonat({ rechnungsdatum: '2026-11-28', tag: '2026-12-01' }, '2026-11', '2026-12'), true);
  const jeMonat = [
    { monat: '2026-10', belege: [R('okt', { rechnungsdatum: '2026-10-20' })] },
    { monat: '2026-11', belege: [R('spaet', { rechnungsdatum: '2026-11-20' }), R('frueh', { tag: '2026-11-03' }), R('offen', { anbieter: 'Aaa', tag: '2026-11-05' }), R('alt', { rechnungsdatum: '2026-10-30' }),
      { ...R('bericht'), rolle: 'beilage' }, R('weg', { nichtMehrGefunden: true }), R('doppelt', { dublette: 'frueh' })] },
    { monat: '2026-12', belege: [R('dez-nov', { rechnungsdatum: '2026-11-29', tag: '2026-12-01' }), R('dez', { tag: '2026-12-02' })] },
  ];
  const buchungen = [
    B('2026-11-25', -100, 'Muster', { beleg: { datei: 'spaet' } }),
    B('2026-11-04', -100, 'Muster', { beleg: { datei: 'frueh' } }),
    B('2026-12-05', -100, 'Muster', { sammel: [{ datei: 'dez-nov' }] }),
    B('2026-11-15', -80, 'Fehlt GmbH'),
    B('2026-11-16', -500, 'Kasse', { ohnePflicht: { art: 'sozialversicherung' } }),
    B('2026-11-17', 900, 'Kunde'),
  ];
  const m = mappePlanen({ jeMonat, buchungen, monat: '2026-11' });
  assert.deepEqual(m.mitAbbuchung.map(b => b.datei), ['frueh', 'spaet', 'dez-nov']);
  assert.equal(m.mitAbbuchung[2].abbuchung.sammel, true);
  assert.deepEqual(m.ohneAbbuchung.map(b => b.datei), ['offen']);
  assert.deepEqual(m.berichte.map(b => b.datei), ['bericht']);
  assert.deepEqual(m.fehlend.map(x => x.name), ['Fehlt GmbH']);
  assert.equal(m.ohnePflicht.length, 1);
  assert.deepEqual(m.zahlen, { rechnungen: 4, mitAbbuchung: 3, ohneAbbuchung: 1, berichte: 1, datumAusMail: 2 });
});

test('Mappe: unplausible Zuordnung (zu frueh, anderer Betrag, Gutschrift) zaehlt nicht als Abbuchung', () => {
  const jeMonat = [{ monat: '2026-11', belege: [R('frueh', { rechnungsdatum: '2026-11-20', brutto: 3579.52 }), R('gut', { rechnungsdatum: '2026-11-11', brutto: -72.89 }), R('skonto', { rechnungsdatum: '2026-11-05', brutto: 100 })] }];
  const buchungen = [
    B('2026-10-06', -3579.52, 'X', { beleg: { datei: 'frueh' } }),
    B('2026-11-12', -320.22, 'X', { beleg: { datei: 'gut' } }),
    B('2026-11-08', -98, 'X', { beleg: { datei: 'skonto' } }),
  ];
  const m = mappePlanen({ jeMonat, buchungen, monat: '2026-11' });
  assert.deepEqual(m.mitAbbuchung.map(b => b.datei), ['skonto']);
  assert.deepEqual(m.ohneAbbuchung.map(b => b.datei).sort(), ['frueh', 'gut']);
  assert.deepEqual(m.fehlend.map(x => x.betrag), [-320.22]); // Oktober-Abbuchung gehoert nicht in den November
});

test('Sammelueberweisung: eine Abbuchung auf den eigenen Namen deckt alle Rechnungen der Sammeldatei', () => {
  const belege = [R('j1', { rechnungsnummer: '231165', brutto: 600 }), R('j2', { rechnungsnummer: '233997', brutto: 620.74 }), R('x', { rechnungsnummer: '999' })];
  const dateien = [{ datei: 'sammeldatei-2026-11-27-1.xml', datum: '2026-11-27', summe: 1220.74, posten: [{ schluessel: 'muster.example', nummer: '231165' }, { schluessel: 'muster.example', nummer: '233997' }] }];
  const eigen = B('2026-11-27', -1220.74, 'Muster Boeden GmbH', { zweck: 'SEPA-UEBERWEISUNG' });
  const [x] = sammeldateiZuordnen([eigen], belege, dateien);
  assert.equal(x.sammeldatei, 'sammeldatei-2026-11-27-1.xml');
  assert.deepEqual(x.sammel.map(s => s.datei), ['j1', 'j2']);
  assert.equal(belegpflichtMarkieren([x], { eigenerName: 'Muster Böden GmbH' })[0].ohnePflicht, undefined); // keine Umbuchung
  // Anderer Betrag oder zu frueh: bleibt, wie es war
  assert.equal(sammeldateiZuordnen([B('2026-11-27', -1220.73)], belege, dateien)[0].sammel, undefined);
  assert.equal(sammeldateiZuordnen([B('2026-11-26', -1220.74)], belege, dateien)[0].sammel, undefined);
});


test('Sammellastschrift mit 2 % Skonto: eindeutige Teilmenge, Feld skonto', () => {
  const belege = [R('a', { brutto: 1000, tag: '2026-11-02' }), R('b', { brutto: 500, tag: '2026-11-05' }), R('c', { brutto: 333.33, tag: '2026-11-06' })];
  const [x] = sammelZuordnen([B('2026-11-30', -1470)], belege);
  assert.deepEqual(x.sammel.map(s => s.datei).sort(), ['a', 'b']);
  assert.equal(x.skonto, 2);
  // centgenau geht vor
  assert.equal(sammelZuordnen([B('2026-11-30', -1500)], belege)[0].skonto, undefined);
});

test('Kontoauszug-Blaetter: Auszugsreihenfolge, Nummern je Abbuchung, Sammel unter einer Nummer, Nachgang', async () => {
  const { auszugBlaetter } = await import('../lib/belege-mappe.mjs');
  const ab = (datum, betrag, name = 'Muster Teppich GmbH') => ({ datum, betrag, name });
  const buchungen = [
    B('2026-11-20', 250, 'Kunde'),
    B('2026-11-20', -300, 'Muster Teppich GmbH', { sammel: [{ datei: 's1' }, { datei: 's2' }, { datei: 'okt' }] }),
    B('2026-11-10', -40, 'Fremd AG'),
    B('2026-11-05', -100, 'Muster Teppich GmbH', { beleg: { datei: 'e1' } }),
    B('2026-11-03', -1000, 'Finanzamt', { ohnePflicht: { grund: 'Steuer' } }),
    B('2026-11-02', -60, 'Alt GmbH', { beleg: { datei: 'vormonat' } }),
  ];
  const mit = [R('e1', { abbuchung: ab('2026-11-05', -100) }), R('s1', { abbuchung: ab('2026-11-20', -300) }), R('s2', { abbuchung: ab('2026-11-20', -300) }), R('dez', { abbuchung: ab('2026-12-03', -80) })];
  const { blaetter, nachgang } = auszugBlaetter({ buchungen, mitAbbuchung: mit, monat: '2026-11', proBlatt: 4 });
  assert.equal(blaetter.length, 2);
  const z = blaetter.flatMap(b => b.zeilen);
  assert.deepEqual(z.map(r => r.x.datum), ['2026-11-02', '2026-11-03', '2026-11-05', '2026-11-10', '2026-11-20', '2026-11-20']);
  assert.deepEqual(z.map(r => r.status), ['andererMonat', 'ohnePflicht', 'beleg', 'fehlt', 'beleg', 'eingang']);
  assert.deepEqual(z.filter(r => r.belege).map(r => [r.nummer, r.belege.map(b => b.datei)]), [[2, ['e1']], [4, ['s1', 's2']]]);
  assert.deepEqual([z[0].nummer, z[1].nummer, z[3].nummer], [1, undefined, 3]); // fehlt/anderer Monat: Nummer fuer den nachgereichten Beleg
  assert.deepEqual(z[4].fremd.map(s => s.datei), ['okt']);
  assert.deepEqual(nachgang.map(n => [n.nummer, n.belege.map(b => b.datei)]), [[5, ['dez']]]);
  // Mit Vorrat: Rechnungen anderer Monate kommen mit hinter das Blatt, unplausible nicht
  const vorrat = new Map([['okt', R('okt', { brutto: 50, tag: '2026-10-28' })], ['vormonat', R('vormonat', { brutto: 500, tag: '2026-10-20' })]]);
  const mitVorrat = auszugBlaetter({ buchungen, mitAbbuchung: mit, monat: '2026-11', vorrat }).blaetter.flatMap(b => b.zeilen);
  assert.deepEqual(mitVorrat[4].belege.map(b => b.datei), ['s1', 's2']);
  assert.deepEqual(mitVorrat[4].anderswo.map(b => b.datei), ['okt']); // Oktober-Rechnung: nur vermerkt
  assert.equal(mitVorrat[0].status, 'andererMonat'); // 60 EUR auf 500 EUR Rechnung: nicht plausibel
  assert.equal(mitVorrat[0].erledigt, undefined);
  const vorratOk = new Map([['vormonat', R('vormonat', { brutto: 60, tag: '2026-10-20' })]]);
  const erledigt = auszugBlaetter({ buchungen, mitAbbuchung: mit, monat: '2026-11', vorrat: vorratOk }).blaetter.flatMap(b => b.zeilen)[0];
  assert.deepEqual([erledigt.status, erledigt.erledigt, erledigt.nummer], ['andererMonat', true, undefined]);
});

test('Mappe: feste Zuordnung gilt auch bei Teilzahlung', () => {
  const jeMonat = [{ monat: '2026-11', belege: [R('g', { brutto: 1961.32, rechnungsdatum: '2026-11-30' })] }];
  const plan = mappePlanen({ jeMonat, monat: '2026-11', buchungen: [B('2026-11-24', -1000, 'Google', { beleg: { datei: 'g', guete: 'fest' } })] });
  assert.equal(plan.mitAbbuchung.length, 1);
  assert.equal(plan.fehlend.length, 0);
});
