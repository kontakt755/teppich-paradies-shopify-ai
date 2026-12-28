/**
 * Ansicht "Einkauf" (#/einkauf): Reiter Lieferanten (Kontakte, Portale), Je Auftrag (Standard), Je Lieferant, Belege, Musterlager, Produktdaten, Versand (vorbereiten), Versandkosten.
 * Teilmodule in ansichten/einkauf/. Die fruehere "Anleitung" (tab=hilfe) steht seit 06.11.2026 in der Hilfe (#/hilfe,
 * #1996) - sie beschrieb Reiter, Filter und eine gruene Ampel, die es nicht mehr gab. Alte Links landen auf "Je Auftrag".
 */
import { state } from '../kern/zustand.mjs';
import { esc } from '../kern/helfer.mjs';
import { emptyState } from '../bausteine/karten.mjs';
import { ensureAktualisierung, aktualisierenButton } from '../bausteine/aktualisierung.mjs';
import { viewEinkaufBestellungen } from './einkauf/bestellungen.mjs';
import { viewEinkaufAblauf } from './einkauf/ablauf.mjs';
import { viewEinkaufProduktdaten } from './einkauf/produktdaten.mjs';
import { viewEinkaufLieferant } from './einkauf/lieferanten.mjs';
import { viewLieferantenVerzeichnis } from './einkauf/verzeichnis.mjs';
import { viewVersandkosten } from './einkauf/versandkosten.mjs';
import { viewVersandVorbereiten } from './einkauf/versand-vorbereiten.mjs';
import { viewEinkaufMusterlager } from './einkauf/musterlager.mjs';
import { viewAngebotBestelltexte, ensureBestelltexte, bestelltexteAktiv } from './einkauf/angebot-bestelltext.mjs';
import { ensureBelege } from './einkauf/belege.mjs';

export function viewEinkauf() {
  if (state.capabilities.mode !== 'local') {
    return `<div class="page-head"><div><h1>Bestellen</h1><p class="sub">Hier bestellst du beim Lieferanten und verfolgst, bis die Ware da ist.</p></div></div>
      ${emptyState('Nur lokal im Betrieb verfügbar.', 'Diese Ansicht liest private Bestell- und Einkaufsdaten, die nie im öffentlichen Repository landen. Auf dem Mac starten: npm run dashboard')}`;
  }
  // Detailseite eines Lieferanten als Parameter (#/einkauf?lieferant=A) - bleibt damit im
  // Einkauf (Navigation, Rollen, Datenstand) und braucht keine eigene Route.
  if (state.route.params.get('lieferant')) { ensureAktualisierung(); return viewEinkaufLieferant(state.route.params.get('lieferant')); }
  // Standard ist "Je Auftrag" (Kunde bestellt -> wir bestellen beim Lieferanten). Alte Adressen
  // mit ?af= oder ?auftrag= zeigen weiter die Lieferanten-Ansicht, die dort gemeint war.
  const p = state.route.params;
  const roh = p.get('tab') === 'bestellungen' ? 'lieferant' : p.get('tab');
  const tab = ['lieferanten', 'ablauf', 'lieferant', 'musterlager', 'produktdaten', 'versand', 'versandkosten', 'angebot'].includes(roh) ? roh
    : (p.get('af') || p.get('auftrag') || p.get('lf')) ? 'lieferant' : 'ablauf';
  const tabs = [['lieferanten', 'Lieferanten'], ['ablauf', 'Je Auftrag'], ['lieferant', 'Je Lieferant'], ['musterlager', 'Musterlager'], ['produktdaten', 'Produktdaten'], ['versand', 'Versand'], ['versandkosten', 'Versandkosten']];
  // "Aus Angebot" gibt es erst, wenn der Schalter auf dem Server an ist (Vorgabe: aus).
  ensureBestelltexte();
  if (bestelltexteAktiv()) tabs.splice(3, 0, ['angebot', 'Aus Angebot']);
  if(tab !== 'versandkosten') ensureAktualisierung();
  // Reiter "Lieferantenpost" entfernt (Inhaber 08.12.2026, wurde nicht genutzt). Die Belege laden weiter:
  // der AB-Dialog und die Storno-Ampel lesen sie, und der Postfach-Dienst hakt still ab.
  if(tab !== 'versandkosten') ensureBelege();
  const titel = tab === 'lieferanten' ? 'Lieferanten' : 'Bestellen';
  const head = `<div class="page-head"><div><h1>${titel}</h1><p class="sub">${tab === 'versandkosten' ? 'Interne Versandkosten mit euren privaten Vertragskonditionen vergleichen.' : tab === 'angebot' ? 'Hier kopierst du den Bestelltext für den Lieferanten aus einem angenommenen Lexware-Angebot.' : tab === 'versand' ? 'Hier machst du Pakete und Speditionsaufträge fertig, die wir selbst verschicken: Weg, Unterlagen, Sendungsnummer.' : tab === 'lieferanten' ? 'Hier öffnest du das Portal eines Lieferanten, rufst an oder siehst, was dort offen ist.' : 'Hier bestellst du beim Lieferanten – je Auftrag der nächste Schritt: bestellen, Ware annehmen, Kunde informieren.'}</p></div>
      <div class="head-actions">${['versandkosten', 'lieferanten'].includes(tab) ? '' : aktualisierenButton()}</div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" class="tab" role="tab" aria-selected="${tab === k}" data-param="tab" data-value="${k}">${esc(l)}</button>`).join('')}</div>`;
  const body = tab === 'lieferanten' ? viewLieferantenVerzeichnis() : tab === 'angebot' ? viewAngebotBestelltexte() : tab === 'versandkosten' ? viewVersandkosten() : tab === 'versand' ? viewVersandVorbereiten() : tab === 'ablauf' ? viewEinkaufAblauf() : tab === 'lieferant' ? viewEinkaufBestellungen() : tab === 'musterlager' ? viewEinkaufMusterlager() : viewEinkaufProduktdaten();
  return head + body;
}
