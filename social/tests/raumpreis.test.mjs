// Raumpreis nach Lexware-Regeln (Auftrag 22.12.2026): Material und Grobreinigung immer dabei, immer der
// guenstigste Weg fuer den Kunden, nie unter dem Preis, den das Angebot im Laden ergibt.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { autoFreigabeMoeglich } from '../lib/freigabe.mjs';
import { pruefeBeitragLive } from '../lib/live-pruefung.mjs';
import { guenstigsterRaumpreis, ladeLexwarePreise, ladeServicePreise, leseRaum, raumpreis, RaumpreisFehler, raumpreisText } from '../lib/raumpreis.mjs';
import { erstelleRaumpreis, raumbilderMitFarbe, raumpreisKandidaten } from '../lib/raumpreis-entwurf.mjs';
import { pruefeText } from '../lib/texte.mjs';
import { erstelleEntwurf } from '../lib/werkstatt.mjs';
import { feedProdukt, scheinRendern, scheinShop, testDb, tmpDir } from './_hilfe.mjs';

const JETZT = new Date('2026-12-22T08:00:00Z');
const artikel = (id, articleNumber, unitName, netPrice, title = articleNumber) => ({ id, articleNumber, title, type: 'SERVICE', unitName, archived: false, price: { leadingPrice: 'NET', netPrice, grossPrice: Math.round(netPrice * 119) / 100, taxRate: 19 } });
const LEXWARE = { exportDate: '2026-12-22', source: 'Test', articles: [
  artikel('70649a4b-d17a-47df-b6e4-b8858389b08d', 'MG-010', 'Pauschal', 59), artikel('b24809c7-49b4-40d0-bdc0-e3bd5ed3f9a6', 'FA-010', 'Anfahrt', 59, 'An- und Abfahrt'),
  artikel('227b5e3c-ef35-416b-833c-c99931daf72b', 'TB-080', 'm²', 9.95), artikel('c75ac3e0-7c50-4b37-b480-fa72191db72b', 'PVC-010', 'm²', 9.95),
  artikel('a8cdfc6b-e55b-4859-8098-1818210a7e67', 'AK-010', 'Angebot', 0),
] };
const SERVICE = { schwelle: 649, radiusKm: 15, loseM2: 8.95, loseMindest: 129, anfahrt: 39 };
const Q = { lexware: LEXWARE, service: SERVICE };
const teppich = (preisM2, rollenbreiteM = 4, extra = {}) => ({ typ: 'Teppichboden', preisM2, rollenbreiteM, reduziert: false, ...extra });
const rechne = (raum, boden, extra = {}) => raumpreis({ raum: leseRaum(raum), boden, ...Q, jetzt: JETZT, ...extra });

test('Ab 649 € Boden: Zuschnitt mit 10 cm Zugabe plus Material und Grobreinigung, sonst nichts', () => {
  const e = rechne('4x6,5', teppich(25.9));
  assert.deepEqual(e.zuschnitt, { breiteM: 4, laengeM: 6.6, flaeche: 26.4 });
  assert.equal(e.boden, 683.76); assert.equal(e.materialReinigung, 70.21);
  assert.equal(e.preis, 754, '753,97 € auf volle Euro aufgerundet'); assert.equal(e.aufgefuelltM, 0);
});

test('Knapp darunter wird auf 649 € aufgefuellt statt Verlegung und Anfahrt zu berechnen', () => {
  const e = rechne('4x5', teppich(30.5));
  assert.equal(e.bodenGenau, 622.2);
  assert.ok(e.boden >= 649 && e.boden < 651, `Boden ${e.boden}`); assert.equal(e.preis, 720);
  assert.ok(e.aufgefuelltM > 0 && e.einzeln > 780, 'einzeln waeren es 622,20 + 179 + 39');
});

test('Trifft der Zuschnitt die Grenze genau, kommt kein Zentimeter dazu', () => {
  const e = rechne('4x4,8', teppich(32.45));   // 4,90 m noetig, 5,00 m sind genau 649,00 €
  assert.equal(e.boden, 649); assert.equal(e.zuschnitt.laengeM, 5);
});

