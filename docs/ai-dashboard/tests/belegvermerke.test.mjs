import test from 'node:test';
import assert from 'node:assert/strict';
import { planeVermerke, versandVorschlag, lieferterminAusText, sendungAusText, teilHinweis, messungAus, avisAnKunde, avisTerminNah } from '../lib/belegvermerke.mjs';
import { beschaffungText, lieferantenStand } from '../lib/beschaffung.mjs';

const pos = (lineItemId, extra = {}) => ({ lineItemId, lieferant: 'D', istMuster: false, eigenleistung: false, sku: `SKU-${lineItemId}`, mengeBestellt: 1,
  eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber: 'kunde' }, ...extra });
const auftrag = (orderId, positionen, extra = {}) => ({ orderId, orderName: `#${orderId}`, lieferanten: [...new Set(positionen.map(p => p.lieferant))], positionen, ...extra });
const beleg = (id, art, orderIds, extra = {}) => ({ id, art, datum: '2026-12-03T10:00:00.000Z', lieferant: 'D', refs: { belegnummer: `V-${id}` },
  zuordnung: { stufe: 'sicher', orderIds }, ...extra });
const STAMM = { lieferanten: { D: { rechnungAmVersandtag: true }, A: { rechnungAmVersandtag: false }, X: { rechnungAmVersandtag: null } } };
const plane = (belege, kandidaten) => planeVermerke({ belege, kandidaten, stammdaten: STAMM });

