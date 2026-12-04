/**
 * Ausschreibungen-Uebersicht: reine Funktionen, Browser UND Server. Liest nichts selbst.
 * Quellen (nur lokal, $TP_PRIVAT_DIR/ausschreibungen/): `status.json` vom woechentlichen Suchlauf
 * und je Verfahren ein Ordner mit CHECKLISTE.md, die ganz oben einen Kopfblock traegt:
 *
 *   <!-- uebersicht
 *   status: in-arbeit
 *   titel: ...
 *   -->
 *
 * Ordner-Eintraege haben Vorrang; Suchtreffer ohne Ordner (Schluessel `treffer:` = id, Link oder
 * Kennung des Vergabemarktplatzes) erscheinen als "ungeprueft". Nichts davon steht im Repository.
 */
import { sichereUrl, tageBis } from './akquise.mjs';

export const STATUS = Object.freeze(['in-arbeit', 'bieten', 'beobachten', 'extern', 'abgegeben', 'nicht-geboten', 'verpasst']);
export const STATUS_LABEL = Object.freeze({
  'in-arbeit': 'In Arbeit', bieten: 'Wir bieten', beobachten: 'Beobachten', extern: 'Extern',
  abgegeben: 'Abgegeben', 'nicht-geboten': 'Nicht geboten', verpasst: 'Verpasst', ungeprueft: 'Ungeprüft',
});
/** Erledigt oder abgesagt = unten in der Liste; alles andere ist offen. */
export const STATUS_ERLEDIGT = Object.freeze(['abgegeben', 'nicht-geboten', 'verpasst']);
/** Ab so vielen Tagen bis zur Frist wird sie hervorgehoben. */
export const FRIST_NAH_TAGE = 7;

const FELDER = Object.freeze(['status', 'titel', 'auftraggeber', 'ort', 'leistung', 'portal', 'frist', 'nebenfrist', 'stand', 'naechster_schritt', 'treffer']);
const KOPF = /^﻿?\s*<!--\s*uebersicht[ \t]*\r?\n([\s\S]*?)-->/;
const FRIST = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?$/;

/** Kopfblock einer CHECKLISTE.md -> { gefunden, felder } (unbekannte Schluessel werden ignoriert). */
export function parseKopfblock(text) {
  const m = KOPF.exec(String(text || ''));
  if (!m) return { gefunden: false, felder: {} };
  const felder = {};
  for (const zeile of m[1].split(/\r?\n/)) {
    const i = zeile.indexOf(':');
    if (i < 1) continue;
    const schluessel = zeile.slice(0, i).trim().toLowerCase();
    const wert = zeile.slice(i + 1).trim();
    if (FELDER.includes(schluessel) && wert) felder[schluessel] = wert;
  }
  return { gefunden: true, felder };
}

/** "2026-11-30 10:00" -> { tag, uhr }; ohne gueltiges Datum null. */
export function parseFrist(text) {
  const m = FRIST.exec(String(text || '').trim());
  return m ? { tag: m[1], uhr: m[2] || '' } : null;
}

/** Schluessel aus `treffer:`: kommagetrennt (Links mit Komma gibt es bei den Portalen nicht). */
const trefferSchluessel = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
const text = v => (typeof v === 'string' ? v.trim() : '');

/** Verfahrenskennung der Vergabemarktplaetze (CXP…, CXV…) - eindeutig je Verfahren. */
const KENNUNG = /^CX[A-Z0-9]{6,}$/;

/**
 * Hat ein Ordner den Treffer schon? `treffer:` nennt id, Link oder nur die Portalkennung; der Suchlauf
 * fuehrt dasselbe Verfahren dann unter eigener id, die Kennung steht als Teil im Link
 * (.../notice/<Kennung>/documents). Nur diese Kennungen zaehlen als Teil - sonst verschwaende ein
 * fremder Treffer wegen einer zufaellig gleichen Zahl.
 */
