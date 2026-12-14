// Auftragsregister fuer den Austausch Claude <-> Codex (scripts/ki-austausch.mjs).
//
// Jeder Auftrag (Frage, Review, Umsetzung) bekommt eine Datei
// <git-common-dir>/ki-austausch/auftraege/<id>.json mit Status, Prozess, Ergebnisdatei.
// Daraus folgen: Status und Ergebnis abfragen, ohne dass ein Terminal offen bleibt;
// keine doppelte Bearbeitung desselben Themas; Schutz vor Endlosschleifen und vor
// einem leergelaufenen Kontingent (Obergrenzen je 24 Stunden, gleichzeitig, je Tiefe).
// Reine Dateifunktionen ohne Netz, ohne KI - gut testbar (qa/tests/ki-auftraege.test.mjs).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const STATUS_AKTIV = ['wartet', 'laeuft'];
export const STATUS_ENDE = ['fertig', 'fehler', 'kontingent', 'zeitlimit', 'abgebrochen', 'unterbrochen'];

/** Obergrenzen; per Umgebung aenderbar (TP_KI_MAX_PARALLEL, TP_KI_MAX_TAG). */
export function grenzen(env = process.env) {
  const zahl = (v, d) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    parallel: zahl(env.TP_KI_MAX_PARALLEL, 2),
    tag: zahl(env.TP_KI_MAX_TAG, 24), // je Richtung (Ziel-KI) und 24 Stunden
    wiederholungMinuten: 10,
  };
}

export function auftragsOrdner(gitCommonDir) {
  return path.join(gitCommonDir, 'ki-austausch', 'auftraege');
}

export function neueId(jetzt = new Date()) {
  const z = jetzt.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `a${z}-${crypto.randomBytes(2).toString('hex')}`;
}

export function textHash(text) {
  return crypto.createHash('sha256').update(String(text ?? '').trim().replace(/\s+/g, ' ')).digest('hex').slice(0, 16);
}

export function gueltigeId(id) {
  return /^a\d{14}-[0-9a-f]{4}$/.test(id ?? '');
}

function pfad(ordner, id) {
  if (!gueltigeId(id)) throw new Error(`Ungueltige Auftrags-ID "${id}" (erwartet z. B. a20261214140300-1f2e).`);
  return path.join(ordner, `${id}.json`);
}

