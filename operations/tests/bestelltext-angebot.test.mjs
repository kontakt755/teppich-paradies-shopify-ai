import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nurTemp, tempOrdner } from './_tempordner.mjs';
import path from 'node:path';
import { fuerAnsicht, artikelIndex, artikelFinden, bestelltexte, bestellmasse, positionsArt, alsText, ladenKommission, OHNE_KOMMISSION, VORHER_PRUEFEN } from '../lib/bestelltext-angebot.mjs';
import { legeAngenommeneAb, leseAngenommene, bestelltextAktiv, angenommenPfad } from '../lib/angenommene-angebote.mjs';
import { dienstEinstellungenPfad } from '../lib/lexware-angebote.mjs';
import { pruefeStammdaten, bestellmail } from '../lib/lieferanten.mjs';
import { angebotsNummern } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';
import { main } from '../scripts/angebot-bestelltext.mjs';

// Alles erfunden: Kunden, Artikel, Nummern, Lieferanten.
const v = (o) => ({ id: `v-${o.einkauf?.artikelnummer}`, farbe: 'Grau (012)', ...o });
const ek = (lieferant, artikelnummer, farbnummer, produktname, kollektion, bestelleinheit = 'lfm') => ({ lieferant, artikelnummer, farbnummer, produktname, kollektion, bestelleinheit });
const LEXIKON = { produkte: [
  { titel: 'Zorana Teppichboden 400cm 500cm', handle: 'zorana', produktgruppe: 'Teppichboden', varianten: [
    v({ rollenbreiteM: 4, einkauf: ek('A', 'XTEP4_012', '012', 'Teppichboden Testflor 400 cm Probe 28', 'Probe 28') }),
    v({ rollenbreiteM: 5, einkauf: ek('A', 'XTEP5_012', '012', 'Teppichboden Testflor 500 cm Probe 28', 'Probe 28') }),
    v({ rollenbreiteM: 4, farbe: 'Rot (015)', einkauf: ek('A', 'XTEP4_015', '015', 'Teppichboden Testflor 400 cm Probe 28', 'Probe 28') }),
  ] },
  { titel: 'Zorana Kettelteppich nach Maß', handle: 'zorana-kettel', produktgruppe: 'Teppich nach Maß', varianten: [v({ rollenbreiteM: null, einkauf: ek('A', 'XTEP4_012', '012', 'Teppichboden Testflor 400 cm Probe 28', 'Probe 28') })] },
  { titel: 'Mirandola Eiche – Vinylboden von der Rolle', handle: 'mirandola', produktgruppe: 'Vinyl von der Rolle', varianten: [
    v({ rollenbreiteM: 4, farbe: 'Eiche', einkauf: ek('B', '3001-000412', '014', 'Holzwelle Plus 2028 150-014 400cm', 'Holzwelle Plus 2028') }),
    v({ rollenbreiteM: 3, farbe: 'Eiche', einkauf: ek('B', '3001-000312', '014', 'Holzwelle Plus 2028 150-014 300cm', 'Holzwelle Plus 2028') }),
  ] },
  // Gleicher Name wie der Teppichboden, aber Vinyl und andere Quelle.
  { titel: 'Belvina Vinylboden von der Rolle', handle: 'belvina', produktgruppe: 'Vinyl von der Rolle', varianten: [v({ rollenbreiteM: 4, einkauf: ek('B', '3002-000099', '012', 'CV Testflor 400cm', null) })] },
  { titel: 'Klickomat Eiche – Klickvinyl', handle: 'klickomat', produktgruppe: 'Klickvinyl', eigenschaften: { qmProPaket: '2.5' }, varianten: [v({ einkauf: ek('B', '70001234', '1234', 'Klickomat Eiche 1234', null, 'paket') })] },
] };
const index = artikelIndex(LEXIKON);
const STAMM = pruefeStammdaten({ version: 1,
  absender: { firma: 'Beispielhandel GmbH', kettelservice: { name: 'Beispiel-Kettelei', strasse: 'Kettelweg 5', plz: '00001', ort: 'Musterstadt', telefon: '+49 30 2222222' } },
  lieferanten: {
    A: { anzeigename: 'Alphatex', kundennummer: 'K-1', ware: { weg: 'mail', mail: 'bestellung@alphatex.example', kettlerAbholort: 'Niederlassung Musterstadt' }, mail: { anrede: 'Guten Tag,' } },
    B: { anzeigename: 'Betaboden', kundennummer: '', ware: { weg: 'telefon', telefon: '+49 30 1111111' } },
  } });
