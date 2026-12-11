// Festpreis-Zeile fuer Teppich nach Mass (Konzept: docs/weiterentwicklung/kasse-festpreis-zeile.md).
// Rechnet den Preis einer Konfiguration aus Shopify-Daten nach und legt dafuer
// eine Variante mit genau diesem Preis an (Menge 1 in Warenkorb und Kasse).
//
// Festpreis-Produkte sind UNLISTED (kaufbar, aber nicht in Suche und Kollektionen - wie der Kettelservice).
// Stufe 1: nur Art "ketteln", Form Rechteck, ohne gemeinsamen Rollenbestand.
// Alles andere antwortet { ok: false, grund } - das Theme legt dann die
// bisherigen Zeilen an (Rueckfall). Zahlen aus dem Browser werden nie
// uebernommen, nur Produkt, Farbe und Masse.
//
// Rechenkern ist dieselbe Datei wie im Shop (assets/tp-masstepich-rechnung.js).
import '../../../assets/tp-masstepich-rechnung.js';

const M = globalThis.TPMass;
export const KETTEL_HANDLE = 'kettelservice';
export const TAG = 'tp-festpreis';

const cent = (betrag) => Math.round(Number(betrag) * 100);
const euro = (c) => (c / 100).toFixed(2);
const nein = (grund) => ({ ok: false, grund });
const mf = (knoten, key) => knoten?.metafields?.nodes?.find((m) => `${m.namespace}.${m.key}` === key)?.value ?? null;

export const DATEN = `query Daten($handle: String!, $kettel: String!) {
  quelle: productByIdentifier(identifier: { handle: $handle }) {
    id title handle status tags
    metafields(first: 40) { nodes { namespace key value } }
    collections(first: 50) { nodes { id } }
    variants(first: 100) { nodes { id title price compareAtPrice availableForSale image { url }
      metafield(namespace: "service", key: "einfassen") { value } } }
    featuredMedia { preview { image { url } } }
    basis: metafield(namespace: "service", key: "einfass_basis") { reference { ... on Product { variants(first: 250) {
      pageInfo { hasNextPage }
      nodes { availableForSale selectedOptions { value } rb: metafield(namespace: "custom", key: "rollenbreite") { value } } } } } }
  }
  kettel: productByIdentifier(identifier: { handle: $kettel }) { variants(first: 1) { nodes { price availableForSale } } }
  aktionen: metaobjects(type: "tp_aktion", first: 50) { nodes { fields { key value } } }
}`;

/** Laufende Aktion wie snippets/tp-aktion-laufend: hoechster Prozentsatz gewinnt. */
export function aktion(aktionen, kollektionIds, heute) {
  let best = null;
  for (const a of aktionen ?? []) {
    const f = Object.fromEntries(a.fields.map((x) => [x.key, x.value]));
    const von = (f.start || '').slice(0, 10);
    const bis = (f.ende || '').slice(0, 10);
    if (f.aktiv !== 'true' || !von || !bis || heute < von || heute > bis) continue;
    if (!f.kollektion || !kollektionIds.includes(f.kollektion)) continue;
    const prozent = Number(f.prozent) || 0;
    if (prozent <= (best?.prozent ?? 0)) continue;
    const promille = Number(f.abrechnung_promille) > 0 ? Number(f.abrechnung_promille) : prozent * 10;
    best = { prozent, promille, service: f.service_rabattiert === 'true' };
  }
  return best;
}

/**
 * Abrechnungssatz fuer die Servicezeilen wie snippets/tp-aktion-service: Der Rabatt
 * trifft den Kettelservice ueber eine eigene interne Kollektion - unabhaengig davon,
 * ob der Teppich selbst in der Aktion liegt. Hoechster Satz gewinnt.
 */
