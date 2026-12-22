/**
 * Lokaler Auftragsfluss-Status je Bestellposition (Einkauf-Tab).
 *
 * Rein lokale Ablage unter $TP_PRIVAT_DIR/auftragsstatus.json - nie im
 * Repository, nie auf GitHub Pages. Schluessel ist orderId + lineItemId,
 * damit jede Position (nicht nur jeder Auftrag) einzeln durch den Ablauf
 * "Bestellt -> Geliefert an uns -> An Kunden raus -> Erledigt" laeuft.
 *
 * Schreiben ist atomar (tmp-Datei + rename) und schreibt bei jedem Aufruf
 * den ganzen Datensatz der Position neu - "last write wins" je Schluessel,
 * bewusst ohne Merge zwischen gleichzeitigen Schreibern auf denselben
 * Schluessel (siehe CLAUDE.md "Auftragsstatus").
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { darfWeiter, beschaffungsStand } from '../../docs/ai-dashboard/lib/beschaffung.mjs';
import { saubereAngaben, angabenGleich } from '../../docs/ai-dashboard/lib/ab-termin.mjs';
import { sauberesBestellmass, saubereMasse } from '../../docs/ai-dashboard/lib/kettel-masspruefung.mjs';

export const STATUS_ORDER = Object.freeze(['bestellt', 'geliefert', 'raus', 'erledigt']);

/**
 * Vermerk "ueber": welchen Weg die Ware geht (Lieferweg, docs/ai-dashboard/lib/lieferweg.mjs).
 * 'kettler' = Ware geht erst an unseren Kettelservice (#1453), 'kunde' = der Lieferant schickt
 * direkt an den Kunden: Muster (Herstellermuster, Lieferziel "Kunden" in der Bestellmail) oder
 * Ware mit Lieferziel Kunde/Baustelle, 'laden' = der Lieferant liefert zu uns (seit 06.11.2026),
 * 'lager' = wir schneiden aus eigener Lagerrolle zu und verschicken selbst (gesetzt von
 * "Zugeschnitten", setzeSelbstversand).
 *
 * Zum Vermerk 'kettler' kann `abholort` stehen (Text, Inhaber 05.12.2026): der Lieferant liefert nicht
 * an den Kettler, sondern stellt die Ware dort zur Abholung bereit - wir bringen sie selbst hin.
 * Gelesen wird er nur ueber kettlerAbholort() in docs/ai-dashboard/lib/lieferweg.mjs.
 */
export const UEBER_WERTE = Object.freeze(['kettler', 'kunde', 'laden', 'lager']);

/** Schritte vor dem Versand, die wir bei eigener Ware abhaken (Unterobjekt `selbstversand`). */
export const SELBST_SCHRITTE = Object.freeze(['zugeschnitten', 'gepackt']);

/**
 * Ungueltiges Unterobjekt `selbstversand`? Jeder Schritt ist null oder { am, von } (Text), "vorher"
 * ein Schritt oder null, "ueberVorher" (Vermerk vor "Zugeschnitten") einer aus UEBER_WERTE oder null.
 */
function selbstversandKaputt(sv) {
  if (sv == null) return false;
  if (typeof sv !== 'object' || Array.isArray(sv)) return true;
  return Object.entries(sv).some(([k, v]) => {
    if (!SELBST_SCHRITTE.includes(k)) return true;
    if (v == null) return false;
    if (typeof v !== 'object' || Array.isArray(v) || typeof v.am !== 'string' || typeof v.von !== 'string') return true;
    return (v.vorher != null && !STATUS_ORDER.includes(v.vorher)) || (v.ueberVorher != null && !UEBER_WERTE.includes(v.ueberVorher));
  });
}

/**
 * Ungueltiges Unterobjekt `herstellerVersand`? Vom Menschen bestaetigt: der Hersteller hat das Muster
 * verschickt ({ am, von, quelle }, alles Text). Eine Bestellung allein ist kein Versandnachweis.
 */
function herstellerVersandKaputt(hv) {
  if (hv == null) return false;
  return typeof hv !== 'object' || Array.isArray(hv) || typeof hv.am !== 'string' || typeof hv.von !== 'string' || (hv.quelle != null && typeof hv.quelle !== 'string');
}

/** Belegvermerke des Postfach-Dienstes (setzeBelegvermerke): je Art ein Vermerk, dazu die Liste zurueckgenommener. */
export const BELEG_ARTEN = Object.freeze(['ab', 'rechnung', 'versand']);
/** Unter diesem Namen steht der Dienst im Verlauf - er ist nie die "zuletzt handelnde Person". */
export const BELEG_ACTOR = 'Belegdienst';
const BELEG_WORT = Object.freeze({ ab: 'AB', rechnung: 'Rechnung', versand: 'Versandmeldung' });

function belegvermerkeKaputt(bv) {
  if (bv == null) return false;
  if (typeof bv !== 'object' || Array.isArray(bv)) return true;
  if (bv.zurueck != null && (!Array.isArray(bv.zurueck) || bv.zurueck.some(z => typeof z !== 'string'))) return true;
  return BELEG_ARTEN.some((art) => {
    const v = bv[art];
    if (v == null) return false;
    if (typeof v !== 'object' || Array.isArray(v) || typeof v.belegId !== 'string' || typeof v.datum !== 'string' || v.quelle !== 'beleg') return true;
    if (v.liefertermin != null && !gueltigerTag(v.liefertermin)) return true;
    if (v.angaben != null && (typeof v.angaben !== 'object' || Array.isArray(v.angaben))) return true;
    if (v.gesperrt != null && (typeof v.gesperrt !== 'object' || Array.isArray(v.gesperrt))) return true;
    return v.vorschlag != null && (typeof v.vorschlag !== 'object' || Array.isArray(v.vorschlag) || typeof v.vorschlag.entscheidung !== 'string');
  });
}

const gueltigerTag = t => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t) && Number.isFinite(Date.parse(t)) && new Date(t).toISOString().slice(0, 10) === t;

export const STATUS_LABEL = Object.freeze({
  bestellt: 'Bestellt',
  geliefert: 'Geliefert an uns',
  raus: 'An Kunden raus',
  erledigt: 'Erledigt',
});

/** Filtergruppen fuer die Uebersicht: offen / bestellt / unterwegs / erledigt. */
export function filterGruppe(status) {
  if (!status) return 'offen';
  if (status === 'bestellt') return 'bestellt';
  if (status === 'geliefert' || status === 'raus') return 'unterwegs';
  if (status === 'erledigt') return 'erledigt';
  return 'offen';
}

export function positionKey(orderId, lineItemId) {
  const o = String(orderId ?? '').trim();
  const l = String(lineItemId ?? '').trim();
  if (!o || !l) return null;
  return `${o}::${l}`;
}

