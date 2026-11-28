// Formzuschlag und echte Umfaenge im Rechenkern (assets/tp-masstepich-rechnung.js).
// Regel je Produkt: Metafeld service.formzuschlag (json), Gruppen rund_oval,
// sonder, anfrage; je Gruppe fest_cent, prozent oder je_lfm_cent (ganze Zahlen).
// Der Zuschlag kommt auf Material + Kettelung (nach Mindestpreis) obendrauf,
// zaehlt nicht in den Mindestpreis und wird aus dem Preis ohne Aktion gerechnet.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const M = globalThis.TPMass;

// --- Echte Umfaenge -----------------------------------------------------------

test('Umfang Sechseck: 3 x d (d von Ecke zu Ecke)', () => {
  assert.equal(M.umfangM('sechseck', 200), 6);
  assert.equal(M.kanteEinheiten(M.umfangM('sechseck', 237)), 711);
});

test('Umfang Achteck: 8 x d x tan(pi/8) (d von Seite zu Seite)', () => {
  assert.equal(M.umfangM('achteck', 200), (8 * 200 * Math.tan(Math.PI / 8)) / 100);
  assert.equal(M.kanteEinheiten(M.umfangM('achteck', 200)), 663);
});

test('Umfang Dreieck (rechtwinklig): a + b + Wurzel(a2 + b2)', () => {
  assert.equal(M.umfangM('dreieck', 300, 400), 12);
  assert.equal(M.kanteEinheiten(M.umfangM('dreieck', 200, 300)), 861);
});

test('Umfang Viertelkreis: pi x r / 2 + 2r', () => {
  assert.equal(M.umfangM('viertelkreis', 200), (Math.PI * 100 + 400) / 100);
  assert.equal(M.kanteEinheiten(M.umfangM('viertelkreis', 150)), 536);
});

test('Umfang abgerundete Ecken: 2(b + l) - (8 - 2pi) x R, ohne Radius wie Rechteck', () => {
  assert.equal(M.umfangM('abgerundete-ecken', 200, 300), 10, 'ohne Eckradius');
  assert.equal(M.umfangM('abgerundete-ecken', 200, 300, 0), 10);
  assert.equal(M.umfangM('abgerundete-ecken', 200, 300, 20), (1000 - (8 - 2 * Math.PI) * 20) / 100);
  assert.equal(M.kanteEinheiten(M.umfangM('abgerundete-ecken', 200, 300, 30)), 948);
  // Der Radius kann hoechstens die halbe kuerzere Seite sein.
  assert.equal(M.umfangM('abgerundete-ecken', 50, 300, 30), M.umfangM('abgerundete-ecken', 50, 300, 25));
  // Rechteck kennt keinen Radius.
  assert.equal(M.umfangM('rechteck', 200, 300, 30), 10);
});

test('Abgerechnete Flaeche bleibt das umschliessende Rechteck', () => {
  assert.equal(M.abrechnungsflaecheM2('dreieck', 200, 300), 6);
  assert.equal(M.abrechnungsflaecheM2('sechseck', 200), 4);
  assert.equal(M.abrechnungsflaecheM2('abgerundete-ecken', 200, 300), 6);
});

test('Summe nutzt den Umfang mit Eckradius', () => {
  const o = { form: 'abgerundete-ecken', w: 200, l: 300, preisCent: 79, mindestCent: 0, kettelCent: 19 };
  assert.equal(M.summeCent(o), 600 * 79 + 1000 * 19);
  assert.equal(M.summeCent({ ...o, radius: 30 }), 600 * 79 + 948 * 19);
});

// --- Formgruppen und Regel ----------------------------------------------------

test('Formgruppe je Form', () => {
  assert.equal(M.zuschlagGruppe('rechteck'), null);
  for (const f of ['rund', 'oval']) assert.equal(M.zuschlagGruppe(f), 'rund_oval', f);
  for (const f of ['oval-gerade', 'halbrund', 'viertelkreis', 'abgerundete-ecken', 'dreieck', 'sechseck', 'achteck']) {
    assert.equal(M.zuschlagGruppe(f), 'sonder', f);
  }
  for (const f of ['organisch', 'schablone', 'skizze']) assert.equal(M.zuschlagGruppe(f), 'anfrage', f);
  assert.equal(M.zuschlagGruppe('unbekannt'), null);
});

