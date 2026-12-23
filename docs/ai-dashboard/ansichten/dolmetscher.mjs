/**
 * Ansicht "Dolmetscher" (#/dolmetscher): Kollegen schreiben dem Abholer direkt eine Nachricht.
 *
 * Alle Kollegen haben denselben Login, deshalb waehlt man oben, VON WEM die Nachricht ist (Liste und Name des Abholers
 * kommen vom Server aus den privaten Stammdaten, nie aus dem Repository). Das Dashboard legt die Nachricht nur in den
 * Postausgang; verschickt, auf Deutsch und Tuerkisch gekuerzt und mit Antwort-Zuordnung wird sie vom Dolmetscher-Dienst
 * (operations/scripts/whatsapp-dolmetscher.mjs). Darunter steht der Verlauf: Zeit, Von, Text, zugestellt oder Fehler,
 * und die uebersetzte Antwort des Abholers. Die technische Karte zum Dienst (Meta-Vorlagen, Dienstzustand) sieht nur der Inhaber.
 *
 * Daten: GET /api/dolmetscher/verlauf, Senden: POST /api/dolmetscher/senden (Regeln: operations/lib/dolmetscher-postausgang.mjs).
 * Das Formular wird beim Nachladen nie neu gezeichnet (sonst ginge der Text beim Tippen verloren): nur Status und Verlauf.
 */
import { state } from '../kern/zustand.mjs';
import { $, esc, fmtDateTime, toast } from '../kern/helfer.mjs';
import { istNurLesend } from '../kern/sitzung.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { emptyState, stoerungState } from '../bausteine/karten.mjs';
import { dolmetscherKarte, ensureDolmetscher } from './insights/dolmetscher.mjs';

/** Zustand der Seite; `id` ist die Wiederholungs-ID der aktuellen Nachricht (gleiche ID = nie doppelt gesendet). */
export const dm = { daten: null, laedt: false, geladenAm: 0, sendet: false, id: null, von: '', text: '', meldung: null, timer: null };

const VON_SCHLUESSEL = 'tp-dolmetscher-von';
const NEU_NACH_MS = 5_000;
/** Wartet eine Nachricht noch auf den Dienst, schauen wir oefter nach. */
const TAKT_WARTET_MS = 5_000;
const TAKT_RUHIG_MS = 20_000;

const istInhaber = () => { const rolle = state.session?.benutzer?.rolle; return !rolle || rolle === 'inhaber'; };

const gemerkterName = () => { try { return localStorage.getItem(VON_SCHLUESSEL) || ''; } catch { return ''; } };
const merkeName = name => { try { localStorage.setItem(VON_SCHLUESSEL, name); } catch { /* ohne Speicher muss man den Namen jedes Mal waehlen */ } };

function neueId() {
  try { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); } catch { /* unsicherer Kontext */ }
  return Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
}

/** Holt den Verlauf; zeichnet nur Status und Verlauf neu, nie das Formular. */
export function ladeVerlauf({ erzwingen = false } = {}) {
  if (dm.laedt) return Promise.resolve();
  if (!erzwingen && dm.daten && Date.now() - dm.geladenAm < NEU_NACH_MS) return Promise.resolve();
  dm.laedt = true;
  return fetchEinkauf('/api/dolmetscher/verlauf').then(d => {
    const erstes = !dm.daten;
    dm.laedt = false; dm.geladenAm = Date.now();
    // Eine kurze Stoerung (Dienst startet neu) wirft einen guten Stand nicht weg; beim ersten Laden zeigt sie sich.
    if (d?.fehler && dm.daten && !dm.daten.fehler) return;
    dm.daten = d;
    if (state.route.view !== 'dolmetscher') return;
    // Erster Stand (oder Wechsel zwischen Stoerung und Normalbetrieb): ganze Seite, sonst nur die beiden Bereiche.
    if (erstes || !$('#dmVerlauf')) render(); else zeichneVerlauf();
  });
}

