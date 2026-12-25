/**
 * Browser-Tests zaehlen: wie viele liefen wirklich in Chromium und WebKit, wie viele
 * wurden uebersprungen und warum.
 *
 * Browser-Tests ueberspringen sich selbst, wenn ihr Browser fehlt. Die PR-Validierung hat
 * kein WebKit; dort fielen die Safari-Tests weg, und der Lauf blieb ohne ein Wort gruen
 * (Befund 24.12.2026). Diese Datei aendert keinen Test und keinen Exit-Code, sie macht
 * es nur sichtbar.
 *
 * scripts/test-temp.mjs haengt sie an jeden `--test`-Lauf, in zwei Rollen:
 *  - `--import` im Prozess jeder Testdatei: schreibt mit, welcher Test einen Browserprozess
 *    startet. Gezaehlt wird der echte Start, nicht die Absicht; die Testdateien muessen
 *    dafuer nichts tun, egal ob sie Playwright oder Puppeteer benutzen.
 *  - Test-Reporter (default export): sammelt die uebersprungenen Tests und gibt am Ende
 *    die Zeilen mit KENNUNG aus. scripts/pruefen.mjs wiederholt sie als Letztes.
 *
 * Zwei Grundsaetze:
 *  - Im Zweifel zu viel melden: Ein uebersprungener Test, der sich keinem Browser sicher
 *    zuordnen laesst, steht als eigene Zahl da, er faellt nie weg.
 *  - Ein Fehler der Zaehlung macht keinen Lauf rot und behauptet kein "0 gelaufen",
 *    sondern steht als "Zaehlung unvollstaendig" oder "nicht moeglich" da.
 *
 * Wie ein Browser endete (nur Anzeige, der Exit-Code des Laufs haengt nicht daran, Issue #3637):
 *  - "N gelaufen": sauber beendet.
 *  - "N per Signal beendet": von aussen beendet. Haengt der Browser beim Schliessen, tut das
 *    Playwright selbst nach 30 s; endete einer vorher, steht "davon N vor dem Schliessen oder unklar".
 *  - "N nach dem Schliessen abgebrochen": Fehlercode, aber das Schliessen hatte schon begonnen
 *    (Ueberlast, die Pruefungen des Tests waren fertig).
 *  - "N abgebrochen": Fehlercode ohne diesen Beleg, z. B. startet nicht (Exit 127).
 * Als Beleg fuers Schliessen gilt nur der Schliessbefehl von Playwright an einen Browser, der schon
 * geantwortet hat (einen stummen raeumt Playwright nach dem gescheiterten Start auch so weg), oder die
 * Meldung von Chromium, dass sein Aufraeumen zu lange dauert. Puppeteer spricht ueber eine Leitung, die hier
 * nicht mitgelesen wird; ohne die Meldung bleibt es dort bei "unklar".
 *
 * Grenzen: Teilen sich mehrere Tests einen ausserhalb gestarteten Browser (before(),
 * beforeEach()), ist nur der Start bekannt ("mindestens", "Start ausserhalb eines Tests").
 * Startet erst ein Unterprozess des Tests den Browser (Skript-Probelauf der
 * Warenkorb-Wache), zaehlt der Test nicht mit. Nicht erkennbar ist ein Test, der ohne
 * Browser einfach zurueckkehrt (`if (!pfad) return;`) oder gar nicht erst angemeldet wird:
 * Browser-Tests immer mit `skip: 'kein WebKit vorhanden'` ueberspringen.
 */

import diagnostics from 'node:diagnostics_channel';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Als Namensraum: getTestContext gibt es erst ab Node 24.19 und 26.1. Ein fester Import
// liesse darunter keinen einzigen Test mehr starten.
import * as nodeTest from 'node:test';

export const KENNUNG = 'BROWSER-TESTS:';
export const PROTOKOLL_VARIABLE = 'TP_BROWSER_PROTOKOLL';
/** Datei, in die der Reporter Beginn und Ende jedes Tests schreibt; nur scripts/webkit-tests.mjs setzt sie. */
export const VERLAUF_VARIABLE = 'TP_TEST_VERLAUF';
const STOERUNG = 'BROWSER-ZAEHLUNG-STOERUNG';
const MOEGLICH = typeof nodeTest.getTestContext === 'function';

