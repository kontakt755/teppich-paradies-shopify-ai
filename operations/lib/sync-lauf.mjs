/**
 * Merker "Sync-Lauf laeuft" ($TP_PRIVAT_DIR/sync-lauf.json) und kurzes Warten darauf.
 *
 * Der Sync-Dienst (operations/scripts/sync-dienst.mjs) setzt den Merker zu Beginn jedes Laufs und loescht
 * ihn am Ende. Getaktete Dienste, die Shopify schreiben (Preisfilter, Bestand, Festpreis, Angebote), warten
 * vor dem Start, solange er steht (operations/scripts/dienst-status.mjs, STATUS_DATEIEN `wartetAufSync`).
 * Hintergrund: 23.12.2026 15:09Z fiel der Preisfilter mitten in einen Sync-Lauf und brach mit
 * "Throttled" ab - der eine erlaubte Neuversuch (AGENTS.md) lag wieder im Lauf.
 *
 * Nie dauerhaft blockieren: hoechstens `maxMs` warten, danach laeuft der Dienst trotzdem. Ein Merker,
 * dessen Prozess nicht mehr lebt oder der aelter als `veraltetMs` ist (abgestuerzter Lauf), zaehlt nicht.
 */

import fs from 'node:fs';
import path from 'node:path';

export const SYNC_MERKER = 'sync-lauf.json';
/** Laengster normaler Lauf (mit Lexikon und Bestand) rund 6,5 Minuten; danach gilt der Merker als liegengeblieben. */
export const MERKER_VERALTET_MS = 15 * 60_000;
export const STANDARD_WARTEN_MS = 5 * 60_000;
const PRUEF_MS = 2_000;

const merkerPfad = (dir) => path.join(dir, SYNC_MERKER);

function prozessLebt(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

/** Setzt den Merker (atomar). Ein Fehler hier haelt den Sync nie auf: dann warten die anderen eben nicht. */
export function setzeSyncMerker(dir, { pid = process.pid, jetzt = Date.now, art = null } = {}) {
  const ziel = merkerPfad(dir);
  const tmp = `${ziel}.${pid}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ pid, seit: new Date(jetzt()).toISOString(), ...(art ? { art } : {}) }));
    fs.renameSync(tmp, ziel);
    return true;
  } catch {
    fs.rmSync(tmp, { force: true });
    return false;
  }
}

/** Loescht den Merker, aber nur den eigenen (ein neuer Dienst nach Neustart koennte schon seinen gesetzt haben). */
export function loescheSyncMerker(dir, { pid = process.pid } = {}) {
  const m = leseSyncMerker(dir);
  if (!m || m.pid !== pid) return false;
  fs.rmSync(merkerPfad(dir), { force: true });
  return true;
}

export function leseSyncMerker(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(merkerPfad(dir), 'utf8'));
    return m && typeof m === 'object' ? m : null;
  } catch { return null; }
}

/** Laeuft gerade ein Sync-Lauf? Liegengebliebene Merker (Prozess tot, zu alt, unlesbare Zeit) zaehlen nicht. */
export function syncLaeuft(dir, { jetzt = Date.now, lebt = prozessLebt, veraltetMs = MERKER_VERALTET_MS } = {}) {
  const m = leseSyncMerker(dir);
  if (!m) return false;
  const seit = Date.parse(m.seit);
  if (!Number.isFinite(seit) || jetzt() - seit > veraltetMs) return false;
  return lebt(m.pid);
}

/**
 * Wartet, bis kein Sync-Lauf mehr laeuft, hoechstens maxMs.
 * @returns {Promise<{gewartetMs:number, zeitlimit:boolean}>} zeitlimit: Lauf stand noch, es geht trotzdem weiter.
 */
export async function warteAufSyncPause(dir, { maxMs = STANDARD_WARTEN_MS, pruefMs = PRUEF_MS, jetzt = Date.now, warten = (ms) => new Promise((r) => setTimeout(r, ms)), lebt = prozessLebt } = {}) {
  const start = jetzt();
  for (;;) {
    if (!syncLaeuft(dir, { jetzt, lebt })) return { gewartetMs: jetzt() - start, zeitlimit: false };
    const rest = maxMs - (jetzt() - start);
    if (rest <= 0) return { gewartetMs: jetzt() - start, zeitlimit: true };
    // eslint-disable-next-line no-await-in-loop -- bewusst nacheinander pruefen
    await warten(Math.min(pruefMs, rest));
  }
}
