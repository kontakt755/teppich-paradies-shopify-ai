/**
 * Morgenliste fuer den Sekretaer-Tagesbericht (Inhaber 07.12.2026): Kunden, deren dringendster
 * naechster Schritt "nachhaken" oder "problem" ist - eine Zeile je Kunde mit Bestellnummer und Text
 * des Schritts. Gibt es keine, bleibt der Abschnitt weg.
 *
 * Quelle ist dieselbe Serverlogik wie Kunden > Suche (api.kundenSuche, Filter "in_arbeit"), damit
 * Telegram und Dashboard nie auseinanderlaufen. Nur lesen.
 *
 * Datensparsamkeit wie im ganzen Sekretaer (operations/lib/sekretaer.mjs): keine Namen, Adressen
 * oder Kontaktdaten in Telegram - nur Bestellnummer und der Schritt-Text; steht der Kundenname im
 * Text, wird er durch "Kunde" ersetzt.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const NACHHAKEN_STUFEN = Object.freeze(['problem', 'nachhaken']);
/** Nur die dringendsten: die lange Liste las niemand (Auswertung 16.12.2026), sie steht im Dashboard. */
const MAX_KUNDEN = 3;
const RANG = { problem: 0, nachhaken: 1 };

/** Ersetzt den Kundennamen (und seine Teile ab vier Buchstaben) im Text durch "Kunde". */
export function ohneNamen(text, name) {
  let t = String(text ?? '');
  const ganz = String(name ?? '').trim();
  const teile = [ganz, ...ganz.split(/\s+/)].filter(w => w.length >= 4).sort((a, b) => b.length - a.length);
  for (const w of teile) t = t.split(w).join('Kunde');
  return t.replace(/\bKunde(\s+Kunde)+\b/g, 'Kunde');
}

/**
 * Zeilen aus den Treffern der Kundensuche.
 * @param {Array<{name:string, naechsterSchritt?:{stufe:string,text:string,orderName?:string}}>} treffer
 * @returns {Array<{zeile:string, sofort:boolean}>}
 */
export function nachhakenZeilen(treffer = []) {
  const faelle = treffer
    .filter(k => k?.naechsterSchritt?.text && NACHHAKEN_STUFEN.includes(k.naechsterSchritt.stufe))
    .sort((a, b) => RANG[a.naechsterSchritt.stufe] - RANG[b.naechsterSchritt.stufe]
      || (b.naechsterSchritt.faelligSeitTagen ?? -1) - (a.naechsterSchritt.faelligSeitTagen ?? -1));
  const zeilen = faelle.slice(0, MAX_KUNDEN).map(k => {
    const n = k.naechsterSchritt;
    const text = ohneNamen(n.text, k.name);
    return { zeile: [n.orderName, n.stufe === 'problem' && !/^Problem/i.test(text) ? `Problem: ${text}` : text].filter(Boolean).join(' · '), sofort: false };
  });
  if (faelle.length > MAX_KUNDEN) zeilen.push({ zeile: `… und ${faelle.length - MAX_KUNDEN} weitere – Dashboard › Kunden › Suche`, sofort: false });
  return zeilen;
}

/** Fuer sekretaer.mjs (ladeModul 'kunden'): liest ueber die Serverlogik, null wenn keine Bestelldaten da sind. */
export async function nachhakenFuerBericht(privat, _jetzt, { api = null } = {}) {
  let a = api;
  if (!a) {
    const { createApi } = await import('../../scripts/dashboard-api.mjs');
    a = createApi({ gh: async () => '', root: REPO, privatDirPath: privat });
  }
  const d = a.kundenSuche({ q: '', filter: 'in_arbeit' });
  if (!d?.verfuegbar) return null;
  return { zeilen: nachhakenZeilen(d.treffer) };
}
