#!/usr/bin/env node
/**
 * Ratgeber-Artikel: Quelltext (content/ratgeber/) gegen den Shop abgleichen.
 *
 *   npm run -s ratgeber:abgleich                              # nur lesen, Exit 1 wenn etwas abweicht
 *   npm run -s ratgeber:abgleich -- --handle a,b              # nur diese Artikel zeigen
 *   npm run -s ratgeber:abgleich -- --schreiben --handle a,b  # genau diese Artikel schreiben
 *   npm run -s ratgeber:abgleich -- --schreiben --alle        # alle Abweichungen schreiben
 *   npm run -s ratgeber:abgleich -- --schreiben --handle a --gross-ueberarbeitet a   # dazu "Aktualisiert" auf heute
 *   npm run -s ratgeber:abgleich -- --zurueck <datei>         # Stand aus einer Rollback-Datei wiederherstellen
 *   npm run -s ratgeber:abgleich -- --abfrage                 # GraphQL-Abfrage fuer den Export ueber den Shopify-MCP
 *   npm run -s ratgeber:abgleich -- --shop-datei <export.json> [--schreiben …]   # Shop-Stand aus dem Export
 *
 * Verglichen und geschrieben werden nur: Artikeltext (Leerraum und Kommentare
 * zaehlen nicht), Tags, Metafeld ratgeber.cta sowie Suchmaschinen-Titel und
 * -Beschreibung (global.title_tag / global.description_tag). Angelegt wird
 * hier nichts - neue Artikel entstehen weiter ueber ratgeber:payload - und
 * die Sichtbarkeit (isPublished) fasst das Skript nicht an.
 *
 * "Aktualisiert" und dateModified im Shop kommen aus ratgeber.ueberarbeitet_am.
 * Das setzt der Lauf nur fuer Artikel unter --gross-ueberarbeitet und nur, wenn
 * er dort auch den Text schreibt: neuer Abschnitt oder Text neu, nicht bei Links,
 * Tippfehlern oder einzelnen berichtigten Saetzen. Sonst bleibt es unveraendert,
 * und die Ausgabe sagt das.
 *
 * Grenzen:
 * - Nur Artikel mit Status freigegeben/veroeffentlicht und ohne Sperrgrund
 *   (pruefeFreigabe aus ratgeber-payload.mjs). entwurf, fachpruefung,
 *   weiterleiten und alle anderen werden nie geschrieben.
 * - Ohne --schreiben wird nie geschrieben; --schreiben verlangt --handle oder --alle.
 * - Ist ein Feld in der Quelle leer und im Shop gefuellt, wird das gemeldet,
 *   aber nicht geschrieben: der Abgleich loescht nichts.
 * - Vor dem Schreiben liegt der alte Stand unter $TP_PRIVAT_DIR/ratgeber-abgleich/;
 *   danach wird frisch gelesen - es zaehlt die Gegenprobe, nicht userErrors.
 *
 * Zugang: Shopify-CLI (`shopify store execute`) ueber den Helfer aus
 * auslauf-sortieren.mjs - kein Token. Stand 2026-12-22 fehlen der CLI-Anmeldung
 * (und dem Dienst-Zugang aus .env.local) die Bereiche read_content/write_content;
 * der Lauf bricht dann mit genau diesem Hinweis ab. Bis der Inhaber sie erteilt,
 * geht der Weg ueber den Shopify-MCP, der Artikel lesen und schreiben darf:
 * --abfrage ausgeben, je Seite per graphql_query ausfuehren, die Antworten als
 * Datei(en) mit --shop-datei uebergeben (mehrfach erlaubt; fehlt body in der
 * Abfrage, wird der Artikeltext nicht verglichen und das gemeldet). Mit --schreiben entstehen dann die
 * Rollback-Datei und eine Mutationsdatei (query + variables je Aufruf) fuer
 * graphql_mutation; die Gegenprobe ist ein zweiter Lauf mit frischem Export
 * (Exit 0 = angekommen). Ablauf wie im Skill shopify-massendaten.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ladeArtikel, ohneKommentare, pruefeFreigabe } from './ratgeber-payload.mjs';
import { admin as cliAdmin } from './auslauf-sortieren.mjs';

const METAFELD = {
  cta: { namespace: 'ratgeber', key: 'cta', type: 'list.single_line_text_field' },
  seoTitel: { namespace: 'global', key: 'title_tag', type: 'single_line_text_field' },
  seoBeschreibung: { namespace: 'global', key: 'description_tag', type: 'single_line_text_field' },
  ueberarbeitetAm: { namespace: 'ratgeber', key: 'ueberarbeitet_am', type: 'date' },
};

export function argumente(argv) {
  const a = { schreiben: false, alle: false, handles: [], zurueck: null, abfrage: false, shopDateien: [], grossUeberarbeitet: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--schreiben') a.schreiben = true;
    else if (k === '--alle') a.alle = true;
    else if (k === '--handle' || k === '--gross-ueberarbeitet') {
      const werte = String(argv[++i] || '').split(',').map(s => s.trim()).filter(s => s && !s.startsWith('--'));
      if (!werte.length) throw new Error(`${k} braucht mindestens einen Handle`);
      (k === '--handle' ? a.handles : a.grossUeberarbeitet).push(...werte);
    } else if (k === '--abfrage') a.abfrage = true;
    else if (k === '--shop-datei') {
      const datei = argv[++i];
      if (!datei) throw new Error('--shop-datei braucht eine Datei');
      a.shopDateien.push(datei);
    } else if (k === '--zurueck') {
      a.zurueck = argv[++i];
      if (!a.zurueck) throw new Error('--zurueck braucht eine Datei');
    } else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  return a;
}

/**
 * Vergleichsform: ohne Kommentare, Leerraum zwischen Tags weg, sonst auf ein Leerzeichen.
 * &nbsp; zaehlt wie das Zeichen U+00A0 als Leerraum: Der Shop speichert je nach Schreibweg
 * mal das eine, mal das andere (leere Tabellenkopfzelle, gelesen 2026-12-23).
 */
