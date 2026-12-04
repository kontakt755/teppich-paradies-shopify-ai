// Kein Shopify: die Admin-Abfrage wird durch Attrappen ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  kategorienVon, zaehle, merkmal, entscheide, ladeProdukte, KATEGORIEN, PFLICHT_TAGE, SUCHE, MAX_SEITEN,
} from '../lib/auslauf-sammlungen-vorpruefung.mjs';
import { main } from '../scripts/auslauf-sammlungen-vorpruefung.mjs';
import { liesMerkzettel } from '../lib/ki-vorpruefung.mjs';

const JETZT = new Date('2026-12-07T05:00:00Z');
const vorTagen = t => new Date(JETZT.getTime() - t * 86_400_000).toISOString();
const P = (productType, ...tags) => ({ productType, tags });
const BODEN = P('Teppichboden', 'auslauf');
const FLIESE = P('Teppichboden', 'auslauf', 'art: teppichfliese');
const NACHMASS = P('Teppich nach Maß', 'auslauf');
const VINYL = P('Klickvinyl', 'auslauf');
const LINOLEUM = P('Linoleumboden', 'auslauf');

test('kategorienVon: Fliese ist Teppichboden nur am Tag, Vinyl nach "enthaelt vinyl", Teppich nach Mass', () => {
  assert.deepEqual(kategorienVon(BODEN), ['teppichboden']);
  assert.deepEqual(kategorienVon(FLIESE), ['teppichfliesen']);
  assert.deepEqual(kategorienVon(NACHMASS), ['teppich-nach-mass']);
  assert.deepEqual(kategorienVon(P('teppich nach mass', 'auslauf')), ['teppich-nach-mass']);
  assert.deepEqual(kategorienVon(P('PVC-Boden / Vinyl von der Rolle')), ['vinylboden']);
  assert.deepEqual(kategorienVon(P('Klebevinyl')), ['vinylboden']);
  assert.deepEqual(kategorienVon(LINOLEUM), []);
  assert.deepEqual(kategorienVon(P('Fußleiste', 'art: Teppichfliese')), ['teppichfliesen'], 'Tag ohne Beachtung der Gross-/Kleinschreibung');
  assert.deepEqual(kategorienVon({}), []);
});

test('zaehle: Zaehler, gefuellt, Auslaufware ohne Kategorie mit Produktarten', () => {
  const z = zaehle([BODEN, BODEN, FLIESE, LINOLEUM, P('Linoleumboden'), P('')]);
  assert.deepEqual(z.zaehler, { teppichboden: 2, 'teppich-nach-mass': 0, teppichfliesen: 1, vinylboden: 0 });
  assert.deepEqual(z.gefuellt, { teppichboden: true, 'teppich-nach-mass': false, teppichfliesen: true, vinylboden: false });
  assert.deepEqual(z.ohneKategorie, { anzahl: 3, arten: ['(ohne Produktart)', 'Linoleumboden'] });
  assert.equal(z.gesamt, 6);
});

const abgeglichen = (produkte, tage = 7) => ({ abgeglichen: { zeit: vorTagen(tage), daten: merkmal(zaehle(produkte)) } });

