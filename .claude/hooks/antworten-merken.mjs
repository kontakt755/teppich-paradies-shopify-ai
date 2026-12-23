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
// Zugangsdaten gehoeren nie in die Liste (AGENTS.md): im Zweifel nicht speichern.
const GEHEIM = /shp(at|ss|ca|pa)_|\bsk-[\w-]{16,}|\bgh[pousr]_|\bgithub_pat_|\bAKIA[0-9A-Z]{12,}|\bAIza[\w-]{20,}|-----BEGIN|\b(passwor[dt]|kennwort|token|api[- ]?key|einmalcode|tan)\b\s*(ist|lautet|[:=])/i;

/** Hook-Eingabe -> Eintraege. Uebersprungen: nicht beantwortet, Rueckfragen des Benutzers, Zugangsdaten. */
export function eintraege(eingabe) {
  const r = eingabe?.tool_response;
  if (eingabe?.tool_name !== 'AskUserQuestion' || !r || typeof r !== 'object' || !Array.isArray(r.questions)) return [];
  const aus = [];
  for (const q of r.questions) {
    const roh = r.answers?.[q?.question];
    const antwort = (Array.isArray(roh) ? roh.join(', ') : typeof roh === 'string' ? roh : '').trim();
    if (!antwort || typeof q.question !== 'string') continue;
    const angeboten = (q.options || []).some(o => o?.label === antwort);
    // Freier Text mit Fragezeichen am Ende ("Was empfiehlst du?") ist eine Rueckfrage, keine Entscheidung.
    if (!angeboten && /\?\s*$/.test(antwort)) continue;
    if (GEHEIM.test(antwort) || GEHEIM.test(q.question)) continue;
    // Bei langen Texten steht die eigentliche Frage am Ende.
    const frage = q.question.length > FRAGE_MAX ? `… ${q.question.slice(-(FRAGE_MAX - 2))}` : q.question;
    aus.push({ thema: String(q.header || '').trim().length >= 3 ? q.header : frage, frage, entscheidung: antwort, von: VON, quelle: 'klick' });
  }
  return aus;
}

export function lauf(roh, { datei = fragenPfad() } = {}) {
  if (!fs.existsSync(path.dirname(datei))) return 0;
  const liste = eintraege(JSON.parse(roh));
  for (const e of liste) entscheidungMerken(datei, e);
  return liste.length;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { lauf(fs.readFileSync(0, 'utf8')); } catch (e) { console.error(`Antwort nicht in der Entscheidungsliste gespeichert: ${String(e?.message || e).split('\n')[0]}`); }
  process.exitCode = 0;
}
