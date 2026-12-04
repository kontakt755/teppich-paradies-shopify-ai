/**
 * Vorpruefungen ohne KI fuer geplante App-Aufgaben (Audit Nr. 18, 2026-12-04).
 *
 * Eine geplante Aufgabe der Claude-App kostet bei jedem Start Kontext, auch wenn nichts zu tun
 * ist. Muster (wie `waechter:vorpruefung`): Der erste Schritt der Aufgabe ist ein Skript, das
 * ohne KI nachsieht und genau eine Zeile ausgibt, `START: <Grund>` oder `NICHTS: <Grund>`.
 * Bei `NICHTS` endet die Aufgabe mit dieser einen Zeile. Bei jedem Fehler und ohne Zugang
 * heisst es `START` - im Zweifel arbeitet die KI wie bisher.
 *
 * Merkzettel je Vorpruefung: $TP_PRIVAT_DIR/routinen/vorpruefung/<id>.json (nie im Repository).
 * Damit ein abgebrochener KI-Lauf nichts verliert, gilt etwas erst als erledigt, wenn die Aufgabe
 * als letzten Schritt `--erledigt` aufruft: Die Vorpruefung legt bei `START` nur `ausstehend` ab,
 * `--erledigt` macht daraus `abgeglichen`; verglichen wird immer mit `abgeglichen`.
 *
 * Hier steht nur Logik ohne Zugriff nach aussen (Dateien im Merkzettel ausgenommen); jede Abfrage
 * (Postfach, Shopify, yt-dlp) kommt vom Aufrufer, die Tests geben Attrappen mit.
 */
import fs from 'node:fs';
import path from 'node:path';
import { routinenDir } from './routinen.mjs';

/** Die Vorpruefungen dieses Repositorys; die Automationen-Uebersicht liest sie von hier. */
export const VORPRUEFUNGEN = Object.freeze([
  { id: 'ki-lernen-youtube', aufgabe: 'ki-lernen-youtube', titel: 'KI-Lernen (YouTube)', takt: 'täglich 21:00' },
  { id: 'auslauf-sammlungen', aufgabe: 'auslauf-sammlungen-abgleichen', titel: 'Auslauf-Sammlungen abgleichen', takt: 'montags' },
  { id: 'gmail-aufraeumen', aufgabe: 'gmail-aufraeumen', titel: 'Postfach aufräumen', takt: 'täglich 7:00 und 13:00' },
]);

/** So lange (Minuten) darf `ausstehend` bis zur Bestaetigung alt sein; danach gilt es als abgebrochener Lauf. */
export const AUSSTEHEND_MAX_MIN = 6 * 60;

