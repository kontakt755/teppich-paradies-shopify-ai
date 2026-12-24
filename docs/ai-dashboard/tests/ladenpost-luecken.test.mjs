// Ladenpost, Luecken aus der Gegenpruefung vom 23.12. (P2-2, P2-4) und dem Monatslauf. Jeder Test war vor der Korrektur
// rot (Nachstellungen G1 und G7 der Gegenpruefung, umgedreht). Nur erfundene Mails, Versand ist ein Zaehler.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ladenSchriebAn, leseVersand, platzVon, setzeVorgang, versandPfad, vorgaengePfad } from '../../../operations/lib/ladenpost-vorgaenge.mjs';
import { KUNDE, fehlerVon, pruefstand, ruhe, status, um } from './_ladenpost-pruefstand.mjs';
import { suchdauerText } from '../../../scripts/ladenpost-api.mjs';
import { stammdatenPfad } from '../../../operations/lib/lieferanten.mjs';
import { statusTeile, ungeoeffneteMails } from '../lib/ladenpost.mjs';

const P1 = 'platz-kasse-0001';
const P2 = 'platz-lager-0002';

// ---------- P2-2: Schutz am Platz, nicht nur am Namen ----------
test('P2-2 Zwei Plaetze mit demselben "Ich bin": die zweite neue Mail fragt nach und nennt den anderen Platz', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [p1, p2] = [s.platz('Person A', { platz: P1 }), s.platz('Person A', { platz: P2 })];
  await p1.uebersicht(); await p2.uebersicht();
  s.stelle('10:01:00'); assert.equal((await p1.neueMail('neumail-p1-000001', { seit: p1.stand })).gesendet, true);
  s.stelle('10:02:00');
  const e = await fehlerVon(p2.neueMail('neumail-p2-000001', { seit: p2.stand }));
  assert.equal(e?.status, 409, 'gleicher Name, anderer Platz zaehlt wie ein Kollege');
  assert.match(e.message, /Person A an einem anderen Platz hat um 11:01 Uhr schon eine Mail an kunde@example\.com geschickt\./);
  assert.match(e.message, /An einem anderen Platz arbeitet auch jemand als „Person A“\. Bitte oben prüfen, ob „Ich bin“ stimmt\./);
  assert.equal(s.versand.length, 1);
  // Bewusst bestaetigt: geht raus.
  assert.equal((await p2.neueMail('neumail-p2-000002', { seit: p2.stand, bestaetigt: e.extra.konflikt })).gesendet, true);
  assert.equal(s.versand.length, 2);
  // Kennung steht am Versandvermerk und am Eintrag, kein Name daraus abgeleitet.
  assert.deepEqual(leseVersand(versandPfad(s.dir))[KUNDE].map(x => x.platz), [P1, P2]);
  assert.deepEqual(s.gespeichert().eintraege.filter(x => x.art === 'gesendet').map(x => x.platz), [P1, P2]);
});

test('P2-2 Gleicher Name am selben Platz fragt nie; alte Eintraege und aeltere Ansichten ohne Kennung zaehlen nach dem Namen', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A', { platz: P1 });
  await a.uebersicht();
  s.stelle('10:01:00'); await a.neueMail('neumail-a-000001', { seit: a.stand });
  s.stelle('10:02:00'); assert.equal(await status(a.neueMail('neumail-a-000002', { seit: a.stand })), 'ok', 'eigener Platz');
  // Ohne Kennung (Eintrag von vor dem Update, Ansicht noch nicht neu geladen): wie bisher nur der Name.
  const alt = s.platz('Person A');
  s.stelle('10:03:00'); assert.equal(await status(alt.neueMail('neumail-alt-000001', { seit: a.stand })), 'ok');
  const t = pruefstand();
  t.kundenmail('m1', '09:00:00');
  const vorher = t.platz('Person A'); const nachher = t.platz('Person A', { platz: P2 });
  await vorher.uebersicht(); await nachher.uebersicht();
  t.stelle('10:01:00'); await vorher.neueMail('neumail-v-000001', { seit: vorher.stand });
  t.stelle('10:02:00'); assert.equal(await status(nachher.neueMail('neumail-n-000001', { seit: nachher.stand })), 'ok', 'Vermerk ohne Kennung: nur der Name zaehlt');
  // Nur gueltige Kennungen: alles andere ist "keine Kennung".
  assert.deepEqual([platzVon('platz-kasse-0001'), platzVon('kurz'), platzVon('mit leerzeichen 123'), platzVon(42), platzVon(null)], ['platz-kasse-0001', null, null, null, null]);
});

test('P2-2 Veralteter Klick am anderen Platz unter demselben Namen: 409 mit dem anderen Platz, am selben Platz nicht', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [p1, p2] = [s.platz('Person A', { platz: P1 }), s.platz('Person A', { platz: P2 })];
  await p1.oeffne('m1'); await p2.oeffne('m1');
  s.stelle('10:05:00'); await p1.klick('uebernehmen');
  s.stelle('10:06:00');
  const e = await fehlerVon(p2.klick('erledigt'));
  assert.equal(e?.status, 409);
  assert.match(e.message, /^Person A an einem anderen Platz kümmert sich seit 11:05 Uhr darum\. An einem anderen Platz arbeitet auch jemand als „Person A“/);
  assert.equal(s.gespeichert().stand.art, 'wir');
  // Am eigenen Platz zwei schnelle Klicks hintereinander: kein 409.
  s.stelle('10:07:00'); await p1.klick('angerufen');
  assert.equal(await status(p1.klick('erledigt', { klick: { am: null, wer: null } })), 'ok');
  // Zustaendig ist der Platz, der zuletzt uebernommen hat; die Ansicht bekommt ihn mit.
  const u = pruefstand();
  u.kundenmail('m1', '09:00:00');
  const q1 = u.platz('Person A', { platz: P1 });
  await q1.oeffne('m1'); await q1.klick('uebernehmen');
  assert.equal(u.gespeichert().platz, P1);
  assert.equal((await u.post.vorgaenge()).vorgaenge.find(v => v.adresse === KUNDE).werPlatz, P1);
  // Ohne gezeigten Klick-Stand (aeltere Ansicht) am anderen Platz: nie den Vorgang umstellen.
  const q2 = u.platz('Person A', { platz: P2 });
  await q2.oeffne('m1');
  assert.equal((await fehlerVon(q2.klick('erledigt', { klick: null })))?.status, 409);
});

test('P2-2 Laufender Versand am anderen Platz unter demselben Namen: die zweite Mail fragt "sendet gerade"', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [p1, p2] = [s.platz('Person A', { platz: P1 }), s.platz('Person A', { platz: P2 })];
  await p1.oeffne('m1'); await p2.oeffne('m1');
  let weiter; const halt = new Promise(r => { weiter = r; });
  const lauf = s.platzSendenAnhalten(halt, () => p1.antworte('antwort-p1-000001'));
  await ruhe();
  const e = await fehlerVon(p2.antworte('antwort-p2-000001'));
  weiter(); await lauf;
  assert.equal(e?.status, 409);
  assert.match(e.message, /Person A an einem anderen Platz sendet gerade eine Mail an kunde@example\.com\./);
  assert.equal(s.versand.length, 1);
});

test('P2-2 "Schreibt gerade": derselbe Name an zwei Plaetzen steht zweimal da, je mit Kennung', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [p1, p2] = [s.platz('Person A', { platz: P1 }), s.platz('Person A', { platz: P2 })];
  await p1.schreibt(); await p2.schreibt();
  const zeile = async () => (await s.post.vorgaenge()).vorgaenge.find(v => v.adresse === KUNDE);
  assert.deepEqual((await zeile()).schreibt.map(w => [w.wer, w.platz]), [['Person A', P1], ['Person A', P2]]);
  await p1.schreibt({ fertig: true });
  assert.deepEqual((await zeile()).schreibt.map(w => w.platz), [P2], 'Verwerfen am Platz 1 beendet nur dessen Eintrag');
});

// ---------- P2-4: Antwort aus Outlook oder Webmail auf eine andere Mail desselben Kunden ----------
test('P2-4 Kollege antwortet in Outlook auf Mail 2, B antwortet in der Ladenpost auf Mail 1: Rueckfrage mit Uhrzeit und Betreff', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00', { betreff: 'Frage 1' }); s.kundenmail('m2', '08:05:00', { betreff: 'Frage 2' });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.uebersicht(); await b.oeffne('m1');
  // Die Uebersicht ist nicht erneuert: nur der Blick ins Postfach beim Senden kennt die Outlook-Mail.
  s.unsere('outlook1', '09:30:00', { betreff: 'AW: Frage 2' }); s.mails.get('m2').beantwortet = true;
  s.stelle('09:30:30');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.equal(e?.status, 409);
  assert.match(e.message, /Aus dem Laden-Postfach ging um 10:30 Uhr eine Mail an kunde@example\.com, nicht über die Ladenpost \(zum Beispiel aus Outlook oder Webmail\): „AW: Frage 2“\./);
  assert.equal(s.versand.length, 0);
  assert.equal((await b.antworte('antwort-b-000002', { bestaetigt: e.extra.konflikt })).gesendet, true);
});

