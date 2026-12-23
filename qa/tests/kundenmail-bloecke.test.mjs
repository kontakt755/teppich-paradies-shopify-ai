import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';
// Kundenseitige Mail-Bausteine (Bestell- und Versandbestaetigung, Shop 2.0 M6).
// LiquidJS-Rendering; Grenze wie bestellmail-masspruefung.test.mjs.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const B = join(root, 'domains', 'shopify', 'benachrichtigungen');
const bestell = readFileSync(join(B, 'bestellbestaetigung-block.liquid'), 'utf8');
const versand = readFileSync(join(B, 'versandbestaetigung-block.liquid'), 'utf8');
const eng = new Liquid();
// Shopify-Filter money im Format des Shops ("{{amount_with_comma_separator}} €"), Eingabe in Cent
eng.registerFilter('money', (cent) => `${(Number(cent) / 100).toFixed(2).replace('.', ',')} €`);
const P = (o) => Object.entries(o);
const line = (title, sku, props = {}, variant_title = '') => ({ title, sku, quantity: 1, variant_title, properties: P(props) });
const base = { name: '#1010', order_status_url: 'https://shop/status', billing_address: { first_name: 'Anna', last_name: 'Muster' }, customer: {} };

test('Musterbestellung: eigener Text, Muster mit Link und Farbe, Lichthinweis', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [line('Muster Piumera Teppichboden', 'M-TEPDOLCE4_004', { _Muster_ID: 'x', _Produktlink: 'https://shop/products/piumera', Farbe: 'Sand Hell' })] });
  assert.match(html, /Guten Tag Anna Muster,/);
  assert.match(html, /Vielen Dank für Ihre Musterbestellung/);
  assert.match(html, /Tageslicht/);
  assert.match(html, /<a href="https:\/\/shop\/products\/piumera"[^>]*>Muster Piumera Teppichboden<\/a> – Sand Hell/);
  assert.doesNotMatch(html, /für den Versand vor/);
});

test('Warenbestellung mit Beratung, Masspruefung und Verlegung bestaetigt alle drei', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: { Beratung: 'Ja', Telefon: '0176 1234567', 'Rückruf': 'Vormittags', 'Maßprüfung': 'Ja', Verlegung: 'Angefragt' }, line_items: [line('Piumera Teppichboden', 'TEPDOLCE4_004')] });
  assert.match(html, /Vielen Dank für Ihre Bestellung bei Teppich Paradies/);
  assert.match(html, /rufen Sie vormittags unter 0176 1234567 an/);
  assert.match(html, /prüfen Ihre Maße/);
  assert.match(html, /Aufmaß oder Verlegung/);
  assert.doesNotMatch(html, /Bestellstatus ansehen/, 'die Standardvorlage hat schon "Bestellung ansehen"');
});

test('Mischbestellung und Bestellung ohne Angaben', async () => {
  const misch = await eng.parseAndRender(bestell, { ...base, attributes: { Beratung: 'Nein' }, line_items: [line('Piumera', 'TEPDOLCE4_004'), line('Kostenloses Muster', 'TP-MUSTER-000')] });
  assert.match(misch, /Ware und Muster\./);
  assert.match(misch, /Fragen zu Ihrer Bestellung\? Rufen Sie uns an/);
  assert.doesNotMatch(misch, /So geht es weiter/);
});

test('Keine internen Daten, Eingaben escaped', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: { Beratung: 'Ja', Telefon: '<img src=x>' }, line_items: [line('<b>x</b>', 'M-1', { _Muster_ID: 'x' })] });
  assert.doesNotMatch(html, /<img src=x>|<b>x<\/b>|Großhändler|Lieferant/);
});

test('Versandbestaetigung: Tracking-Button, Spedition bei Meterware, Inhalt', async () => {
  const ctx = { name: '#1010', order_status_url: 'https://shop/status', shipping_address: { first_name: 'Anna', last_name: 'Muster' }, shipping_method: { title: 'Standard' },
    fulfillment: { tracking_company: 'DHL', tracking_numbers: ['00340434'], tracking_urls: ['https://dhl/00340434'], fulfillment_line_items: [{ quantity: 2, line_item: { title: 'Piumera Teppichboden', variant_title: 'Sand Hell / 400cm', properties: P({ Art: 'Meterware' }) } }] } };
  const html = await eng.parseAndRender(versand, ctx);
  assert.match(html, /ist unterwegs/);
  assert.match(html, /Versand mit DHL/);
  assert.match(html, /<a href="https:\/\/dhl\/00340434"[^>]*>Sendung verfolgen<\/a>/);
  assert.match(html, /Lieferung per Spedition/);
  assert.match(html, /2 × Piumera Teppichboden – Sand Hell \/ 400cm/);
  const ohne = await eng.parseAndRender(versand, { ...ctx, fulfillment: { ...ctx.fulfillment, tracking_numbers: [], tracking_urls: [], fulfillment_line_items: [{ quantity: 1, line_item: { title: 'Sockelleiste', variant_title: 'Default Title', properties: [] } }] } });
  assert.match(ohne, /keine Online-Sendungsverfolgung/);
  assert.doesNotMatch(ohne, /Lieferung per Spedition|Default Title/);
});

