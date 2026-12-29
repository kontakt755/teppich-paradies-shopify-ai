// Durchsicht 2026-12-17: Faelle, in denen ein Rechner etwas anbot, das der
// Warenkorb oder der Konfigurator nicht verkauft. Rechnen mit den echten Funktionen.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../../assets/tp-raummass.js');
require('../../assets/tp-masstepich-rechnung.js');
const RM = globalThis.TPRaummass;
const M = globalThis.TPMass;
const lies = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

const preis = (art, w, l) => Math.ceil(w * l / 10000) * (art === 'raum' ? 75 : 55.9);
const basis = { rollen: [400, 500], raum: true, maxRaum: 490, preis, minLaenge: 100, maxLaenge: 5000 };
const alle = (v) => [v.empfohlen, v.alternative, v.genau, v.andereRichtung, v.teilung].filter(Boolean);

test('Raumhilfe: schmaler Flur 350 x 80 ergibt 100 cm statt 90 cm Laenge', () => {
  const v = RM.rolleVorschlag({ ...basis, breite: 350, laenge: 80 });
  assert.deepEqual([v.empfohlen.breite, v.empfohlen.laenge, v.empfohlen.angehoben], [400, 100, true]);
  for (const k of alle(v)) assert.ok(k.laenge >= 100, k.art + ' ' + k.laenge);
});

test('Raumhilfe: nichts ueber der verfuegbaren Laenge', () => {
  const v = RM.rolleVorschlag({ ...basis, rollen: [400], raum: false, maxLaenge: 750, breite: 350, laenge: 760 });
  assert.equal(v.empfohlen, null);
  assert.equal(v.genau, null);
  // Zwei Stuecke nebeneinander zaehlen zusammen: 2 x 360 = 720 cm passt noch.
  assert.equal(v.zwei.stuecke[0].laenge, 360);
  const eng = RM.rolleVorschlag({ ...basis, rollen: [400], raum: false, maxLaenge: 700, breite: 350, laenge: 760 });
  assert.equal(eng.zwei, null);
  assert.equal(eng.naht, true);
});

test('Raumhilfe: Mindestbestelllaenge 8 m steht schon im Vorschlag', () => {
  const v = RM.rolleVorschlag({ ...basis, raum: false, rollen: [400], minLaenge: 800, breite: 380, laenge: 450 });
  assert.equal(v.empfohlen.laenge, 800);
  assert.equal(v.empfohlen.preis, 32 * 55.9);
});

test('Raumhilfe: Dielenrichtung haelt dieselben Grenzen ein', () => {
  const v = RM.rolleVorschlag({ ...basis, raum: false, breite: 350, laenge: 80, richtung: 'laenge' });
  assert.equal(v.empfohlen.laenge, 100);
});

test('Raumhilfe: innerhalb der Grenzen aendert sich nichts', () => {
  const ohne = { ...basis, breite: 350, laenge: 550 };
  delete ohne.minLaenge; delete ohne.maxLaenge;
  assert.deepEqual(RM.rolleVorschlag({ ...basis, breite: 350, laenge: 550 }), RM.rolleVorschlag(ohne));
});

test('Rechner gibt beide Grenzen an die Raumhilfe', () => {
  const block = lies('blocks/tp-rollware-rechner.liquid');
  assert.match(block, /data-min-laenge-cm="\{\{ tp_rc_rolle_cm \| default: tp_rc_min_laenge_cm \| at_least: 100 \}\}"/);
  assert.match(block, /data-max-laenge-cm=/);
});

const src = lies('assets/tp-teppich-rechner.js');
const start = src.indexOf('  function rollenVerbrauch(');
const { preisFuer, preisFuerMasse } = vm.runInNewContext('(function(){' + src.slice(start, src.indexOf('\n  function el(', start)) + '\nreturn { preisFuer, preisFuerMasse }; })()');
const rolle = { art: 'cover', max_l: 1000, mindest: 0, kg_qm: 0, max_kg: 0, farben: [{ id: 1, p: 50, alt: 0, w: 400 }] };
const passt = (t, w, l) => preisFuer(M, t, null, w, l, null).passt;

test('Massrechner: gerichtete Restrolle wird nicht gedreht', () => {
  const t = { ...rolle, laengs: true, zs_max: 1000 };
  assert.equal(passt(t, 500, 300), false);
  assert.equal(passt(t, 300, 500), true);
  assert.equal(passt(rolle, 500, 300), true, 'ohne Richtung wie bisher');
});

test('Massrechner: Restlaenge der Rolle begrenzt, wie TPMass.rollenZuschnitt', () => {
  const varianten = [{ cm: 400, available: true }, { cm: 600, available: false }];
  for (const laengs of [true, false]) {
    const t = { ...rolle, zs_max: 400, ...(laengs ? { laengs: true } : {}) };
    for (const [w, l] of [[300, 600], [300, 400], [200, 380], [390, 390], [380, 200], [100, 500]]) {
      const z = M.rollenZuschnitt('rechteck', w, l, 400, varianten, laengs ? 'laengs' : '');
      assert.equal(passt(t, w, l), !!(z && z.ausreichend), `${laengs} ${w}x${l}`);
    }
  }
  assert.equal(passt({ ...rolle, zs_max: 0 }, 200, 300), false, 'ausverkaufte Rolle');
});

