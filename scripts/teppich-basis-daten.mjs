#!/usr/bin/env node
/**
 * Pflegt custom.teppich_basis_daten (JSON) an den Teppichen nach Mass.
 *
 *   npm run -s teppich:basis-daten                         # nur pruefen, Exit 1 bei Abweichung
 *   npm run -s teppich:basis-daten -- --pakete <ordner>    # zusaetzlich Schreibpakete + Rollback
 *   npm run -s teppich:basis-daten -- --theme <id>         # Vorlage aus einem Dev-/Vorschau-Theme lesen
 *   npm run -s teppich:basis-daten -- --kollektionen a,b   # andere Kollektionen (Standard unten)
 *   npm run -s teppich:basis-daten -- --handles a,b        # genau diese Produkte
 *
 * ─── Warum das Feld ───────────────────────────────────────────────────
 * Gruppe, Qualitaetszeile und groesste Breite eines Teppichs kommen vom
 * Teppichboden, aus dem zugeschnitten wird (service.einfass_basis). Das Aufloesen
 * dieser Produktreferenz kostet in Liquid rund 12 ms je Teppich; die Seite
 * Teppich nach Mass lief damit ab ~200 Teppichen in Shopifys Render-Timeout
 * (2026-10-10). Die Snippets lesen deshalb zuerst das gespeicherte Ergebnis.
 *
 * ─── Woher die Werte kommen ───────────────────────────────────────────
 * Nicht aus diesem Skript: die Vorlage product.teppich-basis-daten wertet die
 * echten Snippets (tp-teppich-gruppe, -qualitaet, -max-breite) mit live: true aus
 * und gibt "soll" und das gespeicherte "ist" als JSON aus. Die Regeln stehen damit
 * weiter nur im Theme; hier wird nur verglichen und geschrieben.
 *
 * Gelesen wird ueber den oeffentlichen Shop (kein Token noetig). Geschrieben wird
 * nicht von hier: --pakete legt metafieldsSet-Dateien (je 25) und eine
 * Rollback-Datei ab, die einzeln mit `shopify store execute` laufen
 * (siehe Ausgabe). Danach dieses Skript erneut starten - die Gegenprobe ist
 * "0 Abweichungen", nicht `userErrors: []`.
 *
 * Grenze: Die Vorlage laeuft durch Shopifys Seiten-Cache. Aendert sich nur der
 * Teppichboden (nicht der Teppich selbst), kann der Shop kurz noch den alten
 * "soll"-Stand liefern - dann nach einigen Minuten erneut pruefen. Eine sichere
 * Cache-Umgehung fuer Produktseiten ist nicht belegt (2026-10-10).
 *
 * Wann laufen lassen: nach jedem Import oder jeder Aenderung an einem
 * Teppichboden, der als Basis dient (Faser, Konstruktion, Flor, Rollenbreiten,
 * Verfuegbarkeit der Rollen). Bis dahin zeigt die Seite den alten Stand; neue
 * Teppiche ohne Feld werden live gerechnet und fehlen nie.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SHOP = 'https://www.teppich-paradies.net';
export const MYSHOPIFY = 'https://sjjyq1-6w.myshopify.com';
// Ohne die Mischseite "Vorwerk & JAB" (ab 2026-12-17 ausgeblendet, w-603): ihre 106 Produkte
// stehen alle in teppich-nach-mass (Admin-API gezaehlt 2026-12-10).
export const KOLLEKTIONEN = ['teppich-nach-mass', 'auslauf-teppich-nach-mass'];
export const NAMESPACE = 'custom';
export const KEY = 'teppich_basis_daten';
const JE_PAKET = 25;
// Einzeln mit Pause: bei 4 parallelen Abrufen drosselte der Shop ab ~100 Seiten mit 429 (07. und 09.11.2026)
const PARALLEL = 1;
const PAUSE_MS = 400;

const MIT_WERT = ['pakete', 'theme', 'kollektionen', 'handles'];

export function argumente(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith('--')) throw new Error(`unerwartetes Argument: ${k}`);
    const name = k.slice(2);
    if (!MIT_WERT.includes(name)) throw new Error(`unbekannte Option: ${k}`);
    const wert = argv[i + 1];
    if (wert == null || wert.startsWith('--')) throw new Error(`${k} ohne Wert`);
    o[name] = wert;
    i += 1;
  }
  if (o.theme != null && !/^\d+$/.test(o.theme)) throw new Error('--theme als Theme-ID (Zahl)');
  o.kollektionen = o.kollektionen ? liste(o.kollektionen) : KOLLEKTIONEN;
  if (o.handles != null) o.handles = liste(o.handles);
  return o;
}

const liste = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** Schluessel sortiert, damit gleiche Inhalte unabhaengig von der Reihenfolge gleich sind. */
export function kanonisch(wert) {
  if (Array.isArray(wert)) return `[${wert.map(kanonisch).join(',')}]`;
  if (wert && typeof wert === 'object') {
    return `{${Object.keys(wert).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(wert[k])}`).join(',')}}`;
  }
  return JSON.stringify(wert ?? null);
}

/** Eintraege der Vorlage -> was zu schreiben ist (nur Abweichungen). */
export function abweichungen(eintraege) {
  return eintraege
    .filter((e) => e && e.soll && kanonisch(e.soll) !== kanonisch(e.ist))
    .map((e) => ({ id: e.id, handle: e.handle, soll: e.soll, ist: e.ist ?? null }));
}

const gid = (id) => `gid://shopify/Product/${id}`;

