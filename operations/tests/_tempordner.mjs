/**
 * Frischer Temp-Ordner fuer Tests, der nie im echten Betriebsordner liegt. Am 23.12.2026 ueberschrieb ein
 * Hilfsskript die echten Lieferanten-Stammdaten, weil sein Zielordner Links auf den Betriebsordner enthielt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const echt = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/** Wirft, wenn der Pfad (Links aufgeloest) im Betriebsordner liegt. Fehlende Teile: naechster vorhandener Ordner darueber. */
export function nurTemp(ziel, betrieb = path.join(os.homedir(), 'teppich-paradies-analyse')) {
  let p = path.resolve(ziel);
  while (!fs.existsSync(p) && path.dirname(p) !== p) p = path.dirname(p);
  const rel = path.relative(echt(betrieb), echt(p));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error(`Test wollte in den echten Betriebsordner schreiben: ${ziel}`);
  return ziel;
}

export function tempOrdner(t, name) {
  const dir = nurTemp(fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
