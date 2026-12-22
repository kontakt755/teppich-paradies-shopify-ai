/**
 * Ansicht "Ladenpost" (#/post): Laden-Postfach im Vollbild. Vier Spalten: Arbeit und Ordner, Mails, Mail, Kunde.
 * Das Schreibfenster steht in ansichten/post-schreiben.mjs. Gesendet wird nur mit dem Knopf "Senden".
 * Mails erscheinen ausschliesslich als Text (kein fremdes HTML, keine nachgeladenen Bilder, keine Links).
 */
import { state } from '../kern/zustand.mjs';
import { esc, fmtDate, fmtDateTime, toast } from '../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';
import { STAENDE, kurzZeit, sortiereVorgaenge, tagPlus, tagVon, teileZitat, verlaufMit } from '../lib/ladenpost.mjs';
import { briefBeginnen, briefEingabe, briefFuer, briefHinweis, briefKlick, briefMaske, briefOhneMail, netzText } from './post-schreiben.mjs';

const NEU_LADEN_MS = 60 * 1000;
const WER_KEY = 'tp-post-wer';
const leer = () => ({ arbeit: null, bereich: null, neu: Boolean(briefFuer(null)), datum: null, ordner: null, liste: null, wahl: null, mail: null, kunde: null, schluessel: '', q: '', laedtListe: false, laedtMehr: false, timer: null, anfrage: 0 });
let post = leer();
// Getippte Notizen je Mail: sie bleiben beim Umschalten und Verlassen der Ansicht stehen.
const notizen = new Map();
const hol = pfad => fetchEinkauf(pfad, { servertext: true });

const hier = () => state.route.view === 'post';
/** Neu zeichnen, ohne dass der Tastaturfokus auf dem Knopf verloren geht. */
function zeichne() {
  if (!hier()) return;
  const el = document.activeElement?.closest?.('#main button, #main select');
  const merkmal = el && [...el.attributes].find(a => /^data-(post|brief)-/.test(a.name));
  const spalte = el?.closest('[data-post-rolle]')?.dataset.postRolle;
  render();
  if (!merkmal || document.activeElement !== document.body) return;
  const neu = document.querySelector(`#main [${merkmal.name}="${CSS.escape(merkmal.value)}"]`) || (spalte && document.querySelector(`#main [data-post-rolle="${spalte}"] button`));
  neu?.focus({ preventScroll: true });
}
const adr = (pfad, p) => `/api/laden/${pfad}?${new URLSearchParams(p)}`;

export const werBinIch = () => { try { const w = localStorage.getItem(WER_KEY) || ''; return personen().includes(w) ? w : ''; } catch { return ''; } };
const personen = () => post.arbeit?.personen || post.ordner?.personen || post.kunde?.personen || [];

/** Beim Betreten und Verlassen der Route (gleiche Stellen wie ladenRouteAbgleichen). */
export function postRouteAbgleichen() {
  if (hier() && !post.timer) post.timer = setInterval(auffrischen, NEU_LADEN_MS);
  if (!hier() && post.timer) { clearInterval(post.timer); post = leer(); }
}

async function holeOrdner() {
  const p = post;
  const d = await hol('/api/laden/post-ordner');
  if (p !== post) return;
  // Ein Aussetzer beim stillen Auffrischen nimmt die vorhandenen Ordner nicht weg.
  if (!d.fehler || !post.ordner) post.ordner = d;
  zeichne();
}

async function holeArbeit() {
  const p = post;
  const d = await hol('/api/laden/post-vorgaenge');
  if (p !== post) return;
  if (!d.fehler || !post.arbeit) post.arbeit = d;
  zeichne();
}