export function normalisiereBody(html) {
  return ohneKommentare(String(html || '')).replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/\s+/g, ' ').replace(/>\s+</g, '><').trim();
}

const text = wert => (typeof wert === 'string' && wert.trim() ? wert.trim() : null);

export function sollFelder(meta, html) {
  const cta = Array.isArray(meta.metafields?.cta) ? meta.metafields.cta : [];
  return {
    body: ohneKommentare(html),
    tags: meta.tags || [],
    cta: cta.length ? cta : null,
    seoTitel: text(meta.seo?.title),
    seoBeschreibung: text(meta.seo?.description),
  };
}

function liste(wert) {
  try { const l = JSON.parse(wert); return Array.isArray(l) && l.length ? l : null; } catch { return null; }
}

export function istFelder(artikel) {
  return {
    // undefined = im Export nicht abgefragt (Antwort des MCP waere mit Text zu gross) - dann nicht verglichen.
    body: artikel.body === undefined ? undefined : artikel.body || '',
    tags: artikel.tags || [],
    cta: artikel.cta?.value ? liste(artikel.cta.value) : null,
    seoTitel: text(artikel.seoTitel?.value),
    seoBeschreibung: text(artikel.seoBeschreibung?.value),
    // Steht nicht in der Quelle, wird also nie verglichen - nur fuer Rollback und Gegenprobe.
    ueberarbeitetAm: artikel.ueberarbeitetAm === undefined ? undefined : text(artikel.ueberarbeitetAm?.value),
  };
}

const sortiert = l => [...l].sort();
const GLEICH = {
  body: (s, i) => normalisiereBody(s) === normalisiereBody(i),
  tags: (s, i) => JSON.stringify(sortiert(s)) === JSON.stringify(sortiert(i)),
  cta: (s, i) => JSON.stringify(s) === JSON.stringify(i),
  seoTitel: (s, i) => s === i,
  seoBeschreibung: (s, i) => s === i,
  ueberarbeitetAm: (s, i) => s === i,
};
const istLeer = wert => wert === null || wert === '' || (Array.isArray(wert) && wert.length === 0) || (typeof wert === 'string' && !normalisiereBody(wert));

