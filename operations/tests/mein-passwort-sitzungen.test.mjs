// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (wie die Dashboard-Tests).
import '../../docs/ai-dashboard/tests/_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAuth } from '../../scripts/dashboard-auth.mjs';
import { createApi } from '../../scripts/dashboard-api.mjs';

// Nur Wegwerf-Ordner und Platzhalter-Passwoerter.
function mitPrivatDir(praefix, run) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), praefix));
  const alt = process.env.TP_PRIVAT_DIR;
  process.env.TP_PRIVAT_DIR = privat;
  try { return run(privat); } finally {
    if (alt === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = alt;
  }
}

test('sitzungenVerwerfen mit "ausser": die eigene Sitzung bleibt, alle anderen dieses Zugangs enden', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../lib/benutzer.mjs');
  mitPrivatDir('tp-mein-passwort-auth-', (privat) => {
    let liste = benutzerAnlegen([], { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mona-1', rolle: 'mitarbeiter' });
    liste = benutzerAnlegen(liste, { name: 'Ben Mitarbeiter', kuerzel: 'ben', passwort: 'platzhalter-ben-1', rolle: 'mitarbeiter' });
    schreibeBenutzer(liste, path.join(privat, 'benutzer.json'));
    const auth = createAuth({ password: null });
    const mona = { name: 'Mona Mitarbeiter', kuerzel: 'mona', rolle: 'mitarbeiter' };
    const eigene = auth.createSession(mona, { lang: true });
    const fremd = auth.createSession(mona, { lang: true });
    const ben = auth.createSession({ name: 'Ben Mitarbeiter', kuerzel: 'ben', rolle: 'mitarbeiter' });
    assert.equal(auth.sitzungenVerwerfen('mona', { ausser: eigene }), 1);
    assert.equal(auth.validSession(eigene), true);
    assert.equal(auth.validSession(fremd), false);
    assert.equal(auth.validSession(ben), true, 'andere Zugaenge bleiben unberuehrt');
    // Ohne "ausser" wie bisher: alle Sitzungen des Zugangs.
    assert.equal(auth.sitzungenVerwerfen('mona'), 1);
    assert.equal(auth.validSession(eigene), false);
  });
});

test('eigenesPasswort: meldet die anderen Sitzungen dieses Zugangs ab, nicht die eigene', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mein-passwort-api-'));
  const aufrufe = [];
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, sitzungenVerwerfen: (kuerzel, opt) => { aufrufe.push([kuerzel, opt]); } });
  api.teamAendern({ was: 'anlegen', name: 'Ahmet', kuerzel: 'ahmet', passwort: 'platzhalter-alt-1', rolle: 'inhaber' }, { benutzer: null });
  aufrufe.length = 0;
  const ich = { name: 'Ahmet', kuerzel: 'ahmet', rolle: 'inhaber' };
  assert.throws(() => api.eigenesPasswort({ alt: 'falsch-12345', neu: 'platzhalter-neu-1' }, { benutzer: ich, sitzung: 'sid-eigen' }), /stimmt nicht/);
  assert.deepEqual(aufrufe, [], 'ein abgelehnter Versuch meldet niemanden ab');
  assert.equal(api.eigenesPasswort({ alt: 'platzhalter-alt-1', neu: 'platzhalter-neu-1' }, { benutzer: ich, sitzung: 'sid-eigen' }).ok, true);
  assert.deepEqual(aufrufe, [['ahmet', { ausser: 'sid-eigen' }]]);
});

async function mitServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('Server: POST /api/mein-passwort beendet die Sitzung auf dem anderen Geraet, das eigene bleibt angemeldet', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../lib/benutzer.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mein-passwort-server-'));
  schreibeBenutzer(benutzerAnlegen([], { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mona-1', rolle: 'mitarbeiter' }), path.join(privat, 'benutzer.json'));
  const alt = process.env.TP_PRIVAT_DIR;
  process.env.TP_PRIVAT_DIR = privat;
  try {
    const mod = await import('../../scripts/serve-dashboard.mjs?case=mein-passwort');
    await mitServer(mod.requestHandler, async base => {
      const anmelden = async () => {
        const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'mona', passwort: 'platzhalter-mona-1' }) });
        assert.equal(r.status, 200);
        return r.headers.get('set-cookie').split(';')[0];
      };
      const laden = await anmelden();
      const anderes = await anmelden();
      const r = await fetch(`${base}/api/mein-passwort`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: laden }, body: JSON.stringify({ alt: 'platzhalter-mona-1', neu: 'platzhalter-mona-2' }) });
      assert.equal(r.status, 200);
      assert.equal((await fetch(`${base}/api/capabilities`, { headers: { cookie: laden } })).status, 200, 'das eigene Geraet bleibt angemeldet');
      assert.equal((await fetch(`${base}/api/capabilities`, { headers: { cookie: anderes } })).status, 401, 'das andere Geraet ist abgemeldet');
    });
  } finally {
    if (alt === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = alt;
  }
});
