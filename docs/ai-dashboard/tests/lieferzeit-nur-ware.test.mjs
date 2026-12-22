// Uebliche Lieferzeit je Lieferant gilt nur fuer Ware (Inhaber 22.12.2026), Muster bleiben bei 7/14 Tagen -
// und zwar in der Bestellliste und auf "Heute" gleich. Nur erfundene Daten, Lieferanten-Pseudonyme.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestellzeile } from '../../../operations/lib/bestellliste.mjs';
import { bestellAmpel } from '../lib/shop-bestellarbeit.mjs';
import { warteAmpel } from '../lib/ampel.mjs';
import { leiteTodosAb } from '../lib/todos.mjs';
import { lieferantenKarten } from '../lib/einkauf-lieferanten.mjs';

const JETZT = Date.parse('2026-12-04T11:00:00Z');
const tag = n => new Date(JETZT - n * 864e5).toISOString();
const LIEFERANTEN = [{ id: 'A', stammdaten: { lieferzeitWerktage: 15 } }];
const lieferzeitFuer = id => (id === 'A' ? 15 : null);

function auftrag(istMuster, bestellt) {
  const id = istMuster ? 'M' : 'W';
  const p = { lineItemId: 'a', istMuster, menge: 1, lieferant: 'A', route: 'SUPPLIER_TO_TP', titel: 'Testboden', farbe: 'Rot',
    grosshaendlerId: 'TEST-ARTIKEL', bestellmenge: { menge: 1, einheit: 'stk' } };
  const a = { id, name: `#TEST-${id}`, datum: tag(20), offen: true, bezahlt: 'PAID', erfuellt: 'UNFULFILLED', ampel: 'gruen', checks: {},
    positionen: [p], details: { kunde: { name: 'Testkunde' }, tags: [] } };
  const statusAlle = { [`${id}::a`]: { status: 'bestellt', bestelltAm: tag(bestellt) } };
  return { z: { ...bestellzeile(a, { statusAlle }) }, statusAlle };
}
const heuteTodo = (istMuster, bestellt) => {
  const { z, statusAlle } = auftrag(istMuster, bestellt);
  const zeile = { orderId: z.orderId || z.id || 'x', orderName: z.orderName || '#T', datum: tag(20), kundenname: 'Testkunde', kundenSchluessel: 'email:k@example.invalid',
    zahlungsstatus: 'PAID', testbestellung: false, storniert: false, offen: true, auftrag: z.auftrag || { id: z.orderId, name: z.orderName, ampel: 'gruen', hinweise: [], positionen: [{ lineItemId: 'a', menge: 1, titel: 'Testboden', kundenmenge: '1', lieferant: 'A', istMuster }] } };
  const st = { [`${zeile.orderId}::a`]: { status: 'bestellt', bestelltAm: tag(bestellt) } };
  return leiteTodosAb({ bestellzeilen: [zeile], statusAlle: st, lieferanten: LIEFERANTEN }, { sicht: 'laden', jetzt: new Date(JETZT) }).find(t => t.art === 'nachhaken');
};

test('warteAmpel: Lieferzeit nur fuer Ware, Muster bleiben bei 7/14', () => {
  const e = { status: 'bestellt', bestelltAm: tag(10) };
  assert.equal(warteAmpel(e, { jetzt: JETZT, lieferzeitWerktage: 15, art: 'ware' }).stufe, null);
  assert.equal(warteAmpel(e, { jetzt: JETZT, lieferzeitWerktage: 15 }).stufe, null, 'ohne Art wie bisher');
  assert.equal(warteAmpel(e, { jetzt: JETZT, lieferzeitWerktage: 15, art: 'muster' }).stufe, 'gelb');
  assert.equal(warteAmpel({ status: 'bestellt', bestelltAm: tag(15) }, { jetzt: JETZT, lieferzeitWerktage: 15, art: 'muster' }).stufe, 'rot');
});

test('Heute und Bestellliste zeigen dieselbe Farbe: Ware im Plan, Muster gelb', () => {
  for (const [istMuster, erwartet] of [[false, null], [true, 'gelb']]) {
    const { z } = auftrag(istMuster, 10);
    const liste = bestellAmpel(z, { jetzt: JETZT, lieferzeitFuer });
    const heute = heuteTodo(istMuster, 10);
    assert.equal(liste.stufe, erwartet, `Bestellliste ${istMuster ? 'Muster' : 'Ware'}`);
    assert.equal(heute ? 'gelb' : null, erwartet, `Heute ${istMuster ? 'Muster' : 'Ware'}`);
  }
  assert.equal(heuteTodo(false, 23)?.ton, 'warn', 'Ware nach 23 Tagen: gelb (21)');
  assert.equal(heuteTodo(false, 29)?.ton, 'crit', 'Ware nach 29 Tagen: rot (28)');
});

test('Lieferantenkarte: Ware nutzt die Lieferzeit, Muster nicht', () => {
  const eintrag = { status: 'bestellt', bestelltAm: tag(10) };
  const g = (istMuster) => [{ lieferant: 'A', positionen: [{ orderId: 'x', lineItemId: 'a', istMuster }] }];
  const k = lieferantenKarten({ gruppen: g(false), musterGruppen: g(true), lieferanten: LIEFERANTEN, eintragFuer: () => eintrag, jetzt: JETZT }).find(x => x.id === 'A');
  assert.equal(k.ware.bestellt[0].warnstufe, null);
  assert.equal(k.muster.bestellt[0].warnstufe, 'warn');
});
