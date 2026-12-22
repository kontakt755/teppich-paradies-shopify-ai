// Tests fuer scripts/deploy-bruecke.mjs und die Auftragsart `deploy` der KI-Bruecke.
// Keine Shopify-Zugriffe: alle Befehle und der Shop-Abruf sind eingesetzte Attrappen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { aktuell, beendeKind, deployKette, deployWorktree, doctorOk, eigenesPreviewFenster, raeumeVerwaist, shopTheme, sperreNehmen, standard } from '../../scripts/deploy-bruecke.mjs';
import { pruefeAuftrag, auftragAusArgumenten, argumenteLesen, rueckmelden } from '../../scripts/ki-bruecke.mjs';

const SHA = 'a'.repeat(40);
const FREIGABE = 'PR 3088 und 3089 freigegeben (Inhaber)';

test('pruefeAuftrag deploy: nur commit, freigabe, nur', () => {
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'deploy', commit: SHA, freigabe: FREIGABE }));
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'deploy', commit: 'abcdef1', freigabe: FREIGABE, nur: 'pruefen' }));
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'deploy', commit: 'abcdef1', freigabe: FREIGABE, nur: 'live' }));
  for (const schlecht of [
    { art: 'deploy', freigabe: FREIGABE },
    { art: 'deploy', commit: 'main', freigabe: FREIGABE },
    { art: 'deploy', commit: SHA },
    { art: 'deploy', commit: SHA, freigabe: 'ja' },
    { art: 'deploy', commit: SHA, freigabe: 'x'.repeat(301) },
    { art: 'deploy', commit: SHA, freigabe: 'Zeile eins\nZeile zwei lang' },
    { art: 'deploy', commit: SHA, freigabe: FREIGABE, nur: 'alles' },
    { art: 'deploy', commit: SHA, freigabe: FREIGABE, nur: '' },
    { art: 'deploy', commit: SHA, freigabe: FREIGABE, text: 'rm -rf /' },
    { art: 'deploy', commit: SHA, freigabe: FREIGABE, thema: 'x1' },
    { art: 'deploy', commit: `${SHA};ls`, freigabe: FREIGABE },
  ]) assert.throws(() => pruefeAuftrag(schlecht), undefined, JSON.stringify(schlecht).slice(0, 70));
});

test('auftragAusArgumenten deploy: Kommandozeile -> Schema', () => {
  const alt = process.env.TP_KI_TIEFE;
  delete process.env.TP_KI_TIEFE;
  try {
    assert.deepEqual(auftragAusArgumenten(['deploy', SHA, 'PR', '3088', 'freigegeben', 'vom', 'Inhaber'], { nur: 'pruefen' }),
      { art: 'deploy', commit: SHA, freigabe: 'PR 3088 freigegeben vom Inhaber', nur: 'pruefen' });
  } finally { if (alt !== undefined) process.env.TP_KI_TIEFE = alt; }
});

test('leeres --nur wird nie zum vollen Deploy: Kommandozeile und Kette lehnen ab', async () => {
  const alt = process.env.TP_KI_TIEFE;
  delete process.env.TP_KI_TIEFE;
  try { assert.throws(() => auftragAusArgumenten(['deploy', SHA, 'PR 3088 freigegeben'], { nur: '' }), /nur muss/); } finally { if (alt !== undefined) process.env.TP_KI_TIEFE = alt; }
  const u = umgebung();
  const r = await deployKette({ wurzel: '/h/haupt', commit: SHA, freigabe: FREIGABE, nur: '', lauf: u.lauf, holen: u.holen });
  assert.equal(r.status, 'abgelehnt');
  assert.ok(!u.befehle.some((b) => /cli\.mjs/.test(b)));
});

