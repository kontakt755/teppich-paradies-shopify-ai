// Formzuschlag im Warenkorb: Zeile des Serviceprodukts "Formzuschlag" (0,01 EUR je
// Einheit, Menge = Cent) unter der _Gruppe des Teppichs, die Hauptzeile nennt den
// Betrag in _Formzuschlag (assets/tp-einfass-konfigurator.js). Geprueft werden die
// JS-Regeln (assets/tp-cart-gruppen.js) und die Liquid-Seite (snippets/tp-cart-*).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { Liquid } from 'liquidjs';

createRequire(import.meta.url)('../../assets/tp-cart-gruppen.js');
const G = globalThis.TPCartGruppen;

const root = path.resolve(import.meta.dirname, '../..');
const lies = (datei) => fs.readFileSync(path.join(root, datei), 'utf8');
const ohneDoku = (s) => s.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '')
  .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '');

const teppich = (g, extra = {}) => ({
  key: 't1', titel: 'Beispiel Teppich nach Maß', quantity: 400, preisPro001Qm: true, optionen: ['Grau'],
  properties: { Einfassung: 'Gekettelt', Form: 'Rund', 'Maße': 'Ø 200 cm', 'Fläche (abgerechnet)': '4,00 m²', 'Kante umlaufend': '6,28 m', _Gruppe: g, _Formzuschlag: '4900', ...extra },
});
const kettel = (g) => ({
  key: 'k1', titel: 'Kettelservice', quantity: 628, preisPro001Qm: false, optionen: ['je 0,01 laufender Meter'], typ: 'Service',
  properties: { 'Zu Teppich': 'Beispiel Teppich nach Maß', Farbe: 'Grau', 'Kante umlaufend': '6,28 m', _Gruppe: g },
});
const zuschlag = (g, q = 4900, handle = 'formzuschlag') => ({
  key: 'z1', titel: 'Formzuschlag', handle, quantity: q, preisPro001Qm: false, optionen: ['Default Title'], typ: 'Service',
  properties: { 'Zu Teppich': 'Beispiel Teppich nach Maß', Farbe: 'Grau', Form: 'Rund', _Gruppe: g },
});

test('Zuschlagzeile ist Service der Teppichgruppe, Kundeneinheit ohne Stueckzahl', () => {
  const z = zuschlag('K1');
  assert.equal(G.istService(z), true);
  assert.equal(G.istBerechnet(z), true);
  assert.equal(G.istFormzuschlag(z), true);
  assert.equal(G.istFormzuschlag(kettel('K1')), false);
  assert.equal(G.istFormzuschlag(teppich('K1')), false);
  assert.equal(G.kundeneinheit(z), 'Form Rund');
  assert.ok(!/4900|Stück/.test(G.kundeneinheit(z)));
  const ok = [teppich('K1'), kettel('K1'), z];
  assert.equal(G.gruppen(ok).K1.haupt.key, 't1');
  assert.deepEqual(G.waisen(ok), []);
  assert.equal(G.gruppenHinweis(z, ok), 'Gehört zu Beispiel Teppich nach Maß; wird gemeinsam entfernt');
});

test('Entfernen nur gemeinsam: Teppich, Kante und Zuschlag gehen zusammen', () => {
  const ok = [teppich('K1'), kettel('K1'), zuschlag('K1')];
  assert.deepEqual(G.zuEntfernen(zuschlag('K1'), ok).sort(), ['k1', 't1', 'z1']);
  assert.deepEqual(G.zuEntfernen(teppich('K1'), ok).sort(), ['k1', 't1', 'z1']);
});

test('Fehlende oder zu kleine Zuschlagzeile sperrt den Checkout', () => {
  const ohne = G.waisen([teppich('K1'), kettel('K1')]);
  assert.equal(ohne.length, 1);
  assert.equal(ohne[0].key, 't1');
  assert.equal(ohne[0].grund, G.GRUND.FORMZUSCHLAG_FEHLT);
  assert.equal(G.TEXT[G.GRUND.FORMZUSCHLAG_FEHLT], 'Der Formzuschlag fehlt – bitte Teppich entfernen und neu konfigurieren');
  assert.equal(G.waisen([teppich('K1'), zuschlag('K1', 4899)])[0].grund, G.GRUND.FORMZUSCHLAG_FEHLT, 'ein Cent zu wenig');
  assert.deepEqual(G.waisen([teppich('K1'), zuschlag('K1', 4900)]), []);
  // Zuschlag einer anderen Gruppe zaehlt nicht.
  assert.ok(G.waisen([teppich('K1'), zuschlag('K2')]).some((w) => w.grund === G.GRUND.FORMZUSCHLAG_FEHLT));
  // Zuschlagzeile allein (Teppich entfernt) ist eine Waise.
  assert.equal(G.waisen([zuschlag('K1')])[0].grund, G.GRUND.GRUPPE_OHNE_HAUPT);
  // Teppich ohne _Formzuschlag (Rechteck, Produkt ohne Regel) bleibt frei.
  const recht = teppich('K1', { Form: 'Rechteck', 'Maße': '200 × 300 cm' });
  delete recht.properties._Formzuschlag;
  assert.deepEqual(G.waisen([recht, kettel('K1')]), []);
  assert.equal(G.checkoutGesperrt([teppich('K1')]), true);
});

