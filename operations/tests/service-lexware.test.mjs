// Service-Anfragen bekommen "Angebot"/"Gewonnen" aus der Lexware-Ablage zurueck (Paket Nachfassen 23.12.2026).
// Nur erfundene Daten, kein Lexware-Zugriff, kein Privatordner.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { anlegen, aendern, leseAlle } from '../lib/serviceanfragen.mjs';
import { serviceStandAusLexware, serviceLexwareAbgleichen, lexwarePruefenJeAnfrage, LEXWARE_AKTEUR } from '../lib/service-lexware.mjs';

const JETZT = new Date('2026-12-23T08:00:00Z');
const anfrage = (o = {}) => ({ id: 'S-001', datum: '2026-11-01', status: 'kontaktiert', leistung: 'treppe', quelle: 'formular', name: 'Testkunde', email: '', telefon: '', verlauf: [], ...o });
const KONTAKTE = {
  'k-1': { emails: ['eins@example.com'], telefone: ['0170 1111111'] },
  'k-2': { emails: ['zwei@example.com'], telefone: ['+49 30 2222222'] },
  'k-3': { emails: ['eins@example.com'], telefone: [] },
};
const lex = (angebote = [], angenommen = []) => ({ stand: JETZT.toISOString(), angebote, angenommen });

test('Abnahmefall: angenommenes Angebot macht aus "Kontaktiert" "Gewonnen" (Treffer ueber E-Mail)', () => {
  const r = serviceStandAusLexware([anfrage({ email: 'Eins@example.com ' })], lex([], [{ id: 'g', nummer: 'AG9365', datum: '2026-11-03', kontaktId: 'k-1' }]), { 'k-1': KONTAKTE['k-1'] });
  assert.deepEqual(r, { setzen: [{ id: 'S-001', status: 'gewonnen', nummer: 'AG9365' }], pruefen: [] });
});

test('Treffer ueber Telefon bei anderer Mailadresse; offenes Angebot heisst "Angebot"', () => {
  const r = serviceStandAusLexware([anfrage({ status: 'neu', email: 'mitbewohner@example.com', telefon: '030 / 222 22 22' })],
    lex([{ id: 'o', nummer: 'AG9392', datum: '2026-11-02', kontaktId: 'k-2' }]), { 'k-2': KONTAKTE['k-2'] });
  assert.deepEqual(r.setzen, [{ id: 'S-001', status: 'angebot', nummer: 'AG9392' }]);
});

test('Nur vorwaerts: Gewonnen/Verloren bleiben, Angebot wird nicht zu Angebot, aeltere Angebote zaehlen nicht', () => {
  const k = { 'k-1': KONTAKTE['k-1'] };
  const offen = lex([{ id: 'o', nummer: 'AG1', datum: '2026-11-05', kontaktId: 'k-1' }]);
  for (const status of ['angebot', 'gewonnen', 'verloren']) {
    assert.deepEqual(serviceStandAusLexware([anfrage({ status, email: 'eins@example.com' })], offen, k).setzen, [], status);
  }
  // Angebot von vor der Anfrage (mehr als 3 Tage): gehoert zu einem anderen Auftrag.
  const alt = lex([{ id: 'o', nummer: 'AG0', datum: '2026-10-01', kontaktId: 'k-1' }]);
  assert.deepEqual(serviceStandAusLexware([anfrage({ email: 'eins@example.com' })], alt, k), { setzen: [], pruefen: [] });
  // Testanfragen zaehlen nie.
  assert.deepEqual(serviceStandAusLexware([anfrage({ name: 'TEST Formular', email: 'eins@example.com' })], offen, k).setzen, []);
});

