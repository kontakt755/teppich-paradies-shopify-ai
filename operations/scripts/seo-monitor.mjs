#!/usr/bin/env node
/**
 * SEO-Monitor: rechnet aus Daten der Google Search Console die SEO-Ansicht des Control Centers
 * (#/seo). Feste Regeln, keine KI, keine Aufgabenliste. Rechenkern: operations/lib/seo-monitor.mjs.
 *
 *   npm run -s seo:monitor                       # abgelegte Tabellen auswerten
 *   npm run -s seo:monitor -- --abrufen          # vorher frisch aus der Search Console holen (nur lesend)
 *   npm run -s seo:monitor -- --anmelden         # Google-Zugang einmalig (der Inhaber bestaetigt im Browser)
 *   npm run -s seo:monitor -- --ordner <pfad>    # anderer Datenordner
 *
 * Datenordner $TP_PRIVAT_DIR/seo-monitor/ (ausserhalb des Repositorys):
 *   export/           Exporte der Search Console als CSV, auch in Unterordnern (ein ZIP = ein Ordner)
 *   abruf/            dieselben Tabellen aus --abrufen; ausgewertet wird der Satz mit dem neueren letzten Tag
 *   monate/           JJJJ-MM-seiten.csv je vollem Monat (Langzeitvergleich)
 *   suchvolumen.json  optional: { "begriffe": [{ "begriff", "volumen_monat", "intention" }] }
 *   rankingchancen-ausschluss.csv  optional, von Hand: suchanfrage;grund (bekommt 0 Punkte)
 *   ruhezeiten.json   von Hand: { "ruhezeiten": [{ "adresse", "bis", "grund" }] }
 *   auswertung.json   Ergebnis fuer das Control Center
 *   zugang.json       Google-Zugang (0600), entsteht mit --anmelden
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { zugriffstoken } from './google-antworten.mjs';
import { ausschlussLesen, auswerten, konsolentext, leseTabelle } from '../lib/seo-monitor.mjs';
import { SCOPE, abrufen, propertiesLesen, propertyWaehlen } from '../lib/search-console.mjs';

export const HANDGRIFFE = 'Zugang zur Search Console fehlt. Einmalig durch den Inhaber: (1) im vorhandenen Google-Cloud-Projekt die „Google Search Console API“ einschalten, (2) am Mac `npm run -s seo:monitor -- --anmelden` ausführen und im Browser mit dem Konto bestätigen, das die Search Console sieht.';

const privatOrdner = (env = process.env) => env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');

export function argumente(argv) {
  const a = { abrufen: false, anmelden: false, ordner: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--abrufen') a.abrufen = true;
    else if (argv[i] === '--anmelden') a.anmelden = true;
    else if (argv[i] === '--ordner' && argv[i + 1]) a.ordner = path.resolve(argv[++i]);
    else throw new Error(`Unbekanntes oder unvollständiges Argument: ${argv[i]}`);
  }
  return a;
}

/** Nur eine FEHLENDE Datei ist leer; eine beschaedigte wird gemeldet. */
function liesJson(datei) {
  let text;
  try { text = fs.readFileSync(datei, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  try { return JSON.parse(text); } catch { throw new Error(`${datei} ist beschädigt (kein gültiges JSON).`); }
}

function schreibe(datei, text, mode = 0o600) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, datei);
}
const schreibJson = (datei, daten) => schreibe(datei, `${JSON.stringify(daten, null, 1)}\n`);

const ordnerIn = dir => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []);
const heuteBerlin = (jetzt = new Date()) => jetzt.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

const FELD = { tage: 'tage', suchanfragen: 'suchanfragen', seiten: 'seiten', 'vergleich-suchanfragen': 'vergleichSuchanfragen', 'vergleich-seiten': 'vergleichSeiten' };

