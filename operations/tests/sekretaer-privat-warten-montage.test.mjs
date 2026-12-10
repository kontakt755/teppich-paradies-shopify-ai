// Familien-Gedaechtnis/Blumen, „Warten auf …“ und Montage-Check des Sekretaers - alle Daten erfunden (example.invalid).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { erkennePrivat, fuehrePrivatAus, privatTakt, liesPrivat, privatPfad, abholzeit, floristMail, naechstesVorkommen } from '../lib/sekretaer-privat.mjs';
import { erkenneWartenBefehl, fuehreWartenAus, wartenTakt, leseWarten, merkeWarten, plusWerktage } from '../lib/sekretaer-warten.mjs';
import { positionsLuecke, pruefTage, montageFuerBericht } from '../lib/montage-check.mjs';
import { legeVorschlagAn, leseVorschlag, mailJournalPfad, verarbeiteMailEntscheidungen, merkeMailEntscheidung } from '../lib/sekretaer-mail.mjs';
import { versandTextFehler } from '../lib/routine-wache.mjs';
import { baueAuskunft } from '../lib/sekretaer-auskunft.mjs';
import { positionKey } from '../lib/auftragsstatus.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { baueBericht } from '../lib/sekretaer.mjs';

const ordner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sek-privat-'));
// Ortszeit wie im Notizbuch-Test: Montag 07.12.2026, 10:15.
const MO = new Date(2026, 11, 7, 10, 15);

// ---------------------------------------------------------------------------------------------
// Privat und Blumen

test('Privat erkennen: Merken, Liste, Ideen, Anlass, Florist, Blumen; Alltagssaetze bleiben frei', () => {
  assert.deepEqual(erkennePrivat('Merk dir privat: sie mag keine Lilien'), { befehl: 'merken', text: 'sie mag keine Lilien' });
  assert.deepEqual(erkennePrivat('Privat: Sohn will Fußballschuhe Gr. 38'), { befehl: 'merken', text: 'Sohn will Fußballschuhe Gr. 38' });
  assert.deepEqual(erkennePrivat('Privat'), { befehl: 'liste' });
  assert.deepEqual(erkennePrivat('Was weißt du privat?'), { befehl: 'liste' });
  assert.deepEqual(erkennePrivat('Privat 3 löschen'), { befehl: 'loeschen', nr: 3 });
  assert.deepEqual(erkennePrivat('Ideen für Lena?'), { befehl: 'ideen', wer: 'Lena' });
  assert.deepEqual(erkennePrivat('Was wünscht sich Sohn?'), { befehl: 'ideen', wer: 'Sohn' });
  assert.deepEqual(erkennePrivat('Hochzeitstag 12.06.'), { befehl: 'anlass', name: 'Hochzeitstag', tag: 12, monat: 6 });
  assert.deepEqual(erkennePrivat('Geburtstag Lena am 3.4.'), { befehl: 'anlass', name: 'Geburtstag Lena', tag: 3, monat: 4 });
  assert.deepEqual(erkennePrivat('Anlass: Kennenlerntag 20.8.'), { befehl: 'anlass', name: 'Kennenlerntag', tag: 20, monat: 8 });
  assert.deepEqual(erkennePrivat('Florist: Blumen Test info@florist.example.invalid'), { befehl: 'florist', name: 'Blumen Test', adresse: 'info@florist.example.invalid' });
  assert.deepEqual(erkennePrivat('Blumen'), { befehl: 'blumen', zeit: '' });
  assert.deepEqual(erkennePrivat('Blumen Freitag 17 Uhr'), { befehl: 'blumen', zeit: 'Freitag 17 Uhr' });
  assert.deepEqual(erkennePrivat('Blumen bestellen morgen 17:30'), { befehl: 'blumen', zeit: 'morgen 17:30' });
  assert.deepEqual(erkennePrivat('Blumen ohne Anlass aus'), { befehl: 'spontan', an: false });
  for (const t of ['Blumen sind schön', 'Notiz: Blumen kaufen', '1 ja 2 nein', 'B3 ja', 'Privatkunde Müller hat angerufen', '#1285 ist da']) assert.equal(erkennePrivat(t), null, t);
});

