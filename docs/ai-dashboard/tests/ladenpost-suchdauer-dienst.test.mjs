// Der Dienst selbst (serve-dashboard, ueber HTTP) schreibt je Pruefung vor dem Senden genau eine Zeile mit Dauer, Zahl der
// Empfaenger und Ausgang. Am anderen Ende steht der nachgebaute Mailserver: `tls.connect` ist ersetzt, jede Verbindung zu
// einem unbekannten Server ist ein Fehler. Nur erfundene Daten, kein Netz.
import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import tls from 'node:tls';
import { ladenPostfachPfad } from '../../../operations/lib/laden-mails.mjs';
import { postfachPfad } from '../../../operations/lib/nachfass-versand.mjs';
import { mailserver } from '../../../operations/tests/_ladenpost-server.mjs';
import { requestHandler } from '../../../scripts/serve-dashboard.mjs';

const KUNDE = 'ilka.tannreis@example.com';
const LADEN = 'laden@example.invalid';

/** Nimmt jede Mail an und merkt sich, wie viele es waren. */
function smtpServer(zaehler, fertig) {
  const sock = new EventEmitter();
  let daten = false;
  const sage = t => setImmediate(() => sock.emit('data', `${t}\r\n`));
  Object.assign(sock, {
    setEncoding() {}, setTimeout() {}, destroy() {}, end() {},
    write(roh, _kodierung, zurueck) {
      const t = String(roh);
      if (daten) { if (t.endsWith('\r\n.\r\n')) { daten = false; zaehler.mails += 1; sage('250 angenommen'); } } else if (/^EHLO/.test(t)) sage('250 AUTH PLAIN');
      else if (/^AUTH/.test(t)) sage('235 ok');
      else if (/^DATA/.test(t)) { daten = true; sage('354 los'); } else if (/^QUIT/.test(t)) sage('221 tschuess');
      else sage('250 ok');
      zurueck?.();
      return true;
    },
  });
  setImmediate(() => { fertig(); sage('220 bereit'); });
  return sock;
}

test('Dienst: Suchdauer steht im Protokoll, ohne Adresse, Suchbegriff oder kontakt@; ein Schreibfehler haelt nichts auf', async t => {
  fs.writeFileSync(ladenPostfachPfad(PRIVAT_DIR), JSON.stringify({ host: 'imap.example.invalid', benutzer: LADEN, passwort: 'test-passwort' }), { mode: 0o600 });
  fs.mkdirSync(path.dirname(postfachPfad(PRIVAT_DIR)), { recursive: true });
  fs.writeFileSync(postfachPfad(PRIVAT_DIR), JSON.stringify({ host: 'smtp.haupt.invalid', port: 465, benutzer: 'haupt@example.invalid', passwort: 'test-passwort' }), { mode: 0o600 });
  fs.writeFileSync(path.join(PRIVAT_DIR, 'laden-personen.json'), JSON.stringify(['Anna', 'Ben']));
  fs.writeFileSync(path.join(PRIVAT_DIR, 'ladenpost-signatur.txt'), 'Testladen');

  const vor = min => new Date(Date.now() - min * 60_000);
  const mail = (von, an, betreff, min) => ({ kopf: `From: ${von}\r\nTo: ${an}\r\nSubject: ${betreff}\r\nMessage-ID: <${min}@example.com>\r\n`, text: 'Guten Tag', am: vor(min), flaggen: new Set() });
  const server = mailserver({ INBOX: { 1: mail(KUNDE, LADEN, 'Angebot Flur', 60) }, Gesendet: { 2: mail(LADEN, KUNDE, 'Unser Muster', 3000) }, Papierkorb: {} });
  const raus = { mails: 0 };
  let haupt = 0;
  t.mock.method(tls, 'connect', ({ host, port }, fertig) => {
    if (host === 'imap.example.invalid' && port === 993) return server.verbinden();
    if (host === 'smtp.example.invalid' && port === 465) return smtpServer(raus, fertig);
    // Das Hauptpostfach (kontakt@) antwortet in diesem Test nicht.
    haupt += 1;
    const sock = Object.assign(new EventEmitter(), { write() {}, destroy() {}, end() {}, setEncoding() {}, setTimeout() {} });
    setImmediate(() => sock.emit('error', Object.assign(new Error('gesperrt'), { code: 'ECONNREFUSED' })));
    return sock;
  });
  const zeilen = [];
  let voll = false;
  t.mock.method(console, 'error', z => { zeilen.push(String(z)); if (voll) throw new Error('ENOSPC: Platte voll'); });

  const dienst = http.createServer(requestHandler);
  await new Promise(r => { dienst.listen(0, '127.0.0.1', r); });
  t.after(() => new Promise(r => { dienst.close(r); dienst.closeAllConnections(); }));
  const basis = `http://127.0.0.1:${dienst.address().port}/api/laden/`;
  const hole = async (pfad, body) => {
    const r = await fetch(basis + pfad, body ? { method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(basis).origin }, body: JSON.stringify(body) } : {});
    return { status: r.status, ...(await r.json()) };
  };
  const antworte = async (id, sendeId, mehr = {}) => {
    const m = await hole(`post-mail?id=${encodeURIComponent(id)}`);
    const k = await hole(`post-kunde?id=${encodeURIComponent(id)}`);
    return hole('post-senden', { sendeId, art: 'antwort', id, an: KUNDE, kopie: '', betreff: 'AW: Angebot Flur', text: 'Ja, gern.', wer: 'Anna', platz: 'platz-anna-0001', gesehen: k.gesehen, beantwortet: Boolean(m.beantwortet), klick: k.vorgang?.klick ?? null, seit: k.stand, ...mehr });
  };
  const suchzeilen = () => zeilen.filter(z => z.includes('[ladenpost-suche]'));

  const [{ id }] = (await hole('post-liste')).mails;
  const eins = await antworte(id, 'dienst-test-0000000001');
  assert.equal(eins.gesendet, true, JSON.stringify(eins));
  assert.equal(raus.mails, 1);
  assert.equal(suchzeilen().length, 1, zeilen.join('\n'));
  // Die ganze Zeile: Zeit, Bereich, Ausgang, Dauer, Zahl. Fuer etwas anderes ist kein Platz.
  assert.match(suchzeilen()[0], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z \[ladenpost-suche\] fertig \d+ ms, 1 Empfänger$/);
  assert.ok(haupt > 0, 'kontakt@ wurde gefragt, steht aber nirgends');
  assert.doesNotMatch(zeilen.join('\n'), /@|kontakt|haupt|tannreis|Angebot/i);

  // Protokoll nicht beschreibbar: die Suche findet weiter (Kundenmail von eben), und die naechste Mail geht raus.
  server.ordner.INBOX[3] = mail(KUNDE, LADEN, 'Nachfrage', 0);
  const zweite = (await hole('post-liste')).mails.find(x => x.betreff === 'Nachfrage');
  voll = true;
  const zwei = await antworte(zweite.id, 'dienst-test-0000000002', { betreff: 'AW: Nachfrage' });
  voll = false;
  assert.equal(zwei.gesendet, true, JSON.stringify(zwei));
  assert.equal(raus.mails, 2);
  assert.equal(suchzeilen().length, 2);
  assert.doesNotMatch(zwei.hinweis || '', /Outlook oder Webmail/, 'die Suche selbst lief durch');
});
