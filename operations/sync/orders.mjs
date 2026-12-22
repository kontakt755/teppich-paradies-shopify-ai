/**
 * Bestellungen aus der Admin API lesen und Auftragszustand zurueckschreiben.
 *
 * Einziger Client ist workflow/graphql-proxy.mjs (D6). Ohne
 * SHOPIFY_ADMIN_TOKEN laeuft der Proxy im Sammelmodus: execute() liefert
 * null, die Query landet nur im requestLog - dann gibt es hier keine
 * Bestellungen, aber auch keinen Fehler.
 */

import { GraphQLProxy } from '../../workflow/graphql-proxy.mjs';
import { istFestpreisZeile, festpreisSku, alsQuellzeile } from '../lib/festpreis-zeile.mjs';

export { GraphQLProxy };

export const SEITENGROESSE = 50;

// Felder einer Variante: fuer die Bestellposition und fuer die Quellvariante einer Festpreis-Zeile dieselben.
export const VARIANTE_FELDER = `
            id sku title
            image { url altText }
            metafields(namespace: "einkauf", first: 20) { nodes { namespace key type value } }
            lieferant: metafields(namespace: "lieferant", first: 10) { nodes { namespace key type value } }
            custom: metafields(namespace: "custom", first: 20) { nodes { namespace key type value } }
            product {
              id handle title productType
              featuredMedia { preview { image { url altText } } }
              metafields(namespace: "custom", first: 20) { nodes { namespace key type value } }
              grosshandel: metafields(namespace: "grosshandel", first: 5) { nodes { namespace key type value } }
              # Formzuschlag je Form (Teppich nach Mass): erwarteten Zuschlag selbst rechnen (resolve.mjs).
              formzuschlag: metafield(namespace: "service", key: "formzuschlag") { namespace key type value updatedAt }
              # Teppich nach Mass: Teppichboden, aus dem zugeschnitten wird (Rollenbreiten, ergaenzeBasisRollen).
              einfassBasis: metafield(namespace: "service", key: "einfass_basis") { namespace key type value }
              # Flor-Verlauf im gemeinsamen Zuschnitt (kettelpuffer.mjs florVerlaufErhalten): gezielt, weil die Sammelabfrage
              # oben nach 20 Feldern abbricht und Velours/Hochflor sonst gedreht wuerde.
              florKonstruktion: metafield(namespace: "custom", key: "konstruktion") { namespace key type value }
              florKlasse: metafield(namespace: "custom", key: "florklasse") { namespace key type value }
            }
`;

// Erste Seite und Nachladeabfrage muessen dieselben Positionsdaten liefern.
const LINE_ITEM_FELDER = `
          id sku title variantTitle quantity currentQuantity unfulfilledQuantity
          originalUnitPriceSet { shopMoney { amount currencyCode } }
          # Gesamtwert nach allen Rabatten, ohne entfernte/erstattete Mengen und ohne Steuern.
          # discountedTotalSet laesst Bestellrabatte aus und waere kein Kaufnachweis.
          priceAfterAllDiscountsBeforeTaxesSet { shopMoney { amount currencyCode } }
          customAttributes { key value }
          # Bundle-Komponente (z. B. Rollenware unter "Zuschnitt von der Rolle"):
          # die Zeile ist ein Bestandsabgang, kein eigener Zuschnitt.
          lineItemGroup { id productId title quantity customAttributes { key value } }
          image { url altText }
          variant {
${VARIANTE_FELDER}          }`;

export const ORDERS_QUERY = `
query OpsOrders($first: Int!, $after: String, $query: String) {
  orders(first: $first, after: $after, query: $query, sortKey: UPDATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt updatedAt cancelledAt closedAt note tags test
      displayFinancialStatus displayFulfillmentStatus
      email phone
      sourceName
      customer { id displayName email phone numberOfOrders }
      totalPriceSet { shopMoney { amount currencyCode } }
      subtotalPriceSet { shopMoney { amount currencyCode } }
      totalShippingPriceSet { shopMoney { amount currencyCode } }
      totalTaxSet { shopMoney { amount currencyCode } }
      # Stand nach Bestellaenderungen und Erstattungen. total* bleibt der Wert bei Bestellung:
      # eine nachtraeglich getauschte Position stand sonst doppelt im Umsatz (#1056).
      currentTotalPriceSet { shopMoney { amount currencyCode } }
      currentSubtotalPriceSet { shopMoney { amount currencyCode } }
      currentShippingPriceSet { shopMoney { amount currencyCode } }
      currentTotalTaxSet { shopMoney { amount currencyCode } }
      shippingLine { title code source }
      paymentGatewayNames
      customAttributes { key value }
      shippingAddress { name company address1 address2 zip city country countryCodeV2 phone }
      billingAddress { name company address1 address2 zip city country countryCodeV2 phone }
      fulfillments(first: 10) {
        status displayStatus createdAt updatedAt inTransitAt deliveredAt estimatedDeliveryAt
        trackingInfo { number url company }
      }
      refunds(first: 10) {
        id createdAt note
        totalRefundedSet { shopMoney { amount currencyCode } }
      }
      metafields(namespace: "ops", first: 20) { nodes { namespace key type value } }
      lineItems(first: 50) {
        pageInfo { hasNextPage endCursor }
        nodes {
          ${LINE_ITEM_FELDER}
        }
      }
    }
  }
}`;

