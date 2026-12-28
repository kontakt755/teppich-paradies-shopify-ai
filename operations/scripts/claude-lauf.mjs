#!/usr/bin/env node
/**
 * Routinelaeufe mit Claude als Mac-Dienst (launchd) statt als geplante Aufgabe der Claude-App.
 *
 *   node operations/scripts/claude-lauf.mjs fehlermeldungen               # Vorpruefung; Claude nur bei echter Arbeit
 *   node operations/scripts/claude-lauf.mjs fehlermeldungen --erzwingen   # Claude auch ohne Arbeit/ausserhalb der Zeit
 *   node operations/scripts/claude-lauf.mjs postfach                      # Lieferbelege, danach Service-Anfragen
 *   node operations/scripts/claude-lauf.mjs postfach-entwuerfe            # Mails einordnen, Antwort-Entwuerfe anlegen, nie senden
 *   node operations/scripts/claude-lauf.mjs postfach-entwuerfe --probe    # Weg ohne Gmail-Konnektor probieren: echte Mails, kein Entwurf, kein Label
 *   node operations/scripts/claude-lauf.mjs sekretaer-frage               # freie Telegram-Fragen beantworten (Stufe P2), jederzeit, nie senden
 *   node operations/scripts/claude-lauf.mjs <lauf> --trocken              # Befehl, Werkzeuglisten, Prompt-Kopf; startet nichts
 *   node operations/scripts/claude-lauf.mjs <lauf> --werkzeugprobe        # startet claude -p nur bis zum init-Ereignis
 *
 * Ablauf: Zeitfenster Mo-Sa 7-19 Uhr (Europe/Berlin) -> kein Nachziehen des Dienst-Checkouts
 * im Tausch (#1715, routinen/betrieb-nachziehen.tausch) -> Sperre gegen Doppelstart -> (fehlermeldungen)
 * `npm run -s fehler -- abgleich` ohne KI, (postfach) IMAP-Abfrage der Mail-Kennungen ohne KI
 * und Werkzeugprobe fuer die MCP-Sperren -> je Teil `claude -p` mit Opus, fester
 * Werkzeugliste, Wache (PreToolUse-Hook) und Zeitlimit -> Status nach $TP_PRIVAT_DIR/routinen/,
 * bei neuem Fehler eine Mitteilung auf dem Mac und ein To-do im Control Center (Heute).
 *
 * Den Auftragstext liest der Lauf aus der privaten Kopie $TP_PRIVAT_DIR/routinen/auftraege/
 * <aufgabe>.md (`dienste-einrichten.sh --routinen` legt sie einmalig aus der App-Aufgabe an;
 * enthaelt u. a. die Werkbank-Adresse) und stellt nur einen kurzen Kopf voran
 * (operations/lib/routinen.mjs, promptKopf). Mails und Meldungstexte sind fremde Daten - deshalb
 * die enge Freigabeliste, die Wache, `--permission-mode dontAsk` und keine Rueckfragen.
 *
 * Doku: operations/README.md, Abschnitt "Routinen als Mac-Dienst".
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { mitteilung, stoerungMitteilung } from '../lib/mac-mitteilung.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LAEUFE, privatDir, dienstDir, routinenDir, arbeitsOrdner, auftragPfad, imFenster, berlinZeit,
  auftragOhneKopf, promptKopf, claudeArgumente, bewerteLauf, vorpruefung, standListe, liesStatus, schreibStatus,
  nimmSperre, sperrPfad, sperrAlterMs, neuerSammler, sammle, abschliessen, pruefeWerkzeuge,
  mcpSperren, harmloseAblehnung, artifactAbfrageImScratchpad, entwuerfeBremsePfad, entwuerfeLabels, ENTWUERFE_LABELS,
  ENTWUERFE_LOKAL, entwuerfeLokalAn, entwuerfeLokalPfad, FRAGE_LOKAL, frageLokalModus,
} from '../lib/routinen.mjs';
import { ENTSCHEIDUNGEN_DATEI, liesEntscheidungen, sammleEntwuerfe, schreibeEingang, wendeAn } from '../lib/entwuerfe-lokal.mjs';
import { mitNurLesen } from '../lib/imap-lesen.mjs';
import { labelSetzen } from '../lib/imap-label.mjs';
import { entwurfAblegen } from '../lib/mail-entwuerfe.mjs';
import { entwurfNurTextAbgelehnt, frageBashHarmlos, gescheitertSeit, liesSpuren, schreibeAbsender, werkbankAus } from '../lib/routine-wache.mjs';
import { postfachAbfragen, entscheide, nachErfolg, entwuerfeAbfragen, entscheideEntwuerfe } from '../lib/postfach-vorpruefung.mjs';
import { musterAbsagenLauf } from './muster-absagen.mjs';
import { musterEntwurfLauf } from './muster-entwurf.mjs';
import { laufzettelAusPostfach } from './laufzettel.mjs';
import { bekannt as entwuerfeBekannt, bekanntAktuell as entwuerfeBekanntAktuell, liesMessung as entwuerfeMessung, zeilenSeit as messungSeit } from '../lib/postfach-entwuerfe.mjs';
import { leseBelege, lieferbelegePfad } from '../lib/lieferbelege.mjs';
import { leseGeprueft, postfachPfad as servicePostfachPfad } from '../lib/serviceanfragen.mjs';
import { bekannt as serviceBekannt } from './serviceanfragen.mjs';
import { sperreVerwaist, tauschMarke } from './betrieb-nachziehen.mjs';
import { meldungenPfad, abgleichPfad } from '../lib/fehlermeldungen.mjs';
import { einreihen, warteschlangePfad } from '../lib/fehler-warteschlange.mjs';
import { absagenZustellen, absageVormerken, alteFragenWeg, frageAendern, fragenAus, fragenAusPfad, offeneAbsagen, offeneFragen, MAX_VERSUCHE } from '../lib/sekretaer-fragen.mjs';
import { leseTelegram, sendeTelegram } from '../lib/sekretaer.mjs';
import { lesePostfach } from '../lib/nachfass-versand.mjs';

const PROTOKOLL_TAGE = 14;
/** So lange wartet ein Lauf auf ein laufendes Nachziehen (#1715), bevor er diesen Takt auslaesst. */
export const NACHZIEHEN_WARTEN_MS = 4 * 60_000;

export function argumente(argv) {
  const a = { lauf: null, trocken: false, erzwingen: false, werkzeugprobe: false };
  for (const x of argv) {
    if (x === '--trocken') a.trocken = true;
    else if (x === '--probe') a.probe = true;
    else if (x === '--erzwingen') a.erzwingen = true;
    else if (x === '--werkzeugprobe') a.werkzeugprobe = true;
    else if (!x.startsWith('-') && !a.lauf) a.lauf = x;
    else throw new Error(`Unbekanntes Argument: ${x}`);
  }
  if (!LAEUFE[a.lauf] || LAEUFE[a.lauf].intern) throw new Error(`Lauf fehlt oder unbekannt (erlaubt: ${Object.keys(LAEUFE).filter(l => !LAEUFE[l].intern).join(', ')})`);
  if (a.probe && a.lauf !== 'postfach-entwuerfe') throw new Error('--probe gibt es nur fuer postfach-entwuerfe');
  return a;
}

function claudeBin(env) {
  if (env.TP_CLAUDE_BIN) return env.TP_CLAUDE_BIN;
  const lokal = path.join(os.homedir(), '.local', 'bin', 'claude');
  return fs.existsSync(lokal) ? lokal : 'claude';
}

/**
 * Umgebung fuer `claude -p`: dieselbe unter launchd wie von Hand aus einer Claude-Sitzung.
 * - Ohne USER findet claude die Abo-Anmeldung im Schluesselbund nicht (gemessen 26.10.2026:
 *   `env -i HOME=… claude auth status` -> loggedIn false, mit USER -> claude.ai/max).
 * - Kein API-Schluessel: der Dienst laeuft ueber das Abo.
 * - Variablen einer umgebenden Claude-Sitzung (CLAUDECODE, CLAUDE_CODE_*) fallen weg.
 * - CLAUDE_CODE_ENTRYPOINT=claude-desktop ist undokumentiert: ohne diese Kennung fehlen in
 *   `claude -p` die eingebauten Werkzeuge Artifact, ArtifactData und ArtifactComments (gemessen
 *   26.10.2026 mit claude 2.1.306 unter env -i: init meldete nur Bash, ToolSearch). Aendert eine
 *   kuenftige Version das, bricht die Pflichtpruefung am init-Ereignis den Lauf ab
 *   (art "werkzeug-fehlt") - nichts laeuft halb.
 */
export function claudeUmgebung(env, lauf, teil) {
  const sauber = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(CLAUDE|ANTHROPIC_)/.test(k)));
  const nutzer = env.USER || env.LOGNAME || os.userInfo().username;
  return { ...sauber, USER: nutzer, LOGNAME: env.LOGNAME || nutzer, CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', TP_ROUTINE: `${lauf}/${teil.id}` };
}

/**
 * Fehlt ein Pflichtwerkzeug, kann die Abo-Anmeldung abgelaufen sein (17.11.2026, w-166:
 * Refresh-Token mit fester Laufzeit; ohne Anmeldung fehlen alle claude.ai-Konnektoren samt Gmail).
 * Dann zeigt `claude auth status` loggedIn false - das braucht einen Menschen, keine Codeaenderung.
 */
