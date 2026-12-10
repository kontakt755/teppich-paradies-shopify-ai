#!/usr/bin/env node
/**
 * Laufzettel je Laden-Auftrag automatisch (Issue #2850, Logik: operations/lib/laufzettel.mjs). Ohne KI.
 *
 *   npm run -s laufzettel -- lauf [--trocken]          # ein Lauf (haengt auch am Postfach-Dienst)
 *   npm run -s laufzettel -- status                    # Register kurz (Zahlen, keine Namen)
 *   npm run -s laufzettel -- dropbox-start <AppKey>    # Anmelde-Link fuer den Dropbox-Zugang (einmalig)
 *   npm run -s laufzettel -- dropbox-code <Code>       # Code von der Dropbox-Seite eintauschen -> laufzettel/dropbox.json
 *   npm run -s laufzettel -- register-import <json>    # von Hand erzeugte Zettel eintragen ([{nr, url}]) - nie doppelt
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  laufzettelLauf, privatDirVon, ordner, einstellungenPfad, registerPfad, dropboxPfad, lexwarePfad,
  leseJson, schreibeJson, leseGeheim, dropboxKlient, lexwareSuche,
} from '../lib/laufzettel.mjs';
import { pdfTexte } from './lieferbelege.mjs';
import { lesePostfach, postfachPfad } from '../lib/nachfass-versand.mjs';
import { leseEinstellungen, einstellungenPfad as rechnungEinstellungenPfad } from '../lib/rechnungspruefung.mjs';
import { sendeMail, adresse } from '../lib/smtp.mjs';

const exec = promisify(execFile);
const tilde = p => String(p || '').replace(/^~(?=\/)/, os.homedir());

export function bauDeps(privat) {
  const einst = leseJson(einstellungenPfad(privat), {});
  const deps = {
    holeIcs: async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.text();
    },
    holePdfTexte: belege => pdfTexte(belege, { privatDir: privat, zeitraum: '14d' }),
    erzeugePdf: async (daten, ziel) => {
      const vorlage = tilde(einst.vorlageDir);
      const python = tilde(einst.python) || path.join(os.homedir(), '.venvs', 'analyse', 'bin', 'python');
      if (!vorlage || !fs.existsSync(path.join(vorlage, 'laufzettel_erzeugen.py'))) throw new Error('vorlageDir fehlt');
      fs.mkdirSync(path.dirname(ziel), { recursive: true });
      const json = path.join(path.dirname(ziel), `.${process.pid}.json`);
      fs.writeFileSync(json, JSON.stringify([daten]));
      try { await exec(python, ['-I', path.join(vorlage, 'laufzettel_erzeugen.py'), json, ziel], { cwd: vorlage, timeout: 120_000 }); } finally { fs.rmSync(json, { force: true }); }
    },
  };
  const db = leseGeheim(dropboxPfad(privat));
  if (db?.appKey && db?.refreshToken) deps.dropbox = dropboxKlient(db);
  const lx = leseGeheim(lexwarePfad(privat));
  if (lx?.apiKey) deps.lexware = (woerter, o) => lexwareSuche(lx, woerter, o);
  const pf = lesePostfach(postfachPfad(privat));
  const an = adresse(einst.an) || (() => { try { return adresse(leseEinstellungen(rechnungEinstellungenPfad(privat)).verkaufAn); } catch { return null; } })();
  if (pf.zugang && an) {
    deps.senden = mail => sendeMail(pf.zugang, {
      von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [an], betreff: mail.betreff, text: mail.text,
      anhaenge: mail.anhaenge, messageId: `<${crypto.randomUUID()}@${pf.zugang.absender.split('@')[1]}>`, datum: new Date(),
    });
  }
  return { einst, deps, fehlt: [!deps.dropbox && 'Dropbox-Zugang', !deps.senden && 'Postfach/Empfänger'].filter(Boolean) };
}

/** Fuer den Postfach-Dienst (claude-lauf.mjs): wirft nie, meldet nur. */
export async function laufzettelAusPostfach({ privat, jetzt = new Date() } = {}) {
  const dir = privatDirVon(privat);
  if (!fs.existsSync(einstellungenPfad(dir))) return { meldung: 'nicht eingerichtet', neu: [] };
  const { einst, deps, fehlt } = bauDeps(dir);
  const trocken = einst.aktiv === true && fehlt.length > 0;
  const r = await laufzettelLauf({ dir, jetzt, trocken, deps });
  return { ...r, meldung: trocken ? `wartet auf ${fehlt.join(', ')} · ${r.meldung}` : r.meldung };
}

