/**
 * GEL-Abholung automatisch buchen (Benutzer 10.12.2026).
 *
 * Wer im GEL-Portal eine Sendung auf "Abholauftrag" setzt (Status "Versandauftrag ist abholbereit"), hat die Ware
 * fertig gepackt - die Spedition holt spaetestens am naechsten Werktag ab. Deshalb gilt die Freigabe als Versand:
 *   - Positionen der Bestellung (Referenz "#1284") noch nicht "raus": Schritt "raus" mit GEL-Sendungsnummer -
 *     Shopify bucht den Versand mit Verfolgungslink und schickt dem Kunden die Versandmail (wie "An Kunden raus").
 *   - schon "raus", aber ohne Nummer: Nummer lokal und an der Shopify-Sendung nachtragen (ohne Kundenmail).
 * Je Sendungsnummer genau einmal (Zustand sekretaer/gel-abholung.json); Sendungen ohne Bestellreferenz und
 * "In Bearbeitung" (noch nicht freigegeben) bleiben unberuehrt. Freigeben selbst macht weiter nur der Mensch.
 */
import fs from 'node:fs';
import path from 'node:path';
import { GEL_PORTAL, gelAnmelden, gelPasswort, leseGelKonfig, leseGelZugang, leseGelJournal, gelPasswortMerken, gelFehlerOhneWerte, istAbgelehnt } from './gel-portal.mjs';
import { positionKey } from './auftragsstatus.mjs';
import { lieferwegVon } from '../../docs/ai-dashboard/lib/lieferweg.mjs';

/** Hoechstens alle 30 Minuten, nur tagsueber (Berlin 7-20 Uhr): eine Anmeldung und eine Seite je Lauf. */
export const ABSTAND_MIN = 30;
export const STUNDEN = Object.freeze({ von: 7, bis: 20 });
/** Kettelware liegt Wochen im Portal, bevor sie freigegeben wird (10.12.2026: vorher 14 Tage, dann fiel sie still heraus). */
export const RUECKBLICK_TAGE = 45;

