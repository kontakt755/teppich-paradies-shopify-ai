/**
 * Uebersicht aller Automationen (Audit Nr. 17, 2026-12-03): drei Welten ohne gemeinsame Sicht.
 *   1. launchd-Dienste net.teppich-paradies.* und de.teppichparadies.* (Plist, `launchctl list`, Statusdateien der Routinen)
 *   2. geplante Claude-App-Aufgaben unter ~/.claude/scheduled-tasks/<id>/SKILL.md (Zeitplan steht
 *      NICHT dort, nur Name und Beschreibung im Kopf)
 *   3. Cloud-Aufgaben: von hier nicht lesbar.
 * Rein lesend. Letzter Erfolg und Stoerung kommen aus derselben Quelle wie die Stand-Datei und der
 * Sekretaer-Bericht (`routinenStand` mit `STATUS_DATEIEN` aus routinen.mjs), nicht aus einer eigenen Lesung.
 * Alle Zugriffe nach aussen (plutil, launchctl, Ordner) sind ueber `deps` austauschbar; die Tests
 * greifen nie auf echte Dienste zu.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { berlinZeit, routinenStand, STATUS_DATEIEN, LAUNCH_AGENTS_DIR, privatDir } from './routinen.mjs';
import { zeitText } from './stand-datei.mjs';
import { VORPRUEFUNGEN, liesMerkzettel } from './ki-vorpruefung.mjs';

export const PREFIX = 'net.teppich-paradies.';
/** Aeltere Dienste ausserhalb des Repositorys (Bildpruefung): eigener Praefix, fiel bis 02.01.2027 unbemerkt aus (#3752). */
export const PREFIX_EXTERN = 'de.teppichparadies.';
const istEigener = label => label.startsWith(PREFIX) || label.startsWith(PREFIX_EXTERN);
const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WOCHE_MIN = 7 * 24 * 60;
/** "Ohne Erfolg seit mehr als so vielen Takten" gilt als auffaellig. */
export const TAKTE_OHNE_ERFOLG = 2;

const zwei = n => String(n).padStart(2, '0');

// --- 1. launchd ---------------------------------------------------------------------

/** `launchctl list`: Zeilen "PID<TAB>Status<TAB>Label" -> Map Label -> { pid, exit }. Kopfzeile und Fremde werden ignoriert. */
export function parseLaunchctl(text) {
  const karte = new Map();
  for (const z of String(text || '').split('\n')) {
    const m = /^(-|\d+)\s+(-?\d+)\s+(\S+)$/.exec(z.trim());
    if (m) karte.set(m[3], { pid: m[1] === '-' ? null : Number(m[1]), exit: Number(m[2]) });
  }
  return karte;
}

const alsListe = x => (x == null ? [] : Array.isArray(x) ? x : [x]);

/**
 * Takt aus der geparsten Plist (JSON von `plutil -convert json`).
 * @returns {{ art: 'intervall'|'kalender'|'dauerhaft'|'start'|'sonst', text: string, lueckeMin: number|null }}
 *   `lueckeMin`: laengster Abstand zwischen zwei Laeufen in Minuten (null = keine feste Taktung, nicht auf Ausfall pruefbar).
 *   Bei Kalendereintraegen die laengste Luecke der Woche (Nacht, freier Tag) - so meldet "2 Takte" nicht zu frueh.
 */
