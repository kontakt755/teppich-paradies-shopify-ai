/**
 * Ladenpost (#/post): das Laden-Postfach mit allen Ordnern lesen, suchen und Anhaenge oeffnen.
 * Dieses Modul ist ausschliesslich lesend (geschrieben wird nur in ladenpost-schreiben.mjs): Befehls-Positivliste (ERLAUBT), Ordner nur mit EXAMINE und
 * Pruefung auf [READ-ONLY], Inhalte nur mit BODY.PEEK - Outlook daneben merkt nichts davon.
 *
 * Zugang: $TP_PRIVAT_DIR/laden-postfach.json (laden-mails.mjs). Mails werden nirgends gespeichert, nur die
 * Ordnerliste liegt kurz im Arbeitsspeicher. Mailinhalte sind fremde Daten: die Ansicht zeigt nur Text.
 */
import { Buffer } from 'node:buffer';
import { ImapFehler, imapText, pruefe, suchErgebnis, verbinde } from './imap-lesen.mjs';
import { anhaenge, htmlDazu, koepfe, ohneHtml, parseListe, teilBytes, teileAus, teilText, terminAus, textTeile } from './mime-struktur.mjs';

export { ImapFehler };
export const MAX_ANHANG = 15 * 1024 * 1024;
export const SEITE = 40;
const ZEITLIMIT_MS = 60_000;
const KOPFFELDER = 'BODY.PEEK[HEADER.FIELDS (FROM TO CC REPLY-TO SUBJECT DATE MESSAGE-ID REFERENCES)]';

const ERLAUBT = [
  /^LOGIN "/,
  /^LIST "" "\*"$/,
  /^STATUS "(?:[^"\\]|\\.)*" \(MESSAGES UNSEEN\)$/,
  /^EXAMINE "(?:[^"\\]|\\.)*"$/,
  /^UID SEARCH [A-Za-z0-9 :*,-]*$/,
  /^UID SEARCH SINCE [A-Za-z0-9-]+ OR OR OR FROM "[^"\\]*" TO "[^"\\]*" CC "[^"\\]*" HEADER REPLY-TO "[^"\\]*"$/,
  /^UID FETCH [0-9,]+ \((?:UID|FLAGS|INTERNALDATE|RFC822\.SIZE|BODYSTRUCTURE|BODY\.PEEK\[[A-Z0-9. ()-]*\](?:<\d+\.\d+>)?| )+\)$/,
];
/** Laesst nur lesende Befehle durch. */
export const nurLesend = befehl => ERLAUBT.some(r => r.test(befehl));

const MONATE = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const imapDatum = d => `${d.getUTCDate()}-${MONATE[d.getUTCMonth()]}-${d.getUTCFullYear()}`;

/** IMAP-Ordnernamen (modifiziertes UTF-7) lesbar machen. */
export function ordnerName(roh) {
  return roh.replace(/&([A-Za-z0-9+,]*)-/g, (g, b) => { const bytes = Buffer.from(b.replace(/,/g, '/'), 'base64'); return !b ? '&' : bytes.length % 2 ? g : bytes.swap16().toString('utf16le'); });
}

export const idBauen = (ordner, gueltig, uid) => `${Buffer.from(ordner).toString('base64url')}.${gueltig}.${uid}`;
export function idLesen(id) {
  const m = /^([A-Za-z0-9_-]{1,400})\.(\d{1,10})\.(\d{1,10})$/.exec(String(id));
  if (!m) throw new ImapFehler('Diese Mail gibt es nicht.');
  return { ordner: Buffer.from(m[1], 'base64url').toString('utf8'), gueltig: m[2], uid: Number(m[3]) };
}

// Sonderordner nach Kennzeichen des Servers, sonst nach Name (IONOS setzt nicht alle).
const ARTEN = [
  ['eingang', null, /^inbox$/i],
  ['gesendet', /\\Sent\b/i, /^(gesendet|gesendete (objekte|elemente)|sent|sent items)$/i],
  ['entwurf', /\\Drafts\b/i, /^(entw(ü|ue)rfe|drafts)$/i],
  ['papierkorb', /\\Trash\b/i, /^(papierkorb|trash|gel(ö|oe)schte (objekte|elemente))$/i],
  ['spam', /\\Junk\b/i, /^(spam|spamverdacht|junk|junk-e-mail)$/i],
];
export function ordnerArt(name, kennzeichen = []) {
  const k = kennzeichen.join(' ');
  return ARTEN.find(([, flagge, muster]) => (flagge && flagge.test(k)) || muster.test(name))?.[0] || 'ordner';
}

