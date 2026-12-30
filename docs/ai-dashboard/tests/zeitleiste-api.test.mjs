// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (siehe _testumgebung.mjs).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi, ApiError } from '../../../scripts/dashboard-api.mjs';

// Nur synthetische Daten: Pseudonym-Lieferant A, erfundene Kunden.
const mf = (namespace, key, value) => ({ namespace, key, value });
const ware = id => ({
  id: `gid://shopify/LineItem/${id}`, sku: `TEST-A-${id}`, title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 2, currentQuantity: 2, unfulfilledQuantity: 2,
  customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/${id}`, sku: `TEST-A-${id}`, title: 'Natur',
    metafields: { nodes: [mf('einkauf', 'lieferant', 'A'), mf('einkauf', 'artikelnummer', 'A-4711'), mf('einkauf', 'bestelleinheit', 'paket'), mf('einkauf', 'route', 'SUPPLIER_TO_TP')] },
    lieferant: { nodes: [] }, product: { id: 'gid://shopify/Product/1', handle: 'testdiele', title: 'Testdiele Eiche', metafields: { nodes: [mf('custom', 'qm_pro_paket', '2,2')] }, grosshandel: { nodes: [] } } },
});
const muster = id => ({
  id: `gid://shopify/LineItem/${id}`, sku: `M-TEST-${id}`, title: 'Muster Testteppich', variantTitle: 'Grau', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [{ key: 'Produkt', value: 'Testteppich' }], originalUnitPriceSet: { shopMoney: { amount: '0.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/9${id}`, sku: `M-TEST-${id}`, title: 'Grau', metafields: { nodes: [] }, lieferant: { nodes: [] },
    product: { id: 'gid://shopify/Product/9', handle: 'muster', title: 'Muster', productType: 'Musterservice', metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
});
const bestellung = (nr, zeilen, { kunde = 1, datum = '2026-01-01T10:00:00Z' } = {}) => ({
  id: `gid://shopify/Order/${nr}`, name: `#T${nr}`, createdAt: datum, cancelledAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: `gid://shopify/Customer/${kunde}`, displayName: `Testkunde ${kunde}`, email: `testkunde${kunde}@example.invalid`, phone: '+49 30 0000000' },
  totalPriceSet: { shopMoney: { amount: '20.00', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: zeilen },
});
const MUSTER = 'gid://shopify/Order/1';
const WARE = 'gid://shopify/Order/2';

function privat() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-zeitleiste-'));
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [
    bestellung(1, [muster(1), muster(2)], { kunde: 1 }),
    bestellung(2, [ware(3)], { kunde: 2 }),
  ] }));
  return dir;
}
// Die Uhr laesst sich je Test weiterdrehen - Faelligkeiten haengen am Datum.
function umgebung() {
  const dir = privat();
  const uhr = { jetzt: new Date('2026-01-02T10:00:00Z') };
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, now: () => uhr.jetzt });
  const schritt = (orderId, s, extra = {}) => api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId, schritt: s, ...extra }, { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' });
  const akte = () => api.kundenDetail({ key: 'email:testkunde1@example.invalid' }).kunde;
  return { dir, uhr, api, schritt, akte };
}

