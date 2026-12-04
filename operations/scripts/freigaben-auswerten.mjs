#!/usr/bin/env node
/**
 * Freigabe-Liste auswerten (Stufe 2): nur Zahlen, keine Inhalte. Je Art: vorgelegt, erledigt, nicht
 * noetig (je Grund) und die Quote "erledigt / abgehakt" - so sieht der Inhaber, welche Vorschlaege
 * des Sekretaers wirklich gebraucht werden und welche nicht. Nur lesen.
 *
 *   node operations/scripts/freigaben-auswerten.mjs [--tage 14]
 *
 * Exit 0 = ausgegeben; 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { liesAbgehakt, offeneFreigaben, freigabenAuswertung, FreigabeFehler, GRUENDE } from '../lib/freigabe-liste.mjs';

const GRUND_TEXT = { 'schon-erledigt': 'schon erledigt', unbrauchbar: 'Entwurf unbrauchbar', 'nicht-relevant': 'nicht relevant', doppelt: 'doppelt', 'ohne-angabe': 'ohne Angabe' };

export function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehler = deps.fehler || console.error;
  const jetzt = deps.jetzt || new Date();
  let tage = 14;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--tage' && /^\d{1,4}$/.test(argv[i + 1] || '') && Number(argv[i + 1]) > 0) { tage = Number(argv[i + 1]); i += 1; } else { fehler(`Aufruf: freigaben-auswerten.mjs [--tage <Zahl>] (unbekannt: ${argv[i]})`); return 2; }
  }
  const privat = deps.privat || privatDir(env);
  let stand;
  try { stand = liesAbgehakt(privat); } catch (e) {
    if (!(e instanceof FreigabeFehler)) throw e;
    fehler(e.message);
    return 1;
  }
  // Offene Vorschlaege sind nur Beiwerk: faellt eine Quelle aus, zaehlt trotzdem der Abhak-Stand.
  let offen = [];
  try { offen = offeneFreigaben(privat, jetzt).offen; } catch (e) {
    if (!(e instanceof FreigabeFehler)) throw e;
    aus(`Hinweis: offene Vorschläge nicht lesbar (${e.message}), gezählt wird nur der Abhak-Stand.`);
  }
  const r = freigabenAuswertung(stand, offen, { jetzt, tage });
  aus(`Freigabe-Liste, letzte ${tage} Tage (vorgelegt = abgehakt + jetzt noch offen)`);
  if (!r.arten.length) { aus('Noch nichts abgehakt oder offen.'); return 0; }
  for (const a of r.arten) {
    aus(`\n${a.art}`);
    aus(`  vorgelegt ${a.vorgelegt} · offen ${a.offen} · abgehakt ${a.abgehakt}`);
    aus(`  erledigt ${a.erledigt} · nicht nötig ${a.nichtNoetig}${a.nichtNoetig ? ` (${[...GRUENDE, 'ohne-angabe'].filter(g => a.gruende[g]).map(g => `${GRUND_TEXT[g]} ${a.gruende[g]}`).join(', ')})` : ''}`);
    aus(`  Quote erledigt ÷ abgehakt: ${a.quote === null ? '–' : `${a.quote} %`}`);
  }
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