function zeichneVerlauf() {
  const s = $('#dmStatus'); const v = $('#dmVerlauf'); const k = $('#dmSenden');
  if (s) s.innerHTML = statusHtml(dm.daten);
  if (v) v.innerHTML = verlaufHtml(dm.daten);
  if (k) k.disabled = dm.sendet || !darfSenden(dm.daten);
}

/** Nachladen, solange die Seite offen ist: alle 20 s, bei wartenden Nachrichten alle 5 s. */
function planeAuffrischen() {
  if (dm.timer) return;
  const warte = dm.daten?.wartend ? TAKT_WARTET_MS : TAKT_RUHIG_MS;
  dm.timer = setTimeout(async () => {
    dm.timer = null;
    if (state.route.view !== 'dolmetscher') return; // Seite verlassen: kein Nachladen im Hintergrund
    if (!document.hidden) await ladeVerlauf({ erzwingen: true });
    planeAuffrischen();
  }, warte);
}

const darfSenden = d => Boolean(d?.verfuegbar) && !istNurLesend() && !['nicht-geladen', 'gestoppt'].includes(d?.dienst?.zustand);

// -- Darstellung ----------------------------------------------------------------

/** Hinweise ueber dem Formular: nur, was vom Normalfall abweicht. */
export function statusHtml(d) {
  if (!d || d.fehler) return '';
  const abholer = esc(d.rufname || 'den Abholer');
  const teile = [];
  if (!d.verfuegbar) teile.push(`<p class="notice warn" role="status">${esc(d.hinweis || 'Der Dolmetscher ist nicht eingerichtet.')}</p>`);
  else {
    if (['nicht-geladen', 'gestoppt'].includes(d.dienst?.zustand)) {
      teile.push(`<p class="notice crit" role="status"><b>Der Dolmetscher läuft gerade nicht.</b> Nachrichten kommen nicht an. Bitte ruf ${abholer} direkt an und sag dem Inhaber Bescheid.${d.dienst?.text ? ` (${esc(d.dienst.text)})` : ''}</p>`);
    } else if (d.dienst?.zustand === 'unbekannt') {
      teile.push('<p class="notice warn" role="status">Ob der Dolmetscher läuft, lässt sich gerade nicht feststellen. Schau unten im Verlauf, ob die Nachricht zugestellt wurde.</p>');
    }
    if (d.test) teile.push(`<p class="notice" role="status">Testbetrieb: Nachrichten gehen im Moment an einen Testempfänger, nicht an ${abholer}.</p>`);
  }
  if (istNurLesend()) teile.push('<p class="notice" role="status">Mit deiner Anmeldung kannst du hier nur ansehen, nicht schreiben.</p>');
  return teile.join('');
}

function antwortHtml(a, abholer) {
  const sprache = a.sprache ? ` (aus dem ${esc(a.sprache)} übersetzt)` : '';
  return `<div class="dm-antwort">
      <div class="small muted">Antwort von ${abholer}, ${esc(fmtDateTime(a.zeit))}${sprache}</div>
      <p class="dm-text">${esc(a.text)}</p>
      ${a.zustellfehler ? `<p class="small warnc">Ging nicht per WhatsApp an den Absender: ${esc(a.zustellfehler)}</p>` : ''}
    </div>`;
}

export function eintragHtml(e, abholer) {
  const status = e.status === 'wartet' ? '<span class="badge plain">wird gesendet …</span>'
    : e.status === 'zugestellt' ? '<span class="small muted">zugestellt</span>'
      : '<span class="small warnc"><b>nicht zugestellt</b></span>';
  const unten = e.status === 'fehler' ? `<p class="small warnc">${esc(e.grund || 'Nicht zugestellt.')}</p>`
    : e.status === 'zugestellt' && !e.antworten.length ? '<p class="small muted dm-offen">Noch keine Antwort.</p>' : '';
  return `<li class="dm-eintrag">
      <div class="dm-kopf"><span class="dm-von">Von ${esc(e.von)}</span><span class="small muted">${esc(fmtDateTime(e.zeit))}</span>${status}</div>
      <p class="dm-text">${esc(e.text)}</p>
      ${unten}
      ${e.antworten.map(a => antwortHtml(a, abholer)).join('')}
    </li>`;
}

