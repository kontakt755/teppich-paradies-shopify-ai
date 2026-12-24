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
 * Grenzen: Teilen sich mehrere Tests einen ausserhalb gestarteten Browser (z. B. in before()),
 * ist nur der Start bekannt; er steht dann als "Start ausserhalb eines Tests" da. Startet
 * erst ein Unterprozess des Tests den Browser (Skript-Probelauf der Warenkorb-Wache),
 * zaehlt der Test nicht mit - die Zahl ist also nie zu hoch.
 */

import diagnostics from 'node:diagnostics_channel';
import fs from 'node:fs';
import path from 'node:path';
import { getTestContext } from 'node:test';

export const KENNUNG = 'BROWSER-TESTS:';
export const PROTOKOLL_VARIABLE = 'TP_BROWSER_PROTOKOLL';

/** Browser hinter einem gestarteten Programm, sonst null (ffmpeg, node, git ...). */
export function motorAusProgramm(programm) {
  const p = String(programm || '');
  if (/(?:^|[\\/])webkit-\d+[\\/]/i.test(p)) return 'WebKit';
  const name = p.split(/[\\/]/).pop();
  if (/^(?:google[- ]chrome|chrome|chromium|microsoft[- ]edge|msedge)/i.test(name)) return 'Chromium';
  return /^firefox/i.test(name) ? 'Firefox' : null;
}

/** Welcher Browser fehlte einem uebersprungenen Test? null = kein Browser-Test. */
export function motorAusSkip({ name = '', grund = '', quelltext = '' }) {
  const ausText = (t) => (/webkit|safari/i.test(t) ? 'WebKit' : /chrom/i.test(t) ? 'Chromium' : /firefox/i.test(t) ? 'Firefox' : null);
  if (ausText(grund)) return ausText(grund);
  const importe = quelltext.match(/^import .*from\s+['"](?:playwright|puppeteer)(?:-core)?['"]/gm) || [];
  if (!importe.length && !/browser/i.test(grund)) return null;
  if (ausText(name)) return ausText(name);
  // Bindet die Datei nur einen Browser ein, war es dieser (Puppeteer startet hier immer Chrome).
  const moeglich = new Set(importe.flatMap((z) => (/puppeteer/.test(z) ? ['Chromium'] : [/\bchromium\b/.test(z) && 'Chromium', /\bwebkit\b/.test(z) && 'WebKit', /\bfirefox\b/.test(z) && 'Firefox'])).filter(Boolean));
  return moeglich.size === 1 ? [...moeglich][0] : 'Browser unbekannt';
}

/** starts: [{motor, datei, test}] (test leer = ausserhalb), skips: [{motor, datei, grund}] */
export function zusammenfassung({ starts = [], skips = [] }) {
  const motoren = [...new Set(['Chromium', 'WebKit', ...starts.map((s) => s.motor), ...skips.map((s) => s.motor)])];
  const teile = motoren.map((motor) => {
    const gelaufen = new Set(starts.filter((s) => s.motor === motor && s.test).map((s) => JSON.stringify([s.datei, s.test]))).size;
    const ausserhalb = new Set(starts.filter((s) => s.motor === motor && !s.test).map((s) => s.datei));
    const weg = skips.filter((s) => s.motor === motor);
    const zusatz = [];
    const gruende = [...new Set(weg.map((s) => s.grund || 'ohne Grundangabe'))];
    if (gruende.length) zusatz.push(gruende.join('; '));
    if (ausserhalb.size) zusatz.push(`Start ausserhalb eines Tests: ${[...ausserhalb].join(', ')}`);
    if (!gelaufen && !weg.length && !ausserhalb.size) zusatz.push('kein solcher Test in diesem Lauf');
    return `${motor} ${gelaufen} gelaufen, ${weg.length} uebersprungen${zusatz.length ? ` (${zusatz.join('; ')})` : ''}`;
  });
  const zeilen = [`${KENNUNG} ${teile.join(' | ')}`];
  for (const motor of motoren) {
    const jeDatei = new Map();
    for (const s of skips.filter((x) => x.motor === motor)) jeDatei.set(s.datei, (jeDatei.get(s.datei) || 0) + 1);
    if (jeDatei.size) zeilen.push(`${KENNUNG} NICHT GEPRUEFT in ${motor}: ${[...jeDatei].map(([d, n]) => `${d} (${n})`).join(', ')}`);
  }
  return zeilen;
}

const relativ = (datei) => (datei ? path.relative(process.cwd(), datei).split(path.sep).join('/') : '');

// Rolle 1: im Prozess einer Testdatei. Der Kanal meldet im Aufruf von spawn(), deshalb ist
// der laufende Test hier bekannt; das Programm steht erst fest, wenn es gestartet ist.
const protokoll = process.env[PROTOKOLL_VARIABLE];
if (protokoll && process.env.NODE_TEST_CONTEXT) {
  diagnostics.subscribe('child_process', ({ process: kind }) => {
    const test = getTestContext()?.fullName || '';
    kind.once('spawn', () => {
      const motor = motorAusProgramm(kind.spawnfile);
      if (!motor) return;
      try { fs.appendFileSync(protokoll, `${JSON.stringify({ motor, datei: relativ(process.argv[1]), test })}\n`); } catch { /* Zaehlen darf keinen Test stoeren */ }
    });
  });
}

// Rolle 2: Reporter.
export default async function* reporter(quelle) {
  const skips = [];
  const quelltexte = new Map();
  for await (const { type, data } of quelle) {
    if (type !== 'test:pass' || !data.skip) continue;
    if (!quelltexte.has(data.file)) {
      let text = '';
      try { text = fs.readFileSync(data.file, 'utf8'); } catch { /* ohne Datei zaehlt nur der Grund */ }
      quelltexte.set(data.file, text);
    }
    const grund = typeof data.skip === 'string' ? data.skip : '';
    const motor = motorAusSkip({ name: data.name, grund, quelltext: quelltexte.get(data.file) });
    if (motor) skips.push({ motor, datei: relativ(data.file), grund });
  }
  let starts = [];
  try { starts = fs.readFileSync(process.env[PROTOKOLL_VARIABLE], 'utf8').split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { /* kein Browser gestartet */ }
  yield `${zusammenfassung({ starts, skips }).join('\n')}\n`;
}