test('Lesen: Kundenakte, Bestellliste und Kundensuche tragen naechsterSchritt und verlauf (additiv)', () => {
  const { api, akte } = umgebung();
  const k = akte();
  const a = k.auftraege[0];
  assert.equal(a.auftragsart, 'muster');
  assert.deepEqual(a.verlauf.map(s => [s.schritt, s.zustand]), [['angefragt', 'erledigt'], ['bestellt', 'aktuell'], ['geliefert', 'offen'], ['raus', 'offen'], ['kunde_hat_muster', 'offen'], ['nachgefasst', 'offen'], ['ergebnis', 'offen']]);
  assert.deepEqual([a.naechsterSchritt.wer, a.naechsterSchritt.aktion, a.naechsterSchritt.stufe, a.naechsterSchritt.faelligSeitTagen], ['wir', 'bestellt', 'faellig', 1]);
  assert.deepEqual([k.naechsterSchritt.orderId, k.naechsterSchritt.orderName, k.naechsterSchritt.aktion], [MUSTER, '#T1', 'bestellt']);
  // Bisherige Felder unveraendert vorhanden.
  assert.equal(a.name, '#T1');
  assert.equal(k.fortschritt.fertig, false);

  const zeilen = api.kundenBestellungen().zeilen;
  const z = zeilen.find(x => x.orderId === WARE);
  assert.equal(z.auftragsart, 'ware');
  // Unbestellt gilt der Wegvorschlag der Bestellnachricht (direkt an den Kunden, 12.11.2026): kein "geliefert" bei uns.
  assert.deepEqual(z.verlauf.map(s => s.schritt), ['kunde_hat_bestellt', 'bestellt', 'raus', 'erledigt']);
  assert.equal(z.naechsterSchritt.aktion, 'bestellt');
  assert.equal(z.fortschritt.stufe, 'offen');

  const treffer = api.kundenSuche({ q: '' }).treffer.find(t => t.key === 'email:testkunde1@example.invalid');
  assert.equal(treffer.naechsterSchritt.orderName, '#T1');
});

test('Schreiben: ganze Musterstrecke per Klick, wer/wann je Schritt, Positionsstatus bleibt die bestehende Datei', async () => {
  const { dir, uhr, api, schritt, akte } = umgebung();
  const r = await schritt(MUSTER, 'bestellt');
  assert.deepEqual([r.ok, r.positionen, r.naechsterSchritt.wer, r.naechsterSchritt.aktion], [true, 2, 'lieferant', 'geliefert']);
  // Bestehender Lese-Endpunkt sieht dieselben Werte wie nach zwei Einzelklicks im Einkauf.
  const pos = api.einkaufAuftragsstatus().positionen;
  assert.deepEqual(Object.values(pos).map(p => [p.status, p.bestelltVon]), [['bestellt', 'Mitarbeiter 1'], ['bestellt', 'Mitarbeiter 1']]);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'auftragsstatus.json'), 'utf8'))), ['version', 'positionen'], 'Dateiformat unveraendert');

  uhr.jetzt = new Date('2026-01-05T10:00:00Z');
  await schritt(MUSTER, 'geliefert');
  uhr.jetzt = new Date('2026-01-06T10:00:00Z');
  const raus = await schritt(MUSTER, 'raus');
  assert.deepEqual([raus.naechsterSchritt.wer, raus.naechsterSchritt.aktion], ['kunde', 'kunde_hat_muster']);

  uhr.jetzt = new Date('2026-01-08T10:00:00Z');
  await schritt(MUSTER, 'kunde_hat_muster');
  uhr.jetzt = new Date('2026-01-14T10:00:00Z');
  const a = akte().auftraege[0];
  assert.deepEqual([a.naechsterSchritt.wer, a.naechsterSchritt.aktion, a.naechsterSchritt.faelligSeitTagen], ['wir', null, 4], '4 Tage seit Faelligkeit: 8 Tage ab Versand minus bestehende 4-Tage-Frist; Empfang am 8. verschiebt sie nicht');
  assert.equal(a.naechsterSchritt.href, '#/kunden?tab=anrufe&mn=1');
  assert.equal(a.verlauf.find(s => s.schritt === 'nachgefasst').zustand, 'aktuell');
  assert.equal(a.verlauf.find(s => s.schritt === 'nachgefasst').am, null, 'Anzeigen der Nachfrage erzeugt keinen Nachgefasst-Haken');
  assert.equal(fs.existsSync(path.join(dir, 'nachfassen', 'versand.json')), false, 'Zeitleistenlesen sendet keine Nachricht');
  assert.deepEqual(a.verlauf.filter(s => s.zustand === 'erledigt').map(s => [s.schritt, s.von, s.am?.slice(0, 10)]), [
    ['angefragt', null, '2026-01-01'], ['bestellt', 'Mitarbeiter 1', '2026-01-02'], ['geliefert', 'Mitarbeiter 1', '2026-01-05'],
    ['raus', 'Mitarbeiter 1', '2026-01-06'], ['kunde_hat_muster', 'Mitarbeiter 1', '2026-01-08'],
  ]);

  await schritt(MUSTER, 'nachgefasst', { notiz: 'überlegt noch' });
  await schritt(MUSTER, 'notiz', { notiz: 'Kunde ist bis Freitag im Urlaub' });
  uhr.jetzt = new Date('2026-01-16T10:00:00Z');
  const ende = await schritt(MUSTER, 'kein_interesse');
  assert.equal(ende.naechsterSchritt, null);
  assert.equal(ende.zeitleisteAbgeschlossen, true);
  assert.equal(ende.positionen, 2, 'Ergebnis schliesst die Positionen ab');
  const k = akte();
  assert.equal(k.fortschritt.fertig, true, 'bestehender Fortschritt sieht den Abschluss');
  assert.equal(k.naechsterSchritt, null);
  assert.deepEqual(k.auftraege[0].verlaufNotizen.map(n => n.text), ['Kunde ist bis Freitag im Urlaub']);

  // Nur angehaengt: jedes Ereignis steht mit Person und Zeit in der eigenen Datei.
  const ereignisse = JSON.parse(fs.readFileSync(path.join(dir, 'auftragsverlauf.json'), 'utf8')).auftraege[MUSTER].ereignisse;
  assert.deepEqual(ereignisse.map(e => [e.schritt, e.von]), [['kunde_hat_muster', 'Mitarbeiter 1'], ['nachgefasst', 'Mitarbeiter 1'], ['notiz', 'Mitarbeiter 1'], ['kein_interesse', 'Mitarbeiter 1']]);
});

