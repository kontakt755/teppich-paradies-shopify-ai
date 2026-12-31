/** Nur Zeit-/Erfolgsmetadaten der bestehenden Sicherung, Werkbank-Bruecke, Updates und Gedaechtnis-Vault. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { nachziehStand } from './betrieb-nachziehen.mjs';

function stand(datei, feld, jetzt, maxStunden) {
  let roh;
  try { roh = JSON.parse(fs.readFileSync(datei, 'utf8')); }
  catch (e) { return { status: e.code === 'ENOENT' ? 'unbekannt' : 'fehler', letzterErfolg: null }; }
  const iso = roh?.[feld];
  const zeit = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(zeit) || zeit > jetzt.getTime() + 300000) return { status: 'unbekannt', letzterErfolg: null };
  return { status: jetzt.getTime() - zeit > maxStunden * 3600000 ? 'alt' : 'ok', letzterErfolg: new Date(zeit).toISOString() };
}

const berlin = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function ortszeit(zeit) {
  const p = Object.fromEntries(berlin.formatToParts(zeit).map(t => [t.type, t.value]));
  return { tag: `${p.year}-${p.month}-${p.day}`, minuten: Number(p.hour) * 60 + Number(p.minute) };
}

/** Gescheiterter Lauf nach dem letzten Erfolg (operations/scripts/sicherung.mjs, fehlerVermerken). */
function sicherungsFehler(datei, letzterErfolg) {
  let f;
  try { f = JSON.parse(fs.readFileSync(datei, 'utf8'))?.letzterFehler; } catch { return null; }
  const zeit = typeof f?.am === 'string' ? Date.parse(f.am) : NaN;
  if (!Number.isFinite(zeit) || (letzterErfolg && zeit <= Date.parse(letzterErfolg))) return null;
  return { am: new Date(zeit).toISOString(), meldung: String(f.meldung || '').slice(0, 300) };
}

/**
 * Taeglich 22:30 Uhr, mit 30 Minuten Luft fuer den Archivlauf. `fehlt`: es gibt gar keinen
 * Stand - die Sicherung lief hier nie oder schreibt nichts (Pruefung 28.10.: sonst blieb gerade
 * "Sicherung laeuft gar nicht" still).
 */
