/**
 * Karte "Liefertermin ausmachen #Bestellnummer" in der Rueckrufliste (Speditionsware direkt zum
 * Kunden, seit 04.12.2026). Drei Schritte als Abhakliste, Telefonnummer, Knopf "Terminvorschlag per
 * WhatsApp" (oeffnet nur wa.me, abgeschickt wird von Hand) und "Vorlage kopieren" fuer die E-Mail.
 * Regeln und Texte: lib/liefertermin-absprache.mjs. Gespeichert wird ueber /api/einkauf/liefertermin-absprache.
 */
import { $, esc, fmtDate, toast } from '../../kern/helfer.mjs';
import { orgSchreiben } from '../../kern/api.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { render } from '../../kern/render.mjs';
import { textDialog } from '../../bausteine/text-dialog.mjs';
import { terminNachricht, whatsappLink } from '../../lib/liefertermin-absprache.mjs';
import { kunden, telLink } from './gemeinsam.mjs';

function schritt(fertig, text) {
  return `<li class="${fertig ? 'muted' : ''}">${fertig ? '☑' : '☐'} ${text}</li>`;
}

/** Inhalt der Karte (links); Status-Knoepfe bleiben die der Rueckrufliste. */
export function terminKarteHtml(z) {
  const a = z.absprache || {};
  const s = a.schritte || {};
  const text = terminNachricht({ orderName: z.orderName, kundenname: z.kundenname, fruehestens: a.fruehestens });
  const wa = whatsappLink(z.telefon, text);
  const lesend = istNurLesend();
  return `<div>
    <div class="t">${esc(z.thema)} <span class="muted small">${esc(z.kundenname)}</span>${a.rot ? ' <span class="badge level-kritisch">seit 3 Tagen offen</span>' : ''}</div>
    <div class="m">Spedition direkt zum Kunden · bestellt ${esc(fmtDate(a.seit))}${a.lieferantTermin ? ` · Lieferant nennt ${esc(fmtDate(a.lieferantTermin))}` : ''}</div>
    <div class="tel-gross">${telLink(z.telefon)}</div>
    <ol class="termin-schritte small" style="list-style:none;padding:0;margin:6px 0">
      ${schritt(s.gefragt, `Lieferant fragen, ab wann lieferbar${a.fruehestens ? `: <b>ab ${esc(fmtDate(a.fruehestens))}</b>` : ''}`)}
      ${schritt(s.termin, `Kunden anrufen, Tag eintragen${a.termin ? `: <b>${esc(fmtDate(a.termin))}${a.zeitfenster ? `, ${esc(a.zeitfenster)}` : ''}</b>` : ''}`)}
      ${schritt(s.gemeldet, 'Termin dem Lieferanten melden')}
    </ol>
    ${z.notiz ? `<div class="small muted">Notiz: ${esc(z.notiz)}</div>` : ''}
    <div class="btn-row"${lesend ? ' hidden' : ''}>
      <button type="button" class="btn btn-sm btn-primary" data-termin-eintragen="${esc(z.bestellId)}">Eintragen…</button>
      ${wa ? `<button type="button" class="btn btn-sm" data-termin-wa="${esc(wa)}">Terminvorschlag per WhatsApp</button>` : ''}
      <button type="button" class="btn btn-sm btn-ghost" data-termin-vorlage="${esc(z.orderId)}">Vorlage kopieren</button>
    </div>
  </div>`;
}

function zeileZu(bestellId) {
  return kunden.rueckrufe?.zeilen?.find(z => z.quelle === 'liefertermin' && z.bestellId === bestellId) || null;
}

async function speichern(bestellId, body) {
  await orgSchreiben('/api/einkauf/liefertermin-absprache', { orderId: bestellId, ...body });
  // Karte und Ampel neu vom Server: dort entscheidet sich, ob sie verschwindet.
  kunden.rueckrufe = null;
  if (kunden.bestellungen) kunden.bestellungen = null;
}

