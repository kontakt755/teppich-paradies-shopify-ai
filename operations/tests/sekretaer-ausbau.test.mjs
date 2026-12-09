import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { merkeVerlauf, leseVerlauf, verlaufFuerFrage, nachGesendet, merkeZugestellt, gesendetSeit, alterVerlaufWeg, auswertung, verlaufDir } from '../lib/sekretaer-verlauf.mjs';
import { erkenneKurz, merkeAngebot, loeseKurz, angebotPfad, merkeStoerung, ungestoert, kurzGesund, merkePing, pingFrisch } from '../lib/sekretaer-kurzantwort.mjs';
import { legeVorschlagAn, entscheidungenDir } from '../lib/sekretaer-mail.mjs';
import { leseTelegram, sendeTelegram } from '../lib/sekretaer.mjs';
import { merkeNachliefern, nachliefernTakt, offeneNachlieferungen } from '../lib/sekretaer-nachliefern.mjs';
import { erkenneAuskunft, antwortAuskunft, zeigeBefehl, schreibeAuskunft } from '../lib/sekretaer-auskunft.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { main as antwortMain } from '../scripts/sekretaer-antwort.mjs';
import { frageEinreihen } from '../lib/sekretaer-fragen.mjs';

// Alle Daten erfunden.
const JETZT = new Date('2026-12-09T10:00:00Z');
const vor = min => new Date(JETZT.getTime() - min * 60_000);
const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ausbau-'));
// eslint-disable-next-line no-unused-vars
const MAIL_VORSCHAU = 'Mail-Vorschlag M3 an Herr Test\nBetreff: Re: Ware\n\nGuten Tag …\n\nSenden: Knopf oder „M3 ja“ · Ändern: einfach sagen, was anders soll · Verwerfen: „M3 nein“';
const BESTELL_VORSCHAU = 'B9 · Option 1 – so würde die Mail aussehen (Kundendaten ausgeblendet, es wurde nichts gesendet):\n\nAn: x\n\nZum Bestellen: „B9 ja“.';

test('Verlauf: schreiben, lesen, privat (600/700), nie ein Fehler', () => {
  const privat = privatOrdner();
  assert.equal(merkeVerlauf(privat, { richtung: 'ein', art: 'frage', text: 'Was ist mit 1292?', jetzt: vor(10) }), true);
  assert.equal(merkeVerlauf(privat, { richtung: 'aus', art: 'ki', text: 'Antwort A', jetzt: vor(9) }), true);
  assert.equal(merkeVerlauf(privat, { richtung: 'quer', text: 'x', jetzt: JETZT }), false);
  assert.equal(merkeVerlauf(privat, { richtung: 'ein', text: '   ', jetzt: JETZT }), false);
  const p2 = privatOrdner();
  assert.equal(merkeVerlauf(p2, { richtung: 'aus', text: 'kunde@example.org', jetzt: JETZT }), true, 'ganz geschwärzt zählt trotzdem');
  assert.equal(gesendetSeit(p2, vor(1), JETZT), 1);
  assert.equal(merkeVerlauf('/dev/null/geht-nicht', { richtung: 'ein', text: 'x', jetzt: JETZT }), false);
  const liste = leseVerlauf(privat, { seit: vor(60), bis: JETZT });
  assert.deepEqual(liste.map(e => [e.richtung, e.art, e.text]), [['ein', 'frage', 'Was ist mit 1292?'], ['aus', 'ki', 'Antwort A']]);
  const datei = path.join(verlaufDir(privat), '2026-12-09.jsonl');
  assert.equal(fs.statSync(datei).mode & 0o777, 0o600);
  assert.equal(fs.statSync(verlaufDir(privat)).mode & 0o777, 0o700);
  fs.appendFileSync(datei, 'kaputt{\n');
  assert.equal(leseVerlauf(privat, { seit: vor(60), bis: JETZT }).length, 2);
});

test('Verlauf für die KI: letzte Wechsel vor der Frage, ohne die Frage selbst, gekürzt, über Mitternacht', () => {
  const privat = privatOrdner();
  merkeVerlauf(privat, { richtung: 'ein', art: 'frage', text: 'alt', jetzt: new Date('2026-12-08T23:50:00Z') });
  merkeVerlauf(privat, { richtung: 'aus', art: 'ki', text: 'x'.repeat(900), jetzt: new Date('2026-12-08T23:51:00Z') });
  const frage = { zeit: '2026-12-09T00:05:00.000Z', text: 'Prüfe nochmal' };
  merkeVerlauf(privat, { richtung: 'ein', art: 'frage', text: 'Prüfe  nochmal', jetzt: new Date('2026-12-09T00:05:01Z') });
  merkeVerlauf(privat, { richtung: 'aus', art: 'abholer', text: 'Ich schaue nach …', jetzt: new Date('2026-12-09T00:05:02Z') });
  const v = verlaufFuerFrage(privat, frage);
  assert.deepEqual(v.map(e => e.von), ['inhaber', 'sekretaer']);
  assert.equal(v[0].text, 'alt');
  assert.equal(v[1].text.length, 500);
  assert.deepEqual(verlaufFuerFrage(privat, { zeit: 'kaputt', text: 'x' }), []);
});

