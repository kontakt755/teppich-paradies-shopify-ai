/**
 * Ansicht "Forderungen" (#/forderungen): offene Rechnungen und Zahlungsabgleich.
 * Nur lesend. Datenquelle ist ein Adapter (lib/forderungen.mjs); solange Bank und
 * Lexware nicht angebunden sind, zeigt die Ansicht klar gekennzeichnete Beispieldaten.
 */
import { esc } from '../kern/helfer.mjs';
import { emptyState } from '../bausteine/karten.mjs';
import { ladeQuelle, auswerten } from '../lib/forderungen.mjs';

const euro = n => Number(n).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const datum = d => String(d).split('-').reverse().join('.');

export function viewForderungen(heute = new Date()) {
  const kopf = `<div class="page-head"><div><h1>Forderungen</h1>
    <p class="sub">Offene Rechnungen und eingegangene Zahlungen im Abgleich. Nur zum Nachsehen.</p></div></div>`;
  const e = auswerten(ladeQuelle('beispiel', heute), heute);
  if (e.fehler) return kopf + emptyState(e.fehler, '');
  const hinweis = e.beispiel ? `<div class="empty fo-beispiel" role="note"><b>Beispieldaten</b> – erfunden, keine echten Kunden. Bank und Lexware sind noch nicht angebunden.</div>` : '';
  const band = `<div class="band">
    <a class="${e.summen.offen ? 'warn' : 'zero'}"><span class="n">${esc(euro(e.summen.offen))}</span><span class="l">offen (${e.offen.length})</span></a>
    <a class="${e.summen.ueberfaellig ? 'warn' : 'zero'}"><span class="n">${esc(euro(e.summen.ueberfaellig))}</span><span class="l">überfällig (${e.ueberfaellig.length})</span></a>
    <a class="${e.unzugeordnet.length ? 'warn' : 'zero'}"><span class="n">${esc(euro(e.summen.unzugeordnet))}</span><span class="l">Zahlungen ohne Rechnung (${e.unzugeordnet.length})</span></a></div>`;
  const offen = e.offen.length ? `<div class="table-scroll"><table class="tasks compact"><thead><tr><th>Kunde</th><th>Rechnung</th><th>Betrag</th><th>Fällig</th></tr></thead><tbody>
    ${e.offen.map(f => `<tr><td data-l="Kunde"><div class="cell-title">${esc(f.kunde)}</div></td><td data-l="Rechnung" class="mono">${esc(f.rechnung)}</td><td data-l="Betrag">${esc(euro(f.betrag))}</td>
      <td data-l="Fällig">${esc(datum(f.faellig))}${f.tage > 0 ? ` <b class="fo-ueber">${f.tage} Tage überfällig</b>` : ' <span class="muted small">noch nicht fällig</span>'}</td></tr>`).join('')}</tbody></table></div>`
    : emptyState('Keine offenen Forderungen.', '');
  const frei = e.unzugeordnet.length ? `<section class="card"><div class="card-head"><h2>Zahlungen ohne passende Rechnung</h2></div><div class="table-scroll"><table class="tasks compact"><thead><tr><th>Von</th><th>Betrag</th><th>Datum</th><th>Verwendungszweck</th></tr></thead><tbody>
    ${e.unzugeordnet.map(z => `<tr><td data-l="Von">${esc(z.wer)}</td><td data-l="Betrag">${esc(euro(z.betrag))}</td><td data-l="Datum">${esc(datum(z.datum))}</td><td data-l="Verwendungszweck" class="small muted">${esc(z.verwendungszweck)}</td></tr>`).join('')}</tbody></table></div></section>` : '';
  const bez = e.bezahlt.length ? `<p class="small muted">${e.bezahlt.length} Rechnung(en) per Zahlung zugeordnet: ${esc(e.bezahlt.map(f => f.rechnung).join(', '))}.</p>` : '';
  return `${kopf}${hinweis}${band}<section class="card"><div class="card-head"><h2>Offene Forderungen</h2></div>${offen}</section>${frei}${bez}
    <p class="small muted">Quelle: ${esc(e.quelle)}.</p>`;
}
