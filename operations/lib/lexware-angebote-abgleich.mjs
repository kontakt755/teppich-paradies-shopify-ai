/**
 * Abgleich der offenen Lexware-Angebote mit Postfaechern und Kalender (Paket ANGEBOTE-BAU, 23.12.2026).
 *
 * Fragen, die die Nachfass-Liste beantworten muss:
 *   - Hat der Kunde zuletzt geschrieben, und wir haben nicht geantwortet? ("Kunde wartet auf uns")
 *   - Steht das Angebot schon als Termin im Kalender? (Inhaber: Kalendertermin heisst angenommen)
 *
 * Gelesen wird nur ueber die Wege, die der Dashboard-Dienst schon hat (kein neuer Postfachzugang):
 *   - verkauf@ (Laden-Postfach, laden-postfach.json): alle Ordner ausser Gesendet, Papierkorb, Entwuerfe, Spam
 *     fuer Kundenmails; "Gesendete Objekte" ueber gesendetAusLaden() fuer unsere Mails. EXAMINE und BODY.PEEK,
 *     nur Kopfzeilen (From, To, Subject, Date, Auto-Submitted).
 *   - kontakt@ nur mit eigenem Schalter `angeboteKontaktPostfach` (Standard aus, Inhaberfrage offen): Gmail-Suche nach Angebotsnummern und Kundenadressen, nur Kopfzeilen.
 *   - Kalender: die iCal-Adressen aus laufzettel/einstellungen.json (wie der Laufzettel).
 *
 * VERTRAULICH (Inhaber): Aus kontakt@ darf der Laden nur erfahren, DASS und WANN etwas kam oder beantwortet wurde,
 * nie Betreff oder Inhalt. Darum werden Betreffzeilen nur im Speicher nach Angebotsnummern durchsucht und sofort
 * verworfen; gespeichert wird je Angebot nur { kundeAm, kundePostfach, wirAm, wirPostfach, termin } in
 * $TP_PRIVAT_DIR/lexware-angebote/abgleich.json. Keine Adresse, kein Betreff, kein Absendername.
 * Lexware wird nie geaendert, es wird nichts gesendet, nichts verschoben, nichts als gelesen markiert.
 */
import fs from 'node:fs';
import path from 'node:path';
import { verbinde, anmelden, pruefe, imapText, suchErgebnis, mitNurLesen } from './imap-lesen.mjs';
import { kopfzeilen, dekodiereKopf, internaldate, absenderAusFrom } from './laden-mails.mjs';
import { gesendetAusLaden, istWeiterleitung } from './freigabe-abgleich-laden.mjs';
import { EIGENE_ABSENDER } from './zustellung-abgleich.mjs';
import { leseIcs, agNummern } from './laufzettel.mjs';
import { schreibeAngebote } from './lexware-angebote.mjs';
import { agSchluessel, TERMIN_KEIN_AUFTRAG } from '../../docs/ai-dashboard/lib/angebote-nachfassen.mjs';
import { FREEMAIL } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';

/**
 * Mailanbieter fuer Privatleute: dieselbe Domain heisst dort nie "dieselbe Firma". Eigene Liste (die in
 * lieferbelege.mjs steuert auch Lieferantenregeln und bleibt unveraendert), ergaenzt um weitere Anbieter.
 */
export const PRIVATMAIL = new Set([...FREEMAIL,
  'gmx.ch', 'gmx.com', 'gmx.eu', 'live.com', 'live.at', 'outlook.at', 'hotmail.at', 'msn.com', 'yahoo.at', 'ymail.com', 'rocketmail.com',
  'vodafone.de', 'kabelmail.de', 'unitybox.de', 'arcor.de', 'proton.me', 'protonmail.com', 'pm.me', 'mailbox.org', 'posteo.net',
  'aol.de', 'mac.com', 'web.at', 'email.de', 't-online.at', 'magenta.de', '1und1.de', 'kabelbw.de', 'ewe.net', 'versanet.de', 'gmail.de']);

const TAG_MS = 86_400_000;
/** So weit zurueck werden Mails gelesen: das aelteste noch offene Angebot war am 23.12.2026 rund 4 Monate alt. */
export const ABGLEICH_TAGE = 150;
const MONAT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const angeboteAbgleichPfad = dir => path.join(dir, 'lexware-angebote', 'abgleich.json');

