/**
 * Karte "Seit gestern" mit Feierabend-Uebergabe (23.12.2026) - auf "Heute" und in der Laden-Ansicht (#/laden).
 *
 * Morgens oben: die offene Uebergabe vom Vorabend, dann was seitdem neu ist (Zeilen rechnet der Server,
 * lib/uebergabe.mjs seitGestern - hoechstens fuenf, jede fuehrt zum Vorgang). Abends: "Feierabend-Übergabe"
 * zeigt den Stand (erledigt / offen bei wem / rot, ebenfalls vom Server) und ein Feld "Für morgen"; Speichern
 * legt den Tageseintrag in laden-aufgaben.json an oder ergaenzt ihn (operations/lib/laden.mjs uebergebe).
 * "Gelesen" ist das Abhaken einer Laden-Aufgabe (POST /api/laden/aufgabe-erledigt).
 *
 * Zwei Plaetze: Solange "Heute" oder "Laden" offen ist, fragt diese Karte jede Minute nur die Uebergaben ab
 * (GET /api/laden/uebergabe, eine kleine Datei) - eine neue Uebergabe steht am anderen Platz nach hoechstens 60 s.
 * Der Text "Für morgen" liegt beim Tippen auch im Browser (localStorage), damit Neuladen ihn nicht wegnimmt.
 */
import { state } from '../kern/zustand.mjs';
import { esc, toast } from '../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { istNurLesend } from '../kern/sitzung.mjs';

export const ABFRAGE_MS = 60 * 1000;
const UEBERSICHT_FRISCH_MS = 3 * 60 * 1000;
const ENTWURF_KEY = 'tp-uebergabe-entwurf';
const WER_KEY = 'tp-uebergabe-wer';
const TEXT_MAX = 1000;

/** uebersicht: GET /api/laden/uebersicht (nur fuer "Heute"; der Laden hat seine eigene). frisch: GET /api/laden/uebergabe. */
export const ueb = { uebersicht: null, uebersichtAm: 0, laedtUebersicht: false, frisch: null, laedtFrisch: false, formOffen: false, formStand: null, wer: null, timer: null, laeuft: false };

const speicher = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const berlinTag = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);

/** Entwurf "Für morgen": gilt nur am Tag, an dem er getippt wurde. */
export function entwurfLesen(s = speicher(), jetzt = new Date()) {
  try {
    const e = JSON.parse(s?.getItem(ENTWURF_KEY) || 'null');
    return e && e.tag === berlinTag(jetzt) && typeof e.text === 'string' ? e.text : null;
  } catch { return null; }
}
export function entwurfSchreiben(text, s = speicher(), jetzt = new Date()) {
  try { s?.setItem(ENTWURF_KEY, JSON.stringify({ tag: berlinTag(jetzt), text: String(text).slice(0, TEXT_MAX) })); } catch { /* voller Speicher: Text bleibt im Feld */ }
}
export function entwurfLoeschen(s = speicher()) { try { s?.removeItem(ENTWURF_KEY); } catch { /* egal */ } }
const werGemerkt = () => { try { return speicher()?.getItem(WER_KEY) || null; } catch { return null; } };

/** Beim Betreten und Verlassen von "Heute"/"Laden": Abfrage jede Minute an oder aus. */
export function uebergabeRouteAbgleichen() {
  const an = ['heute', 'laden'].includes(state.route.view);
  if (an && !ueb.timer) ueb.timer = setInterval(() => { if (!document.hidden) holeFrisch(); }, ABFRAGE_MS);
  if (!an && ueb.timer) { clearInterval(ueb.timer); Object.assign(ueb, { timer: null, formOffen: false }); }
}

/** Nur "Heute": die volle Laden-Uebersicht (Zeilen "Seit gestern", Stand fuer die Uebergabe), hoechstens alle 3 Minuten. */
export function ensureSeitGestern({ neu = false } = {}) {
  if (ueb.laedtUebersicht || (!neu && ueb.uebersicht && Date.now() - ueb.uebersichtAm < UEBERSICHT_FRISCH_MS)) return;
  ueb.laedtUebersicht = true;
  fetchEinkauf('/api/laden/uebersicht').then((d) => {
    Object.assign(ueb, { uebersicht: d, uebersichtAm: Date.now(), laedtUebersicht: false });
    if (state.route.view === 'heute') render();
  });
}

