#!/usr/bin/env node
/**
 * Herzschlag des Macs (launchd-Dienst net.teppich-paradies.herzschlag, alle 5 Minuten): meldet dem
 * Cloudflare Worker `tp-herzschlag` (operations/herzschlag-worker/), dass der Mac lebt, und welche
 * Teile des Sekretaers laufen. Hoert der Worker 15 Minuten nichts, schickt er dem Inhaber eine
 * Telegram-Nachricht. Kein KI-Lauf, nur lesen und melden.
 *
 *   node operations/scripts/herzschlag.mjs            # Ping senden
 *   node operations/scripts/herzschlag.mjs --trocken  # nur pruefen und anzeigen, nichts senden
 *
 * Zugang: $TP_PRIVAT_DIR/sekretaer/herzschlag-zugang.json ({ url, secret }, Rechte 600), angelegt von
 * operations/scripts/herzschlag-worker-einrichten.mjs. Das Secret steht nie in Ausgaben.
 * Exit 0 = gesendet oder nicht eingerichtet; 1 = Senden fehlgeschlagen; 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir, schreibStatus } from '../lib/routinen.mjs';

import { merkePing, merkeStoerung, pingFrisch } from '../lib/sekretaer-kurzantwort.mjs';
export const ABHOLER_ALT_MS = 3 * 60_000;
export const DASHBOARD_URL = 'http://127.0.0.1:8001/login';

// Der Name enthaelt „zugang“: so sperrt die Wache des KI-Laufs sekretaer-frage die Datei (frageLesbar), obwohl sonst
// sekretaer/*.json lesbar ist (Codex-Review #2817).
export function herzschlagPfad(privat) { return path.join(privat, 'sekretaer', 'herzschlag-zugang.json'); }
export function abholerPfad(privat) { return path.join(privat, 'sekretaer', 'abholer-herzschlag.json'); }

/** 'fehlt' (Datei fehlt oder unlesbar), 'alt' (aelter als 3 Minuten) oder 'ok'. */
export function pruefeAbholer(privat, jetzt = new Date(), lies = fs.readFileSync) {
  let j;
  try { j = JSON.parse(lies(abholerPfad(privat), 'utf8')); } catch { return 'fehlt'; }
  const t = Date.parse(j?.zeit);
  if (!Number.isFinite(t)) return 'fehlt';
  return jetzt.getTime() - t > ABHOLER_ALT_MS ? 'alt' : 'ok';
}

export async function pruefeDashboard(holen = globalThis.fetch) {
  try {
    const a = await holen(DASHBOARD_URL, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
    return a.status === 200 ? 'ok' : 'aus';
  } catch { return 'aus'; }
}

/** { ok: true, url, secret } oder { ok: false, grund }. */
export function leseZugang(privat, { stat = fs.statSync, lies = fs.readFileSync } = {}) {
  const datei = herzschlagPfad(privat);
  let st;
  try { st = stat(datei); } catch { return { ok: false, grund: 'nicht eingerichtet' }; }
  if ((st.mode & 0o077) !== 0) return { ok: false, grund: 'Zugangsdatei zu offen (chmod 600)' };
  let j;
  try { j = JSON.parse(lies(datei, 'utf8')); } catch { return { ok: false, grund: 'Zugangsdatei ist kein gueltiges JSON' }; }
  const url = typeof j?.url === 'string' && /^https:\/\/\S+$/.test(j.url.trim()) ? j.url.trim() : '';
  const secret = typeof j?.secret === 'string' ? j.secret.trim() : '';
  if (!url || !secret) return { ok: false, grund: 'Zugangsdatei unvollstaendig (url und secret noetig)' };
  return { ok: true, url, secret };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const fehler = deps.fehler || console.error;
  const jetzt = deps.jetzt || new Date();
  const holen = deps.holen || globalThis.fetch;
  const unbekannt = argv.filter(a => a !== '--trocken');
  if (unbekannt.length) { fehler(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const trocken = argv.includes('--trocken');
  const privat = privatDir(env);

  const zugang = leseZugang(privat, deps.zugangDateien || {});
  if (!zugang.ok) {
    aus(`Herzschlag: ${zugang.grund === 'nicht eingerichtet' ? 'nicht eingerichtet (herzschlag-zugang.json fehlt)' : zugang.grund}.`);
    return 0;
  }
  const teile = {
    abholer: pruefeAbholer(privat, jetzt, deps.lies),
    dashboard: await pruefeDashboard(deps.dashboardHolen || holen),
  };
  if (trocken) { aus(`Herzschlag (trocken): ${JSON.stringify(teile)}`); return 0; }

  const status = (neu) => { try { schreibStatus(privat, 'herzschlag', neu, jetzt); } catch { /* Status ist Beiwerk */ } };
  try {
    const a = await holen(`${zugang.url.replace(/\/+$/, '')}/ping`, {
      method: 'POST',
      headers: { authorization: `Bearer ${zugang.secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ teile }),
      signal: AbortSignal.timeout(10_000),
    });
    if (a.status !== 204) throw new Error(`Worker antwortet mit ${a.status}`);
  } catch (e) {
    // Meldung ohne Secret und ohne Laufzeit-Text (kann die URL enthalten).
    const meldung = /^Worker antwortet mit \d+$/.test(e?.message || '') ? e.message : 'Worker nicht erreichbar';
    fehler(`${jetzt.toISOString()} Herzschlag: ${meldung}.`);
    status({ ok: false, art: 'ping', meldung });
    merkeStoerung(privat, jetzt); // der Waechter koennte gleich einen Ausfall melden: keine Kurzantwort (sekretaer-kurzantwort.mjs)
    return 1;
  }
  aus(`${jetzt.toISOString()} Herzschlag gesendet: ${JSON.stringify(teile)}`);
  status({ ok: true, meldung: 'Herzschlag gesendet.', teile });
  // Fuer die Kurzantwort des Sekretaers: Ping angekommen; meldet ein Teil eine Stoerung, gilt sie als Stoerung.
  // War der letzte angenommene Ping zu alt (oder fehlte), endet gerade ein Ausfall: der Waechter schickt gleich seine
  // Entwarnung am Verlauf vorbei - also Stoerung vermerken, bevor der neue Ping zaehlt (Codex zu #2874).
  if (!pingFrisch(privat, jetzt) || Object.values(teile).some(z => z !== 'ok')) merkeStoerung(privat, jetzt);
  merkePing(privat, jetzt);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => process.exit(code), e => { console.error(`Herzschlag: ${e?.message || 'Fehler'}`); process.exit(1); });
}