test('Verlauf: alte Tage weg, Auswertung zählt Wege, Wiederholungen und Nachfassen', () => {
  const privat = privatOrdner();
  merkeVerlauf(privat, { richtung: 'ein', art: 'frage', text: 'uralt', jetzt: new Date('2026-09-01T10:00:00Z') });
  for (const [min, art, text] of [[300, 'frage', 'Räum auf'], [200, 'frage', 'räum auf!'], [190, 'frage', 'Prüfe nochmal 1292'], [100, 'auskunft', '#1292'], [50, 'frage', 'Sende du es']]) merkeVerlauf(privat, { richtung: 'ein', art, text, jetzt: vor(min) });
  merkeVerlauf(privat, { richtung: 'aus', art: 'ki', text: 'ok', jetzt: vor(40) });
  assert.equal(alterVerlaufWeg(privat, JETZT), 1);
  const a = auswertung(privat, { tage: 7, jetzt: JETZT });
  assert.equal(a.eingehend, 5);
  assert.equal(a.ausgehend, 1);
  assert.deepEqual(a.jeArt, { frage: 4, auskunft: 1 });
  assert.deepEqual(a.wiederholt.map(w => w.n), [2]);
  assert.equal(a.nachgefasst.length, 1);
  assert.equal(a.nachgefasst[0].dann, 'Prüfe nochmal 1292');
});

test('Kurzantwort: nur ganze kurze Nachricht, nie mit Zusatz oder Frage', () => {
  for (const t of ['ja', 'Ja!', 'ja bitte', 'jawohl']) assert.deepEqual(erkenneKurz(t), { antwort: 'ja', nur: null }, t);
  for (const t of ['Sende du es', 'senden', 'ja senden', 'schick ab', 'Sende es bitte']) assert.deepEqual(erkenneKurz(t), { antwort: 'ja', nur: 'mail' }, t);
  for (const t of ['bestell', 'Bestellen', 'ja bestellen', 'bestell du es']) assert.deepEqual(erkenneKurz(t), { antwort: 'ja', nur: 'bestellung' }, t);
  for (const t of ['nein', 'verwerfen', 'nicht senden']) assert.deepEqual(erkenneKurz(t), { antwort: 'nein', nur: 'mail' }, t);
  // „ok“ und „passt“ sind Quittungen, keine Freigabe.
  for (const t of ['ok', 'passt', 'ja?', 'ja aber kürzer', 'sende Herrn Test die Nachricht', 'ja und schreib dem Kunden', 'nicht bestellen', '', 'vielleicht', 'ja '.repeat(30)]) assert.equal(erkenneKurz(t), null, t);
});