export function verlaufHtml(d) {
  if (!d) return '<div class="empty">Lade …</div>';
  if (d.fehler) return stoerungState(d, 'Der Verlauf');
  if (!d.verfuegbar) return '';
  if (!d.eintraege.length) return emptyState('Noch keine Nachrichten.', `Sobald jemand ${d.rufname || 'dem Abholer'} etwas schreibt, steht es hier – mit seiner Antwort.`);
  const abholer = esc(d.rufname || 'dem Abholer');
  return `<ul class="dm-liste">${d.eintraege.map(e => eintragHtml(e, abholer)).join('')}</ul>
    ${d.unlesbar ? `<p class="small muted">${d.unlesbar} unlesbare Zeile${d.unlesbar === 1 ? '' : 'n'} im Postausgang übersprungen.</p>` : ''}`;
}

export function formularHtml(d) {
  if (!d?.verfuegbar) return '';
  const abholer = esc(d.rufname);
  const gewaehlt = dm.von || (d.absender.includes(gemerkterName()) ? gemerkterName() : '');
  dm.von = gewaehlt;
  const lesend = istNurLesend();
  return `<div class="dm-formular">
      <div class="field">
        <label for="dmVon">Von</label>
        <select id="dmVon" data-dm-von${lesend ? ' disabled' : ''}>
          <option value=""${gewaehlt ? '' : ' selected'}>Bitte wählen</option>
          ${d.absender.map(n => `<option value="${esc(n)}"${n === gewaehlt ? ' selected' : ''}>${esc(n)}</option>`).join('')}
        </select>
        <span class="hint">Dein Name steht in der Nachricht. Das Gerät merkt sich die Auswahl.</span>
      </div>
      <div class="field">
        <label for="dmText">Nachricht</label>
        <textarea id="dmText" data-dm-text rows="4" maxlength="${Number(d.maxZeichen) || 500}" placeholder="z. B. Bitte hol morgen früh die zwei Rollen im Großhandel ab."${lesend ? ' disabled' : ''}>${esc(dm.text)}</textarea>
        <span class="hint">${abholer} bekommt sie gekürzt auf Deutsch und Türkisch, mit Bitte und Danke. Seine Antwort steht danach hier im Verlauf. <span id="dmZaehler">${dm.text.length} / ${Number(d.maxZeichen) || 500}</span></span>
      </div>
      <div id="dmMeldung" role="status">${dm.meldung ? `<p class="notice ${esc(dm.meldung.art)}">${esc(dm.meldung.text)}</p>` : ''}</div>
      <div><button type="button" class="btn btn-primary" id="dmSenden" data-dm-senden${dm.sendet || !darfSenden(d) ? ' disabled' : ''}>An ${abholer} senden</button></div>
    </div>`;
}

export function viewDolmetscher() {
  const lokal = state.capabilities.mode === 'local';
  const d = dm.daten;
  const abholer = d?.rufname || 'dem Abholer';
  const inhaber = istInhaber();
  const kopf = `<div class="page-head"><div><h1>Dolmetscher</h1><p class="sub">Hier schreibst du ${esc(abholer)} eine Nachricht, zum Beispiel zum Abholen oder für eine Lieferung. Sie geht per WhatsApp raus, auf Deutsch und Türkisch, und seine Antwort steht danach hier.${inhaber ? ' Darunter siehst du, ob der Dienst läuft und ob die WhatsApp-Vorlagen freigegeben sind.' : ''}</p></div></div>`;
  if (!lokal) return `${kopf}<div class="grid grid-2"><section class="card span-2">${emptyState('Nur am Laden-Rechner verfügbar.', 'Der Dolmetscher gehört zur lokalen Ansicht.')}</section></div>`;
  ladeVerlauf();
  planeAuffrischen();
  if (inhaber) ensureDolmetscher();
  const formular = !d ? '<div class="empty">Lade …</div>' : d.fehler ? stoerungState(d, 'Der Dolmetscher') : formularHtml(d);
  return `${kopf}
    <div class="grid grid-2">
      <section class="card span-2">
        <div class="card-head"><h2>Nachricht schreiben</h2></div>
        <div id="dmStatus">${statusHtml(d)}</div>
        ${formular}
      </section>
      ${d && !d.fehler && !d.verfuegbar ? '' : `<section class="card span-2">
        <div class="card-head"><h2>Verlauf</h2><span class="more muted small">die letzten Nachrichten und ihre Antworten</span></div>
        <div id="dmVerlauf">${verlaufHtml(d)}</div>
      </section>`}
      ${inhaber ? dolmetscherKarte() : ''}
    </div>`;
}

