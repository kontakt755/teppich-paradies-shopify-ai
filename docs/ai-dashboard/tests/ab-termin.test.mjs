import test from 'node:test';
import assert from 'node:assert/strict';
import { abTerminAusText, abVersandartAusText, abAngabenAusText, saubereAngaben, angabenGleich, terminInWorten, abAuskunft, abAuskuenfte,
  abKundenNachricht, abKundenNachrichtFuer, abErwartetBis, kwVon, freitagDerWoche, tagText, KUNDE_INFORMIERT_VERMERK, vermerkTermine, terminSchonMitgeteilt, terminVorbei } from '../lib/ab-termin.mjs';
import { pdfNummern } from '../lib/lieferbelege.mjs';

// Alle Belegtexte hier sind erfunden - nachgebaut ist nur die Form (Tabellenabstaende, Wortwahl) echter Belege.
const AM = '2026-11-19T06:25:00.000Z';
const HERSTELLER_AB = [
  'Auftragsbestätigung                      Nr. 40 123 456',
  'Komm.:                                 1001 MUSTERMANN',
  'Versandart:                            UPS Standard',
  'vielen Dank für Ihre Bestellung vom: 17.11.2026',
  'Bitte berücksichtigen Sie, dass die Anlieferung mit UPS Paketdienst erfolgt.',
  'Eine Avisierung vorab ist daher NICHT möglich.',
  'Die Annahme vor Ort muss gewährleistet sein.',
  'Ablagegenehmigungen werden unserseits NICHT erteilt.',
  'Liefertermin                           ca. Ende KW 51.2026 abgehend',
].join('\n');

test('Kalenderwoche mit Tabellenabstand: Woche, Teil, Art und Wortlaut - gerechnet wird mit dem Freitag', () => {
  const t = abTerminAusText(HERSTELLER_AB, AM);
  assert.equal(t.tag, '2026-12-18');
  assert.deepEqual(t.kw, { woche: 51, jahr: 2026, teil: 'ende' });
  assert.equal(t.ungefaehr, true);
  assert.equal(t.art, 'versand');
  assert.equal(t.wortlaut, 'Liefertermin ca. Ende KW 51.2026 abgehend');
  // Das Bestelldatum im selben Text ist kein Termin.
  assert.equal(abTerminAusText('vielen Dank für Ihre Bestellung vom: 17.11.2026', AM), null);
});

test('Schreibweisen der Woche: "48.2026 Woche", "KW 49.26", Spanne "KW 42/43", "Anfang KW", "Lieferwoche 45"', () => {
  assert.deepEqual(abTerminAusText('Liefertermin             48.2026   Woche', AM).kw, { woche: 48, jahr: 2026 });
  assert.equal(abTerminAusText('Liefertermin:      KW 49.26', AM).tag, '2026-12-04');
  const spanne = abTerminAusText('Versand ca. KW 49/50', AM);
  assert.equal(spanne.kw.woche, 50, 'die spaetere Woche zaehlt');
  assert.equal(spanne.art, 'versand');
  const anfang = abTerminAusText('vsl. Liefertermin : Anfang KW 51/2026', AM);
  assert.deepEqual([anfang.tag, anfang.kw.teil, anfang.ungefaehr, anfang.art], ['2026-12-18', 'anfang', true, null]);
  assert.equal(abTerminAusText('ca. Lieferwoche  47', AM).tag, '2026-11-20');
  assert.equal(abTerminAusText('###Vor. Werksversand KW51###', AM).art, 'versand');
  assert.equal(abTerminAusText('*VERSAND ANFANG KW48*', AM).kw.teil, 'anfang');
  assert.equal(abTerminAusText('Liefertermin: KW 2/27', AM).tag, '2027-01-15', 'zweistelliges Folgejahr');
  assert.equal(abTerminAusText('Liefertermin: KW 60', AM), null);
});

test('Tage: mit und ohne Jahr, ausgeschriebener Monat, Art aus dem Wort am Termin', () => {
  assert.equal(abTerminAusText('Lieferzeit ca.                          23.11. abgehend', AM).tag, '2026-11-23');
  assert.equal(abTerminAusText('Versanddatum                        15. Dezember 2026', AM).tag, '2026-12-15');
  assert.equal(abTerminAusText('Versandtermin                         11.12.2026', AM).art, 'versand');
  assert.equal(abTerminAusText('Anlieferung am 10.12.26', AM).art, 'ankunft');
  // Derselbe Tag mehrfach (je Position) ist ein Termin.
  assert.equal(abTerminAusText('Versandtermin 11.12.2026\nVersandtermin 11.12.2026', AM).tag, '2026-12-11');
  // Die Art steht am Termin, nicht irgendwo in der Zeile.
  const ankunft = abTerminAusText('Das oben genannte Datum entspricht dem Versanddatum. Das voraussichtliche Lieferdatum ist der 12.12.2026', AM);
  assert.deepEqual([ankunft.tag, ankunft.art], ['2026-12-12', null]);
  assert.equal(abTerminAusText('Versand ca. KW 48\nLieferdatum entspricht dem Versanddatum.', AM).art, 'versand');
});

