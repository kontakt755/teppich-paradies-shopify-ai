/**
 * Muster -> Kauf (Fehlersuche 2026-10-28, Idee 17) - reine Funktionen, nur lesend.
 *
 * Frage: Wie viele Kunden, die ein Muster bestellt haben, kaufen danach Ware -
 * und das je Warengruppe des Musters?
 *
 * Regeln:
 * - Musterbestellung: Bestellung, die NUR aus Mustern besteht
 *   (istNurMusterBestellung, operations/lib/muster.mjs). Ware mit beigelegtem
 *   Muster ist schon ein Kauf und zaehlt hier nicht als Musterbestellung.
 * - Warenkauf: nicht stornierte Bestellung, keine Testbestellung
 *   (operations/lib/testbestellung.mjs), mit mindestens einer Position, die
 *   kein Muster und kein Service ist und nach Rabatten mehr als 0 kostet.
 *   Der Wert kommt aus der Position (priceAfterAllDiscountsBeforeTaxesSet, netto,
 *   ohne entfernte Mengen), nicht aus totalPriceSet: eine nachtraeglich getauschte
 *   Position zaehlt hier nicht doppelt (#1056, Test in muster-kauf.test.mjs).
 * - Kunde: Shopify-Kundenkennung und E-Mail (klein) gehoeren zusammen. Traegt
 *   die Musterbestellung nur eine Kennung und der Kauf nur die E-Mail (oder
 *   umgekehrt), verbindet sie eine dritte Bestellung mit beidem - oder die
 *   Kundenangabe selbst (customer.email). Bestellungen ohne beides lassen sich
 *   keinem Kunden zuordnen und bleiben draussen.
 * - Je Kunde zaehlt die ERSTE Musterbestellung im Zeitraum. Kauf heisst: eine
 *   Warenbestellung nach dieser Musterbestellung, hoechstens `nachTagen` spaeter.
 * - Reif ist eine Musterbestellung, deren Fenster schon ganz vorbei ist. Quote
 *   und Median der Tage bis zum Kauf werden nur ueber reife Musterkunden
 *   gerechnet; juengere stehen als "Fenster offen" daneben (ein Kauf dort
 *   zaehlt trotzdem schon, seine Tage stehen getrennt in tageBisKaufOffen).
 * - Warengruppe des Musters: aus Titel und Angaben der Musterposition (Wortliste
 *   unten), die Gruppe des Kaufs aus der Produktart der gekauften Ware.
 * - Versanddauer (MUSTER-TEMPO, 23.12.2026): Bestellung bis "an den Kunden raus",
 *   in Werktagen (Mo-Fr nach Berliner Datum, Feiertage zaehlen mit). Quelle wie die
 *   Zeitleiste im Control Center (auftragsverlauf.mjs): erst der Positionsstatus
 *   (auftragsstatus.json, alle Positionen mindestens "raus", spaeteste rausAm),
 *   sonst der Shopify-Versand (FULFILLED, spaeteste nicht stornierte Sendung).
 *   Steht der Status ohne rausAm auf "erledigt", ist das "versendet, Datum fehlt".
 * - Monat: Kalendermonat der ersten Musterbestellung (Berliner Datum).
 * Die Aufteilungen zeigen einen Zusammenhang, keine Ursache: schnelle und langsame
 * Muster unterscheiden sich auch in Monat, Lieferant, Produkt und Kunde.
 */
import { istMusterPosition, istNurMusterBestellung } from './muster.mjs';
import { istTestbestellung } from './testbestellung.mjs';

const TAG_MS = 24 * 60 * 60 * 1000;

/** Feste Reihenfolge der Versandstufen (auch leere Stufen stehen in der Ausgabe). */
export const VERSAND_STUFEN = Object.freeze([
  'bis 2 Werktage',
  '3 bis 5 Werktage',
  '6 bis 10 Werktage',
  'über 10 Werktage',
  'versendet, Datum fehlt',
  'ohne Versandeintrag',
]);

/** Positionsstatus ab "raus" (auftragsstatus.mjs STATUS_ORDER). */
const AB_RAUS = new Set(['raus', 'erledigt']);

const berlinTag = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/** Werktage (Mo-Fr) nach dem Bestelltag bis einschliesslich Versandtag, nie negativ. */
export function werktage(vonIso, bisIso) {
  const von = Date.parse(`${berlinTag(vonIso)}T12:00:00Z`);
  const bis = Date.parse(`${berlinTag(bisIso)}T12:00:00Z`);
  let n = 0;
  for (let t = von + TAG_MS; t <= bis; t += TAG_MS) {
    const wt = new Date(t).getUTCDay();
    if (wt !== 0 && wt !== 6) n += 1;
  }
  return n;
}

const zeilenVon = (order) => (Array.isArray(order?.lineItems) ? order.lineItems : order?.lineItems?.nodes ?? []);