export function servicePromille(aktionen, heute) {
  let best = 0;
  for (const a of aktionen ?? []) {
    const f = Object.fromEntries(a.fields.map((x) => [x.key, x.value]));
    const von = (f.start || '').slice(0, 10);
    const bis = (f.ende || '').slice(0, 10);
    if (f.aktiv !== 'true' || f.service_rabattiert !== 'true' || !von || !bis || heute < von || heute > bis || !f.kollektion) continue;
    const prozent = Number(f.prozent) || 0;
    if (prozent <= 0) continue;
    const p = Number(f.abrechnung_promille) > 0 ? Number(f.abrechnung_promille) : prozent * 10;
    if (p < 1000 && p > best) best = p;
  }
  return best;
}

/**
 * Groesste bestellbare Breite einer Farbe in cm - dieselbe Regel wie snippets/tp-teppich-max-breite
 * (live): groesste Rollenbreite der verfuegbaren Rollen dieser Farbe am Teppichboden, ohne verfuegbare
 * Rolle die groesste der Farbe, ohne Rollen der Farbe service.max_breite_cm. 0 = nicht bestimmbar
 * (auch wenn die Rollen nicht vollstaendig gelesen wurden) - dann gibt es keinen Festpreis.
 */
export function maxBreiteCm(q, farbe) {
  const v = q.basis?.reference?.variants;
  if (v?.pageInfo?.hasNextPage) return 0;
  const rollen = (v?.nodes ?? []).filter((x) => x.selectedOptions?.[0]?.value === farbe)
    .map((x) => ({ da: x.availableForSale, cm: Math.round(Number(x.rb?.value) * 100) || 0 }));
  const groesste = (liste) => liste.reduce((m, x) => Math.max(m, x.cm), 0);
  return groesste(rollen.filter((x) => x.da)) || groesste(rollen) || Number(mf(q, 'service.max_breite_cm')) || 0;
}

/**
 * Reine Rechnung. daten = Ergebnis der Abfrage DATEN.
 * @returns {{ok: true, ...}|{ok: false, grund: string}}
 */
