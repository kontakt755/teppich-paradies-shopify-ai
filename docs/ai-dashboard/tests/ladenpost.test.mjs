// Ladenpost: Regeln der Ansicht, Verbindung zur Kundenakte und Rollen am Server. Nur erfundene Daten.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { betreffMit, kurzZeit, offenerPlatzhalter, teileZitat, verlaufMit, vorgangStand } from '../lib/ladenpost.mjs';
import { createLadenpost } from '../../../scripts/ladenpost-api.mjs';
import * as echt from '../../../operations/lib/ladenpost.mjs';
import * as schreib from '../../../operations/lib/ladenpost-schreiben.mjs';
import { leseVorgaenge, vorgaengePfad } from '../../../operations/lib/ladenpost-vorgaenge.mjs';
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
  const mails = { a: { gegenueber: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Frage' }, b: { gegenueber: { name: '', adresse: 'mailer@shopify.com' }, betreff: 'Bestellung #1000' }, c: { gegenueber: { name: 'Neu', adresse: 'neu@example.org' }, betreff: 'Hallo' } };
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
    for (const p of ['post-vorgang', 'post-senden', 'post-verschieben', 'post-gelesen', 'post-entwurf']) {
      const ruf = cookie => fetch(`${base}/api/laden/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{}' });
      assert.equal((await ruf(lena)).status, 403, p);
      assert.equal((await ruf(mona)).status, 503, `${p}: darf, aber ohne Zugangsdatei`);
      assert.equal((await fetch(`${base}/api/laden/${p}`, { headers: { cookie: mona } })).status, 405, `${p}: nur POST`);
    }
  } finally { await new Promise(r => s.close(r)); }
});

test('Stand: das juengste Ereignis entscheidet, wer dran ist', () => {
  const jetzt = new Date('2026-12-22T10:00:00Z');
  const ein = (am, posteingang = true) => ({ am, vonUns: false, posteingang });
  const aus = am => ({ am, vonUns: true });
  const st = o => vorgangStand({ jetzt, ...o });
  const hand = (art, am, mehr = {}) => ({ stand: { art, am }, wer: 'Person A', ...mehr });
  assert.equal(st({ mails: [ein('2026-12-21T10:00:00Z')] }).art, 'neu');
  assert.equal(st({ mails: [ein('2026-12-21T10:00:00Z', false)] }), null, 'einsortierte Mail ohne Vorgang ist keine Arbeit');
  const wartet = st({ mails: [ein('2026-12-10T10:00:00Z'), aus('2026-12-11T10:00:00Z')] });
  assert.deepEqual([wartet.art, wartet.nachfassenAm, wartet.faellig], ['kunde', '2026-12-18', true]);
  assert.equal(st({ mails: [aus('2026-12-01T10:00:00Z')] }), null, 'ohne Klick nach 14 Tagen keine Erinnerung mehr');
  assert.deepEqual([st({ mails: [aus('2026-12-11T10:00:00Z'), ein('2026-12-12T10:00:00Z')] })].map(s => [s.art, s.grund])[0], ['wir', 'Antwort da']);
  assert.equal(st({ vorgang: hand('erledigt', '2026-12-13T10:00:00Z'), mails: [ein('2026-12-12T10:00:00Z')] }).art, 'erledigt');
  assert.equal(st({ vorgang: hand('erledigt', '2026-12-13T10:00:00Z'), mails: [ein('2026-12-14T10:00:00Z')] }).art, 'wir', 'neue Mail oeffnet wieder');
  assert.equal(st({ lieferant: true, mails: [aus('2026-12-20T10:00:00Z')] }), null);
  assert.equal(st({ vorgang: hand('kunde', '2026-12-20T10:00:00Z', { nachfassenAm: '2027-01-10' }), mails: [aus('2026-12-20T10:00:05Z')] }).nachfassenAm, '2027-01-10', 'Ablage der eigenen Mail ueberschreibt den Termin nicht');
  const termin = hand('kunde', '2026-12-10T10:00:00Z', { nachfassenAm: '2027-01-10' });
  assert.equal(st({ vorgang: termin, mails: [aus('2026-12-20T10:00:00Z')] }).nachfassenAm, '2027-01-10', 'spaetere eigene Mail zieht den Termin nicht vor');
  assert.equal(st({ vorgang: termin, mails: [ein('2026-12-15T10:00:00Z'), aus('2026-12-20T10:00:00Z')] }).nachfassenAm, '2026-12-27', 'nach einer Antwort des Kunden zaehlt neu');
});

test('Verlauf, Betreff und Platzhalter', () => {
  const v = verlaufMit([{ art: 'aus', am: '2026-12-20T10:00:05Z', text: 'AW: Frage' }], [{ art: 'gesendet', am: '2026-12-20T10:00:00Z', wer: 'Person A', text: 'Mail gesendet: AW: Frage' }, { art: 'angerufen', am: '2026-12-21T10:00:00Z', wer: 'Person B', text: 'Kunde angerufen' }]);
  assert.deepEqual(v.map(x => [x.art, x.wer]), [['notiz', 'Person B'], ['aus', 'Person A']]);
  assert.equal(betreffMit('AW', 'Re: AW:  Frage'), 'AW: Frage');
  assert.equal(offenerPlatzhalter('Lieferung am [Termin eintragen].'), '[Termin eintragen]');
  assert.equal(offenerPlatzhalter('Größe [200 x 300]'), null);
});

test('Senden: prueft vor dem Versand, traegt danach den Stand ein, zweiter Klick sendet nicht noch einmal', async () => {
  const dir = ordner();
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), '["Person A"]');
  const gesendet = [];
  const lib = { ...echt, mailLesen: async () => ({ gegenueber: { name: 'T', adresse: 'kunde@example.com' }, von: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Frage', am: '2026-12-20T10:00:00Z', text: 'Passt das?', an: 'laden@example.invalid', messageId: '<a@example.com>', referenzen: [], dateien: [] }) };
  const schreiben = { ...schreib, sendeLadenmail: async (_, m) => { gesendet.push(m); return { hinweis: null }; } };
  const post = createLadenpost({ api: { kundenDetail: () => ({}), kundenSuche: () => ({}) }, dir: () => dir, lib, schreiben });
  const gut = { sendeId: 'abcdefgh-12345678', art: 'antwort', id: 'a', an: 'kunde@example.com', kopie: '', betreff: 'AW: Frage', text: 'Ja.', wer: 'Person A' };
  await assert.rejects(post.senden(gut), e => e.status === 503 && /Signatur/.test(e.message));
  fs.writeFileSync(path.join(dir, 'ladenpost-signatur.txt'), 'Mit freundlichen Grüßen\nTestladen\n');
  for (const f of [{ wer: 'Fremd' }, { text: ' ' }, { text: 'Am [Termin eintragen]' }, { an: 'kaputt' }, { an: '' }, { betreff: '' }, { art: 'x' }, { dateien: [{ name: 'a', inhalt: '%%' }] }, { an: Array.from({ length: 11 }, (_, i) => `k${i}@example.com`).join(',') }]) await assert.rejects(post.senden({ ...gut, ...f }), e => e.status === 400, JSON.stringify(f).slice(0, 60));
  assert.equal(gesendet.length, 0);
  await post.senden(gut);
  await post.senden(gut);
  await assert.rejects(post.senden({ ...gut, text: 'Nein.' }), e => e.status === 409 && /schon raus/.test(e.message));
  assert.equal(gesendet.length, 1);
  assert.match(gesendet[0].text, /^Ja\.\n\nMit freundlichen Grüßen\nTestladen\n\nAm .* schrieb T:\n> Passt das\?$/);
  assert.deepEqual([gesendet[0].inReplyTo, gesendet[0].antwortAuf], ['<a@example.com>', 'a']);
  const v = leseVorgaenge(vorgaengePfad(dir))['kunde@example.com'];
  assert.deepEqual([v.stand.art, v.eintraege.length, v.wer], ['kunde', 1, 'Person A']);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'ladenpost-gesendet.json'), 'utf8'), /example|Frage/, 'keine Inhalte in den Sendekennungen');
});

test('Entwurf: Claude bekommt Mail und Akte, sendet nie', async () => {
  const dir = ordner();
  const prompts = [];
  const lib = { ...echt, mailLesen: async () => ({ gegenueber: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Frage', text: 'Passt das?' }), mailsMit: async () => [] };
  const post = createLadenpost({ api: { kundenDetail: () => AKTE, kundenSuche: () => ({}) }, dir: () => dir, lib, schreiben: {}, claude: async p => { prompts.push(p); return '{"kurz":"k","entwurf":"Guten Tag,","heikel":false}'; } });
  assert.deepEqual(await post.entwurf({ id: 'a', stichworte: 'ja' }), { kurz: 'k', entwurf: 'Guten Tag,', heikel: false });
  assert.match(prompts[0], /Passt das\?[\s\S]*/);
  assert.match(prompts[0], /Bestellung #1000/);
  assert.doesNotMatch(prompts[0], /Beim Lieferanten bestellen/, 'interner Schritt bleibt draussen');
});

test('Bestellnummer im Betreff eines Fremden oeffnet nie die Akte des Bestellkunden', async () => {
  const dir = ordner();
  const lib = { ...echt, mailLesen: async () => ({ gegenueber: { name: 'Fremd', adresse: 'fremd@example.org' }, betreff: 'Frage zu #1000', text: 'Hallo' }), mailsMit: async () => [] };
  const api = { kundenDetail: ({ key }) => (key === 'email:kunde@example.com' ? AKTE : { verfuegbar: false }), kundenSuche: () => ({ treffer: [{ key: 'email:kunde@example.com', bestellungen: [{ name: '#1000' }] }] }) };
  const k = await createLadenpost({ api, dir: () => dir, lib }).kunde({ id: 'x' });
  assert.deepEqual([k.art, k.adresse, k.bestellungen.length], ['unbekannt', 'fremd@example.org', 0]);
});

test('Nachfassdatum: wird auch gespeichert, wenn bisher niemand etwas geklickt hat', async () => {
  const dir = ordner();
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), '["Person A"]');
  const jetzt = new Date('2026-12-22T10:00:00Z');
  const lib = { ...echt, mailLesen: async () => ({ gegenueber: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Angebot', text: '' }), juengsteMails: async () => [{ id: 'a', am: '2026-12-12T10:00:00Z', adresse: 'kunde@example.com', name: 'T', betreff: 'Angebot', vonUns: true }] };
  const post = createLadenpost({ api: { kundenDetail: () => ({}), kundenSuche: () => ({}) }, dir: () => dir, lib, now: () => jetzt });
  assert.equal((await post.vorgaenge()).vorgaenge[0].stand.faellig, true);
  const v = await post.vorgang({ id: 'a', aktion: 'nachfassen', wer: 'Person A', nachfassenAm: '2027-01-11' });
  assert.deepEqual([v.stand.art, v.stand.nachfassenAm, v.stand.faellig], ['kunde', '2027-01-11', false]);
  // Kundenmail kam vor dem Klick an, die Uebersicht kannte sie noch nicht: sie muss trotzdem gewinnen.
  const gespeichert = leseVorgaenge(vorgaengePfad(dir))['kunde@example.com'];
  assert.equal(vorgangStand({ vorgang: gespeichert, jetzt, mails: [{ am: '2026-12-22T09:59:30Z', vonUns: false }] }).art, 'wir');
});