test('Treppenkante: vor dem Absenden zaehlt der echte Warenkorb, nicht der alte Merker', () => {
  const lz = lies('assets/tp-laengen-zuschnitt.js');
  const a = lz.indexOf('    function hinzufuegen() {');
  const fn = lz.slice(a, lz.indexOf('\n    function senden() {', a));
  let gelesen = 0, gesendet = 0;
  const c = vm.createContext({ window: {}, inFlight: false, sperrgut: { id: 9 }, sperrgutDa: true, offen: '', cta: {}, zeigen() {}, senden() { gesendet++; },
    stand: { erg: { sperrgut: true, sperrgutCent: 0 } }, fetch: () => { gelesen++; return new Promise(() => {}); } });
  vm.runInContext(fn + '\nhinzufuegen();', c);
  assert.equal(gelesen, 1);
  assert.equal(gesendet, 0, 'nicht ohne Blick in den Warenkorb senden');
  // Aus dem Zurueck-Speicher den Warenkorb neu lesen; das Neurechnen nach jedem
  // pageshow prueft qa/tests/tp-laengen-zuschnitt-zurueck.test.mjs.
  assert.match(lz, /addEventListener\('pageshow', function \(e\) \{[\s\S]{0,120}if \(e\.persisted\) warenkorbLesen\(\);/);
});

test('Raumhilfe: schmale Rollen - Mindestlaenge gilt fuer die Zeile, nicht je Bahn', () => {
  const v = RM.rolleVorschlag({ ...basis, raum: false, rollen: [200, 400], minLaenge: 800, breite: 380, laenge: 450 });
  assert.equal(v.empfohlen.laenge, 800);
  assert.deepEqual([v.teilung.breite, v.teilung.bahnen, v.teilung.bahnLaenge, v.teilung.laenge], [200, 2, 460, 920]);
  assert.equal(v.teilung.preis, 19 * 55.9);
  const flur = RM.rolleVorschlag({ ...basis, raum: false, rollen: [200, 400], breite: 380, laenge: 50 });
  assert.deepEqual([flur.empfohlen.laenge, flur.teilung.laenge], [100, 120]);
  const eng = RM.rolleVorschlag({ ...basis, raum: false, rollen: [200, 400], maxLaenge: 900, breite: 380, laenge: 450 });
  assert.equal(eng.teilung, null, '920 cm gibt es nicht');
});

test('Massrechner: Cover-Restrolle rechnet den Verbrauch gegen die Rolle, nicht gegen das Kundenmass', () => {
  const t = { ...rolle, farben: [{ id: 1, p: 50, alt: 0, w: 390 }], zs_max: 300, zs_rolle: 400 };
  for (const [w, l] of [[300, 395], [300, 401], [310, 395], [200, 300]]) {
    const z = M.rollenZuschnitt('rechteck', w, l, 400, [{ cm: 300, available: true }, { cm: 500, available: false }], '');
    assert.equal(passt(t, w, l), !!(z && z.ausreichend), w + 'x' + l);
  }
});

test('Massrechner: mehrere Teppiche muessen zusammen auf die Restrolle passen', () => {
  const zwei = [{ w: 300, l: 350 }, { w: 300, l: 350 }];
  const t = { ...rolle, zs_max: 400, zs_rolle: 400 };
  assert.equal(preisFuerMasse(M, t, null, zwei.slice(0, 1), null).passt, true);
  const r = preisFuerMasse(M, t, null, zwei, null);
  assert.deepEqual([r.passt, r.grund], [false, 'rolle']);
  assert.equal(preisFuerMasse(M, { ...t, zs_max: 600 }, null, zwei, null).passt, true);
  assert.equal(preisFuerMasse(M, rolle, null, zwei, null).passt, true, 'ohne Restrolle wie bisher');
});

test('Raumhilfe: passt nur die Zugabe nicht mehr, wird sie gekuerzt statt das Stueck gestrichen', () => {
  const e = { ...basis, raum: false, rollen: [400], maxLaenge: 750, breite: 350, laenge: 745 };
  for (const v of [RM.rolleVorschlag(e), RM.rolleVorschlag({ ...e, richtung: 'laenge' })]) {
    assert.deepEqual([v.empfohlen.laenge, v.empfohlen.gekuerzt], [750, true]);
    assert.equal(v.zwei, null);
  }
  const ganz = RM.rolleVorschlag({ ...e, rollen: [200], minLaenge: 1400, maxLaenge: 1400, breite: 190, laenge: 1395 });
  assert.equal(ganz.empfohlen.laenge, 1400);
});

test('Raumhilfe: zwei gleiche Stuecke bleiben auch nach dem Aufrunden in den Grenzen', () => {
  const v = RM.rolleVorschlag({ ...basis, raum: false, rollen: [200], minLaenge: 1001, maxLaenge: 1001, breite: 380, laenge: 400 });
  assert.equal(v.zwei, null, '2 x 501 = 1002 cm gibt es nicht');
});

test('Raumhilfe: angehobenes Mass heisst nie zentimetergenau', () => {
  for (const richtung of [undefined, 'laenge', 'breite']) {
    for (const raum of [true, false]) {
      const v = RM.rolleVorschlag({ ...basis, raum, rollen: [200, 400], minLaenge: 800, breite: 200, laenge: 300, richtung });
      assert.ok(!v.genau || !v.genau.angehoben, JSON.stringify(v.genau));
    }
  }
  assert.equal(RM.rolleVorschlag({ ...basis, minLaenge: 800, breite: 200, laenge: 300 }).genau, null);
  assert.ok(RM.rolleVorschlag({ ...basis, breite: 350, laenge: 550 }).genau, 'ohne Anhebung bleibt die Option');
});
