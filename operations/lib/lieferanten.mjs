/**
 * Lieferanten: Stammdaten, Uebersicht je Lieferant und fertige Bestellmails.
 *
 * Bisher war der Lieferant nur ein Gruppierungsmerkmal (Kuerzel A-D aus
 * bestelluebersicht.mjs). Dieses Modul legt Stammdaten daneben - Bestellweg,
 * Ansprechperson, Kundennummer - und baut daraus die Bestellung, die der
 * Mitarbeiter nur noch abschicken muss.
 *
 * Grenzen:
 * - Die Stammdaten liegen ausschliesslich privat unter
 *   $TP_PRIVAT_DIR/lieferanten/stammdaten.json. Im Repository steht nur
 *   lieferanten.beispiel.json mit Pseudonymen (AGENTS.md Punkt 8).
 * - Es wird NICHTS versendet (D8). bestellmail() liefert Text und einen
 *   mailto:-Link; abschicken tut ein Mensch im eigenen Mailprogramm.
 * - Nichts wird geraten. Positionen ohne Artikelnummer, Menge oder
 *   Lieferanschrift landen in `fehlt`, nie stillschweigend in der Mail.
 * - Keine Preise: die Antworten werden Feld fuer Feld aufgebaut, das
 *   Positionsobjekt der Bestelluebersicht (mit `preis` und dem ganzen
 *   `einkauf`-Block) wird nie durchgereicht. Aus den Stammdaten kommen nur
 *   die hier bekannten Felder zurueck - traegt jemand dort Konditionen ein,
 *   verlassen sie den Rechner nicht ueber diese Endpunkte.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { UNGEKLAERT, formatDe } from './umrechnung.mjs';
import { ROUTE } from './route.mjs';
import { istLagerware } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { direktFrist } from '../../docs/ai-dashboard/lib/musterweg.mjs';
import { positionKey, filterGruppe } from './auftragsstatus.mjs';
import { musterOhneLieferant, HERKUNFT } from './musterherkunft.mjs';
import { KETTEL_PUFFER_CM, kettelZuschnitt, wirdGekettelt, volleBreiteZuschnitt, gemeinsamerZuschnitt, ohneRaummass, rolleAusPosition, OHNE_RAUMMASS_PUFFER_CM } from './kettelpuffer.mjs';
import { WARTESCHWELLEN } from '../../docs/ai-dashboard/lib/ampel.mjs';
import { bestellmassAusZuschnitt } from '../../docs/ai-dashboard/lib/kettel-masspruefung.mjs';

export { KETTEL_PUFFER_CM, kettelZuschnitt };

export const BESTELLWEGE = Object.freeze(['portal', 'mail', 'telefon']);
export const MUSTER_LIEFERUNG = Object.freeze(['kunde', 'laden']);
// Ware kann zusaetzlich an unseren Kettelservice gehen (Inhaber 2026-10-19): Zuschnitt
// ungekettelt dorthin, wir ketteln dort guenstiger und liefern selbst bzw. verschicken von dort.
export const WARE_LIEFERUNG = Object.freeze(['kunde', 'laden', 'kettler']);
/** PLZ-Bereiche, in die wir selbst liefern koennen: Berlin (10-14) und unser Umland (16). */
export const KETTLER_NAH_PLZ = /^1[0-46]/;

/**
 * Wartezeit-Schwellen: ab 7 Tagen beim Lieferanten nachhaken, ab 14 Tagen ist
 * es ein Problem. Die Werte stehen einmal in docs/ai-dashboard/lib/ampel.mjs
 * (WARTESCHWELLEN) und gelten im Browser und hier gleich.
 */
export const WARTE_NACHHAKEN_TAGE = WARTESCHWELLEN.nachhakenTage;
export const WARTE_PROBLEM_TAGE = WARTESCHWELLEN.problemTage;

/**
 * Obergrenze fuer den ganzen mailto:-Link. Es gibt keine genormte Grenze;
 * Outlook unter Windows und einige Browser schneiden um 2000 Zeichen ab. Ist
 * der Link laenger, traegt er nur Empfaenger und Betreff - der Text wird dann
 * kopiert statt uebergeben, damit keine halbe Bestellung im Mailfenster steht.
 */
export const MAILTO_MAX = 1800;

const NICHT_HINTERLEGT = null;

function defaultPrivatDir() {
  return process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

export function stammdatenPfad(privatDir) {
  return path.join(privatDir || defaultPrivatDir(), 'lieferanten', 'stammdaten.json');
}

// ---------------------------------------------------------------- Pruefung

const MAIL_RE = /^[^\s@<>,;:?&"'%]+@[^\s@<>,;:?&"'%]+\.[a-z]{2,}$/i;
const TELEFON_RE = /^[+0-9][0-9 ()/-]{2,39}$/;
const KENNUNG_RE = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;

function istObjekt(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Kennung so, wie bestelluebersicht.mjs (kuerzelAus) sie fuehrt: Grossbuchstaben. */
export function kennung(wert) {
  return String(wert ?? '').trim().toUpperCase();
}

function pruefer(fehler, ort) {
  const melde = (feld, text) => { fehler.push(`${ort}.${feld}: ${text}`); return NICHT_HINTERLEGT; };
  const text = (roh, feld, max = 300) => {
    if (roh === undefined || roh === null) return NICHT_HINTERLEGT;
    if (typeof roh !== 'string' && typeof roh !== 'number') return melde(feld, 'muss Text sein');
    const s = String(roh).trim();
    if (!s) return NICHT_HINTERLEGT;
    return s.length > max ? s.slice(0, max) : s;
  };
  return {
    text,
    auswahl(roh, feld, erlaubt) {
      const s = text(roh, feld);
      if (s === null) return null;
      return erlaubt.includes(s.toLowerCase()) ? s.toLowerCase() : melde(feld, `"${s}" ist nicht erlaubt (${erlaubt.join(' | ')})`);
    },
    mail(roh, feld) {
      const s = text(roh, feld);
      if (s === null) return null;
      return MAIL_RE.test(s) ? s : melde(feld, 'keine gueltige Mailadresse');
    },
    telefon(roh, feld) {
      const s = text(roh, feld);
      if (s === null) return null;
      return TELEFON_RE.test(s) ? s : melde(feld, 'keine gueltige Telefonnummer');
    },
    url(roh, feld) {
      const s = text(roh, feld, 500);
      if (s === null) return null;
      try {
        const u = new URL(s);
        if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
      } catch { /* faellt unten durch */ }
      return melde(feld, 'keine gueltige http(s)-Adresse');
    },
    werktage(roh, feld) {
      if (roh === undefined || roh === null || roh === '') return null;
      const n = Number(roh);
      return Number.isInteger(n) && n >= 1 && n <= 365 ? n : melde(feld, 'muss eine ganze Zahl von 1 bis 365 sein');
    },
    dienstleister(roh, feld) {
      if (roh === undefined || roh === null) return [];
      if (!Array.isArray(roh)) { melde(feld, 'muss eine Liste sein'); return []; }
      const ok = [];
      for (const e of roh.slice(0, 5)) {
        const domain = this.domains([istObjekt(e) ? e.domain : null], `${feld}.domain`)[0];
        const kennzeichen = [...new Set((istObjekt(e) && Array.isArray(e.kennzeichen) ? e.kennzeichen : []).map(k => String(k ?? '').trim()).filter(k => k.length >= 3 && k.length <= 60))].slice(0, 10);
        if (domain && kennzeichen.length) ok.push({ domain, kennzeichen });
        else melde(feld, 'braucht domain und mindestens ein Kennzeichen (3 bis 60 Zeichen) - die Domain allein wuerde jede Firma des Dienstleisters zulassen');
      }
      return ok;
    },
    domains(roh, feld) {
      if (roh === undefined || roh === null) return [];
      if (!Array.isArray(roh)) { melde(feld, 'muss eine Liste sein'); return []; }
      const ok = [];
      for (const d of roh.slice(0, 10)) {
        const s = String(d ?? '').trim().toLowerCase().replace(/^@/, '');
        if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s)) ok.push(s); else melde(feld, `"${String(d).slice(0, 60)}" ist keine Domain`);
      }
      return [...new Set(ok)];
    },
    jaNein(roh, feld) {
      if (roh === undefined || roh === null || roh === '') return null;
      return roh === true || roh === false ? roh : melde(feld, 'muss true, false oder leer sein');
    },
    objekt(roh, feld) {
      if (roh === undefined || roh === null) return {};
      if (!istObjekt(roh)) { melde(feld, 'muss ein Objekt sein'); return {}; }
      return roh;
    },
  };
}

function anschrift(roh, p, feld) {
  const a = p.objekt(roh, feld);
  const o = {
    name: p.text(a.name, `${feld}.name`),
    strasse: p.text(a.strasse, `${feld}.strasse`),
    plz: p.text(a.plz, `${feld}.plz`, 12),
    ort: p.text(a.ort, `${feld}.ort`),
    land: p.text(a.land, `${feld}.land`),
  };
  return o.strasse && o.plz && o.ort ? o : null;
}

/** Text fuer eine Zeile der Mail und den Betreff: Zeilenumbrueche und Mehrfach-Leerzeichen werden ein Leerzeichen. */
const einzeilig = s => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() || NICHT_HINTERLEGT : s);

function pruefeLieferant(id, roh, fehler) {
  const p = pruefer(fehler, `lieferanten.${id}`);
  const w = p.objekt(roh.ware, 'ware');
  const m = p.objekt(roh.muster, 'muster');
  const ml = p.objekt(roh.mail, 'mail');
  const v = p.objekt(roh.vertreter, 'vertreter');
  const l = {
    id,
    anzeigename: p.text(roh.anzeigename, 'anzeigename'),
    kundennummer: p.text(roh.kundennummer, 'kundennummer', 60),
    ware: {
      weg: p.auswahl(w.weg, 'ware.weg', BESTELLWEGE),
      portalUrl: p.url(w.portalUrl, 'ware.portalUrl'),
      mail: p.mail(w.mail, 'ware.mail'),
      telefon: p.telefon(w.telefon, 'ware.telefon'),
      // Ohne Eintrag geht Ware direkt an die Kunden (Inhaber 2026-10-14); "laden" nur als Ausnahme.
      lieferung: p.auswahl(w.lieferung, 'ware.lieferung', MUSTER_LIEFERUNG),
      // Wie muster.nachBezeichnung: die Warenmail nennt die Bezeichnung des Herstellers.
      nachBezeichnung: w.nachBezeichnung === true,
      // Der Lieferant kettelt auch selbst: wer kettelt, wird dann je Teppich entschieden.
      kettelnMoeglich: w.kettelnMoeglich === true,
      // Grosshaendler mit oft utopischer UVP: die Warenmail bittet um Fakturasperre, bis der Aussendienst unsere Preise hinterlegt hat.
      fakturasperre: w.fakturasperre === true,
      // Kettler-Weg mit Abholung (Inhaber 05.12.2026): Hat der Lieferant ein Lager in unserer Naehe, liefert er die
      // Ware fuer unseren Kettler nicht mehr dorthin. Er stellt sie hier bereit, wir holen selbst ab und bringen
      // sie zum Kettler - das spart Fracht und Mindermenge. Der Text steht so in der Bestellmail und im Betreff
      // ("Niederlassung Musterstadt"). Leer: wie bisher Lieferung an die Anschrift des Kettlers.
      kettlerAbholort: einzeilig(p.text(w.kettlerAbholort, 'ware.kettlerAbholort', 80)),
      // Kollektionen ohne Raummass (Inhaber 06.12.2026): Teilstrings von Kollektion bzw. Grosshandelsname. Fuer den
      // Kettler wird dort die volle Rollenbreite bestellt, die Laenge mit ohneRaummassPufferCm (Standard 3 cm;
      // leer/null heisst Standard, nie 0).
      ohneRaummass: Array.isArray(w.ohneRaummass) ? w.ohneRaummass.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 60)).slice(0, 30) : [],
      ohneRaummassPufferCm: (typeof w.ohneRaummassPufferCm === 'number' || (typeof w.ohneRaummassPufferCm === 'string' && w.ohneRaummassPufferCm.trim() !== ''))
        && Number.isFinite(Number(w.ohneRaummassPufferCm)) && Number(w.ohneRaummassPufferCm) >= 0 && Number(w.ohneRaummassPufferCm) <= 30
        ? Number(w.ohneRaummassPufferCm) : OHNE_RAUMMASS_PUFFER_CM,
    },
    muster: {
      weg: p.auswahl(m.weg, 'muster.weg', BESTELLWEGE),
      ansprechperson: p.text(m.ansprechperson, 'muster.ansprechperson', 120),
      mail: p.mail(m.mail, 'muster.mail'),
      telefon: p.telefon(m.telefon, 'muster.telefon'),
      portalUrl: p.url(m.portalUrl, 'muster.portalUrl'),
      lieferung: p.auswahl(m.lieferung, 'muster.lieferung', MUSTER_LIEFERUNG),
      // Hersteller, die unsere Artikelnummer nicht kennen (sie ist dort unsere eigene SKU):
      // die Mustermail nennt ihre Bezeichnung aus einkauf.farbname (Qualitaet + Farbnummer).
      nachBezeichnung: m.nachBezeichnung === true,
    },
    // Absenderdomains im Postfach, falls ABs und Lieferscheine von anderen Adressen kommen als
    // die Bestellungen hingehen (Lieferantenbelege, docs/ai-dashboard/lib/lieferbelege.mjs).
    postfachDomains: p.domains(roh.postfachDomains, 'postfachDomains'),
    // Dienstleister, die Rechnungen im Namen vieler Firmen verschicken (Rechnungsportal): [{ domain, kennzeichen }].
    // Eine Mail zaehlt nur, wenn Absenderdomain UND ein Kennzeichen (Kundennummer, Markenname) passen; die Domain
    // wird nie als Lieferantendomain gelernt. Ohne Kennzeichen ist der Eintrag ungueltig.
    postfachDienstleister: p.dienstleister(roh.postfachDienstleister, 'postfachDienstleister'),
    lieferzeitWerktage: p.werktage(roh.lieferzeitWerktage, 'lieferzeitWerktage'),
    // Schickt der Lieferant seine Rechnung am Versandtag? true: eine sicher zugeordnete Rechnung zeigt an der
    // Position "vermutlich versendet" (docs/ai-dashboard/lib/belegvermerke.mjs); false (Grosshaendler): die
    // Rechnung ist reine Buchhaltung; leer: nicht geprueft, kein Hinweis. Je Lieferant einzeln vom Team
    // bestaetigt (04.12.2026) - Erfahrung, kein Beleg; `npm run -s belege -- messung` misst nach.
    rechnungAmVersandtag: p.jaNein(roh.rechnungAmVersandtag, 'rechnungAmVersandtag'),
    // Zaehlt die Avisierung an den Kunden ("wird Ihnen angeliefert") als Versand? Nur true schaltet das stille
    // Abhaken darueber ein (Benutzer 04.12.2026); leer oder false: Avisierung ist nur eine Ankuendigung.
    avisIstVersand: p.jaNein(roh.avisIstVersand, 'avisIstVersand'),
    mindestmenge: p.text(roh.mindestmenge, 'mindestmenge', 500),
    hinweise: p.text(roh.hinweise, 'hinweise', 2000),
    mail: {
      anrede: p.text(ml.anrede, 'mail.anrede', 200),
      gruss: p.text(ml.gruss, 'mail.gruss', 400),
      duzen: ml.duzen === true,
    },
    // Aussendienst: an ihn geht die Bitte um einen Preis, wenn der Einkauf ueber dem Verkauf liegt
    // (docs/ai-dashboard/lib/einkauf-ueber-verkauf.mjs). Freiwillig - ohne ihn gibt es den Text nur zum Kopieren.
    vertreter: { name: p.text(v.name, 'vertreter.name', 120), mail: p.mail(v.mail, 'vertreter.mail'), duzen: v.duzen === true },
  };
  // Die Kostenrechnung nimmt mit kosten.abholungZumKettler schon Abholung an (operations/lib/bestellwarnung.mjs).
  // Ohne Abholort bittet die Bestellmail aber weiter um Lieferung an den Kettler - das faellt hier auf.
  if (istObjekt(roh.kosten) && roh.kosten.abholungZumKettler === true && !l.ware.kettlerAbholort) {
    fehler.push(`lieferanten.${id}.ware.kettlerAbholort: fehlt, obwohl kosten.abholungZumKettler gesetzt ist – die Bestellmail bittet deshalb weiter um Lieferung an den Kettler`);
  }
  l.fehlend = fehlendeAngaben(l);
  l.hinterlegt = istHinterlegt(l);
  l.name = l.anzeigename ?? anzeigeName(id);
  return l;
}

