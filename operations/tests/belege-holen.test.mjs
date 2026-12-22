import assert from 'node:assert/strict';
import test from 'node:test';
import { mailObjekt, quellenJeSuche, sammle, suchplan, absenderText } from '../lib/belege-holen.mjs';

const mail = (von, betreff, text, anhang) => Buffer.from([
  `From: ${von}`, 'To: verkauf@teppich-paradies.net', `Subject: ${betreff}`, 'Date: Mon, 14 Dec 2026 09:00:00 +0100',
  'Message-ID: <x@y>', 'MIME-Version: 1.0',
  ...(anhang
    ? ['Content-Type: multipart/mixed; boundary="B"', '', '--B', 'Content-Type: text/plain; charset=utf-8', '', text, '--B',
      `Content-Type: application/pdf; name="${anhang}"`, `Content-Disposition: attachment; filename="${anhang}"`,
      'Content-Transfer-Encoding: base64', '', Buffer.from('%PDF-1.4 test').toString('base64'), '--B--']
    : ['Content-Type: text/plain; charset=utf-8', '', text]),
].join('\r\n'));

/** Sitzung wie mitNurLesen: jede Suche liefert vorgegebene UIDs, daten/nachricht nach UID. */
function sitzung(nachrichten, treffer) {
  const gesucht = [];
  return {
    gesucht,
    suche: async (q) => { gesucht.push(q); return treffer[gesucht.length - 1] ?? []; },
    daten: async (uids) => uids.map(u => ({ uid: u, id: nachrichten[u].id, thread: nachrichten[u].thread ?? `t${u}`, labels: nachrichten[u].labels ?? [], eingang: '14-Dec-2026' })),
    nachricht: async (uid) => nachrichten[uid].roh,
  };
}

test('mailObjekt liefert alle Felder fuer belege uebernehmen', () => {
  const o = mailObjekt({ roh: mail('Lieferant X <info@lieferant-x.example>', 'Auftragsbestätigung 123', 'Guten Tag', 'AB-123.pdf'), daten: { id: 'abc', thread: 'd01' }, quelle: 'label' });
  assert.deepEqual(Object.keys(o).sort(), ['anhaenge', 'betreff', 'datum', 'id', 'quelle', 'text', 'threadId', 'viewUrl', 'von']);
  assert.equal(o.id, 'abc');
  assert.equal(o.threadId, 'd01');
  assert.equal(o.von, 'Lieferant X <info@lieferant-x.example>');
  assert.equal(o.betreff, 'Auftragsbestätigung 123');
  assert.deepEqual(o.anhaenge, ['AB-123.pdf']);
  assert.equal(o.datum, '2026-12-14T08:00:00.000Z');
  assert.equal(o.viewUrl, 'https://mail.google.com/mail/u/0/#all/d01');
  assert.match(o.text, /Guten Tag/);
});

test('Mail ohne Anzeigename: nur die Adresse', () => {
  assert.equal(absenderText({ name: '', adresse: 'a@b.example' }), 'a@b.example');
});

test('quellenJeSuche passt zu den Suchen des Vorpruefers', () => {
  for (const n of [0, 1, 20, 21, 45]) {
    const domains = Array.from({ length: n }, (_, i) => `d${i}.example`);
    const plan = suchplan({ domains, letzterLauf: '2026-12-14T00:00:00Z' });
    assert.equal(plan.suchen.length, plan.quellen.length, `${n} Domains`);
    assert.equal(plan.quellen.at(-1), 'gls');
    assert.match(plan.suchen.at(-1), /^from:\(gls-pakete\.de\)/);
    assert.equal(plan.quellen[0], 'label');
  }
});

