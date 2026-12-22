/**
 * Ladenpost: Schreibfenster (Antworten, Weiterleiten, neue Mail) und Entwurf von Claude.
 * Es gibt hoechstens eine angefangene Mail. Ihr Text bleibt beim Wechsel der Ansicht und beim Neuladen im Reiter
 * erhalten (sessionStorage), Dateien nicht. Gesendet wird nur mit dem Knopf, Claude fuellt nur das Textfeld.
 */
import { esc, toast } from '../kern/helfer.mjs';
import { orgSchreiben } from '../kern/api.mjs';
import { betreffMit, offenerPlatzhalter } from '../lib/ladenpost.mjs';

const KEY = 'tp-post-brief';
const DATEI_MAX = 15 * 1024 * 1024;
const TITEL = { antwort: 'Antwort', allen: 'Antwort an alle', weiter: 'Weiterleiten', neu: 'Neue Mail' };
let brief = null;
try {
  brief = JSON.parse(sessionStorage.getItem(KEY) || 'null');
  if (brief) Object.assign(brief, { laeuft: false, ki: { ...brief.ki, laeuft: false }, dateien: [], dateienWeg: brief.dateien?.length > 0 });
} catch { brief = null; }

function merke() {
  try { if (brief) sessionStorage.setItem(KEY, JSON.stringify({ ...brief, dateien: brief.dateien.map(d => ({ name: d.name })) })); else sessionStorage.removeItem(KEY); } catch { /* Speicher voll oder gesperrt */ }
}
export function briefVerwerfen() { brief = null; merke(); }
/** Die angefangene Mail zu dieser Mail-ID; null = neue Mail ohne Bezug. */
export const briefFuer = id => (brief && brief.id === id ? brief : null);
export const netzText = e => (e.status ? e.message : 'Keine Verbindung zum Dashboard am Mac. Bitte gleich noch einmal versuchen.');
const neueKennung = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');

const adressen = s => (String(s || '').match(/[^\s<>,;"]+@[^\s<>,;"]+/g) || []).map(a => a.replace(/^'+|'+$/g, ''));

/** Beginnt eine Mail; false, wenn der Benutzer seine angefangene behalten will. */
export function briefBeginnen(art, mail, { an = '' } = {}) {
  if (art !== 'neu' && !mail) return false;
  if (brief?.laeuft) { toast('Die vorige Mail wird gerade gesendet.', 'err'); return false; }
  if (brief && (brief.text.trim() || brief.dateien.length) && !window.confirm('Es gibt schon eine angefangene Mail. Verwerfen und neu beginnen?')) return false;
  const ziel = mail?.gegenueber?.adresse || '';
  const uns = String(mail?.postfach || '').toLowerCase();
  const kopie = art === 'allen' ? [...new Set(adressen(`${mail.an},${mail.kopie}`).map(a => a.toLowerCase()))].filter(a => a !== ziel && a !== uns) : [];
  brief = {
    art, id: mail?.id || null, sendeId: neueKennung(),
    empfaenger: mail?.gegenueber?.name || mail?.von?.name || '', an: art === 'weiter' ? '' : art === 'neu' ? an : ziel, kopie: kopie.join(', '),
    betreff: art === 'neu' ? '' : betreffMit(art === 'weiter' ? 'WG' : 'AW', mail.betreff), text: '', dateien: [], dateienWeg: false,
    original: art === 'weiter' ? mail.dateien.map(d => ({ teil: d.teil, name: d.name, mit: true })) : [],
    ki: { stichworte: '', kurz: '', heikel: false, laeuft: false }, laeuft: false, fehler: '',
  };
  merke();
  return true;
}

/** Zeile ueber den Spalten, wenn eine angefangene Mail gerade nicht zu sehen ist. */
export function briefHinweis(wahl, neuOffen) {
  if (!brief || (brief.id === null ? neuOffen : brief.id === wahl)) return '';
  return `<div class="notice post-angefangen" role="status">Angefangene Mail${brief.an ? ` an ${esc(brief.an)}` : ''} <button type="button" class="btn btn-sm" data-brief-zeigen>Weiterschreiben</button> <button type="button" class="btn btn-sm" data-brief-weg>Verwerfen</button></div>`;
}

/** Die Ursprungsmail ist weg (z. B. in Outlook verschoben): Text retten und als eigene Mail weiterschreiben. */
export function briefOhneMail(b) {
  return `<div class="notice warn" role="status">Die Mail, auf die du antwortest, liegt nicht mehr hier. Dein Text ist noch da. <button type="button" class="btn btn-sm" data-brief-loesen>Als neue Mail weiterschreiben</button>${b.art === 'weiter' ? ' Die weitergeleitete Mail und ihre Anhänge sind dann nicht dabei.' : ''}</div>`;
}

