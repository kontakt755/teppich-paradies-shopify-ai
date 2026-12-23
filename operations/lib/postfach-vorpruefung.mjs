/**
 * Vorpruefung des Postfach-Laufs ohne KI (Fehlersuche 28.10.2026): bis dahin startete Claude
 * alle zwei Stunden fuer beide Teile - auch wenn nichts Neues im Postfach lag (Service-Anfragen:
 * 14 von 16 Laeufen „nichts Neues“, je ~120k Tokens; Lieferbelege 4 von 16, je ~400k).
 *
 * Jetzt fragt der Dienst vorher per IMAP nur die Kennungen der Nachrichten ab, die dieselben
 * Gmail-Suchen finden wie die Auftragstexte (Schritt 2), und vergleicht sie mit dem, was schon
 * bekannt ist. Claude startet nur, wenn
 *  - der letzte Claude-Lauf dieses Teils fehlschlug,
 *  - heute noch kein Claude-Lauf erfolgreich war (Tageslauf: faengt Abweichungen zwischen den
 *    Suchen hier und dem privaten Auftragstext ab, und zurueckgestellte Mails unbekannter
 *    Absender werden einmal am Tag erneut angeboten),
 *  - der letzte Belege-Lauf unvollstaendig war (mehr als 40 Threads),
 *  - sich die Lieferanten-Domains geaendert haben,
 *  - oder eine gefundene Nachricht weder bekannt ist noch beim letzten erfolgreichen Lauf
 *    schon gefunden wurde („gesehen“).
 * Geht die Vorpruefung nicht (kein Zugang, IMAP abgelehnt, Netz), startet Claude wie bisher.
 * Abschalten: TP_POSTFACH_VORPRUEFUNG=aus.
 *
 * Gelesen werden nur Kennungen (imap-lesen.mjs), nie Betreff oder Text; postfach-entwuerfe
 * zusaetzlich From und Reply-To fuer die Empfaengerpruefung der Wache.
 */

import path from 'node:path';
import { createHash } from 'node:crypto';
import { berlinZeit } from './routinen.mjs';
import { bekannt as belegeBekannt, leseBelege, lieferbelegePfad } from './lieferbelege.mjs';
import { lesePostfach } from './nachfass-versand.mjs';
import { absenderNurLesend, suchenNurLesend } from './imap-lesen.mjs';
import { bekannt as serviceBekannt } from '../scripts/serviceanfragen.mjs';
import { lieferantenDomains, dienstleisterRegeln } from '../scripts/lieferbelege.mjs';

export const EIGENE_DOMAIN = 'teppich-paradies.net';
/** So viele gesehene Kennungen merkt sich der Status hoechstens (aelteste fallen weg). */
export const GESEHEN_MAX = 2000;

/** Die Labels, unter denen Belege liegen (Namen wie in list_labels; ersetzen inbox-ls-ab und inbox-spedition). */
const LABEL_AB = 'label:"07 AB und Lieferscheine"';
const LABEL_SPEDITION = 'label:"99 Altbestand/Spedition"';

/**
 * Die Suchen des Lieferbelege-Auftrags (Schritt 2, A bis C). Eigene und gesendete Mails nimmt
 * schon die Suche heraus - der Auftrag sortiert sie erst danach aus.
 */
