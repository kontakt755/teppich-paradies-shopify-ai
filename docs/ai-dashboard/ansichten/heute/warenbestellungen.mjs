/** Warenkunden zuerst; alle Aktionen fuehren in die vorhandenen Bestellwege. */
import { esc, plural, geldText } from '../../kern/helfer.mjs';
import { shopBestellarbeit } from '../../lib/shop-bestellarbeit.mjs';
import { zusatzGrund } from '../../lib/bestell-zusatzgruende.mjs';
import { ampelPlakette } from '../../bausteine/ampel.mjs';
import { vorgangsLink } from '../../lib/vorgangslink.mjs';
import { lieferwegeAuftrag } from '../../bausteine/lieferweg.mjs';

const ALLE = '#/kunden?tab=bestellungen&amp;bart=ware&amp;bsort=wichtigkeit';
const SICHTBAR = 5;
// Pauschal nur ohne bestaetigten Termin: "Ware kommt bis 12.11." sagt mehr (a.liefertermin).
const WARTET_TEXT = { lieferant: 'wartet auf Lieferant', kunde: 'wartet auf Kunde' };

/**
 * Naechster Schritt der Zeile. Ist ein Teil der Ware da, steht der Teilstand-Satz (#1996) - wortgleich mit
 * "Je Auftrag" und Kunden › Bestellungen, aus denselben Positionsstaenden (a.naechstes, lib/shop-bestellarbeit.mjs).
 * Sonst beim reinen Warten ruhig "wartet auf Lieferant"; die Tage seit der Bestellung stehen in der Zeile darueber.
 */
function weiterText(a) {
  if (a.wartet === 'lieferant') return a.teilstand || a.liefertermin ? a.naechstes : WARTET_TEXT.lieferant;
  return WARTET_TEXT[a.wartet] || a.naechstes?.replaceAll('Großhändler-ID', 'Lieferanten-Artikelnummer');
}

// Wer liefert wohin (#1995): "Hersteller → Kunde", "aus Lager" ... je Warenposition, ohne Muster.
const wege = a => {
  const html = lieferwegeAuftrag(a.waren || [], p => a.zeile.positionsstatus?.[p.lineItemId] || null);
  return html ? ` ${html}` : '';
};

/**
 * Storno oder abweichende AB: dieselben Plaketten und derselbe Handgriff wie in Kunden › Bestellungen statt "Beim Lieferanten
 * bestellt". Gewinnt dort ein anderer Grund die Ampel, steht "AB weicht ab" daneben.
 */
function warnungHtml(w) {
  const auch = w.grund !== 'ab_abweichung' && w.gruende?.some(g => g.grund === 'ab_abweichung') ? ampelPlakette('gelb', zusatzGrund('ab_abweichung').wort) : '';
  return `${ampelPlakette(w.stufe, w.wort, { titel: w.titel })}${auch}`;
}

/**
 * Bestell-Ampel (operations/lib/bestell-ampel.mjs, nur Inhaber): nur, was vom Normalfall abweicht - rot, gelb oder nicht
 * berechenbar. Eine unauffaellige Bestellung bekommt keine Zeile, eine nicht gerechnete schon.
 */
function gewinnHtml(g, geladen) {
  // Ohne Ergebnis (z. B. noch nicht bezahlt) nie wie "unauffaellig" aussehen lassen.
  if (!g) return geladen ? '<p class="muted">Gewinn noch nicht geprüft</p>' : '';
  // Auch "vorlaeufig" (Einkauf nur aus dem Kostenfeld in Shopify) steht da: Stille hiesse "in Ordnung".
  if (!g.stufe && !g.unbekannt && !g.vorlaeufig) return '';
  return g.stufe ? `<p>${ampelPlakette(g.stufe, g.wort)} <span class="muted">${esc(g.titel)}</span></p>` : `<p class="muted" title="${esc(g.titel)}">${esc(g.wort)}</p>`;
}

/** Rotes und Gelbes, das unter den ersten Zeilen verschwindet: eine Zeile mit den Nummern. */
function gewinnVerdeckt(zeilen, ampel) {
  const weitere = zeilen.map(a => ampel.get(a.zeile.orderId)).filter(g => g?.stufe);
  if (!weitere.length) return '';
  const stufe = weitere.some(g => g.stufe === 'rot') ? 'rot' : 'gelb';
  return `<p>${ampelPlakette(stufe, stufe === 'rot' ? 'Weitere mit Verlust oder wenig Gewinn' : 'Weitere mit wenig Gewinn')} ${esc(weitere.map(g => g.name).join(', '))}</p>`;
}

