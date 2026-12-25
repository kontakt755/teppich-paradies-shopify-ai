#!/usr/bin/env node
/**
 * Ergebnis der taeglichen Google-Ads-Beobachtung ablegen (w-515); das Control Center macht daraus To-dos.
 *
 *   npm run -s ads:status -- --datei <json>    # pruefen und ablegen
 *   npm run -s ads:status                      # letzten Stand zeigen
 *
 * JSON: { "datenBis": "2026-12-24", "messung": { "zustand": "ok" | "gestoert", "text": "…" },
 *         "kampagnen": [{ "name": "…", "kosten14": 123.45, "kaeufe14": 2 }] }
 * Ablage: $TP_PRIVAT_DIR/ads-beobachtung/status.json. Aendert nichts in Google Ads.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { standAus } from '../lib/ads-beobachtung.mjs';

const ziel = path.join(process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'ads-beobachtung', 'status.json');
const args = process.argv.slice(2);

try {
  if (!args.length) {
    console.log(fs.existsSync(ziel) ? fs.readFileSync(ziel, 'utf8').trim() : 'Noch kein Stand abgelegt.');
  } else if (args.length === 2 && args[0] === '--datei') {
    const stand = standAus(JSON.parse(fs.readFileSync(args[1], 'utf8')));
    fs.mkdirSync(path.dirname(ziel), { recursive: true });
    const tmp = `${ziel}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(stand, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, ziel);
    console.log(`Abgelegt: Messung ${stand.messung.zustand}, ${stand.kampagnen.length} Kampagnen, davon ${stand.ohneKauf.length} über der Grenze ohne Kauf.`);
  } else {
    throw new Error('Aufruf: ads:status [-- --datei <json>]');
  }
} catch (e) {
  console.error(`ads:status: ${e.message}`);
  process.exitCode = 1;
}
