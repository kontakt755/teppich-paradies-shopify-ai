#!/usr/bin/env node
/**
 * Kettel-Nachrichten automatisch per WhatsApp (Benutzer 08.12.2026, Werkbank w-626).
 *
 * Sobald die Auftragsbestaetigung einen Abholtag nennt, bekommen
 *   - der Abholer die Vorlage kettel_abholen (kurz, Deutsch und Tuerkisch),
 *   - der Kettler die Vorlage kettel_auftrag (Kommission, Artikel, Masse, beschriften),
 * jeweils einmal je Auftrag und Abholtag. Verschiebt eine neue AB den Tag, geht die Nachricht neu raus.
 * Am Abholtag selbst bekommt der Abholer morgens eine Erinnerung (dieselbe Vorlage), wenn die erste Nachricht
 * an einem frueheren Tag ging. Der Abholer bekommt Nachrichten ab 6 Uhr, der Kettler erst ab 8 Uhr (AB_UHRZEIT).
 *
 * Vergangene Abholtage werden nie nachgeschickt. Fehlt etwas (Fertigmass, Name, Nummer), bleibt es beim Knopf
 * im Control Center; der Lauf meldet es nur.
 *
 * Ohne --senden nur Trockenlauf (zeigt, was ginge). Gesendetes steht in $TP_PRIVAT_DIR/whatsapp/gesendet.json.
 *   node operations/scripts/kettel-whatsapp.mjs            # Trockenlauf
 *   node operations/scripts/kettel-whatsapp.mjs --senden   # senden
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { leseZugang, sendeVorlage } from '../lib/whatsapp-api.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const gesendetPfad = privat => path.join(privat, 'whatsapp', 'gesendet.json');

/** Nur eine FEHLENDE Datei ist leer; kaputtes JSON bricht ab, sonst ginge alles doppelt raus. */
export function leseGesendet(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}
function schreibeGesendet(file, daten) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Heute als JJJJ-MM-TT in Berlin. */
export const heuteBerlin = (jetzt = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(jetzt);
/** Uhrzeit als HH:MM in Berlin. */
export const uhrzeitBerlin = (jetzt = new Date()) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(jetzt);
/**
 * Ab wann jede Rolle Nachrichten bekommt (Benutzer 10.12.2026): der Abholer ab 6 Uhr, der Kettler erst ab 8 Uhr.
 * Vorher bleibt die Nachricht liegen und geht beim naechsten Lauf im Fenster raus.
 */
export const AB_UHRZEIT = { abholer: '06:00', kettler: '08:00' };

/**
 * Was jetzt zu senden ist. Rein, ohne Netz und Dateien.
 * @returns {{senden:Array<{schluessel, orderId, name, an, rolle, vorlage}>, offen:string[]}}
 */
export function planeVersand(kandidaten, gesendet, heute, uhrzeit = null) {
  const senden = [], offen = [];
  const imFenster = rolle => !uhrzeit || uhrzeit >= AB_UHRZEIT[rolle];
  for (const k of kandidaten) {
    if (!k.abholTag || k.abholTag < heute) continue;
    for (const rolle of ['abholer', 'kettler']) {
      const e = k[rolle];
      if (!e || !imFenster(rolle)) continue;
      const schluessel = `${k.orderId}|${k.abholTag}|${rolle}`;
      if (gesendet[schluessel]) {
        // Erinnerung nur fuer den Abholer, nur am Abholtag, nur wenn die erste Nachricht frueher ging.
        const erinnerung = `${schluessel}|erinnerung`;
        if (rolle === 'abholer' && k.abholTag === heute && String(gesendet[schluessel]).slice(0, 10) < heute && !gesendet[erinnerung] && e.vorlage && e.nummer) {
          senden.push({ schluessel: erinnerung, orderId: k.orderId, name: k.name, an: e.nummer, rolle: 'abholer (Erinnerung)', vorlage: e.vorlage });
        }
        continue;
      }
      if (!e.vorlage) { offen.push(`${k.name}: ${rolle} – ${e.fehlt?.length ? `Fertigmaß fehlt (${e.fehlt.join(', ')})` : 'Angaben unvollständig'}, bitte per Knopf`); continue; }
      if (!e.nummer) { offen.push(`${k.name}: ${rolle} – keine WhatsApp-Nummer in den Stammdaten`); continue; }
      senden.push({ schluessel, orderId: k.orderId, name: k.name, an: e.nummer, rolle, vorlage: e.vorlage });
    }
  }
  return { senden, offen };
}

export async function kettelWhatsappLauf({ privat, senden: wirklich = false, jetzt = new Date(), api = null, fetchFn = fetch, log = console.log } = {}) {
  const zugang = leseZugang(privat);
  if (wirklich && !zugang) { log('wartet-zugang: $TP_PRIVAT_DIR/whatsapp/zugang.json ohne Token'); return 0; }
  const server = api || (await import('../../scripts/dashboard-api.mjs')).createApi({ root: ROOT, privatDirPath: privat, env: process.env, gh: async () => '' });
  const { kandidaten, hinweis } = server.kettelWhatsappKandidaten();
  if (hinweis) { log(`Keine Daten: ${hinweis}`); return 1; }
  const file = gesendetPfad(privat);
  const gesendet = leseGesendet(file);
  const heute = heuteBerlin(jetzt);
  const plan = planeVersand(kandidaten, gesendet, heute, uhrzeitBerlin(jetzt));
  for (const o of plan.offen) log(`offen: ${o}`);
  if (!plan.senden.length) { log(`${heute}: nichts zu senden (${kandidaten.length} Aufträge mit Abholtag geprüft)`); return 0; }
  let fehler = 0;
  for (const s of plan.senden) {
    if (!wirklich) { log(`würde senden: ${s.name} an ${s.rolle} (${s.vorlage.name}): ${s.vorlage.params.join(' | ')}`); continue; }
    const r = await sendeVorlage({ zugang, an: s.an, name: s.vorlage.name, params: s.vorlage.params, fetchFn });
    if (r.ok) {
      gesendet[s.schluessel] = jetzt.toISOString();
      schreibeGesendet(file, gesendet); // je Nachricht sofort, damit ein Abbruch nichts doppelt sendet
      log(`gesendet: ${s.name} an ${s.rolle}`);
    } else { fehler++; log(`FEHLER: ${s.name} an ${s.rolle}: ${r.fehler}`); }
  }
  return fehler ? 1 : 0;
}

async function main(argv) {
  const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  return kettelWhatsappLauf({ privat, senden: argv.includes('--senden') });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e.message); process.exitCode = 1; });
}