const P = (name, quantity, unitName, description = '', o = {}) => ({ type: 'custom', name, quantity, unitName, description, unitPrice: { netAmount: 12.34 }, ...o });
const angebot = (lineItems, o = {}) => ({ id: 'q-1', voucherNumber: 'AG900', voucherStatus: 'accepted', voucherDate: '2026-12-01', updatedDate: '2026-12-02', address: { name: 'Erika Beispiel', street: 'Musterweg 1', supplement: '0170 0000000' }, lineItems, ...o });
const rechne = (positionen, o = {}) => bestelltexte({ angebot: angebot(positionen), index, stammdaten: STAMM, jetzt: new Date('2026-12-03T10:00:00Z'), ...o });

test('Rollenware: Artikel, Farbe, Zuschnitte mit Einheit und Kommission AG + Kunde, kein Preis im Text', () => {
  const r = rechne([P('TB Testflor #12', 31.6, 'm²', 'Raum A: 4,00x6,30 (3,61x6,11)\nRaum B: 4,00x1,60 (3,61x1,07)'), P('Probefahrt Anfahrt', 1, 'Anfahrt', '', { type: 'service' })]);
  assert.equal(r.ergebnis, 'vollstaendig');
  assert.equal(r.bestellungen.length, 1);
  const b = r.bestellungen[0];
  assert.equal(b.lieferant, 'A');
  assert.match(b.text, /XTEP4_012, Farbe 012/);
  assert.match(b.text, /2 Stücke: 400 × 630 cm, 400 × 160 cm \(7,90 lfm, 31,60 m²\)/);
  assert.match(b.text, /Kommission AG900 Erika Beispiel/);
  assert.doesNotMatch(JSON.stringify(r), /12[.,]34|0170/);
  assert.equal(r.hinweise[0], VORHER_PRUEFEN);
  assert.doesNotMatch(b.text, /schon bestellt/, 'der interne Hinweis geht nicht an den Lieferanten');
  assert.deepEqual(r.arbeit.map(p => p.name), ['Probefahrt Anfahrt']);
  assert.ok(!('mailto' in b), 'kein Link, der ein Mailfenster öffnet');
});

test('Zwei Rollenbreiten in einer Position: je Breite die eigene Artikelnummer', () => {
  const r = rechne([P('PVC Holzwelle Plus 150-014', 29, 'm²', '4,00x5,00\n3,00x3,00')]);
  assert.equal(r.ergebnis, 'vollstaendig');
  assert.match(r.bestellungen[0].text, /3001-000412[\s\S]*1 Stück 400 × 500 cm[\s\S]*3001-000312[\s\S]*1 Stück 300 × 300 cm/);
  assert.match(r.bestellungen[0].hinweise.join(' '), /Kundennummer/);
  assert.equal(r.bestellungen[0].kontakt, '+49 30 1111111');
});

test('Maßteppich: Kettler-Weg mit Kettelmaß in der Referenz und getrenntem Bestellmaß', () => {
  const r = rechne([P('Zorana Grau 012 – Maßteppich 200 × 300 cm', 1, 'Stück', 'Maßteppich Zorana, Fertigmaß 200 × 300 cm, einschließlich Zuschnitt und Kettelung rundum.')]);
  assert.equal(r.ergebnis, 'vollstaendig');
  const b = r.bestellungen[0];
  assert.equal(b.ziel, 'kettler');
  assert.match(b.text, /Bestellmaß: 1 Stück 203 × 303 cm.*nicht ketteln/);
  assert.match(b.text, /Referenz aufs Etikett: AG900-1 Info Kettler 200x300/);
  assert.deepEqual(b.referenzen, ['AG900-1 Info Kettler 200x300']);
});