test('Kurzantwort: Bezug nur aus dem festen Vermerk – frisch, nach der Vorschau geschrieben, genau ihre Teile gesendet, einmal gültig', () => {
  const privat = privatOrdner();
  const seit = (s, o) => gesendetSeit(privat, s, JETZT, o);
  const G = { gesund: true };
  const frag = (t, o = {}) => loeseKurz(privat, t, { jetzt: JETZT, gesendetSeit: seit, gesund: true, ...o });
  // Vorschau M3: Senden begann vor 5 Minuten, eine Nachricht.
  const zeige = (a = { art: 'mail', nr: 3, id: 'abcd1234' }, min = 5) => { nachGesendet(privat, { text: 'Vorschau', jetzt: vor(min) }); return merkeAngebot(privat, { ...a, start: vor(min), teile: 1 }, vor(min), G); };
  assert.equal(frag('ja'), null, 'ohne Vermerk');
  assert.equal(merkeAngebot(privat, { art: 'mail', nr: 3, id: 'kaputt' }, vor(5), G), false);
  assert.equal(merkeAngebot(privat, { art: 'mail', nr: 3, id: 'abcd1234' }, vor(5)), false, 'Dashboard steht (keine Auskunft): kein Vermerk');
  assert.equal(merkeAngebot(privat, { art: 'bestellung', nr: 9, befehl: 'B9 ja' }, vor(5), G), false, 'Bestellung ohne Fassung');
  assert.equal(merkeAngebot(privat, { art: 'bestellung', nr: 9, befehl: 'B7 ja', stand: 's' }, vor(5), G), false, 'Befehl muss zur Nummer passen');
  assert.equal(zeige(), true);
  assert.equal(fs.statSync(angebotPfad(privat)).mode & 0o777, 0o600);
  assert.equal(frag('bestell'), null, 'bestellen passt nicht zu einer Mail');
  assert.equal(frag('ja', { geschrieben: vor(6) }), null, 'vor der Vorschau geschrieben');
  assert.equal(frag('ja', { geschrieben: vor(5) }), null, 'in derselben Sekunde');
  assert.match(frag('ja', { istAntwort: true }).text, /nicht ausgeführt: Bei „Antworten“.*Meinst du M3\? Dann bitte „M3 ja“\./, 'Telegram-Antworten: nie, aber mit Hinweis');
  assert.equal(loeseKurz(privat, 'ja', { jetzt: JETZT, gesund: true }), null, 'ohne Zählung aus dem Verlauf: nie');
  assert.equal(loeseKurz(privat, 'ja', { jetzt: JETZT, gesendetSeit: seit }).art, 'hinweis', 'Dashboard steht: nie');
  assert.match(loeseKurz(privat, 'ja', { jetzt: new Date(JETZT.getTime() + 20 * 60_000), gesendetSeit: seit, gesund: true }).text, /älter als 10 Minuten/, 'zu alt: Hinweis');
  assert.equal(loeseKurz(privat, 'ja', { jetzt: new Date(JETZT.getTime() + 90 * 60_000), gesendetSeit: seit, gesund: true }), null, 'viel zu alt: KI');
  assert.deepEqual(frag('Sende du es'), { art: 'mail', nr: 3, id: 'abcd1234', aktion: 'ja', kennung: 'M3' });
  assert.equal(frag('ja'), null, 'der Vermerk gilt nur einmal');
  // Eine weitere gesendete Nachricht – auch wenn der Vermerk danach (wieder) gesetzt wird – macht ihn ungültig.
  const p2 = privatOrdner();
  nachGesendet(p2, { text: 'Vorschau', jetzt: vor(5) });
  nachGesendet(p2, { text: 'Bericht eines anderen Prozesses', jetzt: vor(5) });
  merkeAngebot(p2, { art: 'mail', nr: 3, id: 'abcd1234', start: vor(5), teile: 1 }, vor(5), G);
  assert.match(loeseKurz(p2, 'ja', { jetzt: JETZT, gesund: true, gesendetSeit: (s, o) => gesendetSeit(p2, s, JETZT, o) }).text, /kam eine andere Nachricht von mir dazwischen\. Meinst du M3\? Dann bitte „M3 ja“/, 'fremde Nachricht zwischen Senden und Vermerken');
  // Fehlt der Verlaufseintrag der Vorschau (Schreibfehler), gilt sie auch nicht.
  const p3 = privatOrdner();
  merkeAngebot(p3, { art: 'mail', nr: 3, id: 'abcd1234', start: vor(5), teile: 1 }, vor(5), G);
  assert.equal(loeseKurz(p3, 'ja', { jetzt: JETZT, gesund: true, gesendetSeit: (s, o) => gesendetSeit(p3, s, JETZT, o) }).art, 'hinweis');
  // Nein und Bestellung.
  const p4 = privatOrdner();
  const f4 = (t) => loeseKurz(p4, t, { jetzt: JETZT, gesund: true, gesendetSeit: (s, o) => gesendetSeit(p4, s, JETZT, o) });
  nachGesendet(p4, { text: 'Vorschau Teil 1', jetzt: vor(3) });
  nachGesendet(p4, { text: 'Vorschau Teil 2', jetzt: vor(3) });
  merkeAngebot(p4, { art: 'bestellung', nr: 9, befehl: 'B9 2', stand: 'fp-1', start: vor(3), teile: 2 }, vor(3), G);
  assert.equal(f4('sende du es'), null, 'senden passt nicht zu einer Bestellung');
  assert.equal(f4('nein'), null, 'Nein gibt es nur für Mails');
  assert.deepEqual(f4('bestell'), { art: 'bestellung', nr: 9, befehl: 'B9 2', option: 2, stand: 'fp-1', kennung: 'B9' });
});