test('deployWorktree: genau ein Worktree auf main, nie der Hauptcheckout', () => {
  const p = [
    'worktree /h/haupt\nHEAD 1\ndetached',
    'worktree /h/deploy\nHEAD 2\nbranch refs/heads/main',
    'worktree /h/feat\nHEAD 3\nbranch refs/heads/claude/x',
  ].join('\n\n');
  assert.equal(deployWorktree(p, '/h/haupt'), '/h/deploy');
  assert.throws(() => deployWorktree('worktree /h/haupt\nHEAD 1\nbranch refs/heads/main', '/h/haupt'), /Genau ein Deploy-Worktree/);
  assert.throws(() => deployWorktree('worktree /a\nHEAD 1\nbranch refs/heads/main\n\nworktree /b\nHEAD 2\nbranch refs/heads/main', '/h/x'), /Genau ein Deploy-Worktree/);
});

test('doctorOk: nur die Preview-Evidence darf offen sein', () => {
  assert.equal(doctorOk('alles gut', 0).ok, true);
  assert.equal(doctorOk('  OK   x\n  FEHLT Preview-Evidence passt zum aktuellen origin/main\nPREFLIGHT: 1 offen', 1).ok, true);
  assert.equal(doctorOk('  FEHLT Preview-Evidence passt\n  FEHLT liquid:guard', 1).ok, false);
  assert.equal(doctorOk('irgendein Absturz', 1).ok, false);
});

test('shopTheme liest Shopify.theme aus dem Startseiten-HTML', () => {
  const html = 'x Shopify.theme = {"name":"T","id":204438208846,"schema_name":"Horizon","role":"main"}; y';
  assert.deepEqual(shopTheme(html), { id: '204438208846', name: 'T', role: 'main' });
  assert.equal(shopTheme('nichts'), null);
});

/** Attrappe: Repository mit Deploy-Worktree, scriptbare Antworten je Befehl. */
function umgebung({ kopf = SHA, quelle = SHA, frei = 0, doctor = { exit: 0, out: 'OK' }, preview = { exit: 0, out: 'READY FOR PREVIEW: JA' }, live = { exit: 0, out: 'ok' }, html, status = 200 } = {}) {
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-wt-'));
  fs.mkdirSync(path.join(wt, 'domains/shopify'), { recursive: true });
  fs.writeFileSync(path.join(wt, 'domains/shopify/live-theme.json'), JSON.stringify({
    live: { themeId: '204436144462' }, preview: { themeId: '204438208846' }, fallback: { themeId: '206590509390' }, arbeit: { themeId: '204965413198' },
  }));
  const befehle = [];
  const lauf = (cmd, args, { cwd } = {}) => {
    befehle.push([cmd, ...args].join(' '));
    const j = args.join(' ');
    if (cmd === 'git') {
      if (j.startsWith('worktree list')) return { exit: 0, out: `worktree /h/haupt\nHEAD 1\ndetached\n\nworktree ${wt}\nHEAD 2\nbranch refs/heads/main\n` };
      if (j.includes('--git-common-dir')) return { exit: 0, out: '/h/haupt/.git\n' };
      if (j === 'rev-parse HEAD') return { exit: 0, out: `${kopf}\n` };
      if (j === 'rev-parse origin/main') return { exit: 0, out: `${quelle}\n` };
      return { exit: 0, out: '' };
    }
    if (j.includes('deploy:frei')) return { exit: frei, out: frei ? 'BELEGT' : 'FREI' };
    if (j.includes('workflow:doctor')) return doctor;
    if (j.includes('cli.mjs preview')) return preview;
    if (j.includes('cli.mjs live')) return live;
    return { exit: 1, out: `unbekannt: ${cmd} ${j} in ${cwd}` };
  };
  const holen = async () => ({ status, html: html ?? 'Shopify.theme = {"name":"N","id":204438208846,"schema_name":"Horizon","role":"main"}' });
  return { wt, lauf, holen, befehle };
}

const kette = (u, extra = {}) => deployKette({ wurzel: '/h/haupt', commit: SHA, freigabe: FREIGABE, nur: undefined, lauf: u.lauf, holen: u.holen, ...extra });

