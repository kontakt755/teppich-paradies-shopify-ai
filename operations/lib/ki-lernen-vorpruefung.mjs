/**
 * Vorpruefung der geplanten Aufgabe `ki-lernen-youtube` (taeglich 21 Uhr) ohne KI.
 * Der Auftrag beginnt mit `abruf.sh liste` und endet bei leerer Liste mit "Keine neuen Videos seit
 * dem letzten Lauf." - dafuer startete bisher jeden Abend eine KI-Sitzung. `abruf.sh liste` ist
 * rein lesend (yt-dlp, oeffentliche Kanaele, keine Anmeldung) und merkt nichts: `gesehen.txt`
 * schreibt erst `abruf.sh gesehen` am Ende des KI-Laufs. Die Vorpruefung ruft denselben Befehl auf
 * und startet die KI nur, wenn die Liste Videos enthaelt oder der Abruf nicht sauber lief.
 *
 * Das Skript liegt privat unter $TP_PRIVAT_DIR/ki-lernen/abruf.sh (nicht im Repository).
 */
import path from 'node:path';

export const ID = 'ki-lernen-youtube';

export const abrufPfad = privat => path.join(privat, 'ki-lernen', 'abruf.sh');

/** Zeilen der Videoliste: Video-ID, Tab, Rest (Kanal, Datum, Dauer, Titel). */
const VIDEO_ZEILE = /^[A-Za-z0-9_-]{6,20}\t/;

/**
 * Bewertet die Ausgabe von `abruf.sh liste`. yt-dlp endet bei "schon bekannt" mit Code 101 (normal,
 * `abruf.sh` meldet ihn als Hinweis); ein anderer Code zusammen mit ERROR-Zeilen und leerer Liste heisst:
 * der Abruf ging nicht, "keine Videos" waere dann geraten - die KI soll es wiederholen und melden.
 */
export function bewerteAbruf({ code = 0, stdout = '', stderr = '' } = {}) {
  const videos = String(stdout).split('\n').filter(z => VIDEO_ZEILE.test(z));
  if (videos.length) return { starten: true, grund: `${videos.length} neue(s) Video(s) in der Liste` };
  if (code !== 0) return { starten: true, grund: `Abruf endete mit Exit ${code}`, fehler: true };
  const hinweis = /yt-dlp endete mit (\d+)/.exec(String(stderr));
  const fehlerZeilen = String(stderr).split('\n').filter(z => /^ERROR\b/.test(z.trim())).length;
  if (hinweis && hinweis[1] !== '101' && fehlerZeilen > 0) {
    return { starten: true, grund: `Abruf unvollständig (yt-dlp Code ${hinweis[1]}, ${fehlerZeilen} Fehlerzeile(n))`, fehler: true };
  }
  return { starten: false, grund: 'Keine neuen Videos seit dem letzten Lauf' };
}