const zeit = e => Date.parse(String(e.eingang || '').replace(/^\s*(\d{1,2})-(\w{3})-(\d{4})/, '$1 $2 $3')) || 0;

function sitzung(befehl) {
  let liste = null;
  async function ordner() {
    if (liste) return liste;
    liste = [];
    for (const z of pruefe(await befehl('LIST "" "*"'), 'LIST').zeilen) {
      const m = /^\* LIST \(([^)]*)\) (?:"(?:[^"\\]|\\.)*"|NIL) (?:"((?:[^"\\]|\\.)*)"|(\S+))$/i.exec(z);
      if (!m || /\\noselect/i.test(m[1])) continue;
      const roh = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3];
      const name = ordnerName(roh);
      liste.push({ roh, name, art: ordnerArt(name, m[1].split(/\s+/)) });
    }
    return liste;
  }

  /** Nur Ordner, die der Server selbst aufzaehlt - der Name kommt aus dem Browser. */
  async function oeffne(roh) {
    const treffer = (await ordner()).find(o => o.roh === roh);
    if (!treffer) throw new ImapFehler('Diesen Ordner gibt es nicht mehr.');
    const a = pruefe(await befehl(`EXAMINE ${imapText(treffer.roh)}`), 'EXAMINE');
    if (!/\[READ-ONLY\]/i.test(a.text)) throw new ImapFehler('IMAP: Postfach nicht schreibgeschützt geöffnet – Abbruch');
    const gueltig = a.zeilen.map(z => /\[UIDVALIDITY (\d+)\]/i.exec(z)?.[1]).find(Boolean);
    if (!gueltig) throw new ImapFehler('IMAP: keine UIDVALIDITY');
    return { ...treffer, gueltig };
  }

  /** Suchwert immer als Literal: Umlaute gehen, und er kann nie als Befehl gelesen werden. */
  async function suche(wert = '', ungelesen = false) {
    if (!wert) return suchErgebnis(pruefe(await befehl(`UID SEARCH ${ungelesen ? 'UNSEEN' : 'ALL'}`), 'SEARCH').zeilen);
    const bytes = Buffer.from(String(wert).slice(0, 200).replace(/[\r\n\0]/g, ' '), 'utf8');
    return suchErgebnis(pruefe(await befehl('UID SEARCH CHARSET UTF-8 TEXT', bytes), 'SEARCH').zeilen);
  }
  const sucheAdresse = async (adresse, seit) => suchErgebnis(pruefe(await befehl(`UID SEARCH SINCE ${imapDatum(seit)} OR OR OR FROM ${imapText(adresse)} TO ${imapText(adresse)} CC ${imapText(adresse)} HEADER REPLY-TO ${imapText(adresse)}`), 'SEARCH').zeilen);

  /**
   * Nur das Eingangsdatum je UID - billig genug fuer alle Treffer. Die UID allein taugt nicht zum Sortieren:
   * wer Mails von Hand in Ordner schiebt, vergibt neue UIDs in anderer Reihenfolge.
   */
  async function zeiten(uids) {
    const aus = [];
    for (let i = 0; i < uids.length; i += 500) {
      for (const z of pruefe(await befehl(`UID FETCH ${uids.slice(i, i + 500).map(Number).join(',')} (UID INTERNALDATE)`), 'FETCH').zeilen) {
        const uid = Number(/\bUID (\d+)/.exec(z)?.[1]);
        if (uid) aus.push({ uid, am: zeit({ eingang: /INTERNALDATE "([^"]*)"/.exec(z)?.[1] }) });
      }
    }
    return aus;
  }

  /**
   * Struktur und Koepfe in getrennten Abfragen: den Inhalt der Kopfzeilen bestimmt der Absender, er darf nie
   * mit der Struktur in einer Zeile stehen.
   */
  async function uebersicht(uids) {
    const aus = [];
    for (let i = 0; i < uids.length; i += 50) {
      const teil = uids.slice(i, i + 50).map(Number).join(',');
      const je = new Map();
      for (const zeile of pruefe(await befehl(`UID FETCH ${teil} (UID BODYSTRUCTURE)`), 'FETCH').zeilen) {
        const s = zeile.indexOf('BODYSTRUCTURE ');
        if (s < 0) continue;
        const davor = zeile.slice(0, s);
        const uid = Number(/\bUID (\d+)/.exec(davor)?.[1] || /\bUID (\d+)[^()"]*\)$/.exec(zeile)?.[1]);
        if (!uid) continue;
        je.set(uid, { uid, eingang: null, gelesen: true, beantwortet: false, teile: teileAus(parseListe(zeile, s)) });
      }
      if (je.size) {
        for (const e of pruefe(await befehl(`UID FETCH ${teil} (UID FLAGS INTERNALDATE ${KOPFFELDER})`), 'FETCH').eintraege) {
          const eintrag = je.get(Number(/\bUID (\d+)/.exec(e.aussen)?.[1]));
          if (!eintrag || !e.literale.length) continue;
          // Flaggen und Datum aus dem Teil ausserhalb der Literale: die Reihenfolge der Felder waehlt der Server.
          const flaggen = /FLAGS \(([^)]*)\)/i.exec(e.aussen)?.[1] || '';
          Object.assign(eintrag, { eingang: /INTERNALDATE "([^"]*)"/i.exec(e.aussen)?.[1] || null, gelesen: /\\Seen/i.test(flaggen), beantwortet: /\\Answered/i.test(flaggen) });
          const h = koepfe(e.literale[0]);
          Object.assign(eintrag, { von: h.from || '', an: h.to || '', kopie: h.cc || '', antwortAn: h['reply-to'] || '', betreff: h.subject || '', messageId: h['message-id'] || '', referenzen: h.references || '' });
        }
      }
      aus.push(...je.values());
    }
    return aus;
  }

  /** Nur Koepfe und Datum, ohne Struktur: fuer die Uebersicht "wer ist dran" ueber viele Mails. */
  async function kurz(uids) {
    const aus = [];
    for (let i = 0; i < uids.length; i += 100) {
      for (const e of pruefe(await befehl(`UID FETCH ${uids.slice(i, i + 100).map(Number).join(',')} (UID INTERNALDATE ${KOPFFELDER})`), 'FETCH').eintraege) {
        const uid = Number(/\bUID (\d+)/.exec(e.aussen)?.[1]);
        if (!uid || !e.literale.length) continue;
        const h = koepfe(e.literale[0]);
        aus.push({ uid, eingang: /INTERNALDATE "([^"]*)"/i.exec(e.aussen)?.[1] || null, von: h.from || '', an: h.to || '', kopie: h.cc || '', antwortAn: h['reply-to'] || '', betreff: h.subject || '' });
      }
    }
    return aus;
  }
  const seit = async tag => suchErgebnis(pruefe(await befehl(`UID SEARCH SINCE ${imapDatum(tag)}`), 'SEARCH').zeilen);

  async function holeTeil(uid, teil, max) {
    const a = pruefe(await befehl(`UID FETCH ${Number(uid)} (BODY.PEEK[${teil}]${max ? `<0.${max}>` : ''})`), 'FETCH');
    if (a.literale.length) return a.literale[a.literale.length - 1];
    // Kurze Teile darf der Server auch als Zeichenkette in Anfuehrungszeichen liefern.
    const z = a.zeilen.map(x => /BODY\[[^\]]*\](?:<\d+>)? "((?:[^"\\]|\\.)*)"/.exec(x)?.[1]).find(x => x !== undefined);
    if (z !== undefined) return Buffer.from(z.replace(/\\(.)/g, '$1'), 'utf8');
    // Leerer Teil: der Server antwortet mit NIL.
    if (a.zeilen.some(x => /BODY\[[^\]]*\](?:<\d+>)? NIL\b/i.test(x))) return Buffer.alloc(0);
    throw new ImapFehler('Diese Mail liegt nicht mehr hier.');
  }

  async function eine(id) {
    const { ordner: roh, gueltig, uid } = idLesen(id);
    const box = await oeffne(roh);
    if (box.gueltig !== gueltig) throw new ImapFehler('Diese Mail liegt nicht mehr hier.');
    const [e] = await uebersicht([uid]);
    if (!e) throw new ImapFehler('Diese Mail liegt nicht mehr hier.');
    return { box, e };
  }

  return { befehl, ordner, oeffne, suche, sucheAdresse, seit, zeiten, uebersicht, kurz, holeTeil, eine };
}

