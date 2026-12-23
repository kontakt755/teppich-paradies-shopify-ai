#!/usr/bin/env node
// Deploy ueber die KI-Bruecke (Inhaber 2026-12-14): bereits nach main gemergte Theme-Aenderungen
// kontrolliert in Preview und Live bringen, ohne dass jemand Befehle abtippt oder ein Terminal offen laesst.
//
// Aufruf nur durch den Dienst `ki:bruecke` (Auftragsart `deploy`), nie frei; per Hand zum Pruefen:
//   node scripts/deploy-bruecke.mjs --commit <sha> [--nur pruefen|preview|live] [--job <id> --dir <ordner>]
//   (die woertliche Freigabe des Inhabers steht in der Umgebung: TP_DEPLOY_FREIGABE)
//
// Was der Dienst NICHT kann: Branches bauen, mergen, Dateien aendern, Preise oder Daten schreiben.
// Er fuehrt genau die Kette aus dem Skill `deploy` aus - in dem einen Deploy-Worktree auf `main`:
//   Stand pruefen -> deploy:frei -> workflow:doctor -> Preview -> Live -> oeffentlicher Shop.
// Jedes Gate des Workflows (Guards, QA, Preview-Evidence, Deploy-Fenster, Sperre) gilt unveraendert;
// ein Abbruch ist ein Ergebnis, kein Anlass zum Umgehen. Nach Live bleibt eine Buchung offen, die der
// Auftraggeber macht (domains/shopify/live-theme.json tauschen: PR) - der Dienst committet nichts.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHOP = 'https://www.teppich-paradies.net/';
export const ZEIT_PREVIEW = 50 * 60000;
export const ZEIT_LIVE = 50 * 60000;
export const NUR = ['pruefen', 'preview', 'live'];
/** Laengste denkbare Laufzeit eines Deploy-Auftrags: danach gilt eine Sperre als verwaist, auch wenn die PID inzwischen einem fremden Prozess gehoert (Neustart des Macs). */
export const MAX_LAUFZEIT_MS = 150 * 60000;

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

/** deploy:frei meldet das offene Preview-Fenster fuer genau diesen Commit (ohne laufende Workflow-Sperre) - die Fortsetzung mit --nur live. */
export function eigenesPreviewFenster(ausgabe, quelle) {
  const t = String(ausgabe);
  if (/laeuft/.test(t.split(' in ')[0])) return false; // eine Workflow-Sperre ist aktiv: ein Deploy laeuft wirklich
  const m = t.match(/Deploy-Fenster offen seit \S+ \(Preview fuer ([0-9a-f]{7,40}), Live steht noch aus\)/);
  return !!m && String(quelle).startsWith(m[1]);
}

/** Aus dem HTML der oeffentlichen Startseite: welches Theme ist gerade MAIN? */
export function shopTheme(html) {
  const m = String(html).match(/Shopify\.theme\s*=\s*(\{[^}]*\})/);
  if (!m) return null;
  try { const t = JSON.parse(m[1]); return { id: String(t.id), name: t.name, role: t.role }; } catch { return null; }
}

/** Das gerade laufende Kind (der Workflow-Schritt); der SIGTERM-Handler beendet es, damit die Kette nicht weiterlaeuft. */
export const aktuell = { kind: null };

/**
 * Signal an die ganze Prozessgruppe des Kindes: `standard` startet jeden Schritt als eigene Gruppe (detached), damit auch
 * Enkel (npm -> node -> Shopify-CLI) mitgehen und nicht verwaist weiter veroeffentlichen. Ohne eigene Gruppe (oder wenn
 * sie schon weg ist) trifft es nur das Kind selbst.
 */
export function gruppeSenden(kind, signal) {
  if (kind.pid) { try { process.kill(-kind.pid, signal); return; } catch { /* keine eigene Gruppe: unten das Kind */ } }
  try { kind.kill(signal); } catch { /* weg */ }
}