/** Alle Tabellen eines Ordners samt direkter Unterordner. Bei mehreren gleichen gilt die neueste Datei. */
export function leseSatz(dir) {
  const satz = { jeSeite: [], hinweise: [] };
  const gewaehlt = {};
  const gesehen = new Set();
  let unlesbar = 0;
  const jeSeiteDazu = zeilen => {
    for (const z of zeilen) {
      const schluessel = `${z.seite}\n${z.suchanfrage}`;
      if (!gesehen.has(schluessel)) { gesehen.add(schluessel); satz.jeSeite.push(z); }
    }
  };
  const ordner = [dir, ...ordnerIn(dir).filter(e => e.isDirectory()).map(e => path.join(dir, e.name)).sort()];
  for (const o of ordner) {
    const tabellen = ordnerIn(o).filter(e => e.isFile() && /\.csv$/i.test(e.name)).map(e => e.name).sort()
      .map(name => ({ name, zeit: fs.statSync(path.join(o, name)).mtimeMs, ...leseTabelle(fs.readFileSync(path.join(o, name), 'utf8')) }));
    const filter = tabellen.find(t => t.art === 'filter' && t.gefiltert);
    for (const t of tabellen) {
      if (t.art === 'je-seite') jeSeiteDazu(t.zeilen);
      // Export einer einzelnen Seite: seine Suchanfragen gehoeren zu dieser Seite, nicht zum ganzen Shop.
      else if (filter) { if (filter.seite && t.art === 'suchanfragen') jeSeiteDazu(t.zeilen.map(z => ({ seite: filter.seite, suchanfrage: z.name, klicks: z.klicks, impressionen: z.impressionen, position: z.position }))); else continue; }
      else if (FELD[t.art]) {
        const alt = gewaehlt[t.art];
        if (alt) satz.hinweise.push(`Mehrere Tabellen „${t.art}“ gefunden – die neueste zählt.`);
        if (!alt || t.zeit >= alt.zeit) gewaehlt[t.art] = t;
      } else continue;
      unlesbar += t.unlesbarePositionen;
    }
  }
  for (const [art, t] of Object.entries(gewaehlt)) satz[FELD[art]] = t;
  if (unlesbar) satz.hinweise.push(`${unlesbar} Positionen sind als Datum gespeichert und nicht lesbar (CSV direkt aus der Search Console nehmen, nicht über Excel speichern).`);
  satz.hinweise = [...new Set(satz.hinweise)];
  satz.bis = satz.tage?.zeilen.at(-1)?.tag ?? satz.vergleichSeiten?.zeitraum?.neu?.bis ?? satz.vergleichSuchanfragen?.zeitraum?.neu?.bis ?? '';
  satz.leer = !Object.keys(gewaehlt).length && !satz.jeSeite.length;
  return satz;
}

export function leseMonate(dir) {
  const monate = {};
  for (const e of ordnerIn(dir)) {
    const m = e.isFile() && e.name.match(/^(\d{4}-(?:0[1-9]|1[0-2]))\b.*\.csv$/i);
    if (!m) continue;
    const t = leseTabelle(fs.readFileSync(path.join(dir, e.name), 'utf8'));
    if (t.art === 'seiten') monate[m[1]] = t.zeilen;
  }
  return monate;
}

/** Auswerten und Ergebnis ablegen. Ohne Tabellen: null, die alte Auswertung bleibt stehen. */
export function rechne(dir, jetzt = new Date()) {
  const saetze = [['abruf', leseSatz(path.join(dir, 'abruf'))], ['export', leseSatz(path.join(dir, 'export'))]].filter(([, s]) => !s.leer);
  if (!saetze.length) return null;
  const [quelle, satz] = saetze.sort((a, b) => (a[1].bis === b[1].bis ? 0 : a[1].bis > b[1].bis ? -1 : 1))[0];
  const volumen = new Map((liesJson(path.join(dir, 'suchvolumen.json'))?.begriffe ?? []).map(b => [b.begriff, b]));
  const ausDatei = path.join(dir, 'rankingchancen-ausschluss.csv');
  const ausschluss = ausschlussLesen(fs.existsSync(ausDatei) ? fs.readFileSync(ausDatei, 'utf8') : '');
  const ergebnis = auswerten({ ...satz, monate: leseMonate(path.join(dir, 'monate')), volumen, ausschluss, quelle, jetzt });
  schreibJson(path.join(dir, 'auswertung.json'), ergebnis);
  return ergebnis;
}