test('Versandbestaetigung GEL: Anruf vor der Zustellung statt allgemeinem Speditionshinweis, Link als Knopf', async () => {
  const ctx = { name: '#1010', order_status_url: 'https://shop/status', shipping_address: { first_name: 'Anna', last_name: 'Muster' }, shipping_method: { title: 'Standard' },
    fulfillment: { tracking_company: 'GEL', tracking_numbers: ['1775000001'], tracking_urls: ['https://gel.example/?snr=1775000001'], fulfillment_line_items: [{ quantity: 1, line_item: { title: 'Piumera Teppichboden', variant_title: 'Sand Hell', properties: P({ Art: 'Meterware' }) } }] } };
  const html = await eng.parseAndRender(versand, ctx);
  assert.match(html, /Versand mit GEL/);
  assert.match(html, /<a href="https:\/\/gel\.example\/\?snr=1775000001"[^>]*>Sendung verfolgen<\/a>/);
  assert.match(html, /ruft GEL Sie an und stimmt den Liefertermin mit Ihnen ab/);
  assert.equal(html.match(/Lieferung per Spedition/g).length, 1, 'nur ein Kasten');
  assert.doesNotMatch(html, /Rollenware und Paletten kommen per Spedition/);
});

// ---- #25 Bestellbestaetigung: Abholung, keine Sendungsverfolgung, Herstellermuster, Lieferzeit
const mitLz = (l, lz) => ({ ...l, product: { metafields: { service: { lieferzeit: lz } } } });

test('#25 Ware: keine Sendungsverfolgung versprechen, nur "wir melden uns"', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, delivery_method: 'shipping', line_items: [line('Testvelours Teppichboden', 'TEST_400')] });
  assert.match(html, /Wir melden uns, sobald Ihre Ware unterwegs ist/);
  assert.doesNotMatch(html, /Sendungsverfolgung|Abholung/);
});

test('#25 Abholung im Laden: eigener Text mit Adresse 73–81 und Oeffnungszeiten, kein Versandtext', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, delivery_method: 'pick-up', line_items: [line('AKO Prima', 'TEST_80')] });
  assert.match(html, /holen die Ware bei uns im Laden ab/);
  assert.match(html, /erst nach unserer Nachricht/);
  assert.match(html, /Saarlandstraße 73–81, 16515 Oranienburg/);
  assert.match(html, /Mo–Fr 8:30–18:00, Sa 8:30–14:30 Uhr/);
  assert.doesNotMatch(html, /für den Versand vor|Sendungsverfolgung|unterwegs/);
  const misch = await eng.parseAndRender(bestell, { ...base, attributes: {}, delivery_method: 'pick-up', line_items: [line('AKO Prima', 'TEST_80'), line('Muster Testvelours', 'M-TEST_400')] });
  assert.match(misch, /Die Muster kommen per Post zu Ihnen\. Die Ware holen Sie bei uns im Laden ab/);
  assert.match(misch, /Saarlandstraße 73–81/);
  const muster = await eng.parseAndRender(bestell, { ...base, attributes: {}, delivery_method: 'pick-up', line_items: [line('Muster Testvelours', 'M-TEST_400')] });
  assert.doesNotMatch(muster, /Saarlandstraße/, 'reine Musterbestellung hat keine Ware zum Abholen');
});

test('#25 Herstellermuster (M-VW-, M-JAB-): direkt vom Hersteller, getrennte Umschlaege, kein Zeitrahmen', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [
    line('Muster Testmarke Bingo Teppichboden', 'M-VW-TEST-5Y91-400', {}, 'Silbergrau (5Y91)'),
    line('Muster Testvelours Teppich nach Maß', 'M-TEST_036', {}, 'Sand'),
  ] });
  assert.match(html, /schickt der Hersteller selbst an Sie – auch in getrennten Umschlägen/);
  assert.match(html, /Muster Testmarke Bingo Teppichboden – Silbergrau \(5Y91\) \(direkt vom Hersteller\)/);
  assert.doesNotMatch(html, /Muster Testvelours Teppich nach Maß – Sand \(direkt/);
  assert.doesNotMatch(html, /in den nächsten Werktagen/);
  const jab = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [line('Muster Testvinyl', 'M-JAB-TEST-1'), line('Testleiste', 'TEST_1')] });
  assert.match(jab, /einige direkt vom Hersteller und in getrennten Umschlägen/);
  const eigen = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [line('Muster Testvelours', 'M-TEST_036')] });
  assert.match(eigen, /in den nächsten Werktagen per Post/);
  assert.doesNotMatch(eigen, /Hersteller/);
});

