import test from 'node:test';
import assert from 'node:assert/strict';
import { shopLieferzeitAusText, ankunftLautAb, lieferzeitAbgleich, lieferzeitAbgleiche, lieferzeitBefunde, lieferzeitBericht, shopLieferzeitJePosition, TOLERANZ_TAGE, WEITERGABE_TAGE } from '../lib/lieferzeit-abgleich.mjs';

const SHOP = 'ca. 4–6 Wochen (Fertigung beim Hersteller), Lieferung erst ab Januar 2027';
const UPS = { art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } };

test('Shop-Lieferzeit: Spanne in Kalendertagen, Werktage umgerechnet, "erst ab" als frühester Tag', () => {
  assert.deepEqual(shopLieferzeitAusText(SHOP), { text: SHOP, spanne: '4–6 Wochen', vonTage: 28, bisTage: 42, fruehestens: '2027-01-01' });
  assert.deepEqual(shopLieferzeitAusText('5–7 Werktage'), { text: '5–7 Werktage', spanne: '5–7 Werktage', vonTage: 7, bisTage: 10, fruehestens: null });
  assert.equal(shopLieferzeitAusText('ca. 5-8 Werktage inkl. Ketteln').spanne, '5–8 Werktage');
  assert.deepEqual([shopLieferzeitAusText('ca. 14 Tage').vonTage, shopLieferzeitAusText('ca. 14 Tage').bisTage], [14, 14]);
  assert.equal(shopLieferzeitAusText('2 bis 3 Wochen, ab Mitte März 2027').fruehestens, '2027-03-15');
  assert.equal(shopLieferzeitAusText('ca. 3 Wochen, lieferbar ab 08.02.2027').fruehestens, '2027-02-08');
  assert.equal(shopLieferzeitAusText('ca. 2–4 Wochen (Zuschnitt und Kettelung), Lieferung vor Weihnachten nicht zugesagt').fruehestens, null);
  for (const leer of ['sofort lieferbar', '', null, undefined, 42, 'ca. 0 Tage', '6–4 Wochen']) assert.equal(shopLieferzeitAusText(leer), null);
});

test('Ankunft laut AB: Versand ab Werk plus Laufzeit; kommt die Ware erst zu uns, plus Weitergabe', () => {
  assert.deepEqual(ankunftLautAb({ tag: '2026-12-18', angaben: UPS, direkt: true }), { tag: '2026-12-21', zuschlagTage: 3 });
  assert.equal(ankunftLautAb({ tag: '2026-12-18', angaben: { art: 'versand', versandart: { text: 'Spedition', weg: 'spedition' } }, direkt: true }).zuschlagTage, 6);
  assert.equal(ankunftLautAb({ tag: '2026-12-18', angaben: { art: 'versand' }, direkt: true }).zuschlagTage, 4);
  assert.deepEqual(ankunftLautAb({ tag: '2026-12-01', angaben: { art: 'ankunft' }, direkt: true }), { tag: '2026-12-01', zuschlagTage: 0 });
  assert.equal(ankunftLautAb({ tag: '2026-12-01', angaben: { art: 'ankunft' }, direkt: false }).zuschlagTage, WEITERGABE_TAGE);
  assert.equal(ankunftLautAb({ tag: '2026-12-01' }).tag, '2026-12-04', 'ohne Angabe: Termin gilt als Ankunft bei uns');
  assert.equal(ankunftLautAb({ tag: '18.12.2026' }), null);
});

test('Abgleich: passt in der Spanne, länger erst über der Toleranz, schneller unter der Spanne', () => {
  const basis = { bestelltAm: '2026-11-14T10:00:00Z', angaben: UPS, direkt: true };
  const passt = lieferzeitAbgleich({ ...basis, tag: '2026-12-18', shop: SHOP });
  assert.deepEqual([passt.stand, passt.tage, passt.ankunft], ['passt', 37, '2026-12-21']);
  assert.equal(passt.kurz, 'Shop: 4–6 Wochen – passt (rund 5,5 Wochen ab Bestellung)');
  assert.match(passt.text, /^Lieferzeit im Shop: „ca\. 4–6 Wochen \(Fertigung beim Hersteller\), Lieferung erst ab Januar 2027“ – passt/);

  const shop = 'ca. 2–3 Wochen (Fertigung beim Hersteller)';   // 14-21 Tage ab 14.11. -> spätestens 05.12.
  const grenze = lieferzeitAbgleich({ ...basis, tag: '2026-12-05', shop });   // Ankunft 08.12. = 3 Tage drüber
  assert.deepEqual([grenze.stand, grenze.ueberTage], ['passt', TOLERANZ_TAGE]);
  const laenger = lieferzeitAbgleich({ ...basis, tag: '2026-12-18', shop });
  assert.deepEqual([laenger.stand, laenger.ueberTage, laenger.spaetestens], ['laenger', 16, '2026-12-05']);
  assert.equal(laenger.kurz, 'Shop: 2–3 Wochen – länger: rund 5,5 Wochen ab Bestellung, Shop-Angabe prüfen');
  const schnell = lieferzeitAbgleich({ ...basis, tag: '2026-11-18', shop: SHOP });
  assert.deepEqual([schnell.stand, schnell.dauer], ['kuerzer', '7 Tage']);
});

