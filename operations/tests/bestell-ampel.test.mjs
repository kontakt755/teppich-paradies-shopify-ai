import test from 'node:test';
import assert from 'node:assert/strict';
import { ampelFuer, ekAusBelegen, ekErgaenzen, einkaufUnsicherAus, kostenfeldZeile, vergleiche } from '../lib/bestell-ampel.mjs';
import { bestellWarnung, preisUnsicher } from '../lib/bestellwarnung.mjs';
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

test('Belegpreis einer Festpreis-Zeile gilt je m² und haelt beide Verkaufsarten rechenbar', () => {
  const alt = teppich({ mengeBestellt: 600, masspruefung: { status: 'ok', einheit: '× 0,01 m²' } });
  const fest = teppich({ mengeBestellt: 1, masspruefung: { status: 'ok', soll: 1, einheit: '', ist: 1 } });
  const auftraege = [auftrag('#1', '2099-01-01', [alt]), auftrag('#2', '2099-02-01', [fest])];
  const z = ekAusBelegen({ auftraege, kaeufe: { '#1': beleg(80, { qm_berechnet: 8 }), '#2': beleg(96, { qm_berechnet: 8 }) } });
  assert.deepEqual(z.map(x => [x.bezug, x.ek_bezug, x.quelle]), [['m²', 12, 'Beleg zu #2']]);
  const ek = ekErgaenzen({ verfuegbar: true, zeilen: new Map(), handles: new Map() }, z);
  for (const p of [alt, fest]) {
    const d = bestellWarnung({ auftrag: auftrag('#9', '2099-03-01', [p]), kosten: KOSTEN, ek, tarif: null, jetzt: new Date('2099-03-02'), immer: true }).details;
    assert.deepEqual([d.ekBekannt, d.ekSumme], [true, 72]);
  }
});

test('Ein Stueckbeleg verdraengt nie einen Preis je m²', () => {
  const stueck = pos({ mengeBestellt: 1, masspruefung: { status: '', einheit: '' } });
  const z = ekAusBelegen({ auftraege: [auftrag('#1', '2099-01-01', [pos()]), auftrag('#2', '2099-02-01', [stueck])], kaeufe: { '#1': beleg(120), '#2': beleg(80) } });
  assert.deepEqual(z.map(x => [x.bezug, x.ek_bezug]), [['m²', 10]]);
});

test('Belegpreis laesst den Ersatzpreis "alle Varianten gleich teuer" stehen', () => {
  const l = (artikelnummer, ek_bezug) => ({ artikelnummer, handle: 'test', bezug: 'm²', vk_einheit: 'm²', ek_bezug, ek_vk_einheit: ek_bezug, sicherheit: ek_bezug ? 'belegt' : 'offen', variante: '' });
  const liste = [l('ROT', 5), l('BLAU', 5), l('GRUEN', null)];
  const ek = ekErgaenzen({ verfuegbar: true, zeilen: new Map(liste.map(z => [z.artikelnummer, [z]])), handles: new Map([['test', liste]]) }, [{ ...l('GRUEN', 6), sicherheit: 'abgeleitet' }]);
  const summe = id => bestellWarnung({ auftrag: auftrag('#9', '2099-03-01', [pos({ grosshaendlerId: id, sku: id })]), kosten: KOSTEN, ek, tarif: null, jetzt: new Date('2099-03-02'), immer: true }).details.ekSumme;
  assert.equal(summe('GRUEN'), 60, 'eigener Beleg');
  assert.equal(summe('GELB'), 50, 'Farbe ohne Preis: Ersatzpreis der Liste');
});

