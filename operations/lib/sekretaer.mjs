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
import { berlinZeit, routinenStand } from './routinen.mjs';
import { leseStatus as leseZugaenge, statusPfad as zugaengePfad } from './zugaenge.mjs';
import { musterAutomatikDaten } from './muster-bestellautomatik.mjs';
import { bewerteMuster, bewerteCodex, letzteCodexLimits } from './ki-stand.mjs';
import { leseBestellExport, leseBestellExportMitStand, echteBestellungen, einkaufOffenErgebnis, istBezahlt } from './einkauf-offen.mjs';
import { offeneFreigaben, ausschreibungFristen } from './freigabe-liste.mjs';
import { leseVermerkStand } from './belegvermerke.mjs';

export { leseBestellExport };

/**
 * Ein Rhythmus fuer alles (Inhaber 2026-12-06), seit 2026-12-16 nur noch zwei Slots: Die Auswertung 09.-16.12. zeigte
 * 86 Nachrichten in 8 Tagen und keine Reaktion auf die Zwischenberichte (11/17 Uhr) und die Stoerungsmeldungen.
 * 8 Uhr = Tagesbericht (immer; einziger Ort fuer Stehendes und Technik), 14 Uhr = nur Neues. `bis` = erste Stunde,
 * in der der Slot nicht mehr nachgeholt wird (der Dienst laeuft stuendlich; ein verschlafener Lauf holt ihn noch nach).
 * Sonntag und 12-13 Uhr geht nichts raus - ausser einer echten Eskalation (SOFORT), und die nur 8-20 Uhr.
 */
export const SLOTS = Object.freeze([
  { stunde: 8, art: 'tag', bis: 12 },
  { stunde: 14, art: 'buendel', bis: 16 },
]);
export const WERKTAGE = Object.freeze([1, 2, 3, 4, 5, 6]);
export const RUHE_STUNDEN = Object.freeze([12, 13]);
export const TAGESBERICHT_AB_STUNDE = SLOTS[0].stunde;
/** SOFORT nur in diesen Stunden (von einschliesslich, bis ausschliesslich); nachts wartet es auf den Morgen. */
export const SOFORT_STUNDEN = Object.freeze({ von: 8, bis: 20 });
/** Ausschreibungsfristen, die ueberhaupt gemeldet werden (Tage bis zur Frist); SOFORT nur ab FRIST_SOFORT_TAGE. */
export const FRIST_MELDEN_TAGE = 3;
/** Frist in weniger als 24 Stunden = "heute" (tage <= 0). */
export const FRIST_SOFORT_TAGE = 0;
/** Ein Dienst gilt erst nach zwei Fehllaeufen hintereinander als gestoert (Entprellung gegen Flattern)... */
export const DIENST_ENTPRELLUNG_LAEUFE = 2;
/**
 * ...und steht mit Dauer im Bericht, wenn er laenger als so viele Stunden gestoert ist. Nie SOFORT an den Inhaber
 * (16.12.2026); der Schluessel heisst deshalb `dienst:<id>:lange` (bis 23.12.2026 irrefuehrend `:sofort`). Den
 * schnellen Weg fuer die Technik geht der Technik-Alarm (operations/lib/technik-alarm.mjs) an seinen eigenen Empfaenger.
 */
export const DIENST_SOFORT_STUNDEN = 3;
export const TELEGRAM_MAX_ZEICHEN = 4000;
export const TELEGRAM_ZEITLIMIT_MS = 20_000;
/** Hoechstlaenge einer Abschnittszeile aus den Modulen (Bestell-Assistent, Versand, Zuschnitt). */
const MAX_ZEILE = 200;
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
    bestellungen: probiere(() => (deps.bestellungen || (() => leseBestellExportMitStand(privat)))()),
    freigaben: probiere(() => (deps.freigaben || (() => offeneFreigaben(privat, jetzt)))()),
    ausschreibungen: probiere(() => (deps.ausschreibungen || (() => ausschreibungFristen(privat, jetzt, FRIST_MELDEN_TAGE)))()),
    // Belegvermerke des Postfach-Dienstes (operations/lib/belegvermerke.mjs): nur Zahlen.
    belegvermerke: probiere(() => (deps.belegvermerke || (() => leseVermerkStand(privat)))()),
  };
}

// --- Bewerten ---------------------------------------------------------------

const MUSTER_TEXT = {
  aus: 'Musterautomatik ist aus',
  hinweis: 'Musterautomatik meldet einen Hinweis (im Control Center lesen)',
};

/** Bezahlte Vorgangsnummern, nach `ab` angelegt, aelteste zuerst. */
const bezahlteNummern = (echt, ab = -Infinity) => echt
  .filter(x => istBezahlt(x) && Date.parse(x.datum) > ab)
  .sort((p, q) => Date.parse(p.datum) - Date.parse(q.datum))
  .map(x => x.name);

/** "Neu bezahlt" schaut hoechstens so viele Tage zurueck (Anlagedatum) ... */
export const NEU_BEZAHLT_TAGE = 30;
/** ... und merkt sich so viele schon gemeldete Nummern (zuletzt.bestellungenGemeldet). */
export const GEMELDET_MAX = 300;

/**
 * Bestellungen: neu bezahlte und Bestellungen mit offenem/ungeklaertem Einkauf. Mit `gemeldet` (Nummern, die schon in
 * einem Bericht standen) zaehlt jede bezahlte Bestellung der letzten NEU_BEZAHLT_TAGE, die noch nicht gemeldet ist -
 * egal wann sie angelegt wurde (Vorkasse, Sync-Verzug). Ohne `gemeldet` (alter Stand) gilt das Anlagedatum nach `seit`.
 */
export function bewerteBestellungen(export_, { jetzt = new Date(), seit, gemeldet = null }) {
  // Dieselbe Ermittlung wie in der Freigabe-Liste (einkauf-offen.mjs): keine zweite Logik.
  const echt = echteBestellungen(export_, { jetzt });
  const schon = Array.isArray(gemeldet) ? new Set(gemeldet) : null;
  const zeit = schon ? jetzt.getTime() - NEU_BEZAHLT_TAGE * 86_400_000 : Date.parse(seit);
  const neu = bezahlteNummern(echt, zeit).filter(name => !schon?.has(name));
  const ergebnis = einkaufOffenErgebnis(echt);
  const einkaufOffen = ergebnis.bestellungen.map(x => x.name);
  // Der Hinweis steht nur im Rueckgabewert, wenn der Export keinen Zahlstatus kennt (alter Export).
  return { neu, einkaufOffen, ...(ergebnis.hinweis ? { einkaufHinweis: ergebnis.hinweis } : {}) };
}

