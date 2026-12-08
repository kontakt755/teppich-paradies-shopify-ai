#!/usr/bin/env node
/**
 * Versandweg offener Herstellermuster gegen ihre Bestellnachrichten abgleichen (Muster #1247, 01.12.2026).
 *
 *   npm run -s muster:weg-abgleich                       # nur zeigen (Standard), schreibt nichts
 *   npm run -s muster:weg-abgleich -- --mails <ordner>   # zusaetzlich gesendete Bestellmails (.txt/.eml) auswerten
 *   npm run -s muster:weg-abgleich -- --schreiben        # belegte Wege eintragen (vorher Sicherung der Datei)
 *
 * Eingetragen wird nur, wo das Versandprotokoll der Musterautomatik oder eine gesendete Bestellmail den
 * Weg belegt (operations/lib/musterweg-abgleich.mjs). Alles andere bleibt "Versandweg ungeklaert" und wird in
 * der Packstation von Hand entschieden. Es entsteht nie ein Versandereignis: kein Schritt "raus", keine
 * Shopify-Buchung, keine Kundenmail, keine Bestaetigung "vom Hersteller verschickt".
 * Laeuft auf dem Mac mit den privaten Daten ($TP_PRIVAT_DIR); die Mails exportiert ein Mensch aus dem
 * Gesendet-Ordner (kein Postfachzugriff in diesem Skript).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ladeExport } from './bestelluebersicht.mjs';
import { aufbereiten } from '../lib/bestelluebersicht.mjs';
import { auftragsstatusPfad, leseAlle, vermerkeDirektversand } from '../lib/auftragsstatus.mjs';
import { wendeAufModellAn, leseEreignisse, musterherkunftPfad, markiereRestpostenMuster } from '../lib/musterherkunft.mjs';
import { leseStammdaten, stammdatenPfad } from '../lib/lieferanten.mjs';
import { planeAbgleich } from '../lib/musterweg-abgleich.mjs';

export function argumente(argv) {
  const a = { schreiben: false, mails: null, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--schreiben') a.schreiben = true;
    else if (argv[i] === '--mails') a.mails = argv[++i];
    else if (argv[i] === '--hilfe' || argv[i] === '-h') a.hilfe = true;
    else throw new Error(`Unbekannte Angabe „${argv[i]}“ (siehe --hilfe)`);
  }
  return a;
}

/** Mail-Dateien eines Ordners: Text, Empfaenger (To:) und Datum (Date:), soweit im Kopf vorhanden. */
export function leseMails(ordner) {
  return fs.readdirSync(ordner).filter(f => /\.(txt|eml)$/i.test(f)).sort().map(f => {
    const text = fs.readFileSync(path.join(ordner, f), 'utf8');
    const kopf = k => (text.match(new RegExp(`^${k}:\\s*(.+)$`, 'im')) || [])[1] || null;
    const an = (kopf('To') || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
    return { datei: f, text, an, am: Number.isFinite(Date.parse(kopf('Date'))) ? new Date(kopf('Date')).toISOString() : null };
  });
}

export function lauf({ dir, schreiben = false, mailsOrdner = null, jetzt = new Date() }) {
  const orders = path.join(dir, 'bestelluebersicht', 'orders.json');
  if (!fs.existsSync(orders)) throw new Error('Bestelldaten fehlen (bestelluebersicht/orders.json) – erst npm run daten:aktualisieren.');
  const modell = aufbereiten(ladeExport(fs.readFileSync(orders, 'utf8')), { jetzt });
  markiereRestpostenMuster(modell);
  wendeAufModellAn(modell, leseEreignisse(musterherkunftPfad(dir)));
  const positionen = (modell.auftraege || []).filter(a => a.offen && !a.storniert).flatMap(a => (a.positionen || []).map(p => ({ ...p, orderName: p.orderName || a.name })));
  const statusFile = auftragsstatusPfad(dir);
  const statusAlle = leseAlle(statusFile);
  const journalFile = path.join(dir, 'muster-bestellung', 'versand.json');
  const journal = fs.existsSync(journalFile) ? JSON.parse(fs.readFileSync(journalFile, 'utf8')) : { sendungen: [] };
  // Fehlt die Datei, kennt das Skript keine Musteradressen (Mails belegen dann nichts); ist sie unlesbar, bricht der Lauf ab.
  const stammdaten = leseStammdaten(stammdatenPfad(dir));
  if (stammdaten.fehler?.length) throw new Error(`Lieferanten-Stammdaten unlesbar (${stammdaten.quelle}): ${stammdaten.fehler[0]}`);
  const empfaengerVon = p => stammdaten?.lieferanten?.[p.lieferant]?.muster?.mail || null;
  const mails = mailsOrdner ? leseMails(mailsOrdner) : [];
  const plan = planeAbgleich({ positionen, statusAlle, journal, mails, empfaengerVon });
  let geschrieben = 0, sicherung = null;
  if (schreiben && plan.setzen.length) {
    sicherung = `${statusFile}.vor-musterweg-${jetzt.toISOString().replace(/[:.]/g, '-')}`;
    fs.copyFileSync(statusFile, sicherung);
    for (const s of plan.setzen) { vermerkeDirektversand(statusFile, { orderId: s.orderId, lineItemId: s.lineItemId, actor: 'musterweg-abgleich', ueber: s.ueber, quelle: s.quelle, jetzt }); geschrieben += 1; }
  }
  return { plan, geschrieben, sicherung, mails: mails.length };
}

function main() {
  const a = argumente(process.argv.slice(2));
  if (a.hilfe) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\*?/, '')); return; }
  const dir = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const r = lauf({ dir, schreiben: a.schreiben, mailsOrdner: a.mails });
  const { setzen, offen, restpostenBestellt, schonBelegt } = r.plan;
  console.log(`Versandweg offener Herstellermuster · ${a.schreiben ? 'SCHREIBEN' : 'nur zeigen'} · ${r.mails} Mails gelesen`);
  console.log(`  schon belegt: ${schonBelegt}   belegbar: ${setzen.length}   ungeklärt: ${offen.length}   Restposten bestellt (prüfen): ${restpostenBestellt.length}`);
  for (const s of setzen) console.log(`  + ${s.orderName} · ${s.titel} ${s.farbe || ''} → ${s.ueber === 'kunde' ? 'Hersteller → Kunde' : 'Hersteller → zu uns'} (${s.beleg})`);
  for (const o of offen) console.log(`  ? ${o.orderName} · ${o.titel} ${o.farbe || ''}: ${o.grund}${o.vorschlag ? ` · ${o.vorschlag}` : ''}`);
  for (const o of restpostenBestellt) console.log(`  ! ${o.orderName} · ${o.titel} ${o.farbe || ''}: ${o.grund}`);
  if (a.schreiben) console.log(`  eingetragen: ${r.geschrieben}${r.sicherung ? ` · Sicherung: ${r.sicherung}` : ''}`);
  else if (setzen.length) console.log('  Zum Eintragen: npm run -s muster:weg-abgleich -- --schreiben');
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { main(); } catch (e) { console.error(e.message); process.exit(1); }
}