test('Kette: voller Lauf in fester Reihenfolge, Buchung wird genannt, nichts committet', async () => {
  const u = umgebung();
  const r = await kette(u);
  assert.equal(r.status, 'fertig', r.text);
  assert.match(r.text, /live\.themeId = 204438208846, preview\.themeId = 204436144462/);
  const reihe = u.befehle.filter((b) => /deploy:frei|workflow:doctor|cli\.mjs/.test(b));
  assert.deepEqual(reihe.map((b) => b.replace(/ --.*/, '').replace(/^npm run -s /, '').replace(/^npm run /, '')), ['deploy:frei', 'workflow:doctor', 'node workflow/cli.mjs preview', 'node workflow/cli.mjs live'].map((x) => x.replace(/ --.*/, '')));
  assert.ok(u.befehle.some((b) => /cli\.mjs preview --theme-id 204438208846 --approve-preview --p0 0 --p1 0/.test(b)));
  assert.ok(u.befehle.some((b) => /cli\.mjs live --theme-id 204438208846 --approve-live --approval-text PUBLISH LIVE --execute --p0 0 --p1 0/.test(b)));
  assert.ok(!u.befehle.some((b) => /^git (commit|push|add|checkout|reset|merge --no-ff)/.test(b)), 'der Dienst committet und pusht nie');
});

test('Kette nur=pruefen und nur=preview stoppen vor Live', async () => {
  const a = umgebung();
  assert.equal((await kette(a, { nur: 'pruefen' })).status, 'fertig');
  assert.ok(!a.befehle.some((b) => /cli\.mjs/.test(b)), 'pruefen startet keinen Workflow');
  const b = umgebung();
  assert.equal((await kette(b, { nur: 'preview' })).status, 'fertig');
  assert.ok(b.befehle.some((x) => /cli\.mjs preview/.test(x)) && !b.befehle.some((x) => /cli\.mjs live/.test(x)));
});

test('Kette lehnt ab: andere SHA, fehlende Freigabe, belegtes Fenster, doctor-Blocker', async () => {
  const andere = await kette(umgebung({ kopf: 'b'.repeat(40), quelle: 'b'.repeat(40) }));
  assert.equal(andere.status, 'abgelehnt');
  assert.match(andere.text, /freigegeben war/);
  assert.ok(!(await kette(umgebung({ quelle: 'b'.repeat(40) }))).text.includes('Live'), 'andere SHA: kein Live');
  assert.equal((await kette(umgebung(), { freigabe: 'ja' })).status, 'abgelehnt');
  assert.equal((await kette(umgebung(), { commit: 'main' })).status, 'abgelehnt');
  assert.equal((await kette(umgebung({ kopf: SHA, quelle: 'c'.repeat(40) }))).status, 'abgelehnt');
  assert.equal((await kette(umgebung({ kopf: 'c'.repeat(40), quelle: SHA }))).status, 'fehler'); // Vorspulen lieferte nicht origin/main
  const belegt = umgebung({ frei: 1 });
  assert.equal((await kette(belegt)).status, 'belegt');
  assert.ok(!belegt.befehle.some((b) => /^git merge/.test(b)), 'belegtes Fenster: der Deploy-Worktree wird nicht angefasst');
  const falsch = umgebung({ quelle: 'b'.repeat(40) });
  await kette(falsch);
  assert.ok(!falsch.befehle.some((b) => /^git merge/.test(b)), 'falsche SHA: der Deploy-Worktree wird nicht angefasst');
  assert.ok(!belegt.befehle.some((b) => /cli\.mjs/.test(b)));
  const blocker = umgebung({ doctor: { exit: 1, out: '  FEHLT liquid:guard\nPREFLIGHT: 1 offen' } });
  assert.equal((await kette(blocker)).status, 'fehler');
  assert.ok(!blocker.befehle.some((b) => /cli\.mjs/.test(b)));
});

test('Kette: Preview-Abbruch verhindert Live; Live-Abbruch und falscher Shop sind Fehler', async () => {
  const p = umgebung({ preview: { exit: 1, out: 'READY FOR PREVIEW: NEIN' } });
  assert.equal((await kette(p)).status, 'fehler');
  assert.ok(!p.befehle.some((b) => /cli\.mjs live/.test(b)));
  const nein = umgebung({ preview: { exit: 0, out: 'READY FOR PREVIEW: NEIN' } });
  assert.equal((await kette(nein)).status, 'fehler');
  assert.equal((await kette(umgebung({ live: { exit: 1, out: 'LIVE_SOURCE' } }))).status, 'fehler');
  const alt = await kette(umgebung({ html: 'Shopify.theme = {"name":"N","id":204436144462,"role":"main"}' }));
  assert.equal(alt.status, 'fehler');
  assert.match(alt.text, /nicht wie erwartet/);
  assert.equal((await kette(umgebung({ status: 503 }))).status, 'fehler');
});

