/**
 * Sekretaer-Bericht v1 (Inhaber 2026-12-02): meldet den Betriebsstand ohne KI, damit der Inhaber
 * nichts selbst nachsehen muss. Nur lesen und melden: kein Mailversand, keine Bestellung, keine
 * Aenderung an Shopify, Lexware oder Gmail. Die Musterautomatik wird nur gelesen, nie angefasst.
 *
 * Hier stehen Sammeln, Bewerten, Formatieren, Entscheiden und der Versand getrennt voneinander;
 * der Lauf steht in operations/scripts/sekretaer.mjs. Alle Zugriffe nach aussen sind ueber
 * `deps` austauschbar (Tests laufen ohne Netz und ohne Dateien im Home).
 *
 * Datensparsamkeit: Der Text enthaelt nur Vorgangsnummern (#1066), Dienst- und Zugangsnamen,
 * feste Handgriffe und Zahlen - nie Namen, Adressen, Mailtexte oder freie Meldungstexte aus
 * Statusdateien. Der Telegram-Token kommt nie in Ausgaben oder Fehlermeldungen.
 */

import fs from 'node:fs';
import path from 'node:path';
import { berlinZeit, imFenster, routinenStand } from './routinen.mjs';
import { leseStatus as leseZugaenge, statusPfad as zugaengePfad } from './zugaenge.mjs';
import { musterAutomatikDaten } from './muster-bestellautomatik.mjs';
import { bewerteMuster, bewerteCodex, letzteCodexLimits } from './ki-stand.mjs';
import { leseBestellExport, echteBestellungen, einkaufOffenErgebnis, istBezahlt } from './einkauf-offen.mjs';
import { offeneFreigaben, ausschreibungFristen } from './freigabe-liste.mjs';
import { leseVermerkStand } from './belegvermerke.mjs';

export { leseBestellExport };

export const TAGESBERICHT_AB_STUNDE = 8;
/** Zweites Buendel des Tages: nur wenn es seit dem Tagesbericht Neues gibt. */
export const ZWEITES_BUENDEL_AB_STUNDE = 14;
/** Ausschreibungsfristen, die sofort gemeldet werden (Tage bis zur Frist). */
export const FRIST_DRINGEND_TAGE = 3;
export const TELEGRAM_MAX_ZEICHEN = 4000;
export const TELEGRAM_ZEITLIMIT_MS = 20_000;
export const MAX_ZEILEN = 15;
const MAX_NUMMERN = 8;
/** Dienste, die der Bericht an anderer Stelle selbst bewertet oder die er nicht von aussen melden kann. */
const DIENSTE_UEBERSPRINGEN = new Set(['codex-stand', 'muster-versand', 'sekretaer']);

export const sekretaerDir = privat => path.join(privat, 'sekretaer');
export const telegramPfad = privat => path.join(sekretaerDir(privat), 'telegram.json');
export const zuletztPfad = privat => path.join(sekretaerDir(privat), 'zuletzt.json');
export const berichtPfad = (privat, datum) => path.join(sekretaerDir(privat), `bericht-${datum}.md`);

// --- Sammeln ----------------------------------------------------------------

/**
 * Jede Quelle einzeln: faellt eine aus, wird sie als `fehler` gemeldet und die uebrigen laufen weiter.
 * @returns {{ zugaenge, dienste, muster, codex, bestellungen, freigaben }} je Quelle { daten } oder { fehler }
 */
export function sammle({ privat, jetzt = new Date(), codexDir = null }, deps = {}) {
  const probiere = (fn) => { try { return { daten: fn() }; } catch (e) { return { fehler: String(e?.message || e).slice(0, 120) }; } };
  return {
    zugaenge: probiere(() => (deps.zugaenge || (() => leseZugaenge(zugaengePfad(privat))))()),
    dienste: probiere(() => (deps.dienste || (() => routinenStand(privat, { jetzt })))()),
    muster: probiere(() => (deps.muster || (() => musterAutomatikDaten(privat)))()),
    codex: probiere(() => (deps.codex || (() => letzteCodexLimits(codexDir, jetzt)))()),
    bestellungen: probiere(() => (deps.bestellungen || (() => leseBestellExport(privat)))()),
    freigaben: probiere(() => (deps.freigaben || (() => offeneFreigaben(privat, jetzt)))()),
    ausschreibungen: probiere(() => (deps.ausschreibungen || (() => ausschreibungFristen(privat, jetzt, FRIST_DRINGEND_TAGE)))()),
    // Belegvermerke des Postfach-Dienstes (operations/lib/belegvermerke.mjs): nur Zahlen.
    belegvermerke: probiere(() => (deps.belegvermerke || (() => leseVermerkStand(privat)))()),
  };
}

