// Ladenpost an zwei Plaetzen: eine Serverinstanz, stellbare Uhr, Person A und Person B, nur erfundene Mails.
// Versand ist ein Zaehler: nie ein echter Mailserver, nie ein echtes Postfach.
// Abnahmefaelle Z1-Z13 aus dem Pruefbericht vom 23.12.2026 (Ladenpost fuer zwei Plaetze).
// Was heute noch falsch ist, steht als `bekannt(...)`: der Test muss genau aus dem gemeldeten Grund scheitern.
// Wird er gruen, bricht `bekannt` ab - dann die Markierung entfernen.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLadenpost } from '../../../scripts/ladenpost-api.mjs';
import * as echt from '../../../operations/lib/ladenpost.mjs';
import * as schreib from '../../../operations/lib/ladenpost-schreiben.mjs';
import { leseVersand, leseVorgaenge, versandPfad, vorgaengePfad } from '../../../operations/lib/ladenpost-vorgaenge.mjs';
import { ladenPostfachPfad } from '../../../operations/lib/laden-mails.mjs';
import { ladenTelefonischPfad, setzeTelefonisch } from '../../../operations/lib/laden.mjs';
import { abrufenUndSpeichern, ladenMailsPfad } from '../../../operations/lib/laden-mails.mjs';
import { postfachPfad } from '../../../operations/lib/nachfass-versand.mjs';
import { idBauen } from '../../../operations/lib/ladenpost.mjs';
import { mailserver } from '../../../operations/tests/_ladenpost-server.mjs';

const KUNDE = 'kunde@example.com';
const um = zeit => new Date(`2026-12-23T${zeit}Z`).toISOString();
const ruhe = async () => { for (let i = 0; i < 30; i += 1) await new Promise(r => { setImmediate(r); }); };

/**
 * Heute falsch: der Fall muss an der entscheidenden Pruefung mit genau dem heutigen Wert scheitern
 * (`heute` = tatsaechlicher Wert der Pruefung). So belegt der Test den gemeldeten Grund, nicht irgendeinen.
 */
function bekannt(name, { paket, heute }, fn) {
  test(`${name} [bleibt rot bis ${paket}]`, async () => {
    let fehler = null;
    try { await fn(); } catch (e) { fehler = e; }
    assert.ok(fehler, `${name} ist jetzt gruen: Markierung "bekannt" entfernen (${paket})`);
    assert.ok(fehler instanceof assert.AssertionError, `${name} scheitert an etwas anderem: ${fehler?.stack || fehler}`);
    assert.deepEqual(fehler.actual, heute, `${name} scheitert aus einem anderen Grund als gemeldet: ${fehler.message}`);
  });
}

/** Ein Laden-Postfach im Arbeitsspeicher und die Ladenpost, wie sie im Dienst laeuft. */
function pruefstand({ haupt = null, ablageFehlt = false, akte = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-zweiplatz-'));
  fs.writeFileSync(ladenPostfachPfad(dir), JSON.stringify({ host: 'imap.example.invalid', benutzer: 'laden@example.invalid', passwort: 'test-passwort' }), { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'laden-personen.json'), JSON.stringify(['Person A', 'Person B']));
  fs.writeFileSync(path.join(dir, 'ladenpost-signatur.txt'), 'Testladen');
  if (haupt) {
    fs.mkdirSync(path.dirname(postfachPfad(dir)), { recursive: true });
    fs.writeFileSync(postfachPfad(dir), JSON.stringify({ host: 'smtp.example.invalid', port: 465, benutzer: 'haupt@example.invalid', passwort: 'test-passwort' }), { mode: 0o600 });
  }
  const s = { dir, uhr: new Date(um('10:00:00')), mails: new Map(), versand: [], entwuerfe: 0, bremse: null, claudeWarte: null, nr: 0 };
  s.stelle = zeit => { s.uhr = new Date(um(zeit)); };
  s.kundenmail = (id, zeit, { adresse = KUNDE, betreff = 'Frage' } = {}) => s.mails.set(id, { id, adresse, am: um(zeit), betreff, vonUns: false, ordner: 'INBOX', beantwortet: false, messageId: `<${id}@example.com>` });
  s.unsere = (id, zeit, { adresse = KUNDE, betreff = 'AW: Frage' } = {}) => s.mails.set(id, { id, adresse, am: um(zeit), betreff, vonUns: true, ordner: 'Gesendet', beantwortet: false, messageId: `<${id}@example.invalid>` });
  const kopf = m => ({ id: m.id, adresse: m.adresse, am: m.am, name: 'Testkunde', betreff: m.betreff, vonUns: m.vonUns, posteingang: m.ordner === 'INBOX', ...(m.ordner === 'Gesendet' ? { gesendet: true } : {}), intern: false });
  const lib = {
    ...echt,
    juengsteMails: async () => [...s.mails.values()].map(kopf),
    mailListe: async (_, { q }) => { s.gesucht = q; return { mails: [], gesamt: 0, weiter: null }; },
    // Wie IMAP: gelesen wird der Stand beim Abruf, die Antwort kann danach noch unterwegs sein (Z9).
    mailLesen: async (_, { id }) => {
      const roh = s.mails.get(id);
      const m = roh && { ...roh };
      const warte = s.bremse; s.bremse = null;
      if (warte) await warte;
      if (!m) throw new echt.ImapFehler('Diese Mail liegt nicht mehr hier.');
      const g = { name: 'Testkunde', adresse: m.adresse };
      const wir = { name: 'Teppich Paradies', adresse: 'laden@example.invalid' };
      return { id, art: m.ordner === 'INBOX' ? 'eingang' : 'ordner', am: m.am, gegenueber: g, von: m.vonUns ? wir : g, an: m.vonUns ? m.adresse : wir.adresse, kopie: '', antwortAn: [m.adresse], betreff: m.betreff, text: 'Testtext', messageId: m.messageId, referenzen: [], dateien: [], beantwortet: m.beantwortet, vonUns: m.vonUns, gelesen: true };
    },
    mailsMit: async (_, adresse) => [...s.mails.values()].filter(m => m.adresse === adresse).map(m => ({ id: m.id, am: m.am, betreff: m.betreff, vonUns: m.vonUns, art: m.ordner === 'INBOX' ? 'eingang' : m.ordner === 'Gesendet' ? 'gesendet' : 'ordner' })),
  };
  const schreiben = {
    ...schreib,
    sendeLadenmail: async (_, x) => {
      s.versand.push(x);
      // Ohne Ordner "Gesendet" gibt es keine Ablage und keine Markierung "Beantwortet" (Z8).
      if (!ablageFehlt) {
        const id = `aus${(s.nr += 1)}`;
        s.mails.set(id, { id, adresse: x.an[0].toLowerCase(), am: s.uhr.toISOString(), betreff: x.betreff, vonUns: true, ordner: 'Gesendet', beantwortet: false });
        if (x.antwortAuf && s.mails.has(x.antwortAuf)) s.mails.get(x.antwortAuf).beantwortet = true;
      }
      return { hinweis: ablageFehlt ? 'Die Mail ist raus. Nur die Ablage hat nicht geklappt.' : null };
    },
    verschiebe: async (_, { id, ziel }) => {
      const m = s.mails.get(id);
      s.mails.delete(id);
      s.mails.set(`${id}-${ziel}`, { ...m, id: `${id}-${ziel}`, ordner: ziel });
      return { nach: ziel, art: ziel === 'Papierkorb' ? 'papierkorb' : 'ordner' };
    },
    markiereGelesen: async () => {},
  };
  const claude = async () => { s.entwuerfe += 1; await s.claudeWarte; return '{"kurz":"k","entwurf":"Guten Tag,","heikel":false}'; };
  s.haupt = haupt;
  s.hauptAbrufe = [];
  const hauptGesendet = async adressen => { s.hauptAbrufe.push(...adressen); if (s.haupt === 'kaputt') throw new Error('Zeitlimit'); return s.haupt || []; };
  const starte = () => createLadenpost({ api: { kundenDetail: () => ({ verfuegbar: false }), kundenSuche: ({ q }) => ({ treffer: akte.filter(k => JSON.stringify(k).includes(q)) }) }, dir: () => dir, lib, schreiben, claude, hauptGesendet, now: () => s.uhr });
  s.post = starte();
  /** Der Dienst stirbt und startet neu: Arbeitsspeicher weg, Dateien bleiben. */
  s.neustart = () => { s.post = starte(); };
  /** Der naechste Versand haengt, bis `halt` erfuellt ist (Mail ist auf dem Weg zum Mailserver). */
  s.platzSendenAnhalten = (halt, lauf) => { const vorher = schreiben.sendeLadenmail; schreiben.sendeLadenmail = async (...x) => { schreiben.sendeLadenmail = vorher; await halt; return vorher(...x); }; return lauf(); };
  /** Der naechste Versand endet unklar: die Verbindung reisst nach der Uebergabe an den Mailserver ab (Mail kann da sein). */
  s.versandUnklar = () => { const vorher = schreiben.sendeLadenmail; schreiben.sendeLadenmail = async (_, x) => { schreiben.sendeLadenmail = vorher; s.versand.push({ ...x, unklar: true }); throw Object.assign(new Error('Keine Antwort vom Mailserver'), { unklar: true }); }; };
  /** Stand nach dem naechsten Abruf der Uebersicht (die Uebersicht frischt im Hintergrund auf). */
  s.stand = async (adresse = KUNDE) => {
    s.uhr = new Date(s.uhr.getTime() + 100_000);
    await s.post.vorgaenge(); await ruhe();
    return (await s.post.vorgaenge()).vorgaenge.find(v => v.adresse === adresse)?.stand || null;
  };
  s.gespeichert = (adresse = KUNDE) => leseVorgaenge(vorgaengePfad(dir))[adresse] || null;
  /** Ein Arbeitsplatz: merkt sich, was auf seinem Bildschirm steht, und klickt damit wie die Ansicht. */
  s.platz = wer => {
    const p = { wer, zeilen: [], stand: null, mail: null, kunde: null };
    p.zeile = adresse => p.zeilen.find(v => v.adresse === adresse);
    p.oeffne = async id => { p.mail = await s.post.mail({ id }); p.kunde = await s.post.kunde({ id }); return p; };
    // Wie post.mjs: steht eine neuere, ungeoeffnete Mail im Verlauf, kennt der Bildschirm nur die offene Mail.
    p.gesehen = () => {
      const neuer = (p.kunde?.verlauf || []).some(x => x.art === 'ein' && x.id && x.id !== p.mail?.id && p.mail?.am && x.am > p.mail.am);
      return (neuer ? p.mail?.gesehen : p.kunde?.gesehen || p.mail?.gesehen) || null;
    };
    p.klick = async (aktion, mehr = {}) => {
      const v = await s.post.vorgang({ id: p.mail.id, aktion, wer, gesehen: p.gesehen(), klick: p.kunde?.vorgang?.klick, ...mehr });
      if (p.kunde) p.kunde.vorgang = v;
      return v;
    };
    p.abhaken = adressen => s.post.vorgang({ aktion: 'erledigt', wer, liste: adressen.map(a => ({ adresse: a, gesehen: p.zeile(a).stand.am, klick: p.zeile(a).klick })) });
    p.ohneMail = adresse => s.post.vorgang({ adresse, aktion: 'erledigt', wer, gesehen: p.zeile(adresse).stand.am, klick: p.zeile(adresse).klick });
    p.antworte = (sendeId, mehr = {}) => s.post.senden({ sendeId, art: 'antwort', id: p.mail.id, an: p.mail.antwortAn.join(', '), kopie: '', betreff: `AW: ${p.mail.betreff}`, text: 'Ja.', wer, gesehen: p.gesehen(), beantwortet: Boolean(p.mail.beantwortet), klick: p.kunde?.vorgang?.klick ?? null, seit: p.kunde?.stand ?? null, ...mehr });
    p.neueMail = (sendeId, mehr = {}) => s.post.senden({ sendeId, art: 'neu', an: KUNDE, kopie: '', betreff: 'Auskunft', text: 'Hallo.', wer, ...mehr });
    // `stand`: Stand der Uebersicht, wie ihn die Ansicht beim Beginn einer neuen Mail festhaelt.
    p.uebersicht = async () => { const d = await s.post.vorgaenge(); p.zeilen = d.vorgaenge; p.stand = d.stand; return p.zeilen; };
    return p;
  };
  return s;
}
const status = async lauf => { try { await lauf; return 'ok'; } catch (e) { return e.status || e.message; } };

// ---------- Z1: neue Mail, waehrend die Uebersicht noch die alte kennt (L2) ----------
test('Z1 Kundenmail 10:01:00, B sendet "Neue Mail" 10:01:20: der Kunde bleibt bei uns', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.unsere('a1', '09:30:00');
  const b = s.platz('Person B');
  await b.uebersicht();
  s.stelle('10:01:00'); s.kundenmail('m2', '10:01:00');
  s.stelle('10:01:20'); await b.neueMail('neumail-b-000001');
  assert.equal(s.versand.length, 1);
  assert.equal((await s.stand()).art, 'wir');
});