test('Kette: Preview-ID gleich Live, Fallback oder Arbeitstheme wird verweigert', async () => {
  for (const preview of ['204436144462', '206590509390', '204965413198', '']) {
    const u = umgebung();
    fs.writeFileSync(path.join(u.wt, 'domains/shopify/live-theme.json'), JSON.stringify({
      live: { themeId: '204436144462' }, preview: { themeId: preview }, fallback: { themeId: '206590509390' }, arbeit: { themeId: '204965413198' },
    }));
    const r = await kette(u);
    assert.equal(r.status, 'fehler', preview);
    assert.ok(!u.befehle.some((b) => /cli\.mjs/.test(b)));
  }
});

test('rueckmelden: toter Deploy-Prozess ohne Antwort wird unterbrochen gemeldet, lebender bleibt offen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-rm-'));
  const register = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-reg-'));
  fs.writeFileSync(path.join(dir, 'job-tot.zustand.json'), JSON.stringify({ job: 'job-tot', art: 'deploy', pid: 2147483000 }));
  fs.writeFileSync(path.join(dir, 'job-lebt.zustand.json'), JSON.stringify({ job: 'job-lebt', art: 'deploy', pid: process.pid }));
  rueckmelden(dir, register);
  const tot = JSON.parse(fs.readFileSync(path.join(dir, 'job-tot.antwort.json'), 'utf8'));
  assert.equal(tot.status, 'unterbrochen');
  assert.equal(tot.exit, 1);
  assert.ok(!fs.existsSync(path.join(dir, 'job-lebt.antwort.json')));
});

test('Kette nur=live: keine Preview, aber Live und Shopcheck', async () => {
  const u = umgebung();
  const r = await kette(u, { nur: 'live' });
  assert.equal(r.status, 'fertig', r.text);
  assert.ok(!u.befehle.some((b) => /cli\.mjs preview/.test(b)));
  assert.ok(u.befehle.some((b) => /cli\.mjs live/.test(b)));
  const b = umgebung();
  assert.equal((await kette(b, { nur: 'preview' })).text.includes('--nur live'), true, 'der Fortsetzungsweg wird genannt');
});

test('Kette: Live meldet Fehler, Shop zeigt aber schon das neue Theme -> ehrlich gemeldet mit Buchung', async () => {
  const r = await kette(umgebung({ live: { exit: 1, out: 'LIVE_VERIFY' } }));
  assert.equal(r.status, 'fehler');
  assert.equal(r.veroeffentlicht, true);
  assert.match(r.text, /trotzdem schon MAIN/);
  assert.match(r.text, /live\.themeId = 204438208846/);
  const alt = await kette(umgebung({ live: { exit: 1, out: 'LIVE_SOURCE' }, html: 'Shopify.theme = {"name":"N","id":204436144462,"role":"main"}' }));
  assert.equal(alt.veroeffentlicht, null, 'ein anderes Theme in der Storefront beweist nicht, dass Live nicht durchlief (Zwischenspeicher)');
  assert.match(alt.text, /Theme 204436144462 \(main\)/);
  assert.match(alt.text, /nicht bestaetigt/);
  assert.match(alt.text, /themes-query/);
  assert.doesNotMatch(alt.text, /Buchung trotzdem noetig/);
});