test('Abgleich: "erst ab Januar 2027" verlängert die Frist, verkürzt sie aber nie', () => {
  // Bestellt am 01.12., Shop 4–6 Wochen -> 12.01.; wegen "erst ab Januar" zählt bis 15.01.
  const spaet = lieferzeitAbgleich({ bestelltAm: '2026-12-01', tag: '2027-01-15', angaben: { art: 'ankunft' }, direkt: true, shop: SHOP });
  assert.deepEqual([spaet.stand, spaet.spaetestens], ['passt', '2027-01-15']);
  // Bestellt am 20.12.: die Spanne ab Bestellung reicht weiter als der Januar-Hinweis.
  assert.equal(lieferzeitAbgleich({ bestelltAm: '2026-12-20', tag: '2027-01-29', angaben: { art: 'ankunft' }, direkt: true, shop: SHOP }).spaetestens, '2027-01-31');
});

test('Abgleich: ohne Shop-Text, ohne Termin oder mit Termin vor der Bestellung gibt es kein Ergebnis', () => {
  assert.equal(lieferzeitAbgleich({ bestelltAm: '2026-11-14', tag: '2026-12-18', shop: 'sofort lieferbar' }), null);
  assert.equal(lieferzeitAbgleich({ bestelltAm: '2026-11-14', tag: null, shop: SHOP }), null);
  assert.equal(lieferzeitAbgleich({ bestelltAm: null, tag: '2026-12-18', shop: SHOP }), null);
  assert.equal(lieferzeitAbgleich({ bestelltAm: '2026-12-24', tag: '2026-12-01', angaben: { art: 'ankunft' }, direkt: true, shop: SHOP }), null);
});

// ---------------------------------------------------------------- Bestellzeilen

const ab = (liefertermin, angaben, datum = '2026-12-01T08:00:00.000Z') => ({ status: 'bestellt', ueber: 'kunde', belegvermerke: { ab: { belegId: 'b1', datum, quelle: 'beleg', liefertermin, angaben } } });
const zeile = (orderId, eintrag, extra = {}) => ({ orderId, orderName: `#${orderId}`, datum: '2026-11-14T10:00:00Z',
  auftrag: { positionen: [{ lineItemId: 'l1', titel: 'Teppich nach Maß', handle: 'teppich-nach-mass', route: 'DROPSHIP' }, { lineItemId: 'm1', titel: 'Muster', handle: 'muster-x', istMuster: true }] },
  positionsstatus: { l1: eintrag, m1: eintrag }, shopLieferzeit: { l1: 'ca. 2–3 Wochen (Fertigung beim Hersteller)', m1: '3–5 Werktage' }, ...extra });

test('Bestellzeile: Abgleich nur für Ware mit AB-Termin, die noch beim Lieferanten ist', () => {
  const r = lieferzeitAbgleiche(zeile('1001', ab('2026-12-18', UPS)));
  assert.equal(r.length, 1, 'Muster zählen nicht');
  assert.deepEqual([r[0].lineItemId, r[0].handle, r[0].stand, r[0].orderName], ['l1', 'teppich-nach-mass', 'laenger', '#1001']);
  assert.deepEqual(lieferzeitAbgleiche(zeile('1001', { ...ab('2026-12-18', UPS), status: 'geliefert' })), []);
  assert.deepEqual(lieferzeitAbgleiche(zeile('1001', ab(null, UPS))), [], 'nur Versandart, kein Termin');
  assert.deepEqual(lieferzeitAbgleiche(zeile('1001', ab('2026-12-18', UPS), { shopLieferzeit: {} })), []);
  assert.deepEqual(lieferzeitAbgleiche({}), []);
  // Über uns bestellt: die Weitergabe an den Kunden kommt dazu.
  const ueberUns = lieferzeitAbgleiche(zeile('1001', { ...ab('2026-12-18', UPS), ueber: 'uns' }))[0];
  assert.equal(ueberUns.ankunft, '2026-12-24');
});

