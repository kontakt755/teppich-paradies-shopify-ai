// Festpreis-Zeile fuer Teppich nach Mass (Konzept: docs/weiterentwicklung/kasse-festpreis-zeile.md).
// Rechnet den Preis einer Konfiguration aus Shopify-Daten nach und legt dafuer
// eine Variante mit genau diesem Preis an (Menge 1 in Warenkorb und Kasse).
//
// Festpreis-Produkte sind UNLISTED (kaufbar, aber nicht in Suche und Kollektionen - wie der Kettelservice).
// Stufe 1: nur Art "ketteln", ohne gemeinsamen Rollenbestand.
// Stufe 2: Formen Rechteck, Rund und Oval; der Formzuschlag steckt im Festpreis.
// Alles andere antwortet { ok: false, grund } - das Theme legt dann die
// bisherigen Zeilen an (Rueckfall). Zahlen aus dem Browser werden nie
// uebernommen, nur Produkt, Farbe und Masse.
//
// Rechenkern ist dieselbe Datei wie im Shop (assets/tp-masstepich-rechnung.js).
import '../../../assets/tp-masstepich-rechnung.js';

const M = globalThis.TPMass;
export const KETTEL_HANDLE = 'kettelservice';
export const FORMZUSCHLAG_HANDLE = 'formzuschlag';
export const TAG = 'tp-festpreis';

/**
 * Formen der Festpreis-Zeile. `kuerzel` steht in der Artikelnummer
 * (FP-<Quellvariante>-<Kuerzel>[<Eckradius>]-<B>x<L>-K, B x L = umschliessendes Rechteck), `name` ist die Form im
 * Warenkorb, `wort` steht in der Ausfuehrung. Wie die Mass eingegeben werden, sagt der Rechenkern (`M.eingabe`):
 * Seiten, Durchmesser, Radius oder Breite (Halbrund) - bei allen ausser Seiten ist L die Tiefe der Box.
 * Rechteck bleibt `R`: schon vergebene Artikelnummern aendern sich nicht. Anfrageformen (Organisch, Schablone,
 * Skizze) gibt es hier nicht. Eine neue Form braucht eine Zeile hier und in operations/lib/festpreis-zeile.mjs.
 */
export const FORMEN = Object.freeze({
  rechteck: { kuerzel: 'R', name: 'Rechteck', wort: '' },
  rund: { kuerzel: 'RU', name: 'Rund', wort: 'rund' },
  oval: { kuerzel: 'OV', name: 'Oval', wort: 'oval' },
  'oval-gerade': { kuerzel: 'OG', name: 'Oval mit geraden Seiten', wort: 'oval mit geraden Seiten' },
  halbrund: { kuerzel: 'HR', name: 'Halbrund', wort: 'halbrund' },
  viertelkreis: { kuerzel: 'VK', name: 'Viertelkreis', wort: 'viertelkreis' },
  'abgerundete-ecken': { kuerzel: 'AE', name: 'Abgerundete Ecken', wort: 'abgerundete Ecken' },
  dreieck: { kuerzel: 'DR', name: 'Dreieck', wort: 'dreieck' },
  sechseck: { kuerzel: 'SE', name: 'Sechseck', wort: 'sechseck' },
  achteck: { kuerzel: 'AC', name: 'Achteck', wort: 'achteck' },
});
// Eckradien der abgerundeten Ecken wie im Rechner (blocks/tp-einfass-konfigurator.liquid, tp_ek_radien).
export const ECKRADIEN = Object.freeze([10, 20, 30]);
const FORM_NACH_KUERZEL = Object.freeze(Object.fromEntries(Object.entries(FORMEN).map(([f, x]) => [x.kuerzel, f])));
const hat = (objekt, schluessel) => Object.prototype.hasOwnProperty.call(objekt, schluessel);

/** Artikelnummer einer Festpreis-Variante (radius nur bei abgerundeten Ecken). */
export function festpreisSku(variante, form, w, l, radius = 0) {
  return `FP-${variante}-${FORMEN[form].kuerzel}${form === 'abgerundete-ecken' ? radius : ''}-${w}x${l}-K`;
}
/**
 * `FP-7-OV-200x300-K` -> { variante, form, w, l, radius }; sonst null. Die Masse muessen zur Form passen:
 * Box eines Ein-Mass-Formen = `M.boxCm`, Eckradius nur bei abgerundeten Ecken und nur aus ECKRADIEN.
 */