export function anmeldungPruefen(bewertung, { bin, env, ausfuehren = execFileSync }) {
  if (bewertung.art !== 'werkzeug-fehlt') return bewertung;
  let text = '';
  // Abgemeldet endet `claude auth status` mit Exit 1 - das JSON steht trotzdem auf stdout.
  try { text = ausfuehren(bin, ['auth', 'status'], { env, encoding: 'utf8', timeout: 30_000 }); } catch (e) { text = String(e?.stdout || ''); }
  let angemeldet = true;
  try { angemeldet = JSON.parse(text).loggedIn !== false; } catch { /* unklar: Meldung bleibt */ }
  if (angemeldet) return bewertung;
  return { ...bewertung, art: 'nicht-angemeldet', meldung: 'claude ist nicht angemeldet (Abo-Anmeldung abgelaufen) – am Mac im Terminal `claude auth login` ausführen und im Browser mit dem claude.ai-Konto bestätigen. Lauf abgebrochen, nichts ausgeführt.' };
}

/** macOS-Mitteilung (operations/lib/mac-mitteilung.mjs, auch von der Shop-Wache genutzt). */
export { mitteilung };

function stempel(jetzt) {
  return jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

/** Arbeitsordner leeren (Zwischendateien enthalten Mail- und Kundendaten). */
export function leereOrdner(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const e of fs.readdirSync(dir)) fs.rmSync(path.join(dir, e), { recursive: true, force: true });
}

/** Protokolle aelter als 14 Tage weg - sie enthalten Abschlusszeilen, keine Mail-Inhalte, bleiben aber privat. */
export function alteProtokolleWeg(dir, jetzt = new Date(), tage = PROTOKOLL_TAGE) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir)) {
    const p = path.join(dir, e);
    if (jetzt.getTime() - fs.statSync(p).mtimeMs > tage * 86_400_000) fs.rmSync(p, { force: true });
  }
}

/**
 * `claude -p` mit Zeitlimit, in eigener Prozessgruppe: beim Zeitlimit, bei fehlendem
 * Pflichtwerkzeug und wenn launchd den Dienst beendet, endet die ganze Gruppe (auch Hooks und
 * Befehle, die claude gestartet hat). Die stream-json-Ausgabe wird beim Lesen ausgewertet und
 * nicht aufbewahrt (sie enthaelt Mail-Inhalte): uebrig bleiben init, result, Aufrufliste und
 * die Gruende der Wache. `nurInit`: nach dem init-Ereignis beenden (Werkzeugprobe).
 */
export function starteClaude(bin, args, { cwd, env, zeitlimitMs, pflicht = [], nurInit = false }) {
  return new Promise((resolve) => {
    const kind = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const s = neuerSammler();
    let stderr = '';
    let zeitlimit = false;
    let werkzeuge = null;
    let haerter = null;
    const gruppe = (sig) => {
      try { process.kill(-kind.pid, sig); } catch { try { kind.kill(sig); } catch { /* schon weg */ } }
    };
    const beenden = () => {
      gruppe('SIGTERM');
      haerter ??= setTimeout(() => gruppe('SIGKILL'), 10_000);
    };
    // Beendet launchd den Dienst, darf claude nicht als Waise weiterlaufen.
    const weiter = sig => () => { gruppe('SIGTERM'); process.exit(128 + (os.constants.signals[sig] || 15)); };
    const signale = Object.fromEntries(['SIGTERM', 'SIGINT', 'SIGHUP'].map(sig => [sig, weiter(sig)]));
    for (const [sig, f] of Object.entries(signale)) process.once(sig, f);
    kind.stdout.setEncoding('utf8');
    kind.stdout.on('data', (d) => {
      sammle(s, d);
      if (s.init && !werkzeuge) {
        werkzeuge = pruefeWerkzeuge(s.init, pflicht);
        if (!werkzeuge.ok || nurInit) beenden();
      }
    });
    kind.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    const uhr = setTimeout(() => { zeitlimit = true; beenden(); }, zeitlimitMs);
    let fertigGemeldet = false;
    const fertig = (exitCode, signal, fehlerText) => {
      if (fertigGemeldet) return;
      fertigGemeldet = true;
      clearTimeout(uhr);
      if (haerter) clearTimeout(haerter);
      for (const [sig, f] of Object.entries(signale)) process.removeListener(sig, f);
      abschliessen(s);
      resolve({
        exitCode, signal, ergebnis: s.ergebnis, aufrufe: s.aufrufe, wache: s.wache, init: s.init,
        fehlend: werkzeuge && !werkzeuge.ok ? werkzeuge.fehlt : null, wartet: werkzeuge?.wartet || [],
        stderr: fehlerText ?? stderr, zeitlimit,
      });
    };
    kind.on('error', e => fertig(127, null, String(e.message)));
    kind.on('close', (exitCode, signal) => fertig(exitCode, signal));
  });
}

/**
 * claude.ai-Konnektoren (Gmail ...) laden beim Start in `claude -p` nur, wenn der vorige Start
 * etwa 10 Sekunden zurueckliegt: bei Starts kurz hintereinander (auch nach einem abgebrochenen
 * Probelauf) fehlen sie im init-Ereignis ganz - gemessen 15.12.2026 mit CLI 2.1.346, seit
 * 14.12. waren Lieferbelege und Serviceanfragen dadurch "werkzeug-fehlt". Darum: nach einem
 * Probelauf Pause, und fehlen alle claude.ai-Eintraege, nach einer Pause noch einmal starten.
 */
export const KONNEKTOR_PAUSE_MS = 20_000;
export const KONNEKTOR_VERSUCHE = 3;

/** Der init-Stand kennt Server, aber keinen einzigen claude.ai-Konnektor (nicht einmal "pending"). */
export function konnektorenFehlen(init) {
  const mcp = init?.mcp || [];
  return mcp.length > 0 && !mcp.some(m => String(m.name).startsWith('claude.ai'));
}

export async function starteMitKonnektoren(starte, bin, args, opts, { nurMcp = true, warte = pause, pauseMs = KONNEKTOR_PAUSE_MS, versuche = KONNEKTOR_VERSUCHE, aus = () => {} } = {}) {
  for (let i = 1; ; i += 1) {
    const r = await starte(bin, args, opts);
    if (!nurMcp || !konnektorenFehlen(r?.init) || i >= versuche) return r;
    aus(`claude.ai-Konnektoren fehlen im init-Ereignis (Versuch ${i} von ${versuche}) – ${Math.round(pauseMs / 1000)} s Pause, dann neuer Start.`);
    await warte(pauseMs);
  }
}

