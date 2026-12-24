#!/usr/bin/env node
/**
 * Trockenlauf des Angebote-Abgleichs: Was wuerde "Angebote nachfassen" sagen, wenn der Schalter an waere? (24.12.2026)
 *
 *   npm run -s angebote:trockenlauf                            # alle offenen Angebote
 *   npm run -s angebote:trockenlauf -- --nur AG9901,AG9902     # nur diese (Stichprobe; mit einer Nummer: ihr Ergebnis)
 *
 * Nur lesend ueber die Wege des Dashboard-Dienstes (verkauf@ mit EXAMINE und BODY.PEEK, Kalender; kontakt@ nur mit
 * Schalter angeboteKontaktPostfach). Schreibt nichts, sendet nichts, braucht den Schalter angeboteAbgleich nicht und setzt
 * ihn nicht. Ausgabe nur Zahlen: keine Namen, Adressen, Betraege oder Angebotsnummern, bei Stoerung nur die Quelle.
 * Exit 0 = gerechnet, 1 = eine Quelle war gestoert (Zahlen dann nicht als Stichprobe nehmen), 2 = nicht moeglich.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApi } from '../../scripts/dashboard-api.mjs';
import { NICHT_PRUEFBAR_GRUND } from '../../docs/ai-dashboard/lib/angebote-nachfassen.mjs';
import { agNummern } from '../lib/laufzettel.mjs';

export function trockenlaufText(z) {
  return [
    `Trockenlauf (nichts geschrieben): ${z.angebote} offene Angebote`,
    `  beantwortet:    ${z.beantwortet}`,
    `  nicht prüfbar:  ${z.nichtPruefbar}`,
    ...Object.entries(z.gruende).map(([g, n]) => `    ${n} × ${NICHT_PRUEFBAR_GRUND[g]}`),
    `  keine Antwort:  ${z.keineAntwort}`,
    `Kunden, die auf uns warten: ${z.wartetAufUns}. Ausgeblendet wegen Termin, Rechnung oder Variante: ${z.ausgeblendet} (oben mitgezählt).`,
    z.kontakt ? 'verkauf@ und kontakt@ gelesen.' : 'Nur verkauf@ gelesen, kontakt@ nicht: „keine Antwort“ heißt keine Antwort in verkauf@.',
    ...(z.nichtGefunden ? [`${z.nichtGefunden} der angegebenen Nummern sind nicht unter den offenen Angeboten.`] : []),
    ...(z.gestoert.length ? [`ACHTUNG: gestört oder nicht eingerichtet: ${z.gestoert.join(', ')}. Bitte später wiederholen.`] : []),
  ].join('\n');
}

async function main(args) {
  const nur = args[0] === '--nur' ? args.slice(1).join(' ') : null;
  if (args.length && !agNummern(nur || '').length) {
    console.error('Aufruf: npm run -s angebote:trockenlauf [-- --nur AG9901,AG9902]');
    return 2;
  }
  const z = await createApi().lexwareAngeboteTrockenlauf({ nur });
  if (!z) { console.error('Keine offenen Angebote abgelegt (offen.json fehlt oder ist leer) – zuerst die Routine „Lexware-Angebote“ laufen lassen.'); return 2; }
  console.log(trockenlaufText(z));
  return z.gestoert.length ? 1 : 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Fehlertexte koennen Adressen enthalten: nur die Art nennen.
  process.exitCode = await main(process.argv.slice(2)).catch((e) => { console.error(`Trockenlauf abgebrochen (${e?.code || e?.name || 'Fehler'}).`); return 2; });
}