export const ORDER_LINE_ITEMS_QUERY = `
query OpsOrderLineItems($id: ID!, $first: Int!, $after: String) {
  order(id: $id) {
    id updatedAt
    lineItems(first: $first, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { ${LINE_ITEM_FELDER} }
    }
  }
}`;

/**
 * Bestellbearbeitungen (Vereinbarungen) fuer wenige Bestellungen auf einmal. Eigene Abfrage statt Feld in
 * ORDERS_QUERY: dort halbierte schon ein kleiner Zusatz die Seitengroesse und verdoppelte die Abrufe (06.11.).
 */
export const ORDER_AGREEMENTS_QUERY = `
query OpsOrderAgreements($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Order {
      id
      agreements(first: 5) {
        pageInfo { hasNextPage }
        nodes {
          happenedAt reason
          sales(first: 20) { pageInfo { hasNextPage } nodes { actionType ... on ProductSale { lineItem { id } } } }
        }
      }
    }
  }
}`;

/** So viele Bestellungen je Abruf: 5 Vereinbarungen x 20 Verkaeufe bleiben so unter dem Kostenlimit. */
export const AGREEMENTS_JE_ABRUF = 8;

/**
 * Nur Bestellungen, bei denen eine Nachbestellung die Arbeit noch betrifft: nicht storniert, nicht
 * vollstaendig versendet und nach dem Kauf noch einmal geaendert (eine Bearbeitung setzt updatedAt).
 */
export function brauchtAgreements(order) {
  if (!order?.id || order.cancelledAt) return false;
  if (['FULFILLED', 'RESTOCKED'].includes(order.displayFulfillmentStatus)) return false;
  const erstellt = Date.parse(order.createdAt), geaendert = Date.parse(order.updatedAt);
  return Number.isFinite(erstellt) && Number.isFinite(geaendert) && geaendert - erstellt > 60_000;
}

/**
 * Haengt `agreements` an die betroffenen Bestellungen (fuer bestelluebersicht.mjs nachbestellungen()).
 * Scheitert der Abruf, bleibt die Bestellung ohne - dann fehlt nur der Hinweis "Nachbestellung", der
 * Abgleich der Bestellungen laeuft weiter.
 * @returns {Promise<{abgefragt:number, fehler:string|null}>}
 */
export async function ergaenzeAgreements(proxy, orders, { warten } = {}) {
  const ziel = orders.filter(brauchtAgreements);
  let abgefragt = 0;
  try {
    for (let i = 0; i < ziel.length; i += AGREEMENTS_JE_ABRUF) {
      if (i > 0) await wartenBeiThrottle(proxy, warten ? { warten } : undefined);
      const teil = ziel.slice(i, i + AGREEMENTS_JE_ABRUF);
      const daten = await proxy.execute(ORDER_AGREEMENTS_QUERY, { ids: teil.map(o => o.id) });
      if (daten === null) return { abgefragt, fehler: null }; // Sammelmodus ohne Zugang
      const jeId = new Map((daten?.nodes ?? []).filter(n => n?.id).map(n => [n.id, n.agreements]));
      for (const o of teil) if (jeId.get(o.id)) { o.agreements = jeId.get(o.id); abgefragt += 1; }
    }
    return { abgefragt, fehler: null };
  } catch (e) {
    return { abgefragt, fehler: String(e?.message || e) };
  }
}

/**
 * Herkunft von Webbestellungen (customerJourneySummary). Eigene Abfrage statt Feld in ORDERS_QUERY: fehlt der Zugriff
 * oder kennt die API das Feld nicht, darf der Bestellexport nicht ausfallen. Abgefragt wird nur, was gespeichert
 * werden darf - keine Landing-/Referrer-Adressen, keine Klick-IDs, keine Suchbegriffe.
 */
export const ORDER_HERKUNFT_QUERY = `
query OpsOrderHerkunft($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Order {
      id
      customerJourneySummary {
        ready
        firstVisit { source utmParameters { medium campaign } }
        lastVisit { source utmParameters { medium campaign } }
      }
    }
  }
}`;

export const HERKUNFT_JE_ABRUF = 25;

