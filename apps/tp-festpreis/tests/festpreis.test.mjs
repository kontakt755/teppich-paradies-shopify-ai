import assert from 'node:assert/strict';
import test from 'node:test';
import { aktion, berechne, DATEN, festpreis, festpreisSkuLesen, formenAngebot, maxBreiteCm, neuSetzen, TAG } from '../src/festpreis.mjs';
import { festpreisSku, rollenFestpreis } from '../../../operations/lib/festpreis-zeile.mjs';
import { erlaubt, GRENZE, zaehle, GRENZE_TAG } from '../src/worker.mjs';

const M = globalThis.TPMass;
const KOLL = 'gid://shopify/Collection/1';
function daten(x = {}) {
  return {
    quelle: {
      id: 'gid://shopify/Product/1', title: 'Linguria 174 silbergrau Kettelteppich nach Maß', handle: 'linguria-174', status: 'ACTIVE', tags: ['teppich-nach-mass'],
      metafields: { nodes: [
        { namespace: 'custom', key: 'preis_pro_001_qm', value: 'true' },
        { namespace: 'service', key: 'einfassung', value: 'Ketteln' },
        { namespace: 'service', key: 'max_laenge_cm', value: '1000' },
        { namespace: 'service', key: 'max_breite_cm', value: x.maxBreite ?? '400' },
        { namespace: 'service', key: 'mindestpreis', value: x.mindest ?? '99' },
        ...(x.mehr ?? [])
      ] },
      collections: { nodes: [{ id: KOLL }] },
      variants: { nodes: [{ id: 'gid://shopify/ProductVariant/7', title: 'silbergrau', price: '0.36', compareAtPrice: x.streich ?? null, availableForSale: true, image: null, metafield: { value: 'Verfügbar' } }] },
      featuredMedia: null, ...(x.quelle ?? {})
    },
    kettel: { variants: { nodes: [{ price: '0.19', availableForSale: x.kettelDa ?? true }] } },
    zuschlag: x.fzProdukt === undefined ? { variants: { nodes: [{ price: '0.01', availableForSale: true }] } } : x.fzProdukt,
    aktionen: { nodes: x.aktionen ?? [] }
  };
}
const akt = (f) => ({ fields: Object.entries({ aktiv: 'true', start: '2026-12-01', ende: '2026-12-31', kollektion: KOLL, prozent: '15', ...f }).map(([key, value]) => ({ key, value })) });
const anfrage = (x = {}) => ({ produkt: 'linguria-174', variante: '7', form: 'rechteck', w: 200, l: 300, ...x });
const HEUTE = '2026-12-11';

test('200 x 300 gekettelt ohne Aktion: 600 x 0,36 + 1000 x 0,19 = 406,00', () => {
  const b = berechne(daten(), anfrage(), HEUTE);
  assert.equal(b.ok, true);
  assert.equal(b.preisCent, 40600);
  assert.equal(b.vergleichCent, 0);
  assert.equal(b.ausfuehrung, 'silbergrau · 200 × 300 cm, gekettelt');
  assert.equal(b.schluessel, 'FP-7-R-200x300-K');
  assert.deepEqual([b.teile.menge, b.teile.kanteEinheiten], [600, 1000]);
});

test('Festpreis ist immer genau die Rechnung des Shops (viele Masse)', () => {
  for (let w = 50; w <= 400; w += 35) {
    for (let l = 50; l <= 1000; l += 95) {
      const b = berechne(daten(), anfrage({ w, l }), HEUTE);
      assert.equal(b.preisCent, M.summeCent({ form: 'rechteck', w, l, preisCent: 36, mindestCent: 9900, kettelCent: 19, pauschaleCent: 0 }), `${w}x${l}`);
    }
  }
});

test('Mindestpreis hebt kleine Teppiche an', () => {
  const b = berechne(daten(), anfrage({ w: 50, l: 50 }), HEUTE);
  assert.ok(b.preisCent >= 9900);
});

test('Aktion: Abzug je Einheit abgerundet wie der Shopify-Rabatt, Vergleichspreis = voller Preis', () => {
  const b = berechne(daten({ aktionen: [akt({ abrechnung_promille: '191', service_rabattiert: 'true' })] }), anfrage(), HEUTE);
  // 36 Cent x 19,1 % = 6,876 -> 6 Cent je Einheit; 19 Cent x 19,1 % = 3,6 -> 3 Cent
  assert.equal(b.teile.abzugCent, 600 * 6 + 1000 * 3);
  assert.equal(b.preisCent, 40600 - 6600);
  assert.equal(b.vergleichCent, 40600);
});

test('Aktion: ohne Service-Rabatt nur Material; eigener Streichpreis der Farbe = kein Materialabzug', () => {
  assert.equal(berechne(daten({ aktionen: [akt({})] }), anfrage(), HEUTE).teile.abzugCent, 600 * 5);
  assert.equal(berechne(daten({ streich: '0.50', aktionen: [akt({})] }), anfrage(), HEUTE).teile.abzugCent, 0);
});

test('Service-Aktion trifft den Kettelservice auch, wenn der Teppich nicht in der Aktion liegt (Piumera 11.12.: 730 -> 700)', () => {
  const d = daten({ aktionen: [akt({ kollektion: 'gid://shopify/Collection/fremd', abrechnung_promille: '191', service_rabattiert: 'true' })] });
  d.quelle.variants.nodes[0].price = '0.90';
  const b = berechne(d, anfrage(), HEUTE);
  assert.deepEqual([b.preisCent, b.vergleichCent, b.teile.abzugCent], [70000, 73000, 3000]);
  // ohne service_rabattiert kein Abzug
  assert.equal(berechne(daten({ aktionen: [akt({ kollektion: 'gid://shopify/Collection/fremd' })] }), anfrage(), HEUTE).teile.abzugCent, 0);
});

test('aktion(): abgelaufen, inaktiv, fremde Kollektion zaehlen nicht; hoechster Satz gewinnt', () => {
  assert.equal(aktion([akt({ ende: '2026-12-10' })], [KOLL], HEUTE), null);
  assert.equal(aktion([akt({ aktiv: 'false' })], [KOLL], HEUTE), null);
  assert.equal(aktion([akt({ kollektion: 'x' })], [KOLL], HEUTE), null);
  assert.equal(aktion([akt({}), akt({ prozent: '20' })], [KOLL], HEUTE).promille, 200);
});

test('Rueckfall statt Festpreis: alles ausserhalb von Stufe 1', () => {
  const g = (d, a) => berechne(d, a ?? anfrage(), HEUTE).grund;
  assert.equal(g(daten(), anfrage({ form: 'rund' })), 'form-nicht-unterstuetzt');
  assert.equal(g(daten({ mehr: [{ namespace: 'custom', key: 'zuschnitt_von_rolle', value: 'gid://x' }] })), 'rollenbestand-nicht-unterstuetzt');
  assert.equal(g(daten({ quelle: { status: 'DRAFT' } })), 'produkt-unbekannt');
  assert.equal(g(daten({ quelle: { tags: [TAG] } })), 'produkt-unbekannt', 'kein Festpreis vom Festpreis');
  assert.equal(g(daten(), anfrage({ variante: '8' })), 'variante-unbekannt');
  assert.equal(g(daten({ kettelDa: false })), 'kettelservice-fehlt');
  assert.equal(g(daten(), anfrage({ w: 20 })), 'masse-ungueltig');
  assert.equal(g(daten(), anfrage({ l: 1200 })), 'masse-ungueltig');
  assert.equal(g(daten(), anfrage({ w: 200.5 })), 'masse-ungueltig');
  assert.equal(g(daten(), anfrage({ w: '200', l: -1 })), 'masse-ungueltig');
});

function adminMock(d, vorhanden = {}) {
  const rufe = [];
  const admin = async (q, v) => {
    rufe.push({ q, v });
    if (q.includes('query Daten')) return d;
    if (q.includes('productVariants(first: 1')) return { productVariants: { nodes: vorhanden.variante ? [vorhanden.variante] : [] } };
    if (q.includes('fp: productByIdentifier')) return { fp: vorhanden.produkt ?? null };
    if (q.includes('productSet')) return { productSet: { product: { id: 'gid://shopify/Product/9', variants: { nodes: [{ id: 'gid://shopify/ProductVariant/90' }] } }, userErrors: [] } };
    if (q.includes('publishablePublish')) return { publishablePublish: { userErrors: [] } };
    if (q.includes('productVariantsBulkCreate')) return { productVariantsBulkCreate: { productVariants: [{ id: 'gid://shopify/ProductVariant/91' }], userErrors: [] } };
    if (q.includes('productVariantsBulkUpdate')) return { productVariantsBulkUpdate: { userErrors: [] } };
    throw new Error(q);
  };
  return { admin, rufe };
}
const OPT = { heute: HEUTE, publikation: 'gid://shopify/Publication/1' };

