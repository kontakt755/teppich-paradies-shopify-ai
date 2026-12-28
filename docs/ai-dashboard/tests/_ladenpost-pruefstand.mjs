// Pruefstand der Ladenpost fuer mehrere Plaetze: eine Serverinstanz, stellbare Uhr, erfundene Mails, Versand als Zaehler.
// Gemeinsam fuer ladenpost-zweiplatz.test.mjs und ladenpost-luecken.test.mjs (kein Test hier: Unterstrich = Hilfsdatei).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLadenpost } from '../../../scripts/ladenpost-api.mjs';
import * as echt from '../../../operations/lib/ladenpost.mjs';
import * as schreib from '../../../operations/lib/ladenpost-schreiben.mjs';
import { leseVorgaenge, vorgaengePfad } from '../../../operations/lib/ladenpost-vorgaenge.mjs';
import { ladenPostfachPfad } from '../../../operations/lib/laden-mails.mjs';
import { postfachPfad } from '../../../operations/lib/nachfass-versand.mjs';

export const KUNDE = 'kunde@example.com';
export const um = zeit => new Date(`2026-12-23T${zeit}Z`).toISOString();
export const ruhe = async () => { for (let i = 0; i < 30; i += 1) await new Promise(r => { setImmediate(r); }); };

/**
 * Heute falsch: der Fall muss an der entscheidenden Pruefung mit genau dem heutigen Wert scheitern
 * (`heute` = tatsaechlicher Wert der Pruefung). So belegt der Test den gemeldeten Grund, nicht irgendeinen.
 */
export function bekannt(name, { paket, heute }, fn) {
  test(`${name} [bleibt rot bis ${paket}]`, async () => {
    let fehler = null;
    try { await fn(); } catch (e) { fehler = e; }
    assert.ok(fehler, `${name} ist jetzt gruen: Markierung "bekannt" entfernen (${paket})`);
    assert.ok(fehler instanceof assert.AssertionError, `${name} scheitert an etwas anderem: ${fehler?.stack || fehler}`);
    assert.deepEqual(fehler.actual, heute, `${name} scheitert aus einem anderen Grund als gemeldet: ${fehler.message}`);
  });
}

