/**
 * Nachliefern statt vertroesten (Inhaber 09.12.2026): Auf „Entwurf fuer #1292?“ kam „kommt mit der naechsten Meldung“ -
 * und er musste zweimal nachfassen. Jetzt merkt sich der Sekretaer die Bestellung und meldet sich von selbst, sobald
 * der Bestellvorschlag des Control Centers da ist.
 *
 *   $TP_PRIVAT_DIR/sekretaer/nachliefern.json   { version: 1, offen: [{ nummer, seit }] }
 *
 * - Vormerken: das Antwortskript der KI (`sekretaer-antwort.mjs nachliefern --bestellung 1292`).
 * - Takt (Telegram-Abholer, einmal je Minute): liest nur die Auskunft (sekretaer-auskunft.mjs). Liegt ein aktiver
 *   Vorschlag mit Mail vor, kommt eine Zeile mit der Kennung; nach NACHLIEFERN_MAX_STUNDEN ohne Vorschlag eine ehrliche
 *   Absage. Der Eintrag wird VOR dem Senden entfernt: lieber eine Meldung zu wenig als dieselbe zweimal.
 * - Bestellt wird hier nie; die Meldung nennt nur „B… mail“ / „B… ja“.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';
import { leseAuskunft, AUSKUNFT_MAX_ALTER_MIN } from './sekretaer-auskunft.mjs';

export const nachliefernPfad = privat => path.join(sekretaerDir(privat), 'nachliefern.json');
export const NACHLIEFERN_MAX_STUNDEN = 24;
export const NACHLIEFERN_MAX_OFFEN = 20;

function lies(privat) {
  try {
    const j = JSON.parse(fs.readFileSync(nachliefernPfad(privat), 'utf8'));
    return Array.isArray(j?.offen) ? j.offen.filter(e => /^\d{4,6}$/.test(String(e?.nummer)) && Number.isFinite(Date.parse(e?.seit))) : [];
  } catch { return []; }
}

function schreibe(privat, offen) {
  const datei = nachliefernPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify({ version: 1, offen }, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

export const offeneNachlieferungen = privat => lies(privat);

/** Merkt eine Bestellung vor. Dieselbe Nummer zweimal = ein Eintrag. @returns {{ neu: boolean }} */
export function merkeNachliefern(privat, { nummer, jetzt = new Date() }) {
  const nr = String(nummer ?? '').replace(/^#/, '').trim();
  if (!/^\d{4,6}$/.test(nr)) throw new Error('Bestellnummer wie 1285');
  const offen = lies(privat);
  if (offen.some(e => e.nummer === nr)) return { neu: false };
  if (offen.length >= NACHLIEFERN_MAX_OFFEN) throw new Error('Zu viele offene Nachlieferungen');
  schreibe(privat, [...offen, { nummer: nr, seit: new Date(jetzt).toISOString() }]);
  return { neu: true };
}

const aktive = a => (a?.bestellvorschlaege || []).filter(v => !v.ruht && v.optionen?.some(o => o.mails?.length));

/** @returns {Promise<{ gemeldet: number, abgesagt: number }>} */
export async function nachliefernTakt({ privat, jetzt = new Date(), senden, auskunft = undefined }) {
  const ergebnis = { gemeldet: 0, abgesagt: 0 };
  const offen = lies(privat);
  if (!offen.length) return ergebnis;
  const a = auskunft === undefined ? leseAuskunft(privat) : auskunft;
  const frisch = a && new Date(jetzt).getTime() - Date.parse(a.stand) <= AUSKUNFT_MAX_ALTER_MIN * 60_000;
  for (const e of offen) {
    const auftrag = frisch ? a.auftraege?.[e.nummer] : null;
    const vorschlaege = aktive(auftrag);
    const zuAlt = new Date(jetzt).getTime() - Date.parse(e.seit) > NACHLIEFERN_MAX_STUNDEN * 3_600_000;
    let text = null;
    if (vorschlaege.length) {
      text = vorschlaege.map(v => `Nachgeliefert: Bestellvorschlag ${v.kennung}${v.lieferant ? ` (${v.lieferant})` : ''} für #${e.nummer} liegt jetzt bereit – „${v.kennung} mail“ zeigt die Mail, „${v.kennung} ja“ bestellt.`).join('\n');
      ergebnis.gemeldet += 1;
    } else if (auftrag?.storniert) {
      text = `#${e.nummer} ist storniert – ich warte nicht länger auf einen Bestellvorschlag.`;
      ergebnis.abgesagt += 1;
    } else if (zuAlt) {
      text = `Zu #${e.nummer} gibt es nach ${NACHLIEFERN_MAX_STUNDEN} Stunden noch keinen Bestellvorschlag. Bitte im Control Center nachsehen (fehlt vielleicht der Lieferant oder die Artikelnummer?).`;
      ergebnis.abgesagt += 1;
    }
    if (!text) continue;
    schreibe(privat, lies(privat).filter(x => x.nummer !== e.nummer));
    await senden(text);
  }
  return ergebnis;
}
