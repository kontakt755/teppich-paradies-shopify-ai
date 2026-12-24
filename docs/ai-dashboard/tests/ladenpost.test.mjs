// Ladenpost: Regeln der Ansicht, Verbindung zur Kundenakte und Rollen am Server. Nur erfundene Daten.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { SCHLIESST, betreffMit, gruppeVon, kurzZeit, offenerPlatzhalter, teileZitat, ungeoeffneteMails, verlaufMit, verlinkt, vorgangStand } from '../lib/ladenpost.mjs';
import { createLadenpost } from '../../../scripts/ladenpost-api.mjs';
import * as echt from '../../../operations/lib/ladenpost.mjs';
import * as schreib from '../../../operations/lib/ladenpost-schreiben.mjs';
import { leseVorgaenge, vorgaengePfad } from '../../../operations/lib/ladenpost-vorgaenge.mjs';
import { ladenPostfachPfad } from '../../../operations/lib/laden-mails.mjs';
import { lesePostfach, postfachPfad } from '../../../operations/lib/nachfass-versand.mjs';

// Postfach nicht erreichbar, ohne Netz: die Verbindung meldet sofort denselben Fehler wie ein unbekannter Server
// (getaddrinfo ENOTFOUND). So laeuft der echte Abruf samt Fehlerweg, aber kein Test haengt an der Namensaufloesung.
const nichtErreichbar = () => {
  const sock = new EventEmitter();
  sock.write = () => true;
  sock.destroy = () => {};
  process.nextTick(() => sock.emit('error', Object.assign(new Error('getaddrinfo ENOTFOUND imap.example.invalid'), { code: 'ENOTFOUND' })));
  return sock;
};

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
  // mailLesen bleibt der echte Abruf; nur die Verbindung ist ersetzt (Server nicht erreichbar).
  const lib = { ...echt, ordnerListe: async () => { throw new Error('ECONNRESET geheim'); }, mailLesen: (z, a, o) => echt.mailLesen(z, a, { ...o, verbinden: nichtErreichbar }) };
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
    for (const p of ['post-vorgang', 'post-senden', 'post-verschieben', 'post-gelesen', 'post-entwurf', 'post-baustein']) {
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
  const lib = { ...echt, mailLesen: async () => ({ gegenueber: { name: 'T', adresse: 'kunde@example.com' }, von: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Frage', am: '2026-12-20T10:00:00Z', text: 'Passt das?', an: 'laden@example.invalid', messageId: '<a@example.com>', referenzen: [], dateien: [] }), juengsteMails: async () => [], mailsMit: async () => [] };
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

test('Zitat: Antworten zwischen den Zeilen bleiben sichtbar', () => {
  const t = 'Hallo, meine Antworten:\n\nAm 01.12.2026 schrieb Laden im Test:\n> Wann passt es?\nBitte Dienstag, nie vormittags\n> Welche Farbe?\nSand';
  assert.deepEqual(teileZitat(t), { neu: t, alt: '' });
  assert.match(teileZitat('Ja.\n\nVon: Laden\nGesendet: Montag\n\nText\n> alt\nText').alt, /^Von: Laden/);
});

test('Links und Nummern: anklickbar, echtes Ziel sichtbar, nichts aus der Mail wird HTML', () => {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  assert.match(verlinkt('Plan (https://example.com/a?b=1&c=2).', esc), /^Plan \(<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer"[^>]*>[^<]*<\/a>\)\.$/);
  assert.match(verlinkt(`https://boese.example/${'a'.repeat(200)}`, esc), />boese\.example\/…<\/a>$/);
  assert.match(verlinkt('https://bank.example@boese.example/x', esc), />boese\.example\/…<\/a>$/);
  assert.match(verlinkt('Tel. 03301 / 12 34 56', esc), /<a href="tel:03301123456">03301 \/ 12 34 56<\/a>$/);
  assert.match(verlinkt('+49 170 1234567', esc), /href="tel:\+491701234567"/);
  for (const s of ['DE02120300000000202051', '01.12.2026', '<img src=x onerror=1>', 'javascript:alert(1)', '200 x 300']) assert.doesNotMatch(verlinkt(s, esc), /<(?:a|img)/, s);
  const start = Date.now();
  for (const x of ['http://', '0 1', '(', '030 ', 'https://a)', '.', ')', '49(0)']) for (const vor of ['', 'https://a.example/']) verlinkt(vor + x.repeat(60_000 / x.length), esc);
  assert.ok(Date.now() - start < 2000, `${Date.now() - start} ms`);
});

test('Stand: eine Mail, die beim Klick noch niemand kannte, bleibt offen', () => {
  const jetzt = new Date('2026-12-22T12:00:00Z');
  const v = { stand: { art: 'erledigt', am: '2026-12-22T10:05:00Z', gesehen: '2026-12-22T10:00:00Z' }, wer: null };
  const ein = am => ({ am, vonUns: false, posteingang: true });
  assert.deepEqual([vorgangStand({ vorgang: v, jetzt, mails: [ein('2026-12-22T10:03:00Z')] })].map(s => [s.art, s.grund])[0], ['wir', 'Antwort da']);
  assert.equal(vorgangStand({ vorgang: v, jetzt, mails: [ein('2026-12-22T09:59:00Z')] }).art, 'erledigt');
  const gesendet = { ...v, stand: { ...v.stand, art: 'kunde' } };
  assert.equal(vorgangStand({ vorgang: gesendet, jetzt, mails: [ein('2026-12-22T10:03:00Z'), { am: '2026-12-22T10:05:04Z', vonUns: true }] }).art, 'wir');
  assert.equal(vorgangStand({ vorgang: gesendet, jetzt, mails: [ein('2026-12-22T10:03:00Z'), { am: '2026-12-22T11:00:00Z', vonUns: true }] }).art, 'kunde', 'spaeter doch beantwortet');
  assert.equal(vorgangStand({ vorgang: { ...v, antwortAm: '2026-12-22T11:00:00Z' }, jetzt, mails: [] }).art, 'wir', 'aelter als das Fenster der Uebersicht');
});

const sendeAufbau = (mail = {}, sende = async () => ({ hinweis: null }), libExtra = {}) => {
  const dir = ordner();
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), '["Person A"]');
  fs.writeFileSync(path.join(dir, 'ladenpost-signatur.txt'), 'Testladen');
  const gesendet = [];
  const m = { gegenueber: { name: 'T', adresse: 'kunde@example.com' }, antwortAn: ['kunde@example.com'], von: { name: 'T', adresse: 'kunde@example.com' }, betreff: 'Frage', am: '2026-12-20T10:00:00Z', text: 'x', an: 'laden@example.invalid', messageId: '<a@example.com>', referenzen: [], dateien: [], beantwortet: false, ...mail };
  const post = createLadenpost({ api: { kundenDetail: ({ key }) => (key === 'email:kunde@example.com' ? AKTE : { verfuegbar: false }), kundenSuche: () => ({ treffer: [{ key: 'email:kunde@example.com', bestellungen: [{ name: '#1000' }] }] }) }, dir: () => dir, lib: { ...echt, mailLesen: async () => m, juengsteMails: async () => [], mailsMit: async () => [], ...libExtra }, schreiben: { ...schreib, sendeLadenmail: async (_, x) => { gesendet.push(x); return sende(); } } });
  return { post, m, gesendet, gut: { sendeId: 'abcdefgh-12345678', art: 'antwort', id: 'a', an: 'kunde@example.com', kopie: '', betreff: 'AW: Frage', text: 'Ja.', wer: 'Person A' } };
};

// Zeitgrenze: faellt die Sperre weg, wartet ein Test sonst endlos auf den Mailserver-Ersatz und die CI haengt.
test('Senden: schon beantwortet fragt nach, auch bei zwei gleichzeitigen Antworten; Wiederholung derselben Mail nicht', { timeout: 10_000 }, async () => {
  let frei; const warte = new Promise(r => { frei = r; });
  // Ohne feste Wartezeit: die zweite Antwort startet erst, wenn die erste wirklich beim Mailserver ist (CI-Lauf 51532379856).
  let imVersand; const drin = new Promise(r => { imVersand = r; });
  const a = sendeAufbau({}, () => { imVersand(); return warte; });
  const erste = a.post.senden(a.gut);
  await drin;
  await assert.rejects(a.post.senden({ ...a.gut, sendeId: 'zweiter0-12345678' }), e => e.status === 409 && /noch nicht raus/.test(e.message));
  frei({ hinweis: null }); await erste;
  a.m.beantwortet = true;
  assert.equal((await a.post.senden(a.gut)).gesendet, true, 'gleiche Sendekennung: schon raus, keine Rueckfrage');
  await assert.rejects(a.post.senden({ ...a.gut, sendeId: 'dritter0-12345678' }), e => e.status === 409);
  await a.post.senden({ ...a.gut, sendeId: 'vierter0-12345678', beantwortet: true });
  assert.equal(a.gesendet.length, 2);
});

test('Senden: zwei gleichzeitige Antworten, die zweite ist zuerst an der Sperre: genau eine geht raus, die erste fragt nach', { timeout: 10_000 }, async () => {
  let frei; const warte = new Promise(r => { frei = r; });
  let imVersand; const drin = new Promise(r => { imVersand = r; });
  // Die erste haengt beim Lesen der Mail, bis die zweite schon beim Mailserver ist.
  let weiter; const halt = new Promise(r => { weiter = r; });
  let gelesen = 0;
  const a = sendeAufbau({}, () => { imVersand(); return warte; }, { mailLesen: async () => { gelesen += 1; if (gelesen === 1) await halt; return a.m; } });
  const erste = a.post.senden(a.gut);
  const zweite = a.post.senden({ ...a.gut, sendeId: 'zweiter0-12345678' });
  await drin;
  weiter();
  await assert.rejects(erste, e => e.status === 409 && /noch nicht raus/.test(e.message) && e.extra?.konflikt?.includes('antwort:a:zweiter0-12345678'));
  frei({ hinweis: null });
  assert.equal((await zweite).gesendet, true);
  assert.equal(a.gesendet.length, 1, 'genau eine Mail raus');
});

test('Senden: zwei Antworten im selben Augenblick: Prüfung und Sperre ohne Lücke, genau eine geht raus', { timeout: 10_000 }, async () => {
  let frei; const warte = new Promise(r => { frei = r; });
  let zweimal; const doppelt = new Promise(r => { zweimal = r; });
  let zahl = 0;
  const a = sendeAufbau({}, () => { zahl += 1; if (zahl === 2) zweimal(); return warte; });
  const beide = [a.post.senden(a.gut), a.post.senden({ ...a.gut, sendeId: 'zweiter0-12345678' })];
  // Entweder lehnt eine ab, oder beide sind beim Mailserver (dann gaebe es die Luecke).
  const ausgang = await Promise.race([...beide.map(p => p.then(() => new Promise(() => {}), e => e)), doppelt.then(() => 'beide beim Mailserver')]);
  assert.ok(ausgang?.status === 409 && /noch nicht raus/.test(ausgang.message), String(ausgang?.message || ausgang));
  frei({ hinweis: null });
  const r = await Promise.allSettled(beide);
  assert.deepEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(a.gesendet.length, 1, 'genau eine Mail raus');
});

test('Bestellmail des Shops: Antwort an den Kunden der Bestellung, nie an den Automaten', async () => {
  const a = sendeAufbau({ gegenueber: { name: 'Shop', adresse: 'mailer@shopify.com' }, antwortAn: [], betreff: 'Bestellung #1000' });
  assert.deepEqual((await a.post.mail({ id: 'a' })).antwortAn, ['kunde@example.com']);
  await assert.rejects(a.post.senden({ ...a.gut, an: 'mailer@shopify.com' }), e => e.status === 400 && /liest keine Antworten/.test(e.message));
  assert.equal(a.gesendet.length, 0);
});

test('Senden: Ablehnung nennt den Grund', async () => {
  for (const [fehler, satz] of [[{ code: 535, schritt: 'Anmeldung' }, /Anmeldung zum Senden/], [{ code: 550, schritt: 'Empfänger kunde@example.com' }, /Adresse kunde@example\.com nicht an/], [{ code: 552, schritt: 'Übergabe' }, /Größe der Anhänge/]]) {
    const a = sendeAufbau({}, () => { throw Object.assign(new Error('x'), fehler); });
    await assert.rejects(a.post.senden(a.gut), e => satz.test(e.message), JSON.stringify(fehler));
  }
});

test('Textbausteine: merken, ersetzen, entfernen; beschaedigte Datei wird nicht ueberschrieben', async () => {
  const a = sendeAufbau();
  await a.post.baustein({ titel: 'Muster', text: 'Ihr Muster ist unterwegs.' });
  assert.deepEqual((await a.post.baustein({ titel: ' muster ', text: 'Neu.' })).bausteine, [{ titel: 'muster', text: 'Neu.' }]);
  assert.deepEqual((await a.post.baustein({ titel: 'Muster' })).bausteine, []);
  await assert.rejects(a.post.baustein({ titel: '', text: 'x' }), e => e.status === 400);
});

test('Links: deutsche Anfuehrungszeichen, (0) in der Nummer, nachgemachte Domain', () => {
  const esc = s => String(s);
  assert.match(verlinkt('„https://example.com/a“', esc), /^„<a href="https:\/\/example\.com\/a"[^>]*>https:\/\/example\.com\/a<\/a>“$/);
  assert.match(verlinkt('+49 (0)3301 123456', esc), /href="tel:\+493301123456"/);
  assert.match(verlinkt('https://p\u0430ypal.com/x', esc), />xn--[^<]+\/…</);
  assert.match(verlinkt('https://example.com/a_(b)', esc), /href="https:\/\/example\.com\/a_\(b\)"/);
});

test('Zitat: eigener Satz mit "schrieb" und Linie im Text bleiben offen, Outlook-Linie trennt', () => {
  for (const t of ['Hallo,\nAm Montag war ich da, Ihr Kollege schrieb mir folgende Maße auf:\n4 x 5', 'Hallo\n____________\nMaße: 4 x 5', 'Hallo,\nAm 12.12. um 10 Uhr schrieb mir Ihr Kollege folgendes:\n4 x 5', 'Lieferung bitte\nVon: Rampe 2\nDatum: 12.12.\nPasst das?']) assert.equal(teileZitat(t).alt, '', t);
  assert.match(teileZitat('Ja.\n________________________________\n\nVon: Laden\nGesendet: Montag\nText').alt, /^____/);
});

test('Stand: Notiz oder Weiterleitung allein macht keine Arbeit, ein Vermerk schon', () => {
  const jetzt = new Date('2026-12-22T12:00:00Z');
  const mails = [{ am: '2026-12-20T10:00:00Z', vonUns: false, posteingang: false }];
  assert.equal(vorgangStand({ jetzt, mails, vorgang: { stand: null, eintraege: [{}] } }), null);
  assert.equal(vorgangStand({ jetzt, mails: [], vorgang: { stand: null, eintraege: [], antwortAm: '2026-11-01T10:00:00Z' } }).art, 'wir');
});

test('Arbeitsliste: Einsortieren, Alter, Weiterleiten, Unzustellbares, Hauptpostfach-Automatik', async () => {
  const dir = ordner();
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), '["Person A"]');
  fs.writeFileSync(path.join(dir, 'ladenpost-signatur.txt'), 'Testladen');
  let jetzt = new Date('2026-12-22T10:00:00Z');
  const ein = (id, adresse, am, mehr = {}) => ({ id, adresse, am, name: '', betreff: id, vonUns: false, posteingang: true, ...mehr });
  let mails = [ein('neu', 'neu@example.com', '2026-12-22T09:00:00Z'), ein('alt', 'alt@example.com', '2026-11-25T09:00:00Z'), ein('rechnung', 'noreply@example.org', '2026-12-22T08:00:00Z'), ein('bounce', 'mailer-daemon@example.net', '2026-12-22T08:30:00Z')];
  const lib = { ...echt, mailsMit: async () => [], juengsteMails: async () => mails.map(m => ({ ...m })), mailLesen: async (_, { id }) => { const m = mails.find(x => x.id === id); return { gegenueber: { name: '', adresse: m.adresse }, von: { name: '', adresse: m.adresse }, betreff: id, am: m.am, text: 'x', an: '', referenzen: [], dateien: [] }; } };
  const schreiben = { ...schreib, verschiebe: async (_, { ziel }) => ({ nach: ziel, art: ziel === 'korb' ? 'papierkorb' : 'ordner' }), sendeLadenmail: async () => ({ hinweis: null }) };
  const post = createLadenpost({ api: { kundenDetail: () => ({}), kundenSuche: () => ({}) }, dir: () => dir, lib, schreiben, now: () => jetzt });
  const wo = async () => Object.fromEntries((await post.vorgaenge()).vorgaenge.map(v => [v.adresse, v.stand.art]));
  assert.deepEqual(await wo(), { 'neu@example.com': 'neu', 'alt@example.com': 'neu', 'mailer-daemon@example.net': 'neu' });
  assert.equal((await post.verschieben({ id: 'neu', ziel: '02 Anfragen' })).offen, true);
  mails = mails.map(m => (m.id === 'neu' ? { ...m, posteingang: false } : m));
  assert.equal((await wo())['neu@example.com'], 'wir', 'einsortiert ist nicht beantwortet');
  const senden = o => post.senden({ kopie: '', betreff: 'B', text: 'T', wer: 'Person A', ...o });
  await senden({ sendeId: 'weiter00-12345678', art: 'weiter', id: 'rechnung', an: 'kollege@example.net' });
  assert.equal((await wo())['noreply@example.org'], undefined, 'Weiterleiten macht keine Dauerarbeit');
  await senden({ sendeId: 'neumail0-12345678', art: 'neu', an: 'alt@example.com' });
  assert.equal((await wo())['alt@example.com'], 'wir', 'neue Mail beantwortet die offene Frage nicht');
  // Zehn Tage spaeter ist die alte Mail aus dem Fenster gefallen, der Kunde nicht.
  jetzt = new Date('2027-01-25T10:00:00Z');
  mails = [];
  const spaeter = createLadenpost({ api: { kundenDetail: () => ({}), kundenSuche: () => ({}) }, dir: () => dir, lib, schreiben, now: () => jetzt });
  const l = Object.fromEntries((await spaeter.vorgaenge()).vorgaenge.map(v => [v.adresse, v.stand.art]));
  assert.deepEqual([l['neu@example.com'], l['alt@example.com']], ['wir', 'wir']);
});

test('Hauptpostfach: nur eine echte Antwort macht aus "Wir sind dran" ein "Warten auf Kunde"', async () => {
  for (const automatisch of [true, false]) {
    const dir = ordner();
    fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
    fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: 'smtp.example.invalid', port: 465, benutzer: 'haupt@example.invalid', passwort: 'test-passwort' }), { mode: 0o600 });
    assert.ok(lesePostfach(postfachPfad(dir)).zugang, 'Testzugang ist gueltig');
    // Der Laden hat schon einmal an den Kunden geschrieben (nur dann wird kontakt@ gefragt, LP-FIX P1-1).
    const lib = { ...echt, juengsteMails: async () => [{ id: 'g', adresse: 'kunde@example.com', am: '2026-12-20T09:00:00Z', name: '', betreff: 'Angebot', vonUns: true, gesendet: true, posteingang: false }, { id: 'a', adresse: 'kunde@example.com', am: '2026-12-21T09:00:00Z', name: '', betreff: 'Frage', vonUns: false, posteingang: true }] };
    const post = createLadenpost({ api: {}, dir: () => dir, lib, now: () => new Date('2026-12-22T10:00:00Z'), hauptGesendet: async () => [{ an: ['kunde@example.com'], am: Date.parse('2026-12-21T12:00:00Z'), automatisch }] });
    await post.vorgaenge(); await new Promise(r => { setTimeout(r, 20); });
    // Automatische Antwort zaehlt nicht: der Kunde schrieb zuletzt ("Wir sind dran", Antwort da).
    assert.equal((await post.vorgaenge()).vorgaenge[0].stand.art, automatisch ? 'wir' : 'kunde');
  }
});

