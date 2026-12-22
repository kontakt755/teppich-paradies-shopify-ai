#!/usr/bin/env node
/**
 * Neue Google-Bewertungen automatisch beantworten (Auftrag Benutzer 03.12.2026, w-461).
 *
 *   npm run -s google-antworten                       # Dienst: Vorpruefung, formulieren, posten bzw. Entwurf
 *   npm run -s google-antworten -- --trocken          # wie oben, aber nichts posten (zeigt die Texte)
 *   npm run -s google-antworten -- --probe <datei>    # Bewertungen aus Datei statt API, nie posten, kein Status
 *   npm run -s google-antworten -- --anmelden         # OAuth einmalig (Mensch bestaetigt im Browser)
 *   npm run -s google-antworten -- --senden <id> [--text "…"]   # freigegebenen Entwurf posten
 *   npm run -s google-antworten -- --verwerfen <id>   # Entwurf ohne Antwort schliessen
 *
 * Ablauf: Sperre gegen Doppelstart -> Zugang lesen (fehlt er: Status "wartet-zugang", To-do im
 * Control Center, Ende) -> Bewertungen ueber die Google Business Profile API lesen -> ohne KI die
 * neuen unbeantworteten herausfiltern (operations/lib/google-antworten.mjs) -> nur dann Claude
 * (claude -p, Sonnet, ohne Werkzeuge) je Bewertung um einen Text bitten -> Regeln pruefen
 * (ein zweiter Versuch mit den Verstoessen) -> 3-5 Sterne posten und gegenlesen, 1-2 Sterne
 * und Vorwuerfe als Entwurf ablegen und per Mac-Mitteilung melden -> Protokoll und Status.
 *
 * Private Ablage $TP_PRIVAT_DIR/google-antworten/: zugang.json (0600: OAuth-Client, Refresh-Token,
 * Konto und Standort), protokoll.jsonl (jede gepostete Antwort), entwuerfe.json, status.json.
 * Doku: operations/README.md, Abschnitt "Google-Bewertungen beantworten".
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mitteilung } from '../lib/mac-mitteilung.mjs';
import {
  normalisiere, neueOffene, einstufen, pruefeAntwort, promptFuer, antwortAus, protokollZeile,
  statusAus, auszug,
} from '../lib/google-antworten.mjs';

export const SCOPE = 'https://www.googleapis.com/auth/business.manage';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const KONTEN_URL = 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts';
const STANDORTE_URL = konto => `https://mybusinessbusinessinformation.googleapis.com/v1/${konto}/locations?readMask=name,title&pageSize=100`;
const BEWERTUNGEN_URL = (standort, token) => `https://mybusiness.googleapis.com/v4/${standort}/reviews?pageSize=50&orderBy=updateTime%20desc${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
/** Mehr als so viele Seiten (je 50) braucht die Vorpruefung nie: alles Aeltere ist beantwortet oder ausserhalb der Automatik. */
const MAX_SEITEN = 4;

export const HANDGRIFF = 'Zugang zur Google Business Profile API fehlt. Einmalig: (1) API-Zugang bei Google beantragen (Formular „GBP API access“, mit dem Konto, das das Profil verwaltet), (2) im Cloud-Projekt die drei Business-Profile-APIs aktivieren und einen OAuth-Client „Desktop“ anlegen, (3) am Mac `npm run -s google-antworten -- --anmelden` ausführen und im Browser mit dem Profil-Konto bestätigen.';

export function ablage(env = process.env) {
  const privat = env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const ga = path.join(privat, 'google-antworten');
  return {
    dir: ga,
    zugang: path.join(ga, 'zugang.json'),
    protokoll: path.join(ga, 'protokoll.jsonl'),
    entwuerfe: path.join(ga, 'entwuerfe.json'),
    status: path.join(ga, 'status.json'),
    sperre: path.join(ga, 'lauf.lock'),
  };
}

