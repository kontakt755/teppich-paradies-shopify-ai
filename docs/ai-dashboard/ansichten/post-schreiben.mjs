/**
 * Ladenpost: Schreibfenster (Antworten, Weiterleiten, neue Mail) und Entwurf von Claude.
 * Je Mail eine angefangene Antwort, dazu beliebig viele neue Mails. Texte bleiben auf diesem Rechner, bis sie gesendet oder
 * verworfen sind (localStorage, hoechstens 14 Tage, auch ueber Neuladen und Abmelden hinweg), Dateien nicht. Andere Plaetze
 * erfahren nur, DASS hier jemand an einen Kunden schreibt (offeneBriefe, post.mjs meldet es dem Server), nie den Text.
 * Gesendet wird nur mit dem Knopf, Claude fuellt nur das Textfeld.
 */
import { esc, stehendeHinweise, toast } from '../kern/helfer.mjs';
import { orgSchreiben } from '../kern/api.mjs';
import { betreffMit, offenerPlatzhalter } from '../lib/ladenpost.mjs';
import { vorschlagBestaetigt, vorschlagBlock, vorschlagErkannt, vorschlagFeld, vorschlagHaken, vorschlagKlick, vorschlagNachTippen, vorschlagSendeFehler } from './post-ki.mjs';

const PRAEFIX = 'tp-post-brief:';
const AUFHEBEN_MS = 14 * 86_400_000;
const DATEI_MAX = 15 * 1024 * 1024;
const TITEL = { antwort: 'Antwort', allen: 'Antwort an alle', weiter: 'Weiterleiten', neu: 'Neue Mail' };
const briefe = new Map(); // Mail-ID oder 'neu:<Kennung>' -> angefangene Mail
const schluessel = b => b.key;

function lade(name, wert) {
  try {
    const b = JSON.parse(wert);
    if (!b || typeof b.text !== 'string' || !b.key || !(Date.now() - b.am < AUFHEBEN_MS)) { localStorage.removeItem(name); return; }
    const alt = briefe.get(schluessel(b));
    // Aeltere Staende trugen Rueckfragetext und Schluessel (mit kontakt@-Uhrzeit) im Speicher: beim Laden entfernen.
    if (b.fehler || b.bestaetigt) { Object.assign(b, { fehler: '', bestaetigt: null }); localStorage.setItem(name, JSON.stringify(b)); }
    briefe.set(schluessel(b), { ...b, laeuft: false, laedt: 0, ki: { ...b.ki, laeuft: false, fehler: '' }, dateien: alt?.dateien || [], dateienWeg: !alt?.dateien?.length && b.dateien?.length > 0 });
  } catch { /* unlesbar: dann eben ohne */ }
}
try { for (const name of Object.keys(localStorage)) if (name.startsWith(PRAEFIX)) lade(name, localStorage.getItem(name)); } catch { /* Speicher gesperrt */ }
const sichtbar = () => document.querySelector('#main .post-brief')?.dataset.brief;
/**
 * Zweiter Reiter: dort gesendete oder verworfene Mails verschwinden auch hier. Was gerade zu sehen ist, wird nie
 * ausgetauscht: gesendet wird genau das, was auf dem Bildschirm steht.
 */
export function andereReiter(zeichne) {
  globalThis.addEventListener?.('storage', e => {
    if (!e.key?.startsWith(PRAEFIX)) return;
    const key = e.key.slice(PRAEFIX.length); const b = briefe.get(key);
    if (b?.laeuft) return;
    if (b && sichtbar() === key) { if (!e.newValue) b.woanders = true; } else if (e.newValue) lade(e.key, e.newValue); else briefe.delete(key);
    zeichne();
  });
}

