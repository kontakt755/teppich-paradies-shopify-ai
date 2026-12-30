// Tests fuer scripts/vertraulich-guard.mjs. Alle Namen, Nummern und Preise sind frei erfunden.
// vertraulich-guard: Betraege erfunden
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUSNAHMEN, AUSNAHME_REGELN, ERFUNDEN, main, neueZeilen } from '../../scripts/vertraulich-guard.mjs';
import { SCHRITTE, bericht as pruefenBericht } from '../../scripts/pruefen.mjs';

const SKRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/vertraulich-guard.mjs');
const NAMEN = ['Quastenwerk', 'Zwirnhölter & Söhne GmbH', 'Q-Lana', 'QXV'];

/** Aus Teilen gebaut, damit der Guard nicht an dieser Datei anschlaegt. */
const ADS_KONTO = ['987', '000', '1234'].join('-');
const HAENDLERKONTO = '90000012345';

/** Private Quellen mit erfundenen Kunden; Rufnummern aus den fuer Beispiele reservierten Bereichen. */
const KUNDEN = {
  'kunden/kunden.json': { kunden: [
    { name: 'Quirina Zwirnfeld', email: 'q.zwirnfeld@webkante.invalid', telefon: '+49 171 3920012', anschrift: { name: 'Quirina Zwirnfeld', strasse: 'Quastenallee 12a', telefon: null }, weitereAnschriften: [{ name: 'Frau Odila Maria Florhuber', strasse: 'Am Noppenweg 7' }] },
    { name: 'Test Kunde', email: 'laden@teppich-paradies.net', telefon: '03301 573 37 20', anschrift: { strasse: 'Saarlandstraße 73-81' }, weitereAnschriften: [{ name: 'Packstation Leser', strasse: 'Packstation 104' }] },
  ] },
  'bestelluebersicht/orders.json': { orders: [{ email: 'odo@garnrolle.invalid', phone: null, customer: { displayName: 'Odo Kettelbein' }, shippingAddress: { name: 'Odo Kettelbein', address1: 'Spulengasse', address2: '4', phone: '03023125014' } }] },
  'lieferanten/stammdaten.json': { lieferanten: { A: { anzeigename: 'Quastenwerk', kundennummer: 'QZ070' }, B: { anzeigename: 'Quastenwerk', kundennummer: 4711 } } },
  'belege-archiv/2026/11/manifest.json': { belege: [{ rechnungsnummer: '987650012' }, { rechnungsnummer: 'QR/2026-90071' }, { rechnungsnummer: '70012' }, { rechnungsnummer: '20261103' }] },
};