const KONTAKT_JE_WEG = { portal: 'portalUrl', mail: 'mail', telefon: 'telefon' };

/** Was der Inhaber noch eintragen muss, damit Bestellen ohne Nachschlagen geht. */
function fehlendeAngaben(l) {
  const f = [];
  if (!l.anzeigename) f.push('anzeigename');
  if (!l.kundennummer) f.push('kundennummer');
  for (const art of ['ware', 'muster']) {
    const weg = l[art].weg;
    if (!weg) { f.push(`${art}.weg`); continue; }
    const kontakt = KONTAKT_JE_WEG[weg];
    if (!l[art][kontakt]) f.push(`${art}.${kontakt}`);
  }
  if (!l.muster.lieferung) f.push('muster.lieferung');
  if (!l.lieferzeitWerktage) f.push('lieferzeitWerktage');
  return f;
}

function istHinterlegt(l) {
  return !!(l.anzeigename || l.kundennummer || l.ware.weg || l.muster.weg || l.ware.mail || l.muster.mail
    || l.ware.portalUrl || l.ware.telefon || l.muster.telefon || l.muster.portalUrl || l.lieferzeitWerktage);
}

export function anzeigeName(id) {
  return id === UNGEKLAERT ? 'Lieferant nicht zugeordnet' : `Lieferant ${id}`;
}

/** Leerer Datensatz fuer einen Lieferanten ohne Stammdaten - alles "nicht hinterlegt". */
export function leererLieferant(id) {
  return pruefeLieferant(id, {}, []);
}

/**
 * Prueft den Inhalt der Stammdatendatei. Wirft nie: ungueltige Werte werden
 * zu "nicht hinterlegt" und stehen als Klartext in `fehler`.
 *
 * @returns {{absender:object, lieferanten:Object<string,object>, fehler:string[]}}
 */
export function pruefeStammdaten(roh) {
  const fehler = [];
  const leer = { absender: pruefeAbsender({}, fehler), lieferanten: {}, fehler };
  if (!istObjekt(roh)) { fehler.push('Die Datei muss ein JSON-Objekt mit "lieferanten" enthalten.'); return leer; }
  const absender = pruefeAbsender(istObjekt(roh.absender) ? roh.absender : {}, fehler);
  if (roh.lieferanten !== undefined && !istObjekt(roh.lieferanten)) {
    fehler.push('lieferanten: muss ein Objekt sein (Kennung -> Angaben).');
    return { ...leer, absender };
  }
  const lieferanten = {};
  for (const [schluessel, wert] of Object.entries(roh.lieferanten ?? {})) {
    if (schluessel.startsWith('_')) continue; // Kommentarfelder im Geruest
    const id = kennung(schluessel);
    if (!KENNUNG_RE.test(id)) { fehler.push(`lieferanten.${schluessel}: Kennung ungueltig (erwartet z. B. "A").`); continue; }
    if (!istObjekt(wert)) { fehler.push(`lieferanten.${id}: muss ein Objekt sein.`); continue; }
    if (lieferanten[id]) { fehler.push(`lieferanten.${id}: Kennung doppelt (Gross-/Kleinschreibung).`); continue; }
    lieferanten[id] = pruefeLieferant(id, wert, fehler);
  }
  return { absender, lieferanten, fehler };
}

function pruefeAbsender(roh, fehler) {
  const p = pruefer(fehler, 'absender');
  return {
    firma: p.text(roh.firma, 'firma'),
    kontaktName: p.text(roh.kontaktName, 'kontaktName', 120),
    telefon: p.telefon(roh.telefon, 'telefon'),
    mail: p.mail(roh.mail, 'mail'),
    lieferanschrift: anschrift(roh.lieferanschrift, p, 'lieferanschrift'),
    kettelservice: kettelservice(roh.kettelservice, p),
    // Wer die Ware fuer den Kettler beim Lieferanten abholt (WhatsApp-Nachricht, operations/lib/kettel-nachrichten.mjs).
    abholer: istObjekt(roh.abholer) ? { name: p.text(roh.abholer.name, 'abholer.name', 60), whatsapp: p.telefon(roh.abholer.whatsapp, 'abholer.whatsapp') } : null,
  };
}

/** Unser Kettelservice: Anschrift plus Telefon fuer die Spedition. Name/Adresse nur privat. */
function kettelservice(roh, p) {
  const a = anschrift(roh, p, 'kettelservice');
  if (!a) return null;
  return { ...a, telefon: p.telefon(istObjekt(roh) ? roh.telefon : null, 'kettelservice.telefon'),
    // Ansprechpartner und Mobilnummer fuer den Kettelauftrag per WhatsApp (08.12.2026).
    ansprechpartner: p.text(roh.ansprechpartner, 'kettelservice.ansprechpartner', 60),
    whatsapp: p.telefon(roh.whatsapp, 'kettelservice.whatsapp') };
}

/**
 * Liest die private Stammdatendatei. Fehlt sie, ist das kein Fehler:
 * `vorhanden:false`, alle Lieferanten gelten als "nicht hinterlegt".
 */
export function leseStammdaten(file = stammdatenPfad()) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (e) {
    const fehlt = e?.code === 'ENOENT';
    return { vorhanden: false, quelle: file, ...pruefeStammdaten({}), fehler: fehlt ? [] : [e?.code === 'EACCES' ? 'Keine Leserechte für die Datei.' : String(e?.message || e).slice(0, 200)] };
  }
  let roh;
  try { roh = JSON.parse(text); }
  catch { return { vorhanden: true, quelle: file, ...pruefeStammdaten({}), fehler: ['Die Datei ist beschädigt (kein gültiges JSON).'] }; }
  return { vorhanden: true, quelle: file, ...pruefeStammdaten(roh) };
}

export function stammdatenFuer(stammdaten, id) {
  return stammdaten?.lieferanten?.[kennung(id)] ?? leererLieferant(kennung(id) || UNGEKLAERT);
}

// --------------------------------------------------------------- Positionen

function tageZwischen(iso, jetzt) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  const tage = Math.floor((jetzt.getTime() - t) / 864e5);
  return tage >= 0 ? tage : null;
}

/** Wie afWartetage() im Frontend: seit wann steht die Position auf "bestellt" bzw. "geliefert". */
export function wartetage(eintrag, jetzt = new Date()) {
  const seit = eintrag?.status === 'bestellt' ? eintrag.bestelltAm : eintrag?.status === 'geliefert' ? eintrag.geliefertAm : null;
  return tageZwischen(seit, jetzt);
}

export function warnstufe(tage) {
  if (tage === null || tage === undefined) return null;
  if (tage >= WARTE_PROBLEM_TAGE) return 'problem';
  if (tage >= WARTE_NACHHAKEN_TAGE) return 'nachhaken';
  return null;
}

const geklaert = v => (v === undefined || v === null || v === UNGEKLAERT || String(v).trim() === '' || v === '–' ? null : v);

const GRUPPE_FELD = { offen: 'zuBestellen', bestellt: 'bestellt', unterwegs: 'unterwegs' };

/** Schlanke Position fuer die API - bewusst ohne `preis` und ohne den `einkauf`-Block. */
function schlankePosition(pos, statusAlle, jetzt) {
  const key = positionKey(pos.orderId, pos.lineItemId);
  const eintrag = key ? statusAlle[key] : null;
  const status = eintrag?.status ?? null;
  const tage = wartetage(eintrag, jetzt);
  const farbnummer = pos.istMuster ? geklaert(pos.musterQuelle?.farbnummer) : geklaert(pos.einkauf?.farbnummer);
  return {
    orderId: pos.orderId ?? null,
    orderName: pos.orderName ?? null,
    orderDatum: pos.orderDatum ?? null,
    lineItemId: pos.lineItemId ?? null,
    positionNr: Number.isInteger(pos.positionNr) && pos.positionNr > 0 ? pos.positionNr : null,
    titel: pos.titel ?? null,
    farbe: geklaert(pos.farbe),
    kunde: geklaert(pos.kunde),
    // Nur Laden-Auftraege (bestelltext-angebot.mjs, ladenKommission): "AG<Nummer> <Kundenname>". Shop-Bestellungen haben das Feld nie.
    ...(geklaert(pos.kommission) ? { kommission: pos.kommission } : {}),
    ausfuehrung: Array.isArray(pos.ausfuehrung) ? pos.ausfuehrung : [],
    ausRolleCm: pos.ausRolleCm ?? null,
    florVerlauf: pos.florVerlauf === true,
    // Rollenware/Teppichboden (Warengruppe rolle): Preise sind beim Lieferanten hinterlegt, keine Fakturasperre noetig.
    rollenware: pos.rollenware === true,
    // Klein und guenstig: als GLS-Paket bestellen (lib/gls-paket.mjs setzt das am Bestellmodell).
    glsPaket: pos.glsPaket === true,
    sku: geklaert(pos.sku),
    artikelnummer: geklaert(pos.grosshaendlerId),
    farbnummer,
    bezeichnung: geklaert(pos.istMuster ? pos.musterQuelle?.bezeichnung : pos.einkauf?.farbname),
    // Name des Artikels beim Grosshaendler (einkauf.lieferant_produktname) - steht in jeder Warenbestellung (Inhaber 06.12.2026).
    grosshandelsname: pos.istMuster ? null : geklaert(pos.einkauf?.lieferant_produktname),
    kollektion: pos.istMuster ? null : geklaert(pos.einkauf?.lieferant_kollektion),
    menge: geklaert(pos.bestellmenge?.menge),
    einheit: geklaert(pos.bestellmenge?.einheit),
    mengeText: geklaert(pos.bestellmenge?.text),
    mengeHinweis: pos.bestellmenge?.grund ?? null,
    kundenmenge: pos.kundenmenge ?? null,
    route: geklaert(pos.route),
    istMuster: !!pos.istMuster,
    // Additiv: Muster aus dem eigenen Bestand (musterherkunft.mjs) - nicht beim Lieferanten bestellen.
    musterHerkunft: pos.musterHerkunft ?? null,
    restposten: pos.restposten === true,
    ohneLieferant: !!pos.istMuster && musterOhneLieferant(pos),
    // Additiv: Lagerplatz, wenn das Muster aus dem Musterlager kommt (musterlager.mjs).
    musterLager: pos.musterLager ? { artLabel: pos.musterLager.artLabel, ort: pos.musterLager.ort } : null,
    // Additiv: Ware aus eigener Lagerrolle (lagerware.mjs bzw. Vermerk "aus Lager") - nie beim Lieferanten bestellen.
    lagerware: istLagerware(pos, eintrag),
    lagerHinweis: istLagerware(pos, eintrag) ? pos.lagerHinweis ?? null : null,
    lieferantUrl: geklaert(pos.lieferantUrl),
    status,
    gruppe: GRUPPE_FELD[filterGruppe(status)] ?? 'erledigt',
    lieferantBestellnummer: eintrag?.lieferantBestellnummer ?? null,
    bestelltAm: eintrag?.bestelltAm ?? null,
    wartetage: tage,
    // Direktmuster mit belegter Bestellmail (docs/ai-dashboard/lib/muster-frist.mjs): nie nachhaken.
    warnstufe: direktFrist(pos, eintrag, jetzt) ? null : warnstufe(tage),
    kundenbestellungTage: tageZwischen(pos.orderDatum, jetzt),
  };
}

