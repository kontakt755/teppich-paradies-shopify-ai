#!/usr/bin/env node
// Deploy ueber die KI-Bruecke (Inhaber 2026-12-14): bereits nach main gemergte Theme-Aenderungen
// kontrolliert in Preview und Live bringen, ohne dass jemand Befehle abtippt oder ein Terminal offen laesst.
//
// Aufruf nur durch den Dienst `ki:bruecke` (Auftragsart `deploy`), nie frei; per Hand zum Pruefen:
//   node scripts/deploy-bruecke.mjs --commit <sha> [--nur pruefen|preview] [--job <id> --dir <ordner>]
//   (die woertliche Freigabe des Inhabers steht in der Umgebung: TP_DEPLOY_FREIGABE)
//
// Was der Dienst NICHT kann: Branches bauen, mergen, Dateien aendern, Preise oder Daten schreiben.
// Er fuehrt genau die Kette aus dem Skill `deploy` aus - in dem einen Deploy-Worktree auf `main`:
//   Stand pruefen -> deploy:frei -> workflow:doctor -> Preview -> Live -> oeffentlicher Shop.
// Jedes Gate des Workflows (Guards, QA, Preview-Evidence, Deploy-Fenster, Sperre) gilt unveraendert;
// ein Abbruch ist ein Ergebnis, kein Anlass zum Umgehen. Nach Live bleibt eine Buchung offen, die der
// Auftraggeber macht (domains/shopify/live-theme.json tauschen: PR) - der Dienst committet nichts.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHOP = 'https://www.teppich-paradies.net/';
export const ZEIT_PREVIEW = 50 * 60000;
export const ZEIT_LIVE = 50 * 60000;
export const NUR = ['pruefen', 'preview', 'live'];

/** Der Deploy-Worktree: der eine Worktree, in dem `main` ausgecheckt ist. Nie der Hauptcheckout (der steht losgeloest). */
export function deployWorktree(porcelain, hauptcheckout) {
  const bloecke = String(porcelain).split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const treffer = [];
  for (const b of bloecke) {
    const pfad = b.match(/^worktree (.+)$/m)?.[1];
    const zweig = b.match(/^branch (.+)$/m)?.[1];
    if (pfad && zweig === 'refs/heads/main' && path.resolve(pfad) !== path.resolve(hauptcheckout)) treffer.push(pfad);
  }
  if (treffer.length !== 1) throw new Error(`Genau ein Deploy-Worktree auf main erwartet, gefunden: ${treffer.length}. Anlegen: git worktree add ~/Developer/tp-deploy main`);
  return treffer[0];
}

/** doctor darf nur die Preview-Evidence offen haben (die entsteht erst durch den Preview-Lauf). */
export function doctorOk(ausgabe, exit) {
  if (exit === 0) return { ok: true, offen: [] };
  const offen = String(ausgabe).split('\n').filter((z) => /^\s*FEHLT\b/.test(z)).map((z) => z.replace(/^\s*FEHLT\s+/, '').trim());
  const nurEvidence = offen.length > 0 && offen.every((z) => /^Preview-Evidence\b/.test(z));
  return { ok: nurEvidence, offen };
}

/** Aus dem HTML der oeffentlichen Startseite: welches Theme ist gerade MAIN? */
export function shopTheme(html) {
  const m = String(html).match(/Shopify\.theme\s*=\s*(\{[^}]*\})/);
  if (!m) return null;
  try { const t = JSON.parse(m[1]); return { id: String(t.id), name: t.name, role: t.role }; } catch { return null; }
}

function standard(cmd, args, { cwd, timeout, env } = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } });
  return { exit: r.status ?? (r.error ? 124 : 1), out: `${r.stdout || ''}${r.stderr || ''}` };
}

async function standardHolen(url) {
  const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'tp-deploy-bruecke' } });
  return { status: r.status, html: await r.text() };
}

/**
 * Die Kette. `lauf(cmd, args, opts)` und `holen(url)` sind einsetzbar (Tests).
 * Gibt { status, schritte[], text, buchung? } zurueck; wirft nie - jeder Fehler wird ein Ergebnis.
 */
