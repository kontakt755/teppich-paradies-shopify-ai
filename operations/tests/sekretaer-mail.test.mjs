// Mails des Sekretaers (operations/lib/sekretaer-mail.mjs) - nur erfundene Daten (example.invalid).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  antwortZiel, empfaengerAnzeige, entscheidungenDir, erkenneMailBefehl, legeVorschlagAn, leseMailKnopf, leseVorschlag, mailJournalPfad,
  markiereMailGemeldet, merkeMailEntscheidung, offeneMailRueckmeldungen, verarbeiteMailEntscheidungen, vorschauKnoepfe, vorschauText,
  vorschlaegeDir, zerlegeMailDatei,
} from '../lib/sekretaer-mail.mjs';
import { SmtpFehler, baueNachricht } from '../lib/smtp.mjs';
import { versandTextFehler } from '../lib/routine-wache.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { frageEinreihen, frageLesen } from '../lib/sekretaer-fragen.mjs';
import { main as antwortMain } from '../scripts/sekretaer-antwort.mjs';

const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sek-mail-'));
const JETZT = new Date('2026-12-08T10:00:00.000Z');
const TEXT = 'Guten Tag Herr Testkunde,\n\nIhre Ware ist da, Sie können sie ab Freitag abholen.\n\nMit freundlichen Grüßen\nTeppich Paradies';
const KOPF = [
  'From: Max Testkunde <max@kunde.example.invalid>',
  'Subject: =?utf-8?B?SWhyZSBCZXN0ZWxsdW5nICMxMjg1IOKAkyBGcmFnZQ==?=',
  'Message-ID: <orig-2@kunde.example.invalid>',
  'References: <orig-1@kunde.example.invalid>',
  '',
].join('\r\n');
const ZUGANG = { zugang: { host: 'smtp.example.invalid', port: 465, benutzer: 'x', passwort: 'test-passwort', absender: 'kontakt@teppich-paradies.net', absenderName: 'Teppich Paradies' } };
const vorschlag = (privat, extra = {}) => legeVorschlagAn(privat, {
  an: 'max@kunde.example.invalid', anzeige: 'Testkunde · kunde.example.invalid', betreff: 'Re: Ihre Bestellung #1285', text: TEXT,
  ziel: '<orig-2@kunde.example.invalid>', quelle: 'antwort', inReplyTo: '<orig-2@kunde.example.invalid>', references: ['<orig-1@kunde.example.invalid>', '<orig-2@kunde.example.invalid>'], ...extra,
}, { jetzt: JETZT });

test('Ziel einer Antwort: Antwort-an vor Absender, nie wir selbst, nie automatische Absender; Re: und Verweise', () => {
  const z = antwortZiel(KOPF);
  assert.equal(z.an, 'max@kunde.example.invalid');
  assert.equal(z.betreff, 'Re: Ihre Bestellung #1285 – Frage');
  assert.equal(z.inReplyTo, '<orig-2@kunde.example.invalid>');
  assert.deepEqual(z.references, ['<orig-1@kunde.example.invalid>', '<orig-2@kunde.example.invalid>']);
  // Shopify-Kontaktformular: Absender Shopify, Kunde im Antwort-an.
  const shop = antwortZiel('From: Shopify <mailer@shopify.com>\r\nReply-To: Erika Muster <erika@kunde.example.invalid>\r\nSubject: AW: Anfrage\r\n\r\n');
  assert.equal(shop.an, 'erika@kunde.example.invalid');
  assert.equal(shop.betreff, 'AW: Anfrage');
  assert.throws(() => antwortZiel('From: Wir <kontakt@teppich-paradies.net>\r\nSubject: x\r\n\r\n'), /von uns selbst/);
  assert.throws(() => antwortZiel('From: Shop <no-reply@lieferant.example.invalid>\r\nSubject: x\r\n\r\n'), /automatischen Absender/);
  assert.throws(() => antwortZiel('Subject: x\r\n\r\n'), /keine Absenderadresse/);
  assert.equal(empfaengerAnzeige('Max Testkunde', 'max@kunde.example.invalid'), 'Testkunde · kunde.example.invalid');
  assert.equal(empfaengerAnzeige('Muster Boden GmbH', 'info@lieferant.example.invalid'), 'Muster Boden GmbH · lieferant.example.invalid');
  assert.deepEqual(zerlegeMailDatei('Betreff: Ihre Ware\n\nGuten Tag'), { betreff: 'Ihre Ware', text: 'Guten Tag' });
  assert.deepEqual(zerlegeMailDatei('Guten Tag'), { betreff: null, text: 'Guten Tag' });
});

