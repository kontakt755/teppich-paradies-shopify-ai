/**
 * Offene Lexware-Angebote nachfassen (w-351).
 *
 * Der Dashboard-Dienst hat keinen Lexware-Schluessel. Die Angebote holt eine
 * Claude-Routine ueber den Lexware-Konnektor (nur lesend) und legt sie mit
 * operations/scripts/lexware-angebote-ablegen.mjs unter
 * $TP_PRIVAT_DIR/lexware-angebote/offen.json ab. Wer angerufen hat, steht daneben
 * in nachfass.json - gleiche Ablage und gleiche Status wie die Rueckrufe
 * (operations/lib/rueckrufe.mjs), Schluessel ist die Lexware-Angebots-ID.
 * Nie im Repository: Kundennamen und Betraege sind privat.
 */
import fs from 'node:fs';
import path from 'node:path';
import { EIGENE_ABSENDER } from './zustellung-abgleich.mjs';

// 7 und 14 Tage wie in ARCHITEKTUR.md (Paket Nachfassen 23.12.2026); vorher 5 und 12 - benutzt wurde es nie.
export const ERSTES_NACHFASSEN_TAGE = 7;
export const ZWEITES_NACHFASSEN_TAGE = 14;
const TAG_MS = 86_400_000;

export const lexwareAngebotePfad = dir => path.join(dir, 'lexware-angebote', 'offen.json');
export const lexwareNachfassPfad = dir => path.join(dir, 'lexware-angebote', 'nachfass.json');
/** E-Mail und Telefon je Lexware-Kontakt (nur diese zwei), fuer Telefon-Link und den Abgleich mit den Service-Anfragen. */
export const lexwareKontaktePfad = dir => path.join(dir, 'lexware-angebote', 'kontakte.json');

/**
 * Schalter fuer die beiden Hintergrund-Abgleiche des Dienstes (Pruefung PR 3509, P2-7): Sie lesen Postfaecher und
 * setzen den Stand von Service-Anfragen selbst weiter. Darum laufen sie erst, wenn der Inhaber sie in
 * $TP_PRIVAT_DIR/lexware-angebote/einstellungen.json einschaltet: { "angeboteAbgleich": true, "serviceAbgleich": true }.
 * Fehlt die Datei oder ist sie nicht lesbar, bleibt alles aus.
 * Dritter Schalter "bestelltexte": Reiter "Aus Angebot" im Einkauf (angenommene-angebote.mjs), nur Anzeige, kein Hintergrundlauf.
 */
export const dienstEinstellungenPfad = dir => path.join(dir, 'lexware-angebote', 'einstellungen.json');
export const DIENST_SCHALTER = Object.freeze(['angeboteAbgleich', 'angeboteKontaktPostfach', 'serviceAbgleich', 'bestelltexte']);
export function dienstAbgleichAn(dir, schalter) {
  if (!DIENST_SCHALTER.includes(schalter)) return false;
  try { return JSON.parse(fs.readFileSync(dienstEinstellungenPfad(dir), 'utf8'))?.[schalter] === true; } catch { return false; }
}

/** Angenommene Angebote so weit zurueck behalten: reicht fuer die aelteste offene Service-Anfrage. */
export const ANGENOMMEN_TAGE = 180;

/**
 * Antwort(en) von search_lexware_quotations -> schlanke Liste. Nimmt eine Seite oder
 * ein Array von Seiten. Nur Status open/overdue: angenommene oder abgelehnte Angebote
 * fallen so von selbst aus der Liste.
 */
export function angeboteAusLexware(seiten, jetzt = new Date()) {
  const liste = (Array.isArray(seiten) ? seiten : [seiten]).flatMap(s => s?.quotations || []);
  if (!liste.length && !(Array.isArray(seiten) ? seiten : [seiten]).some(s => Array.isArray(s?.quotations))) {
    throw new Error('Keine Lexware-Antwort erkannt (Feld "quotations" fehlt)');
  }
  const angebote = liste
    .filter(q => q && q.voucherType === 'quotation' && ['open', 'overdue'].includes(q.voucherStatus) && !q.archived)
    .map(q => ({
      id: String(q.id),
      nummer: String(q.voucherNumber || ''),
      datum: String(q.voucherDate || q.createdDate || '').slice(0, 10),
      kunde: String(q.contactName || ''),
      kontaktId: q.contactId ? String(q.contactId) : null,
      betrag: Number(q.totalAmount) || 0,
      waehrung: q.currency || 'EUR',
      // Nur Links auf Lexware selbst durchreichen.
      url: /^https:\/\/app\.lexware\.de\//.test(q.viewUrl || '') ? q.viewUrl : null,
      // Rechnungen zum Angebot: die Listensuche liefert sie (Stand 12/2026) nicht, nur die Einzelabfrage
      // (relatedVouchers). Liefert ein Abruf sie mit, blendet die Nachfass-Liste das Angebot als "berechnet" aus.
      ...rechnungenAus(q),
    }))
    .filter(a => a.id && /^\d{4}-\d{2}-\d{2}$/.test(a.datum));
  return { version: 1, stand: jetzt.toISOString(), angebote, angenommen: angenommenAusLexware(liste, jetzt), abschluss: abschlussAusLexware(liste, jetzt) };
}