/** Kind (samt Gruppe) beenden und auf sein Ende warten (SIGTERM, nach wartMs SIGKILL); es kann seinen Schritt erst zu Ende fuehren wollen. */
export async function beendeKind(kind, wartMs = 10000) {
  if (!kind) return;
  if (kind.exitCode !== null || kind.signalCode) { gruppeSenden(kind, 'SIGKILL'); return; } // das Kind ist zu, ein Enkel in seiner Gruppe kann aber weiterlaufen
  const zu = new Promise((r) => kind.once('close', r));
  gruppeSenden(kind, 'SIGTERM');
  const zeit = new Promise((r) => { const t = setTimeout(r, wartMs); t.unref?.(); });
  await Promise.race([zu, zeit]);
  if (kind.exitCode === null && !kind.signalCode) { gruppeSenden(kind, 'SIGKILL'); await Promise.race([zu, new Promise((r) => setTimeout(r, 2000))]); }
  else gruppeSenden(kind, 'SIGKILL'); // das Kind ist zu, aber ein Enkel kann in der Gruppe noch haengen (Gruppe weg = ESRCH, egal)
}

/** Asynchron (spawn), nie spawnSync: sonst ist die Event-Loop blockiert und ein SIGTERM wuerde erst nach dem Schritt wirken. */
export function standard(cmd, args, { cwd, timeout, env } = {}) {
  return new Promise((resolve) => {
    let out = '';
    const sammeln = (d) => { out += d; if (out.length > 8e6) out = out.slice(-4e6); };
    let k;
    try { k = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true }); } catch (e) { resolve({ exit: 1, out: String(e.message) }); return; }
    aktuell.kind = k;
    k.stdout.on('data', sammeln); k.stderr.on('data', sammeln);
    let zeit = false;
    let tk = null;
    const t = setTimeout(() => { zeit = true; gruppeSenden(k, 'SIGTERM'); tk = setTimeout(() => gruppeSenden(k, 'SIGKILL'), 10000); }, timeout);
    const weg = () => { clearTimeout(t); clearTimeout(tk); };
    k.on('error', (e) => { weg(); resolve({ exit: 1, out: `${out}${e.message}` }); });
    // Das Kind ist zu: was in seiner Gruppe noch haengt (Enkel, der SIGTERM ignoriert oder die Pipes offen haelt) endet sofort, sonst liefe es verwaist weiter und die Sperre fiele zu frueh
    k.on('exit', () => gruppeSenden(k, 'SIGKILL'));
    k.on('close', (code, signal) => { weg(); aktuell.kind = null; resolve({ exit: zeit ? 124 : (code ?? (signal ? 143 : 1)), out }); });
  });
}

async function standardHolen(url) {
  const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'tp-deploy-bruecke' } });
  return { status: r.status, html: await r.text() };
}

/**
 * Die Kette. `lauf(cmd, args, opts)` und `holen(url)` sind einsetzbar (Tests).
 * Gibt { status, schritte[], text, buchung? } zurueck; wirft nie - jeder Fehler wird ein Ergebnis.
 */