function leereStufen() {
  // eigenerBestand: Muster, die wir selbst da haben - weder "zu bestellen" noch beim Lieferanten.
  return { zuBestellen: [], bestellt: [], unterwegs: [], eigenerBestand: [] };
}

function sammle(modell, statusAlle, jetzt) {
  const je = new Map();
  const fuer = (id) => {
    if (!je.has(id)) je.set(id, { ware: leereStufen(), muster: leereStufen(), gruppen: [] });
    return je.get(id);
  };
  const verteile = (gruppen, art) => {
    for (const g of gruppen ?? []) {
      const ziel = fuer(g.lieferant);
      let zuBestellen = 0;
      for (const pos of g.positionen ?? []) {
        const s = schlankePosition(pos, statusAlle, jetzt);
        if (!ziel[art][s.gruppe]) continue; // erledigt
        if (s.gruppe === 'zuBestellen' && s.ohneLieferant) { ziel[art].eigenerBestand.push(s); continue; }
        // Lagerware schneiden wir selbst zu: weder "zu bestellen" noch "beim Lieferanten nachhaken" -
        // auch nicht, wenn sie (vor dem 06.11.) versehentlich als bestellt markiert wurde.
        if (s.lagerware && ['zuBestellen', 'bestellt'].includes(s.gruppe)) { ziel[art].eigenerBestand.push(s); continue; }
        ziel[art][s.gruppe].push(s);
        if (s.gruppe === 'zuBestellen') zuBestellen += 1;
      }
      if (art === 'ware') {
        ziel.gruppen.push({ schluessel: g.schluessel, route: geklaert(g.route), lieferziel: String(g.lieferziel).split(':')[0], zuBestellen });
      }
    }
  };
  verteile(modell?.gruppen, 'ware');
  verteile(modell?.musterGruppen, 'muster');
  return je;
}

const anzahl = stufen => ({ zuBestellen: stufen.zuBestellen.length, bestellt: stufen.bestellt.length, unterwegs: stufen.unterwegs.length });
const maxOderNull = werte => { const w = werte.filter(v => v !== null && v !== undefined); return w.length ? Math.max(...w) : null; };

function eintragFuer(id, daten, stammdaten, { mitPositionen = false } = {}) {
  const d = daten ?? { ware: leereStufen(), muster: leereStufen(), gruppen: [] };
  const offen = [...d.ware.bestellt, ...d.ware.unterwegs, ...d.muster.bestellt, ...d.muster.unterwegs];
  const ueberfaellig = offen.filter(p => p.warnstufe).sort((a, b) => b.wartetage - a.wartetage);
  const st = stammdatenFuer(stammdaten, id);
  const eintrag = {
    id,
    name: st.name,
    zugeordnet: id !== UNGEKLAERT,
    stammdaten: st,
    positionen: anzahl(d.ware),
    muster: anzahl(d.muster),
    // Additiv: offene Muster, die wir selbst da haben (nicht beim Lieferanten zu bestellen).
    musterEigenerBestand: d.muster.eigenerBestand.length,
    // Aelteste Bestellung beim Lieferanten, die noch nicht bei uns ist.
    aeltesteOffeneBestellungTage: maxOderNull([...d.ware.bestellt, ...d.muster.bestellt].map(p => p.wartetage)),
    // Aelteste Kundenbestellung, fuer die noch gar nichts bestellt wurde.
    aeltesteUnbestellteTage: maxOderNull([...d.ware.zuBestellen, ...d.muster.zuBestellen].map(p => p.kundenbestellungTage)),
    ueberfaellig: {
      nachhaken: ueberfaellig.filter(p => p.warnstufe === 'nachhaken').length,
      problem: ueberfaellig.filter(p => p.warnstufe === 'problem').length,
    },
    gruppen: d.gruppen,
  };
  if (mitPositionen) {
    eintrag.ware = d.ware;
    eintrag.musterPositionen = d.muster;
    eintrag.ueberfaelligePositionen = ueberfaellig;
  }
  return eintrag;
}

function sortiert(ids) {
  return [...ids].sort((a, b) => (a === UNGEKLAERT) - (b === UNGEKLAERT) || a.localeCompare(b));
}

/**
 * Uebersicht aller Lieferanten: die aus den Stammdaten und die, die in den
 * offenen Positionen vorkommen (auch UNGEKLAERT - "nicht zugeordnet").
 *
 * @param {object|null} modell   Rueckgabe von bestelluebersicht.aufbereiten(), null wenn keine Bestelldaten
 */
export function lieferantenUebersicht(modell, { statusAlle = {}, stammdaten = null, jetzt = new Date() } = {}) {
  const daten = sammle(modell, statusAlle, jetzt);
  const ids = new Set([...Object.keys(stammdaten?.lieferanten ?? {}), ...daten.keys()]);
  // Ueberfaellige zuerst (Inhaber 22.10.): mehr rote, dann mehr bernsteinfarbene Posten, dann die
  // aelteste offene Bestellung; ohne offene Posten A-Z. "Nicht zugeordnet" bleibt hinten.
  const lieferanten = sortiert(ids).map(id => eintragFuer(id, daten.get(id), stammdaten))
    .sort((a, b) => (a.id === UNGEKLAERT) - (b.id === UNGEKLAERT)
      || b.ueberfaellig.problem - a.ueberfaellig.problem || b.ueberfaellig.nachhaken - a.ueberfaellig.nachhaken
      || (b.aeltesteOffeneBestellungTage ?? -1) - (a.aeltesteOffeneBestellungTage ?? -1)
      || a.id.localeCompare(b.id));
  const k = stammdaten?.absender?.kettelservice;
  return {
    schwellen: { nachhakenTage: WARTE_NACHHAKEN_TAGE, problemTage: WARTE_PROBLEM_TAGE },
    // Nur Name und Ort: reicht fuer "geht an unseren Kettler" im Einkauf.
    kettelservice: adresseOk(k) ? { name: k.name ?? null, ort: k.ort } : null,
    lieferanten,
  };
}

/** Ein Lieferant mit allen offenen Positionen; null, wenn die Kennung nirgends vorkommt. */
export function lieferantDetail(modell, id, { statusAlle = {}, stammdaten = null, jetzt = new Date() } = {}) {
  const k = kennung(id);
  if (!k) return null;
  const daten = sammle(modell, statusAlle, jetzt);
  if (!daten.has(k) && !stammdaten?.lieferanten?.[k]) return null;
  return eintragFuer(k, daten.get(k), stammdaten, { mitPositionen: true });
}

// --------------------------------------------------------------- Bestellmail

/**
 * mailto:-Link nach RFC 6068: Zeilenumbrueche als %0D%0A, Leerzeichen als %20
 * (nie "+"). Ist der Link mit Text zu lang, traegt er nur Empfaenger und
 * Betreff; `gekuerzt` sagt der Oberflaeche, dass der Text kopiert werden muss.
 */
export function mailtoLink({ an, betreff = '', text = '' } = {}) {
  if (!an || !MAIL_RE.test(an)) return { mailto: null, gekuerzt: false };
  const kodiert = s => encodeURIComponent(String(s).replace(/\r\n|\r|\n/g, '\r\n'));
  const basis = `mailto:${encodeURIComponent(an).replace(/%40/g, '@')}?subject=${kodiert(betreff)}`;
  const voll = `${basis}&body=${kodiert(text)}`;
  if (voll.length <= MAILTO_MAX) return { mailto: voll, gekuerzt: false };
  return { mailto: basis, gekuerzt: true };
}

function adresseOk(a) {
  return !!(a && geklaert(a.strasse) && geklaert(a.plz) && geklaert(a.ort));
}

function adressZeilen(a, { telefon = false } = {}) {
  const tel = telefon && geklaert(a.telefon) && a.telefon !== '–' ? `Tel. ${a.telefon}` : null;
  return [geklaert(a.name), geklaert(a.strasse), `${a.plz} ${a.ort}`, geklaert(a.land), tel].filter(Boolean);
}

function kundenAdressen(modell) {
  const m = new Map();
  for (const a of modell?.auftraege ?? []) m.set(a.id, a.details?.lieferadresse ?? null);
  return m;
}

// Interne Vermerke aus der Mengenumrechnung gehoeren in die Hinweise, nicht zum Lieferanten.
const mailMenge = t => String(t ?? '').replace(/\s*\(Lieferantenraster ungeklärt[^)]*\)/, '');

/**
 * Woran der Lieferant den Artikel erkennt: Artikel- und Farbnummer, bei Herstellern mit
 * muster.nachBezeichnung bzw. ware.nachBezeichnung deren eigene Bezeichnung. Keine Shop-Produktnamen und
 * Shop-Farbwoerter: die kennt der Lieferant nicht, sie verwirren nur (Inhaber 2026-10-14).
 */
function artikelKopf(p, { nachBezeichnung = false } = {}) {
  const mitBezeichnung = nachBezeichnung && !!p.bezeichnung;
  const kopf = [mitBezeichnung ? p.bezeichnung : `Art.-Nr. ${p.artikelnummer}`];
  // Farbnummer nicht doppelt nennen: als ganzes Wort in der Bezeichnung ("Testflor 3786/072")
  // oder gleich der Artikelnummer. Kein Teilstring - "4" steckt auch in "TEPDOLCE4_004".
  const schonDrin = mitBezeichnung ? p.bezeichnung.split(/[\s/]+/).includes(p.farbnummer) : p.farbnummer === p.artikelnummer;
  if (p.farbnummer && !schonDrin) kopf.push(`Farb-Nr. ${p.farbnummer}`);
  return kopf.join(' · ');
}

function positionsZeilen(p, nr, { mitKunde = true, nachBezeichnung = false } = {}) {
  const ausfuehrung = p.ausfuehrung ?? [];
  // Massanfertigung: "1 Stueck nach Mass", Fertig- bzw. Zuschnittmass steht in der Zeile darunter.
  const massStueck = ausfuehrung.some(z => z.startsWith('Fertigmaß:') || z.startsWith('Zuschnittmaß:')) && p.einheit === 'stueck';
  const menge = massStueck ? `${p.menge} Stück nach Maß` : mailMenge(p.mengeText ?? `${p.menge} ${p.einheit}`);
  const kopf = artikelKopf(p, { nachBezeichnung });
  // Grosshandelsname immer dazu (Inhaber 06.12.2026), ausser er steht schon im Kopf.
  const name = p.grosshandelsname && !kopf.includes(p.grosshandelsname) ? [`   Bezeichnung: ${p.grosshandelsname}`] : [];
  const zeilen = [`${nr}. ${kopf}`, ...name, `   Menge: ${menge}`, ...ausfuehrung.map(z => `   ${z}`)];
  if (p.orderName) zeilen.push(`   Kommission: ${[p.orderName, mitKunde ? p.kunde : null].filter(Boolean).join(' · ')}`);
  return zeilen;
}

/**
 * Kopfzeile einer Warenposition: "Art.-Nr., Farbe N – Grosshandelsname" (Inhaber 07.12.2026: Mail kurz halten).
 * Hersteller mit ware.nachBezeichnung: deren Bezeichnung statt der Artikelnummer. Farbnummer nie doppelt.
 */
function warenKopf(p, { nachBezeichnung = false } = {}) {
  const mitBezeichnung = nachBezeichnung && !!p.bezeichnung;
  const basis = mitBezeichnung ? p.bezeichnung : p.artikelnummer;
  const schonDrin = mitBezeichnung ? p.bezeichnung.split(/[\s/]+/).includes(p.farbnummer) : p.farbnummer === p.artikelnummer;
  const kopf = p.farbnummer && !schonDrin ? `${basis}, Farbe ${p.farbnummer}` : String(basis);
  return p.grosshandelsname && !kopf.includes(p.grosshandelsname) ? `${kopf} – ${p.grosshandelsname}` : kopf;
}

const MASS_ZEILE = /^(Fertigmaß|Zuschnittmaß):/;

/**
 * Warenposition in vier Zeilen: Kopf, Menge (bei Massware mit Fertig-/Zuschnittmass und
 * "nur zuschneiden, nicht ketteln"), Ausfuehrung (Einfassung ...), Kommission.
 */
