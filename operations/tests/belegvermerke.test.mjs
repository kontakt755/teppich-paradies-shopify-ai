import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leseAlle, setzeStatus, setzeZurueckAufOffen, setzeBelegvermerke, nimmBelegvermerkZurueck, entscheideVersandvorschlag, auftragsstatusPfad, AuftragsstatusFehler, BELEG_ACTOR } from '../lib/auftragsstatus.mjs';
import { vermerkeLauf, leseBelegEinstellungen, leseVermerkStand, messung } from '../lib/belegvermerke.mjs';
import { pruefeStammdaten } from '../lib/lieferanten.mjs';
import { uebernehmen, leseBelege, lieferbelegePfad, pdfAngabenOffen, pdfAngabenSetzen, PDF_VERSION, AB_PDF_TAGE, PDF_VERSUCHE } from '../lib/lieferbelege.mjs';
import { bewerte, formatiere } from '../lib/sekretaer.mjs';

const privat = () => fs.mkdtempSync(path.join(os.tmpdir(), 'belegvermerke-test-'));
const jetzt = new Date('2026-12-04T10:00:00Z');
const bestellt = (dir, orderId, lineItemId, extra = {}) => setzeStatus(auftragsstatusPfad(dir), { orderId, lineItemId, status: 'bestellt', actor: 'Person Eins', jetzt: new Date('2026-12-01T09:00:00Z'), ...extra });
const vermerk = (extra = {}) => ({ orderId: '1001', lineItemId: 'l1', art: 'rechnung', belegId: 'm2', datum: '2026-12-03T10:00:00.000Z', menge: null, amVersandtag: true, grund: '#1001 im Betreff', ...extra });

// ---------------------------------------------------------------- Stammdaten

test('Stammdaten: avisIstVersand kommt beim Lesen durch (sonst greift die Avis-Regel nie)', () => {
  const s = pruefeStammdaten({ lieferanten: { A: { avisIstVersand: true }, D: {} } });
  assert.equal(s.lieferanten.A.avisIstVersand, true);
  assert.notEqual(s.lieferanten.D.avisIstVersand, true);
});

test('Stammdaten: rechnungAmVersandtag ist true, false oder leer – alles andere wird gemeldet', () => {
  const s = pruefeStammdaten({ lieferanten: { D: { rechnungAmVersandtag: true }, A: { rechnungAmVersandtag: false }, X: {}, Y: { rechnungAmVersandtag: 'ja' } } });
  assert.equal(s.lieferanten.D.rechnungAmVersandtag, true);
  assert.equal(s.lieferanten.A.rechnungAmVersandtag, false);
  assert.equal(s.lieferanten.X.rechnungAmVersandtag, null);
  assert.equal(s.lieferanten.Y.rechnungAmVersandtag, null);
  assert.ok(s.fehler.some(f => /lieferanten\.Y\.rechnungAmVersandtag/.test(f)));
});

// ---------------------------------------------------------------- Schreibweg

test('Belegvermerk: quelle beleg, Verweis und Protokoll – der Schritt bleibt „bestellt“, nichts gilt als bestaetigt', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1', { ueber: 'kunde' });
  const r = setzeBelegvermerke(f, [vermerk({ art: 'ab', belegId: 'm1', liefertermin: '2026-12-12' }), vermerk()], { jetzt });
  assert.equal(r.gesetzt.length, 2);
  const e = leseAlle(f)['1001::l1'];
  assert.equal(e.status, 'bestellt');
  assert.equal(e.rausAm, undefined); assert.equal(e.geliefertAm, undefined); assert.equal(e.shopifyVersand, undefined);
  assert.equal(e.beschaffung, undefined, 'kein bestaetigter Liefertermin, keine gepruefte AB');
  assert.deepEqual(e.belegvermerke.ab, { belegId: 'm1', datum: '2026-12-03T10:00:00.000Z', menge: null, liefertermin: '2026-12-12', quelle: 'beleg', grund: '#1001 im Betreff', erfasstAm: jetzt.toISOString() });
  assert.equal(e.belegvermerke.rechnung.amVersandtag, true);
  assert.equal(e.aktualisiertVon, 'Person Eins', 'der Dienst gibt sich nicht als letzte handelnde Person aus');
  assert.deepEqual(e.verlauf.map(v => [v.aktion, v.von, v.belegId]), [['Belegvermerk gesetzt: AB', BELEG_ACTOR, 'm1'], ['Belegvermerk gesetzt: Rechnung', BELEG_ACTOR, 'm2']]);
});

test('Wiederholungslauf: derselbe Vermerk schreibt nichts mehr (Datei unveraendert)', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1');
  setzeBelegvermerke(f, [vermerk()], { jetzt });
  const vorher = fs.readFileSync(f, 'utf8');
  const r = setzeBelegvermerke(f, [vermerk()], { jetzt: new Date('2026-12-04T12:00:00Z') });
  assert.deepEqual([r.gesetzt.length, r.unveraendert], [0, 1]);
  assert.equal(fs.readFileSync(f, 'utf8'), vorher);
});