test('kein Termin: Wunsch des Bestellers, zwei verschiedene Termine, vor dem Beleg, Fliesstext', () => {
  assert.equal(abTerminAusText('Wunschliefertermin              15.12.2026', AM), null);
  assert.equal(abTerminAusText('Gewünschtes Lieferdatum 13.12.26', AM), null);
  assert.equal(abTerminAusText('Liefertermin: 12.12.2026 … Liefertermin: 19.12.2026', AM), null);
  assert.equal(abTerminAusText('Liefertermin: 01.06.2025', AM), null);
  assert.equal(abTerminAusText('Die Lieferzeit beträgt ca. 3-4 Wochen.', AM), null);
  assert.equal(abTerminAusText('+++Liefertermin noch Offen+++\nLiefertermin: ca. info nach WE', AM), null);
  assert.equal(abTerminAusText('Liefertermin: 12.12.2026', 'kein Datum'), null);
});

test('Versandart nur aus der beschrifteten Zeile: Paket, Spedition, eigener LKW, Abholung', () => {
  assert.deepEqual(abVersandartAusText(HERSTELLER_AB), { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' });
  assert.deepEqual(abVersandartAusText('Versandart:                             Spedition Beispiel'), { text: 'Spedition Beispiel', weg: 'spedition' });
  assert.deepEqual(abVersandartAusText('            Lieferung   : per LKW'), { text: 'per LKW', weg: 'lkw' });
  assert.equal(abVersandartAusText('            Lieferung   : Abholung').weg, 'abholung');
  assert.deepEqual(abVersandartAusText('Lieferung per GLS\nVersand ca. KW 45'), { text: 'per GLS', weg: 'paket', dienst: 'GLS' });
  assert.equal(abVersandartAusText('Versandart: Zufuhr').weg, 'lkw');
  assert.equal(abVersandartAusText('Lieferbedingung                                    Expediteur                           Dachser        4711').dienst, 'Dachser');
  // Die naechste Tabellenspalte gehoert nicht dazu.
  assert.equal(abVersandartAusText('Lieferbedingung                        Abholung                                  Gesamtbetrag EUR').text, 'Abholung');
  // Ohne erkennbaren Weg keine Versandart - und nie aus dem Fliesstext.
  assert.equal(abVersandartAusText('LIEFERUNG : frei Haus\nLieferbedingungen:      DAP      MUSTERSTADT (DE)\nVersandart: Standardlieferbedingungen'), null);
  assert.equal(abVersandartAusText('Die Lieferung der Ware erfolgt per Spedition ab Werk.'), null);
});

test('alles aus einer AB: Termin, Versandart, Zustellhinweise - in der gespeicherten Form', () => {
  const r = abAngabenAusText(HERSTELLER_AB, AM);
  assert.equal(r.liefertermin, '2026-12-18');
  assert.deepEqual(r.angaben, {
    kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', wortlaut: 'Liefertermin ca. Ende KW 51.2026 abgehend',
    versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' }, hinweise: ['ohne_avis', 'annahme_noetig', 'keine_ablage'],
  });
  assert.doesNotMatch(JSON.stringify(r), /MUSTERMANN/, 'kein Name aus dem Beleg');
  // Faehrt der Lieferant selbst, ist der Termin die Ankunft; bei Abholung die Bereitstellung.
  assert.equal(abAngabenAusText('Liefertermin: ca. am: 1.12.26\nLieferung   : per LKW', AM).angaben.art, 'ankunft');
  assert.equal(abAngabenAusText('Liefertermin: ca. am: 1.12.26\nLieferung   : Abholung', AM).angaben.art, 'abholung');
  // "noch offen" bleibt stehen, auch neben einem Werksversand.
  const offen = abAngabenAusText('+++Liefertermin noch Offen+++\n###Vor. Werksversand KW51###\nLiefertermin: ca. info nach WE', AM);
  assert.deepEqual([offen.liefertermin, offen.angaben.offen, offen.angaben.art], ['2026-12-18', true, 'versand']);
  assert.deepEqual(abAngabenAusText('Guten Tag, anbei die Auftragsbestätigung.', AM), { liefertermin: null, angaben: null });
});

test('saubereAngaben laesst nur die erlaubte Form durch', () => {
  assert.equal(saubereAngaben(null), null);
  assert.equal(saubereAngaben({ fremd: 1, art: 'unsinn', kw: { woche: 99, jahr: 2026 } }), null);
  assert.deepEqual(saubereAngaben({ kw: { woche: 51, jahr: 2026, teil: 'quer', mehr: 1 }, ungefaehr: 'ja', art: 'versand', wortlaut: 'x<script>y', versandart: { text: 'UPS', weg: 'paket', dienst: 'Fremd' }, hinweise: ['ohne_avis', 'ohne_avis', 'boese'], offen: true }),
    { kw: { woche: 51, jahr: 2026 }, art: 'versand', wortlaut: 'x script y', versandart: { text: 'UPS', weg: 'paket' }, hinweise: ['ohne_avis'], offen: true });
  assert.equal(saubereAngaben({ wortlaut: 'a'.repeat(200) }).wortlaut.length, 60);
  assert.equal(angabenGleich({ art: 'versand', fremd: 1 }, { art: 'versand' }), true);
  assert.equal(angabenGleich({ art: 'versand' }, { art: 'ankunft' }), false);
});

test('Kalenderwoche und Worte: KW bleibt eine Woche, der Tag ordnet sie nur ein', () => {
  assert.deepEqual(kwVon('2026-12-18'), { woche: 51, jahr: 2026 });
  assert.deepEqual(kwVon('2027-01-01'), { woche: 53, jahr: 2026 });
  assert.equal(kwVon('2026-13-01'), null);
  assert.equal(freitagDerWoche(2026, 51), '2026-12-18');
  assert.equal(tagText('2026-12-18'), '18.12.');
  const kw = teil => ({ kw: { woche: 51, jahr: 2026, ...(teil ? { teil } : {}) }, ungefaehr: true, art: 'versand' });
  assert.equal(terminInWorten('2026-12-18', kw('ende')), 'Versand ab Werk ca. Ende KW 51 (bis 18.12.)');
  assert.equal(terminInWorten('2026-12-18', kw('anfang')), 'Versand ab Werk ca. Anfang KW 51 (ab 14.12.)');
  assert.equal(terminInWorten('2026-12-18', kw('mitte')), 'Versand ab Werk ca. Mitte KW 51 (um 16.12.)');
  assert.equal(terminInWorten('2026-12-18', kw()), 'Versand ab Werk ca. KW 51 (14.12.–18.12.)');
  assert.equal(terminInWorten('2026-12-01', { art: 'ankunft', ungefaehr: true }), 'Anlieferung ca. 01.12.2026');
  assert.equal(terminInWorten('2026-12-03', { art: 'abholung' }), 'abholbereit 03.12.2026');
  assert.equal(terminInWorten('2027-01-26', null), 'Liefertermin 26.01.2027');
  // Passt die Woche nicht zum Tag (von Hand geaendert), zaehlt der Tag.
  assert.equal(terminInWorten('2026-12-21', kw('ende')), 'Versand ab Werk ca. 21.12.2026');
  assert.equal(terminInWorten('kein Tag', kw()), '');
});

const vermerk = (extra = {}) => ({ belegId: 'm1', datum: '2026-11-19T06:25:00.000Z', menge: null, liefertermin: '2026-12-18', quelle: 'beleg',
  angaben: { kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' }, hinweise: ['ohne_avis'] }, ...extra });

test('Auskunft zur Position: nur bei "bestellt", bestaetigt vor gelesen, gesperrt zaehlt nicht', () => {
  const a = abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk() } });
  assert.equal(a.text, 'Laut Auftragsbestätigung vom 19.11.: Versand ab Werk ca. Ende KW 51 (bis 18.12.) · UPS Standard');
  assert.equal(a.kurz, 'Laut AB: Versand ab Werk ca. Ende KW 51 (bis 18.12.) · UPS Standard');
  assert.deepEqual([a.tag, a.geprueft, a.belegId], ['2026-12-18', false, 'm1']);
  assert.equal(abAuskunft({ status: 'geliefert', belegvermerke: { ab: vermerk() } }), null, 'Ware ist schon bei uns');
  assert.equal(abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk({ gesperrt: { am: 'x', grund: 'Storno' } }) } }), null);
  assert.equal(abAuskunft({ status: 'bestellt' }), null);
  assert.equal(abAuskunft(null), null);
  // Im Dialog bestaetigt, gleicher Tag: die Angaben des Belegs bleiben.
  const gleich = abAuskunft({ status: 'bestellt', beschaffung: { liefertermin: '2026-12-18', ab: { nummer: 'AB-1', belegId: 'm1' } }, belegvermerke: { ab: vermerk() } });
  assert.equal(gleich.text, 'Auftragsbestätigung geprüft: Versand ab Werk ca. Ende KW 51 (bis 18.12.) · UPS Standard');
  assert.equal(gleich.geprueft, true);
  // Anderer Tag bestaetigt: der Mensch gilt, Woche und "ca." des Belegs passen nicht mehr.
  const anders = abAuskunft({ status: 'bestellt', beschaffung: { liefertermin: '2026-12-22', ab: { nummer: 'AB-1' } }, belegvermerke: { ab: vermerk() } });
  assert.equal(anders.text, 'Auftragsbestätigung geprüft: Versand ab Werk 22.12.2026 · UPS Standard');
  // Nur bestaetigt, kein Beleg gelesen.
  assert.equal(abAuskunft({ status: 'bestellt', beschaffung: { liefertermin: '2026-12-22', ab: { nummer: 'AB-1' } } }).text, 'Auftragsbestätigung geprüft: Liefertermin 22.12.2026');
  // Kein Tag, aber "noch offen" oder eine Versandart: auch das ist eine Auskunft.
  assert.equal(abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk({ liefertermin: undefined, angaben: { offen: true } }) } }).text, 'Laut Auftragsbestätigung vom 19.11.: Liefertermin noch offen');
  assert.equal(abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk({ angaben: { kw: { woche: 51, jahr: 2026 }, art: 'versand', offen: true } }) } }).text,
    'Laut Auftragsbestätigung vom 19.11.: Versand ab Werk KW 51 (14.12.–18.12.) · Liefertermin noch offen');
  assert.equal(abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk({ liefertermin: undefined, angaben: undefined }) } }), null, 'AB ohne Angabe: nichts zu sagen');
});

