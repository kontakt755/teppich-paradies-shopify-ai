#!/usr/bin/env node
/**
 * Bodenlexikon, Problem-Finder und Bedarfsrechner im Shop anlegen (Metaobjekt-Definitionen,
 * Eintraege, Seiten, alte Weiterleitung) - Abgleich Repository gegen Shop, idempotent.
 *
 *   npm run -s bodenwissen:anlegen                                   # Trockenlauf: liest den Shop, zeigt den Plan
 *   npm run -s bodenwissen:anlegen -- --veroeffentlichen             # Trockenlauf inkl. Veroeffentlichen
 *   npm run -s bodenwissen:anlegen -- --schreiben                    # anlegen/angleichen, Seiten bleiben verborgen
 *   npm run -s bodenwissen:anlegen -- --schreiben --veroeffentlichen # Livegang: Seiten sichtbar, alte 301 weg
 *   npm run -s bodenwissen:anlegen -- --ausgabe <ordner>             # Standard: ~/teppich-paradies-analyse/bodenwissen-livegang
 *   npm run -s bodenwissen:anlegen -- --ist <datei.json>             # Trockenlauf ohne CLI: Antwort auf LESE_ABFRAGE aus einer Datei
 *
 * Soll: content/lexikon und content/probleme, gefiltert durch die Sperren der Payload-Skripte
 * (scripts/lexikon-payload.mjs, scripts/probleme-payload.mjs) - gesperrte Eintraege werden nie
 * geschrieben. Ist: Shopify Admin API ueber die Shopify CLI (`shopify store execute`).
 *
 * Geschrieben wird nur, was fehlt oder abweicht; nichts wird geloescht ausser der Weiterleitung
 * /pages/bodenlexikon -> /pages/ratgeber, und die nur zusammen mit dem Veroeffentlichen der Seite.
 * Eintraege, die nur im Shop stehen, und Seiten mit anderem Template werden gemeldet, nie angefasst.
 * Ausgabe (nicht ins Repository): plan.json; nach --schreiben write-log.json und rollback.json
 * (je Schritt die Gegenmutation, in umgekehrter Reihenfolge auszufuehren). Gegenprobe: Shop frisch
 * lesen, der Plan muss danach leer sein - `userErrors: []` allein ist kein Beleg.
 *
 * Sieht die CLI-Anmeldung Metaobjekte, Seiten oder Weiterleitungen nicht (fehlender Scope), bricht
 * schon das Lesen ab. Dann LESE_ABFRAGE ueber den Admin-MCP stellen, die Antwort (data-Objekt) als
 * Datei an --ist geben und die Schritte aus plan.json (mutation + variablen) ueber den MCP senden;
 * --ist und --schreiben zusammen lehnt das Skript ab, weil die Gegenprobe dann nichts wert waere.
 *
 * Nicht Teil des Skripts: die Ziele der drei Werkzeug-Karten und der Suche in
 * templates/page.ratgeber-start.json (Theme-PR nach dem Veroeffentlichen) - Ablauf:
 * docs/bodenwissen/LIVEGANG.md.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ladeEintraege, pruefeFreigabe as pruefeLexikon, baueEingabe as baueLexikon } from './lexikon-payload.mjs';
import { ladeProbleme, ladeFreigegebeneArtikelHandles, pruefeFreigabe as pruefeProblem, baueEingabe as baueProblem } from './probleme-payload.mjs';

export const STORE = 'sjjyq1-6w.myshopify.com';
export const STANDARD_AUS = path.join(os.homedir(), 'teppich-paradies-analyse/bodenwissen-livegang');
const WURZEL = path.join(import.meta.dirname, '..');

const f = (key, name, type, required = false) => ({ key, name, type, required });
// Felder wie in docs/bodenwissen/CONTENT_MODEL.md, Abschnitt 6, und wie am 2026-12-22 im Shop gelesen.
export const DEFINITIONEN = [
  { type: 'tp_lexikon', name: 'Bodenlexikon (TP)', displayNameKey: 'begriff', fieldDefinitions: [
    f('begriff', 'Begriff', 'single_line_text_field', true), f('kurz', 'Kurz', 'multi_line_text_field', true),
    f('gruppe', 'Gruppe', 'single_line_text_field'), f('synonyme', 'Synonyme', 'list.single_line_text_field'),
    f('artikel', 'Artikel (Handle)', 'single_line_text_field'), f('lang', 'Lang', 'multi_line_text_field')] },
  { type: 'tp_bodenproblem', name: 'Bodenproblem (TP)', displayNameKey: 'symptom', fieldDefinitions: [
    f('symptom', 'Symptom', 'single_line_text_field', true), f('belag', 'Belag', 'single_line_text_field', true),
    f('ursachen', 'Ursachen', 'list.single_line_text_field'), f('artikel', 'Artikel (Handle)', 'single_line_text_field'),
    f('profi_noetig', 'Profi noetig', 'boolean')] },
];

// Seitentitel = H1 (sections/tp-lexikon, tp-bodenprobleme) und Titel im Suchergebnis: Wortlaut gibt der Inhaber frei.
export const SEITEN = [
  { handle: 'bodenlexikon', title: 'Bodenlexikon', templateSuffix: 'bodenwissen-lexikon', braucht: 'tp_lexikon' },
  { handle: 'bodenprobleme', title: 'Problem-Finder', templateSuffix: 'bodenwissen-probleme', braucht: 'tp_bodenproblem' },
  { handle: 'boden-rechner', title: 'Bedarf berechnen', templateSuffix: 'bodenwissen-rechner', braucht: null },
];
// Stammt aus der Zeit vor dem Lexikon; ueberfluessig, sobald die Seite sichtbar ist.
export const WEITERLEITUNGEN_WEG = [{ path: '/pages/bodenlexikon', seite: 'bodenlexikon' }];

export function argumente(argv) {
  const o = { schreiben: false, veroeffentlichen: false, ausgabe: STANDARD_AUS, ist: null };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--schreiben') o.schreiben = true;
    else if (k === '--veroeffentlichen') o.veroeffentlichen = true;
    else if (k === '--ausgabe' || k === '--ist') {
      const w = argv[i + 1];
      if (w == null || w.startsWith('--')) throw new Error(`${k} ohne Wert`);
      o[k.slice(2)] = w; i += 1;
    } else throw new Error(`unbekannte Option: ${k}`);
  }
  if (o.ist && o.schreiben) throw new Error('--ist gilt nur im Trockenlauf (ohne frisches Lesen keine Gegenprobe).');
  return o;
}

/** Soll aus dem Repository: nur Eintraege, die die Payload-Skripte freigeben. */
export function sollLaden(wurzel = WURZEL) {
  const soll = { tp_lexikon: [], tp_bodenproblem: [], gesperrt: [] };
  for (const { meta } of ladeEintraege(path.join(wurzel, 'content/lexikon'))) {
    const gruende = pruefeLexikon(meta);
    if (gruende.length) soll.gesperrt.push({ typ: 'tp_lexikon', handle: meta.handle, gruende });
    else soll.tp_lexikon.push(baueLexikon(meta).metaobject);
  }
  const artikel = ladeFreigegebeneArtikelHandles(path.join(wurzel, 'content/ratgeber'));
  for (const meta of ladeProbleme(path.join(wurzel, 'content/probleme'))) {
    const gruende = pruefeProblem(meta, artikel);
    if (gruende.length) soll.gesperrt.push({ typ: 'tp_bodenproblem', handle: meta.handle, gruende });
    else soll.tp_bodenproblem.push(baueProblem(meta, artikel).metaobject);
  }
  return soll;
}

