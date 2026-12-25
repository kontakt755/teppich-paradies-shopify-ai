/**
 * Sperrdatei fuer Betriebsdateien mit mehreren Schreibern (Dashboard-Dienst, Mac-Dienste, Skripte).
 * Ein atomarer Rename verhindert keine verlorenen Aenderungen zwischen zwei Prozessen: Lesen, Aendern
 * und Schreiben gehoeren zusammen unter die Sperre. Entstanden in lieferbelege.mjs (Codex-Review #1432).
 */
import fs from 'node:fs';
import path from 'node:path';

const SPERRE_WARTEN_MS = 3000;
const SPERRE_ALT_MS = 30_000;

function warte(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

function lebt(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

function leseSperre(sperre) {
  try { return JSON.parse(fs.readFileSync(sperre, 'utf8')); } catch { return null; }
}

/**
 * Verwaiste Sperre entfernen - nur unter einer eigenen Raeum-Sperre, damit nicht zwei Prozesse
 * gleichzeitig pruefen und der langsamere die frische Sperre des schnelleren loescht
 * (Codex-Nachpruefung #1432). Gibt true zurueck, wenn ein neuer Versuch lohnt.
 */
function raeumeVerwaisteSperre(sperre) {
  const wache = `${sperre}.raeumen`;
  let fd;
  try { fd = fs.openSync(wache, 'wx'); } catch (e) {
    if (e?.code !== 'EEXIST') throw e;
    // Die Raeum-Sperre selbst bleibt nur nach einem Absturz mitten im Raeumen liegen.
    try { if (Date.now() - fs.statSync(wache).mtimeMs > SPERRE_ALT_MS) fs.unlinkSync(wache); } catch { /* schon weg */ }
    return false;
  }
  try {
    const st = fs.statSync(sperre);
    if (Date.now() - st.mtimeMs <= SPERRE_ALT_MS || lebt(leseSperre(sperre)?.pid)) return false;
    fs.unlinkSync(sperre);
    return true;
  } catch { return true; /* Sperre ist schon weg */ } finally {
    fs.closeSync(fd);
    try { fs.unlinkSync(wache); } catch { /* schon weg */ }
  }
}

/**
 * `arbeit` laeuft allein, solange die Sperrdatei `<datei>.lock` uns gehoert. Synchron und kurz: nur fuer eine Aenderung.
 * Die Sperre traegt Prozess und Kennung; uebernommen wird sie nur, wenn sie aelter als 30 s ist UND ihr
 * Prozess nicht mehr lebt, freigegeben nur die eigene. Nicht verschachteln (dieselbe Datei wartet auf sich selbst).
 * @param {string} datei
 * @param {() => any} arbeit
 * @param {() => Error} gesperrt  Fehler, wenn die Sperre nach 3 s noch belegt ist
 */
export function mitDateisperre(datei, arbeit, gesperrt) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const sperre = `${datei}.lock`;
  const kennung = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const bis = Date.now() + SPERRE_WARTEN_MS;
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(sperre, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, kennung, am: new Date().toISOString() }));
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      if (raeumeVerwaisteSperre(sperre)) continue;
      if (Date.now() > bis) throw gesperrt();
      warte(50);
    }
  }
  try { return arbeit(); } finally {
    fs.closeSync(fd);
    if (leseSperre(sperre)?.kennung === kennung) { try { fs.unlinkSync(sperre); } catch { /* schon weg */ } }
  }
}
