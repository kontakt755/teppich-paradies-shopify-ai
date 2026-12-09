import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { merkeVerlauf, leseVerlauf, verlaufFuerFrage, letzteAusgehende, alterVerlaufWeg, auswertung, verlaufDir } from '../lib/sekretaer-verlauf.mjs';
import { erkenneKurz, angeboteneBefehle, loeseKurz } from '../lib/sekretaer-kurzantwort.mjs';
import { merkeNachliefern, nachliefernTakt, offeneNachlieferungen } from '../lib/sekretaer-nachliefern.mjs';
import { erkenneAuskunft, antwortAuskunft } from '../lib/sekretaer-auskunft.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { main as antwortMain } from '../scripts/sekretaer-antwort.mjs';
import { frageEinreihen } from '../lib/sekretaer-fragen.mjs';

// Alle Daten erfunden.
const JETZT = new Date('2026-12-09T10:00:00Z');
const vor = min => new Date(JETZT.getTime() - min * 60_000);
const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ausbau-'));
const MAIL_VORSCHAU = 'Mail-Vorschlag M3 an Herr Test\nBetreff: Re: Ware\n\nGuten Tag …\n\nSenden: Knopf oder „M3 ja“ · Ändern: einfach sagen, was anders soll · Verwerfen: „M3 nein“';
const BESTELL_VORSCHAU = 'B9 · Option 1 – so würde die Mail aussehen (Kundendaten ausgeblendet, es wurde nichts gesendet):\n\nAn: x\n\nZum Bestellen: „B9 ja“.';

test('Verlauf: schreiben, lesen, privat (600/700), nie ein Fehler', () => {
  const privat = privatOrdner();
  assert.equal(merkeVerlauf(privat, { richtung: 'ein', art: 'frage', text: 'Was ist mit 1292?', jetzt: vor(10) }), true);
  assert.equal(merkeVerlauf(privat, { richtung: 'aus', art: 'ki', text: 'Antwort A', jetzt: vor(9) }), true);
  assert.equal(merkeVerlauf(privat, { richtung: 'quer', text: 'x', jetzt: JETZT }), false);
  assert.equal(merkeVerlauf(privat, { richtung: 'ein', text: '   ', jetzt: JETZT }), false);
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
  for (const t of ['ja', 'Ja!', 'ok', 'passt', 'mach das']) assert.deepEqual(erkenneKurz(t), { antwort: 'ja', nur: null }, t);
  for (const t of ['Sende du es', 'senden', 'ja senden', 'schick ab', 'Sende es bitte']) assert.deepEqual(erkenneKurz(t), { antwort: 'ja', nur: 'M' }, t);
  for (const t of ['bestell', 'Bestellen', 'ja bestellen', 'bestell du es']) assert.deepEqual(erkenneKurz(t), { antwort: 'ja', nur: 'B' }, t);
  for (const t of ['nein', 'verwerfen', 'nicht senden']) assert.deepEqual(erkenneKurz(t), { antwort: 'nein', nur: 'M' }, t);
  for (const t of ['ja?', 'ja aber kürzer', 'sende Herrn Test die Nachricht', 'ja und schreib dem Kunden', 'nicht bestellen', '', 'vielleicht', 'ja '.repeat(30)]) assert.equal(erkenneKurz(t), null, t);
});

