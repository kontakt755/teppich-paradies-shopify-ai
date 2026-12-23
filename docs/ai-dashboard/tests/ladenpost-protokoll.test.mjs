// Ladenpost, Gegenpruefung P2-6: Rueckfragen nennen Kundenadressen und kontakt@-Uhrzeiten. Sie gehoeren nicht ins
// Dienstprotokoll und nicht an "Fehler melden". Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { protokollText } from '../../../scripts/ladenpost-api.mjs';
import { fehlerZusatz } from '../kern/api.mjs';

const RUECKFRAGE = 'Aus dem Hauptpostfach (kontakt@) wurde um 10:55 Uhr an kunde@example.com geschrieben. Deine Mail ist noch nicht raus.';

test('LP-FIX P2-6 Protokoll und Fehlermeldung: bei der Ladenpost nur die Art, nie Adresse oder Uhrzeit', () => {
  for (const [pfad, status] of [['/api/laden/post-senden', 409], ['/api/laden/post-vorgang', 400], ['/api/laden/post-kunde', 404]]) {
    for (const text of [protokollText(pfad, status, { error: RUECKFRAGE }), fehlerZusatz(pfad, status, RUECKFRAGE)]) {
      assert.equal(/@|\d\d:\d\d/.test(text), false, `${pfad} ${status}: ${text}`);
    }
  }
  assert.equal(protokollText('/api/laden/post-senden', 409, { error: RUECKFRAGE }), 'Rückfrage (Wortlaut nicht protokolliert)');
  assert.equal(fehlerZusatz('/api/laden/post-senden', 409, RUECKFRAGE), 'Rückfrage');
  // Gegenproben: Stoerungen des Dienstes und andere Bereiche behalten ihren Text.
  assert.equal(protokollText('/api/laden/post-senden', 503, { error: 'Der Mailserver antwortet gerade nicht.' }), 'Der Mailserver antwortet gerade nicht.');
  assert.equal(protokollText('/api/einkauf/bestellungen', 400, { error: 'Bitte Menge angeben' }), 'Bitte Menge angeben');
  assert.equal(fehlerZusatz('/api/einkauf/bestellungen', 400, 'Bitte Menge angeben'), 'Bitte Menge angeben');
});

test('LP-FIX P2-6 Der Server protokolliert API-Fehler ueber protokollText', () => {
  const quelle = fs.readFileSync(new URL('../../../scripts/serve-dashboard.mjs', import.meta.url), 'utf8');
  const zeile = quelle.split('\n').find(z => z.includes("logFehler('api'"));
  assert.match(zeile, /protokollText\(pathname, status, body\)/);
});