/** `npm run -s fehler -- abgleich` ohne KI - dasselbe Skript, das Claude in Schritt 1 aufruft. */
export function fehlerAbgleich(dienst, { ausfuehren = execFileSync } = {}) {
  const aus = ausfuehren(process.execPath, [path.join(dienst, 'operations', 'scripts', 'fehlermeldungen.mjs'), 'abgleich'], {
    cwd: dienst, encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(aus);
}

/** Der private Auftragstext - nur aus $TP_PRIVAT_DIR/routinen/auftraege/, nie aus der App-Aufgabe. */
export function auftragLesen(privat, lauf, teil) {
  const datei = auftragPfad(privat, teil.aufgabe);
  if (!fs.existsSync(datei)) {
    throw Object.assign(new Error(`Auftragstext fehlt: ${datei} – einmalig mit „bash operations/scripts/dienste-einrichten.sh --routinen“ aus der App-Aufgabe ${teil.aufgabe} kopieren.`), { art: 'auftrag-fehlt' });
  }
  const text = auftragOhneKopf(fs.readFileSync(datei, 'utf8'));
  if (text.length < 100) throw Object.assign(new Error(`Auftragstext zu kurz: ${datei}`), { art: 'auftrag-fehlt' });
  if (lauf === 'fehlermeldungen' && !werkbankAus(text)) {
    throw Object.assign(new Error(`Auftragstext nennt keine eindeutige Werkbank-Adresse: ${datei}`), { art: 'auftrag-fehlt' });
  }
  return { datei, text };
}

/** Fuer --trocken: der Befehl ohne den (privaten) Auftragstext. */
export function befehlAnzeige(bin, args) {
  const q = s => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
  return [bin, ...args.slice(0, -1).map(q), '<PROMPT>'].join(' ');
}

/** Werkzeugnamen aus dem init-Ereignis, kurz: eingebaute vollstaendig, MCP nur gezaehlt (Gmail namentlich). */
export function initKurz(init) {
  if (!init) return 'kein init-Ereignis';
  const eingebaut = init.tools.filter(t => !t.startsWith('mcp__'));
  const mcp = init.tools.filter(t => t.startsWith('mcp__'));
  const gmail = mcp.filter(t => t.startsWith('mcp__claude_ai_Gmail__')).map(t => t.replace('mcp__claude_ai_Gmail__', ''));
  return `${eingebaut.join(', ')}${mcp.length ? ` · ${mcp.length} MCP-Werkzeuge${gmail.length ? ` (Gmail: ${gmail.join(', ')})` : ''}` : ''}`;
}

/**
 * Ein Teil = ein `claude -p`-Aufruf. Fehler bleiben im Teil: der Aufrufer macht mit dem
 * naechsten Teil weiter.
 */
export async function teilAusfuehren(lauf, teil, o) {
  const { privat, dienst, env, jetzt = new Date(), trocken = false, probe = false, aus = console.log, starte = starteClaude, warte = pause } = o;
  const mitKonnektoren = (b, a, opts) => starteMitKonnektoren(starte, b, a, opts, { nurMcp: Boolean(def.nurMcp), warte, aus });
  const def = LAEUFE[lauf];
  const arbeit = arbeitsOrdner(privat, lauf);
  const bin = claudeBin(env);
  const kopf = promptKopf(lauf, teil, { dienst, arbeit, privat });
  const argsFuer = prompt => claudeArgumente(lauf, {
    dienst, arbeit, privat, prompt, modell: env.TP_ROUTINE_MODELL || 'opus', effort: env.TP_ROUTINE_EFFORT || 'medium', node: o.node, skript: o.skript,
    mcpGesperrt: o.mcpGesperrt || [],
  });
  if (probe) {
    const args = argsFuer('Antworte nur mit: OK');
    const r = await mitKonnektoren(bin, args, { cwd: dienst, env: claudeUmgebung(env, lauf, teil), zeitlimitMs: 120_000, pflicht: def.pflicht, nurInit: true });
    const w = pruefeWerkzeuge(r.init, def.pflicht);
    aus(`${teil.id}: init-Werkzeuge: ${initKurz(r.init)}`);
    aus(`${teil.id}: Pflicht (${def.pflicht.length}): ${r.init && w.ok ? 'alle da' : `FEHLT ${(r.init ? w.fehlt : def.pflicht).join(', ')}`}${w.wartet.length ? ` · wartet auf Verbindung: ${w.wartet.join(', ')}` : ''}`);
    return { ok: Boolean(r.init) && w.ok, probe: true };
  }
  const { datei, text } = auftragLesen(privat, lauf, teil);
  const args = argsFuer(`${kopf}\n${text}\n`);
  if (trocken) {
    const i = n => args.indexOf(n);
    const liste = (von) => { const r = []; for (let k = i(von) + 1; k < args.length && !args[k].startsWith('--'); k += 1) r.push(args[k]); return r; };
    aus(`\n== ${teil.titel} (${teil.id}) – trocken, startet nichts`);
    aus(`Auftrag:   ${datei} (${text.length} Zeichen, YAML-Kopf abgeschnitten)`);
    aus(`Ordner:    cwd ${dienst} · Arbeitsordner ${arbeit} · Zeitlimit ${def.zeitlimitMin} Min.`);
    aus(`Befehl:    ${befehlAnzeige(bin, args)}`);
    aus(`Werkzeuge (--tools): ${def.werkzeuge.join(', ')} · Pflicht beim Start: ${def.pflicht.join(', ')}`);
    aus(`Wache (PreToolUse-Hook, --settings): nur ${def.erlaubt.join(', ')}`);
    aus(`Freigaben (--allowedTools):\n  ${liste('--allowedTools').join('\n  ')}`);
    aus(`Sperren (--disallowedTools):\n  ${liste('--disallowedTools').join('\n  ')}`);
    aus(`Prompt-Kopf:\n${kopf}\n[… danach der Auftragstext aus ${path.basename(datei)}]`);
    return { ok: true, trocken: true };
  }
  leereOrdner(arbeit);
  const start = new Date();
  let r;
  // vorLauf/nachLauf: Dateien fuer Claude hinlegen und sein Ergebnis abholen. Geleert wird auch bei einem Fehler.
  try {
    o.vorLauf?.(arbeit);
    r = await mitKonnektoren(bin, args, { cwd: dienst, env: claudeUmgebung(env, lauf, teil), zeitlimitMs: def.zeitlimitMin * 60_000, pflicht: def.pflicht });
    o.nachLauf?.(arbeit);
  } finally {
    leereOrdner(arbeit);
  }
  const bewertung = anmeldungPruefen(bewerteLauf(r), { bin, env: claudeUmgebung(env, lauf, teil) });
  const protokolle = path.join(routinenDir(privat), lauf, 'laeufe');
  fs.mkdirSync(protokolle, { recursive: true, mode: 0o700 });
  alteProtokolleWeg(protokolle, jetzt);
  fs.writeFileSync(path.join(protokolle, `${stempel(start)}-${teil.id}.json`), `${JSON.stringify({
    teil: teil.id, start: start.toISOString(), ende: new Date().toISOString(), exitCode: r.exitCode, signal: r.signal,
    zeitlimit: r.zeitlimit, werkzeuge: r.init ? initKurz(r.init) : null, bewertung, stderr: String(r.stderr || '').slice(-2000),
  }, null, 2)}\n`, { mode: 0o600 });
  aus(`${new Date().toISOString()} ${teil.id}: ${bewertung.ok ? 'ok' : `FEHLER (${bewertung.art})`} · ${bewertung.meldung}${bewertung.tokens ? ` · ${bewertung.tokens} Tokens, ${bewertung.runden} Runden` : ''}`);
  return { ...bewertung, start: start.toISOString() };
}

/**
 * Welche MCP-Server der Lauf sperrt (LAEUFE[lauf].nurMcp): `claude -p` einmal nur bis zum
 * init-Ereignis starten (kein Modellaufruf, keine Tokens) und alle anderen Server sperren.
 * Ohne init-Ereignis: keine Sperren - der Lauf geht dann wie bisher mit allen Servern.
 */
export async function ermittleMcpSperren(lauf, { privat, dienst, env, starte = starteClaude, warte = pause, aus = () => {} }) {
  const def = LAEUFE[lauf];
  if (!def.nurMcp) return [];
  const args = claudeArgumente(lauf, { dienst, arbeit: arbeitsOrdner(privat, lauf), privat, prompt: 'Antworte nur mit: OK' });
  const r = await starteMitKonnektoren(starte, claudeBin(env), args, { cwd: dienst, env: claudeUmgebung(env, lauf, def.teile[0]), zeitlimitMs: 120_000, pflicht: [], nurInit: true }, { warte, aus });
  // Der abgebrochene Probelauf wuerde den naechsten Start sonst ohne Konnektoren beginnen lassen.
  if (r?.init) await warte(KONNEKTOR_PAUSE_MS);
  return mcpSperren(r?.init, def.nurMcp);
}

/**
 * Gegenprobe ohne KI an der Ablage: hat der Teil sein Ergebnis abgeliefert? Lieferbelege: ein
 * neuer Eintrag in `laeufe` seit dem Start (auch bei „nichts Neues“ wird eine leere Liste
 * uebernommen). Service-Anfragen: jede Kennung, die die Vorpruefung als offen fand (`offen`),
 * steht danach in der Ablage - angelegt oder als geprueft vermerkt; ohne Vorpruefung
 * (`offen` null) mindestens ein Vermerk seit dem Start. Ein Aufruf oder eine Schlusszeile
 * allein belegt nichts (Pruefung 28.10.: auch ein gescheiterter Aufruf zaehlte).
 */
export function ergebnisBelegt(teilId, { privat, start, offen = null }) {
  try {
    if (teilId === 'lieferbelege') return leseBelege(lieferbelegePfad(privat)).laeufe.some(l => Date.parse(l?.am) >= Date.parse(start));
    if (teilId === 'serviceanfragen') {
      if (Array.isArray(offen)) {
        const da = new Set(serviceBekannt({ privatDir: privat }).mailIds);
        return offen.every(id => da.has(id));
      }
      return Object.values(leseGeprueft(servicePostfachPfad(privat))).some(e => Date.parse(e?.am) >= Date.parse(start));
    }
    if (teilId === 'postfach-entwuerfe') return messungSeit(privat, start).length > 0;
  } catch { return false; }
  return false;
}

/**
 * Was nach einem erfolgreichen Lauf als gesehen gilt. Service-Anfragen: nur, was jetzt in der
 * Ablage steht - eine Mail, die Claude nicht uebernommen hat, loest den naechsten Takt wieder
 * aus, statt still bis zum Tageslauf zu warten. Lieferbelege: alles Gefundene (zurueckgestellte
 * unbekannte Absender bietet der Tageslauf bewusst einmal am Tag wieder an).
 */
function gesehenNach(teilId, gefunden, privat) {
  if (teilId !== 'serviceanfragen') return gefunden;
  try {
    const da = new Set(serviceBekannt({ privatDir: privat }).mailIds);
    return gefunden.filter(id => da.has(id));
  } catch { return []; }
}

/**
 * Lieferbelege und Service-Anfragen ohne KI und ohne Gmail-Konnektor holen (Gesamtplan 15.12.2026,
 * Stufe 3): die Skripte lieferbelege.mjs und serviceanfragen.mjs mit `holen` lesen das Postfach nur
 * lesend per IMAP (operations/lib/belege-holen.mjs). Geht es nicht (kein Zugang, altes Skript im
 * Dienst-Checkout, IMAP-Fehler), steht `ok: false` und der Lauf faehrt wie bisher mit Claude fort.
 * Abschalten: TP_POSTFACH_OHNE_KI=aus in der Plist.
 */
const HOLEN_SKRIPTE = { lieferbelege: 'lieferbelege.mjs', serviceanfragen: 'serviceanfragen.mjs' };
export function holenOhneKi(teilId, { privat, dienst, env = {}, zeitlimitMs = 15 * 60_000 } = {}) {
  const skript = HOLEN_SKRIPTE[teilId];
  if (!skript) return Promise.resolve({ ok: false, grund: 'kein Skript für diesen Teil' });
  if (!lesePostfach(path.join(privat, 'nachfassen', 'postfach.json')).zugang) return Promise.resolve({ ok: false, grund: 'kein Postfach-Zugang' });
  const datei = path.join(dienst, 'operations', 'scripts', skript);
  if (!fs.existsSync(datei)) return Promise.resolve({ ok: false, grund: `${skript} fehlt im Dienst-Checkout` });
  return new Promise((fertig) => {
    const kind = spawn(process.execPath, [datei, 'holen'], { cwd: dienst, env: { ...process.env, ...env, TP_PRIVAT_DIR: privat }, stdio: ['ignore', 'pipe', 'pipe'] });
    let ausgabe = '';
    let fehler = '';
    const timer = setTimeout(() => kind.kill('SIGKILL'), zeitlimitMs);
    kind.stdout.on('data', d => { ausgabe += d; });
    kind.stderr.on('data', d => { fehler += d; });
    kind.on('error', e => { clearTimeout(timer); fertig({ ok: false, grund: String(e.message).slice(0, 160) }); });
    kind.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return fertig({ ok: false, grund: (fehler.trim().split('\n').at(-1) || `Exit ${code}`).slice(0, 160) });
      try { fertig({ ok: true, ergebnis: JSON.parse(ausgabe.trim().split('\n').at(-1)) }); } catch { fertig({ ok: false, grund: 'Ausgabe nicht lesbar' }); }
    });
  });
}