// ---------- Z2: "Mail nicht mehr da: Erledigt" verdeckt eine frische Mail (L1) ----------
const ohneMail = s => fs.writeFileSync(vorgaengePfad(s.dir), JSON.stringify({ version: 1, vorgaenge: { [KUNDE]: { wer: null, stand: null, nachfassenAm: null, antwortAm: um('09:00:00'), eintraege: [] } } }));
test('Z2 Vorgang ohne Mail, frische Mail, B klickt "Erledigt": Wir sind dran', async () => {
  const s = pruefstand(); ohneMail(s);
  const b = s.platz('Person B');
  await b.uebersicht();
  assert.equal(b.zeile(KUNDE).id, null, 'Zeile ohne Mail');
  s.stelle('10:00:30'); s.kundenmail('m2', '10:00:30');
  s.stelle('10:01:00'); await b.ohneMail(KUNDE);
  assert.equal((await s.stand()).art, 'wir');
});

test('Z2 Gegenprobe: ohne neue Mail schliesst "Mail nicht mehr da: Erledigt" ab', async () => {
  const s = pruefstand(); ohneMail(s);
  const b = s.platz('Person B');
  await b.uebersicht();
  s.stelle('10:01:00'); await b.ohneMail(KUNDE);
  assert.equal((await s.stand()).art, 'erledigt');
});

test('L1 Klicks ohne gezeigten Stand: abgelehnt, wo sie eine Mail verdecken koennten; sonst wie bisher', async () => {
  const s = pruefstand(); ohneMail(s);
  s.kundenmail('m1', '09:30:00', { adresse: 'zwei@example.com' });
  const b = s.platz('Person B');
  await b.uebersicht(); await b.oeffne('m1');
  for (const aktion of ['erledigt', 'warten-kunde', 'warten-lieferant', 'meldet-sich']) assert.equal(await status(s.post.vorgang({ id: 'm1', aktion, wer: 'Person B' })), 400, aktion);
  // Klicks, nach denen wir weiter dran sind, verdecken nichts.
  for (const aktion of ['notiz', 'angerufen']) assert.equal(await status(s.post.vorgang({ id: 'm1', aktion, text: 'x', wer: 'Person B' })), 'ok', aktion);
  // "Mail nicht mehr da" aus einer alten Ansicht: nur solange zu diesem Kunden keine Mail bekannt ist.
  s.kundenmail('m2', '10:00:10');
  s.stelle('10:02:00'); await s.post.vorgaenge(); await ruhe();
  assert.equal(await status(s.post.vorgang({ adresse: KUNDE, aktion: 'erledigt', wer: 'Person B' })), 409);
  assert.equal(s.gespeichert().stand, null);
});

test('L1 Eine geoeffnete Mail gilt bis zu ihrer eigenen Zeit als gesehen, nicht bis "jetzt minus eine Minute"', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:50:00');
  assert.equal((await s.post.mail({ id: 'm1' })).gesehen, um('09:00:00'));
  assert.equal((await s.post.kunde({ id: 'm1' })).gesehen, um('09:59:00'), 'die Kundenspalte zeigt beide Mails im Verlauf');
});

// ---------- Z3: Antwort auf Mail 1, Mail 2 ist ungeoeffnet (L1) ----------
test('Z3 Mail 1 und 2 da, A antwortet nur auf 1: Mail 2 bleibt offen', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:50:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  await a.antworte('antwort-a-000001');
  assert.equal(s.versand.length, 1);
  assert.equal((await s.stand()).art, 'wir');
});

test('Z3 Gegenprobe: nur eine Mail da, nach der Antwort wartet der Laden auf den Kunden', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  await a.antworte('antwort-a-000001');
  assert.equal((await s.stand()).art, 'kunde');
});

// ---------- Z4: Abhaken aus der Liste nach einem stillen Abruf ----------
// Der Server haelt schon: er bekommt den Stand der Zeile. Der Fehler steckt in der Ansicht (ladenpost-ansicht.test.mjs).
test('Z4 Serverteil: B hakt eine Zeile ab, die vor einer neuen Mail gezeigt wurde: bleibt offen', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const b = s.platz('Person B');
  await b.uebersicht();
  s.stelle('10:00:30'); s.kundenmail('m2', '10:00:30');
  s.stelle('10:01:00'); await b.abhaken([KUNDE]);
  assert.equal((await s.stand()).art, 'wir');
});