test('SMTP: Antwort-Kopfzeilen fuer denselben Verlauf, ungueltige Verweise abgelehnt', () => {
  const n = baueNachricht({ von: 'kontakt@teppich-paradies.net', an: 'max@kunde.example.invalid', betreff: 'Re: x', text: 'x', inReplyTo: '<a@b>', references: ['<z@b>', '<a@b>'] });
  assert.match(n.daten, /\r\nIn-Reply-To: <a@b>\r\n/);
  assert.match(n.daten, /\r\nReferences: <z@b>\r\n <a@b>\r\n/);
  assert.doesNotMatch(baueNachricht({ von: 'kontakt@teppich-paradies.net', an: 'max@kunde.example.invalid', betreff: 'x', text: 'x' }).daten, /In-Reply-To/);
  assert.throws(() => baueNachricht({ von: 'kontakt@teppich-paradies.net', an: 'max@kunde.example.invalid', betreff: 'x', text: 'x', references: ['kaputt\r\nBcc: x@y'] }), /ungültig/);
  const lang = Array.from({ length: 25 }, (_, i) => `<r${i}@b>`);
  assert.match(baueNachricht({ von: 'kontakt@teppich-paradies.net', an: 'max@kunde.example.invalid', betreff: 'x', text: 'x', references: lang }).daten, /References: <r5@b>/, 'lange Ketten werden gekuerzt, nicht abgelehnt');
});

test('Textregeln fuer gesendete Mails: Termin erlaubt, Platzhalter, Preise und fremde Links nicht', () => {
  assert.equal(versandTextFehler({ betreff: 'Re: x', text: TEXT }), null);
  assert.match(versandTextFehler({ betreff: 'x', text: TEXT.replace('ab Freitag', '[Lieferzeit prüfen]') }), /Platzhalter/);
  assert.match(versandTextFehler({ betreff: 'x', text: TEXT.replace('ab Freitag', 'für 59,90 €') }), /Preise/);
  assert.match(versandTextFehler({ betreff: 'x', text: `${TEXT}\nhttps://fremd.example.invalid` }), /teppich-paradies\.net/);
  assert.match(versandTextFehler({ betreff: 'x', text: 'Hallo,\n\nTeppich Paradies' }), /Guten Tag/);
});

test('Befehle: M3 ja/nein/nochmal/zeigen, Knopf mit Kennung; Aenderungswuensche gehen an die KI', () => {
  const f = t => JSON.stringify(erkenneMailBefehl(t));
  assert.equal(f('M3 ja'), '{"nr":3,"aktion":"ja"}');
  assert.equal(f('m 3 senden!'), '{"nr":3,"aktion":"ja"}');
  assert.equal(f('M3 ja bitte'), '{"nr":3,"aktion":"ja"}');
  assert.equal(f('M3 nein'), '{"nr":3,"aktion":"nein"}');
  assert.equal(f('M3 nochmal'), '{"nr":3,"aktion":"nochmal"}');
  assert.equal(f('M3'), '{"nr":3,"aktion":"zeigen"}');
  assert.equal(f('M3?'), '{"nr":3,"aktion":"zeigen"}');
  for (const t of ['M3 ja?', 'M3 senden?', 'M3 kürzer', 'M3 ja, aber ohne den zweiten Satz', 'Mail an Müller', 'B3 ja', '#1285 ist da']) assert.equal(erkenneMailBefehl(t), null, t);
  assert.deepEqual(leseMailKnopf('mail:3:0a1b2c3d:ja'), { nr: 3, id: '0a1b2c3d', aktion: 'ja' });
  assert.equal(leseMailKnopf('mail:3:0a1b2c3d:nochmal'), null);
  assert.equal(leseMailKnopf('pe:1:ja'), null);
});

