import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { letzteBestellung, pruefeLuecke, merkPfad } from '../lib/bestellluecke.mjs';
import { main, TITEL_LUECKE } from '../scripts/datenstand-pruefen.mjs';

const JETZT = new Date('2026-11-18T10:00:00Z'); // Mittwoch, 11 Uhr in Berlin
const vorStd = (h, jetzt = JETZT) => new Date(jetzt.getTime() - h * 3_600_000).toISOString();
const web = (h, mehr = {}) => ({ sourceName: 'web', createdAt: vorStd(h), cancelledAt: null, tags: [], test: false, ...mehr });

function lauf(orders, { jetzt = JETZT, privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-luecke-')), teil = {}, args = [], antwort = true } = {}) {
  const frisch = new Date(jetzt.getTime() - 5 * 60_000).toISOString();
  fs.mkdirSync(path.join(privat, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'bestelluebersicht', 'orders.json'), typeof orders === 'string' ? orders : JSON.stringify({ orders }));
  // Seite juenger als orders.json: die Nacharbeit baut im Test nichts neu.
  const seite = path.join(privat, 'bestelluebersicht', 'bestelluebersicht.html');
  fs.writeFileSync(seite, '');
  fs.utimesSync(seite, new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
  fs.writeFileSync(path.join(privat, 'aktualisierung.json'), JSON.stringify({ aktualisiertAm: frisch, teile: { bestellungen: { zeitpunkt: frisch, erfolg: true, ...teil } } }));
  const meldungen = [], zeilen = [];
  const code = main(args, { env: { TP_PRIVAT_DIR: privat }, jetzt, aus: z => zeilen.push(z), melde: (t, m) => { if (t === TITEL_LUECKE) meldungen.push(m); return antwort; } });
  return { privat, meldungen, zeilen, code };
}

test('letzte Bestellung: storniert, Test und von Hand angelegt zaehlen nicht', () => {
  const orders = [web(50), web(2, { cancelledAt: vorStd(1) }), web(3, { test: true }), web(4, { tags: ['Testbestellung'] }), web(5, { sourceName: '341262598145' })];
  assert.equal(letzteBestellung(orders), vorStd(50));
  assert.equal(letzteBestellung([]), null);
});

test('Grenze: unter 36 Stunden still, ab 36 Stunden Warnung', () => {
  assert.equal(pruefeLuecke({ letzte: vorStd(35.9), jetzt: JETZT }).melden, false);
  assert.equal(pruefeLuecke({ letzte: vorStd(36), jetzt: JETZT }).melden, true);
  assert.equal(pruefeLuecke({ letzte: null, jetzt: JETZT }).melden, false);
});

test('je Luecke eine Meldung, die naechste Luecke meldet wieder', () => {
  const a = lauf([web(37)]);
  assert.equal(a.code, 0);
  assert.equal(a.meldungen.length, 1);
  assert.match(a.meldungen[0], /^Seit 37 Stunden keine Bestellung im Shop/);
  const spaeter = new Date(JETZT.getTime() + 3_600_000);
  assert.equal(lauf([web(37)], { privat: a.privat, jetzt: spaeter }).meldungen.length, 0);
  const tage = new Date(JETZT.getTime() + 48 * 3_600_000);
  assert.equal(lauf([web(37), web(0)], { privat: a.privat, jetzt: tage }).meldungen.length, 1);
});

test('nachts und sonntags wird gewartet, am naechsten Morgen gemeldet', () => {
  const nacht = new Date('2026-11-18T02:00:00Z'), sonntag = new Date('2026-11-22T10:00:00Z'), morgen = new Date('2026-11-18T06:20:00Z');
  const a = lauf([web(50, { createdAt: vorStd(40, nacht) })], { jetzt: nacht });
  assert.equal(a.meldungen.length, 0);
  assert.equal(fs.existsSync(merkPfad(a.privat)), false);
  assert.equal(lauf([web(0, { createdAt: vorStd(40, nacht) })], { privat: a.privat, jetzt: morgen }).meldungen.length, 1);
  assert.equal(lauf([web(0, { createdAt: vorStd(40, sonntag) })], { jetzt: sonntag }).meldungen.length, 0);
});

test('Bestellabruf gescheitert oder alt: Stoerung, keine Warnung', () => {
  const gescheitert = lauf([web(60)], { teil: { erfolg: false, meldung: 'Shopify nicht erreichbar' } });
  assert.deepEqual([gescheitert.code, gescheitert.meldungen.length], [1, 0]);
  const alt = lauf([web(60)], { teil: { zeitpunkt: vorStd(5) } });
  assert.deepEqual([alt.code, alt.meldungen.length], [1, 0]);
});

test('Meldung kam nicht an: nichts gemerkt, naechster Lauf versucht es erneut', () => {
  const a = lauf([web(40)], { antwort: false });
  assert.equal(a.meldungen.length, 1);
  assert.equal(fs.existsSync(merkPfad(a.privat)), false);
  assert.equal(lauf([web(40)], { privat: a.privat }).meldungen.length, 1);
});

test('Trockenlauf meldet und merkt nichts; kaputter Merkzettel steht im Protokoll', () => {
  const a = lauf([web(40)], { args: ['--trocken'] });
  assert.equal(a.meldungen.length, 0);
  assert.equal(fs.existsSync(merkPfad(a.privat)), false);
  assert.ok(a.zeilen.some(z => z.includes('würde melden')));
  fs.mkdirSync(path.dirname(merkPfad(a.privat)), { recursive: true });
  fs.writeFileSync(merkPfad(a.privat), '{');
  const b = lauf([web(40)], { privat: a.privat });
  assert.deepEqual([b.code, b.meldungen.length], [0, 0]);
  assert.ok(b.zeilen.some(z => z.includes('Bestelllücke: FEHLER')));
});