// --- Bewerten ---------------------------------------------------------------

const MUSTER_TEXT = {
  aus: 'Musterautomatik ist aus',
  hinweis: 'Musterautomatik meldet einen Hinweis (im Control Center lesen)',
};

/** Bestellungen: neue bezahlte seit `seit` und Bestellungen mit offenem/ungeklaertem Einkauf. */
export function bewerteBestellungen(export_, { jetzt = new Date(), seit }) {
  // Dieselbe Ermittlung wie in der Freigabe-Liste (einkauf-offen.mjs): keine zweite Logik.
  const echt = echteBestellungen(export_, { jetzt });
  const zeit = Date.parse(seit);
  const neu = echt
    .filter(x => istBezahlt(x) && Date.parse(x.datum) > zeit)
    .sort((p, q) => Date.parse(p.datum) - Date.parse(q.datum))
    .map(x => x.name);
  const ergebnis = einkaufOffenErgebnis(echt);
  const einkaufOffen = ergebnis.bestellungen.map(x => x.name);
  // Der Hinweis steht nur im Rueckgabewert, wenn der Export keinen Zahlstatus kennt (alter Export).
  return { neu, einkaufOffen, ...(ergebnis.hinweis ? { einkaufHinweis: ergebnis.hinweis } : {}) };
}

const nummern = liste => {
  const zeigen = liste.slice(0, MAX_NUMMERN).join(', ');
  return liste.length > MAX_NUMMERN ? `${zeigen} und ${liste.length - MAX_NUMMERN} weitere` : zeigen;
};

/**
 * Befunde = Dinge, die der Inhaber wissen muss; jeder hat einen stabilen `key`, an dem "neu" erkannt wird,
 * und `dringend`: nur dringende neue Befunde gehen sofort raus (Stoerungen, Anmeldung noetig, Fristen in
 * wenigen Tagen), alles andere wartet auf das naechste Buendel (Tagesbericht, zweites Buendel ab 14 Uhr).
 * `neueBestellungen` sind bezahlte Bestellungen seit dem letzten Bericht: Info, kein Befund.
 */
