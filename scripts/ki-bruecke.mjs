#!/usr/bin/env node
// Bruecke Codex -> Claude als lokaler Mac-Dienst (LaunchAgent net.teppich-paradies.ki-bruecke).
//
// Wozu: Codex ruft `npm run -s ki:frag -- claude ...` mit seinen Standardrechten direkt auf
// (geprueft 2026-12-14, ~/.codex/config.toml: danger-full-access) - dann braucht es den Dienst
// nicht. Er gilt fuer Codex-Sitzungen ohne Prozess- und Anmelderechte (Sandbox workspace-write,
// Cloud-Aufgaben mit lokalem Ordner) und haelt Auftraege ueber einen Neustart des Macs.
// Ersetzt ~/Developer/tp-claude-dialog (offenes Terminal, Rueckfrage "j/N" je Frage).
//
// Kein freier Shell-Zugang: der Dienst nimmt nur Auftragsdateien nach festem Schema
// (art frage | umsetzen | review | abbrechen | status), baut daraus selbst die Argumente fuer
// scripts/ki-austausch.mjs (spawn ohne Shell, Text ueber stdin) und fuehrt sonst nichts aus.
// Zugang: Ordner /tmp/tp-ki-bruecke-<uid> mit Modus 0700, nur Dateien des eigenen Benutzers,
// keine Links, hoechstens 24 KB. Er bekommt und gibt keine Zugangsdaten weiter (ki-austausch
// entfernt sie aus der Umgebung des Kindes). Claude laeuft ueber das Abo, kein API-Key.
//
//   npm run -s ki:bruecke -- senden frage "Frage" [--faden n] [--weiter]            Antwort abwarten
//   npm run -s ki:bruecke -- senden umsetzen <thema> "Auftrag" [--hintergrund]       Claude setzt in claude-<thema> um
//   npm run -s ki:bruecke -- senden review <pr> ["Zusatz"]                           Claude prueft den PR-Diff
//   npm run -s ki:bruecke -- senden status|abbrechen <auftrags-id>
//   npm run -s ki:bruecke -- senden deploy <commit> "<woertliche Freigabe>" [--nur pruefen|preview|live]   gemergte Theme-Aenderungen ausrollen (Preview, Live, Shop pruefen)
//   npm run -s ki:bruecke -- ergebnis <job>                                          Antwort eines Auftrags
//   npm run -s ki:bruecke -- dienst                                                  Dienst (startet launchd)
//   npm run -s ki:bruecke -- pruefen                                                 laeuft der Dienst?
//
// Optionen: --modell sonnet|opus|haiku  --aufwand low|medium|high|xhigh  --bis <sek>  --hintergrund
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir, schreibStatus } from '../operations/lib/routinen.mjs';
import { auftragsOrdner, ergebnisPfad, gueltigeId, lesen, liste, STATUS_AKTIV, verwaisteMarkieren } from './ki-auftraege.mjs';

export const MAX_BYTES = 24000;
export const MAX_TEXT = 20000;
const ARTEN = ['frage', 'umsetzen', 'review', 'abbrechen', 'status', 'deploy'];
const SCHLUESSEL = ['art', 'text', 'thema', 'pr', 'faden', 'weiter', 'modell', 'aufwand', 'auftrag', 'tiefe', 'commit', 'freigabe', 'nur'];
const MODELLE = ['sonnet', 'opus', 'haiku'];
const AUFWAND = ['low', 'medium', 'high', 'xhigh'];
const NAME = /^[a-z0-9][a-z0-9-]{1,40}$/;

export function warteschlange(env = process.env, uid = process.getuid()) {
  return env.TP_KI_BRUECKE_DIR || `/tmp/tp-ki-bruecke-${uid}`;
}

/** Legt den Ordner an (0700) und prueft Besitzer und Modus - sonst Abbruch statt stilles Weiterlaufen. */
export function warteschlangeSichern(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) throw new Error(`${dir} muss ein privater Ordner des eigenen Benutzers sein (Modus 0700).`);
  return dir;
}

