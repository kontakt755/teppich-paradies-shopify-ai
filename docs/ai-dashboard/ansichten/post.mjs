/**
 * Ansicht "Ladenpost" (#/post): Laden-Postfach im Vollbild. Vier Spalten: Ordner, Mails, Mail, Kunde.
 * Stufe 1 (#3427) liest nur - geantwortet wird vorerst im bisherigen Mailprogramm, das sagt die Seite auch.
 * Mails erscheinen ausschliesslich als Text (kein fremdes HTML, keine nachgeladenen Bilder, keine Links).
 */
import { state } from '../kern/zustand.mjs';
import { esc, fmtDate, fmtDateTime } from '../kern/helfer.mjs';
import { fetchEinkauf } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';
import { kurzZeit, teileZitat } from '../lib/ladenpost.mjs';

const NEU_LADEN_MS = 60 * 1000;
const leer = () => ({ ordner: null, liste: null, wahl: null, mail: null, kunde: null, schluessel: '', q: '', laedtListe: false, laedtMehr: false, timer: null, anfrage: 0 });
let post = leer();

const hier = () => state.route.view === 'post';
const zeichne = () => { if (hier()) render(); };
const adr = (pfad, p) => `/api/laden/${pfad}?${new URLSearchParams(p)}`;

/** Beim Betreten und Verlassen der Route (gleiche Stellen wie ladenRouteAbgleichen). */
export function postRouteAbgleichen() {
  if (hier() && !post.timer) post.timer = setInterval(auffrischen, NEU_LADEN_MS);
  if (!hier() && post.timer) { clearInterval(post.timer); post = leer(); }
}

async function holeOrdner() {
  const p = post;
  const d = await fetchEinkauf('/api/laden/post-ordner');
  if (p !== post) return;
  // Ein Aussetzer beim stillen Auffrischen nimmt die vorhandenen Ordner nicht weg.
  if (!d.fehler || !post.ordner) post.ordner = d;
  zeichne();
}

async function holeListe({ mehr = false, still = false } = {}) {
  const p = post;
  const nr = ++post.anfrage;
  if (mehr) post.laedtMehr = true; else if (!still) { post.liste = null; post.laedtListe = true; }
  if (!still) zeichne();
  const d = await fetchEinkauf(adr('post-liste', { ordner: post.schluessel, q: post.q, versatz: mehr ? post.liste.weiter : 0 }));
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
  Object.assign(post, { wahl: id, mail: null, kunde: null });
  zeichne();
  const mail = await fetchEinkauf(adr('post-mail', { id }));
  if (p !== post || post.wahl !== id) return;
  post.mail = mail;
  zeichne();
  if (mail.fehler) return;
  const kunde = await fetchEinkauf(adr('post-kunde', { id }));
  if (p !== post || post.wahl !== id) return;
  post.kunde = kunde;
  zeichne();
}

function auffrischen() {
  if (document.hidden || post.laedtListe || post.laedtMehr || post.q || post.liste?.mails?.length > 40) return;
  holeOrdner();
  holeListe({ still: true });
}

const stoerung = d => `<div class="notice warn" role="status">${esc(d.hinweis || 'Das hat nicht geklappt.')} <button type="button" class="btn btn-sm" data-post-neu>Noch einmal versuchen</button></div>`;

function ordnerSpalte() {
  if (!post.ordner) return '<p class="post-hinweis">Lade …</p>';
  if (post.ordner.fehler) return stoerung(post.ordner);
  const knopf = o => `<li><button type="button" class="post-ordner" data-post-ordner="${esc(o.schluessel)}"${!post.q && (post.schluessel === o.schluessel || (!post.schluessel && o.art === 'eingang')) ? ' aria-current="true"' : ''}><span${o.name.includes('/') ? ' class="post-unter"' : ''}>${esc(o.name.split('/').at(-1))}</span><span class="post-zahl${o.ungelesen ? ' post-neu' : ''}">${o.ungelesen || o.mails || ''}</span></button></li>`;
  return `<ul class="post-liste">${post.ordner.ordner.map(knopf).join('')}</ul>`;
}