export async function deployKette({ wurzel, commit, nur, freigabe, lauf = standard, holen = standardHolen, log = () => {} }) {
  const schritte = [];
  const ende = (status, text, extra = {}) => ({ status, schritte, text: `${text}\n\n${schritte.map((s) => `- ${s}`).join('\n')}`.trim(), ...extra });
  const ok = (s) => { schritte.push(s); log(s); };
  try {
    if (!/^[0-9a-f]{7,40}$/.test(commit || '')) return ende('abgelehnt', 'commit fehlt oder ist keine SHA.');
    if (typeof freigabe !== 'string' || freigabe.trim().length < 10) return ende('abgelehnt', 'Ohne woertliche Freigabe des Inhabers (mindestens 10 Zeichen) wird nicht ausgerollt.');
    const git = (cwd, ...a) => lauf('git', a, { cwd, timeout: 120000 });

    // 1. Deploy-Worktree
    const liste = git(wurzel, 'worktree', 'list', '--porcelain');
    const haupt = path.resolve(git(wurzel, 'rev-parse', '--path-format=absolute', '--git-common-dir').out.trim(), '..');
    const wt = deployWorktree(liste.out, haupt);
    ok(`Deploy-Worktree: ${wt}`);

    // 2. Stand: erst nur ansehen (fetch aendert den Worktree nicht), Freigabe und Deploy-Fenster pruefen - dann erst vorspulen
    if (nur !== undefined && !NUR.includes(nur)) return ende('abgelehnt', `nur muss ${NUR.join(' | ')} sein.`);
    const f = git(wt, 'fetch', 'origin', 'main');
    if (f.exit !== 0) return ende('fehler', `git fetch fehlgeschlagen:\n${f.out.trim()}`);
    const quelle = git(wt, 'rev-parse', 'origin/main').out.trim();
    if (!quelle.startsWith(commit)) return ende('abgelehnt', `origin/main steht auf ${quelle.slice(0, 9)}, freigegeben war ${commit.slice(0, 9)}. Es kam etwas dazu oder die Freigabe ist veraltet - neu pruefen und neu senden. Der Deploy-Worktree blieb unveraendert.`);
    const frei = lauf('npm', ['run', '-s', 'deploy:frei'], { cwd: wt, timeout: 60000 });
    if (frei.exit !== 0) return ende('belegt', `Deploy-Fenster belegt - ein anderer Deploy laeuft:\n${frei.out.trim()}`);
    ok('Freigegebene SHA = origin/main, Deploy-Fenster frei');
    const p = git(wt, 'merge', '--ff-only', 'origin/main');
    if (p.exit !== 0) return ende('fehler', `main laesst sich nicht vorspulen (fremde Aenderung im Deploy-Worktree?):\n${p.out.trim()}`);
    const kopf = git(wt, 'rev-parse', 'HEAD').out.trim();
    if (kopf !== quelle) return ende('fehler', `HEAD ${kopf.slice(0, 9)} ist nach dem Vorspulen nicht origin/main ${quelle.slice(0, 9)}.`);
    ok(`Deploy-Worktree auf ${kopf.slice(0, 9)} = origin/main`);

    // 3. Preflight
    const doc = lauf('npm', ['run', '-s', 'workflow:doctor'], { cwd: wt, timeout: 600000 });
    const d = doctorOk(doc.out, doc.exit);
    if (!d.ok) return ende('fehler', `workflow:doctor meldet Blocker:\n${doc.out.trim().split('\n').slice(-25).join('\n')}`);
    ok('workflow:doctor: nur die Preview-Evidence offen (entsteht jetzt)');

    // 4. Themes aus der Quelle der Wahrheit
    const lt = JSON.parse(fs.readFileSync(path.join(wt, 'domains/shopify/live-theme.json'), 'utf8'));
    const previewId = String(lt.preview?.themeId || '');
    const liveId = String(lt.live?.themeId || '');
    if (!/^\d{8,15}$/.test(previewId) || !/^\d{8,15}$/.test(liveId) || previewId === liveId || [lt.fallback?.themeId, lt.arbeit?.themeId].map(String).includes(previewId)) {
      return ende('fehler', 'live-theme.json: Preview-ID unbrauchbar (leer, gleich Live, Fallback oder Arbeitstheme).');
    }
    ok(`Preview-Theme ${previewId}, Live-Theme ${liveId}`);
    if (nur === 'pruefen') return ende('fertig', 'Pruefung bestanden. Es wurde nichts ausgerollt.', { commit: kopf, previewId, liveId });

    // 5. Preview (bei nur=live entfaellt sie: die Preview-Evidence muss dann schon fuer genau diesen Commit da sein, das prueft der Workflow selbst)
    if (nur !== 'live') {
      const pv = lauf('node', ['workflow/cli.mjs', 'preview', '--theme-id', previewId, '--approve-preview', '--p0', '0', '--p1', '0'], { cwd: wt, timeout: ZEIT_PREVIEW });
      if (pv.exit !== 0 || !/READY FOR PREVIEW:\s*JA/.test(pv.out)) return ende('fehler', `Preview nicht bestanden (Exit ${pv.exit}):\n${pv.out.trim().split('\n').slice(-30).join('\n')}`);
      ok('Preview bestanden');
      if (nur === 'preview') return ende('fertig', `Preview steht (${previewId}). Live wurde nicht ausgefuehrt. Das Deploy-Fenster bleibt offen (hoechstens 60 Minuten, in der Zeit merged niemand nach main). Fortsetzen: senden deploy ${kopf.slice(0, 9)} "<Freigabe>" --nur live`, { commit: kopf, previewId, liveId });
    }

    // 6. Live
    const lv = lauf('node', ['workflow/cli.mjs', 'live', '--theme-id', previewId, '--approve-live', '--approval-text', 'PUBLISH LIVE', '--execute', '--p0', '0', '--p1', '0'], { cwd: wt, timeout: ZEIT_LIVE });
    if (lv.exit !== 0) {
      // Shopify kann schon veroeffentlicht haben, und erst die Nachpruefung oder der Bericht scheiterte: Stand nachsehen statt "nicht ausgefuehrt" zu behaupten
      let stand = 'Veroeffentlichungsstand unbekannt (Shop nicht lesbar)';
      let veroeffentlicht = false;
      try {
        const t = shopTheme((await holen(SHOP)).html);
        if (t) { veroeffentlicht = t.id === previewId && t.role === 'main'; stand = veroeffentlicht ? `Das neue Theme ${previewId} ist trotzdem schon MAIN` : `Der Shop zeigt weiter Theme ${t.id} (${t.role})`; }
      } catch { /* stand bleibt unbekannt */ }
      return ende('fehler', `Live meldete Fehler (Exit ${lv.exit}). ${stand}.${veroeffentlicht ? ` Buchung trotzdem noetig: live.themeId = ${previewId}, preview.themeId = ${liveId} in live-theme.json.` : ''}\n${lv.out.trim().split('\n').slice(-30).join('\n')}`, { commit: kopf, previewId, liveId, veroeffentlicht });
    }
    ok('Live ausgefuehrt');

    // 7. Oeffentlicher Shop ohne Preview-Parameter
    const h = await holen(SHOP);
    const t = shopTheme(h.html);
    if (h.status !== 200 || !t || t.id !== previewId || t.role !== 'main') {
      return ende('fehler', `Shop nach Live nicht wie erwartet: HTTP ${h.status}, Theme ${t ? `${t.id} (${t.role})` : 'nicht lesbar'}, erwartet ${previewId} als main.`, { commit: kopf, previewId, liveId });
    }
    ok(`Oeffentlicher Shop: HTTP 200, Theme ${t.id} ist main`);
    const buchung = `domains/shopify/live-theme.json: live.themeId = ${previewId}, preview.themeId = ${liveId} (Namen und verifiedAt aus der Admin API), danach npm run theme:guard und PR.`;
    return ende('fertig', `Live. ${buchung}`, { commit: kopf, live: previewId, preview: liveId, buchung, freigabe: freigabe.trim().slice(0, 300) });
  } catch (e) {
    return ende('fehler', `Unerwarteter Fehler: ${e.message}`);
  }
}

