#!/usr/bin/env node
/**
 * Vorpruefung der geplanten Aufgabe `gmail-aufraeumen` ohne KI (Audit Nr. 18). Erster Schritt der
 * Aufgabe; Logik in operations/lib/gmail-aufraeumen-vorpruefung.mjs.
 *
 *   node operations/scripts/gmail-aufraeumen-vorpruefung.mjs            # eine Zeile: START: … oder NICHTS: …
 *   node operations/scripts/gmail-aufraeumen-vorpruefung.mjs --trocken  # dasselbe, ohne den Merkzettel zu schreiben
 *   node operations/scripts/gmail-aufraeumen-vorpruefung.mjs --erledigt # letzter Schritt eines erfolgreichen KI-Laufs
 *
 * Bei NICHTS endet die Aufgabe mit dieser Zeile. Bei START arbeitet sie wie bisher und ruft zum Schluss
 * --erledigt auf; erst das merkt die gesehenen Mails. Bricht der Lauf vorher ab, bleiben sie neu und
 * der naechste Takt startet wieder. Kein Postfach-Zugang, IMAP-Fehler oder TP_VORPRUEFUNG=aus: START.
 * Offene Telegram-Antworten (posteingang-fragen.mjs) starten immer; neue Mails, sobald der letzte Lauf
 * SORTIER_STUNDEN her ist (Benutzer 23.12.2026: Posteingang den ganzen Tag ordentlich) oder die Liste faellig ist.
 * Exit 0 immer, 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { laufe, stundenSeit } from '../lib/ki-vorpruefung.mjs';
import { ID, SORTIER_STUNDEN, entscheide, postfachAbfragen } from '../lib/gmail-aufraeumen-vorpruefung.mjs';
import { offeneAntworten, sollSenden, lies, listePfad } from '../lib/posteingang-fragen.mjs';

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const privat = privatDir(env);
  const jetzt = deps.jetzt || new Date();
  return laufe({
    id: ID, argv, privat, env, jetzt, aus: deps.aus, fehlerAus: deps.fehler,
    pruefe: async zettel => {
      // Antworten des Inhabers aus Telegram (posteingang-fragen.mjs) werden stuendlich abgearbeitet.
      const offen = offeneAntworten(privat).length;
      if (offen) return { starten: true, grund: `${offen} Antwort(en) aus Telegram abzuarbeiten` };
      const r = await (deps.abfrage || postfachAbfragen)({ privat });
      if (r.fehler) return { starten: true, grund: `Vorprüfung nicht möglich (${r.fehler})`, fehler: true };
      const e = entscheide({ zettel, gefunden: r.gefunden, jetzt });
      // Sortiert wird den ganzen Tag, die Telegram-Liste geht weiter nur im Buendel raus (sollSenden).
      if (e.starten && !/Pflichtlauf|noch kein/.test(e.grund) && stundenSeit(zettel.abgeglichen.zeit, jetzt) < SORTIER_STUNDEN
        && !sollSenden({ vorher: lies(listePfad(privat), null), jetzt })) {
        return { starten: false, grund: `${e.grund}, gerade erst sortiert, nächster Lauf in der folgenden Stunde` };
      }
      return e;
    },
  });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
