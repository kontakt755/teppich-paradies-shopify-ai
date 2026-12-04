import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';
import * as api from '../../../scripts/dashboard-api.mjs';
import { privatDir, readJsonIfExists, leseFehler, readJsonGecacht } from '../../../scripts/dashboard-api/json-lesen.mjs';
import { auslaufOffen, rollenbreiteInMetern, lexikonListenEintrag, lexikonSuchHinweis, linksAusLexikon, leseBildrechte } from '../../../scripts/dashboard-api/lexikon-hilfen.mjs';
import { passtZuKundenFilter, stammOhneBestellung, musterSkusDerFarbe, exportOrders, stammKontakte } from '../../../scripts/dashboard-api/daten-hilfen.mjs';
import { einkaufFeldKlartext, einkaufFeldBlockierend, istStrukturellOffenerFall, einkaufNaechsterSchritt, einkaufBrauchtHandarbeit, produktSucheTreffer, produktstatusAusLexikon, produktstatusAufbauen } from '../../../scripts/dashboard-api/einkauf-produktstatus.mjs';

test('dashboard-api.mjs exportiert weiter dieselben Namen und dieselben Funktionen wie die Module', () => {
  for (const n of ['ApiError', 'DEFAULT_REPO', 'STATUS_LABELS', 'buildComment', 'createApi', 'defaultGh']) assert.ok(n in api, n);
  assert.equal(api.privatDir, privatDir);
  assert.equal(api.leseFehler, leseFehler);
  assert.equal(api.readJsonGecacht, readJsonGecacht);
  assert.equal(api.auslaufOffen, auslaufOffen);
  assert.equal(api.rollenbreiteInMetern, rollenbreiteInMetern);
  assert.equal(api.produktstatusAusLexikon, produktstatusAusLexikon);
});

test('json-lesen: fehlende Datei ist still null, kaputtes JSON meldet den Grund, Zwischenspeicher folgt der Datei', () => {
  const dir = wegwerfOrdner('cc-json-lesen-');
  const fehlt = path.join(dir, 'fehlt.json');
  assert.equal(readJsonIfExists(fehlt), null);
  assert.equal(leseFehler(fehlt), null);
  const kaputt = path.join(dir, 'kaputt.json');
  fs.writeFileSync(kaputt, '{nicht json');
  assert.equal(readJsonIfExists(kaputt), null);
  assert.match(leseFehler(kaputt), /beschädigt/);
  const gut = path.join(dir, 'gut.json');
  fs.writeFileSync(gut, '{"a":1}');
  const erst = readJsonGecacht(gut);
  assert.deepEqual(erst, { a: 1 });
  assert.equal(readJsonGecacht(gut), erst, 'unveraenderte Datei: dasselbe Objekt aus dem Zwischenspeicher');
  fs.writeFileSync(gut, '{"a":22}');
  assert.deepEqual(readJsonGecacht(gut), { a: 22 });
  assert.equal(readJsonGecacht(fehlt), null);
});

test('json-lesen: privatDir folgt TP_PRIVAT_DIR', () => {
  const alt = process.env.TP_PRIVAT_DIR;
  try {
    process.env.TP_PRIVAT_DIR = '/tmp/xyz-privat';
    assert.equal(privatDir(), '/tmp/xyz-privat');
  } finally {
    if (alt === undefined) delete process.env.TP_PRIVAT_DIR; else process.env.TP_PRIVAT_DIR = alt;
  }
});

test('lexikon-hilfen: Auslauf-Befunde archivierter Produkte fallen weg, ohne Lexikon bleibt alles', () => {
  const befunde = [{ handles: ['a'] }, { handles: ['b'] }, { handles: [] }];
  assert.deepEqual(auslaufOffen(befunde, null), { befunde, archiviert: 0 });
  const r = auslaufOffen(befunde, { produkte: [{ handle: 'a' }] });
  assert.deepEqual(r.befunde, [{ handles: ['a'] }, { handles: [] }]);
  assert.equal(r.archiviert, 1);
});

test('lexikon-hilfen: Rollenbreite in Metern (ueber 10 = Zentimeter)', () => {
  assert.equal(rollenbreiteInMetern('4.0'), 4);
  assert.equal(rollenbreiteInMetern('4,5'), 4.5);
  assert.equal(rollenbreiteInMetern(400), 4);
  assert.equal(rollenbreiteInMetern(''), null);
  assert.equal(rollenbreiteInMetern(0), null);
});

test('lexikon-hilfen: Trefferzeile nimmt Betrag und Einheit derselben Variante', () => {
  const e = lexikonListenEintrag({
    handle: 'h', titel: 'T', produktgruppe: 'Teppichboden', status: 'ACTIVE',
    varianten: [
      { farbe: 'Grau', preisJeEinheit: { betrag: 19.5, einheit: 'm²' }, link: { status: 'vorhanden' } },
      { farbe: 'Blau', preis: 25, link: { status: 'vorhanden' } },
    ],
  });
  assert.equal(e.preisAb, 19.5);
  assert.equal(e.preisEinheit, 'm²');
  assert.equal(e.farbenAnzahl, 2);
  assert.equal(e.linkVorhanden, true);
  assert.equal(lexikonListenEintrag({ handle: 'x', titel: 'X' }).preisAb, null);
});

test('lexikon-hilfen: Suchhinweis ohne Begriffe ist leer; Links je Handle; fehlende Bildrechte-Datei ist null', () => {
  assert.deepEqual(lexikonSuchHinweis({ varianten: [] }, [], []), { passend: [], passendMehr: 0, lieferantName: null });
  const links = linksAusLexikon({ produkte: [{ handle: 'a', adminUrl: 'u1', onlineStoreUrl: 'u2' }, { handle: 'b' }] });
  assert.deepEqual(links.get('a'), { adminUrl: 'u1', shopUrl: 'u2' });
  assert.deepEqual(links.get('b'), { adminUrl: null, shopUrl: null });
  assert.equal(linksAusLexikon(null).size, 0);
  assert.equal(leseBildrechte(path.join(wegwerfOrdner('cc-bild-'), 'fehlt.csv')), null);
});