test('#25 Lieferzeit je Warenposition aus service.lieferzeit, nur wenn gepflegt', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [
    mitLz(line('Testvelours Teppich nach Maß', 'TEST_036', { 'Maße': '250 × 310 cm' }, 'Sandbeige (036)'), 'ca. 5–8 Werktage inkl. Ketteln'),
    mitLz(line('Kettelservice', 'KETTEL', { 'Kante umlaufend': '11,20 m' }, 'je 0,01 laufender Meter'), ''),
    line('Testleiste', 'TEST_1'),
    mitLz(line('Muster Testvelours', 'M-TEST_036'), 'ca. 2 Werktage'),
    mitLz(line('Muster ohne Muster-SKU', '', { _Muster_ID: 'x' }), 'ca. 3 Werktage'),
  ] });
  assert.match(html, /Lieferzeit laut Produktseite/);
  assert.match(html, /<li>Testvelours Teppich nach Maß – Sandbeige \(036\): ca\. 5–8 Werktage inkl\. Ketteln<\/li>/);
  assert.doesNotMatch(html, /Kettelservice[^<]*:|Testleiste[^<]*:|ca\. 2 Werktage|ca\. 3 Werktage/);
  const ohne = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [line('Testleiste', 'TEST_1')] });
  assert.doesNotMatch(ohne, /Lieferzeit/);
  // Shopify liefert das Metafeld als Objekt mit .value
  const obj = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [mitLz(line('Testteppich', 'T1'), { value: 'ca. 14 Tage' })] });
  assert.match(obj, /Testteppich: ca\. 14 Tage/);
  const boese = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [mitLz(line('Testteppich', 'T1'), '<b>x</b>')] });
  assert.doesNotMatch(boese, /<b>x<\/b>/);
});

test('Festpreis-Zeile: Lieferzeit aus _Lieferzeit der Zeile, nur bei SKU FP-, escaped', async () => {
  const fp = (lz) => line('Testvelours Teppich nach Maß', 'FP-777-R-200x300-K', { '_Maße': '200 × 300 cm', _Lieferzeit: lz }, 'Sand · 200 × 300 cm, gekettelt');
  const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [fp('ca. 5–8 Werktage inkl. Ketteln')] });
  assert.match(html, /<li>Testvelours Teppich nach Maß – Sand · 200 × 300 cm, gekettelt: ca\. 5–8 Werktage inkl\. Ketteln<\/li>/);
  const fremd = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [line('Testleiste', 'TEST_1', { _Lieferzeit: 'morgen' })] });
  assert.doesNotMatch(fremd, /Lieferzeit|morgen/);
  const boese = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [fp('<b>x</b>')] });
  assert.doesNotMatch(boese, /<b>x<\/b>/);
});

// Festpreis-Teppich von der Restrolle (w-672): Die Position ist nur die Rollenware, der Teppich ihre Gruppe.
const rolleTitel = 'Testvelours Kettelteppich nach Maß · 80 × 150 cm, gekettelt';
const rolleZeile = (menge, gruppe = {}) => ({ ...line('Testvelours Teppichboden – Sonderposten', 'ROLLE-400'), quantity: menge,
  product: { type: 'Teppichboden', metafields: { service: { lieferzeit: 'ca. 2 Werktage' } } }, groups: [{ title: rolleTitel, quantity: 2, ...gruppe }] });

