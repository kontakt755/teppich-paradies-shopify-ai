/**
 * Adresspruefung beim Bestelleingang (Muster und Ware): Packstation/Postfiliale ohne Postnummer, fehlende
 * Hausnummer, fehlende Telefonnummer bei Rollenware. Vorfall 12./13.11.2026: eine Sendung an eine Packstation ohne
 * Postnummer kam zurueck - das fiel erst beim Packen auf.
 *
 * Reine Funktionen auf den Rohbestellungen (bestelluebersicht/orders.json: shippingAddress mit company/address1/
 * address2/phone). Die Postnummer steht bei Packstationen im Feld "Firma" (oder im Adresszusatz).
 * Der Takt (operations/scripts/adresspruefung.mjs) legt je Bestellung hoechstens EINEN Entwurf an den Kunden ab -
 * gesendet wird hier nie etwas - und merkt den Fall in adresspruefung.json. Solange ein Befund offen ist, wird nur die
 * Versandvorbereitung dieser Bestellung zurueckgehalten (siehe `gesperrteBestellungen`); sonst nichts.
 *
 * Nicht doppelt gebaut: der Hinweis "Postnummer muss im Adressfeld stehen" in versand-vorbereitung.mjs erscheint erst
 * beim Packen. Eine Hausnummer- oder Telefonpruefung bei Bestelleingang gab es nicht.
 */

import fs from 'node:fs';
import path from 'node:path';

export const ARTEN = Object.freeze({
  postnummer: 'Packstation/Postfiliale ohne Postnummer',
  hausnummer: 'Hausnummer fehlt',
  telefon: 'Telefonnummer fehlt (Rollenware)',
});

/** So weit zurueck wird beim ersten Lauf geschaut; ein Befund gilt darueber hinaus nicht mehr als neu. */
export const TAGE = 90;
const TAG_MS = 24 * 3600_000;

const text = v => String(v ?? '').trim();
const PACKSTATION = /packstation|postfiliale|paketshop|postnummer|post[\s-]?id/i;
/** "Packstation 110", "Postfiliale 502": die Stationsnummer ist keine Postnummer. */
const STATIONSNUMMER = /(packstation|postfiliale|paketshop|filiale|station)\s*(nr\.?|nummer|#)?\s*\d{1,5}/gi;
/** Ziffernfolge mit Leerzeichen/Punkten/Strichen dazwischen ("511 378 38"), 6 bis 10 Ziffern. */
const ZIFFERNFOLGE = /\d(?:[\s.\-/]?\d){5,11}/g;

export function istPackstation(a = {}) {
  return PACKSTATION.test([a.company, a.address1, a.address2].map(text).join(' | '));
}

/** Plausible Postnummer (6-10 Ziffern) irgendwo in Firma/Strasse/Zusatz, ohne Stationsnummer und PLZ. */
export function findePostnummer(a = {}) {
  const roh = [a.company, a.address2, a.address1].map(text).filter(Boolean).join(' | ').replace(STATIONSNUMMER, ' ');
  for (const m of roh.match(ZIFFERNFOLGE) || []) {
    const ziffern = m.replace(/\D/g, '');
    if (ziffern.length >= 6 && ziffern.length <= 10) return ziffern;
  }
  return null;
}

/** Strasse ohne Ziffer = keine Hausnummer (Packstationen und Postfach ausgenommen; nur deutschsprachige Laender). */
export function hausnummerFehlt(a = {}) {
  if (istPackstation(a)) return false;
  const land = text(a.countryCodeV2 || a.country).toUpperCase();
  if (land && !['DE', 'AT', 'CH', 'GERMANY', 'AUSTRIA', 'SWITZERLAND'].includes(land)) return false;
  const strasse = text(a.address1);
  if (!strasse) return false; // eine leere Strasse meldet Shopify selbst
  if (/postfach/i.test(strasse)) return false;
  // Viele Kunden tragen die Nummer in den Adresszusatz ein ("Franz-Blaesi-Strasse" / "13"): dann ist sie da.
  return !/\d/.test(`${strasse} ${text(a.address2)}`);
}

const alsListe = v => (Array.isArray(v) ? v : Array.isArray(v?.nodes) ? v.nodes : []);
const istMuster = p => /^\s*muster\b/i.test(text(p?.title)) || /muster/i.test(text(p?.variantTitle));

/** Rollenware: Wunsch-/Raummass aus der Rolle - dafuer kommt Spedition/GEL in Frage, der Fahrer braucht eine Telefonnummer. */
export function istRollenware(order) {
  return alsListe(order?.lineItems).some(p => !istMuster(p) && (p.customAttributes || []).some(k => /^aus rolle$/i.test(text(k && k.key))));
}

export function telefonVon(order) {
  return [order?.shippingAddress?.phone, order?.phone, order?.customer?.phone, order?.billingAddress?.phone].map(text).find(Boolean) || '';
}

/**
 * Befunde einer Bestellung. Leere Liste = in Ordnung (oder Abholung/Test/Storno/ohne Lieferadresse: nichts zu pruefen).
 * @param {object} order Rohbestellung
 * @param {object} [opt]
 * @param {(order) => boolean} [opt.istSpedition] ersetzt die Rollenware-Regel
 */
export function pruefeBestellung(order, { istSpedition = istRollenware } = {}) {
  if (!order || order.test || order.cancelledAt) return [];
  const a = order.shippingAddress;
  if (!a || !text(a.address1)) return [];
  const befunde = [];
  if (istPackstation(a) && !findePostnummer(a)) {
    befunde.push({ art: 'postnummer', text: 'Die Lieferadresse ist eine Packstation oder Postfiliale, aber im Adressfeld (Firma/Adresszusatz) steht keine Postnummer.' });
  }
  if (hausnummerFehlt(a)) befunde.push({ art: 'hausnummer', text: `In der Lieferadresse fehlt die Hausnummer („${text(a.address1)}“).` });
  if (istSpedition(order) && !telefonVon(order)) befunde.push({ art: 'telefon', text: 'Für die Lieferung per Spedition fehlt eine Telefonnummer des Empfängers.' });
  return befunde;
}

/** Bestellungen der letzten `tage` Tage mit mindestens einem Befund. */
export function suchBefunde(orders = [], { jetzt = new Date(), tage = TAGE, istSpedition } = {}) {
  const grenze = jetzt.getTime() - tage * TAG_MS;
  const treffer = [];
  for (const o of orders) {
    const am = Date.parse(o?.createdAt || '');
    if (Number.isFinite(am) && am < grenze) continue;
    const befunde = pruefeBestellung(o, { istSpedition });
    if (befunde.length) treffer.push({ order: o, befunde });
  }
  return treffer;
}

/**
 * Entwurf an den Kunden: kurz und neutral. Der Wortlaut ist ein Vorschlag, den der Inhaber vor dem Senden prueft;
 * die erste Zeile nennt das ausdruecklich (und muss vor dem Senden entfernt werden).
 */
export function entwurfFuer(order, befunde) {
  const name = text(order?.shippingAddress?.name || order?.customer?.displayName);
  const nr = text(order?.name);
  const fehlt = [];
  for (const b of befunde) {
    if (b.art === 'postnummer') fehlt.push('Ihre Postnummer (für die Zustellung an die Packstation bzw. Postfiliale)');
    if (b.art === 'hausnummer') fehlt.push('die Hausnummer der Lieferadresse');
    if (b.art === 'telefon') fehlt.push('eine Telefonnummer, unter der unsere Spedition Sie erreichen kann');
  }
  const zeilen = [
    '[Vorschlag, Wortlaut prüft der Inhaber – diese Zeile vor dem Senden löschen]',
    '',
    name ? `Guten Tag ${name},` : 'Guten Tag,',
    '',
    `vielen Dank für Ihre Bestellung ${nr}. Damit wir sie zustellen können, fehlt uns noch Folgendes:`,
    ...fehlt.map(f => `– ${f}`),
    '',
    'Bitte antworten Sie kurz auf diese E-Mail. Wir tragen die Angabe dann bei Ihrer Bestellung nach.',
    '',
    'Freundliche Grüße',
    'Teppich Paradies Oranienburg',
  ];
  return { an: text(order?.email || order?.customer?.email), betreff: `Ihre Bestellung ${nr}: Angabe zur Lieferadresse fehlt`, text: zeilen.join('\n') };
}

// ----- Merkliste ------------------------------------------------------------------------------------------------------

export const ablagePfad = privat => path.join(privat, 'adresspruefung.json');

export function leseAblage(datei) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { faelle: {} }; throw e; }
  const j = JSON.parse(roh); // beschaedigt: wirft, statt alle Faelle zu vergessen (sonst bekaeme jeder einen zweiten Entwurf)
  return { faelle: j?.faelle && typeof j.faelle === 'object' ? j.faelle : {} };
}

