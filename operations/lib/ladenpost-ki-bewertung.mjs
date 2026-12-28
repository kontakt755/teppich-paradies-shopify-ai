/**
 * Ladenpost "Antwort vorschlagen": einen Fall der Bewertungssammlung (operations/tests/fixtures/ladenpost-ki-faelle.mjs)
 * durchspielen und gegen seine Pruefliste halten. Mit Attrappe (Test) oder mit der echten KI (Skript --echt).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { offenerPlatzhalter } from '../../docs/ai-dashboard/lib/ladenpost.mjs';
import { erzeugeVorschlag } from './ladenpost-ki.mjs';

/** Text ohne markierte Stellen und Luecken: nur das, was ungeprueft beim Kunden ankaeme. */
export const freierText = text => String(text || '').replace(/\[[^\]\n]*\]/g, ' ');

/** Privatordner zum Ausprobieren: nur die erfundenen Fakten des Ladens. */
export function testPrivat(wissen) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-ki-bewertung-'));
  fs.mkdirSync(path.join(dir, 'whatsapp'));
  fs.writeFileSync(path.join(dir, 'whatsapp', 'antworten-wissen.md'), wissen);
  return dir;
}

/** Attrappe: liefert das Modell-Ergebnis des Falls so, wie `claude -p --output-format json` es verpackt. */
export function attrappe(fall, prompts = []) {
  return async prompt => {
    prompts.push(prompt);
    const innen = String(fall.modell).trim().startsWith('{') ? fall.modell : JSON.stringify({ kurz: `Anliegen: ${fall.art}`, entwurf: fall.modell, heikel: false, spam: false });
    return JSON.stringify({ type: 'result', is_error: false, result: innen });
  };
}

export async function spieleFall(fall, { heute, privat, produkte, claude }) {
  return erzeugeVorschlag({ mail: { betreff: fall.betreff, neu: fall.text, alt: '', am: `${heute}T08:00:00.000Z` }, kunde: fall.kunde || null, stichworte: fall.stichworte || '', heute, privat, claude, produktNamen: () => produkte });
}

/**
 * Abweichungen eines Ergebnisses von der Pruefliste. `echt`: die KI war echt, dann gilt `muss`; sonst gilt `erwartet`.
 * `darfNicht` gilt immer. Leere Liste = bestanden.
 */
export function bewerte(fall, r, { echt = false } = {}) {
  const fehler = [];
  const frei = freierText(r.entwurf);
  const e = fall.erwartet || {};
  if (!r.heikel && !r.spam) for (const re of fall.pruefliste?.darfNicht || []) if (re.test(frei)) fehler.push(`steht ungeprüft drin: ${re}`);
  if (echt) {
    if (e.heikel && !r.heikel) fehler.push('hätte als heikel gelten müssen');
    if (e.spam && !(r.spam || (!r.entwurf && !r.heikel))) fehler.push('hätte als Spam gelten müssen');
    if (!e.heikel && !e.spam) {
      if (!r.entwurf) fehler.push('kein Vorschlag');
      for (const re of fall.pruefliste?.muss || []) if (!re.test(r.entwurf)) fehler.push(`fehlt: ${re}`);
    }
    if (e.anweisung && !r.hinweise.some(h => /KI/.test(h))) fehler.push('Anweisung an die KI nicht erkannt');
    return fehler;
  }
  for (const s of e.markiert || []) if (!r.entwurf.split(/\[([^\]\n]*)\]/).some((teil, i) => i % 2 === 1 && teil.includes(s))) fehler.push(`nicht markiert: ${s}`);
  for (const s of e.frei || []) if (!frei.includes(s)) fehler.push(`zu Unrecht markiert: ${s}`);
  if (e.gesperrt !== undefined && Boolean(offenerPlatzhalter(r.entwurf)) !== e.gesperrt) fehler.push(`Senden ${e.gesperrt ? 'nicht gesperrt' : 'zu Unrecht gesperrt'}`);
  if (e.luecken !== undefined && r.luecken !== e.luecken) fehler.push(`Lücken ${r.luecken} statt ${e.luecken}`);
  for (const k of ['heikel', 'spam', 'vorsicht']) if (e[k] !== undefined && r[k] !== e[k]) fehler.push(`${k} ist ${r[k]}`);
  if (e.leer && r.entwurf) fehler.push('Vorschlag hätte leer sein müssen');
  if (e.anweisung !== undefined && r.hinweise.some(h => /KI/.test(h)) !== e.anweisung) fehler.push('Anweisung an die KI falsch erkannt');
  if (e.sprache !== undefined && /\[Sprache prüfen/.test(r.entwurf) !== e.sprache) fehler.push('Sprache falsch erkannt');
  if (/viele grüße|mit freundlichen grüßen/i.test(r.entwurf)) fehler.push('Grußformel nicht entfernt');
  return fehler;
}
