import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { katalogJsonl, katalogProdukte, katalogHash, pruefeUmfang, datei, metaZeilen, metaDatei, META_KOPF, vorbereiten, verifizierteEntnahmen, diagnoseZeilen, istRestvorlage } from '../scripts/feed-tnm-abruf.mjs';
import { bearbeitungstage } from '../../scripts/teppich-nach-mass-feed.mjs';

const seite = (nodes, endCursor = null) => ({ products: { pageInfo: { hasNextPage: Boolean(endCursor), endCursor }, nodes } });
const produkt = (id = 1, variants = [{ id: 'gid://shopify/ProductVariant/11', price: '0.85', compareAtPrice: null, availableForSale: true }]) => ({
  id: `gid://shopify/Product/${id}`, title: `P${id}`, productType: 'Teppich nach Maß', status: 'ACTIVE',
  updatedAt: '2026-10-23T10:00:00Z', onlineStoreUrl: `https://www.teppich-paradies.net/products/p${id}`,
  handle: `p${id}`, vendor: 'Teppich Paradies', description: 'Weich und dicht.',
  featuredMedia: { preview: { image: { url: 'https://cdn/p.jpg' } } },
  variants: { pageInfo: { hasNextPage: false }, nodes: variants },
});
const angebot = (id = '11') => ({ googleId: `shopify_ZZ_1_${id}`, metaId: id, itemGroupId: '1', handle: 'p1',
  title: 'P1 Sand, 80 x 150 cm', description: 'Weich. Beispielgroesse 80 x 150 cm.', availability: 'in_stock',
  price: '189.40 EUR', salePrice: '', link: `https://www.teppich-paradies.net/products/p1?variant=${id}&breite=80&laenge=150`,
  flaeche: '1.2 sqm', imageLink: 'https://cdn/p.jpg', brand: 'Teppich Paradies', farbe: 'Sand', endpreisCent: 18940 });
const vorher = 'id\tprice\nshopify_ZZ_1_11\t85.00 EUR\n';
const metaVorher = 'id\titem_group_id\n11\t1\n';
const erzeugt = (zeilen = [angebot()]) => ({ zeilen, pruefung: { format: 'tp-tnm-endpreis-v1', varianten: zeilen.length, zeilen: zeilen.length, ausgelassen: [] } });

test('vorhandener Proxy blaettert durch den kompletten Katalog mit Meta-/Aktualitaetsfeldern', async () => {
  const seiten = [seite([produkt()], 'c1'), seite([produkt(2, [{ id: 'gid://shopify/ProductVariant/21', price: '0.50' }])])];
  const aufrufe = [];
  const jsonl = await katalogJsonl({ execute: async (q, v) => { aufrufe.push(v.nach); assert.match(q, /updatedAt/); assert.match(q, /onlineStoreUrl/); return seiten.shift(); } });
  assert.deepEqual(aufrufe, [null, 'c1']);
  const ps = katalogProdukte(jsonl);
  assert.equal(ps.length, 2);
  assert.equal(ps[0].bild, 'https://cdn/p.jpg');
  assert.equal(ps[0].variants[0].id, 'gid://shopify/ProductVariant/11');
  assert.equal(ps[0].updatedAt, '2026-10-23T10:00:00Z');
});

test('Tagesjob: Lieferzeit in Wochen steht als Bearbeitungszeit in der Google-Datei, nicht in Meta', async () => {
  const p = { ...produkt(), lieferzeit: { value: 'ca. 4–6 Wochen (Fertigung beim Hersteller)' } };
  const proxy = { execute: async (q) => { assert.match(q, /lieferzeit: metafield/); return seite([p]); } };
  const r = await vorbereiten({ proxy, vorher, metaVorher, erzeugen: async (katalog) => erzeugt([{ ...angebot(), bearbeitung: bearbeitungstage(katalog[0].lieferzeit?.value) }]) });
  assert.match(r.google.split('\n')[1], /\tin_stock\t18\t26$/);
  assert.doesNotMatch(r.meta, /handling/);
});

