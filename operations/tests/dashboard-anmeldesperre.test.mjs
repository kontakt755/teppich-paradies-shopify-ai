// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (wie die Dashboard-Tests).
import '../../docs/ai-dashboard/tests/_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAuth } from '../../scripts/dashboard-auth.mjs';

// Sperre nach Fehlversuchen im Control Center: gleichzeitige Anfragen, kaputte
// Zugangsliste, lange Namen, Speicher der Fehlversuche; Sitzung nur ueber das
// eigene Kuerzel. Nur Wegwerf-Ordner und Platzhalter-Passwoerter.

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

async function ladeServer(fall, { benutzerJson = null } = {}) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), `tp-anmeldesperre-${fall}-`));
  if (benutzerJson !== null) fs.writeFileSync(path.join(privat, 'benutzer.json'), benutzerJson);
  const alt = process.env.TP_PRIVAT_DIR;
  process.env.TP_PRIVAT_DIR = privat;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  try {
    return { mod: await import(`../../scripts/serve-dashboard.mjs?case=anmeldesperre-${fall}`), privat };
  } finally {
    delete process.env.TP_DASHBOARD_PASSWORT;
    if (alt === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = alt;
  }
}

const anmelder = base => (body, headers = {}) => fetch(`${base}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('Sperre gilt auch fuer gleichzeitige Anmeldeversuche: hoechstens fuenf werden geprueft', async () => {
  const { mod } = await ladeServer('parallel');
  assert.equal(mod.auth.required, true);
  await mitServer(mod.requestHandler, async base => {
    const anmelden = anmelder(base);
    const angreifer = { 'x-forwarded-for': '100.101.8.1' };
    const antworten = await Promise.all(Array.from({ length: 30 }, (_, i) => anmelden({ name: `name-${i}`, passwort: `kandidat-${i}` }, angreifer)));
    const status = antworten.map(r => r.status);
    assert.equal(status.filter(s => s === 401).length, 5, `nur fuenf Versuche geprueft, der Rest gesperrt: ${status.join(',')}`);
    assert.equal(status.filter(s => s === 429).length, 25);
    // Auch das richtige Passwort kommt von diesem Geraet jetzt nicht herein ...
    assert.equal((await anmelden({ passwort: 'notzugang-testpasswort' }, angreifer)).status, 429);
    // ... ein anderes Geraet wird nicht mitgesperrt.
    assert.equal((await anmelden({ passwort: 'notzugang-testpasswort' }, { 'x-forwarded-for': '100.101.8.2' })).status, 200);
  });
});

test('Kaputte benutzer.json: falsche Passwoerter zaehlen als Fehlversuch, der Notzugang kommt von anderen Geraeten herein', async () => {
  const { mod, privat } = await ladeServer('kaputt', { benutzerJson: '{ kaputt' });
  // Die Zugangsliste wird je Anmeldung frisch unter $TP_PRIVAT_DIR gelesen - waehrend
  // des Tests muss es also der Ordner mit der kaputten Datei sein.
  const alt = process.env.TP_PRIVAT_DIR;
  process.env.TP_PRIVAT_DIR = privat;
  try {
    await mitServer(mod.requestHandler, async base => {
      const anmelden = anmelder(base);
      const geraet = { 'x-forwarded-for': '100.101.10.1' };
      for (let i = 0; i < 5; i += 1) assert.equal((await anmelden({ name: 'mona', passwort: `falsch-${i}` }, geraet)).status, 503);
      assert.equal((await anmelden({ name: 'mona', passwort: 'falsch-6' }, geraet)).status, 429, 'nach fuenf Fehlversuchen gesperrt');
      assert.equal((await anmelden({ passwort: 'notzugang-testpasswort' }, { 'x-forwarded-for': '100.101.10.2' })).status, 200);
    });
  } finally {
    if (alt === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = alt;
  }
});

test('Sperrschluessel nutzt nur die ersten 64 Zeichen des Namens', async () => {
  const { mod } = await ladeServer('langer-name');
  await mitServer(mod.requestHandler, async base => {
    const anmelden = anmelder(base);
    const langerName = 'A'.repeat(5000);
    for (let i = 0; i < 5; i += 1) assert.equal((await anmelden({ name: langerName, passwort: 'falsch' }, { 'x-forwarded-for': '100.101.9.1' })).status, 401);
    assert.equal(mod.auth.isLocked(`tailnet:100.101.9.1::${'a'.repeat(64)}`), true);
  });
});

test('isLocked legt keinen Eintrag an, abgelaufene Eintraege verschwinden, laufende Sperren bleiben', () => {
  const auth = createAuth({ password: 'test-passwort' });
  for (let i = 0; i < 1000; i += 1) assert.equal(auth.isLocked(`192.168.2.60::name-${i}`), false);
  assert.equal(auth.sperrEintraege, 0, 'eine reine Pruefung haelt keinen Zustand');

  const echtesNow = Date.now;
  let versatz = 0;
  Date.now = () => echtesNow() + versatz;
  try {
    auth.registerFailure('192.168.2.61::einmal');
    for (let i = 0; i < 5; i += 1) auth.registerFailure('192.168.2.62');
    assert.equal(auth.sperrEintraege, 2);
    versatz = 4 * 60 * 1000; // Sperre laeuft noch
    assert.equal(auth.isLocked('192.168.2.62'), true);
    versatz = 16 * 60 * 1000; // Zaehlfenster und Sperre vorbei
    auth.registerFailure('192.168.2.63::neu');
    assert.equal(auth.sperrEintraege, 1, 'alte Eintraege sind beim naechsten Fehlversuch weg');
    assert.equal(auth.isLocked('192.168.2.62'), false);
    // Eine laufende Sperre ueberlebt jede Bereinigung.
    for (let i = 0; i < 5; i += 1) auth.registerFailure('192.168.2.64');
    versatz = 18 * 60 * 1000;
    auth.registerFailure('192.168.2.65::noch-einer');
    assert.equal(auth.isLocked('192.168.2.64'), true);
    assert.equal(auth.sperrEintraege, 3);
  } finally {
    Date.now = echtesNow;
  }
});

test('Sitzung eines gesperrten Kuerzels erbt nie einen aktiven Zugang mit gleichem Namen', async () => {
  const { schreibeBenutzer, benutzerAnlegen, benutzerDeaktivieren } = await import('../lib/benutzer.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-anmeldesperre-kuerzel-'));
  const alt = process.env.TP_PRIVAT_DIR;
  process.env.TP_PRIVAT_DIR = privat;
  try {
    const datei = path.join(privat, 'benutzer.json');
    let liste = benutzerAnlegen([], { name: 'Max Beispiel', kuerzel: 'max', passwort: 'platzhalter-max-1', rolle: 'mitarbeiter' });
    liste = benutzerAnlegen(liste, { name: 'Max', kuerzel: 'mm', passwort: 'platzhalter-mm-1', rolle: 'inhaber' });
    schreibeBenutzer(liste, datei);
    const auth = createAuth({ password: null, benutzerDatei: datei });
    const sid = auth.createSession({ name: 'Max Beispiel', kuerzel: 'max', rolle: 'mitarbeiter' });
    assert.deepEqual(auth.sessionBenutzer(sid), { name: 'Max Beispiel', kuerzel: 'max', rolle: 'mitarbeiter' });
    schreibeBenutzer(benutzerDeaktivieren(liste, 'max'), datei);
    assert.equal(auth.sessionBenutzer(sid), null, 'gesperrt heisst abgemeldet - nicht als "Max" (mm) weiter');
    assert.equal(auth.validSession(sid), false);
  } finally {
    if (alt === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = alt;
  }
});
