import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLineItem, metafeldMap, propertiesMap, parseMasse, grosshaendlerId, masspruefung } from '../lib/resolve.mjs';
import { UNGEKLAERT } from '../lib/umrechnung.mjs';
import { lieferantFuer } from '../lib/bestelluebersicht.mjs';

const mf = (namespace, key, value) => ({ namespace, key, value });

const varianteVoll = {
  id: 'gid://shopify/ProductVariant/1',
  sku: 'CVEXPGR04_333',
  metafields: [
    mf('einkauf', 'procurement_id', 'TP-A-CVEXPGR04-333-400'),
    mf('einkauf', 'lieferant', 'A'),
    mf('einkauf', 'artikelnummer', 'CVEXPGR04_333'),
    mf('einkauf', 'farbnummer', '333'),
    mf('einkauf', 'bestelleinheit', 'lfm'),
    mf('einkauf', 'route', 'SUPPLIER_TO_TP'),
    mf('einkauf', 'neutralversand', 'VERIFIED'),
    mf('lieferant', 'lieferant_a_artikelnummer', 'A-ART-333'),
  ],
  product: {
    id: 'gid://shopify/Product/1', handle: 'testboden',
    metafields: [mf('custom', 'rollenbreite', '4'), mf('custom', 'preis_pro_001_qm', 'true'), mf('grosshandel', 'sku', 'GH-FREITEXT')],
  },
};

test('einkauf.* und custom.* werden gelesen, Grosshaendler-ID aus einkauf.artikelnummer', () => {
  const r = resolveLineItem({
    lineItem: { id: 'li1', sku: 'CVEXPGR04_333', quantity: 1102, customAttributes: [
      { key: 'Art', value: 'Raummaß' }, { key: 'Ihre Breite', value: '365 cm' }, { key: 'Aus Rolle', value: '400 cm' },
      { key: 'Gewünschte Länge', value: '302 cm' }, { key: 'Fläche', value: '11,02 m²' }, { key: 'Farbnummer', value: '333' },
    ] },
    variant: varianteVoll,
  });
  assert.equal(r.einkauf.procurement_id, 'TP-A-CVEXPGR04-333-400');
  assert.equal(r.einkauf.lieferant, 'A');
  assert.equal(r.einkauf.bestelleinheit, 'lfm');
  assert.equal(r.einkauf.hersteller, UNGEKLAERT);
  assert.equal(r.einkauf.muster_quelle, UNGEKLAERT);
  assert.equal(r.produkt.rollenbreite, 4);
  assert.equal(r.produkt.qm_pro_paket, UNGEKLAERT);
  assert.equal(r.produkt.preis_pro_001_qm, true);
  // Die Variante traegt beides; das gepflegte Einkaufsfeld geht vor.
  assert.equal(r.grosshaendlerId, 'CVEXPGR04_333');
  assert.equal(r.grosshaendlerIdQuelle, 'einkauf.artikelnummer');
  assert.equal(r.eingaben.ausRolleCm, 400);
  assert.equal(r.eingaben.gewuenschteLaengeCm, 302);
  assert.equal(r.eingaben.ihreBreiteCm, 365);
  assert.equal(r.eingaben.flaecheText, '11,02 m²');
  // 365 x 302 = 110230 cm2 -> (110230 + 50) / 100 = 1102 (kaufmaennisch wie der Rollenrechner)
  assert.equal(r.masspruefung.status, 'ok');
  assert.equal(r.masspruefung.soll, 1102);
  assert.equal(r.istMuster, false);
});

test('Grosshaendler-ID-Kaskade: einkauf -> A -> B -> grosshandel.sku -> Muster-SKU -> UNGEKLAERT', () => {
  assert.equal(grosshaendlerId({ variantMetafelder: { einkauf: { artikelnummer: 'E1' }, lieferant: { lieferant_a_artikelnummer: 'A1' } } }).id, 'E1');
  assert.equal(grosshaendlerId({ variantMetafelder: { einkauf: { artikelnummer: '' }, lieferant: { lieferant_a_artikelnummer: 'A1' } } }).id, 'A1');
  assert.equal(grosshaendlerId({ variantMetafelder: { lieferant: { lieferant_a_artikelnummer: '', lieferant_b_artikelnummer: 'B1' } } }).id, 'B1');
  assert.equal(grosshaendlerId({ variantMetafelder: {}, produktMetafelder: { grosshandel: { sku: 'GH' } } }).id, 'GH');
  assert.equal(grosshaendlerId({ variantMetafelder: {}, produktMetafelder: {}, sku: 'M-CVEXPGR04_333' }).id, 'CVEXPGR04_333');
  // Handle-Slug mit Bindestrich ist keine Artikelnummer
  assert.equal(grosshaendlerId({ variantMetafelder: {}, produktMetafelder: {}, sku: 'M-test-handle' }).id, UNGEKLAERT);
  assert.equal(grosshaendlerId({ sku: 'X' }).id, UNGEKLAERT);
});

test('Masspruefung: Property Flaeche wird nie geglaubt, nur zu wenig wird gemeldet', () => {
  // Masse 250 x 350 cm = 87500 cm2 -> 875 Einheiten (0,01 m2); Flaeche behauptet 1 m2
  const props = { 'Maße': '250 × 350 cm', 'Fläche': '1,00 m²' };
  assert.equal(masspruefung({ props, quantity: 875, hundertstel: true }).status, 'ok');
  assert.equal(masspruefung({ props, quantity: 874, hundertstel: true }).status, 'abweichung');
  // Mindestpreis hebt Menge: mehr ist in Ordnung
  assert.equal(masspruefung({ props, quantity: 2000, hundertstel: true }).status, 'ok');
  // ganze m2: 8,75 -> 9
  const ganz = masspruefung({ props, quantity: 9, hundertstel: false });
  assert.equal(ganz.status, 'ok');
  assert.equal(ganz.soll, 9);
  assert.equal(masspruefung({ props, quantity: 8, hundertstel: false }).status, 'abweichung');
});

