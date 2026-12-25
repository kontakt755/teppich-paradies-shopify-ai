// Lieferantenbelege aus dem Postfach (Inhaber 2026-10-19): erkennen, zuordnen, abgleichen,
// Ablage mit Sperre, API und Rollen. Nur synthetische Daten: Pseudonym-Lieferanten A/B,
// erfundene Kunden, Domains unter .example.
import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  klassifiziere, referenzen, pdfNummern, aktuellerTeil, domainVon, lieferantZurDomain, kandidatenAus, ordneZu,
  zuordnungMitEntscheidung, abgleich, belegMarke, belegFilter, dienstleisterRegeln, dienstleisterRegel, lieferantZumBeleg,
  angebotsNummern, belegAgNummern,
} from '../lib/lieferbelege.mjs';
import { lieferbelegePfad, leseBelege, uebernehmen, entscheide, bekannt, LieferbelegFehler, preiseSetzen, pdfAngabenSetzen } from '../../../operations/lib/lieferbelege.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';

const JETZT = new Date('2026-10-16T10:00:00Z');

// --- Erkennen -------------------------------------------------------------------------------

test('klassifiziere: AB, Lieferschein, Avis, Storno, Rechnung, Beleg und was kein Beleg ist', () => {
  const k = (betreff, extra = {}) => klassifiziere({ von: 'Innendienst <innendienst@lieferant-a.example>', betreff, text: '', ...extra }).art;
  assert.equal(k('Auftragsbestätigung 4711 Kommission Beispiel'), 'ab');
  assert.equal(k('Auftr.-Best. KD050/0217 BEISPIEL'), 'ab');
  assert.equal(k('Orderbevestiging 123456'), 'ab');
  assert.equal(k('Lieferschein 80001234'), 'lieferschein');
  assert.equal(k('Ihre Sendung ist unterwegs'), 'lieferschein');
  assert.equal(k('Liefertermin für Ihren Auftrag 4711'), 'avis');
  assert.equal(k('Rechnung 2026-0815'), 'rechnung');
  assert.equal(k('Auftragsbestätigung 4711', { text: 'Leider ist die Farbe 12 nicht mehr lieferbar.' }), 'storno', 'Storno im Text geht vor AB');
  assert.equal(k('Ihre Bestellung', { anhaenge: ['Stornierung_4711.pdf'] }), 'storno');
  assert.equal(k('Dokument', { anhaenge: ['scan_001.pdf'] }), 'beleg');
  assert.equal(k('Automatische Antwort: Auftragsbestätigung'), 'ignorieren');
  assert.equal(k('Angebot 2026-77'), 'ignorieren');
  assert.equal(k('Newsletter Herbst'), 'ignorieren');
  assert.equal(klassifiziere({ von: 'kontakt@teppich-paradies.net', betreff: 'Auftragsbestätigung' }).art, 'ignorieren', 'eigene Mail');
});

test('aktuellerTeil: zitierter Verlauf zaehlt nicht (alter Auftrag, alte Nummer)', () => {
  const text = 'Anbei die AB.\n\nAm 01.10.2026 um 10:00 schrieb Einkauf:\n> Bestellung #1001 Kommission Altkunde';
  assert.equal(aktuellerTeil(text).trim(), 'Anbei die AB.');
  const r = referenzen({ betreff: 'Auftragsbestätigung 4711', text });
  assert.deepEqual(r.textNummern, []);
});

test('referenzen: Bestellnummern nach Fundort, Belegnummer, Kommission ohne unseren Firmennamen', () => {
  const r = referenzen({ betreff: 'Auftragsbestätigung 4711 Kommission Erika Beispiel #9001 Teppich Paradies Oran', text: 'Siehe auch #9002.' });
  assert.deepEqual(r.betreffNummern, ['#9001']);
  assert.deepEqual(r.textNummern, ['#9002']);
  assert.equal(r.belegnummer, '4711');
  assert.equal(r.kommission, 'Erika Beispiel');
  assert.deepEqual(r.woerter, ['erika', 'beispiel']);
  const a = referenzen({ betreff: 'Auftr.-Best. KD050/0217 MUSTERMANN' });
  assert.equal(a.belegnummer, 'KD050/0217');
  assert.equal(a.kommission, 'MUSTERMANN');
});

// Angebotsnummer aus Lexware (Laden-Auftrag) in Lieferbelegen - nur die belegten Schreibweisen "AG123" und "AG 123".
test('angebotsNummern: AG mit 3-4 Ziffern; Firmen-AG, Lieferantennummern, Betraege und Postleitzahlen zaehlen nicht', () => {
  assert.deepEqual(angebotsNummern('Auftragsbestaetigung XY1234567 AG 912 - LT. 05.05.2026'), ['AG912']);
  assert.deepEqual(angebotsNummern('Auftr.-Best. ZZ090/0901 AG917'), ['AG917']);
  assert.deepEqual(angebotsNummern('Referenz: AG000 Beispiel'), ['AG000'], 'fuehrende Null bleibt wie in Lexware');
  assert.deepEqual(angebotsNummern('Kommission AG918, AG 918 und AG1205'), ['AG918', 'AG1205']);
  assert.deepEqual(angebotsNummern('Beispiel Stahl AG, Lieferung'), [], 'AG im Firmennamen');
  assert.deepEqual(angebotsNummern('Muster AG 16515 Oranienburg'), [], 'Postleitzahl nach Firmen-AG (5 Ziffern)');
  assert.deepEqual(angebotsNummern('Muster AG 1.234,50 EUR'), [], 'Betrag');
  assert.deepEqual(angebotsNummern('MAG123 AG12 TAG 412 ag412'), [], 'kein Wortanfang, zu kurz, klein geschrieben');
  assert.deepEqual(angebotsNummern(''), []);
  // Freier Text und PDF: nur in der Zeile einer Kommission/Referenz oder direkt darunter.
  const pdf = 'Beispiel Holding AG 8001 Zuerich\nPosition 1\nIhre Kommission / Bauvorhaben:\nAG902 Beispiel\nMenge 2';
  assert.deepEqual(angebotsNummern(pdf, { nurMitMarker: true }), ['AG902']);
  assert.deepEqual(angebotsNummern('Vorgang: ZZ090 0902 Ihre AuftragsNr: AG916', { nurMitMarker: true }), ['AG916']);
  assert.deepEqual(angebotsNummern('Gruesse aus der AG 123', { nurMitMarker: true }), []);
});

test('referenzen: agNummern aus Betreff und Kommission im Mailtext, nie aus Anhangsnamen (dort oft abgeschnitten)', () => {
  assert.deepEqual(referenzen({ betreff: 'Ihre Auftragsbestaetigung XY9000001 AG 913' }).agNummern, ['AG913']);
  assert.deepEqual(referenzen({ betreff: 'Auftragsbestaetigung 4711', text: 'Ihre Kommission / Bauvorhaben: AG000 Beispiel\nDanke.' }).agNummern, ['AG000']);
  assert.deepEqual(referenzen({ betreff: 'Lieferschein ZZ090_903, Betreff: AG915 vom 07.Mai.2026', anhaenge: ['Auftr.-Best. ZZ090_0903 AG91.pdf'] }).agNummern, ['AG915']);
  assert.deepEqual(referenzen({ betreff: 'Auftragsbestaetigung 4711 Kommission Erika Beispiel #9001' }).agNummern, [], 'Shop-Bestellung ohne AG');
  assert.deepEqual(referenzen({ betreff: 'Rechnung 4711', text: 'Mit freundlichen Gruessen\nBeispiel Stahl AG 4000 Basel' }).agNummern, [], 'Firmenzeile ohne Kommission');
});

test('belegAgNummern: gespeichertes Feld, sonst aus Betreff und Kommission alter Belege nachgelesen', () => {
  assert.deepEqual(belegAgNummern({ refs: { agNummern: ['AG101'] }, betreff: 'AB AG 202' }), ['AG101', 'AG202']);
  assert.deepEqual(belegAgNummern({ betreff: 'Ihre Auftragsbestaetigung XY1 AG 914 - LT 06.05.2026', refs: { kommission: 'AG 914 - LT 06.05.2026' } }), ['AG914']);
  assert.deepEqual(belegAgNummern({ betreff: 'Rechnung 4711', refs: { kommission: 'Erika Beispiel' } }), []);
  assert.deepEqual(belegAgNummern(null), []);
});

test('lieferantZurDomain: Stammdaten-Adressen, postfachDomains, Unterdomain, nie Freemail', () => {
  const stammdaten = { lieferanten: {
    A: { ware: { mail: 'bestellung@lieferant-a.example' }, muster: {} },
    B: { postfachDomains: ['lieferant-b.example'], ware: { mail: 'b@gmail.com' }, muster: {} },
  } };
  assert.equal(lieferantZurDomain('lieferant-a.example', { stammdaten }), 'A');
  assert.equal(lieferantZurDomain('mail.lieferant-b.example', { stammdaten }), 'B');
  assert.equal(lieferantZurDomain('gmail.com', { stammdaten }), null);
  assert.equal(lieferantZurDomain('andere.example', { stammdaten }), null);
  assert.equal(lieferantZurDomain('andere.example', { stammdaten, absender: { 'andere.example': { art: 'lieferant', lieferant: 'B' } } }), 'B');
  assert.equal(domainVon('Innendienst <AB@Lieferant-A.example>'), 'lieferant-a.example');
});

// --- Zuordnen -------------------------------------------------------------------------------

const zeile = (nr, kunde, lieferanten, { datum = '2026-10-10T10:00:00Z', fulfillment = 'UNFULFILLED', test: istTest = false } = {}) => ({
  orderId: `gid://shopify/Order/${nr}`, orderName: `#${nr}`, kundenname: kunde, datum, fulfillmentstatus: fulfillment, testbestellung: istTest, storniert: false,
  auftrag: { positionen: lieferanten.map((l, i) => ({ lineItemId: `gid://shopify/LineItem/${nr}${i}`, lieferant: l, istMuster: false, titel: `Ware ${l}` })) },
});
const KANDIDATEN = kandidatenAus([
  zeile(9001, 'Erika Beispiel', ['A']),
  zeile(9002, 'Max Mustermann', ['A', 'B']),
  zeile(9003, 'Lena Schwarz', ['B']),
  zeile(9004, 'Tom Schwarz', ['B']),
  zeile(9005, 'Testkunde', ['A'], { test: true }),
  zeile(8001, 'Erika Beispiel', ['A'], { datum: '2026-04-01T10:00:00Z' }),
]);
const beleg = (betreff, { lieferant = 'A', text = '', datum = '2026-10-14T08:00:00Z' } = {}) => ({
  id: `m-${betreff.length}`, datum, lieferant, domain: lieferant ? `lieferant-${lieferant.toLowerCase()}.example` : 'fremd.example', art: 'ab',
  refs: referenzen({ betreff, text }),
});

test('kandidatenAus: ohne Testbestellungen, Lieferanten je Bestellung', () => {
  assert.equal(KANDIDATEN.some(k => k.orderName === '#9005'), false);
  assert.deepEqual(KANDIDATEN.find(k => k.orderName === '#9002').lieferanten, ['A', 'B']);
});

test('ordneZu: sicher nur mit Nummer im Betreff UND passendem Lieferanten', () => {
  assert.equal(ordneZu(beleg('Auftragsbestätigung 4711 #9001'), KANDIDATEN).stufe, 'sicher');
  const zwei = ordneZu(beleg('AB 4711 #9001 #9002'), KANDIDATEN);
  assert.equal(zwei.stufe, 'sicher');
  assert.equal(zwei.orderIds.length, 2);
  const falscherLieferant = ordneZu(beleg('AB 4711 #9003'), KANDIDATEN);
  assert.equal(falscherLieferant.stufe, 'vorschlag', 'Lieferant A, Bestellung hat nur B');
  assert.match(falscherLieferant.grund, /passt nicht/);
  assert.equal(ordneZu(beleg('AB 4711 #9001', { lieferant: null }), KANDIDATEN).stufe, 'vorschlag', 'unbekannter Absender');
  assert.equal(ordneZu(beleg('AB 4711', { text: 'zu Ihrer Bestellung #9001' }), KANDIDATEN).stufe, 'vorschlag', 'Nummer nur im Text');
});

test('ordneZu: gekuerzter Anhangsname (#900 statt #9001) macht die Nummer im Betreff nicht unsicher', () => {
  // Lieferant A kuerzt den Dateinamen ("… #129.pdf" zur AB "#1292", Fall 09.12.2026).
  const b = { ...beleg('AB KD050/0001 #9001'), refs: { ...referenzen({ betreff: 'AB KD050/0001 #9001' }), anhangNummern: ['#900'] } };
  const z = ordneZu(b, KANDIDATEN);
  assert.equal(z.stufe, 'sicher');
  assert.deepEqual(z.orderIds, ['gid://shopify/Order/9001']);
  // Eine echte zweite Nummer im Anhang (kein Anfang einer anderen) bleibt ein Widerspruch.
  const fremd = { ...beleg('AB KD050/0001 #9001'), refs: { ...referenzen({ betreff: 'AB KD050/0001 #9001' }), anhangNummern: ['#9003'] } };
  assert.equal(ordneZu(fremd, KANDIDATEN).stufe, 'vorschlag');
});

test('ordneZu: Name nur als Vorschlag, mehrdeutige Nachnamen nur mit Vorname, Zeitfenster', () => {
  const name = ordneZu(beleg('Auftragsbestätigung 4711 Kommission Beispiel'), KANDIDATEN);
  assert.equal(name.stufe, 'vorschlag');
  assert.deepEqual(name.orderIds, ['gid://shopify/Order/9001'], 'die Bestellung aus April liegt ausserhalb der 120 Tage');
  assert.equal(ordneZu(beleg('AB 4711 Kommission Schwarz', { lieferant: 'B' }), KANDIDATEN).stufe, 'keine', '"Schwarz" ist auch eine Farbe');
  assert.deepEqual(ordneZu(beleg('AB 4711 Kommission Lena Schwarz', { lieferant: 'B' }), KANDIDATEN).orderIds, ['gid://shopify/Order/9003']);
  assert.equal(ordneZu(beleg('AB 4711 #9001', { datum: '2026-10-01T08:00:00Z' }), KANDIDATEN).stufe, 'keine', 'Beleg vor der Bestellung');
  assert.equal(ordneZu(beleg('AB 4711 #9001'), KANDIDATEN, { abgelehnt: ['gid://shopify/Order/9001'] }).stufe, 'keine', '"Passt nicht" bleibt');
});