const RECHNUNG_ART = new Set(['invoice', 'downpaymentinvoice']);
function rechnungenAus(q) {
  const re = (Array.isArray(q.relatedVouchers) ? q.relatedVouchers : [])
    .filter(r => RECHNUNG_ART.has(String(r?.voucherType || '').toLowerCase()) && r.voucherNumber)
    .map(r => String(r.voucherNumber));
  return re.length ? { rechnungen: [...new Set(re)] } : {};
}

/**
 * Angenommene Angebote der letzten 180 Tage, nur Kennungen und Datum: daraus setzt der
 * Dashboard-Dienst eine Service-Anfrage auf "Gewonnen" (operations/lib/service-lexware.mjs).
 * Kein Kundenname, kein Betrag - die braucht der Abgleich nicht.
 */
export function angenommenAusLexware(liste, jetzt = new Date()) {
  const ab = jetzt.getTime() - ANGENOMMEN_TAGE * TAG_MS;
  return liste
    .filter(q => q && q.voucherType === 'quotation' && q.voucherStatus === 'accepted' && q.contactId)
    .map(q => ({ id: String(q.id), nummer: String(q.voucherNumber || ''), datum: String(q.voucherDate || q.createdDate || '').slice(0, 10), kontaktId: String(q.contactId), angenommenAm: String(q.updatedDate || '').slice(0, 10) || null }))
    .filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a.datum) && Date.parse(`${a.datum}T00:00:00Z`) >= ab);
}

export const ABSCHLUSS_ZEITRAUM_TAGE = 365;

/**
 * Abschlussquote (w-486): angenommene gegen abgelehnte Angebote mit Angebotsdatum in den
 * letzten 365 Tagen. Offene zaehlen nicht mit - sie sind noch nicht entschieden.
 * null, wenn der Abruf nur offene Angebote enthielt (aelterer Routinenstand): dann
 * zeigt das Control Center keine Quote statt einer erfundenen.
 */
export function abschlussAusLexware(liste, jetzt = new Date()) {
  const ab = jetzt.getTime() - ABSCHLUSS_ZEITRAUM_TAGE * TAG_MS;
  let angenommen = 0, abgelehnt = 0, gesehen = false;
  for (const q of liste) {
    if (!q || q.voucherType !== 'quotation' || !['accepted', 'rejected'].includes(q.voucherStatus)) continue;
    gesehen = true;
    const t = Date.parse(String(q.voucherDate || q.createdDate || ''));
    if (!Number.isFinite(t) || t < ab) continue;
    if (q.voucherStatus === 'accepted') angenommen++; else abgelehnt++;
  }
  return gesehen ? { zeitraumTage: ABSCHLUSS_ZEITRAUM_TAGE, angenommen, abgelehnt } : null;
}

export function schreibeAngebote(file, daten) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  // Kundendaten: nur der eigene Benutzer darf lesen.
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Ganze Tage seit dem Angebotsdatum (lokaler Kalendertag reicht hier). */
export function alterTage(datum, jetzt = new Date()) {
  return Math.floor((jetzt.getTime() - Date.parse(`${datum}T00:00:00`)) / TAG_MS);
}

/**
 * Ist das Angebot heute dran?
 * - erledigt: nie mehr.
 * - juenger als 5 Tage: noch nicht.
 * - noch niemand angerufen (offen/nicht erreicht): ab Tag 5.
 * - nicht erreicht: erst am naechsten Tag wieder.
 * - angerufen: zweites Nachfassen ab Tag 12, wenn der Anruf davor lag.
 */