/** Abwesenheitsnotizen und andere Automatik sind keine Antwort des Kunden. */
const AUTOMATIK_BETREFF = /^\s*unzustellbar\b|abwesen|out of office|automatische antwort|auto(matic)?[- ]?reply|autoreply|nicht im b(ue|ü)ro|zustellung fehlgeschlagen|undeliver|delivery status|mail delivery/i;
export const istAutomatik = ({ betreff = '', autoSubmitted = '', precedence = '' } = {}) =>
  (autoSubmitted && !/^no$/i.test(autoSubmitted.trim())) || /auto_reply|bulk|junk|list/i.test(precedence) || AUTOMATIK_BETREFF.test(betreff);

const adressenAus = text => (String(text ?? '').replace(/"(?:[^"\\]|\\.)*"/g, ' ').match(/[^\s<>,;()]+@[^\s<>,;()]+/g) || []).map(a => a.toLowerCase());
/**
 * Belegversand (Lexware, Shop) ist keine Antwort auf eine Kundenfrage: Betreff beginnt mit einer Belegart, auch "Ihre Rechnung"
 * oder "2. Mahnung". "AW: Rechnung ..." ist eine Antwort. Im Zweifel bleibt "wartet" stehen: ein Fehlalarm ist besser als
 * ein verlorener Kunde. "Angebot AG..." zaehlt weiter: ein erneut geschicktes Angebot ist eine Reaktion.
 */