async function holeDaten(dir) {
  const zugang = liesJson(path.join(dir, 'zugang.json'));
  if (!zugang?.refreshToken || !zugang?.property) throw new Error(HANDGRIFFE);
  const token = await zugriffstoken(zugang);
  const r = await abrufen({ property: zugang.property, token, heute: heuteBerlin(), vorhandeneMonate: Object.keys(leseMonate(path.join(dir, 'monate'))) });
  for (const [name, text] of Object.entries(r.dateien)) schreibe(path.join(dir, 'abruf', name), text);
  for (const [monat, text] of Object.entries(r.monate)) schreibe(path.join(dir, 'monate', `${monat}-seiten.csv`), text);
  console.log(`Abgerufen: Daten bis ${r.bis}, ${Object.keys(r.monate).length} neue Monatsdatei(en).`);
}

/** OAuth einmalig: Loopback auf 127.0.0.1 mit PKCE, wie google-antworten.mjs; derselbe OAuth-Client. */
async function anmelden(dir) {
  const datei = path.join(dir, 'zugang.json');
  const client = [liesJson(datei), liesJson(path.join(privatOrdner(), 'google-antworten', 'zugang.json'))].find(z => z?.clientId && z?.clientSecret);
  if (!client) throw new Error(`OAuth-Client fehlt: clientId und clientSecret des vorhandenen Google-Cloud-Projekts in ${datei} eintragen (nur für den Benutzer lesbar).`);
  const { clientId, clientSecret } = client;
  const verifier = crypto.randomBytes(32).toString('base64url');
  const zustand = crypto.randomBytes(16).toString('hex');
  const { code, redirect } = await new Promise((resolve, reject) => {
    let adresse;
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.searchParams.get('state') !== zustand) { res.end('Unbekannte Anfrage.'); return; }
      res.end('Anmeldung erhalten. Dieses Fenster kann zu.');
      server.close();
      const c = u.searchParams.get('code');
      if (c) resolve({ code: c, redirect: adresse }); else reject(new Error(`Google: ${u.searchParams.get('error') || 'kein Code'}`));
    });
    server.listen(0, '127.0.0.1', () => {
      adresse = `http://127.0.0.1:${server.address().port}`;
      const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: adresse, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state: zustand, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`;
      console.log(`Im Browser mit dem Konto bestätigen, das die Search Console sieht:\n${url}`);
      try { execFileSync('open', [url]); } catch { /* Link steht oben */ }
    });
    setTimeout(() => { server.close(); reject(new Error('Zeitlimit: keine Bestätigung binnen 10 Minuten')); }, 10 * 60_000).unref();
  });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }) });
  const j = await r.json().catch(() => ({}));
  if (!j.refresh_token) throw new Error(`Kein Refresh-Token (${j.error || r.status})`);
  const zugang = { clientId, clientSecret, refreshToken: j.refresh_token, angemeldetAm: new Date().toISOString() };
  schreibJson(datei, zugang);
  const sites = await propertiesLesen(await zugriffstoken(zugang));
  const property = propertyWaehlen(sites);
  if (!property) throw new Error(`Angemeldet, aber die Property ist nicht eindeutig: ${sites.map(s => s.siteUrl).join(', ') || 'keine sichtbar'}. In ${datei} als "property" eintragen.`);
  schreibJson(datei, { ...zugang, property });
  console.log(`angemeldet, Property: ${property}`);
}

export async function main(argv = process.argv.slice(2)) {
  const a = argumente(argv);
  const ordner = a.ordner || path.join(privatOrdner(), 'seo-monitor');
  if (a.anmelden) { await anmelden(ordner); return 0; }
  if (a.abrufen) await holeDaten(ordner);
  const e = rechne(ordner);
  if (!e) {
    console.log(`Keine Tabellen gefunden. Search Console > Leistung > Exportieren > CSV, entpackt ablegen unter ${path.join(ordner, 'export')}.\nOder den Abruf freischalten: ${HANDGRIFFE}`);
    return 1;
  }
  console.log(konsolentext(e, heuteBerlin()));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(c => { process.exitCode = c; }, e => { console.error(e.message); process.exitCode = 1; });
}