function oeffneEintragen(bestellId) {
  const z = zeileZu(bestellId);
  const a = z?.absprache || {};
  $('#dialogRoot').innerHTML = `<div class="dialog-backdrop" data-close-dialog><form class="dialog" role="dialog" aria-modal="true" aria-labelledby="ltTitel" data-dialog>
    <h2 id="ltTitel">${esc(z?.thema || 'Liefertermin ausmachen')}</h2>
    <p class="small muted">${esc(z?.kundenname || '')}. Es wird nichts verschickt – nur hier vermerkt.</p>
    <div class="field"><label for="ltAb">1. Frühestens lieferbar ab (Auskunft des Lieferanten)</label><input id="ltAb" name="fruehestens" type="date" value="${esc(a.fruehestens || '')}"></div>
    <div class="field"><label for="ltTag">2. Liefertag mit dem Kunden</label><input id="ltTag" name="termin" type="date" value="${esc(a.termin || '')}"></div>
    <div class="field"><label for="ltZeit">Zeitfenster (optional)</label><input id="ltZeit" name="zeitfenster" maxlength="60" placeholder="z. B. vormittags" value="${esc(a.zeitfenster || '')}"></div>
    <div class="field"><label><input type="checkbox" name="gemeldet" ${a.gemeldet ? 'checked' : ''}> 3. Termin dem Lieferanten gemeldet</label></div>
    <p data-lt-fehler class="notice crit" role="alert" hidden></p>
    <div class="actions"><button type="button" class="btn btn-ghost" data-lt-zurueck>Letzte Änderung zurücknehmen</button><button type="button" class="btn" data-close-dialog>Abbrechen</button><button type="submit" class="btn btn-primary">Speichern</button></div>
  </form></div>`;
  const form = $('#dialogRoot form');
  form.querySelector('#ltAb').focus();
  const fehler = m => { const h = form.querySelector('[data-lt-fehler]'); h.textContent = m; h.hidden = false; };
  form.querySelector('[data-lt-zurueck]').addEventListener('click', async () => {
    try { await speichern(bestellId, { zurueck: true }); $('#dialogRoot').innerHTML = ''; toast('Letzte Änderung zurückgenommen'); render(); }
    catch (e) { fehler(e.message); }
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd = new FormData(form);
    const felder = { fruehestens: fd.get('fruehestens') || null, termin: fd.get('termin') || null, zeitfenster: fd.get('zeitfenster') || null, gemeldet: fd.get('gemeldet') === 'on' };
    form.querySelector('[type=submit]').disabled = true;
    try {
      await speichern(bestellId, { felder });
      $('#dialogRoot').innerHTML = '';
      toast(felder.termin && felder.gemeldet ? 'Termin steht und ist gemeldet – Karte erledigt' : 'Gespeichert');
      render();
    } catch (e) { fehler(e.message); form.querySelector('[type=submit]').disabled = false; }
  });
}

/** Klicks der Karte. true = erledigt. */
export function terminKarteKlick(e) {
  const ein = e.target.closest('[data-termin-eintragen]');
  if (ein) { e.preventDefault(); oeffneEintragen(ein.dataset.terminEintragen); return true; }
  const wa = e.target.closest('[data-termin-wa]');
  // Oeffnet nur WhatsApp mit fertigem Text - abschicken muss der Mitarbeiter selbst.
  if (wa) { e.preventDefault(); window.open(wa.dataset.terminWa, '_blank', 'noopener'); return true; }
  const vor = e.target.closest('[data-termin-vorlage]');
  if (vor) {
    e.preventDefault();
    const z = kunden.rueckrufe?.zeilen?.find(x => x.orderId === vor.dataset.terminVorlage);
    if (!z) return true;
    textDialog({ titel: 'Terminvorschlag an den Kunden', an: z.email || '', telefon: z.telefon || '',
      betreff: `Liefertermin für Ihre Bestellung ${z.orderName || ''}`.trim(),
      text: terminNachricht({ orderName: z.orderName, kundenname: z.kundenname, fruehestens: z.absprache?.fruehestens }) });
    return true;
  }
  return false;
}