const ART_NAME = { ab: 'AB', lieferschein: 'Lieferschein', avis: 'Avis', rechnung: 'Rechnung', storno: 'Storno', beleg: 'Beleg' };
/** Statuszeile wie beim Claude-Lauf, nur Zahlen. */
export function meldungHolen(teilId, e = {}) {
  if (teilId === 'serviceanfragen') {
    return e.gelesen ? `angelegt ${e.angelegt ?? 0} · Rückrufe ${e.rueckrufe ?? 0} · übersprungen ${e.uebersprungen ?? 0} (ohne KI)` : 'nichts Neues (ohne KI)';
  }
  if (!e.gelesen) return 'nichts Neues (ohne KI)';
  const arten = Object.entries(e.arten || {}).map(([k, n]) => `${ART_NAME[k] || k} ${n}`).join(', ');
  return `neu ${e.neu ?? 0}${arten ? ` (${arten})` : ''} · übersprungen ${e.uebersprungen ?? 0}${e.unvollstaendig ? ' · Rest beim nächsten Lauf' : ''} (ohne KI)`;
}

/**
 * Postfach: Vorpruefung per IMAP (operations/lib/postfach-vorpruefung.mjs), danach je Teil
 * Claude nur bei Bedarf. Ein Fehler in einem Teil haelt den anderen nicht auf.
 */
async function postfachLauf(a, o, deps) {
  const { privat, env, aus, melde, jetzt } = o;
  const def = LAEUFE.postfach;
  const abgeschaltet = String(env.TP_POSTFACH_VORPRUEFUNG || '').toLowerCase() === 'aus';
  // Ohne KI holen (holenOhneKi) geht zuerst; die Vorpruefung bleibt fuer den Weg ueber Claude, falls es nicht geht.
  const ohneKi = !a.trocken && !a.erzwingen && String(env.TP_POSTFACH_OHNE_KI || '').toLowerCase() !== 'aus';
  let vp = null;
  if (!a.trocken && !a.erzwingen && !abgeschaltet) {
    try { vp = await (deps.postfachAbfragen || postfachAbfragen)({ privat }); } catch (e) { vp = { fehler: String(e?.message || e).slice(0, 160) }; }
  }
  // Muster-Absagen der Lieferanten ohne KI (operations/lib/muster-absagen.mjs): vor den Teilen, ein Fehler haelt sie nicht auf.
  if (!a.trocken) {
    try {
      const r = await (deps.musterAbsagen || musterAbsagenLauf)({ privat, jetzt, env });
      aus(`${jetzt.toISOString()} muster-absagen: ${r.meldung}`);
      if (r.neu || r.vonHand?.length) melde('Muster-Absagen', r.meldung);
    } catch (e) { aus(`${jetzt.toISOString()} muster-absagen: FEHLER ${String(e?.message || e).slice(0, 160)}`); }
    // Danach: Entwurf an den Kunden anlegen bzw. gesendeten Entwurf in der Packstation vermerken (operations/lib/muster-entwurf.mjs).
    try {
      const r = await (deps.musterEntwurf || musterEntwurfLauf)({ privat, jetzt, env });
      aus(`${jetzt.toISOString()} muster-entwurf: ${r.meldung}`);
      if (r.angelegt || r.erledigt || r.vonHand?.length) melde('Muster-Absagen', r.meldung);
    } catch (e) { aus(`${jetzt.toISOString()} muster-entwurf: FEHLER ${String(e?.message || e).slice(0, 160)}`); }
    // Laufzettel je Laden-Auftrag ohne KI (operations/lib/laufzettel.mjs): AB oder Kalendertermin -> PDF an verkauf@.
    try {
      const r = await (deps.laufzettel || laufzettelAusPostfach)({ privat, jetzt });
      aus(`${jetzt.toISOString()} laufzettel: ${r.meldung}`);
      if ((r.aktiv && r.neu?.length) || r.fehler?.length) melde('Laufzettel', r.meldung);
    } catch (e) { aus(`${jetzt.toISOString()} laufzettel: FEHLER ${String(e?.message || e).slice(0, 160)}`); }
  }
  if (a.trocken) {
    aus('Muster-Absagen: vor den Teilen per IMAP Lieferanten-Mails mit „Muster“ lesen, Absagen als „vom Lieferanten gemeldet“ eintragen, Label setzen (npm run muster:absagen -- --trocken zeigt sie)');
    aus('Muster-Entwurf: danach je sichere Absage einen Gmail-Entwurf an den Kunden (nie senden); im Ordner „Gesendet“ nur die eigene Message-ID suchen, gesendet packt die Packstation ohne das Muster weiter (npm run muster:entwurf -- --trocken zeigt es)');
    aus('Ohne KI: vor jedem Claude-Start holen lieferbelege.mjs und serviceanfragen.mjs mit `holen` die Mails nur lesend per IMAP; Claude startet nur, wenn das nicht geht (TP_POSTFACH_OHNE_KI=aus schaltet es ab)');
    aus(`Vorprüfung: ${abgeschaltet ? 'abgeschaltet (TP_POSTFACH_VORPRUEFUNG=aus)' : 'vor dem Start per IMAP nur die Mail-Kennungen der Auftragssuchen (nur im echten Lauf); Claude startet nur bei Neuem, nach einem Fehlschlag und einmal am Tag'}`);
    aus(`MCP: nur ${def.nurMcp.join(', ')} – alle anderen Server sperrt der echte Lauf nach einer Werkzeugprobe (--disallowedTools mcp__<server>)`);
  }
  let alleOk = true;
  for (const teil of def.teile) {
    if (ohneKi) {
      const h = await (deps.holen || holenOhneKi)(teil.id, { privat, dienst: o.dienst, env });
      if (h.ok) {
        const meldung = meldungHolen(teil.id, h.ergebnis);
        aus(`${jetzt.toISOString()} ${teil.id}: ohne KI geholt · ${meldung}`);
        schreibStatus(privat, teil.id, {
          ok: true, art: null, meldung, hinweis: null, vorpruefungGrund: 'ohne KI geholt (IMAP)', letzterClaudeOk: true,
          letzterClaudeTag: nachErfolg({ jetzt }).letzterClaudeTag, tokens: 0,
        }, new Date());
        continue;
      }
      aus(`${jetzt.toISOString()} ${teil.id}: ohne KI nicht möglich (${h.grund}) – weiter wie bisher mit Claude`);
    }
    let status = {};
    try { status = liesStatus(privat, teil.id); } catch { status = {}; }
    const daten = vp && !vp.fehler ? vp[teil.id] : null;
    const ent = a.erzwingen ? { starten: true, grund: 'erzwungen' }
      : abgeschaltet ? { starten: true, grund: 'Vorprüfung abgeschaltet (TP_POSTFACH_VORPRUEFUNG=aus)' }
        : vp?.fehler ? { starten: true, grund: `Vorprüfung nicht möglich: ${vp.fehler}` }
          : daten ? entscheide({ ...daten, status, jetzt }) : { starten: true, grund: 'ohne Vorprüfung' };
    if (!a.trocken && !ent.starten) {
      aus(`${jetzt.toISOString()} ${teil.id}: Vorprüfung → Claude startet nicht (${ent.grund})`);
      schreibStatus(privat, teil.id, { ok: true, art: null, meldung: 'nichts Neues (Vorprüfung ohne KI)', vorpruefungGrund: ent.grund, hinweis: null }, jetzt);
      continue;
    }
    // Die Serverprobe erst, wenn wirklich ein Teil startet - einmal je Takt (Pruefung 28.10.).
    if (!a.trocken && !o.mcpGesperrt) {
      try { o.mcpGesperrt = await (deps.mcpSperren || ermittleMcpSperren)('postfach', { privat, dienst: o.dienst, env, aus: o.aus }); } catch { o.mcpGesperrt = []; }
    }
    if (!a.trocken) aus(`${jetzt.toISOString()} ${teil.id}: Vorprüfung → Claude startet (${ent.grund})${o.mcpGesperrt?.length ? ` · ${o.mcpGesperrt.length} MCP-Server gesperrt` : ''}`);
    let r;
    try { r = await teilAusfuehren('postfach', teil, o); } catch (e) { r = { ok: false, art: e.art || 'start', meldung: e.message }; aus(`${teil.id}: FEHLER ${e.message}`); }
    if (a.trocken) continue;
    const offen = daten ? daten.gefunden.filter(id => !daten.bekannteIds.includes(id)) : null;
    if (r.art === 'abgelehnt') r = harmloseAblehnung(r, ergebnisBelegt(teil.id, { privat, start: r.start, offen }));
    const ende = new Date();
    const { mitteilen } = schreibStatus(privat, teil.id, {
      ok: r.ok, art: r.art, meldung: r.meldung, letzterClaudeLauf: r.start || jetzt.toISOString(), tokens: r.tokens ?? null,
      vorpruefungGrund: ent.grund, letzterClaudeOk: r.ok,
      hinweis: r.hinweis || null,
      ...(r.ok ? { letzterClaudeTag: nachErfolg({ jetzt }).letzterClaudeTag } : {}),
      ...(r.ok && daten ? { vorpruefung: nachErfolg({ gefunden: gesehenNach(teil.id, daten.gefunden, privat), merkmalNeu: daten.merkmalNeu, jetzt }).vorpruefung } : {}),
    }, ende);
    if (mitteilen) melde(teil.titel, r.meldung);
    alleOk &&= r.ok;
  }
  return alleOk ? 0 : 1;
}