test('Masspruefung: Rund/Oval, Fussleiste, Kettelkante ueber _Gruppe, Auffangregel', () => {
  // Wunschmass rund Durchmesser 200: 40000*355/45200 = 314 - 1 = 313
  assert.equal(masspruefung({ props: { Durchmesser: '200 cm', Form: 'Rund' }, quantity: 313, hundertstel: true }).soll, 313);
  // Fussleiste 12,3 m -> 13 volle Meter
  const fl = masspruefung({ props: { 'Zu Teppichboden': 'Testboden', 'Länge': '12,3 m' }, quantity: 12, hundertstel: false });
  assert.equal(fl.status, 'abweichung');
  assert.equal(fl.soll, 13);
  // Kettelkante: Hauptzeile 200 x 300 -> Umfang 1000 cm, 1 cm Spiel
  const haupt = { properties: [{ key: 'Maße', value: '200 × 300 cm' }, { key: '_Gruppe', value: 'G1' }] };
  const kante = { props: { 'Kante umlaufend': 'ja', _Gruppe: 'G1' }, quantity: 999, hundertstel: false, alleZeilen: [haupt] };
  assert.equal(masspruefung(kante).status, 'ok');
  assert.equal(masspruefung({ ...kante, quantity: 998 }).status, 'abweichung');
  assert.equal(masspruefung({ ...kante, alleZeilen: [] }).status, 'waise');
  // 0,01-m2-Produkt ohne Mass ist unlesbar
  assert.equal(masspruefung({ props: {}, quantity: 5, hundertstel: true }).status, 'unlesbar');
  assert.equal(masspruefung({ props: {}, quantity: 5, hundertstel: false }).status, '');
});

test('Musterzeile: Quellvariante aus Property, wenn einkauf.quellvariante fehlt', () => {
  const r = resolveLineItem({
    lineItem: { id: 'li2', sku: 'M-CVEXPGR04_333', quantity: 1, customAttributes: [
      { key: '_Muster_ID', value: 'testboden::Farbe 333' }, { key: '_Quellvariante_ID', value: '12345' },
    ] },
    variant: { id: 'gid://shopify/ProductVariant/9', sku: 'M-CVEXPGR04_333', metafields: [], product: { id: 'p', handle: 'muster-testboden', metafields: [] } },
  });
  assert.equal(r.istMuster, true);
  assert.equal(r.einkauf.quellvariante, '12345');
  assert.equal(r.einkauf.quellvariante_quelle, 'property:_Quellvariante_ID');
  assert.equal(r.einkauf.muster_quelle, UNGEKLAERT);
  assert.equal(r.grosshaendlerId, 'CVEXPGR04_333');
  assert.equal(r.masspruefung.status, '');
});

test('Paketware-Properties und fehlende Variante -> alles UNGEKLAERT, nichts geraten', () => {
  const r = resolveLineItem({ lineItem: { sku: 'PAKET_1', quantity: 16, customAttributes: [{ key: '_bedarf_qm', value: '34,20' }, { key: '_pakete', value: '16' }] } });
  assert.equal(r.eingaben.bedarfQm, 34.2);
  assert.equal(r.eingaben.pakete, 16);
  assert.equal(r.variantId, UNGEKLAERT);
  assert.equal(r.einkauf.lieferant, UNGEKLAERT);
  assert.equal(r.einkauf.neutralversand, 'UNKNOWN');
  assert.equal(r.produkt.qm_pro_paket, UNGEKLAERT);
  assert.equal(r.grosshaendlerId, UNGEKLAERT);
});

test('Hilfsfunktionen: metafeldMap, propertiesMap, parseMasse', () => {
  assert.deepEqual(metafeldMap({ nodes: [mf('a', 'b', 'c')] }), { a: { b: 'c' } });
  assert.deepEqual(metafeldMap({ edges: [{ node: mf('a', 'b', 'c') }] }), { a: { b: 'c' } });
  assert.deepEqual(metafeldMap({ a: { b: 'c' } }), { a: { b: 'c' } });
  assert.deepEqual(propertiesMap([['k', 'v']]), { k: 'v' });
  assert.deepEqual(propertiesMap([{ name: 'k', value: 'v' }]), { k: 'v' });
  assert.deepEqual(parseMasse('250 × 350 cm'), { w: 250, l: 350 });
  assert.deepEqual(parseMasse('Ø 200 cm'), { w: 200, l: 200 });
  assert.equal(parseMasse(''), null);
  assert.throws(() => resolveLineItem({}), /lineItem fehlt/);
});

// Gemeinsamer Rollenbestand (Inhaber 10.10.2026): Rollenware als Bundle-Komponente
// (lineItemGroup) unter "Zuschnitt von der Rolle", Teppich nach Mass mit
// custom.zuschnitt_von_rolle. Nachbau der Pruefung in der internen Bestellmail.
const rolleVariante = {
  id: 'gid://shopify/ProductVariant/61140136821070', sku: 'Y-ROLLE',
  metafields: [mf('custom', 'rollenbreite', '4.0')],
  product: { id: 'gid://shopify/Product/16132122444110', handle: 'yasmin-rolle', metafields: [mf('custom', 'max_roll_laenge_cm', '2000')] },
};
const massVariante = {
  id: 'gid://shopify/ProductVariant/61140136984910', sku: 'Y-MASS', metafields: [],
  product: { id: 'gid://shopify/Product/16132122575182', handle: 'yasmin-mass', metafields: [mf('custom', 'preis_pro_001_qm', 'true'), mf('custom', 'zuschnitt_von_rolle', 'gid://shopify/Product/16134901629262')] },
};
const yTeppich = (masse = '200 × 300 cm', menge = 600) => ({ id: 't', sku: 'Y-MASS', quantity: menge, variant: massVariante, customAttributes: [
  { key: 'Maße', value: masse }, { key: '_Gruppe', value: 'Y1' }, { key: '_Zuschnitt aus Rolle', value: '400 cm' }, { key: '_Rollenzuschnitt', value: '200' }] });