/** metafieldsSet-Pakete (je 25) und Rollback (alte Werte bzw. Loeschen). */
export function pakete(diff) {
  const setzen = [];
  for (let i = 0; i < diff.length; i += JE_PAKET) {
    setzen.push({
      metafields: diff.slice(i, i + JE_PAKET).map((d) => ({
        ownerId: gid(d.id), namespace: NAMESPACE, key: KEY, type: 'json', value: JSON.stringify(d.soll),
      })),
    });
  }
  const zurueck = diff.filter((d) => d.ist != null);
  const rollbackSetzen = [];
  for (let i = 0; i < zurueck.length; i += JE_PAKET) {
    rollbackSetzen.push({
      metafields: zurueck.slice(i, i + JE_PAKET).map((d) => ({
        ownerId: gid(d.id), namespace: NAMESPACE, key: KEY, type: 'json', value: JSON.stringify(d.ist),
      })),
    });
  }
  const rollbackLoeschen = diff.filter((d) => d.ist == null)
    .map((d) => ({ ownerId: gid(d.id), namespace: NAMESPACE, key: KEY }));
  return { setzen, rollbackSetzen, rollbackLoeschen };
}

// Pakete, Rollbacks und Ergebnisse eines frueheren Laufs: nach "--pakete" duerfen nur die
// Dateien des aktuellen Laufs im Ordner liegen, sonst schriebe "alle setzen-*.json ausfuehren"
// veraltete Werte zurueck bzw. ein Rollback loeschte Felder unbeteiligter Produkte.
const ALTE_PAKETE = /^(rollback-)?setzen-\d+\.json$|^rollback-loeschen\.json$|^ergebnis-\d+\.json$|^diff\.json$/;

/**
 * Verschiebt Paketdateien eines frueheren Laufs nach archiv/<Zeit>/ - nie loeschen: der Rollback
 * ist die einzige Ruecksicherung schon geschriebener Werte. Gibt Dateinamen und Archivordner zurueck.
 */
export function altePaketeArchivieren(ordner, jetzt = new Date()) {
  const weg = fs.existsSync(ordner) ? fs.readdirSync(ordner).filter((f) => ALTE_PAKETE.test(f)).sort() : [];
  if (!weg.length) return { weg, archiv: null };
  fs.mkdirSync(path.join(ordner, 'archiv'), { recursive: true });
  // mkdtemp: eigener Ordner auch bei zwei Laeufen in derselben Sekunde
  const archiv = fs.mkdtempSync(path.join(ordner, 'archiv', `${jetzt.toISOString().slice(0, 19).replace(/:/g, '-')}-`));
  for (const f of weg) fs.renameSync(path.join(ordner, f), path.join(archiv, f));
  return { weg, archiv };
}

