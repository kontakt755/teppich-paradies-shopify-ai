import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  auswerten, ausschlussLesen, bandVon, datenalter, dezimalzahl, doppelungen, ganzzahl, kennzahlen, konsolentext, langzeit,
  leseTabelle, ortVon, positionLesen, rankingchancen, ruhezeitenAktiv, tagPlus, verbinde,
} from '../lib/seo-monitor.mjs';
import { abfrage, abfrageKoerper, abrufen, fehlendeMonate, propertyWaehlen, SCOPE, ZEILEN_JE_ANTWORT } from '../lib/search-console.mjs';
import { schluessel } from '../lib/schreibweisen.mjs';
import { argumente, leseMonate, leseSatz, rechne } from '../scripts/seo-monitor.mjs';

// Alle Suchanfragen, Seiten und Zahlen sind ausgedacht. Echte Suchdaten gehoeren nie ins Repository.

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-seo-'));
const z = (name, klicks, impressionen, position) => ({ name, klicks, impressionen, position });
const js = (seite, suchanfrage, impressionen, position, klicks = 0) => ({ seite: `https://beispiel.test${seite}`, suchanfrage, klicks, impressionen, position });
const tageAb = (von, n, werte = () => ({ klicks: 1, impressionen: 10, position: 5 })) => Array.from({ length: n }, (_, i) => ({ tag: tagPlus(von, i), ...werte(i) }));

test('Zahlen: deutsche und englische Schreibweise', () => {
  for (const [t, soll] of [['1234', 1234], ['1.234', 1234], ['1,234', 1234], ['1.234.567', 1234567], ['1234.0', 1234], ['1 234', 1234], ['0', 0], ['', null], ['–', null]]) assert.equal(ganzzahl(t), soll, `ganzzahl ${t}`);
  for (const [t, soll] of [['9,19', 9.19], ['9.19', 9.19], ['1.234,5', 1234.5], ['1,234.5', 1234.5], ['1,73 %', 1.73], ['12', 12], ['abc', null], ['-3', null]]) assert.equal(dezimalzahl(t), soll, `dezimalzahl ${t}`);
});

test('Position: als Datum gespeicherte Werte werden nicht geraten', () => {
  assert.equal(positionLesen('01.07'), 1.07, 'angezeigter Text "01.07" ist 1,07');
  assert.equal(positionLesen('07.05'), 7.05);
  assert.equal(positionLesen('8.5'), 8.5);
  assert.equal(positionLesen('8,5'), 8.5);
  for (const verloren of ['08.05.2026', '08.05.26', '2026-05-08', '8. Mai', '46150', '0', '']) assert.equal(positionLesen(verloren), null, verloren);
});

test('Tabellen: Art aus der Kopfzeile, deutsch und englisch, Komma, Semikolon, BOM', () => {
  assert.equal(leseTabelle('\ufeffHäufigste Suchanfragen,Klicks,Impressionen,CTR,Position\r\n"testboden, blau",2,"1.200","0,17%","9,5"\r\n').art, 'suchanfragen');
  assert.deepEqual(leseTabelle('Top queries,Clicks,Impressions,CTR,Position\ntestboden,2,"1,200",0.17%,9.5').zeilen, [z('testboden', 2, 1200, 9.5)]);
  assert.deepEqual(leseTabelle('Die häufigsten Seiten;Klicks;Impressionen;CTR;Position\nhttps://beispiel.test/a;1;10;10 %;3,25').zeilen, [z('https://beispiel.test/a', 1, 10, 3.25)]);
  assert.deepEqual(leseTabelle('Datum,Klicks,Impressionen,CTR,Position\n2099-03-02,1,10,10,4\n01.03.2099,2,20,10,5').zeilen.map(t => t.tag), ['2099-03-01', '2099-03-02'], 'sortiert, beide Datumsformen');
  assert.equal(leseTabelle('seite,suchanfrage,klicks,impressionen,ctr,position\n/a,x,1,10,0.1,3').art, 'je-seite');
  for (const fremd of ['', 'Gerät,Klicks,Impressionen,CTR,Position\nMobil,1,2,3,4', 'Land,Einwohner\nX,1']) assert.equal(leseTabelle(fremd).art, null);
  assert.equal(leseTabelle('Suchanfragen,Klicks,Impressionen,CTR,Position\na,1,30,3,8. Mai\nb,1,30,3,4').unlesbarePositionen, 1);
});