/** Aktionen laufen nacheinander, keine geht verloren; nur derselbe Klick noch einmal wird uebergangen. */
let kette = Promise.resolve();
const offen = new Set();
function tu(pfad, rumpf, gut) {
  const schluessel = JSON.stringify([pfad, rumpf]);
  if (offen.has(schluessel)) return Promise.resolve(null);
  offen.add(schluessel);
  const lauf = kette.then(async () => {
    try {
      const r = await orgSchreiben(`/api/laden/${pfad}`, rumpf);
      toast(gut(r));
      return r;
    } catch (e) { toast(netzText(e), 'err'); return null; } finally { offen.delete(schluessel); }
  });
  kette = lauf;
  return lauf;
}

async function vorgang(aktion, { text = '', nachfassenAm = null } = {}) {
  const id = post.wahl;
  if (!werBinIch()) { toast('Bitte oben auswählen, wer du bist.', 'err'); document.querySelector('#postWer')?.focus(); return; }
  const name = post.kunde?.name || '';
  const v = await tu('post-vorgang', { id, aktion, text, wer: werBinIch(), nachfassenAm }, () => `Eingetragen${name ? ` bei ${name}` : ''}`);
  if (!v) return;
  if (text && (notizen.get(id) || '').trim() === text) notizen.delete(id);
  if (post.wahl === id && post.kunde) { post.kunde.vorgang = v; post.datum = null; }
  zeichne();
  holeArbeit();
}

async function verschiebe(ziel) {
  const id = post.wahl;
  if (!await tu('post-verschieben', { id, ziel }, r => `Verschoben nach ${r.nach}`)) return;
  if (post.liste?.mails) post.liste = { ...post.liste, mails: post.liste.mails.filter(m => m.id !== id) };
  if (post.wahl === id) Object.assign(post, { wahl: null, mail: null, kunde: null });
  zeichne();
  holeOrdner(); if (!(post.liste?.mails?.length > 40)) holeListe({ still: true }); holeArbeit();
}

async function markiere(id, gelesen) {
  try { await orgSchreiben('/api/laden/post-gelesen', { id, gelesen }); } catch (e) { if (!gelesen) toast(netzText(e), 'err'); return; }
  for (const m of [post.mail, ...(post.liste?.mails || [])]) if (m?.id === id) m.gelesen = gelesen;
  if (!gelesen) toast('Als ungelesen markiert');
  zeichne();
  holeOrdner();
}

/** Nach dem Senden: Mail gilt als beantwortet, Verlauf und Listen neu holen. */
export function nachDemSenden(brief) {
  if (!hier()) return;
  if (post.mail && post.wahl === brief.id && brief.art !== 'weiter') post.mail.beantwortet = true;
  if (post.wahl) holeKunde(post.wahl);
  holeOrdner(); if (!(post.liste?.mails?.length > 40)) holeListe({ still: true }); holeArbeit();
}

async function holeListe({ mehr = false, still = false } = {}) {
  const p = post;
  const nr = ++post.anfrage;
  if (mehr) post.laedtMehr = true; else if (!still) { post.liste = null; post.laedtListe = true; }
  if (!still) zeichne();
  const d = await hol(adr('post-liste', { ordner: post.schluessel, q: post.q, versatz: mehr ? post.liste.weiter : 0 }));
  // Eine spaetere Auswahl hat Vorrang vor einer langsamen frueheren Antwort.
  if (p !== post || nr !== post.anfrage) return;
  Object.assign(post, { laedtListe: false, laedtMehr: false });
  if (still && d.fehler) return;
  if (mehr && !d.fehler) post.liste = { ...d, mails: [...post.liste.mails, ...d.mails] };
  else if (!mehr) post.liste = d;
  zeichne();
}

async function oeffne(id) {
  const p = post;
  Object.assign(post, { wahl: id, mail: null, kunde: null, datum: null, neu: id === null });
  zeichne();
  if (id === null) return;
  const mail = await hol(adr('post-mail', { id }));
  if (p !== post || post.wahl !== id) return;
  post.mail = mail;
  zeichne();
  if (mail.fehler) return;
  if (!mail.gelesen) markiere(id, true);
  holeKunde(id);
}