test('zuordnungMitEntscheidung: Mensch geht vor, Absender "kein Shop" nur ohne Nummer im Betreff', () => {
  const b = beleg('Auftragsbestätigung 4711 Kommission Beispiel');
  assert.equal(zuordnungMitEntscheidung({ ...b, entscheidung: { art: 'zugeordnet', orderIds: ['x'], von: 'Mona' } }, KANDIDATEN).stufe, 'bestaetigt');
  assert.equal(zuordnungMitEntscheidung({ ...b, entscheidung: { art: 'kein_shop', von: 'Mona' } }, KANDIDATEN).stufe, 'kein_shop');
  const absender = { 'lieferant-a.example': { art: 'kein_shop' } };
  assert.equal(zuordnungMitEntscheidung(b, KANDIDATEN, { absender }).stufe, 'kein_shop');
  assert.equal(zuordnungMitEntscheidung(beleg('AB 4711 #9001'), KANDIDATEN, { absender }).stufe, 'sicher');
});

// --- Abgleich -------------------------------------------------------------------------------

test('abgleich: Eigenleistung ohne Lieferant (Kettelservice) gibt keine Zeile "Lieferant nicht zugeordnet"', () => {
  const status = (nr, i) => [`gid://shopify/Order/${nr}::gid://shopify/LineItem/${nr}${i}`, { status: 'bestellt', bestelltAm: '2026-10-11T09:00:00Z' }];
  const roh = (nr, positionen) => ({ ...zeile(nr, 'Erika Beispiel', []), auftrag: { positionen: positionen.map(([lieferant, eigenleistung], i) => ({ lineItemId: `gid://shopify/LineItem/${nr}${i}`, lieferant, eigenleistung, istMuster: false, titel: eigenleistung ? 'Kettelservice' : `Ware ${lieferant}` })) } });
  const statusAlle = Object.fromEntries([status(9101, 0), status(9101, 1), status(9102, 0), status(9102, 1), status(9103, 0)]);
  const kandidaten = kandidatenAus([
    roh(9101, [['A', false], ['UNGEKLAERT', true]]),     // Ware von A plus Kettelservice
    roh(9102, [['A', false], ['UNGEKLAERT', false]]),    // echte Ware ohne Lieferant: Hinweis bleibt
    roh(9103, [['UNGEKLAERT', true]]),                   // nur Eigenleistung, aber mit Beleg
  ], statusAlle);
  assert.deepEqual(kandidaten[0].lieferanten, ['A', 'UNGEKLAERT'], 'die Position bleibt - Zuordnen rechnet unveraendert');
  const b = { id: 'ab9', art: 'ab', datum: '2026-10-12T08:00:00Z', lieferant: null, domain: 'kettler.example', refs: referenzen({ betreff: 'AB #9103' }), erledigt: null, zuordnung: { stufe: 'sicher', orderIds: ['gid://shopify/Order/9103'] } };
  const { zeilen } = abgleich({ belege: [b], kandidaten, jetzt: JETZT });
  const ids = zeilen.map(z => z.id).sort();
  assert.deepEqual(ids, ['gid://shopify/Order/9101|A', 'gid://shopify/Order/9102|A', 'gid://shopify/Order/9102|UNGEKLAERT', 'gid://shopify/Order/9103|UNGEKLAERT']);
  assert.equal(zeilen.find(z => z.id === 'gid://shopify/Order/9103|UNGEKLAERT').ab.id, 'ab9', 'haengt ein Beleg an der Eigenleistung, bleibt die Zeile');
});

test('abgleich: eine Rechnung des Lieferanten steht in der Zeile (Feld rechnung), neben Lieferschein und AB', () => {
  const nr = 9201;
  const statusAlle = { [`gid://shopify/Order/${nr}::gid://shopify/LineItem/${nr}0`]: { status: 'bestellt', bestelltAm: '2026-10-11T09:00:00Z' } };
  const kandidaten = kandidatenAus([{ ...zeile(nr, 'Erika Beispiel', []), auftrag: { positionen: [{ lineItemId: `gid://shopify/LineItem/${nr}0`, lieferant: 'A', istMuster: false, titel: 'Ware A' }] } }], statusAlle);
  const b = { id: 'r1', art: 'rechnung', datum: '2026-10-20T08:00:00Z', lieferant: 'A', domain: 'lieferant-a.example', refs: referenzen({ betreff: `Rechnung #${nr}` }), erledigt: null, zuordnung: { stufe: 'sicher', orderIds: [`gid://shopify/Order/${nr}`] } };
  const { zeilen } = abgleich({ belege: [b], kandidaten, jetzt: JETZT });
  assert.equal(zeilen.length, 1);
  assert.deepEqual([zeilen[0].rechnung?.id, zeilen[0].rechnung?.art], ['r1', 'rechnung']);
  assert.equal(zeilen[0].lieferschein, null, 'eine Rechnung ist kein Lieferschein');
});

test('belegFilter: Vorgabe ist "Passt nicht zusammen", ohne Abweichung alle; ausdruecklich Gewaehltes bleibt', () => {
  assert.equal(belegFilter(null, { abweichungen: 2 }), 'abweichung');
  assert.equal(belegFilter('', { abweichungen: 2 }), 'abweichung');
  assert.equal(belegFilter(null, { abweichungen: 0 }), 'alle', 'leere Arbeitsliste: Rueckfall auf Alle');
  assert.equal(belegFilter('alle', { abweichungen: 2 }), 'alle', '"Alle" ist einen Klick entfernt');
  assert.equal(belegFilter('beleg', { abweichungen: 2 }), 'beleg', 'Sprungziel aus den Lieferantenkarten (blf=beleg)');
  assert.equal(belegFilter('abweichung', { abweichungen: 0 }), 'abweichung', 'ausdruecklich gewaehlt: zeigt "Alles passt zusammen"');
  assert.equal(belegFilter('quatsch', { abweichungen: 1 }), 'abweichung');
});

test('abgleich: AB und Lieferschein je Auftrag und Lieferant, Storno rot, Lieferschein ohne Haken gelb', () => {
  const status = (nr, i, eintrag) => [`gid://shopify/Order/${nr}::gid://shopify/LineItem/${nr}${i}`, eintrag];
  const statusAlle = Object.fromEntries([
    status(9001, 0, { status: 'bestellt', bestelltAm: '2026-10-11T09:00:00Z' }),
    status(9002, 0, { status: 'bestellt', bestelltAm: '2026-10-11T09:00:00Z' }),
    status(9002, 1, { status: 'bestellt', bestelltAm: '2026-10-12T09:00:00Z' }),
    status(9003, 0, { status: 'raus' }),
  ]);
  const kandidaten = kandidatenAus([
    zeile(9001, 'Erika Beispiel', ['A']), zeile(9002, 'Max Mustermann', ['A', 'B'], { fulfillment: 'FULFILLED' }),
    zeile(9003, 'Lena Schwarz', ['B']), zeile(9004, 'Tom Schwarz', ['B']),
  ], statusAlle);
  const mit = (id, art, betreff, lieferant, datum) => {
    const b = { id, art, datum, lieferant, domain: `lieferant-${lieferant.toLowerCase()}.example`, refs: referenzen({ betreff }), erledigt: null };
    return { ...b, zuordnung: zuordnungMitEntscheidung(b, kandidaten) };
  };
  const belege = [
    mit('ab1', 'ab', 'AB 1 #9001', 'A', '2026-10-12T08:00:00Z'),
    mit('ls1', 'lieferschein', 'Lieferschein 2 #9001', 'A', '2026-10-15T08:00:00Z'),
    mit('st1', 'storno', 'Storno #9002', 'B', '2026-10-13T08:00:00Z'),
  ];
  const { zeilen, abweichungen } = abgleich({ belege, kandidaten, jetzt: JETZT });
  const z = id => zeilen.find(x => x.id === id);
  assert.equal(z('gid://shopify/Order/9001|A').ab.id, 'ab1');
  assert.equal(z('gid://shopify/Order/9001|A').lieferschein.id, 'ls1');
  assert.equal(z('gid://shopify/Order/9001|A').ab.auszug, undefined, 'nur Kennung, nicht der ganze Beleg');
  assert.deepEqual(z('gid://shopify/Order/9002|B').hinweise, ['storno', 'shopify_weiter']);
  assert.equal(z('gid://shopify/Order/9002|A').ab, null, 'AB fehlt ist nur Information');
  assert.deepEqual(z('gid://shopify/Order/9003|B').hinweise, ['shopify_offen'], 'bei uns raus, in Shopify nicht versendet');
  assert.equal(zeilen.some(x => x.orderId === 'gid://shopify/Order/9004'), false, 'nie bestellt, kein Beleg: keine Zeile');
  // Die AB zu 9001 ist da, an der Position aber nicht geprueft: zur Pruefung anbieten (Lieferantenstand 06.11.2026).
  assert.deepEqual(abweichungen.map(a => [a.art, a.ton]).sort(), [['ab_pruefen', 'warn'], ['lieferschein_offen', 'warn'], ['storno', 'crit']]);
  const abPruefen = abweichungen.find(a => a.art === 'ab_pruefen');
  assert.equal(abPruefen.belegId, 'ab1');
  assert.deepEqual(abPruefen.positionen.map(p => p.lineItemId), ['gid://shopify/LineItem/90010']);
  assert.equal(z('gid://shopify/Order/9002|A').abFehlt, true, 'bestellt ohne AB: in der Zelle "fehlt"');
  // Ist die AB an der Position geprueft, faellt die Pruefung weg - bestaetigt wird nie vom Beleg selbst.
  const geprueft = kandidaten.map(k => ({ ...k, positionen: k.positionen.map(p => (p.lineItemId === 'gid://shopify/LineItem/90010'
    ? { ...p, eintrag: { ...p.eintrag, beschaffung: { ab: { nummer: 'AB-1', pruefung: {} }, liefertermin: '2026-10-20' } } } : p)) }));
  const nachher = abgleich({ belege, kandidaten: geprueft, jetzt: JETZT });
  assert.equal(nachher.abweichungen.some(a => a.art === 'ab_pruefen'), false);
  assert.equal(nachher.zeilen.find(x => x.id === 'gid://shopify/Order/9001|A').abGeprueft, true);
  // Erledigt nimmt die Abweichung weg, der Beleg bleibt.
  belege[2].erledigt = { am: '2026-10-16', von: 'Mona' };
  assert.equal(abgleich({ belege, kandidaten, jetzt: JETZT }).abweichungen.some(a => a.art === 'storno'), false);
  assert.equal(belegMarke(belege[0]), 'AB 12.10.');
});

// --- Ablage ---------------------------------------------------------------------------------

const mail = (id, betreff, extra = {}) => ({ id, threadId: `t-${id}`, von: 'Innendienst <ab@lieferant-a.example>', datum: '2026-10-14T08:00:00Z', betreff, text: 'Anbei.', anhaenge: [], quelle: 'label', viewUrl: `https://mail.google.com/mail/u/0/#all/${id}`, ...extra });
const ordner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-belege-'));

test('uebernehmen: jede Mail einmal, Nicht-Belege gemerkt, Stichwortsuche nur von bekannten Lieferanten', () => {
  const dir = ordner();
  const e1 = uebernehmen([
    mail('m1', 'Auftragsbestätigung 4711 #9001'),
    mail('m2', 'Newsletter'),
    mail('m3', 'Stornierung meiner Bestellung', { von: 'kunde@gmail.com', quelle: 'stichwort' }),
    mail('m4', 'Leider nicht lieferbar', { von: 'innendienst@lieferant-a.example', quelle: 'stichwort' }),
    mail('m5', 'Lieferschein 1', { viewUrl: 'https://boese.example/x' }),
  ], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'], lauf: { bereiche: ['label', 'stichwort'] } });
  assert.deepEqual(e1.neu.map(n => [n.mailId, n.art]), [['m1', 'ab'], ['m4', 'storno'], ['m5', 'lieferschein']]);
  assert.deepEqual(e1.uebersprungen.map(u => u.mailId), ['m2', 'm3']);
  const d = leseBelege(lieferbelegePfad(dir));
  assert.equal(d.belege.m5.viewUrl, null, 'nur Links ins Postfach');
  assert.equal(d.belege.m1.refs.betreffNummern[0], '#9001');
  assert.equal(d.laeufe.length, 1);
  const e2 = uebernehmen([mail('m1', 'Auftragsbestätigung 4711 #9001'), mail('m2', 'Newsletter')], { privatDir: dir, jetzt: JETZT });
  assert.equal(e2.neu.length + e2.uebersprungen.length, 0, 'schon bekannt');
  const b = bekannt({ privatDir: dir, domains: ['lieferant-b.example'] });
  assert.deepEqual(b.mailIds, ['m1', 'm2', 'm4', 'm5'], 'm3 (unbekannter Absender) bietet der Lauf erneut an');
  assert.deepEqual(b.domains, ['lieferant-a.example', 'lieferant-b.example']);
  assert.equal(b.letzterLauf, JETZT.toISOString());
  assert.equal((fs.statSync(lieferbelegePfad(dir)).mode & 0o777).toString(8), '600');
});

test('Ablage: beschaedigte Datei ist ein Fehler (nie still leer), alte Sperre wird geraeumt', () => {
  const dir = ordner();
  const datei = lieferbelegePfad(dir);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, '{ kaputt');
  assert.throws(() => leseBelege(datei), LieferbelegFehler);
  assert.throws(() => uebernehmen([mail('m1', 'AB 1')], { privatDir: dir }), LieferbelegFehler);
  assert.equal(fs.readFileSync(datei, 'utf8'), '{ kaputt', 'nicht ueberschrieben');
  fs.rmSync(datei);
  fs.writeFileSync(`${datei}.lock`, '');
  const alt = new Date(Date.now() - 60_000);
  fs.utimesSync(`${datei}.lock`, alt, alt);
  assert.equal(uebernehmen([mail('m1', 'Auftragsbestätigung 1')], { privatDir: dir }).neu.length, 1);
  assert.equal(fs.existsSync(`${datei}.lock`), false);
});