function warenPositionsZeilen(p, nr, { mitKunde = true, nachBezeichnung = false, referenz = null } = {}) {
  const ausfuehrung = p.ausfuehrung ?? [];
  const massZeile = p.einheit === 'stueck' ? ausfuehrung.find(z => MASS_ZEILE.test(z)) : null;
  let menge;
  if (referenz) {
    // Kettler-Weg (Benutzer 09.12.2026): Das Bestellmass steht als eigene, eindeutige Zeile vor der Referenz, damit der
    // Lieferant nie im Kettelmass aus der Referenz schneidet oder meint, er solle ketteln.
    const mass = massZeile ? `${p.menge} Stück ${massZeile.replace(/^[^:]+:\s*/, '')}` : mailMenge(p.mengeText ?? `${p.menge} ${p.einheit}`);
    menge = `Bestellmaß: ${mass} – bitte so zuschneiden und berechnen${p.nurZuschneiden ? ', nicht ketteln' : ''}`;
  } else {
    menge = massZeile ? `${p.menge} Stück nach Maß, ${massZeile.replace(':', '')}` : mailMenge(p.mengeText ?? `${p.menge} ${p.einheit}`);
    if (p.nurZuschneiden) menge += ', nur zuschneiden, nicht ketteln';
  }
  const zeilen = [`${nr}. ${warenKopf(p, { nachBezeichnung })}`, `   ${menge}`, ...ausfuehrung.filter(z => z !== massZeile).map(z => `   ${z}`)];
  if (referenz) zeilen.push(`   Referenz aufs Etikett: ${referenz}`);
  if (p.kommission) zeilen.push(`   Kommission ${p.kommission}`);
  else if (!referenz && p.orderName) zeilen.push(`   Kommission ${[p.orderName, mitKunde ? p.kunde : null].filter(Boolean).join(' · ')}`);
  return zeilen;
}

function kurzListe(namen, max = 3) {
  const eindeutig = [...new Set(namen.filter(Boolean))];
  return eindeutig.length > max ? `${eindeutig.slice(0, max).join(', ')} u. a.` : eindeutig.join(', ');
}

function fehltEintrag(p, gruende) {
  return { orderId: p.orderId, orderName: p.orderName, lineItemId: p.lineItemId, titel: p.titel, farbe: p.farbe, istMuster: p.istMuster, gruende };
}

function hinweiseFuer(aufgenommen) {
  const h = [];
  const ohneFarbnr = aufgenommen.filter(p => !p.farbnummer).length;
  if (ohneFarbnr) h.push(`${ohneFarbnr} Position(en) ohne Farbnummer – vor dem Senden prüfen, ob die Artikelnummer die Farbe schon enthält.`);
  for (const p of aufgenommen) if (p.mengeHinweis) h.push(`${p.orderName ?? ''} ${p.titel ?? ''}: ${p.mengeHinweis}`.trim());
  return h;
}

function rahmen({ st, absender, anredeStandard }) {
  const anrede = st.mail.anrede ?? anredeStandard;
  const gruss = st.mail.gruss ?? [st.mail.duzen ? 'Viele Grüße' : 'Mit freundlichen Grüßen', absender?.kontaktName, absender?.firma ?? 'Teppich Paradies'].filter(Boolean).join('\n');
  return { anrede, gruss };
}

function fertigeMail({ st, art, an, betreff, zeilen, aufgenommen, fehlt, extra = {} }) {
  const weg = st[art].weg;
  const text = zeilen.join('\n');
  // Ohne aufgenommene Position gibt es nichts zu bestellen - dann auch keinen Link.
  const link = aufgenommen.length ? mailtoLink({ an, betreff, text }) : { mailto: null, gekuerzt: false };
  const stammdatenFehlt = [];
  if (!st.kundennummer) stammdatenFehlt.push('kundennummer');
  if (!weg) stammdatenFehlt.push(`${art}.weg`);
  // Verlangt wird der Kontakt des gewaehlten Wegs; ohne Weg die Mailadresse, weil
  // der Text sonst nur kopiert werden kann.
  const kontakt = KONTAKT_JE_WEG[weg ?? 'mail'];
  if (!st[art][kontakt]) stammdatenFehlt.push(`${art}.${kontakt}`);
  return {
    art,
    weg,
    an: an ?? null,
    ansprechperson: art === 'muster' ? st.muster.ansprechperson : null,
    portalUrl: st[art].portalUrl,
    telefon: st[art].telefon,
    betreff: aufgenommen.length ? betreff : null,
    text: aufgenommen.length ? text : null,
    mailto: link.mailto,
    mailtoGekuerzt: link.gekuerzt,
    positionen: aufgenommen,
    fehlt,
    stammdatenFehlt,
    hinweise: hinweiseFuer(aufgenommen),
    ...extra,
  };
}

// Inhaber 2026-11-13: beim Grosshandel steht sonst oft die UVP auf der Rechnung, solange der Aussendienst keine Preise hinterlegt hat.
// Entfaellt bei reiner Rollenware/Teppichboden: dort sind die Preise beim Lieferanten hinterlegt (Inhaber 07.12.2026).
const FAKTURASPERRE_TEXT = 'Bitte Fakturasperre setzen und an den Außendienst weiterleiten, damit er unsere Preise vor der Rechnung hinterlegt.';
/** Inhaber 09.12.2026: gerollt wird immer auf die kurze Seite, das gibt die kuerzere Rolle. */
export const KURZE_SEITE_TEXT = 'Bitte jedes Stück auf die kurze Seite rollen (z. B. 220 × 400 cm: Rolle 220 cm lang).';

/** Benutzer 16.12.2026: kleine, guenstige Stuecke als GLS-Paket direkt an den Kunden (Regel: lib/gls-paket.mjs). */
export const GLS_POSITION_TEXT = 'Versand: bitte auf die kurze Seite rollen und als GLS-Paket direkt an den Kunden schicken (Lieferanschrift mit Telefon steht in dieser Mail).';
export const GLS_SCHLUSS_TEXT = 'Zum GLS-Paket: Bitte die Kosten inklusive Mindermengenzuschlag und Diesel in der AB nennen und uns die Sendungsnummer schicken. Geht es nicht als Paket, bitte vor dem Versand Bescheid geben.';
function fuerGlsPaket(p) {
  return p.glsPaket ? { ...p, ausfuehrung: [...p.ausfuehrung, GLS_POSITION_TEXT] } : p;
}

const ZIEL_JE_AUFTRAG = new Set([ROUTE.SUPPLIER_DIRECT, ROUTE.SUPPLIER_TO_SITE]);

/** Kettel-/Einfassungszeile aus der Kundenbestellung ("Einfassung: Gekettelt, umlaufend ..."). */
const istEinfassung = z => /^Einfassung:/.test(z);
/** Muss wirklich eingefasst werden: nicht "ohne Einfassung", "Zugeschnitten" oder "Fertig eingefasst" (Inhaber 03.11.2026, w-226). */
export const mussEingefasstWerden = z => istEinfassung(z) && !/ohne Einfassung|zugeschnitten|fertig eingefasst/i.test(z);

/** Kuerzere Seite des Fertigmasses in cm ("200 × 300 cm", "Ø 160 cm"); null, wenn keins da ist. */
export function kuerzereSeiteCm(ausfuehrung = []) {
  const z = ausfuehrung.find(t => t.startsWith('Fertigmaß:'));
  if (!z) return null;
  const zahlen = (z.match(/\d+(?:[.,]\d+)?/g) || []).map(n => Number(n.replace(',', '.'))).filter(n => n > 0);
  return zahlen.length ? Math.min(...zahlen.slice(0, 2)) : null;
}

/**
 * Massteppich mit Einfassung geht nach der Regel zum Kettler, egal wie gross (Inhaber
 * 2026-10-19 abends, bis dahin nur unter 2 m): er schneidet zu und kettelt, wir holen ab bzw.
 * er verschickt (bis 200 cm kurze Seite per Paket, darueber per Spedition). Ohne Fertigmass
 * kann der Lieferant nicht zuschneiden - dann bleibt es beim normalen Weg.
 */
export function kettlerAutomatisch(p) {
  if (!(p.ausfuehrung ?? []).some(mussEingefasstWerden)) return false;
  return kuerzereSeiteCm(p.ausfuehrung) !== null;
}

/** Lieferziel der Bestellmail -> Lieferweg (docs/ai-dashboard/lib/lieferweg.mjs). */
const ZIEL_WEG = Object.freeze({ kunde: 'hersteller', laden: 'uns', kettler: 'kettler' });

/**
 * Weg, den die Bestellmail fuer eine noch nicht bestellte Warenposition nimmt, wenn im Dialog
 * nichts gewaehlt wird - dieselbe Regel wie wareMail/wareMailsFuer, damit Plakette und Mail nicht
 * auseinanderlaufen (Benutzer 12.11.2026: je Position sichtbar, wohin die Ware geht).
 * null = kein Vorschlag: die Stammroute sagt es schon (Direktversand, Baustelle), der Lieferant
 * ist ungeklaert, oder "Wer kettelt?" ist erst im Dialog zu entscheiden.
 */
export function wegVorschlag(p, stammdaten) {
  if (!p || p.istMuster || p.eigenleistung || p.lagerware || p.route === ROUTE.SUPPLIER_TO_SITE || p.route === ROUTE.NO_PROCUREMENT) return null;
  if (!kennung(p.lieferant) || p.lieferant === UNGEKLAERT) return null;
  const st = stammdatenFuer(stammdaten, p.lieferant);
  const direkt = p.route === ROUTE.SUPPLIER_DIRECT;
  if (adresseOk(stammdaten?.absender?.kettelservice) && kettlerAutomatisch(p)) return direkt && st.ware.kettelnMoeglich ? null : 'kettler';
  return direkt ? null : ZIEL_WEG[st.ware.lieferung ?? 'kunde'] ?? null;
}

/** Setzt `wegVorschlag` an jede Warenposition des Bestellmodells (alle vier Listen, wie markiereLagerware). */
export function markiereWegVorschlag(modell, stammdaten) {
  const listen = [...(modell?.auftraege || []), ...(modell?.testauftraege || []), ...(modell?.gruppen || []), ...(modell?.musterGruppen || [])];
  for (const l of listen) for (const p of l.positionen || []) { const weg = wegVorschlag(p, stammdaten); if (weg) p.wegVorschlag = weg; }
  return modell;
}

/** Wege eines gekettelten Teppichs, wenn der Lieferant selbst ketteln kann. */
export const KETTELWEGE = Object.freeze(['lieferant', 'kettler']);
/** Bis zu dieser kuerzeren Seite geht ein Teppich vom Kettler per Paket, darueber per Spedition. */
export const KETTLER_PAKET_BIS_CM = 200;

/**
 * Wer kettelt, ist bei Lieferanten mit eigenem Ketteln keine feste Regel, sondern wird je Teppich
 * geklaert (Inhaber 2026-11-03): Lieferant kettelt und liefert direkt, oder Zuschnitt zum Kettler.
 * Ueber 200 cm kurze Seite ist der Lieferant meist guenstiger, weil vom Kettler sonst noch die
 * Spedition dazukommt. Das bleibt eine Empfehlung: Preise kennt hier niemand, entschieden wird im Dialog.
 */
export function kettelwegEmpfehlung(p) {
  const seite = kuerzereSeiteCm(p.ausfuehrung);
  return seite !== null && seite > KETTLER_PAKET_BIS_CM ? 'lieferant' : null;
}

/** Wahl aus dem Dialog ("<Position>=lieferant,<Position>=kettler"); alles andere gilt als nicht gewaehlt. */
export function leseKettelwege(roh) {
  const wege = {};
  for (const teil of String(roh ?? '').split(',')) {
    const trenner = teil.lastIndexOf('=');
    const weg = teil.slice(trenner + 1);
    if (trenner > 0 && KETTELWEGE.includes(weg)) wege[teil.slice(0, trenner)] = weg;
  }
  return wege;
}

/**
 * Warum sich eine Kettel-Position fuer unseren Kettler anbietet - ein Vorschlag fuer Mails,
 * in denen die Regel oben nicht greift (Ziel im Dialog gewaehlt). Ohne Fertigmass nur, wenn
 * der Kunde in der Naehe wohnt (wir liefern selbst bis in die Wohnung).
 */
export function kettlerGrund(p, adresse) {
  if (!(p.ausfuehrung ?? []).some(mussEingefasstWerden)) return null;
  if (kettlerAutomatisch(p)) return 'gekettelt – Ketteln beim Kettler';
  if (adresse?.plz && KETTLER_NAH_PLZ.test(String(adresse.plz).trim())) return `Kunde in der Nähe (${String(adresse.plz).trim()} ${adresse.ort ?? ''}`.trim() + ') – wir liefern selbst';
  return null;
}

/**
 * Bezugsweg je Bestellung abwaegen (Inhaber 2026-11-04): Wohnt der Kunde in der Naehe, kann die
 * Rolle vom Hersteller guenstiger sein - wir schneiden zu und liefern selbst an. Weiter weg ist
 * meist der Grosshandel besser, wegen der Speditionskosten. Nur Massware aus der Rolle; ohne PLZ
 * keine Aussage. Eine feste Grenze hat der Inhaber nicht genannt: "nah" ist unser Liefergebiet.
 */
export function bezugswegHinweis(positionen = [], adressen = new Map()) {
  const hinweis = { nah: [], weit: [] };
  const gesehen = new Set();
  for (const p of positionen) {
    if (!(Number(p.ausRolleCm) > 0) || gesehen.has(p.orderId)) continue;
    const plz = String(adressen.get(p.orderId)?.plz ?? '').trim();
    if (!/^\d{5}$/.test(plz)) continue;
    gesehen.add(p.orderId);
    const eintrag = { orderName: p.orderName, ort: `${plz} ${adressen.get(p.orderId)?.ort ?? ''}`.trim() };
    (KETTLER_NAH_PLZ.test(plz) ? hinweis.nah : hinweis.weit).push(eintrag);
  }
  return hinweis;
}

/**
 * Was vor einer Bestellung ueber den Kettler geklaert sein muss: ohne lesbares Fertigmass gibt
 * es kein Zuschnittmass, und passt das Zuschnittmass nicht mehr in die Rolle, aus der
 * zugeschnitten wird, faellt es nicht still auf das Fertigmass zurueck.
 */