test('P2-4 Gegenproben: eigene Ladenpost-Mails, Outlook-Mail vor der letzten Kundenmail und eine schon gezeigte fragen nicht', async () => {
  // (a) A antwortet ueber die Ladenpost: deren Ablage im Ordner "Gesendet" ist keine Outlook-Mail.
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00');
  const [a, b] = [s.platz('Person A', { platz: P1 }), s.platz('Person B', { platz: P2 })];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.stelle('10:02:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.equal(e?.status, 409);
  assert.doesNotMatch(e.message, /nicht über die Ladenpost/, e.message);
  assert.match(e.message, /Person A hat um 11:01 Uhr schon eine Mail/);
  // (b) Outlook-Mail, danach schrieb der Kunde noch einmal: die Antwort auf die neue Kundenmail ist keine Doppelantwort.
  const t = pruefstand();
  t.kundenmail('m1', '08:00:00'); t.unsere('outlook1', '08:30:00'); t.kundenmail('m2', '09:00:00');
  const c = t.platz('Person B', { platz: P2 });
  t.stelle('09:30:00'); await c.oeffne('m2');
  assert.equal(await status(c.antworte('antwort-c-000001')), 'ok');
  // (c) Die Outlook-Mail stand schon auf dem Bildschirm (vor dem Oeffnen): keine Rueckfrage.
  const u = pruefstand();
  u.kundenmail('m1', '08:00:00'); u.kundenmail('m2', '08:05:00'); u.unsere('outlook1', '08:30:00', { betreff: 'AW: Frage 2' });
  const d = u.platz('Person B', { platz: P2 });
  u.stelle('09:00:00'); await d.oeffne('m1');
  assert.equal(await status(d.antworte('antwort-d-000001')), 'ok');
});

test('P2-4 Postfach beim Senden nicht pruefbar: es gilt die Uebersicht, und die Antwort nennt das', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:05:00');
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1');
  s.unsere('outlook1', '09:30:00', { betreff: 'AW: Frage 2' });
  s.stelle('09:40:00'); await s.post.vorgaenge(); await ruhe(); // die Uebersicht kennt die Outlook-Mail
  s.suchKaputt = true;
  s.stelle('09:40:30');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.equal(e?.status, 409);
  assert.match(e.message, /nicht über die Ladenpost/);
  // Bestaetigt geht sie raus, mit dem Hinweis, dass nicht alles pruefbar war.
  const r = await b.antworte('antwort-b-000002', { bestaetigt: e.extra.konflikt });
  assert.equal(r.gesendet, true);
  assert.match(r.hinweis || '', /aus Outlook oder Webmail geantwortet wurde, war gerade nicht ganz prüfbar/);
});

test('P3-4 Pruefung vor dem Senden: mit Frist, und haengt eine, startet der naechste Versand keine weitere', async () => {
  const s = pruefstand({ sendenWartenMs: 60 });
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:05:00', { adresse: 'zweite@example.net' });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1');
  s.suchHaengt = true; s.suchen = [];
  const r1 = await b.antworte('antwort-b-000001');
  assert.equal(r1.gesendet, true, 'eine haengende Suche haelt den Versand hoechstens die Frist auf');
  assert.match(r1.hinweis || '', /nicht ganz prüfbar/);
  assert.deepEqual(s.suchen.map(x => x.fristMs), [60], 'die Suche bekommt die Frist mit und trennt danach ihre Verbindungen');
  s.suchHaengt = false; await b.oeffne('m2'); s.suchHaengt = true; // die Kundenspalte darf suchen
  const vorher = s.suchen.length;
  const r2 = await b.antworte('antwort-b-000002');
  assert.equal(r2.gesendet, true);
  assert.match(r2.hinweis || '', /nicht ganz prüfbar/);
  assert.equal(s.suchen.length, vorher, 'keine zweite Suche neben der haengenden');
});

test('Suchdauer vor dem Senden: Protokoll nennt Dauer, Zahl und Ausgang, nie Adresse oder Betreff', async () => {
  const zeilen = [];
  const s = pruefstand({ sendenWartenMs: 60, suchdauer: m => { zeilen.push(suchdauerText(m)); throw new Error('Platte voll'); } });
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:05:00', { adresse: 'zweite@example.net' }); s.kundenmail('m3', '08:06:00', { adresse: 'dritte@example.net' });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1');
  assert.equal((await b.antworte('antwort-b-000001')).gesendet, true, 'ein Fehler beim Protokollieren haelt keine Mail auf');
  await b.oeffne('m2'); s.suchHaengt = true;
  await b.antworte('antwort-b-000002');
  s.suchHaengt = false; await b.oeffne('m3');
  await b.antworte('antwort-b-000003');
  assert.equal(zeilen.length, 3, JSON.stringify(zeilen));
  assert.match(zeilen[0], /^fertig \d+ ms, 1 Empfänger$/);
  assert.match(zeilen[1], /^Frist erreicht \d+ ms, 1 Empfänger$/);
  assert.match(zeilen[2], /^übersprungen \d+ ms, 1 Empfänger$/);
});

test('P3-6 Adresse mit Sonderzeichen: Senden und Kundenspalte sagen, dass nicht gesucht werden konnte', async () => {
  const s = pruefstand();
  const seltsam = "o'neil@example.net";
  s.kundenmail('m1', '08:00:00', { adresse: seltsam });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1');
  const k = await s.post.kunde({ id: 'm1' });
  assert.ok((k.hinweise || []).some(h => /konnten nicht gesucht werden \(ungewöhnliche Zeichen/.test(h)), JSON.stringify(k.hinweise));
  const r = await b.antworte('antwort-b-000001');
  assert.equal(r.gesendet, true);
  assert.match(r.hinweis || '', /konnte nicht geprüft werden, ob schon aus Outlook oder Webmail geantwortet wurde \(ungewöhnliche Zeichen/);
});

test('P3-2 Outlook-Mail mit Zeitstempel kurz vor dem gezeigten Stand, aber nicht auf dem Bildschirm: fragt', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:05:00');
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1');
  // Die Ablage aus Outlook traegt die Uhrzeit des Absendens, im Ordner lag sie erst nach dem Abruf.
  s.unsere('outlook1', '08:59:30', { betreff: 'AW: Frage 2' });
  s.stelle('09:01:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.equal(e?.status, 409);
  assert.match(e.message, /nicht über die Ladenpost/);
});

test('P3-3 Weiterleitung aus der Ladenpost gilt spaeter nicht als Mail "nicht über die Ladenpost"', async () => {
  const s = pruefstand();
  const DRITTE = 'dritte@example.net';
  s.kundenmail('m1', '08:00:00');
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await a.oeffne('m1');
  const w = await s.post.senden({ sendeId: 'weiterl-a-000001', art: 'weiter', id: 'm1', an: DRITTE, kopie: '', betreff: 'WG: Frage', text: 'Bitte ansehen.', wer: 'Person A', platz: P1, gesehen: a.gesehen() });
  assert.equal(w.gesendet, true);
  s.stelle('09:30:00');
  const e = await fehlerVon(b.neueMail('neuemail-b-000001', { an: DRITTE }));
  assert.ok(!/nicht über die Ladenpost/.test(e?.message || ''), e?.message);
  // Die Weiterleitung steht mit Namen da: die Frage nennt Person A, nicht Outlook (dritte Runde: Spur fuer Kollegen bleibt).
  assert.match(e?.message || '', /Person A hat .* schon eine Mail an dritte@example\.net geschickt/);
});

// ---------- Vertraulichkeitspruefung 23.12.: Beleg fuer kontakt@ (P3-4) ----------
const ZIEL = 'ziel@example.net';
const mitHaupt = () => pruefstand({ haupt: [{ an: [ZIEL], am: Date.parse(um('09:45:00')), automatisch: false }] });
const fragtKontakt = async (s, id = 'x1') => { s.hauptAbrufe = []; await s.post.kunde({ id }); await ruhe(); return s.hauptAbrufe.includes(ZIEL); };

test('P3-4 Ein Vorgangseintrag ohne gesendete Mail ("angerufen") ist kein Beleg fuer kontakt@', async () => {
  const s = mitHaupt();
  s.kundenmail('x1', '09:50:00', { adresse: ZIEL });
  const b = s.platz('Person B'); await b.oeffne('x1');
  await b.klick('angerufen');
  assert.equal(s.gespeichert(ZIEL).eintraege.length, 1);
  assert.equal(await fragtKontakt(s), false);
  assert.equal(ladenSchriebAn(s.dir).has(ZIEL), false);
});

test('P3-4 Ein nur begonnener Versand ist kein Beleg; ein abgeschlossener schon', async () => {
  const s = mitHaupt();
  s.kundenmail('x1', '09:50:00', { adresse: ZIEL });
  fs.writeFileSync(versandPfad(s.dir), JSON.stringify({ version: 1, versand: { [ZIEL]: [{ am: um('09:55:00'), wer: 'Person A', sendeId: 'abgebrochen-0001', begonnen: true }] } }));
  assert.equal(await fragtKontakt(s), false, 'begonnen');
  fs.writeFileSync(versandPfad(s.dir), JSON.stringify({ version: 1, versand: { [ZIEL]: [{ am: um('09:55:00'), wer: 'Person A', sendeId: 'raus-0001' }] } }));
  assert.equal(await fragtKontakt(s), true, 'Gegenprobe: abgeschlossener Versand belegt');
});

test('P3-4 "Ist angekommen" nach unklarem Versand: zaehlt fuer die Rueckfrage, aber nie als Beleg fuer kontakt@', async () => {
  const s = mitHaupt();
  s.kundenmail('x1', '09:50:00', { adresse: ZIEL });
  const b = s.platz('Person B'); await b.oeffne('x1');
  s.versandUnklar();
  assert.equal((await fehlerVon(b.antworte('antwort-b-000001')))?.status, 503);
  await b.klick('versand-angekommen');
  assert.deepEqual(leseVersand(versandPfad(s.dir))[ZIEL].map(x => [x.begonnen ?? false, x.geklaert]), [[false, true]]);
  assert.equal(await fragtKontakt(s), false, 'keine Mail im Ordner "Gesendet": nur ein Klick');
  // Fuer eine zweite Mail an denselben Kunden gilt der Versand weiter.
  const a = s.platz('Person A'); await a.oeffne('x1');
  s.stelle('10:30:00');
  const e = await fehlerVon(a.antworte('antwort-a-000001', { seit: null, klick: null }));
  assert.equal(e?.status, 409);
});

test('P3-4 ladenSchriebAn: abgeschlossener Versand und "Mail gesendet" belegen; begonnen und Anruf nicht', async () => {
  const s = pruefstand();
  fs.writeFileSync(versandPfad(s.dir), JSON.stringify({ version: 1, versand: { 'kunde.a@example.com': [{ am: um('09:00:00'), wer: 'Person A' }], 'nur.begonnen@example.com': [{ am: um('09:00:00'), wer: 'Person A', sendeId: 'x-00000001', begonnen: true }] } }));
  fs.writeFileSync(vorgaengePfad(s.dir), JSON.stringify({ version: 1, vorgaenge: { 'kunde.b@example.com': { wer: null, stand: null, eintraege: [{ id: 'e1', am: um('09:00:00'), wer: 'Person A', art: 'gesendet', text: 'AW' }] }, 'nur.anruf@example.com': { wer: null, stand: null, eintraege: [{ id: 'e2', am: um('09:00:00'), wer: 'Person A', art: 'angerufen', text: '' }] } } }));
  assert.deepEqual([...ladenSchriebAn(s.dir)].sort(), ['kunde.a@example.com', 'kunde.b@example.com']);
});

// ---------- Am Rand der Vertraulichkeitspruefung: zwei Antwortadressen ----------
test('Zwei Antwortadressen: rechts steht ein Hinweis, dass "Antworten" auch an die zweite geht', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00', { antwortAn: [KUNDE, 'dritter@example.org'] });
  const k = await s.post.kunde({ id: 'm1' });
  assert.ok(k.hinweise.some(h => /mehr als eine Antwortadresse: „Antworten“ geht auch an dritter@example\.org\. Die Angaben hier gehören nur zu kunde@example\.com/.test(h)), JSON.stringify(k.hinweise));
  s.kundenmail('m2', '09:05:00');
  assert.equal((await s.post.kunde({ id: 'm2' })).hinweise.some(h => /Antwortadresse/.test(h)), false, 'eine Adresse: kein Hinweis');
});

// ---------- Gesamtpruefung 23.12. (PRUEF-LADENPOST): P3-1 zwei Reiter, P3-3 Geisterzeile ----------
for (const [name, platz] of [['ohne Platz-Kennung', undefined], ['mit derselben Platz-Kennung (beide Reiter teilen den Browser-Speicher)', P1]]) {
  test(`PRUEF-1 Dieselbe Person, zwei Reiter, dieselbe Mail, ${name}: Reiter 2 wird gefragt, nur eine Antwort geht raus`, async () => {
    const s = pruefstand();
    s.kundenmail('m1', '09:00:00');
    const r1 = s.platz('Person A', { platz }); const r2 = s.platz('Person A', { platz });
    await r1.oeffne('m1'); await r2.oeffne('m1');
    let los; s.bremse = new Promise(r => { los = r; });
    const zwei = fehlerVon(r2.antworte('antwort-r2-0000000001')); // Reiter 2 liest die Mail, der Server haengt beim Lesen
    await ruhe();
    assert.equal(await status(r1.antworte('antwort-r1-0000000001')), 'ok');
    los();
    const e = await zwei;
    assert.equal(s.versand.length, 1, 'zweite Antwort nur nach Rueckfrage');
    assert.equal(e?.status, 409);
    assert.match(e.message, /Auf diese Mail ist um 11:00 Uhr gerade eine Antwort rausgegangen \(unter deinem Namen, vielleicht aus einem anderen Fenster\)\./);
    assert.equal((await r2.antworte('antwort-r2-0000000002', { bestaetigt: e.extra.konflikt, beantwortet: true })).gesendet, true, 'bewusst bestaetigt geht sie raus');
  });
}

test('PRUEF-1 Gegenproben: nacheinander fragt Reiter 2 wie bisher; dieselbe Person beantwortet zwei verschiedene Mails ohne Rueckfrage', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const r1 = s.platz('Person A', { platz: P1 }); const r2 = s.platz('Person A', { platz: P1 });
  await r1.oeffne('m1'); await r2.oeffne('m1');
  await r1.antworte('antwort-r1-0000000001');
  assert.equal(await status(r2.antworte('antwort-r2-0000000001')), 409);
  assert.equal(s.versand.length, 1);
  const t2 = pruefstand();
  t2.kundenmail('m1', '09:00:00', { betreff: 'Frage 1' }); t2.kundenmail('m2', '09:05:00', { betreff: 'Frage 2' });
  const a = t2.platz('Person A', { platz: P1 });
  await a.oeffne('m1'); assert.equal(await status(a.antworte('antwort-a-0000000001')), 'ok');
  t2.stelle('10:01:00'); await a.oeffne('m2'); assert.equal(await status(a.antworte('antwort-a-0000000002')), 'ok');
});