test('Tabellen: Umbruch in einer Adresse gibt keine Zeile mit falschen Zahlen', () => {
  const t = leseTabelle('Seiten,Klicks,Impressionen,CTR,Position\n"https://beispiel.test/a?produkt=Test \n41, 400 \ncm",1,97,1,3\n/b,2,20,10,4');
  assert.deepEqual(t.zeilen.map(x => [x.klicks, x.impressionen]), [[1, 97], [2, 20]]);
  assert.match(t.zeilen[0].name, /^https:.* 41, 400 {2}cm$/);
});

test('Vergleichsexport: neuer Zeitraum aus den Daten im Kopf, 0 heisst nicht unlesbar', () => {
  const zeile = (a, b) => `Seiten,${a} Klicks,${b} Klicks,${a} Impressionen,${b} Impressionen,${a} CTR,${b} CTR,${a} Position,${b} Position`;
  const neuZuerst = leseTabelle(`${zeile('25.11.98 - 22.12.98', '28.10.98 - 24.11.98')}\n/a,5,0,50,0,10,0,4,0`);
  assert.equal(neuZuerst.art, 'vergleich-seiten');
  assert.deepEqual(neuZuerst.zeitraum.neu, { von: '2098-11-25', bis: '2098-12-22' });
  assert.deepEqual(neuZuerst.zeilen[0].alt, { klicks: 0, impressionen: 0, position: null });
  assert.equal(neuZuerst.unlesbarePositionen, 0);
  const altZuerst = leseTabelle(`${zeile('28.10.98 - 24.11.98', '25.11.98 - 22.12.98')}\n/a,0,5,0,50,0,10,0,4`);
  assert.equal(altZuerst.zeilen[0].neu.klicks, 5);
});

test('Kennzahlen: 28 gegen 28 Tage, Position nach Einblendungen gewichtet', () => {
  const k = kennzahlen(tageAb('2099-01-01', 60, i => (i < 32 ? { klicks: 1, impressionen: 100, position: 10 } : { klicks: 2, impressionen: i === 59 ? 300 : 100, position: i === 59 ? 2 : 10 })));
  assert.equal(k.neu.bis, '2099-03-01');
  assert.equal(k.neu.von, '2099-02-02');
  assert.equal(k.alt.bis, '2099-02-01');
  assert.deepEqual([k.neu.klicks, k.alt.klicks, k.neu.impressionen, k.vergleichbar], [56, 28, 3000, true]);
  assert.equal(k.neu.position, 9.2, '(27 x 100 x 10 + 300 x 2) / 3000');
  assert.equal(kennzahlen(tageAb('2099-01-01', 40)).vergleichbar, false, 'zu wenige Tage davor: kein Vergleich');
  assert.equal(kennzahlen([]), null);
});

test('Datenalter: Warnung erst nach 35 Tagen', () => {
  assert.deepEqual(datenalter('2099-01-01', '2099-02-05'), { tage: 35, veraltet: false });
  assert.deepEqual(datenalter('2099-01-01', '2099-02-06'), { tage: 36, veraltet: true });
  assert.deepEqual(datenalter(null, '2099-02-06'), { tage: null, veraltet: false });
});