test('Privat ausfuehren: Merken, Ideen, Anlass, Betrag im Blumenwunsch abgelehnt, Datei nur fuer den Besitzer', () => {
  const p = ordner();
  assert.match(fuehrePrivatAus(p, erkennePrivat('Merk dir privat: Frau mag keine Lilien, liebt Pfingstrosen'), { jetzt: MO }).text, /Privat gemerkt \(1\)/);
  fuehrePrivatAus(p, erkennePrivat('Privat: Sohn wünscht sich Fußballschuhe Gr. 38'), { jetzt: MO });
  assert.match(fuehrePrivatAus(p, erkennePrivat('Ideen für Sohn?'), { jetzt: MO }).text, /Fußballschuhe/);
  assert.doesNotMatch(fuehrePrivatAus(p, erkennePrivat('Ideen für Sohn?'), { jetzt: MO }).text, /Lilien/);
  assert.match(fuehrePrivatAus(p, erkennePrivat('Hochzeitstag 12.12.'), { jetzt: MO }).text, /in 5 Tagen/);
  assert.match(fuehrePrivatAus(p, erkennePrivat('Blumenwunsch: Strauß für 40 €'), { jetzt: MO }).text, /ohne Betrag/);
  fuehrePrivatAus(p, erkennePrivat('Blumenwunsch: weiß und grün, keine Lilien'), { jetzt: MO });
  const liste = fuehrePrivatAus(p, { befehl: 'liste' }, { jetzt: MO }).text;
  assert.match(liste, /1\. Frau mag keine Lilien/);
  assert.match(liste, /Hochzeitstag: 12\.12\./);
  assert.match(liste, /Blumen: kaufst du selbst vor Ort/);
  assert.equal((fs.statSync(privatPfad(p)).mode & 0o777).toString(8), '600');
  assert.equal((fs.statSync(path.dirname(privatPfad(p))).mode & 0o777).toString(8), '700');
  fuehrePrivatAus(p, erkennePrivat('Privat 1 löschen'), { jetzt: MO });
  assert.equal(liesPrivat(p).eintraege.length, 1);
});

test('Blumen: ohne Floristen Hinweis; mit Floristen Mail-Vorschlag (Textregeln ok), Warten 1 Werktag, gesendet erst nach Ja', async () => {
  const p = ordner();
  assert.match(fuehrePrivatAus(p, erkennePrivat('Blumen'), { jetzt: MO }).text, /kaufst du selbst vor Ort/);
  fuehrePrivatAus(p, erkennePrivat('Florist: Blumen Test info@florist.example.invalid'), { jetzt: MO });
  fuehrePrivatAus(p, erkennePrivat('Unterschrift privat: Max Muster'), { jetzt: MO });
  const r = fuehrePrivatAus(p, erkennePrivat('Blumen Freitag 17 Uhr'), { jetzt: MO });
  assert.match(r.text, /Mail-Vorschlag M1 an Blumen Test · florist\.example\.invalid/);
  assert.match(r.text, /Abholung: Freitag, 11\.12\. gegen 17:00 Uhr/);
  assert.match(r.text, /Karte schreibst du selbst/);
  assert.ok(r.knoepfe?.[0]?.[0]?.callback_data.startsWith('mail:1:'));
  const v = leseVorschlag(p, 1);
  assert.equal(v.an, 'info@florist.example.invalid');
  assert.equal(v.quelle, 'blumen');
  assert.equal(versandTextFehler({ betreff: v.betreff, text: v.text }), null, 'Florist-Mail besteht die Textregeln');
  assert.match(v.text, /Max Muster\nTeppich Paradies Oranienburg$/);
  assert.equal(leseWarten(p).eintraege.M1.tage, 1);
  assert.equal(leseWarten(p).eintraege.M1.gesendetAm, null);
  // Senden erst nach „M1 ja“, Rueckmeldung ohne „warten“-Hinweis.
  merkeMailEntscheidung(p, { nr: 1, aktion: 'ja', herkunft: 'tg1', jetzt: MO });
  const zug = { zugang: { host: 'smtp.example.invalid', port: 465, benutzer: 'x', passwort: 'test', absender: 'kontakt@teppich-paradies.net', absenderName: 'Teppich Paradies' } };
  const raus = [];
  const e = await verarbeiteMailEntscheidungen({ privat: p, jetzt: MO, zugangLesen: () => zug, mailSenden: async (z, m) => { raus.push(m); }, textFehler: x => versandTextFehler(x) });
  assert.equal(raus.length, 1);
  assert.match(e.ergebnisse[0].text, /Kommt bis morgen keine Bestätigung/);
});