test('Abhaken aus der Liste klappt auch direkt nach einem Verschieben am anderen Platz', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:10:00', { adresse: 'zwei@example.com' });
  const b = s.platz('Person B');
  await b.uebersicht();
  await s.post.verschieben({ id: 'm2', ziel: 'Erledigt' });
  assert.equal((await b.abhaken([KUNDE])).anzahl, 1);
  assert.equal((await s.stand()).art, 'erledigt');
});

// ---------- Z5-Z9: Senden, Pruefung je Kunde (L2) ----------
test('Z5 A antwortet und verschiebt, B sendet, dann "Als neue Mail": Rueckfrage, eine Mail', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  await s.post.verschieben({ id: 'm1', ziel: 'Erledigt' });
  s.stelle('10:02:00');
  assert.equal(await status(b.antworte('antwort-b-000001')), 404);
  // "Als neue Mail weiterschreiben" behaelt Text und Sendekennung.
  const zweite = await status(s.post.senden({ sendeId: 'antwort-b-000001', art: 'neu', an: KUNDE, kopie: '', betreff: 'AW: Frage', text: 'Ja.', wer: 'Person B', klick: b.kunde.vorgang.klick, seit: b.kunde.stand }));
  assert.equal(s.versand.length, 1);
  assert.equal(zweite, 409);
});

test('Z6 A antwortet auf Mail 1, B auf Mail 2 desselben Kunden: Rueckfrage bei B', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:30:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m2');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.stelle('10:02:00'); const zweite = await status(b.antworte('antwort-b-000001'));
  assert.equal(s.versand.length, 1);
  assert.equal(zweite, 409);
});

test('Z6 Gegenprobe: dieselbe Person beantwortet zwei Mails desselben Kunden ohne Rueckfrage', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:30:00');
  const a = s.platz('Person A');
  await a.oeffne('m1'); await a.antworte('antwort-a-000001');
  s.stelle('10:01:00'); await a.oeffne('m2'); await a.antworte('antwort-a-000002');
  assert.equal(s.versand.length, 2);
});

test('Z7 kontakt@ hat um 9:30 geantwortet, B sendet um 10:00: Rueckfrage', async () => {
  const s = pruefstand({ haupt: [{ an: [KUNDE], am: Date.parse(um('09:30:00')), automatisch: false }] });
  s.unsere('frueher', '07:00:00'); // der Laden schrieb dem Kunden schon einmal (sonst wird kontakt@ nie gefragt)
  s.kundenmail('m1', '09:00:00');
  const b = s.platz('Person B');
  await b.oeffne('m1');
  const r = await status(b.antworte('antwort-b-000001'));
  assert.equal(s.versand.length, 0);
  assert.equal(r, 409);
});

test('Z8 Ordner "Gesendet" fehlt, A sendet, dann B: Rueckfrage bei B', async () => {
  const s = pruefstand({ ablageFehlt: true });
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.stelle('10:02:00'); const zweite = await status(b.antworte('antwort-b-000001'));
  assert.equal(s.versand.length, 1);
  assert.equal(zweite, 409);
});

test('Z9 Textabruf bei B verzoegert, A sendet dazwischen: eine Mail, B bekommt 409', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  let frei; s.bremse = new Promise(r => { frei = r; });
  const lauf = status(b.antworte('antwort-b-000001'));
  await ruhe();
  s.stelle('10:00:30'); await a.antworte('antwort-a-000001');
  frei();
  const zweite = await lauf;
  assert.equal(s.versand.length, 1);
  assert.equal(zweite, 409);
});

// ---------- L2: Rueckfrage je Kunde, bewusst trotzdem senden, Gegenproben ----------
const fehlerVon = async lauf => { try { await lauf; return null; } catch (e) { return e; } };
test('L2 Rueckfrage nennt Namen und Uhrzeit; bestaetigt sendet bewusst die zweite Mail', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.stelle('10:02:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001', { beantwortet: true }));
  assert.deepEqual([e.status, e.message], [409, 'Person A hat um 11:01 Uhr schon eine Mail an kunde@example.com geschickt. Deine Mail ist noch nicht raus. Soll sie zusätzlich rausgehen, klicke noch einmal auf „Senden“.']);
  assert.equal(s.versand.length, 1);
  assert.equal((await b.antworte('antwort-b-000002', { beantwortet: true, bestaetigt: e.extra.konflikt })).gesendet, true);
  assert.equal(s.versand.length, 2);
  // Wiederholung derselben Sendekennung (Antwort ging verloren): keine Rueckfrage, keine zweite Mail.
  assert.equal((await b.antworte('antwort-b-000002', { beantwortet: true, bestaetigt: e.extra.konflikt })).gesendet, true);
  assert.equal(s.versand.length, 2);
});

test('Review P1: eine Bestaetigung gilt nur fuer genau den Konflikt; neue Mail eines Kollegen oder anderer Empfaenger fragt wieder', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.stelle('10:02:00');
  const erste = await fehlerVon(b.antworte('antwort-b-000001', { beantwortet: true }));
  // A schreibt noch einmal, bevor B bestaetigt.
  s.stelle('10:03:00'); await a.neueMail('neumail-a-000001');
  s.stelle('10:04:00');
  const zweite = await fehlerVon(b.antworte('antwort-b-000002', { beantwortet: true, bestaetigt: erste.extra.konflikt }));
  assert.deepEqual([zweite?.status, /um 11:03 Uhr/.test(zweite?.message)], [409, true]);
  // Gleicher Konflikt bestaetigt, aber jetzt mit einem weiteren Empfaenger, dem A auch geschrieben hat.
  s.stelle('10:05:00'); await a.neueMail('neumail-a-000002', { an: 'zweiter@example.org' });
  const dritte = await fehlerVon(b.antworte('antwort-b-000003', { beantwortet: true, bestaetigt: zweite.extra.konflikt, an: `${KUNDE}, zweiter@example.org` }));
  assert.deepEqual([dritte?.status, /zweiter@example\.org/.test(dritte?.message)], [409, true]);
  assert.equal(s.versand.length, 3, 'B hat noch nichts gesendet');
  // Bewusst bestaetigt: jetzt geht genau eine Mail an beide raus.
  assert.equal((await b.antworte('antwort-b-000004', { beantwortet: true, bestaetigt: dritte.extra.konflikt, an: `${KUNDE}, zweiter@example.org` })).gesendet, true);
  assert.deepEqual([s.versand.length, s.versand.at(-1).an], [4, [KUNDE, 'zweiter@example.org']]);
});

test('Review 2 P1: zwei Rueckfragen auf einmal; ein Klick bestaetigt beide, die Mail geht raus', async () => {
  const s = pruefstand({ haupt: [] });
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.haupt = [{ an: [KUNDE], am: Date.parse(um('10:01:30')), automatisch: false }];
  s.stelle('10:02:00');
  const ergebnisse = [];
  let bestaetigt = null;
  for (let i = 1; i <= 3 && ergebnisse.at(-1) !== 'gesendet'; i += 1) {
    const e = await fehlerVon(b.antworte(`antwort-b-00000${i}`, { beantwortet: true, bestaetigt }));
    ergebnisse.push(e ? e.status : 'gesendet');
    bestaetigt = e?.extra?.konflikt ?? bestaetigt;
  }
  assert.deepEqual(ergebnisse, [409, 'gesendet']);
  assert.equal(s.versand.length, 2);
});

test('Review 2 P1: "Neue Mail" ohne Anfangsstand fragt, auch wenn die Uebersicht inzwischen neuer ist', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  // B beginnt die Mail vor dem ersten Abruf der Uebersicht: kein `seit`.
  s.stelle('10:01:00'); await a.oeffne('m1'); await a.antworte('antwort-a-000001');
  s.stelle('10:03:00'); await s.post.vorgaenge(); await ruhe(); await s.post.vorgaenge();
  s.stelle('10:04:00');
  const e = await fehlerVon(b.neueMail('neumail-b-000001'));
  assert.deepEqual([e?.status, /^Person A hat um 11:01 Uhr schon eine Mail/.test(e?.message)], [409, true]);
  assert.equal(s.versand.length, 1);
  // Gegenprobe: mit Anfangsstand nach der Mail von A geht sie ohne Rueckfrage.
  await b.uebersicht();
  assert.equal((await b.neueMail('neumail-b-000002', { seit: b.stand })).gesendet, true);
});

