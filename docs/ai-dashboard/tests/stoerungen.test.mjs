// w-506: technische Stoerungen auf "Heute" - eine Zeile statt vieler, Betriebsmeldungen als To-do.
// Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buendleStoerungen, betriebTodos } from '../lib/stoerungen.mjs';

const todo = (id, art, ton, felder = {}) => ({ id, art, ton, titel: `Titel ${id}`, alterTage: null, knopf: { text: 'Ansehen', href: `#/${id}` }, ...felder });

test('eine einzelne Stoerung bleibt unveraendert', () => {
  const liste = [todo('blockiert:1', 'blockiert', 'crit'), todo('routinen', 'routinen', 'crit')];
  assert.deepEqual(buendleStoerungen(liste), liste);
});

test('ab zwei Stoerungen eine Zeile an der Stelle der ersten, Rest bleibt in Reihenfolge', () => {
  const liste = [
    todo('blockiert:1', 'blockiert', 'crit'),
    todo('routinen', 'routinen', 'crit', { alterTage: 2 }),
    todo('sicherung', 'sicherung', 'crit', { alterTage: 1 }),
    todo('rueckruf:2', 'rueckruf', 'crit'),
    todo('betrieb:nachziehen', 'betrieb', 'warn'),
  ];
  const b = buendleStoerungen(liste);
  assert.deepEqual(b.map(t => t.id), ['blockiert:1', 'stoerungen', 'rueckruf:2']);
  const s = b[1];
  assert.equal(s.ton, 'crit');
  assert.equal(s.titel, 'Technik: 3 Störungen, davon 2 rot');
  assert.equal(s.alterTage, 2);
  assert.deepEqual(s.teilIds, ['routinen', 'sicherung', 'betrieb:nachziehen']);
  assert.equal(s.kontext, 'Titel routinen · Titel sicherung · Titel betrieb:nachziehen');
  assert.equal(s.knopf.href, '#/routinen', 'Knopf der ersten roten Stoerung');
});

test('nur gelbe Stoerungen ergeben eine gelbe Zeile ohne "davon rot"', () => {
  const b = buendleStoerungen([todo('tailscale', 'tailscale', 'warn'), todo('betrieb:gedaechtnis', 'betrieb', 'warn')]);
  assert.equal(b.length, 1);
  assert.equal(b[0].ton, 'warn');
  assert.equal(b[0].titel, 'Technik: 2 Störungen');
});

test('Betriebszustand: nur Haengen und Ungepushtes melden, "wartet" und "unbekannt" nicht', () => {
  assert.deepEqual(betriebTodos(null), []);
  assert.deepEqual(betriebTodos({ nachziehen: { status: 'wartet' }, gedaechtnis: { status: 'ok' } }), []);
  assert.deepEqual(betriebTodos({ nachziehen: { status: 'unbekannt' } }), []);
  const [n] = betriebTodos({ nachziehen: { status: 'fehler', art: 'probe' } });
  assert.equal(n.titel, 'Dashboard-Update hängt: die Prüfung der neuen Version ist fehlgeschlagen');
  assert.equal(n.ton, 'warn');
  assert.equal(betriebTodos({ nachziehen: { status: 'alt' } })[0].titel, 'Automatische Dashboard-Updates laufen nicht');
  assert.equal(betriebTodos({ gedaechtnis: { status: 'gesperrt', ungepusht: 0 } })[0].titel, 'Claude-Gedächtnis: Abgleich blockiert');
  const [g] = betriebTodos({ gedaechtnis: { status: 'alt', ungepusht: 3 } });
  assert.equal(g.titel, 'Claude-Gedächtnis nicht hochgeladen');
  assert.match(g.kontext, /^3 Stände liegen nur auf diesem Mac/);
});
