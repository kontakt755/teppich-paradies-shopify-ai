import test from 'node:test';
import assert from 'node:assert/strict';
import {
  argumente, jsonlZuProdukten, sammleMetaobjectGids, resolveMetaobjectReferenzen, loeseMetaobjekteAuf, STANDARD_ZIEL,
} from '../scripts/lexikon-export.mjs';

test('argumente: --jsonl ist ein gueltiger Weg neben --input/--live, --metaobjekte optional', () => {
  assert.deepEqual(argumente(['--jsonl', 'bulk.jsonl']), {
    input: null, ziel: STANDARD_ZIEL, live: false, jsonl: 'bulk.jsonl', metaobjekte: null, bulkQuery: false, hilfe: false,
  });
  const mit = argumente(['--jsonl', 'bulk.jsonl', '--metaobjekte', 'gids.json', '--ziel', 'x.json']);
  assert.equal(mit.jsonl, 'bulk.jsonl');
  assert.equal(mit.metaobjekte, 'gids.json');
  assert.equal(mit.ziel, 'x.json');
  assert.throws(() => argumente([]), /--input.*--live.*--jsonl/);
});

test('sammleMetaobjectGids findet Referenzen aus custom.* und einkauf.lieferant, ignoriert andere Namespaces', () => {
  const produkte = [
    {
      id: 'gid://shopify/Product/1', handle: 'a', variants: [],
      metafields: [
        { namespace: 'custom', key: 'zimmer', value: '["gid://shopify/Metaobject/1","gid://shopify/Metaobject/2"]', type: 'list.metaobject_reference' },
        { namespace: 'custom', key: 'fusbodenheizung', value: 'gid://shopify/Metaobject/3', type: 'metaobject_reference' },
        { namespace: 'custom', key: 'material', value: 'Wolle', type: 'single_line_text_field' },
        { namespace: 'einkauf', key: 'lieferant', value: 'gid://shopify/Metaobject/99', type: 'metaobject_reference' },
        { namespace: 'einkauf', key: 'artikelnummer', value: '123456', type: 'single_line_text_field' },
        { namespace: 'ops', key: 'irgendwas', value: 'gid://shopify/Metaobject/77', type: 'metaobject_reference' },
      ],
    },
    {
      id: 'gid://shopify/Product/2', handle: 'b',
      metafields: [],
      variants: [{ id: 'gid://shopify/ProductVariant/1', metafields: [
        { namespace: 'custom', key: 'zimmer', value: '["gid://shopify/Metaobject/2"]', type: 'list.metaobject_reference' },
      ] }],
    },
  ];
  const gids = sammleMetaobjectGids(produkte);
  assert.deepEqual([...gids].sort(), [
    'gid://shopify/Metaobject/1', 'gid://shopify/Metaobject/2', 'gid://shopify/Metaobject/3',
    'gid://shopify/Metaobject/99',
  ]);
});

test('resolveMetaobjectReferenzen ersetzt GIDs durch Anzeigenamen, laesst Unaufloesbares weg statt die ID zu zeigen', () => {
  const produkte = [{
    id: 'gid://shopify/Product/1', handle: 'a', variants: [],
    metafields: [
      { namespace: 'custom', key: 'zimmer', value: '["gid://shopify/Metaobject/1","gid://shopify/Metaobject/2","gid://shopify/Metaobject/404"]', type: 'list.metaobject_reference' },
      { namespace: 'custom', key: 'fusbodenheizung', value: 'gid://shopify/Metaobject/3', type: 'metaobject_reference' },
      { namespace: 'custom', key: 'nichtaufloesbar', value: 'gid://shopify/Metaobject/999', type: 'metaobject_reference' },
      { namespace: 'custom', key: 'material', value: 'Wolle', type: 'single_line_text_field' },
    ],
  }];
  const gidZuName = new Map([
    ['gid://shopify/Metaobject/1', 'Wohnzimmer'],
    ['gid://shopify/Metaobject/2', 'Schlafzimmer'],
    ['gid://shopify/Metaobject/3', 'Ja'],
  ]);
  resolveMetaobjectReferenzen(produkte, gidZuName);
  const custom = Object.fromEntries(produkte[0].metafields.map((mf) => [mf.key, mf.value]));
  assert.deepEqual(custom.zimmer, ['Wohnzimmer', 'Schlafzimmer'], '404 nicht aufloesbar - faellt aus der Liste, wird nicht als ID gezeigt');
  assert.equal(custom.fusbodenheizung, 'Ja');
  assert.equal(custom.nichtaufloesbar, null, 'komplett unaufloesbare Einzelreferenz wird null, nie die rohe ID');
  assert.equal(custom.material, 'Wolle', 'Text-Metafelder bleiben unangetastet');
});

