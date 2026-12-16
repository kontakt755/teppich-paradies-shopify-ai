/**
 * Posteingang per Telegram-Liste (Inhaber 04.12.2026). Die geplante Aufgabe `gmail-aufraeumen`
 * archiviert Werbung selbst und legt alle uebrigen Mails im Posteingang von kontakt@ als nummerierte
 * Liste vor (zwei Buendel am Tag). Der Inhaber antwortet per Diktat ("1 ja 2 nein 3 spaeter 4 antworte:
 * kommt Montag"); auszug-telegram.mjs (einziger Abholer des Bots) legt die Antworten hier ab, der
 * naechste KI-Lauf arbeitet sie ab und meldet zurueck.
 *
 * - Je Zeile nur Kurzname + Thema + Vorschlag (Freigabe Inhaber 04.12.): keine Mailadresse, keine
 *   Telefonnummer, kein Mailtext. `bereinige` setzt das durch, egal was die KI liefert.
 * - Nichts hier sendet Mails. Antworten werden von der KI nur als Gmail-Entwurf angelegt.
 * - Dateien unter $TP_PRIVAT_DIR/sekretaer/posteingang/ (Rechte 600).
 */
import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir, TELEGRAM_MAX_ZEICHEN, WERKTAGE } from './sekretaer.mjs';
import { berlinZeit } from './routinen.mjs';

/** Gleicher Rhythmus wie der Sekretaer-Bericht (06.12.2026): Liste Mo-Sa um 8 und 14 Uhr, nie sonntags. */
export const BUENDEL_STUNDEN = [8, 14];
export const AKTIONEN = ['ja', 'nein', 'spaeter', 'spam', 'text'];
export const ARTEN = { antwort: 'Antwort nötig', info: 'nur Info', aufgabe: 'Aufgabe', frist: 'Frist', verdacht: 'verdächtig' };
const MAX_KURZ = 40;
const MAX_THEMA = 70;
const MAX_VORSCHLAG = 90;

export const ordner = privat => path.join(sekretaerDir(privat), 'posteingang');
export const listePfad = privat => path.join(ordner(privat), 'liste.json');
export const antwortenPfad = privat => path.join(ordner(privat), 'antworten.json');

export function lies(datei, ersatz) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { return ersatz; }
}

export function schreib(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

/** Entfernt Mailadressen, Telefonnummern, URLs und Zeilenumbrueche; kuerzt. */
export function bereinige(text, max) {
  let s = String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[Adresse]')
    .replace(/https?:\/\/\S+/g, '[Link]')
    .replace(/(\+?\d[\d ()/.-]{6,}\d)/g, m => (m.replace(/\D/g, '').length >= 7 ? '[Nr.]' : m))
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > max) s = `${s.slice(0, max - 1).trimEnd()}…`;
  return s;
}

/**
 * Neue Liste aus den Eintraegen der KI. Nummern 1..n in der gelieferten Reihenfolge (Wichtiges zuerst).
 * @param eintraege [{ thread, kurz, thema, art, vorschlag }]
 */
/** Vorschlag ist reines Ablegen (archivieren, ggf. mit Label). */
export const istAblage = v => /^(ablegen|archivieren|weg)\b/i.test(String(v || '').trim());

