import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { verlaufVerschieben, ordnerErlaubt, MAX_VERLAEUFE_JE_AUFRUF } from '../lib/imap-label.mjs';

/** Kleinster IMAP-Server: Nachricht 0xaa liegt in Verlauf 0xbb (UIDs 7 und 8). */
function server() {
  const befehle = [];
  const verbinden = () => {
    const sock = new EventEmitter();
    const senden = text => setImmediate(() => sock.emit('data', Buffer.from(text)));
    sock.write = zeile => {
      const [marke, ...rest] = zeile.trim().split(' ');
      const cmd = rest.join(' ');
      befehle.push(cmd);
      if (cmd.startsWith('LOGIN')) senden(`${marke} OK\r\n`);
      else if (cmd.startsWith('LIST')) senden(`* LIST (\\All \\HasNoChildren) "/" "[Gmail]/All Mail"\r\n${marke} OK\r\n`);
      else if (cmd.startsWith('SELECT')) senden(`* 9 EXISTS\r\n${marke} OK [READ-WRITE]\r\n`);
      else if (cmd === `UID SEARCH X-GM-MSGID ${0xaa}`) senden(`* SEARCH 7\r\n${marke} OK\r\n`);
      else if (cmd.startsWith('UID SEARCH X-GM-MSGID')) senden(`* SEARCH\r\n${marke} OK\r\n`);
      else if (cmd.startsWith('UID FETCH 7 (X-GM-MSGID BODY.PEEK')) { const k = 'From: Shop <news@shop.example>\r\n\r\n'; senden(`* 1 FETCH (X-GM-MSGID ${0xaa} BODY[HEADER.FIELDS (FROM)] {${Buffer.byteLength(k)}}\r\n${k})\r\n${marke} OK\r\n`); }
      else if (cmd.startsWith('UID FETCH 7')) senden(`* 1 FETCH (UID 7 X-GM-MSGID ${0xaa} X-GM-THRID ${0xbb})\r\n${marke} OK\r\n`);
      else if (cmd === `UID SEARCH X-GM-THRID ${0xbb}`) senden(`* SEARCH 7 8\r\n${marke} OK\r\n`);
      else if (cmd === `UID SEARCH X-GM-THRID ${0xbc}`) senden(`* SEARCH 9\r\n${marke} OK\r\n`);
      else if (cmd.startsWith('UID SEARCH X-GM-THRID')) senden(`* SEARCH\r\n${marke} OK\r\n`);
      else if (cmd.startsWith('UID STORE')) senden(`${marke} OK\r\n`);
      else if (cmd.startsWith('LOGOUT')) senden(`* BYE\r\n${marke} OK\r\n`);
      else senden(`${marke} BAD unbekannt\r\n`);
      return true;
    };
    sock.destroy = () => {};
    sock.end = () => {};
    senden('* OK Gimap ready\r\n');
    return sock;
  };
  return { befehle, verbinden };
}
const Z = { benutzer: 'a', passwort: 'test-passwort' };

test('Verschieben: ganzer Verlauf bekommt die Ablage und verlaesst den Posteingang, erst Label dann Inbox', async () => {
  const s = server();
  const r = await verlaufVerschieben(Z, { nachrichten: ['aa', 'cc'] }, '04 Bestellungen', { verbinden: s.verbinden });
  assert.deepEqual(r, { verschoben: ['bb'], fehlt: ['cc'], absender: { bb: 'news@shop.example' } });
  const stores = s.befehle.filter(b => b.startsWith('UID STORE'));
  assert.deepEqual(stores, ['UID STORE 7,8 +X-GM-LABELS ("04 Bestellungen")', 'UID STORE 7,8 -X-GM-LABELS (\\Inbox)']);
  assert.ok(!s.befehle.some(b => /EXPUNGE|\\Deleted|\\Trash|COPY|MOVE/i.test(b)), 'nie loeschen');
});

test('Verschieben: zurueck legt in den Posteingang und nimmt die Ablage ab; nur archivieren ohne Ordner', async () => {
  const s = server();
  await verlaufVerschieben(Z, { verlaeufe: ['bb'] }, 'Werbung', { zurueck: true, verbinden: s.verbinden });
  assert.deepEqual(s.befehle.filter(b => b.startsWith('UID STORE')), ['UID STORE 7,8 +X-GM-LABELS (\\Inbox)', 'UID STORE 7,8 -X-GM-LABELS ("Werbung")']);
  const a = server();
  await verlaufVerschieben(Z, { verlaeufe: ['bb'] }, null, { verbinden: a.verbinden });
  assert.deepEqual(a.befehle.filter(b => b.startsWith('UID STORE')), ['UID STORE 7,8 -X-GM-LABELS (\\Inbox)']);
});

test('Verschieben: nur erlaubte Ablagen, hoechstens 15 Verlaeufe, ohne IDs keine Verbindung', async () => {
  for (const ok of ['04 Bestellungen', '07 AB und Lieferscheine', 'Werbung']) assert.equal(ordnerErlaubt(ok), true, ok);
  for (const nein of ['Auftrag', 'Auftrag übernommen', '\\Inbox', '[Gmail]/Papierkorb', 'TRASH', 'Privat', '', '90 Bearbeitung/Auftrag']) assert.equal(ordnerErlaubt(nein), false, nein);
  await assert.rejects(verlaufVerschieben(Z, { verlaeufe: ['bb'] }, 'Auftrag'), /nicht erlaubt/);
  const viele = Array.from({ length: MAX_VERLAEUFE_JE_AUFRUF + 1 }, (_, i) => (0x100 + i).toString(16));
  await assert.rejects(verlaufVerschieben(Z, { verlaeufe: viele }, null), /Höchstens/);
  assert.deepEqual(await verlaufVerschieben(Z, { verlaeufe: ['kein-hex'] }, null, { verbinden: () => { throw new Error('keine Verbindung erwartet'); } }), { verschoben: [], fehlt: [] });
});

test('Bestellmails ablegen: je Nachricht einzeln, ein Fehler verwirft keinen Teilerfolg, hoechstens 15 je Abgleich', async () => {
  const { bestellVerlaufAblegen } = await import('../lib/bestell-assistent.mjs');
  const ids = Array.from({ length: 20 }, (_, i) => (0x100 + i).toString(16));
  const aufrufe = [];
  const verschieben = async (z, ziel) => { aufrufe.push(ziel.nachrichten); if (aufrufe.length === 2) throw new Error('IMAP weg'); return { verschoben: ['t'], fehlt: [] }; };
  const r = await bestellVerlaufAblegen(Z, ids, '04 Bestellungen', { verschieben });
  assert.equal(aufrufe.length, 15);
  assert.ok(aufrufe.every(a => a.length === 1));
  assert.deepEqual(r.gesetzt, ids.slice(0, 15).filter((_, i) => i !== 1));
});

test('Verschieben: bricht die Verbindung mitten drin ab, kommt das Teilergebnis mit dem Fehler', async () => {
  const s = server();
  let stores = 0;
  const verbinden = () => { const sock = s.verbinden(); const w = sock.write; sock.write = z => { if (/UID STORE/.test(z) && ++stores === 3) { const m = z.trim().split(' ')[0]; setImmediate(() => sock.emit('data', Buffer.from(`${m} NO kaputt\r\n`))); return true; } return w(z); }; return sock; };
  await assert.rejects(verlaufVerschieben(Z, { verlaeufe: ['bb', 'bc'] }, '04 Bestellungen', { verbinden }), e => {
    assert.deepEqual(e.verschoben, ['bb']);
    return true;
  });
});