/** Leer und null sind gleich; Listenfelder werden als JSON verglichen, nicht als Zeichenkette. */
function norm(wert) {
  if (wert == null) return '';
  const s = String(wert).trim();
  if (s.startsWith('[')) { try { return JSON.stringify(JSON.parse(s)); } catch { /* kein JSON */ } }
  return s;
}

const M = {
  definition: 'mutation($d: MetaobjectDefinitionCreateInput!){ metaobjectDefinitionCreate(definition:$d){ metaobjectDefinition{ id type } userErrors{ field message code } } }',
  definitionWeg: 'mutation($id: ID!){ metaobjectDefinitionDelete(id:$id){ deletedId userErrors{ field message code } } }',
  eintrag: 'mutation($m: MetaobjectCreateInput!){ metaobjectCreate(metaobject:$m){ metaobject{ id handle } userErrors{ field message code } } }',
  eintragWeg: 'mutation($id: ID!){ metaobjectDelete(id:$id){ deletedId userErrors{ field message code } } }',
  eintragNeu: 'mutation($id: ID!, $m: MetaobjectUpdateInput!){ metaobjectUpdate(id:$id, metaobject:$m){ metaobject{ id handle } userErrors{ field message code } } }',
  seite: 'mutation($p: PageCreateInput!){ pageCreate(page:$p){ page{ id handle isPublished } userErrors{ field message code } } }',
  seiteWeg: 'mutation($id: ID!){ pageDelete(id:$id){ deletedPageId userErrors{ field message code } } }',
  seiteNeu: 'mutation($id: ID!, $p: PageUpdateInput!){ pageUpdate(id:$id, page:$p){ page{ id handle isPublished } userErrors{ field message code } } }',
  umleitungWeg: 'mutation($id: ID!){ urlRedirectDelete(id:$id){ deletedUrlRedirectId userErrors{ field message code } } }',
  umleitung: 'mutation($u: UrlRedirectInput!){ urlRedirectCreate(urlRedirect:$u){ urlRedirect{ id path target } userErrors{ field message code } } }',
};