export function baueListe(eintraege, { jetzt = new Date(), zurueck = null } = {}) {
  if (!Array.isArray(eintraege)) throw new Error('Eintraege muessen eine Liste sein');
  const gesehen = new Set();
  const punkte = [];
  for (const e of eintraege) {
    const thread = String(e?.thread || '').trim();
    if (!/^[\w-]{6,}$/.test(thread)) throw new Error(`Ungueltige Thread-Kennung: ${thread.slice(0, 30)}`);
    if (gesehen.has(thread)) continue;
    gesehen.add(thread);
    if (zurueck?.has(thread)) continue; // auf "spaeter" gelegt: erst am genannten Tag wieder
    punkte.push({
      nr: punkte.length + 1,
      thread,
      kurz: bereinige(e.kurz, MAX_KURZ) || 'Unbekannt',
      thema: bereinige(e.thema, MAX_THEMA) || '(ohne Betreff)',
      art: ARTEN[e.art] ? e.art : 'info',
      vorschlag: bereinige(e.vorschlag, MAX_VORSCHLAG) || 'ablegen',
    });
  }
  // Erst alles zum Bearbeiten, danach der Block "Zum Ablegen" (Inhaber 04.12.: "Ablegen passt" fuer alle auf einmal).
  for (const p of punkte) p.ablage = istAblage(p.vorschlag);
  const sortiert = [...punkte.filter(p => !p.ablage), ...punkte.filter(p => p.ablage)];
  sortiert.forEach((p, i) => { p.nr = i + 1; });
  return { erstellt: jetzt.toISOString(), punkte: sortiert, ...(zurueck?.size ? { zurueckgestellt: [...gesehen].filter(t => zurueck.has(t)).length } : {}) };
}

/** Beginn des aktuellen Buendels (8 oder 14 Uhr, Berliner Zeit, nur Mo-Sa) oder null davor/sonntags. */
export function buendelBeginn(jetzt = new Date()) {
  const z = berlinZeit(jetzt);
  if (!WERKTAGE.includes(z.wochentag)) return null;
  const h = [...BUENDEL_STUNDEN].reverse().find(x => z.stunde >= x);
  if (h === undefined) return null;
  return new Date(jetzt.getTime() - ((z.stunde - h) * 60 + z.minute) * 60_000 - jetzt.getSeconds() * 1000 - jetzt.getMilliseconds());
}

/** Senden, wenn in diesem Buendel noch keine Liste rausging. */
export function sollSenden({ vorher, jetzt = new Date(), erzwingen = false }) {
  if (erzwingen) return true;
  const beginn = buendelBeginn(jetzt);
  if (!beginn) return false;
  const zuletzt = vorher?.gesendet ? new Date(vorher.gesendet) : null;
  return !zuletzt || zuletzt < beginn;
}

// --- Wiedervorlage ("spaeter") -----------------------------------------------------------

const addTage = (datum, n) => new Date(Date.parse(`${datum}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const wochentagVon = datum => new Date(`${datum}T12:00:00Z`).getUTCDay();
const WOCHENTAGE = { sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6 };

/** Naechster Tag Mo-Sa nach heute (Berliner Datum): die Tage, an denen die Liste kommt. */
export function naechsterWerktag(jetzt = new Date()) {
  let d = addTage(berlinZeit(jetzt).datum, 1);
  while (!WERKTAGE.includes(wochentagVon(d))) d = addTage(d, 1);
  return d;
}

/**
 * Genanntes Datum aus "am 12.12.", "bis Montag", "in 3 Tagen", "uebermorgen" oder null. Nie in der Vergangenheit,
 * nie vor dem naechsten Werktag; ein Sonntag rutscht auf den Montag.
 */
export function wiedervorlageDatum(text, jetzt = new Date()) {
  const t = String(text || '').toLowerCase().replace(/[.,;!?]+$/g, '').replace(/^(am|bis|ab|auf|erst|zum)\s+/, '').trim();
  if (!t) return null;
  const heute = berlinZeit(jetzt).datum;
  const frueh = naechsterWerktag(jetzt);
  let d = null;
  let m;
  if ((m = t.match(/^(\d{1,2})\.(\d{1,2})\.?(?:(\d{4}|\d{2}))?$/))) {
    const jahr = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(heute.slice(0, 4));
    d = `${jahr}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    if (Number.isNaN(Date.parse(d)) || addTage(d, 0) !== d) return null;
    if (!m[3] && d < heute) d = `${jahr + 1}${d.slice(4)}`;
  } else if (t === 'übermorgen' || t === 'uebermorgen') d = addTage(heute, 2);
  else if (t === 'morgen') d = addTage(heute, 1);
  else if ((m = t.match(/^in (\d{1,2}) tagen?$/))) d = addTage(heute, Number(m[1]));
  else if (t in WOCHENTAGE) { d = addTage(heute, 1); while (wochentagVon(d) !== WOCHENTAGE[t]) d = addTage(d, 1); }
  else if (/^(nächste|naechste|kommende) woche$/.test(t)) { d = addTage(heute, 1); while (wochentagVon(d) !== 1) d = addTage(d, 1); }
  if (!d) return null;
  if (d < frueh) d = frueh;
  while (!WERKTAGE.includes(wochentagVon(d))) d = addTage(d, 1);
  return d;
}

