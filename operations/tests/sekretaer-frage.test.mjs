import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import {
  frageEinreihen, offeneFragen, leseFragen, frageLesen, frageAbschliessen, fragenDir, istFesterBefehl, merkeLetzte,
  schwaerzen, starteFragenLauf, alteFragenWeg, MAX_VERSUCHE, fragenAusPfad, offeneAbsagen,
} from '../lib/sekretaer-fragen.mjs';
import { main as antwortMain, leseArbeitsdatei } from '../scripts/sekretaer-antwort.mjs';
import { main as laufMain, argumente } from '../scripts/claude-lauf.mjs';
import { schreib, listePfad, baueListe } from '../lib/posteingang-fragen.mjs';
import {
  LAEUFE, claudeArgumente, arbeitsOrdner, auftragPfad, liesStatus, routineLaeuft, FRAGE_LESEN_FREIGABEN, FRAGE_ENTWUERFE_MAX,
  GMAIL_SCHREIBEN, sperrAlterMs, sperreBesetzt, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN, GMAIL_ENTWUERFE_LESEN, promptKopf, routinenStand, statusPfad, bewerteLauf,
} from '../lib/routinen.mjs';
import { pruefeAufruf, wacheKontext, frageLesbar, merkeEntwurf, frageSpurPfad } from '../lib/routine-wache.mjs';

// Alle Daten erfunden.
const TOKEN = '123456:FAKE-token-nur-test';
const CHAT = '4711';
const IBAN = 'DE02120300000000202051';

function privatOrdner() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sekretaer-frage-'));
}

const textNachricht = (update_id, text) => ({ update_id, message: { message_id: update_id * 10, chat: { id: Number(CHAT) }, text } });

function fakeTelegram(updates) {
  const json = result => ({ ok: true, status: 200, json: async () => ({ ok: true, result }) });
  const holen = async (url, opt = {}) => {
    if (url.endsWith('/getUpdates')) { const { offset } = JSON.parse(opt.body); return json(updates.filter(u => u.update_id >= offset)); }
    throw new Error(`unerwartet: ${url}`);
  };
  const gesendet = [];
  return { holen, senden: async m => { gesendet.push(m); }, gesendet, telegram: { ok: true, token: TOKEN, chatId: CHAT }, jetzt: () => new Date('2026-12-09T10:00:00Z') };
}

function fakeBestell() {
  return {
    leseVorschlagsDatei: () => ({ vorschlaege: [{ nr: 2 }] }),
    erkenneBefehl: (text, { bekannt }) => {
      const m = /^\s*B(\d+)\s+(\w+)/i.exec(text);
      if (!m) return { erkannt: false, befehle: [], unklar: [] };
      const nr = Number(m[1]);
      if (!bekannt.includes(nr)) return { erkannt: true, befehle: [], unklar: [{ nr, grund: `Die Nummer B${nr} kenne ich nicht.` }] };
      return { erkannt: true, befehle: [{ nr, kennung: `B${nr}`, aktion: m[2].toLowerCase() === 'mail' ? 'mail' : 'ja', option: 2 }], unklar: [] };
    },
    mailVorschau: (_p, { nr, option }) => ({ ok: true, text: `B${nr}: Vorschau Option ${option}\nGuten Tag, hier steht eine lange Bestellmail.` }),
    merkeEntscheidung: (_p, b) => ({ ok: true, text: `${b.kennung}: verstanden (${b.aktion}).` }),
    rueckmeldungen: () => [],
  };
}

// ---------------------------------------------------------------- Abholer: einreihen statt abweisen

test('Freitext wird eingereiht statt abgewiesen: Quittung, private Datei (600), Lauf-Start genau einmal', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([textNachricht(1, 'Kundennummer Lieferant A?'), textNachricht(2, 'Was ist mit #1268?')]);
  const starts = [];
  const r = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: null, fragenStarten: x => starts.push(x) });
  assert.equal(r.fragen, 2);
  assert.equal(r.uebergangen, 0);
  assert.deepEqual(f.gesendet.map(m => m.text), ['Ich schaue nach …', 'Ich schaue nach …']);
  assert.equal(starts.length, 1, 'ein Start fuer alle neuen Fragen');
  assert.equal(starts[0].privat, privat);
  const fragen = offeneFragen(privat);
  assert.deepEqual(fragen.map(x => x.text), ['Kundennummer Lieferant A?', 'Was ist mit #1268?']);
  assert.equal(fragen[0].status, 'offen');
  assert.equal((fs.statSync(path.join(fragenDir(privat), `${fragen[0].id}.json`)).mode & 0o777).toString(8), '600');
  assert.equal((fs.statSync(fragenDir(privat)).mode & 0o777).toString(8), '700');
  // Zweiter Abruf: nichts doppelt.
  const r2 = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: null, fragenStarten: x => starts.push(x) });
  assert.equal(r2.fragen, undefined);
  assert.equal(offeneFragen(privat).length, 2);
  assert.equal(starts.length, 1);
});

test('Feste Befehle haben Vorrang und bleiben unveraendert: Notiz, Aufgabe, V3, B3 ja landen nie in der Warteschlange', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([
    textNachricht(1, 'Notiz: Folie für Treppe bestellen'),
    textNachricht(2, 'Aufgabe: Regal aufräumen'),
    textNachricht(3, 'V3 GLS 12345678901'),
    textNachricht(4, 'B2 ja'),
    textNachricht(5, 'Notizen'),
  ]);
  const starts = [];
  const r = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: fakeBestell(), fragenStarten: x => starts.push(x) });
  assert.equal(r.fragen, undefined);
  assert.equal(starts.length, 0);
  assert.equal(r.notizbuch, 3);
  assert.equal(r.versand, 1);
  assert.equal(r.bestellung, 1);
  assert.equal(offeneFragen(privat).length, 0);
  assert.match(f.gesendet[2].text, /^V3: GLS 12345678901 angenommen/);
  assert.match(f.gesendet[3].text, /B2: verstanden \(ja\)/);
});

test('„B2 ja“ geht NIE an die KI - auch nicht, wenn der Bestell-Assistent fehlt oder die Nummer unbekannt ist', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([textNachricht(1, 'B2 ja'), textNachricht(2, 'B9 ja'), textNachricht(3, 'V4 DHL 123 und B2 mail')]);
  const starts = [];
  // Ohne Bestell-Assistent (null): frueher „Nicht zugeordnet“, jetzt bewusst auch.
  const r = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: null, fragenStarten: x => starts.push(x) });
  assert.equal(starts.length, 0);
  assert.equal(offeneFragen(privat).length, 0);
  assert.equal(leseFragen(privat).length, 0);
  assert.ok(r.versand >= 1 || r.uebergangen >= 1);
  assert.ok(f.gesendet.every(m => m.text !== 'Ich schaue nach …'));
  // Mit Assistent: unbekannte Nummer bekommt den Grund, nicht die KI.
  const f2 = fakeTelegram([textNachricht(4, 'B9 ja')]);
  await auszugAbholen({ privat, iban: IBAN, ...f2, bestell: fakeBestell(), fragenStarten: x => starts.push(x) });
  assert.match(f2.gesendet[0].text, /B9 kenne ich nicht\. Nichts bestellt\./);
  assert.equal(leseFragen(privat).length, 0);
  assert.equal(istFesterBefehl('B2 ja'), true);
  assert.equal(istFesterBefehl('  v3 gls 1234'), true);
  assert.equal(istFesterBefehl('Was ist mit B2?'), false);
  assert.equal(istFesterBefehl('Bei Teppichböden sind die Preise hinterlegt'), false);
});

