#!/usr/bin/env node
/**
 * Freigaben-Abgleich: schliesst Karten "Antwort-Entwurf pruefen", sobald im Gmail-Verlauf nach der Kundenmail
 * eine Antwort gesendet wurde (operations/lib/freigabe-abgleich.mjs). Ebenso, wenn aus verkauf@ eindeutig geantwortet wurde
 * (operations/lib/freigabe-abgleich-laden.mjs). Postfaecher nur lesend, Ausgabe nur Zahlen
 * und Freigabe-Nummern.
 *
 *   node operations/scripts/freigaben-abgleich.mjs              # Trockenlauf: nennt nur, was geschlossen wuerde
 *   node operations/scripts/freigaben-abgleich.mjs --schreiben  # schliesst die Karten
 *
 * Exit 0 = gelaufen; 1 = Abgleich ganz oder fuer verkauf@ nicht moeglich (Zugang/Postfach), ungeklaerte Karten bleiben offen; 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { entwurfAbgleich } from '../lib/freigabe-abgleich.mjs';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { postfachZugangPfad } from '../lib/postfach-vorpruefung.mjs';
import { suchenNurLesend } from '../lib/imap-lesen.mjs';
import { ladenAntworten } from '../lib/freigabe-abgleich-laden.mjs';
import { leseLadenZugang, ladenPostfachPfad } from '../lib/laden-mails.mjs';

/** Lauf fuer andere Skripte (Sekretaer): gibt das Ergebnis zurueck, wirft nie. */
export async function abgleichLaufen({ privat, jetzt = new Date(), schreiben = true, suchen = suchenNurLesend, zugangLesen = lesePostfach, ladenZugangLesen = leseLadenZugang } = {}) {
  try {
    const zugang = zugangLesen(postfachZugangPfad(privat))?.zugang || null;
    // Ohne laden-postfach.json (anderer Rechner) bleibt es beim Gmail-Abgleich; ein vorhandener, kaputter Zugang wird gemeldet.
    const l = ladenZugangLesen(ladenPostfachPfad(privat));
    const laden = l?.fehlt ? null : async mailIds => {
      if (!l?.zugang) throw new Error(l?.hinweis || 'Zugang unvollständig');
      return ladenAntworten({ gmailZugang: zugang, ladenZugang: l.zugang, mailIds });
    };
    return await entwurfAbgleich({ privat, jetzt, zugang, suchen, laden, schreiben });
  } catch (e) {
    return { geprueft: 0, geschlossen: [], geschrieben: false, fehler: String(e?.message || e).slice(0, 120) };
  }
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehler = deps.fehler || console.error;
  const unbekannt = argv.filter(a => a !== '--schreiben');
  if (unbekannt.length) { fehler(`Aufruf: freigaben-abgleich.mjs [--schreiben] (unbekannt: ${unbekannt.join(' ')})`); return 2; }
  const schreiben = argv.includes('--schreiben');
  const r = await abgleichLaufen({ privat: deps.privat || privatDir(env), jetzt: deps.jetzt || new Date(), schreiben, suchen: deps.suchen, zugangLesen: deps.zugangLesen, ladenZugangLesen: deps.ladenZugangLesen });
  aus(`Freigaben-Abgleich${schreiben ? '' : ' (Trockenlauf)'}: ${r.geprueft} Entwurf-Karte(n) geprüft, ${r.geschlossen.length} ${schreiben ? 'geschlossen' : 'würden schließen'}${r.geschlossen.length ? `: ${r.geschlossen.join(', ')}` : ''}.`);
  if (r.fehler) { fehler(`Abgleich nicht möglich: ${r.fehler}`); return 1; }
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  process.exitCode = await main();
}