/**
 * Gespeichert wird die Mail, nie die Rueckfrage des Servers (`fehler`) und ihre Bestaetigung (`bestaetigt`): sie nennen
 * Kundenadressen und kontakt@-Uhrzeiten und blieben sonst bis 14 Tage im Browser, auch nach dem Abmelden
 * (Vertraulichkeitspruefung P3-1). Nach dem Neuladen fragt der Server beim Senden einfach noch einmal.
 */
function merke(b) {
  if (briefe.get(schluessel(b)) !== b) return;
  b.am = Date.now();
  try { localStorage.setItem(PRAEFIX + schluessel(b), JSON.stringify({ ...b, fehler: '', bestaetigt: null, fragt: false, dateien: b.dateien.map(d => ({ name: d.name })) })); } catch { /* Speicher voll oder gesperrt */ }
}
let wegMelden = null;
/** post.mjs: Bescheid, wenn eine Mail gesendet oder verworfen ist ("schreibt gerade" endet sofort). */
export function beiBriefWeg(fn) { wegMelden = fn; }
function verwirf(b) {
  briefe.delete(schluessel(b));
  try { localStorage.removeItem(PRAEFIX + schluessel(b)); } catch { /* Speicher gesperrt */ }
  try { wegMelden?.(b); } catch { /* nur ein Hinweis fuer andere Plaetze */ }
}
const SCHREIBT_FRISCH_MS = 15 * 60_000;
/** Angefangene Mails mit Empfaenger, an denen in der letzten Viertelstunde geschrieben wurde: dafuer gilt "schreibt gerade". */
export const offeneBriefe = () => [...briefe.values()].filter(b => !b.laeuft && b.an.trim() && (b.text.trim() || b.dateien.length) && Date.now() - b.am < SCHREIBT_FRISCH_MS).map(b => ({ id: b.id, an: b.an }));
/** Die angefangene Mail zu diesem Schluessel (Mail-ID oder Schluessel einer neuen Mail). */
export const briefFuer = key => (key && briefe.get(key)) || null;
/** Schluessel der zuletzt bearbeiteten neuen Mail, fuer die Rueckkehr nach dem Neuladen. */
export const letzteNeue = () => [...briefe.values()].filter(b => !b.id).sort((a, b) => b.am - a.am)[0]?.key || null;
/** Der Verkaeufer hat die neueste Mail dieser Adresse vor sich: das gilt auch fuer schon angefangene Antworten. */
export function mailsGesehen(adresse, gesehen) {
  for (const b of briefe.values()) if (b.id && gesehen > (b.gesehen || '') && b.an.toLowerCase().includes(adresse)) {
    b.gesehen = gesehen;
    // Nur dieses Feld nachtragen: der Text koennte in einem anderen Reiter schon weiter sein.
    try { const name = PRAEFIX + b.key; const d = JSON.parse(localStorage.getItem(name)); if (d) localStorage.setItem(name, JSON.stringify({ ...d, gesehen })); } catch { /* Speicher gesperrt */ }
  }
}
export const netzText = e => (e.status ? e.message : 'Keine Verbindung zum Dashboard am Mac. Bitte gleich noch einmal versuchen.');
const neueKennung = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');

const adressen = s => (String(s || '').match(/[^\s<>,;"]+@[^\s<>,;"]+/g) || []).map(a => a.replace(/^'+|'+$/g, ''));
/** Text aus einem Vorschlag im Schreibfenster? Sonst bleibt post-ki.mjs aussen vor. */
const ausKi = b => Boolean(b.ki?.vorschlag || b.ki?.erkannt);
const angefangen = b => Boolean(b && (b.text.trim() || b.dateien.length));

/**
 * Beginnt eine Mail und liefert ihren Schluessel; null, wenn der Benutzer seine angefangene behalten will. `gesehen`: bis wann
 * die Mails bekannt sind; `klick`: gezeigter Klick-Stand des Kunden; `seit`: Stand des Bildschirms (Serveruhr) beim Beginn.
 * Schrieb danach ein anderer Platz an einen Empfaenger, fragt der Server nach.
 */