const liesJson = (f, ersatz) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return ersatz; } };
function schreibJson(f, daten, modus) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten, null, 2)}\n`, modus ? { mode: modus } : undefined);
  fs.renameSync(tmp, f);
}

export function liesProtokoll(f) {
  try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(z => JSON.parse(z)); } catch { return []; }
}

export function argumente(argv) {
  const a = { trocken: false, probe: null, anmelden: false, senden: null, verwerfen: null, text: null };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--trocken') a.trocken = true;
    else if (x === '--anmelden') a.anmelden = true;
    else if (x === '--probe') a.probe = argv[++i];
    else if (x === '--senden') a.senden = argv[++i];
    else if (x === '--verwerfen') a.verwerfen = argv[++i];
    else if (x === '--text') a.text = argv[++i];
    else throw new Error(`Unbekanntes Argument: ${x}`);
  }
  if ((a.probe === undefined) || (a.senden === undefined) || (a.verwerfen === undefined) || (a.text === undefined)) throw new Error('Argument ohne Wert');
  return a;
}

// --- Google ---------------------------------------------------------------

export async function zugriffstoken(zugang, { holen = fetch } = {}) {
  const r = await holen(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: zugang.clientId, client_secret: zugang.clientSecret, refresh_token: zugang.refreshToken, grant_type: 'refresh_token' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error(`Anmeldung bei Google abgelehnt (${j.error || r.status})`), { zugang: true });
  return j.access_token;
}

async function api(url, token, { holen = fetch, methode = 'GET', body } = {}) {
  const r = await holen(url, { method: methode, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(`Google API ${r.status}: ${j.error?.status || ''} ${j.error?.message || ''}`.trim());
    // 403 mit Kontingent 0 heisst: der API-Zugang ist bei Google noch nicht freigeschaltet.
    if (r.status === 401 || r.status === 403) e.zugang = true;
    throw e;
  }
  return j;
}

export async function bewertungenLesen(zugang, token, deps = {}) {
  const alle = [];
  let seite = null;
  for (let i = 0; i < MAX_SEITEN; i++) {
    const j = await api(BEWERTUNGEN_URL(zugang.standort, seite), token, deps);
    alle.push(...(j.reviews || []));
    seite = j.nextPageToken;
    if (!seite) break;
  }
  return alle.map(normalisiere);
}

/** Text fuer den Vergleich: Unicode NFC, Zeilenumbrueche und Leerraum zu einem Leerzeichen. */
export function vergleichsText(t) {
  return String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

const PAUSE = ms => new Promise(r => setTimeout(r, ms));

/**
 * Antwort setzen und zurueckpruefen. Die PUT-Anfrage wirft bei Fehler (dann ist nichts gepostet).
 * Danach bis zu `versuche` Gegenproben mit Wartezeit (Google liefert die Antwort manchmal verzoegert
 * oder leicht normalisiert). Bleibt die Gegenprobe offen (Textabweichung, 404, Lesefehler), wirft das
 * NICHT: die Antwort ist gesendet und wird nie automatisch noch einmal gesendet.
 * Liefert { gegenprobe: 'ok' | 'offen', hinweis }.
 */
export async function antwortPosten(b, text, token, deps = {}) {
  const { versuche = 3, wartenMs = 3000, warten = PAUSE, ...apiDeps } = deps;
  await api(`https://mybusiness.googleapis.com/v4/${b.name}/reply`, token, { ...apiDeps, methode: 'PUT', body: { comment: text } });
  let hinweis = '';
  for (let i = 0; i < versuche; i++) {
    if (i > 0 || wartenMs) await warten(wartenMs);
    try {
      const zurueck = await api(`https://mybusiness.googleapis.com/v4/${b.name}`, token, apiDeps);
      if (vergleichsText(zurueck.reviewReply?.comment) === vergleichsText(text)) return { gegenprobe: 'ok', hinweis: '' };
      hinweis = 'Antwort steht (noch) nicht mit diesem Text an der Bewertung';
    } catch (e) {
      hinweis = String(e?.message || e).slice(0, 160);
    }
  }
  return { gegenprobe: 'offen', hinweis };
}

// --- Claude ---------------------------------------------------------------

function claudeBin(env) {
  if (env.TP_CLAUDE_BIN) return env.TP_CLAUDE_BIN;
  const lokal = path.join(os.homedir(), '.local', 'bin', 'claude');
  return fs.existsSync(lokal) ? lokal : 'claude';
}

