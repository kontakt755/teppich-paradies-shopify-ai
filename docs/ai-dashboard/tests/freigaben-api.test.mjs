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

// Freigabe-Liste: Inhaber sehen alle Arten, Mitarbeiter nur ihre (seit 2026-12-03), "lesen" nichts. Nur erfundene Daten.
test('Server: Freigabe-Liste lesen und abhaken - Rollen, Name aus der Sitzung, Fehler als 400', async () => {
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
  // Eine Ausschreibung: nur der Inhaber darf sie sehen, abhaken oder uebernehmen.
  fs.mkdirSync(path.join(privat, 'ausschreibungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'ausschreibungen', 'status.json'), JSON.stringify({ geprueftAm: jetzt, neu: [{ id: 'test-ausschreibung-1', titel: 'Testausschreibung', frist: '2099-01-01' }] }));
  const nummerAusschreibung = freigabeNummer('ausschreibung', 'test-ausschreibung-1');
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

      const uebernehmen = (keks, rumpf) => fetch(`${base}/api/freigaben/uebernehmen`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: keks }, body: JSON.stringify(rumpf),
      });
      // Rolle "lesen": weder Liste noch Haken noch Uebernehmen (403), nichts geschrieben.
      assert.equal((await lesen(lena)).status, 403);
      assert.equal((await abhaken(lena, { nummer, status: 'erledigt' })).status, 403);
      assert.equal((await uebernehmen(lena, { nummer, aktion: 'nehmen' })).status, 403);
      assert.equal(fs.existsSync(freigabenPfad(privat)), false, 'gesperrte Aufrufe schreiben nichts');

      // Mitarbeiter: sieht nur Entwurf (und Einkauf), keine Ausschreibung - auch nicht in `quellen`.
      const maxListe = await (await lesen(max)).json();
      assert.deepEqual(maxListe.offen.map(v => v.nummer), [nummer], 'keine Ausschreibung in der Liste');
      assert.deepEqual(maxListe.quellen.map(q => q.name), ['Antwort-Entwürfe', 'Einkauf', 'Bestell-Nachlauf'], 'Quellenstand nur zu den sichtbaren Arten');
      assert.ok(!JSON.stringify(maxListe).includes('Testausschreibung'), 'kein Titel der Ausschreibung bei Mitarbeitern');
      // ... und kann die Ausschreibung weder abhaken noch uebernehmen: 400 wie bei einer unbekannten Nummer.
      const unbekannt = await (await abhaken(max, { nummer: 'F-000000', status: 'erledigt' })).json();
      const gesperrt = await abhaken(max, { nummer: nummerAusschreibung, status: 'erledigt' });
      assert.equal(gesperrt.status, 400);
      assert.deepEqual(await gesperrt.json(), unbekannt, 'gleiche Antwort wie bei einer Nummer, die es nicht gibt');
      const gesperrt2 = await uebernehmen(max, { nummer: nummerAusschreibung, aktion: 'nehmen' });
      assert.equal(gesperrt2.status, 400);
      assert.equal((await uebernehmen(max, { nummer: 'F-000000', aktion: 'nehmen' })).status, 400);
      assert.equal(fs.existsSync(freigabenPfad(privat)), false, 'gesperrte Aufrufe schreiben nichts');

      // Inhaber sieht die Ausschreibung.
      const vorher = await (await lesen(ina)).json();
      assert.deepEqual(vorher.offen.map(v => v.nummer).sort(), [nummer, nummerAusschreibung].sort());
      assert.equal(vorher.erledigtHeute, 0);
      assert.equal(vorher.offen.find(v => v.nummer === nummer).link, 'https://mail.google.com/mail/u/0/#all/ab12cd34');
      assert.deepEqual(vorher.quellen.map(q => q.name), ['Antwort-Entwürfe', 'Ausschreibungen', 'Einkauf', 'Bestell-Nachlauf', 'Ausschreibungs-Nachträge', 'Sammelüberweisung'], 'Quellenstand je Quelle');
      assert.ok(vorher.quellen.every(q => typeof q.ok === 'boolean' && 'zuletzt' in q && 'hinweis' in q));

      // Uebernehmen / Abgeben / Ueberschreiben; der Name kommt aus der Sitzung.
      assert.equal((await fetch(`${base}/api/freigaben/uebernehmen`, { headers: { cookie: max } })).status, 405, 'uebernehmen nur per POST');
      assert.equal((await uebernehmen(max, { nummer, aktion: 'vielleicht' })).status, 400);
      const nimmt = await uebernehmen(max, { nummer, aktion: 'nehmen', wer: 'Faelschung' });
      assert.equal(nimmt.status, 200);
      const nimmtAntwort = await nimmt.json();
      assert.equal(nimmtAntwort.zustaendig.wer, 'Max Mitarbeiter');
      assert.equal(nimmtAntwort.vorher, null);
      let stand = JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'));
      assert.equal(stand[nummer].status, undefined, 'Übernehmen setzt keinen Haken');
      assert.equal(stand[nummer].zustaendig.wer, 'Max Mitarbeiter');
      const meine = (await (await lesen(max)).json()).offen[0];
      assert.equal(meine.zustaendig.ich, true, 'für Max ist es seine Karte');
      assert.equal((await (await lesen(ina)).json()).offen.find(v => v.nummer === nummer).zustaendig.ich, false, 'für Ina nicht');
      assert.equal((await (await lesen(ina)).json()).offen.length, 2, 'ein Eintrag nur mit Zuständigkeit zählt nicht als abgehakt');
      assert.equal((await (await lesen(ina)).json()).erledigtHeute, 0);
      // Der Inhaber uebernimmt von Max (Ueberschreiben), der Vorgaenger steht im Rueckgabewert.
      const ueber = await (await uebernehmen(ina, { nummer, aktion: 'nehmen' })).json();
      assert.equal(ueber.zustaendig.wer, 'Ina Inhaber');
      assert.equal(ueber.vorher, 'Max Mitarbeiter');
      // Max darf eine fremde Karte nicht abgeben (403), der Inhaber schon.
      assert.equal((await uebernehmen(max, { nummer, aktion: 'abgeben' })).status, 403);
      assert.equal(JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'))[nummer].zustaendig.wer, 'Ina Inhaber');
      await uebernehmen(max, { nummer, aktion: 'nehmen' });
      assert.equal((await uebernehmen(max, { nummer, aktion: 'abgeben' })).status, 200);
      stand = JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'));
      assert.equal(stand[nummer], undefined, 'Abgeben löscht die Zuständigkeit (und den leeren Eintrag)');
      await uebernehmen(max, { nummer, aktion: 'nehmen' });
      assert.equal((await uebernehmen(ina, { nummer, aktion: 'abgeben' })).status, 200, 'Inhaber darf jede lösen');
      assert.equal(JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'))[nummer], undefined);

      // Mitarbeiter darf den Entwurf abhaken (seine Art), mit Namen aus der Sitzung.
      assert.equal((await abhaken(max, { nummer, status: 'nicht-noetig', grund: 'weil ich es sage' })).status, 400);
      await uebernehmen(max, { nummer, aktion: 'nehmen' });
      assert.equal((await abhaken(max, { nummer, status: 'erledigt' })).status, 200);
      stand = JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'));
      assert.equal(stand[nummer].von, 'Max Mitarbeiter');
      assert.equal(stand[nummer].zustaendig, undefined, 'mit dem Haken endet die Zuständigkeit');
      assert.equal((await uebernehmen(max, { nummer, aktion: 'nehmen' })).status, 400, 'eine abgehakte Karte lässt sich nicht mehr übernehmen');
      fs.rmSync(freigabenPfad(privat));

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

      const r = await abhaken(ina, { nummer, status: 'nicht-noetig', grund: 'doppelt', von: 'Faelschung' });
      assert.equal(r.status, 200);
      const nachher = await (await lesen(ina)).json();
      assert.deepEqual(nachher.offen.map(v => v.nummer), [nummerAusschreibung], 'nur die Ausschreibung bleibt offen');
      assert.equal(nachher.erledigtHeute, 1);
      stand = JSON.parse(fs.readFileSync(freigabenPfad(privat), 'utf8'));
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
