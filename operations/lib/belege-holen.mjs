// Lieferbelege aus dem Postfach holen - ohne KI und ohne claude.ai-Konnektor (Gesamtplan 15.12.2026,
// Stufe 3, Ausfallsicherheit). Der Claude-Lauf "lieferbelege-postfach" tat nur Mechanisches: Gmail
// durchsuchen, neue Mails als Liste ablegen, `belege uebernehmen` aufrufen. Ob eine Mail ein Beleg
// ist und zu welcher Bestellung sie gehoert, entscheidet seit jeher das Skript. Hier steht das Sammeln
// per IMAP (nur lesend, operations/lib/imap-lesen.mjs); am 14.12.2026 standen die Dienste, weil die
// Konnektoren im Hintergrundlauf nicht luden.
//
// Reine Logik rund um eine bereits geoeffnete Sitzung (`mitNurLesen`); die Verbindung macht der Aufrufer.

import { zerlegeMail } from './mime.mjs';
import { istGlsMail, ohneLinks } from '../../docs/ai-dashboard/lib/gls-meldung.mjs';
import { EIGENE_DOMAIN, suchenLieferbelege } from './postfach-vorpruefung.mjs';

/** Wie der Claude-Lauf: hoechstens 40 Verlaeufe je Lauf, der Rest kommt beim naechsten. */
export const MAX_VERLAEUFE = 40;
/** Laengerer Text bringt nichts: erkannt wird an Betreff, Anfang und Anhaengen. */
export const TEXT_MAX = 30_000;

/** Quelle je Suche, in der Reihenfolge von suchenLieferbelege: 2 Labels, Absender-Gruppen, Dienstleister (je Regel), 2 Stichwortsuchen, GLS-Meldungen. */
export function quellenJeSuche(domains = [], dienstleister = []) {
  return ['label', 'label', ...Array.from({ length: Math.ceil(domains.length / 20) }, () => 'lieferant'), ...dienstleister.map(() => 'lieferant'), 'stichwort', 'stichwort', 'gls'];
}

const systemLabel = (labels, name) => labels.some(l => String(l).replace(/^\\/, '').toLowerCase() === name);

/** "Name <adresse>" oder nur die Adresse - so wie Gmail den Absender zeigt. */
export function absenderText(von) {
  if (!von?.adresse) return von?.name || '';
  return von.name ? `${von.name} <${von.adresse}>` : von.adresse;
}

/**
 * Die Mail, wie `belege uebernehmen` sie erwartet:
 * { id, threadId, von, datum, betreff, text, anhaenge, quelle, viewUrl }.
 */
export function mailObjekt({ roh, daten, quelle }) {
  const m = zerlegeMail(roh);
  return {
    id: daten.id,
    threadId: daten.thread,
    von: absenderText(m.von),
    datum: m.datum,
    betreff: m.betreff,
    // GLS: die Verfolgungslinks sind laenger als die Angaben, sonst schneidet TEXT_MAX die Anschrift ab.
    text: (istGlsMail(absenderText(m.von)) ? ohneLinks(m.text) : String(m.text || '')).slice(0, TEXT_MAX),
    anhaenge: m.anhaenge.map(a => a.name).filter(Boolean),
    quelle,
    viewUrl: daten.thread ? `https://mail.google.com/mail/u/0/#all/${daten.thread}` : null,
  };
}

/**
 * Sucht und liest neue Mails. `s` ist die Sitzung von mitNurLesen (suche, daten, nachricht).
 * Ausgeschlossen: schon bekannte, gesendete, eigene Absender. Eine Mail in mehreren Suchen zaehlt
 * bei der ersten Quelle. Neueste Verlaeufe zuerst; mehr als `max` Verlaeufe -> unvollstaendig.
 * @returns {Promise<{mails: object[], unvollstaendig: boolean, gesucht: number, treffer: number}>}
 */
export async function sammle(s, { suchen, quellen, bekannteIds = [], eigeneDomain = EIGENE_DOMAIN, max = MAX_VERLAEUFE }) {
  const bekannt = new Set(bekannteIds);
  const kandidaten = new Map();
  let treffer = 0;
  for (const [i, q] of suchen.entries()) {
    const uids = await s.suche(q);
    treffer += uids.length;
    for (const d of await s.daten(uids)) {
      if (bekannt.has(d.id) || kandidaten.has(d.id)) continue;
      if (systemLabel(d.labels || [], 'sent') || systemLabel(d.labels || [], 'trash')) continue;
      kandidaten.set(d.id, { ...d, quelle: quellen[i] || 'stichwort' });
    }
  }
  // Verlaeufe nach der neuesten Nachricht ordnen, die ersten `max` behalten.
  const jeVerlauf = new Map();
  for (const k of kandidaten.values()) {
    const schluessel = k.thread || k.id;
    const e = jeVerlauf.get(schluessel) || { neuesteUid: 0, liste: [] };
    e.neuesteUid = Math.max(e.neuesteUid, k.uid);
    e.liste.push(k);
    jeVerlauf.set(schluessel, e);
  }
  const geordnet = [...jeVerlauf.values()].sort((a, b) => b.neuesteUid - a.neuesteUid);
  const gewaehlt = geordnet.slice(0, max).flatMap(e => e.liste).sort((a, b) => a.uid - b.uid);
  const mails = [];
  for (const k of gewaehlt) {
    const m = mailObjekt({ roh: await s.nachricht(k.uid), daten: k, quelle: k.quelle });
    // Eigene Mails (Antworten aus dem Laden) sind keine Belege; die Suche schliesst sie schon aus, das hier sichert ab.
    if (String(m.von).toLowerCase().includes(`@${eigeneDomain}`)) continue;
    mails.push(m);
  }
  return { mails, unvollstaendig: geordnet.length > max, gesucht: suchen.length, treffer };
}

/** Die Suchen des Laufs samt Quellen. */
export function suchplan({ domains = [], dienstleister = [], letzterLauf = null } = {}) {
  return { suchen: suchenLieferbelege({ domains, dienstleister, letzterLauf }), quellen: quellenJeSuche(domains, dienstleister) };
}
