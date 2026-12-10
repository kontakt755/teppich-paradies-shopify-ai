/**
 * Fotos und PDFs an den Telegram-Sekretaer (Inhaber 07.12.2026): Rechnung, Lieferschein, Auftragsbestaetigung,
 * Aufmass-Zettel, Visitenkarte ... fotografieren und schicken. Der Abholer (auszug-telegram.mjs) legt die Datei
 * privat ab und reiht eine Frage ein; der Lauf `sekretaer-frage` sieht sie sich an, ordnet sie zu und legt sie mit
 * `sekretaer-antwort.mjs ablegen` ins Beleg-Archiv.
 *
 *   $TP_PRIVAT_DIR/sekretaer/dateien/<nachricht>.<endung>             Eingang (Ordner 700, Datei 600)
 *   $TP_PRIVAT_DIR/belege-archiv/sekretaer/<JJJJ-MM>/<datum>_<art>[_<bezug>]_<nachricht>.<endung>
 *   $TP_PRIVAT_DIR/belege-archiv/sekretaer/index.json                  Verzeichnis (Art, Bezug, Zeit, Datei)
 *
 * Nichts davon geht ins Repository: Belege enthalten Kunden- und Betriebsdaten. Kopieren, nie verschieben oder loeschen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';

export const MAX_DATEI_BYTES = 15_000_000; // Telegram-Fotos sind komprimiert (< 1 MB), PDFs selten groesser
export const ENDUNGEN = Object.freeze(['pdf', 'jpg', 'jpeg', 'png', 'webp']);
export const ARTEN = Object.freeze(['rechnung', 'lieferschein', 'auftragsbestaetigung', 'aufmass', 'visitenkarte', 'angebot', 'foto', 'sonstiges']);

export const dateienDir = privat => path.join(sekretaerDir(privat), 'dateien');
export const archivDir = privat => path.join(privat, 'belege-archiv', 'sekretaer');
export const indexPfad = privat => path.join(archivDir(privat), 'index.json');

/** Endung aus Dateiname bzw. MIME-Typ; null, wenn nicht erlaubt. Telegram-Fotos sind immer JPEG. */
export function endung({ dateiname = '', mime = '', foto = false } = {}) {
  if (foto) return 'jpg';
  const e = (/\.([a-z0-9]{2,5})$/i.exec(String(dateiname))?.[1] || '').toLowerCase();
  if (ENDUNGEN.includes(e)) return e === 'jpeg' ? 'jpg' : e;
  const m = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[String(mime).toLowerCase()];
  return m || null;
}

function sicher(text, max = 30) {
  return String(text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);
}

/** Eingang speichern. @returns relativer Pfad unter $TP_PRIVAT_DIR (fuer die Frage). */
export function speichereEingang(privat, { bytes, ext, nachricht }) {
  if (!ENDUNGEN.includes(ext) && ext !== 'jpg') throw new Error(`Dateiart ${ext} nicht erlaubt`);
  if (!/^[0-9]{1,15}$/.test(String(nachricht))) throw new Error('Ungueltige Nachrichtennummer');
  const ordner = dateienDir(privat);
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const name = `${nachricht}.${ext}`;
  const ziel = path.join(ordner, name);
  if (!fs.existsSync(ziel)) fs.writeFileSync(ziel, bytes, { mode: 0o600, flag: 'wx' });
  return `sekretaer/dateien/${name}`;
}

/**
 * Eingangsdatei ins Archiv kopieren und ins Verzeichnis eintragen. `datei` ist der relative Pfad aus der Frage.
 * @returns {{ ziel: string, neu: boolean }}  ziel relativ zu $TP_PRIVAT_DIR
 */
export function ablegen(privat, { datei, art, bezug = '', notiz = '', jetzt = new Date() }) {
  const m = /^sekretaer\/dateien\/([0-9]{1,15})\.(pdf|jpg|png|webp)$/.exec(String(datei || ''));
  if (!m) throw new Error('--datei: nur Eingang unter sekretaer/dateien/<nummer>.<endung>');
  if (!ARTEN.includes(art)) throw new Error(`--art: eine von ${ARTEN.join(', ')}`);
  const quelle = path.join(privat, datei);
  if (!fs.existsSync(quelle)) throw new Error('Eingangsdatei fehlt');
  const iso = jetzt.toISOString();
  const monat = path.join(archivDir(privat), iso.slice(0, 7));
  fs.mkdirSync(monat, { recursive: true, mode: 0o700 });
  const b = sicher(bezug);
  const name = `${iso.slice(0, 10)}_${art}${b ? `_${b}` : ''}_${m[1]}.${m[2]}`;
  const ziel = path.join(monat, name);
  const rel = path.relative(privat, ziel).split(path.sep).join('/');
  const index = (() => { try { return JSON.parse(fs.readFileSync(indexPfad(privat), 'utf8')); } catch { return []; } })();
  const schon = index.find(e => e.quelle === datei);
  if (schon && fs.existsSync(path.join(privat, schon.datei))) return { ziel: schon.datei, neu: false };
  fs.copyFileSync(quelle, ziel, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(ziel, 0o600);
  index.push({ zeit: iso, art, bezug: String(bezug).slice(0, 60), notiz: String(notiz).replace(/\s+/g, ' ').slice(0, 200), datei: rel, quelle: datei });
  const temp = `${indexPfad(privat)}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(index, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, indexPfad(privat));
  return { ziel: rel, neu: true };
}