async function holeKunde(id) {
  const p = post;
  const kunde = await hol(adr('post-kunde', { id }));
  if (p !== post || post.wahl !== id) return;
  post.kunde = kunde;
  zeichne();
}

function auffrischen() {
  if (document.hidden) return;
  // Wer gerade tippt oder ein Auswahlfeld offen hat, soll nicht unterbrochen werden.
  if (document.activeElement?.matches?.('#main textarea, #main input, #main select')) return;
  holeArbeit();
  if (post.laedtListe || post.laedtMehr || post.q || post.liste?.mails?.length > 40) return;
  holeOrdner();
  holeListe({ still: true });
}

const stoerung = d => `<div class="notice warn" role="status">${esc(d.hinweis || 'Das hat nicht geklappt.')} <button type="button" class="btn btn-sm" data-post-neu>Noch einmal versuchen</button></div>`;

function ordnerSpalte() {
  if (!post.ordner) return '<p class="post-hinweis">Lade …</p>';
  if (post.ordner.fehler) return stoerung(post.ordner);
  const knopf = o => `<li><button type="button" class="post-ordner" data-post-ordner="${esc(o.schluessel)}"${!post.q && !post.bereich && (post.schluessel === o.schluessel || (!post.schluessel && o.art === 'eingang')) ? ' aria-current="true"' : ''}><span${o.name.includes('/') ? ' class="post-unter"' : ''}>${esc(o.name.split('/').at(-1))}</span><span class="post-zahl${o.ungelesen ? ' post-neu' : ''}">${o.ungelesen || o.mails || ''}</span></button></li>`;
  return `<h2 class="post-gruppe">Ordner</h2><ul class="post-liste">${post.ordner.ordner.map(knopf).join('')}</ul>`;
}

const BEREICHE = [['neu', 'Neu'], ['wir', 'Wir sind dran'], ['faellig', 'Nachfassen'], ['kunde', 'Warten auf Kunde'], ['lieferant', 'Warten auf Lieferant'], ['erledigt', 'Erledigt']];
/** Jeder Vorgang steht in genau einer Liste; was zum Nachfassen faellig ist, nur dort. */
const imBereich = art => (post.arbeit?.vorgaenge || []).filter(v => (v.stand.faellig ? 'faellig' : v.stand.art) === art);

function arbeitSpalte() {
  if (post.ordner?.fehler) return '';
  if (!post.arbeit) return '<h2 class="post-gruppe">Was ist zu tun</h2><p class="post-hinweis">Lade …</p>';
  if (post.arbeit.fehler) return `<h2 class="post-gruppe">Was ist zu tun</h2>${stoerung(post.arbeit)}`;
  return `<h2 class="post-gruppe">Was ist zu tun</h2><ul class="post-liste">${BEREICHE.map(([art, text]) => {
    const n = imBereich(art).length;
    return `<li><button type="button" class="post-ordner" data-post-bereich="${art}"${!post.q && post.bereich === art ? ' aria-current="true"' : ''}><span>${text}</span><span class="post-zahl${n && ['neu', 'wir', 'faellig'].includes(art) ? ' post-neu' : ''}">${n || ''}</span></button></li>`;
  }).join('')}</ul>${post.arbeit.hinweise.map(h => `<p class="post-hinweis small">${esc(h)}</p>`).join('')}`;
}