/**
 * Wann ging das Muster an den Kunden? { am, quelle } oder null (kein Eintrag).
 * am = null heisst: laut Status versendet/abgeschlossen, aber ohne Datum.
 */
export function versandAm(order, statusAlle = null) {
  const zeilen = zeilenVon(order).filter((li) => li?.id && (li.currentQuantity ?? li.quantity ?? 1) > 0);
  if (statusAlle && zeilen.length) {
    const eintraege = zeilen.map((li) => statusAlle[`${order.id}::${li.id}`]);
    if (eintraege.every((e) => e && AB_RAUS.has(e.status))) {
      const zeiten = eintraege.map((e) => e.rausAm).filter(Boolean).sort();
      // wie positionsStand in auftragsverlauf.mjs: spaeteste vorhandene rausAm, auch wenn nicht jede eine hat
      return { am: zeiten.at(-1) ?? null, quelle: 'status' };
    }
  }
  if (String(order?.displayFulfillmentStatus ?? '').toUpperCase() === 'FULFILLED') {
    const am = (order.fulfillments ?? []).filter((f) => !/CANCEL|FAIL|ERROR/i.test(String(f?.status ?? ''))).map((f) => f.createdAt).filter(Boolean).sort().at(-1);
    if (am) return { am, quelle: 'shopify' };
  }
  return null;
}

/** Stufe aus VERSAND_STUFEN fuer eine Musterbestellung. */
export function versandStufe(bestelltIso, versand) {
  if (!versand) return VERSAND_STUFEN[5];
  if (!versand.am) return VERSAND_STUFEN[4];
  const n = werktage(bestelltIso, versand.am);
  return n <= 2 ? VERSAND_STUFEN[0] : n <= 5 ? VERSAND_STUFEN[1] : n <= 10 ? VERSAND_STUFEN[2] : VERSAND_STUFEN[3];
}

/** Reihenfolge zaehlt: "Teppich nach Mass" vor "Teppichboden" vor "Teppich". */
const GRUPPEN = [
  ['Teppich nach Maß', /nach ma(ß|ss)|kettelteppich/],
  ['Läufer', /l(ä|ae)ufer/],
  ['Teppichboden', /teppichboden|auslegware|teppichfliese/],
  ['Vinyl', /vinyl|pvc|designboden|linoleum/],
  ['Sockelleisten', /leiste/],
  ['Teppiche', /teppich/],
];

export function warengruppe(text) {
  const t = String(text ?? '').toLowerCase();
  for (const [name, re] of GRUPPEN) if (re.test(t)) return name;
  return 'Sonstiges';
}

const attr = (p, key) => (p.customAttributes ?? []).find((a) => a.key === key)?.value ?? '';

export function position(li) {
  return {
    sku: li.sku ?? li.variant?.sku ?? null,
    musterId: attr(li, '_Muster_ID') || null,
    produktTyp: li.variant?.product?.productType ?? null,
    titel: li.title ?? '',
    variante: li.variantTitle ?? '',
    produkt: attr(li, 'Produkt') || attr(li, '_Quellprodukt'),
    betrag: Number(li.priceAfterAllDiscountsBeforeTaxesSet?.shopMoney?.amount ?? li.originalUnitPriceSet?.shopMoney?.amount ?? 0),
  };
}

export function positionen(order) {
  const li = Array.isArray(order.lineItems) ? order.lineItems : order.lineItems?.nodes ?? [];
  return li.map(position);
}

/** Alle Kennzeichen einer Bestellung, die auf denselben Kunden zeigen. */
export function kundenSchluessel(order) {
  const schluessel = [];
  if (order.customer?.id) schluessel.push(`id:${order.customer.id}`);
  for (const roh of [order.email, order.customer?.email]) {
    const mail = String(roh ?? '').trim().toLowerCase();
    if (mail && !schluessel.includes(`mail:${mail}`)) schluessel.push(`mail:${mail}`);
  }
  return schluessel;
}

/** Fasst Kennungen und E-Mails zu einem Kunden zusammen (Union-Find). */
export function kundenZuordnung(orders) {
  const eltern = new Map();
  const wurzel = (k) => {
    let w = k;
    while (eltern.get(w) !== w) w = eltern.get(w);
    eltern.set(k, w);
    return w;
  };
  for (const o of orders) {
    const [erster, ...rest] = kundenSchluessel(o);
    if (!erster) continue;
    for (const k of [erster, ...rest]) if (!eltern.has(k)) eltern.set(k, k);
    for (const k of rest) eltern.set(wurzel(k), wurzel(erster));
  }
  return (o) => {
    const [erster] = kundenSchluessel(o);
    return erster ? wurzel(erster) : null;
  };
}

export function istWarenPosition(p) {
  if (istMusterPosition(p)) return false;
  if (String(p.produktTyp ?? '').toLowerCase() === 'service') return false;
  return p.betrag > 0;
}