test('sperreNehmen: frei, belegt durch Lebenden, verwaist uebernehmen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-sp-'));
  const datei = path.join(dir, 'deploy.sperre');
  assert.deepEqual(sperreNehmen(datei, 'job-a'), { ok: true });
  assert.equal(sperreNehmen(datei, 'job-b').ok, false, 'der Halter lebt');
  fs.writeFileSync(datei, '2147483000 job-tot\n'); // verwaist
  assert.deepEqual(sperreNehmen(datei, 'job-c'), { ok: true });
  assert.match(fs.readFileSync(datei, 'utf8'), new RegExp(`^${process.pid} job-c`));
  assert.ok(!fs.existsSync(`${datei}.erwerb`), 'die Erwerbssperre ist wieder frei');
});

test('sperreNehmen: drei gleichzeitige Prozesse an einer verwaisten Sperre - genau einer gewinnt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-sp3-'));
  const datei = path.join(dir, 'deploy.sperre');
  fs.writeFileSync(datei, '2147483000 job-tot\n');
  const modul = fileURLToPath(new URL('../../scripts/deploy-bruecke.mjs', import.meta.url));
  const code = `import { sperreNehmen } from ${JSON.stringify(modul)}; const r = sperreNehmen(${JSON.stringify(datei)}, process.argv[1]); console.log(JSON.stringify(r)); if (r.ok) await new Promise((x) => setTimeout(x, 2500));`;
  const lauf = (name) => new Promise((resolve) => {
    const k = spawn(process.execPath, ['--input-type=module', '-e', code, name], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; k.stdout.on('data', (d) => { out += d; if (out.includes('\n')) resolve(JSON.parse(out.split('\n')[0])); });
    k.on('exit', () => resolve(out ? JSON.parse(out.split('\n')[0]) : { ok: false }));
  });
  const ergebnis = await Promise.all(['p1', 'p2', 'p3'].map(lauf));
  assert.equal(ergebnis.filter((e) => e.ok).length, 1, JSON.stringify(ergebnis));
});

test('argumenteLesen: fehlender Optionswert schluckt nie die naechste Option (--bis --nur preview)', () => {
  assert.throws(() => argumenteLesen(['deploy', SHA, 'Freigabe', '--bis', '--nur', 'preview']), /braucht einen Wert/);
  assert.throws(() => argumenteLesen(['--nur']), /braucht einen Wert/);
  assert.deepEqual(argumenteLesen(['deploy', SHA, '--nur', 'preview', '--bis', '900']).nur, 'preview');
});

test('eigenesPreviewFenster: nur das offene Fenster fuer genau diesen Commit ohne Workflow-Sperre', () => {
  const frei = `BELEGT: Deploy-Fenster offen seit 2026-12-14T18:00:00.000Z (Preview fuer 8040c0dc, Live steht noch aus) in /x. Nicht nach main mergen, bis Live durch ist.`;
  assert.equal(eigenesPreviewFenster(frei, '8040c0dc29169780dc8c80db7e970e1a8b27a513'), true);
  assert.equal(eigenesPreviewFenster(frei, 'b'.repeat(40)), false, 'anderer Commit');
  assert.equal(eigenesPreviewFenster('BELEGT: workflow preview (pid 1) laeuft in /x. Nicht nach main', '8040c0dc2'), false, 'ein Deploy laeuft wirklich');
  assert.equal(eigenesPreviewFenster('BELEGT: irgendwas', SHA), false);
});

test('Kette nur=live setzt ein offenes Preview-Fenster desselben Commits fort, ein fremdes nicht', async () => {
  const fenster = (head) => ({ frei: 1, out: `BELEGT: Deploy-Fenster offen seit 2026-12-14T18:00:00.000Z (Preview fuer ${head}, Live steht noch aus) in /x.` });
  const u = umgebung();
  const lauf0 = u.lauf;
  u.lauf = (cmd, args, o) => (args.join(' ').includes('deploy:frei') ? { exit: 1, out: fenster(SHA.slice(0, 8)).out } : lauf0(cmd, args, o));
  assert.equal((await kette(u, { nur: 'live' })).status, 'fertig');
  assert.equal((await kette(u, { nur: undefined })).status, 'belegt', 'ohne --nur live bleibt ein offenes Fenster ein Hindernis');
  const fremd = umgebung();
  const l1 = fremd.lauf;
  fremd.lauf = (cmd, args, o) => (args.join(' ').includes('deploy:frei') ? { exit: 1, out: fenster('deadbeef').out } : l1(cmd, args, o));
  assert.equal((await kette(fremd, { nur: 'live' })).status, 'belegt');
});

