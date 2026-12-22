/**
 * Reel-Agent: aus Standbildern (und spaeter kurzen Clips) ein Hochkant-Video.
 *
 * Die Bilder kommen fertig aus der Werkstatt (Vorlage story_foto, 1080 x 1920),
 * also mit derselben Schrift und Signatur wie jeder andere Beitrag. ffmpeg
 * setzt sie nur hintereinander: jedes Bild steht gut zwei Sekunden und wird
 * dabei langsam herangezoomt. Kein Filter, keine Effekte, keine KI.
 *
 * Braucht ffmpeg (`brew install ffmpeg`). Fehlt es, meldet `ffmpegPfad` null,
 * und der Aufrufer laesst das Reel aus - der Rest des Systems laeuft weiter.
 *
 * STAND: mit ffmpeg 9 auf dem Betriebsrechner gegen echte Fotos geprueft
 * (30.09.2026): H.264/AAC, 1080 x 1920, 30 fps, jedes Bild 2,4 s.
 */

import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { CLIP_FENSTER } from './vorlagen.mjs';

const starte = promisify(execFile);

export function ffmpegPfad(kandidaten = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']) {
  for (const k of kandidaten) if (fs.existsSync(k)) return k;
  try { return execFileSync('/usr/bin/which', ['ffmpeg'], { encoding: 'utf8' }).trim() || null; } catch { return null; }
}

/** Reihenfolge eines Baustellen-Reels: vorher -> Arbeit -> Detail -> nachher. Das Ergebnis kommt zum Schluss. */
export function reelReihenfolge(medien) {
  const rang = { vorher: 0, arbeit: 1, detail: 2, nachher: 4 };
  return [...medien].sort((a, b) => (rang[a.rolle] ?? 3) - (rang[b.rolle] ?? 3) || a.reihenfolge - b.reihenfolge);
}

/**
 * Zeitpunkt (ms) des Titelbilds im Profilraster. Ohne Angabe nimmt Instagram das
 * erste Videobild - bei den Produkt-Reels war das bis 22.12.2026 eine leere Flaeche,
 * alle elf Reels standen als leere Kacheln im Profil. Produkt-Reel: Mitte des Videos,
 * dann stehen Raumbild, Name und Preis. Baustellen-Reel: das letzte Bild, das Ergebnis.
 */
export function titelbildMs(medien, { sekunden = 2.4 } = {}) {
  const video = medien.find(m => m.art === 'video');
  if (!video) return null;
  if (video.titelbildMs) return video.titelbildMs;
  if (video.vorlage === 'reel_zoom') return 5000;
  const rahmen = medien.filter(m => m.art === 'rahmen').length;
  return rahmen ? Math.round((rahmen - 0.5) * sekunden * 1000) : null;
}

/** Gesichtete Videoclips. Technisch steht jedes Video auf "unsicher" (nicht messbar) - entscheidend ist die Sichtung. */
export function clipsVon(medien) {
  return medien.filter(m => m.art === 'video' && m.datenschutz === 'ok' && ['ok', 'unsicher'].includes(m.pruefung));
}

/** Lohnt ein Reel? Erst ab drei Bildern, und nur wenn es eine Entwicklung zeigt oder Bewegtbild dabei ist. */
export function reelMoeglich(medien) {
  const fertig = medien.some(m => m.art === 'bild' && m.rolle === 'nachher' && ['ok', 'unsicher'].includes(m.pruefung) && m.datenschutz === 'ok');
  if (fertig && clipsVon(medien).length >= 2) return true;
  const bilder = medien.filter(m => m.art === 'bild' && ['ok', 'unsicher'].includes(m.pruefung) && m.datenschutz === 'ok');
  const rollen = new Set(bilder.map(m => m.rolle).filter(Boolean));
  return bilder.length >= 3 && (rollen.has('vorher') && rollen.has('nachher'));
}

/** Laengster Ausschnitt eines Clips. Die Clips vom Handy sind meist Live-Fotos von rund zwei Sekunden. */
export const CLIP_SEKUNDEN = 4;

/**
 * Reel aus Standbildern und Clips. Ein Clip ({bild, clip}) laeuft im freien Fenster seines Rahmens
 * (Vorlage clip), ohne Ton: Stimmen und Namen von der Baustelle gehoeren nicht ins Netz.
 */