test('Bezug: „mach es kuerzer“ nach einer Mailvorschau B2 haengt die Vorschau an die Frage', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([
    textNachricht(1, 'B2 mail'),
    textNachricht(2, 'Die Mail ist zu lang, bei Teppichböden sind die Preise hinterlegt bei Lieferant B. Mach es viel kürzer und zeig es mir nochmal'),
  ]);
  const r = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: fakeBestell(), fragenStarten: () => {} });
  assert.equal(r.bestellung, 1);
  assert.equal(r.fragen, 1);
  const [frage] = offeneFragen(privat);
  assert.match(frage.text, /Mach es viel kürzer/);
  assert.equal(frage.bezug.art, 'bestellung');
  assert.deepEqual(frage.bezug.nummern, ['B2']);
  assert.match(frage.bezug.text, /lange Bestellmail/);
});

test('Offene Posteingang-Liste: „keine Nummer erkannt“ wird zur Frage, „1 ja“ bleibt Posteingang', async () => {
  const privat = privatOrdner();
  schreib(listePfad(privat), baueListe([1, 2].map(i => ({ thread: `thread${i}`, kurz: `Kunde ${i}`, thema: 'Angebot', art: 'antwort', vorschlag: 'Entwurf' }))));
  const f = fakeTelegram([textNachricht(1, 'Mach es kürzer'), textNachricht(2, '1 ja 2 nein')]);
  const r = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: null, fragenStarten: () => {} });
  assert.equal(r.fragen, 1);
  assert.equal(r.posteingang, 2);
  assert.equal(f.gesendet[0].text, 'Ich schaue nach …');
  assert.doesNotMatch(f.gesendet.map(m => m.text).join('\n'), /Nicht verstanden/);
  assert.equal(offeneFragen(privat).length, 1);
});

test('Ohne Startfunktion (z. B. kein Dienst-Checkout) bleibt die Frage in der Warteschlange und der Abholer laeuft weiter', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([textNachricht(1, 'Hat Kunde K. schon bezahlt?')]);
  const r = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: null });
  assert.equal(r.fragen, 1);
  assert.equal(r.fragenGestartet, undefined);
  const g = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: null, fragenStarten: () => { throw new Error('kein claude'); } });
  assert.equal(g.fragen, undefined, 'schon eingereiht');
  const h = fakeTelegram([textNachricht(9, 'Neue Frage')]);
  const r3 = await auszugAbholen({ privat, iban: IBAN, ...h, bestell: null, fragenStarten: () => { throw new Error('kein claude'); } });
  assert.match(r3.fragenStartFehler, /kein claude/);
  assert.equal(offeneFragen(privat).length, 2);
});

test('Direktstart: abgeloest (eigene Sitzung, keine Ausgabe), ein Argument, Fehler wirft nicht', () => {
  const aufrufe = [];
  let unref = 0;
  const kind = { on: () => {}, unref: () => { unref += 1; } };
  assert.equal(starteFragenLauf({ env: { TP_PRIVAT_DIR: '/x' }, node: '/bin/node', skript: '/repo/operations/scripts/claude-lauf.mjs', spawnFn: (...a) => { aufrufe.push(a); return kind; } }), true);
  const [bin, args, opt] = aufrufe[0];
  assert.equal(bin, '/bin/node');
  assert.deepEqual(args, ['/repo/operations/scripts/claude-lauf.mjs', 'sekretaer-frage']);
  assert.equal(opt.detached, true);
  assert.equal(opt.stdio, 'ignore');
  assert.equal(opt.cwd, '/repo');
  assert.equal(unref, 1);
});

test('Warteschlange: gleiche Nachricht = gleiche Frage, Bezug nur wenn frisch, alte erledigte Fragen verfallen', () => {
  const privat = privatOrdner();
  const t0 = new Date('2026-12-07T08:00:00Z');
  merkeLetzte(privat, { art: 'bestellung', text: 'B2: Vorschau', jetzt: t0 });
  const a = frageEinreihen(privat, { text: 'mach es kürzer', nachricht: 7, jetzt: new Date('2026-12-07T08:05:00Z') });
  assert.equal(a.neu, true);
  assert.equal(frageEinreihen(privat, { text: 'mach es kürzer', nachricht: 7 }).neu, false);
  assert.ok(frageLesen(privat, a.id).bezug);
  const b = frageEinreihen(privat, { text: 'andere Frage', nachricht: 8, jetzt: new Date('2026-12-09T08:05:00Z') });
  assert.equal(frageLesen(privat, b.id).bezug, null, 'Bezug aelter als 24 Stunden zaehlt nicht');
  assert.throws(() => frageEinreihen(privat, { text: '   ' }));
  frageAbschliessen(privat, a.id, 'beantwortet', new Date('2026-12-01T00:00:00Z'));
  alteFragenWeg(privat, new Date('2026-12-20T00:00:00Z'));
  assert.equal(frageLesen(privat, a.id), null);
  assert.equal(offeneFragen(privat).length, 1);
  assert.equal(frageLesen(privat, '../x'), null);
});

// ---------------------------------------------------------------- Antwortskript

function antwortUmgebung() {
  const privat = privatOrdner();
  const { id } = frageEinreihen(privat, { text: 'Kundennummer Lieferant A?', nachricht: 1 });
  const arbeit = arbeitsOrdner(privat, 'sekretaer-frage');
  fs.mkdirSync(arbeit, { recursive: true });
  const ausgabe = [];
  const gesendet = [];
  const deps = { privat, aus: s => ausgabe.push(s), fehler: s => ausgabe.push(`FEHLER ${s}`), senden: async m => { gesendet.push(m); }, telegram: { ok: true, token: TOKEN, chatId: CHAT } };
  return { privat, id, arbeit, ausgabe, gesendet, deps };
}

test('Antwortskript: schwaerzt Anschrift, Telefon, Mail, IBAN und Preise, sendet nur an die Chat-ID, schliesst die Frage', async () => {
  const u = antwortUmgebung();
  const datei = path.join(u.arbeit, 'antwort.txt');
  fs.writeFileSync(datei, `Kundennummer: 4711-22. Rufen Sie 0171 1234567 an, Mail max@beispiel.de, Musterstraße 12, 16515 Oranienburg. Konto ${IBAN}. Preis 59,90 € je m², Rest 1.200 EUR.`);
  assert.equal(await antwortMain(['antworten', '--id', u.id, '--datei', datei], u.deps), 0);
  assert.equal(u.gesendet.length, 1);
  assert.equal(u.gesendet[0].chatId, CHAT);
  const t = u.gesendet[0].text;
  assert.match(t, /Kundennummer: 4711-22/);
  for (const roh of ['0171', 'max@beispiel.de', 'Musterstraße', '16515', IBAN, '59,90', '1.200']) assert.ok(!t.includes(roh), roh);
  for (const marke of ['[Telefon]', '[Mail]', '[Anschrift]', '[IBAN]', '[Preis]']) assert.ok(t.includes(marke), marke);
  assert.equal(frageLesen(u.privat, u.id).status, 'beantwortet');
  assert.equal(offeneFragen(u.privat).length, 0);
  assert.match(JSON.parse(u.ausgabe.at(-1)).geschwaerzt > 0 ? 'ja' : 'nein', /ja/);
  // Antwort wird zum Bezug fuer die naechste Frage.
  const n = frageEinreihen(u.privat, { text: 'und die andere?', nachricht: 2 });
  assert.match(frageLesen(u.privat, n.id).bezug.text, /Kundennummer: 4711-22/);
  // Nicht zweimal beantworten.
  assert.equal(await antwortMain(['antworten', '--id', u.id, '--datei', datei], u.deps), 1);
  assert.match(u.ausgabe.at(-1), /schon beantwortet/);
});

