// Verfolgungslinks GLS/GEL (operations/lib/tracking-link.mjs) - nur erfundene Nummern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trackingUrl, trackingDienst, trackingNummer, linkFehlt } from '../lib/tracking-link.mjs';

test('GLS: Nummer und PLZ im Link, Leerzeichen in der Nummer fallen weg', () => {
  assert.equal(trackingUrl('GLS', ' 4011 9300 0001 ', '12345'), 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=401193000001&postCode=12345');
  assert.equal(trackingUrl('gls', 'zw9p1a2b', ' 1010 '), 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=ZW9P1A2B&postCode=1010');
});

test('GLS ohne brauchbare PLZ: Link nur mit Nummer (Kunde traegt die PLZ ein)', () => {
  for (const plz of [null, undefined, '', 'SW1A 1AA', '123', '123456']) {
    assert.equal(trackingUrl('GLS', '401193000001', plz), 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=401193000001');
  }
});

test('GEL: Direktlink mit snr, PLZ wird nicht angehaengt', () => {
  assert.equal(trackingUrl('GEL', '1775000001', '12345'), 'https://www.gel-express.de/de/sendungsverfolgung/?snr=1775000001');
  assert.equal(trackingUrl('GEL Express', '1775 000 001'), 'https://www.gel-express.de/de/sendungsverfolgung/?snr=1775000001');
});

test('andere Dienste und unbrauchbare Nummern: kein Link (Shopify baut ihn selbst oder es gibt keinen)', () => {
  for (const dienst of ['DHL', 'DPD', 'Spedition', 'Gelb', '', null]) assert.equal(trackingUrl(dienst, '401193000001', '12345'), null);
  for (const nummer of [null, '', '12', 'a&b=c?d', 'x'.repeat(41)]) assert.equal(trackingUrl('GLS', nummer, '12345'), null);
});

test('trackingDienst und trackingNummer', () => {
  assert.equal(trackingDienst(' gls germany '), 'GLS');
  assert.equal(trackingDienst('GEL'), 'GEL');
  assert.equal(trackingDienst('Other'), null);
  assert.equal(trackingNummer('40-11 93'), '401193');
  assert.equal(trackingNummer('<script>'), null);
});

test('linkFehlt: leer oder eigener Link ohne PLZ wird ersetzt, fremder Link bleibt', () => {
  const ziel = trackingUrl('GLS', '401193000001', '12345');
  assert.equal(linkFehlt('GLS', null, ziel), true);
  assert.equal(linkFehlt('GLS', 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=401193000001', ziel), true);
  assert.equal(linkFehlt('GLS', ziel, ziel), false);
  assert.equal(linkFehlt('GLS', 'https://beispiel.example/verfolgen/1', ziel), false);
  assert.equal(linkFehlt('DHL', null, 'https://dhl.example/1'), false);
  assert.equal(linkFehlt('GEL', null, null), false);
});
