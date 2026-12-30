/**
 * Versand-Vorbereitung des Sekretaers (Inhaber 06.12.2026, Stufe 1 ohne neue Zugaenge): alles fertig machen,
 * was Zeit kostet - Mensch macht nur den letzten Klick im Versandportal. Sendungsnummer zurueck, dann bucht das
 * Control Center in Shopify (Fulfillment mit Nummer, Shopify schickt die Kundenmail).
 *
 * Bausteine (rein, ohne Netz; Dateien nur unter $TP_PRIVAT_DIR/sekretaer/):
 *   versandKandidaten    Bestellungen, deren Ware wir selbst verschicken und die bereit sind oder bald werden;
 *                        je Bestellung Kurznummer V<n>, Packstuecke, empfohlener Weg (GLS / DHL / GEL / Spedition)
 *   kopierBlock          GLS/DHL: alle Felder in der Reihenfolge des Portals als Text
 *   speditionsText       GEL/Spedition: fertiger Auftragstext; legeSpeditionsEntwurfAn legt ihn als Gmail-Entwurf
 *                        ab (nur Entwurf per IMAP, nie senden)
 *   erkenneVersandBefehl Telegram "V3 GLS 12345678901", "#1271 GEL 1234", "V3 abgeholt"
 *   merkeVersandBefehl   schreibt NUR versand-befehle.json (der Telegram-Abholer ist ein eigener Prozess)
 *   verarbeiteBefehle    Dashboard-Dienst: Befehle abholen und ueber den vorhandenen Weg buchen (einziger Schreiber
 *                        von auftragsstatus.json bleibt der Dienst); Journal verhindert jede Doppelbuchung
 *   versandFuerBericht   Zeilen fuers Sekretaer-Buendel, ohne Namen und Adressen
 *
 * Dateien (alle Rechte 600, atomar geschrieben):
 *   versand-vorbereitung.json  Schreiber nur der Dashboard-Dienst: Kurznummern, Schnappschuss, Journal, Entwuerfe
 *   versand-befehle.json       Schreiber nur der Telegram-Abholer: Posteingang der Befehle
 *
 * GLS ueber easyConnect (Werkbank w-579, Schalter `glsEasyConnect` in portale.json, erst nach belegtem Labeltest an):
 *   easyConnect importiert die Bestellungen selbst aus Shopify und schreibt die Paketnummer dorthin zurueck. Dann
 *   entfaellt der Kopierblock, die Nummer wird aus Shopify gelesen (glsStandAusShopify) statt abgetippt, und
 *   "Label erstellt" ist ein eigener Stand - verschickt ist erst, was uebergeben wurde. In Shopify bucht dann nur
 *   easyConnect: unser Schritt "raus" findet dort nichts Offenes mehr ("bereits") und schreibt nur den lokalen Stand.
 *
 * Nie hier: Labels kaufen, Portale ansteuern, Mails senden. Nichts davon ist vorbereitet worden, solange es kein
 * Mensch im Portal ausgeloest hat - deshalb gilt erst die Nummer des Menschen als Versand.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { lieferwegVon } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { berechneVersand, dieselFortschreiben, GEL_AVIS, LADEN_PLZ, GEL_AB_KURZE_SEITE_CM, ROLLEN_ZUGABE_CM, GLS_LAENGE_MAX_CM } from '../../docs/ai-dashboard/lib/versandkosten.mjs';
import { baueNachricht } from './smtp.mjs';
import { entwurfAblegen } from './mail-entwuerfe.mjs';
import { positionKey } from './auftragsstatus.mjs';
import { istLadenZu } from './ladentage.mjs';

/** Oeffentliche Geschaeftsanschrift (Impressum) - Abholadresse fuer Speditionen. */
export const LADEN = Object.freeze({ name: 'Teppich Paradies Oranienburg GmbH', strasse: 'Saarlandstraße 73-81', plz: LADEN_PLZ, ort: 'Oranienburg', land: 'Deutschland' });
export const ENTWUERFE_LINK = 'https://mail.google.com/mail/#drafts';
/** Der Schnappschuss gilt so lange fuer den Bericht; danach laeuft der Dienst nicht mehr, und die Liste waere geraten. */
export const SCHNAPPSCHUSS_MAX_MIN = 30;
/** So lange steht eine Buchung unter "gebucht" im Bericht. */
export const GEBUCHT_STUNDEN = 36;
/** Nie mehr als so viele Entwuerfe je Lauf - ein Fehler darf das Postfach nicht fluten. */
export const ENTWUERFE_JE_LAUF = 3;
/**
 * Pakete, die GLS nicht mehr nimmt (dieselben Grenzen wie in lib/versandkosten.mjs): laengste Seite, zweite und dritte
 * Seite in cm, Gewicht in kg, Gurtmass = Laenge + 2 x Breite + 2 x Hoehe. Ueberschreibbar in portale.json (`glsGrenzen`).
 * Der Zuschlag "nicht sortierfaehig" fuer Rollen (Werkbank w-559) ist hier bewusst nicht eingerechnet - er ist nicht belegt.
 */
export { GEL_AB_KURZE_SEITE_CM, ROLLEN_ZUGABE_CM };
export const GLS_MAX = Object.freeze({ laengeCm: GLS_LAENGE_MAX_CM, breiteCm: 80, hoeheCm: 60, kg: 40, gurtCm: 300 });
/** easyConnect: Liste der importierten Bestellungen, fuer die ein Label erstellt werden kann. */
export const EASYCONNECT_LINK = 'https://easyconnect.gls-pakete.de/report/dayclosing';
/** GEL nimmt privat bis 610 cm und 100 kg je Colli; darueber bleibt nur eine Spedition mit Absprache. */
export const GEL_MAX = Object.freeze({ laengeCm: 610, kg: 100 });

/** Muss Namen aus VERSANDDIENSTE (operations/lib/versand.mjs) liefern - ein Test haelt das fest. */
export const DIENST_ALIAS = Object.freeze({ gls: 'GLS', gel: 'GEL', dhl: 'DHL', dpd: 'DPD', hermes: 'Hermes', ups: 'UPS', spedition: 'Spedition', spedi: 'Spedition', post: 'Deutsche Post (DE)' });

// ----- Ablage ---------------------------------------------------------------------------------------------------

export const sekretaerDir = privat => path.join(privat, 'sekretaer');
export const vorbereitungPfad = privat => path.join(sekretaerDir(privat), 'versand-vorbereitung.json');
export const befehlePfad = privat => path.join(sekretaerDir(privat), 'versand-befehle.json');
const leerZustand = () => ({ version: 1, aktualisiertAm: null, naechste: 1, nummern: {}, kandidaten: [], schnappschussAm: null, vorbereitet: {}, entwuerfe: {}, textKopiert: {}, mailAufgehoben: {}, befehle: {}, gebucht: [] });

function leseJson(datei, leer) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) {
    // Nur eine FEHLENDE Datei ist leer; eine kaputte darf der naechste Schreibvorgang nie ueberschreiben.
    if (e.code === 'ENOENT') return leer();
    throw new Error(`${path.basename(datei)} nicht lesbar: ${String(e.message).split('\n')[0]}`);
  }
}