/**
 * Hoechstens so viele Verbindungen gleichzeitig, fuer alle Rechner und Abfragen zusammen: Outlook und die Dienste
 * am Mac haengen am selben Postfach, und der Anbieter weist zu viele Anmeldungen ab.
 */
const PLAETZE = 5;
let belegt = 0;
const schlange = [];
export async function mitPlatz(arbeit) {
  if (belegt >= PLAETZE) await new Promise(r => { schlange.push(r); }); else belegt += 1;
  try { return await arbeit(); } finally { const naechster = schlange.shift(); if (naechster) naechster(); else belegt -= 1; }
}
const VOLL = /too many|maximum|limit|connections?\b|unavailable|try again|busy/i;
/**
 * Anmelden; "zu viele Verbindungen" ist kein falsches Passwort und wird einmal wiederholt.
 * `bis` (Zeitpunkt in ms): danach wird nicht mehr verbunden, und eine offene Verbindung wird dann getrennt. So halten
 * abgebrochene Abfragen (Pruefung vor dem Senden) keine Plaetze mehr, die der Versand danach braucht.
 */
// Mit weniger Restfrist wird nicht mehr angemeldet: die Abfrage kaeme nicht weiter als bis zur Anmeldung. Laufen zwei
// Suchen mit fast gleicher Frist, bekam eine wartende sonst den Platz der ersten 1-2 ms vor ihrer eigenen Frist und
// meldete sich noch an (Test "Suche mit Frist", in der CI einmal 9 statt 7 Anmeldungen).
const MINDEST_REST_MS = 50;
export async function angemeldet(zugang, zeitLimitMs, erlaubt, arbeit, { verbinden, pauseMs = 1500, bis = null } = {}) {
  const frist = () => { const rest = bis === null ? Infinity : bis - Date.now(); if (rest < MINDEST_REST_MS) throw new ImapFehler('IMAP: Frist abgelaufen'); return rest; };
  for (let versuch = 1; ; versuch += 1) {
    const r = await mitPlatz(async () => {
      const v = await verbinde({ host: zugang.host, port: zugang.port, verbinden, zeitLimitMs: Math.min(zeitLimitMs, frist()) });
      const befehl = (text, literal = null) => (erlaubt(text) ? v.befehl(text, literal) : Promise.reject(new ImapFehler('IMAP: Befehl gesperrt')));
      try {
        const an = await befehl(`LOGIN ${imapText(zugang.benutzer)} ${imapText(zugang.passwort)}`);
        if (an.status !== 'OK') { if (VOLL.test(an.text)) return { voll: true }; throw new ImapFehler('IMAP-Anmeldung abgelehnt'); }
        return { wert: await arbeit(befehl) };
      } finally { await v.schliessen(); }
    });
    if (!r.voll) return r.wert;
    if (versuch === 2) throw new ImapFehler('IMAP: zu viele Verbindungen');
    await new Promise(weiter => { setTimeout(weiter, Math.min(pauseMs, frist())); });
  }
}