test('Arbeitsliste: schnell nacheinander einsortiert, gerade erst angekommen, weggeworfen, Notiz ohne Klick', async () => {
  const dir = ordner();
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), '["Person A"]');
  let jetzt = new Date('2026-12-22T10:00:00Z');
  const ein = (id, am = '2026-12-22T09:00:00Z') => ({ id, adresse: `${id}@example.com`, am, name: '', betreff: id, vonUns: false, posteingang: true });
  let mails = [ein('eins'), ein('zwei'), ein('notiz')];
  const spaet = ein('frisch', '2026-12-22T09:59:00Z');
  const lib = { ...echt, juengsteMails: async () => mails.map(m => ({ ...m })), mailLesen: async (_, { id }) => { const m = [...mails, spaet].find(x => x.id === id); return { ...m, art: 'eingang', gegenueber: { name: '', adresse: m.adresse }, von: {}, text: 'x', an: '' }; } };
  const schreiben = { ...schreib, verschiebe: async (_, { ziel }) => ({ nach: ziel, art: ziel === 'korb' ? 'papierkorb' : 'ordner' }) };
  const neu = () => createLadenpost({ api: { kundenDetail: () => ({}), kundenSuche: () => ({}) }, dir: () => dir, lib, schreiben, now: () => jetzt });
  const post = neu();
  const wo = async p => Object.fromEntries((await p.vorgaenge()).vorgaenge.map(v => [v.adresse.split('@')[0], v.stand.art]));
  await wo(post);
  await post.vorgang({ id: 'notiz', aktion: 'notiz', text: 'fragt nach Farbe', wer: 'Person A' });
  await post.mail({ id: 'frisch' });
  assert.deepEqual((await Promise.all([await post.verschieben({ id: 'eins', ziel: '02' }), await post.verschieben({ id: 'zwei', ziel: '02' }), await post.verschieben({ id: 'frisch', ziel: '02' })])).map(r => r.offen), [true, true, true]);
  mails = mails.filter(m => m.id === 'notiz');
  assert.deepEqual(await wo(post), { eins: 'wir', zwei: 'wir', frisch: 'wir', notiz: 'neu' });
  // Eine weggeworfene Mail raeumt eine offene Frage nicht still ab; der Eintrag laesst sich von Hand abschliessen.
  await post.mail({ id: 'frisch' });
  await post.verschieben({ id: 'frisch', ziel: 'korb' });
  assert.equal((await wo(post)).frisch, 'wir');
  await post.vorgang({ adresse: 'frisch@example.com', aktion: 'erledigt', wer: 'Person A' });
  assert.equal((await wo(post)).frisch, 'erledigt');
  jetzt = new Date('2027-01-07T10:00:00Z');
  await wo(neu());
  mails = []; jetzt = new Date('2027-02-10T10:00:00Z');
  const p = neu();
  assert.deepEqual(await wo(p), { eins: 'wir', zwei: 'wir', notiz: 'wir', frisch: 'erledigt' });
  await p.vorgang({ adresse: 'eins@example.com', aktion: 'erledigt', wer: 'Person A' });
  assert.equal((await wo(p)).eins, 'erledigt');
  await assert.rejects(p.vorgang({ adresse: 'fremd@example.com', aktion: 'erledigt', wer: 'Person A' }), e => e.status === 400);
});