test('Review 2 P1: Uebernahme durch A nach dem Oeffnen: Rueckfrage bei B; A bleibt zustaendig, auch mitten im Versand', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.klick('uebernehmen');
  s.stelle('10:02:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.deepEqual([e?.status, e?.message.startsWith('Person A kümmert sich seit 11:01 Uhr um kunde@example.com.')], [409, true]);
  assert.equal(s.versand.length, 0);
  assert.equal((await b.antworte('antwort-b-000002', { bestaetigt: e.extra.konflikt })).gesendet, true);
  assert.equal(s.gespeichert().wer, 'Person A', 'bewusst trotzdem gesendet: A bleibt zustaendig');
  // A uebernimmt, waehrend die Mail von B auf dem Weg ist: die Uebernahme bleibt stehen.
  const t = pruefstand();
  t.kundenmail('m1', '09:00:00');
  const [ta, tb] = [t.platz('Person A'), t.platz('Person B')];
  await ta.oeffne('m1'); await tb.oeffne('m1');
  let frei; const halt = new Promise(r => { frei = r; });
  t.stelle('10:01:00');
  const lauf = t.platzSendenAnhalten(halt, () => tb.antworte('antwort-b-000001'));
  await ruhe();
  t.stelle('10:01:30'); await ta.klick('uebernehmen');
  frei(); await lauf;
  assert.deepEqual([t.versand.length, t.gespeichert().wer], [1, 'Person A']);
  // Gegenprobe: ohne Kollegen wird B mit der Mail zustaendig.
  const g = pruefstand();
  g.kundenmail('m1', '09:00:00');
  const gb = g.platz('Person B');
  await gb.oeffne('m1'); g.stelle('10:01:00'); await gb.antworte('antwort-b-000001');
  assert.equal(g.gespeichert().wer, 'Person B');
});

test('Review 3 P1: eine eingetippte, dem Laden unbekannte Adresse wird nie mit kontakt@ abgeglichen', async () => {
  const s = pruefstand({ haupt: [{ an: ['fremd@example.net'], am: Date.parse(um('10:01:00')), automatisch: false }] });
  s.kundenmail('m1', '09:00:00');
  const b = s.platz('Person B');
  await b.uebersicht(); await ruhe();
  s.stelle('10:02:00');
  const r = await b.neueMail('neumail-b-000001', { an: 'fremd@example.net', seit: b.stand });
  assert.deepEqual([r.gesendet, s.hauptAbrufe.includes('fremd@example.net')], [true, false]);
  // Gegenprobe: ein Kunde, dem der Laden schon geschrieben hat, wird weiter abgeglichen (Z7).
  s.unsere('frueher', '07:00:00');
  await s.post.vorgaenge(); s.stelle('10:02:30'); await b.uebersicht();
  s.haupt = [{ an: [KUNDE], am: Date.parse(um('10:03:00')), automatisch: false }];
  s.stelle('10:04:00');
  const e = await fehlerVon(b.neueMail('neumail-b-000002', { seit: b.stand }));
  assert.deepEqual([e?.status, /^Aus dem Hauptpostfach/.test(e?.message)], [409, true]);
});

test('Review 3 P2: kommt nach der Rueckfrage ein Empfaenger ohne eigene Spur dazu, fragt sie wieder', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.stelle('10:02:00');
  const erste = await fehlerVon(b.antworte('antwort-b-000001', { beantwortet: true }));
  const zwei = `${KUNDE}, neu@example.org`;
  const zweite = await fehlerVon(b.antworte('antwort-b-000002', { beantwortet: true, bestaetigt: erste.extra.konflikt, an: zwei }));
  assert.deepEqual([zweite?.status, s.versand.length], [409, 1]);
  assert.equal((await b.antworte('antwort-b-000003', { beantwortet: true, bestaetigt: zweite.extra.konflikt, an: zwei })).gesendet, true);
  assert.deepEqual(s.versand.at(-1).an, [KUNDE, 'neu@example.org']);
});

test('Arbeitstag B2: Dienst stirbt mitten im Senden: nach dem Neustart fragt B nach, die Statuszeile nennt es', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00');
  // Die Mail ist beim Mailserver, die Antwort kommt nie an: der Dienst stirbt.
  s.platzSendenAnhalten(new Promise(() => {}), () => a.antworte('antwort-a-000001')).catch(() => {});
  await ruhe();
  s.neustart();
  s.stelle('10:05:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.deepEqual([e?.status, e?.message.startsWith('Person A hat um 11:01 Uhr eine Mail an kunde@example.com begonnen; ob sie rausging, ist unklar. Unter „Gesendet“ steht sie in diesem Fall nicht. Bitte Person A fragen oder den Kunden anrufen')], [409, true]);
  assert.equal((await s.post.vorgaenge()).hinweise.some(h => /begonnen; ob sie rausging, ist unklar/.test(h)), true);
  assert.equal((await s.post.kunde({ id: 'm1' })).hinweise.some(h => /Person A hat um 11:01 Uhr eine Mail/.test(h)), true);
  assert.equal(s.versand.length, 0, 'nie automatisch neu gesendet');
  assert.equal((await b.antworte('antwort-b-000002', { bestaetigt: e.extra.konflikt })).gesendet, true);
  assert.equal(s.versand.length, 1);
});

test('Arbeitstag B2 Gegenproben: abgelehnte Mail und fertiger Versand hinterlassen keinen Vermerk "begonnen"', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1');
  // Eindeutige Ablehnung des Mailservers: die Mail ging sicher nicht raus.
  const echt = s.versand;
  s.versand = { push() { throw Object.assign(new Error('abgelehnt'), { code: 550, schritt: 'Empfänger kunde@example.com' }); } };
  s.stelle('10:01:00');
  assert.equal((await fehlerVon(a.antworte('antwort-a-000001')))?.status, 400);
  s.versand = echt;
  s.neustart();
  await b.oeffne('m1');
  s.stelle('10:02:00');
  assert.equal((await b.antworte('antwort-b-000001')).gesendet, true, 'keine Rueckfrage nach einer abgelehnten Mail');
  const datei = JSON.parse(fs.readFileSync(path.join(s.dir, 'ladenpost-versand.json'), 'utf8'));
  assert.deepEqual(Object.values(datei.versand).flat().filter(x => x.begonnen), []);
});

test('Arbeitstag B1: schon beantwortet: die erste Rueckfrage nennt Namen und Uhrzeit, eine Bestaetigung reicht', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await a.antworte('antwort-a-000001');
  s.stelle('10:02:00');
  // B hat die Mail geoeffnet, bevor A antwortete: auf dem Bildschirm steht sie noch unbeantwortet.
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.deepEqual([e?.status, e?.message.startsWith('Person A hat um 11:01 Uhr schon eine Mail an kunde@example.com geschickt.'), Array.isArray(e?.extra?.konflikt)], [409, true, true]);
  assert.equal((await b.antworte('antwort-b-000002', { bestaetigt: e.extra.konflikt })).gesendet, true);
  assert.equal(s.versand.length, 2);
});

test('Review 2 P2: zwei Mails derselben Person an einen Kunden laufen; endet die erste, sieht B die zweite', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  let frei1; const halt1 = new Promise(r => { frei1 = r; });
  let frei2; const halt2 = new Promise(r => { frei2 = r; });
  const erste = s.platzSendenAnhalten(halt1, () => a.neueMail('neumail-a-000001'));
  await ruhe();
  const zweite = s.platzSendenAnhalten(halt2, () => a.neueMail('neumail-a-000002', { betreff: 'Nachtrag' }));
  await ruhe();
  s.stelle('10:01:00'); frei1(); await erste;
  s.stelle('10:02:00'); await b.oeffne('m1');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.deepEqual([e?.status, /^Person A sendet gerade eine Mail an kunde@example\.com\./.test(e?.message)], [409, true]);
  frei2(); await zweite;
  assert.equal(s.versand.length, 2);
});

test('Review P1: "Neue Mail" haelt den Stand beim Beginn fest; ein spaeter erneuerter Index verdeckt keine Mail des Kollegen', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await b.uebersicht();
  const beginn = b.stand;
  s.stelle('10:01:00'); await a.oeffne('m1'); await a.antworte('antwort-a-000001');
  // Die Uebersicht wird erneuert, waehrend B noch schreibt.
  s.stelle('10:03:00'); await s.post.vorgaenge(); await ruhe(); await s.post.vorgaenge();
  s.stelle('10:04:00');
  const e = await fehlerVon(b.neueMail('neumail-b-000001', { seit: beginn }));
  assert.deepEqual([e?.status, /^Person A hat um 11:01 Uhr/.test(e?.message)], [409, true]);
  assert.equal(s.versand.length, 1);
});

test('Review P1: Versand an Empfaenger und Kopie bleibt je Empfaenger vermerkt', async () => {
  const s = pruefstand();
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await b.uebersicht();
  const beginn = b.stand;
  s.stelle('10:01:00'); await a.neueMail('neumail-a-000001', { kopie: 'zweiter@example.org' });
  s.stelle('10:02:00');
  const e = await fehlerVon(b.neueMail('neumail-b-000001', { an: 'zweiter@example.org', seit: beginn }));
  assert.deepEqual([e?.status, /^Person A hat um 11:01 Uhr schon eine Mail an zweiter@example\.org geschickt/.test(e?.message)], [409, true]);
  assert.equal(s.gespeichert('zweiter@example.org'), null, 'die Kopie bekommt keinen Vorgang');
  // Gegenprobe: A selbst schreibt der Kopie ohne Rueckfrage.
  assert.equal((await a.neueMail('neumail-a-000002', { an: 'zweiter@example.org', seit: beginn })).gesendet, true);
});