test('festpreis(): neues Festpreis-Produkt, vom Rabatt ausgenommen, veroeffentlicht', async () => {
  const { admin, rufe } = adminMock(daten());
  const r = await festpreis(admin, anfrage(), OPT);
  assert.deepEqual([r.ok, r.variante, r.preisCent], [true, 90, 40600]);
  const set = rufe.find((x) => x.q.includes('productSet')).v.i;
  assert.deepEqual(set.tags, [TAG, 'ohne-rabatt']);
  assert.equal(set.status, 'UNLISTED', 'nicht in Suche und Kollektionen');
  assert.equal(set.variants[0].price, '406.00');
  assert.equal(set.variants[0].inventoryItem.sku, 'FP-7-R-200x300-K');
  assert.equal(r.properties._Flaeche, '600');
  assert.ok(rufe.some((x) => x.q.includes('publishablePublish')));
});

test('festpreis(): vorhandenes Produkt bekommt nur eine Variante; gleiche Konfiguration wird wiederverwendet', async () => {
  let m = adminMock(daten(), { produkt: { id: 'gid://shopify/Product/9', tags: [TAG] } });
  assert.equal((await festpreis(m.admin, anfrage(), OPT)).variante, 91);
  assert.ok(!m.rufe.some((x) => x.q.includes('productSet')));

  const v = { id: 'gid://shopify/ProductVariant/55', price: '406.00', compareAtPrice: null, product: { id: 'gid://shopify/Product/9', tags: [TAG] } };
  m = adminMock(daten(), { variante: v });
  assert.equal((await festpreis(m.admin, anfrage(), OPT)).variante, 55);
  assert.equal(m.rufe.length, 2, 'nur Daten und Suche, kein Schreiben');

  m = adminMock(daten(), { variante: { ...v, price: '300.00' } });
  await festpreis(m.admin, anfrage(), OPT);
  assert.equal(m.rufe.find((x) => x.q.includes('BulkUpdate')).v.v[0].price, '406.00', 'veralteter Preis wird korrigiert');
});

test('festpreis(): kaputte Anfrage und fremdes Produkt unter dem Festpreis-Handle schreiben nichts', async () => {
  let m = adminMock(daten());
  assert.equal((await festpreis(m.admin, { produkt: 'x"; drop', variante: '7' }, OPT)).grund, 'anfrage-ungueltig');
  assert.equal(m.rufe.length, 0);
  m = adminMock(daten(), { produkt: { id: 'gid://shopify/Product/3', tags: [] } });
  assert.equal((await festpreis(m.admin, anfrage(), OPT)).grund, 'shopify-fehler');
  assert.ok(!m.rufe.some((x) => x.q.includes('mutation')));
});

test('neuSetzen(): nach Aktionsende zurueck auf den vollen Preis, nichts loeschen, Unrechenbares nur melden', async () => {
  const aufrufe = [];
  const admin = (mitAktion) => async (q, v) => {
    aufrufe.push([q, v]);
    if (q.includes('tag:tp-festpreis')) return { products: { pageInfo: { hasNextPage: false }, nodes: [
      { id: 'gid://shopify/Product/90', handle: 'fp-linguria-174', tags: [TAG, 'ohne-rabatt'], quelle: { value: 'linguria-174' } },
      { id: 'gid://shopify/Product/91', handle: 'fremd', tags: ['anderes'], quelle: { value: 'linguria-174' } },
    ] } };
    if (q.includes('query Daten')) return daten(mitAktion ? { aktionen: [akt({ service_rabattiert: 'true' })] } : {});
    if (q.includes('variants(first: 100')) return { product: { variants: { pageInfo: { hasNextPage: false }, nodes: [
      { id: 'gid://shopify/ProductVariant/901', sku: 'FP-7-R-200x300-K', price: '345.10', compareAtPrice: '406.00' },
      { id: 'gid://shopify/ProductVariant/902', sku: 'FP-7-R-100x100-K', price: '99.00', compareAtPrice: null },
      { id: 'gid://shopify/ProductVariant/903', sku: 'FP-8-R-200x300-K', price: '1.00', compareAtPrice: null },
      { id: 'gid://shopify/ProductVariant/904', sku: 'irgendwas', price: '1.00', compareAtPrice: null },
    ] } } };
    if (q.includes('productVariantsBulkUpdate')) return { productVariantsBulkUpdate: { userErrors: [] } };
    throw new Error('unerwartet: ' + q.slice(0, 40));
  };
  const soll100 = (berechne(daten(), anfrage({ w: 100, l: 100 }), HEUTE).preisCent / 100).toFixed(2);
  const zeigen = await neuSetzen(admin(false), { heute: HEUTE });
  assert.equal(zeigen.produkte, 1);
  assert.equal(zeigen.varianten, 3);
  assert.deepEqual(zeigen.geaendert.find((g) => g.sku === 'FP-7-R-200x300-K'), { sku: 'FP-7-R-200x300-K', alt: '345.10', neu: '406.00' });
  assert.deepEqual(zeigen.nichtRechenbar, [{ sku: 'FP-8-R-200x300-K', grund: 'variante-unbekannt' }]);
  assert.equal(aufrufe.some(([q]) => q.includes('mutation')), false, 'ohne schreiben keine Mutation');
  aufrufe.length = 0;
  const gesetzt = await neuSetzen(admin(false), { heute: HEUTE, schreiben: true });
  const mut = aufrufe.filter(([q]) => q.includes('mutation'));
  assert.equal(mut.length, 1);
  assert.equal(mut[0][1].p, 'gid://shopify/Product/90');
  assert.deepEqual(mut[0][1].v.find((x) => x.id === 'gid://shopify/ProductVariant/901'), { id: 'gid://shopify/ProductVariant/901', price: '406.00', compareAtPrice: null });
  assert.equal(mut[0][1].v.some((x) => x.id === 'gid://shopify/ProductVariant/903'), false);
  assert.equal(gesetzt.geaendert.some((g) => g.sku === 'FP-7-R-100x100-K') , soll100 !== '99.00');
  assert.equal(aufrufe.some(([q]) => /Delete|delete/.test(q)), false);
});

test('Aufrufgrenze: je Besucher und Minute, andere Besucher und die naechste Minute zaehlen neu', () => {
  const speicher = new Map();
  const t = 1_800_000_000_000 - (1_800_000_000_000 % 60000);
  for (let i = 0; i < GRENZE; i += 1) assert.equal(erlaubt('a', t + i, speicher), true);
  assert.equal(erlaubt('a', t + 500, speicher), false);
  assert.equal(erlaubt('b', t + 500, speicher), true);
  assert.equal(erlaubt('a', t + 60000, speicher), true);
});

test('Breitengrenze des Produkts gilt auch am Server (Codex-Review #2983): 450 x 450 bei 400 cm abgelehnt, ohne Grenze kein Festpreis', () => {
  assert.equal(berechne(daten(), anfrage({ w: 450, l: 450 }), HEUTE).grund, 'masse-ungueltig');
  assert.equal(berechne(daten(), anfrage({ w: 400, l: 450 }), HEUTE).ok, true);
  assert.equal(berechne(daten({ maxBreite: '' }), anfrage(), HEUTE).grund, 'masse-ungueltig');
});

test('festpreis(): fehlende Veroeffentlichung wird bei Wiederverwendung nachgeholt (Codex-Review #2983)', async () => {
  const v = { id: 'gid://shopify/ProductVariant/55', price: '406.00', compareAtPrice: null, product: { id: 'gid://shopify/Product/9', tags: [TAG], publiziert: false } };
  let m = adminMock(daten(), { variante: v });
  assert.equal((await festpreis(m.admin, anfrage(), OPT)).variante, 55);
  assert.equal(m.rufe.find((x) => x.q.includes('publishablePublish')).v.id, 'gid://shopify/Product/9');
  m = adminMock(daten(), { variante: { ...v, product: { ...v.product, publiziert: true } } });
  await festpreis(m.admin, anfrage(), OPT);
  assert.ok(!m.rufe.some((x) => x.q.includes('publishablePublish')));
  m = adminMock(daten(), { produkt: { id: 'gid://shopify/Product/9', tags: [TAG], publiziert: false } });
  await festpreis(m.admin, anfrage(), OPT);
  assert.ok(m.rufe.some((x) => x.q.includes('publishablePublish')));
});