/** Eine angemeldete, nur lesende Sitzung; jeder andere Befehl wird vor dem Senden abgelehnt. */
export const mitLadenpost = (zugang, arbeit, o) => angemeldet(zugang, ZEITLIMIT_MS, nurLesend, befehl => arbeit(sitzung(befehl)), o);

/** "Name <a@b>" -> { name, adresse } */
export function person(wert) {
  // Nur der erste Eintrag. Ein Komma im Namen ohne Anfuehrungszeichen trennt nicht: davor steht dann keine Adresse.
  const s = (/^\s*(?:"[^"]*"|[^",;<@])*(?:<[^<>]*>|[^\s<>,;"]+@[^\s<>,;"]+(?=\s*(?:[,;]|$)))/.exec(String(wert || ''))?.[0] || String(wert || '')).trim();
  const adresse = (/<([^<>\s]+@[^<>\s]+)>/.exec(s)?.[1] || /[^\s<>,;"]+@[^\s<>,;"]+/.exec(s)?.[0] || '').toLowerCase();
  const name = s.replace(/<[^>]*>.*$/, '').replace(/"/g, '').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').trim();
  return { name: name && name.toLowerCase().replace('(at)', '@') !== adresse ? name : '', adresse };
}
const alleAdressen = wert => [...String(wert || '').matchAll(/[^\s<>,;"]+@[^\s<>,;"]+/g)].map(m => m[0].toLowerCase());

/**
 * Zu wem eine Mail gehoert und wer sie geschrieben hat. Kontaktformular: der Kunde steht in der Antwortadresse.
 * Schreibt eine eigene Adresse nur an uns, bleibt es eine interne Mail, auch wenn ein Kunde in Kopie steht.
 * `selbst` = Adresse dieses Postfachs.
 */
