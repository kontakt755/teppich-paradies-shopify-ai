/**
 * GEL-Sendungen sofort bei Bestelleingang im Portal GISA vorbereiten (Benutzer 09.12.2026).
 *
 *   gelKandidat   Bestellung -> Colli (ineinander gerollt, ab 35 kg getrennt), GEL ja/nein, CSV-Zeile oder was fehlt
 *   gelHochladen  Anmeldung + CSV-Import im Portal (nur Import, NIE "freigeben": Freigabe = Kosten + Abholung)
 *   gelLauf       Dashboard-Dienst: je Bestellung genau einmal; CSV liegt immer unter $TP_PRIVAT_DIR/gel/,
 *                 hochgeladen wird nur mit Schalter ("aktiv" in der Konfiguration) und Passwort im
 *                 Schluesselbund (Dienst tp-gel-gisa, Konto = Feld "benutzer" der Konfiguration).
 *
 * Konfiguration: sekretaer/gel-portal-konfig.json, nur privat, immer mit allen vier Feldern (Werte hier erfunden):
 *   {"aktiv": true, "depot": "901", "kunde": "90011", "benutzer": "Testkonto Beispiel"}
 * Fehlt depot, kunde oder benutzer, gibt es keine Anmeldung: leere Angaben koennten als Fehlversuch zaehlen (Kontosperre).
 *
 * Fehlt die Telefonnummer (Depot-Avis braucht sie), legt der Lauf einen Gmail-Entwurf an den Kunden an
 * (nur Entwurf, nie senden) und die Sendung wartet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { inspect } from 'node:util';
import { planeColli, gelCsvZeile, telefonFuerGel } from './gel-sendung.mjs';
import { empfehleWeg, leseZustand, mailauftragVon, LADEN, GLS_MAX, ROLLEN_ZUGABE_CM } from './versand-vorbereitung.mjs';
import { lieferwegVon } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { positionKey } from './auftragsstatus.mjs';
import { baueNachricht } from './smtp.mjs';
import { entwurfAblegen } from './mail-entwuerfe.mjs';

export const GEL_PORTAL = Object.freeze({
  basis: 'https://www.service.equicon.de',
  login: '/gel/dologinCustomer',
  upload: '/gel/customer/SShipmentUpload',
  schluesselbund: 'tp-gel-gisa',
});
/**
 * Kettel- und Sonderware braucht Wochen; die frueheren 7 Tage liessen sie still herausfallen (10.12.2026).
 * Offen heisst: Position nicht "raus"/"erledigt". Die Grenze haelt nur uralten Bestand fern.
 */
export const MAX_ALTER_TAGE = 90;
export const UPLOAD_VERSUCHE = 3;
const MELDUNG_MAX_ZEICHEN = 3000;
const ZEITLIMIT_MS = 30_000;
/** Wege, auf denen die Ware am Ende von uns zum Kunden geht (Kettelware kommt vom Kettler zu uns zurueck). */
const UNSERE_WEGE = new Set(['uns', 'lager', 'kettler']);
const RAUS = new Set(['raus', 'erledigt']);
export const UPLOADS_JE_LAUF = 3;

const journalPfad = privat => path.join(privat, 'sekretaer', 'gel-portal.json');
const konfigPfad = privat => path.join(privat, 'sekretaer', 'gel-portal-konfig.json');
const csvOrdner = privat => path.join(privat, 'gel');
const leer = v => v === null || v === undefined || String(v).trim() === '' || String(v).trim() === '–';
const text = v => (leer(v) ? '' : String(v).trim());
const fingerabdruck = (...t) => createHash('sha1').update(JSON.stringify(t)).digest('hex').slice(0, 12);

function leseJson(datei, leerWert) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return leerWert;
    // Nie e.message: bei kaputtem JSON zitiert Node darin den Dateiinhalt, also auch Anmeldeangaben.
    throw new Error(`${path.basename(datei)} nicht lesbar: ${e.code || 'kein gültiges JSON'}`);
  }
}
function schreibeJson(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}
export const leseGelKonfig = privat => ({ aktiv: leseJson(konfigPfad(privat), {})?.aktiv === true });
/** Wirft mit den Namen der fehlenden Felder, nie mit Werten. */
export function pruefeGelZugang(zugang) {
  const fehlt = ['depot', 'kunde', 'benutzer'].filter(f => !['string', 'number'].includes(typeof zugang?.[f]) || leer(zugang[f]));
  if (fehlt.length) throw new Error(`GEL-Zugang unvollständig: in gel-portal-konfig.json fehlt ${fehlt.join(', ')}`);
  return { depot: text(zugang.depot), kunde: text(zugang.kunde), benutzer: text(zugang.benutzer) };
}
export const leseGelZugang = privat => pruefeGelZugang(leseJson(konfigPfad(privat), {}));
export function leseGelJournal(privat) {
  const j = leseJson(journalPfad(privat), { version: 1, sendungen: {} });
  if (!j?.sendungen || typeof j.sendungen !== 'object' || Array.isArray(j.sendungen)) throw new Error('gel-portal.json nicht lesbar: Aufbau ungültig');
  return j;
}
const IM_PORTAL = ['hochgeladen', 'hochladen'];
const KONFIG_WEG = 'gel-portal-konfig.json fehlt, obwohl schon Sendungen hochgeladen wurden';
/** Verschwunden ist die Konfiguration nur, wenn das Portal schon in Betrieb war; sonst ist es nie eingerichtet worden. */
const konfigVerschwunden = (privat, journal) => !fs.existsSync(konfigPfad(privat)) && Object.values(journal.sendungen).some(e => IM_PORTAL.includes(e?.status));

/**
 * null oder { text, journal }: nicht feststellbar, was im Portal liegt (journal: true) oder ob der Dienst nach der
 * Stoerung noch hochlaedt (Konfiguration kaputt oder verschwunden, obwohl schon hochgeladen wurde). Schalter aus oder
 * nie eingerichtet ist klar.
 */
