/**
 * Sammeldatei erst nach Freigabe (Benutzer 04.12.2026).
 *
 * Ablauf (LaunchAgent net.teppich-paradies.sammeldatei, stuendlich, `zahlung-sammeldatei.mjs --auto`):
 *   1. Ab Freitag 10 Uhr (Berlin; an Feiertagen siehe ERSATZ_LAUFTAGE) entsteht je Woche EIN Entwurf in zahlungen/entwurf.json - ohne Datei, ohne Vormerkung.
 *   2. Ist die letzte Buchung im Kontoauszug aelter als AUSZUG_ANFRAGE_TAGE, steht der Entwurf auf
 *      "auszug-fehlt": Karte im Control Center plus Telegram mit der Bitte um einen Commerzbank-CSV-Export.
 *      Jede Stunde wird erneut geprueft; liegt ein frischer Export in Downloads oder kam er per Telegram
 *      (operations/lib/auszug-telegram.mjs), geht es weiter. Fehlt er weiter, erinnert Telegram einmal am Tag
 *      (9 bis 19 Uhr, Feld erinnertAm im Entwurf; Benutzer 04.12.2026).
 *   3. Sonst "wartet-freigabe": Karte "Sammelueberweisung freigeben" in der Freigabe-Liste (nur Inhaber).
 *   4. Haken "erledigt" = Freigabe: erst dann entstehen Datei, Vormerkung, Druckliste und die Mail an verkauf@.
 *      Weicht die Auswahl inzwischen vom Entwurf ab, entsteht ein neuer Entwurf statt einer Datei.
 *      Haken "nicht noetig" = diese Woche keine Datei.
 *   5. Freigabe per Wort (Benutzer 11.12.2026): Schreibt der Inhaber „freigeben“ (Telegram-Bot) oder sagt er es einer KI
 *      (`npm run -s zahlung:freigeben -- --von <name>`), gilt das wie der Haken "erledigt" - aber nur fuer den Entwurf,
 *      der gerade auf Freigabe wartet. Abgelegt als zahlungen/freigabe-<id>.json (exklusiv angelegt, freigaben.json
 *      bleibt beim Control Center); danach wird der Dienst sofort angestossen.
 * Telegram nennt nur Zahlen (Sekretaer-Regel 02.12.2026), die Namen stehen nur im Control Center und in der Mail.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** Aelter als so viele Tage: erst nach einem neuen Kontoauszug fragen (Benutzer 04.12.2026). */
export const AUSZUG_ANFRAGE_TAGE = 3;
export const STAND = Object.freeze(['auszug-fehlt', 'wartet-freigabe', 'versendet', 'mail-fehlt', 'verworfen']);

export const entwurfPfad = privat => path.join(privat, 'zahlungen', 'entwurf.json');

export function liesEntwurf(privat) {
  const datei = entwurfPfad(privat);
  if (!fs.existsSync(datei)) return null;
  return JSON.parse(fs.readFileSync(datei, 'utf8'));
}

export function schreibeEntwurf(privat, entwurf) {
  const datei = entwurfPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(entwurf, null, 1)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const TAG_MS = 86_400_000;
const tagAddieren = (tag, n) => new Date(Date.parse(`${tag}T12:00:00Z`) + n * TAG_MS).toISOString().slice(0, 10);

/** Datum, Wochentag (0 = Sonntag) und Stunde in Berlin. */
export function berlin(jetzt = new Date()) {
  const teile = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(jetzt).map(t => [t.type, t.value]));
  const tag = `${teile.year}-${teile.month}-${teile.day}`;
  return { tag, wochentag: new Date(`${tag}T12:00:00Z`).getUTCDay(), stunde: Number(teile.hour) };
}

/**
 * Lauftag ist der Freitag. Faellt er auf einen Feiertag, steht hier der Ersatztag; zwei Freitage duerfen
 * denselben haben (Benutzer 22.12.2026: statt 25.12. und 01.01. ein Lauf am Mittwoch, 30.12.).
 */
