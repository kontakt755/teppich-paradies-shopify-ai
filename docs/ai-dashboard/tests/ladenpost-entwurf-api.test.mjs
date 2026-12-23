// Ladenpost: Entwurf von Claude am Server - Fakten im Prompt, nichts aus kontakt@, kein Aufruf ohne Klick. Modell ist eine Attrappe.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLadenpost } from '../../../scripts/ladenpost-api.mjs';
import * as echt from '../../../operations/lib/ladenpost.mjs';
import { ladenPostfachPfad } from '../../../operations/lib/laden-mails.mjs';
import { postfachPfad } from '../../../operations/lib/nachfass-versand.mjs';

const AKTE = { verfuegbar: true, kunde: { key: 'email:kunde@example.com', kunde: { name: 'Testkunde', email: 'kunde@example.com' }, auftraege: [
  { name: '#1000', datum: '2026-12-10', auftragsart: 'ware', positionen: [{ titel: 'Velours', farbe: 'Sand', menge: 1 }],
    verlauf: [{ label: 'Kunde hat bestellt', zustand: 'erledigt', am: '2026-12-10T10:00:00Z' }, { label: 'An Kunden raus', zustand: 'erledigt', am: '2026-12-20T10:00:00Z' }],
    naechsterSchritt: { text: 'Beim Lieferanten nachfassen' } }] } };

function aufbau({ antwort = '{"kurz":"k","entwurf":"Guten Tag,","heikel":false}' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ladenpost-ki-'));
  fs.writeFileSync(ladenPostfachPfad(dir), JSON.stringify({ host: 'imap.example.invalid', benutzer: 'laden@example.invalid', passwort: 'test-passwort' }), { mode: 0o600 });
  fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
  fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: 'smtp.example.invalid', port: 465, benutzer: 'haupt@example.invalid', passwort: 'test-passwort' }), { mode: 0o600 });
  const prompts = [];
  const lib = { ...echt, mailLesen: async () => ({ gegenueber: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Wo bleibt meine Bestellung?', text: 'Wann kommt mein Teppich?' }), mailsMit: async () => [], juengsteMails: async () => [] };
  // Das Hauptpostfach liefert hier absichtlich mehr als erlaubt: nichts davon darf im Prompt landen.
  const hauptGesendet = async () => [{ an: ['kunde@example.com'], am: Date.parse('2026-12-21T12:00:00Z'), betreff: 'GEHEIMER-BETREFF', text: 'GEHEIMER-TEXT aus kontakt', automatisch: false }];
  const post = createLadenpost({ api: { kundenDetail: () => AKTE, kundenSuche: () => ({}) }, dir: () => dir, lib, schreiben: {}, now: () => new Date('2026-12-23T10:00:00Z'), hauptGesendet,
    claude: async p => { prompts.push(p); return antwort; } });
  return { post, prompts };
}

test('Entwurf: Prompt traegt belegte Fakten (Oeffnungszeiten, Versandstand), aus kontakt@ nur dass und wann', async () => {
  const { post, prompts } = aufbau();
  await post.entwurf({ id: 'a', stichworte: '' });
  const p = prompts[0];
  assert.match(p, /<fakten>[\s\S]*Öffnungszeiten: Das Fachgeschäft ist geöffnet Montag bis Freitag/);
  assert.match(p, /Bestellung #1000: an Sie versendet bzw. übergeben am 20.12.2026/);
  assert.match(p, /Aus dem Hauptpostfach wurde am 21.12.2026 schon geantwortet; was dort stand, ist nicht bekannt./);
  assert.doesNotMatch(p, /GEHEIM/, 'kein Betreff und kein Text aus kontakt@');
  assert.doesNotMatch(p, /Beim Lieferanten nachfassen/, 'interner naechster Schritt bleibt draussen');
});

test('Entwurf: belegter Versandstand bleibt, erfundener Termin und Gratis-Zusage werden markiert', async () => {
  const entwurf = 'Guten Tag,\n\nIhre Bestellung #1000 wurde am 20.12. versendet. Ein zweiter Teppich kommt nächste Woche Dienstag, die Lieferung ist kostenlos.';
  const { post } = aufbau({ antwort: JSON.stringify({ kurz: 'k', entwurf, heikel: false }) });
  const r = await post.entwurf({ id: 'a', stichworte: '' });
  assert.equal(r.entwurf, 'Guten Tag,\n\nIhre Bestellung #1000 wurde am 20.12. versendet. Ein zweiter Teppich kommt [Termin prüfen: nächste Woche Dienstag], die Lieferung ist [Zusage prüfen: kostenlos].');
  assert.deepEqual(r.pruefen, ['Termin prüfen: nächste Woche Dienstag', 'Zusage prüfen: kostenlos']);
});

test('Ohne Klick kein Aufruf: Lesen, Kundenakte und Liste fragen Claude nie', async () => {
  const { post, prompts } = aufbau();
  await post.mail({ id: 'a' });
  await post.kunde({ id: 'a' });
  await post.vorgaenge().catch(() => {});
  assert.equal(prompts.length, 0);
  await post.entwurf({ id: 'a' });
  assert.equal(prompts.length, 1);
});

test('Ohne Klick kein Aufruf: die Ansicht ruft den Entwurf nur aus dem Knopf „Entwurf von Claude“', () => {
  const quelle = fs.readFileSync(new URL('../ansichten/post-schreiben.mjs', import.meta.url), 'utf8');
  assert.equal(quelle.match(/\/api\/laden\/post-entwurf/g).length, 1);
  const aufrufe = [...quelle.matchAll(/(?<!function )\bentwurf\(b, zeichne\)/g)].map(m => quelle.slice(quelle.lastIndexOf('\n', m.index), m.index));
  assert.deepEqual(aufrufe.length, 1);
  assert.match(aufrufe[0], /von\('data-brief-ki'\)/);
  assert.match(quelle, /data-brief-pruefen/, 'Liste „Bitte prüfen“ ueber dem Text');
});
