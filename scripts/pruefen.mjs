#!/usr/bin/env node
// Eine Pruefung fuer alles, was AGENTS.md "Vor jedem Commit" verlangt - lokal
// und in der PR-Validierung derselbe Befehl.
//
// Bis 2026-10-24 standen dort acht einzelne Befehle, und die CI startete nur
// einen Teil davon: ohne schrift:guard, ohne themecheck:guard und ohne fuenf
// der acht Testsuiten (Dashboard, Betrieb, Hooks, Social, Lexware). Was lokal
// vergessen wurde, fiel erst im Deploy oder im Betrieb auf.
//
//   npm run -s pruefen                         alle Schritte, Exit 1 bei einem Fehler
//   npm run -s pruefen -- --ohne themecheck    ohne Shopify CLI (Remote-Session); steht im Ergebnis
//   npm run -s pruefen -- --nur tests,schrift  einzelne Schritte
//
// Alle Schritte laufen auch nach einem Fehler weiter: ein Lauf meldet alle
// Befunde auf einmal (wie workflow:doctor), danach je Fehler die letzten Zeilen.
//
// Seit 2026-11-07 starten alle Schritte gleichzeitig: sie lesen nur und haengen
// nicht voneinander ab. Vorher liefen sie nacheinander, und die CI wartete nach
// den Tests (69 s) noch auf Theme Check (20 s) und Python (9 s). Der Bericht
// bleibt in der Reihenfolge von SCHRITTE.
//
// Seit 2026-11-30 laeuft je Rechner nur ein Lauf mit Tests oder Theme Check
// gleichzeitig, weitere warten: drei parallele Laeufe aus verschiedenen
// Arbeitskopien brachten den Mac auf Last 53 bei 10 Kernen. Die Sperre ist ein
// belegter Port auf 127.0.0.1 - endet der Prozess (auch abgeschossen), ist er
// sofort frei, es bleibt keine Sperrdatei liegen.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Reihenfolge = Ausgabe. `npm` ist ein Skript aus package.json, `befehl` ein direkter Aufruf. */
export const SCHRITTE = [
  { name: 'tests', npm: 'test' },
  { name: 'python', befehl: ['python3', '-m', 'unittest', 'tests/test_bild_qualitaetstest.py', 'tests/test_ebay_einstellen.py', 'tests/test_lernlauf.py', 'tests/test_pdf_formular.py', 'tests/test_zahlung_zwischenpruefer.py', 'tests/test_bank_fints_abruf.py'] },
  { name: 'liquid', npm: 'liquid:guard' },
  { name: 'schema', npm: 'schema:guard' },
  { name: 'template', npm: 'template:guard' },
  { name: 'theme', npm: 'theme:guard' },
  { name: 'schrift', npm: 'schrift:guard' },
  { name: 'gestaltung', npm: 'gestaltung:guard' },
  { name: 'changelog', npm: 'changelog:guard' },
  { name: 'bewertung', npm: 'bewertung:guard' },
  { name: 'themecheck', npm: 'themecheck:guard' },
  { name: 'secrets', npm: 'secret:scan' },
  // Lieferantennamen und Einkaufspreise im eigenen Zweig. Blockiert nicht: ein Fehlalarm in einem gepushten Commit
  // liesse sich nicht mehr aufloesen. Der Einzelaufruf endet bei Treffern mit Exit 1.
  { name: 'vertraulich', npm: 'vertraulich:guard', nurHinweis: true },
];

const NAMEN = SCHRITTE.map((s) => s.name);

export function auswahl(argv) {
  const liste = (wert, flag) => {
    if (!wert || wert.startsWith('--')) throw new Error(`${flag} braucht eine Liste, z. B. ${flag} themecheck`);
    const namen = wert.split(',').map((n) => n.trim()).filter(Boolean);
    const unbekannt = namen.filter((n) => !NAMEN.includes(n));
    if (unbekannt.length) throw new Error(`Unbekannter Schritt: ${unbekannt.join(', ')} (bekannt: ${NAMEN.join(', ')})`);
    return namen;
  };
  let nur = null;
  let ohne = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--nur') nur = liste(argv[++i], '--nur');
    else if (argv[i] === '--ohne') ohne = liste(argv[++i], '--ohne');
    else throw new Error(`Unbekannte Option ${argv[i]} (erlaubt: --nur, --ohne)`);
  }
  return SCHRITTE.map((s) => ({
    ...s,
    ausgelassen: (nur && !nur.includes(s.name)) || ohne.includes(s.name),
  }));
}

/** npm aus dem laufenden npm (npm_execpath) - so klappt es auch unter Windows ohne Shell. */
export function aufruf(schritt, env = process.env) {
  if (schritt.befehl) {
    const [bin, ...args] = schritt.befehl;
    return { bin: bin === 'python3' && process.platform === 'win32' ? 'python' : bin, args };
  }
  if (env.npm_execpath) return { bin: process.execPath, args: [env.npm_execpath, 'run', '-s', schritt.npm] };
  return { bin: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: ['run', '-s', schritt.npm] };
}