export function nachfassFaellig(angebot, eintrag, jetzt = new Date()) {
  const status = eintrag?.status || 'offen';
  if (status === 'erledigt') return false;
  const alter = alterTage(angebot.datum, jetzt);
  if (alter < ERSTES_NACHFASSEN_TAGE) return false;
  if (status === 'offen') return true;
  if (status === 'nicht_erreicht') return jetzt.getTime() - Date.parse(eintrag.nicht_erreichtAm || 0) >= TAG_MS;
  if (status === 'angerufen') {
    const zweitesAb = Date.parse(`${angebot.datum}T00:00:00`) + ZWEITES_NACHFASSEN_TAGE * TAG_MS;
    return alter >= ZWEITES_NACHFASSEN_TAGE && Date.parse(eintrag.angerufenAm || 0) < zweitesAb;
  }
  return false;
}

// --- Kontakte (E-Mail, Telefon) ------------------------------------------------

/** Kontaktablage: { kontaktId: { emails, telefone } }. Nur eine FEHLENDE Datei gilt als leer. */
export function leseKontakte(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return {};
    throw new Error(`${path.basename(file)} ist nicht lesbar (${e?.code || e?.message})`);
  }
  if (!text.trim()) return {};
  let d;
  try { d = JSON.parse(text); } catch { throw Object.assign(new Error(`${path.basename(file)} ist beschädigt – der nächste Lexware-Abruf füllt sie neu`), { beschaedigt: true }); }
  return d?.kontakte && typeof d.kontakte === 'object' ? d.kontakte : {};
}

/**
 * Wie leseKontakte, aber fuer die Routine: eine beschaedigte Ablage wird beiseitegelegt (kontakte.json.defekt-<Zeit>) und
 * leer neu begonnen - es ist nur ein Zwischenspeicher. Gemeldet wird einmal, danach fehlt die kaputte Datei. Ist die Datei
 * bloss nicht lesbar (Rechte), bleibt der Fehler.
 */
export function leseKontakteHeilend(file, { jetzt = new Date(), melde = () => {} } = {}) {
  try { return leseKontakte(file); } catch (e) {
    if (!e?.beschaedigt) throw e;
    const weg = `${file}.defekt-${jetzt.toISOString().replace(/[:.]/g, '-')}`;
    fs.renameSync(file, weg);
    fs.chmodSync(weg, 0o600);
    melde(`ACHTUNG: ${path.basename(file)} war beschädigt und liegt jetzt unter ${path.basename(weg)}. Die Adressen werden neu geholt.`);
    return {};
  }
}

const flach = w => (Array.isArray(w) ? w.flatMap(flach) : w && typeof w === 'object' ? Object.values(w).flatMap(flach) : [w]);

/**
 * Antworten von get_lexware_contact (einzeln oder als Array, mit oder ohne Huelle "contact")
 * -> { kontaktId: { emails, telefone } }. Nur E-Mail und Telefon, kein Name, keine Adresse:
 * mehr braucht weder der Telefon-Link noch der Abgleich mit den Service-Anfragen.
 * Ein gescheiterter Abruf kommt als { id, fehler: "..." } an und wird als { fehler: true } gemerkt.
 */
export function kontakteAusLexware(antworten) {
  const aus = {};
  for (const r of (Array.isArray(antworten) ? antworten : [antworten])) {
    const c = r?.contact || r;
    if (!c?.id) continue;
    if (c.fehler) { aus[String(c.id)] = { fehler: true }; continue; }
    const personen = c.company?.contactPersons || [];
    const emails = [...flach(c.emailAddresses), ...personen.map(p => p?.emailAddress)]
      .map(e => String(e ?? '').trim().toLowerCase()).filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    const telefone = [...flach(c.phoneNumbers), ...personen.map(p => p?.phoneNumber)]
      .map(t => String(t ?? '').trim()).filter(t => t.replace(/\D/g, '').length >= 6);
    aus[String(c.id)] = { emails: [...new Set(emails)].slice(0, 10), telefone: [...new Set(telefone)].slice(0, 10) };
  }
  return aus;
}

/**
 * Neue Kontakte zur Ablage dazu (gleiche ID: neuerer Stand gewinnt), mit Zeitpunkt des Abrufs. Ein gescheiterter Abruf
 * loescht die bisherige Adresse nicht, er vermerkt nur `fehlerAm`.
 */
export function kontakteErgaenzen(file, neu, jetzt = new Date(), melde = () => {}) {
  const kontakte = { ...leseKontakteHeilend(file, { jetzt, melde }) };
  const zeit = jetzt.toISOString();
  for (const [id, k] of Object.entries(neu)) {
    if (k.fehler) { kontakte[id] = { ...kontakte[id], fehlerAm: zeit }; continue; }
    // `adresseSeit`: seit wann die heutigen Adressen bekannt sind. Ein aelterer Postfachstand kannte sie noch nicht.
    const alt = kontakte[id];
    const gleich = alt && JSON.stringify(alt.emails || []) === JSON.stringify(k.emails || []);
    kontakte[id] = { ...k, geholtAm: zeit, adresseSeit: gleich ? (alt.adresseSeit || alt.geholtAm || zeit) : zeit };
  }
  schreibeAngebote(file, { version: 1, stand: jetzt.toISOString(), kontakte });
  return Object.keys(kontakte).length;
}