const BELEGVERSAND = /^\s*(\d+\.\s*)?((ihre?|unsere?|neue)\s+)?([a-zäöüß]*rechnung(skorrektur)?|(auftrags|bestell|versand|liefer|zahlungs)best(ä|ae)tigung|(\S+\s+)?mahnung|zahlungserinnerung|lieferschein|gutschrift|stornierung|bestellung\s+#|sendungsverfolgung)(?![a-zäöüß])/i;

/** Vergleichsform einer Adresse: klein; googlemail.com und gmail.com sind dasselbe Postfach. */
export const adresseNorm = a => String(a ?? '').trim().toLowerCase().replace(/@googlemail\.com$/, '@gmail.com');
const tag0 = datum => Date.parse(`${datum}T00:00:00`);

const domainVon = x => String(x).split('@').at(-1);

/** Betreffs, mit denen wir eher Verleger und Lieferanten anschreiben als den Kunden. */
const AN_DRITTE = /\b(termin|material|montage|einsatz|bestellung|lieferung|preisanfrage)/i;

/** Alle Mailadressen aus den Lieferanten-Stammdaten (Felder `mail`, auch Vertreter mit Privatadresse) - keine davon ist ein Kunde. */
export function lieferantenAdressen(wert) {
  if (!wert || typeof wert !== 'object') return [];
  return [...new Set(Object.entries(wert).flatMap(([k, w]) => (k === 'mail' ? (typeof w === 'string' ? adressenAus(w).map(adresseNorm) : lieferantenAdressen(w)) : lieferantenAdressen(w))))];
}

/** Wem gehoert eine Adresse: bekannte Adressen aus Lexware je Kontakt und die Pruefung "kann das der Kunde sein?". */
function adressPruefung({ kontakte = {}, lieferanten = [] }) {
  const lieferant = new Set(lieferanten.map(adresseNorm)); // Domains und einzelne Adressen
  const kundenAdressen = a => (kontakte[a.kontaktId]?.emails || []).map(adresseNorm).filter(e => e && !EIGENE_ABSENDER.test(e));
  // Nummer im Betreff allein reicht nicht (Pruefung 23.12., P2-4): die Adresse muss zum Kunden passen - eine
  // bekannte Adresse oder dieselbe Firmendomain; ohne bekannte Adresse jeder Fremde ausser Lieferanten.
  // Eigene Adressen (interne Weiterleitung "WG: AG...") zaehlen nie.
  const vomKunden = (a, adr) => {
    if (!adr || EIGENE_ABSENDER.test(adr)) return false;
    const bekannt = kundenAdressen(a);
    // Steht genau diese Adresse beim Kunden in Lexware, zaehlt sie auch bei einer Lieferantendomain.
    if (bekannt.includes(adr)) return true;
    if (lieferant.has(domainVon(adr)) || lieferant.has(adr)) return false;
    if (!bekannt.length) return true;
    return !PRIVATMAIL.has(domainVon(adr)) && bekannt.some(b => domainVon(b) === domainVon(adr));
  };
  // Mail mit der Angebotsnummer von einer Adresse, die Lexware nicht kennt (Adresse gewechselt, Partner antwortet).
  const fremd = (a, adr) => Boolean(adr) && !EIGENE_ABSENDER.test(adr) && !lieferant.has(domainVon(adr)) && !lieferant.has(adr) && !vomKunden(a, adr);
  return { kundenAdressen, vomKunden, fremd };
}

/** Angebote desselben Lexware-Kontakts gehoeren zusammen; ohne Kontakt steht jedes fuer sich. */
const kontaktSchluessel = a => (a.kontaktId ? `k:${a.kontaktId}` : `a:${a.id}`);

/**
 * Kundenadressen aus dem Mailverkehr selbst (Fehlalarme 23.12.2026): Lexware kennt oft keine Adresse, oder die
 * Kontaktablage ist noch nicht gefuellt. Schrieb der Kunde einmal mit der Angebotsnummer im Betreff, ist seine
 * Adresse bekannt - und unsere spaetere Antwort OHNE Nummer wird erkannt. Gelernt wird nur, was eindeutig ist:
 *   - Mail ab dem Angebotstag mit der Nummer im Betreff, von einer moeglichen Kundenadresse (vomKunden)
 *   - nur wenn der Kunde nie mit der Nummer schrieb: unsere Mail mit der Nummer an genau einen Fremden. Keine
 *     Weiterleitung und kein Betreff wie "Termin AG..." oder "Material fuer AG..." (AN_DRITTE) - die gehen an Verleger und
 *     Lieferanten. Rutscht doch einer durch, gibt es hoechstens einen Fehlalarm; ein wartender Kunde geht nicht verloren
 *   - die Adresse gehoert keinem anderen Kontakt, weder in Lexware noch gelernt
 *   - ohne Adresse in Lexware bleibt genau eine uebrig; bei mehreren wird nicht geraten
 * Nur im Speicher; gespeichert werden weiter nur Zeitpunkte.
 * @returns {Map<string, Set<string>>} kontaktSchluessel -> Adressen (ohne die aus Lexware)
 */
export function gelernteAdressen({ angebote = [], kontakte = {}, eingang = [], ausgang = [], lieferanten = [] }) {
  const { kundenAdressen, vomKunden } = adressPruefung({ kontakte, lieferanten });
  const jeNummer = new Map();
  const besitzer = new Map(); // Adresse -> Set der Kontakte, zu denen sie passt
  const gehoert = (adr, k) => { if (!besitzer.has(adr)) besitzer.set(adr, new Set()); besitzer.get(adr).add(k); };
  for (const [id, k] of Object.entries(kontakte)) for (const e of k?.emails || []) gehoert(adresseNorm(e), `k:${id}`);
  for (const a of angebote) { const n = agSchluessel(a.nummer); if (n) jeNummer.set(n, [...(jeNummer.get(n) || []), a]); }
  const vonIhm = new Map(), anIhn = new Map();
  const lerne = (roh, m, adr) => {
    for (const a of agNummern(m.betreff).flatMap(n => jeNummer.get(n) || [])) {
      if (!(m.am >= tag0(a.datum)) || !vomKunden(a, adr)) continue;
      const k = kontaktSchluessel(a);
      gehoert(adr, k);
      if (kundenAdressen(a).includes(adr)) continue;
      if (!roh.has(k)) roh.set(k, { adressen: new Set(), inLexware: kundenAdressen(a).length > 0 });
      roh.get(k).adressen.add(adr);
    }
  };
  for (const m of eingang) if (Number.isFinite(m.am) && !m.automatisch) lerne(vonIhm, m, adresseNorm(m.von));
  for (const m of ausgang) {
    if (!Number.isFinite(m.am) || m.automatisch || istWeiterleitung(m.betreff) || AN_DRITTE.test(m.betreff)) continue;
    const fremde = [...new Set((m.an || []).map(adresseNorm))].filter(x => x && !EIGENE_ABSENDER.test(x));
    if (fremde.length === 1) lerne(anIhn, m, fremde[0]);
  }
  const aus = new Map();
  for (const [k, { adressen, inLexware }] of new Map([...anIhn, ...vonIhm])) {
    if (!inLexware && adressen.size > 1) continue;
    const sicher = [...adressen].filter(x => besitzer.get(x).size === 1);
    if (sicher.length) aus.set(k, new Set(sicher));
  }
  return aus;
}

/**
 * Reine Rechnung: Mailstand je Angebot.
 * Eine Mail gehoert zu einem Angebot, wenn ihr Betreff die Angebotsnummer nennt oder die Adresse des Kunden
 * (aus kontakte.json der Lexware-Routine oder aus dem Mailverkehr gelernt, gelernteAdressen) Absender bzw. Empfaenger ist. Kundenmails zaehlen ab dem Angebotstag,
 * per Adresse erst ab dem Folgetag (die Anfrage vom Angebotstag ist keine Antwort aufs Angebot).
 * @param {{ angebote: object[], kontakte: object, eingang: object[], ausgang: object[] }} p
 *   eingang: [{ von, betreff, am (ms), automatisch, postfach }] · ausgang: [{ an: [], betreff, am (ms), automatisch, postfach }]
 * @returns {Record<string, { kundeAm?: string, kundePostfach?: string, wirAm?: string, wirPostfach?: string, fremdAm?: string, fremdPostfach?: string }>}
 */
export function mailStand({ angebote = [], kontakte = {}, eingang = [], ausgang = [], lieferanten = [] }) {
  const { kundenAdressen, vomKunden, fremd } = adressPruefung({ kontakte, lieferanten });
  const gelernt = gelernteAdressen({ angebote, kontakte, eingang, ausgang, lieferanten });
  const jeNummer = new Map();
  const jeAdresse = new Map();
  for (const a of angebote) {
    const n = agSchluessel(a.nummer);
    if (n) { if (!jeNummer.has(n)) jeNummer.set(n, []); jeNummer.get(n).push(a); }
    for (const k of new Set([...kundenAdressen(a), ...(gelernt.get(kontaktSchluessel(a)) || [])])) {
      if (!jeAdresse.has(k)) jeAdresse.set(k, []);
      jeAdresse.get(k).push(a);
    }
  }
  const stand = {};
  const merke = (id, feld, am, postfach) => {
    const s = stand[id] ||= {};
    if (!s[`${feld}Am`] || Date.parse(s[`${feld}Am`]) < am) { s[`${feld}Am`] = new Date(am).toISOString(); s[`${feld}Postfach`] = postfach; }
  };
  const treffer = (betreff, adressen) => {
    const perNummer = new Set(agNummern(betreff).flatMap(n => jeNummer.get(n) || []));
    const perAdresse = new Set(adressen.flatMap(x => jeAdresse.get(x) || []));
    return { perNummer, perAdresse };
  };
  const antwort = m => Number.isFinite(m.am) && !m.automatisch && !BELEGVERSAND.test(m.betreff || '');
  const wirAn = new Map(); // Adresse -> unsere letzte Mail dorthin (keine Weiterleitung)
  for (const m of ausgang) if (antwort(m) && !istWeiterleitung(m.betreff)) for (const x of (m.an || []).map(adresseNorm)) wirAn.set(x, Math.max(wirAn.get(x) || 0, m.am));
  for (const m of eingang) {
    if (!Number.isFinite(m.am) || m.automatisch) continue;
    const von = adresseNorm(m.von);
    if (!von || EIGENE_ABSENDER.test(von)) continue;
    const { perNummer, perAdresse } = treffer(m.betreff, [von]);
    for (const a of perNummer) if (m.am >= tag0(a.datum) && vomKunden(a, von)) merke(a.id, 'kunde', m.am, m.postfach);
    // Fremde Adresse mit Nummer (Pruefung PR 3528, P2-1): zaehlt als Antwort, bis wir ihr geantwortet haben. Danach nur
    // "nicht pruefbar" (`fremd`) - unsere Mail an diese Adresse darf eine offene Frage des Kunden selbst nicht verdecken.
    for (const a of perNummer) {
      if (!(m.am >= tag0(a.datum)) || !fremd(a, von)) continue;
      if ((wirAn.get(von) || 0) > m.am) merke(a.id, 'fremd', m.am, m.postfach); else merke(a.id, 'kunde', m.am, m.postfach);
    }
    for (const a of perAdresse) if (!perNummer.has(a) && m.am >= tag0(a.datum) + TAG_MS) merke(a.id, 'kunde', m.am, m.postfach);
  }
  for (const m of ausgang) {
    if (!antwort(m)) continue;
    const an = (m.an || []).map(adresseNorm).filter(x => x && !EIGENE_ABSENDER.test(x));
    if (!an.length) continue;
    const { perNummer, perAdresse } = treffer(m.betreff, an);
    // Die Nummer im Betreff allein macht den Empfaenger nicht zum Kunden (Pruefung PR 3521, P2-2): "WG: Angebot AG..." an den
    // Verleger ist keine Antwort. Er muss aus Lexware bekannt oder gelernt sein, sonst bleibt "wartet" stehen.
    const istKunde = (a, x) => (kundenAdressen(a).length > 0 && vomKunden(a, x)) || Boolean(gelernt.get(kontaktSchluessel(a))?.has(x));
    for (const a of perNummer) if (an.some(x => istKunde(a, x))) merke(a.id, 'wir', m.am, m.postfach);
    for (const a of perAdresse) if (!perNummer.has(a)) merke(a.id, 'wir', m.am, m.postfach);
  }
  return stand;
}

/**
 * Reine Rechnung: Kalendertermin je Angebot - der frueheste Termin mit dieser Angebotsnummer am oder nach dem
 * Angebotsdatum. Aufmass, Besichtigung und Beratung sind noch kein Auftrag.
 * @param {object[]} angebote  [{ id, nummer, datum }]
 * @param {object[]} termine   leseIcs()-Termine { start, summary, description }
 * @returns {Record<string, string>} id -> JJJJ-MM-TT
 */
export function kalenderStand(angebote = [], termine = []) {
  const jeNummer = new Map();
  for (const t of termine) {
    if (!t?.start || TERMIN_KEIN_AUFTRAG.test(t.summary || '')) continue;
    for (const n of agNummern(`${t.summary || ''}\n${t.description || ''}`)) {
      if (!jeNummer.has(n)) jeNummer.set(n, []);
      jeNummer.get(n).push(t.start);
    }
  }
  const aus = {};
  for (const a of angebote) {
    const tage = (jeNummer.get(agSchluessel(a.nummer)) || []).filter(d => d >= a.datum).sort();
    if (tage.length) aus[a.id] = tage[0];
  }
  return aus;
}

// --- Postfaecher lesen (nur Kopfzeilen) -----------------------------------------------

const imapDatum = ms => { const d = new Date(ms - TAG_MS); return `${d.getUTCDate()}-${MONAT[d.getUTCMonth()]}-${d.getUTCFullYear()}`; };
const NICHT_EINGANG = /\\(Sent|Trash|Drafts|Junk|Noselect)\b/i;
const NICHT_EINGANG_NAME = /^(gesendet|gesendete objekte|sent|papierkorb|trash|entw(&apw-|ü|ue)rfe|drafts|spam|junk)/i;

/** Ordnernamen aus LIST fuer den Eingang: ohne Gesendet, Papierkorb, Entwuerfe, Spam. */
export function eingangsOrdner(zeilen) {
  const aus = [];
  for (const z of zeilen) {
    const m = /^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (?:"((?:[^"\\]|\\.)*)"|(\S+))$/i.exec(z);
    if (!m || NICHT_EINGANG.test(m[1])) continue;
    const name = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3];
    const letzter = name.split(/[/.]/).at(-1);
    if (NICHT_EINGANG_NAME.test(name) || NICHT_EINGANG_NAME.test(letzter)) continue;
    aus.push(name);
  }
  return aus;
}