/**
 * Entprellung eines gestoerten Dienstes (ok:false), gemeinsam fuer Sekretaer und Stand-Datei: ein Fehllauf allein ist
 * keine Stoerung; zwei Laeufe hintereinander (gezaehlt an der Status-`zeit`) oder mehr als DIENST_SOFORT_STUNDEN schon.
 * `vorher` = gemerkter Eintrag {seit, laeufe, zeit}; nach einem Erfolg wird er nicht weitergefuehrt (Zaehler von vorn).
 */
export function entprelle(r, vorher, jetzt = new Date()) {
  const neuerLauf = !vorher || !r.zeit || vorher.zeit !== r.zeit;
  const laeufe = (Number(vorher?.laeufe) || 0) + (neuerLauf ? 1 : 0);
  const seit = vorher?.seit && Number.isFinite(Date.parse(vorher.seit)) ? vorher.seit : jetzt.toISOString();
  const std = (jetzt.getTime() - Date.parse(seit)) / 3_600_000;
  return { eintrag: { seit, laeufe, zeit: r.zeit || null }, std, gestoert: std >= DIENST_SOFORT_STUNDEN || laeufe >= DIENST_ENTPRELLUNG_LAEUFE };
}

/** Befunde, bei denen der Inhaber nichts tun kann oder muss: nie eigener Anlass, nur eine Zeile im Tagesbericht. */
const TECHNIK = /^(dienst|stumm|quelle|muster|codex):/;

const nummern = liste => {
  const zeigen = liste.slice(0, MAX_NUMMERN).join(', ');
  return liste.length > MAX_NUMMERN ? `${zeigen} und ${liste.length - MAX_NUMMERN} weitere` : zeigen;
};

/**
 * Befunde = Dinge, die der Inhaber wissen muss; jeder hat einen stabilen `key` (ohne Zustandsart, ohne Mengen:
 * eine kleine Aenderung macht einen Befund nicht "neu"), `sofort` (nur echte Eskalation: Frist in weniger als 24 h),
 * `technik` (Dienste, Quellen, KI-Staende: nur im Tagesbericht, zusammengefasst) und `neu` (noch nie in einem Bericht gezeigt). Alles andere wartet auf den
 * naechsten Slot; Stehendes steht nur im Tagesbericht um 8 Uhr, mit Alter.
 * `neueBestellungen` sind bezahlte Bestellungen, die noch in keinem Bericht standen: Info, kein Befund.
 * `bezahlteBestellungen` (alle bezahlten Nummern, null bei unlesbaren Bestelldaten) braucht schreibeZuletzt.
 * `dienstZustand` (aus `dienst-zustand.json`) traegt die Entprellung: {id: {seit, laeufe, zeit}}.
 */
