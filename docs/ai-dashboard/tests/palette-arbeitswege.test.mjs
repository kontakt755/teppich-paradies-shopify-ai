import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

import { offeneSuche, umschlagKennung } from '../lib/muster-packen.mjs';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';

const quelle = fs.readFileSync(new URL('../bausteine/palette.mjs', import.meta.url), 'utf8')
  .replace(/^import.*;\n/gm, '').replace(/^export\s/gm, '');
const navQuelle = fs.readFileSync(new URL('../kern/navigation.mjs', import.meta.url), 'utf8')
  .replace(/^import.*;\n/gm, '').replace(/^export\s/gm, '');
const tick = () => new Promise(resolve => setImmediate(resolve));
// Adresse nur erfunden; im Betrieb kommt sie vom Server (/api/capabilities), nie aus dem Repository.
const WERKBANK = 'https://werkbank.example.invalid/ideen';
function palette({ packliste = null, produkte = [], kundenTreffer = [{ key: 'test', name: 'Synthetischer Kunde' }], rolle = null, dashboards = { werkbank: WERKBANK } } = {}) {
  const fahrten = [], timer = [], druck = [], fenster = [];
  const state = { capabilities: { mode: 'local', dashboards }, tasks: [], session: rolle ? { benutzer: { rolle } } : {} };
  // Echte Regel der Seitenleiste (kern/navigation.mjs), nicht nachgebaut.
  const { dashboardZiel } = vm.runInNewContext(navQuelle + '\n({ dashboardZiel })', { state, URL });
  const api = vm.runInNewContext(quelle + '\n({ paletteItems, paletteFernSuche, paletteFern })', {
    state, AREAS: [], SAVED_VIEWS: [], URLSearchParams,
    offeneSuche, umschlagKennung, kundenLinkWert, plural: (n, a, b) => `${n} ${n === 1 ? a : b}`, ensureMusterPacken: async () => packliste,
    darfAnsicht: view => !['arbeit', 'team'].includes(view), navigate: (...a) => fahrten.push(a),
    setTimeout: fn => { timer.push(fn); return timer.length; }, clearTimeout() {},
    fetchEinkauf: async pfad => pfad.startsWith('/api/kunden')
      ? { treffer: kundenTreffer }
      : { treffer: { items: produkte } },
    oeffneEtikettenDruck: opt => druck.push(opt), dashboardZiel,
    window: { open: (...a) => fenster.push(a) },
  });
  return { ...api, fahrten, timer, druck, fenster };
}

test('Packstation, Bestellungen und Musterlager sind auch fuer Mitarbeiter direkt auffindbar', () => {
  for (const [q, view, params] of [
    ['Packstation', 'kunden', { tab: 'muster' }],
    ['Lexikon', 'lexikon', {}],
    ['Bestellungen', 'kunden', { tab: 'bestellungen', bart: 'ware', bsort: 'wichtigkeit' }],
    ['Musterlager', 'einkauf', { tab: 'musterlager' }],
  ]) {
    const u = palette(), item = u.paletteItems(q)[0];
    assert.equal(item.label, q, 'genau benannter Arbeitsweg steht vor der allgemeinen Aufgabensuche');
    item.run();
    assert.deepEqual(JSON.parse(JSON.stringify(u.fahrten[0])), [view, params]);
  }
});

test('Ziele unter "Mehr" stehen in der Suche mit denselben Worten wie im Menue', () => {
  for (const [q, ziel] of [
    ['Sonderposten', ['sonderposten']],
    ['Social Media', ['social']],
    ['Kunden nach Produkt fragen', ['kunden', { tab: 'anrufe' }]],
  ]) {
    const u = palette(), item = u.paletteItems(q)[0];
    assert.equal(item.label, q);
    item.run();
    assert.deepEqual(JSON.parse(JSON.stringify(u.fahrten[0])), ziel);
  }
  const druck = palette(), aufkleber = druck.paletteItems('Eigene Aufkleber drucken')[0];
  assert.equal(aufkleber.label, 'Eigene Aufkleber drucken');
  aufkleber.run();
  assert.deepEqual(JSON.parse(JSON.stringify(druck.druck)), [{ titel: 'Eigene Aufkleber drucken', allowEditing: false, freierText: true }], 'derselbe Druckdialog wie im Menue');
  const ideen = palette(), werkbank = ideen.paletteItems('Ideen & Fragen')[0];
  assert.equal(werkbank.label, 'Ideen & Fragen');
  werkbank.run();
  assert.deepEqual(JSON.parse(JSON.stringify(ideen.fenster)), [[WERKBANK, '_blank', 'noopener']]);
});

