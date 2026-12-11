#!/usr/bin/env node
/**
 * Festpreis-Zeile: Preise aller Festpreis-Varianten neu rechnen (Aktionsbeginn, Aktionsende,
 * Preisaenderung am Quellprodukt). Rechnung und Ablauf: apps/tp-festpreis/src/festpreis.mjs (neuSetzen).
 * Loescht nichts. Ohne --schreiben nur Bericht, Exit 1 = es gibt etwas zu setzen.
 *
 *   npm run -s festpreis:neusetzen                # zeigen
 *   npm run -s festpreis:neusetzen -- --schreiben # setzen
 *
 * Zugang: .env.local (operations/sync/zugang.mjs, im Dienst-Checkout oder per TP_ENV_LOCAL); Schreiben braucht write_products.
 */
import { pathToFileURL } from 'node:url';
import { erzeugeProxy, hatZugangsdaten, KEIN_ZUGANG } from '../sync/zugang.mjs';
import { neuSetzen } from '../../apps/tp-festpreis/src/festpreis.mjs';

export async function lauf({ proxy, schreiben = false, jetzt = new Date() } = {}) {
  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(jetzt);
  const admin = async (query, variables) => {
    const daten = await proxy.execute(query, variables);
    if (daten === null) throw new Error('kein Zugang zur Admin API (Sammelmodus)');
    return daten;
  };
  return { heute, schreiben, ...(await neuSetzen(admin, { heute, schreiben })) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const unbekannt = process.argv.slice(2).filter(a => a !== '--schreiben');
  if (unbekannt.length) { console.error(`Unbekannt: ${unbekannt.join(' ')}`); process.exit(2); }
  const schreiben = process.argv.includes('--schreiben');
  if (!hatZugangsdaten()) { console.error(KEIN_ZUGANG); process.exit(2); }
  const { proxy } = await erzeugeProxy();
  const b = await lauf({ proxy, schreiben });
  console.log(`Festpreis ${b.heute}: ${b.produkte} Produkt(e), ${b.varianten} Variante(n), ${b.geaendert.length} ${schreiben ? 'neu gesetzt' : 'abweichend'}, ${b.nichtRechenbar.length} nicht rechenbar, ${b.fehler.length} Fehler`);
  for (const g of b.geaendert) console.log(`  ${g.sku}: ${g.alt} -> ${g.neu}`);
  for (const n of b.nichtRechenbar) console.log(`  nicht rechenbar ${n.sku}: ${n.grund}`);
  for (const f of b.fehler) console.log(`  FEHLER ${f.produkt}: ${f.meldung}`);
  process.exit(b.fehler.length ? 2 : (!schreiben && b.geaendert.length ? 1 : 0));
}