export function bewerte(sammlung, { jetzt = new Date(), zuletzt = null, dienstZustand = {} } = {}) {
  const bekannt = bekanntMap(zuletzt);
  const befunde = [];
  const neuerDienstZustand = {};
  const add = (key, text, sofort = false) => befunde.push({ key, text, sofort, neu: !bekannt.has(key), ...(TECHNIK.test(key) ? { technik: true } : {}) });
  const quelleFehlt = (name) => add(`quelle:${name}`, `${name}: nicht lesbar`);

  const z = sammlung.zugaenge;
  if (z.fehler) quelleFehlt('Zugänge');
  else for (const e of Object.values(z.daten?.zugaenge || {})) {
    if (e?.zustand === 'rot') add(`zugang:${e.id}`, `Anmeldung nötig: ${e.name}. ${e.handgriff || ''}`.trim());
  }

  const d = sammlung.dienste;
  if (d.fehler) quelleFehlt('Dienste');
  else for (const r of d.daten || []) {
    if (DIENSTE_UEBERSPRINGEN.has(r.id)) continue;
    const art = /^[a-z0-9-]{1,30}$/.test(r.art || '') ? ` (${r.art})` : '';
    if (r.ok === false) {
      const { eintrag, std, gestoert } = entprelle(r, dienstZustand?.[r.id], jetzt);
      neuerDienstZustand[r.id] = eintrag;
      if (!gestoert) continue;
      if (std >= DIENST_SOFORT_STUNDEN) add(`dienst:${r.id}:lange`, `Dienst seit ${Math.floor(std)} Std. gestört: ${r.titel}${art}`);
      else add(`dienst:${r.id}`, `Dienst gestört: ${r.titel}${art}`);
    } else if (r.stumm) {
      const std = r.stummSeit ? Math.max(1, Math.round((jetzt.getTime() - Date.parse(r.stummSeit)) / 3_600_000)) : null;
      add(`stumm:${r.id}`, `${r.leer ? 'Dienst läuft, verarbeitet aber nichts' : 'Dienst stumm'}: ${r.titel}${std ? ` (seit ${std} Std.)` : ''}`);
    }
  }

  const m = sammlung.muster;
  if (m.fehler) add('muster:unlesbar', 'Musterautomatik-Stand nicht lesbar');
  else {
    let g;
    try { g = bewerteMuster(m.daten, jetzt); } catch { g = { ok: false, art: 'unlesbar' }; }
    if (!g.ok) {
      const text = MUSTER_TEXT[g.art] || (g.art === 'unlesbar' ? 'Musterautomatik-Stand nicht lesbar' : g.meldung);
      add(`muster:${g.art}`, String(text).slice(0, 160));
    }
  }

  const c = sammlung.codex;
  const cg = bewerteCodex(c.fehler ? null : c.daten, jetzt);
  if (!cg.ok) add(`codex:${cg.art}`, String(cg.meldung).slice(0, 200));

  let neueBestellungen = [];
  // null = Bestelldaten in diesem Lauf nicht auswertbar: dann merkt schreibeZuletzt nichts als gemeldet.
  let bezahlteBestellungen = null;
  const b = sammlung.bestellungen;
  if (b.fehler || !b.daten) add('quelle:bestellungen', 'Bestellungen: Bestelldaten nicht lesbar (Sync-Dienst prüfen)');
  else {
    const ab = zuletzt?.bestellungenSeit || zuletzt?.am;
    const seit = ab && Number.isFinite(Date.parse(ab)) ? ab : new Date(jetzt.getTime() - 86_400_000).toISOString();
    let r;
    try { r = bewerteBestellungen(b.daten, { jetzt, seit, gemeldet: zuletzt?.bestellungenGemeldet ?? null }); } catch { r = null; }
    if (!r) add('quelle:bestellungen', 'Bestellungen: Bestelldaten nicht lesbar (Sync-Dienst prüfen)');
    else {
      neueBestellungen = r.neu;
      try { bezahlteBestellungen = bezahlteNummern(echteBestellungen(b.daten, { jetzt })); } catch { bezahlteBestellungen = null; }
      // Schluessel ohne Nummernmenge: nur die Anzahl im Text aendert sich, der Befund bleibt derselbe.
      if (r.einkaufOffen.length) add('einkauf:offen', `Einkauf offen/ungeklärt: ${r.einkaufOffen.length} Bestellung(en), ${nummern(r.einkaufOffen)}`);
      if (r.einkaufHinweis) add('einkauf:zahlstatus', `Einkauf: ${r.einkaufHinweis}`);
    }
  }

  // Freigabe-Liste: nur Anzahl, nie Inhalte (der Bericht geht per Telegram raus). Schluessel stabil, das Alter
  // zaehlt der Bericht ("seit n Tagen"); eine neue Nummer macht den Befund nicht neu.
  const f = sammlung.freigaben;
  if (f?.fehler) add('quelle:freigaben', 'Freigaben: Liste nicht lesbar (im Control Center unter Entscheidungen prüfen)');
  else if (f?.daten) {
    const offen = (f.daten.offen || []).map(v => v.nummer).filter(n => /^F-[0-9a-f]{6}$/.test(String(n))).sort();
    if (f.daten.fehler?.length) add('quelle:freigaben', 'Freigaben: Liste unvollständig (im Control Center unter Entscheidungen prüfen)');
    if (offen.length) add('freigaben:offen', `Freigaben offen: ${offen.length}`);
    // Vertretung: uebernommen, aber liegen geblieben - nur die Anzahl, kein Name (der Bericht geht per Telegram raus).
    const liegt = (f.daten.offen || []).filter(v => v.zustaendig?.liegt).map(v => v.nummer).filter(n => /^F-[0-9a-f]{6}$/.test(String(n)));
    if (liegt.length) add('freigaben:liegt', `Übernommen, aber liegen geblieben: ${liegt.length} – bitte jemand anderes übernehmen`);
  }

  // Ausschreibungsfristen in wenigen Tagen: nur die Nummer (dieselbe wie in der Freigabe-Liste), nie der Titel.
  // Der Schluessel haengt nur an der Nummer; SOFORT nur bei Frist in weniger als 24 Stunden (eigener Schluessel).
  const a = sammlung.ausschreibungen;
  if (a?.fehler) quelleFehlt('Ausschreibungen');
  else for (const fr of a?.daten || []) {
    if (!/^F-[0-9a-f]{6}$/.test(String(fr.nummer)) || !Number.isInteger(fr.tage)) continue;
    const wann = fr.tage <= 0 ? 'heute' : `in ${fr.tage} ${fr.tage === 1 ? 'Tag' : 'Tagen'}`;
    const sofort = fr.tage <= FRIST_SOFORT_TAGE;
    add(sofort ? `frist:${fr.nummer}:sofort` : `frist:${fr.nummer}`, `Ausschreibung: Frist ${wann} (${fr.nummer})`, sofort);
  }
  return { befunde, neueBestellungen, bezahlteBestellungen, belegZeile: belegZeile(sammlung.belegvermerke?.daten, jetzt), dienstZustand: neuerDienstZustand };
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

// --- Abschnitte aus den Modulen (Bestell-Assistent, Versand, Zuschnitt, Posteingang) -------------

const kuerze = t => String(t).replace(/\s+/g, ' ').trim().slice(0, MAX_ZEILE);

/** Zeilen aus einer Liste (Strings oder Objekte mit `zeile`); `sofort`/`eskalation`/`kundeWartet` = echte Eskalation. */
export function zeilenAus(x) {
  const liste = Array.isArray(x) ? x : (x && typeof x === 'object' && 'zeile' in x ? [x] : []);
  const aus = [];
  for (const i of liste) {
    const text = typeof i === 'string' ? i : i?.zeile;
    if (typeof text !== 'string' || !text.trim()) continue;
    aus.push({ zeile: kuerze(text), sofort: typeof i === 'object' && (i.sofort === true || i.eskalation === true || i.kundeWartet === true) });
  }
  return aus;
}
const anzahl = x => (Array.isArray(x) ? x.length : Number.isFinite(Number(x)) ? Math.max(0, Math.floor(Number(x))) : 0);
const ohneDoppelte = zeilen => zeilen.filter((z, i) => zeilen.findIndex(y => y.zeile === z.zeile) === i);

/**
 * Module kommen in parallelen PRs: fehlt eins (oder wirft es), bleibt der Abschnitt still weg - wie `ladeFreigaben`
 * in stand-datei.mjs. `deps.module.<name>` ersetzt den dynamischen Import (Tests).
 */
async function ladeModul(name, deps) {
  if (deps.module && name in deps.module) return deps.module[name] || null;
  try {
    if (name === 'bestellAssistent') return await import('./bestell-assistent.mjs');
    if (name === 'versand') return await import('./versand-vorbereitung.mjs');
    if (name === 'zuschnitt') return await import('./zuschnitt-bitte.mjs');
    if (name === 'kunden') return await import('./kunden-nachhaken.mjs');
    if (name === 'montage') return await import('./montage-check.mjs');
    if (name === 'whatsapp') return await import('./whatsapp-antworten.mjs');
  } catch { /* Modul noch nicht in main */ }
  return null;
}
/**
 * Echte Rueckgabeformen der Module in Zeilen uebersetzen (Stand 06.12.2026). Bereits fertige Zeilen ({zeile})
 * bleiben unveraendert, damit Tests und kuenftige Module mit `zeile` weiter gehen.
 */
export function bestellZeile(v) {
  if (!v || typeof v !== 'object') return null;
  if (typeof v.zeile === 'string') return v.zeile;
  const kopf = [v.kennung, v.bestellnummer, `${(v.positionen || []).length} Pos.`].filter(Boolean).join(' · ');
  if (v.nurHinweis) return `${kopf} · ${v.lieferantName || 'Lieferant'}: bitte selbst bestellen${v.grundHinweis ? ` (${String(v.grundHinweis).slice(0, 80)})` : ''} – „${v.kennung} selbst“`;
  const [o1, ...alt] = v.optionen || [];
  if (!o1) return null;
  return `${kopf} · ${v.lieferantName || 'Lieferant'}: ${o1.label}${alt.length ? ` · sonst ${alt.map(o => `${o.nr}) ${o.label}`).join(' ')}` : ''}`;
}
const EINHEIT = { stueck: 'Stück', lfm: 'lfm', m2: 'm²', paket: 'Paket' };
const tagMonat = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit' }) : null; };
/** Eine Position lesbar, ohne Kundendaten: Menge, Artikel, Farbe, Mass, Einfassung, Artikelnummer, Hersteller. */
function positionZeile(p, lieferantName = '') {
  // Hersteller nur, wenn er nicht der Lieferant selbst ist (sonst steht derselbe Name zweimal da).
  const erstesWort = t => String(t || '').toLowerCase().match(/[a-zäöüß]{3,}/)?.[0] || '';
  const hersteller = p?.hersteller && erstesWort(p.hersteller) !== erstesWort(lieferantName) ? p.hersteller : null;
  const menge = p?.menge != null ? `${p.menge} ${EINHEIT[p.einheit] || p.einheit || ''}`.trim() : null;
  return [menge ? `${menge} ${p.titel || 'Artikel'}` : (p?.titel || 'Artikel'), p?.farbe, p?.mass, p?.einfassung,
    p?.artikelnummer ? `Art. ${p.artikelnummer}` : null, hersteller ? `Hersteller ${hersteller}` : null].filter(Boolean).join(' · ');
}
/** Wegbeschreibung einer Option, mit Abholort, wenn die Mail einen nennt. */
function wegText(o, v = null) {
  const ort = (o?.mails || []).map(m => m.abholort).find(Boolean);
  // "(fuer den Kettler)" nur bei Massware - eine Sockelleiste geht nicht zum Kettler.
  const fuerKettler = /Kettler/.test(o?.label || '') && (v?.positionen || []).some(p => p?.mass) ? ' (für den Kettler)' : '';
  if (o?.weg === 'abholung') return `Abholung${ort ? ` ${ort}` : ' beim Lieferanten'}${fuerKettler}`;
  return o?.label;
}
/**
 * Ein Bestellvorschlag als Block, so dass er im Chat ohne Shopify entschieden werden kann (Inhaber 06.12.2026):
 * Kopf, je Position eine Zeile, Vorschlag mit Grund, Alternativen, ggf. Abgleich mit dem guenstigeren Lieferanten.
 * Jede Zeile beginnt mit der Kennung (B3), damit sie einzeln verstaendlich bleibt. Nie Kunde, Anschrift, Telefon, Preis.
 */
export function bestellZeilen(v) {
  if (!v || typeof v !== 'object') return [];
  if (typeof v.zeile === 'string') return [v.zeile];
  const k = v.kennung || '';
  const pos = v.positionen || [];
  const datum = tagMonat(v.datum);
  const kopf = [k, v.bestellnummer, v.lieferantName || 'Lieferant', datum ? `vom ${datum}` : null, `${pos.length} Position${pos.length === 1 ? '' : 'en'}`].filter(Boolean).join(' · ');
  const zeilen = [];
  const [o1, ...alt] = v.optionen || [];
  if (v.nurHinweis) zeilen.push(`${kopf} – selbst bestellen${v.grundHinweis ? `: ${v.grundHinweis}` : ''} („${k} selbst“)`);
  else if (o1) zeilen.push(kopf);
  else return [];
  pos.slice(0, 4).forEach((p, i) => zeilen.push(`${k} · ${pos.length > 1 ? `Pos. ${i + 1}: ` : ''}${positionZeile(p, v.lieferantName)}`));
  if (pos.length > 4) zeilen.push(`${k} · und ${pos.length - 4} weitere Position(en)`);
  if (!v.nurHinweis) {
    zeilen.push(`${k} · Vorschlag 1) ${wegText(o1, v)}${o1.grund ? ` – ${o1.grund.replace(/^Standardweg:\s*/, '')}` : ''}`);
    if (alt.length) zeilen.push(`${k} · sonst ${alt.map(o => `${o.nr}) ${wegText(o, v)}`).join(' · ')}`);
  }
  for (const a of v.abgleich || []) zeilen.push(`${k} · ${a}`);
  return zeilen;
}
function entscheidenAbschnitt(b, aktiv) {
  const liste = [...(b.neu || []), ...(b.offen || [])];
  const zeilen = [];
  const gezeigt = [];
  for (const v of liste) {
    const block = zeilenAus(bestellZeilen(v).map(t => ({ zeile: t, sofort: v.sofort === true })));
    if (!block.length) continue;
    for (const z of block) z.gruppe = v.kennung || v.schluessel || null;
    for (const z of block.slice(1)) z.unter = true;
    zeilen.push(...block);
    // Nur echte Vorschlaege (mit Fingerabdruck) werden nach dem Senden als gezeigt markiert - am Kopf erkannt.
    if (v.schluessel) gezeigt.push({ zeile: block[0].zeile, vorschlag: v });
  }
  if (gezeigt.length) {
    zeilen.push({ zeile: kuerze(`Antwort: „B3 ja“ (Vorschlag), „B3 2“ (Alternative), „B3 selbst“, „B3 später“, Mail vorher ansehen: „B3 mail“${aktiv === false ? ' – automatisches Bestellen ist noch aus, ich merke mir nur „selbst“/„später“' : ''}`), sofort: false, hilfe: true });
  }
  return { zeilen: ohneDoppelte(zeilen), erledigt: anzahl(b.erledigt), gezeigt };
}
function versandAbschnitt(v) {
  if (v.veraltet) return { zeilen: [], gebucht: anzahl(v.gebucht) };
  const heute = v.heute ?? v.heuteVersenden;
  const wartet = v.wartet ?? v.wartetAufNummer;
  const zeilen = [...zeilenAus((v.probleme || []).map(p => ({ zeile: p.zeile, sofort: true }))), ...zeilenAus(heute), ...zeilenAus(wartet)];
  if (zeilenAus(heute).length || zeilenAus(wartet).length) zeilen.push({ zeile: 'Nummer zurück: „V3 GLS 12345678901“, „V3 Spedition 777“ oder „V3 abgeholt“', sofort: false, hilfe: true });
  return { zeilen: ohneDoppelte(zeilen), gebucht: anzahl(v.gebucht) };
}
function zuschnittAbschnitt(z) {
  const offen = Array.isArray(z.offen) ? z.offen
    : (z.offenUnklar || []).map(o => ({ zeile: `${o.bestellung}: Zuschnitt-Mail ${o.grund}` }));
  return { zeilen: ohneDoppelte(zeilenAus(offen)), gesendet: anzahl(z.gesendetHeute) };
}

