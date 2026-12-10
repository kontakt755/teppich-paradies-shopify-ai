#!/usr/bin/env node
/**
 * Auswertung des Gespraechsverlaufs des Telegram-Sekretaers (sekretaer-verlauf.mjs), fuer den Lernlauf und fuer die
 * Frage „Was fragt der Inhaber immer wieder, was fehlt dem Sekretaer?“.
 *
 *   npm run -s sekretaer:verlauf                 letzte 7 Tage: Zahlen je Weg, wiederholte Fragen, Nachfassen
 *   npm run -s sekretaer:verlauf -- --tage 14    anderer Zeitraum (1 bis 60)
 *   npm run -s sekretaer:verlauf -- --fragen     zusaetzlich jede freie Frage im Wortlaut
 *
 * Die Ausgabe enthaelt Texte des Inhabers (Kundenbezuege): nur lokal lesen, nie ins Repository oder in ein Issue.
 */
import os from 'node:os';
import path from 'node:path';
import { auswertung } from '../lib/sekretaer-verlauf.mjs';

const args = process.argv.slice(2);
let tage = 7;
let mitFragen = false;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--tage' && /^\d{1,2}$/.test(args[i + 1] || '') && Number(args[i + 1]) >= 1 && Number(args[i + 1]) <= 60) { tage = Number(args[i + 1]); i += 1; }
  else if (args[i] === '--fragen') mitFragen = true;
  else { console.error(`Unbekanntes Argument: ${args[i]}`); process.exit(1); }
}
const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const a = auswertung(privat, { tage });
const uhr = iso => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
console.log(`Sekretär-Verlauf, letzte ${a.tage} Tage: ${a.eingehend} Nachrichten des Inhabers, ${a.ausgehend} Antworten.`);
console.log('\nJe Weg (frage = musste die KI übernehmen):');
for (const [art, n] of Object.entries(a.jeArt).sort((x, y) => y[1] - x[1])) console.log(`  ${String(n).padStart(4)}  ${art}`);
console.log(`\nWiederholte freie Fragen (${a.wiederholt.length}):`);
for (const w of a.wiederholt.slice(0, 20)) console.log(`  ${w.n}×  ${w.text.slice(0, 160)}`);
console.log(`\nNachgefasst innerhalb von 20 Minuten (${a.nachgefasst.length}):`);
for (const n of a.nachgefasst.slice(-20)) console.log(`  ${uhr(n.zeit)}  „${n.vorher.slice(0, 90)}“ → „${n.dann.slice(0, 90)}“`);
if (mitFragen) {
  console.log(`\nAlle freien Fragen (${a.fragen.length}):`);
  for (const f of a.fragen) console.log(`  ${uhr(f.zeit)}  ${f.text.slice(0, 200)}`);
}
