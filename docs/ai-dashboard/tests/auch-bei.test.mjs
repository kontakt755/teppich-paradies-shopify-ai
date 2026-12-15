// "Auch bei": weitere Bezugsquellen je Produkt (Inhaber 15.12.2026) - nur belegte Eintraege zaehlen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { auchBei } from '../lib/auch-bei.mjs';
import { auchBeiBlock } from '../ansichten/lexikon.mjs';

test('auchBei: kein Array, kein Eintrag, nichts Belegtes -> leer', () => {
  assert.deepEqual(auchBei(undefined), []);
  assert.deepEqual(auchBei({}), []);
  assert.deepEqual(auchBei([null, 'x', {}, { lieferant: 'Händler X' }, { artikelnummer: '1' }]), []);
});

test('auchBei: Lieferant plus Artikelnummer oder Name genuegt, Links nur https', () => {
  const l = auchBei([
    { lieferant: ' Händler X ', artikelnummer: '60ABC', url: 'https://haendler.example/a.html', geprueft: [{ label: 'Gesamtgewicht', unser: '1650 g/m²', bezug: '1650 g/m²' }, { label: '', unser: 'x' }] },
    { lieferant: 'Händler Y', produktname: 'Linie Z', url: 'javascript:alert(1)' },
  ]);
  assert.equal(l.length, 2);
  assert.equal(l[0].lieferant, 'Händler X');
  assert.equal(l[0].geprueft.length, 1);
  assert.equal(l[1].url, '');
});

test('auchBeiBlock: leer ohne Daten, sonst Lieferant, Artikel und maskierte Werte', () => {
  assert.equal(auchBeiBlock([]), '');
  assert.equal(auchBeiBlock(undefined), '');
  const h = auchBeiBlock(auchBei([{ lieferant: 'Händler <X>', artikelnummer: '60ABC', url: 'https://haendler.example/a.html' }]));
  assert.match(h, /Auch bei Händler &lt;X&gt;/);
  assert.match(h, /Art\.-Nr\. 60ABC/);
  assert.match(h, /href="https:\/\/haendler\.example\/a\.html"/);
});