test('Rankingchancen: Baender, Ausschluss, Hinweise, Reihenfolge', () => {
  assert.deepEqual([3.5, 3.6, 10.5, 20.5, 30.5, 30.6].map(bandVon), ['1-3', '4-10', '4-10', '11-20', '21-30', null]);
  const { zeilen, baender } = rankingchancen([
    z('spitze', 40, 100, 1), z('drittes muster kaufen', 10, 100, 3),
    z('testware kaufen', 0, 200, 8), z('testware allgemein', 0, 200, 8.1), z('testboden münchen', 0, 900, 9), z('test carpet', 0, 900, 9),
    z('teppich paradies', 5, 500, 1), z('selten', 0, 19, 5), z('weit weg', 0, 900, 40), z('ohne platz', 0, 900, null),
  ], [js('/', 'spitze', 90, 1), js('/collections/testware', 'testware kaufen', 150, 8), js('/pages/nur-hier', 'nur im seitenexport', 60, 15)]);
  const von = n => zeilen.find(x => x.suchanfrage === n);
  assert.deepEqual(['teppich paradies', 'selten', 'weit weg', 'ohne platz'].filter(von), []);
  assert.equal(zeilen[0].suchanfrage, 'testware kaufen', 'Kaufabsicht vor allgemeiner Suche');
  assert.equal(von('testware kaufen').seite, '/collections/testware');
  assert.equal(von('spitze').hinweis, 'Kartenpaket vermutet');
  assert.deepEqual([von('testboden münchen').hinweis, von('testboden münchen').punkte], ['ortsfremd', 0]);
  assert.deepEqual([von('test carpet').hinweis, von('test carpet').punkte], ['fremdsprachig', 0]);
  assert.equal(von('nur im seitenexport').band, '11-20');
  assert.equal(Object.values(baender).reduce((s, b) => s + b.themen, 0), zeilen.length, 'Zaehler und Liste zaehlen dieselbe Menge');
});

test('Suchvolumen hebt die Reihenfolge, fehlt es, bleibt das Feld leer', () => {
  const q = [z('a b c', 0, 100, 8), z('d e f', 0, 100, 8)];
  const { zeilen } = rankingchancen(q, [], new Map([['d e f', { volumen_monat: 10000, intention: 'Orientierung' }], ['a b c', { volumen_monat: null }]]));
  assert.deepEqual(zeilen.map(x => [x.suchanfrage, x.punkte, x.volumen]), [['d e f', 150, 10000], ['a b c', 100, null]]);
  const riesig = rankingchancen([z('d e f', 0, 100, 8)], [], new Map([['d e f', { volumen_monat: 9000000 }]])).zeilen[0];
  assert.equal(riesig.punkte, 150, 'der Zuschlag endet bei 1,5');
});

test('Punkte: gut geklickte Suchanfrage auf Platz 10 steht vor einer kleineren ohne Klick', () => {
  const { zeilen } = rankingchancen([z('testware rot kaufen', 0, 300, 10), z('testware blau kaufen', 40, 1000, 10)]);
  assert.deepEqual(zeilen.map(x => [x.suchanfrage, x.punkte]), [['testware blau kaufen', 1500], ['testware rot kaufen', 450]]);
  const naehe = rankingchancen([z('eins lang genug', 9, 100, 2), z('zwei lang genug', 9, 100, 5), z('drei lang genug', 9, 100, 15), z('vier lang genug', 9, 100, 25)]).zeilen;
  assert.deepEqual(naehe.map(x => [x.band, x.punkte]), [['4-10', 100], ['11-20', 70], ['21-30', 35], ['1-3', 30]]);
});

test('Schreibweisen: gleiche Suche ist ein Thema, Wortgrenzen auch vor Umlauten', () => {
  assert.equal(schluessel('Teppiche nach mass'), schluessel('teppich nach maß'));
  assert.equal(schluessel('vinylboden von der rolle'), schluessel('rollenware vinylböden'));
  assert.notEqual(schluessel('teppich rot'), schluessel('teppich blau'));
  assert.equal(schluessel('läufer 3 m breit'), '3m läufer');
  assert.equal(schluessel('3 mäntel'), '3 mäntel', 'kein Meter: hinter dem m geht das Wort weiter');
});