export function briefBeginnen(art, mail, { gesehen = null, klick = null, seit = null } = {}) {
  if (art !== 'neu' && !mail) return null;
  // Leere neue Mails sammeln sich sonst an.
  if (art === 'neu') for (const b of [...briefe.values()]) if (!b.id && !b.laeuft && !angefangen(b) && !b.an.trim() && !b.betreff.trim()) verwirf(b);
  const da = art === 'neu' ? null : briefFuer(mail.id);
  if (da?.laeuft) { toast(`${zurMailAn(da)}Diese Mail wird gerade gesendet.`, 'err'); return null; }
  if (angefangen(da) && !window.confirm('Zu dieser Mail gibt es schon eine angefangene Antwort. Verwerfen und neu beginnen?')) return null;
  const uns = String(mail?.postfach || '').toLowerCase();
  const alle = mail?.antwortAn || [];
  // "Antworten" auf eine eigene Mail geht wie in Outlook an deren Empfaenger.
  const ziel = art === 'neu' || art === 'weiter' ? '' : alle.join(', ');
  const kopie = art === 'allen' ? [...new Set(adressen(`${mail.an},${mail.kopie}`).map(a => a.toLowerCase()))].filter(a => !alle.includes(a) && a !== uns) : [];
  const sendeId = neueKennung();
  const b = {
    key: art === 'neu' ? `neu:${sendeId}` : mail.id, art, id: art === 'neu' ? null : mail.id, sendeId, gesehen, klick, seit, bestaetigt: null, gekuerzt: Boolean(mail?.gekuerzt), beantwortet: Boolean(mail?.beantwortet),
    an: ziel, kopie: kopie.join(', '),
    betreff: art === 'neu' ? '' : betreffMit(art === 'weiter' ? 'WG' : 'AW', mail.betreff), text: '', dateien: [], dateienWeg: false, laedt: 0,
    original: art === 'weiter' ? mail.dateien.map(d => ({ teil: d.teil, name: d.name, bytes: d.kb * 1024, mit: true })) : [],
    ki: { stichworte: '', kurz: '', heikel: false, laeuft: false }, laeuft: false, fragt: false, fehler: '', mailWeg: false,
  };
  briefe.set(b.key, b);
  merke(b);
  return b.key;
}

/** Zeile ueber den Spalten: angefangene Mails, die gerade nicht zu sehen sind. */
export function briefHinweis(wahl, neuOffen) {
  const andere = [...briefe.values()].filter(b => b.key !== (wahl || neuOffen));
  if (!andere.length) return '';
  return `<div class="notice post-angefangen" role="status">${andere.map(b => (b.laeuft ? `<span>Mail an ${esc(b.an)} wird gesendet …</span>` : `<span>${b.fehler ? '<strong>Senden nicht abgeschlossen:</strong> Mail' : 'Angefangene Mail'}${b.an ? ` an ${esc(b.an)}` : b.betreff ? ` „${esc(b.betreff)}“` : ''} <button type="button" class="btn btn-sm" data-brief-zeigen="${esc(schluessel(b))}">Weiterschreiben</button> <button type="button" class="btn btn-sm" data-brief-weg="${esc(schluessel(b))}">Verwerfen</button></span>`)).join('')}</div>`;
}

/** Die Ursprungsmail ist weg (z. B. in Outlook verschoben): Text retten und als eigene Mail weiterschreiben. */
export function briefOhneMail(b) {
  return `<div class="notice warn" role="status">Die Mail, auf die du antwortest, liegt nicht mehr hier. Dein Text ist noch da. <button type="button" class="btn btn-sm" data-brief-loesen="${esc(schluessel(b))}">Als neue Mail weiterschreiben</button>${b.art === 'weiter' ? ' Die weitergeleitete Mail und ihre Anhänge sind dann nicht dabei.' : ''}</div>`;
}