test('entscheide: zuordnen nur auf bekannte Bestellungen, Passt nicht sammelt, Absender kein Shop', () => {
  const dir = ordner();
  const datei = lieferbelegePfad(dir);
  uebernehmen([mail('m1', 'Auftragsbestätigung 4711 Kommission Beispiel')], { privatDir: dir, jetzt: JETZT });
  const opt = { person: 'Mona', jetzt: JETZT, gueltigeOrderIds: new Set(['gid://shopify/Order/9001']) };
  assert.throws(() => entscheide(datei, { aktion: 'zuordnen', mailId: 'm1', orderIds: ['gid://shopify/Order/1'] }, opt), /nicht gefunden/);
  assert.throws(() => entscheide(datei, { aktion: 'loeschen', mailId: 'm1' }, opt), /Unbekannte Aktion/);
  assert.throws(() => entscheide(datei, { aktion: 'erledigt', mailId: 'm1' }, { jetzt: JETZT }), /Person/);
  entscheide(datei, { aktion: 'ablehnen', mailId: 'm1', orderIds: ['a'] }, opt);
  entscheide(datei, { aktion: 'ablehnen', mailId: 'm1', orderIds: ['b'] }, opt);
  assert.deepEqual(leseBelege(datei).belege.m1.entscheidung.orderIds, ['a', 'b']);
  const z = entscheide(datei, { aktion: 'zuordnen', mailId: 'm1', orderIds: ['gid://shopify/Order/9001'] }, opt);
  assert.equal(z.beleg.entscheidung.von, 'Mona');
  entscheide(datei, { aktion: 'erledigt', mailId: 'm1', notiz: 'geprüft' }, opt);
  assert.equal(leseBelege(datei).belege.m1.erledigt.notiz, 'geprüft');
  entscheide(datei, { aktion: 'absender_kein_shop', domain: 'Lager.Example' }, opt);
  assert.equal(leseBelege(datei).absender['lager.example'].art, 'kein_shop');
  assert.throws(() => entscheide(datei, { aktion: 'absender_kein_shop', domain: 'kein domain' }, opt), /Domain/);
  entscheide(datei, { aktion: 'absender_zuruecksetzen', domain: 'lager.example' }, opt);
  assert.deepEqual(leseBelege(datei).absender, {});
});

// --- API und Server -------------------------------------------------------------------------

const mf = (namespace, key, value) => ({ namespace, key, value });
const position = (id, lieferant) => ({
  id: `gid://shopify/LineItem/${id}`, sku: `TEST-${lieferant}-${id}`, title: `Testware ${lieferant}`, variantTitle: 'Natur', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1,
  customAttributes: [], originalUnitPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } },
  variant: { id: `gid://shopify/ProductVariant/${id}`, sku: `TEST-${lieferant}-${id}`, title: 'Natur', metafields: { nodes: [mf('einkauf', 'lieferant', lieferant)] }, lieferant: { nodes: [] },
    product: { id: `gid://shopify/Product/${id}`, handle: `testware-${id}`, title: `Testware ${lieferant}`, metafields: { nodes: [] }, grosshandel: { nodes: [] } } },
});
const bestellung = (nr, kunde, positionen) => ({
  id: `gid://shopify/Order/${nr}`, name: `#${nr}`, createdAt: '2026-10-10T10:00:00Z', cancelledAt: null, test: false,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  customer: { id: `gid://shopify/Customer/${nr}`, displayName: kunde, email: `kunde${nr}@example.invalid` },
  totalPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } }, fulfillments: [], lineItems: { nodes: positionen },
});

function privat() {
  const dir = ordner();
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: [
    bestellung(9001, 'Erika Beispiel', [position(1, 'A')]),
    bestellung(9002, 'Max Mustermann', [position(2, 'B')]),
  ] }));
  fs.mkdirSync(path.join(dir, 'lieferanten'), { recursive: true });
  fs.copyFileSync(new URL('../../../operations/lib/lieferanten.beispiel.json', import.meta.url), path.join(dir, 'lieferanten', 'stammdaten.json'));
  uebernehmen([
    mail('m1', 'Auftragsbestätigung 4711 #9001'),
    mail('m2', 'Auftragsbestätigung 4712 Kommission Mustermann', { von: 'ab@unbekannt.example' }),
    mail('m3', 'Lieferschein 99 #9001', { datum: '2026-10-15T08:00:00Z' }),
  ], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] });
  return dir;
}
const apiFuer = dir => createApi({ gh: async () => '', root: dir, privatDirPath: dir, env: {}, now: () => JETZT });

test('einkaufBelege: Lieferant aus der Absenderdomain, sicher/Vorschlag, Abgleich, Auswahl', () => {
  const dir = privat();
  const r = apiFuer(dir).einkaufBelege();
  assert.equal(r.verfuegbar, true);
  const b = id => r.belege.find(x => x.id === id);
  assert.equal(b('m1').lieferant, 'A');
  assert.equal(b('m1').zuordnung.stufe, 'sicher');
  assert.equal(b('m2').lieferant, null);
  assert.equal(b('m2').zuordnung.stufe, 'vorschlag', 'nur der Name - Mensch bestaetigt');
  assert.equal(r.belege[0].id, 'm3', 'neueste zuerst');
  const zeile = r.zeilen.find(z => z.orderId === 'gid://shopify/Order/9001');
  assert.equal(zeile.ab.id, 'm1');
  assert.equal(zeile.lieferschein.id, 'm3');
  assert.equal(r.auftraege['gid://shopify/Order/9001'].orderName, '#9001');
  assert.ok(r.auftraege['gid://shopify/Order/9002'], 'auch der Vorschlag nennt seine Bestellung');
  assert.deepEqual(r.auswahl.map(a => a.orderName).sort(), ['#9001', '#9002']);
  assert.equal(r.lieferanten.A, 'Lieferant A');
  assert.equal(r.letzterLauf.neu, 3);
});

test('einkaufBelege: alte Domain aus einem Anzeigenamen wird beim Lesen aus der echten Adresse abgeleitet', () => {
  const dir = privat();
  const file = lieferbelegePfad(dir);
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  d.belege.m1.von = '"shared@lieferant-a.example" <bestellung.a@gmail.com>';
  d.belege.m1.domain = 'lieferant-a.example';
  fs.writeFileSync(file, JSON.stringify(d));
  const vorher = fs.readFileSync(file, 'utf8');
  const b = apiFuer(dir).einkaufBelege().belege.find(x => x.id === 'm1');
  assert.equal(b.domain, 'gmail.com');
  assert.equal(b.lieferant, null);
  assert.equal(b.zuordnung.stufe, 'vorschlag');
  assert.equal(fs.readFileSync(file, 'utf8'), vorher, 'keine Migration oder Schreibaktion');
});

test('einkaufBelegSetzen: Vorschlag annehmen, unbekannte Bestellung 400, beschaedigte Ablage meldet sich', () => {
  const dir = privat();
  const api = apiFuer(dir);
  const ich = { name: 'Mona Mitarbeiter', rolle: 'mitarbeiter' };
  const r = api.einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm2', orderIds: ['gid://shopify/Order/9002'] }, ich);
  assert.equal(r.belege.find(x => x.id === 'm2').zuordnung.stufe, 'bestaetigt');
  assert.ok(r.zeilen.some(z => z.orderId === 'gid://shopify/Order/9002'), 'jetzt im Abgleich');
  assert.throws(() => api.einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm2', orderIds: ['gid://shopify/Order/1'] }, ich), e => e.status === 400);
  fs.writeFileSync(lieferbelegePfad(dir), '{ kaputt');
  const kaputt = api.einkaufBelege();
  assert.equal(kaputt.verfuegbar, false);
  assert.match(kaputt.hinweis, /beschädigt/);
});

test('einkaufBelege: fehlender oder beschaedigter Bestellexport ist keine leere Arbeitsliste', () => {
  const dir = privat();
  const datei = path.join(dir, 'bestelluebersicht', 'orders.json');
  const ablage = lieferbelegePfad(dir);
  const vorher = fs.readFileSync(ablage, 'utf8');
  fs.rmSync(datei);
  const fehlt = apiFuer(dir).einkaufBelege();
  assert.equal(fehlt.verfuegbar, false);
  assert.equal(fehlt.fehler, true);
  assert.match(fehlt.hinweis, /Bestelldaten|orders\.json/);
  fs.writeFileSync(datei, '{');
  const kaputt = apiFuer(dir).einkaufBelege();
  assert.equal(kaputt.verfuegbar, false);
  assert.equal(kaputt.fehler, true);
  assert.ok(kaputt.hinweis);
  assert.equal(fs.readFileSync(ablage, 'utf8'), vorher, 'Belegablage bleibt unveraendert');
});

test('einkaufBelege: GraphQL-Export verlangt ein nodes-Array, echte leere Exporte bleiben verfuegbar', () => {
  const dir = privat();
  const datei = path.join(dir, 'bestelluebersicht', 'orders.json');
  for (const daten of [{ data: { orders: {} } }, { data: { orders: { nodes: null } } },
    { data: { orders: { nodes: {} } } }, { data: { orders: {} }, orders: [] }]) {
    fs.writeFileSync(datei, JSON.stringify(daten));
    const r = apiFuer(dir).einkaufBelege();
    assert.equal(r.verfuegbar, false, JSON.stringify(daten));
    assert.equal(r.fehler, true);
    assert.ok(r.hinweis);
  }
  for (const daten of [[], { orders: [] }, { orders: { nodes: [] } }, { data: { orders: { nodes: [] } } }]) {
    fs.writeFileSync(datei, JSON.stringify(daten));
    assert.equal(apiFuer(dir).einkaufBelege().verfuegbar, true, JSON.stringify(daten));
  }
});

async function mitServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}

test('Server: Rolle "lesen" darf lesen, aber nicht entscheiden (403); Mitarbeiter 200', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const dir = privat();
  let liste = benutzerAnlegen([], { name: 'Lena Lesend', kuerzel: 'lena', passwort: 'platzhalter-lesen-1', rolle: 'lesen' });
  liste = benutzerAnlegen(liste, { name: 'Mona Mitarbeiter', kuerzel: 'mona', passwort: 'platzhalter-mitarbeiter-1', rolle: 'mitarbeiter' });
  schreibeBenutzer(liste, path.join(dir, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = dir;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=lieferbelege');
  delete process.env.TP_DASHBOARD_PASSWORT;
  try {
    await mitServer(mod.requestHandler, async (base) => {
      const anmelden = async (name, passwort) => {
        const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort }) });
        assert.equal(r.status, 200);
        return r.headers.get('set-cookie').split(';')[0];
      };
      const post = (keks, rumpf) => fetch(`${base}/api/einkauf/belege`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: keks }, body: JSON.stringify(rumpf) });
      const lena = await anmelden('lena', 'platzhalter-lesen-1');
      const mona = await anmelden('mona', 'platzhalter-mitarbeiter-1');
      const gelesen = await fetch(`${base}/api/einkauf/belege`, { headers: { cookie: lena } });
      assert.equal(gelesen.status, 200);
      assert.equal((await gelesen.json()).belege.length, 3);
      assert.equal((await post(lena, { aktion: 'erledigt', mailId: 'm3' })).status, 403);
      const r = await post(mona, { aktion: 'erledigt', mailId: 'm3' });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).belege.find(b => b.id === 'm3').erledigt.von, 'Mona Mitarbeiter', 'Person aus der Sitzung');
      assert.equal((await post(mona, { aktion: 'erledigt', mailId: 'gibtsnicht' })).status, 400);
    });
  } finally {
    process.env.TP_PRIVAT_DIR = PRIVAT_DIR;
  }
});

test('belegArbeit/belegTodos: Storno rot, Lieferschein gelb, eine Sammelzeile fuer Vorschlaege; ohne Bestellung, Rechnungen und Altes zaehlen nicht', async () => {
  const { belegArbeit, belegTodos } = await import('../lib/lieferbelege.mjs');
  const b = (id, stufe, extra = {}) => ({ id, art: 'ab', datum: '2026-10-14T08:00:00Z', erledigt: null, zuordnung: { stufe, orderIds: [] }, ...extra });
  const d = {
    verfuegbar: true, lieferanten: { A: 'Lieferant A' },
    belege: [b('v1', 'vorschlag'), b('o1', 'keine'), b('o2', 'keine', { art: 'rechnung' }), b('o3', 'keine', { datum: '2026-08-01T08:00:00Z' }), b('o4', 'keine', { erledigt: { von: 'Mona' } }), b('s1', 'sicher')],
    abweichungen: [
      { id: 'storno:s1:x', art: 'storno', ton: 'crit', orderName: '#9002', kundenname: 'Max Mustermann', lieferant: 'A', datum: '2026-10-13T08:00:00Z' },
      { id: 'lieferschein:l1:y', art: 'lieferschein_offen', ton: 'warn', orderName: '#9001', kundenname: null, lieferant: 'A', datum: '2026-10-15T08:00:00Z' },
    ],
  };
  const a = belegArbeit(d, { jetzt: JETZT });
  assert.deepEqual([a.vorschlaege.length, a.ohne.length, a.summe], [1, 1, 3], 'ohne Bestellung zaehlt nicht als Pruefarbeit');
  const t = belegTodos(d, { jetzt: JETZT });
  assert.deepEqual(t.map(x => [x.art, x.ton]), [['beleg_storno', 'crit'], ['beleg_lieferschein', 'warn'], ['belege_zuordnen', '']]);
  assert.equal(t[0].titel, 'Storno vom Lieferanten prüfen: #9002 Max Mustermann');
  assert.match(t[1].kontext, /Lieferant A · LS 15\.10\./);
  assert.equal(t[2].titel, 'Lieferantenbeleg zuordnen');
  assert.ok(t.every(x => x.knopf.href === '#/einkauf?tab=belege' && x.bereich === 'laden'));
  assert.deepEqual(belegTodos({ verfuegbar: false }), []);
});

test('ordneZu: notierte Lieferanten-Bestellnummer - ganz sicher, nur der letzte Teil Vorschlag', () => {
  const mitNotiz = notiz => kandidatenAus([zeile(9001, 'Erika Beispiel', ['A']), zeile(9002, 'Max Mustermann', ['A'])],
    { 'gid://shopify/Order/9001::gid://shopify/LineItem/90010': { status: 'bestellt', lieferantBestellnummer: notiz } });
  const r = ordneZu(beleg('Auftr.-Best. KD050/0198 NACHLIEFERUNG'), mitNotiz('KD050/0198 Liefertermin KW 42'));
  assert.equal(r.stufe, 'sicher');
  assert.deepEqual(r.orderIds, ['gid://shopify/Order/9001']);
  assert.equal(ordneZu(beleg('Auftr.-Best. KD050/0198 NACHLIEFERUNG'), mitNotiz('0198 / Liefertermin KW 42')).stufe, 'vorschlag', 'nur der letzte Teil notiert');
  assert.equal(ordneZu(beleg('Auftr.-Best. KD999/0198 NACHLIEFERUNG'), mitNotiz('KD050/0198')).stufe, 'vorschlag', 'anderer Vorgang mit gleicher Endnummer ist nie sicher');
  assert.equal(ordneZu(beleg('Auftr.-Best. KD050/0198', { lieferant: 'B' }), mitNotiz('KD050/0198')).stufe, 'keine', 'nur beim selben Lieferanten');
});