test('Kein Raumpreis, wo der einzelne Weg guenstiger ist, bei reduzierter Ware und mit Naht', () => {
  assert.throws(() => rechne('4x5', teppich(19.9)), e => e instanceof RaumpreisFehler && /günstiger/.test(e.message) && e.einzeln < 720);
  assert.throws(() => rechne('4x6,5', teppich(25.9, 4, { reduziert: true })), /Reduzierte Ware/);
  assert.throws(() => rechne('5x6', teppich(40)), /breiter als Rolle/);
  assert.throws(() => rechne('4x5', { ...teppich(40), typ: 'Klickvinyl' }), /nur für Teppichboden/);
  assert.throws(() => rechne('4x6,5', teppich(25.9), { service: { ...SERVICE, schwelle: 699 } }), /verschiedene Grenzen/);
});

test('Vinyl von der Rolle: im Winter keiner (Vorab-Anlieferung wird berechnet), im Sommer schon', () => {
  const vinyl = { ...teppich(25.9), typ: 'Vinyl von der Rolle' };
  assert.throws(() => rechne('4x6,5', vinyl), /Kälte/);
  assert.equal(rechne('4x6,5', vinyl, { jetzt: new Date('2027-06-10T08:00:00Z') }).preis, 754);
});

test('Der Raumpreis liegt nie unter dem Lexware-Angebot und nie ueber dem einzelnen Weg', () => {
  for (let cent = 1500; cent <= 9000; cent += 137) for (const raum of ['3x4', '4x5', '3,5x4,2', '4x7']) {
    let e; try { e = rechne(raum, teppich(cent / 100)); } catch (f) { assert.ok(f instanceof RaumpreisFehler); continue; }
    const lexware = Math.round(Math.round(e.zuschnitt.flaeche * Math.round(cent / 1.19) ) + 5900) * 1.19 / 100;
    assert.ok(e.preis >= lexware - 0.02, `${raum} ${cent}: ${e.preis} < ${lexware}`);
    assert.ok(e.preis <= e.einzeln, `${raum} ${cent}`); assert.ok(e.boden >= 649);
  }
});

test('Alle Rollenbreiten einer Farbe zaehlen: gibt es einen guenstigeren einzelnen Weg, wird nichts gezeigt', () => {
  const nimm = (raum, ...boeden) => guenstigsterRaumpreis({ raum: leseRaum(raum), boeden, ...Q, jetzt: JETZT });
  assert.throws(() => nimm('4x6', teppich(16.49, 4), teppich(16.49, 5)), /günstiger/, 'Gerbera: 5-m-Rolle aufgefuellt 721 €, 4-m-Rolle einzeln 656 €');
  assert.equal(nimm('4x6,5', teppich(25.9, 5), teppich(25.9, 4)).boden.rollenbreiteM, 4, 'sonst die Rolle mit dem kleineren Zuschnitt');
  assert.throws(() => nimm('4x6', teppich(27.9, 5), teppich(12.9, 4, { reduziert: true })), /andere Rollenbreite.*günstiger/, 'reduzierte 4-m-Rolle mit einzelner Verlegung schlaegt den Raumpreis');
  assert.equal(nimm('4x6,5', teppich(25.9, 4), teppich(25.9, 5, { reduziert: true })).boden.rollenbreiteM, 4, 'reduziert, aber nicht guenstiger: bleibt');
});

test('Preisquellen: alter oder fehlender Lexware-Stand bricht ab, Servicepreise kommen aus dem Theme', (t) => {
  const dir = tmpDir(t); const schreibe = d => fs.writeFileSync(path.join(dir, 'lexware-preise.json'), JSON.stringify({ ...LEXWARE, exportDate: d }));
  assert.throws(() => ladeLexwarePreise({ dir, jetzt: JETZT }), /fehlt/);
  schreibe('2026-10-01'); assert.throws(() => ladeLexwarePreise({ dir, jetzt: JETZT }), /älter als/);
  schreibe('2026-12-01'); assert.equal(ladeLexwarePreise({ dir, jetzt: JETZT }).articles.length, 5);
  const s = ladeServicePreise();
  assert.equal(s.schwelle, 649); assert.equal(s.radiusKm, 15); assert.ok(s.loseM2 > 0 && s.loseMindest > s.anfahrt);
});

test('Raum einlesen; der Text besteht die Textregeln und nennt den Rechenweg', () => {
  assert.deepEqual(leseRaum('4,00 x 5,5 m', 'Flur'), { breiteM: 4, laengeM: 5.5, name: 'Flur' });
  assert.throws(() => leseRaum('gross'), /--raum 4x5/); assert.throws(() => leseRaum(true), RaumpreisFehler);
  const raum = leseRaum('4x5', 'Schlafzimmer');
  const text = raumpreisText({ raum, ergebnis: rechne('4x5', teppich(30.5)), titel: 'Muster Teppichboden, Sand', preisM2: 30.5 });
  assert.deepEqual(pruefeText(text).fehler, []);
  assert.match(text, /622,20 €/); assert.match(text, /70,21 € für Kleinmaterial und Grobreinigung/);
  assert.equal(/kostenlos|alles inklusive/i.test(text), false);
});