test('Schreiben: Zuruecknehmen, Teilstand, Fehlerfaelle', async () => {
  const { api, schritt, akte } = umgebung();
  // Eine Position war schon ueber den Einkauf bestellt - der Auftragsschritt fasst nur die andere an.
  await api.einkaufAuftragsstatusSetzen({ orderId: MUSTER, lineItemId: 'gid://shopify/LineItem/1', status: 'bestellt', lieferantBestellnummer: 'AB-7' }, { name: 'Mitarbeiter 2', rolle: 'mitarbeiter' });
  assert.deepEqual(akte().auftraege[0].verlauf[1].teil, { erledigt: 1, gesamt: 2 });
  const r = await schritt(MUSTER, 'bestellt');
  assert.equal(r.positionen, 1);
  const pos = api.einkaufAuftragsstatus().positionen;
  assert.equal(pos[`${MUSTER}::gid://shopify/LineItem/1`].bestelltVon, 'Mitarbeiter 2');
  assert.equal(pos[`${MUSTER}::gid://shopify/LineItem/1`].lieferantBestellnummer, 'AB-7');

  await schritt(MUSTER, 'kunde_hat_muster');
  assert.equal(akte().auftraege[0].verlauf.find(s => s.schritt === 'kunde_hat_muster').zustand, 'erledigt');
  await schritt(MUSTER, 'zurueck', { bezug: 'kunde_hat_muster' });
  assert.notEqual(akte().auftraege[0].verlauf.find(s => s.schritt === 'kunde_hat_muster').zustand, 'erledigt');

  const fehler = async (payload, status) => {
    await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', ...payload }, { name: 'Mitarbeiter 1' }), e => e instanceof ApiError && e.status === status);
  };
  await fehler({ orderId: MUSTER }, 400);
  await fehler({ orderId: MUSTER, schritt: 'erfunden' }, 400);
  await fehler({ orderId: 'gid://shopify/Order/999', schritt: 'bestellt' }, 404);
  await fehler({ orderId: WARE, schritt: 'nachgefasst' }, 400);      // gehoert nicht zur Warenstrecke
  await fehler({ orderId: MUSTER, schritt: 'erledigt' }, 400);       // Musterstrecke endet mit einem Ergebnis
  await fehler({ orderId: MUSTER, schritt: 'notiz', notiz: ' ' }, 400);
  await fehler({ orderId: MUSTER, schritt: 'zurueck' }, 400);
});

