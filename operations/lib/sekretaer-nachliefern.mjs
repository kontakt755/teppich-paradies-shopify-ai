/**
 * Nachliefern statt vertroesten (Inhaber 09.12.2026): Auf „Entwurf fuer #1292?“ kam „kommt mit der naechsten Meldung“ -
 * und er musste zweimal nachfassen. Jetzt merkt sich der Sekretaer die Bestellung und meldet sich von selbst, sobald
 * der Bestellvorschlag des Control Centers da ist.
 *
 *   $TP_PRIVAT_DIR/sekretaer/nachliefern.json   { version: 1, offen: [{ nummer, seit }] }
 *
 * - Vormerken: das Antwortskript der KI (`sekretaer-antwort.mjs nachliefern --bestellung 1292`).
 * - Takt (Telegram-Abholer, einmal je Minute): liest nur die Auskunft (sekretaer-auskunft.mjs), und nur wenn sie und
 *   der Shopify-Abgleich frisch sind. Liegt ein aktiver Vorschlag mit Mail vor, kommt die Meldung - bei genau einem
 *   Vorschlag gleich mit der Bestellmail (wie „B… mail“), damit ein kurzes „ja“ reicht. Nach NACHLIEFERN_MAX_STUNDEN
 *   ohne Vorschlag eine ehrliche Absage; steht die Datenquelle, wird gewartet und nach der doppelten Zeit das gemeldet.
 * - Der Eintrag wird erst NACH dem erfolgreichen Senden entfernt (Codex-Review 09.12.): Telegram-Fehler heisst naechster
 *   Takt, nicht verlorene Zusage. Ein Absturz genau dazwischen kann eine Meldung doppeln - nie eine Bestellung.
 * - Bestellt wird hier nie.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';
import { leseAuskunft, AUSKUNFT_MAX_ALTER_MIN, DATEN_MAX_ALTER_MIN } from './sekretaer-auskunft.mjs';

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

/**
 * @param {object} p
 * @param {(kennung: string) => ({ text: string, gezeigt: () => void, angebot: (start: Date) => void } | null)} [p.zeigen]
 *   Bestellmail-Vorschau zum Vorschlag (Abholer: bestell-assistent.mjs mailVorschau) oder null
 * @param {() => Date} [p.uhr]  laufende Uhr fuer den Sendebeginn je Nachricht (Abholer: seine `jetzt`-Funktion)
 * @returns {Promise<{ gemeldet: number, abgesagt: number }>}
 */
export async function nachliefernTakt({ privat, jetzt = new Date(), senden, auskunft = undefined, zeigen = null, uhr = () => new Date(jetzt) }) {
  const ergebnis = { gemeldet: 0, abgesagt: 0 };
  const offen = lies(privat);
  if (!offen.length) return ergebnis;
  const a = auskunft === undefined ? leseAuskunft(privat) : auskunft;
  const nun = new Date(jetzt).getTime();
  const frisch = !!a && nun - Date.parse(a.stand) <= AUSKUNFT_MAX_ALTER_MIN * 60_000 && nun - Date.parse(a.datenStand) <= DATEN_MAX_ALTER_MIN * 60_000;
  for (const e of offen) {
    const auftrag = frisch ? a.auftraege?.[e.nummer] : null;
    const vorschlaege = aktive(auftrag);
    const stunden = (nun - Date.parse(e.seit)) / 3_600_000;
    let text = null;
    let vorschau = null;
    let art = 'abgesagt';
    if (vorschlaege.length) {
      art = 'gemeldet';
      if (vorschlaege.length === 1 && typeof zeigen === 'function') { try { vorschau = zeigen(vorschlaege[0].kennung); } catch { vorschau = null; } }
      text = vorschau
        ? `Nachgeliefert: Der Bestellvorschlag für #${e.nummer} ist da.\n\n${vorschau.text}`
        : vorschlaege.map(v => `Nachgeliefert: Bestellvorschlag ${v.kennung}${v.lieferant ? ` (${v.lieferant})` : ''} für #${e.nummer} liegt jetzt bereit – „${v.kennung} mail“ zeigt die Mail, „${v.kennung} ja“ bestellt.`).join('\n');
    } else if (auftrag?.storniert) {
      text = `#${e.nummer} ist storniert – ich warte nicht länger auf einen Bestellvorschlag.`;
    } else if (frisch && stunden > NACHLIEFERN_MAX_STUNDEN) {
      text = `Zu #${e.nummer} gibt es nach ${NACHLIEFERN_MAX_STUNDEN} Stunden noch keinen Bestellvorschlag. Bitte im Control Center nachsehen (fehlt vielleicht der Lieferant oder die Artikelnummer?).`;
    } else if (!frisch && stunden > 2 * NACHLIEFERN_MAX_STUNDEN) {
      text = `Zu #${e.nummer} kann ich seit ${2 * NACHLIEFERN_MAX_STUNDEN} Stunden nicht nachsehen – der Abgleich des Control Centers steht. Ich warte nicht länger auf den Bestellvorschlag.`;
    }
    if (!text) continue;
    // Eine Telegram-Nachricht fasst 4000 Zeichen; passt die Vorschau nicht ganz hinein, lieber nur die Kennung.
    if (vorschau && text.length > 3900) { vorschau = null; text = `Nachgeliefert: Bestellvorschlag ${vorschlaege[0].kennung} für #${e.nummer} liegt jetzt bereit – „${vorschlaege[0].kennung} mail“ zeigt die Mail.`; }
    const start = uhr(); // je Nachricht neu: frueher in diesem Takt Gesendetes zaehlt nicht zu dieser Vorschau
    await senden(text); // wirft bei Telegram-Fehler: Eintrag bleibt, naechster Takt
    schreibe(privat, lies(privat).filter(x => x.nummer !== e.nummer));
    if (vorschau) { try { vorschau.gezeigt(); vorschau.angebot(start); } catch { /* dann eben „B… ja“ tippen */ } }
    ergebnis[art] += 1;
  }
  return ergebnis;
}