test('ordneAlleZu: Lieferschein erbt die Bestellung seiner AB (gleiche Vorgangsnummer), Mailverlauf nur als Vorschlag', async () => {
  const { ordneAlleZu, nummernSchluessel } = await import('../lib/lieferbelege.mjs');
  assert.equal(nummernSchluessel('KD050/0212'), nummernSchluessel('KD050_212'));
  assert.equal(nummernSchluessel('12'), null, 'zu kurz zum Verknuepfen');
  assert.equal(nummernSchluessel('14.10'), null, 'ein Datum verknuepft nichts');
  const mit = (id, betreff, extra = {}) => ({ id, art: 'ab', datum: '2026-10-14T08:00:00Z', lieferant: 'A', domain: 'lieferant-a.example', threadId: `t-${id}`, refs: referenzen({ betreff }), ...extra });
  const r = ordneAlleZu([
    mit('ab', 'Auftr.-Best. KD050/0212 #9001'),
    mit('ls', 'Lieferschein Kunde/Vorgang KD050_212, Betreff: BEISPIEL', { art: 'lieferschein', datum: '2026-10-15T08:00:00Z' }),
    mit('aw', 'AW: Rückfrage', { threadId: 't-ab' }),
    mit('fremd', 'Lieferschein Kunde/Vorgang KD050_212', { art: 'lieferschein', domain: 'andere.example', lieferant: null }),
    mit('nein', 'Lieferschein Vorgang KD050_212', { art: 'lieferschein', entscheidung: { art: 'abgelehnt', orderIds: ['gid://shopify/Order/9001'] } }),
  ], KANDIDATEN);
  const z = id => r.find(b => b.id === id).zuordnung;
  assert.equal(z('ab').stufe, 'sicher');
  assert.deepEqual([z('ls').stufe, z('ls').orderIds[0]], ['sicher', 'gid://shopify/Order/9001']);
  assert.match(z('ls').grund, /gleicher Vorgang wie AB 14\.10\./);
  assert.equal(z('aw').stufe, 'vorschlag');
  assert.equal(z('fremd').stufe, 'keine', 'anderer Absender');
  assert.equal(z('nein').stufe, 'keine', '"Passt nicht" gilt auch fuer die Verknuepfung');
});

test('ordneAlleZu: widerspruechliche Anker oder eigene andere Bestellnummer - nie sicher', async () => {
  const { ordneAlleZu } = await import('../lib/lieferbelege.mjs');
  const mit = (id, betreff, extra = {}) => ({ id, art: 'ab', datum: '2026-10-14T08:00:00Z', lieferant: 'A', domain: 'lieferant-a.example', threadId: `t-${id}`, refs: referenzen({ betreff }), ...extra });
  const zwei = ordneAlleZu([
    mit('ab1', 'Auftr.-Best. KD050/0212 #9001'),
    mit('ab2', 'Auftr.-Best. KD050/0212 #9002'),
    mit('ls', 'Lieferschein Vorgang KD050_212', { art: 'lieferschein' }),
  ], KANDIDATEN);
  assert.equal(zwei.find(b => b.id === 'ls').zuordnung.stufe, 'keine', 'zwei Anker, zwei Bestellungen');
  const anders = ordneAlleZu([
    mit('ab1', 'Auftr.-Best. KD050/0212 #9001'),
    mit('ls', 'Lieferschein Vorgang KD050_212 zu #9002', { art: 'lieferschein' }),
  ], KANDIDATEN);
  assert.notEqual(anders.find(b => b.id === 'ls').zuordnung.grund, 'gleicher Vorgang wie AB 14.10.', 'eigene Nummer #9002 widerspricht dem Anker');
  const spaet = ordneAlleZu([
    mit('ab1', 'Auftr.-Best. KD050/0212 #9001'),
    mit('ls', 'Lieferschein Vorgang KD050_212', { art: 'lieferschein', datum: '2027-06-01T08:00:00Z' }),
  ], KANDIDATEN);
  assert.equal(spaet.find(b => b.id === 'ls').zuordnung.stufe, 'keine', 'Monate spaeter: anderer Vorgang mit gleicher Nummer');
});

test('ordneAlleZu: Freemail-Vorgang nur bei derselben vollstaendigen Adresse, nie nur gleicher Domain', async () => {
  const { ordneAlleZu, adresseVon } = await import('../lib/lieferbelege.mjs');
  assert.equal(adresseVon(' Lieferant A <  BESTELLUNG.A@gmail.com  > '), 'bestellung.a@gmail.com');
  assert.equal(adresseVon('Lieferant A'), null);
  const ab = { id: 'ab', art: 'ab', datum: '2026-10-14T08:00:00Z', lieferant: null, domain: 'gmail.com',
    von: 'Lieferant A <  BESTELLUNG.A@gmail.com  >', refs: referenzen({ betreff: 'AB 123456' }),
    entscheidung: { art: 'zugeordnet', orderIds: ['gid://shopify/Order/9001'], lieferant: 'A' } };
  const ls = von => ({ id: 'ls', art: 'lieferschein', datum: '2026-10-15T08:00:00Z', lieferant: null, domain: 'gmail.com',
    von, refs: referenzen({ betreff: 'Lieferschein 123456' }) });
  const zuordnung = (anker, folge) => ordneAlleZu([anker, folge], KANDIDATEN)[1].zuordnung;
  assert.equal(zuordnung(ab, ls('bestellung.b@gmail.com')).stufe, 'keine', 'anderes Postfach ist kein sicherer Vorgang');
  assert.equal(zuordnung(ab, ls(' bestellung.a@GMAIL.COM ')).stufe, 'sicher', 'dieselbe Adresse ohne Anzeigename, andere Schreibweise');
  assert.equal(zuordnung(ab, ls('Lieferant A')).stufe, 'keine', 'fehlende Adresse bestaetigt nichts');
  assert.equal(zuordnung({ ...ab, von: null }, ls('bestellung.a@gmail.com')).stufe, 'keine', 'Anker ohne Adresse reicht nicht');
  assert.equal(zuordnung({ ...ab, domain: null }, { ...ls(null), domain: null }).stufe, 'keine', 'fehlende Domains sind kein gemeinsamer Absender');
});

test('From: Adresse im Anzeigenamen verknuepft keine fremden Postfaecher; ungueltige und mehrdeutige Angaben sind unbrauchbar', async () => {
  const { ordneAlleZu, adresseVon } = await import('../lib/lieferbelege.mjs');
  const a = '"shared@gmail.com" <bestellung.a@gmail.com>';
  const b = '"shared@gmail.com" <bestellung.b@gmail.com>';
  assert.equal(adresseVon(a), 'bestellung.a@gmail.com');
  assert.equal(adresseVon(b), 'bestellung.b@gmail.com');
  assert.equal(domainVon('"shared@lieferant-a.example" <bestellung.a@gmail.com>'), 'gmail.com', 'auch Lieferantenzuordnung nutzt das tatsaechliche Postfach');
  for (const ungueltig of ['a@gmail.com, b@gmail.com', 'Name <a@gmail.com> <b@gmail.com>', 'Name <a@gmail.com', 'a..b@gmail.com', 'a@-gmail.com']) {
    assert.equal(adresseVon(ungueltig), null, ungueltig);
    assert.equal(domainVon(ungueltig), null, ungueltig);
  }
  const r = ordneAlleZu([
    { id: 'ab', art: 'ab', datum: '2026-10-14T08:00:00Z', lieferant: null, domain: domainVon(a), von: a,
      refs: referenzen({ betreff: 'AB 123456' }), entscheidung: { art: 'zugeordnet', orderIds: ['gid://shopify/Order/9001'] } },
    { id: 'ls', art: 'lieferschein', datum: '2026-10-15T08:00:00Z', lieferant: null, domain: domainVon(b), von: b,
      refs: referenzen({ betreff: 'Lieferschein 123456' }) },
  ], KANDIDATEN);
  assert.equal(r[1].zuordnung.stufe, 'keine');
  const alt = r.map((b, i) => ({ ...b, von: i ? '"shared@lieferant-a.example" <bestellung.b@gmail.com>' : '"shared@lieferant-a.example" <bestellung.a@gmail.com>', domain: 'lieferant-a.example' }));
  assert.equal(ordneAlleZu(alt, KANDIDATEN)[1].zuordnung.stufe, 'keine', 'frueher falsch gespeicherte Domain hebt den Adressvergleich nicht auf');
});

test('abgleich: zwei Stornos - einer erledigt, der andere bleibt; Quittung je Auftrag; Shopify je Lieferant; unbekannter Absender', () => {
  const statusAlle = { 'gid://shopify/Order/9002::gid://shopify/LineItem/90020': { status: 'raus' }, 'gid://shopify/Order/9002::gid://shopify/LineItem/90021': { status: 'bestellt' } };
  const roh = zeile(9002, 'Max Mustermann', ['A', 'B'], { fulfillment: 'PARTIALLY_FULFILLED' });
  roh.auftrag.positionen[0].menge = 0; // A in Shopify versendet
  roh.auftrag.positionen[1].menge = 2; // B offen, nichts davon versendet
  roh.auftrag.positionen[1].mengeBestellt = 2;
  const kandidaten = kandidatenAus([roh, zeile(9001, 'Erika Beispiel', ['A'])], statusAlle);
  const fest = (id, art, datum, extra = {}) => ({ id, art, datum, lieferant: 'B', domain: 'lieferant-b.example', refs: {}, erledigt: null, zuordnung: { stufe: 'bestaetigt', orderIds: ['gid://shopify/Order/9002'] }, ...extra });
  const belege = [
    fest('s-alt', 'storno', '2026-10-12T08:00:00Z'),
    fest('s-neu', 'storno', '2026-10-14T08:00:00Z', { erledigt: { von: 'Mona' } }),
    // Sammelbeleg ohne bekannten Absender fuer zwei Bestellungen, fuer #9001 quittiert
    fest('sammel', 'storno', '2026-10-13T08:00:00Z', { lieferant: null, domain: 'fremd.example', zuordnung: { stufe: 'bestaetigt', orderIds: ['gid://shopify/Order/9002', 'gid://shopify/Order/9001'] }, quittiert: { 'gid://shopify/Order/9001': { von: 'Mona' } } }),
  ];
  const { zeilen, abweichungen } = abgleich({ belege, kandidaten, jetzt: JETZT });
  assert.deepEqual(abweichungen.filter(a => a.orderId === 'gid://shopify/Order/9002').map(a => a.belegId), ['s-alt', 'sammel'],
    'der aeltere offene Storno bleibt sichtbar; der Sammelbeleg ohne Lieferant haengt an keiner Zeile, bleibt aber eine Abweichung');
  assert.equal(abweichungen.find(a => a.belegId === 'sammel').lieferant, null);
  assert.equal(zeilen.some(z => z.belege.includes('sammel') && z.orderId === 'gid://shopify/Order/9002'), false, 'nicht bei beiden Lieferanten verdoppelt');
  assert.equal(abweichungen.some(a => a.orderId === 'gid://shopify/Order/9001'), false, 'fuer #9001 quittiert (einziger Lieferant, also zugeordnet)');
  const a = zeilen.find(z => z.id === 'gid://shopify/Order/9002|A');
  assert.equal(a.shopify, 'FULFILLED', 'A ist in Shopify raus, auch wenn die Bestellung nur teilweise versendet ist');
  assert.deepEqual(a.hinweise, []);
  assert.equal(zeilen.find(z => z.id === 'gid://shopify/Order/9002|B').shopify, 'UNFULFILLED');
});

test('Ablage: leere oder unvollstaendige Datei ist ein Schaden, lebende Sperre wird nicht uebernommen', () => {
  const dir = ordner();
  const datei = lieferbelegePfad(dir);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  for (const roh of ['', '{}', '{"version":1,"belege":null,"absender":{},"geprueft":{},"laeufe":[]}']) {
    fs.writeFileSync(datei, roh);
    assert.throws(() => leseBelege(datei), LieferbelegFehler, `"${roh}" darf nicht als leer gelten`);
  }
  fs.rmSync(datei);
  // Sperre eines lebenden Prozesses (dieser Test), auch wenn sie alt aussieht: warten, dann Fehler.
  fs.writeFileSync(`${datei}.lock`, JSON.stringify({ pid: process.pid, kennung: 'fremd' }));
  const alt = new Date(Date.now() - 60_000);
  fs.utimesSync(`${datei}.lock`, alt, alt);
  assert.throws(() => uebernehmen([mail('m1', 'Auftragsbestätigung 1')], { privatDir: dir }), /gesperrt/);
  assert.equal(JSON.parse(fs.readFileSync(`${datei}.lock`, 'utf8')).kennung, 'fremd', 'fremde Sperre bleibt');
  fs.rmSync(`${datei}.lock`);
});

test('uebernehmen: Storno von einer Unterdomain des Lieferanten; Zurueckgestelltes wird spaeter uebernommen', () => {
  const dir = ordner();
  const storno = mail('s1', 'Leider nicht lieferbar', { von: 'versand@lager.lieferant-a.example', quelle: 'stichwort' });
  assert.equal(uebernehmen([storno], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] }).neu.length, 1);
  const fremd = mail('s2', 'Leider nicht lieferbar', { von: 'info@lieferant-b.example', quelle: 'stichwort' });
  assert.equal(uebernehmen([fremd], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] }).neu.length, 0);
  assert.equal(uebernehmen([fremd], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example', 'lieferant-b.example'] }).neu.length, 1, 'jetzt bekannt');
  assert.equal(leseBelege(lieferbelegePfad(dir)).geprueft.s2, undefined);
});

test('Nachpruefung #1432: nackte Belegnummer, abweichende eigene Nummern, Teilversand je Position', async () => {
  const { nummerNotiert, ordneAlleZu } = await import('../lib/lieferbelege.mjs');
  assert.equal(nummerNotiert('KD050/0198 Lieferung 2026', '2026'), 'teil', 'Jahreszahl in der Notiz ist kein Treffer');
  assert.equal(nummerNotiert('2026', '2026'), 'voll');
  assert.equal(nummerNotiert('AB 123456', '123456'), 'voll', 'Buchstaben davor stoeren nicht');
  assert.equal(nummerNotiert('KD050/0198', 'KD050/0198'), 'voll');

  const mit = (id, betreff, extra = {}) => ({ id, art: 'ab', datum: '2026-10-14T08:00:00Z', lieferant: 'A', domain: 'lieferant-a.example', threadId: `t-${id}`, refs: referenzen({ betreff }), ...extra });
  const r = ordneAlleZu([
    mit('ab', 'Auftr.-Best. KD050/0212 #9001 #9002'),
    mit('ls', 'Lieferschein Vorgang KD050_212 #9001 #9999', { art: 'lieferschein' }),
  ], KANDIDATEN);
  assert.equal(r.find(b => b.id === 'ab').zuordnung.stufe, 'sicher');
  const ls = r.find(b => b.id === 'ls').zuordnung;
  assert.equal(ls.stufe, 'vorschlag', 'eigene Nummern #9001/#9999 sind nicht die des Ankers #9001/#9002');
  assert.deepEqual(ls.orderIds, ['gid://shopify/Order/9001']);

  const roh = zeile(9002, 'Max Mustermann', ['A', 'B'], { fulfillment: 'PARTIALLY_FULFILLED' });
  Object.assign(roh.auftrag.positionen[0], { menge: 5, mengeBestellt: 10 }); // A: halb raus
  Object.assign(roh.auftrag.positionen[1], { menge: 2 }); // B: bestellte Menge unbekannt (alter Export)
  const kandidaten = kandidatenAus([roh], {
    'gid://shopify/Order/9002::gid://shopify/LineItem/90020': { status: 'bestellt' },
    'gid://shopify/Order/9002::gid://shopify/LineItem/90021': { status: 'bestellt' },
  });
  const { zeilen } = abgleich({ belege: [], kandidaten, jetzt: JETZT });
  assert.equal(zeilen.find(z => z.lieferant === 'A').shopify, 'PARTIALLY_FULFILLED', '10 bestellt, 5 offen');
  assert.equal(zeilen.find(z => z.lieferant === 'B').shopify, 'PARTIALLY_FULFILLED', 'ohne bestellte Menge gilt der Stand der Bestellung');
});