/** Zuschnitt fuer den Kettler: ohne Raummass volle Rollenbreite, sonst Fertigmass + Kettelpuffer. */
export function zuschnittFuer(p, st) {
  if (!wirdGekettelt(p.ausfuehrung)) return null;
  if (ohneRaummass(p, st?.ware?.ohneRaummass)) return volleBreiteZuschnitt(p.ausfuehrung, rolleAusPosition(p), st.ware.ohneRaummassPufferCm);
  return kettelZuschnitt(p.ausfuehrung);
}

function kettelPufferGruende(p, st = null) {
  if (!wirdGekettelt(p.ausfuehrung)) return [];
  if (ohneRaummass(p, st?.ware?.ohneRaummass)) {
    const v = zuschnittFuer(p, st);
    if (!v) return ['Kein lesbares Fertigmaß (Breite × Länge in cm) – Zuschnitt in voller Rollenbreite von Hand klären'];
    return v.fehler ? [`Kollektion ohne Raummaß: ${v.fehler} – vor der Bestellung klären`] : [];
  }
  const z = kettelZuschnitt(p.ausfuehrung);
  if (!z) return [`Kein lesbares Fertigmaß (Breite × Länge in cm) – Zuschnitt mit +${KETTEL_PUFFER_CM} cm Kettelpuffer von Hand klären`];
  const rolle = Number(p.ausRolleCm);
  if (rolle > 0 && Math.min(z.breiteCm, z.laengeCm) > rolle) {
    return [`Zuschnittmaß ${z.zuschnitt} (Fertigmaß + ${KETTEL_PUFFER_CM} cm Kettelpuffer) passt nicht in die Rollenbreite ${rolle} cm – vor der Bestellung klären`];
  }
  return [];
}

/**
 * Ueber den Kettler kettelt nicht der Lieferant. Massteppiche bestellen wir dann im
 * Zuschnittmass (Fertigmass + Kettelpuffer), nur ohne Einfassung: der Lieferant berechnet beim
 * Raummass nur die echte Flaeche (Beleg AB 19.10.), Meterware aus voller Rollenbreite waere
 * mehr Flaeche als noetig (Inhaber 2026-10-20). Der Lieferant sieht nur das Zuschnittmass, damit
 * er nicht versehentlich im Fertigmass schneidet. Ketteln macht der Kettler - auf das Fertigmass.
 */
function fuerKettler(p, st = null) {
  const ausfuehrung = p.ausfuehrung ?? [];
  if (!ausfuehrung.some(istEinfassung)) return p;
  const ohne = ausfuehrung.filter(x => !istEinfassung(x));
  const z = zuschnittFuer(p, st);
  if (z?.volleBreite) {
    // Kein Raummass: der Lieferant schneidet nur ein Stueck in voller Breite ab - bestellt wird in Laufmetern.
    const zeilen = ohne.filter(x => !x.startsWith('Fertigmaß:'));
    return {
      ...p, einheit: 'lfm', menge: z.lfm,
      mengeText: `${Math.max(1, Number(p.menge) || 1)} Stück, ${formatDe(z.lfm)} lfm volle Rollenbreite (${z.rolleCm} × ${z.laengeCm} cm)${Number(p.menge) > 1 ? ' je Stück' : ''}`,
      ausfuehrung: zeilen, nurZuschneiden: true,
    };
  }
  // Nicht gekettelt (Raummass, Matte, Band ...): wie bisher im Fertigmass, ohne Puffer.
  if (!z) return { ...p, ausfuehrung: ohne, nurZuschneiden: true };
  const zeilen = ohne.map(x => (x.startsWith('Fertigmaß:') ? `Zuschnittmaß: ${z.zuschnitt}${z.form ? ` (${z.form})` : ''}` : x));
  return { ...p, ausfuehrung: zeilen, nurZuschneiden: true };
}



const fertigText = s => `${formatDe(s.w, 1).replace(/,0$/, '')} × ${formatDe(s.l, 1).replace(/,0$/, '')}`;

/** Mailblock fuer einen gemeinsamen Zuschnitt: EIN Stueck bestellen, Fertigmasse und Referenzen je Teppich nennen. */
function gemeinsamerBlock(b, nr, { nachBezeichnung, refs }) {
  const p = b.mitglieder[0];
  const { plan } = b;
  const massen = b.stuecke.map(fertigText).join(', ');
  return [
    `${nr}. ${warenKopf(p, { nachBezeichnung })}`,
    `   Bestellmaß: 1 Stück ${formatDe(plan.rolleCm, 0)} × ${formatDe(plan.laengeCm, 0)} cm (volle Rollenbreite, ${formatDe(plan.lfm)} lfm) – bitte als EIN zusammenhängendes Stück zuschneiden und berechnen, nicht ketteln`,
    `   Daraus macht unser Kettler ${b.stuecke.length} Teppiche (Fertigmaße in cm): ${massen}`,
    ...refs.filter(Boolean).map(r => `   Referenz aufs Etikett: ${r}`),
    ...(p.kommission ? [`   Kommission ${p.kommission}`] : []),
  ];
}

/**
 * Gemeinsamer Zuschnitt bei Ware ohne Raummass (Inhaber 14.12.2026, immer die guenstigste Variante): Kettelteppiche
 * derselben Bestellung und derselben Ware/Farbe, die in voller Rollenbreite bestellt wuerden, werden zu EINEM Stueck
 * zusammengefasst (kuerzeste Laenge, gemeinsamerZuschnitt). Nur wenn das weniger Laufmeter ergibt als die Einzelzuschnitte.
 * Ware mit Raummass bleibt einzeln: dort berechnet der Lieferant nur die echte Flaeche, ein Gesamtstueck waere mehr.
 * @returns {Map<string, {mitglieder:Array, plan:object, einzelLfm:number, stuecke:Array<{w:number,l:number}>}>} Schluessel = lineItemId des ersten Mitglieds
 */
export function gemeinsameZuschnitte(positionen, st) {
  const gruppen = new Map();
  for (const p of positionen) {
    const z = zuschnittFuer(p, st);
    if (!z?.volleBreite || z.fehler) continue;
    // Nur mit geklaerter Artikel- und Farbnummer: sonst koennten verschiedene Farben zu einem Stueck werden.
    if (!p.artikelnummer || !p.farbnummer) continue;
    const schluessel = [p.orderId, p.artikelnummer, p.farbnummer, z.rolleCm].join('|');
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, []);
    gruppen.get(schluessel).push({ p, z });
  }
  const ergebnis = new Map();
  for (const liste of gruppen.values()) {
    const stuecke = []; let einzelLfm = 0;
    for (const { p, z } of liste) {
      const anzahl = Math.max(1, Math.round(Number(p.menge) || 1));
      einzelLfm += z.lfm * anzahl;
      for (let i = 0; i < anzahl; i++) stuecke.push({ ...fertigMasse(p), lineItemId: p.lineItemId, fest: p.florVerlauf === true });
    }
    if (stuecke.length < 2 || stuecke.some(s => !s.w)) continue;
    const plan = gemeinsamerZuschnitt(stuecke, liste[0].z.rolleCm, st?.ware?.ohneRaummassPufferCm);
    if (plan.fehler || !(plan.lfm < einzelLfm)) continue;
    ergebnis.set(liste[0].p.lineItemId, { mitglieder: liste.map(x => x.p), plan, einzelLfm, stuecke });
  }
  return ergebnis;
}

/**
 * Gemeinsame Zuschnitte fuer Positionen aus dem Bestellmodell (Vermerk "bestellt", Nachrichten an Kettler und Abholer):
 * dieselbe Rechnung wie die Bestellmail. Map lineItemId -> Gruppe (alle Mitglieder zeigen auf dieselbe Gruppe).
 */
export function gemeinsameZuschnitteAusModell(positionen, st) {
  const lesbar = (positionen ?? []).filter(p => p && !p.istMuster && p.lineItemId).map(p => schlankePosition({ ...p, kollektion: undefined }, {}, new Date()));
  const je = new Map();
  for (const b of gemeinsameZuschnitte(lesbar, st).values()) for (const m of b.mitglieder) je.set(m.lineItemId, b);
  return je;
}

/**
 * Bestellmass fuer den Vermerk "bestellt" (Dashboard): Ein gemeinsamer Zuschnitt entsteht ausschliesslich aus der tatsaechlichen
 * Bestellauswahl `nur` (Set von lineItemIds; ohne Auswahl bestellt p allein, also einzeln). Gehoerte p schon zu einer gespeicherten
 * Gruppe (Bestellmass.gruppeIds eines Geschwisters), gilt genau diese Gruppe.
 */
export function bestellmassFuerAuswahl(p, st, geschwister = [], { statusAlle = {}, nur = null } = {}) {
  // Nur von Eintraegen mit Status: nach "Rueckgaengig" bleibt das alte Bestellmass im Eintrag stehen, gilt aber nicht mehr.
  const gespeichert = geschwister.map(x => statusAlle[positionKey(x.orderId, x.lineItemId)]).map(e => (e?.status ? e.bestellmass : null))
    .find(bm => bm?.gemeinsam === true && (bm.gruppeIds ?? []).includes(String(p.lineItemId)));
  const ids = gespeichert ? new Set(gespeichert.gruppeIds) : null;
  const dabei = x => x.lineItemId === p.lineItemId || (ids ? ids.has(String(x.lineItemId)) : Boolean(nur?.has(x.lineItemId)));
  const kettel = geschwister.filter(x => x.lieferant === p.lieferant && !x.istMuster && dabei(x) && kettlerBestellmass(x, st));
  const gruppen = gemeinsameZuschnitteAusModell(kettel, st);
  // Eindeutigkeit (Schutz aus Review #2935) zaehlt ueber ALLE Kettel-Positionen dieser Bestellung beim Lieferanten,
  // nicht nur ueber die Auswahl; eine Gruppe ist ein Stueck.
  const alle = geschwister.filter(x => x.lieferant === p.lieferant && !x.istMuster && kettlerBestellmass(x, st));
  const stuecke = alle.filter(x => !gruppen.has(x.lineItemId)).length + new Set([...gruppen.values()].map(b => b.mitglieder[0].lineItemId)).size;
  return kettlerBestellmass(p, st, { einzige: stuecke === 1, gemeinsam: gruppen.get(p.lineItemId) ?? null });
}

/**
 * Zuschnitt einer Position mit gespeichertem gemeinsamem Bestellmass fuer Kettler und Abholer: immer das Gruppenmass und die
 * Lage zeigen (so wurde bestellt), nie still neu rechnen. Fehlen Mitglieder (zurueckgesetzt oder in anderer Nachricht), steht
 * eine Warnung im Text. `vorhanden(id)` sagt, ob ein Mitglied in dieser Nachricht steht und noch einen Status hat.
 */
export function zuschnittAusGruppenmass(z0, bm, vorhanden) {
  if (!z0 || z0.fehler || bm?.gemeinsam !== true || !bm.gruppeIds?.length) return z0;
  const fehlend = bm.gruppeIds.filter(id => !vorhanden(id));
  const warnung = fehlend.length ? ` ACHTUNG: ${fehlend.length} von ${bm.gruppeIds.length} Teilen dieser Gruppe sind nicht (mehr) bestellt oder nicht in dieser Nachricht – geliefert wird trotzdem das ganze Stück, bitte bei uns nachfragen.` : '';
  return { ...z0, gemeinsam: true, gruppe: bm.gruppeIds[0], rolleCm: bm.bestellt.b, laengeCm: bm.bestellt.l, lfm: bm.lfm ?? bm.bestellt.l / 100,
    zuschnitt: `Teil des gemeinsamen Stücks ${bm.bestellt.b} × ${bm.bestellt.l} cm (${bm.mitglieder?.length || bm.gruppeIds.length} Teppiche in einem Stück, erst auseinanderschneiden)${bm.lage ? ` – ${bm.lage}` : ''}.${warnung}`.replace(/\.\./g, '.') };
}

/**
 * Lage eines Teppichs im gemeinsamen Stueck (cm von der linken Kante und vom Anfang des Stuecks), fuer Kettler und Abholer.
 * Gehoeren zu einer Position mehrere Stuecke (Menge > 1), steht jeder Platz drin - nicht nur der erste (Issue #3050).
 */
export function schnittLage(b, lineItemId) {
  const plaetze = b.plan.plaetze.filter(x => b.stuecke[x.i]?.lineItemId === lineItemId);
  if (!plaetze.length) return null;
  const text = x => `${x.x} cm von links, ${x.y} cm vom Anfang, Platz ${x.quer} × ${x.laengs} cm`;
  if (plaetze.length === 1) return `Lage: ${text(plaetze[0])}`;
  return `Lage (${plaetze.length} Stück): ${plaetze.map((x, i) => `${i + 1}. ${text(x)}`).join('; ')}`;
}

/** Fertigmass (Breite, Laenge in cm) aus der Ausfuehrung, ohne Kettelpuffer. */
function fertigMasse(p) {
  const z = kettelZuschnitt(p.ausfuehrung);
  return z ? { w: z.breiteCm - KETTEL_PUFFER_CM, l: z.laengeCm - KETTEL_PUFFER_CM } : { w: 0, l: 0 };
}

/** Hinweis ueber den Positionen, sobald eine Referenz ein Kettelmass traegt (Benutzer 09.12.2026). */
export const INFO_KETTLER_HINWEIS = 'Hinweis: „Info Kettler“ in der Referenz ist das Fertigmaß für unseren Kettler, nur zur Kennzeichnung – bitte nicht ketteln. '
  + 'Geschnitten und berechnet wird nur das Bestellmaß. Alle Maße in cm.';

const ohneCm = t => String(t).replace(/\s*cm$/u, '').replace(/^Ø\s*/u, '').replace(/\s*×\s*/u, 'x');

