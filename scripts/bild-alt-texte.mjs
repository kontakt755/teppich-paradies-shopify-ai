#!/usr/bin/env node
/**
 * Bild-Alt-Texte: Vorschlaege fuer Bilder, deren Alt-Text nur der Produkttitel ist
 * (Bild-Audit 17.12.2026, Massnahme 8: 575 Produkte).
 *
 *   npm run -s bilder:alt                          # Bulk-Export lesen, Plan + Rueckweg ablegen (Standard, schreibt nichts)
 *   npm run -s bilder:alt -- --jsonl <export>      # Plan aus einem vorhandenen Bulk-Export (nie mit --schreiben)
 *   npm run -s bilder:alt -- --bulk-query          # gibt nur die Bulk-Abfrage aus
 *   npm run -s bilder:alt -- --ziel <ordner>       # Ablage (Standard $TP_PRIVAT_DIR/bild-alt-texte/<datum>/<uhrzeit>)
 *   npm run -s bilder:alt -- --schreiben           # NUR mit Freigabe: Plan per fileUpdate schreiben, Gegenprobe
 *   npm run -s bilder:alt -- --hoechstens <n>      # mit --schreiben: nur die ersten n Bilder (Probelauf)
 *   npm run -s bilder:alt -- --zurueck <rueckweg.json>   # Altwerte eines Laufs wieder einspielen
 *
 * Regel (nichts erfinden, nur belegte Daten):
 *   - Kandidat ist ein Bild, dessen Alt-Text exakt dem Produkttitel entspricht.
 *   - Farbe nur aus der Option "Farbe" der Variante(n), an die das Bild gebunden ist
 *     (Variantenbild). Tragen mehrere Varianten mit verschiedenen Farben das Bild,
 *     oder steht die Farbe schon im Titel, kommt keine Farbe dazu.
 *   - Ansicht nur aus dem Dateinamen (Namensschema, operations/lib/bildrechte.mjs
 *     bildtypAusName) oder einem Hinweis im bisherigen Alt-Text.
 *   - Belegt weder Farbe noch Ansicht etwas Neues, bleibt das Bild unveraendert
 *     und steht mit Grund in offen.json.
 *   Format wie bei den vorhandenen guten Alt-Texten:
 *   "<Titel> | Farbe: <Farbe> | <Ansicht>".
 *
 * Lesen: `shopify store bulk execute` (Bulk-Export, nur lesend). Schreiben erst mit
 * --schreiben, dann ueber den Zugang aus scripts/preisfilter-abgleich.mjs (Token
 * aus .env.local oder Shopify-CLI mit --allow-mutations). Vor dem Schreiben wird
 * jeder Alt-Text frisch gelesen; steht dort nicht mehr der alte Wert, bleibt das
 * Bild aus (fremde Aenderung). Ablage nie im Repository (Skill shopify-massendaten).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dateiname, bildtypAusName } from '../operations/lib/bildrechte.mjs';

export const STORE = 'sjjyq1-6w.myshopify.com';
export const FARB_OPTIONEN = ['farbe', 'color', 'dekor'];
export const PAKET_GROESSE = 25;

export const BULK_QUERY = `
{
  products(query: "status:active") {
    edges {
      node {
        id handle title productType
        media { edges { node { id mediaContentType alt ... on MediaImage { image { url } } } } }
        variants { edges { node { id selectedOptions { name value } image { url } } } }
      }
    }
  }
}`;

/** Bildtyp (bildrechte.mjs) -> Ansicht im Alt-Text. Nicht genannte Typen (produkt, hersteller ...) belegen keine Ansicht. */
export const ANSICHT = Object.freeze({
  raum: 'Raumbild',
  raumki: 'Raumbild (KI-generiert)',
  detail: 'Detailansicht',
  struktur: 'Strukturansicht',
});

const gql = (s) => JSON.stringify(String(s));
const ohneQuery = (url) => String(url ?? '').split('?')[0];
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');

export function option(variante, namen = FARB_OPTIONEN) {
  return variante?.selectedOptions?.find((o) => namen.includes(String(o.name).toLowerCase()))?.value ?? null;
}

/** Farbe schon im Titel? Vergleich ohne Farbcode in Klammern, ohne Gross/Klein. */
export function farbeImTitel(titel, farbe) {
  const kern = String(farbe ?? '').toLowerCase().replace(/\s*\(.*\)\s*$/, '').trim();
  return !!kern && String(titel).toLowerCase().includes(kern);
}

