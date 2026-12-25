/**
 * Stand-Datei (Inhaber 2026-12-03): ein Skript ohne KI erzeugt stuendlich `STAND.md`, damit alle KIs
 * (Claude lokal/Cloud, ChatGPT, Codex, Gemini) denselben Betriebsstand lesen. Die Datei ist eine
 * Zusammenfassung, keine Regelquelle: Regeln stehen in AGENTS.md, Aufgaben in der Werkbank.
 *
 * Aufbau wie der Sekretaer-Bericht: reine Funktionen hier, der Lauf in operations/scripts/stand-datei.mjs,
 * alle Zugriffe nach aussen (Quellen, Git) ueber `deps` austauschbar. Nur lesend aus $TP_PRIVAT_DIR.
 *
 * Datensparsamkeit: Der Text entsteht aus einer festen POSITIVLISTE von Feldern (Dienst-Titel, ok/gestoert,
 * Zeit, feste Stoerungsart, Bestellnummern, Fristen und Titel oeffentlicher Ausschreibungen, Freigabe-
 * Nummern, Dateinamen). Freie Texte (Meldungen, Namen, Betraege, Produkte) werden nie durchgereicht.
 * Vor dem Schreiben prueft `pruefeSperre` den fertigen Text; ein Treffer verhindert das Schreiben und
 * nennt nur Art und Abschnitt, nie den Treffer selbst.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { berlinZeit, routinenStand } from './routinen.mjs';
import { bewerteBestellungen, schreibeDatei, entprelle } from './sekretaer.mjs';
import { leseBestellExportMitStand } from './einkauf-offen.mjs';
import { fuehreZusammen as fuehreAusschreibungenZusammen } from '../../docs/ai-dashboard/lib/ausschreibungen.mjs';

export const TITEL = 'Betriebsstand Teppich Paradies';
export const MARKE = '<!-- stand-datei: erzeugt von operations/scripts/stand-datei.mjs, nicht von Hand aendern -->';
export const VORSPANN = 'Diese Datei wird stündlich von einem Skript erzeugt. Sie ist eine Zusammenfassung, keine Regelquelle: Regeln stehen in AGENTS.md, Aufgaben in der Werkbank.';
export const MAX_TITEL = 120;
export const MAX_FRISTEN = 15;
export const MAX_NUMMERN = 30;
/** Dienste, die nicht in die Liste gehoeren: der eigene Lauf (sein Stand ist der vom letzten Mal). */
const DIENSTE_UEBERSPRINGEN = new Set(['stand-datei']);
const NUMMER = /^#?\d{3,8}$/;
const FREIGABE_NUMMER = /^F-[0-9a-f]{6}$/;
const ART = /^[a-z0-9-]{1,30}$/;

/** Skill-Paare, deren Kopien uebereinstimmen muessen. `a`/`b` sind Ordner relativ zum Home. Erweiterbar. */
export const SKILL_PAARE = Object.freeze([
  Object.freeze({
    name: 'teppich-paradies-lexware-angebote',
    a: { name: 'Claude', ordner: '.claude/skills/teppich-paradies-lexware-angebote' },
    b: { name: 'Codex', ordner: '.codex/skills/teppich-paradies-lexware-angebote' },
  }),
]);

export const versionPfad = privat => path.join(privat, 'sekretaer', 'stand-version.json');

// --- Hilfen ---------------------------------------------------------------------

const zweistellig = n => String(n).padStart(2, '0');

/** "2026-12-03 14:40" in Europe/Berlin; ungueltig oder leer: null. */
export function zeitText(wert) {
  const t = wert instanceof Date ? wert.getTime() : Date.parse(wert);
  if (!Number.isFinite(t)) return null;
  const z = berlinZeit(new Date(t));
  return `${z.datum} ${zweistellig(z.stunde)}:${zweistellig(z.minute)}`;
}