test('Breitengrenze je Farbe wie snippets/tp-teppich-max-breite (Codex-Review #2983, Runde 2)', () => {
  const rolle = (farbe, m, da = true) => ({ availableForSale: da, selectedOptions: [{ value: farbe }], rb: { value: String(m) } });
  const mit = (nodes, mehr = false, maxBreite = '500') => daten({ maxBreite, quelle: { basis: { reference: { variants: { pageInfo: { hasNextPage: mehr }, nodes } } } } });
  // Produkt bis 500 cm, diese Farbe nur als 400er Rolle: 450 x 450 gibt es nicht.
  const d = mit([rolle('silbergrau', 4), rolle('anthrazit', 5)]);
  assert.equal(maxBreiteCm(d.quelle, 'silbergrau'), 400);
  assert.equal(berechne(d, anfrage({ w: 450, l: 450 }), HEUTE).grund, 'masse-ungueltig');
  assert.equal(berechne(d, anfrage({ w: 400, l: 450 }), HEUTE).ok, true);
  // Verfuegbare Rollen gehen vor; ohne verfuegbare zaehlen alle Rollen der Farbe.
  assert.equal(maxBreiteCm(mit([rolle('silbergrau', 4), rolle('silbergrau', 5, false)]).quelle, 'silbergrau'), 400);
  assert.equal(maxBreiteCm(mit([rolle('silbergrau', 5, false)]).quelle, 'silbergrau'), 500);
  // Keine Rolle dieser Farbe: Grenze des Produkts. Rollen unvollstaendig gelesen: kein Festpreis.
  assert.equal(maxBreiteCm(mit([rolle('anthrazit', 4)]).quelle, 'silbergrau'), 500);
  assert.equal(berechne(mit([rolle('silbergrau', 5)], true), anfrage(), HEUTE).grund, 'masse-ungueltig');
});

test('harte Grenze: gemeinsamer Zaehler je Minute und je Tag', () => {
  const t = Date.UTC(2026, 11, 14, 10, 0, 0);
  let stand;
  for (let i = 0; i < GRENZE; i += 1) { const r = zaehle(stand, t + i, GRENZE, GRENZE_TAG); stand = r.stand; assert.equal(r.ok, true); }
  assert.equal(zaehle(stand, t + 100, GRENZE, GRENZE_TAG).ok, false);
  // naechste Minute wieder frei, Tageszaehler laeuft weiter
  const r = zaehle(stand, t + 60000, GRENZE, GRENZE_TAG);
  assert.equal(r.ok, true);
  assert.equal(r.stand.anzahlTag, GRENZE + 1);
  // Tagesgrenze greift auch ueber Minuten hinweg
  const voll = { ...r.stand, anzahlTag: GRENZE_TAG };
  assert.equal(zaehle(voll, t + 120000, GRENZE, GRENZE_TAG).ok, false);
  assert.equal(zaehle(voll, t + 86400000, GRENZE, GRENZE_TAG).ok, true);
});

// --- Stufe 2: Rund und Oval mit Formzuschlag in der Festpreis-Zeile (Issue 2998) ---
// Alle Erwartungen von Hand gerechnet (0,36 EUR je 0,01 m2, Kettelservice 0,19 EUR je 0,01 lfm, Mindestpreis 99 EUR),
// nicht aus dem Rechenkern: Material + Kante + Zuschlag.
const mfs = (key, value) => ({ namespace: 'service', key, value });
const FORMEN3 = mfs('formen', JSON.stringify(['Rechteck', 'Rund', 'Oval']));
const FEST49 = mfs('formzuschlag', JSON.stringify({ rund_oval: { fest_cent: 4900 }, sonder: { prozent: 15 } }));
const PROZ20 = mfs('formzuschlag', JSON.stringify({ rund_oval: { prozent: 20 } }));
const LFM5 = mfs('formzuschlag', JSON.stringify({ rund_oval: { je_lfm_cent: 500 } }));

test('Rund 200: Material 400 x 0,36 + Kante 628 x 0,19 + Zuschlag 49,00 = 312,32; Artikelnummer, Mass und Ausfuehrung', () => {
  const b = berechne(daten({ mehr: [FORMEN3, FEST49] }), anfrage({ form: 'rund', w: 200, l: 999 }), HEUTE);
  assert.equal(b.ok, true);
  assert.equal(b.preisCent, 14400 + 11932 + 4900);
  assert.equal(b.teile.zuschlagCent, 4900);
  assert.equal(b.schluessel, 'FP-7-RU-200x200-K', 'Durchmesser: die Laenge der Anfrage zaehlt nicht');
  assert.equal(b.masse, 'Ø 200 cm');
  assert.equal(b.ausfuehrung, 'silbergrau · Ø 200 cm, rund, gekettelt');
  assert.deepEqual([b.teile.menge, b.teile.kanteEinheiten], [400, 628]);
});

test('Oval 200 x 300: 600 x 0,36 + Kante 793 x 0,19 + Zuschlag je Art (fest 49,00; 20 %; 5 EUR je lfm)', () => {
  const o = (zuschlag) => berechne(daten({ mehr: [FORMEN3, zuschlag] }), anfrage({ form: 'oval' }), HEUTE);
  assert.equal(o(FEST49).preisCent, 21600 + 15067 + 4900);
  assert.equal(o(PROZ20).preisCent, 21600 + 15067 + 7333, '20 % von 366,67 = 73,33');
  assert.equal(o(LFM5).preisCent, 21600 + 15067 + 3965, '7,93 lfm x 5,00 EUR');
  assert.equal(o(FEST49).schluessel, 'FP-7-OV-200x300-K');
  assert.equal(o(FEST49).ausfuehrung, 'silbergrau · 200 × 300 cm, oval, gekettelt');
});

test('Mindestpreis gilt vor dem Zuschlag, der Zuschlag kommt obendrauf (Rund 50: 99,00 -> 105,11 + 49,00)', () => {
  const b = berechne(daten({ mehr: [FORMEN3, FEST49] }), anfrage({ form: 'rund', w: 50 }), HEUTE);
  // Kante 157 x 0,19 = 29,83; Rest bis 99,00 = 69,17 -> 193 Einheiten (69,48); Material 193 x 0,36 = 69,48
  assert.deepEqual([b.teile.menge, b.teile.materialCent, b.teile.kettelCent], [193, 6948, 2983]);
  assert.equal(b.preisCent, 6948 + 2983 + 4900);
});

test('Ohne Zuschlagsregel am Produkt: Rund und Oval ohne Zuschlag; Rechteck nie mit Zuschlag', () => {
  assert.equal(berechne(daten({ mehr: [FORMEN3] }), anfrage({ form: 'oval' }), HEUTE).teile.zuschlagCent, 0);
  assert.equal(berechne(daten({ mehr: [FORMEN3, FEST49] }), anfrage(), HEUTE).preisCent, 40600);
  assert.equal(berechne(daten({ mehr: [FORMEN3, mfs('formzuschlag', JSON.stringify({ sonder: { fest_cent: 900 } }))] }), anfrage({ form: 'rund', w: 120 }), HEUTE).teile.zuschlagCent, 0, 'Gruppe sonder trifft Rund nicht');
});

test('Aktion: der Rabatt trifft den Zuschlag nie, der Vergleichspreis nennt ihn mit', () => {
  const b = berechne(daten({ mehr: [FORMEN3, FEST49], aktionen: [akt({})] }), anfrage({ form: 'oval' }), HEUTE);
  // 600 Einheiten x 5 Cent (36 x 15 % = 5,4 abgerundet) = 30,00; Kante und Zuschlag ohne Abzug
  assert.equal(b.teile.abzugCent, 3000);
  assert.equal(b.vergleichCent, 41567);
  assert.equal(b.preisCent, 41567 - 3000);
});