test('Nachpruefung #1432: Lieferant beim Zuordnen - Pflicht bei unbekanntem Absender und mehreren, nur passende', () => {
  const dir = privat();
  const quelle = path.join(dir, 'bestelluebersicht', 'orders.json');
  const daten = JSON.parse(fs.readFileSync(quelle, 'utf8'));
  daten.orders.push(bestellung(9003, 'Lena Schwarz', [position(3, 'A'), position(4, 'B')]));
  fs.writeFileSync(quelle, JSON.stringify(daten));
  const api = apiFuer(dir);
  const ich = { name: 'Mona Mitarbeiter', rolle: 'mitarbeiter' };
  const o = nr => `gid://shopify/Order/${nr}`;
  // m2 kommt von einem unbekannten Absender
  assert.throws(() => api.einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm2', orderIds: [o(9003)] }, ich), e => e.status === 400 && /von welchem Lieferanten/.test(e.message));
  assert.throws(() => api.einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm2', orderIds: [o(9001)], lieferant: 'B' }, ich), e => e.status === 400 && /liefert für die gewählte Bestellung nichts/.test(e.message));
  const r = api.einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm2', orderIds: [o(9003)], lieferant: 'B' }, ich);
  assert.deepEqual(r.zeilen.find(z => z.id === `${o(9003)}|B`).belege, ['m2']);
  assert.equal(r.zeilen.find(z => z.id === `${o(9003)}|A`)?.belege.includes('m2') ?? false, false);
  // Bekannter Absender (m1, Lieferant A): keine Rueckfrage noetig
  assert.ok(api.einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm1', orderIds: [o(9003)] }, ich).ok);
});

test('Nachpruefung #1432: verwaiste Sperre raeumt nur, wer die Raeum-Sperre hat; liegengebliebene Raeum-Sperre verfaellt', () => {
  const dir = ordner();
  const datei = lieferbelegePfad(dir);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const alt = new Date(Date.now() - 60_000);
  const verwaist = () => {
    fs.writeFileSync(`${datei}.lock`, JSON.stringify({ pid: 2 ** 22 + 4711, kennung: 'tot' }));
    fs.utimesSync(`${datei}.lock`, alt, alt);
  };
  // Ein anderer raeumt gerade (frische Raeum-Sperre): nicht dazwischen loeschen, sondern warten.
  verwaist();
  fs.writeFileSync(`${datei}.lock.raeumen`, '');
  assert.throws(() => uebernehmen([mail('m1', 'Auftragsbestätigung 1')], { privatDir: dir }), /gesperrt/);
  assert.equal(JSON.parse(fs.readFileSync(`${datei}.lock`, 'utf8')).kennung, 'tot');
  // Raeum-Sperre aus einem Absturz (alt): verfaellt, dann wird geraeumt und geschrieben.
  fs.utimesSync(`${datei}.lock.raeumen`, alt, alt);
  assert.equal(uebernehmen([mail('m1', 'Auftragsbestätigung 1')], { privatDir: dir }).neu.length, 1);
  assert.equal(fs.existsSync(`${datei}.lock`), false);
  assert.equal(fs.existsSync(`${datei}.lock.raeumen`), false);
});

test('einkaufBelege: Einkauf ueber Verkauf steht rot vorn; Betraege und Text nur fuer den Inhaber, gelesene Preise nie in der Belegliste', () => {
  const dir = privat();
  const datei = path.join(dir, 'bestelluebersicht', 'orders.json');
  const o = JSON.parse(fs.readFileSync(datei, 'utf8'));
  o.orders[0].lineItems.nodes[0].priceAfterAllDiscountsBeforeTaxesSet = { shopMoney: { amount: '5.00', currencyCode: 'EUR' } };
  fs.writeFileSync(datei, JSON.stringify(o));
  // m1 ist die AB von Lieferant A zu #9001 (sicher zugeordnet); die Artikelnummer ist dort unsere SKU.
  preiseSetzen({ m1: [{ artikel: 'TEST-A-1', menge: 1, einheit: 'STK', netto: 6 }] }, { privatDir: dir, jetzt: JETZT });

  const inhaber = apiFuer(dir).einkaufBelege();
  const w = inhaber.abweichungen[0];
  assert.deepEqual([w.art, w.ton, w.orderName, w.einkauf, w.verkauf, w.differenz, w.belegnummer], ['einkauf_ueber_verkauf', 'crit', '#9001', 6, 5, 1, '4711']);
  assert.equal(w.entwurf.an, 'max.beispiel@lieferant-a.example');
  assert.match(w.entwurf.text, /^Hallo Max,/);
  assert.ok(inhaber.belege.every(b => !('preise' in b)));

  const mitarbeiter = apiFuer(dir).einkaufBelege({ rolle: 'mitarbeiter', name: 'Test' }).abweichungen[0];
  assert.equal(mitarbeiter.art, 'einkauf_ueber_verkauf');
  assert.deepEqual(['einkauf', 'verkauf', 'differenz', 'entwurf'].filter(f => f in mitarbeiter), [], JSON.stringify(mitarbeiter));

  // "Erledigt" an der Zeile quittiert den Beleg fuer diese Bestellung - die Warnung ist weg.
  const danach = apiFuer(dir).einkaufBelegSetzen({ aktion: 'erledigt', mailId: 'm1', orderId: 'gid://shopify/Order/9001' });
  assert.ok(!danach.abweichungen.some(a => a.art === 'einkauf_ueber_verkauf'));
});

// --- Belegvermerke im Dienst (Stufe 1, 04.12.2026) --------------------------------------------

test('belegvermerkeNachziehen: ohne Schalter trocken, scharf setzt „AB da“ ohne Schritt, danach erst wieder bei einer Aenderung', async () => {
  const { setzeStatus, leseAlle, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const dir = privat();
  const f = auftragsstatusPfad(dir);
  const key = 'gid://shopify/Order/9001::gid://shopify/LineItem/1';
  setzeStatus(f, { orderId: 'gid://shopify/Order/9001', lineItemId: 'gid://shopify/LineItem/1', status: 'bestellt', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
  const api = apiFuer(dir);
  const trocken = api.belegvermerkeNachziehen();
  assert.deepEqual([trocken.modus, trocken.gesetzt], ['trocken', 2]);
  assert.equal(leseAlle(f)[key].belegvermerke, undefined, 'trocken schreibt nichts');

  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf' }));
  const scharf = api.belegvermerkeNachziehen();
  assert.deepEqual([scharf.modus, scharf.gesetzt, scharf.arten], ['scharf', 2, { ab: 1, versand: 1 }]);
  const e = leseAlle(f)[key];
  assert.equal(e.belegvermerke.ab.belegId, 'm1');
  assert.equal(e.status, 'bestellt');
  assert.equal(e.beschaffung, undefined, 'keine gepruefte AB, kein bestaetigter Termin');
  assert.equal(api.belegvermerkeNachziehen().uebersprungen, true, 'nichts geaendert: kein neuer Lauf');
  // Der Abgleich bietet die AB weiter zur Pruefung an.
  assert.ok(api.einkaufBelege().abweichungen.some(a => a.art === 'ab_pruefen'));

  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'aus' }));
  assert.deepEqual(api.belegvermerkeNachziehen(), { modus: 'aus', uebersprungen: true });
});

test('Aktion belegvermerk: Rolle „lesen“ darf nicht, zuruecknehmen entfernt den Vermerk dauerhaft', async () => {
  const { setzeStatus, leseAlle, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const dir = privat();
  const f = auftragsstatusPfad(dir);
  const ziel = { orderId: 'gid://shopify/Order/9001', lineItemId: 'gid://shopify/LineItem/1' };
  setzeStatus(f, { ...ziel, status: 'bestellt', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf' }));
  const api = apiFuer(dir);
  api.belegvermerkeNachziehen();
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ aktion: 'belegvermerk', schritt: 'zurueck', art: 'ab', ...ziel }, { name: 'Gast', rolle: 'lesen' }), /lesen/);
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ aktion: 'belegvermerk', schritt: 'verwerfen', ...ziel }, { name: 'Person Zwei', rolle: 'mitarbeiter' }), /kein Rechnungsvermerk/);
  const r = await api.einkaufAuftragsstatusSetzen({ aktion: 'belegvermerk', schritt: 'zurueck', art: 'ab', ...ziel }, { name: 'Person Zwei', rolle: 'mitarbeiter' });
  assert.equal(r.eintrag.belegvermerke.ab, undefined);
  assert.equal(api.belegvermerkeNachziehen({ immer: true }).gesetzt, 0, 'zurueckgenommen bleibt zurueckgenommen');
  assert.equal(leseAlle(f)[`${ziel.orderId}::${ziel.lineItemId}`].belegvermerke.ab, undefined);
});

// --- Stilles Abhaken im Dienst (Stufe 3, Benutzer 04.12.2026) ----------------------------------

