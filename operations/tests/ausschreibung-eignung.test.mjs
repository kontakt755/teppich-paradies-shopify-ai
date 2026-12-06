import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { betraege, anzahl, finde, vergleiche, pruefeOrdner, pruefeAlle, unterlagenDateien, DATEI } from '../lib/ausschreibung-eignung.mjs';
import { main } from '../scripts/ausschreibung-eignung.mjs';

// Alle Texte erfunden.
const KOPF = status => `<!-- uebersicht\nstatus: ${status}\n-->\n# Test\n`;
const UNTERLAGE = [
  'Allgemeines. Gefordert ist ein Umsatz von mindestens 200.000,00 EUR netto je abgeschlossenes Geschäftsjahr.',
  'Der Bieter hat mindestens 12 gewerbliche Beschäftigte nachzuweisen. Es sind drei Referenznachweise vorzulegen, dazu eine Referenzliste.',
  'Betriebshaftpflichtversicherung mit einer Deckungssumme von 5 Mio. EUR. Eine Ortsbesichtigung ist nicht vorgesehen. Nebenangebote sind nicht zugelassen.',
].join('\f');

function verfahren({ status = 'beobachten', text = UNTERLAGE, eck = { beschaeftigte: 10, umsatzNetto: 350000, referenzen: null } } = {}) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'eignung-'));
  const ordner = path.join(privat, 'ausschreibungen', 'test-123');
  fs.mkdirSync(path.join(ordner, 'unterlagen'), { recursive: true });
  fs.mkdirSync(path.join(ordner, 'ausgefuellt'));
  fs.writeFileSync(path.join(ordner, 'CHECKLISTE.md'), KOPF(status));
  fs.writeFileSync(path.join(ordner, 'unterlagen', 'aufforderung.txt'), text);
  fs.writeFileSync(path.join(ordner, 'ausgefuellt', 'angebot.txt'), 'Umsatz von mindestens 9.999.999 EUR');
  fs.mkdirSync(path.join(privat, 'ausschreibungen', 'bietermappe'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'bietermappe', 'eckdaten.json'), JSON.stringify(eck));
  return { privat, ordner };
}
// .txt wird wie eine Seite gelesen; fuer die Seitentrennung im Test ein eigener Leser.
const lesen = d => fs.readFileSync(d, 'utf8').split('\f');

test('Beträge und Anzahlen', () => {
  assert.deepEqual(betraege('mindestens 200.000,00 EUR netto'), [200000]);
  assert.deepEqual(betraege('300 T€ brutto und 1,2 Mio. EUR'), [300000, 1200000]);
  assert.deepEqual(betraege('900.000 € im Mittel'), [900000]);
  assert.equal(anzahl('mindestens 12 gewerbliche Beschäftigte', '(?:beschäftigte)'), 12);
  assert.equal(anzahl('eine Referenzliste und drei Referenznachweise', '(?:referenz\\w*)', { ohneMindestens: true }), 3);
  assert.equal(anzahl('Beschäftigte angeben', '(?:beschäftigte)'), null);
});

test('Fundstellen mit Seite, Forderungen und Vergleich mit Eckdaten', () => {
  const seiten = UNTERLAGE.split('\f').map((text, i) => ({ datei: 'a.pdf', seite: i + 1, text }));
  const r = Object.fromEntries(finde(seiten).map(p => [p.id, p]));
  assert.deepEqual(r.umsatz.forderung, { betrag: 200000 });
  assert.equal(r.umsatz.funde[0].seite, 1);
  assert.deepEqual(r.beschaeftigte.forderung, { anzahl: 12 });
  assert.deepEqual(r.referenzen.forderung, { anzahl: 3 });
  assert.deepEqual(r.versicherung.forderung, { betrag: 5000000 });
  assert.equal(r.versicherung.funde[0].seite, 3);
  assert.equal(r.ortstermin.alle, 1);
  assert.equal(r.pq.alle, 0);
  const eck = { beschaeftigte: 10, umsatzNetto: 350000, referenzen: null };
  assert.deepEqual(vergleiche(r.umsatz, eck), { stufe: 'ok', eigen: 350000, soll: 200000 });
  assert.deepEqual(vergleiche(r.beschaeftigte, eck), { stufe: 'kritisch', eigen: 10, soll: 12 });
  assert.deepEqual(vergleiche(r.referenzen, eck), { stufe: 'eigener-wert-fehlt' });
  assert.equal(vergleiche(r.ortstermin, eck), null);
});

test('Ordner: schreibt EIGNUNG.md (600), überspringt Eigenes und Ausgefülltes, nur bei neuen Unterlagen erneut', () => {
  const { privat, ordner } = verfahren();
  assert.deepEqual(unterlagenDateien(ordner).map(d => path.relative(ordner, d)), [path.join('unterlagen', 'aufforderung.txt')]);
  const r = pruefeOrdner(ordner, { eckdaten: { beschaeftigte: 10, umsatzNetto: 350000 }, lesen });
  assert.equal(r.schritt, 'geschrieben');
  assert.deepEqual(r.kritisch, ['beschaeftigte']);
  const text = fs.readFileSync(path.join(ordner, DATEI), 'utf8');
  assert.match(text, /\*\*Achtung:\*\* Beschäftigte – Forderung über unserem Wert/);
  assert.match(text, /\| Mindestumsatz \| 1× \| 200\.000 € \| erfüllt \(laut eigenem Wert\) \(wir: 350\.000 €\) \|/);
  assert.match(text, /unterlagen\/aufforderung\.txt, S\. 2: „/);
  assert.match(text, /## Nicht gefunden\n\n.*Präqualifikation/);
  assert.doesNotMatch(text, /9\.999\.999/, 'ausgefuellte Angebote zaehlen nicht');
  assert.equal((fs.statSync(path.join(ordner, DATEI)).mode & 0o777).toString(8), '600');
  assert.equal(pruefeOrdner(ordner, { lesen }).schritt, 'aktuell');
  const spaeter = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(ordner, 'unterlagen', 'aufforderung.txt'), spaeter, spaeter);
  assert.equal(pruefeOrdner(ordner, { lesen }).schritt, 'geschrieben');
  assert.deepEqual(pruefeAlle(privat, { lesen, erzwingen: true })[0].kritisch, ['beschaeftigte'], 'pruefeAlle liest eckdaten.json');
});

test('Erledigte Verfahren und Ordner ohne Unterlagen bleiben liegen; Aufruf von Hand', () => {
  assert.equal(pruefeOrdner(verfahren({ status: 'abgegeben' }).ordner).schritt, 'fertig');
  const { privat, ordner } = verfahren();
  fs.rmSync(path.join(ordner, 'unterlagen'), { recursive: true });
  assert.equal(pruefeOrdner(ordner).schritt, 'keine-unterlagen');
  const ok = verfahren();
  assert.equal(main(['test-123'], { TP_PRIVAT_DIR: ok.privat }), 0);
  assert.ok(fs.existsSync(path.join(ok.ordner, DATEI)));
  assert.equal(main(['../weg'], { TP_PRIVAT_DIR: privat }), 1, 'kein Pfad außerhalb');
});