test('Rueckfall: Form nicht (kaufbar) angeboten, Zuschlag nicht kaufbar oder Regel ungueltig', () => {
  const g = (d, a) => berechne(d, a, HEUTE).grund;
  // Rund/Oval nur, wenn service.formen sie ohne ":anfrage" nennt
  assert.equal(g(daten({ mehr: [FEST49] }), anfrage({ form: 'rund' })), 'form-nicht-unterstuetzt');
  assert.equal(g(daten({ mehr: [mfs('formen', JSON.stringify(['Rechteck', 'Oval:Anfrage']))] }), anfrage({ form: 'oval' })), 'form-nicht-unterstuetzt');
  assert.equal(g(daten({ mehr: [mfs('formen', JSON.stringify(['Rechteck:Anfrage']))] }), anfrage()), 'form-nicht-unterstuetzt', 'Rechteck als Anfrage');
  // Anfrageformen und fremde Namen gibt es in der Festpreis-Zeile nie
  for (const form of ['organisch', 'schablone', 'skizze', '__proto__', 'constructor', 'toString', 'Rund', '']) {
    assert.equal(g(daten({ mehr: [mfs('formen', JSON.stringify(['Rechteck', 'Organisch', 'Schablone', 'Skizze', 'Rund']))] }), anfrage({ form })), 'form-nicht-unterstuetzt', form);
  }
  // Sonderformen nur, wenn das Produkt sie anbietet (und nicht als Anfrage)
  assert.equal(g(daten({ mehr: [FORMEN3] }), anfrage({ form: 'halbrund', w: 100 })), 'form-nicht-unterstuetzt');
  assert.equal(g(daten({ mehr: [mfs('formen', JSON.stringify(['Rechteck', 'Halbrund:Anfrage']))] }), anfrage({ form: 'halbrund', w: 100 })), 'form-nicht-unterstuetzt');
  // Zuschlag ueber 0: Serviceprodukt fehlt, nicht verfuegbar oder kostet nicht genau 1 Cent
  const mit = (x) => daten({ mehr: [FORMEN3, FEST49], ...x });
  assert.equal(g(mit({ fzProdukt: null }), anfrage({ form: 'rund' })), 'form-gesperrt');
  assert.equal(g(mit({ fzProdukt: { variants: { nodes: [{ price: '0.01', availableForSale: false }] } } }), anfrage({ form: 'rund' })), 'form-gesperrt');
  assert.equal(g(mit({ fzProdukt: { variants: { nodes: [{ price: '0.02', availableForSale: true }] } } }), anfrage({ form: 'oval' })), 'form-gesperrt');
  // Zuschlag 0: das Serviceprodukt wird nicht gebraucht
  assert.equal(berechne(daten({ mehr: [FORMEN3, mfs('formzuschlag', JSON.stringify({ rund_oval: { fest_cent: 0 } }))], fzProdukt: null }), anfrage({ form: 'oval' }), HEUTE).ok, true);
  // ungueltige Regel sperrt Rund/Oval (nie kostenlos), Rechteck bleibt kaufbar
  const kaputt = [mfs('formzuschlag', '{"rund_oval": {"fest_cent": -5}}'), mfs('formzuschlag', '{kein json'), mfs('formzuschlag', '{"rund-oval": {"fest_cent": 4900}}'), mfs('formzuschlag', '{"rund_oval": {"fest_cent": 100, "prozent": 5}}')];
  for (const regel of kaputt) {
    assert.equal(g(daten({ mehr: [FORMEN3, regel] }), anfrage({ form: 'oval' })), 'form-gesperrt', regel.value);
    assert.equal(berechne(daten({ mehr: [FORMEN3, regel] }), anfrage(), HEUTE).ok, true, 'Rechteck: ' + regel.value);
  }
});

test('Masse von Rund und Oval: Grenzen wie im Rechner', () => {
  const d = daten({ mehr: [FORMEN3, FEST49] });
  const g = (a) => berechne(d, a, HEUTE).grund;
  assert.equal(g(anfrage({ form: 'rund', w: 49 })), 'masse-ungueltig');
  assert.equal(g(anfrage({ form: 'rund', w: 401 })), 'masse-ungueltig', 'Durchmesser ueber der Rollenbreite 400');
  assert.equal(g(anfrage({ form: 'rund', w: 120.5 })), 'masse-ungueltig');
  assert.equal(g(anfrage({ form: 'oval', w: 450, l: 450 })), 'masse-ungueltig');
  assert.equal(g(anfrage({ form: 'oval', w: 200, l: 1200 })), 'masse-ungueltig');
  assert.equal(berechne(d, anfrage({ form: 'rund', w: 400 }), HEUTE).ok, true);
  assert.equal(berechne(d, anfrage({ form: 'oval', w: 400, l: 1000 }), HEUTE).ok, true);
});

test('Server und Rechner rechnen Rund und Oval gleich (viele Masse, jede Zuschlagsart)', () => {
  for (const regel of [FEST49, PROZ20, LFM5]) {
    for (const form of ['rund', 'oval']) {
      for (let w = 50; w <= 400; w += 53) {
        for (const l of form === 'rund' ? [w] : [50, 173, 400, 1000]) {
          const b = berechne(daten({ mehr: [FORMEN3, regel] }), anfrage({ form, w, l }), HEUTE);
          assert.equal(b.ok, true, `${form} ${w}x${l}`);
          assert.equal(b.preisCent, M.summeCent({ form, w, l, radius: 0, preisCent: 36, mindestCent: 9900, kettelCent: 19, pauschaleCent: 0, formzuschlag: regel.value }), `${form} ${w}x${l} ${regel.value}`);
        }
      }
    }
  }
});

test('formenAngebot und festpreisSkuLesen: wie snippets/tp-mass-formen, Masse muessen zur Form passen', () => {
  assert.deepEqual(formenAngebot(daten({ mehr: [mfs('formen', JSON.stringify([' Rund ', 'Oval gerade', 'oval:anfrage', 'Oval', 'Rund:Anfrage', 'Rechteck:x', 'Quadrat', 'Organisch']))] }).quelle), { rund: 'kaufbar', 'oval-gerade': 'kaufbar', oval: 'anfrage' });
  assert.deepEqual(formenAngebot(daten().quelle), {});
  assert.deepEqual(festpreisSkuLesen('FP-7-R-200x300-K'), { variante: '7', form: 'rechteck', w: 200, l: 300, radius: 0 });
  assert.deepEqual(festpreisSkuLesen('FP-7-RU-120x120-K'), { variante: '7', form: 'rund', w: 120, l: 120, radius: 0 });
  assert.deepEqual(festpreisSkuLesen('FP-7-OV-80x150-K'), { variante: '7', form: 'oval', w: 80, l: 150, radius: 0 });
  assert.deepEqual(festpreisSkuLesen('FP-7-HR-101x51-K'), { variante: '7', form: 'halbrund', w: 101, l: 51, radius: 0 }, 'Halbrund: Tiefe = halbe Breite aufgerundet');
  assert.deepEqual(festpreisSkuLesen('FP-7-AE20-200x300-K'), { variante: '7', form: 'abgerundete-ecken', w: 200, l: 300, radius: 20 });
  assert.deepEqual(festpreisSkuLesen('FP-7-AE30-60x100-K'), { variante: '7', form: 'abgerundete-ecken', w: 60, l: 100, radius: 30 }, 'Radius = halbe kurze Seite geht');
  assert.deepEqual(festpreisSkuLesen('FP-7-SE-100x100-K'), { variante: '7', form: 'sechseck', w: 100, l: 100, radius: 0 });
  for (const s of ['FP-7-RU-120x130-K', 'FP-7-HR-100x100-K', 'FP-7-HR-100x49-K', 'FP-7-VK-100x90-K', 'FP-7-AC-100x110-K', 'FP-7-AE-200x300-K', 'FP-7-AE15-200x300-K', 'FP-7-AE0-200x300-K', 'FP-7-AE010-200x300-K', 'FP-7-AE30-50x100-K', 'FP-7-AE30-59x300-K', 'FP-7-OV10-80x150-K', 'FP-7-XX-80x150-K', 'FP-7-OV-0x150-K', 'FP-7-OV-80x150', null]) assert.equal(festpreisSkuLesen(s), null, String(s));
});

test('festpreis(): Rund legt Artikel mit Formkuerzel an; Angaben nennen Form und Durchmesser, der Zuschlag steckt im Preis', async () => {
  const { admin, rufe } = adminMock(daten({ mehr: [FORMEN3, FEST49] }));
  const r = await festpreis(admin, anfrage({ form: 'rund', w: 120 }), OPT);
  assert.equal(r.ok, true);
  const v = rufe.find((x) => x.q.includes('productSet')).v.i.variants[0];
  assert.equal(v.inventoryItem.sku, 'FP-7-RU-120x120-K');
  assert.equal(v.optionValues[0].name, 'silbergrau · Ø 120 cm, rund, gekettelt');
  // Material 144 x 0,36 + Kante 377 x 0,19 = 123,47 (ueber dem Mindestpreis 99,00) + Zuschlag 49,00
  assert.equal(r.preisCent, 5184 + 7163 + 4900);
  assert.equal(v.price, '172.47');
  assert.equal(r.properties['Form'], 'Rund');
  assert.equal(r.properties['Maße'], 'Ø 120 cm');
  assert.equal(r.properties._Kante, '377');
  assert.ok(!('_Formzuschlag' in r.properties), 'keine Zuschlag-Pflicht an der Festpreis-Zeile');
});

test('neuSetzen(): Rund- und Oval-Varianten werden mit ihrer Form nachgerechnet', async () => {
  const d = daten({ mehr: [FORMEN3, FEST49] });
  const admin = async (q) => {
    if (q.includes('tag:tp-festpreis')) return { products: { pageInfo: { hasNextPage: false }, nodes: [{ id: 'gid://shopify/Product/90', handle: 'fp-linguria-174', tags: [TAG], quelle: { value: 'linguria-174' } }] } };
    if (q.includes('query Daten')) return d;
    if (q.includes('variants(first: 100')) return { product: { variants: { pageInfo: { hasNextPage: false }, nodes: [
      { id: 'gid://shopify/ProductVariant/911', sku: 'FP-7-RU-120x120-K', price: '129.00', compareAtPrice: null },
      { id: 'gid://shopify/ProductVariant/912', sku: 'FP-7-OV-200x300-K', price: '415.67', compareAtPrice: null },
      { id: 'gid://shopify/ProductVariant/913', sku: 'FP-7-RU-120x130-K', price: '1.00', compareAtPrice: null },
    ] } } };
    throw new Error('unerwartet: ' + q.slice(0, 40));
  };
  const r = await neuSetzen(admin, { heute: HEUTE });
  assert.equal(r.varianten, 2, 'die ungueltige Rund-Nummer (120 x 130) wird nicht gelesen');
  assert.deepEqual(r.geaendert, [{ sku: 'FP-7-RU-120x120-K', alt: '129.00', neu: '172.47' }]);
});

