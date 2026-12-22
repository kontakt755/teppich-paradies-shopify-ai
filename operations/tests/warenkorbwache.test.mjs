import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  WEGE, parseEuroCent, alsEuro, korbBefunde, massKorbBefunde, testprodukte, fuehreWegAus, pruefeWarenkorb, neuerStand, verlaufZeile,
} from '../lib/warenkorbwache.mjs';
import { argumente, pruefeZiel, standAblegen } from '../scripts/warenkorbwache.mjs';
import { leiteTodosAb } from '../../docs/ai-dashboard/lib/todos.mjs';

const JETZT = new Date('2026-12-22T04:47:00Z');
const tag = n => new Date(JETZT.getTime() + n * 86_400_000);

function produkt(handle, gruppe, extra = {}, variante = {}) {
  return { handle, titel: handle, status: 'ACTIVE', produktgruppe: gruppe, muster: { vorhanden: true }, varianten: [{ verfuegbar: true, rollenbreiteM: 4, preisJeEinheit: { einheit: 'm2' }, ...variante }], ...extra };
}
const LEXIKON = {
  produkte: [
    produkt('rolle-a', 'Vinyl von der Rolle'), produkt('rolle-b', 'Vinyl von der Rolle'), produkt('rolle-c', 'Vinyl von der Rolle'),
    produkt('rolle-schmal', 'Vinyl von der Rolle', {}, { rollenbreiteM: 2 }),
    produkt('rolle-weg', 'Vinyl von der Rolle', { status: 'ARCHIVED' }),
    produkt('foo-teppich-nach-mass', 'Teppich nach Maß'), produkt('bar-wohnteppich', 'Teppich nach Maß'),
    produkt('klick-a', 'Klickvinyl'), produkt('klick-b', 'Klickvinyl'), produkt('kleb-a', 'Klebevinyl'),
    produkt('muster-klick-a', 'Klickvinyl'),
    produkt('boden-a', 'Teppichboden'), produkt('boden-b', 'Teppichboden', { muster: { vorhanden: false } }),
  ],
};

test('Testprodukte: nur aktive, passende, keine Musterprodukte; Meterware nur mit 4-m-Rolle', () => {
  assert.deepEqual(testprodukte(LEXIKON, 'meterware', { jetzt: JETZT, anzahl: 10 }).map(p => p.handle).sort(), ['rolle-a', 'rolle-b', 'rolle-c']);
  assert.deepEqual(testprodukte(LEXIKON, 'massteppich', { jetzt: JETZT }).map(p => p.handle), ['foo-teppich-nach-mass']);
  assert.deepEqual(testprodukte(LEXIKON, 'muster', { jetzt: JETZT, anzahl: 10 }).map(p => p.handle), ['boden-a']);
  const paket = testprodukte(LEXIKON, 'paket', { jetzt: JETZT, anzahl: 10 }).map(p => p.handle);
  assert.ok(!paket.includes('muster-klick-a'));
  assert.equal(paket.length, 3);
  assert.deepEqual(testprodukte({ produkte: [] }, 'paket', { jetzt: JETZT }), []);
});

test('Testprodukte: Gruppen wechseln sich ab, Produkt dreht sich taeglich, Massteppich nie', () => {
  const p = testprodukte(LEXIKON, 'paket', { jetzt: new Date('2026-01-01T05:00:00Z'), anzahl: 3 }).map(x => x.handle);
  assert.notEqual(p[1].startsWith('kleb') ? 'kleb' : 'klick', p[0].startsWith('kleb') ? 'kleb' : 'klick');
  const heute = testprodukte(LEXIKON, 'meterware', { jetzt: JETZT, anzahl: 1 })[0].handle;
  const morgen = testprodukte(LEXIKON, 'meterware', { jetzt: tag(1), anzahl: 1 })[0].handle;
  assert.notEqual(heute, morgen);
  assert.equal(testprodukte(LEXIKON, 'massteppich', { jetzt: tag(1) })[0].handle, testprodukte(LEXIKON, 'massteppich', { jetzt: JETZT })[0].handle);
});