test('Nie raten: Artikel, Farbe, Maß, Menge oder Paketzahl unklar', () => {
  const grund = (...a) => { const r = rechne([P(...a)]); assert.equal(r.bestellungen.length, 0, a[0]); assert.equal(r.unklar.length, 1, a[0]); return r.unklar[0].grund; };
  assert.match(grund('Teppichboden Unbekannta #12', 20, 'm²', '4,00x5,00'), /nicht im Lexikon/);
  assert.match(grund('TB Testflor', 20, 'm²', '4,00x5,00'), /Farb- oder Artikelnummer fehlt/);
  assert.match(grund('TB Testflor #99', 20, 'm²', '4,00x5,00'), /Farbe oder Qualität/);
  assert.match(grund('TB Testflor Ultra #12', 20, 'm²', '4,00x5,00'), /nur teilweise/);
  assert.match(grund('PVC Holzwelle 150-014', 20, 'm²', '4,00x5,00'), /Farbe oder Qualität/, '„Plus“ fehlt: könnte eine andere Ware sein');
  assert.match(grund('PVC Holzwelle Plus 14', 20, 'm²', '4,00x5,00'), /Farbe oder Qualität/, 'Qualitätsnummer 150 fehlt');
  assert.match(grund('TB Testflor #12 Betaboden', 20, 'm²', '4,00x5,00'), /nur teilweise/, 'anderer Lieferant genannt');
  assert.match(grund('TB Testflor #12', 20, 'm²', ''), /Bestellmaß/);
  assert.match(grund('TB Testflor #12', 20, 'm²', 'Kundenmaß: 4,00 x 5,00 m'), /Bestellmaß/);
  assert.match(grund('TB Testflor #12', 24, 'm²', '4,00x5,00'), /passen nicht zusammen/);
  assert.match(grund('TB Testflor #12', 9.6, 'm²', 'Zuschnitt 3,00x3,20'), /keine volle Rollenbreite/);
  assert.match(grund('TB Testflor #12', 1, 'Pauschal', '4,00x5,00'), /Einheit/);
  assert.match(grund('Klickvinyl Klickomat 1234', 26, 'm²'), /keine ganzen Pakete/);
  assert.match(grund('Klickvinyl Klickomat 1234', 25, 'm²', 'Pakete: 6'), /passt nicht zur Fläche/);
  assert.match(grund('TB Testflor #12', 20, 'm²', '4,00x5,00', { alternative: true }), /beauftragt/);
  assert.match(grund('Zorana 012 – Maßteppich 200 × 300 cm', 1, 'Stück', 'oval, gekettelt'), /Sonderform/);
});

test('PVC trifft nie auf den gleichnamigen Teppichboden und umgekehrt', () => {
  const l = n => P(n, 20, 'm²', '4,00x5,00');
  assert.deepEqual(artikelFinden(l('PVC Testflor 12'), index).treffer.map(t => t.artikelnummer), ['3002-000099']);
  assert.deepEqual(artikelFinden(l('TB Testflor 12'), index).treffer.map(t => t.artikelnummer), ['XTEP4_012', 'XTEP5_012']);
  assert.match(artikelFinden(l('Testflor 12'), index).grund, /Mehrere Artikel/);
});

test('Pakete: ganze Pakete aus Fläche und Paketinhalt; Artikelnummer allein genügt', () => {
  assert.match(rechne([P('Klickvinyl Klickomat 1234', 25, 'm²')]).bestellungen[0].text, /10 Pakete \(25,00 m²\)/);
  assert.match(rechne([P('Vinyl laut Muster', 25, 'm²', 'Art.-Nr.: 70001234\nPakete: 10')]).bestellungen[0].text, /70001234/);
});

test('Unklare Ware bekommt eine Zeile zum Weiterschreiben, ohne erfundenen Lieferanten', () => {
  const r = rechne([P('Teppichboden Unbekannta #12', 20, 'm²', '4,00x5,00'), P('TB Testflor #12', 20, 'm²', '4,00x5,00')]);
  assert.equal(r.ergebnis, 'teilweise');
  assert.equal(r.unklar[0].vorlage, 'Teppichboden Unbekannta #12\n   1 Stück 400 × 500 cm (20,00 m²)\n   Kommission AG900 Erika Beispiel');
  assert.match(alsText(r), /Zum Weiterschreiben[\s\S]*Unbekannta/);
});

test('Nichts fällt still weg: Bestand, Leistung mit Material und Arbeit stehen einzeln da', () => {
  const r = rechne([P('PVC Testflor #12 (Lagerware)', 20, 'm²', '4,00x5,00'), P('TB Rest 4,00 x 5,00', 1, 'Stück'), P('Probeprofil liefern und montieren', 3, 'lfm', '', { type: 'service' }), P('Teppichboden im Keller fixieren', 20, 'm²'), { type: 'text', name: 'Hinweis' }]);
  assert.equal(r.ergebnis, 'nichtsZuBestellen');
  assert.deepEqual([r.bestand.length, r.leistungMitMaterial.length, r.arbeit.length, r.unklar.length], [2, 1, 1, 0]);
  assert.equal(positionsArt(P('Teppichboden Testflor #12 liefern und verlegen', 20, 'm²')), 'ware');
});

test('Bestellmaß geht vor Kundenmaß', () => {
  assert.deepEqual(bestellmasse(P('x', 1, 'm²', 'Raum A: Raummaß 4,41 × 7,13 m | Bestellmaß 5,00 × 7,27 m')), [[500, 727]]);
  assert.deepEqual(bestellmasse(P('x', 1, 'm²', 'Kundenmaß: 5,00 m x 5,37 m\nZuschnitt: 5,00 m x 5,46 m')), [[500, 546]]);
  assert.deepEqual(bestellmasse(P('TB 4,00 x 5,00', 1, 'm²', '')), [[400, 500]]);
});

