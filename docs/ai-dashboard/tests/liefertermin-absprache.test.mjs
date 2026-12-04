// Liefertermin mit dem Kunden ausmachen (Speditionsware direkt zum Kunden, 04.12.2026):
// Kennzeichen, Speicher mit Verlauf und Ruecknahme, genau eine Karte in der Rueckrufliste,
// Ampelgrund termin_offen, WhatsApp-Link nur bei Mobilnummer. Alle Namen sind ausgedacht.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { brauchtTermin, absprachestand, ampelGrundTermin, mobilFuerWhatsapp, whatsappLink, terminNachricht } from '../lib/liefertermin-absprache.mjs';
import { setzeKundentermin } from '../../../operations/lib/kundentermine.mjs';
import { rueckrufFaellig, leiteTodosAb } from '../lib/todos.mjs';
import { zusatzGruende } from '../lib/bestell-zusatzgruende.mjs';

const rolle = { istMuster: false, eigenleistung: false, route: 'SUPPLIER_DIRECT', bestellmenge: { einheit: 'lfm', text: '5 lfm · 400 cm breit' } };
const bestellt = { status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-12-05T09:00:00Z' };

test('Kennzeichen: Rollenware und großer Teppich direkt zum Kunden ja, Paketware/über uns/Muster nein', () => {
  assert.equal(brauchtTermin(rolle, bestellt).noetig, true);
  assert.equal(brauchtTermin({ ...rolle, bestellmenge: { einheit: 'stueck', text: '1 Stück nach Maß · 300 × 400 cm' } }, bestellt).noetig, true);
  assert.equal(brauchtTermin({ ...rolle, bestellmenge: { einheit: 'stueck', text: '1 Stück nach Maß · 160 × 230 cm' } }, bestellt).noetig, false);
  assert.equal(brauchtTermin({ ...rolle, bestellmenge: { einheit: 'paket', text: '4 Paket(e)' } }, bestellt).grund, 'Paketware');
  assert.equal(brauchtTermin(rolle, { ...bestellt, ueber: 'laden' }).noetig, false, 'über uns: wir liefern selbst');
  assert.equal(brauchtTermin({ ...rolle, istMuster: true }, bestellt).noetig, false);
  // Häkchen überstimmt die Ableitung in beide Richtungen
  assert.equal(brauchtTermin({ ...rolle, bestellmenge: { einheit: 'paket' } }, bestellt, true).noetig, true);
  assert.equal(brauchtTermin(rolle, bestellt, false).noetig, false);
});

test('Stand: erst ab bestellt, gelb, nach 3 Tagen rot, fertig mit Tag + Meldung', () => {
  const auftrag = { id: 'A1', name: '#9001', positionen: [{ ...rolle, orderId: 'A1', lineItemId: 'L1', titel: 'Testboden' }] };
  assert.equal(absprachestand(auftrag, {}, null, '2026-12-06'), null, 'noch nicht bestellt');
  const statusAlle = { 'A1::L1': bestellt };
  const s = absprachestand(auftrag, statusAlle, null, '2026-12-06');
  assert.equal(s.rot, false);
  assert.deepEqual(ampelGrundTermin(s), { grund: 'termin_offen', stufe: 'gelb', handgriff: 'Liefertag mit Kunde ausmachen', text: 'Liefertag mit Kunde ausmachen' });
  assert.equal(ampelGrundTermin(absprachestand(auftrag, statusAlle, null, '2026-12-08')).stufe, 'rot');
  // Vor dem Start bestellt: zaehlt ab Starttag, nicht ab Bestellung
  assert.equal(absprachestand(auftrag, { 'A1::L1': { ...bestellt, bestelltAm: '2026-11-01T09:00:00Z' } }, null, '2026-12-05').rot, false);
  const fertig = absprachestand(auftrag, statusAlle, { termin: '2026-12-10', gemeldet: { am: 'x', von: 'y' } }, '2026-12-04');
  assert.equal(fertig.fertig, true); assert.equal(ampelGrundTermin(fertig), null);
});

test('Speicher: Felder, gemeldet nur mit Tag, neuer Tag hebt Meldung auf, Rücknahme stellt her', () => {
  const alle = { A1: { termin: '2026-11-01', von: 'Alt', am: 'x' } };
  const o = { actor: 'Testperson', jetzt: new Date('2026-12-04T10:00:00Z') };
  assert.throws(() => setzeKundentermin({}, { orderId: 'A2', felder: { gemeldet: true } }, o), /Erst den Tag/);
  assert.throws(() => setzeKundentermin(alle, { orderId: 'A1', felder: { termin: '2026-02-30' } }, o), /kein gültiges/);
  assert.throws(() => setzeKundentermin(alle, { orderId: 'A1', felder: { fremd: 1 } }, o), /Unbekannte/);
  setzeKundentermin(alle, { orderId: 'A1', felder: { fruehestens: '2026-12-08', termin: '2026-12-10', zeitfenster: 'vormittags', gemeldet: true } }, o);
  assert.equal(alle.A1.gemeldet.von, 'Testperson'); assert.equal(alle.A1.zeitfenster, 'vormittags');
  setzeKundentermin(alle, { orderId: 'A1', felder: { termin: '2026-12-11' } }, o);
  assert.equal(alle.A1.gemeldet, undefined, 'neuer Tag muss neu gemeldet werden');
  setzeKundentermin(alle, { orderId: 'A1', zurueck: true }, o);
  assert.equal(alle.A1.termin, '2026-12-10'); assert.equal(alle.A1.gemeldet.von, 'Testperson');
  assert.equal(alle.A1.verlauf.at(-1).aktion, 'zurückgenommen');
});

test('WhatsApp nur bei Mobilnummer, Text mit Bestellnummer und frühestem Tag', () => {
  assert.equal(mobilFuerWhatsapp('0170 1234567'), '491701234567');
  assert.equal(mobilFuerWhatsapp('+49 (0)171-2345678'), null, '(0) nach Landesvorwahl ist mehrdeutig - lieber kein Knopf');
  assert.equal(mobilFuerWhatsapp('+49 171 2345678'), '491712345678');
  assert.equal(mobilFuerWhatsapp('03301 123456'), null);
  const text = terminNachricht({ orderName: '#9001', kundenname: 'Frau Test', fruehestens: '2026-12-08' });
  assert.match(text, /#9001/); assert.match(text, /ab 08\.12\.2026/); assert.match(text, /Wunschtag/);
  assert.match(whatsappLink('0170 1234567', text), /^https:\/\/wa\.me\/491701234567\?text=/);
  assert.equal(whatsappLink('030 123', text), null);
});

test('Fällig täglich bis erledigt, auch nach „angerufen“; Heute zeigt die Karte', () => {
  const r = { quelle: 'liefertermin', status: 'angerufen', orderId: 'termin-A1', bestellId: 'A1', thema: 'Liefertermin ausmachen #9001', absprache: { rot: true, alterTage: 3 } };
  assert.equal(rueckrufFaellig(r, '2026-12-04'), true);
  assert.equal(rueckrufFaellig({ ...r, wiedervorlage: '2026-12-05' }, '2026-12-04'), false);
  const t = leiteTodosAb({ rueckrufe: [r] }, { sicht: 'laden', jetzt: new Date('2026-12-04T09:00:00') }).filter(x => x.id === 'rueckruf:termin-A1');
  assert.equal(t.length, 1); assert.equal(t[0].ton, 'crit');
});

test('API: genau eine Karte je Bestellung, Ampel an der Bestellzeile, verschwindet nach Tag + Meldung', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-liefertermin-')); fs.mkdirSync(path.join(dir, 'bestelluebersicht'));
  const O = 'gid://shopify/Order/992', L = 'gid://shopify/LineItem/992';
  fs.writeFileSync(path.join(dir, 'bestelluebersicht/orders.json'), JSON.stringify({ orders: [{ id: O, name: '#ATTRAPPE', createdAt: '2026-11-30T10:00:00Z', displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED',
    customer: { displayName: 'Frau Test', phone: '0170 1234567' },
    lineItems: { nodes: [{ id: L, title: 'Testboden', sku: 'T-992', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1, customAttributes: [], variant: { id: 'gid://shopify/ProductVariant/992', sku: 'T-992', product: { handle: 'testboden', title: 'Testboden', productType: 'Teppichboden' } } }] } }] }));
  fs.writeFileSync(path.join(dir, 'auftragsstatus.json'), JSON.stringify({ version: 1, positionen: { [`${O}::${L}`]: { orderId: O, lineItemId: L, status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-12-01T09:00:00Z' } } }));
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => new Date('2026-12-08T10:00:00Z') });
  const person = { name: 'Testperson', kuerzel: 'test', rolle: 'mitarbeiter' };
  const karten = () => api.kundenRueckrufe().zeilen.filter(z => z.quelle === 'liefertermin');
  // Ohne Spedition-Kennzeichen (Teststueck ohne Rollenmass): erst das Häkchen macht die Karte.
  if (!karten().length) await api.einkaufLieferterminAbsprache({ orderId: O, felder: { abstimmen: true } }, person);
  assert.equal(karten().length, 1);
  assert.equal(karten()[0].orderId, `termin-${O}`);
  assert.equal(karten()[0].absprache.rot, true, 'vor dem Start bestellt, heute 08.12.: 4 Tage ab Starttag');
  // Zweiter Schritt aktualisiert dieselbe Karte statt einer zweiten
  await api.einkaufLieferterminAbsprache({ orderId: O, felder: { fruehestens: '2026-12-08' } }, person);
  assert.equal(karten().length, 1); assert.equal(karten()[0].absprache.schritte.gefragt, true);
  assert.equal(api.kundenBestellungen().zeilen.find(z => z.orderId === O).terminOffen.stufe, 'rot');
  assert.equal(zusatzGruende(api.kundenBestellungen().zeilen.find(z => z.orderId === O))[0]?.grund, 'termin_offen');
  // Alter Termin-Knopf im Einkauf behält die Absprache
  await api.einkaufKundentermin({ orderId: O, termin: '2026-12-10' }, person);
  assert.equal(karten()[0].absprache.fruehestens, '2026-12-08');
  await api.einkaufLieferterminAbsprache({ orderId: O, felder: { gemeldet: true } }, person);
  assert.equal(karten().length, 0);
  assert.equal(api.kundenBestellungen().zeilen.find(z => z.orderId === O).terminOffen, undefined);
  // Rücknahme bringt die Karte zurück
  await api.einkaufLieferterminAbsprache({ orderId: O, zurueck: true }, person);
  assert.equal(karten().length, 1);
  await assert.rejects(() => api.einkaufLieferterminAbsprache({ orderId: O, felder: { termin: 'morgen' } }, person), e => e.status === 400);
});