test('Euro lesen und schreiben', () => {
  assert.equal(parseEuroCent('1.234,56 €'), 123456);
  assert.equal(parseEuroCent('229,00 €'), 22900);
  assert.equal(parseEuroCent('ab 5 €'), 500);
  assert.equal(parseEuroCent('–'), null);
  assert.equal(alsEuro(22900), '229,00');
});

test('Korb-Vergleich: leer, Menge, Eigenschaft, Preis gegen Anzeige', () => {
  const zeile = { quantity: 10, price: 2290, final_line_price: 22900, properties: { Rollenbreite: '400 cm' } };
  const ok = { items: [zeile], item_count: 10 };
  assert.deepEqual(korbBefunde(ok, { menge: 10, einzelCent: 2290, summeCent: 22900, angezeigtCent: 22900, eigenschaften: { Rollenbreite: '400 cm' } }), []);
  assert.match(korbBefunde({ items: [], item_count: 0 }, { menge: 1 })[0], /nicht im Warenkorb/);
  assert.match(korbBefunde(ok, { menge: 9 })[0], /Menge im Warenkorb 10 statt 9/);
  assert.match(korbBefunde(ok, { mengeMin: 600 })[0], /mindestens 600/);
  assert.match(korbBefunde(ok, { eigenschaften: { Rollenbreite: '300 cm' } })[0], /Rollenbreite.*400 cm.*300 cm/);
  assert.match(korbBefunde(ok, { angezeigtCent: 21900 })[0], /229,00 €, angezeigt waren 219,00 €/);
  assert.match(korbBefunde(ok, { angezeigtCent: null })[0], /nicht lesbar/);
  assert.match(korbBefunde(ok, { anzahlZeilen: 2 })[0], /1 Zeilen im Warenkorb statt 2/);
});

test('Weg: ausverkauftes Testprodukt geht automatisch zum naechsten', async () => {
  const weg = WEGE[2];
  const gefahren = [];
  const r = await fuehreWegAus(weg, [{ handle: 'a' }, { handle: 'b' }, { handle: 'c' }], async (_, p) => {
    gefahren.push(p.handle);
    return p.handle === 'c' ? { ergebnis: 'ok', befunde: [] } : { ergebnis: 'nicht_pruefbar', art: 'unpassend', grund: 'Kein Muster wählbar (ausverkauft)' };
  });
  assert.deepEqual(gefahren, ['a', 'b', 'c']);
  assert.equal(r.ergebnis, 'ok');
  assert.equal(r.produkt, 'c');
});

test('Weg: alle ausverkauft = nicht pruefbar; Rechner fehlt ueberall = kaputt; keine Produkte = nicht pruefbar', async () => {
  const weg = WEGE[0];
  const aus = await fuehreWegAus(weg, [{ handle: 'a' }, { handle: 'b' }], async () => ({ ergebnis: 'nicht_pruefbar', art: 'unpassend', grund: 'Produkt nicht gefunden (404)' }));
  assert.equal(aus.ergebnis, 'nicht_pruefbar');
  const fehlt = await fuehreWegAus(weg, [{ handle: 'a' }, { handle: 'b' }], async () => ({ ergebnis: 'nicht_pruefbar', art: 'unpassend', grund: 'Rechner fehlt: Feld Länge' }));
  assert.equal(fehlt.ergebnis, 'kaputt');
  assert.match(fehlt.befunde[0], /Rechner fehlt auf 2 von 2 Testprodukten: a, b/);
  const leer = await fuehreWegAus(weg, [], async () => { throw new Error('nie'); });
  assert.equal(leer.ergebnis, 'nicht_pruefbar');
  assert.match(leer.grund, /Lexikon/);
  const wirft = await fuehreWegAus(weg, [{ handle: 'a' }], async () => { throw new Error('kaputt!'); });
  assert.equal(wirft.ergebnis, 'kaputt');
});

function lauf(fahre, opt = {}) {
  const schlafen = [];
  return pruefeWarenkorb({ fahre, lexikon: LEXIKON, jetzt: JETZT, abstandMs: 0, schlaf: async ms => { schlafen.push(ms); }, ...opt }).then(r => ({ ...r, schlafen }));
}