// Zeilen, die den Fehler benennen. Die letzten Zeilen allein reichen nicht: beim
// ersten CI-Lauf (#1667) waren es 30 Zeilen Chrome-Stacktrace ohne Testnamen.
const MARKE = /^\s*(?:✖|not ok\b|FEHLER\b|ERROR\b|\[FATAL|\[\d+:\d+:[\d/.]+:(?:FATAL|ERROR)|[A-Za-z]*Error\b)/;

export function fehlerzeilen(ausgabe, max = 20) {
  const gesehen = new Set();
  for (const zeile of String(ausgabe || '').split('\n')) {
    if (MARKE.test(zeile)) gesehen.add(zeile.trimEnd());
    if (gesehen.size >= max) break;
  }
  return [...gesehen];
}

const blockiert = (e) => !e.ausgelassen && !e.ok && !e.nurHinweis;

export function bericht(ergebnisse, { zeilen = 30 } = {}) {
  const z = [];
  for (const e of ergebnisse) {
    const status = e.ausgelassen ? 'AUSGELASSEN' : e.ok ? 'OK' : blockiert(e) ? 'FEHLER' : 'HINWEIS';
    const dauer = e.ausgelassen ? '' : ` (${Math.round(e.ms / 1000)} s)`;
    z.push(`${status.padEnd(11)} ${e.name}${dauer}${e.grund ? ` - ${e.grund}` : ''}`);
    if (e.nurHinweis && !e.ausgelassen) {
      if (!e.ok) z.push('            Hinweis, nicht blockierend');
      const ausgabe = String(e.ausgabe || '').trimEnd().split('\n');
      const treffer = ausgabe.filter((h) => /^(?:FEHLER|HINWEIS)\b/.test(h));
      // Ohne erkennbare Treffer (Absturz) die letzten Zeilen, damit der Grund nicht verschwindet.
      z.push(...(e.ok || treffer.length ? treffer : ausgabe.slice(-10)).map((h) => `            ${h}`));
    }
  }
  for (const e of ergebnisse.filter(blockiert)) {
    const marken = fehlerzeilen(e.ausgabe);
    if (marken.length) z.push('', `--- ${e.name}: Fehlerzeilen ---`, ...marken);
    z.push('', `--- ${e.name}: letzte Zeilen ---`);
    z.push(...String(e.ausgabe || '').trimEnd().split('\n').slice(-zeilen));
  }
  const fehler = ergebnisse.filter(blockiert).length;
  const aus = ergebnisse.filter((e) => e.ausgelassen).map((e) => e.name);
  const hinweis = ergebnisse.filter((e) => !e.ausgelassen && !e.ok && e.nurHinweis).map((e) => e.name);
  z.push('', fehler
    ? `PRUEFEN: ${fehler} von ${ergebnisse.length - aus.length} Schritten fehlgeschlagen.`
    : `PRUEFEN: alle ${ergebnisse.length - aus.length} Schritte bestanden.${aus.length ? ` Ausgelassen: ${aus.join(', ')}.` : ''}`);
  if (hinweis.length) z.push(`Hinweis, nicht blockierend: ${hinweis.join(', ')} (Treffer oben ansehen).`);
  z.push(...browserZeilen(ergebnisse.find((e) => e.name === 'tests')));
  return { text: z.join('\n'), exitCode: fehler ? 1 : 0 };
}

// Kennung aus scripts/browser-zaehlung.mjs. Nicht von dort importiert: eine Kopie dieser
// Datei (Test des Programmeinstiegs) hat die Nachbardatei nicht.
const BROWSER = 'BROWSER-TESTS:';

/** Immer als Letztes: ein gruener Lauf sagt damit selbst, welche Browser er nicht geprueft hat. */
function browserZeilen(tests) {
  if (!tests) return [];
  if (tests.ausgelassen) return [`${BROWSER} nicht gelaufen (Schritt tests ausgelassen).`];
  const zeilen = String(tests.ausgabe || '').split('\n').map((z) => z.trimEnd()).filter((z) => z.startsWith(BROWSER));
  return zeilen.length ? zeilen : [`${BROWSER} Zaehlung fehlt in der Testausgabe - unbekannt, welche liefen.`];
}

const SPERR_PORT = 47631;
const KENNUNG = 'tp-pruefen';
const SCHWER = ['tests', 'themecheck'];

export const brauchtWarteschlange = (schritte) => schritte.some((s) => !s.ausgelassen && SCHWER.includes(s.name));

/** Belegt den Port und nennt Wartenden den Inhaber; null, wenn er schon belegt ist. */
function belege(port, inhaber) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((v) => { v.on('error', () => {}); v.end(`${KENNUNG} ${inhaber}\n`); });
    server.once('error', (e) => (e.code === 'EADDRINUSE' ? resolve(null) : reject(e)));
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => { server.unref(); resolve(server); });
  });
}