/**
 * Kontakt-IDs offener und angenommener Angebote, deren E-Mail/Telefon noch fehlen - die holt
 * die Lexware-Routine mit get_lexware_contact. Offene zuerst (Telefon-Link der Nachfass-Liste),
 * dann die neuesten angenommenen. Hoechstens `max` je Lauf, damit der erste Lauf klein bleibt;
 * die Ablage fuellt sich ueber die Tage. Bekannte Kontakte kommen nicht jeden Lauf wieder: nur nach einem gescheiterten
 * Abruf, ohne E-Mail nach OHNE_ADRESSE_TAGE (jemand kann sie nachgetragen haben), sonst nach AUFFRISCHEN_TAGE.
 */
export const OHNE_ADRESSE_TAGE = 7;
export const AUFFRISCHEN_TAGE = 60;
export function fehlendeKontakte(daten, kontakte, max = 40, jetzt = new Date()) {
  const ids = [
    ...(daten?.angebote || []).slice().sort((a, b) => String(b.datum).localeCompare(String(a.datum))),
    ...(daten?.angenommen || []).slice().sort((a, b) => String(b.datum).localeCompare(String(a.datum))),
  ].map(a => a.kontaktId).filter(Boolean);
  const alt = (k, tage) => jetzt.getTime() - (Date.parse(k.geholtAm || '') || 0) >= tage * TAG_MS;
  // 0 = nie geholt, 1 = erneut holen, 2 = aktuell. Nie geholte zuerst, damit dauerhaft gescheiterte sie nicht verdraengen.
  const rang = (k) => {
    if (!k) return 0;
    if (k.fehlerAm && !(Date.parse(k.geholtAm || '') >= Date.parse(k.fehlerAm))) return 1;
    return alt(k, k.emails?.length ? AUFFRISCHEN_TAGE : OHNE_ADRESSE_TAGE) ? 1 : 2;
  };
  const einmal = [...new Set(ids)];
  return [0, 1].flatMap(r => einmal.filter(id => rang(kontakte[id]) === r)).slice(0, max);
}

/**
 * Kann der Abgleich ueberhaupt sehen, ob dieser Kunde geantwortet hat? null = ja, sonst der Grund. Nur aus der
 * Lexware-Ablage, nie aus gelernten Adressen (die koennten aus kontakt@ stammen, vertraulich).
 * @param {string|null} [mailAm]  Zeitpunkt des Postfachstands: ist die Adresse juenger, kannte er sie noch nicht
 * @returns {null | 'nicht_geholt' | 'abruf_fehler' | 'keine_adresse' | 'adresse_neu'}
 */
export function nichtPruefbar(kontaktId, kontakte = {}, mailAm = null) {
  const k = kontaktId ? kontakte[kontaktId] : null;
  if (!k) return 'nicht_geholt';
  if ((k.emails || []).some(e => !EIGENE_ABSENDER.test(e))) return mailAm && Date.parse(k.adresseSeit || '') > Date.parse(mailAm) ? 'adresse_neu' : null;
  return k.geholtAm || !k.fehlerAm ? 'keine_adresse' : 'abruf_fehler';
}

/** Aelter darf der letzte gute Postfachstand nicht sein (der Dienst laeuft stuendlich; auch: Schalter wieder aus). */
export const MAILSTAND_MAX_STUNDEN = 24;
/**
 * Taugt der Postfachstand fuer "keine Rueckmeldung"? Nicht, wenn das Postfach beim letzten Lauf gestoert war oder der letzte
 * gute Lauf zu lange her ist. `mailAm` ist der Zeitpunkt der jeweiligen Sicht (Inhaber mailAm, Laden ladenAm).
 * @returns {null | 'postfach_gestoert' | 'stand_alt'}
 */
export function mailstandGrund(stand, mailAm, jetzt = new Date()) {
  if (!stand) return null; // nie gelaufen: die Ansicht sagt dann nur, wie lange das Angebot offen ist
  if (!mailAm || Date.parse(mailAm) < Date.parse(stand)) return 'postfach_gestoert';
  return jetzt.getTime() - Date.parse(mailAm) > MAILSTAND_MAX_STUNDEN * 3_600_000 ? 'stand_alt' : null;
}