export function zuordnung(e, istEigen, selbst = '') {
  const ich = String(selbst).toLowerCase();
  const antwort = person(e.antwortAn); const von = person(e.von);
  if (antwort.adresse && !istEigen(antwort.adresse) && !(KEINE_ANTWORT.test(antwort.adresse) && von.adresse && !istEigen(von.adresse))) return { ...antwort, vonUns: false, intern: false };
  if (von.adresse && !istEigen(von.adresse)) return { ...von, vonUns: false, intern: false };
  const an = alleAdressen(e.an); const erster = person(e.an);
  const benannt = adresse => ({ name: erster.adresse === adresse ? erster.name : '', adresse });
  const fremd = an.find(a => !istEigen(a));
  if (fremd) return { ...benannt(fremd), vonUns: true, intern: false };
  if (von.adresse && ich && von.adresse !== ich) return { ...von, vonUns: false, intern: true };
  const kopie = alleAdressen(e.kopie).find(a => !istEigen(a));
  if (kopie) return { name: '', adresse: kopie, vonUns: true, intern: false };
  const kollege = ich && an.find(a => a !== ich);
  return kollege ? { ...benannt(kollege), vonUns: true, intern: true } : null;
}
/** Mit wem wir schreiben. */
export function gegenueber(e, istEigen, selbst) {
  const z = zuordnung(e, istEigen, selbst);
  return z && { name: z.name, adresse: z.adresse };
}

/** Automatische Absender, die keine Antwort lesen. */
export const KEINE_ANTWORT = /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|nicht[-_.]?antworten|mailer(?:-daemon)?|postmaster|bounces?)(?:[+_.-][^@]*)?@/i;
/** Wohin "Antworten" geht: Antwortadresse, sonst Absender, nur bei selbst gesendeten Mails deren Empfaenger. Leer = unbekannt. */
export function antwortZiel(e, selbst = '') {
  const ich = String(selbst).toLowerCase();
  const brauchbar = liste => [...new Set(liste)].filter(a => a && a !== ich && !KEINE_ANTWORT.test(a));
  const antwort = brauchbar(alleAdressen(e.antwortAn));
  if (antwort.length) return antwort;
  const von = person(e.von).adresse;
  return brauchbar(von && von !== ich ? [von] : alleAdressen(e.an));
}

// Kontaktformulare schickt der Shop selbst, der Kunde steht in der Antwortadresse.
export const SHOP_ABSENDER = /@(?:[a-z0-9-]+\.)*shopify(?:email)?\.com$/;
const zaehlt = a => !a.klein && !/^teil-/.test(a.name) && a.typ !== 'text/calendar';
function zeile(box, e, istEigen = () => false, selbst = '') {
  // Formular-Mails kommen vom Shop oder unserer eigenen Adresse; in der Liste soll der Kunde stehen.
  const p = box.art === 'gesendet' || box.art === 'entwurf' ? person(e.an) : ([istEigen, a => SHOP_ABSENDER.test(a)].some(f => f(person(e.von).adresse)) && gegenueber(e, istEigen, selbst)) || person(e.von);
  return {
    id: idBauen(box.roh, box.gueltig, e.uid), ordner: box.name, art: box.art,
    am: zeit(e) ? new Date(zeit(e)).toISOString() : null,
    name: p.name || p.adresse || 'Unbekannt', betreff: e.betreff || '(ohne Betreff)',
    gelesen: e.gelesen, beantwortet: e.beantwortet, anhaenge: anhaenge(e.teile).filter(zaehlt).length,
  };
}

/** Alle Ordner mit Anzahl. */
export function ordnerListe(zugang, o) {
  return mitLadenpost(zugang, async s => {
    const aus = [];
    for (const b of await s.ordner()) {
      const z = (await s.befehl(`STATUS ${imapText(b.roh)} (MESSAGES UNSEEN)`)).zeilen.join(' ');
      aus.push({ schluessel: Buffer.from(b.roh).toString('base64url'), name: b.art === 'eingang' ? 'Posteingang' : b.name, art: b.art, mails: Number(/MESSAGES (\d+)/i.exec(z)?.[1] || 0), ungelesen: Number(/UNSEEN (\d+)/i.exec(z)?.[1] || 0) });
    }
    const rang = b => (b.art === 'eingang' ? 0 : b.art === 'ordner' ? 1 : 2);
    return aus.sort((a, b) => rang(a) - rang(b) || a.name.localeCompare(b.name, 'de', { numeric: true }));
  }, o);
}