test('belegStillBuchen: ohne Schalter trocken; scharf setzt "raus" laut Versandmeldung nur bei vermerktem Lieferziel Kunde, einmal', async () => {
  const { setzeStatus, leseAlle, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const ziel = { orderId: 'gid://shopify/Order/9001', lineItemId: 'gid://shopify/LineItem/1' };
  const key = `${ziel.orderId}::${ziel.lineItemId}`;
  const schalter = (dir, s) => fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify(s));

  // Still gebucht wird nur mit gepruefter Menge: der Lieferschein m3 nennt die Position mit der bestellten Menge.
  const mitMenge = dir => preiseSetzen({ m3: [{ artikel: 'TEST-A-1', menge: 1, einheit: 'STK', netto: 6 }] }, { privatDir: dir, jetzt: JETZT });
  // Ware geht zu uns (kein Vermerk "kunde"): nie still gebucht.
  const zuUns = privat();
  mitMenge(zuUns);
  setzeStatus(auftragsstatusPfad(zuUns), { ...ziel, status: 'bestellt', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
  schalter(zuUns, { vermerke: 'scharf', still: 'scharf' });
  const apiUns = apiFuer(zuUns);
  apiUns.belegvermerkeNachziehen();
  assert.deepEqual((await apiUns.belegStillBuchen()).geplant, 0);
  assert.equal(leseAlle(auftragsstatusPfad(zuUns))[key].status, 'bestellt');

  const dir = privat();
  mitMenge(dir);
  const f = auftragsstatusPfad(dir);
  setzeStatus(f, { ...ziel, status: 'bestellt', ueber: 'kunde', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
  schalter(dir, { vermerke: 'scharf' });
  const api = apiFuer(dir);
  api.belegvermerkeNachziehen();
  assert.equal(leseAlle(f)[key].belegvermerke.versand.belegId, 'm3');
  const trocken = await api.belegStillBuchen();
  assert.deepEqual([trocken.modus, trocken.geplant, trocken.gebucht], ['trocken', 1, 0]);
  assert.equal(leseAlle(f)[key].status, 'bestellt', 'trocken bucht nichts');

  schalter(dir, { vermerke: 'scharf', still: 'scharf' });
  const scharf = await api.belegStillBuchen();
  assert.deepEqual([scharf.modus, scharf.geplant, scharf.gebucht, scharf.fehler], ['scharf', 1, 1, 0]);
  assert.equal(scharf.shopifyOffen, 1, 'ohne Shopify-Zugang gilt der lokale Schritt, die Buchung bleibt als Nachholen offen (Codex #2626)');
  const e = leseAlle(f)[key];
  assert.deepEqual([e.status, e.rausVon], ['raus', 'Belegdienst']);
  assert.match(e.rausNotiz, /Still abgehakt laut Beleg: Versandmeldung vom 15\.10\./);
  assert.equal(e.versandMail, true, 'Kundenmail gewuenscht - gebucht wird ueber den vorhandenen Versandweg');
  const noch = await api.belegStillBuchen();
  assert.deepEqual([noch.geplant, noch.gebucht], [0, 0], 'zweiter Lauf bucht nichts');

  schalter(dir, { vermerke: 'aus', still: 'scharf' });
  assert.equal((await api.belegStillBuchen()).modus, 'aus', 'ohne Belegvermerke kein stilles Abhaken');
});

test('belegStillBuchen direkt: Hersteller-Rechnung mit Kunde als Lieferziel im PDF bucht ohne Schritt "Bestellt" - eine Buchung je Bestellung, Mail nur bei frischem Beleg', async () => {
  const { leseAlle, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const aufbau = (rechnungsDatum) => {
    const dir = privat();
    // Lieferant A gilt in diesem Test als Hersteller, der am Versandtag berechnet.
    const sd = path.join(dir, 'lieferanten', 'stammdaten.json');
    const d = JSON.parse(fs.readFileSync(sd, 'utf8'));
    d.lieferanten.A.rechnungAmVersandtag = true;
    fs.writeFileSync(sd, JSON.stringify(d));
    uebernehmen([mail('r1', 'Rechnung 900123', { datum: rechnungsDatum, anhaenge: ['Rechnung 900123.pdf'] })], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] });
    pdfAngabenSetzen({ r1: { nummern: ['#9001'], anKunde: true, lieferPlz: ['16515', '10115'] } }, { privatDir: dir, jetzt: JETZT });
    // Lieferadresse der Bestellung #9001: dieselbe Postleitzahl wie im Anschriftfeld der Rechnung.
    const od = path.join(dir, 'bestelluebersicht', 'orders.json');
    const o = JSON.parse(fs.readFileSync(od, 'utf8'));
    o.orders[0].shippingAddress = { name: 'Erika Beispiel', address1: 'Beispielweg 1', zip: '10115', city: 'Berlin', country: 'Germany', countryCodeV2: 'DE' };
    fs.writeFileSync(od, JSON.stringify(o));
    fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf', still: 'scharf' }));
    return dir;
  };
  const key = 'gid://shopify/Order/9001::gid://shopify/LineItem/1';
  const frisch = aufbau('2026-10-15T08:00:00Z');
  const r = await apiFuer(frisch).belegStillBuchen();
  assert.deepEqual([r.geplant, r.direkt, r.gebucht, r.fehler, r.ohneMail], [1, 1, 1, 0, undefined]);
  const e = leseAlle(auftragsstatusPfad(frisch))[key];
  assert.deepEqual([e.status, e.rausVon, e.versandMail], ['raus', 'Belegdienst', true]);
  assert.match(e.rausNotiz, /Lieferung an den Kunden laut Rechnung/);
  assert.equal((await apiFuer(frisch).belegStillBuchen()).geplant, 0);
  // Derselbe Beleg, aber der Lauf kommt erst drei Wochen spaeter: gebucht, ohne Versandmail.
  const alt = aufbau('2026-10-11T08:00:00Z');
  const ra = await createApi({ gh: async () => '', root: alt, privatDirPath: alt, env: {}, now: () => new Date('2026-11-01T10:00:00Z') }).belegStillBuchen();
  assert.deepEqual([ra.gebucht, ra.ohneMail], [1, 1]);
  assert.equal(leseAlle(auftragsstatusPfad(alt))[key].versandMail, false);
});

test('Etikett-Referenz mit Kettelmass (Benutzer 09.12.2026): nur die Bestellnummer zaehlt, nie die Masse', () => {
  const ab = 'Auftragsbestaetigung\nIhre Referenz: 1292 Info Kettler 200x300\nPos 1 Testlinie 901 203 x 303 cm\nReferenz #1292-1 Info Kettler 1000x400\nIhre Kommission: 1292-2';
  assert.deepEqual(pdfNummern(ab), ['#1292']);
  const r = referenzen({ betreff: 'Auftr.-Best. KD050/0217 #1292-1 Info Kettler 200x300', text: 'Kommission: #1292-1 Info Kettler 200x300', anhaenge: [] });
  assert.deepEqual(r.betreffNummern, ['#1292']);
  assert.deepEqual(r.textNummern, []);
  // "Info" und "Kettler" sind keine Kundennamen.
  assert.equal(r.woerter.includes('kettler') || r.woerter.includes('info'), false);
});

// --- Rechnungs-Dienstleister (16.12.2026): Absender UND Lieferantenmerkmal ------------------------------------

const DL_STAMM = { lieferanten: { A: { postfachDomains: ['lieferant-a.example'], postfachDienstleister: [{ domain: 'rechnungsportal.example', kennzeichen: ['KD-4711', 'Beispielmarke'] }] }, B: { postfachDomains: ['lieferant-b.example'] } } };
const dlMail = (id, betreff, extra = {}) => mail(id, betreff, { von: 'support@rechnungsportal.example', anhaenge: [`Invoice ${id}.pdf`], quelle: 'lieferant', ...extra });

test('dienstleisterRegeln: nur mit Domain UND Kennzeichen, nie Freemail', () => {
  assert.deepEqual(dienstleisterRegeln(DL_STAMM), [{ domain: 'rechnungsportal.example', lieferant: 'A', kennzeichen: ['KD-4711', 'Beispielmarke'] }]);
  assert.deepEqual(dienstleisterRegeln({ lieferanten: { A: { postfachDienstleister: [{ domain: 'rechnungsportal.example', kennzeichen: [] }, { domain: 'gmail.com', kennzeichen: ['KD-4711'] }] } } }), []);
});

test('dienstleisterRegel: Kennzeichen als ganzes Wort in Betreff, Anhang oder Text; andere Firma des Dienstleisters nicht', () => {
  const regeln = dienstleisterRegeln(DL_STAMM);
  assert.equal(dienstleisterRegel(dlMail('r1', 'Ihre Beispielmarke Rechnung 100 Kundennummer KD-4711'), regeln)?.lieferant, 'A');
  assert.equal(dienstleisterRegel(dlMail('r2', 'Ihre Rechnung 101', { text: 'Kundennummer: kd-4711' }), regeln)?.lieferant, 'A', 'Text, Gross-/Kleinschreibung egal');
  assert.equal(dienstleisterRegel(dlMail('r3', 'Rechnung 102', { anhaenge: ['Invoice KD-4711.pdf'] }), regeln)?.lieferant, 'A', 'Anhang');
  assert.equal(dienstleisterRegel(dlMail('r4', 'Ihre Fremdfirma Rechnung 103 Kundennummer KD-9999'), regeln), null, 'andere Firma');
  assert.equal(dienstleisterRegel(dlMail('r5', 'Rechnung 104 KD-47110'), regeln), null, 'kein Wortteil');
  assert.equal(dienstleisterRegel(dlMail('r6', 'Rechnung KD-4711', { von: 'info@anderswo.example' }), regeln), null, 'andere Absenderdomain');
  assert.equal(dienstleisterRegel(dlMail('r7', 'Rechnung 105', { text: 'Danke.\n> Ihre Beispielmarke Rechnung' }), regeln), null, 'zitierter Verlauf zaehlt nicht');
});

test('uebernehmen: Dienstleister-Rechnung nur mit Kennzeichen; Domain wird nie als Lieferant gelernt', () => {
  const dir = ordner();
  const dienstleister = dienstleisterRegeln(DL_STAMM);
  const e = uebernehmen([
    dlMail('r1', 'Ihre Beispielmarke Rechnung 100 Kundennummer KD-4711'),
    dlMail('r2', 'Ihre Fremdfirma Rechnung 103 Kundennummer KD-9999'),
    dlMail('r3', 'Ihre Beispielmarke Gutschrift 7 Kundennummer KD-4711', { anhaenge: ['CreditNote 7.pdf'] }),
    dlMail('r4', 'Leider nicht lieferbar', { quelle: 'stichwort' }),
  ], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'], dienstleister });
  assert.deepEqual(e.neu.map(n => [n.mailId, n.art]), [['r1', 'rechnung'], ['r3', 'beleg']]);
  assert.deepEqual(e.uebersprungen.map(u => u.mailId), ['r2', 'r4']);
  assert.match(e.uebersprungen[0].grund, /Dienstleister/);
  const d = leseBelege(lieferbelegePfad(dir));
  assert.equal(d.belege.r1.dienstleisterLieferant, 'A');
  // Gelernt wird die Domain nicht: weder beim Uebernehmen noch ueber `bekannt` aus den gespeicherten Belegen.
  assert.deepEqual(bekannt({ privatDir: dir, domains: ['lieferant-a.example'], dienstleister }).domains, ['lieferant-a.example']);
  assert.ok(bekannt({ privatDir: dir, domains: [] }).domains.includes('rechnungsportal.example'), 'ohne Regel wuerde sie gelernt (Gegenprobe)');
  // Die Stichwort-Mail ohne Kennzeichen (r4) bleibt zurueckgestellt, auch nachdem r1 uebernommen ist.
  const spaeter = uebernehmen([dlMail('r4', 'Leider nicht lieferbar', { quelle: 'stichwort' })], { privatDir: dir, jetzt: JETZT, dienstleister });
  assert.equal(spaeter.neu.length, 0);
});

test('lieferantZumBeleg: Dienstleister nur ueber die gepruefte Kennzeichnung, sonst Absenderdomain', () => {
  const o = { stammdaten: DL_STAMM, absender: { 'rechnungsportal.example': { art: 'lieferant', lieferant: 'B' } } };
  assert.equal(lieferantZumBeleg({ von: 'support@rechnungsportal.example', dienstleisterLieferant: 'A' }, o), 'A');
  assert.equal(lieferantZumBeleg({ von: 'support@rechnungsportal.example' }, o), null, 'ohne Kennzeichnung nie ueber die Domain');
  assert.equal(lieferantZumBeleg({ von: 'x@versand.lieferant-b.example' }, o), 'B');
});

test('uebernehmen/bekannt: auch die Unterdomain des Dienstleisters wird nie als Lieferant gelernt', () => {
  const dir = ordner();
  const dienstleister = dienstleisterRegeln(DL_STAMM);
  const e = uebernehmen([dlMail('u1', 'Ihre Beispielmarke Rechnung 100 Kundennummer KD-4711', { von: 'support@mail.rechnungsportal.example' }),
    dlMail('u2', 'Leider nicht lieferbar', { von: 'support@mail.rechnungsportal.example', quelle: 'stichwort' })], { privatDir: dir, jetzt: JETZT, dienstleister });
  assert.deepEqual(e.neu.map(n => n.mailId), ['u1']);
  assert.equal(leseBelege(lieferbelegePfad(dir)).belege.u1.domain, 'mail.rechnungsportal.example');
  assert.deepEqual(bekannt({ privatDir: dir, domains: [], dienstleister }).domains, [], 'Unterdomain nicht gelernt');
  assert.equal(uebernehmen([dlMail('u3', 'Leider nicht lieferbar', { von: 'x@mail.rechnungsportal.example', quelle: 'stichwort' })], { privatDir: dir, jetzt: JETZT, dienstleister }).neu.length, 0, 'auch beim Uebernehmen nicht gelernt');
});

test('belegStillBuchen laut GLS: unterwegs bucht mit Sendungsnummer und Kundenmail, zugestellt ohne Mail', async () => {
  const { leseAlle, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const text = titel => `${titel}\nSendungsnummer\n40000000001 (Z0AAAAAA)\nVersender\nHersteller I GmbH\nWerkstr. 2, 12345 Musterstadt\nEmpfänger\nErika Beispiel\nBeispielweg 1, 10115 Berlin`;
  const gls = (id, betreff, datum) => ({ id, threadId: id, von: 'GLS Paket <no-reply@gls-pakete.de>', datum, betreff, text: text(betreff), anhaenge: [], quelle: 'gls' });
  const lauf = async (mails, vorher = () => {}) => {
    const dir = privat();
    const r = uebernehmen(mails, { privatDir: dir, jetzt: JETZT });
    assert.equal(r.neu.length, 0, 'kein Lieferantenbeleg');
    const od = path.join(dir, 'bestelluebersicht', 'orders.json');
    const o = JSON.parse(fs.readFileSync(od, 'utf8'));
    o.orders[0].shippingAddress = { name: 'Erika Beispiel', address1: 'Beispielweg 1', zip: '10115', city: 'Berlin', country: 'Germany', countryCodeV2: 'DE' };
    fs.writeFileSync(od, JSON.stringify(o));
    fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf', still: 'scharf', glsVersender: { A: ['Hersteller I'] } }));
    const api = apiFuer(dir);
    vorher(dir, api);
    const b = await api.belegStillBuchen();
    assert.deepEqual([b.geplant, b.gebucht, b.fehler], [1, 1, 0]);
    assert.equal((await api.belegStillBuchen()).geplant, 0, 'nur einmal');
    return leseAlle(auftragsstatusPfad(dir))['gid://shopify/Order/9001::gid://shopify/LineItem/1'];
  };
  const a = gls('g1', 'Dein GLS Paket ist unterwegs!', '2026-10-15T16:00:00Z');
  const unterwegs = await lauf([a]);
  assert.deepEqual([unterwegs.status, unterwegs.versandMail], ['raus', true]);
  assert.match(unterwegs.rausNotiz, /laut GLS: unterwegs seit 15\.10\.2026/);
  assert.match(JSON.stringify(unterwegs), /40000000001/);
  const da = await lauf([a, gls('g2', 'Dein GLS Paket wurde erfolgreich zugestellt.', '2026-10-16T09:00:00Z')]);
  assert.equal(da.status, 'raus');
  assert.notEqual(da.versandMail, true);
  // Laeuft die Buchung schon ueber die Versandmeldung des Lieferanten, liefert GLS "zugestellt" und Nummer dazu.
  const { setzeStatus } = await import('../../../operations/lib/auftragsstatus.mjs');
  const mitBeleg = await lauf([a, gls('g2', 'Dein GLS Paket wurde erfolgreich zugestellt.', '2026-10-16T09:00:00Z')], (dir, api) => {
    preiseSetzen({ m3: [{ artikel: 'TEST-A-1', menge: 1, einheit: 'STK', netto: 6 }] }, { privatDir: dir, jetzt: JETZT });
    setzeStatus(auftragsstatusPfad(dir), { orderId: 'gid://shopify/Order/9001', lineItemId: 'gid://shopify/LineItem/1', status: 'bestellt', ueber: 'kunde', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
    api.belegvermerkeNachziehen();
  });
  assert.match(mitBeleg.rausNotiz, /Versandmeldung/);
  assert.notEqual(mitBeleg.versandMail, true, 'zugestellt: keine Mail, auch wenn der Beleg bucht');
});

// --- AB-Vorschlag aus dem Inhalt der AB (w-505) -----------------------------------------------

/** Bestellung #9003 mit Artikelnummer bei Lieferant A und eine AB ohne unsere Nummer, deren gelesener Inhalt dazu passt. */
function privatMitAb({ menge = 1 } = {}) {
  const dir = privat();
  const datei = path.join(dir, 'bestelluebersicht', 'orders.json');
  const daten = JSON.parse(fs.readFileSync(datei, 'utf8'));
  const p = position(3, 'A');
  p.variant.metafields.nodes.push(mf('einkauf', 'artikelnummer', 'TESTART-0003'));
  daten.orders.push(bestellung(9003, 'Petra Probe', [p]));
  fs.writeFileSync(datei, JSON.stringify(daten));
  uebernehmen([mail('m4', 'Auftragsbestätigung 4713', { datum: '2026-10-12T08:00:00Z' })], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] });
  pdfAngabenSetzen({ m4: { nummern: [], liefertermin: null, angaben: null, ab: { layout: 'vorgang', belegnummer: 'XX050/0001', referenzText: 'KOM. PROBE',
    positionen: [{ pos: '00500', artikel: 'TESTART0003', bezeichnung: 'Testware A', menge, einheit: 'stk', masse: [], preis: 4.5, betrag: 4.5 }] } } }, { privatDir: dir, jetzt: JETZT });
  return dir;
}
const O9003 = 'gid://shopify/Order/9003';

test('kundenBestellungen: AB ohne unsere Nummer, Inhalt passt -> Hinweis an genau dieser Zeile; die Zuordnung des Belegs bleibt unberuehrt', () => {
  const dir = privatMitAb();
  const api = apiFuer(dir);
  const zeilen = api.kundenBestellungen().zeilen;
  assert.deepEqual(zeilen.filter(z => z.abVorschlag).map(z => z.orderName), ['#9003']);
  const v = zeilen.find(z => z.orderId === O9003).abVorschlag;
  assert.deepEqual([v.belegId, v.art, v.passt, v.dagegen, v.auch], ['m4', 'eindeutig', ['Artikelnummer', 'Menge'], [], []]);
  // Der Vorschlag ist keine Zuordnung: der Beleg bleibt "keine", der Abgleich je Auftrag kennt ihn nicht - nichts bucht daraus.
  const r = api.einkaufBelege();
  const m4 = r.belege.find(b => b.id === 'm4');
  assert.equal(m4.zuordnung.stufe, 'keine');
  assert.equal(r.zeilen.find(z => z.orderId === O9003)?.ab ?? null, null);
  assert.equal(m4.pdf.ab, undefined, 'die gelesenen Positionen bleiben im Server');
  assert.ok(m4.pdf.am, 'die uebrigen PDF-Angaben gehen weiter mit');
  assert.ok(!fs.existsSync(path.join(dir, 'auftragsstatus.json')) || !/m4/.test(fs.readFileSync(path.join(dir, 'auftragsstatus.json'), 'utf8')), 'kein Vermerk am Auftrag');
});

test('kundenBestellungen: "Ja, gehört dazu" ordnet ueber den vorhandenen Weg zu, "passt nicht" verwirft - danach kein Hinweis mehr', () => {
  const ich = { name: 'Test', rolle: 'inhaber' };
  const ja = privatMitAb();
  const apiJa = apiFuer(ja);
  assert.ok(apiJa.kundenBestellungen().zeilen.find(z => z.orderId === O9003).abVorschlag);
  apiJa.einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm4', orderIds: [O9003] }, ich);
  assert.equal(apiJa.kundenBestellungen().zeilen.some(z => z.abVorschlag), false);
  assert.equal(apiJa.einkaufBelege().belege.find(b => b.id === 'm4').zuordnung.stufe, 'bestaetigt');
  const nein = privatMitAb();
  const apiNein = apiFuer(nein);
  apiNein.einkaufBelegSetzen({ aktion: 'ablehnen', mailId: 'm4', orderIds: [O9003] }, ich);
  assert.equal(apiNein.kundenBestellungen().zeilen.some(z => z.abVorschlag), false);
  assert.equal(apiNein.einkaufBelege().belege.find(b => b.id === 'm4').zuordnung.stufe, 'keine');
});

test('kundenBestellungen: abweichende Menge -> "mehrdeutig" mit Gegengrund; ohne lesbare Belegablage bleibt die Bestellliste nutzbar', () => {
  const dir = privatMitAb({ menge: 4 });
  const v = apiFuer(dir).kundenBestellungen().zeilen.find(z => z.orderId === O9003).abVorschlag;
  assert.deepEqual([v.art, v.passt, v.dagegen], ['mehrdeutig', ['Artikelnummer'], ['Menge weicht ab (AB 4 Stk., bestellt 1)']]);
  const kaputt = privatMitAb();
  fs.writeFileSync(lieferbelegePfad(kaputt), '{ kaputt');
  const r = apiFuer(kaputt).kundenBestellungen();
  assert.equal(r.verfuegbar, true);
  assert.equal(r.zeilen.some(z => z.abVorschlag), false);
});

test('w-568: ausloesender Lieferschein nennt den Kunden - gebucht ohne Kundenmail, mit Protokollzeile; Trockenlauf schreibt nichts; storniert nie', async () => {
  const { setzeStatus, leseAlle, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const { lieferorteSetzen } = await import('../../../operations/lib/lieferbelege.mjs');
  const ziel = { orderId: 'gid://shopify/Order/9001', lineItemId: 'gid://shopify/LineItem/1' };
  const dir = privat();
  const f = auftragsstatusPfad(dir);
  setzeStatus(f, { ...ziel, status: 'bestellt', ueber: 'kunde', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
  lieferorteSetzen({ m3: 'kunde' }, { privatDir: dir, jetzt: JETZT });
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf', still: 'scharf' }));
  const api = apiFuer(dir);
  api.belegvermerkeNachziehen();

  const vorher = fs.readFileSync(f, 'utf8');
  assert.deepEqual(api.belegStillUebersicht().buchungen.map(b => [b.orderName, b.positionen, b.mail]), [['#9001', 1, false]]);
  assert.equal(fs.readFileSync(f, 'utf8'), vorher, 'der Trockenlauf schreibt nichts');

  // In Shopify storniert: aus der Zuordnung heraus, nichts zu buchen.
  const od = path.join(dir, 'bestelluebersicht', 'orders.json');
  const orders = fs.readFileSync(od, 'utf8');
  const o = JSON.parse(orders);
  o.orders[0].cancelledAt = '2026-10-15T09:00:00Z';
  fs.writeFileSync(od, JSON.stringify(o));
  assert.equal(apiFuer(dir).belegStillUebersicht().buchungen.length, 0, 'storniert');
  fs.writeFileSync(od, orders);

  const r = await api.belegStillBuchen();
  assert.deepEqual([r.geplant, r.gebucht, r.ohneMail, r.fehler], [1, 1, 1, 0]);
  const e = leseAlle(f)[`${ziel.orderId}::${ziel.lineItemId}`];
  assert.deepEqual([e.status, e.rausVon, e.versandMail], ['raus', 'Belegdienst', false]);
  assert.equal((await api.belegStillBuchen()).geplant, 0, 'nur einmal');
  const protokoll = fs.readFileSync(path.join(dir, '.router', 'control-center-audit.jsonl'), 'utf8').trim().split('\n').map(z => JSON.parse(z)).filter(z => z.action === 'still-gebucht');
  assert.deepEqual(protokoll.map(z => [z.actor, z.orderId, z.belegId, z.mail]), [['Belegdienst', ziel.orderId, 'm3', false]]);
});

test('w-568: hoechstens fuenf Buchungen je Lauf, der naechste Lauf macht weiter', async () => {
  const { setzeStatus, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const dir = privat();
  const nummern = [9011, 9012, 9013, 9014, 9015, 9016];
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ orders: nummern.map(n => bestellung(n, `Test Person${n}`, [position(n, 'A')])) }));
  uebernehmen(nummern.map(n => mail(`ls${n}`, `Lieferschein ${n}7 #${n}`, { datum: '2026-10-15T08:00:00Z' })), { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] });
  for (const n of nummern) setzeStatus(auftragsstatusPfad(dir), { orderId: `gid://shopify/Order/${n}`, lineItemId: `gid://shopify/LineItem/${n}`, status: 'bestellt', ueber: 'kunde', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf', still: 'scharf' }));
  const api = apiFuer(dir);
  api.belegvermerkeNachziehen();
  const r1 = await api.belegStillBuchen();
  assert.deepEqual([r1.geplant, r1.gebucht, r1.rest], [6, 5, 1]);
  const r2 = await api.belegStillBuchen();
  assert.deepEqual([r2.geplant, r2.gebucht, r2.rest], [1, 1, 0]);
});

test('w-568: auch die GLS-Meldung bucht nicht, wenn der Lieferschein Abholung, Laden oder Kettler nennt', async () => {
  const { lieferorteSetzen } = await import('../../../operations/lib/lieferbelege.mjs');
  const text = 'Dein GLS Paket ist unterwegs!\nSendungsnummer\n40000000001 (Z0AAAAAA)\nVersender\nHersteller I GmbH\nWerkstr. 2, 12345 Musterstadt\nEmpfänger\nErika Beispiel\nBeispielweg 1, 10115 Berlin';
  const lauf = async (ort) => {
    const dir = privat();
    uebernehmen([{ id: 'g1', threadId: 'g1', von: 'GLS Paket <no-reply@gls-pakete.de>', datum: '2026-10-15T16:00:00Z', betreff: 'Dein GLS Paket ist unterwegs!', text, anhaenge: [], quelle: 'gls' }], { privatDir: dir, jetzt: JETZT });
    if (ort) lieferorteSetzen({ m3: ort }, { privatDir: dir, jetzt: JETZT });
    const od = path.join(dir, 'bestelluebersicht', 'orders.json');
    const o = JSON.parse(fs.readFileSync(od, 'utf8'));
    o.orders[0].shippingAddress = { name: 'Erika Beispiel', address1: 'Beispielweg 1', zip: '10115', city: 'Berlin', country: 'Germany', countryCodeV2: 'DE' };
    fs.writeFileSync(od, JSON.stringify(o));
    fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf', still: 'scharf', glsVersender: { A: ['Hersteller I'] } }));
    return (await apiFuer(dir).belegStillBuchen()).geplant;
  };
  assert.equal(await lauf(null), 1, 'Grundfall');
  for (const ort of ['abholung', 'laden', 'kettler']) assert.equal(await lauf(ort), 0, ort);
});

test('w-568: in Shopify schon ganz versendet - lokal auf "raus", ohne geplante Kundenmail', async () => {
  const { setzeStatus, leseAlle, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const ziel = { orderId: 'gid://shopify/Order/9001', lineItemId: 'gid://shopify/LineItem/1' };
  const lauf = async (versendet) => {
    const dir = privat();
    setzeStatus(auftragsstatusPfad(dir), { ...ziel, status: 'bestellt', ueber: 'kunde', actor: 'Person Eins', jetzt: new Date('2026-10-12T08:00:00Z') });
    fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ vermerke: 'scharf', still: 'scharf' }));
    const api = apiFuer(dir);
    api.belegvermerkeNachziehen();
    const kontext = api._belegKontext.bind(api);
    api._belegKontext = () => { const c = kontext(); for (const k of c.kandidaten) for (const p of k.positionen) p.shopifyOffen = !versendet; return c; };
    const mail = api.belegStillUebersicht().buchungen.map(b => b.mail);
    const r = await api.belegStillBuchen();
    const e = leseAlle(auftragsstatusPfad(dir))[`${ziel.orderId}::${ziel.lineItemId}`];
    return [mail, r.gebucht, e.status, e.versandMail];
  };
  assert.deepEqual(await lauf(false), [[true], 1, 'raus', true], 'Grundfall');
  assert.deepEqual(await lauf(true), [[false], 1, 'raus', false]);
});

test('uebernehmen + pdfAngabenSetzen: agNummern am Beleg; aus dem PDF kommen sie dazu, ohne Nummer bleibt das Feld leer', () => {
  const dir = privat();
  uebernehmen([
    mail('ag1', 'Auftragsbestätigung 900200 AG 912'),
    mail('ag2', 'Rechnung 900201', { anhaenge: ['Rechnung 900201.pdf'] }),
    mail('ag3', 'Rechnung 900202', { anhaenge: ['Rechnung 900202.pdf'] }),
  ], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] });
  let d = leseBelege(lieferbelegePfad(dir)).belege;
  assert.deepEqual([d.ag1.refs.agNummern, d.ag2.refs.agNummern], [['AG912'], []]);
  pdfAngabenSetzen({ ag2: { nummern: [], agNummern: ['AG902', 'unsinn', '#9001'] }, ag3: { nummern: [] }, ag1: { nummern: [], agNummern: ['AG912', 'AG919'] } }, { privatDir: dir, jetzt: JETZT });
  d = leseBelege(lieferbelegePfad(dir)).belege;
  assert.deepEqual(d.ag2.refs.agNummern, ['AG902'], 'nur gueltige Nummern');
  assert.deepEqual(d.ag3.refs.agNummern, [], 'keine Zuordnung erzwingen');
  assert.deepEqual(d.ag1.refs.agNummern, ['AG912', 'AG919'], 'Betreff und PDF zusammen, ohne Doppel');
});

test('AB-Abgleich: Schalter aus zeigt nichts, scharf haengt das Ergebnis neben "AB pruefen"; der Befehl schaltet nur sein Feld', async () => {
  const { setzeStatus, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const dir = privatMitAb({ menge: 3 });
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm4', orderIds: [O9003] }, { name: 'Test', rolle: 'inhaber' });
  setzeStatus(auftragsstatusPfad(dir), { orderId: O9003, lineItemId: 'gid://shopify/LineItem/3', status: 'bestellt', actor: 'Test', jetzt: new Date('2026-10-11T08:00:00Z') });
  const abPruefen = () => apiFuer(dir).einkaufBelege().abweichungen.find(a => a.art === 'ab_pruefen' && a.belegId === 'm4');
  assert.ok(abPruefen(), 'die Aufgabe "AB pruefen" gibt es ohnehin');
  assert.equal(abPruefen().befund, undefined);
  const datei = path.join(dir, 'lieferbelege', 'einstellungen.json');
  fs.writeFileSync(datei, JSON.stringify({ vermerke: 'scharf', glsMehrere: true }));
  const belege = (...arg) => spawnSync(process.execPath, [new URL('../../../operations/scripts/lieferbelege.mjs', import.meta.url).pathname, ...arg], { encoding: 'utf8', env: { ...process.env, TP_PRIVAT_DIR: dir } });
  assert.equal(belege('schalter', 'ab-abgleich', 'trocken').status, 2, 'nur aus oder scharf');
  assert.equal(belege('ab-abgleich', '--tage', '3650').status, 1, 'Abweichung');
  assert.equal(belege('schalter', 'ab-abgleich', 'scharf').status, 0);
  const { geaendertAm, ...rest } = JSON.parse(fs.readFileSync(datei, 'utf8'));
  assert.deepEqual(rest, { vermerke: 'scharf', glsMehrere: true, abAbgleich: true });
  const befund = abPruefen().befund;
  assert.equal(befund.stand, 'abweichung');
  assert.equal(befund.zeilen[0].art, 'abweichung');
  assert.match(befund.zeilen[0].text, /Menge weicht ab/);
  assert.ok(Array.isArray(befund.verglichen));
  assert.equal('auch' in befund, false, 'nur eine Bestellung auf der AB');
  // an der Bestellung sehen alle Rollen dasselbe Ergebnis, ohne Betraege
  for (const rolle of ['mitarbeiter', 'lesen']) {
    const seine = apiFuer(dir).einkaufBelege({ rolle, name: 'Test' }).abweichungen.find(a => a.art === 'ab_pruefen' && a.belegId === 'm4');
    assert.deepEqual(seine.befund, befund, rolle);
    assert.doesNotMatch(JSON.stringify(seine), /€|preis/i, rolle);
  }
  // Sammel-AB m4 fuer zwei Bestellungen: #9003 nennt die andere, denn der Befund gilt der ganzen AB.
  // #9001 zeigt ihre eigene, neuere AB m1 (je Bestellung nur die neueste) - ohne gelesenen Inhalt kein Befund.
  const O9001 = 'gid://shopify/Order/9001';
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm4', orderIds: [O9003, O9001] }, { name: 'Test', rolle: 'inhaber' });
  setzeStatus(auftragsstatusPfad(dir), { orderId: O9001, lineItemId: 'gid://shopify/LineItem/1', status: 'bestellt', actor: 'Test', jetzt: new Date('2026-10-11T08:00:00Z') });
  const sammel = apiFuer(dir).einkaufBelege().abweichungen.filter(x => x.art === 'ab_pruefen');
  assert.deepEqual(sammel.map(x => [x.orderName, x.belegId, x.befund?.auch ?? null]).sort(), [['#9001', 'm1', null], ['#9003', 'm4', ['#9001']]]);
  assert.equal(belege('schalter', 'still', 'trocken').status, 0);
  assert.equal(JSON.parse(fs.readFileSync(datei, 'utf8')).abAbgleich, true, 'ein anderer Schalter laesst ihn stehen');
  assert.equal(belege('schalter', 'ab-abgleich', 'aus').status, 0);
  assert.equal(abPruefen().befund, undefined);
});

test('AB-Abgleich: neueste AB ungelesen oder nicht pruefbar -> die aeltere Abweichung bleibt sichtbar; passt die neuere oder ist die aeltere erledigt, nicht', async () => {
  const { setzeStatus, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const ich = { name: 'Test', rolle: 'inhaber' };
  const dir = privatMitAb({ menge: 3 });
  uebernehmen([mail('m5', 'Auftragsbestätigung 4799 #9003', { datum: '2026-10-14T08:00:00Z' })], { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] });
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm4', orderIds: [O9003] }, ich);
  setzeStatus(auftragsstatusPfad(dir), { orderId: O9003, lineItemId: 'gid://shopify/LineItem/3', status: 'bestellt', actor: 'Test', jetzt: new Date('2026-10-11T08:00:00Z') });
  const lies = () => apiFuer(dir).einkaufBelege().abweichungen.find(a => a.art === 'ab_pruefen' && a.orderId === O9003);
  assert.deepEqual([lies().belegId, lies().befund, lies().aeltere], ['m5', undefined, undefined], 'Schalter aus');
  fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify({ abAbgleich: true }));
  const ungelesen = lies();
  assert.deepEqual([ungelesen.belegId, ungelesen.befund, ungelesen.aeltere.length, ungelesen.aeltere[0].belegId, ungelesen.aeltere[0].stand], ['m5', undefined, 1, 'm4', 'abweichung']);
  assert.equal(Date.parse(ungelesen.aeltere[0].datum), Date.parse('2026-10-12T08:00:00Z'));
  assert.match(ungelesen.aeltere[0].zeilen[0].text, /Menge weicht ab/);
  assert.doesNotMatch(JSON.stringify(ungelesen), /€|preis/i);
  const lesen = teil => pdfAngabenSetzen({ m5: { nummern: [], liefertermin: null, angaben: null, ab: { layout: 'vorgang', belegnummer: 'XX050/0002',
    positionen: [{ pos: '00500', artikel: 'TESTART0003', bezeichnung: 'Testware A', menge: 1, einheit: 'stk', masse: [], ...teil }] } } }, { privatDir: dir, jetzt: JETZT });
  // neuere gelesen, nennt aber nur etwas anderes: die alte Abweichung ist nicht geklaert
  lesen({ artikel: 'FREMD-77', bezeichnung: 'Unbekannt' });
  assert.deepEqual([lies().befund.stand, lies().aeltere?.[0].belegId], ['hinweis', 'm4']);
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'erledigt', mailId: 'm4', orderId: O9003 }, ich);
  assert.deepEqual([lies().befund.stand, lies().aeltere], ['hinweis', undefined], 'aeltere AB erledigt');
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'wieder_offen', mailId: 'm4' }, ich);
  assert.equal(lies().aeltere[0].belegId, 'm4');
  // neuere nennt dieselbe Position mit richtiger Menge: die aeltere ist ueberholt
  lesen({});
  assert.ok(lies().befund.verglichen.includes('Menge'));
  assert.equal(lies().aeltere, undefined);
  // neue Fassung mit derselben AB-Nummer ohne lesbare Positionen: die Warnung bleibt und nennt die neue Fassung
  pdfAngabenSetzen({ m5: { nummern: [], liefertermin: null, angaben: null, ab: { layout: 'vorgang', belegnummer: 'XX050/0001', positionen: [] } } }, { privatDir: dir, jetzt: JETZT });
  assert.deepEqual([lies().belegId, lies().befund, lies().aeltere?.map(x => [x.belegId, x.stand, Date.parse(x.neuereFassung)])], ['m5', undefined, [['m4', 'abweichung', Date.parse('2026-10-14T08:00:00Z')]]]);
});

