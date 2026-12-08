#!/usr/bin/env node
/**
 * Richtet den Cloudflare Worker `tp-herzschlag` ein (einmalig, vom Inhaber auszufuehren).
 *
 *   node operations/scripts/herzschlag-worker-einrichten.mjs            # einrichten und deployen
 *   node operations/scripts/herzschlag-worker-einrichten.mjs --trocken  # nur zeigen, was passieren wuerde
 *
 * Schritte: KV-Namespace `tp-herzschlag` anlegen (falls nicht vorhanden), temporaere wrangler.toml mit
 * der echten KV-ID ausserhalb des Repos, zufaelliges PING_SECRET, Secrets PING_SECRET, TELEGRAM_TOKEN und
 * TELEGRAM_CHAT_ID per `wrangler secret put` ueber stdin, Deploy, danach { url, secret } nach
 * $TP_PRIVAT_DIR/sekretaer/herzschlag-zugang.json (Rechte 600). Telegram-Zugang aus
 * $TP_PRIVAT_DIR/sekretaer/telegram.json. Gibt nie Secrets aus. Anmeldung bei Cloudflare:
 * `npx wrangler@4 login` vorher einmal selbst.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { leseTelegram } from '../lib/sekretaer.mjs';

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const WORKER_DIR = path.resolve(HIER, '..', 'herzschlag-worker');
export const KV_NAME = 'tp-herzschlag';

/** wrangler-Aufruf; Eingabe nur ueber stdin, Ausgabe wird zurueckgegeben, nie durchgereicht. */
function wrangler(args, { cwd = WORKER_DIR, input } = {}) {
  const r = spawnSync('npx', ['-y', 'wrangler@4', ...args], { cwd, input, encoding: 'utf8', timeout: 180_000 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

/** Sucht die KV-ID in der Namespace-Liste (JSON). */
export function findeKvId(listeJson, name = KV_NAME) {
  let liste;
  try { liste = JSON.parse(listeJson); } catch { return null; }
  const e = Array.isArray(liste) ? liste.find(n => n?.title === name) : null;
  return e?.id || null;
}

/** wrangler.toml mit echter KV-ID (Text); die Vorlage im Repo bleibt unberuehrt. */
export function toml(vorlage, kvId) {
  if (!vorlage.includes('HIER_DIE_KV_ID_EINTRAGEN')) throw new Error('Platzhalter in wrangler.toml nicht gefunden');
  return vorlage.replace('HIER_DIE_KV_ID_EINTRAGEN', kvId);
}

export function main(argv = process.argv.slice(2), env = process.env) {
  const unbekannt = argv.filter(a => a !== '--trocken');
  if (unbekannt.length) { console.error(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const trocken = argv.includes('--trocken');
  const privat = privatDir(env);
  const tg = leseTelegram(privat);
  if (!tg.ok) { console.error(`Abbruch: ${tg.grund}`); return 1; }
  const ziel = path.join(privat, 'sekretaer', 'herzschlag-zugang.json');

  if (trocken) {
    console.log('Trocken: wuerde');
    [
      `1. KV-Namespace "${KV_NAME}" suchen, sonst per wrangler anlegen`,
      '2. temporaere wrangler.toml mit der KV-ID ausserhalb des Repos schreiben',
      `3. Worker deployen (Cron alle 5 Minuten) aus ${path.relative(process.cwd(), WORKER_DIR) || WORKER_DIR}`,
      '4. zufaelliges PING_SECRET erzeugen, Secrets PING_SECRET, TELEGRAM_TOKEN, TELEGRAM_CHAT_ID per `wrangler secret put` (stdin) setzen',
      '5. (Deploy vor den Secrets: secret put auf einen neuen Worker fragt sonst interaktiv nach)',
      `6. { url, secret } nach ${ziel} schreiben (Rechte 600)`,
      `Telegram-Zugang: gefunden (${path.join(privat, 'sekretaer', 'telegram.json')}); Werte werden nicht angezeigt.`,
    ].forEach(z => console.log(`  ${z}`));
    return 0;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-herzschlag-'));
  try {
    // 1. KV-Namespace
    let liste = wrangler(['kv', 'namespace', 'list']);
    if (liste.status !== 0) { console.error('Abbruch: wrangler kv namespace list fehlgeschlagen'); return 1; }
    let kvId = findeKvId(liste.stdout);
    if (!kvId) {
      const neu = wrangler(['kv', 'namespace', 'create', KV_NAME]);
      if (neu.status !== 0) { console.error('Abbruch: KV-Namespace konnte nicht angelegt werden.'); return 1; }
      liste = wrangler(['kv', 'namespace', 'list']);
      kvId = findeKvId(liste.stdout);
      if (!kvId) { console.error('Abbruch: KV-ID nach dem Anlegen nicht gefunden.'); return 1; }
    }
    // 2. temporaere wrangler.toml samt Worker-Datei ausserhalb des Repos
    const vorlage = fs.readFileSync(path.join(WORKER_DIR, 'wrangler.toml'), 'utf8');
    fs.writeFileSync(path.join(tmp, 'wrangler.toml'), toml(vorlage, kvId), { mode: 0o600 });
    fs.copyFileSync(path.join(WORKER_DIR, 'worker.mjs'), path.join(tmp, 'worker.mjs'));
    // 3. Deploy zuerst: `secret put` auf einen noch nicht vorhandenen Worker fragt sonst interaktiv nach. Ohne Secrets
    // lehnt der Worker jeden Ping ab (401) und sendet nichts - harmlos bis Schritt 4.
    const d = wrangler(['deploy'], { cwd: tmp });
    if (d.status !== 0) { console.error('Abbruch: Deploy fehlgeschlagen.'); return 1; }
    const m = /https:\/\/tp-herzschlag\.[a-z0-9-]+\.workers\.dev/i.exec(d.stdout + d.stderr);
    if (!m) { console.error('Deploy lief, aber die Worker-Adresse steht nicht in der Ausgabe: bitte die Adresse im Cloudflare-Dashboard nachsehen; das Skript danach erneut ausfuehren.'); return 1; }
    // 4. Secrets (ueber stdin, nie in Ausgaben)
    const pingSecret = crypto.randomBytes(32).toString('base64url');
    for (const [name, wert] of [['PING_SECRET', pingSecret], ['TELEGRAM_TOKEN', tg.token], ['TELEGRAM_CHAT_ID', tg.chatId]]) {
      const r = wrangler(['secret', 'put', name], { cwd: tmp, input: `${wert}\n` });
      if (r.status !== 0) { console.error(`Abbruch: Secret ${name} konnte nicht gesetzt werden.`); return 1; }
    }
    // 6. Zugang fuer den Mac
    fs.mkdirSync(path.dirname(ziel), { recursive: true, mode: 0o700 });
    fs.writeFileSync(ziel, `${JSON.stringify({ url: m[0], secret: pingSecret }, null, 2)}\n`, { mode: 0o600 });
    fs.chmodSync(ziel, 0o600);
    console.log(`Worker eingerichtet: ${m[0]}\nZugang geschrieben: ${ziel}\nNaechster Schritt: bash operations/scripts/dienste-einrichten.sh --herzschlag`);
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