test('AB-Vermerk traegt die Lieferangaben der AB (Woche, ab Werk, Versandart) - nur in fester Form; neue Angaben schreiben neu, gleiche nicht', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1', { ueber: 'kunde' });
  const angaben = { kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', wortlaut: 'Liefertermin ca. Ende KW 51.2026 abgehend', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' }, hinweise: ['ohne_avis'] };
  const ab = (extra = {}) => vermerk({ art: 'ab', belegId: 'm1', liefertermin: '2026-12-18', angaben, ...extra });
  setzeBelegvermerke(f, [ab({ angaben: { ...angaben, fremd: 'Kundenname', versandart: { ...angaben.versandart, extra: 1 } } })], { jetzt });
  const e = leseAlle(f)['1001::l1'];
  assert.deepEqual(e.belegvermerke.ab.angaben, angaben);
  assert.equal(e.status, 'bestellt');
  assert.equal(e.beschaffung, undefined, 'die Angaben bestaetigen nichts');
  const vorher = fs.readFileSync(f, 'utf8');
  assert.deepEqual(setzeBelegvermerke(f, [ab()], { jetzt: new Date('2026-12-04T12:00:00Z') }).unveraendert, 1);
  assert.equal(fs.readFileSync(f, 'utf8'), vorher);
  // Die AB wird spaeter genauer gelesen (z. B. Versandart nachgetragen): der Vermerk wird neu geschrieben.
  const r = setzeBelegvermerke(f, [ab({ angaben: { ...angaben, versandart: { text: 'Spedition', weg: 'spedition' } } })], { jetzt: new Date('2026-12-04T13:00:00Z') });
  assert.equal(r.gesetzt.length, 1);
  assert.equal(leseAlle(f)['1001::l1'].belegvermerke.ab.angaben.versandart.weg, 'spedition');
  // An einer Rechnung haben Lieferangaben nichts zu suchen; Unsinn wird nie zu einem Vermerk.
  setzeBelegvermerke(f, [vermerk({ angaben }), ab({ belegId: 'm9', angaben: 'UPS' })], { jetzt });
  const danach = leseAlle(f)['1001::l1'].belegvermerke;
  assert.equal(danach.rechnung.angaben, undefined);
  assert.equal(danach.ab.angaben, undefined);
});

test('Trockenmodus: meldet, was gesetzt wuerde, und schreibt nichts', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1');
  const vorher = fs.readFileSync(f, 'utf8');
  const r = setzeBelegvermerke(f, [vermerk()], { jetzt, trocken: true });
  assert.equal(r.gesetzt.length, 1);
  assert.equal(fs.readFileSync(f, 'utf8'), vorher);
});

test('abgelehnt: Position ohne Schritt, AB an Ware, die schon raus ist, kaputte Angaben – nie ein neuer Eintrag', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1');
  setzeStatus(f, { orderId: '1001', lineItemId: 'l1', status: 'raus', actor: 'Person Eins', jetzt });
  const r = setzeBelegvermerke(f, [vermerk({ art: 'ab' }), vermerk({ lineItemId: 'gibtsnicht' }), vermerk({ art: 'lieferschein' }), vermerk({ datum: 'gestern' }), vermerk({ belegId: '' })], { jetzt });
  assert.equal(r.gesetzt.length, 0);
  assert.equal(r.abgelehnt.length, 5);
  assert.deepEqual(Object.keys(leseAlle(f)), ['1001::l1']);
  assert.equal(leseAlle(f)['1001::l1'].belegvermerke, undefined);
});

test('Ruecknahme: Vermerk weg, im Verlauf nachvollziehbar – und der naechste Lauf setzt ihn nicht wieder', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1');
  setzeBelegvermerke(f, [vermerk()], { jetzt });
  const e = nimmBelegvermerkZurueck(f, { orderId: '1001', lineItemId: 'l1', art: 'rechnung', actor: 'Person Zwei', notiz: 'gehoert zu einer Ladenbestellung', jetzt });
  assert.equal(e.belegvermerke.rechnung, undefined);
  assert.deepEqual(e.belegvermerke.zurueck, ['rechnung:m2']);
  assert.equal(e.status, 'bestellt');
  const letzter = e.verlauf.at(-1);
  assert.equal(letzter.aktion, 'Belegvermerk zurückgenommen: Rechnung'); assert.equal(letzter.von, 'Person Zwei'); assert.equal(letzter.vorher.belegId, 'm2');
  const r = setzeBelegvermerke(f, [vermerk()], { jetzt });
  assert.deepEqual([r.gesetzt.length, r.abgelehnt.length], [0, 1]);
  assert.throws(() => nimmBelegvermerkZurueck(f, { orderId: '1001', lineItemId: 'l1', art: 'rechnung', actor: 'Person Zwei', jetzt }), AuftragsstatusFehler);
});

test('„stimmt nicht“: Vorschlag verworfen, bleibt bei Wiederholung verworfen und laesst sich wieder oeffnen', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1', { ueber: 'kunde' });
  setzeBelegvermerke(f, [vermerk()], { jetzt });
  const e = entscheideVersandvorschlag(f, { orderId: '1001', lineItemId: 'l1', entscheidung: 'verworfen', actor: 'Person Zwei', jetzt });
  assert.deepEqual(e.belegvermerke.rechnung.vorschlag, { entscheidung: 'verworfen', am: jetzt.toISOString(), von: 'Person Zwei' });
  assert.equal(e.status, 'bestellt');
  setzeBelegvermerke(f, [vermerk()], { jetzt });
  assert.equal(leseAlle(f)['1001::l1'].belegvermerke.rechnung.vorschlag.entscheidung, 'verworfen');
  const offen = entscheideVersandvorschlag(f, { orderId: '1001', lineItemId: 'l1', entscheidung: 'offen', actor: 'Person Zwei', jetzt });
  assert.equal(offen.belegvermerke.rechnung.vorschlag, undefined);
  assert.throws(() => entscheideVersandvorschlag(f, { orderId: '1001', lineItemId: 'l1', entscheidung: 'gebucht', actor: 'Person Zwei', jetzt }), AuftragsstatusFehler);
});

test('Zurueck auf offen: Belegvermerke gehoeren zur alten Bestellung und wandern in den Verlauf', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1');
  setzeBelegvermerke(f, [vermerk()], { jetzt });
  const e = setzeZurueckAufOffen(f, { orderId: '1001', lineItemId: 'l1', actor: 'Person Eins', jetzt });
  assert.equal(e.belegvermerke, undefined);
  assert.equal(e.verlauf.at(-1).vorher.belegvermerke.rechnung.belegId, 'm2');
});

test('beschaedigte Belegvermerke in der Datei: Lesen bricht ab statt weiterzuschreiben', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  fs.writeFileSync(f, JSON.stringify({ version: 1, positionen: { '1001::l1': { status: 'bestellt', belegvermerke: { rechnung: { belegId: 7 } } } } }));
  assert.throws(() => leseAlle(f), /beschädigt/);
  fs.writeFileSync(f, JSON.stringify({ version: 1, positionen: { '1001::l1': { status: 'bestellt', belegvermerke: { ab: { belegId: 'm1', datum: '2026-12-03T10:00:00.000Z', quelle: 'beleg', angaben: 'UPS' } } } } }));
  assert.throws(() => leseAlle(f), /beschädigt/);
});