export async function deployKette({ wurzel, commit, nur, freigabe, lauf = standard, holen = standardHolen, log = () => {}, abbruch = () => false }) {
  const schritte = [];
  const ende = (status, text, extra = {}) => ({ status, schritte, text: `${text}\n\n${schritte.map((s) => `- ${s}`).join('\n')}`.trim(), ...extra });
  const ok = (s) => { schritte.push(s); log(s); };
  try {
    if (!/^[0-9a-f]{7,40}$/.test(commit || '')) return ende('abgelehnt', 'commit fehlt oder ist keine SHA.');
    if (typeof freigabe !== 'string' || freigabe.trim().length < 10) return ende('abgelehnt', 'Ohne woertliche Freigabe des Inhabers (mindestens 10 Zeichen) wird nicht ausgerollt.');
    const git = async (cwd, ...a) => lauf('git', a, { cwd, timeout: 120000 });
    const stopp = (wo) => abbruch() ? ende('unterbrochen', `Abbruch angefordert (Dienst oder Mac wird beendet) ${wo}. Stand pruefen: deploy:frei, workflow:doctor.`) : null;

    // 1. Deploy-Worktree
    const liste = await git(wurzel, 'worktree', 'list', '--porcelain');
    const haupt = path.resolve((await git(wurzel, 'rev-parse', '--path-format=absolute', '--git-common-dir')).out.trim(), '..');
    const wt = deployWorktree(liste.out, haupt);
    ok(`Deploy-Worktree: ${wt}`);

    // 2. Stand: erst nur ansehen (fetch aendert den Worktree nicht), Freigabe und Deploy-Fenster pruefen - dann erst vorspulen
    if (nur !== undefined && !NUR.includes(nur)) return ende('abgelehnt', `nur muss ${NUR.join(' | ')} sein.`);
    const f = await git(wt, 'fetch', 'origin', 'main');
    if (f.exit !== 0) return ende('fehler', `git fetch fehlgeschlagen:\n${f.out.trim()}`);
    const quelle = (await git(wt, 'rev-parse', 'origin/main')).out.trim();
    if (!quelle.startsWith(commit)) return ende('abgelehnt', `origin/main steht auf ${quelle.slice(0, 9)}, freigegeben war ${commit.slice(0, 9)}. Es kam etwas dazu oder die Freigabe ist veraltet - neu pruefen und neu senden. Der Deploy-Worktree blieb unveraendert.`);
    const frei = await lauf('npm', ['run', '-s', 'deploy:frei'], { cwd: wt, timeout: 60000 });
    const fortsetzung = nur === 'live' && frei.exit !== 0 && eigenesPreviewFenster(frei.out, quelle);
    if (frei.exit !== 0 && !fortsetzung) return ende('belegt', `Deploy-Fenster belegt - ein anderer Deploy laeuft:\n${frei.out.trim()}`);
    ok(fortsetzung ? 'Freigegebene SHA = origin/main, offenes Preview-Fenster gehoert zu genau diesem Commit (Fortsetzung)' : 'Freigegebene SHA = origin/main, Deploy-Fenster frei');
    const p = await git(wt, 'merge', '--ff-only', quelle); // die geprueften, vollen SHA - nicht erneut origin/main (ein paralleler Fetch kann es verschieben)
    if (p.exit !== 0) return ende('fehler', `main laesst sich nicht vorspulen (fremde Aenderung im Deploy-Worktree?):\n${p.out.trim()}`);
    const kopf = (await git(wt, 'rev-parse', 'HEAD')).out.trim();
    if (kopf !== quelle) return ende('fehler', `HEAD ${kopf.slice(0, 9)} ist nach dem Vorspulen nicht origin/main ${quelle.slice(0, 9)}.`);
    ok(`Deploy-Worktree auf ${kopf.slice(0, 9)} = origin/main`);

    // 3. Preflight
    const doc = await lauf('npm', ['run', '-s', 'workflow:doctor'], { cwd: wt, timeout: 600000 });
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

    let st;
    // 5. Preview (bei nur=live entfaellt sie: die Preview-Evidence muss dann schon fuer genau diesen Commit da sein, das prueft der Workflow selbst)
    if (nur !== 'live') {
      st = stopp('vor der Preview'); if (st) return st;
      const pv = await lauf('node', ['workflow/cli.mjs', 'preview', '--theme-id', previewId, '--approve-preview', '--p0', '0', '--p1', '0'], { cwd: wt, timeout: ZEIT_PREVIEW });
      if (pv.exit !== 0 || !/READY FOR PREVIEW:\s*JA/.test(pv.out)) return ende('fehler', `Preview nicht bestanden (Exit ${pv.exit}):\n${pv.out.trim().split('\n').slice(-30).join('\n')}`);
      ok('Preview bestanden');
      if (nur === 'preview') return ende('fertig', `Preview steht (${previewId}). Live wurde nicht ausgefuehrt. Das Deploy-Fenster bleibt offen (hoechstens 60 Minuten, in der Zeit merged niemand nach main). Fortsetzen: senden deploy ${kopf.slice(0, 9)} "<Freigabe>" --nur live`, { commit: kopf, previewId, liveId });
    }

    // 6. Live
    st = stopp('vor Live'); if (st) return st;
    const lv = await lauf('node', ['workflow/cli.mjs', 'live', '--theme-id', previewId, '--approve-live', '--approval-text', 'PUBLISH LIVE', '--execute', '--p0', '0', '--p1', '0'], { cwd: wt, timeout: ZEIT_LIVE });
    if (lv.exit !== 0) {
      // Shopify kann schon veroeffentlicht haben, und erst die Nachpruefung oder der Bericht scheiterte: Stand nachsehen statt "nicht ausgefuehrt" zu behaupten
      let stand = 'Veroeffentlichungsstand unbekannt (Shop nicht lesbar)';
      let veroeffentlicht = null; // null = unbekannt
      try {
        const h2 = await holen(SHOP);
        const t = h2.status === 200 ? shopTheme(h2.html) : null; // eine Fehlerseite ist kein Nachweis
        // true nur, wenn die Storefront das neue Theme als MAIN zeigt. Ein anderes Theme beweist nichts (Zwischenspeicher kann veraltet sein): bleibt null
        if (t && t.id && t.role) { if (t.id === previewId && t.role === 'main') { veroeffentlicht = true; stand = `Das neue Theme ${previewId} ist trotzdem schon MAIN`; } else stand = `Der Shop zeigt (evtl. aus dem Zwischenspeicher) Theme ${t.id} (${t.role}); nicht bestaetigt, dass Live nicht doch durchlief - vor jedem neuen Live-Versuch per Admin API pruefen, welches Theme MAIN ist (npm run -s kurz -- themes-query)`; }
      } catch { /* stand bleibt unbekannt */ }
      return ende('fehler', `Live meldete Fehler (Exit ${lv.exit}). ${stand}.${veroeffentlicht === true ? ` Buchung trotzdem noetig: live.themeId = ${previewId}, preview.themeId = ${liveId} in live-theme.json.` : ''}\n${lv.out.trim().split('\n').slice(-30).join('\n')}`, { commit: kopf, previewId, liveId, veroeffentlicht });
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

function warten(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/**
 * Verwaiste Erwerbssperre wegraeumen, ohne die frische eines anderen zu treffen: zwei Prozesse koennen denselben toten Halter
 * erkennen, und der zweite wuerde sonst das gerade neu angelegte Verzeichnis des ersten umbenennen. Darum (1) kurz vor dem
 * Umbenennen noch einmal lesen und nur bei demselben, weiterhin toten Halter weitermachen, (2) nach dem Umbenennen pruefen,
 * ob wirklich der erwartete Halter darin stand - sonst zurueckstellen, solange der Platz frei ist. Gibt true zurueck, wenn geraeumt wurde.
 * Restrisiko (ohne flock in Node nicht schliessbar): stirbt ein Halter UND erwerben zwei Prozesse im selben Mikrosekundenfenster zwischen Pruefung und Umbenennen neu,
 * koennen kurz zwei im Abschnitt "Sperrdatei lesen/schreiben" sein. Dahinter halten die Schreibsperre `wx` auf deploy.sperre, die Workflow-Sperre (WORKTREE_BUSY) und die Ein-Deploy-Regel des Dienstes.
 */
export function raeumeVerwaist(d, halter, tag) {
  const lies = (dir) => { try { return Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')); } catch { return NaN; } };
  const gleich = (a, b) => (Number.isNaN(a) && Number.isNaN(b)) || a === b;
  if (!gleich(lies(d), halter)) return false; // inzwischen hat jemand anderes die Sperre (oder den Halter) erneuert
  if (Number.isInteger(halter) && halter > 0) { try { process.kill(halter, 0); return false; } catch { /* weiter: tot */ } }
  const weg = `${d}.tot.${tag}`;
  try { fs.renameSync(d, weg); } catch { return false; } // jemand war schneller
  if (!gleich(lies(weg), halter)) { // erwischt: es war die frische Sperre eines anderen
    try { if (!fs.existsSync(d)) fs.renameSync(weg, d); else fs.rmSync(weg, { recursive: true, force: true }); } catch { /* egal */ }
    return false;
  }
  fs.rmSync(weg, { recursive: true, force: true });
  return true;
}

/**
 * Alle Erwerbsversuche laufen nacheinander: mkdir ist atomar, im Ordner steht die PID des Halters.
 * Geraeumt wird nur, wenn der Halter nachweislich tot ist (oder nach 60 s keine PID da ist, weil der Halter vor dem Schreiben starb) -
 * nie bei lebendem Halter, so langsam er auch ist. Aufraeumen per Wegrenamen: nur einer gewinnt.
 */
function erwerb(datei) {
  const d = `${datei}.erwerb`;
  const meine = process.pid;
  for (let i = 0; i < 400; i++) {
    try {
      fs.mkdirSync(d, { mode: 0o700 });
      fs.writeFileSync(path.join(d, 'pid'), `${meine}\n`, { mode: 0o600 });
      return () => { try { if (fs.readFileSync(path.join(d, 'pid'), 'utf8').trim() === String(meine)) fs.rmSync(d, { recursive: true, force: true }); } catch { /* egal */ } };
    } catch {
      try {
        let halter = NaN; try { halter = Number(fs.readFileSync(path.join(d, 'pid'), 'utf8')); } catch { /* noch nicht geschrieben */ }
        let tot = false;
        if (Number.isInteger(halter) && halter > 0) { try { process.kill(halter, 0); } catch { tot = true; } }
        else tot = Date.now() - fs.statSync(d).mtimeMs > 60000;
        if (tot) raeumeVerwaist(d, halter, `${meine}.${i}`);
      } catch { /* jemand war schneller */ }
      warten(25);
    }
  }
  return null;
}

/**
 * Sperrdatei nehmen. Jeder Versuch laeuft unter einer kurzen Erwerbssperre (mkdir), damit sich drei gleichzeitige Prozesse
 * nicht gegenseitig eine frische Sperre wegnehmen: unter ihr ist "lesen, Halter pruefen, uebernehmen" unteilbar.
 * Zweite Schicht dahinter: die Sperre des Workflows (.workflow/lock.json, WORKTREE_BUSY).
 */
export function sperreNehmen(datei, job, { pid = process.pid } = {}) {
  const frei = erwerb(datei);
  if (!frei) return { ok: false, halter: 0 };
  try {
    let alt = null;
    try { alt = fs.readFileSync(datei, 'utf8'); } catch { /* keine Sperre */ }
    if (alt !== null) {
      const halter = Number(alt.split(' ')[0]);
      let lebt = false; try { process.kill(halter, 0); lebt = true; } catch { /* weg */ }
      let alter = 0; try { alter = Date.now() - fs.statSync(datei).mtimeMs; } catch { /* egal */ }
      if (lebt && alter < MAX_LAUFZEIT_MS) return { ok: false, halter };
      fs.rmSync(datei, { force: true }); // verwaist: uebernehmen
    }
    fs.writeFileSync(datei, `${pid} ${job}\n`, { flag: 'wx', mode: 0o600 });
    return { ok: true };
  } catch { return { ok: false, halter: 0 }; } finally { frei(); }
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
  let abgebrochen = false;
  process.on('SIGTERM', async () => {
    abgebrochen = true;
    await beendeKind(aktuell.kind); // erst wenn der laufende Schritt wirklich zu ist, sonst laeuft er verwaist weiter
    antworten(o, { status: 'unterbrochen', text: 'Dienst oder Mac wurde beendet, bevor der Deploy fertig war. Es wird kein weiterer Schritt gestartet. Veroeffentlichungsstand unbekannt (ein laufender Live-Schritt kann schon veroeffentlicht haben): oeffentlichen Shop pruefen (Shopify.theme im HTML der Startseite), dazu deploy:frei und workflow:doctor; ein offenes Deploy-Fenster loescht sich nach 60 Minuten.' });
    ende();
    process.exit(143);
  });
  const r = await deployKette({ wurzel, commit: o.commit, nur: o.nur, freigabe: process.env.TP_DEPLOY_FREIGABE, abbruch: () => abgebrochen, log: (z) => console.log(new Date().toISOString().slice(0, 19) + 'Z', z) });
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
