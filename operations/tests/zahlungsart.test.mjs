import test from 'node:test';
import assert from 'node:assert/strict';
import { zahlungsartLesen, pdfRechnungPruefen, auswaehlen } from '../lib/zahlung-sammeldatei.mjs';

// Alle Daten erfunden. IBAN aus einer Fantasie-Kontonummer mit gerechneter Pruefziffer.
function erfundeneIban(konto) {
  const bban = `00000000${String(konto).padStart(10, '0')}`;
  let rest = 0;
  for (const z of `${bban}131400`) rest = (rest * 10 + Number(z)) % 97;
  return `DE${String(98 - rest).padStart(2, '0')}${bban}`;
}
const LIEFER = erfundeneIban(2);
const RECHNUNG = zahlung => `Rechnung\nRechnungsnummer: 3110000042\nRechnungsdatum: 18.11.2026\nGesamtbetrag 45,43 EUR\n${zahlung}\nIBAN ${LIEFER}`;
const r = { nummer: '3110000042', brutto: 45.43, waehrung: 'EUR', datum: '2026-11-18', rechnungsdatum: '2026-11-18' };

test('Zahlungsart: Einzug und Ueberweisung werden nur aus eindeutigen Saetzen gelesen', () => {
  for (const t of ['Der Rechnungsbetrag wird per SEPA-Lastschrift von Ihrem Konto eingezogen.', 'Den Betrag buchen wir in den nächsten Tagen von Ihrem Konto ab.', 'Betrag wird abgebucht', 'Zahlungsart: Lastschrift',
    'Die Zahlung erfolgt per SEPA-Lastschrift.', 'Bitte nicht überweisen.']) assert.equal(zahlungsartLesen(t), 'lastschrift', t);
  for (const t of ['Zahlungsziel: Zahlbar innerhalb von 10 Tagen', 'Bitte ueberweisen Sie den Betrag', 'Bitte bei Zahlung angeben: 4711', 'Zahlungseingang bis: 28.11.2026']) assert.equal(zahlungsartLesen(t), 'ueberweisung', t);
});

test('Zahlungsart wird nicht geraten: beides, keins, Lieferbedingungen und Angebote sind nicht lesbar', () => {
  for (const t of ['', 'Vielen Dank für Ihren Auftrag', 'Die Ware wird ab Werk geliefert', 'Lieferung wird am Montag abgeholt',
    'Bei Zahlung per Lastschrift gewähren wir 2 % Skonto.', 'Das Paket wurde beim Absender abgeholt', 'Der Rechnungsbetrag wird nicht abgebucht.', 'Es erfolgt kein Lastschrifteinzug',
    'Sofern Sie uns ein SEPA-Mandat erteilt haben, wird der Rechnungsbetrag eingezogen.', 'Falls ein Lastschriftmandat vorliegt, buchen wir den Betrag von Ihrem Konto ab.',
    'Der Rechnungsbetrag wird eingezogen, sofern Sie uns ein SEPA-Mandat erteilt haben.', 'Der Betrag wird abgebucht, wenn ein Mandat vorliegt',
    'Zahlungsweise: Lastschrift oder Überweisung', 'Zahlung per Lastschrift ist möglich.']) assert.equal(zahlungsartLesen(t), null, t);
});

test('Zahlungsziel plus bedingter Einzug: gelesen wird nur das Zahlungsziel, die Rechnung selbst bleibt unklar', () => {
  assert.equal(zahlungsartLesen('Zahlbar bis 12.12. Bei erteiltem Mandat wird der Betrag eingezogen'), 'ueberweisung');
  assert.equal(zahlungsartLesen('Zahlbar bis 12.12. Der Betrag wird von Ihrem Konto eingezogen.'), null);
});

