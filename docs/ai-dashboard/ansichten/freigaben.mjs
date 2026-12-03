/**
 * Ansicht "Freigaben" (#/freigaben, nur Inhaber): Entscheidungen, die auf einen Menschen warten.
 */
import { state } from '../kern/zustand.mjs';
import { esc, fmtDate, since, ago, newIssueUrl, plural, toast } from '../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { darfAnsicht } from '../kern/router.mjs';
import { aktualisiereNavZahlen } from '../kern/navigation.mjs';
import { emptyState } from '../bausteine/karten.mjs';
import { prioBadge, statusBadge, taskLink, taskRow, echterSchritt } from '../bausteine/aufgaben.mjs';
import { entscheidungsGruppen } from '../lib/model.mjs';
import { personName } from '../kern/konfig.mjs';

export function viewFreigaben() {
  ensureWerkbankFragen();
  ensureFreigabenListe();
  const gruppen = entscheidungsGruppen(state.tasks);
  const open = gruppen.fuerDich.sort((a, b) => a.priorityRank - b.priorityRank);
  const reviews = state.tasks.filter(t => t.status === 'review');
  const history = state.tasks.filter(t => !t.open && (t.isDecision || t.labels.includes('reviewer:mensch'))).sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || '')).slice(0, 15);
  return `
    <div class="page-head"><div><h1>Entscheidungen</h1><p class="sub">Hier entscheidest du, was auf dich wartet – jede Frage mit Empfehlung.</p></div>
      <a class="btn" href="${newIssueUrl({ template: 'entscheidung.yml' })}" target="_blank" rel="noopener">Entscheidung anlegen ↗</a></div>
    ${vorbereitetBlock()}
    ${fragenBlock()}
    <section class="card"><div class="card-head"><h2>Offen (${open.length})</h2></div>
      ${open.length ? `<div class="grid grid-2">${open.map(decisionCard).join('')}</div>` : emptyState('Nichts zu entscheiden.', 'Wenn eine Entscheidung ansteht, lege sie mit Frage, Optionen und Empfehlung an.', { href: newIssueUrl({ template: 'entscheidung.yml' }), text: 'Entscheidung anlegen ↗' })}
      ${werkbankHinweis()}
    </section>
    ${nochNichtReif(gruppen)}
    <section class="card section"><div class="card-head"><h2>Zur Prüfung (${reviews.length})</h2><a class="more" href="#/arbeit?view=review">Als Liste</a></div>
      ${reviews.length ? `<div class="rows">${reviews.map(t => taskRow(t)).join('')}</div>` : emptyState('Nichts zu prüfen.', '')}
    </section>
    <section class="card section"><div class="card-head"><h2>Verlauf</h2><span class="more muted">abgeschlossene Entscheidungen</span></div>
      ${history.length ? `<div class="rows">${history.map(t => `<div class="row" data-open="${t.number}" tabindex="0" role="button"><div><div class="t">${esc(t.title)}</div><div class="m"><span>${statusBadge(t)}</span><span>${t.decision?.outcome ? `Ergebnis: ${esc(t.decision.outcome)}` : 'Ergebnis im Issue-Verlauf'}</span><span>${fmtDate(t.closedAt)}</span></div></div></div>`).join('')}</div>` : '<p class="small muted">Noch keine abgeschlossenen Entscheidungen. Der vollständige Verlauf jeder Entscheidung liegt unveränderbar im GitHub-Issue.</p>'}
    </section>`;
}

/**
 * Fragen zu Shop & Technik stehen mit Optionen und Empfehlung in „Ideen & Fragen“ (Werkbank,
 * eigene Anwendung). Das Control Center kennt deren Inhalt nicht - es zeigt nur den Weg dorthin,
 * damit „Entscheidungen“ nicht wie die vollstaendige Liste wirkt (Rundgang 26.10.).
 */
function werkbankHinweis() {
  let href = null;
  try { const u = new URL(String(state.capabilities?.dashboards?.werkbank || '')); href = u.protocol === 'https:' ? u.toString() : null; } catch { href = null; }
  if (!href) return '';
  return `<p class="small muted" style="margin:12px 0 0">Weitere Fragen zu Shop und Technik – mit Optionen und Empfehlung – beantwortest du in „Ideen &amp; Fragen“. <a href="${esc(href)}" target="_blank" rel="noopener">Ideen &amp; Fragen öffnen ↗</a></p>`;
}

/**
 * Was nicht beim Inhaber liegt oder noch keine Optionen hat, zaehlt nicht als offen (A8) - bleibt
 * aber sichtbar, damit nichts verschwindet. Je Zeile ein Satz, warum es hier steht.
 */
