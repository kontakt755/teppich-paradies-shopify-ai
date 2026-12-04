// w-486/w-515: Kennzahlen ueber der Lexware-Nachfassliste und Hinweis auf "Heute". Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lexwareKennzahlen, sortiereLexware } from '../lib/lexware-kennzahlen.mjs';
import { inhaberZeile } from '../ansichten/heute/inhaber-zeile.mjs';

const z = (id, felder = {}) => ({ id, betrag: 100, alterTage: 3, faellig: false, status: 'offen', ...felder });
const DATEN = {
  verfuegbar: true,
  zeilen: [z('a', { alterTage: 20, faellig: true, betrag: 50 }), z('b', { alterTage: 6, faellig: true, betrag: 900 }), z('c', { alterTage: 2 }), z('d', { status: 'erledigt', alterTage: 40 })],
  abschluss: { zeitraumTage: 365, angenommen: 30, abgelehnt: 70 },
};

test('Kennzahlen: zaehlen dieselbe Menge wie die Liste (ohne erledigte), Quote aus angenommen/abgelehnt', () => {
  assert.deepEqual(lexwareKennzahlen(DATEN), { offen: 3, summe: 1050, faellig: 2, mittelTage: 9, aeltesteTage: 20, quote: 30, angenommen: 30, abgelehnt: 70, zeitraumTage: 365 });
});

test('Kennzahlen: ohne Abruf nichts, ohne entschiedene Angebote keine Quote', () => {
  assert.equal(lexwareKennzahlen({ verfuegbar: false }), null);
  assert.equal(lexwareKennzahlen({ ...DATEN, abschluss: null }).quote, null);
  assert.equal(lexwareKennzahlen({ ...DATEN, abschluss: { angenommen: 0, abgelehnt: 0 } }).quote, null);
});

test('Sortierung: faellige zuerst, darin aelteste oder hoechste zuerst', () => {
  assert.deepEqual(sortiereLexware(DATEN.zeilen.slice(0, 3)).map(x => x.id), ['a', 'b', 'c']);
  assert.deepEqual(sortiereLexware(DATEN.zeilen.slice(0, 3), 'betrag').map(x => x.id), ['b', 'a', 'c']);
});

test('Heute: faellige Angebote als ein Teil der Inhaber-Zeile, nichts bei 0 oder ungeladen', () => {
  const mit = inhaberZeile({ lexwareFaellig: 2 });
  assert.match(mit, /<a class="inhaber-teil warn" href="#\/kunden\?tab=angebote">2 Angebote nachfassen<\/a>/);
  assert.match(inhaberZeile({ lexwareFaellig: 1 }), />1 Angebot nachfassen</);
  assert.doesNotMatch(inhaberZeile({ lexwareFaellig: 0 }), /nachfassen/);
  assert.doesNotMatch(inhaberZeile({}), /nachfassen/);
});
