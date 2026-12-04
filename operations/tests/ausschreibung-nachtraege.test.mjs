import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aenderungen, merkeNachtraege, liesNachtraege, nachtraegePfad, nachtragKarten, aenderungText, wochenMontag, AENDERUNG_TAGE } from '../lib/ausschreibung-nachtraege.mjs';
import { offeneFreigaben, hakeAb, QUELLEN_MITARBEITER, ART_NACHTRAG } from '../lib/freigabe-liste.mjs';

// Nur erfundene Daten. Freitag, 04.12.2026.
const JETZT = new Date('2026-12-04T09:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-nachtrag-'));
const t = (id, extra = {}) => ({ quelle: 'test', id, titel: `Bodenbelag Schule ${id}`, auftraggeber: 'Stadt Beispiel', ort: 'Beispielstadt', frist: '2026-12-20', link: `https://vergabe.example/${id}`, verfahren: 'Öffentliche Ausschreibung', wert: 40000, umfang: '500 m² Linoleum', ...extra });
function schreibeStatus(privat, treffer, geprueftAm = JETZT.toISOString()) {
  fs.mkdirSync(path.join(privat, 'ausschreibungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), JSON.stringify({ geprueftAm, treffer, neu: [], ausfaelle: [] }));
}
function ordner(privat, name, status, frist, treffer = '') {
  const d = path.join(privat, 'ausschreibungen', name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'CHECKLISTE.md'), `<!-- uebersicht\nstatus: ${status}\ntitel: Verfahren ${name}\n${frist ? `frist: ${frist}\n` : ''}${treffer ? `treffer: ${treffer}\n` : ''}-->\n`);
}

test('Änderung: nur beide Werte vorhanden und verschieden; ergänzte Felder und neue Treffer zählen nicht', () => {
  const vorher = [t('a'), t('b', { frist: '' }), t('c')];
  const jetzt = [t('a', { frist: '2026-12-27', umfang: '500  m²  Linoleum' }), t('b', { frist: '2026-12-22' }), t('c', { wert: 55000, titel: 'Bodenbelag Schule c – Los 2' }), t('neu')];
  const r = aenderungen(vorher, jetzt);
  assert.deepEqual(r.map(x => [x.id, x.aenderungen.map(d => d.feld)]), [['a', ['frist']], ['c', ['titel', 'wert']]]);
  assert.equal(aenderungText(r[0].aenderungen), 'Frist 20.12.2026 → 27.12.2026');
  assert.match(aenderungText(r[1].aenderungen), /Titel geändert · Wert ca\. 40\.000 → 55\.000 EUR/);
  assert.deepEqual(aenderungen(null, jetzt), []);
});

test('Merken: hängt an, schreibt ohne Änderung nichts, kaputte Datei wird nie überschrieben', () => {
  const privat = tmp();
  assert.equal(merkeNachtraege(privat, [t('a')], [t('a')], JETZT), 0);
  assert.equal(fs.existsSync(nachtraegePfad(privat)), false);
  assert.equal(merkeNachtraege(privat, [t('a')], [t('a', { frist: '2026-12-27' })], JETZT), 1);
  assert.equal(merkeNachtraege(privat, [t('a', { frist: '2026-12-27' })], [t('a', { frist: '2027-01-08' })], new Date(JETZT.getTime() + 7 * 86_400_000)), 1);
  assert.equal(liesNachtraege(privat).length, 2);
  fs.writeFileSync(nachtraegePfad(privat), '{kaputt');
  assert.throws(() => merkeNachtraege(privat, [t('a')], [t('a', { frist: '2026-12-28' })], JETZT), SyntaxError);
  assert.equal(fs.readFileSync(nachtraegePfad(privat), 'utf8'), '{kaputt');
});

test('Karten: Änderung nur solange offen gelistet und jünger als die Grenze', () => {
  const privat = tmp();
  schreibeStatus(privat, [t('a', { frist: '2026-12-27' })]);
  merkeNachtraege(privat, [t('a'), t('weg')], [t('a', { frist: '2026-12-27' }), t('weg', { frist: '2026-12-30' })], JETZT);
  const karten = nachtragKarten(privat, JSON.parse(fs.readFileSync(path.join(privat, 'ausschreibungen', 'status.json'), 'utf8')), JETZT);
  assert.equal(karten.length, 1);
  assert.equal(karten[0].art, 'aenderung');
  assert.match(karten[0].zusatz, /Bodenbelag Schule a · Frist 20\.12\.2026 → 27\.12\.2026/);
  const spaeter = new Date(JETZT.getTime() + (AENDERUNG_TAGE + 1) * 86_400_000);
  assert.deepEqual(nachtragKarten(privat, { treffer: [t('a')] }, spaeter).filter(k => k.art === 'aenderung'), []);
});

test('Erinnerung: nur „bieten“ und „in-arbeit“ mit offener Frist, je Woche eine neue Karte', () => {
  const privat = tmp();
  schreibeStatus(privat, []);
  ordner(privat, 'schule-nord', 'bieten', '2026-12-16');
  ordner(privat, 'halle-sued', 'in-arbeit', '');
  ordner(privat, 'nur-ansehen', 'beobachten', '2026-12-16');
  ordner(privat, 'abgegeben-1', 'abgegeben', '2026-12-16');
  ordner(privat, 'zu-spaet', 'bieten', '2026-12-01');
  const karten = nachtragKarten(privat, { treffer: [] }, JETZT);
  assert.deepEqual(karten.map(k => [k.kennung, k.zusatz]), [
    ['portal:schule-nord:2026-11-30', 'Verfahren schule-nord · Frist in 12 Tagen'],
    ['portal:halle-sued:2026-11-30', 'Verfahren halle-sued · Frist unbekannt'],
  ]);
  assert.equal(wochenMontag('2026-12-06'), '2026-11-30');
  assert.equal(wochenMontag('2026-12-07'), '2026-12-07');
  const naechsteWoche = nachtragKarten(privat, { treffer: [] }, new Date('2026-12-08T09:00:00Z'));
  assert.equal(naechsteWoche[0].kennung, 'portal:schule-nord:2026-12-07');
});

test('Freigabe-Liste: Nachträge nur beim Inhaber, abhakbar, Erinnerung kommt nächste Woche wieder', () => {
  const privat = tmp();
  schreibeStatus(privat, []);
  ordner(privat, 'schule-nord', 'bieten', '2026-12-16');
  const inhaber = offeneFreigaben(privat, JETZT).offen.filter(v => v.quelle === 'nachtrag');
  assert.deepEqual(inhaber.map(v => [v.art, v.abhakbar, v.link]), [[ART_NACHTRAG.portal, true, '#/ausschreibungen']]);
  assert.equal(offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER }).offen.filter(v => v.quelle === 'nachtrag').length, 0);
  hakeAb(privat, { nummer: inhaber[0].nummer, status: 'erledigt', von: 'Inhaber', jetzt: JETZT });
  assert.equal(offeneFreigaben(privat, JETZT).offen.filter(v => v.quelle === 'nachtrag').length, 0);
  const woche2 = new Date('2026-12-08T09:00:00Z');
  schreibeStatus(privat, [], woche2.toISOString());
  assert.equal(offeneFreigaben(privat, woche2).offen.filter(v => v.quelle === 'nachtrag').length, 1);
});
