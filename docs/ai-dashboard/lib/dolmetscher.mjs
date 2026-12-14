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
  if (/zu alt/i.test(t)) return 'Der Dolmetscher war zu lange nicht erreichbar, die Nachricht wurde deshalb nicht mehr gesendet.';
  if (/Absender nicht in den Stammdaten/i.test(t)) return 'Der Absender steht nicht (mehr) in den Stammdaten.';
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

/** So viele Nachrichten zeigt der Verlauf der Kollegen. */
export const VERLAUF_ANZAHL = 15;
/** Wie im Dienst: eine Nachricht, die nach so langer Zeit nicht abgeholt wurde, geht nie mehr raus. */
const ABHOLEN_MAX_MS = 15 * 60_000;

/**
 * Verlauf der Nachrichten aus dem Control Center: Postausgang (was die Kollegen geschrieben haben) zusammen mit dem
 * Protokoll des Dienstes (was daraus wurde und was der Abholer geantwortet hat; Verbindung ueber "postId"). Rein.
 *
 * Status: "wartet" (noch nicht vom Dienst abgeholt, unter 15 Minuten), "zugestellt", "fehler".
 * Fehlertexte im Klartext nur fuer den Inhaber; Mitarbeiter lesen einen Satz, was sie tun koennen.
 *
 * @param {Array<{id, zeit, von, text}>} ausgang Eintraege des Postausgangs
 * @param {string} protokollText Inhalt (Dateiende) des Dienstprotokolls
 * @param {{jetzt?:number, inhaber?:boolean, rufname?:string, anzahl?:number}} opt
 */
export function verlaufAus(ausgang, protokollText, { jetzt = Date.now(), inhaber = false, rufname = 'den Abholer', anzahl = VERLAUF_ANZAHL } = {}) {
  const auftrag = new Map(); const antworten = new Map();
  for (const z of String(protokollText || '').split('\n')) {
    if (!z.trim()) continue;
    let e; try { e = JSON.parse(z); } catch { continue; }
    if (!e || typeof e.postId !== 'string' || !Number.isFinite(Date.parse(e.zeit))) continue;
    if (e.art === 'antwort') antworten.set(e.postId, [...(antworten.get(e.postId) || []), e]);
    else if (e.art === 'auftrag' || e.art === 'fehler') auftrag.set(e.postId, e);
  }
  const keinWeg = `Die Nachricht ist nicht angekommen. Bitte ${rufname} direkt anrufen.`;
  const eintraege = [...ausgang]
    .sort((a, b) => Date.parse(b.zeit) - Date.parse(a.zeit))
    .slice(0, anzahl)
    .map(p => {
      const erg = auftrag.get(p.id);
      const alt = jetzt - Date.parse(p.zeit);
      let status; let grund = null;
      if (erg) {
        status = erg.ok === false ? 'fehler' : 'zugestellt';
        if (status === 'fehler') grund = inhaber ? fehlerKlartext(erg.fehler) : keinWeg;
      } else if (alt > ABHOLEN_MAX_MS) {
        status = 'fehler';
        grund = inhaber ? 'Der Dolmetscher hat die Nachricht nicht abgeholt (Dienst nicht erreichbar?).' : keinWeg;
      } else status = 'wartet';
      const antw = (antworten.get(p.id) || []).sort((a, b) => Date.parse(a.zeit) - Date.parse(b.zeit)).map(a => ({
        zeit: a.zeit,
        text: antwortText(a),
        sprache: a.de ? sprachName(a.sprache) : null,
        // Ging die Uebersetzung nicht an den Verkaeufer per WhatsApp raus, ist das nur Inhabersache; die Antwort selbst steht trotzdem da.
        zustellfehler: inhaber && a.ok === false && a.de ? fehlerKlartext(a.fehler) : null,
      }));
      return { id: p.id, zeit: p.zeit, von: String(p.von).slice(0, 60), text: String(p.text).slice(0, 600), status, grund, antworten: antw };
    });
  return { eintraege, wartend: eintraege.filter(e => e.status === 'wartet').length };
}

function antwortText(a) {
  if (a.de) return String(a.de).slice(0, 1200);
  if (a.typ && a.typ !== 'text') return 'Es kam eine Sprachnachricht oder ein Foto. Das lässt sich nicht übersetzen – bitte in der WhatsApp-Business-App ansehen.';
  return `Die Antwort konnte nicht übersetzt werden.${a.original ? ` Original: ${String(a.original).slice(0, 500)}` : ''}`;
}
