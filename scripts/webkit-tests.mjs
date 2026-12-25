#!/usr/bin/env node
/**
 * WebKit-Tests (Safari) finden und starten - fuer .github/workflows/webkit-tests.yml und lokal.
 *
 *   npm run -s webkit:tests                 alle Testdateien mit WebKit-Tests
 *   npm run -s webkit:tests -- --liste      nur zeigen, welche Dateien das sind (braucht kein npm ci)
 *
 * Drei Urteile, denn eine Stoerung der Umgebung ist kein Befund am Shop:
 *   gruen  Exit 0  alle WebKit-Tests liefen und sind gruen
 *   rot    Exit 1  WebKit lief, und mindestens ein Test ist rot. In der CI wird der Check rot.
 *                  Das gilt auch, wenn danach die Zeitgrenze zuschlaegt.
 *   offen  Exit 3  kein Urteil: Zeitgrenze ohne roten Test, Browser startet nicht, Zaehlung unklar oder ein Test
 *                  uebersprungen. In der CI ein grauer Check; dann von Hand auf dem Mac pruefen.
 *
 * Gestartet werden ganze Dateien, also auch ihre Chromium-Tests. Welche Datei WebKit einbindet,
 * entscheidet scripts/browser-zaehlung.mjs. Ein WebKit-Test, den die Regel nicht erkennt, steht
 * weiter in der Zeile "NICHT GEPRUEFT in WebKit" der PR-Validierung.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERLAUF_VARIABLE, bindetWebkitEin } from './browser-zaehlung.mjs';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Kuerzer als die Zeitgrenze des Schritts im Workflow (8 min): nur so kann das Skript noch sagen, wo es hing.
const FRIST_MS = Number(process.env.TP_WEBKIT_FRIST_MS) || 7 * 60_000;
const EXIT = { gruen: 0, rot: 1, offen: 3 };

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
      .filter((n) => bindetWebkitEin(fs.readFileSync(path.join(voll, n), 'utf8'))).map((n) => `${ordner}/${n}`);
  });
}

/** { urteil: 'gruen' | 'rot' | 'offen', befund, rot: Namen, zeilen } - siehe Dateikopf. */
export function beurteile({ exitCode, ausgabe, abgelaufen = false, rotBisher = [] }) {
  const text = String(ausgabe || '');
  const zeilen = text.split('\n').filter((z) => z.startsWith('BROWSER-TESTS:'));
  // Nach der Zeitgrenze gilt der Verlauf: Rote Untertests druckt der Spec-Reporter erst, wenn der aeussere
  // Test endet, und beim Abbrechen kaemen Tests dazu, die nur wegen des Abbruchs scheitern.
  if (abgelaufen) {
    const rot = [...new Set(rotBisher)];
    return { urteil: rot.length ? 'rot' : 'offen', befund: [...(rot.length ? [`${rot.length} rot`] : []), 'Lauf nicht beendet'].join(', '), rot, zeilen };
  }
  // Der Spec-Reporter nennt rote Tests zweimal (im Lauf und unter "failing tests").
  const rot = [...new Set([...text.matchAll(/^\s*✖ (.+?) \([\d.]+ms\)/gm)].map((m) => m[1]))];
  const erste = zeilen[0] || '';
  const ergebnis = (urteil, befunde) => ({ urteil, befund: befunde.join(', '), rot, zeilen });

  // "mindestens 0 gelaufen": Browser in before() gestartet, er lief also.
  const zahl = /WebKit (mindestens )?(\d+) gelaufen(?:, (\d+) abgebrochen)?, (\d+) uebersprungen(, \d+ (?:per Signal beendet|nach dem Schliessen abgebrochen))?/.exec(erste);
  // Haengt WebKit unter Last nur beim Schliessen, steht es nicht unter "gelaufen"; die Tests liefen trotzdem.
  const lief = Boolean(zahl) && (Boolean(zahl[1]) || zahl[2] !== '0' || Boolean(zahl[5]));
  const luecken = [];
  if (!zahl || /Zaehlung unvollstaendig/.test(erste)) luecken.push('unbekannt, wie viele in WebKit liefen');
  else if (!lief) luecken.push('kein Test lief in WebKit');
  if (zahl?.[3]) luecken.push(`${zahl[3]} abgebrochen`);
  if (zahl && zahl[4] !== '0') luecken.push(`${zahl[4]} uebersprungen`);
  const unklar = /nicht zuordenbar uebersprungen: (\d+)/.exec(erste)?.[1];
  if (unklar) luecken.push(`${unklar} uebersprungen ohne Angabe des Browsers`);

  if (rot.length && lief) return ergebnis('rot', [`${rot.length} rot`, ...luecken]);
  if (rot.length) luecken.unshift(`${rot.length} rot`);
  else if (exitCode !== 0) luecken.unshift(`Lauf endet mit Exit ${exitCode}`);
  return ergebnis(luecken.length ? 'offen' : 'gruen', luecken);
}

