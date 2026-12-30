/**
 * API der Ladenpost (#/post, #3427): verbindet das Laden-Postfach (operations/lib/ladenpost.mjs) mit der Kundenakte.
 * Mailinhalte werden nirgends abgelegt; im Arbeitsspeicher stehen nur die Ordnerliste, Absender und Betreff der
 * letzten Wochen und je geoeffneter Mail die Gegenadresse, damit keine Kundenadresse in einer URL landet.
 * Auf Platte (privat): Notizen und Staende (ladenpost-vorgaenge.json), Sendekennungen (ladenpost-gesendet.json),
 * Textbausteine (ladenpost-bausteine.json).
 * Gesendet, verschoben und markiert wird nur auf einen Klick; Claude schreibt nur Entwuerfe.
 */
import { ApiError } from './dashboard-api.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as post from '../operations/lib/ladenpost.mjs';
import * as schreib from '../operations/lib/ladenpost-schreiben.mjs';
import { AKTIONEN, ladenSchriebAn, andererPlatzText, platzVon, selbst, werText, abwesendAm, abwesendPfad, entferneAbwesend, entferneBegonnen, fremdeAenderungen, fremderTermin, RUECKGAENGIG_MS, klaereBegonnen, klickStand, leseAbwesend, leseVersand, leseVorgaenge, merkeAntworten, merkeBegonnen, merkeVersand, nimmZurueck, pruefeKlick, schreibeJson, setzeAbwesend, setzeVorgang, uebergabeVon, versandPfad, vorgaengePfad, VorgangFehler, VorgangVeraltet } from '../operations/lib/ladenpost-vorgaenge.mjs';
import { EntwurfFehler, entwurfAus, frageClaude, promptFuer } from '../operations/lib/ladenpost-entwurf.mjs';
import { erzeugeVorschlag, kiSchalter, VorschlagGesperrt } from '../operations/lib/ladenpost-ki.mjs';
import { alleLieferantenNamen, produktNamenAus } from '../operations/lib/ladenpost-ki-fakten.mjs';
import { ladenPersonenPfad, lesePersonen } from '../operations/lib/laden.mjs';
import { UNZUSTELLBAR, nurVerzoegert, offenerPlatzhalter, tagVon, teileZitat, ungeoeffneteMails, vorgangStand } from '../docs/ai-dashboard/lib/ladenpost.mjs';
import { ausVorschlag, kiSendeFehler, kiZeilen } from '../docs/ai-dashboard/lib/ladenpost-ki-senden.mjs';
import { gesendetAn, leseLadenZugang, ladenPostfachPfad } from '../operations/lib/laden-mails.mjs';
import { lesePostfach, postfachPfad } from '../operations/lib/nachfass-versand.mjs';
import { leseStammdaten, stammdatenPfad, stammdatenFuer } from '../operations/lib/lieferanten.mjs';
import { domainVon, lieferantZurDomain } from '../docs/ai-dashboard/lib/lieferbelege.mjs';

const ORDNER_FRISCH_MS = 60_000;
const GEMERKT_MAX = 300;
const VERLAUF_TAGE = 365;
/** So weit zurueck zaehlen Mails fuer "wer ist dran"; ein von Hand oder beim Senden gesetzter Stand bleibt laenger. */
const STAND_TAGE = 30;
const MERKEN_AB_TAGE = 14;
/**
 * So weit holt die Uebersicht hoechstens zurueck. Normal sind es STAND_TAGE; war sie laenger nicht offen (Feiertage,
 * Rechner aus), reicht das Fenster bis vor den letzten Blick, damit eine offene Mail ohne Vorgang nicht still aus dem
 * Fenster faellt, bevor sie gemerkt ist (Monatslauf, Weg 9). Der letzte Blick steht in ladenpost-uebersicht.json.
 */
const FENSTER_MAX_TAGE = 120;
const UEBERSICHT_MERKEN_MS = 3_600_000;
const STAND_FRISCH_MS = 90_000;
const HAUPT_FRISCH_MS = 10 * 60_000;
const HAUPT_WARTEN_MS = 10_000;
const EMPFAENGER_MAX = 10;
/** Klicks, nach denen der Kunde nicht mehr bei uns steht: ohne gezeigten Stand verdeckten sie eine Mail, die niemand sah. */
const SCHLIESST = new Set(['erledigt', 'warten-kunde', 'warten-lieferant', 'meldet-sich']);
/** Klaerung eines unklaren Versands von Hand (siehe unklareVersande). */
const KLAEREN = new Set(['versand-angekommen', 'versand-nicht-angekommen']);
const ohneStand = () => new ApiError(400, 'Bitte die Seite neu laden und noch einmal klicken.');
/** So lange wartet das Senden hoechstens auf das Hauptpostfach (kontakt@), wenn dessen Stand nicht frisch ist. */
const SENDEN_HAUPT_MS = 5_000;
/**
 * Eine Mail aus Outlook traegt die Uhrzeit des Absendens; im Ordner "Gesendet" liegt sie oft erst Sekunden spaeter.
 * Stempel bis zu einer Minute vor dem gezeigten Stand zaehlen deshalb noch als "nicht gesehen" (Gegenpruefung P3-2),
 * ausser die Mail stand nachweislich in der rechten Spalte (`gezeigt`, P3-b).
 */
const AUSSEN_VORLAUF_MS = 60_000;
const BESTELLDATEN_FEHLEN = 'Die Bestelldaten sind gerade nicht lesbar. Deshalb ist unklar, zu welchem Kunden diese Bestellmail gehört.';
// Der Ausweg, solange die Bestelldaten fehlen: Einsortieren prueft keinen Vorgang und geht weiter (Pruefung PR 3582).
const BESTELLDATEN_AUSWEG = 'Über „In Ordner legen“ kannst du die Mail trotzdem einsortieren.';
const NOCH_NICHT = 'Deine Mail ist noch nicht raus. Soll sie zusätzlich rausgehen, klicke noch einmal auf „Senden“.';
const berlin = (d, o) => d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', ...o });
/** "um 10:01 Uhr", an einem anderen Tag "am 22.12. um 10:01 Uhr". */
const zeitText = (am, jetzt) => { const d = new Date(am); return `${tagVon(d) === tagVon(jetzt) ? '' : `am ${berlin(d, { day: '2-digit', month: '2-digit' })} `}um ${berlin(d, { hour: '2-digit', minute: '2-digit' })} Uhr`; };
const WEITER_MAX = 60;
const VORSCHLAEGE_MAX = 400;
const BAUSTEINE_MAX = 60;
/** So lange gilt "schreibt gerade" ohne neues Lebenszeichen der Ansicht (die meldet sich jede Minute). */
const SCHREIBT_MS = 3 * 60_000;
/**
 * Bis wann der Bildschirm die Mails eines Kunden kennt: die neueste gezeigte, mindestens aber eine Minute vor dem Abruf.
 * Der Abstand faengt ab, dass Mailserver nur volle Sekunden kennen und ihre Uhr abweichen kann.
 * Gilt fuer die Kundenspalte (sie zeigt alle Mails im Verlauf), nicht fuer eine einzelne Mail: siehe mail().
 */
/**
 * Unzustellbar-Meldungen derselben Sekunde (IMAP kennt nur Sekunden) bekommen je eine Millisekunde Abstand, nach
 * Kennung geordnet: so laesst sich die gezeigte allein abhaken (Gegenpruefung P3-d). Andere Adressen bleiben, wie sie sind.
 */
function gestaffelt(adresse, mails) {
  if (!UNZUSTELLBAR.test(adresse || '')) return mails;
  const je = new Map();
  for (const m of mails) if (m.id && !m.vonUns && m.am) { const k = new Date(m.am).toISOString(); if (!je.has(k)) je.set(k, new Set()); je.get(k).add(m.id); }
  const versatz = new Map();
  for (const ids of je.values()) [...ids].sort().forEach((id, i) => versatz.set(id, i));
  return mails.map(m => (versatz.get(m.id) ? { ...m, am: new Date(Date.parse(m.am) + versatz.get(m.id)).toISOString() } : m));
}
/**
 * Bis wohin ein Unzustellbar-Vorgang zuletzt abgeschlossen wurde ("Erledigt", Antwort, "Warten auf …": Eintraege mit
 * `gesehen`), unabhaengig von spaeteren Klicks wie "Ich übernehme" (P3-c).
 */
function abgeschlossenBis(v) {
  const e = (v?.eintraege || []).filter(x => x.gesehen || x.art === 'erledigt' || x.art === 'gesendet').at(-1);
  if (!e) return '';
  // Eintraege von vor der zweiten Pruefrunde tragen kein `gesehen`: dann der Stand, wenn er von diesem Eintrag stammt.
  return e.gesehen || (v.stand?.am === e.am ? v.stand.gesehen || e.am : e.am);
}
const kenntBis = (jetzt, mails) => [new Date(jetzt.getTime() - 60_000).toISOString(), ...mails.filter(m => m.am && !m.vonUns).map(m => m.am)].sort().at(-1);
const hoechstens = (arbeit, ms) => { let uhr; return Promise.race([arbeit, new Promise((_, nein) => { uhr = setTimeout(() => nein(new Error('Zeitlimit')), ms); })]).finally(() => clearTimeout(uhr)); };
const ANHANG_MAX = 15 * 1024 * 1024;
const AUTOMAT = /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|nicht[-_.]?antworten|newsletter|news|mailer-daemon|postmaster|bounces?|notifications?)\b|@(?:[a-z0-9-]+\.)*shopify(?:email)?\.com$/i;

/**
 * Ladenpost: Rueckfragen (409) und Hinweise (4xx) nennen Kundenadressen und kontakt@-Uhrzeiten. Ins Protokoll kommt nur
 * die Art, nie der Wortlaut (dashboard-log: keine Kundendaten im Protokoll).
 */
export function protokollText(pathname, status, body) {
  if (/^\/api\/laden\/post-/.test(String(pathname || '')) && status >= 400 && status < 500) return status === 409 ? 'Rückfrage (Wortlaut nicht protokolliert)' : 'Hinweis an den Laden (Wortlaut nicht protokolliert)';
  return body?.technisch || body?.error || '';
}

/**
 * Wie lange die Suche nach Outlook-Antworten vor dem Senden dauerte: nur Dauer, Zahl der Empfaenger und Ausgang, nie
 * Adresse oder Betreff. Damit zeigt das Protokoll, ob die Frist von fuenf Sekunden am echten Postfach reicht.
 */
export function suchdauerText({ ms, empfaenger, ausgang }) {
  return `${ausgang} ${Math.round(ms)} ms, ${empfaenger} Empfänger`;
}