const yKomponente = (menge = 8) => ({ id: 'k', sku: 'Y-ROLLE', quantity: menge, variant: rolleVariante, customAttributes: [],
  lineItemGroup: { id: 'gid://shopify/LineItemGroup/1', title: 'Zuschnitt von der Rolle – Passion Yasmin Anthrazit', quantity: 1, customAttributes: [] } });
const aufloesen = (zeilen) => zeilen.map(li => resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: zeilen }));

test('Rollenbestand: Komponente ist Bestandsabgang, Teppich mit passendem Abgang ist ok', () => {
  const [t, k] = aufloesen([yTeppich(), yKomponente(8)]);
  assert.equal(k.masspruefung.status, 'bestand');
  assert.match(k.masspruefung.hinweis, /nicht separat zuschneiden/);
  assert.deepEqual(k.bundle, { titel: 'Zuschnitt von der Rolle – Passion Yasmin Anthrazit', menge: 1, bestandsabgang: true });
  assert.equal(t.masspruefung.status, 'ok');
  assert.match(t.masspruefung.hinweis, /8 m² abgebucht/);
  assert.equal(t.bundle, null);
});

test('Rollenbestand: 2,5 x 7 m braucht 28, 201 x 301 braucht 9 Einheiten', () => {
  assert.equal(aufloesen([yTeppich('250 × 700 cm', 1750), yKomponente(28)])[0].masspruefung.status, 'ok');
  assert.equal(aufloesen([yTeppich('250 × 700 cm', 1750), yKomponente(27)])[0].masspruefung.status, 'abweichung');
  assert.equal(aufloesen([yTeppich('201 × 301 cm', 606), yKomponente(9)])[0].masspruefung.status, 'ok');
});

test('Rollenbestand: fehlende oder zu kleine Komponente ist eine Abweichung', () => {
  const [ohne] = aufloesen([yTeppich()]);
  assert.equal(ohne.masspruefung.status, 'abweichung');
  assert.match(ohne.masspruefung.hinweis, /noetig 8 m², abgebucht 0/);
  assert.equal(aufloesen([yTeppich(), yKomponente(7)])[0].masspruefung.status, 'abweichung');
});

test('Rollenbestand 0,57 EUR: eine Einheit im Zuschnitt ist ok, zwei oder ohne Kennzeichen nicht', () => {
  const mitKennz = (menge) => { const t = yTeppich('200 × 300 cm', menge); t.customAttributes = [...t.customAttributes, { key: '_Einheit im Zuschnitt', value: '1' }]; return t; };
  assert.equal(aufloesen([mitKennz(599), yKomponente(8)])[0].masspruefung.status, 'ok');
  assert.equal(aufloesen([mitKennz(598), yKomponente(8)])[0].masspruefung.status, 'abweichung');
  assert.equal(aufloesen([yTeppich('200 × 300 cm', 599), yKomponente(8)])[0].masspruefung.status, 'abweichung');
  // Kennzeichen ohne Zuschnitt: Rollenpruefung meldet weiter.
  assert.equal(aufloesen([mitKennz(599)])[0].masspruefung.status, 'abweichung');
});

test('Rollenbestand: Teppich nach Mass ohne Verweis bleibt bei der Flaechenpruefung', () => {
  const normal = { ...yTeppich(), variant: { ...massVariante, product: { ...massVariante.product, metafields: [mf('custom', 'preis_pro_001_qm', 'true')] } } };
  const r = resolveLineItem({ lineItem: normal, variant: normal.variant, alleZeilen: [normal] });
  assert.equal(r.masspruefung.status, 'ok');
  assert.equal(r.masspruefung.hinweis, undefined);
});

const gerichtet = (masse = '200 × 300 cm') => {
  const t = yTeppich(masse);
  return { ...t, variant: { ...massVariante, product: { ...massVariante.product, metafields: [...massVariante.product.metafields, mf('custom', 'rollenzuschnitt_richtung', 'laengs')] } } };
};
const gerichteteKomponente = (menge) => ({ ...yKomponente(menge), lineItemGroup: { ...yKomponente().lineItemGroup, productId: 'gid://shopify/Product/16134901629262' } });

test('Gerichteter Rollenbestand: 2 x 3 m braucht 12 m², zu kleine gedrehte Komponente warnt', () => {
  assert.equal(aufloesen([gerichtet(), gerichteteKomponente(12)])[0].masspruefung.status, 'ok');
  assert.equal(aufloesen([gerichtet(), gerichteteKomponente(8)])[0].masspruefung.status, 'abweichung');
  assert.equal(aufloesen([gerichtet('500 × 300 cm'), gerichteteKomponente(12)])[0].masspruefung.status, 'unlesbar');
});

test('Gerichteter Rollenbestand: Komponenten fremder Quellen und unbekannte Parent-Zuordnung gleichen keine Fehlmenge aus', () => {
  const fremd = { ...gerichteteKomponente(4), lineItemGroup: { ...gerichteteKomponente(4).lineItemGroup, productId: 'gid://shopify/Product/fremd' } };
  assert.equal(aufloesen([gerichtet(), gerichteteKomponente(8), fremd])[0].masspruefung.status, 'abweichung');
  assert.notEqual(aufloesen([gerichtet(), yKomponente(12)])[0].masspruefung.status, 'ok');
});

