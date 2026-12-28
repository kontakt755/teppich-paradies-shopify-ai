// Vorfuehrsystem der Ladenpost als eigener Prozess, genau wie `npm run -s ladenpost:vorfuehrung`:
// Kennzeichnung, nur Ladenpost-Schnittstellen, Anhang als PDF-Vorschau, Senden nur zum Schein, Zuruecksetzen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const SKRIPT = fileURLToPath(new URL('../../../scripts/ladenpost-vorfuehrung.mjs', import.meta.url));

async function starte(port = '0') {
  const kind = spawn(process.execPath, [SKRIPT, '--port', port], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TP_VORFUEHRUNG_KOLLEGE_MS: '50' } });
  let aus = '';
  const url = await new Promise((ja, nein) => {
    const uhr = setTimeout(() => nein(new Error(`Vorführung startet nicht: ${aus}`)), 20_000);
    kind.stdout.on('data', d => { aus += d; const m = /(http:\/\/localhost:\d+)/.exec(aus); if (m && aus.includes('Netzsperre aktiv')) { clearTimeout(uhr); ja(m[1]); } });
    kind.stderr.on('data', d => { aus += d; });
    kind.on('exit', c => { clearTimeout(uhr); nein(new Error(`Vorführung beendet (${c}): ${aus}`)); });
  });
  return { kind, url, aus: () => aus };
}
const json = (url, pfad, rumpf, kopf = {}) => fetch(url + pfad, rumpf === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', ...kopf }, body: JSON.stringify(rumpf) });

test('Vorführung: gekennzeichnet, nur Ladenpost, Senden nur zum Schein, Zurücksetzen', async t => {
  const { kind, url, aus } = await starte();
  t.after(() => { kind.kill('SIGTERM'); });
  assert.match(aus(), /Netzsperre aktiv/);
  assert.match(aus(), new RegExp(`kill ${kind.pid}`));

  const seite = await (await fetch(`${url}/`)).text();
  assert.match(seite, /Vorführung – keine echten Mails/);
  assert.match(seite, /data-vorfuehrung-zuruecksetzen/);
  assert.match(seite, /<title>Vorführung · Ladenpost<\/title>/);

  const stand = await (await fetch(`${url}/api/vorfuehrung`)).json();
  assert.equal(stand.netzsperre, true);

  // Alles ausser der Ladenpost gibt es hier nicht - auch keine anderen Wege, Mails zu senden.
  for (const pfad of ['/api/kunden/liste', '/api/kunden/nachfassen-senden', '/api/einkauf/bestellmail', '/api/sync', '/api/dolmetscher/senden']) {
    assert.equal((await json(url, pfad, {})).status, 404, pfad);
    assert.equal((await fetch(url + pfad)).status, 404, pfad);
  }
  // Ein fremder Reiter darf nichts ausloesen.
  assert.equal((await json(url, '/api/laden/post-vorgang', {}, { origin: 'http://boese.example.com' })).status, 403);

  const arbeit = await (await fetch(`${url}/api/laden/post-vorgaenge`)).json();
  assert.ok(arbeit.vorgaenge.length >= 28, `${arbeit.vorgaenge.length} Vorgaenge`);
  const greta = arbeit.vorgaenge.find(v => v.adresse.startsWith('greta.'));
  const mail = await (await fetch(`${url}/api/laden/post-mail?id=${greta.id}`)).json();
  const pdf = mail.dateien.find(d => d.typ === 'application/pdf');
  const anhang = await fetch(`${url}/api/laden/post-anhang?id=${greta.id}&teil=${pdf.teil}`);
  assert.equal(anhang.headers.get('content-type'), 'application/pdf');
  assert.match(anhang.headers.get('content-disposition'), /^inline/);
  assert.equal(Buffer.from(await anhang.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

  // Antworten: die Mail liegt danach unter "Gesendet" der Attrappe.
  const kunde = await (await fetch(`${url}/api/laden/post-kunde?id=${greta.id}`)).json();
  const vorher = (await (await fetch(`${url}/api/vorfuehrung`)).json()).gesendet;
  const r = await json(url, '/api/laden/post-senden', { sendeId: crypto.randomUUID(), art: 'antwort', id: greta.id, an: mail.antwortAn.join(', '), kopie: '', betreff: `AW: ${mail.betreff}`, text: 'Guten Tag, das Angebot kommt morgen.', wer: 'Clara', gesehen: mail.gesehen, klick: kunde.vorgang.klick, seit: new Date().toISOString(), dateien: [] });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal((await (await fetch(`${url}/api/vorfuehrung`)).json()).gesendet, vorher + 1);
  const ordner = await (await fetch(`${url}/api/laden/post-ordner`)).json();
  const gesendet = ordner.ordner.find(o => o.art === 'gesendet');
  const liste = await (await fetch(`${url}/api/laden/post-liste?ordner=${gesendet.schluessel}`)).json();
  assert.ok(liste.mails.some(m => m.betreff === `AW: ${mail.betreff}`));

  // Auf Anfang: der Stand ist wieder der von vorher.
  const zurueck = await json(url, '/api/vorfuehrung/zuruecksetzen', {});
  assert.equal(zurueck.status, 200);
  const neu = await (await fetch(`${url}/api/vorfuehrung`)).json();
  assert.notEqual(neu.seit, stand.seit);
  assert.equal(neu.gesendet, stand.gesendet);
  const neuGreta = (await (await fetch(`${url}/api/laden/post-vorgaenge`)).json()).vorgaenge.find(v => v.adresse.startsWith('greta.'));
  assert.equal(neuGreta.stand.art, 'neu');
});

/** Startet und erwartet, dass der Start mit einer verstaendlichen Meldung scheitert. */
function scheitert(port) {
  return new Promise(ja => {
    const kind = spawn(process.execPath, [SKRIPT, '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let aus = '';
    kind.stdout.on('data', d => { aus += d; });
    kind.stderr.on('data', d => { aus += d; });
    kind.on('exit', code => ja({ code, aus }));
  });
}

test('Vorführung: nie auf einem Port des echten Betriebs, belegter Port gibt eine klare Meldung', async t => {
  for (const port of [8001, 8020]) {
    const r = await scheitert(port);
    assert.equal(r.code, 1);
    assert.match(r.aus, new RegExp(`Port ${port} gehört dem echten Betrieb`));
  }
  const erste = await starte();
  t.after(() => { erste.kind.kill('SIGTERM'); });
  const port = new URL(erste.url).port;
  const r = await scheitert(port);
  assert.equal(r.code, 1);
  assert.match(r.aus, new RegExp(`Port ${port} ist schon belegt`));
});