test('Restrollen-Teppich, Versandbestaetigung: Teppich mit Mass und Stueckzahl statt m2 Rollenware', async () => {
  const mail = (versandt, z) => eng.parseAndRender(versand, { name: '#1', shipping_address: {}, shipping_method: {},
    fulfillment: { tracking_numbers: [], fulfillment_line_items: [{ quantity: versandt, line_item: z }] } });
  const ganz = await mail(8, rolleZeile(8));
  assert.ok(ganz.includes(`<li>2 × ${rolleTitel}</li>`));
  assert.doesNotMatch(ganz, /Sonderposten|8 ×/);
  assert.ok((await mail(4, rolleZeile(8))).includes(`<li>1 × ${rolleTitel}</li>`), 'Teillieferung');
  assert.ok((await mail(3, rolleZeile(8))).includes(`<li>${rolleTitel}</li>`), 'nicht teilbar: keine Zahl');
  assert.ok((await mail(8, rolleZeile(8, { quantity: undefined }))).includes(`<li>${rolleTitel}</li>`), 'Gruppe ohne Menge');
  // Andere Bundles bleiben, wie sie sind.
  assert.match(await mail(8, rolleZeile(8, { title: 'Zuschnitt von der Rolle' })), /<li>8 × Testvelours Teppichboden – Sonderposten<\/li>/);
});

test('Restrollen-Teppich, Bestellbestaetigung: Lieferzeit und Ratgeber des Teppichs, nie der Rollenware', async () => {
  const mail = (z) => eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [z] });
  const mit = await mail(rolleZeile(8, { properties: P({ _Lieferzeit: 'ca. 5–8 Werktage' }) }));
  assert.ok(mit.includes(`<li>${rolleTitel}: ca. 5–8 Werktage</li>`));
  assert.match(mit, /ratgeber-teppich\.pdf/);
  assert.doesNotMatch(mit, /ca\. 2 Werktage|ratgeber-teppichboden\.pdf/);
  const ohne = await mail(rolleZeile(8));
  assert.doesNotMatch(ohne, /Lieferzeit|ca\. 2 Werktage/);
  assert.doesNotMatch(await mail(rolleZeile(8, { properties: P({ _Lieferzeit: '<b>x</b>' }) })), /<b>x/);
});

// ---- #26 Masszeilen statt "775 x Teppich"
const pos1035 = [
  { quantity: 775, line_item: { title: 'Testvelours Teppich nach Maß', variant_title: 'Sandbeige (036)', properties: P({ Einfassung: 'Gekettelt', 'Maße': '250 × 310 cm', 'Fläche (abgerechnet)': '7,75 m²', 'Kante umlaufend': '11,20 m', _Gruppe: 'K1' }) } },
  { quantity: 1120, line_item: { title: 'Kettelservice', variant_title: 'je 0,01 laufender Meter', properties: P({ 'Zu Teppich': 'Testvelours Teppich nach Maß', Farbe: 'Sandbeige', 'Kante umlaufend': '11,20 m', _Gruppe: 'K1' }) } },
  { quantity: 3, line_item: { title: 'Testunterlage, Rollenware', variant_title: '1 mm, 80 cm breit (je lfm)', properties: [] } },
];
const vctx = (items) => ({ name: '#1035', order_status_url: 'https://shop/status', shipping_address: { first_name: 'Anna', last_name: 'Muster' }, shipping_method: { title: 'Standard' },
  fulfillment: { tracking_numbers: [], tracking_urls: [], fulfillment_line_items: items } });

test('#26 Versandbestaetigung: Teppich nach Mass mit Massen, Kettelservice als Kante, Stueckware unveraendert', async () => {
  const html = await eng.parseAndRender(versand, vctx(pos1035));
  assert.match(html, /<li>1 × Testvelours Teppich nach Maß – Sandbeige \(036\) \(250 × 310 cm, 7,75 m²\)<\/li>/);
  assert.match(html, /<li>Kettelservice für Testvelours Teppich nach Maß – Kante umlaufend 11,20 m<\/li>/);
  assert.match(html, /<li>3 × Testunterlage, Rollenware – 1 mm, 80 cm breit \(je lfm\)<\/li>/);
  assert.doesNotMatch(html, /775|1120|0,01 laufender/);
});