/**
 * verkauf@: Kopfzeilen aller Eingangsordner seit `seitMs`. Nur EXAMINE (muss [READ-ONLY] melden) und BODY.PEEK.
 * Der Laden legt auch eigene Antworten in Themenordner ab; darum kommen die Empfaenger (`an`) mit (abgelegteAntworten).
 */
export async function eingangLaden(zugang, seitMs, verbindeFn = verbinde) {
  const v = await verbindeFn({ host: zugang.host, port: zugang.port, zeitLimitMs: 180_000 });
  const aus = [];
  try {
    await anmelden(v, zugang);
    const ordner = eingangsOrdner(pruefe(await v.befehl('LIST "" "*"'), 'LIST').zeilen);
    for (const name of ordner) {
      const ex = await v.befehl(`EXAMINE ${imapText(name)}`);
      if (ex.status !== 'OK') continue;
      if (!/\[READ-ONLY\]/i.test(ex.text || '')) throw new Error('Ordner nicht schreibgeschützt geöffnet – Abbruch');
      const uids = suchErgebnis(pruefe(await v.befehl(`UID SEARCH SINCE ${imapDatum(seitMs)}`), 'SEARCH').zeilen);
      for (let i = 0; i < uids.length; i += 200) {
        const r = pruefe(await v.befehl(`UID FETCH ${uids.slice(i, i + 200).join(',')} (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM REPLY-TO TO CC SUBJECT AUTO-SUBMITTED PRECEDENCE)])`), 'FETCH');
        for (const e of r.eintraege) {
          if (!e.literale[0]) continue;
          const am = Date.parse(internaldate(/\bINTERNALDATE "([^"]*)"/i.exec(e.aussen)?.[1]) ?? '');
          if (!Number.isFinite(am)) continue;
          const k = kopfzeilen(e.literale[0].toString('utf8'));
          const betreff = dekodiereKopf(k.subject || '');
          aus.push({ von: absenderAusFrom(k['reply-to'] || k.from).adresse, betreff, am, postfach: 'verkauf@',
            an: [...adressenAus(k.to), ...adressenAus(k.cc)],
            automatisch: istAutomatik({ betreff, autoSubmitted: k['auto-submitted'], precedence: k.precedence }) });
        }
      }
    }
  } finally {
    await v.schliessen();
  }
  return aus;
}

