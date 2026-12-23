// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner (wie die Dashboard-Tests).
import '../../docs/ai-dashboard/tests/_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../scripts/dashboard-api.mjs';
import { mustersperrePfad, leseSperren, haengeAn, ereignis, stand, GRUND } from '../lib/mustersperre.mjs';
import { attrappe, variante } from './mustersperre-attrappe.mjs';

// Einkauf > Musterlager, "im Shop noch zu sperren" -> "Nachholen" aus zwei Fenstern gleichzeitig.
// Beide Anfragen lesen den Stand vor dem Schreiben; die zweite fand bisher die Sperre schon vor
// und meldete 502 "Im Shop nicht gesperrt". Nur Attrappe, nie echtes Shopify; erfundene Daten.
const ICH = { name: 'Mitarbeiter 1', rolle: 'mitarbeiter' };
const JETZT = new Date('2026-10-16T10:00:00Z');

function umgebung() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mustersperre-nachholen-'));
  // Vorher: Sperre ohne Schreibrecht versucht, steht als "im Shop noch zu sperren".
  haengeAn(mustersperrePfad(dir), [ereignis({
    sku: 'M-TEST-1', farbe: 'Sand', produkt: 'Testteppich', handle: 'muster-testteppich', orderId: 'gid://shopify/Order/1', orderName: '#T1',
    von: 'Mitarbeiter 1', grund: GRUND.GESPERRT, jetzt: new Date('2026-10-15T10:00:00Z'),
    shopify: { geschrieben: false, aenderungMoeglich: false, fehler: 'Im Shop nicht gesperrt: Recht fehlt', fehlerGrund: 'recht-fehlt' },
  })]);
  const shop = attrappe({ varianten: [variante('M-TEST-1')] });
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir, env: {}, now: () => JETZT,
    shopifyZugang: async () => ({ proxy: shop.proxy, art: 'client-credentials' }) });
  return { dir, shop, api };
}

test('Nachholen doppelt gleichzeitig: einmal gesperrt, die zweite Anfrage meldet Erfolg statt 502', async () => {
  const { dir, shop, api } = umgebung();
  const [a, b] = await Promise.all([
    api.einkaufMustersperreSetzen({ aktion: 'nachholen', sku: 'M-TEST-1' }, ICH),
    api.einkaufMustersperreSetzen({ aktion: 'nachholen', sku: 'M-TEST-1' }, ICH),
  ]);
  assert.deepEqual([a.ok, b.ok], [true, true]);
  assert.equal(a.meldung, 'Testteppich · Sand: im Shop gesperrt');
  assert.equal(b.meldung, 'Testteppich · Sand: war im Shop schon gesperrt');
  assert.equal(shop.varianten[0].tracked, true, 'Variante im Shop gesperrt');
  const ev = leseSperren(mustersperrePfad(dir));
  assert.equal(ev.length, 2, 'die zweite Anfrage haengt kein Ereignis an');
  assert.equal(stand(ev).get('M-TEST-1').imShop, true);
});

test('Nachholen nacheinander: Liste nicht neu geladen -> weiter 409 "schon gesperrt"; echte Fehlschlaege weiter 502', async () => {
  const { api } = umgebung();
  await api.einkaufMustersperreSetzen({ aktion: 'nachholen', sku: 'M-TEST-1' }, ICH);
  await assert.rejects(api.einkaufMustersperreSetzen({ aktion: 'nachholen', sku: 'M-TEST-1' }, ICH), e => e.status === 409);

  // Zugang fehlt weiterhin: kein Erfolg melden.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mustersperre-nachholen-'));
  haengeAn(mustersperrePfad(dir), [ereignis({ sku: 'M-TEST-2', von: 'Mitarbeiter 1', grund: GRUND.GESPERRT, jetzt: JETZT,
    shopify: { geschrieben: false, aenderungMoeglich: false, fehler: 'x', fehlerGrund: 'kein-zugang' } })]);
  const ohne = createApi({ gh: async () => '', root: dir, privatDirPath: dir, env: {}, now: () => JETZT,
    shopifyZugang: async () => ({ proxy: { execute: async () => null }, art: 'sammeln' }) });
  await assert.rejects(ohne.einkaufMustersperreSetzen({ aktion: 'nachholen', sku: 'M-TEST-2' }, ICH), e => e.status === 502 && /kein Zugang/.test(e.message));
});