const HERKUNFT_KANAELE = new Map(Object.entries({
  direct: ['direct'],
  google: ['google', 'google.com', 'google.de'],
  bing: ['bing', 'bing.com'],
  duckduckgo: ['duckduckgo', 'duckduckgo.com'],
  ecosia: ['ecosia', 'ecosia.org'],
  facebook: ['facebook', 'facebook.com', 'm.facebook.com', 'l.facebook.com', 'fb'],
  instagram: ['instagram', 'instagram.com', 'l.instagram.com', 'ig'],
  pinterest: ['pinterest', 'pinterest.com', 'pinterest.de'],
  tiktok: ['tiktok', 'tiktok.com'],
  youtube: ['youtube', 'youtube.com'],
  chatgpt: ['chatgpt', 'chatgpt.com'],
  newsletter: ['newsletter', 'email', 'e-mail'],
}).flatMap(([kanal, werte]) => werte.map(w => [w, kanal])));

const HERKUNFT_MEDIEN = new Set(['cpc', 'organic', 'email', 'social', 'paid_social', 'referral', 'display', 'offline', 'product_sync']);

/** Freitext von Shopify -> Kanal aus fester Liste. Der Rohwert verlaesst diese Funktion nie. */
function herkunftKanal(wert) {
  if (typeof wert !== 'string' || !wert.trim()) return null;
  let text = wert.trim().toLowerCase();
  if (/^https?:\/\//.test(text)) {
    try { text = new URL(text).hostname; } catch { return 'sonstige'; }
  }
  return HERKUNFT_KANAELE.get(text.replace(/^www\./, '')) ?? 'sonstige';
}

function herkunftBesuch(besuch) {
  if (!besuch) return null;
  const medium = String(besuch.utmParameters?.medium ?? '').trim().toLowerCase();
  const kampagne = String(besuch.utmParameters?.campaign ?? '').trim();
  return {
    quelle: herkunftKanal(besuch.source),
    medium: !medium ? null : HERKUNFT_MEDIEN.has(medium) ? medium : 'sonstige',
    // 6-15 Stellen: Kampagnen-IDs passen, lange Klick- oder Anzeigenkennungen nicht.
    kampagneId: /^\d{6,15}$/.test(kampagne) ? kampagne : null,
  };
}

/**
 * Baut das gespeicherte Feld `herkunft`; nur erlaubte Werte, nichts wird durchgereicht.
 * status: `fehlt` = Shopify kennt keinen Besuchsverlauf, `nicht_bereit` = Shopify rechnet noch,
 * `bereit` = fertig (ein Besuch kann trotzdem null sein), `nicht_abgefragt` = keine verwertbare Antwort.
 */
export function normalisiereHerkunft(summary) {
  if (summary === null) return { status: 'fehlt' };
  if (summary?.ready === false) return { status: 'nicht_bereit' };
  if (summary?.ready !== true) return { status: 'nicht_abgefragt' };
  return { status: 'bereit', ersterBesuch: herkunftBesuch(summary.firstVisit), letzterBesuch: herkunftBesuch(summary.lastVisit) };
}

/**
 * Haengt `herkunft` an Webbestellungen (sourceName `web`); andere Bestellungen bekommen kein Feld. Wirft nie:
 * bei fehlendem Zugriff, Schemafehler oder Sammelmodus bleibt der Rest auf `nicht_abgefragt`.
 * @returns {Promise<{abgefragt:number, fehler:string|null}>}
 */
export async function ergaenzeHerkunft(proxy, orders, { warten } = {}) {
  const ziel = orders.filter(o => o?.id && o.sourceName === 'web');
  for (const o of ziel) o.herkunft = { status: 'nicht_abgefragt' };
  let abgefragt = 0;
  try {
    for (let i = 0; i < ziel.length; i += HERKUNFT_JE_ABRUF) {
      await wartenBeiThrottle(proxy, warten ? { warten } : undefined);
      const teil = ziel.slice(i, i + HERKUNFT_JE_ABRUF);
      const daten = await proxy.execute(ORDER_HERKUNFT_QUERY, { ids: teil.map(o => o.id) });
      if (daten === null) break; // Sammelmodus ohne Zugang
      const jeId = new Map((daten?.nodes ?? []).filter(n => n?.id).map(n => [n.id, n.customerJourneySummary]));
      for (const o of teil) {
        o.herkunft = normalisiereHerkunft(jeId.get(o.id));
        if (o.herkunft.status !== 'nicht_abgefragt') abgefragt += 1;
      }
    }
    return { abgefragt, fehler: null };
  } catch (e) {
    return { abgefragt, fehler: String(e?.message || e) };
  }
}