/** Abweichende Felder. schreibbar ist false, wenn die Quelle leer ist - dann wuerde Schreiben loeschen. */
export function unterschiede(soll, ist) {
  return Object.keys(GLEICH)
    .filter(feld => feld in soll && ist[feld] !== undefined && !GLEICH[feld](soll[feld], ist[feld]))
    .map(feld => ({ feld, soll: soll[feld], ist: ist[feld], schreibbar: !istLeer(soll[feld]) }));
}

/** Trennt, was abgeglichen werden darf, von allem Gesperrten (mit Grund). */
export function waehleQuelle(artikel) {
  const offen = [];
  const gesperrt = [];
  for (const { meta, html } of artikel) {
    const gruende = pruefeFreigabe(meta, html);
    if (gruende.length) gesperrt.push({ handle: meta.handle, blog: meta.blog, gruende });
    else offen.push({ meta, html });
  }
  return { offen, gesperrt };
}

export const ABFRAGE = `query($nach: String) { articles(first: 50, after: $nach) { nodes { id handle body tags blog { handle }
  cta: metafield(namespace: "ratgeber", key: "cta") { value }
  seoTitel: metafield(namespace: "global", key: "title_tag") { value }
  seoBeschreibung: metafield(namespace: "global", key: "description_tag") { value }
  ueberarbeitetAm: metafield(namespace: "ratgeber", key: "ueberarbeitet_am") { value }
} pageInfo { hasNextPage endCursor } } }`;

/** Artikelknoten aus einem MCP-Export: Antwort mit oder ohne data, eine Seite oder mehrere als Liste. */
export function artikelAusExport(json) {
  if (Array.isArray(json)) return json.flatMap(artikelAusExport);
  if (!json || typeof json !== 'object') return [];
  if (json.data) return artikelAusExport(json.data);
  if (json.articles) return artikelAusExport(json.articles);
  if (json.nodes) return artikelAusExport(json.nodes);
  if (!json.handle || !json.id) throw new Error('Export: Eintrag ohne id/handle - stammt die Datei aus der Abfrage von --abfrage?');
  return [json];
}

/**
 * admin-Ersatz fuer den Weg ueber den MCP: liest aus dem Export und sammelt
 * Mutationen, statt sie zu senden.
 */
export function dateiZugang(exporte) {
  const nodes = artikelAusExport(exporte);
  const mutationen = [];
  const admin = (query, variables = {}, { mutation = false } = {}) => {
    if (!mutation) return { articles: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } };
    mutationen.push({ query, variables });
    return { articleUpdate: { userErrors: [] }, metafieldsSet: { userErrors: [] }, metafieldsDelete: { userErrors: [] } };
  };
  return { admin, mutationen };
}

export function liesShop(admin) {
  const alle = [];
  let nach = null;
  do {
    const d = admin(ABFRAGE, nach ? { nach } : {});
    alle.push(...d.articles.nodes);
    nach = d.articles.pageInfo.hasNextPage ? d.articles.pageInfo.endCursor : null;
  } while (nach);
  return alle;
}

const metafeldWert = (feld, wert) => (METAFELD[feld].type.startsWith('list.') ? JSON.stringify(wert) : wert);

