import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { eingangFuerClaude, sammleEntwuerfe, wendeAn } from '../lib/entwuerfe-lokal.mjs';
import { liesMessung } from '../lib/postfach-entwuerfe.mjs';

const roh = (von, betreff, text, id) => Buffer.from([
  `From: ${von}`, 'To: kontakt@teppich-paradies.net', `Subject: ${betreff}`, 'Date: Tue, 15 Dec 2026 09:00:00 +0100',
  `Message-ID: <${id}@kunde.example>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', text,
].join('\r\n'));

/** Sitzung wie mitNurLesen: Treffer der Suche, Verlaeufe, Nachrichten. */
function sitzung({ nachrichten, treffer }) {
  const alle = Object.entries(nachrichten).map(([uid, n]) => ({ uid: Number(uid), id: n.id, thread: n.thread, labels: n.labels || [], eingang: '15-Dec-2026' }));
  return {
    suche: async () => treffer,
    sucheThread: async (t) => alle.filter(n => n.thread === t).map(n => n.uid),
    daten: async (uids) => alle.filter(n => uids.includes(n.uid)),
    absender: async (uids) => uids.map(u => ({ id: nachrichten[u].id, adressen: [nachrichten[u].adresse] })),
    nachricht: async (uid) => nachrichten[uid].roh,
  };
}

const KUNDE = { id: 'aaa111', thread: 'fed111', adresse: 'kundin@kunde.example', roh: roh('Frau Muster <kundin@kunde.example>', 'Frage zum Aufmaß', 'Können Sie bei uns ausmessen?', 'm1') };

function umgebung() {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'entw-lokal-'));
  return { privat, zugang: { absender: 'kontakt@teppich-paradies.net', absenderName: 'Teppich Paradies', benutzer: 'kontakt@teppich-paradies.net', passwort: 'x' } };
}

const entscheidung = (mailId = 'aaa111', threadId = 'fed111') => ({
  mailId, threadId, klasse: 'E2', stufe: 'ENTWURF', vertrauen: 0.8, grund: null,
  entwurf: { replyToMessageId: mailId, to: ['kundin@kunde.example'], subject: 'Re: Frage zum Aufmaß', body: 'Guten Tag Frau Muster,\n\nvielen Dank für Ihre Nachricht. [Termin eintragen]\n\nMit freundlichen Grüßen\nIhr Team von Teppich Paradies Oranienburg' },
});

test('sammle: neue Kundenmail mit Verlauf, Absender und Flags; Entwuerfe und Gesendetes zaehlen nicht als neu', async () => {
  const s = sitzung({
    nachrichten: {
      1: KUNDE,
      2: { id: 'bbb222', thread: 'fed222', adresse: 'x@y.example', roh: roh('X <x@y.example>', 'alt', 'text', 'm2'), labels: ['\\Sent'] },
      3: { id: 'ccc333', thread: 'fed111', adresse: 'kontakt@teppich-paradies.net', roh: roh('Wir <kontakt@teppich-paradies.net>', 'Re: Frage zum Aufmaß', 'Antwort', 'm3'), labels: ['\\Draft'] },
    },
    treffer: [1, 2, 3],
  });
  const g = await sammleEntwuerfe(s, { bekannteIds: [] });
  assert.equal(g.verlaeufe.length, 1);
  const v = g.verlaeufe[0];
  assert.equal(v.threadId, 'fed111');
  assert.deepEqual(v.neueIds, ['aaa111']);
  assert.equal(v.hatEntwurf, true, 'der Entwurf im Verlauf wird erkannt');
  assert.equal(v.nachrichten.length, 1, 'der Entwurf selbst ist keine Mail des Verlaufs');
  assert.equal(v.nachrichten[0].neu, true);
  assert.equal(v.nachrichten[0].messageId, '<m1@kunde.example>');
  assert.deepEqual(g.absender, [{ id: 'aaa111', adressen: ['kundin@kunde.example'] }, { id: 'ccc333', adressen: ['kontakt@teppich-paradies.net'] }]);
  const f = eingangFuerClaude(g);
  assert.equal(f.verlaeufe[0].nachrichten[0].text.includes('ausmessen'), true);
  assert.equal(JSON.stringify(f).includes('passwort'), false);
});

test('sammle: bekannte Mails fallen weg, hoechstens max Verlaeufe, Rest wird gezaehlt, beantwortet erkannt', async () => {
  const n = {};
  for (let i = 1; i <= 3; i += 1) n[i] = { id: `a${i}`, thread: `t${i}`, adresse: `k${i}@k.example`, roh: roh(`K <k${i}@k.example>`, `B${i}`, 't', `m${i}`) };
  n[4] = { id: 'a1b', thread: 't1', adresse: 'kontakt@teppich-paradies.net', roh: roh('Wir <kontakt@teppich-paradies.net>', 'Re: B1', 'Antwort', 'm1b'), labels: ['\\Sent'] };
  const g = await sammleEntwuerfe(sitzung({ nachrichten: n, treffer: [1, 2, 3] }), { bekannteIds: ['a2'], max: 1 });
  assert.equal(g.verlaeufe.length, 1);
  assert.equal(g.verlaeufe[0].threadId, 't3', 'neuester Verlauf zuerst');
  assert.equal(g.rest, 1);
  const g2 = await sammleEntwuerfe(sitzung({ nachrichten: n, treffer: [1] }), {});
  assert.equal(g2.verlaeufe[0].beantwortet, true, 'eigene Mail nach der Kundenmail');
});

test('wendeAn: Entwurf wird geprueft, abgelegt, gelabelt und gemessen', async () => {
  const { privat, zugang } = umgebung();
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  const abgelegt = [];
  const gelabelt = [];
  const r = await wendeAn({
    privat, gesammelt: g, entscheidungen: [entscheidung()], zugang,
    ablegen: async (z, daten) => { abgelegt.push(String(daten)); },
    label: async (z, ids, name) => { gelabelt.push([ids, name]); return { gesetzt: ids, fehlt: [] }; },
  });
  assert.equal(r.entwuerfe, 1);
  assert.deepEqual(r.abgelehnt, []);
  assert.match(abgelegt[0], /In-Reply-To: <m1@kunde\.example>/);
  assert.match(abgelegt[0], /To: kundin@kunde\.example/);
  assert.deepEqual(gelabelt, [[['aaa111'], '90 Bearbeitung/KI/Antwort prüfen']]);
  const m = liesMessung(privat);
  assert.equal(m.length, 1);
  assert.equal(m[0].entwurf, true);
  assert.equal(JSON.stringify(m).includes('kundin@'), false, 'keine Adressen in der Messung');
});

test('wendeAn: falscher Empfaenger, Preis im Text, schon Entwurf im Verlauf -> kein Entwurf', async () => {
  const { privat, zugang } = umgebung();
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  let gelegt = 0;
  const deps = { privat, zugang, ablegen: async () => { gelegt += 1; }, label: async () => ({ gesetzt: [], fehlt: [] }) };
  const fremd = entscheidung(); fremd.entwurf.to = ['anderer@fremd.example'];
  const preis = entscheidung(); preis.entwurf.body = 'Guten Tag,\n\nder Preis beträgt 59,90 €.\n\nMit freundlichen Grüßen';
  const r = await wendeAn({ ...deps, gesammelt: g, entscheidungen: [fremd] });
  assert.equal(gelegt, 0);
  assert.match(r.abgelehnt[0], /Absender|Antwort-an/);
  const r2 = await wendeAn({ ...deps, gesammelt: g, entscheidungen: [preis] });
  assert.equal(gelegt, 0);
  assert.equal(r2.abgelehnt.length, 1);
  assert.equal(liesMessung(privat).at(-1).grund, 'unsicher', 'jede Mail bekommt nur eine Messzeile');
  // Eigene Umgebung: eine schon gemessene Mail bekommt keine zweite Zeile.
  const frisch = umgebung();
  const mitEntwurf = { ...g, verlaeufe: [{ ...g.verlaeufe[0], hatEntwurf: true }] };
  const r3 = await wendeAn({ ...deps, privat: frisch.privat, gesammelt: mitEntwurf, entscheidungen: [entscheidung()] });
  assert.equal(gelegt, 0);
  assert.match(r3.abgelehnt[0], /schon einen Entwurf/);
  const z = liesMessung(frisch.privat).at(-1);
  assert.equal(z.grund, 'schon-entwurf');
  assert.equal(z.entwurf, false);
});

test('wendeAn: erfundene Mail-ID, Mail eines fremden Verlaufs und ungueltige Klasse werden abgelehnt', async () => {
  const { privat, zugang } = umgebung();
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  const r = await wendeAn({
    privat, zugang, gesammelt: g, ablegen: async () => { throw new Error('darf nicht'); }, label: async () => ({ gesetzt: [], fehlt: [] }),
    entscheidungen: [entscheidung('ddd444', 'fed111'), entscheidung('aaa111', 'fed999'), { ...entscheidung(), klasse: 'Z9' }],
  });
  assert.equal(r.entwuerfe, 0);
  assert.equal(r.abgelehnt.length, 3);
  assert.equal(liesMessung(privat).length, 0);
});

test('wendeAn: NUR-MENSCH setzt das Dringend-Label und legt keinen Entwurf an', async () => {
  const { privat, zugang } = umgebung();
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  const gelabelt = [];
  const e = { mailId: 'aaa111', threadId: 'fed111', klasse: 'N1', stufe: 'NUR-MENSCH', vertrauen: 0.9, grund: null };
  const r = await wendeAn({ privat, zugang, gesammelt: g, entscheidungen: [e], ablegen: async () => { throw new Error('nein'); }, label: async (z, ids, name) => { gelabelt.push(name); return { gesetzt: ids, fehlt: [] }; } });
  assert.equal(r.entwuerfe, 0);
  assert.deepEqual(gelabelt, ['90 Bearbeitung/KI/Dringend']);
  assert.equal(liesMessung(privat)[0].stufe, 'NUR-MENSCH');
});

test('wendeAn: scheitert das Ablegen, gibt es keine Messzeile mit Entwurf und der naechste Takt versucht es neu', async () => {
  const { privat, zugang } = umgebung();
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  const r = await wendeAn({ privat, zugang, gesammelt: g, entscheidungen: [entscheidung()], ablegen: async () => { throw new Error('IMAP: ECONNRESET'); }, label: async () => ({ gesetzt: [], fehlt: [] }) });
  assert.equal(r.entwuerfe, 0);
  assert.match(r.abgelehnt.join(' '), /nicht abgelegt/);
  assert.equal(r.messung.gescheitert, 1);
  assert.equal(liesMessung(privat).length, 0, 'erster Fehlversuch: keine Zeile, damit der naechste Takt es neu versucht');
});

// --- Etappe 2: Eingang als Dateien, Schalter, Einbau in den Dienst -------------------

import { main, argumente } from '../scripts/claude-lauf.mjs';
import { liesEntscheidungen, schreibeEingang } from '../lib/entwuerfe-lokal.mjs';
import { LAEUFE, ENTWUERFE_LOKAL, arbeitsOrdner, auftragPfad, claudeArgumente, entwuerfeLokalAn, entwuerfeLokalPfad, liesStatus } from '../lib/routinen.mjs';
import { pruefeAufruf, wacheKontext } from '../lib/routine-wache.mjs';

/** Wie sitzung(), aber mit Antworten auf die Adress-Suchen. */
function sitzungMitAdresse({ nachrichten, treffer, adressSuchen }) {
  const s = sitzung({ nachrichten, treffer });
  return { ...s, suche: async (q) => {
    for (const [anfang, uids] of Object.entries(adressSuchen)) if (q.startsWith(anfang)) return uids;
    return q.includes('kundin@') ? [] : treffer;
  } };
}

test('sammle: Antwort schon in einem anderen Verlauf gesendet und frueherer Verlauf derselben Adresse werden erkannt', async () => {
  const nachrichten = {
    1: KUNDE,
    7: { id: 'fff777', thread: 'fed777', adresse: 'kontakt@teppich-paradies.net', roh: roh('Wir <kontakt@teppich-paradies.net>', 'Ihre Anfrage', 'Antwort', 'm7'), labels: ['\\Sent'] },
  };
  const g = await sammleEntwuerfe(sitzungMitAdresse({ nachrichten, treffer: [1], adressSuchen: { 'in:sent to:kundin@kunde.example': [7], 'kundin@kunde.example newer_than:14d': [7] } }), {});
  assert.equal(g.verlaeufe[0].beantwortet, true);
  assert.equal(g.verlaeufe[0].fruehereVerlaeufe, 1);
  assert.deepEqual(g.verlaeufe[0].nachrichten[0].antwortAn, ['kundin@kunde.example']);
});

test('sammle: Verlauf mit frueherem Entwurf aus der Messung gilt als Verlauf mit Entwurf', async () => {
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), { threadsMitEntwurf: ['fed111'] });
  assert.equal(g.verlaeufe[0].hatEntwurf, true);
});

test('wendeAn: KLAR bei frueherem Verlauf derselben Adresse gibt keinen Entwurf', async () => {
  const { privat, zugang } = umgebung();
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  g.verlaeufe[0].fruehereVerlaeufe = 2;
  const e = { ...entscheidung(), klasse: 'K2', stufe: 'KLAR' };
  const r = await wendeAn({ privat, zugang, gesammelt: g, entscheidungen: [e], ablegen: async () => { throw new Error('darf nicht'); }, label: async () => ({ gesetzt: [], fehlt: [] }) });
  assert.equal(r.entwuerfe, 0);
  assert.match(r.abgelehnt[0], /KLAR nicht/);
});

test('wendeAn: zweite neue Mail im selben Verlauf bekommt keinen zweiten Entwurf (folgemail)', async () => {
  const { privat, zugang } = umgebung();
  const zweite = { id: 'aaa222', thread: 'fed111', adresse: 'kundin@kunde.example', roh: roh('Frau Muster <kundin@kunde.example>', 'Re: Frage zum Aufmaß', 'Nachtrag', 'm9') };
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE, 2: zweite }, treffer: [1, 2] }), {});
  let gelegt = 0;
  await wendeAn({ privat, zugang, gesammelt: g, entscheidungen: [entscheidung('aaa222'), entscheidung('aaa111')], ablegen: async () => { gelegt += 1; }, label: async (z, ids) => ({ gesetzt: ids, fehlt: [] }) });
  assert.equal(gelegt, 1);
  assert.equal(liesMessung(privat).find(z => z.mailId === 'aaa111').grund, 'folgemail');
});

test('wendeAn: scheitert das Dringend-Label, bleibt die Mail ohne Messzeile und kommt wieder', async () => {
  const { privat, zugang } = umgebung();
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  const e = { mailId: 'aaa111', threadId: 'fed111', klasse: 'N1', stufe: 'NUR-MENSCH', vertrauen: 0.9, grund: null };
  await wendeAn({ privat, zugang, gesammelt: g, entscheidungen: [e], ablegen: async () => {}, label: async () => { throw new Error('IMAP weg'); } });
  assert.equal(liesMessung(privat).length, 0);
});

test('Eingang als Dateien und Entscheidungen lesen: je Verlauf eine Datei, Symlink und kaputtes JSON zaehlen nicht', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entw-eingang-'));
  const g = await sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {});
  assert.equal(schreibeEingang(dir, g), 1);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'eingang.json'), 'utf8'));
  assert.deepEqual(index.verlaeufe, [{ datei: 'verlauf-01.json', threadId: 'fed111', neueMailIds: ['aaa111'] }]);
  assert.match(fs.readFileSync(path.join(dir, 'verlauf-01.json'), 'utf8'), /ausmessen/);
  assert.equal(liesEntscheidungen(dir), null);
  fs.writeFileSync(path.join(dir, 'entscheidungen.json'), '{kaputt');
  assert.equal(liesEntscheidungen(dir), null);
  fs.rmSync(path.join(dir, 'entscheidungen.json'));
  fs.symlinkSync(path.join(dir, 'eingang.json'), path.join(dir, 'entscheidungen.json'));
  assert.equal(liesEntscheidungen(dir), null);
});

test('Lauf ohne Konnektor: nur Read und Write, keine MCP-Server, nicht als eigener Lauf startbar', () => {
  const def = LAEUFE[ENTWUERFE_LOKAL];
  assert.deepEqual(def.erlaubt, ['Read', 'Write']);
  const args = claudeArgumente(ENTWUERFE_LOKAL, { dienst: '/d', arbeit: '/p/a', privat: '/p', prompt: 'x' });
  assert.ok(args.includes('--restricted') && args.includes('--strict-mcp-config'));
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Write');
  const ctx = wacheKontext(ENTWUERFE_LOKAL, { privat: '/p', dienst: '/d' });
  const darf = (tool_name, tool_input) => pruefeAufruf(ENTWUERFE_LOKAL, { tool_name, tool_input }, ctx).erlaubt;
  assert.equal(darf('Write', { file_path: path.join(ctx.arbeit, 'entscheidungen.json') }), true);
  assert.equal(darf('Read', { file_path: '/p/nachfassen/postfach.json' }), false);
  assert.equal(darf('Write', { file_path: '/p/routinen/postfach-entwuerfe/lokal-an' }), false);
  assert.equal(darf('Bash', { command: 'date -u +%s' }), false);
  assert.equal(darf('mcp__claude_ai_Gmail__create_draft', {}), false);
  assert.throws(() => argumente([ENTWUERFE_LOKAL]), /unbekannt/);
  assert.throws(() => argumente(['postfach', '--probe']), /nur fuer postfach-entwuerfe/);
});

test('Schalter: aus ohne Datei, an mit Datei, Umgebung geht vor', () => {
  const { privat } = umgebung();
  assert.equal(entwuerfeLokalAn(privat), false);
  fs.mkdirSync(path.dirname(entwuerfeLokalPfad(privat)), { recursive: true });
  fs.writeFileSync(entwuerfeLokalPfad(privat), '');
  assert.equal(entwuerfeLokalAn(privat), true);
  assert.equal(entwuerfeLokalAn(privat, { TP_ENTWUERFE_LOKAL: 'aus' }), false);
});

/** Ein ganzer Dienstlauf mit gefaelschtem Claude, Postfach und IMAP. */
async function dienstlauf({ claude, argv = ['postfach-entwuerfe', '--erzwingen'], an = true }) {
  const { privat, zugang } = umgebung();
  const datei = auftragPfad(privat, ENTWUERFE_LOKAL);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, 'Ordne die Mails ein. '.repeat(20));
  fs.mkdirSync(path.dirname(entwuerfeLokalPfad(privat)), { recursive: true });
  if (an) fs.writeFileSync(entwuerfeLokalPfad(privat), '');
  const arbeit = arbeitsOrdner(privat, ENTWUERFE_LOKAL);
  const gesehen = { starts: 0, dateien: [], abgelegt: 0, labels: [], zeilen: [] };
  const code = await main(argv, {
    env: { TP_PRIVAT_DIR: privat, TP_DIENST_DIR: privat }, aus: z => gesehen.zeilen.push(z), melde: () => {},
    jetzt: new Date('2026-12-16T09:00:00Z'), nachziehenAktiv: () => false, warte: async () => {},
    entwuerfeAbfragen: async () => ({ gefunden: ['aaa111'], absender: [] }),
    zugangLesen: () => ({ zugang }),
    entwuerfeSammeln: () => sammleEntwuerfe(sitzung({ nachrichten: { 1: KUNDE }, treffer: [1] }), {}),
    entwurfAblegen: async () => { gesehen.abgelegt += 1; },
    labelSetzen: async (z, ids, name) => { gesehen.labels.push(name); return { gesetzt: ids, fehlt: [] }; },
    starte: async () => {
      gesehen.starts += 1;
      gesehen.dateien = fs.readdirSync(arbeit).sort();
      return claude(arbeit);
    },
  });
  return { code, privat, arbeit, ...gesehen };
}

const fertig = { exitCode: 0, init: { tools: ['Read', 'Write'], mcp: [] }, aufrufe: [], wache: [], ergebnis: { type: 'result', subtype: 'success', result: 'fertig', usage: {} } };

test('Dienst ohne Konnektor: Eingang liegt bereit, Entwurf wird abgelegt, Arbeitsordner ist danach leer', async () => {
  const r = await dienstlauf({ claude: (arbeit) => {
    fs.writeFileSync(path.join(arbeit, 'entscheidungen.json'), JSON.stringify([entscheidung()]));
    return fertig;
  } });
  assert.equal(r.code, 0, r.zeilen.join('\n'));
  assert.equal(r.starts, 1);
  assert.deepEqual(r.dateien, ['eingang.json', 'verlauf-01.json']);
  assert.equal(r.abgelegt, 1);
  assert.deepEqual(r.labels, ['90 Bearbeitung/KI/Antwort prüfen']);
  assert.deepEqual(fs.readdirSync(r.arbeit), []);
  assert.match(liesStatus(r.privat, 'postfach-entwuerfe').meldung, /Mails 1 · Entwürfe 1 .* \(ohne Konnektor\)/);
});

test('Dienst ohne Konnektor: endet Claude mit Fehler, wird nichts abgelegt und der Ordner trotzdem geleert', async () => {
  const r = await dienstlauf({ claude: (arbeit) => {
    fs.writeFileSync(path.join(arbeit, 'entscheidungen.json'), JSON.stringify([entscheidung()]));
    return { ...fertig, exitCode: 1, ergebnis: { type: 'result', subtype: 'error_during_execution', is_error: true } };
  } });
  assert.equal(r.code, 1);
  assert.equal(r.abgelegt, 0);
  assert.equal(liesMessung(r.privat).length, 0);
  assert.deepEqual(fs.readdirSync(r.arbeit), []);
  assert.equal(liesStatus(r.privat, 'postfach-entwuerfe').ok, false);
});

test('Dienst ohne Konnektor: keine Ergebnisdatei ist eine Stoerung', async () => {
  const r = await dienstlauf({ claude: () => fertig });
  assert.equal(r.code, 1);
  assert.equal(liesStatus(r.privat, 'postfach-entwuerfe').art, 'nicht-uebernommen');
});

test('Probe: echter Weg ohne Ablage, ohne Label, ohne Messung und ohne Status', async () => {
  const r = await dienstlauf({ argv: ['postfach-entwuerfe', '--probe', '--erzwingen'], an: false, claude: (arbeit) => {
    fs.writeFileSync(path.join(arbeit, 'entscheidungen.json'), JSON.stringify([entscheidung()]));
    return fertig;
  } });
  assert.equal(r.code, 0, r.zeilen.join('\n'));
  assert.equal(r.abgelegt, 0);
  assert.deepEqual(r.labels, []);
  assert.equal(liesMessung(r.privat).length, 0);
  assert.equal(fs.existsSync(path.join(r.privat, 'routinen', 'postfach-entwuerfe', 'entwurf-spuren.jsonl')), false);
  assert.equal(fs.existsSync(path.join(r.privat, 'routinen', 'postfach-entwuerfe', 'status.json')), false);
  assert.match(r.zeilen.join('\n'), /Probe \(nichts abgelegt, nichts gelabelt\): ok/);
});
