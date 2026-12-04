#!/usr/bin/env node
/**
 * Vorpruefung der geplanten Aufgabe `auslauf-sammlungen-abgleichen` ohne KI (Audit Nr. 18). Erster
 * Schritt der Aufgabe; Logik in operations/lib/auslauf-sammlungen-vorpruefung.mjs.
 *
 *   node operations/scripts/auslauf-sammlungen-vorpruefung.mjs            # eine Zeile: START: … oder NICHTS: …
 *   node operations/scripts/auslauf-sammlungen-vorpruefung.mjs --trocken  # dasselbe, ohne den Merkzettel zu schreiben
 *   node operations/scripts/auslauf-sammlungen-vorpruefung.mjs --erledigt # letzter Schritt eines erfolgreichen KI-Laufs
 *
 * Nur lesend (Admin API, aktive Produkte mit Tag auslauf). Ohne Zugang oder bei jedem Fehler: START.
 * Bei NICHTS endet die Aufgabe mit dieser Zeile; bei START arbeitet sie wie bisher und ruft zum Schluss
 * --erledigt auf. Exit 0 immer, 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { laufe } from '../lib/ki-vorpruefung.mjs';
import { ID, entscheide, ladeProdukte, zaehle } from '../lib/auslauf-sammlungen-vorpruefung.mjs';

/** Admin-Abfrage mit dem Zugang des Sync-Dienstes (.env.local); ohne Zugang wirft sie. */
async function echteAbfrage() {
  const { erzeugeProxy } = await import('../sync/zugang.mjs');
  const { proxy } = await erzeugeProxy();
  if (!proxy.live) throw new Error('kein Shopify-Zugang (.env.local ohne Client-ID und Schlüssel)');
  return (query, variablen) => proxy.execute(query, variablen);
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const privat = privatDir(env);
  const jetzt = deps.jetzt || new Date();
  return laufe({
    id: ID, argv, privat, env, jetzt, aus: deps.aus, fehlerAus: deps.fehler,
    pruefe: async zettel => {
      const abfrage = deps.abfrage || await echteAbfrage();
      const z = zaehle(await ladeProdukte(abfrage));
      return entscheide({ zettel, z, jetzt });
    },
  });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