test('Review P2: Z7 auch nach einem frueheren Abgleich ohne Antwort aus kontakt@', async () => {
  const s = pruefstand({ haupt: [] });
  s.unsere('frueher', '07:00:00');
  s.kundenmail('m1', '09:00:00');
  const b = s.platz('Person B');
  await b.uebersicht(); await ruhe(); await b.uebersicht();
  await b.oeffne('m1');
  // kontakt@ antwortet, der Abgleich der Uebersicht ist noch keine zehn Minuten alt.
  s.haupt = [{ an: [KUNDE], am: Date.parse(um('10:01:00')), automatisch: false }];
  s.stelle('10:02:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.deepEqual([e?.status, /^Aus dem Hauptpostfach \(kontakt@\) wurde um 11:01 Uhr/.test(e?.message)], [409, true]);
  assert.equal(s.versand.length, 0);
});

test('L2 Laeuft bei A gerade der Versand an den Kunden, fragt B nach', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:30:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m2');
  let frei; const halt = new Promise(r => { frei = r; });
  const lauf = s.platzSendenAnhalten(halt, () => a.antworte('antwort-a-000001'));
  await ruhe();
  await assert.rejects(b.antworte('antwort-b-000001'), e => e.status === 409 && /^Person A sendet gerade eine Mail an kunde@example\.com\./.test(e.message));
  frei(); await lauf;
  assert.equal(s.versand.length, 1);
});

test('L2 kontakt@: aeltere Antwort als die letzte Kundenmail fragt nicht; nicht erreichbar sendet mit Hinweis', async () => {
  const s = pruefstand({ haupt: [{ an: [KUNDE], am: Date.parse(um('08:30:00')), automatisch: false }] });
  s.unsere('frueher', '07:00:00');
  s.kundenmail('m1', '09:00:00');
  const b = s.platz('Person B');
  await b.oeffne('m1');
  assert.equal((await b.antworte('antwort-b-000001')).hinweis, null);
  const t = pruefstand({ haupt: 'kaputt' });
  t.unsere('frueher', '07:00:00');
  t.kundenmail('m1', '09:00:00');
  const c = t.platz('Person B');
  await c.oeffne('m1');
  const r = await c.antworte('antwort-b-000001');
  assert.deepEqual([t.versand.length, r.hinweis], [1, 'Ob schon aus dem Hauptpostfach geantwortet wurde, war gerade nicht prüfbar.']);
});

test('L2 Z7-Wortlaut: Antwort aus kontakt@ mit Uhrzeit', async () => {
  const s = pruefstand({ haupt: [{ an: [KUNDE], am: Date.parse(um('09:30:00')), automatisch: false }] });
  s.unsere('frueher', '07:00:00');
  s.kundenmail('m1', '09:00:00');
  const b = s.platz('Person B');
  await b.oeffne('m1');
  await assert.rejects(b.antworte('antwort-b-000001'), e => e.status === 409 && e.message.startsWith('Aus dem Hauptpostfach (kontakt@) wurde um 10:30 Uhr an kunde@example.com geschrieben.'));
});

test('L2 2d: ohne Ordner "Gesendet" wird die Ursprungsmail trotzdem "Beantwortet"', async () => {
  const s = mailserver({ INBOX: { 1: { kopf: 'From: Kunde <kunde@example.com>\r\nSubject: Frage\r\n', text: 'Hallo', am: new Date(um('09:00:00')), flaggen: new Set() } } });
  const r = await schreib.sendeLadenmail({ host: 'imap.example.invalid', port: 993, benutzer: 'laden@example.invalid', passwort: 'test-passwort' }, { an: [KUNDE], betreff: 'AW: Frage', text: 'Ja.', antwortAuf: idBauen('INBOX', 77, 1) }, { ...s, versenden: async () => {} });
  assert.match(r.hinweis, /nicht noch einmal senden/);
  assert.ok(s.ordner.INBOX[1].flaggen.has('\\Answered'));
});

// ---------- Z10: Klick mit altem Stand gegen eine neuere Uebernahme (L3) ----------
const z10 = async ({ aktion, liste = false }) => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await b.uebersicht(); await b.oeffne('m1');
  if (aktion === 'zurueckgeben') { s.stelle('10:00:30'); await b.klick('uebernehmen'); }
  s.stelle('10:01:00'); await a.oeffne('m1');
  await a.klick(aktion === 'zurueckgeben' ? 'abloesen' : 'uebernehmen');
  s.stelle('10:02:00');
  let fehler = null;
  try { await (liste ? b.abhaken([KUNDE]) : b.klick(aktion)); } catch (e) { fehler = e; }
  return { s, fehler };
};
for (const [name, o] of [['"Angerufen"', { aktion: 'angerufen' }], ['"Zurückgeben"', { aktion: 'zurueckgeben' }], ['"Erledigt" in der rechten Spalte', { aktion: 'erledigt' }], ['"Erledigt" in der alten Liste', { aktion: 'erledigt', liste: true }]]) {
  test(`Z10 A uebernimmt, B klickt mit altem Stand ${name}: abgelehnt mit Namen`, async () => {
    const { s, fehler } = await z10(o);
    assert.equal(s.gespeichert().wer, 'Person A');
    assert.equal(fehler?.status, 409);
    assert.match(fehler.message, /^Person A kümmert sich seit \d\d:\d\d Uhr darum\. Bitte kurz ansehen/);
  });
}

test('Z10 Gegenproben: neu geladen, nach einer Notiz von A und eigene schnelle Klicks gehen durch', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1');
  s.stelle('10:01:00'); await a.klick('uebernehmen');
  // Eigener zweiter Klick, abgeschickt, bevor die Antwort des ersten da war: alter Klick-Stand, kein Fehler.
  const alt = { am: null, wer: null };
  await a.klick('angerufen', { klick: alt });
  // Eine Notiz von A nach dem Laden bei B sperrt B nicht.
  s.stelle('10:02:00'); await b.uebersicht(); await b.oeffne('m1');
  s.stelle('10:03:00'); await a.klick('notiz', { text: 'Kunde will Muster' });
  // Offene Entscheidung des Inhabers: "Angerufen" durch B mit aktuellem Stand macht B zustaendig (wie bisher).
  s.stelle('10:04:00'); await b.klick('angerufen');
  assert.equal(s.gespeichert().wer, 'Person B');
  // B hat den eigenen Klick gesehen: Erledigen geht, auch aus der Liste mit aktuellem Stand.
  await b.klick('erledigt');
  assert.equal(s.gespeichert().stand.art, 'erledigt');
  s.kundenmail('m2', '10:05:00'); s.stelle('10:07:00'); await s.post.vorgaenge(); await ruhe();
  await a.uebersicht();
  assert.equal((await a.abhaken([KUNDE])).anzahl, 1);
});

test('Review P2: gleichzeitiges "Ich übernehme" mit altem Stand: 409 mit Namen, einer gewinnt', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  const ergebnis = await Promise.all([fehlerVon(a.klick('uebernehmen')), fehlerVon(b.klick('uebernehmen'))]);
  const verlierer = ergebnis.filter(Boolean);
  assert.equal(verlierer.length, 1);
  assert.equal(verlierer[0].status, 409);
  assert.match(verlierer[0].message, new RegExp(`^${s.gespeichert().wer} kümmert sich seit`));
});

test('Z10 Ohne gezeigten Klick-Stand (aeltere Ansicht): nie den Vorgang eines Kollegen umstellen', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  // Niemand zustaendig: geht wie bisher (ladenpost.test.mjs, "Neue Mail an einen Kunden ...").
  await a.klick('uebernehmen');
  assert.equal(await status(s.post.vorgang({ id: 'm1', aktion: 'angerufen', wer: 'Person B' })), 409);
  assert.equal(await status(s.post.vorgang({ id: 'm1', aktion: 'notiz', text: 'x', wer: 'Person B' })), 'ok', 'Notiz geht immer');
  assert.equal(await status(s.post.vorgang({ id: 'm1', aktion: 'angerufen', wer: 'Person A' })), 'ok', 'der Zustaendige selbst');
  assert.equal(s.gespeichert().wer, 'Person A');
});