/** Threads, die der Inhaber auf spaeter gelegt hat und die erst ab ihrem Datum wieder in die Liste duerfen: Map thread -> Datum. */
export function zurueckgestellt(privat, jetzt = new Date()) {
  const heute = berlinZeit(jetzt).datum;
  const letzte = new Map();
  for (const a of lies(antwortenPfad(privat), [])) if (a?.thread) letzte.set(a.thread, a);
  const karte = new Map();
  for (const [thread, a] of letzte) if (a.aktion === 'spaeter' && /^\d{4}-\d{2}-\d{2}$/.test(a.wiedervorlage || '') && a.wiedervorlage > heute) karte.set(thread, a.wiedervorlage);
  return karte;
}

export const formatiereListe = liste => baueGanz(liste).text;

/** Ganze Liste samt den Nummern, die wirklich hineinpassten. */
function baueGanz(liste) {
  const n = liste.punkte.length;
  if (!n) return { text: 'Posteingang kontakt@: nichts offen.', nummern: [] };
  const bearbeiten = liste.punkte.filter(p => !p.ablage);
  const ablage = liste.punkte.filter(p => p.ablage);
  const kopf = `Posteingang kontakt@ – ${bearbeiten.length} zum Bearbeiten, ${ablage.length} zum Ablegen`;
  const fuss = `Antwort z. B.: „Ablegen passt. 2 ja, 3 nein, 5 antworte: …, 14 später bis 12.12.“ (ja = Vorschlag umsetzen; später = morgen wieder)${liste.zurueckgestellt ? `\n${liste.zurueckgestellt} zurückgestellt, kommen am genannten Tag wieder.` : ''}`;
  const bloecke = [];
  if (bearbeiten.length) bloecke.push(['ZUM BEARBEITEN', bearbeiten.map(p => `${p.nr} · ${p.kurz}, ${p.thema} · ${ARTEN[p.art]}\n   → ${p.vorschlag}`)]);
  if (ablage.length) bloecke.push(['ZUM ABLEGEN (Vorschlag)', ablage.map(p => `${p.nr} · ${p.kurz}, ${p.thema}`)]);
  const nrVon = z => Number(z.slice(0, z.indexOf(' ')));
  let laenge = kopf.length + fuss.length + 40;
  const teile = [];
  let gezeigt = 0;
  const nummern = [];
  for (const [titel, zeilen] of bloecke) {
    const drin = [];
    for (const z of zeilen) {
      if (laenge + z.length + 1 > TELEGRAM_MAX_ZEICHEN) break;
      drin.push(z); laenge += z.length + 1; gezeigt += 1; nummern.push(nrVon(z));
    }
    if (drin.length) teile.push(`${titel}\n${drin.join('\n')}`);
  }
  if (gezeigt < n) teile.push(`… und ${n - gezeigt} weitere im nächsten Bündel`);
  return { text: `${kopf}\n\n${teile.join('\n\n')}\n\n${fuss}`, nummern };
}

// --- Kurzliste (Inhaber 16.12.2026) ------------------------------------------------------------

/** So viele Punkte zeigt die Kurzliste; der Rest kommt auf „Ganze Liste“. */
export const KURZ_MAX = 5;
const WICHTIG = ['frist', 'antwort', 'verdacht'];
const istWichtig = p => !p.ablage && WICHTIG.includes(p.art);

