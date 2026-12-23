/**
 * Zeile "Kundenanliegen" oben auf "Heute" (23.12.2026): je Art eine Zahl, die in die Liste fuehrt. Zahlen
 * aus lib/kundenanliegen.mjs. 0 faellt weg (eine Zahl soll auffallen, wenn sie da ist); laedt eine Quelle
 * noch, steht "…" - nie eine erfundene 0. Ist alles geladen und nichts offen, sagt die Zeile das.
 */
import { esc } from '../../kern/helfer.mjs';

export function kundenanliegenZeile(eintraege = []) {
  const laedt = eintraege.some(e => e.n === null);
  const offen = eintraege.filter(e => e.n > 0);
  const inhalt = offen.length
    ? offen.map(e => `<a class="ka-zahl ${esc(e.ton)}" href="${esc(e.href)}" data-anliegen="${esc(e.id)}">${esc(e.wort(e.n))}</a>`).join('')
    : `<span class="muted">${laedt ? 'wird geladen …' : 'nichts offen'}</span>`;
  return `<nav class="kundenanliegen" aria-label="Kundenanliegen"><span class="ka-titel">Kundenanliegen</span>${inhalt}${offen.length && laedt ? '<span class="muted">…</span>' : ''}</nav>`;
}
