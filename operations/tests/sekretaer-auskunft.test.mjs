import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { erkenneAuskunft, baueAuskunft, schreibeAuskunft, leseAuskunft, antwortAuskunft, auskunftPfad } from '../lib/sekretaer-auskunft.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { positionKey } from '../lib/auftragsstatus.mjs';

// Alle Daten erfunden.
const JETZT = new Date('2026-12-08T10:00:00Z');
const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'auskunft-'));

const modell = {
  auftraege: [
    {
      id: 'gid://shopify/Order/1', name: '#1268', datum: '2026-12-05T09:00:00Z', bezahlt: 'PAID', offen: true, erfuellt: 'UNFULFILLED',
      checks: {}, positionen: [
        { lineItemId: 'L1', titel: 'Kettelteppich Testlinie nach Maß', farbe: '12 Sand', lieferant: 'A' },
        { lineItemId: 'L2', titel: 'Muster: Testlinie', farbe: '–', lieferant: 'B', istMuster: true },
      ],
    },
    { id: 'gid://shopify/Order/2', name: '#1001', datum: '2026-01-01T09:00:00Z', bezahlt: 'PAID', offen: false, checks: {}, positionen: [] },
    { id: 'gid://shopify/Order/3', name: '#1270', datum: '2026-12-07T09:00:00Z', bezahlt: 'PENDING', offen: true, erfuellt: 'UNFULFILLED', storniert: true, checks: {}, positionen: [{ lineItemId: 'L9', titel: 'Vinyl Test', lieferant: 'A' }] },
  ],
};
const statusAlle = {
  [positionKey('gid://shopify/Order/1', 'L1')]: { status: 'bestellt', bestelltAm: '2026-12-06T08:00:00Z' },
  [positionKey('gid://shopify/Order/1', 'L2')]: { status: 'raus', rausAm: '2026-12-07T15:00:00Z', versanddienst: 'GLS', sendungsnummer: '9999' },
};
const stammdaten = { lieferanten: { A: { name: 'Testgroßhandel', kundennummer: 'K-123' }, B: { name: 'Musterwerk Süd' } } };

test('erkenneAuskunft: Standardfragen eng erkannt, alles mit Zusatzwunsch geht an die KI', () => {
  for (const t of ['#1268', '1268?', 'Was ist mit #1268?', 'was ist denn mit 1268', 'Stand Bestellung 1268', 'Wie weit ist der Auftrag 1268?', 'status 1268']) {
    assert.deepEqual(erkenneAuskunft(t), { art: 'auftrag', nummer: '1268' }, t);
  }
  assert.deepEqual(erkenneAuskunft('Kundennummer bei Testgroßhandel?'), { art: 'kundennummer', lieferant: 'Testgroßhandel' });
  assert.deepEqual(erkenneAuskunft('Welche Kundennummer haben wir bei Lieferant F?'), { art: 'kundennummer', lieferant: 'F' });
  assert.deepEqual(erkenneAuskunft('Kd-Nr. von Lieferant Musterwerk'), { art: 'kundennummer', lieferant: 'Musterwerk' });
  for (const t of ['Was ist mit #1268? Schreib dem Kunden', '1268 ja', '12', 'Was haben wir bei Müller bestellt und was kostet das?', 'B3 ja', '', 'Notiz: 1268 anrufen']) {
    assert.equal(erkenneAuskunft(t), null, t);
  }
});

