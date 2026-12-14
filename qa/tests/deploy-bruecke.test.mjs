// Tests fuer scripts/deploy-bruecke.mjs und die Auftragsart `deploy` der KI-Bruecke.
// Keine Shopify-Zugriffe: alle Befehle und der Shop-Abruf sind eingesetzte Attrappen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deployKette, deployWorktree, doctorOk, shopTheme } from '../../scripts/deploy-bruecke.mjs';
import { pruefeAuftrag, auftragAusArgumenten, rueckmelden } from '../../scripts/ki-bruecke.mjs';

const SHA = 'a'.repeat(40);
const FREIGABE = 'PR 3088 und 3089 freigegeben (Inhaber)';

test('pruefeAuftrag deploy: nur commit, freigabe, nur', () => {
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'deploy', commit: SHA, freigabe: FREIGABE }));
  assert.doesNotThrow(() => pruefeAuftrag({ art: 'deploy', commit: 'abcdef1', freigabe: FREIGABE, nur: 'pruefen' }));
  for (const schlecht of [
    { art: 'deploy', freigabe: FREIGABE },
    { art: 'deploy', commit: 'main', freigabe: FREIGABE },
    { art: 'deploy', commit: SHA },
    { art: 'deploy', commit: SHA, freigabe: 'ja' },
    { art: 'deploy', commit: SHA, freigabe: 'x'.repeat(301) },
    { art: 'deploy', commit: SHA, freigabe: 'Zeile eins\nZeile zwei lang' },
    { art: 'deploy', commit: SHA, freigabe: FREIGABE, nur: 'live' },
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
  assert.equal((await kette(umgebung(), { freigabe: 'ja' })).status, 'abgelehnt');
  assert.equal((await kette(umgebung(), { commit: 'main' })).status, 'abgelehnt');
  assert.equal((await kette(umgebung({ kopf: SHA, quelle: 'c'.repeat(40) }))).status, 'fehler');
  const belegt = umgebung({ frei: 1 });
  assert.equal((await kette(belegt)).status, 'belegt');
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