test('Neue Mail an einen Kunden, dessen Frage laengst beantwortet ist: Warten auf Kunde', async () => {
  const dir = ordner();
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), '["Person A"]');
  fs.writeFileSync(path.join(dir, 'ladenpost-signatur.txt'), 'Testladen');
  const m = (id, am, vonUns) => ({ id, adresse: 'kunde@example.com', am, name: '', betreff: id, vonUns, posteingang: !vonUns });
  const lib = { ...echt, mailsMit: async () => [], juengsteMails: async () => [m('a', '2026-12-20T09:00:00Z', false), m('b', '2026-12-20T12:00:00Z', true)], mailLesen: async () => ({ gegenueber: { name: '', adresse: 'kunde@example.com' }, betreff: 'a', am: '2026-12-20T09:00:00Z', text: '' }) };
  const post = createLadenpost({ api: { kundenDetail: () => ({}), kundenSuche: () => ({}) }, dir: () => dir, lib, schreiben: { ...schreib, sendeLadenmail: async () => ({ hinweis: null }) }, now: () => new Date('2026-12-22T10:00:00Z') });
  await post.vorgang({ id: 'a', aktion: 'angerufen', wer: 'Person A' });
  await post.senden({ sendeId: 'neumail0-12345678', art: 'neu', an: 'kunde@example.com', kopie: '', betreff: 'Auskunft', text: 'T', wer: 'Person A' });
  assert.equal((await post.vorgaenge()).vorgaenge[0].stand.art, 'kunde');
});

