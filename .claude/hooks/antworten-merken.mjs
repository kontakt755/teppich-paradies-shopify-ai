#!/usr/bin/env node
// PostToolUse (AskUserQuestion): legt jede angeklickte Antwort des Benutzers in die Entscheidungsliste aller
// Chats (operations/lib/werkbank-fragen.mjs, Suche: npm run -s entscheidungen -- suchen "...").
// Warum (Benutzer 2026-12-23): das Eintragen von Hand hing daran, dass jeder Chat daran denkt.
//
// Gespeichert werden nur Klicks auf angebotene Optionen ohne Notiz. Getippter Text (auch die Notiz) ist oft Rueckfrage oder Aufschub und der
// einzige Ort, an dem ein Passwort landen kann - ihn traegt der Chat bei Bedarf selbst ein. Was der Hook auslaesst,
// sagt er dem Chat; still verloren geht nichts.
// Er erlaubt, sperrt und aendert nichts und endet immer mit Exit 0. Ohne privaten Ordner (Cloud) bleibt er still.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { entscheidungMerken, fragenPfad, leseFragen } from '../../operations/lib/werkbank-fragen.mjs';

export const VON = 'Benutzer im Chat';
const FRAGE_MAX = 600;
// Fragen schreibt Claude, nicht der Benutzer; trotzdem kann darin eine Kundenadresse oder ein Zugang stehen.
// Grob und im Zweifel zu streng: der Chat bekommt dann den Hinweis und traegt es ohne die Daten ein.
const VERTRAULICH = [
  /[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i,                                                        // E-Mail
  /(?<![\w#.,-])(\+\d|0\d)[\d\s/()-]{6,}\d/,                                                // Telefon (Datum hat Punkte)
  /\b[A-Z]{2}\d{2}(\s?[\dA-Z]{4}){3,}/,                                                     // IBAN
  /([a-zäöüß-](stra(ß|ss)e|str\.|weg|allee|platz|gasse|ring|damm|ufer|chaussee)|\s(Stra(ß|ss)e|Str\.|Weg|Allee|Platz|Ring|Damm|Ufer|Chaussee))\s+\d+/, // Anschrift
  /\b(Frau|Herrn?|Familie|Fam\.|Eheleute)\s+((von|van|de|zu)\s+)*[A-ZÄÖÜ]/,                 // Anrede mit Name
  /(passw(or[dt]|ört)|kennwort|token|schl(ü|ue)ssel|api[- ]?key|\b(pin|tan|puk)|code)\s*(ist|lautet|[:=])?\s*["„']?(?=[^\s"„']*\d)[^\s"„']{4,}/i, // Zugang mit Wert
  /\b\d{5}\s+(?!Euro|Produkt|Artikel|Variant|Bild|Datei|Zeile|Kunde|Bestell|Treffer|St(ü|ue)ck)[A-ZÄÖÜ][a-zäöüß]{2,}/,          // PLZ Ort
  /\b(Am|An der|An den|Im|Unter den|Zum|Zur)\s+[A-ZÄÖÜ][a-zäöüß]+\s+\d+[a-z]?\b/,                // Am Markt 5
  /\bKund(e|in|en)\s+[A-ZÄÖÜ][a-zäöüß]+/,                                                  // Kunde mit Name
  /(?<![\d.])0\d{2,4}\.\d{4,}/,                                                              // Telefon mit Punkt
  /shp(at|ss|ca|pa)_|\bgithub_pat_|\b(sk|gh[pousr]|xox[a-z]|GOCSPX)[-_]\w|\bAKIA[0-9A-Z]{12}|\bAIza[\w-]{20}|\b\d{8,}:[\w-]{30}|-----BEGIN/, // Schluessel
];

/** Angeklickt, aber nichts entschieden ("Später entscheiden"); "Warten bis nach Weihnachten" ist eine Entscheidung. */
const AUFSCHUB = /^(sp(ä|ae)ter( (entscheiden|kl(ä|ae)ren|fragen))?|noch (offen|unklar|nicht entscheiden)|wei(ß|ss) (ich )?(noch )?nicht|(jetzt )?nicht entscheiden|unsicher|erst (mal )?(erkl(ä|ae)ren|zeigen|fragen|kl(ä|ae)ren|besprechen).*|(bitte )?(genauer )?erkl(ä|ae)ren|muss ich .*)[.!…]*$/i;

/** Gewaehlte Optionen einer Antwort ("A" oder bei Mehrfachwahl "A, B"); null, wenn etwas Getipptes dabei ist. */
function gewaehlt(q, roh) {
  const optionen = (q.options || []).filter(o => typeof o?.label === 'string');
  const finde = label => optionen.find(o => o.label === label);
  if (Array.isArray(roh)) { const l = roh.map(finde); return l.length && l.every(Boolean) ? l : null; }
  if (finde(roh)) return [finde(roh)];
  if (!q.multiSelect) return null;
  // Labels duerfen selbst Kommas enthalten: laengste zuerst vom Text abziehen.
  let rest = roh; const l = [];
  while (rest) {
    const o = optionen.filter(x => !l.includes(x) && (rest === x.label || rest.startsWith(`${x.label}, `))).sort((a, b) => b.label.length - a.label.length)[0];
    if (!o) return null;
    l.push(o); rest = rest.slice(o.label.length).replace(/^, /, '');
  }
  return l.length ? l : null;
}

/** Hook-Eingabe -> { eintraege, ausgelassen }: was gespeichert wird und welche beantworteten Fragen der Chat selbst eintragen muss. */
export function auswerten(eingabe) {
  const r = eingabe?.tool_response, eintraege = [], ausgelassen = [];
  if (eingabe?.tool_name !== 'AskUserQuestion' || !r || typeof r !== 'object' || !Array.isArray(r.questions)) return { eintraege, ausgelassen };
  for (const q of r.questions) {
    const roh = r.answers?.[q?.question];
    if (typeof q?.question !== 'string' || !(Array.isArray(roh) ? roh.length : typeof roh === 'string' && roh.trim())) continue;
    const thema = String(q.header || '').trim().length >= 3 ? q.header : q.question;
    const wahl = gewaehlt(q, roh);
    if (!wahl) { ausgelassen.push({ thema, grund: 'getippt' }); continue; }
    // Eine Notiz ist oft die Bedingung der Wahl: ohne sie waere der Eintrag falsch, mit ihr stuende Getipptes in der Liste.
    if (String(r.annotations?.[q.question]?.notes ?? '').trim()) { ausgelassen.push({ thema, grund: 'getippt' }); continue; }
    if (wahl.every(o => AUFSCHUB.test(o.label))) { ausgelassen.push({ thema, grund: 'aufschub' }); continue; }
    // Erst die Erklaerung sagt einem anderen Chat, was "Variante B" heisst.
    const entscheidung = wahl.map(o => (o.description ? `${o.label} (${o.description})` : o.label)).join('; ');
    if (VERTRAULICH.some(m => m.test(`${thema}\n${q.question}\n${entscheidung}`))) { ausgelassen.push({ thema: 'eine Frage', grund: 'vertraulich' }); continue; }
    // Bei langen Texten steht die eigentliche Frage am Ende.
    const frage = q.question.length > FRAGE_MAX ? `… ${q.question.slice(-(FRAGE_MAX - 2))}` : q.question;
    eintraege.push({ thema, frage, entscheidung, von: VON, quelle: 'klick' });
  }
  return { eintraege, ausgelassen };
}

/** Speichert und gibt die Hinweise fuer den Chat zurueck: { fehler, hinweise }. */
export function lauf(roh, { datei = fragenPfad() } = {}) {
  const hinweise = [];
  if (!fs.existsSync(path.dirname(datei))) return { fehler: null, hinweise };
  const { eintraege, ausgelassen } = auswerten(JSON.parse(roh));
  for (const a of ausgelassen) {
    hinweise.push(a.grund === 'aufschub'
      ? `„${a.thema}“ ist noch nicht entschieden und nicht gespeichert. Soll es offen bleiben: entscheidungen -- fragen --datei <json>.`
      : a.grund === 'getippt'
      ? `Getippte Antwort oder Notiz zu „${a.thema}“ nicht automatisch gespeichert. Ist sie eine Entscheidung mit Wirkung über den Chat hinaus: entscheidungen -- merken.`
      : 'Eine Antwort wurde nicht gespeichert, weil Kunden- oder Zugangsdaten darin stehen könnten. Bei Bedarf ohne diese Daten: entscheidungen -- merken.');
  }
  try {
    // Beim ersten Fehler aufhoeren: jede weitere Antwort wartete sonst erneut auf eine belegte Sperre.
    for (const e of eintraege) entscheidungMerken(datei, e);
    for (const f of leseFragen(datei).filter(x => !x.antwort && eintraege.some(e => e.frage === x.frage))) {
      hinweise.push(`In der Liste ist ${f.id} mit gleichem Wortlaut noch offen. Betrifft die Antwort dieselbe Sache: entscheidungen -- antwort ${f.id} --von <Name> --label <Wahl>.`);
    }
  } catch (e) { return { fehler: String(e?.message || e).split('\n')[0], hinweise }; }
  return { fehler: null, hinweise };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let r;
  try { r = lauf(fs.readFileSync(0, 'utf8')); } catch (e) { r = { fehler: String(e?.message || e).split('\n')[0], hinweise: [] }; }
  const meldung = r.fehler ? `Antworten nicht vollständig in der Entscheidungsliste gespeichert: ${r.fehler}` : null;
  const fuerChat = [meldung && `${meldung}. Bei Bedarf selbst eintragen: entscheidungen -- merken.`, ...r.hinweise].filter(Boolean).join('\n');
  // stderr zeigt Claude Code bei Exit 0 nicht, deshalb JSON auf stdout.
  if (fuerChat) console.log(JSON.stringify({ ...(meldung ? { systemMessage: meldung } : {}), hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: fuerChat } }));
  process.exitCode = 0;
}
