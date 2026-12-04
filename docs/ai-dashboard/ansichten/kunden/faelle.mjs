/**
 * Kunden, Reiter "Zu tun": alles offene je Kunde in einem Eintrag. Im Laden
 * denkt niemand in Aufgabenarten ("Bestellungen", "Angebote", "Warenkoerbe"),
 * sondern in Kunden: wer wartet auf was, und was mache ich als Naechstes.
 */
import { state } from '../../kern/zustand.mjs';
import { esc, toast, fmtPreis, istSchmal } from '../../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';
import { aktualisiereNavZahlen } from '../../kern/navigation.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';
import { kunden } from './gemeinsam.mjs';
import { kundenLinkWert } from '../../lib/kunden-linkwert.mjs';

export function ensureKundenFaelle() {
  if (kunden.faelle || kunden.loadingFaelle) return;
  kunden.loadingFaelle = true;
  fetchEinkauf('/api/kunden/faelle').then(d => {
    kunden.faelle = d; kunden.loadingFaelle = false;
    // Wer "Kunden" oeffnet und sofort weiterklickt, sieht die Zahl am Menuepunkt trotzdem.
    if (['heute', 'kunden'].includes(state.route.view)) render(); else aktualisiereNavZahlen();
  });
}

/**
 * Faelle fuer die Zahl am Menuepunkt "Kunden". Mehrere Aktionen leeren kunden.faelle (Fall
 * abhaken, in Bestellen "zurueck auf offen", Zeitleiste, neuer Export), neu geladen wird aber
 * nur auf "Kunden" und "Heute". Bis dahin gilt der letzte vollstaendig geladene Stand - sonst
 * verschwand die Zahl nach jeder Aenderung in Bestellen von allen Seiten. Ein Ladefehler oder
 * ein fehlender Export loescht ihn: dann lieber keine Zahl als eine alte.
 */
export function faelleFuerMenue() {
  const d = kunden.faelle;
  if (d) kunden.faelleZuletzt = d.verfuegbar && !d.fehler ? d : null;
  return d || kunden.faelleZuletzt;
}

const FALL_QUELLE_LABEL = { bestellung: 'Bestellung', angebot: 'Angebot', warenkorb: 'Warenkorb' };
const WER_LABEL = { lieferant: 'Lieferant ist dran: ', kunde: 'Kunde ist dran: ' };
const DRINGEND_LABEL = ['sofort', 'bald', 'wenn Zeit ist'];

function fallKontakt(f) {
  const teile = [];
  if (f.telefon) teile.push(`<a href="tel:${esc(String(f.telefon).replace(/\s/g, ''))}" onclick="event.stopPropagation()">${esc(f.telefon)}</a>`);
  if (f.email) teile.push(`<a href="mailto:${esc(f.email)}" onclick="event.stopPropagation()">${esc(f.email)}</a>`);
  return teile.length ? teile.join(' · ') : '<span class="muted">kein Kontakt hinterlegt</span>';
}

/** Ab dieser Laenge klappt die Artikelliste am Handy ein - eine Bestellung fuellte sonst den halben Bildschirm. */
const MOECHTE_KURZ = 90;

function moechteHtml(moechte) {
  if (!moechte.length) return '<span class="muted">keine Positionen</span>';
  const text = moechte.join(' · ');
  if (!istSchmal() || text.length <= MOECHTE_KURZ) return esc(text);
  return `<details class="fall-artikel"><summary>${moechte.length} Artikel ansehen</summary>${esc(text)}</details>`;
}

/** Kundenkarten je Seite: am Handy war die ganze Liste mehrere Meter lang (Sichtpruefung 30.11.). */
const JE_SEITE = 25;
const JE_SEITE_SCHMAL = 10;

