import test from 'node:test';
import assert from 'node:assert/strict';
import { ampelFuer, ekAusBelegen, ekErgaenzen, vergleiche } from '../lib/bestell-ampel.mjs';
import { bestellWarnung } from '../lib/bestellwarnung.mjs';
import { gewinnJeKauf } from '../lib/onlineshop-gewinn.mjs';
import { masspruefung } from '../lib/resolve.mjs';
import { leseGeprueft, probeText } from '../scripts/bestell-ampel.mjs';

// Nur erfundene Werte: Artikel, Preise und Bestellnummern gibt es nicht.
const zeile = (o = {}) => ({ orderId: 'o1', name: '#T1', datum: '2099-01-01', netto: 100, rohertrag: 40, quote: 0.4, ware: 40, verschnitt: 0, kettel: 0, zuschlag: 10, weg: 7, gebuehr: 3, ausAnnahme: 0, guete: 'geschaetzt', gruende: [], ...o });

test('Ampel: Verlust rot, unter 15 % oder 20 Euro gelb, sonst still; Ursache ist der entscheidende Posten', () => {
  assert.equal(ampelFuer(zeile()).stufe, null);
  const rot = ampelFuer(zeile({ rohertrag: -20, quote: -0.2, zuschlag: 60 }));
  assert.equal(rot.stufe, 'rot');
  assert.equal(rot.wort, 'Verlust: etwa −20 € (−20 %)');
  assert.match(rot.titel, /vor allem Lieferzuschläge 60 €/);
  assert.equal(ampelFuer(zeile({ netto: 400, rohertrag: 50, quote: 0.125 })).stufe, 'gelb', 'unter 15 %');
  assert.equal(ampelFuer(zeile({ netto: 30, rohertrag: 15, quote: 0.5 })).stufe, 'gelb', 'unter 20 Euro');
  assert.match(ampelFuer(zeile({ rohertrag: 5, quote: 0.05, ware: 80, zuschlag: 5 })).titel, /vor allem Einkauf/);
});

test('Nicht berechenbar ist nie unauffaellig: Grund steht da, keine Zahl', () => {
  const a = ampelFuer(zeile({ rohertrag: null, quote: null, gruende: ['Einkaufspreis fehlt: Testboden'] }));
  assert.deepEqual([a.stufe, a.unbekannt, a.db, a.wort, a.titel], [null, true, null, 'Gewinn nicht berechenbar: Einkaufspreis fehlt', 'Einkaufspreis fehlt: Testboden']);
});

test('Verlust nur aus einer Annahme: gelbe Spanne statt rot', () => {
  const a = ampelFuer(zeile({ rohertrag: -30, quote: -0.3, ausAnnahme: 90 }));
  assert.deepEqual([a.stufe, a.spanne, a.wort], ['gelb', true, 'Je nach Weg: −30 € bis 60 €']);
  assert.equal(ampelFuer(zeile({ rohertrag: -30, quote: -0.3, ausAnnahme: 35 })).stufe, 'rot', 'auch im guenstigen Fall zu wenig');
});

const pos = (o = {}) => ({ lineItemId: 'l1', titel: 'Testboden', handle: 'test', farbe: 'Rot', lieferant: 'A', grosshaendlerId: 'ART-1', sku: 'ART-1', mengeBestellt: 10, nettoGesamt: 200, ausfuehrung: [], masspruefung: { status: 'ok', einheit: 'm²' }, bestellmenge: { menge: 2.5, einheit: 'lfm' }, ...o });
const auftrag = (name, datum, positionen) => ({ id: name, name, datum, positionen, details: { lieferadresse: { plz: '50000', land: 'Deutschland' }, summen: {} } });
const beleg = (betrag, o = {}) => ({ klasse: 'R', qm_berechnet: 12, kosten: [{ art: 'ware', betrag, klasse: 'R' }], ...o });

test('EK aus Belegen: je berechnetem m², Aufschlag herausgerechnet, juengster Beleg gewinnt, Unklares bleibt weg', () => {
  const auftraege = [
    auftrag('#1', '2099-01-01', [pos()]), auftrag('#2', '2099-02-01', [pos()]),
    auftrag('#3', '2099-03-01', [pos({ grosshaendlerId: 'ART-2' }), pos({ grosshaendlerId: 'ART-3' })]),
    auftrag('#4', '2099-03-02', [pos({ grosshaendlerId: 'ART-4' })]),
    auftrag('#5', '2099-03-03', [pos({ grosshaendlerId: 'KLEBER', mengeBestellt: 4, masspruefung: { status: '', einheit: '' } })]),
  ];
  const z = ekAusBelegen({ auftraege, ekAufschlag: { A: 0.1 }, kaeufe: { '#1': beleg(60), '#2': beleg(132), '#3': beleg(50), '#4': beleg(50, { kettel_im_preis: true }), '#5': beleg(44) } });
  assert.deepEqual(z.map(x => [x.artikelnummer, x.bezug, Math.round(x.ek_bezug * 100) / 100, x.quelle]), [['ART-1', 'm²', 10, 'Beleg zu #2'], ['KLEBER', 'Stück', 10, 'Beleg zu #5']]);
});

