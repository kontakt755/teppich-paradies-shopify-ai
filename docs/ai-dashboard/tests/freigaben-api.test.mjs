import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR und kein echter Shopify-Zugang
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freigabeNummer, freigabenPfad } from '../../../operations/lib/freigabe-liste.mjs';
import { messungPfad } from '../../../operations/lib/postfach-entwuerfe.mjs';

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

// Freigabe-Liste: Inhabersache wie die Ansicht "Entscheidungen". Nur erfundene Daten.
test('Server: Freigabe-Liste lesen und abhaken - nur Inhaber, Name aus der Sitzung, Fehler als 400', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-freigaben-api-'));
  let liste = benutzerAnlegen([], { name: 'Lena Lesend', kuerzel: 'lena', passwort: 'platzhalter-lesen-1', rolle: 'lesen' });
  liste = benutzerAnlegen(liste, { name: 'Max Mitarbeiter', kuerzel: 'max', passwort: 'platzhalter-mitarbeit-1', rolle: 'mitarbeiter' });
  liste = benutzerAnlegen(liste, { name: 'Ina Inhaber', kuerzel: 'ina', passwort: 'platzhalter-inhaber-1', rolle: 'inhaber' });
  schreibeBenutzer(liste, path.join(privat, 'benutzer.json'));
  const jetzt = new Date().toISOString();
  fs.mkdirSync(path.dirname(messungPfad(privat)), { recursive: true });
  fs.writeFileSync(messungPfad(privat), `${JSON.stringify({ datum: jetzt.slice(0, 10), erfasst: jetzt, mailId: 'ab12cd', threadId: 'ab12cd34', klasse: 'K1', stufe: 'KLAR', vertrauen: 0.9, grund: null, entwurf: true })}\n`);
  const nummer = freigabeNummer('entwurf', 'ab12cd');
  process.env.TP_PRIVAT_DIR = privat;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=freigaben');
  delete process.env.TP_DASHBOARD_PASSWORT;

  try {
    await mitServer(mod.requestHandler, async base => {
      const anmelden = async (name, passwort) => {
        const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort }) });
        assert.equal(r.status, 200);
        return r.headers.get('set-cookie').split(';')[0];
      };
      const abhaken = (keks, rumpf) => fetch(`${base}/api/freigaben/abhaken`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: keks }, body: JSON.stringify(rumpf),
      });
      const lesen = keks => fetch(`${base}/api/freigaben/liste`, { headers: { cookie: keks } });
      const lena = await anmelden('lena', 'platzhalter-lesen-1');
      const max = await anmelden('max', 'platzhalter-mitarbeit-1');
      const ina = await anmelden('ina', 'platzhalter-inhaber-1');

      // Rolle "lesen" und "mitarbeiter": weder Liste noch Haken.
      for (const keks of [lena, max]) {
        assert.equal((await lesen(keks)).status, 403);
        assert.equal((await abhaken(keks, { nummer, status: 'erledigt' })).status, 403);
      }
      assert.equal(fs.existsSync(freigabenPfad(privat)), false, 'gesperrte Aufrufe schreiben nichts');

      const vorher = await (await lesen(ina)).json();
      assert.deepEqual(vorher.offen.map(v => v.nummer), [nummer]);
      assert.equal(vorher.erledigtHeute, 0);
      assert.equal(vorher.offen[0].link, 'https://mail.google.com/mail/u/0/#all/ab12cd34');
      assert.deepEqual(vorher.quellen.map(q => q.name), ['Antwort-Entwürfe', 'Ausschreibungen', 'Einkauf'], 'Quellenstand je Quelle');
      assert.ok(vorher.quellen.every(q => typeof q.ok === 'boolean' && 'zuletzt' in q && 'hinweis' in q));

      assert.equal((await fetch(`${base}/api/freigaben/abhaken`, { headers: { cookie: ina } })).status, 405, 'abhaken nur per POST');
      assert.equal((await abhaken(ina, { nummer, status: 'vielleicht' })).status, 400);
      assert.equal((await abhaken(ina, { nummer: 'F-000000', status: 'erledigt' })).status, 400);
      assert.equal((await abhaken(ina, {})).status, 400);
      assert.equal(fs.existsSync(freigabenPfad(privat)), false, 'abgelehnte Aufrufe schreiben nichts');

      // Gründe: nur die festen vier, bei "erledigt" keiner.
      assert.equal((await abhaken(ina, { nummer, status: 'nicht-noetig', grund: 'weil ich es sage' })).status, 400);
      assert.equal((await abhaken(ina, { nummer, status: 'nicht-noetig', grund: 42 })).status, 400);
      assert.equal((await abhaken(ina, { nummer, status: 'erledigt', grund: 'doppelt' })).status, 400);
      assert.equal(fs.existsSync(freigabenPfad(privat)), false, 'ungültige Gründe schreiben nichts');
      assert.equal((await abhaken(max, { nummer, status: 'nicht-noetig', grund: 'doppelt' })).status, 403);

      const r = await abhaken(ina, { nummer, status: 'nicht-noetig', grund: 'doppelt', von: 'Faelschung' });
      assert.equal(r.status, 200);
      const nachher = await (await lesen(ina)).json();
      assert.deepEqual(nachher.offen, []);
      assert.equal(nachher.erledigtHeute, 1);
      const stand = JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'));
      assert.equal(stand[nummer].von, 'Ina Inhaber', 'Name kommt aus der Sitzung');
      assert.equal(stand[nummer].status, 'nicht-noetig');
      assert.equal(stand[nummer].grund, 'doppelt');
      assert.equal(stand[nummer].quelle, 'entwurf');

      // Beschädigter Abhak-Stand: 500 mit Hinweis, Datei bleibt stehen.
      fs.writeFileSync(freigabenPfad(privat), '{"F-');
      const kaputt = await lesen(ina);
      assert.equal(kaputt.status, 500);
      assert.match((await kaputt.json()).error, /beschädigt/);
      assert.equal(fs.readFileSync(freigabenPfad(privat), 'utf8'), '{"F-');
    });
  } finally {
    process.env.TP_PRIVAT_DIR = PRIVAT_DIR;
  }
});
