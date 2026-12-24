#!/usr/bin/env node
/**
 * Vertrauliches vor dem Push finden: das Repository ist oeffentlich.
 *
 *   npm run vertraulich:guard                     # eigener Zweig gegen origin/main, samt noch nicht Eingechecktem
 *   npm run vertraulich:guard -- --text <datei>   # PR-Text, Kommentar oder Issue vor dem Absenden
 *
 * Geprueft wird jeder Commit einzeln (hinzugefuegte Zeilen, Dateinamen, Commit-Text): eine spaeter wieder entfernte
 * Zeile bleibt oeffentlich abrufbar. Dazu Zweigname, geaenderte und neue Dateien der Arbeitskopie.
 *
 * FEHLER (Exit 1): Lieferantenname; Einkaufspreis oder vereinbarter Satz mit Betrag.
 * HINWEIS (Exit 0): Angebots-/Rechnungsnummer in einem Test; Modellkennung im Text ausserhalb von "Co-Authored-By:".
 *
 * Namen liegen nur privat ($TP_PRIVAT_DIR, sonst ~/teppich-paradies-analyse):
 *   - TP_LIEFERANTEN_NAMEN (Kommaliste) ersetzt alle Namensquellen, wie bei masstepich:guard
 *   - kettelservice/masstepich-konfig.json (oder TP_MASSTEPICH_KONFIG), Feld lieferantennamen
 *   - lieferanten/stammdaten.json und lieferanten/weitere-namen.json
 *   - vertraulich-guard.json: {"namen": [...], "ausnahmen": [...]}. Ausnahmen sind Marken, die im Shop oeffentlich
 *     stehen; ein Treffer faellt nur weg, wenn er ganz in der Ausnahme liegt.
 * Fehlt alles (CI, fremder Rechner), laufen nur die festen Muster. Ist eine Liste kaputt, zaehlen die uebrigen; ist die
 * Datei mit den Ausnahmen kaputt, werden Namenstreffer zu Hinweisen.
 *
 * In `pruefen` laeuft der Schritt nur als Hinweis und blockiert nicht; Exit 1 gilt fuer den Einzelaufruf.
 *
 * Erfundene Betraege in Tests: die Datei traegt den Kommentar aus ERFUNDEN. Er gilt nur fuer Betraege, nie fuer Namen.
 *
 * Der Fund steht nur lokal im Klartext: ohne ihn sucht man in langen Zeilen vergeblich, und das Terminal ist privat.
 * In der CI (Variable CI) steht nur Ort und Art da, denn deren Protokolle sind oeffentlich.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lieferantenNamen } from '../operations/lib/ladenpost-ki-fakten.mjs';

const BASIS = 'origin/main';
export const ERFUNDEN = 'vertraulich-guard: Betraege erfunden';
const ZEIGE_MAX = 40;

// ---------------------------------------------------------------- Namen

const FIRMENFORM = /(?:\s+(?:gmbh|ag|kg|ohg|gbr|ug|nv|bv|&\s*co\.?))+$/i;
const UMLAUT = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ẞ: 'SS' };

/** Einheitliche Schreibweise: Umlaute ausgeschrieben, Akzente und unsichtbare Zeichen weg. */
export const glatt = (t) => String(t).normalize('NFC').replace(/[äöüßÄÖÜẞ]/g, (z) => UMLAUT[z])
  .normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '');