test('Vorschlag: Nummern steigen und werden nie wiederverwendet, Pruefung der Angaben, Vorschau ohne Adresse', () => {
  const privat = privatOrdner();
  const v1 = vorschlag(privat);
  const v2 = vorschlag(privat, { ziel: 'bestellung:1286' });
  assert.deepEqual([v1.kennung, v2.kennung], ['M1', 'M2']);
  assert.equal(fs.statSync(path.join(vorschlaegeDir(privat), 'M1.json')).mode & 0o777, 0o600);
  fs.rmSync(path.join(vorschlaegeDir(privat), 'M2.json'));
  assert.equal(vorschlag(privat).kennung, 'M3', 'M2 wird nach dem Loeschen nicht neu vergeben');
  assert.throws(() => vorschlag(privat, { an: 'kontakt@teppich-paradies.net' }), /Empfänger/);
  assert.throws(() => vorschlag(privat, { an: 'mailer@shopify.com' }), /Empfänger/);
  assert.throws(() => vorschlag(privat, { betreff: '' }), /Betreff/);
  assert.throws(() => vorschlag(privat, { inReplyTo: 'kaputt' }), /Verweis/);
  const text = vorschauText(leseVorschlag(privat, 1));
  assert.match(text, /^Mail-Vorschlag M1 an Testkunde · kunde\.example\.invalid \(Antwort im selben Verlauf\)\nBetreff: Re: Ihre Bestellung #1285/);
  assert.doesNotMatch(text, /max@kunde/);
  assert.match(text, /„M1 ja“/);
  assert.deepEqual(vorschauKnoepfe(v1)[0].map(k => k.callback_data), [`mail:1:${v1.id}:ja`, `mail:1:${v1.id}:nein`]);
});

test('Entscheidung ablegen: unbekannt, alter Knopf, zeigen, ja einmalig je Nachricht', () => {
  const privat = privatOrdner();
  const v = vorschlag(privat);
  assert.match(merkeMailEntscheidung(privat, { nr: 9, aktion: 'ja', herkunft: 'tg1' }).text, /M9 kenne ich nicht/);
  assert.match(merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', id: 'ffffffff', herkunft: 'k1' }).text, /alten Vorschlag/);
  const z = merkeMailEntscheidung(privat, { nr: 1, aktion: 'zeigen' });
  assert.equal(z.zeigen, true);
  assert.equal(z.vorschlag.id, v.id);
  const r = merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'tg2', jetzt: JETZT });
  assert.equal(r.neu, true);
  assert.match(r.text, /M1: wird gesendet/);
  assert.equal(merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'tg2', jetzt: JETZT }).neu, false);
  assert.deepEqual(fs.readdirSync(entscheidungenDir(privat)), ['e-tg2.json']);
});

function senderAttrappe(privat, fehler = []) {
  const gesendet = [];
  const mailSenden = async (zugang, mail) => {
    // Journal steht vor SMTP auf „sendet“.
    const j = JSON.parse(fs.readFileSync(mailJournalPfad(privat), 'utf8'));
    assert.equal(Object.values(j.mails).find(x => x.messageId === mail.messageId)?.status, 'sendet');
    const f = fehler.shift();
    if (f) throw f;
    gesendet.push(mail);
  };
  return { gesendet, mailSenden };
}
const lauf = (privat, s, extra = {}) => verarbeiteMailEntscheidungen({ privat, jetzt: JETZT, zugangLesen: () => ZUGANG, mailSenden: s.mailSenden, textFehler: v => versandTextFehler(v), ...extra });

test('Senden: nach Ja genau einmal, im selben Verlauf; zweites Ja sendet nicht erneut; Rueckmeldung bis zur Zustellung offen', async () => {
  const privat = privatOrdner();
  vorschlag(privat);
  const s = senderAttrappe(privat);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'tg1', jetzt: JETZT });
  const r = await lauf(privat, s);
  assert.equal(s.gesendet.length, 1);
  const m = s.gesendet[0];
  assert.deepEqual([m.an, m.betreff, m.inReplyTo, m.von.adresse], [['max@kunde.example.invalid'], 'Re: Ihre Bestellung #1285', '<orig-2@kunde.example.invalid>', 'kontakt@teppich-paradies.net']);
  assert.match(r.ergebnisse[0].text, /M1: gesendet an Testkunde/);
  assert.deepEqual(fs.readdirSync(entscheidungenDir(privat)), []);
  // Zweites Ja: schon der Abholer sagt „schon gesendet“ und legt nichts ab.
  const r2 = merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'k2', jetzt: JETZT });
  assert.match(r2.text, /schon gesendet/);
  assert.equal((await lauf(privat, s)).ergebnisse.length, 0);
  assert.equal(s.gesendet.length, 1);
  assert.equal(offeneMailRueckmeldungen(privat).length, 1);
  assert.equal(markiereMailGemeldet(privat, offeneMailRueckmeldungen(privat).map(e => e.id), JETZT), 1);
  assert.deepEqual(offeneMailRueckmeldungen(privat), []);
  // Dieselbe Telegram-Nachricht noch einmal zugestellt: das Journal faengt sie ab.
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'tg1', jetzt: JETZT });
  assert.equal((await lauf(privat, s)).ergebnisse.length, 0);
  assert.equal(fs.statSync(mailJournalPfad(privat)).mode & 0o777, 0o600);
});