test('Lauf: alles in Ordnung, kein zweiter Versuch', async () => {
  const r = await lauf(async () => ({ ergebnis: 'ok', befunde: [] }));
  assert.equal(r.versuche, 1);
  assert.deepEqual(r.schlafen, []);
  assert.equal(r.wege.length, 4);
  const stand = neuerStand(null, r);
  assert.equal(stand.ergebnis, 'ok');
  assert.equal(stand.alarm, false);
});

test('Lauf: kaputt beim ersten Versuch, ok beim zweiten = kein Alarm', async () => {
  let n = 0;
  const r = await lauf(async (weg) => (weg.id === 'paket' && ++n === 1 ? { ergebnis: 'kaputt', befunde: ['Menge falsch'] } : { ergebnis: 'ok', befunde: [] }), { wartezeitMin: 5 });
  assert.equal(r.versuche, 2);
  assert.deepEqual(r.schlafen, [300_000]);
  const stand = neuerStand(null, r);
  assert.equal(stand.ergebnis, 'ok');
  assert.equal(stand.alarm, false);
  assert.equal(r.wege.find(w => w.id === 'paket').ersterVersuch.befunde[0], 'Menge falsch');
});

test('Lauf: auch der zweite Versuch kaputt = Alarm, nur der kaputte Weg wird wiederholt', async () => {
  const aufrufe = [];
  const r = await lauf(async (weg) => { aufrufe.push(weg.id); return weg.id === 'muster' ? { ergebnis: 'kaputt', befunde: ['Zeile fehlt'] } : { ergebnis: 'ok', befunde: [] }; });
  assert.equal(aufrufe.filter(i => i === 'muster').length, 2);
  assert.equal(aufrufe.filter(i => i === 'paket').length, 1);
  const stand = neuerStand(null, r);
  assert.equal(stand.ergebnis, 'kaputt');
  assert.equal(stand.alarm, true);
  assert.deepEqual(verlaufZeile(stand).befunde, ['Muster: Zeile fehlt']);
});

test('Lauf: Bot-Sperre stoppt die uebrigen Wege, ist kein Alarm und startet keinen zweiten Versuch', async () => {
  const aufrufe = [];
  const r = await lauf(async (weg) => { aufrufe.push(weg.id); return { ergebnis: 'nicht_pruefbar', grund: 'Sperre', sperre: true }; });
  assert.deepEqual(aufrufe, ['meterware']);
  assert.equal(r.versuche, 1);
  const stand = neuerStand(null, r);
  assert.equal(stand.ergebnis, 'nicht_pruefbar');
  assert.equal(stand.alarm, false);
  assert.equal(stand.hinweis, false);
  assert.match(r.wege[3].grund, /Bot-Sperre/);
});

test('Hinweis erst ab drei Kalendertagen in Folge nicht pruefbar (je Weg); derselbe Tag zaehlt einmal', async () => {
  let stand = null;
  for (let i = 0; i < 3; i++) {
    const r = await pruefeWarenkorb({ fahre: async () => ({ ergebnis: 'nicht_pruefbar', grund: 'Netz' }), lexikon: LEXIKON, jetzt: tag(i), abstandMs: 0, schlaf: async () => {} });
    stand = neuerStand(stand, r);
    assert.equal(stand.hinweis, i === 2, `Tag ${i + 1}`);
    assert.equal(stand.alarm, false);
  }
  assert.equal(stand.wege[0].nichtPruefbarTage, 3);
  // zweiter Lauf am selben Tag: kein vierter Tag
  const nochmal = neuerStand(stand, await pruefeWarenkorb({ fahre: async () => ({ ergebnis: 'nicht_pruefbar', grund: 'Netz' }), lexikon: LEXIKON, jetzt: tag(2), abstandMs: 0, schlaf: async () => {} }));
  assert.equal(nochmal.wege[0].nichtPruefbarTage, 3);
  // ein pruefbarer Tag setzt zurueck
  const ok = neuerStand(stand, await pruefeWarenkorb({ fahre: async () => ({ ergebnis: 'ok', befunde: [] }), lexikon: LEXIKON, jetzt: tag(3), abstandMs: 0, schlaf: async () => {} }));
  assert.equal(ok.hinweis, false);
  assert.equal(ok.wege[0].nichtPruefbarTage, 0);
});

