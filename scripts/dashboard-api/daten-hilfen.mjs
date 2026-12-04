/**
 * Kleine Daten-Helfer des Control Centers: Kundenfilter, Kundenstamm, Export-Bestellungen,
 * Muster-SKUs (aus scripts/dashboard-api.mjs ausgelagert, Audit Nr. 22, Tranche 1 -
 * reine Verschiebung, keine Aenderung am Verhalten).
 */
import path from 'node:path';
import { norm as sperrSku } from '../../operations/lib/mustersperre.mjs';
import { readJsonIfExists } from './json-lesen.mjs';

/** Wendet dieselben Filterchips wie alleKunden() auf Freitextsuchtreffer an (kundenListenEintrag-Form). */
export function passtZuKundenFilter(filter) {
  return (k) => {
    if (filter === 'in_arbeit') return !k.fortschritt.fertig;
    if (filter === 'fertig') return k.fortschritt.fertig && k.fortschritt.gesamt > 0;
    if (filter === 'rueckruf_offen') return k.beratungOffen;
    if (filter === 'muster') return k.muster;
    if (filter === 'test') return k.nurTestbestellungen;
    return !k.nurTestbestellungen;
  };
}

/**
 * Kunden aus dem Shopify-Kundenstamm, die in den Bestellungen nicht
 * vorkommen (noch nichts bestellt oder die Bestellung liegt ausserhalb des
 * exportierten Zeitfensters). Ohne sie zeigte die Kundenliste nur einen
 * Bruchteil dessen, was im Shopify-Admin steht.
 * Form wie kundenListenEintrag, damit Filter und Anzeige unveraendert
 * funktionieren; `nurStammdaten` markiert die Herkunft.
 */
export function stammOhneBestellung(dir, vorhandeneKeys) {
  const daten = readJsonIfExists(path.join(dir, 'kunden', 'kunden.json'));
  const zeilen = [];
  for (const k of daten?.kunden ?? []) {
    const key = k.email ? `email:${String(k.email).toLowerCase()}`
      : k.telefon ? `tel:${String(k.telefon).replace(/[^0-9+]/g, '')}`
      : `name:${String(k.name || 'unbekannt').toLowerCase()}`;
    if (vorhandeneKeys.has(key)) continue;
    zeilen.push({
      key,
      name: k.name || '–',
      email: k.email || null,
      telefon: k.telefon || null,
      telefonQuelle: k.telefonQuelle || null,
      ort: k.anschrift?.ort || null,
      letzteBestellung: null,
      letzteBestellungName: null,
      anzahlBestellungen: k.anzahlBestellungen || 0,
      gesamtumsatz: k.gesamtumsatz || 0,
      waehrung: k.waehrung || 'EUR',
      nurTestbestellungen: false,
      fortschritt: { fertig: true, gesamt: 0, erledigt: 0 },
      aeltesteOffeneBestellungDatum: null,
      beratungOffen: false,
      muster: false,
      nurStammdaten: true,
    });
  }
  return zeilen;
}


/** Muster-SKUs (M-…) einer Farbe in einem Musterprodukt. Nur diese darf "Muster sperren…" anfassen, nie eine Warenvariante. */
export function musterSkusDerFarbe(musterprodukt, farbe) {
  const f = String(farbe ?? '').trim();
  const skus = (musterprodukt?.varianten || []).filter(v => String(v.farbe ?? '').trim() === f).map(v => sperrSku(v.sku)).filter(s => s.startsWith('M-') && s.length > 2);
  return f ? [...new Set(skus)] : [];
}

/** Bestellungen aus orders.json in jeder Form, die ladeExport kennt - ohne Umweg ueber Text. null = unbrauchbar. */
export function exportOrders(daten) {
  if (Array.isArray(daten)) return daten;
  if (Array.isArray(daten?.data?.orders?.nodes)) return daten.data.orders.nodes;
  if (Array.isArray(daten?.orders)) return daten.orders;
  if (Array.isArray(daten?.orders?.nodes)) return daten.orders.nodes;
  return null;
}


/**
 * Kontaktdaten aus dem Shopify-Kundenstamm (kunden/kunden.json), nach E-Mail
 * und Name gebuendelt. Bestellungen tragen nicht immer eine Telefonnummer -
 * der Kundenstamm hat sie oft trotzdem (aus der Lieferadresse, siehe
 * operations/lib/kunden.mjs::telefonVon). Am Telefon zaehlt genau das.
 */
export function stammKontakte(dir) {
  const daten = readJsonIfExists(path.join(dir, 'kunden', 'kunden.json'));
  const index = new Map();
  for (const k of daten?.kunden ?? []) {
    if (k.email) index.set(`mail:${String(k.email).toLowerCase()}`, k);
    if (k.name) index.set(`name:${String(k.name).toLowerCase()}`, k);
  }
  return index;
}