async function rufe(modul, funktion, privat, jetzt) {
  if (typeof modul?.[funktion] !== 'function') return null;
  try { return (await modul[funktion](privat, jetzt)) ?? null; } catch { return null; }
}

/** Ein Satz zum Posteingang, nur wenn Antworten des Inhabers noch in Arbeit sind (die Liste kommt als eigene Nachricht). */
export function posteingangZeile(privat) {
  const lies = (datei) => { try { return JSON.parse(fs.readFileSync(path.join(sekretaerDir(privat), 'posteingang', datei), 'utf8')); } catch { return null; } };
  // `aufgegeben` = nach drei Versuchen beendet, wird nicht mehr bearbeitet.
  const offen = (lies('antworten.json') || []).filter(a => !a.erledigt && !a.aufgegeben).length;
  return offen ? `Posteingang: ${offen} Antwort(en) von dir werden erledigt` : null;
}

/** Eine Zeile zum Notizbuch fuer den Tagesbericht (die ganze Liste kommt nur montags oder auf „Notizen“). */
export function notizbuchZeile(privat) {
  let daten;
  try { daten = JSON.parse(fs.readFileSync(path.join(sekretaerDir(privat), 'notizen', 'notizbuch.json'), 'utf8')); } catch { return null; }
  const n = (daten?.eintraege || []).filter(e => !e.erledigtAm && e.art !== 'erinnerung').length;
  return n ? `Notizbuch: ${n} offen („Notizen“ zeigt sie)` : null;
}