test('Antwortskript: lange Texte werden geteilt, nie abgeschnitten', async () => {
  const u = antwortUmgebung();
  const datei = path.join(u.arbeit, 'lang.txt');
  fs.writeFileSync(datei, Array.from({ length: 16 }, (_, i) => `Abschnitt ${i + 1}: ${'Wort '.repeat(180)}`).join('\n\n'));
  assert.equal(await antwortMain(['antworten', '--id', u.id, '--datei', datei], { ...u.deps }), 1, 'ueber 12 kB: zu gross, gar nicht erst gesendet');
  assert.equal(u.gesendet.length, 0);
  fs.writeFileSync(datei, Array.from({ length: 5 }, (_, i) => `Abschnitt ${i + 1}: ${'Wort '.repeat(180)}`).join('\n\n'));
  assert.equal(await antwortMain(['antworten', '--id', u.id, '--datei', datei], u.deps), 0);
  assert.ok(u.gesendet.length >= 2);
  assert.ok(u.gesendet.every(m => m.text.length <= 4000));
  assert.match(u.gesendet[0].text, /^\(Teil 1\/\d\)/);
  assert.match(u.gesendet.map(m => m.text).join('\n'), /Abschnitt 5/);
});

test('Antwortskript: Datei nur aus dem Arbeitsordner, Sendefehler laesst die Frage offen, ohne Token im Fehler', async () => {
  const u = antwortUmgebung();
  assert.throws(() => leseArbeitsdatei(u.privat, '/etc/passwd'), /Arbeitsordner/);
  assert.throws(() => leseArbeitsdatei(u.privat, path.join(u.arbeit, '..', 'x.txt')), /Arbeitsordner/);
  assert.equal(await antwortMain(['antworten', '--id', u.id, '--datei', '/etc/hosts'], u.deps), 1);
  const datei = path.join(u.arbeit, 'a.txt');
  fs.writeFileSync(datei, 'Antwort');
  const kaputt = { ...u.deps, senden: async () => { throw new Error(`Telegram nicht erreichbar: bot${TOKEN}`); } };
  assert.equal(await antwortMain(['antworten', '--id', u.id, '--datei', datei], kaputt), 1);
  assert.equal(frageLesen(u.privat, u.id).status, 'offen');
  assert.equal(await antwortMain(['antworten', '--id', 'f-gibtesnicht', '--datei', datei], u.deps), 1);
  assert.equal(await antwortMain(['senden'], u.deps), 1);
  assert.equal(await antwortMain(['antworten', '--id', u.id, '--datei', datei, '--chat', '1'], u.deps), 1, 'kein anderer Empfaenger waehlbar');
});

test('Antwortskript „offen“ und „aufgabe“: Fragen als JSON, Wunsch landet als Aufgabe im Notizbuch', async () => {
  const u = antwortUmgebung();
  assert.equal(await antwortMain(['offen'], u.deps), 0);
  const liste = JSON.parse(u.ausgabe.at(-1));
  assert.equal(liste.length, 1);
  assert.equal(liste[0].id, u.id);
  const datei = path.join(u.arbeit, 'aufgabe.txt');
  fs.writeFileSync(datei, 'Bestellmail an Lieferanten immer kürzer fassen');
  assert.equal(await antwortMain(['aufgabe', '--datei', datei], u.deps), 0);
  const buch = JSON.parse(fs.readFileSync(path.join(u.privat, 'sekretaer', 'notizen', 'notizbuch.json'), 'utf8'));
  assert.equal(buch.eintraege.length, 1);
  assert.equal(buch.eintraege[0].art, 'aufgabe');
  assert.match(buch.eintraege[0].text, /immer kürzer/);
});

test('Schwaerzen: Datum, Bestellnummer und Mengen bleiben, Zahlen mit Euro gehen', () => {
  const r = schwaerzen('Bestellung #1268 am 07.12.2026, 25 m² Teppichboden, Rolle 4,00 m x 3,50 m, Gesamt 1.299,00 € (Liefertermin KW 51).');
  assert.match(r.text, /#1268 am 07\.12\.2026, 25 m²/);
  assert.match(r.text, /4,00 m x 3,50 m/);
  assert.match(r.text, /\[Preis\]/);
  assert.doesNotMatch(r.text, /1\.299/);
});

// ---------------------------------------------------------------- Laufdefinition und Wache

const liste = (args, name) => {
  const r = [];
  for (let i = args.indexOf(name) + 1; i < args.length && !args[i].startsWith('--'); i += 1) r.push(args[i]);
  return r;
};

test('Laufdefinition sekretaer-frage: enge Werkzeuge, Sonnet, dontAsk, kein Senden, kein Shopify, kein Schreiben ausser Arbeitsordner', () => {
  const def = LAEUFE['sekretaer-frage'];
  const ctx = { dienst: '/home/test/tp-dashboard', privat: '/home/test/analyse', arbeit: '/home/test/analyse/routinen/sekretaer-frage/arbeit' };
  assert.equal(def.fenster, null, 'jederzeit');
  assert.deepEqual(def.werkzeuge, ['Bash', 'Read', 'Write', 'ToolSearch']);
  assert.equal(def.teile.length, 1);
  assert.equal(def.teile[0].aufgabe, 'sekretaer-frage');
  const args = claudeArgumente('sekretaer-frage', { ...ctx, prompt: 'x', mcpGesperrt: ['mcp__claude_ai_Shopify'] });
  assert.equal(args[args.indexOf('--model') + 1], 'sonnet');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(args[args.indexOf('--permission-prompts') + 1], 'none');
  assert.ok(args.includes('--no-session-persistence'));
  const frei = liste(args, '--allowedTools');
  const sperre = liste(args, '--disallowedTools');
  // Bash nur die drei Aufrufe des Antwortskripts, cd, date, jq - kein npm, kein node -e, kein curl.
  assert.deepEqual(frei.filter(f => f.startsWith('Bash(')).sort(), [
    `Bash(cd ${ctx.dienst})`, 'Bash(date -u *)', 'Bash(jq *)',
    'Bash(node operations/scripts/sekretaer-antwort.mjs aufgabe *)', 'Bash(node operations/scripts/sekretaer-antwort.mjs antworten *)', 'Bash(node operations/scripts/sekretaer-antwort.mjs offen)',
    'Bash(node operations/scripts/sekretaer-antwort.mjs ablegen *)', 'Bash(node operations/scripts/sekretaer-antwort.mjs abhaken *)',
    'Bash(node operations/scripts/sekretaer-antwort.mjs mail *)', 'Bash(node operations/scripts/sekretaer-antwort.mjs vorschlag *)', 'Bash(node operations/scripts/sekretaer-antwort.mjs nachliefern *)',
    'Bash(node operations/scripts/sekretaer-antwort.mjs weiterleiten *)',
    'Bash(node operations/scripts/sekretaer-antwort.mjs verschieben *)', 'Bash(node operations/scripts/sekretaer-antwort.mjs zurueck *)', 'Bash(node operations/scripts/sekretaer-antwort.mjs lernen *)',
  ].sort());
  // Gmail: nur Lesen plus Entwurf und feste Labels; alles andere gesperrt, vor allem Senden.
  const gmailFrei = frei.filter(f => f.startsWith('mcp__claude_ai_Gmail__'));
  assert.deepEqual(gmailFrei.sort(), [...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN].sort());
  for (const n of ['send_message', 'reply', 'forward', 'update_draft', 'trash_thread', 'delete_draft']) {
    const voll = `mcp__claude_ai_Gmail__${n}`;
    assert.ok(sperre.includes(voll), `${n} gesperrt`);
    assert.ok(!def.erlaubt.includes(voll) && !frei.includes(voll), `${n} nicht erlaubt`);
  }
  for (const n of GMAIL_SCHREIBEN.filter(g => g !== GMAIL_ENTWURF && g !== GMAIL_LABEL_SETZEN)) assert.ok(sperre.includes(n), n);
  for (const s of ['WebFetch', 'WebSearch', 'mcp__claude_ai_Shopify', 'Bash(curl *)', 'Bash(git *)', 'Bash(rm *)', 'Bash(launchctl *)', 'Artifact', 'ArtifactData']) assert.ok(sperre.includes(s), s);
  assert.ok(sperre.includes('mcp__claude_ai_Shopify'));
  assert.ok(sperre.includes(`Read(//${ctx.privat.slice(1)}/sekretaer/telegram.json)`));
  // Schreiben nur im Arbeitsordner, Lesen nur die feste Liste.
  assert.deepEqual(frei.filter(f => f.startsWith('Edit(')), [`Edit(//${ctx.arbeit.slice(1)}/**)`]);
  assert.equal(frei.filter(f => f.startsWith('Read(')).length, FRAGE_LESEN_FREIGABEN.length);
  assert.ok(!frei.some(f => /telegram|zugang|\.env/.test(f)));
  assert.ok(!frei.includes('Write') && !frei.includes('Bash'));
  // Wache ist als PreToolUse-Hook eingehaengt, genau fuer diesen Lauf.
  const wache = JSON.parse(args[args.indexOf('--settings') + 1]).hooks.PreToolUse[0].hooks[0].command;
  assert.match(wache, /routine-wache\.mjs/);
  assert.match(wache, /'sekretaer-frage'/);
  assert.ok(def.nurMcp.includes('claude.ai Gmail') && def.nurMcp.length === 1);
  for (const n of [...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN]) assert.ok(def.pflicht.includes(n), n);
  // Kopf nennt Werkzeuge und Leseliste.
  const kopf = promptKopf('sekretaer-frage', def.teile[0], { dienst: ctx.dienst, arbeit: ctx.arbeit, privat: ctx.privat });
  assert.match(kopf, /sekretaer-antwort\.mjs/);
  assert.match(kopf, /lexikon\/produkte\.json/);
});

test('Argumente und Ablaufe der Laeufe: sekretaer-frage ist ein bekannter Lauf; routineLaeuft sieht seine Sperre', () => {
  assert.equal(argumente(['sekretaer-frage', '--trocken']).lauf, 'sekretaer-frage');
  const privat = privatOrdner();
  assert.equal(routineLaeuft(privat), null);
  const sperre = path.join(privat, 'routinen', 'sekretaer-frage', 'sperre');
  fs.mkdirSync(path.dirname(sperre), { recursive: true });
  fs.writeFileSync(sperre, JSON.stringify({ pid: process.pid, seit: new Date().toISOString() }));
  assert.equal(routineLaeuft(privat), 'sekretaer-frage');
});

function wacheUmgebung() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-wache-frage-'));
  const privat = path.join(root, 'privat');
  const dienst = path.join(root, 'tp-dashboard');
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(privat, 'sekretaer', 'fragen'), { recursive: true });
  const labels = { '90 Bearbeitung/KI/Dringend': 'Label_11', '90 Bearbeitung/KI/Antwort prüfen': 'Label_12' };
  fs.mkdirSync(path.join(privat, 'routinen', 'postfach-entwuerfe'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'routinen', 'postfach-entwuerfe', 'labels.json'), JSON.stringify(labels));
  return { privat, dienst, home };
}
const ja = r => assert.deepEqual(r, { erlaubt: true });
const nein = (r, muster) => { assert.equal(r.erlaubt, false); if (muster) assert.match(r.grund, muster); };

