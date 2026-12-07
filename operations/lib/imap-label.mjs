/**
 * Ein Gmail-Label per IMAP an Nachrichten haengen (X-GM-LABELS), fuer die Muster-Absagen
 * (operations/lib/muster-absagen.mjs). Neben dem APPEND der Entwuerfe (mail-entwuerfe.mjs) die
 * einzige schreibende IMAP-Stelle. `labelSetzen` kann nur "+X-GM-LABELS" mit einem Label setzen;
 * `verlaufVerschieben` (Sekretaer, Inhaber 07.12.2026) setzt ein erlaubtes Ablage-Label und nimmt den Verlauf
 * aus dem Posteingang - umkehrbar. Nie Loeschen, nie Papierkorb, keine Flags (\Seen bleibt, wie es ist).
 *
 * Gmail fuehrt Labels wie Ordner im modifizierten UTF-7 (RFC 3501 5.1.3): "verfügbar" ist
 * "verf&APw-gbar". Gibt es das Label nicht, legt Gmail es nicht an, sondern lehnt ab - das soll
 * so sein: das Label pflegt der Mensch.
 */

import { verbinde, anmelden, pruefe, imapText, alleNachrichtenOrdner, suchErgebnis, nachrichtenDaten, absenderAus } from './imap-lesen.mjs';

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

/**
 * Ordner (Labels), in die verschoben werden darf: die nummerierten Ablagen des Inhabers ("04 Bestellungen",
 * "07 AB und Lieferscheine" …) und "Werbung". Nie "Auftrag"/"Auftrag übernommen" (daraus legt die Monteur-App
 * sofort Auftraege an), nie Systemordner (\Inbox, \Trash, \Spam …).
 */
export function ordnerErlaubt(label) {
  const s = String(label ?? '').trim();
  if (!s || s.length > 80 || s.startsWith('\\') || /^\[?gmail\]?/i.test(s)) return false;
  if (/^auftrag/i.test(s) || /(^|\/)\s*auftrag/i.test(s)) return false;
  return /^\d{2} \S/.test(s) || s === 'Werbung';
}

/** Hoechstens so viele Verlaeufe je Aufruf - "alles aufraeumen" geht so nicht in einem Zug. */
export const MAX_VERLAEUFE_JE_AUFRUF = 15;

/**
 * Verschiebt ganze Gmail-Verlaeufe: Label `label` setzen (wenn angegeben) und aus dem Posteingang nehmen
 * (= Archivieren, umkehrbar). Mit `zurueck: true` kommt der Verlauf wieder in den Posteingang und das Label
 * `label` wird entfernt. Nie Loeschen, nie Papierkorb, keine Flags.
 * @param {object} zugang
 * @param {{ verlaeufe?: string[], nachrichten?: string[] }} ziel  Gmail-IDs (hex): Verlaeufe direkt oder
 *        Nachrichten, deren ganzer Verlauf gemeint ist
 * @returns {Promise<{ verschoben: string[], fehlt: string[], absender: Object<string,string> }>}  verschoben: Verlaufs-IDs (hex); absender: Verlauf → Adresse
 */
export async function verlaufVerschieben(zugang, { verlaeufe = [], nachrichten = [] } = {}, label = null, { zurueck = false, host = 'imap.gmail.com', port = 993, verbinden, zeitLimitMs = 60_000 } = {}) {
  if (label != null && !ordnerErlaubt(label)) throw new Error(`Ordner „${label}“ ist nicht erlaubt`);
  const hex = x => /^[0-9a-f]{1,20}$/i.test(String(x));
  const v1 = [...new Set(verlaeufe.map(String))].filter(hex);
  const n1 = [...new Set(nachrichten.map(String))].filter(hex);
  if (v1.length + n1.length > MAX_VERLAEUFE_JE_AUFRUF) throw new Error(`Höchstens ${MAX_VERLAEUFE_JE_AUFRUF} Verläufe je Aufruf`);
  if (!v1.length && !n1.length) return { verschoben: [], fehlt: [] };
  const v = await verbinde({ host, port, verbinden, zeitLimitMs });
  try {
    await anmelden(v, zugang);
    const ordner = alleNachrichtenOrdner(pruefe(await v.befehl('LIST "" "*"'), 'LIST').zeilen);
    if (!ordner) throw new Error('IMAP: Ordner „Alle Nachrichten“ nicht gefunden');
    pruefe(await v.befehl(`SELECT ${imapText(ordner)}`), 'SELECT');
    const fehlt = [];
    const threads = new Set(v1.map(x => x.toLowerCase()));
    for (const id of n1) {
      const uids = suchErgebnis(pruefe(await v.befehl(`UID SEARCH X-GM-MSGID ${BigInt(`0x${id}`).toString(10)}`), 'SEARCH').zeilen);
      if (!uids.length) { fehlt.push(id); continue; }
      const d = nachrichtenDaten(pruefe(await v.befehl(`UID FETCH ${uids[0]} (UID X-GM-MSGID X-GM-THRID)`), 'FETCH').zeilen)[0];
      if (d?.thread) threads.add(d.thread); else fehlt.push(id);
    }
    const name = label != null ? imapText(utf7Imap(label)) : null;
    const verschoben = [];
    const absender = {};
    try {
    for (const t of threads) {
      const uids = suchErgebnis(pruefe(await v.befehl(`UID SEARCH X-GM-THRID ${BigInt(`0x${t}`).toString(10)}`), 'SEARCH').zeilen);
      if (!uids.length) { fehlt.push(t); continue; }
      const menge = uids.map(Number).join(',');
      // Absender der ersten Nachricht (nur die Adresse) fuer das Lernbuch des Sekretaers; scheitert das, egal.
      try {
        const a = absenderAus(pruefe(await v.befehl(`UID FETCH ${Number(uids[0])} (X-GM-MSGID BODY.PEEK[HEADER.FIELDS (FROM)])`), 'FETCH').eintraege)[0];
        if (a?.adressen?.[0]) absender[t] = a.adressen[0];
      } catch { /* ohne Absender */ }
      if (zurueck) {
        pruefe(await v.befehl(`UID STORE ${menge} +X-GM-LABELS (\\Inbox)`), 'STORE');
        if (name) pruefe(await v.befehl(`UID STORE ${menge} -X-GM-LABELS (${name})`), 'STORE');
      } else {
        // Erst das Label, dann aus dem Posteingang: scheitert das Label, bleibt die Mail sichtbar im Posteingang.
        if (name) pruefe(await v.befehl(`UID STORE ${menge} +X-GM-LABELS (${name})`), 'STORE');
        pruefe(await v.befehl(`UID STORE ${menge} -X-GM-LABELS (\\Inbox)`), 'STORE');
      }
      verschoben.push(t);
    }
    } catch (e) {
      // Teilergebnis mitgeben: was schon verschoben ist, muss im Journal stehen (Codex #2726).
      e.verschoben = verschoben;
      e.fehlt = fehlt;
      e.absender = absender;
      throw e;
    }
    return { verschoben, fehlt, absender };
  } finally {
    await v.schliessen();
  }
}