export function festpreisSkuLesen(sku) {
  const m = String(sku ?? '').match(/^FP-(\d{1,20})-([A-Z]{1,2})(\d{0,2})-(\d{1,4})x(\d{1,4})-K$/);
  if (!m || !hat(FORM_NACH_KUERZEL, m[2])) return null;
  const form = FORM_NACH_KUERZEL[m[2]];
  const w = Number(m[4]);
  const l = Number(m[5]);
  const radius = m[3] === '' ? 0 : Number(m[3]);
  if (!(w > 0) || !(l > 0)) return null;
  if (M.eingabe(form) !== 'seiten' && M.boxCm(form, w, 0).l !== l) return null;
  if (form === 'abgerundete-ecken' ? !ECKRADIEN.includes(radius) || m[3] !== String(radius) || radius > Math.floor(Math.min(w, l) / 2) : m[3] !== '') return null;
  return { variante: m[1], form, w, l, radius };
}

const cent = (betrag) => Math.round(Number(betrag) * 100);
const euro = (c) => (c / 100).toFixed(2);
const nein = (grund) => ({ ok: false, grund });
// Jedes Feld, das den Preis oder die Kaufbarkeit bestimmt, holt die Abfrage gezielt (`f_<namespace>_<key>`): Die
// Sammelliste ist auf 40 Metafelder begrenzt, ein Feld dahinter liesse z. B. Zuschlag oder Mindestpreis fehlen und den
// Festpreis zu niedrig rechnen (Codex-Review #3120). Die gezielte Antwort gilt auch, wenn sie leer ist; nur ohne das
// Feld in der Antwort (alte Testdaten) gilt die Sammelliste.
const FELDER = Object.freeze([
  'custom.rollenzuschnitt_richtung', 'custom.preis_pro_001_qm', 'custom.zuschnitt_von_rolle', 'service.einfassung', 'service.kante_inklusive', 'service.min_seite_cm',
  'service.max_laenge_cm', 'service.max_breite_cm', 'service.mindestpreis', 'service.formen', 'service.formzuschlag', 'service.lieferzeit',
]);
const alias = (key) => `f_${key.replace('.', '_')}`;
const mf = (knoten, key) => (knoten && alias(key) in knoten
  ? knoten[alias(key)]?.value ?? null
  : knoten?.metafields?.nodes?.find((m) => `${m.namespace}.${m.key}` === key)?.value ?? null);