function schreibeJson(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

export function leseZustand(privat) {
  const z = leseJson(vorbereitungPfad(privat), leerZustand);
  if (z?.version !== 1 || typeof z.nummern !== 'object' || Array.isArray(z.nummern)) throw new Error('versand-vorbereitung.json: Aufbau ungültig');
  return { ...leerZustand(), ...z };
}

/** Lesen, aendern, schreiben in einem synchronen Zug - nie einen Zustand ueber ein await halten (Dienst ist asynchron). */
export function aendereZustand(privat, fn, { jetzt = new Date() } = {}) {
  const z = leseZustand(privat);
  const r = fn(z);
  z.aktualisiertAm = jetzt.toISOString();
  schreibeJson(vorbereitungPfad(privat), z);
  return r;
}

/** Optionale private Konfiguration neben den Tarifen: Portal-Adressen (https) und Auftragsmail je Weg. */
export function lesePortale(privat) {
  const out = { portale: {}, auftragsmail: {}, ladenTelefon: null, easyConnect: false, glsMax: GLS_MAX };
  let p;
  try { p = JSON.parse(fs.readFileSync(path.join(privat, 'versandkosten', 'portale.json'), 'utf8')); } catch { return out; }
  for (const name of ['GLS', 'GEL', 'DHL', 'Spedition']) if (typeof p?.[name] === 'string' && /^https:\/\//.test(p[name])) out.portale[name] = p[name];
  const mail = p?.auftragsmail;
  if (mail && typeof mail === 'object') for (const name of ['GEL', 'Spedition']) if (typeof mail[name] === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail[name])) out.auftragsmail[name] = mail[name];
  if (typeof p?.ladenTelefon === 'string' && p.ladenTelefon.trim()) out.ladenTelefon = p.ladenTelefon.trim();
  // Nur ein ausdrueckliches true schaltet um: solange der Labeltest (w-579) nicht belegt ist, bleibt alles beim Kopierblock.
  out.easyConnect = p?.glsEasyConnect === true;
  const g = p?.glsGrenzen;
  if (g && typeof g === 'object') out.glsMax = Object.freeze(Object.fromEntries(Object.keys(GLS_MAX).map(k => [k, typeof g[k] === 'number' && Number.isFinite(g[k]) && g[k] > 0 ? g[k] : GLS_MAX[k]])));
  return out;
}

// ----- Kleine Helfer -----------------------------------------------------------------------------------------------

const text = v => (v === null || v === undefined ? '' : String(v).trim());
const leer = v => !text(v) || ['–', '-', 'UNGEKLAERT'].includes(text(v));
const zahl = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const de = (n, stellen = 2) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: stellen }).format(n);
const euro = n => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n);
const meterText = cm => de(Math.round(cm / 10) / 10, 1);
const berlinTag = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const bestellNr = a => { const n = text(a?.name); return n ? (n.startsWith('#') ? n : `#${n}`) : text(a?.id); };
const ABHOLUNG = /abhol|pickup/i;
const PACKSTATION = /packstation|postfiliale|paketshop|postnummer/i;

/** Naechster Ladentag ab `jetzt` (Berlin) als ISO-Tag - Wunsch-Abholtermin fuer die Spedition. */
export function naechsterWerktag(jetzt = new Date()) {
  const d = new Date(`${berlinTag(jetzt)}T12:00:00Z`);
  do { d.setUTCDate(d.getUTCDate() + 1); } while (istLadenZu(d.toISOString().slice(0, 10)));
  return d.toISOString().slice(0, 10);
}
const tagDe = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

// ----- Packstuecke --------------------------------------------------------------------------------------------------

const MASS = /(\d+(?:[.,]\d+)?)\s*(?:cm)?\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*cm/i;
const num = s => Number(String(s).replace(',', '.'));

/**
 * Kuerzeste Rollenachse aus den Auftragsdaten: Fertigmass ("Fertigmaß: 200 × 300 cm") oder das Mass in der
 * Kundenmenge. Die Rolle liegt auf der kurzen Seite - dazu 2 cm Verpackung. Nur die Laenge; Durchmesser und
 * Gewicht kennt nur die Packhilfe aus dem Artikel (packFuer) oder der Mensch.
 */
export function laengeAusPosition(p) {
  const quellen = [...(Array.isArray(p?.ausfuehrung) ? p.ausfuehrung.filter(z => /^Fertigma/i.test(z)) : []), text(p?.kundenmenge)];
  for (const q of quellen) {
    const m = String(q).match(MASS);
    if (m) { const k = Math.min(num(m[1]), num(m[2])); if (k > 0) return Math.ceil(k) + 2; }
  }
  const rolle = Number(p?.ausRolleCm);
  return rolle > 0 ? Math.ceil(rolle) + 2 : null;
}

const artVon = p => (p?.bestellmenge?.einheit === 'paket' ? 'Paket' : p?.bestellmenge?.einheit === 'lfm' || laengeAusPosition(p) ? 'Rolle' : 'Packstück');

/**
 * Ein Packstueck je Warenposition. `packFuer(position, auftrag)` darf {laengeCm, breiteCm, hoeheCm, gewichtKg, quelle}
 * liefern (Packhilfe aus Artikeldaten); was fehlt, steht in `fehlt` - "bitte messen". Nie geraten.
 */
const MAX_PACKS_JE_POSITION = 50;

/**
 * Wie viele Packstuecke gehoeren zu einer Position? Nur bei Paketen und Stueckware zaehlt die Bestellmenge
 * (zehn Bodenpakete sind zehn Packstuecke); eine Rolle (lfm) bleibt eine Rolle. Alles, was nicht eindeutig eine ganze
 * Zahl ist, bleibt bei 1 und ist `offen`: der Mensch bestaetigt die Zahl beim Packen.
 */
function anzahlPacks(p) {
  const e = p?.bestellmenge?.einheit;
  const m = Number(p?.bestellmenge?.menge);
  if ((e === 'paket' || e === 'stueck') && Number.isInteger(m) && m >= 1) return { n: Math.min(m, MAX_PACKS_JE_POSITION), offen: m > 1 };
  return { n: 1, offen: e !== 'lfm' && Number(p?.menge) > 1 };
}

export function packstuecke(auftrag, positionen, { packFuer = null } = {}) {
  return positionen.flatMap((p) => {
    let abgeleitet = null;
    try { abgeleitet = packFuer ? packFuer(p, auftrag) : null; } catch { abgeleitet = null; }
    const laenge = zahl(abgeleitet?.laengeCm) ?? laengeAusPosition(p);
    const breite = zahl(abgeleitet?.breiteCm);
    const hoehe = zahl(abgeleitet?.hoeheCm);
    const gewicht = zahl(abgeleitet?.gewichtKg);
    const fehlt = [];
    if (!laenge) fehlt.push('Länge');
    if (!breite) fehlt.push('Breite');
    if (!hoehe) fehlt.push('Höhe');
    if (!gewicht) fehlt.push('Gewicht');
    const { n, offen } = anzahlPacks(p);
    return Array.from({ length: n }, (_, i) => ({
      lineItemId: p.lineItemId, titel: [text(p.titel), text(p.farbe)].filter(Boolean).join(' · '), art: artVon(p),
      laengeCm: laenge, breiteCm: breite, hoeheCm: hoehe, gewichtKg: gewicht,
      quelle: abgeleitet?.quelle || (laenge ? 'aus Auftragsmaß' : null),
      // Nie gemessen: Artikeldaten und Auftragsmass sind Vorschlaege, das Produktgewicht hat keine Verpackung.
      gemessen: false, fehlt: [...fehlt], anzahlOffen: offen, nummerInPosition: i + 1,
    }));
  });
}

const vollstaendig = pack => !pack.fehlt.length;

// ----- Weg empfehlen -------------------------------------------------------------------------------------------------

/**
 * Warum GLS dieses Packstueck nicht nimmt (Text) oder null. Geprueft wird nur, was bekannt ist: fehlende Masse sind
 * kein Grund - die Karte sagt dann ohnehin "bitte messen".
 */
export function glsGrund(pack, max = GLS_MAX) {
  const [l, b, h] = [pack?.laengeCm, pack?.breiteCm, pack?.hoeheCm].map(v => zahl(v) ?? 0).sort((x, y) => y - x);
  if (l > max.laengeCm) return `Länge ${de(l, 0)} cm ist über dem GLS-Höchstmaß von ${max.laengeCm} cm`;
  if (zahl(pack?.gewichtKg) > max.kg) return `Gewicht über dem GLS-Höchstgewicht von ${max.kg} kg`;
  if (b > max.breiteCm || h > max.hoeheCm) return `Maße ${de(l, 0)} × ${de(b, 0)} × ${de(h, 0)} cm sind über dem GLS-Höchstmaß von ${max.laengeCm} × ${max.breiteCm} × ${max.hoeheCm} cm`;
  if (b && h && l + 2 * b + 2 * h > max.gurtCm) return `Gurtmaß ${de(l + 2 * b + 2 * h, 0)} cm ist über dem GLS-Höchstmaß von ${max.gurtCm} cm`;
  return null;
}

const SENDUNG_UNGUELTIG = /CANCEL|FAIL|ERROR/i;
const SENDUNG_UNTERWEGS = /^(IN_TRANSIT|OUT_FOR_DELIVERY|ATTEMPTED_DELIVERY|READY_FOR_PICKUP|PICKED_UP|CARRIER_PICKED_UP|DELAYED|DELIVERED)$/;

