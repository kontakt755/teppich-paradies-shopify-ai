/**
 * macOS-Mitteilung fuer die Mac-Dienste (Routinen, Shop-Wache). Der Text geht als Argument,
 * nie in den AppleScript-Quelltext. Scheitert sie (kein Mac, keine Sitzung), bleibt es still:
 * die Warnung steht dann weiter im Control Center. Rueckgabe: true = macOS hat sie angenommen, false =
 * gescheitert. Ob sie jemand sah ("Nicht stoeren", Mitteilungen verboten), verraet osascript nicht.
 */
import { execFileSync } from 'node:child_process';

/** Laenger zeigt macOS den Text nicht; Aufrufer mit Listen kuerzen selbst (macText in technik-alarm.mjs). */
export const MITTEILUNG_MAX = 220;

export function mitteilung(titel, text, { ausfuehren = execFileSync } = {}) {
  try {
    ausfuehren('osascript', [
      '-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title "Teppich Paradies – Mac-Dienst" subtitle (item 1 of argv)', '-e', 'end run',
      String(titel).slice(0, 80), String(text).slice(0, MITTEILUNG_MAX),
    ], { stdio: 'ignore', timeout: 10_000 });
    return true;
  } catch { return false; /* ohne Mitteilung bleibt das To-do im Control Center */ }
}

/**
 * Standard-Meldeweg fuer Stoerungen der Routinen (neuer Fehler laut schreibStatus): still.
 * Inhaber 03.12.2026 (w-506): jede gestoerte Routine steht als rotes To-do "Mac-Dienst gestört"
 * auf Heute - die Mac-Mitteilung meldete dasselbe ein zweites Mal. Hinweise ohne Stoerung
 * (neue Musterkunden-Liste, Lexikon, Zugaenge, Speicher, Google-Bewertungen) bleiben.
 * Tests reichen weiter ein eigenes `melde` hinein und pruefen damit, wann gemeldet wuerde.
 */
export function stoerungMitteilung() {}