// -- Bedienung --------------------------------------------------------------------

function zeigeMeldung(art, text) {
  dm.meldung = text ? { art, text } : null;
  const el = $('#dmMeldung');
  if (el) el.innerHTML = dm.meldung ? `<p class="notice ${esc(art)}">${esc(text)}</p>` : '';
}

async function senden() {
  // Sperre ganz vorn und ohne Warten: ein zweiter Klick kommt hier nie weiter (und die ID ist bei Wiederholung dieselbe).
  if (dm.sendet) return;
  const d = dm.daten;
  if (!darfSenden(d)) return;
  const text = dm.text.replace(/\s+/g, ' ').trim();
  if (!dm.von) { zeigeMeldung('warn', 'Bitte oben wählen, von wem die Nachricht ist.'); $('#dmVon')?.focus(); return; }
  if (!text) { zeigeMeldung('warn', 'Bitte erst eine Nachricht schreiben.'); $('#dmText')?.focus(); return; }
  dm.sendet = true;
  const knopf = $('#dmSenden'); const alt = knopf?.textContent;
  if (knopf) { knopf.disabled = true; knopf.textContent = 'Wird gesendet …'; }
  zeigeMeldung('', '');
  dm.id = dm.id || neueId();
  try {
    await orgSchreiben('/api/dolmetscher/senden', { id: dm.id, von: dm.von, text: dm.text });
    dm.text = ''; dm.id = null;
    const ta = $('#dmText'); if (ta) ta.value = '';
    const z = $('#dmZaehler'); if (z) z.textContent = `0 / ${Number(d.maxZeichen) || 500}`;
    toast(`Gespeichert – die Nachricht geht gleich an ${d.rufname}.`, 'ok');
  } catch (e) {
    // Der Text bleibt stehen. Die ID bleibt auch: war die Antwort nur verloren, legt ein neuer Klick nichts doppelt an.
    zeigeMeldung('crit', e.message || 'Die Nachricht ging nicht raus.');
    toast(e.message || 'Die Nachricht ging nicht raus.', 'crit');
  } finally {
    dm.sendet = false;
    if (knopf) { knopf.textContent = alt; knopf.disabled = !darfSenden(dm.daten); }
  }
  await ladeVerlauf({ erzwingen: true });
  planeAuffrischen();
}

export function dolmetscherKlick(ev) {
  if (!ev.target.closest('[data-dm-senden]')) return false;
  senden();
  return true;
}

/** Tippen und Auswahl: Wert merken; jede Aenderung gibt der Nachricht eine neue ID (sonst ginge ein geaenderter Text als "doppelt" verloren). */
export function dolmetscherEingabe(ev) {
  const ta = ev.target.closest?.('[data-dm-text]');
  if (ta) {
    dm.text = ta.value; dm.id = null;
    const z = $('#dmZaehler'); if (z) z.textContent = `${ta.value.length} / ${ta.maxLength > 0 ? ta.maxLength : 500}`;
    return true;
  }
  return false;
}

export function dolmetscherAenderung(ev) {
  const sel = ev.target.closest?.('[data-dm-von]');
  if (!sel) return false;
  dm.von = sel.value; dm.id = null;
  if (sel.value) merkeName(sel.value);
  return true;
}
