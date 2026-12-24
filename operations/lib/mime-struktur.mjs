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
    // Ohne oder mit falscher Angabe stehen oft rohe Latin-1-Umlaute drin: das faellt nur mit strenger Pruefung auf.
    // Ein abgeschnittener Teil endet mitten im Zeichen, deshalb zaehlen die letzten Bytes nicht.
    if (/^(?:utf-?8|us-ascii|ascii)$/.test(cs)) {
      try { new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }); return new TextDecoder('utf-8').decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
    }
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

/** RFC 2047: =?utf-8?Q?...?= in Koepfen und Dateinamen. Nachbarstuecke erst zusammensetzen: manche Programme trennen mitten im Umlaut. */
export function wortDekodieren(wert) {
  return String(wert ?? '')
    .replace(/(\?=)\s+(?==\?)/g, '$1')
    .replace(/(?:=\?[^?*]+(?:\*[^?]*)?\?[bBqQ]\?[^?]*\?=)+/g, kette => {
      const stuecke = [];
      for (const [, cs, art, daten] of kette.matchAll(/=\?([^?*]+)(?:\*[^?]*)?\?([bBqQ])\?([^?]*)\?=/g)) {
        const bytes = art.toLowerCase() === 'b' ? Buffer.from(daten, 'base64') : qpBytes(daten.replace(/_/g, ' '));
        const letztes = stuecke.at(-1);
        if (letztes?.cs === cs.toLowerCase()) letztes.bytes.push(bytes); else stuecke.push({ cs: cs.toLowerCase(), bytes: [bytes] });
      }
      return stuecke.map(x => zeichensatz(Buffer.concat(x.bytes), x.cs)).join('');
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
    cid: Boolean(struktur[3]),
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
  const lesbar = teile.filter(t => /^text\/(plain|html)$/.test(t.typ) && !t.anlage && !t.eingebettet);
  // Manche Programme geben auch dem Mailtext einen Dateinamen. Er ist nur dann ein Anhang, wenn es noch einen anderen Text gibt.
  const ohneNamen = lesbar.filter(t => !t.name);
  const texte = ohneNamen.length ? ohneNamen : lesbar.slice(0, 2);
  return texte.filter(t => t.typ === 'text/plain' || !t.fassung || !texte.some(x => x.fassung === t.fassung && x.typ === 'text/plain'));
}

/** Das HTML zu einem Textteil derselben Fassung: noetig, wenn der Textteil leer ist oder nur "bitte HTML einschalten" sagt. */
export const htmlDazu = (teile, t) => (t.typ === 'text/plain' && t.fassung && teile.find(x => x.typ === 'text/html' && x.fassung === t.fassung && !x.anlage && !x.name && !x.eingebettet)) || null;

const BILD_KLEIN = 35_000;
const ersatzName = t => ({ 'text/calendar': 'Termin.ics', 'message/rfc822': `Mail-${t.nr}.eml` }[t.typ] || (/^image\/(jpeg|png|gif)$/.test(t.typ) ? `Bild-${t.nr}.${t.typ.slice(6).replace('jpeg', 'jpg')}` : `teil-${t.nr}`));
/** `klein`: ins HTML eingebundenes kleines Bild, meist das Logo aus einer Signatur. Es zaehlt nicht als Anhang, bleibt aber erreichbar. */
export const anhaenge = teile => teile.filter(t => t.anlage || t.name || !/^(text\/(plain|html)|multipart\/)/.test(t.typ))
  .map(t => ({ teil: t.nr, name: t.name || ersatzName(t), typ: t.typ, bytesKodiert: t.bytes, klein: Boolean(t.typ.startsWith('image/') && t.cid && !t.anlage && t.bytes < BILD_KLEIN) }));

/** Kalendereinladung lesbar: Titel, Beginn, Ort. Nur der erste Termin; null, wenn keiner drinsteht. */
export function terminAus(ics) {
  const zeilen = String(ics || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const ab = zeilen.findIndex(z => /^BEGIN:VEVENT\s*$/i.test(z));
  if (ab < 0) return null;
  const feld = {};
  let innen = 0; // Unterbloecke wie die Erinnerung (VALARM) haben eigene Felder
  for (const z of zeilen.slice(ab + 1)) {
    if (/^END:VEVENT/i.test(z)) break;
    if (/^BEGIN:/i.test(z)) { innen += 1; continue; }
    if (/^END:/i.test(z)) { innen -= 1; continue; }
    if (innen) continue;
    const m = /^(SUMMARY|LOCATION|DTSTART|DTEND)(?:;[^:]*)?:(.*)$/i.exec(z);
    if (m) feld[m[1].toUpperCase()] ??= m[2].replace(/\\n/gi, ' ').replace(/\\(.)/g, '$1').trim().slice(0, 300);
  }
  const wann = v => {
    const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z)?)?$/.exec(v || '');
    if (!m) return '';
    if (m[6]) return new Date(Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5])).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' }).replace(',', '');
    return `${m[3]}.${m[2]}.${m[1].slice(2)}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`;
  };
  return wann(feld.DTSTART) ? { titel: feld.SUMMARY || 'Termin', beginn: wann(feld.DTSTART), ende: wann(feld.DTEND), ort: feld.LOCATION || '' } : null;
}

const ADRESSFELDER = ['from', 'to', 'cc', 'reply-to'];
/** Im Anzeigenamen kann jeder Absender "<fremde@adresse>" unterbringen: dort ist es nur Text, nie eine Adresse. */
const nurText = s => s.replace(/@/g, '(at)').replace(/[<>"]/g, ' ');
function adressKopf(roh) {
  return roh.replace(/"((?:[^"\\]|\\.)*)"/g, (_, s) => `"${nurText(wortDekodieren(s.replace(/\\(.)/g, '$1')))}"`)
    .replace(/(?:=\?[^?\s]+\?[bBqQ]\?[^?]*\?=\s*)+/g, s => `"${nurText(wortDekodieren(s.trim()))}" `);
}