export function bewerte(sammlung, { jetzt = new Date(), zuletzt = null } = {}) {
  const befunde = [];
  const quelleFehlt = (name, dringend = true) => befunde.push({ key: `quelle:${name}`, text: `${name}: nicht lesbar`, dringend });

  const z = sammlung.zugaenge;
  if (z.fehler) quelleFehlt('Zugänge');
  else for (const e of Object.values(z.daten?.zugaenge || {})) {
    if (e?.zustand === 'rot') befunde.push({ key: `zugang:${e.id}`, text: `Anmeldung nötig: ${e.name}. ${e.handgriff || ''}`.trim(), dringend: true });
  }

  const d = sammlung.dienste;
  if (d.fehler) quelleFehlt('Dienste');
  else for (const r of d.daten || []) {
    if (DIENSTE_UEBERSPRINGEN.has(r.id)) continue;
    const art = /^[a-z0-9-]{1,30}$/.test(r.art || '') ? ` (${r.art})` : '';
    if (r.ok === false) befunde.push({ key: `dienst:${r.id}:${r.art || ''}`, text: `Dienst gestört: ${r.titel}${art}`, dringend: true });
    else if (r.stumm) {
      const std = r.stummSeit ? Math.max(1, Math.round((jetzt.getTime() - Date.parse(r.stummSeit)) / 3_600_000)) : null;
      befunde.push({ key: `stumm:${r.id}`, text: `Dienst stumm: ${r.titel}${std ? ` (seit ${std} Std.)` : ''}`, dringend: true });
    }
  }

  const m = sammlung.muster;
  if (m.fehler) befunde.push({ key: 'muster:unlesbar', text: 'Musterautomatik-Stand nicht lesbar', dringend: true });
  else {
    let g;
    try { g = bewerteMuster(m.daten, jetzt); } catch { g = { ok: false, art: 'unlesbar' }; }
    if (!g.ok) {
      const text = MUSTER_TEXT[g.art] || (g.art === 'unlesbar' ? 'Musterautomatik-Stand nicht lesbar' : g.meldung);
      befunde.push({ key: `muster:${g.art}`, text: String(text).slice(0, 160), dringend: true });
    }
  }

  const c = sammlung.codex;
  const cg = bewerteCodex(c.fehler ? null : c.daten, jetzt);
  if (!cg.ok) befunde.push({ key: `codex:${cg.art}`, text: String(cg.meldung).slice(0, 200), dringend: false });

  let neueBestellungen = [];
  const b = sammlung.bestellungen;
  if (b.fehler || !b.daten) befunde.push({ key: 'quelle:bestellungen', text: 'Bestellungen: Bestelldaten nicht lesbar (Sync-Dienst prüfen)', dringend: true });
  else {
    const seit = zuletzt?.am && Number.isFinite(Date.parse(zuletzt.am)) ? zuletzt.am : new Date(jetzt.getTime() - 86_400_000).toISOString();
    let r;
    try { r = bewerteBestellungen(b.daten, { jetzt, seit }); } catch { r = null; }
    if (!r) befunde.push({ key: 'quelle:bestellungen', text: 'Bestellungen: Bestelldaten nicht lesbar (Sync-Dienst prüfen)', dringend: true });
    else {
      neueBestellungen = r.neu;
      if (r.einkaufOffen.length) befunde.push({ key: `einkauf:${r.einkaufOffen.join(',')}`, text: `Einkauf offen/ungeklärt: ${r.einkaufOffen.length} Bestellung(en), ${nummern(r.einkaufOffen)}`, dringend: false });
      if (r.einkaufHinweis) befunde.push({ key: 'einkauf:zahlstatus', text: `Einkauf: ${r.einkaufHinweis}`, dringend: false });
    }
  }

  // Freigabe-Liste: nur die Nummern, nie Inhalte (der Bericht geht per Telegram raus). Der Schluessel
  // haengt an der Menge der Nummern: ein unveraenderter Stand wird nicht stuendlich neu gemeldet.
  const f = sammlung.freigaben;
  if (f?.fehler) befunde.push({ key: 'quelle:freigaben', text: 'Freigaben: Liste nicht lesbar (im Control Center unter Entscheidungen prüfen)', dringend: false });
  else if (f?.daten) {
    const offen = (f.daten.offen || []).map(v => v.nummer).filter(n => /^F-[0-9a-f]{6}$/.test(String(n))).sort();
    if (f.daten.fehler?.length) befunde.push({ key: 'quelle:freigaben', text: 'Freigaben: Liste unvollständig (im Control Center unter Entscheidungen prüfen)', dringend: false });
    if (offen.length) befunde.push({ key: `freigaben:${offen.join(',')}`, text: `Freigaben offen: ${offen.length}, ${nummern(offen)}`, dringend: false });
    // Vertretung: uebernommen, aber liegen geblieben - nur Nummern, kein Name (der Bericht geht per Telegram raus).
    const liegt = (f.daten.offen || []).filter(v => v.zustaendig?.liegt).map(v => v.nummer).filter(n => /^F-[0-9a-f]{6}$/.test(String(n))).sort();
    if (liegt.length) befunde.push({ key: `freigaben-liegt:${liegt.join(',')}`, text: `Übernommen, aber liegen geblieben: ${liegt.length}, ${nummern(liegt)} – bitte jemand anderes übernehmen`, dringend: false });
  }

  // Ausschreibungsfristen in wenigen Tagen: nur die Nummer (dieselbe wie in der Freigabe-Liste), nie der Titel.
  // Der Schluessel haengt nur an der Nummer, nicht an den Tagen: sonst wuerde dieselbe Frist taeglich neu gemeldet.
  const a = sammlung.ausschreibungen;
  if (a?.fehler) quelleFehlt('Ausschreibungen', false);
  else for (const f of a?.daten || []) {
    if (!/^F-[0-9a-f]{6}$/.test(String(f.nummer)) || !Number.isInteger(f.tage)) continue;
    const wann = f.tage <= 0 ? 'heute' : `in ${f.tage} ${f.tage === 1 ? 'Tag' : 'Tagen'}`;
    befunde.push({ key: `frist:${f.nummer}`, text: `Ausschreibung: Frist ${wann} (${f.nummer})`, dringend: true });
  }
  return { befunde, neueBestellungen, belegZeile: belegZeile(sammlung.belegvermerke?.daten, jetzt) };
}

