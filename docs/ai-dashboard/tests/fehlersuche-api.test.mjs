import './_testumgebung.mjs';   // muss zuerst stehen: setzt TP_PRIVAT_DIR vor dem Laden des Servers
// Fehlersuche Control Center 2026-12-07: je Befund ein Test, der vor der Korrektur fehlschlug.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestHandler } from '../../../scripts/serve-dashboard.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';

async function withServer(run) {
  const server = http.createServer(requestHandler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('API: Koerper, der kein JSON-Objekt ist (null, Liste, Zahl), gibt 400 statt Serverfehler', async () => withServer(async base => {
  for (const body of ['null', '[]', '42', '"text"']) {
    const r = await fetch(`${base}/api/laden/aufgabe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(r.status, 400, `Koerper ${body}`);
    assert.match((await r.json()).error, /JSON-Objekt/);
  }
}));

test('Upload-Links: beschaedigte Ablage wird beim naechsten Link nicht mit einem Eintrag ueberschrieben', () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-dashboard-uploadlinks-'));
  try {
    const api = createApi({ privatDirPath: privat, root: privat, env: { SOCIAL_UPLOAD_BASIS_URL: 'https://upload.beispiel.test' } });
    api.socialLinkNeu({ name: 'Team' });
    const datei = path.join(privat, 'social', 'upload-links.json');
    assert.equal(JSON.parse(fs.readFileSync(datei, 'utf8')).links.length, 1);
    // Halb geschrieben oder von Hand verdorben: die gemerkten Links sind noch drin, nur nicht lesbar.
    const kaputt = fs.readFileSync(datei, 'utf8').slice(0, -5);
    fs.writeFileSync(datei, kaputt);
    assert.throws(() => api.socialLinkNeu({ name: 'Bodenleger' }), e => e.status === 500 && /beschädigt/.test(e.message));
    assert.equal(fs.readFileSync(datei, 'utf8'), kaputt, 'nichts ueberschrieben');
    assert.throws(() => api.socialSperren({ name: 'Team' }), e => e.status === 500);
    assert.equal(fs.readFileSync(datei, 'utf8'), kaputt, 'auch Sperren ueberschreibt nichts');
    // Die Ansicht zeigt die Zugaenge weiter, nur ohne gemerkten Link.
    const sicht = api.socialZugaenge();
    assert.ok(sicht.zugaenge.length >= 1);
    // Fehlt die Datei ganz, ist das wie bisher einfach "noch keine Links".
    fs.rmSync(datei);
    assert.equal(api.socialLinkNeu({ name: 'Bodenleger' }).ok, true);
  } finally {
    fs.rmSync(privat, { recursive: true, force: true });
  }
});
