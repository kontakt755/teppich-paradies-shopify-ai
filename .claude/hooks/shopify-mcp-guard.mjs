// Blockiert gefaehrliche Shopify-Mutationen auf dem MCP-Weg - in jedem
// Berechtigungsmodus, auch unter bypassPermissions.
//
// Warum es diesen Hook gibt: Alle uebrigen Guards haengen am Matcher "Bash"
// und lesen tool_input.command. Der Shopify-MCP (Werkzeug graphql_mutation)
// ist in .claude/settings.json pauschal freigegeben; ein Loeschen ueber ihn lief
// an jeder Grenze vorbei (Bericht docs/analyse/claude-system-2026-10-16.md,
// Optimieren Nr. 5). AGENTS.md "NIEMALS ohne ausdrueckliche Freigabe" war fuer
// diesen Weg nur Prosa.
//
// Was verweigert wird:
//   - themeDelete (Rueckfallpunkt eines Live-Gangs, siehe
//     theme-delete-guard.mjs) - ausser fuer Wegwerf-Themes (istWegwerfTheme). Der MCP sperrt das heute selbst; dieser Hook
//     haengt nicht davon ab, dass das so bleibt.
//   - jede Mutation, die die Fallback-ID aus domains/shopify/live-theme.json
//     (fallback.themeId) traegt - damit auch themePublish/themeUpdate und
//     themeFilesUpsert auf das Fallback-Theme ("niemals loeschen oder
//     ueberschreiben").
//   - Loeschmutationen (LOESCHEN unten) mit mindestens einer ID.
//
// Was bewusst durchlaeuft: productUpdate, productSet, productVariantsBulkUpdate
// (auch Preise), metafieldsSet, publishablePublish, themeFilesUpsert auf andere
// Themes. Diese Aenderungen laufen nach Freigabe des Inhabers, z. B. die
// Rabatt-Rueckstellung am 19.10. - eine harte Sperre wuerde genau die
// freigegebenen Laeufe aufhalten. Archivieren (status ARCHIVED) ist kein
// Loeschen und bleibt erlaubt.
//
// Fail-open bei kaputtem Input: Ist stdin kein JSON oder fehlt die Query,
// laeuft der Aufruf durch. Der MCP validiert die Query ohnehin gegen sein
// Schema; ein Hook, der bei jedem Formatfehler blockiert, wuerde abgeschaltet.
//
// Ist eine Loeschung wirklich freigegeben, macht sie der Nutzer im
// Shopify-Admin - oder hebt die Regel hier bewusst auf, nicht der Agent.

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Mutation -> Name des Arguments, dessen Liste die zu loeschenden IDs traegt.
// null: Einzelloeschung, jede ID im Argument zaehlt.
export const LOESCHEN = {
  productDelete: null,
  productVariantsBulkDelete: 'variantsIds',
  collectionDelete: null,
  menuDelete: null,
  discountCodeDelete: null,
  fileDelete: 'fileIds',
};

export const THEME_IMMER = new Set(['themeDelete']);

// EINMAL-AUSNAHME w-606 (Benutzer 09.12.2026, Werkbank w-606 "B: Sperre einmal
// freigeben"): genau diese 45 Varianten (24 ausgelaufene Varianten + 21
// Mustervarianten, Sicherung lokal unter auslauf-2026-12-07/) duerfen per
// productVariantsBulkDelete geloescht werden - nur wenn JEDE ID des Aufrufs in
// der Liste steht und nur bis zum Ablaufdatum. Wird nach dem Lauf per eigenem
// PR wieder entfernt.
export const EINMAL_AUSNAHME = {
  mutation: 'productVariantsBulkDelete',
  bis: '2026-12-12T00:00:00Z',
  ids: new Set([
    '60708473930062', '60708474224974', '60708977377614', '60835794256206',
    '61105177854286', '61105513201998', '61105513234766', '61105513267534',
    '61105513300302', '61105513333070', '61105513365838', '61105513431374',
    '61105513496910', '61105513529678', '61105513562446', '61105513693518',
    '61105513726286', '61105513791822', '61105513857358', '61105513922894',
    '61105513988430', '61111866949966', '61111867081038', '61111868326222',
    '61111869505870', '61120987824462', '61120987857230', '61120987889998',
    '61120987922766', '61120987955534', '61120987988302', '61120988053838',
    '61120988119374', '61120988152142', '61120988184910', '61120988315982',
    '61120988348750', '61120988414286', '61120988479822', '61120988545358',
    '61120988610894', '61120990282062', '61120990413134', '61120991658318',
    '61120992837966',
  ]),
};

