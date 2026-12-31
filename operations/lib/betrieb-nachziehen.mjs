/**
 * Bausteine fuer das automatische Nachziehen des Dienst-Checkouts (~/tp-dashboard).
 * Der Ablauf selbst steht in operations/scripts/betrieb-nachziehen.mjs; hier liegt,
 * was sich ohne git und launchd pruefen laesst: Ruhe von Codex und Oberflaeche,
 * welche Dienste neu starten muessen, und der Zustand fuer den Systemzustand.
 */
import fs from 'node:fs';
import path from 'node:path';

export const ZUSTAND_DATEI = 'betrieb-nachziehen.json';
export const VERLAUF_MAX = 30;

/** Dateien im Privatordner, die nicht von Klicks im Dashboard stammen. */
const KEINE_EINGABE = [/\.log$/, /^aktualisierung(-vorher)?\.json$/, /^betrieb-nachziehen\.(json|lock)$/, /^\./];

/**
 * Ist es im Dashboard gerade ruhig? Jede Schreibaktion der Oberflaeche landet als Datei
 * direkt im Privatordner (Packhaken, Auftragsstatus, Protokoll). Unterordner schreibt der
 * Sync-Dienst; sie zaehlen nicht, sonst kaeme nie eine ruhige Minute.
 */
export function privatRuhe(dir, { jetzt = new Date(), sekunden = 120 } = {}) {
  let juengste = null;
  let eintraege = [];
  try { eintraege = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (e) { if (e.code === 'ENOENT') return { ruhig: true, datei: null, alterSekunden: null }; throw e; }
  for (const e of eintraege) {
    if (!e.isFile() || KEINE_EINGABE.some(r => r.test(e.name))) continue;
    let mtime;
    try { mtime = fs.statSync(path.join(dir, e.name)).mtimeMs; } catch { continue; }
    if (!juengste || mtime > juengste.mtime) juengste = { datei: e.name, mtime };
  }
  if (!juengste) return { ruhig: true, datei: null, alterSekunden: null };
  const alterSekunden = Math.max(0, Math.round((jetzt.getTime() - juengste.mtime) / 1000));
  return { ruhig: alterSekunden >= sekunden, datei: juengste.datei, alterSekunden };
}

/** Einfacher Leser fuer die wenigen Schluessel einer Codex-automation.toml. */
export function automationLesen(text) {
  const wert = schluessel => {
    const m = text.match(new RegExp(`^${schluessel}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'm'));
    return m ? m[1].replace(/\\(.)/g, '$1') : null;
  };
  return { status: wert('status'), thread: wert('target_thread_id'), prompt: wert('prompt') || '' };
}

/**
 * Letzter Laufmarker im Ende eines Codex-Protokolls: 'gestartet', 'fertig' oder null.
 * Zeilenweise als JSON gelesen: derselbe Text in einer Werkzeugausgabe zaehlt nicht.
 */
export function letzterLaufmarker(text) {
  const zeilen = text.split('\n');
  for (let i = zeilen.length - 1; i >= 0; i--) {
    if (!zeilen[i].includes('task_')) continue;
    let ereignis;
    try { ereignis = JSON.parse(zeilen[i]); } catch { continue; } // erste Zeile des Endes ist oft abgeschnitten
    const typ = ereignis?.payload?.type;
    if (typ === 'task_started') return 'gestartet';
    if (typ === 'task_complete') return 'fertig';
  }
  return null;
}

function protokollEnde(datei, bytes = 512 * 1024) {
  const groesse = fs.statSync(datei).size;
  const fd = fs.openSync(datei, 'r');
  try {
    const laenge = Math.min(groesse, bytes);
    const puffer = Buffer.alloc(laenge);
    fs.readSync(fd, puffer, 0, laenge, groesse - laenge);
    return puffer.toString('utf8');
  } finally { fs.closeSync(fd); }
}

function protokollFinden(sessionsDir, thread) {
  // Aufbau ~/.codex/sessions/JJJJ/MM/TT/rollout-<zeit>-<thread>.jsonl
  const tiefe = (dir, rest) => {
    let liste;
    try { liste = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
    for (const e of liste) {
      const p = path.join(dir, e.name);
      if (rest === 0) { if (e.isFile() && e.name.includes(thread) && e.name.endsWith('.jsonl')) return p; }
      else if (e.isDirectory()) { const f = tiefe(p, rest - 1); if (f) return f; }
    }
    return null;
  };
  return tiefe(sessionsDir, 3);
}

/**
 * Arbeitet gerade eine Codex-Automation in diesem Checkout? Codex bestellt alle 15 Minuten
 * neue Muster aus ~/tp-dashboard. Ein Lauf beginnt im Protokoll mit task_started und endet
 * mit task_complete. Ein Lauf, der seit 30 Minuten nichts mehr schreibt, gilt als
 * abgebrochen - sonst blockierte ein einziger Absturz jede Aktualisierung.
 */
export function codexArbeitet({ automationsDir, sessionsDir, checkout, jetzt = new Date(), stilleMinuten = 30 } = {}) {
  let ordner;
  try { ordner = fs.readdirSync(automationsDir, { withFileTypes: true }); }
  catch (e) { if (e.code === 'ENOENT') return { arbeitet: false, grund: 'keine Codex-Automationen' }; throw e; }
  const name = path.basename(checkout || '');
  for (const e of ordner) {
    if (!e.isDirectory()) continue;
    let a;
    try { a = automationLesen(fs.readFileSync(path.join(automationsDir, e.name, 'automation.toml'), 'utf8')); } catch { continue; }
    if (a.status !== 'ACTIVE' || !a.thread || (name && !a.prompt.includes(name))) continue;
    const datei = protokollFinden(sessionsDir, a.thread);
    if (!datei) continue;
    const alterMin = (jetzt.getTime() - fs.statSync(datei).mtimeMs) / 60000;
    if (alterMin >= stilleMinuten) continue;
    const marker = letzterLaufmarker(protokollEnde(datei));
    // Ohne Marker im Ende (sehr langer Lauf): frisch geschrieben heisst laeuft noch.
    if (marker === 'gestartet' || (marker === null && alterMin < 5)) return { arbeitet: true, grund: `Codex-Automation ${e.name} laeuft` };
  }
  return { arbeitet: false, grund: null };
}

/**
 * Theme-Ordner, Agentenregeln und Lehren liest das Dashboard nicht; alles andere kann es
 * betreffen. Ein unnoetiger Neustart kostet ein paar Sekunden, ein fehlender alten Code.
 */
const NUR_THEME = /^(?:(?:sections|blocks|snippets|templates|assets|config|locales|layout|\.claude|\.github|docs\/lessons|docs\/audits)\/|[^/]+\.md$)/;

/**
 * Welche dauerhaft laufenden Dienste muessen nach diesen Aenderungen neu starten?
 * Zeitgesteuerte Dienste (Nachfassen, Shopwache, Sicherung …) laden ihren Code bei
 * jedem Lauf neu und brauchen keinen Neustart.
 */
/**
 * PR-Serien buendeln: jeder Merge startete den Dienst einzeln neu (29.10.: vier Neustarts in
 * 90 Minuten, je bis 4 Minuten "nicht erreichbar"). Gewartet wird, bis main eine Weile ruhig
 * ist, aber nie laenger als die Obergrenze seit dem aeltesten neuen Commit.
 */
export const BUENDELN = Object.freeze({ ruheMinuten: 15, hoechstensMinuten: 30 });
export function nachziehenBuendeln({ neuesterMs, aeltesterMs, jetztMs, ruheMinuten = BUENDELN.ruheMinuten, hoechstensMinuten = BUENDELN.hoechstensMinuten }) {
  if (jetztMs - aeltesterMs >= hoechstensMinuten * 60000) return { warten: false };
  const ruhig = Math.max(0, Math.floor((jetztMs - neuesterMs) / 60000));
  if (ruhig >= ruheMinuten) return { warten: false };
  return { warten: true, grund: `bündelt Neustarts: letzter Merge vor ${ruhig} min, wartet auf ${ruheMinuten} min Ruhe` };
}

/**
 * Einmalige Nachpruefung nach roter Probe (Standard aus, Schalter TP_NACHZIEHEN_NEU_PRUEFEN=1 neben
 * TP_NACHZIEHEN_DIENST): ein einzelner zeitabhaengiger Test sperrte am 18.12.2026 einen gesunden Stand
 * 5 h 41 min, weil kein neuer Commit kam. Je main-Stand genau eine Wiederholung, fruehestens nach
 * `minuten`; bei hoher Rechnerlast einmal um dieselbe Zeit verschoben, danach entfaellt sie.
 */
export const NEU_PRUEFEN = Object.freeze({ minuten: 20 });
export const neuPruefenAus = env => (env.TP_NACHZIEHEN_DIENST === '1' && env.TP_NACHZIEHEN_NEU_PRUEFEN === '1' ? NEU_PRUEFEN : null);

/** Was mit einem gesperrten Stand zu tun ist: 'nein' | 'pruefen' | 'verschieben' | 'entfaellt'. */
export async function nachpruefung(gesperrt, { jetztMs, lastRuhig }) {
  const ab = Date.parse(gesperrt?.nachpruefenAb || '');
  if (!Number.isFinite(ab) || jetztMs < ab) return 'nein';
  if (await lastRuhig()) return 'pruefen';
  return gesperrt.verschoben ? 'entfaellt' : 'verschieben';
}

export function neustartNoetig(geaendert = []) {
  const abhaengigkeiten = geaendert.some(d => d === 'package.json' || d === 'package-lock.json');
  const dienste = new Set();
  if (abhaengigkeiten || geaendert.some(d => !NUR_THEME.test(d))) dienste.add('dashboard');
  if (abhaengigkeiten || geaendert.some(d => d.startsWith('operations/'))) dienste.add('sync');
  if (abhaengigkeiten || geaendert.some(d => d.startsWith('social/'))) dienste.add('social');
  // Der Telegram-Abholer laeuft seit 08.12.2026 dauerhaft (Long Polling, KeepAlive) und laedt seinen Code nur beim
  // Start: ohne Neustart blieben neue Sekretaer-Funktionen bis zum naechsten Handgriff wirkungslos.
  if (abhaengigkeiten || geaendert.some(d => d.startsWith('operations/'))) dienste.add('telegram');
  // Der WhatsApp-Dolmetscher ist ebenfalls ein Dauerprozess: bis 22.12.2026 fehlte er hier und lief sechs Tage mit altem Code.
  if (abhaengigkeiten || geaendert.some(d => d.startsWith('operations/'))) dienste.add('dolmetscher');
  return [...dienste];
}

/**
 * Neue Bibliotheken kommen fertig aus der Probe und werden im Dienst-Checkout nur umbenannt.
 * npm ci dort loescht node_modules zuerst: gemessen am 26.10.2026 fehlte puppeteer bis zu
 * 0,3 s (6 von 23 frischen Importen scheiterten, social laedt es erst beim Rendern), und
 * ohne erreichbare Paketquelle blieb der Ordner leer - der Rueckweg brauchte dann wieder npm ci.
 * Beide Ordner liegen im Checkout selbst, damit das Umbenennen auf demselben Laufwerk bleibt.
 */
export const MODULE_NEU = '.nachziehen-module-neu';
export const MODULE_VORHER = '.nachziehen-module-vorher';
// HEAD vor dem Tausch: so erkennt der naechste Lauf, ob nach einem Abbruch noch vorgespult wurde.
export const MODULE_HEAD = '.nachziehen-module-head';

/**
 * Tauscht node_modules gegen die getesteten Bibliotheken; liefert den Weg zurueck.
 * `head` ist der Commit vor dem Vorspulen; `umbenennen` nur fuer Tests.
 */
export function moduleTauschen(repo, { head, umbenennen = fs.renameSync } = {}) {
  const live = path.join(repo, 'node_modules'), neu = path.join(repo, MODULE_NEU), vorher = path.join(repo, MODULE_VORHER);
  const marke = path.join(repo, MODULE_HEAD);
  if (!fs.existsSync(neu)) throw new Error('getestete Bibliotheken aus der Probe fehlen');
  fs.rmSync(vorher, { recursive: true, force: true });
  if (head) fs.writeFileSync(marke, head);
  const hatte = fs.existsSync(live);
  if (hatte) umbenennen(live, vorher);
  try { umbenennen(neu, live); }
  catch (e) { if (hatte) umbenennen(vorher, live); fs.rmSync(marke, { force: true }); throw e; }
  return {
    zurueck() {
      umbenennen(live, neu);
      if (hatte) umbenennen(vorher, live);
      fs.rmSync(neu, { recursive: true, force: true });
      fs.rmSync(marke, { force: true });
    },
    aufraeumen() {
      fs.rmSync(vorher, { recursive: true, force: true });
      fs.rmSync(marke, { force: true });
    },
  };
}

/**
 * Reste eines abgebrochenen Laufs. Fehlt node_modules mitten im Tausch, kommt der alte Stand
 * sofort zurueck. Wurde getauscht, aber nicht vorgespult (HEAD steht noch auf der Marke), erst
 * wenn `darfTauschen()` Ruhe meldet - sonst bleibt alles liegen und das Ergebnis ist 'wartet'.
 */
export function moduleReste(repo, { head, darfTauschen = () => true } = {}) {
  const live = path.join(repo, 'node_modules'), neu = path.join(repo, MODULE_NEU), vorher = path.join(repo, MODULE_VORHER);
  const marke = path.join(repo, MODULE_HEAD);
  if (fs.existsSync(vorher)) {
    let vorHead = null;
    try { vorHead = fs.readFileSync(marke, 'utf8').trim(); } catch {}
    if (!fs.existsSync(live)) fs.renameSync(vorher, live);
    else if (head && vorHead === head) {
      if (!darfTauschen()) return 'wartet';
      fs.rmSync(neu, { recursive: true, force: true });
      fs.renameSync(live, neu);
      fs.renameSync(vorher, live);
    }
  }
  for (const d of [MODULE_NEU, MODULE_VORHER, MODULE_HEAD]) fs.rmSync(path.join(repo, d), { recursive: true, force: true });
  return null;
}

/** Testsuiten, die vor dem Uebernehmen in der Probekopie laufen. */
export function probeTests(geaendert = []) {
  const suiten = ['dashboard:test'];
  const abhaengigkeiten = geaendert.some(d => d === 'package.json' || d === 'package-lock.json');
  if (abhaengigkeiten || geaendert.some(d => d.startsWith('operations/'))) suiten.push('operations:test');
  if (abhaengigkeiten || geaendert.some(d => d.startsWith('social/'))) suiten.push('social:test');
  return suiten;
}

/** PR-Zeilen aus `git log --merges --first-parent --format=%s%x09%b`. */
export function prZeilen(log = '') {
  return log.split('\n').map(z => {
    const [kopf, ...rest] = z.split('\t');
    const nr = kopf.match(/^Merge pull request #(\d+)/)?.[1];
    const titel = rest.join(' ').trim();
    return nr ? `#${nr} ${titel}`.trim() : null;
  }).filter(Boolean);
}

export function zustandLesen(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, ZUSTAND_DATEI), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { version: 1, verlauf: [] }; throw e; }
}