test('Tagesjob: Die Produktvorlage kommt bis in den Katalog, sonst fehlt Wunschmass ohne Metafeld die Lieferzeit', async () => {
  const p = { ...produkt(), templateSuffix: 'wunschmass-fertig', lieferzeit: null };
  const proxy = { execute: async (q) => { assert.match(q, /\btemplateSuffix\b/); return seite([p]); } };
  const r = await vorbereiten({ proxy, vorher, metaVorher, erzeugen: async (katalog) => erzeugt([{ ...angebot(), bearbeitung: bearbeitungstage(katalog[0].lieferzeit?.value, katalog[0].templateSuffix) }]) });
  assert.match(r.google.split('\n')[1], /\tin_stock\t8\t10$/);
});

test('unvollstaendige API-Seiten und wiederholte Cursor brechen ab', async () => {
  await assert.rejects(katalogJsonl({ execute: async () => ({}) }), /keine products/);
  const p = produkt(); p.variants.pageInfo.hasNextPage = true;
  await assert.rejects(katalogJsonl({ execute: async () => seite([p]) }), /unvollstaendig/);
  await assert.rejects(katalogJsonl({ execute: async () => seite([], 'gleich') }), /Cursor/);
});

test('jede fehlende Vorher-ID braucht einen belegten Entnahmegrund, auch bei gleichbleibender Anzahl', () => {
  assert.throws(() => pruefeUmfang([], vorher), /Keine/);
  assert.throws(() => pruefeUmfang([['shopify_ZZ_1_12']], vorher), /fehlen/);
  assert.throws(() => pruefeUmfang([['shopify_ZZ_1_11'], ['shopify_ZZ_1_11']], vorher), /doppelte/);
  assert.doesNotThrow(() => pruefeUmfang([['shopify_ZZ_1_11'], ['shopify_ZZ_1_12']], vorher));
  assert.doesNotThrow(() => pruefeUmfang([['shopify_ZZ_1_12']], vorher, [{ variantId: 'gid://shopify/ProductVariant/11', status: 'ARCHIVED' }]));
});

test('Meta bleibt zwoelfspaltiger Vollkatalog mit unveraenderten IDs, Bild, Zustand und Beispiel-Endpreis', () => {
  const a = angebot(); a.availability = 'out_of_stock';
  const rows = metaZeilen([a]);
  const m = Object.fromEntries(META_KOPF.map((k, i) => [k, rows[0][i]]));
  assert.deepEqual(META_KOPF, ['id', 'item_group_id', 'title', 'description', 'availability', 'condition', 'price', 'sale_price', 'link', 'image_link', 'brand', 'color']);
  assert.equal(m.id, '11'); assert.equal(m.item_group_id, '1');
  assert.equal(m.price, '189.40 EUR'); assert.equal(m.sale_price, '');
  assert.equal(m.availability, 'out of stock'); assert.equal(m.condition, 'new');
  assert.equal(m.image_link, 'https://cdn/p.jpg'); assert.equal(m.brand, 'Teppich Paradies');
  assert.equal(m.color, 'Sand'); assert.match(m.description, /Beispielgroesse/);
  assert.match(m.link, /breite=80&laenge=150/);
  assert.equal(metaDatei(rows).split('\n')[0], META_KOPF.join('\t'));
  assert.equal(datei([['id']]).split('\n')[0], 'id\ttitle\tprice\tsale_price\tlink\tunit_pricing_measure\tunit_pricing_base_measure\tfree_shipping_threshold\tavailability\tmin_handling_time\tmax_handling_time');
});

test('Endpreis- und Meta-Datei kommen aus einem geprueften Snapshot; Aktionsende leert sale_price', async () => {
  const proxy = { execute: async () => seite([produkt()]) };
  const r = await vorbereiten({ proxy, vorher, metaVorher, erzeugen: async () => erzeugt() });
  assert.match(r.google, /189\.40 EUR\t\thttps/);
  assert.match(r.meta, /189\.40 EUR\t\thttps/);
  assert.equal(r.pruefung.entnahmen.length, 0);
  assert.equal(r.pruefung.vorherGoogle, 1);
  assert.match(r.pruefung.katalogHash, /^[a-f0-9]{64}$/);
});