test('Abholzeit: Tag ohne Uhrzeit = 17:15, ohne Angabe heute (bis 14 Uhr) sonst naechster Werktag, Unsinn = null', () => {
  const hm = d => [d.getDate(), d.getHours(), d.getMinutes()];
  assert.deepEqual(hm(abholzeit('Freitag', MO)), [11, 17, 15]);
  assert.deepEqual(hm(abholzeit('morgen 17:30', MO)), [8, 17, 30]);
  assert.deepEqual(hm(abholzeit('', MO)), [7, 17, 15]);
  assert.deepEqual(hm(abholzeit('', new Date(2026, 11, 12, 15, 0))), [14, 17, 15], 'Samstag 15 Uhr -> Montag');
  assert.equal(abholzeit('irgendwann', MO), null);
  assert.equal(naechstesVorkommen({ tag: 7, monat: 12 }, MO).tage, 0);
  assert.equal(naechstesVorkommen({ tag: 6, monat: 12 }, MO).tage, 364);
  const { text } = floristMail({ wunsch: null, unterschrift: null }, abholzeit('Freitag', MO));
  assert.match(text, /frisch und saisonal/);
});

test('Privat-Takt: 5 Tage und 1 Tag vorher je einmal, Sonntag still, Anregung ohne Anlass nur mit Abstand', async () => {
  const p = ordner();
  fuehrePrivatAus(p, erkennePrivat('Hochzeitstag 12.12.'), { jetzt: MO });
  fuehrePrivatAus(p, erkennePrivat('Privat: Frau liebt Pfingstrosen'), { jetzt: MO });
  fuehrePrivatAus(p, erkennePrivat('Florist: Blumen Test info@florist.example.invalid'), { jetzt: MO });
  const raus = [];
  const senden = async t => { raus.push(t); };
  assert.equal((await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 6, 10) })).gemeldet, 0, 'Sonntag');
  assert.equal((await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 7, 8) })).gemeldet, 0, 'vor 9 Uhr');
  assert.equal((await privatTakt({ privat: p, senden, jetzt: MO })).gemeldet, 1);
  assert.match(raus[0], /In 5 Tagen: Hochzeitstag \(Sa 12\.12\.\)/);
  assert.match(raus[0], /Pfingstrosen/);
  assert.match(raus[0], /„Blumen Freitag 17 Uhr“/);
  assert.equal((await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 7, 15) })).gemeldet, 0, 'einmal am Tag');
  assert.equal((await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 8, 10) })).gemeldet, 0, 'Vorlauf schon gemeldet');
  assert.equal((await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 11, 10) })).gemeldet, 1);
  assert.match(raus[1], /^Morgen: Hochzeitstag/);
  // Ohne Anlass in Sicht: erste Anregung erst nach dem gesetzten Abstand, Di-Do.
  const q = ordner();
  fuehrePrivatAus(q, erkennePrivat('Privat: Frau liebt Tulpen'), { jetzt: MO });
  const r2 = [];
  await privatTakt({ privat: q, senden: async t => { r2.push(t); }, jetzt: new Date(2026, 11, 8, 10), zufall: () => 0 });
  assert.equal(r2.length, 0, 'erster Takt setzt nur den Termin');
  assert.equal(liesPrivat(q).naechsteSpontan, '2027-01-12');
  await privatTakt({ privat: q, senden: async t => { r2.push(t); }, jetzt: new Date(2027, 0, 12, 10), zufall: () => 0 });
  assert.match(r2[0], /Lange keine Blumen mehr/);
  fuehrePrivatAus(q, erkennePrivat('Blumen ohne Anlass aus'), { jetzt: MO });
  await privatTakt({ privat: q, senden: async t => { r2.push(t); }, jetzt: new Date(2027, 1, 23, 10), zufall: () => 0 });
  assert.equal(r2.length, 1, 'abgeschaltet');
});