test('Mindestpreis: rechenbar nur mit genau der Flaeche, die der Shop fuer einen Teppich berechnet', () => {
  const props = { 'Maße': '50 × 80 cm', Mindestpreis: 'angewendet', 'Fläche (abgerechnet)': '0,91 m² (Mindestpreis, gewünscht 0,40 m²)' };
  const klein = (menge, p = props) => einkauf(teppich({ ausfuehrung: ['Fertigmaß: 50 × 80 cm (Rechteck)', 'Einfassung: Gekettelt, umlaufend 2,60 m, Garn Ton in Ton'], mengeBestellt: menge, masspruefung: masspruefung({ props: p, quantity: menge, hundertstel: true }) }));
  assert.deepEqual([klein(91).offen, klein(91).ekSumme], [[], 4]);
  assert.match(klein(182).offen[0], /passt nicht zum Fertigmaß/, 'zwei Teppiche in einer Zeile');
  assert.match(klein(91, { 'Maße': '50 × 80 cm' }).offen[0], /passt nicht zum Fertigmaß/, 'ohne Kennzeichen');
  assert.match(klein(91, { ...props, 'Fläche (abgerechnet)': '' }).offen[0], /passt nicht zum Fertigmaß/, 'ohne abgerechnete Fläche');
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

test('Kostenfeld aus Shopify: nur "vorlaeufig", auch wenn genug bleibt; Verlust bleibt rot', () => {
  const a = ampelFuer(zeile({ einkaufUnsicher: 'kostenfeld' }));
  assert.deepEqual([a.stufe, a.vorlaeufig, a.wort], [null, true, 'Vorläufig: bleibt etwa 40 € (40 %)']);
  assert.match(a.titel, /nur aus dem Kostenfeld in Shopify, ohne Beleg/);
  assert.deepEqual([ampelFuer(zeile({ rohertrag: -20, quote: -0.2, einkaufUnsicher: 'kostenfeld' })).stufe, ampelFuer(zeile()).vorlaeufig], ['rot', false]);
  assert.deepEqual([kostenfeldZeile('0.0'), kostenfeldZeile(undefined), kostenfeldZeile('4.5').sicherheit], [null, null, 'hinterlegt']);
});

test('Kostenfeld gilt je Verkaufseinheit: 0,01 m², ganzer Teppich und m² ergeben denselben Einkauf; ein Listenpreis geht vor', () => {
  const ohne = { verfuegbar: true, zeilen: new Map(), handles: new Map() };
  const summe = (p, betrag, ek = ohne) => bestellWarnung({ auftrag: auftrag('#9', '2099-01-01', [p]), kosten: { ...KOSTEN, lieferanten: { A: { ...KOSTEN.lieferanten.A, ekAufschlag: 0.1 } } }, ek: { ...ek, jePosition: new Map([['l1', kostenfeldZeile(betrag)]]) }, tarif: null, jetzt: new Date('2099-01-02'), immer: true }).details.ekSumme;
  assert.equal(summe(teppich({ mengeBestellt: 600, masspruefung: { status: 'ok', einheit: '× 0,01 m²' } }), 0.1), 60);
  assert.equal(summe(teppich({ mengeBestellt: 1, masspruefung: { status: 'ok', soll: 1, einheit: '', ist: 1 } }), 60), 60);
  assert.equal(summe(pos({ mengeBestellt: 6 }), 10), 60, 'kein Lieferantenaufschlag obendrauf');
  assert.equal(Math.round(summe(pos({ mengeBestellt: 6 }), 99, EK)), 66, 'Liste vor Kostenfeld');
});

test('Eigener Beleg ersetzt nur einen abgeleiteten Listenpreis desselben Produkts, nie einen belegten', () => {
  const l = (sicherheit, handle = 'test') => ({ artikelnummer: 'ART-1', handle, bezug: 'm²', vk_einheit: 'm²', ek_bezug: 9, ek_vk_einheit: 9, sicherheit, variante: '' });
  const erster = (z, beleg = {}) => ekErgaenzen({ zeilen: new Map([['ART-1', [z]]]), handles: new Map() }, [{ ...l('abgeleitet'), ek_bezug: 7, quelle: 'Beleg zu #1', datum: '2099-01-01', ...beleg }]).zeilen.get('ART-1')[0].ek_bezug;
  assert.deepEqual([erster(l('abgeleitet')), erster(l('belegt')), erster(l('abgeleitet', 'anderes'))], [7, 9, 9]);
  assert.equal(erster(l('abgeleitet'), { quelle: 'm²-Preis der Kollektion, Rechnung 1' }), 9);
});

test('Stueckware desselben Produkts: derselbe Anteil am Listenpreis, ohne Listenpreis nichts', () => {
  const l = (artikelnummer, uvp) => ({ artikelnummer, handle: 'test', bezug: 'lfm', vk_einheit: 'lfm', ek_bezug: null, ek_vk_einheit: null, uvp_netto_bezug: uvp, sicherheit: 'offen', variante: '' });
  const liste = [l('SCHMAL', 10), l('BREIT', 20), l('OHNE', null)];
  const ek = ekErgaenzen({ zeilen: new Map(liste.map(z => [z.artikelnummer, [z]])), handles: new Map([['test', liste]]) }, [{ ...l('SCHMAL', null), bezug: 'Stück', ek_bezug: 6, ek_vk_einheit: 6, sicherheit: 'belegt', quelle: 'Rechnung 1', datum: '2099-01-01' }]);
  const preis = nr => ek.zeilen.get(nr).find(z => z.sicherheit !== 'offen')?.ek_vk_einheit ?? null;
  assert.deepEqual([preis('SCHMAL'), preis('BREIT'), preis('OHNE')], [6, 12, null]);
});

const grund = (p, ek, o = {}) => einkaufUnsicherAus(bestellWarnung({ auftrag: auftrag('#9', '2099-03-01', [p]), kosten: KOSTEN, ek, tarif: null, jetzt: new Date('2099-03-02'), immer: true, ...o }).details.positionen);
const listenzeile = o => ({ artikelnummer: 'ART-1', handle: 'test', bezug: 'm²', vk_einheit: 'm²', ek_bezug: 10, ek_vk_einheit: 10, sicherheit: 'belegt', variante: 'Rot / 400 cm', bemerkung: '', ...o });
const alsListe = zeilen => ({ verfuegbar: true, stand: '2099-01-01', zeilen: new Map([['ART-1', zeilen]]), handles: new Map([['test', zeilen]]) });

test('Vorläufig auch bei abgeleitetem Preis und Widerspruch zum eigenen Beleg; belegter Preis und Rechnung nicht', () => {
  assert.equal(grund(pos(), alsListe([listenzeile()])), null);
  assert.equal(grund(pos(), alsListe([listenzeile({ sicherheit: 'abgeleitet' })])), 'abgeleitet');
  const mitBeleg = (betrag, klasse) => ekAusBelegen({ auftraege: [auftrag('#1', '2099-01-01', [pos()])], kaeufe: { '#1': { klasse, qm_berechnet: 10, kosten: [{ art: 'ware', betrag, klasse }] } } });
  assert.equal(grund(pos(), ekErgaenzen(alsListe([listenzeile()]), mitBeleg(100, 'R'))), null, 'Beleg bestaetigt die Liste');
  assert.equal(grund(pos(), ekErgaenzen(alsListe([listenzeile()]), mitBeleg(130, 'R'))), 'widerspruch');
  const abgeleitet = alsListe([listenzeile({ sicherheit: 'abgeleitet' })]);
  assert.equal(grund(pos(), ekErgaenzen(abgeleitet, mitBeleg(130, 'R'))), null, 'die Rechnung ersetzt den abgeleiteten Preis');
  assert.equal(grund(pos(), ekErgaenzen(abgeleitet, mitBeleg(130, 'A'))), 'abgeleitet');
  assert.equal(abgeleitet.zeilen.get('ART-1')[0].widerspruch, undefined, 'gecachte Liste unveraendert');
});

test('Raummass-Preis einer Rechnung geht nie auf die Rolle ueber und umgekehrt', () => {
  const rolle = listenzeile({ sicherheit: 'abgeleitet' });
  const kettel = listenzeile({ sicherheit: 'abgeleitet', handle: 'test-mass', variante: 'Rot', bemerkung: 'nur Material (Rolle); Verschnitt fehlt' });
  const wunsch = listenzeile({ sicherheit: 'abgeleitet', artikelnummer: '', variante: 'Rot / Wunschmaß', bemerkung: 'Wunschmaß: EK der 400-cm-Rolle gleicher Farbe' });
  const liste = { verfuegbar: true, stand: '2099-01-01', zeilen: new Map([['ART-1', [rolle, kettel]]]), handles: new Map([['test', [rolle, wunsch]], ['test-mass', [kettel]]]) };
  const teppichA = o => teppich({ handle: 'test-mass', mengeBestellt: 600, ausRolleCm: 400, masspruefung: { status: 'ok', einheit: '× 0,01 m²' }, ...o });
  const wunschPos = pos({ farbe: 'Rot / Wunschmaß', grosshaendlerId: 'UNGEKLAERT', sku: null });
  const ek = (p, qm, betrag, o = {}) => ekErgaenzen(liste, ekAusBelegen({ auftraege: [auftrag('#1', '2099-01-01', [p])], kaeufe: { '#1': beleg(betrag, { qm_berechnet: qm }) }, ek: liste, ...o }));
  const rechne = (p, e) => { const d = bestellWarnung({ auftrag: auftrag('#9', '2099-03-01', [p]), kosten: KOSTEN, ek: e, tarif: null, jetzt: new Date('2099-03-02'), immer: true }).details.positionen[0]; return [d.zeile.ek_bezug, d.vollerollenbreite, preisUnsicher(d.zeile)]; };

  // Ohne Raummass-Beleg: Rollenpreis, volle Breite als Verschnitt, sichtbar unsicher.
  assert.deepEqual(rechne(teppichA(), ekErgaenzen(liste)), [10, 8, 'raummass']);
  assert.equal(rechne(wunschPos, ekErgaenzen(liste))[2], 'raummass');
  // 6,15 m² berechnet = das Stueck samt Puffer: Raummass, 14 je m².
  const raum = ek(teppichA(), 6.15, 86.1);
  assert.deepEqual(rechne(pos(), raum), [10, null, 'abgeleitet'], 'die Rolle behaelt ihren Preis, kein Widerspruch');
  // Bestellt wird der guenstigere Weg: 8 m² Rolle zu 10 sind weniger als 6 m² Raummass zu 14.
  assert.deepEqual(rechne(teppichA(), raum), [10, 8, 'abgeleitet']);
  // 12 je m²: 72 Euro Raummass schlagen 80 Euro Rolle - nur die Flaeche des Stuecks.
  const [preis, voll, unsicher] = rechne(teppichA(), ek(teppichA(), 6.15, 73.8));
  assert.deepEqual([Math.round(preis * 100) / 100, voll, unsicher], [12, null, null]);
  // Rechnung ueber die volle Breite: Rollenpreis, gilt nicht fuer die Wunschmass-Variante.
  const vonRolle = ek(teppichA(), 8, 96);
  assert.equal(vonRolle.raummass.size, 0);
  assert.equal(rechne(wunschPos, vonRolle)[2], 'raummass');
  // Wunschmass-Rechnung ohne Artikelnummer: gilt fuer das Produkt im Raummass, nicht fuer die Meterware.
  const w = ek(wunschPos, 10, 140);
  assert.deepEqual([rechne(wunschPos, w)[0], rechne(wunschPos, w)[2], rechne(pos(), w)[0]], [14, null, 10]);
});