test('Auskuenfte einer Bestellung: gleiche Texte nur einmal, hoechstens zwei', () => {
  const status = { l1: { status: 'bestellt', belegvermerke: { ab: vermerk() } }, l2: { status: 'bestellt', belegvermerke: { ab: vermerk() } },
    l3: { status: 'bestellt', beschaffung: { liefertermin: '2027-01-10' } }, l4: { status: 'bestellt', beschaffung: { liefertermin: '2027-02-10' } } };
  const liste = abAuskuenfte([{ lineItemId: 'l1', titel: 'Teppich A' }, { lineItemId: 'l2' }, { lineItemId: 'l3' }, { lineItemId: 'l4' }, { titel: 'ohne ID' }], p => status[p.lineItemId]);
  assert.deepEqual(liste.map(a => [a.lineItemId, a.tag]), [['l1', '2026-12-18'], ['l3', '2027-01-10']]);
  assert.deepEqual(abAuskuenfte(), []);
});

test('Nachricht an den Kunden: nur ein Textvorschlag, je nach Art und Lieferweg', () => {
  const auskunft = abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk({ angaben: { ...vermerk().angaben, hinweise: ['ohne_avis', 'annahme_noetig', 'keine_ablage'] } }) } });
  const n = abKundenNachricht({ orderName: '#1001', kundenname: 'Erika Mustermann', artikel: 'Teppich nach Maß – Beispiel', auskunft, direkt: true });
  assert.equal(n.betreff, 'Liefertermin für Ihre Bestellung #1001');
  assert.match(n.text, /^Guten Tag Erika Mustermann,\n\nzu Ihrer Bestellung #1001 haben wir die Auftragsbestätigung des Herstellers erhalten\./);
  assert.match(n.text, /Ihr Artikel „Teppich nach Maß – Beispiel“ verlässt das Werk voraussichtlich Ende der Kalenderwoche 51 \(bis 18\.12\.\) und kommt dann direkt zu Ihnen\. Der Versand erfolgt als Paket mit UPS\./);
  assert.match(n.text, /Die Zustellung wird nicht vorab angekündigt\. Bitte sorgen Sie dafür, dass jemand die Lieferung annehmen kann/);
  assert.match(n.text, /Versandbestätigung mit Sendungsnummer/);
  assert.match(n.text, /kann sich in Einzelfällen verschieben\.\n\nViele Grüße\nTeppich Paradies Oranienburg$/);
  assert.doesNotMatch(n.text, /ca\.|KW |\{|undefined|null/);
  // Ware kommt erst zu uns (Kettler, Laden): kein "direkt zu Ihnen", keine Zustellhinweise.
  const ueberUns = abKundenNachricht({ orderName: '#1001', auskunft, direkt: false });
  assert.match(ueberUns.text, /^Guten Tag,\n/);
  assert.match(ueberUns.text, /Ihre Ware verlässt das Werk voraussichtlich Ende der Kalenderwoche 51 \(bis 18\.12\.\)\. Sobald die Ware bei uns ist/);
  assert.doesNotMatch(ueberUns.text, /nicht vorab angekündigt|direkt zu Ihnen/);
  // Art unbekannt: nur weitergeben, was der Hersteller nennt.
  const offen = abKundenNachricht({ orderName: '#1001', auskunft: abAuskunft({ status: 'bestellt', beschaffung: { liefertermin: '2027-01-26' } }), direkt: true });
  assert.match(offen.text, /Als Liefertermin nennt er uns: am 26\.01\.2027\./);
  assert.equal(abKundenNachricht({ orderName: '#1001', auskunft: { tag: null } }), null, 'ohne Termin keine Nachricht');
  assert.equal(n.vermerk, 'Kunde über Liefertermin informiert: Versand ab Werk ca. Ende KW 51 (bis 18.12.)');
  assert.match(abKundenNachricht({ orderName: '#1001', kundenname: 'nicht hinterlegt', auskunft }).text, /^Guten Tag,\n/);
  // Zwei Artikel mit eigenem Termin: je ein Satz, Zustellhinweise nur von Ware, die direkt kommt.
  const zweiter = abAuskunft({ status: 'bestellt', belegvermerke: { ab: { belegId: 'b2', datum: AM, quelle: 'beleg', liefertermin: '2027-01-12', angaben: { art: 'ankunft', ungefaehr: true } } } });
  const beide = abKundenNachricht({ orderName: '#1001', posten: [{ artikel: 'Teppich A', auskunft, direkt: false }, { artikel: 'Teppich B', auskunft: zweiter, direkt: true }, { artikel: 'Ohne Termin', auskunft: { tag: null } }] });
  assert.match(beide.text, /Ihr Artikel „Teppich A“ verlässt das Werk[^\n]+\nIhr Artikel „Teppich B“ wird voraussichtlich um den 12\.01\.2027 bei Ihnen angeliefert\./);
  assert.doesNotMatch(beide.text, /Ohne Termin|nicht vorab angekündigt/);
  assert.match(beide.text, /Die Termine sind die Angabe des Herstellers und können sich/);
  assert.equal(abKundenNachricht({ orderName: '#1001', posten: [] }), null);
});