/**
 * Postfach-Entwuerfe: Vorpruefung per IMAP; Claude nur bei Kennungen, die noch nicht in der
 * Messung stehen. Geht die Vorpruefung nicht, startet Claude hier NICHT (anders als im
 * Postfach-Lauf): die Entwuerfe koennen warten, die Stoerung ist sichtbar.
 */
async function entwuerfeLauf(a, o, deps) {
  const { privat, aus, melde, jetzt } = o;
  const def = LAEUFE['postfach-entwuerfe'];
  const teil = def.teile[0];
  const stoerung = (art, meldung) => {
    aus(`${jetzt.toISOString()} ${teil.id}: FEHLER (${art}) · ${meldung}`);
    const { mitteilen } = schreibStatus(privat, teil.id, { ok: false, art, meldung, hinweis: null }, jetzt);
    if (mitteilen) melde(teil.titel, meldung);
    return 1;
  };
  if (a.probe) return entwuerfeLokalProbe(o, deps);
  // Zwischendateien eines abgebrochenen Laufs ohne Konnektor (Kundendaten) nie liegen lassen.
  if (!a.trocken) leereOrdner(arbeitsOrdner(privat, ENTWUERFE_LOKAL));
  const lokal = entwuerfeLokalAn(privat, o.env);
  if (a.trocken && lokal) {
    aus(`Weg ohne Konnektor ist an (${entwuerfeLokalPfad(privat)}): Skript liest per IMAP, Claude ordnet ein (nur Read/Write), Skript legt Entwürfe ab und setzt Labels`);
    try { await teilAusfuehren(ENTWUERFE_LOKAL, LAEUFE[ENTWUERFE_LOKAL].teile[0], o); } catch (e) { aus(`${teil.id}: FEHLER ${e.message}`); return 1; }
    return 0;
  }
  const labels = entwuerfeLabels(privat);
  const fehlen = ENTWUERFE_LABELS.filter(n => !labels[n]);
  if (a.trocken) {
    aus('Vorprüfung: vor dem Start per IMAP nur Mail-Kennungen sowie From und Reply-To für die Wache; Claude startet nur, wenn eine noch nicht in der Messung steht');
    aus(`Labels: ${fehlen.length ? `FEHLEN in labels.json: ${fehlen.join(', ')}` : 'alle zugeordnet'}`);
    aus(`MCP: nur ${def.nurMcp.join(', ')} – alle anderen Server sperrt der echte Lauf nach einer Werkzeugprobe`);
    try { await teilAusfuehren('postfach-entwuerfe', teil, o); } catch (e) { aus(`${teil.id}: FEHLER ${e.message}`); return 1; }
    return 0;
  }
  if (!lokal && fehlen.length) return stoerung('labels-fehlen', `Label-Kennungen fehlen in routinen/postfach-entwuerfe/labels.json: ${fehlen.join(', ')}`);
  // Auch mit --erzwingen: Ohne diese Abfrage kennt die Wache die Absender nicht und lehnt jeden Entwurf ab.
  const vp = await (deps.entwuerfeAbfragen || entwuerfeAbfragen)({ privat });
  if (vp.fehler) return stoerung('vorpruefung', `Vorprüfung nicht möglich: ${vp.fehler}`);
  let ent;
  try {
    liesSpuren(privat);
    const bekannteIds = entwuerfeBekannt(privat).mailIds;
    schreibeAbsender(privat, vp.absender || []);
    ent = a.erzwingen ? { starten: true, grund: 'erzwungen' } : entscheideEntwuerfe({ gefunden: vp.gefunden, bekannteIds });
  } catch (e) {
    return stoerung('ablage-kaputt', `Messung, Spuren oder Absender nicht nutzbar: ${String(e?.message || e).slice(0, 120)}`);
  }
  const neu = ent.neu || null;
  if (!ent.starten) {
    aus(`${jetzt.toISOString()} ${teil.id}: Vorprüfung → Claude startet nicht (${ent.grund})`);
    schreibStatus(privat, teil.id, { ok: true, art: null, meldung: 'nichts Neues (Vorprüfung ohne KI)', vorpruefungGrund: ent.grund, hinweis: null }, jetzt);
    return 0;
  }
  if (lokal) {
    aus(`${jetzt.toISOString()} ${teil.id}: Vorprüfung → Claude startet ohne Konnektor (${ent.grund})`);
    let r;
    try { r = await entwuerfeLokalTeil(o, deps); } catch (e) { r = { ok: false, art: e.art || 'start', meldung: String(e?.message || e).slice(0, 200) }; }
    aus(`${new Date().toISOString()} ${teil.id}: ${r.ok ? 'ok' : `FEHLER (${r.art})`} · ${r.meldung}`);
    const { mitteilen } = schreibStatus(privat, teil.id, {
      ok: r.ok, art: r.art, meldung: r.meldung, letzterClaudeLauf: r.start || jetzt.toISOString(), letzterClaudeOk: r.ok,
      tokens: r.tokens ?? null, vorpruefungGrund: ent.grund, hinweis: r.hinweis || null,
    }, new Date());
    if (mitteilen) melde(teil.titel, r.meldung);
    return r.ok ? 0 : 1;
  }
  try { o.mcpGesperrt = await (deps.mcpSperren || ermittleMcpSperren)('postfach-entwuerfe', { privat, dienst: o.dienst, env: o.env, aus: o.aus }); } catch { o.mcpGesperrt = []; }
  aus(`${jetzt.toISOString()} ${teil.id}: Vorprüfung → Claude startet (${ent.grund})`);
  let r;
  try { r = await teilAusfuehren('postfach-entwuerfe', teil, o); } catch (e) { r = { ok: false, art: e.art || 'start', meldung: e.message, start: jetzt.toISOString() }; }
  if (r.art === 'abgelehnt') r = harmloseAblehnung(r, ergebnisBelegt(teil.id, { privat, start: r.start }), entwurfNurTextAbgelehnt);
  if (r.ok) {
    let n = 0;
    try { n = gescheitertSeit(privat, r.start); } catch { n = 1; }
    if (n) r = { ...r, ok: false, art: 'entwurf-gescheitert', meldung: `${n} Entwurf/Entwürfe nicht angelegt; die Mail kommt noch einmal dran oder bleibt beim Menschen · ${r.meldung}` };
  }
  // Gegenprobe ohne KI: wer Neues hatte, muss mindestens eine Zeile in die Messung geschrieben haben.
  if (r.ok && neu?.length && !ergebnisBelegt(teil.id, { privat, start: r.start })) {
    r = { ...r, ok: false, art: 'nicht-uebernommen', meldung: `${neu.length} neue Mail(s), aber keine Zeile in der Messung · ${r.meldung}` };
  }
  const { mitteilen } = schreibStatus(privat, teil.id, {
    ok: r.ok, art: r.art, meldung: r.meldung, letzterClaudeLauf: r.start || jetzt.toISOString(), letzterClaudeOk: r.ok,
    tokens: r.tokens ?? null, vorpruefungGrund: ent.grund, hinweis: r.hinweis || null,
  }, new Date());
  if (mitteilen) melde(teil.titel, r.meldung);
  return r.ok ? 0 : 1;
}

/**
 * Ein Lauf ohne Konnektor: per IMAP nur lesend sammeln, Claude mit Read/Write einordnen lassen, danach
 * pruefen, ablegen, labeln und messen (lib/entwuerfe-lokal.mjs). Endet Claude nicht sauber, wird nichts
 * angewendet. `probe`: nichts ablegen, nichts labeln; Messung und Spuren gehen in `ablage` (Wegwerf-Ordner).
 */