export function lesen(ordner, id) {
  try { return JSON.parse(fs.readFileSync(pfad(ordner, id), 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export function schreiben(ordner, auftrag) {
  fs.mkdirSync(ordner, { recursive: true });
  const ziel = pfad(ordner, auftrag.id);
  const tmp = `${ziel}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(auftrag, null, 2) + '\n');
  fs.renameSync(tmp, ziel);
  return auftrag;
}

export function aendern(ordner, id, felder) {
  const a = lesen(ordner, id);
  if (!a) throw new Error(`Auftrag ${id} nicht gefunden.`);
  return schreiben(ordner, { ...a, ...felder });
}

export function lebt(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** Alle Auftraege, neueste zuerst. */
export function liste(ordner) {
  let namen = [];
  try { namen = fs.readdirSync(ordner).filter((n) => /^a\d{14}-[0-9a-f]{4}\.json$/.test(n)); } catch { return []; }
  const alle = [];
  for (const n of namen) {
    try { alle.push(JSON.parse(fs.readFileSync(path.join(ordner, n), 'utf8'))); } catch { /* halb geschriebene Datei ueberspringen */ }
  }
  return alle.sort((x, y) => String(y.angelegt).localeCompare(String(x.angelegt)));
}

/**
 * Auftraege, deren Prozess nicht mehr lebt (Neustart, Absturz), als "unterbrochen"
 * markieren. "wartet" ohne Prozess und aelter als eine Minute gilt ebenso (Start gescheitert).
 */
export function verwaisteMarkieren(ordner, jetzt = Date.now()) {
  const markiert = [];
  const tot = (a) => {
    if (!STATUS_AKTIV.includes(a.status)) return false;
    // Ein Lauf dauert hoechstens 60 Minuten plus Vorlauf: laenger als 3 Stunden ist der Prozess weg, auch wenn die PID neu vergeben wurde
    const zuAlt = a.start && jetzt - Date.parse(a.start) > 3 * 3600 * 1000;
    return a.pid ? (!lebt(a.pid) || zuAlt) : jetzt - Date.parse(a.angelegt) > 60000;
  };
  for (const a0 of liste(ordner)) {
    if (!tot(a0)) continue;
    // Pruefen und Schreiben unter der Sperre: ein gleichzeitiges uebernehmen() wird nie ueberschrieben
    unterSperre(ordner, () => {
      const a = lesen(ordner, a0.id);
      if (a && tot(a)) markiert.push(aendern(ordner, a.id, { status: 'unterbrochen', ende: new Date(jetzt).toISOString(), fehler: 'Prozess lebt nicht mehr (Neustart oder Absturz) - mit "weiter" bzw. der naechsten umsetzen-Runde fortsetzen.' }));
    });
  }
  return markiert;
}

/** Lesen und Schreiben des Registers unter einer Sperre (mkdir ist atomar). */
export function unterSperre(ordner, fn) {
  fs.mkdirSync(ordner, { recursive: true });
  const sperre = path.join(ordner, '.sperre');
  const bis = Date.now() + 10000;
  for (;;) {
    try { fs.mkdirSync(sperre); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() > bis) { fs.rmSync(sperre, { recursive: true, force: true }); continue; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try { return fn(); } finally { fs.rmSync(sperre, { recursive: true, force: true }); }
}

function fehler(text, exitCode = 1) {
  return Object.assign(new Error(text), { exitCode });
}

/**
 * Darf dieser Auftrag starten? Wirft sonst mit Begruendung.
 *  - Tiefe: ein Auftrag, der selbst von einer KI-Sitzung ausgeloest wurde (Tiefe >= 1),
 *    startet keine Umsetzung und keinen Hintergrundauftrag (Ping-Pong zwischen den KIs).
 *  - Doppelte Bearbeitung: gleiche Art und gleiches Thema laeuft schon.
 *  - Parallel: hoechstens grenzen.parallel aktive Auftraege.
 *  - Tag: hoechstens grenzen.tag Auftraege je Ziel-KI in 24 Stunden (Kontingent schonen).
 *  - Wiederholung: derselbe Text an dieselbe KI innerhalb von 10 Minuten (Schleife).
 */
export function startPruefen(ordner, { art, an, thema = null, hash, tiefe = 0, hintergrund = false, fortsetzung = false }, { jetzt = Date.now(), grenze = grenzen() } = {}) {
  if (tiefe >= 1 && (art === 'umsetzen' || hintergrund)) {
    throw fehler(`Schleifenschutz: dieser Aufruf kommt selbst aus einer KI-Sitzung (Tiefe ${tiefe}). ${art === 'umsetzen' ? 'Umsetzungen' : 'Hintergrundauftraege'} startet nur die fuehrende Sitzung.`);
  }
  const alle = liste(ordner);
  const aktiv = alle.filter((a) => STATUS_AKTIV.includes(a.status) && (a.pid ? lebt(a.pid) : jetzt - Date.parse(a.angelegt) <= 60000));
  const doppelt = thema && aktiv.find((a) => a.art === art && a.an === an && a.thema === thema);
  if (doppelt) throw fehler(`Doppelte Bearbeitung: "${art} ${thema}" laeuft schon (Auftrag ${doppelt.id}, ${doppelt.an}). Abwarten: npm run -s ki:frag -- warten ${doppelt.id}${art === 'frage' ? ' (parallele Fragen an dieselbe KI mit --faden <name> trennen)' : ''}`);
  if (aktiv.length >= grenze.parallel) throw fehler(`Zu viele gleichzeitige KI-Auftraege (${aktiv.length} von ${grenze.parallel}): ${aktiv.map((a) => a.id).join(', ')}. Erst abwarten (status).`);
  const seit24 = alle.filter((a) => a.an === an && jetzt - Date.parse(a.angelegt) < 24 * 3600 * 1000 && a.status !== 'unterbrochen');
  if (seit24.length >= grenze.tag) throw fehler(`Tagesgrenze erreicht: ${seit24.length} Auftraege an ${an} in 24 Stunden (Grenze ${grenze.tag}, TP_KI_MAX_TAG). Das schont das Kontingent - spaeter oder gebuendelt fragen.`, 4);
  // Nur Ergebnisse, die gelten (fertig, kontingent) oder noch laufen, blockieren; nach Fehler, Zeitlimit, Abbruch, Neustart darf es nochmal. Reviews sind an den Commit gebunden und haben ihre eigene Rundengrenze.
  const sperrend = ['fertig', 'kontingent', ...STATUS_AKTIV];
  const gleich = art !== 'review' && !fortsetzung && alle.find((a) => a.an === an && a.hash === hash && sperrend.includes(a.status) && jetzt - Date.parse(a.angelegt) < grenze.wiederholungMinuten * 60000);
  if (gleich) throw fehler(`Wiederholungsschutz: derselbe Auftrag ging vor weniger als ${grenze.wiederholungMinuten} Minuten schon an ${an} (${gleich.id}, ${gleich.status}). Ergebnis: npm run -s ki:frag -- ergebnis ${gleich.id}`);
}

/** Legt den Auftrag atomar mit der Pruefung an (zwei gleichzeitige Starts sehen sich gegenseitig). */
export function anlegen(ordner, daten, optionen) {
  return unterSperre(ordner, () => {
    startPruefen(ordner, daten, optionen);
    const jetzt = new Date();
    const a = {
      id: neueId(jetzt), von: 'unbekannt', status: 'wartet', angelegt: jetzt.toISOString(),
      pid: null, start: null, ende: null, runde: 1, fehler: null, ergebnisDatei: null,
      ...daten,
    };
    return schreiben(ordner, a);
  });
}

/**
 * Hintergrundkind uebernimmt seinen Auftrag genau einmal: nur mit dem Einmal-Token aus der Umgebung
 * (TP_KI_START_TOKEN, vom Elternprozess gesetzt) und nur fuer dieselbe Art, Ziel-KI und dasselbe Thema.
 * Ohne das liesse sich mit --auftrag <id> jede Startpruefung umgehen (Codex-Review PR 3085, P1).
 */
export function uebernehmen(ordner, id, token, erwartet, jetzt = new Date()) {
  return unterSperre(ordner, () => {
    const x = lesen(ordner, id);
    if (!x) throw new Error(`Auftrag ${id} nicht gefunden.`);
    if (!token || !x.token || x.token !== token || x.uebernommen || x.status !== 'wartet') throw new Error('--auftrag ist eine interne Option des Hintergrundstarts und gilt nur einmal mit Start-Token.');
    for (const k of ['art', 'an', 'thema']) if (x[k] !== erwartet[k]) throw new Error(`Auftrag ${id} gehoert zu ${x.art} ${x.thema} (${x.an}), nicht zu diesem Aufruf.`);
    return schreiben(ordner, { ...x, token: null, uebernommen: true, status: 'laeuft', pid: process.pid, start: jetzt.toISOString() });
  });
}

export function ergebnisPfad(ordner, id) {
  return path.join(ordner, `${id}.md`);
}

export function logPfad(ordner, id) {
  return path.join(ordner, `${id}.log`);
}

/** Exit-Code fuer "ergebnis" und "warten": 0 fertig (oder der gemerkte Exit, z. B. 1 "nichts geaendert"), 2 laeuft noch, 3 Kontingent, 1 sonst. */
export function exitFuer(status, exit = 0) {
  if (status === 'fertig') return Number(exit) || 0;
  if (STATUS_AKTIV.includes(status)) return 2;
  if (status === 'kontingent') return 3;
  return 1;
}

export function zeile(a) {
  const was = a.thema ? `${a.art} ${a.thema}` : a.art;
  return `${a.id}  ${String(a.status).padEnd(11)} ${String(a.von).padEnd(7)}-> ${String(a.an).padEnd(6)} ${was.padEnd(28)} R${a.runde ?? 1}  ${String(a.angelegt).slice(0, 16)}Z`;
}
