import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nurTemp, tempOrdner } from './_tempordner.mjs';
import path from 'node:path';
import { artikelIndex, artikelFinden, bestelltexte, bestellmasse, positionsArt, alsText, VORHER_PRUEFEN } from '../lib/bestelltext-angebot.mjs';
import { legeAngenommeneAb, leseAngenommene, bestelltextAktiv, angenommenPfad } from '../lib/angenommene-angebote.mjs';
import { dienstEinstellungenPfad } from '../lib/lexware-angebote.mjs';
import { pruefeStammdaten } from '../lib/lieferanten.mjs';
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
  const r = rechne([P('TB Testflor #12', 31.6, 'm²', 'WZ: 4,00x6,20 (3,45x6,02)\nFlur: 4,00x1,70 (3,45x1,25)\ninkl. Verschnitt'), P('An- und Abfahrt', 1, 'Anfahrt', '', { type: 'service' })]);
  assert.equal(r.ergebnis, 'vollstaendig');
  assert.equal(r.bestellungen.length, 1);
  const b = r.bestellungen[0];
  assert.equal(b.lieferant, 'A');
  assert.match(b.text, /XTEP4_012, Farbe 012/);
  assert.match(b.text, /2 Stücke: 400 × 620 cm, 400 × 170 cm \(7,90 lfm, 31,60 m²\)/);
  assert.match(b.text, /Kommission AG900 · Erika Beispiel/);
  assert.doesNotMatch(JSON.stringify(r), /12[.,]34|0170/);
  assert.equal(r.hinweise[0], VORHER_PRUEFEN);
  assert.doesNotMatch(b.text, /schon bestellt/, 'der interne Hinweis geht nicht an den Lieferanten');
  assert.deepEqual(r.arbeit.map(p => p.name), ['An- und Abfahrt']);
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
  assert.equal(r.unklar[0].vorlage, 'Teppichboden Unbekannta #12\n   1 Stück 400 × 500 cm (20,00 m²)\n   Kommission AG900 · Erika Beispiel');
  assert.match(alsText(r), /Zum Weiterschreiben[\s\S]*Unbekannta/);
});

test('Nichts fällt still weg: Bestand, Leistung mit Material und Arbeit stehen einzeln da', () => {
  const r = rechne([P('PVC Testflor #12 (Lagerware)', 20, 'm²', '4,00x5,00'), P('TB Rest 4,00 x 5,00', 1, 'Stück'), P('Übergangsprofil liefern und montieren', 3, 'lfm', '', { type: 'service' }), P('Teppichboden vollflächig fixieren', 20, 'm²'), { type: 'text', name: 'Hinweis' }]);
  assert.equal(r.ergebnis, 'nichtsZuBestellen');
  assert.deepEqual([r.bestand.length, r.leistungMitMaterial.length, r.arbeit.length, r.unklar.length], [2, 1, 1, 0]);
  assert.equal(positionsArt(P('Teppichboden Testflor #12 liefern und verlegen', 20, 'm²')), 'ware');
});

test('Bestellmaß geht vor Kundenmaß', () => {
  assert.deepEqual(bestellmasse(P('x', 1, 'm²', 'Zimmer: Raummaß 4,55 × 6,55 m | Bestellmaß 5,00 × 6,65 m')), [[500, 665]]);
  assert.deepEqual(bestellmasse(P('x', 1, 'm²', 'Kundenmaß: 5,00 m x 5,10 m\nZuschnitt: 5,00 m x 5,20 m')), [[500, 520]]);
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
  assert.match(aus[0], /Kommission AG900 · Erika Beispiel/);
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