test('Bestaetigt kaputter Weg bleibt kaputt (unbestaetigt), wenn der naechste Lauf nicht pruefbar ist; gruen loest ihn', async () => {
  const kaputt = neuerStand(null, await pruefeWarenkorb({ fahre: async (w) => (w.id === 'paket' ? { ergebnis: 'kaputt', befunde: ['Preis weicht ab'] } : { ergebnis: 'ok', befunde: [] }), lexikon: LEXIKON, jetzt: JETZT, abstandMs: 0, schlaf: async () => {} }));
  assert.equal(kaputt.alarm, true);
  const gesperrt = neuerStand(kaputt, await pruefeWarenkorb({ fahre: async () => ({ ergebnis: 'nicht_pruefbar', grund: 'Sperre', sperre: true }), lexikon: LEXIKON, jetzt: tag(1), abstandMs: 0, schlaf: async () => {} }));
  const paket = gesperrt.wege.find(w => w.id === 'paket');
  assert.equal(paket.ergebnis, 'kaputt');
  assert.equal(paket.unbestaetigt, true);
  assert.equal(paket.kaputtSeit, kaputt.wege.find(w => w.id === 'paket').kaputtSeit);
  assert.equal(gesperrt.alarm, true);
  const gruen = neuerStand(gesperrt, await pruefeWarenkorb({ fahre: async () => ({ ergebnis: 'ok', befunde: [] }), lexikon: LEXIKON, jetzt: tag(2), abstandMs: 0, schlaf: async () => {} }));
  assert.equal(gruen.alarm, false);
  assert.equal(gruen.ergebnis, 'ok');
});