test('Rankingchancen: zwei Schreibweisen werden ein Thema mit gemeinsamen Zahlen', () => {
  const { zeilen } = rankingchancen(
    [z('teppiche nach mass', 1, 10, 20), z('teppich nach maß', 3, 30, 8), z('teppich nach mass', 0, 5, null)],
    [js('/collections/a', 'teppich nach maß', 16, 8), js('/collections/b', 'teppiche nach mass', 9, 20), js('/collections/b', 'teppich nach maß', 10, 9)],
    new Map([['teppich nach maß', { volumen_monat: 100, intention: 'Info' }], ['teppiche nach mass', { volumen_monat: 1000, intention: 'Kauf' }]]),
  );
  assert.equal(zeilen.length, 1);
  const { suchanfrage, klicks, impressionen, position, volumen, absicht, seite, schreibweisen, zusammengelegtMit } = zeilen[0];
  assert.deepEqual([suchanfrage, klicks, impressionen, position, volumen, absicht], ['teppich nach maß', 4, 45, 11, 1000, 'Kauf']);
  assert.equal(seite, '/collections/b', 'Seiten zaehlen ueber alle Schreibweisen');
  assert.deepEqual([schreibweisen, zusammengelegtMit], [3, [{ suchanfrage: 'teppiche nach mass', impressionen: 10 }, { suchanfrage: 'teppich nach mass', impressionen: 5 }]]);
  assert.equal(rankingchancen([z('teppiche nach mass', 0, 9, 8), z('teppich nach maß', 0, 10, 8)]).zeilen.length, 0, 'unter 20 Einblendungen je Thema');
});

test('Platz 1 bis 3 fast ohne Klick wird abgewertet, mit Klicks nicht', () => {
  const { zeilen } = rankingchancen([z('testware in gross kaufen', 0, 200, 1.5), z('testware in klein kaufen', 2, 200, 1.5), z('testware in mittel kaufen', 0, 99, 1.5)]);
  const von = n => zeilen.find(x => x.suchanfrage === `testware in ${n} kaufen`);
  assert.deepEqual([von('gross').punkte, von('gross').hinweis], [27, 'Platz 1–3 fast ohne Klick: vermutlich Karten- oder Bildtreffer']);
  assert.deepEqual([von('klein').punkte, von('klein').hinweis], [90, '']);
  assert.equal(von('mittel').hinweis, '', 'unter 100 Einblendungen sagt null Klicks nichts');
});

test('Ausschlussliste: 0 Punkte mit Grund, auch ueber eine andere Schreibweise', () => {
  const liste = ausschlussLesen('\ufeffsuchanfrage;grund\r\nTestwaren Alt;Aktion vorbei, seit Mai\r\nohne grund\r\n\r\n');
  assert.deepEqual([...liste], [['testwaren alt', 'Aktion vorbei, seit Mai'], ['ohne grund', 'von Hand ausgeschlossen']]);
  const { zeilen } = rankingchancen([z('teppich alt', 5, 500, 8), z('teppiche alt', 0, 20, 8), z('teppich neu', 0, 30, 8)], [], new Map(), ausschlussLesen('teppiche alt;Aktion vorbei'));
  assert.deepEqual(zeilen.map(x => [x.suchanfrage, x.punkte, x.hinweis]), [['teppich neu', 30, ''], ['teppich alt', 0, 'Aktion vorbei']]);
});

test('Ort: mehrteilige Orte, Wortgrenzen', () => {
  assert.equal(ortVon('boden hohen neuendorf'), 'regional');
  assert.equal(ortVon('boden Ulm'), 'ortsfremd');
  assert.equal(ortVon('ulmenboden'), '');
});