/** true, wenn der Aufruf vollstaendig unter die Einmal-Ausnahme faellt. */
export function istEinmalAusnahme(name, args, jetzt = new Date()) {
  const a = EINMAL_AUSNAHME;
  if (!a || name !== a.mutation || !args || jetzt >= new Date(a.bis)) return false;
  const liste = ids(args[LOESCHEN[name]]);
  if (!liste.length) return false;
  return liste.every((id) => {
    const m = String(id).match(/^gid:\/\/shopify\/ProductVariant\/(\d+)$/);
    return !!m && a.ids.has(m[1]);
  });
}

// Ausnahme (Benutzer 24.11.2026): Wegwerf-Themes darf der Agent loeschen.
// Belegt wird das nicht aus der Mutation (die traegt nur die ID), sondern aus
// Shopify selbst: Name enthaelt "Wegwerf", Rolle unpublished/development, und
// die ID steht nicht in live-theme.json (live, preview, fallback, arbeit).
// Ist die Themeliste nicht lesbar, bleibt es gesperrt.
const STORE = 'sjjyq1-6w.myshopify.com';

function geschuetzteThemeIds() {
  try {
    const datei = new URL('../../domains/shopify/live-theme.json', import.meta.url);
    const j = JSON.parse(readFileSync(datei, 'utf8'));
    return new Set(['live', 'preview', 'fallback', 'arbeit'].map((k) => String(j?.[k]?.themeId ?? '')).filter(Boolean));
  } catch {
    return null;
  }
}

function themeListe() {
  try {
    const res = spawnSync('shopify', ['theme', 'list', '--store', STORE, '--json'], { encoding: 'utf8', timeout: 30000 });
    if (res.status !== 0) return null;
    return JSON.parse(res.stdout.slice(res.stdout.indexOf('[')));
  } catch {
    return null;
  }
}

/** true, wenn genau dieses Theme ein loeschbares Wegwerf-Theme ist. */
export function istWegwerfTheme(id, { themen = themeListe, geschuetzt = geschuetzteThemeIds() } = {}) {
  const nr = String(id ?? '').match(/(\d+)\s*$/)?.[1];
  if (!nr || !geschuetzt || geschuetzt.has(nr)) return false;
  const liste = typeof themen === 'function' ? themen() : themen;
  const t = Array.isArray(liste) ? liste.find((x) => String(x?.id) === nr) : null;
  return !!t && /wegwerf/i.test(String(t.name)) && /^(unpublished|development)$/i.test(String(t.role));
}