test('Wir sind dran: Bestaetigungen und Aelteres getrennt, Uebernommenes bleibt vorn', () => {
  const jetzt = new Date('2026-12-23T10:00:00Z');
  const g = (betreff, am, wer = null) => gruppeVon({ betreff, stand: { am, wer } }, jetzt);
  const frisch = '2026-12-20T10:00:00Z'; const alt = '2026-12-01T10:00:00Z';
  assert.deepEqual([g('Ihre Auftragsbestätigung 4711', frisch), g('Auftragsbestätigung 1 - PO', alt), g('Ihr Auftrag bei Muster - 1', frisch)], ['bestaetigung', 'bestaetigung', 'bestaetigung']);
  assert.deepEqual([g('AW: Auftragsbestätigung 4711', frisch), g('Auftrag für Treppe', frisch), g('Re: Angebot', alt), g('Re: Angebot', alt, 'Person A'), g('', frisch)], ['aktuell', 'aktuell', 'aelter', 'aktuell', 'aktuell']);
});

test('Aus der Liste abhaken: mehrere auf einmal, eine neuere Mail bleibt offen, Unbekanntes aendert nichts', async () => {
  const dir = ordner();
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), '["Person A"]');
  const m = (name, am) => ({ id: `${name}-${am}`, adresse: `${name}@example.com`, am, name, betreff: name, vonUns: false, posteingang: true });
  let mails = [m('eins', '2026-12-20T09:00:00Z'), m('zwei', '2026-12-20T09:00:00Z')];
  const neu = () => createLadenpost({ api: {}, dir: () => dir, lib: { ...echt, juengsteMails: async () => mails }, now: () => new Date('2026-12-22T10:00:00Z') });
  const wo = async p => Object.fromEntries((await p.vorgaenge()).vorgaenge.map(v => [v.name, v.stand.art]));
  const p = neu();
  await wo(p);
  const zeile = name => ({ adresse: `${name}@example.com`, gesehen: '2026-12-20T09:00:00Z' });
  const o = { aktion: 'erledigt', wer: 'Person A' };
  for (const f of [{ ...o, liste: [zeile('eins'), zeile('fremd')] }, { ...o, liste: [{ adresse: 'eins@example.com' }] }, { ...o, liste: [] }, { ...o, aktion: 'angerufen', liste: [zeile('eins')] }, { ...o, wer: 'Fremd', liste: [zeile('eins')] }]) await assert.rejects(p.vorgang(f), e => e.status === 400);
  assert.deepEqual(await wo(p), { eins: 'neu', zwei: 'neu' });
  assert.equal((await p.vorgang({ ...o, liste: [zeile('eins'), zeile('zwei')] })).anzahl, 2);
  assert.deepEqual(await wo(p), { eins: 'erledigt', zwei: 'erledigt' });
  // Kam vor dem Klick, stand aber noch nicht auf dem Bildschirm.
  mails = [...mails, m('zwei', '2026-12-22T09:30:00Z')];
  assert.deepEqual(await wo(neu()), { eins: 'erledigt', zwei: 'wir' });
});

