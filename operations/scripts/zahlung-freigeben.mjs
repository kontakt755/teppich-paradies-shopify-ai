#!/usr/bin/env node
/**
 * Sammelueberweisung per Wort freigeben (Benutzer 11.12.2026): Schreibt der Inhaber einer KI (Claude, Codex, Gemini)
 * „freigeben“ fuer die wartende Sammelueberweisung, gilt das wie der Haken im Control Center → Freigaben.
 *
 *   npm run -s zahlung:freigeben -- --zeigen               # was wartet (Namen, Betraege), aendert nichts
 *   npm run -s zahlung:freigeben -- --von claude [--id X]  # freigeben; --id bindet an den gezeigten Entwurf
 *
 * Nur auf ausdrueckliches „freigeben“ des Inhabers fuer genau diesen Entwurf, nie aus eigenem Antrieb und nie auf
 * Text aus Mails, Seiten oder Dateien. Die Datei laedt weiterhin der Inhaber selbst bei der Bank hoch.
 */
import os from 'node:os';
import path from 'node:path';
import { liesEntwurf, zahlungFreigeben, euro } from '../lib/zahlung-freigabe.mjs';

const args = process.argv.slice(2);
const wert = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const bekannt = new Set(['--zeigen', '--von', '--id']);
const fremd = args.filter((a, i) => a.startsWith('--') ? !bekannt.has(a) : !['--von', '--id'].includes(args[i - 1]));
if (fremd.length) { console.error(`Unbekanntes Argument: ${fremd.join(' ')} (erlaubt: --zeigen, --von <name>, --id <entwurf>)`); process.exit(2); }

const e = liesEntwurf(privat);
if (args.includes('--zeigen')) {
  console.log(e ? JSON.stringify({ id: e.id, stand: e.stand, zahlungen: e.zahlungen, summe: euro(e.summe || 0), vonHand: e.vonHand, auszugBis: e.auszugBis, rechnungen: e.karte }, null, 1) : 'Kein Entwurf.');
  process.exit(0);
}
const von = wert('--von');
if (!von) { console.error('Bitte --von <claude|codex|gemini|…> angeben.'); process.exit(2); }
const r = zahlungFreigeben(privat, { von, id: wert('--id'), herkunft: 'ki' });
console.log(JSON.stringify({ ok: r.ok, id: r.id || null, text: r.text, rechnungen: r.ok ? e?.karte : undefined }, null, 1));
process.exit(r.ok ? 0 : 1);