/**
 * Vergleicht Soll und Ist. Liefert Schritte (werden geschrieben) und Hinweise (nur gemeldet).
 * ist: { definitionen: {typ: {id, fieldDefinitions:[{key}]}|null}, eintraege: {typ: [{id, handle, fields}]},
 *        seiten: [{id, handle, templateSuffix, isPublished}], weiterleitungen: [{id, path, target}] }
 */
export function plan(soll, ist, { veroeffentlichen = false } = {}) {
  const schritte = [];
  const hinweise = [];
  for (const def of DEFINITIONEN) {
    const da = ist.definitionen[def.type];
    if (!da) {
      schritte.push({ art: 'definition-anlegen', ziel: def.type, mutation: M.definition,
        variablen: { d: { ...def, access: { storefront: 'PUBLIC_READ' } } }, zurueck: (r) => ({ mutation: M.definitionWeg, variablen: { id: r.metaobjectDefinition.id } }) });
    } else {
      const fehlt = def.fieldDefinitions.filter((x) => !da.fieldDefinitions.some((y) => y.key === x.key)).map((x) => x.key);
      if (fehlt.length) hinweise.push(`Definition ${def.type}: Feld(er) ${fehlt.join(', ')} fehlen im Shop - von Hand ergaenzen, das Skript aendert bestehende Definitionen nicht.`);
    }
    const vorhanden = ist.eintraege[def.type] ?? [];
    for (const e of soll[def.type]) {
      const da2 = vorhanden.find((x) => x.handle === e.handle);
      if (!da2) {
        schritte.push({ art: 'eintrag-anlegen', ziel: `${def.type}/${e.handle}`, mutation: M.eintrag, variablen: { m: e },
          zurueck: (r) => ({ mutation: M.eintragWeg, variablen: { id: r.metaobject.id } }) });
        continue;
      }
      const istFelder = Object.fromEntries(da2.fields.map((x) => [x.key, x.value]));
      const sollFelder = Object.fromEntries(e.fields.map((x) => [x.key, x.value]));
      const anders = def.fieldDefinitions.map((x) => x.key).filter((k) => norm(sollFelder[k]) !== norm(istFelder[k]));
      if (anders.length) {
        schritte.push({ art: 'eintrag-angleichen', ziel: `${def.type}/${e.handle}`, felder: anders, mutation: M.eintragNeu,
          variablen: { id: da2.id, m: { fields: anders.map((k) => ({ key: k, value: sollFelder[k] ?? '' })) } },
          zurueck: () => ({ mutation: M.eintragNeu, variablen: { id: da2.id, m: { fields: anders.map((k) => ({ key: k, value: istFelder[k] ?? '' })) } } }) });
      }
    }
    for (const x of vorhanden) {
      if (!soll[def.type].some((e) => e.handle === x.handle)) hinweise.push(`${def.type}/${x.handle} steht nur im Shop (im Repository gesperrt oder entfernt) - bleibt unangetastet.`);
    }
  }
  const sichtbar = new Set();
  for (const s of SEITEN) {
    const da = ist.seiten.find((x) => x.handle === s.handle);
    const hatInhalt = !s.braucht || soll[s.braucht].length > 0;
    const zeigen = veroeffentlichen && hatInhalt;
    if (veroeffentlichen && !hatInhalt) hinweise.push(`Seite ${s.handle}: kein freigegebener Eintrag in ${s.braucht} - bleibt verborgen.`);
    if (!da) {
      schritte.push({ art: 'seite-anlegen', ziel: `/pages/${s.handle}`, sichtbar: zeigen, mutation: M.seite,
        variablen: { p: { handle: s.handle, title: s.title, templateSuffix: s.templateSuffix, isPublished: zeigen } },
        zurueck: (r) => ({ mutation: M.seiteWeg, variablen: { id: r.page.id } }) });
      if (zeigen) sichtbar.add(s.handle);
      continue;
    }
    if ((da.templateSuffix ?? '') !== s.templateSuffix) {
      hinweise.push(`Seite ${s.handle} hat Template "${da.templateSuffix ?? ''}" statt "${s.templateSuffix}" - bleibt unangetastet, von Hand klaeren.`);
      continue;
    }
    if (da.isPublished) sichtbar.add(s.handle);
    else if (zeigen) {
      schritte.push({ art: 'seite-veroeffentlichen', ziel: `/pages/${s.handle}`, mutation: M.seiteNeu, variablen: { id: da.id, p: { isPublished: true } },
        zurueck: () => ({ mutation: M.seiteNeu, variablen: { id: da.id, p: { isPublished: false } } }) });
      sichtbar.add(s.handle);
    } else hinweise.push(`Seite ${s.handle} ist angelegt, aber verborgen - sichtbar erst mit --veroeffentlichen.`);
  }
  for (const w of WEITERLEITUNGEN_WEG) {
    for (const da of ist.weiterleitungen.filter((x) => x.path === w.path)) {
      if (!sichtbar.has(w.seite)) { hinweise.push(`Weiterleitung ${da.path} -> ${da.target} bleibt, bis die Seite sichtbar ist.`); continue; }
      schritte.push({ art: 'weiterleitung-loeschen', ziel: `${da.path} -> ${da.target}`, mutation: M.umleitungWeg, variablen: { id: da.id },
        zurueck: () => ({ mutation: M.umleitung, variablen: { u: { path: da.path, target: da.target } } }) });
    }
  }
  return { schritte, hinweise };
}