test('Kurzantwort: gilt nur für genau einen Vorschlag der letzten, frischen Nachricht', () => {
  assert.deepEqual(angeboteneBefehle(MAIL_VORSCHAU), ['M3 ja']);
  assert.deepEqual(angeboteneBefehle(BESTELL_VORSCHAU), ['B9 ja']);
  assert.deepEqual(angeboteneBefehle('Hier die aktuelle Fassung – zum Bestellen noch einmal „B4 ja“ schicken.\n\nZum Bestellen: „B4 ja“.'), ['B4 ja']);
  assert.deepEqual(angeboteneBefehle('Zum Bestellen: „B4 2“.'), ['B4 2']);
  assert.deepEqual(angeboteneBefehle('Bestellvorschlag B9 (Test) liegt bereit – mit „B9 ja“ bestelle ich.'), ['B9 ja']);
  assert.deepEqual(angeboteneBefehle('B3 ja oder B4 ja wären möglich'), []);
  const privat = privatOrdner();
  assert.equal(loeseKurz(privat, 'ja', { jetzt: JETZT }), null, 'ohne Verlauf');
  merkeVerlauf(privat, { richtung: 'aus', art: 'ki-mail', text: MAIL_VORSCHAU, jetzt: vor(5) });
  assert.deepEqual(loeseKurz(privat, 'Sende du es', { jetzt: JETZT }), { befehl: 'M3 ja' });
  assert.deepEqual(loeseKurz(privat, 'ja', { jetzt: JETZT }), { befehl: 'M3 ja' });
  assert.deepEqual(loeseKurz(privat, 'nein', { jetzt: JETZT }), { befehl: 'M3 nein' });
  assert.equal(loeseKurz(privat, 'bestell', { jetzt: JETZT }), null, 'bestellen passt nicht zu einer Mail');
  assert.equal(loeseKurz(privat, 'ja', { jetzt: new Date(JETZT.getTime() + 20 * 60_000) }), null, 'zu alt');
  // Eine spätere Nachricht ohne Vorschlag löst den Bezug.
  merkeVerlauf(privat, { richtung: 'aus', art: 'abholer', text: 'Notiert.', jetzt: vor(2) });
  assert.equal(loeseKurz(privat, 'ja', { jetzt: JETZT }), null);
  merkeVerlauf(privat, { richtung: 'aus', art: 'abholer', text: BESTELL_VORSCHAU, jetzt: vor(1) });
  assert.deepEqual(loeseKurz(privat, 'bestell', { jetzt: JETZT }), { befehl: 'B9 ja' });
  assert.equal(loeseKurz(privat, 'sende du es', { jetzt: JETZT }), null, 'senden passt nicht zu einer Bestellung');
  assert.equal(loeseKurz(privat, 'nein', { jetzt: JETZT }), null, 'Nein gibt es nur für Mails');
  merkeVerlauf(privat, { richtung: 'aus', art: 'abholer', text: `${MAIL_VORSCHAU}\n\n${BESTELL_VORSCHAU}`, jetzt: JETZT });
  assert.equal(loeseKurz(privat, 'ja', { jetzt: JETZT }), null, 'zwei Vorschläge: nicht eindeutig');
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
  assert.deepEqual(erkenneAuskunft('Was haben wir noch bestellt zu Abholung bei Testgroßhandel'), { art: 'bestellt', lieferant: 'Testgroßhandel' });
  assert.deepEqual(erkenneAuskunft('Was haben wir noch bei Lieferant Testgroßhandel bestellt?'), { art: 'bestellt', lieferant: 'Testgroßhandel' });
  assert.deepEqual(erkenneAuskunft('Was kommt noch?'), { art: 'bestellt' });
  assert.deepEqual(erkenneAuskunft('Schau letzte Bestellungen'), { art: 'neu' });
  assert.deepEqual(erkenneAuskunft('Bestellvorschläge'), { art: 'vorschlaege' });
  assert.deepEqual(erkenneAuskunft('Welche Termine stehen an?'), { art: 'termine' });
  for (const t of ['Räume auf und schau letzte Bestellungen', 'Was ist offen und was kostet das', 'Was ist mit dem offenen Angebot von Kunde Test passiert?']) assert.equal(erkenneAuskunft(t), null, t);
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
  // Auskunft veraltet: nichts melden, aber nach 24 Stunden ehrlich absagen.
  const spaeter = new Date(JETZT.getTime() + 25 * 3_600_000);
  r = await nachliefernTakt({ privat, jetzt: spaeter, senden, auskunft: auskunft() });
  assert.deepEqual(r, { gemeldet: 0, abgesagt: 1 });
  assert.match(gesendet[1], /Zu #1290 gibt es nach 24 Stunden noch keinen Bestellvorschlag/);
  assert.deepEqual(offeneNachlieferungen(privat), []);
  assert.equal(gesendet.length, 2);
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

test('Abholer: „Sende du es“ nach einer Mail-Vorschau wird „M3 ja“ – ohne Vorschau geht es wie bisher an die KI', async () => {
  let e = await abholer(privatOrdner(), ['Sende du es']);
  assert.equal(e.r.fragen, 1, 'ohne Bezug: freie Frage');
  assert.equal(e.r.kurz, undefined);
  const privat = privatOrdner();
  merkeVerlauf(privat, { richtung: 'aus', art: 'ki-mail', text: MAIL_VORSCHAU, jetzt: vor(1) });
  e = await abholer(privat, ['Sende du es']);
  assert.equal(e.r.kurz, 1);
  assert.equal(e.r.mails, 1);
  assert.equal(e.r.fragen, undefined);
  // M3 gibt es in diesem Test nicht als Datei: die feste Prüfung des Mail-Wegs greift wie bei getipptem „M3 ja“.
  assert.match(e.gesendet[0], /^Verstanden als „M3 ja“\.\nM3 kenne ich nicht – nichts gesendet\./);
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