test('Geburtstage: am Tag selbst eine Zeile (auch sonntags, mit Alter), nie am Vortag; Vorlauf nur Partnerin und Kinder', async () => {
  const p = ordner();
  assert.match(fuehrePrivatAus(p, erkennePrivat('Geburtstag Mama (1971) 13.12.'), { jetzt: MO }).text, /Ich melde mich am Tag selbst\./);
  assert.match(fuehrePrivatAus(p, erkennePrivat('Geburtstag Tochter 12.12.'), { jetzt: MO }).text, /5 Tage vorher und am Tag selbst/);
  fuehrePrivatAus(p, erkennePrivat('Geburtstag Testfreund 10.12.'), { jetzt: MO });
  fuehrePrivatAus(p, erkennePrivat('Privat: Tochter wünscht sich ein Laufrad'), { jetzt: MO });
  const raus = [];
  const senden = async t => { raus.push(t); };
  await privatTakt({ privat: p, senden, jetzt: MO }); // Mo 07.12.
  assert.equal(raus.length, 1);
  assert.match(raus[0], /^In 5 Tagen: Geburtstag Tochter \(Sa 12\.12\.\)/);
  assert.match(raus[0], /Laufrad/);
  assert.doesNotMatch(raus[0], /Mama|Testfreund/, 'ohne Vorlauf');
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 9, 10) }); // Vortag Testfreund
  assert.equal(raus.length, 1, 'kein Vortag');
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 10, 10) });
  assert.equal(raus[1], 'Heute Geburtstag: Testfreund.');
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 11, 10) }); // Vortag Tochter
  assert.equal(raus.length, 2, 'auch bei Kindern kein Vortag');
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 12, 10) });
  assert.equal(raus[2], 'Heute Geburtstag: Tochter.');
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 13, 8) });
  assert.equal(raus.length, 3, 'Sonntag vor 9 Uhr still');
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 13, 10) });
  assert.equal(raus[3], 'Heute Geburtstag: Mama (wird 55).', 'Sonntag');
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 13, 12) });
  assert.equal(raus.length, 4, 'einmal');
});

test('Ohne Florist: Anlass-Erinnerung sagt, wann Blumen besorgen', async () => {
  const p = ordner();
  fuehrePrivatAus(p, erkennePrivat('Hochzeitstag 12.12.'), { jetzt: MO });
  const raus = [];
  const senden = async t => { raus.push(t); };
  await privatTakt({ privat: p, senden, jetzt: MO });
  assert.match(raus[0], /Blumen besorgen: am Freitag oder früher\./);
  assert.doesNotMatch(raus[0], /Florist/);
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 11, 10) });
  assert.match(raus[1], /Blumen besorgen: heute\./);
});

