// Nachgebauter IMAP-Server mit Zustand fuer die Ladenpost-Tests: kennt genau die Befehle, die die Ladenpost sendet.
import { EventEmitter } from 'node:events';

const TEXT = n => `("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" ${n} 1 NIL NIL NIL NIL)`;
const MONATE = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export const imapZeit = d => `${String(d.getUTCDate()).padStart(2, '0')}-${MONATE[d.getUTCMonth()]}-${d.getUTCFullYear()} ${d.toISOString().slice(11, 19)} +0000`;

/**
 * ordner: { NAME: { uid: { kopf, text, am: Date, flaggen: Set, struktur?, teile?: { nr: Text|null } } } }
 * `voll`: so viele Anmeldungen weist der Server erst einmal wegen zu vieler Verbindungen ab.
 * `nachDatum`: SEARCH SINCE filtert wie ein echter Server nach dem Eingangstag; `jetzt`: Uhr fuer abgelegte Mails.
 * `s.ohneAblage = true`: APPEND wird abgelehnt (Ordner "Gesendet" voll oder gesperrt).
 */
export function mailserver(ordner, { move = true, uidplus = true, voll = 0, stummBeimAbmelden = false, nachDatum = false, jetzt = () => new Date() } = {}) {
  const befehle = [];
  const s = { ordner, befehle, naechste: 1000, offen: 0, hoechstens: 0 };
  s.verbinden = () => {
    s.offen += 1; s.hoechstens = Math.max(s.hoechstens, s.offen);
    const sock = new EventEmitter();
    let box = null; let schreibbar = false; let rest = Buffer.alloc(0); let literal = null;
    const senden = t => setImmediate(() => sock.emit('data', Buffer.from(t)));
    const ziel = cmd => /"((?:[^"\\]|\\.)*)"/.exec(cmd)?.[1];
    function befehl(marke, cmd, daten) {
      befehle.push(cmd);
      const ok = (zeilen = '') => senden(`${zeilen}${marke} OK\r\n`);
      const mails = ordner[box] || {};
      const uid = /^UID \w+ (\d+)/.exec(cmd)?.[1];
      if (cmd.startsWith('LOGIN')) { if (voll > 0) { voll -= 1; return senden(`${marke} NO [LIMIT] Too many connections\r\n`); } return ok(); }
      if (cmd === 'CAPABILITY') return ok(`* CAPABILITY IMAP4rev1${move ? ' MOVE' : ''}${uidplus ? ' UIDPLUS' : ''}\r\n`);
      if (cmd.startsWith('LIST')) return ok(Object.keys(ordner).map(n => `* LIST (\\HasNoChildren) "/" "${n}"\r\n`).join(''));
      if (cmd.startsWith('STATUS')) { const m = Object.values(ordner[ziel(cmd)]); return ok(`* STATUS "x" (MESSAGES ${m.length} UNSEEN ${m.filter(x => !x.flaggen.has('\\Seen')).length})\r\n`); }
      if (/^(EXAMINE|SELECT)/.test(cmd)) { box = ziel(cmd); schreibbar = cmd.startsWith('SELECT'); return senden(`* OK [UIDVALIDITY 77] gut\r\n${marke} OK [READ-${schreibbar ? 'WRITE' : 'ONLY'}] offen\r\n`); }
      if (cmd.startsWith('UID SEARCH')) {
        const adr = /FROM "([^"]+)"/.exec(cmd)?.[1];
        const seit = nachDatum && / SINCE (\S+)/.exec(cmd)?.[1];
        const ab = seit ? Date.parse(`${seit} UTC`) : null;
        const nur = /^UID SEARCH UID (\d+)/.exec(cmd)?.[1];
        return ok(`* SEARCH ${Object.keys(mails).filter(u => (!cmd.includes('UNSEEN') || !mails[u].flaggen.has('\\Seen')) && (ab === null || mails[u].am >= ab) && (!adr || mails[u].kopf.toLowerCase().includes(adr.toLowerCase())) && (!nur || u === nur) && (!daten || `${mails[u].kopf}${mails[u].text}`.includes(daten))).join(' ')}\r\n`);
      }
      if (cmd.startsWith('UID FETCH')) {
        const teil = u => {
          const m = mails[u];
          if (cmd.includes('BODYSTRUCTURE')) return `(UID ${u} BODYSTRUCTURE ${m.struktur ? m.struktur : m.pdf ? `(${TEXT(Buffer.byteLength(m.text))}("APPLICATION" "PDF" ("NAME" "Plan.pdf") NIL NIL "BASE64" 12 NIL ("ATTACHMENT" ("FILENAME" "Plan.pdf")) NIL NIL) "MIXED" NIL NIL NIL NIL)` : TEXT(Buffer.byteLength(m.text))})`;
          if (cmd.includes('HEADER')) return `(BODY[HEADER.FIELDS (FROM)] {${Buffer.byteLength(m.kopf)}}\r\n${m.kopf} INTERNALDATE "${imapZeit(m.am)}" FLAGS (${[...m.flaggen].join(' ')}) UID ${u})`;
          if (cmd.includes('INTERNALDATE')) return `(UID ${u} INTERNALDATE "${imapZeit(m.am)}")`;
          const nr = /PEEK\[([\d.]+)\]/.exec(cmd)?.[1];
          if (m.teile) { const t = m.teile[nr]; return t === null ? `(UID ${u} BODY[${nr}] NIL)` : `(UID ${u} BODY[${nr}] {${Buffer.byteLength(t)}}\r\n${t})`; }
          const inhalt = cmd.includes('[2]') ? Buffer.from('%PDF-1').toString('base64') : m.text;
          return `(UID ${u} BODY[1] {${Buffer.byteLength(inhalt)}}\r\n${inhalt})`;
        };
        return ok(cmd.split(' ')[2].split(',').filter(u => mails[u]).map((u, i) => `* ${i + 1} FETCH ${teil(u)}\r\n`).join(''));
      }
      if (cmd.startsWith('APPEND')) {
        if (s.ohneAblage) return senden(`${marke} NO [OVERQUOTA] voll\r\n`);
        const [kopf, ...text] = daten.split('\r\n\r\n');
        ordner[ziel(cmd)][s.naechste++] = { kopf: `${kopf}\r\n`, text: Buffer.from(text.join(''), 'base64').toString('utf8'), roh: daten, am: jetzt(), flaggen: new Set(['\\Seen']) };
        return ok();
      }
      if (!schreibbar) return senden(`${marke} NO nur lesend\r\n`);
      if (cmd.startsWith('UID STORE')) { const [, , , wie, flagge] = cmd.split(' '); if (wie[0] === '+') mails[uid].flaggen.add(flagge.slice(1, -1)); else mails[uid].flaggen.delete(flagge.slice(1, -1)); return ok(); }
      if (/^UID (MOVE|COPY)/.test(cmd)) {
        const neu = s.naechste++;
        ordner[ziel(cmd)][neu] = { ...mails[uid], flaggen: new Set(mails[uid].flaggen) };
        // Wie RFC 4315/6851: die neue Nummer steht bei MOVE in einer eigenen Zeile, bei COPY in der Schlusszeile.
        const kennung = uidplus ? `[COPYUID 77 ${uid} ${neu}] ` : '';
        if (cmd.startsWith('UID MOVE')) { delete mails[uid]; return ok(kennung ? `* OK ${kennung}\r\n` : ''); }
        return senden(`${marke} OK ${kennung}fertig\r\n`);
      }
      if (cmd.startsWith('UID EXPUNGE')) { if (mails[uid].flaggen.has('\\Deleted')) delete mails[uid]; return ok(); }
      if (cmd.startsWith('LOGOUT')) return stummBeimAbmelden ? undefined : ok('* BYE\r\n');
      return senden(`${marke} BAD\r\n`);
    }
    sock.write = roh => {
      rest = Buffer.concat([rest, Buffer.from(roh)]);
      for (;;) {
        if (literal) {
          if (rest.length < literal.laenge + 2) return true;
          const daten = rest.subarray(0, literal.laenge).toString('utf8');
          rest = rest.subarray(literal.laenge + 2);
          const l = literal; literal = null;
          befehl(l.marke, l.cmd, daten);
          continue;
        }
        const ende = rest.indexOf('\r\n');
        if (ende < 0) return true;
        const [marke, ...teile] = rest.subarray(0, ende).toString('utf8').split(' ');
        rest = rest.subarray(ende + 2);
        const cmd = teile.join(' ');
        const m = / ?\{(\d+)\+?\}$/.exec(cmd);
        if (m) { literal = { marke, cmd: cmd.slice(0, m.index), laenge: Number(m[1]) }; senden('+ weiter\r\n'); continue; }
        befehl(marke, cmd, null);
      }
    };
    let zu = false; const weg = () => { if (!zu) { zu = true; s.offen -= 1; } };
    sock.destroy = weg; sock.end = weg;
    senden('* OK bereit\r\n');
    return sock;
  };
  return s;
}
