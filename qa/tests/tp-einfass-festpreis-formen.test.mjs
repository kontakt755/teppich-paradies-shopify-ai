// Issue 2998: Rund und Oval samt Formzuschlag gehen als Festpreis-Zeile in den Warenkorb.
// Der Rechner ist eine Datei im Browser; hier laeuft genau sein Quelltext (festpreisMoeglich bis
// festpreisZeile) mit nachgebauten Umgebungswerten, damit die Entscheidung "Festpreis oder Rueckfall"
// wirklich ausgefuehrt wird und nicht nur im Quelltext gesucht.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const quelle = readFileSync(new URL('../../assets/tp-einfass-konfigurator.js', import.meta.url), 'utf8');
const von = quelle.indexOf('    function festpreisMoeglich() {');
const bis = quelle.indexOf('    function zuschnittText(p) {');
assert.ok(von > 0 && bis > von, 'Abschnitt gefunden');
const teil = quelle.slice(von, bis);
const FORMEN = (quelle.match(/var FESTPREIS_FORMEN = (\[[^\]]*\]);/) || [])[1];
assert.ok(FORMEN, 'Formenliste im Rechner');

const KETTEL = { id: 111 };
const FZ = { id: 222, price: '1', available: true };

function umgebung({ stand, zuschlagOk = true, rollen = false, antwort }) {
  const gefragt = [];
  const bau = new Function(
    'd', 'fzProdukt', 'fzProduktOk', 'window', 'FESTPREIS_FORMEN', 'vorabPlaner', 'mitFrist', 'massEingegeben', 'vorbelegt', 'inFlight', 'bandWahl', 'band', 'setTimeout', 'clearTimeout', 'state',
    `var stand = state.stand, target = state.target; ${teil}\nreturn { festpreisMoeglich: festpreisMoeglich, festpreisZeile: festpreisZeile, festpreisAnfrageDaten: festpreisAnfrageDaten, festpreisSchluessel: festpreisSchluessel };`
  );
  const state = { stand, target: { id: 7, available: true } };
  const vorab = { sofort: (schluessel, anfrage) => { gefragt.push({ schluessel, anfrage }); return Promise.resolve(antwort); }, melden() {} };
  const env = bau(
    { rollen_bundle: rollen, festpreis_url: 'https://fp.example/festpreis', handle: 'linguria-174', art: 'ketteln', kettel: KETTEL },
    FZ, zuschlagOk, { fetch() {}, AbortController() {} }, new Function('return ' + FORMEN)(), () => vorab, (p) => p,
    true, false, false, false, null, setTimeout, clearTimeout, state
  );
  return { ...env, gefragt };
}
const antwortFuer = (preisCent) => ({ ok: true, variante: 9001, preisCent, properties: { _Flaeche: '600', _Kante: '793' } });
const stand = (x) => ({ form: 'oval', w: 200, l: 300, zuschnitt: null, zuschlagCent: 4900, endCent: 41567, ...x });

test('Alle Formen mit Preis sind Festpreis-Formen, Anfrageformen nicht', () => {
  for (const form of ['rechteck', 'rund', 'oval', 'oval-gerade', 'halbrund', 'viertelkreis', 'abgerundete-ecken', 'dreieck', 'sechseck', 'achteck']) assert.equal(umgebung({ stand: stand({ form }) }).festpreisMoeglich(), true, form);
  for (const form of ['organisch', 'schablone', 'skizze', '', undefined]) {
    assert.equal(umgebung({ stand: stand({ form }) }).festpreisMoeglich(), false, form);
  }
});

test('Zuschlag nur mit kaufbarem Serviceprodukt; Rollenzuschnitt bleibt Rueckfall', () => {
  assert.equal(umgebung({ stand: stand(), zuschlagOk: false }).festpreisMoeglich(), false);
  assert.equal(umgebung({ stand: stand({ zuschlagCent: 0 }), zuschlagOk: false }).festpreisMoeglich(), true, 'ohne Zuschlag wird das Serviceprodukt nicht gebraucht');
  assert.equal(umgebung({ stand: stand({ zuschnitt: { ausreichend: true } }) }).festpreisMoeglich(), false);
});

test('Anfrage an den Dienst nennt Form und Masse; Schluessel trennt die Formen (Rund 200 und Oval 200 x 200 sind zwei Artikel)', () => {
  const rund = umgebung({ stand: stand({ form: 'rund', w: 200, l: 200 }) });
  const oval = umgebung({ stand: stand({ form: 'oval', w: 200, l: 200 }) });
  assert.deepEqual(rund.festpreisAnfrageDaten(), { produkt: 'linguria-174', variante: '7', form: 'rund', w: 200, l: 200 });
  assert.notEqual(rund.festpreisSchluessel(), oval.festpreisSchluessel());
});

test('Abgerundete Ecken: Radius gehoert zur Anfrage und zum Schluessel; andere Formen schicken keinen', () => {
  const ae = (radius) => umgebung({ stand: stand({ form: 'abgerundete-ecken', radius }) });
  assert.deepEqual(ae('20').festpreisAnfrageDaten(), { produkt: 'linguria-174', variante: '7', form: 'abgerundete-ecken', w: 200, l: 300, radius: 20 });
  assert.notEqual(ae('10').festpreisSchluessel(), ae('30').festpreisSchluessel(), 'zwei Radien sind zwei Artikel');
  assert.ok(!('radius' in umgebung({ stand: stand({ form: 'dreieck', radius: '20' }) }).festpreisAnfrageDaten()));
  const halb = umgebung({ stand: stand({ form: 'halbrund', w: 100, l: 50 }) });
  assert.deepEqual(halb.festpreisAnfrageDaten(), { produkt: 'linguria-174', variante: '7', form: 'halbrund', w: 100, l: 50 });
});

