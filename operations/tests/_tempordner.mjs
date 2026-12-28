/**
 * Frischer Temp-Ordner fuer Tests, der nie im echten Betriebsordner liegt. Am 23.12.2026 ueberschrieb ein
 * Hilfsskript die echten Lieferanten-Stammdaten, weil sein Zielordner Links auf den Betriebsordner enthielt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// native: liefert auf dem Mac die echte Gross-/Kleinschreibung.
const echt = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const istLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };

/** Wirft, wenn der Pfad (Links aufgeloest) im Betriebsordner liegt. Fehlende Teile: naechster vorhandener Ordner darueber. */
export function nurTemp(ziel, betrieb = path.join(os.homedir(), 'teppich-paradies-analyse')) {
  let p = path.resolve(ziel);
  // Ein Link auf ein noch fehlendes Ziel zaehlt als sein Ziel (writeFileSync legte es dort an).
  for (let i = 0; !fs.existsSync(p) && path.dirname(p) !== p && i < 200; i += 1) p = istLink(p) ? path.resolve(path.dirname(p), fs.readlinkSync(p)) : path.dirname(p);
  const rel = path.relative(echt(betrieb), echt(p));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error(`Test wollte in den echten Betriebsordner schreiben: ${ziel}`);
  return ziel;
}

export function tempOrdner(t, name) {
  const dir = nurTemp(fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