const LEER = { neu: 'Keine neue Mail. Alles gesehen.', wir: 'Gerade wartet niemand auf uns.', faellig: 'Heute muss niemand erinnert werden.', kunde: 'Kein Kunde ist gerade dran.', lieferant: 'Kein Lieferant ist gerade dran.', erledigt: 'Noch nichts erledigt.' };
function vorgangListe() {
  if (!post.arbeit) return '<p class="post-hinweis">Lade …</p>';
  const liste = sortiereVorgaenge(imBereich(post.bereich), post.bereich).slice(0, 200);
  if (!liste.length) return `<p class="post-hinweis">${LEER[post.bereich]}</p>`;
  return `<ul class="post-liste">${liste.map(v => `<li><button type="button" class="post-zeile" ${v.id ? `data-post-mail="${esc(v.id)}"` : `data-post-adresse="${esc(v.adresse)}"`}${v.id && v.id === post.wahl ? ' aria-current="true"' : ''}>
      <span class="post-kopf"><span class="post-name">${esc(v.name)}</span><time>${esc(kurzZeit(v.stand.am))}</time></span>
      <span class="post-betreff">${esc(v.betreff)}</span>
      ${v.stand.wer || v.stand.grund || v.stand.nachfassenAm ? `<span class="post-marken">${[v.stand.grund, v.stand.wer, v.stand.nachfassenAm && `nachfassen ${fmtDate(v.stand.nachfassenAm)}`].filter(Boolean).map(esc).join(' · ')}</span>` : ''}
    </button></li>`).join('')}</ul>`;
}

function mailSpalte() {
  if (post.bereich && !post.q) return vorgangListe();
  if (!post.liste) return `<p class="post-hinweis">Lade ${post.q ? 'Suche' : 'Mails'} …</p>`;
  if (post.liste.fehler) return stoerung(post.liste);
  const { mails, gesamt, weiter } = post.liste;
  if (!mails.length) return `<p class="post-hinweis">${post.q ? 'Keine Mail gefunden. Andere Schreibweise oder einen Teil des Namens versuchen.' : 'In diesem Ordner liegt keine Mail.'}</p>`;
  return `${post.q ? `<p class="post-hinweis">${gesamt === 1 ? '1 Mail' : `${gesamt} Mails`} zu „${esc(post.q)}“</p>` : ''}
    <ul class="post-liste">${mails.map(m => `<li><button type="button" class="post-zeile${m.gelesen ? '' : ' post-ungelesen'}" data-post-mail="${esc(m.id)}"${m.id === post.wahl ? ' aria-current="true"' : ''}>
      <span class="post-kopf"><span class="post-name">${esc(m.name)}</span><time>${esc(kurzZeit(m.am))}</time></span>
      <span class="post-betreff">${esc(m.betreff)}</span>
      ${m.beantwortet || m.anhaenge || post.q ? `<span class="post-marken">${[m.beantwortet && 'Beantwortet', m.anhaenge && (m.anhaenge === 1 ? '1 Anhang' : `${m.anhaenge} Anhänge`), post.q && m.ordner].filter(Boolean).map(esc).join(' · ')}</span>` : ''}
    </button></li>`).join('')}</ul>
    ${weiter ? `<button type="button" class="btn post-mehr" data-post-mehr${post.laedtMehr ? ' disabled' : ''}>${post.laedtMehr ? 'Lade …' : 'Ältere Mails zeigen'}</button>` : ''}`;
}

function leiste(m) {
  const mehrere = `${m.an},${m.kopie}`.split('@').length > 2;
  const ordner = (post.ordner?.ordner || []).filter(o => !['gesendet', 'entwurf', 'papierkorb', 'spam'].includes(o.art));
  const korb = (post.ordner?.ordner || []).find(o => o.art === 'papierkorb');
  return `<div class="post-leiste">
    <button type="button" class="btn btn-primary" data-post-schreib="antwort">Antworten</button>
    ${mehrere ? '<button type="button" class="btn" data-post-schreib="allen">Allen antworten</button>' : ''}
    <button type="button" class="btn" data-post-schreib="weiter">Weiterleiten</button>
    <button type="button" class="btn" data-post-ungelesen>Als ungelesen markieren</button>
    ${ordner.length ? `<select id="postZiel" data-post-ziel aria-label="In einen Ordner legen"><option value="">In Ordner legen …</option>${ordner.map(o => `<option value="${esc(o.schluessel)}">${esc(o.name)}</option>`).join('')}</select>` : ''}
    ${korb ? `<button type="button" class="btn" data-post-korb="${esc(korb.schluessel)}">In den Papierkorb</button>` : ''}
  </div>`;
}