export const DATEN = `query Daten($handle: String!, $kettel: String!) {
  quelle: productByIdentifier(identifier: { handle: $handle }) {
    id title handle status tags
    metafields(first: 40) { nodes { namespace key value } }
${FELDER.map((k) => `    ${alias(k)}: metafield(namespace: "${k.split('.')[0]}", key: "${k.split('.')[1]}") { value }`).join('\n')}
    collections(first: 50) { nodes { id } }
    variants(first: 100) { nodes { id title price compareAtPrice availableForSale image { url }
      metafield(namespace: "service", key: "einfassen") { value } } }
    featuredMedia { preview { image { url } } }
    basis: metafield(namespace: "service", key: "einfass_basis") { reference { ... on Product { maxRolle: metafield(namespace: "custom", key: "max_roll_laenge_cm") { value } variants(first: 250) {
      pageInfo { hasNextPage }
      nodes { id availableForSale selectedOptions { value } rb: metafield(namespace: "custom", key: "rollenbreite") { value } } } } } }
  }
  kettel: productByIdentifier(identifier: { handle: $kettel }) { variants(first: 1) { nodes { price availableForSale } } }
  zuschlag: productByIdentifier(identifier: { handle: "formzuschlag" }) { variants(first: 1) { nodes { price availableForSale } } }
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
 * Wie snippets/tp-mass-formen: service.formen (Liste) -> { form: 'kaufbar' | 'anfrage' }.
 * Schluessel klein, Leerzeichen als Bindestrich, Zusatz ":anfrage" nur so; Unbekanntes faellt weg,
 * die erste Nennung einer Form zaehlt.
 */
export function formenAngebot(q) {
  const roh = mf(q, 'service.formen');
  let liste = [];
  try { const j = JSON.parse(roh); liste = Array.isArray(j) ? j : [j]; } catch { liste = roh ? [roh] : []; }
  const angebot = {};
  for (const wert of liste) {
    const teile = String(wert ?? '').trim().toLowerCase().split(':');
    if (teile.length > 2) continue;
    const form = teile[0].trim().replace(/ /g, '-');
    const zusatz = (teile[1] ?? '').trim();
    if (zusatz !== '' && zusatz !== 'anfrage') continue;
    if (!Object.prototype.hasOwnProperty.call(FORMEN, form) || Object.prototype.hasOwnProperty.call(angebot, form)) continue;
    angebot[form] = zusatz === 'anfrage' ? 'anfrage' : 'kaufbar';
  }
  return angebot;
}

/**
 * Reine Rechnung. daten = Ergebnis der Abfrage DATEN.
 * @returns {{ok: true, ...}|{ok: false, grund: string}}
 */
export function berechne(daten, anfrage, heute, rollenBundle = false) {
  const q = daten?.quelle;
  if (!q || q.status !== 'ACTIVE') return nein('produkt-unbekannt');
  if (q.tags.includes(TAG)) return nein('produkt-unbekannt');
  if (mf(q, 'custom.preis_pro_001_qm') !== 'true') return nein('kein-massprodukt');
  const art = (mf(q, 'service.einfassung') || '').trim().toLowerCase();
  if (art !== 'ketteln') return nein('art-nicht-unterstuetzt');
  const form = anfrage.form;
  if (typeof form !== 'string' || !Object.prototype.hasOwnProperty.call(FORMEN, form)) return nein('form-nicht-unterstuetzt');
  // Angebot des Produkts wie im Rechner: Rund und Oval nur, wenn service.formen sie ohne ":anfrage" nennt;
  // Rechteck wie bisher auch ohne Eintrag, nur nie als Anfrage.
  const angebot = formenAngebot(q)[form];
  if (angebot === 'anfrage' || (form !== 'rechteck' && angebot !== 'kaufbar')) return nein('form-nicht-unterstuetzt');
  if (mf(q, 'custom.zuschnitt_von_rolle') && !rollenBundle) return nein('rollenbestand-nicht-unterstuetzt');

  const v = q.variants.nodes.find((x) => x.id === `gid://shopify/ProductVariant/${anfrage.variante}`);
  if (!v || !v.availableForSale || v.metafield?.value !== 'Verfügbar') return nein('variante-unbekannt');
  const preisCent = cent(v.price);
  if (!(preisCent > 0)) return nein('variante-unbekannt');

  // Ein-Mass-Formen: die Tiefe der Box rechnet der Server selbst (Halbrund: halbe Breite aufgerundet).
  const einMass = M.eingabe(form) !== 'seiten';
  const w = Number(anfrage.w);
  const l = einMass ? (Number.isInteger(w) && w > 0 ? M.boxCm(form, w, 0).l : NaN) : Number(anfrage.l);
  if (!Number.isInteger(w) || !Number.isInteger(l)) return nein('masse-ungueltig');
  // Eckradius nur bei abgerundeten Ecken: einer der Radien des Rechners, hoechstens die halbe kurze Seite.
  const radius = form === 'abgerundete-ecken' ? Number(anfrage.radius) : 0;
  if (form === 'abgerundete-ecken' && (!ECKRADIEN.includes(radius) || radius > Math.floor(Math.min(w, l) / 2))) return nein('masse-ungueltig');
  const minCm = Math.max(10, Number(mf(q, 'service.min_seite_cm')) || 50);
  const maxL = Number(mf(q, 'service.max_laenge_cm')) || 0;
  // Breitengrenze dieser Farbe wie im Rechner (Codex-Review #2983, Runde 2).
  const maxW = maxBreiteCm(q, v.title);
  if (!(maxL > 0) || !(maxW > 0) || M.pruefeMasse({ form, w, l, minW: minCm, minL: minCm, maxW, maxL }).length) return nein('masse-ungueltig');

  const kanteInklusive = (mf(q, 'service.kante_inklusive') || '').trim().toLowerCase() === 'true';
  let kettelCent = 0;
  if (M.kettelSeparat(art, kanteInklusive)) {
    const k = daten.kettel?.variants?.nodes?.[0];
    kettelCent = k?.availableForSale ? cent(k.price) : 0;
    if (!(kettelCent > 0)) return nein('kettelservice-fehlt');
  }
  // Formzuschlag: kaufbar wie im Rechner (Serviceprodukt da, verfuegbar, genau 1 Cent) - sonst geht die
  // Form dort nur als Anfrage, und der Server rechnet sie nicht.
  // Der Rechenkern nimmt den Metafeldtext selbst (ungueltiges JSON sperrt jede Form ausser Rechteck).
  const formzuschlagRegel = mf(q, 'service.formzuschlag') || null;
  const fz = daten.zuschlag?.variants?.nodes?.[0];
  const fzOk = !!(fz?.availableForSale && cent(fz.price) === 1);
  if (!M.zuschlagKaufbar(formzuschlagRegel, form, fzOk)) return nein('form-gesperrt');
  const mindest = mf(q, 'service.mindestpreis');
  let mindestCent = 0;
  if (mindest) {
    let m = mindest;
    try { const j = JSON.parse(mindest); m = j?.amount ?? j; } catch { /* reine Zahl */ }
    mindestCent = cent(m) || 0;
  }
  const r = M.rechnung({ form, w, l, radius, preisCent, mindestCent, kettelCent, pauschaleCent: 0, formzuschlag: formzuschlagRegel });
  if (r.gesperrt) return nein('form-gesperrt');

  // Aktion wie im Konfigurator: Material nur ohne eigenen Streichpreis der Farbe.
  const a = aktion(daten.aktionen?.nodes, q.collections.nodes.map((c) => c.id), heute);
  const eigenerStreich = cent(v.compareAtPrice || 0) > preisCent;
  const sp = Math.max(servicePromille(daten.aktionen?.nodes, heute), a?.service ? a.promille : 0);
  const abzug = (a && !eigenerStreich ? M.aktionAbzugCent({ menge: r.menge, preisCent, promille: a.promille, service: false }) : 0)
    + (sp > 0 ? M.aktionAbzugCent({ menge: 0, preisCent: 0, kanteEinheiten: r.kanteEinheiten, kettelCent, pauschaleCent: 0, promille: sp, service: true }) : 0);
  // Der Aktionsrabatt trifft den Formzuschlag nie (aktionAbzugCent kennt ihn nicht): er bleibt im Preis
  // und im Vergleichspreis gleich, wie im Rechner.
  const preis = r.summeCent - abzug;
  if (!(preis > 0)) return nein('preis-ungueltig');

  const farbe = v.title === 'Default Title' ? '' : v.title;
  // Wie der Rechner: nur Rund mit Durchmesser, alle anderen Formen mit dem umschliessenden Rechteck.
  const masse = form === 'rund' ? `Ø ${w} cm` : `${w} × ${l} cm`;
  return {
    ok: true,
    quelle: { id: q.id, handle: q.handle, title: q.title, bild: v.image?.url || q.featuredMedia?.preview?.image?.url || null },
    schluessel: festpreisSku(anfrage.variante, form, w, l, radius),
    ausfuehrung: [farbe, [masse, FORMEN[form].wort, radius ? `Eckradius ${radius} cm` : '', 'gekettelt'].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
    form,
    radius,
    masse,
    preisCent: preis,
    vergleichCent: abzug > 0 ? r.summeCent : 0,
    lieferzeit: (mf(q, 'service.lieferzeit') || '').trim(),
    teile: { menge: r.menge, kanteEinheiten: r.kanteEinheiten, materialCent: r.materialCent, kettelCent: r.kettelCent, zuschlagCent: r.zuschlagCent, abzugCent: abzug }
  };
}