test('Senden: Ablehnung vor der Uebergabe = nichts raus, Ja versucht erneut; Abbruch danach = unklar, nur „nochmal“ sendet', async () => {
  const privat = privatOrdner();
  vorschlag(privat);
  const s = senderAttrappe(privat, [new SmtpFehler('Mailserver lehnt Anmeldung ab (535)', { schritt: 'Anmeldung' }), new SmtpFehler('Verbindung gestört', { schritt: 'verbindung' })]);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'a', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /nicht gesendet – Mailserver lehnt Anmeldung ab.*„M1 ja“ versucht es noch einmal/);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'b', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /nicht sicher bestätigt.*„M1 nochmal“/);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'c', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /unklar – ich sende nicht erneut/);
  assert.equal(s.gesendet.length, 0);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'nochmal', herkunft: 'd', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /M1: gesendet/);
  assert.equal(s.gesendet.length, 1);
});

test('Senden: verworfen ist endgueltig - spaeteres Ja oder alter Knopf sendet nie (Codex-Review #2838)', async () => {
  const privat = privatOrdner();
  const v = vorschlag(privat);
  const s = senderAttrappe(privat);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'nein', herkunft: 'a', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /M1: verworfen/);
  // Liegt trotzdem ein Ja im Eingang (z. B. abgelegt, bevor „nein“ verarbeitet war), sendet der Dienst nicht.
  fs.writeFileSync(path.join(entscheidungenDir(privat), 'e-b.json'), JSON.stringify({ id: 'e-b', nr: 1, vorschlagId: v.id, aktion: 'ja', eingang: JETZT.toISOString() }));
  const r = await lauf(privat, s);
  assert.deepEqual(r.ergebnisse.map(e => /ist verworfen/.test(e.text)), [true]);
  assert.equal(s.gesendet.length, 0);
  assert.match(merkeMailEntscheidung(privat, { nr: 1, aktion: 'zeigen' }).text, /M1 ist verworfen/);
  assert.match(merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'c', jetzt: JETZT }).text, /ist verworfen/, 'Quittung sagt es gleich');
  // Eine verworfene neuere Fassung ersetzt die aeltere nicht.
  const privat2 = privatOrdner();
  vorschlag(privat2); vorschlag(privat2);
  const s2 = senderAttrappe(privat2);
  merkeMailEntscheidung(privat2, { nr: 2, aktion: 'nein', herkunft: 'a', jetzt: JETZT });
  await lauf(privat2, s2);
  merkeMailEntscheidung(privat2, { nr: 1, aktion: 'ja', herkunft: 'b', jetzt: JETZT });
  assert.match((await lauf(privat2, s2)).ergebnisse[0].text, /M1: gesendet/);
});

test('Senden: nach einem Absturz mitten im Versand („sendet“) nur auf „nochmal“ (Codex-Review #2838)', async () => {
  const privat = privatOrdner();
  vorschlag(privat);
  const s = senderAttrappe(privat);
  fs.mkdirSync(path.dirname(mailJournalPfad(privat)), { recursive: true });
  fs.writeFileSync(mailJournalPfad(privat), JSON.stringify({ version: 1, mails: { M1: { status: 'sendet', am: JETZT.toISOString(), messageId: '<alt@teppich-paradies.net>' } }, entscheidungen: {} }));
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'a', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /unklar – ich sende nicht erneut.*„M1 nochmal“/);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'nochmal', herkunft: 'b', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /M1: gesendet/);
  assert.equal(s.gesendet.length, 1);
});