test('baueAuskunft: Stand je Bestellung ohne Kundennamen, alte Bestellungen weg, Lieferanten mit Kundennummer', () => {
  const a = baueAuskunft({ modell, statusAlle, stammdaten, jetzt: JETZT, datenStand: JETZT });
  assert.deepEqual(Object.keys(a.auftraege).sort(), ['1268', '1270'], '#1001 ist aelter als 120 Tage');
  const b = a.auftraege['1268'];
  assert.equal(b.bezahlt, true);
  assert.equal(b.positionen[0].schritt, 'Bestellt am 06.12.');
  assert.equal(b.positionen[0].lieferant, 'Testgroßhandel');
  assert.equal(b.positionen[1].schritt, 'An Kunden raus am 07.12. (GLS 9999)');
  assert.equal(b.positionen[1].farbe, null, '„–“ ist keine Farbe');
  assert.ok(b.fehlt.includes('Noch nicht versendet'));
  assert.equal(a.auftraege['1270'].stand, 'Storniert');
  assert.deepEqual(a.lieferanten.A, { name: 'Testgroßhandel', kundennummer: 'K-123' });
  assert.ok(!/"kunde"|"name":"(?!#)/.test(JSON.stringify(a.auftraege)), 'kein Kundenfeld, kein Kundenname');
});

test('antwortAuskunft: Bestellstand und Kundennummer sofort; unbekannt, mehrdeutig oder veraltet -> KI', () => {
  const privat = privatOrdner();
  schreibeAuskunft(privat, baueAuskunft({ modell, statusAlle, stammdaten, jetzt: JETZT, datenStand: JETZT }));
  assert.equal((fs.statSync(auskunftPfad(privat)).mode & 0o777).toString(8), '600');
  assert.ok(leseAuskunft(privat));
  const t = antwortAuskunft(privat, 'Was ist mit #1268?', { jetzt: JETZT });
  assert.match(t, /^#1268 vom 05\.12\. · bezahlt · /);
  assert.match(t, /Kettelteppich Testlinie nach Maß, 12 Sand: Bestellt am 06\.12\. \(Testgroßhandel\)/);
  assert.match(t, /Offen: Noch nicht versendet/);
  assert.match(t, /Stand 11:00/);
  assert.equal(antwortAuskunft(privat, 'Kundennummer bei testgrosshandel?', { jetzt: JETZT }), 'Kundennummer bei Testgroßhandel: K-123');
  assert.match(antwortAuskunft(privat, 'Kundennummer bei Musterwerk?', { jetzt: JETZT }), /keine Kundennummer hinterlegt/);
  assert.equal(antwortAuskunft(privat, 'Kundennummer bei Unbekannt?', { jetzt: JETZT }), null);
  assert.equal(antwortAuskunft(privat, '#4711', { jetzt: JETZT }), null, 'unbekannte Nummer: die KI sucht weiter');
  assert.equal(antwortAuskunft(privat, '#1268', { jetzt: new Date(JETZT.getTime() + 20 * 60_000) }), null, 'Auskunft zu alt');
  // Shopify-Export alt (Abgleich steht): kein Bestellstand mehr sofort, die Kundennummer schon.
  schreibeAuskunft(privat, baueAuskunft({ modell, statusAlle, stammdaten, jetzt: JETZT, datenStand: new Date(JETZT.getTime() - 2 * 3_600_000) }));
  assert.equal(antwortAuskunft(privat, '#1268', { jetzt: JETZT }), null, 'Bestelldaten zu alt');
  assert.equal(antwortAuskunft(privat, 'Kundennummer bei testgrosshandel?', { jetzt: JETZT }), 'Kundennummer bei Testgroßhandel: K-123');
  fs.writeFileSync(auskunftPfad(privat), '{kaputt');
  assert.equal(antwortAuskunft(privat, '#1268', { jetzt: JETZT }), null, 'kaputt: KI wie bisher');
});

test('Abholer: „#1268?“ wird sofort beantwortet, unbekannte Nummer geht in die KI-Warteschlange', async () => {
  const privat = privatOrdner();
  schreibeAuskunft(privat, baueAuskunft({ modell, statusAlle, stammdaten, jetzt: JETZT, datenStand: JETZT }));
  const updates = [
    { update_id: 1, message: { message_id: 10, chat: { id: 4711 }, text: 'Was ist mit #1268?' } },
    { update_id: 2, message: { message_id: 20, chat: { id: 4711 }, text: 'Was ist mit #4711?' } },
  ];
  const holen = async (url, opt = {}) => ({ ok: true, status: 200, json: async () => ({ ok: true, result: url.endsWith('/getUpdates') ? updates.filter(u => u.update_id >= JSON.parse(opt.body).offset) : true }) });
  const gesendet = [];
  let gestartet = 0;
  const r = await auszugAbholen({
    privat, iban: 'DE00', holen, senden: async m => { gesendet.push(m.text); }, telegram: { ok: true, token: '1:x', chatId: '4711' },
    jetzt: () => JETZT, bestell: null, fragenStarten: () => { gestartet += 1; }, lernTakt: async () => ({}), neuTakt: async () => ({}), nebentakte: false,
  });
  assert.equal(r.auskunft, 1);
  assert.equal(r.fragen, 1);
  assert.equal(gestartet, 1);
  assert.match(gesendet[0], /^#1268 vom 05\.12\./);
  assert.match(gesendet[1], /Ich schaue nach/);
});

test('baueAuskunft: fertiger Bestellvorschlag je Bestellung ohne Empfaengeradresse; Sofort-Antwort nennt B-Nummer', () => {
  const vorschlaege = [{
    kennung: 'B9', bestellnummer: '#1268', lieferant: 'A', lieferantName: 'Testgroßhandel', hinweise: [], ruht: null,
    optionen: [{ nr: 1, label: 'Abholung für den Kettler', grund: 'Regel', mails: [{ an: 'jemand@lieferant.example', betreff: 'Bestellung #1268', text: '1. ART_010\n   2,23 lfm volle Breite (400 × 223 cm), nur zuschneiden' }] }],
  }, { kennung: 'B10', bestellnummer: '#1270', optionen: [] }];
  const a = baueAuskunft({ modell, statusAlle, stammdaten, jetzt: JETZT, datenStand: JETZT, vorschlaege });
  const v = a.auftraege['1268'].bestellvorschlaege;
  assert.equal(v.length, 1);
  assert.equal(v[0].kennung, 'B9');
  assert.match(v[0].optionen[0].mails[0].text, /2,23 lfm volle Breite/);
  assert.ok(!JSON.stringify(a).includes('jemand@lieferant.example'), 'keine Empfaengeradresse');
  assert.deepEqual(a.auftraege['1270'].bestellvorschlaege, [], 'storniert: kein Vorschlag');
  const privat = privatOrdner();
  schreibeAuskunft(privat, a);
  assert.match(antwortAuskunft(privat, '#1268', { jetzt: JETZT }), /Bestellvorschlag B9 \(Testgroßhandel\) liegt bereit – mit „B9 ja“ bestelle ich\./);
});