export function briefMaske(b) {
  const zu = b.laeuft ? ' disabled' : '';
  const feld = (id, name, wert, platz = '') => `<label class="post-feld"><span>${name}</span><input id="${id}" value="${esc(wert)}" placeholder="${platz}" autocomplete="off" data-focus-erhalten${zu}></label>`;
  const antwort = b.art === 'antwort' || b.art === 'allen';
  return `<div class="post-brief" role="group" aria-label="${TITEL[b.art]}">
    <h2 class="post-titel">${TITEL[b.art]}</h2>
    ${feld('briefAn', 'An', b.an, 'name@beispiel.de')}
    ${feld('briefKopie', 'Kopie', b.kopie, 'freiwillig')}
    ${feld('briefBetreff', 'Betreff', b.betreff)}
    ${antwort ? `<div class="post-ki">
      <label class="post-feld"><span>Stichworte</span><input id="briefStichworte" value="${esc(b.ki.stichworte)}" maxlength="1000" placeholder="z. B. Muster kommt morgen, Termin Dienstag 10 Uhr" autocomplete="off" data-focus-erhalten${b.ki.laeuft ? ' disabled' : zu}></label>
      <button type="button" class="btn" data-brief-ki${b.ki.laeuft ? ' disabled' : zu}>${b.ki.laeuft ? 'Claude schreibt …' : 'Entwurf von Claude'}</button>
      ${b.ki.kurz ? `<p class="small" role="status"><strong>Kurz:</strong> ${esc(b.ki.kurz)}</p>` : ''}
      ${b.ki.heikel ? '<p class="notice warn small" role="status">Das klingt nach einer Reklamation oder einem Widerruf. Claude schreibt dazu keinen Entwurf, bitte selbst antworten oder den Inhaber fragen.</p>' : ''}
    </div>` : ''}
    <label class="post-feld post-textfeld"><span>Text</span><textarea id="briefText" rows="10" data-focus-erhalten${zu}>${esc(b.text)}</textarea></label>
    <p class="small muted">Grußformel und Signatur kommen beim Senden von selbst dazu${b.art === 'neu' ? '' : b.art === 'weiter' ? ', darunter die weitergeleitete Mail' : ', darunter die Mail des Kunden'}.</p>
    ${b.original.length ? `<fieldset class="post-anlagen"><legend class="small muted">Anhänge der Mail mitschicken</legend>${b.original.map((d, i) => `<label><input type="checkbox" data-brief-original="${i}"${d.mit ? ' checked' : ''}${zu}> ${esc(d.name)}</label>`).join('')}</fieldset>` : ''}
    <div class="post-dateien">${b.dateien.map((d, i) => `<span class="post-datei">${esc(d.name)} <button type="button" class="post-link" data-brief-datei-weg="${i}" aria-label="${esc(d.name)} entfernen"${zu}>entfernen</button></span>`).join('')}
      <label class="btn btn-sm post-dateiwahl">Datei anhängen<input type="file" id="briefDateien" multiple data-brief-dateien${zu}></label></div>
    ${b.dateienWeg ? '<p class="notice warn small">Die Seite wurde neu geladen. Angehängte Dateien bitte noch einmal auswählen.</p>' : ''}
    ${b.fehler ? `<p class="notice crit" role="alert">${esc(b.fehler)}</p>` : ''}
    <div class="post-knoepfe"><button type="button" class="btn btn-primary" data-brief-senden${b.ki.laeuft ? ' disabled' : zu}>${b.laeuft ? 'Wird gesendet …' : 'Senden'}</button><button type="button" class="btn" data-brief-weg${zu}>Verwerfen</button></div>
  </div>`;
}

const base64 = datei => new Promise((ok, nein) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => nein(r.error); r.readAsDataURL(datei); });

async function dateienDazu(liste, zeichne) {
  const b = brief;
  const summe = b.dateien.reduce((s, d) => s + d.bytes, 0) + liste.reduce((s, d) => s + d.size, 0);
  if (summe > DATEI_MAX) { toast('Die Anhänge sind zusammen größer als 15 MB.', 'err'); return; }
  if (liste.some(d => !d.size)) { toast('Eine Datei ist leer und wurde nicht angehängt.', 'err'); liste = liste.filter(d => d.size); }
  try { b.dateien.push(...await Promise.all(liste.map(async d => ({ name: d.name, typ: d.type, bytes: d.size, inhalt: await base64(d) })))); b.dateienWeg = false; } catch { toast('Die Datei konnte nicht gelesen werden.', 'err'); }
  merke(); zeichne();
}