test('#26 Versandbestaetigung: Raummass, Wunschmass rund, Laengenware, Fussleiste', async () => {
  const html = await eng.parseAndRender(versand, vctx([
    { quantity: 1102, line_item: { title: 'Testvelours Teppichboden', variant_title: 'Sand / 400 cm', properties: P({ Art: 'Raummaß', 'Ihre Breite': '365 cm', 'Gewünschte Länge': '302 cm', 'Fläche': '11,02 m²' }) } },
    { quantity: 314, line_item: { title: 'Testteppich', variant_title: 'Default Title', properties: P({ Form: 'Rund', 'Fläche (berechnet)': '3,14 m²', Durchmesser: '200 cm' }) } },
    { quantity: 285, line_item: { title: 'Testkante nach Maß', variant_title: 'Silber', properties: P({ 'Länge je Stück': '95 cm', Anzahl: '3' }) } },
    { quantity: 12, line_item: { title: 'Gekettelte Fußleiste', variant_title: '6 cm', properties: P({ 'Zu Teppichboden': 'Testvelours', 'Höhe': '6 cm', 'Länge': '12 m' }) } },
    { quantity: 2, line_item: { title: 'Holzleiste', variant_title: 'Eiche', properties: P({ 'Zu Bodenbelag': 'Testvinyl' }) } },
  ]));
  assert.match(html, /1 × Testvelours Teppichboden – Sand \/ 400 cm \(365 × 302 cm, 11,02 m²\)/);
  assert.match(html, /1 × Testteppich \(Ø 200 cm, 3,14 m²\)/);
  assert.match(html, /3 × Testkante nach Maß – Silber \(je 95 cm\)/);
  assert.match(html, /<li>Gekettelte Fußleiste – 6 cm \(12 m\)<\/li>/);
  assert.match(html, /<li>2 × Holzleiste – Eiche<\/li>/);
  assert.doesNotMatch(html, /1102|314 ×|285 ×|12 ×/);
});

test('#26 Versandbestaetigung: Eigenschaften escaped', async () => {
  const html = await eng.parseAndRender(versand, vctx([{ quantity: 5, line_item: { title: 'T', variant_title: '', properties: P({ 'Maße': '<img src=x>' }) } }]));
  assert.doesNotMatch(html, /<img src=x>/);
});

const menge = readFileSync(join(B, 'bestellbestaetigung-menge.liquid'), 'utf8');
// Nachbau der Standardschleife (Stelle, an der line_display gesetzt wird) - Shopify-Vorlage selbst liegt nicht im Repo.
const standardListe = `{% for line in line_items %}{% if line.quantity < line.quantity %}{% capture line_display %}x{% endcapture %}{% else %}{% assign line_display = line.quantity %}{% endif %}${menge}[{{ line.title }} × {{ line_display }}]{% endfor %}`;

test('#26 Bestellbestaetigung: Mengenspalte der Standardliste zeigt Stueckzahl statt 0,01-Einheiten', async () => {
  const items = [...pos1035.map(f => ({ ...f.line_item, quantity: f.quantity })),
    { title: 'Testkante nach Maß', quantity: 285, properties: P({ 'Länge je Stück': '95 cm', Anzahl: '3 Stück' }) },
    { title: 'Testvelours Teppichboden', quantity: 25, properties: P({ Art: 'Meterware', Rollenbreite: '400 cm', 'Gewünschte Länge': '625 cm', 'Fläche (aufgerundet)': '25 m²' }) },
    { title: 'Gekettelte Fußleiste', quantity: 12, properties: P({ 'Zu Teppichboden': 'Testvelours', 'Länge': '12 m' }) },
    { title: 'Holzleiste', quantity: 2, properties: P({ 'Zu Bodenbelag': 'Testvinyl' }) },
    { title: 'Kostenloses Muster', quantity: 1, properties: P({ Produkt: 'Testvelours', Farbe: 'Sand', _Muster_ID: 'x' }) }];
  const out = await eng.parseAndRender(standardListe, { line_items: items });
  assert.equal(out, '[Testvelours Teppich nach Maß × 1][Kettelservice × 1][Testunterlage, Rollenware × 3][Testkante nach Maß × 3][Testvelours Teppichboden × 1][Gekettelte Fußleiste × 1][Holzleiste × 2][Kostenloses Muster × 1]');
});

// Codex-Review Runde 1 (P2): Anzahl ist frei setzbar, die Stueckzahl kommt aus der Menge
test('#26 Bestellbestaetigung: Laengenware zaehlt aus Menge / Laenge je Stueck, HTML in Anzahl landet nie in line_display', async () => {
  const items = [
    { title: 'Testkante A', quantity: 285, properties: P({ 'Länge je Stück': '95 cm', Anzahl: '<img src=x onerror=alert(1)>' }) },
    { title: 'Testkante B', quantity: 285, properties: P({ 'Länge je Stück': '95 cm', Anzahl: '7 Stück' }) },
    { title: 'Testkante C', quantity: 285, properties: P({ 'Länge je Stück': '<b>95</b>', Anzahl: '<b>3</b>' }) },
  ];
  const out = await eng.parseAndRender(standardListe, { line_items: items });
  assert.doesNotMatch(out, /<img|<b>/);
  assert.equal(out, '[Testkante A × 3][Testkante B × 3][Testkante C × 285]');
});