/**
 * Kurzliste statt 24 Punkten: nur Fristen, noetige Antworten und Verdaechtiges, hoechstens KURZ_MAX.
 * Die Nummern sind die der ganzen Liste. `gezeigt` = diese Nummern; Sammelantworten gelten nur fuer sie.
 */
export function formatiereKurz(liste) {
  const punkte = liste?.punkte || [];
  if (!punkte.length) return { text: 'Posteingang kontakt@: nichts offen.', gezeigt: [] };
  const drin = punkte.filter(istWichtig).slice(0, KURZ_MAX);
  const rest = punkte.length - drin.length;
  const zeilen = drin.map(p => `${p.nr} · ${p.kurz}, ${p.thema}${p.art === 'frist' ? ' · Frist' : p.art === 'verdacht' ? ' · verdächtig' : ''}\n   → ${p.vorschlag}`);
  const fuss = [rest ? `${rest} weitere: Knopf oder „Liste“.` : null, drin.length ? 'Antwort z. B.: „2 ja, 3 nein, 5 antworte: …“' : null].filter(Boolean);
  return {
    text: [drin.length ? `Posteingang kontakt@ – ${drin.length} wichtig` : 'Posteingang kontakt@ – nichts Dringendes', ...(zeilen.length ? ['', ...zeilen] : []), '', ...fuss].join('\n'),
    gezeigt: drin.map(p => p.nr),
  };
}

/** Gibt es Wichtiges, das in der vorigen Liste noch nicht stand? Nur dann kommt um 14 Uhr eine zweite Liste. */
export function neuesWichtige(liste, vorher) {
  const alt = new Set((vorher?.punkte || []).map(p => p.thread));
  return (liste?.punkte || []).some(p => istWichtig(p) && !alt.has(p.thread));
}

/** Wurde heute (Berliner Datum) schon eine Liste gesendet oder als „nichts Neues“ abgehakt? */
export const heuteSchon = (vorher, jetzt = new Date()) => Boolean(vorher?.gesendet) && berlinZeit(new Date(vorher.gesendet)).datum === berlinZeit(jetzt).datum;

export const markiereGezeigt = (liste, nummern) => ({ ...liste, punkte: liste.punkte.map(p => ({ ...p, gezeigt: nummern.includes(p.nr) })) });

export const istListenKnopf = daten => /^pe:[0-9a-z]+:liste$/.test(String(daten || ''));
export const istListenBefehl = text => /^\s*(?:zeig(?:e)?\s+(?:mir\s+)?)?(?:die\s+)?(?:ganze\s+)?(?:liste|posteingang(?:s?liste)?)\s*[.!?]?\s*$/i.test(String(text ?? ''));

/**
 * Die ganze Liste zum Nachlesen. Mit Knopfdaten nur, wenn der Knopf zur aktuellen Liste gehoert.
 * `gezeigt()` nach dem Senden aufrufen: erst dann gelten Sammelantworten fuer alle Punkte.
 * @returns {{ text, knoepfe, gezeigt } | null}
 */
export function zeigeGanzeListe(privat, knopf = null) {
  const liste = lies(listePfad(privat), null);
  if (!liste?.punkte?.length) return null;
  if (knopf && String(knopf).split(':')[1] !== listenKennung(liste)) return null;
  const { text, nummern } = baueGanz(liste);
  return { text, knoepfe: listenKnoepfe(liste), gezeigt: () => schreib(listePfad(privat), markiereGezeigt(liste, nummern)) };
}

const ZAHLWOERTER = {
  eins: 1, erstens: 1, zweitens: 2, drittens: 3, viertens: 4, fünftens: 5, fuenftens: 5, sechstens: 6, siebtens: 7, achtens: 8, neuntens: 9, zehntens: 10, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9,
  zehn: 10, elf: 11, zwölf: 12, zwoelf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, fuenfzehn: 15, sechzehn: 16, siebzehn: 17,
  achtzehn: 18, neunzehn: 19, zwanzig: 20,
};