test('sichere AB und Rechnung: je Position ein Vermerk mit Belegdatum, Beleg und Versandtag-Regel', () => {
  const r = plane([beleg('m1', 'ab', ['1001'], { liefertermin: '2026-12-12' }), beleg('m2', 'rechnung', ['1001'], { datum: '2026-12-04T08:00:00.000Z' })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(r.gestoppt, []);
  assert.deepEqual(r.setzen.map(v => [v.orderId, v.lineItemId, v.art, v.belegId, v.datum]), [
    ['1001', 'l1', 'ab', 'm1', '2026-12-03T10:00:00.000Z'], ['1001', 'l1', 'rechnung', 'm2', '2026-12-04T08:00:00.000Z']]);
  assert.equal(r.setzen[0].liefertermin, '2026-12-12');
  assert.equal(r.setzen[1].amVersandtag, true);
});

test('Fehlzuordnung: nur ein Vorschlag oder keine Zuordnung schreibt nichts', () => {
  for (const stufe of ['vorschlag', 'keine', 'kein_shop']) {
    const r = plane([beleg('m1', 'ab', ['1001'], { zuordnung: { stufe, orderIds: ['1001'] } })], [auftrag('1001', [pos('l1')])]);
    assert.deepEqual(r.setzen, [], stufe);
  }
});

test('Absender unbekannt oder liefert fuer die Bestellung nichts: gestoppt', () => {
  const ohne = plane([beleg('m1', 'rechnung', ['1001'], { lieferant: null })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(ohne.setzen, []);
  assert.match(ohne.gestoppt[0].grund, /Absender/);
  const fremd = plane([beleg('m1', 'rechnung', ['1001'], { lieferant: 'A' })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(fremd.setzen, []);
});

test('Sammelbeleg ueber mehrere Bestellungen: gestoppt', () => {
  const r = plane([beleg('m1', 'rechnung', ['1001', '1002'])], [auftrag('1001', [pos('l1')]), auftrag('1002', [pos('l2')])]);
  assert.deepEqual(r.setzen, []);
  assert.equal(r.gestoppt.length, 2);
});

test('offener Storno stoppt alle Positionen dieses Lieferanten in der Bestellung, ein erledigter nicht', () => {
  const k = [auftrag('1001', [pos('l1')])];
  const offen = plane([beleg('m1', 'ab', ['1001']), beleg('s1', 'storno', ['1001'])], k);
  assert.deepEqual(offen.setzen, []);
  assert.match(offen.gestoppt[0].grund, /Storno/);
  const erledigt = plane([beleg('m1', 'ab', ['1001']), beleg('s1', 'storno', ['1001'], { erledigt: { am: 'x', von: 'y' } })], k);
  assert.equal(erledigt.setzen.length, 1);
});

test('Teilmenge: Hinweis im Beleg, zweite Rechnung oder mehrere Positionen ohne gelesene Mengen stoppen', () => {
  const k = [auftrag('1001', [pos('l1')])];
  assert.equal(teilHinweis({ betreff: 'Rechnung 4711 Teillieferung' }), true);
  assert.equal(teilHinweis({ betreff: 'Rechnung 4711', auszug: 'Die Restmenge folgt in KW 51.' }), true);
  assert.equal(teilHinweis({ betreff: 'Rechnung 4711', auszug: 'Vielen Dank fuer Ihren Auftrag.' }), false);
  const hinweis = plane([beleg('m1', 'rechnung', ['1001'], { betreff: 'Teilrechnung 4711' })], k);
  assert.deepEqual(hinweis.setzen, []);
  assert.match(hinweis.gestoppt[0].grund, /Teil/);
  const zwei = plane([beleg('m1', 'rechnung', ['1001']), beleg('m2', 'rechnung', ['1001'])], k);
  assert.deepEqual(zwei.setzen, [], 'zwei verschiedene Rechnungen = Teilrechnung oder Widerspruch');
  const mehrere = plane([beleg('m1', 'rechnung', ['1001'])], [auftrag('1001', [pos('l1'), pos('l2')])]);
  assert.deepEqual(mehrere.setzen, []);
  assert.match(mehrere.gestoppt[0].grund, /Mengen/);
});

test('gelesene Belegzeilen: nur die genannte Position bekommt den Vermerk, die fehlende ist Teilmenge', () => {
  const k = [auftrag('1001', [pos('l1', { mengeBestellt: 2 }), pos('l2')])];
  const r = plane([beleg('m1', 'rechnung', ['1001'], { preise: { positionen: [{ artikel: 'sku-l1', menge: 2, einheit: 'ST', netto: 10 }] } })], k);
  assert.deepEqual(r.setzen.map(v => [v.lineItemId, v.menge]), [['l1', 2]]);
  assert.deepEqual(r.gestoppt.map(g => g.lineItemId), ['l2']);
  const wenig = plane([beleg('m1', 'rechnung', ['1001'], { preise: { positionen: [{ artikel: 'SKU-l1', menge: 1, einheit: 'ST', netto: 10 }, { artikel: 'SKU-l2', menge: 1, einheit: 'ST', netto: 5 }] } })], k);
  assert.deepEqual(wenig.setzen.map(v => v.lineItemId), ['l2'], 'l1: 1 von 2 Stueck berechnet = Teilmenge');
});

test('dieselbe AB zweimal (geaenderte Fassung, gleiche Vorgangsnummer): die neueste gilt', () => {
  const r = plane([beleg('m1', 'ab', ['1001'], { refs: { belegnummer: 'AB-500123' }, liefertermin: '2026-12-10' }),
    beleg('m2', 'ab', ['1001'], { refs: { belegnummer: 'AB 500123' }, datum: '2026-12-04T10:00:00.000Z', liefertermin: '2026-12-17' })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(r.setzen.map(v => [v.belegId, v.liefertermin]), [['m2', '2026-12-17']]);
});

test('Muster, Eigenleistung, nicht bestellte Positionen und Belege vor der Bestellung bleiben aussen vor', () => {
  const k = [auftrag('1001', [pos('l1', { istMuster: true }), pos('l2', { eigenleistung: true }), pos('l3', { eintrag: null })])];
  assert.deepEqual(plane([beleg('m1', 'ab', ['1001'])], k).setzen, []);
  const alt = plane([beleg('m1', 'rechnung', ['1001'], { datum: '2026-11-20T10:00:00.000Z' })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(alt.setzen, []);
  assert.match(alt.gestoppt[0].grund, /vor der Bestellung/);
});

test('AB vor dem Klick „Bestellt“: gilt, wenn sie nach der Kundenbestellung kam und die Position nie zurückgesetzt wurde', () => {
  // Kunde bestellt am 14.11., AB kommt am 19.11., „Bestellt“ wird erst am 23.11. eingetragen.
  const spaet = { status: 'bestellt', bestelltAm: '2026-11-23T07:00:00.000Z' };
  const ab = extra => beleg('m1', 'ab', ['1001'], { datum: '2026-11-19T06:25:00.000Z', liefertermin: '2026-12-18', ...extra });
  const k = (eintrag, extra = {}) => [auftrag('1001', [pos('l1', { eintrag })], { datum: '2026-11-14T10:00:00.000Z', ...extra })];
  const r = plane([ab()], k(spaet));
  assert.deepEqual(r.gestoppt, []);
  assert.deepEqual(r.setzen.map(v => [v.art, v.belegId, v.liefertermin]), [['ab', 'm1', '2026-12-18']]);
  // Zurückgesetzt und neu bestellt: die alte AB gehört zur alten Bestellung.
  assert.match(plane([ab()], k({ ...spaet, zurueckGesetztAm: '2026-11-22T10:00:00.000Z' })).gestoppt[0].grund, /vor der Bestellung/);
  // AB älter als die Kundenbestellung oder Bestelldatum unbekannt: bleibt außen vor.
  assert.match(plane([ab({ datum: '2026-11-10T08:00:00.000Z' })], k(spaet)).gestoppt[0].grund, /vor der Bestellung/);
  assert.match(plane([ab()], k(spaet, { datum: null })).gestoppt[0].grund, /vor der Bestellung/);
  // Rechnung und Versandmeldung bleiben streng - aus ihnen werden Versandvorschläge.
  const streng = plane([beleg('m2', 'rechnung', ['1001'], { datum: '2026-11-19T06:25:00.000Z' })], k(spaet));
  assert.deepEqual(streng.setzen, []);
  assert.match(streng.gestoppt[0].grund, /vor der Bestellung/);
  assert.deepEqual(plane([beleg('m3', 'versand', ['1001'], { datum: '2026-11-19T06:25:00.000Z' })], k(spaet)).setzen, []);
});

test('AB nur solange die Ware nicht raus ist, Rechnung auch danach (Messung); Ruecknahme bleibt', () => {
  const raus = { status: 'raus', bestelltAm: '2026-12-01T09:00:00.000Z', rausAm: '2026-12-03T12:00:00.000Z' };
  const r = plane([beleg('m1', 'ab', ['1001']), beleg('m2', 'rechnung', ['1001'])], [auftrag('1001', [pos('l1', { eintrag: raus })])]);
  assert.deepEqual(r.setzen.map(v => v.art), ['rechnung']);
  const zurueck = { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', belegvermerke: { zurueck: ['rechnung:m2'] } };
  assert.deepEqual(plane([beleg('m2', 'rechnung', ['1001'])], [auftrag('1001', [pos('l1', { eintrag: zurueck })])]).setzen, []);
});

test('Grosshaendler und Lieferant ohne Angabe: Vermerk ja, Versandtag-Regel nein', () => {
  const a = plane([beleg('m1', 'rechnung', ['1001'], { lieferant: 'A' })], [auftrag('1001', [pos('l1', { lieferant: 'A' })])]);
  assert.equal(a.setzen[0].amVersandtag, false);
  const x = plane([beleg('m1', 'rechnung', ['1001'], { lieferant: 'X' })], [auftrag('1001', [pos('l1', { lieferant: 'X' })])]);
  assert.equal(x.setzen[0].amVersandtag, null);
});

// ---------------------------------------------------------------- Stufe 2: Hinweis

const rechnung = (extra = {}) => ({ belegId: 'm2', datum: '2026-12-03T10:00:00.000Z', quelle: 'beleg', amVersandtag: true, ...extra });
const ware = { lineItemId: 'l1', route: 'DROPSHIP' };

test('vermutlich versendet: nur mit Regel, sicherer Rechnung und Lieferziel Kunde – mit Knopf', () => {
  const v = versandVorschlag(ware, { status: 'bestellt', ueber: 'kunde', belegvermerke: { rechnung: rechnung() } });
  assert.equal(v.art, 'versendet');
  assert.equal(v.knopf, true);
  assert.equal(v.text, 'vermutlich versendet (Rechnung vom 03.12.)');
});

test('Kettler oder Laden als Ziel: „vermutlich unterwegs zu uns“ ohne Versandknopf', () => {
  for (const ueber of ['kettler', 'laden']) {
    const v = versandVorschlag(ware, { status: 'bestellt', ueber, belegvermerke: { rechnung: rechnung() } });
    assert.equal(v.art, 'unterwegs', ueber);
    assert.equal(v.knopf, false);
    assert.match(v.text, /^vermutlich unterwegs zu uns \(Rechnung vom 03\.12\.\)/);
  }
});

test('kein Hinweis: Grosshaendler, leere Regel, verworfen, schon weiter, Muster, kein vermerktes Ziel = kein Knopf', () => {
  assert.equal(versandVorschlag(ware, { status: 'bestellt', ueber: 'kunde', belegvermerke: { rechnung: rechnung({ amVersandtag: false }) } }), null);
  assert.equal(versandVorschlag(ware, { status: 'bestellt', ueber: 'kunde', belegvermerke: { rechnung: rechnung({ amVersandtag: null }) } }), null);
  assert.equal(versandVorschlag(ware, { status: 'bestellt', ueber: 'kunde', belegvermerke: { rechnung: rechnung({ vorschlag: { entscheidung: 'verworfen', am: 'x', von: 'y' } }) } }), null);
  for (const status of ['geliefert', 'raus', 'erledigt', null]) assert.equal(versandVorschlag(ware, { status, ueber: 'kunde', belegvermerke: { rechnung: rechnung() } }), null, String(status));
  assert.equal(versandVorschlag({ ...ware, istMuster: true }, { status: 'bestellt', ueber: 'kunde', belegvermerke: { rechnung: rechnung() } }), null);
  assert.equal(versandVorschlag(ware, { status: 'bestellt', belegvermerke: {} }), null);
  const unvermerkt = versandVorschlag({ lineItemId: 'l1', route: 'DROPSHIP' }, { status: 'bestellt', belegvermerke: { rechnung: rechnung() } });
  assert.equal(unvermerkt.knopf, false, 'Lieferziel nur aus der Stammroute: kein Versandknopf');
});

test('Belegvermerke sind keine Bestaetigung: AB fehlt weiter, der Text nennt Beleg und Datum', () => {
  const e = { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', belegvermerke: { ab: { belegId: 'm1', datum: '2026-12-03T10:00:00.000Z', quelle: 'beleg', liefertermin: '2026-12-12' }, rechnung: rechnung() } };
  assert.equal(lieferantenStand(e, { jetzt: new Date('2026-12-04T10:00:00Z') }).abFehlt, true);
  const t = beschaffungText(e);
  assert.match(t, /AB da \(03\.12\., laut Beleg, noch nicht geprüft\)/);
  assert.match(t, /Liefertermin laut AB 12\.12\.2026/);
  assert.match(t, /Rechnung da \(03\.12\.\)/);
  assert.doesNotMatch(t, /Bestätigter Liefertermin/);
  // Mit den Angaben der AB steht der Termin so da, wie die AB ihn nennt - weiter nur als Vorschlag.
  const mit = { ...e, belegvermerke: { ab: { ...e.belegvermerke.ab, liefertermin: '2026-12-18', angaben: { kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } } } } };
  assert.match(beschaffungText(mit), /Laut AB: Versand ab Werk ca\. Ende KW 51 \(bis 18\.12\.\) \(Vorschlag\) · Versandart laut AB: UPS Standard/);
  assert.equal(lieferantenStand(mit, { jetzt: new Date('2026-12-04T10:00:00Z') }).abFehlt, true);
  // Nach "AB pruefen" gilt der bestaetigte Termin; die Versandart der AB bleibt als Angabe stehen.
  const geprueft = beschaffungText({ ...mit, beschaffung: { ab: { nummer: 'A-1' }, liefertermin: '2026-12-18' } });
  assert.match(geprueft, /Bestätigter Liefertermin 18\.12\.2026/);
  assert.match(geprueft, /Versandart laut AB: UPS Standard/);
  assert.doesNotMatch(geprueft, /Vorschlag/);
  assert.doesNotMatch(beschaffungText({ ...mit, belegvermerke: { ab: { ...mit.belegvermerke.ab, gesperrt: { am: 'x', grund: 'Storno' } } } }), /UPS|KW 51/);
});

// ---------------------------------------------------------------- Lesen aus Text

test('Liefertermin aus dem AB-Text: Datum oder Kalenderwoche, sonst nichts', () => {
  const am = '2026-12-03T10:00:00.000Z';
  assert.equal(lieferterminAusText('Voraussichtlicher Liefertermin: 12.12.2026', am), '2026-12-12');
  assert.equal(lieferterminAusText('Lieferdatum 09.01.27 ab Werk', am), '2027-01-09');
  assert.equal(lieferterminAusText('Liefertermin: KW 51', am), '2026-12-18', 'Freitag der Woche');
  assert.equal(lieferterminAusText('Lieferwoche 2/2027', am), '2027-01-15');
  assert.equal(lieferterminAusText('Ihre Bestellung vom 01.12.2026 haben wir erhalten.', am), null);
  assert.equal(lieferterminAusText('Liefertermin: 12.12.2026 … Liefertermin: 19.12.2026', am), null, 'zwei verschiedene Termine = unklar');
  assert.equal(lieferterminAusText('Liefertermin: 01.06.2025', am), null, 'liegt vor dem Beleg');
  assert.equal(lieferterminAusText('Liefertermin: 31.02.2027', am), null);
});

test('Sendungsnummer aus einer Versandmeldung', () => {
  assert.deepEqual(sendungAusText('Ihre Sendungsnummer: 00340434161094042557 (DHL)'), { nummer: '00340434161094042557', dienst: 'DHL' });
  assert.equal(sendungAusText('Tracking-Nr. 1Z999AA10123456784').nummer, '1Z999AA10123456784');
  assert.equal(sendungAusText('Die Ware geht morgen raus.'), null);
  assert.equal(sendungAusText('Sendungsverfolgung unter www.example.com'), null);
});

// ---------------------------------------------------------------- Messung

test('Messung je Lieferant: Tage Rechnung bis Versand, Vorschlaege bestaetigt/verworfen/offen, Versandmeldungen nur gezaehlt', () => {
  const p = (lieferant, eintrag) => ({ lieferant, weg: 'hersteller', eintrag });
  const m = messungAus({
    positionen: [
      p('D', { status: 'raus', rausAm: '2026-12-03T15:00:00.000Z', belegvermerke: { rechnung: rechnung() } }),
      p('D', { status: 'bestellt', belegvermerke: { rechnung: rechnung({ vorschlag: { entscheidung: 'verworfen', am: 'x', von: 'y' } }) } }),
      p('D', { status: 'bestellt', belegvermerke: { rechnung: rechnung() } }),
      p('A', { status: 'erledigt', rausAm: '2026-12-08T09:00:00.000Z', belegvermerke: { rechnung: rechnung({ amVersandtag: false }) } }),
      { lieferant: 'D', weg: 'uns', eintrag: { status: 'geliefert', geliefertAm: '2026-12-05T09:00:00.000Z', belegvermerke: { rechnung: rechnung() } } },
    ],
    belege: [{ art: 'lieferschein', lieferant: 'D', sendung: { nummer: '123456789012' }, zuordnung: { stufe: 'sicher' } }, { art: 'avis', lieferant: 'D', zuordnung: { stufe: 'keine' } }],
  });
  assert.deepEqual(m.D.vorschlaege, { gesamt: 4, bestaetigt: 2, verworfen: 1, offen: 1 });
  assert.deepEqual(m.D.tage, [0, 2]);
  assert.equal(m.D.trefferquote, 67, 'bestaetigt / (bestaetigt + verworfen)');
  assert.deepEqual(m.D.versandmeldungen, { gesamt: 2, mitSendungsnummer: 1, sicherZugeordnet: 1 });
  assert.deepEqual(m.A.tage, [5]);
  assert.equal(m.A.vorschlaege.gesamt, 0);
});

// ---------------------------------------------------------------- Bestellnummer aus dem Beleg-PDF

test('Bestellnummer im Beleg-PDF: sicher nur mit hinterlegtem Lieferanten und passender Position, sonst Vorschlag', async () => {
  const { ordneZu, ordneAlleZu } = await import('../lib/lieferbelege.mjs');
  const k = [{ orderId: '1001', orderName: '#1001', datum: '2026-12-01T09:00:00Z', lieferanten: ['D'], positionen: [] }, { orderId: '1002', orderName: '#1002', datum: '2026-12-01T09:00:00Z', lieferanten: ['A'], positionen: [] }];
  const b = (lieferant, pdfNummern) => ({ id: 'm1', datum: '2026-12-03T10:00:00Z', lieferant, refs: { pdfNummern } });
  assert.deepEqual(ordneZu(b('D', ['#1001']), k), { stufe: 'sicher', orderIds: ['1001'], grund: '#1001 im Beleg-PDF' });
  assert.equal(ordneZu(b('D', ['#1002']), k).stufe, 'vorschlag', 'Lieferant hat in dieser Bestellung keine Position');
  assert.equal(ordneZu(b(null, ['#1001']), k).stufe, 'vorschlag', 'Absender unbekannt');
  assert.equal(ordneZu(b('D', ['#1001', '#7777']), k).stufe, 'vorschlag', 'eine Nummer im PDF ist keine Bestellung');
  // Eine andere Nummer im PDF spricht gegen die Verknuepfung ueber die Vorgangsnummer.
  const anker = { id: 'a', datum: '2026-12-02T10:00:00Z', von: 'x@lieferant-d.example', domain: 'lieferant-d.example', lieferant: 'D', refs: { betreffNummern: ['#1001'], belegnummer: 'AB-500123' } };
  const folge = { id: 'f', datum: '2026-12-03T10:00:00Z', von: 'x@lieferant-d.example', domain: 'lieferant-d.example', lieferant: 'D', refs: { belegnummer: 'AB-500123', pdfNummern: ['#7777'] } };
  assert.equal(ordneAlleZu([anker, folge], k).find(x => x.id === 'f').zuordnung.stufe, 'keine');
});

// ---------------------------------------------------------------- Codex-Review #2620, Runde 1

test('spaeterer Storno oder verlorene Zuordnung: der bestehende Vermerk wird gesperrt, der Hinweis verschwindet', () => {
  const mit = { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber: 'kunde', belegvermerke: { rechnung: rechnung() } };
  const k = [auftrag('1001', [pos('l1', { eintrag: mit })])];
  const storno = plane([beleg('m2', 'rechnung', ['1001']), beleg('s1', 'storno', ['1001'])], k);
  assert.deepEqual(storno.setzen, []);
  assert.deepEqual(storno.sperren.map(s => [s.orderId, s.lineItemId, s.art, s.belegId]), [['1001', 'l1', 'rechnung', 'm2']]);
  assert.match(storno.sperren[0].grund, /Storno/);
  const weg = plane([beleg('m2', 'rechnung', ['1001'], { zuordnung: { stufe: 'vorschlag', orderIds: ['1001'] } })], k);
  assert.match(weg.sperren[0].grund, /nicht mehr sicher zugeordnet/);
  assert.deepEqual(plane([beleg('m2', 'rechnung', ['1001'])], k).sperren, [], 'alles wie gehabt: nichts zu sperren');
  assert.equal(versandVorschlag(ware, { ...mit, belegvermerke: { rechnung: rechnung({ gesperrt: { am: 'x', grund: 'Storno vom Lieferanten offen' } }) } }), null);
  assert.doesNotMatch(beschaffungText({ ...mit, belegvermerke: { rechnung: rechnung({ gesperrt: { am: 'x', grund: 'y' } }) } }), /Rechnung da/);
});

test('zwei Positionen mit derselben Artikelnummer: eine Belegzeile reicht nicht fuer beide – gestoppt', () => {
  const k = [auftrag('1001', [pos('l1', { sku: 'GLEICH-1' }), pos('l2', { sku: 'gleich 1' })])];
  const r = plane([beleg('m1', 'rechnung', ['1001'], { preise: { positionen: [{ artikel: 'GLEICH-1', menge: 1, einheit: 'ST', netto: 10 }] } })], k);
  assert.deepEqual(r.setzen, []);
  assert.equal(r.gestoppt.length, 2);
  assert.match(r.gestoppt[0].grund, /dieselbe Artikelnummer/);
});

test('Teilrechnung steht nur im PDF: gestoppt; ein Satz in den Lieferbedingungen stoppt nicht', async () => {
  const { teilImPdf } = await import('../lib/belegvermerke.mjs');
  assert.equal(teilImPdf('TEILRECHNUNG Nr. 900123\nPos 1'), true);
  assert.equal(teilImPdf('Restmenge folgt mit separater Lieferung'), true);
  assert.equal(teilImPdf('Rechnung 900123\nTeillieferungen sind zulässig und werden gesondert berechnet.'), false);
  const r = plane([beleg('m1', 'rechnung', ['1001'], { pdf: { am: 'x', teil: true } })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(r.setzen, []);
  assert.match(r.gestoppt[0].grund, /Teil/);
});

test('Messung: eine nachtraeglich erfasste Rechnung (Versand lag schon davor) ist kein bestaetigter Vorschlag', () => {
  const m = messungAus({ positionen: [
    { lieferant: 'D', weg: 'hersteller', eintrag: { status: 'raus', rausAm: '2026-12-02T15:00:00.000Z', belegvermerke: { rechnung: rechnung({ erfasstAm: '2026-12-04T10:00:00.000Z' }) } } },
    { lieferant: 'D', weg: 'hersteller', eintrag: { status: 'raus', rausAm: '2026-12-05T15:00:00.000Z', belegvermerke: { rechnung: rechnung({ erfasstAm: '2026-12-04T10:00:00.000Z' }) } } },
    { lieferant: 'D', weg: 'hersteller', eintrag: { status: 'bestellt', belegvermerke: { rechnung: rechnung({ erfasstAm: '2026-12-04T10:00:00.000Z', gesperrt: { am: 'x', grund: 'y' } }) } } },
  ] });
  assert.deepEqual(m.D.vorschlaege, { gesamt: 1, bestaetigt: 1, verworfen: 0, offen: 0 });
  assert.equal(m.D.nachtraeglich, 1);
  assert.deepEqual(m.D.tage, [-1, 2], 'die Tage zaehlen fuer die Rechnungsregel trotzdem');
});

test('Bestell-Ampel: Grund vermutlich_versendet kommt aus den Belegvermerken der Zeile, mit beiden Knoepfen', async () => {
  const { zusatzGruende, zusatzGrund } = await import('../lib/bestell-zusatzgruende.mjs');
  const rechnung = { belegId: 'b1', datum: '2026-12-03', menge: 1, amVersandtag: true, quelle: 'beleg' };
  const zeile = (weg, mehr = {}) => ({ orderId: 'o1', auftrag: { positionen: [{ lineItemId: 'l1', titel: 'Teppich' }] },
    positionsstatus: { l1: { status: 'bestellt', ueber: weg, belegvermerke: { rechnung: { ...rechnung, ...mehr } } } } });
  const kunde = zeile('kunde');
  const g = zusatzGruende(kunde).find(x => x.grund === 'vermutlich_versendet');
  assert.equal(g?.stufe, 'gelb');
  assert.match(g.wort, /^Vermutlich versendet \(Rechnung vom 03\.12\.\)/);
  assert.deepEqual(zusatzGrund('vermutlich_versendet').knopf(kunde).map(k => k.aktion), ['versand', 'verwerfen']);
  // Ware geht zu uns: Hinweis ja, "Versand buchen" nein.
  const uns = zeile('laden');
  assert.match(zusatzGruende(uns).find(x => x.grund === 'vermutlich_versendet').wort, /unterwegs zu uns/);
  assert.deepEqual(zusatzGrund('vermutlich_versendet').knopf(uns).map(k => k.aktion), ['verwerfen']);
  // Verworfen, gesperrt, Grosshaendler, storniert oder ohne Vermerk: kein Grund.
  for (const z of [zeile('kunde', { vorschlag: { entscheidung: 'verworfen' } }), zeile('kunde', { gesperrt: { grund: 'x' } }), zeile('kunde', { amVersandtag: false }),
    { ...kunde, storniert: true }, { orderId: 'o2', auftrag: { positionen: [{ lineItemId: 'l1' }] }, positionsstatus: {} }, {}]) {
    assert.equal(zusatzGruende(z).some(x => x.grund === 'vermutlich_versendet'), false);
  }
});

test('Codex Runde 2: Rueckstand/Nachlieferung im PDF stoppen; Zahlungsrueckstand in den Bedingungen nicht', async () => {
  const { teilImPdf } = await import('../lib/belegvermerke.mjs');
  assert.equal(teilImPdf('Pos 2: Rückstand, Lieferung folgt'), true);
  assert.equal(teilImPdf('Nachlieferung der Restpositionen in KW 51'), true);
  assert.equal(teilImPdf('Lieferrückstand 3 Rollen'), true);
  assert.equal(teilImPdf('Bei Zahlungsrückstand berechnen wir Verzugszinsen. Nachlieferungen bleiben vorbehalten.'), false);
});

test('Codex Runde 2: Messung zaehlt nur Vorschlaege, die es geben konnte (nicht Lagerware, nicht erst bei geliefert erfasst)', () => {
  const r = mehr => ({ belegId: 'b', datum: '2026-12-03T08:00:00.000Z', menge: 1, amVersandtag: true, quelle: 'beleg', erfasstAm: '2026-12-03T10:00:00.000Z', ...mehr });
  const m = messungAus({ positionen: [
    { lieferant: 'D', weg: 'lager', eintrag: { status: 'bestellt', belegvermerke: { rechnung: r({ beiStatus: 'bestellt' }) } } },
    { lieferant: 'D', weg: 'hersteller', eintrag: { status: 'raus', rausAm: '2026-12-06T10:00:00.000Z', belegvermerke: { rechnung: r({ beiStatus: 'geliefert' }) } } },
    { lieferant: 'D', weg: 'hersteller', eintrag: { status: 'raus', rausAm: '2026-12-04T10:00:00.000Z', belegvermerke: { rechnung: r({ beiStatus: 'bestellt' }) } } },
  ] });
  assert.deepEqual(m.D.vorschlaege, { gesamt: 1, bestaetigt: 1, verworfen: 0, offen: 0 });
  assert.equal(m.D.rechnungen, 3);
});

test('Codex Runde 2: Terminvorschlag im AB-Dialog - der gewaehlte Beleg geht vor, gesperrte und fremde Vermerke zaehlen nicht', async () => {
  const { abTerminVorschlag } = await import('../lib/belegvermerke.mjs');
  const e = ab => ({ belegvermerke: { ab } });
  assert.equal(abTerminVorschlag(e({ belegId: 'alt', liefertermin: '2026-12-10' }), { id: 'neu', liefertermin: '2026-12-20' }), '2026-12-20');
  assert.equal(abTerminVorschlag(e({ belegId: 'alt', liefertermin: '2026-12-10' }), { id: 'neu' }), '', 'Vermerk gehoert zu einem anderen Beleg');
  assert.equal(abTerminVorschlag(e({ belegId: 'neu', liefertermin: '2026-12-10' }), { id: 'neu' }), '2026-12-10');
  assert.equal(abTerminVorschlag(e({ belegId: 'neu', liefertermin: '2026-12-10', gesperrt: { grund: 'x' } }), { id: 'neu' }), '');
  assert.equal(abTerminVorschlag(e({ belegId: 'alt', liefertermin: '2026-12-10' }), null), '2026-12-10', 'ohne gewaehlten Beleg gilt der Vermerk');
  assert.equal(abTerminVorschlag(null, null), '');
});

// ---------------------------------------------------------------- Stufe 3: stilles Abhaken (Benutzer 04.12.2026)

test('Stufe 3: sichere Versandmeldung (Lieferschein/Avis) wird als Vermerk "versand" geplant, mit Sendungsnummer', () => {
  const r = plane([beleg('m7', 'lieferschein', ['1001'], { sendung: { nummer: '123456789012', dienst: 'DHL' } })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(r.gestoppt, []);
  assert.deepEqual(r.setzen.map(v => [v.art, v.belegId, v.sendung?.nummer]), [['versand', 'm7', '123456789012']]);
  const teil = plane([beleg('m8', 'lieferschein', ['1001'], { betreff: 'Teillieferung zu Ihrer Bestellung' })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(teil.setzen, []);
  assert.match(teil.gestoppt[0].grund, /Teil/);
});

test('Stufe 3: still gebucht wird nur bestellte Ware mit vermerktem Lieferziel Kunde und Rechnung am Versandtag oder Versandmeldung', async () => {
  const { stillBuchung } = await import('../lib/belegvermerke.mjs');
  const rechnung = mehr => ({ belegId: 'r1', datum: '2026-12-03T10:00:00.000Z', amVersandtag: true, quelle: 'beleg', ...mehr });
  const versand = mehr => ({ belegId: 'v1', datum: '2026-12-04T10:00:00.000Z', quelle: 'beleg', sendung: { nummer: '123456789012', dienst: 'DHL' }, ...mehr });
  const e = (bv, mehr = {}) => ({ status: 'bestellt', ueber: 'kunde', belegvermerke: bv, ...mehr });
  const p = { lineItemId: 'l1' };
  assert.deepEqual(stillBuchung(p, e({ rechnung: rechnung() })), { art: 'rechnung', belegId: 'r1', datum: '2026-12-03T10:00:00.000Z', sendung: null, notiz: 'Still abgehakt laut Beleg: Rechnung vom 03.12.' });
  const v = stillBuchung(p, e({ versand: versand(), rechnung: rechnung() }));
  assert.equal(v.art, 'versand', 'die Versandmeldung geht vor - sie traegt die Sendungsnummer');
  assert.equal(v.sendung.nummer, '123456789012');
  assert.match(v.notiz, /Versandmeldung vom 04\.12\./);
  assert.equal(stillBuchung(p, e({ rechnung: rechnung({ amVersandtag: false }), versand: versand() })).art, 'versand', 'Grosshaendler: nur die Versandmeldung zaehlt');
  // Nie: Rechnung des Grosshaendlers allein, Ware zu uns/zum Kettler, Lieferziel nicht vermerkt, verworfen, gesperrt, schon weiter.
  assert.equal(stillBuchung(p, e({ rechnung: rechnung({ amVersandtag: false }) })), null);
  assert.equal(stillBuchung(p, e({ versand: versand() }, { ueber: 'laden' })), null);
  assert.equal(stillBuchung(p, e({ versand: versand() }, { ueber: 'kettler' })), null);
  assert.equal(stillBuchung({ lineItemId: 'l1', route: 'SUPPLIER_DIRECT' }, e({ versand: versand() }, { ueber: undefined })), null, 'Stammroute ist kein Beleg');
  assert.equal(stillBuchung(p, e({ rechnung: rechnung({ vorschlag: { entscheidung: 'verworfen' } }) })), null);
  assert.equal(stillBuchung(p, e({ versand: versand({ vorschlag: { entscheidung: 'verworfen' } }), rechnung: rechnung() })), null, '"stimmt nicht" an einem Beleg haelt die Position an');
  assert.equal(stillBuchung(p, e({ versand: versand({ gesperrt: { grund: 'x' } }) })), null);
  assert.equal(stillBuchung(p, e({ versand: versand() }, { status: 'raus' })), null);
  assert.equal(stillBuchung({ lineItemId: 'l1', istMuster: true }, e({ versand: versand() })), null);
});

test('Stufe 3: still abgehakte Positionen zaehlen in der Messung eigens, nicht als bestaetigter Vorschlag und nicht bei den Tagen', () => {
  const r = { belegId: 'b', datum: '2026-12-03T08:00:00.000Z', amVersandtag: true, quelle: 'beleg', erfasstAm: '2026-12-03T10:00:00.000Z', beiStatus: 'bestellt' };
  const m = messungAus({ positionen: [{ lieferant: 'D', weg: 'hersteller', eintrag: { status: 'raus', rausAm: '2026-12-03T10:01:00.000Z', rausVon: 'Belegdienst', belegvermerke: { rechnung: r } } }] });
  assert.equal(m.D.still, 1);
  assert.deepEqual(m.D.vorschlaege, { gesamt: 0, bestaetigt: 0, verworfen: 0, offen: 0 });
  assert.deepEqual(m.D.tage, []);
});

test('Codex #2626: ein Avis ohne Sendungsnummer ist nur eine Ankuendigung - kein Versandvermerk, keine stille Buchung', () => {
  const ohne = plane([beleg('a1', 'avis', ['1001'], { betreff: 'Lieferavis: Anlieferung voraussichtlich KW 51' })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual([ohne.setzen, ohne.gestoppt], [[], []]);
  const mit = plane([beleg('a2', 'avis', ['1001'], { sendung: { nummer: '123456789012', dienst: 'DHL' } })], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(mit.setzen.map(v => v.art), ['versand']);
});

test('Codex #2626: Stopp einer Belegart haelt die stille Buchung ueber die andere an; ungelesenes PDF und veralteter Vermerk auch', async () => {
  const { planeStillBuchungen } = await import('../lib/belegvermerke.mjs');
  const rechnungVermerk = { belegId: 'r1', datum: '2026-12-03T10:00:00.000Z', amVersandtag: true, quelle: 'beleg' };
  const k = () => [auftrag('1001', [pos('l1', { eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber: 'kunde', belegvermerke: { rechnung: rechnungVermerk } } })])];
  const still = (belege, kandidaten = k()) => planeStillBuchungen({ plan: plane(belege, kandidaten), kandidaten, streng: true });
  const zeile = { artikel: 'SKU-l1', menge: 1, einheit: 'STK' };
  const r1 = extra => beleg('r1', 'rechnung', ['1001'], { preise: { positionen: [zeile] }, ...extra });
  assert.deepEqual(still([r1()]).map(b => [b.lineItemId, b.art, b.belegId]), [['l1', 'rechnung', 'r1']], 'Grundfall: sichere Rechnung am Versandtag');
  // Teillieferung laut Lieferschein: die Rechnung allein darf nicht mehr buchen.
  assert.deepEqual(still([r1(), beleg('ls', 'lieferschein', ['1001'], { betreff: 'Teillieferung' })]), []);
  // Sammel-Lieferschein ueber zwei Bestellungen: Stopp fuer die ganze Bestellung.
  assert.deepEqual(still([r1(), beleg('ls', 'lieferschein', ['1001', '1002'])]), []);
  // PDF haengt an, ist aber noch nicht gelesen bzw. war unlesbar.
  assert.deepEqual(still([r1({ anhaenge: ['Rechnung.pdf'] })]), []);
  assert.deepEqual(still([r1({ anhaenge: ['Rechnung.pdf'], pdf: { am: 'x', unlesbar: true } })]), []);
  assert.equal(still([r1({ anhaenge: ['Rechnung.pdf'], pdf: { am: 'x' } })]).length, 1);
  // Der Vermerk stammt von einem Beleg, der heute nicht mehr sicher zugeordnet ist.
  assert.deepEqual(still([r1({ zuordnung: { stufe: 'vorschlag', orderIds: ['1001'] } })]), []);
  assert.deepEqual(still([]), []);
});

test('Codex #2626: still Abgehaktes ueber die Versandmeldung zaehlt auch ohne Rechnungsvermerk', () => {
  const m = messungAus({ positionen: [{ lieferant: 'A', weg: 'hersteller', eintrag: { status: 'raus', rausVon: 'Belegdienst', belegvermerke: { versand: { belegId: 'v', datum: '2026-12-03T08:00:00.000Z', quelle: 'beleg' } } } }] });
  assert.equal(m.A.still, 1);
});

test('Codex #2626 Runde 2: Ankuendigung, Teil-Avis, fremdes PDF und ungepruefte Menge halten das stille Abhaken an', async () => {
  const { planeStillBuchungen, ankuendigung } = await import('../lib/belegvermerke.mjs');
  const zeile = { artikel: 'SKU-l1', menge: 1, einheit: 'STK' };
  const vermerke = { rechnung: { belegId: 'r1', datum: '2026-12-03T10:00:00.000Z', amVersandtag: true, quelle: 'beleg' }, versand: { belegId: 'ls', datum: '2026-12-03T10:00:00.000Z', quelle: 'beleg' } };
  const k = (mengeBestellt = 1) => [auftrag('1001', [pos('l1', { mengeBestellt, eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber: 'kunde', belegvermerke: vermerke } })])];
  const still = (belege, kandidaten = k(), streng = true) => planeStillBuchungen({ plan: plane(belege, kandidaten), kandidaten, streng });
  const r1 = extra => beleg('r1', 'rechnung', ['1001'], { preise: { positionen: [zeile] }, ...extra });
  const ls = extra => beleg('ls', 'lieferschein', ['1001'], { preise: { positionen: [zeile] }, ...extra });
  assert.equal(still([r1(), ls()]).length, 1, 'Grundfall');
  // Avis mit Sendungsnummer, das den Versand erst ankuendigt.
  assert.equal(ankuendigung({ betreff: 'Versandavis', auszug: 'Der Versand erfolgt erst am 10.12.' }), true);
  assert.equal(ankuendigung({ betreff: 'Lieferschein 55', auszug: 'Ihre Ware wurde heute an DHL übergeben.' }), false);
  const avis = beleg('av', 'avis', ['1001'], { auszug: 'Der Versand erfolgt erst am 10.12.', sendung: { nummer: '123456789012' }, preise: { positionen: [zeile] } });
  const nurAvis = [auftrag('1001', [pos('l1', { eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber: 'kunde', belegvermerke: { versand: { belegId: 'av', datum: 'x', quelle: 'beleg' } } } })])];
  assert.deepEqual(still([avis], nurAvis), []);
  // Avis ohne Sendungsnummer nennt eine Teillieferung: die Rechnung bucht nicht.
  assert.deepEqual(still([r1(), beleg('av', 'avis', ['1001'], { betreff: 'Avis: Teillieferung' })]), []);
  // Das PDF der Rechnung ist ungelesen: auch der Lieferschein bucht nicht.
  assert.deepEqual(still([r1({ anhaenge: ['R.pdf'] }), ls()]), []);
  // Menge nicht geprueft: Beleg ohne Zeilen, oder weniger als bestellt (auch in Metern).
  assert.deepEqual(still([beleg('r1', 'rechnung', ['1001'])]), []);
  assert.deepEqual(still([r1({ preise: { positionen: [{ artikel: 'SKU-l1', menge: 2, einheit: 'm' }] } })], k(10)), []);
  // Locker (Wahl des Benutzers 04.12.2026): ohne Mengen- und PDF-Pruefung wird gebucht - Stopps gelten weiter.
  assert.equal(still([beleg('r1', 'rechnung', ['1001']), beleg('ls', 'lieferschein', ['1001'])], k(), false).length, 1);
  assert.equal(still([r1({ anhaenge: ['R.pdf'] }), ls()], k(), false).length, 1);
  assert.deepEqual(still([r1(), beleg('av', 'avis', ['1001'], { betreff: 'Avis: Teillieferung' })], k(), false), []);
});

// ---------------------------------------------------------------- Rechnungs-PDF lesen (Benutzer 04.12.2026)

test('PDF: Bestellnummer auch aus "Ihre Referenz", "Ihre Kommission" und "Referenznummer" der Hersteller', async () => {
  const { pdfNummern } = await import('../lib/lieferbelege.mjs');
  assert.deepEqual(pdfNummern('Komm.: #1206 – MUSTER'), ['#1206']);
  assert.deepEqual(pdfNummern('Vertriebsauftrag: 50210294 vom 23.11.2026 / Ihre Referenz: 1213 vom 23.11.2026'), ['#1213']);
  assert.deepEqual(pdfNummern('Ihre Referenz                       : 09112026TE 09.11.2026\nIhre Kommission                     : 1129      Innendienst'), ['#1129']);
  assert.deepEqual(pdfNummern("Referenznummer / Datum\n'1198-Muster / 23.11.2026"), ['#1198']);
  assert.deepEqual(pdfNummern('Referenznummer / Datum\n# 1140-Muster / 12.11.2026'), ['#1140']);
  // Keine Bestellnummer: Vertriebsauftrag, Kundennummer, Jahreszahl, Postleitzahl.
  assert.deepEqual(pdfNummern('Vertriebsauftrag: 50210294\nKundennummer: 107263\nIhre Kommission: Mustermann\n16515 Oranienburg 2026'), []);
});

test('PDF: Lieferziel aus Versandanschrift/Lieferanschrift - Kunde nur mit fremder Postleitzahl; Sendungsnummer aus Track.No', async () => {
  const { pdfLieferziel, pdfSendung } = await import('../lib/belegvermerke.mjs');
  assert.equal(pdfLieferziel('Lieferanschrift:    Herrn\nMax Muster\nBeispielweg 1\n45772 Marl\nKomm.: #1205'), 'kunde');
  assert.equal(pdfLieferziel('Versandadresse\nTeppich Paradies Oranienburg GmbH   Erika Beispiel\nSaarlandstr. 73-81   Am Berg 1\n16515 Oranienburg   74196 Neuenstadt'), 'kunde');
  assert.equal(pdfLieferziel('Versandadresse\nTeppich Paradies Oranienburg GmbH\nSaarlandstr. 73-81\n16515 Oranienburg\nKundennummer'), 'uns');
  assert.equal(pdfLieferziel('Rechnung 1\nTeppich Paradies Oranienburg GmbH\n16515 Oranienburg'), null, 'ohne Anschriftfeld ist nichts belegt');
  // Kopf mit "Lieferanschrift" als Referenztext unserer Bestellmail (unsere PLZ), die echte Versandanschrift erst weiter
  // unten (Befund 07.12.2026: Direktversand galt als Lieferung an uns). Anonymisierter Beispieltext.
  const { pdfLieferPlz } = await import('../lib/belegvermerke.mjs');
  const kopfMitReferenz = ['Ihre Bestellung vom 20.11.2026', 'Lieferanschrift', 'Teppich Paradies Oranienburg GmbH', 'Saarlandstr. 73-81',
    '16515 Oranienburg', 'Kundennummer 1000', 'Rechnung 4711', 'Datum 21.11.2026', 'Seite 1', 'Pos. Artikel Menge', '1 Muster Beispiel 1',
    'Versandanschrift', 'Erika Beispiel', 'Am Berg 1', '74196 Neuenstadt'].join('\n');
  assert.deepEqual(pdfLieferPlz(kopfMitReferenz), ['74196'], 'Versandanschrift geht vor dem ersten "Lieferanschrift"');
  assert.equal(pdfLieferziel(kopfMitReferenz), 'kunde');
  assert.deepEqual(pdfLieferPlz('Lieferanschrift:\nErika Beispiel\nAm Berg 1\n74196 Neuenstadt'), ['74196'], 'ohne Versandanschrift wie bisher');
  assert.deepEqual(pdfSendung('UPS Standard\nTrack.No 1Z7129576876383170\nPaket 6469-01'), { nummer: '1Z7129576876383170', dienst: 'UPS' });
  assert.equal(pdfSendung('Paket 3153-01\nBrut: 57,5 KG'), null);
});

test('Direktbuchung: sichere Rechnung eines Herstellers mit Lieferziel Kunde im PDF bucht auch ohne Vermerk beim Bestellen', async () => {
  const { planeDirektBuchungen } = await import('../lib/belegvermerke.mjs');
  const r = extra => beleg('r9', 'rechnung', ['1001'], { datum: '2026-12-03T10:00:00.000Z', pdf: { am: 'x', v: 2, anKunde: true, lieferPlz: ['16515', '45772'] }, ...extra });
  const offen = (id, extra = {}) => pos(id, { eintrag: null, route: 'SUPPLIER_TO_TP', ...extra });
  const k = (positionen, extra = {}) => [auftrag('1001', positionen, { datum: '2026-11-22T10:00:00Z', plz: '45772', ...extra })];
  const plan = (belege, kandidaten) => planeDirektBuchungen({ belege, kandidaten, stammdaten: STAMM, plan: planeVermerke({ belege, kandidaten, stammdaten: STAMM }) });
  // Position ohne Schritt, Pauschale (Eigenleistung) geht mit, fremder Lieferant bleibt.
  const kand = k([offen('l1'), offen('l2', { eigenleistung: true, lieferant: 'UNGEKLAERT' }), offen('l3', { lieferant: 'A' }), pos('l4', { eintrag: { status: 'raus' } })]);
  const d = plan([r({ pdf: { am: 'x', v: 2, lieferPlz: ['45772'], sendung: { nummer: '1Z7129576876383170', dienst: 'UPS' } }, preise: { positionen: [{ artikel: 'SKU-l1', menge: 1, einheit: 'STK' }] } })], kand);
  assert.deepEqual(d.map(x => [x.lineItemId, x.art, x.belegId]), [['l1', 'rechnung', 'r9'], ['l2', 'rechnung', 'r9']]);
  assert.equal(d[0].sendung.nummer, '1Z7129576876383170');
  assert.match(d[0].notiz, /Still abgehakt laut Beleg: Rechnung vom 03\.12\./);
  // Lieferant der Bestellung ungeklaert (Wunschmass): die Rechnung nennt unsere Nummer, das reicht.
  assert.equal(plan([r()], k([offen('l1', { lieferant: 'UNGEKLAERT' })])).length, 1);
  // Nie: Ware an uns, Lieferziel unbekannt, Grosshaendler, Teilrechnung, Rechnung vor der Bestellung, Vorschlag statt sicher,
  // Sammelrechnung, Storno, "stimmt nicht", Muster, schon raus.
  const ein = () => k([offen('l1')]);
  assert.deepEqual(plan([r({ pdf: { am: 'x', v: 2, lieferPlz: ['16515'] } })], ein()), []);
  assert.deepEqual(plan([r({ pdf: { am: 'x', v: 2 } })], ein()), []);
  // Codex #2640: fremde PLZ, aber nicht die des Kunden (Kettler); vermerkter Weg zum Kettler; zwei Positionen ohne
  // Belegzeilen; Mindermenge; zwei verschiedene Rechnungen; streng ohne Belegzeile.
  assert.deepEqual(plan([r({ pdf: { am: 'x', v: 2, lieferPlz: ['10115'] } })], ein()), []);
  assert.deepEqual(plan([r()], k([offen('l1', { eintrag: { status: 'bestellt', ueber: 'kettler' } })])), []);
  assert.deepEqual(plan([r()], k([offen('l1'), offen('l2')])), []);
  assert.deepEqual(plan([r({ preise: { positionen: [{ artikel: 'SKU-l1', menge: 1, einheit: 'STK' }] } })], k([offen('l1', { mengeBestellt: 2 })])), []);
  assert.deepEqual(plan([r(), beleg('r10', 'rechnung', ['1001'], { pdf: { am: 'x', v: 2, lieferPlz: ['45772'] } })], ein()), []);
  assert.deepEqual(planeDirektBuchungen({ belege: [r()], kandidaten: ein(), stammdaten: STAMM, plan: null, streng: true }), []);
  // Codex #2640 Runde 2: Belegzeile mit anderem Artikel; Teil-Lieferschein ohne Schritt an der Position; neue Fassung
  // derselben Rechnung "an uns" - nie Rueckfall auf die alte Fassung "Kunde". Herstellernummer in unserer SKU zaehlt.
  assert.deepEqual(plan([r({ preise: { positionen: [{ artikel: 'ANDERER-ARTIKEL', menge: 1, einheit: 'STK' }] } })], ein()), []);
  assert.equal(plan([r({ preise: { positionen: [{ artikel: '3792/297', menge: 24, einheit: 'm2' }] } })], k([offen('l1', { sku: 'JAB-3792-297', mengeBestellt: 24 })])).length, 1);
  assert.deepEqual(plan([r(), beleg('ls', 'lieferschein', ['1001'], { betreff: 'Lieferschein 5 – Teillieferung' })], ein()), []);
  const neu = beleg('r9b', 'rechnung', ['1001'], { datum: '2026-12-04T10:00:00.000Z', refs: { belegnummer: 'V-r9' }, pdf: { am: 'x', v: 2, lieferPlz: ['16515'] } });
  assert.deepEqual(plan([r(), neu], ein()), []);
  // Codex #2640 Runde 3: "3792/29" ist nicht "3792-297"; eine Belegzeile bucht nie zwei Positionen; streng beachtet
  // ein ungelesenes AB-PDF der Position.
  const zwei = () => k([offen('l1', { sku: 'D-3792-29', mengeBestellt: 1 }), offen('l2', { sku: 'D-3792-297', mengeBestellt: 1 })]);
  assert.deepEqual(plan([r({ preise: { positionen: [{ artikel: '3792/29', menge: 1, einheit: 'STK' }] } })], zwei()), []);
  assert.deepEqual(plan([r({ preise: { positionen: [{ artikel: '3792/29', menge: 1, einheit: 'STK' }, { artikel: '3792/297', menge: 1, einheit: 'STK' }] } })], zwei()).map(x => x.lineItemId), ['l1', 'l2']);
  assert.deepEqual(plan([r({ preise: { positionen: [{ artikel: '3792/29', menge: 1, einheit: 'STK' }] } })], k([offen('l1', { sku: 'D-3792-297' })])), []);
  const mitAb = k([pos('l1', { eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z' } })]);
  const belegeAb = [r({ preise: { positionen: [{ artikel: 'SKU-l1', menge: 1, einheit: 'STK' }] } }), beleg('ab1', 'ab', ['1001'], { anhaenge: ['AB.pdf'] })];
  const direkt = streng => planeDirektBuchungen({ belege: belegeAb, kandidaten: mitAb, stammdaten: STAMM, plan: planeVermerke({ belege: belegeAb, kandidaten: mitAb, stammdaten: STAMM }), streng });
  assert.deepEqual(direkt(true), []);
  assert.equal(direkt(false).length, 1);
  assert.deepEqual(plan([r({ lieferant: 'A' })], k([offen('l1', { lieferant: 'A' })])), []);
  assert.deepEqual(plan([r({ pdf: { am: 'x', v: 2, lieferPlz: ['45772'], teil: true } })], ein()), []);
  assert.deepEqual(plan([r({ datum: '2026-11-20T10:00:00.000Z' })], ein()), []);
  assert.deepEqual(plan([r({ zuordnung: { stufe: 'vorschlag', orderIds: ['1001'] } })], ein()), []);
  assert.deepEqual(plan([r({ zuordnung: { stufe: 'sicher', orderIds: ['1001', '1002'] } })], ein()), []);
  assert.deepEqual(plan([r(), beleg('st', 'storno', ['1001'])], ein()), []);
  assert.deepEqual(plan([r()], k([offen('l1', { eintrag: { status: 'bestellt', belegvermerke: { rechnung: { belegId: 'r9', datum: 'x', quelle: 'beleg', vorschlag: { entscheidung: 'verworfen' } } } } })])), []);
  assert.deepEqual(plan([r()], k([offen('l1', { istMuster: true })])), []);
  assert.deepEqual(plan([r()], k([pos('l1', { eintrag: { status: 'raus' } })])), []);
});

test('Avisierung an den Kunden (Benutzer 04.12.2026): nur mit Schalter am Lieferanten, einer Bestellung, PLZ und Strasse der Lieferadresse', () => {
  const text = (ort, name = 'Erika Muster 0170/1234567', termin = '4.12.26') => `Sehr geehrte Damen und Herren, Ihr bestellter Auftrag AB12 / 0007 wird Ihnen angeliefert! Adresse: Anlieferung ${name} ${ort} Siehe angehängtes PDF-Dokument. Anlieferung am ${termin} um ca. 10:56 Uhr`;
  const KUNDE = 'Beispielweg 7a 12345 Musterdorf';
  const stamm = { lieferanten: { A: { avisIstVersand: true }, D: { rechnungAmVersandtag: true } } };
  const lauf = (b, k, st = stamm) => planeVermerke({ belege: [b], kandidaten: [k], stammdaten: st });
  const kunde = extra => auftrag('1001', [pos('l1', { lieferant: 'A' })], { plz: '12345', strasse: 'Beispielweg 7a', ...extra });
  const avis = (auszug, extra = {}) => beleg('av1', 'avis', ['1001'], { lieferant: 'A', betreff: 'Avisierung Vorgang: AB12 0007 Ihre AuftragsNr: #1001', auszug, ...extra });
  const an = (auszug, plz = '12345', strasse = 'Beispielweg 7a') => avisAnKunde({ auszug }, plz, strasse);

  assert.equal(an(text(KUNDE)), true);
  assert.equal(an(text('Beispielweg 7a DE 12345 Musterdorf')), true);
  assert.equal(an(text('Hauptstr. 12 12345 Musterdorf'), '12345', 'Hauptstraße 12'), true, 'Str./Straße gleichgesetzt');
  assert.equal(an(text('Beispielweg 7a 12345 Musterdorf'), '12345', 'Firma Muster, Beispielweg 7 a'), true, 'Zusatz im Strassenfeld, Leerzeichen in der Hausnummer');
  assert.equal(an(text('Beispielweg 71 12345 Musterdorf'), '12345', 'Beispielweg 7'), false, 'andere Hausnummer');
  assert.equal(an(text('Beispielweg 7 12345 Musterdorf'), '12345', 'Beispielweg 7'), true, 'Hausnummer direkt vor der PLZ');
  assert.equal(an(text('Werkstatt Fremd Ringstr. 105 54321 Anderswo')), false, 'fremde PLZ (Kettler) ist nicht der Kunde');
  assert.equal(an(text('Werkstatt Fremd Ringstr. 105 12345 Musterdorf')), false, 'Review: Kettler im selben Ort - die Strasse entscheidet');
  assert.equal(an(text('Saarlandstr. 73-81 16515 Oranienburg'), '16515', 'Saarlandstr. 73-81'), false, 'Lieferung an uns');
  assert.equal(an(`Ihr bestellter Auftrag steht ab sofort zur Abholung bereit. ${KUNDE}`), false);
  assert.equal(an(text(KUNDE), null), false);
  assert.equal(an(text(KUNDE), '12345', null), false, 'ohne Strasse der Bestellung kein Abgleich');
  assert.equal(an(text(KUNDE, 'Am Markt GmbH')), true, 'Review: Name mit "Am" beendet die Adresse nicht');

  assert.equal(avisTerminNah({ datum: '2026-12-03T10:00:00.000Z', auszug: text(KUNDE) }), true);
  assert.equal(avisTerminNah({ datum: '2026-12-03T10:00:00.000Z', auszug: text(KUNDE, 'Erika Muster', '7.12.26') }), true, 'ueber das Wochenende');
  assert.equal(avisTerminNah({ datum: '2026-12-03T10:00:00.000Z', auszug: text(KUNDE, 'Erika Muster', '14.12.26') }), false, 'Review: Termin in elf Tagen ist eine Ankuendigung');
  assert.equal(avisTerminNah({ datum: '2026-12-03T10:00:00.000Z', auszug: 'wird Ihnen angeliefert! Adresse: x' }), true, 'kein Termin genannt');

  assert.deepEqual(lauf(avis(text(KUNDE)), kunde()).setzen.map(v => [v.art, v.belegId]), [['versand', 'av1']], 'trotz "Anlieferung am": zaehlt als Versand');
  assert.deepEqual(lauf(avis(text('Werkstatt Fremd Ringstr. 105 54321 Anderswo')), kunde()).setzen, [], 'Avis an den Kettler');
  assert.deepEqual(lauf(avis(text(KUNDE, 'Erika Muster', '14.12.26')), kunde()).setzen, [], 'Termin weit weg');
  assert.deepEqual(lauf(avis(text(KUNDE)), kunde({ plz: undefined })).setzen, [], 'Lieferadresse unbekannt');
  assert.deepEqual(lauf(avis(text(KUNDE)), kunde(), { lieferanten: { A: {} } }).setzen, [], 'Schalter fehlt');
  assert.deepEqual(lauf(avis(text(KUNDE), { lieferant: 'D' }), auftrag('1001', [pos('l1')], { plz: '12345', strasse: 'Beispielweg 7a' })).setzen, [], 'anderer Lieferant');
  const zwei = planeVermerke({ belege: [beleg('av1', 'avis', ['1001', '1002'], { lieferant: 'A', auszug: text(KUNDE) })], kandidaten: [kunde(), auftrag('1002', [pos('l2', { lieferant: 'A' })], { plz: '12345', strasse: 'Beispielweg 7a' })], stammdaten: stamm });
  assert.deepEqual(zwei.setzen, [], 'Avis ueber zwei Bestellungen');
  const mitLs = planeVermerke({ belege: [avis(text(KUNDE)), beleg('ls1', 'lieferschein', ['1001'], { lieferant: 'A', datum: '2026-12-04T10:00:00.000Z' })], kandidaten: [kunde()], stammdaten: stamm });
  assert.deepEqual([mitLs.setzen.map(v => v.belegId), mitLs.gestoppt], [['ls1'], []], 'Avis neben Lieferschein: kein Widerspruch, der Lieferschein gilt');
  const teil = lauf(avis(`${text(KUNDE)} Teillieferung`), kunde());
  assert.deepEqual([teil.setzen.length, teil.gestoppt.map(g => g.grund)], [0, ['Teillieferung laut Avis']]);
  // Review: ein zweiter Vorgang - auch an uns avisiert - heisst Teillieferung: kein Versandvermerk.
  const anUns = beleg('av0', 'avis', ['1001'], { lieferant: 'A', betreff: 'Avisierung Vorgang: AB12 0006 Ihre AuftragsNr: #1001', auszug: text('Saarlandstr. 73-81 16515 Oranienburg') });
  assert.deepEqual(planeVermerke({ belege: [anUns, avis(text(KUNDE))], kandidaten: [kunde()], stammdaten: stamm }).setzen, []);
  // Review: Lieferant an der Position nicht gepflegt - die Kunden-Avisierung setzt keinen bestellweiten Stopp.
  const fremd = lauf(avis(text(KUNDE)), auftrag('1001', [pos('l1')], { plz: '12345', strasse: 'Beispielweg 7a' }));
  assert.deepEqual([fremd.setzen, fremd.gestoppt], [[], []]);
});

test('Direktbuchung ueber die Avisierung an den Kunden: ohne vermerktes Lieferziel, nie Kettler/Abholung/zwei Vorgaenge/mehrere Positionen', async () => {
  const { planeDirektBuchungen } = await import('../lib/belegvermerke.mjs');
  const stamm = { lieferanten: { A: { rechnungAmVersandtag: false, avisIstVersand: true } } };
  const text = (ort, termin = '4.12.26') => `Ihr bestellter Auftrag AB12 / 0007 wird Ihnen angeliefert! Adresse: Anlieferung Erika Muster ${ort} Siehe angehängtes PDF-Dokument. Anlieferung am ${termin} um ca. 10:56 Uhr`;
  const KUNDE = 'Beispielweg 7a 12345 Musterdorf';
  const avis = (id, extra = {}) => beleg(id, 'avis', ['1001'], { lieferant: 'A', betreff: 'Avisierung Vorgang: AB12 0007 Ihre AuftragsNr: #1001', auszug: text(KUNDE), ...extra });
  const ware = (id, extra = {}) => pos(id, { lieferant: 'A', eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z' }, ...extra });
  const k = (positionen = [ware('l1')], extra = {}) => [auftrag('1001', positionen, { plz: '12345', strasse: 'Beispielweg 7a', ...extra })];
  const direkt = (belege, kandidaten, st = stamm) => planeDirektBuchungen({ belege, kandidaten, stammdaten: st, plan: planeVermerke({ belege, kandidaten, stammdaten: st }) });

  const ok = direkt([avis('a1')], k());
  assert.deepEqual(ok.map(b => [b.lineItemId, b.art, b.belegId]), [['l1', 'versand', 'a1']]);
  assert.match(ok[0].notiz, /Avisierung vom .*Lieferung an den Kunden laut Avisierung/);
  assert.equal(direkt([avis('a1')], k([ware('l1', { eintrag: undefined })])).length, 1, 'auch ohne Schritt Bestellt');
  assert.equal(direkt([avis('a1')], k([ware('l1', { lieferant: undefined, eintrag: undefined })])).length, 1, 'Lieferant an der Position nicht gepflegt');
  assert.equal(direkt([avis('a1'), avis('a2')], k()).length, 1, 'dieselbe Avisierung doppelt');
  assert.deepEqual(direkt([avis('a1', { auszug: text('Werkstatt Fremd Ringstr. 105 54321 Anderswo') })], k()), [], 'Kettler');
  assert.deepEqual(direkt([avis('a1', { auszug: text('Werkstatt Fremd Ringstr. 105 12345 Musterdorf') })], k()), [], 'Review: Kettler im selben Ort');
  assert.deepEqual(direkt([avis('a1', { auszug: text(KUNDE, '14.12.26') })], k()), [], 'Review: Termin weit weg');
  assert.deepEqual(direkt([avis('a1', { auszug: `Ihr bestellter Auftrag steht ab sofort zur Abholung bereit. ${KUNDE}` })], k()), [], 'Abholung');
  assert.deepEqual(direkt([avis('a1')], k(), { lieferanten: { A: {} } }), [], 'Schalter fehlt');
  assert.deepEqual(direkt([avis('a1'), avis('a2', { betreff: 'Avisierung Vorgang: AB12 0008 Ihre AuftragsNr: #1001' })], k()), [], 'zwei Vorgaenge = Teillieferungen');
  assert.deepEqual(direkt([avis('a1')], k([ware('l1'), ware('l2')])), [], 'mehrere Positionen ohne Mengen');
  assert.deepEqual(direkt([avis('a1')], k([ware('l1', { eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber: 'kettler' } })])), [], 'vermerkter Weg zum Kettler');
  assert.deepEqual(direkt([avis('a1')], k([ware('l1', { eintrag: { status: 'raus' } })])), [], 'schon raus');
  assert.deepEqual(direkt([avis('a1'), beleg('s1', 'storno', ['1001'], { lieferant: 'A' })], k()), [], 'Storno offen');
});

test('Direktbuchung und Vermerk: Meterware mit deutlich weniger als bestellt ist Teilmenge, auch in der lockeren Fassung', async () => {
  const { planeDirektBuchungen } = await import('../lib/belegvermerke.mjs');
  const r = extra => beleg('r9', 'rechnung', ['1001'], { datum: '2026-12-03T10:00:00.000Z', pdf: { am: 'x', v: 2, anKunde: true, lieferPlz: ['16515', '45772'] }, ...extra });
  const k = (extra, eintrag = null) => [auftrag('1001', [pos('l1', { eintrag, route: 'SUPPLIER_TO_TP', ...extra })], { datum: '2026-11-22T10:00:00Z', plz: '45772' })];
  const zeile = (menge, einheit) => [r({ preise: { positionen: [{ artikel: 'SKU-l1', menge, einheit }] } })];
  const direkt = (belege, kand, opt = {}) => planeDirektBuchungen({ belege, kandidaten: kand, stammdaten: STAMM, plan: planeVermerke({ belege, kandidaten: kand, stammdaten: STAMM }), ...opt });
  const vermerk = (belege, kand) => planeVermerke({ belege, kandidaten: kand, stammdaten: STAMM });
  // Raummass: Shopify-Menge 2000 = 20 m2 (0,01-m2-Schritte); Rollenware: 5 lfm.
  const flaeche = { mengeBestellt: 2000, soll: { m2: 20, lfm: 5 } };
  for (const [einheit, soll] of [['m2', 20], ['m\u00b2', 20], ['QM', 20], ['LMT', 5], ['lfm', 5], ['m', 5]]) {
    assert.deepEqual(direkt(zeile(soll / 2, einheit), k(flaeche)), [], `halbe Menge ${einheit} = Teilmenge`);
    const gestellt = k(flaeche, { status: 'bestellt', bestelltAm: '2026-12-01T08:00:00Z' });
    assert.deepEqual(vermerk(zeile(soll / 2, einheit), gestellt).setzen, [], `Vermerk: halbe Menge ${einheit}`);
    assert.equal(vermerk(zeile(soll / 2, einheit), gestellt).gestoppt[0].grund, 'Teilmenge: weniger als bestellt');
    // Volle Menge und kleine Abweichung (Rundung, Zuschnitt) buchen weiter - nie gegen die Shopify-Menge 2000.
    assert.equal(direkt(zeile(soll, einheit), k(flaeche)).length, 1, `volle Menge ${einheit}`);
    assert.equal(direkt(zeile(soll * 0.99, einheit), k(flaeche)).length, 1, `1 % weniger ${einheit}`);
    assert.equal(vermerk(zeile(soll, einheit), gestellt).setzen.length, 1);
  }
  // Nicht lesbar oder nicht vergleichbar (keine Sollmenge in dieser Einheit, unbekannte Einheit): lockere Fassung wie bisher.
  assert.equal(direkt(zeile(null, 'm2'), k(flaeche)).length, 1);
  assert.equal(direkt(zeile(1, 'ROL'), k(flaeche)).length, 1);
  assert.equal(direkt(zeile(1, 'LMT'), k({ mengeBestellt: 2000, soll: { m2: 20, lfm: null } })).length, 1);
  assert.equal(direkt(zeile(0.8, 'm2'), k({ mengeBestellt: 1, soll: { m2: null, lfm: null } })).length, 1);
  // Stueck bleibt exakt, streng bleibt streng.
  assert.deepEqual(direkt(zeile(19, 'STK'), k({ mengeBestellt: 20 })), []);
  assert.deepEqual(direkt(zeile(19.8, 'm2'), k({ mengeBestellt: 20, soll: { m2: 20, lfm: null } }), { plan: null, streng: true }), []);
});

test('kandidatenAus: Sollmenge in m2 und lfm statt Shopify-Stueckzahl', async () => {
  const { kandidatenAus } = await import('../lib/lieferbelege.mjs');
  const [k] = kandidatenAus([{ orderId: 'o', orderName: '#1', auftrag: { positionen: [
    { lineItemId: 'a', mengeBestellt: 2000, masspruefung: { einheit: '\u00d7 0,01 m\u00b2' }, bestellmenge: { menge: 5, einheit: 'lfm' } },
    { lineItemId: 'b', mengeBestellt: 6, masspruefung: { einheit: 'm\u00b2' }, bestellmenge: { menge: 1, einheit: 'stueck' } },
    { lineItemId: 'c', mengeBestellt: 8, bestellmenge: { menge: 8, einheit: 'paket' } },
  ] } }]);
  assert.deepEqual(k.positionen.map(p => p.soll), [{ m2: 20, lfm: 5, stueck: null }, { m2: 6, lfm: null, stueck: 1 }, { m2: null, lfm: null, stueck: 8 }]);
});

test('AB ueber ein Rollenstueck fuer mehrere Teppiche: Termin fuer alle nur, wenn jede Etikettnummer in der AB steht', () => {
  const k = [auftrag('1001', [pos('l1', { positionNr: 1 }), pos('l2', { positionNr: 3 })], { orderName: '#1001' })];
  const masse = refs => ({ liefertermin: '2026-12-16', pdf: { masse: refs.map(ref => ({ ref, b: 67, l: 310 })) } });
  const r = plane([beleg('m1', 'ab', ['1001'], masse(['#1001-1', '#1001-3']))], k);
  assert.deepEqual(r.setzen.map(v => [v.lineItemId, v.liefertermin, v.sammel]), [['l1', '2026-12-16', true], ['l2', '2026-12-16', true]]);
  const teil = plane([beleg('m1', 'ab', ['1001'], masse(['#1001-1']))], k);
  assert.deepEqual(teil.setzen, []);
  const rechnung = plane([beleg('m1', 'rechnung', ['1001'], masse(['#1001-1', '#1001-3']))], k);
  assert.deepEqual(rechnung.setzen, []);
});

// ---------------------------------------------------------------- Lieferort laut Lieferschein und Trockenlauf im Einzelnen (w-568)

const HEUTE = new Date('2026-12-03T12:00:00.000Z');
const ADR = { plz: '10115', strasse: 'Beispielweg 12' };
const lsPos = (ueber, extra = {}) => pos('l1', { eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber, belegvermerke: { versand: { belegId: 'ls', datum: '2026-12-03T10:00:00.000Z' } } }, ...extra });
// ort: 'kunde' mit der Anschrift der Bestellung, sonst nur der Ort; undefined = PDF nicht gelesen, null = fremdes Format.
const lo = ort => (ort === 'kunde' ? { ort, plz: '10115', strasse: 'beispielweg12' } : ort && { ort });
const schein = (ort, extra = {}) => beleg('ls', 'lieferschein', ['1001'], { anhaenge: ['LS.pdf'], ...(ort === undefined ? {} : { lieferort: lo(ort) }), ...extra });
// Wie der Dienst: erst der Planer, dann die gemeinsame Lieferort-Regel fuer alle drei Wege.
const stillMit = async (belege, kandidaten, schalter = {}, jetzt = HEUTE) => {
  const { planeStillBuchungen, nachLieferort } = await import('../lib/belegvermerke.mjs');
  const plan = plane(belege, kandidaten);
  return nachLieferort(planeStillBuchungen({ plan, kandidaten, ...schalter }), { plan, kandidaten, jetzt, ...schalter });
};
const direktMit = async (belege, { extra = {}, ...schalter } = {}, jetzt = HEUTE) => {
  const { planeDirektBuchungen, nachLieferort } = await import('../lib/belegvermerke.mjs');
  const kandidaten = [auftrag('1001', [pos('l1', { eintrag: null, ...extra })], { ...ADR, datum: '2026-12-01T09:00:00.000Z' })];
  const plan = plane(belege, kandidaten);
  return nachLieferort(planeDirektBuchungen({ belege, kandidaten, stammdaten: STAMM, plan }), { plan, kandidaten, jetzt, ...schalter });
};
const re = () => beleg('r1', 'rechnung', ['1001'], { pdf: { am: 'x', lieferPlz: ['10115'] } });
const an = { lieferortZaehlt: true };

test('w-568: Lieferschein nennt Abholung, Laden oder Kettler - nie gebucht, auch bei vermerktem Lieferziel Kunde und mit Schalter', async () => {
  const k = [auftrag('1001', [lsPos('kunde')], ADR)];
  assert.equal((await stillMit([schein('kunde')], k)).length, 1, 'Grundfall');
  for (const ort of ['abholung', 'laden', 'kettler']) for (const lieferortZaehlt of [false, true]) {
    assert.deepEqual(await stillMit([schein(ort)], k, { lieferortZaehlt }), [], ort);
  }
  assert.equal((await stillMit([schein('unklar')], k)).length, 1, 'unklar: der Vermerk beim Bestellen gilt wie bisher');
});

test('w-568: schon (teilweise) in Shopify versendet - nie gebucht', async () => {
  assert.deepEqual(await stillMit([schein('kunde')], [auftrag('1001', [lsPos('kunde', { shopifyOffen: false })], ADR)]), []);
  assert.deepEqual(await stillMit([schein('kunde')], [auftrag('1001', [lsPos('kunde', { shopifyOffen: true, shopifyTeil: true })], ADR)]), []);
});

test('w-568: Lieferort Kunde ersetzt das vermerkte Lieferziel nur mit Schalter - dann ohne Kundenmail', async () => {
  const k = [auftrag('1001', [lsPos(undefined)], ADR)];
  assert.deepEqual(await stillMit([schein('kunde')], k), [], 'Schalter aus: wie bisher');
  const [b] = await stillMit([schein('kunde')], k, an);
  assert.deepEqual([b.lineItemId, b.belegId, b.zugestellt], ['l1', 'ls', true]);
  assert.match(b.notiz, /geliefert laut Lieferschein vom 03\.12\./);
  assert.deepEqual(await stillMit([schein('unklar')], k, an), []);
  assert.deepEqual(await stillMit([schein(null)], k, an), []);
  for (const ueber of ['laden', 'kettler']) assert.deepEqual(await stillMit([schein('kunde')], [auftrag('1001', [lsPos(ueber)], ADR)], an), [], `vermerkt: ${ueber}`);
  assert.deepEqual(await stillMit([schein('kunde')], [auftrag('1001', [lsPos(undefined), pos('l9', { eigenleistung: true, eintrag: null })], ADR)], an), [], 'offene Eigenleistung');
  assert.deepEqual(await stillMit([schein('kunde', { betreff: 'Teillieferung' })], k, an), [], 'Teillieferung');
  assert.deepEqual(await stillMit([schein('kunde'), beleg('s', 'storno', ['1001'])], k, an), [], 'Storno');
  assert.deepEqual(await stillMit([schein('kunde', { zuordnung: { stufe: 'vorschlag', orderIds: ['1001'] } })], k, an), [], 'nur Vorschlag');
  assert.deepEqual(await stillMit([schein('kunde', { zuordnung: { stufe: 'sicher', orderIds: ['1001', '1002'] } })], [...k, auftrag('1002', [pos('l2')])], an), [], 'Sammelbeleg');
  assert.deepEqual(await stillMit([schein('kunde')], [auftrag('1001', [lsPos(undefined), pos('l2')], ADR)], an), [], 'mehrere Positionen ohne lesbare Mengen');
});

test('w-568: "Kunde" zaehlt nur mit der Lieferadresse der Bestellung; andere Anschrift haelt an, ohne Anschrift gilt der Vermerk', async () => {
  const mit = (adresse, ueber) => stillMit([schein('kunde', { lieferort: { ort: 'kunde', ...adresse } })], [auftrag('1001', [lsPos(ueber)], ADR)], an);
  for (const falsch of [{ plz: '20095', strasse: 'beispielweg12' }, { plz: '10115', strasse: 'andererweg1' }, { plz: '20095' }]) {
    assert.deepEqual(await mit(falsch, undefined), [], JSON.stringify(falsch));
    assert.deepEqual(await mit(falsch, 'kunde'), [], `vermerkt, aber andere Anschrift ${JSON.stringify(falsch)}`);
  }
  for (const unvollstaendig of [{}, { plz: '10115' }]) {
    assert.deepEqual(await mit(unvollstaendig, undefined), [], 'Anschrift nicht vollstaendig gelesen');
    const [b] = await mit(unvollstaendig, 'kunde');
    assert.equal(b.zugestellt, undefined, 'Vermerk gilt wie bisher');
  }
});

test('w-568: Mit Schalter wird gewartet, bis der Lieferort gelesen ist - auch wenn andere PDF-Angaben schon da sind', async () => {
  const k = [auftrag('1001', [lsPos('kunde')], ADR)];
  for (const extra of [{}, { pdf: { am: 'x', v: 3 } }]) {
    assert.deepEqual(await stillMit([schein(undefined, extra)], k, an), []);
    assert.equal((await stillMit([schein(undefined, extra)], k)).length, 1, 'ohne Schalter wie bisher');
  }
  assert.equal((await stillMit([schein(undefined, { anhaenge: [] })], k, an)).length, 1, 'ohne PDF gibt es nichts zu lesen');
});

test('w-568: Nach dem Lesezeitraum wird nicht gebucht, aber als "von Hand" gemeldet', async () => {
  const { stillUebersicht } = await import('../lib/belegvermerke.mjs');
  const k = [auftrag('1001', [lsPos('kunde')], ADR)];
  const spaet = new Date('2026-12-11T12:00:00.000Z');
  const belege = [schein(undefined)];
  assert.deepEqual(await stillMit(belege, k, an, spaet), []);
  const grund = jetzt => stillUebersicht({ belege, kandidaten: k, plan: plane(belege, k), jetzt, lieferortZaehlt: true }).zeilen[0].grund;
  assert.match(grund(HEUTE), /wartet/);
  assert.match(grund(spaet), /von Hand/);
});

test('w-568: Direktbuchung laut Rechnung folgt derselben Lieferort-Regel', async () => {
  assert.equal((await direktMit([re()])).length, 1, 'Grundfall');
  assert.deepEqual(await direktMit([re(), schein('abholung')]), []);
  assert.deepEqual(await direktMit([re(), schein(undefined)], an), [], 'PDF nicht gelesen: warten');
  const [b] = await direktMit([re(), schein('kunde')], an);
  assert.equal(b.zugestellt, true, 'geliefert laut Lieferschein: ohne Kundenmail');
  assert.equal((await direktMit([re(), schein('kunde')]))[0].zugestellt, undefined, 'Schalter aus: wie bisher');
  // Lieferant an der Position ungeklaert: der Lieferschein dieses Rechnungsstellers zaehlt trotzdem.
  assert.deepEqual(await direktMit([re(), schein('abholung')], { extra: { lieferant: 'UNGEKLAERT' } }), []);
  assert.deepEqual(await direktMit([re()], { extra: { shopifyOffen: false } }), []);
  assert.deepEqual(await direktMit([re()], { extra: { shopifyOffen: true, shopifyTeil: true } }), []);
});

test('w-568: Nur die juengste Fassung eines Lieferscheins zaehlt; ungelesen hebt sie eine Sperre nicht auf', async () => {
  const k = [auftrag('1001', [lsPos('kunde')], ADR)];
  const alt = schein('abholung', { id: 'alt', datum: '2026-12-02T10:00:00.000Z', refs: { belegnummer: '352961' } });
  const neu = ort => schein(ort, { refs: { belegnummer: '352961' } });
  assert.equal((await stillMit([alt, neu('kunde')], k)).length, 1, 'korrigierter Schein');
  assert.equal((await stillMit([alt, neu('kunde')], k, an))[0].zugestellt, true);
  assert.deepEqual(await stillMit([alt, neu(undefined)], k), []);
  const altKunde = { ...alt, lieferort: lo('kunde') };
  assert.deepEqual(await stillMit([altKunde, neu('abholung')], k), [], 'umgekehrt sperrt die neue Fassung');
});

test('w-568: Trockenlauf nennt je Versandbeleg den Grund', async () => {
  const { stillUebersicht } = await import('../lib/belegvermerke.mjs');
  const kandidaten = [auftrag('1001', [lsPos('kunde')], ADR), auftrag('1002', [pos('l2', { eintrag: { status: 'raus' } })]), auftrag('1003', [pos('l3')])];
  const belege = [schein('abholung'), beleg('b2', 'avis', ['1002']), beleg('b3', 'lieferschein', ['1003'], { zuordnung: { stufe: 'vorschlag', orderIds: ['1003'] } }),
    beleg('b4', 'lieferschein', ['9999']), beleg('b5', 'lieferschein', []), beleg('b6', 'ab', ['1003'])];
  const u = stillUebersicht({ belege, kandidaten, plan: plane(belege, kandidaten), buchungen: [] });
  assert.deepEqual(u.gruende, { 'Lieferschein nennt nicht den Kunden als Ziel (abholung)': 1, 'schon als versendet gebucht': 1, 'Zuordnung nur ein Vorschlag': 1,
    'Bestellung storniert oder nicht in den Bestelldaten': 1, 'keine Shop-Bestellung erkannt': 1 });
  const gut = [schein('kunde')];
  const plan = plane(gut, kandidaten);
  assert.deepEqual(stillUebersicht({ belege: gut, kandidaten, plan, buchungen: [{ orderId: '1001', lineItemId: 'l1', belegId: 'ls' }] }).zeilen.map(z => [z.orderName, z.bucht]), [['#1001', true]]);
});
