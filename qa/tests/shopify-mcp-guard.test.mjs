/**
 * Haelt die Grenze in .claude/hooks/shopify-mcp-guard.mjs fest: Loeschen und
 * das Fallback-Theme sind gesperrt, freigegebene Datenpflege (Preise,
 * Metafelder, productSet, Veroeffentlichen) laeuft durch.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const hook = path.resolve(import.meta.dirname, '../../.claude/hooks/shopify-mcp-guard.mjs');
const { pruefe, istWegwerfTheme } = await import(hook);
const FALLBACK = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../../domains/shopify/live-theme.json'), 'utf8'),
).fallback.themeId;

/** Entscheidung des Hooks als Prozess: 'deny' oder null (durchgelassen). */
function entscheidung(toolInput, roh) {
  const res = spawnSync(process.execPath, [hook], {
    input: roh ?? JSON.stringify({ tool_name: 'mcp__x__graphql_mutation', tool_input: toolInput }),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `Hook brach ab: ${res.stderr}`);
  if (!res.stdout.trim()) return null;
  return JSON.parse(res.stdout).hookSpecificOutput.permissionDecision;
}

const gesperrt = (query, variables) => pruefe({ query, variables }) !== null;

test('Hook-Prozess: verweigert productDelete mit deny', () => {
  assert.equal(
    entscheidung({ query: 'mutation { productDelete(input: {id: "gid://shopify/Product/1"}) { deletedProductId } }' }),
    'deny',
  );
});

test('Hook-Prozess: laesst productUpdate durch', () => {
  assert.equal(
    entscheidung({ query: 'mutation { productUpdate(product: {id: "gid://shopify/Product/1", status: ARCHIVED}) { product { id } } }' }),
    null,
  );
});

test('Hook-Prozess: kaputter Input blockiert nicht', () => {
  assert.equal(entscheidung(null, 'kein json'), null);
  assert.equal(entscheidung(null, '{}'), null);
  assert.equal(entscheidung({ query: 42 }), null);
  assert.equal(entscheidung({ query: 'mutation { ((( kaputt' }), null);
});

test('Hook-Prozess: Begruendung nennt Hook und Mutation', () => {
  const res = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_input: { query: 'mutation { menuDelete(id: "gid://shopify/Menu/9") { deletedMenuId } }' } }),
    encoding: 'utf8',
  });
  const grund = JSON.parse(res.stdout).hookSpecificOutput.permissionDecisionReason;
  assert.match(grund, /shopify-mcp-guard\.mjs/);
  assert.match(grund, /menuDelete/);
});

test('themeDelete ist gesperrt, ausser fuer ein belegtes Wegwerf-Theme', () => {
  const nein = { wegwerf: () => false };
  const ja = { wegwerf: () => true };
  const q = 'mutation { themeDelete(id: "gid://shopify/OnlineStoreTheme/1") { deletedThemeId } }';
  assert.notEqual(pruefe({ query: q }, nein), null);
  assert.notEqual(pruefe({ query: 'mutation T($id: ID!) { themeDelete(id: $id) { deletedThemeId } }', variables: { id: 'gid://shopify/OnlineStoreTheme/1' } }, nein), null);
  assert.equal(pruefe({ query: q }, ja), null);
  assert.equal(pruefe({ query: 'mutation T($id: ID!) { themeDelete(id: $id) { deletedThemeId } }', variables: { id: 'gid://shopify/OnlineStoreTheme/1' } }, ja), null);
  // Fallback bleibt gesperrt, auch wenn die Pruefung "Wegwerf" sagen wuerde.
  assert.notEqual(pruefe({ query: `mutation { themeDelete(id: "gid://shopify/OnlineStoreTheme/${FALLBACK}") { deletedThemeId } }` }, ja), null);
});