const zustandPfad = privat => path.join(privat, 'sekretaer', 'gel-abholung.json');
export function leseAbholZustand(privat) {
  try { return JSON.parse(fs.readFileSync(zustandPfad(privat), 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return { version: 1, letzterAbruf: null, sendungen: {} };
    // Nie e.message: bei kaputtem JSON zitiert Node darin den Dateiinhalt.
    throw new Error(`gel-abholung.json nicht lesbar: ${e.code || 'kein gültiges JSON'}`);
  }
}
function schreibeZustand(privat, z) {
  const datei = zustandPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(z, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const titel = (zeile, feld) => zeile.match(new RegExp(`title="${feld}:\\s*([^"]*)"`))?.[1]?.trim() ?? null;

/** Sendungsliste (shipment_list.jsp) -> [{ snr, referenz, status, datum }]. Zeilen ohne Auftragsnummer fallen weg. */
export function leseGelListe(html) {
  const out = [];
  for (const m of String(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const snr = titel(m[1], 'Auftragsnummer');
    const status = titel(m[1], 'Sendungsstatus');
    if (!snr || !/^\d{6,20}$/.test(snr) || status === null) continue;
    out.push({ snr, referenz: titel(m[1], 'Referenz') || '', status, datum: titel(m[1], 'Sendungsdatum') });
  }
  return out;
}

/** Freigegeben = alles ausser "In Bearbeitung" (gerade angelegt, Status V). Geloeschte laedt die Liste nicht. */
export const istFreigegeben = z => Boolean(z?.status) && !/in bearbeitung|storn|gel(ö|oe)scht|abgelehnt|fehler/i.test(z.status);

const ttmmjjjj = d => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
export function listenUrl(jetzt = new Date()) {
  const q = new URLSearchParams({ p_action: 'load', p_date_from: ttmmjjjj(new Date(jetzt.getTime() - RUECKBLICK_TAGE * 86_400_000)), p_date_to: ttmmjjjj(jetzt),
    p_load_type: '0', p_status_type: '0', p_dlv_status: '0', p_sorted_by: 'DATE', sortad: 'ASC', p_snr: '*', p_reference: '*', p_cnr: '*' });
  return `${GEL_PORTAL.basis}/gel/customer/shipment_list.jsp?${q}`;
}

/** Anmelden und die Sendungen der letzten RUECKBLICK_TAGE lesen. Wirft bei jedem Zweifel. */
export async function gelListeHolen({ zugang, passwort, fetchImpl = fetch, jetzt = new Date() }) {
  try { return await listeHolenRoh({ zugang, passwort, fetchImpl, jetzt }); } catch (e) { throw gelFehlerOhneWerte(e, { zugang, passwort }); }
}
async function listeHolenRoh({ zugang, passwort, fetchImpl, jetzt }) {
  const sitzung = await gelAnmelden({ zugang, passwort, fetchImpl });
  const r = await fetchImpl(listenUrl(jetzt), { headers: { cookie: sitzung }, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
  if (r.status !== 200) throw new Error(`GEL-Sendungsliste nicht lesbar (HTTP ${r.status})`);
  const html = Buffer.from(await r.arrayBuffer()).toString('latin1');
  if (!/Sendungsstatus|Summe:/.test(html)) throw new Error('GEL-Sendungsliste: Aufbau unbekannt');
  return leseGelListe(html);
}

const RAUS = new Set(['raus', 'erledigt']);

/**
 * Rein: was ist je freigegebener Sendung zu tun?
 * @returns {{ snr, orderId, bestellung, art: 'buchen'|'nachtragen'|'nichts', lineItemIds: string[], grund?: string }[]}
 */
export function planeAbholung({ zeilen = [], auftraege = [], statusAlle = {}, erledigt = {} }) {
  const plan = [];
  const genommen = new Set();
  for (const z of zeilen) {
    if (!istFreigegeben(z) || erledigt[z.snr]) continue;
    // "#1284", von Hand auch "#1217 - Name": die Bestellnummer vorn zaehlt. Ohne Bestellbezug: nicht unsere Sache.
    const nr = String(z.referenz || '').trim().match(/^#(\d+)\b/)?.[1];
    if (!nr) continue;
    const ref = `#${nr}`;
    const a = auftraege.find(x => x?.name === ref);
    if (!a) { plan.push({ snr: z.snr, orderId: null, bestellung: ref, art: 'nichts', lineItemIds: [], grund: 'Bestellung nicht gefunden' }); continue; }
    if (a.testbestellung || a.storniert) { plan.push({ snr: z.snr, orderId: a.id, bestellung: ref, art: 'nichts', lineItemIds: [], grund: a.storniert ? 'storniert' : 'Testbestellung' }); continue; }
    if (genommen.has(a.id)) { plan.push({ snr: z.snr, orderId: a.id, bestellung: ref, art: 'nichts', lineItemIds: [], grund: 'zweite GEL-Sendung derselben Bestellung - bitte von Hand eintragen' }); continue; }
    genommen.add(a.id);
    const eintrag = p => statusAlle[positionKey(a.id, p.lineItemId)] || null;
    const positionen = (a.positionen || []).filter(p => p?.lineItemId && !p.istMuster && (p.eigenleistung || (p.menge ?? 1) > 0));
    // Ware, die wir verschicken (ueber uns, aus dem Lager, vom Kettler); Hersteller-Direktlieferung faehrt nicht mit unserer GEL-Sendung.
    const vonUns = positionen.filter(p => p.eigenleistung || ['uns', 'lager', 'kettler'].includes(lieferwegVon(p, eintrag(p))?.weg));
    if (!vonUns.some(p => !p.eigenleistung)) { plan.push({ snr: z.snr, orderId: a.id, bestellung: ref, art: 'nichts', lineItemIds: [], grund: 'keine Ware, die wir verschicken' }); continue; }
    const offen = vonUns.filter(p => !RAUS.has(eintrag(p)?.status));
    if (offen.some(p => !p.eigenleistung)) {
      plan.push({ snr: z.snr, orderId: a.id, bestellung: ref, art: 'buchen', lineItemIds: offen.map(p => p.lineItemId) });
      continue;
    }
    const ohneNummer = vonUns.filter(p => !p.eigenleistung && eintrag(p)?.status === 'raus' && !eintrag(p)?.sendungsnummer);
    if (ohneNummer.length) plan.push({ snr: z.snr, orderId: a.id, bestellung: ref, art: 'nachtragen', lineItemIds: ohneNummer.map(p => p.lineItemId) });
    else plan.push({ snr: z.snr, orderId: a.id, bestellung: ref, art: 'nichts', lineItemIds: [], grund: 'schon als verschickt eingetragen' });
  }
  return plan;
}

const berlinStunde = d => Number(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' }).formatToParts(d).find(t => t.type === 'hour')?.value);

/**
 * Takt des Dashboard-Dienstes. `buchen({orderId, lineItemIds, snr})` und `nachtragen({orderId, lineItemIds, snr})`
 * fuehrt der Aufrufer aus (scripts/dashboard-api.mjs) und liefert { status, text }. Gibt Zahlen und Zeilen zurueck.
 */
export async function gelAbholungLauf({ privat, auftraege, statusAlle, buchen, nachtragen, jetzt = new Date(), passwortLesen = gelPasswort, listeHolen = gelListeHolen, erzwingen = false }) {
  const ergebnis = { abgerufen: false, gebucht: 0, nachgetragen: 0, zeilen: [], fehler: [] };
  if (!leseGelKonfig(privat).aktiv || leseGelJournal(privat).anmeldungAbgelehnt) return ergebnis;
  const z = leseAbholZustand(privat);
  if (z.anmeldungAbgelehnt) return ergebnis;
  const h = berlinStunde(jetzt);
  const faellig = !z.letzterAbruf || jetzt.getTime() - Date.parse(z.letzterAbruf) >= ABSTAND_MIN * 60_000;
  if (!erzwingen && (!faellig || h < STUNDEN.von || h >= STUNDEN.bis)) return ergebnis;
  z.letzterAbruf = jetzt.toISOString();
  let zugang;
  try { zugang = leseGelZugang(privat); } catch (e) { schreibeZustand(privat, z); ergebnis.fehler.push(e.message); return ergebnis; }
  const passwort = passwortLesen(zugang);
  gelPasswortMerken(privat, passwort);
  if (!passwort) { schreibeZustand(privat, z); ergebnis.fehler.push('GEL-Passwort fehlt im Schlüsselbund'); return ergebnis; }
  let zeilen;
  try { zeilen = await listeHolen({ zugang, passwort, jetzt }); } catch (e) {
    const m = String(e?.message || e).split('\n')[0];
    // Eine abgelehnte Anmeldung wird nie wiederholt (Kontosperre); zuruecksetzen nur von Hand.
    if (istAbgelehnt(e)) z.anmeldungAbgelehnt = jetzt.toISOString();
    schreibeZustand(privat, z);
    ergebnis.fehler.push(m);
    return ergebnis;
  }
  ergebnis.abgerufen = true;
  for (const s of planeAbholung({ zeilen, auftraege, statusAlle, erledigt: z.sendungen })) {
    let r = { status: 'nichts', text: s.grund || '' };
    try {
      // eslint-disable-next-line no-await-in-loop -- Bestellungen nacheinander, nie gleichzeitig
      if (s.art === 'buchen') r = await buchen(s);
      // eslint-disable-next-line no-await-in-loop
      else if (s.art === 'nachtragen') r = await nachtragen(s);
    } catch (e) { r = { status: 'fehler', text: String(e?.message || e).split('\n')[0].slice(0, 200) }; }
    // Je Sendung genau einmal - auch nach einem Fehler: der steht als Vermerk im Control Center ("nachbuchen").
    // Nur "Bestellung nicht gefunden" kommt wieder: der Bestellexport kann der Freigabe hinterherhinken.
    if (s.art === 'nichts' && !s.orderId) continue;
    z.sendungen[s.snr] = { bestellung: s.bestellung, art: s.art, status: r.status, text: r.text || null, am: jetzt.toISOString() };
    if (s.art === 'buchen' && ['gebucht', 'bereits', 'teilweise'].includes(r.status)) ergebnis.gebucht += 1;
    if (s.art === 'nachtragen' && r.status === 'nachgetragen') ergebnis.nachgetragen += 1;
    if (s.art !== 'nichts') ergebnis.zeilen.push(`${s.bestellung}: ${r.text || r.status}`);
    if (r.status === 'fehler' || r.status === 'unklar') ergebnis.fehler.push(`${s.bestellung}: ${r.text || r.status}`);
  }
  schreibeZustand(privat, z);
  return ergebnis;
}