test('Preisfelder hinter den ersten 40 Metafeldern: gezielt abgefragte Felder gelten (Codex-Review #3120)', () => {
  // Die Sammelliste kennt die Felder nicht (zu viele Metafelder), die gezielte Abfrage liefert sie.
  const d = daten({ mehr: [] });
  d.quelle.metafields.nodes = d.quelle.metafields.nodes.filter((m) => m.key !== 'mindestpreis');
  d.quelle.f_service_formzuschlag = { value: FEST49.value };
  d.quelle.f_service_formen = { value: FORMEN3.value };
  d.quelle.f_service_mindestpreis = { value: '99' };
  const b = berechne(d, anfrage({ form: 'oval' }), HEUTE);
  assert.equal(b.ok, true);
  assert.equal(b.preisCent, 21600 + 15067 + 4900, 'der Zuschlag fehlt nicht');
  const klein = berechne(d, anfrage({ form: 'rund', w: 50 }), HEUTE);
  assert.equal(klein.preisCent, 6948 + 2983 + 4900, 'der Mindestpreis 99,00 gilt (Material 193 x 0,36 + Kante 29,83), dann der Zuschlag');
  // Antwortet die gezielte Abfrage leer, gilt das: keine Form, kein Zuschlag, kein Mindestpreis aus einer Altliste
  const leer = daten({ mehr: [FORMEN3, FEST49] });
  leer.quelle.f_service_formzuschlag = null;
  leer.quelle.f_service_formen = null;
  assert.equal(berechne(leer, anfrage({ form: 'oval' }), HEUTE).grund, 'form-nicht-unterstuetzt');
  leer.quelle.f_service_formen = { value: FORMEN3.value };
  assert.equal(berechne(leer, anfrage({ form: 'oval' }), HEUTE).teile.zuschlagCent, 0);
  leer.quelle.f_service_mindestpreis = null;
  assert.ok(berechne(leer, anfrage({ form: 'rund', w: 50 }), HEUTE).preisCent < 9900, 'ohne Mindestpreis kein Anheben (Gegenprobe zum Test oben)');
});

test('Abfrage Daten holt jedes Preisfeld gezielt (nicht nur aus der Sammelliste)', () => {
  const gelesen = [...new Set([...berechne.toString().matchAll(/mf\(q, '([a-z_.0-9]+)'\)/g)].map((m) => m[1]))];
  assert.ok(gelesen.length >= 8, 'Felder in berechne gefunden');
  for (const key of gelesen) {
    const [ns, k] = key.split('.');
    assert.ok(DATEN.includes(`f_${ns}_${k}: metafield(namespace: "${ns}", key: "${k}")`), key);
  }
  for (const key of ['service.formen', 'service.formzuschlag', 'service.mindestpreis', 'custom.zuschnitt_von_rolle']) {
    const [ns, k] = key.split('.');
    assert.ok(DATEN.includes(`f_${ns}_${k}: metafield(`), key);
  }
});

// --- Stufe 3: Sonderformen (Issue 2998, Folge) ---
// Von Hand gerechnet (0,36 EUR je 0,01 m2, Kettel 0,19 EUR je 0,01 lfm, Mindestpreis 99,00 EUR, Zuschlag Gruppe
// "sonder": 3,00 EUR je laufendem Meter Kante, wie bei allen Teppich-nach-Mass-Produkten im Shop).
const ALLE = mfs('formen', JSON.stringify(['Rechteck', 'Rund', 'Oval', 'Oval gerade', 'Halbrund', 'Viertelkreis', 'Abgerundete Ecken', 'Dreieck', 'Sechseck', 'Achteck', 'Organisch']));
const SONDER3 = mfs('formzuschlag', JSON.stringify({ rund_oval: { fest_cent: 0 }, sonder: { je_lfm_cent: 300 }, anfrage: { prozent: 25 } }));
const sonder = (a, x = {}) => berechne(daten({ mehr: [ALLE, SONDER3], ...x }), anfrage(a), HEUTE);

test('Dreieck 100 x 150: Material 150 x 0,36, Kante 430 x 0,19 (Katheten + Hypotenuse), Zuschlag 430 x 3,00 / 100 = 12,90', () => {
  const b = sonder({ form: 'dreieck', w: 100, l: 150 });
  assert.equal(b.ok, true);
  assert.deepEqual([b.teile.menge, b.teile.kanteEinheiten, b.teile.zuschlagCent], [150, 430, 1290]);
  assert.equal(b.preisCent, 5400 + 8170 + 1290);
  assert.equal(b.schluessel, 'FP-7-DR-100x150-K');
  assert.equal(b.masse, '100 × 150 cm');
  assert.equal(b.ausfuehrung, 'silbergrau · 100 × 150 cm, dreieck, gekettelt');
});

test('Abgerundete Ecken 200 x 300, Radius 20: Kante 966 (Rechteck minus 34,3 cm), Zuschlag 966 x 3,00 / 100 = 28,98', () => {
  const b = sonder({ form: 'abgerundete-ecken', w: 200, l: 300, radius: 20 });
  assert.deepEqual([b.teile.menge, b.teile.kanteEinheiten, b.teile.zuschlagCent], [600, 966, 2898]);
  assert.equal(b.preisCent, 21600 + 18354 + 2898);
  assert.equal(b.schluessel, 'FP-7-AE20-200x300-K');
  assert.equal(b.ausfuehrung, 'silbergrau · 200 × 300 cm, abgerundete Ecken, Eckradius 20 cm, gekettelt');
  assert.equal(b.radius, 20);
});

test('Halbrund 100: Box 100 x 50, Mindestpreis hebt auf 140 Einheiten, Kante 257, Zuschlag 7,71', () => {
  const b = sonder({ form: 'halbrund', w: 100, l: 999 });
  // Kante 257 x 0,19 = 48,83; Rest bis 99,00 = 50,17 -> 140 Einheiten (50,40); Zuschlag 257 x 3,00 / 100 = 7,71
  assert.deepEqual([b.teile.menge, b.teile.kanteEinheiten, b.teile.zuschlagCent], [140, 257, 771]);
  assert.equal(b.preisCent, 5040 + 4883 + 771);
  assert.equal(b.schluessel, 'FP-7-HR-100x50-K', 'die Tiefe rechnet der Server, nicht die Anfrage');
  assert.equal(b.masse, '100 × 50 cm');
});

test('Sechseck 100, Achteck 100, Viertelkreis 100, Oval gerade 100 x 200', () => {
  const sechs = sonder({ form: 'sechseck', w: 100 });
  assert.equal(sechs.preisCent, 117 * 36 + 300 * 19 + 900, 'Kante 3,00 m; Mindestpreis hebt auf 117 Einheiten; Zuschlag 9,00');
  const acht = sonder({ form: 'achteck', w: 100 });
  assert.equal(acht.preisCent, 101 * 36 + 331 * 19 + 993, 'Kante 3,31 m (8 x 100 x tan 22,5 Grad)');
  const viertel = sonder({ form: 'viertelkreis', w: 100 });
  assert.equal(viertel.preisCent, 100 * 36 + 357 * 19 + 1071, 'Kante 3,57 m (Viertelbogen + 2 Radien)');
  assert.equal(viertel.schluessel, 'FP-7-VK-100x100-K');
  const og = sonder({ form: 'oval-gerade', w: 100, l: 200 });
  assert.equal(og.preisCent, 200 * 36 + 514 * 19 + 1542, 'Kante 5,14 m (2 gerade Seiten + Kreis)');
  assert.equal(og.masse, '100 × 200 cm');
});

test('Eckradius: nur aus der Liste des Rechners, hoechstens die halbe kurze Seite; bei anderen Formen ohne Wirkung', () => {
  const g = (radius, a = {}) => sonder({ form: 'abgerundete-ecken', w: 200, l: 300, radius, ...a });
  for (const r of [undefined, null, 0, 5, 15, 40, -10, '20abc', 10.5]) assert.equal(g(r).grund, 'masse-ungueltig', String(r));
  assert.equal(g('20').ok, true, 'Text mit Zahl wie im Rechner');
  assert.equal(g(30, { w: 59, l: 300 }).grund, 'masse-ungueltig', 'Radius 30 passt nicht in 59 cm Breite (hoechstens 29)');
  assert.equal(g(10, { w: 50, l: 300 }).ok, true);
  assert.equal(sonder({ form: 'dreieck', w: 100, l: 150, radius: 30 }).schluessel, 'FP-7-DR-100x150-K');
  assert.equal(sonder({ form: 'oval', w: 100, l: 150, radius: 30 }).radius, 0);
});