/** Eigene Mails an Fremde, die nicht mehr in "Gesendete Objekte", sondern in einem Themenordner liegen. */
export const abgelegteAntworten = eingang => eingang.filter(m => EIGENE_ABSENDER.test(m.von || '') && (m.an || []).some(x => !EIGENE_ABSENDER.test(x)));

/** Gmail-Suchbegriffe in Gruppen, damit keine Anfrage zu lang wird. */
const gruppen = (liste, n = 40) => Array.from({ length: Math.ceil(liste.length / n) }, (_, i) => liste.slice(i * n, (i + 1) * n));

/**
 * kontakt@ (Gmail): Kopfzeilen eingehender und gesendeter Mails, die eine Angebotsnummer oder eine Kundenadresse
 * treffen. Betreffzeilen bleiben im Speicher dieses Laufs.
 * @returns {Promise<{ eingang: object[], ausgang: object[] }>}
 */
export async function kontaktMails(hauptZugang, { nummern = [], adressen = [], tage = ABGLEICH_TAGE, mitNurLesenFn = mitNurLesen, max = 400 } = {}) {
  const begriffe = [
    // "AG912" und "AG 912": Gmail sucht nach Woertern, beide Schreibweisen kommen in Betreffzeilen vor.
    ...[...new Set(nummern)].flatMap(n => [`subject:"${n}"`, `subject:"${n.replace(/^AG/, 'AG ')}"`]),
    ...[...new Set(adressen)].filter(a => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/.test(a))
      // Gmail sucht Adressen woertlich: beide Schreibweisen desselben Postfachs.
      .flatMap(a => { const n = adresseNorm(a); return n.endsWith('@gmail.com') ? [n, n.replace('@gmail.com', '@googlemail.com')] : [n]; }),
  ];
  if (!begriffe.length) return { eingang: [], ausgang: [] };
  return mitNurLesenFn(hauptZugang, async (s) => {
    const lies = async (abfrage, richtung) => {
      const uids = new Set();
      for (const g of gruppen(begriffe)) {
        const teil = g.map(b => (b.startsWith('subject:') ? b : `${richtung === 'ein' ? 'from' : 'to'}:${b}`));
        for (const u of await s.suche(`${abfrage} newer_than:${tage}d {${teil.join(' ')}}`)) uids.add(u);
      }
      const aus = [];
      for (const uid of [...uids].sort((a, b) => a - b).slice(-max)) {
        const k = kopfzeilen((await s.kopf(uid)).toString('utf8'));
        const am = Date.parse(k.date || '');
        if (!Number.isFinite(am)) continue;
        const betreff = dekodiereKopf(k.subject || '');
        const automatisch = istAutomatik({ betreff, autoSubmitted: k['auto-submitted'], precedence: k.precedence });
        if (richtung === 'ein') aus.push({ von: absenderAusFrom(k['reply-to'] || k.from).adresse, betreff, am, automatisch, postfach: 'kontakt@' });
        else aus.push({ an: [...adressenAus(k.to), ...adressenAus(k.cc)], betreff, am, automatisch, postfach: 'kontakt@' });
      }
      return aus;
    };
    return { eingang: await lies('-in:sent -in:spam -in:trash -in:chats', 'ein'), ausgang: await lies('in:sent', 'aus') };
  });
}