export function berechne(daten, anfrage, heute) {
  const q = daten?.quelle;
  if (!q || q.status !== 'ACTIVE') return nein('produkt-unbekannt');
  if (q.tags.includes(TAG)) return nein('produkt-unbekannt');
  if (mf(q, 'custom.preis_pro_001_qm') !== 'true') return nein('kein-massprodukt');
  const art = (mf(q, 'service.einfassung') || '').trim().toLowerCase();
  if (art !== 'ketteln') return nein('art-nicht-unterstuetzt');
  if (anfrage.form !== 'rechteck') return nein('form-nicht-unterstuetzt');
  if (mf(q, 'custom.zuschnitt_von_rolle')) return nein('rollenbestand-nicht-unterstuetzt');

  const v = q.variants.nodes.find((x) => x.id === `gid://shopify/ProductVariant/${anfrage.variante}`);
  if (!v || !v.availableForSale || v.metafield?.value !== 'Verfügbar') return nein('variante-unbekannt');
  const preisCent = cent(v.price);
  if (!(preisCent > 0)) return nein('variante-unbekannt');

  const w = Number(anfrage.w);
  const l = Number(anfrage.l);
  if (!Number.isInteger(w) || !Number.isInteger(l)) return nein('masse-ungueltig');
  const minCm = Math.max(10, Number(mf(q, 'service.min_seite_cm')) || 50);
  const maxL = Number(mf(q, 'service.max_laenge_cm')) || 0;
  // Breitengrenze dieser Farbe wie im Rechner (Codex-Review #2983, Runde 2).
  const maxW = maxBreiteCm(q, v.title);
  if (!(maxL > 0) || !(maxW > 0) || M.pruefeMasse({ form: 'rechteck', w, l, minW: minCm, minL: minCm, maxW, maxL }).length) return nein('masse-ungueltig');

  const kanteInklusive = (mf(q, 'service.kante_inklusive') || '').trim().toLowerCase() === 'true';
  let kettelCent = 0;
  if (M.kettelSeparat(art, kanteInklusive)) {
    const k = daten.kettel?.variants?.nodes?.[0];
    kettelCent = k?.availableForSale ? cent(k.price) : 0;
    if (!(kettelCent > 0)) return nein('kettelservice-fehlt');
  }
  const formzuschlag = mf(q, 'service.formzuschlag');
  const mindest = mf(q, 'service.mindestpreis');
  let mindestCent = 0;
  if (mindest) {
    let m = mindest;
    try { const j = JSON.parse(mindest); m = j?.amount ?? j; } catch { /* reine Zahl */ }
    mindestCent = cent(m) || 0;
  }
  const r = M.rechnung({ form: 'rechteck', w, l, preisCent, mindestCent, kettelCent, pauschaleCent: 0, formzuschlag: formzuschlag ? JSON.parse(formzuschlag) : null });
  if (r.gesperrt) return nein('form-gesperrt');

  // Aktion wie im Konfigurator: Material nur ohne eigenen Streichpreis der Farbe.
  const a = aktion(daten.aktionen?.nodes, q.collections.nodes.map((c) => c.id), heute);
  const eigenerStreich = cent(v.compareAtPrice || 0) > preisCent;
  const sp = Math.max(servicePromille(daten.aktionen?.nodes, heute), a?.service ? a.promille : 0);
  const abzug = (a && !eigenerStreich ? M.aktionAbzugCent({ menge: r.menge, preisCent, promille: a.promille, service: false }) : 0)
    + (sp > 0 ? M.aktionAbzugCent({ menge: 0, preisCent: 0, kanteEinheiten: r.kanteEinheiten, kettelCent, pauschaleCent: 0, promille: sp, service: true }) : 0);
  const preis = r.summeCent - abzug;
  if (!(preis > 0)) return nein('preis-ungueltig');

  const farbe = v.title === 'Default Title' ? '' : v.title;
  const masse = `${w} × ${l} cm`;
  return {
    ok: true,
    quelle: { id: q.id, handle: q.handle, title: q.title, bild: v.image?.url || q.featuredMedia?.preview?.image?.url || null },
    schluessel: `FP-${anfrage.variante}-R-${w}x${l}-K`,
    ausfuehrung: [farbe, `${masse}, gekettelt`].filter(Boolean).join(' · '),
    masse,
    preisCent: preis,
    vergleichCent: abzug > 0 ? r.summeCent : 0,
    lieferzeit: (mf(q, 'service.lieferzeit') || '').trim(),
    teile: { menge: r.menge, kanteEinheiten: r.kanteEinheiten, materialCent: r.materialCent, kettelCent: r.kettelCent, abzugCent: abzug }
  };
}

const FP_HANDLE = (handle) => `fp-${handle}`.slice(0, 255);

/**
 * Legt die Festpreis-Variante an oder findet sie wieder.
 * @param {(query: string, variables?: object) => Promise<object>} admin - Admin-GraphQL, gibt `data` zurueck
 * @param {{produkt: string, variante: string|number, form: string, w: number, l: number}} anfrage
 * @param {{heute: string, publikation: string}} opt
 */