test('istWegwerfTheme: nur unveroeffentlicht, "Wegwerf" im Namen, nicht in live-theme.json', () => {
  const themen = [
    { id: 11, name: 'Wegwerf Bewertungen', role: 'unpublished' },
    { id: 12, name: 'w375-handy-test (Wegwerf)', role: 'development' },
    { id: 13, name: 'Wegwerf live', role: 'live' },
    { id: 14, name: 'Arbeitstheme', role: 'unpublished' },
    { id: 15, name: 'Wegwerf, aber geschuetzt', role: 'unpublished' },
  ];
  const geschuetzt = new Set(['15']);
  const pruef = (id) => istWegwerfTheme(id, { themen, geschuetzt });
  assert.equal(pruef('gid://shopify/OnlineStoreTheme/11'), true);
  assert.equal(pruef('12'), true);
  assert.equal(pruef('gid://shopify/OnlineStoreTheme/13'), false);
  assert.equal(pruef('gid://shopify/OnlineStoreTheme/14'), false);
  assert.equal(pruef('gid://shopify/OnlineStoreTheme/15'), false);
  assert.equal(pruef('gid://shopify/OnlineStoreTheme/99'), false);
  // Themeliste nicht lesbar oder live-theme.json fehlt: gesperrt.
  assert.equal(istWegwerfTheme('11', { themen: () => null, geschuetzt }), false);
  assert.equal(istWegwerfTheme('11', { themen, geschuetzt: null }), false);
});

test('jede Mutation mit der Fallback-ID ist gesperrt', () => {
  const gid = `gid://shopify/OnlineStoreTheme/${FALLBACK}`;
  assert.ok(gesperrt(`mutation { themePublish(id: "${gid}") { theme { id } } }`));
  assert.ok(gesperrt('mutation P($id: ID!) { themePublish(id: $id) { theme { id } } }', { id: gid }));
  assert.ok(gesperrt('mutation U($id: ID!, $i: OnlineStoreThemeInput!) { themeUpdate(id: $id, input: $i) { theme { id } } }', { id: gid, i: { name: 'x' } }));
  assert.ok(gesperrt('mutation F($t: ID!, $f: [OnlineStoreThemeFilesUpsertFileInput!]!) { themeFilesUpsert(themeId: $t, files: $f) { upsertedThemeFiles { filename } } }', { t: gid, f: [] }));
  // Nackte Zahl genuegt.
  assert.ok(gesperrt(`mutation { themeUpdate(id: "gid://shopify/OnlineStoreTheme/${FALLBACK}", input: {name: "x"}) { theme { id } } }`));
});

test('Theme-Mutationen auf andere Themes laufen durch', () => {
  assert.equal(gesperrt('mutation { themeUpdate(id: "gid://shopify/OnlineStoreTheme/1", input: {name: "x"}) { theme { id } } }'), false);
  assert.equal(gesperrt('mutation F($t: ID!, $f: [OnlineStoreThemeFilesUpsertFileInput!]!) { themeFilesUpsert(themeId: $t, files: $f) { upsertedThemeFiles { filename } } }', {
    t: 'gid://shopify/OnlineStoreTheme/1',
    f: [{ filename: 'snippets/a.liquid', body: { type: 'TEXT', value: 'x' } }],
  }), false);
  // Eine laengere Zahl, die die Fallback-ID nur enthaelt, ist eine andere ID.
  assert.equal(gesperrt(`mutation { themeUpdate(id: "gid://shopify/OnlineStoreTheme/9${FALLBACK}", input: {name: "x"}) { theme { id } } }`), false);
});

test('Loeschmutationen mit IDs sind gesperrt', () => {
  for (const [query, variables] of [
    ['mutation { productDelete(input: {id: "gid://shopify/Product/1"}) { deletedProductId } }'],
    ['mutation { productDelete(input: {id: "gid://shopify/Product/1"}, synchronous: true) { deletedProductId } }'],
    ['mutation D($input: ProductDeleteInput!) { productDelete(input: $input) { deletedProductId } }', { input: { id: 'gid://shopify/Product/1' } }],
    ['mutation productDelete($id: ID!) { productDelete(input: {id: $id}) { deletedProductId } }', { id: 'gid://shopify/Product/1' }],
    ['mutation { productVariantsBulkDelete(productId: "gid://shopify/Product/1", variantsIds: ["gid://shopify/ProductVariant/2"]) { product { id } } }'],
    ['mutation V($p: ID!, $v: [ID!]!) { productVariantsBulkDelete(productId: $p, variantsIds: $v) { product { id } } }', { p: 'gid://shopify/Product/1', v: ['gid://shopify/ProductVariant/2', 'gid://shopify/ProductVariant/3'] }],
    ['mutation { collectionDelete(input: {id: "gid://shopify/Collection/1"}) { deletedCollectionId } }'],
    ['mutation { menuDelete(id: "gid://shopify/Menu/1") { deletedMenuId } }'],
    ['mutation { discountCodeDelete(id: "gid://shopify/DiscountCodeNode/1") { deletedCodeDiscountId } }'],
    ['mutation { fileDelete(fileIds: ["gid://shopify/MediaImage/1"]) { deletedFileIds } }'],
    ['mutation { alias: fileDelete(fileIds: "gid://shopify/MediaImage/1") { deletedFileIds } }'],
    // Hinter einer erlaubten Mutation in derselben Anfrage.
    ['mutation { metafieldsSet(metafields: []) { userErrors { message } } menuDelete(id: "gid://shopify/Menu/1") { deletedMenuId } }'],
    // Kommentare und Zeilenumbrueche aendern nichts.
    ['mutation {\n  # aufraeumen\n  productDelete(\n    input: { id: "gid://shopify/Product/1" }\n  ) { deletedProductId }\n}'],
  ]) {
    assert.ok(gesperrt(query, variables), query);
  }
});