export const ERSATZ_LAUFTAGE = Object.freeze({ '2026-12-25': '2026-12-30', '2027-01-01': '2026-12-30' });

export function istLauftag(tag) {
  if (Object.values(ERSATZ_LAUFTAGE).includes(tag)) return true;
  return new Date(`${tag}T12:00:00Z`).getUTCDay() === 5 && !ERSATZ_LAUFTAGE[tag];
}

/** Kennung der Lauf-Woche: der Lauftag, ab dem sie gilt (10 Uhr bis 9:59 am naechsten Lauftag). */
export function laufWoche(jetzt = new Date()) {
  const { tag, stunde } = berlin(jetzt);
  let t = stunde < 10 ? tagAddieren(tag, -1) : tag;
  while (!istLauftag(t)) t = tagAddieren(t, -1);
  return t;
}

/** Auszug zu alt? `bis` = letzte Buchung (JJJJ-MM-TT) oder null. */
export function auszugZuAlt(bis, heute, tage = AUSZUG_ANFRAGE_TAGE) {
  return !bis || bis < tagAddieren(heute, -tage);
}

const cent = b => Math.round(Number(b) * 100);
/** Fingerabdruck einer Auswahl: gleiche Rechnungen, gleiche Betraege. */
export function auswahlSchluessel(zeilen) {
  return zeilen.filter(z => z.status === 'zahlen').map(z => `${z.schluessel}|${z.nummer}|${cent(z.zahlbetrag)}`).sort();
}

export const euro = b => `${(cent(b) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const deDatum = t => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t.slice(8)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : (t || '–'));

/** Kurzform fuer die Karte im Control Center (dort duerfen Namen stehen). */
export function kartenText(zeilen) {
  const zahlen = zeilen.filter(z => z.status === 'zahlen');
  return zahlen.map(z => `${z.lieferant} ${z.nummer || '?'} ${euro(z.zahlbetrag)}`).join(' · ');
}

/** Neuer Entwurf aus einem Probelauf. */
export function entwurfAus({ woche, ergebnis, zeilen, jetzt = new Date(), auszugFehlt }) {
  const schluessel = auswahlSchluessel(zeilen);
  return {
    id: `${woche}-${crypto.createHash('sha256').update(schluessel.join('\n')).digest('hex').slice(0, 8)}`,
    woche,
    stand: auszugFehlt ? 'auszug-fehlt' : 'wartet-freigabe',
    erstelltAm: jetzt.toISOString(),
    geprueftAm: jetzt.toISOString(),
    auszugBis: ergebnis.auszugBis || null,
    zahlungen: ergebnis.zahlungen,
    summe: ergebnis.summe,
    vonHand: (ergebnis.status?.unklar || 0),
    schluessel,
    karte: kartenText(zeilen),
  };
}

const html = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Druckliste A4 (Benutzer 04.12.2026): oben die Rechnungen in der Datei, unten was von Hand zu zahlen ist,
 * je Zeile ein Kaestchen zum Abhaken.
 */
export function drucklisteHtml({ zeilen, lauf, datei, summe }) {
  const inDatei = zeilen.filter(z => z.status === 'zahlen');
  const vonHand = zeilen.filter(z => z.status === 'unklar');
  const kasten = '<td class="k">☐</td>';
  const zeileDatei = z => `<tr>${kasten}<td>${html(z.lieferant)}</td><td>${html(z.nummer || '?')}</td><td>${deDatum(z.datum)}</td><td class="r">${euro(z.zahlbetrag)}</td><td>${z.skonto && z.zahlbetrag < z.brutto ? `bis ${deDatum(z.skonto.bis)}` : '–'}</td></tr>`;
  const zeileHand = z => `<tr>${kasten}<td>${html(z.lieferant)}</td><td>${html(z.nummer || '?')}</td><td>${deDatum(z.datum)}</td><td class="r">${z.brutto != null ? euro(z.brutto) : '?'}</td><td>${html(z.grund)}</td></tr>`;
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Sammelüberweisung ${html(lauf)}</title><style>
@page { size: A4; margin: 15mm; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 10pt; color: #000; }
h1 { font-size: 15pt; margin: 0 0 2mm; } h2 { font-size: 12pt; margin: 7mm 0 2mm; }
p { margin: 0 0 2mm; } table { width: 100%; border-collapse: collapse; }
th, td { border-bottom: 0.4pt solid #888; padding: 1.6mm 1.5mm; text-align: left; vertical-align: top; }
th { font-size: 9pt; } .r { text-align: right; white-space: nowrap; } .k { width: 6mm; font-size: 13pt; }
tr { break-inside: avoid; } .summe td { font-weight: bold; border-bottom: none; }
.fuss { margin-top: 8mm; font-size: 9pt; }
</style></head><body>
<h1>Sammelüberweisung vom ${deDatum(lauf)}</h1>
<p>Datei: ${html(datei || '–')}</p>
<h2>In der Sammeldatei (${inDatei.length})</h2>
<table><thead><tr><th></th><th>Lieferant</th><th>Rechnung</th><th>Datum</th><th class="r">Betrag</th><th>Skonto</th></tr></thead><tbody>
${inDatei.map(zeileDatei).join('\n') || '<tr><td></td><td colspan="5">keine</td></tr>'}
<tr class="summe"><td></td><td colspan="3">Summe</td><td class="r">${euro(summe)}</td><td></td></tr>
</tbody></table>
<h2>Nicht in der Datei – von Hand prüfen (${vonHand.length})</h2>
<table><thead><tr><th></th><th>Lieferant</th><th>Rechnung</th><th>Datum</th><th class="r">Betrag</th><th>Grund</th></tr></thead><tbody>
${vonHand.map(zeileHand).join('\n') || '<tr><td></td><td colspan="5">keine</td></tr>'}
</tbody></table>
<p class="fuss">Hochgeladen am: ____________ &nbsp;&nbsp; Freigegeben von: ____________________</p>
</body></html>
`;
}