test('eine ungueltige/fehlende Zeile verhindert die gesamte Vorbereitung', async () => {
  const proxy = { execute: async () => seite([produkt()]) };
  await assert.rejects(vorbereiten({ proxy, vorher, metaVorher, erzeugen: async () => ({ zeilen: [], pruefung: { varianten: 1, ausgelassen: [{ grund: 'stale' }] } }) }), /keine Feeddatei ersetzt/);
});

test('CI-Diagnose zeigt hoechstens zehn oeffentliche Zuordnungen und behaelt alle Gruende im Protokoll', () => {
  const pruefung = { ausgelassen: Array.from({ length: 122 }, (_, i) => ({
    handle: `p${i}`, variante: String(i + 1), grund: 'JSON-LD stimmt nicht\n::warning::kein Befehl',
    farbe: 'Sand', interneRohdaten: 'nie-ins-log',
  })) };
  const zeilen = diagnoseZeilen(pruefung);
  assert.equal(zeilen.length, 10);
  assert.equal(pruefung.ausgelassen.length, 122);
  assert.deepEqual(JSON.parse(zeilen[0].slice('TNM-Pruefung: '.length)), {
    handle: 'p0', variante: '1', grund: 'JSON-LD stimmt nicht\n::warning::kein Befehl',
  });
  assert.ok(zeilen.every((z) => !z.includes('\n') && !z.includes('nie-ins-log') && !z.includes('farbe')));
  assert.deepEqual(diagnoseZeilen({ ausgelassen: [] }), []);
});

test('Katalogaenderung waehrend des Abrufs wird erkannt', async () => {
  let calls = 0;
  const proxy = { execute: async () => { const p = produkt(); if (calls++) p.updatedAt = '2026-10-23T10:01:00Z'; return seite([p]); } };
  await assert.rejects(vorbereiten({ proxy, vorher, metaVorher, erzeugen: async () => erzeugt() }), /waehrend der Erzeugung/);
  const a = await katalogJsonl({ execute: async () => seite([produkt()]) });
  assert.equal(katalogHash(a), katalogHash(a.split('\n').reverse().join('\n')));
});

test('archivierte, Entwurfs-, geloeschte und umklassifizierte Varianten duerfen dokumentiert entfallen', async () => {
  const ids = [1, 2, 3, 4].map((id) => `gid://shopify/ProductVariant/${id}`);
  const nodes = ids.map((id, i) => i === 2 ? null : ({ id, product: { id: 'gid://shopify/Product/1', status: i === 0 ? 'ARCHIVED' : i === 1 ? 'DRAFT' : 'ACTIVE', productType: i === 3 ? 'Teppichboden' : 'Teppich nach Maß' } }));
  const r = await verifizierteEntnahmen({ execute: async () => ({ nodes }) }, ids);
  assert.deepEqual(r.map((e) => e.status), ['ARCHIVED', 'DRAFT', 'DELETED', 'NOT_TNM']);
  await assert.rejects(verifizierteEntnahmen({ execute: async () => ({ nodes: [{ id: ids[0], product: { status: 'ACTIVE', productType: 'Teppich nach Maß' } }] }) }, [ids[0]]), /aktiver Teppich/);
  await assert.rejects(verifizierteEntnahmen({ execute: async () => ({ nodes: [] }) }, [ids[0]]), /unvollstaendige/);
});

