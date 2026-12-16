import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { notizAus, entscheide, vertretungAus } from '../lib/abwesenheit.mjs';
import { lauf, arbeitszeit } from '../scripts/abwesenheit-weiterleiten.mjs';

const ICH = 'wir@shop.example';
const mail = ({ von, an = ICH, betreff, datum, text = 'Text', auto = false }) => Buffer.from([
  `From: <${von}>`, `To: <${an}>`, `Subject: ${betreff}`, `Date: ${datum}`,
  ...(auto ? ['Auto-Submitted: auto-replied'] : []), 'Content-Type: text/plain; charset=utf-8', '', text,
].join('\r\n'));
const BETREFF = 'Bestellung - #1335';
const notizRoh = mail({ von: 'a@lieferant-a.example', betreff: `Automatische Antwort: ${BETREFF}`, datum: 'Wed, 16 Dec 2026 06:39:37 +0000', auto: true, text: 'Ich bin nicht im Haus. Bitte wenden Sie sich an service@lieferant-a.example.\nE-Mail: a@lieferant-a.example' });
const original = mail({ von: ICH, an: 'a@lieferant-a.example', betreff: BETREFF, datum: 'Wed, 16 Dec 2026 06:39:26 +0000', text: 'Bitte 10 m liefern.' });
const notiz = notizAus(notizRoh);
const spaet = Date.parse('2026-12-16T09:00:00Z');
const e = (mails, jetzt = spaet, n = notiz) => entscheide({ notiz: n, mails, eigene: [ICH], jetzt });

test('nach der Wartezeit an die Vertretung, mit unserem Text', () => {
  const r = e([original]);
  assert.equal(r.tun, 'senden');
  assert.equal(r.an, 'service@lieferant-a.example');
  assert.match(r.text, /Bitte 10 m liefern/);
  assert.doesNotMatch(r.text, /nicht im Haus/);
});

test('vor Ablauf der Wartezeit wird gewartet', () => {
  assert.equal(e([original], notiz.am + 30 * 60_000).tun, 'warten');
});

test('Auftragsbestaetigung mit Nummer beendet den Fall', () => {
  const ab = mail({ von: 'a@lieferant-a.example', betreff: 'Auftragsbestaetigung: 99 #1335', datum: 'Wed, 16 Dec 2026 08:07:59 +0000' });
  assert.equal(e([original, ab]).tun, 'fertig');
});

test('AB zu einer anderen Nummer zaehlt nicht', () => {
  const ab = mail({ von: 'a@lieferant-a.example', betreff: 'Auftragsbestaetigung #13350', datum: 'Wed, 16 Dec 2026 08:07:59 +0000' });
  assert.equal(e([original, ab]).tun, 'senden');
});

test('von Hand schon an die Vertretung gesendet', () => {
  const hand = mail({ von: ICH, an: 'service@lieferant-a.example', betreff: `Fwd: ${BETREFF}`, datum: 'Wed, 16 Dec 2026 07:10:00 +0000' });
  assert.equal(e([original, hand]).tun, 'fertig');
});

test('fremde Domain oder mehrere Adressen: keine Vertretung', () => {
  assert.equal(vertretungAus({ ...notiz, text: 'Bitte an evil@fremd.example' }, [ICH]), null);
  assert.equal(vertretungAus({ ...notiz, text: 'service@lieferant-a.example oder b@lieferant-a.example' }, [ICH]), null);
  assert.equal(e([original], spaet, { ...notiz, text: 'Bin weg.' }).tun, 'melden');
});

test('ohne eigene Bestellmail wird nur gemeldet', () => {
  assert.equal(e([]).tun, 'melden');
});

test('Notiz ohne Bestellung oder Nummer zaehlt nicht', () => {
  assert.equal(notizAus(mail({ von: 'a@b.example', betreff: 'Automatische Antwort: Preisanfrage', datum: 'Wed, 16 Dec 2026 06:39:37 +0000' })), null);
  assert.equal(notizAus(original), null);
});

test('Arbeitszeit Berlin', () => {
  assert.equal(arbeitszeit(new Date('2026-12-16T09:00:00Z')), true);
  assert.equal(arbeitszeit(new Date('2026-12-16T18:00:00Z')), false);
  assert.equal(arbeitszeit(new Date('2026-12-19T09:00:00Z')), false);
});

test('Lauf: sendet genau einmal, erster Lauf nie', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'abwesenheit-'));
  const gesendet = [];
  const arg = {
    privat, zugang: { absender: ICH, benutzer: ICH }, log: () => {}, melden: async () => {},
    lesen: async (z, suchen) => ({ nachrichten: (suchen.length === 1 ? [notizRoh] : [original]).map(roh => ({ roh })) }),
    senden: async (z, m) => { gesendet.push(m); },
  };
  await lauf({ ...arg, jetzt: new Date('2026-12-16T06:00:00Z') });
  assert.equal(gesendet.length, 0);
  await lauf({ ...arg, jetzt: new Date(spaet) });
  await lauf({ ...arg, jetzt: new Date(spaet + 1_800_000) });
  assert.equal(gesendet.length, 1);
  assert.deepEqual(gesendet[0].an, ['service@lieferant-a.example']);
  fs.rmSync(privat, { recursive: true });
});