async function main(argv) {
  const [befehl, ...rest] = argv;
  const privat = privatDirVon();
  if (befehl === 'lauf') {
    const { deps, fehlt } = bauDeps(privat);
    const trocken = rest.includes('--trocken') || fehlt.length > 0;
    const r = await laufzettelLauf({ dir: privat, trocken, deps });
    console.log(JSON.stringify({ trocken, fehlt, kalender: r.kalender, abNeu: r.abNeu, zugeordnet: r.zugeordnet, offen: r.offen.length, neu: r.neu, fehler: r.fehler, meldung: r.meldung }, null, 1));
    return 0;
  }
  if (befehl === 'status') {
    const reg = leseJson(registerPfad(privat), { auftraege: {}, belege: {} });
    const zaehle = (o, k) => Object.values(o || {}).reduce((m, x) => ({ ...m, [x[k]]: (m[x[k]] || 0) + 1 }), {});
    console.log(JSON.stringify({ auftraege: zaehle(reg.auftraege, 'status'), belege: zaehle(reg.belege, 'ergebnis') }, null, 1));
    return 0;
  }
  if (befehl === 'dropbox-start') {
    const appKey = rest[0];
    if (!/^[a-z0-9]{8,32}$/i.test(appKey || '')) { console.error('App-Key fehlt (Dropbox: App Console → Settings → App key).'); return 2; }
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    schreibeJson(path.join(ordner(privat), 'dropbox-start.json'), { appKey, verifier, am: new Date().toISOString() });
    const q = new URLSearchParams({ client_id: appKey, response_type: 'code', token_access_type: 'offline', code_challenge: challenge, code_challenge_method: 'S256' });
    console.log(`https://www.dropbox.com/oauth2/authorize?${q}`);
    return 0;
  }
  if (befehl === 'dropbox-code') {
    const start = leseJson(path.join(ordner(privat), 'dropbox-start.json'), null);
    if (!start || !rest[0]) { console.error('Erst dropbox-start, dann den Code von der Dropbox-Seite angeben.'); return 2; }
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: rest[0].trim(), client_id: start.appKey, code_verifier: start.verifier }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.refresh_token) { console.error(`Dropbox lehnt ab (${r.status}) – Code abgelaufen? Neu mit dropbox-start.`); return 1; }
    schreibeJson(dropboxPfad(privat), { appKey: start.appKey, refreshToken: j.refresh_token, am: new Date().toISOString() });
    fs.rmSync(path.join(ordner(privat), 'dropbox-start.json'), { force: true });
    console.log('Dropbox-Zugang gespeichert (laufzettel/dropbox.json, nur für dich lesbar).');
    return 0;
  }
  if (befehl === 'register-import') {
    const liste = JSON.parse(fs.readFileSync(rest[0], 'utf8'));
    const reg = leseJson(registerPfad(privat), { version: 1, auftraege: {}, belege: {} });
    let n = 0;
    for (const x of liste) if (/^AG\d+$/.test(x.nr) && !reg.auftraege[x.nr]) { reg.auftraege[x.nr] = { nr: x.nr, url: x.url || null, status: 'von-hand', anlass: 'von-hand', am: new Date().toISOString() }; n += 1; }
    schreibeJson(registerPfad(privat), reg);
    console.log(`${n} Aufträge eingetragen.`);
    return 0;
  }
  console.error('Befehle: lauf [--trocken] | status | dropbox-start <AppKey> | dropbox-code <Code> | register-import <json>');
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(c => process.exit(c)).catch((e) => { console.error(String(e?.message || e)); process.exit(1); });
}