/**
 * Referenz fuer das Etikett auf dem Kettler-Weg (Benutzer 09.12.2026): Kommission und Positionsnummer der
 * Shopify-Bestellung ("#1292-1"), getrennt davon das Kettelmass fuer unseren Kettler ("Info Kettler 200x300").
 * Das Kettelmass ist immer das Fertigmass aus zuschnittFuer() - nie das Zuschnitt-/Bestellmass.
 * Rund: "Info Kettler 200 rund", Oval: "Info Kettler 200x300 oval". Ohne lesbares Fertigmass nur die Nummer.
 */
export function etikettReferenz(p, z) {
  if (!p?.orderName) return null;
  const nummer = p.positionNr ? `${p.orderName}-${p.positionNr}` : p.orderName;
  if (!z || z.fehler || !z.fertig) return nummer;
  const rund = String(z.fertig).startsWith('Ø');
  const form = String(z.form ?? '').toLowerCase();
  const zusatz = rund ? ' rund' : form && form !== 'rechteck' ? ` ${form}` : '';
  return `${nummer} Info Kettler ${ohneCm(z.fertig)}${zusatz}`;
}

/**
 * Bestellmass einer Kettler-Position fuer den Vermerk "bestellt" (Issue #2927): dieselbe Rechnung wie die Bestellmail
 * (zuschnittFuer, etikettReferenz). Nimmt die schlanke Position der Mail oder die Position aus dem Bestellmodell.
 * null, wenn nicht gekettelt oder kein lesbares Mass - dann bleibt die Pruefung "ungeprueft".
 * @param {object} p
 * @param {object} st   Stammdaten des Lieferanten (stammdatenFuer)
 * @param {{einzige?: boolean}} [o]  einzige Kettel-Position dieser Bestellung beim Lieferanten (Masse ohne Referenz eindeutig)
 */
export function kettlerBestellmass(p, st, { einzige = false, gemeinsam = null } = {}) {
  const wert = v => (geklaert(v) === null ? null : v);
  const q = {
    ...p,
    kollektion: p?.kollektion ?? wert(p?.einkauf?.lieferant_kollektion),
    grosshandelsname: p?.grosshandelsname ?? wert(p?.einkauf?.lieferant_produktname),
  };
  const z = zuschnittFuer(q, st);
  // Im Bestellmodell ist `menge` die Shopify-Menge (Massware: Flaeche in 0,01 m2), die Stueckzahl steht in `bestellmenge`.
  const stueck = Number(p?.bestellmenge ? p.bestellmenge.menge : q.menge) || 1;
  const bm = bestellmassAusZuschnitt(z, { referenz: etikettReferenz(q, z), stueck });
  if (bm && gemeinsam) {
    // Gemeinsamer Zuschnitt: bestellt wird EIN Stueck fuer alle Mitglieder; die Fertigmasse der Mitglieder sind kein Fehler.
    const refs = gemeinsam.mitglieder.map(m => etikettReferenz(m, zuschnittFuer(m, st))).filter(Boolean).map(r => r.split(' ')[0]);
    const mitglieder = gemeinsam.stuecke.map(s => ({ b: s.w, l: s.l }));
    return { ...bm, bestellt: { b: gemeinsam.plan.rolleCm, l: gemeinsam.plan.laengeCm }, volleBreite: true, lfm: gemeinsam.plan.lfm,
      text: `gemeinsamer Zuschnitt ${gemeinsam.plan.rolleCm} × ${gemeinsam.plan.laengeCm} cm`, ...(einzige ? { einzige: true } : {}), gemeinsam: true, gruppenRefs: refs, mitglieder,
      gruppeIds: gemeinsam.mitglieder.map(m => String(m.lineItemId)), lage: schnittLage(gemeinsam, p.lineItemId) };
  }
  return bm ? { ...bm, ...(einzige ? { einzige: true } : {}) } : null;
}

/** Der Lieferant kettelt selbst: das steht ausdruecklich in der Mail, damit nichts ungekettelt kommt. */
function fuerLieferantKettelt(p, wege) {
  if (wege[p.lineItemId] !== 'lieferant' || !wirdGekettelt(p.ausfuehrung)) return p;
  return { ...p, ausfuehrung: [...p.ausfuehrung, 'Bitte fertig gekettelt im Fertigmaß liefern.'] };
}

function wareMail(gruppe, { st, absender, statusAlle, adressen, jetzt, ziel, auswahl = null, automatisch = false, kettelwege = {}, kettelwegGewaehlt = false }) {
  const alle = (gruppe.positionen ?? []).filter(p => !auswahl || auswahl(p)).map(p => schlankePosition(p, statusAlle, jetzt));
  // Lagerware kommt nie in die Mail an den Lieferanten (#1995) - wie Muster aus eigenem Bestand.
  const ausLager = alle.filter(p => p.gruppe === 'zuBestellen' && p.lagerware);
  const offen = alle.filter(p => p.gruppe === 'zuBestellen' && !p.lagerware);
  // Die Kettler-Regel gilt auch fuer Ware, die der Lieferant sonst direkt zum Kunden schickt:
  // abgetrennte Positionen gehen an unseren Kettler (Issue #1453).
  const direkt = ZIEL_JE_AUFTRAG.has(gruppe.route) && !(automatisch && ziel === 'kettler');
  const kettler = absender?.kettelservice ?? null;
  // Regel des Inhabers (2026-10-14): Ware geht direkt an die Kunden, je Kommission mit
  // Anschrift. "laden" ist die seltene Ausnahme - per Umschalter im Dialog oder als
  // ware.lieferung in den Stammdaten. "kettler" nur per Umschalter (2026-10-19).
  // Baustellenlieferungen bleiben, wie sie sind.
  const lieferung = WARE_LIEFERUNG.includes(ziel) ? ziel : (st.ware.lieferung ?? 'kunde');
  const anKunden = !direkt && lieferung === 'kunde';
  const anKettler = !direkt && lieferung === 'kettler';
  // Kettler-Weg mit Abholung (ware.kettlerAbholort): Der Lieferant liefert nicht zum Kettler, er stellt die Ware
  // bei sich bereit. Wir holen ab und bringen sie selbst hin - alles Weitere am Kettler-Weg bleibt.
  const abholort = anKettler ? st.ware.kettlerAbholort ?? null : null;
  const zielAdresse = direkt ? adressen.get(gruppe.positionen?.[0]?.orderId) : anKettler ? kettler : absender?.lieferanschrift;
  const aufgenommen = [];
  const fehlt = [];
  for (const p of offen) {
    const gruende = [];
    if (gruppe.lieferant === UNGEKLAERT) gruende.push('Lieferant nicht zugeordnet');
    if (!p.artikelnummer) gruende.push('Artikelnummer beim Lieferanten fehlt');
    if (p.menge === null || !p.einheit) gruende.push(`Bestellmenge ungeklärt${p.mengeHinweis ? ` (${p.mengeHinweis})` : ''}`);
    if (direkt && !adresseOk(zielAdresse)) gruende.push('Lieferanschrift des Kunden fehlt');
    if (anKunden && !adresseOk(adressen.get(p.orderId))) gruende.push('Lieferanschrift des Kunden fehlt');
    if (anKettler && !adresseOk(kettler)) gruende.push('Anschrift unseres Kettelservice fehlt (Stammdaten absender.kettelservice)');
    if (anKettler) gruende.push(...kettelPufferGruende(p, st));
    if (gruende.length) fehlt.push(fehltEintrag(p, gruende)); else aufgenommen.push(p);
  }
  // Fuer den Dialog: Fertig- und Zuschnittmass je Teppich nebeneinander, direkt vor dem Senden.
  // Die Gruppen werden genau einmal berechnet (Issue #3050 Punkt 5): Dialog, Mailtext und Bestellmasse brauchen dieselben.
  // Nicht gekettelte Positionen haben nie einen Zuschnitt in voller Breite (zuschnittFuer), sind also nie Mitglied einer Gruppe.
  const buendel = anKettler ? gemeinsameZuschnitte(aufgenommen, st) : new Map();
  const buendelAlle = [...buendel.values()];
  const buendelVon = p => buendelAlle.find(b => b.mitglieder.some(m => m.lineItemId === p.lineItemId));
  const kettelPuffer = anKettler
    ? aufgenommen.map(p => ({ p, z: zuschnittFuer(p, st) })).filter(x => x.z && !x.z.fehler)
      .map(({ p, z }) => ({ orderName: p.orderName, lineItemId: p.lineItemId, titel: p.titel, fertigmass: z.fertig, zuschnittmass: z.zuschnitt,
        volleBreite: !!z.volleBreite, pufferCm: z.volleBreite ? z.pufferCm : KETTEL_PUFFER_CM,
        ...(buendelVon(p) ? { gemeinsam: true, zuschnittmass: `${buendelVon(p).plan.rolleCm} × ${buendelVon(p).plan.laengeCm} cm (gemeinsamer Zuschnitt, ${buendelVon(p).stuecke.length} Teppiche)` } : {}),
        // Ohne bekannte Rollenbreite kann der Server nicht pruefen, ob das Zuschnittmass passt.
        rolleUnbekannt: !z.volleBreite && !(Number(p.ausRolleCm) > 0) }))
    : [];
  const { anrede, gruss } = rahmen({ st, absender, anredeStandard: 'Sehr geehrte Damen und Herren,' });
  // Kurzfassung (Inhaber 07.12.2026): Einleitungszeile mit Ziel und Kundennummer, je Position vier Zeilen, ein Schlusssatz.
  // Infinitiv statt Sie/Du-Form, damit der Text fuer beide Anreden gilt. Die Kommission in der AB macht die automatische
  // Zuordnung moeglich (lib/lieferbelege.mjs) und steht deshalb immer im Schlusssatz; bei Abholung zaehlt statt des
  // Liefertags, ab wann die Ware bereitliegt ("abholbereit" liest die Belegablage).
  const kundennr = st.kundennummer ? ` Kd.-Nr. ${st.kundennummer}.` : '';
  const einleitung = direkt ? `bitte direkt ${gruppe.route === ROUTE.SUPPLIER_TO_SITE ? 'an die Baustelle' : 'an unseren Kunden'} liefern (Anschrift unten).`
    : anKunden ? 'bitte direkt an unsere Kunden liefern (Anschrift je Kommission unten).'
      : abholort ? `bitte zur Abholung bereitlegen (${abholort}), nicht liefern.`
        : anKettler ? 'bitte an unseren Kettelservice liefern (Anschrift unten).'
          : adresseOk(zielAdresse) ? 'bitte an unsere Lieferanschrift (unten) liefern.' : 'bitte an unsere bekannte Geschäftsadresse liefern.';
  const bestaetigen = abholort ? 'Bitte die Referenz je Stück vollständig aufs Etikett schreiben; Bestätigung mit Referenz und Tag, ab dem die Ware abholbereit ist.'
    : anKettler ? 'Bitte die Referenz je Stück vollständig aufs Etikett schreiben; Bestätigung mit Liefertermin und Referenz.'
      : 'Bitte mit Liefertermin und unserer Kommission bestätigen.';
  const zeilen = [anrede, '', `${einleitung}${kundennr}`, ''];
  const nachBezeichnung = st.ware.nachBezeichnung;
  if (anKunden) {
    // Je Kommission ein Block: Anschrift (mit Telefon fuer die Spedition), darunter die Positionen.
    const jeAuftrag = new Map();
    for (const p of aufgenommen) { if (!jeAuftrag.has(p.orderId)) jeAuftrag.set(p.orderId, []); jeAuftrag.get(p.orderId).push(p); }
    let nr = 0;
    for (const [orderId, liste] of jeAuftrag) {
      zeilen.push(`Kommission ${liste[0].orderName} – Lieferanschrift:`, ...adressZeilen(adressen.get(orderId), { telefon: true }).map(z => `   ${z}`), '');
      for (const p of liste) { nr += 1; zeilen.push(...warenPositionsZeilen(fuerGlsPaket(fuerLieferantKettelt(p, kettelwege)), nr, { mitKunde: false, nachBezeichnung }), ''); }
    }
  } else if (anKettler) {
    // Ketteln macht der Kettelservice - der Lieferant schneidet nur zu. Bei Shop-Bestellungen geht
    // kein Kundenname mit: der Kettler ordnet ueber die Bestellnummer zu. Laden-Auftraege tragen dagegen immer
    // "AG<Nummer> <Kundenname>" als Kommission, auch hier und im Betreff (p.kommission, Inhaber 25.12.2026).
    // Referenz je Position mit Kettelmass fuer den Kettler (Benutzer 09.12.2026); vorher aus der Originalposition rechnen,
    // fuerKettler() ersetzt das Fertigmass durch das Zuschnittmass.
    const refs = aufgenommen.map(p => etikettReferenz(p, zuschnittFuer(p, st)));
    if (refs.some(r => r?.includes('Info Kettler'))) zeilen.push(INFO_KETTLER_HINWEIS, '');
    // Gemeinsamer Zuschnitt (Inhaber 14.12.2026): ein Stueck je Bestellung/Ware/Farbe statt je Teppich einzeln.
    const imBuendel = new Set([...buendel.values()].flatMap(b => b.mitglieder.map(m => m.lineItemId)));
    let nr = 0;
    aufgenommen.forEach((p, i) => {
      const b = buendel.get(p.lineItemId);
      if (b) {
        nr += 1;
        zeilen.push(...gemeinsamerBlock(b, nr, { nachBezeichnung, refs: b.mitglieder.map(m => refs[aufgenommen.indexOf(m)]) }), '');
      } else if (!imBuendel.has(p.lineItemId)) {
        nr += 1;
        zeilen.push(...warenPositionsZeilen(fuerKettler(p, st), nr, { mitKunde: false, nachBezeichnung, referenz: refs[i] }), '');
      }
    });
  } else {
    const mitGls = direkt && gruppe.route !== ROUTE.SUPPLIER_TO_SITE;
    aufgenommen.forEach((p, i) => { const q = fuerLieferantKettelt(p, kettelwege); zeilen.push(...warenPositionsZeilen(mitGls ? fuerGlsPaket(q) : q, i + 1, { nachBezeichnung }), ''); });
  }
  const glsZahl = anKunden || (direkt && gruppe.route !== ROUTE.SUPPLIER_TO_SITE) ? aufgenommen.filter(p => p.glsPaket).length : 0;
  // Anschrift bleibt vollstaendig (Spedition braucht sie samt Telefon); abholort steht schon in der Einleitung -
  // keine Anschrift des Kettlers, sonst liefert der Lieferant doch dorthin und berechnet Fracht.
  if (direkt) {
    if (adresseOk(zielAdresse)) zeilen.push(gruppe.route === ROUTE.SUPPLIER_TO_SITE ? 'Lieferung direkt an die Baustelle:' : 'Lieferung direkt an unseren Kunden:', ...adressZeilen(zielAdresse, { telefon: true }), '');
  } else if (anKunden) {
    // Ein Paket wird nicht avisiert; die Bitte gilt nur, solange etwas per Spedition kommt.
    if (glsZahl < aufgenommen.length || !aufgenommen.length) zeilen.push(glsZahl ? 'Bitte die übrige Ware vor der Anlieferung telefonisch avisieren.' : 'Bitte vor der Anlieferung telefonisch avisieren.', '');
  } else if (anKettler && !abholort) {
    if (adresseOk(kettler)) zeilen.push('Lieferung an unseren Kettelservice:', ...adressZeilen(kettler, { telefon: true }), '');
  } else if (!abholort && adresseOk(zielAdresse)) {
    zeilen.push('Lieferanschrift:', ...adressZeilen(zielAdresse), '');
  }
  // Fakturasperre nur bei anderer Ware als Rollenware: bei Teppichboeden sind die Preise beim Lieferanten hinterlegt (Inhaber 07.12.2026).
  const fakturasperre = Boolean(st.ware.fakturasperre) && !(aufgenommen.length > 0 && aufgenommen.every(p => p.rollenware));
  if (fakturasperre) zeilen.push(FAKTURASPERRE_TEXT);
  // Inhaber 09.12.2026: Rollenware immer auf die kurze Seite rollen - bei Lieferung an Kunden, an uns und zum Kettler.
  if (aufgenommen.some(p => p.rollenware)) zeilen.push(KURZE_SEITE_TEXT);
  if (glsZahl) zeilen.push(GLS_SCHLUSS_TEXT);
  zeilen.push(bestaetigen, '', gruss);
  const betreff = ['Bestellung', st.kundennummer ? `Kd.-Nr. ${st.kundennummer}` : null, abholort ? `Abholung ${abholort}` : anKettler ? 'Lieferung an Kettelservice' : null, kurzListe(aufgenommen.map(p => p.kommission ?? p.orderName))].filter(Boolean).join(' – ');
  // Vorschlag fuer den Dialog: welche offenen Positionen sich fuer den Kettler anbieten.
  const kettlerVorschlag = !ZIEL_JE_AUFTRAG.has(gruppe.route) && adresseOk(kettler)
    ? offen.map(p => ({ p, grund: kettlerGrund(p, adressen.get(p.orderId)) })).filter(x => x.grund)
      .map(({ p, grund }) => ({ orderId: p.orderId, orderName: p.orderName, lineItemId: p.lineItemId, titel: p.titel, grund }))
    : [];
  return fertigeMail({
    st, art: 'ware', an: st.ware.mail, betreff, zeilen, aufgenommen, fehlt,
    extra: {
      gruppe: gruppe.schluessel,
      route: geklaert(gruppe.route),
      lieferziel: direkt ? (gruppe.route === ROUTE.SUPPLIER_TO_SITE ? 'baustelle' : 'kunde') : anKunden ? 'kunde' : anKettler ? 'kettler' : 'laden',
      // Nur Ware, die sonst in den Laden geht, kann im Dialog umgeschaltet werden.
      // Bei Direktversand ist das Ziel fest - auch die nach der Regel abgetrennte Kettler-Mail
      // (#1453) wird nicht umgeschaltet, sonst faellt sie zurueck in den Direktversand.
      zielWaehlbar: !ZIEL_JE_AUFTRAG.has(gruppe.route),
      // Kettler nur anbieten, wenn seine Anschrift in den privaten Stammdaten steht.
      kettlerMoeglich: !ZIEL_JE_AUFTRAG.has(gruppe.route) && adresseOk(kettler),
      kettlerVorschlag,
      // Nach der Regel "gekettelt zum Kettler" abgetrennt, nicht von Hand gewaehlt.
      kettlerAutomatisch: automatisch,
      // Im Dialog je Teppich gewaehlt statt nach der Regel (Inhaber 2026-11-03).
      kettelwegGewaehlt,
      kettelnBeimLieferanten: !anKettler && aufgenommen.some(p => kettelwege[p.lineItemId] === 'lieferant' && wirdGekettelt(p.ausfuehrung)),
      kettelPuffer,
      // Bestellmass je Position fuer den Vermerk "bestellt" (Pruefung von AB und Lieferschein, Issue #2927).
      bestellmasse: anKettler ? (() => {
        const kettel = aufgenommen.filter(p => wirdGekettelt(p.ausfuehrung));
        const gruppeVon = new Map();
        for (const b of buendel.values()) for (const m of b.mitglieder) gruppeVon.set(m.lineItemId, b);
        // Bestellstuecke je Bestellung: ein gemeinsamer Zuschnitt zaehlt einmal (Eindeutigkeit fuer Masse ohne Referenz).
        const stuecke = id => kettel.filter(x => x.orderId === id && !gruppeVon.has(x.lineItemId)).length + new Set(kettel.filter(x => x.orderId === id && gruppeVon.has(x.lineItemId)).map(x => gruppeVon.get(x.lineItemId).mitglieder[0].lineItemId)).size;
        return Object.fromEntries(kettel.map(p => [p.lineItemId, kettlerBestellmass(p, st, { einzige: stuecke(p.orderId) === 1, gemeinsam: gruppeVon.get(p.lineItemId) ?? null })]).filter(([id, bm]) => id && bm));
      })() : {},
      // Kettler-Weg mit Abholung: Ort, an dem wir die Ware beim Lieferanten holen (sonst null = er liefert zum Kettler).
      abholort,
      // Nur wenn die Bitte in dieser Mail steht (bei reiner Rollenware entfaellt sie).
      fakturasperre,
      // Zum Kettler oder auf die Baustelle ist der Weg schon entschieden.
      bezugsweg: anKettler || gruppe.route === ROUTE.SUPPLIER_TO_SITE ? { nah: [], weit: [] } : bezugswegHinweis(offen, adressen),
      bereitsBestellt: alle.length - offen.length - ausLager.length,
      ohneBestellung: ausLager.map(p => fehltEintrag(p, ['aus eigenem Lager – nicht bestellen'])),
    },
  });
}