function gelUnklar(privat) {
  const satz = was => `Unklar, ob die Sendung schon im GEL-Portal angelegt ist – bitte im Portal nachsehen. Solange wird kein Auftrag vorbereitet. Damit es weitergeht, muss die Datei ${was}: am Mac des Control Centers, Ordner „sekretaer“ der Betriebsdaten; Claude oder Codex damit beauftragen.`;
  let journal;
  try { journal = leseGelJournal(privat); } catch { return { journal: true, text: satz('gel-portal.json aus der Sicherung zurückgeholt werden (nicht leer anlegen)') }; }
  try { leseGelKonfig(privat); } catch { return { journal: false, text: satz('gel-portal-konfig.json repariert werden') }; }
  return konfigVerschwunden(privat, journal) ? { journal: false, text: satz('gel-portal-konfig.json wiederhergestellt werden') } : null;
}

/** Die Abholung fuehrt ihre eigene Sperre: eine dort abgelehnte Anmeldung gilt auch fuer den Upload (Kontosperre). */
const anmeldungGesperrt = (privat, journal) => Boolean(journal.anmeldungAbgelehnt || leseAbholung(privat).anmeldungAbgelehnt);
/** Was den Upload gerade fuer alle Sendungen aufhaelt (nur Feld- und Dateinamen), sonst null. */
function uploadStoerung(privat, journal) {
  try {
    if (anmeldungGesperrt(privat, journal)) return 'GEL-Anmeldung abgelehnt, Zugang prüfen und Sperre von Hand lösen';
    leseGelZugang(privat);
  } catch (e) { return e.message; }
  return journal.zugangGemeldet === PASSWORT_FEHLT ? PASSWORT_FEHLT : null;
}