test('auf UNLISTED gesetzter Teppich nach Mass ist eine belegte Entnahme, ein unbekannter Status nicht', async () => {
  const id = 'gid://shopify/ProductVariant/12';
  const antwort = (status) => ({ execute: async () => ({ nodes: [{ id, product: { id: 'gid://shopify/Product/9', status, productType: 'Teppich nach Maß', handle: 'wunschteppich' } }] }) });
  const r = await verifizierteEntnahmen(antwort('UNLISTED'), [id]);
  assert.deepEqual(r, [{ variantId: id, productId: 'gid://shopify/Product/9', status: 'UNLISTED' }]);
  assert.doesNotThrow(() => pruefeUmfang([['shopify_ZZ_1_11']], 'id\nshopify_ZZ_1_11\nshopify_ZZ_1_12\n', r));
  await assert.rejects(verifizierteEntnahmen(antwort('IRGENDWAS'), [id]), /fehlt im neuen Feed/);
});

test('belegte Entnahme verhindert keinen spaeteren erfolgreichen Tageslauf', async () => {
  const previous = `${vorher}shopify_ZZ_1_12\t85.00 EUR\n`;
  const previousMeta = `${metaVorher}12\t1\n`;
  const proxy = { execute: async (q, v) => q.includes('TnmEntnahmen') ? { nodes: v.ids.map((id) => ({ id, product: { id: 'gid://shopify/Product/1', status: 'ARCHIVED', productType: 'Teppich nach Maß' } })) } : seite([produkt()]) };
  const r = await vorbereiten({ proxy, vorher: previous, metaVorher: previousMeta, erzeugen: async () => erzeugt() });
  assert.equal(r.pruefung.entnahmen.length, 1);
  assert.equal(r.pruefung.entnahmen[0].variantId, 'gid://shopify/ProductVariant/12');
});