test('Gemischte alte und gerichtete Quellen werden auch am Altangebot getrennt geprüft', () => {
  const neu = gerichtet();
  neu.variant = { ...neu.variant, product: { ...neu.variant.product, metafields: [...neu.variant.product.metafields.filter(f => f.key !== 'zuschnitt_von_rolle'), mf('custom', 'zuschnitt_von_rolle', 'gid://shopify/Product/neu')] } };
  const k5 = { ...gerichteteKomponente(15), variant: { ...rolleVariante, metafields: [mf('custom', 'rollenbreite', '5.0')] }, lineItemGroup: { ...gerichteteKomponente(15).lineItemGroup, productId: 'gid://shopify/Product/neu' } };
  const falsch = aufloesen([yTeppich(), gerichteteKomponente(5), neu, k5]);
  assert.equal(falsch[0].masspruefung.status, 'abweichung');
  assert.equal(falsch[2].masspruefung.status, 'ok');
  const korrekt = aufloesen([k5, yTeppich(), gerichteteKomponente(8), neu]);
  assert.equal(korrekt[1].masspruefung.status, 'ok');
  assert.equal(korrekt[3].masspruefung.status, 'ok');
});

test('Rollenbestand: Komponente eines anderen Bundles bleibt normale Position', () => {
  const fremd = { id: 'f', sku: 'SET-1', quantity: 2, customAttributes: [],
    variant: { id: 'gid://shopify/ProductVariant/1', sku: 'SET-1', metafields: [], product: { id: 'gid://shopify/Product/1', handle: 'kleber', metafields: [] } },
    lineItemGroup: { id: 'gid://shopify/LineItemGroup/2', title: 'Verlegeset', quantity: 1, customAttributes: [] } };
  const r = resolveLineItem({ lineItem: fremd, variant: fremd.variant, alleZeilen: [fremd] });
  assert.notEqual(r.masspruefung.status, 'bestand');
  assert.equal(r.bundle.bestandsabgang, false);
});

test('grosshaendlerId: der Zusatz "ungekettelt" im Artikeltext widerspricht nie der Kundenbestellung', () => {
  const g = grosshaendlerId({ produktMetafelder: { grosshandel: { sku: 'Testlinie 1234 (Test) ungekettelt' } } });
  assert.deepEqual(g, { id: 'Testlinie 1234 (Test)', quelle: 'grosshandel.sku' });
  // Nur der Zusatz faellt weg, und ein Feld ohne Inhalt danach gilt als leer.
  assert.equal(grosshaendlerId({ variantMetafelder: { einkauf: { artikelnummer: 'ABC_1' } } }).id, 'ABC_1');
  assert.equal(grosshaendlerId({ variantMetafelder: { einkauf: { artikelnummer: 'Ungekettelt' } }, produktMetafelder: { grosshandel: { sku: 'XY' } } }).id, 'XY');
});

test('Masspruefung: Kettelkante neuer Formen rechnet mit ihrer echten Kante', () => {
  const kante = (form, masse, quantity) => masspruefung({
    props: { 'Kante umlaufend': 'x', _Gruppe: 'F' }, quantity, hundertstel: false,
    alleZeilen: [{ properties: [{ key: 'Maße', value: masse }, { key: 'Form', value: form }, { key: '_Gruppe', value: 'F' }] }],
  });
  // Oval mit geraden Seiten 200 x 300: 2 x 100 + pi x 200 = 828 (floor, 1 cm Spiel).
  for (const form of ['Oval mit geraden Seiten', 'Oval gerade']) {
    assert.equal(kante(form, '200 × 300 cm', 828).status, 'ok', form);
    assert.equal(kante(form, '300 × 200 cm', 827).status, 'ok', form);
    assert.equal(kante(form, '200 × 300 cm', 826).status, 'abweichung', form);
  }
  // Halbrund: Bogen pi x d / 2 plus gerade Seite d.
  assert.equal(kante('Halbrund', '200 × 100 cm', 514).status, 'ok');
  assert.equal(kante('Halbrund', '200 × 100 cm', 512).status, 'abweichung');
  assert.equal(kante('Halbrund', '199 × 100 cm', 512).status, 'ok');
  assert.equal(kante('Halbrund', '199 × 100 cm', 509).status, 'abweichung');
  // Echte Umfaenge wie im Rechenkern, ganzzahlig wie die Mail (1 cm Spiel).
  for (const [form, soll] of [['Viertelkreis', 714], ['Sechseck', 600], ['Achteck', 662]]) {
    assert.equal(kante(form, '200 × 200 cm', soll).status, 'ok', form);
    assert.equal(kante(form, '200 × 200 cm', soll - 1).status, 'ok', `${form} 1 cm Spiel`);
    assert.equal(kante(form, '200 × 200 cm', soll - 2).status, 'abweichung', form);
  }
  assert.equal(kante('Dreieck', '200 × 300 cm', 860).status, 'ok');
  assert.equal(kante('Dreieck', '200 × 300 cm', 858).status, 'abweichung');
  assert.equal(kante('Abgerundete Ecken', '200 × 300 cm', 1000).status, 'ok', 'ohne Eckradius wie Rechteck');
  assert.equal(kante('Abgerundete Ecken', '200 × 300 cm', 998).status, 'abweichung');
  const ecke = (quantity) => masspruefung({
    props: { 'Kante umlaufend': 'x', _Gruppe: 'F' }, quantity, hundertstel: false,
    alleZeilen: [{ properties: [{ key: 'Maße', value: '200 × 300 cm' }, { key: 'Form', value: 'Abgerundete Ecken' }, { key: 'Eckradius', value: '30 cm' }, { key: '_Gruppe', value: 'F' }] }],
  });
  assert.equal(ecke(948).status, 'ok');
  assert.equal(ecke(946).status, 'abweichung');
});

// --- Formzuschlag: erwarteter Betrag aus service.formzuschlag, Massen und Originalpreisen ---