// --- Entwurf und Nachrechnung ---------------------------------------------------

const bild = (name, variant_ids = []) => ({ src: `https://cdn.shopify.com/s/files/1/x/${name}.jpg?v=1`, width: 2400, height: 1800, alt: null, variant_ids });
const FEED = feedProdukt({
  title: 'Muster Teppichboden 400cm', handle: 'muster-teppichboden', product_type: 'Teppichboden', tags: [],
  options: [{ name: 'Farbe', position: 1, values: ['Sand (1)', 'Sand Hell (2)'] }, { name: 'Breite', position: 2, values: ['400 cm'] }],
  images: [bild('muster-teppichboden-sand-hell-raumbild')],
  variants: [{ id: 1, title: 'Sand (1) / 400 cm', option1: 'Sand (1)', price: '45.00', compare_at_price: null, available: true }, { id: 2, title: 'Sand Hell (2) / 400 cm', option1: 'Sand Hell (2)', price: '30.50', compare_at_price: null, available: true }],
});
const variante = (id, breite, price, extra = {}) => ({ id, title: `Sand Hell (2) / ${breite} cm`, option1: 'Sand Hell (2)', price, compare_at_price: null, available: true, ...extra });
const shop = (cent, { variante: v = {}, dazu = [] } = {}) => scheinShop({ 'muster-teppichboden': { preis: cent, farben: ['Sand (1)', 'Sand Hell (2)'], varianten: [variante(2, 400, cent, v), { ...variante(1, 400, 1000), option1: 'Sand (1)' }, ...dazu] } });

test('Die berechnete Farbe ist die auf dem Raumbild; ohne klare Farbe kein Beitrag', () => {
  const [b] = raumbilderMitFarbe(FEED);
  assert.equal(b.farbe, 'Sand Hell (2)', '"Sand" steckt auch im Dateinamen, zaehlt aber nicht');
  assert.deepEqual(raumbilderMitFarbe({ ...FEED, images: [bild('muster-raumbild')] }), []);
  // Gleicher Name, zwei Nummern: nur die Nummer im Dateinamen entscheidet.
  const zwei = name => raumbilderMitFarbe({ ...FEED, images: [bild(name)], variants: ['Sand (1)', 'Sand (123)'].map((option1, i) => ({ id: i + 1, title: `${option1} / 400 cm`, option1, price: '30.50', compare_at_price: null, available: true })) }).map(x => x.farbe);
  for (const name of ['muster-teppichboden-sand-raumbild', 'muster-teppichboden-sand-raumbild-1']) assert.deepEqual(zwei(name), [], 'mehrdeutig: kein Beitrag');
  assert.deepEqual(zwei('muster-teppichboden-sand-123-raumbild'), ['Sand (123)']); assert.deepEqual(zwei('muster-teppichboden-sand-1-raumbild'), ['Sand (1)']);
  const k = raumpreisKandidaten({ feed: [FEED, { ...FEED, tags: ['auslauf'] }], raum: leseRaum('4x5'), jetzt: JETZT, quellen: Q });
  assert.deepEqual(k.map(x => [x.farbe, x.preis]), [['Sand Hell (2)', 720]]);
});