const NICHT_DURCHSUCHEN = ['papierkorb', 'spam', 'entwurf'];
const VERBINDUNGEN = 4;
/** Arbeitet Eintraege ueber wenige gleichzeitige Verbindungen ab: 20 Ordner nacheinander dauerten 10 bis 24 Sekunden. */
async function verteilt(zugang, eintraege, arbeit, o) {
  const offen = [...eintraege];
  const aus = [];
  const eine = () => mitLadenpost(zugang, async s => { for (let x = offen.shift(); x !== undefined; x = offen.shift()) aus.push(...await arbeit(s, x)); }, o);
  await Promise.all(Array.from({ length: Math.min(VERBINDUNGEN, eintraege.length) }, eine));
  return aus;
}

// Reihenfolge der Listen: neueste zuerst, bei gleicher Zeit eindeutig (Lesezeichen fuer "Aeltere Mails zeigen").
const folge = (a, b) => b.am - a.am || b.uid - a.uid || (a.roh < b.roh ? -1 : a.roh > b.roh ? 1 : 0);
const lesezeichen = t => `${t.am}.${t.uid}.${Buffer.from(t.roh).toString('base64url')}`;
function lesezeichenLesen(s) {
  const m = /^(\d{1,15})\.(\d{1,10})\.([A-Za-z0-9_-]{1,400})$/.exec(String(s || ''));
  return m && { am: Number(m[1]), uid: Number(m[2]), roh: Buffer.from(m[3], 'base64url').toString('utf8') };
}

/** Zu Treffern { roh, uid, am } einer Seite die Koepfe holen. */
async function seiteHolen(zugang, seite, machZeile, o) {
  const zeilen = await verteilt(zugang, [...new Set(seite.map(t => t.roh))], async (s, roh) => {
    const box = await s.oeffne(roh);
    return (await s.uebersicht(seite.filter(t => t.roh === roh).map(t => t.uid))).map(e => machZeile(box, e));
  }, o);
  return zeilen.sort((a, b) => String(b.am).localeCompare(String(a.am)));
}

/**
 * Eine Seite eines Ordners, neueste zuerst; mit `q` Suche in Kopf und Text, ohne Ordner ueber alles ausser Papierkorb,
 * Spam, Entwuerfe. `nach` = Lesezeichen der vorigen Seite: es zaehlt nicht mit, was inzwischen verschoben wurde.
 */
export async function mailListe(zugang, { ordner = '', q = '', nach = '', ungelesen = false } = {}, { istEigen, ...o } = {}) {
  const ab = lesezeichenLesen(nach);
  const begriff = String(q || '').trim();
  const wahl = ordner ? [Buffer.from(String(ordner), 'base64url').toString('utf8')]
    : (await mitLadenpost(zugang, s => s.ordner(), o)).filter(b => (begriff ? !NICHT_DURCHSUCHEN.includes(b.art) : b.art === 'eingang')).map(b => b.roh);
  const treffer = (await verteilt(zugang, wahl, async (s, roh) => {
    await s.oeffne(roh);
    // Mehrere Woerter muessen alle vorkommen, egal wo; "in Anfuehrungszeichen" gilt als Ganzes.
    const woerter = (begriff.match(/"[^"]+"|[^\s"]+/g) || []).map(w => w.replace(/"/g, '').trim()).filter(w => w.length > 1).slice(0, 5);
    let uids = await s.suche(woerter[0] || begriff, ungelesen);
    for (const w of woerter.slice(1)) { if (!uids.length) break; const auch = new Set(await s.suche(w)); uids = uids.filter(u => auch.has(u)); }
    return uids.length ? (await s.zeiten(uids)).map(t => ({ ...t, roh })) : [];
  }, o)).sort(folge);
  const rest = ab ? treffer.filter(t => folge(ab, t) < 0) : treffer;
  const seite = rest.slice(0, SEITE);
  return { gesamt: treffer.length, weiter: rest.length > SEITE ? lesezeichen(seite.at(-1)) : null, mails: await seiteHolen(zugang, seite, (box, e) => zeile(box, e, istEigen, zugang.benutzer), o) };
}

const kennungen = wert => (String(wert || '').match(/<[^<>\s]{3,250}>/g) || []);

/**
 * Alle Mails der letzten Tage mit Gegenueber und Richtung - Grundlage fuer "wer ist dran".
 * `bekannt` (Map) haelt schon gelesene Koepfe: ab dem zweiten Abruf wird nur Neues geholt.
 */