/** Schreibt die genannten Felder eines Artikels. null bei einem Metafeld heisst loeschen (nur im Rueckweg). */
function schreibe(admin, id, felder) {
  const artikel = {};
  if (felder.body !== undefined) artikel.body = felder.body;
  if (felder.tags !== undefined) artikel.tags = felder.tags;
  const setzen = [];
  const loeschen = [];
  for (const feld of Object.keys(METAFELD)) {
    if (felder[feld] === undefined) continue;
    const { namespace, key, type } = METAFELD[feld];
    if (felder[feld] === null) loeschen.push({ ownerId: id, namespace, key });
    else setzen.push({ ownerId: id, namespace, key, type, value: metafeldWert(feld, felder[feld]) });
  }
  const pruefe = (name, antwort) => { if (antwort.userErrors.length) throw new Error(`${name}: ${JSON.stringify(antwort.userErrors)}`); };
  if (Object.keys(artikel).length) {
    pruefe('articleUpdate', admin('mutation($id: ID!, $article: ArticleUpdateInput!) { articleUpdate(id: $id, article: $article) { article { id } userErrors { field message } } }', { id, article: artikel }, { mutation: true }).articleUpdate);
  }
  if (setzen.length) {
    pruefe('metafieldsSet', admin('mutation($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { userErrors { field message } } }', { metafields: setzen }, { mutation: true }).metafieldsSet);
  }
  if (loeschen.length) {
    pruefe('metafieldsDelete', admin('mutation($metafields: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $metafields) { userErrors { field message } } }', { metafields: loeschen }, { mutation: true }).metafieldsDelete);
  }
  return { artikel, setzen, loeschen };
}

/** Was ein Rollback-Eintrag wiederherstellt (ohne zu schreiben) - fuer Tests und --zurueck. */
export function planeRueckweg(eintrag) {
  const aufrufe = [];
  schreibe((query, variablen) => { aufrufe.push(variablen); return { articleUpdate: { userErrors: [] }, metafieldsSet: { userErrors: [] }, metafieldsDelete: { userErrors: [] } }; }, eintrag.id, eintrag.vorher);
  return {
    artikel: aufrufe.find(v => v.article)?.article || {},
    setzen: aufrufe.find(v => v.metafields?.[0]?.value !== undefined)?.metafields || [],
    loeschen: aufrufe.find(v => v.metafields && v.metafields[0].value === undefined)?.metafields || [],
  };
}

const schluessel = (blog, handle) => `${blog}/${handle}`;

function vergleiche(artikel, shopListe) {
  const shop = new Map(shopListe.map(a => [schluessel(a.blog?.handle, a.handle), a]));
  const abweichend = [];
  const fehltImShop = [];
  for (const { meta, html } of artikel) {
    const imShop = shop.get(schluessel(meta.blog, meta.handle));
    if (!imShop) { fehltImShop.push(meta.handle); continue; }
    const u = unterschiede(sollFelder(meta, html), istFelder(imShop));
    if (u.length) abweichend.push({ id: imShop.id, handle: meta.handle, blog: meta.blog, unterschiede: u });
  }
  return { abweichend, fehltImShop };
}

const heuteBerlin = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/** Zeile je geschriebenem Artikel: Datum gesetzt oder ausdruecklich unveraendert. */
export function datumsZeile(felder, datum) {
  if (felder.includes('ueberarbeitetAm')) return `Überarbeitungsdatum: ${datum} (als große Überarbeitung gekennzeichnet)`;
  return `Überarbeitungsdatum unverändert${felder.includes('body') ? ' - bei neuem Abschnitt oder neu geschriebenem Text mit --gross-ueberarbeitet kennzeichnen' : ''}`;
}

/** Text steht schon im Shop, das Datum nicht: derselbe Befehl greift dann nicht mehr. */
export const datumAusweg = (rollback, heute) => `Steht der neue Text schon im Shop, das Datum aber nicht: mit \`npm run -s ratgeber:abgleich -- --zurueck ${rollback || '<rollback-Datei des abgebrochenen Laufs>'}\` zurueck und denselben Befehl noch einmal, oder im Shopify-Admin am Artikel das Feld ratgeber.ueberarbeitet_am auf den Tag der Ueberarbeitung setzen (heute: ${heute}).`;

/**
 * Ein Abgleich. admin(query, variablen, {mutation}) spricht mit dem Shop,
 * sichere(rollback) legt die Rollback-Datei ab und gibt ihren Pfad zurueck.
 * gegenlesen: false, wenn admin nur sammelt (Export-Weg) - dann gilt nichts als geschrieben.
 */