test('Kurzantwort: Störung sperrt 30 Minuten; eine kurz VOR der Vorschau gestartete Sendung zählt mit', () => {
  const privat = privatOrdner();
  assert.equal(ungestoert(privat, JETZT), true);
  assert.equal(kurzGesund(privat, JETZT), false, 'ohne Auskunft lebt das Dashboard nicht');
  schreibeAuskunft(privat, auskunft(JETZT));
  assert.equal(kurzGesund(privat, JETZT), true);
  merkeStoerung(privat, vor(10));
  assert.equal(kurzGesund(privat, JETZT), false);
  assert.equal(merkeAngebot(privat, { art: 'mail', nr: 3, id: 'abcd1234' }, JETZT), false);
  assert.equal(ungestoert(privat, new Date(JETZT.getTime() + 21 * 60_000)), true);
  // Herzschlag eingerichtet: ohne frischen Ping keine Kurzantwort.
  const ph = privatOrdner();
  schreibeAuskunft(ph, auskunft(JETZT));
  fs.writeFileSync(path.join(ph, 'sekretaer', 'herzschlag-zugang.json'), '{}');
  assert.equal(pingFrisch(ph, JETZT), false);
  assert.equal(kurzGesund(ph, JETZT), false);
  merkePing(ph, vor(6));
  assert.equal(kurzGesund(ph, JETZT), true);
  assert.equal(kurzGesund(ph, new Date(JETZT.getTime() + 10 * 60_000)), false, 'Ping 16 Minuten alt');
  // Unklare Sendung (nie bestätigt) 5 Minuten vor der Vorschau: zählt weiter mit.
  const pu = privatOrdner();
  nachGesendet(pu, { text: 'unklar', jetzt: vor(10) });
  const eig = nachGesendet(pu, { text: 'Vorschau', jetzt: vor(5) });
  merkeZugestellt(pu, eig, vor(5));
  merkeAngebot(pu, { art: 'mail', nr: 3, id: 'abcd1234', start: vor(5), teile: 1 }, vor(5), { gesund: true });
  assert.equal(loeseKurz(pu, 'ja', { jetzt: JETZT, gesund: true, gesendetSeit: (s, o) => gesendetSeit(pu, s, JETZT, o) }).art, 'hinweis');
  // Sendung 10 Sekunden vor Beginn der Vorschau: könnte nach ihr angekommen sein -> Hinweis statt Freigabe.
  const p2 = privatOrdner();
  nachGesendet(p2, { text: 'Erinnerung', jetzt: new Date(vor(5).getTime() - 10_000) });
  nachGesendet(p2, { text: 'Vorschau', jetzt: vor(5) });
  merkeAngebot(p2, { art: 'mail', nr: 3, id: 'abcd1234', start: vor(5), teile: 1 }, vor(5), { gesund: true });
  assert.equal(loeseKurz(p2, 'ja', { jetzt: JETZT, gesund: true, gesendetSeit: (s, o) => gesendetSeit(p2, s, JETZT, o) }).art, 'hinweis');
  // War die frühere Sendung vor Beginn der Vorschau schon bestätigt („Ich schaue nach …“), zählt sie nicht.
  const p3 = privatOrdner();
  const frueh = nachGesendet(p3, { text: 'Ich schaue nach …', jetzt: new Date(vor(5).getTime() - 10_000) });
  merkeZugestellt(p3, frueh, new Date(vor(5).getTime() - 9_000));
  const eigen = nachGesendet(p3, { text: 'Vorschau', jetzt: vor(5) });
  merkeZugestellt(p3, eigen, vor(5));
  merkeAngebot(p3, { art: 'mail', nr: 3, id: 'abcd1234', start: vor(5), teile: 1 }, vor(5), { gesund: true });
  assert.equal(loeseKurz(p3, 'ja', { jetzt: JETZT, gesund: true, gesendetSeit: (s, o) => gesendetSeit(p3, s, JETZT, o) }).art, 'mail');
  assert.equal(leseVerlauf(p3, { seit: vor(10), bis: JETZT }).length, 2, 'Bestätigungen erscheinen nicht im Verlauf');
});

test('sendeTelegram: schreibt für jeden Prozess den Verlauf und löscht den Kurz-Vermerk – nur für den Chat aus telegram.json', async () => {
  const privat = privatOrdner();
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'telegram.json'), JSON.stringify({ token: 'tok-verlauf-test', chatId: 4711 }), { mode: 0o600 });
  const t = leseTelegram(privat);
  assert.equal(t.ok, true);
  merkeAngebot(privat, { art: 'mail', nr: 3, id: 'abcd1234' }, new Date(), { gesund: true });
  const holen = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
  await sendeTelegram({ token: t.token, chatId: 999, text: 'fremder Chat' }, { holen });
  assert.equal(gesendetSeit(privat, Date.now() - 60_000), 0, 'anderer Chat: nichts');
  await sendeTelegram({ token: t.token, chatId: t.chatId, text: 'Bericht 8 Uhr, Musterstraße 12' }, { holen });
  assert.equal(gesendetSeit(privat, Date.now() - 60_000), 1);
  // Fehlschlag: Eintrag steht schon (vor dem Senden geschrieben), dazu der Vermerk „fehlgeschlagen“.
  await assert.rejects(sendeTelegram({ token: t.token, chatId: t.chatId, text: 'kommt nicht an' }, { holen: async () => { throw new Error('netz'); } }));
  assert.equal(gesendetSeit(privat, Date.now() - 60_000), 3);
  const v = leseVerlauf(privat, { seit: Date.now() - 60_000, bis: new Date() });
  assert.deepEqual(v.map(e => [e.richtung, e.text])[0], ['aus', 'Bericht 8 Uhr, [Anschrift]']);
});

