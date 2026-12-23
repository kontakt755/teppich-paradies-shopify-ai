/**
 * "NICHT bestellen - wir warten auf Antwort": grosser Hinweis oben auf jeder Seite, solange eine Bestellung
 * angefragt ist (operations/lib/bestell-warten.mjs), dazu die Dialoge zum Vermerken und Freigeben.
 */
import { $, esc, fmtDateTime } from '../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { istNurLesend } from '../kern/sitzung.mjs';
import { state } from '../kern/zustand.mjs';

const ENDPUNKT = '/api/einkauf/bestell-warten';
const VORSCHLAG = 'Angefragt: Zuschnitt von der Rolle oder fertig gekettelt direkt – warte auf Antwort.';
let stand = null, geladen = 0, laedt = false;

export function zeichneBestellWarten() {
  const box = $('#bestellWarten');
  if (!box || state.capabilities.mode !== 'local') { if (box) box.hidden = true; return; }
  if (!laedt && Date.now() - geladen > 60_000) void lade();
  const faelle = stand?.faelle || [];
  box.hidden = !faelle.length && stand?.verfuegbar !== false;
  if (box.hidden) return;
  box.innerHTML = stand.verfuegbar === false ? `<div class="bw-karte"><strong>Achtung vor dem Bestellen:</strong> ${esc(stand.hinweis || '„Noch nicht bestellen“ konnte nicht geladen werden.')}</div>`
    : faelle.map(f => `<div class="bw-karte" role="alert"><div>
      <strong>NICHT bestellen: ${esc(f.orderName)}</strong>
      <p>${esc(f.text)}</p>
      <p class="small">Vermerkt ${esc(fmtDateTime(f.seit))}${f.von ? ` von ${esc(f.von)}` : ''}</p></div>
      <div class="bw-knoepfe"><a class="btn btn-sm" href="#/kunden?${esc(new URLSearchParams({ tab: 'bestellungen', bfilter: 'alle', bq: f.orderName }).toString())}">Bestellung ansehen</a>
      ${istNurLesend() ? '' : `<button type="button" class="btn btn-sm" data-bw-frei="${esc(f.orderId)}">Antwort ist da – wieder bestellen</button>`}</div></div>`).join('');
}

async function lade() {
  laedt = true;
  const d = await fetchEinkauf(ENDPUNKT);
  geladen = Date.now(); laedt = false;
  // Aeltere Dienstversion ohne Endpunkt: kein Hinweis statt Fehlalarm.
  stand = d.status === 404 ? { verfuegbar: true, faelle: [] } : { ...d, verfuegbar: d.verfuegbar !== false, faelle: d.faelle || [] };
  zeichneBestellWarten();
}

function dialog(orderId, aktion) {
  const setzen = aktion === 'setzen';
  $('#dialogRoot').innerHTML = `<div class="dialog-backdrop" data-close-dialog><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="bwTitel" data-dialog>
    <h2 id="bwTitel">${setzen ? 'Angefragt – noch nicht bestellen' : 'Antwort ist da – wieder bestellen?'}</h2>
    ${setzen ? `<div class="field"><label for="bwText">Worauf warten wir? (alle sehen das)</label><textarea id="bwText" rows="3" maxlength="300">${esc(VORSCHLAG)}</textarea></div>`
      : '<p>Der rote Hinweis verschwindet und die Bestellung kann wieder bestellt werden.</p>'}
    <p class="notice crit" id="bwFehler" role="alert" hidden></p>
    <div class="actions"><button type="button" class="btn" data-close-dialog>Abbrechen</button>
      <button type="button" class="btn btn-primary" id="bwOk">${setzen ? 'Vermerken' : 'Wieder bestellen'}</button></div>
  </div></div>`;
  $('#bwOk').addEventListener('click', async e => {
    e.target.disabled = true;
    try {
      await orgSchreiben(ENDPUNKT, { aktion, orderId, ...(setzen ? { text: $('#bwText').value } : {}) });
      // Alle Ansichten halten eigene Datenstaende; neu laden ist der sichere Weg, damit keine den alten zeigt.
      location.reload();
    } catch (err) {
      e.target.disabled = false;
      const f = $('#bwFehler'); f.textContent = err.message; f.hidden = false;
    }
  });
  $(setzen ? '#bwText' : '#bwOk').focus();
}

export function bestellWartenKlick(e) {
  const setzen = e.target.closest('[data-bw-setzen]');
  const frei = e.target.closest('[data-bw-frei]');
  if (!setzen && !frei) return;
  e.preventDefault();
  if (!istNurLesend()) dialog((setzen || frei).dataset[setzen ? 'bwSetzen' : 'bwFrei'], setzen ? 'setzen' : 'aufheben');
}
