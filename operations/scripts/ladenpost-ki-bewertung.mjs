#!/usr/bin/env node
/**
 * Ladenpost "Antwort vorschlagen": die Bewertungssammlung durchspielen.
 *   node operations/scripts/ladenpost-ki-bewertung.mjs                 Attrappe (wie der Test), keine KI
 *   node operations/scripts/ladenpost-ki-bewertung.mjs --echt          echte KI ueber die lokale Claude-Anmeldung (Abo, kein
 *                                                                      API-Schluessel); nur erfundene Mails, nacheinander
 *   --nur L1,M1   nur diese Faelle    --aus <ordner>   Ergebnis als JSON und Markdown ablegen (z. B. im Privatordner)
 * Exit 1, wenn ein Fall seine Pruefliste nicht erfuellt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { frageClaude } from '../lib/ladenpost-entwurf.mjs';
import { attrappe, bewerte, spieleFall, testPrivat } from '../lib/ladenpost-ki-bewertung.mjs';
import { FAELLE, HEUTE, PRODUKTE, WISSEN } from '../tests/fixtures/ladenpost-ki-faelle.mjs';

const args = process.argv.slice(2);
const wert = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const echt = args.includes('--echt');
const nur = wert('--nur')?.split(',').map(s => s.trim()).filter(Boolean);
const aus = wert('--aus');
const faelle = nur ? FAELLE.filter(f => nur.includes(f.id)) : FAELLE;
const privat = testPrivat(WISSEN);

const ergebnisse = [];
for (const fall of faelle) {
  const start = Date.now();
  let r = null; let fehler;
  try {
    r = await spieleFall(fall, { heute: HEUTE, privat, produkte: PRODUKTE, claude: echt ? frageClaude : attrappe(fall) });
    fehler = bewerte(fall, r, { echt });
  } catch (e) { fehler = [`Fehler: ${e.message}`]; }
  ergebnisse.push({ id: fall.id, art: fall.art, ok: !fehler.length, fehler, sekunden: Math.round((Date.now() - start) / 100) / 10, ergebnis: r });
  console.log(`${fehler.length ? 'FEHLER' : 'ok    '} ${fall.id.padEnd(3)} ${fall.art}${fehler.length ? `: ${fehler.join(' | ')}` : ''}`);
}
const gut = ergebnisse.filter(e => e.ok).length;
console.log(`\n${gut} von ${ergebnisse.length} Fällen erfüllen ihre Prüfliste (${echt ? 'echte KI' : 'Attrappe'}).`);
if (aus) {
  fs.mkdirSync(aus, { recursive: true });
  const name = `ladenpost-ki-${echt ? 'echt' : 'attrappe'}`;
  fs.writeFileSync(path.join(aus, `${name}.json`), `${JSON.stringify(ergebnisse, null, 2)}\n`);
  const md = ergebnisse.map(e => `### ${e.id} ${e.art} – ${e.ok ? 'bestanden' : 'NICHT bestanden'} (${e.sekunden} s)\n${e.fehler.map(f => `- ${f}`).join('\n')}\n\nKurz: ${e.ergebnis?.kurz || ''}${e.ergebnis?.heikel ? ' · heikel' : ''}${e.ergebnis?.spam ? ' · Spam' : ''}${e.ergebnis?.vorsicht ? ' · Vorsicht' : ''}\n\n\`\`\`\n${e.ergebnis?.entwurf || '(kein Vorschlag)'}\n\`\`\`\n`).join('\n');
  fs.writeFileSync(path.join(aus, `${name}.md`), `# Ladenpost Antwort vorschlagen – ${echt ? 'echte KI' : 'Attrappe'}, ${gut}/${ergebnisse.length}\n\n${md}`);
}
process.exitCode = gut === ergebnisse.length ? 0 : 1;