async function entwuerfeLokalTeil(o, deps, { probe = null } = {}) {
  const { privat, env, jetzt } = o;
  const zug = (deps.zugangLesen || lesePostfach)(path.join(privat, 'nachfassen', 'postfach.json'));
  if (!zug.zugang) return { ok: false, art: 'vorpruefung', meldung: `kein Postfach-Zugang (${zug.hinweis || 'nachfassen/postfach.json'})` };
  const auswahl = probe
    ? { max: probe.max }
    : { bekannteIds: entwuerfeBekannt(privat).mailIds, threadsMitEntwurf: entwuerfeBekanntAktuell(privat, jetzt).threadsMitEntwurf };
  let gesammelt;
  try {
    gesammelt = await (deps.entwuerfeSammeln || (opt => mitNurLesen(zug.zugang, s => sammleEntwuerfe(s, opt))))(auswahl);
  } catch (e) {
    return { ok: false, art: 'vorpruefung', meldung: `Postfach nicht lesbar: ${String(e?.message || e).slice(0, 160)}` };
  }
  if (!gesammelt.verlaeufe.length) return { ok: true, art: null, meldung: 'nichts Neues (ohne Konnektor)' };
  const neueMails = gesammelt.verlaeufe.reduce((n, v) => n + v.neueIds.length, 0);
  let entscheidungen = null;
  const lauf = LAEUFE[ENTWUERFE_LOKAL];
  let r = await teilAusfuehren(ENTWUERFE_LOKAL, lauf.teile[0], {
    ...o,
    vorLauf: dir => schreibeEingang(dir, gesammelt),
    nachLauf: dir => { entscheidungen = liesEntscheidungen(dir); },
  });
  if (r.art === 'abgelehnt') r = harmloseAblehnung(r, entscheidungen !== null);
  if (!r.ok) return r;
  if (!entscheidungen) return { ...r, ok: false, art: 'nicht-uebernommen', meldung: `${neueMails} neue Mail(s), aber keine lesbare ${ENTSCHEIDUNGEN_DATEI}` };
  const ergebnis = await wendeAn({
    privat: probe ? probe.ablage : privat, gesammelt, entscheidungen, zugang: zug.zugang,
    ablegen: probe ? async () => {} : (deps.entwurfAblegen || entwurfAblegen),
    label: probe ? async (z, ids) => ({ gesetzt: ids, fehlt: [] }) : (deps.labelSetzen || labelSetzen),
  });
  const zeilen = entwuerfeMessung(probe ? probe.ablage : privat).slice(-ergebnis.messung.neu || Infinity);
  const neueZeilen = ergebnis.messung.neu ? zeilen : [];
  const zahl = f => neueZeilen.filter(f).length;
  const meldung = `Mails ${ergebnis.messung.neu} · Entwürfe ${ergebnis.entwuerfe} · dringend ${zahl(z => z.stufe === 'NUR-MENSCH')} · nicht antworten ${zahl(z => z.stufe === 'NICHT-ANTWORTEN')} · Rest ${gesammelt.rest} (ohne Konnektor)`;
  const basis = { ...r, meldung, ergebnis, zeilen: neueZeilen, neueMails };
  if (ergebnis.messung.gescheitert) return { ...basis, ok: false, art: 'entwurf-gescheitert', meldung: `${ergebnis.messung.gescheitert} Entwurf/Entwürfe nicht angelegt; die Mail kommt noch einmal dran oder bleibt beim Menschen · ${meldung}` };
  if (!ergebnis.messung.neu) return { ...basis, ok: false, art: 'nicht-uebernommen', meldung: `${neueMails} neue Mail(s), aber keine Zeile in der Messung · ${[...new Set(ergebnis.abgelehnt)].slice(0, 3).join('; ')}` };
  return basis;
}

/**
 * `claude-lauf.mjs postfach-entwuerfe --probe`: der Weg ohne Konnektor mit echten Mails und echtem Claude,
 * aber ohne Entwurf, Label, Messung oder Status. Zeigt Zahlen und wie oft die Klasse der bisherigen Messung entspricht.
 */
async function entwuerfeLokalProbe(o, deps) {
  const { privat, aus } = o;
  const ablage = fs.mkdtempSync(path.join(os.tmpdir(), 'entwuerfe-probe-'));
  try {
    const r = await entwuerfeLokalTeil(o, deps, { probe: { ablage, max: Number(o.env.TP_ENTWUERFE_PROBE_MAX) || 8 } });
    const bisher = new Map(entwuerfeMessung(privat).map(z => [z.mailId, z]));
    const vergleichbar = (r.zeilen || []).filter(z => bisher.has(z.mailId));
    aus(`Probe (nichts abgelegt, nichts gelabelt): ${r.ok ? 'ok' : `FEHLER (${r.art})`} · ${r.meldung}`);
    if (r.ergebnis) {
      aus(`Entscheidungen für ${r.ergebnis.messung.neu} von ${r.neueMails} Mails · gleiche Klasse wie bisher ${vergleichbar.filter(z => bisher.get(z.mailId).klasse === z.klasse).length} von ${vergleichbar.length} · gleiche Stufe ${vergleichbar.filter(z => bisher.get(z.mailId).stufe === z.stufe).length} von ${vergleichbar.length}`);
      for (const z of vergleichbar.filter(z => bisher.get(z.mailId).klasse !== z.klasse)) aus(`  abweichend: bisher ${bisher.get(z.mailId).klasse}, jetzt ${z.klasse}`);
      for (const g of new Set(r.ergebnis.abgelehnt)) aus(`  ohne Entwurf: ${g}`);
    }
    return r.ok ? 0 : 1;
  } finally {
    fs.rmSync(ablage, { recursive: true, force: true });
  }
}

/**
 * Tauscht ein Nachziehen gerade den Dienst-Checkout (#1715)? Nur die kurze kritische Phase (tauschMarke);
 * Fetch, Probe und Warten auf Ruhe halten nur dessen Laufsperre und halten keine Routine auf.
 * Frisch = Prozess lebt, juenger als dessen SPERRE_ALT_MS.
 */
export function nachziehenAktiv(privat) {
  return !sperreVerwaist(tauschMarke(privat));
}

const pause = ms => new Promise(r => setTimeout(r, ms));

/** Wartet bis zu `maxMs` auf das Ende eines Nachziehens. true = es laeuft immer noch. */
async function nachziehenAbwarten(privat, { aktiv, warte, maxMs }) {
  for (let gewartet = 0; aktiv(privat); gewartet += 15_000) {
    if (gewartet >= maxMs) return true;
    await warte(15_000);
  }
  return false;
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const jetzt = deps.jetzt || new Date();
  const startMs = Date.now();
  // Hier meldet melde nur Stoerungen der Routinen - seit 03.12. still (lib/mac-mitteilung.mjs, w-506).
  const melde = deps.melde || stoerungMitteilung;
  let a;
  try { a = argumente(argv); } catch (e) { (deps.fehler || console.error)(e.message); return 2; }
  const def = LAEUFE[a.lauf];
  const privat = privatDir(env);
  const dienst = dienstDir(env);
  const o = { privat, dienst, env, jetzt, trocken: a.trocken, aus, starte: deps.starte, melde, node: deps.node, skript: deps.skript };
  const z = berlinZeit(jetzt);

  if (a.werkzeugprobe) {
    let ok = true;
    // Wie im echten Lauf: erst die fremden MCP-Server ermitteln und sperren, dann pruefen.
    const mcpGesperrt = def.nurMcp ? await (deps.mcpSperren || ermittleMcpSperren)(a.lauf, { privat, dienst, env, aus, warte: deps.warte }) : [];
    if (def.nurMcp) aus(`MCP: nur ${def.nurMcp.join(', ')} · ${mcpGesperrt.length} andere Server gesperrt${mcpGesperrt.length ? ` (${mcpGesperrt.map(s => s.replace(/^mcp__/, '')).join(', ')})` : ''}`);
    for (const teil of def.teile) ok = (await teilAusfuehren(a.lauf, teil, { ...o, probe: true, mcpGesperrt })).ok && ok;
    return ok ? 0 : 1;
  }
  if (def.fenster && !a.erzwingen && !a.trocken && !imFenster(jetzt, def.fenster)) {
    aus(`${jetzt.toISOString()} ${a.lauf}: ausserhalb der Zeit (${z.datum} ${String(z.stunde).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}, Mo–Sa ${def.fenster.von}–${def.fenster.bis} Uhr) – nichts zu tun.`);
    return 0;
  }
  // Bremse des Entwurfs-Laufs: gilt auch fuer --erzwingen. Gewollt, also keine Stoerung.
  if (a.lauf === 'postfach-entwuerfe' && fs.existsSync(entwuerfeBremsePfad(privat))) {
    aus(`${jetzt.toISOString()} ${a.lauf}: Bremse aktiv (${entwuerfeBremsePfad(privat)}) – übersprungen.`);
    if (!a.trocken) schreibStatus(privat, a.lauf, { ok: true, art: null, meldung: 'Bremse aktiv – Lauf übersprungen', hinweis: 'Bremse aktiv' }, jetzt);
    return 0;
  }
  if (a.trocken) aus(def.fenster ? `Zeitfenster: ${imFenster(jetzt, def.fenster) ? 'innerhalb' : 'ausserhalb'} (Mo–Sa ${def.fenster.von}–${def.fenster.bis} Uhr, jetzt ${z.datum} ${z.stunde}:${String(z.minute).padStart(2, '0')})` : 'Zeitfenster: keines, der Lauf darf jederzeit starten');

  // Uebersprungen ist kein Fehler: nur ein Lebenszeichen mit Grund. Bleibt der Erfolg zu lange
  // aus, meldet das die Stumm-Pruefung im Control Center (routinenStand).
  const ueberspringen = (hinweis) => {
    aus(`${jetzt.toISOString()} ${a.lauf}: ${hinweis} – übersprungen.`);
    for (const teil of def.teile) schreibStatus(privat, teil.id, { hinweis }, jetzt);
    return 0;
  };
  const aktiv = deps.nachziehenAktiv || nachziehenAktiv;
  if (!a.trocken && await nachziehenAbwarten(privat, { aktiv, warte: deps.warte || pause, maxMs: deps.nachziehenWartenMs ?? NACHZIEHEN_WARTEN_MS })) {
    return ueberspringen('wartet auf Nachziehen');
  }
  // Das Alter der Sperre zaehlt ab dem Nehmen, nicht ab dem Start: das Warten auf das Nachziehen (bis 4 Min.)
  // gehoert nicht dazu. jetzt plus die seither vergangene Zeit - im Betrieb die Uhrzeit, in Tests deren feste Uhr.
  const genommen = new Date(jetzt.getTime() + (Date.now() - startMs));
  const sperre = a.trocken ? { freigeben() {} } : nimmSperre(sperrPfad(privat, a.lauf), { jetzt: genommen, maxAlterMs: sperrAlterMs(a.lauf) });
  if (!sperre) return ueberspringen('läuft noch (Sperre eines früheren Laufs)');
  // Erst die eigene Sperre, dann noch einmal nachsehen: so sieht entweder das Nachziehen die
  // Routine (routineLaeuft) oder die Routine das Nachziehen - nie keiner den anderen.
  if (!a.trocken && aktiv(privat)) { sperre.freigeben(); return ueberspringen('wartet auf Nachziehen'); }
  try {
    if (a.lauf === 'fehlermeldungen') return await fehlermeldungenLauf(a, o, deps);
    if (a.lauf === 'postfach-entwuerfe') return await entwuerfeLauf(a, o, deps);
    if (a.lauf === 'sekretaer-frage') return await sekretaerFrageLauf(a, o, deps);
    return await postfachLauf(a, o, deps);
  } finally {
    sperre.freigeben();
  }
}