const geld = (euro) => ({ shopMoney: { amount: String(euro), currencyCode: 'EUR' } });
const fzVariante = (regel, updatedAt = '2026-11-01T00:00:00Z') => ({
  id: 'gid://shopify/ProductVariant/7', sku: 'T-MASS', metafields: [],
  product: { id: 'gid://shopify/Product/7', handle: 'test-teppich-nach-mass', metafields: [mf('custom', 'preis_pro_001_qm', 'true'), ...(regel === undefined ? [] : [{ ...mf('service', 'formzuschlag', typeof regel === 'string' ? regel : JSON.stringify(regel)), updatedAt }])] },
});
const fzTeppich = (regel, { form = 'Rund', masse = 'Ø 200 cm', menge = 400, preis = 0.79, extra = [] } = {}) => ({
  id: 't', sku: 'T-MASS', quantity: menge, originalUnitPriceSet: geld(preis), variant: fzVariante(regel),
  customAttributes: [{ key: 'Form', value: form }, { key: 'Maße', value: masse }, { key: '_Gruppe', value: 'F1' }, { key: '_Formzuschlag', value: '1' }, ...extra],
});
const fzKettel = (menge = 628) => ({ id: 'k', sku: 'KETTEL', quantity: menge, originalUnitPriceSet: geld(0.19),
  variant: { id: 'v-k', product: { handle: 'kettelservice', metafields: [] }, metafields: [] },
  customAttributes: [{ key: 'Zu Teppich', value: 'Test' }, { key: 'Kante umlaufend', value: '6,28 m' }, { key: '_Gruppe', value: 'F1' }] });
// Netto nach allen Rabatten wie Shopify (19 %, auf Cent gerundet), ohne entfernte Mengen.
const netto = (bruttoCent) => geld((Math.round(bruttoCent / 1.19) / 100).toFixed(2));
const fzZeile = (menge, gruppe = 'F1', rabattEuro = 0, { aktuell = menge, handle = 'formzuschlag' } = {}) => ({ id: 'z', sku: 'FZ', quantity: menge, currentQuantity: aktuell, originalUnitPriceSet: geld(0.01),
  priceAfterAllDiscountsBeforeTaxesSet: netto(Math.round(aktuell - rabattEuro * 100)),
  variant: { id: 'v-z', product: { handle, metafields: [] }, metafields: [] },
  customAttributes: [{ key: 'Zu Teppich', value: 'Test' }, { key: 'Form', value: 'Rund' }, { key: '_Gruppe', value: gruppe }] });
const fz = (zeilen, bestelltAm = '2026-11-28T10:00:00Z') => resolveLineItem({ lineItem: zeilen[0], variant: zeilen[0].variant, alleZeilen: zeilen, bestelltAm }).formzuschlag;
const ohne = (zeile, ...keys) => ({ ...zeile, customAttributes: zeile.customAttributes.filter(a => !keys.includes(a.key)) });

test('Formzuschlag: ok, fehlt, zu klein - erwartet aus der Regel, nicht aus der Property', () => {
  const regel = { rund_oval: { fest_cent: 4900 } };
  assert.deepEqual(fz([fzTeppich(regel), fzKettel(), fzZeile(4900)]), { status: 'ok', sollCent: 4900, istCent: 4900, bezahltCent: 4900 });
  assert.equal(fz([fzTeppich(regel), fzKettel(), fzZeile(4899)]).status, 'ok', '1 Cent Spiel');
  assert.equal(fz([fzTeppich(regel), fzKettel(), fzZeile(4898)]).status, 'zu-klein');
  assert.equal(fz([fzTeppich(regel), fzKettel()]).status, 'fehlt');
  assert.equal(fz([fzTeppich(regel), fzKettel(), fzZeile(4900, 'F2')]).status, 'fehlt', 'andere Gruppe');
  // _Formzuschlag: '1' an der Hauptzeile zaehlt nicht - erwartet sind 4900.
  assert.equal(fz([fzTeppich(regel), fzZeile(1)]).sollCent, 4900);
});

test('Formzuschlag: Prozent aus Teppich- und Kettelzeile zu Originalpreisen', () => {
  const r = fz([fzTeppich({ rund_oval: { prozent: 10 } }), fzKettel(628), fzZeile(4353)]);
  // (400 x 79 + 628 x 19) x 10 % = 4353,2 -> 4353
  assert.deepEqual(r, { status: 'ok', sollCent: 4353, istCent: 4353, bezahltCent: 4353 });
});

test('Formzuschlag: je lfm aus dem echten Umfang mit Eckradius', () => {
  const t = fzTeppich({ sonder: { je_lfm_cent: 100 } }, { form: 'Abgerundete Ecken', masse: '200 × 300 cm', menge: 600, extra: [{ key: 'Eckradius', value: '30 cm' }] });
  assert.equal(fz([t, fzZeile(948)]).sollCent, 948);
});

test('Formzuschlag: Rechteck, ohne Regel und Anfrageformen ohne Pruefung; ungueltige Regel ist unlesbar', () => {
  assert.equal(fz([fzTeppich({ rund_oval: { fest_cent: 4900 } }, { form: 'Rechteck', masse: '200 × 300 cm', menge: 600 })]), null);
  assert.equal(fz([fzTeppich(undefined)]), null);
  assert.equal(fz([fzTeppich({ sonder: { fest_cent: 900 } })]), null, 'Gruppe ohne Eintrag');
  assert.equal(fz([fzTeppich({ rund_oval: { fest_cent: -5 } })]).status, 'unlesbar');
  assert.equal(fz([fzTeppich('{kaputt')]).status, 'unlesbar');
  // Zuschlagzeile und Kettelzeile selbst werden nicht geprueft.
  const [, k, z] = aufloesen([fzTeppich({ rund_oval: { fest_cent: 4900 } }), fzKettel(), fzZeile(4900)]);
  assert.equal(k.formzuschlag, null);
  assert.equal(z.formzuschlag, null);
});