/** Frisches Repository mit origin/main und einem Zweig, dazu ein eigener Privatordner. */
function aufbau(t, { eigen = { namen: NAMEN, kontonummern: [ADS_KONTO, HAENDLERKONTO] }, roh = null, privatDaten = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-vertraulich-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo'); const privat = path.join(dir, 'privat');
  fs.mkdirSync(repo); fs.mkdirSync(privat);
  if (roh !== null || eigen) fs.writeFileSync(path.join(privat, 'vertraulich-guard.json'), roh ?? JSON.stringify(eigen));
  for (const [d, i] of Object.entries(privatDaten)) { fs.mkdirSync(path.dirname(path.join(privat, d)), { recursive: true }); fs.writeFileSync(path.join(privat, d), typeof i === 'string' ? i : JSON.stringify(i)); }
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
  const a = aufbau(t, { privatDaten: KUNDEN });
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

// ---------------------------------------------------------------- Kundendaten und eigene Nummern (nur mit privaten Daten)

test('Kundenabgleich: Name, Mail, Telefon und Anschrift in ueblichen Schreibweisen; der Wert steht nie in der Ausgabe', (t) => {
  const { text } = aufbau(t, { privatDaten: KUNDEN });
  for (const [s, art] of [
    ['Beispiel: Quirina Zwirnfeld', 'Kundenname'], ['suche "zwirnfeld quirina"', 'Kundenname'], ['Zwirnfeld, Quirina', 'Kundenname'], ['quirina_zwirnfeld.pdf', 'Kundenname'],
    ['Odila Maria Florhuber', 'Kundenname'], ['Odila Florhuber', 'Kundenname'], ['Anruf bei Quirina\n// Zwirnfeld heute', 'Kundenname'], ['ODO KETTELBEIN', 'Kundenname'],
    ['von Q.Zwirnfeld@Webkante.invalid', 'Kunden-Mailadresse'], ['odo@garnrolle.invalid', 'Kunden-Mailadresse'],
    ['0171 / 392 00 12', 'Kunden-Telefonnummer'], ['https://wa.me/491713920012', 'Kunden-Telefonnummer'], ['0049 171 3920012', 'Kunden-Telefonnummer'], ['Nr. 5 030 23125-014', 'Kunden-Telefonnummer'],
    ['Quastenallee 12 A', 'Kundenanschrift'], ['16515, quastenallee 12a', 'Kundenanschrift'], ['Spulengasse 4', 'Kundenanschrift'], ['Am Noppenweg 7', 'Kundenanschrift'],
  ]) {
    const { code, aus } = text(s);
    assert.equal(code, 1, `nicht gefunden: ${s}\n${aus}`);
    assert.match(aus, new RegExp(`FEHLER {2}Text:1: ${art} \\(.*Wert nicht angezeigt\\)`), s);
    assert.doesNotMatch(aus, /zwirnfeld|florhuber|kettelbein|3920012|23125|quastenallee|noppenweg|spulengasse/i, s);
  }
});

test('Kundenabgleich: einzelne Namen, andere Hausnummern, Packstation und die eigenen Kontaktdaten sind kein Treffer', (t) => {
  const { text } = aufbau(t, { privatDaten: KUNDEN });
  for (const s of ['Quirina', 'Frau Zwirnfeld', 'Quirina und Zwirnfeld', 'Quirina. Dann kommt Zwirnfeld', 'Quastenallee 12', 'Quastenallee 120a', 'Packstation 104', 'Test Kunde', 'laden@teppich-paradies.net', '03301 573 37 20',
    'Saarlandstraße 73–81', '91713920012345', 'gid://shopify/Order/1713920012999', 'xodo@garnrolle.invalid']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}\n${text(s).aus}`);
});

test('Kundenabgleich im Zweig: Datei, Dateiname und Commit-Text zaehlen, Mitwirkende im Commit nicht', (t) => {
  const a = aufbau(t, { privatDaten: KUNDEN });
  a.commit({ 'tests/x.test.mjs': "name: 'Odo Kettelbein'\n", 'post/odo-kettelbein.md': 'leer\n' }, 'Fall Quirina Zwirnfeld\n\nCo-Authored-By: Odo Kettelbein <odo@garnrolle.invalid>');
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /FEHLER {2}tests\/x\.test\.mjs:1 \(Commit [0-9a-f]{9}\): Kundenname/);
  assert.match(aus, /FEHLER {2}Dateiname post\/.*: Kundenname/);
  assert.match(aus, /FEHLER {2}Commit-Text [0-9a-f]{9}:1: Kundenname/);
  assert.match(aus, /, 3 Fehler,/);
});

const WERTE = /quirina|zwirnfeld|kettelbein|987650012|quastenallee|3920012|392 00/i;

test('kein privater Wert in der Ausgabe, auch wenn eine andere Regel dieselbe Zeile, die Folgezeile oder den Tabellenkopf trifft', (t) => {
  const a = aufbau(t, { privatDaten: KUNDEN });
  for (const s of ['Umsatz Quirina Zwirnfeld 7.700 €', 'Quirina Zwirnfeld EK 12,50 €', 'EK zu 987650012: 12,50 €', '777 Kunden, z. B. 0171 392 00 12', 'Quastenwerk Quirina Zwirnfeld', '| Umsatz Odo Kettelbein |\n|---|\n| 77 € |',
    '| Umsatz Odo | Kettelbein |\n|---|---|\n| 77 € | x |', 'Anruf bei Quirina\nZwirnfeld EK 12,50 €', 'EK 12,50 € Quirina\nZwirnfeld', `Konto ${ADS_KONTO} von Odo Kettelbein`]) {
    const { code, aus } = a.text(s);
    assert.equal(code, 1, aus);
    assert.match(aus, /Wert nicht angezeigt/);
    assert.doesNotMatch(aus, WERTE, s);
    assert.ok(!aus.includes(ADS_KONTO), s);
  }
});

test('kein privater Wert ueber Dateinamen, Fehlertext oder Abbruch', (t) => {
  const a = aufbau(t, { privatDaten: KUNDEN });
  a.commit({ 'post/odo-kettelbein.md': 'EK 12,50 €\n', 'post/quirina.zwirnfeld': 'EK 12,50 €\n', 'quirina/zwirnfeld/x.md': 'EK 12,50 €\n' });
  a.schreibe('neu/Odo Kettelbein.md', 'EK 12,50 €\n');
  for (const argv of [[], ['--bestand']]) {
    const { code, aus } = a.lauf(argv);
    assert.equal(code, 1);
    assert.match(aus, /Dateiname post\/…\.md/);
    assert.match(aus, /post\/…\.md:1/);
    assert.doesNotMatch(aus, WERTE);
  }
  const fehlt = a.lauf(['--text', path.join(a.dir, 'quirina-zwirnfeld.md')]);
  assert.equal(fehlt.code, 2);
  assert.doesNotMatch(fehlt.aus, WERTE);
  // Kein Git-Verzeichnis: Abbruch ohne Meldungstext und Stacktrace.
  const fremd = path.join(a.dir, 'odo-kettelbein'); fs.mkdirSync(fremd);
  const r = spawnSync(process.execPath, [SKRIPT, '--bestand'], { cwd: fremd, env: { ...process.env, TP_PRIVAT_DIR: a.privat, GIT_CEILING_DIRECTORIES: a.dir }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FEHLER Vertraulich-Guard abgebrochen/);
  assert.doesNotMatch(r.stdout + r.stderr, /kettelbein|\n\s+at /i);
});

test('ein fehlerhafter Datensatz: nur er faellt weg, die Zahl wird genannt, nicht der Inhalt', (t) => {
  const kunden = [null, { name: 'Tilda Fadenlos', weitereAnschriften: 7 }, ...KUNDEN['kunden/kunden.json'].kunden];
  const a = aufbau(t, { privatDaten: { ...KUNDEN, 'kunden/kunden.json': { kunden } } });
  const { code, aus } = a.text('Quirina Zwirnfeld');
  assert.equal(code, 1, aus);
  assert.match(aus, /HINWEIS Kundenabgleich: 2 fehlerhafte Datensaetze in kunden\/kunden\.json uebersprungen/);
  assert.doesNotMatch(aus, /tilda|fadenlos/i);
});

test('Kundenabgleich: getrennte Felder, Genitiv, Fettung und Werte ueber den Zeilenumbruch', (t) => {
  const { text } = aufbau(t, { privatDaten: { ...KUNDEN, 'lieferanten/stammdaten.json': { lieferanten: { A: { kundennummer: '907263' }, B: { kundennummer: 4711 } } } } });
  for (const [s, art] of [
    ['{ "vorname": "Quirina", "ort": "x", "nachname": "Zwirnfeld" }', 'Kundenname'], ["nachname: 'Zwirnfeld',\n  vorname: 'Quirina',", 'Kundenname'], ['first_name=Quirina last_name=Zwirnfeld', 'Kundenname'],
    ['| Quirina | Zwirnfeld |', 'Kundenname'], ['1;Zwirnfeld;Quirina;x', 'Kundenname'], ['"Quirina","Zwirnfeld"', 'Kundenname'], ['Quirina Zwirnfelds Teppich', 'Kundenname'], ['**Quirina** Zwirnfeld', 'Kundenname'],
    ['Telefon 0171\n392 00 12', 'Kunden-Telefonnummer'], ['Quastenallee\n12a', 'Kundenanschrift'], ['RE 98765\n0012', 'Rechnungsnummer'], ['RE 987 650 012', 'Rechnungsnummer'], ['RE 987-650-012', 'Rechnungsnummer'],
    ['Nr. 90 72 63', 'eigene Kundennummer'], ['Nr. 907 - 263', 'eigene Kundennummer'], ['Kundennummer:\n4711', 'eigene Kundennummer'],
  ]) {
    const { code, aus } = text(s);
    assert.equal(code, 1, `nicht gefunden: ${s}\n${aus}`);
    assert.match(aus, new RegExp(`FEHLER {2}Text:1: ${art}`), s);
    assert.match(aus, /, 1 Fehler,/, s);
  }
  for (const s of ['vorname: Quirina, nachname: Anders', 'Quirina | Preis | Zwirnfeld', '90 72 64', 'Stand 4711\nweiter']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}`);
});

test('Kundenabgleich: geschuetztes Leerzeichen als Zeichen, HTML-Schreibweise oder Escape', (t) => {
  const { text } = aufbau(t, { privatDaten: KUNDEN });
  for (const l of ['\u00a0', '&nbsp;', '&NBSP;', '&nbsp;&nbsp;', ' &nbsp;', '&#160;', '&#0160;', '&#xA0;', '\\u00a0', '\\xa0']) {
    for (const [s, art] of [
      [`<b>Quirina${l}Zwirnfeld</b>`, 'Kundenname'], [`Zwirnfeld${l}Quirina`, 'Kundenname'], [`Odila${l}Maria${l}Florhuber`, 'Kundenname'],
      [`Quastenallee${l}12a`, 'Kundenanschrift'], [`Tel. 0171${l}392 00 12`, 'Kunden-Telefonnummer'], [`RE 98765${l}0012`, 'Rechnungsnummer'],
    ]) {
      const { code, aus } = text(s);
      assert.equal(code, 1, `nicht gefunden: ${s}\n${aus}`);
      assert.match(aus, new RegExp(`FEHLER {2}Text:1: ${art}`), s);
      assert.doesNotMatch(aus, WERTE, s);
    }
  }
  for (const s of ['Quirina&nbsp;Anders', 'Quirina&nbsp;Preis&nbsp;Zwirnfeld', 'Quirina nbsp Zwirnfeld', 'Quirina&nbsp;12,50&nbsp;€']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}`);
});

test('Spaltenangabe stimmt mit dem Original ueberein, auch nach geschuetztem Leerzeichen, Umlaut und Akzent', (t) => {
  const { text } = aufbau(t, { privatDaten: KUNDEN });
  for (const vorn of ['', 'x ', 'a&nbsp;b ', '&nbsp;&#160;', 'Für Größe\u00a0', 'u\u0308ber e\u0301 ', '\\u00a0', 'zwei\u200b ', '😀 ']) {
    for (const wert of ['Quirina&nbsp;Zwirnfeld', 'Quastenallee 12a', 'q.zwirnfeld@webkante.invalid', '0171 392 00 12']) {
      const { aus } = text(`${vorn}${wert}`);
      assert.match(aus, new RegExp(`\\(Spalte ${vorn.length + 1}, `), `${JSON.stringify(vorn)} ${wert}\n${aus}`);
    }
  }
});

test('Aufschlag auf den UVP in Euro: Fehler; Versandkosten und Verkaufspreis nicht', (t) => {
  const { text } = aufbau(t, { eigen: null });
  for (const s of ['Linie: +7,77 € auf UVP', 'VK = UVP + 7,77 €', 'VK = UVP + (Gebühr netto − Ertrag netto) × 1,19', 'unter 50 € Endpreis +7,77 €']) assert.equal(text(s).code, 1, `nicht gefunden: ${s}`);
  for (const s of ['UVP 77 €', 'UVP 77 €, jetzt 70 €', 'Endpreis inkl. MwSt. 77 € + Versand', 'zzgl. 7,77 € Versand']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}\n${text(s).aus}`);
});

test('private Daten fehlen: Kundenabgleich uebersprungen, Exit unveraendert, kein stilles Gruen', (t) => {
  const a = aufbau(t, { eigen: null });
  a.commit({ 'neu.md': 'Quirina Zwirnfeld, Quastenallee 12a, Kundennummer QZ070\n' });
  for (const env of [{}, { CI: 'true' }]) {
    const { code, aus } = a.lauf([], env);
    assert.equal(code, 0, aus);
    assert.match(aus, /^HINWEIS Kundenabgleich übersprungen: keine privaten Daten$/m);
    assert.match(aus, /^HINWEIS Nummernabgleich übersprungen: keine privaten Daten$/m);
    assert.match(aus, /0 Fehler, 0 Hinweise, ohne Kundenabgleich\.$/m);
  }
  a.commit({ 'neu2.md': 'EK 12,50 €\n' });
  assert.equal(a.lauf().code, 1, 'die festen Muster gelten weiter');
});

test('private Datei kaputt oder nur eine da: Hinweis, kein Absturz, die uebrigen gelten', (t) => {
  const a = aufbau(t, { privatDaten: { ...KUNDEN, 'kunden/kunden.json': '{kaputt', 'belege-archiv/2026/11/manifest.json': '[]' } });
  a.commit({ 'neu.md': 'Odo Kettelbein\n' });
  const { code, aus } = a.lauf();
  assert.equal(code, 1);
  assert.match(aus, /HINWEIS Kundenabgleich ohne kunden\/kunden\.json: Datei kaputt/);
  assert.match(aus, /HINWEIS Nummernabgleich ohne 2026\/11\/manifest\.json: Datei kaputt/);
  const b = aufbau(t, { privatDaten: { 'kunden/kunden.json': KUNDEN['kunden/kunden.json'] } });
  assert.match(b.lauf().aus, /HINWEIS Kundenabgleich unvollstaendig: bestelluebersicht\/orders\.json fehlt/);
});

test('eigene Kundennummer, Rechnungsnummer und Kontonummer: Treffer ohne Wert; kurze Zahlen und Datum nicht', (t) => {
  const { text } = aufbau(t, { privatDaten: KUNDEN });
  for (const [s, art] of [['Kd.-Nr. QZ070', 'eigene Kundennummer'], ['Rechnung 208415QZ070 / 11.11.', 'eigene Kundennummer'], ['Kundennummer: 4711', 'eigene Kundennummer'],
    ['RE 987650012 abzgl.', 'Rechnungsnummer'], ['qr-2026-90071.pdf', 'Rechnungsnummer'], [`Kampagne ${ADS_KONTO}`, 'Nummer des Werbe- oder Haendlerkontos'], [ADS_KONTO.replaceAll('-', ''), 'Nummer des Werbe- oder Haendlerkontos'], [HAENDLERKONTO, 'Nummer des Werbe- oder Haendlerkontos']]) {
    const { code, aus } = text(s);
    assert.equal(code, 1, `nicht gefunden: ${s}\n${aus}`);
    assert.match(aus, new RegExp(`FEHLER {2}Text:1: ${art}`), s);
    assert.doesNotMatch(aus, /QZ070|987650012|90071/i, s);
  }
  for (const s of ['4711 Stück', '70012', 'Stand 2026-11-03', 'id 9876500123']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}\n${text(s).aus}`);
});

test('fehlendes Feld kontonummern wird gemeldet', (t) => {
  assert.match(aufbau(t, { eigen: { namen: NAMEN } }).lauf().aus, /HINWEIS Werbe- und Haendlerkonto nicht geprueft: Feld kontonummern fehlt/);
});

// ---------------------------------------------------------------- feste Muster (auch in der CI)

test('Einkauf, EK oder Coupon mit Faktor oder Prozentsatz: Fehler', (t) => {
  const { text } = aufbau(t, { eigen: null });
  for (const s of ['Verkaufspreis = Einkauf × 1,7', 'VK = EK * 1.7', 'EK x 1,7', 'EK × 3', '1,7 × Coupon', 'Faktor 1,7 auf den Einkauf', 'Einkauf mit 40 % Aufschlag', 'EK + 35 %', 'EK / 0,6', 'Coupon-Preis geteilt durch 0,6',
    'das 1,7-fache vom EK', 'Couponpreis der Liste × (1 + Zuschlag) × 1,7', 'Rabatte 5–15 % unabhängig vom EK', 'Couponpreis 7,77 €/m²', 'Netto-EK × 1,7']) {
    const { code, aus } = text(s);
    assert.equal(code, 1, `nicht gefunden: ${s}\n${aus}`);
    assert.match(aus, /, 1 Fehler,/, s);
  }
  for (const s of ['Einkauf netto × 1,19 = brutto', 'EK zzgl. 19 %', 'Einkauf: Probestück 2 × 1 m', 'Einkauf 200 × 300 cm', 'Einkauf seit 2026-11-05', '--tp-ek-soft: rgb(1 2 3 / 0.08)', 'Rabatt 10 % auf Sisal', 'Einkauf offen, 100 % geprüft', 'ek * 100'])
    assert.equal(text(s).code, 0, `falscher Treffer: ${s}\n${text(s).aus}`);
});

test('Nummer eines Werbe- oder Haendlerkontos: Fehler auch ohne private Liste', (t) => {
  const { text } = aufbau(t, { eigen: null });
  for (const s of [`Google-Ads-Konto ${ADS_KONTO}`, `Konto \`${ADS_KONTO}\``, `${ADS_KONTO} (Ads)`, `customers/${ADS_KONTO.replaceAll('-', '')}/campaigns`, `Merchant-Center-Konto ${HAENDLERKONTO}`]) assert.equal(text(s).code, 1, `nicht gefunden: ${s}`);
  for (const s of ['Konto 123-456-7890', 'https://support.google.com/google-ads/answer/10995103', 'https://support.google.com/merchants/answer/14949917']) assert.equal(text(s).code, 0, `falscher Treffer: ${s}`);
});

