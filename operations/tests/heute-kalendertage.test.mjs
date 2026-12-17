import test from 'node:test';
import assert from 'node:assert/strict';
import { leiteTodosAb, werWartet, alterText } from '../../docs/ai-dashboard/lib/todos.mjs';
import { abAuskunft } from '../../docs/ai-dashboard/lib/ab-termin.mjs';

// Tage auf "Heute" und in der AB-Auskunft sind Kalendertage in Berlin (lib/kalendertage.mjs), wie die Ampel.
// Nur erfundene Daten: Testkunde und Lieferanten-Pseudonym.

function zeile() {
  const id = 'gid://shopify/Order/9001';
  return {
    orderId: id, orderName: '#T9001', datum: '2026-11-30T10:00:00Z', kundenname: 'Testkunde Abend', kundenSchluessel: 'email:kunde9001@example.invalid',
    zahlungsstatus: 'PAID', testbestellung: false, storniert: false, offen: true,
    auftrag: { id, name: '#T9001', ampel: 'gruen', hinweise: [],
      positionen: [{ lineItemId: 'li-9001-0', menge: 1, titel: 'Testboden Eiche', kundenmenge: '12 m²', lieferant: 'F', istMuster: false }] },
  };
}

test('Nachhaken auf Heute nennt dieselben Kalendertage wie die Ampel, nicht volle 24 Stunden', () => {
  // 01.12. 16:00 Uhr bis 15.12. 09:00 Uhr Berlin: 14 Kalendertage (rot), aber nur 13 volle Tage.
  const jetzt = new Date('2026-12-15T08:00:00Z');
  const z = zeile();
  const statusAlle = { [`${z.orderId}::li-9001-0`]: { status: 'bestellt', bestelltAm: '2026-12-01T15:00:00Z' } };
  const [todo] = leiteTodosAb({ bestellzeilen: [z], statusAlle }, { sicht: 'laden', jetzt }).filter(t => t.art === 'nachhaken');
  assert.equal(todo.ton, 'crit');
  assert.equal(alterText(todo.alterTage, todo.alterBezug), '14 Tage beim Lieferanten');
  // "Wer wartet": dieselbe Zahl und darum auch rot.
  const w = werWartet({ bestellzeilen: [z], statusAlle }, { jetzt });
  assert.deepEqual(w.wir.map(x => [x.schritt, x.alterTage, x.ton]), [['Nachhaken', 14, 'crit']]);
  // Am 7. Kalendertag gelb mit "7 Tage", auch wenn erst 6 volle Tage vergangen sind.
  const gelb = { [`${z.orderId}::li-9001-0`]: { status: 'bestellt', bestelltAm: '2026-12-08T15:00:00Z' } };
  const [frueh] = leiteTodosAb({ bestellzeilen: [z], statusAlle: gelb }, { sicht: 'laden', jetzt }).filter(t => t.art === 'nachhaken');
  assert.deepEqual([frueh.ton, frueh.alterTage], ['warn', 7]);
});

const vermerk = datum => ({ belegId: 'm1', datum, menge: null, liefertermin: '2026-12-18', quelle: 'beleg',
  angaben: { kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand' } });

test('AB-Auskunft nennt beim Belegdatum den Kalendertag in Berlin, nicht den UTC-Tag', () => {
  // 05.12. 00:20 Uhr Berlin ist in UTC noch der 04.12.
  const nachts = abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk('2026-12-04T23:20:00Z') } });
  assert.match(nachts.text, /^Laut Auftragsbestätigung vom 05\.12\.: /);
  // Sommerzeit: 01:30 Uhr Berlin ist in UTC noch der Vortag.
  const sommer = abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk('2026-07-14T23:30:00Z') } });
  assert.match(sommer.text, /^Laut Auftragsbestätigung vom 15\.07\.: /);
  // Tagsueber unveraendert.
  assert.match(abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk('2026-11-19T06:25:00.000Z') } }).text, /^Laut Auftragsbestätigung vom 19\.11\.: /);
  // Ungueltiges Datum: kein Absturz, dann ohne "vom".
  const kaputt = abAuskunft({ status: 'bestellt', belegvermerke: { ab: vermerk('kein Datum') } });
  assert.match(kaputt.text, /^Laut Auftragsbestätigung: /);
});