/** Ein Punkt: was der Kunde moechte und was als Naechstes zu tun ist. */
function fallPunkt(p) {
  const produkte = (p.produkte || []).filter(x => x.handle);
  const nachschlagen = produkte.length
    ? ` <a class="small" href="#/lexikon?handle=${encodeURIComponent(produkte[0].handle)}" onclick="event.stopPropagation()">im Lexikon nachschlagen →</a>`
    : '';
  const klasse = p.schritt.dringend === 0 ? 'crit' : p.schritt.dringend === 1 ? 'gap' : 'plain';
  // Wartende Vorgaenge stehen nur in der Karte eines Kunden, der auch etwas zu tun hat:
  // dann sagt der Vorsatz, wer gerade dran ist.
  const wer = p.schritt.art === 'wartet' ? (WER_LABEL[p.schritt.wer] || '') : '';
  return `<li class="fall-punkt">
    <div><span class="badge ${klasse}">${esc(wer + p.schritt.text)}</span></div>
    ${p.schritt.hinweis ? `<div class="small muted">${esc(p.schritt.hinweis)}</div>` : ''}
    <div class="small">${esc(FALL_QUELLE_LABEL[p.quelle] || p.quelle)}${p.bezug ? ` ${esc(p.bezug)}` : ''}${p.tage !== null ? ` · seit ${p.tage === 0 ? 'heute' : `${p.tage} ${p.tage === 1 ? 'Tag' : 'Tagen'}`}` : ''}${p.betrag ? ` · ${esc(fmtPreis(p.betrag))} ${esc(p.waehrung)}` : ''}</div>
    <div class="small">${moechteHtml(p.moechte)}${nachschlagen}</div>
    ${p.adminUrl ? `<a class="small" href="${esc(p.adminUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">In Shopify öffnen ↗</a>` : ''}
  </li>`;
}

const FALL_GRUND_LABEL = { erledigt: 'Erledigt', test: 'Kein echter Kunde' };

/**
 * Die Karte hatte bis hierher keinen einzigen Knopf: man konnte einen Fall
 * weder abhaken noch als eigenen Testkauf kennzeichnen. Zwei Testkaeufe
 * standen deshalb mit den groessten Betraegen ueber dem groessten echten Fall.
 * Geloescht wird nichts - die Marke liegt lokal, Shopify bleibt unberuehrt.
 */
export function fallKarte(f, { ausgeblendet = false } = {}) {
  const stufe = DRINGEND_LABEL[f.dringend] || '';
  // Rolle "lesen" darf nichts markieren - der Server lehnt ab, die Knoepfe fuehrten nur zu einer Fehlermeldung.
  const aktionen = istNurLesend() ? '' : ausgeblendet
    ? (f.marke?.automatisch
      ? `<span class="small muted">automatisch erkannt (Testadresse)</span>`
      : `<button type="button" class="btn btn-sm" data-fall-marke="${esc(f.schluessel)}" data-grund="">Wieder einblenden</button>`)
    : `<button type="button" class="btn btn-sm" data-fall-marke="${esc(f.schluessel)}" data-grund="erledigt" title="Ist erledigt – aus der Arbeitsliste nehmen">✓ Erledigt</button>
       <button type="button" class="btn btn-sm" data-fall-marke="${esc(f.schluessel)}" data-grund="test" title="Eigener Testkauf, kein Kunde">Kein echter Kunde</button>`;
  // Roter Rand nur aus Ampelgruenden (f.rot: gesperrt, blockiert, ab 14 Tagen beim Lieferanten, Termin vorbei);
  // "sofort" steht als Wort daneben - vorher trug jede sofortige Karte den Rand, auch reine Routine.
  return `<section class="card fall${f.rot && !ausgeblendet ? ' fall-sofort' : ''}${ausgeblendet ? ' fertig' : ''}" style="margin-bottom:12px">
    <div class="card-head">
      <h3>${esc(f.name)} <span class="small muted">${ausgeblendet ? esc(FALL_GRUND_LABEL[f.marke?.grund] || 'ausgeblendet') : esc(stufe)}</span></h3>
      <span class="small">${f.summe ? `${esc(fmtPreis(f.summe))} €` : ''}</span>
    </div>
    <p class="small" style="margin:0 0 8px">${fallKontakt(f)}${f.ort ? ` · ${esc(f.ort)}` : ''}</p>
    <ul class="fall-punkte">${f.punkte.map(fallPunkt).join('')}</ul>
    ${aktionen ? `<div class="fall-aktionen">${aktionen}</div>` : ''}
  </section>`;
}

