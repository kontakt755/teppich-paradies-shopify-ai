import assert from 'node:assert/strict';
import test from 'node:test';
import { planAnsicht, plane, termine, woche } from '../lib/planer.mjs';
import { RASTER } from '../lib/konfig.mjs';

// Mittwoch, 30.09.2026, 14 Uhr Ortszeit
const JETZT = new Date(2026, 8, 30, 14, 0);
const b = (id, typ, extra = {}) => ({ id, typ, quelle: typ.startsWith('produkt') || typ === 'angebot' || typ === 'raumidee' ? 'shopify' : 'baustelle', format: 'feed', punkte: 50, erstellt: JETZT.toISOString(), ...extra });

test('Kalenderwoche nach ISO', () => {
  assert.equal(woche(new Date(2026, 8, 30)), '2026-W40');
  assert.equal(woche(new Date(2027, 0, 1)), '2026-W53');
});

test('Termine liegen auf dem Raster und nie in der Vergangenheit', () => {
  const t = termine(RASTER.beitrag, JETZT, { tage: 7 });
  assert.ok(t.every(x => x.zeit > JETZT));
  assert.equal(t[0].zeit.getDay(), 4, 'Beitragstage sind Dienstag, Donnerstag und Samstag');
  assert.equal(t.length, 3, 'drei Beitraege je Woche (22.12.2026)');
  assert.equal(termine(RASTER.story, JETZT, { tage: 6 }).length, 4, 'fuenf Storys je Woche - die von heute, 12 Uhr, ist vorbei');
  assert.equal(t[0].zeit.getHours(), 18);
});

test('Frisches von der Baustelle zuerst, nie zweimal dasselbe Thema hintereinander', () => {
  const plan = plane({ offen: [b(1, 'produkt_neu'), b(2, 'produkt_woche'), b(3, 'kundenprojekt'), b(4, 'vorher_nachher')], jetzt: JETZT });
  const reihe = [...plan].sort((x, y) => x[1] - y[1]).map(([id]) => id);
  assert.ok([3, 4].includes(reihe[0]), 'Baustelle fuehrt');
  const gruppe = id => ([3, 4].includes(id) ? 'handwerk' : 'produkt');
  for (let i = 1; i < reihe.length; i += 1) assert.notEqual(gruppe(reihe[i]), gruppe(reihe[i - 1]), `Platz ${i}`);
});

test('Ein Tag, ein Beitrag - belegte Tage und die Wochengrenze werden geachtet', () => {
  const donnerstag = new Date(2026, 9, 1, 18, 0).toISOString();
  const plan = plane({ offen: [b(1, 'kundenprojekt')], belegt: [{ geplantAm: donnerstag, typ: 'produkt_neu', format: 'feed' }], jetzt: JETZT });
  assert.equal(plan.get(1).getDay(), 6, 'Donnerstag ist belegt, also Samstag');
  const voll = plane({ offen: Array.from({ length: 12 }, (_, i) => b(i + 1, i % 2 ? 'kundenprojekt' : 'raumidee')), jetzt: JETZT });
  const jeWoche = {};
  for (const [, zeit] of voll) jeWoche[woche(zeit)] = (jeWoche[woche(zeit)] ?? 0) + 1;
  assert.ok(Object.values(jeWoche).every(z => z <= RASTER.maxBeitraegeJeWoche));
  assert.equal(new Set([...voll.values()].map(z => z.toDateString())).size, voll.size);
});

test('Hoechstens ein Angebot je Woche', () => {
  const plan = plane({ offen: [b(1, 'angebot'), b(2, 'angebot'), b(3, 'angebot')], jetzt: JETZT });
  const wochen = [...plan.values()].map(woche);
  assert.equal(new Set(wochen).size, wochen.length);
});

test('Storys bekommen eigene, haeufigere Termine', () => {
  const plan = plane({ offen: [b(1, 'kundenprojekt', { format: 'story' }), b(2, 'kundenprojekt', { format: 'story' }), b(3, 'kundenprojekt')], jetzt: JETZT });
  // Ein Story-Termin je Werktag, mittags: morgen und uebermorgen
  assert.deepEqual([1, 2].map(id => [plan.get(id).getDay(), plan.get(id).getHours()]), [[4, 12], [5, 12]]);
  assert.equal(plan.get(3).getHours(), 18);
});

test('Storys wechseln das Thema, solange es Auswahl gibt', () => {
  const s = (id, typ, punkte) => b(id, typ, { format: 'story', punkte, quelle: 'shopify' });
  const plan = plane({ offen: [s(1, 'raumidee', 90), s(2, 'produkt_woche', 80), s(3, 'referenz', 10), s(4, 'tipp', 5)], jetzt: JETZT });
  assert.deepEqual([...plan].sort((x, y) => x[1] - y[1]).map(([id]) => id), [1, 3, 2, 4]);
});

test('Fuenf Storys je Woche: noch geplante Abendtermine des alten Rasters zaehlen mit', () => {
  const abend = tag => ({ geplantAm: new Date(2026, 9, tag, 17, 30).toISOString(), typ: 'raumidee', format: 'story' });
  const plan = plane({ offen: Array.from({ length: 6 }, (_, i) => b(i + 1, 'kundenprojekt', { format: 'story' })), belegt: [5, 6, 7].map(abend), jetzt: JETZT });
  assert.equal([...plan.values()].filter(z => woche(z) === '2026-W41').length, RASTER.story.length - 3);
});