test('PRUEF-4 Kundenspalte eines alten Kunden legt keine Zeile ohne Mail an; im Fenster wirkt die kontakt@-Antwort sofort', async () => {
  const s = pruefstand({ haupt: [{ an: [KUNDE], am: Date.parse(um('09:30:00')), automatisch: false }] });
  s.mails.set('m0', { id: 'm0', adresse: KUNDE, am: '2026-11-10T09:00:00.000Z', betreff: 'Alt', vonUns: false, ordner: 'INBOX', beantwortet: true, messageId: '<m0@example.com>' });
  s.mails.set('a0', { id: 'a0', adresse: KUNDE, am: '2026-11-10T10:00:00.000Z', betreff: 'AW: Alt', vonUns: true, ordner: 'Gesendet', beantwortet: false, messageId: '<a0@example.invalid>' });
  await s.post.vorgaenge(); await ruhe();
  assert.equal((await s.post.vorgaenge()).vorgaenge.length, 0, 'vorher keine Zeile');
  const k = await s.post.kunde({ id: 'a0' });
  assert.equal(k.verlauf.filter(v => v.art === 'haupt').length, 1, 'die Kundenspalte zeigt die Antwort aus kontakt@ weiter');
  assert.equal((await s.post.vorgaenge()).vorgaenge.find(v => v.adresse === KUNDE), undefined, 'keine Geisterzeile');
  // Gegenprobe: Kunde im Fenster, kontakt@ antwortet: die Zeile kennt die Antwort sofort, nicht erst nach zehn Minuten.
  const t2 = pruefstand({ haupt: [{ an: [KUNDE], am: Date.parse(um('09:30:00')), automatisch: false }] });
  t2.unsere('a1', '08:00:00'); t2.kundenmail('m1', '09:00:00');
  await t2.post.vorgaenge(); await ruhe();
  t2.haupt = []; t2.stelle('09:00:30');
  await t2.post.vorgaenge(); await ruhe();
  t2.haupt = [{ an: [KUNDE], am: Date.parse(um('09:30:00')), automatisch: false }];
  t2.stelle('09:31:00');
  await t2.post.kunde({ id: 'm1' });
  assert.equal((await t2.post.vorgaenge()).vorgaenge.find(v => v.adresse === KUNDE)?.stand.art, 'kunde');
});

// ---------- Zweite Pruefrunde PR 3511 (P3-a bis P3-e) ----------
const DRITTER = 'dritter@example.net';
const BOUNCE2 = 'mailer-daemon@example.com';
const weiterleiten = (s, an, mehr = {}) => s.post.senden({ sendeId: 'weiterl-a-000001', art: 'weiter', id: 'm1', an, kopie: '', betreff: 'WG: Frage', text: 'Bitte ansehen.', wer: 'Person A', platz: P1, ...mehr });

test('P3-a Eine Weiterleitung verbraucht die Rueckfrage "kontakt@ hat inzwischen geschrieben" nicht', async () => {
  const s = pruefstand({ haupt: [{ an: [DRITTER], am: Date.parse(um('09:45:00')), automatisch: false }] });
  s.kundenmail('m1', '08:00:00'); s.kundenmail('x1', '09:00:00', { adresse: DRITTER, betreff: 'Rechnung?' });
  const a = s.platz('Person A', { platz: P1 });
  await a.oeffne('m1');
  s.stelle('10:00:00'); await a.uebersicht();
  assert.equal((await weiterleiten(s, DRITTER)).gesendet, true);
  s.stelle('10:20:00');
  const e = await fehlerVon(a.neueMail('neuemail-a-000001', { an: DRITTER }));
  assert.equal(e?.status, 409, 'die Weiterleitung ist keine Antwort auf die kontakt@-Mail');
  assert.match(e.message, /Aus dem Hauptpostfach \(kontakt@\) wurde .* an dritter@example\.net geschrieben/);
  // Weiter nur "dass und wann": weder Betreff noch andere Empfaenger aus kontakt@.
  assert.doesNotMatch(e.message, /Rechnung|geheim/);
  // Der Vermerk dient nur dem Outlook-Abgleich: kein Beleg fuer kontakt@ und keine Spur "hat schon geschickt".
  assert.equal(leseVersand(versandPfad(s.dir))[DRITTER].every(x => x.weiter === true), true);
});

test('P3-b Eine Outlook-Mail, die schon auf dem Bildschirm stand (30 s vor dem Stand), fragt nicht', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00'); s.unsere('o1', '08:59:30', { betreff: 'AW: Frage' });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1');
  assert.equal(await status(b.antworte('antwort-b-000001')), 'ok');
});

const meldungenStand = async ({ zweite, uebernehmen }) => {
  const s = pruefstand();
  s.kundenmail('b1', '08:00:00', { adresse: BOUNCE2, betreff: 'U1' }); s.kundenmail('b2', zweite, { adresse: BOUNCE2, betreff: 'U2' });
  const a = s.platz('Person A', { platz: P1 });
  s.stelle('09:00:00'); await a.uebersicht();
  if (uebernehmen) { await a.oeffne('b1'); await a.klick('uebernehmen'); await a.uebersicht(); }
  const z = a.zeile(BOUNCE2);
  assert.equal(z.betreff, 'U1 (und eine weitere Meldung)');
  await s.post.vorgang({ aktion: 'erledigt', wer: 'Person A', platz: P1, liste: [{ adresse: BOUNCE2, gesehen: z.gesehenBis || z.stand.am, klick: z.klick ?? null }] });
  await a.uebersicht();
  return a.zeile(BOUNCE2);
};

test('P3-c "Erledigt" in der Zeile nach "Ich übernehme": nur die gezeigte Unzustellbar-Meldung', async () => {
  const z = await meldungenStand({ zweite: '08:30:00', uebernehmen: true });
  assert.deepEqual([z.stand.art, z.betreff], ['wir', 'U2']);
});

