/** Ladenpost: kleine Regeln der Ansicht, testbar ohne DOM. */

const ZITAT = /^(?:>|-{2,}\s*(?:Urspr(?:ü|ue)ngliche Nachricht|Original Message|Weitergeleitete Nachricht))/i;
const SCHRIEB = /^(?:Am|On) (?=.{0,60}\d).{6,160}(?:schrieb|wrote).{0,120}:\s*$/i;
const KOPFBLOCK = /^(?:Von|From):\s.+/i;
const LINIE = /^_{10,}$/;

/** Trennt die neue Nachricht vom zitierten Verlauf darunter. Nichts geht verloren: neu + alt = ganzer Text. */
export function teileZitat(text) {
  const zeilen = String(text || '').split('\n');
  const kopfblock = n => n >= 0 && KOPFBLOCK.test(zeilen[n].trim()) && ((naechste) => naechste.some(x => /^(?:Gesendet|Sent):/i.test(x)) || (naechste.some(x => /^(?:Datum|Date):/i.test(x)) && naechste.some(x => /^(?:An|To|Betreff|Subject):/i.test(x))))(zeilen.slice(n + 1, n + 6).map(x => x.trim()));
  // "Am … schrieb …:" kann auch ein Satz des Kunden sein: dann folgt kein Zitat und keine Adresse steht dabei.
  const einleitung = n => { const z = zeilen[n].trim(); if (!SCHRIEB.test(z)) return false; const folgt = zeilen.slice(n + 1).find(x => x.trim()); return z.includes('@') || folgt === undefined || folgt.trim().startsWith('>'); };
  // Outlook zieht eine Linie vor den Kopf der alten Mail; eine Linie allein kann auch zum Text gehoeren.
  const nachLinie = n => zeilen.slice(n + 1, n + 4).findIndex(x => x.trim());
  const i = zeilen.findIndex((z, n) => ZITAT.test(z.trim()) || einleitung(n) || kopfblock(n) || (LINIE.test(z.trim()) && nachLinie(n) >= 0 && kopfblock(n + 1 + nachLinie(n))));
  // Steht das Zitat ganz oben (weitergeleitete Mail), ist es der Inhalt und bleibt offen.
  if (i < 0 || !zeilen.slice(0, i).join('').trim()) return { neu: String(text || '').trim(), alt: '' };
  // Antworten zwischen den Zitatzeilen: dann gehoert alles zur neuen Nachricht.
  const danach = zeilen.slice(zeilen[i].trim().startsWith('>') ? i : i + 1).map(z => z.trim()).filter(Boolean);
  if (danach[0]?.startsWith('>') && danach.some(z => !z.startsWith('>'))) return { neu: String(text).trim(), alt: '' };
  return { neu: zeilen.slice(0, i).join('\n').trim(), alt: zeilen.slice(i).join('\n').trim() };
}

/** Heute nur Uhrzeit, sonst Tag und Monat, aeltere Jahre mit Jahr. */
export function kurzZeit(iso, jetzt = new Date()) {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  if (d.toDateString() === jetzt.toDateString()) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(d.getFullYear() === jetzt.getFullYear() ? {} : { year: '2-digit' }) });
}