test('#26 Versandbestaetigung: Teillieferung von Laengenware zeigt die versandten Stuecke', async () => {
  const kante = (quantity) => ({ quantity, line_item: { title: 'Testkante nach Maß', quantity: 285, variant_title: 'Silber', properties: P({ 'Länge je Stück': '95 cm', Anzahl: '3' }) } });
  const teil = await eng.parseAndRender(versand, vctx([kante(95)]));
  assert.match(teil, /<li>1 × Testkante nach Maß – Silber \(je 95 cm\)<\/li>/);
  assert.doesNotMatch(teil, /3 ×/);
  const zwei = await eng.parseAndRender(versand, vctx([kante(190)]));
  assert.match(zwei, /<li>2 × Testkante nach Maß – Silber \(je 95 cm\)<\/li>/);
  const krumm = await eng.parseAndRender(versand, vctx([kante(100)]));
  assert.match(krumm, /<li>Testkante nach Maß – Silber \(insgesamt 100 cm\)<\/li>/);
});

// Codex-Review #1724 (P2): Teillieferung der Fussleiste nennt nur die versandten Meter
test('#26 Versandbestaetigung: Teillieferung der Fussleiste zeigt die versandte Laenge', async () => {
  const leiste = (quantity) => ({ quantity, line_item: { title: 'Gekettelte Fußleiste', quantity: 12, variant_title: '6 cm', properties: P({ 'Zu Teppichboden': 'Testvelours', 'Höhe': '6 cm', 'Länge': '12 m' }) } });
  const teil = await eng.parseAndRender(versand, vctx([leiste(6)]));
  assert.match(teil, /<li>Gekettelte Fußleiste – 6 cm \(6 m\)<\/li>/);
  assert.doesNotMatch(teil, /12 m/);
  const voll = await eng.parseAndRender(versand, vctx([leiste(12)]));
  assert.match(voll, /<li>Gekettelte Fußleiste – 6 cm \(12 m\)<\/li>/);
});

// U01: Zwei gleiche Meterware-/Raummass-Stuecke fasst Shopify zu einer Zeile zusammen (Warenkorb "2 × 12,00 m²").
const qmProd = (h) => ({ metafields: { custom: { preis_pro_001_qm: h } } });
const meterZeile = (quantity, product = qmProd(false), b = '400 cm', l = '300 cm') => ({ title: 'Testvelours Teppichboden', quantity, variant_title: 'Sand / 400 cm',
  properties: P({ Art: 'Meterware', Rollenbreite: b, 'Gewünschte Länge': l, 'Fläche (aufgerundet)': '12,00 m²' }), ...(product ? { product } : {}) });
const raumZeile = (quantity, product = qmProd(true), b = '365 cm', l = '302 cm') => ({ title: 'Testvelours Raummaß', quantity, variant_title: 'Sand / 400 cm',
  properties: P({ Art: 'Raummaß', 'Ihre Breite': b, 'Aus Rolle': '400 cm', 'Gewünschte Länge': l, 'Fläche': '11,02 m²' }), ...(product ? { product } : {}) });

test('U01 Bestellbestaetigung: zusammengefasste gleiche Masszeile zeigt die Stueckzahl, sonst 1', async () => {
  const out = await eng.parseAndRender(standardListe, { line_items: [
    { ...meterZeile(24), title: 'A' },
    { ...meterZeile(25, qmProd(false), '400 cm', '625 cm'), title: 'B' },
    { ...meterZeile(13), title: 'C' },
    { ...meterZeile(12), title: 'D' },
    { ...raumZeile(2204), title: 'E' },
    { ...raumZeile(1102), title: 'F' },
    { ...raumZeile(2204, qmProd({ value: true })), title: 'G' },
    { ...meterZeile(24, null), title: 'H' },
    { ...raumZeile(1200, null, '400 cm', '300 cm'), title: 'I' },
  ] });
  assert.equal(out, '[A × 2][B × 1][C × 1][D × 1][E × 2][F × 1][G × 2][H × 1][I × 1]');
});