function aktionAus(text, jetzt = new Date()) {
  const t = text.toLowerCase().replace(/[\s.,;!?]+$/g, '').trim();
  if (!t) return null;
  if (/^(ja|jo|ok|okay|passt|gut|mach(en)?|einverstanden|vorschlag)$/.test(t)) return { aktion: 'ja' };
  if (/^(nein|nö|ne|weg|ablegen|archiv(ieren)?|erledigt|egal|löschen|loeschen|kann weg|weg damit|wegsortieren|weg sortieren|sortieren|kann weg sortiert werden|auch ablegen|auch weg)$/.test(t)) return { aktion: 'nein' };
  const sp = t.match(/^(später|spaeter|morgen|warten|liegen lassen|noch nicht)\b[\s,:-]*(.*)$/);
  if (sp) {
    const nenn = sp[2].trim();
    if (!nenn) return { aktion: 'spaeter', wiedervorlage: wiedervorlageDatum(sp[1] === 'morgen' ? 'morgen' : '', jetzt) || naechsterWerktag(jetzt) };
    const datum = wiedervorlageDatum(nenn, jetzt);
    if (datum) return { aktion: 'spaeter', wiedervorlage: datum };
  }
  if (/^(spam|betrug|phishing)$/.test(t)) return { aktion: 'spam' };
  return { aktion: 'text', text: text.replace(/^[:\-–\s]+/, '').trim().slice(0, 500) };
}

/**
 * Diktierte Antwort lesen. Zahlen als Ziffer oder Wort, Trenner beliebig. "alle ja" / "rest nein"
 * gelten fuer alle noch nicht genannten Punkte.
 * @returns {{ antworten: [{ nr, thread, aktion, text? }], unklar: string[] }}
 */
