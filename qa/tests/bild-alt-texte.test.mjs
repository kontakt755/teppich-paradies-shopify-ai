import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { argumente, ansichtFuer, bauePakete, farbeImTitel, leseJsonl, main, plane, rueckwegFuer } from '../../scripts/bild-alt-texte.mjs';

const P = 'gid://shopify/Product/1';
const cdn = (n) => `https://cdn.shopify.com/s/files/1/x/files/${n}?v=1`;
const bild = (id, datei, alt) => ({ id: `gid://shopify/MediaImage/${id}`, mediaContentType: 'IMAGE', alt, image: { url: cdn(datei) }, __parentId: P });
const variante = (id, farbe, datei) => ({ id: `gid://shopify/ProductVariant/${id}`, selectedOptions: [{ name: 'Farbe', value: farbe }, { name: 'Groesse', value: '80x150' }], image: datei ? { url: cdn(datei) } : null, __parentId: P });
const jsonl = (zeilen) => zeilen.map((z) => JSON.stringify(z)).join('\n');
const TITEL = 'Nova 1202 Wohnteppich';

const beispiel = () => jsonl([
  { id: P, handle: 'nova', title: TITEL },
  bild(1, '12405.jpg', TITEL), // Variantenbild Gruen
  bild(2, 'nova_gruen_raum_01.jpg', TITEL), // Raumbild laut Namensschema, ungebunden
  bild(3, '9999.jpg', TITEL), // nichts belegt
  bild(4, '7777.jpg', 'Nova 1202 Wohnteppich | Farbe: Grün'), // schon gut, kein Kandidat
  bild(5, 'mehr.jpg', TITEL), // zwei Farben am selben Bild
  variante(11, 'Grün', '12405.jpg'),
  variante(12, 'Grün', '12405.jpg'),
  variante(13, 'Blau', 'mehr.jpg'),
  variante(14, 'Rot', 'mehr.jpg'),
]);

test('plane: Farbe nur aus der Variante, die das Bild traegt; Ansicht nur aus dem Dateinamen', () => {
  const plan = plane(leseJsonl(beispiel()));
  assert.equal(plan.zaehlung.bilderAltGleichTitel, 4);
  assert.deepEqual(plan.setzen.map((e) => [e.mediaId.split('/').pop(), e.neu]), [
    ['1', `${TITEL} | Farbe: Grün`],
    ['2', `${TITEL} | Raumbild`],
  ]);
  assert.match(plan.setzen[0].beleg, /2 Variante\(n\), Option Farbe = Grün/);
  assert.match(plan.setzen[1].beleg, /Dateiname nova_gruen_raum_01\.jpg/);
  const offen = Object.fromEntries(plan.offen.map((o) => [o.mediaId.split('/').pop(), o.grund]));
  assert.match(offen['3'], /an keine Variante gebunden/);
  assert.match(offen['5'], /mehrere Farben/);
});

test('Farbe im Titel wird nicht wiederholt (auch mit Farbcode)', () => {
  assert.equal(farbeImTitel('Vallora Salbeigrün Teppichboden', 'Salbeigrün (081)'), true);
  assert.equal(farbeImTitel('Nova 1202 Green', 'Grün'), false);
});

test('ansichtFuer erfindet nichts', () => {
  assert.equal(ansichtFuer(cdn('12405.jpg')).ansicht, '');
  assert.equal(ansichtFuer(cdn('produkt-detail-01.jpg')).ansicht, 'Detailansicht');
  assert.equal(ansichtFuer(cdn('x_y_raumki_01.jpg')).ansicht, 'Raumbild (KI-generiert)');
});

test('Pakete und Rueckweg', () => {
  const setzen = [{ mediaId: 'gid://shopify/MediaImage/1', alt: 'A "x"', neu: 'B' }];
  assert.deepEqual(rueckwegFuer(setzen), [{ mediaId: 'gid://shopify/MediaImage/1', alt: 'A "x"', statt: 'B' }]);
  const [p] = bauePakete(rueckwegFuer(setzen));
  assert.match(p, /fileUpdate\(files:\[\{id:"gid:\/\/shopify\/MediaImage\/1",alt:"A \\"x\\""\}\]\)/);
  assert.equal(bauePakete(Array.from({ length: 26 }, (_, i) => ({ mediaId: `m${i}`, alt: 'a' }))).length, 2);
});

test('argumente: Schreiben ist aus und nie mit einem alten Export', () => {
  assert.equal(argumente([]).schreiben, false);
  assert.throws(() => argumente(['--jsonl', 'x.jsonl', '--schreiben']), /schliessen sich aus/);
  assert.throws(() => argumente(['--unbekannt']), /Unbekanntes Argument/);
});

test('main ohne --schreiben legt Plan, CSV, offen und Rueckweg ab und schreibt nichts', async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-alt-'));
  const exportDatei = path.join(ordner, 'export.jsonl');
  fs.writeFileSync(exportDatei, beispiel());
  const ziel = path.join(ordner, 'lauf');
  let geschrieben = 0;
  const zugang = { art: 'test', frage: async () => ({}), schreibe: async () => { geschrieben += 1; return {}; } };
  const code = await main(['--jsonl', exportDatei, '--ziel', ziel], { aus: () => {}, zugang });
  assert.equal(code, 0);
  assert.equal(geschrieben, 0);
  for (const f of ['plan.json', 'plan.csv', 'offen.json', 'rueckweg.json']) assert.ok(fs.existsSync(path.join(ziel, f)), f);
  assert.equal(JSON.parse(fs.readFileSync(path.join(ziel, 'rueckweg.json'), 'utf8'))[0].alt, TITEL);
  fs.rmSync(ordner, { recursive: true, force: true });
});