test('Nur angenommene Angebote; vorhandene Lieferantenpost warnt zuerst', () => {
  assert.throws(() => bestelltexte({ angebot: angebot([], { voucherStatus: 'open' }), index, stammdaten: STAMM }), /nicht angenommen/);
  const r = rechne([P('TB Testflor #12', 20, 'm²', '4,00x5,00')], { belege: [{ art: 'ab', datum: '2026-12-02', betreff: 'Auftragsbestätigung AG900' }, { art: 'ab', betreff: 'AG901' }] });
  assert.equal(r.vorhanden.length, 1);
  assert.match(r.hinweise[0], /schon Lieferantenpost/);
});

test('Ablage: ohne Preise und Kontaktdaten, nicht mehr Angenommenes fällt heraus, kaputte Datei wird nicht überschrieben', (t) => {
  const dir = tempOrdner(t, 'bestelltext');
  const jetzt = new Date('2026-12-03T10:00:00Z');
  const q = angebot([P('TB Testflor #12', 20, 'm²', '4,00x5,00')]);
  legeAngenommeneAb(dir, [q, angebot([], { id: 'q-2', voucherNumber: 'AG901', voucherStatus: 'open' }), angebot([], { id: 'q-3', voucherNumber: 'AG800', updatedDate: '2026-08-01' })], jetzt);
  assert.deepEqual(leseAngenommene(dir).angebote.map(a => a.voucherNumber), ['AG900']);
  assert.doesNotMatch(fs.readFileSync(angenommenPfad(dir), 'utf8'), /12\.34|0170|Musterweg/);

  fs.mkdirSync(path.join(dir, 'lexikon'));
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify(LEXIKON));
  const vorher = fs.readdirSync(dir, { recursive: true }).sort();
  const aus = []; const err = [];
  const lauf = argv => main(argv, { dir, log: x => aus.push(x), fehler: x => err.push(x), jetzt });
  assert.equal(lauf(['AG900']), 0);
  assert.match(aus[0], /Kommission AG900 Erika Beispiel/);
  assert.equal(lauf(['--alle']), 0);
  assert.match(aus[1], /1 angenommene Angebote: 1 mit vollständigem/);
  assert.equal(lauf(['AG999']), 1);
  assert.equal(lauf([]), 2);
  assert.deepEqual(fs.readdirSync(dir, { recursive: true }).sort(), vorher, 'die Ausgabe schreibt nichts');

  legeAngenommeneAb(dir, [{ ...q, voucherStatus: 'rejected' }], jetzt);
  assert.equal(leseAngenommene(dir).angebote.length, 0);
  fs.writeFileSync(angenommenPfad(dir), '{');
  assert.throws(() => legeAngenommeneAb(dir, [q], jetzt));
  assert.equal(fs.readFileSync(angenommenPfad(dir), 'utf8'), '{');
});

test('Schalter: ohne Datei, kaputt oder nicht genau true heißt aus', (t) => {
  const dir = tempOrdner(t, 'bestelltext');
  assert.equal(bestelltextAktiv(dir), false);
  fs.mkdirSync(path.join(dir, 'lexware-angebote'));
  for (const [inhalt, soll] of [['{', false], ['{"angeboteAbgleich":true}', false], ['{"bestelltexte":"ja"}', false], ['{"bestelltexte":true}', true]]) {
    fs.writeFileSync(dienstEinstellungenPfad(dir), inhalt);
    assert.equal(bestelltextAktiv(dir), soll);
  }
});

test('Schutz: ein Link in den Betriebsordner wird vor dem Schreiben erkannt', (t) => {
  const betrieb = tempOrdner(t, 'betrieb');
  const ziel = tempOrdner(t, 'kopie');
  fs.symlinkSync(betrieb, path.join(ziel, 'lieferanten'));
  assert.throws(() => nurTemp(path.join(ziel, 'lieferanten', 'stammdaten.json'), betrieb), /echten Betriebsordner/);
  assert.equal(nurTemp(path.join(ziel, 'neu', 'x.json'), betrieb), path.join(ziel, 'neu', 'x.json'));
});

// ---- Befunde der unabhaengigen Pruefung vom 24.12.2026

test('Teilweise: erster Hinweis nennt die Zahl der fehlenden Positionen, Unklares steht vor dem Text', () => {
  const r = rechne([P('Teppichboden Unbekannta #12', 20, 'm²', '4,00x5,00'), P('TB Testflor #12', 20, 'm²', '4,00x5,00')], { belege: [{ art: 'ab', betreff: 'AG900' }] });
  assert.equal(r.hinweise[0], 'Achtung: 1 Position fehlt in diesem Text – siehe „Unklar“.');
  const t = alsText(r);
  assert.match(t.split('\n')[0], /TEILWEISE/);
  assert.ok(t.indexOf('Unklar – von Hand klären') < t.indexOf('Betreff:'));
  const zwei = rechne([P('Teppichboden Unbekannta #12', 20, 'm²'), P('Teppichboden Fremdling #3', 20, 'm²'), P('TB Testflor #12', 20, 'm²', '4,00x5,00')]);
  assert.match(zwei.hinweise[0], /^Achtung: 2 Positionen fehlen in diesem Text/);
});

