#!/usr/bin/env node
/**
 * Belegte Gesamtgewichte (lexikon/gewichte.json aus gewichte:abrufen) als Produkt-Metafeld custom.gesamtgewicht
 * in Shopify schreiben - nach Skill shopify-massendaten: Plan, Rollback, Pakete zu 25, Gegenprobe.
 *
 *   npm run -s gewichte:schreiben                 Plan zeigen und ablegen, nichts schreiben
 *   npm run -s gewichte:schreiben -- --schreiben  schreiben (nur leere Felder) und gegenpruefen
 *
 * Ablage: $TP_PRIVAT_DIR/gewichte-lauf/<Datum>/{plan,rollback,offen,write-log}.json.
 * Ein vorhandener Wert in Shopify wird nie ueberschrieben.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { leseGewichte } from '../lib/gewichte.mjs';

const NS = 'custom';
const KEY = 'gesamtgewicht';
const TYP = 'single_line_text_field';
const LESEN = `query($ids:[ID!]!){ nodes(ids:$ids){ ... on Product { id handle metafield(namespace:"${NS}",key:"${KEY}"){ value } } } }`;
const SETZEN = `mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ metafields{ id } userErrors{ field message } } }`;

const pakete = (liste, n) => Array.from({ length: Math.ceil(liste.length / n) }, (_, i) => liste.slice(i * n, i * n + n));
const idAus = url => (String(url || '').match(/\/products\/(\d+)/) || [])[1];

/** Plan aus Gewichten und Lexikon: je Produkt-Handle mit belegtem Wert eine Zeile. */
export function baueplan(gewichte, lexikon) {
  const plan = []; const offen = [];
  for (const p of lexikon.produkte || []) {
    const w = gewichte.produkte?.[p.handle];
    if (!w) continue;
    const id = idAus(p.adminUrl);
    if (!w.gm2) { offen.push({ handle: p.handle, grund: w.grund, url: w.url }); continue; }
    if (!id) { offen.push({ handle: p.handle, grund: 'Produkt-ID fehlt im Lexikon' }); continue; }
    plan.push({ ownerId: `gid://shopify/Product/${id}`, handle: p.handle, namespace: NS, key: KEY, type: TYP, value: `${w.gm2} g/m²`, quelle: w.datenblatt || w.url, art: w.quelle });
  }
  return { plan, offen };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const schreiben = argv.includes('--schreiben');
  const aus = deps.aus || console.log;
  const privat = privatDir(deps.env || process.env);
  const lexikon = JSON.parse(fs.readFileSync(path.join(privat, 'lexikon', 'produkte.json'), 'utf8'));
  const { plan, offen } = baueplan(leseGewichte(privat), lexikon);
  // Ein eigener Ordner je Lauf: Rollback und Protokoll eines frueheren Laufs bleiben unveraendert.
  const dir = path.join(privat, 'gewichte-lauf', new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  const ablegen = (name, daten) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(daten, null, 2)}\n`);
  ablegen('plan.json', plan); ablegen('offen.json', offen);
  if (plan.some(z => /example/.test(z.quelle || ''))) throw new Error('Pseudonym-URL im Plan');
  if (!schreiben) { aus(`Plan: ${plan.length} Werte, ${offen.length} offen (${dir}). Schreiben mit --schreiben.`); return 0; }

  let proxy = deps.proxy;
  if (!proxy) {
    const z = await (await import('../sync/zugang.mjs')).erzeugeProxy();
    if (z.art === 'sammeln') throw new Error('Kein Shopify-Zugang (.env.local fehlt, TP_ENV_LOCAL setzen) - nichts geschrieben');
    proxy = z.proxy;
  }
  // 1. Vorhandene Werte lesen: nie ueberschreiben, Rollback = loeschen, was vorher leer war.
  const vorher = new Map();
  for (const ids of pakete(plan.map(z => z.ownerId), 100)) {
    const r = await proxy.execute(LESEN, { ids });
    for (const n of r?.nodes || r?.data?.nodes || []) if (n?.id) vorher.set(n.id, n.metafield?.value ?? null);
  }
  // Ohne Antwort beim Vorab-Lesen (Produkt geloescht, Zugriff verweigert) wird nichts geschrieben, aber gemeldet.
  const ohneAntwort = plan.filter(z => !vorher.has(z.ownerId)).map(z => ({ handle: z.handle, ownerId: z.ownerId, grund: 'beim Vorab-Lesen keine Antwort' }));
  const zuSchreiben = plan.filter(z => vorher.has(z.ownerId) && vorher.get(z.ownerId) === null);
  const schonDa = plan.filter(z => vorher.get(z.ownerId) !== null && vorher.has(z.ownerId));
  ablegen('rollback.json', zuSchreiben.map(z => ({ ownerId: z.ownerId, namespace: NS, key: KEY, vorher: null, rueckweg: 'metafieldsDelete' })));
  // 2. Schreiben in Paketen zu 25.
  const fehler = [];
  for (const teil of pakete(zuSchreiben, 25)) {
    const r = await proxy.execute(SETZEN, { m: teil.map(({ ownerId, namespace, key, type, value }) => ({ ownerId, namespace, key, type, value })) });
    const ue = (r?.metafieldsSet || r?.data?.metafieldsSet)?.userErrors || [];
    if (ue.length) fehler.push(...ue.map(e => e.message));
  }
  // 3. Gegenprobe: jeder geplante Wert muss exakt dastehen.
  let gleich = 0; const abweichend = [];
  const ist = new Map();
  for (const ids of pakete(zuSchreiben.map(z => z.ownerId), 100)) {
    const r = await proxy.execute(LESEN, { ids });
    for (const n of r?.nodes || r?.data?.nodes || []) if (n?.id) ist.set(n.id, n.metafield?.value ?? null);
  }
  // Jede erwartete ID einzeln: eine fehlende Antwort ist eine Abweichung, kein Erfolg.
  for (const z of zuSchreiben) {
    if (ist.get(z.ownerId) === z.value) gleich += 1;
    else abweichend.push({ handle: z.handle, ist: ist.has(z.ownerId) ? ist.get(z.ownerId) : 'keine Antwort', soll: z.value });
  }
  const log = { am: new Date().toISOString(), geplant: plan.length, geschrieben: zuSchreiben.length, schonDa: schonDa.length, gleich, abweichend: abweichend.length, beispiele: abweichend.slice(0, 5), fehler: fehler.slice(0, 10), offen: offen.length, ohneAntwort };
  ablegen('write-log.json', log);
  aus(`Gewichte geschrieben: ${zuSchreiben.length}, Gegenprobe gleich ${gleich}, abweichend ${abweichend.length}, schon vorhanden ${schonDa.length}, ohne Antwort ${ohneAntwort.length}, offen ${offen.length}. (${dir})`);
  return abweichend.length || fehler.length || ohneAntwort.length ? 1 : 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
