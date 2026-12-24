// Tests fuer scripts/vertraulich-guard.mjs. Alle Namen, Nummern und Preise sind frei erfunden.
// vertraulich-guard: Betraege erfunden
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERFUNDEN, main, neueZeilen } from '../../scripts/vertraulich-guard.mjs';
import { SCHRITTE, bericht as pruefenBericht } from '../../scripts/pruefen.mjs';

const SKRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/vertraulich-guard.mjs');
const NAMEN = ['Quastenwerk', 'Zwirnhölter & Söhne GmbH', 'Q-Lana', 'QXV'];

/** Frisches Repository mit origin/main und einem Zweig, dazu ein eigener Privatordner. */
function aufbau(t, { eigen = { namen: NAMEN }, roh = null } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-vertraulich-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo'); const privat = path.join(dir, 'privat');
  fs.mkdirSync(repo); fs.mkdirSync(privat);
  if (roh !== null || eigen) fs.writeFileSync(path.join(privat, 'vertraulich-guard.json'), roh ?? JSON.stringify(eigen));
  const basis = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:GIT_|TP_|CI$|GITHUB_|INIT_CWD$)/.test(k)));
  const env = { ...basis, TP_PRIVAT_DIR: privat, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, env, encoding: 'utf8' });
  const schreibe = (datei, text) => { fs.mkdirSync(path.dirname(path.join(repo, datei)), { recursive: true }); fs.writeFileSync(path.join(repo, datei), text); };
  const commit = (dateien, text = 'Aenderung') => { for (const [d, i] of Object.entries(dateien)) { schreibe(d, i); git('add', '--', d); } git('commit', '-q', '--allow-empty', '-m', text); };
  git('init', '-q', '-b', 'main');
  // Was schon auf main steht, ist kein neuer Fund.
  commit({ 'alt.md': 'Quastenwerk steht schon da\n' }, 'Start');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '-b', 'thema');
  const lauf = (args = [], mehr = {}) => {
    const r = spawnSync(process.execPath, [SKRIPT, ...args], { cwd: repo, env: { ...env, ...mehr }, encoding: 'utf8' });
    return { code: r.status, aus: r.stdout + r.stderr };
  };
  // Ohne eigenen Prozess: viele kurze Texte hintereinander.
  const text = (s) => { const f = path.join(dir, 'text.md'); fs.writeFileSync(f, s); const r = main(['--text', f], { env, cwd: repo }); return { code: r.exitCode, aus: r.text }; };
  return { dir, repo, privat, git, schreibe, commit, lauf, text };
}

test('sauberer Zweig: Exit 0, alte Zeilen auf main zaehlen nicht', (t) => {
  const a = aufbau(t);
  a.commit({ 'neu.md': 'Lieferant A liefert am 15.01.\n' });
  const { code, aus } = a.lauf();
  assert.equal(code, 0, aus);
  assert.match(aus, /1 Commits und Arbeitskopie geprueft, \d+ Namen, 0 Fehler/);
  assert.doesNotMatch(aus, /HINWEIS/);
});

test('Name im Diff: Exit 1 mit Datei, Zeile und Art', (t) => {
  const a = aufbau(t);
  a.commit({ 'docs/neu.md': 'eins\nzwei\nAnruf bei quastenwerk.\n' });
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /FEHLER {2}docs\/neu\.md:3 \(Commit [0-9a-f]{9}\): Lieferantenname – „quastenwerk“/);
});

test('Name in einem alten Commit des Zweigs, spaeter entfernt: weiter ein Fehler', (t) => {
  const a = aufbau(t);
  a.commit({ 'neu.md': 'Quastenwerk\n' });
  a.commit({ 'neu.md': 'Lieferant A\n' });
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /neu\.md:1 \(Commit/);
});