export function sicherungsstand(datei, jetzt) {
  if (!fs.existsSync(datei)) return { ...sicherungsTermin(datei, jetzt), fehlt: true };
  const ergebnis = sicherungsTermin(datei, jetzt);
  const fehler = sicherungsFehler(datei, ergebnis.letzterErfolg);
  const ohne = ohneRepository(datei);
  return { ...ergebnis, ...(fehler ? { letzterFehler: fehler } : {}), ...(ohne.length ? { ohneRepo: ohne } : {}) };
}
/** Repositorys, deren Bundle im letzten erfolgreichen Lauf fehlte (sicherung.mjs, repoBundles) - nur die Namen. */
function ohneRepository(datei) {
  try { return (JSON.parse(fs.readFileSync(datei, 'utf8'))?.repos || []).filter(r => r?.ok === false).map(r => String(r.titel || r.name).slice(0, 60)); }
  catch { return []; }
}
function sicherungsTermin(datei, jetzt) {
  const aktuell = stand(datei, 'letzterErfolg', jetzt, 48);
  if (aktuell.status !== 'ok') return aktuell;
  const heute = ortszeit(jetzt);
  const tag = heute.minuten >= 23 * 60 ? heute.tag
    : new Date(Date.parse(`${heute.tag}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const erfolg = ortszeit(new Date(aktuell.letzterErfolg));
  if (erfolg.tag < tag || (erfolg.tag === tag && erfolg.minuten < 22 * 60 + 30)) {
    return { ...aktuell, status: 'alt', grund: 'taeglicher-solltermin-verpasst', erwartetFuer: tag };
  }
  return aktuell;
}
/**
 * Verschluesselte Kopie ausser Haus (operations/scripts/sicherung-ausser-haus.mjs, taeglich 23 Uhr).
 * Ohne Stand ist sie hier nicht eingerichtet: anderer Rechner, kein To-do. Ein Mac, der eine Nacht
 * aus war, ist kein Befund, deshalb erst ab 48 Std. `alt`.
 */
export function ausserHausStand(datei, jetzt) {
  if (!fs.existsSync(datei)) return null;
  const ergebnis = stand(datei, 'letzterErfolg', jetzt, 48);
  const fehler = sicherungsFehler(datei, ergebnis.letzterErfolg);
  return fehler ? { ...ergebnis, letzterFehler: fehler } : ergebnis;
}
/** git ohne geerbte GIT_*-Variablen: sonst zeigte -C auf das Repository eines laufenden Hooks. */
export function ohneGitUmgebung(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|NAMESPACE)$/.test(k)));
}

/** Gedaechtnis-Vault des Hauptcheckouts (wie .claude/hooks/gedaechtnis-sync.sh), TP_GEDAECHTNIS_DIR hat Vorrang. */
export function gedaechtnisOrdner(home = os.homedir(), env = process.env) {
  return env.TP_GEDAECHTNIS_DIR
    || path.join(home, '.claude', 'projects', path.join(home, 'teppich-paradies-shopify-ai').replace(/\//g, '-'), 'memory');
}

/**
 * Liegen im Vault Commits, die seit mehr als `maxStunden` nicht auf origin sind? Liest nur.
 * Gerechnet wird ab dem Autor-Datum: `pull --rebase` beim Sitzungsstart setzt das
 * Committer-Datum neu, ein haengender Push saehe sonst immer frisch aus.
 * null = hier kein Vault, 'fehler' = Stand nicht lesbar, 'gesperrt' = eine liegengebliebene
 * index.lock haelt jeden Sync auf (31.12.2026: gut fuenf Stunden unbemerkt). Git haelt sie sonst nur Sekunden.
 */
export function gedaechtnisStand(ordner, { jetzt = new Date(), maxStunden = 24, maxSperreMin = 30 } = {}) {
  if (!ordner || !fs.existsSync(path.join(ordner, '.git'))) return null;
  let zeiten;
  try {
    zeiten = execFileSync('git', ['-C', ordner, 'log', 'HEAD', '--not', '--remotes=origin', '--format=%at'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: ohneGitUmgebung(), timeout: 5000 }).split('\n').filter(Boolean).map(Number);
  } catch { return { status: 'fehler', ungepusht: null, aeltester: null }; }
  const sperre = fs.statSync(path.join(ordner, '.git', 'index.lock'), { throwIfNoEntry: false });
  if (sperre && jetzt.getTime() - sperre.mtimeMs > maxSperreMin * 60000) {
    return { status: 'gesperrt', ungepusht: zeiten.length, aeltester: null, gesperrtSeit: sperre.mtime.toISOString() };
  }
  if (!zeiten.length) return { status: 'ok', ungepusht: 0, aeltester: null };
  const aeltester = Math.min(...zeiten) * 1000;
  return { status: jetzt.getTime() - aeltester > maxStunden * 3600000 ? 'alt' : 'ok', ungepusht: zeiten.length, aeltester: new Date(aeltester).toISOString() };
}

export function betriebszustand(dir, { jetzt = new Date(), gedaechtnisDir = null } = {}) {
  const gedaechtnis = gedaechtnisStand(gedaechtnisDir, { jetzt });
  const lokal = stand(path.join(dir, 'fehlermeldungen-abgleich.json'), 'aktualisiertAm', jetzt, 48);
  return {
    sicherung: sicherungsstand(path.join(dir, 'sicherungsstand.json'), jetzt),
    // aktualisiertAm belegt nur einen lokalen Rueckmeldungs-Schreibvorgang, auch per CLI.
    // Unveraenderte/fallweise unvollstaendige Einleselaeufe und Cloud-Schreibrechte sind damit nicht belegt.
    werkbank: { status: lokal.status === 'fehler' ? 'fehler' : 'unbekannt',
      letzteLokaleRueckmeldung: lokal.letzterErfolg, lokalerStatus: lokal.status, vollabgleich: 'unbekannt' },
    // Automatisches Nachziehen des Dienst-Checkouts (operations/scripts/betrieb-nachziehen.mjs).
    nachziehen: nachziehStand(dir, { jetzt }),
    ...(gedaechtnis ? { gedaechtnis } : {}),
  };
}