export function lauf({ quelle, admin, optionen, sichere, gegenlesen = true, heute = heuteBerlin() }) {
  const { schreiben, alle, handles, grossUeberarbeitet = [] } = optionen;
  if (schreiben && !alle && !handles.length) throw new Error('--schreiben braucht --handle <handle,…> oder --alle');
  if (grossUeberarbeitet.length && !schreiben) throw new Error('--gross-ueberarbeitet gilt nur zusammen mit --schreiben');
  for (const h of grossUeberarbeitet) if (!alle && !handles.includes(h)) throw new Error(`${h}: unter --gross-ueberarbeitet genannt, aber nicht unter --handle`);
  for (const h of handles) {
    if (quelle.offen.some(a => a.meta.handle === h)) continue;
    const sperre = quelle.gesperrt.find(g => g.handle === h);
    throw new Error(sperre ? `${h}: wird nicht abgeglichen - ${sperre.gruende.join('; ')}` : `${h}: kein Artikel mit diesem Handle in content/ratgeber`);
  }
  const genannt = a => handles.includes(a.meta?.handle ?? a.handle);
  // Lesemodus mit --handle zeigt nur die genannten; beim Schreiben bleibt der Rest als offen sichtbar.
  const artikel = !schreiben && handles.length ? quelle.offen.filter(genannt) : quelle.offen;

  let shopListe = liesShop(admin);
  let stand = vergleiche(artikel, shopListe);
  const blogs = new Set(quelle.offen.concat(quelle.gesperrt.map(g => ({ meta: g }))).map(a => a.meta.blog));
  const bekannt = new Set([...quelle.offen.map(a => schluessel(a.meta.blog, a.meta.handle)), ...quelle.gesperrt.map(g => schluessel(g.blog, g.handle))]);
  const nurImShop = shopListe.filter(a => blogs.has(a.blog?.handle) && !bekannt.has(schluessel(a.blog.handle, a.handle))).map(a => a.handle);
  const ohneBody = shopListe.filter(a => a.body === undefined).length;
  const ergebnis = { vorher: stand.abweichend, geschrieben: [], geplant: [], datum: heute, rollback: null, nurImShop, ohneBody };

  if (schreiben) {
    const ziele = stand.abweichend
      .filter(a => alle || genannt(a))
      .map(a => ({ ...a, felder: Object.fromEntries(a.unterschiede.filter(u => u.schreibbar).map(u => [u.feld, u.soll])) }))
      .filter(a => Object.keys(a.felder).length);
    const vorher = new Map(shopListe.map(a => [a.id, istFelder(a)]));
    // Alles pruefen, bevor irgendetwas geschrieben wird.
    for (const h of grossUeberarbeitet) {
      const treffer = ziele.filter(z => z.handle === h && z.felder.body !== undefined);
      if (!treffer.length) throw new Error(`${h}: unter --gross-ueberarbeitet genannt, aber der Lauf schreibt dort keinen Artikeltext - nichts geschrieben. ${datumAusweg(null, heute)}`);
      for (const z of treffer) {
        if (vorher.get(z.id).ueberarbeitetAm === undefined) throw new Error(`${h}: ueberarbeitetAm fehlt im Shop-Stand - mit der Abfrage aus --abfrage neu exportieren`);
        z.felder.ueberarbeitetAm = heute;
      }
    }
    if (ziele.length) {
      ergebnis.rollback = sichere({
        zeit: new Date().toISOString(),
        artikel: ziele.map(z => ({ id: z.id, handle: z.handle, blog: z.blog, vorher: Object.fromEntries(Object.keys(z.felder).map(feld => [feld, vorher.get(z.id)[feld]])) })),
      });
      for (const z of ziele) {
        try {
          schreibe(admin, z.id, z.felder);
        } catch (e) {
          if (!z.felder.ueberarbeitetAm) throw e;
          throw new Error(`${z.handle}: Schreiben abgebrochen - ${e.message}\n${datumAusweg(ergebnis.rollback, heute)}`, { cause: e });
        }
      }
      ergebnis.geplant = ziele.map(z => ({ handle: z.handle, felder: Object.keys(z.felder) }));
      if (!gegenlesen) return { ...ergebnis, ...stand, exitCode: 1 };
      shopListe = liesShop(admin);
      stand = vergleiche(artikel, shopListe);
      const nachher = new Map(shopListe.map(a => [a.id, istFelder(a)]));
      ergebnis.geschrieben = ziele.map(z => {
        const rest = stand.abweichend.find(a => a.id === z.id)?.unterschiede.filter(u => u.feld in z.felder).map(u => u.feld) || [];
        if (z.felder.ueberarbeitetAm && nachher.get(z.id)?.ueberarbeitetAm !== heute) rest.push('ueberarbeitetAm');
        return { handle: z.handle, felder: Object.keys(z.felder), ok: rest.length === 0, offen: rest };
      });
    }
  }
  const offen = stand.abweichend.some(a => a.unterschiede.some(u => u.schreibbar));
  return { ...ergebnis, ...stand, exitCode: offen || ergebnis.geschrieben.some(g => !g.ok) ? 1 : 0 };
}