test('Rollen wie im Menue: "lesen" ohne Social Media und Ideen & Fragen, Mitarbeiter ohne Social Media', () => {
  const labels = opt => palette(opt).paletteItems('').concat(...['Social Media', 'Ideen & Fragen', 'Sonderposten', 'Eigene Aufkleber drucken'].map(q => palette(opt).paletteItems(q))).map(i => i.label);
  const lesen = labels({ rolle: 'lesen' });
  assert.ok(!lesen.includes('Social Media'));
  assert.ok(!lesen.includes('Ideen & Fragen'));
  assert.ok(lesen.includes('Sonderposten') && lesen.includes('Eigene Aufkleber drucken'));
  const mitarbeiter = labels({ rolle: 'mitarbeiter' });
  assert.ok(!mitarbeiter.includes('Social Media'), 'im Menue data-nicht-mitarbeiter');
  assert.ok(mitarbeiter.includes('Ideen & Fragen') && mitarbeiter.includes('Sonderposten'));
  // Ohne Adresse vom Server und mit einer Adresse ohne https gibt es den Punkt nicht - wie in der Seitenleiste.
  assert.ok(!palette({ dashboards: {} }).paletteItems('Ideen & Fragen').some(i => i.label === 'Ideen & Fragen'));
  assert.ok(!palette({ dashboards: { werkbank: 'http://werkbank.example.invalid' } }).paletteItems('Ideen & Fragen').some(i => i.label === 'Ideen & Fragen'));
});

test('Genau eingetippter Menuename steht vor gleichnamigen Produkten', async () => {
  const u = palette({ kundenTreffer: [], produkte: [1, 2, 3, 4, 5].map(n => ({ titel: `Testteppich ${n} – Sonderposten`, handle: `t${n}` })) });
  u.paletteFernSuche('Sonderposten', () => {});
  u.timer.shift()();
  await tick();
  const zeilen = u.paletteItems('Sonderposten');
  assert.equal(zeilen[0].label, 'Sonderposten');
  assert.equal(zeilen.filter(i => i.kind === 'Produkt').length, 5, 'die Produkte bleiben darunter');
});

test('Aufgabensuche uebernimmt den eingegebenen Text in die vorhandene Teamliste', () => {
  const u = palette();
  const q = 'Synthetische Rückfrage';
  const item = u.paletteItems(q).find(i => i.kind === 'Aufgaben');
  assert.ok(item);
  item.run();
  assert.deepEqual(JSON.parse(JSON.stringify(u.fahrten[0])), ['organisation', { ob: 'team-aufgaben', oa: 'alle', og: 'alles', oq: q }]);
});

test('Kundentreffer fuehrt mit dem Kurzwert in die Akte, nie mit dem Klartext-Schluessel', async () => {
  const key = 'email:test.kunde@example.invalid';
  const u = palette({ kundenTreffer: [{ key, name: 'Synthetischer Kunde' }] });
  u.paletteFernSuche('Synthetisch', () => {});
  u.timer.shift()();
  await tick();
  u.paletteItems('Synthetisch').find(i => i.kind === 'Kunde').run();
  assert.deepEqual(JSON.parse(JSON.stringify(u.fahrten[0])), ['kunden', { kunde: kundenLinkWert(key) }]);
  assert.doesNotMatch(JSON.stringify(u.fahrten[0]), /example|email/);
});