/**
 * Rollenbreiten des Teppichbodens hinter einem Teppich nach Mass (service.einfass_basis). Die Variante des
 * Kettelteppichs ist nur mit EINER Rolle verknuepft (meist 400 cm); gibt es die Farbe auch in 500 cm, muss die
 * Bestellung den passenden Artikel nehmen (Amara #1284, 440 × 440 cm). Ein Produkt je Abruf: 100 Varianten mit
 * sechs Einzelfeldern bleiben unter dem Kostenlimit.
 */
export const BASIS_ROLLEN_QUERY = `
query OpsBasisRollen($id: ID!, $after: String) {
  product(id: $id) {
    id
    variants(first: 100, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        selectedOptions { name value }
        rb: metafield(namespace: "custom", key: "rollenbreite") { value }
        artikelnummer: metafield(namespace: "einkauf", key: "artikelnummer") { value }
        farbnummer: metafield(namespace: "einkauf", key: "farbnummer") { value }
        lieferant_url: metafield(namespace: "einkauf", key: "lieferant_url") { value }
        lieferant_produktname: metafield(namespace: "einkauf", key: "lieferant_produktname") { value }
        procurement_id: metafield(namespace: "einkauf", key: "procurement_id") { value }
      }
    }
  }
}`;

const farbeDer = (v) => (v?.selectedOptions ?? []).find(o => o?.name === 'Farbe')?.value ?? null;

/**
 * Haengt an jede Position eines Teppichs nach Mass die Rollen ihrer Farbe: `variant.product.basisRollen`
 * = [{ rolleCm, einkauf: {artikelnummer, …} }]. Welche passt, entscheidet resolve.mjs. Scheitert der Abruf,
 * bleibt es bei der verknuepften Rolle - wie bisher.
 * @returns {Promise<{abgefragt:number, fehler:string|null}>}
 */
export async function ergaenzeBasisRollen(proxy, orders, { warten } = {}) {
  const jeBasis = new Map();
  for (const o of orders) for (const li of o.lineItems?.nodes ?? []) {
    const p = li?.variant?.product;
    const id = (p?.metafields ?? []).find(m => m?.namespace === 'service' && m?.key === 'einfass_basis')?.value;
    if (typeof id !== 'string' || !id.startsWith('gid://shopify/Product/')) continue;
    if (!jeBasis.has(id)) jeBasis.set(id, []);
    jeBasis.get(id).push(li);
  }
  let abgefragt = 0;
  try {
    for (const [id, positionen] of jeBasis) {
      // Alle Seiten: die passende breite Rolle kann hinter den ersten 100 Varianten liegen.
      const varianten = [];
      let after = null;
      let vollstaendig = false;
      for (let seite = 0; seite < 25; seite += 1) {
        if (abgefragt > 0) await wartenBeiThrottle(proxy, warten ? { warten } : undefined);
        const daten = await proxy.execute(BASIS_ROLLEN_QUERY, { id, after });
        if (daten === null) return { abgefragt, fehler: null }; // Sammelmodus ohne Zugang
        abgefragt += 1;
        const conn = daten?.product?.variants;
        varianten.push(...(conn?.nodes ?? []));
        if (!conn?.pageInfo?.hasNextPage) { vollstaendig = true; break; }
        if (!conn.pageInfo.endCursor) break;
        after = conn.pageInfo.endCursor;
      }
      // Unvollstaendig gelesen: keine Auswahl aus einem Teil der Rollen, es bleibt bei der verknuepften Rolle.
      if (!vollstaendig) continue;
      for (const li of positionen) {
        const farbe = li.variant.title ?? null;
        const rollen = varianten
          .filter(v => farbe && farbeDer(v) === farbe && Number(v.rb?.value) > 0)
          .map(v => ({
            rolleCm: Math.round(Number(v.rb.value) * 100),
            einkauf: Object.fromEntries(['artikelnummer', 'farbnummer', 'lieferant_url', 'lieferant_produktname', 'procurement_id']
              .map(k => [k, v[k]?.value ?? null]).filter(([, w]) => w)),
          }))
          .sort((a, b) => a.rolleCm - b.rolleCm);
        if (rollen.length) li.variant.product.basisRollen = rollen;
      }
    }
    return { abgefragt, fehler: null };
  } catch (e) {
    return { abgefragt, fehler: String(e?.message || e) };
  }
}

export const ORDER_STATE_QUERY = `
query OpsOrderState($id: ID!) {
  order(id: $id) {
    id tags
    metafields(namespace: "ops", first: 20) { nodes { namespace key type value } }
  }
}`;

export const METAFIELDS_SET = `
mutation OpsMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { namespace key value }
    userErrors { field message code }
  }
}`;

export const TAGS_ADD = `
mutation OpsTagsAdd($id: ID!, $tags: [String!]!) {
  tagsAdd(id: $id, tags: $tags) {
    node { id }
    userErrors { field message }
  }
}`;

export const FESTPREIS_QUELLEN_QUERY = `
query OpsFestpreisQuellen($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on ProductVariant {
${VARIANTE_FELDER}    }
  }
}`;