/** Ein Titel einer oeffentlichen Bekanntmachung: eine Zeile, ohne Steuerzeichen, auf MAX_TITEL gekuerzt. */
export function kurzTitel(titel) {
  const t = String(titel ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Ohne Titel';
  return t.length > MAX_TITEL ? `${t.slice(0, MAX_TITEL - 1).trimEnd()}…` : t;
}

const nummernListe = liste => {
  const zeigen = liste.slice(0, MAX_NUMMERN).join(', ');
  return liste.length > MAX_NUMMERN ? `${zeigen} und ${liste.length - MAX_NUMMERN} weitere` : zeigen;
};

function leseJsonOderNull(datei) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

// --- Skill-Kopien -----------------------------------------------------------------

function dateienUnter(wurzel) {
  const ergebnis = new Map();
  const geh = (ordner, praefix) => {
    for (const e of fs.readdirSync(ordner, { withFileTypes: true })) {
      if (e.name === '.DS_Store') continue;
      const rel = praefix ? `${praefix}/${e.name}` : e.name;
      const voll = path.join(ordner, e.name);
      if (e.isDirectory()) geh(voll, rel);
      else if (e.isFile()) ergebnis.set(rel, crypto.createHash('sha256').update(fs.readFileSync(voll)).digest('hex'));
    }
  };
  geh(wurzel, '');
  return ergebnis;
}

/**
 * Vergleicht je Paar per sha256 alle Dateien (rekursiv), die es in mindestens einem Ordner gibt.
 * @returns {Array<{ name, fehlt: string[], abweichend: string[] }>} `fehlt` = Namen fehlender Ordner
 */
export function vergleicheSkills(home, paare = SKILL_PAARE) {
  return paare.map(p => {
    const seiten = [p.a, p.b].map(s => {
      const wurzel = path.join(home, s.ordner);
      try { return { ...s, dateien: dateienUnter(wurzel) }; } catch (e) {
        if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return { ...s, dateien: null };
        throw e;
      }
    });
    const fehlt = seiten.filter(s => !s.dateien).map(s => s.name);
    if (fehlt.length) return { name: p.name, fehlt, abweichend: [] };
    const [x, y] = seiten;
    const namen = [...new Set([...x.dateien.keys(), ...y.dateien.keys()])].sort();
    const abweichend = namen.flatMap(n => {
      if (!x.dateien.has(n)) return [`${n} (fehlt in ${x.name})`];
      if (!y.dateien.has(n)) return [`${n} (fehlt in ${y.name})`];
      return x.dateien.get(n) === y.dateien.get(n) ? [] : [n];
    });
    return { name: p.name, fehlt: [], abweichend };
  });
}

// --- Sammeln ----------------------------------------------------------------------

/**
 * Ausschreibungen wie im Control Center (`ausschreibungenListe` in scripts/dashboard-api.mjs): status.json des
 * Suchlaufs plus je Ordner der Anfang der CHECKLISTE.md. Fehlt der Ordner: null; ein kaputtes status.json
 * blockiert die Ordner nicht (wie dort).
 */
export function leseAusschreibungen(privat) {
  const wurzel = path.join(privat, 'ausschreibungen');
  let eintraege;
  try { eintraege = fs.readdirSync(wurzel, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const ordner = [];
  for (const e of eintraege.filter(x => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    let roh;
    try { roh = fs.readFileSync(path.join(wurzel, e.name, 'CHECKLISTE.md'), 'utf8'); } catch (err) { if (err.code === 'ENOENT') continue; throw err; }
    ordner.push({ name: e.name, text: roh.slice(0, 6000) });
  }
  let status = null;
  try { status = leseJsonOderNull(path.join(wurzel, 'status.json')); } catch { status = null; }
  return { status, ordner };
}

/** Freigaben: Datei kommt mit einem anderen PR; fehlt sie, laesst der Aufrufer den Abschnitt weg. */
async function ladeFreigaben(privat, jetzt) {
  let modul;
  try { modul = await import('./freigabe-liste.mjs'); } catch { return null; }
  if (typeof modul?.offeneFreigaben !== 'function') return null;
  return modul.offeneFreigaben(privat, jetzt);
}

/**
 * Jede Quelle einzeln: faellt eine aus, steht `fehler` (feste Kurzform) statt `daten`, die uebrigen laufen weiter.
 * @returns {Promise<{ dienste, bestellungen, ausschreibungen, freigaben, skills }>}
 */
export async function sammle({ privat, jetzt = new Date(), home, agentsDir }, deps = {}) {
  const probiere = async fn => { try { return { daten: await fn() }; } catch (e) { return { fehler: String(e?.code || e?.name || 'Fehler').slice(0, 40) }; } };
  return {
    dienste: await probiere(() => (deps.dienste || (() => routinenStand(privat, { jetzt, ...(agentsDir ? { agentsDir } : {}) })))()),
    bestellungen: await probiere(() => (deps.bestellungen || (() => leseBestellExportMitStand(privat)))()),
    ausschreibungen: await probiere(() => (deps.ausschreibungen || (() => leseAusschreibungen(privat)))()),
    freigaben: await probiere(() => (deps.freigaben || (() => ladeFreigaben(privat, jetzt)))()),
    skills: await probiere(() => (deps.skills || (() => vergleicheSkills(home)))()),
  };
}

// --- Abschnitte -------------------------------------------------------------------

const abschnitt = (name, zeilen) => ({ name, zeilen });
const nichtLesbar = name => abschnitt(name, ['Quelle nicht lesbar.']);

/**
 * Entprellung wie beim Sekretaer (`entprelle` in sekretaer.mjs, 23.12.2026): ein einzelner Fehllauf ist noch keine
 * Stoerung - der Preisfilter fiel z. B. um 16:09 einmal wegen Drosselung aus und lief 17:09 wieder, STAND.md meldete
 * dazwischen "gestört". `vorher` = gemerkter Stand der Stand-Datei (eigene Datei, nicht die des Sekretaers).
 * @returns {{ zustand, kurz: Set<string> }} kurz = ids mit ok:false, die noch keine Stoerung sind
 */
export const dienstZustandPfad = privat => path.join(privat, 'stand-datei', 'dienst-zustand.json');
export function leseDienstZustand(privat) {
  try {
    const z = JSON.parse(fs.readFileSync(dienstZustandPfad(privat), 'utf8'));
    return z && typeof z === 'object' && !Array.isArray(z) ? z : {};
  } catch { return {}; }
}

export function entprelleDienste(dienste, vorher = {}, jetzt = new Date()) {
  const zustand = {};
  const kurz = new Set();
  for (const r of Array.isArray(dienste) ? dienste : []) {
    if (r?.ok !== false) continue;
    // Ohne eigenen Merker zaehlt der Beginn laut Status (`seit` = Wechsel auf ok:false): eine alte Stoerung ist sofort eine.
    const merker = vorher?.[r.id] || (r.seit && Number.isFinite(Date.parse(r.seit)) ? { seit: r.seit, laeufe: 0, zeit: null } : undefined);
    const e = entprelle(r, merker, jetzt);
    zustand[r.id] = e.eintrag;
    if (!e.gestoert) kurz.add(r.id);
  }
  return { zustand, kurz };
}

function dienstAbschnitt(q, zeiten, kurz = new Set()) {
  const name = 'Quellen und Dienste';
  if (q.fehler) return nichtLesbar(name);
  const zeilen = [];
  for (const r of (Array.isArray(q.daten) ? q.daten : [])) {
    if (DIENSTE_UEBERSPRINGEN.has(r.id)) continue;
    const erfolg = zeitText(r.letzterErfolg);
    if (r.ok === false && kurz.has(r.id)) {
      // Kein Datum in der Werkbank-Fassung: ein Aussetzer soll keinen Commit ausloesen.
      zeilen.push(`- ${String(r.titel ?? r.id).replace(/\s+/g, ' ').slice(0, 80)}: ok, ein Fehllauf (noch keine Störung)${zeiten ? `, letzter Erfolg: ${erfolg || 'unbekannt'}` : ''}`);
      continue;
    }
    const teile = [r.ok === false ? 'gestört' : 'ok'];
    if (r.ok === false) teile.push(`Art: ${ART.test(r.art || '') ? r.art : 'unbekannt'}`);
    if (r.stumm) teile.push('veraltet');
    // Werkbank-Fassung: Uhrzeit nur bei Stoerung oder veraltet, sonst bewegt sie sich stuendlich ohne echte Aenderung.
    if (zeiten || r.ok === false || r.stumm) teile.push(`letzter Erfolg: ${erfolg || 'unbekannt'}`);
    zeilen.push(`- ${String(r.titel ?? r.id).replace(/\s+/g, ' ').slice(0, 80)}: ${teile.join(', ')}`);
  }
  if (!zeilen.length) zeilen.push('Keine überwachten Dienste eingerichtet.');
  return abschnitt(name, zeilen);
}

function bestellAbschnitt(q, jetzt) {
  const name = 'Offene Bestellungen mit ungeklärtem Einkauf';
  if (q.fehler || !q.daten) return nichtLesbar(name);
  let r;
  try { r = bewerteBestellungen(q.daten, { jetzt, seit: jetzt.toISOString() }); } catch { return nichtLesbar(name); }
  const nummern = r.einkaufOffen.filter(n => NUMMER.test(String(n)));
  return abschnitt(name, nummern.length ? [`${nummern.length} Bestellung(en): ${nummernListe(nummern)}`] : ['Keine.']);
}

/** Trifft ein Sperrmuster diesen Text? Nur die Arten, nie der Treffer. */
export const sperrArten = text => SPERRMUSTER.filter(m => m.muster.test(text)).map(m => m.art);

function ausschreibungAbschnitt(q, jetzt) {
  const name = 'Ausschreibungen';
  if (q.fehler) return nichtLesbar(name);
  if (!q.daten) return abschnitt(name, ['Kein Suchlauf vorhanden.']);
  // Dieselbe Regel wie das Control Center: Treffer ohne Ordner, abgelaufene Fristen fallen weg.
  const z = fuehreAusschreibungenZusammen({ ordner: q.daten.ordner || [], status: q.daten.status, heute: berlinZeit(jetzt).datum });
  const offen = z.ungeprueft;
  const geprueft = zeitText(z.geprueftAm);
  const zeilen = [`Offene Treffer: ${offen.length}, davon neu: ${offen.filter(e => e.neu).length}. Zuletzt geprüft: ${geprueft || 'unbekannt'}.`];
  let ausgelassen = 0;
  const mitFrist = offen.filter(e => e.frist?.tag);
  for (const e of mitFrist.slice(0, MAX_FRISTEN)) {
    let titel = kurzTitel(e.titel);
    // Ein einzelner Titel mit Treffer wird ersetzt, der Rest des Textes bleibt: kein Vollstopp wegen einer Bekanntmachung.
    if (sperrArten(titel).length) { titel = '(Titel ausgelassen)'; ausgelassen += 1; }
    zeilen.push(`- Frist ${e.frist.tag}: ${titel}`);
  }
  if (mitFrist.length > MAX_FRISTEN) zeilen.push(`- … und ${mitFrist.length - MAX_FRISTEN} weitere mit Frist`);
  return { ...abschnitt(name, zeilen), ausgelassen };
}

function freigabeAbschnitt(q) {
  const name = 'Offene Freigaben';
  // Ohne die Datei (kommt mit einem anderen PR) fehlt der ganze Abschnitt.
  if (q.fehler === undefined && (q.daten === null || q.daten === undefined)) return null;
  if (q.fehler) return nichtLesbar(name);
  const nummern = (Array.isArray(q.daten.offen) ? q.daten.offen : []).map(v => v?.nummer).filter(n => FREIGABE_NUMMER.test(String(n)));
  return abschnitt(name, nummern.length ? [`${nummern.length} offen: ${nummernListe(nummern)}`] : ['Keine offen.']);
}

function skillAbschnitt(q) {
  const name = 'Skill-Kopien';
  if (q.fehler) return nichtLesbar(name);
  const zeilen = (Array.isArray(q.daten) ? q.daten : []).map(p => {
    if (p.fehlt.length) return `- ${p.name}: nicht vorhanden (${p.fehlt.join(', ')})`;
    return `- ${p.name}: ${p.abweichend.length ? `abweichend: ${p.abweichend.join(', ')}` : 'gleich'}`;
  });
  return abschnitt(name, zeilen.length ? zeilen : ['Keine Paare festgelegt.']);
}

/**
 * Alle Abschnitte ausser Kopf (Titel, Version, Zeit); `zeiten: false` ist die Werkbank-Fassung ohne Uhrzeiten bei gesunden Diensten.
 * Grundlage von Pruefung und Inhalts-Vergleich. */
export function baueAbschnitte(sammlung, { jetzt = new Date(), zeiten = true, kurz = new Set() } = {}) {
  return [
    dienstAbschnitt(sammlung.dienste, zeiten, kurz),
    bestellAbschnitt(sammlung.bestellungen, jetzt),
    ausschreibungAbschnitt(sammlung.ausschreibungen, jetzt),
    freigabeAbschnitt(sammlung.freigaben),
    skillAbschnitt(sammlung.skills),
    abschnitt('Verweise', [
      '- Regeln: AGENTS.md im Shop-Repository.',
      '- Aufgaben: Werkbank.',
      '- Vorschläge anderer KIs: Datei im Ordner `eingang/` des Werkbank-Repositorys.',
    ]),
  ].filter(Boolean);
}

/** Der Teil ohne Zeit- und Versionszeile: nur er entscheidet, ob sich etwas geaendert hat. */
export function rendereInhalt(abschnitte) {
  return [`# ${TITEL}`, '', VORSPANN, '', ...abschnitte.flatMap(a => [`## ${a.name}`, '', ...a.zeilen, ''])].join('\n').trimEnd() + '\n';
}

export const inhaltsHash = inhalt => crypto.createHash('sha256').update(inhalt).digest('hex');

/** Fertige Datei: Marke, Titel, Stand-Version und Zeit, dann der Rest des Inhalts. */
export function rendereDatei(abschnitte, { version, jetzt = new Date() }) {
  const inhalt = rendereInhalt(abschnitte);
  const [kopf, ...rest] = inhalt.split('\n');
  return [MARKE, kopf, '', `Stand-Version: ${version}`, `Erzeugt: ${zeitText(jetzt)} Uhr (Europa/Berlin)`, ...rest].join('\n');
}

/** Aus einer vorhandenen Datei wieder den Inhalt ohne Marke, Version und Zeit machen (fuer den Vergleich). */
export function inhaltAusDatei(text) {
  const zeilen = String(text ?? '').split('\n').filter(z => z !== MARKE && !z.startsWith('Stand-Version: ') && !z.startsWith('Erzeugt: '));
  // Die Leerzeile zwischen Titel und Vorspann, die der Kopf verdoppelt, wieder zusammenziehen.
  return zeilen.join('\n').replace(/^(# .*)\n\n\n/, '$1\n\n');
}

// --- Schutz -----------------------------------------------------------------------

/** Sperrmuster: nur die Art wird gemeldet, nie der Treffer. */
export const SPERRMUSTER = Object.freeze([
  { art: 'E-Mail-Adresse', muster: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  { art: 'IBAN', muster: /\b[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){3,7}(?: ?[A-Za-z0-9]{1,3})?\b/ },
  { art: 'Telefonnummer', muster: /(?<![\w-])(?:\+\d{1,3}|0)[\s/().-]*\d(?:[\s/().-]*\d){7,}/ },
  { art: 'Betrag', muster: /€|\bEUR\b|\d{1,3}(?:\.\d{3})*,\d{1,2}\b/ },
  { art: 'Token-ähnliche Zeichenfolge', muster: /[A-Za-z0-9+/]{32,}/ },
]);

/**
 * @param {Array<{name, zeilen}>} abschnitte  (Titel und Vorspann sind fest und werden mitgeprueft)
 * @returns {Array<{ art, abschnitt }>} leer = sauber; je Art und Abschnitt hoechstens ein Eintrag
 */
export function pruefeSperre(abschnitte, kopf = [TITEL, VORSPANN]) {
  const funde = [];
  const pruefe = (name, text) => {
    for (const { art, muster } of SPERRMUSTER) {
      if (muster.test(text) && !funde.some(f => f.art === art && f.abschnitt === name)) funde.push({ art, abschnitt: name });
    }
  };
  pruefe('Kopf', kopf.join('\n'));
  for (const a of abschnitte) pruefe(a.name, [a.name, ...a.zeilen].join('\n'));
  return funde;
}

export const sperreMeldung = funde => `Stand-Datei nicht geschrieben, Schutz hat angeschlagen: ${funde.map(f => `${f.art} im Abschnitt „${f.abschnitt}“`).join('; ')}.`;

// --- Version ----------------------------------------------------------------------

/** Fehlt die Datei oder ist sie kaputt: Version 0, Hash leer - der naechste Lauf beginnt bei 1. */
export function leseVersion(privat) {
  try {
    const z = JSON.parse(fs.readFileSync(versionPfad(privat), 'utf8'));
    return { version: Number.isInteger(z?.version) && z.version >= 0 ? z.version : 0, hash: typeof z?.hash === 'string' ? z.hash : '', gitOffen: z?.gitOffen === true };
  } catch { return { version: 0, hash: '', gitOffen: false }; }
}

/** Nur hochzaehlen, wenn sich der Inhalt (ohne Zeitzeile) geaendert hat. */
export function naechsteVersion(alt, hash) {
  return { version: alt.hash === hash && alt.version > 0 ? alt.version : alt.version + 1, hash, geaendert: alt.hash !== hash || alt.version === 0 };
}

export function schreibeVersion(privat, { version, hash, gitOffen = false }) {
  schreibeDatei(versionPfad(privat), `${JSON.stringify({ version, hash, gitOffen }, null, 2)}\n`);
}

// --- Ziele ------------------------------------------------------------------------

/** Standardziele; `aus` oder leer in der Umgebungsvariable schaltet ein Ziel ab. */
export function ziele(env = process.env, home) {
  const wert = (name, standard) => {
    const v = env[name];
    if (v === undefined) return standard;
    return v.trim() === '' || v.trim().toLowerCase() === 'aus' ? null : v.trim();
  };
  return {
    vault: wert('TP_STAND_VAULT_DATEI', path.join(home, '.claude', 'projects', '-Users-tristan-teppich-paradies-shopify-ai', 'memory', 'STAND.md')),
    werkbank: wert('TP_STAND_WERKBANK_DATEI', path.join(home, 'Developer', 'tp-werkbank', 'STAND.md')),
  };
}

/**
 * Zweitziel der Werkbank: Name eines weiteren Git-Remotes (Standard `firma`), auf das der Stand von
 * `origin/main` gespiegelt wird. `aus` oder leer = abgeschaltet; ein unzulaessiger Name (Bindestrich vorn,
 * Sonderzeichen) wird wie abgeschaltet behandelt, damit er nie als Git-Option gelesen wird.
 */
export function zweitZiel(env = process.env) {
  const v = env.TP_STAND_WERKBANK_ZWEIT;
  if (v === undefined) return 'firma';
  const name = v.trim();
  if (name === '' || name.toLowerCase() === 'aus') return null;
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(name) ? name : null;
}

/** Eine Datei gehoert uns, wenn sie unsere Marke in den ersten Zeilen traegt. */
export function istEigeneDatei(text) {
  return String(text ?? '').split('\n', 3).includes(MARKE);
}

/**
 * Vault: eine fremde Datei gleichen Namens wird nie ueberschrieben, stattdessen STAND_BETRIEB.md.
 * @returns {{ pfad: string|null, hinweis: string|null }} pfad null = nichts schreiben
 */
export function waehleVaultDatei(wunsch, lies = p => fs.readFileSync(p, 'utf8')) {
  const frei = p => { try { return { text: lies(p) }; } catch (e) { if (e.code === 'ENOENT') return { text: null }; throw e; } };
  const a = frei(wunsch);
  if (a.text === null || istEigeneDatei(a.text)) return { pfad: wunsch, hinweis: null };
  const ersatz = path.join(path.dirname(wunsch), 'STAND_BETRIEB.md');
  const b = frei(ersatz);
  if (b.text === null || istEigeneDatei(b.text)) return { pfad: ersatz, hinweis: `${path.basename(wunsch)} existiert schon (fremd), stattdessen ${path.basename(ersatz)}` };
  return { pfad: null, hinweis: `${path.basename(wunsch)} und ${path.basename(ersatz)} existieren schon (fremd), nichts geschrieben` };
}