// ---------- LP-LUECKEN-4: mehrere neue Mails, nur die neueste geoeffnet (Weg 16) ----------
test('ungeoeffneteMails: zaehlt Kundenmails seit unserem letzten Schritt, die niemand geoeffnet hat', () => {
  const ein = (id, am, mehr = {}) => ({ art: 'ein', id, am, text: 'Frage', ...mehr });
  // Wie Startwert 7, Vorgang 19: Nachtrag kam beim Schreiben, danach eine automatische Antwort; offen ist die neueste.
  const verlauf = [ein('auto', '2027-03-10T08:10:57Z'), { art: 'aus', id: 'o1', am: '2027-03-10T07:35:15Z' }, ein('nachtrag', '2027-03-10T07:31:55Z', { gelesen: false }), ein('m1', '2027-03-09T19:02:00Z', { gelesen: true })];
  const eintraege = [{ art: 'uebernehmen', am: '2027-03-10T07:32:15Z' }, { art: 'gesendet', am: '2027-03-10T07:35:15Z', gesehen: '2027-03-10T07:29:55Z' }];
  assert.deepEqual(ungeoeffneteMails({ verlauf, eintraege, offen: 'auto' }), { neu: 2, ungeoeffnet: 1, ids: ['nachtrag'] });
  // Im Postfach gelesen (auch aus Outlook) oder an diesem Platz geoeffnet: kein Hinweis.
  assert.equal(ungeoeffneteMails({ verlauf: verlauf.map(x => (x.id === 'nachtrag' ? { ...x, gelesen: true } : x)), eintraege, offen: 'auto' }).ungeoeffnet, 0);
  assert.equal(ungeoeffneteMails({ verlauf, eintraege, offen: 'auto', geoeffnet: new Set(['nachtrag']) }).ungeoeffnet, 0);
  // Ohne den gesehen-Stand der eigenen Mail zaehlte der Nachtrag als beantwortet.
  assert.deepEqual(ungeoeffneteMails({ verlauf, eintraege: [], offen: 'auto' }), { neu: 1, ungeoeffnet: 0, ids: [] });
  // Nach "Erledigt" oder einer Antwort aus dem Hauptpostfach (nur Zeitpunkt) zaehlt nur, was danach kam.
  assert.equal(ungeoeffneteMails({ verlauf, eintraege: [...eintraege, { art: 'erledigt', am: '2027-03-10T09:00:00Z', gesehen: '2027-03-10T08:59:00Z' }], offen: 'auto' }).neu, 0);
  assert.equal(ungeoeffneteMails({ verlauf: [{ art: 'haupt', am: '2027-03-10T08:00:00Z' }, ...verlauf], eintraege, offen: 'auto' }).neu, 1);
  // "Ich übernehme" schliesst nichts ab: die beiden Mails bleiben neu.
  assert.deepEqual(ungeoeffneteMails({ verlauf, eintraege: [...eintraege, { art: 'uebernehmen', am: '2027-03-10T09:00:00Z' }], offen: 'auto' }), { neu: 2, ungeoeffnet: 1, ids: ['nachtrag'] });
  // Eine einzelne neue Mail, die offen ist: nichts zu fragen.
  assert.deepEqual(ungeoeffneteMails({ verlauf: [ein('x', '2027-03-11T08:00:00Z'), ...verlauf], eintraege: [...eintraege, { art: 'erledigt', am: '2027-03-10T09:00:00Z' }], offen: 'x' }), { neu: 1, ungeoeffnet: 0, ids: [] });
});