test('Entwurf: wartet auf einen Menschen und wird vor dem Posten neu gerechnet', async (t) => {
  const db = testDb(t, () => JETZT); const dir = tmpDir(t);
  const r = await erstelleRaumpreis(db, { feed: FEED, raum: leseRaum('4x5', 'Schlafzimmer') }, { rendere: scheinRendern, dir, env: { SOCIAL_AUTO_FREIGABE: '2' }, jetzt: JETZT, quellen: Q, holen: shop(3050).holen });
  const beitrag = r.beitraege[0]; const inhalt = db.inhalt(r.inhaltId);
  assert.equal(beitrag.status, 'FREIGABE'); assert.equal(beitrag.medien[0].raumpreis, '720 €'); assert.equal(beitrag.medien[0].preis, '30,50 €/m²');
  assert.equal(autoFreigabeMoeglich({ beitrag, inhalt, medien: [] }, { SOCIAL_AUTO_FREIGABE: '2' }), false);
  const live = async (s, extra = {}) => (await pruefeBeitragLive({ beitrag: { ...beitrag, ...extra }, inhalt }, { holen: s.holen, pauseMs: 0, jetzt: JETZT, raumpreisQuellen: Q })).sperren;
  assert.deepEqual(await live(shop(3050)), []);
  assert.match((await live(shop(3490))).join(), /gerechnet sind es jetzt 783 €/, 'teurer geworden');
  assert.match((await live(shop(1990))).join(), /günstiger/);
  assert.match((await live(shop(3050, { variante: { compare_at_price: 3990 } }))).join(), /Reduzierte Ware/);
  assert.match((await live(shop(3050, { variante: { available: false } }))).join(), /nicht mehr bestellbar/);
  // Wieder lieferbar, aber beim Entwurf nicht dabei: die 5-m-Rolle ist jetzt billiger - einzeln waere guenstiger.
  assert.match((await live(shop(3050, { dazu: [variante(3, 500, 1500)] }))).join(), /günstiger/);
  // Gleicher Gesamtpreis, aber eine andere Rolle: Zuschnitt und Quadratmeterpreis im Bild stimmen nicht mehr.
  const gewechselt = (await live(shop(3050, { variante: { available: false }, dazu: [variante(3, 500, 3166)] }))).join();
  assert.equal(/Raumpreis im Bild/.test(gewechselt), false, 'die Summe ist mit 720 € dieselbe'); assert.match(gewechselt, /Zuschnitt im Bild/); assert.match(gewechselt, /Quadratmeterpreis im Bild 30,50/);
  assert.match((await live(shop(3050), { text: `${beitrag.text}\n\nJetzt nur 599 €.` })).join(), /599 €.*passt nicht/);
});

test('Zeigt das erste Raumbild eine Farbe ohne Raumpreis, nimmt der Entwurf dieselbe wie die Kandidatenliste', async (t) => {
  const feed = { ...FEED, images: [bild('muster-teppichboden-sand-1-raumbild', [1]), bild('muster-teppichboden-sand-hell-raumbild', [2])], variants: [{ ...FEED.variants[0], price: '10.00' }, FEED.variants[1]] };
  const raum = leseRaum('4x5', 'Schlafzimmer');
  const [k] = raumpreisKandidaten({ feed: [feed], raum, jetzt: JETZT, quellen: Q });
  const opt = { rendere: scheinRendern, dir: tmpDir(t), env: {}, jetzt: JETZT, quellen: Q, holen: shop(3050).holen };
  const db = testDb(t, () => JETZT);
  const r = await erstelleRaumpreis(db, { feed, raum }, opt);
  assert.equal(k.farbe, 'Sand Hell (2)'); assert.equal(db.inhalt(r.inhaltId).daten.farbe, k.farbe);
  await assert.rejects(erstelleRaumpreis(db, { feed, raum, farbe: 'Sand' }, opt), /günstiger/, 'ausdruecklich gewaehlte Farbe wird nicht still getauscht');
});

test('Ein Gesamtpreis laesst sich nicht von Hand in einen Bauplan schreiben', async (t) => {
  const db = testDb(t, () => JETZT); const opt = { rendere: scheinRendern, dir: tmpDir(t), env: { SOCIAL_AUTO_FREIGABE: '2' } };
  const daten = { bild: { quelle: 'https://cdn.shopify.com/a.jpg' }, kicker: 'Wohnzimmer', raumpreis: '199 €', titel: 'x', fuss: '' };
  const text = 'Ein ruhiger Boden für Wohnzimmer und Flur. Muster bekommen Sie kostenlos über den Shop.';
  const { id } = db.inhaltAnlegen({ quelle: 'shopify', typ: 'raumidee', titel: 'x', produkt_handle: 'muster-teppichboden', einwilligung: true, daten: { produkte: ['muster-teppichboden'] } });
  for (const vorlage of ['raumpreis', 'produkt']) await assert.rejects(erstelleEntwurf(db, { inhaltId: id, format: 'story', text, folien: [{ vorlage, daten }] }, opt), /nur der Befehl raumpreis/);
  const r = await erstelleRaumpreis(db, { feed: FEED, raum: leseRaum('4x5', 'Flur') }, { ...opt, jetzt: JETZT, quellen: Q, holen: shop(3050).holen });
  await assert.rejects(erstelleEntwurf(db, { inhaltId: r.inhaltId, format: 'story', text, folien: [{ vorlage: 'raumpreis', daten }] }, opt), /nur der Befehl raumpreis/, 'auch nicht mit falschem Betrag');
});
