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
 *   npm run -s entscheidungen -- zurueckziehen <id> --grund "..." --von "<Name>" [--ersetzt-durch <id>]
 *   npm run -s entscheidungen -- berichtigen <id> --datei <json> --grund "..." --von "<Name>"   nur die Felder, die sich aendern
 *
 * "zurueckziehen" schliesst eine ueberholte offene Frage OHNE Antwort, "berichtigen" stellt sie unter neuer Nummer mit
 * berichtigtem Text und zieht die alte Fassung mit Verweis zurueck. Beide gelten nur fuer offene Fragen und erzeugen nie eine Entscheidung.
 * Angeklickte Antworten speichert .claude/hooks/antworten-merken.mjs von selbst; "merken" ist fuer getippte.
 * "merken" und "antwort" halten nur fest, was ein Mensch wirklich gesagt hat. Ein Treffer ist Auskunft, keine Freigabe
 * fuer Merges, Geld oder die NIEMALS-Liste (AGENTS.md). Speicher: dieselbe private Datei wie die Fragen im
 * Control Center (operations/lib/werkbank-fragen.mjs). Keine Zugangs- oder Kundendaten, Bestellnummern sind erlaubt.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fragenPfad, leseFragen, leseAlleFragen, istZurueckgezogen, frageAnlegen, frageBeantworten, frageZurueckziehen, frageBerichtigen, entscheidungMerken, offeneFragen, moeglicherweiseAbgeschnitten, sucheEntscheidungen, trefferAnteil, WerkbankFrageFehler } from '../operations/lib/werkbank-fragen.mjs';
import { auswerten } from '../.claude/hooks/antworten-merken.mjs';
import { alle as auftragsstaende, ordner as standOrdner } from './auftragsstand.mjs';

const HILFE = 'Aufruf: entscheidungen -- suchen "<Worte>" | offen [--json] | merken --thema … --entscheidung … --von … | fragen --datei <json> | antwort <id> --von … [--label …] [--freitext …] | zurueckziehen <id> --grund … --von … [--ersetzt-durch <id>] | berichtigen <id> --datei <json> --grund … --von …';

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

function leseJson(datei) {
  if (!datei) throw new WerkbankFrageFehler(`--datei fehlt. ${HILFE}`);
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) { throw new WerkbankFrageFehler(`${datei} nicht lesbar: ${e.message}`); }
}

/** Dieselbe Erkennung wie beim Speichern angeklickter Antworten; die Muster stehen nur dort (Hook). */
function ohneVertrauliches(...texte) {
  const question = texte.flat().filter(Boolean).join('\n');
  const { ausgelassen } = auswerten({ tool_name: 'AskUserQuestion', tool_response: { questions: [{ question, options: [{ label: 'x' }] }], answers: { [question]: 'x' } } });
  if (ausgelassen.length) throw new WerkbankFrageFehler('Nicht gespeichert: Darin könnten Kunden- oder Zugangsdaten stehen. Bitte ohne diese Daten formulieren.');
}

/** Laufende Auftragsstaende: dort stehen Freigaben, die ein anderer Chat schon bekommen hat. */
function laufendeAuftraege() {
  try {
    const git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return auftragsstaende(standOrdner(git));
  } catch { return []; }
}

const tag = iso => String(iso || '').slice(0, 10);
/** Freitext auf eine Zeile: ein Umbruch darin koennte sonst eine Zeile "ENTSCHIEDEN ..." vortaeuschen. */
const einzeilig = t => String(t ?? '').replace(/[\s\p{Cc}]+/gu, ' ');
export function zeile(f) {
  const kopf = einzeilig(`${f.id} · ${f.titel && f.titel !== f.frage ? `${f.titel}: ` : ''}${f.frage}`);
  if (istZurueckgezogen(f)) {
    const z = f.zurueckgezogen;
    return `ZURÜCKGEZOGEN ${tag(z.am)} (${einzeilig(z.von)}), NICHT entschieden  ${kopf}\n    Grund: ${einzeilig(z.grund)}${z.ersetztDurch ? ` – ersetzt durch ${z.ersetztDurch}` : ''}`;
  }
  if (!f.antwort) return `OFFEN seit ${tag(f.gestellt)}  ${kopf}`;
  return `ENTSCHIEDEN ${tag(f.antwort.am)} (${einzeilig(f.antwort.von)})  ${kopf}\n    -> ${einzeilig([f.antwort.label, f.antwort.freitext].filter(Boolean).join(' – '))}${f.quelle === 'klick' ? '  [Klick in einem Chat, gilt nur für denselben Fall]' : ''}`;
}