test('Formzuschlag: Pflicht aus Produktregel und Form - entfernte Kennungen sind "fehlt" (Review PR 2419)', () => {
  const regel = { rund_oval: { fest_cent: 4900 }, sonder: { fest_cent: 900 } };
  // Zuschlagzeile, _Formzuschlag und _Gruppe entfernt, Form und Masse bleiben.
  const t = ohne(fzTeppich(regel), '_Formzuschlag', '_Gruppe');
  assert.deepEqual(fz([t, fzKettel()]), { status: 'fehlt', sollCent: 4900, istCent: 0, bezahltCent: 0 });
  // Zuschlagzeile einer Gruppe deckt eine Hauptzeile ohne _Gruppe nicht.
  assert.equal(fz([t, fzZeile(4900)]).status, 'fehlt');
  // Nur _Formzuschlag entfernt, Zeile weg: fehlt.
  assert.equal(fz([ohne(fzTeppich(regel), '_Formzuschlag')]).status, 'fehlt');
  // Form entfernt: Form aus _Zuschnitt (Lieferschein der Werkstatt).
  const ausZuschnitt = ohne(fzTeppich(regel, { extra: [{ key: '_Zuschnitt', value: 'Test · Grau · Rund · Ø 200 cm · Gekettelt' }] }), 'Form', '_Formzuschlag');
  assert.deepEqual(fz([ausZuschnitt]), { status: 'fehlt', sollCent: 4900, istCent: 0, bezahltCent: 0 });
  // Form entfernt, nur "Ø" im Mass: Sonderform, Betrag nicht bestimmbar - trotzdem fehlt.
  const nurDurchmesser = fz([ohne(fzTeppich(regel), 'Form', '_Formzuschlag')]);
  assert.equal(nurDurchmesser.status, 'fehlt');
  assert.equal(nurDurchmesser.sollCent, null);
  // Eckradius ohne Form: abgerundete Ecken.
  const ecke = ohne(fzTeppich(regel, { masse: '200 × 300 cm', menge: 600, extra: [{ key: 'Eckradius', value: '30 cm' }] }), 'Form');
  assert.equal(fz([ecke]).sollCent, 900);
  // Echtes Rechteck ohne Form-Property bleibt frei.
  assert.equal(fz([ohne(fzTeppich(regel, { masse: '200 × 300 cm', menge: 600 }), 'Form')]), null);
  // Produkt ohne Regel: nichts zu pruefen, auch ohne Kennungen.
  assert.equal(fz([ohne(fzTeppich(undefined), '_Gruppe')]), null);
});

test('Formzuschlag: bezahlt wird nach allen Rabatten gezaehlt (Review PR 2419)', () => {
  const regel = { rund_oval: { fest_cent: 4900 } };
  // 4900 Einheiten, 48 EUR Rabatt darauf: bezahlt 1 EUR.
  assert.deepEqual(fz([fzTeppich(regel), fzZeile(4900, 'F1', 48)]), { status: 'rabattiert', sollCent: 4900, istCent: 4900, bezahltCent: 100 });
  assert.equal(fz([fzTeppich(regel), fzZeile(4900, 'F1', 0.01)]).status, 'ok', '1 Cent Spiel');
  assert.equal(fz([fzTeppich(regel), fzZeile(4900, 'F1', 0.03)]).status, 'rabattiert');
});

test('Formzuschlag: Bestellung vor der Regel nur gegen _Formzuschlag (Review PR 2419)', () => {
  const regel = { rund_oval: { fest_cent: 4900 } };
  const vorher = '2026-10-31T23:59:59Z';
  // _Formzuschlag '1' an der Hauptzeile: Erwartung 1 Cent, nicht die heutige Regel.
  assert.deepEqual(fz([fzTeppich(regel), fzZeile(1)], vorher), { status: 'ok', sollCent: 1, istCent: 1, bezahltCent: 1 });
  assert.equal(fz([fzTeppich(regel)], vorher).status, 'fehlt');
  // Ohne _Formzuschlag: keine Meldung.
  assert.equal(fz([ohne(fzTeppich(regel), '_Formzuschlag')], vorher), null);
  // Ab updatedAt volle Pruefung.
  assert.equal(fz([ohne(fzTeppich(regel), '_Formzuschlag')], '2026-11-01T00:00:00Z').status, 'fehlt');
  // Ohne Bestelldatum oder updatedAt: volle Pruefung.
  assert.equal(fz([ohne(fzTeppich(regel), '_Formzuschlag')], null).status, 'fehlt');
});