// ---------- Z11: Notiz und Nachfassdatum am zweiten Platz (L4) ----------
test('Z11 A speichert Notiz und Nachfassdatum, B hat den Kunden offen: die Uebersicht meldet die Aenderung', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.unsere('a1', '09:30:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1'); await b.uebersicht();
  s.stelle('10:00:20'); await a.klick('notiz', { text: 'ruft morgen an' });
  s.stelle('10:00:40'); await a.klick('nachfassen', { nachfassenAm: '2027-01-05' });
  s.stelle('10:01:00'); await b.uebersicht();
  // Die Ansicht zieht die rechte Spalte nach, sobald dieses Kennzeichen von ihrem abweicht (post.mjs, holeArbeit).
  const z = b.zeile(KUNDE);
  assert.ok(Boolean(z.zuletzt) && z.zuletzt !== b.kunde.vorgang.zuletzt);
  const neu = await s.post.kunde({ id: 'm1' });
  assert.deepEqual([neu.vorgang.eintraege.at(-2).text, neu.vorgang.stand.nachfassenAm], ['ruft morgen an', '2027-01-05']);
});

// ---------- Z12: "Telefonisch erledigt" in #/laden (L5) ----------
bekannt('Z12 A klickt "Telefonisch erledigt" in #/laden: in der Ladenpost sichtbar', { paket: 'L5', heute: 'neu' }, async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const kennung = s.mails.get('m1').messageId;
  setzeTelefonisch(ladenTelefonischPfad(s.dir), { schluessel: `mail:${crypto.createHash('sha1').update(kennung).digest('hex').slice(0, 16)}`, wer: 'Person A', jetzt: s.uhr });
  const b = s.platz('Person B');
  await b.uebersicht();
  assert.equal(b.zeile(KUNDE).stand.art, 'erledigt');
});

// ---------- Z13: KI nur auf Klick, ein Entwurf zur Zeit ----------
test('Z13 Alle Wege ausser "Entwurf" rufen Claude nie; zwei gleichzeitige Entwuerfe: einer, der andere bekommt eine klare Meldung', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:10:00', { adresse: 'zwei@example.com' });
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.uebersicht(); await b.uebersicht();
  await a.oeffne('m1'); await b.oeffne('m1');
  await a.klick('uebernehmen');
  await a.klick('notiz', { text: 'Test' });
  await a.antworte('antwort-a-000001');
  await b.abhaken(['zwei@example.com']);
  await s.post.verschieben({ id: 'm1', ziel: 'Erledigt' });
  await s.post.gelesen({ id: 'm2', gelesen: true });
  await s.stand();
  assert.equal(s.entwuerfe, 0);
  let frei; s.claudeWarte = new Promise(r => { frei = r; });
  const erster = s.post.entwurf({ id: 'm2' });
  await ruhe();
  await assert.rejects(s.post.entwurf({ id: 'm2' }), e => e.status === 409 && /Claude schreibt gerade/.test(e.message));
  frei();
  assert.equal((await erster).entwurf, 'Guten Tag,');
  assert.equal(s.entwuerfe, 1);
});

// ---------- kontakt@: der Laden sieht nur Zeitpunkte zu Adressen, die er selbst kennt (S1, S4) ----------
test('S1 Empfaenger und Kopien einer kontakt@-Mail erscheinen nie in der Laden-Arbeitsliste, eigene Adressen nie', async () => {
  const geheim = { betreff: 'Geheimer Betreff aus kontakt@', text: 'Geheimtext aus kontakt@' };
  const s = pruefstand({ haupt: [{ an: [KUNDE, 'anwalt@example.org', 'chef@example.invalid'], kopie: ['dritter@example.net'], am: Date.parse(um('09:30:00')), automatisch: false, ...geheim }] });
  s.unsere('frueher', '07:00:00');
  s.kundenmail('m1', '09:00:00');
  const b = s.platz('Person B');
  await s.post.vorgaenge(); await ruhe();
  const antworten = [await s.post.vorgaenge(), await s.post.kunde({ id: 'm1' }), await s.post.mail({ id: 'm1' })];
  const text = JSON.stringify(antworten);
  for (const fremd of ['anwalt@example.org', 'chef@example.invalid', 'dritter@example.net', 'Geheim']) assert.equal(text.includes(fremd), false, fremd);
  await b.uebersicht();
  assert.deepEqual(b.zeilen.map(v => [v.adresse, v.stand.art, v.stand.am]), [[KUNDE, 'kunde', um('09:30:00')]], 'nur der Kunde, mit dem Zeitpunkt der Antwort');
  assert.deepEqual(antworten[1].verlauf.filter(v => v.art === 'haupt').map(v => v.am), [um('09:30:00')]);
});

test('S4 Ein Fehler beim kontakt@-Abgleich legt keinen Fehlertext in laden-mails.json ab', async () => {
  const s = pruefstand({ haupt: [] });
  await abrufenUndSpeichern(s.dir, { jetzt: s.uhr, abrufen: async () => ({ eintraege: [], markierungFehler: 'IMAP: Serverwortlaut mit Geheimnis' }) });
  const roh = fs.readFileSync(ladenMailsPfad(s.dir), 'utf8');
  assert.equal(roh.includes('Geheimnis'), false);
  assert.deepEqual(Object.keys(JSON.parse(roh)).sort(), ['abgerufenAm', 'eintraege', 'fehler']);
});

// ---------- P4: Uebergeben an eine Person, Wieder melden auch bei "Wir sind dran", Rueckruf ----------
test('P4 A uebergibt an B mit Notiz: B ist zustaendig, A entlastet, die Zeile zeigt die Uebergabe', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  await a.klick('uebernehmen');
  s.stelle('10:05:00');
  const v = await a.klick('uebergeben', { an: 'Person B', text: 'Kunde will Muster in Grau' });
  assert.equal(v.wer, 'Person B');
  assert.deepEqual(v.uebergabe, { von: 'Person A', an: 'Person B', am: um('10:05:00'), notiz: 'Kunde will Muster in Grau' });
  assert.equal(s.gespeichert().eintraege.at(-1).text, 'übergibt an Person B: Kunde will Muster in Grau');
  const zeile = (await s.post.vorgaenge()).vorgaenge.find(x => x.adresse === KUNDE);
  assert.deepEqual([zeile.stand.wer, zeile.uebergabe?.an], ['Person B', 'Person B']);
  // Sobald B etwas eintraegt, ist die Uebergabe angenommen. Eine Notiz allein zaehlt nicht.
  const b = s.platz('Person B');
  await b.oeffne('m1');
  s.stelle('10:06:00'); await b.klick('notiz', { text: 'gelesen' });
  assert.equal(b.kunde.vorgang.uebergabe?.an, 'Person B');
  s.stelle('10:07:00'); await b.klick('angerufen');
  assert.equal(b.kunde.vorgang.uebergabe, null);
});

test('P4 Uebergeben auf altem Stand: B hat inzwischen uebernommen, A bekommt 409 mit Namen; an sich selbst geht nicht', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A'); const b = s.platz('Person B');
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:01:00'); await b.klick('uebernehmen');
  s.stelle('10:02:00');
  let fehler = null;
  try { await a.klick('uebergeben', { an: 'Person B' }); } catch (e) { fehler = e; }
  assert.equal(fehler?.status, 409);
  assert.match(fehler.message, /^Person B kümmert sich seit \d\d:01 Uhr darum/);
  assert.equal(await status(b.klick('uebergeben', { an: 'Person B' })), 400);
  assert.equal(await status(b.klick('uebergeben', { an: 'Jemand Fremdes' })), 400);
  assert.equal(s.gespeichert().wer, 'Person B');
});

test('P4 Wieder melden bei "Wir sind dran": Datum bleibt beim Wechsel der Zustaendigkeit, wird faellig, eine Kundenmail geht vor', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  await a.klick('uebernehmen');
  const v = await a.klick('nachfassen', { nachfassenAm: '2026-12-29' });
  assert.deepEqual([v.stand.art, v.stand.nachfassenAm, v.stand.faellig, v.stand.wiedermelden], ['wir', '2026-12-29', false, true]);
  assert.equal(s.gespeichert().eintraege.at(-1).text, 'Wieder melden am 29.12.2026');
  // B uebernimmt: der Tag bleibt.
  const b = s.platz('Person B'); await b.oeffne('m1');
  s.stelle('10:10:00');
  assert.equal((await b.klick('abloesen')).stand.nachfassenAm, '2026-12-29');
  s.uhr = new Date('2026-12-29T08:00:00Z');
  assert.equal((await s.stand()).faellig, true);
  // Schreibt der Kunde, wartet er auf uns: kein Tag mehr.
  s.kundenmail('m2', '08:30:00');
  s.mails.get('m2').am = '2026-12-29T08:30:00.000Z';
  s.uhr = new Date('2026-12-29T08:40:00Z');
  const st = await s.stand();
  assert.deepEqual([st.art, st.grund, st.nachfassenAm, st.wiedermelden], ['wir', 'Antwort da', null, undefined]);
});

