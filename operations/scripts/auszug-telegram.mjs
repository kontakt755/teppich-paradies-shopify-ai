#!/usr/bin/env node
/**
 * Telegram-Abholer des Sekretaers (Kontoauszug, Notizbuch, Posteingang-Antworten, Bestell- und Versandbefehle,
 * freie Fragen), ohne KI. Ablauf: operations/lib/auszug-telegram.mjs.
 *
 *   npm run -s zahlung:auszug-telegram            # ein Abruf (wie bis 08.12.2026 alle 5 Minuten)
 *   node operations/scripts/auszug-telegram.mjs --dauer
 *       Dauerbetrieb (LaunchAgent net.teppich-paradies.auszug-telegram, KeepAlive, seit 08.12.2026): Long Polling,
 *       ein Knopfdruck oder „B3 ja“ wird in Sekunden verarbeitet statt nach bis zu 5 Minuten. Nebentakte
 *       (Filter, Neuerungen, Notizbuch) hoechstens einmal je Minute. Nach DAUER_MAX_MS endet der Prozess sauber
 *       und launchd startet ihn neu (frischer Stand nach jedem Nachziehen, kein schleichender Speicherverbrauch).
 *
 * Die eigene IBAN kommt aus $TP_PRIVAT_DIR/zahlungen/konfiguration.json (auftraggeber.iban).
 * Die Ausgabe nennt nur Zahlen.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auszugAbholen, LANG_WARTEN_SEK } from '../lib/auszug-telegram.mjs';
import { starteFragenLauf } from '../lib/sekretaer-fragen.mjs';

const DAUER_MAX_MS = 6 * 3_600_000;
const NEBENTAKT_MS = 60_000;
/** Wartezeit nach Fehlern: 5 s, 15 s, 30 s, dann 60 s. 409 (zweiter Abholer) immer 60 s. */
const PAUSEN_MS = [5_000, 15_000, 30_000, 60_000];

const pause = ms => new Promise(r => setTimeout(r, ms));
const nurZahlen = r => JSON.stringify({ zeit: new Date().toISOString(), ...r });

function iban(privat) {
  const konfig = JSON.parse(fs.readFileSync(path.join(privat, 'zahlungen', 'konfiguration.json'), 'utf8'));
  const wert = String(konfig?.auftraggeber?.iban || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!wert) throw new Error('auftraggeber.iban fehlt in zahlungen/konfiguration.json');
  return wert;
}

/** Ein Abruf wie bisher (Aufruf von Hand, Tests). */
async function einmal(privat) {
  const r = await auszugAbholen({ privat, iban: iban(privat), fragenStarten: starteFragenLauf });
  console.log(nurZahlen(r));
  if (r.antwortFehler || r.notizbuchFehler || r.fragenStartFehler) process.exitCode = 1;
}

/** Dauerbetrieb mit Long Polling. Protokolliert nur Zyklen, in denen etwas geschah, und Fehler. */
async function dauer(privat) {
  const ende = Date.now() + DAUER_MAX_MS;
  let nebentaktAm = 0;
  let fehlerInFolge = 0;
  let halt = false;
  // Beim Stoppen (Nachziehen, Neustart) den laufenden Zyklus zu Ende bringen, damit keine Nachricht halb verarbeitet
  // wird; spaetestens nach 15 s enden (launchd erzwingt nach 20 s). Wartet der Zyklus nur auf Telegram, ist das gefahrlos.
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { halt = true; setTimeout(() => process.exit(0), 15_000).unref(); });
  const kontoIban = iban(privat);
  while (!halt && Date.now() < ende) {
    const nebentakte = Date.now() - nebentaktAm >= NEBENTAKT_MS;
    try {
      const r = await auszugAbholen({ privat, iban: kontoIban, fragenStarten: starteFragenLauf, warten: LANG_WARTEN_SEK, nebentakte });
      if (nebentakte) nebentaktAm = Date.now();
      fehlerInFolge = 0;
      if (r.schritt !== 'abgeholt') { console.log(nurZahlen(r)); await pause(60_000); continue; }
      const etwas = Object.keys(r).some(k => !['schritt', 'angenommen', 'abgelehnt', 'uebergangen', 'offset'].includes(k)) || r.angenommen || r.abgelehnt || r.uebergangen;
      if (etwas) console.log(nurZahlen(r));
    } catch (e) {
      const zweiter = e?.status === 409;
      const ms = zweiter ? 60_000 : PAUSEN_MS[Math.min(fehlerInFolge, PAUSEN_MS.length - 1)];
      fehlerInFolge += 1;
      console.error(`${new Date().toISOString()} ${zweiter ? 'Ein zweiter Abholer fragt Telegram ab' : String(e?.message || e)} – nächster Versuch in ${ms / 1000} s`);
      await pause(ms);
    }
  }
}

try {
  const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const args = process.argv.slice(2);
  if (args.some(a => a !== '--dauer') || args.length > 1) throw new Error(`Unbekanntes Argument: ${args.join(' ')}`);
  if (args[0] === '--dauer') await dauer(privat); else await einmal(privat);
} catch (e) {
  console.error(String(e?.message || e));
  process.exitCode = 1;
}