export function merkzettelPfad(privat, id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Ungueltige Vorpruefung: ${id}`);
  return path.join(routinenDir(privat), 'vorpruefung', `${id}.json`);
}

/** Fehlt die Datei: {}; ist sie kaputt: { unlesbar: true } - die Entscheidung startet dann im Zweifel. */
export function liesMerkzettel(privat, id) {
  let text;
  try { text = fs.readFileSync(merkzettelPfad(privat, id), 'utf8'); } catch (e) { return e.code === 'ENOENT' ? {} : { unlesbar: true }; }
  try { return JSON.parse(text); } catch { return { unlesbar: true }; }
}

export function schreibeMerkzettel(privat, id, stand) {
  const datei = merkzettelPfad(privat, id);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ ...stand, schema: 1, id }, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

export const ausgeschaltet = (env = process.env) => env.TP_VORPRUEFUNG === 'aus';

export const zeile = ({ starten, grund }) => `${starten ? 'START' : 'NICHTS'}: ${grund}`;

/** Stunden zwischen zwei Zeitpunkten (ISO-Text oder Date); ungueltig = Infinity (dann wird gestartet). */
export function stundenSeit(zeit, jetzt) {
  const t = Date.parse(zeit instanceof Date ? zeit.toISOString() : String(zeit || ''));
  return Number.isFinite(t) ? (jetzt.getTime() - t) / 3_600_000 : Infinity;
}

/**
 * Fuehrt eine Vorpruefung aus und haelt das Ergebnis im Merkzettel fest.
 * `pruefe(merkzettel)` liefert { starten, grund, fehler?, daten? } (async erlaubt); wirft sie, heisst
 * das START mit Fehlergrund. `daten` werden bei START als `ausstehend` abgelegt (erst `--erledigt`
 * macht daraus `abgeglichen`). Rueckgabe: die auszugebende Zeile.
 */
export async function vorpruefungLauf({ id, privat, jetzt = new Date(), trocken = false, env = process.env, pruefe }) {
  const zettel = liesMerkzettel(privat, id);
  let ergebnis;
  if (ausgeschaltet(env)) ergebnis = { starten: true, grund: 'Vorprüfung ausgeschaltet (TP_VORPRUEFUNG=aus)' };
  else {
    try { ergebnis = await pruefe(zettel); } catch (e) {
      ergebnis = { starten: true, grund: `Vorprüfung nicht möglich (${String(e?.message || e).split('\n')[0].slice(0, 160)})`, fehler: true };
    }
  }
  if (!trocken) {
    const zeit = jetzt.toISOString();
    const neu = {
      ...zettel,
      letztePruefung: zeit,
      letztesErgebnis: ergebnis.starten ? 'START' : 'NICHTS',
      grund: String(ergebnis.grund).slice(0, 300),
      fehler: Boolean(ergebnis.fehler),
      gestartet: (zettel.gestartet || 0) + (ergebnis.starten ? 1 : 0),
      gespart: (zettel.gespart || 0) + (ergebnis.starten ? 0 : 1),
      ausstehend: ergebnis.starten && ergebnis.daten ? { zeit, daten: ergebnis.daten } : null,
    };
    delete neu.unlesbar;
    schreibeMerkzettel(privat, id, neu);
  }
  return zeile(ergebnis);
}

/**
 * `--erledigt`: macht `ausstehend` zu `abgeglichen`, wenn es frisch ist. Ohne frisches `ausstehend`
 * (kein START vermerkt, Lauf zu alt, Vorpruefung trocken) wird nichts vermerkt - der naechste Lauf
 * startet dann einfach wieder. Rueckgabe: ein Satz fuer die Ausgabe.
 */
export function erledigt({ id, privat, jetzt = new Date() }) {
  const zettel = liesMerkzettel(privat, id);
  const a = zettel.ausstehend;
  if (!a?.daten) return 'Nichts vermerkt: kein ausstehender Lauf (die nächste Vorprüfung startet wie gewohnt).';
  if (stundenSeit(a.zeit, jetzt) * 60 > AUSSTEHEND_MAX_MIN) return 'Nichts vermerkt: der ausstehende Lauf ist zu alt (die nächste Vorprüfung startet wie gewohnt).';
  const rest = { ...zettel };
  delete rest.unlesbar;
  schreibeMerkzettel(privat, id, { ...rest, abgeglichen: { zeit: jetzt.toISOString(), daten: a.daten }, ausstehend: null });
  return 'Vermerkt: Lauf abgeglichen.';
}

/** Zwei Argumente: --trocken (nichts schreiben) und --erledigt. Alles andere ist ein Aufruffehler. */
export function liesArgumente(argv) {
  const unbekannt = argv.filter(a => a !== '--trocken' && a !== '--erledigt');
  if (unbekannt.length) return { fehler: `Unbekanntes Argument: ${unbekannt.join(' ')} (erlaubt: --trocken, --erledigt)` };
  if (argv.includes('--trocken') && argv.includes('--erledigt')) return { fehler: '--trocken und --erledigt schließen sich aus' };
  return { trocken: argv.includes('--trocken'), erledigt: argv.includes('--erledigt') };
}

/** Gemeinsamer Rumpf der drei Skripte: Argumente, Modus, Ausgabe, Exit-Code (0, bei falschem Aufruf 2). */
export async function laufe({ id, argv, privat, jetzt = new Date(), env = process.env, pruefe, aus = console.log, fehlerAus = console.error }) {
  const a = liesArgumente(argv);
  if (a.fehler) { fehlerAus(a.fehler); return 2; }
  if (a.erledigt) { aus(erledigt({ id, privat, jetzt })); return 0; }
  aus(await vorpruefungLauf({ id, privat, jetzt, trocken: a.trocken, env, pruefe }));
  return 0;
}