test('Doppelungen: Schwellen, Gruppe nach Seitenpaar, staerkste zuerst', () => {
  const d = doppelungen([
    js('/collections/a', 'eins', 100, 5), js('/collections/b', 'eins', 50, 8),
    js('/collections/b', 'zwei', 30, 8), js('/collections/a', 'zwei', 20, 9),
    js('/', 'drei', 100, 2), js('/pages/x', 'drei', 14, 20), // 14 von 114 = 12 %: zu wenig
    js('/', 'vier', 20, 2), js('/pages/x', 'vier', 9, 20), // unter 10 Einblendungen
    js('/', 'teppichparadies', 100, 1), js('/pages/x', 'teppichparadies', 90, 1),
    js('/blogs/r/y', 'fünf', 20, 6), js('/collections/a', 'fünf', 20, 12),
  ]);
  assert.equal(d.faelle, 3);
  assert.equal(d.paare.length, 2);
  assert.deepEqual([d.paare[0].a, d.paare[0].b, d.paare[0].art, d.paare[0].impressionen], ['/collections/a', '/collections/b', 'Kategorie gegen Kategorie', 200]);
  assert.deepEqual(d.paare[0].faelle[1].a, { impressionen: 20, position: 9 }, 'Werte haengen an der Seite, nicht an der Reihenfolge');
  assert.equal(d.paare[1].art, 'Ratgeber gegen Verkaufsseite');
});

test('Doppelungen: Lesart aus dem Vergleich mit der Suchanfrage insgesamt, Einblendungen nur der beiden Seiten', () => {
  const seiten = q => [js('/collections/a', q, 60, 5), js('/collections/b', q, 40, 8), js('/collections/c', q, 20, 9)];
  const d = doppelungen([...seiten('zusammen'), ...seiten('grenze'), ...seiten('fehlt')], [z('zusammen', 0, 100, 5), z('grenze', 0, 110, 5)]);
  assert.deepEqual(d.paare[0].faelle.map(f => [f.suchanfrage, f.lesart, f.impressionen]), [['zusammen', 'gemeinsam angezeigt', 100], ['grenze', 'Konkurrenz möglich', 100], ['fehlt', 'nicht bestimmbar', 100]]);
  assert.equal(d.paare[0].impressionen, 300);
  assert.deepEqual(d.lesarten, { 'Konkurrenz möglich': 1, 'gemeinsam angezeigt': 1, 'nicht bestimmbar': 1 });
});

test('Gewinner und Verlierer: Seiten verlieren erst ab 100 Einblendungen', () => {
  const v = (name, neu, alt) => ({ name: `https://beispiel.test${name}`, neu: z('', 0, neu, 5), alt: z('', 0, alt, alt ? 6 : null) });
  const e = auswerten({ vergleichSeiten: { zeitraum: null, zeilen: [v('/a', 10, 99), v('/b', 10, 100), v('/c', 500, 0), v('/d', 5, 5)] } });
  assert.deepEqual(e.veraenderung.seiten.verlierer.map(x => [x.name, x.diff]), [['/b', -90]]);
  assert.deepEqual(e.veraenderung.seiten.gewinner.map(x => [x.name, x.diff, x.positionAlt]), [['/c', 500, null]]);
});

test('Langzeit: unter sieben vollen Monaten nur der Hinweis, danach Vormonat und Vorjahr', () => {
  const seiten = n => [z('https://beispiel.test/a', 1, n, 5)];
  const monat = i => new Date(Date.UTC(2026, 9 + i, 1)).toISOString().slice(0, 7);
  const bis = n => Object.fromEntries([['2026-09', seiten(1)], ...Array.from({ length: n }, (_, i) => [monat(i), seiten(1000 - 50 * i)])]);
  assert.deepEqual(langzeit(bis(6)), { bereit: false, monate: 6, noetig: 7, datenAb: '2026-09-24' }, 'der angebrochene September zaehlt nicht');
  const sieben = langzeit(bis(7));
  assert.deepEqual([sieben.monat, sieben.vormonat.monat, sieben.vormonat.verlierer[0].diff, sieben.vorjahr], ['2027-04', '2027-03', -50, null]);
  assert.equal(langzeit(bis(13)).vorjahr.monat, '2026-10');
  const luecke = bis(8); delete luecke['2027-04'];
  assert.equal(langzeit(luecke).vormonat, null, 'fehlt der Vormonat, wird nicht gegen einen aelteren verglichen');
});