function mailSpalte() {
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

function lesen() {
  const m = post.mail;
  if (!post.wahl) return '<p class="post-hinweis">Links eine Mail auswählen.</p>';
  if (!m) return '<p class="post-hinweis">Lade Mail …</p>';
  if (m.fehler) return stoerung(m);
  const { neu, alt } = teileZitat(m.text);
  const dateien = m.dateien.map(d => `<a class="btn btn-sm" href="${esc(adr('post-anhang', { id: m.id, teil: d.teil }))}" target="_blank" rel="noopener">${esc(d.name)} <span class="muted">${d.kb > 1024 ? `${(d.kb / 1024).toFixed(1).replace('.', ',')} MB` : `${d.kb} KB`}</span></a>`).join('');
  return `<h2 class="post-titel">${esc(m.betreff)}</h2>
    <p class="post-von"><strong>${esc(m.von.name || m.von.adresse || 'Unbekannt')}</strong>${m.von.name && m.von.adresse ? ` <span class="muted">${esc(m.von.adresse)}</span>` : ''}<br>
      <span class="small muted">${m.am ? esc(fmtDateTime(m.am)) : ''} · an ${esc(m.an || '–')}${m.kopie ? ` · Kopie ${esc(m.kopie)}` : ''}${m.beantwortet ? ' · Beantwortet' : ''}</span></p>
    ${dateien ? `<div class="post-dateien" aria-label="Anhänge">${dateien}</div>` : ''}
    <div class="post-text">${esc(neu) || '<span class="muted">Diese Mail enthält keinen Text.</span>'}</div>
    ${alt ? `<details class="post-alt"><summary>Früherer Verlauf in dieser Mail</summary><div class="post-text">${esc(alt)}</div></details>` : ''}
    ${m.gekuerzt ? '<p class="small muted">Diese Mail ist sehr lang und wird hier gekürzt gezeigt.</p>' : ''}
    <p class="small muted post-fuss">Antworten geht im Moment noch in Outlook. Hier wird nichts verändert, die Mail bleibt auch ungelesen.</p>`;
}

const ART = { ein: 'Mail erhalten', aus: 'Mail geschickt', haupt: '', schritt: '' };
function kundenSpalte() {
  if (!post.wahl || post.mail?.fehler) return '';
  const k = post.kunde;
  if (!k) return '<p class="post-hinweis">Lade Kunde …</p>';
  if (k.fehler) return `<div class="notice warn" role="status">${esc(k.hinweis)}</div>`;
  const tel = k.telefon ? `<a href="tel:${esc(k.telefon.replace(/[^\d+]/g, ''))}">${esc(k.telefon)}</a>` : k.art === 'kunde' ? 'Keine Telefonnummer hinterlegt' : '';
  return `<h2 class="post-titel">${esc(k.name)}</h2>
    <p class="small muted">${[k.art === 'lieferant' ? 'Lieferant' : k.art === 'unbekannt' ? 'Keine Bestellung zu dieser Adresse' : '', k.ueberNummer ? `gefunden über Bestellung ${esc(k.ueberNummer)}` : '', esc(k.adresse || '')].filter(Boolean).join(' · ')}</p>
    ${tel ? `<p class="post-tel">${tel}</p>` : ''}
    ${k.hinweise.map(h => `<p class="notice warn small">${esc(h)}</p>`).join('')}
    ${k.bestellungen.length ? `<h3>Bestellungen</h3><ul class="post-liste">${k.bestellungen.map(b => `<li class="post-bestellung"><strong>${esc(b.name)}</strong> <span class="small muted">${esc(fmtDate(b.datum))}${b.art === 'muster' ? ' · Muster' : ''}${b.storniert ? ' · storniert' : ''}</span>
      ${b.positionen.map(p => `<span class="small">${esc(p)}</span>`).join('')}
      ${b.naechster && !b.storniert ? `<span class="small post-offen">${esc(b.naechster)}</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${k.key ? `<p><a href="#/kunden?kunde=${encodeURIComponent(kundenLinkWert(k.key))}">Kundenakte öffnen</a></p>` : ''}
    <h3>Verlauf</h3>
    ${k.verlauf.length ? `<ol class="post-verlauf">${k.verlauf.map(v => {
    const text = v.id && v.id !== post.wahl ? `<button type="button" class="post-link" data-post-mail="${esc(v.id)}">${esc(v.text)}</button>` : esc(v.text);
    return `<li class="post-v-${esc(v.art)}"><span class="small muted">${esc(fmtDate(v.am))}${ART[v.art] ? ` · ${ART[v.art]}` : ''}</span><br>${text}</li>`;
  }).join('')}</ol>` : '<p class="small muted">Noch kein Verlauf in den letzten 12 Monaten.</p>'}`;
}

/** render() ersetzt die ganze Seite: Rollstaende der Spalten und Getipptes vorher merken, danach zuruecksetzen. */
function merkeRollstand() {
  const alt = [...document.querySelectorAll('#main [data-post-rolle]')].map(s => [s.dataset.postRolle, s.scrollTop, s.dataset.postInhalt]);
  if (alt.length) queueMicrotask(() => { for (const [name, y, inhalt] of alt) { const s = document.querySelector(`#main [data-post-rolle="${name}"]`); if (s && s.dataset.postInhalt === inhalt) s.scrollTop = y; } });
}

export function viewPost() {
  if (!post.ordner && !post.laedtListe && !post.liste) { post.laedtListe = true; queueMicrotask(() => { holeOrdner(); holeListe(); }); }
  merkeRollstand();
  const getippt = document.querySelector('#main #postSuche')?.value ?? post.q;
  const spalte = (name, titel, inhalt, html) => `<section class="post-spalte post-${name}" data-post-rolle="${name}" data-post-inhalt="${esc(inhalt)}" aria-label="${titel}">${html}</section>`;
  return `<div class="page-head post-seitenkopf"><h1>Ladenpost</h1>
      <form class="post-suche" data-post-form role="search"><input type="search" id="postSuche" name="q" value="${esc(getippt)}" placeholder="In allen Ordnern suchen" aria-label="In allen Ordnern suchen" minlength="3" autocomplete="off" data-focus-erhalten><button type="submit" class="btn">Suchen</button>${post.q ? '<button type="button" class="btn" data-post-suche-weg>Suche beenden</button>' : ''}</form>
      <a class="btn" href="#/laden">Zu tun im Laden</a></div>
    <div class="post-raster${post.wahl ? ' post-offen-mail' : ''}">
      ${spalte('ordner', 'Ordner', 'o', ordnerSpalte())}
      ${spalte('mails', 'Mails', `${post.schluessel}|${post.q}`, mailSpalte())}
      ${spalte('lesen', 'Mail', post.wahl || '', `${post.wahl ? '<button type="button" class="btn post-zurueck" data-post-zurueck>Zurück zur Liste</button>' : ''}${lesen()}`)}
      ${spalte('kunde', 'Kunde', post.wahl || '', kundenSpalte())}
    </div>`;
}

export function postKlick(e) {
  if (!hier()) return false;
  const von = a => e.target.closest(`[${a}]`);
  let el;
  if ((el = von('data-post-mail'))) { oeffne(el.dataset.postMail); return true; }
  if ((el = von('data-post-ordner'))) { const s = document.querySelector('#postSuche'); if (s) s.value = ''; Object.assign(post, { schluessel: el.dataset.postOrdner, q: '', wahl: null, mail: null, kunde: null }); holeListe(); return true; }
  if (von('data-post-mehr')) { if (!post.laedtMehr) holeListe({ mehr: true }); return true; }
  if (von('data-post-suche-weg')) { document.querySelector('#postSuche').value = ''; post.q = ''; holeListe(); return true; }
  if (von('data-post-zurueck')) { Object.assign(post, { wahl: null, mail: null, kunde: null }); zeichne(); return true; }
  if (von('data-post-neu')) { if (post.ordner?.fehler) { post.ordner = null; holeOrdner(); } if (post.liste?.fehler) holeListe(); if (post.mail?.fehler) oeffne(post.wahl); return true; }
  return false;
}

export function postAbsenden(e) {
  const form = e.target.closest?.('[data-post-form]');
  if (!form) return false;
  e.preventDefault();
  Object.assign(post, { q: form.elements.q.value.trim(), wahl: null, mail: null, kunde: null });
  holeListe();
  return true;
}
