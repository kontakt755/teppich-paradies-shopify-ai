// Formen im Rechenkern (assets/tp-masstepich-rechnung.js): abgerechnet wird
// immer das umschliessende Rechteck (die "Box"), die Kante je Form. Der erste
// Teil haelt fest, dass Rechteck, Rund und Oval unveraendert rechnen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const M = globalThis.TPMass;

const NEUE = ['oval-gerade', 'halbrund', 'viertelkreis', 'abgerundete-ecken', 'dreieck', 'sechseck', 'achteck'];
const g = { minW: 50, minL: 50, maxW: 400, maxL: 1000 };

// --- Unveraendert: Rechteck, Rund, Oval --------------------------------------

// Referenz: die Formeln vor Einfuehrung der weiteren Formen.
const alt = {
  flaeche: (f, w, l) => (f === 'rund' ? (w * w) / 10000 : (w * l) / 10000),
  umfang(f, w, l) {
    if (f === 'rund') return (Math.PI * w) / 100;
    if (f === 'oval') {
      const a = w / 200, b = l / 200;
      return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    }
    return (2 * (w + l)) / 100;
  },
};

test('Rechteck, Rund und Oval: Flaeche, Kante, Gewicht und Endpreis wie bisher', () => {
  for (const f of ['rechteck', 'rund', 'oval']) {
    for (const w of [50, 99, 100, 201, 237, 399]) {
      for (const l of [50, 150, 301, 368, 1000]) {
        const wo = `${f} ${w} x ${l}`;
        assert.equal(M.abrechnungsflaecheM2(f, w, l), alt.flaeche(f, w, l), wo);
        assert.equal(M.umfangM(f, w, l), alt.umfang(f, w, l), wo);
        assert.equal(M.gewichtKg(f, w, l, 2.5), alt.flaeche(f, w, l) * 2.5, wo);
        const einheiten = Math.max(1, Math.ceil(alt.flaeche(f, w, l) * 100 - 1e-9));
        const kante = Math.round(alt.umfang(f, w, l) * 100) * 19;
        assert.equal(M.summeCent({ form: f, w, l, preisCent: 89, mindestCent: 0, kettelCent: 19 }), einheiten * 89 + kante, wo);
      }
    }
  }
});

test('Rechteck, Rund und Oval: Massmeldungen wie bisher', () => {
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 40, l: 30, ...g }), ['Breite mindestens 50 cm.', 'Länge mindestens 50 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'oval', w: 450, l: 500, ...g }), ['Eine Seite darf höchstens 400 cm messen.']);
  assert.deepEqual(M.pruefeMasse({ form: 'rund', w: 40, ...g }), ['Durchmesser mindestens 50 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'rund', w: 401, ...g }), ['Durchmesser höchstens 400 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'rund', w: 200, maxW: 400, maxL: 150, richtung: 'laengs' }), ['Durchmesser höchstens 150 cm entlang der Rolle.']);
  // Rund hatte nie eine Gewichtsgrenze - bleibt so.
  assert.deepEqual(M.pruefeMasse({ form: 'rund', w: 300, ...g, maxKg: 10, kgProQm: 4 }), []);
  assert.deepEqual(M.pruefeMasse({ form: 'rechteck', w: 0, l: 0, ...g }), ['Bitte Maße eingeben.']);
});

// --- Neue Formen: Eingabe, Box, Kante -----------------------------------------

test('Eingabeart je Form', () => {
  assert.equal(M.eingabe('rechteck'), 'seiten');
  assert.equal(M.eingabe('oval'), 'seiten');
  assert.equal(M.eingabe('oval-gerade'), 'seiten');
  assert.equal(M.eingabe('abgerundete-ecken'), 'seiten');
  assert.equal(M.eingabe('dreieck'), 'seiten');
  assert.equal(M.eingabe('rund'), 'durchmesser');
  assert.equal(M.eingabe('sechseck'), 'durchmesser');
  assert.equal(M.eingabe('achteck'), 'durchmesser');
  assert.equal(M.eingabe('viertelkreis'), 'radius');
  assert.equal(M.eingabe('halbrund'), 'breite');
});