/**
 * Stand der GLS-Sendungen einer Bestellung, gelesen aus Shopify (auftrag.sendungen aus dem Bestellmodell):
 *   offen      noch keine GLS-Paketnummer in Shopify - Label in easyConnect erstellen
 *   label      Paketnummer steht in Shopify, aber kein Scan: Label erstellt, NICHT verschickt
 *   unterwegs  GLS hat das Paket (Shopify-Sendungsstatus unterwegs oder spaeter)
 *   zugestellt alle GLS-Sendungen zugestellt
 * `ohne`: Nummern, die an dieser Bestellung schon gebucht sind (fruehere Teillieferung) - sie zaehlen nicht noch einmal.
 */
export function glsStandAusShopify(sendungen = [], { ohne = [] } = {}) {
  const schon = new Set(ohne.map(n => String(n ?? '').replace(/[\s-]+/g, '').toUpperCase()).filter(Boolean));
  const gls = (Array.isArray(sendungen) ? sendungen : []).filter(s => !SENDUNG_UNGUELTIG.test(String(s?.status ?? '')))
    .map(s => ({ status: String(s?.status ?? '').toUpperCase(), nummern: (s?.tracking ?? []).filter(t => t?.nummer && /gls/i.test(String(t.traeger ?? ''))).map(t => String(t.nummer).replace(/[\s-]+/g, '').toUpperCase()).filter(n => !schon.has(n)) }))
    .filter(s => s.nummern.length);
  if (!gls.length) return { stand: 'offen', nummern: [] };
  const nummern = [...new Set(gls.flatMap(s => s.nummern))];
  const stand = gls.every(s => s.status === 'DELIVERED') ? 'zugestellt' : gls.some(s => SENDUNG_UNTERWEGS.test(s.status)) ? 'unterwegs' : 'label';
  return { stand, nummern };
}

/** Eingabe wie packVergleich (operations/lib/kettelversand.mjs), aber mit fortgeschriebenem Dieselwert. */
function vergleiche(pack, tarif, { zielPlz, abholPlz, datum, warenwert }) {
  const eingabe = Object.fromEntries(tarif.felder.map(f => [f.zeile, f.wert ?? '']));
  const [l, b, h] = [pack.laengeCm, pack.breiteCm, pack.hoeheCm].sort((x, y) => y - x);
  Object.assign(eingabe, { 5: l, 6: b, 7: h, 8: pack.gewichtKg, 9: 1, 10: zielPlz, 11: abholPlz, 12: 'Ja', 14: Math.max(1, Math.round(warenwert)), 15: 'Rolle', 17: datum, 22: GEL_AVIS });
  return berechneVersand(eingabe, tarif, dieselFortschreiben(tarif.saetze, {}, datum).anpassung);
}

/**
 * Welcher Weg passt? Reihenfolge:
 *   1. Packstation/Postfiliale: nur DHL liefert dorthin.
 *   2. Keine Laenge bekannt: kein Vorschlag, "bitte messen".
 *   3. Regel des Inhabers: kurze Seite ab GEL_AB_KURZE_SEITE_CM -> GEL, darunter GLS. Die kurze Seite ist `kurzeSeiteCm`
 *      oder die laengste Rollenlaenge minus ROLLEN_ZUGABE_CM. Nimmt GLS das Packstueck trotzdem nicht (Gewicht,
 *      Gurtmass) -> GEL; sprengt es auch GEL -> Spedition.
 *   4. Der Tarifvergleich (GLS gegen GEL, netto) entscheidet nicht mehr, er steht nur noch als Betrag dabei.
 * `geschaetzt` heisst: aus unvollstaendigen oder abgeleiteten Maßen - vor dem Buchen im Portal gegenpruefen.
 */
export function empfehleWeg({ adresse = {}, packs = [], tarif = null, abholPlz = LADEN.plz, jetzt = new Date(), warenwert = 0, glsMax = GLS_MAX, kurzeSeiteCm = null } = {}) {
  const laengeMax = packs.reduce((m, p) => Math.max(m, p.laengeCm || 0), 0) || null;
  const summeKg = packs.every(p => p.gewichtKg) && packs.length ? packs.reduce((s, p) => s + p.gewichtKg, 0) : null;
  const kurzMass = laengeMax ? `Länge ${de(laengeMax, 0)} cm` : summeKg ? `Gewicht ${de(summeKg)} kg` : '';
  if (PACKSTATION.test(text(adresse.strasse))) {
    return { weg: 'DHL', grund: 'Lieferadresse ist eine Packstation oder Postfiliale – dorthin liefert nur DHL (Postnummer steht im Adressfeld).', kurz: 'Packstation', geschaetzt: false, kosten: null };
  }
  if (!packs.length || !laengeMax) {
    return { weg: null, grund: 'Maße fehlen – Rolle bitte messen, dann kommt der Vorschlag.', kurz: 'Maße fehlen', geschaetzt: true, kosten: null };
  }
  const kurz = zahl(kurzeSeiteCm) ?? Math.max(0, laengeMax - ROLLEN_ZUGABE_CM);
  const schwerstes = packs.reduce((m, p) => Math.max(m, p.gewichtKg || 0), 0);
  const sprengtGel = laengeMax > GEL_MAX.laengeCm || schwerstes > GEL_MAX.kg;
  // Betraege nur zur Anzeige: der Weg kommt aus der Regel.
  let kosten = null;
  const zielPlz = text(adresse.plz);
  if (tarif && packs.every(vollstaendig) && /^\d{5}$/.test(zielPlz)) {
    const datum = berlinTag(jetzt);
    const summe = { GLS: 0, GEL: 0 };
    let fehler = false;
    for (const pack of packs) {
      const r = vergleiche(pack, tarif, { zielPlz, abholPlz, datum, warenwert: warenwert / packs.length });
      if (r.fehler) { fehler = true; break; }
      for (const d of ['GLS', 'GEL']) {
        const v = r[d.toLowerCase()];
        if (Number.isFinite(v?.netto) && summe[d] !== null) summe[d] += v.netto; else summe[d] = null;
      }
    }
    if (!fehler) kosten = { GLS: summe.GLS, GEL: summe.GEL };
  }
  // Was der Tarif ausschliesst (Masse, Gebiet, Warenwert), bleibt ausgeschlossen: die Regel waehlt nur unter Zulaessigem.
  const geht = d => !kosten || (kosten[d] !== null && kosten[d] !== undefined);
  const betrag = d => (kosten && kosten[d] !== null && kosten[d] !== undefined ? ` (${d} ${euro(kosten[d])} netto)` : '');
  const mass = `${kurzMass}${summeKg ? `, ${de(summeKg)} kg` : ''}`;
  const ergebnis = (weg, warum) => ({ weg, grund: `${warum}${betrag(weg)}.`, grundOhneKosten: `${warum}.`, kurz: kurzMass, geschaetzt: true, kosten });
  if (sprengtGel) return ergebnis('Spedition', `Über dem GEL-Höchstmaß von ${GEL_MAX.laengeCm} cm oder ${GEL_MAX.kg} kg je Rolle (${mass}) – Spedition anfragen, Maße vorher prüfen`);
  if (!geht('GLS') && !geht('GEL')) return ergebnis('Spedition', `GLS und GEL gehen laut Tarif nicht (${mass}) – Spedition anfragen`);
  if (kurz >= GEL_AB_KURZE_SEITE_CM) return geht('GEL') ? ergebnis('GEL', `Ab ${GEL_AB_KURZE_SEITE_CM} cm kurzer Seite geht die Rolle mit GEL (${mass})`)
    : ergebnis('Spedition', `Ab ${GEL_AB_KURZE_SEITE_CM} cm kurzer Seite wäre es GEL, GEL nimmt die Rolle laut Tarif aber nicht (${mass}) – Spedition anfragen`);
  // Unter der Grenze GLS - ausser GLS nimmt das Packstueck nicht (Gewicht, Gurtmass, Hoechstlaenge aus portale.json).
  const warum = packs.map(p => glsGrund(p, glsMax)).find(Boolean) || null;
  if (warum || !geht('GLS')) return geht('GEL') ? ergebnis('GEL', `${warum || 'GLS nimmt die Rolle laut Tarif nicht'} – deshalb GEL`) : ergebnis('Spedition', `${warum || 'GLS nimmt die Rolle laut Tarif nicht'}, GEL auch nicht – Spedition anfragen`);
  return ergebnis('GLS', `Unter ${GEL_AB_KURZE_SEITE_CM} cm kurzer Seite geht die Rolle mit GLS (${mass})`);
}

// ----- Kandidaten ----------------------------------------------------------------------------------------------------

