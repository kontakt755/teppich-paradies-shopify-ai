/**
 * MIME-Helfer fuer die Ladenpost (ladenpost.mjs): IMAP-BODYSTRUCTURE lesen, Koepfe und Dateinamen dekodieren.
 * Uebernommen aus dem Postfach-Dienst der KIs. Anders als mime.mjs (ganze Mail als Bytes) holt die Ladenpost
 * nur einzelne Teile: eine Mail mit 15 MB Anhang oeffnet so in einem Bruchteil der Zeit.
 */
import { Buffer } from 'node:buffer';

/** IMAP-Klammerausdruck in verschachtelte Arrays; NIL -> null. */
export function parseListe(text, start = 0) {
  let i = text.indexOf('(', start);
  if (i < 0) return null;
  const stapel = [];
  let wurzel = null;
  while (i < text.length) {
    const c = text[i];
    if (c === '(') {
      const neu = [];
      if (stapel.length) stapel[stapel.length - 1].push(neu); else wurzel = neu;
      stapel.push(neu);
      i += 1;
    } else if (c === ')') {
      stapel.pop();
      i += 1;
      if (!stapel.length) return wurzel;
    } else if (c === '"') {
      let s = '';
      i += 1;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i += 1;
        s += text[i];
        i += 1;
      }
      i += 1;
      stapel[stapel.length - 1].push(s);
    } else if (c === ' ') {
      i += 1;
    } else {
      let j = i;
      while (j < text.length && !' ()'.includes(text[j])) j += 1;
      const atom = text.slice(i, j);
      stapel[stapel.length - 1].push(atom.toUpperCase() === 'NIL' ? null : atom);
      i = j;
    }
  }
  return null;
}

function zeichensatz(bytes, name) {
  const cs = String(name || 'utf-8').toLowerCase();
  try {
    return new TextDecoder(cs).decode(bytes);
  } catch {
    if (/8859|1252|ascii/.test(cs)) return Buffer.from(bytes).toString('latin1');
    return Buffer.from(bytes).toString('utf8');
  }
}

export function qpBytes(text) {
  const s = text.replace(/=\r?\n/g, '');
  const aus = Buffer.alloc(s.length);
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
      aus[n++] = parseInt(s.slice(i + 1, i + 3), 16);
      i += 2;
    } else aus[n++] = s.charCodeAt(i) & 0xff;
  }
  return aus.subarray(0, n);
}

/** Uebertragungskodierung eines Teils aufloesen. */
export function teilBytes(roh, kodierung) {
  const k = String(kodierung || '').toLowerCase();
  if (k === 'base64') return Buffer.from(roh.toString('latin1'), 'base64');
  if (k === 'quoted-printable') return qpBytes(roh.toString('latin1'));
  return roh;
}

export const teilText = (roh, kodierung, cs) => zeichensatz(teilBytes(roh, kodierung), cs);

/** RFC 2047: =?utf-8?Q?...?= in Koepfen und Dateinamen. */
export function wortDekodieren(wert) {
  return String(wert ?? '')
    .replace(/(\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bBqQ])\?([^?]*)\?=/g, (_, cs, art, daten) => {
      const bytes = art.toLowerCase() === 'b' ? Buffer.from(daten, 'base64') : qpBytes(daten.replace(/_/g, ' '));
      return zeichensatz(bytes, cs);
    });
}

