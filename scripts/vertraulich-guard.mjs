#!/usr/bin/env node
/**
 * Vertrauliches vor dem Push finden: das Repository ist oeffentlich.
 *
 *   npm run vertraulich:guard                     # eigener Zweig gegen origin/main, samt noch nicht Eingechecktem
 *   npm run vertraulich:guard -- --text <datei>   # PR-Text, Kommentar oder Issue vor dem Absenden
 *   npm run vertraulich:guard -- --bestand        # alle eingecheckten Dateien, z. B. nach einer Bereinigung
 *
 * Geprueft wird jeder Commit einzeln (hinzugefuegte Zeilen, Dateinamen, Commit-Text): eine spaeter wieder entfernte
 * Zeile bleibt oeffentlich abrufbar. Dazu Zweigname, geaenderte und neue Dateien der Arbeitskopie.
 *
 * FEHLER (Exit 1): Lieferantenname; Einkaufspreis oder vereinbarter Satz mit Betrag; Einkauf, EK oder Coupon mit
 * Faktor oder Prozentsatz; Nummer des Werbe- oder Haendlerkontos; Kundendaten, eigene Kunden- und Rechnungsnummern.
 * HINWEIS (Exit 0): Umsatz, Bestellzahl, Rohertrag und Budget mit Zahl (nur .md, .csv, .json und Texte);
 * Angebots-/Rechnungsnummer in einem Test; Modellkennung im Text ausserhalb von "Co-Authored-By:".
 *
 * Kundendaten und Nummern gleicht vertraulich-privat.mjs nur mit privaten Dateien ab. Sie stehen in keiner Form im
 * Repository, und der Guard nennt bei einem Treffer nur Ort und Art. Fehlen sie, meldet er "uebersprungen".
 *
 * Namen liegen nur privat ($TP_PRIVAT_DIR, sonst ~/teppich-paradies-analyse):
 *   - TP_LIEFERANTEN_NAMEN (Kommaliste) ersetzt alle Namensquellen, wie bei masstepich:guard
 *   - kettelservice/masstepich-konfig.json (oder TP_MASSTEPICH_KONFIG), Feld lieferantennamen
 *   - lieferanten/stammdaten.json und lieferanten/weitere-namen.json
 *   - vertraulich-guard.json: {"namen": [...], "ausnahmen": [...]}. Ausnahmen sind Marken, die im Shop oeffentlich
 *     stehen; ein Treffer faellt nur weg, wenn er ganz in der Ausnahme liegt.
 * Fehlt alles (CI, fremder Rechner), laufen nur die festen Muster. Ist eine Liste kaputt, zaehlen die uebrigen; ist die
 * Datei mit den Ausnahmen kaputt, werden Namenstreffer zu Hinweisen.
 *
 * In `pruefen` laeuft der Schritt nur als Hinweis und blockiert nicht; Exit 1 gilt fuer den Einzelaufruf.
 *
 * Erfundene Betraege in Tests: die Datei traegt den Kommentar aus ERFUNDEN. Er gilt nur fuer Betraege, nie fuer Namen.
 *
 * Der Fund steht nur lokal im Klartext: ohne ihn sucht man in langen Zeilen vergeblich, und das Terminal ist privat.
 * In der CI (Variable CI) steht nur Ort und Art da, denn deren Protokolle sind oeffentlich. Dort fehlt meist origin/main;
 * dann laufen die festen Muster ueber den ganzen Bestand, und es steht nur die Anzahl je Regel da.
 *
 * Bekannte Fehlalarme stehen mit Grund in vertraulich-ausnahmen.json: Datei, Regel und ein Stueck der Zeile. Fuer Namen
 * und Kundendaten gilt die Liste nie, denn der Eintrag selbst wuerde sie verraten.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lieferantenNamen } from '../operations/lib/ladenpost-ki-fakten.mjs';
import { ladeAbgleich, sucheKunden } from './vertraulich-privat.mjs';

const BASIS = 'origin/main';
export const ERFUNDEN = 'vertraulich-guard: Betraege erfunden';
const ZEIGE_MAX = 40;

// ---------------------------------------------------------------- Namen

const FIRMENFORM = /(?:\s+(?:gmbh|ag|kg|ohg|gbr|ug|nv|bv|&\s*co\.?))+$/i;
const UMLAUT = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ẞ: 'SS' };

/** Einheitliche Schreibweise: Umlaute ausgeschrieben, Akzente und unsichtbare Zeichen weg. */
export const glatt = (t) => String(t).normalize('NFC').replace(/[äöüßÄÖÜẞ]/g, (z) => UMLAUT[z])
  .normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '');