/**
 * Festpreis-Zeilen (Kettelteppich nach Mass als eine Zeile, operations/lib/festpreis-zeile.mjs) als Zeilen
 * ihres Quellprodukts darstellen: Einkaufsdaten, Rollen und Lieferant stehen nur dort. Muss vor
 * ergaenzeBasisRollen laufen. Ist die Quellvariante nicht lesbar, bleibt die Zeile mit Mass und Einfassung
 * stehen und traegt `festpreis.quelleFehlt` - der Einkauf sieht sie dann als ungeklaert, nie als erledigt.
 * @returns {Promise<{zeilen:number, fehler:string|null}>}
 */
export async function ergaenzeFestpreisQuellen(proxy, orders, { warten } = {}) {
  const offen = [];
  for (const o of orders) for (const li of o.lineItems?.nodes ?? []) if (istFestpreisZeile(li)) offen.push(li);
  if (!offen.length) return { zeilen: 0, fehler: null };
  const ids = [...new Set(offen.map(li => festpreisSku(li.sku ?? li.variant?.sku).quellvarianteId))];
  const quellen = new Map();
  let fehler = null;
  try {
    for (let i = 0; i < ids.length; i += 10) {
      if (i > 0) await wartenBeiThrottle(proxy, warten ? { warten } : undefined);
      const daten = await proxy.execute(FESTPREIS_QUELLEN_QUERY, { ids: ids.slice(i, i + 10) });
      if (daten === null) break; // Sammelmodus ohne Zugang
      for (const v of daten?.nodes ?? []) if (v?.id) quellen.set(v.id, normalisiereLineItem({ variant: v }).variant);
    }
  } catch (e) {
    fehler = String(e?.message ?? e);
  }
  for (const o of orders) {
    const nodes = o.lineItems?.nodes;
    if (!Array.isArray(nodes)) continue;
    nodes.forEach((li, i) => {
      if (istFestpreisZeile(li)) nodes[i] = alsQuellzeile(li, quellen.get(festpreisSku(li.sku ?? li.variant?.sku).quellvarianteId) ?? null);
    });
  }
  return { zeilen: offen.length, fehler };
}

/**
 * Fuehrt die Varianten-Metafeld-Aliasse (einkauf, lieferant, custom, grosshandel)
 * zu einer Liste zusammen, damit resolve.metafeldMap sie versteht.
 */
export function normalisiereLineItem(li) {
  if (!li?.variant) return li;
  const v = li.variant;
  // custom liegt auf BEIDEN Ebenen: rollenbreite und preis_pro_001_qm stehen bei
  // Flaechenware je Variante, farbcode ebenfalls. Fehlte der Namensraum hier,
  // blieb die Einkaufsmenge UNGEKLAERT, obwohl der Wert im Shop steht.
  const vNodes = [...(v.metafields?.nodes ?? []), ...(v.lieferant?.nodes ?? []), ...(v.custom?.nodes ?? [])];
  const p = v.product;
  const pNodes = p ? [...(p.metafields?.nodes ?? []), ...(p.grosshandel?.nodes ?? []), ...(p.formzuschlag ? [p.formzuschlag] : []), ...(p.einfassBasis ? [p.einfassBasis] : []), ...(p.florKonstruktion ? [p.florKonstruktion] : []), ...(p.florKlasse ? [p.florKlasse] : [])] : [];
  // Produktbild: Shopify liefert es unter featuredMedia.preview.image; die
  // Karte sucht es als featuredImage. Einmal hier umhaengen, nicht dort raten.
  const pBild = p?.featuredMedia?.preview?.image ?? null;
  return {
    ...li,
    variant: {
      id: v.id, sku: v.sku, title: v.title,
      image: v.image ?? null,
      metafields: vNodes,
      product: p ? { id: p.id, handle: p.handle, title: p.title, productType: p.productType, ...(p.tags ? { tags: p.tags } : {}), featuredImage: pBild, metafields: pNodes, ...(p.basisRollen ? { basisRollen: p.basisRollen } : {}) } : null,
    },
  };
}

/**
 * Wartet vor dem naechsten Seitenaufruf, wenn der zuletzt gemeldete
 * throttleStatus (extensions.cost.throttleStatus der Admin GraphQL API) wenig
 * Leaky-Bucket-Guthaben mehr uebrig laesst. Ohne Wartung wirft die naechste
 * Seite THROTTLED, und die Bestellliste bricht mittendrin ab.
 *
 * Sicherheitsabstand: die VERLANGTEN Kosten der letzten Abfrage (die naechste
 * Seite verlangt dasselbe), mindestens 10% von maximumAvailable. Shopify lehnt
 * ab, sobald das Guthaben unter den verlangten Kosten liegt, nicht erst bei
 * leerem Konto: eine Bestellseite verlangt 959 Punkte und kostet echt rund 80.
 * Mit 10% allein scheiterte ab etwa 31 Seiten jeder Lauf (w-419, 24.11.2026).
 * Bleibt currentlyAvailable darunter, wird bis dahin gewartet (Zeit =
 * fehlendes Guthaben / restoreRate Punkte pro Sekunde).
 */
