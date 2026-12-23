/**
 * Zugriff auf /api/* des lokalen Servers.
 *
 * fetchEinkauf() liest (jede Ansicht, nicht nur der Einkauf - der Name ist gewachsen) und
 * liefert bei einer Stoerung { verfuegbar: false, fehler: true, hinweis } statt zu werfen.
 * orgSchreiben() schreibt per POST und wirft mit der Fehlermeldung des Servers.
 * Kein Token im Browser: der Server prueft Sitzung und Rolle.
 */

function fehlerText(status, roh) {
  if (status === 404) return 'Diese Daten liegen noch nicht vor.';
  if (status === 401 || status === 403) return 'Dafür fehlt die Berechtigung – oder die Anmeldung ist abgelaufen.';
  if (status >= 500) return 'Das Dashboard am Mac antwortet gerade nicht. Läuft es noch?';
  return roh || 'Unbekannter Fehler';
}

import { merkeStoerung } from './helfer.mjs';
import { markiereSitzungAbgelaufen } from './sitzung.mjs';

/**
 * Gescheiterte Aufrufe als Ereignis melden. "Fehler melden"
 * (bausteine/fehler-melden.mjs) haengt die letzten davon an die Meldung - der
 * Kern kennt den Baustein nicht, deshalb ein Ereignis statt eines Imports.
 * 404 bleibt aussen vor: das heisst hier "Export noch nicht da", kein Fehler.
 */
/** Ladenpost: Rueckfragen und Hinweise nennen Kundenadressen und Uhrzeiten aus kontakt@; an Fehlermeldungen haengt nur die Art. */
export function fehlerZusatz(pfad, status, text) {
  if (/^\/api\/laden\/post-/.test(String(pfad || '')) && status >= 400 && status < 500) return status === 409 ? 'Rückfrage' : 'Hinweis an den Laden';
  return text || '';
}
function meldeApiFehler(methode, pfad, status, text) {
  if (status === 401) markiereSitzungAbgelaufen();
  if (status === 404 || typeof window === 'undefined') return;
  // Nur echte Stoerungen (Server kaputt, keine Verbindung) bekommen den
  // Melden-Knopf - eine fehlende Berechtigung ist kein Fehler im Dashboard.
  if (!status || status >= 500) merkeStoerung();
  try { window.dispatchEvent(new CustomEvent('tp-api-fehler', { detail: `${methode} ${pfad} → ${status || 'keine Verbindung'}: ${fehlerZusatz(pfad, status, text)}` })); } catch { /* nur Zusatzinfo */ }
}

/**
 * Pausen zwischen den Leseversuchen. Nach einem Update startet der Dienst am Mac neu und ist
 * ein paar Sekunden weg - das soll niemand als Fehler sehen. Nur fuer Lesen: ein Schreibzugriff
 * wird nie wiederholt.
 */
export const LESE_PAUSEN_MS = Object.freeze([700, 2000, 4000]);

async function holeGeduldig(path, pausen) {
  for (let i = 0; ; i += 1) {
    try {
      const r = await fetch(path, { cache: 'no-store' });
      if (r.status !== 502 || i >= pausen.length) return r;
    } catch (e) {
      if (i >= pausen.length) throw e;
    }
    await new Promise(fertig => setTimeout(fertig, pausen[i]));
  }
}

/** `servertext`: den Satz des Servers zeigen, wo er mehr sagt als "antwortet nicht" (Ladenpost: Postfach, verschobene Mail). */
export async function fetchEinkauf(path, { pausen = LESE_PAUSEN_MS, servertext = false } = {}) {
  try {
    const r = await holeGeduldig(path, pausen);
    if (!r.ok) {
      // "HTTP 500" sagt niemandem etwas, und eine Stoerung sah bisher aus wie
      // "nichts zu tun" - beides in derselben blassen Box.
      let roh = null;
      try { roh = (await r.json())?.error || null; } catch { /* kein JSON im Fehlerfall */ }
      meldeApiFehler('GET', path, r.status, roh);
      return { verfuegbar: false, fehler: true, status: r.status, verbindung: r.status === 502, hinweis: (servertext && [400, 404, 503].includes(r.status) && roh) || fehlerText(r.status, roh) };
    }
    return await r.json();
  } catch (e) {
    meldeApiFehler('GET', path, 0, e.message);
    return { verfuegbar: false, fehler: true, verbindung: true, hinweis: 'Keine Verbindung zum Dashboard am Mac. Läuft es noch?', roh: e.message };
  }
}

export async function orgSchreiben(pfad, rumpf) {
  const r = await fetch(pfad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rumpf) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    meldeApiFehler('POST', pfad, r.status, [j.error, j.technisch].filter(Boolean).join(' | '));
    // Status und Antwort bleiben am Fehler: manche Ablehnung ist eine Rueckfrage
    // (z. B. Sendungsnummer schon an einer anderen Bestellung, versand.mjs).
    throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, daten: j });
  }
  return j;
}
