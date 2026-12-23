import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR und kein echter Shopify-Zugang
// Laden-PC am Notzugang (Paket CC-ROLLEN-BAU, 23.12.2026): Der Notzugang meldet sich als Rolle "inhaber" ohne Kuerzel.
// 1. "Vorbereitet - nur noch pruefen" fuer den Laden (fuer=laden): nur die Arten der Mitarbeiter, auch am Notzugang.
// 2. GitHub-Schreibaktionen (Technik-Freigaben) nur mit eigenem Inhaber-Zugang, nicht am Notzugang - im Server, nicht
//    nur in der Oberflaeche. Nur erfundene Daten, Platzhalter-Passwoerter.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freigabeNummer, quellenFuerAnsicht, QUELLEN_MITARBEITER } from '../../../operations/lib/freigabe-liste.mjs';
import { messungPfad } from '../../../operations/lib/postfach-entwuerfe.mjs';

void PRIVAT_DIR;

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('quellenFuerAnsicht: "laden" engt den Notzugang auf die Mitarbeiter-Arten ein, erweitert nie', () => {
  const notzugang = { name: 'Inhaber', kuerzel: null, rolle: 'inhaber' };
  assert.equal(quellenFuerAnsicht(notzugang), null, 'ohne Ansicht: alles wie bisher');
  assert.deepEqual(quellenFuerAnsicht(notzugang, 'laden'), QUELLEN_MITARBEITER);
  assert.deepEqual(quellenFuerAnsicht(null, 'laden'), QUELLEN_MITARBEITER);
  assert.deepEqual(quellenFuerAnsicht({ rolle: 'mitarbeiter', kuerzel: 'max' }, 'laden'), QUELLEN_MITARBEITER);
  assert.deepEqual(quellenFuerAnsicht({ rolle: 'lesen', kuerzel: 'lena' }, 'laden'), [], '"lesen" bleibt leer');
  assert.ok(!QUELLEN_MITARBEITER.includes('zahlung') && !QUELLEN_MITARBEITER.includes('ausschreibung'));
});

test('Server: Notzugang bekommt fuer den Laden nur Laden-Arten und darf keine GitHub-Aufgabe aendern; der Inhaber mit Konto schon', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-laden-pc-'));
  let liste = benutzerAnlegen([], { name: 'Max Mitarbeiter', kuerzel: 'max', passwort: 'platzhalter-mitarbeit-1', rolle: 'mitarbeiter' });
  liste = benutzerAnlegen(liste, { name: 'Ina Inhaber', kuerzel: 'ina', passwort: 'platzhalter-inhaber-1', rolle: 'inhaber' });
  schreibeBenutzer(liste, path.join(privat, 'benutzer.json'));
  const jetzt = new Date().toISOString();
  fs.mkdirSync(path.dirname(messungPfad(privat)), { recursive: true });
  fs.writeFileSync(messungPfad(privat), `${JSON.stringify({ datum: jetzt.slice(0, 10), erfasst: jetzt, mailId: 'cd34ef', threadId: 'cd34ef56', klasse: 'K1', stufe: 'KLAR', vertrauen: 0.9, grund: null, entwurf: true })}\n`);
  fs.mkdirSync(path.join(privat, 'ausschreibungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), JSON.stringify({ geprueftAm: jetzt, neu: [{ id: 'test-ausschreibung-2', titel: 'Testausschreibung', frist: '2099-01-01' }] }));
  const entwurf = freigabeNummer('entwurf', 'cd34ef');
  const ausschreibung = freigabeNummer('ausschreibung', 'test-ausschreibung-2');
  process.env.TP_PRIVAT_DIR = privat;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=laden-pc');
  delete process.env.TP_DASHBOARD_PASSWORT;
  try {
    await mitServer(mod.requestHandler, async base => {
      const anmelden = async body => {
        const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        assert.equal(r.status, 200);
        return r.headers.get('set-cookie').split(';')[0];
      };
      const laden = await anmelden({ name: 'laden', passwort: 'notzugang-testpasswort' });
      const ina = await anmelden({ name: 'ina', passwort: 'platzhalter-inhaber-1' });
      const max = await anmelden({ name: 'max', passwort: 'platzhalter-mitarbeit-1' });
      const lies = async (keks, zusatz = '') => (await fetch(`${base}/api/freigaben/liste${zusatz}`, { headers: { cookie: keks } })).json();

      // Notzugang: unter "Entscheidungen" weiter alles, fuer den Laden nur die Laden-Arten (ohne Ausschreibung, auch nicht im Quellenstand).
      assert.deepEqual((await lies(laden)).offen.map(v => v.nummer).sort(), [entwurf, ausschreibung].sort());
      const furLaden = await lies(laden, '?fuer=laden');
      assert.deepEqual(furLaden.offen.map(v => v.nummer), [entwurf]);
      assert.ok(!furLaden.quellen.some(q => q.name === 'Ausschreibungen'), 'kein Ausschreibungs-Stand am Laden');
      // Unbekannter Wert: keine Ausweitung, keine Einengung.
      assert.equal((await lies(laden, '?fuer=alles')).offen.length, 2);
      // Mitarbeiter: mit oder ohne fuer=laden dieselben Arten.
      assert.deepEqual((await lies(max, '?fuer=laden')).offen.map(v => v.nummer), [entwurf]);

      // GitHub-Schreibaktion: leerer Kommentar - der Inhaber kommt bis zur Pruefung des Inhalts (kein Rollenfehler),
      // Notzugang und Mitarbeiter scheitern schon an der Rolle (403, nichts geht an GitHub).
      const kommentieren = keks => fetch(`${base}/api/tasks/1/comment`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: keks }, body: JSON.stringify({ body: '' }) });
      const ROLLENFEHLER = 'Dafür fehlt dir die Berechtigung – das macht der Inhaber.';
      for (const [wer, keks] of [['Notzugang', laden], ['Mitarbeiter', max]]) {
        const r = await kommentieren(keks);
        assert.equal(r.status, 403, wer);
        assert.equal((await r.json()).error, ROLLENFEHLER, wer);
      }
      for (const op of ['transition', 'assign']) {
        const r = await fetch(`${base}/api/tasks/1/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: laden }, body: '{}' });
        assert.equal(r.status, 403, `Notzugang ${op}`);
      }
      const inhaber = await kommentieren(ina);
      assert.notEqual((await inhaber.json()).error, ROLLENFEHLER, 'Inhaber mit eigenem Zugang besteht die Rollenpruefung');
    });
  } finally {
    fs.rmSync(privat, { recursive: true, force: true });
  }
});