test('Masse der Sonderformen: Grenzen wie im Rechner', () => {
  const g = (a) => sonder(a).grund;
  assert.equal(g({ form: 'halbrund', w: 99 }), 'masse-ungueltig', 'Tiefe 50 braucht Breite ab 100');
  assert.equal(g({ form: 'sechseck', w: 49 }), 'masse-ungueltig');
  assert.equal(g({ form: 'achteck', w: 401 }), 'masse-ungueltig');
  assert.equal(g({ form: 'viertelkreis', w: 100.5 }), 'masse-ungueltig');
  assert.equal(g({ form: 'dreieck', w: 100, l: 1200 }), 'masse-ungueltig');
  assert.equal(g({ form: 'oval-gerade', w: 40, l: 200 }), 'masse-ungueltig');
});

test('Sonderformen: Zuschlagsarten, Aktion und Sperren', () => {
  const mit = (regel) => berechne(daten({ mehr: [ALLE, mfs('formzuschlag', JSON.stringify(regel))] }), anfrage({ form: 'dreieck', w: 100, l: 150 }), HEUTE);
  assert.equal(mit({ sonder: { fest_cent: 900 } }).teile.zuschlagCent, 900);
  assert.equal(mit({ sonder: { prozent: 15 } }).teile.zuschlagCent, 2036, '15 % von (54,00 + 81,70) = 20,36');
  assert.equal(mit({ rund_oval: { fest_cent: 4900 } }).teile.zuschlagCent, 0, 'Gruppe rund_oval trifft das Dreieck nicht');
  // Aktion: nur Material; Kante und Zuschlag ohne Abzug
  const a = berechne(daten({ mehr: [ALLE, SONDER3], aktionen: [akt({})] }), anfrage({ form: 'dreieck', w: 100, l: 150 }), HEUTE);
  assert.equal(a.teile.abzugCent, 150 * 5);
  assert.equal(a.vergleichCent, 5400 + 8170 + 1290);
  assert.equal(a.preisCent, 5400 + 8170 + 1290 - 750);
  // Zuschlag ueber 0 ohne kaufbares Serviceprodukt, ungueltige Regel
  assert.equal(sonder({ form: 'dreieck', w: 100, l: 150 }, { fzProdukt: null }).grund, 'form-gesperrt');
  assert.equal(berechne(daten({ mehr: [ALLE, mfs('formzuschlag', '{"sonder": {"je_lfm_cent": -3}}')] }), anfrage({ form: 'dreieck', w: 100, l: 150 }), HEUTE).grund, 'form-gesperrt');
  assert.equal(berechne(daten({ mehr: [ALLE, mfs('formzuschlag', '{"sonder": {"je_lfm_cent": -3}}')] }), anfrage(), HEUTE).ok, true, 'Rechteck bleibt kaufbar');
  // Organisch ist Anfrage und kommt nie
  assert.equal(sonder({ form: 'organisch', w: 100, l: 100 }).grund, 'form-nicht-unterstuetzt');
});

test('Server und Rechner rechnen jede Form gleich (viele Masse, Eckradien)', () => {
  const formen = ['rund', 'oval', 'oval-gerade', 'halbrund', 'viertelkreis', 'abgerundete-ecken', 'dreieck', 'sechseck', 'achteck'];
  for (const form of formen) {
    for (const w of [100, 153, 250, 400]) {
      for (const l of M.eingabe(form) === 'seiten' ? [60, 173, 400] : [0]) {
        for (const radius of form === 'abgerundete-ecken' ? [10, 20, 30] : [0]) {
          const lb = M.eingabe(form) === 'seiten' ? l : M.boxCm(form, w, 0).l;
          const b = berechne(daten({ mehr: [ALLE, SONDER3] }), anfrage({ form, w, l, radius }), HEUTE);
          if (!b.ok) { assert.equal(b.grund, 'masse-ungueltig', `${form} ${w}x${l}`); continue; }
          assert.equal(b.preisCent, M.summeCent({ form, w, l: lb, radius, preisCent: 36, mindestCent: 9900, kettelCent: 19, pauschaleCent: 0, formzuschlag: SONDER3.value }), `${form} ${w}x${lb} r${radius}`);
        }
      }
    }
  }
});

test('festpreis(): Abgerundete Ecken legt Artikel mit Radius in der Nummer an; Eckradius als Angabe', async () => {
  const { admin, rufe } = adminMock(daten({ mehr: [ALLE, SONDER3] }));
  const r = await festpreis(admin, anfrage({ form: 'abgerundete-ecken', w: 200, l: 300, radius: 20 }), OPT);
  assert.equal(r.ok, true);
  assert.equal(rufe.find((x) => x.q.includes('productSet')).v.i.variants[0].inventoryItem.sku, 'FP-7-AE20-200x300-K');
  assert.equal(r.properties.Form, 'Abgerundete Ecken');
  assert.equal(r.properties.Eckradius, '20 cm');
  assert.equal(r.preisCent, 21600 + 18354 + 2898);
});

test('neuSetzen(): Sonderformen werden mit Form und Radius nachgerechnet', async () => {
  const d = daten({ mehr: [ALLE, SONDER3] });
  const admin = async (q) => {
    if (q.includes('tag:tp-festpreis')) return { products: { pageInfo: { hasNextPage: false }, nodes: [{ id: 'gid://shopify/Product/90', handle: 'fp-linguria-174', tags: [TAG], quelle: { value: 'linguria-174' } }] } };
    if (q.includes('query Daten')) return d;
    if (q.includes('variants(first: 100')) return { product: { variants: { pageInfo: { hasNextPage: false }, nodes: [
      { id: 'gid://shopify/ProductVariant/921', sku: 'FP-7-AE20-200x300-K', price: '400.00', compareAtPrice: null },
      { id: 'gid://shopify/ProductVariant/922', sku: 'FP-7-DR-100x150-K', price: '148.60', compareAtPrice: null },
      { id: 'gid://shopify/ProductVariant/923', sku: 'FP-7-AE15-200x300-K', price: '1.00', compareAtPrice: null },
    ] } } };
    throw new Error('unerwartet: ' + q.slice(0, 40));
  };
  const r = await neuSetzen(admin, { heute: HEUTE });
  assert.equal(r.varianten, 2, 'Radius 15 gibt es nicht');
  assert.deepEqual(r.geaendert, [{ sku: 'FP-7-AE20-200x300-K', alt: '400.00', neu: '428.52' }]);
});

function rollenShop(breite = 4) {
  const d = daten({ mindest: '129.0', mehr: [{ namespace: 'custom', key: 'zuschnitt_von_rolle', value: 'gid://shopify/Product/21' }] });
  d.quelle.variants.nodes[0].title = 'Default Title';
  d.quelle.metafields.nodes.find(m => m.key === 'max_laenge_cm').value = '700';
  d.quelle.tags.push('sonderposten');
  d.quelle.variants.nodes[0].price = '0.57';
  const rolle = { id: 'gid://shopify/ProductVariant/42', rb: { value: String(breite) }, availableForSale: true, inventoryPolicy: 'DENY', inventoryItem: { tracked: true } };
  d.quelle.basis = { reference: { maxRolle: { value: '800' }, variants: { pageInfo: { hasNextPage: false }, nodes: [rolle] } } };
  const jeCm = breite / 100; // Bestandseinheit 1 m2 voller Rollenbreite: 25 cm bei 4 m, 20 cm bei 5 m
  const raster = breite === 5 ? [40, 60, 80, 100, 160, 200, 240, 300] : [50, 75, 100, 150, 200, 250, 300];
  const shop = { fp: null, raster, rolle, d, writes: [], cm: 0 };
  shop.admin = async (q, vars) => {
    if (q === DATEN) return d;
    if (q.includes('query Zuschnitt(')) return { product: { variants: { pageInfo: { hasNextPage: false },
      nodes: raster.map(cm => ({ id: String(cm), title: cm + ' cm', availableForSale: true, requiresComponents: true })) } } };
    if (q.includes('query ZuschnittKomponente')) {
      shop.cm = Number(vars.id);
      return { productVariant: { productVariantComponents: { nodes: [{ quantity: Math.round(shop.cm * jeCm), productVariant: rolle }] } } };
    }
    if (q.includes('query RollenProdukt')) return { fp: shop.fp };
    shop.writes.push(q.split('(')[0]);
    if (q.includes('mutation RollenEntwurf')) {
      const i = vars.i;
      assert.equal(i.status, 'DRAFT');
      const v = i.variants[0];
      assert.equal(v.requiresComponents, true);
      shop.fp = { ...i, id: 'P', quelle: i.metafields[0], publiziert: false, variants: { nodes: [{
        ...v, id: 'gid://shopify/ProductVariant/77', title: v.optionValues[0].name, sku: v.inventoryItem.sku, productVariantComponents: { nodes: [] }
      }] } };
      return { productSet: { product: shop.fp, userErrors: [] } };
    }
    if (q.includes('mutation RollenVerknuepfen')) {
      const [{ id, quantity }] = vars.input[0].productVariantRelationshipsToCreate;
      assert.equal(id, rolle.id);
      if (shop.abbruch) throw new Error('Verbindung weg');
      assert.equal(quantity, Math.round(shop.cm * jeCm));
      shop.fp.variants.nodes[0].productVariantComponents = { nodes: [{ productVariant: { id }, quantity: shop.falsch ? 1 : quantity }] };
      return { productVariantRelationshipBulkUpdate: { userErrors: [] } };
    }
    if (q.includes('mutation RollenStatus')) {
      shop.fp.status = vars.i.status;
      return { productUpdate: { userErrors: [] } };
    }
    if (q.includes('mutation RollenPublizieren')) {
      shop.fp.publiziert = true;
      return { publishablePublish: { userErrors: [] } };
    }
    throw new Error('unerwarteter Aufruf');
  };
  return shop;
}