test('Regel: fehlendes Metafeld oder fehlende Gruppe = kein Zuschlag', () => {
  for (const roh of [null, undefined, '', {}]) {
    assert.deepEqual(M.zuschlagRegel(roh, 'rund'), { ok: true, regel: null }, JSON.stringify(roh));
  }
  assert.deepEqual(M.zuschlagRegel({ sonder: { fest_cent: 500 } }, 'rund'), { ok: true, regel: null });
  assert.deepEqual(M.zuschlagRegel({ rund_oval: { fest_cent: 500 } }, 'rechteck'), { ok: true, regel: null });
});

test('Regel: jede Art wird gelesen, auch als JSON-Text', () => {
  assert.deepEqual(M.zuschlagRegel({ rund_oval: { fest_cent: 4900 } }, 'oval'), { ok: true, regel: { art: 'fest_cent', wert: 4900 } });
  assert.deepEqual(M.zuschlagRegel({ sonder: { prozent: 15 } }, 'dreieck'), { ok: true, regel: { art: 'prozent', wert: 15 } });
  assert.deepEqual(M.zuschlagRegel('{"sonder":{"je_lfm_cent":250}}', 'achteck'), { ok: true, regel: { art: 'je_lfm_cent', wert: 250 } });
  assert.deepEqual(M.zuschlagRegel({ rund_oval: { fest_cent: 0 } }, 'rund'), { ok: true, regel: { art: 'fest_cent', wert: 0 } });
});

test('Regel: ungueltiger Eintrag = fail closed (Form nicht kaufbar), Rechteck bleibt frei', () => {
  const kaputt = [
    '{kein json',
    [1, 2],
    { rund_oval: { stueck_cent: 500 } },
    { rund_oval: { fest_cent: -1 } },
    { rund_oval: { fest_cent: 1.5 } },
    { rund_oval: { fest_cent: '500' } },
    { rund_oval: { fest_cent: 500, prozent: 5 } },
    { rund_oval: {} },
    { rund_oval: 500 },
    { rund_oval: null },
  ];
  for (const roh of kaputt) {
    assert.deepEqual(M.zuschlagRegel(roh, 'rund'), { ok: false }, JSON.stringify(roh));
    assert.deepEqual(M.zuschlagRegel(roh, 'rechteck'), { ok: true, regel: null }, `Rechteck ${JSON.stringify(roh)}`);
  }
  // Unbekannte Gruppe (Tippfehler) sperrt alle Formen ausser Rechteck.
  assert.deepEqual(M.zuschlagRegel({ 'rund-oval': { fest_cent: 500 } }, 'rund'), { ok: false });
  assert.deepEqual(M.zuschlagRegel({ 'rund-oval': { fest_cent: 500 } }, 'dreieck'), { ok: false });
  // Ein kaputter Eintrag einer Gruppe sperrt nur diese Gruppe.
  const teil = { rund_oval: { fest_cent: 500 }, sonder: { prozent: -5 } };
  assert.deepEqual(M.zuschlagRegel(teil, 'rund'), { ok: true, regel: { art: 'fest_cent', wert: 500 } });
  assert.deepEqual(M.zuschlagRegel(teil, 'halbrund'), { ok: false });
});

test('kaufbar: ungueltige Regel oder faelliger Zuschlag ohne Serviceprodukt sperren die Form', () => {
  const r = { rund_oval: { fest_cent: 4900 }, sonder: { prozent: 0 } };
  assert.equal(M.zuschlagKaufbar(r, 'rund', true), true);
  assert.equal(M.zuschlagKaufbar(r, 'rund', false), false, 'Zuschlag > 0, Serviceprodukt fehlt');
  assert.equal(M.zuschlagKaufbar(r, 'halbrund', false), true, 'Zuschlag 0 braucht kein Serviceprodukt');
  assert.equal(M.zuschlagKaufbar(r, 'rechteck', false), true);
  assert.equal(M.zuschlagKaufbar(null, 'oval', false), true, 'ohne Regel wie heute');
  assert.equal(M.zuschlagKaufbar('{kaputt', 'oval', true), false);
  assert.equal(M.zuschlagKaufbar('{kaputt', 'rechteck', true), true);
});