export const LESE_ABFRAGE = `query($seiten: String!, $umleitungen: String!){
  lexDef: metaobjectDefinitionByType(type:"tp_lexikon"){ id fieldDefinitions{ key } }
  probDef: metaobjectDefinitionByType(type:"tp_bodenproblem"){ id fieldDefinitions{ key } }
  lex: metaobjects(type:"tp_lexikon", first:250){ nodes{ id handle fields{ key value } } pageInfo{ hasNextPage } }
  prob: metaobjects(type:"tp_bodenproblem", first:250){ nodes{ id handle fields{ key value } } pageInfo{ hasNextPage } }
  pages(first:20, query:$seiten){ nodes{ id handle templateSuffix isPublished } }
  urlRedirects(first:20, query:$umleitungen){ nodes{ id path target } }
}`;

/** Ein Lesezugriff fuer alles; frage(query, variablen) liefert das data-Objekt. */
export function istLesen(frage) {
  const d = frage(LESE_ABFRAGE, {
    seiten: SEITEN.map((s) => `handle:${s.handle}`).join(' OR '),
    umleitungen: WEITERLEITUNGEN_WEG.map((w) => `path:${w.path}`).join(' OR '),
  });
  if (d.lex?.pageInfo?.hasNextPage || d.prob?.pageInfo?.hasNextPage) throw new Error('Mehr als 250 Eintraege je Typ - Lesen muss erst seitenweise werden.');
  return {
    definitionen: { tp_lexikon: d.lexDef ?? null, tp_bodenproblem: d.probDef ?? null },
    eintraege: { tp_lexikon: d.lex?.nodes ?? [], tp_bodenproblem: d.prob?.nodes ?? [] },
    seiten: d.pages?.nodes ?? [],
    weiterleitungen: d.urlRedirects?.nodes ?? [],
  };
}

const kurz = (p) => p.schritte.map((s) => `  ${s.art}: ${s.ziel}${s.felder ? ` (${s.felder.join(', ')})` : ''}${s.sichtbar === false ? ' (verborgen)' : ''}`);

/**
 * Ablauf mit austauschbarer API (Tests mocken sie): api.frage(query, variablen), api.schreibe(mutation, variablen).
 * Liefert { plan, geschrieben, fehler, rest } - rest ist der Plan der Gegenprobe und muss leer sein.
 */
