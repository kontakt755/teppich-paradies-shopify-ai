#!/usr/bin/env node
/**
 * Echte GLS-Versandkosten gegen die Planwerte (Stufe 1b, Werkbank w-559):
 *
 *   npm run -s versand-istkosten -- --tage 60              # Trockenlauf: nur Zahlen, nichts geschrieben
 *   npm run -s versand-istkosten -- --tage 60 --schreiben  # GLS-Diesel in die Tarifdatei + Status
 *
 * Liest die Rechnungsanhaenge (PDF) aus dem Belegarchiv, ordnet je Sendung zu, vergleicht mit der privaten
 * Gewichtstabelle (Schwelle 15 % und 3 €) und traegt Energie/Diesel der neuesten Rechnung ein, wenn der
 * Satz plausibel ist. Eine Abweichung setzt den Status "abweichung" (To-do im Control Center). Greift nie in
 * Shop-Preise oder -Tarife ein; die Ausgabe nennt nur Zahlen, keine Kunden. Laeuft freitags nach dem Belegarchiv.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir, berlinZeit, schreibStatus } from '../lib/routinen.mjs';
import { versandtarifePfad } from '../lib/versandtarife.mjs';
import { belegeOrdner } from '../lib/belege.mjs';
import { pdfAnalyse } from './belege-monat.mjs';
import { glsAnhangLesen, vergleichen, glsDieselAusAnhang, glsDieselNachtragen, SCHWELLE_PROZENT, SCHWELLE_EURO } from '../lib/versand-istkosten.mjs';

const TAG_MS = 86_400_000;

/** Anhang-PDFs der GLS-Rechnungen (".q.a.ar.") der letzten `tage` Tage, neueste zuletzt. */
export function anhangDateien(privat, tage, jetzt) {
  const grenze = jetzt.getTime() - tage * TAG_MS;
  const aus = [];
  const wurzel = belegeOrdner(privat);
  for (const jahr of fs.existsSync(wurzel) ? fs.readdirSync(wurzel) : []) {
    for (const mm of /^\d{4}$/.test(jahr) ? fs.readdirSync(path.join(wurzel, jahr)) : []) {
      const ordner = path.join(wurzel, jahr, mm);
      if (!fs.statSync(ordner).isDirectory()) continue;
      for (const n of fs.readdirSync(ordner)) {
        const tag = /^(\d{4}-\d{2}-\d{2})_gls-group\.eu_.*\.q\.a\.ar\..*\.pdf$/.exec(n)?.[1];
        if (tag && Date.parse(tag) >= grenze) aus.push({ tag, datei: path.join(ordner, n) });
      }
    }
  }
  return aus.sort((a, b) => a.tag.localeCompare(b.tag));
}

/** Sendungsnummern, die wir selbst in auftragsstatus.json gebucht haben. */
export function gebuchteNummern(privat) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(privat, 'auftragsstatus.json'), 'utf8')).positionen || {};
    return new Set(Object.values(p).map(v => String(v.sendungsnummer || '').replace(/\D/g, '')).filter(Boolean));
  } catch { return new Set(); }
}

export function lauf({ privat, tage = 60, schreiben = false, jetzt = new Date(), analyse = pdfAnalyse } = {}) {
  const tarifDatei = versandtarifePfad(privat);
  const tarif = JSON.parse(fs.readFileSync(tarifDatei, 'utf8'));
  const gebucht = gebuchteNummern(privat);
  const rechnungen = [];
  const uebersprungen = [];
  for (const { datei } of anhangDateien(privat, tage, jetzt)) {
    try { rechnungen.push(glsAnhangLesen(analyse(fs.readFileSync(datei))?.text || '')); } catch (e) { uebersprungen.push(e.message); }
  }
  const alle = { sendungen: rechnungen.flatMap(r => r.sendungen) };
  const v = vergleichen(alle, tarif, { gebucht, prozent: SCHWELLE_PROZENT, euro: SCHWELLE_EURO });
  const neueste = rechnungen.at(-1);
  const diesel = neueste ? glsDieselAusAnhang(neueste) : { ok: false, grund: 'keine Rechnung im Zeitraum' };
  let eingetragen = null;
  if (diesel.ok) eingetragen = glsDieselNachtragen(tarifDatei, diesel, berlinZeit(jetzt).datum, { trocken: !schreiben });
  const ausgabe = {
    rechnungen: rechnungen.length, uebersprungen: uebersprungen.length, sendungen: alle.sendungen.length,
    zugeordnet: v.zugeordnet, belegtZugeordnet: v.belegtZugeordnet, mittlereAbweichungEuro: v.mittlereAbweichung,
    auffaellig: v.auffaellig.length, zuschlaege: v.zuschlaege,
    diesel: diesel.ok ? { energie: diesel.energie, diesel: diesel.diesel, geaendert: eingetragen.geaendert } : { nichtUebernommen: diesel.grund },
  };
  if (schreiben) {
    const meldung = v.auffaellig.length ? `${v.auffaellig.length} von ${alle.sendungen.length} GLS-Sendungen weichen vom Planwert ab (ab ${SCHWELLE_PROZENT} % und ${SCHWELLE_EURO} €).` : 'Keine Abweichung vom Planwert.';
    schreibStatus(privat, 'versand-istkosten', v.auffaellig.length ? { ok: false, art: 'abweichung', meldung } : { ok: true, art: null, meldung }, jetzt);
  }
  return ausgabe;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const a = process.argv.slice(2);
  const i = a.indexOf('--tage');
  console.log(JSON.stringify(lauf({ privat: privatDir(), tage: i >= 0 ? Number(a[i + 1]) : 60, schreiben: a.includes('--schreiben') }), null, 1));
}