/**
 * @returns {Promise<{ entscheiden, versand, zuschnitt, posteingang }>} je Abschnitt null (Modul fehlt) oder
 *   { zeilen: [{ zeile, sofort }], ...Zaehler }
 */
export async function sammleAbschnitte({ privat, jetzt = new Date() }, deps = {}) {
  const [ba, ve, zu, ku, mo, wa] = await Promise.all([ladeModul('bestellAssistent', deps), ladeModul('versand', deps), ladeModul('zuschnitt', deps), ladeModul('kunden', deps), ladeModul('montage', deps), ladeModul('whatsapp', deps)]);
  const [b, v, z, k, m, w] = await Promise.all([
    rufe(ba, 'vorschlaegeFuerBericht', privat, jetzt),
    rufe(ve, 'versandFuerBericht', privat, jetzt),
    rufe(zu, 'zuschnittFuerBericht', privat, jetzt),
    rufe(ku, 'nachhakenFuerBericht', privat, jetzt),
    rufe(mo, 'montageFuerBericht', privat, jetzt),
    rufe(wa, 'offeneFuerBericht', privat, jetzt),
  ]);
  let aktivBestellen = null;
  try { aktivBestellen = typeof ba?.leseKonfig === 'function' ? ba.leseKonfig(privat).aktiv === true : null; } catch { aktivBestellen = null; }
  let posteingang = null;
  try { posteingang = (deps.posteingang || (() => posteingangZeile(privat)))(); } catch { posteingang = null; }
  let notizen = null;
  try { notizen = (deps.notizen || (() => notizbuchZeile(privat)))(); } catch { notizen = null; }
  return {
    // Kunden, deren WhatsApp noch niemand beantwortet hat (whatsapp-antworten.mjs) - steht immer ganz oben.
    whatsapp: w?.zeilen?.length ? { zeilen: zeilenAus(w.zeilen) } : null,
    entscheiden: b && !b.veraltet ? entscheidenAbschnitt(b, aktivBestellen) : null,
    versand: v ? versandAbschnitt(v) : null,
    zuschnitt: z ? zuschnittAbschnitt(z) : null,
    // Nur im Tagesbericht (8 Uhr), siehe baueBericht - Kunden mit Stufe nachhaken/problem.
    nachhaken: k?.zeilen?.length ? { zeilen: zeilenAus(k.zeilen) } : null,
    // Montage-Check (montage-check.mjs): nur Luecken vor Kundenterminen, ebenfalls nur im Tagesbericht.
    montage: m?.zeilen?.length ? { zeilen: zeilenAus(m.zeilen) } : null,
    posteingang,
    notizen,
  };
}

const ABSCHNITTE = [
  ['whatsapp', 'WhatsApp offen'],
  ['montage', 'Termin bald – fehlt noch'],
  ['entscheiden', 'Zu entscheiden'],
  ['versand', 'Heute versenden'],
  ['zuschnitt', 'Zuschnitt'],
  ['nachhaken', 'Kunden nachhaken'],
];
const alleZeilen = abschnitte => ABSCHNITTE.flatMap(([k]) => abschnitte?.[k]?.zeilen || []);
// Die Morgenliste (nachhaken) steht nur im Tagesbericht und ist nie selbst ein Grund, zwischendurch zu senden.
const NUR_TAGESBERICHT = new Set(['nachhaken', 'montage']);
const sendeZeilen = abschnitte => ABSCHNITTE.filter(([k]) => !NUR_TAGESBERICHT.has(k)).flatMap(([k]) => abschnitte?.[k]?.zeilen || []);

// --- Entscheiden und Formatieren ----------------------------------------------

/** Schluessel -> Datum des ersten Berichts, der den Befund zeigte. Alte `schluessel` (vor 06.12.) zaehlen als gesehen. */
export function bekanntMap(zuletzt) {
  const map = new Map();
  const alt = zuletzt?.am && Number.isFinite(Date.parse(zuletzt.am)) ? berlinZeit(new Date(zuletzt.am)).datum : null;
  for (const k of zuletzt?.schluessel || []) map.set(k, alt);
  for (const [k, d] of Object.entries(zuletzt?.gesehen || {})) map.set(k, d);
  return map;
}
const tageZwischen = (von, bis) => (von && bis ? Math.max(0, Math.round((Date.parse(bis) - Date.parse(von)) / 86_400_000)) : 0);