export function zustandSchreiben(dir, zustand) {
  const ziel = path.join(dir, ZUSTAND_DATEI);
  const tmp = `${ziel}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(zustand, null, 2)}\n`);
  fs.renameSync(tmp, ziel);
}

/** Neuer Zustand nach einem Lauf; der Verlauf haelt nur Wechsel, keine Leerlaeufe. */
export function zustandNach(alt = {}, ergebnis, jetzt = new Date()) {
  const wann = jetzt.toISOString();
  const z = { version: 1, ...alt, zuletztGeprueft: wann };
  z.betrieb = ergebnis.betrieb ?? alt.betrieb ?? null;
  z.main = ergebnis.main ?? alt.main ?? null;
  z.rueckstand = ergebnis.rueckstand ?? alt.rueckstand ?? null;
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  const merke = was => { z.verlauf = [...verlauf, { wann, was, ...(ergebnis.prs?.length ? { prs: ergebnis.prs } : {}) }].slice(-VERLAUF_MAX); };
  if (ergebnis.stand === 'aktuell') {
    z.stand = 'aktuell'; z.grund = null; z.art = null; z.wartetSeit = null; z.gesperrt = null;
    if (ergebnis.nachgezogen) { z.zuletztNachgezogen = wann; merke(`nachgezogen ${ergebnis.von} → ${ergebnis.nach}`); }
  } else if (ergebnis.stand === 'wartet') {
    z.stand = 'wartet'; z.grund = ergebnis.grund; z.art = null;
    z.wartetSeit = alt.stand === 'wartet' && alt.wartetSeit ? alt.wartetSeit : wann;
    // Die Nachpruefung war gruen und wartet nur noch auf Ruhe: sonst bliebe der Stand fuer immer gesperrt.
    if (ergebnis.entsperren) z.gesperrt = null;
  } else {
    z.stand = 'haengt'; z.grund = ergebnis.grund; z.art = ergebnis.art || 'fehler'; z.wartetSeit = null;
    // Gesperrt wird nur ein main-Stand, der selbst scheitert (Konflikt, Tests, Neustart);
    // eine schmutzige Arbeitskopie wird bei jedem Lauf neu geprueft.
    z.gesperrt = ergebnis.sperren && ergebnis.main ? { main: ergebnis.main, grund: ergebnis.grund, ...(ergebnis.nachpruefenAb ? { nachpruefenAb: ergebnis.nachpruefenAb } : {}) } : null;
    if (alt.stand !== 'haengt' || alt.grund !== ergebnis.grund) merke(`haengt: ${ergebnis.grund}`);
  }
  if (ergebnis.getestet !== undefined) z.getestet = ergebnis.getestet;
  return z;
}