test('loeseMetaobjekteAuf fragt in Batches ab und baut eine gid->Anzeigename-Map', async () => {
  const aufrufe = [];
  const execute = async (query, variables) => {
    aufrufe.push(variables.ids);
    return { nodes: variables.ids.map((id) => ({ id, displayName: `Name-${id.split('/').pop()}` })) };
  };
  const gids = Array.from({ length: 5 }, (_, i) => `gid://shopify/Metaobject/${i}`);
  const map = await loeseMetaobjekteAuf(execute, gids, { batchSize: 2 });
  assert.equal(aufrufe.length, 3, 'fuenf GIDs in Batches von zwei -> drei Aufrufe');
  assert.equal(map.get('gid://shopify/Metaobject/3'), 'Name-3');
  assert.equal(map.size, 5);
});

test('jsonlZuProdukten: Produkt, Variante, Metafeld mit einzeln aufgeloester Referenz (unveraendert)', () => {
  const zeilen = [
    { id: 'gid://shopify/Product/1', handle: 'a', title: 'A' },
    { id: 'gid://shopify/ProductVariant/1', __parentId: 'gid://shopify/Product/1', title: 'Default', sku: 'X-1' },
    {
      namespace: 'einkauf', key: 'muster_variante', value: 'gid://shopify/ProductVariant/9', type: 'variant_reference',
      __parentId: 'gid://shopify/ProductVariant/1',
      reference: { id: 'gid://shopify/ProductVariant/9', product: { handle: 'muster-a' } },
    },
  ];
  const { produkte } = jsonlZuProdukten(zeilen.map((z) => JSON.stringify(z)).join('\n'));
  assert.equal(produkte.length, 1);
  assert.equal(produkte[0].variants.length, 1);
  const mf = produkte[0].variants[0].metafields[0];
  assert.equal(mf.namespace, 'einkauf');
  assert.equal(mf.key, 'muster_variante');
  assert.deepEqual(mf.value, { id: 'gid://shopify/ProductVariant/9', product: { handle: 'muster-a' } });
});

test('jsonlZuProdukten behaelt das Metafeld-"type" (sammleMetaobjectGids/resolveMetaobjectReferenzen brauchen es)', () => {
  const zeilen = [
    { id: 'gid://shopify/Product/1', handle: 'a', title: 'A' },
    {
      namespace: 'custom', key: 'zimmer', value: '["gid://shopify/Metaobject/1"]', type: 'list.metaobject_reference',
      __parentId: 'gid://shopify/Product/1',
    },
  ];
  const { produkte } = jsonlZuProdukten(zeilen.map((z) => JSON.stringify(z)).join('\n'));
  assert.equal(produkte[0].metafields[0].type, 'list.metaobject_reference');
  assert.deepEqual(sammleMetaobjectGids(produkte), ['gid://shopify/Metaobject/1']);
});

test('Metaobjekt-Namen werden auch beim MCP-Weg (--input) aufgeloest', async () => {
  const { resolveMetaobjectReferenzen, standardMetaobjektDatei } = await import('../scripts/lexikon-export.mjs');
  assert.equal(standardMetaobjektDatei('/tmp/lexikon/produkte.json'), '/tmp/lexikon/metaobjekte.json');
  const produkte = [{
    handle: 'muster-produkt',
    metafields: [{ namespace: 'custom', key: 'zimmer', type: 'list.metaobject_reference', value: '["gid://shopify/Metaobject/1","gid://shopify/Metaobject/2"]' }],
    variants: [],
  }];
  resolveMetaobjectReferenzen(produkte, new Map([
    ['gid://shopify/Metaobject/1', 'Wohnzimmer'],
    ['gid://shopify/Metaobject/2', 'Flur'],
  ]));
  assert.deepEqual(produkte[0].metafields[0].value, ['Wohnzimmer', 'Flur']);
});