/** Aus dem Verlauf des Reporters: offene Tests (aeusserster zuerst) und schon beendete rote. */
export function leseVerlauf(verlauf) {
  const offen = [];
  const rotBisher = [];
  for (const zeile of String(verlauf || '').split('\n').filter(Boolean)) {
    let e;
    try { e = JSON.parse(zeile); } catch { continue; } // beim Abbruch halb geschrieben
    if (!e.ende) { offen.push(e); continue; }
    if (e.rot) rotBisher.push(e.name);
    const i = offen.findLastIndex((o) => o.name === e.name && o.tiefe === e.tiefe);
    if (i >= 0) offen.splice(i, 1);
  }
  return { offen: offen.map((e) => e.name), rotBisher };
}

/** Startet die Dateien; die Ausgabe laeuft sofort mit, damit auch ein Abbruch von aussen ein Protokoll hinterlaesst. */
async function starteTests(dateien) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'webkit-tests-'));
  const verlauf = path.join(ordner, 'verlauf.jsonl');
  const env = { ...process.env, [VERLAUF_VARIABLE]: verlauf };
  let ausgabe = '';
  let stand = null; // Verlauf im Augenblick der Zeitgrenze, vor dem Abbrechen
  const kind = spawn(process.execPath, [path.join('scripts', 'test-temp.mjs'), '--test', '--test-concurrency=1', ...dateien],
    { cwd: WURZEL, env, stdio: ['ignore', 'pipe', 'inherit'] });
  kind.stdout.setEncoding('utf8').on('data', (d) => { ausgabe += d; process.stdout.write(d); });
  const frist = setTimeout(() => { stand = leseVerlauf(fs.existsSync(verlauf) ? fs.readFileSync(verlauf, 'utf8') : ''); kind.kill('SIGTERM'); }, FRIST_MS); // test-temp beendet die ganze Gruppe
  const exitCode = await new Promise((ok) => { kind.on('error', () => ok(null)); kind.on('close', ok); });
  clearTimeout(frist);
  fs.rmSync(ordner, { recursive: true, force: true });
  return { exitCode, ausgabe, abgelaufen: Boolean(stand), ...stand };
}

/** Werte fuer spaetere Schritte des Workflows; lokal ohne Wirkung. */
function ausgeben(werte) {
  if (!process.env.GITHUB_OUTPUT) return;
  const ende = `ENDE_${process.pid}_${Date.now()}`;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(werte).map(([k, v]) => `${k}<<${ende}\n${v}\n${ende}\n`).join(''));
}

async function main(argv) {
  const unbekannt = argv.filter((a) => a !== '--liste');
  if (unbekannt.length) { console.error(`Unbekannte Option ${unbekannt[0]} (erlaubt: --liste)`); return 2; }
  const dateien = webkitDateien();
  const liste = argv.includes('--liste');
  if (liste) ausgeben({ anzahl: dateien.length });
  if (!dateien.length) { console.log('WEBKIT-TESTS: keine Testdatei mit WebKit-Tests erkannt, nichts gestartet.'); return 0; }
  console.log(`WEBKIT-TESTS: ${dateien.length} Datei(en): ${dateien.join(', ')}`);
  if (liste) return 0;

  const lauf = await starteTests(dateien);
  const { urteil, befund, rot, zeilen } = beurteile(lauf);
  const text = [...zeilen, ...rot.map((n) => `ROT: ${n}`),
    ...(lauf.abgelaufen ? [`Zeitgrenze ${Math.round(FRIST_MS / 1000)} s. Zuletzt lief: ${lauf.offen.join(' > ') || 'unbekannt'}`] : [])].join('\n');
  const schluss = { gruen: 'alle gelaufen und gruen', rot: `ROT - ${befund}`, offen: `KEIN URTEIL - ${befund}` }[urteil];
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### WebKit-Tests: ${schluss}\n\n\`\`\`\n${text}\n\`\`\`\n`);
  if (urteil !== 'gruen' && process.env.GITHUB_ACTIONS) console.log(`::${urteil === 'rot' ? 'error' : 'warning'} title=WebKit-Tests::${schluss}`);
  ausgeben({ urteil, befund, text: text.slice(0, 6000) });
  if (lauf.abgelaufen) console.log(text.split('\n').at(-1));
  console.log(`WEBKIT-TESTS: ${schluss}`);
  return EXIT[urteil];
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