test('Commit-Text, Dateiname und Zweigname zaehlen mit', (t) => {
  const a = aufbau(t);
  a.commit({ 'preise-quastenwerk.md': 'leer\n' }, 'Neue Preise\n\nAbsprache mit Quastenwerk');
  a.git('checkout', '-q', '-b', 'claude/quastenwerk-import');
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /FEHLER {2}Commit-Text [0-9a-f]{9}:3: Lieferantenname/);
  assert.match(aus, /FEHLER {2}Dateiname preise-quastenwerk\.md/);
  assert.match(aus, /FEHLER {2}Zweigname: Lieferantenname/);
});

test('noch nicht eingecheckt: geaenderte und neue Dateien zaehlen, Binaerdateien nicht', (t) => {
  const a = aufbau(t);
  a.schreibe('alt.md', 'Quastenwerk steht schon da\nQXV neu\n');
  a.schreibe('ganz neu/ä.md', 'Quastenwerk\n');
  a.schreibe('bild.bin', Buffer.from('\0Quastenwerk'));
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /alt\.md:2 \(nicht eingecheckt\)/);
  assert.match(aus, /ganz neu\/.*\.md:1 \(nicht eingecheckt\)/);
  assert.match(aus, /, 2 Fehler,/);
});

test('Merge: nur die eigene Konfliktloesung zaehlt', (t) => {
  const a = aufbau(t);
  a.commit({ 'alt.md': 'Zweigfassung\n' });
  a.git('checkout', '-q', 'main');
  a.commit({ 'alt.md': 'Mainfassung\n', 'main.md': 'Quastenwerk von main\n' });
  a.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  a.git('checkout', '-q', 'thema');
  assert.throws(() => a.git('merge', '-q', 'main'));
  a.schreibe('alt.md', 'geloest mit QXV\n');
  a.git('add', '--', 'alt.md');
  a.git('commit', '-q', '-m', 'Merge');
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /alt\.md:1 \(Commit/);
  assert.match(aus, /, 1 Fehler,/);
});

