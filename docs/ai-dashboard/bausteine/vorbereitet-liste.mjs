/**
 * Baustein "Vorbereitet - nur noch pruefen": alles, was der Sekretaer (Automatik) vorbereitet hat, an einer
 * Stelle zum Abhaken (private Daten, $TP_PRIVAT_DIR/sekretaer/freigaben.json). v1 sendet und loest nichts
 * aus; die Knoepfe merken sich nur den Haken und wer gerade dran ist.
 *
 * EIN Baustein fuer zwei Orte (Inhaber 2026-12-03, damit der Inhaber nicht der Engpass ist):
 *   - Inhaber: Abschnitt ganz oben unter "Entscheidungen" (ansichten/freigaben.mjs), alle Arten.
 *   - Laden: Abschnitt auf "Heute" (ansichten/heute.mjs) und auf der Seite "Laden" (ansichten/laden.mjs), nur die
 *     Arten der Mitarbeiter (Einkauf klaeren, Antwort-Entwurf pruefen, Nachlauf, Notiz an den Laden ...). Seit
 *     23.12.2026 (Paket CC-ROLLEN-BAU) auch am Notzugang des Laden-PCs, nicht nur fuer die Rolle "mitarbeiter":
 *     dort arbeiten alle mit dem Notzugang (Inhaber 23.12.: keine neuen Benutzer). Welche Arten ankommen, entscheidet
 *     der SERVER (`/api/freigaben/liste?fuer=laden`, operations/lib/freigabe-liste.mjs quellenFuerAnsicht).
 * Die Zahl fliesst bewusst NICHT in die Menuezahl "Entscheidungen" (aktualisiereNavZahlen) ein: das waeren
 * zwei verschiedene Dinge.
 */
import { state } from '../kern/zustand.mjs';
import { esc, since, ago, toast } from '../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';

/** Je Ansicht eine Liste: 'alle' (Entscheidungen) und 'laden' (Heute, Laden). */
const listen = { alle: { liste: null, laedt: false, geladenAm: 0 }, laden: { liste: null, laedt: false, geladenAm: 0 } };
const fach = fuer => listen[fuer === 'laden' ? 'laden' : 'alle'];
/** "n weitere" bleibt beim Neuzeichnen auf, wenn es aufgeklappt war (Laden zeichnet mindestens alle 3 Minuten neu). */
const restOffen = { alle: false, laden: false };
/** Wie alt die Liste hoechstens ist, bevor sie im Hintergrund neu geholt wird: Kollegen uebernehmen Karten. */
const NEU_LADEN_MS = 60 * 1000;
/** Auf "Heute" (kompakt) erst die ersten Karten, der Rest einen Klick weiter. */
const KOMPAKT_SICHTBAR = 5;
/** Ansichten, die diese Liste zeigen und nach dem Laden neu gezeichnet werden. */
const ANSICHTEN = ['freigaben', 'heute', 'laden'];

/** "lesen" bekommt die Liste nie (Server: 403); Inhaber, Mitarbeiter und der Notzugang (ohne Benutzer) schon. */
export function darfVorbereitet() {
  const rolle = state.session?.benutzer?.rolle;
  return !rolle || rolle === 'inhaber' || rolle === 'mitarbeiter';
}

/** Ist die angemeldete Rolle "mitarbeiter"? */
export const istMitarbeiter = () => state.session?.benutzer?.rolle === 'mitarbeiter';

function ladeEine(fuer) {
  const f = fach(fuer);
  f.laedt = true;
  return fetchEinkauf(fuer === 'laden' ? '/api/freigaben/liste?fuer=laden' : '/api/freigaben/liste').then(d => {
    f.liste = d; f.geladenAm = Date.now();
  }).catch(() => { /* Die alte Liste bleibt stehen; beim naechsten Zeichnen wird neu versucht. */ })
    .finally(() => {
      f.laedt = false;
      if (ANSICHTEN.includes(state.route?.view)) render();
    });
}

/** Nach einem Klick: jede schon einmal geladene Liste neu holen (dieselbe Karte kann in beiden stehen). */
function ladeFreigabenListe() {
  const geladen = Object.keys(listen).filter(k => listen[k].liste);
  return Promise.all((geladen.length ? geladen : ['alle']).map(ladeEine));
}