const teile = (name) => glatt(name).match(/[\p{L}\p{N}]+/gu) || [];
/** "Ab-Handel" findet auch "AbHandel", "Ab Handel" und "ab_handel". */
const muster = (name) => teile(name).join('[\\s\\p{P}\\p{S}]*');
const laenge = (name) => teile(name).join('').length;
const alternativen = (namen) => [...new Set(namen)].sort((a, b) => laenge(b) - laenge(a)).map(muster).join('|');
const grenze = (kern, flags) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${kern})(?![\\p{L}\\p{N}])`, flags);

/** Namen bis drei Zeichen gelten nur in Grossbuchstaben, sonst traefen sie gewoehnliche Woerter. */
export function namensSuche(namen) {
  const alle = namen.flatMap((n) => [n, String(n).replace(FIRMENFORM, '')]).filter((n) => laenge(n) >= 2);
  const kurz = alle.filter((n) => laenge(n) <= 3).map((n) => glatt(n).toUpperCase());
  const lang = alle.filter((n) => laenge(n) > 3);
  return [
    lang.length ? grenze(`(?:${alternativen(lang)})s?`, 'giu') : null,
    kurz.length ? grenze(alternativen(kurz), 'gu') : null,
  ].filter(Boolean);
}

function liesJson(datei, hinweise, ort) {
  let text;
  try { text = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return undefined;
    hinweise.push(`Namensliste nicht lesbar: ${ort}`);
    return null;
  }
  try { return JSON.parse(text); } catch { hinweise.push(`Namensliste kaputt (kein JSON): ${ort}`); return null; }
}

/** Private Listen. `namen` leer heisst: keine Namenspruefung, der Aufrufer meldet das. */
export function ladeListen(env = process.env) {
  const privat = env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const hinweise = [];
  const namen = [];
  const dazu = (liste, ort) => {
    if (!Array.isArray(liste)) { hinweise.push(`Namensliste kaputt (keine Liste): ${ort}`); return; }
    const gut = liste.filter((n) => typeof n === 'string' && laenge(n) >= 2);
    if (gut.length < liste.length) hinweise.push(`Namensliste mit ${liste.length - gut.length} unbrauchbaren Eintraegen: ${ort}`);
    namen.push(...gut);
  };
  const eigen = liesJson(path.join(privat, 'vertraulich-guard.json'), hinweise, 'vertraulich-guard.json');
  if (env.TP_LIEFERANTEN_NAMEN) dazu(env.TP_LIEFERANTEN_NAMEN.split(',').filter((n) => n.trim()), 'TP_LIEFERANTEN_NAMEN');
  else {
    const konfig = liesJson(env.TP_MASSTEPICH_KONFIG || path.join(privat, 'kettelservice', 'masstepich-konfig.json'), hinweise, 'masstepich-konfig.json');
    if (konfig) dazu(konfig.lieferantennamen, 'masstepich-konfig.json');
    const stamm = liesJson(path.join(privat, 'lieferanten', 'stammdaten.json'), hinweise, 'stammdaten.json');
    if (stamm) {
      const aus = [...lieferantenNamen(stamm)];
      if (aus.length) namen.push(...aus); else hinweise.push('Namensliste ohne Lieferanten: stammdaten.json');
    }
    const weitere = liesJson(path.join(privat, 'lieferanten', 'weitere-namen.json'), hinweise, 'weitere-namen.json');
    if (weitere) dazu(weitere.namen, 'weitere-namen.json');
    if (eigen?.namen !== undefined) dazu(eigen.namen, 'vertraulich-guard.json');
  }
  let ausnahmen = [];
  let ausnahmenKaputt = eigen === null;
  if (eigen?.ausnahmen !== undefined) {
    if (Array.isArray(eigen.ausnahmen) && eigen.ausnahmen.every((a) => typeof a === 'string')) ausnahmen = eigen.ausnahmen.filter((a) => laenge(a) >= 2);
    else { ausnahmenKaputt = true; hinweise.push('Ausnahmen kaputt: vertraulich-guard.json'); }
  }
  return {
    anzahl: new Set(namen.map((n) => teile(n).join('').toLowerCase())).size,
    namen: namensSuche(namen),
    ausnahmen: ausnahmen.length ? [grenze(`(?:${alternativen(ausnahmen)})s?`, 'giu')] : [],
    ausnahmenKaputt,
    hinweise,
  };
}

// ---------------------------------------------------------------- feste Muster

const WAEHRUNG = String.raw`(?:€|EUR\b|Euro\b)`;
const EINHEIT = String.raw`(?:${WAEHRUNG}|(?:/|je|pro)\s*(?:lfd?m|lfm|laufende\w*|m²|m2|qm|m\b|Meter|Quadratmeter))`;
/** 0 Euro ist kein Preis. */
const NICHT_NULL = String.raw`(?<![\d.,])(?!0+(?:[.,]0+)?(?![\d.,]))`;
const TAUSENDER = String.raw`\d{1,3}(?:\.\d{3})+`;
const ZAHL = String.raw`${NICHT_NULL}(?:${TAUSENDER}(?:,\d{1,2})?|\d{1,4}(?:[.,]\d{1,2})?)(?![\d]|[.,]\d)`;
/** Betrag mit Waehrung oder Einheit. */
const BETRAG = String.raw`(?:${ZAHL}\s*${EINHEIT}|€\s*${ZAHL})`;
/** Nach einem eindeutigen Wort reicht die Kommazahl; "15.01." ist ein Datum. */
const KOMMAZAHL = String.raw`${NICHT_NULL}(?:(?:${TAUSENDER}|\d{1,4}),\d{1,2}(?!\d)|\d{1,4}\.\d{2}(?![\d.]))`;
const wort = (w) => String.raw`(?<![\p{L}\p{N}])(?:${w})(?![\p{L}\p{N}])`;
/** Gross geschrieben auch in "EK-Preis", "Netto-EK" und "EK_PREIS". */
const EK_GROSS = wort('EKs?');
/** Klein geschrieben (ek: 12.50, ek_preis) nur ohne Strich daneben und ohne "ek__": das sind CSS-Klassen. */
const EK_KLEIN = String.raw`(?<![\p{L}\p{N}_-])[eE]k(?![\p{L}\p{N}-]|__)`;
const EINDEUTIG = wort(String.raw`Einkaufs?preis\p{L}*|(?:Einkaufs|Soll|Kettel|Ketteln)-?sa(?:e)?tz\p{L}*`);
const MOEGLICH = wort(String.raw`Einkauf\p{L}*|(?<!-)Satz|Saetze|Satzes|vereinbart\p{L}*`);
/** "kostet" allein steht in jedem Shoptext; vertraulich ist, was uns jemand berechnet. */
const BERECHNET = wort(String.raw`Kettel(?:n|ung)|Kettler\p{L}*|Lieferant\p{L}*|Hersteller\p{L}*|Grosshaend\p{L}*`) + '.{0,40}?' + wort('kostet|kosten|nimmt|berechnet|verlangt');
const NAH = '.{0,60}?';
const beidseitig = (w, betrag, flags) => [`${w}${NAH}${betrag}`, `${BETRAG}${NAH}${w}`].map((m) => new RegExp(m, flags));
const KLAR = `(?:${BETRAG}|${KOMMAZAHL})`;
const PREIS_EK_KLEIN = beidseitig(EK_KLEIN, KLAR, 'gu');
const PREIS = [
  ...beidseitig(EK_GROSS, KLAR, 'gu'), ...beidseitig(EINDEUTIG, KLAR, 'giu'), ...beidseitig(MOEGLICH, BETRAG, 'giu'),
  new RegExp(`${BERECHNET}${NAH}${BETRAG}`, 'giu'),
];
/** In gekuerztem Theme-JavaScript ist "ek" ein Variablenname. */
const THEME_JS = /^assets\/.*\.js$/;

// Erfundene Nummern beginnen mit 9 (AG912, wie in den anderen Tests) oder 000, dann gibt es keinen Hinweis.
const NUMMER = [/(?<![\p{L}\p{N}])AG[ -]?(?!9|000)\d{3,4}(?!\d)/gu, /(?<![\p{L}\p{N}])(?:RE|RG)[ -]?(?!9|000)\d{4,}(?!\d)/gu];
const TESTDATEI = /(?:^|\/)tests?\/|\.test\.[a-z]+$|_test\.py$|(?:^|\/)test_[^/]+\.py$/;
const MODELL = [/(?<![\p{L}\p{N}])claude-(?:opus|sonnet|haiku|fable|\d)[\w.-]*/giu, /(?<![\p{L}\p{N}])(?:opus|sonnet|haiku|fable|gemini|gpt)[ -]?\d[\w.-]*/giu];

const trenneHoecker = (t) => t.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
const fundstellen = (regeln, text) => regeln.flatMap((r) => [...text.matchAll(r)].map((m) => ({ von: m.index, bis: m.index + m[0].length, text: m[0] })));

/** Treffer in einer Zeile, ohne solche, die ganz in einer Ausnahme oder in einem laengeren Treffer liegen. */
function suche(regeln, zeile, ausnahmen) {
  const aus = new Set();
  const g = glatt(zeile);
  for (const t of new Set([g, trenneHoecker(g)])) {
    const frei = fundstellen(ausnahmen, t);
    for (const f of fundstellen(regeln, t)) if (!frei.some((a) => a.von <= f.von && a.bis >= f.bis)) aus.add(f.text);
  }
  const alle = [...aus];
  return alle.filter((t) => !alle.some((l) => l.length > t.length && l.toLowerCase().includes(t.toLowerCase())));
}

const PREFIX = /^\s*(?:\/\/+|\/?\*+\/?|#+|>|-)?\s*/;

/**
 * Zeilen pruefen: [{ nr, text }] einer Quelle. `art`: 'datei' | 'text' (Commit- oder PR-Text) | 'pfad'.
 * Ein Name, der ueber zwei aufeinanderfolgende Zeilen umbrochen ist, zaehlt an der ersten.
 */
export function pruefeZeilen(zeilen, { ort, art, datei = '', listen }) {
  const funde = [];
  const melde = (stufe, was, nr, treffer) => { for (const t of treffer) funde.push({ stufe, was, ort: nr ? ort(nr) : ort(0), text: t.trim() }); };
  const namenStufe = listen.ausnahmenKaputt ? 'HINWEIS' : 'FEHLER';
  zeilen.forEach(({ nr, text }, i) => {
    const hier = suche(listen.namen, text, listen.ausnahmen);
    melde(namenStufe, 'Lieferantenname', nr, hier);
    const naechste = zeilen[i + 1];
    if (listen.namen.length && naechste && naechste.nr === nr + 1) {
      const rest = naechste.text.replace(PREFIX, '');
      const einzeln = [...hier, ...suche(listen.namen, rest, listen.ausnahmen)].map((t) => t.toLowerCase());
      melde(namenStufe, 'Lieferantenname (umbrochen)', nr, suche(listen.namen, `${text.trimEnd()} ${rest}`, listen.ausnahmen).filter((t) => !einzeln.some((e) => t.toLowerCase().includes(e))));
    }
    if (art === 'pfad') return;
    const preis = suche(THEME_JS.test(datei) ? PREIS : [...PREIS, ...PREIS_EK_KLEIN], text, listen.ausnahmen);
    if (preis.length) melde('PREIS', 'Einkaufspreis oder Satz mit Betrag', nr, [preis.sort((a, b) => a.length - b.length)[0]]);
    if (art === 'datei' && TESTDATEI.test(datei)) melde('HINWEIS', 'Angebots- oder Rechnungsnummer im Test (erfunden? dann mit 9 beginnen)', nr, suche(NUMMER, text, []));
    if (art === 'text' && !/^\s*Co-Authored-By:/i.test(text)) melde('HINWEIS', 'Modellkennung im Text', nr, suche(MODELL, text, []));
  });
  return funde;
}

export const alsZeilen = (text) => String(text).split(/\r?\n/).map((t, i) => ({ nr: i + 1, text: t }));

// ---------------------------------------------------------------- Git

/** Hinzugefuegte Zeilen aus `git diff/show -U0`: Map Pfad -> [{ nr, text }]. Bei Merges (--cc) nur, was in keinem Elternteil steht. */
export function neueZeilen(diff) {
  const aus = new Map();
  let pfad = null; let nr = 0; let spalten = 1; let imBlock = false;
  for (const z of diff.split('\n')) {
    if (/^diff --(?:git|cc|combined) /.test(z)) { pfad = null; imBlock = false; continue; }
    const kopf = z.match(/^(@@+) .*?\+(\d+)(?:,\d+)? @@/);
    if (kopf) { spalten = kopf[1].length - 1; nr = Number(kopf[2]); imBlock = true; continue; }
    if (!imBlock) {
      if (z.startsWith('+++ ')) pfad = z.slice(4).replace(/\t$/, '').replace(/^"?b\//, '').replace(/"$/, '');
      continue;
    }
    const vorn = z.slice(0, spalten);
    if (!pfad || vorn.includes('-') || z.startsWith('\\')) continue;
    if (vorn === '+'.repeat(spalten)) {
      if (!aus.has(pfad)) aus.set(pfad, []);
      aus.get(pfad).push({ nr, text: z.slice(spalten).replace(/\r$/, '') });
    }
    nr += 1;
  }
  return aus;
}

const DIFF = ['-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'];
const macheGit = (cwd) => (...args) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] });

export function pruefeZweig({ cwd, listen, basis = BASIS }) {
  const git = macheGit(cwd);
  const versuch = (...a) => { try { return git(...a); } catch { return null; } };
  if (versuch('rev-parse', '--verify', '-q', `${basis}^{commit}`) === null) return { funde: [], commits: 0, ohneBasis: true };
  const wurzel = git('rev-parse', '--show-toplevel').trim();
  const funde = [];
  const pfade = (liste, wo) => funde.push(...liste.filter(Boolean).flatMap((p) => pruefeZeilen([{ nr: 0, text: p }], { art: 'pfad', ort: () => `Dateiname ${p}${wo}`, listen })));
  // Ein Kommentar ERFUNDEN in der heutigen Fassung gilt auch fuer aeltere Commits: sonst bliebe der Zweig fuer immer rot.
  const erfunden = new Map();
  const istErfunden = (p) => {
    if (!erfunden.has(p)) { let t = ''; try { t = fs.readFileSync(path.join(wurzel, p), 'utf8'); } catch { /* geloescht */ } erfunden.set(p, t.includes(ERFUNDEN)); }
    return erfunden.get(p);
  };
  const dateien = (karte, wo) => {
    for (const [p, zeilen] of karte) {
      const f = pruefeZeilen(zeilen, { art: 'datei', datei: p, ort: (nr) => `${p}:${nr}${wo}`, listen });
      funde.push(...f.map((x) => (x.stufe === 'PREIS' && istErfunden(p) ? { ...x, stufe: 'ERFUNDEN' } : x)));
    }
  };

  const zweig = versuch('symbolic-ref', '--short', '-q', 'HEAD')?.trim();
  if (zweig) funde.push(...pruefeZeilen([{ nr: 0, text: zweig }], { art: 'pfad', ort: () => 'Zweigname', listen }));
  const commits = git('rev-list', '--reverse', `${basis}..HEAD`).split('\n').filter(Boolean);
  for (const c of commits) {
    const wo = ` (Commit ${c.slice(0, 9)})`;
    funde.push(...pruefeZeilen(alsZeilen(git('show', '-s', '--format=%B', c).trimEnd()), { art: 'text', ort: (nr) => `Commit-Text ${c.slice(0, 9)}:${nr}`, listen }));
    dateien(neueZeilen(git('show', '--cc', '--format=', ...DIFF, c)), wo);
    pfade(git('diff-tree', '--root', '--no-commit-id', '--name-only', '--diff-filter=ACR', '-M', '-r', '-z', c).split('\0'), wo);
  }
  // Noch nicht eingecheckt: `pruefen` laeuft vor dem Commit.
  const offen = ' (nicht eingecheckt)';
  dateien(neueZeilen(git('diff', 'HEAD', ...DIFF)), offen);
  pfade(git('diff', 'HEAD', '--name-only', '--diff-filter=ACR', '-z').split('\0'), offen);
  const neu = git('ls-files', '--others', '--exclude-standard', '--full-name', '-z', ':/').split('\0').filter(Boolean);
  pfade(neu, offen);
  for (const p of neu) {
    let inhalt; try { inhalt = fs.readFileSync(path.join(wurzel, p)); } catch { continue; }
    if (!inhalt.subarray(0, 8000).includes(0)) dateien(new Map([[p, alsZeilen(inhalt.toString('utf8'))]]), offen);
  }
  return { funde, commits: commits.length, ohneBasis: false };
}

// ---------------------------------------------------------------- Ausgabe

export function bericht({ funde, listen, was, ci }) {
  const z = listen.hinweise.map((h) => `HINWEIS ${h}`);
  if (!listen.namen.length) z.push('HINWEIS Namenspruefung uebersprungen: keine Namensliste. Geprueft sind nur die festen Muster.');
  const fehler = funde.filter((f) => f.stufe === 'FEHLER' || f.stufe === 'PREIS');
  const hinweise = funde.filter((f) => f.stufe === 'HINWEIS');
  const erfunden = funde.filter((f) => f.stufe === 'ERFUNDEN').length;
  const zeile = (wort) => (f) => `${wort}  ${ci && f.ort.startsWith('Dateiname') ? 'Dateiname' : f.ort}: ${f.was}${ci ? '' : ` – „${f.text}“`}`;
  const gekuerzt = (liste, wort) => {
    z.push(...liste.slice(0, ZEIGE_MAX).map(zeile(wort)));
    if (liste.length > ZEIGE_MAX) z.push(`${wort}  … und ${liste.length - ZEIGE_MAX} weitere`);
  };
  gekuerzt(fehler, 'FEHLER');
  gekuerzt(hinweise, 'HINWEIS');
  if (!ci && fehler.length + hinweise.length) z.push('HINWEIS Ausgabe nicht in PRs, Issues oder Kommentare kopieren: sie nennt die Fundstellen im Klartext.');
  if (erfunden) z.push(`HINWEIS ${erfunden} Betraege in Dateien, die als erfunden gekennzeichnet sind`);
  if (fehler.length) z.push('Vor dem Push: Stelle aendern und den Commit neu bauen. Schon gepusht: neuer Zweig ohne diese Commits, Inhaber informieren (docs/lessons/produktimport.md).');
  z.push(`Vertraulich-Guard: ${was}, ${listen.namen.length ? `${listen.anzahl} Namen` : 'ohne Namensliste'}, ${fehler.length} Fehler, ${hinweise.length} Hinweise.`);
  return { text: z.join('\n'), exitCode: fehler.length ? 1 : 0 };
}

export function main(argv, { env = process.env, cwd = process.cwd() } = {}) {
  if (argv.length && (argv[0] !== '--text' || argv.length !== 2)) return { text: 'Aufruf: npm run vertraulich:guard [-- --text <datei>]', exitCode: 2 };
  const listen = ladeListen(env);
  const ci = Boolean(env.CI);
  if (argv.length) {
    let text;
    try { text = fs.readFileSync(path.resolve(env.INIT_CWD || cwd, argv[1]), 'utf8'); } catch { return { text: `Datei nicht lesbar: ${argv[1]}`, exitCode: 2 }; }
    return bericht({ funde: pruefeZeilen(alsZeilen(text), { art: 'text', ort: (nr) => `Text:${nr}`, listen }), listen, was: 'Text geprueft', ci });
  }
  const { funde, commits, ohneBasis } = pruefeZweig({ cwd, listen });
  if (ohneBasis) return { text: `HINWEIS Zweig nicht geprueft: ${BASIS} fehlt (flacher Klon, z. B. CI). Der Guard ist fuer den eigenen Rechner vor dem Push.`, exitCode: 0 };
  return bericht({ funde, listen, was: `${commits} Commits und Arbeitskopie geprueft`, ci });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { text, exitCode } = main(process.argv.slice(2));
  console.log(text);
  process.exitCode = exitCode;
}
