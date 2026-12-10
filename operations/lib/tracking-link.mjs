/**
 * Verfolgungslink fuer den Kunden je Versanddienst - eine Stelle fuer Versandbuchung,
 * Nachtrag und Sendungswaechter.
 *
 * Belegt am 09.12.2026 im Browser an echten, zugestellten Sendungen, jeweils ohne Anmeldung:
 *   GLS  https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=<Nr>&postCode=<PLZ>
 *        Mit PLZ oeffnet sich der Sendungsverlauf sofort; ohne PLZ steht die Nummer im
 *        Formular und der Kunde traegt nur noch seine PLZ ein. (Shopify baut denselben
 *        Link selbst, aber ohne PLZ.)
 *   GEL  https://www.gel-express.de/de/sendungsverfolgung/?snr=<Nr>
 *        Zeigt Status, Versanddatum und Packstuecke sofort. Die PLZ fragt GEL erst in
 *        einem zweiten Schritt fuer Details und Abstellgenehmigung ab; ein Parameter
 *        dafuer ist nicht belegt und wird nicht geraten.
 * Aendert ein Dienst sein Schema, faellt es hier auf: der Link fuehrt dann auf die
 * Eingabeseite statt in den Verlauf.
 */

export const TRACKING_SEITEN = Object.freeze({
  GLS: 'https://www.gls-pakete.de/sendungsverfolgung',
  GEL: 'https://www.gel-express.de/de/sendungsverfolgung/',
});

/** Dienstname auf den Schluessel bringen ("gls", "GLS Germany", "GEL Express" ...). null = kennen wir nicht. */
export function trackingDienst(dienst) {
  const d = String(dienst ?? '').trim().toUpperCase();
  if (/^GLS\b/.test(d)) return 'GLS';
  if (/^GEL\b/.test(d)) return 'GEL';
  return null;
}

/** Sendungsnummer ohne Leerzeichen und Trennstriche; null, wenn nichts Brauchbares uebrig bleibt. */
export function trackingNummer(nummer) {
  const n = String(nummer ?? '').replace(/[\s-]+/g, '').toUpperCase();
  return /^[A-Z0-9]{6,40}$/.test(n) ? n : null;
}

/**
 * Verfolgungslink fuer GLS und GEL. Fuer alle anderen Dienste null - dort baut Shopify
 * den Link aus dem Dienstnamen selbst.
 *
 * @param {string} dienst  z. B. "GLS", "GEL"
 * @param {string} nummer  Sendungs- bzw. Paketnummer
 * @param {string} [plz]   PLZ des Empfaengers (nur GLS nutzt sie)
 * @returns {string|null}
 */
export function trackingUrl(dienst, nummer, plz = null) {
  const d = trackingDienst(dienst);
  const n = trackingNummer(nummer);
  if (!d || !n) return null;
  if (d === 'GEL') return `${TRACKING_SEITEN.GEL}?snr=${encodeURIComponent(n)}`;
  const p = String(plz ?? '').trim();
  const mitPlz = /^\d{4,5}$/.test(p) ? `&postCode=${p}` : '';
  return `${TRACKING_SEITEN.GLS}?trackingNumber=${encodeURIComponent(n)}${mitPlz}`;
}

/**
 * Soll der Link an einer bestehenden Sendung nachgetragen werden? Ja, wenn dort keiner steht
 * oder nur der eigene Link des Dienstes in schlechterer Form (GLS ohne PLZ). Ein fremder,
 * von Hand gesetzter Link bleibt stehen.
 */
export function linkFehlt(dienst, vorhandeneUrl, zielUrl) {
  const d = trackingDienst(dienst);
  if (!d || !zielUrl) return false;
  const alt = String(vorhandeneUrl ?? '').trim();
  if (!alt) return true;
  if (alt === zielUrl) return false;
  return alt.startsWith(TRACKING_SEITEN[d].replace(/\/$/, ''));
}