/** Ein Laden-Postfach im Arbeitsspeicher und die Ladenpost, wie sie im Dienst laeuft. */
export function pruefstand({ haupt = null, ablageFehlt = false, akte = [], kundenDetail = () => ({ verfuegbar: false }), sendenWartenMs, suchdauer } = {}) {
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
  s.kundenmail = (id, zeit, { adresse = KUNDE, betreff = 'Frage', antwortAn = null } = {}) => s.mails.set(id, { id, adresse, am: um(zeit), betreff, vonUns: false, ordner: 'INBOX', beantwortet: false, messageId: `<${id}@example.com>`, ...(antwortAn ? { antwortAn } : {}) });
  s.unsere = (id, zeit, { adresse = KUNDE, betreff = 'AW: Frage' } = {}) => s.mails.set(id, { id, adresse, am: um(zeit), betreff, vonUns: true, ordner: 'Gesendet', beantwortet: false, messageId: `<${id}@example.invalid>` });
  const kopf = m => ({ id: m.id, adresse: m.adresse, am: m.am, name: 'Testkunde', betreff: m.betreff, vonUns: m.vonUns, posteingang: m.ordner === 'INBOX', ...(m.ordner === 'Gesendet' ? { gesendet: true } : {}), intern: false });
  const lib = {
    ...echt,
    juengsteMails: async () => { if (s.uebersichtKaputt) throw new Error('Zeitlimit'); return [...s.mails.values()].map(kopf); },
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
      return { id, art: m.ordner === 'INBOX' ? 'eingang' : 'ordner', am: m.am, gegenueber: g, von: m.vonUns ? wir : g, an: m.vonUns ? m.adresse : wir.adresse, kopie: '', antwortAn: m.antwortAn || [m.adresse], betreff: m.betreff, text: 'Testtext', messageId: m.messageId, referenzen: [], dateien: [], beantwortet: m.beantwortet, vonUns: m.vonUns, gelesen: true };
    },
    // `suchKaputt`: die Suche ueber alle Ordner antwortet nicht (Zeitlimit, Verbindung weg).
    // `suchHaengt`: sie antwortet nie; `suchen` zaehlt jede gestartete Suche mit ihrer Frist.
    mailsMit: async (_, adresse, o = {}) => {
      (s.suchen ||= []).push({ adresse, fristMs: o.fristMs ?? null });
      if (s.suchHaengt) return new Promise(() => {});
      if (s.suchKaputt) throw new Error('Zeitlimit');
      return [...s.mails.values()].filter(m => m.adresse === adresse).map(m => ({ id: m.id, am: m.am, betreff: m.betreff, vonUns: m.vonUns, art: m.ordner === 'INBOX' ? 'eingang' : m.ordner === 'Gesendet' ? 'gesendet' : 'ordner' }));
    },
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
    // `s.korbOrdner`: weitere Ordner, die erst das Postfach als Papierkorb erkennt; `s.verschiebeAufrufe` zaehlt Zugriffe.
    verschiebe: async (_, { id, ziel, vorher }) => {
      s.verschiebeAufrufe = (s.verschiebeAufrufe || 0) + 1;
      const m = s.mails.get(id);
      if (!m) throw new echt.ImapFehler('Diese Mail liegt nicht mehr hier.');
      const korb = ziel === 'Papierkorb' || (s.korbOrdner || []).includes(ziel);
      await vorher?.(korb ? 'papierkorb' : 'ordner');
      s.mails.delete(id);
      s.mails.set(`${id}-${ziel}`, { ...m, id: `${id}-${ziel}`, ordner: ziel });
      // Der Mailserver hat verschoben, nur seine Antwort kam nicht mehr an.
      if (s.bestaetigungWeg) { s.bestaetigungWeg = false; throw new Error('Verbindung weg'); }
      return { nach: ziel, art: korb ? 'papierkorb' : 'ordner', ...(s.ohneKennung ? {} : { id: `${id}-${ziel}`, von: m.ordner }) };
    },
    markiereGelesen: async () => {},
  };
  const claude = async () => { s.entwuerfe += 1; await s.claudeWarte; return s.claudeAntwort || '{"kurz":"k","entwurf":"Guten Tag,","heikel":false}'; };
  s.haupt = haupt;
  s.hauptAbrufe = [];
  const hauptGesendet = async adressen => { s.hauptAbrufe.push(...adressen); if (s.haupt === 'kaputt') throw new Error('Zeitlimit'); return s.haupt || []; };
  const starte = () => createLadenpost({ api: { kundenDetail, kundenSuche: ({ q }) => (s.bestelldatenFehlen ? { verfuegbar: false, hinweis: 'orders.json fehlt.' } : s.bestellexportLeer ? { verfuegbar: true, treffer: [], gesamt: 0, ohneBestellungen: true } : { verfuegbar: true, treffer: akte.filter(k => JSON.stringify(k).includes(q)) }) }, dir: () => dir, lib, schreiben, claude, hauptGesendet, now: () => s.uhr, ...(sendenWartenMs ? { sendenWartenMs } : {}), ...(suchdauer ? { suchdauer } : {}) });
  s.post = starte();
  /** `s.bestelldatenFehlen`: orders.json fehlt oder ist beschaedigt (wie dashboard-api: verfuegbar false). */
  /** `s.bestellexportLeer`: orders.json ist gueltig, enthaelt aber keine Bestellung (dashboard-api: ohneBestellungen). */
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
  /** Wegwerfordner dieses Pruefstands (nur fuer Eingriffe "genau dazwischen", etwa LP6). */
  s.dir = dir;
  /** Ein Arbeitsplatz: merkt sich, was auf seinem Bildschirm steht, und klickt damit wie die Ansicht. */
  /** `platz`: Platz-Kennung des Browsers (wie post.mjs sie mitschickt); ohne = aeltere Ansicht, dann zaehlt nur der Name. */
  s.platz = (wer, { platz = undefined } = {}) => {
    const p = { wer, zeilen: [], stand: null, mail: null, kunde: null };
    const mit = platz === undefined ? {} : { platz };
    p.zeile = adresse => p.zeilen.find(v => v.adresse === adresse);
    p.oeffne = async id => { p.mail = await s.post.mail({ id }); p.kunde = await s.post.kunde({ id }); return p; };
    // Wie post.mjs: steht eine neuere, ungeoeffnete Mail im Verlauf, kennt der Bildschirm nur die offene Mail.
    p.gesehen = () => {
      const neuer = (p.kunde?.verlauf || []).some(x => x.art === 'ein' && x.id && x.id !== p.mail?.id && p.mail?.am && x.am > p.mail.am);
      return (neuer ? p.mail?.gesehen : p.kunde?.gesehen || p.mail?.gesehen) || null;
    };
    p.klick = async (aktion, mehr = {}) => {
      const v = await s.post.vorgang({ id: p.mail.id, aktion, wer, ...mit, gesehen: p.gesehen(), klick: p.kunde?.vorgang?.klick, ...mehr });
      if (p.kunde) p.kunde.vorgang = v;
      return v;
    };
    p.abhaken = adressen => s.post.vorgang({ aktion: 'erledigt', wer, ...mit, liste: adressen.map(a => ({ adresse: a, gesehen: p.zeile(a).stand.am, klick: p.zeile(a).klick })) });
    p.ohneMail = adresse => s.post.vorgang({ adresse, aktion: 'erledigt', wer, ...mit, gesehen: p.zeile(adresse).stand.am, klick: p.zeile(adresse).klick });
    p.antworte = (sendeId, mehr = {}) => s.post.senden({ sendeId, art: 'antwort', id: p.mail.id, an: p.mail.antwortAn.join(', '), kopie: '', betreff: `AW: ${p.mail.betreff}`, text: 'Ja.', wer, ...mit, gesehen: p.gesehen(), beantwortet: Boolean(p.mail.beantwortet), klick: p.kunde?.vorgang?.klick ?? null, seit: p.kunde?.stand ?? null, ...mehr });
    p.neueMail = (sendeId, mehr = {}) => s.post.senden({ sendeId, art: 'neu', an: KUNDE, kopie: '', betreff: 'Auskunft', text: 'Hallo.', wer, ...mit, ...mehr });
    // `stand`: Stand der Uebersicht, wie ihn die Ansicht beim Beginn einer neuen Mail festhaelt.
    p.uebersicht = async () => { const d = await s.post.vorgaenge(); p.zeilen = d.vorgaenge; p.stand = d.stand; return p.zeilen; };
    p.schreibt = (mehr = {}) => s.post.schreibt({ an: KUNDE, wer, ...mit, ...mehr });
    return p;
  };
  return s;
}
export const status = async lauf => { try { await lauf; return 'ok'; } catch (e) { return e.status || e.message; } };
export const fehlerVon = async lauf => { try { await lauf; return null; } catch (e) { return e; } };