test('P4 Rueckruf vereinbart: Datum und Notiz im Verlauf; "Angerufen - erreicht" loescht den Tag', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  assert.equal(await status(a.klick('rueckruf')), 400, 'ohne Tag');
  const v = await a.klick('rueckruf', { nachfassenAm: '2026-12-28', text: 'nach 15 Uhr' });
  assert.deepEqual([v.stand.art, v.stand.nachfassenAm, v.wer], ['wir', '2026-12-28', 'Person A']);
  assert.equal(s.gespeichert().eintraege.at(-1).text, 'Rückruf vereinbart am 28.12.2026: nach 15 Uhr');
  s.stelle('10:20:00');
  assert.equal((await a.klick('nicht-erreicht')).stand.nachfassenAm, '2026-12-28', 'nicht erreicht: der Tag bleibt');
  s.stelle('10:30:00');
  const nach = await a.klick('angerufen');
  assert.deepEqual([nach.stand.nachfassenAm, nach.stand.wiedermelden], [null, undefined]);
});

// ---------- P5: die Zeile der Arbeitsliste weiss, wer geantwortet oder angerufen hat ----------
test('P5 Zeile: letzte Antwort mit Namen, aus kontakt@ nur der Zeitpunkt; letzter Telefonvermerk', async () => {
  const s = pruefstand({ haupt: [{ an: ['zwei@example.com'], am: Date.parse(um('09:40:00')), automatisch: false, betreff: 'Geheim', text: 'Geheim' }] });
  s.kundenmail('m1', '09:00:00');
  s.unsere('frueher2', '07:00:00', { adresse: 'zwei@example.com' });
  s.kundenmail('m2', '09:10:00', { adresse: 'zwei@example.com' });
  const a = s.platz('Person A');
  await a.oeffne('m1');
  s.stelle('10:00:00'); await a.antworte('antwort-p5-00001');
  s.stelle('10:05:00'); await a.oeffne('m1'); await a.klick('angerufen');
  await s.post.vorgaenge(); await ruhe();
  s.stelle('10:06:00');
  const zeilen = (await s.post.vorgaenge()).vorgaenge;
  const eins = zeilen.find(v => v.adresse === KUNDE);
  assert.deepEqual(eins.letzte.antwort, { am: um('10:00:00'), wer: 'Person A', haupt: false });
  assert.deepEqual(eins.letzte.anruf, { art: 'angerufen', am: um('10:05:00'), wer: 'Person A' });
  const zwei = zeilen.find(v => v.adresse === 'zwei@example.com');
  assert.deepEqual(zwei.letzte.antwort, { am: um('09:40:00'), wer: null, haupt: true });
  assert.equal(JSON.stringify(zeilen).includes('Geheim'), false);
});

// ---------- P6: ein zweiter Platz sieht, DASS jemand an den Kunden schreibt (nie den Text) ----------
test('P6 A schreibt an den Kunden: B sieht Name und seit wann; endet nach Senden, Verwerfen oder drei Minuten Stille', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const zeile = async () => (await s.post.vorgaenge()).vorgaenge.find(v => v.adresse === KUNDE);
  assert.equal(await status(s.post.schreibt({ an: KUNDE, wer: 'Fremd' })), 400);
  await s.post.schreibt({ an: `laden@example.invalid, Testkunde <${KUNDE}>`, wer: 'Person A' });
  assert.deepEqual((await zeile()).schreibt, [{ wer: 'Person A', seit: um('10:00:00') }]);
  const b = s.platz('Person B'); await b.oeffne('m1');
  assert.deepEqual(b.kunde.vorgang.schreibt, [{ wer: 'Person A', seit: um('10:00:00') }]);
  // Lebenszeichen nach zwei Minuten: "seit" bleibt.
  s.stelle('10:02:00'); await s.post.schreibt({ an: KUNDE, wer: 'Person A' });
  s.stelle('10:04:30');
  assert.deepEqual((await zeile()).schreibt, [{ wer: 'Person A', seit: um('10:00:00') }]);
  // Drei Minuten ohne Lebenszeichen: vorbei.
  s.stelle('10:05:01');
  assert.equal((await zeile()).schreibt, undefined);
  // Verworfen: sofort vorbei.
  await s.post.schreibt({ an: KUNDE, wer: 'Person A' });
  await s.post.schreibt({ an: KUNDE, wer: 'Person A', fertig: true });
  assert.equal((await zeile()).schreibt, undefined);
  // Gesendet: sofort vorbei.
  await s.post.schreibt({ an: KUNDE, wer: 'Person B' });
  await b.antworte('antwort-p6-00001');
  assert.equal((await zeile()).schreibt, undefined);
});

// ---------- Kleines: "Rueckgaengig" nach Erledigt, Suche in der Kundenakte ----------
test('Rueckgaengig: eigenes "Erledigt" der letzten Minute stellt den Stand davor wieder her, sonst 400', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  await a.klick('uebernehmen');
  await a.klick('nachfassen', { nachfassenAm: '2026-12-29' });
  const vorher = structuredClone(s.gespeichert());
  s.stelle('10:00:10');
  const v = await a.klick('erledigt');
  assert.equal(v.stand.art, 'erledigt');
  assert.equal(await status(s.post.vorgang({ aktion: 'rueckgaengig', wer: 'Person B', liste: [{ adresse: KUNDE, eintrag: v.zuletzt }] })), 400, 'nur wer abgehakt hat');
  s.stelle('10:00:40');
  await s.post.vorgang({ aktion: 'rueckgaengig', wer: 'Person A', liste: [{ adresse: KUNDE, eintrag: v.zuletzt }] });
  assert.deepEqual(s.gespeichert(), vorher);
  assert.deepEqual([(await s.stand()).art, (await s.stand()).nachfassenAm], ['wir', '2026-12-29']);
  // Nach mehr als einer Minute oder wenn danach etwas eingetragen wurde: nicht mehr.
  s.stelle('10:05:00');
  const w = await a.klick('erledigt');
  s.stelle('10:06:01');
  assert.equal(await status(s.post.vorgang({ aktion: 'rueckgaengig', wer: 'Person A', liste: [{ adresse: KUNDE, eintrag: w.zuletzt }] })), 400);
});

test('Rueckgaengig nach "Erledigt" aus der Liste: alle oder keiner', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00'); s.kundenmail('m2', '09:05:00', { adresse: 'zwei@example.com' });
  const a = s.platz('Person A');
  await a.uebersicht();
  const r = await a.abhaken([KUNDE, 'zwei@example.com']);
  assert.equal(r.eintraege.length, 2);
  const kaputt = [r.eintraege[0], { ...r.eintraege[1], eintrag: 'falsch' }];
  assert.equal(await status(s.post.vorgang({ aktion: 'rueckgaengig', wer: 'Person A', liste: kaputt })), 400);
  assert.equal(s.gespeichert().stand.art, 'erledigt', 'nichts halb zurueckgenommen');
  await s.post.vorgang({ aktion: 'rueckgaengig', wer: 'Person A', liste: r.eintraege });
  assert.deepEqual([(await s.stand()).art, (await s.stand('zwei@example.com')).art], ['neu', 'neu']);
});

test('Suche "#1001" findet den Kunden in der Kundenakte, auch ohne Mail im Laden-Postfach', async () => {
  const s = pruefstand({ akte: [{ key: 'email:kunde@example.com', name: 'Testkunde', email: 'Kunde@example.com', trefferNummer: '#1001', bestellungen: [{ name: '#1001' }] }] });
  const r = await s.post.liste({ q: '#1001' });
  assert.equal(s.gesucht, '#1001');
  assert.deepEqual(r.kunden, [{ key: 'email:kunde@example.com', name: 'Testkunde', adresse: KUNDE, nummer: '#1001' }]);
  assert.equal((await s.post.liste({ q: 'nichts' })).kunden.length, 0);
  assert.equal((await s.post.liste({})).kunden, undefined, 'ohne Suche keine Akte');
});

// ---------- LP-FIX: Befunde der Gegenpruefung vom 23.12. (vorher rot, Bericht LP-GEGENPRUEFUNG) ----------
test('LP-FIX P1-1 Fremde Antwortadresse: kontakt@ wird fuer sie nie gefragt, weder Uebersicht noch Kundenspalte noch Senden', async () => {
  const ziel = 'ziel@example.net';
  // Eine eingehende Mail, deren Antwortadresse der Absender frei gesetzt hat: Gegenueber ist ziel@ (wie zuordnung()).
  const s = pruefstand({ haupt: [{ an: [ziel], am: Date.parse(um('09:45:00')), automatisch: false }] });
  s.kundenmail('x1', '09:50:00', { adresse: ziel, betreff: 'Test' });
  await s.post.vorgaenge(); await ruhe(); await s.post.vorgaenge();
  const k = await s.post.kunde({ id: 'x1' });
  const b = s.platz('Person B'); await b.oeffne('x1');
  s.stelle('10:00:00');
  const r = await b.antworte('antwort-b-000001');
  assert.deepEqual([k.verlauf.filter(v => v.art === 'haupt').length, s.hauptAbrufe.includes(ziel), r.gesendet], [0, false, true]);
});