test('Umsatz, Bestellzahl und Budget mit Zahl: Hinweis in Doku und Texten, Exit 0, nicht in Programmcode', (t) => {
  const a = aufbau(t, { eigen: null });
  const treffer = ['Umsatz 7.700 € netto', '7.700 € Umsatz', 'Tagesbudget 77 €', '77 € am Tag', '777 bezahlte Bestellungen', '777 Musterkunden', '7 Bestellungen im Monat', 'Rohertrag mindestens 77 %', '77,70 € Kosten, 777 Klicks', '| Bestellungen gesamt | 77 |'];
  for (const s of treffer) {
    const { code, aus } = a.text(s);
    assert.equal(code, 0, aus);
    assert.match(aus, /HINWEIS {2}Text:1: Umsatz, Bestellzahl oder Budget mit Zahl/, `nicht gefunden: ${s}`);
  }
  for (const s of ['Umsatz 0 € wird erklärt', 'Mindestumsatz 200.000 €', 'letzte 50 Bestellungen', 'Ordner „04 Bestellungen“', 'nach 30 Sekunden', '12 Testbestellungen', 'Teppich 77 €'])
    assert.match(a.text(s).aus, /0 Fehler, 0 Hinweise/, `falscher Treffer: ${s}`);
  a.commit({ 'lib/x.mjs': `// ${treffer[0]}\n` });
  assert.match(a.lauf().aus, /0 Hinweise/);
  a.commit({ 'docs/x.md': `${treffer[0]}\n`, 'daten/x.json': `{"a": "${treffer[1]}"}\n` });
  assert.match(a.lauf().aus, /0 Fehler, 2 Hinweise/);
});