/**
 * Stand einer Bestellung aus Sicht "was verschicken wir selbst". null, wenn nichts zu tun ist.
 * Ausgeschlossen: Testbestellung, storniert, Abholung im Laden, Muster (laufen ueber die Packstation) und Ware,
 * die der Hersteller direkt oder ueber unseren Kettler schickt (eigener Dialog "Kettler & Versand").
 */
export function bewerteAuftrag(a, statusAlle = {}) {
  if (!a || a.testbestellung || a.storniert || !a.id) return null;
  if (ABHOLUNG.test(text(a.details?.versandart))) return null;
  const positionen = (a.positionen || []).filter(p => p?.lineItemId);
  const ware = positionen.filter(p => !p.istMuster && !p.eigenleistung && (p.menge ?? 1) > 0);
  if (!ware.length) return null;
  const bereit = [];
  const bald = [];
  const wartend = [];
  for (const p of ware) {
    const eintrag = statusAlle[positionKey(a.id, p.lineItemId)] || null;
    if (['raus', 'erledigt'].includes(eintrag?.status)) continue;
    const weg = lieferwegVon(p, eintrag, { vorschlag: false })?.weg;
    if (weg !== 'uns' && weg !== 'lager') continue;
    if (eintrag?.status === 'geliefert') bereit.push({ p, eintrag });
    else if (weg === 'lager') bald.push({ p, eintrag });
    else wartend.push({ p, eintrag });
  }
  if (!bereit.length && !bald.length) return null;
  const komplett = !bald.length && !wartend.length;
  // Eigenleistung (Kettelservice o. ae.) geht mit der letzten Ware raus - wie "An Kunden raus" im Dialog.
  const eigen = komplett ? positionen.filter(p => p.eigenleistung && !['raus', 'erledigt'].includes(statusAlle[positionKey(a.id, p.lineItemId)]?.status)).map(p => p.lineItemId) : [];
  const seit = bereit.map(b => b.eintrag?.geliefertAm).filter(Boolean).sort()[0] || null;
  return { bereitePositionen: bereit.map(b => b.p), lineItemIds: [...bereit.map(b => b.p.lineItemId), ...eigen], bereit: bereit.length > 0, bald: !bereit.length, vollstaendig: komplett, wartetAufWare: [...bald, ...wartend].map(b => text(b.p.titel)).filter(Boolean), seit };
}

/** Kurztext fuer Telegram und Karte: "2 Rollen 4 m". */
export function kurzText(packs) {
  if (!packs.length) return '';
  const arten = new Set(packs.map(p => p.art));
  const art = arten.size === 1 ? [...arten][0] : 'Packstück';
  const mehr = packs.length === 1 ? art : { Rolle: 'Rollen', Paket: 'Pakete', Packstück: 'Packstücke' }[art];
  const l = packs.reduce((m, p) => Math.max(m, p.laengeCm || 0), 0);
  return `${packs.length} ${mehr}${l ? ` ${meterText(l)} m` : ''}`;
}

/**
 * Versandkandidaten mit stabiler Kurznummer. Schreibt nur dann, wenn neue Nummern vergeben wurden.
 * @param {object} p
 * @param {string}   p.privat
 * @param {object[]} p.auftraege   Auftraege des Bestellmodells (details, positionen)
 * @param {object}   p.statusAlle  auftragsstatus.json
 * @param {Function} [p.packFuer]  (position, auftrag) -> {laengeCm, breiteCm, hoeheCm, gewichtKg, quelle}
 * @param {object}   [p.tarif]     private Versandtarife (versandkosten/tarife.json) oder null
 */
export function versandKandidaten({ privat, jetzt = new Date(), auftraege = [], statusAlle = {}, packFuer = null, tarif = null, abholPlz = LADEN.plz, schreiben = true } = {}) {
  const zustand = leseZustand(privat);
  let konfig = null;
  try { konfig = lesePortale(privat); } catch { konfig = null; }
  const liste = [];
  for (const a of auftraege) {
    const s = bewerteAuftrag(a, statusAlle);
    if (!s) continue;
    const packs = packstuecke(a, s.bereitePositionen, { packFuer });
    const warenwert = s.bereitePositionen.reduce((sum, p) => sum + (Number(p.nettoGesamt) || (Number(p.preis?.betrag) || 0) * (Number(p.menge) || 1)), 0);
    const adresse = a.details?.lieferadresse || {};
    const empfehlung = s.bereit ? empfehleWeg({ adresse, packs, tarif, abholPlz, jetzt, warenwert, glsMax: konfig?.glsMax || GLS_MAX }) : { weg: null, grund: 'Ware ist noch nicht fertig zugeschnitten.', kurz: '', geschaetzt: true, kosten: null };
    const k = {
      orderId: a.id, bestellung: bestellNr(a), datum: a.datum || null, seit: s.seit, bereit: s.bereit, bald: s.bald, vollstaendig: s.vollstaendig,
      lineItemIds: s.lineItemIds, wartetAufWare: s.wartetAufWare, packstuecke: s.bereit ? packs : [], kurz: s.bereit ? kurzText(packs) : '',
      weg: empfehlung,
    };
    // Entwurf und "vorbereitet" gelten nur fuer den Stand, auf dem sie entstanden sind: andere Positionen (Teilversand,
    // Folgelieferung), andere Pakete oder ein neuer Abholtag machen aus dem alten Entwurf einen veralteten.
    // easyConnect (nur mit Schalter): Stand und Paketnummer kommen aus Shopify; was an dieser Bestellung schon gebucht ist, zaehlt nicht.
    if (konfig?.easyConnect && s.bereit && empfehlung.weg === 'GLS') {
      k.easyConnect = glsStandAusShopify(a.sendungen, { ohne: Object.values(statusAlle).filter(e => e?.orderId === a.id).map(e => e.sendungsnummer) });
    }
    k.basis = fingerabdruck([...s.lineItemIds].sort());
    k.stand = s.bereit && ['GEL', 'Spedition'].includes(empfehlung.weg) ? entwurfStand({ auftrag: a, kandidat: k, jetzt, konfig }) : null;
    const e = zustand.entwuerfe?.[a.id];
    k.entwurf = Boolean(e && k.stand && e.stand === k.stand);
    k.aelterEntwurf = Boolean(e && !k.entwurf);
    // Nur der Tag hat gewechselt (gleiche Positionen): kein neuer Entwurf von selbst, die Karte bietet ihn an.
    k.nurTagGeaendert = Boolean(k.aelterEntwurf && e.basis === k.basis);
    const v = zustand.vorbereitet?.[a.id];
    k.vorbereitet = Boolean(v && v.basis === k.basis && (v.art !== 'entwurf' || (k.stand && v.stand === k.stand)));
    liste.push(k);
  }
  let geaendert = false;
  for (const k of liste) {
    if (!zustand.nummern[k.orderId]) { zustand.nummern[k.orderId] = zustand.naechste++; geaendert = true; }
    k.nr = `V${zustand.nummern[k.orderId]}`;
  }
  if (geaendert && schreiben) aendereZustand(privat, (z) => {
    // Neu lesen: zwischen Lesen und Schreiben darf nichts verloren gehen (hier synchron, aber der Zustand ist geteilt).
    for (const k of liste) {
      if (!z.nummern[k.orderId]) z.nummern[k.orderId] = z.naechste++;
      k.nr = `V${z.nummern[k.orderId]}`;
    }
  }, { jetzt });
  return liste.sort((a, b) => Number(b.bereit) - Number(a.bereit) || String(a.seit || a.datum || '').localeCompare(String(b.seit || b.datum || '')) || a.nr.localeCompare(b.nr, 'de', { numeric: true }));
}

// ----- Unterlagen ----------------------------------------------------------------------------------------------------

const mass = p => [p.laengeCm, p.breiteCm, p.hoeheCm].map(v => (v ? de(v, 1) : '?')).join(' × ');

/**
 * GLS/DHL: alle Felder in der Reihenfolge des Portals zum Kopieren (Empfaenger, Anschrift, Telefon fuer das Avis,
 * E-Mail, Gewicht, Masse, Anzahl, Referenz). Was fehlt, steht als "FEHLT" im Text und in `fehlt`.
 */
