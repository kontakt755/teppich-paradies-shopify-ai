import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';

// Masspruefung in der internen Bestellmail (#357). Bei Zuschnittware, Teppich
// nach Mass und Kettelservice steckt das Mass in der Menge; ueber
// /cart/change.js laesst sie sich am Rechner vorbei senken (belegt: 724 EUR ->
// 90,89 EUR). Die Mail rechnet die Menge aus den MASSEN nach und warnt vor dem
// Zuschnitt. Hier wird die Vorlage wirklich gerendert - ehrliche Bestellungen
// duerfen nie Alarm ausloesen, jede Manipulation muss es.
//
// Grenze des Tests: LiquidJS ist nicht Shopifys Liquid. Der Versand selbst ist
// nur ueber die Testbenachrichtigung im Admin pruefbar (README).

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tpl = readFileSync(join(root, 'domains', 'shopify', 'benachrichtigungen', 'interne-bestellmail-block.liquid'), 'utf8');
const eng = new Liquid();
const P = o => Object.entries(o);
const prod = (h) => ({ metafields: { custom: { preis_pro_001_qm: h }, grosshandel: { sku: 'X1' } } });
const line = (title, quantity, props, hundertstel=false) => ({ title, quantity, sku: 'S', variant_title: 'Sand', properties: P(props), product: prod(hundertstel), variant: { metafields: { lieferant: {} } } });
const meter = q => line('Piumera Teppichboden', q, { Art:'Meterware', Rollenbreite:'400 cm', 'Gewünschte Länge':'300 cm', 'Fläche (aufgerundet)':'12,00 m²', _Gruppe:'T1' });
const raum = q => line('Piumera Raummaß', q, { Art:'Raummaß', 'Ihre Breite':'365 cm', 'Aus Rolle':'400 cm', 'Gewünschte Länge':'301 cm', 'Fläche':'10,99 m²' }, true);
const mass = (q, m='200 × 300 cm', form='Rechteck', extra={}) => line('Wovena Teppich nach Maß', q, { Einfassung:'Ketteln', Form:form, 'Maße':m, 'Fläche (abgerechnet)':'6,00 m²', 'Kante umlaufend':'10,00 m', _Gruppe:'K1', ...extra }, true);
const kettel = (q, g='K1') => line('Kettelservice', q, { 'Zu Teppich':'Wovena', 'Kante umlaufend':'10,00 m', _Gruppe:g });
const leiste = q => line('Fußleiste', q, { 'Zu Teppichboden':'Piumera', 'Höhe':'6 cm', 'Länge':'19 m' });
const haft = q => line('Haftunterlage', q, { 'Zu Teppichboden':'Piumera', 'Ausführung':'120 cm', Bahnen:'2' });
// Zweiter Rechner (blocks/tp-teppich-wunschmass.liquid): echte Flaeche, immer 0,01 m2.
const wm = (q, form, props) => line('Teppich Wunschmaß', q, { Form: form, 'Fläche (berechnet)': '1,00 m²', ...props }, true);
const stueck = q => line('Sockelleiste', q, {});
const muster = () => line('Kostenloses Muster', 1, { Produkt:'Piumera', Farbe:'Sand', _Quellprodukt:'piumera' });
const faelle = [
 ['ehrlich: Meterware+Leiste+Haft+Stueck+Muster', [meter(12), leiste(19), haft(5), stueck(3), muster()], false, {passt:2, klein:0}],
 ['ehrlich: Teppich nach Mass + Kettel', [mass(600), kettel(1000)], false, {passt:2}],
 ['ehrlich: Mindestpreis (Menge groesser)', [mass(112,'50 × 50 cm')], false, {passt:1}],
 ['ehrlich: Raummass cm-genau 365x301', [raum(1099)], false, {passt:1}],
 ['ehrlich: Raummass 365x302 rundet ab auf 1102 (Rechner: Math.round)', [line('Raum', 1102, { Art:'Raummaß', 'Ihre Breite':'365 cm', 'Gewünschte Länge':'302 cm', 'Fläche':'11,02 m²' }, true)], false, {passt:1}],
 ['MANIPULIERT: Raummass 365x302 mit 1101', [line('Raum', 1101, { Art:'Raummaß', 'Ihre Breite':'365 cm', 'Gewünschte Länge':'302 cm' }, true)], true, {klein:1}],
 ['ehrlich: Teppich nach Mass 201x301 rundet auf 606 (605,01)', [mass(606,'201 × 301 cm')], false, {passt:1}],
 ['MANIPULIERT: Teppich nach Mass 201x301 mit 605', [mass(605,'201 × 301 cm')], true, {klein:1}],
 ['ehrlich: rund Ø 200 + Kettel 628', [mass(400,'Ø 200 cm','Rund'), kettel(628)], false, {passt:2}],
 ['ehrlich: oval 200x300 + Kettel 793', [mass(600,'200 × 300 cm','Oval'), kettel(793)], false, {passt:2}],
 ['MANIPULIERT: Issue-Fall 724->90 EUR (Menge 75 statt 600)', [mass(75), kettel(1000)], true, {klein:1}],
 ['MANIPULIERT: Meterware 12->2', [meter(2)], true, {klein:1}],
 ['MANIPULIERT: Menge UND Flaechen-Property gefaelscht, Masse echt', [mass(75,'200 × 300 cm','Rechteck',{'Fläche (abgerechnet)':'0,75 m²'})], true, {klein:1}],
 ['MANIPULIERT: Property-Name getauscht (Flaeche aufgerundet) bei 0,01-Produkt', [line('Raum',11,{ 'Ihre Breite':'365 cm','Gewünschte Länge':'301 cm','Fläche (aufgerundet)':'11,00 m²'},true)], true, {klein:1}],
 ['MANIPULIERT: Kettel 1000->100', [mass(600), kettel(100)], true, {klein:1}],
 ['MANIPULIERT: Kettel-Property mitgefaelscht', [mass(600), line('Kettelservice',100,{ 'Zu Teppich':'W','Kante umlaufend':'1,00 m',_Gruppe:'K1'})], true, {klein:1}],
 ['MANIPULIERT: Fussleiste 19->2', [meter(12), leiste(2)], true, {klein:1}],
 ['ehrlich: Wunschmass Rechteck 200x300', [wm(600,'Rechteck',{Breite:'200 cm','Länge':'300 cm'})], false, {passt:1}],
 ['ehrlich: Wunschmass Quadrat 150 mit Formzuschlag', [wm(240,'Quadrat',{'Seitenlänge':'150 cm'})], false, {passt:1}],
 ['ehrlich: Wunschmass Rund 200 (315 Einheiten)', [wm(315,'Rund',{Durchmesser:'200 cm'})], false, {passt:1}],
 ['ehrlich: Wunschmass Oval 200x300 (472 Einheiten)', [wm(472,'Oval',{Breite:'200 cm','Länge':'300 cm'})], false, {passt:1}],
 ['MANIPULIERT: Wunschmass Rechteck 600->80', [wm(80,'Rechteck',{Breite:'200 cm','Länge':'300 cm'})], true, {klein:1}],
 ['MANIPULIERT: Wunschmass Quadrat 225->50', [wm(50,'Quadrat',{'Seitenlänge':'150 cm'})], true, {klein:1}],
 ['MANIPULIERT: Wunschmass Rund 315->300', [wm(300,'Rund',{Durchmesser:'200 cm'})], true, {klein:1}],
 ['MANIPULIERT: Wunschmass Oval 472->400', [wm(400,'Oval',{Breite:'200 cm','Länge':'300 cm'})], true, {klein:1}],
 ['MANIPULIERT: Oval-Kettel 793->700 (frueher unter der Grenze durch)', [mass(600,'200 × 300 cm','Oval'), kettel(700)], true, {klein:1}],
 ['MANIPULIERT: Oval-Kettel knapp 793->785', [mass(600,'200 × 300 cm','Oval'), kettel(785)], true, {klein:1}],
 ['ehrlich: Oval-Kettel gestreckt 100x500 (1050)', [mass(500,'100 × 500 cm','Oval'), kettel(1050)], false, {passt:2}],
 ['ehrlich: Oval-Kettel fast rund 300x310 (958)', [mass(930,'300 × 310 cm','Oval'), kettel(958)], false, {passt:2}],
 ['ehrlich: Oval mit geraden Seiten 200x300 + Kettel 828', [mass(600,'200 × 300 cm','Oval mit geraden Seiten'), kettel(828)], false, {passt:2}],
 ['ehrlich: Oval gerade, Seiten vertauscht 300x200 + Kettel 828', [mass(600,'300 × 200 cm','Oval gerade'), kettel(828)], false, {passt:2}],
 ['MANIPULIERT: Oval-gerade-Kettel 828->826', [mass(600,'200 × 300 cm','Oval mit geraden Seiten'), kettel(826)], true, {klein:1}],
 ['ehrlich: Halbrund 200 + Kettel 514', [mass(200,'200 × 100 cm','Halbrund'), kettel(514)], false, {passt:2}],
 ['ehrlich: Halbrund 199 + Kettel 512', [mass(199,'199 × 100 cm','Halbrund'), kettel(512)], false, {passt:2}],
 ['MANIPULIERT: Halbrund-Kettel 514->512', [mass(200,'200 × 100 cm','Halbrund'), kettel(512)], true, {klein:1}],
 ['ehrlich: Sechseck 200 + Kettel 600 (3 x d)', [mass(400,'200 × 200 cm','Sechseck'), kettel(600)], false, {passt:2}],
 ['MANIPULIERT: Sechseck-Kettel 600->590', [mass(400,'200 × 200 cm','Sechseck'), kettel(590)], true, {klein:1}],
 ['ehrlich: Viertelkreis 150 + Kettel 536', [mass(225,'150 × 150 cm','Viertelkreis'), kettel(536)], false, {passt:2}],
 ['MANIPULIERT: Viertelkreis-Kettel 536->530', [mass(225,'150 × 150 cm','Viertelkreis'), kettel(530)], true, {klein:1}],
 ['ehrlich: Dreieck 200x300 + Kettel 861', [mass(600,'200 × 300 cm','Dreieck'), kettel(861)], false, {passt:2}],
 ['MANIPULIERT: Dreieck-Kettel 861->855', [mass(600,'200 × 300 cm','Dreieck'), kettel(855)], true, {klein:1}],
 ['ehrlich: Achteck 200 + Kettel 663', [mass(400,'200 × 200 cm','Achteck'), kettel(663)], false, {passt:2}],
 ['MANIPULIERT: Achteck-Kettel 663->650', [mass(400,'200 × 200 cm','Achteck'), kettel(650)], true, {klein:1}],
 ['ehrlich: Abgerundete Ecken R 30 + Kettel 948', [mass(600,'200 × 300 cm','Abgerundete Ecken',{Eckradius:'30 cm'}), kettel(948)], false, {passt:2}],
 ['ehrlich: Abgerundete Ecken ohne Radius + Kettel 1000', [mass(600,'200 × 300 cm','Abgerundete Ecken'), kettel(1000)], false, {passt:2}],
 ['MANIPULIERT: Abgerundete Ecken R 30, Kettel 948->940', [mass(600,'200 × 300 cm','Abgerundete Ecken',{Eckradius:'30 cm'}), kettel(940)], true, {klein:1}],
 ['MANIPULIERT: alle Properties entfernt bei 0,01-Produkt', [line('Teppich nach Maß',50,{},true)], true, {unlesbar:1}],
 ['Waise: Kettel ohne Teppich', [kettel(1000,'K9'), stueck(1)], true, {waise:1}],
 ['Unlesbar: Masse Muell', [mass(600,'<b>x</b>')], true, {unlesbar:1}],
];