test('Schritt bestellt: Kettelweg je Artikel wird vermerkt, ohne Angabe bleibt der Eintrag ohne Vermerk', async () => {
  const { api, schritt } = umgebung();
  const item = 'gid://shopify/LineItem/3';
  const stand = a => a.einkaufAuftragsstatus().positionen[`${WARE}::${item}`];
  await schritt(WARE, 'bestellt', { kettelwege: { [item]: 'kunde' } });
  assert.equal(stand(api).status, 'bestellt');
  assert.equal(stand(api).ueber, 'kunde');
  // Direktware kommt nie bei uns an (#1995, Pruefung 06.11.): "Ware ist angekommen" lehnt der Server ab, der Vermerk bleibt.
  await assert.rejects(() => schritt(WARE, 'geliefert', { kettelwege: { [item]: 'kettler' } }), e => e instanceof ApiError && e.status === 409 && /kommt nicht vom Lieferanten zu uns/.test(e.message));
  assert.equal(stand(api).status, 'bestellt');
  assert.equal(stand(api).ueber, 'kunde');
  const ohne = umgebung();
  await ohne.schritt(WARE, 'bestellt');
  assert.equal(stand(ohne.api).ueber, undefined);
  await ohne.schritt(WARE, 'geliefert', { kettelwege: { [item]: 'kettler' } });
  assert.equal(stand(ohne.api).status, 'geliefert');
  assert.equal(stand(ohne.api).ueber, undefined, 'nur der Schritt bestellt setzt den Vermerk');
});

test('bestellt ueber den Kettler: der Abholort kommt aus den Stammdaten des Lieferanten, nie aus dem Browser', async () => {
  const ORT = 'Niederlassung Musterstadt';
  const item = 'gid://shopify/LineItem/3';
  const person = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
  const stand = u => u.api.einkaufAuftragsstatus().positionen[`${WARE}::${item}`];
  // Vorlage der Stammdaten (Pseudonyme); der Abholort steht dort nicht - er wird je Fall gesetzt.
  const mitStammdaten = (abholort) => {
    const u = umgebung();
    const s = JSON.parse(fs.readFileSync(new URL('../../../operations/lib/lieferanten.beispiel.json', import.meta.url), 'utf8'));
    if (abholort !== undefined) s.lieferanten.A.ware = { ...s.lieferanten.A.ware, kettlerAbholort: abholort };
    fs.mkdirSync(path.join(u.dir, 'lieferanten'), { recursive: true });
    fs.writeFileSync(path.join(u.dir, 'lieferanten', 'stammdaten.json'), JSON.stringify(s));
    return u;
  };
  const einzeln = (u, extra) => u.api.einkaufAuftragsstatusSetzen({ orderId: WARE, lineItemId: item, status: 'bestellt', ueberQuelle: 'bestellnachricht', ...extra }, person);

  // "Als bestellt markieren" im Bestellmail-Dialog: was der Browser als Abholort schickt, zaehlt nicht.
  const dialog = mitStammdaten(ORT);
  await einzeln(dialog, { ueber: 'kettler', abholort: 'vom Browser' });
  assert.equal(stand(dialog).ueber, 'kettler');
  assert.equal(stand(dialog).abholort, ORT);
  // Schritt "Ware ist bestellt" mit der Wahl "unser Kettler".
  const akte = mitStammdaten(ORT);
  await akte.schritt(WARE, 'bestellt', { kettelwege: { [item]: 'kettler' } });
  assert.equal(stand(akte).ueber, 'kettler');
  assert.equal(stand(akte).abholort, ORT);
  // Anderer Weg: kein Abholort, auch wenn der Lieferant einen hat.
  const laden = mitStammdaten(ORT);
  await einzeln(laden, { ueber: 'laden', abholort: ORT });
  assert.equal('abholort' in stand(laden), false);
  const kunde = mitStammdaten(ORT);
  await kunde.schritt(WARE, 'bestellt', { kettelwege: { [item]: 'kunde' } });
  assert.equal('abholort' in stand(kunde), false);
  // Lieferant ohne Abholort bzw. gar keine Stammdaten: Lieferung an den Kettler wie bisher.
  for (const u of [mitStammdaten(), mitStammdaten(''), umgebung()]) {
    await einzeln(u, { ueber: 'kettler', abholort: ORT });
    assert.equal(stand(u).ueber, 'kettler');
    assert.equal('abholort' in stand(u), false);
  }
  // Wird der Weg spaeter auf "kommt zu uns" korrigiert, geht der Abholort mit.
  await einzeln(dialog, { ueber: 'laden' });
  assert.equal(stand(dialog).ueber, 'laden');
  assert.equal('abholort' in stand(dialog), false);
});

