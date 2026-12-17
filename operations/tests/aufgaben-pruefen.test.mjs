import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { laufe } from '../scripts/aufgaben-pruefen.mjs';
import { lies, schreib, baueEintrag, kommentiere } from '../lib/organisation-speicher.mjs';

// Nur ein Wegwerf-Ordner, keine Betriebsdaten; die Seite liefert eine Attrappe, kein Netz.
const JETZT = new Date('2026-03-02T09:30:00Z');

test('Prüflauf: was das Dashboard während der Messung speichert, bleibt erhalten', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-aufgaben-pruefen-'));
  const datei = path.join(dir, 'organisation', 'eintraege.json');
  const aufgabe = baueEintrag({ titel: 'Seite erreichbar', pruefTyp: 'AUTO', pruefung: { art: 'shop-erreichbar', pfad: '/pages/test' } }, { jetzt: JETZT });
  schreib({ version: 1, eintraege: [aufgabe] }, datei);

  // Waehrend die Seite abgerufen wird, legt jemand eine Notiz an und kommentiert die Aufgabe.
  const holenFn = async () => {
    const d = lies(datei);
    d.eintraege.push(baueEintrag({ typ: 'NOTE', titel: 'Notiz aus dem Laden' }, { jetzt: JETZT }));
    kommentiere(d.eintraege.find(e => e.id === aufgabe.id), 'Kommentar während der Prüfung', { jetzt: JETZT });
    schreib(d, datei);
    return { status: 200, text: async () => '' };
  };
  const r = await laufe({ datei, holenFn, basis: 'https://shop.example.invalid', jetzt: JETZT });
  assert.equal(r.geprueft, 1);
  assert.equal(r.erfuellt, 1);
  assert.equal(r.ergebnisse[0].nachher, 'DONE');

  const danach = lies(datei);
  assert.ok(danach.eintraege.some(e => e.titel === 'Notiz aus dem Laden'), 'die neue Notiz ist noch da');
  const geprueft = danach.eintraege.find(e => e.id === aufgabe.id);
  assert.deepEqual(geprueft.kommentare.map(k => k.text), ['Kommentar während der Prüfung'], 'der Kommentar ist noch da');
  assert.equal(geprueft.status, 'DONE', 'und das Messergebnis steht trotzdem am Eintrag');
  assert.equal(geprueft.pruefungen.length, 1);
});

test('Prüflauf: eine während der Messung gelöschte Aufgabe kommt nicht zurück', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-aufgaben-pruefen-'));
  const datei = path.join(dir, 'organisation', 'eintraege.json');
  const aufgabe = baueEintrag({ titel: 'Seite erreichbar', pruefTyp: 'AUTO', pruefung: { art: 'shop-erreichbar', pfad: '/pages/test' } }, { jetzt: JETZT });
  schreib({ version: 1, eintraege: [aufgabe] }, datei);
  const holenFn = async () => {
    schreib({ version: 1, eintraege: [] }, datei);
    return { status: 200, text: async () => '' };
  };
  const r = await laufe({ datei, holenFn, basis: 'https://shop.example.invalid', jetzt: JETZT });
  assert.equal(r.geprueft, 0);
  assert.deepEqual(lies(datei).eintraege, []);
});