function nochNichtReif({ vorbereitet, beiAnderen }) {
  const zeilen = [
    ...vorbereitet.map(t => [t, 'Optionen fehlen noch – wird vorbereitet']),
    ...beiAnderen.map(t => [t, `entscheidet ${personName(t.decision?.decider || t.owner)}`]),
  ];
  if (!zeilen.length) return '';
  return `<section class="card section"><div class="card-head"><h2>Noch nicht für dich (${zeilen.length})</h2><span class="more muted">zählt nicht als offen</span></div>
    <div class="rows">${zeilen.map(([t, grund]) => `<div class="row" data-open="${t.number}" tabindex="0" role="button"><div><div class="t">${esc(t.title)}</div><div class="m"><span>${esc(grund)}</span><span>wartet ${since(t.updatedAt)}</span></div></div></div>`).join('')}</div>
  </section>`;
}

function decisionCard(t) {
  const d = t.decision || {};
  const decider = personName(d.decider || t.owner || null) || null;
  // Ohne Optionen ist die Vorlage unvollstaendig: dann ist "Rueckfrage" der naheliegende Schritt.
  const vollstaendig = Boolean(d.options?.length);
  return `<article class="card" style="box-shadow:none">
    <div class="card-head"><h3>${prioBadge(t)} ${taskLink(t)}</h3>${t.due ? `<span class="small ${t.overdue ? 'warnc' : 'muted'}">Frist ${fmtDate(t.due)}</span>` : ''}</div>
    ${(d.question || t.blocker || echterSchritt(t)) && (d.question || t.blocker || echterSchritt(t)) !== t.title ? `<p style="font-weight:600;margin-bottom:6px">${esc(d.question || t.blocker || echterSchritt(t))}</p>` : ''}
    ${d.options?.length ? `<ol style="margin:0 0 8px;padding-left:18px;font-size:.9rem">${d.options.map(o => `<li>${esc(o)}</li>`).join('')}</ol>` : '<p class="notice warn small" style="margin-bottom:8px">Keine Optionen hinterlegt – im Issue unter „Optionen" ergänzen oder nachfragen.</p>'}
    ${d.recommendation ? `<div class="notice" style="margin-bottom:8px"><b>Empfehlung:</b> ${esc(d.recommendation)}</div>` : ''}
    ${t.risk ? `<p class="small muted">Risiko: ${esc(t.risk)}</p>` : ''}
    <div class="m small muted" style="display:flex;gap:12px;flex-wrap:wrap;margin:8px 0"><span>Entscheider:in ${decider ? `<b>${esc(decider)}</b>` : '<span class="badge gap">fehlt</span>'}</span><span>${statusBadge(t)}</span><span>wartet ${since(t.updatedAt)}</span></div>
    <div class="decide-actions">
      ${vollstaendig
        ? `<button class="btn btn-sm btn-primary" data-decide="approve" data-task="${t.number}">Freigeben</button>
      <button class="btn btn-sm" data-decide="reject" data-task="${t.number}">Ablehnen</button>
      <button class="btn btn-sm" data-decide="question" data-task="${t.number}">Rückfrage</button>`
        : `<button class="btn btn-sm btn-primary" data-decide="question" data-task="${t.number}" title="Vorlage ohne Optionen – erst nachfragen">Rückfrage stellen</button>
      <button class="btn btn-sm" data-decide="approve" data-task="${t.number}">Trotzdem freigeben</button>`}
      <details class="more-actions"><summary class="btn btn-sm btn-ghost">Mehr</summary><div>
        ${vollstaendig ? '' : `<button class="btn btn-sm" data-decide="reject" data-task="${t.number}">Ablehnen</button>`}
        <button class="btn btn-sm" data-decide="delegate" data-task="${t.number}">Delegieren</button>
        <button class="btn btn-sm" data-decide="later" data-task="${t.number}">Später</button>
      </div></details>
    </div>
  </article>`;
}

/*
 * Fragen von Claude zu Werkbank-Aufgaben (privat, $TP_PRIVAT_DIR/werkbank-fragen.json). Ein
 * Claude-Lauf legt sie per `npm run werkbank:frage -- neu` an, wenn er nicht weiterkommt, und holt
 * die Antwort beim naechsten Lauf ab. Nur wer "Entscheidungen" sehen darf, laedt sie.
 */
let fragen = null;
let fragenLaden = false;

