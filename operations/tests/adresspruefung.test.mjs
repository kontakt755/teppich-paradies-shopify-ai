import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pruefeBestellung, findePostnummer, plane, suchBefunde, entwurfFuer, gesperrteBestellungen, leseAblage, schreibeAblage, ablagePfad } from '../lib/adresspruefung.mjs';
import { adresspruefungLauf } from '../scripts/adresspruefung.mjs';
import { erzeugeLauf } from '../scripts/sync-dienst.mjs';

const bestellung = (a, extra = {}) => ({ id: 'gid://o/1', name: '#1', createdAt: '2026-12-01T10:00:00Z', email: 'k@example.de', displayFulfillmentStatus: 'UNFULFILLED', shippingAddress: { name: 'Anna', zip: '10115', city: 'Berlin', countryCodeV2: 'DE', phone: '0170', ...a }, lineItems: { nodes: [] }, ...extra });
const arten = o => pruefeBestellung(o).map(b => b.art);

test('Packstation ohne Postnummer wird erkannt', () => {
  assert.deepEqual(arten(bestellung({ address1: 'Packstation 110' })), ['postnummer']);
  assert.deepEqual(arten(bestellung({ company: 'Anna', address1: 'DHL Packstation 195' })), ['postnummer']);
  assert.deepEqual(arten(bestellung({ address1: 'Postfiliale 502' })), ['postnummer']);
});
test('Postnummer in Firma, Zusatz oder als PostID ist plausibel', () => {
  assert.deepEqual(arten(bestellung({ company: 'Postnummer 511 378 38', address1: 'Packstation 110' })), []);
  assert.deepEqual(arten(bestellung({ address1: 'Packstation 195', address2: 'PostID: 894449929' })), []);
  assert.equal(findePostnummer({ company: '12345678', address1: 'Packstation 110' }), '12345678');
});
test('Stationsnummer, zu kurze und zu lange Zahlen sind keine Postnummer', () => {
  assert.equal(findePostnummer({ address1: 'Packstation 110' }), null);
  assert.equal(findePostnummer({ company: '12345', address1: 'Packstation 110' }), null);
  assert.equal(findePostnummer({ company: '12345678901234', address1: 'Packstation 110' }), null);
});
test('Hausnummer: im Zusatz gilt, Postfach und Ausland nicht', () => {
  assert.deepEqual(arten(bestellung({ address1: 'Neutorstraße' })), ['hausnummer']);
  assert.deepEqual(arten(bestellung({ address1: 'Neutorstraße', address2: '13' })), []);
  assert.deepEqual(arten(bestellung({ address1: 'Hauptstr. 5' })), []);
  assert.deepEqual(arten(bestellung({ address1: 'Postfach' })), []);
  assert.deepEqual(arten(bestellung({ address1: 'Rue de la Paix', countryCodeV2: 'FR' })), []);
});
test('Telefon fehlt nur bei Rollenware', () => {
  const rolle = { lineItems: { nodes: [{ title: 'Velory Teppichboden', customAttributes: [{ key: 'Aus Rolle', value: '500 cm' }] }] } };
  const muster = { lineItems: { nodes: [{ title: 'Muster Velory', customAttributes: [{ key: 'Aus Rolle', value: '500 cm' }] }] } };
  assert.deepEqual(arten(bestellung({ address1: 'Weg 1', phone: null }, rolle)), ['telefon']);
  assert.deepEqual(arten(bestellung({ address1: 'Weg 1', phone: null }, { ...rolle, phone: '0301' })), []);
  assert.deepEqual(arten(bestellung({ address1: 'Weg 1', phone: null }, muster)), []);
});
test('Test, Storno und fehlende Adresse bleiben ohne Befund', () => {
  assert.deepEqual(pruefeBestellung(bestellung({ address1: 'Packstation 1' }, { test: true })), []);
  assert.deepEqual(pruefeBestellung(bestellung({ address1: 'Packstation 1' }, { cancelledAt: '2026-12-02' })), []);
  assert.deepEqual(pruefeBestellung({ id: 'x' }), []);
});
test('Zeitraum und plane: je Bestellung nur einmal, Verschicktes ausgenommen, Behobenes frei', () => {
  const jetzt = new Date('2026-12-09T00:00:00Z');
  const alt = bestellung({ address1: 'Neutorstraße' }, { id: 'a', createdAt: '2026-06-01T00:00:00Z' });
  const neu = bestellung({ address1: 'Neutorstraße' }, { id: 'b' });
  const raus = bestellung({ address1: 'Neutorstraße' }, { id: 'c', displayFulfillmentStatus: 'FULFILLED' });
  assert.equal(suchBefunde([alt, neu, raus], { jetzt }).length, 2);
  assert.deepEqual(plane({ orders: [alt, neu, raus], jetzt }).neu.map(n => n.order.id), ['b']);
  const ablage = { faelle: { b: { status: 'offen' } } };
  assert.deepEqual(plane({ orders: [neu], ablage, jetzt }).neu, []);
  assert.deepEqual([...gesperrteBestellungen(ablage)], ['b']);
  const korrigiert = bestellung({ address1: 'Neutorstraße 4' }, { id: 'b' });
  assert.deepEqual(plane({ orders: [korrigiert], ablage, jetzt }).behoben, ['b']);
  assert.equal(gesperrteBestellungen({ faelle: { b: { status: 'behoben' } } }).size, 0);
});
test('Entwurf ist neutral und als Vorschlag gekennzeichnet', () => {
  const o = bestellung({ address1: 'Packstation 110' });
  const e = entwurfFuer(o, pruefeBestellung(o));
  assert.equal(e.an, 'k@example.de');
  assert.match(e.text, /^\[Vorschlag, Wortlaut prüft der Inhaber/);
  assert.match(e.text, /Postnummer/);
});
test('Lauf: ein Entwurf je Bestellung, zweiter Lauf legt nichts mehr an, Trockenlauf schreibt nichts', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-'));
  const o = bestellung({ address1: 'Packstation 110' });
  const abgelegt = [];
  const deps = { bestellungen: () => [o], zugangLesen: () => ({ zugang: { absender: 'kontakt@x.net', absenderName: 'TP' } }), ablegen: async (_z, daten) => abgelegt.push(daten), faden: async () => ({ gefunden: abgelegt.length > 0, thread: 't' }) };
  const jetzt = new Date('2026-12-09T00:00:00Z');
  const t = await adresspruefungLauf({ privat, trocken: true, jetzt, deps });
  assert.equal(t.neu, 1); assert.equal(fs.existsSync(ablagePfad(privat)), false);
  const r1 = await adresspruefungLauf({ privat, jetzt, deps });
  assert.equal(r1.entwuerfe, 1); assert.equal(abgelegt.length, 1);
  const r2 = await adresspruefungLauf({ privat, jetzt, deps });
  assert.equal(r2.neu, 0); assert.equal(abgelegt.length, 1);
  assert.equal(leseAblage(ablagePfad(privat)).faelle[o.id].entwurf, true);
  schreibeAblage(ablagePfad(privat), { faelle: {} });
});
test('Sync-Lauf: Pruefung nur nach erfolgreichem Bestellungen-Teil, Fehler halten nichts auf', async () => {
  let n = 0;
  const lauf = erzeugeLauf({ aktualisiereFn: async () => ({ ergebnisse: [{ teil: 'bestellungen', erfolg: true }] }), adressFn: async () => { n += 1; throw new Error('x'); }, protokoll: { error() {} } });
  const r = await lauf();
  assert.equal(n, 1); assert.equal(r.ergebnisse.length, 1);
  const lauf2 = erzeugeLauf({ aktualisiereFn: async () => ({ ergebnisse: [{ teil: 'bestellungen', erfolg: false }] }), adressFn: async () => { n += 1; return { ok: true }; } });
  await lauf2();
  assert.equal(n, 1);
});