function fallbackThemeId() {
  try {
    const datei = new URL('../../domains/shopify/live-theme.json', import.meta.url);
    const id = String(JSON.parse(readFileSync(datei, 'utf8'))?.fallback?.themeId ?? '').trim();
    return /^\d+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

// --- Kleiner GraphQL-Leser: nur so viel, wie die Entscheidung braucht ---

function tokens(query) {
  const out = [];
  const re = /\s+|,|#[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|\.\.\.|[$!():=@[\]{}|&]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[_A-Za-z][_0-9A-Za-z]*/gy;
  let m;
  while (re.lastIndex < query.length) {
    const start = re.lastIndex;
    m = re.exec(query);
    if (!m) throw new Error(`unlesbar ab Zeichen ${start}`);
    const t = m[0];
    if (/^(\s+|,|#.*)$/.test(t)) continue;
    if (t.startsWith('"""')) out.push({ art: 'string', wert: t.slice(3, -3) });
    else if (t.startsWith('"')) out.push({ art: 'string', wert: JSON.parse(t) });
    else if (/^[_A-Za-z]/.test(t)) out.push({ art: 'name', wert: t });
    else if (/^-?\d/.test(t)) out.push({ art: 'zahl', wert: Number(t) });
    else out.push({ art: 'p', wert: t });
  }
  return out;
}

/** Liest einen Wert ab Position i; gibt [wert, naechste Position] zurueck. */
function wert(tk, i, variablen) {
  const t = tk[i];
  if (!t) throw new Error('Wert fehlt');
  if (t.art === 'p' && t.wert === '$') {
    const name = tk[i + 1]?.wert;
    return [variablen?.[name], i + 2];
  }
  if (t.art === 'p' && t.wert === '[') {
    const liste = [];
    i += 1;
    while (!(tk[i]?.art === 'p' && tk[i].wert === ']')) {
      const [w, n] = wert(tk, i, variablen);
      liste.push(w);
      i = n;
    }
    return [liste, i + 1];
  }
  if (t.art === 'p' && t.wert === '{') {
    const obj = {};
    i += 1;
    while (!(tk[i]?.art === 'p' && tk[i].wert === '}')) {
      const schluessel = tk[i]?.wert;
      if (tk[i]?.art !== 'name' || tk[i + 1]?.wert !== ':') throw new Error('Objektfeld erwartet');
      const [w, n] = wert(tk, i + 2, variablen);
      obj[schluessel] = w;
      i = n;
    }
    return [obj, i + 1];
  }
  if (t.art === 'string' || t.art === 'zahl') return [t.wert, i + 1];
  if (t.art === 'name') {
    // true/false/null und Enum-Werte (z. B. synchronous: true) sind keine IDs.
    const w = { true: true, false: false, null: null }[t.wert];
    return [w === undefined ? Symbol.for(t.wert) : w, i + 1];
  }
  throw new Error(`unerwartet: ${t.wert}`);
}

/** Argumente "(a: 1, b: $x)" ab der oeffnenden Klammer. */
function argumente(tk, i, variablen) {
  const args = {};
  i += 1;
  while (!(tk[i]?.art === 'p' && tk[i].wert === ')')) {
    if (tk[i]?.art !== 'name' || tk[i + 1]?.wert !== ':') throw new Error('Argument erwartet');
    const [w, n] = wert(tk, i + 2, variablen);
    args[tk[i].wert] = w;
    i = n;
  }
  return args;
}

/** Alle nicht leeren Zeichenketten und Zahlen in einem Wertebaum (= IDs). */
function ids(w) {
  if (Array.isArray(w)) return w.flatMap(ids);
  if (w && typeof w === 'object') return Object.values(w).flatMap(ids);
  if (typeof w === 'number') return [String(w)];
  if (typeof w === 'string' && w.trim()) return [w.trim()];
  return [];
}

/**
 * Findet jeden Aufruf einer beobachteten Mutation samt Argumenten. Ein
 * gleichnamiger Operationsname ("mutation productDelete($id: ID!)") ist kein
 * Aufruf und wird uebersprungen.
 */
export function aufrufe(query, variablen, namen) {
  const tk = tokens(query);
  const out = [];
  for (let i = 0; i < tk.length; i += 1) {
    const t = tk[i];
    if (t.art !== 'name' || !namen.has(t.wert)) continue;
    const davor = tk[i - 1];
    if (davor?.art === 'name' && /^(mutation|query|subscription|fragment)$/.test(davor.wert)) continue;
    if (tk[i + 1]?.wert !== '(') {
      out.push({ name: t.wert, args: {} });
      continue;
    }
    let args;
    try {
      args = argumente(tk, i + 1, variablen);
    } catch {
      args = null; // unlesbare Argumente: unten grob gezaehlt
    }
    out.push({ name: t.wert, args });
  }
  return out;
}

function grobeIdZahl(query, variablen) {
  const text = `${query}\n${JSON.stringify(variablen ?? {})}`;
  return (text.match(/gid:\/\/shopify\//g) ?? []).length;
}

/**
 * Entscheidung fuer eine Mutation. Gibt einen Grund (Text) zurueck, wenn sie
 * verweigert wird, sonst null.
 */
export function pruefe({ query, variables } = {}, { fallbackId = fallbackThemeId(), wegwerf = istWegwerfTheme, jetzt = new Date() } = {}) {
  if (typeof query !== 'string' || !query.trim()) return null;
  const variablen = variables && typeof variables === 'object' ? variables : {};

  if (fallbackId) {
    const muster = new RegExp(`(^|\\D)${fallbackId}(\\D|$)`);
    if (muster.test(query) || muster.test(JSON.stringify(variablen))) {
      return `die Mutation traegt die ID ${fallbackId} des Fallback-Themes (domains/shopify/live-theme.json, fallback). ` +
        'Dieses Theme wird nie geloescht, publiziert, umbenannt oder ueberschrieben';
    }
  }

  let gefunden;
  try {
    gefunden = aufrufe(query, variablen, new Set([...THEME_IMMER, ...Object.keys(LOESCHEN)]));
  } catch {
    // Query nicht lesbar: nur der grobe Namenstreffer zaehlt.
    const name = [...THEME_IMMER, ...Object.keys(LOESCHEN)].find((n) => new RegExp(`\\b${n}\\s*\\(`).test(query));
    if (!name) return null;
    gefunden = [{ name, args: null }];
  }

  for (const { name, args } of gefunden) {
    if (THEME_IMMER.has(name)) {
      const themeIds = args ? ids(args.id) : [];
      if (themeIds.length === 1 && wegwerf(themeIds[0])) continue;
      return `${name} loescht ein Theme unwiederbringlich und nimmt den Rueckfallpunkt eines Live-Gangs weg`;
    }
    if (istEinmalAusnahme(name, args, jetzt)) continue;
    let anzahl;
    if (args === null) anzahl = grobeIdZahl(query, variablen);
    else if (LOESCHEN[name]) anzahl = ids(args[LOESCHEN[name]]).length;
    else anzahl = ids(args).length;
    if (anzahl > 0) {
      return `${name} loescht ${anzahl === 1 ? 'eine ID' : `${anzahl} IDs`} - Loeschen braucht die ausdrueckliche ` +
        'Freigabe des Inhabers (AGENTS.md "NIEMALS ohne ausdrueckliche Freigabe"). Ausgelaufenes wird archiviert ' +
        '(productUpdate status ARCHIVED), nicht geloescht';
    }
  }
  return null;
}

async function stdinJson() {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  return JSON.parse(input || '{}');
}

// Nur als Hook ausfuehren, nicht beim Import aus den Tests.
if (process.argv[1]?.endsWith('shopify-mcp-guard.mjs')) {
  let eingabe;
  try {
    eingabe = await stdinJson();
  } catch {
    process.exit(0);
  }
  const grund = pruefe(eingabe?.tool_input ?? {});
  if (grund) {
    process.stdout.write(`${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          `Blockiert durch .claude/hooks/shopify-mcp-guard.mjs: ${grund}. ` +
          'Nicht umgehen (auch nicht per curl oder shopify-CLI) - ist das wirklich freigegeben, ' +
          'erledigt es der Nutzer im Shopify-Admin oder hebt die Regel in der Hook-Datei auf.',
      },
    })}\n`);
  }
}