test('Treffer ueber eine Nummer sagt unter dem Namen, worueber er gefunden wurde', async () => {
  const u = palette({ kundenTreffer: [{ key: 'test', name: 'Synthetischer Kunde', trefferNummer: { art: 'Sendungsnummer', nummer: 'TEST123456', bestellung: '#P1' } }] });
  u.paletteFernSuche('TEST123456', () => {});
  u.timer.shift()();
  await tick();
  const zeile = u.paletteItems('TEST123456').find(i => i.kind === 'Kunde');
  assert.match(zeile.sub, /^Sendungsnummer TEST123456 \(#P1\)/);
});

test('waehrend einer neuen Suche erscheinen keine Kunden zum alten Suchwort', async () => {
  const u = palette();
  u.paletteFernSuche('Testname', () => {});
  u.timer.shift()();
  await tick();
  assert.equal(u.paletteFern.kunden.length, 1);
  u.paletteFernSuche('Anderer Name', () => {});
  assert.equal(u.paletteFern.kunden.length, 0);
  assert.equal(u.paletteItems('Anderer Name').some(i => i.kind === 'Kunde'), false);
});

test('verzoegerte Treffer zur alten Eingabe werden nicht in die neue Suche uebernommen', async () => {
  const u = palette();
  u.paletteFernSuche('Alt', () => {});
  u.timer.shift()();
  u.paletteFernSuche('Neu', () => {});
  await tick();
  assert.equal(u.paletteFern.kunden.length, 0);
  assert.equal(u.paletteFern.q, 'Neu');
});

// Erfundene Daten: auf dem Muster steht der Lieferantenname, im Shop heisst das Produkt anders.
const muster = (id, shop, farbe, sku, produktname, farbnummer) => ({ lineItemId: id, bestellt: { titel: `Muster ${shop}`, farbe }, etikett: { serie: shop, farbe, sku },
  vorher: { produktname, farbnummer, kollektion: 'Linie 029', hersteller: null, artikelnummer: sku } });
const umschlag = (n, bereich, m) => ({ packSchluessel: `order${n}`, name: `Testkunde ${n}`, bereich, bestellungen: [{ orderId: `order${n}`, orderName: `#T${n}` }], muster: m });
const packliste = {
  verfuegbar: true,
  kunden: [
    umschlag(1, 'warten', [muster('l1', 'Shopname Eins', 'Hellgrau (073)', 'SKU_1', 'Teppichboden ORION 400 cm 029 Linie', '073')]),
    umschlag(2, 'warten', [muster('l2', 'Shopname Zwei', 'Grau (8H73)', 'SKU_2', 'Andere Ware 8H73', '8H73')]),
    umschlag(3, 'gepackt', [muster('l3', 'Shopname Drei', 'Blau (051)', 'SKU_3', 'Teppichboden VEGA 400 cm 029 Linie', '051')]),
  ],
  ausserhalb: [],
};
async function suche(q, optionen = {}) {
  const u = palette({ packliste, kundenTreffer: [], ...optionen });
  u.paletteFernSuche(q, () => {});
  u.timer.shift()();
  await tick();
  return { ...u, zeilen: u.paletteItems(q) };
}

test('Muster in der Hand: Lieferantenname und Farbnummer fuehren oben zur selben Bestellung wie in der Packstation', async () => {
  const u = await suche('Linie 029 Orion 73', { produkte: [{ titel: 'Shopname Eins', handle: 'eins' }] });
  const [erste] = u.zeilen;
  assert.equal(erste.kind, 'Muster', 'steht vor dem Produkt');
  assert.equal(erste.label, '#T1 Testkunde 1');
  assert.match(erste.sub, /Auf dem Muster: Teppichboden ORION/);
  assert.deepEqual(offeneSuche(packliste.kunden, 'Linie 029 Orion 73').treffer.map(t => t.packSchluessel), ['order1'], 'gleiche Funktion, gleicher Treffer');
  erste.run();
  assert.deepEqual(JSON.parse(JSON.stringify(u.fahrten[0])), ['kunden', { tab: 'muster', mpq: 'Linie 029 Orion 73' }]);
});

test('Nur eine fertige Bestellung passt genau: oben steht sie, der Klick zeigt sie in der Packstation', async () => {
  const u = await suche('Linie 029 Vega 51');
  const z = u.zeilen.find(i => i.kind === 'Muster');
  assert.equal(z.label, '1 fertige Bestellung zu „Linie 029 Vega 51“');
  z.run();
  assert.deepEqual(JSON.parse(JSON.stringify(u.fahrten[0])), ['kunden', { tab: 'muster', mpq: 'Linie 029 Vega 51', mpfertig: 'Linie 029 Vega 51' }]);
});

test('Teiltreffer verdraengen keinen genannten Arbeitsweg, und Enter beim Kundennamen bleibt beim Kunden', async () => {
  const breit = await suche('Musterlager');
  assert.equal(breit.zeilen[0].label, 'Musterlager');
  const name = await suche('Testkunde 1', { kundenTreffer: [{ key: 'k1', name: 'Testkunde 1' }] });
  assert.deepEqual(Array.from(name.zeilen.slice(0, 2), i => i.kind), ['Kunde', 'Muster']);
});

test('Viele Umschlaege ergeben eine Zeile; ohne Treffer und ohne Packliste keine', async () => {
  const viele = { verfuegbar: true, ausserhalb: [], kunden: [1, 2, 3, 4].map(n => umschlag(n, 'warten', [muster(`l${n}`, 'Gleich', 'Grau', `S${n}`, 'Gleiche Ware', `${n}`)])) };
  const u = await suche('Gleiche Ware', { packliste: viele });
  assert.deepEqual(Array.from(u.zeilen.filter(i => i.kind === 'Muster'), i => i.sub), ['4 Bestellungen passen']);
  assert.equal((await suche('gibtsnicht')).zeilen.some(i => i.kind === 'Muster'), false);
  assert.equal((await suche('Orion', { packliste: { verfuegbar: false } })).zeilen.some(i => i.kind === 'Muster'), false);
});

test('Antwort zu alter Eingabe: Muster gehoeren nicht in die neue Suche', async () => {
  const u = await suche('Orion');
  u.paletteFernSuche('Vega', () => {});
  assert.equal(u.paletteItems('Vega').some(i => i.kind === 'Muster'), false);
});

test('Weiteres Dashboard der Auftrags-App heisst nicht "Laden" wie der erste Menuepunkt (23.12.2026)', () => {
  const state = { capabilities: { dashboards: { laden: 'https://laden.example.invalid/' } }, session: {} };
  const { dashboardZiel } = vm.runInNewContext(navQuelle + '\n({ dashboardZiel })', { state, URL });
  const menue = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/data-nav="laden"[^>]*>[\s\S]*?<\/a>/)[0];
  assert.match(menue, />\s*Laden\s*</, 'erster Menuepunkt heisst Laden');
  const ziel = dashboardZiel('laden');
  assert.ok(ziel);
  assert.notEqual(ziel.text, 'Laden');
  assert.match(ziel.text, /Auftrags-App/);
});