/** Antwort des Port-Inhabers; leer, wenn er gerade nicht antwortet. */
function frageInhaber(port) {
  return new Promise((resolve) => {
    let text = '';
    const v = net.connect({ port, host: '127.0.0.1' });
    const ende = (antwort) => { v.destroy(); resolve(antwort); };
    v.setTimeout(2000, () => ende(''));
    v.on('data', (d) => { text += d; });
    v.on('end', () => ende(text.trim()));
    v.on('error', () => ende(''));
  });
}

/**
 * Wartet, bis dieser Lauf an der Reihe ist, und liefert die Freigabe-Funktion.
 * Die Warteschlange haelt nie eine Pruefung dauerhaft auf: bei fremdem Port oder
 * verbotenem Netzwerk (Sandbox) laeuft sie sofort, und ebenso, wenn EIN Lauf den
 * Platz laenger als maxWarteMs haelt (dann haengt er). Die Frist zaehlt je Inhaber
 * und beginnt neu, sobald ein anderer Lauf dran ist: Bis 2026-12-22 zaehlte sie ab
 * dem eigenen Anstellen - bei sechs wartenden Sitzungen liefen nach 15 Minuten alle
 * Testsuiten gleichzeitig, jede wurde langsamer und der Stau wuchs (Last ueber 400).
 */
export async function anstellen({ port = SPERR_PORT, inhaber = `PID ${process.pid} in ${WURZEL}`, pauseMs = 3000, maxWarteMs = 15 * 60_000, melde = console.error } = {}) {
  const start = Date.now();
  let gemeldet = false;
  let letzterInhaber = null;
  let inhaberSeit = start;
  const ohne = (grund) => { melde(`Warteschlange: ${grund}`); return () => {}; };
  for (;;) {
    let server;
    try { server = await belege(port, inhaber); } catch (e) { return ohne(`nicht moeglich (${e.code}), die Pruefung laeuft sofort.`); }
    if (server) {
      if (gemeldet) melde(`Warteschlange: an der Reihe nach ${Math.round((Date.now() - start) / 1000)} s.`);
      return () => server.close();
    }
    const antwort = await frageInhaber(port);
    if (antwort && !antwort.startsWith(KENNUNG)) return ohne(`Port ${port} gehoert einem anderen Programm, die Pruefung laeuft sofort.`);
    // Antwortet der Inhaber gerade nicht (Wechsel, ausgelasteter Rechner), laeuft seine Frist weiter.
    if (antwort && antwort !== letzterInhaber) { letzterInhaber = antwort; inhaberSeit = Date.now(); }
    if (Date.now() - inhaberSeit >= maxWarteMs) return ohne('derselbe Lauf haelt den Platz laenger als die Hoechstwartezeit, die Pruefung laeuft trotzdem.');
    if (antwort && !gemeldet) {
      melde(`WARTET: ein anderer Prueflauf ist dran (${antwort.slice(KENNUNG.length + 1)}). Es geht von selbst weiter; bei knappem Zeitlimit im Hintergrund starten.`);
      gemeldet = true;
    }
    await new Promise((r) => setTimeout(r, pauseMs));
  }
}

/** Startet einen Schritt und loest mit seinem Ergebnis auf (stdout und stderr in Reihenfolge des Eintreffens). */
export function starte(schritt, { cwd = WURZEL } = {}) {
  const { bin, args } = aufruf(schritt);
  const start = Date.now();
  return new Promise((resolve) => {
    let ausgabe = '';
    let fertig = false;
    const ende = (ok, grund) => {
      if (fertig) return;
      fertig = true;
      console.error(`${ok ? 'OK    ' : schritt.nurHinweis ? 'HINWEIS' : 'FEHLER'} ${schritt.name}`);
      resolve({ ...schritt, ok, ms: Date.now() - start, grund, ausgabe });
    };
    const kind = spawn(bin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    kind.stdout.on('data', (d) => { ausgabe += d; });
    kind.stderr.on('data', (d) => { ausgabe += d; });
    kind.on('error', (e) => ende(false, `${bin} nicht startbar (${e.code})`));
    kind.on('close', (status, signal) => ende(status === 0, status === 0 ? '' : `Exit ${status ?? signal}`));
  });
}

async function main() {
  let schritte;
  try { schritte = auswahl(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  // TP_PRUEFEN_DRAN: ein Aufruf aus einem laufenden Lauf wuerde auf sich selbst warten.
  const schwer = brauchtWarteschlange(schritte) && !process.env.TP_PRUEFEN_DRAN;
  // Erst die Rechnerlast, dann die Warteschlange: wer auf einen ruhigeren Rechner wartet, haelt keinen Platz besetzt.
  // Erst hier geladen: eine Kopie dieser Datei (Test des Programmeinstiegs) hat die Nachbardatei nicht.
  if (schwer) await (await import('./last-warten.mjs')).wartenBisRuhig();
  const frei = schwer ? await anstellen() : () => {};
  process.env.TP_PRUEFEN_DRAN = '1';
  const ergebnisse = await Promise.all(schritte.map((s) => (s.ausgelassen ? s : starte(s))));
  frei();
  const { text, exitCode } = bericht(ergebnisse);
  console.log(text);
  process.exit(exitCode);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