test('Kette: gemergt wird die geprueften volle SHA, nicht erneut origin/main', async () => {
  const u = umgebung();
  await kette(u);
  assert.ok(u.befehle.includes(`git merge --ff-only ${SHA}`), u.befehle.join('\n'));
  assert.ok(!u.befehle.includes('git merge --ff-only origin/main'));
});

test('Kette: Live-Fehler und Shop nicht lesbar -> veroeffentlicht ist null (unbekannt), nicht false', async () => {
  const u = umgebung({ live: { exit: 1, out: 'LIVE_VERIFY' } });
  u.holen = async () => { throw new Error('Netz weg'); };
  const r = await kette(u);
  assert.equal(r.status, 'fehler');
  assert.equal(r.veroeffentlicht, null);
  assert.match(r.text, /unbekannt/);
  const kein = await kette(umgebung({ live: { exit: 1, out: 'x' }, html: 'kein Theme' }));
  assert.equal(kein.veroeffentlicht, null);
});

test('Erwerbssperre: lebender Halter wird nie geraeumt, toter schon', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-er-'));
  const datei = path.join(dir, 'deploy.sperre');
  const d = `${datei}.erwerb`;
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'pid'), `${process.pid}\n`);
  fs.utimesSync(d, new Date(Date.now() - 600000), new Date(Date.now() - 600000)); // uralt, aber der Halter lebt
  // Der Halter lebt: der Erwerb gibt nach seinen Versuchen auf, statt zu raeumen (Test mit kurzer Warteschleife ueber ein Kind)
  const kind = spawnSync(process.execPath, ['--input-type=module', '-e', `import { sperreNehmen } from ${JSON.stringify(fileURLToPath(new URL('../../scripts/deploy-bruecke.mjs', import.meta.url)))}; console.log(JSON.stringify(sperreNehmen(${JSON.stringify(datei)}, 'k')));`], { encoding: 'utf8', timeout: 1500 });
  assert.equal(kind.signal, 'SIGTERM', 'das Kind wartet noch (nach 1,5 s), statt die Sperre eines lebenden Halters zu raeumen');
  assert.equal(kind.stdout, '', 'es hat keine Sperre bekommen');
  assert.ok(fs.existsSync(d), 'die Erwerbssperre des lebenden Halters steht noch');
  fs.writeFileSync(path.join(d, 'pid'), '2147483000\n'); // Halter tot
  assert.deepEqual(sperreNehmen(datei, 'job-neu'), { ok: true });
});

test('Kette: Fehlerseite (503) mit Shopify.theme gilt nach einem Live-Fehler nie als Nachweis', async () => {
  const u = umgebung({ live: { exit: 1, out: 'LIVE_VERIFY' }, status: 503 });
  const r = await kette(u);
  assert.equal(r.veroeffentlicht, null);
  assert.match(r.text, /unbekannt/);
});

test('Abbruch waehrend der Preview: kein Live, Ergebnis unterbrochen', async () => {
  let abbrechen = false;
  const u = umgebung();
  const l0 = u.lauf;
  u.lauf = (cmd, args, o) => { const r = l0(cmd, args, o); if (args.join(' ').includes('cli.mjs preview')) abbrechen = true; return r; }; // SIGTERM kommt waehrend der Preview
  const r = await kette(u, { abbruch: () => abbrechen });
  assert.equal(r.status, 'unterbrochen');
  assert.ok(!u.befehle.some((b) => /cli\.mjs live/.test(b)), 'nach dem Abbruch wird nie Live gestartet');
});

