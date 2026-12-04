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
import { sekretaerDir, TELEGRAM_MAX_ZEICHEN } from './sekretaer.mjs';

export const BUENDEL_STUNDEN = [7, 13];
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

export function baueListe(eintraege, { jetzt = new Date() } = {}) {
  if (!Array.isArray(eintraege)) throw new Error('Eintraege muessen eine Liste sein');
  const gesehen = new Set();
  const punkte = [];
  for (const e of eintraege) {
    const thread = String(e?.thread || '').trim();
    if (!/^[\w-]{6,}$/.test(thread)) throw new Error(`Ungueltige Thread-Kennung: ${thread.slice(0, 30)}`);
    if (gesehen.has(thread)) continue;
    gesehen.add(thread);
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
  return { erstellt: jetzt.toISOString(), punkte: sortiert };
}

/** Beginn des aktuellen Buendels (7 oder 13 Uhr, Ortszeit) oder null vor 7 Uhr. */
export function buendelBeginn(jetzt = new Date()) {
  const h = [...BUENDEL_STUNDEN].reverse().find(s => jetzt.getHours() >= s);
  if (h === undefined) return null;
  const d = new Date(jetzt);
  d.setHours(h, 0, 0, 0);
  return d;
}

/** Senden, wenn in diesem Buendel noch keine Liste rausging. */
export function sollSenden({ vorher, jetzt = new Date(), erzwingen = false }) {
  if (erzwingen) return true;
  const beginn = buendelBeginn(jetzt);
  if (!beginn) return false;
  const zuletzt = vorher?.gesendet ? new Date(vorher.gesendet) : null;
  return !zuletzt || zuletzt < beginn;
}

export function formatiereListe(liste) {
  const n = liste.punkte.length;
  if (!n) return 'Posteingang kontakt@: nichts offen.';
  const bearbeiten = liste.punkte.filter(p => !p.ablage);
  const ablage = liste.punkte.filter(p => p.ablage);
  const kopf = `Posteingang kontakt@ – ${bearbeiten.length} zum Bearbeiten, ${ablage.length} zum Ablegen`;
  const fuss = 'Antwort z. B.: „Ablegen passt. 2 ja, 3 nein, 5 antworte: …, 14 behalten“ (ja = Vorschlag umsetzen)';
  const bloecke = [];
  if (bearbeiten.length) bloecke.push(['ZUM BEARBEITEN', bearbeiten.map(p => `${p.nr} · ${p.kurz}, ${p.thema} · ${ARTEN[p.art]}\n   → ${p.vorschlag}`)]);
  if (ablage.length) bloecke.push(['ZUM ABLEGEN (Vorschlag)', ablage.map(p => `${p.nr} · ${p.kurz}, ${p.thema}`)]);
  let laenge = kopf.length + fuss.length + 40;
  const teile = [];
  let gezeigt = 0;
  for (const [titel, zeilen] of bloecke) {
    const drin = [];
    for (const z of zeilen) {
      if (laenge + z.length + 1 > TELEGRAM_MAX_ZEICHEN) break;
      drin.push(z); laenge += z.length + 1; gezeigt += 1;
    }
    if (drin.length) teile.push(`${titel}\n${drin.join('\n')}`);
  }
  if (gezeigt < n) teile.push(`… und ${n - gezeigt} weitere im nächsten Bündel`);
  return `${kopf}\n\n${teile.join('\n\n')}\n\n${fuss}`;
}

const ZAHLWOERTER = {
  eins: 1, erstens: 1, zweitens: 2, drittens: 3, viertens: 4, fünftens: 5, fuenftens: 5, sechstens: 6, siebtens: 7, achtens: 8, neuntens: 9, zehntens: 10, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9,
  zehn: 10, elf: 11, zwölf: 12, zwoelf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, fuenfzehn: 15, sechzehn: 16, siebzehn: 17,
  achtzehn: 18, neunzehn: 19, zwanzig: 20,
};

function aktionAus(text) {
  const t = text.toLowerCase().replace(/[\s.,;!?]+$/g, '').trim();
  if (!t) return null;
  if (/^(ja|jo|ok|okay|passt|gut|mach(en)?|einverstanden|vorschlag)$/.test(t)) return { aktion: 'ja' };
  if (/^(nein|nö|ne|weg|ablegen|archiv(ieren)?|erledigt|egal|löschen|loeschen|kann weg|weg damit|wegsortieren|weg sortieren|sortieren|kann weg sortiert werden|auch ablegen|auch weg)$/.test(t)) return { aktion: 'nein' };
  if (/^(später|spaeter|morgen|warten|liegen lassen|noch nicht)$/.test(t)) return { aktion: 'spaeter' };
  if (/^(spam|betrug|phishing)$/.test(t)) return { aktion: 'spam' };
  return { aktion: 'text', text: text.replace(/^[:\-–\s]+/, '').trim().slice(0, 500) };
}

/**
 * Diktierte Antwort lesen. Zahlen als Ziffer oder Wort, Trenner beliebig. "alle ja" / "rest nein"
 * gelten fuer alle noch nicht genannten Punkte.
 * @returns {{ antworten: [{ nr, thread, aktion, text? }], unklar: string[] }}
 */
export function leseAntwort(nachricht, liste) {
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
  // Sammelantwort ("rest nein", "alle anderen später") herausnehmen, bevor die Nummern gelesen werden.
  let sammelAktion = null;
  s = s.replace(/[\s,;.](alle|rest|alles andere|die anderen|alle anderen)\s+(ja|nein|später|spaeter|spam|ablegen|weg|archivieren)\b/i, (m, _w, akt) => { sammelAktion = aktionAus(akt).aktion; return ' '; });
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
  s = s.replace(/[\s,;.](?:und\s+)?(?:alles|alle|die)?\s*(?:von\s+(\d{1,2})\s+)?bis\s+(\d{1,2})\s+(?:auch\s+)?(ja|nein|später|spaeter|spam|ablegen|weg|archivieren)\b/i, (m, von, bis, akt) => { bereich = { von: von ? Number(von) : null, bis: Number(bis), aktion: aktionAus(akt).aktion }; return ' '; });
  // Eine Zahl beginnt nur dann einen neuen Punkt, wenn ein Antwortwort oder ein Doppelpunkt folgt
  // (sonst gehoert sie zum Freitext: "3 schreib, dass wir am 12. 3 Muster schicken").
  // Gesprochenes (Whisper) schreibt "… ablegen. 10. Pruefen …": Zahl mit Punkt am Satzanfang trennt immer.
  const START = /(^\s*|[.!?]\s+|[\s,;])(\d{1,2})(?:(?<=(?:^\s*|[.!?]\s+)\d{1,2})[.,)]\s+|[.)]?\s*:\s*|[.)]?\s+(?=(ja|jo|ok|okay|passt|gut|mach|machen|einverstanden|kann|nein|nö|ne|weg|ablegen|archiv\w*|erledigt|egal|löschen|später|spaeter|morgen|warten|spam|betrug|phishing|antworte\w*|schreib\w*|sag\w*|frag\w*|ruf\w*|bitte|termin\w*|angebot\w*|karte|aufgabe)\b))/gi;
  const starts = [...s.matchAll(START)].map(m => ({ nr: Number(m[2]), von: m.index + m[1].length, inhalt: m.index + m[0].length }));
  const antworten = [];
  const genannt = new Set();
  starts.forEach((st, i) => {
    const rest = s.slice(st.inhalt, i + 1 < starts.length ? starts[i + 1].von : s.length).trim().replace(/[,;]+$/, '');
    const p = punkte.get(st.nr);
    if (!p) { unklar.push(`${st.nr} gibt es nicht`); return; }
    const a = aktionAus(rest);
    if (!a) { unklar.push(`${st.nr}: keine Antwort erkannt`); return; }
    if (genannt.has(st.nr)) antworten.splice(antworten.findIndex(x => x.nr === st.nr), 1);
    genannt.add(st.nr);
    antworten.push({ nr: st.nr, thread: p.thread, ...a });
  });
  if (ablageOk) {
    for (const p of punkte.values()) if (p.ablage && !genannt.has(p.nr)) { genannt.add(p.nr); antworten.push({ nr: p.nr, thread: p.thread, aktion: 'ja' }); }
  }
  if (bereich) {
    const von = bereich.von ?? Math.max(0, ...antworten.map(a => a.nr)) + 1;
    for (const p of punkte.values()) if (!genannt.has(p.nr) && p.nr >= von && p.nr <= bereich.bis) { genannt.add(p.nr); antworten.push({ nr: p.nr, thread: p.thread, aktion: bereich.aktion }); }
  }
  if (sammelAktion) {
    for (const p of punkte.values()) if (!genannt.has(p.nr)) antworten.push({ nr: p.nr, thread: p.thread, aktion: sammelAktion });
  }
  if (!antworten.length && !unklar.length) unklar.push('keine Nummer erkannt');
  antworten.sort((a, b) => a.nr - b.nr);
  return { antworten, unklar };
}