/**
 * Sperrdatei nehmen: wx ist atomar; eine verwaiste Sperre (Prozess tot) wird durch Wegrenamen uebernommen.
 * Hat ein Zweiter die Sperre zwischenzeitlich schon uebernommen (Inhalt anders als gelesen), wird sie zurueckgelegt und der Zugriff abgewiesen.
 * Zweite Schicht dahinter: die Sperre des Workflows (.workflow/lock.json, WORKTREE_BUSY).
 */
export function sperreNehmen(datei, job, { pid = process.pid, zwischen = () => {} } = {}) {
  const inhalt = `${pid} ${job}\n`;
  for (let versuch = 0; versuch < 3; versuch++) {
    try { fs.writeFileSync(datei, inhalt, { flag: 'wx', mode: 0o600 }); return { ok: true }; } catch { /* belegt oder verwaist */ }
    let alt;
    try { alt = fs.readFileSync(datei, 'utf8'); } catch { continue; } // inzwischen frei: neuer Versuch
    const halter = Number(alt.split(' ')[0]);
    let lebt = false; try { process.kill(halter, 0); lebt = true; } catch { /* weg */ }
    if (lebt) return { ok: false, halter };
    zwischen();
    const weg = `${datei}.alt.${pid}.${versuch}`;
    try { fs.renameSync(datei, weg); } catch { continue; } // jemand war schneller
    let gelesen = ''; try { gelesen = fs.readFileSync(weg, 'utf8'); } catch { /* weg */ }
    if (gelesen !== alt) { // eine fremde, frische Sperre erwischt: zurueck damit
      try { fs.linkSync(weg, datei); } catch { /* der Besitzer hat schon neu geschrieben */ }
      try { fs.rmSync(weg, { force: true }); } catch { /* egal */ }
      return { ok: false, halter: Number(gelesen.split(' ')[0]) || 0 };
    }
    try { fs.rmSync(weg, { force: true }); } catch { /* egal */ }
  }
  return { ok: false, halter: 0 };
}