/** Strenges Schema: unbekannte Felder, falsche Typen und Zeichen werden abgewiesen. */
export function pruefeAuftrag(roh) {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) throw new Error('Auftrag muss ein JSON-Objekt sein.');
  for (const k of Object.keys(roh)) if (!SCHLUESSEL.includes(k)) throw new Error(`Unbekanntes Feld "${k}".`);
  const a = roh;
  if (!ARTEN.includes(a.art)) throw new Error(`art muss ${ARTEN.join(' | ')} sein.`);
  const text = (pflicht) => {
    if (a.text === undefined || a.text === '') { if (pflicht) throw new Error('text fehlt.'); return; }
    if (typeof a.text !== 'string' || a.text.length > MAX_TEXT || /\u0000/.test(a.text)) throw new Error(`text muss eine Zeichenkette bis ${MAX_TEXT} Zeichen sein.`);
  };
  if (a.modell !== undefined && !MODELLE.includes(a.modell)) throw new Error(`modell muss ${MODELLE.join(' | ')} sein.`);
  if (a.aufwand !== undefined && !AUFWAND.includes(a.aufwand)) throw new Error(`aufwand muss ${AUFWAND.join(' | ')} sein.`);
  if (a.faden !== undefined && !NAME.test(a.faden)) throw new Error('faden: Kleinbuchstaben, Ziffern und - (2 bis 41 Zeichen).');
  if (a.tiefe !== undefined && !(Number.isInteger(a.tiefe) && a.tiefe >= 0 && a.tiefe <= 5)) throw new Error('tiefe muss eine Zahl von 0 bis 5 sein.');
  if (a.weiter !== undefined && typeof a.weiter !== 'boolean') throw new Error('weiter muss true oder false sein.');
  if (a.art === 'frage') text(true);
  if (a.art === 'umsetzen') { text(true); if (!NAME.test(a.thema ?? '')) throw new Error('thema: Kleinbuchstaben, Ziffern und - (2 bis 41 Zeichen).'); }
  if (a.art === 'review') { text(false); if (!Number.isInteger(a.pr) || a.pr <= 0) throw new Error('pr muss eine PR-Nummer sein.'); }
  if (a.art === 'deploy') {
    if (!/^[0-9a-f]{7,40}$/.test(a.commit ?? '')) throw new Error('commit muss die SHA (7 bis 40 Hex-Zeichen) des freigegebenen origin/main sein.');
    if (typeof a.freigabe !== 'string' || a.freigabe.trim().length < 10 || a.freigabe.length > 300 || /[\u0000-\u001f]/.test(a.freigabe)) throw new Error('freigabe: die woertliche Freigabe des Inhabers, 10 bis 300 Zeichen, eine Zeile.');
    if (a.nur !== undefined && !['pruefen', 'preview', 'live'].includes(a.nur)) throw new Error('nur muss pruefen, preview oder live sein.');
    if (a.text !== undefined || a.thema !== undefined || a.pr !== undefined || a.faden !== undefined || a.modell !== undefined) throw new Error('deploy nimmt nur commit, freigabe und nur.');
  }
  if (a.art === 'abbrechen' || a.art === 'status') { if (!gueltigeId(a.auftrag)) throw new Error('auftrag muss eine Auftrags-ID sein.'); }
  return a;
}

/** Argumente fuer scripts/ki-austausch.mjs; der Text geht getrennt ueber stdin. */
export function argvFuer(a) {
  const opt = [];
  if (a.modell) opt.push('--modell', a.modell);
  if (a.aufwand) opt.push('--aufwand', a.aufwand);
  const ende = ['--von', 'codex'];
  if (a.art === 'frage') return [...(a.weiter ? ['weiter'] : []), 'claude', ...(a.faden ? ['--faden', a.faden] : []), ...opt, ...ende, '--hintergrund'];
  if (a.art === 'umsetzen') return ['umsetzen', a.thema, '--durch', 'claude', ...opt, ...ende, '--hintergrund'];
  if (a.art === 'review') return ['review', String(a.pr), '--durch', 'claude', ...opt, ...ende, '--hintergrund'];
  return [a.art, a.auftrag];
}