/** Staende eines Vorgangs, in der Reihenfolge der Oberflaeche. */
/** Anfangsbuchstaben fuer den Kreis neben dem Namen: "Karl Kettelkante" -> "KK", "info@…" -> "I". */
export function initialen(name) {
  const worte = String(name || '').replace(/@.*$/, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return ((worte[0]?.[0] || '') + (worte.length > 1 ? worte.at(-1)[0] : '')).toUpperCase() || '?';
}
/** Zwischenzeile der Mailliste: Heute, Gestern, Letzte 7 Tage, Älter. */
export function tagGruppe(iso, jetzt = new Date()) {
  if (Number.isNaN(Date.parse(iso || ''))) return '';
  const tag = tagVon(iso);
  return tag >= tagVon(jetzt) ? 'Heute' : tag === tagPlus(jetzt, -1) ? 'Gestern' : tag > tagPlus(jetzt, -7) ? 'Letzte 7 Tage' : 'Älter';
}

export const STAENDE = Object.freeze({ neu: 'Neu', wir: 'Wir sind dran', kunde: 'Warten auf Kunde', lieferant: 'Warten auf Lieferant', erledigt: 'Erledigt' });
export const NACHFASSEN_TAGE = 7;
/** Ohne einen Klick im Laden gilt eine Mail von uns nur so lange als "wartet" - die meisten brauchen gar keine Antwort. */
const OHNE_VORGANG_TAGE = 14;
const TAG_MS = 86_400_000;
const WARTET = ['kunde', 'lieferant'];
const frist = (nachfassenAm, jetzt) => ({ nachfassenAm, faellig: Boolean(nachfassenAm && nachfassenAm <= tagVon(jetzt)) });

/**
 * Kalendertag im Laden (nicht UTC): "heute faellig" soll um Mitternacht hier umspringen. Ein fester Formatierer:
 * toLocaleDateString baut bei jedem Aufruf einen neuen, und die Uebersicht ruft das je Vorgang mehrmals auf.
 */
const TAG_FORMAT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
export const tagVon = d => { const t = new Date(d); return Number.isNaN(t.getTime()) ? 'Invalid Date' : TAG_FORMAT.format(t); };
export const tagPlus = (d, tage) => new Date(Date.parse(tagVon(d)) + tage * TAG_MS).toISOString().slice(0, 10);

/**
 * Wer ist dran? Das juengste Ereignis entscheidet: eine Mail vom Kunden -> wir, eine Mail von uns -> Kunde,
 * ein Klick im Laden -> was geklickt wurde. So muss niemand den Stand von Hand nachziehen.
 * null = gehoert in keine Liste (z. B. laengst abgelegte Mail, zu der es nie einen Vorgang gab).
 *
 * @param {object} p
 * @param {{stand?: {art: string, am: string, gesehen?: string}, wer?: string|null, nachfassenAm?: string|null, antwortAm?: string}|null} p.vorgang
 * @param {{am: string, vonUns: boolean, posteingang?: boolean}[]} p.mails  Mails mit dieser Adresse
 */
export function vorgangStand({ vorgang = null, mails = [], lieferant = false, jetzt = new Date() } = {}) {
  const alle = vorgang?.antwortAm ? [...mails, { am: vorgang.antwortAm, vonUns: false }] : mails;
  const neueste = vonUns => alle.filter(m => m.am && Boolean(m.vonUns) === vonUns).sort((a, b) => new Date(b.am) - new Date(a.am))[0] || null;
  const ein = neueste(false);
  // Eine blosse Notiz oder Weiterleitung ist noch kein Stand.
  const hand = vorgang?.stand || null;
  // Bestellungen und Rueckfragen bei Lieferanten zaehlen nur, wenn jemand den Vorgang bewusst angelegt hat.
  const angelegt = Boolean(hand || vorgang?.antwortAm);
  const aus = lieferant && !angelegt ? null : neueste(true);
  const zeit = x => (x?.am ? new Date(x.am).getTime() : -1);
  const max = Math.max(zeit(ein), zeit(aus), zeit(hand));
  if (max < 0) return null;
  // Kam die Kundenmail, waehrend noch die alte offen war, hat sie beim Klick auf "Erledigt" oder "Senden" niemand gesehen.
  if (hand?.gesehen && zeit(ein) > new Date(hand.gesehen).getTime() && zeit(ein) <= zeit(hand) && zeit(aus) <= zeit(hand) + 120_000) return { art: 'wir', grund: 'Antwort da', am: new Date(ein.am).toISOString(), wer: vorgang.wer || null, ...frist(null, jetzt) };
  let art; let grund = null;
  // Senden traegt den Vorgang ein, kurz bevor die Ablage der Mail ihre eigene Uhrzeit bekommt: das ist ein Ereignis, kein zweites.
  if (hand && WARTET.includes(hand.art) && zeit(aus) === max && max - zeit(hand) <= 120_000) return { art: hand.art, grund: null, am: new Date(max).toISOString(), wer: vorgang.wer || null, ...frist(vorgang.nachfassenAm || tagPlus(new Date(max), NACHFASSEN_TAGE), jetzt) };
  // Bei gleicher Zeit gilt der Klick, dann unsere Mail.
  if (hand && zeit(hand) === max) art = hand.art;
  else if (aus && zeit(aus) === max) art = lieferant ? 'lieferant' : 'kunde';
  else if (angelegt || aus) { art = 'wir'; grund = 'Antwort da'; }
  else if (ein.posteingang) art = 'neu';
  else return null;
  if (!angelegt && art === 'kunde' && new Date(jetzt).getTime() - max > OHNE_VORGANG_TAGE * TAG_MS) return null;
  const wartet = WARTET.includes(art);
  // Ein im Laden gesetzter Termin gilt, bis der Kunde schreibt. Eine weitere Mail von uns schiebt ihn hoechstens nach hinten.
  const termin = wartet && hand?.art === art && zeit(ein) <= zeit(hand) ? vorgang.nachfassenAm : null;
  const ueblich = tagPlus(new Date(max), NACHFASSEN_TAGE);
  // Wieder melden (auch "Rueckruf vereinbart"): ein Tag, den jemand gesetzt hat, solange danach nichts mehr kam. Schrieb der
  // Kunde nach dem Setzen des Tages, gilt der Tag nicht mehr, auch wenn danach nur die Zustaendigkeit wechselte
  // (Monats-Haertetest: "Von … übernehmen" versteckte sonst eine neue Kundenmail bis zum Rueckruf-Tag).
  const tagGesetzt = (vorgang?.eintraege || []).filter(e => e.art === 'nachfassen' || e.art === 'rueckruf').at(-1);
  // Massgeblich ist, was der Setzende kannte (`tagGesehen` am Eintrag): ein Nachtrag, der waehrend des Klicks kam, hebt den
  // Tag auch dann auf, wenn spaeter jemand ihn oeffnet und nur uebernimmt oder uebergibt (Pruefung PR 3549, Vorgang 57).
  const wiedermelden = art === 'wir' && hand?.art === 'wir' && zeit(hand) === max && vorgang?.nachfassenAm && !(tagGesetzt && zeit(ein) > zeit({ am: tagGesetzt.tagGesehen || tagGesetzt.gesehen || tagGesetzt.am })) ? vorgang.nachfassenAm : null;
  const nachfassenAm = wiedermelden || (!wartet ? null : termin && (zeit(hand) === max || termin > ueblich) ? termin : ueblich);
  return { art, grund, am: new Date(max).toISOString(), wer: art === 'neu' ? null : vorgang?.wer || null, ...frist(nachfassenAm, jetzt), ...(wiedermelden ? { wiedermelden: true } : {}) };
}

/** Klicks rechts, nach denen der Kunde nicht mehr unter "Kunde wartet auf uns" steht. */
export const SCHLIESST = Object.freeze(['nachfassen', 'rueckruf', 'warten-kunde', 'warten-lieferant', 'erledigt', 'meldet-sich']);
/**
 * Kundenmails seit unserem letzten Schritt (Mail von uns, Antwort aus dem Hauptpostfach, ein Klick aus SCHLIESST): `neu`
 * alle, `ungeoeffnet` die ausser der offenen Mail, die niemand geoeffnet hat (im Postfach ungelesen und an diesem Platz
 * nicht geoeffnet). Ist die neueste Mail offen, gilt die ganze rechte Spalte als gesehen; ohne diese Zahl verschwand eine
 * aeltere, nie geoeffnete Mail mit dem Klick aus "zu tun" (Weg 16). Ist eine aeltere Mail offen, gilt nur sie als gesehen,
 * und die neuere haelt den Kunden ohnehin in "zu tun": dann 0.
 * Eine Mail aus der Ladenpost zaehlt ab dem Stand, den der Absender kannte: was beim Schreiben kam, ist noch neu.
 * Mails, die mehr als AELTER_TAGE vor der neuesten Kundenmail kamen, zaehlen nicht (sonst fragte eine monatealte,
 * nie geoeffnete Mail bei jedem Kunden ohne frueheren Schritt). Gemessen an der neuesten Mail, nicht an der Uhr.
 * Ohne Kennzeichen "gelesen" (Kontaktformular, Adresse mit Sonderzeichen, Suche gestoert) gilt eine Mail als ungeoeffnet,
 * solange sie nicht an diesem Platz geoeffnet wurde: lieber einmal zu oft gefragt.
 */
export function ungeoeffneteMails({ verlauf = [], eintraege = [], offen = null, geoeffnet = new Set() } = {}) {
  const zeit = x => Date.parse(x || '') || 0;
  const gesendet = eintraege.filter(e => e.art === 'gesendet' && e.gesehen);
  const ab = x => gesendet.find(e => Math.abs(zeit(e.am) - zeit(x.am)) <= 120_000)?.gesehen || x.am;
  const juengste = verlauf.filter(x => x.art === 'ein' && x.id).reduce((a, x) => (!a || zeit(x.am) > zeit(a.am) ? x : a), null);
  if (!juengste) return { neu: 0, ungeoeffnet: 0, ids: [] };
  const grenze = Math.max(zeit(juengste.am) - AELTER_TAGE * TAG_MS, ...verlauf.filter(x => x.art === 'aus' || x.art === 'haupt').map(x => zeit(ab(x))), ...eintraege.filter(e => SCHLIESST.includes(e.art) || e.art === 'gesendet').map(e => zeit(e.gesehen || e.am)));
  const neu = verlauf.filter(x => x.art === 'ein' && x.id && zeit(x.am) > grenze);
  // Nur eine wirklich aeltere Kundenmail zaehlt als "aeltere offen". Unsere eigene Mail (die Zeile fuehrt nach einem
  // Nachtrag beim Schreiben dorthin) oder eine Kundenmail derselben Sekunde ist kein Grund, nicht zu fragen (Pruefung PR 3553).
  if (offen && verlauf.some(x => x.art === 'ein' && x.id === offen && zeit(x.am) < zeit(juengste.am))) return { neu: neu.length, ungeoeffnet: 0, ids: [] };
  // `ids`: genau die Mails, nach denen die Rueckfrage fragt; der Verlauf beim Kunden markiert sie (CC-RUNDGANG A7).
  const ids = neu.filter(x => x.id !== offen && x.gelesen !== true && !geoeffnet.has(x.id)).map(x => x.id);
  return { neu: neu.length, ungeoeffnet: ids.length, ids };
}

/** Reihenfolge der Arbeitsliste: Faelliges und Wartendes mit dem aeltesten zuerst, Erledigtes mit dem neuesten. */
export function sortiereVorgaenge(liste, art) {
  const nach = f => (a, b) => String(f(a)).localeCompare(String(f(b)));
  if (art === 'erledigt') return [...liste].sort((a, b) => nach(x => x.stand.am)(b, a));
  if (art === 'kunde' || art === 'lieferant' || art === 'faellig' || art === 'spaeter') return [...liste].sort(nach(x => x.stand.nachfassenAm));
  return [...liste].sort(nach(x => x.stand.am));
}

const uhrVon = d => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const tagKurz = tag => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.`;
/** "heute 14:10", "gestern 14:10", "22.12. 14:10", aus einem anderen Jahr "22.12.25 14:10" (Uhr des Ladens). */
export function zeitWort(iso, jetzt = new Date()) {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  const tag = tagVon(d);
  const vorn = tag === tagVon(jetzt) ? 'heute' : tag === tagPlus(jetzt, -1) ? 'gestern' : `${tagKurz(tag)}${tag.slice(0, 4) === tagVon(jetzt).slice(0, 4) ? '' : tag.slice(2, 4)}`;
  return `${vorn} ${uhrVon(d)}`;
}
/** Unzustellbar-Meldungen des Mailservers (mailer-daemon@, postmaster@): kein Kunde, der wartet (CC-RUNDGANG A8). */
export const UNZUSTELLBAR = /^(?:mailer-daemon|postmaster)@/i;
/**
 * Bloss verzoegert, nicht gescheitert: der Mailserver versucht es weiter. Nur wenn der Betreff am Anfang die Vorlage einer
 * Verzoegerungsmeldung traegt ("Delivery Status Notification (Delay)", "Delayed Mail", "Delivery delayed:", "Zustellung
 * verzögert:", "Warning: could not send message …") und nirgends ein Wort fuer Fehlschlag vorkommt. Hinten haengen Server
 * oft den Originalbetreff an ("Unzustellbar: Ihre Lieferung verzögert sich"); der zaehlt nicht (Pruefung PR 3564).
 * Grundsatz: eine endgueltig unzustellbare Mail erscheint nie als verzoegert, im Zweifel "Mail kam nicht an".
 */
const VERZOEGERT_ANFANG = /^\s*(?:delivery status notification \(delay\)|delayed mail\b|(?:mail )?delivery delayed\b|zustellung verz(?:ö|oe)gert\b|warning: could not send message\b|warning: message \S+ delayed\b)/i;
// Woerter fuer einen endgueltigen Fehlschlag, je Eintrag ein Teil des Musters (Pruefung PR 3564, Runde 2: 23 fehlten).
// "still being retried" bleibt eine Verzoegerung, "no longer being retried" nicht.
const FEHLSCHLAG_WOERTER = [
  'unzustellbar', 'undeliver', 'fail', 'fehlgeschlagen', 'returned', 'giving up', 'nicht zugestellt', 'abgewiesen',
  'zur(?:ü|ue)ckgewiesen',
  '\\brejected\\b', '\\brefused\\b', '\\bbounced?\\b', '\\bblocked\\b', '\\bexpired\\b', '\\btimed? ?out\\b',
  '\\bgave up\\b', '\\bdropped\\b', '\\bnot (?:been )?delivered\\b',
  '\\b(?:could not|couldn\'t|cannot|can\'t|can not|unable to) (?:be )?deliver', 'no longer being retried',
  '\\bpermanent (?:error|failure)\\b', '\\b(?:user|recipient|mailbox) unknown\\b', '\\bunknown (?:user|recipient)\\b',
  'abgelehnt', 'abgebrochen', 'aufgegeben', 'gescheitert', 'nicht zustellbar', 'nicht m(?:ö|oe)glich',
  'zur(?:ü|ue)ckgesandt', 'empf(?:ä|ae)nger unbekannt',
];
const FEHLSCHLAG = new RegExp(FEHLSCHLAG_WOERTER.join('|'), 'i');
export const nurVerzoegert = betreff => VERZOEGERT_ANFANG.test(String(betreff || '')) && !FEHLSCHLAG.test(String(betreff || ''));
const ANRUF = Object.freeze({ angerufen: 'angerufen', 'nicht-erreicht': 'nicht erreicht', rueckruf: 'Rückruf vereinbart', 'im-laden': 'war im Laden' });

/**
 * Statuszeile je Vorgang in der Arbeitsliste. Beantwortet ohne Klick: wer kuemmert sich, wurde geantwortet oder
 * angerufen, wartet der Kunde auf uns oder wir auf ihn, wann wird nachgefasst, ist es erledigt. `wichtig` = zu tun
 * (hebt die Ansicht hervor). Erwartet die Zeile aus /api/laden/post-vorgaenge (stand, letzte, uebergabe, schreibt).
 * @returns {{text: string, wichtig: boolean}[]}
 */
export function statusTeile(v, { ich = '', platz = '', jetzt = new Date() } = {}) {
  const s = v.stand; const l = v.letzte || {};
  const teile = [];
  const dazu = (text, wichtig = false) => teile.push({ text, wichtig });
  // `platz`: Kennung dieses Browsers. Derselbe Name an einem anderen Platz ist nicht "du" (Gegenpruefung P2-2).
  const anderswo = p => Boolean(platz && p && p !== platz);
  for (const w of v.schreibt || []) if (w.wer !== ich || anderswo(w.platz)) dazu(`${w.wer}${w.wer === ich ? ' an einem anderen Platz' : ''} schreibt gerade (seit ${uhrVon(w.seit)} Uhr)`, true);
  // Unklarer Versand: bleibt sichtbar, bis jemand rechts klaert, ob die Mail ankam.
  for (const u of v.unklar || []) dazu(`Mail von ${u.wer} ${zeitWort(u.am, jetzt)}: unklar, ob sie rausging`, true);
  if (s.art === 'erledigt') { dazu(`erledigt ${zeitWort(s.am, jetzt)}${l.erledigt?.wer ? ` (${l.erledigt.wer})` : ''}`); return teile; }
  const offen = s.art === 'neu' || (s.art === 'wir' && !s.wiedermelden);
  if (v.ohneVertretung) dazu(`${v.ohneVertretung.wer} ist nicht da${v.ohneVertretung.bis ? ` (bis ${tagKurz(v.ohneVertretung.bis)})` : ''}`, true);
  else if (v.uebergabe) dazu(v.uebergabe.an === ich ? `von ${v.uebergabe.von} an dich übergeben` : `von ${v.uebergabe.von} an ${v.uebergabe.an} übergeben`, v.uebergabe.an === ich);
  else if (s.wer) dazu(s.wer === ich && !anderswo(v.werPlatz) ? 'du kümmerst dich' : `${s.wer}${s.wer === ich ? ' an einem anderen Platz' : ''} kümmert sich`);
  else if (offen) dazu('niemand kümmert sich');
  // Mehrere Kundenmails seit unserem letzten Schritt (`neueMails` aus der Uebersicht): vor "Erledigt" in der Zeile alle ansehen.
  if (offen && v.neueMails > 1) dazu(`${v.neueMails} neue Mails`, true);
  const meldung = UNZUSTELLBAR.test(v.adresse || '');
  if (l.antwort) dazu(`geantwortet ${zeitWort(l.antwort.am, jetzt)}${l.antwort.haupt ? ' aus kontakt@' : l.antwort.wer ? ` (${l.antwort.wer})` : ''}`);
  else if (['neu', 'wir'].includes(s.art) && !meldung) dazu('noch nicht geantwortet');
  if (l.anruf) dazu(`${ANRUF[l.anruf.art] || 'angerufen'} ${zeitWort(l.anruf.am, jetzt)}${l.anruf.wer ? ` (${l.anruf.wer})` : ''}`);
  if (meldung && (s.art === 'neu' || (offen && s.grund))) dazu(`${v.nurVerzoegert === true ? 'Zustellung verzögert' : 'Mail kam nicht an'} (gemeldet ${zeitWort(s.am, jetzt)})`, true);
  else if (s.art === 'neu' || (offen && s.grund)) dazu(`Kunde wartet seit ${zeitWort(s.am, jetzt)}`, true);
  else if (offen) dazu(`wir sind dran seit ${zeitWort(s.am, jetzt)}`, true);
  else if (s.art === 'kunde') dazu('wartet auf Kunde');
  else if (s.art === 'lieferant') dazu('wartet auf Lieferant');
  if (s.nachfassenAm) dazu(`${s.wiedermelden ? 'wieder melden' : 'nachfassen'} ${!s.faellig ? `am ${tagKurz(s.nachfassenAm)}` : s.nachfassenAm === tagVon(jetzt) ? 'heute' : `seit ${tagKurz(s.nachfassenAm)}`}`, Boolean(s.faellig));
  return teile;
}

/** "Wir sind dran" in drei Gruppen: was wirklich eine Antwort braucht, steht vorn. Keine Gruppe verschwindet, jede zeigt ihre Zahl. */
export const GRUPPEN = Object.freeze({ aktuell: 'Aktuell', bestaetigung: 'Bestätigungen', aelter: 'Älter' });
export const AELTER_TAGE = 14;
// Nur am Anfang des Betreffs: "AW: Auftragsbestätigung …" ist eine Rueckfrage und bleibt vorn.
const BESTAETIGUNG = /^\s*(?:Ihre?\s+|Unsere\s+)?(?:(?:Auftrags|Bestell)best(?:ä|ae)tigung|Order confirmation|Auftrag bei\s)/i;
export function gruppeVon(v, jetzt = new Date()) {
  // Kuemmert sich jemand, ist es laufende Arbeit - egal wie alt.
  if (v.stand.wer) return 'aktuell';
  if (BESTAETIGUNG.test(v.betreff || '')) return 'bestaetigung';
  return new Date(jetzt) - new Date(v.stand.am) > AELTER_TAGE * TAG_MS ? 'aelter' : 'aktuell';
}

/**
 * Jeder Vorgang steht in genau einer Liste; was zum Nachfassen oder Wiedermelden faellig ist, nur unter "Heute faellig".
 * Ein Tag zum Wiedermelden in der Zukunft nimmt den Vorgang aus "Wir sind dran", bis er faellig ist.
 */
export const bereichVon = v => (v.stand.faellig ? 'faellig' : v.stand.wiedermelden ? 'spaeter' : v.stand.art);

/**
 * Abschnitte der Startansicht "Was ist zu tun" fuer `ich`: zuerst, was ein Kollege an mich uebergeben hat, dann was
 * jemandem gehoert, der heute nicht da ist (`ohneVertretung`), dann wer auf uns wartet (aelteste zuerst), was heute
 * faellig ist und auf wen wir warten. Jeder Vorgang steht in hoechstens einem Abschnitt. `nebenbei`: Zahl der
 * Vorgaenge in "Bestätigungen" und "Älter" (nur als Verweis sichtbar).
 */
export function startAbschnitte(vorgaenge = [], { ich = '', jetzt = new Date() } = {}) {
  const im = art => vorgaenge.filter(v => bereichVon(v) === art);
  const gruppe = g => im('wir').filter(v => gruppeVon(v, jetzt) === g);
  const ohneVertretung = sortiereVorgaenge(vorgaenge.filter(v => v.ohneVertretung && v.stand.art !== 'erledigt'), 'wir');
  const fuerMich = ich ? sortiereVorgaenge(vorgaenge.filter(v => v.uebergabe?.an === ich && !ohneVertretung.includes(v)), 'wir') : [];
  const ohne = l => l.filter(v => !fuerMich.includes(v) && !ohneVertretung.includes(v));
  return {
    fuerMich, ohneVertretung,
    wartet: ohne(sortiereVorgaenge([...im('neu'), ...gruppe('aktuell')], 'wir')),
    faellig: ohne(sortiereVorgaenge(im('faellig'), 'faellig')),
    warten: ohne(sortiereVorgaenge([...im('kunde'), ...im('lieferant'), ...im('spaeter')], 'spaeter')),
    erledigt: sortiereVorgaenge(im('erledigt'), 'erledigt'),
    nebenbei: Object.fromEntries(['bestaetigung', 'aelter'].map(g => [g, ohne(gruppe(g))])),
  };
}

/** Platzhalter, die ein Mensch noch fuellen muss: "[Termin eintragen]". Damit wird nie gesendet. */
export const offenerPlatzhalter = text => /\[[^\]\n]*(?:eintragen|prüfen|pruefen|beifügen|ergänzen)[^\]\n]*\]/i.exec(String(text || ''))?.[0] || null;

/** Betreff mit genau einem Vorsatz: "AW: AW: Re: Frage" -> "AW: Frage". */
export const betreffMit = (vorsatz, betreff) => `${vorsatz}: ${String(betreff || '').replace(/^\s*(?:(?:re|aw|wg|fwd?)\s*:\s*)+/i, '').trim() || '(ohne Betreff)'}`;

/** Notizen in den Verlauf einsortieren. "Mail gesendet" und die Mail selbst sind ein Ereignis: dort steht nur, wer es war. */
export function verlaufMit(verlauf, eintraege = []) {
  const aus = verlauf.map(v => ({ ...v }));
  for (const e of eintraege) {
    const mail = e.art === 'gesendet' && aus.find(v => v.art === 'aus' && !v.wer && Math.abs(new Date(v.am) - new Date(e.am)) <= 180_000);
    if (mail) mail.wer = e.wer; else aus.push({ art: 'notiz', am: e.am, text: e.text, wer: e.wer });
  }
  return aus.sort((a, b) => new Date(b.am) - new Date(a.am));
}

const LINK = /(?<![\w@.-])(?:https?:\/\/|www\.)[^\s<>"„“”«»‚‘’]{1,2000}/gi;
const TELEFON = /(?<![\w/.,+-])(?:\+49|0049|0[1-9])[\d ()/-]{6,20}\d(?![\w-])/g;
/** Satzzeichen am Ende gehoeren zum Satz, nicht zur Adresse; eine schliessende Klammer nur, wenn sie im Link geoeffnet wurde. */
function linkEnde(s) {
  let u = s.replace(/[.,;:!?'*\]]+$/, '');
  let zuviel = 0;
  for (const c of u) zuviel += c === ')' ? 1 : c === '(' ? -1 : 0;
  while (zuviel > 0 && u.endsWith(')')) { u = u.slice(0, -1); zuviel -= 1; }
  return u.replace(/[.,;:!?]+$/, '');
}
/** Mailtext als sicheres HTML: Links und Telefonnummern anklickbar, das echte Ziel bleibt sichtbar. `esc` maskiert Text. */
export function verlinkt(text, esc) {
  const s = String(text || '');
  const nummern = t => {
    let aus = ''; let ab = 0;
    for (const m of t.matchAll(TELEFON)) {
      // "+49 (0)3301 ...": die Null in Klammern waehlt niemand mit.
      const ziffern = m[0].replace(/^(\+|00)(.*?)\(0\)/, '$1$2').replace(/\D/g, '');
      if (ziffern.length < 8 || ziffern.length > 15) continue;
      aus += `${esc(t.slice(ab, m.index))}<a href="tel:${m[0].startsWith('+') ? '+' : ''}${ziffern}">${esc(m[0])}</a>`;
      ab = m.index + m[0].length;
    }
    return aus + esc(t.slice(ab));
  };
  let aus = ''; let ab = 0;
  for (const m of s.matchAll(LINK)) {
    const u = linkEnde(m[0]);
    let url;
    const ziel = /^www\./i.test(u) ? `https://${u}` : u;
    try { url = new URL(ziel); } catch { continue; }
    // Lange Adressen gekuerzt, aber immer mit dem Rechnernamen, zu dem der Link wirklich fuehrt.
    // Nachgemachte Namen mit fremden Buchstaben erscheinen in ihrer technischen Schreibweise (xn--…).
    const zeigen = u.length <= 90 && !url.username && u.toLowerCase().includes(url.host) ? u : `${url.host}/…`;
    aus += `${nummern(s.slice(ab, m.index))}<a href="${esc(ziel)}" target="_blank" rel="noopener noreferrer" title="${esc(ziel.slice(0, 500))}">${esc(zeigen)}</a>`;
    ab = m.index + u.length;
  }
  return aus + nummern(s.slice(ab));
}