// --- Nachfass-Vermerke ---------------------------------------------------------

/**
 * Vermerk je Lexware-Angebots-ID in nachfass.json: Ergebnis des Kontakts (Status), Notiz, Wiedervorlage,
 * zustaendig, Absagegrund. Gleiche Dateiform wie die Rueckrufe ({ version, eintraege }), damit aeltere
 * Vermerke weiter gelten. Jeder Klick liest die Datei frisch und haengt an `verlauf` an (wer, wann, was):
 * zwei Plaetze, die gleichzeitig vermerken, verlieren nichts. In Lexware wird dabei nie etwas geaendert.
 *
 * Ohne `status` aendert der Aufruf nur Notiz/Wiedervorlage/zustaendig und laesst das Ergebnis stehen.
 * `wiedervorlage: ''` bzw. `zustaendig: ''` loescht den Wert. "abgesagt" braucht einen Grund aus `gruende`.
 */
export function setzeNachfassVermerk(file, { id, status, actor, notiz, wiedervorlage, zustaendig, absagegrund, jetzt = new Date() }, erlaubt, gruende = []) {
  const key = String(id ?? '').trim();
  if (!key) throw new NachfassFehler('id ist Pflicht');
  if (status !== undefined && status !== null && !erlaubt.includes(status)) throw new NachfassFehler(`Unbekannter Status „${status}“`);
  if (!actor) throw new NachfassFehler('actor ist Pflicht');
  if (status === 'abgesagt' && !gruende.includes(absagegrund)) throw new NachfassFehler('Bitte einen Absagegrund wählen');
  if (wiedervorlage !== undefined && wiedervorlage !== null && wiedervorlage !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(wiedervorlage))) throw new NachfassFehler('Wiedervorlage bitte als Datum');
  const felder = { notiz, wiedervorlage, zustaendig };
  if (!status && Object.values(felder).every(w => w === undefined || w === null)) throw new NachfassFehler('Nichts zu speichern');
  const alle = leseNachfass(file);
  const bisher = alle[key] || {};
  const zeit = jetzt.toISOString();
  const eintrag = { ...bisher, orderId: key, aktualisiertAm: zeit, aktualisiertVon: actor };
  const schritt = { wann: zeit, wer: actor };
  if (status) {
    Object.assign(eintrag, { status, [`${status}Am`]: zeit, [`${status}Von`]: actor });
    schritt.status = status;
    if (status === 'abgesagt') { eintrag.absagegrund = absagegrund; schritt.grund = absagegrund; }
  } else if (bisher.status) {
    // Nur Notiz/Wiedervorlage: der Zeitpunkt des Ergebnisses bleibt der alte (Ruhezeiten rechnen ab dem Ergebnis).
    eintrag.aktualisiertAm = bisher.aktualisiertAm; eintrag.aktualisiertVon = bisher.aktualisiertVon;
    eintrag.geaendertAm = zeit; eintrag.geaendertVon = actor;
  } else {
    eintrag.geaendertAm = zeit; eintrag.geaendertVon = actor;
  }
  if (notiz !== undefined && notiz !== null) { eintrag.notiz = String(notiz).trim().slice(0, 500); schritt.notiz = eintrag.notiz || null; }
  // Geloescht wird mit '' statt durch Weglassen: so gewinnt beim Zusammenfuehren mehrerer Angebote eines
  // Kunden der juengste Eintrag auch dann, wenn er "keine Wiedervorlage mehr" sagt.
  if (wiedervorlage !== undefined && wiedervorlage !== null) { eintrag.wiedervorlage = String(wiedervorlage); schritt.wiedervorlage = wiedervorlage || null; }
  if (zustaendig !== undefined && zustaendig !== null) { eintrag.zustaendig = String(zustaendig).trim().slice(0, 40); schritt.zustaendig = eintrag.zustaendig || null; }
  eintrag.verlauf = [...(bisher.verlauf || []), schritt].slice(-30);
  alle[key] = eintrag;
  schreibeAngebote(file, { version: 1, eintraege: alle });
  return eintrag;
}

export class NachfassFehler extends Error {}

/** nachfass.json lesen; nur eine FEHLENDE Datei ist leer (sonst ueberschriebe der naechste Klick alles). */
export function leseNachfass(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return {};
    throw new Error(`${path.basename(file)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  if (!text.trim()) return {};
  let d;
  try { d = JSON.parse(text); } catch { throw new Error(`${path.basename(file)} ist beschädigt – bitte aus der Sicherung holen`); }
  return d?.eintraege && typeof d.eintraege === 'object' ? d.eintraege : {};
}