test('Ruhezeiten: nur laufende, nach Datum, unvollstaendige gemeldet', () => {
  const r = ruhezeitenAktiv({ ruhezeiten: [{ adresse: '/b', bis: '2099-02-01', grund: 'Titeltest' }, { adresse: '/a', bis: '01.01.2099', grund: 'Titeltest' }, { adresse: '/alt', bis: '2098-12-31', grund: 'x' }, { adresse: '/c', bis: 'bald', grund: 'x' }, { bis: '2099-02-01', grund: 'x' }] }, '2099-01-01');
  assert.deepEqual(r.eintraege.map(x => [x.adresse, x.bis]), [['/a', '2099-01-01'], ['/b', '2099-02-01']]);
  assert.equal(r.unvollstaendig, 2);
  assert.deepEqual(ruhezeitenAktiv(null, '2099-01-01'), { eintraege: [], unvollstaendig: 0 });
});

test('Leere Daten: keine Fehler, keine erfundenen Zahlen', () => {
  const e = auswerten({});
  assert.deepEqual([e.kennzahlen, e.chancen, e.doppelungen, e.veraenderung, e.stand.bis], [null, null, null, null, null]);
  assert.match(konsolentext(e, '2099-01-01'), /Daten bis unbekannt/);
  assert.deepEqual(rankingchancen([]).zeilen, []);
});

/* ---- Dateien ---------------------------------------------------------------------------------- */

const KOPF_Q = 'Häufigste Suchanfragen,Klicks,Impressionen,CTR,Position';
const tageCsv = (von, n) => ['Datum,Klicks,Impressionen,CTR,Position', ...tageAb(von, n).map(t => `${t.tag},1,10,10,5`)].join('\n');

test('Ordner lesen: Export einer einzelnen Seite zaehlt als Seite, nicht als ganzer Shop', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'gesamt')); fs.mkdirSync(path.join(dir, 'eine-seite'));
  fs.writeFileSync(path.join(dir, 'gesamt', 'Suchanfragen.csv'), `${KOPF_Q}\nalles,3,300,1,4`);
  fs.writeFileSync(path.join(dir, 'gesamt', 'Filter.csv'), 'Filtern,Wert\nSuchtyp,Web\nDatum,Letzte 3 Monate');
  fs.writeFileSync(path.join(dir, 'eine-seite', 'Suchanfragen.csv'), `${KOPF_Q}\nnur hier,1,30,3,8. Mai\nauch hier,1,30,3,4`);
  fs.writeFileSync(path.join(dir, 'eine-seite', 'Diagramm.csv'), tageCsv('2099-01-01', 3));
  fs.writeFileSync(path.join(dir, 'eine-seite', 'Filter.csv'), 'Filtern,Wert\nSeite,=https://beispiel.test/pages/x');
  const satz = leseSatz(dir);
  assert.deepEqual(satz.suchanfragen.zeilen.map(x => x.name), ['alles']);
  assert.equal(satz.tage, undefined);
  assert.deepEqual(satz.jeSeite.map(x => [x.seite, x.suchanfrage]), [['https://beispiel.test/pages/x', 'nur hier'], ['https://beispiel.test/pages/x', 'auch hier']]);
  assert.match(satz.hinweise[0], /^1 Positionen sind als Datum gespeichert/);
  assert.equal(leseSatz(path.join(dir, 'gibt-es-nicht')).leer, true);
});