/** Laedt die Liste einmal und danach hoechstens alle 60 Sekunden neu (nur beim Zeichnen angestossen). */
export function ensureFreigabenListe({ fuer = null } = {}) {
  const f = fach(fuer);
  if (f.laedt || !darfVorbereitet()) return;
  if (f.liste && Date.now() - f.geladenAm < NEU_LADEN_MS) return;
  ladeEine(fuer);
}

/** Offene Karten der Laden-Liste (fuer die Zeile auf Heute); null, solange nicht geladen. */
export function vorbereitetOffen({ fuer = null } = {}) {
  const l = fach(fuer).liste;
  return l && l.verfuegbar !== false ? (l.offen || []).length : null;
}

/** Wortlaut der Karte "Lieferant hat geliefert" (gleich in operations/lib/freigabe-liste.mjs, ART_NACHLAUF.geliefert). */
const ART_GELIEFERT = 'Lieferant hat geliefert – Bestellung abschließen';

/** Nur diese Ziele werden zum Link; alles andere zeigt keinen Knopf (esc() allein sichert keine Adresse). */
function freigabeLink(v) {
  if (v.intern) {
    if (v.link === '#/ausschreibungen') return { href: '#/ausschreibungen', text: 'Ansehen', extern: false };
    // "Einkauf klaeren": Bestellen > Je Auftrag, mit der Vorgangsnummer in der Suche.
    // "Lieferant hat geliefert": dieselbe Seite, der Knopf sagt, was dort passiert (die Position abhaken).
    if (typeof v.link === 'string' && /^#\/einkauf\?abq=%23\d{3,8}$/.test(v.link)) return { href: v.link, text: v.art === ART_GELIEFERT ? 'Auftrag öffnen' : 'Ansehen', extern: false };
    // Bestell-Nachlauf "Lieferung ueberfaellig": Einkauf > Im Verzug, dort liegt der fertige Nachfragetext.
    if (v.link === '#/einkauf?ab=verzug') return { href: v.link, text: 'Nachfragen', extern: false };
    return null;
  }
  return typeof v.link === 'string' && v.link.startsWith('https://mail.google.com/mail/u/0/#all/') ? { href: v.link, text: 'In Gmail öffnen ↗', extern: true } : null;
}

/** Feste Gruende bei "Nicht noetig" (gleiche Werte wie GRUENDE in operations/lib/freigabe-liste.mjs). */
const GRUND_TEXT = { 'schon-erledigt': 'schon erledigt', unbrauchbar: 'Entwurf unbrauchbar', 'nicht-relevant': 'nicht relevant', doppelt: 'doppelt' };
/** Zeile, an der gerade nach dem Grund gefragt wird (ein Klick auf "Nicht nötig" öffnet sie). */
let grundFuer = null;

/**
 * Eigene Karten zuerst, dann freie (auch liegen gebliebene), dann die von anderen. Innerhalb jeder Gruppe bleibt die Reihenfolge der
 * Liste (aelteste zuerst) - `sort` ist stabil.
 */
export function nachZustaendigkeit(offen) {
  // Liegen gebliebene Karten anderer (Vertretung, LIEGT_AB_WERKTAGEN) stehen bei den freien.
  const rang = v => (v.zustaendig?.ich ? 0 : (v.zustaendig && !v.zustaendig.liegt ? 2 : 1));
  return [...offen].sort((a, b) => rang(a) - rang(b));
}

/** Hinweis am Knopf: sagt ausdruecklich, dass nichts gesendet wird (Inhaber 2026-12-04). */
const KUEMMERN_HINWEIS = 'Trägt nur deinen Namen ein, damit es kein Kollege doppelt macht. Es wird nichts gesendet.';

/** Wer kuemmert sich, und der passende Knopf: "Ich kümmere mich" / "Ich kümmere mich" + "Abgeben" / "<Name> kümmert sich" + "Ich kümmere mich". */
function zustaendigkeit(v) {
  const z = v.zustaendig;
  const knopf = (aktion, text, ghost = false) => `<button class="btn btn-sm${ghost ? ' btn-ghost' : ''}" type="button" data-freigabe-uebernehmen="${aktion}" data-nummer="${esc(v.nummer)}" title="${esc(KUEMMERN_HINWEIS)}">${text}</button>`;
  if (!z) return knopf('nehmen', 'Ich kümmere mich');
  if (z.ich) return `<span class="vorbereitet-dran ich${z.liegt ? ' liegt' : ''}">Ich kümmere mich${z.liegt ? ` · liegt seit ${esc(String(z.werktage))} Werktagen` : ''}</span>${knopf('abgeben', 'Abgeben', true)}`;
  if (z.liegt) return `<span class="vorbereitet-dran liegt" title="übernommen ${esc(since(z.seit))}">Liegt seit ${esc(String(z.werktage))} Werktagen bei ${esc(z.wer)} – bitte übernehmen</span>${knopf('nehmen', 'Ich kümmere mich')}`;
  return `<span class="vorbereitet-dran" title="seit ${esc(since(z.seit))}">${esc(z.wer)} kümmert sich</span>${knopf('nehmen', 'Ich kümmere mich')}`;
}

function freigabeZeile(v) {
  const l = freigabeLink(v);
  // Von selbst geloeste Arten (Einkauf) werden nie von Hand abgehakt: nur "Ansehen".
  const abhakbar = v.abhakbar !== false;
  const nachGrund = abhakbar && grundFuer === v.nummer;
  return `<div class="row vorbereitet-zeile${v.zustaendig?.ich ? ' ich' : ''}" data-freigabe="${esc(v.nummer)}">
    <div><div class="t">${esc(v.art)}</div>
      ${v.klartext ? `<div class="small muted vorbereitet-klartext">${esc(v.klartext)}</div>` : ''}
      <div class="m"><span>${esc(v.nummer)}</span>${v.zusatz ? `<span>${esc(v.zusatz)}</span>` : ''}${v.seit ? `<span>${esc(since(v.seit))}</span>` : ''}</div></div>
    <div class="r">
      ${zustaendigkeit(v)}
      ${l ? `<a class="btn btn-sm" href="${esc(l.href)}"${l.extern ? ' target="_blank" rel="noopener"' : ''}>${esc(l.text)}</a>` : ''}
      ${abhakbar && v.quelle === 'fluffy' ? `<button class="btn btn-sm" type="button" data-freigabe-haken="erledigt" data-fluffy="1" data-nummer="${esc(v.nummer)}" title="Fluffys Aktion wird einmal ausgeführt.">Ausführen</button>
      <button class="btn btn-sm" type="button" data-freigabe-haken="nicht-noetig" data-fluffy="1" data-nummer="${esc(v.nummer)}">Ablehnen</button>` : ''}
      ${abhakbar && v.quelle !== 'fluffy' && !nachGrund ? `<button class="btn btn-sm" type="button" data-freigabe-haken="erledigt" data-nummer="${esc(v.nummer)}">Erledigt</button>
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
  // Ein eigener Hinweis der Quelle (etwa "Zahlstatus fehlt im Export ...") ist die genauere Auskunft als die Zeit.
  if (q.zuletzt && q.hinweis && q.hinweis !== 'zu alt') return `${q.name}: ${q.hinweis}.`;
  const wann = q.zuletzt ? `${since(q.zuletzt)} nicht aktualisiert` : 'noch nicht gelaufen';
  return `${q.name} ${wann} – die Liste kann unvollständig sein.`;
}

/**
 * Der Abschnitt. `kompakt` (Heute, Laden): nichts, solange geladen wird oder nichts vorbereitet ist,
 * und nur die ersten Karten sichtbar - auf "Heute" steht nur, was vom Normalfall abweicht.
 * `fuer: 'laden'`: die Liste mit den Laden-Arten (siehe Kopf).
 */
export function vorbereitetBlock({ kompakt = false, fuer = null } = {}) {
  if (!darfVorbereitet()) return '';
  const liste = fach(fuer).liste;
  if (!liste) return kompakt ? '' : '<p class="small muted">Vorbereitetes wird geladen …</p>';
  if (liste.verfuegbar === false) return `<section class="card"><p class="notice warn">Vorbereitetes konnte nicht geladen werden: ${esc(liste.hinweis || 'unbekannter Fehler')}</p></section>`;
  const offen = nachZustaendigkeit(liste.offen || []);
  const quellen = liste.quellen || [];
  const fehler = (liste.fehler || []).map(f => `<p class="notice warn small">Nicht vollständig: ${esc(f)}</p>`).join('');
  // Eine unlesbare Quelle steht schon oben als Fehler; hier nur die zu alten oder nie gelaufenen.
  const veraltet = quellen.filter(q => !q.ok && q.hinweis !== 'nicht lesbar').map(q => `<p class="notice warn small">${esc(quellenWarnung(q))}</p>`).join('');
  const stand = standZeile(quellen);
  // Leer: ein ruhiger Satz statt einer Karte - aber nie, solange eine Quelle nicht aktuell ist.
  if (!offen.length && !fehler && !veraltet) return kompakt ? '' : `<p class="small muted vorbereitet-leer">Nichts vorbereitet.</p>${stand}`;
  const sichtbar = kompakt ? offen.slice(0, KOMPAKT_SICHTBAR) : offen;
  const rest = kompakt ? offen.slice(KOMPAKT_SICHTBAR) : [];
  const meine = offen.filter(v => v.zustaendig?.ich).length;
  return `<section class="card vorbereitet"><div class="card-head"><h2>Vorbereitet – nur noch prüfen (${offen.length})</h2>${meine ? `<span class="more">bei mir: ${meine}</span>` : (liste.erledigtHeute ? `<span class="more muted">heute abgehakt: ${liste.erledigtHeute}</span>` : '')}</div>
    ${fehler}${veraltet}
    ${sichtbar.length ? `<div class="rows">${sichtbar.map(freigabeZeile).join('')}</div>` : ''}
    ${rest.length ? `<details class="vorbereitet-rest" data-vorbereitet-rest="${fuer === 'laden' ? 'laden' : 'alle'}"${restOffen[fuer === 'laden' ? 'laden' : 'alle'] ? ' open' : ''}><summary>${rest.length} weitere</summary><div class="rows">${rest.map(freigabeZeile).join('')}</div></details>` : ''}
    ${stand}
  </section>`;
}

/** Toggle-Ereignis (ereignisse.mjs): Auf/Zu von "n weitere" merken. Gibt true zurueck, wenn es dieser Aufklapper war. */
export function vorbereitetToggle(e) {
  const d = e.target?.closest?.('details[data-vorbereitet-rest]');
  if (!d) return false;
  restOffen[d.dataset.vorbereitetRest === 'laden' ? 'laden' : 'alle'] = d.open;
  return true;
}

const HAKEN_TEXT = { erledigt: 'erledigt', 'nicht-noetig': 'nicht nötig' };
const HAKEN_TEXT_FLUFFY = { erledigt: 'zum Ausführen freigegeben', 'nicht-noetig': 'abgelehnt' };

/** Klicks der Liste (aus ereignisse.mjs, click): "Erledigt", "Nicht nötig" mit Grund, "Zurück", "Ich kümmere mich", "Abgeben". */
export function freigabenKlick(e) {
  const knopf = e.target.closest?.('[data-freigabe-haken]');
  if (knopf) {
    e.preventDefault();
    const { nummer, grund } = knopf.dataset;
    const status = knopf.dataset.freigabeHaken;
    knopf.disabled = true;
    orgSchreiben('/api/freigaben/abhaken', { nummer, status, ...(grund ? { grund } : {}) })
      .then(() => { grundFuer = null; toast(knopf.dataset.fluffy ? `${nummer} ${HAKEN_TEXT_FLUFFY[status] || status}.` : `${nummer} als ${HAKEN_TEXT[status] || status} abgehakt.`, 'ok'); return ladeFreigabenListe(); })
      .catch(err => { knopf.disabled = false; toast(`Nicht abgehakt: ${err.message}`, 'crit'); });
    return true;
  }
  const uebernehmen = e.target.closest?.('[data-freigabe-uebernehmen]');
  if (uebernehmen) {
    e.preventDefault();
    const { nummer } = uebernehmen.dataset;
    const aktion = uebernehmen.dataset.freigabeUebernehmen;
    uebernehmen.disabled = true;
    orgSchreiben('/api/freigaben/uebernehmen', { nummer, aktion })
      .then(r => {
        toast(aktion === 'nehmen' ? (r?.vorher ? `${nummer}: du kümmerst dich (vorher: ${r.vorher}).` : `${nummer}: du kümmerst dich.`) : `${nummer} abgegeben.`, 'ok');
        return ladeFreigabenListe();
      })
      .catch(err => { uebernehmen.disabled = false; toast(`${aktion === 'nehmen' ? 'Nicht eingetragen' : 'Nicht abgegeben'}: ${err.message}`, 'crit'); });
    return true;
  }
  const auf = e.target.closest?.('[data-freigabe-grund-auf]');
  if (auf) { e.preventDefault(); grundFuer = auf.dataset.nummer; if (ANSICHTEN.includes(state.route?.view)) render(); return true; }
  if (e.target.closest?.('[data-freigabe-grund-zu]')) { e.preventDefault(); grundFuer = null; if (ANSICHTEN.includes(state.route?.view)) render(); return true; }
  return false;
}
