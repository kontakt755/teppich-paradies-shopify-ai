#!/usr/bin/env node
/**
 * Abhaken im Control Center aus Terminal oder KI-Chat, ohne Browser und ohne Anmeldung:
 *
 *   npm run -s abhaken -- "#1335 bestellt"
 *   npm run -s abhaken -- "#1335 ist da" "#1302 bestellt"
 *
 * Befehle wie per Telegram (operations/lib/abhaken-befehle.mjs): bestellt, geliefert/ist da, Kunde informiert,
 * nachgefasst, abhaken, Haken weg. Das Skript legt sie nur in den Eingang; gebucht wird im Dashboard-Dienst mit
 * dessen Regeln. Danach wartet es auf dessen Ergebnis aus dem Journal.
 * Exit 0 = alles eingetragen, 1 = abgelehnt, 2 = Aufruf falsch, 3 = Dienst hat nicht rechtzeitig geantwortet.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { abhakenJournalPfad, erkenneAbhaken, merkeAbhaken } from '../lib/abhaken-befehle.mjs';

export async function main(argv, {
  privat = privatDir(), aus = console.log, warteMs = 90_000, taktMs = 1_000, herkunft = `cli-${randomUUID()}`,
} = {}) {
  const befehle = erkenneAbhaken(argv.join('\n'));
  if (!befehle.length) {
    aus('Nicht verstanden, nichts geändert. Beispiel: npm run -s abhaken -- "#1335 bestellt"');
    aus('Möglich: bestellt, ist da, Kunde informiert, nachgefasst, abhaken, Haken weg');
    return 2;
  }
  merkeAbhaken(privat, befehle, { herkunft, von: 'cli' });
  const ids = befehle.map((_, pos) => `a-${herkunft}-${pos}`);
  const ende = Date.now() + warteMs;
  for (;;) {
    let journal = {};
    try { journal = JSON.parse(fs.readFileSync(abhakenJournalPfad(privat), 'utf8')).befehle || {}; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (ids.every(id => journal[id])) {
      for (const id of ids) aus(`${journal[id].ok ? '✓' : '✗'} ${journal[id].text}`);
      return ids.every(id => journal[id].ok) ? 0 : 1;
    }
    if (Date.now() >= ende) {
      aus('Befehl liegt im Eingang, das Control Center hat noch nicht geantwortet (läuft der Dienst?). Nicht erneut senden.');
      return 3;
    }
    await new Promise(r => setTimeout(r, taktMs));
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