test('Lauf: neuerer Satz gewinnt, Ergebnis nur fuer den Benutzer lesbar, ohne Tabellen bleibt alles stehen', () => {
  const dir = tmp();
  assert.equal(rechne(dir), null);
  assert.equal(fs.existsSync(path.join(dir, 'auswertung.json')), false);
  for (const [ordner, von] of [['abruf', '2099-01-01'], ['export', '2099-02-01']]) { fs.mkdirSync(path.join(dir, ordner)); fs.writeFileSync(path.join(dir, ordner, 'tage.csv'), tageCsv(von, 60)); }
  const e = rechne(dir);
  assert.equal(e.quelle, 'export');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'auswertung.json'), 'utf8')).stand.bis, '2099-04-01');
  assert.equal(fs.statSync(path.join(dir, 'auswertung.json')).mode & 0o077, 0);
  fs.writeFileSync(path.join(dir, 'export', 'suchanfragen.csv'), `${KOPF_Q}\ntestware,1,50,2,8`);
  fs.writeFileSync(path.join(dir, 'rankingchancen-ausschluss.csv'), 'suchanfrage;grund\ntestware;Aktion vorbei');
  assert.deepEqual(rechne(dir).chancen.zeilen.map(x => [x.punkte, x.hinweis]), [[0, 'Aktion vorbei']]);
  fs.writeFileSync(path.join(dir, 'suchvolumen.json'), '{kaputt');
  assert.throws(() => rechne(dir), /beschädigt/, 'kaputte Datei ist nicht dasselbe wie keine');
});

test('Argumente: Unbekanntes bricht ab', () => {
  assert.deepEqual(argumente(['--abrufen']), { abrufen: true, anmelden: false, ordner: null });
  assert.throws(() => argumente(['--abruf']), /Unbekanntes/);
  assert.throws(() => argumente(['--ordner']), /unvollständig/);
});

/* ---- Search Console (ausgedachte Antworten, kein Netz) ------------------------------------------- */

const antwort = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });

test('Abfrage: nur Leserecht, Aufbau, Blaettern, ein Wiederholungsversuch', async () => {
  assert.match(SCOPE, /webmasters\.readonly$/);
  assert.deepEqual(abfrageKoerper({ von: '2099-01-01', bis: '2099-01-28', dimensionen: ['query'] }), { startDate: '2099-01-01', endDate: '2099-01-28', dimensions: ['query'], type: 'web', dataState: 'final', rowLimit: 25000, startRow: 0 });
  const rufe = [];
  const holen = async (url, o) => {
    rufe.push([url, JSON.parse(o.body).startRow]);
    if (rufe.length === 1) return antwort({}, 503);
    return antwort({ rows: Array.from({ length: rufe.length === 2 ? ZEILEN_JE_ANTWORT : 2 }, (_, i) => ({ keys: [`q${i}`], clicks: 1, impressions: 2, position: 3 })) });
  };
  const zeilen = await abfrage('sc-domain:beispiel.test', 'platzhalter', { von: '2099-01-01', bis: '2099-01-28', dimensionen: ['query'] }, { holen });
  assert.equal(zeilen.length, ZEILEN_JE_ANTWORT + 2);
  assert.deepEqual(rufe.map(r => r[1]), [0, 0, ZEILEN_JE_ANTWORT]);
  assert.match(rufe[0][0], /sites\/sc-domain%3Abeispiel\.test\/searchAnalytics\/query$/);
  await assert.rejects(abfrage('x', 't', { dimensionen: [] }, { holen: async () => antwort({ error: { message: 'API ausgeschaltet' } }, 403) }), /403: API ausgeschaltet/);
});

test('Property: Domain vor Adresse, fremde und unbestaetigte nie', () => {
  const s = (siteUrl, permissionLevel = 'siteOwner') => ({ siteUrl, permissionLevel });
  assert.equal(propertyWaehlen([s('https://www.beispiel.test/'), s('sc-domain:beispiel.test')], 'beispiel.test'), 'sc-domain:beispiel.test');
  assert.equal(propertyWaehlen([s('https://www.beispiel.test/')], 'beispiel.test'), 'https://www.beispiel.test/');
  assert.equal(propertyWaehlen([s('https://beispiel.test.fremd.test/'), s('sc-domain:beispiel.test', 'siteUnverifiedUser')], 'beispiel.test'), null);
});

