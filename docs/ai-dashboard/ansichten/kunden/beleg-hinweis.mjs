/**
 * Hinweis "vermutlich versendet (Rechnung vom …)" an einer Bestellung (Stufe 2 des Beleg-gestuetzten
 * Abhakens, lib/belegvermerke.mjs). Gelb, mit zwei Knoepfen: "Versand buchen" oeffnet den vorhandenen
 * Versand-Dialog mit dieser Position - gebucht (Shopify, Kundenmail) wird erst dort. "stimmt nicht"
 * verwirft den Hinweis. Geht die Ware zum Kettler oder zu uns, steht nur "vermutlich unterwegs zu uns".
 *
 * Eigenes kleines Modul, damit die Bestellzeile (bestellungen.mjs) nur zwei Aufrufe braucht.
 * `belegGruende(z)` liefert dieselben Hinweise als Grund `vermutlich_versendet` fuer eine Ampel-Registrierung.
 */
import { versandVorschlaege } from '../../lib/belegvermerke.mjs';
import { esc, toast } from '../../kern/helfer.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { render } from '../../kern/render.mjs';
import { ampelPlakette } from '../../bausteine/ampel.mjs';
import { oeffneVersandDialog } from '../einkauf/versand.mjs';
import { kunden } from './gemeinsam.mjs';

const hinweiseVon = z => (z?.auftrag && !z.storniert ? versandVorschlaege(z.auftrag.positionen || [], p => z.positionsstatus?.[p.lineItemId] || null) : []);

/** Gruende fuer die Ampel der Bestellliste: gelb, mit Knopf nur bei Lieferziel Kunde. */
export function belegGruende(z) {
  return hinweiseVon(z).map(h => ({ id: 'vermutlich_versendet', stufe: 'gelb', text: h.text, lineItemId: h.lineItemId, knopf: h.knopf ? 'Versand buchen' : null }));
}

export function belegHinweisHtml(z) {
  const hinweise = hinweiseVon(z);
  if (!hinweise.length) return '';
  const lesend = istNurLesend();
  const mehrere = hinweise.length > 1;
  return hinweise.map((h) => {
    const daten = `data-order="${esc(z.orderId)}" data-line="${esc(h.lineItemId)}"`;
    const knoepfe = lesend ? '' : `${h.knopf ? ` <button type="button" class="btn btn-sm" data-beleg-versand ${daten} data-vom="${esc(h.text)}">Versand buchen</button>` : ''} <button type="button" class="btn btn-sm btn-ghost" data-beleg-stimmt-nicht ${daten} title="Hinweis verwerfen – an der Bestellung ändert sich sonst nichts">stimmt nicht</button>`;
    return `<div class="beleg-hinweis">${ampelPlakette('gelb', h.text, { titel: 'Der Lieferant hat die Rechnung geschickt – laut Erfahrung des Teams am Versandtag. Nur ein Hinweis: gebucht wird erst im Versand-Dialog.' })}${mehrere && h.titel ? ` <span class="small muted">${esc(h.titel)}</span>` : ''}${knoepfe}</div>`;
  }).join('');
}

async function verwerfen(orderId, lineItemId) {
  try {
    const r = await fetch('/api/einkauf/auftragsstatus', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ aktion: 'belegvermerk', schritt: 'verwerfen', orderId, lineItemId }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    const zeile = (kunden.bestellungen?.zeilen || []).find(z => z.orderId === orderId);
    if (zeile?.positionsstatus) zeile.positionsstatus[lineItemId] = j.eintrag;
    toast('Hinweis verworfen');
    render();
  } catch (e) {
    toast(`Nicht gespeichert: ${e.message}`, 'crit');
  }
}

/** Klicks auf die beiden Knoepfe. Gibt true zurueck, wenn der Klick hier erledigt wurde. */
export function belegHinweisKlick(e) {
  const versand = e.target.closest('[data-beleg-versand]');
  if (versand) {
    e.preventDefault(); e.stopPropagation();
    void oeffneVersandDialog(versand.dataset.order, { lineItemId: versand.dataset.line, notiz: versand.dataset.vom });
    return true;
  }
  const nicht = e.target.closest('[data-beleg-stimmt-nicht]');
  if (nicht) {
    e.preventDefault(); e.stopPropagation();
    void verwerfen(nicht.dataset.order, nicht.dataset.line);
    return true;
  }
  return false;
}