test('Tabelle mit Umsatz-, Bestell- oder Budgetspalte: ein Hinweis je Tabelle, auch in CSV', (t) => {
  const a = aufbau(t, { eigen: null });
  a.commit({
    'docs/x.md': 'Text\n\n| Produkt | Bestellungen |\n|---|---:|\n| A | – |\n| B | 77 |\n| C | 78 |\n\n| Farbe | Breite |\n|---|---|\n| rot | 400 |\n\n| Bereich | Kosten |\n|---|---|\n| Test | 0 € |\n',
    'daten/k.csv': 'Kampagne,Budget\nA,77\nB,78\n',
  });
  const { code, aus } = a.lauf();
  assert.equal(code, 0, aus);
  assert.match(aus, /docs\/x\.md:6 .*Tabelle mit Umsatz, Bestellzahl oder Budget – „Spalte Bestellungen“/);
  assert.match(aus, /daten\/k\.csv:2 .*„Spalte Budget“/);
  assert.match(aus, /0 Fehler, 2 Hinweise/);
});

test('--bestand prueft alle eingecheckten Dateien; in der CI nur Anzahl je Regel, keine Fundstellen', (t) => {
  const a = aufbau(t, { privatDaten: KUNDEN });
  a.commit({ 'docs/x.md': 'Odo Kettelbein\nEinkauf × 1,7\n' });
  const lokal = a.lauf(['--bestand']);
  assert.equal(lokal.code, 1);
  assert.match(lokal.aus, /FEHLER {2}alt\.md:1: Lieferantenname/, 'auch was schon auf main steht');
  assert.match(lokal.aus, /FEHLER {2}docs\/x\.md:2: Einkauf mit Faktor/);
  assert.match(lokal.aus, /FEHLER {2}Bestand: 1 × Kundendaten und eigene Nummern/);
  const ci = a.lauf(['--bestand'], { CI: 'true' });
  assert.equal(ci.code, 1);
  assert.match(ci.aus, /FEHLER {2}Bestand: 1 × Einkauf mit Faktor/);
  assert.doesNotMatch(ci.aus, /x\.md|alt\.md|Kettelbein/);
});