function schreibeAtomar(datei, inhalt) {
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const log = (...t) => console.log(new Date().toISOString().slice(0, 19) + 'Z', ...t);

// ---- Dienst ----

function repoWurzel() {
  return path.dirname(fileURLToPath(import.meta.url)).replace(/\/scripts$/, '');
}

function registerOrdner(wurzel) {
  return auftragsOrdner(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: wurzel, encoding: 'utf8' }).trim());
}

/** Ein Durchlauf: neue Auftragsdateien annehmen, beendete Auftraege zurueckmelden. Reine Dateiarbeit plus ein spawn je Auftrag. */
export function durchlauf(dir, { wurzel = repoWurzel(), register = registerOrdner(wurzel), node = process.execPath, skript = path.join(wurzel, 'scripts', 'ki-austausch.mjs') } = {}) {
  warteschlangeSichern(dir); // macOS raeumt /tmp nach einigen Tagen auf; ohne Ordner nahm der Dienst bis zum Absturz nichts an (26. und 31.12.2026)
  for (const f of fs.readdirSync(dir).filter((n) => /^[a-z0-9_-]{1,60}\.auftrag$/.test(n))) {
    const job = f.slice(0, -'.auftrag'.length);
    const pfad = path.join(dir, f);
    const st = fs.lstatSync(pfad);
    if (!st.isFile() || st.uid !== process.getuid() || st.size > MAX_BYTES) {
      log(`${job}: abgewiesen (keine eigene, regulaere Datei bis ${MAX_BYTES} Byte)`);
      try { fs.rmSync(pfad); } catch { /* weg */ }
      continue;
    }
    const antwort = path.join(dir, `${job}.antwort.json`);
    const angenommen = path.join(dir, `${job}.angenommen.json`);
    if (fs.existsSync(angenommen) || fs.existsSync(antwort)) { fs.rmSync(pfad); continue; } // gleiche Job-ID zweimal: nie doppelt ausfuehren
    let a;
    try { a = pruefeAuftrag(JSON.parse(fs.readFileSync(pfad, 'utf8'))); } catch (e) {
      schreibeAtomar(antwort, { job, status: 'abgelehnt', exit: 1, text: `Auftrag abgelehnt: ${e.message}` });
      fs.rmSync(pfad);
      log(`${job}: abgelehnt (${e.message})`);
      continue;
    }
    fs.renameSync(pfad, angenommen);
    if (a.art === 'deploy') { deployStarten(dir, job, a, wurzel, node); continue; }
    const r = spawnSync(node, [skript, ...argvFuer(a)], { cwd: wurzel, input: a.text ?? '', encoding: 'utf8', timeout: 120000, env: { ...process.env, TP_KI_TIEFE: String(a.tiefe ?? 0), TP_KI_JOB: job } });
    const out = (r.stdout || '').trim();
    const id = out.split('\n').filter((z) => gueltigeId(z.trim())).at(-1)?.trim();
    if (a.art === 'abbrechen' || a.art === 'status') {
      schreibeAtomar(antwort, { job, status: r.status === 0 ? 'fertig' : 'fehler', exit: r.status ?? 1, text: out || (r.stderr || '').trim() });
    } else if (id && (r.status === 0 || r.error)) { // auch nach Zeitlimit des Starters: der Hintergrundauftrag kann schon laufen
      schreibeAtomar(path.join(dir, `${job}.zustand.json`), { job, auftrag: id, art: a.art, angenommen: new Date().toISOString() });
      log(`${job}: angenommen als ${id} (${a.art})`);
    } else {
      schreibeAtomar(antwort, { job, status: r.status === 3 ? 'kontingent' : 'abgelehnt', exit: r.status ?? 1, text: `${out}\n${(r.stderr || '').trim()}`.trim() });
      log(`${job}: nicht gestartet (Exit ${r.status}): ${(r.stderr || '').trim().split('\n')[0]}`);
    }
  }
  verwaisteAnnahmen(dir, register);
  rueckmelden(dir, register);
}