test('aktion direktversand: bestelltes Muster nachtraeglich als Direktversand, Ware und offene Muster abgelehnt (#1049)', async () => {
  const { api, schritt } = umgebung();
  const ich = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
  const setze = (orderId, li) => api.einkaufAuftragsstatusSetzen({ aktion: 'direktversand', orderId, lineItemId: `gid://shopify/LineItem/${li}` }, ich);
  await assert.rejects(() => setze(MUSTER, 1), e => e instanceof ApiError && e.status === 409, 'noch nicht bestellt');
  await assert.rejects(() => setze(WARE, 3), e => e instanceof ApiError && e.status === 400, 'nur Muster');
  await schritt(MUSTER, 'bestellt');
  const r = await setze(MUSTER, 1);
  assert.deepEqual([r.eintrag.status, r.eintrag.ueber], ['bestellt', 'kunde']);
  assert.equal(api.einkaufAuftragsstatus().positionen[`${MUSTER}::gid://shopify/LineItem/2`].ueber, undefined, 'nur die eine Position');
});

test('Abwaertskompatibel: der bestehende Aufruf ohne aktion verhaelt sich wie bisher', async () => {
  const { api } = umgebung();
  const r = await api.einkaufAuftragsstatusSetzen({ orderId: WARE, lineItemId: 'gid://shopify/LineItem/3', status: 'bestellt', lieferantBestellnummer: 'AB-1' }, { name: 'Mitarbeiter 1' });
  assert.deepEqual(Object.keys(r).sort(), ['eintrag', 'ok']);
  assert.equal(r.eintrag.status, 'bestellt');
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ orderId: WARE, status: 'bestellt' }, { name: 'Mitarbeiter 1' }), e => e instanceof ApiError && e.status === 400);
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ orderId: WARE, lineItemId: 'x', aktion: 'erfunden' }, { name: 'Mitarbeiter 1' }), e => e instanceof ApiError && e.status === 400);
  const wieder = await api.einkaufAuftragsstatusSetzen({ orderId: WARE, lineItemId: 'gid://shopify/LineItem/3', status: 'erledigt' }, { name: 'Mitarbeiter 1' });
  assert.equal(wieder.eintrag.status, 'erledigt');
  const offen = await api.einkaufAuftragsstatusSetzen({ orderId: WARE, lineItemId: 'gid://shopify/LineItem/3', aktion: 'wiederOeffnen' }, { name: 'Mitarbeiter 1' });
  assert.equal(offen.eintrag.status, 'bestellt');
  // Und die Zeitleiste folgt dem alten Schreibweg.
  assert.equal(api.kundenBestellungen().zeilen.find(z => z.orderId === WARE).naechsterSchritt.aktion, 'geliefert');
});

// ------------------------------------------------- Zurueck auf offen / Muster "haben wir da"