test('Belag mit Arbeit als Beiwerk gilt nie still als reine Arbeit', () => {
  for (const [name, typ] of [['TB Testflor #12 inkl. Verlegung'], ['TB Testflor #12 inkl. Verlegung', 'service'], ['TB Testflor #12 Zuschnitt 4,00x5,00'], ['TB Testflor #12 Lieferung'], ['TB Testflor #12 mit Verlegung'], ['Teppichboden Testflor inklusive Kettelung']]) {
    const r = rechne([P(name, 20, 'm²', '4,00x5,00', typ ? { type: typ } : {})]);
    assert.equal(r.arbeit.length, 0, name);
    assert.notEqual(r.ergebnis, 'nichtsZuBestellen', name);
  }
  assert.equal(rechne([P('Zorana 012 – Maßteppich 200 × 300 cm inkl. Kettelung', 1, 'Stück')]).ergebnis, 'vollstaendig');
  for (const name of ['Teppichboden verlegen', 'Teppichboden verlegen inkl. Kleber', 'Teppichboden im Keller fixieren', 'Teppichboden im Probezimmer lose mit Band verlegen', 'Probeläufer aus Kokos ausrüsten', 'TB Ketteln (3,00x3,50)', 'Teppichboden #12 entfernen und entsorgen', 'Altbelag Teppichboden 4,00x5,00 entfernen']) assert.equal(positionsArt(P(name, 20, 'm²')), 'arbeit', name);
});

test('Artikelnummer gegen Farbe oder Warenart: Widerspruch ist unklar', () => {
  const grund = (name, d) => { const r = rechne([P(name, 20, 'm²', `Art.-Nr.: XTEP4_012\n4,00x5,00${d || ''}`)]); assert.equal(r.bestellungen.length, 0, name); return r.unklar[0].grund; };
  assert.match(grund('TB Testflor Rot #15'), /Farbangabe.*widersprechen/);
  assert.match(grund('TB Testflor Rot'), /Farbangabe.*widersprechen/);
  assert.match(grund('TB Testflor', '\nFarbe: 015'), /Farbangabe.*widersprechen/);
  assert.match(grund('PVC Irgendwas'), /Warenart.*widersprechen/);
  assert.equal(rechne([P('TB Testflor Grau #12', 20, 'm²', 'Art.-Nr.: XTEP4_012\n4,00x5,00')]).ergebnis, 'vollstaendig');
});

test('Maßteppich: Sonderform, fehlende Kettelung und bezeichnetes Bestellmaß gehen nie als Rechteck zum Kettler', () => {
  const grund = (d, name = 'Zorana 012 – Maßteppich 200 × 300 cm') => { const r = rechne([P(name, 1, 'Stück', d)]); assert.equal(r.bestellungen.length, 0, d); return r.unklar[0].grund; };
  for (const d of ['halbrund, gekettelt', 'L-Form mit Aussparung, gekettelt', 'gekettelt, Ecken abgerundet', 'Sechseck, gekettelt', 'Freiform gekettelt']) assert.match(grund(d), /Sonderform/, d);
  for (const d of ['ohne Kettelung', 'ungekettelt, mit Bandeinfassung', 'nicht gekettelt', 'gekettelt mit Fransen', '']) assert.match(grund(d), /keine reine Kettelung/, d);
  assert.match(grund('gekettelt, Bestellmaß 203 x 303', 'Zorana 012 – Maßteppich'), /Fertigmaß fehlt/);
  assert.equal(rechne([P('Zorana 012 – Maßteppich 200 × 300 cm', 1, 'Stück', 'Rechteck, rundum gekettelt')]).ergebnis, 'vollstaendig');
});

test('Ketteln als eigene Position oder im Text der Meterware: Teppichware ist unklar statt ohne Kettelmaß im Text', () => {
  const ware = P('TB Testflor #12', 12, 'm²', '4,00x3,00');
  for (const pos of [[ware, P('Teppich umlaufend ketteln', 14, 'lfm', '', { type: 'service' })], [ware, P('Kettelung', 14, 'lfm')], [P('TB Testflor #12', 12, 'm²', '4,00x3,00\numlaufend gekettelt')]]) {
    const r = rechne(pos);
    assert.equal(r.bestellungen.length, 0);
    assert.match(r.unklar[0].grund, /Kettelmaß/);
  }
  assert.equal(rechne([ware, P('Kettelleisten montieren', 14, 'lfm', '', { type: 'service' })]).ergebnis, 'vollstaendig');
  assert.equal(rechne([P('PVC Holzwelle Plus 150-014', 20, 'm²', '4,00x5,00'), P('Teppich ketteln', 14, 'lfm')]).ergebnis, 'vollstaendig');
});