test('Loeschmutationen ohne ID laufen durch', () => {
  assert.equal(gesperrt('mutation { fileDelete(fileIds: []) { deletedFileIds } }'), false);
  assert.equal(gesperrt('mutation V($p: ID!, $v: [ID!]!) { productVariantsBulkDelete(productId: $p, variantsIds: $v) { product { id } } }', { p: 'gid://shopify/Product/1', v: [] }), false);
});

test('freigegebene Datenpflege laeuft durch', () => {
  for (const [query, variables] of [
    ['mutation V($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { productVariants { id price } } }',
      { p: 'gid://shopify/Product/1', v: [{ id: 'gid://shopify/ProductVariant/2', price: '19.90', compareAtPrice: null }] }],
    ['mutation S($i: ProductSetInput!) { productSet(input: $i, synchronous: true) { product { id } } }', { i: { title: 'x' } }],
    ['mutation { productUpdate(product: {id: "gid://shopify/Product/1", status: ARCHIVED}) { product { id } } }'],
    ['mutation M($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { metafields { id } } }', { m: [{ ownerId: 'gid://shopify/Product/1', namespace: 'custom', key: 'a', type: 'single_line_text_field', value: 'b' }] }],
    ['mutation { publishablePublish(id: "gid://shopify/Product/1", input: [{publicationId: "gid://shopify/Publication/2"}]) { userErrors { message } } }'],
    // Felder der Antwort, die nur so heissen wie eine Loeschung, sind keine.
    ['mutation { productUpdate(product: {id: "gid://shopify/Product/1"}) { product { id } } }'],
  ]) {
    assert.equal(gesperrt(query, variables), false, query);
  }
});

test('unlesbare Argumente einer Loeschung: grob nach IDs gezaehlt', () => {
  // Unbalancierte Klammer im Argument: der Leser gibt auf, der Name bleibt.
  assert.ok(gesperrt('mutation { productDelete(input: {id: "gid://shopify/Product/1" ) { deletedProductId } }'));
});

test('Einmal-Ausnahme w-606: nur die gelisteten Varianten, nur bis zum Ablauf', () => {
  const vorher = new Date('2026-12-09T12:00:00Z');
  const nachher = new Date('2026-12-12T00:00:01Z');
  const q = (v) => `mutation { productVariantsBulkDelete(productId: "gid://shopify/Product/16128110002510", variantsIds: [${v.map((x) => `"gid://shopify/ProductVariant/${x}"`).join(', ')}]) { userErrors { message } } }`;
  const erlaubt = q(['61111866949966', '61111867081038']);
  assert.equal(pruefe({ query: erlaubt }, { fallbackId: null, jetzt: vorher }), null);
  // Abgelaufen: wieder gesperrt.
  assert.ok(pruefe({ query: erlaubt }, { fallbackId: null, jetzt: nachher }));
  // Eine fremde ID dazwischen: ganzer Aufruf gesperrt.
  assert.ok(pruefe({ query: q(['61111866949966', '61111867081039']) }, { fallbackId: null, jetzt: vorher }));
  // Andere Loeschmutation mit derselben Nummer: gesperrt.
  assert.ok(pruefe({ query: 'mutation { productDelete(input: {id: "gid://shopify/Product/61111866949966"}) { deletedProductId } }' }, { fallbackId: null, jetzt: vorher }));
});