test('Auskunft fuer die Auswertung ueber die Zeit: mit jederStand auch fuer gelieferte Ware, ohne Schritt nie', () => {
  const e = { status: 'geliefert', belegvermerke: { ab: { belegId: 'b1', datum: AM, quelle: 'beleg', liefertermin: '2026-12-18' } } };
  assert.equal(abAuskunft(e), null);
  assert.equal(abAuskunft(e, { jederStand: true }).tag, '2026-12-18');
  assert.equal(abAuskunft({ ...e, status: null }, { jederStand: true }), null);
});

test('Bestellnummer im Beleg-PDF: "Komm.: 1001 NAME" am Zeilenanfang zaehlt, andere Zahlen nicht', () => {
  assert.deepEqual(pdfNummern(HERSTELLER_AB), ['#1001']);
  assert.deepEqual(pdfNummern('Komm.:                                  #1002 – MUSTER:'), ['#1002']);
  assert.deepEqual(pdfNummern('Komm.:                                  MUSTER'), []);
  assert.deepEqual(pdfNummern('Unsere Komm. 1003 war gemeint\nKundennr. 100456\nKomm.: 12 MUSTER\nKomm.: 1234567 MUSTER'), []);
});

// ---------------------------------------------------------------- Review 05.12.2026

test('Woche: einstellige Spanne zaehlt die spaetere Woche, eine lose Ziffer gehoert nicht zum Termin', () => {
  const t = s => abTerminAusText(s, '2026-01-12T08:00:00Z');
  assert.deepEqual(t('Liefertermin KW 8/9')?.kw, { woche: 9, jahr: 2026 });
  assert.deepEqual(t('Versand ca. KW 5-6')?.kw, { woche: 6, jahr: 2026 });
  assert.deepEqual(t('Lieferwoche 8/9')?.kw, { woche: 9, jahr: 2026 });
  assert.deepEqual(t('Liefertermin KW 51 - 2 Rollen')?.kw, { woche: 51, jahr: 2026 });
});

