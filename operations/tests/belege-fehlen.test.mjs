import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempOrdner } from './_tempordner.mjs';
import path from 'node:path';
import { fehlendeZeilen } from '../lib/belege-mappe.mjs';
import { fehlendeBelege, listeText, main } from '../scripts/belege-fehlen.mjs';

// Alle Daten erfunden.
const beleg = (datei, o = {}) => ({ datei, sha256: datei, originalName: datei, rolle: 'rechnung', anbieter: 'Muster Teppich GmbH', anbieterSchluessel: 'muster.example', tag: '2026-11-05', rechnungsdatum: '2026-11-05', rechnungsnummer: null, brutto: 100, ...o });
const buchung = (datum, betrag, name, o = {}) => ({ datum, betrag, name, iban: '', zweck: '', art: 'lastschrift', seite: 0, ...o });

function umgebung(t, { buchungen, belege, monat = '2026-11' }) {
  const privat = tempOrdner(t, 'belege-fehlen');
  const [j, m] = monat.split('-');
  if (belege) {
    fs.mkdirSync(path.join(privat, 'belege-archiv', j, m), { recursive: true });
    fs.writeFileSync(path.join(privat, 'belege-archiv', j, m, 'manifest.json'), JSON.stringify({ belege }));
  }
  const auszugLeser = () => (buchungen ? [{ datei: 'auszug-11.pdf', pfad: 'x', seiten: [{}, {}], buchungen }] : []);
  return { privat, auszugLeser, jetzt: new Date('2026-12-01T09:00:00Z') };
}
const BUCHUNGEN = [
  buchung('2026-11-06', -100, 'Muster Teppich GmbH'),
  buchung('2026-11-10', -42.5, 'BAUHAUS Musterstadt', { seite: 1 }),
  buchung('2026-11-12', -900, 'Finanzamt Musterstadt', { zweck: 'Umsatzsteuer 10/26' }),
  buchung('2026-11-15', 500, 'Kundin Beispiel'),
  buchung('2026-11-28', -19.99, 'Beispiel Telefon GmbH', { seite: 1 }),
];

test('Liste: Bankauszug als Gerüst, Belegtes und Belegfreies fehlen nicht, Frisches steht getrennt', (t) => {
  const u = umgebung(t, { buchungen: BUCHUNGEN, belege: [beleg('a.pdf')] });
  const vorher = fs.readdirSync(u.privat, { recursive: true }).sort();
  const e = fehlendeBelege({ monat: '2026-11', ...u });
  assert.equal(e.pruefbar, true);
  assert.deepEqual(e.fehlt.map(f => [f.empfaenger, f.betrag, f.was, f.wo, f.frisch]), [
    ['BAUHAUS Musterstadt', 42.5, 'Kassenbon', 'Auszug S. 2', false],
    ['Beispiel Telefon GmbH', 19.99, 'Rechnung aus Kundenkonto oder Mail', 'Auszug S. 2', true],
  ]);
  assert.deepEqual([e.zahlen.abbuchungen, e.zahlen.fehlt, e.zahlen.ohnePflicht, e.zahlen.summeFehlt], [4, 2, 1, 62.49]);
  assert.deepEqual(e.hinweise, []);
  assert.match(listeText(e), /Nachfordern \(1\)[\s\S]*BAUHAUS[\s\S]*Jünger als 7 Tage[\s\S]*Beispiel Telefon/);
  assert.doesNotMatch(listeText(e), /Kundin|Finanzamt/);
  assert.deepEqual(fs.readdirSync(u.privat, { recursive: true }).sort(), vorher, 'rein lesend');
});

test('Ohne Bankdaten oder ohne Archiv heißt es „nicht geprüft“, nie „es fehlt nichts“', (t) => {
  const ohneBank = umgebung(t, { buchungen: null, belege: [beleg('a.pdf')] });
  const aus = [];
  assert.equal(main(['--monat', '2026-11'], { ...ohneBank, log: x => aus.push(x) }), 1);
  assert.match(aus[0], /Keine Bankbuchungen[\s\S]*Nicht geprüft/);
  assert.doesNotMatch(aus[0], /fehlt nichts/);
  const ohneArchiv = umgebung(t, { buchungen: BUCHUNGEN, belege: null });
  assert.equal(fehlendeBelege({ monat: '2026-11', ...ohneArchiv }).pruefbar, false);
  assert.equal(main(['--monat', '2026-13'], ohneBank), 2);
  assert.equal(main(['2026-11'], ohneBank), 2);
});

test('Nur Bankexport: vorläufig, mit Stand der Bankdaten', (t) => {
  const u = umgebung(t, { buchungen: null, belege: [beleg('a.pdf')] });
  const ordner = path.join(u.privat, 'laden-entlastung-2026-11', 'bank-export');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'export.csv'), 'Buchungstag;Wertstellung;Umsatzart;Buchungstext;Betrag;Währung;Auftraggeber / Empfänger;IBAN\n10.11.2026;10.11.2026;Lastschrift;Kartenzahlung;-42,50;EUR;BAUHAUS Musterstadt;\n');
  const e = fehlendeBelege({ monat: '2026-11', ...u });
  assert.equal(e.fehlt.length, 1);
  assert.equal(e.fehlt[0].wo, 'Bankexport');
  assert.match(e.hinweise.join(' '), /vorläufig.*nur bis 10\.11\.2026/);
});

test('Fehlzeilen wie auf dem Fehlblatt: Avis allein und zu kleine Rechnungssumme zählen als fehlend', () => {
  const x = betrag => ({ datum: '2026-11-05', betrag, name: 'M', beleg: { datei: 'r' } });
  const zeilen = [
    { x: x(-100), status: 'beleg', nummer: 1, belege: [{ datei: 'r.pdf', brutto: 100 }] },
    { x: x(-100), status: 'beleg', nummer: 2, belege: [{ datei: 'zahlungsavis.pdf', brutto: 100 }] },
    { x: x(-100), status: 'beleg', nummer: 3, belege: [{ datei: 's.pdf', brutto: 60 }] },
    { x: x(-100), status: 'andererMonat', erledigt: true, anderswo: [] },
    { x: x(-100), status: 'fehlt', nummer: 4 },
  ];
  const f = fehlendeZeilen([{ auszug: 'a.pdf#3', zeilen }]);
  assert.deepEqual(f.map(z => [z.nummer, z.avis, z.teil, z.auszug]), [[2, true, null, 'a.pdf#3'], [3, false, 60, 'a.pdf#3'], [4, false, null, 'a.pdf#3']]);
  assert.equal(f[0].zeile, zeilen[1]);
});

test('Auszug endet früh im Monat: Hinweis statt Entwarnung für den ganzen Monat', (t) => {
  const u = umgebung(t, { buchungen: [BUCHUNGEN[0]], belege: [beleg('a.pdf')] });
  const text = listeText(fehlendeBelege({ monat: '2026-11', ...u }));
  assert.match(text, /Letzte Buchung im Auszug: 06\.11\.2026/);
  assert.match(text, /Bis 06\.11\.2026 fehlt nichts/);
});
