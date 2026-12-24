/**
 * Serviceanfragen mit Status "neu" werden "kontaktiert", sobald im Ordner "Gesendet" eine Mail an die
 * E-Mail-Adresse der Anfrage steht, die nach dem Anfragetag rausging (Werkbank w-352, Punkt 3).
 *
 * Zwei Postfaecher (Paket Nachfassen 23.12.2026): kontakt@ (Gmail, gesendetAn) und verkauf@ (IONOS,
 * gesendetAusLaden) - Kollegen antworten aus beiden. Gelesen werden nur Kopfzeilen (An, Datum): aus
 * kontakt@ nur "dass und wann", nie Inhalte. Geschrieben wird allein serviceanfragen.json ueber aendern(),
 * der Verlauf nennt "Postfach-Abgleich". Eine Anfrage ohne Adresse (Telefon) bleibt unberuehrt.
 * Faellt ein Postfach aus, zaehlt das andere trotzdem; der Fehler geht an `melde`.
 *
 * Laeuft im Takt des Dashboard-Dienstes (api.serviceStatusAbgleich), nicht mehr nur bei offener
 * Laden-Ansicht.
 */
import { leseAlle, aendern } from './serviceanfragen.mjs';
import { gesendetAn } from './laden-mails.mjs';
import { gesendetAusLaden } from './freigabe-abgleich-laden.mjs';

const TAGE = 30;
const TAG_MS = 86_400_000;

/**
 * Reine Rechnung: welche offenen Anfragen sind beantwortet? `gesendet` je Postfach: [{ an, am, automatisch? }].
 * @returns {{ id: string, postfach: string }[]}
 */
export function kontaktiertAus(offen, gesendetJePostfach) {
  const aus = [];
  for (const e of offen) {
    const mail = e.email.trim().toLowerCase();
    // Gesendet-Zeitpunkte sind exakt; der Anfragetag zaehlt ab 00:00 UTC (lieber einmal zu frueh als nie).
    const ab = Date.parse(`${e.datum}T00:00:00Z`);
    const postfach = Object.keys(gesendetJePostfach).find(p => (gesendetJePostfach[p] || []).some(g => !g.automatisch && g.an.includes(mail) && g.am >= ab));
    if (postfach) aus.push({ id: e.id, postfach });
  }
  return aus;
}

/** @returns {Promise<string[]>} Nummern der Anfragen, die auf "kontaktiert" gesetzt wurden */
export async function serviceKontaktiertAbgleichen(datei, {
  hauptZugang, ladenZugang = null, mitNurLesenFn, verbindenHaupt, gesendetLadenFn = gesendetAusLaden, melde = () => {}, jetzt = new Date(),
} = {}) {
  const offen = leseAlle(datei).filter(e => e.status === 'neu' && e.email && /^\d{4}-\d{2}-\d{2}$/.test(e.datum || ''));
  if (!offen.length || (!hauptZugang && !ladenZugang)) return [];
  const adressen = offen.map(e => e.email.trim().toLowerCase());
  const gesendet = {};
  if (hauptZugang) {
    try { gesendet['kontakt@'] = await gesendetAn(adressen, { hauptZugang, mitNurLesenFn, tage: TAGE, verbindenHaupt }); } catch (e) { melde('kontakt@', e); }
  }
  if (ladenZugang) {
    const seit = Math.max(Math.min(...offen.map(e => Date.parse(`${e.datum}T00:00:00Z`))), jetzt.getTime() - TAGE * TAG_MS);
    try { gesendet['verkauf@'] = await gesendetLadenFn(ladenZugang, seit); } catch (e) { melde('verkauf@', e); }
  }
  const treffer = kontaktiertAus(offen, gesendet);
  // Der Abruf dauert: hat inzwischen jemand die Anfrage weitergesetzt, bleibt sein Stand (nurBei).
  return treffer.filter(t => aendern(datei, t.id, { status: 'kontaktiert' }, { actor: `Postfach-Abgleich (${t.postfach})`, jetzt, nurBei: 'neu' })).map(t => t.id);
}
