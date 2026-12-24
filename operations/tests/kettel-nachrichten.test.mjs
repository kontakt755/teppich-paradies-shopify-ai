import test from 'node:test';
import assert from 'node:assert/strict';
import { abholerNachricht, kettlerNachricht, abholerVorlage, kettlerVorlage, VORLAGE_ABHOLER, VORLAGE_KETTLER, abholTagDe, abholTagTr, trVon, trZu, waLink, kurzname, abholerStueck } from '../lib/kettel-nachrichten.mjs';
import { kettelZuschnitt } from '../lib/kettelpuffer.mjs';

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
  const t = abholerNachricht({ kommission: '#1001', artikel: ['Velours 090', 'Velours 091'], abholTag: '2026-12-09', lieferant: 'Kaya', kettlerName: 'Nils', abholerName: 'Kemal' });
  assert.equal(t, "Hallo Kemal,\nbitte bei Kaya abholen ab Mi 09.12. und zu Nils bringen. Danke!\n\nMerhaba Kemal,\nlütfen 09.12. Çarşamba'dan itibaren Kaya'dan al ve Nils'e götür. Teşekkürler!\n\nKommission #1001\nVelours 090\nVelours 091");
  assert.match(abholerNachricht({ kommission: '#1001', anzahl: 2, abholTag: '2026-12-10', lieferant: 'Kaya' }), /^Hallo,\n[\s\S]*10\.12\. Perşembe'den itibaren[\s\S]*\nKommission #1001\n2 Teppiche \/ 2 halı$/);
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
  assert.match(text, /Zuschneiden und ketteln, danach auf die kurze Seite rollen\n/);
  assert.match(text, /Bitte jedes Stück mit Kommission #1001 beschriften\.\nKemal bringt die Ware ab Mi 09\.12\.\nDanke!$/);
  assert.doesNotMatch(text, /1\) /);
});

test('Kettler: unlesbares Mass wird gemeldet, mehrere Stuecke nummeriert', () => {
  const { text, fehlt } = kettlerNachricht({ kommission: '#1002', positionen: [POS, { titel: 'Läufer', ausfuehrung: ['Einfassung: Gekettelt, umlaufend 10,00 m'] }] });
  assert.deepEqual(fehlt, ['Läufer']);
  assert.match(text, /1\) Velours 090/);
  assert.match(text, /2\) Läufer\nFertigmaß: bitte bei uns nachfragen\nZuschneiden und ketteln \(Gekettelt, umlaufend 10,00 m\), danach auf die kurze Seite rollen/);
  assert.doesNotMatch(text, /bringt die Ware/);
});

test('wa.me: mit Mobilnummer direkt, sonst Kontaktauswahl', () => {
  assert.equal(waLink('0170 1234567', 'a b'), 'https://wa.me/491701234567?text=a%20b');
  assert.equal(waLink('03301 12345', 'x'), 'https://wa.me/?text=x');
});

test('Kurzname aus Klammer', () => {
  assert.equal(kurzname('Kaya (KY)'), 'KY');
  assert.equal(kurzname('Kaya'), 'Kaya');
  assert.match(abholerNachricht({ kommission: '#1', anzahl: 1, abholTag: '2026-12-09', lieferant: 'Kaya Handel (KY)' }), /bei KY abholen[\s\S]*KY'dan al/);
});

test('Vorlagen fuer die API: gleiche Angaben wie der Text, einzeilig, Reihenfolge wie bei Meta', () => {
  const ab = abholerVorlage({ kommission: '#1001', artikel: ['Velours 090', 'Velours 091'], abholTag: '2026-12-09', lieferant: 'Kaya Handel (KY)', kettlerName: 'Nils', abholerName: 'Kemal' });
  assert.equal(ab.name, VORLAGE_ABHOLER);
  assert.deepEqual(ab.params, ['Kemal', 'KY', 'Mi 09.12.', 'Nils', "09.12. Çarşamba'dan", "KY'dan", "Nils'e", '#1001', 'Velours 090 · Velours 091']);
  assert.equal(abholerVorlage({ kommission: '#1001', abholTag: '2026-12-09', lieferant: 'KY', kettlerName: 'Nils' }), null, 'ohne Abholername kein Versand');

  const ke = kettlerVorlage({ kommission: '#1001', positionen: [POS, POS], lieferant: 'Kaya', abholTag: '2026-12-09', kettlerName: 'Nils', abholerName: 'Kemal' });
  assert.equal(ke.name, VORLAGE_KETTLER);
  assert.equal(ke.params.length, 5);
  assert.ok(ke.params.every(p => p && !/\n|\t| {4}/.test(p)), 'Meta lehnt Umbrueche in Platzhaltern ab');
  assert.match(ke.params[2], /^1\) Kaya Velours 090 – Fertigmaß 300 × 400 cm, Rechteck – geliefert: 303 × 403 cm – Zuschneiden und ketteln, danach auf die kurze Seite rollen · 2\) /);
  assert.equal(ke.params[4], 'Kemal bringt die Ware ab Mi 09.12.');
  assert.equal(kettlerVorlage({ kommission: '#1', positionen: [{ titel: 'Läufer', ausfuehrung: [] }], abholTag: '2026-12-09', kettlerName: 'Nils' }), null, 'fehlendes Mass klaert ein Mensch');
});