/**
 * --pakete: erst alte Paketdateien archivieren (auch ohne Abweichungen), dann bei Abweichungen
 * Mutationen, diff.json, Schreibpakete und Rollback ablegen. p ist null ohne Abweichungen.
 */
export function paketeSchreiben(ordner, diff) {
  const { weg, archiv } = altePaketeArchivieren(ordner);
  if (!diff.length) return { p: null, weg, archiv };
  fs.mkdirSync(ordner, { recursive: true });
  const p = pakete(diff);
  fs.writeFileSync(path.join(ordner, 'setzen.graphql'), MUTATION_SETZEN);
  fs.writeFileSync(path.join(ordner, 'loeschen.graphql'), MUTATION_LOESCHEN);
  fs.writeFileSync(path.join(ordner, 'diff.json'), `${JSON.stringify(diff, null, 2)}\n`);
  p.setzen.forEach((v, n) => fs.writeFileSync(path.join(ordner, `setzen-${n + 1}.json`), JSON.stringify(v)));
  p.rollbackSetzen.forEach((v, n) => fs.writeFileSync(path.join(ordner, `rollback-setzen-${n + 1}.json`), JSON.stringify(v)));
  if (p.rollbackLoeschen.length) fs.writeFileSync(path.join(ordner, 'rollback-loeschen.json'), JSON.stringify({ metafields: p.rollbackLoeschen }));
  return { p, weg, archiv };
}

export const MUTATION_SETZEN = `mutation Setzen($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) { metafields { id } userErrors { field message code } }
}
`;
export const MUTATION_LOESCHEN = `mutation Loeschen($metafields: [MetafieldIdentifierInput!]!) {
  metafieldsDelete(metafields: $metafields) { deletedMetafields { key ownerId } userErrors { field message } }
}
`;

/* ─── Shop lesen ─────────────────────────────────────────────────────── */

/** Minimaler Cookie-Speicher: haelt die Vorschau eines Themes ueber die Weiterleitung hinweg. */
export class Keks {
  constructor() { this.werte = new Map(); }
  aufnehmen(antwort) {
    const liste = typeof antwort.headers.getSetCookie === 'function' ? antwort.headers.getSetCookie() : [];
    for (const zeile of liste) {
      const [paar] = zeile.split(';');
      const i = paar.indexOf('=');
      if (i > 0) this.werte.set(paar.slice(0, i).trim(), paar.slice(i + 1).trim());
    }
  }
  kopf() { return [...this.werte].map(([k, v]) => `${k}=${v}`).join('; '); }
}

