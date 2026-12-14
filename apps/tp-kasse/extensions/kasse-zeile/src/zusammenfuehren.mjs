// Kasse: Teppich nach Mass als eine Zeile.
// Fuehrt die Zeilen einer _Gruppe (Teppich, Kettelservice, Zuschnitt von der
// Rolle, Formzuschlag) zu einer Position zusammen. Reine Logik ohne Shopify-
// Abhaengigkeit, damit sie mit node --test pruefbar ist.
//
// Fail safe: Passt eine Gruppe nicht genau, bleibt sie unveraendert (drei
// Zeilen wie bisher). Preise rechnet die Funktion nie - Shopify summiert die
// Bestandteile.

export const TAG_MASS = 'teppich-nach-mass';
// Shopify-Grenze je zusammengefuehrter Zeile (LinesMergeOperation.quantity).
export const MAX_MENGE = 2000;

const wert = (a) => (a && typeof a.value === 'string' ? a.value.trim() : '');

function istVariante(zeile) {
  return zeile?.merchandise?.__typename === 'ProductVariant' && !!zeile.merchandise.id;
}

function istHaupt(zeile) {
  return wert(zeile.masse) !== '' && wert(zeile.zuTeppich) === '' && zeile.merchandise?.product?.istMass === true;
}

function istService(zeile) {
  return wert(zeile.zuTeppich) !== '';
}

/**
 * @param {{cart: {lines: object[]}}} input - Ergebnis von cart_transform_run.graphql
 * @returns {{operations: object[]}}
 */
export function zusammenfuehren(input) {
  const gruppen = new Map();
  for (const zeile of input?.cart?.lines ?? []) {
    const g = wert(zeile.gruppe);
    if (g === '') continue;
    if (!gruppen.has(g)) gruppen.set(g, []);
    gruppen.get(g).push(zeile);
  }

  const operations = [];
  for (const [gruppe, zeilen] of gruppen) {
    const haupt = zeilen.filter(istHaupt);
    const service = zeilen.filter(istService);
    // Genau ein Teppich, mindestens eine Zusatzzeile, nichts Fremdes in der Gruppe.
    if (haupt.length !== 1 || service.length === 0 || haupt.length + service.length !== zeilen.length) continue;
    if (!zeilen.every(istVariante)) continue;
    if (!zeilen.every((z) => Number.isInteger(z.quantity) && z.quantity >= 1 && z.quantity <= MAX_MENGE)) continue;

    const h = haupt[0];
    const titel = `${h.merchandise.product.title} – ${wert(h.masse)}`;
    const attributes = [{ key: '_Gruppe', value: gruppe }];
    for (const [key, a] of [['Maße', h.masse], ['Einfassung', h.einfassung], ['Form', h.form]]) {
      if (wert(a) !== '') attributes.push({ key: `_${key}`, value: wert(a) });
    }
    operations.push({
      linesMerge: {
        // Teppich zuerst, dann die Zusatzzeilen in Warenkorb-Reihenfolge.
        cartLines: [h, ...service].map((z) => ({ cartLineId: z.id, quantity: z.quantity })),
        parentVariantId: h.merchandise.id,
        title: titel,
        attributes
      }
    });
  }
  return { operations };
}
