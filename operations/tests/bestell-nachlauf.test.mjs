import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { schreibeNachlauf, liesNachlauf, nachlaufPfad, nachlaufEintraege, NACHLAUF_KENNUNGEN, nachlaufLink } from '../lib/bestell-nachlauf.mjs';
import { offeneFreigaben, hakeAb, uebernimm, freigabeNummer, QUELLEN_MITARBEITER, ART_NACHLAUF, FreigabeFehler, NACHLAUF_MAX_STUNDEN, klartextFuer } from '../lib/freigabe-liste.mjs';

// Nur erfundene Daten.
const JETZT = new Date('2026-12-04T09:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-nachlauf-'));
const eintrag = (art, nr, extra = {}) => ({ art, nr, seit: '2026-11-10T08:00:00.000Z', stufe: 'rot', link: '#/einkauf?ab=verzug', ...extra });

test('Datei: schreiben und lesen, nur Nummer, Art, Datum, Stufe und interner Link', () => {
  const privat = tmp();
  schreibeNachlauf(privat, [eintrag('verzug', '1234'), eintrag('ab-fehlt', '1250', { stufe: 'gelb' })], { jetzt: JETZT, belege: true });
  assert.equal(fs.statSync(nachlaufPfad(privat)).mode & 0o777, 0o600);
  const r = liesNachlauf(privat);
  assert.equal(r.erzeugtAm, JETZT.toISOString());
  assert.equal(r.belege, true);
  assert.deepEqual(r.eintraege.map(e => Object.keys(e).sort()), [['art', 'link', 'nr', 'seit', 'stufe'], ['art', 'link', 'nr', 'seit', 'stufe']]);
});

test('Lesen ist streng: fremde Art, falsche Nummer und fremder Link kommen nicht durch; fehlende Datei ist null', () => {
  const privat = tmp();
  assert.equal(liesNachlauf(privat), null);
  fs.mkdirSync(path.dirname(nachlaufPfad(privat)), { recursive: true });
  fs.writeFileSync(nachlaufPfad(privat), JSON.stringify({ erzeugtAm: JETZT.toISOString(), belege: true, eintraege: [
    eintrag('verzug', '1234', { link: 'https://boese.example/x', name: 'Erika Mustermann' }),
    eintrag('unbekannt', '1235'), eintrag('verzug', 'Erika'), null,
  ] }));
  const r = liesNachlauf(privat);
  assert.equal(r.eintraege.length, 1);
  assert.equal(r.eintraege[0].link, '#/einkauf?ab=verzug', 'der Link kommt nie aus der Datei');
  assert.equal(nachlaufLink('ab-fehlt', '1250'), '#/einkauf?abq=%231250');
  assert.ok(!('name' in r.eintraege[0]));
  fs.writeFileSync(nachlaufPfad(privat), '{kaputt');
  assert.throws(() => liesNachlauf(privat), SyntaxError);
});

test('Ableitung ohne Bestellungen ist leer und kennt nur die fuenf Arten', () => {
  assert.deepEqual(nachlaufEintraege({ bestellzeilen: [], statusAlle: {}, belegZeilen: [], jetzt: JETZT }), []);
  assert.deepEqual([...NACHLAUF_KENNUNGEN].sort(), ['ab-abweichung', 'ab-fehlt', 'abholung-offen', 'geliefert', 'ohne-mail', 'termin', 'versand-fehlt', 'verzug']);
});

test('Freigabe-Liste: Karten je Bestellung, nicht abhakbar, übernehmbar, auch für Mitarbeiter', () => {
  const privat = tmp();
  schreibeNachlauf(privat, [eintrag('verzug', '1234'), eintrag('ab-fehlt', '1250'), eintrag('termin', '1260'), eintrag('ab-abweichung', '1270')], { jetzt: JETZT, belege: true });
  const r = offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER });
  const karten = r.offen.filter(v => v.quelle === 'nachlauf');
  assert.deepEqual(karten.map(v => [v.art, v.zusatz, v.abhakbar]).sort(), [
    [ART_NACHLAUF['ab-abweichung'], '#1270', false], [ART_NACHLAUF['ab-fehlt'], '#1250', false],
    [ART_NACHLAUF.termin, '#1260', false], [ART_NACHLAUF.verzug, '#1234', false],
  ].sort());
  assert.deepEqual(r.quellen.find(q => q.name === 'Bestell-Nachlauf'), { name: 'Bestell-Nachlauf', zuletzt: JETZT.toISOString(), ok: true, hinweis: '' });
  const nummer = freigabeNummer('nachlauf', 'verzug:1234');
  assert.throws(() => hakeAb(privat, { nummer, status: 'erledigt', jetzt: JETZT }), FreigabeFehler);
  assert.equal(uebernimm(privat, { nummer, aktion: 'nehmen', von: 'test-mitarbeiter', jetzt: JETZT, quellen: QUELLEN_MITARBEITER }).zustaendig.wer, 'test-mitarbeiter');
});