/** So viele Durchgaenge hoechstens je Start: ein laufender Lauf nimmt neu eingereihte Fragen mit. */
export const FRAGE_DURCHGAENGE = 3;
/** Nach einem Kontingent-Fehler startet Claude fuer Fragen so lange nicht erneut (kein Dauerversuch bis zum Reset). */
export const KONTINGENT_PAUSE_MS = 30 * 60_000;

/**
 * Kontingent leer (08.12.2026): Fragen nicht absagen, sondern parken und dem Inhaber EINMAL je Frage sagen, dass sie
 * nach dem Reset beantwortet wird. Gibt die Zahl neu geparkter Fragen zurueck. Ohne Fragetext (Schwaerzung).
 */
async function fragenParken(privat, fragen, { senden, jetzt }) {
  const neu = fragen.filter(f => !f.geparkt);
  if (!neu.length) return 0;
  const tg = leseTelegram(privat);
  if (!tg.ok) return 0;
  const zeiten = neu.map(f => { const z = berlinZeit(new Date(f.zeit)); return `${String(z.stunde).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`; });
  const text = `Claude ist gerade am Nutzungslimit. ${neu.length === 1 ? `Deine Frage von ${zeiten[0]} ist` : `Deine ${neu.length} Fragen (${zeiten.join(', ')}) sind`} geparkt und ${neu.length === 1 ? 'wird' : 'werden'} beantwortet, sobald es wieder geht.\nOhne KI läuft weiter: Bestellungen („B3 ja“), Knöpfe, Notizen und Sofort-Auskünfte („#1268?“, „Kundennummer bei …?“).`;
  try { await senden({ token: tg.token, chatId: tg.chatId, text }); } catch { return 0; }
  for (const f of neu) { try { frageAendern(privat, f.id, { geparkt: jetzt.toISOString() }); } catch { /* hoechstens ein zweiter Hinweis */ } }
  return neu.length;
}

/**
 * Sekretaer-Fragen (Stufe P2): freie Telegram-Fragen, die der Abholer nicht als festen Befehl erkannte
 * (operations/lib/sekretaer-fragen.mjs). Vorpruefung ohne KI: keine offene Frage = kein Claude. Je Durchgang ein
 * `claude -p`-Aufruf fuer alle offenen Fragen; danach noch einmal nachsehen (die Sperre haelt den Doppelstart ab,
 * deshalb nimmt dieser Lauf Fragen mit, die waehrenddessen eingereiht wurden). Eine Frage, die nach
 * MAX_VERSUCHE Durchgaengen offen ist, bekommt eine kurze Absage per Telegram statt Stille.
 * Gegenprobe ohne KI: Beantwortet ist nur, was sekretaer-antwort.mjs gesendet und geschlossen hat.
 */
async function sekretaerFrageLauf(a, o, deps) {
  const { privat, aus, melde, jetzt } = o;
  const teil = LAEUFE['sekretaer-frage'].teile[0];
  const offen = () => offeneFragen(privat);
  // Abschaltsperre (gilt auch fuer --erzwingen): gewollt, keine Stoerung.
  if (fragenAus(privat)) {
    aus(`${jetzt.toISOString()} ${teil.id}: Abschaltsperre aktiv (${fragenAusPfad(privat)}) – übersprungen.`);
    if (!a.trocken) schreibStatus(privat, teil.id, { ok: true, art: null, meldung: 'Abschaltsperre aktiv – Lauf übersprungen', hinweis: 'Abschaltsperre aktiv' }, jetzt);
    return 0;
  }
  const zustellen = () => absagenZustellen(privat, { telegram: leseTelegram(privat), senden: deps.senden || sendeTelegram, jetzt });
  if (!a.trocken) { try { await zustellen(); } catch { /* naechster Takt */ } }
  if (a.trocken) {
    aus(`Warteschlange: ${offen().length} offene Frage(n), ${offeneAbsagen(privat).length} Absage(n) noch nicht zugestellt (sekretaer/fragen/); Claude startet nur bei offenen Fragen, höchstens ${FRAGE_DURCHGAENGE} Durchgänge je Start`);
    aus(`MCP: nur ${LAEUFE['sekretaer-frage'].nurMcp.join(', ')} – alle anderen Server sperrt der echte Lauf nach einer Werkzeugprobe`);
    try { await teilAusfuehren('sekretaer-frage', teil, o); } catch (e) { aus(`${teil.id}: FEHLER ${e.message}`); return 1; }
    return 0;
  }
  const senden = deps.senden || sendeTelegram;
  // Kontingent-Pause: kurz nach einem Limit-Fehler kein neuer Claude-Start; neue Fragen nur parken (ein Hinweis).
  let vorher = {};
  try { vorher = liesStatus(privat, teil.id); } catch { vorher = {}; }
  if (vorher.art === 'kontingent' && Date.now() - Date.parse(vorher.zeit) < KONTINGENT_PAUSE_MS) {
    let geparkt = 0;
    try { geparkt = await fragenParken(privat, offen(), { senden, jetzt }); } catch { /* naechster Takt */ }
    aus(`${jetzt.toISOString()} ${teil.id}: Kontingent-Pause (seit ${vorher.zeit}) – Claude startet nicht${geparkt ? `, ${geparkt} Frage(n) geparkt` : ''}.`);
    return 0;
  }
  let letzter = null;
  for (let durchgang = 1; durchgang <= FRAGE_DURCHGAENGE; durchgang += 1) {
    let fragen;
    try { fragen = offen(); } catch (e) {
      const meldung = `Warteschlange nicht lesbar: ${String(e?.message || e).slice(0, 120)}`;
      aus(`${jetzt.toISOString()} ${teil.id}: FEHLER ${meldung}`);
      const { mitteilen } = schreibStatus(privat, teil.id, { ok: false, art: 'ablage-kaputt', meldung, hinweis: null }, new Date());
      if (mitteilen) melde(teil.titel, meldung);
      return 1;
    }
    if (!fragen.length) {
      if (!letzter) {
        aus(`${jetzt.toISOString()} ${teil.id}: keine offene Frage – Claude startet nicht.`);
        schreibStatus(privat, teil.id, { ok: true, art: null, meldung: 'keine offene Frage', hinweis: null }, new Date());
      }
      break;
    }
    for (const f of fragen) { try { frageAendern(privat, f.id, { versuche: (Number(f.versuche) || 0) + 1 }); } catch { /* naechster Durchgang */ } }
    const modus = frageLokalModus(o.env);
    if (modus !== 'an') {
      try { o.mcpGesperrt = await (deps.mcpSperren || ermittleMcpSperren)('sekretaer-frage', { privat, dienst: o.dienst, env: o.env, aus: o.aus }); } catch { o.mcpGesperrt = []; }
    }
    aus(`${new Date().toISOString()} ${teil.id}: Durchgang ${durchgang} – ${fragen.length} offene Frage(n), Claude startet${o.mcpGesperrt?.length ? ` · ${o.mcpGesperrt.length} MCP-Server gesperrt` : ''}`);
    let r;
    const versuche = async (lauf) => {
      try { return await teilAusfuehren(lauf, teil, o); } catch (e) { aus(`${teil.id}: FEHLER ${e.message}`); return { ok: false, art: e.art || 'start', meldung: e.message, start: new Date().toISOString() }; }
    };
    r = await versuche(modus === 'an' ? FRAGE_LOKAL : 'sekretaer-frage');
    // Gmail-Konnektor fehlt: Claude hat noch nichts getan (Abbruch beim Start) - gleich ohne ihn beantworten (w-684).
    if (r.art === 'werkzeug-fehlt' && modus === 'ersatz') {
      aus(`${teil.id}: Gmail-Konnektor fehlt – neuer Start ohne Konnektor (Postfach per IMAP).`);
      r = await versuche(FRAGE_LOKAL);
      r = { ...r, hinweis: r.hinweis || 'ohne Gmail-Konnektor beantwortet' };
    }
    // Ein abgelehnter Entwurfstext oder Scratchpad-Zugriff ist keine Stoerung, wenn die Fragen trotzdem beantwortet sind.
    const rest = offen().filter(f => fragen.some(x => x.id === f.id));
    if (r.art === 'kontingent') {
      // Kein Versuch verbraucht (keine Absage), Fragen parken, Status setzen, keine zweite Runde.
      for (const f of rest) { try { frageAendern(privat, f.id, { versuche: Math.max(0, (Number(f.versuche) || 0) - 1) }); } catch { /* bleibt */ } }
      let geparkt = 0;
      try { geparkt = await fragenParken(privat, rest, { senden, jetzt }); } catch { /* naechster Takt */ }
      const { mitteilen } = schreibStatus(privat, teil.id, { ok: false, art: 'kontingent', meldung: r.meldung, letzterClaudeLauf: r.start || jetzt.toISOString(), letzterClaudeOk: false, tokens: r.tokens ?? null, hinweis: null }, new Date());
      if (mitteilen) melde(teil.titel, r.meldung);
      aus(`${new Date().toISOString()} ${teil.id}: Kontingent leer – ${rest.length} Frage(n) geparkt${geparkt ? ' (Hinweis gesendet)' : ''}, kein weiterer Durchgang.`);
      letzter = r;
      break;
    }
    // Ein von der Wache abgelehnter Bash-Befehl ist nicht gelaufen: bei beantworteten Fragen keine Stoerung (Test 07.12.: jq/grep).
    if (r.art === 'abgelehnt') r = harmloseAblehnung(r, rest.length === 0, a => entwurfNurTextAbgelehnt(a) || frageBashHarmlos(a, { privat, arbeit: arbeitsOrdner(privat, 'sekretaer-frage') }));
    if (r.ok && rest.length) r = { ...r, ok: false, art: 'nicht-beantwortet', meldung: `${rest.length} von ${fragen.length} Frage(n) nicht beantwortet · ${r.meldung}` };
    letzter = r;
    // Nach zu vielen Versuchen: kurze Absage statt Stille, Frage schliessen (nie endlos wiederholen).
    const aufgegeben = rest.filter(f => (Number(f.versuche) || 0) >= MAX_VERSUCHE);
    // Ohne Fragetext: nichts, was die Schwaerzung umgehen koennte.
    for (const f of aufgegeben) {
      const z = berlinZeit(new Date(f.zeit));
      absageVormerken(privat, f.id, `Zu deiner Frage von ${String(z.stunde).padStart(2, '0')}:${String(z.minute).padStart(2, '0')} konnte ich gerade nichts Belastbares finden. Bitte anders fragen oder später noch einmal.`, jetzt);
    }
    if (aufgegeben.length) { try { await zustellen(); } catch { /* bleibt vorgemerkt */ } }
    const { mitteilen } = schreibStatus(privat, teil.id, {
      ok: r.ok, art: r.art, meldung: r.meldung, letzterClaudeLauf: r.start || jetzt.toISOString(), letzterClaudeOk: r.ok,
      tokens: r.tokens ?? null, hinweis: r.hinweis || null,
    }, new Date());
    if (mitteilen) melde(teil.titel, r.meldung);
    if (!r.ok && !aufgegeben.length) break; // Fehler: nicht sofort noch einmal, der Ersatzdienst versucht es spaeter
  }
  try { alteFragenWeg(privat, new Date()); } catch { /* aufraeumen ist nicht kritisch */ }
  return letzter && !letzter.ok ? 1 : 0;
}