export function leseAntwort(nachricht, liste, { jetzt = new Date() } = {}) {
  const punkte = new Map((liste?.punkte || []).map(p => [p.nr, p]));
  const unklar = [];
  let s = ` ${String(nachricht || '').replace(/\s+/g, ' ')} `;
  // Zahlwoerter am Wortanfang vor einem Trenner in Ziffern umsetzen ("eins ja" -> "1 ja").
  s = s.replace(/(^|[\s,;.])(nummer |punkt )?([a-zäöü]+)(?=[\s:.,)-])/gi, (m, vor, _p, wort) => {
    const z = ZAHLWOERTER[wort.toLowerCase()];
    // Ordnungszahlen ("erstens") beginnen immer einen Punkt.
    return z ? `${vor}${z}${/tens$/i.test(wort) ? ':' : ''}` : m;
  });
  s = s.replace(/(^|[\s,;])(nummer|punkt|nr\.?) (?=\d)/gi, '$1');
  // Whisper schreibt Nummern oft als "8.0".
  s = s.replace(/(^|[\s,;.])(\d{1,2})\.0(?=[\s,.;:]|$)/g, '$1$2.');
  // Datum hinter "spaeter" ("3 spaeter am 12.12.") nicht mit einer Punktnummer verwechseln: das Datum wird durch eine Marke (datuma, datumb ...) ersetzt, sonst lesen die Nummernregeln es als Punktnummern.
  const daten = [];
  s = s.replace(/(spaeter|später|morgen|warten)\s+(?:(?:am|bis|ab|auf|erst|zum)\s+)?(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?/gi, (m, w, d, mo, j) => { daten.push(`${d}.${mo}.${j || ''}`); return `${w} datum${String.fromCharCode(96 + daten.length)}`; });
  // Sammelantwort ("rest nein", "alle anderen später") herausnehmen, bevor die Nummern gelesen werden.
  let sammelAktion = null;
  s = s.replace(/[\s,;.](alle|rest|alles andere|die anderen|alle anderen)\s+(ja|nein|später|spaeter|spam|ablegen|weg|archivieren)\b/i, (m, _w, akt) => { sammelAktion = aktionAus(akt, jetzt).aktion; return ' '; });
  // Mehrere Nummern, eine Handlung: "bei 8., 10., 12. wuerde ich es auch ablegen" -> "8 nein 10 nein 12 nein".
  s = s.replace(/(?:\bbei\s+)?((?:\d{1,2}[.,]?\s*(?:,|\bund\b|\boder\b)?\s*){2,})((?:\s*\b(?:würde|wuerde|ich|es|die|das|auch|bitte|gerne|gern|kannst|du|man|sollen|soll|kann)\b)*)\s*(ablegen|weg|nein|ja|später|spaeter|spam|behalten)\b/gi, (m, zahlen, _f, akt) => {
    const nrn = zahlen.match(/\d{1,2}/g) || [];
    if (nrn.length < 2) return m;
    const a = /behalten/i.test(akt) ? 'später' : akt;
    return ` ${nrn.map(n => `${n} ${a}`).join(' ')} `;
  });
  // "Ablegen passt" / "Ablage ok": alle Punkte im Block "Zum Ablegen", die nicht einzeln genannt werden, auf ja.
  let ablageOk = false;
  s = s.replace(/(^|[\s,;.])(?:die\s+)?(ablegen|ablage|abzulegen\w*)\s+(passt|ok|okay|ja|einverstanden|alles gut|gut)\b/i, (m, vor) => { ablageOk = true; return `${vor} `; });
  // "14 behalten" = nicht ablegen, bleibt im Posteingang.
  s = s.replace(/(\d{1,2})[.,]?\s+(behalten|bleibt|drin lassen|nicht ablegen)\b/gi, '$1 später');
  // Bereich ("alles bis 30 auch ablegen", "von 21 bis 30 nein"): gilt fuer alle nicht einzeln genannten Nummern darin.
  let bereich = null;
  s = s.replace(/[\s,;.](?:und\s+)?(?:alles|alle|die)?\s*(?:von\s+(\d{1,2})\s+)?bis\s+(\d{1,2})\s+(?:auch\s+)?(ja|nein|später|spaeter|spam|ablegen|weg|archivieren)\b/i, (m, von, bis, akt) => { bereich = { von: von ? Number(von) : null, bis: Number(bis), aktion: aktionAus(akt, jetzt).aktion }; return ' '; });
  // Eine Zahl beginnt nur dann einen neuen Punkt, wenn ein Antwortwort oder ein Doppelpunkt folgt
  // (sonst gehoert sie zum Freitext: "3 schreib, dass wir am 12. 3 Muster schicken").
  // Gesprochenes (Whisper) schreibt "… ablegen. 10. Pruefen …": Zahl mit Punkt am Satzanfang trennt immer.
  const START = /(^\s*|[.!?]\s+|[\s,;])(\d{1,2})(?:(?<=(?:^\s*|[.!?]\s+)\d{1,2})[.,)]\s+|[.)]?\s*:\s*|[.)]?\s+(?=(ja|jo|ok|okay|passt|gut|mach|machen|einverstanden|kann|nein|nö|ne|weg|ablegen|archiv\w*|erledigt|egal|löschen|später|spaeter|morgen|warten|spam|betrug|phishing|antworte\w*|schreib\w*|sag\w*|frag\w*|ruf\w*|bitte|termin\w*|angebot\w*|karte|aufgabe)\b))/gi;
  const starts = [...s.matchAll(START)].map(m => ({ nr: Number(m[2]), von: m.index + m[1].length, inhalt: m.index + m[0].length }));
  const antworten = [];
  const genannt = new Set();
  starts.forEach((st, i) => {
    const rest = s.slice(st.inhalt, i + 1 < starts.length ? starts[i + 1].von : s.length).trim().replace(/[,;]+$/, '').replace(/datum([a-z])/g, (m, c) => daten[c.charCodeAt(0) - 97] ?? m);
    const p = punkte.get(st.nr);
    if (!p) { unklar.push(`${st.nr} gibt es nicht`); return; }
    const a = aktionAus(rest, jetzt);
    if (!a) { unklar.push(`${st.nr}: keine Antwort erkannt`); return; }
    if (genannt.has(st.nr)) antworten.splice(antworten.findIndex(x => x.nr === st.nr), 1);
    genannt.add(st.nr);
    antworten.push({ nr: st.nr, thread: p.thread, ...a });
  });
  // Sammelantworten gelten nur fuer Punkte, die der Inhaber gesehen hat (Kurzliste, 16.12.2026).
  const gesehen = p => p.gezeigt !== false;
  if (ablageOk) {
    for (const p of punkte.values()) if (gesehen(p) && p.ablage && !genannt.has(p.nr)) { genannt.add(p.nr); antworten.push({ nr: p.nr, thread: p.thread, aktion: 'ja' }); }
  }
  if (bereich) {
    const von = bereich.von ?? Math.max(0, ...antworten.map(a => a.nr)) + 1;
    for (const p of punkte.values()) if (gesehen(p) && !genannt.has(p.nr) && p.nr >= von && p.nr <= bereich.bis) { genannt.add(p.nr); antworten.push({ nr: p.nr, thread: p.thread, aktion: bereich.aktion }); }
  }
  if (sammelAktion) {
    for (const p of punkte.values()) if (gesehen(p) && !genannt.has(p.nr)) antworten.push({ nr: p.nr, thread: p.thread, aktion: sammelAktion });
  }
  if (!antworten.length && !unklar.length) unklar.push('keine Nummer erkannt');
  // "spaeter" ohne genanntes Datum (auch Sammelantwort, "behalten"): Wiedervorlage am naechsten Werktag.
  for (const a of antworten) if (a.aktion === 'spaeter' && !a.wiedervorlage) a.wiedervorlage = naechsterWerktag(jetzt);
  antworten.sort((a, b) => a.nr - b.nr);
  return { antworten, unklar };
}