/** Eine neue Mail ist offen, solange niemand eine andere Mail oder die Liste waehlt. */
const neuOffen = () => Boolean(post.neu && !post.wahl && briefFuer(null));

function lesen() {
  const m = post.mail;
  if (neuOffen()) return briefMaske(briefFuer(null));
  if (!post.wahl) return '<p class="post-hinweis">Links eine Mail auswählen.</p>';
  if (!m) return '<p class="post-hinweis">Lade Mail …</p>';
  if (m.fehler) { const b = briefFuer(post.wahl); return b ? `${m.status === 404 ? briefOhneMail(b) : stoerung(m)}${briefMaske(b)}` : stoerung(m); }
  const { neu: text, alt } = teileZitat(m.text);
  const brief = briefFuer(m.id);
  const dateien = m.dateien.map(d => `<a class="btn btn-sm" href="${esc(adr('post-anhang', { id: m.id, teil: d.teil }))}" target="_blank" rel="noopener">${esc(d.name)} <span class="muted">${d.kb > 1024 ? `${(d.kb / 1024).toFixed(1).replace('.', ',')} MB` : `${d.kb} KB`}</span></a>`).join('');
  return `${brief ? briefMaske(brief) : leiste(m)}
    <h2 class="post-titel">${esc(m.betreff)}</h2>
    <p class="post-von"><strong>${esc(m.von.name || m.von.adresse || 'Unbekannt')}</strong>${m.von.name && m.von.adresse ? ` <span class="muted">${esc(m.von.adresse)}</span>` : ''}<br>
      <span class="small muted">${m.am ? esc(fmtDateTime(m.am)) : ''} · an ${esc(m.an || '–')}${m.kopie ? ` · Kopie ${esc(m.kopie)}` : ''}${m.beantwortet ? ' · Beantwortet' : ''}</span></p>
    ${dateien ? `<div class="post-dateien" aria-label="Anhänge">${dateien}</div>` : ''}
    <div class="post-text">${esc(text) || '<span class="muted">Diese Mail enthält keinen Text.</span>'}</div>
    ${alt ? `<details class="post-alt"><summary>Früherer Verlauf in dieser Mail</summary><div class="post-text">${esc(alt)}</div></details>` : ''}
    ${m.gekuerzt ? '<p class="small muted">Diese Mail ist sehr lang und wird hier gekürzt gezeigt.</p>' : ''}`;
}