export function briefMaske(b, { vorschlaege = [], bausteine = [], signatur = '', wer = '', ki = null } = {}) {
  const zu = b.laeuft ? ' disabled' : '';
  const feld = (id, name, wert, platz = '', mehr = '') => `<label class="post-feld"><span>${name}</span><input id="${id}" value="${esc(wert)}" placeholder="${platz}" autocomplete="off" data-focus-erhalten${mehr}${zu}></label>`;
  const antwort = b.art === 'antwort' || b.art === 'allen';
  const liste = vorschlaege.length ? ' list="briefAdressen"' : '';
  return `<div class="post-brief" role="group" aria-label="${TITEL[b.art]}" data-brief="${esc(schluessel(b))}">
    <h2 class="post-titel">${TITEL[b.art]}</h2>
    ${b.mailWeg ? briefOhneMail(b) : ''}
    ${b.woanders ? '<p class="notice warn" role="status">Diese Mail wurde in einem anderen Fenster gesendet oder verworfen. Dein Text steht noch hier. Bitte vor dem Senden unter „Gesendet“ nachsehen.</p>' : ''}
    ${feld('briefAn', 'An', b.an, 'name@beispiel.de', liste)}
    ${antwort && !b.an.trim() ? '<p class="notice warn small">Zu dieser Mail ist keine Adresse bekannt, die Antworten liest. Bitte die Adresse des Kunden eintragen.</p>' : ''}
    ${feld('briefKopie', 'Kopie', b.kopie, 'freiwillig', liste)}
    ${liste ? `<datalist id="briefAdressen">${vorschlaege.map(v => `<option value="${esc(v.adresse)}">${esc(v.name)}</option>`).join('')}</datalist>` : ''}
    ${feld('briefBetreff', 'Betreff', b.betreff)}
    ${antwort && ki?.vorschlag ? vorschlagBlock(b) : antwort ? `<div class="post-ki">
      <label class="post-feld"><span>Stichworte</span><input id="briefStichworte" value="${esc(b.ki.stichworte)}" maxlength="1000" placeholder="z. B. Muster kommt morgen, Termin Dienstag 10 Uhr" autocomplete="off" data-focus-erhalten${b.ki.laeuft ? ' disabled' : zu}></label>
      <button type="button" class="btn" data-brief-ki${b.ki.laeuft ? ' disabled' : zu}>${b.ki.laeuft ? 'Claude schreibt …' : 'Entwurf von Claude'}</button>
      ${b.ki.kurz ? `<p class="small" role="status"><strong>Kurz:</strong> ${esc(b.ki.kurz)}</p>` : ''}
      ${b.ki.fehler ? `<p class="notice warn small" role="alert">${esc(b.ki.fehler)}</p>` : ''}
      ${b.ki.heikel ? '<p class="notice warn small" role="status">Das klingt nach einer Reklamation oder einem Widerruf. Claude schreibt dazu keinen Entwurf, bitte selbst antworten oder den Inhaber fragen.</p>' : ''}
    </div>` : ''}
    <label class="post-feld post-textfeld"><span>Text</span><textarea id="briefText" rows="10" data-focus-erhalten${zu}>\n${esc(b.text)}</textarea></label>
    <div class="post-knoepfe">${bausteine.length ? `<select id="briefBaustein" data-brief-baustein aria-label="Textbaustein einfügen"${zu}><option value="">Textbaustein einfügen …</option>${bausteine.map((x, i) => `<option value="${i}">${esc(x.titel)}</option>`).join('')}</select>` : ''}
      <button type="button" class="btn btn-sm" data-brief-baustein-neu${zu}>Text als Baustein merken</button>
      ${bausteine.length ? `<details class="post-bausteine" data-post-klapp="bausteine"><summary class="small">Bausteine entfernen</summary>${bausteine.map((x, i) => `<button type="button" class="btn btn-sm" data-brief-baustein-weg="${i}">${esc(x.titel)} entfernen</button>`).join('')}</details>` : ''}</div>
    <p class="small muted">Grußformel und Signatur kommen beim Senden von selbst dazu${b.art === 'neu' ? '' : b.art === 'weiter' ? ', darunter die weitergeleitete Mail' : ', darunter die beantwortete Mail'}.${b.gekuerzt && b.art !== 'neu' ? ' Diese Mail ist sehr lang und wird darunter gekürzt.' : ''}</p>
    ${signatur ? `<details class="post-bausteine" data-post-klapp="signatur"><summary class="small">Signatur ansehen</summary><div class="post-text small muted">${esc(signatur)}</div></details>` : ''}
    ${b.original.length ? `<fieldset class="post-anlagen"><legend class="small muted">Anhänge der Mail mitschicken</legend>${b.original.map((d, i) => `<label><input type="checkbox" data-brief-original="${i}"${d.mit ? ' checked' : ''}${zu}> ${esc(d.name)}</label>`).join('')}</fieldset>` : ''}
    <div class="post-dateien">${b.dateien.map((d, i) => `<span class="post-datei">${esc(d.name)} <button type="button" class="post-link" data-brief-datei-weg="${i}" aria-label="${esc(d.name)} entfernen"${zu}>entfernen</button></span>`).join('')}
      <label class="btn btn-sm post-dateiwahl">${b.laedt ? 'Datei wird gelesen …' : 'Datei anhängen'}<input type="file" id="briefDateien" multiple data-brief-dateien${zu}></label></div>
    ${b.dateienWeg ? '<p class="notice warn small">Die Seite wurde neu geladen. Angehängte Dateien bitte noch einmal auswählen.</p>' : ''}
    ${b.fehler ? `<p class="notice crit" role="alert">${esc(b.fehler)}</p>` : ''}
    ${ausKi(b) ? vorschlagHaken(b) : ''}
    <div class="post-knoepfe"><button type="button" class="btn btn-primary" data-brief-senden${b.ki.laeuft || b.laedt ? ' disabled' : zu}>${b.laeuft ? 'Wird gesendet …' : 'Senden'}</button><button type="button" class="btn" data-brief-weg="${esc(schluessel(b))}"${zu}>Verwerfen</button>${wer ? `<span class="small muted">als ${esc(wer)}</span>` : ''}</div>
  </div>`;
}

