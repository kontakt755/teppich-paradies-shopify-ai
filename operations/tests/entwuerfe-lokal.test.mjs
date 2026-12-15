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