test('Schreibweisen: Mehrwortname, Umlaut, Bindestrich, Genitiv, camelCase, Umbruch - aber nur ganze Woerter', (t) => {
  const a = aufbau(t);
  const { text } = a;
  for (const s of ['bei Zwirnhölter & Söhne', 'ZWIRNHOELTER & SOEHNE GmbH', 'zwirnhoelter-soehne.example', 'Zwirnho\u0308lter  So\u0308hne',
    'Quastenwerks Preise', 'ladeQuastenwerkPreise()', 'quastenwerk_plan', 'Q-Lana', 'QLana', 'q lana', 'QXV', 'Anruf bei Zwirnhölter &\n * Söhne heute']) {
    const r = text(s);
    assert.equal(r.code, 1, `nicht gefunden: ${s}\n${r.aus}`);
    assert.match(r.aus, /, 1 Fehler,/, s);
  }
  for (const s of ['Quastenwerkstatt', 'Zwirnhölter allein', 'Söhne', 'qxv klein', 'AQXVB', 'Zwirnhölter\n\nSöhne']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}`);
});

test('Ausnahme: oeffentliche Marke ist kein Fund, ein laengerer Name mit ihr schon', (t) => {
  const a = aufbau(t, { eigen: { namen: ['Quastenwerk', 'Quastenwerk Logistik'], ausnahmen: ['Quastenwerk'] } });
  a.commit({ 'neu.md': 'Marke Quastenwerk\n' });
  assert.equal(a.lauf().code, 0);
  a.commit({ 'neu2.md': 'Spedition Quastenwerk Logistik\n' });
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /neu2\.md:1/);
  assert.match(aus, /, 1 Fehler,/);
});

test('Namen kommen auch aus Stammdaten, weiterer Liste, Masstepich-Konfiguration und TP_LIEFERANTEN_NAMEN', (t) => {
  const a = aufbau(t, { eigen: null });
  fs.mkdirSync(path.join(a.privat, 'lieferanten')); fs.mkdirSync(path.join(a.privat, 'kettelservice'));
  fs.writeFileSync(path.join(a.privat, 'lieferanten/stammdaten.json'), JSON.stringify({ lieferanten: { A: { anzeigename: 'Fadenberg (Kordelux)' } } }));
  fs.writeFileSync(path.join(a.privat, 'lieferanten/weitere-namen.json'), JSON.stringify({ namen: ['Noppenthal'] }));
  fs.writeFileSync(path.join(a.privat, 'kettelservice/masstepich-konfig.json'), JSON.stringify({ lieferantennamen: ['Florhaus'] }));
  a.commit({ 'neu.md': 'Fadenberg\nKordelux\nNoppenthal\nFlorhaus\nQuastenwerk\n' });
  assert.match(a.lauf().aus, /, 4 Fehler,/);
  assert.match(a.lauf([], { TP_LIEFERANTEN_NAMEN: 'Quastenwerk' }).aus, /, 1 Namen, 1 Fehler,/);
});

test('fehlende Liste: deutlich gemeldet, Exit 0; feste Muster gelten weiter', (t) => {
  const a = aufbau(t, { eigen: null });
  a.commit({ 'neu.md': 'Quastenwerk\n' });
  const ohne = a.lauf();
  assert.equal(ohne.code, 0, ohne.aus);
  assert.match(ohne.aus, /HINWEIS Namenspruefung uebersprungen: keine Namensliste/);
  a.commit({ 'neu2.md': 'EK 12,50 € je m²\n' });
  assert.equal(a.lauf().code, 1);
});

test('kaputte Liste: Hinweis und Exit 0, kein Absturz; die uebrigen Listen gelten weiter', (t) => {
  for (const roh of ['{kaputt', 'null', '[]', '{"namen": "Quastenwerk"}', '{"namen": [1, null, ""]}']) {
    const a = aufbau(t, { roh });
    a.commit({ 'neu.md': 'Quastenwerk\n' });
    const { code, aus } = a.lauf();
    assert.equal(code, 0, `${roh}\n${aus}`);
    assert.match(aus, /HINWEIS Namens/);
  }
  const a = aufbau(t);
  fs.mkdirSync(path.join(a.privat, 'lieferanten'));
  fs.writeFileSync(path.join(a.privat, 'lieferanten/stammdaten.json'), '{"lieferanten": {"A": null, "B": 7}}');
  a.commit({ 'neu.md': 'Quastenwerk\n' });
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /HINWEIS Namensliste ohne Lieferanten: stammdaten\.json/);
});

test('kaputte Ausnahmen: Namenstreffer nur als Hinweis, sonst waere jede oeffentliche Marke ein Fehler', (t) => {
  const a = aufbau(t, { eigen: { namen: ['Quastenwerk'], ausnahmen: 'Quastenwerk' } });
  a.commit({ 'neu.md': 'Quastenwerk\n' });
  const { code, aus } = a.lauf();
  assert.equal(code, 0, aus);
  assert.match(aus, /HINWEIS Ausnahmen kaputt/);
  assert.match(aus, /HINWEIS {2}neu\.md:1/);
});

test('Einkaufspreise und Saetze mit Betrag: Fehler; Verkaufspreise, 0 Euro, Datum und CSS-Klassen nicht', (t) => {
  const a = aufbau(t);
  const { text } = a;
  for (const s of ['EK 12,50 €', '12,50 € EK', 'ek: 12.50', 'const KETTEL_SOLLSATZ = 7.77;', 'sollsatzJeMeter = 7.77', 'Einkaufspreis je m² 9,80', 'vereinbart sind 7,77 €/m',
    'Satz von 7,77 je lfm', '7,77 €/lfm als vereinbarter Satz', 'rund 40 € im Einkauf', 'Einkaufssätze: 7,77 und 8,88']) assert.equal(text(s).code, 1, `nicht gefunden: ${s}`);
  for (const s of ['Teppich 49,90 €/m²', 'Einkauf nicht als 0 Euro', 'EK ab 15.01. neu', 'class="tp-ek__preis">20,90 €', 'Satz mit 3 Wörtern', 'vereinbart am 12.01.2027', 'Einkauf seit 2026']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}\n${text(s).aus}`);
});