test('Herzschlag: alter Stand, fehlende Belege und kaputte Datei sind sichtbar, nie „nichts da“', () => {
  const privat = tmp();
  const quelle = (jetzt = JETZT) => offeneFreigaben(privat, jetzt).quellen.find(q => q.name === 'Bestell-Nachlauf');
  assert.deepEqual(quelle(), { name: 'Bestell-Nachlauf', zuletzt: null, ok: false, hinweis: 'noch kein Lauf' });
  schreibeNachlauf(privat, [], { jetzt: JETZT, belege: false });
  assert.match(quelle().hinweis, /Belege nicht geladen/);
  schreibeNachlauf(privat, [], { jetzt: JETZT, belege: true });
  assert.equal(quelle(new Date(JETZT.getTime() + (NACHLAUF_MAX_STUNDEN * 60 + 5) * 60_000)).hinweis, 'zu alt');
  fs.writeFileSync(nachlaufPfad(privat), '{kaputt');
  const r = offeneFreigaben(privat, JETZT);
  assert.match(r.fehler.join(' '), /Bestell-Nachlauf nicht lesbar: beschädigt/);
});

test('Dashboard-Dienst: ohne Bestelldaten wird nichts geschrieben (alter Stand veraltet sichtbar)', async () => {
  const { createApi } = await import('../../scripts/dashboard-api.mjs');
  const privat = tmp();
  const api = createApi({ privatDirPath: privat, now: () => JETZT });
  const r = api.nachlaufSchreiben();
  assert.equal(r.ok, false);
  assert.equal(fs.existsSync(nachlaufPfad(privat)), false);
});

// --- Belege: "geliefert" statt "ueberfaellig" (2026-12-04) ---------------------------------------------------------
// Bestellung #1234 beim Lieferanten "lief-a", am 03.11. bestellt, am 04.12. weit ueber 14 Tage: ohne Beleg "verzug".
const BESTELLT = '2026-11-03T08:00:00.000Z';
const zeileFuer = (orderId, name, lieferanten) => ({
  orderId, orderName: name, datum: '2026-11-02T10:00:00.000Z', kundenname: 'Erika Mustermann', zahlungsstatus: 'PAID', offen: true, testbestellung: false, storniert: false,
  auftrag: { id: orderId, name, ampel: 'gruen', hinweise: [], positionen: lieferanten.map((l, i) => ({ lineItemId: `${orderId}-p${i}`, titel: 'Test-Teppich', lieferant: l, menge: 1, mengeBestellt: 1, istMuster: false })) },
});
const statusFuer = (orderId, anzahl, bestelltAm = BESTELLT) => Object.fromEntries(Array.from({ length: anzahl }, (_, i) => [`${orderId}::${orderId}-p${i}`, { orderId, lineItemId: `${orderId}-p${i}`, status: 'bestellt', bestelltAm }]));
const beleg = (orderId, lieferant, extra) => ({ id: `${orderId}|${lieferant}`, orderId, orderName: '#1234', lieferant, nurMuster: false, ab: null, lieferschein: null, storno: null, rechnung: null, ...extra });
const ableiten = (belegZeilen, lieferanten = ['lief-a'], statusAnzahl = lieferanten.length) => nachlaufEintraege({
  bestellzeilen: [zeileFuer('o1', '#1234', lieferanten)], statusAlle: statusFuer('o1', statusAnzahl), belegZeilen, jetzt: JETZT,
});

test('Beleg: ohne Beleg bleibt es Verzug (Grundlage der folgenden Faelle)', () => {
  const r = ableiten([]);
  assert.deepEqual(r.map(e => [e.art, e.nr, e.stufe]), [['verzug', '1234', 'rot']]);
});