// Dasselbe Mass zweimal im Warenkorb legt Shopify zu einer Zeile zusammen: kein Alarm, aber die Stueckzahl muss da stehen.
for (const [name, zeile, erwartet] of [
  ['Meterware 400 x 300 zweimal', meter(24), '2 STÜCK à 400 × 300 cm'],
  ['Raummass 365 x 302 zweimal', line('Raum', 2204, { 'Ihre Breite':'365 cm', 'Gewünschte Länge':'302 cm' }, true), '2 STÜCK à 365 × 302 cm'],
  ['Meterware einmal', meter(12), null],
  ['Meterware mit krummer Menge', meter(13), null],
  ['Teppich nach Mass mit Mindestmenge (50 x 50, 100 statt 25)', mass(100, '50 × 50 cm'), null],
]) {
  test(`Stueckzahl: ${name}`, async () => {
    const html = await eng.parseAndRender(tpl, {
      name: '#1042', created_at: '2026-09-19T10:00:00Z', email: 'k@example.com', line_items: [zeile],
      customer: { name: 'Test' }, shipping_address: { address1: 'Weg 1', zip: '16515', city: 'Oranienburg' },
    });
    assert.equal(/\d+ STÜCK à/.test(html), Boolean(erwartet));
    if (erwartet) assert.ok(html.includes(erwartet));
    assert.doesNotMatch(html, /MENGE ZU KLEIN/);
  });
}