// --- Liquid ---------------------------------------------------------------------

const eng = new Liquid({
  templates: {
    'tp-cart-einzelpreis-einheit': ohneDoku(lies('snippets/tp-cart-einzelpreis-einheit.liquid')),
    'tp-zahl-de': ohneDoku(lies('snippets/tp-zahl-de.liquid')),
  },
});
const li = (z) => ({ quantity: z.quantity, properties: z.properties, variant: { title: z.optionen[0] }, product: { handle: z.handle ?? 'beispiel', metafields: { custom: {} }, type: z.typ } });

test('tp-cart-formzuschlag-fehlt: Sperre nur bei fehlender oder zu kleiner Zeile', async () => {
  const tpl = ohneDoku(lies('snippets/tp-cart-formzuschlag-fehlt.liquid'));
  const haupt = li(teppich('K1'));
  const r = (items) => eng.parseAndRender(tpl, { zeile: haupt, cart: { items: [haupt, ...items] } }).then((s) => s.trim());
  assert.equal(await r([li(zuschlag('K1'))]), '');
  assert.equal(await r([li(zuschlag('K1', 5000))]), '');
  assert.equal(await r([]), G.TEXT[G.GRUND.FORMZUSCHLAG_FEHLT]);
  assert.equal(await r([li(zuschlag('K1', 4899))]), G.TEXT[G.GRUND.FORMZUSCHLAG_FEHLT]);
  assert.equal(await r([li(zuschlag('K2'))]), G.TEXT[G.GRUND.FORMZUSCHLAG_FEHLT], 'andere Gruppe');
  assert.equal(await r([li(kettel('K1'))]), G.TEXT[G.GRUND.FORMZUSCHLAG_FEHLT], 'Kettelzeile ist kein Zuschlag');
  const recht = li(teppich('K1'));
  recht.properties = { ...recht.properties };
  delete recht.properties._Formzuschlag;
  assert.equal((await eng.parseAndRender(tpl, { zeile: recht, cart: { items: [recht] } })).trim(), '');
});

test('tp-cart-formzuschlag-fehlt: Pflicht aus der Produktregel, nicht aus _Formzuschlag (Review PR 2419)', async () => {
  const tpl = ohneDoku(lies('snippets/tp-cart-formzuschlag-fehlt.liquid'));
  const sperre = G.TEXT[G.GRUND.FORMZUSCHLAG_FEHLT];
  const mitRegel = (z, regel = { rund_oval: { fest_cent: 4900 }, sonder: { je_lfm_cent: 100 } }) => {
    const l = li(z);
    l.product = { ...l.product, metafields: { ...l.product.metafields, service: { formzuschlag: { value: regel } } } };
    return l;
  };
  const ohne = (z, ...keys) => { const t = { ...z, properties: { ...z.properties } }; keys.forEach(k => delete t.properties[k]); return t; };
  const r = (haupt, rest = []) => eng.parseAndRender(tpl, { zeile: haupt, cart: { items: [haupt, ...rest] } }).then((s) => s.trim());
  // Manipulation: _Formzuschlag, _Gruppe und Zuschlagzeile entfernt, Form und Mass bleiben.
  assert.equal(await r(mitRegel(ohne(teppich('K1'), '_Formzuschlag', '_Gruppe'))), sperre);
  assert.equal(await r(mitRegel(ohne(teppich('K1'), '_Formzuschlag'))), sperre);
  // _Gruppe entfernt, Zuschlagzeile noch da: deckt nicht.
  assert.equal(await r(mitRegel(ohne(teppich('K1'), '_Gruppe')), [li(zuschlag('K1'))]), sperre);
  // Form entfernt: Durchmesser oder Eckradius verraten die Sonderform.
  assert.equal(await r(mitRegel(ohne(teppich('K1'), '_Formzuschlag', 'Form'))), sperre);
  assert.equal(await r(mitRegel(ohne(teppich('K1', { 'Maße': '200 × 300 cm', Eckradius: '30 cm' }), '_Formzuschlag', 'Form'))), sperre);
  // Ehrlicher Warenkorb bleibt frei.
  assert.equal(await r(mitRegel(teppich('K1')), [li(zuschlag('K1'))]), '');
  // Rechteck, Gruppe ohne Eintrag, Betrag 0: keine Pflicht.
  assert.equal(await r(mitRegel(ohne(teppich('K1', { Form: 'Rechteck', 'Maße': '200 × 300 cm' }), '_Formzuschlag'))), '');
  assert.equal(await r(mitRegel(ohne(teppich('K1'), '_Formzuschlag'), { sonder: { fest_cent: 900 } })), '');
  assert.equal(await r(mitRegel(ohne(teppich('K1'), '_Formzuschlag'), { rund_oval: { fest_cent: 0 } })), '');
});