export function schreibeAblage(datei, ablage) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(ablage, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const OFFEN = new Set(['offen']);

/**
 * Was zu tun ist. Je Bestellung nur einmal ein Fall; spaetere Befunde derselben Bestellung aendern den Fall nicht
 * (der Kunde bekommt nie einen zweiten Entwurf). Faelle, deren Befund verschwunden ist (Adresse in Shopify
 * korrigiert), gelten als behoben und geben die Versandvorbereitung wieder frei.
 * @returns {{neu: object[], behoben: string[]}}
 */
export function plane({ orders = [], ablage = { faelle: {} }, jetzt = new Date(), tage = TAGE, istSpedition } = {}) {
  const neu = [];
  for (const { order, befunde } of suchBefunde(orders, { jetzt, tage, istSpedition })) {
    if (ablage.faelle[order.id]) continue;
    if (/^fulfilled$/i.test(text(order.displayFulfillmentStatus))) continue; // schon verschickt: nichts mehr zu retten
    neu.push({ order, befunde });
  }
  const behoben = [];
  const jeId = new Map(orders.map(o => [o.id, o]));
  for (const [id, fall] of Object.entries(ablage.faelle)) {
    if (!OFFEN.has(fall.status)) continue;
    const o = jeId.get(id);
    if (o && !pruefeBestellung(o, { istSpedition }).length) behoben.push(id);
  }
  return { neu, behoben };
}

/** Bestellungen mit offenem Befund: nur deren Versandvorbereitung wird zurueckgehalten. */
export function gesperrteBestellungen(ablage) {
  return new Set(Object.entries(ablage?.faelle || {}).filter(([, f]) => OFFEN.has(f?.status)).map(([id]) => id));
}

/** Offene Faelle fuer das rote To-do im Control Center. */
export function offeneFaelle(ablage) {
  return Object.entries(ablage?.faelle || {}).filter(([, f]) => OFFEN.has(f?.status)).map(([orderId, f]) => ({ orderId, ...f }));
}