/** Browser hinter einem gestarteten Programm, sonst null (ffmpeg, node, git ...). */
export function motorAusProgramm(programm) {
  const p = String(programm || '');
  // Auch webkit_mac14_arm64_special-2251 (Playwright auf aelterem macOS).
  if (/(?:^|[\\/])webkit[^\\/]*-\d+[\\/]/i.test(p)) return 'WebKit';
  const name = p.split(/[\\/]/).pop();
  if (/^(?:google[- ]chrome|chrome|chromium|microsoft[- ]edge|msedge)/i.test(name)) return 'Chromium';
  return /^firefox/i.test(name) ? 'Firefox' : null;
}

// `import … from`, auch ueber mehrere Zeilen, und `const … = await import(…)` bzw. require(…),
// auch eingerueckt. Nur am Zeilenanfang: Beispielcode in Zeichenketten ist keine Einbindung.
const EINBINDUNG = /^[ \t]*(?:import\s+([^;'"]*?)\s*from\s*|(?:const|let|var)\s+([^;='"]*?)\s*=\s*\(?\s*(?:await\s+)?(?:import|require)\(\s*)['"]([^'"]+)['"]/gm;

/** Einbindungen von Playwright und Puppeteer: [{ paket, namen, motoren }], motoren leer = jeder moeglich. */
function browserEinbindungen(quelltext) {
  return [...quelltext.matchAll(EINBINDUNG)].flatMap(([, statisch, dynamisch, quelle]) => {
    const paket = /^(playwright|puppeteer)(?:-core)?$/.exec(quelle)?.[1];
    const namen = statisch ?? dynamisch;
    const motoren = paket === 'puppeteer' ? ['Chromium'] // Puppeteer startet hier immer Chrome.
      : [['chromium', 'Chromium'], ['webkit', 'WebKit'], ['firefox', 'Firefox']].filter(([n]) => new RegExp(`\\b${n}\\b`).test(namen)).map(([, m]) => m);
    // Ein Helfer zaehlt, wenn er `webkit` unter diesem Namen herausgibt.
    return paket || motoren.includes('WebKit') ? [{ paket, namen, motoren }] : [];
  });
}

/** Startet diese Testdatei (auch) WebKit? Fuer scripts/webkit-tests.mjs, dieselbe Regel wie hier. */
export function bindetWebkitEin(quelltext) {
  return browserEinbindungen(quelltext).some(({ motoren }) => motoren.includes('WebKit')
    // `import * as pw`, `import pw`: dann muss `pw.webkit` o. ae. vorkommen (nicht `-webkit-` aus CSS).
    || (!motoren.length && /(?<![-\w])webkit\b/.test(quelltext)));
}

/** Welcher Browser fehlte einem uebersprungenen Test? null = nicht sicher zuzuordnen. */
export function motorAusSkip({ name = '', grund = '', quelltext = '' }) {
  for (const text of [grund, name]) {
    if (/webkit|safari/i.test(text)) return 'WebKit';
    if (/chrom/i.test(text)) return 'Chromium';
    if (/firefox/i.test(text)) return 'Firefox';
  }
  // Bindet die Datei nur einen Browser ein, war es dieser.
  const motoren = new Set();
  for (const e of browserEinbindungen(quelltext)) {
    if (!e.motoren.length) return null; // z. B. `import * as pw`: jeder Browser moeglich
    for (const motor of e.motoren) motoren.add(motor);
  }
  return motoren.size === 1 ? [...motoren][0] : null;
}

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BROWSERBEGRIFF = /webkit|safari|chrom|firefox|browser|playwright|puppeteer/i;

/**
 * Geprueft (24.12.2026, Quelltext samt Helfern): Diese Dateien ueberspringen Tests, die keinen
 * Browser starten. Ohne die Liste stuende in jedem CI-Lauf dieselbe Zahl und wuerde ueberlesen.
 * Still ist eine Datei nur, solange sie selbst keinen BROWSERBEGRIFF enthaelt; fehlt sie, wird
 * die Liste als veraltet gemeldet. Neue Eintraege nur nach Durchsicht der Datei und ihrer Helfer.
 */
export const KEIN_BROWSER_TEST = {
  'docs/ai-dashboard/tests/ladenpost-monat.test.mjs': 'Monatslauf der Ladenpost gegen Attrappen, nur mit LP_MONAT=voll',
  'operations/tests/belege-eingang.test.mjs': 'Bild zu PDF mit dem macOS-Programm sips',
  'operations/tests/belege.test.mjs': 'PDF-Helfer in Python, braucht das Analyse-Python',
  'operations/tests/kettel-wegvergleich.test.mjs': 'liest eine private Eingabedatei',
  'operations/tests/sicherung-ausser-haus.test.mjs': 'braucht gpg bzw. die Upload-Merkmale von macOS',
};

/** Darf ein nicht zuordenbarer uebersprungener Test dieser Datei still bleiben? */
export function stiller(datei, quelltext, wurzel = WURZEL) {
  if (!datei || !quelltext || BROWSERBEGRIFF.test(quelltext)) return false;
  return Object.hasOwn(KEIN_BROWSER_TEST, path.relative(wurzel, datei).split(path.sep).join('/'));
}

/** Eintraege der Liste, deren Datei es nicht mehr gibt. */
export const veralteteEintraege = (wurzel = WURZEL) => Object.keys(KEIN_BROWSER_TEST).filter((d) => !fs.existsSync(path.join(wurzel, d)));

const jeDatei = (liste) => {
  const zahl = new Map();
  for (const { datei } of liste) zahl.set(datei || 'Datei unbekannt', (zahl.get(datei || 'Datei unbekannt') || 0) + 1);
  return [...zahl].map(([d, n]) => `${d} (${n})`).join(', ');
};

/** Wie endete der Browser? '' = sauber (oder Ende nicht aufgezeichnet). */
const endeArt = ({ code, signal, schliesst }) => {
  if (signal) return 'signal';
  if (code) return schliesst ? 'nachSchluss' : 'abgebrochen';
  return '';
};

/**
 * starts: [{motor, datei, test, code, signal, schliesst}] (test leer = ausserhalb; code/signal = Ende des
 * Browsers, schliesst = das Schliessen hatte vorher nachweislich begonnen), skips: [{motor, datei, grund}]
 * (motor null = nicht zuordenbar), stoerungen: Gruende, warum die Zaehlung lueckenhaft ist,
 * nichtMoeglich: Grund, warum gar keine Starts gezaehlt wurden,
 * veraltet: Eintraege in KEIN_BROWSER_TEST ohne Datei.
 */
export function zusammenfassung({ starts = [], skips = [], stoerungen = [], nichtMoeglich = '', veraltet = [] }) {
  const unklar = skips.filter((s) => !s.motor);
  const klar = skips.filter((s) => s.motor);
  const motoren = [...new Set(['Chromium', 'WebKit', ...starts.map((s) => s.motor), ...klar.map((s) => s.motor)])];
  const luecke = stoerungen.length > 0;
  const teile = motoren.map((motor) => {
    const schluessel = (s) => JSON.stringify([s.datei, s.test]);
    const eigene = starts.filter((s) => s.motor === motor);
    const heil = eigene.filter((s) => !endeArt(s));
    const gelaufen = new Set(heil.filter((s) => s.test).map(schluessel)).size;
    // Auch wenn er per Signal oder erst nach dem Schliessen endete: Tests koennen darin gelaufen sein.
    const ausserhalb = new Set(eigene.filter((s) => !s.test && endeArt(s) !== 'abgebrochen').map((s) => s.datei));
    // Hatte der Test daneben einen Browser, der sauber endete, gilt er als gelaufen.
    const heile = new Set(heil.map(schluessel));
    // Jeder Test zaehlt einmal, mit seinem ernstesten Ende.
    const gezaehlt = new Set(heile);
    const zaehle = (passt) => {
      const neu = new Set(eigene.filter(passt).map(schluessel).filter((k) => !gezaehlt.has(k)));
      for (const k of neu) gezaehlt.add(k);
      return neu.size;
    };
    const abgebrochen = zaehle((s) => endeArt(s) === 'abgebrochen');
    const signalUnklar = zaehle((s) => endeArt(s) === 'signal' && !s.schliesst);
    const signal = signalUnklar + zaehle((s) => endeArt(s) === 'signal');
    const nachSchluss = zaehle((s) => endeArt(s) === 'nachSchluss');
    const enden = [
      signal && `${signal} per Signal beendet${signalUnklar ? ` (davon ${signalUnklar} vor dem Schliessen oder unklar)` : ''}`,
      nachSchluss && `${nachSchluss} nach dem Schliessen abgebrochen`,
    ].filter(Boolean).map((t) => `, ${t}`).join('');
    const weg = klar.filter((s) => s.motor === motor);
    const zusatz = [...new Set(weg.map((s) => s.grund || 'ohne Grundangabe'))];
    if (ausserhalb.size) zusatz.push(`Start ausserhalb eines Tests: ${[...ausserhalb].join(', ')}`);
    if (!gelaufen && !weg.length && !ausserhalb.size && !abgebrochen && !enden && !luecke) zusatz.push('keiner erkannt');
    const lief = !gelaufen && luecke ? 'unbekannt viele gelaufen' : `${luecke || ausserhalb.size ? 'mindestens ' : ''}${gelaufen} gelaufen`;
    return `${motor} ${lief}, ${abgebrochen ? `${abgebrochen} abgebrochen, ` : ''}${weg.length} uebersprungen${enden}${zusatz.length ? ` (${zusatz.join('; ')})` : ''}`;
  });
  if (unklar.length) teile.push(`nicht zuordenbar uebersprungen: ${unklar.length}`);
  const zeilen = [nichtMoeglich
    ? `${KENNUNG} Zaehlung nicht moeglich (${nichtMoeglich}) - unbekannt, welche liefen.`
    : `${KENNUNG} ${luecke ? `Zaehlung unvollstaendig (${[...new Set(stoerungen)].join('; ')}) - ` : ''}${teile.join(' | ')}`];
  for (const motor of motoren) {
    const weg = klar.filter((s) => s.motor === motor);
    if (weg.length) zeilen.push(`${KENNUNG} NICHT GEPRUEFT in ${motor}: ${jeDatei(weg)}`);
  }
  const vorher = starts.filter((s) => endeArt(s) && !s.schliesst);
  if (vorher.length) zeilen.push(`${KENNUNG} Browser endete vor dem Schliessen oder unklar: ${jeDatei(vorher)}`);
  if (unklar.length) zeilen.push(`${KENNUNG} nicht zuordenbar uebersprungen: ${jeDatei(unklar)}`);
  if (veraltet.length) zeilen.push(`${KENNUNG} KEIN_BROWSER_TEST in scripts/browser-zaehlung.mjs veraltet, Datei fehlt: ${veraltet.join(', ')}`);
  return zeilen;
}

/**
 * Ruft einmal `melde`, sobald feststeht, dass der Browser schliesst. Hoert nur mit: Ein eigener
 * 'data'-Empfaenger wuerde Playwright oder Puppeteer Ausgaben wegnehmen, deshalb wird durchgereicht.
 */
function beobachteSchliessen(kind, melde) {
  let gemeldet = false;
  const einmal = () => { if (!gemeldet) { gemeldet = true; melde(); } };
  const rohr = kind.stdio?.[3]; // Playwright schickt seine Befehle hierueber, die Antworten kommen ueber [4]
  if (typeof rohr?.write === 'function') {
    const { write } = rohr;
    rohr.write = function (daten, ...rest) {
      // Nach dem Ende des Browsers oder ohne eine einzige Antwort von ihm beweist der Befehl nichts.
      if (typeof daten === 'string' && daten.length < 300 && /"(?:Browser|Playwright)\.close"/.test(daten)
        && kind.exitCode === null && kind.signalCode === null && kind.stdio[4]?.bytesRead > 0) einmal();
      return write.call(this, daten, ...rest);
    };
  }
  if (kind.stderr) {
    const { emit } = kind.stderr;
    let rest = '';
    kind.stderr.emit = function (name, daten, ...mehr) {
      if (name === 'data' && !gemeldet) {
        rest = (rest + daten).slice(-4000);
        if (rest.includes('Teardown watchdog expired')) einmal();
      }
      return emit.call(this, name, daten, ...mehr);
    };
  }
}

const relativ = (datei) => (datei ? path.relative(process.cwd(), datei).split(path.sep).join('/') : '');

// Rolle 1: im Prozess einer Testdatei. Der Kanal meldet im Aufruf von spawn(), deshalb ist
// der laufende Test hier bekannt; das Programm steht erst fest, wenn es gestartet ist.
const protokoll = process.env[PROTOKOLL_VARIABLE];
if (MOEGLICH && protokoll && process.env.NODE_TEST_CONTEXT) {
  // Eine Stoerung geht ueber stderr an den Reporter: das klappt auch, wenn das Protokoll nicht schreibbar ist.
  const ohneStoerung = (tu) => { try { tu(); } catch (e) { process.stderr.write(`${STOERUNG} ${e.code || e.name}\n`); } };
  const schreibe = (eintrag) => fs.appendFileSync(protokoll, `${JSON.stringify(eintrag)}\n`);
  let nummer = 0;
  diagnostics.subscribe('child_process', ({ process: kind }) => ohneStoerung(() => {
    const kontext = nodeTest.getTestContext();
    const inTest = kontext && kontext.fullName !== '<root>'; // <root>: before()/beforeEach() der Datei
    kind.once('spawn', () => ohneStoerung(() => {
      const motor = motorAusProgramm(kind.spawnfile);
      if (!motor) return;
      const id = `${process.pid}-${++nummer}`;
      schreibe({ id, motor, datei: relativ(process.argv[1]), test: inTest ? kontext.fullName : '', name: inTest ? kontext.name : '' });
      beobachteSchliessen(kind, () => ohneStoerung(() => schreibe({ id, schliesst: true })));
      kind.once('exit', (code, signal) => { if (code || signal) ohneStoerung(() => schreibe({ id, code, signal })); });
    }));
  }));
}

/** Protokoll lesen; unlesbare Zeilen sind eine Stoerung, die uebrigen gelten weiter. */
function leseProtokoll(datei, stoerungen) {
  let text;
  // scripts/test-temp.mjs legt die Datei leer an: fehlt sie, ging etwas verloren.
  try { text = fs.readFileSync(datei, 'utf8'); } catch (e) { stoerungen.push(`Protokoll nicht lesbar: ${e.code || e.name}`); return []; }
  const starts = new Map();
  let kaputt = 0;
  for (const zeile of text.split('\n').filter(Boolean)) {
    try {
      const e = JSON.parse(zeile);
      if (e.id && e.motor) starts.set(e.id, e);
      else if (starts.has(e.id)) Object.assign(starts.get(e.id), e);
      else kaputt++;
    } catch { kaputt++; }
  }
  if (kaputt) stoerungen.push(`${kaputt} Protokollzeilen nicht lesbar`);
  return [...starts.values()];
}

// Rolle 2: Reporter. Ein Fehler hier risse den ganzen Lauf mit, deshalb wird jeder aufgefangen.
export default async function* reporter(quelle) {
  const skips = [];
  const stoerungen = [];
  const gruppen = new Set();
  const quelltexte = new Map();
  for await (const ereignis of quelle) {
    try {
      const { type, data } = ereignis;
      if (process.env[VERLAUF_VARIABLE] && (type === 'test:dequeue' || type === 'test:complete')) {
        fs.appendFileSync(process.env[VERLAUF_VARIABLE], `${JSON.stringify({ ende: type === 'test:complete', rot: data.details?.passed === false, name: data.name, tiefe: data.nesting })}\n`);
      }
      if (type === 'test:stderr' && String(data.message).includes(STOERUNG)) stoerungen.push('Browserstart nicht aufgezeichnet');
      if (type !== 'test:pass' && type !== 'test:fail') continue;
      if (data.details?.type === 'suite') gruppen.add(JSON.stringify([relativ(data.file), data.name]));
      if (type !== 'test:pass' || data.skip === undefined || data.skip === false) continue;
      if (!quelltexte.has(data.file)) {
        let text = '';
        try { text = fs.readFileSync(data.file, 'utf8'); } catch { /* ohne Quelltext zaehlen Grund und Name */ }
        quelltexte.set(data.file, text);
      }
      const grund = typeof data.skip === 'string' ? data.skip : '';
      const quelltext = quelltexte.get(data.file);
      const motor = motorAusSkip({ name: data.name, grund, quelltext });
      if (!motor && stiller(data.file, quelltext)) continue;
      skips.push({ motor, datei: relativ(data.file), grund });
    } catch (e) { stoerungen.push(`Testergebnis nicht lesbar: ${e.name}`); }
  }
  try {
    // Der Start im before() einer describe-Gruppe traegt den Namen der Gruppe, nicht den eines Tests.
    const starts = MOEGLICH ? leseProtokoll(process.env[PROTOKOLL_VARIABLE], stoerungen)
      .map((s) => (gruppen.has(JSON.stringify([s.datei, s.name])) ? { ...s, test: '' } : s)) : [];
    yield `${zusammenfassung({ starts, skips, stoerungen, nichtMoeglich: MOEGLICH ? '' : `Node ${process.versions.node}`, veraltet: veralteteEintraege() }).join('\n')}\n`;
  } catch (e) { yield `${KENNUNG} Zaehlung unvollstaendig (${e.name}) - unbekannt, welche liefen.\n`; }
}