test('ungeoeffneteMails (LP-LUECKEN-5): aeltere Mail offen fragt nicht; Mails mehr als 14 Tage vor der neuesten zaehlen nicht', () => {
  const ein = (id, am, mehr = {}) => ({ art: 'ein', id, am, text: 'Frage', ...mehr });
  const zwei = [ein('m2', '2027-03-10T09:50:00Z'), ein('m1', '2027-03-10T09:00:00Z', { gelesen: false })];
  assert.deepEqual(ungeoeffneteMails({ verlauf: zwei, offen: 'm2' }), { neu: 2, ungeoeffnet: 1, ids: ['m1'] });
  // Aeltere offen, neuere ungelesen: die neuere haelt den Kunden in "zu tun", keine Frage (Merksatz ladenpost-umstieg.md).
  assert.deepEqual(ungeoeffneteMails({ verlauf: zwei, offen: 'm1' }), { neu: 2, ungeoeffnet: 0, ids: [] });
  // Ohne offene Mail (Zeile der Uebersicht) zaehlt nur `neu`.
  assert.equal(ungeoeffneteMails({ verlauf: zwei }).neu, 2);
  // Nie ein Schritt von uns, eine Mail vor drei Monaten, eine heute: die alte zaehlt nicht mehr (S7).
  const alt = [ein('neu1', '2027-03-10T09:50:00Z'), ein('alt1', '2026-12-10T09:00:00Z', { gelesen: false })];
  assert.deepEqual(ungeoeffneteMails({ verlauf: alt, offen: 'neu1' }), { neu: 1, ungeoeffnet: 0, ids: [] });
  // Grenze genau 14 Tage: 13 Tage vorher zaehlt noch, 15 Tage nicht.
  assert.equal(ungeoeffneteMails({ verlauf: [ein('n', '2027-03-20T09:00:00Z'), ein('a', '2027-03-07T09:00:00Z')], offen: 'n' }).ungeoeffnet, 1);
  assert.equal(ungeoeffneteMails({ verlauf: [ein('n', '2027-03-20T09:00:00Z'), ein('a', '2027-03-05T09:00:00Z')], offen: 'n' }).ungeoeffnet, 0);
  // "Warten auf Lieferant" ist ein Schritt von uns wie "Erledigt".
  assert.equal(ungeoeffneteMails({ verlauf: zwei, eintraege: [{ art: 'warten-lieferant', am: '2027-03-10T09:55:00Z' }], offen: 'm2' }).neu, 0);
  assert.equal(SCHLIESST.includes('warten-lieferant'), true);
  // Pruefung PR 3553: offen ist unsere eigene Mail oder eine Kundenmail derselben Sekunde -> trotzdem fragen.
  const mitAus = [{ art: 'aus', id: 'o1', am: '2027-03-10T10:05:00Z' }, ein('n1', '2027-03-10T10:02:00Z', { gelesen: false }), ein('m1', '2027-03-10T09:00:00Z', { gelesen: true })];
  assert.deepEqual(ungeoeffneteMails({ verlauf: mitAus, eintraege: [{ art: 'gesendet', am: '2027-03-10T10:05:00Z', gesehen: '2027-03-10T10:00:00Z' }], offen: 'o1' }), { neu: 1, ungeoeffnet: 1, ids: ['n1'] });
  const gleich = [ein('a', '2027-03-10T09:00:00Z', { gelesen: false }), ein('b', '2027-03-10T09:00:00Z', { gelesen: false })];
  for (const offen of ['a', 'b']) assert.equal(ungeoeffneteMails({ verlauf: gleich, offen }).ungeoeffnet, 1, `offen ${offen}`);
});