const auskunft = (jetzt = JETZT) => ({
  version: 1, stand: jetzt.toISOString(), datenStand: jetzt.toISOString(),
  lieferanten: { A: { name: 'Testgroßhandel', kundennummer: 'K-1' }, B: { name: 'Musterwerk Süd', kundennummer: null } },
  auftraege: {
    1290: { name: '#1290', datum: '2026-12-07T09:00:00Z', storniert: false, bezahlt: true, termin: '2026-12-11', stand: 'Bestellt (0 von 1 erledigt)', fehlt: ['Noch nicht versendet'],
      positionen: [{ titel: 'Teppichboden Test', farbe: '12 Sand', lieferant: 'Testgroßhandel', muster: false, eigenleistung: false, schritt: 'Bestellt am 08.12.', luecke: null }], bestellvorschlaege: [] },
    1291: { name: '#1291', datum: '2026-12-08T09:00:00Z', storniert: false, bezahlt: true, termin: null, stand: 'Offen', fehlt: ['Noch nicht bestellt'],
      positionen: [{ titel: 'Muster: Test', farbe: null, lieferant: 'Musterwerk Süd', muster: true, eigenleistung: false, schritt: 'noch nicht bestellt', luecke: null }], bestellvorschlaege: [] },
    1292: { name: '#1292', datum: '2026-12-09T08:00:00Z', storniert: false, bezahlt: false, termin: null, stand: 'Offen', fehlt: ['Noch nicht bestellt'],
      positionen: [{ titel: 'Kettelteppich Test', farbe: null, lieferant: 'Testgroßhandel', muster: false, eigenleistung: false, schritt: 'noch nicht bestellt', luecke: null }],
      bestellvorschlaege: [{ kennung: 'B9', lieferant: 'Testgroßhandel', ruht: false, hinweise: [], optionen: [{ nr: 1, label: 'x', mails: [{ betreff: 'b', text: 't' }] }] }] },
    1280: { name: '#1280', datum: '2026-12-01T08:00:00Z', storniert: false, bezahlt: true, termin: '2026-12-01', stand: 'Erledigt', fehlt: [], positionen: [{ titel: 'Alt', farbe: null, lieferant: 'Testgroßhandel', muster: false, eigenleistung: false, schritt: 'Erledigt am 03.12.', luecke: null }], bestellvorschlaege: [] },
    1285: { name: '#1285', datum: '2026-12-05T08:00:00Z', storniert: true, bezahlt: false, termin: null, stand: 'Storniert', fehlt: [], positionen: [], bestellvorschlaege: [] },
  },
});

test('Sofort-Übersichten: erkannt werden nur ganze Standardfragen', () => {
  assert.deepEqual(erkenneAuskunft('Was ist offen?'), { art: 'offen' });
  assert.deepEqual(erkenneAuskunft('was ist noch offen bei Testgroßhandel'), { art: 'offen', lieferant: 'Testgroßhandel' });
  assert.deepEqual(erkenneAuskunft('Offene Muster'), { art: 'offenMuster' });
  assert.equal(erkenneAuskunft('Was haben wir noch bestellt zu Abholung bei Testgroßhandel'), null, 'Warenweg kennt nur die KI');
  assert.deepEqual(erkenneAuskunft('Was haben wir noch bestellt bei Testgroßhandel'), { art: 'bestellt', lieferant: 'Testgroßhandel' });
  assert.deepEqual(erkenneAuskunft('Was haben wir noch bei Lieferant Testgroßhandel bestellt?'), { art: 'bestellt', lieferant: 'Testgroßhandel' });
  assert.deepEqual(erkenneAuskunft('Was kommt noch?'), { art: 'bestellt' });
  assert.deepEqual(erkenneAuskunft('Schau letzte Bestellungen'), { art: 'neu' });
  assert.deepEqual(erkenneAuskunft('Bestellvorschläge'), { art: 'vorschlaege' });
  assert.deepEqual(erkenneAuskunft('Welche Termine stehen an?'), { art: 'termine' });
  for (const t of ['Was haben wir bei Testgroßhandel zur Abholung bestellt?', 'Was kommt noch direkt zum Kunden?', 'Was steht heute an?', 'Was fehlt noch?', 'Was ist reingekommen?', 'Vorschläge', 'Was kommt heute an?', 'Welche Termine stehen diese Woche an?', 'Räume auf und schau letzte Bestellungen', 'Was ist offen und was kostet das', 'Was ist mit dem offenen Angebot von Kunde Test passiert?']) assert.equal(erkenneAuskunft(t), null, t);
});