/** Nur Auskunft, die Daten bleiben unveraendert. */
function laengenHinweis(f) {
  if (f.gekuerzt?.length) return `gekürzt (${f.gekuerzt.join(', ')})`;
  const felder = moeglicherweiseAbgeschnitten(f);
  return felder.length ? `möglicherweise abgeschnitten (${felder.join(', ')})` : null;
}

export function main(argv = process.argv.slice(2), { datei = fragenPfad(), aus = console.log, staende = laufendeAuftraege, jetzt = new Date() } = {}) {
  const [befehl, ...args] = argv;
  if (befehl === 'suchen') {
    const worte = optionen(args, []).rest.join(' ');
    if (!worte.trim()) throw new WerkbankFrageFehler(`Suchworte fehlen. ${HILFE}`);
    const treffer = sucheEntscheidungen(leseAlleFragen(datei), worte).map(zeile);
    for (const s of staende()) for (const f of s.freigabe || []) {
      if (trefferAnteil(`${s.ziel} ${f}`, worte) >= 0.5) treffer.push(`FREIGABE in einem anderen Chat (${tag(s.aktualisiert)}, Auftrag „${s.ziel}“)\n    -> ${f}`);
    }
    aus(treffer.length ? treffer.join('\n') : 'Nichts gefunden – die Frage ist neu.');
  } else if (befehl === 'offen') {
    const { werte } = optionen(args, ['json']);
    const offen = offeneFragen(leseFragen(datei)).sort((a, b) => String(a.gestellt).localeCompare(String(b.gestellt)));
    if (werte.json) aus(JSON.stringify(offen.map(f => { const hinweis = laengenHinweis(f); return hinweis ? { ...f, hinweis } : f; }), null, 2));
    else aus(offen.length ? offen.map(f => { const hinweis = laengenHinweis(f); return `${zeile(f)}${hinweis ? `\n    Hinweis: ${hinweis}` : ''}`; }).join('\n') : 'Keine offene Entscheidung.');
  } else if (befehl === 'merken') {
    const { werte } = optionen(args, ['thema', 'entscheidung', 'von', 'frage']);
    aus(`${entscheidungMerken(datei, werte, { jetzt }).id} gemerkt`);
  } else if (befehl === 'fragen') {
    const { werte } = optionen(args, ['datei']);
    const { frage, doppelt } = frageAnlegen(datei, { ...leseJson(werte.datei), ausChat: true }, { jetzt });
    aus(doppelt ? `${frage.id} (gab es schon, unbeantwortet)` : frage.id);
  } else if (befehl === 'antwort') {
    const { werte, rest } = optionen(args, ['label', 'freitext', 'von']);
    if (!rest[0] || !werte.von) throw new WerkbankFrageFehler(`id und --von sind Pflicht. ${HILFE}`);
    aus(`${frageBeantworten(datei, { id: rest[0], label: werte.label, freitext: werte.freitext }, { von: werte.von, jetzt }).id} beantwortet`);
  } else if (befehl === 'zurueckziehen') {
    const { werte, rest } = optionen(args, ['grund', 'von', 'ersetzt-durch']);
    if (!rest[0]) throw new WerkbankFrageFehler(`id fehlt. ${HILFE}`);
    ohneVertrauliches(werte.grund);
    aus(`${frageZurueckziehen(datei, { id: rest[0], grund: werte.grund, von: werte.von, ersetztDurch: werte['ersetzt-durch'] }, { jetzt }).id} zurückgezogen`);
  } else if (befehl === 'berichtigen') {
    const { werte, rest } = optionen(args, ['datei', 'grund', 'von']);
    if (!rest[0]) throw new WerkbankFrageFehler(`id fehlt. ${HILFE}`);
    const neu = leseJson(werte.datei);
    ohneVertrauliches(werte.grund, neu?.titel, neu?.frage, neu?.empfehlung, (Array.isArray(neu?.optionen) ? neu.optionen : []).flatMap(o => [o?.label, o?.beschreibung]));
    aus(`${rest[0]} berichtigt, neue Nummer ${frageBerichtigen(datei, { id: rest[0], neu, grund: werte.grund, von: werte.von }, { jetzt }).id}`);
  } else throw new WerkbankFrageFehler(HILFE);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) {
    console.error(e instanceof WerkbankFrageFehler ? e.message : e);
    process.exit(1);
  }
}