const teile = (name) => glatt(name).match(/[\p{L}\p{N}]+/gu) || [];
/** "Ab-Handel" findet auch "AbHandel", "Ab Handel" und "ab_handel". */
const muster = (name) => teile(name).join('[\\s\\p{P}\\p{S}]*');
const laenge = (name) => teile(name).join('').length;
const alternativen = (namen) => [...new Set(namen)].sort((a, b) => laenge(b) - laenge(a)).map(muster).join('|');
const grenze = (kern, flags) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${kern})(?![\\p{L}\\p{N}])`, flags);

/** Namen bis drei Zeichen gelten nur in Grossbuchstaben, sonst traefen sie gewoehnliche Woerter. */
export function namensSuche(namen) {
  const alle = namen.flatMap((n) => [n, String(n).replace(FIRMENFORM, '')]).filter((n) => laenge(n) >= 2);
  const kurz = alle.filter((n) => laenge(n) <= 3).map((n) => glatt(n).toUpperCase());
  const lang = alle.filter((n) => laenge(n) > 3);
  return [
    lang.length ? grenze(`(?:${alternativen(lang)})s?`, 'giu') : null,
    kurz.length ? grenze(alternativen(kurz), 'gu') : null,
  ].filter(Boolean);
}

function liesJson(datei, hinweise, ort) {
  let text;
  try { text = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return undefined;
    hinweise.push(`Namensliste nicht lesbar: ${ort}`);
    return null;
  }
  try { return JSON.parse(text); } catch { hinweise.push(`Namensliste kaputt (kein JSON): ${ort}`); return null; }
}

/** Private Listen. `namen` leer heisst: keine Namenspruefung, der Aufrufer meldet das. */
export function ladeListen(env = process.env) {
  const privat = env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const hinweise = [];
  const namen = [];
  const dazu = (liste, ort) => {
    if (!Array.isArray(liste)) { hinweise.push(`Namensliste kaputt (keine Liste): ${ort}`); return; }
    const gut = liste.filter((n) => typeof n === 'string' && laenge(n) >= 2);
    if (gut.length < liste.length) hinweise.push(`Namensliste mit ${liste.length - gut.length} unbrauchbaren Eintraegen: ${ort}`);
    namen.push(...gut);
  };
  const eigen = liesJson(path.join(privat, 'vertraulich-guard.json'), hinweise, 'vertraulich-guard.json');
  if (env.TP_LIEFERANTEN_NAMEN) dazu(env.TP_LIEFERANTEN_NAMEN.split(',').filter((n) => n.trim()), 'TP_LIEFERANTEN_NAMEN');
  else {
    const konfig = liesJson(env.TP_MASSTEPICH_KONFIG || path.join(privat, 'kettelservice', 'masstepich-konfig.json'), hinweise, 'masstepich-konfig.json');
    if (konfig) dazu(konfig.lieferantennamen, 'masstepich-konfig.json');
    const stamm = liesJson(path.join(privat, 'lieferanten', 'stammdaten.json'), hinweise, 'stammdaten.json');
    if (stamm) {
      const aus = [...lieferantenNamen(stamm)];
      if (aus.length) namen.push(...aus); else hinweise.push('Namensliste ohne Lieferanten: stammdaten.json');
    }
    const weitere = liesJson(path.join(privat, 'lieferanten', 'weitere-namen.json'), hinweise, 'weitere-namen.json');
    if (weitere) dazu(weitere.namen, 'weitere-namen.json');
    if (eigen?.namen !== undefined) dazu(eigen.namen, 'vertraulich-guard.json');
  }
  let ausnahmen = [];
  let ausnahmenKaputt = eigen === null;
  if (eigen?.ausnahmen !== undefined) {
    if (Array.isArray(eigen.ausnahmen) && eigen.ausnahmen.every((a) => typeof a === 'string')) ausnahmen = eigen.ausnahmen.filter((a) => laenge(a) >= 2);
    else { ausnahmenKaputt = true; hinweise.push('Ausnahmen kaputt: vertraulich-guard.json'); }
  }
  return {
    anzahl: new Set(namen.map((n) => teile(n).join('').toLowerCase())).size,
    namen: namensSuche(namen),
    ausnahmen: ausnahmen.length ? [grenze(`(?:${alternativen(ausnahmen)})s?`, 'giu')] : [],
    ausnahmenKaputt,
    hinweise,
    abgleich: ladeAbgleich({ privat, eigen, glatt }),
  };
}

// ---------------------------------------------------------------- feste Muster

const WAEHRUNG = String.raw`(?:€|EUR\b|Euro\b)`;
const EINHEIT = String.raw`(?:${WAEHRUNG}|(?:/|je|pro)\s*(?:lfd?m|lfm|laufende\w*|m²|m2|qm|m\b|Meter|Quadratmeter))`;
/** 0 Euro ist kein Preis. */
const NICHT_NULL = String.raw`(?<![\d.,])(?!0+(?:[.,]0+)?(?![\d.,]))`;
const TAUSENDER = String.raw`\d{1,3}(?:\.\d{3})+`;
const ZAHL = String.raw`${NICHT_NULL}(?:${TAUSENDER}(?:,\d{1,2})?|\d{1,4}(?:[.,]\d{1,2})?)(?![\d]|[.,]\d)`;
/** Betrag mit Waehrung oder Einheit. */
const BETRAG = String.raw`(?:${ZAHL}\s*${EINHEIT}|€\s*${ZAHL})`;
/** Nach einem eindeutigen Wort reicht die Kommazahl; "15.01." ist ein Datum. */
const KOMMAZAHL = String.raw`${NICHT_NULL}(?:(?:${TAUSENDER}|\d{1,4}),\d{1,2}(?!\d)|\d{1,4}\.\d{2}(?![\d.]))`;
const wort = (w) => String.raw`(?<![\p{L}\p{N}])(?:${w})(?![\p{L}\p{N}])`;
/** Gross geschrieben auch in "EK-Preis", "Netto-EK" und "EK_PREIS". */
const EK_GROSS = wort('EKs?');
/** Klein geschrieben (ek: 12.50, ek_preis) nur ohne Strich daneben und ohne "ek__": das sind CSS-Klassen. */
const EK_KLEIN = String.raw`(?<![\p{L}\p{N}_-])[eE]k(?![\p{L}\p{N}-]|__)`;
const EINDEUTIG = wort(String.raw`Einkaufs?preis\p{L}*|(?:Einkaufs|Soll|Kettel|Ketteln)-?sa(?:e)?tz\p{L}*`);
const MOEGLICH = wort(String.raw`Einkauf\p{L}*|(?<!-)Satz|Saetze|Satzes|vereinbart\p{L}*`);
/** "kostet" allein steht in jedem Shoptext; vertraulich ist, was uns jemand berechnet. */
const BERECHNET = wort(String.raw`Kettel(?:n|ung)|Kettler\p{L}*|Lieferant\p{L}*|Hersteller\p{L}*|Grosshaend\p{L}*`) + '.{0,40}?' + wort('kostet|kosten|nimmt|berechnet|verlangt');
const NAH = '.{0,60}?';
const beidseitig = (w, betrag, flags) => [`${w}${NAH}${betrag}`, `${BETRAG}${NAH}${w}`].map((m) => new RegExp(m, flags));
const KLAR = `(?:${BETRAG}|${KOMMAZAHL})`;
const PREIS_EK_KLEIN = beidseitig(EK_KLEIN, KLAR, 'gu');
const PREIS = [
  ...beidseitig(EK_GROSS, KLAR, 'gu'), ...beidseitig(EINDEUTIG, KLAR, 'giu'), ...beidseitig(MOEGLICH, BETRAG, 'giu'),
  new RegExp(`${BERECHNET}${NAH}${BETRAG}`, 'giu'),
];
/** In gekuerztem Theme-JavaScript ist "ek" ein Variablenname. */
const THEME_JS = /^assets\/.*\.js$/;

/** Faktor oder Prozentsatz neben dem Einkauf: damit laesst sich der Einkaufspreis aus dem Shoppreis zurueckrechnen. */
const EINKAUF = String.raw`(?:(?<![\p{L}\p{N}_]|tp-)EKs?(?![\p{L}\p{N}])|${wort(String.raw`Einkauf\p{L}*|Einstand\p{L}*|Coupon\p{L}*`)})`;
/** Mehrwertsteuer, 1 und 0,01 (Cent, cm²) sind kein Aufschlag. */
const KEINE_MWST = String.raw`(?!1(?:[.,](?:19|07|0+))?(?!\d|[.,]\d)|0[.,](?:19|07|01)(?!\d))`;
const DEZIMAL = String.raw`${KEINE_MWST}\d{1,2}[.,]\d{1,3}(?![\d.,]*\s*(?:%|€|EUR|(?:cm|mm|m|m²|m2|qm|kg)(?!\p{L})))(?!\d)`;
const MAL = String.raw`(?:[×*]|(?<![\p{L}\p{N}])x(?![\p{L}\p{N}]))`;
const PROZENT = String.raw`(?<![\d.,])(?!(?:19|7|0|100)\s*%)\d{1,3}(?:[.,]\d+)?\s*(?:%|Prozent)`;
const FAKTOR = '(?:' + [
  `${MAL}\\s*${DEZIMAL}`, `${DEZIMAL}\\s*${MAL}`,
  String.raw`(?:/|geteilt\s+durch)\s*0[.,]\d+(?!\d*\s*m)`,
  String.raw`(?<!\p{L})(?:Aufschlags|Kalkulations)?faktor\p{L}*[\s:=]*(?:von|rund|ca\.|etwa)?\s*${KEINE_MWST}\d+(?:[.,]\d+)?`,
  String.raw`(?<![\d.,])\d+(?:[.,]\d+)?[- ]?fach\p{L}*`,
  String.raw`(?<![\d\p{L}])(?:\+|−|-|plus|minus|zuzueglich|abzueglich)\s*${PROZENT}`,
  String.raw`${PROZENT}\s*(?:Aufschlag|Zuschlag|Rabatt|Marge|Spanne|Nachlass|auf\s+den|ueber|unter)`,
  String.raw`(?:Aufschlag|Zuschlag|Rabatt|Marge|Spanne|Nachlass)\p{L}*\s*(?:von|rund|ca\.|:)?\s*(?:\d{1,2}\s*[–-]\s*)?${PROZENT}`,
].join('|') + ')';
const COUPON = wort(String.raw`Coupon-?preis\p{L}*`);
/** "Einkauf × 2": eine ganze Zahl zaehlt nur direkt daneben, sonst ist es eine Menge oder ein Mass. */
const VIELFACHES = String.raw`\s*${MAL}\s*[2-9](?![\d.,_/]|\s*(?:[×x*]|cm|mm|m(?!\p{L})|m²|m2|€))`;
/** Aufschlag auf den UVP in Euro ("UVP + 7,77 €", "+7,77 € auf UVP", "VK = UVP + (Gebuehr ...") verraet die Gebuehr des Lieferanten. */
const LISTENPREIS = wort('UVP|VK|Endpreis|Verkaufspreis');
const UVP_AUFSCHLAG = [
  String.raw`\+\s*${BETRAG}\s+(?:auf|zum)\s+(?:den\s+)?${LISTENPREIS}`, String.raw`${LISTENPREIS}[^+|]{0,20}\+\s*(?:${BETRAG}|\((?=[^)]*(?:netto|Gebuehr)))`,
];
const KALKULATION = [...UVP_AUFSCHLAG, `${EINKAUF}${VIELFACHES}`, `${EINKAUF}${NAH}${FAKTOR}`, `${FAKTOR}${NAH}${EINKAUF}`, `${COUPON}${NAH}${BETRAG}`, `${BETRAG}${NAH}${COUPON}`].map((m) => new RegExp(m, 'giu'));

/** Google-Ads-Konten haben die Form 123-456-7890; daneben das Merchant Center. Beispielnummern zaehlen nicht. */
const KEIN_KONTO = '(?!123-456-7890|000-000-0000)';
const KONTO = [
  String.raw`(?:Konto|Ads|Kundennummer|customers?)(?!\p{L}).{0,60}?(?<![\d-])${KEIN_KONTO}\d{3}-\d{3}-\d{4}(?![\d-])`,
  String.raw`(?<![\d-])${KEIN_KONTO}\d{3}-\d{3}-\d{4}(?![\d-]).{0,30}?(?:Konto|Ads)(?!\p{L})`,
  String.raw`Merchant(?:[- ]Center)?[- ]?(?:Konto|ID|Account|Nummer)\p{L}*[^\d/]{0,12}\d{7,12}(?!\d)`,
  String.raw`customers/\d{8,}`,
].map((m) => new RegExp(m, 'giu'));

/** Billige Vorauswahl, damit der Lauf ueber den ganzen Bestand nicht jede Zeile durch alle Muster schickt. */
const KALKULATION_VORAB = /ek|einkauf|einstand|coupon|uvp|vk|endpreis|verkaufspreis/i;
const KONTO_VORAB = /\d{3}-\d{3}-\d{4}|merchant|customers\//i;

/** Geschaeftszahlen nur in Doku und Daten: in Tests und Programmcode schluegen diese Muster staendig an. */
const DOKU = /\.(?:md|csv|json)$/i;
const SUMME = wort(String.raw`(?!Mindest|Jahresmindest)\p{L}*umsatz\p{L}*|(?!Mindest)\p{L}*umsaetze\p{L}*|Rohertrag\p{L}*|Werbekosten|Werbeausgaben|Kaufwert|\p{L}*budget(?:s|entwurf)?`);
const GELD = String.raw`(?:${NICHT_NULL}\d[\d./]*(?:,\d{1,2})?\s*(?:Tsd\.?\s*|T|k)?${WAEHRUNG})`;
const MENGE = String.raw`(?<![\d.,#/×-]|letzten?\s|ab\s|je\s|bis\s)(?:[1-9]\d{1,2}|[1-9]\d{0,2}(?:\.\d{3})+|[1-9]\d{3,})`;
const KAEUFE = String.raw`(?:(?:\p{L}+-)?(?!Test|Probe)\p{L}*bestellungen|(?:Waren|Folge|Muster)?kaeufen?|Kaufabschluesse\p{L}*|(?:Muster|Shop|Neu|Stamm|Waren)?kunden|Kaeufern?)(?!\p{L})`;
const ZAHLEN = [
  `${SUMME}.{0,40}?${GELD}`, `${GELD}.{0,25}?${SUMME}`,
  String.raw`(?<!\p{L})(?:Rohertrag\p{L}*|Marge)(?!\p{L}).{0,40}?(?<!\d)[1-9]\d?(?:[.,]\d+)?\s*(?:%|Prozent)`,
  String.raw`${MENGE}\s+(?:(?!zufriedene|manipulierte|gratis)\p{L}+e\s+){0,2}${KAEUFE}(?!\s+gratis)`,
  String.raw`(?<!\p{L})(?:Bestellungen|Bestellzahl|Kaeufe)\s*[:=]\s*${MENGE}(?!\d)`,
  // Auch wenige Bestellungen verraten etwas, wenn der Zeitraum dabeisteht.
  String.raw`(?<![\d.,#/×-])\d+\s+(?:\p{L}+e\s+)?\p{L}*bestellung(?:en)?(?!\p{L}).{0,20}?(?:(?:im|pro|je)\s+(?:Monat|Woche|Jahr)|in\s+\d+\s+(?:Tagen|Wochen|Monaten))`,
  // Tabellenzeile "| Bestellungen gesamt | 36 |".
  String.raw`^\s*\|[^|\d]*(?:bestellungen|umsatz|kaeufe|abschluesse|abgeschlossen|werbekosten)(?!\p{L})[^|\d]*\|[^|\p{L}\d]*[1-9][\d.,]*\s*(?:€|EUR|\(|\|)`,
  `${GELD}.{0,25}?(?<!\\p{L})Klicks(?!\\p{L})`, `(?<!\\p{L})Klicks(?!\\p{L}).{0,20}?${GELD}`,
  String.raw`${GELD}\s*(?:/|am|pro|je)\s*Tag(?!\p{L})`,
].map((m) => new RegExp(m, 'giu'));
const SPALTE = /(?<!\p{L})(?:umsatz|umsaetze|rohertrag|kaufwert|(?:tages)?budget|werbekosten|(?:muster)?bestellungen|kaeufe|kauf|kaeufer|abschluesse|abschluss|kosten)(?!\p{L})/iu;

/** Tabelle mit einer Spalte "Umsatz", "Bestellungen" ...: gemeldet wird je Tabelle die erste Zeile mit einer Zahl darin. */
function tabellen(zeilen, csv) {
  const aus = [];
  const zellen = (t) => (csv ? t.split(/[;,\t]/) : t.trim().replace(/^\||\|$/g, '').split('|')).map((c) => glatt(c).trim());
  const zahl = (c) => /\d/.test(c) && !/^\W*0+(?:[.,]0+)?\W*(?:€|EUR|%)?\W*$/.test(c) && /^[^\p{L}]*\d[\d.,]*\s*(?:€|EUR|%|x|\(|\/|→|–|-|\*|$)/u.test(c);
  let spalten = null; let kopf = ''; let kopfzeile = ''; let kopfNr = 0;
  zeilen.forEach(({ nr, text }, i) => {
    const naechste = zeilen[i + 1];
    const istKopf = csv ? nr === 1 : /^\s*\|/.test(text) && naechste?.nr === nr + 1 && /^\s*\|[\s:|-]+\|?\s*$/.test(naechste.text) && naechste.text.includes('-');
    if (istKopf) { spalten = zellen(text).flatMap((c, n) => (SPALTE.test(c) ? [n] : [])); kopf = zellen(text)[spalten[0]]; kopfzeile = text; kopfNr = nr; return; }
    if (!csv && !/^\s*\|/.test(text)) { spalten = null; return; }
    if (!spalten?.length) return;
    const z = zellen(text);
    if (spalten.some((n) => zahl(z[n] || ''))) { aus.push({ nr, kopf, kopfzeile, kopfNr }); spalten = null; }
  });
  return aus;
}

// Erfundene Nummern beginnen mit 9 (AG912, wie in den anderen Tests) oder 000, dann gibt es keinen Hinweis.
const NUMMER = [/(?<![\p{L}\p{N}])AG[ -]?(?!9|000)\d{3,4}(?!\d)/gu, /(?<![\p{L}\p{N}])(?:RE|RG)[ -]?(?!9|000)\d{4,}(?!\d)/gu];
const TESTDATEI = /(?:^|\/)tests?\/|\.test\.[a-z]+$|_test\.py$|(?:^|\/)test_[^/]+\.py$/;
const MODELL = [/(?<![\p{L}\p{N}])claude-(?:opus|sonnet|haiku|fable|\d)[\w.-]*/giu, /(?<![\p{L}\p{N}])(?:opus|sonnet|haiku|fable|gemini|gpt)[ -]?\d[\w.-]*/giu];

const trenneHoecker = (t) => t.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
const fundstellen = (regeln, text) => regeln.flatMap((r) => [...text.matchAll(r)].map((m) => ({ von: m.index, bis: m.index + m[0].length, text: m[0] })));

/** Treffer in einer Zeile, ohne solche, die ganz in einer Ausnahme oder in einem laengeren Treffer liegen. */
function suche(regeln, zeile, ausnahmen) {
  const aus = new Set();
  const g = glatt(zeile);
  for (const t of new Set([g, trenneHoecker(g)])) {
    const frei = fundstellen(ausnahmen, t);
    for (const f of fundstellen(regeln, t)) if (!frei.some((a) => a.von <= f.von && a.bis >= f.bis)) aus.add(f.text);
  }
  const alle = [...aus];
  return alle.filter((t) => !alle.some((l) => l.length > t.length && l.toLowerCase().includes(t.toLowerCase())));
}

const PREFIX = /^\s*(?:\/\/+|\/?\*+\/?|#+|>|-)?\s*/;

/** Bekannte Fehlalarme: [{ datei, regel, enthaelt, grund }]. */
export const AUSNAHMEN = JSON.parse(fs.readFileSync(new URL('./vertraulich-ausnahmen.json', import.meta.url), 'utf8')).ausnahmen;
/** Die Liste zitiert die Fehlalarme selbst. */
const AUSNAHMEN_DATEI = 'scripts/vertraulich-ausnahmen.json';
export const AUSNAHME_REGELN = ['preis', 'kalkulation', 'zahlen'];
const passt = (a, datei, regel, zeile) => a.regel === regel && AUSNAHME_REGELN.includes(regel)
  && a.datei === datei && glatt(zeile).includes(glatt(a.enthaelt));

const WORTE = /[\p{L}\p{N}]+/gu;
/** So viele Woerter vor und nach einem Zeilenumbruch gehoeren zusammen geprueft. */
const UMBRUCH = 6;
const nurAnfang = (t, n) => { const w = [...t.matchAll(WORTE)][n - 1]; return w ? t.slice(0, w.index + w[0].length) : t; };
const nurEnde = (t, n) => { const w = [...t.matchAll(WORTE)].at(-n); return w ? t.slice(w.index) : t; };

/**
 * Zeilen pruefen: [{ nr, text }] einer Quelle. `art`: 'datei' | 'text' (Commit- oder PR-Text) | 'pfad'.
 * Ein Name, der ueber zwei aufeinanderfolgende Zeilen umbrochen ist, zaehlt an der ersten.
 */
export function pruefeZeilen(zeilen, { ort, art, datei = '', listen }) {
  const funde = [];
  // Zeilen mit Kundendaten: dort zitiert auch keine andere Regel ein Stueck.
  const gesperrt = new Set();
  const melde = (stufe, was, nr, treffer, regel = 'name') => { for (const t of treffer) funde.push({ nr, stufe, was, regel, ort: nr ? ort(nr) : ort(0), text: t?.trim() ?? null }); };
  const frei = (regel, zeile) => art === 'datei' && (datei === AUSNAHMEN_DATEI || AUSNAHMEN.some((a) => passt(a, datei, regel, zeile)));
  const kunden = (text) => (listen.abgleich ? sucheKunden(text, listen.abgleich, glatt) : []);
  const namenStufe = listen.ausnahmenKaputt ? 'HINWEIS' : 'FEHLER';
  zeilen.forEach(({ nr, text }, i) => {
    const hier = suche(listen.namen, text, listen.ausnahmen);
    melde(namenStufe, 'Lieferantenname', nr, hier);
    const naechste = zeilen[i + 1];
    if (listen.namen.length && naechste && naechste.nr === nr + 1) {
      const rest = naechste.text.replace(PREFIX, '');
      const einzeln = [...hier, ...suche(listen.namen, rest, listen.ausnahmen)].map((t) => t.toLowerCase());
      melde(namenStufe, 'Lieferantenname (umbrochen)', nr, suche(listen.namen, `${text.trimEnd()} ${rest}`, listen.ausnahmen).filter((t) => !einzeln.some((e) => t.toLowerCase().includes(e))));
    }
    const da = kunden(text);
    if (da.length) gesperrt.add(nr);
    // Mitwirkende in Commit-Texten nennt Git selbst.
    if (!(art === 'text' && /^\s*(?:Co-Authored|Signed-off)-By:/i.test(text))) {
      for (const f of da) melde('FEHLER', `${f.was} (Spalte ${f.spalte}, Wert nicht angezeigt)`, nr, [null], 'kunde');
      if (naechste && naechste.nr === nr + 1) {
        const rest = nurAnfang(naechste.text.replace(PREFIX, ''), UMBRUCH);
        const ende = nurEnde(text.trimEnd(), UMBRUCH);
        const beide = [...new Set(kunden(`${ende} ${rest}`).map((f) => f.was))];
        const einzeln = beide.length ? new Set([...da, ...kunden(naechste.text)].map((f) => f.was)) : null;
        const neu = beide.filter((w) => !einzeln.has(w));
        for (const w of neu) melde('FEHLER', `${w} (umbrochen, Wert nicht angezeigt)`, nr, [null], 'kunde');
        if (neu.length) gesperrt.add(nr).add(naechste.nr);
      }
    }
    if (art === 'pfad') return;
    const kurz = (t) => [t.sort((a, b) => a.length - b.length)[0]];
    if (!/\d/.test(text)) return;
    const preis = suche(THEME_JS.test(datei) ? PREIS : [...PREIS, ...PREIS_EK_KLEIN], text, listen.ausnahmen);
    if (preis.length && !frei('preis', text)) melde('PREIS', 'Einkaufspreis oder Satz mit Betrag', nr, kurz(preis), 'preis');
    const konto = KONTO_VORAB.test(text) ? suche(KONTO, text, []) : [];
    if (konto.length) melde('FEHLER', 'Nummer des Werbe- oder Haendlerkontos (Wert nicht angezeigt)', nr, [null], 'konto');
    if (!preis.length && !THEME_JS.test(datei) && KALKULATION_VORAB.test(text) && !frei('kalkulation', text)) {
      const kalk = suche(KALKULATION, text, listen.ausnahmen);
      if (kalk.length) melde('PREIS', 'Einkauf mit Faktor, Prozentsatz oder Aufschlag', nr, kurz(kalk), 'kalkulation');
    }
    if ((art === 'text' || DOKU.test(datei)) && !frei('zahlen', text)) {
      const zahlen = suche(ZAHLEN, text, []);
      if (zahlen.length) melde('HINWEIS', 'Umsatz, Bestellzahl oder Budget mit Zahl', nr, kurz(zahlen), 'zahlen');
    }
    if (art === 'datei' && TESTDATEI.test(datei)) melde('HINWEIS', 'Angebots- oder Rechnungsnummer im Test (erfunden? dann mit 9 beginnen)', nr, suche(NUMMER, text, []), 'testnummer');
    if (art === 'text' && !/^\s*Co-Authored-By:/i.test(text)) melde('HINWEIS', 'Modellkennung im Text', nr, suche(MODELL, text, []), 'modell');
  });
  if (art !== 'pfad' && (art === 'text' || /\.(?:md|csv)$/i.test(datei))) {
    for (const t of tabellen(zeilen, /\.csv$/i.test(datei))) {
      if (!frei('zahlen', t.kopfzeile)) melde('HINWEIS', 'Tabelle mit Umsatz, Bestellzahl oder Budget', t.nr, [gesperrt.has(t.kopfNr) ? null : `Spalte ${t.kopf}`], 'zahlen');
    }
  }
  return funde.map((f) => (f.text !== null && (gesperrt.has(f.nr) || kunden(f.text).length) ? { ...f, text: null } : f));
}

const ENDUNG = /\.(?:md|m?js|json|csv|txt|html|liquid|css|py|sh|ya?ml|pdf|png|jpe?g|webp|svg)$/i;
/** Pfad fuer die Ausgabe: Teile mit Kundendaten werden durch … ersetzt. */
function zeigePfad(p, listen) {
  const trifft = (t) => Boolean(listen.abgleich) && sucheKunden(t, listen.abgleich, glatt).length > 0;
  if (!trifft(p)) return p;
  const t = p.split('/').map((x) => (trifft(x) ? `…${x.match(ENDUNG)?.[0] ?? ''}` : x)).join('/');
  return trifft(t) ? '…' : t;
}

export const alsZeilen = (text) => String(text).split(/\r?\n/).map((t, i) => ({ nr: i + 1, text: t }));

// ---------------------------------------------------------------- Git

/** Hinzugefuegte Zeilen aus `git diff/show -U0`: Map Pfad -> [{ nr, text }]. Bei Merges (--cc) nur, was in keinem Elternteil steht. */
export function neueZeilen(diff) {
  const aus = new Map();
  let pfad = null; let nr = 0; let spalten = 1; let imBlock = false;
  for (const z of diff.split('\n')) {
    if (/^diff --(?:git|cc|combined) /.test(z)) { pfad = null; imBlock = false; continue; }
    const kopf = z.match(/^(@@+) .*?\+(\d+)(?:,\d+)? @@/);
    if (kopf) { spalten = kopf[1].length - 1; nr = Number(kopf[2]); imBlock = true; continue; }
    if (!imBlock) {
      if (z.startsWith('+++ ')) pfad = z.slice(4).replace(/\t$/, '').replace(/^"?b\//, '').replace(/"$/, '');
      continue;
    }
    const vorn = z.slice(0, spalten);
    if (!pfad || vorn.includes('-') || z.startsWith('\\')) continue;
    if (vorn === '+'.repeat(spalten)) {
      if (!aus.has(pfad)) aus.set(pfad, []);
      aus.get(pfad).push({ nr, text: z.slice(spalten).replace(/\r$/, '') });
    }
    nr += 1;
  }
  return aus;
}

const DIFF = ['-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'];
const macheGit = (cwd) => (...args) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] });

export function pruefeZweig({ cwd, listen, basis = BASIS }) {
  const git = macheGit(cwd);
  const versuch = (...a) => { try { return git(...a); } catch { return null; } };
  if (versuch('rev-parse', '--verify', '-q', `${basis}^{commit}`) === null) return { funde: [], commits: 0, ohneBasis: true };
  const wurzel = git('rev-parse', '--show-toplevel').trim();
  const funde = [];
  const pfade = (liste, wo) => funde.push(...liste.filter(Boolean).flatMap((p) => pruefeZeilen([{ nr: 0, text: p }], { art: 'pfad', ort: () => `Dateiname ${zeigePfad(p, listen)}${wo}`, listen })));
  // Ein Kommentar ERFUNDEN in der heutigen Fassung gilt auch fuer aeltere Commits: sonst bliebe der Zweig fuer immer rot.
  const erfunden = new Map();
  const istErfunden = (p) => {
    if (!erfunden.has(p)) { let t = ''; try { t = fs.readFileSync(path.join(wurzel, p), 'utf8'); } catch { /* geloescht */ } erfunden.set(p, t.includes(ERFUNDEN)); }
    return erfunden.get(p);
  };
  const dateien = (karte, wo) => {
    for (const [p, zeilen] of karte) {
      const f = pruefeZeilen(zeilen, { art: 'datei', datei: p, ort: (nr) => `${zeigePfad(p, listen)}:${nr}${wo}`, listen });
      funde.push(...f.map((x) => (x.stufe === 'PREIS' && istErfunden(p) ? { ...x, stufe: 'ERFUNDEN' } : x)));
    }
  };

  const zweig = versuch('symbolic-ref', '--short', '-q', 'HEAD')?.trim();
  if (zweig) funde.push(...pruefeZeilen([{ nr: 0, text: zweig }], { art: 'pfad', ort: () => 'Zweigname', listen }));
  const commits = git('rev-list', '--reverse', `${basis}..HEAD`).split('\n').filter(Boolean);
  for (const c of commits) {
    const wo = ` (Commit ${c.slice(0, 9)})`;
    funde.push(...pruefeZeilen(alsZeilen(git('show', '-s', '--format=%B', c).trimEnd()), { art: 'text', ort: (nr) => `Commit-Text ${c.slice(0, 9)}:${nr}`, listen }));
    dateien(neueZeilen(git('show', '--cc', '--format=', ...DIFF, c)), wo);
    pfade(git('diff-tree', '--root', '--no-commit-id', '--name-only', '--diff-filter=ACR', '-M', '-r', '-z', c).split('\0'), wo);
  }
  // Noch nicht eingecheckt: `pruefen` laeuft vor dem Commit.
  const offen = ' (nicht eingecheckt)';
  dateien(neueZeilen(git('diff', 'HEAD', ...DIFF)), offen);
  pfade(git('diff', 'HEAD', '--name-only', '--diff-filter=ACR', '-z').split('\0'), offen);
  const neu = git('ls-files', '--others', '--exclude-standard', '--full-name', '-z', ':/').split('\0').filter(Boolean);
  pfade(neu, offen);
  for (const p of neu) {
    let inhalt; try { inhalt = fs.readFileSync(path.join(wurzel, p)); } catch { continue; }
    if (!inhalt.subarray(0, 8000).includes(0)) dateien(new Map([[p, alsZeilen(inhalt.toString('utf8'))]]), offen);
  }
  return { funde, commits: commits.length, ohneBasis: false };
}

/** Alle eingecheckten Dateien in der Fassung der Arbeitskopie. */
export function pruefeBestand({ cwd, listen }) {
  const git = macheGit(cwd);
  const wurzel = git('rev-parse', '--show-toplevel').trim();
  const funde = [];
  const pfade = git('ls-files', '--full-name', '-z', ':/').split('\0').filter(Boolean);
  for (const p of pfade) {
    funde.push(...pruefeZeilen([{ nr: 0, text: p }], { art: 'pfad', ort: () => `Dateiname ${zeigePfad(p, listen)}`, listen }));
    let inhalt; try { inhalt = fs.readFileSync(path.join(wurzel, p)); } catch { continue; }
    if (inhalt.subarray(0, 8000).includes(0)) continue;
    const text = inhalt.toString('utf8');
    const f = pruefeZeilen(alsZeilen(text), { art: 'datei', datei: p, ort: (nr) => `${zeigePfad(p, listen)}:${nr}`, listen });
    funde.push(...(text.includes(ERFUNDEN) ? f.map((x) => (x.stufe === 'PREIS' ? { ...x, stufe: 'ERFUNDEN' } : x)) : f));
  }
  return { funde, dateien: pfade.length };
}

// ---------------------------------------------------------------- Ausgabe

const REGELN = { name: 'Lieferantenname', kunde: 'Kundendaten und eigene Nummern', konto: 'Werbe- oder Haendlerkonto', preis: 'Einkaufspreis', kalkulation: 'Einkauf mit Faktor', zahlen: 'Umsatz, Bestellzahl, Budget', testnummer: 'Nummer im Test', modell: 'Modellkennung' };

export function bericht({ funde, listen, was, ci, bestand = false }) {
  const z = [...listen.hinweise, ...(listen.abgleich?.hinweise || [])].map((h) => `HINWEIS ${h}`);
  if (!listen.namen.length) z.push('HINWEIS Namenspruefung uebersprungen: keine Namensliste. Geprueft sind nur die festen Muster.');
  const fehler = funde.filter((f) => f.stufe === 'FEHLER' || f.stufe === 'PREIS');
  const hinweise = funde.filter((f) => f.stufe === 'HINWEIS');
  const erfunden = funde.filter((f) => f.stufe === 'ERFUNDEN').length;
  const zeile = (wort) => (f) => `${wort}  ${ci && f.ort.startsWith('Dateiname') ? 'Dateiname' : f.ort}: ${f.was}${ci || f.text === null ? '' : ` – „${f.text}“`}`;
  const gekuerzt = (liste, wort) => {
    const max = bestand ? Infinity : ZEIGE_MAX;
    // Eine Fundliste des ganzen Bestands waere in einem oeffentlichen Protokoll eine Wegbeschreibung.
    if (!(bestand && ci)) z.push(...liste.slice(0, max).map(zeile(wort)));
    if (liste.length > max) z.push(`${wort}  … und ${liste.length - max} weitere`);
    if (bestand) for (const [r, name] of Object.entries(REGELN)) { const n = liste.filter((f) => f.regel === r).length; if (n) z.push(`${wort}  Bestand: ${n} × ${name}`); }
  };
  gekuerzt(fehler, 'FEHLER');
  gekuerzt(hinweise, 'HINWEIS');
  if (!ci && fehler.length + hinweise.length) z.push('HINWEIS Ausgabe nicht in PRs, Issues oder Kommentare kopieren: sie nennt die Fundstellen im Klartext.');
  if (erfunden) z.push(`HINWEIS ${erfunden} Betraege in Dateien, die als erfunden gekennzeichnet sind`);
  if (fehler.length) z.push('Vor dem Push: Stelle aendern und den Commit neu bauen. Schon gepusht: neuer Zweig ohne diese Commits, Inhaber informieren (docs/lessons/produktimport.md).');
  z.push(`Vertraulich-Guard: ${was}, ${listen.namen.length ? `${listen.anzahl} Namen` : 'ohne Namensliste'}, ${fehler.length} Fehler, ${hinweise.length} Hinweise${listen.abgleich?.kunden ? '' : ', ohne Kundenabgleich'}.`);
  return { text: z.join('\n'), exitCode: fehler.length ? 1 : 0 };
}

export function main(argv, { env = process.env, cwd = process.cwd() } = {}) {
  const ganz = argv.length === 1 && argv[0] === '--bestand';
  if (argv.length && !ganz && (argv[0] !== '--text' || argv.length !== 2)) return { text: 'Aufruf: npm run vertraulich:guard [-- --text <datei> | --bestand]', exitCode: 2 };
  const listen = ladeListen(env);
  const ci = Boolean(env.CI);
  if (ganz) {
    const { funde, dateien } = pruefeBestand({ cwd, listen });
    return bericht({ funde, listen, was: `Bestand mit ${dateien} Dateien geprueft`, ci, bestand: true });
  }
  if (argv.length) {
    let text;
    try { text = fs.readFileSync(path.resolve(env.INIT_CWD || cwd, argv[1]), 'utf8'); } catch { return { text: 'Datei nicht lesbar (Pfad pruefen)', exitCode: 2 }; }
    return bericht({ funde: pruefeZeilen(alsZeilen(text), { art: 'text', ort: (nr) => `Text:${nr}`, listen }), listen, was: 'Text geprueft', ci });
  }
  const { funde, commits, ohneBasis } = pruefeZweig({ cwd, listen });
  if (ohneBasis) {
    const fest = { ...listen, namen: [], abgleich: listen.abgleich && { ...listen.abgleich, namen: new Set(), mails: new Set(), telefone: new Set(), strassen: new Set(), nummern: new Map(), kunden: false } };
    const { funde: alle, dateien } = pruefeBestand({ cwd, listen: fest });
    const b = bericht({ funde: alle, listen: fest, was: `Bestand mit ${dateien} Dateien nur auf feste Muster geprueft`, ci, bestand: true });
    return { ...b, text: `HINWEIS Zweig nicht geprueft: ${BASIS} fehlt (flacher Klon, z. B. CI). Commits, Namen und Kundendaten prueft nur der eigene Rechner vor dem Push.\n${b.text}` };
  }
  return bericht({ funde, listen, was: `${commits} Commits und Arbeitskopie geprueft`, ci });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { text, exitCode } = main(process.argv.slice(2));
    console.log(text);
    process.exitCode = exitCode;
  } catch (e) {
    // Meldung und Stacktrace koennen Dateinamen oder Inhalte tragen; die Stelle im Skript genuegt zur Suche.
    const stelle = String(e?.stack).match(/vertraulich-(?:guard|privat)\.mjs:\d+/)?.[0] ?? 'unbekannt';
    console.log(`FEHLER Vertraulich-Guard abgebrochen (${e?.code ?? e?.name ?? 'Fehler'}, ${stelle}); nichts geprueft.`);
    process.exitCode = 1;
  }
}