test('Zeile: Teppich + Kettelservice + Formzuschlag werden zu einer Festpreis-Zeile ohne Zuschlag-Pflicht', async () => {
  const e = umgebung({ stand: stand(), antwort: antwortFuer(41567) });
  const zeilen = [{ id: 7, quantity: 600, properties: {} }, { id: KETTEL.id, quantity: 793, properties: {} }, { id: FZ.id, quantity: 4900, properties: {} }];
  const p = { Form: 'Oval', 'Maße': '200 × 300 cm', _Formzuschlag: '4900', _Gruppe: 'K1' };
  const z = await e.festpreisZeile(zeilen, p);
  assert.equal(z.id, 9001);
  assert.equal(z.quantity, 1);
  assert.equal(z.properties._Form, 'Oval');
  assert.equal(z.properties._Gruppe, 'K1');
  assert.ok(!('_Formzuschlag' in z.properties), 'sonst sperrte der Warenkorb mit "Formzuschlag fehlt"');
  assert.equal(p._Formzuschlag, '4900', 'die Zeilen des Rueckfalls bleiben unveraendert');
  assert.equal(e.gefragt.length, 1);
});

test('Rueckfall: abweichender Preis, fehlende oder fremde Zusatzzeile, doppelte Zeile', async () => {
  const hauptzeile = { id: 7, quantity: 600, properties: {} };
  const kettel = { id: KETTEL.id, quantity: 793, properties: {} };
  const zuschlag = { id: FZ.id, quantity: 4900, properties: {} };
  // Preis des Dienstes weicht um einen Cent ab
  assert.equal(await umgebung({ stand: stand(), antwort: antwortFuer(41568) }).festpreisZeile([hauptzeile, kettel, zuschlag], {}), null);
  // Zuschlag faellig, aber keine Zuschlagzeile (oder umgekehrt)
  assert.equal(await umgebung({ stand: stand(), antwort: antwortFuer(41567) }).festpreisZeile([hauptzeile, kettel], {}), null);
  assert.equal(await umgebung({ stand: stand({ zuschlagCent: 0, endCent: 36667 }), antwort: antwortFuer(36667) }).festpreisZeile([hauptzeile, kettel, zuschlag], {}), null);
  // fremde Zeile (z. B. Pauschale oder Zuschnitt) und doppelte Zeilen
  assert.equal(await umgebung({ stand: stand(), antwort: antwortFuer(41567) }).festpreisZeile([hauptzeile, kettel, zuschlag, { id: 333, quantity: 1, properties: {} }], {}), null);
  assert.equal(await umgebung({ stand: stand(), antwort: antwortFuer(41567) }).festpreisZeile([hauptzeile, kettel, zuschlag, zuschlag], {}), null);
  assert.equal(await umgebung({ stand: stand(), antwort: antwortFuer(41567) }).festpreisZeile([hauptzeile, kettel, kettel, zuschlag], {}), null);
  // Anfrageform: gar keine Anfrage an den Dienst
  const e = umgebung({ stand: stand({ form: 'organisch' }), antwort: antwortFuer(41567) });
  assert.equal(await e.festpreisZeile([hauptzeile, kettel, zuschlag], {}), null);
  assert.equal(e.gefragt.length, 0);
});

test('Ohne Zuschlag (Rechteck, wie Stufe 1): Teppich + Kettelservice wie bisher', async () => {
  const e = umgebung({ stand: stand({ form: 'rechteck', zuschlagCent: 0, endCent: 40600 }), antwort: antwortFuer(40600) });
  const z = await e.festpreisZeile([{ id: 7, quantity: 600, properties: {} }, { id: KETTEL.id, quantity: 1000, properties: {} }], { Form: 'Rechteck' });
  assert.equal(z.id, 9001);
  assert.equal(z.quantity, 1);
});

test('Yasmin 80 × 150 cm: genau ein Stück nur bei bestätigtem Preis und Rollenverbrauch', async () => {
  const daten = stand({ w: 80, l: 150, form: 'rechteck', zuschlagCent: 0, endCent: 15580,
    zuschnitt: { ausreichend: true, variante: { id: 333, cm: 100 } } });
  const zeilen = [{ id: 7, quantity: 119 }, { id: 111, quantity: 460 }, { id: 333, quantity: 1 }];
  const props = { Maße: '80 × 150 cm', _Rollenzuschnitt: '100', _Gruppe: 'probe' };
  const antwort = { ...antwortFuer(15580), zuschnittCm: 100, properties: { _RollenverbrauchCm: '100' } };
  const probe = (extra = {}, rollen = true) => umgebung({ stand: daten, rollen, antwort: { ...antwort, ...extra } });
  const env = probe();
  assert.equal(env.festpreisAnfrageDaten().zuschnittCm, 100);
  assert.deepEqual(await env.festpreisZeile(zeilen, props), { id: 9001, quantity: 1,
    properties: { _Maße: '80 × 150 cm', _Gruppe: 'probe', _RollenverbrauchCm: '100' } });
  for (const extra of [{ preisCent: 15579 }, { zuschnittCm: 75 }, { properties: {} }, { properties: { _RollenverbrauchCm: '75' } }]) {
    assert.equal(await probe(extra).festpreisZeile(zeilen, props), null);
  }
  assert.equal(await probe({}, false).festpreisZeile(zeilen, props), null);
  assert.equal(await probe().festpreisZeile(zeilen.slice(0, 2), props), null);
  assert.equal(props._Rollenzuschnitt, '100');
});