// ─── Ausgabe ────────────────────────────────────────────────────────────

const kurz = (s, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function beschreibe(u) {
  const zusatz = u.schreibbar ? '' : ' [Quelle leer - wird nicht geschrieben]';
  if (u.feld === 'body') {
    const s = normalisiereBody(u.soll);
    const i = normalisiereBody(u.ist);
    let n = 0;
    while (n < s.length && s[n] === i[n]) n++;
    return `body: Quelle ${s.length} Zeichen, Shop ${i.length}; erste Abweichung bei ${n}: Quelle „${kurz(s.slice(n))}“ / Shop „${kurz(i.slice(n))}“${zusatz}`;
  }
  if (u.feld === 'tags') {
    const plus = u.soll.filter(t => !u.ist.includes(t));
    const minus = u.ist.filter(t => !u.soll.includes(t));
    return `tags: ${[plus.length ? `+ ${plus.join(', ')}` : '', minus.length ? `- ${minus.join(', ')}` : ''].filter(Boolean).join(' · ')}${zusatz}`;
  }
  const zeige = w => (w === null ? '(leer)' : Array.isArray(w) ? w.join(', ') : `„${kurz(w, 90)}“`);
  return `${u.feld}: Shop ${zeige(u.ist)} → Quelle ${zeige(u.soll)}${zusatz}`;
}

// ─── Ablauf ─────────────────────────────────────────────────────────────

const WURZEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content', 'ratgeber');

function ladeQuelle(wurzel = WURZEL) {
  const ordner = fs.readdirSync(wurzel, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(wurzel, e.name));
  return waehleQuelle(ordner.filter(o => fs.readdirSync(o).some(d => d.endsWith('.json'))).flatMap(ladeArtikel));
}

function privatOrdner() {
  const ordner = path.join(process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'ratgeber-abgleich');
  fs.mkdirSync(ordner, { recursive: true });
  return ordner;
}

function sichere(rollback) {
  const datei = path.join(privatOrdner(), `rollback-${rollback.zeit.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(datei, JSON.stringify(rollback, null, 1));
  console.log(`Rollback: ${datei}`);
  return datei;
}

function zurueck(datei) {
  const rollback = JSON.parse(fs.readFileSync(datei, 'utf8'));
  for (const e of rollback.artikel) schreibe(cliZugang, e.id, e.vorher);
  const shop = new Map(liesShop(cliZugang).map(a => [a.id, istFelder(a)]));
  for (const e of rollback.artikel) {
    const ist = shop.get(e.id);
    const ok = ist && Object.keys(e.vorher).every(feld => GLEICH[feld](e.vorher[feld], ist[feld]));
    console.log(`${ok ? 'OK  ' : 'FEHL'} ${e.blog}/${e.handle}: Stand von ${rollback.zeit} ${ok ? 'wiederhergestellt' : 'NICHT wiederhergestellt'}`);
    if (!ok) process.exitCode = 1;
  }
}

/** CLI-Zugang; fehlende Bereiche werden zu einer Meldung, die den Ausweg nennt. */
function cliZugang(query, variables, opt) {
  try {
    return cliAdmin(query, variables, opt);
  } catch (e) {
    if (!/Access denied|ACCESS_DENIED/.test(`${e.message}${e.stdout || ''}${e.stderr || ''}`)) throw e;
    throw new Error('Der Shopify-CLI-Anmeldung fehlt read_content/write_content (Artikel). Entweder erteilt der Inhaber die Bereiche (`shopify store auth`), '
      + 'oder der Shop-Stand kommt aus dem Shopify-MCP: `npm run -s ratgeber:abgleich -- --abfrage`, Antwort speichern, dann `-- --shop-datei <datei>`.');
  }
}

function main() {
  const optionen = argumente(process.argv.slice(2));
  if (optionen.abfrage) return console.log(`${ABFRAGE}\n\n# Variablen: {"nach": null}, danach {"nach": "<endCursor>"}, solange hasNextPage true ist. Jede Antwort als Datei speichern.`);
  if (optionen.zurueck) return zurueck(optionen.zurueck);
  const quelle = ladeQuelle();
  const datei = optionen.shopDateien.length ? dateiZugang(optionen.shopDateien.map(d => JSON.parse(fs.readFileSync(d, 'utf8')))) : null;
  const r = lauf({ quelle, admin: datei ? datei.admin : cliZugang, optionen, sichere, gegenlesen: !datei });

  console.log(`${quelle.offen.length} Artikel freigegeben/veroeffentlicht, ${quelle.gesperrt.length} gesperrt (nie geschrieben).`);
  for (const a of r.vorher) {
    console.log(`ABW  ${a.blog}/${a.handle}`);
    for (const u of a.unterschiede) console.log(`       ${beschreibe(u)}`);
  }
  if (r.fehltImShop.length) console.log(`\nNoch nicht im Shop (anlegen ueber ratgeber:payload): ${r.fehltImShop.join(', ')}`);
  if (r.ohneBody) console.log(`HINWEIS: ${r.ohneBody} Artikel im Export ohne body - der Artikeltext ist dort NICHT verglichen.`);
  if (r.nurImShop.length) console.log(`Nur im Shop, ohne Quelltext: ${r.nurImShop.join(', ')}`);
  for (const g of r.geschrieben) {
    console.log(`${g.ok ? 'OK  ' : 'FEHL'} ${g.handle}: ${g.ok ? `geschrieben und gegengelesen (${g.felder.join(', ')})` : `nach dem Schreiben weiter abweichend: ${g.offen.join(', ')} - Rollback-Datei pruefen`}`);
    if (g.ok) console.log(`       ${datumsZeile(g.felder, r.datum)}`);
    else if (g.offen.includes('ueberarbeitetAm')) console.log(`       ${datumAusweg(r.rollback, r.datum)}`);
  }
  if (datei?.mutationen.length) {
    const ziel = r.rollback.replace(/rollback-/, 'mutationen-');
    fs.writeFileSync(ziel, JSON.stringify(datei.mutationen, null, 1));
    console.log(`\nNichts geschrieben (Shop-Stand aus Datei). ${datei.mutationen.length} Mutation(en) fuer ${r.geplant.length} Artikel: ${ziel}`);
    for (const g of r.geplant) console.log(`GEPLANT ${g.handle} (${g.felder.join(', ')}): ${datumsZeile(g.felder, r.datum)}`);
    console.log('Je Eintrag query + variables per graphql_mutation (Shopify-MCP) senden, dann frisch exportieren und den Lauf wiederholen: Exit 0 = angekommen.');
    if (r.geplant.some(g => g.felder.includes('ueberarbeitetAm'))) console.log('Das Überarbeitungsdatum steht nicht in der Quelle, Exit 0 deckt es nicht ab: im neuen Export unter ueberarbeitetAm nachsehen.');
    process.exitCode = 1;
    return;
  }
  const offen = r.abweichend.filter(a => a.unterschiede.some(u => u.schreibbar));
  if (!r.vorher.length) console.log('Quelle und Shop stimmen ueberein.');
  else if (offen.length) console.log(`\n${offen.length} Artikel weichen ab. Schreiben mit: npm run -s ratgeber:abgleich -- --schreiben --handle <handle,…>   (oder --alle)`);
  process.exitCode = r.exitCode;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`Fehler: ${e.message}`);
    process.exitCode = 2;
  }
}