/** Ist die Abschnittszeile seit dem letzten Bericht neu? */
const zeileNeu = (z, zuletzt) => !(zuletzt?.zeilen || []).includes(z.zeile);

/**
 * Wann geht etwas raus? Hoechstens eine Nachricht je Slot (SLOTS), Mo-Sa, nie 12-13 Uhr, nie nachts.
 * SOFORT geht von 8 bis 20 Uhr, aber nur bei echter Eskalation: ein neuer Befund mit `sofort` (Frist in weniger als
 * 24 Stunden) oder eine neue Abschnittszeile mit `sofort`/`kundeWartet`.
 * Slot 8 Uhr = Tagesbericht (immer); 14 Uhr = nur bei Neuem (Technik zaehlt nicht). `--erzwingen` ignoriert alles.
 */
export function entscheide({ jetzt = new Date(), zuletzt = null, befunde = [], abschnitte = null, erzwingen = false }) {
  if (erzwingen) return { senden: true, art: 'tag' };
  const z = berlinZeit(jetzt);
  const bekannt = bekanntMap(zuletzt);
  const neueBefunde = befunde.filter(b => !b.technik && !bekannt.has(b.key));
  // Hilfezeilen („Antwort: B3 ja …“) sind nie selbst ein Grund zu senden.
  const neueZeilen = sendeZeilen(abschnitte).filter(x => !x.hilfe && zeileNeu(x, zuletzt));
  const eskalation = z.stunde >= SOFORT_STUNDEN.von && z.stunde < SOFORT_STUNDEN.bis && (neueBefunde.some(b => b.sofort === true) || neueZeilen.some(x => x.sofort));
  const erledigt = zuletzt?.slots?.datum === z.datum ? zuletzt.slots.stunden || [] : [];
  const faellig = WERKTAGE.includes(z.wochentag) && !RUHE_STUNDEN.includes(z.stunde);
  const slot = faellig ? SLOTS.find(s => z.stunde >= s.stunde && z.stunde < s.bis && !erledigt.includes(s.stunde)) : null;
  // Faellt eine Eskalation mit dem Tagesbericht oder dem 14-Uhr-Buendel zusammen, ist es dieses eine Buendel (mit der
  // Eskalation darin); sonst geht sie allein als SOFORT raus und bedient keinen Slot.
  if (eskalation) return slot && ['tag', 'buendel'].includes(slot.art) ? { senden: true, art: slot.art, slot: z.stunde } : { senden: true, art: 'sofort' };
  if (!WERKTAGE.includes(z.wochentag)) return { senden: false, grund: 'Sonntag: nur Eskalation' };
  if (RUHE_STUNDEN.includes(z.stunde)) return { senden: false, grund: 'Ruhezeit 12–13 Uhr' };
  if (!slot) return { senden: false, grund: z.stunde < SLOTS[0].stunde || z.stunde >= SLOTS.at(-1).bis ? 'außerhalb der Berichtszeiten' : 'Slot schon bedient oder nicht fällig' };
  // `slot` = aktuelle Stunde: schreibeZuletzt markiert damit alle Slots bis hierher als bedient (auch beim Nachholen).
  if (slot.art === 'tag') return { senden: true, art: 'tag', slot: z.stunde };
  if (slot.art === 'buendel' && (neueBefunde.length || neueZeilen.length)) return { senden: true, art: 'buendel', slot: z.stunde };
  return { senden: false, grund: 'kein neuer Befund' };
}

const seitText = n => (n <= 0 ? 'seit heute' : n === 1 ? 'seit 1 Tag' : `seit ${n} Tagen`);

/**
 * Baut den Bericht. Reihenfolge: 1) Zu entscheiden, 2) Heute versenden, 3) Zuschnitt, 4) Posteingang, 5) Stoerungen
 * (neue Befunde), 6) Stehendes (nur Tagesbericht, mit Alter), 7) Technik (nur Tagesbericht, eine Zeile). Davor, falls
 * vorhanden, WhatsApp offen. Je Art: sofort = nur Eskalation; tag = alles; buendel = nur Neues.
 * @returns {{ text, keys, zeilen }} text ohne Kuerzung (zum Senden mit `teile` zerlegen); keys/zeilen = was gezeigt wurde
 */
