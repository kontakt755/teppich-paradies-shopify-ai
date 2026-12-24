/**
 * Service-Anfragen bekommen ihren Stand aus Lexware zurueck (Paket Nachfassen 23.12.2026).
 *
 * Anlass: Am 23.12.2026 stand keine einzige Service-Anfrage je auf "Angebot" oder "Gewonnen",
 * obwohl laut Lexware mindestens zwei gewonnen waren und drei ein offenes Angebot hatten. Der Kunde
 * wird in Lexware neu angelegt, eine Verbindung zur S-Nummer gibt es nicht.
 *
 * Abgleich nur ueber E-Mail und Telefon (nie ueber den Namen - gleiche Namen, andere Person):
 *   - Kontakt passt, wenn eine seiner Adressen gleich der E-Mail der Anfrage ist oder eine seiner
 *     Nummern gleich der Telefonnummer (telefonSchluessel).
 *   - Zaehlen nur Angebote ab drei Tage vor dem Anfragetag (aeltere gehoeren zu einem anderen Auftrag).
 *   - angenommenes Angebot -> "Gewonnen", sonst offenes Angebot -> "Angebot".
 *   - Nur vorwaerts: nie zurueck, nie "Verloren" ueberschreiben, und einen Schritt, den der
 *     Abgleich schon einmal gesetzt hat, nicht noch einmal (hat ihn ein Mensch zurueckgenommen,
 *     gilt das).
 *   - Mehrdeutig (zwei Lexware-Kontakte zu einer Anfrage, oder ein Kontakt zu zwei Anfragen):
 *     nichts setzen, als "bitte pruefen" in service-abgleich.json vermerken.
 *
 * Gelesen werden nur lokale Dateien (offen.json, kontakte.json aus der Lexware-Routine); kein
 * Lexware-Zugriff, nichts wird in Lexware geschrieben. Schreiber von serviceanfragen.json ist
 * der Dashboard-Dienst ueber aendern().
 */
import fs from 'node:fs';
import path from 'node:path';
import { leseAlle, aendern, serviceanfragenPfad } from './serviceanfragen.mjs';
import { serviceOffen } from '../../docs/ai-dashboard/lib/serviceanfragen.mjs';
import { telefonSchluessel } from '../../docs/ai-dashboard/lib/angebote-nachfassen.mjs';
import { lexwareAngebotePfad, lexwareKontaktePfad, leseKontakte, schreibeAngebote } from './lexware-angebote.mjs';

export const LEXWARE_AKTEUR = 'automatisch aus Lexware';
const RANG = Object.freeze({ neu: 0, kontaktiert: 1, termin: 2, angebot: 3, gewonnen: 4 });
const VORLAUF_TAGE = 3;
const TAG_MS = 86_400_000;

export const serviceAbgleichPfad = dir => path.join(dir, 'lexware-angebote', 'service-abgleich.json');

/** Schon einmal automatisch auf diesen Status gesetzt? Der Verlauf sagt es ("Kontaktiert → Gewonnen"). */
function schonGesetzt(e, label) {
  return (e.verlauf || []).some(v => v.wer === LEXWARE_AKTEUR && String(v.was || '').endsWith(`→ ${label}`));
}

const LABEL = { angebot: 'Angebot', gewonnen: 'Gewonnen' };

/**
 * Reine Rechnung: welche Anfrage bekommt welchen Status, welche ist mehrdeutig?
 * @param {object[]} anfragen   Eintraege aus serviceanfragen.json
 * @param {{ angebote?: object[], angenommen?: object[] }} lexware  Inhalt von offen.json
 * @param {Record<string, { emails: string[], telefone: string[] }>} kontakte
 * @returns {{ setzen: { id, status, nummer }[], pruefen: { id, grund, nummern }[] }}
 */