export async function holen(url, keks, { versuche = 5, vorAbruf, warte = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let ziel = url;
  for (let schritt = 0; schritt < 8; schritt++) {
    let antwort;
    try {
      await vorAbruf?.();
      antwort = await fetch(ziel, { redirect: 'manual', headers: { cookie: keks.kopf(), 'user-agent': 'tp-teppich-basis-daten' } });
    } catch (e) {
      if (versuche > 1) return holen(url, keks, { versuche: versuche - 1, vorAbruf, warte });
      throw e;
    }
    keks.aufnehmen(antwort);
    if (antwort.status >= 300 && antwort.status < 400 && antwort.headers.get('location')) {
      ziel = new URL(antwort.headers.get('location'), ziel).toString();
      continue;
    }
    if ((antwort.status === 429 || antwort.status >= 500) && versuche > 1) {
      // retry-after des Shops abwarten (Sekunden), sonst 5 s; hoechstens 60 s je Versuch
      await warte(Math.min(60, Number(antwort.headers.get('retry-after')) || 5) * 1000);
      return holen(url, keks, { versuche: versuche - 1, vorAbruf, warte });
    }
    return { status: antwort.status, text: await antwort.text(), theme: themeAus(antwort.headers.get('server-timing')), retryAfter: antwort.headers.get('retry-after') };
  }
  throw new Error(`zu viele Weiterleitungen: ${url}`);
}

const themeAus = (st) => (String(st || '').match(/theme;desc="(\d+)"/) || [])[1] || null;

async function handlesDerKollektionen(kollektionen, keks) {
  const handles = new Set();
  for (const k of kollektionen) {
    for (let seite = 1; seite < 20; seite++) {
      const r = await holen(`${SHOP}/collections/${k}/products.json?limit=250&page=${seite}`, keks);
      if (r.status === 404) { console.warn(`Kollektion ${k}: nicht gefunden`); break; }
      if (r.status !== 200) throw new Error(`Kollektion ${k}: HTTP ${r.status}`);
      const produkte = JSON.parse(r.text).products || [];
      for (const p of produkte) handles.add(p.handle);
      if (produkte.length < 250) break;
    }
  }
  return [...handles].sort();
}

async function eintragLesen(handle, keks, theme) {
  const r = await holen(`${SHOP}/products/${encodeURIComponent(handle)}?view=teppich-basis-daten&_tbd=${Date.now()}`, keks);
  if (r.status !== 200) throw new Error(`${handle}: HTTP ${r.status}`);
  if (theme && r.theme && r.theme !== theme) throw new Error(`${handle}: Antwort kam von Theme ${r.theme} statt ${theme} (Vorschau verloren)`);
  try {
    return JSON.parse(r.text);
  } catch {
    throw new Error(`${handle}: keine JSON-Antwort - ist die Vorlage product.teppich-basis-daten im Theme?`);
  }
}

async function main(argv) {
  const o = argumente(argv);
  const keks = new Keks();
  if (o.theme) await holen(`${MYSHOPIFY}/?preview_theme_id=${o.theme}`, keks);
  const handles = o.handles ?? await handlesDerKollektionen(o.kollektionen, keks);
  console.log(`${handles.length} Teppiche${o.theme ? ` (Vorlage aus Theme ${o.theme})` : ''}`);

  const eintraege = [];
  const fehler = [];
  let i = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (i < handles.length) {
      const h = handles[i++];
      try { eintraege.push(await eintragLesen(h, keks, o.theme)); } catch (e) { fehler.push(e.message); }
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
  }));
  eintraege.sort((a, b) => a.handle.localeCompare(b.handle));

  const diff = abweichungen(eintraege);
  const ohne = diff.filter((d) => d.ist == null).length;
  console.log(`${eintraege.length} gelesen, ${diff.length} Abweichungen (${ohne} ohne Feld, ${diff.length - ohne} veraltet)`);
  for (const d of diff.slice(0, 15)) console.log(`  ${d.handle}: ${d.ist == null ? 'fehlt' : 'veraltet'} -> Gruppe ${d.soll.gruppe || '(keine)'}`);
  if (diff.length > 15) console.log(`  ... und ${diff.length - 15} weitere`);
  for (const f of fehler) console.error(`FEHLER ${f}`);

  if (o.pakete && fehler.length) {
    console.error('Keine Pakete geschrieben: erst die Fehler oben beheben. Vorhandene Pakete bleiben unveraendert.');
  } else if (o.pakete) {
    const ordner = path.resolve(o.pakete);
    const { p, weg, archiv } = paketeSchreiben(ordner, diff);
    if (weg.length) console.log(`${weg.length} Datei(en) eines frueheren Laufs verschoben nach ${archiv}`);
    if (p) {
      console.log(`\n${p.setzen.length} Schreibpaket(e) in ${ordner}. Je Paket einzeln:`);
      console.log(`  shopify store execute -s sjjyq1-6w.myshopify.com -j --allow-mutations --query-file ${path.join(ordner, 'setzen.graphql')} --variable-file ${path.join(ordner, 'setzen-1.json')} --output-file ${path.join(ordner, 'ergebnis-1.json')}`);
      console.log('Rollback: rollback-setzen-*.json mit setzen.graphql, rollback-loeschen.json mit loeschen.graphql.');
    }
  }
  return diff.length || fehler.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(e.message); process.exit(2); });
}