export function kopierBlock({ auftrag, kandidat }) {
  const d = auftrag?.details || {};
  const l = d.lieferadresse || {};
  const telefon = [l.telefon, d.kunde?.telefon].find(v => !leer(v)) || '';
  const email = [d.kunde?.bestellEmail, d.kunde?.email].find(v => !leer(v)) || '';
  const packs = kandidat?.packstuecke || [];
  const felder = [
    ['Empfänger', text(l.name) || text(d.kunde?.name)],
    ['Straße und Hausnummer', leer(l.strasse) ? '' : text(l.strasse)],
    ['PLZ', leer(l.plz) ? '' : text(l.plz)],
    ['Ort', leer(l.ort) ? '' : text(l.ort)],
    ['Land', leer(l.land) ? 'Deutschland' : text(l.land)],
    ['Telefon (für Avis und Zusteller)', text(telefon)],
    ['E-Mail (Sendungsverfolgung)', text(email)],
  ];
  if (packs.length <= 1) {
    const p = packs[0] || {};
    felder.push(['Gewicht in kg', p.gewichtKg ? de(p.gewichtKg) : ''], ['Länge × Breite × Höhe in cm', p.laengeCm && p.breiteCm && p.hoeheCm ? mass(p) : '']);
  } else {
    packs.forEach((p, i) => felder.push([`Paket ${i + 1}: Gewicht in kg`, p.gewichtKg ? de(p.gewichtKg) : ''], [`Paket ${i + 1}: Länge × Breite × Höhe in cm`, p.laengeCm && p.breiteCm && p.hoeheCm ? mass(p) : '']));
  }
  felder.push(['Anzahl Pakete', String(Math.max(1, packs.length))], ['Referenz', kandidat?.bestellung || bestellNr(auftrag)], ['Inhalt', 'Bodenbelag / Teppich']);
  const fehlt = felder.filter(([, w]) => !w).map(([k]) => k);
  const zeilen = felder.map(([k, w]) => `${k}: ${w || 'FEHLT'}`);
  const hinweise = [];
  if (PACKSTATION.test(text(l.strasse))) hinweise.push('Packstation: Postnummer muss im Adressfeld stehen, sonst kommt das Paket zurück.');
  if (packs.some(p => p.fehlt?.length)) hinweise.push('Maße oder Gewicht fehlen: Rolle messen und das Gewicht aus den Herstellerangaben schätzen, bevor das Etikett gekauft wird.');
  if (packs.some(p => !p.gemessen)) hinweise.push('Maße und Gewicht sind aus Artikel- und Auftragsdaten abgeleitet, das Gewicht ist geschätzt (Hersteller + Pappkern + Folie, die Spedition wiegt nach): vor dem Etikett die Maße nachmessen.');
  if (packs.some(p => p.anzahlOffen)) hinweise.push('Die Zahl der Pakete stammt aus der Bestellmenge: beim Packen zählen und die Anzahl bestätigen.');
  return { titel: `${kandidat?.bestellung || ''} · ${kandidat?.weg?.weg || 'Paket'}`.trim(), felder: felder.map(([label, wert]) => ({ label, wert })), text: zeilen.join('\n'), fehlt, hinweise };
}

/** GEL/Spedition: fertiger Auftragstext. Nur Text - der Mensch prueft und sendet. */
export function speditionsText({ auftrag, kandidat, jetzt = new Date(), ladenTelefon = null }) {
  const d = auftrag?.details || {};
  const l = d.lieferadresse || {};
  const telefon = [l.telefon, d.kunde?.telefon].find(v => !leer(v)) || '';
  const packs = kandidat?.packstuecke || [];
  const weg = kandidat?.weg?.weg === 'GEL' ? 'GEL' : 'Spedition';
  const bestellung = kandidat?.bestellung || bestellNr(auftrag);
  const termin = tagDe(naechsterWerktag(jetzt));
  const zeilenPack = packs.length
    ? packs.map((p, i) => `  ${i + 1}. ${p.art}: ${p.laengeCm && p.breiteCm && p.hoeheCm ? `${mass(p)} cm` : 'Maße bitte vor Abholung ergänzen'}, ${p.gewichtKg ? `${de(p.gewichtKg)} kg` : 'Gewicht bitte ergänzen'}${p.gemessen ? '' : ' (noch nicht gemessen)'}`)
    : ['  (Packstücke bitte ergänzen)'];
  const anschrift = [text(l.name) || text(d.kunde?.name), leer(l.strasse) ? 'STRASSE FEHLT' : text(l.strasse), `${leer(l.plz) ? 'PLZ FEHLT' : text(l.plz)} ${leer(l.ort) ? 'ORT FEHLT' : text(l.ort)}`, leer(l.land) ? '' : (/^(de|deu|deutschland|germany)$/i.test(text(l.land)) ? '' : text(l.land))].filter(Boolean);
  const textKoerper = [
    'Guten Tag,', '',
    `bitte um Abholung und Zustellung einer Sendung (Referenz ${bestellung}).`, '',
    'Abholung:', `  ${LADEN.name}`, `  ${LADEN.strasse}`, `  ${LADEN.plz} ${LADEN.ort}`, ladenTelefon ? `  Telefon: ${ladenTelefon}` : null, `  Wunsch-Abholtermin: ${termin}`, '',
    'Empfänger:', ...anschrift.map(z => `  ${z}`), `  Telefon für Avis: ${telefon || 'FEHLT'}`, '',
    `Sendung: ${packs.length || 1} ${packs.length === 1 ? 'Packstück' : 'Packstücke'} Bodenbelag`, ...zeilenPack, '',
    'Bitte um Bestätigung des Abholtermins und die Sendungsnummer.', '',
    'Mit freundlichen Grüßen', LADEN.name,
  ].filter(z => z !== null).join('\n');
  const fehlt = [];
  if (!telefon) fehlt.push('Telefon für Avis');
  if (leer(l.strasse) || leer(l.plz) || leer(l.ort)) fehlt.push('Anschrift');
  if (packs.some(p => p.fehlt?.length)) fehlt.push('Maße/Gewicht');
  else if (packs.some(p => !p.gemessen)) fehlt.push('Maße/Gewicht nachmessen');
  if (packs.some(p => p.anzahlOffen)) fehlt.push('Anzahl der Pakete bestätigen');
  return { weg, betreff: `Speditionsauftrag ${bestellung} – Abholung Oranienburg`, text: textKoerper, fehlt };
}

const fingerabdruck = (...teile) => createHash('sha1').update(JSON.stringify(teile)).digest('hex').slice(0, 12);

/** Fingerabdruck des Speditionstextes (Betreff, Text samt Abholtag) - der Stand, auf dem ein Entwurf entstanden ist. */
function entwurfStand({ auftrag, kandidat, jetzt, konfig }) {
  const u = speditionsText({ auftrag, kandidat, jetzt, ladenTelefon: konfig?.ladenTelefon ?? null });
  // Mit den Positionen: gleicher Text nach einem Teilversand ist trotzdem eine andere Lieferung.
  return fingerabdruck(u.betreff, u.text, [...(kandidat.lineItemIds || [])].sort());
}

/**
 * Legt den Speditionstext als Gmail-Entwurf ab (IMAP APPEND in den Entwuerfe-Ordner, nie senden). Doppelt wird
 * nichts angelegt: gleicher Stand = gleicher Fingerabdruck. Fehlt die Auftragsmail in der privaten Konfiguration
 * (versandkosten/portale.json, "auftragsmail"), bleibt es beim Text.
 * @returns {Promise<{ok: boolean, schon?: boolean, grund?: string}>}
 */
export async function legeSpeditionsEntwurfAn({ privat, kandidat, auftrag, zugang, ablegen = entwurfAblegen, jetzt = new Date(), konfig = null }) {
  const k = konfig || lesePortale(privat);
  const u = speditionsText({ auftrag, kandidat, jetzt, ladenTelefon: k.ladenTelefon });
  const an = k.auftragsmail[u.weg] || k.auftragsmail.Spedition;
  if (!an) return { ok: false, grund: 'keine-adresse' };
  if (!zugang) return { ok: false, grund: 'kein-zugang' };
  // Zeitstempel (Abholtag) bleibt im Fingerabdruck: ein neuer Tag ist ein neuer Wunschtermin.
  const stand = entwurfStand({ auftrag, kandidat, jetzt, konfig: k });
  const basis = fingerabdruck([...(kandidat.lineItemIds || [])].sort());
  if (leseZustand(privat).entwuerfe?.[kandidat.orderId]?.stand === stand) return { ok: true, schon: true };
  const { daten } = baueNachricht({ von: { name: zugang.absenderName, adresse: zugang.absender }, an: [an], betreff: u.betreff, text: u.text, datum: jetzt });
  await ablegen(zugang, daten);
  aendereZustand(privat, (z) => { z.entwuerfe[kandidat.orderId] = { am: jetzt.toISOString(), weg: u.weg, stand, basis, fehlt: u.fehlt }; z.vorbereitet[kandidat.orderId] = { am: jetzt.toISOString(), art: 'entwurf', weg: u.weg, basis, stand }; }, { jetzt });
  return { ok: true };
}