// ---- Aufruf ----

function argumente(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!['--commit', '--nur', '--job', '--dir'].includes(k) || argv[i + 1] === undefined) throw new Error(`Unbekannte Option ${k}`);
    o[k.slice(2)] = argv[i + 1];
  }
  return o;
}

async function main() {
  const o = argumente(process.argv.slice(2));
  const wurzel = path.dirname(fileURLToPath(import.meta.url)).replace(/\/scripts$/, '');
  if (o.nur !== undefined && !NUR.includes(o.nur)) throw new Error(`--nur: ${NUR.join(' | ')}`);
  const sperre = o.dir ? path.join(o.dir, 'deploy.sperre') : null;
  if (sperre) {
    const n = sperreNehmen(sperre, o.job);
    if (!n.ok) { antworten(o, { status: 'belegt', text: `Ein anderer Deploy-Auftrag laeuft (Prozess ${n.halter || 'unbekannt'}).` }); return; }
  }
  const ende = () => { try { if (sperre && fs.readFileSync(sperre, 'utf8').startsWith(`${process.pid} `)) fs.rmSync(sperre, { force: true }); } catch { /* egal */ } };
  process.on('SIGTERM', () => { antworten(o, { status: 'unterbrochen', text: 'Dienst oder Mac wurde beendet, bevor der Deploy fertig war. Stand pruefen (workflow:doctor, deploy:frei); ein offenes Deploy-Fenster loescht sich nach 60 Minuten.' }); ende(); process.exit(143); });
  const r = await deployKette({ wurzel, commit: o.commit, nur: o.nur, freigabe: process.env.TP_DEPLOY_FREIGABE, log: (z) => console.log(new Date().toISOString().slice(0, 19) + 'Z', z) });
  antworten(o, r);
  ende();
  console.log(r.text);
  process.exitCode = r.status === 'fertig' ? 0 : 1;
}

function antworten(o, r) {
  if (!o.dir || !o.job) return;
  const datei = path.join(o.dir, `${o.job}.antwort.json`);
  if (fs.existsSync(datei)) return;
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ job: o.job, art: 'deploy', exit: r.status === 'fertig' ? 0 : 1, ...r }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
