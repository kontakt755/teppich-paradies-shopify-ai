// Zustellungs-Waechter: reiner Vergleich und LIST-Auswertung, ohne Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { vergleiche, normMid, ordnerAusList, berichtText } from '../lib/zustellung-abgleich.mjs';
import { argumente } from '../scripts/postfach-zustellung.mjs';

const JETZT = new Date('2026-12-15T10:00:00Z');
const mail = (mid, min, extra = {}) => ({ mid, von: 'a@lieferant.example', betreff: `AB ${mid}`, zeit: new Date(JETZT.getTime() - min * 60_000).toISOString(), ...extra });

test('normMid: Klammern, Leerraum und Gross-/Kleinschreibung egal', () => {
  assert.equal(normMid('<ABC@Mail.Example>'), 'abc@mail.example');
  assert.equal(normMid('<ABC\r\n @mail.example>'), 'abc@mail.example');
  assert.equal(normMid(undefined), '');
});

test('vergleiche: angekommen, fehlend, zu jung', () => {
  const erg = vergleiche({
    erwartet: [mail('<a@x>', 120), mail('<b@x>', 90), mail('<c@x>', 10), mail('<d@x>', 600)],
    angekommen: new Set(['a@x']),
    jetzt: JETZT,
  });
  assert.equal(erg.erwartet, 4);
  assert.equal(erg.angekommen, 1);
  assert.equal(erg.zuJung, 1);
  assert.deepEqual(erg.fehlend.map(f => f.mid), ['<d@x>', '<b@x>'], 'aelteste zuerst');
});

test('vergleiche: Mail ohne Message-ID wird nicht als fehlend gezaehlt', () => {
  const erg = vergleiche({ erwartet: [mail('', 300)], angekommen: [], jetzt: JETZT });
  assert.equal(erg.fehlend.length, 0);
});

test('ordnerAusList: Noselect faellt weg, Namen mit Leerzeichen bleiben roh', () => {
  const z = [
    '* LIST (\\HasNoChildren) "/" "07 AB und Lieferscheine"',
    '* LIST (\\HasNoChildren) "/" INBOX',
    '* LIST (\\Noselect \\HasChildren) "/" "Ablage"',
    '* LIST (\\HasNoChildren) "/" "03 Auftr&AOQ-ge"',
  ];
  assert.deepEqual(ordnerAusList(z), ['07 AB und Lieferscheine', 'INBOX', '03 Auftr&AOQ-ge']);
});

test('berichtText nennt Zahlen und jede fehlende Mail', () => {
  const t = berichtText({ erwartet: 3, angekommen: 2, zuJung: 0, fehlend: [mail('<z@x>', 200)] });
  assert.match(t, /2 von 3 angekommen, 1 fehlen/);
  assert.match(t, /AB <z@x>/);
});

test('argumente: Tage begrenzt, --json', () => {
  assert.deepEqual(argumente([]), { tage: 3, json: false });
  assert.deepEqual(argumente(['--tage', '99', '--json']), { tage: 30, json: true });
});