test('EK ergaenzen: Preis der Liste geht vor, die gecachte Liste bleibt unveraendert', () => {
  const liste = { verfuegbar: true, zeilen: new Map([['ART-1', [{ artikelnummer: 'ART-1', sicherheit: 'belegt', ek_bezug: 5 }]], ['ART-2', [{ artikelnummer: 'ART-2', sicherheit: 'offen', ek_bezug: null }]]]), handles: new Map() };
  const neu = ekErgaenzen(liste, [{ artikelnummer: 'ART-1', bezug: 'm²', ek_bezug: 9 }, { artikelnummer: 'ART-2', handle: 'test', bezug: 'm²', ek_bezug: 7, sicherheit: 'abgeleitet' }]);
  assert.equal(neu.zeilen.get('ART-1').length, 1);
  assert.equal(neu.zeilen.get('ART-2').length, 2);
  assert.equal(neu.handles.get('test').length, 1);
  assert.deepEqual([liste.zeilen.get('ART-2').length, liste.handles.size], [1, 0]);
});

const KOSTEN = { lieferanten: { A: { paket: null, paketBisCm: null, paketBisKg: null, fracht: 20, mindermenge: null, mindermengeUnterEk: null, ekAufschlag: 0, kettelnJeLfm: 5, abholungZumKettler: false, ohneRaummass: [] } }, kettler: null };
const EK = { verfuegbar: true, stand: '2099-01-01', zeilen: new Map([['ART-1', [{ artikelnummer: 'ART-1', handle: 'test', bezug: 'm²', vk_einheit: '0,01 m² (Konfigurator)', ek_bezug: 10, ek_vk_einheit: 0.1, sicherheit: 'belegt', variante: '' }]]]), handles: new Map() };
const einkauf = p => bestellWarnung({ auftrag: auftrag('#9', '2099-01-01', [p]), kosten: KOSTEN, ek: EK, tarif: null, jetzt: new Date('2099-01-02'), immer: true }).details;
const teppich = o => pos({ ausfuehrung: ['Fertigmaß: 200 × 300 cm (Rechteck)', 'Einfassung: Gekettelt, umlaufend 10,00 m, Garn Ton in Ton'], ...o });

test('Festpreis-Zeile: Menge 1 ist ein ganzer Teppich - Einkauf nach Mass, nicht 0,01 m²', () => {
  const d = einkauf(teppich({ mengeBestellt: 1, masspruefung: { status: 'ok', soll: 1, einheit: '', ist: 1 } }));
  assert.deepEqual([d.ekSumme, d.offen], [60, []]);
});

test('Mindestpreis: berechnete Menge ueber dem Mass ist rechenbar, Einkauf bleibt das Mass', () => {
  const props = { 'Maße': '50 × 80 cm', Mindestpreis: 'angewendet' };
  const mp = masspruefung({ props, quantity: 91, hundertstel: true });
  assert.deepEqual([mp.status, mp.soll, mp.mindestpreis], ['ok', 40, true]);
  const klein = { ausfuehrung: ['Fertigmaß: 50 × 80 cm (Rechteck)', 'Einfassung: Gekettelt, umlaufend 2,60 m, Garn Ton in Ton'], mengeBestellt: 91 };
  assert.deepEqual(einkauf(teppich({ ...klein, masspruefung: mp })).offen, []);
  assert.equal(einkauf(teppich({ ...klein, masspruefung: mp })).ekSumme, 4);
  assert.match(einkauf(teppich({ ...klein, masspruefung: { ...mp, mindestpreis: undefined } })).offen[0], /passt nicht zum Fertigmaß/, 'ohne Kennzeichen weiter unbekannt');
});

test('gewinnJeKauf nennt den Teil, der nur aus einer Annahme stammt; ein Beleg hat keinen', () => {
  const geld = x => ({ shopMoney: { amount: String(x) } });
  const roh = { id: '#9', displayFinancialStatus: 'PAID', totalPriceSet: geld(238), currentTotalPriceSet: geld(238), currentTotalTaxSet: geld(38), lineItems: { nodes: [{ id: 'l1', quantity: 1 }] } };
  const a = auftrag('#9', '2099-01-01', [teppich({ mengeBestellt: 1, ausRolleCm: 400, masspruefung: { status: 'ok', einheit: '', soll: 1, ist: 1 } })]);
  const w = x => bestellWarnung({ auftrag: x, kosten: KOSTEN, ek: EK, tarif: null, jetzt: new Date('2099-01-02'), immer: true });
  const g = { auftrag: a, roh, warnungFuer: w, gebuehr: 5 };
  assert.equal(gewinnJeKauf(g).ausAnnahme, 20, '2 × 4 m berechnet, 6 m² gebraucht: 2 m² zu 10 Euro');
  assert.equal(gewinnJeKauf({ ...g, beleg: beleg(60) }).ausAnnahme, 0);
});

test('Probe: Treffer, Verpasstes, Fehlalarm und Unbekanntes getrennt', () => {
  const geprueft = leseGeprueft('name;db\n#1;-5\n#2;2\n#3;80\n#4;50\n#5;60\n');
  const a = (name, o) => ampelFuer(zeile({ name, ...o }));
  const v = vergleiche([a('#1', { rohertrag: -8, quote: -0.08 }), a('#2'), a('#3', { rohertrag: 5, quote: 0.05 }), a('#4', { rohertrag: null, quote: null }), a('#5', { rohertrag: -10, quote: -0.1, ausAnnahme: 60 }), a('#99')], geprueft);
  assert.deepEqual([v.verglichen, v.gerechnet, v.auffaellig, v.getroffen], [5, 4, 2, 1]);
  assert.deepEqual([v.verpasst, v.falscherAlarm, v.wegOffen, v.unbekannt].map(l => l.map(p => p.name)), [['#2'], ['#3'], ['#5'], ['#4']]);
  assert.match(probeText(v), /Verpasst: #2/);
  assert.throws(() => leseGeprueft('a;b\n1;2'), /name und db/);
});