test('Auch vor einer schon geplanten Produkt-Story kommt etwas anderes', () => {
  const s = (id, typ, punkte) => b(id, typ, { format: 'story', punkte, quelle: 'shopify' });
  const plan = plane({ offen: [s(1, 'raumidee', 90), s(2, 'referenz', 10)], belegt: [{ geplantAm: new Date(2026, 9, 2, 12).toISOString(), typ: 'produkt_woche', format: 'story' }], jetzt: JETZT });
  assert.equal(plan.get(2).getDate(), 1, 'Donnerstag: Referenz vor dem Produkt am Freitag');
});

test('Wochengrenzen: ein Raumpreis, ein Produkt-Reel, eine Frage - Story zum selben Inhalt zaehlt nicht doppelt', () => {
  const raum = (id, inhalt, format) => b(id, 'raumpreis', { inhalt, format, quelle: 'shopify' });
  const plan = plane({ offen: [raum(1, 10, 'feed'), raum(2, 10, 'story'), raum(3, 11, 'story'), b(4, 'raumidee', { inhalt: 12, format: 'story', vorlage: 'frage' }), b(5, 'raumidee', { inhalt: 13, format: 'story', vorlage: 'frage' })], jetzt: JETZT });
  assert.equal(woche(plan.get(1)), woche(plan.get(2)), 'Beitrag und Story zum selben Raum duerfen in eine Woche');
  assert.notEqual(woche(plan.get(3)), woche(plan.get(1)));
  assert.notEqual(woche(plan.get(4)), woche(plan.get(5)));
  const reel = (id) => b(id, 'produkt_reel', { inhalt: id, format: 'reel' });
  const reels = plane({ offen: [reel(1), reel(2)], belegt: [{ geplantAm: new Date(2026, 8, 29, 18).toISOString(), typ: 'produkt_reel', format: 'reel', inhalt: 9 }], jetzt: JETZT });
  assert.deepEqual([1, 2].map(id => woche(reels.get(id))), ['2026-W41', '2026-W42'], 'diese Woche ist das Produkt-Reel schon erschienen');
});

test('Reels gehen vor: sie erreichen Leute, die uns noch nicht folgen', () => {
  const plan = plane({ offen: [b(1, 'raumidee', { punkte: 60 }), b(2, 'produkt_reel', { punkte: 50, format: 'reel' })], jetzt: JETZT });
  assert.ok(plan.get(2) < plan.get(1));
});

test('Dasselbe Zimmer mit anderem Boden kommt fruehestens nach vier Wochen wieder', () => {
  const szene = 'szene:0123456789abcdef0123456789abcdef'; const fast = 'szene:0123456789abcdef0123456789abcde0';
  const plan = plane({ offen: [b(1, 'raumidee', { inhalt: 1, bilder: ['b.jpg', fast] })], belegt: [{ geplantAm: new Date(2026, 8, 24, 18).toISOString(), typ: 'raumidee', format: 'feed', inhalt: 2, bilder: ['a.jpg', szene] }], jetzt: JETZT });
  assert.ok(plan.get(1) >= new Date(2026, 9, 22, 18), `geplant fuer ${plan.get(1)}`);
});

test('Der Lernstand verschiebt die Reihenfolge nur begrenzt', () => {
  const ohne = plane({ offen: [b(1, 'produkt_woche', { punkte: 60 }), b(2, 'raumidee', { punkte: 50 })], jetzt: JETZT });
  assert.ok(ohne.get(1) < ohne.get(2));
  const mit = plane({ offen: [b(1, 'produkt_woche', { punkte: 60 }), b(2, 'raumidee', { punkte: 50 })], jetzt: JETZT, lernstand: { typ: { raumidee: { faktor: 9 }, produkt_woche: { faktor: 0.1 } } } });
  assert.ok(mit.get(2) < mit.get(1), 'raumidee 50*1.25 schlaegt produkt_woche 60*0.8');
});

test('Planansicht: naechste 14 Tage einzeln, Rest als Anzahl, je Woche Beitraege und Storys', () => {
  const jetzt = new Date(2026, 9, 12, 8, 0);   // Montag, 12.10.2026
  const g = (tag, stunde, format = 'feed') => ({ geplantAm: new Date(2026, 9, tag, stunde).toISOString(), format });
  const p = planAnsicht([g(28, 18), g(12, 18), g(12, 12, 'story'), g(25, 18), g(26, 12, 'story'), g(13, 18)], { jetzt });
  assert.equal(p.gesamt, 6);
  assert.deepEqual(p.naechste.map(x => new Date(x.geplantAm).getDate()), [12, 12, 13, 25], 'sortiert, bis vor dem 26.10. 08:00');
  assert.equal(p.weitere, 2);
  assert.equal(new Date(p.weitereBis).getDate(), 28);
  assert.deepEqual(p.wochen.map(w => [w.kw, w.von.getDate(), w.bis.getDate(), w.beitraege, w.storys]), [[42, 12, 18, 2, 1], [43, 19, 25, 1, 0], [44, 26, 1, 1, 1]]);
});

test('Planansicht: Ueberfaelliges zaehlt zu den naechsten, ohne Termine ist alles leer', () => {
  const jetzt = new Date(2026, 9, 12, 8, 0);
  const p = planAnsicht([{ geplantAm: new Date(2026, 9, 11, 18).toISOString(), format: 'feed' }], { jetzt });
  assert.equal(p.naechste.length, 1); assert.equal(p.weitere, 0); assert.equal(p.weitereBis, null);
  assert.deepEqual(planAnsicht([], { jetzt }), { naechste: [], weitere: 0, weitereBis: null, gesamt: 0, wochen: [] });
});