test('Zurück auf offen: einzeln, je Bestellung und als Sammelaktion; protokolliert; Fehlerfaelle', async () => {
  const { api, schritt } = umgebung();
  const ich = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
  await schritt(MUSTER, 'bestellt');
  await schritt(WARE, 'bestellt');
  const L1 = 'gid://shopify/LineItem/1';
  // Einzelne Position
  const r1 = await api.einkaufAuftragsstatusSetzen({ aktion: 'zurueckAufOffen', orderId: MUSTER, lineItemId: L1, notiz: 'nie bestellt' }, ich);
  assert.equal(r1.anzahl, 1);
  const e = r1.eintraege[`${MUSTER}::${L1}`];
  assert.deepEqual([e.status, e.zurueckGesetztVon, e.zurueckGesetztVonStatus, e.verlauf.at(-1).notiz], [null, 'Mitarbeiter 1', 'bestellt', 'nie bestellt']);
  // Ganze Bestellung (nur orderId): die zweite Musterposition; die erste ist schon offen
  const r2 = await api.einkaufAuftragsstatusSetzen({ aktion: 'zurueckAufOffen', orderId: MUSTER }, ich);
  assert.equal(r2.anzahl, 1);
  // Sammelaktion ueber Bestellungen hinweg (Lieferantenkarte)
  const r3 = await api.einkaufAuftragsstatusSetzen({ aktion: 'zurueckAufOffen', positionen: [{ orderId: WARE, lineItemId: 'gid://shopify/LineItem/3' }, { orderId: MUSTER, lineItemId: L1 }] }, ich);
  assert.equal(r3.anzahl, 1, 'schon offene werden uebersprungen');
  assert.deepEqual(Object.values(api.einkaufAuftragsstatus().positionen).map(p => p.status), [null, null, null]);
  // Zeitleiste steht wieder auf "bestellen"
  assert.equal(api.kundenBestellungen().zeilen.find(z => z.orderId === MUSTER).naechsterSchritt.aktion, 'bestellt');
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ aktion: 'zurueckAufOffen' }, ich), e2 => e2 instanceof ApiError && e2.status === 400);
});

test('Muster "haben wir da": Wahl speichern (privat, nur anhaengen), raus aus "zu bestellen", To-do-Schritt "vorbeibringen" mit einem Klick erledigt', async () => {
  const { dir, api, schritt, akte } = umgebung();
  const ich = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
  const r = await api.einkaufAuftragsstatusSetzen({ aktion: 'musterHerkunft', orderId: MUSTER, herkunft: 'eigen_vorbei' }, ich);
  assert.deepEqual([r.ok, r.ereignis.herkunft, r.ereignis.von, r.ereignis.lineItemId], [true, 'eigen_vorbei', 'Mitarbeiter 1', null]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'musterherkunft.json'), 'utf8')).ereignisse.length, 1);
  assert.equal(fs.existsSync(path.join(dir, 'auftragsstatus.json')), false, 'die Wahl schreibt keinen Positionsstatus');
  // Bestelluebersicht traegt die Wahl an den Mustern (auch in den Mustergruppen)
  const b = api.einkaufBestellungen();
  assert.deepEqual(b.musterGruppen.flatMap(g => g.positionen).map(p => p.musterHerkunft), ['eigen_vorbei', 'eigen_vorbei']);
  assert.equal(b.auftraege.find(a => a.id === WARE).positionen[0].musterHerkunft, undefined);
  // Lieferantenuebersicht: nicht mehr "zu bestellen"
  const l = api.einkaufLieferanten().lieferanten;
  assert.equal(l.reduce((s, x) => s + x.muster.zuBestellen, 0), 0);
  assert.equal(l.reduce((s, x) => s + x.musterEigenerBestand, 0), 2);
  // Zeitleiste: kein Lieferanten-Schritt, naechster Schritt "vorbeibringen"
  const a = akte().auftraege.find(x => x.id === MUSTER);
  assert.deepEqual(a.verlauf.map(s => s.schritt), ['angefragt', 'raus', 'kunde_hat_muster', 'nachgefasst', 'ergebnis']);
  assert.deepEqual([a.naechsterSchritt.text, a.naechsterSchritt.knopf], ['Muster vorbeibringen bei Testkunde 1', 'Erledigt – Kunde hat Muster']);
  // Ein Klick: Kunde hat Muster, Positionen gehen mit auf "raus" (persoenlich uebergeben)
  const fertig = await schritt(MUSTER, 'kunde_hat_muster');
  assert.equal(fertig.positionen, 2);
  assert.deepEqual(fertig.verlauf.slice(0, 3).map(s => [s.schritt, s.zustand]), [['angefragt', 'erledigt'], ['raus', 'erledigt'], ['kunde_hat_muster', 'erledigt']]);
  assert.equal(fertig.verlauf[1].label, 'Persönlich übergeben');
  assert.equal(fertig.naechsterSchritt.aktion, null, 'Uebergabe bestaetigt Empfang, keine Nachfrage');
  assert.equal(fertig.naechsterSchritt.href, '#/kunden?tab=anrufe&mn=1');
  assert.equal(fertig.naechsterSchritt.stufe, 'warten');
  assert.equal(fertig.verlauf.find(s => s.schritt === 'nachgefasst').am, null);
  assert.equal(fs.existsSync(path.join(dir, 'nachfassen', 'versand.json')), false);
  // Einzelne Position zurueck auf "beim Lieferanten"
  await api.einkaufAuftragsstatusSetzen({ aktion: 'musterHerkunft', orderId: MUSTER, lineItemId: 'gid://shopify/LineItem/2', herkunft: 'lieferant' }, ich);
  assert.deepEqual(api.einkaufBestellungen().musterGruppen.flatMap(g => g.positionen).map(p => p.musterHerkunft), ['eigen_vorbei', 'lieferant']);
  // Fehlerfaelle
  const fehler = async (payload, status) => assert.rejects(() => api.einkaufAuftragsstatusSetzen({ aktion: 'musterHerkunft', ...payload }, ich), e => e instanceof ApiError && e.status === status);
  await fehler({ orderId: MUSTER, herkunft: 'mond' }, 400);
  await fehler({ orderId: WARE, herkunft: 'eigen_vorbei' }, 400);
  await fehler({ orderId: 'gid://shopify/Order/999', herkunft: 'eigen_vorbei' }, 404);
});