/** Ungefaltete, dekodierte Kopfzeilen. */
export function koepfe(roh) {
  // Alte Programme schreiben Umlaute roh als Latin-1 in den Kopf.
  let ganz;
  try { ganz = new TextDecoder('utf-8', { fatal: true }).decode(roh); } catch { ganz = new TextDecoder('windows-1252').decode(roh); }
  const text = ganz.replace(/\r?\n[ \t]+/g, ' ');
  const aus = {};
  for (const zeile of text.split(/\r?\n/)) {
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(zeile);
    if (m) aus[m[1].toLowerCase()] ??= (ADRESSFELDER.includes(m[1].toLowerCase()) ? adressKopf(m[2].slice(0, 8000)) : wortDekodieren(m[2].slice(0, 8000))).slice(0, 4000);
  }
  return aus;
}

/** Kommentare, script, style und head samt Inhalt entfernen. Mit indexOf statt Regex: eine praeparierte Mail darf den Dienst nicht anhalten. */
function ohneBloecke(html) {
  const klein = html.replace(/[A-Z]/g, c => c.toLowerCase());
  const zu = {};
  let aus = ''; let ab = 0;
  for (const m of klein.matchAll(/<!--|<(script|style|head)(?=[\s>/])/g)) {
    const art = m[1] || '!';
    if (m.index < ab || zu[art] === -1) continue;
    zu[art] = klein.indexOf(m[1] ? `</${art}` : '-->', m.index + 2);
    if (zu[art] === -1) {
      // Abgeschnittene Mail: offenes style oder script reicht bis zum Ende, ein offener head enthaelt den Text.
      if (art === 'script' || art === 'style') return aus + html.slice(ab, m.index);
      continue;
    }
    aus += `${html.slice(ab, m.index)} `;
    ab = zu[art] + (m[1] ? art.length + 2 : 3);
    if (m[1] && html[ab] === '>') ab += 1;
  }
  return aus + html.slice(ab);
}

const ZEICHEN = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', zwnj: '', zwj: '', euro: '€', pound: '£', sect: '§', copy: '©', reg: '®', trade: '™', deg: '°', plusmn: '±', times: '×', divide: '÷', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³', micro: 'µ', middot: '·', bull: '•', hellip: '…', ndash: '–', mdash: '—', minus: '−', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', laquo: '«', raquo: '»', larr: '←', rarr: '→', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', ecirc: 'ê', Eacute: 'É', aacute: 'á', agrave: 'à', acirc: 'â', ccedil: 'ç', oacute: 'ó', ocirc: 'ô', iacute: 'í', uacute: 'ú', ntilde: 'ñ', oslash: 'ø', aring: 'å', aelig: 'æ' };
const codepunkt = n => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' ');
const zeichenLesen = s => s.replace(/&(?:#(\d{1,8})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,9}));/g, (g, dez, hex, name) => (dez ? codepunkt(Number(dez)) : hex ? codepunkt(parseInt(hex, 16)) : Object.hasOwn(ZEICHEN, name) ? ZEICHEN[name] : g));

/** HTML-Mail als Text: Absaetze bleiben, die Adresse eines Links steht in Klammern dahinter. */
export function ohneHtml(html) {
  const quelle = ohneBloecke(html);
  const s = /<pre[\s>]/i.test(quelle) ? quelle : quelle.replace(/[\r\n]+/g, ' ');
  const aus = [];
  let umbrueche = 2; let absatz = 2; let ziel = ''; let linkText = '';
  const schreibe = t => {
    if (!t.trim()) { if (!umbrueche && t) aus.push(' '); return; }
    aus.push(umbrueche ? t.trimStart() : t); umbrueche = 0;
    if (ziel) linkText += t;
  };
  const bruch = n => { while (umbrueche < n) { aus.push('\n'); umbrueche += 1; } };
  let ab = 0;
  for (const m of s.matchAll(/<[^<>]+>/g)) {
    schreibe(s.slice(ab, m.index));
    ab = m.index + m[0].length;
    const tag = /^<(\/?)([a-z][a-z0-9]*)/i.exec(m[0]);
    if (!tag) continue;
    const name = tag[2].toLowerCase();
    if (name === 'a') {
      if (ziel) {
        const kurz = zeichenLesen(ziel).replace(/^(?:https?:\/\/(?:www\.)?|mailto:)/i, '').replace(/\/$/, '');
        if (!zeichenLesen(linkText).includes(kurz)) schreibe(` (${ziel.replace(/^mailto:/i, '')})`);
        ziel = '';
      }
      const h = tag[1] ? null : /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(m[0]);
      const adresse = (h?.[1] ?? h?.[2] ?? h?.[3] ?? '').trim();
      if (/^(?:https?:\/\/|mailto:)[^\s<>]{3,2000}$/i.test(adresse)) { ziel = adresse; linkText = ''; }
    } else if (name === 'br') { aus.push('\n'); umbrueche += 1; }
    else if (name === 'p') { if (!tag[1]) absatz = /mso/i.test(m[0]) ? 1 : 2; bruch(absatz); }
    else if (/^(?:div|tr|table|ul|ol|h\d|blockquote|pre)$/.test(name)) bruch(1);
    else if (name === 'li') { bruch(1); if (!tag[1]) { aus.push('- '); umbrueche = 2; } }
    else if (name === 'td' || name === 'th') schreibe(' ');
  }
  schreibe(s.slice(ab));
  return zeichenLesen(aus.join('')).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