test('ohne Jahr: ein knapp verpasster Tag oder eine knapp verpasste Woche ist kein Termin im naechsten Jahr', () => {
  const dez = s => abTerminAusText(s, '2026-12-20T08:00:00Z');
  assert.equal(dez('Liefertermin 18.12.'), null);
  assert.equal(dez('Versand ca. KW 50'), null);
  // Weit zurueck im Belegjahr heisst naechstes Jahr: Beleg im Dezember, Termin im Januar.
  assert.equal(dez('Liefertermin 12.01.')?.tag, '2027-01-12');
  assert.deepEqual(dez('Versand ca. KW 2')?.kw, { woche: 2, jahr: 2027 });
  // Mit Jahr gilt, was dasteht.
  assert.equal(dez('Liefertermin 18.12.2027')?.tag, '2027-12-18');
});

test('Bezugsdatum eines anderen Schriftstuecks ist kein Liefertermin', () => {
  assert.equal(abTerminAusText('Liefertermin laut Bestellung vom 05.12.2026', '2026-12-05T08:00:00Z'), null);
  assert.equal(abTerminAusText('Liefertermin laut Bestellung vom 05.12.2026\nVersandtermin: 18.12.2026', '2026-12-05T08:00:00Z')?.tag, '2026-12-18', 'der echte Termin daneben zaehlt weiter');
});