export function suchenLieferbelege({ domains = [], dienstleister = [], letzterLauf = null } = {}) {
  const z = letzterLauf ? '3d' : '30d';
  const s = [`${LABEL_AB} newer_than:${z}`, `${LABEL_SPEDITION} newer_than:${z}`];
  for (let i = 0; i < domains.length; i += 20) s.push(`from:(${domains.slice(i, i + 20).join(' OR ')}) newer_than:${z} -${LABEL_AB}`);
  // Rechnungs-Dienstleister (Absender fuer viele Firmen): nur Mails mit Kennzeichen des Lieferanten, nie die ganze Domain.
  // Gmail sucht die Woerter; ob das Kennzeichen wirklich als Wort in der Mail steht, prueft `uebernehmen`.
  for (const r of dienstleister) s.push(`from:(${r.domain}) (${r.kennzeichen.map(k => `"${String(k).replace(/"/g, '')}"`).join(' OR ')}) newer_than:${z} -${LABEL_AB}`);
  s.push(`in:inbox (storniert OR stornierung OR storno OR "nicht lieferbar" OR "nicht mehr lieferbar" OR ausverkauft) newer_than:${z} -${LABEL_AB}`);
  // Muster-Absagen (03.12.2026): "Muster nicht (mehr) verfuegbar", "gibt es ... nicht (mehr) als Muster",
  // "Musterbestellung nicht moeglich". Nur ASCII (imapText): Gmail findet "verfügbar" auch ohne Umlaut nicht
  // sicher, deshalb zusaetzlich "Muster" mit "verfuegbar"/"vorraetig". Erkannt und eingetragen werden sie
  // ohne KI (operations/lib/muster-absagen.mjs); hier geht es nur darum, dass der Belege-Lauf sie sieht.
  s.push(`in:inbox Muster ("nicht als Muster" OR "nicht mehr als Muster" OR "kein Muster" OR "nicht moeglich" OR verfuegbar OR "nicht verfugbar" OR "nicht mehr verfugbar" OR vorraetig OR vorratig) newer_than:${z} -${LABEL_AB}`);
  // GLS meldet Direktlieferungen der Hersteller an kontakt@ (docs/ai-dashboard/lib/gls-meldung.mjs).
  s.push(`from:(gls-pakete.de) newer_than:${z}`);
  return s.map(q => `${q} -in:sent -from:${EIGENE_DOMAIN}`);
}

/** Die Suche des Service-Auftrags (Schritt 2). */
export const SUCHEN_SERVICE = Object.freeze(['from:mailer@shopify.com subject:"Neue Kundennachricht" newer_than:30d']);

/**
 * Die Suche des Laufs postfach-entwuerfe: alles Eingegangene der letzten Tage, auch schon
 * archiviert, ohne Eigenes. 3 Tage ueberbruecken den Sonntag; was aelter ist, bleibt beim Menschen.
 */
export const SUCHE_ENTWUERFE = `newer_than:3d -in:sent -from:${EIGENE_DOMAIN}`;

/**
 * Entscheidung fuer postfach-entwuerfe: Claude startet nur, wenn eine Kennung noch nicht in der
 * Messung steht. Bewusst kein Tageslauf - ohne Neues kein Start. Was ueber die 15 Verlaeufe
 * hinausging, steht nicht in der Messung und startet den naechsten Takt von selbst.
 */
export function entscheideEntwuerfe({ gefunden = [], bekannteIds = [] } = {}) {
  const schon = new Set(bekannteIds);
  const neu = [...new Set(gefunden)].filter(id => !schon.has(id));
  if (neu.length) return { starten: true, grund: `${neu.length} neue Mail(s)`, neu };
  return { starten: false, grund: `nichts Neues (${new Set(gefunden).size} Mails in der Suche, alle eingeordnet)` };
}

/** IMAP-Abfrage fuer postfach-entwuerfe; { gefunden, absender: [{ id, adressen }] } oder { fehler }. */
export async function entwuerfeAbfragen({ privat, suchen = absenderNurLesend, zugangLesen = lesePostfach } = {}) {
  const zugang = zugangLesen(postfachZugangPfad(privat));
  if (!zugang.zugang) return { fehler: `kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})` };
  try {
    const absender = await suchen(zugang.zugang, SUCHE_ENTWUERFE);
    return { gefunden: absender.map(a => a.id), absender };
  } catch (e) { return { fehler: String(e?.message || e).slice(0, 160) }; }
}

/** Kurzer Fingerabdruck einer Liste (Domains): aendert sie sich, startet Claude. */
export function merkmal(liste = []) {
  return createHash('sha256').update([...liste].sort().join('\n')).digest('hex').slice(0, 16);
}

/**
 * Die Entscheidung je Teil, ohne Seiteneffekte. `status`: der bisherige Stand des Teils
 * (liesStatus), `gefunden`: Kennungen aus den Suchen, `bekannteIds`: was die Ablage schon kennt.
 */
