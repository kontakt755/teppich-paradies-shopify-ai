/**
 * Freigaben-Abgleich (Inhaber 2026-12-15, Gesamtplan Stufe 0): Eine Karte "Antwort-Entwurf pruefen" schliesst sich
 * selbst, sobald im selben Gmail-Verlauf NACH der Kundenmail eine Antwort gesendet wurde - egal ob der Entwurf
 * benutzt oder von Hand beantwortet wurde. Vorher blieben solche Karten tagelang offen (Kollegen antworten oft aus
 * dem Mailprogramm, ohne die Freigabe abzuhaken).
 *
 * Regeln:
 *   - Nur die Art "entwurf". Andere Arten haben eigene Quellen (Einkauf, Nachlauf ...) und verschwinden dort selbst.
 *   - Was der Gmail-Verlauf nicht klaert, fragt `laden` bei verkauf@ nach (freigabe-abgleich-laden.mjs). Faellt verkauf@
 *     aus, bleiben diese Karten offen; der Gmail-Beleg gilt trotzdem.
 *   - Nur lesend an beiden Postfaechern (IMAP, Ordner nur per EXAMINE, Kennungen und Kopfzeilen, kein Mailtext).
 *   - Geschrieben wird allein der Abhak-Stand `sekretaer/freigaben.json` ueber `hakeAb`: Status "nicht-noetig" mit Grund
 *     "schon-erledigt" (nicht "erledigt": das zaehlt in der Auswertung als "Entwurf gebraucht" und verzerrte die Quote).
 *     Es wird nichts gesendet, nichts im Postfach geaendert.
 *   - Jeder Fehler (Zugang fehlt, IMAP-Fehler, Antwort mit falscher Laenge) laesst alle Karten unveraendert offen:
 *     lieber eine Karte zu viel als eine zu Unrecht geschlossene.
 */

import { freigabeNummer, hakeAb, offeneFreigaben } from './freigabe-liste.mjs';
import { liesMessung, nachDerMail } from './postfach-entwuerfe.mjs';

export const ABGLEICH_VON = 'Abgleich: Antwort gesendet';

const HEX = /^[0-9a-f]{6,32}$/i;

/**
 * @param {object} o
 * @param {string} o.privat
 * @param {Date} [o.jetzt]
 * @param {{ benutzer: string, passwort: string }|null} o.zugang  Postfach-Zugang (nur lesend benutzt)
 * @param {(zugang: object, suchen: object[]) => Promise<string[][]>} o.suchen  wie `suchenNurLesend`
 * @param {(mailIds: string[]) => Promise<string[]>} [o.laden]  Kennungen der Mails, die aus verkauf@ beantwortet sind
 * @param {boolean} [o.schreiben]  false = Trockenlauf: nur nennen, was geschlossen wuerde
 * @returns {Promise<{ geprueft: number, geschlossen: string[], geschrieben: boolean, fehler: string|null }>}
 */
export async function entwurfAbgleich({ privat, jetzt = new Date(), zugang, suchen, laden = null, schreiben = true }) {
  const ergebnis = { geprueft: 0, geschlossen: [], geschrieben: false, fehler: null };
  let kandidaten;
  try {
    const offeneNummern = new Set(offeneFreigaben(privat, jetzt, { quellen: ['entwurf'] }).offen.map(v => v.nummer));
    const je = new Map();
    for (const z of liesMessung(privat)) {
      if (z?.entwurf !== true || !HEX.test(String(z.mailId)) || !HEX.test(String(z.threadId))) continue;
      const nummer = freigabeNummer('entwurf', z.mailId);
      if (offeneNummern.has(nummer)) je.set(nummer, z);
    }
    kandidaten = [...je.entries()];
  } catch (e) {
    ergebnis.fehler = `Freigaben nicht lesbar: ${String(e?.message || e).slice(0, 120)}`;
    return ergebnis;
  }
  if (!kandidaten.length) return ergebnis;
  if (!zugang) {
    ergebnis.fehler = 'Kein Postfach-Zugang – Abgleich übersprungen.';
    return ergebnis;
  }

  let antworten;
  try {
    antworten = await suchen(zugang, kandidaten.map(([, z]) => ({ thread: z.threadId, roh: 'in:sent' })));
  } catch (e) {
    ergebnis.fehler = `Postfach nicht lesbar: ${String(e?.message || e).slice(0, 120)}`;
    return ergebnis;
  }
  if (!Array.isArray(antworten) || antworten.length !== kandidaten.length) {
    ergebnis.fehler = 'Antwort des Postfachs passt nicht zur Anfrage – nichts geschlossen.';
    return ergebnis;
  }

  ergebnis.geprueft = kandidaten.length;
  const beantwortet = kandidaten.filter(([, z], i) => Array.isArray(antworten[i]) && antworten[i].every(id => HEX.test(String(id))) && nachDerMail(antworten[i], z.mailId));
  if (laden) {
    const rest = kandidaten.filter(k => !beantwortet.includes(k));
    try {
      const treffer = rest.length ? new Set(await laden(rest.map(([, z]) => z.mailId))) : new Set();
      beantwortet.push(...rest.filter(([, z]) => treffer.has(z.mailId)));
    } catch (e) {
      ergebnis.fehler = `Postfach verkauf@ nicht lesbar: ${String(e?.message || e).slice(0, 120)}`;
    }
  }
  ergebnis.geschlossen = beantwortet.map(([nummer]) => nummer);
  if (!schreiben) return ergebnis;

  for (const [nummer] of beantwortet) {
    try {
      hakeAb(privat, { nummer, status: 'nicht-noetig', grund: 'schon-erledigt', von: ABGLEICH_VON, jetzt, quellen: ['entwurf'] });
      ergebnis.geschrieben = true;
    } catch (e) {
      // Eine Karte, die zwischenzeitlich von Hand abgehakt wurde, ist kein Fehler.
      if (!/unbekannt/i.test(String(e?.message))) ergebnis.fehler = `Abhaken fehlgeschlagen: ${String(e?.message || e).slice(0, 120)}`;
    }
  }
  return ergebnis;
}