const KURZ = { ja: 'ja', nein: 'ablegen', spaeter: 'später', spam: 'Spam', text: 'wie gesagt' };
const datumKurz = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/** Sofort-Bestaetigung beim Diktat: eine kurze Zeile (bis 5 Punkte einzeln, sonst nach Art gezaehlt). */
export function bestaetigung({ antworten, unklar }) {
  const teile = [];
  if (antworten.length) {
    const einzeln = a => `${a.nr} ${KURZ[a.aktion]}${a.aktion === 'spaeter' && a.wiedervorlage ? ` bis ${datumKurz(a.wiedervorlage)}` : ''}`;
    const gezaehlt = Object.entries(antworten.reduce((m, a) => ({ ...m, [a.aktion]: (m[a.aktion] || 0) + 1 }), {})).map(([k, n]) => `${KURZ[k]} ${n}`);
    teile.push(`Verstanden: ${antworten.length <= 5 ? antworten.map(einzeln).join(', ') : `${antworten.length} Punkte (${gezaehlt.join(', ')})`}. Wird in der nächsten Stunde erledigt.`);
  }
  if (unklar.length) teile.push(`Nicht verstanden: ${unklar.join('; ')}. Bitte nur diese Nummern noch einmal.`);
  return teile.join('\n');
}

/** Antworten ablegen; spaetere Antwort zum selben Thread ersetzt die fruehere, solange sie offen ist. */
export function merkeAntworten(privat, antworten, { jetzt = new Date(), nachricht = null, volltext = null } = {}) {
  const datei = antwortenPfad(privat);
  const alle = lies(datei, []);
  for (const a of antworten) {
    const i = alle.findIndex(x => x.thread === a.thread && !x.erledigt);
    const eintrag = { ...a, eingang: jetzt.toISOString(), nachricht, ...(volltext ? { volltext: String(volltext).slice(0, 3000) } : {}) };
    if (i >= 0) alle[i] = eintrag; else alle.push(eintrag);
  }
  schreib(datei, alle.slice(-500));
}

/** Nach so vielen Fehlversuchen versucht der Lauf einen Punkt nicht mehr (08.12.2026: sonst stuendlich dieselbe Meldung). */
export const MAX_VERSUCHE = 3;

export const offeneAntworten = privat => lies(antwortenPfad(privat), []).filter(a => !a.erledigt && !a.aufgegeben);

