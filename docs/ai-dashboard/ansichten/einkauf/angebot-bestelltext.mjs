/**
 * Einkauf, Reiter "Aus Angebot": Bestelltext je Lieferant aus angenommenen Lexware-Angeboten, nur zum Kopieren.
 * Der Reiter erscheint erst, wenn der Server den privaten Schalter als eingeschaltet meldet. Hier gibt es bewusst
 * keinen Senden-, Bestellt- oder Mail-Knopf: bestellt wird wie bisher von Hand.
 */
import { esc, fmtDate, fmtDateTime } from '../../kern/helfer.mjs';
import { state } from '../../kern/zustand.mjs';
import { fetchEinkauf } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';

/** So lange gilt ein Abruf. Danach holt die naechste Ansicht neu: ausgeschaltet oder abgelehnt verschwindet so ohne Neuladen. */
const FRISCH_MS = 60_000;
let daten = null;
let geholtAm = 0;
let laden = false;
let sitzung = 0; // eine Antwort aus einer beendeten Sitzung zaehlt nicht mehr
if (typeof window !== 'undefined') window.addEventListener('tp-sitzung-beendet', () => { daten = null; laden = false; sitzung += 1; });

export function ensureBestelltexte({ zeichnen = render } = {}) {
  // Rolle "lesen" bekommt vom Server 403: gar nicht erst abrufen, der Reiter bleibt weg.
  if (laden || istNurLesend() || (daten && Date.now() - geholtAm < FRISCH_MS)) return null;
  laden = true;
  const meine = sitzung;
  return fetchEinkauf('/api/einkauf/angebot-bestelltexte').then((d) => {
    if (meine !== sitzung) return;
    const vorher = daten;
    daten = d; geholtAm = Date.now(); laden = false;
    if (JSON.stringify(vorher) === JSON.stringify(d)) return;
    if (state.route.view === 'einkauf' && (vorher?.aktiv || d?.aktiv || state.route.params.get('tab') === 'angebot')) zeichnen();
  });
}
export const bestelltexteAktiv = () => daten?.aktiv === true && !istNurLesend();

const ERGEBNIS = { vollstaendig: 'Text vollständig', teilweise: 'TEILWEISE – Text ist unvollständig', unklar: 'von Hand klären' };
const menge = p => (p.menge ? ` (${Number(p.menge).toLocaleString('de-DE')} ${p.einheit || ''})` : '');
const liste = (titel, l) => (l.length ? `<details><summary>${esc(titel)} (${l.length})</summary><ul>${l.map(p => `<li>${esc(p.name)}${esc(menge(p))}</li>`).join('')}</ul></details>` : '');
// Der ganze Text ist zu sehen, auch der Gruss am Ende: Hoehe nach Inhalt (CSS field-sizing), in aelteren Browsern nach geschaetzten Zeilen.
const zeilenZahl = text => text.split('\n').reduce((n, z) => n + Math.max(1, Math.ceil(z.length / 45)), 1);
function kopierfeld(id, text, knopf) {
  return `<textarea id="${id}" class="kopier-text" readonly rows="${zeilenZahl(text)}" aria-label="${esc(knopf)}">${esc(text)}</textarea>
    <p><button type="button" class="btn btn-sm" data-kopieren="${id}">${esc(knopf)}</button></p>`;
}

export function angebotKarte(a, nr = 0) {
  const zumSchreiben = a.unklar.filter(u => u.vorlage);
  return `<section class="card" style="margin-bottom:14px">
    <h2 style="margin:0">${esc(a.nummer)} · ${esc(a.kunde || 'ohne Kundennamen')}</h2>
    <p class="small muted">Angebot vom ${esc(fmtDate(a.datum))} · ${a.ergebnis === 'teilweise' ? `<span class="badge gap">${esc(ERGEBNIS.teilweise)}</span>` : esc(ERGEBNIS[a.ergebnis] || a.ergebnis)}</p>
    <div class="notice warn"><ul>${a.hinweise.map(h => `<li>${esc(h)}</li>`).join('')}</ul></div>
    ${a.unklar.length ? `<h3 style="margin:18px 0 4px">Unklar – von Hand klären</h3><ul>${a.unklar.map(u => `<li>${esc(u.name)}${esc(menge(u))}: ${esc(u.grund)}${u.kandidaten?.length ? `<br><span class="small muted">Möglich: ${esc(u.kandidaten.join(' | '))}</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${a.bestellungen.map((b, i) => `<h3 style="margin:18px 0 4px">${esc(b.name)}${b.ziel === 'kettler' ? ' · für unseren Kettler' : ''}</h3>
      ${b.kontakt ? `<p class="small muted" style="overflow-wrap:anywhere">${esc(b.kontakt)}</p>` : ''}
      ${b.hinweise.length ? `<ul class="small">${b.hinweise.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
      ${kopierfeld(`abt-${nr}-${i}`, `${b.betreff}\n\n${b.text}`, 'Bestelltext kopieren')}`).join('')}
    ${zumSchreiben.length ? `<p class="small muted">Zum Weiterschreiben – Lieferant und Artikelnummer ergänzt du selbst:</p>${kopierfeld(`abt-${nr}-v`, zumSchreiben.map(u => u.vorlage).join('\n\n'), 'Positionen kopieren')}` : ''}
    ${liste('Aus eigenem Bestand – nicht bestellen, Bestand prüfen', a.bestand)}${liste('Leistung mit Material – Lager prüfen', a.leistungMitMaterial)}${liste('Arbeit – nichts zu bestellen', a.arbeit)}
  </section>`;
}

/** Nichts verschwindet still: Angebote ohne Bestellung stehen eingeklappt mit ihren Positionen unter der Liste. */
export function ohneBestellungListe(l = []) {
  return l.length ? `<details class="card"><summary>Nichts zu bestellen: ${l.length} ${l.length === 1 ? 'Angebot' : 'Angebote'}, ansehen</summary>
    <ul>${l.map(a => `<li><strong>${esc(a.nummer)} · ${esc(a.kunde || 'ohne Kundennamen')}</strong><br><span class="small muted">${esc(a.positionen.join(' | ') || 'keine Positionen')}</span></li>`).join('')}</ul></details>` : '';
}

export function viewAngebotBestelltexte() {
  if (istNurLesend()) return emptyState('Dafür fehlt dir die Berechtigung.', '');
  ensureBestelltexte();
  if (!daten) return '<div class="empty">Lade Bestelltexte …</div>';
  if (daten.fehler) return stoerungState(daten, 'Die Bestelltexte');
  if (!daten.aktiv) return emptyState('Diese Funktion ist ausgeschaltet.', '');
  if (!daten.angebote?.length) return emptyState('Gerade kein angenommenes Angebot mit Ware zum Bestellen.', daten.hinweis || '') + ohneBestellungListe(daten.ohneBestellung);
  const zahl = e => daten.angebote.filter(a => a.ergebnis === e).length;
  return `<p class="small muted">Angenommene Angebote aus Lexware, Stand ${esc(fmtDateTime(daten.stand))}. Die Texte sind Vorschläge zum Kopieren: Hier wird nichts gesendet und nichts als bestellt eingetragen.${daten.hinweis ? ` ${esc(daten.hinweis)}` : ''}</p>
    <p><strong>${zahl('vollstaendig')} vollständig, ${zahl('teilweise')} teilweise, ${zahl('unklar')} von Hand zu klären.</strong></p>
    ${daten.angebote.map(angebotKarte).join('')}${ohneBestellungListe(daten.ohneBestellung)}`;
}