// --- Rechnung -----------------------------------------------------------------

// 200 x 300 cm Rund/Oval-Box: 600 Einheiten zu 0,79 EUR = 474,00 EUR.
const basis = { form: 'oval', w: 200, l: 300, preisCent: 79, mindestCent: 0, kettelCent: 0 };
const kanteOval = M.kanteEinheiten(M.umfangM('oval', 200, 300)); // 793

test('fest_cent: fester Betrag obendrauf, Material und Kante unveraendert', () => {
  const r = M.rechnung({ ...basis, kettelCent: 19, formzuschlag: { rund_oval: { fest_cent: 4900 } } });
  assert.equal(r.gesperrt, false);
  assert.equal(r.menge, 600);
  assert.equal(r.kanteEinheiten, kanteOval);
  assert.equal(r.kettelCent, kanteOval * 19);
  assert.equal(r.zuschlagCent, 4900);
  assert.equal(r.summeCent, 600 * 79 + kanteOval * 19 + 4900);
  assert.equal(M.summeCent({ ...basis, kettelCent: 19, formzuschlag: { rund_oval: { fest_cent: 4900 } } }), r.summeCent);
});

test('prozent: von Material + Kettelung, kaufmaennisch auf ganze Cent', () => {
  const r = M.rechnung({ ...basis, kettelCent: 19, formzuschlag: { rund_oval: { prozent: 15 } } });
  const grund = 600 * 79 + kanteOval * 19; // 47400 + 15067 = 62467
  assert.equal(r.zuschlagCent, Math.floor((grund * 15 + 50) / 100)); // 9370,05 -> 9370
  assert.equal(r.zuschlagCent, 9370);
  // ,5 rundet auf: 1250 x 1 % = 12,5 -> 13
  assert.equal(M.zuschlagCent({ art: 'prozent', wert: 1 }, { basisCent: 1250, kanteEinheiten: 0 }), 13);
  assert.equal(M.zuschlagCent({ art: 'prozent', wert: 1 }, { basisCent: 1249, kanteEinheiten: 0 }), 12);
});

test('je_lfm_cent: abgerechnete Kante x Satz, auch wenn die Kante im m2-Preis steckt', () => {
  const r = M.rechnung({ ...basis, formzuschlag: { rund_oval: { je_lfm_cent: 250 } } });
  assert.equal(r.kettelCent, 0, 'Kante inklusive: keine Kettelzeile');
  assert.equal(r.kanteEinheiten, kanteOval);
  assert.equal(r.zuschlagCent, Math.floor((kanteOval * 250 + 50) / 100)); // 7,93 m x 2,50 = 19,825 -> 19,83
  assert.equal(r.zuschlagCent, 1983);
  assert.equal(r.summeCent, 47400 + 1983);
});

test('je_lfm_cent nimmt den Umfang mit Eckradius', () => {
  const r = M.rechnung({ form: 'abgerundete-ecken', w: 200, l: 300, radius: 30, preisCent: 79, mindestCent: 0, kettelCent: 0, formzuschlag: { sonder: { je_lfm_cent: 100 } } });
  assert.equal(r.zuschlagCent, 948);
});

test('Gruppe sonder trifft alle Sonderformen, rund_oval nicht', () => {
  const regel = { rund_oval: { fest_cent: 1000 }, sonder: { fest_cent: 2500 } };
  for (const form of ['oval-gerade', 'halbrund', 'viertelkreis', 'abgerundete-ecken', 'dreieck', 'sechseck', 'achteck']) {
    assert.equal(M.rechnung({ form, w: 200, l: 300, preisCent: 79, formzuschlag: regel }).zuschlagCent, 2500, form);
  }
  assert.equal(M.rechnung({ form: 'rund', w: 200, preisCent: 79, formzuschlag: regel }).zuschlagCent, 1000);
  assert.equal(M.rechnung({ form: 'rechteck', w: 200, l: 300, preisCent: 79, formzuschlag: regel }).zuschlagCent, 0);
});