/** claude -p nur zum Formulieren: ohne Werkzeuge, ohne Sitzung, in der privaten Ablage (kein Projekt-Kontext). */
export function formuliere(prompt, { env = process.env, cwd, zeitlimitMs = 180_000 } = {}) {
  const sauber = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(CLAUDE|ANTHROPIC_)/.test(k)));
  const nutzer = env.USER || env.LOGNAME || os.userInfo().username;
  const args = ['-p', '--model', 'sonnet', '--tools', '', '--output-format', 'json', '--no-session-persistence', '--disable-slash-commands', '--permission-mode', 'dontAsk', '--', prompt];
  return new Promise((resolve, reject) => {
    const kind = spawn(claudeBin(env), args, { cwd, env: { ...sauber, USER: nutzer, LOGNAME: nutzer }, stdio: ['ignore', 'pipe', 'pipe'] });
    let aus = ''; let fehler = '';
    const uhr = setTimeout(() => kind.kill('SIGTERM'), zeitlimitMs);
    kind.stdout.on('data', d => { aus += d; });
    kind.stderr.on('data', d => { fehler += d; });
    kind.on('error', e => { clearTimeout(uhr); reject(e); });
    kind.on('close', code => {
      clearTimeout(uhr);
      if (code !== 0) return reject(new Error(`claude endete mit ${code}: ${fehler.slice(0, 200)}`));
      resolve(antwortAus(aus));
    });
  });
}

/** Text holen und pruefen; ein zweiter Versuch mit den Verstoessen. Liefert { text, fehler }. */
export async function antwortFuer(b, { fruehere, namen = [], formulieren = formuliere, cwd, env } = {}) {
  let text = await formulieren(promptFuer(b, { fruehere }), { cwd, env });
  let fehler = pruefeAntwort(text, b, { fruehere, namen });
  if (fehler.length) {
    text = await formulieren(promptFuer(b, { fruehere, vorigeFehler: fehler }), { cwd, env });
    fehler = pruefeAntwort(text, b, { fruehere, namen });
  }
  return { text, fehler };
}

// --- Ablauf ---------------------------------------------------------------

/**
 * Ein Lauf ueber eine Liste Bewertungen. `posten` ist im Trocken- und Probelauf null.
 * Liefert { gepostet: [...], entwuerfe: [...], uebersprungen: [...] }.
 */