export async function wartenBeiThrottle(proxy, { warten = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const letzte = proxy.requestLog?.at(-1);
  const status = letzte?.throttleStatus;
  if (!status || !(status.restoreRate > 0)) return 0;
  const { currentlyAvailable, restoreRate, maximumAvailable = 1000 } = status;
  const puffer = Math.max(maximumAvailable * 0.1, letzte.requestedCost ?? 0);
  if (currentlyAvailable >= puffer) return 0;
  const ms = Math.ceil(((puffer - currentlyAvailable) / restoreRate) * 1000);
  await warten(ms);
  return ms;
}

/** Keine unvollstaendige API-Antwort als leere, erfolgreich geladene Seite behandeln. */
function pruefeSeite(conn, fehlerPraefix) {
  if (!conn || !Array.isArray(conn.nodes) || typeof conn.pageInfo?.hasNextPage !== 'boolean') {
    throw new Error(`${fehlerPraefix}: unvollstaendige Antwort (nodes oder pageInfo fehlen)`);
  }
  if (conn.pageInfo.hasNextPage && (typeof conn.pageInfo.endCursor !== 'string' || !conn.pageInfo.endCursor.trim())) {
    throw new Error(`${fehlerPraefix}: hasNextPage ohne endCursor`);
  }
  if (conn.nodes.some(n => !n || typeof n.id !== 'string' || !n.id.trim()) || (conn.pageInfo.hasNextPage && !conn.nodes.length)) {
    throw new Error(`${fehlerPraefix}: unvollstaendige Antwort (ungueltige oder fehlende Eintraege)`);
  }
}

function naechsterCursor(conn, gesehen, fehlerPraefix) {
  if (!conn.pageInfo.hasNextPage) return null;
  const cursor = conn.pageInfo.endCursor;
  if (gesehen.has(cursor)) throw new Error(`${fehlerPraefix}: wiederholter endCursor`);
  gesehen.add(cursor);
  return cursor;
}

/** Shopify kann dieselbe Feldliste erst mit kleinerer Seitengroesse annehmen. */
async function seitenAbfrage(proxy, abfrage, variablen) {
  let first = variablen.first;
  for (;;) {
    try {
      return { data: await proxy.execute(abfrage, { ...variablen, first }), first };
    } catch (e) {
      if (first > 1 && /exceeds the single query max cost limit/i.test(String(e?.message))) {
        first = Math.max(1, Math.floor(first / 2));
        continue;
      }
      throw e;
    }
  }
}

/** Eine grosse Bestellung ist erst vollstaendig, wenn auch ihre letzte Position da ist. */
async function vollstaendigePositionen(proxy, order, { warten, fehlerPraefix }) {
  const praefix = `${fehlerPraefix} Bestellpositionen`;
  let conn = order.lineItems;
  const positionen = [];
  const ids = new Set();
  const cursor = new Set();
  let first = 50;
  for (;;) {
    pruefeSeite(conn, praefix);
    const after = naechsterCursor(conn, cursor, praefix);
    for (const li of conn.nodes) {
      if (ids.has(li.id)) throw new Error(`${praefix}: doppelte Positionskennung`);
      ids.add(li.id);
      positionen.push(normalisiereLineItem(li));
    }
    if (!after) return { nodes: positionen };
    await wartenBeiThrottle(proxy, warten ? { warten } : undefined);
    const r = await seitenAbfrage(proxy, ORDER_LINE_ITEMS_QUERY, { id: order.id, first, after });
    first = r.first;
    const nachgeladen = r.data?.order;
    // Aenderungen waehrend des Blaetterns koennen Mengen oder Cursor verschieben.
    // Dann bleibt der vorherige Export stehen, statt zwei Bestellstaende zu mischen.
    if (!nachgeladen || nachgeladen.id !== order.id || !order.updatedAt || nachgeladen.updatedAt !== order.updatedAt) {
      throw new Error(`${praefix}: Bestellung fehlt oder wurde waehrend des Abrufs geaendert`);
    }
    conn = nachgeladen.lineItems;
  }
}

/** Gemeinsame Blaetterlogik ueber Bestellungen und alle ihre Positionen. */
async function paginiereOrders(proxy, query, { first = SEITENGROESSE, warten, fehlerPraefix }) {
  const orders = [];
  const ids = new Set();
  const cursor = new Set();
  let after = null;
  let seiten = 0;
  for (;;) {
    const r = await seitenAbfrage(proxy, ORDERS_QUERY, { first, after, query });
    first = r.first;
    if (r.data === null && seiten === 0) return { orders: [], seiten, gesammelt: true };
    seiten += 1;
    const conn = r.data?.orders;
    pruefeSeite(conn, fehlerPraefix);
    const weiter = naechsterCursor(conn, cursor, fehlerPraefix);
    for (const o of conn.nodes) {
      if (ids.has(o.id)) throw new Error(`${fehlerPraefix}: doppelte Bestellkennung`);
      ids.add(o.id);
      orders.push({ ...o, lineItems: await vollstaendigePositionen(proxy, o, { warten, fehlerPraefix }) });
    }
    if (!weiter) break;
    after = weiter;
    await wartenBeiThrottle(proxy, warten ? { warten } : undefined);
  }
  const festpreis = await ergaenzeFestpreisQuellen(proxy, orders, { warten });
  const basisRollen = await ergaenzeBasisRollen(proxy, orders, { warten });
  return { orders, seiten, gesammelt: false, ...(basisRollen.fehler ? { basisRollen } : {}), ...(festpreis.fehler ? { festpreis } : {}) };
}

/**
 * Alle Bestellungen mit updated_at > sinceIso, paginiert (first 50, kein
 * festes Gesamtlimit - es wird geblaettert, bis hasNextPage false ist).
 *
 * @returns {Promise<{orders:Array, seiten:number, gesammelt:boolean}>}
 */
export async function fetchOrdersSince(proxy, sinceIso, { first = SEITENGROESSE, warten } = {}) {
  if (!proxy || typeof proxy.execute !== 'function') throw new Error('fetchOrdersSince: proxy fehlt');
  if (!sinceIso || Number.isNaN(new Date(sinceIso).getTime())) throw new Error('fetchOrdersSince: sinceIso ungueltig');
  const query = `updated_at:>'${new Date(sinceIso).toISOString()}'`;
  return paginiereOrders(proxy, query, { first, warten, fehlerPraefix: 'fetchOrdersSince' });
}

export const STANDARD_TAGE_FENSTER = 90;

/**
 * Baut die Abgrenzungs-Query fuer den Betrieb: alle Bestellungen, die
 * innerhalb von `tageFenster` Tagen ANGELEGT wurden (created_at, nicht
 * updated_at - eine 40 Tage alte, seither unveraenderte Bestellung soll nicht
 * aus dem Fenster fallen, nur weil sie lange nicht angefasst wurde), ODER
 * unabhaengig vom Alter noch nicht vollstaendig erfuellt sind
 * (fulfillment_status unfulfilled/partial) oder noch auf Zahlung warten. Eine vor Monaten aufgegebene,
 * nie ausgelieferte Bestellung darf im Control Center nicht verschwinden,
 * nur weil sie aelter als das Zeitfenster ist. Dasselbe gilt fuer bereits
 * versandte, aber noch nicht bezahlte Bestellungen - genau das war der Auftrag
 * des Inhabers: Vollstaendigkeit statt fester Obergrenze von 50 Bestellungen.
 */
export function baueRelevantQuery(tageFenster = STANDARD_TAGE_FENSTER, jetzt = () => Date.now()) {
  const cutoff = new Date(jetzt() - tageFenster * 24 * 60 * 60 * 1000).toISOString();
  return `(created_at:>='${cutoff}') OR (fulfillment_status:unfulfilled) OR (fulfillment_status:partial) OR (financial_status:pending) OR (financial_status:authorized) OR (financial_status:partially_paid)`;
}

/**
 * Bestellarchiv: Der Abruf holt nur das 90-Tage-Fenster plus Offenes. Damit abgeschlossene
 * Bestellungen danach nicht aus Suche und Kundenakte fallen (Inhaber 07.12.2026: "#1120 findet
 * nichts"), bleiben aus dem bisherigen Stand die Bestellungen stehen, die der neue Abruf gar nicht
 * mehr holen konnte - also vor dem Fenster angelegt. Fehlt eine Bestellung INNERHALB des Fensters,
 * ist sie in Shopify geloescht und faellt weg. Der frische Abruf gewinnt immer.
 *
 * @param {Array} neu   frisch abgerufene Bestellungen
 * @param {Array} alt   Bestellungen aus der bisherigen orders.json
 * @param {string} fensterAbIso  Beginn des Abruf-Fensters (ISO)
 * @returns {{orders:Array, archiviert:number}}
 */
export function mitArchiv(neu = [], alt = [], fensterAbIso) {
  const ids = new Set(neu.map(o => o?.id).filter(Boolean));
  const behalten = (alt || []).filter(o => o?.id && !ids.has(o.id) && String(o.createdAt ?? '') < String(fensterAbIso));
  const orders = [...neu, ...behalten];
  return { orders, archiviert: behalten.length };
}

/**
 * Alle fuer den Betrieb relevanten Bestellungen: die letzten `tageFenster`
 * Tage plus alle offenen/teil-erfuellten und noch nicht bezahlten unabhaengig vom Alter, vollstaendig
 * paginiert (kein festes Limit 50). Ersetzt die bisherige "letzte 50
 * Bestellungen, dann nach updatedAt kuerzen"-Regel aus aktualisieren.mjs, die
 * eine um 15 Uhr eingegangene Bestellung bei genug Nebenaktivitaet erst am
 * naechsten automatischen Lauf zeigte.
 *
 * @returns {Promise<{orders:Array, seiten:number, gesammelt:boolean, query:string}>}
 */
export async function fetchOrdersRelevant(proxy, { tageFenster = STANDARD_TAGE_FENSTER, first = SEITENGROESSE, warten, jetzt } = {}) {
  if (!proxy || typeof proxy.execute !== 'function') throw new Error('fetchOrdersRelevant: proxy fehlt');
  if (!(tageFenster > 0)) throw new Error('fetchOrdersRelevant: tageFenster muss > 0 sein');
  const query = baueRelevantQuery(tageFenster, jetzt);
  const r = await paginiereOrders(proxy, query, { first, warten, fehlerPraefix: 'fetchOrdersRelevant' });
  // Nachbestellungen fuer die Packstation; ein Fehler hier haelt den Abgleich nicht auf.
  const agreements = r.gesammelt ? { abgefragt: 0, fehler: null } : await ergaenzeAgreements(proxy, r.orders, { warten });
  // Herkunft ist Beiwerk fuer Auswertungen; auch sie haelt den Abgleich nie auf.
  const herkunft = r.gesammelt ? { abgefragt: 0, fehler: null } : await ergaenzeHerkunft(proxy, r.orders, { warten });
  return { ...r, query, agreements, herkunft };
}

function alsMetafeld(orderId, key, wert) {
  const json = typeof wert === 'object' && wert !== null;
  return {
    ownerId: orderId,
    namespace: 'ops',
    key,
    type: json ? 'json' : 'single_line_text_field',
    value: json ? JSON.stringify(wert) : String(wert),
  };
}

function normJson(text) {
  try { return JSON.stringify(JSON.parse(text)); } catch { return text; }
}

/**
 * Schreibt ops.* Metafelder und Tags, liest danach gegen.
 * `userErrors: []` ist kein Beleg - Beleg ist der zurueckgelesene Wert.
 *
 * @param {object} ops  {status, freigabe_von, beratung, gruppen, problem, ...}, optional `tags:[...]`
 * @returns {Promise<{ok:boolean, gesammelt:boolean, abweichungen:string[], userErrors:Array}>}
 */
export async function writeOrderState(proxy, orderId, ops = {}) {
  if (!proxy || typeof proxy.execute !== 'function') throw new Error('writeOrderState: proxy fehlt');
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(String(orderId))) throw new Error(`writeOrderState: orderId ungueltig: ${orderId}`);
  const { tags = [], ...felder } = ops;
  const metafields = Object.entries(felder)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => alsMetafeld(orderId, k, v));
  if (!metafields.length && !tags.length) throw new Error('writeOrderState: nichts zu schreiben');

  const userErrors = [];
  if (metafields.length) {
    const r = await proxy.execute(METAFIELDS_SET, { metafields });
    if (r === null) return { ok: false, gesammelt: true, abweichungen: [], userErrors };
    userErrors.push(...(r.metafieldsSet?.userErrors ?? []));
  }
  if (tags.length) {
    const r = await proxy.execute(TAGS_ADD, { id: orderId, tags });
    if (r === null) return { ok: false, gesammelt: true, abweichungen: [], userErrors };
    userErrors.push(...(r.tagsAdd?.userErrors ?? []));
  }

  // Gegenlesen.
  const check = await proxy.execute(ORDER_STATE_QUERY, { id: orderId });
  const abweichungen = [];
  const istMf = {};
  for (const n of check?.order?.metafields?.nodes ?? []) istMf[n.key] = n.value;
  for (const mf of metafields) {
    const ist = istMf[mf.key];
    if (ist === undefined) abweichungen.push(`ops.${mf.key}: nicht gefunden`);
    else if (mf.type === 'json' ? normJson(ist) !== normJson(mf.value) : ist !== mf.value) abweichungen.push(`ops.${mf.key}: erwartet ${mf.value}, ist ${ist}`);
  }
  const istTags = new Set(check?.order?.tags ?? []);
  for (const t of tags) if (!istTags.has(t)) abweichungen.push(`Tag fehlt: ${t}`);

  return { ok: userErrors.length === 0 && abweichungen.length === 0, gesammelt: false, abweichungen, userErrors };
}
