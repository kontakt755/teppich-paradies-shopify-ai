#!/usr/bin/env node
/**
 * Entscheidungsliste fuer alle Chats (Benutzer 2026-12-23). Grund: 351 Chats in 14 Tagen, dieselbe Entscheidung wurde
 * mehrfach erfragt, weil jeder Chat nur seine eigenen Antworten kannte.
 *
 *   npm run -s entscheidungen -- suchen "<Worte>"     VOR jeder Frage: schon entschieden oder schon gefragt?
 *   npm run -s entscheidungen -- offen [--json]       alles Offene, --json fertig fuer anklickbare Fragen
 *   npm run -s entscheidungen -- merken --thema "..." --entscheidung "..." --von "<Name>" [--frage "..."]
 *   npm run -s entscheidungen -- fragen --datei <json>   Frage fuer spaeter: titel, frage, optionen, empfehlung
 *   npm run -s entscheidungen -- antwort <id> --von "<Name>" [--label "..."] [--freitext "..."]
 *
 * Angeklickte Antworten speichert .claude/hooks/antworten-merken.mjs von selbst; "merken" ist fuer getippte.
 * "merken" und "antwort" halten nur fest, was ein Mensch wirklich gesagt hat. Ein Treffer ist Auskunft, keine Freigabe
 * fuer Merges, Geld oder die NIEMALS-Liste (AGENTS.md). Speicher: dieselbe private Datei wie die Fragen im
 * Control Center (operations/lib/werkbank-fragen.mjs). Keine Zugangs- oder Kundendaten, Bestellnummern sind erlaubt.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fragenPfad, leseFragen, frageAnlegen, frageBeantworten, entscheidungMerken, offeneFragen, sucheEntscheidungen, trefferAnteil, WerkbankFrageFehler } from '../operations/lib/werkbank-fragen.mjs';
import { alle as auftragsstaende, ordner as standOrdner } from './auftragsstand.mjs';

const HILFE = 'Aufruf: entscheidungen -- suchen "<Worte>" | offen [--json] | merken --thema … --entscheidung … --von … | fragen --datei <json> | antwort <id> --von … [--label …] [--freitext …]';

function optionen(argv, erlaubt) {
  const werte = {}, rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) { rest.push(argv[i]); continue; }
    const name = argv[i].slice(2);
    if (!erlaubt.includes(name)) throw new WerkbankFrageFehler(`Unbekannte Option --${name}. ${HILFE}`);
    if (name === 'json') { werte.json = true; continue; }
    if (argv[i + 1] === undefined) throw new WerkbankFrageFehler(`--${name} braucht einen Wert`);
    werte[name] = argv[i += 1];
  }
  return { werte, rest };
}

/** Laufende Auftragsstaende: dort stehen Freigaben, die ein anderer Chat schon bekommen hat. */
function laufendeAuftraege() {
  try {
    const git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return auftragsstaende(standOrdner(git));
  } catch { return []; }
}

const tag = iso => String(iso || '').slice(0, 10);
export function zeile(f) {
  const kopf = `${f.id} · ${f.titel && f.titel !== f.frage ? `${f.titel}: ` : ''}${f.frage}`;
  if (!f.antwort) return `OFFEN seit ${tag(f.gestellt)}  ${kopf}`;
  return `ENTSCHIEDEN ${tag(f.antwort.am)} (${f.antwort.von})  ${kopf}\n    -> ${[f.antwort.label, f.antwort.freitext].filter(Boolean).join(' – ')}${f.quelle === 'klick' ? '  [Klick in einem Chat, gilt nur für denselben Fall]' : ''}`;
}

export function main(argv = process.argv.slice(2), { datei = fragenPfad(), aus = console.log, staende = laufendeAuftraege, jetzt = new Date() } = {}) {
  const [befehl, ...args] = argv;
  if (befehl === 'suchen') {
    const worte = optionen(args, []).rest.join(' ');
    if (!worte.trim()) throw new WerkbankFrageFehler(`Suchworte fehlen. ${HILFE}`);
    const treffer = sucheEntscheidungen(leseFragen(datei), worte).map(zeile);
    for (const s of staende()) for (const f of s.freigabe || []) {
      if (trefferAnteil(`${s.ziel} ${f}`, worte) >= 0.5) treffer.push(`FREIGABE in einem anderen Chat (${tag(s.aktualisiert)}, Auftrag „${s.ziel}“)\n    -> ${f}`);
    }
    aus(treffer.length ? treffer.join('\n') : 'Nichts gefunden – die Frage ist neu.');
  } else if (befehl === 'offen') {
    const { werte } = optionen(args, ['json']);
    const offen = offeneFragen(leseFragen(datei)).sort((a, b) => String(a.gestellt).localeCompare(String(b.gestellt)));
    if (werte.json) aus(JSON.stringify(offen, null, 2));
    else aus(offen.length ? offen.map(zeile).join('\n') : 'Keine offene Entscheidung.');
  } else if (befehl === 'merken') {
    const { werte } = optionen(args, ['thema', 'entscheidung', 'von', 'frage']);
    aus(`${entscheidungMerken(datei, werte, { jetzt }).id} gemerkt`);
  } else if (befehl === 'fragen') {
    const { werte } = optionen(args, ['datei']);
    if (!werte.datei) throw new WerkbankFrageFehler(`--datei fehlt. ${HILFE}`);
    let eingabe;
    try { eingabe = JSON.parse(fs.readFileSync(werte.datei, 'utf8')); } catch (e) { throw new WerkbankFrageFehler(`${werte.datei} nicht lesbar: ${e.message}`); }
    const { frage, doppelt } = frageAnlegen(datei, { ...eingabe, ausChat: true }, { jetzt });
    aus(doppelt ? `${frage.id} (gab es schon, unbeantwortet)` : frage.id);
  } else if (befehl === 'antwort') {
    const { werte, rest } = optionen(args, ['label', 'freitext', 'von']);
    if (!rest[0] || !werte.von) throw new WerkbankFrageFehler(`id und --von sind Pflicht. ${HILFE}`);
    aus(`${frageBeantworten(datei, { id: rest[0], label: werte.label, freitext: werte.freitext }, { von: werte.von, jetzt }).id} beantwortet`);
  } else throw new WerkbankFrageFehler(HILFE);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) {
    console.error(e instanceof WerkbankFrageFehler ? e.message : e);
    process.exit(1);
  }
}
