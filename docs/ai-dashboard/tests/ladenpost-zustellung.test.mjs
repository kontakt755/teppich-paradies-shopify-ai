// Ladenpost, Meldungen des Mailservers: "Zustellung verzögert" nur, wenn ALLE offenen Meldungen am Betreffanfang eine
// Verzoegerung nennen und keine einen Fehlschlag (Pruefung PR 3564). Grundsatz: eine endgueltig unzustellbare Mail
// erscheint nie als verzoegert. Nur erfundene Mails und Adressen.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefstand } from './_ladenpost-pruefstand.mjs';
import { nurVerzoegert, statusTeile } from '../lib/ladenpost.mjs';

const DAEMON = 'mailer-daemon@mx.example.net';
const JETZT = new Date('2026-12-23T12:00:00Z');
const status = v => statusTeile(v, { ich: 'Person B', jetzt: JETZT }).map(t => t.text).join(' · ');

test('Betreff: Verzögerung nur am Anfang, in Groß- und Kleinschreibung, deutsch und englisch', () => {
  for (const b of ['Delivery Status Notification (Delay)', 'DELIVERY DELAYED: Angebot Flur', 'delayed mail (still being retried)', 'Zustellung verzögert: Angebot', 'ZUSTELLUNG VERZOEGERT: Angebot', 'Warning: could not send message for past 4 hours', 'Warning: message 1abc-0001 delayed 24 hours']) {
    assert.equal(nurVerzoegert(b), true, b);
  }
});

test('Betreff: Fehlschlag oder Verzögerung nur im angehängten Originalbetreff heißt nie „verzögert“', () => {
  for (const b of ['Unzustellbar: Ihre Lieferung verzögert sich', 'Undeliverable: Delay of your order', 'Mail delivery failed: retries exceeded, delay', 'Delivery Status Notification (Failure)', 'Undelivered Mail Returned to Sender', 'Zustellung verzögert: Lieferung fehlgeschlagen', 'Delivery delayed: returned order', 'AW: Ihre Lieferung verzögert sich', 'Info: Zustellung verzögert beim Paketdienst', '', undefined]) {
    assert.equal(nurVerzoegert(b), false, String(b));
  }
});

test('Statuszeile: „Zustellung verzögert“ nur mit dem Kennzeichen der Übersicht, sonst „Mail kam nicht an“', () => {
  const zeile = mehr => ({ adresse: DAEMON, betreff: 'Delivery Status Notification (Delay)', stand: { art: 'neu', am: '2026-12-23T08:05:00Z', wer: null }, letzte: {}, ...mehr });
  assert.equal(status(zeile({ nurVerzoegert: true })), 'niemand kümmert sich · Zustellung verzögert (gemeldet heute 09:05)');
  // Ohne Kennzeichen zaehlt der Betreff der Zeile nicht: er nennt nur eine der Meldungen.
  assert.equal(status(zeile({})), 'niemand kümmert sich · Mail kam nicht an (gemeldet heute 09:05)');
});

/** Meldungen nacheinander vom Mailserver, danach die Zeile der Uebersicht. */
async function zeileNach(betreffe) {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: 'platz-zustellung-01' });
  betreffe.forEach((betreff, i) => s.kundenmail(`d${i}`, `0${8 + i}:00:00`, { adresse: DAEMON, betreff }));
  s.stelle('12:00:00');
  return (await a.uebersicht()).find(z => z.adresse === DAEMON);
}

test('Übersicht: erst „(Delay)“, dann „(Failure)“ zur selben Mail: „Mail kam nicht an“', async () => {
  const z = await zeileNach(['Delivery Status Notification (Delay)', 'Delivery Status Notification (Failure)']);
  assert.equal(z.nurVerzoegert, undefined);
  assert.match(status(z), /Mail kam nicht an/);
  // Andersherum ebenso: eine einzige endgueltige Meldung genuegt.
  assert.equal((await zeileNach(['Delivery Status Notification (Failure)', 'Delivery Status Notification (Delay)'])).nurVerzoegert, undefined);
});

test('Übersicht: nur Verzögerungen: „Zustellung verzögert“; Originalbetreff mit „verzögert“ allein: „Mail kam nicht an“', async () => {
  const nur = await zeileNach(['Delivery Status Notification (Delay)', 'Zustellung verzögert: Angebot Flur']);
  assert.equal(nur.nurVerzoegert, true);
  assert.match(status(nur), /Zustellung verzögert/);
  const original = await zeileNach(['Unzustellbar: Ihre Lieferung verzögert sich']);
  assert.equal(original.nurVerzoegert, undefined);
  assert.match(status(original), /Mail kam nicht an/);
  assert.equal((await zeileNach(['Delivery Status Notification (Failure)'])).nurVerzoegert, undefined, 'Fehlschlag allein');
});