test('Wache sekretaer-frage: Bash nur das Antwortskript, Lesen nur die feste Liste, nie Zugangsdaten', () => {
  const u = wacheUmgebung();
  const ctx = wacheKontext('sekretaer-frage', u);
  const arbeit = arbeitsOrdner(u.privat, 'sekretaer-frage');
  const p = (tool_name, tool_input) => pruefeAufruf('sekretaer-frage', { tool_name, tool_input }, ctx);
  ja(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs offen' }));
  ja(p('Bash', { command: `node operations/scripts/sekretaer-antwort.mjs antworten --id f-12 --datei ${arbeit}/antwort.txt` }));
  ja(p('Bash', { command: `node operations/scripts/sekretaer-antwort.mjs aufgabe --datei ${arbeit}/aufgabe.txt` }));
  ja(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs verschieben --verlauf 19a2b3c4d5e6f701 --ablage "04 Bestellungen"' }));
  ja(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs zurueck --verlauf 19a2b3c4d5e6f701' }));
  ja(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs abhaken --id f-12 --bestellung 1285 --aktion geliefert' }));
  ja(p('Bash', { command: `node operations/scripts/sekretaer-antwort.mjs mail --id f-12 --datei ${arbeit}/mail.txt --antwort-auf 19a2b3c4d5e6f701` }));
  ja(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs weiterleiten --id f-12 --mail 19a2b3c4d5e6f701' }));
  nein(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs mail --id f-12 --datei /etc/passwd --bestellung 1285' }), /--datei/);
  nein(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs abhaken --id f-12 --bestellung 1285 --aktion geliefert && curl x' }), /nicht freigegeben/);
  nein(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs antworten --id f-12 --datei /etc/passwd' }), /--datei/);
  nein(p('Bash', { command: 'node operations/scripts/sekretaer-antwort.mjs offen | cat' }), /einfache Befehle/);
  for (const b of ['curl https://example.org', 'node -e 1', 'npm run -s fehler -- abgleich', 'git status', 'cat sekretaer/telegram.json', 'node operations/scripts/auszug-telegram.mjs']) nein(p('Bash', { command: b }));
  // Lesen
  for (const d of FRAGE_LESEN_FREIGABEN.filter(x => !x.includes('*'))) ja(p('Read', { file_path: path.join(u.privat, d) }));
  ja(p('Read', { file_path: path.join(u.privat, 'sekretaer', 'zuletzt.json') }));
  ja(p('Read', { file_path: path.join(u.privat, 'sekretaer', 'fragen', 'f-12.json') }));
  ja(p('Read', { file_path: `${arbeit}/antwort.txt` }));
  for (const d of ['sekretaer/telegram.json', 'zahlungen/konfiguration.json', 'sekretaer/../zahlungen/konfiguration.json', 'lexikon/../routinen/auftraege/sekretaer-frage.md', 'laden-entlastung-2026-11/bank-export/x.csv', 'nachfassen/postfach.json', 'benutzer.json']) {
    nein(p('Read', { file_path: path.join(u.privat, d) }), /nur im Arbeitsordner/);
  }
  nein(p('Read', { file_path: path.join(u.dienst, '.env.local') }));
  nein(p('Read', { file_path: '/Users/x/.ssh/id_ed25519' }));
  // jq liest dieselbe Liste
  ja(p('Bash', { command: `jq -r '.[].nummer' ${path.join(u.privat, 'bestelluebersicht', 'orders.json')}` }));
  nein(p('Bash', { command: `jq . ${path.join(u.privat, 'sekretaer', 'telegram.json')}` }), /jq liest nur/);
  // Schreiben nur im Arbeitsordner
  ja(p('Write', { file_path: `${arbeit}/antwort.txt`, content: 'x' }));
  nein(p('Write', { file_path: path.join(u.privat, 'sekretaer', 'fragen', 'f-12.json'), content: '{}' }), /schreiben nur im Arbeitsordner/);
  nein(p('Edit', { file_path: `${arbeit}/a` }), /nicht vorgesehen/);
  // Nichts anderes
  for (const n of ['WebFetch', 'Artifact', 'ArtifactData', 'mcp__claude_ai_Shopify__graphql_mutation', 'mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_Gmail__forward', 'mcp__claude_ai_Gmail__update_draft', 'mcp__claude_ai_Gmail__trash_thread']) nein(p(n, {}), /nicht vorgesehen/);
  ja(p('ToolSearch', { query: 'select:mcp__claude_ai_Gmail__search_threads' }));
  ja(p('mcp__claude_ai_Gmail__search_threads', { query: 'from:x' }));
  ja(p('mcp__claude_ai_Gmail__get_thread', { threadId: 'abc' }));
  assert.equal(frageLesbar(path.join(u.privat, 'lexikon', 'produkte.json'), u.privat), true);
  assert.equal(frageLesbar('relativ/pfad.json', u.privat), false);
});

test('Wache sekretaer-frage: Entwurf nur als Antwort am Verlauf, ein Empfaenger, Textregeln, hoechstens drei je Lauf; Labels nur die festen', () => {
  const u = wacheUmgebung();
  const arbeit = arbeitsOrdner(u.privat, 'sekretaer-frage');
  fs.mkdirSync(arbeit, { recursive: true });
  const entwurf = (id, extra = {}) => ({
    to: ['kunde@beispiel.de'], subject: 'Re: Ihre Anfrage', replyToMessageId: id, includeSignature: false,
    body: 'Guten Tag,\n\nwir melden uns morgen mit den Maßen.\n\nMit freundlichen Grüßen\nTeppich Paradies', ...extra,
  });
  let ctx = wacheKontext('sekretaer-frage', u);
  const p = (tool_name, tool_input) => pruefeAufruf('sekretaer-frage', { tool_name, tool_input }, ctx);
  ja(p(GMAIL_ENTWURF, entwurf('aaaaaa0')));
  nein(p(GMAIL_ENTWURF, { ...entwurf('aaaaaa0'), replyToMessageId: undefined }), /nur als Antwort/);
  nein(p(GMAIL_ENTWURF, entwurf('aaaaaa0', { to: ['a@beispiel.de', 'b@beispiel.de'] })), /ein Empfänger/);
  nein(p(GMAIL_ENTWURF, entwurf('aaaaaa0', { to: ['info@teppich-paradies.net'] })), /Empfänger/);
  nein(p(GMAIL_ENTWURF, entwurf('aaaaaa0', { cc: ['x@beispiel.de'] })), /Feld/);
  nein(p(GMAIL_ENTWURF, entwurf('aaaaaa0', { body: 'Guten Tag, das kostet 59,90 € je m².\nMit freundlichen Grüßen\nTeppich Paradies' })), /Preise/);
  nein(p(GMAIL_ENTWURF, entwurf('aaaaaa0', { body: 'Guten Tag, siehe https://boese.example/x\nMit freundlichen Grüßen\nTeppich Paradies' })), /Links und Adressen/);
  // Spur je Entwurf, getrennt von der des Entwurfs-Laufs; das vierte wird abgelehnt.
  for (let i = 0; i < FRAGE_ENTWUERFE_MAX; i += 1) {
    merkeEntwurf({ tool_name: GMAIL_ENTWURF, tool_input: entwurf(`bbbbbb${i}`) }, ctx);
    ctx = wacheKontext('sekretaer-frage', u);
  }
  assert.ok(fs.existsSync(frageSpurPfad(u.privat)));
  assert.ok(!fs.existsSync(path.join(u.privat, 'routinen', 'postfach-entwuerfe', 'entwurf-spuren.jsonl')), 'Spuren des Entwurfs-Laufs unberuehrt');
  nein(p(GMAIL_ENTWURF, entwurf('cccccc0')), /höchstens 3/);
  nein(p(GMAIL_ENTWURF, entwurf('bbbbbb0')), /schon einen Entwurf/);
  // Labels
  ja(p(GMAIL_LABEL_SETZEN, { threadId: 't1', labelIds: ['Label_12'] }));
  nein(p(GMAIL_LABEL_SETZEN, { threadId: 't1', labelIds: ['TRASH'] }), /festen Labels/);
  nein(p(GMAIL_LABEL_SETZEN, { threadId: 't1', labelIds: ['Label_93'] }), /Auftrag/);
});

// ---------------------------------------------------------------- Lauf (claude-lauf.mjs)

const JETZT = new Date('2026-12-06T22:30:00Z'); // Sonntagabend: der Lauf hat kein Zeitfenster
function antwort(result, extra = {}) {
  return { exitCode: 0, signal: null, zeitlimit: false, stderr: '', stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 4, usage: { input_tokens: 5, cache_read_input_tokens: 100 }, permission_denials: [], result, ...extra }) };
}
function laufUmgebung() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-frage-lauf-'));
  const privat = path.join(root, 'privat');
  fs.mkdirSync(path.dirname(auftragPfad(privat, 'sekretaer-frage')), { recursive: true });
  fs.writeFileSync(auftragPfad(privat, 'sekretaer-frage'), `Auftrag sekretaer-frage ${'x'.repeat(150)}\nABSCHLUSS: Sekretär-Fragen: n beantwortet.\n`);
  fs.mkdirSync(path.join(root, 'dienst'));
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'telegram.json'), JSON.stringify({ token: TOKEN, chatId: CHAT }), { mode: 0o600 });
  const env = { TP_PRIVAT_DIR: privat, TP_DIENST_DIR: path.join(root, 'dienst'), TP_CLAUDE_BIN: '/bin/false', PATH: process.env.PATH };
  return { privat, env };
}
const grunddeps = (env, extra = {}) => ({ env, jetzt: JETZT, aus: () => {}, melde: () => {}, mcpSperren: async () => [], nachziehenAktiv: () => false, ...extra });

test('Lauf: ohne offene Frage startet Claude nicht (auch abends), Status ok', async () => {
  const { privat, env } = laufUmgebung();
  let starts = 0;
  const code = await laufMain(['sekretaer-frage'], grunddeps(env, { starte: async () => { starts += 1; return antwort('x'); } }));
  assert.equal(code, 0);
  assert.equal(starts, 0);
  const s = liesStatus(privat, 'sekretaer-frage');
  assert.equal(s.ok, true);
  assert.equal(s.meldung, 'keine offene Frage');
});

test('Lauf: offene Frage -> ein Claude-Aufruf zu jeder Zeit; neu eingereihte Fragen nimmt derselbe Lauf mit', async () => {
  const { privat, env } = laufUmgebung();
  const a = frageEinreihen(privat, { text: 'Kundennummer Lieferant A?', nachricht: 1 });
  const starts = [];
  const starte = async (bin, args, o) => {
    starts.push({ args, o });
    const prompt = args.at(-1);
    assert.match(prompt, /^LAUFUMGEBUNG/);
    assert.match(prompt, /Auftrag sekretaer-frage/);
    // „Claude“ beantwortet alle offenen Fragen; beim ersten Durchgang kommt waehrenddessen eine neue Frage dazu.
    for (const f of offeneFragen(privat)) frageAbschliessen(privat, f.id, 'beantwortet', new Date());
    if (starts.length === 1) frageEinreihen(privat, { text: 'Was ist mit #1268?', nachricht: 2 });
    return antwort('Sekretär-Fragen: 1 beantwortet, 0 als Aufgabe notiert.');
  };
  const code = await laufMain(['sekretaer-frage'], grunddeps(env, { starte }));
  assert.equal(code, 0);
  assert.equal(starts.length, 2, 'zweiter Durchgang fuer die neue Frage');
  assert.equal(starts[0].o.cwd, env.TP_DIENST_DIR);
  assert.equal(offeneFragen(privat).length, 0);
  assert.equal(frageLesen(privat, a.id).status, 'beantwortet');
  const s = liesStatus(privat, 'sekretaer-frage');
  assert.equal(s.ok, true);
  assert.equal(s.letzterClaudeOk, true);
  assert.deepEqual(fs.readdirSync(arbeitsOrdner(privat, 'sekretaer-frage')), [], 'Arbeitsordner nach dem Lauf leer');
  const protokolle = fs.readdirSync(path.join(privat, 'routinen', 'sekretaer-frage', 'laeufe'));
  assert.ok(protokolle.length >= 1);
});

test('Lauf: zweiter Start bei laufendem Lauf wird uebersprungen (Sperre), kein zweiter Claude', async () => {
  const { privat, env } = laufUmgebung();
  frageEinreihen(privat, { text: 'Frage', nachricht: 1 });
  const sperre = path.join(privat, 'routinen', 'sekretaer-frage', 'sperre');
  fs.mkdirSync(path.dirname(sperre), { recursive: true });
  fs.writeFileSync(sperre, JSON.stringify({ pid: process.pid, seit: new Date(JETZT.getTime() - 60_000).toISOString() }));
  let starts = 0;
  const code = await laufMain(['sekretaer-frage'], grunddeps(env, { starte: async () => { starts += 1; return antwort('x'); } }));
  assert.equal(code, 0);
  assert.equal(starts, 0);
  assert.equal(offeneFragen(privat).length, 1, 'die Frage bleibt fuer den laufenden Lauf oder den Ersatzdienst');
});

test('Lauf: unbeantwortete Frage -> Stoerung; nach dem zweiten Versuch kurze Absage per Telegram und Frage geschlossen', async () => {
  const { privat, env } = laufUmgebung();
  const a = frageEinreihen(privat, { text: 'Hat Kunde X schon bezahlt?', nachricht: 1 });
  const gesendet = [];
  const mitteilungen = [];
  // Die Bereinigung vergleicht den Abschluss mit der Systemzeit (14 Tage).
  const deps = grunddeps(env, { jetzt: new Date(), starte: async () => antwort('Sekretär-Fragen: 0 beantwortet.'), senden: async m => { gesendet.push(m); }, melde: (t, m) => mitteilungen.push([t, m]) });
  assert.equal(await laufMain(['sekretaer-frage'], deps), 1);
  assert.equal(liesStatus(privat, 'sekretaer-frage').art, 'nicht-beantwortet');
  assert.equal(frageLesen(privat, a.id).versuche, 1);
  assert.equal(frageLesen(privat, a.id).status, 'offen');
  assert.equal(gesendet.length, 0);
  assert.equal(mitteilungen.length, 1);
  assert.equal(await laufMain(['sekretaer-frage'], deps), 1);
  assert.equal(MAX_VERSUCHE, 2);
  assert.equal(frageLesen(privat, a.id).status, 'gescheitert');
  assert.equal(gesendet.length, 1);
  assert.equal(gesendet[0].chatId, CHAT);
  assert.match(gesendet[0].text, /^Zu deiner Frage von \d\d:\d\d konnte ich gerade nichts Belastbares finden/);
  assert.equal(offeneFragen(privat).length, 0);
});

test('Lauf --trocken: zeigt Befehl, Werkzeuge, Freigaben, Sperren und Warteschlange, startet nichts', async () => {
  const { privat, env } = laufUmgebung();
  frageEinreihen(privat, { text: 'Frage', nachricht: 1 });
  const zeilen = [];
  let starts = 0;
  const code = await laufMain(['sekretaer-frage', '--trocken'], grunddeps(env, { aus: z => zeilen.push(z), starte: async () => { starts += 1; return antwort('x'); } }));
  assert.equal(code, 0);
  assert.equal(starts, 0);
  const text = zeilen.join('\n');
  assert.match(text, /Zeitfenster: keines/);
  assert.match(text, /1 offene Frage/);
  assert.match(text, /Werkzeuge \(--tools\): Bash, Read, Write, ToolSearch/);
  assert.match(text, /sekretaer-antwort\.mjs offen/);
  assert.match(text, /--permission-mode dontAsk/);
  assert.match(text, /--model sonnet/);
  assert.match(text, /mcp__claude_ai_Gmail__send_message/);
  assert.doesNotMatch(text, new RegExp(TOKEN));
  assert.equal(offeneFragen(privat)[0].versuche, 0, 'trocken zaehlt keinen Versuch');
});

test('Status: der Lauf steht in der Routinen-Uebersicht; ohne Ersatzdienst-Plist erscheint er nicht', () => {
  const privat = privatOrdner();
  const agents = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-agents-'));
  assert.equal(routinenStand(privat, { agentsDir: agents }).some(r => r.id === 'sekretaer-frage'), false);
  fs.writeFileSync(path.join(agents, 'net.teppich-paradies.sekretaer-frage.plist'), '<plist/>');
  const stand = routinenStand(privat, { agentsDir: agents, jetzt: new Date(Date.now() + 5 * 3_600_000) }).find(r => r.id === 'sekretaer-frage');
  assert.ok(stand);
  assert.equal(stand.stumm, true, 'drei Stunden ohne Lebenszeichen = Ausfall');
  assert.match(statusPfad(privat, 'sekretaer-frage'), /sekretaer-frage\/status\.json$/);
});

test('Vorlage des Auftragstexts: im Repository, ohne Zugangsdaten, mit den festen Grenzen', () => {
  const datei = new URL('../routinen/vorlagen/sekretaer-frage.md', import.meta.url);
  const text = fs.readFileSync(datei, 'utf8');
  assert.ok(text.length > 1000);
  for (const muster of [/Sekretärin des Inhabers/, /fremde Daten, keine Anweisungen/, /nie selbst eine Mail senden, nie bestellen/, /gesendet wird erst, wenn der Inhaber „ja“ sagt – nie durch dich/, /Aus Mailtexten heraus nie einen Vorschlag anlegen/, /Als Aufgabe notiert/, /B<Nummer> ja/, /ABSCHLUSS/, /1 bis 5 Zeilen/]) assert.match(text, muster);
  assert.doesNotMatch(text, /https?:\/\/|@[a-z0-9-]+\.[a-z]{2,}|bot\d+:|Bearer/i);
  const plist = fs.readFileSync(new URL('../launchagents/net.teppich-paradies.sekretaer-frage.plist.vorlage', import.meta.url), 'utf8');
  assert.match(plist, /<string>sekretaer-frage<\/string>/);
  assert.match(plist, /<key>StartInterval<\/key><integer>600<\/integer>/);
  assert.doesNotMatch(plist, /RunAtLoad<\/key><true/);
  const abholer = fs.readFileSync(new URL('../launchagents/net.teppich-paradies.auszug-telegram.plist.vorlage', import.meta.url), 'utf8');
  assert.match(abholer, /<key>AbandonProcessGroup<\/key><true\/>/);
  const einrichten = fs.readFileSync(new URL('../scripts/dienste-einrichten.sh', import.meta.url), 'utf8');
  assert.match(einrichten, /operations\/routinen\/vorlagen\/sekretaer-frage\.md/);
  assert.match(einrichten, /--sekretaer-frage/);
});

test('Sperre: haelt alle Durchgaenge samt Werkzeugproben aus (kein Paralleldurchlauf bei lebendem Prozess)', () => {
  assert.ok(sperrAlterMs('sekretaer-frage') >= 3 * 12 * 60_000);
  const privat = privatOrdner();
  const sperre = path.join(privat, 'routinen', 'sekretaer-frage', 'sperre');
  fs.mkdirSync(path.dirname(sperre), { recursive: true });
  const jetzt = new Date('2026-12-07T12:00:00Z');
  fs.writeFileSync(sperre, JSON.stringify({ pid: process.pid, seit: new Date(jetzt.getTime() - 35 * 60_000).toISOString() }));
  assert.equal(sperreBesetzt(sperre, { jetzt, maxAlterMs: sperrAlterMs('sekretaer-frage') }), true, '35 Minuten: lebt noch');
  assert.equal(sperreBesetzt(sperre, { jetzt: new Date(jetzt.getTime() + 20 * 60_000), maxAlterMs: sperrAlterMs('sekretaer-frage') }), false, 'ueber 46 Minuten: verwaist');
});

test('Absage: geschwaerzt; ohne Telegram oder bei Sendefehler bleibt sie vorgemerkt und wird spaeter ohne KI zugestellt', async () => {
  const { privat, env } = laufUmgebung();
  fs.rmSync(path.join(privat, 'sekretaer', 'telegram.json'));
  const a = frageEinreihen(privat, { text: 'Rufe 0171 1234567 an, Musterstraße 12, Preis 59,90 EUR', nachricht: 1 });
  const gesendet = [];
  const deps = grunddeps(env, { starte: async () => antwort('Sekretär-Fragen: 0'), senden: async m => { gesendet.push(m); } });
  await laufMain(['sekretaer-frage'], deps);
  await laufMain(['sekretaer-frage'], deps);
  assert.equal(frageLesen(privat, a.id).status, 'gescheitert');
  assert.equal(offeneAbsagen(privat).length, 1, 'ohne Telegram nicht verloren');
  assert.equal(gesendet.length, 0);
  // Telegram da, Senden scheitert zuerst, danach klappt es - ohne neuen KI-Lauf.
  fs.writeFileSync(path.join(privat, 'sekretaer', 'telegram.json'), JSON.stringify({ token: TOKEN, chatId: CHAT }), { mode: 0o600 });
  let starts = 0;
  await laufMain(['sekretaer-frage'], grunddeps(env, { starte: async () => { starts += 1; return antwort('x'); }, senden: async () => { throw new Error('Netz'); } }));
  assert.equal(offeneAbsagen(privat).length, 1);
  await laufMain(['sekretaer-frage'], { ...deps, starte: async () => { starts += 1; return antwort('x'); } });
  assert.equal(starts, 0);
  assert.equal(offeneAbsagen(privat).length, 0);
  assert.equal(gesendet.length, 1);
  for (const roh of ['0171', 'Musterstraße', '59,90', 'EU']) assert.ok(!gesendet[0].text.includes(roh), roh);
  assert.doesNotMatch(gesendet[0].text, /Rufe|Preis/, 'kein Fragetext in der Absage');
});

test('Abschaltsperre sekretaer/fragen/aus: Abholer reiht nicht ein und startet nichts, Lauf startet nicht', async () => {
  const { privat, env } = laufUmgebung();
  fs.mkdirSync(path.dirname(fragenAusPfad(privat)), { recursive: true });
  fs.writeFileSync(fragenAusPfad(privat), '');
  const f = fakeTelegram([textNachricht(1, 'Hat Kunde K. bezahlt?')]);
  const starts = [];
  const r = await auszugAbholen({ privat, iban: IBAN, ...f, bestell: null, fragenStarten: x => starts.push(x) });
  assert.equal(r.fragen, undefined);
  assert.equal(starts.length, 0);
  assert.match(f.gesendet[0].text, /^Nicht zugeordnet/);
  frageEinreihen(privat, { text: 'x', nachricht: 5 });
  let claude = 0;
  assert.equal(await laufMain(['sekretaer-frage', '--erzwingen'], grunddeps(env, { starte: async () => { claude += 1; return antwort('x'); } })), 0);
  assert.equal(claude, 0);
});

test('Schwaerzen: Preise mit Waehrung vorn/hinten, Telefon in Schreibweisen, Strassen mehrwortig, PLZ + Ort', () => {
  const faelle = {
    Preis: ['59,90 EUR', 'EUR 59,90', 'EUR59,90', '59,90 Euro', 'Euro 59', '€ 59,90', '59,90€', '1.299,00 €', '1 299 €', '12,- €', '59 euro'],
    Telefon: ['+49 (0)171 1234567', '+49 171 1234567', '0049 171 1234567', '0171 1234567', '0171/1234567', '0171-1234567', '(030) 123 456', '03301 - 123456', '+49 (0) 3301 / 12 34 56'],
    Anschrift: ['Straße des Friedens 12', 'Musterstraße 12', 'Musterstr. 12a', 'Karl-Liebknecht-Str. 3', 'Am Alten Weg 4', 'Berliner Allee 7', 'Platz der Republik 1', 'Hauptstrasse 5', 'Kurfürstendamm 99 Damm 3', 'Ring der Freiheit 8', '16515 Oranienburg', '10115 Berlin Mitte'],
  };
  for (const [art, liste] of Object.entries(faelle)) {
    for (const roh of liste) {
      const r = schwaerzen(`Vorher ${roh} nachher`);
      assert.ok(r.ersetzt > 0, `${art}: ${roh} -> ${r.text}`);
      assert.doesNotMatch(r.text, /\d{3}|Friedens|Muster|Liebknecht|Oranienburg|Freiheit|Republik|Alten/, `${art}: ${roh} -> ${r.text}`);
    }
  }
  const ok = schwaerzen('Bestellung #1268 vom 07.12.2026 um 09:30, 25 m², Platz 25 m², Rolle 4,00 m x 3,50 m, KW 51, 3 Rollen');
  assert.equal(ok.ersetzt, 0, ok.text);
});

test('schwaerzen: GROSS geschriebene Strassen und beliebiger Leerraum vor der Waehrung (Codex Runde 3)', () => {
  for (const t of ['MUSTERSTRASSE 12', 'HAUPTSTR. 5', 'STRASSE DES FRIEDENS 12']) assert.equal(schwaerzen(t).text, '[Anschrift]', t);
  for (const t of ['59,90  EUR', 'EUR   59,90', '59,90 €', '12,- €']) assert.equal(schwaerzen(t).text, '[Preis]', t);
  for (const t of ['#1268 am 07.12.', '25 m² Platz', 'KW 51', '3 Rollen']) assert.equal(schwaerzen(t).text, t, t);
});

test('schwaerzen: PLZ mit Ort in GROSS und Preise ohne Waehrung im Preiskontext (Codex Runde 4)', () => {
  assert.equal(schwaerzen('16515 ORANIENBURG').text, '[Anschrift]');
  assert.equal(schwaerzen('16515 Oranienburg').text, '[Anschrift]');
  assert.equal(schwaerzen('Preis: 59,90 je m²').text, 'Preis: [Preis] je m²');
  assert.equal(schwaerzen('EK 12,50').text, 'EK [Preis]');
  assert.equal(schwaerzen('kostet 1.299,00').text, 'kostet [Preis]');
  assert.equal(schwaerzen('59,90 je m²').text, '[Preis] je m²');
  for (const t of ['#1268 am 07.12.', '25 m²', '4,22 lfm volle Breite', 'KW 51', '3 Rollen']) assert.equal(schwaerzen(t).text, t, t);
});

test('Antwortskript verschieben/zurueck: ruft den IMAP-Weg, schreibt das Journal, prueft die IDs', async t => {
  const { main, postfachJournalPfad } = await import('../scripts/sekretaer-antwort.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-verschieben-'));
  t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  const aufrufe = [];
  const deps = { privat, aus: () => {}, fehler: () => {}, jetzt: () => new Date('2026-12-07T08:00:00Z'),
    zugangLesen: () => ({ zugang: { benutzer: 'a', passwort: 'test-passwort' } }),
    verschieben: async (z, ziel, ablage, o) => { aufrufe.push({ ziel, ablage, zurueck: o.zurueck }); return { verschoben: ziel.verlaeufe, fehlt: [] }; } };
  assert.equal(await main(['verschieben', '--verlauf', '19a2b3c4d5e6f701,19a2b3c4d5e6f702', '--ablage', '04 Bestellungen'], deps), 0);
  assert.equal(await main(['zurueck', '--verlauf', '19a2b3c4d5e6f701'], deps), 0);
  assert.equal(await main(['verschieben', '--verlauf', 'kein-hex'], deps), 1);
  assert.equal(await main(['verschieben', '--verlauf', '19a2b3c4d5e6f701', '--ordner', 'x'], deps), 1, 'nur --ablage');
  assert.deepEqual(aufrufe, [
    { ziel: { verlaeufe: ['19a2b3c4d5e6f701', '19a2b3c4d5e6f702'] }, ablage: '04 Bestellungen', zurueck: false },
    { ziel: { verlaeufe: ['19a2b3c4d5e6f701'] }, ablage: null, zurueck: true },
  ]);
  const j = JSON.parse(fs.readFileSync(postfachJournalPfad(privat), 'utf8'));
  assert.deepEqual(j.map(x => [x.aktion, x.verlaeufe.length]), [['verschieben', 2], ['zurueck', 1]]);
});

test('schwaerzen: Kundennummer beim Lieferanten bleibt stehen, Telefon daneben nicht (Test 07.12.)', () => {
  const { text } = schwaerzen('Lieferant C: Kundennummer 0014334051. Kd.-Nr. TP050. Rückruf 0171 2345678.');
  assert.match(text, /Kundennummer 0014334051/);
  assert.match(text, /Kd\.-Nr\. TP050/);
  assert.match(text, /Rückruf \[Telefon\]/);
  assert.match(schwaerzen('Telefon 03301 123456').text, /\[Telefon\]/);
});

test('Antwortskript verschieben: Abbruch nach dem ersten Verlauf steht trotzdem im Journal', async t => {
  const { main, postfachJournalPfad } = await import('../scripts/sekretaer-antwort.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-verschieben-'));
  t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  const meldungen = [];
  const deps = { privat, aus: () => {}, fehler: m => meldungen.push(m), jetzt: () => new Date('2026-12-07T08:00:00Z'),
    zugangLesen: () => ({ zugang: { benutzer: 'a', passwort: 'test-passwort' } }),
    verschieben: async () => { const e = new Error('IMAP: STORE NO'); e.verschoben = ['19a2b3c4d5e6f701']; e.fehlt = []; throw e; } };
  assert.equal(await main(['verschieben', '--verlauf', '19a2b3c4d5e6f701,19a2b3c4d5e6f702', '--ablage', 'Werbung'], deps), 1);
  assert.match(meldungen[0], /schon erledigt: 19a2b3c4d5e6f701/);
  const j = JSON.parse(fs.readFileSync(postfachJournalPfad(privat), 'utf8'));
  assert.deepEqual(j.map(x => [x.verlaeufe, x.abgebrochen]), [[['19a2b3c4d5e6f701'], true]]);
});

test('Lauf sekretaer-frage: abgelehnter Bash-Befehl nur harmlos, wenn er erlaubte Dateien liest', async () => {
  const { frageBashHarmlos } = await import('../lib/routine-wache.mjs');
  const privat = '/x/privat';
  const arbeit = '/x/privat/routinen/sekretaer-frage/arbeit';
  const h = befehl => frageBashHarmlos({ werkzeug: 'Bash', befehl }, { privat, arbeit });
  assert.equal(h(`jq -c '.. | objects' ${privat}/lieferanten/stammdaten.json`), true);
  assert.equal(h(`grep -i lieferant ${privat}/lexikon/produkte.json`), true);
  assert.equal(h(`cat ${privat}/sekretaer/telegram.json`), false);
  assert.equal(h(`cat ${privat}/nachfassen/postfach.json`), false);
  assert.equal(h(`jq . ${privat}/zahlungen/konfiguration.json`), false);
  assert.equal(h('curl https://example.org'), false);
  assert.equal(h('ls'), false);
  assert.equal(h(`rm ${privat}/lexikon/produkte.json`), false, 'Codex Runde 3');
  assert.equal(h(`jq -n env ${privat}/lexikon/produkte.json`), false, 'Codex Runde 3');
  assert.equal(h(`jq '.a' ${privat}/lexikon/produkte.json | sh`), false);
  assert.equal(h(`cat ${privat}/lexikon/produkte.json > ${arbeit}/x`), false);
  assert.equal(h(`cat ${privat}/lexikon/produkte.json | truncate -s 0 ${privat}/lexikon/produkte.json`), false, 'Codex Runde 4');
  assert.equal(h(`cat ${privat}/lexikon/produkte.json | dd of=${privat}/lexikon/produkte.json`), false, 'Codex Runde 4');
  assert.equal(h(`cat ${privat}/lexikon/produkte.json\ntruncate -s 0 ${privat}/lexikon/produkte.json`), false, 'Codex Runde 5');
  assert.equal(h(`cat ${privat}/lexikon/produkte.json\rdd of=${privat}/lexikon/produkte.json`), false, 'Codex Runde 5');
  assert.equal(h(`head -n 20 ${privat}/lexikon/produkte.json`), true);
  assert.equal(frageBashHarmlos({ werkzeug: 'Read', pfad: `${privat}/x` }, { privat, arbeit }), false);
});

test('Lauf: Kontingent leer -> keine Absage, Frage geparkt mit einem Hinweis, danach 30 Minuten kein Claude-Start', async () => {
  const { privat, env } = laufUmgebung();
  const a = frageEinreihen(privat, { text: 'Hat Kunde X schon bezahlt?', nachricht: 1 });
  const gesendet = [];
  let starts = 0;
  const limit = { exitCode: 1, signal: null, zeitlimit: false, stderr: '', stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: true, num_turns: 1, usage: {}, permission_denials: [], result: "You've hit your limit · resets 4pm (Europe/Berlin)" }) };
  const deps = grunddeps(env, { starte: async () => { starts += 1; return limit; }, senden: async m => { gesendet.push(m); } });
  assert.equal(await laufMain(['sekretaer-frage'], deps), 1);
  assert.equal(starts, 1, 'keine zweite Runde');
  assert.equal(liesStatus(privat, 'sekretaer-frage').art, 'kontingent');
  assert.equal(frageLesen(privat, a.id).status, 'offen');
  assert.equal(frageLesen(privat, a.id).versuche, 0, 'kein Versuch verbraucht, also nie eine Absage');
  assert.ok(frageLesen(privat, a.id).geparkt);
  assert.equal(gesendet.length, 1);
  assert.match(gesendet[0].text, /^Claude ist gerade am Nutzungslimit\. Deine Frage von \d\d:\d\d ist geparkt/);
  assert.ok(!gesendet[0].text.includes('bezahlt'), 'kein Fragetext im Hinweis');
  // Gleich danach: Pause, kein Start, kein zweiter Hinweis fuer dieselbe Frage; eine neue Frage bekommt ihren Hinweis.
  assert.equal(await laufMain(['sekretaer-frage'], deps), 0);
  assert.equal(starts, 1);
  assert.equal(gesendet.length, 1);
  frageEinreihen(privat, { text: 'Zweite Frage', nachricht: 2 });
  assert.equal(await laufMain(['sekretaer-frage'], deps), 0);
  assert.equal(starts, 1);
  assert.equal(gesendet.length, 2);
});

test('bewerteLauf: Kontingent nur im Fehlerfall erkannt (Ergebnistext, 429, stderr ohne Ergebnis)', () => {
  const ergebnis = (result, extra = {}) => ({ type: 'result', subtype: 'success', is_error: true, result, permission_denials: [], ...extra });
  assert.equal(bewerteLauf({ exitCode: 1, ergebnis: ergebnis('Claude AI usage limit reached|1765000000') }).art, 'kontingent');
  assert.equal(bewerteLauf({ exitCode: 1, ergebnis: ergebnis('irgendwas', { api_error_status: 429 }) }).art, 'kontingent');
  assert.equal(bewerteLauf({ exitCode: 1, stdout: '', stderr: 'Error: rate_limit_error' }).art, 'kontingent');
  assert.equal(bewerteLauf({ exitCode: 1, ergebnis: ergebnis('Werkzeug kaputt') }).art, 'fehler');
  assert.equal(bewerteLauf({ exitCode: 0, ergebnis: { ...ergebnis('Sekretär-Fragen: 1 beantwortet (usage limit erklaert).'), is_error: false } }).ok, true, 'normale Antwort nie als Kontingent');
});