// ---------------------------------------------------------------- Dienstlauf

const pos = (lineItemId, lieferant, eintrag, extra = {}) => ({ lineItemId, lieferant, istMuster: false, eigenleistung: false, sku: `SKU-${lineItemId}`, mengeBestellt: 1, route: 'DROPSHIP', eintrag, ...extra });
const beleg = (id, art, orderId, lieferant, extra = {}) => ({ id, art, datum: '2026-12-03T10:00:00.000Z', lieferant, refs: { belegnummer: `V-${id}` }, zuordnung: { stufe: 'sicher', orderIds: [orderId], grund: `#${orderId} im Betreff` }, ...extra });

/** Vier Bestellungen: Hersteller → Kunde, Hersteller → Kettler, Grosshaendler → Kunde, Hersteller mit Teilrechnung. */
function szene(dir) {
  bestellt(dir, '1001', 'l1', { ueber: 'kunde' });
  bestellt(dir, '1002', 'l2', { ueber: 'kettler' });
  bestellt(dir, '1003', 'l3', { ueber: 'kunde' });
  bestellt(dir, '1004', 'l4', { ueber: 'kunde' });
  const kontext = () => {
    const alle = leseAlle(auftragsstatusPfad(dir));
    const k = (orderId, lineItemId, lieferant) => ({ orderId, orderName: `#${orderId}`, lieferanten: [lieferant], positionen: [pos(lineItemId, lieferant, alle[`${orderId}::${lineItemId}`])] });
    return {
      stammdaten: pruefeStammdaten({ lieferanten: { D: { rechnungAmVersandtag: true }, A: { rechnungAmVersandtag: false } } }),
      kandidaten: [k('1001', 'l1', 'D'), k('1002', 'l2', 'D'), k('1003', 'l3', 'A'), k('1004', 'l4', 'D')],
      belege: [beleg('ab1', 'ab', '1001', 'D', { liefertermin: '2026-12-12', lieferangaben: { art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' }, unbekannt: 'x' } }), beleg('r1', 'rechnung', '1001', 'D'), beleg('r2', 'rechnung', '1002', 'D'), beleg('r3', 'rechnung', '1003', 'A'),
        beleg('r4', 'rechnung', '1004', 'D', { betreff: 'Teilrechnung 77' }), beleg('v1', 'ab', '1004', 'D', { zuordnung: { stufe: 'vorschlag', orderIds: ['1004'] } })],
    };
  };
  return kontext;
}

test('Einstellung: ohne Datei trocken; scharf nur mit ausdruecklichem Eintrag', () => {
  const dir = privat();
  assert.equal(leseBelegEinstellungen(dir).vermerke, 'trocken');
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf' }));
  assert.equal(leseBelegEinstellungen(dir).vermerke, 'scharf');
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), '{kaputt');
  assert.equal(leseBelegEinstellungen(dir).vermerke, 'aus', 'unlesbare Einstellung schaltet ab, nicht scharf');
});

test('Lauf trocken: Zahlen ja, Datei unveraendert; scharf: Vermerke, Hinweise je Lieferziel, zweiter Lauf ohne Aenderung', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  const kontext = szene(dir);
  const vorher = fs.readFileSync(f, 'utf8');
  const t = vermerkeLauf({ privatDir: dir, kontext: kontext(), modus: 'trocken', jetzt });
  assert.equal(fs.readFileSync(f, 'utf8'), vorher);
  assert.deepEqual([t.modus, t.gesetzt, t.gestoppt], ['trocken', 4, 1]);
  assert.deepEqual(t.arten, { ab: 1, rechnung: 3 });

  const s = vermerkeLauf({ privatDir: dir, kontext: kontext(), modus: 'scharf', jetzt });
  assert.deepEqual([s.gesetzt, s.gestoppt, s.unveraendert], [4, 1, 0]);
  const alle = leseAlle(f);
  assert.ok(Object.values(alle).every(e => e.status === 'bestellt'), 'kein Schritt geaendert');
  assert.equal(alle['1001::l1'].belegvermerke.ab.liefertermin, '2026-12-12');
  assert.deepEqual(alle['1001::l1'].belegvermerke.ab.angaben, { art: 'versand', versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' } }, 'Lieferangaben der AB gehen in fester Form mit');
  assert.equal(alle['1003::l3'].belegvermerke.rechnung.amVersandtag, false, 'Grosshaendler: Rechnung ist Buchhaltung');
  assert.equal(alle['1004::l4'].belegvermerke, undefined, 'Teilrechnung und Vorschlag schreiben nichts');
  assert.deepEqual(s.vorschlaege, { versendet: 1, unterwegs: 1 }, 'Kunde: Versand buchen; Kettler: unterwegs zu uns; Grosshaendler: nichts');

  const nochmal = vermerkeLauf({ privatDir: dir, kontext: kontext(), modus: 'scharf', jetzt: new Date('2026-12-04T12:00:00Z') });
  assert.deepEqual([nochmal.gesetzt, nochmal.unveraendert], [0, 4]);
  const stand = leseVermerkStand(dir);
  assert.equal(stand.gesetztJeTag['2026-12-04'], 4);
  assert.deepEqual(stand.vorschlaege, { versendet: 1, unterwegs: 1 });
  assert.doesNotMatch(JSON.stringify(stand), /#100|Teilrechnung 77/, 'der Stand nennt nur Zahlen');
});

test('Lauf „aus“ tut nichts', () => {
  const dir = privat();
  const kontext = szene(dir);
  const r = vermerkeLauf({ privatDir: dir, kontext: kontext(), modus: 'aus', jetzt });
  assert.deepEqual([r.modus, r.gesetzt], ['aus', 0]);
  assert.equal(leseVermerkStand(dir), null);
});

test('Messung: Trefferquote je Lieferant aus Vermerken und spaeterem Versand, als Text ohne Namen', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  const kontext = szene(dir);
  vermerkeLauf({ privatDir: dir, kontext: kontext(), modus: 'scharf', jetzt });
  setzeStatus(f, { orderId: '1001', lineItemId: 'l1', status: 'raus', actor: 'Person Eins', jetzt: new Date('2026-12-04T15:00:00Z') });
  entscheideVersandvorschlag(f, { orderId: '1002', lineItemId: 'l2', entscheidung: 'verworfen', actor: 'Person Eins', jetzt });
  const m = messung({ kontext: kontext() });
  assert.deepEqual(m.jeLieferant.D.vorschlaege, { gesamt: 2, bestaetigt: 1, verworfen: 1, offen: 0 });
  assert.deepEqual(m.jeLieferant.D.tage, [1]);
  assert.equal(m.jeLieferant.A.vorschlaege.gesamt, 0);
  assert.match(m.text, /Lieferant D: 2 Vorschläge, 1 bestätigt, 1 verworfen, 0 offen · Trefferquote 50 %/);
  assert.match(m.text, /Lieferant A: Rechnungen 1/);
});

// ---------------------------------------------------------------- Uebernahme und Bericht

test('Uebernahme: Liefertermin aus der AB-Mail und Sendungsnummer aus der Versandmeldung werden mit abgelegt', () => {
  const dir = privat();
  uebernehmen([
    { id: 'm1', von: 'Auftrag <auftrag@lieferant-d.example>', datum: '2026-12-03T10:00:00Z', betreff: 'Auftragsbestätigung 500123 #1001', text: 'Voraussichtlicher Liefertermin: 12.12.2026', anhaenge: ['AB.pdf'], quelle: 'lieferant' },
    { id: 'm2', von: 'Versand <versand@lieferant-d.example>', datum: '2026-12-04T10:00:00Z', betreff: 'Versandbestätigung #1001', text: 'Sendungsnummer: 00340434161094042557 mit DHL', anhaenge: [], quelle: 'lieferant' },
    { id: 'm3', von: 'Rechnung <rechnung@lieferant-d.example>', datum: '2026-12-04T11:00:00Z', betreff: 'Rechnung 900123 #1001', text: 'anbei die Rechnung', anhaenge: ['Rechnung.pdf'], quelle: 'lieferant' },
  ], { privatDir: dir, jetzt, lieferantenDomains: ['lieferant-d.example'] });
  const b = leseBelege(lieferbelegePfad(dir)).belege;
  assert.equal(b.m1.liefertermin, '2026-12-12');
  assert.deepEqual(b.m2.sendung, { nummer: '00340434161094042557', dienst: 'DHL' });
  assert.equal(b.m3.art, 'rechnung', 'Rechnungen kommen im selben Lauf mit');
  assert.equal(b.m3.liefertermin, undefined);
});

test('Sekretaer-Bericht: eine Zeile mit Zahlen, nur wenn es etwas gibt, kein eigener Sendegrund', () => {
  const leer = { zugaenge: { daten: { zugaenge: {} } }, dienste: { daten: [] }, muster: { fehler: 'x' }, codex: { daten: null }, bestellungen: { fehler: 'x' }, freigaben: { daten: { offen: [] } }, ausschreibungen: { daten: [] } };
  const mit = bewerte({ ...leer, belegvermerke: { daten: { gesetztJeTag: { '2026-12-04': 3, '2026-12-03': 9 }, vorschlaege: { versendet: 2, unterwegs: 1 } } } }, { jetzt });
  assert.equal(mit.belegZeile, 'Belege: 3 Belegvermerke gesetzt, 2 Vorschläge offen');
  assert.ok(!mit.befunde.some(b => /Beleg/.test(b.text)), 'kein Befund: loest keinen Versand aus');
  const text = formatiere({ befunde: [], belegZeile: mit.belegZeile, link: 'http://x', jetzt });
  assert.deepEqual(text.split('\n').slice(1).filter(Boolean), ['Belege: 3 Belegvermerke gesetzt, 2 Vorschläge offen', 'http://x']);
  assert.equal(bewerte({ ...leer, belegvermerke: { daten: null } }, { jetzt }).belegZeile, null);
  assert.equal(bewerte({ ...leer, belegvermerke: { daten: { gesetztJeTag: {}, vorschlaege: { versendet: 0, unterwegs: 4 } } } }, { jetzt }).belegZeile, null);
});

// ---------------------------------------------------------------- Angaben aus dem Beleg-PDF

test('PDF-Angaben: Bestellnummer und Liefertermin aus dem PDF, einmal je Beleg, kein PDF-Text in der Ablage', async () => {
  const { pdfAngabenNachtragen } = await import('../scripts/lieferbelege.mjs');
  const dir = privat();
  const b = (id, extra = {}) => ({ id, art: 'rechnung', datum: '2026-12-03T08:00:00Z', von: 'Beleg <beleg@lieferant-d.example>', domain: 'lieferant-d.example', anhaenge: ['Beleg.pdf'], refs: { betreffNummern: [] }, ...extra });
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  fs.writeFileSync(lieferbelegePfad(dir), JSON.stringify({ version: 1, absender: {}, geprueft: {}, laeufe: [], belege: {
    r1: b('r1'), a1: b('a1', { art: 'ab' }), a2: b('a2', { art: 'ab', liefertermin: '2026-12-10' }), fertig: b('fertig', { pdf: { am: 'x', v: PDF_VERSION } }), alt: b('alt', { datum: '2026-11-01T08:00:00Z' }), ls: b('ls', { art: 'lieferschein' }), scan: b('scan'),
  } }));
  const mail = text => Buffer.from(`From: beleg@lieferant-d.example\r\nSubject: Beleg\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="g"\r\n\r\n--g\r\nContent-Type: text/plain\r\n\r\nim Anhang\r\n--g\r\nContent-Type: application/pdf; name="Beleg.pdf"\r\nContent-Disposition: attachment; filename="Beleg.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(`%PDF-1.4 ${text}`).toString('base64')}\r\n--g--\r\n`);
  const sitzung = async (zugang, arbeit) => arbeit({
    suche: async () => [1, 2, 3, 4, 5],
    daten: async () => [{ uid: 1, id: 'r1' }, { uid: 2, id: 'a1' }, { uid: 3, id: 'a2' }, { uid: 4, id: 'ls' }, { uid: 5, id: 'scan' }],
    nachricht: async uid => mail(`BELEG${uid}`),
  });
  const TEXT = { 1: 'Kommission: #1001 Mustermann GEHEIM\nRechnung 900123', 2: 'Ihr Zeichen #1002\nLiefertermin: 15.12.2026', 3: 'Ihr Zeichen #1003\nLiefertermin: 20.12.2026', 4: 'Lieferschein 55 zu #1004\nTeillieferung', 5: '' };
  const analyse = inhalt => ({ text: TEXT[/BELEG(\d)/.exec(inhalt.toString())[1]] });
  const r = await pdfAngabenNachtragen({ privatDir: dir, jetzt, sitzung, analyse, zugang: { benutzer: 'a', passwort: 'test-passwort' } });
  assert.deepEqual(r, { gelesen: 5, offen: 0, mitNummer: 4, mitTermin: 1 });
  // Codex-Review #2626: auch Lieferscheine werden gelesen (Teilmenge nur im PDF); ein PDF ohne Text gilt als unlesbar.
  const nach = leseBelege(lieferbelegePfad(dir)).belege;
  assert.equal(nach.ls.pdf.teil, true);
  assert.equal(nach.scan.pdf.unlesbar, true);
  assert.equal(nach.r1.pdf.unlesbar, undefined);
  const d = leseBelege(lieferbelegePfad(dir)).belege;
  assert.deepEqual(d.r1.refs.pdfNummern, ['#1001']);
  assert.equal(d.r1.liefertermin, undefined, 'Termin nur bei einer AB');
  assert.equal(d.a1.liefertermin, '2026-12-15');
  assert.equal(d.a2.liefertermin, '2026-12-10', 'ein Termin aus der Mail bleibt');
  assert.ok(d.r1.pdf.am && d.a1.pdf.am);
  assert.ok(!JSON.stringify(d).includes('GEHEIM'), 'kein PDF-Text in der Ablage');
  assert.deepEqual(await pdfAngabenNachtragen({ privatDir: dir, jetzt, sitzung, analyse, zugang: { benutzer: 'a', passwort: 'test-passwort' } }), { gelesen: 0, offen: 0 });
});

test('PDF-Angaben einer AB: Woche, Versand ab Werk und Versandart werden gespeichert - auch fuer eine AB, die aelter als eine Woche ist', async () => {
  const { pdfAngabenNachtragen } = await import('../scripts/lieferbelege.mjs');
  const dir = privat();
  const b = (id, extra = {}) => ({ id, art: 'ab', datum: '2026-11-19T06:25:00Z', von: 'Beleg <beleg@lieferant-d.example>', domain: 'lieferant-d.example', anhaenge: ['Auftrag.pdf'], refs: { betreffNummern: [] }, ...extra });
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  fs.writeFileSync(lieferbelegePfad(dir), JSON.stringify({ version: 1, absender: {}, geprueft: {}, laeufe: [], belege: {
    alt: b('alt'), mail: b('mail', { liefertermin: '2026-12-10' }), v2: b('v2', { liefertermin: '2026-12-01', pdf: { am: 'x', v: 2, termin: true } }),
    rechnung: b('rechnung', { art: 'rechnung' }), uralt: b('uralt', { datum: '2026-10-01T08:00:00Z' }), weg: b('weg'),
  } }));
  // Fenster: AB 30 Tage, Rechnung 7 Tage; eine schon gelesene AB alten Stands wird noch einmal gelesen.
  assert.equal(AB_PDF_TAGE, 30);
  assert.deepEqual(pdfAngabenOffen({ privatDir: dir, jetzt }).map(x => x.id).sort(), ['alt', 'mail', 'v2', 'weg']);
  assert.deepEqual(pdfAngabenOffen({ privatDir: dir, jetzt, tage: 90 }).map(x => x.id).sort(), ['alt', 'mail', 'uralt', 'v2', 'weg'], 'das weitere Fenster gilt nur fuer Auftragsbestaetigungen');
  const AB = 'Komm.:                                 1001 MUSTERMANN GEHEIM\nVersandart:                            UPS Standard\nEine Avisierung vorab ist daher NICHT möglich.\nLiefertermin                           ca. Ende KW 51.2026 abgehend';
  const mail = nr => Buffer.from(`From: beleg@lieferant-d.example\r\nSubject: Beleg\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="g"\r\n\r\n--g\r\nContent-Type: text/plain\r\n\r\nim Anhang\r\n--g\r\nContent-Type: application/pdf; name="Auftrag.pdf"\r\nContent-Disposition: attachment; filename="Auftrag.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(`%PDF-1.4 BELEG${nr}`).toString('base64')}\r\n--g--\r\n`);
  const suchen = [];
  const sitzung = async (zugang, arbeit) => arbeit({
    suche: async (q) => { suchen.push(q); return [1, 2, 3]; },
    daten: async () => [{ uid: 1, id: 'alt' }, { uid: 2, id: 'mail' }, { uid: 3, id: 'v2' }],
    nachricht: async uid => mail(uid),
  });
  const analyse = () => ({ text: AB });
  const zugang = { benutzer: 'a', passwort: 'test-passwort' };
  const r = await pdfAngabenNachtragen({ privatDir: dir, jetzt, sitzung, analyse, zugang });
  assert.deepEqual(r, { gelesen: 3, offen: 1, mitNummer: 3, mitTermin: 2, nichtGefunden: 1 });
  assert.match(suchen[0], /newer_than:19d$/, 'die Postfachsuche reicht bis zum aeltesten offenen Beleg');
  const d = leseBelege(lieferbelegePfad(dir)).belege;
  assert.deepEqual(d.alt.refs.pdfNummern, ['#1001']);
  assert.equal(d.alt.liefertermin, '2026-12-18');
  assert.deepEqual(d.alt.lieferangaben, { kw: { woche: 51, jahr: 2026, teil: 'ende' }, ungefaehr: true, art: 'versand', wortlaut: 'Liefertermin ca. Ende KW 51.2026 abgehend',
    versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' }, hinweise: ['ohne_avis'] });
  assert.deepEqual([d.alt.pdf.v, d.alt.pdf.termin], [PDF_VERSION, true]);
  // Der Termin aus der Mail bleibt; Woche und Wortlaut des PDF gehoeren dann nicht dazu, die Versandart schon.
  assert.equal(d.mail.liefertermin, '2026-12-10');
  assert.deepEqual(d.mail.lieferangaben, { versandart: { text: 'UPS Standard', weg: 'paket', dienst: 'UPS' }, hinweise: ['ohne_avis'] });
  // Ein Termin, der schon aus dem PDF kam, wird beim erneuten Lesen ersetzt.
  assert.equal(d.v2.liefertermin, '2026-12-18');
  assert.ok(!JSON.stringify(d).includes('GEHEIM'), 'kein PDF-Text in der Ablage');
  // Nicht im Postfach gefunden: gezaehlt, nach PDF_VERSUCHE nicht mehr geholt.
  assert.equal(d.weg.pdfFehlt, 1);
  assert.equal(d.weg.pdf, undefined);
  for (let i = 1; i < PDF_VERSUCHE; i += 1) await pdfAngabenNachtragen({ privatDir: dir, jetzt, sitzung, analyse, zugang });
  assert.equal(leseBelege(lieferbelegePfad(dir)).belege.weg.pdfFehlt, PDF_VERSUCHE);
  assert.deepEqual(await pdfAngabenNachtragen({ privatDir: dir, jetzt, sitzung, analyse, zugang }), { gelesen: 0, offen: 0 });
  // Nachhol-Lauf von Hand: Fenster und Menge einstellbar.
  assert.deepEqual(await pdfAngabenNachtragen({ privatDir: dir, jetzt, sitzung, analyse, zugang, tage: 90, max: 1 }), { gelesen: 0, offen: 1, mitNummer: 0, mitTermin: 0, nichtGefunden: 1 });
});

test('pdfAngabenSetzen: Angaben nur in erlaubter Form; liest das PDF spaeter keinen Termin mehr, faellt der alte PDF-Termin weg', () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  const b = (id, extra = {}) => ({ id, art: 'ab', datum: '2026-12-01T08:00:00Z', von: 'x@lieferant-d.example', domain: 'lieferant-d.example', anhaenge: ['a.pdf'], refs: {}, ...extra });
  fs.writeFileSync(lieferbelegePfad(dir), JSON.stringify({ version: 1, absender: {}, geprueft: {}, laeufe: [], belege: {
    a: b('a'), wunsch: b('wunsch', { liefertermin: '2026-12-09', lieferangaben: { art: 'versand' }, pdf: { am: 'x', v: 3, termin: true } }), r: b('r', { art: 'rechnung' }),
    mail: b('mail', { liefertermin: '2026-12-18', lieferangaben: { kw: { woche: 51, jahr: 2026 }, art: 'versand', wortlaut: 'Lieferwoche KW 51', hinweise: ['ohne_avis'] } }),
  } }));
  pdfAngabenSetzen({
    a: { nummern: [], liefertermin: '2026-12-18', angaben: { kw: { woche: 51, jahr: 2026 }, art: 'unsinn', wortlaut: 'KW 51 <b>', fremd: { tief: 1 } } },
    wunsch: { nummern: [], liefertermin: null, angaben: null },
    mail: { nummern: [], liefertermin: null, angaben: { versandart: { text: 'Spedition', weg: 'spedition' }, hinweise: ['annahme_noetig'] } },
    r: { nummern: [], liefertermin: '2026-12-18', angaben: { art: 'versand' } },
  }, { privatDir: dir, jetzt });
  const d = leseBelege(lieferbelegePfad(dir)).belege;
  assert.deepEqual(d.a.lieferangaben, { kw: { woche: 51, jahr: 2026 }, wortlaut: 'KW 51 b' });
  assert.deepEqual([d.wunsch.liefertermin, d.wunsch.lieferangaben], [undefined, undefined]);
  assert.deepEqual([d.r.liefertermin, d.r.lieferangaben], [undefined, undefined], 'nur eine AB traegt Lieferangaben');
  // Termin und Angaben aus dem Mailtext bleiben; das PDF ergaenzt nur, was dort fehlt.
  const mitMail = { kw: { woche: 51, jahr: 2026 }, art: 'versand', wortlaut: 'Lieferwoche KW 51', versandart: { text: 'Spedition', weg: 'spedition' }, hinweise: ['ohne_avis', 'annahme_noetig'] };
  assert.deepEqual([d.mail.liefertermin, d.mail.lieferangaben], ['2026-12-18', mitMail]);
  // Neulesen: was das PDF frueher beitrug, gilt nicht weiter - was die Mail sagte, schon.
  pdfAngabenSetzen({ mail: { nummern: [], liefertermin: null, angaben: null } }, { privatDir: dir, jetzt });
  assert.deepEqual(leseBelege(lieferbelegePfad(dir)).belege.mail.lieferangaben, { kw: { woche: 51, jahr: 2026 }, art: 'versand', wortlaut: 'Lieferwoche KW 51', hinweise: ['ohne_avis'] });
});

// ---------------------------------------------------------------- Codex-Review #2620, Runde 1

test('sperren: bestehender Vermerk wird gesperrt (Verlauf), bleibt bei Wiederholung gesperrt und wird mit gueltigem Beleg wieder frei', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1', { ueber: 'kunde' });
  setzeBelegvermerke(f, [vermerk()], { jetzt });
  const sperre = { orderId: '1001', lineItemId: 'l1', art: 'rechnung', belegId: 'm2', grund: 'Storno vom Lieferanten offen' };
  const r = setzeBelegvermerke(f, [], { jetzt, sperren: [sperre] });
  assert.equal(r.gesperrt.length, 1);
  const e = leseAlle(f)['1001::l1'];
  assert.deepEqual(e.belegvermerke.rechnung.gesperrt, { am: jetzt.toISOString(), grund: 'Storno vom Lieferanten offen' });
  assert.equal(e.status, 'bestellt');
  assert.equal(e.verlauf.at(-1).aktion, 'Belegvermerk gesperrt: Rechnung');
  const vorher = fs.readFileSync(f, 'utf8');
  assert.equal(setzeBelegvermerke(f, [], { jetzt, sperren: [sperre] }).gesperrt.length, 0);
  assert.equal(fs.readFileSync(f, 'utf8'), vorher, 'zweite Sperre schreibt nichts');
  assert.equal(setzeBelegvermerke(f, [], { jetzt, sperren: [{ ...sperre, belegId: 'anderer' }] }).gesperrt.length, 0, 'nur der genannte Beleg');
  const frei = setzeBelegvermerke(f, [vermerk()], { jetzt });
  assert.equal(frei.gesetzt.length, 1);
  assert.equal(leseAlle(f)['1001::l1'].belegvermerke.rechnung.gesperrt, undefined);
});

test('Lauf: kommt nach dem Vermerk ein Storno, verschwindet der Hinweis beim naechsten Lauf', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  const kontext = szene(dir);
  vermerkeLauf({ privatDir: dir, kontext: kontext(), modus: 'scharf', jetzt });
  const mitStorno = () => { const k = kontext(); k.belege.push(beleg('s1', 'storno', '1001', 'D')); return k; };
  const r = vermerkeLauf({ privatDir: dir, kontext: mitStorno(), modus: 'scharf', jetzt });
  assert.equal(r.gesperrt, 2, 'AB und Rechnung der stornierten Bestellung');
  assert.deepEqual(r.vorschlaege, { versendet: 0, unterwegs: 1 });
  assert.ok(leseAlle(f)['1001::l1'].belegvermerke.rechnung.gesperrt);
  assert.equal(vermerkeLauf({ privatDir: dir, kontext: mitStorno(), modus: 'scharf', jetzt }).gesperrt, 0);
});

test('PDF-Angaben: Teilrechnung im PDF wird als Kennzeichen abgelegt', async () => {
  const { pdfAngabenSetzen } = await import('../lib/lieferbelege.mjs');
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  fs.writeFileSync(lieferbelegePfad(dir), JSON.stringify({ version: 1, absender: {}, geprueft: {}, laeufe: [], belege: { r1: { id: 'r1', art: 'rechnung', refs: {} }, r2: { id: 'r2', art: 'rechnung', refs: {} } } }));
  pdfAngabenSetzen({ r1: { nummern: [], liefertermin: null, teil: true }, r2: { nummern: [], liefertermin: null, teil: false } }, { privatDir: dir, jetzt });
  const b = leseBelege(lieferbelegePfad(dir)).belege;
  assert.equal(b.r1.pdf.teil, true);
  assert.equal(b.r2.pdf.teil, undefined);
});

test('Codex Runde 2: der Rechnungsvermerk haelt fest, in welchem Schritt die Position beim Erfassen stand', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-belegstatus-'));
  const datei = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1');
  bestellt(dir, '1001', 'l2');
  setzeStatus(datei, { orderId: '1001', lineItemId: 'l1', status: 'geliefert', actor: 'Person Eins', jetzt: new Date('2026-12-02T09:00:00Z') });
  setzeBelegvermerke(datei, ['l1', 'l2'].map(l => ({ orderId: '1001', lineItemId: l, art: 'rechnung', belegId: 'b1', datum: '2026-12-03', menge: 1, amVersandtag: true, grund: 'Test' })));
  const alle = leseAlle(datei);
  assert.equal(alle['1001::l1'].belegvermerke.rechnung.beiStatus, 'geliefert');
  assert.equal(alle['1001::l2'].belegvermerke.rechnung.beiStatus, 'bestellt');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Stufe 3: Schalter still - fehlt er, trocken; nie schaerfer als die Belegvermerke; Sekretaer-Zeile nennt still Abgehaktes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-still-'));
  assert.deepEqual(leseBelegEinstellungen(dir), { vermerke: 'trocken', still: 'trocken', abBestellt: 'trocken', avisMail: 'trocken', stillStreng: false, sammelBuchen: false, glsMehrere: false, abAbgleich: false, glsVersender: {} });
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  const setze = d => fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify(d));
  setze({ vermerke: 'scharf' });
  assert.equal(leseBelegEinstellungen(dir).still, 'trocken');
  setze({ vermerke: 'scharf', still: 'scharf' });
  assert.equal(leseBelegEinstellungen(dir).still, 'scharf');
  setze({ vermerke: 'trocken', still: 'scharf' });
  assert.equal(leseBelegEinstellungen(dir).still, 'trocken');
  setze({ vermerke: 'aus', still: 'scharf' });
  assert.equal(leseBelegEinstellungen(dir).still, 'aus');
  setze({ vermerke: 'scharf', still: 'ja' });
  assert.equal(leseBelegEinstellungen(dir).still, 'aus', 'unbekannter Wert schaltet ab');
  // Sammelbelege stillbuchen (22.12.2026): Standard aus, nur mit eigenem Schalter UND scharfem stillem Abhaken.
  setze({ vermerke: 'scharf', still: 'scharf' });
  assert.equal(leseBelegEinstellungen(dir).sammelBuchen, false, 'Standard aus');
  setze({ vermerke: 'scharf', still: 'scharf', sammelBuchen: true });
  assert.equal(leseBelegEinstellungen(dir).sammelBuchen, true);
  setze({ vermerke: 'scharf', still: 'trocken', sammelBuchen: true });
  assert.equal(leseBelegEinstellungen(dir).sammelBuchen, false, 'nie schaerfer als still');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- Sammelbelege (22.12.2026)

test('Sammelbeleg-Vermerk: Lieferschein und Lieferart bleiben am Versandvermerk, fremde Werte nicht; Bloecke nur in fester Form', () => {
  const dir = privat(); const f = auftragsstatusPfad(dir);
  bestellt(dir, '1001', 'l1', { ueber: 'kunde' });
  const v = { ...vermerk({ art: 'versand', belegId: 'm9' }), sammelBlock: { lieferschein: 'LS-123456', weg: 'kunde', name: 'Kundenname' } };
  assert.equal(setzeBelegvermerke(f, [v], { jetzt }).gesetzt.length, 1);
  assert.deepEqual(leseAlle(f)['1001::l1'].belegvermerke.versand.sammelBlock, { lieferschein: '123456', weg: 'kunde' });
  assert.equal(setzeBelegvermerke(f, [v], { jetzt }).unveraendert, 1, 'gleicher Vermerk bleibt unveraendert');
  const bad = setzeBelegvermerke(f, [{ ...vermerk({ art: 'versand', belegId: 'm10' }), sammelBlock: { lieferschein: '1', weg: 'abholung' } }], { jetzt });
  assert.equal(leseAlle(f)['1001::l1'].belegvermerke.versand.sammelBlock, undefined, 'Lieferart abholung wird nie als Sammelblock vermerkt');
  assert.equal(bad.gesetzt.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('PDF-Angaben: Sammelbelege werden einmal fuer Lieferschein-Bloecke nachgelesen, Bloecke landen in fester Form', () => {
  const dir = privat();
  const mail = (id, extra = {}) => ({ id, threadId: id, datum: '2026-12-14T10:00:00.000Z', von: 'rechnung@lieferant-c.example', betreff: `Rechnung ${id}`, text: 'Anbei', anhaenge: ['r.pdf'], ...extra });
  uebernehmen([mail('m1'), mail('m2')], { privatDir: dir, jetzt: new Date('2026-12-14T11:00:00Z'), lieferantenDomains: ['lieferant-c.example'] });
  const jz = new Date('2026-12-22T10:00:00Z');
  pdfAngabenSetzen({ m1: { nummern: ['#9001', '#9002'] }, m2: { nummern: ['#9003'] } }, { privatDir: dir, jetzt: new Date('2026-12-14T12:00:00Z') });
  assert.deepEqual(pdfAngabenOffen({ privatDir: dir, jetzt: jz }).map(b => b.id), ['m1'], 'nur der Sammelbeleg, aelter als 7 Tage');
  const n = pdfAngabenSetzen({ m1: { nummern: ['#9001', '#9002'], bloecke: [{ lieferschein: '2000000002', lieferdatum: '2026-12-17', ref: '9002', art: 'adresse', plz: '10115', strasse: 'beispielweg12', zeilen: [{ artikel: '2059-000128', menge: 4.25, einheit: 'LMT', netto: 99 }], name: 'x' }] } }, { privatDir: dir, jetzt: jz });
  assert.equal(n.gelesen, 1);
  const b = leseBelege(lieferbelegePfad(dir)).belege.m1;
  assert.equal(b.pdf.bloecke.length, 1);
  assert.deepEqual(b.pdf.bloecke[0].zeilen, [{ artikel: '2059-000128', menge: 4.25, einheit: 'LMT' }], 'kein Preis');
  assert.equal(b.pdf.bloecke[0].name, undefined);
  assert.deepEqual(pdfAngabenOffen({ privatDir: dir, jetzt: jz }), [], 'danach nicht noch einmal');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('PDF-Angaben einer AB: gelesene Positionen werden ohne Preise abgelegt; eine AB ohne Positionen-Lesung wird im Fenster einmal nachgelesen', () => {
  const dir = privat();
  fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true });
  const b = (id, extra = {}) => ({ id, art: 'ab', datum: '2026-12-01T08:00:00Z', von: 'x@lieferant-d.example', domain: 'lieferant-d.example', anhaenge: ['a.pdf'], refs: {}, ...extra });
  fs.writeFileSync(lieferbelegePfad(dir), JSON.stringify({ version: 1, absender: {}, geprueft: {}, laeufe: [], belege: {
    alt: b('alt', { pdf: { am: 'x', v: PDF_VERSION } }), uralt: b('uralt', { datum: '2026-10-01T08:00:00Z', pdf: { am: 'x', v: PDF_VERSION } }),
    rechnung: b('rechnung', { art: 'rechnung', pdf: { am: 'x', v: PDF_VERSION } }),
  } }));
  assert.deepEqual(pdfAngabenOffen({ privatDir: dir, jetzt }).map(x => x.id), ['alt'], 'nur die AB im Fenster; Rechnungen tragen keine Positionen');
  const ab = { layout: 'vorgang', belegnummer: 'XX001/0001', referenzText: 'KOM. MUSTERMANN 9001', summe: 99,
    positionen: [{ pos: '00500', artikel: 'TEST-1', bezeichnung: 'Testware', farbe: '82', menge: 3, einheit: 'stk', masse: [], preis: 12.5, betrag: 37.5 }] };
  pdfAngabenSetzen({ alt: { nummern: [], liefertermin: null, angaben: null, ab } }, { privatDir: dir, jetzt });
  const d = leseBelege(lieferbelegePfad(dir)).belege;
  assert.deepEqual(d.alt.pdf.ab.positionen.map(p => [p.artikel, p.menge, p.einheit]), [['TEST-1', 3, 'stk']]);
  assert.equal(d.alt.pdf.ab.referenzText, '9001');
  assert.ok(!/MUSTERMANN|12\.5|37\.5/.test(JSON.stringify(d.alt.pdf)), 'weder Name noch Preise in der Ablage');
  assert.deepEqual(pdfAngabenOffen({ privatDir: dir, jetzt }), [], 'einmal gelesen reicht');
  // ein Aufruf ohne Lesung laesst die vorhandene stehen
  pdfAngabenSetzen({ alt: { nummern: [], liefertermin: null, angaben: null } }, { privatDir: dir, jetzt });
  assert.equal(leseBelege(lieferbelegePfad(dir)).belege.alt.pdf.ab.positionen.length, 1);
  // gelesen, aber keine AB erkannt: null bleibt stehen und wird nicht wiederholt
  pdfAngabenSetzen({ alt: { nummern: [], liefertermin: null, angaben: null, ab: null } }, { privatDir: dir, jetzt });
  assert.equal(leseBelege(lieferbelegePfad(dir)).belege.alt.pdf.ab, null);
  assert.deepEqual(pdfAngabenOffen({ privatDir: dir, jetzt }), []);
});
