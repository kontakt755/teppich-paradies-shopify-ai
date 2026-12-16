import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beantwortetAusLaden, ladenAntworten } from '../lib/freigabe-abgleich-laden.mjs';
import { entwurfAbgleich } from '../lib/freigabe-abgleich.mjs';
import { freigabeNummer, offeneFreigaben } from '../lib/freigabe-liste.mjs';
import { messungPfad } from '../lib/postfach-entwuerfe.mjs';

// Nur erfundene Daten.
const t = s => Date.parse(`2026-12-${s}:00Z`);
const KUNDE = 'kunde@kunde.example';
const A = '1a0000000000000a';
const mail = (extra = {}) => ({ mailId: A, adresse: KUNDE, messageId: '<frage-1@kunde.example>', betreff: 'Teppich fuer den Flur', am: t('10T09:00'), ...extra });
const raus = (extra = {}) => ({ an: [KUNDE], am: t('11T09:00'), bezug: [], betreff: 'Teppich fuer den Flur', automatisch: false, ...extra });
const zu = (mails, gesendet) => beantwortetAusLaden(mails, gesendet);

test('Antwort aus verkauf@ mit In-Reply-To auf die Kundenmail schliesst', () => {
  assert.deepEqual(zu([mail()], [raus({ betreff: 'AW: ganz anders', bezug: ['<frage-1@kunde.example>'] })]), [A]);
});

test('Neue Mail an den Kunden mit gleichem Betreffkern schliesst', () => {
  assert.deepEqual(zu([mail({ betreff: 'Re: Teppich  fuer den Flur' })], [raus()]), [A]);
});

test('Andere Mail an denselben Kunden schliesst nicht', () => {
  assert.deepEqual(zu([mail()], [raus({ betreff: 'Ihre Rechnung 4711' })]), []);
});

test('Antwort vor Eingang schliesst nicht, auch nicht mit Bezug', () => {
  assert.deepEqual(zu([mail()], [raus({ am: t('10T08:59') }), raus({ am: t('09T09:00'), bezug: ['<frage-1@kunde.example>'] })]), []);
});

test('Gleicher Betreff an eine andere Adresse schliesst nicht', () => {
  assert.deepEqual(zu([mail()], [raus({ an: ['jemand@anders.example'] }), raus({ an: ['jemand@anders.example'], bezug: ['<frage-1@kunde.example>'] })]), []);
});

test('Antwort auf eine AELTERE Mail desselben Verlaufs schliesst die neue nicht', () => {
  assert.deepEqual(zu([mail()], [raus({ betreff: 'Re: Teppich fuer den Flur', bezug: ['<frage-0@kunde.example>'] })]), []);
});

test('Weiterleitung und automatische Antwort schliessen nicht', () => {
  assert.deepEqual(zu([mail()], [raus({ betreff: 'WG: Teppich fuer den Flur' }), raus({ automatisch: true })]), []);
});

test('Zu kurzer oder leerer Betreffkern ist nicht eindeutig', () => {
  assert.deepEqual(zu([mail({ betreff: 'Frage' })], [raus({ betreff: 'Frage' })]), []);
  assert.deepEqual(zu([mail({ betreff: '' })], [raus({ betreff: '' })]), []);
});

test('Zwei offene Mails desselben Kunden mit gleichem Betreff: neue Mail ist nicht eindeutig', () => {
  const b = mail({ mailId: '1a0000000000000b', messageId: '<frage-2@kunde.example>', am: t('10T10:00') });
  assert.deepEqual(zu([mail(), b], [raus()]), []);
});

test('Ohne Kundenadresse oder ohne Eingangszeit bleibt die Karte offen', () => {
  assert.deepEqual(zu([mail({ adresse: null }), mail({ am: NaN })], [raus()]), []);
});