/** Ansicht aus Dateiname oder bisherigem Alt-Text; '' wenn nichts belegt ist. */
export function ansichtFuer(url, altAlt = '') {
  const typ = bildtypAusName(dateiname(url));
  if (ANSICHT[typ]) return { ansicht: ANSICHT[typ], beleg: `Dateiname ${dateiname(url)} (Bildtyp ${typ})` };
  const a = String(altAlt).toLowerCase();
  if (/raumbild|raumansicht|raumbeispiel/.test(a)) return { ansicht: 'Raumbild', beleg: 'bisheriger Alt-Text' };
  if (/detailansicht|nahaufnahme/.test(a)) return { ansicht: 'Detailansicht', beleg: 'bisheriger Alt-Text' };
  return { ansicht: '', beleg: '' };
}

/** JSONL des Bulk-Exports -> Map Produkt-ID -> { produkt, medien, varianten }. */
export function leseJsonl(text) {
  const produkte = new Map();
  const kinder = [];
  for (const zeile of String(text).split('\n')) {
    if (!zeile.trim()) continue;
    const o = JSON.parse(zeile);
    if (o.__parentId) kinder.push(o);
    else produkte.set(o.id, { produkt: o, medien: [], varianten: [] });
  }
  for (const k of kinder) {
    const p = produkte.get(k.__parentId);
    if (!p) continue;
    if (/\/ProductVariant\//.test(k.id)) p.varianten.push(k);
    else p.medien.push(k);
  }
  return produkte;
}

/** Vorschlag fuer ein Bild -> { neu, beleg } oder { grund } (offen). */
export function vorschlag(produkt, medium, varianten) {
  const titel = norm(produkt.title);
  const url = ohneQuery(medium.image?.url);
  const traeger = varianten.filter((v) => url && ohneQuery(v.image?.url) === url);
  const farben = [...new Set(traeger.map((v) => option(v)).filter(Boolean))];
  const belege = [];
  const teile = [titel];
  let farbGrund = '';
  if (!traeger.length) farbGrund = 'an keine Variante gebunden';
  else if (!farben.length) farbGrund = 'Variante ohne Farboption';
  else if (farben.length > 1) farbGrund = `mehrere Farben (${farben.length}) an diesem Bild`;
  else if (farbeImTitel(titel, farben[0])) farbGrund = 'Farbe steht schon im Titel';
  else {
    teile.push(`Farbe: ${farben[0]}`);
    belege.push(`Variantenbild von ${traeger.length} Variante(n), Option Farbe = ${farben[0]}`);
  }
  const { ansicht, beleg } = ansichtFuer(url, medium.alt);
  if (ansicht) { teile.push(ansicht); belege.push(beleg); }
  if (teile.length === 1) return { grund: `keine belegte Ergaenzung (Farbe: ${farbGrund}; Ansicht: nicht belegt)` };
  return { neu: teile.join(' | '), beleg: belege.join('; ') };
}

/** Plan ueber den ganzen Export -> { setzen, offen, zaehlung }. */
export function plane(produkte) {
  const setzen = []; const offen = [];
  let kandidaten = 0; const produkteMitKandidat = new Set(); const produkteMitVorschlag = new Set();
  for (const { produkt, medien, varianten } of produkte.values()) {
    const titel = norm(produkt.title);
    medien.forEach((m, i) => {
      if (m.mediaContentType && m.mediaContentType !== 'IMAGE') return;
      if (norm(m.alt) !== titel) return;
      kandidaten += 1; produkteMitKandidat.add(produkt.id);
      const basis = { mediaId: m.id, produktId: produkt.id, handle: produkt.handle, position: i + 1, datei: dateiname(m.image?.url), alt: m.alt };
      const v = vorschlag(produkt, m, varianten);
      if (v.neu) { setzen.push({ ...basis, neu: v.neu, beleg: v.beleg }); produkteMitVorschlag.add(produkt.id); }
      else offen.push({ ...basis, grund: v.grund });
    });
  }
  const gruende = {};
  for (const o of offen) { const k = o.grund.replace(/\(\d+\)/, '(n)'); gruende[k] = (gruende[k] || 0) + 1; }
  return {
    setzen, offen,
    zaehlung: {
      produkte: produkte.size, bilderAltGleichTitel: kandidaten, produkteAltGleichTitel: produkteMitKandidat.size,
      vorschlaege: setzen.length, produkteMitVorschlag: produkteMitVorschlag.size, offen: offen.length, offenNachGrund: gruende,
    },
  };
}

/** Rueckweg: dieselben Bilder mit ihrem alten Alt-Text. */
export function rueckwegFuer(setzen) {
  return setzen.map((e) => ({ mediaId: e.mediaId, alt: e.alt, statt: e.neu }));
}

/** fileUpdate-Pakete aus [{ mediaId, alt }] (je PAKET_GROESSE Bilder). */
export function bauePakete(eintraege, groesse = PAKET_GROESSE) {
  const pakete = [];
  for (let i = 0; i < eintraege.length; i += groesse) {
    const files = eintraege.slice(i, i + groesse).map((e) => `{id:${gql(e.mediaId)},alt:${gql(e.alt)}}`).join(',');
    pakete.push(`mutation{ fileUpdate(files:[${files}]){ files{ id alt } userErrors{ field message code } } }`);
  }
  return pakete;
}

export const ALT_ABFRAGE = 'query($ids:[ID!]!){ nodes(ids:$ids){ ... on MediaImage { id alt } } }';

export async function leseAlts(frage, ids) {
  const werte = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    // eslint-disable-next-line no-await-in-loop
    const d = await frage(ALT_ABFRAGE, { ids: ids.slice(i, i + 100) });
    for (const n of d?.nodes || []) if (n?.id) werte.set(n.id, n.alt ?? null);
  }
  return werte;
}