const pilot = { heute: HEUTE, rollenBundle: true, publikation: 'PUB' };
test('Rollenbundle: Verbrauch serverseitig, Preis und eine sichere Variante je Maß', async () => {
  for (const [w, l, cm] of [[80, 150, 100], [150, 80, 100], [50, 50, 50], [200, 300, 200], [250, 300, 250]]) {
    const s = rollenShop();
    const a = anfrage({ w, l, zuschnittCm: cm });
    const r = await festpreis(s.admin, a, pilot);
    assert.equal(r.variante, 77);
    assert.equal(r.properties._RollenverbrauchCm, String(cm));
    assert.equal(r.properties._Rollenzuschnitt, undefined);
    assert.equal(s.fp.handle, 'fp-rolle-fp-7-r-' + w + 'x' + l + '-k');
    assert.equal(s.fp.publiziert, true);
    assert.equal(s.fp.status, 'UNLISTED');
    if (w === 80) {
      assert.equal(r.preisCent, 15580);
      // Die Bestellung kennt vom Bundle nur den Titel: das Mass steht dort und nur dort.
      assert.match(s.fp.title, / · 80 × 150 cm, gekettelt$/);
      assert.equal(s.fp.variants.nodes[0].title, 'Default Title');
    }
    if (w === 50) assert.ok(r.preisCent >= 12900);
    s.writes.length = 0;
    assert.deepEqual(await festpreis(s.admin, a, pilot), r);
    assert.deepEqual(s.writes, []);
    s.fp.variants.nodes[0].price = '0.01';
    assert.equal((await festpreis(s.admin, a, pilot)).ok, false);
  }
});
test('Rollenbundle: ohne Freischaltung, mit manipuliertem Zuschnitt oder Überverkauf keine Anlage', async () => {
  const s = rollenShop();
  const a = anfrage({ w: 80, l: 150, zuschnittCm: 100 });
  assert.equal((await festpreis(s.admin, a, { heute: HEUTE })).ok, false);
  for (const zuschnittCm of [null, 75, 101, 150]) assert.equal((await festpreis(s.admin, { ...a, zuschnittCm }, pilot)).ok, false);
  s.rolle.inventoryPolicy = 'CONTINUE';
  assert.equal((await festpreis(s.admin, a, pilot)).ok, false);
  assert.deepEqual(s.writes, []);
});
test('Rollenbundle: falsche Mengen bleiben als unveröffentlichter Entwurf gesperrt', async () => {
  const s = rollenShop();
  s.falsch = true;
  assert.equal((await festpreis(s.admin, anfrage({ zuschnittCm: 200 }), pilot)).ok, false);
  assert.equal(s.fp.status, 'DRAFT');
  assert.equal(s.fp.publiziert, false);
});
test('Rollenbundle: 500-cm-Rolle (20 cm je Einheit) bucht den richtigen Verbrauch', async () => {
  const s = rollenShop(5);
  const r = await festpreis(s.admin, anfrage({ w: 80, l: 150, zuschnittCm: 80 }), pilot);
  assert.equal(r.ok, true);
  assert.equal(s.fp.variants.nodes[0].productVariantComponents.nodes[0].quantity, 4);
  assert.equal((await festpreis(s.admin, anfrage({ w: 80, l: 150, zuschnittCm: 100 }), pilot)).ok, false);
});
test('Rollenbundle: fehlt die passende Rasterstufe, keine Anlage mit der naechstgroesseren', async () => {
  // 200 cm Verbrauch = 8 m2; ohne die Stufe 200 wuerde 250 (10 m2) gebucht, das Control Center verlangt genau 8.
  const s = rollenShop();
  s.raster.splice(s.raster.indexOf(200), 1);
  const r = await festpreis(s.admin, anfrage({ w: 200, l: 300, zuschnittCm: 250 }), pilot);
  assert.equal(r.ok, false);
  assert.deepEqual(s.writes, []);
});
test('Rollenbundle: was das Control Center nicht lesen koennte, wird nicht angelegt', async () => {
  const a = anfrage({ w: 80, l: 150, zuschnittCm: 100 });
  for (const maxRolle of [null, { value: '' }]) {
    const s = rollenShop();
    s.d.quelle.basis.reference.maxRolle = maxRolle;
    assert.equal((await festpreis(s.admin, a, pilot)).ok, false);
    assert.deepEqual(s.writes, []);
  }
  const richtung = async (value) => {
    const s = rollenShop();
    s.d.quelle.metafields.nodes.push({ namespace: 'custom', key: 'rollenzuschnitt_richtung', value });
    return (await festpreis(s.admin, { ...a, zuschnittCm: 150 }, pilot)).ok;
  };
  assert.equal(await richtung('laengs'), true);
  for (const wert of ['Laengs', ' laengs', 'quer']) assert.equal(await richtung(wert), false, wert);
});
// Dieselbe Bestellung durch beide Seiten: Was der Dienst verkauft, muss das Control Center lesen koennen.
test('Rollenbundle: jede angelegte Form und Groesse liest das Control Center als Teppich', async () => {
  const formen = [['rechteck', 80, 150, 100], ['rechteck', 200, 300, 200], ['rund', 200, 200, 200], ['oval', 150, 240, 150]];
  for (const [form, w, l, zuschnittCm] of formen) {
    const s = rollenShop();
    s.d.quelle.metafields.nodes.push(...[FORMEN3, FEST49].flat());
    const r = await festpreis(s.admin, anfrage({ form, w, l, zuschnittCm }), pilot);
    assert.equal(r.ok, true, `${form} ${w} x ${l}: ${JSON.stringify(r)}`);
    const v = s.fp.variants.nodes[0];
    const menge = v.productVariantComponents.nodes[0].quantity;
    const fpSku = festpreisSku(v.sku);
    const feld = (key, value) => ({ namespace: 'custom', key, value });
    const quellen = new Map([
      ['E', { id: 'E', sku: v.sku, product: { id: 'P', handle: s.fp.handle } }],
      [fpSku.quellvarianteId, { id: fpSku.quellvarianteId, title: 'Sand', product: { title: 'Test',
        metafields: [feld('zuschnitt_von_rolle', 'bundle'), { namespace: 'service', key: 'einfass_basis', value: 'Rolle' }] } }]]);
    const li = rollenFestpreis({ id: 'L', quantity: menge, currentQuantity: menge, unfulfilledQuantity: menge,
      variant: { metafields: [feld('rollenbreite', '4')], product: { id: 'Rolle', metafields: [feld('max_roll_laenge_cm', '800')] } },
      lineItemGroup: { id: 'G', productId: 'P', variantId: 'E', variantSku: v.sku, quantity: 1,
        customAttributes: Object.entries(r.properties).map(([key, value]) => ({ key, value })) } }, quellen, 1);
    assert.equal(li.festpreis.quelleFehlt, false, `${form} ${w} x ${l}`);
    assert.equal(li.quantity, 1);
  }
});
test('Rollenbundle: abgebrochene Anlage wird beim naechsten Aufruf fertiggestellt', async () => {
  const s = rollenShop();
  const a = anfrage({ w: 80, l: 150, zuschnittCm: 100 });
  s.abbruch = true;
  await assert.rejects(festpreis(s.admin, a, pilot));
  assert.equal(s.fp.status, 'DRAFT');
  assert.equal(s.fp.publiziert, false);
  s.abbruch = false;
  assert.equal((await festpreis(s.admin, a, pilot)).variante, 77);
  assert.equal(s.writes.filter(w => w.includes('RollenEntwurf')).length, 1, 'kein zweites Produkt');
  // Ein schon veroeffentlichter Artikel ohne Bestandteil wird nie repariert, sondern abgelehnt.
  s.fp.variants.nodes[0].productVariantComponents = { nodes: [] };
  assert.equal((await festpreis(s.admin, a, pilot)).ok, false);
});