/** Fiktive Postfaecher: Gmail liefert Kopf + Eingang, IONOS die Gesendet-Kopfzeilen. */
function fakes({ examine = '[READ-ONLY] ok', list = '* LIST (\\HasNoChildren \\Sent) "/" "Gesendete Objekte"' } = {}) {
  const befehle = [];
  const mitNurLesenFn = async (zugang, arbeit) => arbeit({
    sucheId: async () => [7],
    daten: async () => [{ eingang: '10-Dec-2026 10:00:00 +0100' }],
    kopf: async () => Buffer.from(`From: Formular <mailer@dienst.example>\r\nReply-To: ${KUNDE}\r\nMessage-ID: <Frage-1@kunde.example>\r\nSubject: Teppich fuer den Flur\r\n\r\n`),
  });
  const verbindeFn = async () => ({
    schliessen: async () => {},
    befehl: async (text) => {
      befehle.push(text);
      const ok = { status: 'OK', text: '', zeilen: [], eintraege: [] };
      if (text.startsWith('LIST')) return { ...ok, zeilen: [list] };
      if (text.startsWith('EXAMINE')) return { ...ok, text: examine };
      if (text.startsWith('UID SEARCH')) return { ...ok, zeilen: ['* SEARCH 3'] };
      if (text.startsWith('UID FETCH')) return { ...ok, eintraege: [{ aussen: '* 1 FETCH (UID 3 INTERNALDATE "11-Dec-2026 10:00:00 +0100" BODY[HEADER.FIELDS (TO)] {})', literale: [Buffer.from(`To: "Muster" <${KUNDE}>\r\nSubject: AW: Teppich\r\nIn-Reply-To: <frage-1@kunde.example>\r\n\r\n`)] }] };
      return ok;
    },
  });
  return { befehle, mitNurLesenFn, verbindeFn };
}
const Z = { benutzer: 'x', passwort: 'test-passwort' };
const L = { host: 'imap.example', port: 993, benutzer: 'x', passwort: 'test-passwort' };

test('ladenAntworten: liest Kundenadresse aus Reply-To und findet die Antwort im Gesendet-Ordner, nur lesend', async () => {
  const f = fakes();
  assert.deepEqual(await ladenAntworten({ gmailZugang: Z, ladenZugang: L, mailIds: [A], ...f }), [A]);
  assert.ok(f.befehle.includes('EXAMINE "Gesendete Objekte"'));
  assert.equal(f.befehle.some(b => /SELECT|STORE|COPY|MOVE|EXPUNGE|APPEND|BODY\[/.test(b)), false);
});

test('ladenAntworten: nicht schreibgeschuetzt geoeffnet oder kein Gesendet-Ordner wirft', async () => {
  await assert.rejects(ladenAntworten({ gmailZugang: Z, ladenZugang: L, mailIds: [A], ...fakes({ examine: '[READ-WRITE]' }) }), /schreibgesch/);
  await assert.rejects(ladenAntworten({ gmailZugang: Z, ladenZugang: L, mailIds: [A], ...fakes({ list: '* LIST () "/" "INBOX"' }) }), /Gesendet/);
});

// Einbindung in den Abgleich
const JETZT = new Date('2026-12-15T09:00:00Z');
const B = '1a0000000000000b';
function privatMit(ids) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-freigabe-laden-'));
  const datei = messungPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, ids.map(id => `${JSON.stringify({ datum: '2026-12-14', erfasst: '2026-12-14T08:00:00.000Z', mailId: id, threadId: `${id}ff`, klasse: 'F1', stufe: 'ENTWURF', vertrauen: 0.9, grund: null, entwurf: true })}\n`).join(''));
  return privat;
}
const offen = privat => offeneFreigaben(privat, JETZT, { quellen: ['entwurf'] }).offen.map(v => v.nummer);
const nurA = async (z, s) => s.map(x => (x.thread === `${A}ff` ? ['1a0000000000001a'] : []));

test('Abgleich: was der Gmail-Verlauf nicht klaert, wird bei verkauf@ gefragt und geschlossen', async () => {
  const privat = privatMit([A, B]);
  let gefragt;
  const laden = async ids => { gefragt = ids; return [B]; };
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: Z, suchen: nurA, laden });
  assert.deepEqual(gefragt, [B]);
  assert.deepEqual(r.geschlossen.sort(), [freigabeNummer('entwurf', A), freigabeNummer('entwurf', B)].sort());
  assert.deepEqual(offen(privat), []);
});

test('Abgleich: faellt verkauf@ aus, schliesst nur der Gmail-Beleg und der Fehler wird gemeldet', async () => {
  const privat = privatMit([A, B]);
  const laden = async () => { throw new Error('IMAP: Zeitlimit'); };
  const r = await entwurfAbgleich({ privat, jetzt: JETZT, zugang: Z, suchen: nurA, laden });
  assert.deepEqual(r.geschlossen, [freigabeNummer('entwurf', A)]);
  assert.match(r.fehler, /verkauf@.*Zeitlimit/);
  assert.deepEqual(offen(privat), [freigabeNummer('entwurf', B)]);
});