/** Deploy: eigener, vom Dienst geloester Prozess (laeuft Minuten); er schreibt die Antwort selbst. Nur feste Argumente, die Freigabe reist in der Umgebung. */
function deployStarten(dir, job, a, wurzel, node) {
  const argv = [path.join(wurzel, 'scripts', 'deploy-bruecke.mjs'), '--commit', a.commit, '--job', job, '--dir', dir, ...(a.nur ? ['--nur', a.nur] : [])];
  const logDatei = fs.openSync(path.join(dir, `${job}.log`), 'a', 0o600);
  const kind = spawn(node, argv, { cwd: wurzel, detached: true, stdio: ['ignore', logDatei, logDatei], env: { ...process.env, TP_DEPLOY_FREIGABE: a.freigabe, TP_KI_JOB: job } });
  kind.unref();
  fs.closeSync(logDatei);
  schreibeAtomar(path.join(dir, `${job}.zustand.json`), { job, art: 'deploy', pid: kind.pid, commit: a.commit, nur: a.nur ?? null, angenommen: new Date().toISOString() });
  log(`${job}: Deploy gestartet (Prozess ${kind.pid}, Commit ${a.commit}${a.nur ? `, nur ${a.nur}` : ''})`);
}

/** Dienst starb zwischen Annahme und Start: ohne Zuordnung antworten statt ewig zu warten (neue Job-ID senden). */
export function verwaisteAnnahmen(dir, register, jetzt = Date.now()) {
  for (const f of fs.readdirSync(dir).filter((n) => /\.angenommen\.json$/.test(n))) {
    const job = f.replace(/\.angenommen\.json$/, '');
    if (fs.existsSync(path.join(dir, `${job}.zustand.json`)) || fs.existsSync(path.join(dir, `${job}.antwort.json`))) continue;
    if (jetzt - fs.lstatSync(path.join(dir, f)).mtimeMs < 150000) continue; // Startzeitlimit 120 s
    // Der Auftrag im Register traegt die Job-ID (TP_KI_JOB): lief er schon an, wird die Zuordnung wiederhergestellt
    const x = liste(register).find((e) => e.job === job);
    if (x) { schreibeAtomar(path.join(dir, `${job}.zustand.json`), { job, auftrag: x.id, art: x.art, angenommen: new Date().toISOString(), wiederhergestellt: true }); log(`${job}: Zuordnung zu ${x.id} wiederhergestellt`); continue; }
    schreibeAtomar(path.join(dir, `${job}.antwort.json`), { job, status: 'unterbrochen', exit: 1, text: 'Der Dienst wurde beendet, bevor der Auftrag gestartet war. Bitte mit neuer Job-ID erneut senden.' });
    log(`${job}: unterbrochen (angenommen, aber nie gestartet)`);
  }
}