/** Vor einem Fehlerhinweis: er bleibt stehen, auch wenn schon eine andere Mail offen ist. */
const zurMailAn = b => (b.an.trim() ? `Mail an ${b.an}: ` : '');
const base64 = datei => new Promise((ok, nein) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => nein(r.error); r.readAsDataURL(datei); });

async function dateienDazu(b, liste, zeichne) {
  const worum = zurMailAn(b);
  const alteWeg = stehendeHinweise();
  const summe = b.original.filter(d => d.mit).reduce((s, d) => s + (d.bytes || 0), 0) + b.dateien.reduce((s, d) => s + d.bytes, 0) + liste.reduce((s, d) => s + d.size, 0);
  if (summe > DATEI_MAX) { toast(`${worum}Die Anhänge sind zusammen größer als 15 MB.`, 'err'); return; }
  if (liste.some(d => !d.size)) { toast(`${worum}Eine Datei ist leer und wurde nicht angehängt.`, 'err'); liste = liste.filter(d => d.size); }
  // Bis die Datei gelesen ist, bleibt "Senden" gesperrt: sonst ginge die Mail ohne sie raus.
  b.laedt += 1; zeichne();
  try { b.dateien.push(...await Promise.all(liste.map(async d => ({ name: d.name, typ: d.type, bytes: d.size, inhalt: await base64(d) })))); b.dateienWeg = false; if (liste.length) alteWeg(); } catch { toast(`${worum}Die Datei konnte nicht gelesen werden.`, 'err'); }
  b.laedt -= 1;
  merke(b); zeichne();
}