test('PDF-Rechnung eines eingetragenen Lieferanten: Ueberweisung kommt in die Datei, Einzug nie', () => {
  assert.equal(pdfRechnungPruefen({ ...r, text: RECHNUNG('Zahlungsziel: Zahlbar innerhalb von 10 Tagen') }, { iban: LIEFER }).status, 'ok');
  // Einzug laut Rechnung: nie in die Datei, bleibt aber mit klarem Hinweis in der Liste "von Hand pruefen".
  const einzug = pdfRechnungPruefen({ ...r, text: RECHNUNG('Der Rechnungsbetrag wird per SEPA-Lastschrift von Ihrem Konto eingezogen.') }, { iban: LIEFER });
  assert.equal(einzug.status, 'unklar');
  assert.match(einzug.grund, /wird laut Rechnung eingezogen: nicht überweisen/);
  // Widerspruechlich (Zahlungsziel UND Einzug) oder nur das Wort Mandat: weiter unklar, nie in die Datei.
  assert.equal(pdfRechnungPruefen({ ...r, text: RECHNUNG('Zahlbar bis 28.11.2026. Bei erteiltem Mandat wird der Betrag eingezogen.') }, { iban: LIEFER }).status, 'unklar');
  assert.equal(pdfRechnungPruefen({ ...r, text: RECHNUNG('Mandatsreferenz 123') }, { iban: LIEFER }).status, 'unklar');
  assert.equal(pdfRechnungPruefen({ ...r, text: RECHNUNG('Der Rechnungsbetrag wird eingezogen, sofern Sie uns ein SEPA-Mandat erteilt haben.') }, { iban: LIEFER }).status, 'unklar');
  // Bedingter Hinweis: der Einzug ist nicht zugesagt - von Hand pruefen, weder Lastschrift noch in die Datei.
  assert.equal(pdfRechnungPruefen({ ...r, text: RECHNUNG('Sofern Sie uns ein SEPA-Mandat erteilt haben, wird der Rechnungsbetrag eingezogen.') }, { iban: LIEFER }).status, 'unklar');
});

test('Auswahl: eingetragener Lieferant mit Einzug laut Rechnung kommt nie in die Datei und bleibt sichtbar', () => {
  const konfig = { lieferanten: { 'paket.example': { name: 'Paketdienst Beispiel GmbH', iban: LIEFER, zweck: '' } } };
  const beleg = zahlung => [{ schluessel: 'paket.example', datei: 'r.pdf', xml: null, pdf: { ...r, text: RECHNUNG(zahlung) } }];
  const mit = zahlung => auswaehlen({ belege: beleg(zahlung), konfig, buchungen: [], heute: '2026-11-20' }).zeilen[0];
  assert.deepEqual([mit('Zahlungsziel: Zahlbar innerhalb von 10 Tagen').status, mit('Zahlungsziel: Zahlbar innerhalb von 10 Tagen').zahlbetrag], ['zahlen', 45.43]);
  assert.deepEqual([mit('Betrag wird abgebucht').status, mit('Betrag wird abgebucht').zahlbetrag], ['unklar', null]);
  assert.match(mit('Betrag wird abgebucht').grund, /nicht überweisen/);
});

test('Nicht eingetragener Absender (so fiel am 20.11.2026 eine Paketdienst-Rechnung heraus): Zahlungsart steht in der Pruefliste', () => {
  const fremd = text => ({ schluessel: 'paket.example', anbieter: 'Paketdienst Beispiel', datei: 'p.pdf', nummer: '3110000042', brutto: 45.43, datum: '2026-11-18', ...(text === undefined ? {} : { pdfText: () => text }) });
  const zeile = text => auswaehlen({ belege: [], fremde: [fremd(text)], konfig: { lieferanten: {} }, buchungen: [], heute: '2026-11-20' }).zeilen[0];
  assert.deepEqual([zeile('Zahlbar innerhalb von 10 Tagen').status, /verlangt Überweisung/.test(zeile('Zahlbar innerhalb von 10 Tagen').grund)], ['unklar', true]);
  // Benutzer 11.12.2026: Lastschrift gehoert nicht in die Unklarliste, sie steht sichtbar unter „Lastschrift“.
  assert.deepEqual([zeile('Der Betrag wird von Ihrem Konto abgebucht.').status, /laut Rechnung Lastschrift: nur Abbuchung prüfen/.test(zeile('Der Betrag wird von Ihrem Konto abgebucht.').grund)], ['lastschrift', true]);
  assert.match(zeile('Vielen Dank').grund, /Zahlungsart nicht lesbar/);
  assert.match(zeile(undefined).grund, /Zahlungsart nicht lesbar/);
});
