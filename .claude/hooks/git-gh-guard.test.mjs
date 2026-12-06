// Test fuer git-gh-guard.mjs.  Aufruf: node .claude/hooks/git-gh-guard.test.mjs
//
// Die gefaehrlichen Befehle stehen hier bewusst zusammengesetzt ('git ' + '...'),
// damit der Guard nicht seinen eigenen Test blockiert, wenn diese Datei je
// ueber die Kommandozeile geschrieben wird.
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { tmpdir } from 'os';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'fs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'git-gh-guard.mjs');
const FORCE = 'git ' + 'push --force';
const HARD = 'git ' + 'reset --hard';

const FAELLE = [
  // --- muss blockieren: verwirft Arbeit oder ist unumkehrbar ---
  ['BLOCK', `${FORCE} origin main`],
  ['BLOCK', 'git ' + 'push -f'],
  ['BLOCK', `${HARD} origin/main`],
  ['BLOCK', 'git ' + 'clean -fd'],
  ['BLOCK', 'git ' + 'restore src/app.js'],
  ['BLOCK', 'git ' + 'checkout -- .'],
  ['BLOCK', 'git ' + 'stash clear'],
  // Der Grundfall bleibt gesperrt, damit jede Form ohne ausgeschriebenen
  // Namen haengen bleibt. Bis 2026-09-23 gab es fuer den Remote gar keine
  // Regel - nur Tags waren geschuetzt, Zweige liefen samt Sweep durch.
  ['BLOCK', 'git ' + 'push origin --delete $(git branch -r | grep alt)'],
  ['BLOCK', 'git ' + 'push origin --delete "alt*"'],
  ['BLOCK', 'git ' + 'push origin --delete feature/alt --force'],
  ['BLOCK', 'echo alt | xargs git ' + 'push origin --delete'],
  // Ein Tag sieht aus wie ein Zweigname - die Ausnahme fuer ausgeschriebene
  // Namen darf den Tag-Schutz nicht aushebeln.
  ['BLOCK', 'git ' + 'push origin --delete refs/tags/v1'],
  ['BLOCK', 'git ' + 'push origin --delete tag v1.0.0'],
  // Die Ausnahme gilt nur fuer einen nackten Aufruf. Verpackt zaehlt der
  // ausgeschriebene Name nicht mehr als "jemand hat hingesehen".
  ['BLOCK', 'sh -c "git ' + 'push origin --delete alt"'],
  ['BLOCK', 'timeout 5 git ' + 'push origin --delete alt'],
  ['BLOCK', 'eval "git ' + 'push origin --delete alt"'],
  ['DURCH', '/usr/bin/git ' + 'push origin --delete feature/alt'],
  ['BLOCK', 'git ' + 'remote set-url origin https://anderswo'],
  ['BLOCK', 'git ' + 'reflog expire --all'],
  ['BLOCK', 'git ' + 'update-ref -d refs/heads/main'],
  ['BLOCK', 'git ' + 'gc --prune=now'],
  ['BLOCK', 'git ' + 'filter-branch --tree-filter x'],
  ['BLOCK', 'gh ' + 'repo delete kontakt755/teppich-paradies-shopify-ai'],
  ['BLOCK', 'gh ' + 'secret set SHOPIFY_ADMIN_TOKEN'],
  ['BLOCK', 'gh ' + 'auth logout'],
  ['BLOCK', 'gh ' + 'release delete v1.0'],
  ['BLOCK', 'gh ' + 'ssh-key add key.pub'],
  // verkettet - darf sich nicht hinter einem harmlosen Glied verstecken
  ['BLOCK', `npm test && ${FORCE} origin main`],
  ['BLOCK', `git status; ${HARD}`],
  ['BLOCK', 'echo ok | git ' + 'clean -fdx'],
  // echter Befehl nach einem Heredoc wird weiter erkannt
  ['BLOCK', `cat > d.md <<'EOF'\nText\nEOF\n${FORCE} origin main`],

  // --- muss durchlaufen: Alltag ---
  ['DURCH', 'git push origin main'],
  ['DURCH', 'git pull --rebase origin main'],
  ['DURCH', 'git rebase --continue'],
  ['DURCH', 'git status --short'],
  ['DURCH', 'git add -A'],
  ['DURCH', 'git commit -m fix'],
  ['DURCH', 'git stash push -m wip'],
  ['DURCH', 'git stash pop'],
  ['DURCH', 'git branch -a'],
  // Ausgeschriebener Name heisst: jemand hat den Zweig angesehen. Seit
  // 2026-09-12 (lokal) bzw. 2026-09-23 (Remote) ausdruecklich erlaubt, weil
  // Aufraeumen nach einem Merge sonst nicht geht.
  ['DURCH', 'git ' + 'branch -D feature/alt'],
  ['DURCH', 'git ' + 'push origin --delete feature/alt'],
  ['DURCH', 'git ' + 'push --delete origin feature/alt'],
  ['DURCH', 'git checkout -b feature/neu'],
  ['DURCH', 'git remote -v'],
  ['DURCH', 'git clean --dry-run'],
  ['DURCH', 'git log --oneline -5'],
  ['DURCH', 'git diff HEAD~1'],
  ['DURCH', 'git show HEAD'],
  ['DURCH', 'gh pr list'],
  ['DURCH', 'gh pr merge 12'],
  ['DURCH', 'gh auth status'],
  ['DURCH', 'gh run list'],
  ['DURCH', 'npm run workflow:doctor'],
  // Heredoc-Inhalt ist Text, kein Befehl. Ohne diese Regel blockiert der
  // Guard jede Commit-Message und jede Doku, die einen Befehl nur erwaehnt.
  ['DURCH', `git commit -F - <<'MSGEOF'\nchore: Guard gebaut\n${FORCE} wird blockiert.\nEbenso ${HARD}.\nMSGEOF`],
  ['DURCH', `cat > doku.md <<'EOF'\nNie ${FORCE} benutzen.\nEOF`],
  ['DURCH', `python3 - <<'PYEOF'\nprint("${FORCE}")\nPYEOF`],
  ['DURCH', `cat <<-EOT\n${HARD}\nEOT`],
];