test('Kunden "Zu tun": naechster Schritt aus der Zeitleiste, Shopify-Versand nur als Hinweis', () => {
  const { api, uhr, schritt } = umgebung();
  // Muster: bestellt, bei uns, an den Kunden raus - Shopify kennt keine Sendung (UNFULFILLED).
  schritt(MUSTER, 'bestellt');
  schritt(MUSTER, 'geliefert');
  schritt(MUSTER, 'raus');
  // Raus am Freitag, 02.01.: am 07.01. sind erst drei Werktage um, faellig ist die Nachfrage am 08.01. (#3694).
  uhr.jetzt = new Date('2026-01-07T10:00:00Z');
  const vorher = api.kundenFaelle();
  assert.equal([...vorher.faelle, ...vorher.ausgeblendet].some(f => f.punkte.some(p => p.bezug === '#T1')), false);
  uhr.jetzt = new Date('2026-01-08T10:00:00Z');
  const r = api.kundenFaelle();
  // Die Testkunden haben reservierte Adressen und stehen deshalb unter "ausgeblendet" - mit Punkten.
  const fall = [...r.faelle, ...r.ausgeblendet].find(f => f.punkte.some(p => p.bezug === '#T1'));
  const p = fall.punkte.find(x => x.bezug === '#T1');
  assert.doesNotMatch(p.schritt.text, /Versenden/);
  assert.match(p.schritt.text, /Muster nach Versand nachfassen/);
  assert.doesNotMatch(p.schritt.text, /Vermutlich|Kunde hat Muster/);
  const quellAuftrag = api.kundenBestellungen().zeilen.find(x => x.orderId === MUSTER);
  assert.equal(quellAuftrag.naechsterSchritt.href, '#/kunden?tab=anrufe&mn=1');
  assert.equal(quellAuftrag.naechsterSchritt.aktion, null);
  assert.notEqual(quellAuftrag.verlauf.find(s => s.schritt === 'kunde_hat_muster').zustand, 'erledigt', 'Versandalter ist kein Empfangsbeleg');
  assert.notEqual(quellAuftrag.verlauf.find(s => s.schritt === 'nachgefasst').zustand, 'erledigt', 'Nachfrage-Link erzeugt keinen Phantom-Haken');
  assert.equal(p.schritt.hinweis, 'In Shopify noch nicht als versendet gebucht');
  // Die Bestellliste sagt dasselbe: kein "Noch nicht versendet", dafuer der Hinweis.
  const z = api.kundenBestellungen().zeilen.find(x => x.orderId === MUSTER);
  assert.ok(!z.wasFehlt.includes('Noch nicht versendet'));
  assert.equal(z.versandHinweis, 'In Shopify noch nicht als versendet gebucht');
  // Nur Zahlen nach aussen, keine internen Schluessellisten.
  assert.equal(typeof r.wartend, 'number');
  assert.equal(r.wartendeSchluessel, undefined);
});