test('tp-cart-formzuschlag-fehlt: Haupt- und Zuschlagzeile nach Produkt, nie nach Properties (Review PR 2419, Runde 2)', async () => {
  const tpl = ohneDoku(lies('snippets/tp-cart-formzuschlag-fehlt.liquid'));
  const sperre = G.TEXT[G.GRUND.FORMZUSCHLAG_FEHLT];
  const mitRegel = (z, regel = { rund_oval: { fest_cent: 4900 }, sonder: { je_lfm_cent: 100 } }) => {
    const l = li(z);
    l.product = { ...l.product, metafields: { ...l.product.metafields, service: { formzuschlag: { value: regel } } } };
    return l;
  };
  const r = (haupt, rest = []) => eng.parseAndRender(tpl, { zeile: haupt, cart: { items: [haupt, ...rest] } }).then((s) => s.trim());
  // "Zu Teppich" an der Teppichzeile tarnt sie nicht.
  assert.equal(await r(mitRegel(teppich('K1', { 'Zu Teppich': 'X', _Formzuschlag: '' }))), sperre);
  // Fremdzeile mit passenden Properties deckt nicht.
  assert.equal(await r(mitRegel(teppich('K1')), [li(zuschlag('K1', 4900, 'fussleiste'))]), sperre);
  // Echte Zuschlagzeile ohne Form/Zu Teppich deckt.
  const nackt = li(zuschlag('K1')); nackt.properties = { _Gruppe: 'K1' };
  assert.equal(await r(mitRegel(teppich('K1')), [nackt]), '');
  // Mass entfernt, Anfrageform als Tarnung: Pflicht bleibt.
  const ohneMass = mitRegel(teppich('K1', { _Formzuschlag: '' })); delete ohneMass.properties['Maße']; delete ohneMass.properties.Form;
  assert.equal(await r(ohneMass), sperre);
  assert.equal(await r(mitRegel(teppich('K1', { Form: 'Skizze', _Formzuschlag: '' }))), sperre);
  // Zwei Teppiche einer Gruppe teilen sich keine Zeile.
  const zwei = mitRegel(teppich('K1'));
  assert.equal(await r(mitRegel(teppich('K1')), [zwei, li(zuschlag('K1'))]), sperre);
  // Fester Zuschlag: ein verkleinertes _Formzuschlag hilft nicht.
  assert.equal(await r(mitRegel(teppich('K1', { _Formzuschlag: '1' })), [li(zuschlag('K1', 1))]), sperre);
  // Die Servicezeile selbst wird nie geprueft.
  assert.equal(await r(mitRegel(zuschlag('K1'))), '');
});

test('tp-cart-gruppe nutzt die Zuschlagpruefung an beiden Stellen und nennt die Form statt der Menge', () => {
  const gruppe = lies('snippets/tp-cart-gruppe.liquid');
  assert.equal((gruppe.match(/render 'tp-cart-formzuschlag-fehlt'/g) || []).length, 2);
  assert.ok(lies('snippets/tp-cart-laengenware.liquid').includes("prepend: 'Form '"), 'Mengentext der Zuschlagzeile');
});

test('Einzelpreis der Zuschlagzeile ist der Zeilenbetrag, nicht 0,01 EUR', async () => {
  const einheit = async (z) => (await eng.parseAndRender("{% render 'tp-cart-einzelpreis-einheit', line_item: z %}", { z: li(z) })).trim();
  assert.equal(await einheit(zuschlag('K1')), '4900|');
  assert.equal(await einheit(kettel('K1')), '100|/lfm');
  const produkte = lies('snippets/cart-products.liquid');
  assert.match(produkte, /tp_cp_teile\[1\] \| default: ''/, 'ohne Einheit kein angehaengter Text');
});

test('Kassenhinweis nennt den Zuschlag in Cent als Betrag', async () => {
  const tpl = ohneDoku(lies('snippets/tp-cart-checkout-menge.liquid'));
  const satz = (await eng.parseAndRender(tpl, { cart: { items: [li(zuschlag('K1')), li(kettel('K1'))] } })).replace(/\s+/g, ' ').trim();
  assert.match(satz, /In der Kasse steht die Menge ohne Komma: 4900 für 49,00 €, 628 für 6,28 m\. Der Preis bleibt gleich\./);
  // 100 Cent sind 1,00 EUR, nicht 1,00 "m".
  const hundert = (await eng.parseAndRender(tpl, { cart: { items: [li(zuschlag('K1', 100))] } })).replace(/\s+/g, ' ').trim();
  assert.match(hundert, /100 für 1,00 €\./);
});