export function entscheide({ status = {}, gefunden = [], bekannteIds = [], jetzt = new Date(), unvollstaendig = false, merkmalNeu = null } = {}) {
  if (status.letzterClaudeOk === false) return { starten: true, grund: 'letzter Claude-Lauf fehlgeschlagen – neuer Versuch' };
  if (status.letzterClaudeTag !== berlinZeit(jetzt).datum) return { starten: true, grund: 'Tageslauf (heute noch kein vollständiger Lauf)' };
  if (unvollstaendig) return { starten: true, grund: 'letzter Lauf unvollständig – Rest abholen' };
  const alt = status.vorpruefung || {};
  if (merkmalNeu && alt.merkmal && alt.merkmal !== merkmalNeu) return { starten: true, grund: 'Lieferanten-Domains geändert' };
  const schon = new Set([...bekannteIds, ...(Array.isArray(alt.gesehen) ? alt.gesehen : [])]);
  const neu = [...new Set(gefunden)].filter(id => !schon.has(id));
  if (neu.length) return { starten: true, grund: `${neu.length} neue Mail(s) im Postfach`, neu };
  return { starten: false, grund: `nichts Neues (${new Set(gefunden).size} Mails in den Suchen, alle bekannt)` };
}

/**
 * Was nach einem erfolgreichen Claude-Lauf im Status steht: alles, was die Suchen vorher
 * gefunden haben, gilt als gesehen (Claude hat dieselben Suchen selbst ausgefuehrt).
 */
export function nachErfolg({ gefunden = [], merkmalNeu = null, jetzt = new Date() } = {}) {
  const gesehen = [...new Set(gefunden)].sort().slice(-GESEHEN_MAX);
  return { letzterClaudeOk: true, letzterClaudeTag: berlinZeit(jetzt).datum, vorpruefung: { gesehen, merkmal: merkmalNeu } };
}

/** Postfach-Zugang des Nachfass-Versands (gleiches Konto, App-Passwort). */
export function postfachZugangPfad(privat) {
  return path.join(privat, 'nachfassen', 'postfach.json');
}

/**
 * Sammelt fuer beide Teile die Suchen und das Bekannte, fragt das Postfach in EINER
 * IMAP-Verbindung ab und liefert je Teil { gefunden, bekannteIds, unvollstaendig, merkmalNeu }
 * - oder { fehler } fuer alle, wenn die Abfrage nicht ging.
 */
export async function postfachAbfragen({ privat, suchen = suchenNurLesend, zugangLesen = lesePostfach } = {}) {
  const zugang = zugangLesen(postfachZugangPfad(privat));
  if (!zugang.zugang) return { fehler: `kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})` };
  const domains = lieferantenDomains(privat);
  const b = belegeBekannt({ privatDir: privat, domains, dienstleister: dienstleisterRegeln(privat) });
  const letzter = leseBelege(lieferbelegePfad(privat)).laeufe.at(-1);
  const teile = {
    lieferbelege: { suchen: suchenLieferbelege(b), bekannteIds: b.mailIds, unvollstaendig: letzter?.vollstaendig === false, merkmalNeu: merkmal([...b.domains, ...b.dienstleister.map(r => `${r.domain}|${[...r.kennzeichen].sort().join(',')}`)]) },
    serviceanfragen: { suchen: [...SUCHEN_SERVICE], bekannteIds: serviceBekannt({ privatDir: privat }).mailIds, unvollstaendig: false, merkmalNeu: null },
  };
  const alle = Object.values(teile).flatMap(t => t.suchen);
  let ergebnisse;
  try { ergebnisse = await suchen(zugang.zugang, alle); } catch (e) { return { fehler: String(e?.message || e).slice(0, 160) }; }
  let i = 0;
  const aus = {};
  for (const [id, t] of Object.entries(teile)) {
    const gefunden = t.suchen.flatMap(() => ergebnisse[i++] || []);
    aus[id] = { gefunden, bekannteIds: t.bekannteIds, unvollstaendig: t.unvollstaendig, merkmalNeu: t.merkmalNeu, suchen: t.suchen.length };
  }
  return aus;
}