export function vergleiche(soll, gelesen) {
  let gleich = 0; const abweichend = [];
  for (const [id, wert] of soll) {
    const ist = gelesen.get(id) ?? null;
    if (ist === wert) gleich += 1; else abweichend.push({ mediaId: id, soll: wert, ist });
  }
  return { gleich, abweichend };
}

export function argumente(argv) {
  const a = { schreiben: false, bulkQuery: false, jsonl: null, ziel: null, zurueck: null, hoechstens: Infinity, zugang: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--schreiben') a.schreiben = true;
    else if (k === '--bulk-query') a.bulkQuery = true;
    else if (k === '--jsonl') a.jsonl = argv[++i];
    else if (k === '--ziel') a.ziel = argv[++i];
    else if (k === '--zurueck') a.zurueck = argv[++i];
    else if (k === '--zugang') a.zugang = argv[++i];
    else if (k === '--hoechstens') a.hoechstens = Number(argv[++i]);
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  for (const f of ['jsonl', 'ziel', 'zurueck', 'zugang']) if (a[f] === undefined) throw new Error(`--${f} braucht einen Wert`);
  if (!(a.hoechstens > 0)) throw new Error('--hoechstens muss eine Zahl > 0 sein');
  if (a.jsonl && a.schreiben) throw new Error('--jsonl und --schreiben schliessen sich aus: geschrieben wird nur nach frischem Export');
  if (a.jsonl && a.zurueck) throw new Error('--jsonl und --zurueck schliessen sich aus');
  return a;
}

export function privatDir(env = process.env) {
  return env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

export function laufOrdner(basis, jetzt = new Date()) {
  const datum = jetzt.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const zeit = jetzt.toLocaleTimeString('sv-SE', { timeZone: 'Europe/Berlin', hour12: false }).replace(/:/g, '');
  let ziel = path.join(basis, datum, zeit);
  for (let n = 2; fs.existsSync(ziel); n++) ziel = path.join(basis, datum, `${zeit}-${n}`);
  return ziel;
}

const csvZelle = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
export function planCsv(setzen) {
  const kopf = ['media_id', 'handle', 'position', 'datei', 'alt', 'neu', 'beleg'];
  return [kopf.join(';'), ...setzen.map((e) => [e.mediaId, e.handle, e.position, e.datei, e.alt, e.neu, e.beleg].map(csvZelle).join(';'))].join('\n') + '\n';
}

/** Bulk-Export ueber die Shopify-CLI (nur lesend). */
export function bulkExport(ordner) {
  const q = path.join(ordner, 'abfrage.graphql');
  const o = path.join(ordner, 'export.jsonl');
  fs.writeFileSync(q, BULK_QUERY.trim() + '\n');
  execFileSync('shopify', ['store', 'bulk', 'execute', '-s', STORE, '--query-file', q, '--watch', '--output-file', o, '--no-input'], { stdio: ['ignore', 'pipe', 'inherit'] });
  return fs.readFileSync(o, 'utf8');
}

function schreibDatei(ordner, name, inhalt) {
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, name), typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt, null, 1));
}

function fehlerAus(antwort) {
  return (antwort?.fileUpdate?.userErrors || []).map((u) => `${u.message}${u.field ? ` (${[].concat(u.field).join('.')})` : ''}`);
}