test('Geburtstag Partnerin und Hochzeitstag: zusaetzlich 30 Tage vorher, je einmal; andere nicht', async () => {
  const p = ordner();
  assert.match(fuehrePrivatAus(p, erkennePrivat('Geburtstag Frau (1996) 06.01.'), { jetzt: MO }).text, /30 Tage, 5 Tage vorher und am Tag selbst/);
  assert.match(fuehrePrivatAus(p, erkennePrivat('Hochzeitstag 05.01.'), { jetzt: MO }).text, /30 Tage, 5 Tage und einen Tag vorher/);
  fuehrePrivatAus(p, erkennePrivat('Geburtstag Tochter 04.01.'), { jetzt: MO });
  fuehrePrivatAus(p, erkennePrivat('Privat: Frau mag Therme'), { jetzt: MO });
  const raus = [];
  const senden = async t => { raus.push(t); };
  await privatTakt({ privat: p, senden, jetzt: MO }); // Mo 07.12.: 30 und 29 Tage
  assert.equal(raus.length, 1);
  assert.match(raus[0], /In 30 Tagen: Geburtstag Frau \(Mi 06\.01\.\)\. Noch genug Zeit/);
  assert.match(raus[0], /In 29 Tagen: Hochzeitstag/);
  assert.match(raus[0], /Therme/);
  assert.doesNotMatch(raus[0], /Tochter/);
  await privatTakt({ privat: p, senden, jetzt: new Date(2026, 11, 8, 10) });
  assert.equal(raus.length, 1, 'je einmal');
});

// ---------------------------------------------------------------------------------------------
// Warten auf Antwort

const TEXT = 'Guten Tag,\n\nkönnen Sie den Transporter am Mittwoch nehmen?\n\nMit freundlichen Grüßen\nTeppich Paradies';
const vorschlag = (p, jetzt = MO) => legeVorschlagAn(p, { an: 'termin@werkstatt.example.invalid', anzeige: 'Werkstatt · werkstatt.example.invalid', betreff: 'Termin Inspektion', text: TEXT, ziel: 'werkstatt-1', quelle: 'neu' }, { jetzt });
const journal = (p, mails) => { fs.mkdirSync(path.dirname(mailJournalPfad(p)), { recursive: true }); fs.writeFileSync(mailJournalPfad(p), JSON.stringify({ version: 1, mails, entscheidungen: {} })); };

test('Warten erkennen', () => {
  assert.deepEqual(erkenneWartenBefehl('M3 warten'), { art: 'warten', nr: 3, tage: 3 });
  assert.deepEqual(erkenneWartenBefehl('m3 warten 5 Tage'), { art: 'warten', nr: 3, tage: 5 });
  assert.deepEqual(erkenneWartenBefehl('M3 angekommen'), { art: 'fertig', nr: 3 });
  assert.deepEqual(erkenneWartenBefehl('Worauf warte ich?'), { art: 'liste' });
  for (const t of ['M3 ja', 'M3', 'warten auf Müller', 'B3 warten']) assert.equal(erkenneWartenBefehl(t), null, t);
});

test('Warten: vor dem Senden gemerkt, Versandzeit aus dem Journal, Antwort still erkannt', async () => {
  const p = ordner();
  vorschlag(p);
  assert.match(fuehreWartenAus(p, { art: 'warten', nr: 1, tage: 3 }, { jetzt: MO }), /Frist \(3 Werktage\) läuft ab dem Versand/);
  assert.match(fuehreWartenAus(p, { art: 'warten', nr: 9, tage: 3 }, { jetzt: MO }), /kenne ich nicht/);
  journal(p, { M1: { status: 'gesendet', am: MO.toISOString() } });
  const zug = () => ({ zugang: { benutzer: 'x', passwort: 'y' } });
  const geprueft = [];
  const r = await wartenTakt({ privat: p, jetzt: new Date(MO.getTime() + 3_600_000), senden: async () => { throw new Error('darf nicht senden'); }, zugangLesen: zug, pruefen: async (z, e) => { geprueft.push(...e.map(x => x.an)); return new Set(['M1']); } });
  assert.deepEqual(geprueft, ['termin@werkstatt.example.invalid']);
  assert.equal(r.beantwortet, 1);
  assert.equal(leseWarten(p).eintraege.M1.status, 'beantwortet');
  assert.match(fuehreWartenAus(p, { art: 'liste' }, { jetzt: MO }), /✓ M1 Werkstatt/);
});

