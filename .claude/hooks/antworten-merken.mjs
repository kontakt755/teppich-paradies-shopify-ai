#!/usr/bin/env node
// PostToolUse (AskUserQuestion): legt jede angeklickte Antwort des Benutzers in die Entscheidungsliste aller
// Chats (operations/lib/werkbank-fragen.mjs, Suche: npm run -s entscheidungen -- suchen "...").
// Warum (Benutzer 2026-12-23): das Eintragen von Hand hing daran, dass jeder Chat daran denkt.
//
// Nur Auskunft: der Hook erlaubt, sperrt und aendert nichts und endet immer mit Exit 0 - eine nicht
// gespeicherte Antwort darf keinen Chat aufhalten. Ohne privaten Ordner (Cloud, anderer Rechner) bleibt er still.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { entscheidungMerken, fragenPfad } from '../../operations/lib/werkbank-fragen.mjs';

export const VON = 'Benutzer im Chat';
const FRAGE_MAX = 600;
// Zugangs- und Kundendaten gehoeren nie in die Liste (AGENTS.md): im Zweifel nicht speichern.
const SCHLUESSEL = /shp(at|ss|ca|pa)_|\bsk-[\w-]{16,}|\bgh[pousr]_|\bgithub_pat_|\bAKIA[0-9A-Z]{12,}|\bAIza[\w-]{20,}|-----BEGIN/;
const ZUGANGSWORT = /passw(or[dt]|ört)|kennwort|zugangsdaten|\btoken\b|api[- ]?(key|schl(ü|ue)ssel)|\b(pin|tan|puk)\b|\b(einmal|sicherheits|best(ä|ae)tigungs|anmelde)?code\b/i;
const WERT_DAHINTER = new RegExp(`(${ZUGANGSWORT.source})\\s*(ist|lautet|[:=])`, 'i');
const KUNDENDATEN = [
  /[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i,                                        // E-Mail
  /(?<![\w#-])(\+|00?)[1-9][\d\s/().-]{6,}\d/,                              // Telefon
  /\b[A-Z]{2}\d{2}(\s?[\dA-Z]{4}){3,}/,                                     // IBAN
  /\b\d{5}\s+[A-ZÄÖÜ][a-zäöüß]+/,                                           // PLZ Ort
  /[A-ZÄÖÜ][\wäöüß.-]*(stra(ß|ss)e|str\.|weg|allee|platz|gasse|ring|damm|ufer|chaussee)\s+\d+/i, // Anschrift
  /\b(Frau|Herrn?|Familie)\s+[A-ZÄÖÜ][a-zäöüß]+/,                          // Anrede mit Name
];
const AUFSCHUB = /^(sp(ä|ae)ter|noch (nicht|unklar|offen)|weiß (ich )?nicht|weiss (ich )?nicht|keine ahnung|unsicher|bin unsicher|erkl(ä|ae)r|moment|warte|muss ich (erst )?(kl(ä|ae)ren|fragen|(ü|ue)berlegen))/i;

/** Hook-Eingabe -> Eintraege. Uebersprungen: nicht beantwortet, Rueckfragen, Aufschub, Zugangs- und Kundendaten. */
export function eintraege(eingabe) {
  const r = eingabe?.tool_response;
  if (eingabe?.tool_name !== 'AskUserQuestion' || !r || typeof r !== 'object' || !Array.isArray(r.questions)) return [];
  const aus = [];
  for (const q of r.questions) {
    const roh = r.answers?.[q?.question];
    const antwort = (Array.isArray(roh) ? roh.join(', ') : typeof roh === 'string' ? roh : '').trim();
    if (!antwort || typeof q.question !== 'string') continue;
    const angeboten = (q.options || []).some(o => o?.label === antwort);
    // Rueckfragen ("Was empfiehlst du? Bin unsicher.") und Aufschub sind keine Entscheidung.
    if ((!angeboten && antwort.includes('?')) || AUFSCHUB.test(antwort)) continue;
    const beides = `${q.header || ''}\n${q.question}\n${antwort}`;
    if (SCHLUESSEL.test(beides) || WERT_DAHINTER.test(beides) || (!angeboten && ZUGANGSWORT.test(antwort)) || KUNDENDATEN.some(r => r.test(beides))) continue;
    // Bei langen Texten steht die eigentliche Frage am Ende.
    const frage = q.question.length > FRAGE_MAX ? `… ${q.question.slice(-(FRAGE_MAX - 2))}` : q.question;
    aus.push({ thema: String(q.header || '').trim().length >= 3 ? q.header : frage, frage, entscheidung: antwort, von: VON, quelle: 'klick' });
  }
  return aus;
}

/** Speichert jede Antwort einzeln; gibt die Fehler zurueck, damit eine die anderen nicht mitreisst. */
export function lauf(roh, { datei = fragenPfad() } = {}) {
  if (!fs.existsSync(path.dirname(datei))) return [];
  const fehler = [];
  for (const e of eintraege(JSON.parse(roh))) {
    try { entscheidungMerken(datei, e); } catch (err) { fehler.push(String(err?.message || err).split('\n')[0]); }
  }
  return fehler;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let fehler;
  try { fehler = lauf(fs.readFileSync(0, 'utf8')); } catch (e) { fehler = [String(e?.message || e).split('\n')[0]]; }
  // stderr zeigt Claude Code bei Exit 0 nicht: der Chat muss wissen, dass er selbst eintragen soll.
  if (fehler.length) {
    const text = `Antwort nicht in der Entscheidungsliste gespeichert: ${[...new Set(fehler)].join('; ')}`;
    console.log(JSON.stringify({ systemMessage: text, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `${text}. Bei Wirkung ueber den Chat hinaus selbst eintragen: npm run -s entscheidungen -- merken` } }));
  }
  process.exitCode = 0;
}