function clipArgumente(szenen, ziel, { sekunden, fps }) {
  const args = ['-y']; const filter = []; let n = 0;
  const { x, y, breite, hoehe } = CLIP_FENSTER;
  szenen.forEach((s, i) => {
    const frames = Math.round(sekunden * fps);
    if (!s.clip) {
      args.push('-i', s.bild);
      filter.push(`[${n}:v]scale=1188:2112,zoompan=z='1+0.05*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${fps},setsar=1,format=yuv420p[v${i}]`);
      n += 1;
      return;
    }
    args.push('-loop', '1', '-framerate', String(fps), '-t', String(CLIP_SEKUNDEN), '-i', s.bild, '-t', String(CLIP_SEKUNDEN), '-i', s.clip);
    filter.push(`[${n + 1}:v]setpts=PTS-STARTPTS,fps=${fps},scale=${breite}:${hoehe}:force_original_aspect_ratio=increase:flags=lanczos,crop=${breite}:${hoehe},setsar=1[c${i}]`);
    filter.push(`[${n}:v]scale=1080:1920,setsar=1[r${i}]`);
    filter.push(`[r${i}][c${i}]overlay=${x}:${y}:shortest=1,fps=${fps},format=yuv420p[v${i}]`);
    n += 2;
  });
  args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  filter.push(`${szenen.map((_, i) => `[v${i}]`).join('')}concat=n=${szenen.length}:v=1:a=0,format=yuv420p[v]`);
  args.push('-filter_complex', filter.join(';'), '-map', '[v]', '-map', `${n}:a`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-r', String(fps), '-c:a', 'aac', '-b:a', '128k', '-shortest', '-map_metadata', '-1', '-movflags', '+faststart', ziel);
  return args;
}

/** @param bilder Dateien der Standbilder; ein Clip steht als {bild: Rahmen, clip: Videodatei} in der Liste */
export function ffmpegArgumente(bilder, ziel, { sekunden = 2.4, fps = 30 } = {}) {
  if (bilder.length < 2) throw new Error('Ein Reel braucht mindestens zwei Bilder');
  if (bilder.some(b => b?.clip)) return clipArgumente(bilder.map(b => (typeof b === 'string' ? { bild: b } : b)), ziel, { sekunden, fps });
  const frames = Math.round(sekunden * fps);
  const args = ['-y'];
  // Jedes Bild genau einmal einlesen: zoompan erzeugt je EINGANGSbild d Ausgabebilder.
  // Mit "-loop 1" kaemen pro Foto Dutzende Eingangsbilder an - das erste Foto fuellte
  // dann das ganze Video und der Zoom wuechse ohne Grenze (so im ersten echten Lauf gesehen).
  for (const b of bilder) args.push('-i', b);
  // Stumme Tonspur: manche Player zeigen Videos ohne Audiospur nicht an.
  args.push('-f', 'lavfi', '-t', String(sekunden * bilder.length), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  const teile = bilder.map((_, i) => `[${i}:v]scale=1188:2112,zoompan=z='1+0.05*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${fps},setsar=1[v${i}]`);
  const kette = `${teile.join(';')};${bilder.map((_, i) => `[v${i}]`).join('')}concat=n=${bilder.length}:v=1:a=0,format=yuv420p[v]`;
  args.push('-filter_complex', kette, '-map', '[v]', '-map', `${bilder.length}:a`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-r', String(fps), '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', ziel);
  return args;
}

export async function baueReel(bilder, ziel, optionen = {}) {
  const ffmpeg = optionen.ffmpeg ?? ffmpegPfad();
  if (!ffmpeg) throw new Error('ffmpeg ist nicht installiert (brew install ffmpeg) – Reel übersprungen');
  await starte(ffmpeg, ffmpegArgumente(bilder, ziel, optionen), { timeout: 5 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 });
  return ziel;
}

/** Laenge eines Videos in ms - null, wenn ffprobe fehlt oder die Datei nicht lesbar ist. */
export function videoDauerMs(datei, { ffmpeg = ffmpegPfad() } = {}) {
  if (!ffmpeg) return null;
  try {
    const s = Number(execFileSync(path.join(path.dirname(ffmpeg), 'ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', datei], { encoding: 'utf8' }));
    return s > 0 ? Math.round(s * 1000) : null;
  } catch { return null; }
}

/** 17 x 8 Grauwerte der oberen Bildhaelfte (doppelungen.szenenSchluessel) - null, wenn das Bild nicht lesbar ist. */
export function szenenWerte(quelle, { ffmpeg = ffmpegPfad() } = {}) {
  if (!ffmpeg) return null;
  const adresse = /cdn\.shopify\.com/.test(quelle) ? `${quelle}${quelle.includes('?') ? '&' : '?'}width=400` : quelle;
  try {
    return execFileSync(ffmpeg, ['-v', 'error', '-i', adresse, '-frames:v', '1', '-vf', 'crop=iw:ih*0.45:0:0,scale=17:8:flags=area,format=gray', '-f', 'rawvideo', '-'], { timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return null; }
}