test('daten-hilfen: Kundenfilter, Export-Bestellungen und Muster-SKUs', () => {
  const k = { nurTestbestellungen: false, fortschritt: { fertig: false, gesamt: 2 }, beratungOffen: true, muster: false };
  assert.equal(passtZuKundenFilter('in_arbeit')(k), true);
  assert.equal(passtZuKundenFilter('fertig')(k), false);
  assert.equal(passtZuKundenFilter('rueckruf_offen')(k), true);
  assert.equal(passtZuKundenFilter('test')(k), false);
  assert.equal(passtZuKundenFilter('alle')(k), true);
  const liste = [{ id: 1 }];
  assert.equal(exportOrders(liste), liste);
  assert.equal(exportOrders({ data: { orders: { nodes: liste } } }), liste);
  assert.equal(exportOrders({ orders: liste }), liste);
  assert.equal(exportOrders({ orders: { nodes: liste } }), liste);
  assert.equal(exportOrders({ x: 1 }), null);
  const mp = { varianten: [{ farbe: 'Grau', sku: 'M-100' }, { farbe: 'Grau', sku: '100' }, { farbe: 'Blau', sku: 'M-200' }] };
  assert.deepEqual(musterSkusDerFarbe(mp, 'Grau'), ['M-100']);
  assert.deepEqual(musterSkusDerFarbe(mp, ''), []);
});

test('daten-hilfen: Kundenstamm ohne Bestellung und Kontakte lesen kunden/kunden.json', () => {
  const dir = wegwerfOrdner('cc-kunden-');
  fs.mkdirSync(path.join(dir, 'kunden'));
  fs.writeFileSync(path.join(dir, 'kunden', 'kunden.json'), JSON.stringify({ kunden: [
    { name: 'Anna', email: 'Anna@Example.de', anzahlBestellungen: 2 },
    { name: 'Bert', telefon: '+49 30 123' },
  ] }));
  const zeilen = stammOhneBestellung(dir, new Set(['email:anna@example.de']));
  assert.equal(zeilen.length, 1);
  assert.equal(zeilen[0].key, 'tel:+4930123');
  assert.equal(zeilen[0].nurStammdaten, true);
  const index = stammKontakte(dir);
  assert.equal(index.get('mail:anna@example.de').name, 'Anna');
  assert.equal(index.get('name:bert').telefon, '+49 30 123');
  assert.equal(stammKontakte(wegwerfOrdner('cc-leer-')).size, 0);
});

test('einkauf-produktstatus: Klartext, Blockade, strukturell offene Faelle, Handarbeit', () => {
  assert.equal(einkaufFeldKlartext('lieferant'), 'Lieferant');
  assert.equal(einkaufFeldKlartext('unbekannt'), 'unbekannt');
  assert.equal(einkaufFeldBlockierend('artikelnummer'), true);
  assert.equal(einkaufFeldBlockierend('farbnummer'), false);
  assert.equal(istStrukturellOffenerFall('farbnummer', 'Teppichboden', 'Wunschmaß'), true);
  assert.equal(istStrukturellOffenerFall('procurement_id', 'Teppichboden', 'x'), true);
  assert.equal(istStrukturellOffenerFall('procurement_id', 'Rollenware', 'x'), false);
  assert.match(einkaufNaechsterSchritt('artikelnummer', 'Lieferant unklar'), /^Kommt automatisch/);
  assert.equal(einkaufBrauchtHandarbeit('artikelnummer', 'Lieferant unklar'), false);
  assert.equal(einkaufBrauchtHandarbeit('lieferant', ''), true);
  assert.equal(produktSucheTreffer({ titel: 'Nordlicht', handle: 'n', varianten: [{ sku: 'AB-1' }] }, 'ab-1'), true);
  assert.equal(produktSucheTreffer({ titel: 'Nordlicht', handle: 'n' }, 'zzz'), false);
});

test('einkauf-produktstatus: Arbeitsliste aus dem Lexikon, Muster und Service zaehlen nicht', () => {
  const produkte = [
    { handle: 'teppich-a', titel: 'Teppich A', produktgruppe: 'Teppichboden', varianten: [{ id: 'v1', sku: 'S1', titel: 'Grau', farbe: 'Grau', einkauf: { lieferant: 'L', artikelnummer: '1', bestelleinheit: 'Rolle', url: 'u', produktname: 'p', farbnummer: '1' } }, { id: 'v2', sku: 'S2', titel: 'Blau', farbe: 'Blau', einkauf: {} }] },
    { handle: 'muster-x', titel: 'M', varianten: [{ id: 'v3', titel: 'x' }] },
    { handle: 'service', titel: 'S', produktgruppe: 'Service', varianten: [{ id: 'v4', titel: 'x' }] },
  ];
  const { planRows, offenRows } = produktstatusAusLexikon(produkte);
  assert.equal(planRows.length, 2);
  assert.ok(offenRows.every(o => o.gid === 'v2'));
  const eintraege = produktstatusAufbauen(planRows, offenRows);
  assert.equal(eintraege.length, 1);
  const e = eintraege[0];
  assert.equal(e.handle, 'teppich-a');
  assert.equal(e.vollstaendig, false);
  assert.equal(e.blockiertBestellung, true);
  assert.equal(e.status, 'handarbeit');
  assert.equal(e.variantenAnzahl, 2);
});