const FELDER = { briefAn: 'an', briefKopie: 'kopie', briefBetreff: 'betreff', briefText: 'text' };
const briefVon = el => { const m = el.closest?.('.post-brief'); return m ? briefe.get(m.dataset.brief) || null : null; };
export function briefEingabe(e, { zeichne, bausteine = [] }) {
  const el = e.target;
  const b = briefVon(el);
  if (!b) return false;
  // Beim Neuzeichnen meldet das alte Textfeld noch ein "change" mit altem Inhalt: getippt wird nur ueber "input".
  if (e.type === 'change' && (FELDER[el.id] || el.id === 'briefStichworte')) return true;
  if (FELDER[el.id]) b[FELDER[el.id]] = el.value;
  // Nur mit "Antwort vorschlagen" (Schalter): Liste "Bitte prüfen" beim Tippen nachziehen.
  if (el.id === 'briefText' && b.ki?.vorschlag) vorschlagNachTippen(el, b);
  else if (el.id === 'briefStichworte') b.ki.stichworte = el.value;
  else if (el.id === 'briefKiGeprueft') vorschlagBestaetigt(b, el.checked);
  else if (el.matches('[data-brief-original]')) b.original[Number(el.dataset.briefOriginal)].mit = el.checked;
  else if (el.matches('[data-brief-baustein]')) {
    if (e.type !== 'change' || el.value === '') return true;
    const neu = bausteine[Number(el.value)]?.text || '';
    const feld = document.querySelector('#briefText');
    const ab = feld?.selectionStart ?? b.text.length;
    const [vor, nach] = [b.text.slice(0, ab).trimEnd(), b.text.slice(ab).trimStart()];
    b.text = [vor, neu, nach].filter(Boolean).join('\n\n');
    merke(b); zeichne();
    return true;
  } else if (el.matches('[data-brief-dateien]')) { if (e.type === 'change' && el.files.length) { const f = [...el.files]; el.value = ''; dateienDazu(b, f, zeichne); } return true; }
  merke(b);
  return true;
}

async function entwurf(b, zeichne) {
  if (b.text.trim() && !window.confirm('Den bisherigen Text durch den Entwurf ersetzen?')) return;
  const vorher = b.text;
  // Ein gescheiterter Entwurf ist kein gescheitertes Senden: eigenes Feld, sonst stuende oben "Senden nicht abgeschlossen".
  Object.assign(b.ki, { laeuft: true, kurz: '', heikel: false, fehler: '' });
  zeichne();
  try {
    const r = await orgSchreiben('/api/laden/post-entwurf', { id: b.id, stichworte: b.ki.stichworte });
    Object.assign(b.ki, { kurz: r.kurz, heikel: r.heikel });
    // Wer in der Zwischenzeit selbst weitergeschrieben hat, behaelt seinen Text.
    if (r.entwurf && b.text === vorher) b.text = r.entwurf;
    else if (r.entwurf) toast('Du hast inzwischen selbst geschrieben, dein Text bleibt stehen.');
  } catch (err) { b.ki.fehler = netzText(err); }
  b.ki.laeuft = false;
  merke(b);
  zeichne();
}

/**
 * `rueckfrage(b)`: nach einer Rueckfrage (409) - die Ansicht holt den Stand rechts neu, sonst lehnt der naechste Klick ab.
 * `vorDemSenden(b)`: Frage der Ansicht vor dem Senden (ungeoeffnete Kundenmail); false = nichts senden, Entwurf bleibt.
 *   `{ nichtGesendet, still }`: nicht gesendet mit Grund beim Entwurf; `still` = ohne Toast (Seite gewechselt).
 */