test('Befunde fürs To-do: je Produkt, nur "länger", nur frische ABs, keine Tests und Stornos', () => {
  const jetzt = new Date('2026-12-05T09:00:00Z');
  const zeilen = [
    zeile('1001', ab('2026-12-18', UPS)),
    zeile('1002', ab('2027-01-15', UPS)),
    zeile('1003', ab('2026-11-27', UPS)),                               // passt
    zeile('1004', ab('2026-12-18', UPS, '2026-11-01T08:00:00.000Z')),   // AB älter als 14 Tage
    zeile('1005', ab('2026-12-18', UPS), { testbestellung: true }),
    zeile('1006', ab('2026-12-18', UPS), { storniert: true }),
  ];
  const b = lieferzeitBefunde(zeilen, { jetzt });
  assert.equal(b.length, 1);
  assert.deepEqual([b[0].handle, b[0].titel, b[0].shop.spanne], ['teppich-nach-mass', 'Teppich nach Maß', '2–3 Wochen']);
  assert.deepEqual(b[0].faelle.map(f => f.orderName), ['#1002', '#1001'], 'die längste Überschreitung zuerst');
  assert.deepEqual(lieferzeitBefunde(zeilen, { jetzt, neuTage: null })[0].faelle.map(f => f.orderName), ['#1002', '#1001', '#1004']);
  assert.deepEqual(lieferzeitBefunde(null), []);
});

test('Shop-Text je Position: nur Ware mit Produkt und lesbarer Lieferzeit', () => {
  const texte = { 'teppich-nach-mass': 'ca. 2–3 Wochen', 'ohne-zahl': 'auf Anfrage', 'muster-x': '3–5 Werktage' };
  const je = shopLieferzeitJePosition([
    { lineItemId: 'l1', handle: 'teppich-nach-mass' }, { lineItemId: 'l2', handle: 'ohne-zahl' }, { lineItemId: 'l3', handle: 'unbekannt' },
    { lineItemId: 'm1', handle: 'muster-x', istMuster: true }, { lineItemId: 'e1', handle: 'teppich-nach-mass', eigenleistung: true }, { handle: 'teppich-nach-mass' }, null,
  ], h => texte[h]);
  assert.deepEqual(je, { l1: 'ca. 2–3 Wochen' });
  assert.deepEqual(shopLieferzeitJePosition(null), {});
});

test('Auswertung ueber die Zeit: je Produkt alle ABs, auch gelieferte Ware; "pruefen" zuerst, ohne Kundendaten', () => {
  const geliefert = (termin) => ({ ...ab(termin, UPS), status: 'geliefert' });
  const zeilen = [
    zeile('1001', ab('2026-12-18', UPS), { kundenname: 'GEHEIM' }),
    zeile('1002', geliefert('2026-11-27')),
    zeile('1003', geliefert('2026-11-25'), { auftrag: { positionen: [{ lineItemId: 'l1', titel: 'Läufer', handle: 'laeufer', route: 'DROPSHIP' }] } }),
    zeile('1004', ab('2026-12-18', UPS), { storniert: true }),
  ];
  const b = lieferzeitBericht(zeilen);
  assert.equal(b.positionen, 3);
  assert.deepEqual(b.produkte.map(p => [p.handle, p.stand, p.anzahl, p.laenger]), [['teppich-nach-mass', 'laenger', 2, 1], ['laeufer', 'passt', 1, 0]]);
  assert.deepEqual(b.produkte[0].bestellungen, ['#1001']);
  assert.match(b.text, /^Lieferzeit im Shop gegen Auftragsbestätigungen: 3 Positionen mit Termin, 2 Produkte\nPRÜFEN {3}Teppich nach Maß \(teppich-nach-mass\): Shop „ca\. 2–3 Wochen \(Fertigung beim Hersteller\)“ · 2 ABs, im Mittel rund 2,5 Wochen ab Bestellung · 1 länger als im Shop \(#1001\)\npasst {5}Läufer/);
  assert.doesNotMatch(JSON.stringify(b), /GEHEIM/);
  assert.match(lieferzeitBericht([]).text, /nichts zu vergleichen/);
});