test('entscheide: gleiche Lage = NICHTS, auch wenn sich nur die Stueckzahl aendert', () => {
  const r = entscheide({ zettel: abgeglichen([BODEN, NACHMASS]), z: zaehle([BODEN, BODEN, BODEN, NACHMASS]), jetzt: JETZT });
  assert.equal(r.starten, false);
  assert.match(r.grund, /keine Kategorie wechselt zwischen leer und gefüllt \(Artikel je Kategorie 3\/1\/0\/0/);
});

test('entscheide: Kategorie wird gefuellt oder leer = START mit Namen', () => {
  const neu = entscheide({ zettel: abgeglichen([BODEN]), z: zaehle([BODEN, VINYL, VINYL]), jetzt: JETZT });
  assert.equal(neu.starten, true);
  assert.equal(neu.grund, 'Auslauf Vinylboden: jetzt 2 Artikel, war leer');
  assert.deepEqual(neu.daten.gefuellt.vinylboden, true);
  const weg = entscheide({ zettel: abgeglichen([BODEN, FLIESE]), z: zaehle([BODEN]), jetzt: JETZT });
  assert.equal(weg.grund, 'Auslauf Teppichfliesen: jetzt leer, war gefüllt');
});

test('entscheide: Auslaufware ohne Kategorie neu oder anders = START; unveraendert = NICHTS mit ACHTUNG-Hinweis', () => {
  const neu = entscheide({ zettel: abgeglichen([BODEN]), z: zaehle([BODEN, LINOLEUM]), jetzt: JETZT });
  assert.equal(neu.starten, true);
  assert.match(neu.grund, /ohne Kategorie geändert \(Produktarten: Linoleumboden\)/);
  const bekannt = entscheide({ zettel: abgeglichen([BODEN, LINOLEUM]), z: zaehle([BODEN, LINOLEUM, LINOLEUM]), jetzt: JETZT });
  assert.equal(bekannt.starten, false);
  assert.match(bekannt.grund, /ACHTUNG weiter offen: 2 Auslauf-Produkt\(e\) ohne Kategorie \(Linoleumboden\)/);
  const weg = entscheide({ zettel: abgeglichen([BODEN, LINOLEUM]), z: zaehle([BODEN]), jetzt: JETZT });
  assert.match(weg.grund, /Produktarten: keine mehr/);
});

test('entscheide: ohne vermerkten Lauf und nach 28 Tagen START', () => {
  assert.match(entscheide({ zettel: {}, z: zaehle([BODEN]), jetzt: JETZT }).grund, /noch kein abgeschlossener Lauf/);
  assert.equal(entscheide({ zettel: abgeglichen([BODEN], PFLICHT_TAGE - 1), z: zaehle([BODEN]), jetzt: JETZT }).starten, false);
  const alt = entscheide({ zettel: abgeglichen([BODEN], PFLICHT_TAGE + 1), z: zaehle([BODEN]), jetzt: JETZT });
  assert.equal(alt.starten, true);
  assert.match(alt.grund, /^Pflichtlauf/);
});

test('ladeProdukte: blaettert, Suche nur aktive Auslaufware, Fehler und zu viele Seiten werfen', async () => {
  const aufrufe = [];
  const seiten = [
    { products: { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [BODEN] } },
    { products: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [VINYL] } },
  ];
  const alle = await ladeProdukte(async (q, v) => { aufrufe.push(v); return seiten[aufrufe.length - 1]; });
  assert.equal(alle.length, 2);
  assert.deepEqual(aufrufe, [{ q: SUCHE, nach: null }, { q: SUCHE, nach: 'c1' }]);
  assert.equal(SUCHE, 'tag:auslauf AND status:active');
  await assert.rejects(ladeProdukte(async () => null), /Antwort ohne products/);
  await assert.rejects(ladeProdukte(async () => ({ products: { pageInfo: { hasNextPage: true, endCursor: 'x' }, nodes: [] } })), new RegExp(`mehr als ${MAX_SEITEN * 250}`));
});

test('Ablauf ueber main: START, --erledigt, NICHTS; Abfragefehler = START mit Fehlermerker', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-al-'));
  const env = { TP_PRIVAT_DIR: privat };
  const aus = [];
  const abfrageMit = produkte => async () => ({ products: { pageInfo: { hasNextPage: false }, nodes: produkte } });
  const lauf = (argv, produkte, tage) => main(argv, { env, jetzt: new Date(JETZT.getTime() + tage * 86_400_000), aus: t => aus.push(t), abfrage: abfrageMit(produkte) });
  await lauf([], [BODEN], 0);
  await lauf(['--erledigt'], [], 0);
  await lauf([], [BODEN, BODEN], 7);
  await lauf([], [BODEN, VINYL], 14);
  assert.deepEqual(aus, [
    'START: noch kein abgeschlossener Lauf vermerkt',
    'Vermerkt: Lauf abgeglichen.',
    'NICHTS: keine Kategorie wechselt zwischen leer und gefüllt (Artikel je Kategorie 2/0/0/0, letzter abgeschlossener Lauf vor 7 Tagen)',
    'START: Auslauf Vinylboden: jetzt 1 Artikel, war leer',
  ]);
  const fehler = [];
  await main([], { env, jetzt: JETZT, aus: t => fehler.push(t), abfrage: async () => { throw new Error('Shopify Admin API HTTP 401'); } });
  assert.match(fehler[0], /^START: Vorprüfung nicht möglich \(Shopify Admin API HTTP 401\)/);
  assert.equal(liesMerkzettel(privat, 'auslauf-sammlungen').fehler, true);
  assert.equal(KATEGORIEN.length, 4);
});
