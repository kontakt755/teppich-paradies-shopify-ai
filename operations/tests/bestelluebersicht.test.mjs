import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { ausfuehrungFuer, aufbereiten, idZuKlaeren, mengeZuKlaeren, renderHtml, kopierText, adminLink, istOffen, lieferantFuer, einkaufsmenge } from '../lib/bestelluebersicht.mjs';
import { argumente, pruefeAusgabe, ladeExport, STANDARD_AUSGABE } from '../scripts/bestelluebersicht.mjs';
import { UNGEKLAERT } from '../lib/umrechnung.mjs';
import { bestellmail, pruefeStammdaten } from '../lib/lieferanten.mjs';
import { bestellliste } from '../lib/bestellliste.mjs';
import { leiteTodosAb } from '../../docs/ai-dashboard/lib/todos.mjs';

// Nur synthetische Testdaten: erfundene Artikel, keine Kunden, Lieferanten als A/B.
const mf = (namespace, key, value) => ({ namespace, key, value });

function zeile({ id, sku, title, variantTitle = null, quantity = 1, attrs = [], einkauf = [], lieferant = [], custom = [], gh = null, handle = 'testprodukt', variant = true }) {
  return {
    id: `gid://shopify/LineItem/${id}`, sku, title, variantTitle, quantity, currentQuantity: quantity, unfulfilledQuantity: quantity,
    customAttributes: attrs,
    variant: variant ? {
      id: `gid://shopify/ProductVariant/${id}`, sku, title: variantTitle ?? 'Default Title',
      metafields: { nodes: einkauf.map(([k, v]) => mf('einkauf', k, v)) },
      lieferant: { nodes: lieferant.map(([k, v]) => mf('lieferant', k, v)) },
      product: {
        id: `gid://shopify/Product/${id}`, handle, title,
        metafields: { nodes: custom.map(([k, v]) => mf('custom', k, v)) },
        grosshandel: { nodes: gh ? [mf('grosshandel', 'sku', gh)] : [] },
      },
    } : null,
  };
}

function bestellung(nr, zeilen, extra = {}) {
  return {
    id: `gid://shopify/Order/9000${nr}`, name: `#T${nr}`, createdAt: '2026-01-05T10:00:00Z', cancelledAt: null,
    displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [],
    lineItems: { nodes: zeilen }, ...extra,
  };
}