test('Kunden "Zu tun": gesperrtes Muster heisst "Muster kommt nicht – Kunde informieren", rot; Routine nicht rot (#1996)', async () => {
  const { dir, api, uhr, schritt } = umgebung();
  const { sperrEreignis, mustersperrePfad, haengeAn } = await import('../../../operations/lib/mustersperre.mjs').then(m => ({ sperrEreignis: m.ereignis, mustersperrePfad: m.mustersperrePfad, haengeAn: m.haengeAn }));
  schritt(MUSTER, 'bestellt');
  uhr.jetzt = new Date('2026-01-18T10:00:00Z');
  const fallZu = () => { const r = api.kundenFaelle(); return [...r.faelle, ...r.ausgeblendet].find(f => f.punkte.some(p => p.bezug === '#T1')); };
  const vorher = fallZu().punkte.find(p => p.bezug === '#T1');
  assert.match(vorher.schritt.text, /^Problem: Muster seit 16 Tagen bestellt/);
  // Ein Muster der Bestellung wird gesperrt (Ablage wie im Betrieb, ohne Shopify).
  haengeAn(mustersperrePfad(dir), [sperrEreignis({ sku: 'M-TEST-2', von: 'Mitarbeiter 1', grund: 'nicht verfuegbar', orderId: MUSTER, orderName: '#T1', jetzt: uhr.jetzt })]);
  const f = fallZu();
  const p = f.punkte.find(x => x.bezug === '#T1');
  // M-TEST-1 ist seit 16 Tagen im Verzug: der Verzug bleibt stehen, der Hinweis kommt dazu (Review 06.11.2026).
  assert.equal(p.schritt.text, 'Problem: Muster seit 16 Tagen bestellt und nicht da · 1 Muster kommt nicht – Kunde informieren');
  assert.deepEqual([p.rot, f.rot], [true, true]);
  // Beide gesperrt: "Muster kommt nicht" ersetzt den Schritt.
  haengeAn(mustersperrePfad(dir), [sperrEreignis({ sku: 'M-TEST-1', von: 'Mitarbeiter 1', grund: 'nicht verfuegbar', orderId: MUSTER, orderName: '#T1', jetzt: uhr.jetzt })]);
  const beide = fallZu().punkte.find(x => x.bezug === '#T1');
  assert.equal(beide.schritt.text, 'Muster kommt nicht – Kunde informieren (2 von 2 Mustern)');
  const akte = api.kundenBestellungen().zeilen.find(x => x.orderId === MUSTER);
  assert.equal(akte.naechsterSchritt.href, '#/kunden?tab=muster&mpbereich=klaeren');
  // Beide Muster ohne Großhändler-ID sind gesperrt: kein "ohne Großhändler-ID" mehr, Ampel nicht rot - an einer
  // Stelle im Server fuer Heute, Kunden › Zu tun und Kunden › Bestellungen.
  assert.deepEqual([akte.auftrag.ampel, akte.auftrag.hinweise, akte.auftrag.gesperrtOhneId], ['gruen', [], 2]);
  // Ware frisch bestellen: Routine, kein Rot.
  const ware = [...api.kundenFaelle().faelle, ...api.kundenFaelle().ausgeblendet].find(x => x.punkte.some(q => q.bezug === '#T2'));
  assert.equal(ware.rot, false);
});