test('Skript: Argumente, Ziel ausserhalb des Repositorys, Stand und Verlauf ablegen', () => {
  assert.equal(argumente([]).wartezeit, 5);
  assert.deepEqual(argumente(['--nur', 'paket,muster']).nur, ['paket', 'muster']);
  assert.throws(() => argumente(['--nur', 'kasse']), /Unbekannter Weg/);
  assert.throws(() => argumente(['--zeitlos']), /Unbekanntes Argument/);
  assert.throws(() => pruefeZiel(path.join(process.cwd(), 'warenkorb.json')), /im Repository/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-wache-'));
  try {
    const ziel = path.join(dir, 'shopwache', 'warenkorb.json');
    const l = { geprueftAm: JETZT.toISOString(), versuche: 1, wege: WEGE.map(w => ({ id: w.id, name: w.name, ergebnis: 'ok', produkt: 'x', befunde: [] })) };
    standAblegen(ziel, l);
    standAblegen(ziel, { ...l, geprueftAm: tag(1).toISOString() });
    assert.equal(JSON.parse(fs.readFileSync(ziel, 'utf8')).ergebnis, 'ok');
    assert.equal(fs.readFileSync(path.join(dir, 'shopwache', 'warenkorb-verlauf.jsonl'), 'utf8').trim().split('\n').length, 2);
    fs.writeFileSync(ziel, '{kaputt');
    assert.doesNotThrow(() => standAblegen(ziel, l));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('To-do: Alarm rot mit Weg und Befund, Hinweis erst ab drei Tagen, ok und nicht pruefbar still', () => {
  const todos = w => leiteTodosAb({ shopwache: { verfuegbar: false, warenkorb: { geprueftAm: JETZT.toISOString(), wege: w } } }, { sicht: 'website', jetzt: JETZT }).filter(t => t.id === 'warenkorbwache');
  assert.deepEqual(todos([{ name: 'Muster', ergebnis: 'ok' }]), []);
  assert.deepEqual(todos([{ name: 'Muster', ergebnis: 'nicht_pruefbar', nichtPruefbarTage: 2 }]), []);
  const rot = todos([{ name: 'Muster', ergebnis: 'kaputt', befunde: ['Zeile fehlt'], kaputtSeit: JETZT.toISOString() }]);
  assert.equal(rot.length, 1);
  assert.equal(rot[0].ton, 'crit');
  assert.match(rot[0].titel, /Muster.*kaputt/);
  assert.match(rot[0].kontext, /Zeile fehlt/);
  const hinweis = todos([{ name: 'Paketware mit Fläche', ergebnis: 'nicht_pruefbar', nichtPruefbarTage: 3, grund: 'Sperre' }]);
  assert.equal(hinweis[0].ton, 'warn');
  assert.match(hinweis[0].titel, /seit 3 Tagen nicht prüfbar/);
  assert.deepEqual(leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: JETZT.toISOString(), befunde: [] } }, { sicht: 'website', jetzt: JETZT }).filter(t => t.id === 'warenkorbwache'), []);
});

const FEHLT = { ergebnis: 'nicht_pruefbar', art: 'unpassend', grund: 'Rechner fehlt: Maßrechner', rechnerFehlt: true };
const NICHT_DA = { ergebnis: 'nicht_pruefbar', art: 'unpassend', grund: 'Produkt nicht gefunden (404)' };

test('Weg: Rechner fehlt auf drei Produkten und das vierte ist 404 = kaputt, nicht "nicht pruefbar"', async () => {
  const r = await fuehreWegAus(WEGE[1], [{ handle: 'a' }, { handle: 'b' }, { handle: 'c' }, { handle: 'd' }], async (_, p) => (p.handle === 'd' ? NICHT_DA : FEHLT));
  assert.equal(r.ergebnis, 'kaputt');
  assert.match(r.befunde[0], /Rechner fehlt auf 3 von 4 Testprodukten: a, b, c/);
});

test('Weg: Rechner fehlt auf drei Produkten, das vierte endet im Netzfehler = kaputt; mit Bot-Sperre bleibt es nicht pruefbar', async () => {
  const vier = [{ handle: 'a' }, { handle: 'b' }, { handle: 'c' }, { handle: 'd' }];
  const mit = letzter => fuehreWegAus(WEGE[1], vier, async (_, p) => (p.handle === 'd' ? letzter : FEHLT));
  const netz = await mit({ ergebnis: 'nicht_pruefbar', grund: 'Seite nicht erreichbar: Zeitlimit' });
  assert.equal(netz.ergebnis, 'kaputt');
  assert.match(netz.befunde[0], /Rechner fehlt auf 3 von 4 Testprodukten: a, b, c/);
  const sperre = await mit({ ergebnis: 'nicht_pruefbar', grund: 'HTTP 429', sperre: true });
  assert.equal(sperre.ergebnis, 'nicht_pruefbar');
  assert.equal(sperre.sperre, true);
});

test('Weg: Rechner fehlt nur auf einem Produkt und das zweite ist 404 = nicht pruefbar (kein Alarm auf einen Einzelfall)', async () => {
  const r = await fuehreWegAus(WEGE[1], [{ handle: 'a' }, { handle: 'b' }], async (_, p) => (p.handle === 'a' ? FEHLT : NICHT_DA));
  assert.equal(r.ergebnis, 'nicht_pruefbar');
});

test('Weg: Rechner fehlt auf drei Produkten, das vierte klappt = ok mit Hinweis in der Tabelle', async () => {
  const r = await fuehreWegAus(WEGE[1], [{ handle: 'a' }, { handle: 'b' }, { handle: 'c' }, { handle: 'd' }], async (_, p) => (p.handle === 'd' ? { ergebnis: 'ok', befunde: [] } : FEHLT));
  assert.equal(r.ergebnis, 'ok');
  assert.equal(r.produkt, 'd');
  assert.deepEqual(r.hinweise, ['Rechner fehlt auf 3 von 4 Testprodukten: a, b, c']);
  const stand = neuerStand(null, { geprueftAm: JETZT.toISOString(), versuche: 1, wege: [r] });
  assert.equal(stand.alarm, false);
  assert.deepEqual(stand.wege[0].hinweise, r.hinweise, 'der Hinweis bleibt im Stand');
});

test('Lauf mit --nur: nicht gefahrene Wege bleiben unveraendert und zaehlen nicht als weiterer Tag', () => {
  const nicht = (id, tage, tagText) => ({ id, name: id, ergebnis: 'nicht_pruefbar', grund: 'Netz', tag: tagText, nichtPruefbarTage: tage });
  const vorher = { geprueftAm: JETZT.toISOString(), versuche: 1, wege: [nicht('meterware', 2, '2026-12-22'), nicht('massteppich', 0, '2026-12-22')] };
  const morgen = tag(1);
  const neu = neuerStand(vorher, {
    geprueftAm: morgen.toISOString(), versuche: 1,
    wege: [{ ...vorher.wege[0], nichtGefahren: true }, { id: 'massteppich', name: 'massteppich', ergebnis: 'ok', produkt: 'x', befunde: [] }],
  });
  const meter = neu.wege.find(w => w.id === 'meterware');
  assert.equal(meter.nichtPruefbarTage, 2, 'bleibt bei 2 Tagen');
  assert.equal(meter.tag, '2026-12-22');
  assert.equal('nichtGefahren' in meter, false);
  assert.equal(neu.hinweis, false, 'kein Hinweis durch einen Lauf, der den Weg gar nicht gefahren ist');
  assert.equal(neu.wege.find(w => w.id === 'massteppich').ergebnis, 'ok');
});

test('Korb-Vergleich: Einzelpreis zaehlt nach Abzug einer Aktion (final_price), nicht der Preis davor', () => {
  const zeile = { quantity: 4, price: 13250, final_price: 11263, final_line_price: 45052, properties: {} };
  assert.deepEqual(korbBefunde({ items: [zeile], item_count: 4 }, { menge: 4, einzelCent: 11263, summeCent: 45052, angezeigtCent: 45052 }), []);
  assert.match(korbBefunde({ items: [zeile], item_count: 4 }, { einzelCent: 13250 })[0], /Einzelpreis im Warenkorb 112,63 € statt 132,50 €/);
});

test('Korb Massteppich: Festpreis-Zeile und Rueckfall sind erlaubt, Fehler werden benannt', () => {
  const fest = { items: [{ quantity: 1, price: 29400, final_price: 29400, final_line_price: 29400, properties: { _Form: 'Rechteck', _Maße: '200 × 300 cm' } }], item_count: 1 };
  const m = { breiteCm: 200, laengeCm: 300, angezeigtCent: 29400 };
  assert.deepEqual(massKorbBefunde(fest, m), []);
  const rueck = { items: [
    { quantity: 599, price: 49, final_price: 49, final_line_price: 29351, properties: { Form: 'Rechteck', 'Maße': '200 × 300 cm' } },
    { quantity: 49, price: 1, final_price: 1, final_line_price: 49, properties: { 'Zu Teppich': 'x' } },
  ], item_count: 648 };
  assert.deepEqual(massKorbBefunde(rueck, m), []);
  assert.match(massKorbBefunde({ items: [], item_count: 0 }, m)[0], /Warenkorb leer/);
  assert.match(massKorbBefunde({ items: [{ ...fest.items[0], quantity: 2 }] }, m).join(' '), /Menge 2 statt 1/);
  assert.match(massKorbBefunde(fest, { ...m, angezeigtCent: 28000 }).join(' '), /294,00 €, angezeigt waren 280,00 €/);
  assert.match(massKorbBefunde(fest, { ...m, laengeCm: 250 }).join(' '), /Maße: im Warenkorb „200 × 300 cm“ statt „200 × 250 cm“/);
  assert.match(massKorbBefunde(fest, { ...m, angezeigtCent: null }).join(' '), /nicht lesbar/);
  const klein = { items: [{ quantity: 12, price: 49, final_price: 49, final_line_price: 588, properties: { Form: 'Rechteck', 'Maße': '200 × 300 cm' } }] };
  assert.match(massKorbBefunde(klein, { ...m, angezeigtCent: 588 }).join(' '), /Menge im Warenkorb 12, erwartet mindestens 599/);
});