test('Senden: lehnt der Server den Empfaenger ab, erscheint die Adresse nicht in Telegram (Codex-Review #2838)', async () => {
  const privat = privatOrdner();
  vorschlag(privat);
  const s = senderAttrappe(privat, [new SmtpFehler('Mailserver lehnt Empfänger max@kunde.example.invalid ab (550): 5.1.1 <max@kunde.example.invalid> unknown', { schritt: 'Empfänger max@kunde.example.invalid' })]);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'a', jetzt: JETZT });
  const t = (await lauf(privat, s)).ergebnisse[0].text;
  assert.match(t, /M1: nicht gesendet – Mailserver lehnt Empfänger .* ab.*„M1 ja“ versucht es noch einmal/);
  assert.doesNotMatch(t, /max@kunde/);
  assert.doesNotMatch(offeneMailRueckmeldungen(privat)[0].text, /max@kunde/);
});

test('Senden: abgelaufen, ersetzt, Textregel, ohne Postfach, „nochmal“ ohne unklaren Versand - jeweils nichts raus', async () => {
  const privat = privatOrdner();
  vorschlag(privat);
  const s = senderAttrappe(privat);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'nochmal', herkunft: 'b', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /nur nach einem unklaren Versand/);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'c', jetzt: JETZT });
  assert.match((await lauf(privat, s, { jetzt: new Date(JETZT.getTime() + 73 * 3_600_000) })).ergebnisse[0].text, /älter als 3 Tage/);
  vorschlag(privat); // M2, selbes Ziel
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'd', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /durch M2 ersetzt.*„M2 ja“/);
  vorschlag(privat, { ziel: 'bestellung:1290', text: TEXT.replace('ab Freitag', '[Termin]') }); // M3 - Regel greift vor SMTP
  merkeMailEntscheidung(privat, { nr: 3, aktion: 'ja', herkunft: 'e', jetzt: JETZT });
  assert.match((await lauf(privat, s)).ergebnisse[0].text, /M3: nicht gesendet – ein Platzhalter/);
  merkeMailEntscheidung(privat, { nr: 2, aktion: 'ja', herkunft: 'f', jetzt: JETZT });
  assert.match((await lauf(privat, s, { zugangLesen: () => ({ hinweis: 'postfach.json fehlt' }) })).ergebnisse[0].text, /kein Zugang zum Firmenpostfach/);
  assert.equal(s.gesendet.length, 0);
});

const TOKEN = '123456:test-token-mail';
const CHAT = '4242';
function fakeTelegram(updates) {
  const gesendet = []; const aufrufe = [];
  const holen = async (url, opt = {}) => {
    const methode = url.split('/').pop();
    aufrufe.push(methode);
    if (methode === 'getUpdates') { const { offset } = JSON.parse(opt.body); return { ok: true, status: 200, json: async () => ({ ok: true, result: updates.filter(u => u.update_id >= offset) }) }; }
    return { ok: true, status: 200, json: async () => ({ ok: true, result: true }) };
  };
  return { holen, senden: async m => { gesendet.push(m); }, gesendet, aufrufe, telegram: { ok: true, token: TOKEN, chatId: CHAT }, jetzt: () => new Date('2026-12-09T10:00:00Z') };
}
const textNachricht = (update_id, text) => ({ update_id, message: { message_id: update_id * 10, chat: { id: Number(CHAT) }, text } });
const knopf = (update_id, data) => ({ update_id, callback_query: { id: `cq${update_id}`, data, message: { message_id: 77, chat: { id: Number(CHAT) } } } });

