/**
 * Sprachnachricht lokal abschreiben (Inhaber 04.12.2026): Telegram-Sprachnachrichten (OGG/Opus) mit
 * ffmpeg nach WAV 16 kHz und mit whisper.cpp (`whisper-cli`, Modell ~/.cache/whisper/ggml-small.bin)
 * auf Deutsch in Text. Alles bleibt auf dem Mac, kein Dienst im Netz, keine Kosten.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const finde = (namen) => namen.find(p => fs.existsSync(p)) || null;
export const FFMPEG = () => finde(['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']);
export const WHISPER = () => finde(['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli']);
export const MODELL = () => finde([path.join(os.homedir(), '.cache', 'whisper', 'ggml-small.bin')]);

/** @returns {{ ok: true, text } | { ok: false, grund }} */
export function abschreiben(bytes, { ausfuehren = execFileSync } = {}) {
  const ffmpeg = FFMPEG(); const whisper = WHISPER(); const modell = MODELL();
  if (!ffmpeg || !whisper || !modell) return { ok: false, grund: 'Spracherkennung auf dem Mac nicht eingerichtet' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-sprache-'));
  try {
    const ein = path.join(dir, 'ein.ogg'); const wav = path.join(dir, 'ein.wav');
    fs.writeFileSync(ein, bytes, { mode: 0o600 });
    ausfuehren(ffmpeg, ['-loglevel', 'error', '-y', '-i', ein, '-ar', '16000', '-ac', '1', wav], { timeout: 60_000, stdio: 'ignore' });
    const out = String(ausfuehren(whisper, ['-m', modell, '-l', 'de', '-nt', '-np', '-f', wav], { timeout: 180_000, maxBuffer: 1 << 20, stdio: ['ignore', 'pipe', 'ignore'] }));
    const text = out.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    return text ? { ok: true, text } : { ok: false, grund: 'nichts verstanden' };
  } catch (e) {
    return { ok: false, grund: `Abschreiben fehlgeschlagen (${String(e?.message || e).split('\n')[0].slice(0, 80)})` };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