/** Setzt oder loescht eine Marke und laedt die Liste neu. */
export async function fallMarkeSetzen(schluessel, grund) {
  try {
    await orgSchreiben('/api/kunden/fall-marke', { schluessel, grund: grund || null });
    kunden.faelle = null;                 // Liste neu holen, sonst bleibt der Fall stehen
    toast(grund ? `${FALL_GRUND_LABEL[grund]} – aus der Liste genommen` : 'Wieder in der Liste');
    render();
  } catch (err) {
    toast(`Fehler: ${err.message}`, 'crit');
  }
}

export function viewKundenFaelle() {
  ensureKundenFaelle();
  const ziel = kundenLinkWert(state.route.params.get('fall'));
  const passtZiel = f => kundenLinkWert(f.schluessel) === ziel || kundenLinkWert(f.key) === ziel;
  const roh = kunden.faelle;
  const d = roh && ziel ? { ...roh, faelle: (roh.faelle || []).filter(passtZiel), ausgeblendet: (roh.ausgeblendet || []).filter(passtZiel) } : roh;
  if (!d && kunden.loadingFaelle) return `<div class="empty">Lade offene Fälle …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die offenen Fälle');
  if (!d || !d.verfuegbar) return emptyState('Keine Daten verfügbar.', d?.hinweis || 'Bestellübersicht noch nicht exportiert.');
  const aus = d.ausgeblendet || [];
  // Ausgeblendetes verschwindet nicht spurlos - sonst sucht man den Fall, den
  // man gerade abgehakt hat, und weiss nicht, wohin er ist.
  const zurueck = ziel ? '<p><a href="#/heute">← Zurück zu Heute</a> · <a href="#/kunden">Alle Fälle</a></p>' : '';
  const ausBlock = aus.length
    ? `<details style="margin-top:14px"><summary class="small muted" style="cursor:pointer">Ausgeblendet (${aus.length}) – Testkäufe und Abgehaktes</summary>
        <div style="margin-top:10px">${aus.map(f => fallKarte(f, { ausgeblendet: true })).join('')}</div></details>`
    : '';
  // Auch ohne Aktion fuer uns bleiben wartende Kunden mit ihrem naechsten Weg sichtbar.
  const wartend = d.wartend ? `${d.wartend} ${d.wartend === 1 ? 'Kunde wartet' : 'Kunden warten'} auf Lieferant oder Kunde – <a href="#/kunden?tab=bestellungen">Bestellungen prüfen →</a>` : '';
  if (!d.faelle.length) {
    return zurueck + emptyState(d.wartend ? 'Gerade keine Aktion für uns offen.' : 'Nichts offen.', d.wartend ? '' : 'Keine Bestellung, kein Angebot und kein Warenkorb wartet gerade auf eine Antwort.')
      + (wartend ? `<p class="notice">${wartend}</p>` : '') + ausBlock;
  }
  const jeSeite = istSchmal() ? JE_SEITE_SCHMAL : JE_SEITE;
  const seiten = Math.max(1, Math.ceil(d.faelle.length / jeSeite));
  const seite = Math.min(seiten, Math.max(1, Number(state.route.params.get('fseite')) || 1));
  const blaettern = seiten > 1 ? `<div class="bq-blaettern">
      <button type="button" class="btn btn-sm" ${seite <= 1 ? 'disabled' : ''} data-param="fseite" data-value="${seite > 2 ? seite - 1 : ''}">← Zurück</button>
      <span class="small muted">Seite ${seite} von ${seiten}</span>
      <button type="button" class="btn btn-sm" ${seite >= seiten ? 'disabled' : ''} data-param="fseite" data-value="${seite + 1}">Weiter →</button></div>` : '';
  return `
    ${zurueck}
    <p class="small muted" style="margin:0 0 10px">${ziel ? 'Nur der ausgewählte Fall.' : `${d.anzahl} ${d.anzahl === 1 ? 'Kunde wartet' : 'Kunden warten'} auf uns${d.sofort ? `, davon ${d.sofort} sofort` : ''} · dringendstes zuerst${wartend ? ` · ${wartend}` : ''}`}</p>
    ${d.faelle.slice((seite - 1) * jeSeite, seite * jeSeite).map(f => fallKarte(f)).join('')}
    ${blaettern}
    ${ausBlock}`;
}