test('Kennzeichnung "erfunden" gilt fuer Betraege (auch in aelteren Commits), nie fuer Namen', (t) => {
  const a = aufbau(t);
  a.commit({ 'tests/x.test.mjs': 'EK 12,50 €\n' });
  assert.equal(a.lauf().code, 1);
  a.commit({ 'tests/x.test.mjs': `// ${ERFUNDEN}\nEK 12,50 €\n` });
  const { code, aus } = a.lauf();
  assert.equal(code, 0, aus);
  assert.match(aus, /HINWEIS 1 Betraege in Dateien, die als erfunden gekennzeichnet sind/);
  a.commit({ 'tests/x.test.mjs': `// ${ERFUNDEN}\nEK 12,50 €\nQuastenwerk\n` });
  assert.equal(a.lauf().code, 1);
});

test('Hinweise ohne Abbruch: Nummern in Tests, Modellkennung ausserhalb von Co-Authored-By', (t) => {
  const a = aufbau(t);
  a.commit({ 'tests/x.test.mjs': 'AG 777\nAG912 und AG000\n', 'docs/x.md': 'AG778\n' }, 'Text\n\ngeprueft mit Opus 9.9\n\nCo-Authored-By: Claude Opus 9.9 <noreply@example.com>');
  const { code, aus } = a.lauf();
  assert.equal(code, 0, aus);
  assert.match(aus, /HINWEIS {2}tests\/x\.test\.mjs:1 .*nummer im Test/);
  assert.match(aus, /HINWEIS {2}Commit-Text [0-9a-f]{9}:3: Modellkennung/);
  assert.match(aus, /0 Fehler, 2 Hinweise/);
});

test('in der CI steht der Fund nie im Klartext, auch nicht ueber den Dateinamen', (t) => {
  const a = aufbau(t);
  a.commit({ 'quastenwerk.md': 'x\n', 'neu.md': 'Quastenwerk EK 12,50 €\n' });
  const { code, aus } = a.lauf([], { CI: 'true' });
  assert.equal(code, 1);
  assert.match(aus, /neu\.md:1/);
  assert.doesNotMatch(aus, /quastenwerk|12,50/i);
});

test('ohne origin/main (flacher Klon): Hinweis und Exit 0; falscher Aufruf: Exit 2', (t) => {
  const a = aufbau(t);
  a.git('update-ref', '-d', 'refs/remotes/origin/main');
  const { code, aus } = a.lauf();
  assert.equal(code, 0);
  assert.match(aus, /HINWEIS Zweig nicht geprueft: origin\/main fehlt/);
  assert.equal(a.lauf(['--gibtsnicht']).code, 2);
  assert.equal(a.lauf(['--text']).code, 2);
  assert.equal(a.lauf(['--text', path.join(a.dir, 'fehlt.md')]).code, 2);
});

test('neueZeilen: eine geloeschte Zeile "-- x" oder neue Zeile "++ x" verwirrt die Zaehlung nicht', () => {
  const diff = ['diff --git a/a.md b/a.md', '--- a/a.md', '+++ b/a.md', '@@ -3 +3,2 @@ kopf', '--- alt', '+++ neu', '+zwei', '\\ No newline at end of file'].join('\n');
  assert.deepEqual([...neueZeilen(diff)], [['a.md', [{ nr: 3, text: '++ neu' }, { nr: 4, text: 'zwei' }]]]);
});