test('Reiter Belege: nur Abweichungen stehen in Warnfarbe, ohne Ergebnis (Schalter aus) aendert sich nichts', async () => {
  globalThis.document ||= { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  const { abBefundHtml } = await import('../ansichten/einkauf/belege.mjs');
  assert.equal(abBefundHtml(undefined), '');
  const gemischt = abBefundHtml({ stand: 'abweichung', zeilen: [{ art: 'abweichung', text: 'Menge <weicht> ab' }, { art: 'hinweis', text: 'Hinweis' }, { art: 'offen', text: 'Farbe nicht prüfbar' }], verglichen: [], nichtVerglichen: [] });
  assert.equal(gemischt, '<div class="bl-warn">Menge &lt;weicht&gt; ab</div><div>Hinweis</div><div>Farbe nicht prüfbar</div>');
  const passt = teil => abBefundHtml({ stand: 'passt', zeilen: [], verglichen: ['Artikelname', 'Menge'], nichtVerglichen: [], ...teil });
  assert.match(passt(), /passend: Artikelname, Menge\. Alles andere/);
  assert.match(passt({ nichtVerglichen: ['Artikelnummer'] }), /passend: Artikelname, Menge\. Artikelnummer nicht verglichen\. Alles andere/);
});

test('AB-Abgleich: ohne eine einzige gepruefte AB endet der Befehl mit 2, nie mit "passt"', () => {
  const r = spawnSync(process.execPath, [new URL('../../../operations/scripts/lieferbelege.mjs', import.meta.url).pathname, 'ab-abgleich', '--tage', '3650'], { encoding: 'utf8', env: { ...process.env, TP_PRIVAT_DIR: privat() } });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /Keine einzige AB geprüft/);
});