/**
 * Eine Zeile fuer das Buendel: heute gesetzte Belegvermerke und offene Hinweise "vermutlich versendet" (die mit
 * Knopf). Info wie "Neu bezahlt", kein Befund - sie loest nie einen eigenen Versand aus. Nur Zahlen.
 */
export function belegZeile(stand, jetzt = new Date()) {
  const gesetzt = Number(stand?.gesetztJeTag?.[berlinZeit(jetzt).datum]) || 0;
  const offen = Number(stand?.vorschlaege?.versendet) || 0;
  const still = Number(stand?.stillJeTag?.[berlinZeit(jetzt).datum]) || 0;
  return gesetzt || offen || still ? `Belege: ${gesetzt} Belegvermerke gesetzt, ${offen} Vorschläge offen${still ? `, ${still} still abgehakt` : ''}` : null;
}

// --- Entscheiden und Formatieren ----------------------------------------------

/**
 * Hoechstens zwei Buendel am Tag (Inhaber 2026-12-03):
 *   1. Tagesbericht: der erste Lauf des Tages ab 8 Uhr im Fenster (immer, auch "Alles ruhig").
 *   2. Zweites Buendel ab 14 Uhr, aber nur, wenn es seit dem Tagesbericht neue Befunde gibt.
 * Dazwischen geht sofort nur raus, was dringend und neu ist (`dringend` am Befund). Nicht Dringendes
 * (Einkauf offen, Freigaben offen) wartet auf das naechste Buendel. Ausserhalb des Fensters nie
 * (`--erzwingen` ignoriert alles).
 */
export function entscheide({ jetzt = new Date(), zuletzt = null, befunde = [], erzwingen = false }) {
  if (erzwingen) return { senden: true, art: 'tag' };
  if (!imFenster(jetzt)) return { senden: false, grund: 'außerhalb Mo–Sa 7–19 Uhr' };
  const z = berlinZeit(jetzt);
  if (z.stunde >= TAGESBERICHT_AB_STUNDE && zuletzt?.tagesbericht !== z.datum) return { senden: true, art: 'tag' };
  const bekannt = new Set(zuletzt?.schluessel || []);
  const neu = befunde.filter(b => !bekannt.has(b.key));
  if (neu.some(b => b.dringend === true)) return { senden: true, art: 'neu' };
  if (neu.length && z.stunde >= ZWEITES_BUENDEL_AB_STUNDE && zuletzt?.tagesbericht === z.datum && zuletzt?.zweitesBuendel !== z.datum) return { senden: true, art: 'buendel' };
  return { senden: false, grund: neu.length ? 'neue Befunde warten auf das nächste Bündel' : 'kein neuer Befund' };
}

/** Kurzer Text, hoechstens MAX_ZEILEN Zeilen, am Ende der Link. */
export function formatiere({ befunde, neueBestellungen = [], belegZeile = null, zuletzt = null, art = 'tag', link = null, jetzt = new Date() }) {
  const bekannt = new Set(zuletzt?.schluessel || []);
  const [, mm, tt] = berlinZeit(jetzt).datum.split('-');
  const kopf = befunde.length ? `${befunde.length} Punkt${befunde.length === 1 ? '' : 'e'}` : 'Alles ruhig';
  const zeilen = [`Sekretär ${tt}.${mm}.: ${kopf}`];
  const fest = (neueBestellungen.length ? 1 : 0) + (belegZeile ? 1 : 0) + (link ? 1 : 0);
  const platz = MAX_ZEILEN - 1 - fest;
  const sicht = befunde.slice(0, befunde.length > platz ? platz - 1 : platz);
  for (const b of sicht) zeilen.push(`${['neu', 'buendel'].includes(art) && !bekannt.has(b.key) ? 'NEU ' : '- '}${b.text}`);
  if (sicht.length < befunde.length) zeilen.push(`… und ${befunde.length - sicht.length} weitere im Control Center`);
  if (neueBestellungen.length) zeilen.push(`Neu bezahlt: ${neueBestellungen.length} Bestellung(en), ${nummern(neueBestellungen)}`);
  if (belegZeile) zeilen.push(belegZeile);
  if (link) zeilen.push(link);
  return zeilen.join('\n').slice(0, TELEGRAM_MAX_ZEICHEN);
}