test('U01 Versandbestaetigung: zusammengefasste gleiche Masszeile nennt die versandten Stuecke', async () => {
  const zeile = async (versandt, z) => (await eng.parseAndRender(versand, vctx([{ quantity: versandt, line_item: z }]))).match(/<li>(.*?)<\/li>/)[1];
  assert.equal(await zeile(24, meterZeile(24)), '2 × Testvelours Teppichboden – Sand / 400 cm (400 × 300 cm, 12,00 m²)');
  assert.equal(await zeile(12, meterZeile(24)), '1 × Testvelours Teppichboden – Sand / 400 cm (400 × 300 cm, 12,00 m²)', 'Teillieferung');
  assert.equal(await zeile(13, meterZeile(13)), '1 × Testvelours Teppichboden – Sand / 400 cm (400 × 300 cm, 12,00 m²)', 'kein Vielfaches');
  assert.equal(await zeile(24, meterZeile(24, null)), '1 × Testvelours Teppichboden – Sand / 400 cm (400 × 300 cm, 12,00 m²)', 'ohne Produkt');
  assert.equal(await zeile(2204, raumZeile(2204)), '2 × Testvelours Raummaß – Sand / 400 cm (365 × 302 cm, 11,02 m²)');
  assert.equal(await zeile(1102, raumZeile(2204)), '1 × Testvelours Raummaß – Sand / 400 cm (365 × 302 cm, 11,02 m²)');
  assert.equal(await zeile(1200, raumZeile(1200, null, '400 cm', '300 cm')), '1 × Testvelours Raummaß – Sand / 400 cm (400 × 300 cm, 11,02 m²)', 'ohne Produkt keine m²-Rechnung');
});

// ---- Musterkasten in der Versandbestaetigung: am 06.12.2026 entfernt (w-275, brachte 0 Sitzungen)
const mfl = (sku, title, variant_title, props = {}, handle = '') => ({ quantity: 1, line_item: { sku, title, variant_title, properties: P(props), product: { handle }, variant: { metafields: {} } } });

test('Musterkasten entfernt: Versandmail mit Muster zeigt Inhalt der Sendung, aber keinen Kasten, keine UTM-Links, keinen Widerspruchssatz', async () => {
  const html = await eng.parseAndRender(versand, { ...vctx([
    mfl('M-TEST_069', 'Muster Testvelours Teppichboden', 'Creme (069)', { _Muster_ID: 'x', _Quellprodukt: 'testvelours-teppichboden', _Quellvariante_ID: '123' }),
  ]), shop: { email: 'laden@example.com' } });
  assert.match(html, /Inhalt dieser Sendung/);
  assert.match(html, /Muster Testvelours Teppichboden/);
  assert.doesNotMatch(html, /Muster (ist|sind) unterwegs|So geht es weiter|widersprechen|utm_|Menge und Preis berechnen/);
});

// ---- Mustergebuehr am 30.11.2026 verworfen: Muster bleiben kostenlos, der Gutschein ist deaktiviert
test('Mustergebuehr verworfen: keine Kundenmail zeigt Gutschein oder Anrechnung, auch nicht bei bezahltem Musterversand', async () => {
  const shop = { email: 'laden@example.com', metafields: { custom: { muster_gutscheincode: { value: 'TESTCODE-NUR-IM-TEST' } } } };
  const ctx = { shop, shipping_price: 499, line_items: [line('Muster Testvelours', 'M-TEST_036', { _Muster_ID: 'x' })] };
  const sendung = [mfl('M-TEST_036', 'Muster Testvelours', 'Sand', { _Muster_ID: 'x', _Quellprodukt: 'testvelours' })];
  const mails = {
    Bestellmail: await eng.parseAndRender(bestell, { ...base, attributes: {}, ...ctx }),
    Versandmail: await eng.parseAndRender(versand, { ...vctx(sendung), ...ctx }),
  };
  for (const [name, html] of Object.entries(mails)) {
    assert.match(html, /Muster/, name);
    assert.doesNotMatch(html, /Gutschein|TESTCODE|4,99|150 €/, name);
  }
});

// ---- Ratgeber zur Bestellung: Produkttyp waehlt den Kurz-Ratgeber (PDF)
const mitTyp = (l, type) => ({ ...l, product: { type } });
const RG_URL = 'https://www.teppich-paradies.net/cdn/shop/files/';
const { RATGEBER } = await import('../../domains/shopify/ratgeber-pdf/inhalte.mjs');

test('Ratgeber: jede Zuordnung aus inhalte.mjs verlinkt genau ihr PDF, und das PDF liegt im Repository', async () => {
  for (const r of RATGEBER) {
    assert.ok(existsSync(join(root, 'domains', 'shopify', 'ratgeber-pdf', 'pdf', r.datei)), `${r.datei} fehlt – npm run -s ratgeber:pdf`);
    for (const typ of r.produkttypen) {
      const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [mitTyp(line('Testware', 'T1'), typ)] });
      const links = [...html.matchAll(/cdn\/shop\/files\/(ratgeber-[a-z-]+\.pdf)/g)].map((m) => m[1]);
      assert.deepEqual(links, [r.datei], `Produkttyp ${typ}`);
    }
  }
});