const SPEDITIONSWEGE = ['GEL', 'Spedition'];
/** Auftragstext fuer die Spedition kopiert (nicht Portalfelder, nicht GLS/DHL). */
export const istTextKopie = v => v?.art === 'kopiert' && SPEDITIONSWEGE.includes(v.weg);
/**
 * Ist die Sendung vielleicht schon per Mail beauftragt? { art: 'entwurf'|'kopiert', am } oder null. Kopiert zaehlt wie ein
 * Entwurf: den Auftragstext kopiert man, um ihn zu verschicken. Dann legt der Dienst nichts im GEL-Portal an.
 */
export function mailauftragVon(zustand, orderId) {
  const e = zustand.entwuerfe?.[orderId];
  if (e) return { art: 'entwurf', am: e.am ?? null };
  // Vermerke von vor dem 24.12.2026 stehen nur unter `vorbereitet`.
  const v = zustand.vorbereitet?.[orderId];
  const k = zustand.textKopiert?.[orderId] || (istTextKopie(v) ? v : null);
  return k ? { art: 'kopiert', am: k.am ?? null } : null;
}
/** Ein Mensch bestaetigt, dass per Mail nichts beauftragt ist: Spuren weg, Vermerk mit Name und Zeit. false = nichts (mehr) da. */
export function hebeMailauftragAuf(privat, orderId, { wer, am, jetzt = new Date() }) {
  return aendereZustand(privat, (z) => {
    const m = mailauftragVon(z, orderId);
    if (!m || m.am !== (am ?? null)) return false;
    for (const feld of ['entwuerfe', 'textKopiert', 'vorbereitet']) delete z[feld][orderId];
    z.mailAufgehoben[orderId] = { am: jetzt.toISOString(), wer: String(wer), art: m.art };
    return true;
  }, { jetzt });
}

/**
 * Der Mensch hat die Unterlagen geholt oder den Entwurf geoeffnet: ab jetzt "wartet auf Nummer". `kopiert` mit Weg
 * GEL/Spedition ist der Auftragstext, `felder` sind die Portalfelder (kein Auftrag per Mail).
 */
export const VORBEREITET_ARTEN = ['kopiert', 'felder', 'entwurf'];
export function markiereVorbereitet(privat, orderId, art, weg, { jetzt = new Date(), kandidat = null } = {}) {
  if (!VORBEREITET_ARTEN.includes(art)) throw new Error('Unbekannte Art');
  // Ohne Stand der Karte (basis) gilt die Markierung nie: sie wuerde sonst auch fuer spaetere Teillieferungen stehen.
  aendereZustand(privat, (z) => {
    // Eine Mail-Spur, die nur unter `vorbereitet` steht, erst sichern: sonst loescht das Kopieren der Portalfelder die Sperre.
    const alt = z.vorbereitet[orderId];
    if (istTextKopie(alt)) z.textKopiert[orderId] ??= { am: alt.am ?? null, weg: alt.weg };
    z.vorbereitet[orderId] = { am: jetzt.toISOString(), art, weg: weg || null, basis: kandidat?.basis || null, stand: kandidat?.stand || null };
    if (istTextKopie({ art, weg })) z.textKopiert[orderId] = { am: jetzt.toISOString(), weg };
  }, { jetzt });
}

/**
 * Minutentakt des Dashboard-Dienstes: Schnappschuss fuer den Bericht schreiben und - bei GEL/Spedition mit
 * Auftragsmail - die Entwuerfe anlegen (hoechstens ENTWUERFE_JE_LAUF). Ein Fehler beim Entwurf bricht nichts ab.
 * @returns {Promise<{kandidaten: number, entwuerfe: number, fehler: string[]}>}
 */
/** Kandidaten mit `gel.sperre` (gelAuftragsweg in gel-portal.mjs) laufen ueber das GEL-Portal oder sind unklar: kein Auftrag per Mail-Entwurf. */
export async function bereiteVor({ privat, kandidaten, auftraege = [], zugangLesen = null, ablegen = entwurfAblegen, jetzt = new Date() }) {
  const ergebnis = { kandidaten: kandidaten.length, entwuerfe: 0, fehler: [] };
  const k = lesePortale(privat);
  const brauchtEntwurf = kandidaten.filter(c => c.bereit && ['GEL', 'Spedition'].includes(c.weg?.weg) && !c.entwurf && !c.nurTagGeaendert && !c.gel?.sperre && (k.auftragsmail[c.weg.weg] || k.auftragsmail.Spedition));
  let zugang = null;
  if (brauchtEntwurf.length && zugangLesen) { try { zugang = zugangLesen(); } catch (e) { ergebnis.fehler.push(`Postfach: ${String(e.message).split('\n')[0]}`); } }
  for (const c of brauchtEntwurf.slice(0, ENTWUERFE_JE_LAUF)) {
    if (!zugang) break;
    const auftrag = auftraege.find(a => a.id === c.orderId);
    try {
      // eslint-disable-next-line no-await-in-loop -- hoechstens drei, nacheinander.
      const r = await legeSpeditionsEntwurfAn({ privat, kandidat: c, auftrag, zugang, ablegen, jetzt, konfig: k });
      if (r.ok && !r.schon) { ergebnis.entwuerfe += 1; c.entwurf = true; c.vorbereitet = true; }
    } catch (e) { ergebnis.fehler.push(`Entwurf ${c.nr}: ${String(e.message).split('\n')[0]}`); }
  }
  // Schnappschuss ohne Namen und Adressen: nur, was der Bericht braucht.
  aendereZustand(privat, (z) => {
    z.schnappschussAm = jetzt.toISOString();
    z.kandidaten = kandidaten.map(c => ({ nr: c.nr, orderId: c.orderId, bestellung: c.bestellung, bereit: c.bereit, kurz: c.kurz, weg: c.weg?.weg || null, wegKurz: c.weg?.kurz || '', entwurf: Boolean(c.entwurf), vorbereitet: Boolean(c.vorbereitet), seit: c.seit, easyConnect: c.easyConnect?.stand || null, gel: c.gel?.kurz || null }));
  }, { jetzt });
  return ergebnis;
}

// ----- Telegram-Befehle -----------------------------------------------------------------------------------------------

const ZIEL = '(?:v\\s?(\\d{1,5})|#\\s?(\\d{3,8}))';
const BEFEHL = new RegExp(`^${ZIEL}\\s*[:,-]?\\s+(?:(gls|gel|dhl|dpd|hermes|ups|spedition|spedi|post)(?:\\s*[:#-]\\s*|\\s+)([a-z0-9][a-z0-9 -]{1,48})|(abgeholt|abholung|abgeholt\\s+worden))\\s*[.!]?$`, 'i');

const normNummer = s => String(s ?? '').replace(/[\s-]+/g, '').toUpperCase();

/**
 * "V3 GLS 12345678901", "#1271 GEL 1234", "V3 Spedition 777", "V3 abgeholt" -> strukturiert, sonst null.
 * Eine Sendungsnummer braucht 3 bis 40 Zeichen (Buchstaben/Ziffern); "V3 GLS" allein ist kein Befehl.
 * @returns {{ziel: {typ: 'v'|'bestellung', wert: string}, art: 'sendung'|'abgeholt', dienst: string|null, nummer: string|null}|null}
 */
export function erkenneVersandBefehl(eingabe) {
  const roh = String(eingabe ?? '').replace(/\s+/g, ' ').trim();
  if (!roh || roh.length > 120) return null;
  const m = roh.match(BEFEHL);
  if (!m) return null;
  const ziel = m[1] ? { typ: 'v', wert: `V${Number(m[1])}` } : { typ: 'bestellung', wert: `#${Number(m[2])}` };
  if (m[5]) return { ziel, art: 'abgeholt', dienst: null, nummer: null };
  const nummer = normNummer(m[4]);
  if (!/^[A-Z0-9]{3,40}$/.test(nummer) || /^(RAUS|ABGEHOLT|GLS|GEL|DHL|DPD|UPS|HERMES|SPEDITION|POST)$/.test(nummer)) return null;
  return { ziel, art: 'sendung', dienst: DIENST_ALIAS[m[3].toLowerCase()], nummer };
}