test('Sofort-Übersichten: Inhalt aus der Auskunft, ohne Storniertes, Muster getrennt', () => {
  const a = auskunft();
  const frag = t => antwortAuskunft('/nirgends', t, { jetzt: JETZT, auskunft: a });
  const offen = frag('Was ist offen?');
  assert.match(offen, /^2 offene Warenbestellungen:/);
  assert.match(offen, /#1292 .*B9 bereit/);
  assert.match(offen, /#1290/);
  assert.doesNotMatch(offen, /#1291|#1280|#1285/);
  assert.match(offen, /Dazu 1 offene Musterbestellungen/);
  assert.match(frag('offene Muster'), /^1 offene Musterbestellungen:\n#1291/);
  const bestellt = frag('Was haben wir noch bestellt bei Testgroßhandel?');
  assert.match(bestellt, /Testgroßhandel:\n– #1290 Teppichboden Test, 12 Sand \(bestellt am 08\.12\.\)/);
  assert.doesNotMatch(bestellt, /#1292/);
  assert.match(frag('was kommt noch von Musterwerk'), /^Nichts Bestelltes offen bei Musterwerk/);
  assert.equal(frag('Was ist bestellt bei Müller?'), null, 'kein Lieferant: an die KI');
  assert.match(frag('Neue Bestellungen'), /^Die neuesten Bestellungen:\n#1292 .*noch nicht bezahlt.*B9 bereit\n#1291 .*Muster/);
  assert.match(frag('Bestellvorschläge'), /^1 Bestellvorschläge bereit:\nB9 – #1292, Testgroßhandel\n„B… mail“/);
  assert.match(frag('Termine'), /11\.12\.2026 – #1290/);
  assert.doesNotMatch(frag('Termine'), /#1280/);
  // Veraltete Daten: lieber die KI.
  assert.equal(antwortAuskunft('/nirgends', 'Was ist offen?', { jetzt: new Date(JETZT.getTime() + 3 * 3_600_000), auskunft: a }), null);
});

test('Zeigen: „Zeig den Entwurf für 1292“ wird „B9 mail“ – nur bei genau einem aktiven Vorschlag und frischen Daten', () => {
  const a = auskunft();
  const z = t => zeigeBefehl('/nirgends', t, { jetzt: JETZT, auskunft: a });
  for (const t of ['Zeig mir B9', 'zeig b 9', 'Zeige mir jetzt den Entwurf für 1292', 'Zeig den Entwurf für die Bestellung #1292', 'zeig mir die Bestellmail zu 1292 nochmal', 'Zeig 1292']) assert.equal(z(t), 'B9 mail', t);
  assert.equal(z('Zeig mir den Entwurf für 1290'), null, 'kein Vorschlag: KI merkt zum Nachliefern vor');
  assert.equal(z('Zeig mir 1292 und bestell es'), null);
  assert.equal(z('Zeig mir die Meldung'), null);
  assert.equal(zeigeBefehl('/nirgends', 'Zeig 1292', { jetzt: new Date(JETZT.getTime() + 3 * 3_600_000), auskunft: a }), null, 'veraltet');
});

test('Nachliefern: vormerken, melden sobald der Vorschlag da ist, nach 24 Stunden absagen, nie doppelt', async () => {
  const privat = privatOrdner();
  assert.deepEqual(merkeNachliefern(privat, { nummer: '#1290', jetzt: JETZT }), { neu: true });
  assert.deepEqual(merkeNachliefern(privat, { nummer: '1290', jetzt: JETZT }), { neu: false });
  assert.throws(() => merkeNachliefern(privat, { nummer: 'abc', jetzt: JETZT }));
  merkeNachliefern(privat, { nummer: '1292', jetzt: JETZT });
  const gesendet = [];
  const senden = async t => { gesendet.push(t); };
  let r = await nachliefernTakt({ privat, jetzt: JETZT, senden, auskunft: auskunft() });
  assert.deepEqual(r, { gemeldet: 1, abgesagt: 0 });
  assert.match(gesendet[0], /Nachgeliefert: Bestellvorschlag B9 \(Testgroßhandel\) für #1292 .*„B9 mail“.*„B9 ja“/);
  assert.deepEqual(offeneNachlieferungen(privat).map(e => e.nummer), ['1290']);
  r = await nachliefernTakt({ privat, jetzt: JETZT, senden, auskunft: auskunft() });
  assert.deepEqual(r, { gemeldet: 0, abgesagt: 0 });
  // Datenquelle steht: nach 25 Stunden noch warten, nie „es gibt keinen“ behaupten.
  const spaeter = new Date(JETZT.getTime() + 25 * 3_600_000);
  r = await nachliefernTakt({ privat, jetzt: spaeter, senden, auskunft: auskunft() });
  assert.deepEqual(r, { gemeldet: 0, abgesagt: 0 });
  // Telegram-Fehler: der Eintrag bleibt für den nächsten Takt.
  await assert.rejects(nachliefernTakt({ privat, jetzt: spaeter, senden: async () => { throw new Error('Telegram nicht erreichbar'); }, auskunft: auskunft(spaeter) }));
  assert.deepEqual(offeneNachlieferungen(privat).map(e => e.nummer), ['1290']);
  r = await nachliefernTakt({ privat, jetzt: spaeter, senden, auskunft: auskunft(spaeter) });
  assert.deepEqual(r, { gemeldet: 0, abgesagt: 1 });
  assert.match(gesendet[1], /Zu #1290 gibt es nach 24 Stunden noch keinen Bestellvorschlag/);
  assert.deepEqual(offeneNachlieferungen(privat), []);
  assert.equal(gesendet.length, 2);
  // Mit Vorschau: Mailtext gleich mitsenden, Fassung als gezeigt melden, Kurz-Vermerk setzen.
  merkeNachliefern(privat, { nummer: '1292', jetzt: JETZT });
  const spur = [];
  r = await nachliefernTakt({ privat, jetzt: JETZT, senden, auskunft: auskunft(), zeigen: k => ({ text: `${k} · Option 1 – so würde die Mail aussehen`, gezeigt: () => spur.push('gezeigt'), angebot: start => spur.push(start instanceof Date) }) });
  assert.match(gesendet[2], /^Nachgeliefert: Der Bestellvorschlag für #1292 ist da\.\n\nB9 · Option 1/);
  assert.deepEqual(spur, ['gezeigt', true]);
});

// --- Abholer und Antwortskript -----------------------------------------------------------------------------

const telegram = { ok: true, token: 'T', chatId: 7 };
function abholer(privat, texte, extra = {}) {
  const gesendet = [];
  const updates = texte.map((t, i) => ({ update_id: 100 + i, message: { message_id: 500 + i, chat: { id: 7 }, text: t } }));
  const holen = async (url) => ({ ok: true, status: 200, json: async () => ({ ok: true, result: String(url).endsWith('/getUpdates') ? updates : true }) });
  return auszugAbholen({ privat, iban: 'DE00', holen, telegram, jetzt: () => JETZT, bestell: null, nebentakte: false, senden: async (p) => { gesendet.push(p.text); }, ...extra }).then(r => ({ r, gesendet }));
}

test('Abholer: schreibt beide Richtungen in den Verlauf, freie Frage als „frage“', async () => {
  const privat = privatOrdner();
  const { r, gesendet } = await abholer(privat, ['Hat der Kunde von 1292 schon geantwortet?']);
  assert.equal(r.fragen, 1);
  assert.deepEqual(gesendet, ['Ich schaue nach …']);
  const v = leseVerlauf(privat, { seit: vor(5), bis: JETZT });
  assert.deepEqual(v.map(e => [e.richtung, e.art]).sort(), [['aus', 'abholer'], ['ein', 'frage']]);
  // Die KI bekommt den Verlauf mit der nächsten Frage.
  merkeVerlauf(privat, { richtung: 'aus', art: 'ki', text: 'Noch keine Antwort.', jetzt: JETZT });
  frageEinreihen(privat, { text: 'und jetzt?', nachricht: 900, jetzt: new Date(JETZT.getTime() + 60_000) });
  const aus = [];
  assert.equal(await antwortMain(['offen'], { privat, aus: s => aus.push(s) }), 0);
  const offen = JSON.parse(aus[0]);
  const neu = offen.find(f => f.text === 'und jetzt?');
  assert.deepEqual(neu.verlauf.map(e => e.von), ['inhaber', 'sekretaer', 'sekretaer']);
  assert.equal(neu.verlauf[0].text, 'Hat der Kunde von 1292 schon geantwortet?');
});

test('Abholer: „Sende du es“ nach „M1“ (Vorschau) legt die Freigabe genau dieser Fassung ab – ohne Vorschau geht es an die KI', async () => {
  let e = await abholer(privatOrdner(), ['Sende du es']);
  assert.equal(e.r.fragen, 1, 'ohne Bezug: freie Frage');
  assert.equal(e.r.kurz, undefined);
  const privat = privatOrdner();
  const v = legeVorschlagAn(privat, { an: 'kunde@example.org', anzeige: 'Herr Test', quelle: 'bestellung', ziel: 'bestellung:1290', betreff: 'Ihre Bestellung', text: 'Guten Tag,\n\ndie Ware ist da.\n\nMit freundlichen Grüßen\nTeppich Paradies' }, { jetzt: vor(30) });
  schreibeAuskunft(privat, auskunft(JETZT)); // Dashboard lebt
  // 1. Lauf: „M1“ zeigt die Vorschau (Sendezeit = JETZT). 2. Lauf: „Sende du es“, eine Minute später geschrieben.
  e = await abholer(privat, [v.kennung]);
  assert.match(e.gesendet[0], /^Mail-Vorschlag M1 an Herr Test/);
  const spaeter = new Date(JETZT.getTime() + 60_000);
  e = await abholer(privat, ['Sende du es'], { jetzt: () => spaeter });
  assert.equal(e.r.kurz, 1);
  assert.equal(e.r.mails, 1);
  assert.equal(e.r.fragen, undefined);
  assert.match(e.gesendet[0], /^Verstanden als „M1 ja“\./);
  const abgelegt = fs.readdirSync(entscheidungenDir(privat)).map(n => JSON.parse(fs.readFileSync(path.join(entscheidungenDir(privat), n), 'utf8')));
  assert.equal(abgelegt.length, 1);
  assert.equal(abgelegt[0].aktion, 'ja');
  assert.equal(abgelegt[0].vorschlagId, v.id);
  // Ein zweites „ja“ gilt nicht noch einmal.
  e = await abholer(privat, ['ja'], { jetzt: () => new Date(spaeter.getTime() + 30_000) });
  assert.equal(e.r.kurz, undefined);
  // Kam nach einer Vorschau etwas dazwischen, sagt der Abholer sofort, wie es geht - ohne KI, ohne Entscheidung.
  const p2 = privatOrdner();
  schreibeAuskunft(p2, auskunft(JETZT));
  const v2 = legeVorschlagAn(p2, { an: 'kunde@example.org', anzeige: 'Herr Test', quelle: 'bestellung', ziel: 'bestellung:1290', betreff: 'Ihre Bestellung', text: 'Guten Tag,\n\ndie Ware ist da.\n\nMit freundlichen Grüßen\nTeppich Paradies' }, { jetzt: vor(30) });
  await abholer(p2, [v2.kennung]);
  nachGesendet(p2, { text: 'Erinnerung: Strick KW51', jetzt: new Date(JETZT.getTime() + 20_000) });
  e = await abholer(p2, ['ja'], { jetzt: () => spaeter });
  assert.equal(e.r.kurzHinweis, 1);
  assert.equal(e.r.fragen, undefined);
  assert.equal(e.r.mails, undefined);
  assert.match(e.gesendet[0], /nicht ausgeführt: Seit der Vorschau kam eine andere Nachricht.*„M1 ja“/);
  assert.equal(fs.existsSync(entscheidungenDir(p2)) ? fs.readdirSync(entscheidungenDir(p2)).length : 0, 0);
});

test('Antwortskript: nachliefern merkt vor, prüft Frage und Nummer', async () => {
  const privat = privatOrdner();
  frageEinreihen(privat, { text: 'Entwurf für 1292?', nachricht: 901, jetzt: JETZT });
  const aus = [], fehler = [];
  assert.equal(await antwortMain(['nachliefern', '--id', 'f-901', '--bestellung', '#1292'], { privat, aus: s => aus.push(s), fehler: s => fehler.push(s), jetzt: () => JETZT }), 0);
  assert.equal(JSON.parse(aus[0]).neu, true);
  assert.deepEqual(offeneNachlieferungen(privat).map(e => e.nummer), ['1292']);
  assert.equal(await antwortMain(['nachliefern', '--id', 'f-999', '--bestellung', '1292'], { privat, aus: s => aus.push(s), fehler: s => fehler.push(s) }), 1);
  assert.equal(await antwortMain(['nachliefern', '--id', 'f-901', '--bestellung', '12'], { privat, aus: s => aus.push(s), fehler: s => fehler.push(s) }), 1);
});

test('Herzschlag: angenommener Ping wird vermerkt; Fehlschlag, Teil-Störung und das Ende eines Ausfalls sperren die Kurzantwort', async () => {
  const { main: herz } = await import('../scripts/herzschlag.mjs');
  const privat = privatOrdner();
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'herzschlag-zugang.json'), JSON.stringify({ url: 'https://herz.example', secret: 'x'.repeat(40) }), { mode: 0o600 });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'abholer-herzschlag.json'), JSON.stringify({ zeit: JETZT.toISOString() }));
  const lauf = (jetzt, { ping = 204, dashboard = 200 } = {}) => herz([], { env: { TP_PRIVAT_DIR: privat }, aus: () => {}, fehler: () => {}, jetzt,
    holen: async () => { if (ping === 'fehler') throw new Error('netz'); return { status: ping }; }, dashboardHolen: async () => ({ status: dashboard }) });
  // Erster Ping überhaupt: zählt wie das Ende eines Ausfalls (vorher gab es keinen frischen Ping).
  assert.equal(await lauf(JETZT), 0);
  assert.equal(pingFrisch(privat, JETZT), true);
  assert.equal(ungestoert(privat, JETZT), false);
  const t35 = new Date(JETZT.getTime() + 35 * 60_000);
  fs.writeFileSync(path.join(privat, 'sekretaer', 'abholer-herzschlag.json'), JSON.stringify({ zeit: t35.toISOString() }));
  merkePing(privat, new Date(t35.getTime() - 5 * 60_000));
  assert.equal(await lauf(t35), 0);
  assert.equal(ungestoert(privat, t35), true, 'durchgehend gesund: keine neue Störung');
  assert.equal(await lauf(t35, { dashboard: 500 }), 0);
  assert.equal(ungestoert(privat, t35), false, 'Dashboard aus');
  const t80 = new Date(t35.getTime() + 45 * 60_000);
  assert.equal(await lauf(t80, { ping: 'fehler' }), 1);
  assert.equal(ungestoert(privat, t80), false, 'Ping gescheitert');
});