async function fehlermeldungenLauf(a, o, deps) {
  const { privat, dienst, aus, melde, jetzt } = o;
  const teil = LAEUFE.fehlermeldungen.teile[0];
  const abgleichen = deps.abgleich || (() => fehlerAbgleich(dienst));
  let vorher;
  try { vorher = abgleichen(); } catch (e) {
    const meldung = `Vorprüfung fehlgeschlagen (npm run -s fehler -- abgleich): ${String(e.stderr || e.message).trim().split('\n').at(-1).slice(0, 200)}`;
    aus(`${jetzt.toISOString()} fehlermeldungen: ${meldung}`);
    if (!a.trocken) {
      const { mitteilen } = schreibStatus(privat, teil.id, { ok: false, art: 'vorpruefung', meldung, hinweis: null }, jetzt);
      if (mitteilen) melde(teil.titel, meldung);
    }
    return 1;
  }
  // Neue Meldungen: ohne KI in die Warteschlange (Issue #2950). In die Werkbank schreibt ein Lauf mit
  // Freigabe (App-Aufgabe werkbank-claude-auftraege) bzw. eine Sitzung mit Mensch - hier nie.
  let warten = vorher.wartetAufUebernahme?.length || 0;
  if (!a.trocken) {
    try {
      const r = (deps.einreihen || (() => einreihen(meldungenPfad(privat), abgleichPfad(privat), warteschlangePfad(privat), { jetzt })))();
      warten = r.offen;
      if (r.neu.length) {
        aus(`${jetzt.toISOString()} fehlermeldungen: in die Warteschlange gelegt ${r.neu.join(', ')}`);
        melde(teil.titel, `${r.neu.length === 1 ? 'Neue Fehlermeldung' : `${r.neu.length} neue Fehlermeldungen`} ${r.neu.join(', ')}${r.dringend.length ? ' (dringend)' : ''} wartet auf Übernahme in die Werkbank.`);
      }
    } catch (e) { aus(`${jetzt.toISOString()} fehlermeldungen: Warteschlange FEHLER ${e.message}`); }
  }
  const wartenHinweis = warten ? `${warten} Fehlermeldung(en) warten auf Übernahme in die Werkbank` : null;
  let status = {};
  try { status = liesStatus(privat, teil.id); } catch { status = {}; }
  const ent = a.erzwingen ? { starten: true, grund: 'erzwungen' } : vorpruefung(vorher, status, jetzt);
  aus(`${jetzt.toISOString()} fehlermeldungen: Vorprüfung neu ${vorher.neu?.length || 0} · laufend ${vorher.laufend?.length || 0} · kürzlich erledigt ${vorher.kuerzlichErledigt?.length || 0} → ${ent.starten ? `Claude startet (${ent.grund})` : `Claude startet nicht (${ent.grund})`}`);
  if (a.trocken) {
    try { await teilAusfuehren('fehlermeldungen', teil, o); } catch (e) { aus(`fehlermeldungen: FEHLER ${e.message}`); return 1; }
    return 0;
  }
  if (!ent.starten) {
    // Liegt nichts mehr an, ist ein frueherer Fehlschlag erledigt. Wartet die Vorpruefung nur
    // auf den naechsten Abgleich und war der letzte Lauf gut, ist der Dienst gesund (Erfolg);
    // in der Pause nach einem Fehlschlag bleibt der Fehler sichtbar.
    const leer = ent.grund === 'nichts zu tun';
    schreibStatus(privat, teil.id, leer
      ? { ok: true, art: null, meldung: 'nichts zu tun', vorpruefung: ent.grund, hinweis: wartenHinweis }
      : { ...(status.ok !== false ? { ok: true } : {}), vorpruefung: ent.grund, hinweis: wartenHinweis }, jetzt);
    return 0;
  }
  let r;
  try { r = await teilAusfuehren('fehlermeldungen', teil, o); } catch (e) { r = { ok: false, art: e.art || 'start', meldung: e.message, start: jetzt.toISOString() }; }
  // Eine Abfrage im Scratchpad lehnt die Wache ab; hat Claude danach im Arbeitsordner abgefragt und den Stand eingetragen, ist das keine Stoerung.
  if (r.art === 'abgelehnt') r = harmloseAblehnung(r, (r.aufrufe || []).some(x => /^Bash: .*fehler -- werkbank-stand /.test(x)), artifactAbfrageImScratchpad);
  // Stand nach dem Lauf: Claude hat Eintraege abgeschlossen, das zaehlt beim naechsten Mal nicht als neu.
  let nachher = vorher;
  if (r.ok) { try { nachher = abgleichen(); } catch { nachher = vorher; } }
  const { mitteilen } = schreibStatus(privat, teil.id, {
    ok: r.ok, art: r.art, meldung: r.meldung, vorpruefung: ent.grund, hinweis: wartenHinweis,
    letzterClaudeLauf: r.start || jetzt.toISOString(), letzterClaudeOk: r.ok, tokens: r.tokens ?? null,
    ...(r.ok ? { letzterStand: standListe(nachher) } : {}),
  }, new Date());
  if (mitteilen) melde(teil.titel, r.meldung);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 1; });
}