test('Box: das umschliessende Rechteck je Form', () => {
  for (const f of ['rechteck', 'oval', 'oval-gerade', 'abgerundete-ecken', 'dreieck']) {
    assert.deepEqual(M.boxCm(f, 200, 300), { b: 200, l: 300 }, f);
  }
  for (const f of ['rund', 'sechseck', 'achteck', 'viertelkreis']) {
    assert.deepEqual(M.boxCm(f, 150, 999), { b: 150, l: 150 }, f);
  }
  assert.deepEqual(M.boxCm('halbrund', 200, 999), { b: 200, l: 100 });
  assert.deepEqual(M.boxCm('halbrund', 199), { b: 199, l: 100 }, 'Tiefe aufgerundet');
});

test('Abgerechnete Flaeche und Gewicht ueber die Box', () => {
  assert.equal(M.abrechnungsflaecheM2('oval-gerade', 200, 300), 6);
  assert.equal(M.abrechnungsflaecheM2('abgerundete-ecken', 200, 300), 6);
  assert.equal(M.abrechnungsflaecheM2('dreieck', 200, 300), 6);
  assert.equal(M.abrechnungsflaecheM2('halbrund', 200), 2);
  assert.equal(M.abrechnungsflaecheM2('halbrund', 199), 1.99);
  assert.equal(M.abrechnungsflaecheM2('viertelkreis', 150), 2.25);
  assert.equal(M.abrechnungsflaecheM2('sechseck', 200), 4);
  assert.equal(M.abrechnungsflaecheM2('achteck', 200), 4);
  assert.equal(M.gewichtKg('halbrund', 200, 0, 3), 6);
});

test('Kante je Form', () => {
  // Oval mit geraden Seiten: zwei Geraden plus ein Kreis mit der kurzen Seite.
  assert.equal(M.umfangM('oval-gerade', 200, 300), (2 * 100 + Math.PI * 200) / 100);
  assert.equal(M.umfangM('oval-gerade', 300, 200), M.umfangM('oval-gerade', 200, 300), 'Reihenfolge egal');
  assert.equal(M.kanteEinheiten(M.umfangM('oval-gerade', 200, 300)), 828);
  // Halbrund: Bogen plus gerade Seite.
  assert.equal(M.umfangM('halbrund', 200), (Math.PI * 100 + 200) / 100);
  assert.equal(M.kanteEinheiten(M.umfangM('halbrund', 200)), 514);
  // Echte Kontur statt Box (Formeln: qa/tests/masstepich-formzuschlag.test.mjs).
  assert.equal(M.kanteEinheiten(M.umfangM('viertelkreis', 150)), 536);
  assert.equal(M.umfangM('sechseck', 150), 4.5);
  assert.equal(M.kanteEinheiten(M.umfangM('achteck', 150)), 497);
  assert.equal(M.umfangM('abgerundete-ecken', 200, 300), 10, 'ohne Eckradius wie Rechteck');
  assert.equal(M.kanteEinheiten(M.umfangM('dreieck', 200, 300)), 861);
});

test('Endpreis neuer Formen: Box mal Preis plus echte Kante', () => {
  assert.equal(M.summeCent({ form: 'halbrund', w: 200, l: 0, preisCent: 79, mindestCent: 0, kettelCent: 19 }), 200 * 79 + 514 * 19);
  assert.equal(M.summeCent({ form: 'sechseck', w: 200, preisCent: 79, mindestCent: 0, kettelCent: 19 }), 400 * 79 + 600 * 19);
  assert.equal(M.summeCent({ form: 'dreieck', w: 200, l: 300, preisCent: 79, mindestCent: 0, kettelCent: 19 }), 600 * 79 + 861 * 19);
});