export const MAIL_AUFHEBEN = 'Nicht per Mail beauftragt – im GEL-Portal anlegen';
const zeitpunkt = am => new Date(am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
/** Warum der Dienst eine Sendung mit Mail-Spur (mailauftragVon) nicht anlegt; fuer Karte und Telegram. */
export const mailauftragText = ({ art, am }) => `${art === 'kopiert' ? `Der Auftragstext für die Spedition wurde${am ? ` am ${zeitpunkt(am)}` : ''} kopiert` : 'Für diese Sendung gibt es schon einen Mail-Entwurf an die Spedition'} – erst klären, dann anlegen. Ist die Mail schon raus? Bitte unter „Gesendet“ nachsehen. Ja: nichts weiter anlegen. Nein: auf der Versandkarte „${MAIL_AUFHEBEN}“ drücken. Bis dahin wird nichts im GEL-Portal angelegt.`;

/**
 * Je Sendung hoechstens ein Auftragsweg: Liegt sie im Portal oder laeuft sie bei eingeschaltetem Portal darueber,
 * gibt es keinen Auftrag per Mail. Liefert fuer einen Versandkandidaten null (kein Einwand) oder
 *   { sperre: true, text, kurz, entwurf }   text fuer Karte und Knopf, kurz fuer den Versandbericht (oder null),
 *                                           entwurf: es liegt schon ein Mail-Entwurf
 *   mail: { art, am }  nur wenn allein die Mail-Spur sperrt - ein Mensch darf sie aufheben (hebeMailauftragAuf)
 *   imPortal: true     die Sendung ist im GEL-Portal angelegt
 *   vermerk            wer die Mail-Spur wann aufgehoben hat
 * Ob der Dienst die Sendung ueberhaupt anlegt, sagt allein seine eigene Kandidatenliste, nie eine zweite Regel hier:
 * Was er auslaesst (zu alt, zu gross ...), behaelt Auftragstext und Entwurf, sonst bliebe es still liegen.
 * @param {object|null} p.dienst        Eintrag des Dienstes zu dieser Bestellung (gelKandidat), null = legt er nicht an
 * @param {boolean} [p.unberechnet]     der Dienst konnte diese Bestellung nicht rechnen
 */
export function gelAuftragsweg({ privat, kandidat: c, dienst: k = null, unberechnet = false }) {
  const speditionsWeg = ['GEL', 'Spedition'].includes(c?.weg?.weg);
  const ueberPortal = speditionsWeg && Boolean(k || unberechnet);
  const unklar = gelUnklar(privat);
  if (unklar && (ueberPortal || (unklar.journal && c?.weg?.weg === 'GEL'))) return { sperre: true, text: unklar.text, kurz: 'GEL-Portal unklar – nachsehen', entwurf: false };
  if (unklar?.journal) return null;
  const journal = leseGelJournal(privat);
  const e = journal.sendungen[c.orderId];
  let mail = null; let auf = null;
  try { const z = leseZustand(privat); mail = mailauftragVon(z, c.orderId); auf = z.mailAufgehoben?.[c.orderId] || null; } catch { /* ohne Zustand gibt es auch keine Karte */ }
  // Nach dem Aufheben neu kopiert: die alte Bestaetigung gilt nicht mehr und widerspraeche der Sperre.
  const vermerk = auf && !mail ? `Von ${auf.wer} am ${zeitpunkt(auf.am)} bestätigt: nicht per Mail beauftragt.` : null;
  const sperre = (text, kurz) => ({ sperre: true, text, kurz, entwurf: mail?.art === 'entwurf', vermerk });
  const zusatz = !mail ? '' : mail.art === 'entwurf' ? ' Es liegt auch ein Mail-Entwurf an die Spedition bereit – nicht absenden.' : ' Der Auftragstext wurde auch kopiert – nicht zusätzlich per Mail beauftragen.';
  if (e?.status === 'hochgeladen') {
    const nr = (e.sendungsnummern || []).filter(Boolean).join(', ');
    return { imPortal: true, ...sperre(`Für diese Bestellung ist schon eine Sendung im GEL-Portal angelegt${nr ? ` (${nr})` : ''} – dort prüfen und freigeben. Eine Restlieferung dort von Hand anlegen.${zusatz}`, 'schon im GEL-Portal angelegt') };
  }
  if (e?.status === 'hochladen') return sperre(`Upload wurde unterbrochen – im GEL-Portal nachsehen, ob die Sendung angelegt ist.${zusatz}`, 'Upload unterbrochen – im GEL-Portal nachsehen');
  if (unklar || !ueberPortal || !leseGelKonfig(privat).aktiv) return null;
  if (mail) return { ...sperre(mailauftragText(mail), mail.art === 'entwurf' ? 'Mail-Entwurf da – erst klären, dann anlegen' : 'Auftragstext kopiert – erst klären, dann anlegen'), mail };
  if (!k) return sperre('Der Dienst konnte diese Sendung nicht für das GEL-Portal berechnen, sie ist dort noch nicht angelegt. Claude oder Codex mit der Prüfung beauftragen.', 'für das GEL-Portal nicht berechenbar');
  if (e?.status === 'import-fehler' && e.stand === k.stand) return sperre('GEL-Import fehlgeschlagen – bitte im Portal von Hand anlegen.', 'GEL-Import fehlgeschlagen');
  const stoerung = uploadStoerung(privat, journal);
  if (!k.csv || stoerung) {
    const fehlt = k.csv ? '' : `es fehlt: ${(k.fehlt || []).join(', ') || 'Angaben'}`;
    const gruende = [fehlt, stoerung && `Störung: ${stoerung}`].filter(Boolean).join('; ');
    return sperre(`GEL-Sendung noch nicht angelegt, ${gruende}.${stoerung ? ' Solange wird nichts hochgeladen; Claude oder Codex mit der Behebung beauftragen.' : ''}`, `GEL noch nicht angelegt – ${gruende}`);
  }
  return sperre('Der Auftrag läuft über das GEL-Portal, nicht per Mail.', null);
}
/** Die aeltesten offenen Meldungen, die zusammen in eine Telegram-Nachricht passen (mindestens eine). */
export function gelMeldungenPortion(meldungen = [], maxZeichen = 3500) {
  const teil = [];
  let n = 0;
  for (const t of meldungen) {
    const kurz = String(t).slice(0, maxZeichen);
    if (teil.length && n + kurz.length + 1 > maxZeichen) break;
    teil.push(t); n += kurz.length + 1;
  }
  return teil;
}
/** Nach erfolgreicher Zustellung: genau die zugestellten Meldungen aus dem Journal nehmen (neue bleiben). */
export function gelMeldungenQuittieren(privat, zugestellt = []) {
  let journal;
  try { journal = leseGelJournal(privat); } catch (e) {
    // Das kaputte Journal bleibt unangetastet (Sicherung): der Merker steht im Zustand der Abholung.
    if (zugestellt.includes(stoerungsText(e.message))) aendereAbholung(privat, z => { z.journalGemeldet = e.message; });
    return;
  }
  const offen = Array.isArray(journal.meldungenOffen) ? [...journal.meldungenOffen] : [];
  for (const t of zugestellt) { const i = offen.indexOf(t); if (i >= 0) offen.splice(i, 1); }
  journal.meldungenOffen = offen;
  schreibeJson(journalPfad(privat), journal);
}

const abholPfad = privat => path.join(privat, 'sekretaer', 'gel-abholung.json');
function leseAbholung(privat) {
  const z = leseJson(abholPfad(privat), { version: 1, letzterAbruf: null, sendungen: {} });
  if (!z || typeof z !== 'object') throw new Error('gel-abholung.json nicht lesbar: Aufbau ungültig');
  return z;
}
function aendereAbholung(privat, fn) { const z = leseAbholung(privat); fn(z); schreibeJson(abholPfad(privat), z); }
const stoerungsText = stoerung => `${stoerung} – bis das behoben ist, wird nichts hochgeladen und kein Abholauftrag erkannt.`;
const PASSWORT_FEHLT = 'GEL-Passwort fehlt im Schlüsselbund';
/**
 * Stoerung am Zugang (Angabe fehlt, Datei nicht lesbar, Passwort fehlt): einmal je Stoerung als offene Meldung ins
 * Journal, null = behoben. `stoerung` nennt nur Feld- und Dateinamen. true, wenn sich das Journal geaendert hat.
 */
function merkeStoerung(journal, stoerung) {
  if ((journal.zugangGemeldet ?? null) === stoerung) return false;
  if (!stoerung) { delete journal.zugangGemeldet; return true; }
  journal.zugangGemeldet = stoerung;
  journal.meldungenOffen = [...(Array.isArray(journal.meldungenOffen) ? journal.meldungenOffen : []), stoerungsText(stoerung)];
  return true;
}
const merkePasswort = (journal, passwort) => (passwort ? journal.zugangGemeldet === PASSWORT_FEHLT && merkeStoerung(journal, null) : merkeStoerung(journal, PASSWORT_FEHLT));
/** Fuer die Abholung: Ergebnis der Passwortabfrage im selben Journal merken; zugestellt wird im naechsten gelLauf. */
export function gelPasswortMerken(privat, passwort) {
  const journal = leseGelJournal(privat);
  if (merkePasswort(journal, passwort)) schreibeJson(journalPfad(privat), journal);
}

/**
 * Fehler ohne Anmeldeangaben: das Portal kann sie in Fehlertext oder Adresse zuruecksenden. Jeder Wert wird durch
 * seinen Feldnamen ersetzt; Ursache und Stacktrace fallen dann weg, weil sie denselben Text tragen koennen.
 * Nur fuer die Ausgabe: eingestuft wird immer am Original, sonst wird aus "HTTP 500" bei Depot 500 "HTTP [depot]".
 */
export function gelFehlerOhneWerte(e, { zugang, passwort } = {}) {
  const werte = Object.entries({ passwort, benutzer: zugang?.benutzer, kunde: zugang?.kunde, depot: zugang?.depot })
    .filter(([, w]) => !leer(w))
    .flatMap(([feld, w]) => [String(w), text(w)].flatMap(x => [x, encodeURIComponent(x), new URLSearchParams({ x }).toString().slice(2)]).map(x => [feld, x]))
    .sort((a, b) => b[1].length - a[1].length)
    // Nur als eigenes Wort: die kurze Depotnummer steckt sonst zufaellig in Sendungsnummern.
    .map(([feld, x]) => [feld, new RegExp(`(?<![\\p{L}\\p{N}])${x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu')]);
  const meldung = String(e?.message ?? e);
  if (!werte.some(([, r]) => meldung.search(r) >= 0 || inspect(e, { depth: 5 }).search(r) >= 0)) return e;
  const neu = new Error(werte.reduce((t, [feld, r]) => t.replace(r, `[${feld}]`), meldung));
  neu.name = e?.name || 'Error';
  neu.stack = `${neu.name}: ${neu.message}`;
  neu.abgelehnt = istAbgelehnt(e);
  return neu;
}
/** Anmeldung abgelehnt? Auch dann, wenn ein Wert in der Meldung schon ersetzt ist. */
export const istAbgelehnt = e => e?.abgelehnt === true || /Anmeldung abgelehnt/.test(String(e?.message ?? e));

/** Passwort aus dem macOS-Schluesselbund; null, wenn nicht hinterlegt. Nie ausgeben. */
export function gelPasswort({ benutzer, ausfuehren = execFileSync } = {}) {
  if (leer(benutzer)) return null;
  try {
    const pw = String(ausfuehren('security', ['find-generic-password', '-s', GEL_PORTAL.schluesselbund, '-a', benutzer, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).replace(/\n$/, '');
    return pw || null;
  } catch { return null; }
}

const ABHOLUNG = /abhol|selbstabhol|pickup|saarlandstra/i;

/**
 * Prueft eine Bestellung. null: kein Fall fuer GEL (Test, Storno, Abholung, nichts ueber uns, anderer Weg).
 * @param {object} p
 * @param {object} p.auftrag      Auftrag aus dem Bestellmodell
 * @param {object} [p.roh]        Rohbestellung aus orders.json (shippingAddress, phone, customer)
 * @param {Function} p.datenFuer  (position, auftrag) -> {breiteCm, laengeCm, form, menge, gewichtGm2, dickeMm}
 */
export function gelKandidat({ auftrag: a, roh = null, datenFuer, statusAlle = {}, tarif = null, jetzt = new Date(), glsMax = GLS_MAX }) {
  if (!a?.id || a.testbestellung || a.storniert) return null;
  if (a.datum && jetzt.getTime() - Date.parse(a.datum) > MAX_ALTER_TAGE * 86_400_000) return null;
  if (ABHOLUNG.test(text(a.details?.versandart))) return null;
  const eintrag = p => statusAlle[positionKey(a.id, p.lineItemId)] || null;
  const offen = (a.positionen || []).filter(p => p?.lineItemId && !p.istMuster && (p.menge ?? 1) > 0 && !RAUS.has(eintrag(p)?.status));
  // Nur was wir selbst verschicken und noch nicht raus ist. Direktlieferung vom Hersteller faehrt nicht mit,
  // sperrt aber die uebrigen Positionen nicht mehr. Mit Standardweg-Vorschlag: es gibt oft noch keinen Schritt.
  const ware = offen.filter(p => !p.eigenleistung && UNSERE_WEGE.has(lieferwegVon(p, eintrag(p))?.weg));
  if (!ware.length) return null;
  const hinweise = [];
  const positionen = ware.map((p) => {
    let d = null; try { d = datenFuer(p, a); } catch { d = null; }
    const pos = { id: p.lineItemId, ...(d || {}) };
    // Sonderform (Oval mit geraden Seiten, Halbrund ...): das umschliessende Rechteck ist die Obergrenze fuer
    // Rollenlaenge und Gewicht - genug zum Anlegen, der Mensch prueft vor der Freigabe.
    if (pos.form === 'andere' && pos.breiteCm > 0 && pos.laengeCm > 0) {
      pos.form = 'rechteck';
      hinweise.push(`Sonderform: als Rechteck ${pos.breiteCm} × ${pos.laengeCm} cm gerechnet (Obergrenze), Gewicht vor der Freigabe prüfen.`);
    }
    return pos;
  });
  const mitMass = positionen.filter(p => p.breiteCm > 0 && p.laengeCm > 0);
  // Kurze Seite des groessten Stuecks = Rollenlaenge. Ohne jedes Mass (Kleinteile, Meterware): kein Urteil moeglich.
  const achse = Math.max(0, ...mitMass.map(p => Math.min(p.breiteCm, p.laengeCm)));
  if (!achse) return null;
  const plan = planeColli(positionen);
  hinweise.push(...plan.hinweise);
  const l = a.details?.lieferadresse || {};
  // Versicherungswert = Rechnungsbetrag der Ware (brutto, ohne Versand): netto nach Rabatt x 1,19, samt Kettelservice
  // und Formzuschlag (Eigenleistung am Teppich), ohne Versandzeilen.
  // Eigenleistung nur, wenn alle offene Ware in dieser Sendung liegt - sonst ist nicht belegt, zu welchem Stueck sie gehoert.
  const alleWare = offen.filter(p => !p.eigenleistung).length === ware.length;
  const wertPositionen = [...ware, ...(alleWare ? offen.filter(p => p.eigenleistung && !/versand|fracht|spedition|liefer/i.test(`${text(p.titel)} ${text(p.handle)}`)) : [])];
  const warenwert = wertPositionen.reduce((s, p) => s + (!leer(p.nettoGesamt) && Number.isFinite(Number(p.nettoGesamt)) ? Number(p.nettoGesamt) * 1.19 : (Number(p.preis?.betrag) || 0) * (Number(p.menge) || 1)), 0);
  const packs = plan.colli.length
    ? plan.colli.map(c => ({ laengeCm: c.l, breiteCm: c.b, hoeheCm: c.h, gewichtKg: c.kg, fehlt: c.b ? [] : ['Durchmesser'] }))
    : [{ laengeCm: achse + ROLLEN_ZUGABE_CM, breiteCm: null, hoeheCm: null, gewichtKg: null, fehlt: ['Gewicht'] }];
  // Regel des Inhabers (10.12.2026) in empfehleWeg: kurze Seite ab 205 cm GEL, darunter GLS (dann kein Fall fuer hier).
  const weg = empfehleWeg({ adresse: l, packs, tarif, abholPlz: LADEN.plz, jetzt, warenwert, glsMax, kurzeSeiteCm: achse });
  if (weg.weg !== 'GEL') return null;
  const basis = { orderId: a.id, bestellung: a.name, hinweise, empfehlung: plan.empfehlung, colli: plan.colli };
  const kurzGrund = f => f.replace(/^Position \S+: /, '').replace(/ fehlt oder ist ungültig$/, ' fehlt').replace(/ fehlen oder sind ungültig$/, ' fehlen');
  if (!plan.colli.length || plan.fehlend?.length) {
    return { ...basis, gel: true, csv: null, fehlt: plan.fehlend?.length ? [...new Set(plan.fehlend.map(kurzGrund))] : ['Maße/Gewicht'], stand: fingerabdruck(positionen) };
  }
  const adr = roh?.shippingAddress || {};
  const telefon = [adr.phone, roh?.phone, roh?.customer?.phone, l.telefon, a.details?.kunde?.telefon].map(text).find(t => telefonFuerGel(t)) || null;
  const land = text(adr.countryCodeV2) || 'DE';
  const sendung = {
    referenz: a.name, datum: jetzt,
    empfaenger: { name1: text(adr.name) || text(l.name), name2: text(adr.company), strasse: [text(adr.address1), text(adr.address2)].filter(Boolean).join(' ') || text(l.strasse), land: land === 'DE' ? 'D' : land, plz: text(adr.zip) || text(l.plz), ort: text(adr.city) || text(l.ort) },
    colli: plan.colli.map(c => ({ kg: c.kg, l: c.l, b: c.b, h: c.h })), telefon, warenwertEuro: Math.round(warenwert * 100) / 100,
  };
  let csv = null; let fehlt = [];
  try { csv = gelCsvZeile(sendung); } catch (e) { fehlt = String(e.message).replace(/^GEL-CSV: es fehlt /, '').split(', '); }
  return { ...basis, gel: true, csv, fehlt, telefonFehlt: !telefon, email: text(roh?.email) || text(roh?.customer?.email) || null, kunde: sendung.empfaenger.name1, stand: fingerabdruck(sendung.empfaenger, sendung.colli, telefon, sendung.warenwertEuro) };
}

const cookies = antwort => (antwort.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');

/** Windows-1252 belegt 0x80-0x9F mit diesen Zeichen (\0 = in 1252 nicht belegt). */
const WIN1252_80 = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';
const WIN1252 = new Map([...WIN1252_80].map((z, i) => [z, 0x80 + i]).filter(([z]) => z !== '\0'));
/** Buchstaben ohne Zerlegung in Grundbuchstabe + Akzent. */
const WIN1252_ERSATZ = new Map([['Ł', 'L'], ['ł', 'l'], ['ı', 'i'], ['Đ', 'D'], ['đ', 'd']]);
const win1252Byte = (z) => {
  const c = z.codePointAt(0);
  if (c <= 0xff && !(c >= 0x80 && c <= 0x9f)) return c;
  return WIN1252.get(z) ?? null;
};
/**
 * Text als Windows-1252-Bytes, wie das Portal sie liest (Buffer 'latin1' nahm nur das untere Byte: Ł wurde "A").
 * Was es in 1252 nicht gibt, wird lesbar ersetzt (ř -> r, Ł -> L), sonst "?". Je Codepoint, nicht je UTF-16-Einheit.
 */
export function alsWin1252(text) {
  const bytes = [];
  for (const z of String(text ?? '').normalize('NFC')) {
    const b = win1252Byte(z);
    if (b !== null) { bytes.push(b); continue; }
    const rest = [...(WIN1252_ERSATZ.get(z) ?? z.normalize('NFD').replace(/\p{M}/gu, ''))].map(win1252Byte);
    if (rest.every(x => x !== null)) bytes.push(...rest); else bytes.push(0x3f);
  }
  return Buffer.from(bytes);
}

/**
 * Anmelden und eine CSV-Datei in den Sendungsimport laden. Wirft bei jedem Zweifel.
 * Erzeugt KEINE Sendung und gibt nichts frei: der Schritt "Sendungen erzeugen" bleibt beim Menschen.
 */
/** Anmelden; gibt den Cookie-Kopf der Sitzung zurueck. Wirft "GEL-Anmeldung abgelehnt" (nie wiederholen: Kontosperre). */
export async function gelAnmelden({ zugang, passwort, fetchImpl = fetch }) {
  const { depot, kunde, benutzer } = pruefeGelZugang(zugang);
  if (!passwort) throw new Error('GEL-Passwort fehlt im Schlüsselbund (tp-gel-gisa)');
  const form = new URLSearchParams({ depot, knr: kunde, username: benutzer, password: passwort });
  const login = await fetchImpl(`${GEL_PORTAL.basis}${GEL_PORTAL.login}`, { method: 'POST', body: form, redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(ZEITLIMIT_MS) });
  const sitzung = cookies(login);
  const ziel = login.headers.get('location') || '';
  const loginText = login.status === 200 ? await login.text() : '';
  if (!sitzung || /inkorrekt|customer_login\.jsp/i.test(ziel) || /inkorrekt/i.test(loginText)) throw new Error(`GEL-Anmeldung abgelehnt (HTTP ${login.status})`);
  return sitzung;
}

export async function gelHochladen({ csv, dateiname, zugang, passwort, fetchImpl = fetch }) {
  // `wiederholbar`: der Fehler kam, bevor irgendetwas gespeichert wurde (Netz, 5xx) - ein neuer Versuch erzeugt keine Dublette.
  let gespeichert = false;
  try { return await hochladen({ csv, dateiname, zugang, passwort, fetchImpl, speichertJetzt: () => { gespeichert = true; } }); } catch (roh) {
    const e = gelFehlerOhneWerte(roh, { zugang, passwort });
    const m = String(roh?.message || roh);
    // `unklar`: beim Speichern abgebrochen - die Sendung kann schon im Portal stehen, nie von selbst wiederholen.
    e.unklar = gespeichert;
    e.wiederholbar = !gespeichert && !/Anmeldung abgelehnt|keine importierbare Zeile|Passwort fehlt/.test(m) && (/HTTP 5\d\d/.test(m) || ['TimeoutError', 'AbortError', 'TypeError'].includes(roh?.name));
    throw e;
  }
}

async function hochladen({ csv, dateiname, zugang, passwort, fetchImpl, speichertJetzt }) {
  const sitzung = await gelAnmelden({ zugang, passwort, fetchImpl });
  const daten = new FormData();
  // Das Portal erwartet Windows-1252/Latin-1 wie aus Excel; Umlaute sonst kaputt.
  daten.append('shipment_data_file_name', new Blob([alsWin1252(`${csv}\r\n`)], { type: 'text/csv' }), dateiname);
  const up = await fetchImpl(`${GEL_PORTAL.basis}${GEL_PORTAL.upload}`, { method: 'POST', body: daten, headers: { cookie: sitzung }, redirect: 'manual', signal: AbortSignal.timeout(ZEITLIMIT_MS) });
  if (up.status >= 400) throw new Error(`GEL-Import nicht angenommen (HTTP ${up.status})`);
  // Der Upload liest nur ein und leitet auf die Vorschau (shipmentimport_display.jsp). Erst "SPEICHERN" erzeugt die
  // Sendung (Status V, nicht freigegeben): je gueltige Zeile shipmentimport_ajax.jsp?a=store&id=<Zeile> (09.12.2026).
  const ort = up.headers.get('location');
  const vorschau = ort ? await fetchImpl(new URL(ort, `${GEL_PORTAL.basis}/gel/customer/`).href, { headers: { cookie: sitzung }, signal: AbortSignal.timeout(ZEITLIMIT_MS) }) : up;
  if (vorschau.status >= 400) throw new Error(`GEL-Import: Vorschau nicht lesbar (HTTP ${vorschau.status})`);
  const html = Buffer.from(await vorschau.arrayBuffer()).toString('latin1');
  const zeilen = [...html.matchAll(/<td\s+id="(sts_\d+)"\s+class="[^"]*\bvalid\b[^"]*"/g)]
    .map(m => html.match(new RegExp(`<td\\s+id="${m[1]}_idx"\\s*>\\s*(\\d+)\\s*<`))?.[1]).filter(Boolean);
  const gesamt = html.match(/Anzahl Sendungsdaten:\s*(\d+)/)?.[1];
  if (!zeilen.length) throw new Error(`GEL-Import: keine importierbare Zeile (eingelesen ${gesamt ?? '?'})`);
  const sendungen = [];
  speichertJetzt();
  for (const id of zeilen) {
    // eslint-disable-next-line no-await-in-loop -- wie im Portal: Zeile fuer Zeile
    const a = await fetchImpl(`${GEL_PORTAL.basis}/gel/customer/shipmentimport_ajax.jsp?a=store&id=${encodeURIComponent(id)}`, { headers: { cookie: sitzung }, signal: AbortSignal.timeout(ZEITLIMIT_MS) });
    const xml = Buffer.from(await a.arrayBuffer()).toString('latin1');
    const feld = n => xml.match(new RegExp(`<${n}>\\s*([^<]*?)\\s*</${n}>`))?.[1] ?? '';
    if (feld('status') !== 'OK') throw new Error(`GEL-Import Zeile ${id} nicht gespeichert: ${feld('error') || `HTTP ${a.status}`}`);
    sendungen.push(feld('snr'));
  }
  return { ok: true, sendungsnummern: sendungen };
}

function telefonMail({ kandidat }) {
  return {
    betreff: `Ihre Bestellung ${kandidat.bestellung}: Telefonnummer für die Spedition`,
    text: [`Guten Tag${kandidat.kunde ? ` ${kandidat.kunde}` : ''},`, '',
      `vielen Dank für Ihre Bestellung ${kandidat.bestellung}. Ihr Teppich kommt per Spedition (GEL Express). Die Spedition ruft vor der Zustellung an, um den Termin abzustimmen.`,
      'Dafür brauchen wir Ihre Telefonnummer. Bitte antworten Sie kurz auf diese Mail.', '',
      'Mit freundlichen Grüßen', LADEN.name].join('\n'),
  };
}

/**
 * Im Portal angelegte Sendungen, deren Bestellung der Dienst nicht mehr als GEL-Fall rechnet. Kein Fall sind: schon
 * (teilweise) verschickt, zu alt, Bestellung unbekannt oder in diesem Takt nicht berechenbar - dann ist nichts belegt.
 */
export function verwaisteSendungen({ journal, kandidaten = [], auftraege = [], statusAlle = {}, unberechnet = new Set(), jetzt = new Date() }) {
  const dran = new Set(kandidaten.filter(Boolean).map(k => k.orderId));
  return Object.entries(journal?.sendungen || {}).flatMap(([orderId, eintrag]) => {
    if (eintrag?.status !== 'hochgeladen' || eintrag.geaendert || dran.has(orderId) || unberechnet.has(orderId)) return [];
    const a = auftraege.find(x => x?.id === orderId);
    if (!a || (a.datum && jetzt.getTime() - Date.parse(a.datum) > MAX_ALTER_TAGE * 86_400_000)) return [];
    const ware = (a.positionen || []).filter(p => p?.lineItemId && !p.istMuster && !p.eigenleistung);
    if (ware.some(p => RAUS.has(statusAlle[positionKey(orderId, p.lineItemId)]?.status))) return [];
    return [{ orderId, eintrag, grund: a.storniert ? 'Bestellung storniert' : 'Bestellung nach dem Anlegen geändert' }];
  });
}

/**
 * Minutentakt des Dashboard-Dienstes. Jede Bestellung genau einmal: hochgeladen wird nie ein zweites Mal,
 * auch wenn sich die Bestellung spaeter aendert (dann Vermerk "geaendert", der Mensch prueft im Portal).
 * Das Journal wird vor und nach jedem Upload geschrieben: bricht der Dienst dazwischen ab, bleibt "hochladen"
 * stehen und wird nie von selbst wiederholt (sonst zweite Sendung im Portal).
 * `meldungen`: was ein Mensch wissen muss (angelegt, Daten fehlen, geaendert) - je Stand genau einmal, fuer Telegram.
 */
export async function gelLauf({ privat, kandidaten, passwortLesen = gelPasswort, hochladen = gelHochladen, zugangLesen = null, ablegen = entwurfAblegen, jetzt = new Date(), auftraege = [], statusAlle = {}, unberechnet = new Set() }) {
  const ergebnis = { neu: 0, hochgeladen: 0, entwuerfe: 0, fehler: [], meldungen: [] };
  let journal;
  try { journal = leseGelJournal(privat); } catch (e) {
    // Ohne Journal ist unbekannt, was schon im Portal liegt: nichts tun, nichts ueberschreiben, einmal melden.
    ergebnis.fehler.push(e.message);
    // Ist auch die Ablage des Merkers kaputt, bleibt es beim Fehler im Protokoll: sonst kaeme die Meldung jede Minute.
    try { if (leseAbholung(privat).journalGemeldet !== e.message) ergebnis.meldungen.push(stoerungsText(e.message)); } catch (z) { ergebnis.fehler.push(z.message); }
    return ergebnis;
  }
  try { if (leseAbholung(privat).journalGemeldet) aendereAbholung(privat, (z) => { delete z.journalGemeldet; }); } catch { /* meldet die Abholung selbst */ }
  // Meldungen stehen im Journal, bis der Aufrufer sie quittiert (gelMeldungenQuittieren): faellt Telegram aus, kommen sie wieder.
  journal.meldungenOffen = Array.isArray(journal.meldungenOffen) ? journal.meldungenOffen : [];
  // Jede Meldung passt sicher in eine Telegram-Nachricht: gespeichert wird genau das, was zugestellt wird.
  const melde = (t) => { journal.meldungenOffen.push(String(t).slice(0, MELDUNG_MAX_ZEICHEN)); };
  // Kaputte Konfiguration: wie eine fehlende Angabe behandeln, sonst erreicht die Meldung niemanden.
  let konfig = { aktiv: false }; let stoerung = null;
  try { konfig = leseGelKonfig(privat); } catch (e) { stoerung = e.message; }
  if (!stoerung && konfigVerschwunden(privat, journal)) stoerung = KONFIG_WEG;
  if (stoerung) ergebnis.fehler.push(stoerung);
  const sichern = () => schreibeJson(journalPfad(privat), journal);
  const gesperrt = () => anmeldungGesperrt(privat, journal);
  // Fehlt eine Anmeldeangabe, ruhen Upload und Abholung - auch ohne wartende Sendung. Einmal je Stoerung melden, nur mit Feldnamen.
  // Ob das Passwort da ist, zeigt erst die naechste echte Abfrage (Upload oder Abholung), nicht jeder Takt.
  if ((konfig.aktiv || stoerung) && !gesperrt()) {
    if (!stoerung) try { leseGelZugang(privat); } catch (e) { stoerung = e.message; }
    if ((stoerung || journal.zugangGemeldet !== PASSWORT_FEHLT) && merkeStoerung(journal, stoerung)) ergebnis.neu += 1;
  } else if (!konfig.aktiv && !stoerung && merkeStoerung(journal, null)) ergebnis.neu += 1; // Schalter aus: eine spaetere Stoerung ist neu
  let passwort; let zugang; let gelZugang;
  let uploads = 0;
  // Fehlt das Passwort oder eine Anmeldeangabe, entfaellt nur der Upload; Vorbereitung, Meldungen und Telefon-Anfragen laufen fuer alle weiter.
  let ohneAnmeldung = false;
  for (const k of kandidaten.filter(Boolean)) {
    const alt = journal.sendungen[k.orderId];
    if (alt?.status === 'hochgeladen') {
      if (alt.stand !== k.stand && !alt.geaendert) {
        alt.geaendert = jetzt.toISOString(); ergebnis.neu += 1;
        melde(`${k.bestellung}: Bestellung nach dem Anlegen geändert – Sendung im GEL-Portal prüfen.`);
      }
      continue;
    }
    if (alt?.status === 'hochladen') {
      if (!alt.gemeldet) { alt.gemeldet = jetzt.toISOString(); ergebnis.neu += 1; melde(`${k.bestellung}: Upload wurde unterbrochen – im GEL-Portal nachsehen, ob die Sendung angelegt ist.`); }
      continue;
    }
    if (alt?.status === 'import-fehler' && alt.stand === k.stand) continue;
    const eintrag = { bestellung: k.bestellung, stand: k.stand ?? null, am: jetzt.toISOString(), colli: (k.colli || []).length, empfehlung: k.empfehlung, hinweise: k.hinweise };
    if (!k.csv) {
      if (alt && alt.stand === k.stand && alt.status !== 'csv-bereit') continue;
      if (k.telefonFehlt && k.email && zugangLesen && alt?.status !== 'telefon-angefragt') {
        try {
          zugang ??= zugangLesen();
          const m = telefonMail({ kandidat: k });
          const { daten } = baueNachricht({ von: { name: zugang.absenderName, adresse: zugang.absender }, an: [k.email], betreff: m.betreff, text: m.text, datum: jetzt });
          // eslint-disable-next-line no-await-in-loop -- selten, nacheinander
          await ablegen(zugang, daten);
          journal.sendungen[k.orderId] = { ...eintrag, status: 'telefon-angefragt', fehlt: k.fehlt };
          ergebnis.entwuerfe += 1; ergebnis.neu += 1;
          melde(`${k.bestellung}: Telefonnummer fehlt – Mail-Entwurf an den Kunden liegt im Postfach, bitte senden.`);
          continue;
        } catch (e) { ergebnis.fehler.push(`${k.bestellung}: Entwurf ${String(e.message).split('\n')[0]}`); }
      }
      if (alt?.status !== 'telefon-angefragt') {
        journal.sendungen[k.orderId] = { ...eintrag, status: 'daten-fehlen', fehlt: k.fehlt }; ergebnis.neu += 1;
        melde(`${k.bestellung}: GEL-Sendung noch nicht angelegt, es fehlt: ${(k.fehlt || []).join(', ') || 'Angaben'}.`);
      }
      continue;
    }
    if (!(alt?.status === 'csv-bereit' && alt.stand === k.stand)) {
      const dateiname = `gel-${String(k.bestellung).replace(/[^\w-]/g, '')}-${jetzt.toISOString().slice(0, 10)}.csv`;
      fs.mkdirSync(csvOrdner(privat), { recursive: true, mode: 0o700 });
      // Dieselben Bytes wie beim Upload: die Datei wird ohne Schalter oder nach Importfehler von Hand hochgeladen.
      fs.writeFileSync(path.join(csvOrdner(privat), dateiname), alsWin1252(`${k.csv}\r\n`), { mode: 0o600 });
      journal.sendungen[k.orderId] = { ...eintrag, status: 'csv-bereit', datei: dateiname };
      ergebnis.neu += 1;
    }
    // Eine abgelehnte Anmeldung wird nie wiederholt (Kontosperre); zuruecksetzen nur von Hand im Journal.
    if (konfig.aktiv && gesperrt() && !journal.sperreGemeldet) {
      journal.sperreGemeldet = jetzt.toISOString(); ergebnis.neu += 1;
      melde('GEL-Anmeldung wurde abgelehnt – es wird nichts mehr hochgeladen, bis der Zugang geprüft und die Sperre von Hand gelöst ist.');
    }
    if (!konfig.aktiv || gesperrt() || uploads >= UPLOADS_JE_LAUF) continue;
    if (ohneAnmeldung) continue;
    // Je Sendung ein Auftragsweg: Mail-Entwurf da oder Auftragstext kopiert - dann entscheidet ein Mensch, nie der Dienst.
    let mail;
    try { mail = mailauftragVon(leseZustand(privat), k.orderId); } catch (e) { ergebnis.fehler.push(`${k.bestellung}: ${e.message.split(':')[0]} – nicht hochgeladen`); continue; }
    const eintragJetzt = journal.sendungen[k.orderId];
    if (!mail) delete eintragJetzt.entwurfGemeldet;
    else {
      if (!eintragJetzt.entwurfGemeldet) { eintragJetzt.entwurfGemeldet = jetzt.toISOString(); ergebnis.neu += 1; melde(`${k.bestellung}: ${mailauftragText(mail)}`); }
      continue;
    }
    try { gelZugang ??= leseGelZugang(privat); } catch (e) { ohneAnmeldung = true; ergebnis.fehler.push(e.message); continue; }
    passwort ??= passwortLesen(gelZugang);
    if (merkePasswort(journal, passwort)) ergebnis.neu += 1;
    if (!passwort) { ohneAnmeldung = true; ergebnis.fehler.push(PASSWORT_FEHLT); continue; }
    uploads += 1;
    const e0 = journal.sendungen[k.orderId];
    journal.sendungen[k.orderId] = { ...e0, status: 'hochladen', versuche: (e0.versuche || 0) + 1 };
    sichern();
    try {
      // eslint-disable-next-line no-await-in-loop -- hoechstens drei, nacheinander
      const r = await hochladen({ csv: k.csv, dateiname: e0.datei, zugang: gelZugang, passwort });
      const nummern = r?.sendungsnummern ?? [];
      journal.sendungen[k.orderId] = { ...e0, status: 'hochgeladen', hochgeladenAm: jetzt.toISOString(), sendungsnummern: nummern };
      ergebnis.hochgeladen += 1;
      melde(`${k.bestellung}: im GEL-Portal angelegt${nummern.filter(Boolean).length ? ` (${nummern.filter(Boolean).join(', ')})` : ''}, noch nicht freigegeben.${(k.hinweise || []).length ? ` ${k.hinweise.join(' ')}` : ''}`);
    } catch (e) {
      const meldung = String(e.message).split('\n')[0];
      const versuche = (e0.versuche || 0) + 1;
      if (istAbgelehnt(e)) {
        journal.sendungen[k.orderId] = e0; journal.anmeldungAbgelehnt = jetzt.toISOString(); ergebnis.neu += 1;
        ergebnis.fehler.push(`${k.bestellung}: ${meldung}`);
        journal.sperreGemeldet = jetzt.toISOString();
        melde('GEL-Anmeldung abgelehnt – es wird nichts mehr hochgeladen, bis der Zugang geprüft ist.');
        sichern();
        break;
      }
      if (e.unklar) {
        // Beim Speichern abgebrochen: bleibt "hochladen" und damit fuer immer gesperrt, bis ein Mensch im Portal nachgesehen hat.
        journal.sendungen[k.orderId] = { ...e0, status: 'hochladen', versuche, fehler: meldung, gemeldet: jetzt.toISOString() };
        ergebnis.fehler.push(`${k.bestellung}: ${meldung}`);
        melde(`${k.bestellung}: Upload beim Speichern abgebrochen (${meldung}) – im GEL-Portal nachsehen, ob die Sendung angelegt ist. Es wird nichts von selbst wiederholt.`);
      } else if (e.wiederholbar && versuche < UPLOAD_VERSUCHE) {
        // Netz oder Portal kurz weg, nichts gespeichert: beim naechsten Takt noch einmal.
        journal.sendungen[k.orderId] = { ...e0, versuche };
      } else {
        // Ein abgelehnter Import wird nicht im Minutentakt wiederholt: der Mensch sieht die CSV.
        journal.sendungen[k.orderId] = { ...e0, status: 'import-fehler', fehler: meldung, versuche };
        ergebnis.fehler.push(`${k.bestellung}: ${meldung}`);
        melde(`${k.bestellung}: GEL-Import fehlgeschlagen (${meldung}) – bitte von Hand anlegen, die Datei liegt unter gel/${e0.datei}.`);
      }
      ergebnis.neu += 1;
    }
    sichern();
  }
  // Angelegt, aber kein GEL-Fall mehr (neue Masse, anderer Weg, storniert): ohne diese Meldung bliebe die alte Sendung
  // mit falschen Massen freigebbar im Portal liegen (30.12.2026, Bestellung nach dem Anlegen umgestellt).
  for (const { eintrag, grund } of verwaisteSendungen({ journal, kandidaten, auftraege, statusAlle, unberechnet, jetzt })) {
    eintrag.geaendert = jetzt.toISOString(); ergebnis.neu += 1;
    const nr = (eintrag.sendungsnummern || []).filter(Boolean).join(', ');
    melde(`${eintrag.bestellung}: ${grund} – die Sendung im GEL-Portal${nr ? ` (${nr})` : ''} passt nicht mehr. Nicht freigeben, dort löschen oder berichtigen.`);
  }
  if (ergebnis.neu || ergebnis.hochgeladen) sichern();
  ergebnis.meldungen = [...journal.meldungenOffen];
  return ergebnis;
}
