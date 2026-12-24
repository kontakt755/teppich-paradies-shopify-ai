#!/usr/bin/env node
/**
 * WebKit-Tests (Safari) finden und starten - fuer .github/workflows/webkit-tests.yml und lokal.
 *
 *   npm run -s webkit:tests                 alle Testdateien mit WebKit-Tests, Exit 1 bei einem Befund
 *   npm run -s webkit:tests -- --liste      nur zeigen, welche Dateien das sind (braucht kein npm ci)
 *
 * Die PR-Validierung hat kein WebKit und ueberspringt diese Tests. Anders als dort ist hier ein
 * uebersprungener oder gar nicht gestarteter WebKit-Test ein Befund: sonst waere der Lauf gruen,
 * ohne Safari geprueft zu haben. Gestartet werden ganze Dateien, also auch ihre Chromium-Tests.
 *
 * Gefunden wird, was `webkit` am Zeilenanfang einbindet (`import { webkit } from …`, auch
 * mehrzeilig, auch aus einem Helfer). Ein WebKit-Test ohne diese Einbindung steht weiter in der
 * Zeile "NICHT GEPRUEFT in WebKit" der PR-Validierung.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EINBINDUNG = /^import\s[^;'"]*\bwebkit\w*\b[^;'"]*\sfrom\s*['"]|^(?:const|let|var)\s[^;'"=]*\bwebkit\b[^;'"=]*=\s*(?:await\s+)?(?:import|require)\(/m;

export const hatWebkitTest = (quelltext) => EINBINDUNG.test(quelltext);

/** Dieselben Ordner wie `npm test`, damit keine Suite vergessen wird. */
export function testOrdner(wurzel = WURZEL) {
  const befehl = JSON.parse(fs.readFileSync(path.join(wurzel, 'package.json'), 'utf8')).scripts.test;
  return [...befehl.matchAll(/(\S+)\/\*\.test\.mjs/g)].map((m) => m[1]);
}

export function webkitDateien(wurzel = WURZEL) {
  return testOrdner(wurzel).flatMap((ordner) => {
    const voll = path.join(wurzel, ordner);
    if (!fs.existsSync(voll)) return [];
    return fs.readdirSync(voll).filter((n) => n.endsWith('.test.mjs')).sort()
      .filter((n) => hatWebkitTest(fs.readFileSync(path.join(voll, n), 'utf8'))).map((n) => `${ordner}/${n}`);
  });
}

/** Leerer `befund` = alle WebKit-Tests liefen und sind gruen. */
export function beurteile({ exitCode, ausgabe }) {
  const text = String(ausgabe || '');
  const zeilen = text.split('\n').filter((z) => z.startsWith('BROWSER-TESTS:'));
  // Der Spec-Reporter nennt rote Tests zweimal (im Lauf und unter "failing tests").
  const rot = [...new Set([...text.matchAll(/^\s*✖ (.+?) \([\d.]+ms\)/gm)].map((m) => m[1]))];
  const zahl = /WebKit (\d+) gelaufen(?:, (\d+) abgebrochen)?, (\d+) uebersprungen/.exec(zeilen[0] || '');
  const befunde = [];
  if (rot.length) befunde.push(`${rot.length} rot`);
  else if (exitCode !== 0) befunde.push(`Lauf endet mit Exit ${exitCode}`);
  if (!zahl) befunde.push('unbekannt, wie viele in WebKit liefen');
  else {
    if (zahl[1] === '0') befunde.push('kein Test lief in WebKit');
    if (zahl[2]) befunde.push(`${zahl[2]} abgebrochen`);
    if (zahl[3] !== '0') befunde.push(`${zahl[3]} uebersprungen`);
  }
  return { befund: befunde.join(', '), rot, zeilen };
}

/** Werte fuer spaetere Schritte des Workflows; lokal ohne Wirkung. */
function ausgeben(werte) {
  if (!process.env.GITHUB_OUTPUT) return;
  const ende = `ENDE_${process.pid}_${Date.now()}`;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(werte).map(([k, v]) => `${k}<<${ende}\n${v}\n${ende}\n`).join(''));
}

function melde({ befund, text }) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### WebKit-Tests: ${befund || 'alle grün'}\n\n\`\`\`\n${text}\n\`\`\`\n`);
  if (befund && process.env.GITHUB_ACTIONS) console.log(`::warning title=WebKit-Tests::${befund}`);
  ausgeben({ fertig: 'ja', befund, text: text.slice(0, 6000) });
}

function main(argv) {
  const unbekannt = argv.filter((a) => a !== '--liste');
  if (unbekannt.length) { console.error(`Unbekannte Option ${unbekannt[0]} (erlaubt: --liste)`); return 2; }
  const dateien = webkitDateien();
  const liste = argv.includes('--liste');
  if (liste) ausgeben({ anzahl: dateien.length });
  if (!dateien.length) { console.log('WEBKIT-TESTS: keine Testdatei mit WebKit-Tests vorhanden, nichts zu pruefen.'); return 0; }
  console.log(`WEBKIT-TESTS: ${dateien.length} Datei(en): ${dateien.join(', ')}`);
  if (liste) return 0;
  const r = spawnSync(process.execPath, [path.join('scripts', 'test-temp.mjs'), '--test', '--test-concurrency=1', ...dateien],
    { cwd: WURZEL, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r.stdout || '');
  const { befund, rot, zeilen } = beurteile({ exitCode: r.status, ausgabe: r.stdout });
  melde({ befund, text: [...zeilen, ...rot.map((n) => `ROT: ${n}`)].join('\n') });
  console.log(`WEBKIT-TESTS: ${befund ? `BEFUND - ${befund}` : 'alle gelaufen und gruen'}`);
  return befund ? 1 : 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