export async function bearbeite(bewertungen, { jetzt = new Date(), protokoll = [], entwuerfe = [], namen = [], posten, formulieren, cwd, env, log = console.log, beiGepostet = null } = {}) {
  const offen = neueOffene(bewertungen);
  const bekannt = new Set(entwuerfe.map(e => e.id));
  // Schon (auch mit offener Gegenprobe) gepostet: nie ein zweites Mal senden.
  const geposted = new Set(protokoll.map(p => p.id).filter(Boolean));
  const fruehere = protokoll.map(p => p.antwort).filter(Boolean).slice(-12);
  const ergebnis = { gepostet: [], entwuerfe: [], uebersprungen: [], fehler: [], gegenprobeOffen: [] };
  for (const b of offen) {
    if (bekannt.has(b.id) || geposted.has(b.id)) { ergebnis.uebersprungen.push(b.id); continue; }
    try {
      const { weg, grund } = einstufen(b, { jetzt });
      const { text, fehler } = await antwortFuer(b, { fruehere, namen, formulieren, cwd, env });
      const regelnOk = fehler.length === 0;
      if (weg === 'auto' && regelnOk && posten) {
        const probe = await posten(b, text);
        const offenGeblieben = probe?.gegenprobe === 'offen';
        const zeile = { ...protokollZeile(b, text, { jetzt }), ...(offenGeblieben ? { gegenprobe: 'offen', hinweis: probe.hinweis } : {}) };
        // Sofort nach dem Post festhalten, nicht erst am Ende des Laufs.
        try { beiGepostet?.(zeile); } catch (e) { log(`Protokoll nicht geschrieben (${e.message}): ${JSON.stringify(zeile)}`); }
        ergebnis.gepostet.push(zeile);
        geposted.add(b.id);
        fruehere.push(text);
        if (offenGeblieben) {
          ergebnis.gegenprobeOffen.push({ id: b.id, hinweis: probe.hinweis });
          log(`gepostet, Gegenprobe offen (${probe.hinweis}): ${b.sterne}★ ${b.erstellt?.slice(0, 10)} – ${text}`);
        } else log(`gepostet: ${b.sterne}★ ${b.erstellt?.slice(0, 10)} – ${text}`);
        continue;
      }
      fruehere.push(text);
      const warum = weg === 'auto' ? (regelnOk ? 'Trockenlauf' : `Text verstößt gegen Regeln: ${fehler.join('; ')}`) : grund;
      ergebnis.entwuerfe.push({ id: b.id, name: b.name, sterne: b.sterne, bewertungVom: b.erstellt, autor: b.autor, auszug: auszug(b.text, 200) || '(nur Sterne)', entwurf: text, grund: warum, regelverstoesse: fehler, seit: jetzt.toISOString(), weg });
      log(`${posten ? 'Entwurf' : 'Vorschlag'}: ${b.sterne}★ ${b.erstellt?.slice(0, 10)} (${warum}) – ${text}`);
    } catch (e) {
      // Nur diese Bewertung ueberspringen (z. B. 404: nicht mehr vorhanden); der Lauf geht weiter.
      ergebnis.fehler.push({ id: b.id, fehler: String(e?.message || e).slice(0, 200) });
      log(`uebersprungen (${b.id}): ${e?.message || e}`);
    }
  }
  return ergebnis;
}

function sperreNehmen(datei) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  try {
    const st = fs.statSync(datei);
    if (Date.now() - st.mtimeMs < 30 * 60_000) return false;
    fs.unlinkSync(datei);
  } catch { /* keine Sperre */ }
  fs.writeFileSync(datei, String(process.pid), { flag: 'wx' });
  return true;
}

async function dienstlauf(o, a) {
  const vorher = liesJson(o.status, {});
  const alteEntwuerfe = liesJson(o.entwuerfe, { entwuerfe: [] }).entwuerfe;
  const zugang = liesJson(o.zugang, null);
  const fertig = (zustand, meldung, extra = {}) => {
    if (a.trocken) return;
    schreibJson(o.status, statusAus({ zustand, meldung, entwuerfe: extra.entwuerfe || alteEntwuerfe, gepostet: extra.gepostet || 0, vorher }));
  };
  if (!zugang?.refreshToken || !zugang?.standort) {
    console.log(`wartet-zugang: ${HANDGRIFF}`);
    fertig('wartet-zugang', HANDGRIFF);
    return 0;
  }
  let token; let bewertungen;
  try {
    token = await zugriffstoken(zugang);
    bewertungen = await bewertungenLesen(zugang, token);
  } catch (e) {
    const zustand = e.zugang ? 'wartet-zugang' : 'fehler';
    console.error(`${zustand}: ${e.message}`);
    fertig(zustand, e.zugang ? `${e.message}. ${HANDGRIFF}` : e.message);
    if (vorher.zustand !== zustand) mitteilung('Google-Bewertungen', e.message);
    return e.zugang ? 0 : 1;
  }
  const offen = neueOffene(bewertungen).filter(b => !alteEntwuerfe.some(e => e.id === b.id));
  if (!offen.length) {
    console.log(`nichts Neues (${bewertungen.length} Bewertungen gelesen)`);
    fertig('ok', 'nichts Neues');
    return 0;
  }
  const protokoll = liesProtokoll(o.protokoll);
  const namen = liesJson(path.join(o.dir, 'namen.json'), { namen: [] }).namen || [];
  const posten = a.trocken ? null : (b, text) => antwortPosten(b, text, token);
  const beiGepostet = a.trocken ? null : z => { fs.mkdirSync(path.dirname(o.protokoll), { recursive: true }); fs.appendFileSync(o.protokoll, `${JSON.stringify(z)}\n`); };
  let r;
  try {
    r = await bearbeite(bewertungen, { protokoll, entwuerfe: alteEntwuerfe, namen, posten, beiGepostet, cwd: o.dir });
  } catch (e) {
    console.error(`fehler: ${e.message}`);
    fertig('fehler', e.message);
    mitteilung('Google-Bewertungen', `Lauf gescheitert: ${e.message}`);
    return 1;
  }
  if (a.trocken) return 0;
  const entwuerfe = [...alteEntwuerfe, ...r.entwuerfe];
  schreibJson(o.entwuerfe, { entwuerfe });
  const teile = [`${r.gepostet.length} gepostet, ${r.entwuerfe.length} neue Entwürfe`];
  if (r.gegenprobeOffen.length) teile.push(`${r.gegenprobeOffen.length} gepostet, Gegenprobe offen (nicht erneut gesendet, bitte im Profil ansehen)`);
  if (r.fehler.length) teile.push(`${r.fehler.length} Bewertung(en) übersprungen: ${r.fehler.map(f => `${f.id}: ${f.fehler}`).join('; ')}`);
  const gescheitert = r.fehler.length > 0;
  fertig(gescheitert ? 'fehler' : 'ok', teile.join(' · '), { entwuerfe, gepostet: r.gepostet.length });
  if (r.gegenprobeOffen.length || gescheitert) mitteilung('Google-Bewertungen', teile.slice(1).join(' · '));
  if (r.entwuerfe.length) {
    const e = r.entwuerfe[0];
    mitteilung('Google-Bewertung: Antwort prüfen', `${r.entwuerfe.length} Entwurf/Entwürfe – ${e.sterne}★ (${e.grund}). Im Control Center unter Heute.`);
  }
  return gescheitert ? 1 : 0;
}