async function senden(b, { wer, platz = null, zeichne, gesendet, rueckfrage = null, vorDemSenden = null }) {
  // Sicherung: weicht der Bildschirm vom Speicher ab, geht nichts raus.
  const [feldAn, feldText] = ['#briefAn', '#briefText'].map(q => document.querySelector(q)?.value);
  if ((feldAn !== undefined && feldAn !== b.an) || (feldText !== undefined && feldText.replace(/\r\n/g, '\n') !== b.text.replace(/\r\n/g, '\n'))) { b.fehler = 'Die Anzeige war nicht aktuell. Bitte Empfänger und Text prüfen und noch einmal auf „Senden“ klicken.'; zeichne(); return; }
  const offen = offenerPlatzhalter(`${b.betreff}\n${b.text}`);
  b.fehler = !wer ? 'Bitte oben auswählen, wer du bist.' : !b.an.trim() ? 'Bitte einen Empfänger eintragen.' : !b.text.trim() && b.art !== 'weiter' ? 'Die Mail hat noch keinen Text.' : offen ? `Bitte erst ausfüllen: ${offen}` : ausKi(b) ? vorschlagSendeFehler(b) : '';
  if (b.fehler) { zeichne(); return; }
  if (b.dateienWeg && !window.confirm('Die Dateien von vorhin hängen nicht mehr an. Trotzdem senden?')) return;
  // Waehrend der Frage gilt der Entwurf als belegt: ein zweiter Klick auf "Senden" fragt nicht noch einmal.
  if (vorDemSenden) {
    b.fragt = true; let weiter;
    try { weiter = await vorDemSenden(b); } finally { b.fragt = false; }
    // Nicht gesendet, weil sich waehrend der Frage etwas aenderte: sichtbar melden, der Entwurf bleibt (oben "Senden nicht
    // abgeschlossen … Weiterschreiben"). Verworfen (anderer Reiter): ebenfalls melden. Abgebrochen: Fokus zurueck auf "Senden".
    // Verworfen zuerst: dann gibt es keinen gespeicherten Entwurf mehr, den eine Meldung versprechen duerfte (P3).
    if (weiter && !briefe.has(b.key)) { if (!weiter.still) toast(`Nicht gesendet: Die Mail an ${b.an} wurde inzwischen verworfen.`, 'err'); return; }
    if (weiter?.nichtGesendet) { b.fehler = weiter.nichtGesendet; merke(b); if (!weiter.still) toast(`Mail an ${b.an}: ${b.fehler}`, 'err'); zeichne(); return; }
    if (!weiter) { document.querySelector('[data-brief-senden]')?.focus?.(); return; }
  }
  b.laeuft = true;
  const alteWeg = stehendeHinweise();
  zeichne();
  try {
    const r = await orgSchreiben('/api/laden/post-senden', { sendeId: b.sendeId, art: b.art, id: b.id, an: b.an, kopie: b.kopie, betreff: b.betreff, text: b.text, wer, platz, gesehen: b.gesehen, beantwortet: b.beantwortet, klick: b.klick ?? null, seit: b.seit ?? null, bestaetigt: b.bestaetigt ?? null, ...(ausKi(b) ? vorschlagFeld(b) : {}), dateien: b.dateien.map(({ name, typ, inhalt }) => ({ name, typ, inhalt })), original: b.original.filter(d => d.mit).map(d => d.teil) });
    verwirf(b);
    alteWeg();
    toast(r.hinweis ? `${zurMailAn(b)}${r.hinweis}` : 'Mail gesendet', r.hinweis ? 'err' : '');
    zeichne();
    gesendet(b);
  } catch (err) {
    b.laeuft = false;
    // Erste Fassung ist raus oder jemand war schneller: der naechste Klick ist eine bewusste zweite Mail.
    // Eine Rueckfrage je Kunde gilt nur fuer genau diesen Konflikt: andere Empfaenger oder eine weitere Mail fragen wieder.
    if (err.status === 409) Object.assign(b, { sendeId: neueKennung() }, err.daten?.konflikt ? { bestaetigt: err.daten.konflikt } : { beantwortet: true });
    if (err.status === 404 && b.id) b.mailWeg = true;
    if (err.daten?.kiHaken) vorschlagErkannt(b);
    // Ohne Antwort vom Dashboard ist offen, ob die Mail raus ist. Dieselbe Sendekennung verhindert eine zweite.
    b.fehler = err.status ? err.message : 'Keine Verbindung zum Dashboard. Bitte gleich noch einmal auf „Senden“ klicken, die Mail geht dabei nicht doppelt raus.';
    // Wer schon weitergeklickt hat, saehe den Fehler im Schreibfenster nicht.
    if (sichtbar() !== b.key) toast(`Mail an ${b.an}: ${b.fehler}`, 'err');
    merke(b); zeichne();
    if (err.status === 409) rueckfrage?.(b);
  }
}

