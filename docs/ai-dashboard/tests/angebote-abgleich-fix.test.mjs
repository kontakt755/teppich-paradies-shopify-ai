// Paket ABGLEICH-FIX (23.12.2026): unsere Antwort wird erkannt, auch wenn sie keine Angebotsnummer traegt.
// Nur erfundene Angebote, Kunden und Mails.
import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mailStand, angeboteAbgleichen, eingangLaden, kontaktMails } from '../../../operations/lib/lexware-angebote-abgleich.mjs';
import * as nachfassen from '../lib/angebote-nachfassen.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';

const JETZT = new Date('2026-12-23T12:00:00');
const am = n => JETZT.getTime() - n * 86_400_000;
const iso = n => new Date(am(n)).toISOString();
const tageVor = n => iso(n).slice(0, 10);
const A = { id: 'x1', nummer: 'AG9701', datum: tageVor(30), kontaktId: 'kx' };
const V = 'verkauf@', K = 'kontakt@';
const frage = { von: 'mia@privat.example', betreff: 'Re: Angebot AG9701', am: am(10), postfach: V };
const antwort = { an: ['mia@privat.example'], betreff: 'Re: Verlegung im Flur', am: am(9), postfach: K };

test('Antwort ohne Nummer zaehlt, wenn die Adresse aus einer Mail mit der Nummer bekannt ist (Lexware ohne Adresse)', () => {
  const s = mailStand({ angebote: [A], kontakte: {}, eingang: [frage], ausgang: [antwort] });
  assert.equal(s.x1.kundeAm, iso(10));
  assert.equal(s.x1.wirAm, iso(9), 'unsere Antwort ist erkannt');
  // Auch aus unserer eigenen Mail mit Nummer an genau einen Kunden gelernt; dessen Antwort ohne Nummer zaehlt.
  const t = mailStand({ angebote: [A], eingang: [{ ...frage, betreff: 'Rueckfrage', am: am(5) }], ausgang: [{ ...antwort, betreff: 'Angebot AG9701', am: am(8) }] });
  assert.equal(t.x1.kundeAm, iso(5));
});

test('Gelernt wird nur Eindeutiges: Weiterleitung, zwei Fremde, Lieferant, fremder Kontakt verdecken keinen wartenden Kunden', () => {
  const wir = p => mailStand({ angebote: [A], eingang: [], ausgang: [], ...p }).x1?.wirAm;
  const verleger = { an: ['verleger@handwerk.example'], betreff: 'Termin naechste Woche', am: am(1), postfach: V };
  assert.equal(wir({ ausgang: [{ ...verleger, betreff: 'WG: AG9701', am: am(12) }, verleger] }), iso(12), 'Weiterleitung lehrt keine Adresse');
  assert.equal(wir({ eingang: [frage, { ...frage, von: 'verleger@handwerk.example' }], ausgang: [verleger] }), undefined, 'zwei Fremde: nicht raten');
  assert.equal(wir({ eingang: [{ ...frage, von: 'info@liefert.example' }], ausgang: [{ ...verleger, an: ['info@liefert.example'] }], lieferanten: ['liefert.example'] }), undefined);
  assert.equal(wir({ kontakte: { anderer: { emails: ['mia@privat.example'] } }, eingang: [frage], ausgang: [antwort] }), undefined, 'Adresse gehoert einem anderen Kontakt');
  const B = { id: 'x2', nummer: 'AG9702', datum: tageVor(30), kontaktId: 'ky' };
  assert.equal(mailStand({ angebote: [A, B], eingang: [frage, { ...frage, betreff: 'AG9702' }], ausgang: [antwort] }).x1.wirAm, undefined, 'eine Adresse, zwei Kunden');
});

test('Rechnungsversand ist keine Antwort auf die Kundenfrage, eine Antwort auf die Rechnungsmail schon', () => {
  const wir = betreff => mailStand({ angebote: [A], eingang: [frage], ausgang: [{ ...antwort, betreff }] }).x1.wirAm;
  assert.equal(wir('Rechnung RE99001 von Teppich Paradies'), undefined);
  assert.equal(wir('AW: Rechnung RE99001 von Teppich Paradies'), iso(9));
});