export async function juengsteMails(zugang, { tage = 30, jetzt = new Date(), istEigen = () => false, bekannt = new Map(), ...o } = {}) {
  const ab = new Date(jetzt.getTime() - tage * 86_400_000);
  const ordner = (await mitLadenpost(zugang, s => s.ordner(), o)).filter(b => !NICHT_DURCHSUCHEN.includes(b.art)).map(b => b.roh);
  const da = new Set();
  await verteilt(zugang, ordner, async (s, roh) => {
    const box = await s.oeffne(roh);
    const uids = await s.seit(ab);
    const id = uid => idBauen(roh, box.gueltig, uid);
    uids.forEach(u => da.add(id(u)));
    for (const e of await s.kurz(uids.filter(u => !bekannt.has(id(u))))) {
      const g = zuordnung(e, istEigen, zugang.benutzer);
      bekannt.set(id(e.uid), { id: id(e.uid), am: zeit(e) ? new Date(zeit(e)).toISOString() : null, adresse: g?.adresse || null, name: g?.name || '', betreff: e.betreff || '(ohne Betreff)', vonUns: Boolean(g?.vonUns), intern: Boolean(g?.intern), posteingang: box.art === 'eingang', ...(box.art === 'gesendet' ? { gesendet: true } : {}) });
    }
    return [];
  }, o);
  for (const id of [...bekannt.keys()]) if (!da.has(id)) bekannt.delete(id);
  return [...bekannt.values()].filter(m => m.adresse && m.am);
}