const FP_HANDLE = (handle) => `fp-${handle}`.slice(0, 255);

/**
 * Medien-ID des Farbbilds: Bild der Quellvariante, sonst Titelbild des Produkts (wie auf der Produktseite).
 * `mediaId` an der Festpreis-Variante haengt dieselbe Datei an, ohne Kopie. Nie einen Bildtext (`alt`) mitschicken:
 * Festpreis- und Quellprodukt teilen sich die Datei, er wuerde am Original ueberschrieben ("Beispielbild").
 */
const farbbildId = (variante, produkt) => variante?.media?.nodes?.[0]?.id ?? produkt?.featuredMedia?.id ?? null;

/**
 * Legt die Festpreis-Variante an oder findet sie wieder.
 * @param {(query: string, variables?: object) => Promise<object>} admin - Admin-GraphQL, gibt `data` zurueck
 * @param {{produkt: string, variante: string|number, form: string, w: number, l: number}} anfrage
 * @param {{heute: string, publikation: string}} opt
 */
export async function festpreis(admin, anfrage, opt) {
  if (!/^[a-z0-9-]{1,200}$/.test(String(anfrage?.produkt || '')) || !/^\d{1,20}$/.test(String(anfrage?.variante || ''))) return nein('anfrage-ungueltig');
  const daten = await admin(DATEN, { handle: anfrage.produkt, kettel: KETTEL_HANDLE });
  const zuschnitt = mf(daten.quelle, 'custom.zuschnitt_von_rolle');
  if (zuschnitt && opt.rollenBundle === true && Number.isSafeInteger(anfrage.zuschnittCm)) {
    const b = berechne(daten, anfrage, opt.heute, true);
    if (!b.ok) return b;
    return rollenFestpreis(admin, anfrage, opt, daten.quelle, zuschnitt, b);
  }
  if (anfrage.zuschnittCm != null) return nein('rollenbestand-nicht-unterstuetzt');
  const b = berechne(daten, anfrage, opt.heute);
  if (!b.ok) return b;

  const preise = { price: euro(b.preisCent), compareAtPrice: b.vergleichCent > 0 ? euro(b.vergleichCent) : null };
  const da = (await admin('query($q: String!, $pub: ID!) { productVariants(first: 1, query: $q) { nodes { id price compareAtPrice product { id tags publiziert: publishedOnPublication(publicationId: $pub) } } } }', { q: `sku:"${b.schluessel}"`, pub: opt.publikation })).productVariants.nodes[0];
  let id;
  const veroeffentliche = async (produktId) => (await admin('mutation($id: ID!, $i: [PublicationInput!]!) { publishablePublish(id: $id, input: $i) { userErrors { message } } }', { id: produktId, i: [{ publicationId: opt.publikation }] })).publishablePublish.userErrors.length === 0;
  // Alte Rollen-SKU darf nach einer Umstellung nie als normaler Teppich zurückkommen.
  if (da?.product.tags.includes('tp-rollen-festpreis')) return nein('rollenbestand-nicht-gesichert');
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
    // Bild in eigener Abfrage: scheitert sie, laeuft der Kauf ohne Bild weiter.
    const [{ fp }, farbe] = await Promise.all([
      admin('query($h: String!, $pub: ID!) { fp: productByIdentifier(identifier: { handle: $h }) { id tags publiziert: publishedOnPublication(publicationId: $pub) } }', { h: FP_HANDLE(b.quelle.handle), pub: opt.publikation }),
      admin('query Farbbild($v: ID!) { productVariant(id: $v) { media(first: 1) { nodes { id } } product { featuredMedia { id } } } }', { v: `gid://shopify/ProductVariant/${anfrage.variante}` }).then((d) => d.productVariant).catch(() => null)
    ]);
    if (fp && !fp.tags.includes(TAG)) return nein('shopify-fehler');
    if (fp) {
      if (fp.publiziert === false && !(await veroeffentliche(fp.id))) return nein('shopify-fehler');
      const anlegen = async (v) => (await admin('mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkCreate(productId: $p, variants: $v) { productVariants { id } userErrors { message } } }', { p: fp.id, v: [v] })).productVariantsBulkCreate;
      // Ohne eigenes Bild zeigt der Warenkorb das Produktbild, also die zuerst angefragte Farbe. Ein Bildfehler
      // haelt den Kauf nie auf: dann ohne Bild anlegen, der Nachtlauf (neuSetzen) traegt es nach.
      const mediaId = farbbildId(farbe, farbe?.product);
      let c = mediaId ? await anlegen({ ...variante, mediaId }).catch(() => null) : null;
      if (!c || c.userErrors.length) c = await anlegen(variante);
      if (c.userErrors.length) return nein('shopify-fehler');
      id = c.productVariants[0].id;
    } else {
      const input = {
        title: b.quelle.title, handle: FP_HANDLE(b.quelle.handle), status: 'UNLISTED', tags: [TAG, 'ohne-rabatt'],
        productOptions: [{ name: 'Ausführung', values: [{ name: b.ausfuehrung }] }], variants: [variante],
        metafields: [{ namespace: 'festpreis', key: 'quelle', type: 'single_line_text_field', value: b.quelle.handle }]
      };
      if (b.quelle.bild) input.files = [{ originalSource: b.quelle.bild, contentType: 'IMAGE' }];
      const setzen = async (i) => (await admin('mutation($i: ProductSetInput!) { productSet(input: $i, synchronous: true) { product { id variants(first: 1) { nodes { id } } } userErrors { message } } }', { i })).productSet;
      let s = await setzen(input);
      // Auch hier haelt ein Bildfehler den Kauf nicht auf. Nur nach einer Fehlermeldung (dann wurde nichts angelegt),
      // nie nach einem Abbruch: Das Produkt koennte schon da sein, der naechste Aufruf findet es am Handle.
      if (s.userErrors.length && input.files) { const { files: _, ...ohneBild } = input; s = await setzen(ohneBild); }
      if (s.userErrors.length) return nein('shopify-fehler');
      id = s.product.variants.nodes[0].id;
      if (!(await veroeffentliche(s.product.id))) return nein('shopify-fehler');
    }
  }
  return ergebnis(id, b, anfrage);
}