export function laufe(o, api, { soll = sollLaden(), log = console.log } = {}) {
  const p = plan(soll, istLesen(api.frage), o);
  fs.mkdirSync(o.ausgabe, { recursive: true });
  fs.writeFileSync(path.join(o.ausgabe, 'plan.json'), JSON.stringify({ gesperrt: soll.gesperrt, hinweise: p.hinweise, schritte: p.schritte.map(({ zurueck, ...s }) => s) }, null, 2));
  log(`Soll: ${soll.tp_lexikon.length} Lexikon-Eintraege, ${soll.tp_bodenproblem.length} Probleme freigegeben; ${soll.gesperrt.length} gesperrt (werden nie geschrieben).`);
  log(`Plan: ${p.schritte.length} Schritt(e)`);
  kurz(p).forEach((z) => log(z));
  p.hinweise.forEach((h) => log(`  Hinweis: ${h}`));
  if (!o.schreiben) {
    log(`Trockenlauf: nichts geschrieben. Plan: ${path.join(o.ausgabe, 'plan.json')}`);
    return { plan: p, geschrieben: [], fehler: [], rest: null };
  }
  const geschrieben = [];
  const rollback = [];
  const fehler = [];
  const sichern = () => {
    fs.writeFileSync(path.join(o.ausgabe, 'write-log.json'), JSON.stringify({ zeit: new Date().toISOString(), geschrieben, fehler }, null, 2));
    // Umgekehrte Reihenfolge: zuletzt Geschriebenes zuerst zuruecknehmen.
    fs.writeFileSync(path.join(o.ausgabe, 'rollback.json'), JSON.stringify([...rollback].reverse(), null, 2));
  };
  for (const s of p.schritte) {
    const antwort = Object.values(api.schreibe(s.mutation, s.variablen) ?? {})[0] ?? {};
    if (antwort.userErrors?.length) {
      // Beim ersten Fehler anhalten: spaetere Schritte (Seite sichtbar, 301 weg) bauen auf fruehere.
      fehler.push({ art: s.art, ziel: s.ziel, userErrors: antwort.userErrors });
      sichern();
      break;
    }
    geschrieben.push({ art: s.art, ziel: s.ziel });
    rollback.push({ art: s.art, ziel: s.ziel, ...s.zurueck(antwort) });
    sichern();
  }
  sichern();
  const rest = plan(soll, istLesen(api.frage), o);
  log(`Geschrieben: ${geschrieben.length} von ${p.schritte.length}; Fehler: ${fehler.length}. Rueckweg: ${path.join(o.ausgabe, 'rollback.json')}`);
  log(`Gegenprobe (Shop frisch gelesen): ${rest.schritte.length === 0 ? 'Plan leer - Shop entspricht dem Repository.' : `${rest.schritte.length} Schritt(e) offen`}`);
  kurz(rest).forEach((z) => log(z));
  return { plan: p, geschrieben, fehler, rest };
}

function cliApi() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-bodenwissen-'));
  const cli = (query, variablen, schreiben) => {
    const qf = path.join(dir, schreiben ? 'm.graphql' : 'q.graphql');
    const vf = path.join(dir, 'v.json');
    fs.writeFileSync(qf, query);
    fs.writeFileSync(vf, JSON.stringify(variablen ?? {}));
    const args = ['store', 'execute', '-s', STORE, '-j', '--no-input', '--query-file', qf, '--variable-file', vf];
    if (schreiben) args.push('--allow-mutations');
    try {
      return JSON.parse(execFileSync('shopify', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (e) {
      // Ohne stderr bleibt nur "Command failed" - die Ursache (Anmeldung, Scope, Abfrage) steht dort.
      const grund = String(e.stderr || e.stdout || e.message).replace(/\s+/g, ' ').trim().slice(0, 600);
      throw new Error(`shopify store execute fehlgeschlagen: ${grund} - Ausweg: Kopfkommentar, Absatz zu --ist.`);
    }
  };
  return { frage: (q, v) => cli(q, v, false), schreibe: (q, v) => cli(q, v, true) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const o = argumente(process.argv.slice(2));
    const e = laufe(o, o.ist ? { frage: () => JSON.parse(fs.readFileSync(o.ist, 'utf8')) } : cliApi());
    if (e.fehler.length || e.rest?.schritte.length) process.exitCode = 1;
  } catch (fehler) {
    console.error(`Fehler: ${fehler.message}`);
    process.exitCode = 1;
  }
}