test('KW 53 nur in Jahren, die eine 53. Woche haben', () => {
  assert.deepEqual(abTerminAusText('Liefertermin KW 53', '2026-12-01T08:00:00Z')?.kw, { woche: 53, jahr: 2026 });
  assert.equal(abTerminAusText('Liefertermin KW 53', '2027-12-01T08:00:00Z'), null);
  assert.equal(saubereAngaben({ kw: { woche: 53, jahr: 2027 } }), null);
  assert.deepEqual(saubereAngaben({ kw: { woche: 53, jahr: 2026 } }), { kw: { woche: 53, jahr: 2026 } });
});

test('Versandart: Verneintes zaehlt nicht, ausdrueckliche Spedition geht vor dem Namen eines Paketdienstes', () => {
  assert.equal(abVersandartAusText('Versandart: Spedition (kein Paketversand)')?.weg, 'spedition');
  assert.deepEqual(abVersandartAusText('Versandart: Spedition (DHL Freight)'), { text: 'Spedition DHL Freight', weg: 'spedition', dienst: 'DHL' });
  assert.equal(abVersandartAusText('Versandart: keine Selbstabholung'), null);
  assert.equal(abVersandartAusText('Versandart: UPS Standard')?.weg, 'paket');
});

test('Zustellhinweise greifen nur bei der Aussage selbst, nicht bei ihrem Gegenteil', () => {
  const h = s => abAngabenAusText(`${s}\nLiefertermin 12.12.2026`, '2026-12-01T08:00:00Z').angaben?.hinweise || [];
  assert.deepEqual(h('Ablagegenehmigung: nicht erforderlich'), []);
  assert.deepEqual(h('Die Annahme ist gewährleistet.'), []);
  assert.deepEqual(h('Avisierung per Telefon, Lieferung vor 8 Uhr nicht möglich'), []);
  assert.deepEqual(h('Eine Avisierung vorab ist daher NICHT möglich.\nDie Annahme vor Ort muss gewährleistet sein.\nAblagegenehmigungen werden unserseits NICHT erteilt.'),
    ['ohne_avis', 'annahme_noetig', 'keine_ablage']);
});

test('bestaetigter Termin ohne AB (Wareneingang) heisst nicht "AB geprueft"', () => {
  const ohne = abAuskunft({ status: 'bestellt', beschaffung: { liefertermin: '2026-12-22' }, belegvermerke: { ab: vermerk() } });
  assert.equal(ohne.text, 'Termin bestätigt: Liefertermin 22.12.2026 · UPS Standard');
  assert.equal(ohne.kurz, 'Termin bestätigt: Liefertermin 22.12.2026 · UPS Standard');
  assert.deepEqual([ohne.geprueft, ohne.ausAb], [true, false]);
  const n = abKundenNachricht({ orderName: '#1001', auskunft: ohne, direkt: false });
  assert.match(n.text, /zu Ihrer Bestellung #1001 hat uns der Hersteller einen Liefertermin genannt\./);
  assert.doesNotMatch(n.text, /Auftragsbestätigung/);
  // Mit geprüfter AB oder gelesenem Beleg bleibt es die Auftragsbestätigung.
  assert.equal(abAuskunft({ status: 'bestellt', beschaffung: { liefertermin: '2026-12-22', ab: { nummer: 'AB-1' } } }).ausAb, true);
  assert.equal(abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk() } }).ausAb, true);
});