test('sammle: bekannte, gesendete und eigene Mails fallen weg, erste Quelle gewinnt', async () => {
  const n = {
    1: { id: 'a1', roh: mail('X <x@lieferant-x.example>', 'AB', 'text') },
    2: { id: 'a2', roh: mail('X <x@lieferant-x.example>', 'schon da', 'text') },
    3: { id: 'a3', roh: mail('wir <info@teppich-paradies.net>', 'eigene', 'text') },
    4: { id: 'a4', roh: mail('X <x@lieferant-x.example>', 'gesendet', 'text'), labels: ['\\Sent'] },
    5: { id: 'a5', roh: mail('Y <y@lieferant-y.example>', 'Storno', 'text') },
  };
  const s = sitzung(n, [[1, 2, 3, 4], [], [1, 5]]);
  const r = await sammle(s, { suchen: ['q1', 'q2', 'q3'], quellen: ['label', 'lieferant', 'stichwort'], bekannteIds: ['a2'] });
  assert.deepEqual(r.mails.map(m => m.id), ['a1', 'a5']);
  assert.equal(r.mails[0].quelle, 'label');
  assert.equal(r.mails[1].quelle, 'stichwort');
  assert.equal(r.unvollstaendig, false);
  assert.equal(r.gesucht, 3);
});

test('sammle: mehr als max Verlaeufe -> die neuesten, unvollstaendig', async () => {
  const n = {};
  for (let u = 1; u <= 5; u += 1) n[u] = { id: `m${u}`, roh: mail('X <x@lieferant-x.example>', `B${u}`, 't') };
  const s = sitzung(n, [[1, 2, 3, 4, 5]]);
  const r = await sammle(s, { suchen: ['q'], quellen: ['label'], max: 3 });
  assert.deepEqual(r.mails.map(m => m.id), ['m3', 'm4', 'm5']);
  assert.equal(r.unvollstaendig, true);
});

test('sammle: zwei Mails eines Verlaufs zaehlen als ein Verlauf', async () => {
  const n = {
    1: { id: 'm1', thread: 'T', roh: mail('X <x@lieferant-x.example>', 'a', 't') },
    2: { id: 'm2', thread: 'T', roh: mail('X <x@lieferant-x.example>', 'b', 't') },
    3: { id: 'm3', thread: 'U', roh: mail('X <x@lieferant-x.example>', 'c', 't') },
  };
  const r = await sammle(sitzung(n, [[1, 2, 3]]), { suchen: ['q'], quellen: ['label'], max: 2 });
  assert.equal(r.mails.length, 3);
  assert.equal(r.unvollstaendig, false);
});

test('sammle: Fehler beim Lesen bricht ab, nichts Halbes', async () => {
  const n = { 1: { id: 'a', roh: mail('X <x@lieferant-x.example>', 'a', 't') } };
  const s = sitzung(n, [[1]]);
  s.nachricht = async () => { throw new Error('IMAP: Nachricht 1 nicht geliefert'); };
  await assert.rejects(() => sammle(s, { suchen: ['q'], quellen: ['label'] }), /nicht geliefert/);
});

test('sammle: Text wird gekappt', async () => {
  const n = { 1: { id: 'a', roh: mail('X <x@lieferant-x.example>', 'lang', 'x'.repeat(50_000)) } };
  const r = await sammle(sitzung(n, [[1]]), { suchen: ['q'], quellen: ['label'] });
  assert.equal(r.mails[0].text.length, 30_000);
});

test('Dienstleister-Suche: je Regel eine Suche mit Kennzeichen, Quelle lieferant, vor den Stichwortsuchen', () => {
  const dienstleister = [{ domain: 'rechnungsportal.example', lieferant: 'A', kennzeichen: ['KD-4711', 'Beispielmarke'] }];
  const plan = suchplan({ domains: ['a.example'], dienstleister, letzterLauf: '2026-12-14T00:00:00Z' });
  assert.equal(plan.suchen.length, plan.quellen.length);
  assert.match(plan.suchen[3], /^from:\(rechnungsportal\.example\) \("KD-4711" OR "Beispielmarke"\) newer_than:3d/);
  assert.equal(plan.quellen[3], 'lieferant');
  assert.deepEqual(plan.quellen.slice(-3), ['stichwort', 'stichwort', 'gls']);
});
