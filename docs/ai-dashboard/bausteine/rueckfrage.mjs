import { $, esc } from '../kern/helfer.mjs';

/**
 * Rueckfrage, bei der "Abbrechen" die Vorgabe ist: der Knopf hat den Fokus, Enter und Escape brechen ab, ein Klick daneben
 * auch. Bestaetigt wird nur mit einem bewussten Klick auf den zweiten Knopf. window.confirm legt den Fokus auf "OK" - ein
 * zweites Enter nach dem Klick, der die Frage ausloeste, bestaetigte sie (Pruefung PR 3549).
 * Liefert true fuer "Trotzdem …". Ohne Dialogflaeche (oder solange dort schon ein Dialog steht) bleibt window.confirm.
 */
export function rueckfrage(text, { ja = 'Trotzdem', titel = 'Bitte erst prüfen' } = {}) {
  const root = $('#dialogRoot');
  if (!root || root.children.length) return Promise.resolve(window.confirm(`${text}\n\n${ja}?`));
  return new Promise(fertig => {
    let offen = true;
    // Fokus vorher (etwa "Senden"): nach der Antwort wieder dorthin, sonst steht er nirgends (Pruefung PR 3553).
    const vorher = document.activeElement;
    const beende = antwort => {
      if (!offen) return;
      offen = false;
      beobachter?.disconnect();
      root.removeEventListener('keydown', taste);
      root.removeEventListener('click', klick);
      globalThis.removeEventListener?.('hashchange', weg);
      globalThis.removeEventListener?.('popstate', weg);
      root.innerHTML = '';
      if (vorher?.isConnected !== false) vorher?.focus?.();
      fertig(antwort);
    };
    // Seitenwechsel (Zurueck-Taste, anderer Bereich): die Frage schliesst, es gilt "Abbrechen".
    const weg = () => beende(false);
    const taste = e => {
      // Gehaltenes Enter (Tastenwiederholung) entscheidet nichts: sonst ging die Frage auf und gleich wieder zu.
      if (e.repeat && e.key === 'Enter') { e.preventDefault(); return; }
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); beende(false); return; }
      // Fokus bleibt in der Frage: Tab springt nur zwischen den beiden Knoepfen.
      if (e.key === 'Tab') { e.preventDefault(); const knoepfe = [...root.querySelectorAll('[data-rueckfrage]')]; const i = knoepfe.indexOf(document.activeElement); knoepfe[(i + (e.shiftKey ? knoepfe.length - 1 : 1)) % knoepfe.length]?.focus(); }
    };
    const klick = e => {
      const knopf = e.target.closest('[data-rueckfrage]');
      if (knopf) beende(knopf.dataset.rueckfrage === 'ja');
      else if (!e.target.closest('.dialog')) beende(false);
    };
    root.innerHTML = `<div class="dialog-backdrop"><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="rfTitel" aria-describedby="rfText">
      <h2 id="rfTitel">${esc(titel)}</h2>
      <p id="rfText">${esc(text).replace(/\n/g, '<br>')}</p>
      <div class="actions"><button type="button" class="btn btn-primary" data-rueckfrage="nein">Abbrechen</button>
        <button type="button" class="btn" data-rueckfrage="ja">${esc(ja)}</button></div>
    </div></div>`;
    root.addEventListener('keydown', taste);
    root.addEventListener('click', klick);
    globalThis.addEventListener?.('hashchange', weg);
    globalThis.addEventListener?.('popstate', weg);
    // Leert jemand anderes die Flaeche (Escape ausserhalb), gilt das ebenfalls als Abbrechen.
    const beobachter = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (!root.children.length) beende(false); }) : null;
    beobachter?.observe(root, { childList: true });
    root.querySelector('[data-rueckfrage="nein"]')?.focus();
  });
}
