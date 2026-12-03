#!/usr/bin/env node
// Auftragsstand: der Arbeitsstand eines laufenden Auftrags, der eine
// Kompaktierung, einen Neustart und einen Sitzungswechsel ueberlebt.
//
// Warum (Audit 2026-12-03): 45 % der Sitzungen endeten mit "Offen: ...", und
// nach einer Kompaktierung kam nur der allgemeine Kurzbrief zurueck. Was der
// Auftrag war, was schon erledigt ist, was als Naechstes kommt und welche
// Freigaben der Benutzer schon erteilt hat, stand nur im Chatverlauf.
// `npm run -s handoff` half nur, wenn jemand den Text von Hand ergaenzte und in
// eine neue Sitzung kopierte.
//
//   npm run -s auftrag -- setzen --ziel "..." --naechstes "..."     anlegen oder aktualisieren
//       [--erledigt "..."] [--freigabe "..."] [--offen "..."] [--pr 123]
//   npm run -s auftrag                     Stand dieser Sitzung zeigen
//   npm run -s auftrag -- zeigen --kurz    fuer den Sitzungsstart (still, wenn es nichts gibt)
//   npm run -s auftrag -- liste            alle laufenden Staende (zum Uebernehmen)
//   npm run -s auftrag -- uebernehmen <id> fremden Stand in diese Sitzung holen
//   npm run -s auftrag -- fertig           abschliessen
//
// --erledigt und --freigabe haengen an (mehrfach erlaubt), die anderen Felder
// ersetzen. Die Dateien liegen im gemeinsamen .git-Ordner (lokal, nicht
// versioniert, fuer alle Arbeitskopien gleich): <git-common-dir>/auftragsstand/.
// Keine Zugangsdaten, keine Kundendaten, keine echten Lieferantennamen eintragen.
//
// Zuordnung: zuerst die Sitzungskennung der App (CLAUDE_CODE_HOST_SESSION_ID),
// sonst Arbeitskopie + Branch. Eine neue Sitzung in derselben Arbeitskopie
// findet den Stand deshalb auch ohne `uebernehmen`.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERFALL_TAGE = 14;
const LISTEN = ['erledigt', 'freigabe'];
const FELDER = ['ziel', 'naechstes', 'offen', 'pr'];

export function argumente(argv) {
  const a = { befehl: null, wert: null, felder: {}, listen: {}, kurz: false };
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === '--kurz') a.kurz = true;
    else if (t.startsWith('--')) {
      const name = t.slice(2);
      const wert = argv[i + 1];
      if (wert === undefined || wert.startsWith('--')) throw new Error(`${t} braucht einen Wert`);
      i += 1;
      if (LISTEN.includes(name)) (a.listen[name] ||= []).push(wert);
      else if (FELDER.includes(name)) a.felder[name] = wert;
      else throw new Error(`Unbekannte Option ${t}`);
    } else if (!a.befehl) a.befehl = t;
    else if (!a.wert) a.wert = t;
    else throw new Error(`Ueberzaehliges Argument ${t}`);
  }
  a.befehl ||= 'zeigen';
  return a;
}

export function kennung({ env = process.env, kopie, branch }) {
  const sitzung = env.CLAUDE_CODE_HOST_SESSION_ID;
  if (sitzung && /^[\w-]{6,80}$/.test(sitzung)) return sitzung;
  return `kopie-${crypto.createHash('sha1').update(`${kopie}\n${branch}`).digest('hex').slice(0, 12)}`;
}

export function ordner(gitCommonDir) {
  return path.join(gitCommonDir, 'auftragsstand');
}

function lies(datei) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { return null; }
}