test('Warten: Frist abgelaufen -> eine gesammelte Erinnerung, Postfach-Fehler -> keine, nach 2 Erinnerungen Schluss', async () => {
  const p = ordner();
  vorschlag(p);
  journal(p, { M1: { status: 'gesendet', am: MO.toISOString() } });
  merkeWarten(p, { nr: 1, tage: 3, jetzt: MO });
  assert.equal(leseWarten(p).eintraege.M1.frist, plusWerktage(MO, 3).toISOString());
  const raus = [];
  const senden = async t => { raus.push(t); };
  const zug = () => ({ zugang: { benutzer: 'x' } });
  const nichts = async () => new Set();
  // Donnerstag: noch nicht faellig.
  await wartenTakt({ privat: p, jetzt: new Date(2026, 11, 9, 10), senden, zugangLesen: zug, pruefen: nichts });
  assert.equal(raus.length, 0);
  // Postfach nicht lesbar: nie erinnern.
  const r = await wartenTakt({ privat: p, jetzt: new Date(2026, 11, 10, 11), senden, zugangLesen: zug, pruefen: async () => { throw new Error('IMAP weg'); } });
  assert.equal(raus.length, 0);
  assert.match(r.fehler, /IMAP weg/);
  await wartenTakt({ privat: p, jetzt: new Date(2026, 11, 10, 11), senden, zugangLesen: zug, pruefen: nichts });
  assert.equal(raus.length, 1);
  assert.match(raus[0], /Noch keine Antwort:\n· M1 Werkstatt · werkstatt\.example\.invalid: „Termin Inspektion“/);
  assert.doesNotMatch(raus[0], /termin@/, 'keine Adresse in Telegram');
  await wartenTakt({ privat: p, jetzt: new Date(2026, 11, 10, 12), senden, zugangLesen: zug, pruefen: nichts });
  assert.equal(raus.length, 1, 'Frist neu gesetzt');
  await wartenTakt({ privat: p, jetzt: new Date(2026, 11, 16, 11), senden, zugangLesen: zug, pruefen: nichts });
  assert.equal(raus.length, 2);
  assert.equal(leseWarten(p).eintraege.M1.status, 'abgelaufen');
  await wartenTakt({ privat: p, jetzt: new Date(2026, 11, 22, 11), senden, zugangLesen: zug, pruefen: nichts });
  assert.equal(raus.length, 2, 'nach MAX_ERINNERUNGEN nur noch in der Liste');
  assert.match(fuehreWartenAus(p, { art: 'fertig', nr: 1 }, { jetzt: MO }), /nicht mehr/);
});

test('Abholer: „Privat: …“, „Blumen …“ mit Knoepfen und „M1 warten“ laufen ohne KI', async () => {
  const p = ordner();
  const updates = [
    { update_id: 1, message: { message_id: 10, chat: { id: 4711 }, text: 'Merk dir privat: Frau liebt Pfingstrosen' } },
    { update_id: 2, message: { message_id: 11, chat: { id: 4711 }, text: 'Florist: Blumen Test info@florist.example.invalid' } },
    { update_id: 3, message: { message_id: 12, chat: { id: 4711 }, text: 'Blumen Freitag 17 Uhr' } },
    { update_id: 4, message: { message_id: 13, chat: { id: 4711 }, text: 'Warten' } },
  ];
  const holen = async (url, opt = {}) => ({ ok: true, status: 200, json: async () => ({ ok: true, result: url.endsWith('/getUpdates') ? updates.filter(u => u.update_id >= JSON.parse(opt.body).offset) : true }) });
  const gesendet = [];
  let gestartet = 0;
  const r = await auszugAbholen({
    privat: p, iban: 'DE00', holen, senden: async m => { gesendet.push(m); }, telegram: { ok: true, token: '1:x', chatId: '4711' },
    jetzt: () => MO, bestell: null, fragenStarten: () => { gestartet += 1; }, nebentakte: false,
  });
  assert.equal(r.privat, 3);
  assert.equal(r.warten, 1);
  assert.equal(gestartet, 0, 'keine KI');
  assert.match(gesendet[2].text, /Mail-Vorschlag M1/);
  assert.ok(gesendet[2].knoepfe, 'Senden-Knopf unter der Vorbestellung');
  assert.match(gesendet[3].text, /M1 Blumen Test · florist\.example\.invalid: noch nicht gesendet/);
});