/**
 * Ein Lauf: Postfaecher und Kalender lesen, Stand je Angebot rechnen, abgleich.json schreiben.
 * Faellt eine Quelle aus, bleiben deren alte Werte stehen und der Fehler steht in `fehler` (ohne Zugangsdaten).
 * @param {object} p
 * @param {object} p.daten     Inhalt von offen.json
 * @param {object} p.kontakte  kontakte.json ({ kontaktId: { emails } })
 * @param {boolean} [p.trocken]  nur rechnen: nichts schreiben, der Stand kommt als `stand` zurueck
 * @param {object} [p.deps]    { ladenZugang, hauptZugang, kalenderIcs: [url], holeIcs, eingangLadenFn, gesendetLadenFn, kontaktMailsFn }
 */
export async function angeboteAbgleichen(datei, { daten, kontakte = {}, jetzt = new Date(), trocken = false, deps = {} } = {}) {
  const angebote = (daten?.angebote || []).filter(a => a.id && /^\d{4}-\d{2}-\d{2}$/.test(a.datum || ''));
  const alt = (() => { try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { return {}; } })();
  const fehler = [];
  const melde = (quelle, e) => fehler.push(`${quelle}: ${String(e?.message || e).split('\n')[0].slice(0, 80)}`);
  const seit = Math.max(Math.min(...angebote.map(a => tag0(a.datum)), jetzt.getTime()), jetzt.getTime() - ABGLEICH_TAGE * TAG_MS);
  const eingang = [], ausgang = [];
  const nurInhaber = { eingang: [], ausgang: [] };
  const lieferanten = deps.lieferantenDomains || [];
  let mailOk = false;
  let verkaufOk = false;
  const { ladenZugang = null, hauptZugang = null, kalenderIcs = [], holeIcs = null,
    eingangLadenFn = eingangLaden, gesendetLadenFn = gesendetAusLaden, kontaktMailsFn = kontaktMails } = deps;
  if (angebote.length && ladenZugang) {
    try {
      const e = await eingangLadenFn(ladenZugang, seit);
      eingang.push(...e);
      ausgang.push(...abgelegteAntworten(e));
      ausgang.push(...(await gesendetLadenFn(ladenZugang, seit)).map(g => ({ ...g, postfach: 'verkauf@' })));
      mailOk = true; verkaufOk = true;
    } catch (e) { melde('verkauf@', e); }
  }
  if (angebote.length && hauptZugang) {
    try {
      const nummern = angebote.map(a => agSchluessel(a.nummer)).filter(Boolean);
      const tage = Math.ceil((jetzt.getTime() - seit) / TAG_MS) + 1;
      const lerne = () => [...gelernteAdressen({ angebote, kontakte, eingang, ausgang, lieferanten })].flatMap(([, x]) => [...x]);
      const adressen = [...new Set([...angebote.flatMap(a => kontakte[a.kontaktId]?.emails || []).map(adresseNorm), ...lerne()])];
      const k = await kontaktMailsFn(hauptZugang, { nummern, adressen, tage });
      eingang.push(...k.eingang); ausgang.push(...k.ausgang);
      mailOk = true;
      // Zweite Suche nur mit Adressen, die erst kontakt@ verraten hat (Kunde schrieb dorthin mit der Nummer, unsere
      // Antwort traegt keine). Nur fuer den Inhaber-Stand: in der Laden-Sicht darf davon nichts ankommen.
      const neu = lerne().filter(x => !adressen.includes(x));
      if (neu.length) {
        const z = await kontaktMailsFn(hauptZugang, { nummern: [], adressen: neu, tage });
        nurInhaber.eingang.push(...z.eingang); nurInhaber.ausgang.push(...z.ausgang);
      }
    } catch (e) { melde('kontakt@', e); }
  }
  const termine = [];
  let kalenderOk = false;
  for (const url of kalenderIcs) {
    try { termine.push(...leseIcs(await holeIcs(url))); kalenderOk = true; } catch (e) { melde('Kalender', e); }
  }
  // Nur die Quellen ersetzen, die geantwortet haben: ein Postfachausfall loescht nicht den Stand von gestern; der
  // Zeitpunkt (`mailAm`, `kalenderAm`) bleibt dann der alte, damit die Ansicht "Stand von ..." zeigen kann.
  const mailFrisch = mailOk && !fehler.some(f => /^(verkauf|kontakt)@/.test(f));
  const kalenderFrisch = kalenderOk && !fehler.some(f => f.startsWith('Kalender'));
  // kontakt@ abgeschaltet und zugleich verkauf@ gestoert: der alte Stand enthaelt kontakt@ und muss weg - samt Zeitpunkt,
  // sonst hiesse die Leere "keine Rueckmeldung" (Pruefung PR 3528, P2-3).
  const mailLeeren = !mailFrisch && !hauptZugang && Boolean(alt.quellen?.kontakt);
  const mail = mailFrisch ? mailStand({ angebote, kontakte, eingang: [...eingang, ...nurInhaber.eingang], ausgang: [...ausgang, ...nurInhaber.ausgang], lieferanten })
    : (mailLeeren ? {} : (alt.mail || {}));
  // Sicht des Ladens (Mitarbeiter, Notzugang): Kundenmails nur aus verkauf@, aus kontakt@ nur unsere Antworten an
  // Adressen mit Ladenpost-Beleg (siehe ladenSicht). `belegt` kommt vom Aufrufer aus ladenSchriebAn().
  // Frisch fuer den Laden ist er, sobald verkauf@ antwortete: ein kontakt@-Ausfall darf in seiner Sicht keine Spur
  // hinterlassen (kein aelterer "Stand von", kein Fehlertext); dann fehlen dort nur die kontakt@-Antworten.
  const ladenFrisch = verkaufOk;
  const laden = ladenFrisch ? mailStand({ angebote, kontakte, lieferanten, ...ladenSicht({ eingang, ausgang, belegt: deps.belegt }) }) : (alt.laden || {});
  const kalender = kalenderFrisch ? kalenderStand(angebote, termine) : (alt.kalender || {});
  const stand = { version: 1, stand: jetzt.toISOString(),
    // Ohne verkauf@ kein frischer Zeitpunkt: kontakt@ allein belegt kein "keine Rueckmeldung".
    mailAm: mailFrisch && verkaufOk ? jetzt.toISOString() : (mailLeeren ? null : (alt.mailAm || null)), ladenAm: ladenFrisch ? jetzt.toISOString() : (alt.ladenAm || null), kalenderAm: kalenderFrisch ? jetzt.toISOString() : (alt.kalenderAm || null),
    mail, laden, kalender, fehler,
    quellen: { verkauf: Boolean(ladenZugang), kontakt: Boolean(hauptZugang), kalender: kalenderIcs.length } };
  if (!trocken) schreibeAngebote(datei, stand);
  return { ...(trocken ? { stand } : {}), angebote: angebote.length, wartetMail: Object.keys(mail).length, termine: Object.keys(kalender).length, fehler };
}