test('Kundentext: Anlieferung bei uns und "abholbereit" sind nicht der Tag beim Kunden; Spedition ohne "Paketdienst"', () => {
  const mit = angaben => abAuskunft({ status: 'bestellt', belegvermerke: { ab: { belegId: 'b', datum: AM, quelle: 'beleg', liefertermin: '2026-12-18', angaben } } });
  const beiUns = abKundenNachricht({ orderName: '#1001', auskunft: mit({ art: 'ankunft' }), direkt: false }).text;
  assert.match(beiUns, /Ihre Ware trifft voraussichtlich am 18\.12\.2026 bei uns ein\. Danach machen wir die Ware für Sie fertig\./);
  assert.doesNotMatch(beiUns, /Als Liefertermin/);
  const bereit = abKundenNachricht({ orderName: '#1001', auskunft: mit({ art: 'abholung' }), direkt: false }).text;
  assert.match(bereit, /Ihre Ware steht voraussichtlich am 18\.12\.2026 beim Hersteller bereit\. Danach kommt die Ware zu uns/);
  const sped = abKundenNachricht({ orderName: '#1001', auskunft: mit({ art: 'versand', versandart: { text: 'Spedition', weg: 'spedition' }, hinweise: ['ohne_avis'] }), direkt: true }).text;
  assert.match(sped, /Der Versand erfolgt per Spedition\.\n\nDie Zustellung wird nicht vorab angekündigt\./);
  assert.doesNotMatch(sped, /Paketdienst/);
});

test('Kundentext: mehrere Artikel mit demselben Termin stehen in einem Satz', () => {
  const auskunft = abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk() } });
  const zwei = abKundenNachricht({ orderName: '#1001', posten: [{ artikel: ['Teppich A', 'Teppich B'], auskunft, direkt: true }] }).text;
  assert.match(zwei, /Ihre Artikel „Teppich A“ und „Teppich B“ verlassen das Werk voraussichtlich Ende der Kalenderwoche 51 \(bis 18\.12\.\) und kommen dann direkt zu Ihnen\./);
  const drei = abKundenNachricht({ orderName: '#1001', posten: [{ artikel: ['A', 'B', 'C'], auskunft, direkt: false }] }).text;
  assert.match(drei, /Ihre Artikel „A“, „B“ und „C“ verlassen das Werk/);
  assert.match(abKundenNachricht({ orderName: '#1001', posten: [{ artikel: [], auskunft, direkt: false }] }).text, /Ihre Ware verlässt das Werk/);
});

test('Anlieferung sagt, wo: bei uns oder beim Kunden - wenn der Lieferweg bekannt ist', () => {
  assert.equal(terminInWorten('2026-12-18', { art: 'ankunft' }), 'Anlieferung 18.12.2026');
  assert.equal(terminInWorten('2026-12-18', { art: 'ankunft' }, { direkt: false }), 'Anlieferung bei uns 18.12.2026');
  assert.equal(terminInWorten('2026-12-18', { art: 'ankunft', ungefaehr: true }, { direkt: true }), 'Anlieferung beim Kunden ca. 18.12.2026');
  assert.equal(terminInWorten('2026-12-18', { art: 'versand' }, { direkt: true }), 'Versand ab Werk 18.12.2026');
});

test('abErwartetBis: der Termin selbst, bei Versand ab Werk plus Laufzeit', () => {
  assert.equal(abErwartetBis('2026-12-18', { art: 'ankunft' }), '2026-12-18');
  assert.equal(abErwartetBis('2026-12-18', null), '2026-12-18');
  assert.equal(abErwartetBis('2026-12-18', { art: 'versand', versandart: { text: 'UPS', weg: 'paket' } }), '2026-12-21');
  assert.equal(abErwartetBis('2026-12-18', { art: 'versand', versandart: { text: 'Spedition', weg: 'spedition' } }), '2026-12-24');
  assert.equal(abErwartetBis('2026-12-18', { art: 'versand' }), '2026-12-22');
  assert.equal(abErwartetBis('kein Tag', { art: 'versand' }), null);
});