export function ensureWerkbankFragen() {
  if (fragen || fragenLaden || !darfAnsicht('freigaben')) return;
  fragenLaden = true;
  fetchEinkauf('/api/werkbank/fragen').then(d => {
    fragen = d; fragenLaden = false;
    if (['heute', 'freigaben'].includes(state.route?.view)) render(); else aktualisiereNavZahlen();
  });
}

/** Zahl am Menuepunkt "Entscheidungen" und auf "Heute". */
export function werkbankFragenOffen() { return fragen?.offen?.length || 0; }

/** Eine Zeile auf "Heute", nur wenn Claude wartet. */
export function werkbankFragenZeile() {
  ensureWerkbankFragen();
  const n = werkbankFragenOffen();
  if (!n) return '';
  return `<p class="notice warn werkbank-fragen-zeile"><a href="#/freigaben"><b>${esc(plural(n, 'Frage', 'Fragen'))} von Claude</b> – Claude kommt bei einer Werkbank-Aufgabe ohne deine Antwort nicht weiter. Beantworten →</a></p>`;
}

function fragenBlock() {
  if (!fragen) return darfAnsicht('freigaben') ? '<section class="card"><p class="small muted">Fragen von Claude werden geladen …</p></section>' : '';
  if (!fragen.verfuegbar) return `<section class="card"><p class="notice warn">Fragen von Claude konnten nicht geladen werden: ${esc(fragen.hinweis || 'unbekannter Fehler')}</p></section>`;
  const { offen = [], beantwortet = [] } = fragen;
  if (!offen.length && !beantwortet.length) return '';
  return `<section class="card werkbank-fragen"><div class="card-head"><h2>Fragen von Claude (${offen.length})</h2><span class="more muted">zu Werkbank-Aufgaben</span></div>
    ${offen.length ? `<div class="grid grid-2">${offen.map(frageKarte).join('')}</div>` : '<p class="small muted">Keine offene Frage – Claude arbeitet weiter.</p>'}
    ${beantwortet.length ? `<details class="werkbank-beantwortet"><summary>Beantwortet (${beantwortet.length}) – Claude macht beim nächsten Lauf weiter</summary>
      <div class="rows">${beantwortet.map(f => `<div class="row"><div><div class="t">${esc(f.werkbankId)} · ${esc(f.frage)}</div><div class="m"><span>Antwort: <b>${esc(f.antwort.label || '')}</b>${f.antwort.freitext ? ` – ${esc(f.antwort.freitext)}` : ''}</span><span>${esc(f.antwort.von || '')}, ${fmtDate(f.antwort.am)}</span><span>${f.uebernommen ? 'von Claude übernommen' : 'wartet auf den nächsten Lauf'}</span></div></div></div>`).join('')}</div>
    </details>` : ''}
  </section>`;
}

function frageKarte(f) {
  // Die Empfehlung ist vorgewaehlt: wer ihr folgt, braucht nur "Antwort senden".
  return `<form class="card werkbank-frage" style="box-shadow:none" data-werkbank-frage="${esc(f.id)}">
    <div class="card-head"><h3>${esc(f.werkbankId)}${f.titel ? ` · ${esc(f.titel)}` : ''}</h3><span class="small muted">gefragt ${since(f.gestellt)}</span></div>
    <fieldset class="zl-wahl"><legend>${esc(f.frage)}</legend>
      ${f.optionen.map(o => `<label><input type="radio" name="label" value="${esc(o.label)}"${o.label === f.empfehlung ? ' checked' : ''}><span class="zl-wahl-text"><span>${esc(o.label)}${o.label === f.empfehlung ? ' <span class="badge p3">Empfehlung</span>' : ''}</span>${o.beschreibung ? `<span class="small muted">${esc(o.beschreibung)}</span>` : ''}</span></label>`).join('')}
    </fieldset>
    ${f.freitextErlaubt ? `<label class="werkbank-freitext" style="display:grid;gap:4px;margin-top:10px"><span class="small muted">Ergänzung (optional)</span><textarea name="freitext" rows="2" maxlength="1000" style="width:100%;font:inherit"></textarea></label>` : ''}
    <div class="decide-actions" style="margin-top:12px"><button class="btn btn-primary" type="submit">Antwort senden</button></div>
  </form>`;
}

