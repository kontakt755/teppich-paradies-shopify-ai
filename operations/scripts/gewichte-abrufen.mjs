#!/usr/bin/env node
/**
 * Gesamtgewicht je m² fuer Rollenware und Teppiche von den Lieferantenseiten holen:
 *
 *   npm run -s gewichte:abrufen                 nur Produkte ohne Wert (Standard)
 *   npm run -s gewichte:abrufen -- --alle       alle neu
 *   npm run -s gewichte:abrufen -- --max 20     hoechstens 20 Produkte (Probe)
 *
 * Quelle je Produkt: einkauf.url der ersten zwei Varianten im Lexikon. Gelesen wird das Gesamtgewicht auf der
 * Seite oder im verlinkten technischen Datenblatt (PDF ueber pypdf); wer keines nennt, steht unter "offen".
 * Schreibt nur
 * $TP_PRIVAT_DIR/lexikon/gewichte.json; Shopify bleibt unberuehrt. Nur lesende Abrufe, eine Anfrage je 0,6 s.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as warten } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { leseGewicht, datenblattLink, zusammenfuehren, leseGewichte, gewichtePfad } from '../lib/gewichte.mjs';

export const GRUPPEN = /^(Teppichboden|Vinyl von der Rolle|Teppich nach Maß|Läufer nach Maß|Sauberlauf|Kunstrasen|Wohnteppich|Teppich|Linoleumboden|Kautschukboden)$/;
const PYTHON = path.join(os.homedir(), '.venvs', 'analyse', 'bin', 'python');

async function hole(url, { fetchImpl = fetch } = {}) {
  const r = await fetchImpl(url, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) TP-Gewichte' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

function pdfText(buffer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gewicht-'));
  const datei = path.join(dir, 'blatt.pdf');
  try {
    fs.writeFileSync(datei, buffer);
    return execFileSync(PYTHON, ['-I', '-c', 'import pypdf,sys;print(" ".join((p.extract_text() or "") for p in pypdf.PdfReader(sys.argv[1]).pages))', datei], { encoding: 'utf8', maxBuffer: 20e6 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

export async function messe(url, deps = {}) {
  const html = await (await hole(url, deps)).text();
  const seite = leseGewicht(html);
  if (seite.gm2 || /widersprechen/.test(seite.grund || '')) return { ...seite, url };
  const link = datenblattLink(html, url);
  if (!link) return { ...seite, url };
  const pdf = Buffer.from(await (await hole(link, deps)).arrayBuffer());
  return { ...leseGewicht((deps.pdfText || pdfText)(pdf)), url, datenblatt: link };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const alle = argv.includes('--alle');
  const maxI = argv.indexOf('--max');
  const max = maxI >= 0 ? Number(argv[maxI + 1]) : Infinity;
  const privat = privatDir(deps.env || process.env);
  const lexikon = JSON.parse(fs.readFileSync(path.join(privat, 'lexikon', 'produkte.json'), 'utf8'));
  const stand = leseGewichte(privat);
  stand.produkte ??= {};
  const ziele = lexikon.produkte
    .filter(p => p.status === 'ACTIVE' && GRUPPEN.test(p.produktgruppe || '') && (alle || !p.eigenschaften?.gesamtgewicht))
    .map(p => ({ handle: p.handle, urls: [...new Set((p.varianten || []).map(v => v.einkauf?.url).filter(Boolean))].slice(0, 2) }))
    // Werte von einer Haendlerseite (Lieferant selbst nennt keins) bleiben auch bei --alle stehen.
    .filter(z => z.urls.length && !stand.produkte[z.handle]?.haendler && (alle || !stand.produkte[z.handle]?.gm2))
    .slice(0, max);
  const cache = new Map();
  let n = 0;
  for (const z of ziele) {
    const messungen = [];
    for (const url of z.urls) {
      if (!cache.has(url)) {
        try { cache.set(url, await messe(url, deps)); } catch (e) { cache.set(url, { gm2: null, grund: `Abruf: ${e.message}` }); }
        if (!deps.ohnePause) await warten(600);
      }
      messungen.push(cache.get(url));
    }
    const r = zusammenfuehren(messungen);
    stand.produkte[z.handle] = r.gm2
      ? { gm2: r.gm2, quelle: r.quelle, url: r.url || z.urls[0], ...(r.datenblatt ? { datenblatt: r.datenblatt } : {}), am: new Date().toISOString().slice(0, 10) }
      : { gm2: null, grund: r.grund, url: z.urls[0], am: new Date().toISOString().slice(0, 10) };
    if (++n % 25 === 0) schreibe(privat, stand);
  }
  schreibe(privat, stand);
  const werte = Object.values(stand.produkte);
  const mit = werte.filter(w => w.gm2).length;
  (deps.aus || console.log)(`Gewichte: ${n} geprueft, ${mit} von ${werte.length} Produkten mit belegtem Gewicht, ${werte.length - mit} offen.`);
  return 0;
}

function schreibe(privat, stand) {
  const datei = gewichtePfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(`${datei}.tmp`, `${JSON.stringify({ ...stand, aktualisiert: new Date().toISOString() }, null, 2)}\n`);
  fs.renameSync(`${datei}.tmp`, datei);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