const AKTIONEN = [['angerufen', 'Angerufen'], ['nicht-erreicht', 'Nicht erreicht'], ['meldet-sich', 'Kunde meldet sich'], ['im-laden', 'War im Laden']];
/** Wer ist dran, und was ist gerade passiert: ein Klick genuegt, die Notiz ist freiwillig. */
function standBlock(k) {
  if (!k.vorgang) return '';
  const { stand, wer, eintraege } = k.vorgang;
  const art = stand?.art;
  const ich = werBinIch();
  const wartet = art === 'kunde' || art === 'lieferant';
  const zeile = art ? `${STAENDE[art]}${wartet ? ` · nachfassen ${stand.faellig ? 'ist fällig' : `am ${fmtDate(stand.nachfassenAm)}`}` : ''}` : 'Kein offener Vorgang';
  const b = (aktion, text) => `<button type="button" class="btn btn-sm" data-post-aktion="${aktion}">${text}</button>`;
  return `<div class="post-stand">
    <p class="post-standzeile${stand?.faellig || art === 'neu' || art === 'wir' ? ' post-offen' : ''}">${esc(zeile)}</p>
    ${wer ? `<p class="small">${esc(wer)} kümmert sich</p>` : ''}
    <div class="post-knoepfe">${wer && wer === ich ? b('zurueckgeben', 'Zurückgeben') : !wer || art === 'erledigt' ? b('uebernehmen', 'Ich übernehme') : ''}${art === 'erledigt' ? b('oeffnen', 'Wieder öffnen') : b('erledigt', 'Erledigt')}${k.art === 'lieferant' ? b('warten-lieferant', 'Warten auf Lieferant') : ''}</div>
    <h3>Was ist passiert?</h3>
    <div class="post-knoepfe">${(k.art === 'lieferant' ? AKTIONEN.slice(0, 2) : AKTIONEN).map(([a, t]) => b(a, k.art === 'lieferant' && a === 'angerufen' ? 'Lieferant angerufen' : t)).join('')}${k.art === 'lieferant' ? '' : b('warten-lieferant', 'Warten auf Lieferant')}</div>
    <label class="post-notiz"><span class="small muted">Notiz (freiwillig, kommt zum Klick dazu)</span><textarea id="postNotiz" rows="2" maxlength="500" data-focus-erhalten>${esc(notizen.get(post.wahl) || '')}</textarea></label>
    <div class="post-knoepfe">${b('notiz', 'Nur Notiz speichern')}${wartet ? `<label class="small">Nachfassen am <input type="date" id="postNachfassen" value="${esc(post.datum ?? stand.nachfassenAm)}" min="${tagVon(new Date())}" max="${tagPlus(new Date(), 180)}" data-focus-erhalten></label>${b('nachfassen', 'Datum speichern')}` : ''}</div>
    ${eintraege.length ? '' : '<p class="small muted">Noch keine Notiz.</p>'}
  </div>`;
}