/**
 * Ergebnisse der KI eintragen. @param ergebnisse [{ thread, ok: boolean, ergebnis: string }]
 * @returns Text fuer Telegram
 */
export function trageErledigtEin(privat, ergebnisse, { jetzt = new Date() } = {}) {
  const datei = antwortenPfad(privat);
  const alle = lies(datei, []);
  let gut = 0;
  let entwuerfe = 0;
  const probleme = [];
  for (const e of ergebnisse) {
    const a = alle.find(x => x.thread === e.thread && !x.erledigt && !x.aufgegeben);
    if (!a) continue;
    const ergebnis = bereinige(e.ergebnis, 80) || (e.ok ? 'erledigt' : 'nicht möglich');
    if (e.ok) { a.erledigt = jetzt.toISOString(); a.ergebnis = ergebnis; gut += 1; if (/entwurf/i.test(ergebnis)) entwuerfe += 1; }
    else {
      // Ein Problem nur beim ersten Mal melden; nach MAX_VERSUCHE bleibt die Mail beim Inhaber.
      const neu = !a.fehler;
      a.fehler = ergebnis;
      a.versuche = (a.versuche || 1) + (neu ? 0 : 1);
      if (a.versuche >= MAX_VERSUCHE) a.aufgegeben = jetzt.toISOString();
      if (neu) probleme.push(`${a.nr} ✗ ${ergebnis}`);
    }
  }
  schreib(datei, alle);
  if (!gut && !probleme.length) return '';
  // Eine Zusammenfassung statt einer Zeile je Punkt (06.12.2026): Einzelheiten nur bei Problemen.
  const kopf = `Posteingang: ${gut} erledigt${entwuerfe ? ` (${entwuerfe} Entwürfe liegen bereit)` : ''}, ${probleme.length} Problem${probleme.length === 1 ? '' : 'e'}`;
  return probleme.length ? `${kopf}:\n${probleme.join('\n')}` : kopf;
}

/**
 * Knoepfe unter der Liste (Inhaber 07.12.2026): ein Tippen statt Diktat. callback_data traegt die
 * Kennung der Liste, damit ein alter Knopf nie auf eine neuere Liste wirkt (Telegram: hoechstens 64 Byte).
 */
export const KNOPF_TEXT = { ablage: 'Ablegen passt', alle: 'alle ja', spaeter: 'alle später' };
export const listenKennung = liste => Number(new Date(liste?.erstellt || 0)).toString(36);

export function listenKnoepfe(liste) {
  const punkte = liste?.punkte || [];
  if (!punkte.length) return null;
  const id = listenKennung(liste);
  const reihe = [];
  if (punkte.some(p => p.ablage)) reihe.push({ text: '✓ Ablegen passt', callback_data: `pe:${id}:ablage` });
  reihe.push({ text: '✓ Alle Vorschläge', callback_data: `pe:${id}:alle` });
  return [reihe, [{ text: 'Später', callback_data: `pe:${id}:spaeter` }]];
}

/** Unter der Kurzliste: ganze Liste zeigen oder die gezeigten Punkte auf spaeter legen. */
export function kurzKnoepfe(liste, gezeigt) {
  const n = liste?.punkte?.length || 0;
  if (!n) return null;
  const id = listenKennung(liste);
  const reihe = [];
  if (n > gezeigt.length) reihe.push({ text: 'Ganze Liste', callback_data: `pe:${id}:liste` });
  if (gezeigt.length) reihe.push({ text: 'Später', callback_data: `pe:${id}:spaeter` });
  return reihe.length ? [reihe] : null;
}

/** Knopfdruck lesen. @returns {{ antworten, unklar } | { veraltet: true } | null} */
export function leseKnopf(daten, liste) {
  const m = /^pe:([0-9a-z]+):(ablage|alle|spaeter)$/.exec(String(daten || ''));
  if (!m) return null;
  if (!liste?.punkte?.length || m[1] !== listenKennung(liste)) return { veraltet: true };
  return leseAntwort(KNOPF_TEXT[m[2]], liste);
}