function ergebnis(id, b, anfrage) {
  return {
    ok: true,
    variante: Number(id.split('/').pop()),
    preisCent: b.preisCent,
    vergleichCent: b.vergleichCent,
    // Versteckte Angaben fuer Bestellmail, Control Center und Flow.
    properties: {
      ...(b.radius ? { 'Eckradius': `${b.radius} cm` } : {}),
      'Maße': b.masse, 'Einfassung': 'Gekettelt', 'Form': FORMEN[b.form].name, 'Garn': 'Ton in Ton',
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
const FARBBILDER = `query Farbbilder($handle: String!) { quelle: productByIdentifier(identifier: { handle: $handle }) {
  featuredMedia { id } variants(first: 100) { nodes { id media(first: 1) { nodes { id } } } }
} }`;
const FP_BILDER = `query FestpreisBilder($id: ID!, $after: String) { product(id: $id) { featuredMedia { id } variants(first: 100, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { id sku media(first: 1) { nodes { id } } }
} } }`;

/**
 * Aktionsende und Preisaenderungen: Eine Festpreis-Variante behaelt ihren Preis, bis sie neu
 * abgerufen wird - ein Teppich, der schon im Warenkorb liegt, wuerde sonst nach Aktionsende
 * weiter zum Aktionspreis verkauft (und vor Aktionsbeginn ohne Rabatt). Dieser Lauf rechnet
 * jede vorhandene Variante mit derselben Rechnung neu und setzt abweichende Preise.
 * Er loescht nichts. Varianten, deren Quelle nicht mehr rechenbar ist (Produkt oder Farbe weg,
 * Mass ausserhalb der Grenzen), bleiben unveraendert und werden gezaehlt.
 * Derselbe Lauf setzt an jeder Variante, die nicht das Bild ihrer Farbe zeigt, dieses Bild (`bilder`). Ein
 * Bildfehler steht in `bildFehler` und haelt keinen Preis auf.
 * @param {(query: string, variables?: object) => Promise<object>} admin
 * @param {{heute: string, schreiben?: boolean, nurBilder?: boolean}} opt  ohne `schreiben` nur zaehlen;
 *   `nurBilder` laesst die Preise ganz aus (dann auch `varianten` 0)
 * @returns {Promise<{produkte:number, varianten:number, geaendert:Array, nichtRechenbar:Array, fehler:Array, bilder:Array, bildFehler:Array}>}
 */
export async function neuSetzen(admin, opt) {
  const bericht = { produkte: 0, varianten: 0, geaendert: [], nichtRechenbar: [], fehler: [], bilder: [], bildFehler: [] };
  let after = null;
  for (let seite = 0; seite < 200; seite += 1) {
    const p = (await admin(FP_PRODUKTE, { after })).products;
    for (const fp of p.nodes) {
      if (!fp.tags.includes(TAG) || !/^[a-z0-9-]{1,200}$/.test(fp.quelle?.value || '')) continue;
      bericht.produkte += 1;
      const daten = opt.nurBilder ? null : await admin(DATEN, { handle: fp.quelle.value, kettel: KETTEL_HANDLE });
      const aenderungen = [];
      let va = null;
      for (let vs = 0; !opt.nurBilder && vs < 30; vs += 1) {
        const v = (await admin(FP_VARIANTEN, { id: fp.id, after: va })).product.variants;
        for (const x of v.nodes) {
          const m = festpreisSkuLesen(x.sku);
          if (!m) continue;
          bericht.varianten += 1;
          const b = berechne(daten, { produkt: fp.quelle.value, variante: m.variante, form: m.form, w: m.w, l: m.l, radius: m.radius }, opt.heute, fp.tags.includes('tp-rollen-festpreis') && fp.handle === rollenHandle(x.sku));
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
      try {
        await bilderSetzen(admin, fp, opt, bericht);
      } catch (e) {
        bericht.bildFehler.push({ produkt: fp.handle, meldung: e.message });
      }
    }
    if (!p.pageInfo.hasNextPage) break;
    after = p.pageInfo.endCursor;
  }
  return bericht;
}

/** Varianten, die im Warenkorb nicht das Bild ihrer Farbe zeigen. Farbe an der Quelle weg oder ohne Bild: nie dabei. */
async function falscheBilder(admin, fp, soll) {
  const falsch = [];
  let after = null;
  for (let seite = 0; seite < 30; seite += 1) {
    const p = (await admin(FP_BILDER, { id: fp.id, after })).product;
    for (const x of p.variants.nodes) {
      const mediaId = soll.get(festpreisSkuLesen(x.sku)?.variante);
      if (mediaId && mediaId !== farbbildId(x, p)) falsch.push({ id: x.id, sku: x.sku, mediaId });
    }
    if (!p.variants.pageInfo.hasNextPage) break;
    after = p.variants.pageInfo.endCursor;
  }
  return falsch;
}

async function bilderSetzen(admin, fp, opt, bericht) {
  const quelle = (await admin(FARBBILDER, { handle: fp.quelle.value })).quelle;
  const soll = new Map((quelle?.variants.nodes ?? []).map((v) => [v.id.split('/').pop(), farbbildId(v, quelle)]));
  const falsch = await falscheBilder(admin, fp, soll);
  let offen = [];
  if (opt.schreiben && falsch.length) {
    const meldungen = [];
    for (let i = 0; i < falsch.length; i += 50) {
      const u = (await admin('mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { message } } }', { p: fp.id, v: falsch.slice(i, i + 50).map(({ id, mediaId }) => ({ id, mediaId })) })).productVariantsBulkUpdate;
      meldungen.push(...u.userErrors.map((e) => e.message));
    }
    // Leere userErrors sind kein Beleg: zuruecklesen, was der Warenkorb jetzt zeigt.
    offen = await falscheBilder(admin, fp, soll);
    if (offen.length) bericht.bildFehler.push({ produkt: fp.handle, meldung: [`${offen.length} Variante(n) weiter mit falschem Bild`, ...new Set(meldungen)].join('; ') });
  }
  bericht.bilder.push(...falsch.filter((x) => !offen.some((o) => o.id === x.id)).map((x) => x.sku));
}

// Pilot hinter ROLLEN_BUNDLE. Kein Bundle in einem Bundle: dieselbe physische
// Komponente wie beim bewährten Zuschnitt direkt am fertigen Teppich buchen.
const rollenHandle = sku => 'fp-rolle-' + sku.toLowerCase();
const bundleTags = [TAG, 'tp-rollen-festpreis', 'ohne-rabatt', 'sonderposten', 'teppich-nach-mass'];
const komponenten = 'productVariantComponents(first: 2) { nodes { quantity productVariant { id } } }';
const bundleLesen = `query RollenProdukt($h: String!, $pub: ID!) {
  fp: productByIdentifier(identifier: {handle: $h}) {
    id handle title tags status publiziert: publishedOnPublication(publicationId: $pub)
    quelle: metafield(namespace: "festpreis", key: "quelle") { value }
    variants(first: 2) { nodes { id title sku price compareAtPrice requiresComponents ${komponenten} } }
  }
}`;

async function rollenFestpreis(admin, anfrage, opt, q, zuschnitt, b) {
  const fehler = () => nein('rollenbestand-nicht-gesichert');
  const basis = q.basis?.reference?.variants;
  if (basis?.nodes?.length !== 1 || basis.pageInfo?.hasNextPage || !q.tags.includes('sonderposten')) return fehler();
  // Dieselben Pflichtangaben wie im Control Center (operations/lib/festpreis-zeile.mjs), auch bei der Schreibweise.
  if (!q.basis.reference.maxRolle?.value) return fehler();
  const rolle = basis.nodes[0];
  const breite = Math.round(Number(rolle.rb?.value) * 100);
  const richtung = mf(q, 'custom.rollenzuschnitt_richtung') || '';
  const mass = festpreisSkuLesen(b.schluessel);
  if (!mass || !Number.isSafeInteger(breite) || breite <= 0) return fehler();
  const { w, l } = mass;
  const z = (await admin(`query Zuschnitt($id: ID!) {
    product(id: $id) { variants(first: 250) { pageInfo { hasNextPage }
      nodes { id title price availableForSale requiresComponents }
    } }
  }`, { id: zuschnitt })).product?.variants;
  if (!z || z.pageInfo.hasNextPage || !rolle.id || !rolle.availableForSale) return fehler();
  const varianten = z.nodes.map(v => ({
    ...v, cm: Number(v.title.replace(/\s*cm$/, '')), available: v.availableForSale
  }));
  if (varianten.some(v => !Number.isSafeInteger(v.cm) || v.cm <= 0 || !v.requiresComponents)) return fehler();
  const zus = M.rollenZuschnitt(b.form, w, l, breite, varianten, richtung);
  if (!zus?.ausreichend || zus.variante.cm !== anfrage.zuschnittCm) return fehler();
  // Genau der aufgerundete Mindestverbrauch in m2, wie ihn das Control Center verlangt
  // (operations/lib/festpreis-zeile.mjs). Fehlt die Rasterstufe, gelten die bisherigen Zeilen.
  if (zus.variante.cm * breite !== Math.ceil(zus.verbrauchCm * breite / 10000) * 10000) return fehler();
  const kom = (await admin(`query ZuschnittKomponente($id: ID!) {
    productVariant(id: $id) { productVariantComponents(first: 2) { nodes {
      quantity productVariant { id inventoryPolicy inventoryItem { tracked } }
    } } }
  }`, { id: zus.variante.id })).productVariant?.productVariantComponents?.nodes;
  const teil = kom?.[0]?.productVariant;
  if (kom?.length !== 1 || teil?.id !== rolle.id || !teil.inventoryItem?.tracked ||
      teil.inventoryPolicy !== 'DENY' || kom[0].quantity * 10000 !== anfrage.zuschnittCm * breite) return fehler();
  const h = rollenHandle(b.schluessel);
  // Ein Produkt je Mass ohne eigene Option: In der Bestellung und in den Mails bleibt vom Bundle nur der Titel
  // (lineItemGroup), das Mass muss deshalb dort stehen - und steht dadurch in Warenkorb und Kasse genau einmal.
  const titelEnde = ` · ${b.ausfuehrung}`;
  const lesen = async () => (await admin(bundleLesen, { h, pub: opt.publikation })).fp;
  let fp = await lesen();
  if (fp === null) {
    // Bis zur Rücklese unter keinen Umständen an einen Vertriebskanal hängen.
    const i = {
      title: b.quelle.title + titelEnde, handle: h, status: 'DRAFT', tags: bundleTags,
      productOptions: [{ name: 'Title', values: [{ name: 'Default Title' }] }],
      variants: [{ optionValues: [{ optionName: 'Title', name: 'Default Title' }],
        inventoryItem: { sku: b.schluessel }, requiresComponents: true, inventoryPolicy: 'DENY',
        price: euro(b.preisCent), compareAtPrice: b.vergleichCent ? euro(b.vergleichCent) : null }],
      metafields: [{ namespace: 'festpreis', key: 'quelle', type: 'single_line_text_field', value: b.quelle.handle }]
    };
    if (b.quelle.bild) i.files = [{ originalSource: b.quelle.bild, contentType: 'IMAGE' }];
    const neu = (await admin(`mutation RollenEntwurf($i: ProductSetInput!) {
      productSet(input: $i, synchronous: true) { product { handle } userErrors { message } }
    }`, { i })).productSet;
    if (neu.userErrors.length || neu.product?.handle !== h) return fehler();
    fp = await lesen();
  }
  const korrekt = (p, ohneBestandteil = false) => {
    const v = p?.variants?.nodes?.[0];
    const k = v?.productVariantComponents?.nodes;
    return p?.handle === h && p.quelle?.value === b.quelle.handle && bundleTags.every(t => p.tags.includes(t))
      && p.variants.nodes.length === 1 && v.requiresComponents && v.sku === b.schluessel
      && v.title === 'Default Title' && p.title.endsWith(titelEnde)
      && cent(v.price) === b.preisCent && cent(v.compareAtPrice || 0) === b.vergleichCent
      && (ohneBestandteil ? k?.length === 0
        : k?.length === 1 && k[0].quantity === kom[0].quantity && k[0].productVariant.id === teil.id);
  };
  // Neu angelegt oder nach einem Abbruch (der Rechner wartet hoechstens 4 s) ohne Bestandteil liegen geblieben:
  // nur am unveroeffentlichten Entwurf verknuepfen, nie an einem kaufbaren Artikel.
  if (fp?.status === 'DRAFT' && fp.publiziert === false && korrekt(fp, true)) {
    const input = [{ parentProductVariantId: fp.variants.nodes[0].id,
      productVariantRelationshipsToCreate: [{ id: teil.id, quantity: kom[0].quantity }] }];
    const link = (await admin(`mutation RollenVerknuepfen($input: [ProductVariantRelationshipUpdateInput!]!) {
      productVariantRelationshipBulkUpdate(input: $input) { userErrors { message } }
    }`, { input })).productVariantRelationshipBulkUpdate;
    if (link.userErrors.length) return fehler();
    fp = await lesen();
  }
  if (!korrekt(fp)) return fehler();
  if (fp.status === 'DRAFT' && fp.publiziert === false) {
    const u = (await admin(`mutation RollenStatus($i: ProductUpdateInput!) {
      productUpdate(product: $i) { userErrors { message } }
    }`, { i: { id: fp.id, status: 'UNLISTED' } })).productUpdate;
    if (u.userErrors.length) return fehler();
    fp = await lesen();
  }
  if (!korrekt(fp) || fp.status !== 'UNLISTED') return fehler();
  if (fp.publiziert === false) {
    const pub = (await admin(`mutation RollenPublizieren($id: ID!, $i: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $i) { userErrors { message } }
    }`, { id: fp.id, i: [{ publicationId: opt.publikation }] })).publishablePublish;
    if (pub.userErrors.length) return fehler();
    fp = await lesen();
  }
  if (!korrekt(fp) || fp.status !== 'UNLISTED' || fp.publiziert !== true) return fehler();
  const r = ergebnis(fp.variants.nodes[0].id, b, anfrage);
  r.zuschnittCm = anfrage.zuschnittCm;
  r.properties._RollenverbrauchCm = String(r.zuschnittCm);
  return r;
}