test('googlemail.com und gmail.com sind dasselbe Postfach, auch in der Gmail-Suche', async () => {
  const s = mailStand({ angebote: [A], kontakte: { kx: { emails: ['Mia.Test@googlemail.com'] } }, eingang: [], ausgang: [{ ...antwort, an: ['mia.test@gmail.com'] }] });
  assert.equal(s.x1?.wirAm, iso(9));
  const abfragen = [];
  await kontaktMails({}, { adressen: ['mia.test@googlemail.com'], mitNurLesenFn: async (_z, fn) => fn({ suche: async (q) => { abfragen.push(q); return []; } }) });
  assert.ok(abfragen.every(q => q.includes(':mia.test@gmail.com') && q.includes(':mia.test@googlemail.com')));
});

test('verkauf@: eigene Antwort in einem Themenordner zaehlt als unsere Mail', async () => {
  const kopf = Buffer.from('From: Laden <verkauf@tp-oranienburg.de>\r\nTo: mia@privat.example\r\nSubject: Ihr Flur\r\n\r\n');
  const verbindeFn = async () => ({ zeilen: [], schliessen: async () => {}, befehl: async (b) => {
    if (b.startsWith('LIST')) return { status: 'OK', text: '', zeilen: ['* LIST (\\HasNoChildren) "/" "02 Anfragen"'], eintraege: [], literale: [] };
    if (b.startsWith('EXAMINE')) return { status: 'OK', text: '[READ-ONLY]', zeilen: [], eintraege: [], literale: [] };
    if (b.startsWith('UID SEARCH')) return { status: 'OK', text: '', zeilen: ['* SEARCH 1'], eintraege: [], literale: [] };
    if (b.startsWith('UID FETCH')) {
      const felder = /HEADER\.FIELDS \(([^)]*)\)/.exec(b)[1].split(' ');
      const nur = kopf.toString().split('\r\n').filter(z => felder.includes(z.split(':')[0].toUpperCase())).join('\r\n');
      return { status: 'OK', text: '', zeilen: [], literale: [], eintraege: [{ aussen: 'UID 1 INTERNALDATE "20-Dec-2026 10:00:00 +0100"', literale: [Buffer.from(`${nur}\r\n\r\n`)] }] };
    }
    return { status: 'OK', text: '', zeilen: [], eintraege: [], literale: [] };
  } });
  const datei = path.join(PRIVAT_DIR, 'abgleich-ordner', 'abgleich.json');
  await angeboteAbgleichen(datei, { daten: { angebote: [A] }, kontakte: { kx: { emails: ['mia@privat.example'] } }, jetzt: JETZT,
    deps: { ladenZugang: { host: 'imap.example', benutzer: 'x', passwort: 'y' }, eingangLadenFn: (z, s) => eingangLaden(z, s, verbindeFn), gesendetLadenFn: async () => [] } });
  const d = JSON.parse(fs.readFileSync(datei, 'utf8'));
  assert.deepEqual(d.fehler, []);
  assert.equal(d.mail.x1?.wirAm, '2026-12-20T09:00:00.000Z');
  assert.equal(d.laden.x1?.wirPostfach, V);
});