test('standard(): laeuft asynchron - die Event-Loop bleibt frei und ein Abbruch beendet das Kind sofort', async () => {
  let tick = 0;
  const t = setInterval(() => { tick++; }, 20);
  const lauf = standard(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(tick >= 5, `die Event-Loop lief weiter (${tick} Ticks)`);
  assert.ok(aktuell.kind, 'das laufende Kind ist bekannt');
  aktuell.kind.kill('SIGTERM');
  const r = await lauf;
  clearInterval(t);
  assert.equal(r.exit, 143);
});

test('Sperre und Deploy-Zustand: eine PID, die laenger als jeder Deploy dauern darf lebt, gilt trotzdem als verwaist', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-alt-'));
  const datei = path.join(dir, 'deploy.sperre');
  fs.writeFileSync(datei, `${process.pid} job-alt\n`); // PID lebt (die eigene), aber die Datei ist 3 Stunden alt
  const alt = new Date(Date.now() - 3 * 3600000);
  fs.utimesSync(datei, alt, alt);
  assert.deepEqual(sperreNehmen(datei, 'job-neu'), { ok: true });
  const register = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-reg2-'));
  fs.writeFileSync(path.join(dir, 'job-x.zustand.json'), JSON.stringify({ job: 'job-x', art: 'deploy', pid: process.pid, angenommen: alt.toISOString() }));
  rueckmelden(dir, register);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'job-x.antwort.json'), 'utf8')).status, 'unterbrochen');
});

test('beendeKind: wartet auf das Ende, kappt nach der Wartezeit mit SIGKILL (Kind ignoriert SIGTERM)', async () => {
  const k = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); console.log('bereit'); setInterval(() => {}, 1000);"], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => k.stdout.once('data', r));
  const t0 = Date.now();
  await beendeKind(k, 400);
  assert.ok(Date.now() - t0 >= 380, 'es hat die Wartezeit abgewartet');
  assert.equal(k.signalCode, 'SIGKILL');
  const k2 = spawn(process.execPath, ['-e', "console.log('bereit'); setInterval(() => {}, 1000);"], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => k2.stdout.once('data', r));
  await beendeKind(k2, 5000);
  assert.equal(k2.signalCode, 'SIGTERM', 'ein Kind, das auf SIGTERM endet, braucht kein SIGKILL');
  await beendeKind(null);
});

// Enkel-Skript: ein Kind (detached wie in standard), das einen Enkel startet und dessen PID ausgibt
const ENKEL = "const { spawn } = require('node:child_process'); const e = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); console.log('enkel ' + e.pid); setInterval(() => {}, 1000);";
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const warteBis = async (f, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (f()) return true; await new Promise((r) => setTimeout(r, 25)); } return f(); };

/**
 * standard() mit Zeitueberschreitung, bis der Enkel sich gemeldet hat. Bis dahin starten zwei Node-Prozesse; unter Last
 * (Mac am 22.12.2026: Last ueber 100) dauert das laenger als 700 ms. Nur die Anlaufzeit waechst - Exit 124 und
 * das Ende des Enkels prueft jeder Test unveraendert.
 */
async function zeitueberschreitungMitEnkel(code) {
  for (const timeout of [700, 4000, 15000]) {
    const r = await standard(process.execPath, ['-e', code], { timeout });
    assert.equal(r.exit, 124);
    const m = r.out.match(/enkel (\d+)/);
    if (m) return Number(m[1]);
  }
  return null;
}

test('beendeKind: beendet die ganze Prozessgruppe, auch den Enkel (kein verwaister Veroeffentlichungsschritt)', async () => {
  const k = spawn(process.execPath, ['-e', ENKEL], { stdio: ['ignore', 'pipe', 'inherit'], detached: true });
  const enkel = await new Promise((r) => k.stdout.on('data', (d) => { const m = String(d).match(/enkel (\d+)/); if (m) r(Number(m[1])); }));
  assert.ok(lebt(enkel), 'der Enkel laeuft');
  await beendeKind(k, 2000);
  assert.ok(await warteBis(() => !lebt(enkel)), 'der Enkel ist mit dem Kind beendet');
});

test('standard(): Zeitueberschreitung beendet auch den Enkel und meldet Exit 124', async () => {
  const enkel = await zeitueberschreitungMitEnkel(ENKEL);
  assert.ok(enkel, 'der Enkel hat sich gemeldet');
  assert.ok(await warteBis(() => !lebt(enkel)), 'der Enkel wurde mitbeendet');
});