test('flacher Klon (CI): die festen Muster laufen ueber den Bestand', (t) => {
  const a = aufbau(t, { eigen: null });
  a.commit({ 'docs/x.md': 'Einkauf × 1,7\nUmsatz 7.700 €\n' });
  a.git('update-ref', '-d', 'refs/remotes/origin/main');
  const { code, aus } = a.lauf([], { CI: 'true' });
  assert.equal(code, 1);
  assert.match(aus, /HINWEIS Zweig nicht geprueft: origin\/main fehlt/);
  assert.match(aus, /HINWEIS Kundenabgleich übersprungen: keine privaten Daten/);
  assert.match(aus, /FEHLER {2}Bestand: 1 × Einkauf mit Faktor/);
  assert.match(aus, /HINWEIS {2}Bestand: 1 × Umsatz, Bestellzahl, Budget/);
  assert.doesNotMatch(aus, /x\.md/);
});

test('Ausnahmen: jede mit Grund und eng gefasst, nur fuer feste Muster; sie gilt nur in ihrer Datei', (t) => {
  for (const x of AUSNAHMEN) {
    assert.deepEqual(Object.keys(x), ['datei', 'regel', 'enthaelt', 'grund']);
    assert.ok(AUSNAHME_REGELN.includes(x.regel), x.datei);
    assert.ok(x.enthaelt.length >= 8 && x.grund.length >= 15, `zu weit oder ohne Grund: ${x.datei} ${x.enthaelt}`);
  }
  assert.deepEqual([...AUSNAHME_REGELN].sort(), ['kalkulation', 'preis', 'zahlen'], 'Namen, Kundendaten und Konten lassen sich nie ausnehmen');
  const x = AUSNAHMEN.find((y) => y.datei.endsWith('sekretaer-frage.test.mjs'));
  const a = aufbau(t, { eigen: null });
  a.commit({ [x.datei]: `${x.enthaelt}\n` });
  assert.equal(a.lauf().code, 0, a.lauf().aus);
  a.commit({ 'operations/tests/andere.test.mjs': `${x.enthaelt}\n` });
  assert.equal(a.lauf().code, 1);
});