export function createLadenpost({ api, dir, now = () => new Date(), lib = post, schreiben = schreib, claude = frageClaude, hauptGesendet = gesendetAn, sendenWartenMs = SENDEN_HAUPT_MS, suchdauer = () => {} }) {
  let ordnerCache = null;
  const gemerkt = new Map(); // Mail-ID -> { gegenueber, betreff }
  const bekannt = new Map(); // Koepfe der letzten Wochen (juengsteMails)
  let index = null; // { am, mails }
  let indexLauf = null;
  let indexNr = 0; // steigt mit jedem Verschieben: ein Abruf von vorher gilt dann als veraltet
  let hauptLauf = null;
  let hauptStand = null;
  let entwurfLaeuft = false;
  // Mit Schalter: Zeilen der letzten Vorschlaege je Mail, damit der Server Text aus einem Vorschlag erkennt (Haken, Luecken).
  const kiVorschlaege = new Map();
  const ladenSuche = new Map(); // laufende Pruefungen vor dem Senden, ob schon aus Outlook geantwortet wurde (ladenMails)
  const antwortLaeuft = new Map(); // Mail-ID -> Sendekennung, solange eine Antwort darauf rausgeht
  // Mail-ID -> { nr, sendeId, wer, am } der zuletzt fertig gesendeten Antwort. `nr` zaehlt jeden Versand: eine Antwort, die
  // fertig wurde, nachdem ein anderes Senden die Mail gelesen hatte, macht dessen "beantwortet: nein" ungueltig.
  // Faengt dieselbe Person in zwei Reitern ab (gleicher Name, gleicher Platz; Gesamtpruefung P3-1, PRUEF-1).
  const antwortFertig = new Map();
  // Stand der rechten Spalte (`stand`) -> { adresse, ids } der dort gezeigten eigenen Mails: die Minute Vorlauf vor dem
  // gezeigten Stand gilt nur fuer Mails, die dort fehlten (Gegenpruefung P3-b). Nur Arbeitsspeicher; fehlt der Eintrag
  // (Neustart), fragt es lieber einmal zu viel.
  const gezeigt = new Map();
  // Kennung -> eben hier in den Papierkorb gelegte Mail, fuer "Rückgängig" (nur Arbeitsspeicher, siehe ausDemKorb).
  const korbRueck = new Map();
  let versandNr = 0;
  const versandAn = new Map(); // Kundenadresse -> Map(Sendekennung -> wer), je laufender Mail, bis sie im Vorgang steht
  // Kundenadresse -> Map(Name und Platz -> { wer, platz, seit, bis }): wer gerade eine Mail an diesen Kunden schreibt. Nur
  // im Arbeitsspeicher, nie der Text: ein zweiter Platz soll nur sehen, DASS jemand schreibt (auch unter demselben Namen).
  const schreibtGerade = new Map();
  const schreibtKey = (wer, platz) => `${wer}\u0000${platz || ''}`;
  function schreibtFuer(adresse) {
    const t = now().getTime();
    return [...(schreibtGerade.get(adresse) || []).values()].filter(x => x.bis > t).map(x => ({ wer: x.wer, ...(x.platz ? { platz: x.platz } : {}), seit: new Date(x.seit).toISOString() }));
  }
  const mitSchreibt = adresse => { const l = schreibtFuer(adresse); return l.length ? { schreibt: l } : {}; };

  function zugang() {
    const z = leseLadenZugang(ladenPostfachPfad(dir()));
    if (z.zugang) return z.zugang;
    throw new ApiError(503, z.hinweis || 'Das Postfach für den Laden ist noch nicht eingerichtet.');
  }
  /** Nicht eingerichtet ist kein Serverfehler: Ordner und Liste melden es als Hinweis (200), die Ansicht zeigt ihn. */
  function ohneZugang() {
    try { zugang(); return null; } catch (e) { return { verfuegbar: false, fehler: true, hinweis: e.message }; }
  }
  const signaturText = () => { try { return fs.readFileSync(path.join(dir(), 'ladenpost-signatur.txt'), 'utf8').trim(); } catch { return ''; } };
  const hauptZugang = () => { try { return lesePostfach(postfachPfad(dir())).zugang || null; } catch { return null; } };
  /** Unsere eigenen Adressen: alles unter den Domains der beiden Postfaecher. */
  function istEigen(z) {
    const domains = [z.benutzer, hauptZugang()?.benutzer].map(a => domainVon(a || '')).filter(Boolean);
    return adresse => domains.includes(domainVon(adresse));
  }
  async function hole(arbeit) {
    try { return await arbeit(); } catch (e) {
      if (e instanceof ApiError) throw e;
      const text = lib.ladenpostFehlerText(e);
      // Nie 502: die Oberflaeche haelt das fuer einen Neustart des Dienstes und fragt mehrfach nach.
      throw new ApiError(/^Diese Adresse/.test(text) ? 400 : /^(Diese|Der Anhang)/.test(text) ? 404 : 503, text);
    }
  }
  function merke(id, wert) {
    gemerkt.delete(id);
    gemerkt.set(id, wert);
    if (gemerkt.size > GEMERKT_MAX) gemerkt.delete(gemerkt.keys().next().value);
  }

  // Mails, die seit dem Start des Dienstes an irgendeinem Platz in der Ladenpost geoeffnet wurden (nur Kennungen, nur
  // Arbeitsspeicher). Fuer Mails ohne Kennzeichen "gelesen" im Verlauf (Kontaktformular, Adresse mit Sonderzeichen, Suche
  // gestoert): sonst galten sie an jedem anderen Platz als ungeoeffnet (Pruefung PR 3549, S8). Nach einem Neustart fragt
  // die Ansicht wieder (lieber einmal zu oft).
  const geoeffnetIrgendwo = new Set();
  function geoeffnetMerken(id) {
    geoeffnetIrgendwo.delete(id); geoeffnetIrgendwo.add(id);
    if (geoeffnetIrgendwo.size > GEMERKT_MAX * 10) geoeffnetIrgendwo.delete(geoeffnetIrgendwo.values().next().value);
  }

  async function mail(id) {
    const z = zugang();
    const m = await hole(() => lib.mailLesen(z, { id }, { istEigen: istEigen(z) }));
    merke(id, { am: m.am, eingang: m.art === 'eingang', vonUns: Boolean(m.vonUns), gegenueber: m.gegenueber, betreff: m.betreff, vomShop: !m.gegenueber || post.SHOP_ABSENDER.test(m.gegenueber.adresse), antwortAn: (m.antwortAn || []).map(x => String(x).toLowerCase()) });
    // Bestellmail des Shops ohne Antwortadresse: die Antwort soll zum Kunden der Bestellung, nicht zum Automaten.
    let antwortAn = m.antwortAn || [];
    if (!antwortAn.length) try { const w = await werIst(id); if (w.akte?.ueber === 'nummer' && w.adresse) antwortAn = [w.adresse]; } catch { /* dann bleibt das Feld leer */ }
    // Eine einzelne Mail kennt nur sich selbst: mit "Abruf minus eine Minute" galt jede ungeoeffnete neuere Mail als gesehen.
    return { ...m, antwortAn, postfach: z.benutzer, gesehen: m.am ? new Date(m.am).toISOString() : kenntBis(now(), [m]) };
  }

  const bausteinePfad = () => path.join(dir(), 'ladenpost-bausteine.json');
  function leseBausteine() {
    let t;
    try { t = fs.readFileSync(bausteinePfad(), 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
    let d; try { d = JSON.parse(t); } catch { d = null; }
    if (!Array.isArray(d?.bausteine)) throw new ApiError(503, 'Die Textbausteine sind nicht lesbar. Bitte dem Inhaber Bescheid geben.');
    return d.bausteine;
  }

  function lieferantVon(adresse) {
    try {
      const stammdaten = leseStammdaten(stammdatenPfad(dir()));
      const id = lieferantZurDomain(domainVon(adresse), { stammdaten });
      return id ? stammdatenFuer(stammdaten, id).name || null : null;
    } catch { return null; }
  }

  /**
   * Kundenakte ueber die Mailadresse. Ueber die Bestellnummer im Betreff nur bei Mails des Shops selbst: jeder Fremde
   * kann eine Nummer in den Betreff schreiben und saehe sonst (im Antwort-Entwurf) die Daten eines anderen Kunden.
   */
  function akte(adresse, betreff, vomShop) {
    const perMail = adresse ? api.kundenDetail({ key: `email:${adresse}` }) : null;
    if (perMail?.verfuegbar) return { ...perMail, ueber: 'mail' };
    const nummer = vomShop ? /#\d{3,6}\b/.exec(betreff || '')?.[0] : null;
    if (!nummer) return null;
    const t = (api.kundenSuche({ q: nummer }).treffer || []).filter(k => (k.bestellungen || []).some(b => b.name === nummer));
    const d = t.length === 1 ? api.kundenDetail({ key: t[0].key }) : null;
    return d?.verfuegbar ? { ...d, ueber: 'nummer', nummer } : null;
  }

  function bestellungAus(a) {
    return {
      name: a.name, datum: a.datum, art: a.auftragsart || null, storniert: Boolean(a.storniert),
      positionen: (a.positionen || []).filter(p => !p.eigenleistung).slice(0, 6).map(p => [p.kundenmenge || p.menge, p.titel, p.farbe && p.farbe !== '–' ? p.farbe : null].filter(Boolean).join(' · ')),
      naechster: a.zeitleisteAbgeschlossen ? null : a.naechsterSchritt?.text || null,
      schritte: (a.verlauf || []).filter(s => s.zustand === 'erledigt' && s.am).map(s => ({ label: s.label, am: s.am })),
    };
  }

  const personen = () => lesePersonen(ladenPersonenPfad(dir())) || [];
  /**
   * Wer heute nicht da ist (Name -> letzter Tag). Ist die Datei nicht lesbar, gilt jeder als da und `hinweis` sagt es:
   * lieber ein Hinweis zu viel als ein Vorgang, der still bei jemandem liegt, der nicht da ist.
   */
  function abwesendHeute() {
    try { return { heute: abwesendAm(leseAbwesend(abwesendPfad(dir())), tagVon(now())), hinweis: null }; } catch (e) { return { heute: new Map(), hinweis: `Wer heute nicht da ist, ist gerade nicht lesbar (${e.message}).` }; }
  }
  const ohneVertretung = (v, stand, heute) => (v?.wer && heute.has(v.wer) && stand && stand.art !== 'erledigt' ? { ohneVertretung: { wer: v.wer, bis: heute.get(v.wer) } } : {});
  const aktuelleAbwesenheiten = () => { const heute = tagVon(now()); return leseAbwesend(abwesendPfad(dir())).filter(a => a.bis >= heute).sort((a, b) => a.von.localeCompare(b.von)).map(({ id, wer, von, bis }) => ({ id, wer, von, bis })); };
  // Veraltet = jemand war schneller: 409 laesst die Ansicht neu laden, statt nur den Satz zu zeigen.
  const eigene = fn => { try { return fn(); } catch (e) { throw e instanceof VorgangVeraltet ? new ApiError(409, e.message) : e instanceof VorgangFehler ? new ApiError(400, e.message) : e; } };

  /**
   * Suche auch in der Kundenakte: "#1234" oder ein Name findet den Kunden, selbst wenn die Bestellmail nur in kontakt@
   * liegt (seit 23.12.). Nur Name, Adresse und Bestellnummer aus der Akte, nie etwas aus kontakt@.
   */
  function akteTreffer(q) {
    try {
      return (api.kundenSuche({ q: String(q).trim() }).treffer || []).filter(k => k.key && !k.nurTestbestellungen).slice(0, 5)
        .map(k => ({ key: k.key, name: k.name && k.name !== '–' ? k.name : k.email || 'Kunde', adresse: k.email && k.email !== '–' ? String(k.email).toLowerCase() : null, nummer: k.trefferNummer || k.bestellungen?.[0]?.name || null }));
    } catch { return []; }
  }

  /** Mail einer Bestellmail des Shops zaehlt fuer den Kunden der Bestellung, sonst fuer das Gegenueber. */
  async function werIst(id) {
    if (!gemerkt.has(id)) await mail(id);
    const { gegenueber, betreff, vomShop } = gemerkt.get(id);
    const adresse = gegenueber?.adresse || null;
    const lieferant = adresse ? lieferantVon(adresse) : null;
    const a = lieferant ? null : akte(adresse, betreff, vomShop);
    const roh = a?.ueber === 'nummer' ? String(a.kunde.kunde?.email || '').toLowerCase() : adresse;
    // Bestellmail des Shops, deren Bestellung nicht zugeordnet werden konnte, weil die Bestelldaten fehlen oder beschaedigt
    // sind (nicht: "Kunde nicht gefunden"). Dann ist unbekannt, wessen Vorgang es ist (Pruefung PR 3574, P3-1).
    const nummer = !a && !lieferant && vomShop ? /#\d{3,6}\b/.exec(betreff || '')?.[0] : null;
    // Ein gueltiger, aber leerer Export zaehlt genauso: er kennt keine Bestellung, also auch nicht diese (Pruefung PR 3575).
    const suche = nummer ? api.kundenSuche({ q: nummer }) : null;
    const bestelldatenFehlen = Boolean(nummer) && (suche?.verfuegbar === false || suche?.ohneBestellungen === true);
    return { gegenueber, lieferant, akte: a, adresse: roh && roh.includes('@') ? roh : null, bestelldatenFehlen };
  }

  /**
   * Die einzige Stelle, die entscheidet, fuer welche Adressen kontakt@ gefragt wird (Uebersicht, Kundenspalte, Senden).
   * Inhaber: aus kontakt@ erkennt der Laden nur, ob und wann geantwortet wurde, nie Inhalte. Strenge Fassung (23.12.):
   * nur Adressen, an die der Laden selbst schon geschrieben hat - eine Mail im eigenen Ordner "Gesendet" (Uebersicht oder
   * fruehere Mails der Kundenspalte, `gesendetAn`) oder der Beleg aus ladenSchriebAn (Eintrag "Mail gesendet", abgeschlossener
   * Versandvermerk).
   * Nie allein wegen einer eingehenden Mail: Absender, Antwortadresse und Kopie bestimmt der Absender selbst.
   * Erlaubt der Inhaber spaeter mehr (offene Frage q-chat-11, z. B. Kunden mit Kundenakte), dann nur hier.
   */
  function hauptErlaubt({ mails = index?.mails || [], gesendetAn = [] } = {}) {
    const ja = ladenSchriebAn(dir());
    for (const a of gesendetAn) ja.add(String(a).toLowerCase());
    for (const m of mails) if (m.vonUns && m.gesendet && m.id && m.adresse) ja.add(String(m.adresse).toLowerCase());
    return a => ja.has(String(a || '').toLowerCase());
  }

  /**
   * Antworten aus dem Hauptpostfach (nur Zeitpunkte) fuer alle, bei denen wir sonst als "dran" gelten. Uebernommen wird
   * nur die gefragte Adresse: weitere Empfaenger und Kopien einer kontakt@-Mail kennt der Laden nicht (Trennung 22.12.).
   */
  async function hauptAntworten(mails, z) {
    const haupt = hauptZugang();
    if (!haupt || (hauptStand && now() - hauptStand.am < HAUPT_FRISCH_MS)) return;
    const letzte = new Map();
    for (const m of mails) if (!(letzte.get(m.adresse)?.am > m.am)) letzte.set(m.adresse, m);
    const eigen = istEigen(z);
    const erlaubt = hauptErlaubt({ mails });
    const offen = [...letzte.values()].filter(m => !m.vonUns && !m.intern && !AUTOMAT.test(m.adresse) && !eigen(m.adresse) && erlaubt(m.adresse)).map(m => m.adresse);
    const gefragt = new Set(offen);
    try {
      const liste = [];
      for (let i = 0; i < offen.length; i += 40) for (const g of await hauptGesendet(offen.slice(i, i + 40), { hauptZugang: haupt, tage: STAND_TAGE })) if (!g.automatisch) for (const an of g.an || []) { const adresse = String(an).toLowerCase(); if (gefragt.has(adresse)) liste.push({ adresse, am: new Date(g.am).toISOString(), vonUns: true }); }
      hauptStand = { am: now(), liste, hinweis: null, gefragt };
    } catch { hauptStand = { am: now(), liste: hauptStand?.liste || [], hinweis: 'Antworten aus dem Hauptpostfach sind gerade nicht berücksichtigt.' }; }
  }
  const uebersichtPfad = () => path.join(dir(), 'ladenpost-uebersicht.json');
  /** Wann die Uebersicht zuletzt offene Mails gemerkt hat (ms); fehlt oder unlesbar: unbekannt, dann das normale Fenster. */
  function letzterBlick() {
    try { const am = Date.parse(JSON.parse(fs.readFileSync(uebersichtPfad(), 'utf8'))?.am); return Number.isFinite(am) ? am : null; } catch { return null; }
  }
  /** Fenster der Uebersicht in Tagen (siehe FENSTER_MAX_TAGE) und ob es fuer die Luecke seit dem letzten Blick reicht. */
  function fenster() {
    const l = letzterBlick();
    const noetig = l === null ? STAND_TAGE : Math.ceil((now().getTime() - l) / 86_400_000) + MERKEN_AB_TAGE + 1;
    return { tage: Math.min(FENSTER_MAX_TAGE, Math.max(STAND_TAGE, noetig)), luecke: noetig > FENSTER_MAX_TAGE ? new Date(l) : null };
  }
  function indexHolen(z) {
    indexLauf ??= (async () => {
      const nr = indexNr;
      const f = fenster();
      const mails = await lib.juengsteMails(z, { tage: f.tage, jetzt: now(), istEigen: istEigen(z), bekannt });
      index = { am: nr === indexNr ? now() : new Date(0), mails, tage: f.tage, luecke: f.luecke };
      // Das Hauptpostfach braucht viel laenger: die Liste steht schon, der Abgleich kommt nach.
      hauptLauf ??= hauptAntworten(mails, z).finally(() => { hauptLauf = null; });
      return index;
    })().finally(() => { indexLauf = null; });
    return indexLauf;
  }
  /** Der erste Aufruf wartet, danach kommt sofort der letzte Stand und im Hintergrund der neue. */
  async function indexStand(z) {
    if (!index) return hole(() => indexHolen(z));
    if (now() - index.am > STAND_FRISCH_MS) indexHolen(z).catch(() => {});
    return index;
  }
  const imFenster = m => m.am && now() - new Date(m.am) <= (index?.tage || STAND_TAGE) * 86_400_000;

  /**
   * Fuer die Statuszeile der Arbeitsliste: letzte Antwort (Laden mit Namen oder aus kontakt@, nur Zeitpunkt), letzter
   * Telefonvermerk und wer abgehakt hat. Alles aus Mails der Uebersicht und Eintraegen, nichts Neues wird abgefragt.
   */
  function letzteSchritte(v, mails) {
    const e = v?.eintraege || [];
    const gesendet = e.filter(x => x.art === 'gesendet');
    const aus = mails.filter(m => m.vonUns && m.am).sort((a, b) => String(a.am).localeCompare(String(b.am))).at(-1) || null;
    const eigen = gesendet.at(-1);
    let antwort = aus ? { am: new Date(aus.am).toISOString(), wer: aus.id ? gesendet.find(g => Math.abs(new Date(g.am) - new Date(aus.am)) <= 180_000)?.wer || null : null, haupt: !aus.id } : null;
    if (eigen && (!antwort || eigen.am > antwort.am)) antwort = { am: eigen.am, wer: eigen.wer, haupt: false };
    const anruf = e.filter(x => ['angerufen', 'nicht-erreicht', 'rueckruf', 'im-laden'].includes(x.art)).at(-1);
    const erledigt = v?.stand?.art === 'erledigt' ? e.filter(x => x.art === 'erledigt').at(-1) : null;
    return { antwort, anruf: anruf ? { art: anruf.art, am: anruf.am, wer: anruf.wer } : null, erledigt: erledigt ? { am: erledigt.am, wer: erledigt.wer } : null };
  }

  /** Unklare Versande an diese Adresse (wer, wann), fuer Statuszeile und rechte Spalte. */
  function unklarFuer(adresse, liste = null) {
    try { return (liste || unklareVersande()).filter(u => u.adresse === adresse).map(({ wer, am }) => ({ wer, am })); } catch { return []; }
  }
  function vorgangFuer(adresse, { lieferant = false, mails = [] } = {}) {
    if (!adresse) return null;
    const alle = leseVorgaenge(vorgaengePfad(dir()));
    const v = Object.hasOwn(alle, adresse) ? alle[adresse] : null;
    const ereignisse = gestaffelt(adresse, [...mails, ...[...(index?.mails || []), ...(hauptStand?.liste || [])].filter(m => m.adresse === adresse)].filter(imFenster));
    const stand = vorgangStand({ vorgang: v, mails: ereignisse, lieferant: Boolean(lieferant), jetzt: now() });
    const unklar = unklarFuer(adresse);
    return { adresse, stand, ...ohneVertretung(v, stand, abwesendHeute().heute), ...(unklar.length ? { unklar } : {}), wer: v?.wer || null, ...(v?.wer && v.platz ? { werPlatz: v.platz } : {}), klick: klickStand(v), zuletzt: v?.eintraege?.at(-1)?.id || null, uebergabe: uebergabeVon(v), schreibt: schreibtFuer(adresse), eintraege: (v?.eintraege || []).map(({ vorher, ...e }) => e) };
  }

  /**
   * Antworten aus dem Hauptpostfach (kontakt@) an diese Adressen, nur Zeitpunkte. Vor dem Versand immer live (hoechstens
   * fuenf Sekunden): ein "noch keine Antwort" aus dem Abgleich kann bis zu zehn Minuten alt sein. Klappt es nicht, gilt
   * der Abgleich mit Hinweis.
   */
  async function kontaktAntworten(adressen) {
    const haupt = hauptZugang();
    if (!haupt || !adressen.length) return { liste: [] };
    try {
      const l = await hoechstens(hauptGesendet(adressen, { hauptZugang: haupt, tage: STAND_TAGE }), sendenWartenMs);
      return { liste: l.filter(g => !g.automatisch).flatMap(g => (g.an || []).map(a => String(a).toLowerCase()).filter(a => adressen.includes(a)).map(adresse => ({ adresse, am: new Date(g.am).toISOString() }))) };
    } catch {
      const alt = hauptStand && !hauptStand.hinweis && now() - hauptStand.am < HAUPT_FRISCH_MS ? hauptStand.liste.filter(h => adressen.includes(h.adresse)) : [];
      return { liste: alt, hinweis: 'Ob schon aus dem Hauptpostfach geantwortet wurde, war gerade nicht prüfbar.' };
    }
  }

  /**
   * Vermerke "Versand begonnen", zu denen kein Versand mehr laeuft (Verbindung riss ab, Absturz mitten im Senden): ob die
   * Mail rausging, ist unklar. Unter "Gesendet" liegt sie dann nie (abgelegt wird erst nach dem Versand). Der Vermerk
   * bleibt, bis jemand rechts "Ist angekommen" oder "Nicht angekommen" klickt; bis dahin fragt jede weitere Mail an
   * diesen Empfaenger nach, auch vom selben Namen. Nie wird von selbst neu gesendet.
   */
  function unklareVersande(versand = leseVersand(versandPfad(dir()))) {
    const laeuft = new Set([...versandAn.values()].flatMap(mp => [...mp.keys()]));
    return Object.entries(versand).flatMap(([adresse, l]) => l.filter(x => x.begonnen && !laeuft.has(x.sendeId)).map(x => ({ ...x, adresse })));
  }
  const unklarText = u => `${u.wer} hat ${zeitText(u.am, now())} eine Mail an ${u.adresse} begonnen; ob sie rausging, ist unklar. Unter „Gesendet“ steht sie in diesem Fall nicht. Bitte ${u.wer} fragen oder den Kunden anrufen und danach beim Kunden „Ist angekommen“ oder „Nicht angekommen“ klicken.`;

  /**
   * Rueckfragen vor dem Versand, eine Regel fuer alle Faelle: jede fremde Spur bei einem Empfaenger, die der Bildschirm
   * nicht kannte (`bezug`; null = unbekannt, dann zaehlt alles im Fenster). Spuren sind ein laufender Versand eines
   * anderen Platzes, eine Aenderung am Vorgang (Mail, Uebernahme, Erledigt ...), eine Mail laut Versand je Empfaenger
   * (auch Kopien) und eine Antwort aus kontakt@, die neuer ist als die letzte Mail des Kunden und unsere eigene. Jede
   * Spur hat einen Schluessel mit Adresse; gesendet wird nur, wenn alle bestaetigt sind. Laeuft ohne await.
   * "Ein anderer" ist auch derselbe Name an einem anderen Platz (`platz`, Gegenpruefung P2-2). `laden`: Mails des
   * Laden-Postfachs an diese Empfaenger (siehe ladenMails): was dort im Ordner "Gesendet" liegt, ohne dass die Ladenpost
   * es geschickt hat (Outlook, Webmail, Handy), zaehlt seit der letzten Kundenmail als Spur (Gegenpruefung P2-4).
   * Gibt die Fragen zurueck und `gleicherName`, wenn eine davon denselben Namen an einem anderen Platz nennt.
   */
  function rueckfragen({ ziele, wer, platz = null, bezug, kontakt, laden = [], m, sah = null }) {
    const alle = leseVorgaenge(vorgaengePfad(dir()));
    const roh = leseVersand(versandPfad(dir()));
    const unklar = unklareVersande(roh);
    const versand = Object.fromEntries(Object.entries(roh).map(([a, l]) => [a, l.filter(x => !x.begonnen)]));
    const fragen = [];
    let gleicherName = false;
    const name = x => { if (x.wer === wer) gleicherName = true; return werText(x, wer); };
    const iso = x => new Date(x).toISOString();
    for (const a of ziele) {
      for (const u of unklar.filter(x => x.adresse === a)) fragen.push({ schluessel: `unklar:${a}:${u.sendeId}`, text: unklarText(u) });
      for (const [id, l] of versandAn.get(a) || []) if (!selbst(l, wer, platz)) fragen.push({ schluessel: `laeuft:${a}:${id}`, text: `${name(l)} sendet gerade eine Mail an ${a}.` });
      const v = Object.hasOwn(alle, a) ? alle[a] : null;
      const nachAm = (x, y) => String(x.am).localeCompare(String(y.am));
      const spur = [...fremdeAenderungen(v, { wer, platz, nach: bezug }), ...(Object.hasOwn(versand, a) ? versand[a] : []).filter(x => !selbst(x, wer, platz) && (!bezug || x.am > bezug)).map(x => ({ ...x, art: 'gesendet' }))].filter(imFenster).sort(nachAm);
      const mail = spur.filter(e => e.art === 'gesendet').at(-1);
      const sonst = spur.filter(e => e.art !== 'gesendet' && (!mail || e.am > mail.am)).at(-1);
      const texte = [
        mail && `${name(mail)} hat ${zeitText(mail.am, now())} schon eine Mail an ${a} geschickt.`,
        sonst && (['uebernehmen', 'abloesen'].includes(sonst.art) ? `${name(sonst)} kümmert sich seit ${zeitText(sonst.am, now()).replace(/^(um|am) /, '')} um ${a}.` : `${name(sonst)} hat ${zeitText(sonst.am, now())} bei ${a} „${AKTIONEN[sonst.art]?.text || sonst.art}“ eingetragen.`),
      ].filter(Boolean);
      // `mitMail`: die Spur nennt eine gesendete Mail mit Namen und Uhrzeit (dann ist "schon beantwortet" erklaert).
      if (texte.length) fragen.push({ schluessel: `spur:${a}:${spur.at(-1).am}`, text: texte.join(' '), mitMail: Boolean(mail) });
      // Eigene Weiterleitungen (`weiter`) sind keine Antwort: sie verbrauchen die Rueckfrage zu kontakt@ nicht (P3-a). Fuer
      // Kollegen bleiben sie oben als Spur "hat schon eine Mail geschickt" (dritte Pruefrunde, P2).
      const gesendet = [...(v?.eintraege || []).filter(e => e.art === 'gesendet' && selbst(e, wer, platz)), ...(Object.hasOwn(versand, a) ? versand[a] : []).filter(e => selbst(e, wer, platz) && !e.weiter)];
      const kunde = [...(index?.mails || []).filter(x => x.adresse === a && !x.vonUns).map(x => x.am), ...laden.filter(x => x.adresse === a && !x.vonUns).map(x => x.am), m && !m.vonUns && m.gegenueber?.adresse?.toLowerCase() === a ? m.am : null, v?.antwortAm].filter(Boolean).map(iso).sort();
      const seit = [...kunde, ...gesendet.map(e => iso(e.am))].sort().at(-1) || '';
      const k = kontakt.filter(h => h.adresse === a && h.am > seit).map(h => h.am).sort().at(-1);
      if (k) fragen.push({ schluessel: `kontakt:${a}:${k}`, text: `Aus dem Hauptpostfach (kontakt@) wurde ${zeitText(k, now())} an ${a} geschrieben.` });
      // Mail im eigenen Ordner "Gesendet" seit der letzten Kundenmail, zu der die Ladenpost keinen Versand kennt (drei
      // Minuten Abstand wie letzteSchritte: die Ablage bekommt ihre eigene Uhrzeit). Laeuft gerade ein Versand an diese
      // Adresse, liegt dessen Ablage schon im Ordner, bevor er vermerkt ist: dann fragt "sendet gerade".
      const ladenpost = [...(v?.eintraege || []).filter(e => e.art === 'gesendet'), ...(Object.hasOwn(roh, a) ? roh[a] : [])].map(e => Date.parse(e.am));
      const letzteKunde = kunde.at(-1) || '';
      const aussen = versandAn.get(a)?.size ? null : laden.filter(x => x.adresse === a && x.vonUns && x.gesendet && x.am && iso(x.am) > letzteKunde && (!bezug || Date.parse(x.am) > Date.parse(bezug) || (Date.parse(x.am) > Date.parse(bezug) - AUSSEN_VORLAUF_MS && !(sah?.adresse === a && sah.ids.has(x.id)))) && !ladenpost.some(z => Math.abs(z - Date.parse(x.am)) <= 180_000)).sort(nachAm).at(-1);
      if (aussen) fragen.push({ schluessel: `aussen:${a}:${iso(aussen.am)}`, text: `Aus dem Laden-Postfach ging ${zeitText(aussen.am, now())} eine Mail an ${a}, nicht über die Ladenpost (zum Beispiel aus Outlook oder Webmail): „${String(aussen.betreff || '').slice(0, 120)}“. Bitte erst ansehen, ob der Kunde damit schon Antwort hat.`, mitMail: true });
    }
    return { fragen, gleicherName };
  }

  /**
   * Mails des Laden-Postfachs an diese Empfaenger in den letzten Wochen, vor dem Versand live (hoechstens fuenf Sekunden):
   * die Uebersicht ist bis zu 90 Sekunden alt, und eine Antwort aus Outlook kann gerade erst im Ordner "Gesendet" liegen.
   * Klappt es nicht, gilt die Uebersicht mit Hinweis. Nur Kopf (Zeit, Betreff, Richtung, Ordner), nie der Text.
   */
  async function ladenMails(z, adressen) {
    if (!adressen.length) return { liste: [] };
    const ausIndex = (nur = adressen) => (index?.mails || []).filter(x => nur.includes(x.adresse)).map(x => ({ id: x.id, adresse: x.adresse, am: x.am, betreff: x.betreff, vonUns: Boolean(x.vonUns), gesendet: Boolean(x.gesendet) }));
    const nichtPruefbar = { liste: ausIndex(), hinweis: 'Ob schon aus Outlook oder Webmail geantwortet wurde, war gerade nicht ganz prüfbar.' };
    // Adressen, die nicht in die Suche duerfen (Sonderzeichen), liefen sonst still als "nichts gefunden" durch. Sie gelten
    // mit der Uebersicht und Hinweis; alle anderen werden trotzdem live gesucht (Gegenpruefung P3-e).
    const ohne = adressen.filter(a => !lib.durchsuchbar(a));
    const suchbar = adressen.filter(a => lib.durchsuchbar(a));
    const ohneTeil = ohne.length ? { liste: ausIndex(ohne), hinweis: `Bei ${ohne.join(', ')} konnte nicht geprüft werden, ob schon aus Outlook oder Webmail geantwortet wurde (ungewöhnliche Zeichen in der Adresse).` } : { liste: [], hinweis: null };
    if (!suchbar.length) return ohneTeil;
    const beginn = Date.now();
    const melde = ausgang => { try { suchdauer({ ms: Date.now() - beginn, empfaenger: suchbar.length, ausgang }); } catch { /* das Protokoll haelt nie eine Mail auf */ } };
    // Haengt eine fruehere Pruefung ueber ihre Frist hinaus, keine weitere dazu: sie wuerden sich stapeln und dem Versand
    // die Plaetze nehmen. Zwei Versande zur selben Zeit pruefen beide (echte Uhr: die Frist laeuft in Echtzeit).
    if ([...ladenSuche.values()].some(seit => Date.now() - seit >= sendenWartenMs)) { melde('übersprungen'); return nichtPruefbar; }
    const lauf = Promise.all(suchbar.map(a => lib.mailsMit(z, a, { tage: STAND_TAGE, jetzt: now(), istEigen: istEigen(z), fristMs: sendenWartenMs }).then(l => l.map(x => ({ id: x.id, adresse: a, am: x.am, betreff: x.betreff, vonUns: Boolean(x.vonUns), gesendet: x.art === 'gesendet' })))));
    ladenSuche.set(lauf, Date.now());
    lauf.catch(() => {}).finally(() => ladenSuche.delete(lauf));
    try {
      const gefunden = (await hoechstens(lauf, sendenWartenMs)).flat();
      melde('fertig');
      return { liste: [...gefunden, ...ohneTeil.liste], ...(ohneTeil.hinweis ? { hinweis: ohneTeil.hinweis } : {}) };
    } catch {
      melde(Date.now() - beginn >= sendenWartenMs - 20 ? 'Frist erreicht' : 'fehlgeschlagen');
      return nichtPruefbar;
    }
  }

  /** Schrieb der Kunde zuletzt, und hat das noch niemand abgehakt? */
  function offeneFrage(adresse) {
    if (!['neu', 'wir'].includes(vorgangFuer(adresse)?.stand?.art)) return false;
    // Ohne Uebersicht lieber offen lassen als eine Frage uebersehen.
    if (!index) return true;
    const alle = leseVorgaenge(vorgaengePfad(dir()));
    const v = Object.hasOwn(alle, adresse) ? alle[adresse] : null;
    const mails = [...(index?.mails || []), ...(hauptStand?.liste || [])].filter(m => m.adresse === adresse);
    const letzte = vonUns => mails.filter(m => Boolean(m.vonUns) === vonUns).map(m => m.am).sort().at(-1) || '';
    return (letzte(false) > (v?.antwortAm || '') ? letzte(false) : v?.antwortAm || '') > letzte(true);
  }

  /** Direkt aus der Arbeitsliste abhaken, ohne die Mails zu oeffnen. `gesehen` = Stand der Zeile: was danach kam, bleibt offen. */
  async function abhaken(z, { liste, aktion, wer, platz = null }) {
    if (aktion !== 'erledigt' || !Array.isArray(liste) || !liste.length || liste.length > 200) throw new ApiError(400, 'Unbekannte Aktion');
    // Nach einem Verschieben ist die Uebersicht leer, bis sie neu geholt ist: ohne sie gaebe es Kunden ohne Vorgang "nicht mehr".
    if (!index) await indexHolen(z).catch(() => {});
    // Ab hier ohne await: erst alles pruefen, dann schreiben.
    const alle = leseVorgaenge(vorgaengePfad(dir()));
    const eintraege = liste.map(x => ({ adresse: String(x?.adresse || '').toLowerCase(), gesehen: x?.gesehen }));
    // Erst alles pruefen, dann schreiben: nie nur die halbe Liste.
    for (const [i, e] of eintraege.entries()) {
      if (!Number.isFinite(Date.parse(e.gesehen))) throw new ApiError(400, 'Bitte die Seite neu laden und noch einmal abhaken.');
      if (!Object.hasOwn(alle, e.adresse) && !(index?.mails || []).some(m => m.adresse === e.adresse)) throw new ApiError(400, 'Diesen Vorgang gibt es nicht mehr. Bitte die Seite neu laden.');
      if (Object.hasOwn(alle, e.adresse)) eigene(() => pruefeKlick(alle[e.adresse], { klick: liste[i]?.klick ?? null, wer, platz }));
    }
    // Die Kennungen der neuen Eintraege: damit laesst sich das Abhaken kurz rueckgaengig machen.
    const neu = eintraege.map(e => ({ adresse: e.adresse, eintrag: eigene(() => setzeVorgang(vorgaengePfad(dir()), { ...e, aktion, wer, platz, personen: personen(), jetzt: now() })).eintraege.at(-1).id }));
    return { ok: true, anzahl: eintraege.length, eintraege: neu };
  }

  /**
   * "Ist angekommen" / "Nicht angekommen" zu einem unklaren Versand: erst dann hoert die Rueckfrage auf. Angekommen zaehlt
   * wie gesendet (Warten auf Kunde; eine spaetere Kundenmail bleibt offen), nicht angekommen nimmt nur den Vermerk weg.
   */
  async function versandKlaeren({ id, ohneMail, aktion, wer, platz = null, bestaetigt = null }) {
    if (!personen().includes(wer)) throw new ApiError(400, 'Bitte oben auswählen, wer du bist.');
    const adresse = id ? (await werIst(id)).adresse : String(ohneMail || '').toLowerCase();
    // Ab hier ohne await: erst pruefen, dann schreiben.
    const offen = adresse ? unklareVersande().filter(u => u.adresse === adresse) : [];
    if (!offen.length) throw new ApiError(409, 'Dazu ist kein unklarer Versand mehr offen. Bitte die Seite neu laden.');
    const angekommen = aktion === 'versand-angekommen';
    // Der Rueckruf eines Kollegen wird dabei zu "Warten auf Kunde": erst nach ausdruecklichem Ja (CC-RUNDGANG, Punkt 9).
    const alle = leseVorgaenge(vorgaengePfad(dir()));
    const termin = angekommen && Object.hasOwn(alle, adresse) ? fremderTermin(alle[adresse], { wer, platz }) : null;
    if (termin && bestaetigt !== termin.id) throw new ApiError(409, `Für den ${termin.am.split('-').reverse().slice(0, 2).join('.')}. ist ${termin.rueckruf ? 'ein Rückruf' : '„Wieder melden“'} vorgemerkt (${termin.wer}). Mit „Ist angekommen“ steht der Kunde stattdessen unter „Warten auf Kunde“.`, { rueckruf: termin.id });
    eigene(() => klaereBegonnen(versandPfad(dir()), offen.map(u => u.sendeId), { angekommen }));
    const zuletzt = offen.map(u => u.am).sort().at(-1);
    eigene(() => setzeVorgang(vorgaengePfad(dir()), { adresse, aktion, text: offen.map(u => `${u.wer} ${zeitText(u.am, now())}`).join(', '), wer, platz, personen: personen(), gesehen: zuletzt, jetzt: now() }));
    return vorgangFuer(adresse);
  }

  /**
   * "Rückgängig" nach dem Papierkorb: legt genau die eine Mail zurueck, die dieser Platz eben selbst weggeworfen hat. Die
   * Kennung kommt vom Server und gilt einmal, hoechstens RUECKGAENGIG_MS; nach einer Stoerung laeuft die Frist neu. Galt das Wegwerfen als "Erledigt", geht auch das
   * zurueck - aber nur, wenn seitdem niemand etwas eingetragen hat (nimmZurueck); sonst bleibt der Stand des Kollegen.
   */
  async function ausDemKorb(z, { korb, wer, platz }) {
    const k = korbRueck.get(String(korb || ''));
    if (!k || now() - (k.versuchtAm || k.am) > RUECKGAENGIG_MS || (k.wer ? !selbst(k, wer, platz) : k.platz !== platz)) throw new ApiError(400, 'Das lässt sich nicht mehr rückgängig machen. Liegt die Mail noch im Papierkorb, kannst du sie dort mit „In Ordner legen …“ zurückholen.');
    korbRueck.delete(korb);
    let r;
    try { r = await hole(() => schreiben.verschiebe(z, { id: k.id, ziel: k.von })); } catch (e) {
      // Ging beim ersten Versuch nur die Bestaetigung verloren, ist die Mail laengst zurueck. Dann wird nur noch der Stand
      // nachgezogen; wo sie liegt, wird nicht behauptet (`nach` leer).
      if (!k.versuchtAm || !/^Diese Mail /.test(e.message)) {
        korbRueck.set(korb, e.status === 503 ? { ...k, versuchtAm: now() } : k);
        throw e;
      }
      r = { nach: null, art: null };
    }
    let standBleibt = false;
    if (k.erledigt) try {
      nimmZurueck(vorgaengePfad(dir()), { liste: [k.erledigt], wer, platz, jetzt: k.am });
      // Aeltere offene Mails kennt nur dieser Vermerk (merkeAntworten); ein Abruf dazwischen hat ihn weggenommen.
      if (k.antwortAm) merkeAntworten(vorgaengePfad(dir()), new Map([[k.erledigt.adresse, k.antwortAm]]), { anlegen: true });
    } catch { standBleibt = true; }
    uebersichtVeraltet(k.id);
    return { nach: r.nach, art: r.art, zurueck: true, ...(standBleibt ? { standBleibt } : {}) };
  }
  /** Nach dem Verschieben soll der naechste Abruf der Uebersicht den neuen Ordner sehen. */
  function uebersichtVeraltet(id) {
    ordnerCache = null;
    bekannt.delete(id);
    indexNr += 1;
    index = null;
  }

  function signatur() {
    const t = signaturText();
    if (!t) throw new ApiError(503, 'Die Signatur für das Laden-Postfach fehlt. Bitte dem Inhaber Bescheid geben.');
    return t;
  }

  function dateienAus(liste) {
    if (!Array.isArray(liste)) return [];
    if (liste.length > 20) throw new ApiError(400, 'Bitte höchstens 20 Dateien anhängen.');
    return liste.map(d => {
      const b64 = String(d?.inhalt || '');
      if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new ApiError(400, 'Eine Datei konnte nicht gelesen werden. Bitte noch einmal auswählen.');
      const typ = String(d.typ || '');
      return { name: String(d.name || 'anhang'), typ, inhalt: Buffer.from(b64, 'base64') };
    });
  }
  const zitat = m => `Am ${new Date(m.am || now()).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' })} schrieb ${m.von.name || m.von.adresse}:\n${m.text.split('\n').map(x => `> ${x}`).join('\n')}`;
  const original = m => `---------- Weitergeleitete Mail ----------\nVon: ${m.von.name ? `${m.von.name} <${m.von.adresse}>` : m.von.adresse}\nDatum: ${m.am ? new Date(m.am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }) : '–'}\nBetreff: ${m.betreff}\nAn: ${m.an}\n\n${m.text}`;

  return {
    async ordner() {
      const fehlt = ohneZugang();
      if (fehlt) return fehlt;
      const z = zugang();
      if (!ordnerCache || now() - ordnerCache.am > ORDNER_FRISCH_MS) ordnerCache = { am: now(), liste: await hole(() => lib.ordnerListe(z)) };
      let bausteine = [];
      try { bausteine = leseBausteine(); } catch { /* Mails gehen auch ohne */ }
      // "Antwort vorschlagen" nur mit Schalter; ohne ihn bleibt die Antwort genau wie bisher (kein zusaetzliches Feld).
      return { ordner: ordnerCache.liste, personen: personen(), bausteine, signatur: signaturText(), stand: ordnerCache.am.toISOString(), ...(kiSchalter(dir()).aktiv ? { ki: { vorschlag: true } } : {}) };
    },
    async liste({ ordner = '', q = '', nach = '', ungelesen = false } = {}) {
      const fehlt = ohneZugang();
      if (fehlt) return fehlt;
      const z = zugang();
      if (q && String(q).trim().length < 3) throw new ApiError(400, 'Bitte mindestens 3 Zeichen eingeben.');
      return { ...(await hole(() => lib.mailListe(z, { ordner, q, nach, ungelesen }, { istEigen: istEigen(z) }))), ...(q && !nach ? { kunden: akteTreffer(q) } : {}), stand: now().toISOString() };
    },
    mail: async ({ id }) => { const m = await mail(id); geoeffnetMerken(id); return m; },
    async anhang({ id, teil }) { const z = zugang(); return hole(() => lib.anhangLesen(z, { id, teil })); },

    /** Rechte Spalte: wer ist das, was ist offen, was ist schon passiert. Fehlt eine Quelle, sagt es `hinweise`. */
    async kunde({ id }) {
      const z = zugang();
      const { gegenueber, lieferant, akte: a, adresse: kundenMail } = await werIst(id);
      const abruf = now();
      const bestellungen = (a?.kunde?.auftraege || []).filter(b => !b.testbestellung).slice(0, 12).map(bestellungAus);
      const hinweise = [];
      const haupt = !lieferant && kundenMail ? hauptZugang() : null;
      if (kundenMail && !lib.durchsuchbar(kundenMail)) hinweise.push('Frühere Mails dieser Adresse konnten nicht gesucht werden (ungewöhnliche Zeichen in der Adresse).');
      const frueher = kundenMail ? lib.mailsMit(z, kundenMail, { tage: VERLAUF_TAGE, jetzt: now(), istEigen: istEigen(z) }).catch(() => { hinweise.push('Frühere Mails konnten gerade nicht geladen werden.'); return []; }) : Promise.resolve([]);
      const ausKontakt = () => hoechstens(hauptGesendet([kundenMail], { hauptZugang: haupt, tage: VERLAUF_TAGE }).then(l => l.filter(g => !g.automatisch && (g.an || []).some(x => String(x).toLowerCase() === kundenMail))), HAUPT_WARTEN_MS).catch(() => { hinweise.push('Ob schon aus dem Hauptpostfach geantwortet wurde, ist gerade nicht bekannt.'); return []; });
      // kontakt@ nur, wenn der Laden selbst schon an diese Adresse schrieb (hauptErlaubt); sonst erst nach dem Blick in
      // die eigenen gesendeten Mails dieser Adresse.
      const [gefunden, antworten] = await Promise.all([
        frueher,
        !haupt ? [] : hauptErlaubt()(kundenMail) ? ausKontakt() : frueher.then(g => (hauptErlaubt({ gesendetAn: g.some(m => m.vonUns && m.art === 'gesendet') ? [kundenMail] : [] })(kundenMail) ? ausKontakt() : [])),
      ]);
      // Formular-Mails findet die Adresssuche nicht (der Kunde steht nur in der Antwortadresse), die Uebersicht schon.
      const mails = [...gefunden, ...(index?.mails || []).filter(m => m.adresse === kundenMail && !gefunden.some(g => g.id === m.id))];
      if (kundenMail) {
        gezeigt.set(abruf.toISOString(), { adresse: kundenMail, ids: new Set(mails.filter(x => x.vonUns && x.id).map(x => x.id)) });
        if (gezeigt.size > GEMERKT_MAX) gezeigt.delete(gezeigt.keys().next().value);
      }
      const ausHaupt = antworten.map(x => ({ am: new Date(x.am).toISOString(), vonUns: true }));
      // Frischer als der Abgleich alle zehn Minuten: auch die Uebersicht soll es gleich wissen.
      // Nur Zeitpunkte im Fenster der Uebersicht und nur fuer Kunden, die dort schon stehen: sonst entstand bis zum
      // naechsten Abgleich eine Zeile "Warten auf Kunde" ohne Mail (Gesamtpruefung P3-3, PRUEF-4).
      const inUebersicht = (index?.mails || []).some(x => x.adresse === kundenMail && imFenster(x));
      if (hauptStand && inUebersicht) for (const x of ausHaupt.filter(imFenster)) if (!hauptStand.liste.some(h => h.adresse === kundenMail && h.am === x.am)) hauptStand.liste.push({ adresse: kundenMail, ...x });
      try { for (const u of unklareVersande()) if (u.adresse === kundenMail) hinweise.push(unklarText(u)); } catch { /* Vermerke nicht lesbar: der Versand fragt dann */ }
      // Mehrere Antwortadressen: rechts steht nur die Akte der ersten, "Antworten" fuellt aber alle ein. Wer die Mail
      // schreibt, bestimmt diese Kopfzeile; eine Antwort mit Angaben aus der Akte ginge sonst unbemerkt auch an Dritte.
      const weitere = (gemerkt.get(id)?.antwortAn || []).filter(x => x && x !== kundenMail);
      if (kundenMail && weitere.length) hinweise.push(`Diese Mail nennt mehr als eine Antwortadresse: „Antworten“ geht auch an ${weitere.join(', ')}. Die Angaben hier gehören nur zu ${kundenMail}. Bitte vor dem Senden prüfen, ob alle Adressen stimmen, und sonst bei „An“ streichen.`);
      const intern = Boolean(kundenMail && istEigen(z)(kundenMail));
      const k = a?.kunde?.kunde || {};
      const echt = v => (v && v !== '–' ? v : null);
      return {
        art: lieferant ? 'lieferant' : intern ? 'intern' : a ? 'kunde' : 'unbekannt', gesehen: kenntBis(abruf, mails), stand: abruf.toISOString(),
        name: lieferant || echt(k.name) || gegenueber?.name || kundenMail || 'Unbekannt',
        adresse: kundenMail || null, telefon: echt(k.telefon) || echt(a?.kunde?.lieferadresse?.telefon) || null,
        key: a?.kunde?.key || null, ueberNummer: a?.ueber === 'nummer' ? a.nummer : null,
        bestellungen: bestellungen.map(({ schritte, ...b }) => b),
        verlauf: lib.kundenVerlauf({ mails, bestellungen, hauptAntworten: ausHaupt.map(x => x.am) }).map(x => (x.art === 'ein' && x.id && x.gelesen === undefined && geoeffnetIrgendwo.has(x.id) ? { ...x, gelesen: true } : x)),
        vorgang: vorgangFuer(kundenMail, { lieferant, mails: [...gefunden.map(m => ({ am: m.am, vonUns: m.vonUns, posteingang: m.art === 'eingang' })), ...ausHaupt] }),
        personen: personen(), hinweise,
      };
    },

    /** "Was ist zu tun": je Gegenueber ein Eintrag mit seinem Stand. */
    async vorgaenge() {
      const fehlt = ohneZugang();
      if (fehlt) return fehlt;
      const { mails, am, luecke = null } = await indexStand(zugang());
      const haupt = hauptStand?.liste || [];
      const abwesend = abwesendHeute();
      const hinweise = [hauptStand?.hinweis, !hauptStand && hauptLauf && hauptZugang() && 'Antworten aus dem Hauptpostfach werden noch abgeglichen.', abwesend.hinweis, luecke && `Die Ladenpost war seit dem ${berlin(luecke, { day: '2-digit', month: '2-digit', year: 'numeric' })} nicht offen. Kundenmails, die älter als ${FENSTER_MAX_TAGE} Tage sind, stehen nur im Posteingang: bitte dort nachsehen.`].filter(Boolean);
      try { hinweise.push(...unklareVersande().slice(0, 5).map(unklarText)); } catch { /* Vermerke nicht lesbar: der Versand fragt dann */ }
      const alle = leseVorgaenge(vorgaengePfad(dir()));
      const jeAdresse = new Map(Object.keys(alle).map(a => [a, []]));
      for (const m of [...mails, ...haupt].filter(imFenster)) { if (!jeAdresse.has(m.adresse)) jeAdresse.set(m.adresse, []); jeAdresse.get(m.adresse).push(m); }
      let stammdaten = null;
      try { stammdaten = leseStammdaten(stammdatenPfad(dir())); } catch { /* dann gilt niemand als Lieferant */ }
      const liste = [];
      const antworten = new Map();
      let unklarAlle = [];
      try { unklarAlle = unklareVersande(); } catch { /* steht dann nicht in der Zeile; der Versand fragt trotzdem */ }
      for (const [adresse, roh] of jeAdresse) {
        const m = gestaffelt(adresse, roh);
        const v = Object.hasOwn(alle, adresse) ? alle[adresse] : null;
        const lieferant = Boolean(stammdaten && lieferantZurDomain(domainVon(adresse), { stammdaten }));
        // Kollegen, Lieferanten und Automaten nur, wenn jemand den Vorgang angelegt hat. Ausnahme: eine Mail kam nicht an.
        if (!v?.stand && !UNZUSTELLBAR.test(adresse) && (lieferant || AUTOMAT.test(adresse) || m.some(x => x.intern))) continue;
        const stand = vorgangStand({ vorgang: v, mails: m, lieferant, jetzt: now() });
        if (!stand) continue;
        // Offen, bevor die Mail aus dem Fenster der Uebersicht faellt: auch ohne Vorgang merken.
        const offen = stand.grund || stand.art === 'neu';
        if (v?.stand || v?.antwortAm) antworten.set(adresse, stand.grund ? stand.am : null);
        else if (offen && now() - new Date(stand.am) > MERKEN_AB_TAGE * 86_400_000) antworten.set(adresse, stand.am);
        const echte = m.filter(x => x.id).sort((a, b) => String(b.am).localeCompare(String(a.am)));
        // Unzustellbar-Meldungen verschiedener Mails teilen sich eine Absenderadresse und damit einen Vorgang. Die Zeile
        // fuehrt zur aeltesten offenen Meldung und sagt, wie viele es sind: wer sie oeffnet und abhakt, schliesst nur sie
        // (gesehen = diese Mail), die naechste bleibt stehen (Monatslauf, Weg 8). `gesehenBis`: dasselbe fuer "Erledigt"
        // direkt in der Zeile (Weg 8b, Gegenpruefung P3-5).
        const meldungen = UNZUSTELLBAR.test(adresse) && ['neu', 'wir'].includes(stand.art) ? echte.filter(x => !x.vonUns && String(x.am) > String(abgeschlossenBis(v))).reverse() : [];
        if (meldungen.length > 1) echte.unshift({ ...meldungen[0], betreff: `${meldungen[0].betreff} (und ${meldungen.length - 1 === 1 ? 'eine weitere Meldung' : `${meldungen.length - 1} weitere Meldungen`})` });
        // Mehrere Kundenmails seit unserem letzten Schritt: die Zeile nennt die Zahl, bevor dort jemand abhakt (Pruefung PR 3549,
        // P3). Ob sie geoeffnet sind, weiss die Uebersicht nicht (der Index fuehrt kein Kennzeichen "gelesen").
        const neueMails = ['neu', 'wir'].includes(stand.art) && !UNZUSTELLBAR.test(adresse) ? ungeoeffneteMails({ verlauf: m.map(x => ({ art: x.vonUns ? (x.id ? 'aus' : 'haupt') : 'ein', id: x.id || null, am: x.am })), eintraege: v?.eintraege || [] }).neu : 0;
        // "Zustellung verzögert" nur, wenn ALLE offenen Meldungen bloss eine Verzoegerung melden (Pruefung PR 3564).
        const verzoegert = meldungen.length > 0 && meldungen.every(x => nurVerzoegert(x.betreff));
        liste.push({ ...(verzoegert ? { nurVerzoegert: true } : {}), ...(v?.wer && v.platz ? { werPlatz: v.platz } : {}), ...(meldungen.length > 1 ? { gesehenBis: meldungen[0].am } : {}), ...(neueMails > 1 ? { neueMails } : {}), id: echte[0]?.id || null, adresse, name: echte.find(x => x.name && !x.vonUns)?.name || echte.find(x => x.name)?.name || adresse, betreff: echte[0]?.betreff || v?.eintraege?.at(-1)?.text || '', stand, ...ohneVertretung(v, stand, abwesend.heute), ...(unklarFuer(adresse, unklarAlle).length ? { unklar: unklarFuer(adresse, unklarAlle) } : {}), klick: klickStand(v), zuletzt: v?.eintraege?.at(-1)?.id || null, uebergabe: uebergabeVon(v), letzte: letzteSchritte(v, m), ...mitSchreibt(adresse) });
      }
      try {
        merkeAntworten(vorgaengePfad(dir()), antworten, { anlegen: true });
        // Erst wenn gemerkt ist, gilt der Blick: sonst wuerde das naechste Fenster wieder zu kurz.
        const l = letzterBlick();
        if (am.getTime() > 0 && (l === null || am.getTime() - l >= UEBERSICHT_MERKEN_MS)) schreibeJson(uebersichtPfad(), { version: 1, am: am.toISOString() });
      } catch { /* beim naechsten Abruf wieder */ }
      const adressen = new Map();
      for (const m of [...mails].sort((a, b) => String(b.am).localeCompare(String(a.am)))) if (m.adresse && !AUTOMAT.test(m.adresse) && !adressen.get(m.adresse)) adressen.set(m.adresse, m.name || '');
      let abwesenheiten = [];
      try { abwesenheiten = aktuelleAbwesenheiten(); } catch { /* steht schon in den Hinweisen */ }
      return { vorgaenge: liste, adressen: [...adressen].slice(0, VORSCHLAEGE_MAX).map(([adresse, name]) => ({ adresse, name })), personen: personen(), abwesend: abwesenheiten, hinweise, stand: am.toISOString() };
    },

    async vorgang({ id, adresse: ohneMail = null, liste = null, aktion, text, wer, platz: platzRoh = null, an = null, nachfassenAm = null, gesehen = null, klick = null, bestaetigt = null } = {}) {
      const z = zugang();
      const platz = platzVon(platzRoh);
      if (aktion === 'rueckgaengig') {
        if (!personen().includes(wer)) throw new ApiError(400, 'Bitte oben auswählen, wer du bist.');
        return { ok: true, ...eigene(() => nimmZurueck(vorgaengePfad(dir()), { liste, wer, platz, jetzt: now() })) };
      }
      if (liste) return abhaken(z, { liste, aktion, wer, platz });
      if (['gesendet', 'weitergeleitet', 'versand-unklar'].includes(aktion)) throw new ApiError(400, 'Unbekannte Aktion');
      if (KLAEREN.has(aktion)) return versandKlaeren({ id, ohneMail, aktion, wer, platz, bestaetigt });
      // Eintrag, dessen Mail es nicht mehr gibt: er laesst sich nur noch abschliessen.
      if (!id && ohneMail) {
        const key = String(ohneMail).toLowerCase();
        if (aktion !== 'erledigt' || !Object.hasOwn(leseVorgaenge(vorgaengePfad(dir())), key)) throw new ApiError(400, 'Diesen Vorgang gibt es nicht mehr.');
        let bis = Number.isFinite(Date.parse(gesehen)) ? gesehen : null;
        // Ohne gezeigten Stand (aeltere Ansicht): nur, solange die Uebersicht keine Mail dieses Kunden kennt. Dann kann
        // keine gezeigt worden sein, und was danach kommt, bleibt offen (eine Minute Abstand wie bei kenntBis).
        if (!bis) {
          if (!index) await indexHolen(z).catch(() => {});
          if (!index) throw ohneStand();
          if (index.mails.some(m => m.adresse === key)) throw new ApiError(409, 'Zu diesem Kunden ist inzwischen eine Mail da. Bitte die Liste neu laden.');
          bis = new Date(index.am.getTime() - 60_000).toISOString();
        }
        eigene(() => setzeVorgang(vorgaengePfad(dir()), { adresse: key, aktion, wer, platz, personen: personen(), gesehen: bis, klick, jetzt: now() }));
        return vorgangFuer(key);
      }
      if (SCHLIESST.has(aktion) && !Number.isFinite(Date.parse(gesehen))) throw ohneStand();
      if (aktion === 'uebergeben' && abwesendHeute().heute.has(an)) throw new ApiError(400, `${an} ist bis ${abwesendHeute().heute.get(an).split('-').reverse().slice(0, 2).join('.')}. nicht da. Bitte jemand anderen wählen.`);
      const { adresse, lieferant, bestelldatenFehlen } = await werIst(id);
      // Wie beim Papierkorb: ohne Bestelldaten ist unklar, zu welchem Kunden die Bestellmail gehoert. Sonst landete der
      // Eintrag beim Shop-Absender und eine Uebernahme durch einen Kollegen bliebe ungeprueft (Pruefung PR 3575).
      if (bestelldatenFehlen) throw new ApiError(503, `${BESTELLDATEN_FEHLEN} Es ist nichts eingetragen. ${BESTELLDATEN_AUSWEG} Bitte dem Inhaber Bescheid geben.`);
      if (aktion === 'nachfassen') {
        await indexStand(z);
        // Ein Tag fuer "Wieder melden" verdeckte bis dahin eine Kundenmail, die der Klickende nicht gesehen hat (Weg 15b).
        // Verglichen wird mit der neuesten Kundenmail der Uebersicht, nicht mit dem Stand (der kann eine eigene Mail sein).
        const neueste = (index?.mails || []).filter(m => m.adresse === adresse && !m.vonUns).map(m => Date.parse(m.am)).sort((x, y) => y - x)[0];
        if (['wir', 'neu'].includes(vorgangFuer(adresse, { lieferant })?.stand?.art) && neueste > Date.parse(gesehen)) throw new ApiError(409, 'Vom Kunden ist inzwischen eine neuere Mail da. Bitte erst ansehen, dann den Tag setzen.');
      }
      eigene(() => setzeVorgang(vorgaengePfad(dir()), { adresse, aktion, text, wer, platz, an, personen: personen(), nachfassenAm: nachfassenAm || null, gesehen, klick, bisher: aktion === 'nachfassen' ? vorgangFuer(adresse, { lieferant })?.stand : null, jetzt: now() }));
      return vorgangFuer(adresse, { lieferant });
    },

    async gelesen({ id, gelesen } = {}) {
      const z = zugang();
      await hole(() => schreiben.markiereGelesen(z, { id, gelesen: gelesen !== false }));
      ordnerCache = null;
      return { ok: true };
    },

    async verschieben({ id, ziel, wer = null, platz = null, klick = null, aktion = null, korb = null } = {}) {
      const z = zugang();
      if (aktion === 'rueckgaengig') return ausDemKorb(z, { korb, wer, platz: platzVon(platz) });
      // Ohne Uebersicht (gerade verschoben) oder bei einer eben erst angekommenen Mail zaehlt, was beim Oeffnen gelesen wurde.
      let ohneUebersicht = false;
      if (!index) await indexHolen(z).catch(() => { ohneUebersicht = true; });
      const offene = gemerkt.get(id);
      const eintrag = index?.mails.find(m => m.id === id) || (offene?.gegenueber?.adresse && offene.am ? { adresse: offene.gegenueber.adresse, am: offene.am, vonUns: offene.vonUns, posteingang: offene.eingang, intern: istEigen(z)(offene.gegenueber.adresse) } : null);
      const kunde = eintrag && !eintrag.vonUns && !AUTOMAT.test(eintrag.adresse) && !eintrag.intern && !lieferantVon(eintrag.adresse);
      const standVorher = kunde ? vorgangFuer(eintrag.adresse, { mails: [eintrag] })?.stand : null;
      const warNeu = standVorher?.art === 'neu';
      // Wartet der Kunde auf uns (neu oder "Antwort da"), verschwaende er mit der Mail im Papierkorb aus jeder Liste.
      // Dann gilt Wegwerfen als "Erledigt" mit Name und Zeit: dafuer muss feststehen, wer es ist.
      const wartet = warNeu || (standVorher?.art === 'wir' && Boolean(standVorher.grund));
      const papierkorb = /^papierkorb$|^trash$|gel(?:ö|oe)scht|deleted/i.test(String(ziel || '')) || (ordnerCache?.liste || []).find(o => o.schluessel === ziel)?.art === 'papierkorb';
      const ohneName = () => new ApiError(400, 'Bitte oben auswählen, wer du bist. Die Mail ist noch nicht verschoben.');
      // Papierkorb: immer dieselbe Pruefung wie der Knopf "Erledigt" (kuemmert sich ein Kollege, war jemand seit dem gezeigten
      // Klick-Stand schneller?), vor dem Verschieben. Sonst warf ein Kollege die Kundenmail weg (Nachtpruefung P2-A), auch
      // wenn der Kunde gerade nicht wartet, weil der andere eben "Ich übernehme", "Angerufen" oder einen Rückruf eingetragen
      // hatte (Pruefung PR 3558). Den Namen braucht es nur, wenn das Wegwerfen als "Erledigt" zaehlt (`wartet`). Das gilt
      // auch fuer Lieferanten, Automaten und Shop-Absender: "Ich übernehme" legt dort ebenso einen Vorgang an (Pruefung PR
      // 3558, Runde 2). Ausgenommen ist nur unsere eigene gesendete Mail (Monatslauf, Weg 2).
      // Ist die Uebersicht nicht lesbar und die Mail auch nicht geoeffnet, ist unbekannt, wessen Vorgang es ist: lieber
      // nicht verschieben als ungeprueft (Pruefung PR 3558, Runde 2, P3).
      // Geprueft wird der Vorgang, den auch die Kundenspalte zeigt: bei Bestellmails des Shops der Bestellkunde, sonst der
      // Absender. Mit dem Absender sperrte ein abgehakter Shop-Vorgang jede Bestellmail dieses Absenders, und eine
      // uebernommene Bestellmail ging ungeprueft weg (Pruefung PR 3565, Runde 2).
      // Bestimmt wird er nur, wenn das Ziel der Papierkorb sein kann: "In Ordner legen" scheiterte sonst mit, wenn die
      // Kundenakte gerade nicht lesbar war. Shop-Mails liest werIst auch nach einem Neustart des Dienstes (ohne neues
      // Oeffnen), sonst zaehlte wieder der Absender. Ausgenommen ist nur unsere eigene gesendete Mail (Monatslauf, Weg 2):
      // ohne Schluessel keine Pruefung (Pruefung PR 3565, Runde 2, P3).
      const vielleichtKorb = papierkorb || !(ordnerCache?.liste || []).some(o => o.schluessel === ziel);
      const shopMail = gemerkt.has(id) ? gemerkt.get(id).vomShop : !eintrag?.adresse || post.SHOP_ABSENDER.test(eintrag.adresse);
      let schluessel = null;
      let schluesselFehlt = null;
      if (vielleichtKorb && eintrag && !eintrag.vonUns) {
        if (gemerkt.has(id) || shopMail) {
          const nichtLesbar = new ApiError(503, 'Zu welchem Kunden die Mail gehört, ist gerade nicht lesbar. Die Mail ist noch nicht verschoben. Bitte gleich noch einmal versuchen.');
          // Fehlen die Bestelldaten, gilt das wie ein Lesefehler, aber nur fuer Bestellmails (mit Bestellnummer): andere
          // Mails des Shop-Absenders bleiben mit einem Klick wegzuwerfen (keine Dauersperre wie vor PR 3565).
          try { const w = await werIst(id); if (w.bestelldatenFehlen) schluesselFehlt = new ApiError(503, `${BESTELLDATEN_FEHLEN} Die Mail ist noch nicht verschoben. ${BESTELLDATEN_AUSWEG} Bitte dem Inhaber Bescheid geben.`); else schluessel = w.adresse; } catch { schluesselFehlt = nichtLesbar; }
        } else schluessel = eintrag.adresse;
      }
      const wieErledigt = () => {
        if (wartet && !personen().includes(wer)) throw ohneName();
        if (!eintrag && ohneUebersicht) throw new ApiError(503, 'Die Mailübersicht ist gerade nicht lesbar. Die Mail ist noch nicht verschoben. Bitte die Mail neu anklicken und dann noch einmal versuchen.');
        if (schluesselFehlt) throw schluesselFehlt;
        if (!schluessel) return;
        const alle = leseVorgaenge(vorgaengePfad(dir()));
        if (Object.hasOwn(alle, schluessel)) eigene(() => pruefeKlick(alle[schluessel], { klick, wer, platz: platzVon(platz) }));
      };
      if (papierkorb) wieErledigt();
      // Ist die Ordnerliste gerade leer (kurz nach dem Oeffnen), kennt erst verschiebe() die Art des Ziels: dort, unmittelbar
      // vor dem Verschieben, gelten Namenspflicht und Pruefung noch einmal (Monatslauf, Weg 10).
      const r = await hole(() => schreiben.verschiebe(z, { id, ziel, vorher: art => { if (art === 'papierkorb') wieErledigt(); } }));
      // Eine neue Kundenmail, die nur einsortiert wird, ist noch nicht beantwortet.
      let offen = false;
      if (warNeu && r.art === 'ordner') try { merkeAntworten(vorgaengePfad(dir()), new Map([[eintrag.adresse, eintrag.am]]), { anlegen: true }); offen = true; } catch { /* die Mail ist trotzdem verschoben */ }
      // Weggeworfen: liegt vom Kunden keine andere offene Mail mehr da, steht er unter "Erledigt" (wer, wann). Sonst bleibt
      // er offen wie bisher (es kann noch eine aeltere Frage offen sein).
      let erledigt = false;
      let eintragWeg = null;
      let antwortAm = null;
      if (wartet && r.art === 'papierkorb') {
        const andere = (index?.mails || []).filter(m => m.adresse === eintrag.adresse && m.id !== id);
        const zuletzt = andere.filter(m => m.vonUns).map(m => m.am).sort().at(-1) || '';
        // Offen ist auch eine Kundenmail, die waehrend des letzten Klicks oder Sendens kam (nach dessen `gesehen`, vor dessen
        // Zeit) und nach der wir nicht mehr geschrieben haben: dieselbe Regel wie in vorgangStand (Monatslauf, Weg 11).
        const alle = leseVorgaenge(vorgaengePfad(dir()));
        const hand = Object.hasOwn(alle, eintrag.adresse) ? alle[eintrag.adresse].stand : null;
        const ungesehen = m => Boolean(hand?.gesehen) && Date.parse(m.am) > Date.parse(hand.gesehen) && Date.parse(m.am) <= Date.parse(hand.am) && (!zuletzt || Date.parse(zuletzt) <= Date.parse(hand.am) + 120_000);
        if (!andere.some(m => !m.vonUns && (m.am > zuletzt || ungesehen(m)))) try { antwortAm = alle[eintrag.adresse]?.antwortAm || null; const v = setzeVorgang(vorgaengePfad(dir()), { adresse: eintrag.adresse, aktion: 'erledigt', text: 'In den Papierkorb gelegt', wer, platz: platzVon(platz), personen: personen(), gesehen: new Date(eintrag.am).toISOString(), klick, jetzt: now() }); erledigt = true; eintragWeg = { adresse: eintrag.adresse, eintrag: v.eintraege.at(-1).id }; } catch { /* die Mail ist trotzdem verschoben */ }
      }
      uebersichtVeraltet(id);
      // Ohne neue Kennung vom Mailserver gibt es kein "Rückgängig": welche Mail es war, wird nie geraten.
      let rueck = null;
      if (r.art === 'papierkorb' && r.id && r.von) {
        rueck = crypto.randomBytes(12).toString('hex');
        korbRueck.set(rueck, { id: r.id, von: r.von, wer: wer || null, platz: platzVon(platz), am: now(), erledigt: eintragWeg, antwortAm });
        if (korbRueck.size > GEMERKT_MAX) korbRueck.delete(korbRueck.keys().next().value);
      }
      return { nach: r.nach, art: r.art, offen, ...(erledigt ? { erledigt } : {}), ...(rueck ? { rueck } : {}) };
    },

    /** Sendet genau eine Mail. Ausgeloest nur vom Knopf in der Ansicht, nie von Claude oder einem Zeitplan. */
    async senden({ sendeId, art, id = null, an, kopie, betreff, text, dateien, original: teile = [], wer, platz: platzRoh = null, gesehen = null, beantwortet = false, klick = null, seit = null, bestaetigt = null, ki = null } = {}) {
      const z = zugang();
      const platz = platzVon(platzRoh);
      if (!['antwort', 'allen', 'weiter', 'neu'].includes(art)) throw new ApiError(400, 'Unbekannte Aktion');
      if (!personen().includes(wer)) throw new ApiError(400, 'Bitte oben auswählen, wer du bist.');
      const eigen = String(text || '').trim();
      if (!eigen && art !== 'weiter') throw new ApiError(400, 'Die Mail hat noch keinen Text.');
      if (eigen.length > 50_000) throw new ApiError(400, 'Der Text ist zu lang.');
      const offen = offenerPlatzhalter(`${betreff}\n${eigen}`);
      if (offen) throw new ApiError(400, `Bitte erst ausfüllen: ${offen}`);
      if (kiSchalter(dir()).aktiv && (ki?.vorschlag === true || ausVorschlag(eigen, kiVorschlaege.get(String(id))))) {
        const kiFehler = kiSendeFehler({ text: eigen, geprueft: ki?.geprueft === true });
        if (kiFehler) throw new ApiError(400, kiFehler, { kiHaken: true });
      }
      const titel = String(betreff || '').replace(/\s+/g, ' ').trim();
      if (!titel || titel.length > 250) throw new ApiError(400, 'Bitte einen Betreff eintragen (höchstens 250 Zeichen).');
      const empfaenger = await hole(() => schreiben.adressListe(an));
      const kopien = (await hole(() => schreiben.adressListe(kopie))).filter(a => !empfaenger.includes(a));
      if (!empfaenger.length) throw new ApiError(400, 'Bitte einen Empfänger eintragen.');
      const stumm = ['antwort', 'allen'].includes(art) && empfaenger.find(a => post.KEINE_ANTWORT.test(a));
      if (stumm) throw new ApiError(400, `Diese Adresse liest keine Antworten: ${stumm}. Bitte bei „An“ die Adresse des Kunden eintragen.`);
      if (empfaenger.length + kopien.length > EMPFAENGER_MAX) throw new ApiError(400, `Bitte höchstens ${EMPFAENGER_MAX} Empfänger.`);
      const fuss = signatur();
      const anhaenge = dateienAus(dateien);
      const vorLesen = versandNr;
      const m = art === 'neu' ? null : await hole(() => lib.mailLesen(z, { id }, { istEigen: istEigen(z) }));
      const mit = art === 'weiter' && Array.isArray(teile) ? teile : [];
      if (mit.length > WEITER_MAX) throw new ApiError(400, `Bitte höchstens ${WEITER_MAX} Anhänge mitschicken.`);
      if (mit.length) anhaenge.push(...await hole(() => lib.anhaengeLesen(z, { id, teile: mit })));
      if (anhaenge.reduce((s, a) => s + a.inhalt.length, 0) > ANHANG_MAX) throw new ApiError(400, 'Die Anhänge sind zusammen größer als 15 MB.');
      const rumpf = [eigen, fuss, m && (art === 'weiter' ? original(m) : zitat(m))].filter(Boolean).join('\n\n');
      const antwort = m && art !== 'weiter';
      // Pruefwert der Message-ID der beantworteten Mail (fuer den Versandvermerk, kein Inhalt).
      const mid = antwort && m.messageId ? crypto.createHash('sha256').update(String(m.messageId)).digest('hex').slice(0, 16) : null;
      // Eine neue Mail beantwortet nicht, was von diesem Kunden noch offen ist.
      const ziel = art === 'weiter' ? null : empfaenger.find(a => !istEigen(z)(a.toLowerCase()))?.toLowerCase();
      // Je Kunde pruefen: alle Empfaenger ausser den eigenen Adressen. Weiterleiten geht an Dritte und zaehlt nicht.
      const ziele = art === 'weiter' ? [] : [...new Set([...empfaenger, ...kopien].map(a => a.toLowerCase()).filter(a => !istEigen(z)(a)))];
      const klickGueltig = klick && typeof klick === 'object' && (klick.am === null || Number.isFinite(Date.parse(klick.am)));
      if ((art === 'neu' && ziel) || (ziele.length && !klickGueltig)) await indexStand(z).catch(() => {});
      const frageOffen = art === 'neu' && ziel && offeneFrage(ziel);
      // Eine neue Mail kennt nur, was die Uebersicht kannte (eine Minute Abstand wie kenntBis): eine Kundenmail, die
      // gerade erst ankam, bleibt danach offen. Nur hier leitet der Server den Stand selbst ab.
      // `seit`: Stand des Bildschirms beim Beginn der Mail (Serveruhr). Ein spaeter erneuerter Index verschiebt ihn nicht.
      const seitAm = Number.isFinite(Date.parse(seit)) ? Math.min(Date.parse(seit), now().getTime()) : null;
      const neuBis = new Date(frageOffen || !index ? 0 : Math.min(index.am.getTime(), seitAm ?? Infinity) - 60_000).toISOString();
      // Was der Bildschirm wissen konnte: Beginn der Mail, sonst der gezeigte Klick-Stand. Sonst unbekannt (null): im
      // Zweifel fragen, nie aus der Uebersicht ableiten (sie kann nach dem Beginn erneuert sein).
      const bezug = seitAm !== null ? new Date(seitAm).toISOString() : klickGueltig && klick.am ? new Date(klick.am).toISOString() : null;
      // Bestaetigt sind alle Spuren, die die letzte Rueckfrage nannte (Liste; einzelner Schluessel von aelteren Ansichten).
      const bestaetigtSet = new Set([bestaetigt].flat().filter(x => typeof x === 'string').slice(0, 100));
      // Weiterleiten: der Kunde, dessen Mail weitergeht (fuer die Rueckfrage, ob ein Kollege das schon getan hat).
      const weiterVon = art === 'weiter' ? (await werIst(id)).adresse : null;
      let pruefHinweis = null;
      const reserviert = [];
      // Erst nach der Pruefung der Sendekennung: ein zweiter Versuch derselben Mail ist keine zweite Antwort.
      const versand = async () => {
        if (ziele.length && !index) await indexStand(z).catch(() => {});
        const erlaubt = hauptErlaubt();
        const [kontakt, laden] = await Promise.all([kontaktAntworten(ziele.filter(erlaubt)), ladenMails(z, ziele)]);
        pruefHinweis = [kontakt.hinweis, laden.hinweis].filter(Boolean).join(' ') || null;
        // Ab hier ohne await bis zur Reservierung.
        const { fragen, gleicherName } = rueckfragen({ ziele, wer, platz, bezug, kontakt: kontakt.liste, laden: laden.liste, m: antwort ? m : null, sah: seitAm !== null ? gezeigt.get(new Date(seitAm).toISOString()) || null : null });
        // Dieselbe Mail: eine laufende Antwort fragt immer; "schon beantwortet" nur dann nicht, wenn eine Spur oben eine
        // gesendete Mail mit Namen und Uhrzeit nennt (sonst muesste man zweimal bestaetigen). Ein Anruf, eine Uebernahme
        // oder kontakt@ erklaert die Antwort nicht (Gegenpruefung P2-3).
        if (antwort && antwortLaeuft.has(id) && !fragen.some(f => f.schluessel.endsWith(`:${antwortLaeuft.get(id)}`))) fragen.push({ schluessel: `antwort:${id}:${antwortLaeuft.get(id)}`, text: 'Auf diese Mail geht gerade schon eine Antwort raus.' });
        if (antwort && m.beantwortet && !beantwortet && !fragen.some(f => f.mitMail)) fragen.push({ schluessel: `beantwortet:${id}`, text: 'Auf diese Mail hat inzwischen schon jemand geantwortet.' });
        // Waehrend diese Mail gelesen wurde, ging auf sie eine andere Antwort raus (auch vom selben Namen und Platz, etwa
        // aus einem zweiten Reiter): "beantwortet" war beim Lesen noch nicht gesetzt.
        const fertig = antwort ? antwortFertig.get(id) : null;
        if (fertig && fertig.nr > vorLesen && fertig.sendeId !== sendeId && !fragen.some(f => f.mitMail)) fragen.push({ schluessel: `fertig:${id}:${fertig.sendeId}`, text: `Auf diese Mail ist ${zeitText(fertig.am, now())} gerade eine Antwort rausgegangen (${fertig.wer === wer ? 'unter deinem Namen, vielleicht aus einem anderen Fenster' : fertig.wer}).`, mitMail: true });
        // Fielen beim frueheren Versand Ablage und Kennzeichen "Beantwortet" beide aus, kennt nur der Versandvermerk die
        // Antwort. Dann fragt es auch unter demselben Namen und Platz (zweiter Reiter) und nach einem Neustart: lieber
        // einmal zu viel nachfragen als zweimal senden. Erst nach der Zeile davor, die eine Antwort von eben genauer nennt.
        if (antwort && !m.beantwortet && !beantwortet && !fragen.some(f => f.mitMail)) {
          const roh = leseVersand(versandPfad(dir()));
          // Alle Empfaenger (die fruehere Antwort kann an eine andere Adresse gegangen sein), auch nach "Ist angekommen" und
          // fuer die verschobene Mail (gleiche Message-ID, neue Kennung).
          const frueher = Object.values(roh).flat().filter(x => !x.begonnen && (x.antwortAuf === String(id) || (mid && x.mid === mid)) && x.sendeId !== sendeId).sort((x, y) => String(x.am).localeCompare(String(y.am))).at(-1);
          if (frueher) fragen.push({ schluessel: `vermerkt:${id}:${frueher.am}`, text: `Auf diese Mail ist ${zeitText(frueher.am, now())} schon eine Antwort rausgegangen (${frueher.wer === wer ? 'unter deinem Namen, vielleicht aus einem anderen Fenster' : frueher.wer}). Im Postfach fehlt nur das Kennzeichen „Beantwortet“.`, mitMail: true });
        }
        // Unklarer Versand auf dieselbe Mail an eine andere Adresse: rueckfragen() kennt nur die Empfaenger dieser Mail
        // (Pruefung PR 3575, P3-a). Gleicher Schluessel wie dort, damit eine Bestaetigung fuer beide Wege gilt.
        if (antwort) {
          for (const u of unklareVersande().filter(x => !ziele.includes(x.adresse) && (x.antwortAuf === String(id) || (mid && x.mid === mid)))) {
            const schl = `unklar:${u.adresse}:${u.sendeId}`;
            if (!fragen.some(f => f.schluessel === schl)) fragen.push({ schluessel: schl, text: unklarText(u) });
          }
        }
        // Weiterleiten wie Antworten: hat ein anderer (auch derselbe Name an einem anderen Platz) seit dem gezeigten Stand
        // eine Mail dieses Kunden weitergeleitet, fragt es mit Name und Uhrzeit (sonst gingen zwei Mails an den Dritten).
        if (weiterVon) {
          const alleV = leseVorgaenge(vorgaengePfad(dir()));
          const w = (Object.hasOwn(alleV, weiterVon) ? alleV[weiterVon].eintraege || [] : []).filter(e => e.art === 'weitergeleitet' && !selbst(e, wer, platz) && (!bezug || e.am > bezug) && imFenster(e)).at(-1);
          if (w) fragen.push({ schluessel: `weiter:${weiterVon}:${w.am}`, text: `${werText(w, wer)} hat ${zeitText(w.am, now())} schon eine Mail dieses Kunden weitergeleitet${w.text ? ` (${w.text.replace(/^Weitergeleitet:\s*/, '')})` : ''}.` });
        }
        // Die Bestaetigung gilt nur fuer genau diese Empfaenger: kommt einer dazu oder faellt einer weg, fragt sie wieder.
        const anSchluessel = `an:${[...ziele].sort().join(',')}`;
        const neu = bestaetigtSet.has(anSchluessel) ? fragen.filter(f => !bestaetigtSet.has(f.schluessel)) : fragen;
        // Die Antwort nennt alle Schluessel: ein Klick bestaetigt alles Gezeigte und Bestaetigte zusammen.
        if (neu.length) throw new ApiError(409, `${[...neu.map(f => f.text), gleicherName && andererPlatzText(wer)].filter(Boolean).join(' ')} ${NOCH_NICHT}`, { konflikt: [...fragen.map(f => f.schluessel), anSchluessel] });
        if (antwort) antwortLaeuft.set(id, sendeId);
        for (const a of ziele) { if (!versandAn.has(a)) versandAn.set(a, new Map()); versandAn.get(a).set(sendeId, { wer, ...(platz ? { platz } : {}) }); reserviert.push(a); }
        try {
          // Dauerhaft vor dem Versand: stirbt der Dienst mitten im Senden, sehen Kollegen nach dem Neustart den Vermerk.
          if (ziele.length) {
            try { merkeBegonnen(versandPfad(dir()), ziele, { wer, platz, sendeId, antwortAuf: antwort ? id : null, mid, jetzt: now() }); } catch { throw new ApiError(503, 'Die Mail wurde nicht gesendet. Der Versandvermerk konnte nicht gespeichert werden. Bitte dem Inhaber Bescheid geben.'); }
          }
          try {
            const raus = await schreiben.sendeLadenmail(z, {
              an: empfaenger, kopie: kopien, betreff: titel, text: rumpf, anhaenge,
              antwortAuf: antwort ? id : null, inReplyTo: antwort ? m.messageId : null, references: antwort && m.messageId ? [...m.referenzen, m.messageId].slice(-20) : [],
            });
            if (antwort) {
              antwortFertig.set(id, { nr: (versandNr += 1), sendeId, wer, am: now().toISOString() });
              if (antwortFertig.size > GEMERKT_MAX) antwortFertig.delete(antwortFertig.keys().next().value);
            }
            return raus;
          } catch (e) {
            // Sicher nicht raus: Vermerk weg. Unklar (Verbindung riss nach der Uebergabe ab): Vermerk bleibt, bis jemand klaert,
            // und der Vorgang bekommt eine Spur, die auch spaeter im Verlauf steht.
            if (ziele.length && !e?.unklar) try { entferneBegonnen(versandPfad(dir()), sendeId, { jetzt: now() }); } catch { /* fragt dann im Zweifel */ }
            if (e?.unklar && ziel) try { setzeVorgang(vorgaengePfad(dir()), { adresse: ziel, aktion: 'versand-unklar', text: `Betreff „${titel.slice(0, 120)}“`, wer, platz, personen: personen(), jetzt: now() }); } catch { /* der Vermerk je Empfaenger fragt trotzdem */ }
            throw e;
          }
        } finally { if (antwort) antwortLaeuft.delete(id); }
      };
      // Die Reservierung je Kunde endet erst, wenn der Versand im Vorgang steht: sonst saehe ein zweiter Platz dazwischen nichts.
      try {
        let r;
        try {
          r = await schreiben.sendeEinmal(path.join(dir(), 'ladenpost-gesendet.json'), sendeId, versand, { jetzt: now(), pruef: crypto.createHash('sha256').update(JSON.stringify([sendeId, empfaenger, kopien, titel, eigen, (dateien || []).map(d => [d.name, d.inhalt]), teile])).digest('hex') });
        } catch (e) {
          if (e instanceof ApiError) throw e;
          if (e?.unklar) throw new ApiError(503, 'Es ist nicht sicher, ob die Mail rausging. Unter „Gesendet“ steht sie in diesem Fall nicht. Bitte nicht noch einmal senden, sondern beim Empfänger nachfragen und danach beim Kunden „Ist angekommen“ oder „Nicht angekommen“ klicken.');
          const abgelehnt = /^Empfänger (\S+)/.exec(e?.schritt || '')?.[1];
          const text = e instanceof post.ImapFehler && /^Diese /.test(e.message) ? e.message : e?.schritt === 'Anmeldung' ? 'Das Postfach hat die Anmeldung zum Senden abgelehnt. Bitte dem Inhaber Bescheid geben.' : typeof e?.code === 'number' && abgelehnt ? `Der Mailserver nimmt die Adresse ${abgelehnt} nicht an. Bitte die Schreibweise prüfen.` : typeof e?.code === 'number' ? 'Der Mailserver hat die Mail abgelehnt. Bitte die Größe der Anhänge prüfen.' : 'Der Mailserver antwortet gerade nicht. Bitte gleich noch einmal versuchen.';
          throw new ApiError(typeof e?.code === 'number' ? 400 : 503, `Die Mail wurde nicht gesendet. ${text}`);
        }
        if (r.anders) throw new ApiError(409, 'Die erste Fassung dieser Mail ist schon raus. Soll die geänderte Fassung zusätzlich rausgehen, klicke noch einmal auf „Senden“. Sonst auf „Verwerfen“.');
        let hinweis = r.hinweis || null;
        if (!r.schon) {
          kiVorschlaege.delete(String(id));
          // Die Mail ist raus: ab hier darf nichts mehr wie ein Sendefehler aussehen.
          // Jeder Empfaenger behaelt seinen Vermerk, auch nach dem Ende der Reservierung (Kopien haben keinen Vorgang).
          // Weitergeleitet: auch die Empfaenger bekommen einen Vermerk (`weiter`), sonst hielte die naechste Mail an sie die
          // Ablage im Ordner "Gesendet" fuer eine Mail aus Outlook (P3-3). Fuer Kollegen ist er eine Spur ("hat schon eine
          // Mail geschickt"); bei eigenen Versaenden keine Antwort und kein Beleg fuer kontakt@ (P3-a, dritte Pruefrunde).
          const vermerkAn = art === 'weiter' ? [...new Set([...empfaenger, ...kopien].map(a => a.toLowerCase()).filter(a => !istEigen(z)(a)))] : ziele;
          try { if (vermerkAn.length) merkeVersand(versandPfad(dir()), vermerkAn, { wer, platz, sendeId, weiter: art === 'weiter', antwortAuf: antwort ? id : null, mid, jetzt: now() }); } catch { hinweis = [hinweis, 'Die Mail ist raus, nur der Vermerk je Empfänger konnte nicht gespeichert werden.'].filter(Boolean).join(' '); }
          try {
            const kunde = ziel || (art === 'weiter' ? (await werIst(id)).adresse : null);
            const bis = art !== 'neu' ? gesehen : neuBis;
            // `bezug`: eine Uebernahme durch einen Kollegen seit dem gezeigten Stand (auch waehrend des Versands) bleibt stehen.
            if (kunde) setzeVorgang(vorgaengePfad(dir()), { adresse: kunde, aktion: art === 'weiter' ? 'weitergeleitet' : 'gesendet', text: (art === 'weiter' ? `an ${empfaenger.join(', ')}` : titel).slice(0, 400), wer, platz, personen: personen(), lieferant: Boolean(lieferantVon(kunde.toLowerCase())), gesehen: bis, bezug, jetzt: now() });
          } catch { hinweis = [hinweis, 'Die Mail ist raus, nur der Stand beim Kunden konnte nicht eingetragen werden.'].filter(Boolean).join(' '); }
          ordnerCache = null;
        }
        for (const a of ziele) schreibtGerade.get(a)?.delete(schreibtKey(wer, platz));
        return { gesendet: true, hinweis: [hinweis, r.schon ? null : pruefHinweis].filter(Boolean).join(' ') || null };
      } finally { for (const a of reserviert) { versandAn.get(a)?.delete(sendeId); if (!versandAn.get(a)?.size) versandAn.delete(a); } }
    },

    /**
     * Lebenszeichen einer angefangenen Mail: `an` (oder die Mail `id`) nennt den Kunden. Ohne Text, nur wer und seit wann.
     * `fertig`: verworfen. Antwortet immer ohne Stoerung, damit das stille Melden der Ansicht nie eine Fehlermeldung zeigt.
     */
    async schreibt({ id = null, an = '', wer, platz: platzRoh = null, fertig = false } = {}) {
      const platz = platzVon(platzRoh);
      if (!personen().includes(wer)) throw new ApiError(400, 'Bitte oben auswählen, wer du bist.');
      let eigen = () => false;
      try { eigen = istEigen(zugang()); } catch { /* ohne Postfach gilt keine Adresse als eigen */ }
      let adresse = (String(an || '').match(/[^\s<>,;"]+@[^\s<>,;"]+/g) || []).map(a => a.toLowerCase()).find(a => !eigen(a)) || null;
      if (!adresse && id) try { adresse = (await werIst(id)).adresse; } catch { /* Mail nicht mehr da */ }
      if (!adresse) return { ok: false };
      const t = now().getTime();
      const m = schreibtGerade.get(adresse) || new Map();
      const key = schreibtKey(wer, platz);
      if (fertig) m.delete(key);
      else m.set(key, { wer, platz, seit: m.get(key)?.bis > t ? m.get(key).seit : t, bis: t + SCHREIBT_MS });
      if (m.size) schreibtGerade.set(adresse, m); else schreibtGerade.delete(adresse);
      if (schreibtGerade.size > 300) for (const [a, x] of schreibtGerade) if ([...x.values()].every(y => y.bis <= t)) schreibtGerade.delete(a);
      return { ok: true };
    },

    /**
     * Wer nicht da ist: `setzen` (person, von, bis), `entfernen` (id), `liste`. Seine offenen Vorgaenge stehen dann fuer
     * alle unter "Ohne Vertretung"; umgehaengt wird nichts, und keine Mail geht raus.
     */
    async abwesenheit({ aktion = 'liste', person = null, von = null, bis = null, id = null, wer = null } = {}) {
      const file = abwesendPfad(dir());
      if (aktion === 'setzen') eigene(() => setzeAbwesend(file, { person, von, bis, wer, personen: personen(), jetzt: now() }));
      else if (aktion === 'entfernen') eigene(() => entferneAbwesend(file, { id, wer, personen: personen(), jetzt: now() }));
      else if (aktion !== 'liste') throw new ApiError(400, 'Unbekannte Aktion');
      return { abwesend: aktuelleAbwesenheiten() };
    },

    /** Textbaustein merken oder (ohne Text) entfernen; gleicher Titel ersetzt. */
    async baustein({ titel, text = '' } = {}) {
      zugang();
      const t = String(titel || '').replace(/\s+/g, ' ').trim();
      const inhalt = String(text || '').trim();
      if (!t || t.length > 60) throw new ApiError(400, 'Bitte einen kurzen Namen für den Textbaustein eingeben (höchstens 60 Zeichen).');
      if (inhalt.length > 5000) throw new ApiError(400, 'Der Textbaustein ist zu lang (höchstens 5.000 Zeichen).');
      const rest = leseBausteine().filter(b => b.titel.toLowerCase() !== t.toLowerCase());
      if (inhalt && rest.length >= BAUSTEINE_MAX) throw new ApiError(400, `Es gibt schon ${BAUSTEINE_MAX} Textbausteine. Bitte erst einen entfernen.`);
      const bausteine = (inhalt ? [...rest, { titel: t, text: inhalt }] : rest).sort((a, b) => a.titel.localeCompare(b.titel, 'de'));
      schreibeJson(bausteinePfad(), { version: 1, bausteine });
      return { bausteine };
    },

    /** Entwurf von Claude, nur auf Klick. Ergebnis landet im Textfeld, nie in einem Postfach. */
    async entwurf({ id, stichworte = '' } = {}) {
      zugang();
      if (entwurfLaeuft) throw new ApiError(409, 'Claude schreibt gerade einen anderen Entwurf. Bitte gleich noch einmal versuchen.');
      entwurfLaeuft = true;
      try {
        const [m, k] = [await mail(id), await this.kunde({ id }).catch(() => null)];
        const { neu, alt } = teileZitat(m.text);
        const verlauf = k ? [...k.verlauf, ...(k.vorgang?.eintraege || [])].sort((a, b) => new Date(b.am) - new Date(a.am)) : [];
        // Mit Schalter: Vorschlag aus belegten Fakten mit Schutzpruefung (operations/lib/ladenpost-ki.mjs). Sonst wie bisher.
        if (kiSchalter(dir()).aktiv) {
          let ton = [];
          try { ton = leseBausteine(); } catch { /* Ton geht auch ohne Beispiele */ }
          const v = await erzeugeVorschlag({ mail: { betreff: m.betreff, neu, alt, am: m.am }, kunde: k, stichworte, heute: tagVon(now()), privat: dir(), claude, ton, produktNamen: () => produktNamenAus(path.join(dir(), 'lexikon', 'produkte.json')), lieferanten: () => alleLieferantenNamen(dir()) });
          if (v.entwurf) {
            kiVorschlaege.delete(String(id)); kiVorschlaege.set(String(id), kiZeilen(v.entwurf));
            if (kiVorschlaege.size > 200) kiVorschlaege.delete(kiVorschlaege.keys().next().value);
          }
          return v;
        }
        return entwurfAus(await claude(promptFuer({ mail: { betreff: m.betreff, neu, alt }, kunde: k && { ...k, verlauf }, stichworte, heute: tagVon(now()) })), { stichworte });
      } catch (e) {
        if (e instanceof VorschlagGesperrt) throw new ApiError(503, e.message);
        if (e instanceof EntwurfFehler) throw new ApiError(503, 'Claude konnte gerade keinen Entwurf schreiben. Du kannst selbst schreiben oder es später noch einmal versuchen.');
        throw e;
      } finally { entwurfLaeuft = false; }
    },
  };
}