// ---------------------------------------------------------------------------------------------
// Montage-Check

test('Montage-Check: Luecke je Position, Pruefntage ohne Sonntag', () => {
  assert.equal(positionsLuecke(undefined), 'nicht bestellt');
  assert.equal(positionsLuecke({ status: 'bestellt' }), 'bestellt, noch nicht da');
  assert.equal(positionsLuecke({ status: 'bestellt', ueber: 'kettler' }), 'beim Kettler, noch nicht zurück');
  assert.equal(positionsLuecke({ status: 'bestellt', ueber: 'kunde' }), null, 'direkt zum Kunden: bestellt reicht');
  assert.equal(positionsLuecke({ status: 'geliefert' }), null);
  assert.equal(positionsLuecke(undefined, { muster: true }), null);
  assert.equal(positionsLuecke(undefined, { eigenleistung: true }), null);
  assert.deepEqual(pruefTage(new Date('2026-12-11T09:00:00Z')), ['2026-12-11', '2026-12-12', '2026-12-14'], 'Freitag: Sa und Mo');
});

test('Montage-Check: aus der Auskunft nur Luecken vor nahen Terminen, alte Daten ehrlich „nicht prüfbar“, nur im Tagesbericht', () => {
  const JETZT = new Date('2026-12-08T09:00:00Z');
  const modell = { auftraege: [
    { id: 'o1', name: '#1294', datum: '2026-12-01T09:00:00Z', bezahlt: 'PAID', offen: true, erfuellt: 'UNFULFILLED', checks: {}, positionen: [
      { lineItemId: 'a', titel: 'Teppichboden Test', farbe: '12 Sand', lieferant: 'A' },
      { lineItemId: 'b', titel: 'Sockelleiste Test', lieferant: 'A' },
    ] },
    { id: 'o2', name: '#1295', datum: '2026-12-01T09:00:00Z', bezahlt: 'PAID', offen: true, erfuellt: 'UNFULFILLED', checks: {}, positionen: [{ lineItemId: 'c', titel: 'Vinyl Test', lieferant: 'A' }] },
    { id: 'o3', name: '#1296', datum: '2026-12-01T09:00:00Z', bezahlt: 'PAID', offen: true, erfuellt: 'UNFULFILLED', checks: {}, positionen: [{ lineItemId: 'd', titel: 'Laminat Test', lieferant: 'A' }] },
  ] };
  const statusAlle = { [positionKey('o1', 'a')]: { status: 'geliefert' }, [positionKey('o1', 'b')]: { status: 'bestellt' }, [positionKey('o2', 'c')]: { status: 'geliefert' } };
  const kundentermine = { o1: { termin: '2026-12-10' }, o2: { termin: '2026-12-09' }, o3: { termin: '2026-12-20' } };
  const auskunft = baueAuskunft({ modell, statusAlle, jetzt: JETZT, datenStand: JETZT, kundentermine });
  assert.equal(auskunft.auftraege['1294'].termin, '2026-12-10');
  const m = montageFuerBericht('/gibt-es-nicht', JETZT, { auskunft });
  assert.equal(m.zeilen.length, 1, '#1295 komplett, #1296 zu weit weg');
  assert.equal(m.zeilen[0].zeile, '#1294 (Termin Do 10.12.): Sockelleiste Test: bestellt, noch nicht da');
  const alt = montageFuerBericht('/x', new Date(JETZT.getTime() + 2 * 3_600_000), { auskunft });
  assert.match(alt.zeilen[0].zeile, /nicht prüfbar/);
  assert.equal(montageFuerBericht('/x', JETZT, { auskunft: null }), null);
  const tag = baueBericht({ abschnitte: { montage: m }, art: 'tag', jetzt: JETZT }).text;
  assert.match(tag, /Termin bald – fehlt noch:\n- #1294/);
  assert.doesNotMatch(baueBericht({ abschnitte: { montage: m }, art: 'buendel', jetzt: JETZT }).text, /#1294/, 'nie im Zwischenbericht');
});
