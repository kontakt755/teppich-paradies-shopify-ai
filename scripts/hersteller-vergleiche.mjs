#!/usr/bin/env node
/**
 * Baut die private Datei hersteller/vergleiche.json fuer das Lexikon ("gleiches Produkt beim Hersteller").
 *
 *   npm run -s hersteller:vergleiche -- <ordner mit *.jsonl>            # pruefen und schreiben
 *   npm run -s hersteller:vergleiche -- <ordner> --trocken              # nur zaehlen
 *
 * Eingabe: je Shop-Produkt eine JSON-Zeile aus der Recherche ({ handle, hersteller, herstellerprodukt,
 * herstellerUrl, datenblattUrl, quelle, kennwerte } oder { handle, ergebnis: 'offen' }).
 * Jeder Link wird abgerufen; was nicht mit 200 antwortet, faellt weg (Inhaber 08.12.2026: Links muessen
 * funktionieren). Am Ende: wie viele Produkte das Lexikon vorher (alte Linienzuordnung) und jetzt
 * (lib/herstellervergleich.mjs, alle Kennwerte gleich) mit Hersteller zeigt. Liest und schreibt nur
 * unter $TP_PRIVAT_DIR, nichts davon kommt ins Repository.
 */
import fs from 'node:fs';
import path from 'node:path';
import { privatDir } from './dashboard-api/json-lesen.mjs';
import { herstellerVergleich, sichereUrl, eindeutig } from '../docs/ai-dashboard/lib/herstellervergleich.mjs';

const args = process.argv.slice(2);
const ordner = args.find(a => !a.startsWith('--'));
const trocken = args.includes('--trocken');
if (!ordner) { console.error('Ordner mit *.jsonl angeben.'); process.exit(2); }

const dir = privatDir();
const lesen = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

const eintraege = {};
for (const f of fs.readdirSync(ordner).filter(n => n.endsWith('.jsonl')).sort()) {
  for (const [i, zeile] of fs.readFileSync(path.join(ordner, f), 'utf8').split('\n').entries()) {
    if (!zeile.trim()) continue;
    let e;
    try { e = JSON.parse(zeile); } catch { console.error(`${f}:${i + 1} kein JSON, uebersprungen`); continue; }
    if (e?.handle) eintraege[e.handle] = e;
  }
}

/** Ein Link zaehlt nur, wenn er jetzt mit 200 antwortet (Weiterleitungen gefolgt). */
const linkCache = new Map();
async function erreichbar(url) {
  if (!linkCache.has(url)) {
    linkCache.set(url, (async () => {
      for (const methode of ['HEAD', 'GET']) {
        try {
          const r = await fetch(url, { method: methode, redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Linkpruefung' } });
          if (r.status === 200) return true;
        } catch { /* naechster Versuch */ }
      }
      return false;
    })());
  }
  return linkCache.get(url);
}

const produkte = {};
let linksWeg = 0;
for (const [handle, e] of Object.entries(eintraege)) {
  if (!eindeutig(e)) continue;
  const neu = { ...e };
  for (const feld of ['herstellerUrl', 'datenblattUrl']) {
    const url = sichereUrl(e[feld]);
    if (url && await erreichbar(url)) neu[feld] = url;
    else { if (e[feld]) linksWeg += 1; delete neu[feld]; }
  }
  produkte[handle] = neu;
}

const lexikon = lesen(path.join(dir, 'lexikon', 'produkte.json'))?.produkte || [];
const alt = lesen(path.join(dir, 'hersteller', 'zuordnung.json'))?.produkte || {};
const vorher = lexikon.filter(p => alt[p.handle]?.hersteller).length;
const gezeigt = lexikon.filter(p => herstellerVergleich(p, produkte[p.handle]));
const abgelehnt = lexikon.filter(p => produkte[p.handle] && !herstellerVergleich(p, produkte[p.handle])).length;

console.log(`Recherche: ${Object.keys(eintraege).length} Produkte, eindeutig belegt ${Object.keys(produkte).length}, Links nicht erreichbar ${linksWeg}`);
console.log(`Lexikon mit Hersteller: vorher ${vorher}, jetzt ${gezeigt.length} (wegen abweichender oder zu weniger Kennwerte/ohne Link weg: ${abgelehnt})`);
if (!trocken) {
  const ziel = path.join(dir, 'hersteller', 'vergleiche.json');
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  const tmp = `${ziel}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ erstellt: new Date().toISOString(), quelle: path.resolve(ordner), produkte }, null, 1));
  fs.renameSync(tmp, ziel);
  console.log(`geschrieben: ${ziel}`);
}