export async function festpreis(admin, anfrage, opt) {
  if (!/^[a-z0-9-]{1,200}$/.test(String(anfrage?.produkt || '')) || !/^\d{1,20}$/.test(String(anfrage?.variante || ''))) return nein('anfrage-ungueltig');
  const daten = await admin(DATEN, { handle: anfrage.produkt, kettel: KETTEL_HANDLE });
  const b = berechne(daten, anfrage, opt.heute);
  if (!b.ok) return b;

  const preise = { price: euro(b.preisCent), compareAtPrice: b.vergleichCent > 0 ? euro(b.vergleichCent) : null };
  const da = (await admin('query($q: String!, $pub: ID!) { productVariants(first: 1, query: $q) { nodes { id price compareAtPrice product { id tags publiziert: publishedOnPublication(publicationId: $pub) } } } }', { q: `sku:"${b.schluessel}"`, pub: opt.publikation })).productVariants.nodes[0];
  let id;
  const veroeffentliche = async (produktId) => (await admin('mutation($id: ID!, $i: [PublicationInput!]!) { publishablePublish(id: $id, input: $i) { userErrors { message } } }', { id: produktId, i: [{ publicationId: opt.publikation }] })).publishablePublish.userErrors.length === 0;
  if (da && da.product.tags.includes(TAG)) {
    id = da.id;
    // Veroeffentlichung nachholen, falls sie bei der Anlage scheiterte - sonst ist die Variante nicht kaufbar.
    if (da.product.publiziert === false && !(await veroeffentliche(da.product.id))) return nein('shopify-fehler');
    if (da.price !== preise.price || (da.compareAtPrice ?? null) !== preise.compareAtPrice) {
      const u = (await admin('mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { message } } }', { p: da.product.id, v: [{ id, ...preise }] })).productVariantsBulkUpdate;
      if (u.userErrors.length) return nein('shopify-fehler');
    }
  } else {
    const variante = { optionValues: [{ optionName: 'Ausführung', name: b.ausfuehrung }], ...preise, inventoryPolicy: 'CONTINUE', inventoryItem: { sku: b.schluessel, tracked: false } };
    const fp = (await admin('query($h: String!, $pub: ID!) { fp: productByIdentifier(identifier: { handle: $h }) { id tags publiziert: publishedOnPublication(publicationId: $pub) } }', { h: FP_HANDLE(b.quelle.handle), pub: opt.publikation })).fp;
    if (fp && !fp.tags.includes(TAG)) return nein('shopify-fehler');
    if (fp) {
      if (fp.publiziert === false && !(await veroeffentliche(fp.id))) return nein('shopify-fehler');
      const c = (await admin('mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkCreate(productId: $p, variants: $v) { productVariants { id } userErrors { message } } }', { p: fp.id, v: [variante] })).productVariantsBulkCreate;
      if (c.userErrors.length) return nein('shopify-fehler');
      id = c.productVariants[0].id;
    } else {
      const input = {
        title: b.quelle.title, handle: FP_HANDLE(b.quelle.handle), status: 'UNLISTED', tags: [TAG, 'ohne-rabatt'],
        productOptions: [{ name: 'Ausführung', values: [{ name: b.ausfuehrung }] }], variants: [variante],
        metafields: [{ namespace: 'festpreis', key: 'quelle', type: 'single_line_text_field', value: b.quelle.handle }]
      };
      if (b.quelle.bild) input.files = [{ originalSource: b.quelle.bild, contentType: 'IMAGE' }];
      const s = (await admin('mutation($i: ProductSetInput!) { productSet(input: $i, synchronous: true) { product { id variants(first: 1) { nodes { id } } } userErrors { message } } }', { i: input })).productSet;
      if (s.userErrors.length) return nein('shopify-fehler');
      id = s.product.variants.nodes[0].id;
      if (!(await veroeffentliche(s.product.id))) return nein('shopify-fehler');
    }
  }
  return {
    ok: true,
    variante: Number(id.split('/').pop()),
    preisCent: b.preisCent,
    vergleichCent: b.vergleichCent,
    // Versteckte Angaben fuer Bestellmail, Control Center und Flow.
    properties: {
      'Maße': b.masse, 'Einfassung': 'Gekettelt', 'Form': 'Rechteck', 'Garn': 'Ton in Ton',
      '_Quellprodukt': b.quelle.handle, '_Quellvariante': String(anfrage.variante),
      '_Flaeche': String(b.teile.menge), '_Kante': String(b.teile.kanteEinheiten),
      // Bestellbestaetigung: Lieferzeit des Quellprodukts (nur das belegte Metafeld).
      ...(b.lieferzeit ? { '_Lieferzeit': b.lieferzeit } : {})
    }
  };
}