test('Mehrdeutig: zwei Kontakte zu einer Anfrage oder ein Kontakt zu zwei Anfragen -> nichts setzen, bitte pruefen', () => {
  const zwei = serviceStandAusLexware([anfrage({ email: 'eins@example.com' })],
    lex([{ id: 'o1', nummer: 'AG1', datum: '2026-11-05', kontaktId: 'k-1' }, { id: 'o3', nummer: 'AG3', datum: '2026-11-06', kontaktId: 'k-3' }]), KONTAKTE);
  assert.deepEqual(zwei.setzen, []);
  assert.deepEqual(zwei.pruefen, [{ id: 'S-001', grund: 'mehrere Lexware-Kontakte passen', nummern: ['AG1', 'AG3'] }]);
  const doppelt = serviceStandAusLexware([anfrage({ email: 'zwei@example.com' }), anfrage({ id: 'S-002', telefon: '0302222222' })],
    lex([{ id: 'o2', nummer: 'AG2', datum: '2026-11-05', kontaktId: 'k-2' }]), KONTAKTE);
  assert.deepEqual(doppelt.setzen, []);
  assert.deepEqual(doppelt.pruefen.map(p => p.id), ['S-001', 'S-002']);
});

test('Dienstlauf: setzt Status mit Verlauf "automatisch aus Lexware", haelt "bitte pruefen" fest, nimmt eine Ruecknahme von Hand hin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-service-lexware-'));
  const datei = path.join(dir, 'serviceanfragen.json');
  const a = anlegen(datei, { leistung: 'treppe', quelle: 'formular', datum: '2026-11-01', name: 'Testkunde A', email: 'eins@example.com' }, { actor: 'test', jetzt: JETZT }).eintrag;
  const b = anlegen(datei, { leistung: 'verlegeservice', quelle: 'werbung', datum: '2026-11-01', name: 'Testkunde B', telefon: '0302222222' }, { actor: 'test', jetzt: JETZT }).eintrag;
  aendern(datei, b.id, { status: 'kontaktiert' }, { actor: 'test', jetzt: JETZT });
  fs.mkdirSync(path.join(dir, 'lexware-angebote'));
  fs.writeFileSync(path.join(dir, 'lexware-angebote', 'offen.json'), JSON.stringify(lex(
    [{ id: 'o1', nummer: 'AG1', datum: '2026-11-04', kontaktId: 'k-1' }, { id: 'o3', nummer: 'AG3', datum: '2026-11-04', kontaktId: 'k-3' }],
    [{ id: 'g2', nummer: 'AG2', datum: '2026-11-04', kontaktId: 'k-2' }])));
  fs.writeFileSync(path.join(dir, 'lexware-angebote', 'kontakte.json'), JSON.stringify({ kontakte: KONTAKTE }));

  const r = serviceLexwareAbgleichen(dir, { jetzt: JETZT });
  assert.deepEqual(r.gesetzt.map(s => `${s.id}:${s.status}`), [`${b.id}:gewonnen`]);
  const nachher = leseAlle(datei);
  assert.equal(nachher.find(e => e.id === a.id).status, 'neu', 'mehrdeutig: unveraendert');
  const bNeu = nachher.find(e => e.id === b.id);
  assert.equal(bNeu.status, 'gewonnen');
  assert.deepEqual(bNeu.verlauf.at(-1), { wann: JETZT.toISOString(), wer: LEXWARE_AKTEUR, was: 'Kontaktiert → Gewonnen' });
  assert.deepEqual(lexwarePruefenJeAnfrage(dir), { [a.id]: { grund: 'mehrere Lexware-Kontakte passen', nummern: ['AG1', 'AG3'] } });

  // Ein Mensch nimmt "Gewonnen" zurueck: der naechste Lauf setzt es nicht wieder.
  aendern(datei, b.id, { status: 'termin' }, { actor: 'Laden', jetzt: JETZT });
  assert.deepEqual(serviceLexwareAbgleichen(dir, { jetzt: JETZT }).gesetzt, []);
  assert.equal(leseAlle(datei).find(e => e.id === b.id).status, 'termin');
});

test('Ohne Lexware-Ablage passiert nichts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-service-lexware-'));
  assert.deepEqual(serviceLexwareAbgleichen(dir, { jetzt: JETZT }), { verfuegbar: false, gesetzt: [], pruefen: [] });
  assert.equal(fs.existsSync(path.join(dir, 'serviceanfragen.json')), false);
});