const stempel = l => JSON.stringify((l || []).map(u => [u.id, u.erledigtAm, ...(u.teile || []).map(t => t.am)]));

async function holeFrisch() {
  if (ueb.laedtFrisch) return;
  ueb.laedtFrisch = true;
  const vorher = stempel(ueb.frisch?.uebergaben);
  const d = await fetchEinkauf('/api/laden/uebergabe');
  ueb.laedtFrisch = false;
  if (!d?.verfuegbar) return;
  ueb.frisch = { ...d, am: Date.now() };
  // Nur neu zeichnen, wenn sich etwas getan hat - sonst wackelt die Seite jede Minute.
  if (stempel(d.uebergaben) !== vorher && ['heute', 'laden'].includes(state.route.view)) render();
}

/**
 * Die minuetliche Abfrage gewinnt: sie ist nie aelter als 60 s und wird nach jedem eigenen Speichern sofort
 * wiederholt. Bis sie einmal da ist, gelten die Uebergaben aus der Uebersicht.
 */
export function offeneUebergaben(d) {
  return ueb.frisch ? ueb.frisch.uebergaben || [] : d?.uebergaben || [];
}

const zeit = iso => new Date(iso).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const liste = (titel, l, leer) => `<div class="sg-stand-teil"><h4>${esc(titel)}</h4>${l?.length ? `<ul>${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="muted">${esc(leer)}</p>`}</div>`;
const standHtml = s => `<div class="sg-stand">${liste('Heute erledigt', s?.erledigt, 'Nichts eingetragen.')}${liste('Offen – wer kümmert sich', s?.offen, 'Nichts offen.')}${liste('Rot geblieben', s?.rot, 'Nichts Rotes.')}</div>`;

function uebergabeZeile(u, lesen) {
  const teile = u.teile || [];
  const wer = [...new Set(teile.map(t => t.wer))].join(', ');
  return `<li class="sg-zeile sg-uebergabe">
    <div class="sg-text">
      <p class="sg-titel">Übergabe von ${esc(wer)}</p>
      ${teile.map(t => `<div class="sg-teil"><p class="small muted">${esc(t.wer)} · ${esc(zeit(t.am))}</p><p class="sg-fuer-morgen">${t.text ? esc(t.text) : '<span class="muted">Kein Text für morgen.</span>'}</p>
        <details class="sg-stand-auf"><summary>Stand beim Übergeben</summary>${standHtml(t.stand)}</details></div>`).join('')}
    </div>
    ${lesen ? '' : `<button type="button" class="btn btn-primary sg-knopf" data-uebergabe-gelesen="${esc(u.id)}">Gelesen</button>`}
  </li>`;
}

const vorgangZeile = z => `<li class="sg-zeile${z.ton ? ` ${esc(z.ton)}` : ''}"><a class="sg-link" href="${esc(z.href || '#/heute')}"><span class="sg-text"><span class="sg-titel">${esc(z.titel)}</span>${z.kontext ? `<span class="small muted">${esc(z.kontext)}</span>` : ''}</span><span class="sg-pfeil" aria-hidden="true">›</span></a></li>`;

/** Wer darf als Uebergebender gewaehlt werden: die Namen des Ladens, sonst der angemeldete Benutzer. */
function namen(d) {
  const ich = state.session?.benutzer?.name || null;
  const l = [...(d?.personen || [])];
  if (ich && !l.includes(ich)) l.push(ich);
  return l;
}

/** Eigener Teil von heute (zum Aendern statt Verdoppeln): basis = sein Zeitstempel. */
function eigenerTeil(d, wer) {
  const heute = berlinTag();
  const u = offeneUebergaben(d).find(x => x.tag === heute);
  return u?.teile?.find(t => t.wer === wer) || null;
}

function formular(d) {
  const auswahl = namen(d);
  const wer = auswahl.includes(ueb.wer) ? ueb.wer : auswahl.includes(werGemerkt()) ? werGemerkt() : auswahl.length === 1 ? auswahl[0] : null;
  ueb.wer = wer;
  const eigen = wer ? eigenerTeil(d, wer) : null;
  const text = entwurfLesen() ?? eigen?.text ?? '';
  // Momentaufnahme beim Oeffnen festhalten: ein Nachladen im Hintergrund darf das Formular nicht verschieben,
  // sonst landet der Klick auf "Speichern" in einer Zeile darunter (Klickstrecke 23.12.). Der Server rechnet neu.
  if (!ueb.formStand && d?.uebergabeStand) ueb.formStand = d.uebergabeStand;
  const stand = ueb.formStand;
  const namenHtml = auswahl.length
    ? `<fieldset class="sg-namen"><legend>Wer übergibt?</legend>${auswahl.map(n => `<label class="sg-name"><input type="radio" name="wer" value="${esc(n)}"${n === wer ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</fieldset>`
    : '<label class="sg-feld">Wer übergibt?<input type="text" name="wer" maxlength="40" required autocomplete="off"></label>';
  return `<form class="sg-form" data-uebergabe-form>
    <h3>Feierabend-Übergabe</h3>
    <p class="small muted">Das wird mitgespeichert (beim Speichern noch einmal aktualisiert):</p>
    ${stand ? standHtml(stand) : '<p class="muted">Stand wird geladen …</p>'}
    ${namenHtml}
    <label class="sg-feld" for="uebergabeFuerMorgen">Für morgen
      <textarea id="uebergabeFuerMorgen" name="text" rows="4" maxlength="${TEXT_MAX}" data-focus-erhalten data-uebergabe-text placeholder="Was soll die Frühschicht wissen? Zum Beispiel: Kunde ruft wegen Liefertermin an.">${esc(text)}</textarea>
    </label>
    <input type="hidden" name="basis" value="${esc(eigen?.am || '')}">
    <div class="sg-form-knoepfe"><button type="submit" class="btn btn-primary sg-knopf">${eigen ? 'Übergabe ändern' : 'Übergabe speichern'}</button><button type="button" class="btn sg-knopf" data-uebergabe-abbrechen>Abbrechen</button></div>
  </form>`;
}

/**
 * Die Karte. `d` ist die Antwort von /api/laden/uebersicht (Laden: laden.daten, Heute: ueb.uebersicht).
 * Ohne Daten eine ruhige Ladezeile, bei Stoerung ein Satz - nie erfundene Zeilen.
 */
export function seitGesternKarte(d) {
  const lesen = istNurLesend();
  if (!ueb.frisch && !ueb.laedtFrisch) holeFrisch();
  const knopf = lesen || ueb.formOffen ? '' : '<button type="button" class="btn sg-knopf" data-uebergabe-neu>Feierabend-Übergabe</button>';
  const kopf = sub => `<div class="sg-kopf"><div><h2 id="seitGestern">Seit gestern</h2>${sub ? `<p class="small muted">${esc(sub)}</p>` : ''}</div>${knopf}</div>`;
  if (!d) return `<section class="seit-gestern" aria-labelledby="seitGestern">${kopf('')}<p class="muted">Wird geladen …</p></section>`;
  if (d.fehler || !d.seitGestern) return `<section class="seit-gestern" aria-labelledby="seitGestern">${kopf('')}${ueb.formOffen ? formular(d) : ''}<p class="muted">Was seit gestern neu ist, lässt sich gerade nicht laden. Die Übergabe geht trotzdem.</p></section>`;
  const sg = d.seitGestern;
  const offen = offeneUebergaben(d);
  const andere = (sg.zeilen || []).filter(z => z.art !== 'uebergabe');
  const platz = Math.max(0, 5 - offen.length);
  const weitere = (sg.weitere || 0) + Math.max(0, andere.length - platz);
  const sub = `Neu seit ${zeit(sg.seit)}${sg.durchUebergabe ? ' (letzte Übergabe)' : ''}`;
  const zeilen = [...offen.map(u => uebergabeZeile(u, lesen)), ...andere.slice(0, platz).map(vorgangZeile)];
  return `<section class="seit-gestern" aria-labelledby="seitGestern">
    ${kopf(sub)}
    ${ueb.formOffen ? formular(d) : ''}
    ${zeilen.length ? `<ul class="sg-liste">${zeilen.join('')}</ul>` : '<p class="sg-leer">Seit gestern ist nichts Neues dazugekommen.</p>'}
    ${weitere ? `<a class="sg-weitere" href="#/heute?sicht=laden">${weitere} weitere – alle ansehen</a>` : ''}
  </section>`;
}

async function nachSchreiben(neuLaden) {
  await holeFrisch();
  if (typeof neuLaden === 'function') await neuLaden();
  else ensureSeitGestern({ neu: true });
  render();
}

/** Klicks der Karte; `neuLaden` holt die Uebersicht der Ansicht neu (Laden). */
export function uebergabeKlick(e, neuLaden = null) {
  const t = e.target;
  if (t.closest('[data-uebergabe-neu]')) {
    ueb.formOffen = true;
    ueb.formStand = null;
    // Kein Nachladen beim Oeffnen: der Server rechnet den Stand beim Speichern ohnehin neu.
    render();
    // Schreibmarke ans Ende: ein wiederhergestellter Entwurf wird weitergeschrieben, nicht von vorn ueberschrieben.
    const feld = document.querySelector('#uebergabeFuerMorgen');
    if (feld) { feld.focus(); feld.setSelectionRange(feld.value.length, feld.value.length); }
    return true;
  }
  if (t.closest('[data-uebergabe-abbrechen]')) { ueb.formOffen = false; ueb.formStand = null; render(); return true; }
  const name = t.closest('.sg-name input[name="wer"]');
  if (name) { ueb.wer = name.value; try { speicher()?.setItem(WER_KEY, name.value); } catch { /* egal */ } render(); return true; }
  const gelesen = t.closest('[data-uebergabe-gelesen]');
  if (gelesen) {
    gelesen.disabled = true;
    orgSchreiben('/api/laden/aufgabe-erledigt', { id: gelesen.dataset.uebergabeGelesen })
      .then(() => { toast('Übergabe gelesen'); return nachSchreiben(neuLaden); })
      .catch((err) => { gelesen.disabled = false; toast(`Fehler: ${err.message}`, 'crit'); });
    return true;
  }
  return false;
}

/** Tippen in "Für morgen": sofort als Entwurf merken (Neuladen, Absturz, versehentlich geschlossen). */
export function uebergabeEingabe(e) {
  if (!e.target.matches?.('[data-uebergabe-text]')) return false;
  entwurfSchreiben(e.target.value);
  return true;
}

let speichertGerade = false;
export function uebergabeAbsenden(e, neuLaden = null) {
  const form = e.target.closest?.('[data-uebergabe-form]');
  if (!form) return false;
  e.preventDefault();
  if (speichertGerade) return true;
  const f = new FormData(form);
  const wer = String(f.get('wer') || '').trim();
  if (!wer) { toast('Bitte auswählen, wer übergibt.', 'warn'); return true; }
  speichertGerade = true;
  const knopf = form.querySelector('[type=submit]');
  if (knopf) knopf.disabled = true;
  orgSchreiben('/api/laden/uebergabe', { wer, text: String(f.get('text') || ''), basis: String(f.get('basis') || '') || null })
    .then(() => {
      entwurfLoeschen();
      ueb.formOffen = false;
      ueb.formStand = null;
      toast('Übergabe gespeichert – sie steht morgen früh oben.');
      return nachSchreiben(neuLaden);
    })
    // Text bleibt im Feld und als Entwurf: nichts muss neu getippt werden.
    .catch((err) => { toast(`Fehler: ${err.message}`, 'crit'); if (knopf) knopf.disabled = false; })
    .finally(() => { speichertGerade = false; });
  return true;
}