/**
 * Stand fuer den Systemzustand (operations/lib/betriebszustand.mjs): 'ok', 'wartet',
 * 'fehler' (haengt), 'alt' (laeuft nicht mehr) oder 'unbekannt' (nie gelaufen).
 */
export function nachziehStand(dir, { jetzt = new Date(), maxStunden = 2, warteMinuten = 60 } = {}) {
  let z;
  try { z = JSON.parse(fs.readFileSync(path.join(dir, ZUSTAND_DATEI), 'utf8')); }
  catch (e) { return { status: e.code === 'ENOENT' ? 'unbekannt' : 'fehler', grund: e.code === 'ENOENT' ? null : 'Stand nicht lesbar' }; }
  const geprueft = Date.parse(z.zuletztGeprueft || '');
  const basis = { zuletztGeprueft: z.zuletztGeprueft || null, zuletztNachgezogen: z.zuletztNachgezogen || null, rueckstand: z.rueckstand ?? null };
  if (!Number.isFinite(geprueft)) return { status: 'unbekannt', grund: null, ...basis };
  // `art` fuer die Oberflaeche (Klartext), `grund` mit Dateien und Fehlertext nur fuer --status.
  if (z.stand === 'haengt') return { status: 'fehler', art: z.art || 'fehler', grund: z.grund || 'unbekannt', ...basis };
  if (jetzt.getTime() - geprueft > maxStunden * 3600000) return { status: 'alt', grund: null, ...basis };
  if (z.stand === 'wartet' && jetzt.getTime() - Date.parse(z.wartetSeit || z.zuletztGeprueft) > warteMinuten * 60000) {
    return { status: 'wartet', grund: z.grund || null, wartetSeit: z.wartetSeit || null, ...basis };
  }
  return { status: 'ok', grund: null, ...basis };
}

