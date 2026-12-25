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

// Pruefung PR 3564, Runde 2: diese Fehlschlag-Woerter fehlten; je Wort oder Wortgruppe ein Test, jeweils hinter
// einer deutschen und einer englischen Verzoegerungsmeldung. Nur erfundene Betreffe.
const FEHLSCHLAG_FAELLE = {
  'rejected': ['rejected by remote server', 'REJECTED'],
  'refused': ['connection refused'],
  'bounced': ['message bounced', 'bounce'],
  'blocked': ['blocked by recipient policy'],
  'expired': ['message expired'],
  'timed out / timeout': ['connection timed out', 'timeout after 5 days', 'time out'],
  'gave up': ['server gave up'],
  'dropped': ['message dropped'],
  'not delivered': ['not delivered', 'has not been delivered'],
  'cannot be delivered / could not deliver / unable to deliver': ['cannot be delivered', 'could not deliver to recipient', 'unable to deliver', "can't be delivered", "couldn't deliver"],
  'no longer being retried': ['no longer being retried'],
  'permanent error': ['permanent error 550', 'permanent failure'],
  'user unknown': ['user unknown', 'recipient unknown', 'mailbox unknown', 'unknown user'],
  'abgelehnt': ['vom Empfänger abgelehnt'],
  'abgebrochen': ['Zustellung abgebrochen'],
  'aufgegeben': ['Server hat aufgegeben'],
  'gescheitert': ['Zustellung gescheitert'],
  'nicht zustellbar': ['nicht zustellbar'],
  'nicht möglich / moeglich': ['Zustellung nicht möglich', 'Zustellung nicht moeglich'],
  'zurückgesandt / zurueckgesandt': ['an Absender zurückgesandt', 'an Absender zurueckgesandt'],
  'Empfänger / Empfaenger unbekannt': ['Empfänger unbekannt', 'EMPFAENGER UNBEKANNT'],
};
for (const [wort, teile] of Object.entries(FEHLSCHLAG_FAELLE)) {
  test(`Betreff: Verzögerungsmeldung mit „${wort}“ heißt „Mail kam nicht an“`, () => {
    for (const teil of teile) {
      for (const b of [`Zustellung verzögert: ${teil}`, `Delivery delayed: ${teil}`, `Delayed Mail (${teil})`]) {
        assert.equal(nurVerzoegert(b), false, b);
      }
    }
  });
}

test('Betreff: reine Verzögerungen bleiben „verzögert“ trotz ähnlicher Wörter', () => {
  for (const b of ['Delayed Mail (still being retried)', 'Delivery delayed: will be retried', 'Warning: could not send message for past 4 hours', 'Zustellung verzögert: Angebot Treppe', 'Delivery delayed: Outdoor-Teppich', 'Zustellung verzögert: Rechnung Dezember']) {
    assert.equal(nurVerzoegert(b), true, b);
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
