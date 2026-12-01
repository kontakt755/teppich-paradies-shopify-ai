/**
 * Widersprueche aus der Sichtpruefung 30.11.2026 (Werkbank w-525): dieselbe Sache zaehlt und heisst
 * auf allen Seiten gleich. Alle Daten sind erfunden.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { kontrollGruende, bestellArtPasst, warenArbeitsstand } from '../lib/shop-bestellarbeit.mjs';
import { selbstAbschickenStand } from '../ansichten/heute/selbst-abschicken.mjs';
import { zuschnitte, ladenTodos } from '../lib/laden.mjs';
import { istTestanfrage, serviceOffen, auswertung } from '../lib/serviceanfragen.mjs';

const JETZT = new Date('2026-12-01T12:00:00Z');
const vor = n => new Date(JETZT.getTime() - n * 864e5).toISOString();
const ware = (lineItemId, extra = {}) => ({ lineItemId, istMuster: false, menge: 1, titel: 'Teppich', lieferant: 'A', route: 'SUPPLIER_TO_TP', ...extra });
const muster = lineItemId => ({ lineItemId, istMuster: true, menge: 1, titel: 'Muster' });
const zeile = (orderId, positionen, extra = {}) => ({ orderId, orderName: `#${orderId}`, datum: vor(26), zahlungsstatus: 'PAID',
  fulfillmentstatus: 'UNFULFILLED', offen: true, auftrag: { positionen },
  positionsstatus: Object.fromEntries(positionen.map(p => [p.lineItemId, null])),
  fortschritt: { stufe: 'offen', minStufe: 0 }, warenFortschritt: { stufe: 'offen', minStufe: 0 }, ...extra });

test('Kontrolle: "Waren und Muster" ist genau die Summe aus "Waren" und "Muster"', () => {
  const zeilen = [
    zeile('W', [ware('w1')], { wasFehlt: ['Maßprüfung offen'] }),
    zeile('M', [muster('m1')], { abgehakt: {} }),
    zeile('G', [ware('g1'), muster('g2')], { warenWasFehlt: ['Maßprüfung offen'] }),
    zeile('OK', [ware('o1')]),
    zeile('T', [ware('t1')], { testbestellung: true, abgehakt: {} }),
  ];
  const ids = art => zeilen.filter(z => bestellArtPasst(z, art) && kontrollGruende(z, { art }).length).map(z => z.orderId);
  assert.deepEqual(ids('ware'), ['W', 'G']);
  assert.deepEqual(ids('muster'), ['M']);
  assert.deepEqual(ids('alle'), ['W', 'M', 'G']);
});

test('Heute, Bestellliste und Laden: gleicher naechster Schritt und gleiches Alter', () => {
  const status = { p1: { status: 'geliefert', geliefertAm: vor(21), selbstversand: { gepackt: { am: vor(18) } } } };
  const z = zeile('S', [ware('p1')], { abgehakt: {}, positionsstatus: status, warenFortschritt: { stufe: 'geliefert', minStufe: 2 } });
  assert.equal(warenArbeitsstand(z, { jetzt: JETZT.getTime() }).naechstes, 'Gepackt – wartet auf Versand');
  const heute = selbstAbschickenStand({ daten: { verfuegbar: true, zeilen: [z] }, jetzt: JETZT });
  const laden = ladenTodos({ zuschnitte: zuschnitte([{ id: 'S', name: '#S', datum: vor(26), bezahlt: 'PAID', positionen: [ware('p1')] }],
    () => status.p1) }, { jetzt: JETZT });
  assert.equal(heute.zeilen[0].tage, 21);
  assert.equal(laden[0].alterTage, 21);
  assert.equal(laden[0].alter, 'Liegt seit 21 Tagen hier');
});

test('Naechster Schritt: unbezahlt bleibt der bisherige Schritt, weitere offene Ware wird genannt', () => {
  const status = { p1: { status: 'geliefert', geliefertAm: vor(3) }, p2: { status: 'bestellt', bestelltAm: vor(10) } };
  const positionen = [ware('p1'), ware('p2', { route: 'SUPPLIER_DIRECT' })];
  const z = zeile('R', positionen, { positionsstatus: status, abgehakt: {} });
  assert.equal(warenArbeitsstand(z, { jetzt: JETZT.getTime() }).naechstes, 'Eingetroffen – noch packen · übrige Ware prüfen');
  const unbezahlt = zeile('U', positionen, { positionsstatus: status, zahlungsstatus: 'PENDING' });
  assert.doesNotMatch(warenArbeitsstand(unbezahlt, { jetzt: JETZT.getTime() }).naechstes, /noch packen/);
});

test('Testanfragen zaehlen nirgends, echte Namen bleiben', () => {
  const e = extra => ({ id: 'S1', status: 'neu', datum: '2026-11-26', quelle: 'werbung', ...extra });
  assert.equal(istTestanfrage(e({ name: 'TEST w-000 – bitte ignorieren' })), true);
  assert.equal(istTestanfrage(e({ name: 'Erika', herkunft: 'Anzeige (test) · Kampagne x' })), true);
  assert.equal(istTestanfrage(e({ name: 'Testa Muster', herkunft: 'Google-Anzeige' })), false);
  assert.equal(serviceOffen(e({ name: 'TEST' })), false);
  assert.equal(serviceOffen(e({ name: 'Erika' })), true);
  assert.equal(auswertung([e({ name: 'TEST' }), e({ name: 'Erika', id: 'S2' })], { heute: '2026-12-01' }).gesamt, 1);
});