/** Parameterliste ("NAME" "x" ...) -> Objekt, inklusive RFC 2231 (name*=, name*0*=). */
export function parameter(liste) {
  const roh = {};
  if (Array.isArray(liste)) for (let i = 0; i + 1 < liste.length; i += 2) roh[String(liste[i]).toLowerCase()] = String(liste[i + 1] ?? '');
  const aus = {};
  const teile = {};
  for (const [k, v] of Object.entries(roh)) {
    const m = /^([^*]+)(?:\*(\d+))?(\*)?$/.exec(k);
    if (!m) continue;
    if (m[2] === undefined && !m[3]) { aus[m[1]] ??= wortDekodieren(v); continue; }
    (teile[m[1]] ||= []).push({ nr: Number(m[2] || 0), kodiert: Boolean(m[3]), v });
  }
  for (const [name, stuecke] of Object.entries(teile)) {
    stuecke.sort((a, b) => a.nr - b.nr);
    let cs = 'utf-8';
    const bytes = stuecke.map((s, i) => {
      let v = s.v;
      if (!s.kodiert) return Buffer.from(v, 'utf8');
      if (i === 0) {
        const m = /^([^']*)'[^']*'(.*)$/.exec(v);
        if (m) { cs = m[1] || cs; v = m[2]; }
      }
      return qpBytes(v.replace(/=/g, '=3D').replace(/%/g, '='));
    });
    aus[name] = zeichensatz(Buffer.concat(bytes), cs);
  }
  return aus;
}

/** BODYSTRUCTURE (Array) -> flache Liste aller Blattteile mit IMAP-Teilnummer. */
export function teileAus(struktur, pfad = '', lage = {}) {
  if (!Array.isArray(struktur)) return [];
  if (Array.isArray(struktur[0])) {
    const aus = [];
    const unter = String(struktur.find(x => !Array.isArray(x)) || '').toLowerCase();
    // Fassungen desselben Textes (Text und HTML) merken: davon wird spaeter nur eine gezeigt.
    const hier = unter === 'alternative' && !lage.fassung ? { ...lage, fassung: pfad || '0' } : lage;
    for (let i = 0; i < struktur.length && Array.isArray(struktur[i]); i += 1) {
      aus.push(...teileAus(struktur[i], pfad ? `${pfad}.${i + 1}` : String(i + 1), hier));
    }
    return aus;
  }
  const nr = pfad || '1';
  const art = String(struktur[0] || '').toLowerCase();
  const unterart = String(struktur[1] || '').toLowerCase();
  const p = parameter(struktur[2]);
  // Felder nach der Groesse haengen vom Typ ab: Text hat Zeilenzahl, eingebettete Mail drei Felder.
  const eingebettet = art === 'message' && unterart === 'rfc822';
  const erweitert = 7 + (art === 'text' ? 1 : eingebettet ? 3 : 0);
  const disposition = Array.isArray(struktur[erweitert + 1]) ? struktur[erweitert + 1] : null;
  const dp = disposition ? parameter(disposition[1]) : {};
  const teil = {
    nr,
    typ: `${art}/${unterart}`,
    kodierung: String(struktur[5] || '').toLowerCase(),
    bytes: Number(struktur[6] || 0),
    zeichensatz: p.charset || null,
    name: dp.filename || p.name || null,
    anlage: String(disposition?.[0] || '').toLowerCase() === 'attachment',
    fassung: lage.fassung || null,
    eingebettet: Boolean(lage.eingebettet),
  };
  const aus = [teil];
  if (eingebettet && Array.isArray(struktur[8])) {
    const innen = struktur[8];
    aus.push(...teileAus(innen, Array.isArray(innen[0]) ? nr : `${nr}.1`, { eingebettet: true }));
  }
  return aus;
}

/** Die Teile, aus denen der sichtbare Text besteht: ohne Anhaenge und angehaengte Mails, je Fassungsgruppe nur Text (sonst HTML). */
export function textTeile(teile) {
  const texte = teile.filter(t => /^text\/(plain|html)$/.test(t.typ) && !t.anlage && !t.name && !t.eingebettet);
  return texte.filter(t => t.typ === 'text/plain' || !t.fassung || !texte.some(x => x.fassung === t.fassung && x.typ === 'text/plain'));
}

export const anhaenge = teile => teile.filter(t => t.anlage || t.name || !/^(text\/(plain|html)|multipart\/)/.test(t.typ))
  .map(t => ({ teil: t.nr, name: t.name || `teil-${t.nr}`, typ: t.typ, bytesKodiert: t.bytes }));

const ADRESSFELDER = ['from', 'to', 'cc', 'reply-to'];
/** Im Anzeigenamen kann jeder Absender "<fremde@adresse>" unterbringen: dort ist es nur Text, nie eine Adresse. */
const nurText = s => s.replace(/@/g, '(at)').replace(/[<>,;"]/g, ' ');
function adressKopf(roh) {
  return roh.replace(/"((?:[^"\\]|\\.)*)"/g, (_, s) => `"${nurText(wortDekodieren(s.replace(/\\(.)/g, '$1')))}"`)
    .replace(/(?:=\?[^?\s]+\?[bBqQ]\?[^?]*\?=\s*)+/g, s => `${nurText(wortDekodieren(s.trim()))} `);
}

/** Ungefaltete, dekodierte Kopfzeilen. */
export function koepfe(roh) {
  const text = roh.toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  const aus = {};
  for (const zeile of text.split(/\r?\n/)) {
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(zeile);
    if (m) aus[m[1].toLowerCase()] ??= (ADRESSFELDER.includes(m[1].toLowerCase()) ? adressKopf(m[2].slice(0, 8000)) : wortDekodieren(m[2].slice(0, 8000))).slice(0, 4000);
  }
  return aus;
}

/** script, style und head samt Inhalt entfernen. Mit indexOf statt Regex: eine praeparierte Mail darf den Dienst nicht anhalten. */
function ohneBloecke(html) {
  const klein = html.replace(/[A-Z]/g, c => c.toLowerCase());
  const zu = {};
  let aus = ''; let ab = 0;
  for (const m of klein.matchAll(/<(script|style|head)(?=[\s>/])/g)) {
    if (m.index < ab || zu[m[1]] === -1) continue;
    zu[m[1]] = klein.indexOf(`</${m[1]}`, m.index);
    if (zu[m[1]] === -1) continue;
    aus += `${html.slice(ab, m.index)} `;
    ab = zu[m[1]] + m[1].length + 2;
    if (html[ab] === '>') ab += 1;
  }
  return aus + html.slice(ab);
}

export function ohneHtml(html) {
  const zeichen = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', euro: '€', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß' };
  return ohneBloecke(html)
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&([A-Za-z]+);/g, (g, n) => zeichen[n] ?? g)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*/g, '\n\n')
    .trim();
}