export function warenbestellungenBlock({ daten, lesend = false, lieferantName, ohneZahl = false, stornos = null, warnungFuer = null, gewinn = null } = {}) {
  const ampel = new Map((gewinn?.verfuegbar ? gewinn.bestellungen : []).map(g => [g.orderId, g]));
  const arbeit = shopBestellarbeit(daten, { lieferantName, stornos, warnungFuer });
  // Hauptknopf auf der ersten Zeile, bei der wir dran sind (Rundgang 29.10., T4) - nicht auf
  // einer Bestellung, die nur auf den Lieferanten wartet.
  const erste = arbeit.zeilen.slice(0, SICHTBAR).findIndex(a => !a.wartet);
  const zeile = (a, i) => {
    const z = a.zeile;
    // Auch eine versandte Bestellung mit offener Zahlung bleibt hier erreichbar;
    // die reine Einkaufsliste enthaelt solche Auftraege nicht mehr.
    const ziel = z.kundenSchluessel ? vorgangsLink('kunden', { kunde: z.kundenSchluessel, auftrag: z.orderId })
      : `#/kunden?${new URLSearchParams({ tab: 'bestellungen', bart: 'ware', bfilter: 'alle', bq: z.orderName || z.orderId || '' })}`;
    const wert = Number.isFinite(z.gesamtbetrag) && z.waehrung
      ? geldText({ betrag: z.gesamtbetrag, waehrung: z.waehrung }) : 'nicht hinterlegt';
    // "bestellt vor …": daneben steht in "Von uns abschicken" und "Laden", wie lange die Ware bei uns liegt.
    const alter = a.tage === null ? 'Bestelldatum fehlt' : a.tage ? `bestellt vor ${plural(a.tage, 'Tag', 'Tagen')}` : 'heute eingegangen';
    // Bezahlt ist der Normalfall und steht deshalb nicht in jeder Zeile - nur eine Abweichung.
    const zahlung = a.bezahlt ? '' : z.zahlungsstatus === 'PARTIALLY_PAID' ? 'teilweise bezahlt'
      : z.zahlungsstatus === 'AUTHORIZED' ? 'Zahlung autorisiert' : 'Zahlung prüfen';
    return `<div class="heute-bestellzeile"><div><strong>${esc(z.kundenname || 'Kunde nicht hinterlegt')} · ${esc(z.orderName || 'Bestellung')}</strong>
      <p>Bestellwert ${wert}${zahlung ? ` · <span class="wait-warn">${esc(zahlung)}</span>` : ''} · ${esc(alter)}${a.gemischt ? ' · mit Mustern' : ''}</p>
      <p>${a.warnung ? `${warnungHtml(a.warnung)} ` : `${esc(a.stand)} · `}${esc(weiterText(a))}${wege(a)}</p>${gewinnHtml(ampel.get(z.orderId), Boolean(gewinn?.verfuegbar))}</div>
      <a class="btn btn-sm${!lesend && i === erste ? ' btn-primary' : ''}" href="${esc(ziel)}">${lesend || a.wartet ? 'Bestellung ansehen' : 'Bestellung bearbeiten'}</a></div>`;
  };
  return `<section class="heute-geschaeft" aria-labelledby="heuteWarenbestellungen"><div class="heute-geschaeft-kopf">
    <h2 id="heuteWarenbestellungen">Warenbestellungen${ohneZahl || arbeit.offen === null ? '' : ` · ${arbeit.offen}`}</h2>
    <p>Offene Warenaufträge mit nächstem Schritt. Bestellwert inklusive Versand und gegebenenfalls auch Muster.</p></div>
    ${!arbeit.verfuegbar ? `<p class="${arbeit.laedt ? 'muted' : 'notice warn'}" role="status">${esc(arbeit.hinweis)}</p>`
      : arbeit.zeilen.length ? arbeit.zeilen.slice(0, SICHTBAR).map(zeile).join('') + gewinnVerdeckt(arbeit.zeilen.slice(SICHTBAR), ampel)
        : '<p class="muted">Keine offene Warenarbeit im geladenen Bestellstand.</p>'}
    <p><a class="btn btn-sm" href="${ALLE}">Alle Warenbestellungen ansehen${arbeit.offen > SICHTBAR ? ` · ${arbeit.offen - SICHTBAR} weitere in Arbeit` : ''} →</a></p></section>`;
}