async function probelauf(datei, o) {
  const roh = JSON.parse(fs.readFileSync(datei, 'utf8'));
  const bewertungen = (roh.reviews || roh).map(normalisiere);
  const protokoll = liesProtokoll(o.protokoll);
  fs.mkdirSync(o.dir, { recursive: true });
  const r = await bearbeite(bewertungen, { protokoll, posten: null, cwd: o.dir });
  console.log(JSON.stringify(r.entwuerfe.map(e => ({ sterne: e.sterne, autor: e.autor, weg: e.weg, grund: e.grund, entwurf: e.entwurf, regelverstoesse: e.regelverstoesse })), null, 2));
  return 0;
}

async function entwurfAbschliessen(o, id, { senden, text }) {
  const daten = liesJson(o.entwuerfe, { entwuerfe: [] });
  const e = daten.entwuerfe.find(x => x.id === id && !x.erledigt);
  if (!e) throw new Error(`Kein offener Entwurf ${id}`);
  const jetzt = new Date();
  if (senden) {
    const zugang = liesJson(o.zugang, null);
    if (!zugang?.refreshToken) throw new Error(HANDGRIFF);
    const endtext = (text || e.entwurf).trim();
    // Freigegebener Text: der Mensch hat ihn gelesen; die Regeln laufen trotzdem, damit ein Tippfehler bei der Nummer auffaellt.
    const b = { id: e.id, autor: e.autor, sterne: e.sterne, text: e.auszug === '(nur Sterne)' ? '' : e.auszug };
    const fehler = pruefeAntwort(endtext, b).filter(f => !/wortgleich/.test(f));
    if (fehler.length) console.warn(`Hinweis, Regeln: ${fehler.join('; ')} – wird trotzdem gepostet (freigegeben)`);
    const token = await zugriffstoken(zugang);
    const probe = await antwortPosten({ name: e.name }, endtext, token);
    fs.appendFileSync(o.protokoll, `${JSON.stringify({ ...protokollZeile({ ...b, erstellt: e.bewertungVom }, endtext, { jetzt, weg: 'freigegeben' }), ...(probe.gegenprobe === 'offen' ? { gegenprobe: 'offen', hinweis: probe.hinweis } : {}) })}\n`);
    if (probe.gegenprobe === 'offen') console.warn(`Gegenprobe offen (${probe.hinweis}) – nicht erneut senden, im Profil ansehen`);
    console.log(`gepostet: ${endtext}`);
  }
  e.erledigt = jetzt.toISOString();
  e.ergebnis = senden ? 'gepostet' : 'verworfen';
  schreibJson(o.entwuerfe, daten);
  const vorher = liesJson(o.status, {});
  schreibJson(o.status, statusAus({ zustand: vorher.zustand || 'ok', meldung: vorher.meldung || '', entwuerfe: daten.entwuerfe, vorher }));
  return 0;
}

