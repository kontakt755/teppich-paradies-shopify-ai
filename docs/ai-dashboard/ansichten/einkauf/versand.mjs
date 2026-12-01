/**
 * Dialog "An Kunden raus": welche Artikel sind im Paket, Sendungsnummer, Versandmail.
 *
 * Seit 2026-10-13 bucht "raus" die Sendung in Shopify, und Shopify schickt dem Kunden die
 * Versandmail (Inhaber, Werkbank w-079). Deshalb ist "raus" kein Ein-Klick-Schritt mehr: der
 * Dialog zeigt, was gebucht wird, und laesst einzelne Artikel weg (Teillieferung). Geoeffnet
 * aus dem Einkauf (Knopf an einer Position) und aus der Zeitleiste (Knopf am Auftrag, auch auf
 * "Heute"). Gebucht wird serverseitig (POST /api/einkauf/auftragsstatus, aktion "schritt");
 * Regeln ohne DOM in lib/versand.mjs.
 */
import { $, esc, toast } from '../../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../../kern/api.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { einkauf, kundeUndOrt, ladeStandNeu } from './auftragsfluss.mjs';
import { VERSANDDIENSTE, versandIds, versandKandidaten, vorauswahl, versandRueckmeldung, istUebergabe } from '../../lib/versand.mjs';
import { beschaffungsStand, darfWeiter, beschaffungText } from '../../lib/beschaffung.mjs';
import { shopifyAbgleichKlick } from './shopify-abgleich.mjs';
import { ratgeberKnopf } from '../kunden/gemeinsam.mjs';
import { lieferwegVon } from '../../lib/lieferweg.mjs';
import { lieferwegPlakette } from '../../bausteine/lieferweg.mjs';

// Zuletzt gewaehlter Versanddienst je Geraet - im Laden ist es fast immer derselbe.
const DIENST_SCHLUESSEL = 'tp-versanddienst';
function letzterDienst() {
  try { return localStorage.getItem(DIENST_SCHLUESSEL) || ''; } catch { return ''; }
}
function merkeDienst(dienst) {
  try { if (dienst) localStorage.setItem(DIENST_SCHLUESSEL, dienst); } catch { /* ohne Speicher eben ohne Vorschlag */ }
}

const gesetzt = v => v !== null && v !== undefined && v !== '' && v !== '–';

function artikelText(p) {
  const menge = p.kundenmenge || '';
  return `${p.titel || 'Artikel'}${gesetzt(p.farbe) ? ` · ${p.farbe}` : ''}${menge ? ` (${menge})` : ''}${p.eigenleistung ? ' – Eigenleistung' : ''}`;
}

/**
 * Oeffnet den Dialog fuer einen Auftrag.
 * @param {string} orderId
 * @param {object} [opt]
 * @param {string} [opt.lineItemId]  angeklickte Position (Einkauf) - sonst ganzer Auftrag
 * @param {string} [opt.notiz]       aus "Etwas anderes ist passiert ..." mitgebracht
 * @param {boolean} [opt.mailVorab]  Versandmail vorab an/aus; ohne Angabe wie bisher (aus bei Uebergabe/Abholung)
 * @param {Function} [opt.danach]    nach erfolgreicher Buchung, z. B. die Aufraeumliste neu laden
 */