test('Eine zusätzliche fremde Nummer macht den Artikel unklar; zwei mögliche Rollenbreiten geben einen Hinweis', () => {
  assert.equal(rechne([P('TB Testflor #12 77', 20, 'm²', '4,00x5,00')]).ergebnis, 'unklar');
  assert.match(rechne([P('TB Testflor #12', 20, 'm²', '4,00x5,00')]).hinweise.join(' '), /Laufrichtung prüfen/);
  assert.doesNotMatch(rechne([P('TB Testflor #12', 24, 'm²', '4,00x6,00')]).hinweise.join(' '), /Laufrichtung/);
});

test('Schutz: Link auf eine noch fehlende Datei im Betriebsordner wird erkannt', (t) => {
  const betrieb = tempOrdner(t, 'betrieb');
  const ziel = tempOrdner(t, 'kopie');
  fs.symlinkSync(path.join(betrieb, 'fehlt.json'), path.join(ziel, 'x.json'));
  assert.throws(() => nurTemp(path.join(ziel, 'x.json'), betrieb), /echten Betriebsordner/);
});

// ---- Zweite Pruefrunde vom 24.12.2026

test('Arbeitsposition nennt eine Ware: unklar statt ausgeblendet; reine Arbeit bleibt Arbeit', () => {
  for (const [name, o] of [['Teppichboden Testflor 012 verlegen'], ['TB Testflor verlegen', { description: 'Farbe 012' }], ['Verlegung TB Testflor #12', { type: 'service' }], ['TB Testflor #12 und Verlegen', { type: 'service' }], ['Quellmoos Birke – Designbelag für Probefläche', { type: 'service' }], ['Design Belag Mustereiche zur Probe', { type: 'service' }]]) {
    const r = rechne([P(name, 20, 'm²', '', o)]);
    assert.equal(r.ergebnis, 'unklar', name);
    assert.equal(r.unklar.length, 1, name);
  }
  assert.match(rechne([P('Teppichboden Testflor 012 verlegen', 20, 'm²')]).unklar[0].grund, /nennt aber einen Belag/);
  const arbeit = ['Teppichboden verlegen und fest verkleben', 'Teppichboden mit Doppelband verlegen', 'Teppichboden ketteln – unter 3,00 m²', 'PVC im Keller verlegen; lose', 'Teppichboden verlegen + 2. Anfahrt', 'Vinyl 7mm schwimmend verlegen', 'Alten Teppichboden Testflor 012 rausreißen und entsorgen', 'TB Testflor #12 entfernen'];
  for (const name of arbeit) assert.equal(rechne([P(name, 20, 'm²')]).ergebnis, 'nichtsZuBestellen', name);
  // Steht die Ware schon als eigene Position da, ist die Verlegung derselben Ware nur Arbeit.
  assert.equal(rechne([P('TB Testflor #12', 20, 'm²', '4,00x5,00'), P('Teppichboden Testflor 012 verlegen', 20, 'm²')]).ergebnis, 'vollstaendig');
  assert.equal(rechne([P('TB Testflor #12', 20, 'm²', '4,00x5,00'), P('Teppichboden Testflor 015 verlegen', 20, 'm²')]).ergebnis, 'teilweise');
});

test('Maßteppich: jede nicht sicher lesbare Form oder Kettelung ist unklar, auch mit unbekannten Wörtern', () => {
  for (const d of ['Kreis, gekettelt', 'Ellipse, gekettelt', 'Tropfen, gekettelt', 'Kettelung entfällt', 'Kettelung: nicht gewünscht', 'nur an 2 Seiten gekettelt', 'einseitig gekettelt', 'Kettelung nur kurze Seite', 'Wolkenumriss, gekettelt', 'gekettelt, Einschnitt für Säule']) {
    const r = rechne([P('Zorana 012 – Maßteppich 200 × 300 cm', 1, 'Stück', d)]);
    assert.equal(r.bestellungen.length, 0, d);
    assert.equal(r.unklar.length, 1, d);
  }
  for (const d of ['Fertigmaß 200 × 300 cm, einschließlich Zuschnitt und Kettelung rundum.', 'gekettelt an allen 4 Seiten', 'Rechteck, umlaufend gekettelt, Garn passend']) {
    const r = rechne([P('Zorana Grau 012 – Maßteppich 200 × 300 cm', 1, 'Stück', d)]);
    assert.equal(r.ergebnis, 'vollstaendig', d);
    assert.match(r.bestellungen[0].hinweise.join(' '), /Kettelung rundum mit dem Angebot vergleichen/);
  }
});

