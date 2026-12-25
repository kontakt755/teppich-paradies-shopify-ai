import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { liesVerlauf, sucheVerlaeufe, MAX_MAILS, MAX_TREFFER, MAX_ZEICHEN } from '../lib/sekretaer-postfach.mjs';
import { main as antwortMain } from '../scripts/sekretaer-antwort.mjs';
import { main as laufMain, argumente } from '../scripts/claude-lauf.mjs';
import { frageAbschliessen, frageEinreihen, offeneFragen } from '../lib/sekretaer-fragen.mjs';
import { FRAGE_LOKAL, LAEUFE, arbeitsOrdner, auftragPfad, claudeArgumente, frageLokalModus, liesStatus } from '../lib/routinen.mjs';
import { pruefeAufruf, wacheKontext } from '../lib/routine-wache.mjs';

// Alle Daten erfunden.
const mail = (von, betreff, text) => Buffer.from(`From: ${von}\r\nSubject: ${betreff}\r\nDate: Mon, 21 Dec 2026 10:00:00 +0100\r\nMessage-ID: <x@beispiel.de>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`);
/** Sitzung wie mitNurLesen: mails = [{ uid, id, thread, labels, roh }]. */
function sitzung(mails) {
  const je = new Map(mails.map(m => [m.uid, m]));
  return {
    suchen: [],
    async suche(q) { this.suchen.push(q); return mails.map(m => m.uid); },
    sucheThread: async t => mails.filter(m => m.thread === t).map(m => m.uid),
    daten: async uids => uids.map(u => { const { uid, id, thread, labels = [] } = je.get(u); return { uid, id, thread, labels }; }),
    kopf: async u => Buffer.from(je.get(u).roh.toString('utf8').split('\r\n\r\n')[0] + '\r\n\r\n'),
    nachricht: async u => je.get(u).roh,
  };
}
const M = (uid, thread, extra = {}) => ({ uid, id: `19a2b3c4d5e6f${700 + uid}`, thread, labels: ['\\Inbox'], roh: mail('Erika Muster <erika@beispiel.de>', `Anfrage ${uid}`, `Text ${uid}`), ...extra });

test('Suche: je Verlauf die neueste Mail, neueste zuerst, ohne Entwuerfe, begrenzt', async () => {
  const s = sitzung([M(1, 'aaaaaa1'), M(2, 'aaaaaa2'), M(3, 'aaaaaa1'), M(4, 'aaaaaa3', { labels: ['\\Draft'] })]);
  const r = await sucheVerlaeufe(s, 'from:Müller');
  assert.deepEqual(s.suchen, ['from:Müller']);
  assert.deepEqual(r.treffer.map(t => [t.verlauf, t.betreff, t.passendeMails, t.imPosteingang]), [['aaaaaa1', 'Anfrage 3', 2, true], ['aaaaaa2', 'Anfrage 2', 1, true]]);
  assert.equal(r.treffer[0].von, 'Erika Muster <erika@beispiel.de>');
  assert.equal(r.weitere, 0);
  const viele = await sucheVerlaeufe(sitzung(Array.from({ length: MAX_TREFFER + 4 }, (_, i) => M(i + 1, `bbbbbb${i}`))), 'x');
  assert.equal(viele.treffer.length, MAX_TREFFER);
  assert.equal(viele.weitere, 4);
  for (const q of ['', '  ', 'a\r\nA2 LOGOUT', 'x'.repeat(400)]) await assert.rejects(sucheVerlaeufe(s, q), /--suche/);
});

test('Verlauf lesen: aelteste zuerst, letzte Mails, Text gekuerzt, unbekannte Kennung abgelehnt', async () => {
  const s = sitzung([...Array.from({ length: MAX_MAILS + 2 }, (_, i) => M(i + 1, 'aaaaaa1')), M(50, 'aaaaaa1', { roh: mail('a@beispiel.de', 'lang', 'y'.repeat(MAX_ZEICHEN + 50)) })]);
  const r = await liesVerlauf(s, 'aaaaaa1');
  assert.equal(r.mails.length, MAX_MAILS);
  assert.equal(r.aeltereMails, 3);
  assert.equal(r.mails.at(-1).gekuerzt, true);
  assert.equal(r.mails.at(-1).text.length, MAX_ZEICHEN);
  assert.match(r.mails[0].text, /^Text 4/);
  await assert.rejects(liesVerlauf(s, 'ccccccc'), /nicht gefunden/);
  await assert.rejects(liesVerlauf(s, 'x; rm'), /--verlauf/);
});

test('Antwortskript: suchen und lesen gehen nur lesend ans Postfach, Zugang erscheint nie', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'frage-postfach-'));
  const aus = [];
  const fehler = [];
  const s = sitzung([M(1, 'aaaaaa1')]);
  const deps = { privat, aus: z => aus.push(z), fehler: z => fehler.push(z), zugangLesen: () => ({ zugang: { benutzer: 'b', passwort: 'GEHEIM' } }), nurLesen: async (_z, arbeit) => arbeit(s) };
  assert.equal(await antwortMain(['suchen', '--suche', 'from:erika'], deps), 0);
  assert.equal(JSON.parse(aus[0]).treffer.length, 1);
  assert.equal(await antwortMain(['lesen', '--verlauf', 'aaaaaa1'], deps), 0);
  assert.match(JSON.parse(aus[1]).mails[0].text, /Text 1/);
  assert.equal(await antwortMain(['suchen', '--verlauf', 'aaaaaa1'], deps), 1);
  assert.equal(await antwortMain(['suchen', '--suche', 'x'], { ...deps, zugangLesen: () => ({ zugang: null, hinweis: 'fehlt' }) }), 1);
  assert.match(fehler.at(-1), /Kein Postfach-Zugang/);
  assert.ok(![...aus, ...fehler].join('').includes('GEHEIM'));
});

