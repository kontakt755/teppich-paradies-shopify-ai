/**
 * Frist fuer Muster, die der Hersteller DIREKT an den Kunden schickt (Inhaber 25.12.2026, q-chat-22):
 * 5 Werktage nach unserer Bestellmail gelten sie als "vermutlich beim Kunden". Der Hersteller meldet den
 * Versand nicht - ohne diese Annahme standen sie ewig rot auf "bestellt und nicht da".
 *
 * Eine Annahme, kein Beleg: sie bucht nichts, setzt keinen Schritt und schickt keine Mail. Rot wird so ein
 * Muster nur, wenn der Kunde es vermisst (Rueckruf mit MUSTER_VERMISST_THEMA).
 *
 * Reine Regel ohne DOM und ohne Dateizugriff - laeuft im Browser und im Server.
 */
import { kalendertag } from './kalendertage.mjs';
import { abErwartetBis } from './ab-termin.mjs';

export const DIREKTMUSTER_WERKTAGE = 5;

/** Anfang des Rueckruf-Themas, wenn ein Kunde sein Muster vermisst ("Muster vermisst: ..."). */
export const MUSTER_VERMISST_THEMA = 'Muster vermisst';
export const istMusterVermisst = thema => String(thema ?? '').startsWith(MUSTER_VERMISST_THEMA);

const plusTage = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Ostersonntag (gregorianisch) als "JJJJ-MM-TT". */
function ostersonntag(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${jahr}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

/**
 * Tage unter der Woche, an denen beim Hersteller und in der Post nichts laeuft: die BUNDESWEITEN Feiertage,
 * dazu jedes Jahr der 24.12. und 31.12. Bewusst nicht operations/lib/ladentage.mjs - das sind die Feiertage in
 * Brandenburg (31.10.) und unsere Schliesstage; der Hersteller sitzt woanders.
 */
export function freieTage(jahr) {
  const ostern = ostersonntag(jahr);
  return new Set([`${jahr}-01-01`, plusTage(ostern, -2), plusTage(ostern, 1), `${jahr}-05-01`, plusTage(ostern, 39), plusTage(ostern, 50),
    `${jahr}-10-03`, `${jahr}-12-24`, `${jahr}-12-25`, `${jahr}-12-26`, `${jahr}-12-31`]);
}

export function istWerktag(iso) {
  const wt = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return wt !== 0 && wt !== 6 && !freieTage(Number(iso.slice(0, 4))).has(iso);
}

/** Der n-te Werktag nach dem Berliner Kalendertag von `von` (der Tag selbst zaehlt nicht); '' ohne gueltiges Datum. */
export function werktagNach(von, n) {
  let tag = kalendertag(von);
  if (!tag) return '';
  for (let rest = n; rest > 0;) { tag = plusTage(tag, 1); if (istWerktag(tag)) rest -= 1; }
  return tag;
}

/**
 * Zustelltag fuer Musterbriefe an Kunden (#3694): Werktag ohne die Feiertage in Brandenburg (31.10.) und Berlin (08.03.).
 * Samstag zaehlt bewusst nicht. Schliesstage des Ladens (operations/lib/ladentage.mjs LADEN_ZU) muessen hier ebenfalls
 * frei sein - das prueft docs/ai-dashboard/tests/nachfassen-halten.test.mjs.
 */
export const istZustelltag = iso => istWerktag(iso) && !/-(?:03-08|10-31)$/.test(iso);

/** Zustelltage nach dem Berliner Kalendertag von `von` bis einschliesslich `bis`; null ohne gueltiges Datum. */
export function werktageSeit(von, bis = new Date()) {
  const ende = kalendertag(bis);
  let tag = kalendertag(von);
  if (!tag || !ende) return null;
  let n = 0;
  while (tag < ende) { tag = plusTage(tag, 1); if (istZustelltag(tag)) n += 1; }
  return n;
}

/** Wer nur per E-Mail bestellt: sein "bestellt" ist der Zeitpunkt der Mail (muster-bestellautomatik, bestell-assistent). */
const MAIL_BESTELLER = Object.freeze(['Musterautomatik', 'Bestell-Assistent']);

/**
 * Zeitpunkt unserer Bestellmail oder null. Wirklich gesendet haben nur Musterautomatik und Bestell-Assistent. Bei
 * "bestellnachricht" ist es NUR der Klick "als bestellt markieren" im Bestelldialog: der Dialog sendet nichts, und der
 * Klick geht auch bei Portal, Telefon oder nie abgeschickter Mail. Das nehmen wir hin (Annahme, kein Versandbeleg). Ein "bestellt" aus dem Dialog, einer Sammelaktion oder einer
 * Korrektur sagt nicht, dass (und wann) eine Mail rausging - dann laeuft keine Frist.
 */
export function bestellmailAm(eintrag) {
  if (!kalendertag(eintrag?.bestelltAm)) return null;
  return MAIL_BESTELLER.includes(eintrag.bestelltVon) || eintrag.ueberQuelle === 'bestellnachricht' ? eintrag.bestelltAm : null;
}

/**
 * Die reine Frist: 5 Werktage nach der Bestellmail, ohne spaetere Herstellertermine; null ohne belegte Mail. Daran haengt
 * der Altfall-Schutz der Nachfrage-Mail: ein nachtraeglich gelesener Termin macht aus einem Altfall nie einen neuen Fall.
 */
export function fristNachBestellmail(eintrag) {
  const mail = bestellmailAm(eintrag);
  return mail ? werktagNach(mail, DIREKTMUSTER_WERKTAGE) : null;
}

/**
 * Ab welchem Tag gilt das direkt verschickte Muster als "vermutlich beim Kunden"? Nur fuer Eintraege mit Vermerk
 * "direkt an den Kunden" und Schritt "bestellt"; ob es ein Muster (und kein Restposten) ist, prueft musterwegVon.
 * Nennt der Hersteller selbst einen spaeteren Termin (bestaetigt oder in der Auftragsbestaetigung), gilt der:
 * vorher ist das Muster belegt noch nicht beim Kunden.
 * @returns {string|null} "JJJJ-MM-TT"
 */
export function vermutlichBeimKundenAb(eintrag) {
  if (eintrag?.status !== 'bestellt' || eintrag.ueber !== 'kunde') return null;
  const frist = fristNachBestellmail(eintrag);
  if (!frist) return null;
  const ab = eintrag.belegvermerke?.ab;
  const termin = eintrag.beschaffung?.liefertermin || (ab && !ab.gesperrt ? abErwartetBis(ab.liefertermin, ab.angaben) : null);
  const nachTermin = typeof termin === 'string' && kalendertag(`${termin}T12:00:00Z`) ? plusTage(termin, 1) : '';
  return [frist, nachTermin].sort().at(-1);
}

/** Ist die Frist am Berliner Tag von `jetzt` erreicht? */
export const fristErreicht = (ab, jetzt = new Date()) => Boolean(ab) && kalendertag(jetzt) >= ab;
