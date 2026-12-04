#!/usr/bin/env node
/**
 * Vorpruefung der geplanten Aufgabe `ki-lernen-youtube` ohne KI (Audit Nr. 18). Erster Schritt der
 * Aufgabe; Logik in operations/lib/ki-lernen-vorpruefung.mjs, gemeinsamer Rumpf in lib/ki-vorpruefung.mjs.
 *
 *   node operations/scripts/ki-lernen-vorpruefung.mjs           # eine Zeile: START: <Grund> oder NICHTS: <Grund>
 *   node operations/scripts/ki-lernen-vorpruefung.mjs --trocken # dasselbe, ohne den Merkzettel zu schreiben
 *
 * Bei NICHTS endet die Aufgabe mit "Keine neuen Videos seit dem letzten Lauf." Bei START arbeitet sie
 * wie bisher (Schritt 1 holt die Liste noch einmal; `abruf.sh liste` merkt nichts, die Liste bleibt gleich).
 * Es gibt kein --erledigt: die Vorpruefung hat keinen Zustand ausser Zaehlern fuers Nachmessen.
 * Exit 0 immer, 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { laufe } from '../lib/ki-vorpruefung.mjs';
import { ID, abrufPfad, bewerteAbruf } from '../lib/ki-lernen-vorpruefung.mjs';

const ZEITLIMIT_MS = 120_000;

function echterAbruf(skript) {
  if (!fs.existsSync(skript)) throw new Error(`${skript} fehlt`);
  const r = spawnSync('sh', [skript, 'liste'], { encoding: 'utf8', timeout: ZEITLIMIT_MS, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) throw new Error(r.error.message);
  return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const privat = privatDir(env);
  if (argv.includes('--erledigt')) {
    (deps.fehler || console.error)('ki-lernen-vorpruefung kennt kein --erledigt (kein Zustand)');
    return 2;
  }
  return laufe({
    id: ID, argv, privat, env, jetzt: deps.jetzt, aus: deps.aus, fehlerAus: deps.fehler,
    pruefe: async () => bewerteAbruf((deps.abruf || echterAbruf)(abrufPfad(privat))),
  });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