test('Ketteln neben Sockelleisten oder „Teppich einfassen“ macht Teppichware unklar', () => {
  const ware = P('TB Testflor #12', 12, 'm²', '4,00x3,00');
  for (const name of ['Teppich ketteln, Sockelleisten montieren', 'Teppich einfassen']) assert.equal(rechne([ware, P(name, 1, 'Pauschal', '', { type: 'service' })]).bestellungen.length, 0, name);
  assert.equal(rechne([ware, P('Gekettelte Sockelleisten montieren', 14, 'lfm', '', { type: 'service' })]).ergebnis, 'vollstaendig');
});

test('Artikelnummer mit anderem Teppichnamen oder anderer Farbe in der Beschreibung ist unklar', () => {
  const r = (name, d) => rechne([P(name, 20, 'm²', `Art.-Nr.: XTEP4_012\n4,00x5,00${d}`)]);
  assert.match(r('TB Fremdling', '').unklar[0].grund, /„fremdling“.*nicht sicher/);
  assert.match(r('TB Testflor', '\nFarbe: rot').unklar[0].grund, /Farbangabe/);
  assert.equal(r('TB Testflor', '\nFarbe: grau').ergebnis, 'vollstaendig');
});

// ---- Dritte Pruefrunde vom 24.12.2026

test('Maßteppich: auch Ziffern, Zeichen und Längen außer Maß, Artikel und Farbe machen unklar', () => {
  for (const d of ['3seitig gekettelt', '2seitig gekettelt', 'gekettelt, 6eckig', '⌀ 200 cm, gekettelt', '∅200, gekettelt', 'D=200, gekettelt', 'gekettelt, R=20', 'Kettelung 6 lfm', 'Kettelung 12 lfm', 'gekettelt in 3,00 m Breite', 'Kettelung 2x lang', 'gekettelt 1/2', 'gekettelt?', 'gekettelt, 2 cm Überstand']) {
    const r = rechne([P('Zorana 012 – Maßteppich 200 × 300 cm', 1, 'Stück', d)]);
    assert.equal(r.bestellungen.length, 0, d);
    assert.match(r.unklar[0].grund, /nicht sicher lesbar|Sonderform/, d);
  }
  assert.equal(rechne([P('Zorana Grau (012) – Maßteppich 200 × 300 cm', 1, 'Stück', 'Maßteppich Zorana Grau (012), Art.-Nr. XTEP4_012, 200 x 300 cm, rechteckig, rundum gekettelt.')]).ergebnis, 'vollstaendig');
});

test('Rückbau oder Leisten im selben Satz verdecken die Ware nicht', () => {
  for (const name of ['Alten Belag entfernen und Teppichboden Testflor 012 verlegen', 'Teppichboden Testflor 012 verlegen inkl. Entsorgung Altbelag', 'Teppichboden Testflor 012 verlegen inkl. Sockelleisten']) assert.equal(rechne([P(name, 20, 'm²')]).ergebnis, 'unklar', name);
  for (const name of ['Teppichboden Testflor 012 entfernen und entsorgen', 'Alten Belag entfernen und Teppichboden verlegen']) assert.equal(rechne([P(name, 20, 'm²')]).ergebnis, 'nichtsZuBestellen', name);
});

test('Ansicht: Fertiges zuerst, mit Lieferantenpost ans Ende, „nichts zu bestellen“ bleibt mit Positionen sichtbar', () => {
  const mit = (nr, pos, belege = []) => bestelltexte({ angebot: angebot(pos, { id: nr, voucherNumber: nr }), index, stammdaten: STAMM, belege });
  const gut = P('TB Testflor #12', 20, 'm²', '4,00x5,00');
  const offen = P('Teppichboden Unbekannta #12', 20, 'm²');
  const v = fuerAnsicht([mit('AG901', [offen]), mit('AG902', [gut], [{ art: 'ab', betreff: 'AG902' }]), mit('AG903', [P('Teppichboden verlegen', 20, 'm²', 'Testflor 012')]), mit('AG904', [gut, offen]), mit('AG905', [gut])]);
  assert.deepEqual(v.angebote.map(a => a.nummer), ['AG905', 'AG904', 'AG901', 'AG902']);
  assert.deepEqual(v.ohneBestellung.map(a => [a.nummer, a.positionen]), [['AG903', ['Teppichboden verlegen']]]);
});