export function auftragsstatusPfad(privatDir) {
  return path.join(privatDir || defaultPrivatDir(), 'auftragsstatus.json');
}

function defaultPrivatDir() {
  return process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

/**
 * Liest die Statusdatei; fehlende Datei ist kein Fehler, sondern leerer Zustand.
 *
 * Nur das Fehlen gilt als leer. Eine unlesbare oder beschaedigte Datei wirft -
 * frueher kam dann {} zurueck, und der naechste Klick auf "→ Bestellt" schrieb
 * eine Datei mit genau dieser einen Position: der Stand aller anderen war weg.
 */
export function leseAlle(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e?.code === 'ENOENT') return {};
    throw new Error(`${path.basename(file)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  if (!text.trim()) return {};
  let raw;
  try { raw = JSON.parse(text); } catch {
    throw new Error(`${path.basename(file)} ist beschädigt – bitte aus der Sicherung holen (npm run daten:sichern legt sie an)`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.positionen || typeof raw.positionen !== 'object' || Array.isArray(raw.positionen)
    || Object.values(raw.positionen).some(e => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return true;
      if (e.uebernahme != null && (typeof e.uebernahme !== 'object' || Array.isArray(e.uebernahme) || typeof e.uebernahme.id !== 'string' || typeof e.uebernahme.person !== 'string')) return true;
      if (selbstversandKaputt(e.selbstversand)) return true;
      if (herstellerVersandKaputt(e.herstellerVersand)) return true;
      if (belegvermerkeKaputt(e.belegvermerke)) return true;
      const b = e.beschaffung;
      if (b != null && (typeof b !== 'object' || Array.isArray(b))) return true;
      if (b?.liefertermin != null && (typeof b.liefertermin !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.liefertermin) || !Number.isFinite(Date.parse(b.liefertermin)) || new Date(b.liefertermin).toISOString().slice(0, 10) !== b.liefertermin)) return true;
      if (b?.grund != null && typeof b.grund !== 'string') return true;
      if (['bestaetigtAm', 'bestaetigtVon'].some(k => b?.[k] != null && typeof b[k] !== 'string')) return true;
      // Lieferantenstand (operations/lib/beschaffung.mjs, setzeLieferantenstand): Anfrage, Bestelldaten, AB.
      const unterobjektKaputt = (o, textfelder) => o != null && (typeof o !== 'object' || Array.isArray(o) || textfelder.some(k => o[k] != null && typeof o[k] !== 'string'));
      if (unterobjektKaputt(b?.anfrage, ['am', 'lieferant', 'notiz', 'erfasstAm', 'erfasstVon']) || (b?.anfrage && typeof b.anfrage.am !== 'string')) return true;
      if (unterobjektKaputt(b?.bestellung, ['lieferwegOffen', 'notiz', 'erfasstAm', 'erfasstVon'])) return true;
      if (unterobjektKaputt(b?.ab, ['nummer', 'preis', 'belegId', 'link', 'abweichung', 'geprueftAm', 'geprueftVon']) || (b?.ab && (typeof b.ab.nummer !== 'string' || (b.ab.pruefung != null && (typeof b.ab.pruefung !== 'object' || Array.isArray(b.ab.pruefung)))))) return true;
      const w = b?.wareneingang;
      return w != null && (typeof w !== 'object' || Array.isArray(w) || !(w.soll > 0) || !['paket', 'stueck', 'muster', 'lfm', 'm2'].includes(w.einheit) || ['bestaetigtAm', 'bestaetigtVon'].some(k => w[k] != null && typeof w[k] !== 'string') || ['soll', 'angekommen', 'verwendbar'].some(k => !Number.isFinite(w[k]) || w[k] < 0) || w.verwendbar > w.angekommen || w.angekommen > w.soll);
    })) {
    throw new Error(`${path.basename(file)} ist beschädigt (ungültiges Positionsformat) – bitte aus der Sicherung holen`);
  }
  return raw.positionen;
}

/** Atomarer Schreibvorgang: tmp-Datei im selben Verzeichnis, dann rename. */
export function schreibeAlle(file, positionen) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, positionen }, null, 2));
  fs.renameSync(tmp, file);
}

export class AuftragsstatusFehler extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** Begrenzt Freitext (Bestellnummer, Notiz) auf eine sinnvolle Laenge - sonst kann ein
 *  versehentlich sehr langer Text (Copy-Paste-Unfall) die gemeinsame Datei und die Anzeige
 *  im Control Center sprengen. */
function clip(text, max) {
  const s = String(text ?? '').trim();
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * Setzt den Status einer Position und schreibt sofort. Gibt den neuen
 * Datensatz der Position zurueck.
 *
 * @param {string} file
 * @param {object} p
 * @param {string} p.orderId
 * @param {string} p.lineItemId
 * @param {string} p.status          einer aus STATUS_ORDER
 * @param {string} p.actor           gh-Login, der die Aktion ausgeloest hat
 * @param {string} [p.lieferantBestellnummer]  Freitext, nur bei "bestellt" sinnvoll
 * @param {string} [p.notiz]
 * @param {string} [p.sendungsnummer]  nur bei "raus": Sendungsnummer des Pakets (geht mit der Versandbuchung an Shopify)
 * @param {string} [p.versanddienst]   nur bei "raus", z. B. "GLS"
 * @param {boolean} [p.versandMail]    nur bei "raus": bekommt der Kunde die Versandmail? (gilt auch beim Nachholen)
 * @param {'kettler'|'kunde'|null} [p.ueber]  nur bei "bestellt", Werte siehe UEBER_WERTE.
 *                                     null nimmt den Vermerk zurueck, ohne Angabe bleibt er, wie er war.
 * @param {string|null} [p.abholort]   nur mit ueber 'kettler': dort stellt der Lieferant die Ware zur Abholung bereit.
 *                                     Wird mit jedem gesetzten Vermerk neu geschrieben - ohne Angabe gilt "Lieferung an den Kettler".
 * @param {Date}   [p.jetzt]
 */
function bereiteStatusVor(alle, { orderId, lineItemId, status, actor, bestellmenge, lieferantBestellnummer = null, notiz = null, sendungsnummer = null, versanddienst = null, versandMail = null, ueber, ueberQuelle = null, abholort = null, bestellmass = null, jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!STATUS_ORDER.includes(status)) throw new AuftragsstatusFehler(`Unbekannter Status "${status}"`);
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');

  const bisher = alle[key] || {};
  if ((bisher.uebernahme?.id === 'musterautomatik' && actor !== 'Musterautomatik') || (bisher.uebernahme?.id === 'bestellassistent' && actor !== 'Bestell-Assistent')) throw new AuftragsstatusFehler('Automatischer Mailversand läuft oder ist ungeklärt. Vor manueller Bestellung im Postfach prüfen und die Arbeit bewusst übernehmen.', 409);
  const stand = bestellmenge === undefined ? bisher : beschaffungsStand(bisher, bestellmenge);
  if (!darfWeiter(stand, status)) throw new AuftragsstatusFehler(stand.beschaffung?.klaerung || 'Die bestätigte Fehlmenge ist noch offen. Zuerst den Wareneingang vervollständigen.', 409);
  const zeit = jetzt.toISOString();
  const eintrag = {
    ...bisher,
    orderId: String(orderId),
    lineItemId: String(lineItemId),
    status,
    aktualisiertAm: zeit,
    aktualisiertVon: actor,
    [`${status}Am`]: zeit,
    [`${status}Von`]: actor,
  };
  if (status === 'bestellt') {
    eintrag.lieferantBestellnummer = lieferantBestellnummer ? clip(lieferantBestellnummer, 200) : (bisher.lieferantBestellnummer || null);
    if (ueber !== undefined) {
      eintrag.ueber = UEBER_WERTE.includes(ueber) ? ueber : null;
      // Woher der Vermerk stammt (Bestellnachricht, Musterautomatik, Dialog): nachpruefbar, nie still ueberschrieben.
      if (eintrag.ueber) eintrag.ueberQuelle = ueberQuelle ? clip(ueberQuelle, 60) : 'dialog'; else delete eintrag.ueberQuelle;
      // Der Abholort gehoert zum Vermerk: wer den Weg neu setzt, setzt ihn mit - sonst bliebe ein alter stehen.
      const ort = eintrag.ueber === 'kettler' && typeof abholort === 'string' ? abholort.replace(/\s+/g, ' ').trim() : '';
      if (ort) eintrag.abholort = clip(ort, 80); else delete eintrag.abholort;
    }
    // Beim Lieferanten Bestelltes kommt nie "aus Lager" - der Vermerk gehoert zu "Zugeschnitten".
    if (eintrag.ueber === 'lager') eintrag.ueber = null;
    // Kettler-Weg (Issue #2927): Bestellmass und Etikett-Referenz so, wie sie in der Bestellmail standen - Grundlage der
    // Pruefung von AB und Lieferschein. Nur Zahlen; ohne Kettler-Weg gilt ein altes Bestellmass nicht mehr.
    const bm = eintrag.ueber === 'kettler' ? sauberesBestellmass(bestellmass) : null;
    if (bm) eintrag.bestellmass = { ...bm, am: zeit };
    else if (eintrag.ueber !== 'kettler') delete eintrag.bestellmass;
  }
  if (notiz) eintrag[`${status}Notiz`] = clip(notiz, 2000);
  if (status === 'raus') {
    // Kommt die Position von einem Schritt davor, ist es ein neuer Versand: Nummer und
    // Buchungsvermerk eines frueheren Durchlaufs gelten nicht mehr. Ein zweiter Klick auf
    // "raus" (oder die Korrektur von "erledigt" zurueck) ist dieselbe Sendung - der Vermerk
    // bleibt, damit niemand doppelt bucht.
    const neuerVersand = STATUS_ORDER.indexOf(bisher.status) < STATUS_ORDER.indexOf('raus');
    if (neuerVersand || sendungsnummer) {
      eintrag.sendungsnummer = sendungsnummer ? clip(sendungsnummer, 60) : null;
      eintrag.versanddienst = sendungsnummer && versanddienst ? clip(versanddienst, 40) : null;
    }
    if (neuerVersand) delete eintrag.shopifyVersand;
    if (typeof versandMail === 'boolean') eintrag.versandMail = versandMail;
    else if (neuerVersand) delete eintrag.versandMail;
  }
  // "Erledigt" bucht den Versand in Shopify ohne Mail an den Kunden (Inhaber 2026-10-19,
  // shopify-abgleich.mjs): wer abschliesst, hat die Ware beim Kunden - eine Mail "ist unterwegs"
  // verwirrt. Ausnahme seit 07.11.2026 (w-276): Ware, die "raus" uebersprungen hat, darf die
  // Versandmail bekommen, wenn die Rueckfrage sie angehakt laesst - dann kommt `versandMail: true`
  // (die Regel prueft der Aufrufer, lib/versand.mjs erledigtMitMailMoeglich). Die Wahl gilt auch,
  // wenn die Buchung erst spaeter nachgeholt wird. Eine schon gebuchte Sendung behaelt ihre damalige Wahl.
  if (status === 'erledigt' && !['gebucht', 'bereits'].includes(bisher.shopifyVersand?.status)) eintrag.versandMail = versandMail === true;

  alle[key] = eintrag;
  return eintrag;
}

/** Sammelschritte pruefen alle Positionen am selben frischen Stand und schreiben genau einmal. */
export function bereiteStatusPositionenVor(file, angaben) {
  const positionen = leseAlle(file);
  const eintraege = angaben.map(p => bereiteStatusVor(positionen, p));
  return { positionen, eintraege };
}

export function setzeStatusPositionen(file, angaben) {
  const vorbereitet = bereiteStatusPositionenVor(file, angaben);
  if (vorbereitet.eintraege.length) schreibeAlle(file, vorbereitet.positionen);
  return vorbereitet.eintraege;
}

export function setzeStatus(file, angaben = {}) {
  return setzeStatusPositionen(file, [angaben])[0];
}

/**
 * Haengt das Ergebnis der Versandbuchung in Shopify an eine Position (operations/lib/versand.mjs),
 * ohne ihren Schritt zu aendern. `vermerk`: { status: gebucht|bereits|fehler|unklar|uebersprungen|ausstehend,
 * grund?, meldung?, am, fulfillmentId?, kundeBenachrichtigt? }. Daran erkennt das Control Center,
 * dass die Position seit der Einfuehrung (13.10.) gebucht wurde - aeltere tragen keinen Vermerk und
 * werden nie nachtraeglich gebucht.
 */
export function vermerkeShopifyVersand(file, { orderId, lineItemId, vermerk } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  const alle = leseAlle(file);
  const bisher = alle[key];
  if (!bisher) return null;
  const v = vermerk || {};
  const eintrag = {
    ...bisher,
    shopifyVersand: {
      status: String(v.status || 'fehler'),
      grund: v.grund ? String(v.grund) : null,
      meldung: v.meldung ? clip(v.meldung, 400) : null,
      am: v.am || new Date().toISOString(),
      fulfillmentId: v.fulfillmentId || null,
      kundeBenachrichtigt: v.kundeBenachrichtigt === undefined ? null : Boolean(v.kundeBenachrichtigt),
    },
  };
  alle[key] = eintrag;
  schreibeAlle(file, alle);
  return eintrag;
}

/**
 * Vermerkt nachtraeglich "direkt vom Lieferanten zum Kunden" (ueber 'kunde') an einer bestellten Position,
 * ohne Schritt und Bestelldatum zu aendern - fuer Bestellungen vor dem Vermerk im Bestellmail-Dialog (#1049).
 * Seit 13.11.2026 auch fuer Unterlagen unter "Noch zu schneiden": `ueber` 'laden' vermerkt "kommt zu uns",
 * und mit `auchOffen` wird eine Position ohne Schritt dabei als bestellt eingetragen (der Knopf heisst
 * "Bestellt – …": bestellt wurde am Telefon oder im Portal, nicht ueber die Bestellmail).
 */
export function vermerkeDirektversand(file, { orderId, lineItemId, actor, ueber = 'kunde', auchOffen = false, quelle = 'korrektur', jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');
  if (!['kunde', 'laden'].includes(ueber)) throw new AuftragsstatusFehler(`Unbekannter Weg „${ueber}“`);
  const alle = leseAlle(file);
  const bisher = alle[key];
  const zeit = jetzt.toISOString();
  if (auchOffen && !bisher?.status) {
    alle[key] = { ...bisher, orderId: String(orderId), lineItemId: String(lineItemId), status: 'bestellt', bestelltAm: zeit, bestelltVon: actor,
      lieferantBestellnummer: bisher?.lieferantBestellnummer || null, ueber, ueberQuelle: clip(quelle, 60), aktualisiertAm: zeit, aktualisiertVon: actor };
    delete alle[key].abholort;
    schreibeAlle(file, alle);
    return alle[key];
  }
  if (bisher?.status !== 'bestellt') throw new AuftragsstatusFehler('Nur eine beim Lieferanten bestellte Position kann als Direktversand vermerkt werden.', 409);
  const neu = { ...bisher, ueber, ueberQuelle: clip(quelle, 60), aktualisiertAm: zeit, aktualisiertVon: actor };
  // Der Abholort galt nur fuer den Weg ueber den Kettler.
  delete neu.abholort;
  // Geht das Muster doch zu uns, gilt eine fruehere Versandbestaetigung des Herstellers nicht mehr.
  if (ueber !== 'kunde') delete neu.herstellerVersand;
  alle[key] = neu;
  schreibeAlle(file, alle);
  return alle[key];
}

/**
 * Bestaetigt (an=true) oder nimmt zurueck (an=false), dass der HERSTELLER ein direkt an den Kunden bestelltes
 * Muster verschickt hat. Getrennt von "bestellt": die Bestellung allein belegt keinen Versand. Aendert weder
 * Schritt noch Bestelldatum und erzeugt nie "raus" oder eine Shopify-Buchung - nur der Vermerk
 * `herstellerVersand` { am, von, quelle } an der Position. Nur fuer eine Position mit Vermerk "direkt an den
 * Kunden" (ueber 'kunde') und Schritt "bestellt".
 */
export function setzeHerstellerVersand(file, { orderId, lineItemId, actor, an = true, datum = null, notiz = null, jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');
  const alle = leseAlle(file);
  const bisher = alle[key];
  if (bisher?.status !== 'bestellt' || bisher.ueber !== 'kunde') throw new AuftragsstatusFehler('Nur ein beim Hersteller bestelltes Muster mit Lieferziel „direkt an den Kunden“ kann als vom Hersteller verschickt bestätigt werden.', 409);
  const zeit = jetzt.toISOString();
  const neu = { ...bisher, aktualisiertAm: zeit, aktualisiertVon: actor };
  if (an) {
    const tag = datum && /^\d{4}-\d{2}-\d{2}$/.test(datum) && Number.isFinite(Date.parse(datum)) ? datum : zeit;
    neu.herstellerVersand = { am: tag, von: String(actor), quelle: 'manuell', erfasstAm: zeit, ...(notiz ? { notiz: clip(notiz, 500) } : {}) };
  } else delete neu.herstellerVersand;
  alle[key] = neu;
  schreibeAlle(file, alle);
  return alle[key];
}

/**
 * Belegvermerke des Postfach-Dienstes (Stufe 1, Benutzer 04.12.2026): "AB da" und "Rechnung da" an einer
 * Position, mit Quelle "beleg", Verweis auf den Beleg und Eintrag im Verlauf. Der einzige Schreibweg, den
 * der Dienst in diese Datei hat - und er ist eng:
 * - nie ein neuer Eintrag, nie ein anderer Schritt (kein Sprung in STATUS_ORDER, nie geliefert/raus/erledigt),
 *   nie `beschaffung.ab` oder `beschaffung.liefertermin` (das bleibt der Klick "AB pruefen"), keine
 *   Versandangaben, keine Shopify-Buchung;
 * - nur an Positionen mit Schritt, eine AB nur bei "bestellt"/"geliefert";
 * - `aktualisiertAm/Von` bleiben: der Dienst ist keine handelnde Person;
 * - ein zurueckgenommener Vermerk (nimmBelegvermerkZurueck) wird nicht wieder gesetzt;
 * - derselbe Vermerk noch einmal aendert nichts (idempotent, die Datei wird dann nicht geschrieben).
 * - `sperren`: ein bestehender Vermerk, der heute nicht mehr gesetzt wuerde (spaeterer Storno, geloeste Zuordnung,
 *   Teilrechnung im PDF), bekommt `gesperrt { am, grund }` - er traegt dann keinen Hinweis mehr.
 * Was gesetzt werden darf, entscheidet planeVermerke (docs/ai-dashboard/lib/belegvermerke.mjs); hier wird
 * jede Angabe noch einmal geprueft. Wie alle Schreiber dieser Datei: lesen, aendern, sofort schreiben.
 *
 * @param {object[]} vermerke  [{ orderId, lineItemId, art: 'ab'|'rechnung', belegId, datum, menge?, liefertermin?, angaben?, amVersandtag?, grund? }]
 * @param {{jetzt?: Date, trocken?: boolean}} [opt]  trocken: Ergebnis wie scharf, geschrieben wird nichts
 * @returns {{gesetzt: object[], unveraendert: number, abgelehnt: object[]}}
 */
export function setzeBelegvermerke(file, vermerke = [], { jetzt = new Date(), trocken = false, sperren = [] } = {}) {
  const alle = leseAlle(file);
  const zeit = jetzt.toISOString();
  const gesetzt = [];
  const abgelehnt = [];
  let unveraendert = 0;
  for (const v of Array.isArray(vermerke) ? vermerke : []) {
    const nein = grund => abgelehnt.push({ orderId: v?.orderId ?? null, lineItemId: v?.lineItemId ?? null, art: v?.art ?? null, belegId: v?.belegId ?? null, grund });
    const key = positionKey(v?.orderId, v?.lineItemId);
    const belegId = clip(v?.belegId, 120);
    if (!key || !BELEG_ARTEN.includes(v.art) || !belegId || !Number.isFinite(Date.parse(v.datum))) { nein('ungültige Angabe'); continue; }
    const bisher = alle[key];
    if (!bisher?.status) { nein('Position ist nicht bestellt'); continue; }
    if (v.art === 'ab' && !['bestellt', 'geliefert'].includes(bisher.status)) { nein('Ware ist schon raus'); continue; }
    const bv = { ...(bisher.belegvermerke || {}) };
    if ((bv.zurueck || []).includes(`${v.art}:${belegId}`)) { nein('Vermerk wurde zurückgenommen'); continue; }
    const neu = { belegId, datum: new Date(v.datum).toISOString(), menge: Number.isFinite(v.menge) ? v.menge : null };
    if (v.art === 'ab' && gueltigerTag(v.liefertermin)) neu.liefertermin = v.liefertermin;
    // Angaben der AB zur Lieferung (Woche, ab Werk oder Ankunft, Versandart): nur die feste Form, nie freier Belegtext.
    const angaben = v.art === 'ab' ? saubereAngaben(v.angaben) : null;
    if (angaben) neu.angaben = angaben;
    // Ein Rollenstueck fuer mehrere Positionen: die Kettel-Nachrichten nennen dann kein Liefermass je Teppich.
    if (v.art === 'ab' && v.sammel === true) neu.sammel = true;
    if (v.art === 'versand' && typeof v.sendung?.nummer === 'string' && v.sendung.nummer) neu.sendung = { nummer: clip(v.sendung.nummer, 40), dienst: clip(v.sendung.dienst, 40) || null };
    // Versandmeldung aus einem Sammelbeleg (Lieferschein-Block, 22.12.2026): nur Lieferschein und Lieferart; das stille Abhaken bucht daraus nur mit Schalter.
    if (v.art === 'versand' && ['kunde', 'uns'].includes(v.sammelBlock?.weg)) neu.sammelBlock = { lieferschein: clip(String(v.sammelBlock.lieferschein ?? '').replace(/\D/g, ''), 12), weg: v.sammelBlock.weg };
    if (v.art === 'rechnung') neu.amVersandtag = v.amVersandtag === true ? true : v.amVersandtag === false ? false : null;
    // Seitenmasse aus AB/Lieferschein (Kettler-Weg, Issue #2927): nur Zahlen und Referenz.
    const masse = ['ab', 'versand'].includes(v.art) ? saubereMasse(v.masse) : [];
    if (masse.length) neu.masse = masse;
    const alt = bv[v.art];
    const gleich = alt && ['belegId', 'datum', 'menge', 'liefertermin', 'amVersandtag'].every(f => (alt[f] ?? null) === (neu[f] ?? null)) && (alt.sendung?.nummer ?? null) === (neu.sendung?.nummer ?? null) && angabenGleich(alt.angaben, neu.angaben)
      && JSON.stringify(alt.masse ?? null) === JSON.stringify(neu.masse ?? null) && JSON.stringify(alt.sammelBlock ?? null) === JSON.stringify(neu.sammelBlock ?? null);
    if (gleich && !alt.gesperrt) { unveraendert += 1; continue; }
    // "Stimmt nicht" gilt dem Beleg: kommt derselbe mit anderem Inhalt noch einmal, bleibt die Entscheidung.
    if (alt?.vorschlag && alt.belegId === belegId) neu.vorschlag = alt.vorschlag;
    // Fuer die Messung: nur wer bei "Bestellt" erfasst wurde, konnte einen Hinweis "vermutlich versendet" ausloesen.
    if (v.art !== 'ab') neu.beiStatus = alt?.belegId === belegId && alt.beiStatus ? alt.beiStatus : bisher.status;
    Object.assign(neu, { quelle: 'beleg', grund: clip(v.grund, 160) || null, erfasstAm: zeit });
    bv[v.art] = neu;
    alle[key] = { ...bisher, belegvermerke: bv,
      verlauf: [...(Array.isArray(bisher.verlauf) ? bisher.verlauf : []), { aktion: `${gleich ? 'Belegvermerk wieder gültig' : 'Belegvermerk gesetzt'}: ${BELEG_WORT[v.art]}`, am: zeit, von: BELEG_ACTOR, belegId, ...(alt ? { vorher: alt } : {}) }].slice(-100) };
    gesetzt.push({ orderId: String(v.orderId), lineItemId: String(v.lineItemId), art: v.art, belegId });
  }
  // Sperren (planeVermerke.sperren): der Vermerk bleibt nachvollziehbar stehen, traegt aber keinen Hinweis mehr.
  // Nur genau der genannte Beleg; ein gueltiger Vermerk aus demselben Lauf (oben) hebt die Sperre wieder auf.
  const gesperrt = [];
  for (const sp of Array.isArray(sperren) ? sperren : []) {
    const key = positionKey(sp?.orderId, sp?.lineItemId);
    const bisher = key ? alle[key] : null;
    const alt = BELEG_ARTEN.includes(sp?.art) ? bisher?.belegvermerke?.[sp.art] : null;
    if (!alt || alt.gesperrt || alt.belegId !== sp.belegId || gesetzt.some(g => g.orderId === String(sp.orderId) && g.lineItemId === String(sp.lineItemId) && g.art === sp.art)) continue;
    const grund = clip(sp.grund, 160) || 'nicht mehr gültig';
    alle[key] = { ...bisher, belegvermerke: { ...bisher.belegvermerke, [sp.art]: { ...alt, gesperrt: { am: zeit, grund } } },
      verlauf: [...(Array.isArray(bisher.verlauf) ? bisher.verlauf : []), { aktion: `Belegvermerk gesperrt: ${BELEG_WORT[sp.art]}`, am: zeit, von: BELEG_ACTOR, belegId: alt.belegId, grund }].slice(-100) };
    gesperrt.push({ orderId: String(sp.orderId), lineItemId: String(sp.lineItemId), art: sp.art, belegId: alt.belegId });
  }
  if ((gesetzt.length || gesperrt.length) && !trocken) schreibeAlle(file, alle);
  return { gesetzt, unveraendert, abgelehnt, gesperrt };
}

/**
 * "Bestellt laut AB" (09.12.2026): bucht offene Positionen als bestellt, weil eine eindeutig zugeordnete
 * Auftragsbestaetigung vorliegt (Regel: planeAbBestellt in docs/ai-dashboard/lib/beleg-bestellt.mjs). Der zweite
 * und letzte Schreibweg des Belegdienstes in diese Datei, ebenso eng wie die Vermerke:
 * - nur eine Position OHNE Schritt wird "bestellt" - nie ein anderer Schritt, nie eine schon bestellte Position;
 * - nie waehrend eines automatischen Mailversands (Uebernahme des Bestell-Assistenten/der Musterautomatik), nie bei offener Fehlmenge;
 * - kein Lieferweg-Vermerk (`ueber`), keine Lieferanten-Bestellnummer, keine gepruefte AB, keine Shopify-Buchung;
 * - `bestelltQuelle { art: 'ab', belegId, datum }` und ein Eintrag im Verlauf nennen den Beleg;
 * - Ruecknahme ist "Zurueck auf offen": danach bucht dieselbe AB nicht noch einmal (zurueckGesetztAm).
 * @param {object[]} buchungen [{ orderId, lineItemId, belegId, datum, notiz? }]
 * @returns {{gebucht: object[], abgelehnt: object[]}}
 */
export function bucheBestelltLautBeleg(file, buchungen = [], { jetzt = new Date(), trocken = false } = {}) {
  const alle = leseAlle(file);
  const zeit = jetzt.toISOString();
  const gebucht = [];
  const abgelehnt = [];
  for (const b of Array.isArray(buchungen) ? buchungen : []) {
    const nein = grund => abgelehnt.push({ orderId: b?.orderId ?? null, lineItemId: b?.lineItemId ?? null, belegId: b?.belegId ?? null, grund });
    const key = positionKey(b?.orderId, b?.lineItemId);
    const belegId = clip(b?.belegId, 120);
    if (!key || !belegId || !Number.isFinite(Date.parse(b.datum))) { nein('ungültige Angabe'); continue; }
    const bisher = alle[key];
    if (bisher?.status) { nein('Position hat schon einen Schritt'); continue; }
    if (['musterautomatik', 'bestellassistent'].includes(bisher?.uebernahme?.id)) { nein('automatischer Mailversand läuft'); continue; }
    if (bisher?.zurueckGesetztAm && Date.parse(b.datum) <= Date.parse(bisher.zurueckGesetztAm)) { nein('nach dieser AB auf offen zurückgesetzt'); continue; }
    let eintrag;
    try { eintrag = bereiteStatusVor(alle, { orderId: b.orderId, lineItemId: b.lineItemId, status: 'bestellt', actor: BELEG_ACTOR, notiz: b.notiz || null, jetzt }); }
    catch (e) { if (e instanceof AuftragsstatusFehler) { nein(e.message); continue; } throw e; }
    eintrag.bestelltQuelle = { art: 'ab', belegId, datum: new Date(b.datum).toISOString() };
    eintrag.verlauf = [...(Array.isArray(bisher?.verlauf) ? bisher.verlauf : []), { aktion: 'Bestellt laut AB', am: zeit, von: BELEG_ACTOR, belegId }].slice(-100);
    gebucht.push({ orderId: String(b.orderId), lineItemId: String(b.lineItemId), belegId });
  }
  if (gebucht.length && !trocken) schreibeAlle(file, alle);
  return { gebucht, abgelehnt };
}

/**
 * Nimmt einen Belegvermerk zurueck (falsch zugeordnet, gehoert zu einer anderen Bestellung). Der Vermerk
 * wandert mit Person und Grund in den Verlauf; der Beleg steht danach unter `zurueck`, damit ihn der
 * naechste Lauf nicht wieder eintraegt. Schritt und alles andere bleiben.
 */
export function nimmBelegvermerkZurueck(file, { orderId, lineItemId, art, actor, notiz = null, jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');
  if (!BELEG_ARTEN.includes(art)) throw new AuftragsstatusFehler(`Unbekannter Belegvermerk „${clip(art, 40)}“`);
  const alle = leseAlle(file);
  const bisher = alle[key];
  const alt = bisher?.belegvermerke?.[art];
  if (!alt) throw new AuftragsstatusFehler('An dieser Position steht kein solcher Belegvermerk.', 409);
  const zeit = jetzt.toISOString();
  const { [art]: _weg, ...rest } = bisher.belegvermerke;
  const bv = { ...rest, zurueck: [...new Set([...(rest.zurueck || []), `${art}:${alt.belegId}`])].slice(-50) };
  const protokoll = { aktion: `Belegvermerk zurückgenommen: ${BELEG_WORT[art]}`, am: zeit, von: actor, vorher: alt };
  if (notiz) protokoll.notiz = clip(notiz, 2000);
  alle[key] = { ...bisher, belegvermerke: bv, aktualisiertAm: zeit, aktualisiertVon: actor,
    verlauf: [...(Array.isArray(bisher.verlauf) ? bisher.verlauf : []), protokoll].slice(-100) };
  schreibeAlle(file, alle);
  return alle[key];
}

/**
 * Stufe 2, "stimmt nicht": verwirft den Hinweis "vermutlich versendet" an einer Position ('verworfen') oder
 * holt ihn zurueck ('offen'). Der Rechnungsvermerk selbst bleibt - die Rechnung ist ja da. Bestaetigt wird
 * ein Vorschlag nie hier, sondern durch die echte Versandbuchung im Versand-Dialog (Messung: messungAus).
 */
export function entscheideVersandvorschlag(file, { orderId, lineItemId, entscheidung, actor, jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');
  if (!['verworfen', 'offen'].includes(entscheidung)) throw new AuftragsstatusFehler(`Unbekannte Entscheidung „${clip(entscheidung, 40)}“`);
  const alle = leseAlle(file);
  const bisher = alle[key];
  const r = bisher?.belegvermerke?.rechnung;
  if (!r) throw new AuftragsstatusFehler('An dieser Position steht kein Rechnungsvermerk.', 409);
  const zeit = jetzt.toISOString();
  const { vorschlag: _alt, ...ohne } = r;
  const rechnung = entscheidung === 'verworfen' ? { ...ohne, vorschlag: { entscheidung, am: zeit, von: String(actor) } } : ohne;
  alle[key] = { ...bisher, belegvermerke: { ...bisher.belegvermerke, rechnung }, aktualisiertAm: zeit, aktualisiertVon: actor,
    verlauf: [...(Array.isArray(bisher.verlauf) ? bisher.verlauf : []), { aktion: entscheidung === 'verworfen' ? 'Vermutlich versendet: stimmt nicht' : 'Vermutlich versendet: wieder offen', am: zeit, von: actor, belegId: r.belegId }].slice(-100) };
  schreibeAlle(file, alle);
  return alle[key];
}

/**
 * Schritt, auf den eine erledigte Position beim Wiederoeffnen zurueckfaellt: der letzte
 * Schritt vor "Erledigt", der im Datensatz belegt ist (z. B. "An Kunden raus"), sonst
 * gar keiner (= noch nicht bestellt, typisch nach "Ohne Einkauf abschliessen").
 * Nur Zeitstempel VOR dem Abschluss zaehlen - so bleibt ein Schritt aus einem
 * frueheren Durchlauf nicht faelschlich haengen.
 */
export function statusVorErledigt(eintrag) {
  if (!eintrag) return null;
  const bis = eintrag.erledigtAm || '';
  for (const s of ['raus', 'geliefert', 'bestellt']) {
    const am = eintrag[`${s}Am`];
    if (am && (!bis || am <= bis)) return s;
  }
  return null;
}

/**
 * Oeffnet eine erledigte Position wieder (macht "Ohne Einkauf abschliessen" oder einen
 * versehentlichen Abschluss rueckgaengig). Der Abschluss wird nicht geloescht, sondern
 * wandert mit Zeitpunkt, Person und Grund in `verlauf` - wer wann was getan hat, bleibt
 * nachvollziehbar. Nur Positionen im Status "erledigt" lassen sich wieder oeffnen.
 *
 * @param {string} file
 * @param {object} p
 * @param {string} p.orderId
 * @param {string} p.lineItemId
 * @param {string} p.actor
 * @param {string} [p.notiz]
 * @param {Date}   [p.jetzt]
 */
export function oeffneWieder(file, { orderId, lineItemId, actor, notiz = null, jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');

  const alle = leseAlle(file);
  const bisher = alle[key];
  if (!bisher || bisher.status !== 'erledigt') throw new AuftragsstatusFehler('Nur erledigte Positionen lassen sich wieder öffnen');
  const zeit = jetzt.toISOString();
  const zurueck = statusVorErledigt(bisher);
  const { erledigtAm, erledigtVon, erledigtNotiz, ...rest } = bisher;
  const protokoll = { aktion: 'wieder geöffnet', am: zeit, von: actor, zurueckAuf: zurueck, abgeschlossenAm: erledigtAm || null, abgeschlossenVon: erledigtVon || null, abschlussGrund: erledigtNotiz || null };
  if (notiz) protokoll.notiz = clip(notiz, 2000);
  const eintrag = {
    ...rest,
    status: zurueck,
    aktualisiertAm: zeit,
    aktualisiertVon: actor,
    wiederGeoeffnetAm: zeit,
    wiederGeoeffnetVon: actor,
    // Begrenzen, damit eine oft hin- und hergeschobene Position die Datei nicht aufblaeht.
    verlauf: [...(Array.isArray(bisher.verlauf) ? bisher.verlauf : []), protokoll].slice(-20),
  };
  alle[key] = eintrag;
  schreibeAlle(file, alle);
  return eintrag;
}

/**
 * Setzt eine Position von jedem Schritt (bestellt/geliefert/raus/erledigt) zurueck auf
 * "noch zu bestellen" - fuer Versehen wie "als bestellt markiert, aber nie bestellt".
 * Nichts geht verloren: der bisherige Stand (Schritte mit Zeit/Person/Notiz,
 * Lieferanten-Bestellnummer) wandert mit wer/wann/von-welchem-Status in `verlauf`.
 * Die Schrittfelder verschwinden aus dem Datensatz, damit ein spaeterer neuer Durchlauf
 * (Wartezeit, statusVorErledigt) nicht mit alten Zeitstempeln rechnet.
 * Gibt null zurueck, wenn die Position schon offen ist (Sammelaktionen ueberspringen sie).
 *
 * @param {string} file
 * @param {object} p
 * @param {string} p.orderId
 * @param {string} p.lineItemId
 * @param {string} p.actor
 * @param {string} [p.notiz]
 * @param {Date}   [p.jetzt]
 */
export function setzeZurueckAufOffen(file, { orderId, lineItemId, actor, notiz = null, jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');
  const alle = leseAlle(file);
  const bisher = alle[key];
  if (!bisher || !bisher.status) return null;
  const zeit = jetzt.toISOString();
  const vorher = {};
  const rest = { ...bisher };
  for (const s of STATUS_ORDER) {
    for (const feld of [`${s}Am`, `${s}Von`, `${s}Notiz`]) {
      if (rest[feld] !== undefined) { vorher[feld] = rest[feld]; delete rest[feld]; }
    }
  }
  if (rest.lieferantBestellnummer) vorher.lieferantBestellnummer = rest.lieferantBestellnummer;
  delete rest.lieferantBestellnummer;
  // Versandangaben gehoeren zum alten Durchlauf. Eine Buchung in Shopify bleibt dort bestehen;
  // hier wandert nur der Vermerk in den Verlauf.
  // "Zugeschnitten"/"Gepackt" gehoeren ebenfalls zum alten Durchlauf und wandern mit in den Verlauf.
  // Belegvermerke (AB da, Rechnung da) gehoeren zur alten Bestellung - wie die gepruefte AB weiter unten.
  for (const feld of ['sendungsnummer', 'versanddienst', 'versandMail', 'shopifyVersand', 'selbstversand', 'herstellerVersand', 'belegvermerke', 'bestelltQuelle']) {
    if (rest[feld] !== undefined && rest[feld] !== null) vorher[feld] = rest[feld];
    delete rest[feld];
  }
  // Der Vermerk "aus Lager" kommt nur von "Zugeschnitten" und gehoert damit zum alten Durchlauf.
  // Bliebe er stehen, galt die Position fuer immer als Lagerware - auch ohne Regel (Pruefung 06.11.).
  // Andere Vermerke bleiben wie bisher; sie zaehlen ohne Schritt ohnehin nicht (lib/lieferweg.mjs).
  if (rest.ueber === 'lager') { vorher.ueber = rest.ueber; delete rest.ueber; }
  // Bestelldaten und AB gehoeren zur alten Bestellung (Lieferantenstand, beschaffung.mjs): sonst
  // stuende nach "Zurueck auf offen" eine bestaetigte AB an einer nicht bestellten Position.
  // Die Anfrage gehoert vor die Bestellung und bleibt.
  if (rest.beschaffung && (rest.beschaffung.ab || rest.beschaffung.bestellung)) {
    const { ab, bestellung, ...b } = rest.beschaffung;
    // Der Liefertermin kam mit dieser AB und gilt fuer eine neue Bestellung nicht mehr.
    if (ab) { vorher.ab = ab; if (b.liefertermin) { vorher.liefertermin = b.liefertermin; delete b.liefertermin; } }
    if (bestellung) vorher.bestellung = bestellung;
    if (Object.keys(b).length) rest.beschaffung = b; else delete rest.beschaffung;
  }
  const protokoll = { aktion: 'zurück auf offen', am: zeit, von: actor, vonStatus: bisher.status, vorher };
  if (notiz) protokoll.notiz = clip(notiz, 2000);
  const eintrag = {
    ...rest,
    orderId: String(orderId),
    lineItemId: String(lineItemId),
    status: null,
    aktualisiertAm: zeit,
    aktualisiertVon: actor,
    zurueckGesetztAm: zeit,
    zurueckGesetztVon: actor,
    zurueckGesetztVonStatus: bisher.status,
    verlauf: [...(Array.isArray(bisher.verlauf) ? bisher.verlauf : []), protokoll].slice(-20),
  };
  alle[key] = eintrag;
  schreibeAlle(file, alle);
  return eintrag;
}

/**
 * Ware, die wir selbst verschicken (Lieferweg "aus Lager" oder "über uns"): "Zugeschnitten" und
 * "Gepackt" je Position, gespeichert im Unterobjekt `selbstversand` ({ zugeschnitten: {am, von,
 * vorher}, gepackt: {am, von} }). Verschickt wird ueber den vorhandenen Schritt "raus".
 *
 * - zugeschnitten, an: aus leer (oder Altfall "bestellt") auf "geliefert" mit Vermerk "aus Lager";
 *   steht die Position schon auf "geliefert", kommt nur der Vermerk dazu. Fehlmenge offen: 409.
 *   Der Vermerk davor steht in `ueberVorher`.
 * - zugeschnitten, aus: zurueck auf den Schritt davor (`vorher`) und den Vermerk davor
 *   (`ueberVorher`), nur solange nicht gepackt - sonst bliebe "aus Lager" fuer immer stehen.
 * - gepackt, an/aus: nur bei "geliefert".
 * Direktversand des Lieferanten (ueber "kunde") lehnt beides ab. Ob die Position wirklich aus dem
 * Lager kommt bzw. kein Muster ist, prueft der Aufrufer (er kennt die Position). Jede Ruecknahme
 * steht mit Zeit und Person im Verlauf.
 *
 * @param {string} file
 * @param {object} p
 * @param {string} p.orderId
 * @param {string} p.lineItemId
 * @param {'zugeschnitten'|'gepackt'} p.schritt
 * @param {boolean} p.an
 * @param {string} p.actor
 * @param {object} [p.bestellmenge]  aktuelle Bestellmenge (wie setzeStatus), fuer die Fehlmengen-Sperre
 * @param {Date}   [p.jetzt]
 */
export function setzeSelbstversand(file, { orderId, lineItemId, schritt, an, actor, bestellmenge, jetzt = new Date() } = {}) {
  const key = positionKey(orderId, lineItemId);
  if (!key) throw new AuftragsstatusFehler('orderId und lineItemId sind Pflicht');
  if (!SELBST_SCHRITTE.includes(schritt)) throw new AuftragsstatusFehler(`Unbekannter Schritt „${schritt}“`);
  if (typeof an !== 'boolean') throw new AuftragsstatusFehler('Angabe „an“ (ja/nein) fehlt');
  if (!actor) throw new AuftragsstatusFehler('actor (gh-Login) ist Pflicht');
  const alle = leseAlle(file);
  const bisher = alle[key] || {};
  // Ein Vermerk zaehlt nur mit Schritt (lib/lieferweg.mjs): nach "Zurueck auf offen" ist er Vergangenheit.
  if (bisher.status && bisher.ueber === 'kunde') throw new AuftragsstatusFehler('Der Lieferant schickt diese Ware direkt an den Kunden – bei uns wird nichts zugeschnitten oder gepackt.', 409);
  const zeit = jetzt.toISOString();
  const sv = { ...(bisher.selbstversand || {}) };
  const status = bisher.status || null;
  let eintrag = { ...bisher, orderId: String(orderId), lineItemId: String(lineItemId), aktualisiertAm: zeit, aktualisiertVon: actor };
  const protokolliere = (aktion, extra = {}) => {
    eintrag.verlauf = [...(Array.isArray(bisher.verlauf) ? bisher.verlauf : []), { aktion, am: zeit, von: actor, ...extra }].slice(-20);
  };
  if (schritt === 'zugeschnitten' && an) {
    if (['raus', 'erledigt'].includes(status)) throw new AuftragsstatusFehler('Diese Position ist schon an den Kunden raus.', 409);
    if (sv.zugeschnitten && status === 'geliefert') return bisher;
    if (status !== 'geliefert') {
      const stand = bestellmenge === undefined ? bisher : beschaffungsStand(bisher, bestellmenge);
      if (!darfWeiter(stand, 'geliefert')) throw new AuftragsstatusFehler(stand.beschaffung?.klaerung || 'Die bestätigte Fehlmenge ist noch offen. Zuerst den Wareneingang vervollständigen.', 409);
      eintrag = { ...eintrag, status: 'geliefert', geliefertAm: zeit, geliefertVon: actor, geliefertNotiz: 'Aus eigenem Lager zugeschnitten' };
    }
    eintrag.ueber = 'lager';
    sv.zugeschnitten = { am: zeit, von: actor, vorher: status, ueberVorher: UEBER_WERTE.includes(bisher.ueber) && bisher.ueber !== 'lager' ? bisher.ueber : null };
  } else if (schritt === 'zugeschnitten') {
    if (!sv.zugeschnitten) throw new AuftragsstatusFehler('Diese Position ist nicht als zugeschnitten eingetragen.', 409);
    if (sv.gepackt) throw new AuftragsstatusFehler('Zuerst „Gepackt“ zurücknehmen.', 409);
    if (status !== 'geliefert') throw new AuftragsstatusFehler('Diese Position ist schon weiter – zurück nur über „Zurück auf offen…“.', 409);
    const vorher = sv.zugeschnitten.vorher ?? null;
    if (vorher !== 'geliefert') {
      eintrag.status = vorher;
      for (const feld of ['geliefertAm', 'geliefertVon', 'geliefertNotiz']) delete eintrag[feld];
    }
    // Vermerk wie vor dem Zuschnitt: ohne ihn ist die Position wieder, was Regeldatei und Stammroute sagen.
    const ueberVorher = sv.zugeschnitten.ueberVorher ?? null;
    if (ueberVorher) eintrag.ueber = ueberVorher; else delete eintrag.ueber;
    protokolliere('zugeschnitten zurückgenommen', { zugeschnittenAm: sv.zugeschnitten.am, zugeschnittenVon: sv.zugeschnitten.von, zurueckAuf: eintrag.status });
    delete sv.zugeschnitten;
  } else if (an) {
    if (status !== 'geliefert') throw new AuftragsstatusFehler('Gepackt geht erst, wenn die Ware bei uns ist (zugeschnitten bzw. eingetroffen).', 409);
    if (sv.gepackt) return bisher;
    sv.gepackt = { am: zeit, von: actor };
  } else {
    if (!sv.gepackt) throw new AuftragsstatusFehler('Diese Position ist nicht als gepackt eingetragen.', 409);
    if (status !== 'geliefert') throw new AuftragsstatusFehler('Diese Position ist schon weiter – zurück nur über „Zurück auf offen…“.', 409);
    protokolliere('gepackt zurückgenommen', { gepacktAm: sv.gepackt.am, gepacktVon: sv.gepackt.von });
    delete sv.gepackt;
  }
  if (Object.keys(sv).length) eintrag.selbstversand = sv; else delete eintrag.selbstversand;
  alle[key] = eintrag;
  schreibeAlle(file, alle);
  return eintrag;
}