const ART = { notiz: 'Notiz', ein: 'Mail erhalten', aus: 'Mail geschickt', haupt: '', schritt: '' };
function kundenSpalte() {
  if (!post.wahl || post.mail?.fehler) return '';
  const k = post.kunde;
  if (!k) return '<p class="post-hinweis">Lade Kunde …</p>';
  if (k.fehler) return `<div class="notice warn" role="status">${esc(k.hinweis)}</div>`;
  const verlauf = verlaufMit(k.verlauf, k.vorgang?.eintraege);
  const tel = k.telefon ? `<a href="tel:${esc(k.telefon.replace(/[^\d+]/g, ''))}">${esc(k.telefon)}</a>` : k.art === 'kunde' ? 'Keine Telefonnummer hinterlegt' : '';
  return `<h2 class="post-titel">${esc(k.name)}</h2>
    <p class="small muted">${[k.art === 'lieferant' ? 'Lieferant' : k.art === 'unbekannt' ? 'Keine Bestellung zu dieser Adresse' : '', k.ueberNummer ? `gefunden über Bestellung ${esc(k.ueberNummer)}` : '', esc(k.adresse || '')].filter(Boolean).join(' · ')}</p>
    ${tel ? `<p class="post-tel">${tel}</p>` : ''}
    ${k.hinweise.map(h => `<p class="notice warn small">${esc(h)}</p>`).join('')}
    ${standBlock(k)}
    ${k.bestellungen.length ? `<h3>Bestellungen</h3><ul class="post-liste">${k.bestellungen.map(b => `<li class="post-bestellung"><strong>${esc(b.name)}</strong> <span class="small muted">${esc(fmtDate(b.datum))}${b.art === 'muster' ? ' · Muster' : ''}${b.storniert ? ' · storniert' : ''}</span>
      ${b.positionen.map(p => `<span class="small">${esc(p)}</span>`).join('')}
      ${b.naechster && !b.storniert ? `<span class="small post-offen">${esc(b.naechster)}</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${k.key ? `<p><a href="#/kunden?kunde=${encodeURIComponent(kundenLinkWert(k.key))}">Kundenakte öffnen</a></p>` : ''}
    <h3>Verlauf</h3>
    ${verlauf.length ? `<ol class="post-verlauf">${verlauf.map(v => {
    const text = v.id && v.id !== post.wahl ? `<button type="button" class="post-link" data-post-mail="${esc(v.id)}">${esc(v.text)}</button>` : esc(v.text);
    return `<li class="post-v-${esc(v.art)}"><span class="small muted">${esc(fmtDate(v.am))}${ART[v.art] ? ` · ${ART[v.art]}` : ''}${v.wer ? ` · ${esc(v.wer)}` : ''}</span><br>${text}</li>`;
  }).join('')}</ol>` : '<p class="small muted">Noch kein Verlauf in den letzten 12 Monaten.</p>'}`;
}

/** render() ersetzt die ganze Seite: Rollstaende der Spalten und Getipptes vorher merken, danach zuruecksetzen. */
function merkeRollstand() {
  const alt = [...document.querySelectorAll('#main [data-post-rolle]')].map(s => [s.dataset.postRolle, s.scrollTop, s.dataset.postInhalt]);
  if (alt.length) queueMicrotask(() => { for (const [name, y, inhalt] of alt) { const s = document.querySelector(`#main [data-post-rolle="${name}"]`); if (s && s.dataset.postInhalt === inhalt) s.scrollTop = y; } });
}

export function viewPost() {
  if (!post.ordner && !post.laedtListe && !post.liste) { post.laedtListe = true; queueMicrotask(() => { holeOrdner(); holeListe(); holeArbeit(); }); }
  merkeRollstand();
  const getippt = document.querySelector('#main #postSuche')?.value ?? post.q;
  const spalte = (name, titel, inhalt, html) => `<section class="post-spalte post-${name}" data-post-rolle="${name}" data-post-inhalt="${esc(inhalt)}" aria-label="${titel}">${html}</section>`;
  return `<div class="page-head post-seitenkopf"><h1>Ladenpost</h1>
      <button type="button" class="btn btn-primary" data-post-schreib="neu">Neue Mail</button>
      <form class="post-suche" data-post-form role="search"><input type="search" id="postSuche" name="q" value="${esc(getippt)}" placeholder="In allen Ordnern suchen" aria-label="In allen Ordnern suchen" minlength="3" autocomplete="off" data-focus-erhalten><button type="submit" class="btn">Suchen</button>${post.q ? '<button type="button" class="btn" data-post-suche-weg>Suche beenden</button>' : ''}</form>
      ${personen().length ? `<label class="post-wer">Ich bin <select id="postWer" data-post-wer><option value="">bitte wählen</option>${personen().map(n => `<option${n === werBinIch() ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
      <a class="btn" href="#/laden">Zu tun im Laden</a></div>
    ${briefHinweis(post.wahl, neuOffen())}
    <div class="post-raster${post.wahl || neuOffen() ? ' post-offen-mail' : ''}">
      ${spalte('ordner', 'Aufgaben und Ordner', 'o', arbeitSpalte() + ordnerSpalte())}
      ${spalte('mails', 'Mails', `${post.bereich}|${post.schluessel}|${post.q}`, mailSpalte())}
      ${spalte('lesen', 'Mail', post.wahl || '', `${post.wahl || neuOffen() ? '<button type="button" class="btn post-zurueck" data-post-zurueck>Zurück zur Liste</button>' : ''}${lesen()}`)}
      ${spalte('kunde', 'Kunde', post.wahl || '', kundenSpalte())}
    </div>`;
}

export function postKlick(e) {
  if (!hier()) return false;
  const von = a => e.target.closest(`[${a}]`);
  let el;
  if (briefKlick(e, { wer: werBinIch(), zeichne, gesendet: nachDemSenden, oeffne })) return true;
  if ((el = von('data-post-schreib'))) { const art = el.dataset.postSchreib; if (briefBeginnen(art, art === 'neu' ? null : post.mail, { an: art === 'neu' && post.kunde?.art !== 'lieferant' ? post.kunde?.adresse || '' : '' })) { if (art === 'neu') Object.assign(post, { neu: true, wahl: null, mail: null, kunde: null }); zeichne(); document.querySelector(art === 'antwort' || art === 'allen' ? '#briefText' : '#briefAn')?.focus(); } return true; }
  if ((el = von('data-post-aktion'))) {
    const aktion = el.dataset.postAktion;
    const feld = document.querySelector('#postNachfassen');
    if (aktion !== 'nachfassen') vorgang(aktion, { text: (notizen.get(post.wahl) || '').trim() });
    else if (!feld.value || !feld.checkValidity()) toast('Bitte einen Tag ab heute wählen, höchstens ein halbes Jahr voraus.', 'err');
    else vorgang(aktion, { nachfassenAm: feld.value });
    return true;
  }
  if (von('data-post-ungelesen')) { markiere(post.wahl, false); return true; }
  if ((el = von('data-post-korb'))) { verschiebe(el.dataset.postKorb); return true; }
  if ((el = von('data-post-bereich'))) { const s = document.querySelector('#postSuche'); if (s) s.value = ''; Object.assign(post, { neu: false, bereich: el.dataset.postBereich, q: '', wahl: null, mail: null, kunde: null }); zeichne(); return true; }
  if ((el = von('data-post-adresse'))) { document.querySelector('#postSuche').value = el.dataset.postAdresse; Object.assign(post, { q: el.dataset.postAdresse, wahl: null, mail: null, kunde: null }); holeListe(); return true; }
  if ((el = von('data-post-mail'))) { oeffne(el.dataset.postMail); return true; }
  if ((el = von('data-post-ordner'))) { const s = document.querySelector('#postSuche'); if (s) s.value = ''; Object.assign(post, { neu: false, bereich: null, schluessel: el.dataset.postOrdner, q: '', wahl: null, mail: null, kunde: null }); holeListe(); return true; }
  if (von('data-post-mehr')) { if (!post.laedtMehr) holeListe({ mehr: true }); return true; }
  if (von('data-post-suche-weg')) { document.querySelector('#postSuche').value = ''; post.q = ''; if (post.bereich) zeichne(); holeListe(); return true; }
  if (von('data-post-zurueck')) { Object.assign(post, { neu: false, wahl: null, mail: null, kunde: null }); zeichne(); return true; }
  if (von('data-post-neu')) { if (post.ordner?.fehler) { post.ordner = null; holeOrdner(); } if (post.arbeit?.fehler) { post.arbeit = null; holeArbeit(); } if (post.liste?.fehler) holeListe(); if (post.mail?.fehler) oeffne(post.wahl); return true; }
  return false;
}

export function postAbsenden(e) {
  const form = e.target.closest?.('[data-post-form]');
  if (!form) return false;
  e.preventDefault();
  Object.assign(post, { neu: false, q: form.elements.q.value.trim(), wahl: null, mail: null, kunde: null });
  holeListe();
  return true;
}

/** input und change: Getipptes merken, Auswahlfelder ausfuehren. */
export function postEingabe(e) {
  if (!hier()) return false;
  const el = e.target;
  if (el.id === 'postNotiz') { notizen.set(post.wahl, el.value); return true; }
  if (el.id === 'postNachfassen') { post.datum = el.value; return true; }
  if (briefEingabe(e, { zeichne })) return true;
  if (e.type !== 'change') return false;
  if (el.matches('[data-post-wer]')) { try { localStorage.setItem(WER_KEY, el.value); } catch { /* dann eben jedes Mal neu */ } zeichne(); return true; }
  if (el.matches('[data-post-ziel]')) { const ziel = el.value; el.value = ''; if (ziel) verschiebe(ziel); return true; }
  return false;
}
