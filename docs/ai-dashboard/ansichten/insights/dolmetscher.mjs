/**
 * Karte "WhatsApp-Dolmetscher" (eigene Seite #/dolmetscher, nur Inhaber, nur lesend).
 *
 * Der Dienst gibt Auftraege der Verkaeufer an den Abholer weiter (Deutsch und Tuerkisch) und uebersetzt
 * dessen Antwort zurueck. Die Karte sagt in drei Zeilen, ob das klappt: laeuft der Dienst, was ging zuletzt
 * hin und her, und haben die beiden WhatsApp-Vorlagen bei Meta ihre Freigabe. Auffaellig wird nur, was nicht stimmt.
 * Daten: GET /api/dolmetscher/stand (Aufbereitung in lib/dolmetscher.mjs).
 */
import { state } from '../../kern/zustand.mjs';
import { esc, fmtDateTime } from '../../kern/helfer.mjs';
import { fetchEinkauf } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';

export const dolmetscher = { daten: null, laedt: false, geladenAm: 0 };

/** Das Protokoll aendert sich im Lauf des Tages: nach 2 Minuten beim naechsten Zeichnen neu holen. */
const NEU_NACH_MS = 120_000;

export function ensureDolmetscher() {
  if (dolmetscher.laedt) return;
  if (dolmetscher.daten && Date.now() - dolmetscher.geladenAm < NEU_NACH_MS) return;
  dolmetscher.laedt = true;
  fetchEinkauf('/api/dolmetscher/stand').then(d => {
    dolmetscher.daten = d; dolmetscher.laedt = false; dolmetscher.geladenAm = Date.now();
    if (state.route.view === 'dolmetscher') render();
  });
}

const TON_BADGE = { ok: 'plain', neutral: 'plain', warn: 'gap', crit: 'p0' };

function vorgangZeile(v) {
  const art = v.art === 'auftrag' ? 'Auftrag' : v.art === 'antwort' ? `Antwort${v.sprache ? ` (${v.sprache})` : ''}` : 'Störung';
  const ergebnis = v.ok
    ? '<span class="muted">zugestellt</span>'
    : `<span class="warnc">${esc(v.grund || 'Nicht zugestellt.')}</span>`;
  return `<tr>
    <td data-l="Zeit" class="small">${esc(fmtDateTime(v.zeit))}</td>
    <td data-l="Art">${esc(art)}</td>
    <td data-l="Wer">${v.person ? esc(v.person) : '<span class="muted">–</span>'}</td>
    <td data-l="Text">${v.text ? esc(v.text) : '<span class="muted">–</span>'}</td>
    <td data-l="Ergebnis">${ergebnis}</td>
  </tr>`;
}

export function dolmetscherKarte() {
  const kopf = (rechts = '') => `<div class="card-head"><h2>WhatsApp-Dolmetscher</h2><span class="more muted">${rechts}</span></div>`;
  const d = dolmetscher.daten;
  if (!d) return `<section class="card span-2">${kopf()}<div class="empty">${dolmetscher.laedt ? 'Lade …' : 'Nicht verfügbar.'}</div></section>`;
  if (d.fehler === true || (d.verfuegbar === false && d.hinweis)) return `<section class="card span-2">${kopf()}${stoerungState(d, 'Die Angaben zum Dolmetscher')}</section>`;

  const laeuft = d.dienst?.zustand === 'laeuft';
  const unbekannt = d.dienst?.zustand === 'unbekannt';
  // Nur wenn der Dienst nicht laeuft, wird es laut: dann kommen keine Auftraege beim Abholer an.
  const dienst = laeuft ? ''
    : unbekannt
      ? `<p class="notice warn" role="status" style="margin:0 0 12px">Ob der Dienst läuft, lässt sich gerade nicht feststellen.</p>`
      : `<p class="notice crit" role="status" style="margin:0 0 12px"><b>Der Dolmetscher läuft nicht.</b> ${esc(d.dienst?.text || '')}. Aufträge der Verkäufer kommen beim Abholer nicht an. Der Inhaber sagt Claude im Chat Bescheid („Dolmetscher läuft nicht“).</p>`;

  const vorlagen = d.vorlagen?.length
    ? `<p class="small" style="margin:0 0 12px">WhatsApp-Vorlagen bei Meta: ${d.vorlagen.map(v => `${esc(v.titel)} <span class="badge ${TON_BADGE[v.ton] || 'plain'}">${esc(v.text)}</span>`).join(' · ')}</p>`
    : '';

  let inhalt;
  if (d.fehler) inhalt = `<p class="notice warn" role="status">${esc(d.fehler)}</p>`;
  else if (!d.vorgaenge?.length) inhalt = emptyState('Noch keine Vorgänge.', 'Sobald ein Verkäufer dem Abholer einen Auftrag schreibt, steht er hier.');
  else {
    inhalt = `<div class="table-scroll"><table class="tasks compact">
      <thead><tr><th>Zeit</th><th>Art</th><th>Wer</th><th>Text auf Deutsch</th><th>Ergebnis</th></tr></thead>
      <tbody>${d.vorgaenge.map(vorgangZeile).join('')}</tbody></table></div>
      ${d.unlesbar ? `<p class="small muted" style="margin:8px 0 0">${d.unlesbar} unlesbare Zeile${d.unlesbar === 1 ? '' : 'n'} im Protokoll übersprungen.</p>` : ''}`;
  }
  const rechts = laeuft ? 'Dienst läuft' : '';
  return `<section class="card span-2">${kopf(rechts)}${dienst}${vorlagen}${inhalt}</section>`;
}
