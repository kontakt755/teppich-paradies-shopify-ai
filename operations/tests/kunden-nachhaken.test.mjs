import test from 'node:test';
import assert from 'node:assert/strict';
import { nachhakenZeilen, ohneNamen, nachhakenFuerBericht } from '../lib/kunden-nachhaken.mjs';
import { baueBericht, entscheide } from '../lib/sekretaer.mjs';

// Nur erfundene Daten.
const treffer = [
  { name: 'Testkunde Eins', naechsterSchritt: { stufe: 'nachhaken', text: 'Beim Lieferanten nachhaken: Teppich seit 9 Tagen bestellt', orderName: '#T11', faelligSeitTagen: 2 } },
  { name: 'Testkunde Zwei', naechsterSchritt: { stufe: 'warten', text: 'Kunde schaut sich die Muster an', orderName: '#T12' } },
  { name: 'Testkunde Drei', naechsterSchritt: { stufe: 'problem', text: 'Muster vorbeibringen bei Testkunde Drei', orderName: '#T13', faelligSeitTagen: 1 } },
  { name: 'Testkunde Vier', naechsterSchritt: null },
];

test('nachhakenZeilen: nur problem/nachhaken, Problem zuerst, Bestellnummer vorn, ohne Namen', () => {
  const z = nachhakenZeilen(treffer).map(x => x.zeile);
  assert.deepEqual(z, ['#T13 · Problem: Muster vorbeibringen bei Kunde', '#T11 · Beim Lieferanten nachhaken: Teppich seit 9 Tagen bestellt']);
  assert.ok(!z.join(' ').includes('Testkunde'));
});

test('nachhakenZeilen: keine Faelle -> keine Zeilen', () => {
  assert.deepEqual(nachhakenZeilen([treffer[1], treffer[3]]), []);
});

test('ohneNamen ersetzt auch Teile des Namens', () => {
  assert.equal(ohneNamen('Rueckruf an Herrn Mustermann', 'Max Mustermann'), 'Rueckruf an Herrn Kunde');
});

test('nachhakenFuerBericht liest ueber die Serverlogik (Filter in_arbeit)', async () => {
  let gefragt = null;
  const api = { kundenSuche: (p) => { gefragt = p; return { verfuegbar: true, treffer }; } };
  const r = await nachhakenFuerBericht('/privat', new Date(), { api });
  assert.deepEqual(gefragt, { q: '', filter: 'in_arbeit' });
  assert.equal(r.zeilen.length, 2);
  assert.equal(await nachhakenFuerBericht('/privat', new Date(), { api: { kundenSuche: () => ({ verfuegbar: false }) } }), null);
});

test('Sekretaer: Morgenliste nur im Tagesbericht und nie Grund fuer einen Zwischenbericht', () => {
  const abschnitte = { nachhaken: { zeilen: [{ zeile: '#T11 · nachhaken', sofort: false }] } };
  const jetzt = new Date('2026-12-08T08:30:00+01:00');
  assert.match(baueBericht({ abschnitte, art: 'tag', jetzt }).text, /Kunden nachhaken:\n- #T11 · nachhaken/);
  assert.doesNotMatch(baueBericht({ abschnitte, art: 'buendel', jetzt }).text, /Kunden nachhaken/);
  const elf = new Date('2026-12-08T11:10:00+01:00');
  const zuletzt = { am: '2026-12-08T07:30:00Z', slots: { datum: '2026-12-08', stunden: [8] }, zeilen: [] };
  assert.equal(entscheide({ jetzt: elf, zuletzt, abschnitte }).senden, false);
});
