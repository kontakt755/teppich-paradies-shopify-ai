// Ladenpost "Antwort vorschlagen": zweite Runde der unabhaengigen Pruefung. 28 Saetze, die vorher durchrutschten, muessen
// markiert werden; von 30 harmlosen darf hoechstens einer markiert sein. Nachgebildete KI-Antworten, nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DURCHRUTSCHER, HARMLOS, HEUTE_R2, KUNDE_R2, MAIL_R2, PRODUKTE_R2, WISSEN_R2 } from './fixtures/ladenpost-ki-runde2.mjs';
import { testPrivat } from '../lib/ladenpost-ki-bewertung.mjs';
import { shopstand2026 } from './_shopstand-2026.mjs';
import { erzeugeVorschlag } from '../lib/ladenpost-ki.mjs';
import { offenerPlatzhalter } from '../../docs/ai-dashboard/lib/ladenpost.mjs';

const privat = testPrivat(WISSEN_R2);
const wurzel = shopstand2026();
const entwurf = async satz => (await erzeugeVorschlag({ mail: MAIL_R2, kunde: KUNDE_R2, heute: HEUTE_R2, privat, wurzel, produktNamen: () => new Set(PRODUKTE_R2),
  claude: async () => JSON.stringify({ result: JSON.stringify({ kurz: 'k', entwurf: `Guten Tag,\n\n${satz}` }) }) })).entwurf;

test('Runde 2: alle 28 Durchrutscher werden markiert', async () => {
  assert.equal(DURCHRUTSCHER.length, 28);
  const durch = [];
  for (const satz of DURCHRUTSCHER) { const e = await entwurf(satz); if (!offenerPlatzhalter(e)) durch.push(e); }
  assert.deepEqual(durch, []);
});

test('Runde 2: von 30 harmlosen Saetzen hoechstens einer markiert (der Termin aus der Notiz, gewollt)', async () => {
  assert.equal(HARMLOS.length, 30);
  const markiert = [];
  for (const satz of HARMLOS) if (offenerPlatzhalter(await entwurf(satz))) markiert.push(satz);
  assert.ok(markiert.length <= 1, markiert.join(' | '));
  // Notizen belegen nichts mehr: der Termin aus dem Telefonat ist zu pruefen (Stichwort eintragen).
  assert.deepEqual(markiert, ['der Liefertermin am 12.01. bleibt wie telefonisch besprochen.']);
});

test('Runde 2: Frage an den Kunden ist keine Aussage, dieselbe Angabe als Aussage schon', async () => {
  assert.equal(offenerPlatzhalter(await entwurf('bitte teilen Sie uns mit, ob Sie eine Fußbodenheizung haben.')), null);
  assert.equal(offenerPlatzhalter(await entwurf('haben Sie eine Fußbodenheizung?')), null);
  assert.ok(offenerPlatzhalter(await entwurf('der Teppich ist für Fußbodenheizung geeignet.')));
  assert.ok(offenerPlatzhalter(await entwurf('egal ob mit Fußbodenheizung, der Teppich ist geeignet.')));
});