export async function oeffneVersandDialog(orderId, { lineItemId = null, notiz = null, mailVorab = null, danach = null, nur = null } = {}) {
  if (istNurLesend()) { toast('Rolle "lesen" darf keine Aenderungen vornehmen.', 'crit'); return; }
  // Stand und Positionen koennen fehlen, wenn der Klick von "Heute" kommt.
  if (!einkauf.auftragsstatus?.positionen) {
    const d = await fetchEinkauf('/api/einkauf/auftragsstatus');
    if (d?.verfuegbar) einkauf.auftragsstatus = d;
  }
  let info = kundeUndOrt(orderId);
  if (!info.auftrag) {
    const d = await fetchEinkauf('/api/einkauf/bestellungen');
    if (d?.verfuegbar) { einkauf.bestellungen = d; info = kundeUndOrt(orderId); }
  }
  const { name, ort, auftrag } = info;
  // `nur`: der Aufrufer weiss, welche Positionen gemeint sind (Packstation: die Muster eines Umschlags).
  const kandidaten = auftrag ? versandKandidaten(auftrag, einkauf.auftragsstatus?.positionen || {}, { nur }) : [];
  // Nichts mehr offen (laut geladenem Stand): kein Buchen-Knopf - sonst setzte der Server "erledigt"
  // still zurueck auf "raus". Mit angeklickter Position bleibt es bei genau dieser einen.
  const nichtsOffen = Boolean(auftrag) && !kandidaten.length && !lineItemId;
  const geklickt = kandidaten.find(p => p.lineItemId === lineItemId) || null;
  // Angeklickt, aber nicht unter den offenen Artikeln (Stand im Browser veraltet): dann genau
  // diese eine Position - nie eine andere und nie die ganze Bestellung.
  const nurGeklickt = Boolean(lineItemId) && !geklickt;
  const position = nurGeklickt ? (auftrag?.positionen || []).find(p => p.lineItemId === lineItemId) || null : null;
  const stand = einkauf.auftragsstatus?.positionen || {};
  const status = Object.fromEntries(kandidaten.map(p => [p.lineItemId, stand[`${orderId}::${p.lineItemId}`]?.status || null]));
  // Bestaetigte Fehlmenge offen (Teil-Wareneingang): diese Artikel lehnt der Server ab. Am 19.10.
  // kam die Ablehnung erst nach dem Buchen-Klick, dreimal hintereinander, waehrend der Dialog
  // weiter denselben Knopf anbot. Jetzt steht vorher da, was fehlt, mit dem Weg zum Wareneingang.
  // Ohne Bestellmenge in den geladenen Daten entscheidet allein der Server (keine Sperre auf Verdacht).
  const gesperrt = kandidaten.filter(p => p.bestellSoll || p.bestellmenge)
    .map(p => ({ p, e: beschaffungsStand(stand[`${orderId}::${p.lineItemId}`] || null, p.bestellSoll || p.bestellmenge) }))
    .filter(x => !darfWeiter(x.e, 'raus'));
  const bereit = kandidaten.filter(p => !gesperrt.some(x => x.p.lineItemId === p.lineItemId));
  const nurGesperrt = Boolean(auftrag) && kandidaten.length > 0 && !bereit.length && !nurGeklickt;
  // Vorauswahl ueber alle offenen Artikel, damit eine Eigenleistung nicht ohne die gesperrte Ware vorab angekreuzt wird.
  // Lieferweg je Artikel (lib/lieferweg.mjs): Direktware des Herstellers ist im gemischten Auftrag nicht vorab angekreuzt.
  const wegJe = Object.fromEntries(kandidaten.map(p => [p.lineItemId, lieferwegVon(p, stand[`${orderId}::${p.lineItemId}`] || null)?.weg || null]));
  const vor = vorauswahl(kandidaten, { geklickt: geklickt?.lineItemId || null, status, weg: wegJe });
  // Muster, die jemand persoenlich vorbeibringt: keine Sendungsnummer, Mail vorab aus.
  const uebergabe = istUebergabe(geklickt ? [geklickt] : position ? [position] : kandidaten);
  // Abholung im Laden: Mail vorab aus (eine Mail "ist unterwegs" passt nicht).
  const abholung = /abhol|pick.?up|selbst/i.test(String(auftrag?.details?.versandart || ''));
  const mailAn = typeof mailVorab === 'boolean' ? mailVorab : !(uebergabe || abholung);
  const dienst = letzterDienst();
  const sperre = gesperrt.length ? `<div class="notice warn" role="status"><p><b>${nurGesperrt ? 'Noch nicht versandbereit' : 'Nicht alles ist versandbereit'}</b> – der Wareneingang ist unvollständig.</p>
      ${gesperrt.map(x => `<p>${esc(artikelText(x.p))}: ${esc(beschaffungText(x.e))}. <button type="button" class="btn btn-sm" data-beschaffung data-af-status="geliefert" data-af-order="${esc(orderId)}" data-af-item="${esc(x.p.lineItemId)}">Wareneingang ergänzen…</button></p>`).join('')}
    </div>` : '';
  // Lieferweg je Artikel (lib/lieferweg.mjs): was der Hersteller direkt schickt, liegt nicht in unserem Paket.
  const weg = p => lieferwegPlakette(lieferwegVon(p, stand[`${orderId}::${p.lineItemId}`] || null));
  const liste = nurGeklickt
    ? `<p class="small">${esc(position ? artikelText(position) : 'Dieser Artikel')}${position ? ` ${weg(position)}` : ''}</p>`
    : nurGesperrt ? ''
    : bereit.length > 1
    ? `<fieldset class="zl-wahl"><legend>Was ist in diesem Paket?</legend>
        ${bereit.map(p => `<label><input type="checkbox" name="pos" value="${esc(p.lineItemId)}"${vor.has(p.lineItemId) ? ' checked' : ''}> <span>${esc(artikelText(p))} ${weg(p)}</span></label>`).join('')}
      </fieldset>`
    : bereit.length === 1 ? `<p class="small">${esc(artikelText(bereit[0]))} ${weg(bereit[0])}</p>`
      // Stand unbekannt (Bestellung nicht geladen): der Server nimmt alles, was noch nicht raus ist.
      : nichtsOffen ? '<p class="small muted">Alle Artikel sind schon als raus eingetragen – hier ist nichts mehr zu buchen.</p>'
        : `<p class="small muted">${nur ? 'Die Muster dieses Umschlags, die noch nicht raus sind.' : 'Alle Artikel dieser Bestellung, die noch nicht raus sind.'}</p>`;
  const sendung = uebergabe ? '' : `<div class="vs-sendung">
      <div class="field"><label for="vsNummer">Sendungsnummer (optional)</label><input id="vsNummer" name="nummer" autocomplete="off" maxlength="60" placeholder="vom Paketaufkleber"></div>
      <div class="field"><label for="vsDienst">Versanddienst</label><select id="vsDienst" name="dienst"><option value="">–</option>${VERSANDDIENSTE.map(d => `<option${d === dienst ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
    </div>`;
  const wort = uebergabe ? 'übergeben' : 'verschickt';
  // Geht die Ware durch unsere Haende (Abholung, oder sie liegt schon bei uns), gehoert der
  // Kurz-Ratgeber dazu. Bei Direktversand vom Lieferanten packt niemand von uns - kein Hinweis.
  const beilegen = !nichtsOffen && !nurGesperrt && (abholung || kandidaten.some(p => status[p.lineItemId] === 'geliefert'));
  const ratgeber = beilegen && auftrag?.ratgeber?.length
    ? `<p class="small vs-ratgeber">Bitte beilegen: Ratgeber ${esc(auftrag.ratgeber.join(', '))} ${ratgeberKnopf(auftrag, orderId)}</p>` : '';
  $('#dialogRoot').innerHTML = `<div class="dialog-backdrop" data-close-dialog><form class="dialog" role="dialog" aria-modal="true" aria-labelledby="vsTitel" data-dialog>
    <h2 id="vsTitel">${uebergabe ? 'Übergeben' : 'An Kunden raus'}${auftrag?.name ? ` · ${esc(auftrag.name)}` : ''}</h2>
    ${name || ort ? `<p class="small muted">${esc([name, ort].filter(Boolean).join(' · '))}</p>` : ''}
    ${sperre}
    ${liste}
    ${ratgeber}
    ${nichtsOffen || nurGesperrt ? '' : `${sendung}
    <fieldset class="zl-wahl"><label><input type="checkbox" name="mail"${mailAn ? ' checked' : ''}> Kunde bekommt die Versandmail von Shopify</label></fieldset>
    <p class="small muted">Die Artikel werden in Shopify als versendet gebucht.</p>`}
    <p data-vs-doppelt class="notice warn" role="alert" tabindex="-1" hidden></p>
    <p data-vs-fehler class="notice crit" role="alert" tabindex="-1" hidden></p>
    <div class="actions"><button type="button" class="btn" data-close-dialog>${nichtsOffen || nurGesperrt ? 'Schließen' : 'Abbrechen'}</button>${nichtsOffen || nurGesperrt ? '' : `<button type="submit" class="btn btn-primary">Als ${wort} buchen</button>`}</div>
  </form></div>`;
  const form = $('#dialogRoot form');
  ((nurGesperrt && form.querySelector('[data-beschaffung]')) || form.querySelector('#vsNummer') || form.querySelector('[type=submit]') || form.querySelector('[data-close-dialog].btn'))?.focus();
  // Sendungsnummer schon an einer anderen Bestellung (Server: 409 doppelteSendung): erst nach
  // ausdruecklicher Bestaetigung buchen. Eine geaenderte Nummer wird wieder normal geprueft.
  let bestaetigteNummer = null;
  const doppelt = form.querySelector('[data-vs-doppelt]');
  const knopfText = form.querySelector('[type=submit]')?.textContent || '';
  form.querySelector('#vsNummer')?.addEventListener('input', () => {
    if (bestaetigteNummer === null) return;
    bestaetigteNummer = null; doppelt.hidden = true;
    form.querySelector('[type=submit]').textContent = knopfText;
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const daten = new FormData(form);
    if (nichtsOffen || nurGesperrt) return;
    // Angeklickte Position, die im geladenen Stand fehlt: genau diese eine, nie die ganze Bestellung.
    const ids = versandIds({ nurGeklickt, lineItemId, bereit, gewaehlt: daten.getAll('pos').map(String), nur });
    if (ids && !ids.length) { toast('Bitte mindestens einen Artikel ankreuzen.', 'warn'); return; }
    const nummer = String(daten.get('nummer') || '').trim();
    const gewaehlt = String(daten.get('dienst') || '');
    const rumpf = { aktion: 'schritt', orderId, schritt: 'raus', notiz: notiz || null,
      versand: { sendungsnummer: nummer || null, versanddienst: nummer ? gewaehlt || null : null, benachrichtigen: daten.get('mail') === 'on',
        ...(nummer && bestaetigteNummer === nummer ? { trotzDoppelt: true } : {}) } };
    if (ids) rumpf.lineItemIds = ids;
    const knopf = form.querySelector('[type=submit]');
    const text = knopf.textContent;
    knopf.disabled = true;
    knopf.textContent = 'Wird gebucht …';
    let antwort;
    try {
      antwort = await orgSchreiben('/api/einkauf/auftragsstatus', rumpf);
    } catch (e) {
      const d = e.daten?.doppelteSendung;
      if (e.status === 409 && d) {
        // Nichts gespeichert, nichts gebucht: der Server hat vor dem ersten Schreiben abgelehnt.
        bestaetigteNummer = nummer;
        doppelt.innerHTML = `<b>Diese Sendungsnummer ist schon vergeben.</b> ${esc(d.nummer)} steht bereits an ${esc(d.bestellungen.join(', '))}. Jedes Paket hat seine eigene Nummer – bitte mit dem Paketaufkleber vergleichen und die Nummer korrigieren. Nur wenn wirklich beide Bestellungen im selben Paket sind: „Trotzdem buchen“.`;
        doppelt.hidden = false; doppelt.focus();
        knopf.disabled = false;
        knopf.textContent = 'Trotzdem buchen';
        return;
      }
      // Der Server setzt erst den Schritt und bucht dann; ohne Antwort ist beides offen.
      // Der Grund bleibt im Dialog stehen - ein Toast war weg, bevor jemand ihn las.
      toast(`Nicht gespeichert: ${e.message}`, 'crit');
      const fehler = form.querySelector('[data-vs-fehler]');
      fehler.textContent = `Nicht gespeichert: ${e.message}`; fehler.hidden = false; fehler.focus();
      knopf.disabled = false;
      knopf.textContent = text;
      return;
    }
    $('#dialogRoot').innerHTML = '';
    if (nummer) merkeDienst(gewaehlt);
    const r = versandRueckmeldung(`Als ${wort} eingetragen`, antwort.shopify);
    toast(r.text, r.ton, { dauer: r.ton ? 9000 : 5000 });
    await ladeStandNeu();
    if (danach) await danach();
  });
}

/** Misslungene Versandbuchung nachholen (Knopf an Zeitleiste bzw. Einkaufsposition). */
async function nachholen(knopf) {
  if (istNurLesend()) return;
  knopf.disabled = true;
  try {
    const j = await orgSchreiben('/api/einkauf/auftragsstatus', { aktion: 'versandNachholen', orderId: knopf.dataset.versandNachholen });
    const ok = ['gebucht', 'bereits'].includes(j.shopify?.status);
    toast(j.shopify?.meldung || 'Erledigt', ok ? '' : 'crit', { dauer: ok ? 5000 : 9000 });
  } catch (e) {
    toast(`Nicht nachgeholt: ${e.message}`, 'crit');
  }
  await ladeStandNeu();
}

/**
 * Klicks dieses Moduls: "Als raus zum Kunden markieren"/"Als verschickt markieren" an einer
 * Einkaufsposition oeffnet den Dialog (vor einkaufKlickStatus verteilt), "Nachholen" bucht neu.
 * Gibt true zurueck, wenn der Klick damit erledigt ist.
 */
export function versandKlick(e) {
  const knopf = e.target.closest('[data-versand-nachholen]');
  if (knopf) { e.preventDefault(); nachholen(knopf); return true; }
  if (shopifyAbgleichKlick(e)) return true;
  const raus = e.target.closest('[data-af-set][data-af-status="raus"]');
  if (raus) { e.preventDefault(); oeffneVersandDialog(raus.dataset.afOrder, { lineItemId: raus.dataset.afItem || null, nur: raus.dataset.afNur ? JSON.parse(raus.dataset.afNur) : null }); return true; }
  return false;
}