async function schreibeUndPruefe(z, eintraege, ordner, praefix, aus) {
  const pakete = bauePakete(eintraege);
  const dir = path.join(ordner, praefix);
  fs.mkdirSync(dir, { recursive: true });
  const ergebnisse = [];
  for (const [i, text] of pakete.entries()) {
    const name = `paket-${String(i).padStart(3, '0')}.graphql`;
    fs.writeFileSync(path.join(dir, name), text);
    // eslint-disable-next-line no-await-in-loop -- bewusst nacheinander (Ratenlimit)
    const fehler = fehlerAus(await z.schreibe(text));
    ergebnisse.push({ datei: name, fehler });
    aus(`${fehler.length ? 'FEHL' : 'OK  '} ${name}${fehler.length ? `: ${fehler.join('; ')}` : ''}`);
  }
  // Gegenprobe je Bild - userErrors:[] ist kein Beleg.
  const soll = new Map(eintraege.map((e) => [e.mediaId, e.alt]));
  const probe = vergleiche(soll, await leseAlts(z.frage, [...soll.keys()]));
  const ok = ergebnisse.every((e) => !e.fehler.length) && probe.abweichend.length === 0;
  return { ergebnisse, gegenprobe: { gleich: probe.gleich, abweichend: probe.abweichend.slice(0, 20) }, ok };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const a = argumente(argv);
  const aus = deps.aus || console.log;
  if (a.bulkQuery) { aus(BULK_QUERY.trim()); return 0; }
  const jetzt = deps.jetzt || new Date();
  const ziel = a.ziel || laufOrdner(path.join(privatDir(deps.env || process.env), 'bild-alt-texte'), jetzt);
  fs.mkdirSync(ziel, { recursive: true });
  const holeZugang = async () => deps.zugang || (await import('./preisfilter-abgleich.mjs')).zugang(a.zugang, deps.env || process.env);

  if (a.zurueck) {
    const rueckweg = JSON.parse(fs.readFileSync(a.zurueck, 'utf8'));
    const z = await holeZugang();
    aus(`Rueckweg: ${rueckweg.length} Alt-Texte zuruecksetzen (Zugang ${z.art})`);
    const log = await schreibeUndPruefe(z, rueckweg, ziel, 'rueckweg-pakete', aus);
    schreibDatei(ziel, 'rueckweg-log.json', { zeit: new Date().toISOString(), quelle: a.zurueck, ...log });
    aus(`Gegenprobe Rueckweg: ${log.gegenprobe.gleich} gleich, ${log.gegenprobe.abweichend.length} abweichend -> ${log.ok ? 'OK' : 'ABWEICHUNG'}`);
    return log.ok ? 0 : 1;
  }

  const text = a.jsonl ? fs.readFileSync(a.jsonl, 'utf8') : (deps.bulkExport || bulkExport)(ziel);
  const plan = plane(leseJsonl(text));
  const auswahl = plan.setzen.slice(0, a.hoechstens);
  schreibDatei(ziel, 'plan.json', { zeit: jetzt.toISOString(), quelle: a.jsonl || 'bulk-export', zaehlung: plan.zaehlung, setzen: auswahl });
  schreibDatei(ziel, 'plan.csv', planCsv(auswahl));
  schreibDatei(ziel, 'offen.json', plan.offen);
  schreibDatei(ziel, 'rueckweg.json', rueckwegFuer(auswahl));

  const zl = plan.zaehlung;
  aus(`${zl.produkte} aktive Produkte, ${zl.bilderAltGleichTitel} Bilder in ${zl.produkteAltGleichTitel} Produkten mit Alt = Titel.`);
  aus(`Vorschlaege: ${zl.vorschlaege} Bilder in ${zl.produkteMitVorschlag} Produkten; offen (nichts belegt): ${zl.offen}.`);
  for (const [g, n] of Object.entries(zl.offenNachGrund)) aus(`  offen ${n}: ${g}`);
  aus(`Ablage: ${ziel} (plan.json, plan.csv, offen.json, rueckweg.json)`);

  if (!a.schreiben) { aus('Nichts geschrieben. Schreiben nur mit Freigabe: npm run -s bilder:alt -- --schreiben'); return 0; }

  const z = await holeZugang();
  // Frisch lesen: nur schreiben, wo noch der alte Alt-Text steht.
  const jetztAlt = await leseAlts(z.frage, auswahl.map((e) => e.mediaId));
  const frei = auswahl.filter((e) => jetztAlt.get(e.mediaId) === e.alt);
  if (frei.length < auswahl.length) aus(`${auswahl.length - frei.length} Bilder seit dem Export geaendert - bleiben aus.`);
  schreibDatei(ziel, 'rueckweg.json', rueckwegFuer(frei));
  const log = await schreibeUndPruefe(z, frei.map((e) => ({ mediaId: e.mediaId, alt: e.neu })), ziel, 'pakete', aus);
  schreibDatei(ziel, 'write-log.json', { zeit: new Date().toISOString(), zugang: z.art, geplant: auswahl.length, geschrieben: frei.length, ...log });
  aus(`Gegenprobe: ${log.gegenprobe.gleich} wie geplant, ${log.gegenprobe.abweichend.length} abweichend -> ${log.ok ? 'OK' : 'ABWEICHUNG'}`);
  return log.ok ? 0 : 1;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 2; });
}