test('Lauf ohne Konnektor: keine MCP-Server, kein Gmail, gleiche Leseliste; Wache laesst suchen/lesen zu', () => {
  const u = { privat: '/p', dienst: '/d', home: '/h' };
  const args = claudeArgumente(FRAGE_LOKAL, { dienst: '/d', arbeit: arbeitsOrdner('/p', FRAGE_LOKAL), privat: '/p', prompt: 'x' });
  assert.ok(args.includes('--strict-mcp-config') && args.includes('--restricted'));
  const frei = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));
  assert.ok(!frei.some(f => f.startsWith('mcp__')));
  assert.ok(!LAEUFE[FRAGE_LOKAL].erlaubt.some(f => f.startsWith('mcp__')));
  assert.equal(arbeitsOrdner('/p', FRAGE_LOKAL), arbeitsOrdner('/p', 'sekretaer-frage'), 'das Antwortskript nimmt nur Dateien aus diesem Ordner');
  assert.throws(() => argumente([FRAGE_LOKAL]), /unbekannt/);
  const ctx = wacheKontext(FRAGE_LOKAL, u);
  const darf = (tool_name, tool_input) => pruefeAufruf(FRAGE_LOKAL, { tool_name, tool_input }, ctx).erlaubt;
  const skript = 'node operations/scripts/sekretaer-antwort.mjs';
  assert.equal(darf('Bash', { command: `${skript} suchen --suche 'from:müller subject:(teppich OR muster)'` }), true);
  assert.equal(darf('Bash', { command: `${skript} lesen --verlauf 19a2b3c4d5e6f701` }), true);
  assert.equal(darf('Bash', { command: `${skript} lesen --verlauf 19a2b3c4d5e6f701 | cat` }), false);
  assert.equal(darf('Read', { file_path: '/p/bestelluebersicht/orders.json' }), true);
  assert.equal(darf('Read', { file_path: '/p/sekretaer/telegram.json' }), false);
  assert.equal(darf('Read', { file_path: '/p/nachfassen/postfach.json' }), false);
  assert.equal(darf('mcp__claude_ai_Gmail__create_draft', {}), false);
  // Der Weg mit Konnektor bekommt die neuen Befehle nicht.
  assert.equal(pruefeAufruf('sekretaer-frage', { tool_name: 'Bash', tool_input: { command: `${skript} suchen --suche x` } }, wacheKontext('sekretaer-frage', u)).erlaubt, false);
});

function umgebung(extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frage-lokal-'));
  const privat = path.join(root, 'privat');
  fs.mkdirSync(path.dirname(auftragPfad(privat, 'sekretaer-frage')), { recursive: true });
  fs.writeFileSync(auftragPfad(privat, 'sekretaer-frage'), `Auftrag ${'x'.repeat(150)}\n`);
  fs.mkdirSync(path.join(root, 'dienst'));
  const env = { TP_PRIVAT_DIR: privat, TP_DIENST_DIR: path.join(root, 'dienst'), TP_CLAUDE_BIN: '/bin/false', PATH: process.env.PATH, ...extra };
  frageEinreihen(privat, { text: 'Hat Kunde X geschrieben?', nachricht: 1 });
  const starts = [];
  // Wie claude -p: ohne Konnektor fehlen die Gmail-Werkzeuge im init-Ereignis, Claude tut dann nichts.
  const starte = async (_bin, args) => {
    const lokal = args.includes('--strict-mcp-config');
    starts.push(lokal ? 'lokal' : 'gmail');
    const tools = ['Bash', 'Read', 'Write', ...(lokal ? [] : ['ToolSearch'])];
    if (lokal) for (const f of offeneFragen(privat)) frageAbschliessen(privat, f.id, 'beantwortet', new Date());
    return { exitCode: lokal ? 0 : null, signal: lokal ? null : 'SIGTERM', zeitlimit: false, stderr: '', init: { tools, mcp: [] }, fehlend: lokal ? undefined : ['mcp__claude_ai_Gmail__search_threads'],
      stdout: lokal ? JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, usage: {}, permission_denials: [], result: 'Sekretär-Fragen: 1 beantwortet.' }) : '' };
  };
  return { privat, starts, deps: { env, jetzt: new Date(), aus: () => {}, melde: () => {}, mcpSperren: async () => [], nachziehenAktiv: () => false, warte: async () => {}, starte } };
}

test('Konnektor fehlt: derselbe Durchgang startet ohne ihn neu und beantwortet die Frage; Schalter an/aus', async () => {
  const a = umgebung();
  assert.equal(await laufMain(['sekretaer-frage'], a.deps), 0);
  assert.deepEqual(a.starts, ['gmail', 'lokal']);
  assert.equal(offeneFragen(a.privat).length, 0);
  assert.equal(liesStatus(a.privat, 'sekretaer-frage').ok, true);
  assert.match(liesStatus(a.privat, 'sekretaer-frage').hinweis, /ohne Gmail-Konnektor/);
  const immer = umgebung({ TP_FRAGE_LOKAL: 'an' });
  assert.equal(await laufMain(['sekretaer-frage'], immer.deps), 0);
  assert.deepEqual(immer.starts, ['lokal']);
  const nie = umgebung({ TP_FRAGE_LOKAL: 'aus' });
  assert.equal(await laufMain(['sekretaer-frage'], nie.deps), 1);
  assert.deepEqual(nie.starts, ['gmail']);
  assert.equal(liesStatus(nie.privat, 'sekretaer-frage').art, 'werkzeug-fehlt');
  assert.equal(frageLokalModus({}), 'ersatz');
});