/** Eine Mail als Text. `istEigen(adresse)` sagt, welche Adressen uns gehoeren. */
export function mailLesen(zugang, { id }, { istEigen = () => false, ...o } = {}) {
  return mitLadenpost(zugang, async s => {
    const { box, e } = await s.eine(id);
    // Handy-Mails bestehen oft aus Text, Foto, Text: alle Stuecke gehoeren zur Mail.
    const alleTexte = textTeile(e.teile);
    const texte = alleTexte.slice(0, 10);
    const stuecke = [];
    const lade = async t => { const roh = teilText(await s.holeTeil(e.uid, t.nr, 400_000), t.kodierung, t.zeichensatz); return t.typ === 'text/html' ? ohneHtml(roh) : roh.trim(); };
    for (const t of texte) {
      let inhalt = await lade(t);
      const html = inhalt.length < 3000 && htmlDazu(e.teile, t);
      if (html) { const h = await lade(html); if (h.length > Math.max(inhalt.length * 2, inhalt.length + 40) || !inhalt) inhalt = h; }
      stuecke.push(inhalt);
    }
    const kalender = e.teile.find(t => t.typ === 'text/calendar' && !t.eingebettet && t.bytes < 200_000);
    const termin = kalender ? terminAus(teilText(await s.holeTeil(e.uid, kalender.nr), kalender.kodierung, kalender.zeichensatz)) : null;
    const z = zuordnung(e, istEigen, zugang.benutzer);
    const text = stuecke.filter(Boolean).join('\n\n');
    return {
      ...zeile(box, e, istEigen, zugang.benutzer), von: person(e.von), an: e.an, kopie: e.kopie, gegenueber: z && { name: z.name, adresse: z.adresse }, vonUns: Boolean(z?.vonUns), antwortAn: antwortZiel(e, zugang.benutzer), termin,
      messageId: kennungen(e.messageId)[0] || null, referenzen: kennungen(e.referenzen),
      text: text.replace(/\r\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').slice(0, 60_000), gekuerzt: text.length > 60_000 || alleTexte.length > texte.length || texte.some(t => t.bytes > 400_000),
      dateien: anhaenge(e.teile).map(a => ({ teil: a.teil, name: a.name, typ: a.typ, klein: a.klein, kb: Math.max(1, Math.round(a.bytesKodiert * 0.73 / 1024)) })),
    };
  }, o);
}

/** Mehrere Anhaenge einer Mail ueber eine Verbindung. */
export function anhaengeLesen(zugang, { id, teile }, o) {
  return mitLadenpost(zugang, async s => {
    const { e } = await s.eine(id);
    const wahl = teile.map(nr => { const t = e.teile.find(x => x.nr === String(nr)); const [a] = t ? anhaenge([t]) : []; if (!a) throw new ImapFehler('Diesen Anhang gibt es nicht.'); return { t, name: a.name }; });
    if (wahl.reduce((n, { t }) => n + t.bytes, 0) > MAX_ANHANG * 1.4) throw new ImapFehler(wahl.length > 1 ? 'Der Anhang ist zu groß: zusammen mehr als 15 MB. Bitte weniger mitschicken.' : 'Der Anhang ist größer als 15 MB. Bitte im Webmail öffnen.');
    const aus = [];
    for (const { t, name } of wahl) aus.push({ name, typ: t.typ, inhalt: teilBytes(await s.holeTeil(e.uid, t.nr), t.kodierung) });
    return aus;
  }, o);
}
export const anhangLesen = async (zugang, { id, teil }, o) => (await anhaengeLesen(zugang, { id, teile: [teil] }, o))[0];

/**
 * Nur solche Adressen gehen in die IMAP-Suche (Schutz vor eingeschleusten Suchbefehlen). Andere liefern bei mailsMit
 * eine leere Liste; wer das Ergebnis zeigt, sagt dann, dass nicht gesucht werden konnte.
 */
export const durchsuchbar = adresse => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/.test(String(adresse));

/**
 * Alle Mails von und an eine Adresse (ohne Papierkorb, Spam, Entwuerfe), neueste zuerst.
 * `fristMs`: so lange hoechstens; danach sind alle Verbindungen dieser Suche getrennt, und sie wirft.
 */
export async function mailsMit(zugang, adresse, { tage = 365, max = 30, jetzt = new Date(), istEigen = null, fristMs = null, ...rest } = {}) {
  if (!durchsuchbar(adresse)) return [];
  const o = fristMs === null ? rest : { ...rest, bis: Date.now() + fristMs };
  const seit = new Date(jetzt.getTime() - tage * 86_400_000);
  const ordner = (await mitLadenpost(zugang, s => s.ordner(), o)).filter(b => !NICHT_DURCHSUCHEN.includes(b.art)).map(b => b.roh);
  const treffer = await verteilt(zugang, ordner, async (s, roh) => {
    await s.oeffne(roh);
    const uids = await s.sucheAdresse(adresse, seit);
    return uids.length ? (await s.zeiten(uids)).map(t => ({ ...t, roh })) : [];
  }, o);
  // IMAP sucht Teilstuecke: "anna@x" findet auch "hanna@x". Fremde Mails duerfen hier nie auftauchen.
  const dabei = e => [person(e.von).adresse, person(e.antwortAn).adresse, ...alleAdressen(`${e.an},${e.kopie}`)].includes(adresse.toLowerCase());
  // Formular-Mails tragen unsere Adresse als Absender, sind aber vom Kunden: er steht in der Antwortadresse.
  // Bei einem Kollegen (eigene Adresse) zaehlt nur, ob er selbst geschrieben hat.
  const vonUns = e => (istEigen && !istEigen(adresse.toLowerCase()) ? istEigen(person(e.von).adresse) : person(e.von).adresse !== adresse.toLowerCase()) && person(e.antwortAn).adresse !== adresse.toLowerCase();
  return (await seiteHolen(zugang, treffer.sort(folge).slice(0, max * 2), (box, e) => (dabei(e) ? { ...zeile(box, e), vonUns: vonUns(e) } : { am: null }), o)).filter(m => m.id).slice(0, max);
}

const EIGENE_SAETZE = /^(Diese|Der Anhang)/;
/** Satz fuer die Ansicht: nie der Serverwortlaut, nie das Passwort. */
export function ladenpostFehlerText(e) {
  const m = String(e?.message || '');
  if (e instanceof ImapFehler && EIGENE_SAETZE.test(m)) return m;
  if (/Anmeldung/.test(m)) return 'Das Postfach hat die Anmeldung abgelehnt. Bitte dem Inhaber Bescheid geben.';
  return 'Das Postfach antwortet gerade nicht. Bitte in einer Minute noch einmal versuchen.';
}

/**
 * Verlauf eines Kunden, neueste zuerst: Mails, erledigte Schritte seiner Bestellungen und Antworten aus dem
 * Hauptpostfach (davon nur der Zeitpunkt - Entscheidung 22.12.2026: der Laden sieht deren Inhalt nicht).
 */
export function kundenVerlauf({ mails = [], bestellungen = [], hauptAntworten = [] } = {}) {
  return [
    // `gelesen` (nur eigene Mails des Laden-Postfachs, Kennzeichen des Postfachs): wurde die Kundenmail schon geoeffnet?
    ...mails.map(m => ({ art: m.vonUns ? 'aus' : 'ein', am: m.am, text: m.betreff, id: m.id, ...(!m.vonUns && typeof m.gelesen === 'boolean' ? { gelesen: m.gelesen } : {}) })),
    ...bestellungen.flatMap(b => b.schritte.map(s => ({ art: 'schritt', am: s.am, text: `${b.name}: ${s.label}` }))),
    ...hauptAntworten.map(am => ({ art: 'haupt', am, text: 'Aus dem Hauptpostfach geantwortet' })),
  ].filter(x => x.am).sort((a, b) => new Date(b.am) - new Date(a.am)).slice(0, 60);
}