test('Formzuschlag: Haupt- und Zuschlagzeile nur nach Produktdaten, nie nach Properties (Review PR 2419, Runde 2)', () => {
  const regel = { rund_oval: { fest_cent: 4900 }, sonder: { fest_cent: 900 } };
  // "Zu Teppich" an der Teppichzeile macht sie nicht zur Servicezeile.
  const getarnt = fzTeppich(regel, { extra: [{ key: 'Zu Teppich', value: 'Test' }] });
  assert.equal(fz([getarnt]).status, 'fehlt');
  assert.equal(fz([getarnt, fzZeile(4900)]).status, 'ok');
  // Nur Zeilen des Serviceprodukts "formzuschlag" decken - eine Fremdzeile mit passenden Properties nicht.
  assert.equal(fz([fzTeppich(regel), fzZeile(4900, 'F1', 0, { handle: 'kettelservice' })]).status, 'fehlt');
  assert.equal(fz([fzTeppich(regel), fzZeile(4900, 'F1', 0, { handle: 'irgendwas-1-cent' })]).status, 'fehlt');
  // Die Zuschlagzeile zaehlt auch ohne "Form"/"Zu Teppich", wenn sie zur Gruppe gehoert.
  const nackt = { ...fzZeile(4900), customAttributes: [{ key: '_Gruppe', value: 'F1' }] };
  assert.equal(fz([fzTeppich(regel), nackt]).status, 'ok');
  // Mass entfernt: Sonderform bleibt Pflicht (nicht pruefbar bzw. fehlt), nie null.
  assert.equal(fz([ohne(fzTeppich(regel), 'Maße')]).status, 'fehlt');
  assert.equal(fz([ohne(fzTeppich(regel), 'Maße'), fzZeile(4900)]).status, 'unlesbar');
  assert.equal(fz([ohne(fzTeppich(regel), 'Maße', 'Form', '_Formzuschlag')]).status, 'fehlt', 'nichts mehr erkennbar');
  // Anfrageform (nie im Warenkorb) als Tarnung: fehlt.
  assert.equal(fz([fzTeppich(regel, { form: 'Skizze' })]).status, 'fehlt');
  // Zwei Teppiche in derselben Gruppe teilen sich eine Zuschlagzeile nicht.
  const zweiter = { ...fzTeppich(regel), id: 't2' };
  assert.equal(fz([fzTeppich(regel), zweiter, fzZeile(4900)]).status, 'unlesbar');
  // Prozentbasis: nur die Kettelzeile des Serviceprodukts kettelservice.
  const fremdeKante = { ...fzKettel(628), variant: { id: 'v-x', product: { handle: 'irgendwas', metafields: [] }, metafields: [] } };
  assert.equal(fz([fzTeppich({ rund_oval: { prozent: 10 } }), fremdeKante, fzZeile(3160)]).sollCent, 3160);
});

test('Formzuschlag: aktuelle Mengen - entfernte oder erstattete Zeilen zaehlen nicht (Review PR 2419, Runde 2)', () => {
  const regel = { rund_oval: { fest_cent: 4900 } };
  // Zuschlagzeile entfernt (currentQuantity 0): fehlt.
  assert.equal(fz([fzTeppich(regel), fzZeile(4900, 'F1', 0, { aktuell: 0 })]).status, 'fehlt');
  assert.equal(fz([fzTeppich(regel), fzZeile(4900, 'F1', 0, { aktuell: 4000 })]).status, 'zu-klein');
  // Teppich selbst entfernt: nichts zu pruefen.
  assert.equal(fz([{ ...fzTeppich(regel), currentQuantity: 0 }]), null);
  // Prozentbasis aus aktuellen Mengen der Kettelzeile.
  const kette = { ...fzKettel(628), currentQuantity: 0 };
  assert.equal(fz([fzTeppich({ rund_oval: { prozent: 10 } }), kette, fzZeile(3160)]).sollCent, 3160);
});

test('Formzuschlag: bezahlt aus Netto nach Rabatt x 1,19 - korrekt bezahlte Betraege melden nie (Review PR 2419, Runde 2)', () => {
  // Jeder Bruttobetrag bis 2000 EUR, netto auf Cent gerundet, ergibt zurueckgerechnet hoechstens 1 Cent weniger.
  for (let brutto = 1; brutto <= 200000; brutto++) {
    const r = fz([fzTeppich({ rund_oval: { fest_cent: brutto } }), fzZeile(brutto)]);
    if (r.status !== 'ok') assert.fail(`${brutto} Cent: ${r.status} (bezahlt ${r.bezahltCent})`);
  }
  for (const b of [6900, 98765]) assert.equal(fz([fzTeppich({ rund_oval: { fest_cent: b } }), fzZeile(b)]).bezahltCent >= b - 1, true);
  // Echter Rabatt faellt auf.
  assert.equal(fz([fzTeppich({ rund_oval: { fest_cent: 4900 } }), fzZeile(4900, 'F1', 0.03)]).status, 'rabattiert');
});