export function taktAusPlist(plist = {}) {
  const intervall = Number(plist.StartInterval);
  if (Number.isFinite(intervall) && intervall > 0) {
    const min = intervall / 60;
    const text = min === 60 ? 'stündlich' : min < 60 ? `alle ${Math.round(min * 10) / 10} Min` : `alle ${Math.round((min / 60) * 10) / 10} Std`;
    return { art: 'intervall', text, lueckeMin: min };
  }
  const eintraege = alsListe(plist.StartCalendarInterval).filter(e => e && typeof e === 'object');
  if (eintraege.length) {
    // Monatlich (Day/Month): launchd-Kalender mit Monatstag; Luecke grob ein Monat, mehr braucht die Ausfallpruefung nicht.
    if (eintraege.some(e => e.Day != null || e.Month != null)) {
      const tage = [...new Set(eintraege.map(e => e.Day).filter(d => d != null))].join('., ');
      const e0 = eintraege[0];
      return { art: 'kalender', text: `monatlich${tage ? ` am ${tage}.` : ''}${e0.Hour != null ? ` ${zwei(e0.Hour)}:${zwei(e0.Minute ?? 0)}` : ''}`, lueckeMin: 31 * 1440 };
    }
    const plaetze = new Set();
    for (const e of eintraege) {
      const tage = e.Weekday == null ? [0, 1, 2, 3, 4, 5, 6] : [Number(e.Weekday) % 7];
      const stunden = e.Hour == null ? [...Array(24).keys()] : [Number(e.Hour)];
      const minuten = e.Minute == null ? [...Array(60).keys()] : [Number(e.Minute)];
      for (const t of tage) for (const h of stunden) for (const m of minuten) plaetze.add(t * 1440 + h * 60 + m);
    }
    const sortiert = [...plaetze].sort((a, b) => a - b);
    let luecke = sortiert.length === 1 ? WOCHE_MIN : 0;
    for (let i = 0; i < sortiert.length && sortiert.length > 1; i += 1) {
      const naechster = i + 1 < sortiert.length ? sortiert[i + 1] : sortiert[0] + WOCHE_MIN;
      luecke = Math.max(luecke, naechster - sortiert[i]);
    }
    const alleTaeglich = eintraege.every(e => e.Weekday == null);
    const teile = [...new Set(eintraege.map(e => {
      const tag = e.Weekday == null ? '' : `${WOCHENTAGE[Number(e.Weekday) % 7]} `;
      if (e.Hour != null) return `${tag}${zwei(e.Hour)}:${zwei(e.Minute ?? 0)}`;
      return e.Minute != null ? `${tag}stündlich :${zwei(e.Minute)}` : `${tag}jede Minute`;
    }))];
    const text = teile.length > 3 ? `${teile.slice(0, 2).join(', ')} … (${teile.length} Zeiten)` : `${alleTaeglich && teile.length === 1 && /^\d/.test(teile[0]) ? 'täglich ' : ''}${teile.join(', ')}`;
    return { art: 'kalender', text, lueckeMin: luecke };
  }
  if (plist.KeepAlive) return { art: 'dauerhaft', text: 'dauerhaft (KeepAlive)', lueckeMin: null };
  if (plist.RunAtLoad) return { art: 'start', text: 'nur beim Laden', lueckeMin: null };
  return { art: 'sonst', text: 'ohne Zeitplan', lueckeMin: null };
}

/** Statusdateien je launchd-Label: dieselben Zeilen wie Stand-Datei und Sekretaer (`routinenStand`), nach Label gebuendelt. */
export function statusJeLabel(zeilen, defs = STATUS_DATEIEN) {
  const labelVon = new Map(defs.map(d => [d.id, d.label]));
  const fensterVon = new Map(defs.map(d => [d.id, d.fenster != null]));
  const stummVon = new Map(defs.map(d => [d.id, Number(d.stummNachMin) || 0]));
  const karte = new Map();
  for (const z of zeilen) {
    const label = labelVon.get(z.id);
    if (!label) continue;
    const alt = karte.get(label) || { ok: true, stumm: false, fenster: false, letzterErfolg: null, stummNachMin: 0, titel: [] };
    alt.ok = alt.ok && z.ok !== false;
    alt.stumm = alt.stumm || Boolean(z.stumm);
    alt.fenster = alt.fenster || fensterVon.get(z.id) === true;
    // Groesste Frist der Statusdateien dieses Dienstes: ein Mitlaeufer (z. B. wochentlicher Bericht im
    // stuendlichen Dienst) schreibt seltener, als der Dienst laeuft.
    alt.stummNachMin = Math.max(alt.stummNachMin, stummVon.get(z.id) || 0);
    if (z.letzterErfolg && (!alt.letzterErfolg || z.letzterErfolg > alt.letzterErfolg)) alt.letzterErfolg = z.letzterErfolg;
    alt.titel.push(z.titel);
    karte.set(label, alt);
  }
  return karte;
}

function dauerText(ms) {
  const std = ms / 3_600_000;
  return std < 48 ? `${Math.max(1, Math.round(std))} Std.` : `${Math.round(std / 24)} Tagen`;
}

/**
 * Eine Zeile je Dienst plus die Gruende, warum er auffaellt.
 * @param {{ label: string, plist: object|null }[]} dienste  Plists (null = nur geladen, ohne Plist-Datei)
 * @param {Map<string,{pid,exit}>} geladen  aus parseLaunchctl
 * @param {Map<string,object>} status  aus statusJeLabel
 */
