#!/usr/bin/env node

/**
 * Prueft den Teppich-Schnappschuss und die Entwurfsgruppen vom September 2026.
 * Beide Dateien enthalten Lieferantendaten und liegen deshalb nur in der privaten Ablage
 * (domains/lieferanten/AUSGELAGERT.md). Exit 0 = in Ordnung, 1 = Fehler in den Daten,
 * 2 = Datei fehlt, nichts geprueft.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const ordner = path.join(privat, 'lieferantendaten/domains/lieferanten/teppiche');
const file = path.join(ordner, 'import-snapshot-2026-09.json');
const groupsFile = path.join(ordner, 'draft-product-groups-2026-09.json');

const fehlt = [file, groupsFile].filter((f) => !fs.existsSync(f));
if (fehlt.length) {
  console.error(`NICHT GEPRUEFT: ${fehlt.map((f) => path.basename(f)).join(', ')} fehlt unter ${ordner}. Siehe domains/lieferanten/AUSGELAGERT.md.`);
  process.exit(2);
}

const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
const fail = (message) => { console.error(`Import snapshot: ${message}`); process.exit(1); };

if (snapshot.write_status !== 'dry-run snapshot; no Shopify mutation') fail('unexpected write status');
if (snapshot.items.length !== 660) fail(`expected 660 items, found ${snapshot.items.length}`);
const sourceCounts = { base: 0, online: 0 };
const unitCounts = { stk: 0, 'm²': 0 };
const skus = new Set();
const eans = new Set();
let imageRows = 0;
let fixedSizeRows = 0;
let customSizeRows = 0;
let ambiguousCustomRows = 0;

for (const item of snapshot.items) {
  if (!(item.source in sourceCounts)) fail(`unknown source at ${item.source_row}`);
  sourceCounts[item.source]++;
  if (!(item.unit in unitCounts)) fail(`unknown unit for ${item.sku}`);
  unitCounts[item.unit]++;
  if (!item.sku || skus.has(item.sku)) fail(`duplicate or empty SKU ${item.sku}`);
  skus.add(item.sku);
  if (!/^\d{13}$/.test(item.ean) || eans.has(item.ean)) fail(`duplicate or invalid EAN ${item.ean}`);
  eans.add(item.ean);
  const digits = item.ean.slice(0, 12).split('').map(Number);
  const check = (10 - digits.reduce((sum, digit, index) => sum + digit * (index % 2 ? 3 : 1), 0) % 10) % 10;
  if (check !== Number(item.ean[12])) fail(`EAN check digit ${item.ean}`);
  if (!Number.isFinite(Number(item.price_eur)) || Number(item.price_eur) <= 0) fail(`price ${item.sku}`);
  const customSize = item.unit === 'm²' || /Wunschmaß/i.test(item.source_name);
  if (customSize) {
    customSizeRows++;
    if (item.unit === 'stk') ambiguousCustomRows++;
  } else {
    fixedSizeRows++;
    if (!Number(item.width_cm) || !Number(item.length_cm)) fail(`fixed-size dimensions ${item.sku}`);
  }
  if (!Object.hasOwn(snapshot.image_sets, item.image_set)) fail(`image set ${item.sku}`);
  if (snapshot.image_sets[item.image_set].length) imageRows++;
  if (Object.hasOwn(item, 'EK-Preis') || Object.hasOwn(item, 'purchase_price')) fail(`purchase price ${item.sku}`);
}

if (sourceCounts.base !== 512 || sourceCounts.online !== 148) fail('source counts');
if (unitCounts.stk !== 592 || unitCounts['m²'] !== 68) fail('unit counts');
if (fixedSizeRows !== 584 || customSizeRows !== 76 || ambiguousCustomRows !== 8) fail('size classification');
if (imageRows !== 58) fail(`image-covered rows ${imageRows}`);
const imageFiles = Object.values(snapshot.image_sets).flat();
if (imageFiles.length !== 379) fail(`image file references ${imageFiles.length}`);
for (const image of imageFiles) {
  if (path.isAbsolute(image) || image.split(/[\\/]/).includes('..')) fail(`unsafe image path ${image}`);
}

{
  const groups = JSON.parse(fs.readFileSync(groupsFile, 'utf8')).products;
  if (groups.length !== 76) fail(`product groups ${groups.length}`);
  const fixedSkus = new Set(snapshot.items.filter(item => item.unit === 'stk' && !/Wunschmaß/i.test(item.source_name)).map(item => item.sku));
  const groupedSkus = groups.flatMap(group => group.variant_skus);
  if (groupedSkus.length !== 584 || new Set(groupedSkus).size !== 584) fail('grouped variant count or duplicate');
  if (groupedSkus.some(sku => !fixedSkus.has(sku))) fail('unknown grouped SKU');
  if (groups.filter(group => group.existing_product_id).length !== 2) fail('existing product reuse');
  if (groups.filter(group => group.matched_image_count).length !== 8) fail('image-covered product groups');
  if (groups.some(group => group.status !== 'DRAFT' || group.publish !== false)) fail('group publication status');
}

console.log(JSON.stringify({ status: 'PASS', items: snapshot.items.length, sourceCounts, unitCounts, fixedSizeRows, customSizeRows, ambiguousCustomRows, imageRows, imageFiles: imageFiles.length, groupedProducts: 76 }));