test('kontakt@: aus eingehender Mail gelernte Adresse wird nachgesucht - nur im Inhaber-Stand, der Laden-Stand bleibt gleich', async () => {
  const datei = path.join(PRIVAT_DIR, 'abgleich-lernen', 'abgleich.json');
  const lauf = async (eingang) => {
    const suchen = [];
    await angeboteAbgleichen(datei, { daten: { angebote: [A] }, kontakte: {}, jetzt: JETZT, deps: {
      ladenZugang: {}, hauptZugang: {}, belegt: new Set(['mia@privat.example']),
      eingangLadenFn: async () => [], gesendetLadenFn: async () => [],
      kontaktMailsFn: async (_z, o) => { suchen.push(o.adressen); return o.adressen.includes('mia@privat.example') ? { eingang: [], ausgang: [antwort] } : { eingang, ausgang: [] }; },
    } });
    return { suchen, text: fs.readFileSync(datei, 'utf8'), d: JSON.parse(fs.readFileSync(datei, 'utf8')) };
  };
  const ohne = await lauf([]);
  const mit = await lauf([{ ...frage, postfach: K }]);
  assert.deepEqual(mit.suchen, [[], ['mia@privat.example']]);
  assert.equal(mit.d.mail.x1.wirAm, iso(9), 'Inhaber: beantwortet');
  assert.deepEqual(mit.d.laden, ohne.d.laden, 'Laden: kein Unterschied durch die kontakt@-Mail');
  assert.deepEqual(mit.d.laden, {});
  assert.doesNotMatch(mit.text, /privat\.example|Verlegung|Angebot AG/, 'weder Adresse noch Betreff gespeichert');
});

test('kontakt@-Antwort an eine aus verkauf@ gelernte Adresse: fuer den Laden nur mit Ladenpost-Beleg', async () => {
  const datei = path.join(PRIVAT_DIR, 'abgleich-beleg', 'abgleich.json');
  const lauf = async (belegt) => {
    await angeboteAbgleichen(datei, { daten: { angebote: [A] }, kontakte: {}, jetzt: JETZT, deps: { ladenZugang: {}, hauptZugang: {}, belegt,
      eingangLadenFn: async () => [frage], gesendetLadenFn: async () => [], kontaktMailsFn: async (_z, o) => ({ eingang: [], ausgang: o.adressen.includes(frage.von) ? [antwort] : [] }) } });
    return JSON.parse(fs.readFileSync(datei, 'utf8'));
  };
  const ohne = await lauf(new Set());
  assert.equal(ohne.mail.x1.wirAm, iso(9));
  assert.equal(ohne.laden.x1.wirAm, undefined);
  assert.equal((await lauf(new Set([frage.von]))).laden.x1.wirAm, iso(9));
});

test('Ansicht: letzter eigener Kontakt steht in der Zeile; Zahl der Kunden ohne Lexware-Adresse', () => {
  const v = { datum: tageVor(30), wirAm: iso(7) };
  assert.equal(nachfassen.letzterKontaktText(v), 'Zuletzt von uns geschrieben am 16.12., seitdem keine Rückmeldung.');
  assert.equal(nachfassen.letzterKontaktText({ ...v, wirAm: `${v.datum}T10:00:00` }), null, 'die Angebotsmail selbst ist kein Nachfassen');
  assert.equal(nachfassen.ohneAdresseText({ ohneAdresse: 3 }), null, 'ohne Abgleich kein Hinweis');
  assert.match(nachfassen.ohneAdresseText({ stand: iso(0), ohneAdresse: 3 }), /Bei 3 Kunden fehlt/);
  const ordner = path.join(PRIVAT_DIR, 'lexware-angebote');
  fs.rmSync(ordner, { recursive: true, force: true });
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'offen.json'), JSON.stringify({ stand: iso(0), angebote: [{ ...A, kunde: 'Testkunde', betrag: 900 }] }));
  fs.writeFileSync(path.join(ordner, 'abgleich.json'), JSON.stringify({ stand: iso(0), mail: { x1: { wirAm: iso(7), wirPostfach: K } }, laden: {}, kalender: {}, fehler: [] }));
  const api = createApi({ privatDirPath: PRIVAT_DIR, now: () => JETZT });
  const chef = api.lexwareAngebote({ name: 'Chef', rolle: 'inhaber' }), ben = api.lexwareAngebote({ name: 'Ben', rolle: 'mitarbeiter' });
  assert.equal(chef.vorgaenge[0].wirAm, iso(7));
  assert.equal(ben.vorgaenge[0].wirAm, null, 'Laden: unbelegte kontakt@-Antwort bleibt unsichtbar');
  assert.equal(chef.abgleich.ohneAdresse, 1);
  assert.equal(ben.abgleich.ohneAdresse, 1);
});