test('Beleg: Rechnung nach dem Bestelldatum -> geliefert mit Belegart und Belegdatum, keine Namen', () => {
  const r = ableiten([beleg('o1', 'lief-a', { rechnung: { id: 'b1', art: 'rechnung', datum: '2026-11-13', erledigt: null } })]);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0], { art: 'geliefert', nr: '1234', seit: '2026-11-13T00:00:00.000Z', stufe: 'gelb', link: '#/einkauf?abq=%231234', belegArt: 'rechnung', belegDatum: '2026-11-13' });
});

test('Beleg: Lieferschein am Bestelltag zaehlt, ein Lieferschein gewinnt gegen eine Rechnung vom selben Tag', () => {
  const r = ableiten([beleg('o1', 'lief-a', { lieferschein: { id: 'b2', art: 'lieferschein', datum: '2026-11-03' }, rechnung: { id: 'b3', art: 'rechnung', datum: '2026-11-03' } })]);
  assert.deepEqual(r.map(e => [e.art, e.belegArt, e.belegDatum]), [['geliefert', 'lieferschein', '2026-11-03']]);
});

test('Beleg: Termin-Eintrag wird ebenfalls zu geliefert', () => {
  const statusAlle = { 'o1::o1-p0': { orderId: 'o1', lineItemId: 'o1-p0', status: 'bestellt', bestelltAm: BESTELLT, beschaffung: { liefertermin: '2026-11-20' } } };
  const r = nachlaufEintraege({ bestellzeilen: [zeileFuer('o1', '#1234', ['lief-a'])], statusAlle, belegZeilen: [beleg('o1', 'lief-a', { lieferschein: { id: 'b4', art: 'lieferschein', datum: '2026-11-19' } })], jetzt: JETZT });
  assert.deepEqual(r.map(e => e.art), ['geliefert']);
  const ohne = nachlaufEintraege({ bestellzeilen: [zeileFuer('o1', '#1234', ['lief-a'])], statusAlle, belegZeilen: [], jetzt: JETZT });
  assert.deepEqual(ohne.map(e => e.art), ['termin']);
});

test('Beleg vor dem Bestelldatum, ein Avis, eine AB oder eine fremde Bestellung aendern nichts: bleibt Verzug', () => {
  const alt = beleg('o1', 'lief-a', { rechnung: { id: 'b5', art: 'rechnung', datum: '2026-11-02' } });
  const avis = beleg('o1', 'lief-a', { lieferschein: { id: 'b6', art: 'avis', datum: '2026-11-10' } });
  const ab = beleg('o1', 'lief-a', { ab: { id: 'b7', art: 'ab', datum: '2026-11-10' } });
  const fremd = beleg('o2', 'lief-a', { rechnung: { id: 'b8', art: 'rechnung', datum: '2026-11-13' } });
  const anderer = beleg('o1', 'lief-b', { rechnung: { id: 'b9', art: 'rechnung', datum: '2026-11-13' } });
  for (const z of [alt, avis, ab, fremd, anderer]) assert.deepEqual(ableiten([z]).map(e => e.art), ['verzug'], JSON.stringify(z));
});

test('Beleg: zwei Lieferanten, nur einer hat geliefert -> bleibt Verzug (nichts verschwindet fuer den anderen)', () => {
  const nurA = beleg('o1', 'lief-a', { rechnung: { id: 'b10', art: 'rechnung', datum: '2026-11-13' } });
  assert.deepEqual(ableiten([nurA], ['lief-a', 'lief-b']).map(e => e.art), ['verzug']);
  const beide = [nurA, beleg('o1', 'lief-b', { lieferschein: { id: 'b11', art: 'lieferschein', datum: '2026-11-15' } })];
  assert.deepEqual(ableiten(beide, ['lief-a', 'lief-b']).map(e => [e.art, e.belegDatum]), [['geliefert', '2026-11-15']]);
});

test('Beleg: eine mitbestellte Eigenleistung (Kettelservice) verhindert "geliefert" nicht und braucht keinen Beleg', () => {
  const z = zeileFuer('o1', '#1234', ['lief-a', null]);
  z.auftrag.positionen[1] = { ...z.auftrag.positionen[1], eigenleistung: true, titel: 'Kettelservice' };
  const gelieferts = [beleg('o1', 'lief-a', { lieferschein: { id: 'b12', art: 'lieferschein', datum: '2026-11-11' } })];
  const lauf = (zeilen, belege) => nachlaufEintraege({ bestellzeilen: [zeilen], statusAlle: statusFuer('o1', 2), belegZeilen: belege, jetzt: JETZT }).map(e => e.art);
  assert.deepEqual(lauf(z, gelieferts), ['geliefert']);
  assert.deepEqual(lauf(z, []), ['verzug']);
});

