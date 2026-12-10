#!/usr/bin/env node
/**
 * Vorpruefung des Chat-Waechters ohne KI (Werkbank w-416). Die geplante Aufgabe `chat-waechter`
 * laeuft alle 30 Minuten; die meisten Laeufe finden nichts. Dieses Skript ist ihr erster Schritt:
 * Meldet es "NICHTS", endet der Lauf mit dieser einen Zeile, ohne weitere Werkzeuge.
 *
 *   node operations/scripts/chat-waechter-vorpruefung.mjs           # entscheiden, Merkzettel nachziehen
 *   node operations/scripts/chat-waechter-vorpruefung.mjs --trocken # nur anzeigen
 *
 * Ausgabe genau eine Zeile: "START: <Grund>" oder "NICHTS: <Grund>". Exit immer 0.
 * Gestartet wird, wenn sich seit `letzterLauf` ein offener Chat bewegt hat (lastActivityAt aus den
 * lokalen Sitzungsdateien der Desktop-App, geplante und gerade arbeitende Chats ausgenommen), wenn sich die offenen PRs
 * gegen main geaendert haben (Nummer, Head-Commit, Entwurf, CI-Stand), spaetestens nach
 * PFLICHT_STUNDEN, und bei jedem Fehler (im Zweifel starten).
 * Merkzettel: ~/teppich-paradies-analyse/chat-waechter/stand.json (Feld `vorpruefung`).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PFLICHT_STUNDEN = 6;

const STAND = process.env.TP_CHAT_WAECHTER_STAND
  || path.join(os.homedir(), 'teppich-paradies-analyse', 'chat-waechter', 'stand.json');
// Interner Ablageort der Desktop-App (undokumentiert); fehlt er, wird gestartet.
const SITZUNGEN = process.env.TP_CLAUDE_SITZUNGEN
  || path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions');

/** CI-Stand eines PRs auf ein Wort verdichten. */
export function ciStand(rollup = []) {
  const s = (rollup || []).map(c => c.conclusion || c.state || c.status || '');
  if (s.some(x => /FAIL|ERROR|CANCEL|TIMED_OUT|ACTION_REQUIRED/.test(x))) return 'rot';
  if (s.some(x => /PENDING|QUEUED|IN_PROGRESS|EXPECTED|WAITING/.test(x) || x === '')) return 'laeuft';
  return 'gruen';
}

/** Merkmal der offenen PRs: aendert sich, sobald ein PR kommt/geht, neue Commits, Entwurf oder CI wechselt. */
export function prMerkmal(prs = []) {
  return [...prs].sort((a, b) => a.number - b.number)
    .map(p => `${p.number}:${String(p.headRefOid || '').slice(0, 10)}:${p.isDraft ? 'E' : 'B'}:${ciStand(p.statusCheckRollup)}`)
    .join(',');
}

/**
 * Reine Entscheidung. `sitzungen`: [{title, lastActivityAt, turnOpenAt, lastTurnEdgeAt (ms), isArchived, scheduledTaskId}].
 */
export function entscheide({ stand = {}, sitzungen = [], merkmal, jetzt = new Date() }) {
  const letzter = Date.parse(stand.letzterLauf || '');
  if (!Number.isFinite(letzter)) return { starten: true, grund: 'kein letzter Lauf im Merkzettel' };
  const start = Date.parse(stand.vorpruefung?.letzterStart || '');
  if (!Number.isFinite(start) || jetzt - start >= PFLICHT_STUNDEN * 3_600_000) {
    return { starten: true, grund: `Pflichtlauf (spaetestens alle ${PFLICHT_STUNDEN} Std.)` };
  }
  // Laufende Chats (offener Zug) fasst der Waechter ohnehin nicht an; endet der Zug, rueckt lastActivityAt vor.
  const laeuft = s => Number(s.turnOpenAt) > 0 && Number(s.turnOpenAt) >= Number(s.lastTurnEdgeAt || 0);
  const bewegt = sitzungen.filter(s => !s.isArchived && !s.scheduledTaskId && !laeuft(s) && Number(s.lastActivityAt) > letzter);
  if (bewegt.length) {
    const namen = bewegt.slice(0, 3).map(s => `„${s.title || 'ohne Titel'}“`).join(', ');
    return { starten: true, grund: `${bewegt.length} Chat(s) bewegt: ${namen}` };
  }
  if (merkmal !== (stand.vorpruefung?.prMerkmal ?? '')) return { starten: true, grund: 'offene PRs gegen main geaendert' };
  return { starten: false, grund: `kein Chat bewegt, PRs unveraendert seit ${stand.letzterLauf}` };
}

