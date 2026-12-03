#!/usr/bin/env node
/**
 * Vorbereitungspaket je neuem Ausschreibungs-Treffer (ohne KI, ohne Netz):
 *
 *   npm run ausschreibungen:paket              # legt je Treffer ohne Ordner CHECKLISTE.md + KALKULATION.md an
 *   npm run ausschreibungen:paket -- --trocken # schreibt nichts, nennt nur die Ordner, die entstuenden
 *
 * Liest $TP_PRIVAT_DIR/ausschreibungen/status.json (vom Suchlauf). Laeuft sonst automatisch am Ende des
 * Suchlaufs (operations/scripts/ausschreibungen-pruefen.mjs); abschaltbar mit TP_AUSSCHREIBUNG_PAKET=aus.
 * Logik und Regeln: operations/lib/ausschreibung-paket.mjs.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { paketNachSuchlauf } from '../lib/ausschreibung-paket.mjs';

export function main(argv = process.argv.slice(2), deps = {}) {
  const trocken = argv.includes('--trocken');
  const unbekannt = argv.filter(a => a !== '--trocken');
  if (unbekannt.length) throw new Error(`Unbekanntes Argument: ${unbekannt[0]}`);
  return paketNachSuchlauf({ privat: deps.privat || privatDir(), trocken, deps });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const r = main();
    process.exit(r.ok ? 0 : 1);
  } catch (e) { console.error(e.message); process.exit(1); }
}