test('Kommission ist Pflicht: AG-Nummer und Kundenname, sonst sagt die Funktion, was fehlt', () => {
  assert.deepEqual(ladenKommission({ nummer: 'AG900', kunde: '  Erika   Beispiel ' }), { kommission: 'AG900 Erika Beispiel', fehlt: null });
  for (const kunde of ['', null, ' ', '-', '123']) assert.match(ladenKommission({ nummer: 'AG900', kunde }).fehlt, /kein Kundenname/, String(kunde));
  for (const nummer of ['900', 'RE900', 'AG9', 'AG900 alt', '']) {
    const k = ladenKommission({ nummer, kunde: 'Erika Beispiel' });
    assert.equal(k.kommission, null, nummer);
    assert.match(k.fehlt, /keine Angebotsnummer/);
  }
  assert.deepEqual(angebotsNummern(`Kommission ${ladenKommission({ nummer: 'AG900', kunde: 'Erika Beispiel' }).kommission}`, { nurMitMarker: true }), ['AG900'], 'so erkennt es die Lieferantenpost wieder');
});

test('Ohne Kundenname oder Angebotsnummer gibt es keinen Bestelltext, auch keine Zeile zum Weiterschreiben', () => {
  const ware = [P('TB Testflor #12', 31.6, 'm²', '4,00x6,30\n4,00x1,60'), P('Teppichboden Unbekannta #12', 20, 'm²', '4,00 x 5,00'), P('Anfahrt', 1, 'Stück', '', { type: 'service' })];
  for (const o of [{ address: { name: ' ' } }, { address: undefined }, { voucherNumber: '900' }]) {
    const r = bestelltexte({ angebot: angebot(ware, o), index, stammdaten: STAMM });
    assert.deepEqual(r.bestellungen, []);
    assert.equal(r.ergebnis, 'unklar');
    assert.equal(r.hinweise[0], OHNE_KOMMISSION);
    assert.equal(r.unklar.length, 2);
    assert.ok(r.unklar.every(u => /^Kommission fehlt: /.test(u.grund) && !u.vorlage));
    assert.doesNotMatch(alsText(r), /Betreff:|Weiterschreiben/);
  }
  // Reine Arbeit braucht keine Kommission.
  const arbeit = bestelltexte({ angebot: angebot([ware[2]], { address: undefined }), index, stammdaten: STAMM });
  assert.deepEqual([arbeit.ergebnis, arbeit.hinweise.includes(OHNE_KOMMISSION)], ['nichtsZuBestellen', false]);
});

test('Jeder Bestelltext nennt die Kommission im Text und im Betreff, auch auf dem Kettler-Weg', () => {
  const r = rechne([P('TB Testflor #12', 31.6, 'm²', '4,00x6,30\n4,00x1,60'), P('PVC Holzwelle Plus 150-014', 20, 'm²', '4,00x5,00')]);
  const k = rechne([P('Zorana Grau 012 – Maßteppich 200 × 300 cm', 1, 'Stück', 'Maßteppich Zorana, Fertigmaß 200 × 300 cm, einschließlich Zuschnitt und Kettelung rundum.')]);
  const alle = [...r.bestellungen, ...k.bestellungen];
  assert.equal(alle.length, 3);
  for (const b of alle) {
    assert.match(b.text, /Kommission AG900 Erika Beispiel/, b.name);
    assert.match(b.betreff, /AG900 Erika Beispiel/, b.name);
  }
  assert.match(k.bestellungen[0].text, /Referenz aufs Etikett: AG900-1 Info Kettler 200x300\n {3}Kommission AG900 Erika Beispiel/, 'das Kettelmaß bleibt in der Referenz');
});

test('Shop-Bestellung bleibt wie sie war: Bestellnummer · Kunde, kein neues Feld', () => {
  const pos = { orderId: 'o1', orderName: '#9001', lineItemId: 'l1', positionNr: 1, titel: 'Testflor', kunde: 'Erika Beispiel', farbe: 'Grau', ausfuehrung: [], rollenware: true, grosshaendlerId: 'XTEP4_012',
    einkauf: { farbnummer: '012' }, bestellmenge: { menge: 4, einheit: 'lfm', text: '4 lfm' }, route: 'SUPPLIER_TO_TP' };
  const modell = { auftraege: [], gruppen: [{ lieferant: 'A', schluessel: 'A|SUPPLIER_TO_TP|', route: 'SUPPLIER_TO_TP', positionen: [pos] }] };
  const m = bestellmail({ modell, lieferant: 'A', art: 'ware', ziel: 'laden', stammdaten: STAMM }).mails[0];
  assert.match(m.text, /Kommission #9001 · Erika Beispiel/);
  assert.match(m.betreff, /#9001$/);
  assert.ok(!('kommission' in m.positionen[0]));
});