test('Ratgeber: mehrere Positionen, jeder Ratgeber nur einmal, in Bestellreihenfolge', async () => {
  const html = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [
    mitTyp(line('Testvinyl A', 'K1'), 'Klickvinyl'),
    mitTyp(line('Testvinyl B', 'K2'), 'Klickvinyl'),
    mitTyp(line('Testvelours Teppich nach Maß', 'T1'), 'Teppich nach Maß'),
    mitTyp(line('Testleiste', 'S1'), 'Sockelleisten'),
  ] });
  assert.match(html, /Ihr Ratgeber zur Bestellung/);
  const links = [...html.matchAll(/href="([^"]+\.pdf)"/g)].map((m) => m[1]);
  assert.deepEqual(links, [`${RG_URL}ratgeber-klickvinyl.pdf`, `${RG_URL}ratgeber-teppich.pdf`]);
  assert.match(html, />Ratgeber Klickvinyl \(PDF\)<\/a>/);
  assert.match(html, />Ratgeber Teppich \(PDF\)<\/a>/);
});

test('Ratgeber: Muster, Zubehoer und fehlender Produkttyp bekommen keinen', async () => {
  const muster = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [
    mitTyp(line('Muster Testvelours', 'M-TEST_036'), 'Teppichboden'),
    mitTyp(line('Muster ohne Muster-SKU', '', { _Muster_ID: 'x' }), 'Klickvinyl'),
  ] });
  assert.doesNotMatch(muster, /Ratgeber|\.pdf/);
  const zubehoer = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [mitTyp(line('Testleiste', 'S1'), 'Sockelleisten'), line('Ohne Produkt', 'X1')] });
  assert.doesNotMatch(zubehoer, /Ratgeber|\.pdf/);
  const misch = await eng.parseAndRender(bestell, { ...base, attributes: {}, line_items: [mitTyp(line('Testvelours', 'T1'), 'Teppichboden'), mitTyp(line('Muster Testvinyl', 'M-T2'), 'Klickvinyl')] });
  assert.match(misch, /ratgeber-teppichboden\.pdf/);
  assert.doesNotMatch(misch, /ratgeber-klickvinyl\.pdf/);
});

// ---- Formzuschlag: Menge = Cent, der Kunde sieht nie "4900 ×"
const zuschlagZeile = { title: 'Formzuschlag', variant_title: 'Default Title', properties: P({ 'Zu Teppich': 'Testvelours Teppich nach Maß', Farbe: 'Sandbeige', Form: 'Rund', _Gruppe: 'K1' }) };

test('Formzuschlag: Bestellbestaetigung zaehlt 1, Versandbestaetigung nennt Teppich und Form', async () => {
  const out = await eng.parseAndRender(standardListe, { line_items: [{ ...zuschlagZeile, quantity: 4900 }] });
  assert.equal(out, '[Formzuschlag × 1]');
  const html = await eng.parseAndRender(versand, vctx([{ quantity: 4900, line_item: zuschlagZeile }]));
  assert.match(html, /<li>Formzuschlag für Testvelours Teppich nach Maß \(Rund\)<\/li>/);
  assert.doesNotMatch(html, /4900/);
});

test('w-405 EU-Gewaehrleistungsmitteilung: eigener Baustein fuer das Ende der Mail, nicht im Einleitungsblock', async () => {
  assert.doesNotMatch(bestell, /Gew(ä|ae)hrleistung/i, 'im Einleitungsblock stuende sie ueber Bestellknopf und Artikelliste');
  const gw = readFileSync(join(B, 'bestellbestaetigung-gewaehrleistung.liquid'), 'utf8');
  // haengt an keiner Bestelleigenschaft: gilt fuer Ware, Muster und Abholung gleich
  assert.doesNotMatch(gw.replace(/\{%-? comment[\s\S]*?endcomment -?%\}/g, ''), /\{[%{]/);
  const html = await eng.parseAndRender(gw, {});
  assert.match(html, /^<table class="row">/, 'eigene Zeile im Raster der Shopify-Vorlage');
  assert.match(html, /<table class="container">/);
  assert.match(html, /Ihre gesetzlichen Gewährleistungsrechte/);
  assert.match(html, /src="https:\/\/www\.teppich-paradies\.net\/cdn\/shop\/files\/eu-gewaehrleistung-de\.png"/);
  assert.match(html, /alt="Gesetzliche Gewährleistung: Mindestens zwei Jahre/);
  assert.match(html, /href="https:\/\/europa\.eu\/youreurope\/garantien"/);
  assert.equal(html.match(/<table/g).length, html.match(/<\/table>/g).length);
  assert.ok(existsSync(join(B, 'eu-gewaehrleistung-de.png')), 'Grafik der Kommission liegt fuer den Upload bereit');
});