test('Rollenverbrauch neuer Formen ueber die Box', () => {
  const v = [];
  for (let cm = 50; cm <= 1000; cm += 25) v.push({ id: cm, cm, available: true });
  assert.equal(M.rollenZuschnitt('halbrund', 300, 0, 400, v).verbrauchCm, 150, 'quer: nur die Tiefe');
  assert.equal(M.rollenZuschnitt('halbrund', 600, 0, 400, v).verbrauchCm, 600, 'breiter als die Rolle: laengs');
  assert.equal(M.rollenZuschnitt('viertelkreis', 180, 0, 400, v).verbrauchCm, 180);
  assert.equal(M.rollenZuschnitt('sechseck', 410, 0, 400, v), null);
  assert.equal(M.rollenZuschnitt('dreieck', 200, 300, 400, v).verbrauchCm, 200);
  assert.equal(M.rollenZuschnitt('halbrund', 300, 0, 400, v, 'laengs').verbrauchCm, 150);
});

// --- Neue Formen: Massgrenzen --------------------------------------------------

test('Zwei-Seiten-Formen pruefen genau wie das Rechteck', () => {
  for (const f of ['oval-gerade', 'abgerundete-ecken', 'dreieck']) {
    for (const [w, l] of [[200, 300], [500, 300], [450, 500], [40, 300], [300, 1001], [300, 0]]) {
      const o = { w, l, ...g, maxKg: 30, kgProQm: 4 };
      assert.deepEqual(M.pruefeMasse({ form: f, ...o }), M.pruefeMasse({ form: 'rechteck', ...o }), `${f} ${w}x${l}`);
    }
  }
});

test('Grenzen bei einem Mass: Radius, Durchmesser, Breite', () => {
  assert.deepEqual(M.masseGrenzen('viertelkreis', g), { min: 50, max: 400 });
  assert.deepEqual(M.masseGrenzen('sechseck', g), { min: 50, max: 400 });
  assert.deepEqual(M.masseGrenzen('achteck', { ...g, maxL: 300, richtung: 'laengs' }), { min: 50, max: 300 });
  // Halbrund: die Tiefe ist die halbe Breite; die breite Seite darf entlang der Rolle liegen.
  assert.deepEqual(M.masseGrenzen('halbrund', g), { min: 100, max: 800 });
  assert.deepEqual(M.masseGrenzen('halbrund', { ...g, maxL: 600 }), { min: 100, max: 600 });
  assert.deepEqual(M.masseGrenzen('halbrund', { ...g, richtung: 'laengs' }), { min: 100, max: 400 });
});

test('Fehlertexte nennen Radius, Durchmesser oder Breite', () => {
  assert.deepEqual(M.pruefeMasse({ form: 'viertelkreis', w: 40, ...g }), ['Radius mindestens 50 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'viertelkreis', w: 401, ...g }), ['Radius höchstens 400 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'sechseck', w: 401, ...g }), ['Durchmesser höchstens 400 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'achteck', w: 40, ...g }), ['Durchmesser mindestens 50 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'halbrund', w: 99, ...g }), ['Breite mindestens 100 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'halbrund', w: 801, ...g }), ['Breite höchstens 800 cm.']);
  assert.deepEqual(M.pruefeMasse({ form: 'halbrund', w: 800, ...g }), []);
  assert.deepEqual(M.pruefeMasse({ form: 'sechseck', w: 0, ...g }), ['Bitte Maße eingeben.']);
});

test('Gewichtsgrenze gilt fuer neue Ein-Mass-Formen wie beim Rechteck', () => {
  const o = { ...g, maxKg: 30, kgProQm: 4 };
  assert.match(M.pruefeMasse({ form: 'sechseck', w: 300, ...o })[0], /^Höchstens 30 kg Versandgewicht/);
  assert.deepEqual(M.pruefeMasse({ form: 'halbrund', w: 300, ...o }), [], '300 x 150 = 4,5 m2');
});

test('Alle neuen Formen sind bekannt', () => {
  for (const f of NEUE) assert.ok(M.boxCm(f, 200, 300).b > 0 && M.umfangM(f, 200, 300) > 0, f);
});