test('Schreibweisen des Einkaufspreises: je Form ein Treffer', (t) => {
  const { text } = aufbau(t);
  for (const s of ['EK-Preis 12,50 €', 'Netto-EK 12,50 €', 'EKs 12,50 €', 'Einkaufspreis 1.250,00 €', 'EK 1.250,00', 'EK 1.250 €', 'vereinbart sind 1.250,00 €', 'ek_preis: 12.50', 'EK_PREIS = 12.50',
    'Ketteln kostet 7,77 EUR', 'Der Kettler nimmt 7,77 €/m', 'Lieferant A berechnet uns 7,77 € je m²']) assert.equal(text(s).code, 1, `nicht gefunden: ${s}`);
  for (const s of ['Das Muster kostet 7,77 EUR', 'Versand kostet 1.250,00 €', 'class="tp-ek">20,90 €', '„49 €“, Ein-Satz-Hinweis']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}\n${text(s).aus}`);
});

test('"ek" als Variable in gekuerztem Theme-JavaScript ist kein Einkaufspreis, in anderem Code schon', (t) => {
  const a = aufbau(t);
  const zeile = "var h=z(8,17),ek=z(.36,.5),n=z(-.1,.1);g.lineTo(x+q*12.62,t+l*.88);\n";
  a.commit({ 'assets/tp-beispiel.js': zeile });
  const frei = a.lauf();
  assert.equal(frei.code, 0, frei.aus);
  a.commit({ 'operations/lib/beispiel.mjs': zeile });
  assert.match(a.lauf().aus, /, 1 Fehler,/);
  a.commit({ 'assets/tp-beispiel2.js': '// EK 12,50 €\n' });
  assert.match(a.lauf().aus, /, 2 Fehler,/, 'gross geschrieben zaehlt auch im Theme');
});

test('Treffer im Klartext: Warnung, die Ausgabe nicht zu kopieren; ohne Treffer und in der CI nicht', (t) => {
  const a = aufbau(t);
  assert.doesNotMatch(a.lauf().aus, /nicht in PRs/);
  a.commit({ 'neu.md': 'Quastenwerk\n' });
  assert.match(a.lauf().aus, /Ausgabe nicht in PRs, Issues oder Kommentare kopieren/);
  assert.doesNotMatch(a.lauf([], { CI: 'true' }).aus, /nicht in PRs/);
});

test('pruefen: der Schritt ist nur ein Hinweis - Treffer sichtbar, Ergebnis gruen; andere Schritte blockieren weiter', () => {
  assert.equal(SCHRITTE.find((s) => s.name === 'vertraulich').nurHinweis, true);
  assert.deepEqual(SCHRITTE.filter((s) => s.nurHinweis).map((s) => s.name), ['vertraulich'], 'kein anderer Schritt wird nebenbei weich');
  const v = { name: 'vertraulich', ok: false, ms: 100, nurHinweis: true, grund: 'Exit 1', ausgabe: 'FEHLER  neu.md:1: Lieferantenname\nHINWEIS Zusatz\nfertig' };
  const gruen = pruefenBericht([v, { name: 'tests', ok: true, ms: 1 }]);
  assert.equal(gruen.exitCode, 0);
  assert.match(gruen.text, /^HINWEIS +vertraulich/m);
  assert.match(gruen.text, /FEHLER {2}neu\.md:1: Lieferantenname/);
  assert.match(gruen.text, /HINWEIS Zusatz/);
  assert.match(gruen.text, /Hinweis, nicht blockierend: vertraulich/);
  const rot = pruefenBericht([v, { name: 'tests', ok: false, ms: 1, ausgabe: 'x' }]);
  assert.equal(rot.exitCode, 1);
  assert.match(rot.text, /1 von 2 Schritten fehlgeschlagen/);
  assert.match(pruefenBericht([{ ...v, ausgabe: 'Absturz im Schritt' }]).text, /Absturz im Schritt/);
  const ok = pruefenBericht([{ ...v, ok: true, ausgabe: 'HINWEIS Namenspruefung uebersprungen' }]);
  assert.match(ok.text, /^OK +vertraulich/m);
  assert.match(ok.text, /HINWEIS Namenspruefung uebersprungen/);
});