test('P3-d Zwei Unzustellbar-Meldungen in derselben Sekunde: "Erledigt" in der Zeile schliesst nur die gezeigte', async () => {
  const z = await meldungenStand({ zweite: '08:00:00', uebernehmen: false });
  assert.deepEqual([z.stand.art, z.betreff], ['wir', 'U2']);
});

test('P3-e Sonderzeichen-Adresse in Kopie: die anderen Empfaenger werden trotzdem live geprueft', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:05:00');
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.uebersicht(); await b.oeffne('m1');
  s.unsere('o1', '09:30:00', { betreff: 'AW: Frage 2' }); // aus Outlook, die Uebersicht kennt sie noch nicht
  s.stelle('09:31:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001', { kopie: "o'neil@example.net" }));
  assert.equal(e?.status, 409);
  assert.match(e.message, /nicht über die Ladenpost/);
  const r = await b.antworte('antwort-b-000002', { kopie: "o'neil@example.net", bestaetigt: e.extra.konflikt });
  assert.equal(r.gesendet, true);
  assert.match(r.hinweis || '', /Bei o'neil@example\.net konnte nicht geprüft werden/);
  assert.doesNotMatch(r.hinweis || '', /kunde/i);
});

// ---------- Dritte Pruefrunde PR 3519 ----------
test('R3-P2 Leitet ein Kollege dem Kunden etwas weiter, fragt die Antwort vom alten Bildschirm mit Name und Uhrzeit', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00', { betreff: 'Wann kommt mein Teppich?' });
  s.kundenmail('l1', '08:30:00', { adresse: 'lieferant@example.org', betreff: 'Liefertermin' });
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1'); await a.oeffne('l1');
  s.stelle('09:10:00');
  assert.equal((await s.post.senden({ sendeId: 'weiterl-a-000002', art: 'weiter', id: 'l1', an: KUNDE, kopie: '', betreff: 'WG: Liefertermin', text: 'Ihr Teppich kommt Dienstag.', wer: 'Person A', platz: P1, gesehen: a.gesehen() })).gesendet, true);
  s.stelle('09:15:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.equal(e?.status, 409);
  assert.match(e.message, /Person A hat um 10:10 Uhr schon eine Mail an kunde@example\.com geschickt/);
});

test('R3-P3 Ein Weiterleitungsvermerk ist kein Beleg fuer kontakt@ (ladenSchriebAn)', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '08:00:00');
  const a = s.platz('Person A', { platz: P1 });
  s.stelle('09:00:00'); await a.oeffne('m1');
  await weiterleiten(s, DRITTER);
  assert.equal(leseVersand(versandPfad(s.dir))[DRITTER].length, 1);
  assert.equal(ladenSchriebAn(s.dir).has(DRITTER), false);
});

test('R3-P3 Nach "Warten auf Kunde" zaehlt die Zeile bei einer neuen Unzustellbar-Meldung nur diese', async () => {
  const s = pruefstand();
  s.kundenmail('b1', '08:00:00', { adresse: BOUNCE2, betreff: 'U1' }); s.kundenmail('b2', '08:30:00', { adresse: BOUNCE2, betreff: 'U2' });
  const a = s.platz('Person A', { platz: P1 });
  s.stelle('09:00:00'); await a.oeffne('b2'); await a.klick('warten-kunde');
  s.kundenmail('b3', '09:30:00', { adresse: BOUNCE2, betreff: 'U3' });
  s.stelle('09:40:00'); await s.stand(BOUNCE2); await a.uebersicht();
  assert.equal(a.zeile(BOUNCE2).betreff, 'U3');
});

// ---------- Zusammen mit "Antwort vorschlagen" (PR 3510): Feld `ki` im Sendeaufruf, Schalter aus ----------
for (const [fall, ki] of [['ohne Feld ki', undefined], ['mit Feld ki bei ausgeschaltetem Schalter', { vorschlag: true, geprueft: false }]]) {
  test(`Mit PR 3510: Weiterleitung durch eine Kollegin, Antwort vom alten Bildschirm fragt mit Name und Uhrzeit (${fall})`, async () => {
    const s = pruefstand();
    assert.equal(fs.existsSync(path.join(s.dir, 'ladenpost-ki.json')), false, 'wie am Betriebsrechner: keine Schalterdatei');
    s.kundenmail('m1', '08:00:00', { betreff: 'Wann kommt mein Teppich?' });
    s.kundenmail('l1', '08:30:00', { adresse: 'lieferant@example.org', betreff: 'Liefertermin' });
    const a = s.platz('Person A', { platz: P1 });
    const b = s.platz('Person B', { platz: P2 });
    s.stelle('09:00:00'); await b.oeffne('m1'); await a.oeffne('l1');
    s.stelle('09:10:00');
    assert.equal((await s.post.senden({ sendeId: 'weiterl-a-000003', art: 'weiter', id: 'l1', an: KUNDE, kopie: '', betreff: 'WG: Liefertermin', text: 'Ihr Teppich kommt Dienstag.', wer: 'Person A', platz: P1, gesehen: a.gesehen() })).gesendet, true);
    s.stelle('09:15:00');
    const mehr = ki === undefined ? {} : { ki };
    const e = await fehlerVon(b.antworte('antwort-b-000001', mehr));
    assert.equal(e?.status, 409, e?.message);
    assert.match(e.message, /Person A hat um 10:10 Uhr schon eine Mail an kunde@example\.com geschickt/);
    // Bestaetigt geht sie raus; das Feld ki aendert ohne Schalter nichts (keine Pflicht-Haken-Sperre).
    const r = await b.antworte('antwort-b-000002', { ...mehr, bestaetigt: e.extra.konflikt });
    assert.equal(r.gesendet, true);
    // Die Weiterleitung von A verbraucht bei A selbst die Rueckfrage nicht (eigene Versaende), auch nicht mit ki.
    const v = leseVersand(versandPfad(s.dir))[KUNDE];
    assert.deepEqual(v.map(x => [x.wer, Boolean(x.weiter)]), [['Person A', true], ['Person B', false]]);
  });
}

// ---------- LP-LUECKEN-3 (E): zwei Plaetze leiten dieselbe Mail weiter ----------
test('E Zwei Plätze leiten dieselbe Mail weiter: der zweite wird mit Name und Uhrzeit gefragt; mit neuem Stand nicht', async () => {
  const s = pruefstand();
  const LIEF = 'lieferant@example.org';
  s.kundenmail('m1', '08:00:00', { betreff: 'Reklamation' });
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('08:55:00'); await a.oeffne('m1'); await b.oeffne('m1');
  const weiter = (p, sendeId, mehr = {}) => s.post.senden({ sendeId, art: 'weiter', id: 'm1', an: LIEF, kopie: '', betreff: 'WG: Reklamation', text: 'Bitte ansehen.', wer: p.wer, platz: p === a ? P1 : P2, gesehen: p.gesehen(), seit: p.kunde.stand, ...mehr });
  s.stelle('09:00:00'); assert.equal((await weiter(a, 'weiterl-a-000010')).gesendet, true);
  s.stelle('09:05:00');
  const e = await fehlerVon(weiter(b, 'weiterl-b-000010'));
  assert.equal(e?.status, 409, e?.message);
  assert.match(e.message, /Person A hat um 10:00 Uhr schon eine Mail dieses Kunden weitergeleitet \(an lieferant@example\.org\)/);
  assert.equal((await weiter(b, 'weiterl-b-000011', { bestaetigt: e.extra.konflikt })).gesendet, true);
  // Gegenprobe: wer nach der Weiterleitung neu geoeffnet hat, kennt sie und wird nicht gefragt.
  s.stelle('09:10:00'); await b.oeffne('m1');
  assert.equal((await weiter(b, 'weiterl-b-000012')).gesendet, true);
});

// ---------- LP-LUECKEN-3, zweite Pruefrunde: "Wieder melden" / "Nachfassen am" ----------
const TAG = '2026-12-28';
const reihe = x => x && [x.art, x.grund, x.nachfassenAm, Boolean(x.wiedermelden)];

test('A-P2-1 Unbeantworteter Nachtrag geoeffnet, "Wieder melden am": der Kunde bleibt bei uns, der Tag gilt', async () => {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('m1', '08:00:00');
  s.stelle('09:00:00'); await a.oeffne('m1');
  s.kundenmail('n1', '09:01:00', { betreff: 'Nachtrag' });
  s.stelle('09:03:00'); await a.antworte('antwort-a-000020');
  assert.deepEqual(reihe(await s.stand()), ['wir', 'Antwort da', null, false], 'der Nachtrag ist offen');
  s.stelle('10:00:00'); await b.oeffne('n1');
  await b.klick('nachfassen', { nachfassenAm: TAG });
  assert.deepEqual(reihe(await s.stand()), ['wir', null, TAG, true], 'nicht "Warten auf Kunde", und der gewaehlte Tag gilt');
  // Schreibt der Kunde danach, ist er sofort wieder oben.
  s.kundenmail('n2', '10:30:00'); s.stelle('10:31:00');
  assert.deepEqual(reihe(await s.stand()).slice(0, 2), ['wir', 'Antwort da']);
});

test('A-P2-2 Alles beantwortet, aeltere Mail offen, "Nachfassen am": der Tag gilt, der Kunde springt nicht auf "Antwort da"', async () => {
  for (const offen of ['m1', 'o1']) {
    const s = pruefstand();
    const a = s.platz('Person A', { platz: P1 });
    s.kundenmail('m1', '08:00:00'); s.unsere('o1', '08:10:00'); s.kundenmail('m2', '08:30:00');
    s.stelle('09:00:00'); await a.oeffne('m2'); await a.antworte('antwort-a-000021');
    assert.equal((await s.stand()).art, 'kunde');
    s.stelle('09:10:00'); await a.oeffne(offen);
    await a.klick('nachfassen', { nachfassenAm: TAG });
    assert.deepEqual(reihe(await s.stand()), ['kunde', null, TAG, false], `offen war ${offen}`);
  }
  // Dasselbe bei "Warten auf Lieferant".
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:30:00');
  s.stelle('09:00:00'); await a.oeffne('m2'); await a.klick('warten-lieferant');
  await a.oeffne('m1'); await a.klick('nachfassen', { nachfassenAm: TAG });
  assert.deepEqual(reihe(await s.stand()), ['lieferant', null, TAG, false]);
});