const KURZ = { ja: 'ja', nein: 'ablegen', spaeter: 'später', spam: 'Spam', text: 'wie gesagt' };

export function bestaetigung({ antworten, unklar }) {
  const teile = [];
  if (antworten.length) teile.push(`Verstanden: ${antworten.map(a => `${a.nr} ${KURZ[a.aktion]}`).join(', ')}. Erledige ich in der nächsten Stunde.`);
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

export const offeneAntworten = privat => lies(antwortenPfad(privat), []).filter(a => !a.erledigt);

/**
 * Ergebnisse der KI eintragen. @param ergebnisse [{ thread, ok: boolean, ergebnis: string }]
 * @returns Text fuer Telegram
 */
export function trageErledigtEin(privat, ergebnisse, { jetzt = new Date() } = {}) {
  const datei = antwortenPfad(privat);
  const alle = lies(datei, []);
  const zeilen = [];
  for (const e of ergebnisse) {
    const a = alle.find(x => x.thread === e.thread && !x.erledigt);
    if (!a) continue;
    const ergebnis = bereinige(e.ergebnis, 80) || (e.ok ? 'erledigt' : 'nicht möglich');
    if (e.ok) { a.erledigt = jetzt.toISOString(); a.ergebnis = ergebnis; }
    else a.fehler = ergebnis;
    zeilen.push(`${a.nr} ${e.ok ? '✓' : '✗'} ${ergebnis}`);
  }
  schreib(datei, alle);
  return zeilen.length ? `Posteingang erledigt:\n${zeilen.join('\n')}` : '';
}