test('Massenabfrage: ohne templateSuffix, mit custom je Variante, per --bulk-query abrufbar', async () => {
  const { BULK_QUERY } = await import('../scripts/lexikon-export.mjs');
  assert.ok(!/templateSuffix/.test(BULK_QUERY), 'templateSuffix verfaelscht die Produktgruppe');
  assert.match(BULK_QUERY, /productType/);
  assert.match(BULK_QUERY, /custom: metafields\(namespace: "custom"/);
  assert.equal(argumente(['--bulk-query']).bulkQuery, true);
});

test('ladeLive fragt den Status ueber die ID der eigenen Operation ab und baut die Produkte', async (t) => {
  const { ladeLive } = await import('../scripts/lexikon-export.mjs');
  const alt = { fetch: globalThis.fetch, id: process.env.SHOPIFY_CLIENT_ID, secret: process.env.SHOPIFY_CLIENT_SECRET, token: process.env.SHOPIFY_ADMIN_TOKEN, datei: process.env.TP_ENV_LOCAL };
  t.after(() => {
    globalThis.fetch = alt.fetch;
    for (const [k, v] of [['SHOPIFY_CLIENT_ID', alt.id], ['SHOPIFY_CLIENT_SECRET', alt.secret], ['SHOPIFY_ADMIN_TOKEN', alt.token], ['TP_ENV_LOCAL', alt.datei]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  process.env.TP_ENV_LOCAL = '/nicht/vorhanden/.env.local';
  delete process.env.SHOPIFY_ADMIN_TOKEN;
  process.env.SHOPIFY_CLIENT_ID = 'cid';
  process.env.SHOPIFY_CLIENT_SECRET = 'geheim';
  const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const abfragen = [];
  const laeufe = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/admin/oauth/access_token')) return json({ access_token: 'tok', scope: 'read_products', expires_in: 86399 });
    if (String(url) === 'https://download.example/bilder.jsonl') {
      return { ok: true, status: 200, text: async () => [
        JSON.stringify({ id: 'gid://shopify/Product/1' }),
        JSON.stringify({ id: 'gid://shopify/MediaImage/5', __parentId: 'gid://shopify/Product/1', image: { url: 'https://cdn.example/5.jpg', altText: null } }),
      ].join('\n') };
    }
    if (String(url) === 'https://download.example/bulk.jsonl') {
      return { ok: true, status: 200, text: async () => [
        JSON.stringify({ id: 'gid://shopify/Product/1', handle: 'a', title: 'A', status: 'ACTIVE', productType: 'Klickvinyl' }),
        JSON.stringify({ id: 'gid://shopify/ProductVariant/11', title: 'Eiche', sku: 'S1', price: '10.00', __parentId: 'gid://shopify/Product/1' }),
      ].join('\n') };
    }
    const { query, variables } = JSON.parse(init.body);
    abfragen.push({ query, variables });
    if (/bulkOperationRunQuery/.test(query)) laeufe.push(variables.q);
    if (/bulkOperationRunQuery/.test(query)) return json({ data: { bulkOperationRunQuery: { bulkOperation: { id: 'gid://shopify/BulkOperation/7', status: 'CREATED' }, userErrors: [] } } });
    return json({ data: { node: { id: 'gid://shopify/BulkOperation/7', status: 'COMPLETED', url: laeufe.length > 1 ? 'https://download.example/bilder.jsonl' : 'https://download.example/bulk.jsonl' } } });
  };
  const roh = await ladeLive({ pollMs: 1 });
  assert.equal(roh.produkte.length, 1);
  assert.equal(roh.produkte[0].variants.length, 1);
  assert.equal(laeufe.length, 2);
  assert.equal(roh.produkte[0].media.nodes[0].url, 'https://cdn.example/5.jpg');
  assert.deepEqual(abfragen[1].variables, { id: 'gid://shopify/BulkOperation/7' });
  assert.ok(!/currentBulkOperation/.test(abfragen[1].query));
});


test('Lesende Lexikon-Abfrage und JSONL erhalten den öffentlichen Veröffentlichungsnachweis', async () => {
  const {BULK_QUERY}=await import('../scripts/lexikon-export.mjs');
  assert.match(BULK_QUERY,/id handle title status productType onlineStoreUrl/);
  const url='https://www.teppich-paradies.net/products/test-boden';
  const p=jsonlZuProdukten(JSON.stringify({id:'gid://shopify/Product/1',handle:'test-boden',title:'Testboden',status:'ACTIVE',onlineStoreUrl:url})).produkte[0];
  assert.equal(p.onlineStoreUrl,url);
  const {aufbereiten}=await import('../lib/lexikon.mjs');assert.equal(aufbereiten([p]).produkte[0].onlineStoreUrl,url);
});

test('jsonlZuProdukten: Produktbilder (MediaImage) landen als media in Shop-Reihenfolge, aufbereiten macht bilder daraus', async () => {
  const zeilen = [
    { id: 'gid://shopify/Product/1', handle: 'a', title: 'A', status: 'ACTIVE' },
    { id: 'gid://shopify/MediaImage/1', __parentId: 'gid://shopify/Product/1', image: { url: 'https://cdn.example/1.jpg', altText: 'Draufsicht' } },
    { id: 'gid://shopify/MediaImage/2', __parentId: 'gid://shopify/Product/1', image: { url: 'https://cdn.example/2.jpg', altText: null } },
  ];
  const { produkte } = jsonlZuProdukten(zeilen.map((z) => JSON.stringify(z)).join('\n'));
  assert.deepEqual(produkte[0].media.nodes.map((m) => m.url), ['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg']);
  const { aufbereiten } = await import('../lib/lexikon.mjs');
  const roh = { ...produkte[0], media: { nodes: produkte[0].media.nodes.map((m) => ({ image: { url: m.url, altText: m.altText } })) } };
  const [p] = aufbereiten({ produkte: [roh] }).produkte;
  assert.deepEqual(p.bilder, [{ url: 'https://cdn.example/1.jpg', alt: 'Draufsicht' }, { url: 'https://cdn.example/2.jpg', alt: null }]);
});

test('Bulk-Abfragen haben je hoechstens 5 Verbindungen (Shopify-Grenze)', async () => {
  const { BULK_QUERY, BILDER_QUERY } = await import('../scripts/lexikon-export.mjs');
  for (const q of [BULK_QUERY, BILDER_QUERY]) {
    const n = (q.match(/edges\s*\{/g) ?? []).length;
    assert.ok(n <= 5, `${n} Verbindungen, erlaubt sind 5`);
  }
  assert.ok(!/media\(/.test(BULK_QUERY), 'Bilder gehoeren in BILDER_QUERY');
  assert.match(BILDER_QUERY, /media\(first: 12\)/);
});

test('jsonlZuProdukten: Haupt- und Bilder-JSONL zusammen, Produktzeile der Bilder-Abfrage dupliziert nichts', () => {
  const haupt = [
    { id: 'gid://shopify/Product/1', handle: 'a' },
    { id: 'gid://shopify/ProductVariant/11', title: 'V', __parentId: 'gid://shopify/Product/1' },
  ];
  const bilder = [
    { id: 'gid://shopify/Product/1' },
    { id: 'gid://shopify/MediaImage/1', __parentId: 'gid://shopify/Product/1', image: { url: 'u1', altText: null } },
    { id: 'gid://shopify/MediaImage/2', __parentId: 'gid://shopify/Product/1', image: { url: 'u2', altText: null } },
  ];
  const { produkte } = jsonlZuProdukten([...haupt, ...bilder].map((z) => JSON.stringify(z)).join('\n'));
  assert.equal(produkte.length, 1);
  assert.equal(produkte[0].handle, 'a');
  assert.equal(produkte[0].variants.length, 1);
  assert.deepEqual(produkte[0].media.nodes.map((m) => m.url), ['u1', 'u2']);
});

test('aufbereiten liest die flache media-Form aus jsonlZuProdukten direkt (Live-Weg)', async () => {
  const { aufbereiten } = await import('../lib/lexikon.mjs');
  const { produkte } = jsonlZuProdukten([
    { id: 'gid://shopify/Product/1', handle: 'a' },
    { id: 'gid://shopify/MediaImage/1', __parentId: 'gid://shopify/Product/1', image: { url: 'u1', altText: 'x' } },
  ].map((z) => JSON.stringify(z)).join('\n'));
  assert.deepEqual(aufbereiten({ produkte }).produkte[0].bilder, [{ url: 'u1', alt: 'x' }]);
});

test('UVP fuer eBay: Vergleichspreis der Variante und preis.vergleich_ist_uvp kommen ins Lexikon, nur wenn vorhanden', async () => {
  const { aufbereiten } = await import('../lib/lexikon.mjs');
  const roh = (extra, variante) => ({
    id: 'gid://shopify/Product/1', handle: 'a', title: 'A', status: 'ACTIVE', productType: 'Teppichboden', metafields: [],
    variants: [{ id: 'gid://shopify/ProductVariant/1', title: 'x', price: '41.95', ...variante, metafields: [] }], ...extra,
  });
  const [mit] = aufbereiten({ produkte: [roh({ uvpFlag: { value: 'true' } }, { compareAtPrice: '63.99' })] }).produkte;
  assert.equal(mit.vergleichIstUvp, true);
  assert.equal(mit.varianten[0].vergleichspreis, 63.99);
  const [ohne] = aufbereiten({ produkte: [roh({}, { compareAtPrice: null })] }).produkte;
  assert.equal('vergleichIstUvp' in ohne, false);
  assert.equal('vergleichspreis' in ohne.varianten[0], false);
});