test('Telegram: „M1 ja“ und Knopf werden abgelegt und quittiert, „M1“ zeigt die Vorschau mit Knoepfen, alter Knopf nichts', async () => {
  const privat = privatOrdner();
  const v = vorschlag(privat);
  const f = fakeTelegram([textNachricht(1, 'M1'), textNachricht(2, 'M1 ja'), knopf(3, `mail:1:${v.id}:ja`), knopf(4, 'mail:1:ffffffff:ja'), textNachricht(5, 'M1 kürzer bitte')]);
  const r = await auszugAbholen({ privat, iban: 'DE00', ...f, bestell: null, auskunft: () => null });
  assert.equal(r.mails, 4);
  assert.match(f.gesendet[0].text, /^Mail-Vorschlag M1/);
  assert.equal(f.gesendet[0].knoepfe[0][0].callback_data, `mail:1:${v.id}:ja`);
  assert.match(f.gesendet[1].text, /M1: wird gesendet/);
  assert.match(f.gesendet[2].text, /M1: wird gesendet/);
  assert.match(f.gesendet[3].text, /alten Vorschlag/);
  assert.deepEqual(fs.readdirSync(entscheidungenDir(privat)).sort(), ['e-kcq3.json', 'e-tg20.json']);
  assert.equal(f.aufrufe.filter(a => a === 'answerCallbackQuery').length, 2);
  assert.equal(f.aufrufe.filter(a => a === 'editMessageReplyMarkup').length, 2);
  assert.equal(r.fragen, 1, '„M1 kürzer“ ist ein Aenderungswunsch fuer die KI');
});

test('KI-Weg: `mail` zeigt den Vorschlag mit Knoepfen, Empfaenger aus der Mail, beantwortet die Frage; Regeln vor dem Anlegen', async () => {
  const privat = privatOrdner();
  const arbeit = path.join(privat, 'routinen', 'sekretaer-frage', 'arbeit');
  fs.mkdirSync(arbeit, { recursive: true });
  const datei = path.join(arbeit, 'mail.txt');
  fs.writeFileSync(datei, TEXT);
  const frage = frageEinreihen(privat, { text: 'antworte dem Kunden, dass er ab Freitag abholen kann', nachricht: 5, jetzt: JETZT });
  const tg = []; const aus = []; const fehler = []; const gelesen = [];
  const deps = {
    privat, jetzt: () => JETZT, aus: s => aus.push(s), fehler: s => fehler.push(s), telegram: { ok: true, token: TOKEN, chatId: CHAT },
    senden: async m => { tg.push(m); }, zugangLesen: () => ZUGANG, kopfLesen: async (_z, hex) => { gelesen.push(hex); return KOPF; },
    kundeLesen: (_p, nr) => ({ email: 'erika@kunde.example.invalid', name: `Erika Kunde${nr}` }),
  };
  assert.equal(await antwortMain(['mail', '--id', frage.id, '--datei', datei, '--antwort-auf', '19a2b3c4d5e6f701'], deps), 0, fehler.join());
  assert.deepEqual(gelesen, ['19a2b3c4d5e6f701']);
  const v = leseVorschlag(privat, 1);
  assert.deepEqual([v.an, v.betreff, v.quelle, v.frage], ['max@kunde.example.invalid', 'Re: Ihre Bestellung #1285 – Frage', 'antwort', frage.id]);
  assert.match(tg.at(-1).text, /^Mail-Vorschlag M1 an Testkunde/);
  assert.equal(tg.at(-1).knoepfe[0][0].callback_data, `mail:1:${v.id}:ja`);
  assert.equal(frageLesen(privat, frage.id).status, 'beantwortet');
  // Neue Mail an den Kunden einer Bestellung: Betreff Pflicht.
  assert.equal(await antwortMain(['mail', '--id', frage.id, '--datei', datei, '--bestellung', '1285'], deps), 1);
  assert.match(fehler.at(-1), /Betreff/);
  fs.writeFileSync(datei, `Betreff: Ihre Bestellung #1285\n\n${TEXT}`);
  assert.equal(await antwortMain(['mail', '--id', frage.id, '--datei', datei, '--bestellung', '#1285'], deps), 0, fehler.join());
  assert.deepEqual([leseVorschlag(privat, 2).an, leseVorschlag(privat, 2).ziel], ['erika@kunde.example.invalid', 'bestellung:1285']);
  // Regeln: Platzhalter -> kein Vorschlag; beide Ziele -> Fehler; Datei ausserhalb -> Fehler.
  fs.writeFileSync(datei, TEXT.replace('ab Freitag', '[Termin]'));
  assert.equal(await antwortMain(['mail', '--id', frage.id, '--datei', datei, '--antwort-auf', '19a2b3c4d5e6f701'], deps), 1);
  assert.match(fehler.at(-1), /Platzhalter/);
  assert.equal(await antwortMain(['mail', '--id', frage.id, '--datei', datei, '--antwort-auf', '19a2b3c4d5e6f701', '--bestellung', '1285'], deps), 1);
  assert.equal(await antwortMain(['mail', '--id', frage.id, '--datei', '/etc/hosts', '--bestellung', '1285'], deps), 1);
  assert.equal(leseVorschlag(privat, 3), null);
});