function belegtVon(belegt, t) {
  const werte = [text(t.id), text(t.link)];
  return werte.some(w => belegt.has(w) || w.split(/[/?&=#;]+/).some(teil => KENNUNG.test(teil) && belegt.has(teil)));
}

function ausOrdner({ name, text: roh }) {
  const { gefunden, felder } = parseKopfblock(roh);
  if (!gefunden) {
    return {
      quelle: 'ordner', id: name, ordner: name, status: null, gruppe: 'offen', titel: name,
      hinweis: 'Kopfblock fehlt – oben in der CHECKLISTE.md ergänzen (Format: LIESMICH-UEBERSICHT.md im Ordner Ausschreibungen).',
      frist: null, treffer: [],
    };
  }
  const statusOk = STATUS.includes(felder.status);
  return {
    quelle: 'ordner', id: name, ordner: name,
    status: statusOk ? felder.status : null,
    gruppe: statusOk && STATUS_ERLEDIGT.includes(felder.status) ? 'erledigt' : 'offen',
    titel: felder.titel || name,
    auftraggeber: felder.auftraggeber || '', ort: felder.ort || '', leistung: felder.leistung || '',
    portal: sichereUrl(felder.portal),
    frist: parseFrist(felder.frist), nebenfrist: felder.nebenfrist || '',
    stand: felder.stand || '', naechsterSchritt: felder.naechster_schritt || '',
    hinweis: statusOk ? '' : 'Status fehlt oder ist unbekannt – im Kopfblock setzen.',
    treffer: trefferSchluessel(felder.treffer),
  };
}

function ausTreffer(t, neuIds) {
  const id = text(t.id) || text(t.link);
  return {
    quelle: 'suche', id, ordner: '', status: 'ungeprueft', gruppe: 'ungeprueft',
    titel: text(t.titel) || 'Ohne Titel', auftraggeber: text(t.auftraggeber), ort: text(t.ort),
    leistung: [text(t.verfahren), text(t.umfang)].filter(Boolean).join(' · '),
    portal: sichereUrl(t.link) || sichereUrl(id), frist: parseFrist(t.frist), nebenfrist: '',
    // dtvp.de nennt keinen Ort, die Region ist dort nur am Namen erkannt: sichtbar sagen, nicht ausfiltern.
    ortUngeprueft: !text(t.ort),
    stand: '', naechsterSchritt: '', hinweis: '', neu: neuIds.has(id), quelleName: text(t.quelle), treffer: [],
  };
}

const fristKey = e => e.frist?.tag ? `${e.frist.tag} ${e.frist.uhr || '00:00'}` : null;
/** Frist aufsteigend, ohne Frist zuletzt; bei gleicher Frist nach Titel. */
function nachFrist(a, b, absteigend = false) {
  const x = fristKey(a), y = fristKey(b);
  if (x === y) return a.titel.localeCompare(b.titel, 'de');
  if (x === null) return 1;
  if (y === null) return -1;
  return absteigend ? y.localeCompare(x) : x.localeCompare(y);
}

/**
 * Fuehrt Ordner und Suchlauf zusammen.
 *   ordner: [{ name, text }]  Ordner mit CHECKLISTE.md (text = Dateianfang)
 *   status: Inhalt von status.json oder null
 *   heute:  'JJJJ-MM-TT' - abgelaufene Suchtreffer ohne Ordner fallen weg
 * Ergebnis: { geprueftAm, ausfaelle: [Text], offen, ungeprueft, erledigt } (je eine Liste).
 */
export function fuehreZusammen({ ordner = [], status = null, heute }) {
  const eintraege = ordner.map(ausOrdner);
  const belegt = new Set(eintraege.flatMap(e => e.treffer));
  const neuIds = new Set(Array.isArray(status?.neu) ? status.neu.map(n => text(n?.id) || text(n?.link)) : []);
  const treffer = (Array.isArray(status?.treffer) ? status.treffer : [])
    .filter(t => t && typeof t === 'object')
    .filter(t => !belegtVon(belegt, t))
    .map(t => ausTreffer(t, neuIds))
    .filter(e => !(e.frist && heute && e.frist.tag < heute));
  const ausfaelle = (Array.isArray(status?.ausfaelle) ? status.ausfaelle : [])
    .map(a => (typeof a === 'string' ? a : text(a?.quelle)))
    .filter(Boolean);
  return {
    geprueftAm: text(status?.geprueftAm) || null,
    ausfaelle,
    offen: eintraege.filter(e => e.gruppe === 'offen').sort(nachFrist),
    ungeprueft: treffer.sort(nachFrist),
    erledigt: eintraege.filter(e => e.gruppe === 'erledigt').sort((a, b) => nachFrist(a, b, true)),
  };
}

/**
 * Frist fuer die Anzeige: { tage, nah, vorbei }. `tage` = Tage ab heute (0 = heute), null ohne Frist.
 * Bei erledigten Verfahren wird nichts hervorgehoben.
 */
export function fristLage(eintrag, heute) {
  const tage = eintrag.frist ? tageBis(eintrag.frist.tag, heute) : null;
  if (tage === null) return { tage: null, nah: false, vorbei: false };
  const offen = eintrag.gruppe !== 'erledigt';
  return { tage, nah: offen && tage >= 0 && tage <= FRIST_NAH_TAGE, vorbei: offen && tage < 0 };
}

/** Datum in Freitext: 2026-12-09, 09.12.2026 oder 09.12., dahinter optional die Uhrzeit. */
const DATUM_IM_TEXT = /(?<![\d.])(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\.(\d{1,2})\.(\d{4})?)(?!\d)(?:,?\s+(\d{1,2}:\d{2}))?/g;

/** Kalendertag oder null, wenn es den Tag nicht gibt (31.11.). */
function kalender(j, m, t) {
  const d = new Date(Date.UTC(j, m - 1, t, 12));
  return d.getUTCMonth() === m - 1 && d.getUTCDate() === t ? d.toISOString().slice(0, 10) : null;
}

/** Ohne Jahreszahl gilt das Jahr, in dem der Tag am naechsten an heute liegt (Jahreswechsel). */
function naechstesJahr(m, t, heute) {
  const jahr = Number(String(heute).slice(0, 4));
  return [jahr - 1, jahr, jahr + 1].map(j => kalender(j, m, t)).filter(Boolean)
    .sort((a, b) => Math.abs(tageBis(a, heute)) - Math.abs(tageBis(b, heute)))[0] || null;
}

/**
 * Termine aus der Freitext-Zeile `nebenfrist:` ("Bieterfragen bis 17.12., Preisabgabe bis 23.12.")
 * -> [{ tag, uhr, text }]. `text` ist der Abschnitt, in dem das Datum steht; ein neuer Abschnitt
 * beginnt nach Semikolon oder nach Komma vor einem grossgeschriebenen Wort.
 */
export function nebenfristen(zeile, heute) {
  return text(zeile).split(/\s*(?:;|\|)\s*|,\s+(?=(?!(?:Mo|Di|Mi|Do|Fr|Sa|So)\b)[A-ZÄÖÜ])/).flatMap(abschnitt =>
    [...abschnitt.matchAll(DATUM_IM_TEXT)].map(([, j, m, t, tt, mm, jjjj, uhr = '']) => {
      const tag = j ? kalender(+j, +m, +t) : jjjj ? kalender(+jjjj, +mm, +tt) : naechstesJahr(+mm, +tt, heute);
      return tag ? { tag, uhr, text: abschnitt } : null;
    }).filter(Boolean));
}

/**
 * Welche Frist eines offenen Verfahrens braucht jetzt jemanden? Die naechste aus `frist` und
 * `nebenfrist` in hoechstens FRIST_NAH_TAGE Tagen; sonst die ueberschrittene `frist`. Eine
 * abgelaufene Nebenfrist ist erledigt. Ergebnis: { art: 'frist'|'nebenfrist', tag, uhr, tage, text } oder null.
 */
export function anstehendeFrist(eintrag, heute) {
  if (eintrag.gruppe !== 'offen') return null;
  const haupt = eintrag.frist ? { art: 'frist', ...eintrag.frist, text: '' } : null;
  const alle = [haupt, ...nebenfristen(eintrag.nebenfrist, heute).map(n => ({ art: 'nebenfrist', ...n }))]
    .filter(Boolean).map(f => ({ ...f, tage: tageBis(f.tag, heute) }));
  const nah = alle.filter(f => f.tage >= 0 && f.tage <= FRIST_NAH_TAGE)
    .sort((a, b) => a.tage - b.tage || (a.uhr || '24:00').localeCompare(b.uhr || '24:00'));
  return nah[0] || alle.find(f => f.art === 'frist' && f.tage < 0) || null;
}