const FP_PRODUKTE = `query($after: String) { products(first: 20, after: $after, query: "tag:tp-festpreis") {
  pageInfo { hasNextPage endCursor }
  nodes { id handle tags quelle: metafield(namespace: "festpreis", key: "quelle") { value } }
} }`;
const FP_VARIANTEN = `query($id: ID!, $after: String) { product(id: $id) { variants(first: 100, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { id sku price compareAtPrice }
} } }`;
const SKU = /^FP-(\d{1,20})-R-(\d{1,4})x(\d{1,4})-K$/;

/**
 * Aktionsende und Preisaenderungen: Eine Festpreis-Variante behaelt ihren Preis, bis sie neu
 * abgerufen wird - ein Teppich, der schon im Warenkorb liegt, wuerde sonst nach Aktionsende
 * weiter zum Aktionspreis verkauft (und vor Aktionsbeginn ohne Rabatt). Dieser Lauf rechnet
 * jede vorhandene Variante mit derselben Rechnung neu und setzt abweichende Preise.
 * Er loescht nichts. Varianten, deren Quelle nicht mehr rechenbar ist (Produkt oder Farbe weg,
 * Mass ausserhalb der Grenzen), bleiben unveraendert und werden gezaehlt.
 * @param {(query: string, variables?: object) => Promise<object>} admin
 * @param {{heute: string, schreiben?: boolean}} opt  ohne `schreiben` nur zaehlen
 * @returns {Promise<{produkte:number, varianten:number, geaendert:Array, nichtRechenbar:Array, fehler:Array}>}
 */
export async function neuSetzen(admin, opt) {
  const bericht = { produkte: 0, varianten: 0, geaendert: [], nichtRechenbar: [], fehler: [] };
  let after = null;
  for (let seite = 0; seite < 200; seite += 1) {
    const p = (await admin(FP_PRODUKTE, { after })).products;
    for (const fp of p.nodes) {
      if (!fp.tags.includes(TAG) || !/^[a-z0-9-]{1,200}$/.test(fp.quelle?.value || '')) continue;
      bericht.produkte += 1;
      const daten = await admin(DATEN, { handle: fp.quelle.value, kettel: KETTEL_HANDLE });
      const aenderungen = [];
      let va = null;
      for (let vs = 0; vs < 30; vs += 1) {
        const v = (await admin(FP_VARIANTEN, { id: fp.id, after: va })).product.variants;
        for (const x of v.nodes) {
          const m = String(x.sku || '').match(SKU);
          if (!m) continue;
          bericht.varianten += 1;
          const b = berechne(daten, { produkt: fp.quelle.value, variante: m[1], form: 'rechteck', w: Number(m[2]), l: Number(m[3]) }, opt.heute);
          if (!b.ok) { bericht.nichtRechenbar.push({ sku: x.sku, grund: b.grund }); continue; }
          const soll = { price: euro(b.preisCent), compareAtPrice: b.vergleichCent > 0 ? euro(b.vergleichCent) : null };
          if (x.price !== soll.price || (x.compareAtPrice ?? null) !== soll.compareAtPrice) {
            aenderungen.push({ id: x.id, ...soll });
            bericht.geaendert.push({ sku: x.sku, alt: x.price, neu: soll.price });
          }
        }
        if (!v.pageInfo.hasNextPage) break;
        va = v.pageInfo.endCursor;
      }
      if (opt.schreiben) {
        for (let i = 0; i < aenderungen.length; i += 50) {
          const u = (await admin('mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { message } } }', { p: fp.id, v: aenderungen.slice(i, i + 50) })).productVariantsBulkUpdate;
          if (u.userErrors.length) bericht.fehler.push({ produkt: fp.handle, meldung: u.userErrors.map((e) => e.message).join('; ') });
        }
      }
    }
    if (!p.pageInfo.hasNextPage) break;
    after = p.pageInfo.endCursor;
  }
  return bericht;
}