/** Ablage der Freigabe per Wort, je Entwurf eine Datei. */
export const wortFreigabePfad = (privat, id) => path.join(privat, 'zahlungen', `freigabe-${String(id).replace(/[^\w-]/g, '_')}.json`);

/** Liegt fuer diesen Entwurf eine Freigabe per Wort vor? */
export function wortFreigabe(privat, id) {
  try { return JSON.parse(fs.readFileSync(wortFreigabePfad(privat, id), 'utf8')); } catch { return null; }
}

const WORT_ZAHLUNG = '(?:die |der )?(?:sammel(?:ue|ü)berweisung(?:en)?|sammeldatei|zahlung(?:en)?|(?:ue|ü)berweisung(?:en)?)';
const FREIGABE_SAETZE = [
  new RegExp(`^(?:ja,? )?(?:bitte )?(${WORT_ZAHLUNG} )?(?:freigeben|freigegeben)(?: bitte)?$`),
  new RegExp(`^(?:ja,? )?(?:bitte )?gib (${WORT_ZAHLUNG}) frei(?: bitte)?$`),
];

/**
 * „freigeben“, „Sammelüberweisung freigeben“, „gib die Sammelüberweisung frei“ … Eine Frage oder ein Satz mit anderem
 * Gegenstand (M3, #1285, Fluffy) ist nie eine Freigabe. `ausdruecklich`: der Satz nennt die Zahlung selbst - nur dann
 * antwortet der Bot auch, wenn gerade nichts wartet; ein blosses „freigeben“ gilt nur bei wartendem Entwurf.
 * @returns {{ausdruecklich: boolean} | null}
 */