export function baueBericht({ befunde = [], neueBestellungen = [], belegZeile = null, abschnitte = null, zuletzt = null, art = 'tag', link = null, jetzt = new Date() }) {
  const bekannt = bekanntMap(zuletzt);
  const z = berlinZeit(jetzt);
  const [, mm, tt] = z.datum.split('-');
  const nurNeu = art !== 'tag';
  const gezeigteKeys = [];
  const gezeigteZeilen = [];
  const bloecke = [];
  let punkte = 0;

  for (const [k, titel] of ABSCHNITTE) {
    // Morgenliste: einmal am Tag im Tagesbericht, nie in Zwischenberichten oder SOFORT.
    if (NUR_TAGESBERICHT.has(k) && art !== 'tag') continue;
    const alle = abschnitte?.[k]?.zeilen || [];
    let zeilen = alle.filter(x => !x.hilfe);
    if (art === 'sofort') zeilen = zeilen.filter(x => x.sofort && zeileNeu(x, zuletzt));
    else if (nurNeu) zeilen = zeilen.filter(x => zeileNeu(x, zuletzt));
    // Ein Bestellblock erscheint ganz oder gar nicht: ist eine Zeile neu, kommt der ganze Block mit.
    const gruppen = new Set(zeilen.map(x => x.gruppe).filter(Boolean));
    if (gruppen.size) zeilen = alle.filter(x => !x.hilfe && (zeilen.includes(x) || gruppen.has(x.gruppe)));
    // Hilfezeile nur, wenn der Abschnitt etwas zeigt - dann aber immer (auch wenn sie schon einmal kam).
    if (zeilen.length) zeilen = [...zeilen, ...alle.filter(x => x.hilfe)];
    const info = art === 'tag' ? ({ entscheiden: abschnitte?.entscheiden?.erledigt ? `${abschnitte.entscheiden.erledigt} erledigt` : null, versand: abschnitte?.versand?.gebucht ? `${abschnitte.versand.gebucht} gebucht` : null, zuschnitt: abschnitte?.zuschnitt?.gesendet ? `${abschnitte.zuschnitt.gesendet} heute gesendet` : null })[k] : null;
    if (!zeilen.length && !info) continue;
    for (const x of zeilen) gezeigteZeilen.push(x.zeile);
    // Unterzeilen (Details eines Bestellvorschlags) eingerueckt und nicht als eigener Punkt gezaehlt.
    punkte += zeilen.filter(x => !x.unter && !x.hilfe).length + (info ? 1 : 0);
    bloecke.push([titel, [...zeilen.map(x => (x.unter ? `   ${x.zeile}` : `- ${x.zeile}`)), ...(info ? [`- ${info}`] : [])]]);
  }
  if (['tag', 'buendel'].includes(art) && abschnitte?.posteingang) bloecke.push(['Posteingang', [`- ${abschnitte.posteingang.replace(/^Posteingang:\s*/, '')}`]]);

  const technik = art === 'tag' ? befunde.filter(b => b.technik) : [];
  const sonst = befunde.filter(b => !b.technik);
  let neuB = sonst.filter(b => !bekannt.has(b.key));
  if (art === 'sofort') neuB = neuB.filter(b => b.sofort);
  const stehend = art === 'tag' ? sonst.filter(b => bekannt.has(b.key)) : [];
  if (neuB.length) bloecke.push(['Neu', neuB.map(b => `- ${b.text}`)]);
  if (stehend.length) bloecke.push(['Stehendes', stehend.map(b => `- ${b.text} (${seitText(tageZwischen(bekannt.get(b.key) || z.datum, z.datum))})`)]);
  for (const b of [...neuB, ...stehend, ...technik]) gezeigteKeys.push(b.key);

  const info = [];
  if (['tag', 'buendel'].includes(art) && neueBestellungen.length) info.push(`Neu bezahlt: ${neueBestellungen.length} Bestellung(en), ${nummern(neueBestellungen)}`);
  if (art === 'tag' && belegZeile) info.push(belegZeile);
  if (art === 'tag' && abschnitte?.notizen) info.push(abschnitte.notizen);
  if (technik.length) info.push(`Technik: ${technik.map(b => b.text).slice(0, 4).join('; ')}${technik.length > 4 ? ` und ${technik.length - 4} weitere` : ''}`);

  punkte += bloecke.filter(([t]) => ['Neu', 'Stehendes'].includes(t)).reduce((n, [, zl]) => n + zl.length, 0);
  const kopf = art === 'sofort' ? 'SOFORT' : punkte ? `${punkte} Punkt${punkte === 1 ? '' : 'e'}` : (art === 'tag' ? 'Alles ruhig' : 'Neues');
  const zeilen = [`Sekretär ${tt}.${mm}.: ${kopf}`];
  for (const [titel, zl] of bloecke) zeilen.push('', `${titel}:`, ...zl);
  if (info.length) zeilen.push('', ...info);
  if (link) zeilen.push('', link);
  return { text: zeilen.join('\n'), keys: gezeigteKeys, zeilen: gezeigteZeilen };
}

/** Text allein (kompatibel zur frueheren Signatur). */
export const formatiere = args => baueBericht(args).text;

/**
 * Ein Buendel = eine Nachricht; ueber TELEGRAM_MAX_ZEICHEN sauber an Absatz- und Zeilengrenzen teilen (nie mitten
 * im Wort, kein Abschnitt wird zerrissen, wenn er in die naechste Nachricht passt).
 */
export function teile(text, max = TELEGRAM_MAX_ZEICHEN) {
  if (text.length <= max) return [text];
  const rand = max - 14; // Platz fuer "(Teil 1/2)\n"
  const stuecke = [];
  let aktuell = '';
  for (const absatz of text.split('\n\n')) {
    const paket = aktuell ? `${aktuell}\n\n${absatz}` : absatz;
    if (paket.length <= rand) { aktuell = paket; continue; }
    if (aktuell) { stuecke.push(aktuell); aktuell = ''; }
    if (absatz.length <= rand) { aktuell = absatz; continue; }
    for (const zeile of absatz.split('\n')) {
      const z = zeile.length > rand ? `${zeile.slice(0, rand - 1)}…` : zeile;
      const p = aktuell ? `${aktuell}\n${z}` : z;
      if (p.length <= rand) aktuell = p; else { stuecke.push(aktuell); aktuell = z; }
    }
  }
  if (aktuell) stuecke.push(aktuell);
  // Die Teilnummer steht vorn: so bleibt der Link am Ende des letzten Teils ein sauberer Link.
  return stuecke.map((t, i) => `(Teil ${i + 1}/${stuecke.length})\n${t}`);
}

// --- Zustand (zuletzt gesendet) -------------------------------------------------

export const dienstZustandPfad = privat => path.join(sekretaerDir(privat), 'dienst-zustand.json');

/** Fehlt oder ist kaputt: {} - dann gilt alles als neu und der Tagesbericht ist faellig. */
export function leseZuletzt(privat) {
  try {
    const z = JSON.parse(fs.readFileSync(zuletztPfad(privat), 'utf8'));
    return z && typeof z === 'object' ? z : {};
  } catch { return {}; }
}

export function leseDienstZustand(privat) {
  try {
    const z = JSON.parse(fs.readFileSync(dienstZustandPfad(privat), 'utf8'));
    return z && typeof z === 'object' && !Array.isArray(z) ? z : {};
  } catch { return {}; }
}

export function schreibeDatei(datei, text) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

export function schreibeDienstZustand(privat, zustand) {
  schreibeDatei(dienstZustandPfad(privat), `${JSON.stringify(zustand, null, 2)}\n`);
}

/**
 * Merkt, was gezeigt wurde: `gesehen` (Befund-Schluessel -> Datum des ersten Berichts, fuer "seit n Tagen"),
 * `zeilen` (gezeigte Abschnittszeilen, damit Gleiches nicht noch einmal gemeldet wird), `slots` (heute bediente
 * Slots). Befunde, die es nicht mehr gibt, fallen heraus (kommen sie wieder, gelten sie als neu).
 */