/** Beendete Auftraege -> <job>.antwort.json mit Ergebnistext (der Aufrufer wartet auf diese Datei). */
export function rueckmelden(dir, register) {
  verwaisteMarkieren(register); // Prozess weg (Neustart, Absturz): Auftrag gilt als unterbrochen, der Aufrufer wartet nicht ewig
  for (const f of fs.readdirSync(dir).filter((n) => /\.zustand\.json$/.test(n))) {
    const job = f.replace(/\.zustand\.json$/, '');
    if (fs.existsSync(path.join(dir, `${job}.antwort.json`))) continue;
    let z;
    try { z = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    if (z.art === 'deploy') { // Deploy-Prozess weg ohne Antwort (Dienst beendet, Mac neu gestartet): nie ewig warten lassen
      let lebt = true; try { process.kill(z.pid, 0); } catch { lebt = false; }
      const zuAlt = Date.now() - Date.parse(z.angenommen ?? '') > 150 * 60000; // laenger als jeder Deploy dauern darf: die PID gehoert evtl. einem fremden Prozess (Neustart des Macs)
      if (!lebt || zuAlt) {
        schreibeAtomar(path.join(dir, `${job}.antwort.json`), { job, art: 'deploy', status: 'unterbrochen', exit: 1, text: 'Der Deploy-Prozess ist ohne Ergebnis beendet (Dienst oder Mac neu gestartet). Stand pruefen: npm run -s deploy:frei und npm run workflow:doctor im Deploy-Worktree; ein offenes Deploy-Fenster loescht sich nach 60 Minuten. Danach neu senden.' });
        log(`${job}: Deploy unterbrochen (Prozess ${z.pid} weg)`);
      }
      continue;
    }
    const x = lesen(register, z.auftrag);
    if (!x || STATUS_AKTIV.includes(x.status)) continue;
    const datei = x.ergebnisDatei && fs.existsSync(x.ergebnisDatei) ? x.ergebnisDatei : ergebnisPfad(register, x.id);
    const text = fs.existsSync(datei) ? fs.readFileSync(datei, 'utf8') : (x.fehler || '(kein Ergebnis abgelegt)');
    schreibeAtomar(path.join(dir, `${job}.antwort.json`), {
      job, auftrag: x.id, status: x.status, exit: x.status === 'fertig' ? (Number(x.exit) || 0) : x.status === 'kontingent' ? 3 : 1, kopie: x.kopie ?? null, branch: x.branch ?? null, text,
    });
    log(`${job}: ${x.status} (${x.id})`);
  }
}

/** Lebenszeichen des Dauerdienstes (Status `ki-bruecke` in STATUS_DATEIEN, 23.12.2026): ohne Takt sieht sonst niemand,
 * ob er haengt. Ok, solange der letzte Durchlauf ohne Fehler endete; sonst rot mit fester Art (kein freier Text). */
export const LEBENSZEICHEN_MS = 10 * 60_000;
export function lebenszeichen(letzterFehler) {
  return letzterFehler ? { ok: false, art: 'durchlauf', meldung: 'Durchlauf der Warteschlange scheitert (Protokoll ki-bruecke ansehen).' }
    : { ok: true, art: null, meldung: 'bereit' };
}

async function dienst() {
  process.umask(0o077);
  const dir = warteschlangeSichern(warteschlange());
  const wurzel = repoWurzel();
  const register = registerOrdner(wurzel);
  log(`ki-bruecke bereit: ${dir} · Repository ${wurzel}`);
  let letzterFehler = null;
  const takt = () => { try { durchlauf(dir, { wurzel, register }); letzterFehler = null; } catch (e) { letzterFehler = e; log(`Fehler im Durchlauf: ${e.message}`); } };
  takt();
  setInterval(takt, 2000);
  const melde = () => { try { schreibStatus(privatDir(), 'ki-bruecke', lebenszeichen(letzterFehler)); } catch (e) { log(`Lebenszeichen nicht geschrieben: ${e.message}`); } };
  melde();
  setInterval(melde, LEBENSZEICHEN_MS);
  // Alte Antworten nach sieben Tagen wegraeumen
  setInterval(() => {
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n);
      try { if (Date.now() - fs.lstatSync(p).mtimeMs > 7 * 86400000) fs.rmSync(p, { force: true }); } catch { /* egal */ }
    }
  }, 3600000);
}

// ---- Aufrufer ----

export function argumenteLesen(argv) {
  const o = { rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--hintergrund' || t === '--weiter') o[t.slice(2)] = true;
    else if (['--faden', '--modell', '--aufwand', '--bis', '--nur'].includes(t)) { const w = argv[++i]; if (w === undefined || w.startsWith('--')) throw new Error(`${t} braucht einen Wert`); o[t.slice(2)] = w; } // nie die naechste Option als Wert schlucken (--bis --nur preview)
    else if (t.startsWith('--')) throw new Error(`Unbekannte Option ${t}`);
    else o.rest.push(t);
  }
  return o;
}