/**
 * Was der Laden aus den Postfaechern erfahren darf (Inhaber: aus kontakt@ "ausschliesslich, dass und wann geantwortet
 * wurde"; gleiche Schranke wie die Ladenpost):
 *   - Kundenmails nur aus verkauf@ (dem Postfach des Ladens). Eingehende kontakt@-Mails zaehlen nie.
 *   - Unsere Mails aus verkauf@ immer; aus kontakt@ nur, soweit sie an eine Adresse gingen, an die der Laden selbst
 *     nachweislich geschrieben hat (`belegt` = ladenSchriebAn() aus operations/lib/ladenpost-vorgaenge.mjs). Andere
 *     Empfaenger derselben Mail fallen weg.
 * Ohne `belegt` (aeltere Ladenpost ohne diese Funktion) zaehlt aus kontakt@ gar nichts.
 */
export function ladenSicht({ eingang = [], ausgang = [], belegt = null } = {}) {
  const ja = belegt instanceof Set ? belegt : new Set();
  return {
    eingang: eingang.filter(m => m.postfach === 'verkauf@'),
    ausgang: ausgang.flatMap((m) => {
      if (m.postfach === 'verkauf@') return [m];
      const an = (m.an || []).map(a => String(a).toLowerCase()).filter(a => ja.has(a));
      return an.length ? [{ ...m, an, betreff: '' }] : [];
    }),
  };
}

/** abgleich.json lesen; fehlend -> leer. Beschaedigt -> leer mit Hinweis (die Datei ist nur ein Zwischenstand). */
export function leseAbgleich(datei) {
  let text;
  try { text = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return { mail: {}, laden: {}, kalender: {}, stand: null, mailAm: null, ladenAm: null, kalenderAm: null, fehler: [], quellen: {} };
    return { mail: {}, laden: {}, kalender: {}, stand: null, mailAm: null, ladenAm: null, kalenderAm: null, fehler: [`abgleich.json nicht lesbar (${e?.code || e?.message})`], quellen: {} };
  }
  try {
    const d = JSON.parse(text);
    return { mail: d.mail || {}, laden: d.laden || {}, kalender: d.kalender || {}, stand: d.stand || null, mailAm: d.mailAm || null, ladenAm: d.ladenAm || null, kalenderAm: d.kalenderAm || null, fehler: d.fehler || [], quellen: d.quellen || {} };
  } catch { return { mail: {}, laden: {}, kalender: {}, stand: null, mailAm: null, ladenAm: null, kalenderAm: null, fehler: ['abgleich.json beschädigt – der nächste Abgleich schreibt sie neu'], quellen: {} }; }
}