test('LP-FIX P1-1 Eine Mail im Posteingang, die "von uns" kommt (gefaelschter Absender), zaehlt nicht als eigene Mail', async () => {
  const ziel = 'ziel@example.net';
  const s = pruefstand({ haupt: [{ an: [ziel], am: Date.parse(um('09:45:00')), automatisch: false }] });
  s.mails.set('falsch', { id: 'falsch', adresse: ziel, am: um('09:40:00'), betreff: 'AW: Test', vonUns: true, ordner: 'INBOX', beantwortet: false, messageId: '<falsch@example.org>' });
  s.kundenmail('x1', '09:50:00', { adresse: ziel, betreff: 'Test' });
  await s.post.vorgaenge(); await ruhe();
  const k = await s.post.kunde({ id: 'x1' });
  assert.deepEqual([k.verlauf.filter(v => v.art === 'haupt').length, s.hauptAbrufe.includes(ziel)], [0, false]);
  // Gegenprobe: eine Mail im eigenen Ordner "Gesendet" belegt, dass der Laden schon schrieb.
  s.unsere('echt', '08:00:00', { adresse: ziel });
  const k2 = await s.post.kunde({ id: 'x1' });
  assert.deepEqual(k2.verlauf.filter(v => v.art === 'haupt').map(v => v.am), [um('09:45:00')]);
});

test('LP-FIX P2-1 Versand endet unklar: Rat stimmt, Vermerk und Spur bleiben ueber 24 Stunden, jede weitere Mail fragt bis zur Klaerung', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1');
  s.stelle('10:01:00');
  s.versandUnklar();
  const e1 = await fehlerVon(a.antworte('antwort-a-000001'));
  assert.equal(e1?.status, 503);
  assert.match(e1.message, /Unter „Gesendet“ steht sie in diesem Fall nicht/);
  assert.doesNotMatch(e1.message, /Gesendet“ nachsehen/);
  // Vermerk "begonnen" bleibt (Mutation M5) und der Vorgang hat eine Spur im Verlauf.
  assert.equal(leseVersand(versandPfad(s.dir))[KUNDE]?.some(x => x.begonnen), true);
  assert.equal(s.gespeichert().eintraege.some(x => x.art === 'versand-unklar' && x.wer === 'Person A'), true);
  // Einen Tag und eine Stunde spaeter: B fragt nach, A mit einer neuen Mail auch; Statuszeile und rechte Spalte nennen es.
  s.uhr = new Date(um('11:01:00')); s.uhr = new Date(s.uhr.getTime() + 86_400_000);
  await b.oeffne('m1');
  const e2 = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.deepEqual([e2?.status, /ob sie rausging, ist unklar\. Unter „Gesendet“ steht sie in diesem Fall nicht\. Bitte Person A fragen/.test(e2?.message || '')], [409, true]);
  const e3 = await fehlerVon(a.neueMail('neumail-a-000001', { seit: null }));
  assert.equal(e3?.status, 409, 'auch derselbe Name fragt, solange nicht geklaert ist');
  assert.deepEqual(b.kunde.vorgang.unklar?.map(u => u.wer), ['Person A']);
  assert.deepEqual((await s.post.vorgaenge()).vorgaenge.find(v => v.adresse === KUNDE)?.unklar?.map(u => u.wer), ['Person A']);
  // B klaert: nicht angekommen. Danach fragt nichts mehr, die Mail geht raus.
  await b.klick('versand-nicht-angekommen');
  assert.equal(leseVersand(versandPfad(s.dir))[KUNDE]?.some(x => x.begonnen) || false, false);
  await b.oeffne('m1');
  assert.equal((await b.antworte('antwort-b-000002')).gesendet, true);
  assert.equal(s.versand.filter(x => !x.unklar).length, 1);
  assert.equal(s.gespeichert().eintraege.some(x => x.art === 'versand-nicht-angekommen' && x.wer === 'Person B'), true);
});

test('LP-FIX P2-1 "Ist angekommen" macht den unklaren Versand zu einem gewoehnlichen: Warten auf Kunde, Verlauf nennt es', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  s.stelle('10:01:00');
  s.versandUnklar();
  await fehlerVon(a.antworte('antwort-a-000001'));
  s.stelle('10:30:00');
  await a.oeffne('m1');
  const v = await a.klick('versand-angekommen');
  assert.deepEqual([v.stand.art, v.unklar, leseVersand(versandPfad(s.dir))[KUNDE].map(x => [x.wer, x.am, Boolean(x.begonnen)])], ['kunde', undefined, [['Person A', um('10:01:00'), false]]]);
  assert.equal(s.gespeichert().eintraege.at(-1).text.startsWith('Unklare Mail ist angekommen'), true);
  // Ohne offenen unklaren Versand gibt es nichts zu klaeren.
  assert.equal((await fehlerVon(a.klick('versand-angekommen')))?.status, 409);
  assert.equal((await fehlerVon(s.post.vorgang({ id: 'm1', aktion: 'versand-unklar', wer: 'Person A' })))?.status, 400, 'nur der Server traegt "Versand unklar" ein');
});

test('LP-FIX P2-3 A traegt "angerufen" ein, die Mail wird ausserhalb beantwortet: B wird auch nach "schon beantwortet" gefragt', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1'); await b.oeffne('m1');
  s.stelle('10:10:00'); await a.klick('angerufen');
  s.mails.get('m1').beantwortet = true; // z. B. Webmail oder derselbe Name an einem anderen Platz
  s.stelle('10:20:00');
  const e = await fehlerVon(b.antworte('antwort-b-000001'));
  assert.deepEqual([e?.status, /Kunde angerufen/.test(e?.message || ''), /schon jemand geantwortet/.test(e?.message || '')], [409, true, true]);
  // Ein Klick bestaetigt beides.
  assert.equal((await b.antworte('antwort-b-000002', { bestaetigt: e.extra.konflikt, beantwortet: true })).gesendet, true);
});

test('LP-FIX P2-5 Rueckruf vereinbart am 28.12., danach Mail an den Kunden: der Tag bleibt und wird faellig', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz('Person A');
  await a.oeffne('m1');
  await a.klick('rueckruf', { nachfassenAm: '2026-12-28', text: 'nach 15 Uhr' });
  s.stelle('10:05:00'); await a.oeffne('m1');
  await a.antworte('antwort-a-000001');
  const g = s.gespeichert();
  assert.deepEqual([g.stand.art, g.nachfassenAm], ['kunde', '2026-12-28']);
  s.uhr = new Date('2026-12-28T14:00:00Z');
  const st = await s.stand();
  assert.deepEqual([st.art, st.faellig, st.nachfassenAm], ['kunde', true, '2026-12-28']);
  // Gegenprobe: ohne eigenen Tag gelten weiter 7 Tage.
  const t = pruefstand();
  t.kundenmail('m1', '09:00:00');
  const b = t.platz('Person B'); await b.oeffne('m1'); await b.antworte('antwort-b-000001');
  assert.equal(t.gespeichert().nachfassenAm, '2026-12-30');
});

test('LP-FIX Monat: Rueckruf vereinbart, danach schreibt der Kunde, ein Kollege uebernimmt: die neue Mail bleibt unter "Kunde wartet"', async () => {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const [a, b] = [s.platz('Person A'), s.platz('Person B')];
  await a.oeffne('m1');
  await a.klick('rueckruf', { nachfassenAm: '2026-12-28', text: 'nach 15 Uhr' });
  s.stelle('11:00:00'); s.kundenmail('m2', '11:00:00');
  s.stelle('11:30:00'); await b.oeffne('m2');
  await b.klick('abloesen');
  const st = await s.stand();
  assert.deepEqual([st.art, Boolean(st.wiedermelden)], ['wir', false]);
  // Gegenprobe: ohne neue Kundenmail bleibt der Tag beim Wechsel der Zustaendigkeit (P4).
  const t = pruefstand();
  t.kundenmail('m1', '09:00:00');
  const c = t.platz('Person A'); const d = t.platz('Person B');
  await c.oeffne('m1'); await c.klick('rueckruf', { nachfassenAm: '2026-12-28' });
  t.stelle('11:30:00'); await d.oeffne('m1'); await d.klick('abloesen');
  const st2 = await t.stand();
  assert.deepEqual([st2.art, st2.wiedermelden, st2.nachfassenAm], ['wir', true, '2026-12-28']);
});
