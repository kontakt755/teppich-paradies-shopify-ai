import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deutschesDatum, leseVerkauf, pruefeEbayVerkaeufe } from '../lib/ebay-verkauf.mjs';
import { dringlichkeitsGruppe } from '../lib/organisation.mjs';
import { lies, schreib } from '../lib/organisation-speicher.mjs';

const mail = text => Buffer.from(`Subject: Artikel verkauft - Testteppich\r\nFrom: ebay@ebay.com\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}`);
const TEXT = '### Versand bis:\n\n11. Dez. 2026\n\n| Bestellung: | 11-11111-11111 |\n| Größe: | 140 x 200 cm |\n';

test('Felder der Verkaufsmail', () => {
  assert.deepEqual(leseVerkauf({ text: TEXT }), { bestellung: '11-11111-11111', versandBis: '2026-12-11', groesse: '140 x 200 cm' });
  assert.equal(deutschesDatum('3. März 2027'), '2027-03-03');
  assert.equal(deutschesDatum('bald'), null);
});

test('eine Aufgabe je Verkauf, erledigte bleibt erledigt, ohne Bestellnummer geht nichts verloren', async () => {
  const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ebay-')), 'organisation.json');
  const holen = async () => ({ nachrichten: [{ id: 'a1', roh: mail(TEXT) }, { id: 'b2', roh: mail('unlesbar') }] });
  assert.deepEqual(await pruefeEbayVerkaeufe({ zugang: {}, datei, holen }), { gelesen: 2, neu: 2 });
  const daten = lies(datei);
  assert.equal(daten.eintraege[0].titel, 'eBay verschicken: 140 x 200 cm (11-11111-11111)');
  assert.equal(dringlichkeitsGruppe(daten.eintraege[0], new Date('2026-12-09')), 'jetzt');
  assert.match(daten.eintraege[1].titel, /Mail b2/);
  daten.eintraege[0].status = 'DONE';
  schreib(daten, datei);
  assert.deepEqual(await pruefeEbayVerkaeufe({ zugang: {}, datei, holen }), { gelesen: 2, neu: 0 });
  assert.equal(lies(datei).eintraege[0].status, 'DONE');
});
