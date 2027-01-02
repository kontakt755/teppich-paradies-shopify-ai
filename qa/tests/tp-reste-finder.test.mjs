// Reste-Finder (sections/tp-reste-finder.liquid): zeigt nur Rollen, die reichen,
// und nennt denselben Preis wie Rollenrechner und Kettel-Konfigurator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const lies = (d) => readFileSync(new URL('../../' + d, import.meta.url), 'utf8');
const ctx = vm.createContext({ URLSearchParams });
for (const d of ['tp-raummass', 'tp-masstepich-rechnung', 'tp-reste-finder']) vm.runInContext(lies(`assets/${d}.js`), ctx);
const { TPResteFinder: RF, TPRaummass: RM, TPMass: M } = ctx;

const rolle = (o = {}) => ({ id: 1, url: '/products/a', breite: 400, rest: 2000, max: 2000, min: 100, preis: 2995, uvp: 4995, aktion: 0, material: 'Polyamid', ...o });
const kettel = (o = {}) => ({ basis: 1, url: '/products/k', max_b: 400, max_l: 700, min: 50, preis: 40, mindest: 12900, kante_inkl: false, promille: 0, service: false, ...o });

test('Boden: volle Rollenbreite, 10 cm Zugabe auf die Laenge, volle m²', () => {
  const [t] = RF.boden([rolle()], 350, 420, RM);
  // 420 cm passt nicht quer in 400 cm; 350 quer, 430 lang = 17,2 -> 18 m²
  assert.deepEqual([t.breite, t.laenge, t.qm, t.summe], [400, 430, 18, 18 * 2995]);
  assert.equal(t.ersparnis, 18 * 2000);
  assert.equal(t.url, '/products/a?tp_raum_b=350&tp_raum_l=420');
});

test('Boden: gedreht, wenn es guenstiger ist, und nie laenger als der Rest', () => {
  assert.equal(RF.boden([rolle()], 300, 390, RM)[0].laenge, 310);
  assert.equal(RF.boden([rolle({ max: 400, rest: 400 })], 350, 420, RM).length, 0);
  // Raum passt, nur die Zugabe nicht mehr: gekuerzt statt gestrichen
  assert.equal(RF.boden([rolle({ max: 425, rest: 425 })], 350, 420, RM)[0].laenge, 425);
  assert.equal(RF.boden([rolle()], 450, 520, RM).length, 0, 'breiter als die Rolle: kein Treffer, keine Naht');
  assert.equal(RF.boden([rolle({ breite: 500 })], 450, 520, RM).length, 1);
});

test('Boden: Aktion je m² auf den Cent abgerundet, ohne UVP keine Ersparnis', () => {
  const [t] = RF.boden([rolle({ aktion: 15, uvp: 0 })], 350, 390, RM);
  assert.equal(t.summe, t.qm * (2995 - 449));
  assert.equal(t.ersparnis, 0);
});

test('Teppich: 2 x 3 m kostet 430 Euro wie im Konfigurator (Live-Test 29.10.2026)', () => {
  const [t] = RF.teppich([rolle()], [kettel()], 19, 200, 300, M);
  assert.equal(t.summe, 43000);
  assert.equal(t.url, '/products/k?breite=200&laenge=300&form=rechteck');
});

test('Teppich: dreht passend, haelt Rest und Hoechstmass ein, braucht das Kettelprodukt', () => {
  const [t] = RF.teppich([rolle()], [kettel()], 19, 450, 300, M);
  assert.deepEqual([t.breite, t.laenge], [300, 450]);
  assert.equal(RF.teppich([rolle({ rest: 250 })], [kettel()], 19, 300, 390, M).length, 0);
  assert.equal(RF.teppich([rolle()], [kettel()], 19, 300, 750, M).length, 0);
  assert.equal(RF.teppich([rolle()], [], 19, 200, 300, M).length, 0);
});

test('Sortierung: Preis, Abstand zur UVP, Restlaenge', () => {
  const treffer = RF.boden([
    rolle({ id: 1, preis: 3000, uvp: 4000, rest: 900 }),
    rolle({ id: 2, preis: 3500, uvp: 7000, rest: 1200 }),
    rolle({ id: 3, preis: 2500, uvp: 0, rest: 3000 }),
  ], 300, 390, RM);
  const ids = (nach) => RF.sortiere(treffer, nach).map((t) => t.rolle.id).join();
  assert.equal(ids('preis'), '3,1,2');
  assert.equal(ids('vorteil'), '2,1,3');
  assert.equal(ids('rest'), '3,2,1');
});

test('Section liest nur gesicherten Bestand und belegte UVP, Finder steht vor dem Raster', () => {
  const s = lies('sections/tp-reste-finder.liquid');
  assert.match(s, /render 'tp-rollenrest', product: p/);
  assert.match(s, /render 'tp-rabatt-sichtbar', product: p/);
  assert.match(s, /if trf_uvp_aktion == 'uvp' and trf_v\.compare_at_price/);
  const t = lies('templates/collection.sonderposten.json');
  const d = JSON.parse(t.slice(t.indexOf('*/') + 2));
  assert.ok(d.order.indexOf('tp_reste_finder') < d.order.indexOf('main'));
});