/** Muster, die nicht beim Lieferanten bestellt werden (eigenes Musterlager, Zuschnitt aus der Rolle). */
const MUSTER_OHNE_LIEFERANT = new Set([ROUTE.SAMPLE_STOCK, ROUTE.SAMPLE_CUT]);

function ohneBestellungGrund(p) {
  if (p.restposten === true && !p.musterLager) return 'Restposten – liegt bei uns im Laden, Muster wird selbst zugeschnitten und von uns verschickt';
  if (p.musterLager && p.musterHerkunft !== HERKUNFT.VORBEI) return `aus dem Musterlager${p.musterLager.ort ? ` (${p.musterLager.ort})` : ''} – wird von uns verschickt`;
  if (p.musterHerkunft === HERKUNFT.VORBEI) return 'aus eigenem Bestand – wird persönlich vorbeigebracht';
  if (p.musterHerkunft === HERKUNFT.VERSAND) return 'aus eigenem Bestand – wird von uns verschickt';
  return p.route === ROUTE.SAMPLE_CUT ? 'Muster wird selbst zugeschnitten' : 'Muster aus dem eigenen Musterlager';
}

function musterMail(gruppen, { st, absender, statusAlle, adressen, jetzt, ziel }) {
  const alle = gruppen.flatMap(g => g.positionen ?? []).map(p => schlankePosition(p, statusAlle, jetzt));
  const offen = alle.filter(p => p.gruppe === 'zuBestellen');
  const lieferung = MUSTER_LIEFERUNG.includes(ziel) ? ziel : st.muster.lieferung;
  const aufgenommen = [];
  const fehlt = [];
  const ohneBestellung = [];
  for (const p of offen) {
    if (p.ohneLieferant || MUSTER_OHNE_LIEFERANT.has(p.route)) { ohneBestellung.push(fehltEintrag(p, [ohneBestellungGrund(p)])); continue; }
    const gruende = [];
    if (!p.artikelnummer) gruende.push('Artikelnummer beim Lieferanten fehlt');
    if (!(p.menge > 0)) gruende.push('Anzahl fehlt');
    if (!lieferung) gruende.push('Lieferziel für Muster nicht festgelegt (Stammdaten muster.lieferung oder ziel=kunde|laden)');
    else if (lieferung === 'kunde' && !adresseOk(adressen.get(p.orderId))) gruende.push('Lieferanschrift des Kunden fehlt');
    if (gruende.length) fehlt.push(fehltEintrag(p, gruende)); else aufgenommen.push(p);
  }
  const person = st.muster.ansprechperson;
  const { anrede, gruss } = rahmen({ st, absender, anredeStandard: person ? `Guten Tag ${person},` : 'Sehr geehrte Damen und Herren,' });
  const du = st.mail.duzen;
  const zeilen = [anrede, '', du ? 'bitte schick uns folgende Muster:' : 'bitte senden Sie uns folgende Muster:', ''];
  if (st.kundennummer) zeilen.push(`Unsere Kundennummer: ${st.kundennummer}`, '');
  const nachBezeichnung = st.muster.nachBezeichnung;
  const musterZeile = (p, nr) => {
    const z = positionsZeilen({ ...p, mengeText: `${p.menge} Muster` }, nr, { nachBezeichnung });
    return lieferung === 'kunde' ? z.filter(t => !t.startsWith('   Kommission:')) : z;
  };
  if (lieferung === 'kunde') {
    zeilen[2] = du ? 'bitte schick folgende Muster direkt an unsere Kunden:' : 'bitte senden Sie folgende Muster direkt an unsere Kunden:';
    const jeAuftrag = new Map();
    for (const p of aufgenommen) { if (!jeAuftrag.has(p.orderId)) jeAuftrag.set(p.orderId, []); jeAuftrag.get(p.orderId).push(p); }
    let nr = 0;
    for (const [orderId, liste] of jeAuftrag) {
      zeilen.push(`Lieferanschrift (Kommission ${liste[0].orderName}):`, ...adressZeilen(adressen.get(orderId)), '');
      for (const p of liste) { nr += 1; zeilen.push(...musterZeile(p, nr)); }
      zeilen.push('');
    }
  } else {
    // An den Laden: bewusst kurz - eine Zeile je Muster, ohne Kommission, ohne
    // Anschrift und ohne unsere Shop-Namen, die der Lieferant nicht kennt
    // (Inhaberentscheidung 2026-10-01). Auch kein Farbname: es sind unsere Shop-Farbwoerter -
    // die Bezeichnung des Herstellers (muster.nachBezeichnung) ist dagegen seine eigene.
    for (const p of aufgenommen) {
      zeilen.push(`${p.menge}× ${artikelKopf(p, { nachBezeichnung })}`);
    }
    zeilen.push('');
  }
  zeilen.push('Vielen Dank.', '', gruss);
  const stueck = aufgenommen.reduce((s, p) => s + Number(p.menge || 0), 0);
  const betreff = lieferung !== 'kunde' ? 'Musterbestellung' : ['Musterbestellung', st.kundennummer ? `Kd.-Nr. ${st.kundennummer}` : null, `${stueck} Muster`, kurzListe(aufgenommen.map(p => p.orderName))].filter(Boolean).join(' – ');
  return fertigeMail({
    st, art: 'muster', an: st.muster.mail, betreff, zeilen, aufgenommen, fehlt,
    extra: { gruppe: null, route: 'MUSTER', lieferziel: lieferung ?? null, bereitsBestellt: alle.length - offen.length, ohneBestellung },
  });
}

/** Gilt die Kettler-Regel fuer diese Gruppe? Ein Ziel aus dem Dialog geht ihr vor. */
function kettelRegelGilt(gruppe, kontext) {
  // Auch Direktversand des Lieferanten (#1453); nur Baustellenlieferungen bleiben, wie sie sind.
  // Ein Ziel aus dem Dialog gilt nur fuer waehlbare Gruppen - Direktversand behaelt die Regel.
  const zielGilt = Boolean(kontext.ziel) && !ZIEL_JE_AUFTRAG.has(gruppe.route);
  return !zielGilt && adresseOk(kontext.absender?.kettelservice) && gruppe.route !== ROUTE.SUPPLIER_TO_SITE;
}

/** Nur offene Positionen: schon Bestelltes (auch von vor der Regel) bleibt in der normalen Mail. */
const istOffen = (p, kontext) => { const s = schlankePosition(p, kontext.statusAlle, kontext.jetzt); return s.gruppe === 'zuBestellen' && !s.lagerware; };

/**
 * Nur bei Direktversand: nur dort heisst "Lieferant kettelt" sicher auch "direkt an den Kunden",
 * in der Mail und im Auftragsfluss. Andere Ware waehlt ihr Ziel weiter mit den Knoepfen im Dialog.
 */