test('Suchdauer zaehlt nur die gesuchten Empfaenger, nicht die mit Sonderzeichen; ohne gesuchte keine Zeile', async () => {
  const zeilen = [];
  const s = pruefstand({ suchdauer: m => { zeilen.push(suchdauerText(m)); } });
  s.kundenmail('m1', '08:00:00');
  const b = s.platz('Person B', { platz: P2 });
  s.stelle('09:00:00'); await b.oeffne('m1');
  await b.antworte('antwort-b-000031', { kopie: "zweite@example.net, o'neil@example.net" });
  assert.deepEqual(zeilen.map(z => z.replace(/\d+ ms/, 'N ms')), ['fertig N ms, 2 Empfänger']);
  // Nur eine Adresse mit Sonderzeichen: es wird nicht gesucht, also auch nichts gemessen.
  s.kundenmail('m2', '09:10:00', { adresse: "o'neil@example.net" });
  s.stelle('09:11:00'); await b.oeffne('m2');
  await b.antworte('antwort-b-000032');
  assert.equal(zeilen.length, 1, JSON.stringify(zeilen));
});

// ---------- LP-LUECKEN-6: Papierkorb und Mehrplatz-Schutz (Nachtpruefung P2-A) ----------
const inDenKorb = (s, p, mehr = {}) => s.post.verschieben({ id: p.mail.id, ziel: 'Papierkorb', wer: p.wer, platz: p === s.a ? P1 : P2, klick: p.kunde?.vorgang?.klick ?? null, ...mehr });
function zweiPlaetzeMitAntwort() {
  const s = pruefstand();
  s.a = s.platz('Person A', { platz: P1 });
  s.b = s.platz('Person B', { platz: P2 });
  s.kundenmail('m1', '08:00:00');
  return s;
}

test('LP6 Person A kümmert sich, Person B legt die Kundenantwort ohne gezeigten Klick-Stand in den Papierkorb: 409 wie bei „Erledigt“, nichts verschoben, Vorgang bleibt bei A', async () => {
  const s = zweiPlaetzeMitAntwort();
  s.stelle('09:00:00'); await s.a.oeffne('m1'); await s.a.antworte('antwort-a-lp6-0001');
  s.kundenmail('m2', '10:00:00', { betreff: 'AW: Frage' });
  s.stelle('10:05:00');
  const st = await s.stand();
  assert.deepEqual([st.art, st.grund, st.wer], ['wir', 'Antwort da', 'Person A']);
  await s.b.oeffne('m2');
  // Nachstellung Nachtpruefung P2-A: ohne gezeigten Klick-Stand (aeltere Ansicht, rechte Spalte noch nicht geladen).
  const erledigt = await fehlerVon(s.post.vorgang({ id: 'm2', aktion: 'erledigt', wer: 'Person B', platz: P2, gesehen: s.b.gesehen(), klick: null }));
  assert.equal(erledigt?.status, 409, 'Erledigt fragt');
  const korb = await fehlerVon(inDenKorb(s, s.b, { klick: null }));
  assert.equal(korb?.status, 409, 'Papierkorb fragt genauso');
  assert.equal(korb.message, erledigt.message, 'mit demselben Text');
  assert.match(korb.message, /^Person A kümmert sich darum\./);
  assert.ok(s.mails.has('m2'), 'die Mail liegt noch im Posteingang');
  const v = s.gespeichert();
  assert.equal(v.wer, 'Person A');
  assert.equal(v.eintraege.some(e => e.text?.includes('Papierkorb')), false);
  // Mit gezeigtem, aktuellem Stand entscheidet B bewusst: wie "Erledigt" erlaubt, mit Namen.
  await s.stand();
  assert.equal((await inDenKorb(s, s.b)).erledigt, true);
  assert.deepEqual([s.gespeichert().eintraege.at(-1).wer, s.gespeichert().eintraege.at(-1).vorher.wer], ['Person B', 'Person A']);
});

test('LP6 Gegenproben: eigener Vorgang oder niemand zuständig: Papierkorb gilt als „Erledigt“ mit Name; ohne „Ich bin“ weiter 400', async () => {
  const s = zweiPlaetzeMitAntwort();
  s.stelle('09:00:00'); await s.a.oeffne('m1'); await s.a.antworte('antwort-a-lp6-0002');
  s.kundenmail('m2', '10:00:00', { betreff: 'AW: Frage' });
  s.stelle('10:05:00'); await s.a.oeffne('m2');
  await s.stand(); // Uebersicht nach dem Senden neu (wie die Ansicht)
  const r = await inDenKorb(s, s.a);
  assert.equal(r.erledigt, true, 'A wirft die eigene Kundenantwort weg');
  assert.equal((await s.stand()).art, 'erledigt');
  assert.equal(s.gespeichert().eintraege.at(-1).wer, 'Person A');

  // Niemand kuemmert sich (neue Kundenmail): B darf, steht mit Namen da.
  const t = pruefstand();
  const b = t.platz('Person B', { platz: P2 });
  t.kundenmail('n1', '08:00:00'); t.stelle('09:00:00'); await b.oeffne('n1');
  assert.equal((await t.post.verschieben({ id: 'n1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null })).erledigt, true);
  assert.equal(t.gespeichert().eintraege.at(-1).wer, 'Person B');
  // Ohne "Ich bin": wie bisher 400, nichts verschoben.
  const u = pruefstand();
  const c = u.platz('Person B', { platz: P2 });
  u.kundenmail('k1', '08:00:00'); u.stelle('09:00:00'); await c.oeffne('k1');
  assert.equal((await fehlerVon(u.post.verschieben({ id: 'k1', ziel: 'Papierkorb', wer: null, platz: P2, klick: null })))?.status, 400);
  assert.ok(u.mails.has('k1'));
});

test('LP6 „In Ordner legen“ schließt nichts ab und fragt deshalb nicht, auch wenn ein Kollege sich kümmert', async () => {
  const s = zweiPlaetzeMitAntwort();
  s.stelle('09:00:00'); await s.a.oeffne('m1'); await s.a.antworte('antwort-a-lp6-0003');
  s.kundenmail('m2', '10:00:00', { betreff: 'AW: Frage' });
  s.stelle('10:05:00'); await s.stand(); await s.b.oeffne('m2');
  const r = await s.post.verschieben({ id: 'm2', ziel: 'Kunden', wer: 'Person B', platz: P2, klick: null });
  assert.equal(r.art, 'ordner');
  assert.equal(r.erledigt, undefined);
  assert.equal(s.gespeichert().wer, 'Person A', 'Zuständigkeit unverändert');
});

// Pruefung PR 3558 (Runde 2): auch wenn der Kunde gerade nicht "wartet", weil A eben geklickt hat, fragt der Papierkorb wie
// "Erledigt". Sonst lag die Kundenmail von A ohne Rueckfrage im Papierkorb, der Vorgang blieb offen, ohne Namen im Verlauf.
for (const [fall, klickA, klickB] of [
  ['A klickt „Ich übernehme“, B hat den alten Bildschirm', ['uebernehmen', {}], 'alt'],
  ['A hat einen Rückruf vereinbart, B ohne Klick-Stand', ['rueckruf', { nachfassenAm: TAG }], null],
  ['A hat eben „Angerufen“ eingetragen, B alter Bildschirm', ['angerufen', {}], 'alt'],
]) {
  test(`LP6 Runde 2: ${fall}: Papierkorb 409 wie „Erledigt“, Mail bleibt, Vorgang unverändert bei A`, async () => {
    const s = pruefstand();
    s.a = s.platz('Person A', { platz: P1 });
    s.b = s.platz('Person B', { platz: P2 });
    s.kundenmail('m1', '08:00:00');
    s.stelle('09:00:00'); await s.a.oeffne('m1'); await s.b.oeffne('m1');
    const alt = s.b.kunde?.vorgang?.klick ?? null;
    s.stelle('09:05:00'); await s.a.klick(...klickA);
    const vorher = s.gespeichert();
    assert.equal(vorher.wer, 'Person A');
    assert.equal((await s.stand()).grund ?? null, null, 'Kunde „wartet“ nicht mehr: bisher keine Prüfung');
    const klick = klickB === 'alt' ? alt : null;
    s.stelle('09:06:00');
    const erledigt = await fehlerVon(s.post.vorgang({ id: 'm1', aktion: 'erledigt', wer: 'Person B', platz: P2, gesehen: s.b.gesehen(), klick }));
    assert.equal(erledigt?.status, 409, 'Erledigt fragt');
    const korb = await fehlerVon(s.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick }));
    assert.equal(korb?.status, 409, 'Papierkorb fragt genauso');
    assert.equal(korb.message, erledigt.message, 'mit demselben Text');
    assert.ok(s.mails.has('m1'), 'die Mail liegt noch im Posteingang');
    assert.deepEqual(s.gespeichert(), vorher, 'Vorgang unverändert');
  });
}

test('LP6 Runde 2 Gegenproben: neue Mail ohne Zuständigen und der eigene Vorgang gehen weiter mit einem Klick in den Papierkorb', async () => {
  // Neue Mail, niemand kuemmert sich: ein Klick, gilt als "Erledigt" mit Namen.
  const t = pruefstand();
  const b = t.platz('Person B', { platz: P2 });
  t.kundenmail('n1', '08:00:00'); t.stelle('09:00:00'); await b.oeffne('n1');
  assert.equal((await t.post.verschieben({ id: 'n1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null })).erledigt, true);
  // Eigener Vorgang nach "Ich übernehme" (Kunde wartet nicht mehr): ein Klick, auch ohne gezeigten Klick-Stand; nichts
  // wird abgeschlossen (wie bisher), die Mail ist weg.
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  s.kundenmail('m1', '08:00:00'); s.stelle('09:00:00'); await a.oeffne('m1');
  await a.klick('uebernehmen');
  const r1 = await s.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer: 'Person A', platz: P1, klick: null });
  assert.equal(r1.art, 'papierkorb');
  assert.equal(s.mails.has('m1'), false);
  assert.equal(s.gespeichert().wer, 'Person A');
  // Wartet der Kunde nicht, braucht der Papierkorb wie bisher kein "Ich bin" (gezeigter Stand ist aktuell).
  const u = pruefstand();
  const c = u.platz('Person A', { platz: P1 });
  u.kundenmail('m1', '08:00:00'); u.stelle('09:00:00'); await c.oeffne('m1');
  await c.klick('uebernehmen'); await c.oeffne('m1');
  assert.equal((await u.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer: null, platz: P1, klick: c.kunde?.vorgang?.klick ?? null })).art, 'papierkorb');
});

test('LP6 Runde 2: jemand klickt genau zwischen Prüfung und Verschieben: Mail weg, Vorgang bleibt offen bei dem anderen', async () => {
  const s = pruefstand();
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('n1', '08:00:00'); s.stelle('09:00:00'); await b.oeffne('n1');
  // A uebernimmt, waehrend der Server die Mail schon verschiebt (nach der Pruefung im `vorher`).
  const loeschen = s.mails.delete.bind(s.mails);
  s.mails.delete = id => { setzeVorgang(vorgaengePfad(s.dir), { adresse: KUNDE, aktion: 'uebernehmen', wer: 'Person A', platz: platzVon(P1), personen: ['Person A', 'Person B'], jetzt: new Date(s.uhr.getTime() + 1000) }); s.mails.delete = loeschen; return loeschen(id); };
  const r = await s.post.verschieben({ id: 'n1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null });
  assert.equal(r.art, 'papierkorb');
  assert.equal(r.erledigt, undefined, 'nicht als erledigt eingetragen');
  const v = s.gespeichert();
  assert.deepEqual([v.wer, v.stand?.art === 'erledigt'], ['Person A', false]);
});

// ---------- LP-LUECKEN-7 (Pruefung PR 3558, Runde 2) ----------
/** Zwei Plaetze, eine Mail von `adresse`; A uebernimmt, B hat noch den Bildschirm von vorher. */
function mitLieferant(s) {
  const f = stammdatenPfad(s.dir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ version: 1, lieferanten: { A: { anzeigename: 'Testlieferant', postfachDomains: ['lieferant.example'] } } }));
  return s;
}
async function kollegeUebernimmt(adresse, { lieferant = false } = {}) {
  const s = pruefstand();
  if (lieferant) mitLieferant(s);
  s.a = s.platz('Person A', { platz: P1 });
  s.b = s.platz('Person B', { platz: P2 });
  s.kundenmail('m1', '08:00:00', { adresse });
  s.stelle('09:00:00'); await s.a.uebersicht(); await s.a.oeffne('m1'); await s.b.oeffne('m1');
  s.stelle('09:05:00'); await s.a.klick('uebernehmen');
  s.stelle('09:06:00');
  return s;
}
for (const [art, adresse, mehr] of [['Lieferant', 'ab@lieferant.example', { lieferant: true }], ['Automat', 'news@hausverwaltung.example', {}], ['Shop-Absender', 'mailer@shopify.com', {}]]) {
  test(`LP7 ${art}: Kollege hat übernommen, Papierkorb fragt wie „Erledigt“; ohne Vorgang ein Klick`, async () => {
    const s = await kollegeUebernimmt(adresse, mehr);
    const vorher = s.gespeichert(adresse);
    assert.equal(vorher?.wer, 'Person A', 'der Kollege hat einen Vorgang');
    const klick = s.b.kunde?.vorgang?.klick ?? null;
    const erledigt = await fehlerVon(s.post.vorgang({ id: 'm1', aktion: 'erledigt', wer: 'Person B', platz: P2, gesehen: s.b.gesehen(), klick }));
    const korb = await fehlerVon(s.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick }));
    assert.deepEqual([erledigt?.status, korb?.status], [409, 409]);
    assert.equal(korb.message, erledigt.message);
    assert.ok(s.mails.has('m1'));
    assert.deepEqual(s.gespeichert(adresse), vorher);
    // Ohne Vorgang: wie bisher ein Klick, auch ohne "Ich bin".
    const t = pruefstand();
    if (mehr.lieferant) mitLieferant(t);
    const c = t.platz('Person B', { platz: P2 });
    t.kundenmail('n1', '08:00:00', { adresse }); t.stelle('09:00:00'); await c.oeffne('n1');
    assert.equal((await t.post.verschieben({ id: 'n1', ziel: 'Papierkorb', wer: null, platz: P2, klick: null })).art, 'papierkorb');
  });
}

