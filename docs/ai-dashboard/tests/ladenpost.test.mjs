// Ladenpost: Regeln der Ansicht, Verbindung zur Kundenakte und Rollen am Server. Nur erfundene Daten.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { teileZitat, kurzZeit } from '../lib/ladenpost.mjs';
import { createLadenpost } from '../../../scripts/ladenpost-api.mjs';
import * as echt from '../../../operations/lib/ladenpost.mjs';
import { ladenPostfachPfad } from '../../../operations/lib/laden-mails.mjs';

const ordner = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ladenpost-'));
  fs.writeFileSync(ladenPostfachPfad(dir), JSON.stringify({ host: 'imap.example.invalid', benutzer: 'laden@example.invalid', passwort: 'test-passwort' }), { mode: 0o600 });
  return dir;
};
const AKTE = { verfuegbar: true, kunde: { key: 'email:kunde@example.com', kunde: { name: 'Testkunde', email: 'kunde@example.com', telefon: '030 1' }, auftraege: [
  { name: '#1000', datum: '2026-11-01', auftragsart: 'ware', positionen: [{ titel: 'Teppich', farbe: 'Sand', menge: 1 }], verlauf: [{ label: 'Kunde hat bestellt', zustand: 'erledigt', am: '2026-11-01T10:00:00Z' }, { label: 'An Kunden raus', zustand: 'offen', am: null }], naechsterSchritt: { text: 'Beim Lieferanten bestellen' } },
  { name: '#TEST', testbestellung: true, verlauf: [] }] } };

test('Zitat: neuer Text offen, Verlauf darunter getrennt, Weiterleitung bleibt sichtbar', () => {
  assert.deepEqual(teileZitat('Ja, gern.\n\nAm 01.11.2026 um 10:00 schrieb Laden:\n> Passt das?'), { neu: 'Ja, gern.', alt: 'Am 01.11.2026 um 10:00 schrieb Laden:\n> Passt das?' });
  assert.equal(teileZitat('Danke\nVon: Laden\nGesendet: Montag\nAn: Kunde').neu, 'Danke');
  assert.equal(teileZitat('Von: mir\nder Teppich ist schön').alt, '');
  assert.equal(teileZitat('-----Ursprüngliche Nachricht-----\nInhalt').alt, '');
});

test('Zeit: heute Uhrzeit, sonst Datum', () => {
  const jetzt = new Date(2026, 10, 11, 12);
  assert.equal(kurzZeit(new Date(2026, 10, 11, 9, 5).toISOString(), jetzt), '09:05');
  assert.equal(kurzZeit(new Date(2026, 10, 9).toISOString(), jetzt), '09.11.');
  assert.equal(kurzZeit(null, jetzt), '');
});

test('Kunde: Akte ueber die Adresse, bei Shop-Mails ueber die Bestellnummer; Ausfall einer Quelle wird gesagt', async () => {
  const mails = { a: { gegenueber: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Frage' }, b: { gegenueber: { name: '', adresse: 'automat@example.org' }, betreff: 'Bestellung #1000' }, c: { gegenueber: { name: 'Neu', adresse: 'neu@example.org' }, betreff: 'Hallo' } };
  const gefragt = [];
  const lib = { ...echt, mailLesen: async (_, { id }) => mails[id], mailsMit: async (_, adresse) => { gefragt.push(adresse); if (adresse === 'neu@example.org') throw new Error('Zeitlimit'); return [{ id: 'a', am: '2026-11-02T10:00:00Z', betreff: 'Frage', vonUns: false }]; } };
  const api = { kundenDetail: ({ key }) => (key === 'email:kunde@example.com' ? AKTE : { verfuegbar: false }), kundenSuche: () => ({ treffer: [{ key: 'email:kunde@example.com', bestellungen: [{ name: '#1000' }] }] }) };
  const dir = ordner();
  const post = createLadenpost({ api, dir: () => dir, lib });
  const a = await post.kunde({ id: 'a' });
  assert.deepEqual([a.art, a.name, a.telefon, a.bestellungen.length, a.bestellungen[0].naechster], ['kunde', 'Testkunde', '030 1', 1, 'Beim Lieferanten bestellen']);
  assert.deepEqual(a.verlauf.map(v => v.text), ['Frage', '#1000: Kunde hat bestellt']);
  const b = await post.kunde({ id: 'b' });
  assert.equal(b.ueberNummer, '#1000');
  assert.equal(gefragt.at(-1), 'kunde@example.com', 'Mails des Kunden, nicht des Automaten');
  const c = await post.kunde({ id: 'c' });
  assert.equal(c.art, 'unbekannt');
  assert.match(c.hinweise[0], /Frühere Mails/);
});

test('Fehler: nie 502 (gilt als Neustart), ohne Zugangsdatei ein klarer Satz, kurze Suche abgelehnt', async () => {
  const dir = ordner();
  const lib = { ...echt, ordnerListe: async () => { throw new Error('ECONNRESET geheim'); } };
  const post = createLadenpost({ api: {}, dir: () => dir, lib });
  await assert.rejects(post.ordner(), e => e.status === 503 && !/geheim/.test(e.message));
  await assert.rejects(post.liste({ q: 'ab' }), e => e.status === 400);
  await assert.rejects(post.mail({ id: 'unsinn' }), e => e.status === 404 || e.status === 503);
  assert.match((await createLadenpost({ api: {}, dir: () => `${os.tmpdir()}/gibt-es-nicht` }).ordner()).hinweis, /noch nicht eingerichtet/);
});

test('Server: ohne Anmeldung nichts, Rolle "lesen" bekommt keine Mails', async () => {
  const { benutzerAnlegen, schreibeBenutzer } = await import('../../../operations/lib/benutzer.mjs').catch(() => ({}));
  if (!benutzerAnlegen) return assert.fail('Benutzer-Modul nicht gefunden');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ladenpost-rollen-'));
  let liste = benutzerAnlegen([], { name: 'Lena Lesen', kuerzel: 'lena', passwort: 'platzhalter-lesen-1', rolle: 'lesen' });
  liste = benutzerAnlegen(liste, { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mitarbeiter-1', rolle: 'mitarbeiter' });
  schreibeBenutzer(liste, path.join(dir, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = dir;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const { requestHandler } = await import('../../../scripts/serve-dashboard.mjs?case=ladenpost');
  delete process.env.TP_DASHBOARD_PASSWORT;
  const s = http.createServer(requestHandler);
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    const keks = async (name, passwort) => (await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort }) })).headers.get('set-cookie').split(';')[0];
    const lena = await keks('lena', 'platzhalter-lesen-1');
    const mona = await keks('mona', 'platzhalter-mitarbeiter-1');
    for (const p of ['post-ordner', 'post-liste', 'post-mail?id=x', 'post-anhang?id=x&teil=1', 'post-kunde?id=x']) {
      assert.equal((await fetch(`${base}/api/laden/${p}`)).status, 401, p);
      assert.equal((await fetch(`${base}/api/laden/${p}`, { headers: { cookie: lena } })).status, 403, p);
      assert.equal((await fetch(`${base}/api/laden/${p}`, { headers: { cookie: mona } })).status, /ordner|liste/.test(p) ? 200 : 503, `${p}: darf, aber ohne Zugangsdatei`);
    }
  } finally { await new Promise(r => s.close(r)); }
});