/** Sitzungsdateien lesen; nur Dateien, die seit `seitMs` geaendert wurden, werden geparst. */
export function liesSitzungen(ordner, seitMs) {
  if (!fs.existsSync(ordner)) throw new Error(`Sitzungsordner fehlt: ${ordner}`);
  const out = [];
  for (const a of fs.readdirSync(ordner)) {
    const pa = path.join(ordner, a);
    if (!fs.statSync(pa).isDirectory()) continue;
    for (const b of fs.readdirSync(pa)) {
      const pb = path.join(pa, b);
      if (!fs.statSync(pb).isDirectory()) continue;
      for (const f of fs.readdirSync(pb)) {
        if (!/^local_.*\.json$/.test(f)) continue;
        const p = path.join(pb, f);
        if (fs.statSync(p).mtimeMs <= seitMs) continue;
        try {
          const d = JSON.parse(fs.readFileSync(p, 'utf8'));
          out.push({ title: d.title, lastActivityAt: d.lastActivityAt, turnOpenAt: d.turnOpenAt, lastTurnEdgeAt: d.lastTurnEdgeAt, isArchived: d.isArchived, scheduledTaskId: d.scheduledTaskId });
        } catch { /* halb geschrieben: naechster Takt */ }
      }
    }
  }
  return out;
}

function offenePrs() {
  const roh = execFileSync('gh', ['pr', 'list', '--state', 'open', '--base', 'main', '--limit', '100',
    '--json', 'number,headRefOid,isDraft,statusCheckRollup'], { encoding: 'utf8', timeout: 60_000 });
  return JSON.parse(roh);
}

/** Fehlende Datei = leerer Stand; unlesbare Datei = kaputt (dann nicht zurueckschreiben). */
export function liesStand(datei) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { stand: {}, kaputt: false }; return { stand: {}, kaputt: true }; }
  try { return { stand: JSON.parse(roh), kaputt: false }; } catch { return { stand: {}, kaputt: true }; }
}

function main() {
  const trocken = process.argv.includes('--trocken');
  const jetzt = new Date();
  const { stand, kaputt } = liesStand(STAND);
  let ergebnis; let merkmal;
  try {
    const letzter = Date.parse(stand.letzterLauf || '') || 0;
    const sitzungen = liesSitzungen(SITZUNGEN, letzter - 60_000);
    merkmal = prMerkmal(offenePrs());
    ergebnis = entscheide({ stand, sitzungen, merkmal, jetzt });
  } catch (e) {
    ergebnis = { starten: true, grund: `Vorpruefung nicht moeglich (${String(e.message).split('\n')[0]})` };
  }
  // Kaputt gelesener Stand: nie mit dem geschrumpften Inhalt ueberschreiben, sondern den Lauf starten.
  if (kaputt) ergebnis = { starten: true, grund: 'stand.json unlesbar, nicht ueberschrieben' };
  if (!trocken && !kaputt) {
    const zeit = jetzt.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const vp = { ...(stand.vorpruefung || {}), letzteVorpruefung: zeit, grund: ergebnis.grund };
    if (merkmal !== undefined) vp.prMerkmal = merkmal;
    if (ergebnis.starten) vp.letzterStart = zeit;
    else vp.gespart = (vp.gespart || 0) + 1;
    // Bei NICHTS rueckt letzterLauf vor (wie im Auftrag der Aufgabe); bei START schreibt der Lauf selbst.
    const neu = { ...stand, ...(ergebnis.starten ? {} : { letzterLauf: zeit }), vorpruefung: vp };
    fs.mkdirSync(path.dirname(STAND), { recursive: true });
    fs.writeFileSync(STAND, JSON.stringify(neu, null, 2) + '\n');
  }
  console.log(`${ergebnis.starten ? 'START' : 'NICHTS'}: ${ergebnis.grund}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