// Farbbild je Variante (Benutzer 2027-01-01): Der Warenkorb zeigte sonst die zuerst angefragte Farbe.
const medien = (id) => ({ nodes: id ? [{ id }] : [] });
const VORHANDEN = { produkt: { id: 'gid://shopify/Product/9', tags: [TAG] } };
function mitFarbe(farbe, create) {
  const m = adminMock(daten(), VORHANDEN);
  const versuche = [];
  return { versuche, rufe: m.rufe, admin: async (q, v) => {
    if (q.includes('query Farbbild(')) { m.rufe.push({ q, v }); if (farbe === 'fehler') throw new Error('admin graphql'); return { productVariant: farbe }; }
    if (!q.includes('BulkCreate')) return m.admin(q, v);
    versuche.push(v.v[0]);
    return create ? create(v.v[0], () => m.admin(q, v)) : m.admin(q, v);
  } };
}

test('festpreis(): neue Variante am vorhandenen Produkt bekommt das Bild ihrer Farbe, sonst das Titelbild, nie einen Bildtext', async () => {
  for (const [farbe, soll] of [
    [{ media: medien('M8'), product: { featuredMedia: { id: 'M1' } } }, 'M8'],
    [{ media: medien(), product: { featuredMedia: { id: 'M1' } } }, 'M1'],
    [{ media: medien(), product: { featuredMedia: null } }, undefined],
    [null, undefined],
    ['fehler', undefined], // Bildabfrage scheitert: Kauf laeuft weiter
  ]) {
    const m = mitFarbe(farbe);
    assert.equal((await festpreis(m.admin, anfrage(), OPT)).variante, 91);
    assert.deepEqual(m.versuche.map((x) => x.mediaId), [soll]);
    assert.equal(m.rufe.find((x) => x.q.includes('query Farbbild(')).v.v, 'gid://shopify/ProductVariant/7');
    assert.equal(JSON.stringify(m.rufe.filter((x) => x.q.includes('mutation'))).includes('"alt"'), false);
  }
});

test('festpreis(): ein Bildfehler haelt den Kauf nicht auf (Meldung oder Abbruch), nur ein zweiter Versuch ohne Bild', async () => {
  for (const art of ['meldung', 'abbruch', 'beide']) {
    const fehler = { productVariantsBulkCreate: { productVariants: [], userErrors: [{ message: 'Bild' }] } };
    const m = mitFarbe({ media: medien('M8') }, (v, echt) => {
      if (v.mediaId && art === 'abbruch') throw new Error('admin graphql');
      return v.mediaId || art === 'beide' ? fehler : echt();
    });
    const r = await festpreis(m.admin, anfrage(), OPT);
    assert.deepEqual(m.versuche.map((x) => [x.mediaId, x.price]), [['M8', '406.00'], [undefined, '406.00']], art);
    assert.deepEqual([r.ok, r.ok ? r.variante : r.grund], art === 'beide' ? [false, 'shopify-fehler'] : [true, 91], art);
  }
});

test('festpreis(): auch beim ersten Artikel eines Teppichs haelt ein Bildfehler den Kauf nicht auf (Codex-Review #3742, Runde 2)', async () => {
  for (const art of ['bild', 'beide', 'ohne-bild', 'abbruch']) {
    const m = adminMock(daten({ quelle: { featuredMedia: art === 'ohne-bild' ? null : { preview: { image: { url: 'https://cdn.example/a.jpg' } } } } }));
    const versuche = [];
    const admin = async (q, v) => {
      if (!q.includes('productSet')) return m.admin(q, v);
      versuche.push(v.i);
      if (art === 'abbruch') throw new Error('admin graphql');
      if (v.i.files || art !== 'bild') return { productSet: { product: null, userErrors: [{ message: 'Bild' }] } };
      return m.admin(q, v);
    };
    if (art === 'abbruch') {
      await assert.rejects(festpreis(admin, anfrage(), OPT));
      assert.equal(versuche.length, 1, 'nach einem Abbruch kein zweites Produkt');
      continue;
    }
    const r = await festpreis(admin, anfrage(), OPT);
    assert.deepEqual(versuche.map((i) => !!i.files), art === 'ohne-bild' ? [false] : [true, false], art);
    assert.ok(versuche.every((i) => i.variants[0].price === '406.00' && i.handle === 'fp-linguria-174'), art);
    assert.deepEqual([r.ok, r.ok ? r.variante : r.grund], art === 'bild' ? [true, 90] : [false, 'shopify-fehler'], art);
  }
});

function bilderAdmin({ fehler = '', quelle = undefined } = {}) {
  const mut = [];
  const fp = new Map([['V1', ['FP-7-R-200x300-K', null]], ['V2', ['FP-8-R-200x300-K', null]], ['V3', ['FP-8-R-100x300-K', 'M8']],
    ['V4', ['FP-8-R-100x200-K', 'M-alt']], ['V5', ['FP-99-R-100x200-K', null]], ['V6', ['irgendwas', null]]]);
  return { mut, admin: async (q, v) => {
    if (q.includes('tag:tp-festpreis')) return { products: { pageInfo: { hasNextPage: false }, nodes: [{ id: 'gid://shopify/Product/9', handle: 'fp-linguria-174', tags: [TAG], quelle: { value: 'linguria-174' } }] } };
    if (q.includes('query Daten')) return daten();
    if (q.includes('query Farbbilder')) return { quelle: quelle === undefined ? { featuredMedia: { id: 'M7' }, variants: { nodes: [
      { id: 'gid://shopify/ProductVariant/7', media: medien('M7') }, { id: 'gid://shopify/ProductVariant/8', media: medien('M8') }] } } : quelle };
    if (q.includes('query FestpreisBilder')) {
      if (fehler === 'lesen') throw new Error('admin graphql');
      return { product: { featuredMedia: { id: 'M7' }, variants: { pageInfo: { hasNextPage: false }, nodes: [...fp].map(([id, [sku, m]]) => ({ id, sku, media: medien(m) })) } } };
    }
    if (q.includes('variants(first: 100')) return { product: { variants: { pageInfo: { hasNextPage: false }, nodes: [{ id: 'V1', sku: 'FP-7-R-200x300-K', price: '300.00', compareAtPrice: null }] } } };
    mut.push(v.v);
    if (fehler === 'schreiben' && v.v.some((x) => x.mediaId)) throw new Error('admin 500');
    for (const x of v.v) if (x.mediaId && !(fehler === 'still' && x.id === 'V4')) fp.get(x.id)[1] = x.mediaId;
    return { productVariantsBulkUpdate: { userErrors: [] } };
  } };
}

test('neuSetzen(): setzt fehlende und veraltete Farbbilder, laesst richtige und Farben ohne Quelle in Ruhe', async () => {
  let x = bilderAdmin();
  const zeigen = await neuSetzen(x.admin, { heute: HEUTE });
  assert.deepEqual([zeigen.bilder, x.mut.length], [['FP-8-R-200x300-K', 'FP-8-R-100x200-K'], 0], 'ohne schreiben keine Mutation');
  x = bilderAdmin();
  const r = await neuSetzen(x.admin, { heute: HEUTE, schreiben: true, nurBilder: true });
  assert.deepEqual(x.mut, [[{ id: 'V2', mediaId: 'M8' }, { id: 'V4', mediaId: 'M8' }]], 'nur Bilder, kein Preis');
  assert.deepEqual([r.geaendert, r.bilder.length, r.bildFehler], [[], 2, []]);
  assert.deepEqual((await neuSetzen(x.admin, { heute: HEUTE, schreiben: true, nurBilder: true })).bilder, [], 'zweiter Lauf: nichts mehr zu tun');
  x = bilderAdmin({ quelle: null });
  assert.deepEqual([(await neuSetzen(x.admin, { heute: HEUTE, schreiben: true, nurBilder: true })).bilder, x.mut], [[], []], 'Quellprodukt weg');
});

test('neuSetzen(): Bildfehler halten die Preise nicht auf und werden gemeldet, auch wenn Shopify keinen Fehler nennt', async () => {
  for (const [fehler, meldung, bilder] of [
    ['schreiben', 'admin 500', []], ['lesen', 'admin graphql', []], ['still', '1 Variante(n) weiter mit falschem Bild', ['FP-8-R-200x300-K']],
  ]) {
    const x = bilderAdmin({ fehler });
    const r = await neuSetzen(x.admin, { heute: HEUTE, schreiben: true });
    assert.deepEqual(x.mut[0], [{ id: 'V1', price: '406.00', compareAtPrice: null }], `${fehler}: Preise zuerst`);
    assert.deepEqual([r.fehler, r.bilder, r.bildFehler], [[], bilder, [{ produkt: 'fp-linguria-174', meldung }]], fehler);
  }
});