/**
 * @param {object[]} orders  Admin-API-Bestellungen (operations/sync/orders.mjs)
 * @param {object}   o
 * @param {number}   o.tage       Musterbestellungen der letzten N Tage (Standard 90)
 * @param {number}   o.nachTagen  Kauffenster nach dem Muster (Standard 30)
 * @param {number}   o.jetzt      Zeitpunkt in ms (Standard Date.now())
 * @param {object}   [o.statusAlle] Positionsstatus (auftragsstatus.json); ohne nur Shopify-Versand
 */
export function musterKauf(orders = [], { tage = 90, nachTagen = 30, jetzt = Date.now(), statusAlle = null } = {}) {
  const von = jetzt - tage * TAG_MS;
  const gueltig = orders.filter((o) => !o.cancelledAt && !istTestbestellung(o));
  const kundeVon = kundenZuordnung(gueltig);
  const muster = new Map(); // Kunde -> erste Musterbestellung im Zeitraum
  const waren = new Map(); // Kunde -> Warenbestellungen
  let ohneKunde = 0;
  for (const o of gueltig) {
    const zeit = Date.parse(o.createdAt);
    const pos = positionen(o);
    const kunde = kundeVon(o);
    const istMuster = istNurMusterBestellung(pos);
    const ware = pos.filter(istWarenPosition);
    if (!kunde) { if (istMuster && zeit >= von) ohneKunde += 1; continue; }
    if (istMuster && zeit >= von && zeit <= jetzt) {
      const bisher = muster.get(kunde);
      if (!bisher || zeit < bisher.zeit) {
        const text = pos.map((p) => `${p.titel} ${p.produkt}`).join(' ');
        muster.set(kunde, { zeit, gruppe: warengruppe(text), name: o.name, stufe: versandStufe(o.createdAt, versandAm(o, statusAlle)), monat: berlinTag(o.createdAt).slice(0, 7) });
      }
    }
    if (ware.length) {
      if (!waren.has(kunde)) waren.set(kunde, []);
      waren.get(kunde).push({ zeit, gruppen: [...new Set(ware.map((p) => p.produktTyp || 'ohne Produktart'))], betrag: ware.reduce((s, p) => s + p.betrag, 0) });
    }
  }

  const gruppen = {};
  const leer = () => ({ musterkunden: 0, reif: 0, kaufReif: 0, fensterOffen: 0, kaufOffen: 0, tageBisKauf: [], tageBisKaufOffen: [], gekauft: {} });
  const summe = leer();
  const versand = Object.fromEntries(VERSAND_STUFEN.map((s) => [s, leer()]));
  const monate = {};
  for (const [kunde, m] of muster) {
    const g = (gruppen[m.gruppe] ??= leer());
    const mo = (monate[m.monat] ??= leer());
    const kauf = (waren.get(kunde) ?? [])
      .filter((w) => w.zeit > m.zeit && w.zeit <= m.zeit + nachTagen * TAG_MS)
      .sort((a, b) => a.zeit - b.zeit)[0];
    const reif = m.zeit + nachTagen * TAG_MS <= jetzt;
    for (const z of [g, summe, versand[m.stufe], mo]) {
      z.musterkunden += 1;
      if (reif) z.reif += 1; else z.fensterOffen += 1;
      if (kauf) {
        const tage = Math.round((kauf.zeit - m.zeit) / TAG_MS);
        if (reif) { z.kaufReif += 1; z.tageBisKauf.push(tage); } else { z.kaufOffen += 1; z.tageBisKaufOffen.push(tage); }
        for (const k of kauf.gruppen) z.gekauft[k] = (z.gekauft[k] ?? 0) + 1;
      }
    }
  }
  const fertig = (z) => ({
    ...z,
    quote: z.reif ? Math.round((z.kaufReif / z.reif) * 1000) / 10 : null,
    // nur abgeschlossene Fenster - sonst zieht ein frueher Kauf im offenen Fenster den Wert nach unten
    medianTage: median(z.tageBisKauf),
  });
  return {
    zeitraum: { von: new Date(von).toISOString(), bis: new Date(jetzt).toISOString(), tage, nachTagen },
    bestellungen: { geprueft: orders.length, gezaehlt: gueltig.length, musterOhneKunde: ohneKunde },
    gesamt: fertig(summe),
    gruppen: Object.fromEntries(Object.entries(gruppen).sort((a, b) => b[1].musterkunden - a[1].musterkunden).map(([k, v]) => [k, fertig(v)])),
    versandQuelle: statusAlle ? 'Positionsstatus + Shopify-Versand' : 'nur Shopify-Versand (ohne Positionsstatus)',
    versand: Object.fromEntries(Object.entries(versand).map(([k, v]) => [k, fertig(v)])),
    monate: Object.fromEntries(Object.keys(monate).sort().map((k) => [k, fertig(monate[k])])),
  };
}

function median(liste) {
  if (!liste.length) return null;
  const s = [...liste].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