export function auftragAusArgumenten(rest, o) {
  const [art, erstes, ...text] = rest;
  const a = { art };
  if (o.modell) a.modell = o.modell;
  if (o.aufwand) a.aufwand = o.aufwand;
  if (art === 'frage') { a.text = [erstes, ...text].filter(Boolean).join(' '); if (o.faden) a.faden = o.faden; if (o.weiter) a.weiter = true; }
  else if (art === 'umsetzen') { a.thema = erstes; a.text = text.join(' '); }
  else if (art === 'review') { a.pr = Number(erstes); if (text.length) a.text = text.join(' '); }
  else if (art === 'status' || art === 'abbrechen') a.auftrag = erstes;
  else if (art === 'deploy') { a.commit = erstes; a.freigabe = text.join(' '); if (o.nur !== undefined) a.nur = o.nur; }
  const tiefe = Number(process.env.TP_KI_TIEFE || 0); // Schleifenschutz: die Tiefe der aufrufenden KI-Sitzung reist mit
  if (tiefe > 0) a.tiefe = tiefe;
  return pruefeAuftrag(a);
}

async function senden(dir, rest, o) {
  const a = auftragAusArgumenten(rest, o);
  const job = `job-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${crypto.randomBytes(2).toString('hex')}`;
  schreibeAtomar(path.join(dir, `${job}.auftrag`), a);
  if (o.hintergrund) { console.log(job); console.error(`[Antwort spaeter: npm run -s ki:bruecke -- ergebnis ${job}]`); return; }
  await ergebnis(dir, job, Number(o.bis || (a.art === "deploy" ? 6000 : 1800)));
}

async function ergebnis(dir, job, bisSek = 0) {
  if (!/^[a-z0-9_-]{1,60}$/.test(job)) throw new Error('Ungueltige Job-ID.');
  const antwort = path.join(dir, `${job}.antwort.json`);
  const bis = Date.now() + bisSek * 1000;
  while (!fs.existsSync(antwort)) {
    if (Date.now() > bis) {
      console.log(`${job}: noch keine Antwort${fs.existsSync(path.join(dir, `${job}.zustand.json`)) ? ' (Auftrag laeuft)' : fs.existsSync(path.join(dir, `${job}.auftrag`)) ? ' (Dienst hat ihn noch nicht abgeholt - laeuft der Dienst? npm run -s ki:bruecke -- pruefen)' : ''}.`);
      process.exitCode = 2;
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  const j = JSON.parse(fs.readFileSync(antwort, 'utf8'));
  console.log(j.text);
  if (j.kopie) console.error(`\n[Kopie: ${j.kopie} (${j.branch}) · Auftrag ${j.auftrag}]`);
  process.exitCode = j.exit ?? (j.status === 'fertig' ? 0 : 1);
}

function pruefen(dir) {
  const ok = fs.existsSync(dir);
  let launchd = 'unbekannt';
  try { launchd = execFileSync('launchctl', ['print', `gui/${process.getuid()}/net.teppich-paradies.ki-bruecke`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).match(/state = (\S+)/)?.[1] ?? 'geladen'; } catch { launchd = 'nicht geladen'; }
  console.log(`Warteschlange ${dir}: ${ok ? 'da' : 'fehlt'} · launchd: ${launchd}`);
  process.exitCode = ok && launchd === 'running' ? 0 : 1;
}

async function main() {
  const [befehl, ...rest] = process.argv.slice(2);
  if (befehl === 'dienst') return dienst();
  const dir = warteschlange();
  if (befehl === 'pruefen') return pruefen(dir);
  warteschlangeSichern(dir);
  if (befehl === 'senden') return senden(dir, ...(() => { const o = argumenteLesen(rest); return [o.rest, o]; })());
  if (befehl === 'ergebnis') { const o = argumenteLesen(rest); return ergebnis(dir, o.rest[0], Number(o.bis || 0)); }
  throw new Error('Befehl: senden <frage|umsetzen|review|status|abbrechen|deploy> ... | ergebnis <job> | pruefen | dienst');
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(e.exitCode || 1); });
}