/** Absenden einer Frage-Karte (aus ereignisse.mjs, submit). */
export function freigabenAbsenden(e) {
  const form = e.target.closest?.('form[data-werkbank-frage]');
  if (!form) return false;
  e.preventDefault();
  const daten = new FormData(form);
  const knopf = form.querySelector('button[type="submit"]');
  knopf.disabled = true;
  orgSchreiben('/api/werkbank/antworten', { id: form.dataset.werkbankFrage, label: daten.get('label') || '', freitext: daten.get('freitext') || '' })
    .then(() => { toast('Antwort gesendet – Claude macht beim nächsten Lauf weiter.', 'ok'); fragen = null; ensureWerkbankFragen(); })
    .catch(err => { knopf.disabled = false; toast(`Antwort nicht gesendet: ${err.message}`, 'crit'); });
  return true;
}

/*
 * "Vorbereitet - nur noch pruefen": alles, was der Sekretaer (Automatik) vorbereitet hat, an einer
 * Stelle zum Abhaken (private Daten, $TP_PRIVAT_DIR/sekretaer/freigaben.json). v1 sendet und loest
 * nichts aus; die Knoepfe merken sich nur den Haken. Die Zahl fliesst bewusst NICHT in die
 * Menuezahl "Entscheidungen" (aktualisiereNavZahlen) ein: das waeren zwei verschiedene Dinge.
 */
let liste = null;
let listeLaden = false;

function ladeFreigabenListe() {
  listeLaden = true;
  return fetchEinkauf('/api/freigaben/liste').then(d => {
    liste = d; listeLaden = false;
    if (state.route?.view === 'freigaben') render();
  });
}

export function ensureFreigabenListe() {
  if (liste || listeLaden || !darfAnsicht('freigaben')) return;
  ladeFreigabenListe();
}