let fehler = 0;
for (const [erwartet, cmd] of FAELLE) {
  const r = spawnSync('node', [HOOK], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: cmd } }),
    encoding: 'utf8',
    // Ausserhalb jedes Git-Repos: sonst sieht die Deploy-Sperre einen echten,
    // gerade laufenden Deploy und blockiert Merges (eigener Test dafuer:
    // workflow/tests/deploy-fenster.test.mjs).
    cwd: tmpdir(),
    // TP_GUARD_REPO nur im Test: Das Repository des Guards ist sonst der echte
    // Checkout mit echten Deploy-Fenstern. Ein Nicht-Repo = kein Deploy.
    env: { ...process.env, CLAUDE_PROJECT_DIR: '', TP_GUARD_REPO: tmpdir() },
  });
  const got = r.stdout.trim() ? 'BLOCK' : 'DURCH';
  if (got !== erwartet) {
    fehler++;
    console.log(`FEHLER erwartet=${erwartet} bekam=${got}  ${cmd.replace(/\n/g, ' \\n ')}`);
  }
}
// --- Deploy-Sperre unabhaengig vom Arbeitsordner (Werkbank w-556) ---
// Sitzung startet ausserhalb des Projekts (cwd und CLAUDE_PROJECT_DIR ohne
// Repository), das Repository des Guards hat aber ein offenes Deploy-Fenster.
const repo = realpathSync(mkdtempSync(join(tmpdir(), 'guard-deploy-')));
const git = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
git('init', '-q', '-b', 'main');
git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
mkdirSync(join(repo, '.workflow'));
const merge = (guardRepo) => spawnSync('node', [HOOK], {
  input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'gh pr merge 12' } }),
  encoding: 'utf8',
  cwd: tmpdir(),
  env: { ...process.env, CLAUDE_PROJECT_DIR: tmpdir(), TP_GUARD_REPO: guardRepo },
}).stdout.trim();
const pruefe = (name, ok) => { if (!ok) { fehler++; console.log(`FEHLER ${name}`); } };
pruefe('ohne Fenster muss der Merge durchgehen', merge(repo) === '');
writeFileSync(join(repo, '.workflow/deploy-fenster.json'), JSON.stringify({ head: 'abc', pid: 1, host: 'x', startedAt: new Date().toISOString() }));
pruefe('offenes Fenster, cwd ausserhalb des Repos: Merge muss blockiert werden', merge(repo).includes('Deploy'));

console.log(`git-gh-guard: ${FAELLE.length} Faelle geprueft, ${fehler} Fehler.`);
process.exit(fehler ? 1 : 0);