export function schreibeZuletzt(privat, { jetzt, befunde, art, vorher, slot = null, keys = null, zeilen = [], abschnitte = null, bezahlt }) {
  const z = berlinZeit(jetzt);
  const alt = bekanntMap(vorher);
  const gezeigt = new Set(keys ?? befunde.map(b => b.key));
  const gesehen = {};
  for (const b of befunde) {
    if (alt.has(b.key)) gesehen[b.key] = alt.get(b.key) || z.datum;
    else if (gezeigt.has(b.key)) gesehen[b.key] = z.datum;
  }
  const gezeigteZeilen = new Set(zeilen);
  const vorherZeilen = new Set(vorher?.zeilen || []);
  const aktuell = abschnitte ? alleZeilen(abschnitte).map(x => x.zeile) : [...gezeigteZeilen, ...vorherZeilen];
  const bekannteZeilen = [...new Set(aktuell.filter(t => gezeigteZeilen.has(t) || vorherZeilen.has(t)))].slice(0, 200);
  const stunden = vorher?.slots?.datum === z.datum ? [...(vorher.slots.stunden || [])] : [];
  if (slot !== null) for (const s of SLOTS) if (s.stunde <= slot && !stunden.includes(s.stunde)) stunden.push(s.stunde);
  // "Neu bezahlt" wird nur im Tagesbericht/Buendel gezeigt und nur fortgeschrieben, wenn die Bestelldaten in diesem
  // Lauf auswertbar waren (`bezahlt` = null: nicht lesbar; nicht angegeben: alter Aufruf, nur bestellungenSeit).
  const bestellFort = ['tag', 'buendel'].includes(art) && bezahlt !== null;
  const vorherGemeldet = Array.isArray(vorher?.bestellungenGemeldet) ? vorher.bestellungenGemeldet : null;
  // Nach dem Bericht gilt jede jetzt bezahlte Nummer als gemeldet (die neuen standen gerade drin, beim ersten Lauf
  // mit Liste zaehlen die aelteren als gemeldet). Aktuelle Nummern ans Ende, damit die Kuerzung nur Altes trifft.
  let gemeldet = vorherGemeldet;
  if (bestellFort && Array.isArray(bezahlt)) {
    const aktuell = new Set(bezahlt);
    gemeldet = [...new Set([...(vorherGemeldet || []).filter(n => !aktuell.has(n)), ...bezahlt])].slice(-GEMELDET_MAX);
  }
  schreibeDatei(zuletztPfad(privat), `${JSON.stringify({
    am: jetzt.toISOString(),
    gesehen,
    zeilen: bekannteZeilen,
    slots: { datum: z.datum, stunden },
    // "Neu bezahlt" zaehlt ab dem letzten Tagesbericht/Buendel, nicht ab einer Sofort- oder Zusatznachricht.
    bestellungenSeit: bestellFort ? jetzt.toISOString() : (vorher?.bestellungenSeit || vorher?.am || null),
    ...(gemeldet ? { bestellungenGemeldet: gemeldet } : {}),
    tagesbericht: art === 'tag' ? z.datum : (vorher?.tagesbericht || null),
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
  VERLAUF_ZIELE.set(`${token}|${chatId}`, privat);
  return { ok: true, token, chatId, link };
}

/**
 * Telegram Bot API sendMessage; wirft einen Fehler ohne Token. `leise: true` = Zustellung ohne Ton und Vibration, fuer
 * reine Infos (Inhaber 16.12.2026). Mit Ton bleiben: Bericht, Fristen, WhatsApp, Freigaben, Erinnerungen, Antworten.
 */
export async function sendeTelegram({ token, chatId, text, knoepfe = null, leise = false }, { holen = globalThis.fetch } = {}) {
  // Gespraechsverlauf und Kurzantwort-Vermerk (sekretaer-verlauf.mjs), fuer jeden Prozess gleich und VOR dem Senden:
  // sobald Telegram die Nachricht haben koennte, gilt kein „ja“ mehr fuer eine aeltere Vorschau (Codex-Review #2874).
  // Nur fuer den Chat des Inhabers aus telegram.json (leseTelegram hat den Ordner gemerkt); wirft nie.
  const ziel = VERLAUF_ZIELE.get(`${token}|${chatId}`);
  let verlauf = null;
  let eintrag = null;
  if (ziel) { try { verlauf = await import('./sekretaer-verlauf.mjs'); eintrag = verlauf.nachGesendet(ziel, { text }); } catch { verlauf = null; } }
  try {
    const r = await sendeTelegramRoh({ token, chatId, text, knoepfe, leise }, holen);
    if (verlauf && eintrag) verlauf.merkeZugestellt(ziel, eintrag);
    return r;
  } catch (e) {
    if (verlauf) { try { verlauf.nachGesendet(ziel, { text: '[Senden fehlgeschlagen – die Nachricht davor kam vermutlich nicht an]' }); } catch { /* nur Protokoll */ } }
    throw e;
  }
}

async function sendeTelegramRoh({ token, chatId, text, knoepfe, leise }, holen) {
  let antwort;
  try {
    antwort = await holen(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text).slice(0, TELEGRAM_MAX_ZEICHEN), disable_web_page_preview: true, ...(leise ? { disable_notification: true } : {}), ...(knoepfe ? { reply_markup: { inline_keyboard: knoepfe } } : {}) }),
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

/** Token+Chat -> privater Ordner, gefuellt von leseTelegram: sendeTelegram weiss so, wohin der Verlauf gehoert. */
const VERLAUF_ZIELE = new Map();

/**
 * Nach erfolgreichem Senden: dem Bestell-Assistenten melden, welche Vorschlaege (genau diese Fassung) im Text standen.
 * Nur dann nimmt er ein „B3 ja“ an. Fehler hier stoppen den Sekretaer nicht.
 */
export async function meldeGezeigt({ privat, jetzt = new Date(), abschnitte, text }, deps = {}) {
  const gezeigt = (abschnitte?.entscheiden?.gezeigt || []).filter(g => String(text).includes(g.zeile)).map(g => g.vorschlag);
  if (!gezeigt.length) return 0;
  const ba = await ladeModul('bestellAssistent', deps);
  if (typeof ba?.markiereGemeldet !== 'function') return 0;
  ba.markiereGemeldet(privat, gezeigt, jetzt);
  return gezeigt.length;
}