test('Monate: nur volle seit Datenbeginn, vorhandene nicht noch einmal', () => {
  assert.deepEqual(fehlendeMonate('2026-12-22').map(m => m.monat), ['2026-10', '2026-11']);
  assert.deepEqual(fehlendeMonate('2026-12-31', ['2026-10']), [{ monat: '2026-11', von: '2026-11-01', bis: '2026-11-30' }, { monat: '2026-12', von: '2026-12-01', bis: '2026-12-31' }]);
});

test('Abruf: Antworten werden zu denselben Tabellen, die der Monitor aus Exporten liest', async () => {
  const holen = async (url, o) => {
    const { startDate, endDate, dimensions } = JSON.parse(o.body);
    const zeile = (keys, impressions, position) => ({ keys, clicks: 1, impressions, ctr: 0, position });
    if (dimensions[0] === 'date') return antwort({ rows: tageAb('2026-10-01', 92).map(t => zeile([t.tag], 10, 4.444)) });
    if (dimensions.length === 2) return antwort({ rows: [zeile(['https://beispiel.test/collections/a', 'test, "blau"'], 40, 8.5), zeile(['https://beispiel.test/collections/b', 'test, "blau"'], 30, 12)] });
    if (dimensions[0] === 'query') return antwort({ rows: [zeile(['test, "blau"'], 70, 8.5)] });
    return antwort({ rows: endDate === '2026-12-31' && startDate === '2026-12-04' ? [zeile(['https://beispiel.test/collections/a'], 20, 5)] : [zeile(['https://beispiel.test/collections/b'], 150, 6)] });
  };
  const r = await abrufen({ property: 'sc-domain:beispiel.test', token: 'platzhalter', heute: '2027-01-03', vorhandeneMonate: ['2026-10'], holen });
  assert.equal(r.bis, '2026-12-31');
  assert.deepEqual(Object.keys(r.monate), ['2026-11', '2026-12']);
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'abruf')); fs.mkdirSync(path.join(dir, 'monate'));
  for (const [name, text] of Object.entries(r.dateien)) fs.writeFileSync(path.join(dir, 'abruf', name), text);
  for (const [monat, text] of Object.entries(r.monate)) fs.writeFileSync(path.join(dir, 'monate', `${monat}-seiten.csv`), text);
  assert.deepEqual(Object.keys(leseMonate(path.join(dir, 'monate'))), ['2026-11', '2026-12']);
  const e = rechne(dir);
  assert.equal(e.quelle, 'abruf');
  assert.deepEqual(e.hinweise, []);
  assert.deepEqual([e.kennzahlen.neu.klicks, e.kennzahlen.vergleichbar, e.kennzahlen.neu.position], [28, true, 4.4]);
  assert.deepEqual(e.chancen.zeilen.map(x => [x.suchanfrage, x.position]), [['test, "blau"', 8.5]]);
  assert.equal(e.doppelungen.paare.length, 1);
  assert.deepEqual(e.veraenderung.zeitraum.alt, { von: '2026-11-06', bis: '2026-12-03' });
  assert.deepEqual([e.veraenderung.seiten.gewinner[0].name, e.veraenderung.seiten.verlierer[0].name], ['/collections/a', '/collections/b']);
  assert.equal(e.langzeit.monate, 2);
});

test('Verbinden: Seite nur in einem Zeitraum zaehlt im anderen 0', () => {
  assert.deepEqual(verbinde([z('a', 1, 10, 5)], [z('b', 2, 20, 6)]).map(x => [x.name, x.neu.impressionen, x.alt.impressionen]), [['a', 10, 0], ['b', 0, 20]]);
});