/** Nur diese Ziele werden zum Link; alles andere zeigt keinen Knopf (esc() allein sichert keine Adresse). */
function freigabeLink(v) {
  if (v.intern) {
    if (v.link === '#/ausschreibungen') return { href: '#/ausschreibungen', text: 'Ansehen', extern: false };
    // "Einkauf klaeren": Bestellen > Je Auftrag, mit der Vorgangsnummer in der Suche.
    if (typeof v.link === 'string' && /^#\/einkauf\?abq=%23\d{3,8}$/.test(v.link)) return { href: v.link, text: 'Ansehen', extern: false };
    return null;
  }
  return typeof v.link === 'string' && v.link.startsWith('https://mail.google.com/mail/u/0/#all/') ? { href: v.link, text: 'In Gmail öffnen ↗', extern: true } : null;
}

/** Feste Gruende bei "Nicht noetig" (gleiche Werte wie GRUENDE in operations/lib/freigabe-liste.mjs). */
const GRUND_TEXT = { 'schon-erledigt': 'schon erledigt', unbrauchbar: 'Entwurf unbrauchbar', 'nicht-relevant': 'nicht relevant', doppelt: 'doppelt' };
/** Zeile, an der gerade nach dem Grund gefragt wird (ein Klick auf "Nicht nötig" öffnet sie). */
let grundFuer = null;

function freigabeZeile(v) {
  const l = freigabeLink(v);
  // Von selbst geloeste Arten (Einkauf) werden nie von Hand abgehakt: nur "Ansehen".
  const abhakbar = v.abhakbar !== false;
  const nachGrund = abhakbar && grundFuer === v.nummer;
  return `<div class="row vorbereitet-zeile" data-freigabe="${esc(v.nummer)}">
    <div><div class="t">${esc(v.art)}</div>
      <div class="m"><span>${esc(v.nummer)}</span>${v.zusatz ? `<span>${esc(v.zusatz)}</span>` : ''}${v.seit ? `<span>${esc(since(v.seit))}</span>` : ''}</div></div>
    <div class="r">
      ${l ? `<a class="btn btn-sm" href="${esc(l.href)}"${l.extern ? ' target="_blank" rel="noopener"' : ''}>${esc(l.text)}</a>` : ''}
      ${abhakbar && !nachGrund ? `<button class="btn btn-sm" type="button" data-freigabe-haken="erledigt" data-nummer="${esc(v.nummer)}">Erledigt</button>
      <button class="btn btn-sm" type="button" data-freigabe-grund-auf data-nummer="${esc(v.nummer)}">Nicht nötig</button>` : ''}
    </div>
    ${nachGrund ? `<div class="r vorbereitet-gruende" role="group" aria-label="Warum nicht nötig?"><span class="small muted">Warum nicht nötig?</span>
      ${Object.entries(GRUND_TEXT).map(([k, t]) => `<button class="btn btn-sm" type="button" data-freigabe-haken="nicht-noetig" data-grund="${esc(k)}" data-nummer="${esc(v.nummer)}">${esc(t)}</button>`).join('')}
      <button class="btn btn-sm btn-ghost" type="button" data-freigabe-grund-zu>Zurück</button></div>` : ''}
  </div>`;
}

/** "Mo 04:30" - fuer den woechentlichen Lauf ist der Wochentag die Auskunft, nicht "vor 3 Tagen". */
function wochentagZeit(iso) {
  const d = new Date(iso);
  return `${d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')} ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Ruhige Zeile unter der Liste: wann jede Quelle zuletzt vollstaendig gelaufen ist; eine veraltete in Warnfarbe. */
function standZeile(quellen) {
  if (!quellen.length) return '';
  const teil = q => {
    const wann = q.zuletzt ? (q.name === 'Ausschreibungen' ? wochentagZeit(q.zuletzt) : ago(q.zuletzt)) : q.hinweis || 'noch kein Lauf';
    return `<span${q.ok ? '' : ' class="stand-warn"'}>${esc(q.name)} ${esc(wann)}</span>`;
  };
  return `<p class="small muted vorbereitet-stand">Stand: ${quellen.map(teil).join(' · ')}</p>`;
}

/** Eine nicht aktuelle Quelle: Klartext statt Zahl, und der Hinweis, dass die Liste unvollstaendig sein kann. */
function quellenWarnung(q) {
  const wann = q.zuletzt ? `${since(q.zuletzt)} nicht aktualisiert` : 'noch nicht gelaufen';
  return `${q.name} ${wann} – die Liste kann unvollständig sein.`;
}

function vorbereitetBlock() {
  if (!darfAnsicht('freigaben')) return '';
  if (!liste) return '<p class="small muted">Vorbereitetes wird geladen …</p>';
  if (liste.verfuegbar === false) return `<section class="card"><p class="notice warn">Vorbereitetes konnte nicht geladen werden: ${esc(liste.hinweis || 'unbekannter Fehler')}</p></section>`;
  const offen = liste.offen || [];
  const quellen = liste.quellen || [];
  const fehler = (liste.fehler || []).map(f => `<p class="notice warn small">Nicht vollständig: ${esc(f)}</p>`).join('');
  // Eine unlesbare Quelle steht schon oben als Fehler; hier nur die zu alten oder nie gelaufenen.
  const veraltet = quellen.filter(q => !q.ok && q.hinweis !== 'nicht lesbar').map(q => `<p class="notice warn small">${esc(quellenWarnung(q))}</p>`).join('');
  const stand = standZeile(quellen);
  // Leer: ein ruhiger Satz statt einer Karte - aber nie, solange eine Quelle nicht aktuell ist.
  if (!offen.length && !fehler && !veraltet) return `<p class="small muted vorbereitet-leer">Nichts vorbereitet.</p>${stand}`;
  return `<section class="card vorbereitet"><div class="card-head"><h2>Vorbereitet – nur noch prüfen (${offen.length})</h2>${liste.erledigtHeute ? `<span class="more muted">heute abgehakt: ${liste.erledigtHeute}</span>` : ''}</div>
    ${fehler}${veraltet}
    ${offen.length ? `<div class="rows">${offen.map(freigabeZeile).join('')}</div>` : ''}
    ${stand}
  </section>`;
}

const HAKEN_TEXT = { erledigt: 'erledigt', 'nicht-noetig': 'nicht nötig' };

/** Klicks der Freigabe-Liste (aus ereignisse.mjs, click): "Erledigt", "Nicht nötig" mit Grund, "Zurück". */
export function freigabenKlick(e) {
  const knopf = e.target.closest?.('[data-freigabe-haken]');
  if (knopf) {
    e.preventDefault();
    const { nummer, grund } = knopf.dataset;
    const status = knopf.dataset.freigabeHaken;
    knopf.disabled = true;
    orgSchreiben('/api/freigaben/abhaken', { nummer, status, ...(grund ? { grund } : {}) })
      .then(() => { grundFuer = null; toast(`${nummer} als ${HAKEN_TEXT[status] || status} abgehakt.`, 'ok'); return ladeFreigabenListe(); })
      .catch(err => { knopf.disabled = false; toast(`Nicht abgehakt: ${err.message}`, 'crit'); });
    return true;
  }
  const auf = e.target.closest?.('[data-freigabe-grund-auf]');
  if (auf) { e.preventDefault(); grundFuer = auf.dataset.nummer; if (state.route?.view === 'freigaben') render(); return true; }
  if (e.target.closest?.('[data-freigabe-grund-zu]')) { e.preventDefault(); grundFuer = null; if (state.route?.view === 'freigaben') render(); return true; }
  return false;
}