for (const [name, items, alarm, erw] of faelle) {
  test(name, async () => {
    const html = await eng.parseAndRender(tpl, {
      name: '#1042', created_at: '2026-09-19T10:00:00Z', email: 'k@example.com', line_items: items,
      customer: { name: 'Test' }, shipping_address: { address1: 'Weg 1', zip: '16515', city: 'Oranienburg' },
    });
    const ist = {
      passt: (html.match(/>passt</g) || []).length,
      klein: (html.match(/MENGE ZU KLEIN/g) || []).length,
      waise: (html.match(/Service ohne Teppich/g) || []).length,
      unlesbar: (html.match(/Maß fehlt oder nicht lesbar/g) || []).length,
    };
    assert.equal(html.includes('NICHT ZUSCHNEIDEN'), alarm, 'Warnbanner');
    for (const k of Object.keys(erw)) assert.equal(ist[k], erw[k], k);
    assert.ok(!html.includes('<b>x</b>'), 'Kundeneingaben muessen escaped sein');
  });
}

test('Festpreis-Zeile: kein Alarm, Hinweis auf das Quellprodukt, erkannt nur an SKU und Handle', async () => {
  const fp = (sku, handle) => ({ title: 'Wovena Teppich nach Maß', quantity: 1, sku, variant_title: 'Sand · 200 × 300 cm, gekettelt',
    properties: P({ '_Maße': '200 × 300 cm', _Einfassung: 'Gekettelt', _Quellprodukt: 'wovena-teppich-nach-mass' }),
    product: { handle, metafields: { custom: {}, grosshandel: {} } }, variant: { metafields: { lieferant: {} } } });
  const html = await eng.parseAndRender(tpl, { line_items: [fp('FP-777-R-200x300-K', 'fp-wovena-teppich-nach-mass')], attributes: {} });
  assert.match(html, /Festpreis-Zeile<\/strong><br><span[^>]*>ID am Quellprodukt nachsehen:<\/span><br>wovena-teppich-nach-mass/);
  assert.match(html, /Maß und Preis stehen fest am Artikel, Menge = Stück/);
  assert.ok(!html.includes('NICHT ZUSCHNEIDEN'));
  assert.ok(!html.includes('Großhändler-ID fehlt'));
  // Nur die SKU reicht nicht: ein fremdes Produkt mit FP-SKU bleibt eine normale Zeile.
  const fremd = await eng.parseAndRender(tpl, { line_items: [fp('FP-777-R-200x300-K', 'anderes-produkt')], attributes: {} });
  assert.ok(!fremd.includes('Maß und Preis stehen fest am Artikel'));
});

test('Wunschmass-Pauschale mit "Maße": kein Alarm "MENGE ZU KLEIN", erkannt nur am Handle', async () => {
  const pausch = (handle) => ({ ...line('Wunschmaß-Pauschale', 1, { 'Zu Teppich': 'Wovena', Farbe: 'Sand', 'Maße': '200 × 300 cm', _Gruppe: 'K1' }), product: { handle, metafields: { custom: {}, grosshandel: {} } } });
  const html = await eng.parseAndRender(tpl, { line_items: [mass(600), kettel(1000), pausch('wunschmass-pauschale')] });
  assert.ok(!html.includes('MENGE ZU KLEIN'));
  assert.ok(!html.includes('NICHT ZUSCHNEIDEN'));
  assert.equal((html.match(/>passt</g) || []).length, 2, 'Teppich und Kettel werden weiter geprueft');
  // Ein anderes Produkt mit denselben Properties bleibt eine gepruefte Hauptzeile.
  const fremd = await eng.parseAndRender(tpl, { line_items: [mass(600), kettel(1000), pausch('anderes-produkt')] });
  assert.ok(fremd.includes('MENGE ZU KLEIN'));
});