export function baueDienste(dienste, geladen, status, jetzt = new Date(), { launchctlFehler = false } = {}) {
  return dienste.map(({ label, plist }) => {
    const name = [PREFIX, PREFIX_EXTERN].reduce((n, p) => (n.startsWith(p) ? n.slice(p.length) : n), label);
    const takt = plist ? taktAusPlist(plist) : { art: 'sonst', text: 'ohne Plist', lueckeMin: null };
    const l = geladen.get(label) || null;
    const s = status.get(label) || null;
    const gruende = [];
    // Ohne lesbares `launchctl list` ist "nicht geladen" keine Aussage - dann steht der Quellenfehler einmal oben.
    if (!l) { if (!launchctlFehler) gruende.push('nicht geladen'); }
    else if (l.exit !== 0 && l.pid == null) gruende.push(`Exit ${l.exit}`);
    if (s) {
      const alterMs = s.letzterErfolg ? jetzt.getTime() - Date.parse(s.letzterErfolg) : null;
      if (s.ok === false) gruende.push('Status gestört');
      else if (s.stumm) gruende.push('Status stumm');
      // Dienste mit Zeitfenster (z. B. Mo-Sa 7-19 Uhr) laufen laut Plist auch ausserhalb; dort entscheidet nur `stumm`.
      // Schreibt die Statusdatei seltener als der Takt (Frist `stummNachMin` laenger), zaehlt die Frist, nicht der Takt -
      // sonst meldet z. B. der stuendliche Dienst sammeldatei mit seinem woechentlichen GLS-Abgleich Fehlalarm.
      else if (!s.fenster && alterMs != null && takt.lueckeMin
        && alterMs > Math.max(TAKTE_OHNE_ERFOLG * takt.lueckeMin, Number(s.stummNachMin) || 0) * 60_000) {
        gruende.push(`kein Erfolg seit ${dauerText(alterMs)}`);
      }
    }
    return {
      name, label, takt: takt.text, taktMin: takt.lueckeMin,
      laeuft: Boolean(l && l.pid != null),
      geladen: Boolean(l),
      exit: l ? l.exit : null,
      statusQuelle: Boolean(s),
      letzterErfolg: s?.letzterErfolg ? zeitText(s.letzterErfolg) : null,
      gruende,
    };
  });
}