function schreibe(datei, stand) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(stand, null, 2)}\n`);
  fs.renameSync(tmp, datei);
}

export function frisch(stand, jetzt = Date.now()) {
  const t = Date.parse(stand?.aktualisiert || '');
  return Number.isFinite(t) && jetzt - t < VERFALL_TAGE * 24 * 3600 * 1000;
}

export function alle(dir, jetzt = Date.now()) {
  let namen = [];
  try { namen = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return []; }
  return namen.map((n) => lies(path.join(dir, n)))
    .filter((s) => s && s.status === 'laeuft' && frisch(s, jetzt))
    .sort((x, y) => String(y.aktualisiert).localeCompare(String(x.aktualisiert)));
}

// Der Stand fuer diese Sitzung: der eigene, sonst der juengste laufende aus
// derselben Arbeitskopie (neue Sitzung im selben Worktree). Im Hauptcheckout
// gilt das zweite nicht - dort arbeiten viele Sitzungen nebeneinander.
export function finde({ dir, id, kopie, hauptcheckout, jetzt = Date.now() }) {
  const eigener = lies(path.join(dir, `${id}.json`));
  if (eigener && eigener.status === 'laeuft' && frisch(eigener, jetzt)) return { stand: eigener, eigener: true };
  if (hauptcheckout) return { stand: null, eigener: false };
  const nachbar = alle(dir, jetzt).find((s) => s.kopie === kopie);
  return { stand: nachbar || null, eigener: false };
}

export function setze(alt, { felder, listen }, kontext, jetzt = new Date()) {
  const stand = alt && alt.status === 'laeuft'
    ? { ...alt }
    : { id: kontext.id, status: 'laeuft', angelegt: jetzt.toISOString(), erledigt: [], freigabe: [] };
  for (const f of FELDER) if (felder[f] !== undefined) stand[f] = felder[f];
  for (const l of LISTEN) {
    const neu = (listen[l] || []).filter((e) => !(stand[l] || []).includes(e));
    stand[l] = [...(stand[l] || []), ...neu];
  }
  if (!stand.ziel) throw new Error('Ein neuer Auftragsstand braucht --ziel.');
  Object.assign(stand, { id: kontext.id, kopie: kontext.kopie, branch: kontext.branch, aktualisiert: jetzt.toISOString() });
  return stand;
}

export function text(stand, { kurz = false, fremd = false } = {}) {
  const z = [];
  const kopf = fremd ? 'Laufender Auftrag in dieser Arbeitskopie (aus einer frueheren Sitzung)' : 'Laufender Auftrag dieser Sitzung';
  z.push(`${kopf} - Stand ${String(stand.aktualisiert).slice(0, 16).replace('T', ' ')} UTC:`);
  z.push(`Ziel: ${stand.ziel}`);
  const erledigt = stand.erledigt || [];
  const zeige = kurz ? erledigt.slice(-5) : erledigt;
  if (erledigt.length) {
    z.push(`Erledigt (${erledigt.length}):${kurz && erledigt.length > zeige.length ? ` ... die letzten ${zeige.length}` : ''}`);
    for (const e of zeige) z.push(`  - ${e}`);
  }
  z.push(`Als Naechstes: ${stand.naechstes || '(nicht eingetragen)'}`);
  if ((stand.freigabe || []).length) {
    z.push('Vom Benutzer fuer diesen Auftrag schon freigegeben (nicht noch einmal fragen):');
    for (const f of stand.freigabe) z.push(`  - ${f}`);
  }
  if (stand.offen) z.push(`Offene Entscheidungen: ${stand.offen}`);
  if (stand.pr) z.push(`PR: #${stand.pr}`);
  if (!kurz) z.push(`Arbeitskopie: ${stand.kopie} (Branch ${stand.branch})`);
  if (kurz) z.push('Weiterarbeiten statt neu fragen. Nach jeder Phase: npm run -s auftrag -- setzen --erledigt "..." --naechstes "..."; am Ende: npm run -s auftrag -- fertig');
  return z.join('\n');
}