async function bausteinSetzen(rumpf, text, neueBausteine) {
  const alteWeg = stehendeHinweise();
  try { neueBausteine((await orgSchreiben('/api/laden/post-baustein', rumpf)).bausteine); alteWeg(); toast(text); } catch (err) { toast(netzText(err), 'err'); }
}

export function briefKlick(e, { wer, platz = null, zeichne, gesendet, rueckfrage = null, vorDemSenden = null, oeffne, bausteine = [], neueBausteine }) {
  const von = a => e.target.closest(`[${a}]`);
  let el;
  if ((el = von('data-brief-zeigen'))) { const b = briefe.get(el.dataset.briefZeigen); if (b) oeffne(b.id, b.id ? null : b.key); return true; }
  if ((el = von('data-brief-weg'))) { const b = briefe.get(el.dataset.briefWeg); if (b && !b.laeuft && (!angefangen(b) || window.confirm('Angefangene Mail verwerfen?'))) { verwirf(b); zeichne(); } return true; }
  if ((el = von('data-brief-loesen'))) {
    const b = briefe.get(el.dataset.briefLoesen);
    if (!b || b.laeuft) return true;
    verwirf(b);
    Object.assign(b, { key: `neu:${neueKennung()}`, art: 'neu', id: null, original: [], fehler: '', mailWeg: false });
    briefe.set(b.key, b); merke(b); oeffne(null, b.key);
    return true;
  }
  const b = briefVon(e.target);
  if (!b) return false;
  if (von('data-brief-senden')) { if (!b.laeuft && !b.laedt && !b.fragt) senden(b, { wer, platz, zeichne, gesendet, rueckfrage, vorDemSenden }); return true; }
  if (von('data-brief-ki')) { if (!b.ki.laeuft) entwurf(b, zeichne); return true; }
  if (von('data-brief-vorschlag') || von('data-brief-vorschlag-weg')) { vorschlagKlick(e, b, { zeichne, merke }); return true; }
  if ((el = von('data-brief-datei-weg'))) { b.dateien.splice(Number(el.dataset.briefDateiWeg), 1); merke(b); zeichne(); return true; }
  if (von('data-brief-baustein-neu')) {
    if (!b.text.trim()) { toast('Bitte erst den Text schreiben, der gemerkt werden soll.', 'err'); return true; }
    const titel = window.prompt('Name für den Textbaustein, zum Beispiel „Muster unterwegs“. Bitte keine Kundennamen im Text lassen.');
    if (titel?.trim() && (!bausteine.some(x => x.titel.toLowerCase() === titel.trim().toLowerCase()) || window.confirm('Diesen Baustein gibt es schon. Ersetzen?'))) bausteinSetzen({ titel, text: b.text }, 'Textbaustein gemerkt', neueBausteine);
    return true;
  }
  if ((el = von('data-brief-baustein-weg'))) {
    const x = bausteine[Number(el.dataset.briefBausteinWeg)];
    if (x && window.confirm(`Textbaustein „${x.titel}“ entfernen? Er ist dann für alle weg.`)) bausteinSetzen({ titel: x.titel, text: '' }, 'Textbaustein entfernt', neueBausteine);
    return true;
  }
  return false;
}