// --- Zustand (zuletzt gesendet) -------------------------------------------------

/** Fehlt oder ist kaputt: {} - dann gilt alles als neu und der Tagesbericht ist faellig. */
export function leseZuletzt(privat) {
  try {
    const z = JSON.parse(fs.readFileSync(zuletztPfad(privat), 'utf8'));
    return z && typeof z === 'object' ? z : {};
  } catch { return {}; }
}

export function schreibeDatei(datei, text) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

export function schreibeZuletzt(privat, { jetzt, befunde, art, vorher }) {
  const z = berlinZeit(jetzt);
  schreibeDatei(zuletztPfad(privat), `${JSON.stringify({
    am: jetzt.toISOString(),
    schluessel: befunde.map(b => b.key),
    tagesbericht: art === 'tag' ? z.datum : (vorher?.tagesbericht || null),
    // Zweites Buendel des Tages: damit es hoechstens einmal pro Tag rausgeht.
    zweitesBuendel: art === 'buendel' ? z.datum : (vorher?.zweitesBuendel || null),
  }, null, 2)}\n`);
}

// --- Telegram -----------------------------------------------------------------------

/** Ohne Token im Ergebnis: auch Fehlertexte von fetch duerfen ihn nie zeigen. */
export function ohneToken(text, token) {
  let t = String(text ?? '');
  if (token) t = t.split(token).join('***');
  return t.replace(/bot[^/\s"']{6,}/gi, 'bot***');
}

/**
 * @returns {{ ok: true, token, chatId, link } | { ok: false, grund }}
 * Fehlt die Datei oder ist sie weiter als 600 lesbar: nicht senden (der Token wuerde sonst offen liegen).
 */
export function leseTelegram(privat, { stat = fs.statSync, lies = fs.readFileSync } = {}) {
  const datei = telegramPfad(privat);
  let st;
  try { st = stat(datei); } catch (e) {
    return { ok: false, grund: e.code === 'ENOENT' ? `Telegram nicht eingerichtet (${path.basename(datei)} fehlt)` : 'Telegram-Datei nicht lesbar' };
  }
  if ((st.mode & 0o077) !== 0) return { ok: false, grund: `Telegram-Datei zu offen (Rechte ${(st.mode & 0o777).toString(8)}): chmod 600 setzen, dann wird gesendet` };
  let j;
  try { j = JSON.parse(lies(datei, 'utf8')); } catch { return { ok: false, grund: 'Telegram-Datei ist kein gültiges JSON' }; }
  const token = typeof j?.token === 'string' ? j.token.trim() : '';
  const chatId = typeof j?.chatId === 'number' || typeof j?.chatId === 'string' ? String(j.chatId).trim() : '';
  if (!token || /\s/.test(token) || !chatId) return { ok: false, grund: 'Telegram-Datei unvollständig (token und chatId nötig)' };
  const link = typeof j.link === 'string' && /^https?:\/\/\S+$/.test(j.link.trim()) ? j.link.trim() : null;
  return { ok: true, token, chatId, link };
}

/** Telegram Bot API sendMessage; wirft einen Fehler ohne Token. */
export async function sendeTelegram({ token, chatId, text }, { holen = globalThis.fetch } = {}) {
  let antwort;
  try {
    antwort = await holen(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text).slice(0, TELEGRAM_MAX_ZEICHEN), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TELEGRAM_ZEITLIMIT_MS),
    });
  } catch (e) {
    throw new Error(`Telegram nicht erreichbar: ${ohneToken(e?.name === 'TimeoutError' ? 'Zeitlimit' : e?.message, token)}`);
  }
  let j = null;
  try { j = await antwort.json(); } catch { j = null; }
  if (!antwort.ok || j?.ok !== true) {
    throw new Error(`Telegram lehnte ab (HTTP ${antwort.status}${j?.description ? `: ${ohneToken(j.description, token).slice(0, 100)}` : ''})`);
  }
}