test('Abholer-Stueck: Rollenmass und Kettelmass, damit der Abholer vor Ort nachpruefen kann', async () => {
  const { abholerStueck } = await import('../lib/kettel-nachrichten.mjs');
  const { volleBreiteZuschnitt, kettelZuschnitt } = await import('../lib/kettelpuffer.mjs');
  const aus = ['Fertigmaß: 220 × 300 cm (Rechteck)', 'Einfassung: Gekettelt'];
  // Volle Rollenbreite (Fall #1292): Rolle 400 breit, 223 lang.
  assert.equal(abholerStueck({ name: 'Testware 400cm Testflor 027', zuschnitt: volleBreiteZuschnitt(aus, 400) }),
    'Testware 400cm Testflor 027 – Rolle/rulo 400 × 223 cm · Kettelmaß/son ölçü 220 × 300 cm');
  // Mit Raummass: geliefert wird das Fertigmass plus Puffer.
  assert.equal(abholerStueck({ name: null, zuschnitt: kettelZuschnitt(aus) }), 'Teppich/halı – Rolle/rulo 223 × 303 cm · Kettelmaß/son ölçü 220 × 300 cm');
  assert.equal(abholerStueck({ name: 'Velours 090', zuschnitt: null }), 'Velours 090');
});

test('Kettler: nach dem Ketteln auf die kurze Seite rollen', () => {
  const { text } = kettlerNachricht({ kommission: '#1001', positionen: [POS], lieferant: 'Kaya', abholTag: '2026-12-09', kettlerName: 'Nils', abholerName: 'Kemal' });
  assert.match(text, /Zuschneiden und ketteln, danach auf die kurze Seite rollen\n/);
  const ke = kettlerVorlage({ kommission: '#1001', positionen: [POS], lieferant: 'Kaya', abholTag: '2026-12-09', kettlerName: 'Nils', abholerName: 'Kemal' });
  assert.match(ke.params[2], /Zuschneiden und ketteln, danach auf die kurze Seite rollen$/);
});

test('Etikett-Nummer wie in der Bestellmail (Benutzer 09.12.2026): Kettler und Abholer sehen #1292-1', () => {
  const zuschnitt = kettelZuschnitt(['Fertigmaß: 200 × 300 cm (Rechteck)', 'Einfassung: Gekettelt']);
  const { text } = kettlerNachricht({ kommission: '#1292', positionen: [{ titel: 'T', grosshandelsname: 'Testflor 027', ausfuehrung: [], zuschnitt, etikett: '#1292-1' }], lieferant: 'Testhandel' });
  assert.match(text, /Testflor 027 · Etikett #1292-1\n/);
  assert.match(abholerStueck({ name: 'Testflor 027', zuschnitt, etikett: '#1292-1' }), /^#1292-1 Testflor 027 – Rolle\/rulo 203 × 303 cm · Kettelmaß\/son ölçü 200 × 300 cm$/);
  assert.doesNotMatch(abholerStueck({ name: 'Testflor 027', zuschnitt }), /#/);
});