const FELDER = { briefAn: 'an', briefKopie: 'kopie', briefBetreff: 'betreff', briefText: 'text' };
export function briefEingabe(e, { zeichne }) {
  const el = e.target;
  if (!brief || !el.closest?.('.post-brief')) return false;
  if (FELDER[el.id]) brief[FELDER[el.id]] = el.value;
  else if (el.id === 'briefStichworte') brief.ki.stichworte = el.value;
  else if (el.matches('[data-brief-original]')) brief.original[Number(el.dataset.briefOriginal)].mit = el.checked;
  else if (el.matches('[data-brief-dateien]')) { if (e.type === 'change' && el.files.length) { const f = [...el.files]; el.value = ''; dateienDazu(f, zeichne); } return true; }
  merke();
  return true;
}

async function entwurf(zeichne) {
  const b = brief;
  if (b.text.trim() && !window.confirm('Den bisherigen Text durch den Entwurf ersetzen?')) return;
  const vorher = b.text;
  Object.assign(b.ki, { laeuft: true, kurz: '', heikel: false }); b.fehler = '';
  zeichne();
  try {
    const r = await orgSchreiben('/api/laden/post-entwurf', { id: b.id, stichworte: b.ki.stichworte });
    Object.assign(b.ki, { kurz: r.kurz, heikel: r.heikel });
    // Wer in der Zwischenzeit selbst weitergeschrieben hat, behaelt seinen Text.
    if (r.entwurf && b.text === vorher) b.text = r.entwurf;
    else if (r.entwurf) toast('Du hast inzwischen selbst geschrieben, dein Text bleibt stehen.');
  } catch (err) { b.fehler = netzText(err); }
  b.ki.laeuft = false;
  if (brief === b) merke();
  zeichne();
}

async function senden({ wer, zeichne, gesendet }) {
  const b = brief;
  const offen = offenerPlatzhalter(`${b.betreff}\n${b.text}`);
  b.fehler = !wer ? 'Bitte oben auswählen, wer du bist.' : !b.an.trim() ? 'Bitte einen Empfänger eintragen.' : !b.text.trim() && b.art !== 'weiter' ? 'Die Mail hat noch keinen Text.' : offen ? `Bitte erst ausfüllen: ${offen}` : '';
  if (b.fehler) { zeichne(); return; }
  if (b.dateienWeg && !window.confirm('Die Dateien von vorhin hängen nicht mehr an. Trotzdem senden?')) return;
  b.laeuft = true;
  zeichne();
  try {
    const r = await orgSchreiben('/api/laden/post-senden', { sendeId: b.sendeId, art: b.art, id: b.id, an: b.an, kopie: b.kopie, betreff: b.betreff, text: b.text, wer, dateien: b.dateien.map(({ name, typ, inhalt }) => ({ name, typ, inhalt })), original: b.original.filter(d => d.mit).map(d => d.teil) });
    if (brief === b) briefVerwerfen();
    toast(r.hinweis || 'Mail gesendet', r.hinweis ? 'err' : '');
    zeichne();
    gesendet(b);
  } catch (err) {
    b.laeuft = false;
    // Erste Fassung ist raus: der naechste Klick ist eine bewusste zweite Mail.
    if (err.status === 409) b.sendeId = neueKennung();
    // Ohne Antwort vom Dashboard ist offen, ob die Mail raus ist. Dieselbe Sendekennung verhindert eine zweite.
    b.fehler = err.status ? err.message : 'Keine Verbindung zum Dashboard. Bitte gleich noch einmal auf „Senden“ klicken, die Mail geht dabei nicht doppelt raus.';
    merke(); zeichne();
  }
}

export function briefKlick(e, { wer, zeichne, gesendet, oeffne }) {
  if (!brief) return false;
  const von = a => e.target.closest(`[${a}]`);
  let el;
  if (von('data-brief-senden')) { if (!brief.laeuft) senden({ wer, zeichne, gesendet }); return true; }
  if (von('data-brief-ki')) { if (!brief.ki.laeuft) entwurf(zeichne); return true; }
  if (von('data-brief-zeigen')) { oeffne(brief.id); return true; }
  if (von('data-brief-loesen')) { Object.assign(brief, { art: 'neu', id: null, original: [], fehler: '' }); merke(); oeffne(null); return true; }
  if (von('data-brief-weg')) { if (!brief.laeuft && (!brief.text.trim() || window.confirm('Angefangene Mail verwerfen?'))) { briefVerwerfen(); zeichne(); } return true; }
  if ((el = von('data-brief-datei-weg'))) { brief.dateien.splice(Number(el.dataset.briefDateiWeg), 1); merke(); zeichne(); return true; }
  return false;
}