test('Aenderungswunsch „M1 kuerzer“ nach einer anderen Antwort: alten Vorschlag lesen, ersetzen; altes Ja sendet nicht (Codex-Review #2838)', async () => {
  const privat = privatOrdner();
  const arbeit = path.join(privat, 'routinen', 'sekretaer-frage', 'arbeit');
  fs.mkdirSync(arbeit, { recursive: true });
  const datei = path.join(arbeit, 'mail.txt');
  const aus = []; const fehler = []; const tg = [];
  const deps = {
    privat, jetzt: () => JETZT, aus: s => aus.push(s), fehler: s => fehler.push(s), telegram: { ok: true, token: TOKEN, chatId: CHAT },
    senden: async m => { tg.push(m); }, zugangLesen: () => ZUGANG, kopfLesen: async () => KOPF,
  };
  const f1 = frageEinreihen(privat, { text: 'antworte dem Kunden', nachricht: 11, jetzt: JETZT });
  fs.writeFileSync(datei, TEXT);
  assert.equal(await antwortMain(['mail', '--id', f1.id, '--datei', datei, '--antwort-auf', '19a2b3c4d5e6f701'], deps), 0, fehler.join());
  // Dazwischen eine ganz andere Frage samt Antwort: der Bezug ist danach nicht mehr die Vorschau.
  const f2 = frageEinreihen(privat, { text: 'Was ist mit #1290?', nachricht: 12, jetzt: JETZT });
  fs.writeFileSync(path.join(arbeit, 'antwort.txt'), '#1290 ist bestellt.');
  assert.equal(await antwortMain(['antworten', '--id', f2.id, '--datei', path.join(arbeit, 'antwort.txt')], deps), 0, fehler.join());
  const f3 = frageEinreihen(privat, { text: 'M1 kürzer', nachricht: 13, jetzt: JETZT });
  assert.equal(await antwortMain(['vorschlag', '--nr', 'M1'], deps), 0);
  const alt = JSON.parse(aus.at(-1));
  assert.deepEqual([alt.kennung, alt.stand, alt.text], ['M1', 'offen', TEXT]);
  assert.doesNotMatch(aus.at(-1), /max@kunde/, 'Vorschlag zeigt nur die Anzeige, nicht die Adresse');
  const kurz = 'Guten Tag Herr Testkunde,\n\nIhre Ware ist da.\n\nMit freundlichen Grüßen\nTeppich Paradies';
  fs.writeFileSync(datei, kurz);
  assert.equal(await antwortMain(['mail', '--id', f3.id, '--datei', datei, '--ersetzt', 'M1'], deps), 0, fehler.join());
  const neu = leseVorschlag(privat, 2);
  const m1 = leseVorschlag(privat, 1);
  assert.deepEqual([neu.an, neu.ziel, neu.inReplyTo, neu.betreff, neu.text], [m1.an, m1.ziel, m1.inReplyTo, m1.betreff, kurz]);
  // Ein spaetes Ja zu M1 sendet nicht, M2 schon.
  const s = senderAttrappe(privat);
  merkeMailEntscheidung(privat, { nr: 1, aktion: 'ja', herkunft: 'x1', jetzt: JETZT });
  merkeMailEntscheidung(privat, { nr: 2, aktion: 'ja', herkunft: 'x2', jetzt: JETZT });
  const r = await lauf(privat, s);
  assert.match(r.ergebnisse.find(e => /M1/.test(e.text)).text, /durch M2 ersetzt/);
  assert.deepEqual(s.gesendet.map(m => m.text), [kurz]);
  // Ist M2 gesendet, gibt es kein „ersetzt“ mehr darauf.
  assert.equal(await antwortMain(['mail', '--id', f3.id, '--datei', datei, '--ersetzt', 'M2'], deps), 1);
  assert.match(fehler.at(-1), /schon gesendet/);
  assert.equal(await antwortMain(['mail', '--id', f3.id, '--datei', datei, '--ersetzt', 'M9'], deps), 1);
});