test('raeumeVerwaist: toter Halter wird geraeumt, ein inzwischen erneuerter Halter nie', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-rv-'));
  const d = path.join(dir, 'x.erwerb');
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'pid'), '2147483000\n');
  assert.equal(raeumeVerwaist(d, 2147483000, 't1'), true);
  assert.ok(!fs.existsSync(d), 'das tote Verzeichnis ist weg');
  // Ein zweiter Prozess hielt noch den alten toten Halter im Kopf, der erste hat inzwischen neu erworben (eigene PID, lebt)
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'pid'), `${process.pid}\n`);
  assert.equal(raeumeVerwaist(d, 2147483000, 't2'), false, 'die frische Sperre eines Lebenden wird nicht angefasst');
  assert.equal(fs.readFileSync(path.join(d, 'pid'), 'utf8').trim(), String(process.pid));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['x.erwerb'], 'kein Rest (.tot.*) bleibt liegen');
  // Halter lebt: nie raeumen, auch wenn er dem Aufrufer als Halter genannt wurde
  assert.equal(raeumeVerwaist(d, process.pid, 't3'), false);
  assert.ok(fs.existsSync(d));
});

test('standard(): Enkel, der SIGTERM ignoriert und die Pipes offen haelt, wird beim Timeout trotzdem beendet', async () => {
  // Der Enkel meldet sich selbst, erst wenn sein SIGTERM-Handler steht (geerbte Pipe): sonst bestuende der Test auch ohne SIGKILL.
  const enkelCode = "process.on('SIGTERM', () => {}); console.log('enkel ' + process.pid); setInterval(() => {}, 1000);";
  const kind = `const { spawn } = require('node:child_process'); spawn(process.execPath, ['-e', ${JSON.stringify(enkelCode)}], { stdio: 'inherit' }); setInterval(() => {}, 1000);`;
  const enkel = await zeitueberschreitungMitEnkel(kind);
  assert.ok(enkel, 'der Enkel hat sich gemeldet');
  assert.ok(await warteBis(() => !lebt(enkel)), 'auch der SIGTERM-feste Enkel ist weg, bevor standard() zurueckkehrt oder kurz danach');
});

test('beendeKind: Kind schon beendet, Enkel laeuft in der Gruppe weiter -> wird trotzdem beendet', async () => {
  const kind = "const { spawn } = require('node:child_process'); const e = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); e.unref(); console.log('enkel ' + e.pid);";
  const k = spawn(process.execPath, ['-e', kind], { stdio: ['ignore', 'pipe', 'inherit'], detached: true });
  let ausgabe = '';
  k.stdout.on('data', (d) => { ausgabe += d; });
  await new Promise((r) => k.once('close', r));
  assert.notEqual(k.exitCode, null, 'das Kind ist beendet');
  const enkel = Number(ausgabe.match(/enkel (\d+)/)[1]);
  assert.ok(lebt(enkel), 'der Enkel ueberlebt das Kind');
  await beendeKind(k);
  assert.ok(await warteBis(() => !lebt(enkel)), 'beendeKind raeumt die Gruppe auch nach dem Ende des Kindes');
});

test('standard(): Enkel mit geschlossenen Pipes, der SIGTERM ignoriert (bestaetigt bereit), wird beim Timeout beendet', async () => {
  const enkelCode = "process.on('SIGTERM', () => {}); console.log('bereit'); setInterval(() => {}, 1000);";
  const kind = `const { spawn } = require('node:child_process'); const e = spawn(process.execPath, ['-e', ${JSON.stringify(enkelCode)}], { stdio: ['ignore', 'pipe', 'ignore'] }); e.stdout.once('data', () => { e.stdout.destroy(); console.log('enkel ' + e.pid); }); setInterval(() => {}, 1000);`;
  const enkel = await zeitueberschreitungMitEnkel(kind);
  assert.ok(enkel, 'der Enkel meldete sich erst, nachdem sein SIGTERM-Handler stand');
  assert.ok(await warteBis(() => !lebt(enkel), 1000), 'der Enkel ist beim Rueckkehren von standard() (kurz danach) weg');
});