test('gerechnet wird aus den Massen, nie aus der Flaechen-Property', () => {
  const pruefung = tpl.slice(tpl.indexOf('Masspruefung. Alles in ganzen Zahlen'));
  assert.doesNotMatch(pruefung, /when 'Fläche/);
  assert.match(tpl, /line\.product\.metafields\.custom\.preis_pro_001_qm/);
});

test('jede Division ist engine-unabhaengig abgerundet', () => {
  const ohne = [...tpl.matchAll(/\| divided_by: \d+\b(?! \| floor)/g)];
  assert.equal(ohne.length, 0);
});

// Gemeinsamer Rollenbestand (Inhaber 10.10.2026): Teppich nach Mass mit
// custom.zuschnitt_von_rolle, Rollenverbrauch ueber ein 0-EUR-Bundle. In der
// Bestellung steht die Rollenware als Bundle-Komponente (line.groups, 0 EUR).
const yasminProd = { metafields: { custom: { preis_pro_001_qm: true, zuschnitt_von_rolle: 'gid://shopify/Product/2' }, service: { max_breite_cm: 400 }, grosshandel: { sku: 'X1' } } };
const rolleProd = { metafields: { custom: { max_roll_laenge_cm: 2000 }, grosshandel: { sku: 'X1' } } };
const yasmin = (q, m = '200 × 300 cm', extra = {}) => ({ ...mass(q, m, 'Rechteck', { _Gruppe: 'Y1', _Rollenzuschnitt: '200', ...extra }), title: 'Passion Yasmin Kettelteppich nach Maß', product: yasminProd });
const yKettel = q => kettel(q, 'Y1');
const komponente = (q, art = 'groups') => ({ title: 'Passion Yasmin Anthrazit – Sonderposten, 400 cm', quantity: q, sku: 'S', variant_title: 'Default Title', properties: [], product: rolleProd, variant: { metafields: { lieferant: {} } }, final_price: 0, ...(art === 'groups' ? { groups: [{ title: 'Zuschnitt von der Rolle' }] } : {}) });
const bundleZeile = (q, cm = '200 cm') => ({ title: 'Zuschnitt von der Rolle – Passion Yasmin Anthrazit', quantity: q, sku: '', variant_title: cm, properties: P({ 'Zu Teppich': 'Passion Yasmin', Rollenzuschnitt: cm, _Gruppe: 'Y1' }), product: { metafields: {} }, variant: { metafields: { lieferant: {} } }, final_price: 0 });
const meterYasmin = q => ({ ...meter(q), title: 'Passion Yasmin Anthrazit – Sonderposten, 400 cm', product: rolleProd, final_price: 4195 });
const render = items => eng.parseAndRender(tpl, { name: '#1100', created_at: '2026-10-10T10:00:00Z', email: 'k@example.com', line_items: items, customer: { name: 'Test' } });
const rollFaelle = [
  ['ehrlich: 2 x 3 m braucht 200 cm = 8 Einheiten, Komponente 8', [yasmin(600), yKettel(1000), komponente(8)], 'passt', false],
  ['ehrlich: Komponente ohne line.groups, nur Preis 0', [yasmin(600), yKettel(1000), komponente(8, 'preis')], 'passt', false],
  ['ehrlich: Shopify zeigt die Bundle-Zeile statt der Komponente', [yasmin(600), yKettel(1000), bundleZeile(1)], 'passt', false],
  ['ehrlich: 2,5 x 7 m braucht 700 cm = 28 Einheiten', [yasmin(1750, '250 × 700 cm'), komponente(28)], 'passt', false],
  ['ehrlich: 201 x 301 cm braucht 201 cm = 9 Einheiten', [yasmin(606, '201 × 301 cm'), komponente(9)], 'passt', false],
  ['ehrlich: gemischter Warenkorb Meterware + Massteppich', [meterYasmin(12), yasmin(600), yKettel(1000), komponente(8)], 'passt', false],
  ['MANIPULIERT: Zuschnittzeile entfernt', [yasmin(600), yKettel(1000)], 'NICHT VOLL ABGEBUCHT', true],
  ['MANIPULIERT: kleinere Zuschnittvariante (175 cm = 7)', [yasmin(600), yKettel(1000), komponente(7)], 'NICHT VOLL ABGEBUCHT', true],
  ['MANIPULIERT: Zuschnitt ohne Teppich (0 EUR Rollenware)', [komponente(8)], 'OHNE TEPPICH', true],
  ['Unlesbar: Masse des Massteppichs fehlen', [{ ...yasmin(600), properties: P({ _Gruppe: 'Y1' }) }, komponente(8)], 'NICHT PRÜFBAR', true],
  ['MANIPULIERT: Bundle-Zeile ohne Teppich', [bundleZeile(1)], 'OHNE TEPPICH', true],
];
for (const [name, items, erwartet, alarm] of rollFaelle) {
  test(`Rollenbestand – ${name}`, async () => {
    const html = await render(items);
    assert.ok(html.includes(erwartet), `erwartet "${erwartet}"`);
    assert.equal(/ROLLENBESTAND NICHT|OHNE TEPPICH – NICHTS/.test(html), alarm, 'Rollen-Alarm');
    if (!alarm) assert.ok(!html.includes('NICHT ZUSCHNEIDEN'), 'ehrliche Bestellung ohne Warnbanner');
    // Die Komponentenzeile ist nie ein eigener Zuschnitt.
    if (items.some(i => i.product === rolleProd && i.final_price === 0)) assert.ok(html.includes('Bestandsabgang zum Maßteppich'));
  });
}
// Seit 2026-10-14 kostet der Zuschnitt 0,57 EUR = eine Einheit des Teppichs;
// die Hauptzeile hat dafuer eine Einheit weniger und "_Einheit im Zuschnitt" = 1.
const komponente057 = q => ({ ...komponente(q), final_price: 57 });
test('Rollenbestand 0,57 EUR – Teppich mit einer Einheit weniger ist ehrlich', async () => {
  const html = await render([yasmin(599, '200 × 300 cm', { '_Einheit im Zuschnitt': '1' }), yKettel(1000), komponente057(8)]);
  assert.ok(html.includes('passt'));
  assert.ok(!/MENGE (ZU KLEIN|PASST NICHT)/.test(html), 'keine Mengenwarnung');
  assert.ok(!/ROLLENBESTAND NICHT|OHNE TEPPICH – NICHTS/.test(html));
  assert.ok(html.includes('Bestandsabgang zum Maßteppich'), 'Komponente bleibt Bestandsabgang (line.groups)');
});

function gerichteterTeppich(masse = '200 × 300 cm', quelle = 101, breite = 400) {
  const t = yasmin(599, masse, { '_Einheit im Zuschnitt': '1' });
  return { ...t, product: { ...t.product, metafields: {
    ...t.product.metafields,
    custom: { ...t.product.metafields.custom, rollenzuschnitt_richtung: 'laengs' },
    service: { ...t.product.metafields.service, max_breite_cm: breite, einfass_basis: { value: { id: quelle } } },
  } } };
}
function gerichteterAbgang(menge, quelle = 101) {
  const k = komponente057(menge);
  return { ...k, product: { ...k.product, id: quelle } };
}
test('Gerichteter Rollenbestand: Breite quer, Länge längs ohne stille Drehung', async () => {
  const html = await render([gerichteterTeppich(), yKettel(1000), gerichteterAbgang(12)]);
  assert.match(html, /300 cm = 12 m² Bestand/);
  assert.doesNotMatch(html, /ROLLENBESTAND NICHT|NICHT ZUSCHNEIDEN/);
  const falsch = await render([gerichteterTeppich(), yKettel(1000), gerichteterAbgang(8)]);
  assert.match(falsch, /ROLLENBESTAND NICHT VOLL ABGEBUCHT/);
  const zuBreit = await render([gerichteterTeppich('500 × 300 cm'), gerichteterAbgang(12)]);
  assert.match(zuBreit, /ROLLENBESTAND NICHT PRÜFBAR/);
});

test('Gerichteter Rollenbestand: Mehrabgang einer fremden Quelle kaschiert keine Fehlmenge', async () => {
  const t2 = gerichteterTeppich('200 × 300 cm', 102, 500);
  const korrekt = await render([gerichteterTeppich(), gerichteterAbgang(12), t2, gerichteterAbgang(15, 102)]);
  assert.doesNotMatch(korrekt, /ROLLENBESTAND NICHT/);
  const falsch = await render([gerichteterTeppich(), gerichteterAbgang(8), t2, gerichteterAbgang(19, 102)]);
  assert.match(falsch, /ROLLENBESTAND NICHT VOLL ABGEBUCHT/);
  assert.match(falsch, /Mehrbestand einer anderen Rolle/);
});

test('Gemischte alte und gerichtete Quellen: eigener Alt-Abgang bleibt erforderlich', async () => {
  const alt = yasmin(599, '200 × 300 cm', { '_Einheit im Zuschnitt': '1' });
  alt.product = { ...alt.product, metafields: { ...alt.product.metafields, service: { ...alt.product.metafields.service, einfass_basis: { value: { id: 101 } } } } };
  const neu = gerichteterTeppich('200 × 300 cm', 102, 500);
  const falsch = await render([alt, gerichteterAbgang(5), neu, gerichteterAbgang(18, 102)]);
  assert.match(falsch, /ROLLENBESTAND NICHT VOLL ABGEBUCHT/);
  const korrekt = await render([alt, gerichteterAbgang(8), neu, gerichteterAbgang(15, 102)]);
  assert.doesNotMatch(korrekt, /ROLLENBESTAND NICHT/);
});
test('Rollenbestand 0,57 EUR – Komponente ohne line.groups wird trotzdem erkannt', async () => {
  const k = { ...komponente(8, 'preis'), final_price: 7 };
  const html = await render([yasmin(599, '200 × 300 cm', { '_Einheit im Zuschnitt': '1' }), yKettel(1000), k]);
  assert.ok(html.includes('Bestandsabgang zum Maßteppich'));
  assert.ok(!/ROLLENBESTAND NICHT|MENGE (ZU KLEIN|PASST NICHT)/.test(html));
});
test('Rollenbestand 0,57 EUR – ohne Kennzeichen oder zwei Einheiten weniger bleibt Alarm', async () => {
  const ohne = await render([yasmin(599), yKettel(1000), komponente057(8)]);
  assert.ok(/MENGE (ZU KLEIN|PASST NICHT)/.test(ohne), 'eine Einheit fehlt ohne Kennzeichen');
  const zwei = await render([yasmin(598, '200 × 300 cm', { '_Einheit im Zuschnitt': '1' }), yKettel(1000), komponente057(8)]);
  assert.ok(/MENGE (ZU KLEIN|PASST NICHT)/.test(zwei), 'mehr als eine Einheit fehlt');
});
test('Rollenbestand 0,57 EUR – Kennzeichen an einem normalen Teppich nach Mass wirkt nicht', async () => {
  const html = await render([mass(599, '200 × 300 cm', 'Rechteck', { '_Einheit im Zuschnitt': '1' })]);
  assert.ok(/MENGE (ZU KLEIN|PASST NICHT)/.test(html));
});

test('Rollenbestand – Bestellungen ohne Zuschnitt-Bundle bleiben unveraendert', async () => {
  const html = await render([mass(600), kettel(1000), meter(12), muster()]);
  assert.ok(!html.includes('Rollenbestand'), 'kein Rollenhinweis ohne Massteppich aus der Rolle');
  assert.ok(!html.includes('Bestandsabgang'));
});

test('Rollenbestand – Preis 0 ueberschreibt keinen Alarm einer Rollenware-Zeile', async () => {
  // Rollenware mit 100-%-Rabatt, Mass 2 x 3 m, aber nur 1 m2 bestellt: bleibt
  // MENGE ZU KLEIN und wird nicht zum stillen Bestandsabgang.
  const zeile = { ...mass(1, '200 × 300 cm', 'Rechteck'), title: 'Passion Yasmin Anthrazit – Sonderposten, 400 cm', product: rolleProd, final_price: 0 };
  const html = await render([zeile]);
  assert.ok(html.includes('MENGE PASST NICHT ZUM MASS'));
  assert.ok(!html.includes('Bestandsabgang zum Maßteppich'));
});

// Laengenware (Profile nach Mass, custom.preis_pro_001_lfm, seit 2026-10-16):
// Menge = "Länge je Stück" x "Anzahl" in cm, und zwar genau. Vorbild:
// operations/lib/resolve.mjs (masspruefung) - nur synthetische Testdaten.
const lfmProd = (feld = true) => ({ metafields: { custom: { preis_pro_001_lfm: feld }, grosshandel: { sku: 'G-1' } } });
const profil = (q, props = { 'Länge je Stück': '95 cm', 'Anzahl': '10 Stück', 'Gesamtlänge': '9,50 m', 'Bohrung': 'gebohrt', _Gruppe: 'L1' }, feld = true) =>
  ({ title: 'Testkante nach Maß', quantity: q, sku: 'TEST-PROFIL-1', variant_title: 'Messing poliert', properties: P(props), product: lfmProd(feld), variant: { metafields: { lieferant: {} } } });
const lfmFaelle = [
  ['ehrlich: 10 × 95 cm = 950', [profil(950)], 'passt', null],
  ['ehrlich: Metafeld als Objekt mit value', [profil(950, undefined, { value: true })], 'passt', null],
  ['ehrlich: gemischt mit Teppich nach Mass, Kettel, Meterware, Muster', [profil(950), mass(600), kettel(1000), meter(12), muster()], 'passt', null],
  ['MANIPULIERT: /cart/change.js 950 -> 1', [profil(1)], 'MENGE ZU KLEIN', 'kleiner'],
  ['MANIPULIERT: knapp 950 -> 940', [profil(940)], 'MENGE ZU KLEIN', 'kleiner'],
  ['Grenze: Menge UND Anzahl gefaelscht = kleinerer Zuschnitt zum richtigen Preis', [profil(95, { 'Länge je Stück': '95 cm', 'Anzahl': '1 Stück', 'Gesamtlänge': '9,50 m', 'Bohrung': 'gebohrt', _Gruppe: 'L1' })], 'passt', null],
  ['Abweichung: Menge 960 statt 950', [profil(960)], 'MENGE ZU GROSS', 'mehr'],
  ['MANIPULIERT: "Länge je Stück" entfernt', [profil(950, { 'Anzahl': '10 Stück', 'Bohrung': 'gebohrt', _Gruppe: 'L1' })], 'Maßangabe fehlt', 'kleiner'],
  ['MANIPULIERT: alle Properties entfernt', [profil(1, {})], 'Maßangabe fehlt', 'kleiner'],
  ['MANIPULIERT: "Maße" statt Laenge (Flaechenrechnung umgehen)', [profil(1, { 'Maße': '1 × 1 cm', _Gruppe: 'L1' })], 'Maßangabe fehlt', 'kleiner'],
  ['Unlesbar: Anzahl fehlt', [profil(950, { 'Länge je Stück': '95 cm', 'Bohrung': 'gebohrt' })], 'Maß fehlt oder nicht lesbar', 'kleiner'],
  ['Unlesbar: Laenge ist Markup', [profil(950, { 'Länge je Stück': '<b>x</b>', 'Anzahl': '10 Stück' })], 'Maß fehlt oder nicht lesbar', 'kleiner'],
];
for (const [name, items, erwartet, banner] of lfmFaelle) {
  test(`Laengenware – ${name}`, async () => {
    const html = await render(items);
    assert.ok(html.includes(erwartet), `erwartet "${erwartet}"`);
    assert.equal(html.includes('MENGE PASST NICHT ZUM MASS'), banner !== null, 'Warnbanner');
    if (banner === 'kleiner') assert.ok(html.includes('mit kleinerer Menge bezahlt'));
    if (banner === 'mehr') assert.ok(html.includes('Bei Längenware ist mehr bezahlt') && !html.includes('mit kleinerer Menge bezahlt'));
    assert.ok(!html.includes('<b>x</b>'), 'Kundeneingaben muessen escaped sein');
  });
}

test('Laengenware – Zuschnitt und Bohrung statt der Rohangaben, Soll genau', async () => {
  const html = await render([profil(950)]);
  assert.match(html, /<strong>Zuschnitt: 10 × 95 cm<\/strong>/);
  assert.match(html, /<strong>Bohrung: gebohrt<\/strong>/);
  assert.ok(html.includes('Soll genau 950 × 0,01 m'));
  assert.ok(!html.includes('Länge je Stück: 95 cm') && !html.includes('Anzahl: 10 Stück'), 'Rohangaben nicht doppelt');
  assert.ok(html.includes('Gesamtlänge: 9,50 m'), 'uebrige Properties bleiben');
  const zu = await render([profil(940)]);
  assert.ok(zu.includes('bestellt 940, zum Maß gehören genau 950 × 0,01 m'));
});

test('Laengenware – fehlende Bohrung faellt auf, Bohrung wird escaped', async () => {
  const ohne = await render([profil(950, { 'Länge je Stück': '95 cm', 'Anzahl': '10 Stück' })]);
  assert.match(ohne, /Bohrung: <span style="color:#a62020;">keine Angabe<\/span>/);
  const markup = await render([profil(950, { 'Länge je Stück': '95 cm', 'Anzahl': '10 Stück', 'Bohrung': '<b>x</b>' })]);
  assert.ok(markup.includes('Bohrung: &lt;b&gt;x&lt;/b&gt;'));
});

test('Laeufer – Einfassung statt Bohrung, Service- und Pauschalezeile ohne Alarm', async () => {
  const lauf = profil(700, { 'Länge je Stück': '350 cm', 'Anzahl': '2 Stück', 'Gesamtlänge': '7,00 m', 'Einfassung': 'Baumwollband', 'Bandfarbe': 'Mohn', _Gruppe: 'L2' });
  const band = { title: 'Einfassung Läufer-Schnittkanten', quantity: 2, sku: 'TEST-EINF-65', variant_title: '65 cm / Baumwollband Mohn',
    properties: P({ 'Zu Teppich': 'Testläufer', 'Einfassung': 'Baumwollband', 'Bandfarbe': 'Mohn', _Gruppe: 'L2' }), product: { metafields: { grosshandel: { sku: 'G-2' } } }, variant: { metafields: { lieferant: {} } } };
  const pausch = { title: 'Pauschale', quantity: 2, sku: 'TEST-PAUSCH', variant_title: 'Default Title',
    properties: P({ 'Zu Teppich': 'Testläufer', 'Läufer': '2 × 350 cm', _Gruppe: 'L2' }), product: { metafields: {} }, variant: { metafields: { lieferant: {} } } };
  const html = await render([lauf, band, pausch]);
  assert.match(html, /<strong>Zuschnitt: 2 × 350 cm<\/strong>/);
  assert.match(html, /<strong>Einfassung: Baumwollband, Bandfarbe Mohn<\/strong>/);
  assert.ok(!html.includes('Bohrung'), 'bei Laeufern keine Bohrung');
  assert.ok(!html.includes('MENGE PASST NICHT ZUM MASS'));
  assert.ok(html.includes('Soll genau 700 × 0,01 m'));
});

test('Laeufer ohne Einfassung-Angabe: "Einfassung: keine Angabe" statt Bohrung', async () => {
  const lauf = profil(700, { 'Länge je Stück': '350 cm', 'Anzahl': '2 Stück', _Gruppe: 'L3' });
  lauf.product.type = 'Läufer nach Maß';
  const html = await render([lauf]);
  assert.match(html, /<strong>Einfassung: <span style="color:#a62020;">keine Angabe<\/span><\/strong>/);
  assert.ok(!html.includes('Bohrung'));
});

test('Laengenware – ohne Metafeld bleibt die Zeile ungeprueft wie bisher', async () => {
  const html = await render([profil(1, undefined, false)]);
  assert.ok(!html.includes('Zuschnitt:') && !html.includes('NICHT ZUSCHNEIDEN'));
  assert.ok(html.includes('Länge je Stück: 95 cm'), 'Rohangaben wie bei jedem Produkt');
});

test('Laengenware – zu klein und zu gross zugleich: Banner fuer zu wenig gewinnt', async () => {
  const html = await render([profil(960), mass(75)]);
  assert.ok(html.includes('MENGE ZU GROSS') && html.includes('MENGE ZU KLEIN'));
  assert.ok(html.includes('mit kleinerer Menge bezahlt'));
});

test('Laengenware – die Mail liest das Metafeld, nicht nur die Properties', () => {
  assert.match(tpl, /line\.product\.metafields\.custom\.preis_pro_001_lfm/);
});

// --- Echte Umfaenge: die ganzzahlige Naeherung der Mail weicht hoechstens 1 cm ab ----

import { createRequire } from 'node:module';
createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const M = globalThis.TPMass;
const sollAusMail = async (form, w, l, ecke) => {
  const extra = ecke ? { Eckradius: `${ecke} cm` } : {};
  const html = await eng.parseAndRender(tpl, { line_items: [mass(w * l, `${w} × ${l} cm`, form, extra), kettel(1)] });
  return Number(html.match(/zum Maß gehören mind\. (\d+) × 0,01 m</)[1]);
};

test('Umfang neuer Formen: Mail-Naeherung hoechstens 1 cm unter dem Rechenkern, nie darueber', async () => {
  const faelle = [];
  for (const d of [50, 99, 150, 201, 333, 400, 777, 1000]) {
    faelle.push(['Sechseck', 'sechseck', d, d], ['Achteck', 'achteck', d, d], ['Viertelkreis', 'viertelkreis', d, d]);
  }
  for (const [w, l] of [[50, 50], [99, 301], [200, 300], [237, 368], [400, 1000], [333, 777]]) {
    faelle.push(['Dreieck', 'dreieck', w, l]);
    for (const r of [0, 10, 20, 30]) faelle.push(['Abgerundete Ecken', 'abgerundete-ecken', w, l, r]);
  }
  for (const [name, key, w, l, r] of faelle) {
    const kern = M.kanteEinheiten(M.umfangM(key, w, l, r));
    const mail = await sollAusMail(name, w, l, r);
    assert.ok(mail <= kern + 1 && mail >= kern - 1, `${name} ${w} x ${l} R ${r ?? '-'}: Mail ${mail}, Kern ${kern}`);
  }
});

// --- Formzuschlag ---------------------------------------------------------------

const rund = (fz = '4900') => mass(400, 'Ø 200 cm', 'Rund', { 'Kante umlaufend': '6,28 m', ...(fz ? { _Formzuschlag: fz } : {}) });
const zuschlagZeile = (q, g = 'K1', handle = 'formzuschlag') => { const z = line('Formzuschlag', q, { 'Zu Teppich': 'Wovena', Farbe: 'Sand', Form: 'Rund', _Gruppe: g }); z.product = { ...z.product, handle }; return z; };
const mail = items => eng.parseAndRender(tpl, { line_items: items });
// Review PR 2419: Pflicht aus der Produktregel (line.product.metafields.service.formzuschlag),
// nicht aus Kennungen, die der Kunde entfernen kann.
const mitRegel = (zeile, regel = { rund_oval: { fest_cent: 4900 }, sonder: { prozent: 5 } }) =>
  ({ ...zeile, product: { metafields: { ...zeile.product.metafields, service: { formzuschlag: { value: regel } } } } });
const ohneProps = (zeile, ...keys) => ({ ...zeile, properties: zeile.properties.filter(p => !keys.includes(p[0] ?? p.first)) });


test('Formzuschlag: passende Zeile ist keine Ware und kein Alarm', async () => {
  // Die Zuschlagzeile gehoert zu einem Teppich, dessen Produkt die Regel traegt.
  const html = await mail([mitRegel(rund()), kettel(628), zuschlagZeile(4900)]);
  assert.ok(html.includes('<strong>Formzuschlag</strong>'));
  assert.ok(!html.includes('FORMZUSCHLAG FEHLT'));
  assert.ok(!html.includes('NICHT ZUSCHNEIDEN'));
  assert.equal((html.match(/>passt</g) || []).length, 2);
});

test('Formzuschlag: fehlende oder zu kleine Zeile meldet die Mail', async () => {
  for (const items of [[rund(), kettel(628)], [rund(), kettel(628), zuschlagZeile(4800)], [rund(), kettel(628), zuschlagZeile(4900, 'K2')]]) {
    const html = await mail(items);
    assert.ok(html.includes('FORMZUSCHLAG FEHLT – VOR DEM ZUSCHNITT PRÜFEN.'));
    assert.match(html, /zur Form gehören 4900 × 0,01 €/);
  }
  // Zuschlagzeile ohne Teppich ist eine Waise.
  assert.ok((await mail([zuschlagZeile(4900, 'K9')])).includes('Service ohne Teppich'));
  // Ohne _Formzuschlag (Rechteck, Produkt ohne Regel) keine Meldung.
  assert.ok(!(await mail([mass(600), kettel(1000)])).includes('FORMZUSCHLAG'));
});

test('Formzuschlag: Produktregel verlangt den Zuschlag, auch ohne _Formzuschlag, _Gruppe oder Form', async () => {
  const pflicht = /FORMZUSCHLAG FEHLT[\s\S]*zur Form gehört laut Produkt ein Formzuschlag/;
  for (const zeile of [
    ohneProps(rund(null), '_Gruppe'),
    ohneProps(rund(null), 'Form', '_Gruppe'),
    ohneProps(mass(600, '200 × 300 cm', 'Rechteck', { Eckradius: '30 cm' }), 'Form'),
  ]) {
    const html = await mail([mitRegel(zeile)]);
    assert.ok(html.includes('FORMZUSCHLAG FEHLT – VOR DEM ZUSCHNITT PRÜFEN.'));
    assert.match(html, pflicht);
  }
  // _Gruppe entfernt, Zuschlagzeile noch da: deckt den Teppich nicht.
  assert.match(await mail([mitRegel(ohneProps(rund(), '_Gruppe')), zuschlagZeile(4900)]), /FORMZUSCHLAG FEHLT/);
  // Mit Zeile und _Formzuschlag: wie bisher, kein Alarm.
  assert.ok(!(await mail([mitRegel(rund()), kettel(628), zuschlagZeile(4900)])).includes('FORMZUSCHLAG FEHLT'));
  // Rechteck, Gruppe ohne Eintrag oder 0: keine Pflicht.
  assert.ok(!(await mail([mitRegel(mass(600), { rund_oval: { fest_cent: 4900 } }), kettel(1000)])).includes('FORMZUSCHLAG'));
  assert.ok(!(await mail([mitRegel(rund(null), { sonder: { fest_cent: 900 } }), kettel(628)])).includes('FORMZUSCHLAG FEHLT'));
  assert.ok(!(await mail([mitRegel(rund(null), { rund_oval: { fest_cent: 0 } }), kettel(628)])).includes('FORMZUSCHLAG FEHLT'));
});

test('Formzuschlag: Haupt- und Zuschlagzeile nach Produkt, nie nach Properties (Review PR 2419, Runde 2)', async () => {
  const fehlt = 'FORMZUSCHLAG FEHLT – VOR DEM ZUSCHNITT PRÜFEN.';
  // "Zu Teppich" an der Teppichzeile tarnt sie nicht als Service.
  const getarnt = rund(null); getarnt.properties = [...getarnt.properties, ['Zu Teppich', 'Wovena']];
  assert.ok((await mail([mitRegel(getarnt)])).includes(fehlt));
  // Fremde Zeile mit passenden Properties deckt nicht und ist keine "keine Ware"-Zeile.
  const fremd = zuschlagZeile(4900, 'K1', 'fussleiste');
  const html = await mail([mitRegel(rund()), kettel(628), fremd]);
  assert.ok(html.includes(fehlt));
  assert.ok(!html.includes('<strong>Formzuschlag</strong>'));
  // Die echte Zuschlagzeile zaehlt auch ohne "Form"/"Zu Teppich".
  const nackt = zuschlagZeile(4900); nackt.properties = [['_Gruppe', 'K1']];
  const ok = await mail([mitRegel(rund()), kettel(628), nackt]);
  assert.ok(!ok.includes('FORMZUSCHLAG FEHLT'));
  assert.ok(ok.includes('<strong>Formzuschlag</strong>'));
  // Mass entfernt oder Anfrageform als Tarnung: Pflicht bleibt.
  assert.ok((await mail([mitRegel(ohneProps(rund(null), 'Maße', 'Form'))])).includes(fehlt));
  assert.ok((await mail([mitRegel(mass(400, 'Ø 200 cm', 'Skizze'))])).includes(fehlt));
  // Zwei Teppiche einer Gruppe teilen sich keine Zuschlagzeile.
  assert.ok((await mail([mitRegel(rund()), mitRegel(rund()), zuschlagZeile(4900)])).includes(fehlt));
  // Fester Zuschlag: ein verkleinertes _Formzuschlag hilft nicht.
  assert.ok((await mail([mitRegel(rund('1')), kettel(628), zuschlagZeile(1)])).includes(fehlt));
  assert.match(await mail([mitRegel(rund('1')), kettel(628), zuschlagZeile(1)]), /zur Form gehören 4900 × 0,01 €/);
});

// Festpreis-Teppich von der Restrolle (w-672): In der Bestellung steht nur die Rollenware, ihre Gruppe
// traegt den Titel des Festpreis-Artikels samt Mass.
const fpKomponente = (q, stueck = 1) => ({ ...komponente(q), final_price: 3895,
  groups: [{ title: 'Passion Yasmin Kettelteppich nach Maß · 80 × 150 cm, gekettelt', quantity: stueck }] });
test('Festpreis-Rollenteppich: Mass und Stueckzahl statt Fehlalarm "ohne Teppich"', async () => {
  const html = await render([fpKomponente(8, 2)]);
  assert.match(html, /2 Stück: Passion Yasmin Kettelteppich nach Maß · 80 × 150 cm, gekettelt/);
  assert.match(html, /8 m² Rollenbestand/);
  assert.ok(!/OHNE TEPPICH|NICHT ZUSCHNEIDEN|nicht separat zuschneiden/.test(html));
  // Sonderform: zwischen Mass und "gekettelt" steht die Form.
  const rund = await render([{ ...fpKomponente(8), groups: [{ title: 'Passion Yasmin Kettelteppich nach Maß · Ø 180 cm, rund, gekettelt', quantity: 1 }] }]);
  assert.match(rund, /1 Stück: Passion Yasmin Kettelteppich nach Maß · Ø 180 cm, rund, gekettelt/);
  assert.ok(!/OHNE TEPPICH/.test(rund));
});
test('Festpreis-Rollenteppich deckt nie den fehlenden Zuschnitt eines anderen Teppichs', async () => {
  const html = await render([yasmin(600), yKettel(1000), fpKomponente(8)]);
  assert.match(html, /ROLLENBESTAND NICHT VOLL ABGEBUCHT/);
  const g = gerichteterAbgang(8);
  const gerichtet = await render([gerichteterTeppich(), yKettel(1000), { ...g, groups: fpKomponente(8).groups }]);
  assert.match(gerichtet, /ROLLENBESTAND NICHT VOLL ABGEBUCHT/);
});