test('Teppich nach Mass: 440 × 440 cm nimmt die 500-cm-Rolle des Teppichbodens samt Artikel (#1284)', () => {
  const rollen = [
    { rolleCm: 400, einkauf: { artikelnummer: 'TEPRIVAO4_095', procurement_id: 'TP-A-TEPRIVAO4-95-400' } },
    { rolleCm: 500, einkauf: { artikelnummer: 'TEPRIVAO5_095', procurement_id: 'TP-A-TEPRIVAO5-95-500', lieferant_url: 'https://lieferant-a.example/500' } },
  ];
  const variant = {
    id: 'gid://shopify/ProductVariant/9', title: 'Grau Hell',
    metafields: [mf('einkauf', 'artikelnummer', 'TEPRIVAO4_095'), mf('einkauf', 'procurement_id', 'TP-A-TEPRIVAO4-95-400')],
    product: { id: 'gid://shopify/Product/9', handle: 'x-teppich-nach-mass', metafields: [], basisRollen: rollen },
  };
  const zeile = masse => ({ quantity: 1, customAttributes: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Maße', value: masse }] });
  const gross = resolveLineItem({ lineItem: zeile('440 × 440 cm'), variant });
  assert.equal(gross.eingaben.ausRolleCm, 500);
  assert.equal(gross.grosshaendlerId, 'TEPRIVAO5_095');
  assert.equal(gross.einkauf.procurement_id, 'TP-A-TEPRIVAO5-95-500');
  assert.equal(gross.einkauf.lieferant_url, 'https://lieferant-a.example/500');
  // Passt es in 400 cm (inkl. 3 cm Puffer), bleibt es bei der schmalen Rolle und ihrem Artikel.
  const klein = resolveLineItem({ lineItem: zeile('300 × 600 cm'), variant: { ...variant, product: { ...variant.product, basisRollen: rollen } } });
  assert.equal(klein.eingaben.ausRolleCm, 400);
  assert.equal(klein.grosshaendlerId, 'TEPRIVAO4_095');
  // Zu breit fuer jede Rolle: breiteste Rolle, die Bestellmail meldet dann "passt nicht".
  assert.equal(resolveLineItem({ lineItem: zeile('600 × 600 cm'), variant }).eingaben.ausRolleCm, 500);
});

test('Teppich nach Mass: Rolle ohne Artikelnummer wird nie gewaehlt (Codex-Review PR 2809)', () => {
  const variant = {
    id: 'v', title: 'Grau', metafields: [mf('einkauf', 'artikelnummer', 'A4')],
    product: { id: 'p', handle: 'h', metafields: [], basisRollen: [{ rolleCm: 400, einkauf: { artikelnummer: 'A4' } }, { rolleCm: 500, einkauf: { procurement_id: 'X' } }] },
  };
  const r = resolveLineItem({ lineItem: { quantity: 1, customAttributes: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Maße', value: '440 × 440 cm' }] }, variant });
  assert.equal(r.eingaben.ausRolleCm, 400);
  assert.equal(r.grosshaendlerId, 'A4');
});

test('Teppich nach Mass: Rollenwechsel ersetzt alle Einkaufsfelder, Puffer nur beim Ketteln (Codex-Review PR 2809, Runde 2)', () => {
  const variant = {
    id: 'v', title: 'Grau',
    metafields: [mf('einkauf', 'artikelnummer', 'A4'), mf('einkauf', 'procurement_id', 'PID-400'), mf('einkauf', 'lieferant_produktname', 'Testboden 400 cm')],
    product: { id: 'p', handle: 'h', metafields: [], basisRollen: [{ rolleCm: 400, einkauf: { artikelnummer: 'A4' } }, { rolleCm: 500, einkauf: { artikelnummer: 'A5' } }] },
  };
  const zeile = (masse, einfassung) => ({ quantity: 1, customAttributes: [{ key: 'Einfassung', value: einfassung }, { key: 'Maße', value: masse }] });
  const r = resolveLineItem({ lineItem: zeile('440 × 440 cm', 'Gekettelt'), variant });
  assert.equal(r.grosshaendlerId, 'A5');
  assert.equal(r.einkauf.procurement_id, UNGEKLAERT);
  assert.equal(r.einkauf.lieferant_produktname, UNGEKLAERT);
  // 398 cm ohne Kettelung passt in 400 cm; gekettelt (398 + 3) nicht.
  assert.equal(resolveLineItem({ lineItem: zeile('398 × 450 cm', 'ohne Einfassung'), variant }).eingaben.ausRolleCm, 400);
  assert.equal(resolveLineItem({ lineItem: zeile('398 × 450 cm', 'Gekettelt'), variant }).eingaben.ausRolleCm, 500);
});

test('Rollenwechsel: gleiche Artikelnummer uebernimmt trotzdem die Rollenidentitaet (Issue 2811, 1)', () => {
  const variant = {
    id: 'v', title: 'Grau',
    metafields: [mf('einkauf', 'artikelnummer', 'A4'), mf('einkauf', 'procurement_id', 'PID-ALT'), mf('einkauf', 'lieferant_produktname', 'Alt 400 cm')],
    product: { id: 'p', handle: 'h', metafields: [], basisRollen: [{ rolleCm: 400, einkauf: { artikelnummer: 'A4' } }, { rolleCm: 500, einkauf: { artikelnummer: 'A4', procurement_id: 'PID-500', lieferant_produktname: 'Neu 500 cm' } }] },
  };
  const r = resolveLineItem({ lineItem: { quantity: 1, customAttributes: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Maße', value: '440 × 440 cm' }] }, variant });
  assert.equal(r.eingaben.ausRolleCm, 500);
  assert.equal(r.einkauf.procurement_id, 'PID-500');
  assert.equal(r.einkauf.lieferant_produktname, 'Neu 500 cm');
});

test('Rollenwechsel behaelt den Lieferanten, der nur aus lieferant_a_artikelnummer kam (Issue 2811, 2)', () => {
  const variant = {
    id: 'v', title: 'Grau',
    metafields: [mf('lieferant', 'lieferant_a_artikelnummer', 'A4')],
    product: { id: 'p', handle: 'h', metafields: [], basisRollen: [{ rolleCm: 400, einkauf: { artikelnummer: 'A4' } }, { rolleCm: 500, einkauf: { artikelnummer: 'A5' } }] },
  };
  const r = resolveLineItem({ lineItem: { quantity: 1, customAttributes: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Maße', value: '440 × 440 cm' }] }, variant });
  assert.equal(r.grosshaendlerId, 'A5');
  assert.equal(lieferantFuer({ einkauf: r.einkauf, grosshaendlerIdQuelle: r.grosshaendlerIdQuelle }, {}), 'A');
});

test('Wunschmass-Pauschale mit "Maße" ist keine Hauptzeile: Masspruefung bleibt leer', () => {
  const attrs = [{ key: 'Zu Teppich', value: 'Testteppich' }, { key: 'Farbe', value: 'Sand' }, { key: 'Maße', value: '200 × 300 cm' }, { key: '_Gruppe', value: 'W1' }];
  const variante = (handle) => ({ id: 'v', sku: 'TEST-PAUSCH', metafields: [], product: { id: 'p', handle, metafields: [] } });
  const pauschale = { id: 'wp', sku: 'TEST-PAUSCH', quantity: 1, customAttributes: attrs, variant: variante('wunschmass-pauschale') };
  const r = resolveLineItem({ lineItem: pauschale, variant: pauschale.variant, alleZeilen: [pauschale] });
  assert.deepEqual(r.masspruefung, { status: '', soll: 0, einheit: '', ist: 1 });
  // Erkannt nur am Produkt: dieselben Properties an einem anderen Produkt werden weiter geprueft.
  const fremd = { ...pauschale, variant: variante('anderes-produkt') };
  assert.equal(resolveLineItem({ lineItem: fremd, variant: fremd.variant, alleZeilen: [fremd] }).masspruefung.status, 'abweichung');
});