/** OAuth einmalig: Loopback auf 127.0.0.1, der Mensch bestaetigt im Browser; danach Konto und Standort ermitteln. */
async function anmelden(o) {
  const vorhanden = liesJson(o.zugang, {});
  const clientId = process.env.GBP_CLIENT_ID || vorhanden.clientId;
  const clientSecret = process.env.GBP_CLIENT_SECRET || vorhanden.clientSecret;
  if (!clientId || !clientSecret) throw new Error(`OAuth-Client fehlt: clientId und clientSecret in ${o.zugang} eintragen (Datei nur für den Benutzer lesbar) oder als GBP_CLIENT_ID/GBP_CLIENT_SECRET setzen.`);
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const zustand = crypto.randomBytes(16).toString('hex');
  const { code, redirect } = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.searchParams.get('state') !== zustand) { res.end('Unbekannte Anfrage.'); return; }
      res.end('Anmeldung erhalten. Dieses Fenster kann zu.');
      server.close();
      const c = u.searchParams.get('code');
      c ? resolve({ code: c, redirect: `http://127.0.0.1:${port}` }) : reject(new Error(`Google: ${u.searchParams.get('error') || 'kein Code'}`));
    });
    let port;
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: `http://127.0.0.1:${port}`, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state: zustand, code_challenge: challenge, code_challenge_method: 'S256' })}`;
      console.log(`Im Browser mit dem Konto bestätigen, das das Unternehmensprofil verwaltet:\n${url}`);
      try { execFileSync('open', [url]); } catch { /* Link steht oben */ }
    });
    setTimeout(() => { server.close(); reject(new Error('Zeitlimit: keine Bestätigung binnen 10 Minuten')); }, 10 * 60_000).unref();
  });
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }) });
  const j = await r.json();
  if (!j.refresh_token) throw new Error(`Kein Refresh-Token (${j.error || r.status})`);
  const zugang = { clientId, clientSecret, refreshToken: j.refresh_token, angemeldetAm: new Date().toISOString() };
  schreibJson(o.zugang, zugang, 0o600);
  const token = await zugriffstoken(zugang);
  const konten = (await api(KONTEN_URL, token)).accounts || [];
  const treffer = [];
  for (const k of konten) for (const l of (await api(STANDORTE_URL(k.name), token)).locations || []) treffer.push({ konto: k.name, standort: `${k.name}/${l.name}`, titel: l.title });
  const passend = treffer.filter(t => /teppich\s*paradies/i.test(t.titel));
  if (passend.length !== 1) {
    console.log(`Standort nicht eindeutig (${passend.length} Treffer): ${JSON.stringify(treffer)}\nIn ${o.zugang} "standort" von Hand eintragen.`);
    return 1;
  }
  schreibJson(o.zugang, { ...zugang, standort: passend[0].standort, titel: passend[0].titel }, 0o600);
  console.log(`angemeldet, Standort: ${passend[0].titel}`);
  return 0;
}

export async function main(argv = process.argv.slice(2)) {
  const a = argumente(argv);
  const o = ablage();
  if (a.anmelden) return anmelden(o);
  if (a.probe) return probelauf(a.probe, o);
  if (a.senden || a.verwerfen) return entwurfAbschliessen(o, a.senden || a.verwerfen, { senden: Boolean(a.senden), text: a.text });
  if (!sperreNehmen(o.sperre)) { console.log('läuft schon'); return 0; }
  try { return await dienstlauf(o, a); } finally { fs.rmSync(o.sperre, { force: true }); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(c => { process.exitCode = c; }, e => { console.error(e.message); process.exitCode = 1; });
}