export function serviceStandAusLexware(anfragen, lexware, kontakte) {
  const angebote = [
    ...(lexware?.angenommen || []).map(a => ({ ...a, angenommen: true })),
    ...(lexware?.angebote || []).map(a => ({ ...a, angenommen: false })),
  ].filter(a => a.kontaktId && /^\d{4}-\d{2}-\d{2}$/.test(a.datum || ''));
  const offen = anfragen.filter(serviceOffen);
  const treffer = new Map(); // Anfrage-ID -> { kontaktIds, relevante Angebote }
  for (const e of offen) {
    const mail = String(e.email || '').trim().toLowerCase();
    const tel = telefonSchluessel(e.telefon);
    const ab = Date.parse(`${e.datum}T00:00:00Z`) - VORLAUF_TAGE * TAG_MS;
    const ids = Object.entries(kontakte || {})
      .filter(([, k]) => (mail && (k.emails || []).includes(mail)) || (tel && (k.telefone || []).some(t => telefonSchluessel(t) === tel)))
      .map(([id]) => id);
    const passend = angebote.filter(a => ids.includes(a.kontaktId) && Date.parse(`${a.datum}T00:00:00Z`) >= ab);
    if (passend.length) treffer.set(e.id, { kontaktIds: [...new Set(passend.map(a => a.kontaktId))], angebote: passend });
  }
  // Ein Kontakt, mehrere Anfragen: welche gemeint ist, weiss nur ein Mensch.
  const jeKontakt = new Map();
  for (const [id, t] of treffer) for (const k of t.kontaktIds) jeKontakt.set(k, [...(jeKontakt.get(k) || []), id]);
  const setzen = [], pruefen = [];
  for (const e of offen) {
    const t = treffer.get(e.id);
    if (!t) continue;
    const nummern = t.angebote.map(a => a.nummer).filter(Boolean);
    if (t.kontaktIds.length > 1) { pruefen.push({ id: e.id, grund: 'mehrere Lexware-Kontakte passen', nummern }); continue; }
    if ((jeKontakt.get(t.kontaktIds[0]) || []).length > 1) { pruefen.push({ id: e.id, grund: 'derselbe Lexware-Kontakt passt zu mehreren Anfragen', nummern }); continue; }
    const gewonnen = t.angebote.find(a => a.angenommen);
    const ziel = gewonnen ? 'gewonnen' : 'angebot';
    if (RANG[ziel] <= (RANG[e.status] ?? 99) || schonGesetzt(e, LABEL[ziel])) continue;
    setzen.push({ id: e.id, status: ziel, nummer: (gewonnen || t.angebote[0]).nummer || null });
  }
  return { setzen, pruefen };
}

function leseJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e?.code === 'ENOENT') return null;
    throw new Error(`${path.basename(file)} ist nicht lesbar oder beschädigt`);
  }
}

/**
 * Laeuft im Dashboard-Dienst (Takt) und nach jedem Lexware-Abruf. Ohne Lexware-Ablage tut er nichts.
 * Schreibt service-abgleich.json: was gesetzt wurde und was jemand pruefen soll (nur Kennungen).
 */
export function serviceLexwareAbgleichen(dir, { jetzt = new Date() } = {}) {
  const lexware = leseJson(lexwareAngebotePfad(dir));
  if (!lexware?.angebote) return { verfuegbar: false, gesetzt: [], pruefen: [] };
  const datei = serviceanfragenPfad(dir);
  const { setzen, pruefen } = serviceStandAusLexware(leseAlle(datei), lexware, leseKontakte(lexwareKontaktePfad(dir)));
  for (const s of setzen) aendern(datei, s.id, { status: s.status }, { actor: LEXWARE_AKTEUR, jetzt });
  const alt = leseJson(serviceAbgleichPfad(dir)) || {};
  schreibeAngebote(serviceAbgleichPfad(dir), {
    ...alt, version: 1, lexwareAm: jetzt.toISOString(), lexwareStand: lexware.stand || null,
    pruefen: Object.fromEntries(pruefen.map(p => [p.id, { grund: p.grund, nummern: p.nummern }])),
    zuletztGesetzt: setzen.length ? setzen.map(s => ({ ...s, am: jetzt.toISOString() })) : (alt.zuletztGesetzt || []),
  });
  return { verfuegbar: true, gesetzt: setzen, pruefen };
}

/** "Bitte pruefen" je Anfrage fuer die Liste der Service-Anfragen (ohne Angebotsnummern: die sind Inhabersache). */
export function lexwarePruefenJeAnfrage(dir) {
  try { return leseJson(serviceAbgleichPfad(dir))?.pruefen || {}; } catch { return {}; }
}