/** Mehrere Befehle in einer Nachricht (Zeilen oder Semikolon). */
export function erkenneVersandBefehle(eingabe) {
  return String(eingabe ?? '').split(/[\n;]+|,\s*(?=(?:v\s?\d|#\s?\d))/i).map(erkenneVersandBefehl).filter(Boolean);
}

const befehlsId = b => `b-${fingerabdruck(b.ziel.typ, b.ziel.wert.toLowerCase(), b.art, b.dienst, b.nummer)}`;

/**
 * Legt einen erkannten Befehl im Posteingang ab (versand-befehle.json, nur dieser Prozess schreibt dort).
 * Derselbe Befehl zweimal ergibt keinen zweiten Eintrag - die Nummer wird nie zweimal gebucht.
 * @returns {{neu: boolean, id: string}}
 */
export function merkeVersandBefehl(privat, befehl, { jetzt = new Date(), maxEintraege = 300 } = {}) {
  if (!befehl?.ziel || !['sendung', 'abgeholt'].includes(befehl.art)) throw new Error('Kein gültiger Versandbefehl');
  const datei = befehlePfad(privat);
  const alle = leseJson(datei, () => []);
  if (!Array.isArray(alle)) throw new Error('versand-befehle.json: Aufbau ungültig');
  let id = befehlsId(befehl);
  if (befehl.art === 'abgeholt') {
    // "V3 abgeholt" hat keine Nummer: bei Teilversand kommt derselbe Text fuer die naechste Lieferung wieder. Doppelt ist
    // nur ein gleicher Eintrag, der noch nicht abgearbeitet ist (oder, wenn der Zustand nicht lesbar ist, einer der
    // letzten 10 Minuten). Sonst eigene ID - eine spaete Wiederholung endet beim Abarbeiten in "nichts bereit".
    let erledigt = null;
    try { erledigt = leseZustand(privat).befehle || {}; } catch { erledigt = null; }
    const gleich = alle.find(e => e?.art === 'abgeholt' && e.ziel?.typ === befehl.ziel.typ && String(e.ziel?.wert || '').toLowerCase() === befehl.ziel.wert.toLowerCase()
      && (erledigt ? !erledigt[e.id] : jetzt.getTime() - Date.parse(e.eingang) < 10 * 60_000));
    if (gleich) return { neu: false, id: gleich.id };
    id = `b-${fingerabdruck(befehl.ziel.typ, befehl.ziel.wert.toLowerCase(), befehl.art, jetzt.toISOString())}`;
  }
  if (alle.some(e => e.id === id)) return { neu: false, id };
  alle.push({ id, ziel: befehl.ziel, art: befehl.art, dienst: befehl.dienst || null, nummer: befehl.nummer || null, eingang: jetzt.toISOString() });
  schreibeJson(datei, alle.slice(-maxEintraege));
  return { neu: true, id };
}

/** Kurze Bestaetigung fuer Telegram nach dem Ablegen (noch nicht gebucht). */
export const befehlQuittung = (befehl, neu) => (neu
  ? `${befehl.ziel.wert}: ${befehl.art === 'abgeholt' ? 'abgeholt' : `${befehl.dienst} ${befehl.nummer}`} angenommen – wird in der nächsten Minute gebucht.`
  : `${befehl.ziel.wert}: ${befehl.art === 'abgeholt' ? 'abgeholt' : `${befehl.dienst} ${befehl.nummer}`} war schon angenommen – nichts doppelt gebucht.`);

// ----- Befehle abarbeiten (Dashboard-Dienst) -----------------------------------------------------------------------------

const endeNummer = n => (n && n.length > 4 ? `…${n.slice(-4)}` : n || '');

/**
 * Holt neue Befehle aus versand-befehle.json und bucht sie ueber `buche` (im Dashboard: auftragsSchrittSetzen mit
 * Schritt "raus", Sendungsnummer und Versandmail - derselbe Weg wie der Dialog "An Kunden raus").
 *
 * Sicherheit gegen Doppelbuchung, in dieser Reihenfolge:
 *   1. Journal: ein Befehl wird hoechstens einmal angefasst. Der Eintrag "laeuft" wird VOR dem Buchen geschrieben -
 *      stuerzt der Dienst mitten drin ab, bleibt er "laeuft" und wird als unklar gemeldet, nie wiederholt.
 *   2. Gleiche Sendungsnummer schon an der Bestellung (auch aus einem anderen Befehl): nicht noch einmal.
 *   3. Nur bereite Positionen werden gebucht (Teilversand); schon gebuchte kommen nicht mehr vor.
 *   4. `buche` meldet "gebucht"/"bereits", "unklar" oder etwas anderes: unklar und alles Uebrige wird NIE
 *      automatisch wiederholt - der Mensch sieht es im Bericht und nutzt "In Shopify nachbuchen" im Control Center.
 * @param {Function} p.buche  async ({orderId, lineItemIds, dienst, nummer, abgeholt, notiz}) -> {shopify: {status, meldung}}; wirft bei Ablehnung
 * @returns {Promise<{ergebnisse: {id, nr, bestellung, status, text}[]}>}
 */
export async function verarbeiteBefehle({ privat, jetzt = new Date(), auftraege = [], statusAlle = {}, buche }) {
  const eingang = leseJson(befehlePfad(privat), () => []);
  if (!Array.isArray(eingang)) throw new Error('versand-befehle.json: Aufbau ungültig');
  const ergebnisse = [];
  // statusAlle ist der Stand vor dem Takt. Was ein Befehl in diesem Takt gebucht hat, gilt fuer die folgenden als "raus" -
  // sonst bucht ein zweiter Befehl derselben Bestellung ins Leere und meldet "in Shopify nicht gebucht".
  const stat = { ...statusAlle };
  const protokolliere = (b, nr, bestellung, status, textZeile, extra = {}) => {
    aendereZustand(privat, (z) => {
      z.befehle[b.id] = { ...(z.befehle[b.id] || {}), status, am: jetzt.toISOString(), nr: nr || null, bestellung: bestellung || null, dienst: b.dienst, nummer: b.nummer, text: textZeile, ...extra };
      if (['gebucht', 'bereits'].includes(status)) {
        z.gebucht = [...(z.gebucht || []), { nr, bestellung, dienst: b.dienst, nummerEnde: endeNummer(b.nummer), am: jetzt.toISOString(), teilweise: Boolean(extra.teilweise), abgeholt: b.art === 'abgeholt' }].slice(-100);
      }
    }, { jetzt });
    ergebnisse.push({ id: b.id, nr, bestellung, status, text: textZeile });
  };
  // Rest eines Absturzes: "laeuft" steht nur zwischen Merken und Ergebnis. Ein neuer Lauf (je Prozess nur einer) findet
  // so einen Eintrag nur nach einem Abbruch mittendrin - ob Shopify gebucht hat, weiss niemand: melden, nie wiederholen.
  for (const [id, e] of Object.entries(leseZustand(privat).befehle)) {
    if (e?.status !== 'laeuft') continue;
    const kopfAlt = [e.nr, e.bestellung].filter(Boolean).join(' · ') || id;
    const textAlt = `${kopfAlt}: Der Dienst wurde während der Buchung beendet – ob Shopify den Versand gebucht hat, ist unklar. Bitte in Shopify nachsehen, nicht noch einmal senden.`;
    aendereZustand(privat, (z) => { z.befehle[id] = { ...z.befehle[id], status: 'unklar', am: jetzt.toISOString(), text: textAlt, grund: 'abgebrochen' }; }, { jetzt });
    ergebnisse.push({ id, nr: e.nr || null, bestellung: e.bestellung || null, status: 'unklar', text: textAlt });
  }
  for (const b of eingang) {
    if (leseZustand(privat).befehle[b.id]) continue;
    const z0 = leseZustand(privat);
    const orderId = b.ziel.typ === 'v'
      ? Object.entries(z0.nummern).find(([, n]) => `V${n}` === b.ziel.wert)?.[0]
      : auftraege.find(a => bestellNr(a) === b.ziel.wert)?.id;
    const auftrag = auftraege.find(a => a.id === orderId);
    const nr = orderId && z0.nummern[orderId] ? `V${z0.nummern[orderId]}` : (b.ziel.typ === 'v' ? b.ziel.wert : null);
    const bestellung = auftrag ? bestellNr(auftrag) : (b.ziel.typ === 'bestellung' ? b.ziel.wert : null);
    const kopf = `${nr || b.ziel.wert}${bestellung && bestellung !== b.ziel.wert ? ` · ${bestellung}` : ''}`;
    if (!auftrag) { protokolliere(b, nr, bestellung, 'fehler', `${kopf}: Bestellung nicht gefunden – nichts gebucht.`, { grund: 'unbekannt' }); continue; }
    const stand = bewerteAuftrag(auftrag, stat);
    if (!stand?.bereit) { protokolliere(b, nr, bestellung, 'fehler', `${kopf}: keine Position ist versandbereit (schon raus, nicht angekommen oder kein Versand von uns) – nichts gebucht.`, { grund: 'nichts-bereit' }); continue; }
    const norm = normNummer(b.nummer);
    const schonDa = norm && Object.values(stat).some(e => e?.orderId === auftrag.id && normNummer(e.sendungsnummer) === norm);
    if (schonDa) { protokolliere(b, nr, bestellung, 'doppelt', `${kopf}: ${b.dienst} ${endeNummer(b.nummer)} steht schon an dieser Bestellung – nichts doppelt gebucht.`, { grund: 'nummer-schon-da' }); continue; }
    // Erst merken, dann buchen: ein Absturz dazwischen darf nie zu einer zweiten Buchung fuehren.
    aendereZustand(privat, (z) => { z.befehle[b.id] = { status: 'laeuft', am: jetzt.toISOString(), nr, bestellung }; }, { jetzt });
    try {
      // eslint-disable-next-line no-await-in-loop -- Befehle nacheinander: dieselbe Bestellung nie gleichzeitig.
      const r = await buche({ orderId: auftrag.id, lineItemIds: stand.lineItemIds, dienst: b.dienst, nummer: b.nummer, abgeholt: b.art === 'abgeholt', notiz: b.art === 'abgeholt' ? 'Abgeholt (Telegram)' : `Versand per Telegram gemeldet: ${b.dienst} ${endeNummer(b.nummer)}` });
      for (const li of stand.lineItemIds) {
        const key = positionKey(auftrag.id, li);
        stat[key] = { ...stat[key], orderId: auftrag.id, lineItemId: li, status: 'raus', ...(b.nummer ? { sendungsnummer: b.nummer } : {}) };
      }
      const s = r?.shopify?.status;
      const teilweise = !stand.vollstaendig;
      const was = b.art === 'abgeholt' ? 'abgeholt' : `${b.dienst} ${endeNummer(b.nummer)}`;
      if (['gebucht', 'bereits'].includes(s)) protokolliere(b, nr, bestellung, s, `${kopf}: ${was} in Shopify gebucht${b.art === 'abgeholt' ? ' (ohne Kundenmail)' : ', Shopify schickt dem Kunden die Versandmail'}${teilweise ? ' – Teilversand, Rest folgt' : ''}.`, { teilweise });
      else if (s === 'unklar') protokolliere(b, nr, bestellung, 'unklar', `${kopf}: ob Shopify den Versand gebucht hat, ist unklar – bitte in Shopify nachsehen, nicht noch einmal senden.`, { grund: 'unklar' });
      else protokolliere(b, nr, bestellung, 'nachzuholen', `${kopf}: in Shopify nicht gebucht (${String(r?.shopify?.meldung || s || 'keine Antwort').slice(0, 120)}). Im Control Center „In Shopify nachbuchen“ drücken.`, { grund: r?.shopify?.grund || s || null });
    } catch (e) {
      // Abgelehnt, bevor etwas geschrieben wurde (z. B. Nummer haengt an anderer Bestellung): nie wiederholen.
      protokolliere(b, nr, bestellung, 'fehler', `${kopf}: nicht gebucht – ${String(e?.message || e).split('\n')[0].slice(0, 160)}`, { grund: 'abgelehnt' });
    }
  }
  return { ergebnisse };
}

/** Rueckmeldung an Telegram nach dem Abarbeiten; leer, wenn nichts passiert ist. */
export const befehlRueckmeldung = ergebnisse => (ergebnisse.length ? `Versand:\n${ergebnisse.map(e => `${['gebucht', 'bereits', 'doppelt'].includes(e.status) ? '✓' : '✗'} ${e.text}`).join('\n')}` : '');

// ----- Bericht --------------------------------------------------------------------------------------------------------------

/** Eine Telegram-Zeile ohne Namen und Adressen: "V3 · #1271 · 2 Rollen 4 m · Vorschlag GEL (Länge 400 cm) · Entwurf liegt bereit". */
export function versandZeile(k) {
  const vorschlag = k.weg ? `Vorschlag ${k.weg}${k.wegKurz ? ` (${k.wegKurz})` : ''}` : 'Maße fehlen';
  const ec = { offen: 'Label in easyConnect erstellen', label: 'Label erstellt, noch nicht übergeben', unterwegs: 'GLS hat das Paket – als verschickt eintragen', zugestellt: 'laut GLS zugestellt – als verschickt eintragen' }[k.easyConnect] || null;
  return [k.nr, k.bestellung, k.kurz, vorschlag, k.entwurf ? 'Entwurf liegt bereit' : null, k.gel || null, ec].filter(Boolean).join(' · ');
}

/**
 * Fuer das Sekretaer-Buendel: heute zu versenden, wartet auf Nummer (Unterlagen geholt oder Entwurf da), gebucht.
 * Liest nur die Dateien; der Schnappschuss stammt vom Dashboard-Dienst. Ist er aelter als SCHNAPPSCHUSS_MAX_MIN,
 * bleiben die Listen leer und `veraltet` ist true - eine geratene Liste waere schlimmer als keine.
 */
export function versandFuerBericht(privat, jetzt = new Date()) {
  let z;
  try { z = leseZustand(privat); } catch { return { heute: [], wartet: [], gebucht: [], veraltet: false, fehler: true }; }
  const alter = z.schnappschussAm ? (jetzt.getTime() - Date.parse(z.schnappschussAm)) / 60000 : Infinity;
  const veraltet = !(alter <= SCHNAPPSCHUSS_MAX_MIN);
  const bereit = veraltet ? [] : (z.kandidaten || []).filter(k => k.bereit);
  const zeile = k => ({ nr: k.nr, bestellung: k.bestellung, zeile: versandZeile(k) });
  const grenze = jetzt.getTime() - GEBUCHT_STUNDEN * 3600_000;
  const gebucht = (z.gebucht || []).filter(g => Date.parse(g.am) >= grenze).map(g => ({
    nr: g.nr, bestellung: g.bestellung, zeile: [g.nr, g.bestellung, g.abgeholt ? 'abgeholt' : `${g.dienst} ${g.nummerEnde}`, g.teilweise ? 'Teilversand' : null, 'in Shopify gebucht'].filter(Boolean).join(' · '),
  }));
  // Buchungen, die nicht sauber durchliefen (unklar nach Absturz oder Shopify-Antwort, nachzuholen): bleiben im Bericht, bis der Mensch sie klaert.
  const probleme = Object.values(z.befehle || {}).filter(e => ['unklar', 'nachzuholen'].includes(e?.status) && Date.parse(e.am) >= grenze)
    .map(e => ({ nr: e.nr || null, bestellung: e.bestellung || null, status: e.status, zeile: [e.nr, e.bestellung, e.status === 'unklar' ? 'Buchung unklar – in Shopify nachsehen, nicht noch einmal senden' : 'in Shopify nicht gebucht – „In Shopify nachbuchen“'].filter(Boolean).join(' · ') }));
  return { heute: bereit.filter(k => !k.vorbereitet).map(zeile), wartet: bereit.filter(k => k.vorbereitet).map(zeile), gebucht, probleme, veraltet, fehler: false };
}

/** Textzeilen fuer das Buendel; leer, wenn nichts zu melden ist. */
export function formatiereVersandBericht(b) {
  if (!b || (!b.heute.length && !b.wartet.length && !b.gebucht.length && !(b.probleme || []).length)) return [];
  const zeilen = ['Versand:'];
  if ((b.probleme || []).length) zeilen.push('Prüfen:', ...b.probleme.map(e => e.zeile));
  if (b.heute.length) zeilen.push('Heute versenden:', ...b.heute.map(e => e.zeile));
  if (b.wartet.length) zeilen.push('Wartet auf Sendungsnummer:', ...b.wartet.map(e => e.zeile));
  if (b.gebucht.length) zeilen.push('Gebucht:', ...b.gebucht.map(e => e.zeile));
  if (b.heute.length || b.wartet.length) zeilen.push('Nummer zurück: „V3 GLS 12345678901“, „V3 Spedition 777“ oder „V3 abgeholt“.');
  return zeilen;
}