const paket = zeile({ id: 1, sku: 'TEST-PAKET-1', title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 3,
  einkauf: [['lieferant', 'B'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']],
  lieferant: [['lieferant_b_artikelnummer', 'B-4711']], custom: [['qm_pro_paket', '2,2']] });
const rolle = zeile({ id: 2, sku: 'TEST-ROLLE-1', title: 'Testboden Rolle', variantTitle: '400 cm', quantity: 1102,
  attrs: [{ key: 'Ihre Breite', value: '365 cm' }, { key: 'Aus Rolle', value: '400 cm' }, { key: 'Gewünschte Länge', value: '302 cm' }],
  lieferant: [['lieferant_a_artikelnummer', 'A-0815'], ['bevorzugt', 'a']], custom: [['rollenbreite', '4'], ['preis_pro_001_qm', 'true']] });
const ohneStamm = zeile({ id: 3, sku: 'TEST-FREI', title: 'Testteppich ohne Stammdaten', variantTitle: 'Grau', gh: 'GH-TEXT-1' });
const nichts = zeile({ id: 4, sku: 'TEST-LEER', title: 'Testartikel leer', variantTitle: 'Blau' });
const geloescht = zeile({ id: 5, sku: null, title: 'Alter Testartikel', variantTitle: 'x', variant: false });
const musterM = zeile({ id: 6, sku: 'M-TESTROLLE_1', title: 'Muster Testboden', variantTitle: 'Taupe', handle: 'muster-testboden',
  attrs: [{ key: '_Muster_ID', value: 'testboden--taupe' }, { key: '_Quellvariante_ID', value: '777' }], gh: 'Musterplatzhalter' });
const musterFrei = zeile({ id: 7, sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', handle: 'kostenloses-muster',
  attrs: [{ key: 'Produkt', value: 'Testteppich Nord' }, { key: 'Farbe', value: 'Sand' }], gh: 'Muster - siehe Bestellung' });

const quellvariante = {
  id: 'gid://shopify/ProductVariant/777', sku: 'TESTROLLE_1', title: 'Taupe / 400cm',
  metafields: { nodes: [] }, lieferant: { nodes: [mf('lieferant', 'lieferant_a_artikelnummer', 'A-9999')] },
  product: { id: 'gid://shopify/Product/77', handle: 'testboden', title: 'Testboden', grosshandel: { nodes: [] } },
};

const daten = {
  orders: [
    bestellung(1, [paket, rolle, musterM], { customAttributes: [{ key: 'Beratung', value: 'Ja' }, { key: 'Telefon', value: '0000 000000' }, { key: 'Verlegung', value: 'Nein' }] }),
    bestellung(2, [ohneStamm, nichts, geloescht, musterFrei], { customAttributes: [{ key: 'Beratung', value: 'Ja' }] }),
    bestellung(3, [zeile({ id: 8, sku: 'TEST-PAKET-1', title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 2,
      einkauf: [['lieferant', 'B'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']],
      lieferant: [['lieferant_b_artikelnummer', 'B-4711']], custom: [['qm_pro_paket', '2,2']] })], { cancelledAt: '2026-01-06T00:00:00Z' }),
  ],
  quellvarianten: [quellvariante],
};

const m = aufbereiten(daten, { jetzt: new Date('2026-01-07T00:00:00Z') });
const pos = name => m.auftraege.flatMap(a => a.positionen).find(p => p.sku === name || p.titel === name);

test('Grosshaendler-ID-Kaskade aus resolve.mjs: lieferant.* vor grosshandel.sku', () => {
  assert.equal(pos('TEST-PAKET-1').grosshaendlerId, 'B-4711');
  assert.equal(pos('TEST-ROLLE-1').grosshaendlerId, 'A-0815');
  assert.equal(pos('TEST-FREI').grosshaendlerId, 'GH-TEXT-1');
  assert.equal(pos('TEST-LEER').grosshaendlerId, UNGEKLAERT);
  assert.ok(pos('TEST-LEER').idGrund);
});

test('Lieferant: einkauf.lieferant, sonst Quelle der ID, sonst UNGEKLAERT', () => {
  assert.equal(pos('TEST-PAKET-1').lieferant, 'B');
  assert.equal(pos('TEST-ROLLE-1').lieferant, 'A');
  assert.equal(pos('TEST-FREI').lieferant, UNGEKLAERT);
  assert.equal(lieferantFuer({ einkauf: {}, grosshaendlerIdQuelle: null }, { lieferant: { bevorzugt: 'Klarname' } }), UNGEKLAERT);
});

// Aus den Altfeldern zaehlt nur a; jedes andere Altfeld ist ungeklaert statt geraten.
const ANDERE = [...'bcdefghijklmnopqrstuvwxyz'];
const lieferantAus = (quelle, bevorzugt) => lieferantFuer({ einkauf: {}, grosshaendlerIdQuelle: quelle }, { lieferant: { bevorzugt } });

test('Altfelder ohne einkauf.lieferant: nur a ergibt einen Lieferanten, jedes andere Altfeld bleibt ungeklaert', () => {
  for (const wert of ['a', 'A', ' a ']) assert.equal(lieferantAus(null, wert), 'A');
  assert.equal(lieferantAus('lieferant.lieferant_a_artikelnummer', null), 'A');
  assert.equal(lieferantAus(null, null), UNGEKLAERT);
  for (const x of ANDERE) {
    const quelle = `lieferant.lieferant_${x}_artikelnummer`;
    assert.equal(lieferantAus(null, x), UNGEKLAERT, `bevorzugt ${x}`);
    assert.equal(lieferantAus('grosshandel.sku', x), UNGEKLAERT, `bevorzugt ${x}, fremde Quelle`);
    // Die Artikelnummer entscheidet vor bevorzugt.
    assert.equal(lieferantAus(quelle, 'a'), UNGEKLAERT, `Quelle ${x}`);
    assert.equal(lieferantAus('lieferant.lieferant_a_artikelnummer', x), 'A', `Quelle a, bevorzugt ${x}`);
  }
});

test('einkauf.lieferant geht jedem Altfeld vor', () => {
  for (const k of ['A', 'B', 'C', 'D', 'E']) for (const x of ['a', ...ANDERE]) {
    const quelle = `lieferant.lieferant_${x}_artikelnummer`;
    assert.equal(lieferantFuer({ einkauf: { lieferant: k }, grosshaendlerIdQuelle: quelle }, { lieferant: { bevorzugt: x } }), k);
    assert.equal(lieferantFuer({ einkauf: {}, grosshaendlerIdQuelle: quelle }, { einkauf: { lieferant: k }, lieferant: { bevorzugt: x } }), k);
  }
});

test('Altfelder in der ganzen Kette, mit und ohne Rollenwahl: Bestelluebersicht und Bestellmail', () => {
  const rollen = [{ rolleCm: 400, einkauf: { artikelnummer: 'R-400' } }, { rolleCm: 500, einkauf: { artikelnummer: 'R-500' } }];
  const stammdaten = pruefeStammdaten({ version: 1, absender: { firma: 'Testfirma' }, lieferanten: Object.fromEntries(['a', ...ANDERE].map(x => [x.toUpperCase(), { ware: { weg: 'mail', mail: `ware@lieferant-${x}.example` } }])) });
  const jetzt = new Date('2026-01-07T00:00:00Z');
  const kette = (felder, mitRollen) => {
    const li = zeile({ id: 950, sku: 'TEST-ALTFELD', title: 'Testteppich nach Maß', variantTitle: 'Grau',
      attrs: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Maße', value: '440 × 440 cm' }],
      einkauf: [['bestelleinheit', 'lfm'], ['route', 'SUPPLIER_TO_TP']], lieferant: felder, gh: 'GH-TEXT-9' });
    if (mitRollen) li.variant.product.basisRollen = rollen;
    const modell = aufbereiten({ orders: [bestellung(950, [li])] }, { jetzt });
    const [p] = modell.auftraege.flatMap(a => a.positionen);
    assert.equal(p.grosshaendlerId === 'R-500', mitRollen, 'die 500er Rolle ist nur mit Basisrollen gewaehlt');
    const mails = bestellmail({ modell, lieferant: p.lieferant, art: 'ware', stammdaten, jetzt }).mails;
    assert.ok(mails.length, 'die Position bleibt sichtbar');
    return { lieferant: p.lieferant, mails };
  };
  const nurA = [[['lieferant_a_artikelnummer', 'ALT-1']], [['bevorzugt', 'a']]];
  const andere = [
    ...ANDERE.map(x => [['bevorzugt', x]]),
    [['lieferant_b_artikelnummer', 'ALT-1']], [['lieferant_b_artikelnummer', 'ALT-1'], ['bevorzugt', 'a']],
  ];
  for (const mitRollen of [false, true]) {
    for (const felder of nurA) {
      const r = kette(felder, mitRollen);
      assert.equal(r.lieferant, 'A', `${JSON.stringify(felder)}, Rollenwahl ${mitRollen}`);
      assert.ok(r.mails.every(m => m.an === 'ware@lieferant-a.example'));
    }
    for (const felder of andere) {
      const r = kette(felder, mitRollen);
      assert.equal(r.lieferant, UNGEKLAERT, `${JSON.stringify(felder)}, Rollenwahl ${mitRollen}`);
      assert.ok(r.mails.every(m => !m.an), 'kein Empfaenger');
      assert.match(JSON.stringify(r.mails), /Lieferant nicht zugeordnet/);
    }
  }
});

test('Einkaufsmenge ueber umrechnung.mjs, sonst UNGEKLAERT - nie geraten', () => {
  const p = pos('TEST-PAKET-1').bestellmenge;
  assert.equal(p.menge, 3);
  assert.equal(p.einheit, 'paket');
  assert.match(p.text, /6,60 m²/);
  const r = pos('TEST-ROLLE-1').bestellmenge;
  assert.equal(r.menge, 3.02); // 302 cm aus der Rolle 400 cm
  assert.equal(r.einheit, 'lfm');
  assert.match(r.text, /Lieferantenraster ungeklärt/);
  assert.doesNotMatch(r.text, /UNGEKLAERT/, 'kein interner Marker im angezeigten Text');
  assert.equal(pos('TEST-FREI').bestellmenge.menge, UNGEKLAERT);
  assert.match(pos('TEST-FREI').bestellmenge.grund, /bestelleinheit/);
  assert.equal(pos('Alter Testartikel').bestellmenge.menge, UNGEKLAERT);
  assert.equal(pos('Alter Testartikel').idGrund, 'Variante geloescht');
});

test('Muster werden getrennt gefuehrt; ID kommt aus der Quellvariante', () => {
  const mm = pos('M-TESTROLLE_1');
  assert.equal(mm.istMuster, true);
  assert.equal(mm.grosshaendlerId, 'A-9999');
  assert.equal(mm.lieferant, 'A');
  const mf2 = pos('TP-MUSTER-000');
  assert.equal(mf2.istMuster, true);
  assert.equal(mf2.grosshaendlerId, UNGEKLAERT, 'Platzhalter aus grosshandel.sku ist keine ID');
  assert.equal(mf2.titel, 'Muster: Testteppich Nord');
  assert.equal(mf2.farbe, 'Sand');
  assert.equal(m.zahlen.muster, 2);
  assert.ok(m.gruppen.every(g => g.positionen.every(p => !p.istMuster)));
});

test('Stornierte Bestellungen erscheinen nicht in der Einkaufsliste', () => {
  assert.equal(istOffen(daten.orders[2]), false);
  assert.equal(istOffen({ displayFulfillmentStatus: 'FULFILLED' }), false);
  assert.equal(istOffen({ displayFulfillmentStatus: 'PARTIALLY_FULFILLED' }), true);
  // In Shopify archiviert ohne Versand = abgehakt (Inhaber 2026-10-21)
  assert.equal(istOffen({ displayFulfillmentStatus: 'UNFULFILLED', closedAt: '2026-10-20T10:00:00Z' }), false);
  const b = m.gruppen.find(g => g.lieferant === 'B');
  assert.equal(b.positionen.length, 1);
  assert.equal(b.positionen[0].orderName, '#T1');
  assert.equal(m.zahlen.offeneAuftraege, 2);
});

test('Gruppierung ueber einkauf.gruppieren; UNGEKLAERT-Gruppe zuletzt', () => {
  assert.deepEqual(m.gruppen.map(g => g.lieferant), ['A', 'B', UNGEKLAERT]);
  assert.equal(m.gruppen.at(-1).positionen.length, 3);
});

test('Ampel und Checks je Auftrag', () => {
  const [a1, a2, a3] = m.auftraege;
  assert.equal(a1.checks.beratung, 'Ja');
  assert.equal(a1.checks.telefon, 'vorhanden');
  assert.equal(a1.checks.verlegung, 'Nein');
  assert.equal(a1.ampel, 'gelb');
  assert.equal(a2.ampel, 'rot');
  assert.ok(a2.hinweise.some(h => /keine Telefonnummer/.test(h)));
  assert.ok(a2.hinweise.some(h => /ohne Großhändler-ID/.test(h)));
  assert.equal(a3.ampel, 'grau');
  assert.equal(a1.adminUrl, 'https://admin.shopify.com/store/sjjyq1-6w/orders/90001');
  assert.equal(adminLink('gid://shopify/Order/123'), 'https://admin.shopify.com/store/sjjyq1-6w/orders/123');
});

test('Kopiertext je Lieferant ist Klartext mit ID, Menge und Bestellnummer', () => {
  const t = kopierText(m.gruppen.find(g => g.lieferant === 'B'));
  assert.equal(t, 'Bestellung Lieferant B (SUPPLIER_TO_TP)\n1. B-4711 | Testdiele Eiche | Natur | 3 Paket(e) = 6,60 m² | Kd.-Best. #T1');
  assert.match(m.gruppen.at(-1).text, /UNGEKLAERT \(Kunde: 1 Stk\.\)/);
});

test('Zahlen', () => {
  assert.deepEqual(m.zahlen, { auftraege: 3, offeneAuftraege: 2, positionen: 8, ohneId: 3, mengeUngeklaert: 3, zuBestellen: 5, muster: 2, testbestellungen: 0 });
});

test('Testbestellungen (Tag TESTBESTELLUNG oder test=true) landen getrennt und zaehlen nirgends mit', () => {
  const echte = bestellung(1, [paket], { customAttributes: [] });
  const testTag = bestellung(2, [rolle], { tags: ['TESTBESTELLUNG'], customAttributes: [] });
  const testFeld = bestellung(3, [paket], { test: true, customAttributes: [] });
  const testKleingeschrieben = bestellung(4, [paket], { tags: ['testbestellung'], customAttributes: [] });
  const modell = aufbereiten({ orders: [echte, testTag, testFeld, testKleingeschrieben] });

  assert.equal(modell.auftraege.length, 1);
  assert.equal(modell.auftraege[0].name, '#T1');
  assert.equal(modell.testauftraege.length, 3);
  assert.ok(modell.testauftraege.every(a => a.testbestellung === true));
  assert.ok(modell.auftraege.every(a => a.testbestellung === false));

  // Zahlen zaehlen nur die echte Bestellung.
  assert.equal(modell.zahlen.auftraege, 1);
  assert.equal(modell.zahlen.testbestellungen, 3);
  assert.equal(modell.zahlen.zuBestellen, 1);

  // Testpositionen erscheinen nicht in den Einkaufsgruppen je Lieferant.
  const alleGruppenPositionen = modell.gruppen.flatMap(g => g.positionen);
  assert.ok(!alleGruppenPositionen.some(p => p.orderName === '#T2'));

  // HTML zeigt einen eigenen eingeklappten Bereich.
  const html = renderHtml(modell);
  assert.match(html, /Testbestellungen \(3\)/);
});

test('details enthaelt Kunde, Adressen, Summen, Beratung, Tags und Positionsdaten', () => {
  const order = bestellung(5, [paket], {
    customer: { displayName: 'Max Mustermann', email: 'max@example.test', phone: '+49 000' },
    email: 'max@example.test', phone: '+49 000',
    shippingAddress: { name: 'Max Mustermann', address1: 'Teststr. 1', zip: '12345', city: 'Teststadt', country: 'Deutschland', phone: '+49 000' },
    billingAddress: { name: 'Max Mustermann', address1: 'Teststr. 1', zip: '12345', city: 'Teststadt', country: 'Deutschland', phone: '+49 000' },
    shippingLine: { title: 'Standardversand' },
    subtotalPriceSet: { shopMoney: { amount: '100.00', currencyCode: 'EUR' } },
    totalShippingPriceSet: { shopMoney: { amount: '5.00', currencyCode: 'EUR' } },
    totalTaxSet: { shopMoney: { amount: '19.00', currencyCode: 'EUR' } },
    totalPriceSet: { shopMoney: { amount: '124.00', currencyCode: 'EUR' } },
    paymentGatewayNames: ['Shopify Payments'],
    note: 'Bitte vorsichtig verpacken',
    tags: ['BERATUNG-NEIN', 'TYP-MUSTER'],
    customAttributes: [{ key: 'Beratung', value: 'Nein' }],
  });
  const modell = aufbereiten({ orders: [order] });
  const d = modell.auftraege[0].details;
  assert.equal(d.kunde.name, 'Max Mustermann');
  assert.equal(d.kunde.email, 'max@example.test');
  assert.equal(d.lieferadresse.ort, 'Teststadt');
  assert.equal(d.versandart, 'Standardversand');
  assert.deepEqual(d.summen.gesamt, { betrag: 124, waehrung: 'EUR' });
  assert.equal(d.zahlungsart, 'Shopify Payments');
  assert.equal(d.notiz, 'Bitte vorsichtig verpacken');
  assert.deepEqual(d.tags, ['BERATUNG-NEIN', 'TYP-MUSTER']);
  assert.equal(d.beratungsangaben.Beratung, 'Nein');
  assert.equal(d.positionen[0].titel, 'Testdiele Eiche');
  assert.equal(d.positionen[0].lieferantenArtikelnummer, 'B-4711');
});

test('HTML: eigenstaendig, deutsch, escaped, mobil', () => {
  const html = renderHtml(aufbereiten({ orders: [bestellung(9, [zeile({ id: 9, sku: 'X', title: '<script>alert(1)</script>', gh: 'G' })])] }));
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="de">/);
  assert.match(html, /name="viewport"/);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!/<(link|script)[^>]+(src|href)=/.test(html), 'keine externen Ressourcen');
  assert.match(html, /Zu bestellen je Lieferant/);
  assert.match(html, /Liste kopieren/);
});

test('CLI: Argumente, Ausgabe nie im Repository, Exportformate', () => {
  assert.equal(argumente(['--input', 'x.json']).output, STANDARD_AUSGABE);
  assert.ok(STANDARD_AUSGABE.startsWith(os.homedir()));
  assert.throws(() => argumente([]), /--input/);
  assert.throws(() => argumente(['--foo']), /Unbekanntes Argument/);
  const repo = path.resolve('/tmp/repo-test');
  assert.throws(() => pruefeAusgabe('/tmp/repo-test/docs/x.html', repo), /Repository/);
  assert.equal(pruefeAusgabe('/tmp/anderswo/x.html', repo), '/tmp/anderswo/x.html');
  assert.equal(ladeExport(JSON.stringify({ data: { orders: { nodes: [{ id: 1 }] } } })).orders.length, 1);
  assert.equal(ladeExport(JSON.stringify([{ id: 1 }])).orders.length, 1);
  assert.throws(() => ladeExport('{}'), /orders/);
});

// Zuschnittbestellungen tragen die Laenge in "Maße" (Breite x Laenge), nicht in
// "Gewuenschte Laenge". Ohne diesen Zweig blieb die Einkaufsmenge UNGEKLAERT,
// obwohl das Mass in der Bestellung steht (belegt an Bestellung #1008).
test('Einkaufsmenge nimmt die Laenge auch aus der Eigenschaft Maße', () => {
  const item = {
    einkauf: { bestelleinheit: 'lfm' },
    produkt: { rollenbreite: 4, preis_pro_001_qm: false, qm_pro_paket: 'UNGEKLAERT' },
    eingaben: { masse: { breiteCm: 250, laengeCm: 350 } },
  };
  const r = einkaufsmenge(item, 1);
  assert.equal(r.einheit, 'lfm');
  assert.notEqual(r.menge, 'UNGEKLAERT');
  assert.match(r.text, /3,5/);
});

test('ohne jede Laengenangabe bleibt es UNGEKLAERT und nennt beide Eigenschaften', () => {
  const r = einkaufsmenge({ einkauf: { bestelleinheit: 'lfm' }, produkt: { rollenbreite: 4 }, eingaben: {} }, 1);
  assert.equal(r.menge, 'UNGEKLAERT');
  assert.match(r.grund, /Gewuenschte Laenge oder Maße/);
});

test('Jede Position traegt den Produkt-Handle fuers Lexikon', () => {
  // Ohne handle bliebe im Dashboard nur die Volltextsuche - der Weg
  // Bestellung -> Originalartikel waere wieder Handarbeit.
  const alle = m.gruppen.flatMap(g => g.positionen);
  assert.ok(alle.length > 0);
  // Einzige Ausnahme: eine Position, deren Variante im Shop geloescht wurde -
  // dort gibt es kein Produkt mehr, auf das das Lexikon zeigen koennte.
  const ohneHandle = alle.filter(p => !p.handle);
  assert.deepEqual(ohneHandle.map(p => p.titel), ['Alter Testartikel']);
  assert.ok(alle.some(p => p.handle === 'testprodukt'));
  // Muster werden getrennt gefuehrt und brauchen den Handle genauso.
  const musterListe = m.musterGruppen.flatMap(g => g.positionen);
  assert.ok(musterListe.length > 0);
  assert.equal(musterListe.find(p => p.sku === 'M-TESTROLLE_1').handle, 'muster-testboden');
});

test('Variante "je lfm": Stueckzahl ist die Laenge, Breite aus dem Variantentitel', async () => {
  const { ausVariantentitel } = await import('../lib/resolve.mjs');
  const { einkaufsmenge } = await import('../lib/bestelluebersicht.mjs');
  assert.deepEqual(ausVariantentitel('2,5 mm, 80 cm breit (je lfm)'), { jeLfm: true, variantBreiteCm: 80 });
  assert.deepEqual(ausVariantentitel('Natur'), { jeLfm: false, variantBreiteCm: null });
  const item = { einkauf: { bestelleinheit: 'lfm' }, produkt: { rollenbreite: 'UNGEKLAERT', qm_pro_paket: 'UNGEKLAERT' }, eingaben: ausVariantentitel('2,5 mm, 80 cm breit (je lfm)') };
  const r = einkaufsmenge(item, 25);
  assert.equal(r.menge, 25);
  assert.equal(r.einheit, 'lfm');
  assert.equal(r.text, '25 lfm · 80 cm breit');
  assert.equal(r.grund, null);
  // Ohne "je lfm" bleibt es ungeklaert - geraten wird nichts.
  assert.equal(einkaufsmenge({ ...item, eingaben: ausVariantentitel('Natur') }, 25).menge, 'UNGEKLAERT');
});

// Teppich nach Mass: der Konfigurator schreibt die Rolle privat als
// "_Zuschnitt aus Rolle", der Kettelservice haengt als eigene Zeile in
// derselben _Gruppe dran (Fall #1031, hier mit erfundenen Daten).
test('Teppich nach Mass: ein Stueck im Fertigmass (keine Rollenrechnung), Kettelservice ist Eigenleistung', () => {
  const teppich = zeile({ id: 41, sku: null, title: 'Testteppich nach Maß', variantTitle: 'Blau', quantity: 336, handle: 'testteppich-nach-mass',
    attrs: [{ key: 'Maße', value: '120 × 280 cm' }, { key: '_Zuschnitt aus Rolle', value: '200 cm' }, { key: '_Gruppe', value: 'g1' }],
    einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-733-120'], ['bestelleinheit', 'lfm'], ['route', 'SUPPLIER_TO_TP']],
    custom: [['preis_pro_001_qm', 'true']] });
  const kettel = zeile({ id: 42, sku: null, title: 'Kettelservice', variantTitle: 'je 0,01 laufender Meter', quantity: 800, handle: 'kettelservice',
    attrs: [{ key: 'Zu Teppich', value: 'Testteppich nach Maß' }, { key: 'Kante umlaufend', value: '8,00 m' }, { key: '_Gruppe', value: 'g1' }] });
  const mm = aufbereiten({ orders: [bestellung(41, [teppich, kettel])] }, { jetzt: new Date('2026-01-07T00:00:00Z') });
  const [t, k] = mm.auftraege[0].positionen;

  // Rollenbreite oder Raummass entscheidet der Lieferant (Inhaber 2026-10-14):
  // die Kettelservice-Zeile derselben _Gruppe macht daraus eine Massanfertigung.
  assert.equal(t.bestellmenge.menge, 1);
  assert.equal(t.bestellmenge.einheit, 'stueck');
  assert.equal(t.bestellmenge.text, '1 Stück nach Maß · 120 × 280 cm');
  assert.ok(!t.ausfuehrung.some(z => /Rolle/.test(z)), t.ausfuehrung.join(' | '));

  assert.equal(k.eigenleistung, true);
  assert.equal(k.menge, 0);
  assert.equal(k.bestellmenge.text, 'Eigenleistung – nichts zu bestellen');
  assert.match(k.kundenmenge, /800/);
  assert.ok(!mm.auftraege[0].hinweise.some(h => /ohne Großhändler-ID/.test(h)), mm.auftraege[0].hinweise.join(' | '));
  assert.equal(mm.zahlen.ohneId, 0);
  assert.equal(mm.zahlen.zuBestellen, 1);
  assert.ok(mm.gruppen.flatMap(g => g.positionen).every(p => p.titel !== 'Kettelservice'));
  assert.match(renderHtml(mm), /Eigenleistung/);
});

test('Massanfertigung: fehlende, nichtpositive und nichtendliche Fertigmasse bleiben ungeklärt', () => {
  const item = { einkauf: { bestelleinheit: 'lfm' }, produkt: { preis_pro_001_qm: true } };
  for (const masse of [
    null, {},
    { breiteCm: 0, laengeCm: 310 }, { breiteCm: 250, laengeCm: 0 },
    { breiteCm: -250, laengeCm: 310 }, { breiteCm: 250, laengeCm: -310 },
    { breiteCm: NaN, laengeCm: 310 }, { breiteCm: 250, laengeCm: NaN },
    { breiteCm: Infinity, laengeCm: 310 }, { breiteCm: 250, laengeCm: -Infinity },
  ]) {
    // Ein vorhandener Rollenbedarf wuerde ohne den Fertigmass-Guard eine
    // bestellbare Ersatzmenge liefern. Er darf fehlende Angaben nicht kaschieren.
    const r = einkaufsmenge({ ...item, eingaben: { masse, rollenbreiteCm: 400, gewuenschteLaengeCm: 310 } }, 775, { massanfertigung: true });
    assert.equal(r.menge, UNGEKLAERT);
    assert.equal(r.einheit, UNGEKLAERT);
    assert.equal(r.text, UNGEKLAERT);
    assert.match(r.grund, /Fertigmaß.*Breite und Länge prüfen/);
  }
});

test('"Aus Rolle" des Rollenrechners geht vor "_Zuschnitt aus Rolle"', () => {
  const z = zeile({ id: 43, sku: 'TEST-ROLLE-2', title: 'Testboden Rolle', quantity: 1,
    attrs: [{ key: 'Aus Rolle', value: '400 cm' }, { key: '_Zuschnitt aus Rolle', value: '200 cm' }, { key: 'Gewünschte Länge', value: '150 cm' }],
    einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-1'], ['bestelleinheit', 'lfm']] });
  const mm = aufbereiten({ orders: [bestellung(43, [z])] }, { jetzt: new Date('2026-01-07T00:00:00Z') });
  assert.match(mm.auftraege[0].positionen[0].bestellmenge.text, /× 4,00 m/);
});

test('Muster ueber das Sammelprodukt verweist aufs Quellprodukt (Lexikon, Lieferant, Link)', () => {
  // Vinylboeden von der Rolle haben fast nie ein eigenes Musterprodukt: die
  // Zeile ist "Kostenloses Muster". Dessen Lexikon-Eintrag hat weder
  // Lieferant noch Link - "Im Lexikon ansehen" muss zum Quellprodukt fuehren.
  const qv = {
    id: 'gid://shopify/ProductVariant/888', sku: 'CVTEST_210', title: 'Default Title',
    metafields: { nodes: [mf('einkauf', 'lieferant', 'gid://shopify/Metaobject/1828679713102'), mf('einkauf', 'lieferant_url', 'https://lieferant-a.example/p/1')] },
    lieferant: { nodes: [] },
    product: { id: 'gid://shopify/Product/88', handle: 'testvinyl-eiche-von-der-rolle', title: 'Testvinyl Eiche', grosshandel: { nodes: [mf('grosshandel', 'sku', 'CVTEST_210')] } },
  };
  const sammel = zeile({ id: 30, sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', handle: 'kostenloses-muster',
    attrs: [{ key: '_Muster_ID', value: 'testvinyl--eiche' }, { key: '_Quellprodukt', value: 'testvinyl-eiche-von-der-rolle' }, { key: '_Quellvariante_ID', value: '888' }, { key: 'Produkt', value: 'Testvinyl Eiche' }, { key: 'Farbe', value: 'Eiche' }] });
  const ohneQv = zeile({ id: 31, sku: 'TP-MUSTER-000', title: 'Kostenloses Muster', handle: 'kostenloses-muster',
    attrs: [{ key: '_Muster_ID', value: 'testvinyl2--grau' }, { key: '_Quellprodukt', value: 'testvinyl-grau-von-der-rolle' }, { key: 'Produkt', value: 'Testvinyl Grau' }] });
  const mm = aufbereiten({ orders: [bestellung(30, [sammel, ohneQv, musterM])], quellvarianten: [qv, quellvariante] });
  const alle = mm.auftraege.flatMap(a => a.positionen);
  const p = alle.find(x => x.lineItemId === 'gid://shopify/LineItem/30');
  assert.equal(p.handle, 'testvinyl-eiche-von-der-rolle');
  assert.equal(p.lieferant, 'A');
  assert.equal(p.lieferantUrl, 'https://lieferant-a.example/p/1');
  assert.equal(p.grosshaendlerId, 'CVTEST_210');
  // Quellvariante nicht geladen: der Handle aus der Property reicht fuers Lexikon.
  assert.equal(alle.find(x => x.lineItemId === 'gid://shopify/LineItem/31').handle, 'testvinyl-grau-von-der-rolle');
  // Eigenes Musterprodukt bleibt: das Lexikon zeigt dort das Original selbst.
  assert.equal(alle.find(x => x.sku === 'M-TESTROLLE_1').handle, 'muster-testboden');
});

test('Lieferant aus Metaobjekt-GID: feste Liste kennt A-E, der Export liefert weitere mit', () => {
  const gid = n => `gid://shopify/Metaobject/${n}`;
  const mitLieferant = (id, wert) => zeile({ id, sku: `TEST-LF-${id}`, title: `Testartikel ${id}`, einkauf: [['lieferant', wert]] });
  const orders = [bestellung(40, [mitLieferant(41, gid(1845606482254)), mitLieferant(42, gid(1846305227086)), mitLieferant(43, gid(1846305259854)), mitLieferant(44, gid(1999))])];
  const lf = modell => Object.fromEntries(modell.auftraege.flatMap(a => a.positionen).map(p => [p.sku, p.lieferant]));
  const ohneListe = lf(aufbereiten({ orders }));
  assert.deepEqual(ohneListe, { 'TEST-LF-41': 'C', 'TEST-LF-42': 'D', 'TEST-LF-43': 'E', 'TEST-LF-44': UNGEKLAERT });
  const mitListe = lf(aufbereiten({ orders, lieferanten: [{ id: gid(1999), kuerzel: 'f' }] }));
  assert.equal(mitListe['TEST-LF-44'], 'F');
});

test('Kundenmenge: bei gelieferter Ware die bestellte Menge, Kettelservice in laufenden Metern', () => {
  // Vorher: "0 Stk." bei gelieferter Ware (offene Menge) und "800 Stk. Kettelservice".
  const geliefert = { ...zeile({ id: 50, sku: 'TEST-ROLLE-9', title: 'Testunterlage', variantTitle: '80 cm breit (je lfm)', quantity: 3 }), unfulfilledQuantity: 0 };
  const kettel = zeile({ id: 51, sku: null, title: 'Kettelservice', variantTitle: 'je 0,01 laufender Meter', quantity: 800, handle: 'kettelservice' });
  const mm = aufbereiten({ orders: [bestellung(50, [geliefert, kettel])] });
  const pos = mm.auftraege[0].positionen;
  assert.match(pos.find(p => p.titel === 'Testunterlage').kundenmenge, /^3 lfm/, 'je lfm: Stueckzahl ist die Laenge');
  assert.match(pos.find(p => p.titel === 'Kettelservice').kundenmenge, /800 × 0,01 lfm = 8,00 lfm/);
});

test('Shopifyarchivierung bleibt explizit am Auftragsmodell erhalten ohne Versandbehauptung', () => {
  const r = aufbereiten({ orders: [bestellung(991, [paket], { closedAt: '2026-01-06T12:00:00Z' }), bestellung(992, [paket])] });
  assert.equal(r.auftraege[0].archiviert, true);
  assert.equal(r.auftraege[0].offen, false);
  assert.equal(r.auftraege[0].erfuellt, 'UNFULFILLED');
  assert.equal(r.auftraege[1].archiviert, false);
});

test('Wunschmass-Rechner wird an der Position erkannt, Fertigmass und Rollenrechner nicht', () => {
  const mit = attrs => zeile({ id: 51, sku: 'W-1', title: 'Testteppich', quantity: 314, attrs, custom: [['preis_pro_001_qm', 'true']] });
  const m = aufbereiten({ orders: [bestellung(51, [
    mit([{ key: 'Durchmesser', value: '200 cm' }, { key: 'Form', value: 'Rund' }]),
    mit([{ key: 'Maße', value: 'Ø 200 cm' }, { key: 'Form', value: 'Rund' }]),
    mit([{ key: 'Ihre Breite', value: '200' }, { key: 'Gewünschte Länge', value: '300' }]),
  ])] }, { jetzt: new Date('2026-01-07T00:00:00Z') });
  assert.deepEqual(m.auftraege[0].positionen.map(p => p.wunschmassRechner), [true, false, false]);
});

test('summen: aktueller Stand nach Bestellaenderung, Storno zeigt weiter den Wert bei Bestellung (#1056)', () => {
  const geld = (n) => ({ shopMoney: { amount: String(n), currencyCode: 'EUR' } });
  const basis = { id: 'gid://shopify/Order/1056', name: '#T1056', createdAt: '2026-10-21T10:00:00Z', lineItems: { nodes: [] },
    totalPriceSet: geld(200), subtotalPriceSet: geld(200), currentTotalPriceSet: geld(100), currentSubtotalPriceSet: geld(100) };
  const summen = (o) => aufbereiten({ orders: [o] }).auftraege[0].details.summen;
  assert.equal(summen(basis).gesamt.betrag, 100);
  assert.equal(summen(basis).zwischensumme.betrag, 100);
  assert.equal(summen({ ...basis, cancelledAt: '2026-10-22T10:00:00Z' }).gesamt.betrag, 200);
  assert.equal(summen({ ...basis, currentTotalPriceSet: undefined }).gesamt.betrag, 200, 'alter Export ohne aktuelle Felder');
});

test('Nachtraeglich eingefuegtes Muster ohne Properties: Quellvariante aus dem Metafeld der Mustervariante', () => {
  const ersatz = zeile({ id: 41, sku: 'M-TESTROLLE_1', title: 'Muster Testboden', variantTitle: 'Taupe', handle: 'muster-testboden',
    einkauf: [['quellvariante', 'gid://shopify/ProductVariant/777']] });
  const mm = aufbereiten({ orders: [bestellung(41, [ersatz])], quellvarianten: [quellvariante] });
  const p = mm.auftraege[0].positionen[0];
  assert.equal(p.istMuster, true);
  assert.equal(p.musterQuelle.quellvariante, '777');
  assert.equal(p.musterQuelle.produktHandle, 'testboden');
  assert.equal(p.grosshaendlerId, 'A-9999');
});

test('Nachbestellung: nur Positionen, die erst per Bestellbearbeitung verkauft wurden, tragen das Datum', async () => {
  const { nachbestellungen } = await import('../lib/bestelluebersicht.mjs');
  const li = n => ({ id: `gid://shopify/LineItem/${n}` });
  const order = { agreements: { nodes: [
    { happenedAt: '2026-11-01T21:52:59Z', reason: 'ORDER', sales: { nodes: [
      { actionType: 'ORDER', lineItem: li(1) }, { actionType: 'ORDER', lineItem: li(2) }, { actionType: 'ORDER' } ] } },
    // Mengenaenderung an einer alten Position ist keine Nachbestellung, die neue Position schon.
    { happenedAt: '2026-11-05T13:12:22Z', reason: 'ORDER_EDIT', sales: { nodes: [
      { actionType: 'ORDER', lineItem: li(2) }, { actionType: 'ORDER', lineItem: li(3) } ] } },
    // Rueckerstattung verkauft nichts neu.
    { happenedAt: '2026-11-06T08:00:00Z', reason: 'REFUND', sales: { nodes: [{ actionType: 'RETURN', lineItem: li(4) }] } },
  ] } };
  assert.deepEqual([...nachbestellungen(order)], [['gid://shopify/LineItem/3', '2026-11-05T13:12:22Z']]);
  assert.equal(nachbestellungen({}).size, 0, 'aelterer Export ohne agreements');
  assert.equal(nachbestellungen({ agreements: { nodes: [{ happenedAt: 'kaputt', reason: 'ORDER_EDIT', sales: { nodes: [{ actionType: 'ORDER', lineItem: li(9) }] } }] } }).size, 0);
});

test('Nachbestellung: unvollstaendige Verkaufsliste der Bestellung selbst ergibt keinen Hinweis', async () => {
  const { nachbestellungen } = await import('../lib/bestelluebersicht.mjs');
  const order = { agreements: { nodes: [
    { happenedAt: '2026-11-01T21:52:59Z', reason: 'ORDER', sales: { pageInfo: { hasNextPage: true }, nodes: [{ actionType: 'ORDER', lineItem: { id: 'a' } }] } },
    { happenedAt: '2026-11-05T13:12:22Z', reason: 'ORDER_EDIT', sales: { nodes: [{ actionType: 'ORDER', lineItem: { id: 'b' } }] } },
  ] } };
  assert.equal(nachbestellungen(order).size, 0);
});

test('Lieferadresse fuehrt Firma/Adresszusatz mit - bei Packstationen steht dort die Postnummer', () => {
  const order = bestellung(6, [paket], {
    shippingAddress: { name: 'Test Kunde', company: 'Postnummer 000 000 00', address1: 'Packstation 100', zip: '00000', city: 'Teststadt' },
  });
  const d = aufbereiten({ orders: [order] }).auftraege[0].details;
  assert.equal(d.lieferadresse.strasse, 'Postnummer 000 000 00, Packstation 100');
});

// Erstattungsregel Musterversand (Inhaber 19.11.2026): Automatik und Packliste lesen `bezahlt`.
test('Musterversand erstattet: reine Musterbestellung bleibt bezahlt; erstattete Position oder Ware nicht', () => {
  const stand = (zeilen, status = 'REFUNDED') => aufbereiten({ orders: [bestellung(9, zeilen, { displayFinancialStatus: status })], quellvarianten: [quellvariante] }, { jetzt: new Date('2026-12-07T00:00:00Z') }).auftraege[0];
  assert.equal(stand([musterM, musterFrei]).bezahlt, 'PAID');
  assert.equal(stand([musterM], 'PARTIALLY_REFUNDED').bezahlt, 'PARTIALLY_REFUNDED', 'Teilerstattung: weiter Restumfang pruefen');
  assert.ok(!stand([musterM]).hinweise.some(h => /Zahlung/.test(h)));
  assert.equal(stand([{ ...musterM, currentQuantity: 0 }, musterFrei]).bezahlt, 'REFUNDED', 'Position erstattet = raus');
  assert.equal(stand([musterM, paket]).bezahlt, 'REFUNDED', 'mit Ware gilt die Regel nicht');
  // Kennzeichen fuer die Packstation (w-399): erstattet / bezahlt / nichts bei Gratisbestellung und Ware.
  const summe = betrag => ({ currentTotalPriceSet: { shopMoney: { amount: betrag, currencyCode: 'EUR' } } });
  const mit = (zeilen, extra) => aufbereiten({ orders: [bestellung(9, zeilen, extra)], quellvarianten: [quellvariante] }, { jetzt: new Date('2026-12-07T00:00:00Z') }).auftraege[0].musterversand;
  assert.equal(stand([musterM]).musterversand, 'erstattet');
  assert.equal(mit([musterM], { displayFinancialStatus: 'PAID', ...summe('4.99') }), 'bezahlt');
  assert.equal(mit([musterM], { displayFinancialStatus: 'PAID', ...summe('0.00') }), undefined, 'kostenlose Musterbestellung: kein Hinweis');
  assert.equal(mit([musterM, paket], { displayFinancialStatus: 'PAID', ...summe('104.99') }), undefined, 'mit Ware: kein Musterversand');
  assert.equal(mit([musterM], { displayFinancialStatus: 'PARTIALLY_REFUNDED', ...summe('2.00') }), undefined, 'Teilerstattung bleibt Restumfang pruefen');
});

test('Abgerundete Ecken: der Eckradius steht in der Ausfuehrung, nur wenn bestellt', () => {
  const props = { 'Maße': '200 × 300 cm', Form: 'Abgerundete Ecken', Eckradius: '20 cm', Einfassung: 'Gekettelt', 'Kante umlaufend': '10,00 m' };
  assert.deepEqual(ausfuehrungFuer(props), ['Fertigmaß: 200 × 300 cm (Abgerundete Ecken)', 'Eckradius: 20 cm', 'Einfassung: Gekettelt, umlaufend 10,00 m']);
  assert.deepEqual(ausfuehrungFuer({ 'Maße': '200 × 300 cm', Form: 'Rechteck' }), ['Fertigmaß: 200 × 300 cm (Rechteck)']);
});

// ---- Formzuschlag: Eigenleistung ohne Einkauf, Hauptzeile mit Pruefung aus service.formzuschlag
test('Formzuschlag: Zuschlagzeile ist Eigenleistung, Teppich traegt die Pruefung (Admin-Abfrage mit Alias)', () => {
  const geld = (euro) => ({ shopMoney: { amount: String(euro), currencyCode: 'EUR' } });
  const teppich = zeile({ id: 71, sku: 'TEST-MASS', title: 'Testteppich nach Maß', quantity: 400, handle: 'testteppich-nach-mass', custom: [['preis_pro_001_qm', 'true']],
    attrs: [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Form', value: 'Rund' }, { key: 'Maße', value: 'Ø 200 cm' }, { key: '_Gruppe', value: 'F1' }, { key: '_Formzuschlag', value: '4900' }] });
  teppich.originalUnitPriceSet = geld(0.79);
  teppich.variant.product.formzuschlag = mf('service', 'formzuschlag', '{"rund_oval":{"fest_cent":4900}}');
  const zuschlag = zeile({ id: 72, sku: 'FZ', title: 'Formzuschlag', quantity: 4800, handle: 'formzuschlag',
    attrs: [{ key: 'Zu Teppich', value: 'Testteppich nach Maß' }, { key: 'Form', value: 'Rund' }, { key: '_Gruppe', value: 'F1' }] });
  zuschlag.originalUnitPriceSet = geld(0.01);
  const m = aufbereiten({ orders: [bestellung(71, [teppich, zuschlag])] });
  const [t, z] = m.auftraege[0].positionen;
  assert.equal(z.eigenleistung, true);
  assert.equal(z.bestellmenge.einheit, 'eigenleistung');
  assert.equal(z.menge, 0, 'nichts beim Lieferanten zu bestellen');
  assert.deepEqual(t.formzuschlag, { status: 'zu-klein', sollCent: 4900, istCent: 4800, bezahltCent: 4800 });
  assert.equal(z.formzuschlag, null);
});

// Issue 3002 Punkt A: Der Kunde aendert die Menge im Warenkorb, nachdem der
// Flaechenrechner _bedarf_qm geschrieben hat. Bezahlt und geliefert werden die
// Pakete der Shopify-Menge; der alte Bedarf darf nie weniger oder mehr bestellen.
test('Paketware: geaenderte Warenkorb-Menge gewinnt gegen den alten Rechner-Bedarf', () => {
  const paket = (bedarfQm) => ({ einkauf: { bestelleinheit: 'paket' }, produkt: { qm_pro_paket: 1.98 }, eingaben: { bedarfQm } });
  // Rechner: 1,88 m2 = 1 Paket, im Warenkorb auf 14 erhoeht -> 14 Pakete.
  const hoch = einkaufsmenge(paket(1.88), 14);
  assert.equal(hoch.menge, 14);
  assert.equal(hoch.text, '14 Paket(e) = 27,72 m²');
  // Rechner: 25 m2 = 13 Pakete, im Warenkorb auf 5 verringert -> 5 Pakete.
  assert.equal(einkaufsmenge(paket(25), 5).menge, 5);
  // Unveraenderte Menge: wie bisher.
  assert.equal(einkaufsmenge(paket(25), 13).menge, 13);
  // Ohne Rechner-Bedarf: Shopify-Menge, wie bisher.
  assert.equal(einkaufsmenge(paket(null), 3).menge, 3);
});

// Teilversand: an der versendeten Position ist nichts mehr zu bestellen, ihre Einkaufsmenge heisst "keine offene Menge".
const mengeUnklar = () => zeile({ id: 73, sku: 'TEST-MENGE-1', title: 'Testware ohne Mengenbasis', einkauf: [['lieferant', 'B'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], lieferant: [['lieferant_b_artikelnummer', 'B-4712']] });
const teilAuftrag = (zeilen, extra) => aufbereiten({ orders: [bestellung(71, zeilen, extra)] }).auftraege[0];
const versendetVon = z => ({ ...z, unfulfilledQuantity: 0 });

test('Ampel: eine schon versendete Position ist keine ungeklaerte Einkaufsmenge', () => {
  const zweites = { ...paket, id: 'gid://shopify/LineItem/72' };
  const a = teilAuftrag([versendetVon(paket), zweites], { displayFulfillmentStatus: 'PARTIALLY_FULFILLED' });
  assert.equal(a.offen, true);
  assert.equal(a.ampel, 'gruen');
  assert.deepEqual(a.hinweise, []);
  // Der Bestellweg liest die Menge selbst: an der Position aendert sich nichts.
  assert.equal(a.positionen[0].bestellmenge.menge, UNGEKLAERT);
  assert.equal(a.positionen[0].bestellmenge.grund, 'keine offene Menge');
});

test('Ampel: beim Teilversand bleibt eine wirklich unklare offene Restposition gelb', () => {
  const teil = { displayFulfillmentStatus: 'PARTIALLY_FULFILLED' };
  // Paketware ohne Paketinhalt am Produkt: Menge laesst sich nicht berechnen. Einmal ganz offen, einmal zum Teil versendet.
  for (const rest of [mengeUnklar(), { ...mengeUnklar(), quantity: 3, currentQuantity: 3, unfulfilledQuantity: 1 }]) {
    const a = teilAuftrag([versendetVon(paket), rest], teil);
    assert.equal(a.ampel, 'gelb');
    assert.deepEqual(a.hinweise, ['1 Einkaufsmenge(n) UNGEKLAERT']);
  }
});

test('Einkaufsmenge klaeren: fehlt die offene Menge ganz, gilt die Position als offen', () => {
  const unklar = { istMuster: false, bestellmenge: { menge: UNGEKLAERT } };
  assert.equal(mengeZuKlaeren(unklar), true);
  assert.equal(mengeZuKlaeren({ ...unklar, menge: null }), true);
  assert.equal(mengeZuKlaeren({ ...unklar, menge: 0 }), false);
  assert.equal(mengeZuKlaeren({ ...unklar, istMuster: true }), false);
});

test('Ampel: eine schon versendete Position ohne Artikelnummer haelt die Bestellung nicht mehr an, die uebrigen laufen weiter', () => {
  const teil = { displayFulfillmentStatus: 'PARTIALLY_FULFILLED' };
  // Muster ohne Quellvariante (keine Artikelnummer) und Ware ohne Stammdaten: beide verschickt.
  for (const weg of [musterFrei, nichts]) {
    const modell = aufbereiten({ orders: [bestellung(71, [versendetVon(weg), paket], teil)] });
    const [a] = modell.auftraege;
    const [p, q] = a.positionen;
    assert.equal(p.grosshaendlerId, UNGEKLAERT, 'an der Position aendert sich nichts');
    assert.deepEqual([a.ampel, a.hinweise, a.ohneIdPositionen], ['gruen', [], []]);
    const statusAlle = { [`${a.id}::${p.lineItemId}`]: { orderId: a.id, lineItemId: p.lineItemId, status: 'raus', rausAm: '2026-01-06T12:00:00Z' },
      [`${a.id}::${q.lineItemId}`]: { orderId: a.id, lineItemId: q.lineItemId, status: 'bestellt', bestelltAm: '2026-01-05T12:00:00Z' } };
    const bestellzeilen = bestellliste(modell, { statusAlle });
    assert.deepEqual(leiteTodosAb({ bestellzeilen, statusAlle }, { sicht: 'alles', alle: true, jetzt: new Date('2026-01-28T10:00:00Z') }).map(t => t.art), ['nachhaken']);
  }
});

test('Ampel: eine offene Position ohne Artikelnummer bleibt rot, auch bei Teilmenge oder fehlender Mengenangabe', () => {
  const teil = { displayFulfillmentStatus: 'PARTIALLY_FULFILLED' };
  for (const offen of [nichts, musterFrei, { ...nichts, quantity: 3, currentQuantity: 3, unfulfilledQuantity: 1 }]) {
    const a = teilAuftrag([versendetVon(paket), offen], teil);
    assert.equal(a.ampel, 'rot');
    assert.deepEqual(a.ohneIdPositionen, [a.positionen[1].lineItemId]);
  }
  const faelle = [{}, { menge: null }, { menge: 1 }, { menge: 0 }, { menge: 1, eigenleistung: true }, { menge: 1, grosshaendlerId: 'X' }];
  assert.deepEqual(faelle.map(x => idZuKlaeren({ grosshaendlerId: UNGEKLAERT, ...x })), [true, true, true, false, false, false]);
});
