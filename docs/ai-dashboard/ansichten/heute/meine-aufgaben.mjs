/**
 * "Meine Aufgaben" ganz oben auf "Heute" (26.11.2026, einfacher fuer alle im Laden): je Arbeit eine grosse
 * Kachel mit Zahl und Verb, ein Klick fuehrt in die passende Liste. Jede Zahl ist genau die Menge am Ziel:
 *   Bestellungen bearbeiten  wie die Zahl am Menuepunkt "Bestellungen" (shopBestellarbeit.offen)
 *   Ware verschicken         die Zeilen im Block "Von uns abschicken" auf derselben Seite
 *   Muster bestellen         startBestellarbeit: Muster, Schritt "Noch zu bestellen"
 *   Muster packen            wie die Zahl am Menuepunkt "Packstation" (offene Umschlaege)
 * Solange geladen wird, steht "…", bei einem Fehler "–" - nie eine erfundene 0. Die Rolle "lesen"
 * bekommt keine Kacheln (heute.mjs): sie darf keine dieser Arbeiten ausfuehren.
 */
import { esc } from '../../kern/helfer.mjs';
import { shopBestellarbeit } from '../../lib/shop-bestellarbeit.mjs';

const BESTELLUNGEN = '#/kunden?tab=bestellungen&amp;bart=ware&amp;bsort=wichtigkeit';
const MUSTER = '#/einkauf?tab=lieferant&amp;art=muster&amp;af=offen';
const PACKSTATION = '#/kunden?tab=muster';

/** Zahl, 'laedt' oder 'fehlt'. */
const stand = (zahl, laedt) => (Number.isFinite(zahl) ? zahl : laedt ? 'laedt' : 'fehlt');

/** Die vier Zahlen aus den Zwischenspeichern, die auch Menue und Bloecke darunter benutzen. */
export function meineAufgabenStand({ bestellungen, selbst, arbeit, pack } = {}) {
  const ware = shopBestellarbeit(bestellungen);
  return {
    bestellungen: stand(ware.offen, ware.laedt),
    // Beschaedigte Lagerregeln: die Liste ist dann unvollstaendig - keine Zahl behaupten.
    verschicken: stand(selbst?.verfuegbar && !selbst.fehler ? selbst.zeilen.length : null, !bestellungen),
    bestellen: stand(arbeit?.verfuegbar ? arbeit.gesamt.muster.positionen : null, !arbeit || arbeit.laedt),
    packen: stand(pack?.verfuegbar ? pack.offen ?? 0 : null, !pack),
  };
}

function kachel({ schluessel, wert, verb, einheit, href, springe }) {
  const zahl = typeof wert === 'number' ? String(wert) : wert === 'laedt' ? '…' : '–';
  const zusatz = typeof wert === 'number' ? einheit : wert === 'laedt' ? 'wird geladen' : 'gerade nicht lesbar';
  const klasse = `aufgabe-kachel${wert === 0 ? ' null' : ''}`;
  const innen = `<span class="aufgabe-zahl">${esc(zahl)}</span><span class="aufgabe-verb">${esc(verb)}</span><span class="aufgabe-einheit">${esc(zusatz)}</span>`;
  const daten = `class="${klasse}" data-aufgabe="${schluessel}"`;
  if (href) return `<a ${daten} href="${href}">${innen}</a>`;
  // Sprung auf derselben Seite (Hash-Routen haben keine Anker). Ohne Zeilen gibt es kein Ziel.
  if (wert === 0 || wert === 'laedt') return `<div ${daten}>${innen}</div>`;
  return `<button type="button" ${daten} data-springe="${springe}">${innen}</button>`;
}

export function meineAufgabenBlock(quellen) {
  const s = meineAufgabenStand(quellen);
  return `<section class="meine-aufgaben" aria-labelledby="heuteMeineAufgaben"><h2 id="heuteMeineAufgaben">Meine Aufgaben</h2>
    <div class="aufgaben-raster">
      ${kachel({ schluessel: 'bestellungen', wert: s.bestellungen, verb: 'Bestellungen bearbeiten', einheit: 'offene Warenbestellungen', href: BESTELLUNGEN })}
      ${kachel({ schluessel: 'verschicken', wert: s.verschicken, verb: 'Ware verschicken', einheit: 'Artikel zum Zuschneiden oder Packen', springe: 'heuteSelbstAbschicken' })}
      ${kachel({ schluessel: 'bestellen', wert: s.bestellen, verb: 'Muster bestellen', einheit: 'Muster beim Lieferanten', href: MUSTER })}
      ${kachel({ schluessel: 'packen', wert: s.packen, verb: 'Muster packen', einheit: 'offene Umschläge', href: PACKSTATION })}
    </div></section>`;
}