test('Gruppe anfrage wird nie berechnet', () => {
  const r = M.rechnung({ form: 'organisch', w: 200, l: 300, preisCent: 79, formzuschlag: { anfrage: { fest_cent: 9900 } } });
  assert.equal(r.zuschlagCent, 0);
});

test('Mindestpreis: Zuschlag zaehlt nicht mit, Prozent rechnet auf den angehobenen Betrag', () => {
  // 50 x 50 cm Rund: 25 Einheiten = 19,75 EUR, Kante 157 x 19 = 29,83 EUR -> 49,58 EUR.
  // Mindestpreis 99 EUR hebt das Material an; der Zuschlag kommt danach.
  const o = { form: 'rund', w: 50, preisCent: 79, mindestCent: 9900, kettelCent: 19 };
  const ohne = M.rechnung(o);
  const kante = M.kanteEinheiten(M.umfangM('rund', 50)) * 19;
  assert.equal(ohne.menge, Math.ceil((9900 - kante) / 79));
  const fest = M.rechnung({ ...o, formzuschlag: { rund_oval: { fest_cent: 4900 } } });
  assert.equal(fest.menge, ohne.menge, 'Zuschlag hebt die Menge nicht');
  assert.equal(fest.summeCent, ohne.summeCent + 4900);
  const proz = M.rechnung({ ...o, formzuschlag: { rund_oval: { prozent: 10 } } });
  assert.equal(proz.zuschlagCent, Math.floor(((ohne.menge * 79 + kante) * 10 + 50) / 100));
});

test('Pauschale: nicht in der Prozentbasis, aber im Endpreis', () => {
  const r = M.rechnung({ ...basis, pauschaleCent: 1499, formzuschlag: { rund_oval: { prozent: 10 } } });
  assert.equal(r.zuschlagCent, 4740);
  assert.equal(r.summeCent, 47400 + 1499 + 4740);
});

test('Aktion: Zuschlag aus dem Preis ohne Aktion, Streichpreis mit demselben Zuschlag', () => {
  const regel = { rund_oval: { prozent: 10 } };
  const aktion = M.rechnung({ ...basis, preisCent: 71, preisOhneAktionCent: 79, formzuschlag: regel });
  assert.equal(aktion.zuschlagCent, 4740, 'Basis 600 x 0,79 EUR, nicht 0,71 EUR');
  assert.equal(aktion.summeCent, 600 * 71 + 4740);
  const alt = M.rechnung({ ...basis, preisCent: 79, formzuschlag: regel });
  assert.equal(alt.summeCent - aktion.summeCent, 600 * 8, 'Rabatt nur auf das Material');
  // Ein Preis "ohne Aktion" unter dem Preis zaehlt nicht.
  assert.equal(M.rechnung({ ...basis, preisOhneAktionCent: 50, formzuschlag: regel }).zuschlagCent, 4740);
});

test('Ungueltige Regel: Rechnung gesperrt, summeCent null', () => {
  const r = M.rechnung({ ...basis, formzuschlag: { rund_oval: { fest_cent: -5 } } });
  assert.equal(r.gesperrt, true);
  assert.equal(M.summeCent({ ...basis, formzuschlag: { rund_oval: { fest_cent: -5 } } }), null);
  // Rechteck rechnet trotz kaputter Regel.
  assert.equal(M.summeCent({ ...basis, form: 'rechteck', formzuschlag: '{kaputt' }), 47400);
});

test('Ohne Regel rechnet alles wie bisher', () => {
  assert.equal(M.summeCent({ ...basis, kettelCent: 19 }), 600 * 79 + kanteOval * 19);
  assert.equal(M.rechnung({ ...basis }).zuschlagCent, 0);
});