function kettelnJeFall(gruppe, kontext) {
  return gruppe.route === ROUTE.SUPPLIER_DIRECT && kontext.st.ware.kettelnMoeglich && kettelRegelGilt(gruppe, kontext);
}

/** Teppich, bei dem vor der Bestellung zu entscheiden ist, wer kettelt. Ohne Fertigmass gibt es keinen Zuschnitt. */
function kettelwegFaellig(p, gruppe, kontext) {
  return kettelnJeFall(gruppe, kontext) && wirdGekettelt(p.ausfuehrung) && kuerzereSeiteCm(p.ausfuehrung) !== null && istOffen(p, kontext);
}

function kettelwegFrage(p, gruppe, kontext) {
  const pos = schlankePosition(p, kontext.statusAlle, kontext.jetzt);
  return { orderId: pos.orderId, orderName: pos.orderName, lineItemId: pos.lineItemId, titel: pos.titel, farbe: pos.farbe,
    fertigmass: kettelZuschnitt(pos.ausfuehrung)?.fertig ?? null, empfehlung: kettelwegEmpfehlung(pos), wahl: kontext.kettelwege[pos.lineItemId] ?? null };
}

/**
 * Ware einer Gruppe als Mail(s). Ohne gewaehltes Ziel gilt die Regel des Inhabers (2026-10-19):
 * gekettelte Massteppiche gehen in eine eigene Mail an unseren Kettler, der Rest wie bisher.
 * Ein Ziel aus dem Dialog (Kunden/Laden/Kettler) gilt dagegen fuer die ganze Gruppe.
 * Kettelt der Lieferant auch selbst, entscheidet der Dialog je Teppich (2026-11-03): bis dahin
 * steht der Teppich in keiner Mail, damit nichts versehentlich auf dem falschen Weg bestellt wird.
 */
function wareMailsFuer(gruppe, kontext) {
  if (!kettelRegelGilt(gruppe, kontext)) return [wareMail(gruppe, kontext)];
  const jeFall = kettelnJeFall(gruppe, kontext);
  const positionen = gruppe.positionen ?? [];
  const faellig = p => kettelwegFaellig(p, gruppe, kontext);
  const zumKettler = p => (jeFall ? faellig(p) && kontext.kettelwege[p.lineItemId] === 'kettler' : kettlerAutomatisch(p) && istOffen(p, kontext));
  const unentschieden = p => faellig(p) && !KETTELWEGE.includes(kontext.kettelwege[p.lineItemId]);
  const wartet = positionen.some(unentschieden);
  const mitKettler = positionen.some(zumKettler);
  if (!mitKettler && !wartet) return [wareMail(gruppe, kontext)];
  const rest = p => !zumKettler(p) && !unentschieden(p);
  const mails = mitKettler ? [wareMail(gruppe, { ...kontext, ziel: 'kettler', auswahl: zumKettler, automatisch: true, kettelwegGewaehlt: jeFall })] : [];
  // Wartet noch ein Teppich auf die Wahl, zeigt eine Mail ohne Offenes nur "nichts zu bestellen".
  if (positionen.some(p => rest(p) && (!wartet || istOffen(p, kontext)))) mails.push(wareMail(gruppe, { ...kontext, auswahl: rest }));
  return mails;
}

export class LieferantenFehler extends Error {}

/**
 * Fertige Bestellung(en) fuer einen Lieferanten - nur Text, es wird nichts gesendet.
 *
 * @param {object} p
 * @param {object} p.modell        aus bestelluebersicht.aufbereiten()
 * @param {string} p.lieferant     Kennung (z. B. "A")
 * @param {'ware'|'muster'} [p.art]
 * @param {string} [p.gruppe]      nur Ware: Gruppenschluessel "<lieferant>|<route>|<lieferziel>"; ohne Angabe alle Gruppen
 * @param {'kunde'|'laden'|'kettler'} [p.ziel] Muster: ueberstimmt muster.lieferung aus den Stammdaten;
 *                                 Ware: ueberstimmt ware.lieferung (Standard 'kunde' - direkt an die Kunden);
 *                                 'kettler' nur fuer Ware (Anschrift aus absender.kettelservice)
 * @param {string} [p.kettelwege]  nur Ware: Wahl je Teppich, siehe leseKettelwege()
 * @returns {{lieferant:string, name:string, art:string, mails:object[]}}
 */
export function bestellmail({ modell, lieferant, art = 'ware', gruppe = null, ziel = null, kettelwege = '', statusAlle = {}, stammdaten = null, jetzt = new Date() } = {}) {
  const id = kennung(lieferant);
  if (!id) throw new LieferantenFehler('lieferant ist Pflicht');
  if (!['ware', 'muster'].includes(art)) throw new LieferantenFehler('art muss "ware" oder "muster" sein');
  if (ziel && !(art === 'ware' ? WARE_LIEFERUNG : MUSTER_LIEFERUNG).includes(ziel)) {
    throw new LieferantenFehler(art === 'ware' ? 'ziel muss "kunde", "laden" oder "kettler" sein' : 'ziel muss "kunde" oder "laden" sein');
  }
  const st = stammdatenFuer(stammdaten, id);
  const kontext = { st, absender: stammdaten?.absender ?? null, statusAlle, adressen: kundenAdressen(modell), jetzt, ziel, kettelwege: leseKettelwege(kettelwege) };
  let mails;
  let fragen = [];
  if (art === 'muster') {
    const gruppen = (modell?.musterGruppen ?? []).filter(g => g.lieferant === id);
    mails = gruppen.length ? [musterMail(gruppen, kontext)] : [];
  } else {
    const gruppen = (modell?.gruppen ?? []).filter(g => g.lieferant === id && (!gruppe || g.schluessel === gruppe));
    if (gruppe && !gruppen.length) throw new LieferantenFehler('Gruppe nicht gefunden - Bestelldaten evtl. inzwischen aktualisiert');
    mails = gruppen.flatMap(g => wareMailsFuer(g, kontext));
    fragen = gruppen.flatMap(g => (g.positionen ?? []).filter(p => kettelwegFaellig(p, g, kontext)).map(p => kettelwegFrage(p, g, kontext)));
  }
  // Mails ohne offene Position (alles schon bestellt) bleiben sichtbar, aber leer - so
  // sieht die Oberflaeche "nichts mehr zu bestellen" statt eines Fehlers.
  return { lieferant: id, name: st.name, art, automatischGesendet: false, mails, kettelwege: fragen };
}

// ------------------------------------------------------ Schnellzugriff (Lexikon)

/**
 * Kuerzel aus dem Lexikon: der Export fuehrt "B", aeltere Daten "Lieferant B". null, wenn
 * daraus keine gueltige Kennung wird (leer, UNGEKLAERT, Freitext).
 */
export function kennungAusLexikon(wert) {
  const k = kennung(String(wert ?? '').trim().replace(/^lieferant\s+/i, ''));
  return k && k !== UNGEKLAERT && KENNUNG_RE.test(k) ? k : null;
}

function schnellMail(st, art, artikel, absender) {
  const { anrede, gruss } = rahmen({ st, absender, anredeStandard: 'Sehr geehrte Damen und Herren,' });
  const nr = geklaert(artikel.artikelnummer);
  const farbe = geklaert(artikel.farbnummer);
  const kopf = [nr ? `Art.-Nr. ${nr}` : null, farbe ? `Farb-Nr. ${farbe}` : null].filter(Boolean).join(' · ');
  // Nur die Bezeichnung des Lieferanten - unsere Shop-Namen kennt er nicht (wie musterMail).
  const bezeichnung = geklaert(artikel.produktname);
  const zeilen = [anrede, ''];
  if (art === 'muster') {
    zeilen.push(st.mail.duzen ? 'bitte schick uns folgendes Muster:' : 'bitte senden Sie uns folgendes Muster:', '');
    if (st.kundennummer) zeilen.push(`Unsere Kundennummer: ${st.kundennummer}`, '');
    zeilen.push(`1× ${kopf || bezeichnung || ''}`.trim(), '', 'Vielen Dank.', '', gruss);
  } else {
    zeilen.push('wir bestellen folgende Ware:', '');
    if (st.kundennummer) zeilen.push(`Unsere Kundennummer: ${st.kundennummer}`, '');
    if (kopf) zeilen.push(kopf);
    if (bezeichnung) zeilen.push(kopf ? `   ${bezeichnung}` : bezeichnung);
    // Menge und Anschrift kennt das Lexikon nicht - leer zum Ausfuellen, nie geraten.
    zeilen.push(`${kopf || bezeichnung ? '   ' : ''}Menge: `, '', 'Lieferanschrift: ', '',
      st.mail.duzen ? 'Bitte bestätige uns den Auftrag mit dem voraussichtlichen Liefertermin.' : 'Bitte bestätigen Sie uns den Auftrag mit dem voraussichtlichen Liefertermin.', '', gruss);
  }
  const betreff = [art === 'muster' ? 'Musterbestellung' : 'Bestellung', st.kundennummer ? `Kd.-Nr. ${st.kundennummer}` : null, nr ? `Art.-Nr. ${nr}` : null].filter(Boolean).join(' – ');
  const text = zeilen.join('\n');
  return { an: st[art].mail, betreff, text, mailto: mailtoLink({ an: st[art].mail, betreff, text }).mailto };
}

/**
 * Schnellzugriff zum Lieferanten fuer eine Lexikon-Variante, die weder einen Direkt- noch einen
 * Suchlink hat (Auftrag des Inhabers: bei Ware und Mustern immer ein Weg zum Lieferanten). Manche
 * Lieferanten haben online keine Produktseiten - dann ist ihr Bestellweg aus den Stammdaten der
 * Schnellzugriff: Bestellmail (fertig mit Artikel- und Farbnummer), Portal oder Telefon, der
 * hinterlegte Hauptweg zuerst. Ohne Stammdaten bleibt `aktionen` leer und `hinweis` sagt, was
 * fehlt. Wie bestellmail(): Es wird nichts gesendet, und aus den Stammdaten gehen nur Kontakt
 * und Kundennummer hinaus.
 *
 * @param {object} stammdaten  Rueckgabe von leseStammdaten() (oder null)
 * @param {string} lieferant   Kuerzel aus dem Lexikon ("B" oder "Lieferant B")
 * @param {{artikel?:object, art?:'ware'|'muster'}} [opt]  artikel: { artikelnummer, farbnummer, produktname }
 * @returns {object|null} null, wenn kein Lieferant zugeordnet ist
 */
export function lexikonSchnellzugriff(stammdaten, lieferant, { artikel = {}, art = 'ware' } = {}) {
  const id = kennungAusLexikon(lieferant);
  if (!id) return null;
  const st = stammdatenFuer(stammdaten, id);
  const s = st[art];
  const reihenfolge = s.weg === 'portal' ? ['portal', 'mail', 'telefon'] : s.weg === 'telefon' ? ['telefon', 'mail', 'portal'] : ['mail', 'portal', 'telefon'];
  const aktionen = [];
  for (const weg of reihenfolge) {
    if (weg === 'mail' && s.mail) {
      aktionen.push({ weg, label: `${art === 'muster' ? 'Musterbestellung' : 'Bestellmail'} an ${st.name}`, ...schnellMail(st, art, artikel ?? {}, stammdaten?.absender ?? null) });
    }
    if (weg === 'portal' && s.portalUrl) aktionen.push({ weg, label: 'Im Portal bestellen', href: s.portalUrl });
    if (weg === 'telefon' && s.telefon) aktionen.push({ weg, label: 'Anrufen', nummer: s.telefon });
  }
  return {
    lieferant: id,
    name: st.name,
    art,
    weg: aktionen[0]?.weg ?? null,
    aktionen,
    kundennummer: st.kundennummer,
    // Nur mit Eintrag zeigt der Einkauf eine Lieferantenseite ("was fehlt?"); ohne Eintrag und
    // ohne offene Bestellung meldet er "nicht gefunden" - dann sagt der Hinweis, wer ihn anlegt.
    stammdatenEintrag: Boolean(stammdaten?.lieferanten?.[id]),
    hinweis: aktionen.length ? null
      : `${art === 'muster' ? 'Musterbestellweg' : 'Bestellweg'} von ${st.name} nicht hinterlegt – Mail, Portal oder Telefon in den Lieferanten-Stammdaten eintragen${stammdaten?.lieferanten?.[id] ? '' : ' (der Eintrag fehlt noch ganz – ihn legt der Inhaber am Büro-Mac an)'}.`,
  };
}

/**
 * Lexikon-Produkt mit Schnellzugriff an jeder Variante ohne Direkt- und Suchlink:
 * echte Varianten an `link.schnellzugriff` (Bestellweg Ware), Mustervarianten an
 * `original.schnellzugriff` (Bestellweg Muster). Varianten mit Link bleiben unveraendert;
 * das Exportobjekt selbst wird nicht veraendert.
 */
export function lexikonProduktMitSchnellzugriff(produkt, stammdaten) {
  if (!produkt) return produkt;
  const varianten = (produkt.varianten ?? []).map(v => {
    if (v.original) {
      const o = v.original;
      if (!o.gefunden || o.url || o.suchlink) return v;
      const sz = lexikonSchnellzugriff(stammdaten, o.lieferant, { artikel: o, art: 'muster' });
      return sz ? { ...v, original: { ...o, schnellzugriff: sz } } : v;
    }
    if (!v.link || v.link.status === 'vorhanden' || v.link.suchlink) return v;
    const sz = lexikonSchnellzugriff(stammdaten, v.einkauf?.lieferant, { artikel: v.einkauf ?? {}, art: 'ware' });
    return sz ? { ...v, link: { ...v.link, schnellzugriff: sz } } : v;
  });
  return { ...produkt, varianten };
}