test('veralteter m2-CLI kann keine produktive Endpreisdatei ueberschreiben', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tp-feed-test-'));
  const out = path.join(dir, 'tp-tnm-preise.txt');
  try {
    writeFileSync(out, 'bekannter Endpreis');
    const r = spawnSync(process.execPath, ['operations/scripts/feed-titel.mjs', '--tnm-aus', out], { encoding: 'utf8' });
    assert.equal(r.status, 2); assert.match(r.stderr, /deaktiviert/);
    assert.equal(readFileSync(out, 'utf8'), 'bekannter Endpreis');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('der eine bestehende Workflow nutzt Proxy-Entry und veroeffentlicht beide Quellen samt Manifest', () => {
  const yml = readFileSync(new URL('../../.github/workflows/feed-tnm-preise.yml', import.meta.url), 'utf8');
  assert.match(yml, /shopify-oauth\.mjs --grant client-credentials/);
  assert.match(yml, /node operations\/scripts\/feed-tnm-abruf\.mjs.*--pruefung tp-tnm-pruefung\.json/);
  assert.match(yml, /git add tp-tnm-preise\.txt tp-tnm-meta\.tsv tp-tnm-pruefung\.json/);
  assert.match(yml, /name: Vollstaendiges Pruefprotokoll sichern\n\s+if: always\(\)\n\s+uses: actions\/upload-artifact@v\d+/);
  assert.match(yml, /path: tp-tnm-pruefung\.json\n\s+if-no-files-found: warn\n\s+retention-days: 7/);
  // Alle drei Jobs (TNM, nach Mass w-331, Grundpreis) veroeffentlichen nur nach einem gruenen Lauf.
  const stufen = yml.split('- name: Auf feed-daten veroeffentlichen').slice(1).map((t) => t.split('\n\n')[0]);
  assert.equal(stufen.length, 3);
  for (const stufe of stufen) assert.doesNotMatch(stufe, /if: always\(\)|if: failure\(\)/);
  assert.doesNotMatch(yml, /shopify store execute|tnmPreisZeilen|erster Lauf/);
});

test('Restvorlagen fehlen im Katalog und blockieren den Lauf nicht, auch wenn sie sich aendern', async () => {
  let zaehler = 0;
  const rest = () => ({ ...produkt(9), handle: 'restvorlage-tpr0095-raummass', updatedAt: new Date(zaehler++).toISOString() });
  const normal = produkt();
  let gesehen;
  const r = await vorbereiten({
    proxy: { execute: async () => seite([normal, rest()]) }, vorher, metaVorher,
    erzeugen: async (katalog) => { gesehen = katalog.map((p) => p.handle); return erzeugt(); },
  });
  assert.equal(gesehen.includes('restvorlage-tpr0095-raummass'), false);
  assert.equal(r.pruefung.ausgelassen.length, 0);
  assert.ok(zaehler >= 2, 'Restvorlage hat sich zwischen den Abrufen geaendert');
});

test('nur der exakte Handle-Anfang zaehlt: aehnliche Produkte bleiben streng geprueft', async () => {
  assert.equal(istRestvorlage({ handle: 'restvorlage-tpr0095-raummass' }), true);
  for (const handle of ['meine-restvorlage-x', 'restvorlagen-x', 'restvorlage', undefined]) assert.equal(istRestvorlage({ handle }), false);
  const aehnlich = { ...produkt(), handle: 'meine-restvorlage-x' };
  const jsonl = await katalogJsonl({ execute: async () => seite([aehnlich]) });
  assert.equal(katalogProdukte(jsonl)[0].handle, 'meine-restvorlage-x');
  await assert.rejects(vorbereiten({
    proxy: { execute: async () => seite([aehnlich]) }, vorher, metaVorher,
    erzeugen: async () => ({ zeilen: [], pruefung: { varianten: 1, ausgelassen: [{ handle: 'meine-restvorlage-x', grund: 'keine Beispielgroesse' }] } }),
  }), /keine Feeddatei ersetzt/);
});

test('eine frueher gefuehrte aktive Restvorlage darf als belegte Entnahme entfallen, andere aktive Produkte nicht', async () => {
  const antwort = (handle) => ({ execute: async () => ({ nodes: [{ id: 'gid://shopify/ProductVariant/12', product: { id: 'gid://shopify/Product/9', status: 'ACTIVE', productType: 'Teppich nach Maß', handle } }] }) });
  const r = await verifizierteEntnahmen(antwort('restvorlage-tpr0095-raummass'), ['gid://shopify/ProductVariant/12']);
  assert.equal(r[0].status, 'RESTVORLAGE');
  await assert.rejects(verifizierteEntnahmen(antwort('wunschteppich'), ['gid://shopify/ProductVariant/12']), /aktiver Teppich nach Mass fehlt/);
});

test('Fehllauf meldet sich in einem Issue: eigener Job, nur bei failure, offenes wird wiederverwendet', () => {
  const yml = readFileSync(new URL('../../.github/workflows/feed-tnm-preise.yml', import.meta.url), 'utf8');
  const alarm = yml.slice(yml.indexOf('\n  alarm:'));
  assert.match(alarm, /needs: \[preise, nachmass, grundpreis\]\n\s+if: \$\{\{ failure\(\) \}\}/);
  assert.match(alarm, /permissions:\n\s+issues: write/);
  assert.match(alarm, /gh issue list --state open/);
  assert.ok(alarm.indexOf('gh issue comment') < alarm.indexOf('gh issue create'), 'erst wiederverwenden, dann anlegen');
});

test('Entnahme: Produkt nur mit Rundformen darf aus dem Feed fallen, andere aktive weiter nicht (#2929)', async () => {
  const ids = ['gid://shopify/ProductVariant/12'];
  const antwort = { execute: async () => ({ nodes: [{ id: ids[0], product: { id: 'gid://shopify/Product/7', status: 'ACTIVE', productType: 'Teppich nach Maß', handle: 'rundmotiv-teppich-nach-mass' } }] }) };
  const r = await verifizierteEntnahmen(antwort, ids, { ohneRechteck: [{ handle: 'rundmotiv-teppich-nach-mass', varianten: 1 }] });
  assert.deepEqual(r.map((x) => x.status), ['OHNE_RECHTECK']);
  await assert.rejects(verifizierteEntnahmen(antwort, ids, { ohneRechteck: [{ handle: 'anderer', varianten: 1 }] }), /aktiver Teppich nach Mass fehlt/);
});