export function erkenneZahlungFreigabe(text) {
  const t = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  if (!t || t.length > 60 || t.includes('?')) return null;
  for (const re of FREIGABE_SAETZE) {
    const m = t.match(re);
    if (m) return { ausdruecklich: Boolean(m[1]) };
  }
  return null;
}

/** Dienst sofort laufen lassen statt bis zur naechsten vollen Stunde zu warten (nur macOS, Fehler egal). */
export function dienstAnstossen() {
  try {
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    if (uid === null) return false;
    const r = spawnSync('launchctl', ['kickstart', `gui/${uid}/net.teppich-paradies.sammeldatei`], { timeout: 10_000 });
    return r.status === 0;
  } catch { return false; }
}

/**
 * Freigabe per Wort fuer den wartenden Entwurf. `id`: nur diesen Entwurf (KI hat ihn dem Inhaber gezeigt).
 * Antworttext nennt nur Zahlen (Telegram-Regel). Schreibt nie freigaben.json und nie den Entwurf.
 * @returns {{ok: boolean, text: string, id?: string, neu?: boolean}}
 */
export function zahlungFreigeben(privat, { von = 'unbekannt', herkunft = null, id = null, jetzt = new Date(), anstossen = dienstAnstossen, nachrichtAm = null, bezug = null } = {}) {
  const e = liesEntwurf(privat);
  if (!e || ['versendet', 'verworfen', 'mail-fehlt'].includes(e.stand)) return { ok: false, text: 'Keine Sammelüberweisung wartet auf Freigabe.' };
  if (e.stand === 'auszug-fehlt') return { ok: false, text: `Noch nicht freigebbar: ${e.auszugHinweis || 'Kontoauszug fehlt'} (letzte Buchung ${e.auszugBis || 'unbekannt'}).${e.auszugHinweis ? '' : ' Bitte Commerzbank-Umsätze als CSV senden.'}` };
  if (e.stand !== 'wartet-freigabe' || !(e.zahlungen > 0)) return { ok: false, text: 'Keine Sammelüberweisung wartet auf Freigabe.' };
  const geaendert = { ok: false, text: 'Der Entwurf hat sich inzwischen geändert – bitte den aktuellen ansehen und erneut freigeben.' };
  if (id && id !== e.id) return geaendert;
  // Telegram (Codex #2979): eine Nachricht von vor dem Entwurf oder die Antwort auf eine alte Ankuendigung gilt nicht.
  if (nachrichtAm && Date.parse(e.erstelltAm) > nachrichtAm.getTime()) return geaendert;
  // Antwort auf eine Ankuendigung: gilt nur mit der vollen Kennung [Z-<Entwurfs-ID>] genau dieses Entwurfs.
  // Ankuendigungen ohne Kennung (vor dem 11.12.2026) gelten nie - dann ein frisches „freigeben“ ohne Antwortbezug.
  if (/wartet auf Freigabe/.test(String(bezug || ''))) {
    const kennung = String(bezug).match(/\[Z-([\w-]+)\]/);
    if (!kennung || kennung[1] !== String(e.id)) return geaendert;
  }
  const zahlen = `${e.zahlungen} Zahlungen, ${euro(e.summe)}`;
  const datei = wortFreigabePfad(privat, e.id);
  let neu = true;
  try {
    fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
    fs.writeFileSync(datei, `${JSON.stringify({ id: e.id, von: String(von).slice(0, 80), herkunft, am: jetzt.toISOString() }, null, 1)}\n`, { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    neu = false;
  }
  anstossen();
  return {
    ok: true, id: e.id, neu,
    text: neu
      ? `Sammelüberweisung freigegeben: ${zahlen}. Datei und Druckliste gehen in wenigen Minuten an verkauf@.`
      : `Sammelüberweisung ist schon freigegeben (${zahlen}). Datei und Druckliste kommen an verkauf@.`,
  };
}
