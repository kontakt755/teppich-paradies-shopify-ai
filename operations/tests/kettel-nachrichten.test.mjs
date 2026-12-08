import test from 'node:test';
import assert from 'node:assert/strict';
import { abholerNachricht, kettlerNachricht, abholTagDe, abholTagTr, trVon, trZu, waLink, kurzname } from '../lib/kettel-nachrichten.mjs';

// Namen und Kommissionen sind erfunden.
const POS = { titel: 'Teppich nach Maß Velours', farbe: 'Grau', grosshandelsname: 'Velours 090', ausfuehrung: ['Fertigmaß: 300 × 400 cm (Rechteck)', 'Einfassung: Gekettelt'] };

test('Wochentag deutsch und tuerkisch', () => {
  assert.equal(abholTagDe('2026-12-09'), 'Mi 09.12.');
  assert.equal(abholTagTr('2026-12-09'), '09.12. Çarşamba');
  assert.equal(abholTagDe('kw51'), null);
});

test('tuerkische Endungen nach Vokalharmonie', () => {
  assert.equal(trVon('Kaya'), "Kaya'dan");
  assert.equal(trVon('Lager Nord'), "Lager Nord'dan");
  assert.equal(trVon('Gümüş'), "Gümüş'ten");
  assert.equal(trZu('Nils'), "Nils'e");
  assert.equal(trZu('Mehmet'), "Mehmet'e");
  assert.equal(trZu('Kettler'), "Kettler'e");
});

test('Abholer: kurz, zweisprachig, ohne Tag keine Nachricht', () => {
  const t = abholerNachricht({ kommission: '#1001', artikel: ['Velours 090', 'Velours 091'], abholTag: '2026-12-09', lieferant: 'Kaya', kettlerName: 'Nils' });
  assert.equal(t, "Kommission #1001\nVelours 090\nVelours 091\n\nAbholen bei Kaya ab Mi 09.12.\nDann zu Nils bringen.\n\nKaya'dan al, 09.12. Çarşamba itibaren.\nSonra Nils'e götür.");
  assert.match(abholerNachricht({ kommission: '#1001', anzahl: 2, abholTag: '2026-12-09', lieferant: 'Kaya' }), /^Kommission #1001\n2 Teppiche \/ 2 halı\n/);
  assert.doesNotMatch(t, /Teppich nach Maß/);
  assert.equal(abholerNachricht({ kommission: '#1001', anzahl: 1, abholTag: null, lieferant: 'Kaya' }), null);
});

test('Kettler: Fertigmass, Zuschnitt mit Puffer, Beschriften', () => {
  const { text, fehlt } = kettlerNachricht({ kommission: '#1001', positionen: [POS], lieferant: 'Kaya', abholTag: '2026-12-09', kettlerName: 'Nils', abholerName: 'Kemal' });
  assert.deepEqual(fehlt, []);
  assert.match(text, /^Hallo Nils,\nKettelauftrag Kommission #1001/);
  assert.match(text, /Kaya Velours 090\nFertigmaß/);
  assert.doesNotMatch(text, /Shop|Teppich nach Maß/);
  assert.match(text, /Fertigmaß 300 × 400 cm, Rechteck – geliefert: 303 × 403 cm/);
  assert.match(text, /Zuschneiden und ketteln\n/);
  assert.match(text, /Bitte jedes Stück mit Kommission #1001 beschriften\.\nKemal bringt die Ware ab Mi 09\.12\.\nDanke!$/);
  assert.doesNotMatch(text, /1\) /);
});

test('Kettler: unlesbares Mass wird gemeldet, mehrere Stuecke nummeriert', () => {
  const { text, fehlt } = kettlerNachricht({ kommission: '#1002', positionen: [POS, { titel: 'Läufer', ausfuehrung: ['Einfassung: Gekettelt, umlaufend 10,00 m'] }] });
  assert.deepEqual(fehlt, ['Läufer']);
  assert.match(text, /1\) Velours 090/);
  assert.match(text, /2\) Läufer\nFertigmaß: bitte bei uns nachfragen\nZuschneiden und ketteln \(Gekettelt, umlaufend 10,00 m\)/);
  assert.doesNotMatch(text, /bringt die Ware/);
});

test('wa.me: mit Mobilnummer direkt, sonst Kontaktauswahl', () => {
  assert.equal(waLink('0170 1234567', 'a b'), 'https://wa.me/491701234567?text=a%20b');
  assert.equal(waLink('03301 12345', 'x'), 'https://wa.me/?text=x');
});

test('Kurzname aus Klammer', () => {
  assert.equal(kurzname('Kaya (KY)'), 'KY');
  assert.equal(kurzname('Kaya'), 'Kaya');
  assert.match(abholerNachricht({ kommission: '#1', anzahl: 1, abholTag: '2026-12-09', lieferant: 'Kaya Handel (KY)' }), /Abholen bei KY [\s\S]*KY'dan al/);
});