test('Belege nicht geladen (null): alles wie bisher, nie "geliefert"', () => {
  assert.deepEqual(ableiten(null).map(e => e.art), ['verzug']);
});

test('Lesen: geliefert braucht gueltige Belegart und Belegdatum; fremde Felder fallen weg', () => {
  const privat = tmp();
  schreibeNachlauf(privat, [
    eintrag('geliefert', '1234', { belegArt: 'rechnung', belegDatum: '2026-11-13', link: 'https://boese.example', kunde: 'Erika Mustermann', betrag: 99 }),
    eintrag('geliefert', '1235', { belegArt: 'ab', belegDatum: '2026-11-13' }),
    eintrag('geliefert', '1236', { belegArt: 'lieferschein' }),
    eintrag('geliefert', '1237'),
    eintrag('verzug', '1238', { belegArt: 'rechnung', belegDatum: '2026-11-13' }),
  ], { jetzt: JETZT, belege: true });
  const r = liesNachlauf(privat);
  assert.deepEqual(r.eintraege.map(e => e.nr), ['1234', '1238']);
  assert.deepEqual(Object.keys(r.eintraege[0]).sort(), ['art', 'belegArt', 'belegDatum', 'link', 'nr', 'seit', 'stufe']);
  assert.equal(r.eintraege[0].link, '#/einkauf?abq=%231234');
  assert.deepEqual(Object.keys(r.eintraege[1]).sort(), ['art', 'link', 'nr', 'seit', 'stufe'], 'Belegfelder nur bei geliefert');
});

test('Freigabe-Liste: Karte "geliefert" mit Zusatz, Klartext, Link zum Auftrag; nicht abhakbar', () => {
  const privat = tmp();
  schreibeNachlauf(privat, [eintrag('geliefert', '1234', { belegArt: 'rechnung', belegDatum: '2026-11-13', seit: '2026-11-13T00:00:00.000Z', stufe: 'gelb' })], { jetzt: JETZT, belege: true });
  const k = offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER }).offen[0];
  assert.equal(k.art, 'Lieferant hat geliefert – Bestellung abschließen');
  assert.equal(k.zusatz, '#1234 · Rechnung vom 13.11.');
  assert.equal(k.link, '#/einkauf?abq=%231234');
  assert.equal(k.abhakbar, false);
  assert.match(k.klartext, /laut Rechnung vom 13\.11\. geliefert/);
  assert.throws(() => hakeAb(privat, { nummer: k.nummer, status: 'erledigt', jetzt: JETZT }), FreigabeFehler);
});

test('Klartext: je Art ein fester Satz mit Datum aus seit, ohne interne Begriffe', () => {
  const seit = '2026-11-03T08:00:00.000Z';
  assert.match(klartextFuer('nachlauf', 'verzug', { seit }), /^Ware am 03\.11\. beim Lieferanten bestellt, seitdem kein Lieferschein und keine Rechnung\. Beim Lieferanten nachfragen\.$/);
  assert.match(klartextFuer('nachlauf', 'termin', { seit }), /Liefertermin ist vorbei/);
  assert.match(klartextFuer('nachlauf', 'ab-fehlt', { seit }), /am 03\.11\. .*keine Auftragsbestätigung/);
  assert.match(klartextFuer('nachlauf', 'ab-abweichung'), /weicht .* ab/);
  assert.ok(klartextFuer('entwurf', null, { seit }) && klartextFuer('ausschreibung') && klartextFuer('einkauf') && klartextFuer('nachtrag', 'aenderung') && klartextFuer('nachtrag', 'portal'));
  assert.doesNotMatch(klartextFuer('nachlauf', 'verzug', { seit: null }), /undefined|null/);
  // Jede Karte der Liste traegt einen Klartext.
  const privat = tmp();
  schreibeNachlauf(privat, ['verzug', 'termin', 'ab-fehlt', 'ohne-mail', 'ab-abweichung'].map((a, i) => eintrag(a, String(2000 + i))), { jetzt: JETZT, belege: true });
  for (const v of offeneFreigaben(privat, JETZT, { quellen: QUELLEN_MITARBEITER }).offen) assert.ok(v.klartext && !/verzug|ab-fehlt|ohne-mail|nachlauf/i.test(v.klartext), v.art);
});