/**
 * Diagnose fuer `--status`, nur aus dem gespeicherten Zustand gelesen: ist der main-Stand gesperrt, warum,
 * und was ist der naechste zulaessige Schritt? Entscheidet nichts, startet nichts. Ob main inzwischen
 * weitergezogen ist, weiss sie nicht (kein git fetch): sie gilt fuer den zuletzt gesehenen Stand.
 * `sperre` ist null, wenn nichts gesperrt ist; eine Sperre fuer einen aelteren main-Stand zaehlt nicht.
 */
export function nachziehDiagnose(z = {}, { jetzt = new Date(), zeit = d => d.toISOString() } = {}) {
  if (!z.stand) return { sperre: null, schritt: 'noch kein Lauf gespeichert' };
  // Auch bei „wartet“ kann der Stand gesperrt sein (z. B. Rueckweg eines Bibliothekstauschs): die Sperre geht vor.
  const g = z.stand !== 'aktuell' && z.gesperrt?.main && z.gesperrt.main === z.main ? z.gesperrt : null;
  if (g) {
    const commit = 'ein neuer Commit auf main; ein Lauf von Hand hebt die Sperre nicht auf';
    const ab = Date.parse(g.nachpruefenAb || '');
    let schritt = commit;
    if (Number.isFinite(ab)) {
      const wann = `${jetzt.getTime() < ab ? 'frühestens' : 'fällig seit'} ${zeit(new Date(ab))}`;
      const last = g.verschoben ? 'wegen Rechnerlast schon einmal verschoben, bei erneut hoher Last entfällt sie' : 'bei hoher Rechnerlast wird sie einmal verschoben';
      schritt = `eine einmalige Nachprüfung durch den Dienst, ${wann} (${last}; nur bei eingeschaltetem Schalter und sauberem Dienst-Ordner), sonst ${commit}`;
    } else if (z.nachgeprueft === g.main) {
      schritt = `${commit} (die einmalige Nachprüfung ist verbraucht${g.verschoben ? ', wegen Rechnerlast entfallen oder abgebrochen' : ''})`;
    }
    return { sperre: `main ${g.main} – ${g.grund}`, schritt };
  }
  if (z.stand === 'aktuell') return { sperre: null, schritt: 'nichts zu tun' };
  if (z.stand === 'haengt' && ['arbeitskopie', 'zweig'].includes(z.art)) return { sperre: null, schritt: 'Dienst-Ordner von Hand in Ordnung bringen, der nächste Lauf prüft dann von selbst' };
  return { sperre: null, schritt: `der nächste Lauf versucht es von selbst${z.getestet?.ok ? ' (Prüfung war schon grün)' : ''}` };
}