export function lauf(argv, { env = process.env, cwd = process.cwd(), out = console.log, jetzt = new Date() } = {}) {
  const a = argumente(argv);
  const g = (...x) => {
    try { return execFileSync('git', x, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
  };
  const kopie = g('rev-parse', '--show-toplevel');
  const gemeinsam = g('rev-parse', '--path-format=absolute', '--git-common-dir');
  if (!kopie || !gemeinsam) {
    if (a.kurz) return 0;
    throw new Error('Kein Git-Repository.');
  }
  const branch = g('rev-parse', '--abbrev-ref', 'HEAD') || '?';
  const hauptcheckout = path.resolve(gemeinsam, '..') === path.resolve(kopie);
  const dir = ordner(gemeinsam);
  const id = kennung({ env, kopie, branch });
  const datei = path.join(dir, `${id}.json`);
  const t = jetzt.getTime();

  if (a.befehl === 'setzen') {
    const { stand: alt } = finde({ dir, id, kopie, hauptcheckout, jetzt: t });
    const stand = setze(alt, a, { id, kopie, branch }, jetzt);
    schreibe(datei, stand);
    // Fortsetzung unter neuer Sitzungskennung: den Vorgaenger abgeben, sonst
    // taucht er nach `fertig` wieder als laufender Auftrag samt alten Freigaben auf.
    if (alt && alt.id && alt.id !== id && /^[\w-]+$/.test(alt.id)) {
      schreibe(path.join(dir, `${alt.id}.json`), { ...alt, status: 'uebergeben', uebergebenAn: id, aktualisiert: jetzt.toISOString() });
    }
    out(`Auftragsstand gespeichert (${(stand.erledigt || []).length} erledigt; als Naechstes: ${stand.naechstes || '-'}).`);
    return 0;
  }
  if (a.befehl === 'zeigen') {
    const { stand, eigener } = finde({ dir, id, kopie, hauptcheckout, jetzt: t });
    if (stand) { out(text(stand, { kurz: a.kurz, fremd: !eigener })); return 0; }
    if (a.kurz) {
      // Im Hauptcheckout nur ein Hinweis, wenn kuerzlich etwas lief - dort
      // gehoert ein fremder Stand nicht ungefragt in den Kontext.
      const juengst = alle(dir, t).filter((s) => t - Date.parse(s.aktualisiert) < 48 * 3600 * 1000);
      if (hauptcheckout && juengst.length) out(`${juengst.length} laufende Auftragsstaende aus anderen Sitzungen (nur bei Fortsetzung: npm run -s auftrag -- liste).`);
      return 0;
    }
    out('Kein laufender Auftragsstand fuer diese Sitzung. Anlegen: npm run -s auftrag -- setzen --ziel "..." --naechstes "..."');
    return 0;
  }
  if (a.befehl === 'liste') {
    const l = alle(dir, t);
    if (!l.length) { out('Keine laufenden Auftragsstaende.'); return 0; }
    for (const s of l) out(`${s.id}  ${String(s.aktualisiert).slice(0, 16).replace('T', ' ')}  ${s.branch}  ${s.ziel}${s.naechstes ? `  -> ${s.naechstes}` : ''}`);
    return 0;
  }
  if (a.befehl === 'uebernehmen') {
    if (!a.wert || !/^[\w-]+$/.test(a.wert)) throw new Error('uebernehmen braucht die id aus `liste`.');
    const quelle = path.join(dir, `${a.wert}.json`);
    const fremd = lies(quelle);
    if (!fremd) throw new Error(`Kein Auftragsstand ${a.wert}.`);
    if (a.wert !== id) {
      // Ziel-Arbeitskopie und -Branch eintragen: sonst findet eine neue Sitzung
      // hier nichts, und die Quell-Arbeitskopie zeigt den Auftrag weiter an.
      schreibe(datei, { ...fremd, id, kopie, branch, status: 'laeuft', uebernommenVon: a.wert, aktualisiert: jetzt.toISOString() });
      schreibe(quelle, { ...fremd, status: 'uebergeben', uebergebenAn: id, aktualisiert: jetzt.toISOString() });
    } else {
      // Dieselbe Sitzung, andere Arbeitskopie: der Stand zieht mit um.
      schreibe(datei, { ...fremd, kopie, branch, status: 'laeuft', aktualisiert: jetzt.toISOString() });
    }
    out(text(lies(datei)));
    return 0;
  }
  if (a.befehl === 'fertig') {
    const { stand } = finde({ dir, id, kopie, hauptcheckout, jetzt: t });
    if (!stand) { out('Kein laufender Auftragsstand.'); return 0; }
    schreibe(path.join(dir, `${stand.id}.json`), { ...stand, status: 'fertig', aktualisiert: jetzt.toISOString() });
    out('Auftragsstand abgeschlossen.');
    return 0;
  }
  throw new Error(`Unbekannter Befehl ${a.befehl}. Erlaubt: setzen, zeigen, liste, uebernehmen, fertig.`);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exit(lauf(process.argv.slice(2))); } catch (e) { console.error(e.message); process.exit(1); }
}
