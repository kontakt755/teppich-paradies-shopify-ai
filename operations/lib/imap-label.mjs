/**
 * Ein Gmail-Label per IMAP an Nachrichten haengen (X-GM-LABELS), fuer die Muster-Absagen
 * (operations/lib/muster-absagen.mjs). Neben dem APPEND der Entwuerfe (mail-entwuerfe.mjs) die
 * einzige schreibende IMAP-Stelle - und sie kann nur eines: "+X-GM-LABELS" mit einem Label setzen.
 * Kein Entfernen, kein Verschieben, kein Loeschen, keine Flags (\Seen bleibt, wie es ist).
 *
 * Gmail fuehrt Labels wie Ordner im modifizierten UTF-7 (RFC 3501 5.1.3): "verfügbar" ist
 * "verf&APw-gbar". Gibt es das Label nicht, legt Gmail es nicht an, sondern lehnt ab - das soll
 * so sein: das Label pflegt der Mensch.
 */

import { verbinde, anmelden, pruefe, imapText, alleNachrichtenOrdner, suchErgebnis } from './imap-lesen.mjs';

/** Modifiziertes UTF-7 fuer Ordner- und Labelnamen. */
export function utf7Imap(text) {
  let aus = '';
  let puffer = '';
  const leeren = () => {
    if (!puffer) return;
    const b = Buffer.alloc(puffer.length * 2);
    for (let i = 0; i < puffer.length; i += 1) b.writeUInt16BE(puffer.charCodeAt(i), i * 2);
    aus += `&${b.toString('base64').replace(/=+$/, '').replace(/\//g, ',')}-`;
    puffer = '';
  };
  for (const z of String(text)) {
    const c = z.codePointAt(0);
    if (c >= 0x20 && c <= 0x7e) { leeren(); aus += z === '&' ? '&-' : z; } else puffer += z;
  }
  leeren();
  return aus;
}

/**
 * Setzt `label` an die Nachrichten mit den Gmail-IDs `ids` (hexadezimal wie die Gmail-API).
 * @returns {Promise<{gesetzt: string[], fehlt: string[]}>}  fehlt: im Postfach nicht (mehr) gefunden
 */
export async function labelSetzen(zugang, ids, label, { host = 'imap.gmail.com', port = 993, verbinden, zeitLimitMs = 60_000 } = {}) {
  const liste = [...new Set(ids)].filter(id => /^[0-9a-f]+$/i.test(String(id)));
  if (!liste.length) return { gesetzt: [], fehlt: [] };
  const v = await verbinde({ host, port, verbinden, zeitLimitMs });
  try {
    await anmelden(v, zugang);
    const ordner = alleNachrichtenOrdner(pruefe(await v.befehl('LIST "" "*"'), 'LIST').zeilen);
    if (!ordner) throw new Error('IMAP: Ordner „Alle Nachrichten“ nicht gefunden');
    pruefe(await v.befehl(`SELECT ${imapText(ordner)}`), 'SELECT');
    const name = imapText(utf7Imap(label));
    const gesetzt = [];
    const fehlt = [];
    for (const id of liste) {
      const uids = suchErgebnis(pruefe(await v.befehl(`UID SEARCH X-GM-MSGID ${BigInt(`0x${id}`).toString(10)}`), 'SEARCH').zeilen);
      if (!uids.length) { fehlt.push(id); continue; }
      pruefe(await v.befehl(`UID STORE ${uids.map(Number).join(',')} +X-GM-LABELS (${name})`), 'STORE');
      gesetzt.push(id);
    }
    return { gesetzt, fehlt };
  } finally {
    await v.schliessen();
  }
}