// Runde 2 (Pruefung PR 3565): Bestellmails des Shops gehoeren zum Bestellkunden, nicht zum Absender.
const SHOP = 'mailer@shopify.com';
const shopStand = () => pruefstand({
  akte: [{ key: 'k1', bestellungen: [{ name: '#1234' }] }],
  kundenDetail: ({ key }) => (key === 'k1' ? { verfuegbar: true, kunde: { kunde: { email: KUNDE, name: 'Testkunde' }, auftraege: [], bestellungen: [] }, bestellungen: [], auftraege: [], verlauf: [] } : { verfuegbar: false }),
});
test('LP7 Runde 2: abgehakte Shop-Mail ohne Bestellnummer sperrt keine Bestellmail desselben Absenders', async () => {
  const s = shopStand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('x1', '07:00:00', { adresse: SHOP, betreff: 'Hinweis zum Shop' });
  s.kundenmail('b1', '08:00:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
  s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('x1'); await a.klick('erledigt');
  assert.equal(s.gespeichert(SHOP)?.stand?.art, 'erledigt', 'Vorgang am Absender');
  s.stelle('09:10:00'); await b.oeffne('b1');
  const r = await s.post.verschieben({ id: 'b1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null });
  assert.equal(r.art, 'papierkorb', 'ein Klick, keine Dauersperre');
});

test('LP7 Runde 2: Kollege hat eine Bestellmail übernommen: Papierkorb fragt wie „Erledigt“', async () => {
  const s = shopStand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('b1', '08:00:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
  s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('b1'); await b.oeffne('b1');
  s.stelle('09:05:00'); await a.klick('uebernehmen');
  assert.deepEqual([s.gespeichert(KUNDE)?.wer, s.gespeichert(SHOP)], ['Person A', null], 'Vorgang beim Bestellkunden');
  s.stelle('09:06:00');
  const klick = b.kunde?.vorgang?.klick ?? null;
  const erledigt = await fehlerVon(s.post.vorgang({ id: 'b1', aktion: 'erledigt', wer: 'Person B', platz: P2, gesehen: b.gesehen(), klick }));
  const korb = await fehlerVon(s.post.verschieben({ id: 'b1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick }));
  assert.deepEqual([erledigt?.status, korb?.status], [409, 409]);
  assert.equal(korb.message, erledigt.message);
  assert.ok(s.mails.has('b1'));
});

test('LP7 Runde 2: unsere eigene gesendete Mail geht ohne „Ich bin“ und trotz Vorgang eines Kollegen mit einem Klick weg', async () => {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('m1', '08:00:00');
  s.stelle('09:00:00'); await a.oeffne('m1'); await a.antworte('antwort-a-lp7-0001');
  assert.equal(s.gespeichert().wer, 'Person A');
  const aus = [...s.mails.values()].find(x => x.vonUns);
  s.stelle('09:05:00'); await s.stand(); await b.oeffne(aus.id);
  const r = await s.post.verschieben({ id: aus.id, ziel: 'Papierkorb', wer: null, platz: P2, klick: null });
  assert.equal(r.art, 'papierkorb');
  assert.equal(r.erledigt, undefined);
  assert.equal(s.gespeichert().wer, 'Person A', 'Vorgang unverändert');
});

test('LP7 Vorabprüfung allein: bei Rückfrage wird das Postfach gar nicht erst angefasst', async () => {
  const s = await kollegeUebernimmt(KUNDE);
  s.verschiebeAufrufe = 0;
  const korb = await fehlerVon(s.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: s.b.kunde?.vorgang?.klick ?? null }));
  assert.equal(korb?.status, 409);
  assert.equal(s.verschiebeAufrufe, 0, 'keine Anmeldung am Postfach, kein Verschiebeversuch');
});

test('LP7 Prüfung im Verschieben allein: Ziel, das erst das Postfach als Papierkorb erkennt, fragt ebenso', async () => {
  const s = await kollegeUebernimmt(KUNDE);
  s.korbOrdner = ['Ablage alt'];
  const korb = await fehlerVon(s.post.verschieben({ id: 'm1', ziel: 'Ablage alt', wer: 'Person B', platz: P2, klick: s.b.kunde?.vorgang?.klick ?? null }));
  assert.equal(korb?.status, 409);
  assert.equal(s.verschiebeAufrufe, 1, 'die Vorabprüfung kannte das Ziel nicht');
  assert.ok(s.mails.has('m1'), 'nichts verschoben');
  assert.equal(s.gespeichert().wer, 'Person A');
});

test('LP7 Mailübersicht nicht lesbar und Mail nicht geöffnet: Papierkorb verschiebt nicht ungeprüft', async () => {
  const s = await kollegeUebernimmt(KUNDE);
  s.neustart();
  s.uebersichtKaputt = true;
  const korb = await fehlerVon(s.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: null }));
  assert.equal(korb?.status, 503);
  assert.match(korb.message, /noch nicht verschoben\. Bitte die Mail neu anklicken/);
  assert.ok(s.mails.has('m1'));
  // Wieder lesbar: die gewohnte Rückfrage.
  s.uebersichtKaputt = false;
  assert.equal((await fehlerVon(s.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: null })))?.status, 409);
  // In einen Ordner legen geht auch ohne Übersicht (schließt nichts ab).
  s.neustart(); s.uebersichtKaputt = true;
  assert.equal((await s.post.verschieben({ id: 'm1', ziel: 'Kunden', wer: 'Person B', platz: P2, klick: null })).art, 'ordner');
});

// ---------- LP-LUECKEN-5 (Pruefung PR 3549) ----------
test('LP5 Nachtrag kommt beim „Rückruf“-Klick: öffnet ihn danach jemand und übergibt oder löst ab, gilt der Rückruf-Tag nicht, der Kunde bleibt in „zu tun“', async () => {
  for (const folge of ['uebergeben', 'abloesen']) {
    const s = pruefstand();
    const a = s.platz('Person A', { platz: P1 });
    const b = s.platz('Person B', { platz: P2 });
    s.kundenmail('m1', '08:00:00');
    s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('m1');
    s.kundenmail('n1', '09:02:00', { betreff: 'Nachtrag' });
    s.stelle('09:03:00'); await a.klick('rueckruf', { nachfassenAm: TAG });
    assert.deepEqual(reihe(await s.stand()), ['wir', 'Antwort da', null, false], 'der Nachtrag ist offen');
    s.stelle('10:00:00');
    const p = folge === 'abloesen' ? b : a;
    await p.oeffne('n1');
    await p.klick(folge, folge === 'uebergeben' ? { an: 'Person B', text: 'bitte' } : {});
    assert.deepEqual(reihe(await s.stand()), ['wir', null, null, false], `${folge}: nicht "wieder melden am ${TAG}"`);
  }
});

test('LP5 Gegenprobe: Rückruf nach dem Öffnen des Nachtrags, danach übergeben: der Tag gilt weiter', async () => {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  s.kundenmail('m1', '08:00:00'); s.kundenmail('n1', '09:02:00', { betreff: 'Nachtrag' });
  s.stelle('09:03:00'); await a.oeffne('n1');
  await a.klick('rueckruf', { nachfassenAm: TAG });
  assert.deepEqual(reihe(await s.stand()), ['wir', null, TAG, true]);
  s.stelle('10:00:00'); await a.klick('uebergeben', { an: 'Person B', text: 'bitte' });
  assert.deepEqual(reihe(await s.stand()), ['wir', null, TAG, true], 'Übergeben ändert den Tag nicht');
});

test('LP5 Zeile in der Übersicht nennt mehrere neue Kundenmails seit unserem letzten Schritt; nach der Antwort nicht mehr', async () => {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:30:00');
  s.stelle('09:00:00');
  const [z] = await a.uebersicht();
  assert.equal(z.neueMails, 2);
  assert.ok(statusTeile(z, { ich: 'Person A', jetzt: new Date(z.stand.am) }).some(t => t.text === '2 neue Mails'));
  await a.oeffne('m2'); await a.antworte('antwort-a-lp5-0001');
  s.stelle('09:05:00');
  const [nachher] = await a.uebersicht();
  assert.equal(nachher.neueMails, undefined);
  assert.equal(statusTeile(nachher, { ich: 'Person A' }).some(t => /neue Mails/.test(t.text)), false);
  // Eine einzelne neue Mail ist der Normalfall und steht nicht extra da.
  s.kundenmail('m3', '09:10:00'); s.stelle('09:11:00');
  assert.equal((await a.uebersicht())[0].neueMails, undefined);
});

test('LP5 Mail ohne Kennzeichen „gelesen“ (hier: Suche ohne Kennzeichen) an einem anderen Platz geöffnet: zählt nicht mehr als ungeöffnet; nach einem Neustart wieder', async () => {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('m1', '08:00:00'); s.kundenmail('m2', '08:30:00');
  s.stelle('09:00:00');
  await b.oeffne('m2');
  const frage = p => ungeoeffneteMails({ verlauf: p.kunde.verlauf, eintraege: p.kunde.vorgang?.eintraege || [], offen: p.mail.id }).ungeoeffnet;
  assert.equal(b.kunde.verlauf.find(x => x.id === 'm1').gelesen, undefined, 'ohne Kennzeichen');
  assert.equal(frage(b), 1, 'niemand hat m1 geöffnet: die Ansicht fragt');
  await a.oeffne('m1');
  await b.oeffne('m2');
  assert.equal(b.kunde.verlauf.find(x => x.id === 'm1').gelesen, true, 'Person A hat m1 in der Ladenpost geöffnet');
  assert.equal(frage(b), 0);
  s.neustart();
  await b.oeffne('m2');
  assert.equal(frage(b), 1, 'nach einem Neustart weiss der Dienst es nicht mehr: lieber einmal zu oft gefragt');
});

// ---------- LP-LUECKEN-5, Korrektur nach der Pruefung von PR 3553 ----------
test('LP5 Nachtrag beim Schreiben, die Zeile öffnet danach unsere eigene Mail: vor „Erledigt“ fragt die Ansicht weiter', async () => {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('m1', '08:00:00');
  s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('m1');
  s.kundenmail('n1', '09:02:00', { betreff: 'Nachtrag' });
  s.stelle('09:05:00'); await a.antworte('antwort-a-lp5-0101');
  assert.deepEqual(reihe(await s.stand()).slice(0, 2), ['wir', 'Antwort da']);
  await b.uebersicht();
  const id = b.zeile(KUNDE).id;
  await b.oeffne(id);
  assert.equal(b.kunde.verlauf.find(x => x.id === id)?.art, 'aus', 'die Zeile führt zu unserer eigenen Mail');
  assert.deepEqual(ungeoeffneteMails({ verlauf: b.kunde.verlauf, eintraege: b.kunde.vorgang?.eintraege || [], offen: id }), { neu: 1, ungeoeffnet: 1, ids: ['n1'] }, 'der Nachtrag ist ungeöffnet');
});

test('LP5 Zwei Kundenmails in derselben Sekunde, eine offen: die andere zählt als ungeöffnet', async () => {
  const s = pruefstand();
  const a = s.platz('Person A', { platz: P1 });
  s.kundenmail('m1', '08:30:00'); s.kundenmail('m2', '08:30:00');
  s.stelle('09:00:00');
  for (const id of ['m1', 'm2']) {
    const t = pruefstand();
    const p = t.platz('Person A', { platz: P1 });
    t.kundenmail('m1', '08:30:00'); t.kundenmail('m2', '08:30:00'); t.stelle('09:00:00');
    await p.oeffne(id);
    assert.equal(ungeoeffneteMails({ verlauf: p.kunde.verlauf, eintraege: p.kunde.vorgang?.eintraege || [], offen: id }).ungeoeffnet, 1, `offen ${id}`);
  }
  // Beide geöffnet: keine Frage.
  await a.oeffne('m1'); await a.oeffne('m2');
  assert.equal(ungeoeffneteMails({ verlauf: a.kunde.verlauf, eintraege: a.kunde.vorgang?.eintraege || [], offen: 'm2' }).ungeoeffnet, 0);
});

// ---------- P3-Reste vor dem 28.12. (Pruefung PR 3565 Runde 2; Ablage und "Beantwortet" fallen beide aus) ----------
test('P3 Neustart: eine übernommene Bestellmail prüft weiter beim Bestellkunden, auch ohne neues Öffnen', async () => {
  const s = shopStand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('b1', '08:00:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
  s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('b1'); await b.oeffne('b1');
  s.stelle('09:05:00'); await a.klick('uebernehmen');
  assert.equal(s.gespeichert(KUNDE)?.wer, 'Person A');
  s.neustart();
  s.stelle('09:06:00');
  const korb = await fehlerVon(s.post.verschieben({ id: 'b1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null }));
  assert.equal(korb?.status, 409, 'nach dem Neustart zählt nicht der Absender');
  assert.ok(s.mails.has('b1'));
});

test('P3 Neustart: ein abgehakter Shop-Hinweis sperrt keine Bestellmail desselben Absenders', async () => {
  const s = shopStand();
  const a = s.platz('Person A', { platz: P1 });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('x1', '07:00:00', { adresse: SHOP, betreff: 'Hinweis zum Shop' });
  s.kundenmail('b1', '08:00:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
  s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('x1'); await a.klick('erledigt');
  s.stelle('09:10:00'); await b.oeffne('b1');
  s.neustart();
  const r = await s.post.verschieben({ id: 'b1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null });
  assert.equal(r.art, 'papierkorb', 'ein Klick, auch nach dem Neustart');
});

test('P3 Kundenakte nicht lesbar: „In Ordner legen“ geht, der Papierkorb sagt es klar und verschiebt nicht', async () => {
  let kaputt = false;
  const s = pruefstand({
    akte: [{ key: 'k1', bestellungen: [{ name: '#1234' }] }],
    kundenDetail: ({ key }) => { if (kaputt) throw new Error('Zeitlimit'); return key === 'k1' ? { verfuegbar: true, kunde: { kunde: { email: KUNDE, name: 'Testkunde' }, auftraege: [], bestellungen: [] }, bestellungen: [], auftraege: [], verlauf: [] } : { verfuegbar: false }; },
  });
  const b = s.platz('Person B', { platz: P2 });
  s.kundenmail('b1', '08:00:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
  s.kundenmail('b2', '08:10:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
  s.stelle('09:00:00'); await b.oeffne('b1'); await b.oeffne('b2');
  kaputt = true;
  assert.equal((await s.post.verschieben({ id: 'b1', ziel: '02 Anfragen', wer: 'Person B', platz: P2 })).art, 'ordner');
  const korb = await fehlerVon(s.post.verschieben({ id: 'b2', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null }));
  assert.equal(korb?.status, 503);
  assert.match(korb.message, /noch nicht verschoben/);
  assert.ok(s.mails.has('b2'));
});

for (const neustart of [false, true]) {
  test(`P3 Ablage und „Beantwortet“ fallen aus: derselbe Name im zweiten Reiter wird gefragt${neustart ? ', auch nach einem Neustart' : ''}`, async () => {
    const s = pruefstand({ ablageFehlt: true });
    s.kundenmail('m1', '09:00:00');
    const r1 = s.platz('Person A', { platz: P1 }); const r2 = s.platz('Person A', { platz: P1 });
    await r1.oeffne('m1'); await r2.oeffne('m1');
    s.stelle('10:01:00'); assert.equal((await r1.antworte('antwort-r1-000001')).gesendet, true);
    if (neustart) s.neustart();
    s.stelle('10:05:00');
    const e = await fehlerVon(r2.antworte('antwort-r2-000001'));
    assert.equal(e?.status, 409);
    assert.match(e.message, /um 11:01 Uhr schon eine Antwort rausgegangen \(unter deinem Namen, vielleicht aus einem anderen Fenster\)/);
    assert.equal(s.versand.length, 1, 'nur eine Antwort raus');
    // Bewusst bestaetigt: genau die zweite geht raus.
    assert.equal((await r2.antworte('antwort-r2-000001', { bestaetigt: e.extra.konflikt })).gesendet, true);
    assert.equal(s.versand.length, 2);
    // Eine andere Mail desselben Kunden fragt deswegen nicht.
    s.kundenmail('m2', '10:10:00');
    s.stelle('10:12:00'); await r1.oeffne('m2');
    assert.equal((await r1.antworte('antwort-r1-000002')).gesendet, true);
  });
}

// ---------- Pruefung PR 3574: P3-1 bis P3-4 ----------
for (const neustart of [false, true]) {
  test(`P3574-1 Bestelldaten fehlen: übernommene Bestellmail bleibt liegen${neustart ? ' (nach Neustart)' : ''}, andere Mails gehen mit einem Klick`, async () => {
    const s = shopStand();
    const a = s.platz('Person A', { platz: P1 });
    const b = s.platz('Person B', { platz: P2 });
    s.kundenmail('b1', '08:00:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
    s.kundenmail('x1', '08:05:00', { adresse: SHOP, betreff: 'Hinweis zum Shop' });
    s.kundenmail('k1', '08:10:00', { adresse: 'andere@example.com', betreff: 'Frage' });
    s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('b1'); await b.oeffne('b1'); await b.oeffne('x1'); await b.oeffne('k1');
    s.stelle('09:05:00'); await a.klick('uebernehmen');
    s.bestelldatenFehlen = true;
    if (neustart) s.neustart();
    s.stelle('09:06:00');
    const korb = await fehlerVon(s.post.verschieben({ id: 'b1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null }));
    assert.equal(korb?.status, 503);
    assert.match(korb.message, /Bestelldaten sind gerade nicht lesbar.*noch nicht verschoben/);
    assert.ok(s.mails.has('b1'));
    // Keine Dauersperre: Shop-Mail ohne Bestellnummer und gewoehnliche Mail gehen weiter mit einem Klick.
    assert.equal((await s.post.verschieben({ id: 'x1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: null })).art, 'papierkorb');
    assert.equal((await s.post.verschieben({ id: 'k1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: null })).art, 'papierkorb');
  });
}

/** Zwei oder drei Reiter derselben Person am selben Platz; Ablage und "Beantwortet" fallen aus. */
const reiter = (n, mehr = {}) => {
  const s = pruefstand({ ablageFehlt: true, ...mehr });
  s.kundenmail('m1', '09:00:00');
  return { s, r: Array.from({ length: n }, () => s.platz('Person A', { platz: P1 })) };
};

test('P3574-2 Drei Reiter: eine alte Bestätigung deckt keine spätere Antwort', async () => {
  const { s, r: [r1, r2, r3] } = reiter(3);
  for (const x of [r1, r2, r3]) await x.oeffne('m1');
  s.stelle('10:01:00'); await r1.antworte('antwort-r1-000001');
  s.stelle('10:02:00'); const e2 = await fehlerVon(r2.antworte('antwort-r2-000001'));
  s.stelle('10:03:00'); const e3 = await fehlerVon(r3.antworte('antwort-r3-000001'));
  assert.deepEqual([e2?.status, e3?.status], [409, 409]);
  assert.equal((await r3.antworte('antwort-r3-000001', { bestaetigt: e3.extra.konflikt })).gesendet, true);
  s.stelle('10:04:00');
  const noch = await fehlerVon(r2.antworte('antwort-r2-000001', { bestaetigt: e2.extra.konflikt }));
  assert.equal(noch?.status, 409, 'die Antwort von Reiter 3 ist neu');
  assert.match(noch.message, /um 11:03 Uhr schon eine Antwort rausgegangen/);
  assert.equal(s.versand.length, 2);
});

test('P3574-3 Nach „Ist angekommen“ fragt der zweite Reiter weiter nach', async () => {
  const { s, r: [r1, r2] } = reiter(2);
  await r1.oeffne('m1'); await r2.oeffne('m1');
  s.stelle('10:01:00'); s.versandUnklar();
  assert.equal((await fehlerVon(r1.antworte('antwort-r1-000001')))?.status, 503);
  await r1.klick('versand-angekommen');
  s.stelle('10:05:00');
  const e = await fehlerVon(r2.antworte('antwort-r2-000001'));
  assert.equal(e?.status, 409);
  assert.match(e.message, /schon eine Antwort rausgegangen/);
});

test('P3574-3 Antwort an eine andere Adresse: der zweite Reiter wird trotzdem gefragt', async () => {
  const { s, r: [r1, r2] } = reiter(2);
  await r1.oeffne('m1'); await r2.oeffne('m1');
  s.stelle('10:01:00'); await r1.antworte('antwort-r1-000001');
  s.stelle('10:05:00');
  const e = await fehlerVon(r2.antworte('antwort-r2-000001', { an: 'zweite@example.com' }));
  assert.equal(e?.status, 409);
  assert.match(e.message, /schon eine Antwort rausgegangen/);
  assert.equal(s.versand.length, 1);
});

test('P3574-4 Ins Archiv verschoben und neu geöffnet: dieselbe Mail (Message-ID) fragt nach', async () => {
  const { s, r: [r1, r2] } = reiter(2);
  await r1.oeffne('m1');
  s.stelle('10:01:00'); await r1.antworte('antwort-r1-000001');
  await s.post.verschieben({ id: 'm1', ziel: '05 Archiv', wer: 'Person A', platz: P1 });
  assert.ok(s.mails.has('m1-05 Archiv'));
  s.stelle('10:05:00'); await r2.oeffne('m1-05 Archiv');
  const e = await fehlerVon(r2.antworte('antwort-r2-000001'));
  assert.equal(e?.status, 409);
  assert.match(e.message, /schon eine Antwort rausgegangen/);
  assert.equal(s.versand.length, 1);
});

// ---------- Pruefung PR 3575: offene P3 ----------
test('P3575-a Unklarer Versand, zweiter Reiter antwortet an eine andere Adresse: Rückfrage „ob sie rausging, ist unklar“', async () => {
  const { s, r: [r1, r2] } = reiter(2);
  await r1.oeffne('m1'); await r2.oeffne('m1');
  s.stelle('10:01:00'); s.versandUnklar();
  assert.equal((await fehlerVon(r1.antworte('antwort-r1-000001')))?.status, 503);
  s.stelle('10:05:00');
  const e = await fehlerVon(r2.antworte('antwort-r2-000001', { an: 'zweite@example.com' }));
  assert.equal(e?.status, 409);
  assert.match(e.message, /ob sie rausging, ist unklar/);
  assert.equal(s.versand.filter(x => !x.unklar).length, 0, 'keine Mail raus');
  // Bewusst bestaetigt: dann geht sie raus.
  assert.equal((await r2.antworte('antwort-r2-000001', { an: 'zweite@example.com', bestaetigt: e.extra.konflikt })).gesendet, true);
});

for (const [art, schalter] of [['fehlen', 'bestelldatenFehlen'], ['sind ein leerer Export', 'bestellexportLeer']]) {
  test(`P3575 Bestelldaten ${art}: Papierkorb und „Erledigt“ lassen eine übernommene Bestellmail liegen, andere Mails nicht`, async () => {
    const s = shopStand();
    const a = s.platz('Person A', { platz: P1 });
    const b = s.platz('Person B', { platz: P2 });
    s.kundenmail('b1', '08:00:00', { adresse: SHOP, betreff: 'Bestellung #1234' });
    s.kundenmail('x1', '08:05:00', { adresse: SHOP, betreff: 'Hinweis zum Shop' });
    s.stelle('09:00:00'); await a.uebersicht(); await a.oeffne('b1'); await b.oeffne('b1'); await b.oeffne('x1');
    s.stelle('09:05:00'); await a.klick('uebernehmen');
    const vorher = s.gespeichert(KUNDE);
    s[schalter] = true;
    s.stelle('09:06:00');
    await b.oeffne('b1');
    const korb = await fehlerVon(s.post.verschieben({ id: 'b1', ziel: 'Papierkorb', wer: 'Person B', platz: P2, klick: b.kunde?.vorgang?.klick ?? null }));
    assert.equal(korb?.status, 503);
    assert.match(korb.message, /Bestelldaten sind gerade nicht lesbar/);
    assert.ok(s.mails.has('b1'));
    const erledigt = await fehlerVon(b.klick('erledigt'));
    assert.equal(erledigt?.status, 503);
    assert.match(erledigt.message, /Bestelldaten sind gerade nicht lesbar/);
    // Beide Meldungen nennen den Ausweg, und er geht wirklich (Pruefung PR 3582).
    for (const e of [korb, erledigt]) assert.match(e.message, /Über „In Ordner legen“ kannst du die Mail trotzdem einsortieren\. Bitte dem Inhaber Bescheid geben\.$/);
    assert.equal((await s.post.verschieben({ id: 'b1', ziel: '02 Anfragen', wer: 'Person B', platz: P2 })).art, 'ordner');
    assert.ok(!s.mails.has('b1'));
    assert.deepEqual([s.gespeichert(KUNDE), s.gespeichert(SHOP)], [vorher, null], 'nichts eingetragen');
    // Keine Dauersperre: die Shop-Mail ohne Bestellnummer geht mit einem Klick.
    await b.oeffne('x1');
    assert.equal((await b.klick('erledigt'))?.stand?.art, 'erledigt');
  });
}