test('Nachricht fuer eine ganze Bestellung: gleiche Auskunft und gleicher Weg in einem Satz, ohne Termin keine Nachricht', () => {
  const eintrag = { status: 'bestellt', belegvermerke: { ab: vermerk() } };
  const z = (status) => ({ orderName: '#1001', kundenname: 'Erika Mustermann', auftrag: { positionen: Object.keys(status).map((id, i) => ({ lineItemId: id, titel: `Teppich ${'ABC'[i]}` })) }, positionsstatus: status });
  assert.match(abKundenNachrichtFuer(z({ l1: eintrag }), { direktVon: () => true }).text, /Ihr Artikel „Teppich A“ verlässt das Werk[^\n]+direkt zu Ihnen/);
  assert.match(abKundenNachrichtFuer(z({ l1: eintrag, l2: eintrag })).text, /Ihre Ware verlässt das Werk[^\n]+Sobald die Ware bei uns ist/);
  assert.match(abKundenNachrichtFuer(z({ l1: eintrag, l2: eintrag, l3: { status: 'bestellt' } })).text, /Ihre Artikel „Teppich A“ und „Teppich B“ verlassen das Werk/);
  // Verschiedener Weg bei gleichem Termin: zwei Saetze.
  assert.match(abKundenNachrichtFuer(z({ l1: eintrag, l2: eintrag }), { direktVon: p => p.lineItemId === 'l1' }).text, /Ihr Artikel „Teppich A“[^\n]+direkt zu Ihnen[^\n]*\nIhr Artikel „Teppich B“[^\n]+bei uns ist/);
  assert.equal(abKundenNachrichtFuer(z({ l1: { status: 'bestellt' } })), null);
  assert.equal(abKundenNachrichtFuer(null), null);
});

test('Kundentext: "abgestellt wird sie nicht" nur, wenn die AB eine Ablage ausschliesst', () => {
  const mit = hinweise => abKundenNachricht({ orderName: '#1001', direkt: true,
    auskunft: abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk({ angaben: { ...vermerk().angaben, hinweise } }) } }) }).text;
  assert.match(mit(['annahme_noetig']), /Bitte sorgen Sie dafür, dass jemand die Lieferung annehmen kann\.\n/);
  assert.doesNotMatch(mit(['annahme_noetig']), /abgestellt/);
  assert.match(mit(['keine_ablage']), /annehmen kann – abgestellt wird sie nicht\./);
});

test('Schon mitgeteilt? Verglichen wird je Termin - eine Teillieferung kuerzt den Vermerk, aendert aber nichts fuer den Kunden', () => {
  const V = KUNDE_INFORMIERT_VERMERK;
  assert.deepEqual(vermerkTermine(`${V}: Anlieferung bei uns 27.11.2026 · Versand ab Werk ca. Ende KW 51 (bis 18.12.)`), ['Anlieferung bei uns 27.11.2026', 'Versand ab Werk ca. Ende KW 51 (bis 18.12.)']);
  assert.deepEqual(vermerkTermine('Kunde hat angerufen'), []);
  assert.deepEqual(vermerkTermine(null), []);
  const beide = `${V}: Anlieferung bei uns 27.11.2026 · Versand ab Werk ca. Ende KW 51 (bis 18.12.)`;
  const rest = `${V}: Versand ab Werk ca. Ende KW 51 (bis 18.12.)`;
  assert.equal(terminSchonMitgeteilt(beide, beide), true);
  assert.equal(terminSchonMitgeteilt(`${V}:  Versand ab Werk ca. Ende KW 51  (bis 18.12.) `, rest), true, 'Leerzeichen zaehlen nicht');
  assert.equal(terminSchonMitgeteilt(beide, rest), true, 'Position 1 ist angekommen: der Rest ist bekannt');
  assert.equal(terminSchonMitgeteilt(rest, beide), false, 'ein Termin kam dazu');
  assert.equal(terminSchonMitgeteilt(rest, `${V}: Versand ab Werk KW 2 (11.01.–15.01.)`), false, 'Termin geaendert');
  assert.equal(terminSchonMitgeteilt('', rest), false);
  assert.equal(terminSchonMitgeteilt(rest, ''), false, 'ohne Termin von heute gibt es nichts mitzuteilen');
});

test('Nachricht nennt ihre Tage; ein abgelaufener Termin wird erkannt (am Tag selbst noch nicht)', () => {
  const n = abKundenNachricht({ orderName: '#1', posten: [
    { artikel: 'Teppich A', auskunft: abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk({ liefertermin: '2026-11-27', angaben: { art: 'ankunft' } }) } }) },
    { artikel: 'Teppich B', auskunft: abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk() } }) },
  ] });
  assert.equal(n.tage.length, 2);
  assert.equal(n.tage[0], '2026-11-27');
  assert.equal(terminVorbei(n, '2026-11-27'), null);
  assert.equal(terminVorbei(n, '2026-11-28'), '2026-11-27');
  assert.equal(terminVorbei(n, '2027-06-01'), '2026-11-27', 'der frueheste abgelaufene Tag');
  assert.equal(terminVorbei(n, 'heute'), null);
  assert.equal(terminVorbei(null, '2026-11-28'), null);
});