/** Plists und `launchctl list` echt lesen (nur lesend). Eine unlesbare Plist wird als Dienst ohne Takt gefuehrt. */
export function leseDienste({ agentsDir = LAUNCH_AGENTS_DIR, plutil, launchctl } = {}) {
  const lies = plutil || (datei => JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', datei], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })));
  const liste = launchctl || (() => execFileSync('launchctl', ['list'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  let dateien = [];
  try { dateien = fs.readdirSync(agentsDir); } catch { dateien = []; }
  const dienste = [];
  // Genau `<label>.plist`: Sicherungskopien (`.plist.sicherung-...`) zaehlen nicht.
  for (const d of dateien.filter(n => istEigener(n) && n.endsWith('.plist')).sort()) {
    let plist = null;
    try { plist = lies(path.join(agentsDir, d)); } catch { plist = null; }
    dienste.push({ label: d.slice(0, -'.plist'.length), plist });
  }
  let geladen = new Map();
  let launchctlFehler = false;
  try { geladen = parseLaunchctl(liste()); } catch { geladen = new Map(); launchctlFehler = true; }
  for (const label of [...geladen.keys()].filter(l => istEigener(l) && !dienste.some(x => x.label === l)).sort()) dienste.push({ label, plist: null });
  return { dienste, geladen, launchctlFehler };
}

// --- 2. geplante App-Aufgaben -------------------------------------------------------------

const DATUM = /(20\d\d)-(\d\d)-(\d\d)/;

/** Erstes gueltiges Datum im Namen ("black-week-rueckbau-2026-12-01") oder null; "…-2027" allein zaehlt nicht. */
export function datumImNamen(name) {
  const m = DATUM.exec(name);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? m[0] : null;
}

/** `name` und `description` aus dem Kopf (--- ... ---) einer SKILL.md; fehlt etwas, bleibt es leer. */
export function kopfAus(text) {
  const kopf = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ''));
  const feld = n => {
    const m = new RegExp(`^${n}:[ \\t]*(.*)$`, 'm').exec(kopf?.[1] || '');
    return (m?.[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2');
  };
  return { name: feld('name'), beschreibung: feld('description') };
}

export const kuerze = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Geplante App-Aufgaben lesen. Einmalig mit Datum im Namen und Datum vor heute = Archivkandidat (heute noch nicht). */
export function leseAufgaben(ordner, jetzt = new Date()) {
  const heute = berlinZeit(jetzt).datum;
  let eintraege = [];
  try { eintraege = fs.readdirSync(ordner, { withFileTypes: true }); } catch { return []; }
  const aufgaben = [];
  for (const e of eintraege.filter(x => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    let text = '';
    try { text = fs.readFileSync(path.join(ordner, e.name, 'SKILL.md'), 'utf8'); } catch { /* Ordner ohne SKILL.md bleibt sichtbar, ohne Beschreibung */ }
    const datum = datumImNamen(e.name);
    aufgaben.push({
      id: e.name, beschreibung: kopfAus(text).beschreibung, datum,
      archivkandidat: Boolean(datum && datum < heute),
    });
  }
  return aufgaben;
}

// --- 3. Vorpruefungen ohne KI (Audit Nr. 18) ------------------------------------------------------

/**
 * Vorpruefungen, die als erster Schritt einer geplanten App-Aufgabe laufen: `VORPRUEFUNGEN` aus
 * ki-vorpruefung.mjs (Merkzettel unter routinen/vorpruefung/) plus der Chat-Waechter (eigener Merkzettel
 * chat-waechter/stand.json). `gespart` zaehlt die Laeufe, die mit einer Zeile endeten. Eine Vorpruefung ohne
 * Merkzettel ist noch nicht eingerichtet (die Aufgabe ruft sie nicht auf); das ist kein Fehler.
 */
export function leseVorpruefungen(privat, jetzt = new Date()) {
  const zeilen = VORPRUEFUNGEN.map(v => {
    const z = liesMerkzettel(privat, v.id);
    const da = Boolean(z.letztePruefung) || z.unlesbar === true;
    return {
      id: v.id, titel: v.titel, aufgabe: v.aufgabe, takt: v.takt, eingerichtet: da,
      letztePruefung: z.letztePruefung ? zeitText(z.letztePruefung) : null,
      ergebnis: z.letztesErgebnis || null, grund: z.grund ? kuerze(String(z.grund), 90) : (z.unlesbar ? 'Merkzettel unlesbar' : null),
      gestartet: z.gestartet ?? 0, gespart: z.gespart ?? 0,
      fehler: z.unlesbar === true || z.fehler === true,
    };
  });
  try {
    const stand = JSON.parse(fs.readFileSync(path.join(privat, 'chat-waechter', 'stand.json'), 'utf8'));
    const vp = stand.vorpruefung;
    if (vp && vp.letzteVorpruefung) {
      zeilen.push({
        id: 'chat-waechter', titel: 'Chat-Wächter', aufgabe: 'chat-waechter', takt: 'stündlich Mo–Sa', eingerichtet: true,
        letztePruefung: zeitText(vp.letzteVorpruefung),
        ergebnis: vp.letzterStart && vp.letzterStart === vp.letzteVorpruefung ? 'START' : 'NICHTS',
        grund: vp.grund ? kuerze(String(vp.grund), 90) : null, gestartet: null, gespart: vp.gespart ?? 0,
        fehler: /^Vorpruefung nicht moeglich/.test(String(vp.grund || '')),
      });
    }
  } catch { /* kein Merkzettel des Chat-Waechters: nicht aufgefuehrt */ }
  return zeilen;
}

// --- Zusammenbau und Ausgabe -------------------------------------------------------------------

export function auffaellig(dienste, aufgaben, vorpruefungen = []) {
  const dienstTeile = dienste.filter(d => d.gruende.length).map(d => `${d.name} (${d.gruende.join(', ')})`);
  const archiv = aufgaben.filter(a => a.archivkandidat).map(a => a.id);
  const teile = [...dienstTeile];
  const kaputt = vorpruefungen.filter(v => v.fehler).map(v => `${v.id} (${v.grund || 'Fehler'})`);
  if (kaputt.length) teile.push(`Vorprüfung ohne Befund, KI startet wie bisher: ${kaputt.join(', ')}`);
  if (archiv.length) teile.push(`abgelaufene Einmal-Aufgaben, Archivkandidaten: ${archiv.join(', ')}`);
  return { dienste: dienstTeile, archivkandidaten: archiv, vorpruefungen: kaputt, zeile: `Auffällig: ${teile.length ? teile.join('; ') : 'nichts'}` };
}

/** Alles sammeln. `deps` ersetzt jede Quelle (Tests); ohne deps wird nur gelesen. */
export function sammleUebersicht({ jetzt = new Date(), env = process.env, home = os.homedir() } = {}, deps = {}) {
  const privat = privatDir(env);
  const { dienste, geladen, launchctlFehler = false } = deps.dienste ? deps.dienste() : leseDienste({ agentsDir: deps.agentsDir });
  let stand = [];
  try { stand = (deps.status || (() => routinenStand(privat, { jetzt, ...(deps.agentsDir ? { agentsDir: deps.agentsDir } : {}) })))(); } catch { stand = []; }
  const zeilenDienste = baueDienste(dienste, geladen, statusJeLabel(stand), jetzt, { launchctlFehler });
  const aufgaben = deps.aufgaben ? deps.aufgaben() : leseAufgaben(path.join(home, '.claude', 'scheduled-tasks'), jetzt);
  let vorpruefungen = [];
  try { vorpruefungen = deps.vorpruefungen ? deps.vorpruefungen() : leseVorpruefungen(privat, jetzt); } catch { vorpruefungen = []; }
  const a = auffaellig(zeilenDienste, aufgaben, vorpruefungen);
  if (launchctlFehler) a.zeile = `${a.zeile}; Quelle fehlt: launchctl list nicht lesbar - ob die Dienste geladen sind, ist unbekannt`;
  return { stand: jetzt.toISOString(), dienste: zeilenDienste, aufgaben, vorpruefungen, launchctlFehler, auffaellig: a };
}

function tabelle(kopf, zeilen) {
  const breiten = kopf.map((k, i) => Math.max(k.length, ...zeilen.map(z => z[i].length)));
  const form = z => z.map((c, i) => c.padEnd(breiten[i])).join('  ').trimEnd();
  return [form(kopf), form(breiten.map(b => '-'.repeat(b))), ...zeilen.map(form)].join('\n');
}

export function rendere(u) {
  const dienste = tabelle(['Dienst', 'Takt', 'Exit', 'Letzter Erfolg', 'Hinweis'], u.dienste.map(d => [
    d.name, d.takt,
    d.geladen ? `${d.exit}${d.laeuft ? ' (läuft)' : ''}` : (u.launchctlFehler ? '?' : '–'),
    d.letzterErfolg || (d.statusQuelle ? 'noch keiner' : 'keine Statusdatei'),
    d.gruende.join(', '),
  ]));
  const aufgaben = tabelle(['Aufgabe', 'Beschreibung', 'Hinweis'], u.aufgaben.map(a => [
    a.id, kuerze(a.beschreibung, 70) || '–', a.archivkandidat ? `einmalig, ${a.datum} vorbei: Archivkandidat` : (a.datum ? `einmalig, ${a.datum}` : ''),
  ]));
  const vorpruefungen = u.vorpruefungen?.length ? [
    `Vorprüfungen ohne KI (${u.vorpruefungen.length}; erster Schritt der App-Aufgabe, „gespart“ = Läufe, die mit einer Zeile endeten)`,
    tabelle(['Vorprüfung', 'Aufgabe', 'Takt', 'Letzte Prüfung', 'Start', 'Gespart', 'Letztes Ergebnis'], u.vorpruefungen.map(v => [
      v.id, v.aufgabe, v.takt, v.letztePruefung || (v.eingerichtet ? '–' : 'noch nicht eingerichtet'),
      v.gestartet == null ? '?' : String(v.gestartet), String(v.gespart),
      v.ergebnis ? `${v.ergebnis}${v.grund ? `: ${v.grund}` : ''}` : '',
    ])), '',
  ] : [];
  return [
    `launchd-Dienste (${u.dienste.length})`, dienste, '',
    `Geplante App-Aufgaben (${u.aufgaben.length}; Zeitplan steht nicht in SKILL.md)`, aufgaben, '',
    ...vorpruefungen,
    'Cloud-Aufgaben: von hier nicht lesbar.', '', u.auffaellig.zeile,
  ].join('\n');
}