test('AB-Abgleich im Server: falsche Liefer-Postleitzahl faellt auf, die Terminmeldung endet mit der Rechnung vom Versandtag', async () => {
  const { setzeStatus, leseAlle, schreibeAlle, setzeBelegvermerke, auftragsstatusPfad } = await import('../../../operations/lib/auftragsstatus.mjs');
  const dir = privatMitAb();
  const orders = path.join(dir, 'bestelluebersicht', 'orders.json');
  const daten = JSON.parse(fs.readFileSync(orders, 'utf8'));
  daten.orders.find(o => o.name === '#9003').shippingAddress = { name: 'Petra Probe', address1: 'Probeweg 1', zip: '01234', city: 'Musterstadt', countryCodeV2: 'DE' };
  fs.writeFileSync(orders, JSON.stringify(daten));
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'zuordnen', mailId: 'm4', orderIds: [O9003] }, { name: 'Test', rolle: 'inhaber' });
  const ablage = JSON.parse(fs.readFileSync(lieferbelegePfad(dir), 'utf8'));
  Object.assign(ablage.belege.m4, { liefertermin: '2026-12-01', pdf: { ...ablage.belege.m4.pdf, lieferPlz: ['01243'] } });
  fs.writeFileSync(lieferbelegePfad(dir), JSON.stringify(ablage));
  const f = auftragsstatusPfad(dir);
  const pos = { orderId: O9003, lineItemId: 'gid://shopify/LineItem/3' };
  setzeStatus(f, { ...pos, status: 'bestellt', ueber: 'kunde', actor: 'Test', jetzt: new Date('2026-10-11T08:00:00Z') });
  const alle = leseAlle(f);
  alle[`${pos.orderId}::${pos.lineItemId}`].beschaffung = { liefertermin: '2026-11-01' };
  schreibeAlle(f, alle);
  const meldungen = () => apiFuer(dir)._abAbgleich().befunde.find(b => b.belegId === 'm4').abweichungen;
  assert.deepEqual(meldungen().map(a => a.art), ['anschrift', 'termin']);
  assert.match(meldungen()[0].text, /AB nennt Postleitzahl 01243, in der Bestellung steht 01234/);
  assert.equal(setzeBelegvermerke(f, [{ ...pos, art: 'rechnung', belegId: 'r1', datum: '2026-10-14T08:00:00Z', amVersandtag: true }], { jetzt: JETZT }).gesetzt.length, 1);
  assert.deepEqual(meldungen().map(a => a.art), ['anschrift']);
  // Lieferweg weder vermerkt noch am Produkt: die fremde Postleitzahl ist dann nicht pruefbar, aber sie steht da
  const ohneWeg = leseAlle(f);
  delete ohneWeg[`${pos.orderId}::${pos.lineItemId}`].ueber;
  schreibeAlle(f, ohneWeg);
  assert.deepEqual(meldungen(), []);
  const api = apiFuer(dir);
  assert.match(api._abAbgleich().befunde.find(b => b.belegId === 'm4').offen[0].text, /Lieferanschrift nicht prüfbar: AB nennt Postleitzahl 01243, der Lieferweg ist nicht vermerkt/);
  // Vermerk "ueber uns", aber die AB nennt die Adresse des Kunden
  ohneWeg[`${pos.orderId}::${pos.lineItemId}`].ueber = 'laden';
  schreibeAlle(f, ohneWeg);
  ablage.belege.m4.pdf.lieferPlz = ['01234'];
  fs.writeFileSync(lieferbelegePfad(dir), JSON.stringify(ablage));
  assert.match(meldungen()[0]?.text ?? '', /Postleitzahl 01234 des Kunden/);
});

// --- Storno ohne Bestellung (24.12.2026) ------------------------------------------------------

test('Storno ohne Bestellung: sichtbar mit Datum, Lieferant, Betreff, abhakbar ueber den vorhandenen Weg; "kein Shop" und Erledigtes nicht', async () => {
  globalThis.document ||= { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  const { stornoOhneBestellungHtml, belege } = await import('../ansichten/einkauf/belege.mjs');
  const { state } = await import('../kern/zustand.mjs');
  const { stornosOhneBestellung } = await import('../lib/lieferbelege.mjs');
  const ich = { name: 'Test', rolle: 'mitarbeiter' };
  const dir = privat();
  const s = (id, betreff, datum, teil = {}) => mail(id, betreff, { datum, text: 'Der Artikel ist leider nicht mehr lieferbar.', ...teil });
  uebernehmen([s('s1', 'Stornierung <Probe> 4811', '2026-08-01T08:00:00Z'), s('s2', 'Stornierung 4812', '2026-10-14T08:00:00Z'), s('s3', 'Stornierung 4813 #9001', '2026-10-15T08:00:00Z')],
    { privatDir: dir, jetzt: JETZT, lieferantenDomains: ['lieferant-a.example'] });
  const lies = () => apiFuer(dir).einkaufBelege(ich);
  const ids = () => stornosOhneBestellung(lies()).map(b => b.id);
  assert.deepEqual(ids(), ['s2', 's1'], 'neueste zuerst, ohne Altersgrenze; s3 steht an ihrer Bestellung');
  const vorher = state.session;
  try {
    belege.daten = lies();
    const html = stornoOhneBestellungHtml();
    assert.match(html, /Storno ohne Bestellung <span[^>]*>· 2</);
    assert.match(html, /14\.10\.2026 · [^<]+</);
    assert.match(html, /„Stornierung &lt;Probe&gt; 4811“/);
    assert.match(html, /data-bl-erledigt="s1" data-bl-frage="Storno von [^"]*keine Nachricht raus\. Zurücknehmen geht im Control Center nicht\.">Storno erledigt</);
    assert.match(html, /storniert oder kann nicht liefern – Ware oder Muster/, 'stimmt auch fuer Muster-Absagen');
    assert.doesNotMatch(html, /data-bl-order|data-bl-erledigt="s3"/);
    state.session = { benutzer: { rolle: 'lesen' } };
    assert.doesNotMatch(stornoOhneBestellungHtml(), /data-bl-erledigt/, 'Rolle lesen');
  } finally { state.session = vorher; belege.daten = null; }
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'erledigt', mailId: 's1' }, ich);
  assert.deepEqual(ids(), ['s2']);
  assert.ok(lies().abweichungen.some(a => a.art === 'storno' && a.belegId === 's3'), 'das Storno der Bestellung bleibt offen');
  apiFuer(dir).einkaufBelegSetzen({ aktion: 'kein_shop', mailId: 's2' }, ich);
  assert.deepEqual(ids(), []);
  assert.equal(stornoOhneBestellungHtml(lies()), '');
  assert.deepEqual(stornosOhneBestellung({ verfuegbar: false }), []);
  const b = (id, datum) => ({ id, datum, art: 'storno', zuordnung: { stufe: 'keine' } });
  assert.deepEqual(stornosOhneBestellung({ verfuegbar: true, belege: [b('a', '2026-10-01'), b('b', '2026-10-03'), b('c', '2026-10-02')] }).map(x => x.id), ['b', 'c', 'a']);
});

test('Klick "Storno erledigt": erst die Rueckfrage, bei Nein geht nichts raus, bei Ja genau die Aktion "erledigt"', async () => {
  globalThis.document ||= { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  const { einkaufKlickBelege, belege } = await import('../ansichten/einkauf/belege.mjs');
  const alt = { window: globalThis.window, fetch: globalThis.fetch };
  const fragen = [];
  const raus = [];
  let antwort = false;
  try {
    globalThis.window = { confirm: (t) => { fragen.push(t); return antwort; } };
    // die Antwort bleibt aus: geprueft wird nur, was der Klick abschickt
    globalThis.fetch = (url, opt) => { raus.push([url, opt.method, JSON.parse(opt.body)]); return new Promise(() => {}); };
    belege.daten = { verfuegbar: true, belege: [{ id: 's1', art: 'storno', zuordnung: { stufe: 'keine', orderIds: [] } }] };
    const klick = (dataset) => { const k = { dataset, disabled: false }; assert.equal(einkaufKlickBelege({ target: { closest: () => k } }), true); return k; };
    assert.equal(klick({ blErledigt: 's1', blFrage: 'Wirklich?' }).disabled, false);
    assert.deepEqual([fragen, raus], [['Wirklich?'], []]);
    antwort = true;
    assert.equal(klick({ blErledigt: 's1', blFrage: 'Wirklich?' }).disabled, true, 'waehrend des Speicherns gesperrt');
    klick({ blErledigt: 's1', blOrder: 'o1', blFrage: 'Wirklich?' });
    assert.deepEqual(raus, [['/api/einkauf/belege', 'POST', { aktion: 'erledigt', mailId: 's1' }], ['/api/einkauf/belege', 'POST', { aktion: 'erledigt', mailId: 's1', orderId: 'o1' }]]);
  } finally { belege.daten = null; for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; } }
});
