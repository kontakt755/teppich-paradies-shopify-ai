/**
 * Karte "WhatsApp-Dolmetscher" (Insights, nur Inhaber): reine Aufbereitung ohne Dateien und Netz, damit Server und
 * Test dieselben Regeln nutzen. Quelle ist das Protokoll des Dienstes (operations/scripts/whatsapp-dolmetscher.mjs).
 */

/** So viele Vorgaenge zeigt die Karte. */
export const ANZAHL = 10;

/** Meta-Status der Vorlagen in Klartext; ton = Farbe (nur "freigegeben" bleibt neutral-ruhig). */
const VORLAGEN_STATUS = {
  APPROVED: { text: 'freigegeben', ton: 'ok' },
  PENDING: { text: 'wird geprüft', ton: 'neutral' },
  IN_APPEAL: { text: 'Einspruch wird geprüft', ton: 'neutral' },
  REJECTED: { text: 'abgelehnt', ton: 'crit' },
  PAUSED: { text: 'von Meta pausiert', ton: 'warn' },
  DISABLED: { text: 'von Meta abgeschaltet', ton: 'crit' },
  FLAGGED: { text: 'von Meta beanstandet', ton: 'warn' },
};

/** @param {string|undefined} status Rohwert von Meta (oder undefined = nicht eingereicht) */
export function vorlageKlartext(status) {
  if (!status) return { text: 'nicht eingereicht', ton: 'warn' };
  return VORLAGEN_STATUS[String(status).toUpperCase()] || { text: 'Stand unklar', ton: 'warn' };
}

/** Fehlertexte des Dienstes fuer Mitarbeiter lesbar machen; Unbekanntes bleibt als kurzer Text stehen. */
export function fehlerKlartext(fehler) {
  const roh = (Array.isArray(fehler) ? fehler : [fehler]).filter(Boolean).map(String);
  if (!roh.length) return 'Nicht zugestellt.';
  const t = roh[roh.length - 1];
  if (/131047|re-?engagement|24 ?h|24 ?Stunden/i.test(t)) return 'Das 24-Stunden-Fenster von WhatsApp war zu, und die Vorlage ging nicht raus.';
  if (/Abholer ohne WhatsApp-Nummer/i.test(t)) return 'Für den Abholer fehlt die WhatsApp-Nummer in den Stammdaten.';
  if (/131030|nicht in der Liste|allowed list/i.test(t)) return 'WhatsApp liefert nicht an diese Nummer (Testbetrieb: Nummer nicht freigegeben).';
  if (/timeout|timed out|abort|ECONN|ENOTFOUND|fetch failed|EAI_AGAIN/i.test(t)) return 'WhatsApp oder die Übersetzung war nicht erreichbar.';
  return t.length > 160 ? `${t.slice(0, 157)}…` : t;
}

/**
 * Die letzten Vorgaenge aus dem Protokoll (eine JSON-Zeile je Vorgang), neueste zuerst.
 * Unlesbare Zeilen werden uebersprungen und gezaehlt; es wird nie etwas erfunden.
 * @param {string} text Inhalt der .jsonl-Datei
 * @returns {{ vorgaenge: object[], unlesbar: number, gesamt: number }}
 */
export function vorgaengeAus(text, anzahl = ANZAHL) {
  const zeilen = String(text || '').split('\n').filter(z => z.trim());
  let unlesbar = 0;
  const alle = [];
  for (const z of zeilen) {
    try {
      const e = JSON.parse(z);
      if (e && typeof e === 'object' && ['auftrag', 'antwort', 'fehler'].includes(e.art) && Number.isFinite(Date.parse(e.zeit))) alle.push(e);
      else unlesbar++;
    } catch { unlesbar++; }
  }
  alle.sort((a, b) => Date.parse(b.zeit) - Date.parse(a.zeit));
  const vorgaenge = alle.slice(0, anzahl).map(e => ({
    zeit: e.zeit,
    art: e.art,
    // Auftrag: der Verkaeufer schreibt; Antwort: der Verkaeufer bekommt sie. Beides ist ein Rufname.
    person: String((e.art === 'antwort' ? e.an : e.von) || '').slice(0, 60) || null,
    text: String(e.de || e.original || '').slice(0, 400) || null,
    sprache: e.art === 'antwort' ? sprachName(e.sprache) : null,
    ok: e.ok !== false,
    grund: e.ok === false || e.art === 'fehler' ? fehlerKlartext(e.fehler) : null,
  }));
  return { vorgaenge, unlesbar, gesamt: alle.length };
}

const SPRACHEN = { tr: 'Türkisch', bg: 'Bulgarisch', de: 'Deutsch' };
function sprachName(s) {
  if (!s) return null;
  return SPRACHEN[String(s).toLowerCase()] || String(s).slice(0, 20);
}

/** Zustand des Dienstes aus `launchctl list`: nur "laeuft" ist gut; "unbekannt" ist kein Alarm. */
export function dienstZustand(eintrag, lesbar = true) {
  if (!lesbar) return { zustand: 'unbekannt', text: 'Zustand nicht lesbar' };
  if (!eintrag) return { zustand: 'nicht-geladen', text: 'Dienst ist nicht geladen' };
  if (eintrag.pid != null) return { zustand: 'laeuft', text: 'läuft' };
  return { zustand: 'gestoppt', text: `Dienst steht still${eintrag.exit ? ` (Fehlercode ${eintrag.exit})` : ''}` };
}
