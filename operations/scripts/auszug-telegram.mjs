#!/usr/bin/env node
/**
 * Kontoauszug per Telegram abholen (Benutzer 04.12.2026), ohne KI, LaunchAgent
 * net.teppich-paradies.auszug-telegram alle 5 Minuten. Ablauf: operations/lib/auszug-telegram.mjs.
 *
 *   npm run -s zahlung:auszug-telegram
 *
 * Die eigene IBAN kommt aus $TP_PRIVAT_DIR/zahlungen/konfiguration.json (auftraggeber.iban).
 * Die Ausgabe nennt nur Zahlen.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { starteFragenLauf } from '../lib/sekretaer-fragen.mjs';

try {
  const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  if (process.argv.length > 2) throw new Error(`Unbekanntes Argument: ${process.argv.slice(2).join(' ')}`);
  const konfig = JSON.parse(fs.readFileSync(path.join(privat, 'zahlungen', 'konfiguration.json'), 'utf8'));
  const iban = String(konfig?.auftraggeber?.iban || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!iban) throw new Error('auftraggeber.iban fehlt in zahlungen/konfiguration.json');
  const r = await auszugAbholen({ privat, iban, fragenStarten: starteFragenLauf });
  console.log(JSON.stringify({ zeit: new Date().toISOString(), ...r }));
  if (r.antwortFehler || r.notizbuchFehler || r.fragenStartFehler) process.exitCode = 1;
} catch (e) {
  console.error(String(e?.message || e));
  process.exitCode = 1;
}
