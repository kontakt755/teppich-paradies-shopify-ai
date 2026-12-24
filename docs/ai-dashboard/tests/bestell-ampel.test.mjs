/**
 * Bestell-Ampel (Kunden > Bestellungen, Benutzer 04.12.2026): eine Farbe, ein Grund und ein Handgriff je
 * Bestellung. Regel: bestellAmpel() in lib/shop-bestellarbeit.mjs, Rangfolge und Lieferzeit in lib/ampel.mjs,
 * Einhaengepunkt fuer andere Module: lib/bestell-zusatzgruende.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestellzeile } from '../../../operations/lib/bestellliste.mjs';
import { bestellAmpel, handgriffText, hakenUeberfaellig, hakenOhneVersandTage } from '../lib/shop-bestellarbeit.mjs';
import { warteAmpel, warteTitel, schwellenFuerLieferzeit, dringendsterGrund, WARTESCHWELLEN } from '../lib/ampel.mjs';
import { sortiereNachAmpel } from '../lib/kunden-bestellgruppen.mjs';
import { ZUSATZGRUENDE, zusatzGruende } from '../lib/bestell-zusatzgruende.mjs';

const JETZT = Date.parse('2026-12-04T11:00:00Z');
const tag = n => new Date(JETZT - n * 864e5).toISOString();
const wp = (lineItemId, extra = {}) => ({ lineItemId, istMuster: false, menge: 1, lieferant: 'A', route: 'SUPPLIER_TO_TP',
  titel: 'Teppich', farbe: 'Rot', grosshaendlerId: 'TEST-ARTIKEL', bestellmenge: { menge: 1, einheit: 'stk' }, ...extra });
function zeile(id, positionen, status = {}, extra = {}, auftragExtra = {}) {
  const a = { id, name: `#TEST-${id}`, datum: tag(20), offen: true, bezahlt: 'PAID', erfuellt: 'UNFULFILLED',
    ampel: 'gruen', checks: {}, positionen, details: { kunde: { name: `Testkunde ${id}` }, tags: [] }, ...auftragExtra };
  const statusAlle = Object.fromEntries(Object.entries(status).map(([k, v]) => [`${id}::${k}`, v]));
  return { ...bestellzeile(a, { statusAlle }), ...extra };
}
const ampel = (z, opt = {}) => bestellAmpel(z, { jetzt: JETZT, ...opt });
const kurz = a => [a.stufe, a.grund];

test('Rot: Liefertermin vorbei, Einkauf ungeklaert, Storno, 14 Tage beim Lieferanten, Ware liegt 7 Tage', () => {
  const termin = ampel(zeile('T', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(3), beschaffung: { liefertermin: '2026-12-01' } } }));
  assert.deepEqual(kurz(termin), ['rot', 'termin']);
  assert.equal(termin.wort, 'Termin 01.12. vorbei');
  assert.equal(handgriffText(termin), 'Lieferanten anrufen · heute');

  const block = ampel(zeile('B', [wp('a', { grosshaendlerId: 'UNGEKLAERT' })]));
  assert.deepEqual([...kurz(block), block.wort], ['rot', 'blockiert', 'Einkauf ungeklärt']);

  const wartet = zeile('S', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(2) } });
  assert.equal(ampel(wartet).stufe, null, 'ohne Storno ruhig');
  assert.equal(ampel(wartet, { stornos: new Set() }).stufe, null);
  assert.deepEqual(kurz(ampel(wartet, { stornos: new Set(['S']) })), ['rot', 'storno']);

  const alt = ampel(zeile('U', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(14) } }));
  assert.deepEqual([...kurz(alt), alt.wort], ['rot', 'ueberfaellig', 'Überfällig · 14 Tage beim Lieferanten']);

  const liegt = ampel(zeile('L', [wp('a')], { a: { status: 'geliefert', bestelltAm: tag(15), geliefertAm: tag(7) } }));
  assert.deepEqual([...kurz(liegt), liegt.wort], ['rot', 'liegt', 'Liegt seit 7 Tagen hier']);
  // Ware, die ueber uns zum Kunden geht: derselbe Schritt wie "Von uns abschicken".
  assert.equal(handgriffText(liegt), 'Eingetroffen – noch packen · heute');
});

test('Offenes Storno bleibt rot, auch wenn die Bestellung abgehakt oder abgeschlossen ist - sonst zaehlt "Heute" etwas, das niemand findet', () => {
  const stornos = new Set(['S']);
  const status = { a: { status: 'bestellt', bestelltAm: tag(2) } };
  const faelle = { versendet: { fulfillmentstatus: 'FULFILLED' }, 'frisch abgehakt': { abgehakt: { zeit: tag(1), von: 'Test' } }, 'lange abgehakt': { abgehakt: { zeit: tag(9), von: 'Test' } } };
  for (const [name, extra] of Object.entries(faelle)) {
    const z = zeile('S', [wp('a')], status, extra);
    assert.notEqual(ampel(z).stufe, 'rot', name);
    assert.deepEqual([...kurz(ampel(z, { stornos })), handgriffText(ampel(z, { stornos }))], ['rot', 'storno', 'Storno-Mail lesen, Kunde informieren · heute'], name);
  }
  // reine Musterbestellung: der Haken wird dort eigens geprueft
  for (const n of [1, 9]) assert.deepEqual(kurz(ampel(zeile('S', [wp('m', { istMuster: true })], {}, { abgehakt: { zeit: tag(n), von: 'Test' } }), { stornos })), ['rot', 'storno'], `Muster, vor ${n} Tagen abgehakt`);
  for (const extra of [{ storniert: true }, { testbestellung: true }]) assert.equal(ampel(zeile('S', [wp('a')], status, extra), { stornos }).stufe, null, JSON.stringify(extra));
});

test('Gelb: bezahlt und nicht bestellt, Ware eingetroffen, 7 bis 13 Tage beim Lieferanten', () => {
  const neu = ampel(zeile('N', [wp('a')]));
  assert.deepEqual([...kurz(neu), neu.wort, handgriffText(neu)], ['gelb', 'bestellen', 'Noch nicht bestellt', 'Beim Lieferanten bestellen · heute']);
  const da = ampel(zeile('D', [wp('a')], { a: { status: 'geliefert', bestelltAm: tag(9), geliefertAm: tag(6) } }));
  assert.deepEqual([...kurz(da), da.wort, da.handgriff], ['gelb', 'eingetroffen', 'Ware eingetroffen', 'Eingetroffen – noch packen']);
  for (const n of [7, 13]) {
    const a = ampel(zeile('H', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(n) } }));
    assert.deepEqual([...kurz(a), a.handgriff], ['gelb', 'nachhaken', 'Beim Lieferanten nachfragen'], `${n} Tage`);
  }
});

test('Ruhig: bestellt im Zeitrahmen, unbezahlt unter Frist, Test, storniert, versendet', () => {
  assert.equal(ampel(zeile('R', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(6) } })).stufe, null);
  const offen = zeile('Z', [wp('a')], {}, {}, { bezahlt: 'PENDING', datum: tag(3) });
  assert.deepEqual([ampel(offen).stufe, ampel(offen).wort], [null, 'Wartet auf Zahlung'], 'unbezahlt wird nicht bestellt');
  const lange = ampel(zeile('Z2', [wp('a')], {}, {}, { bezahlt: 'PENDING', datum: tag(8) }));
  assert.deepEqual([...kurz(lange), lange.wort], ['gelb', 'zahlung', 'Zahlung offen · 8 Tage']);
  assert.equal(ampel(zeile('X', [wp('a')], {}, { testbestellung: true })).stufe, null);
  assert.equal(ampel(zeile('Y', [wp('a')], {}, { storniert: true })).stufe, null);
  assert.equal(ampel(zeile('V', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(20) } }, {}, { erfuellt: 'FULFILLED', offen: false })).stufe, null);
});

test('Die dringendste Position bestimmt die Farbe der Bestellung', () => {
  const z = zeile('M', [wp('a'), wp('b'), wp('c')], {
    a: { status: 'bestellt', bestelltAm: tag(3) }, b: { status: 'bestellt', bestelltAm: tag(9) }, c: { status: 'bestellt', bestelltAm: tag(16) } });
  const a = ampel(z);
  assert.deepEqual([...kurz(a), a.tage], ['rot', 'ueberfaellig', 16]);
  assert.deepEqual(a.gruende.map(g => g.grund).sort(), ['nachhaken', 'ueberfaellig']);
});

test('Kein falsches Rot: Massprüfung offen, vereinbarter Termin, Kunde informiert, Teillieferung', () => {
  const mass = ampel(zeile('MA', [wp('a', { bestellmenge: { menge: 'UNGEKLAERT' }, masspruefung: { status: 'offen' } })]));
  assert.deepEqual([...kurz(mass), mass.wort], ['gelb', 'mass', 'Maß prüfen'], 'erst messen, dann bestellen');
  const menge = ampel(zeile('ME', [wp('a', { bestellmenge: { menge: 'UNGEKLAERT' } })]));
  assert.deepEqual(kurz(menge), ['rot', 'blockiert'], 'ohne Massprüfung bleibt eine fehlende Menge rot');

  const liegtLange = { a: { status: 'geliefert', bestelltAm: tag(20), geliefertAm: tag(10) } };
  const abholung = ampel(zeile('AB', [wp('a')], liegtLange, { kundentermin: '2026-12-09' }));
  assert.deepEqual([abholung.stufe, abholung.wort], [null, 'Termin 09.12.'], 'vereinbarte Abholung ist nicht ueberfaellig');
  assert.deepEqual(kurz(ampel(zeile('AB2', [wp('a')], liegtLange, { kundentermin: '2026-11-30' }))), ['rot', 'liegt'], 'ein verstrichener Termin schuetzt nicht');

  const informiert = ampel(zeile('KI', [wp('a')], liegtLange, { verlauf: [{ schritt: 'kunde_informiert', am: tag(2) }] }));
  assert.deepEqual(kurz(informiert), ['gelb', 'eingetroffen'], 'die 7 Tage zaehlen ab der Information');

  const teil = ampel(zeile('TL', [wp('a'), wp('b')], { a: { status: 'geliefert', bestelltAm: tag(12), geliefertAm: tag(9) }, b: { status: 'bestellt', bestelltAm: tag(5) } }));
  assert.equal(teil.stufe, null, 'eine Teillieferung wartet auf den Rest');
});

test('Von Hand abgehakt: 7 Tage ruhig, danach gelb zurueck - ausser der Versand ist gebucht', () => {
  const frisch = zeile('F', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(3) } }, { abgehakt: { zeit: tag(6) } });
  assert.equal(hakenOhneVersandTage(frisch, JETZT), 6);
  assert.equal(hakenUeberfaellig(frisch, JETZT), false);
  assert.deepEqual([ampel(frisch).stufe, ampel(frisch).wort], [null, 'Von Hand abgehakt']);
  const alt = { ...frisch, abgehakt: { zeit: tag(7) } };
  assert.equal(hakenUeberfaellig(alt, JETZT), true);
  assert.deepEqual([...kurz(ampel(alt)), ampel(alt).handgriff], ['gelb', 'haken', 'Versand prüfen und in Shopify buchen']);
  assert.equal(hakenUeberfaellig({ ...alt, fulfillmentstatus: 'FULFILLED' }, JETZT), false);
  assert.equal(hakenUeberfaellig({ ...alt, archiviert: true }, JETZT), false);
});

test('Lieferzeit je Lieferant ersetzt 7/14, leere Stammdaten aendern nichts', () => {
  assert.equal(schwellenFuerLieferzeit(null), null);
  assert.equal(schwellenFuerLieferzeit(''), null);
  assert.equal(schwellenFuerLieferzeit(0), null);
  assert.deepEqual({ ...schwellenFuerLieferzeit(5) }, { ...WARTESCHWELLEN }, '5 Werktage sind die bisherigen 7/14');
  assert.deepEqual({ ...schwellenFuerLieferzeit(15) }, { nachhakenTage: 21, problemTage: 28 });
  const e = { status: 'bestellt', bestelltAm: tag(16) };
  assert.equal(warteAmpel(e, { jetzt: JETZT }).stufe, 'rot');
  assert.equal(warteAmpel(e, { jetzt: JETZT, lieferzeitWerktage: 15 }).stufe, null, '16 Tage bei 3 Wochen Lieferzeit sind im Plan');
  const spaet = warteAmpel({ status: 'bestellt', bestelltAm: tag(22) }, { jetzt: JETZT, lieferzeitWerktage: 15 });
  assert.equal(spaet.stufe, 'gelb');
  assert.match(warteTitel(spaet), /ab 21 Tagen nachhaken/);
  assert.equal(warteAmpel({ status: 'geliefert', geliefertAm: tag(8) }, { jetzt: JETZT, lieferzeitWerktage: 15 }).stufe, 'gelb', 'was bei uns liegt, zaehlt wie bisher');
  // In der Bestell-Ampel je Lieferant.
  const z = zeile('LZ', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(16) } });
  assert.equal(ampel(z).stufe, 'rot');
  assert.equal(ampel(z, { lieferzeitFuer: id => (id === 'A' ? 15 : null) }).stufe, null);
  assert.equal(ampel(z, { lieferzeitFuer: () => null }).stufe, 'rot');
});

test('Zusatzgruende: fehlen die Felder, passiert nichts; sind sie da, wird die Bestellung gelb', () => {
  const z = zeile('ZG', [wp('a')], { a: { status: 'bestellt', bestelltAm: tag(2) } });
  assert.deepEqual(zusatzGruende(z), []);
  assert.equal(ampel(z).stufe, null);
  const termin = ampel({ ...z, terminOffen: true });
  assert.deepEqual([...kurz(termin), termin.wort, termin.handgriff, termin.zusatz], ['gelb', 'termin_offen', 'Termin offen', 'Liefertag mit Kunde ausmachen', true]);
  const vers = ampel({ ...z, vermutlichVersendet: { wort: 'Vermutlich versendet · Lieferschein 02.12.' } });
  assert.deepEqual([...kurz(vers), vers.wort], ['gelb', 'vermutlich_versendet', 'Vermutlich versendet · Lieferschein 02.12.']);
  // Ein fester roter Grund geht vor, ein fester gelber bei gleicher Stufe ebenfalls.
  assert.equal(ampel({ ...z, terminOffen: true }, { stornos: new Set(['ZG']) }).grund, 'storno');
  // Eigene Liste (wie sie ein anderes Modul eintraegt); ein werfender Eintrag haelt nichts auf.
  const liste = [{ id: 'kaputt', stufe: 'rot', wort: 'x', handgriff: 'y', trifft: () => { throw new Error('test'); } },
    { id: 'eigen', stufe: 'gelb', wort: 'Eigener Grund', handgriff: 'Etwas tun', wann: 'heute', trifft: zz => zz.orderId === 'ZG' }];
  const eigen = ampel(z, { zusatz: liste });
  assert.deepEqual([...kurz(eigen), handgriffText(eigen)], ['gelb', 'eigen', 'Etwas tun · heute']);
  assert.ok(ZUSATZGRUENDE.every(g => g.id && ['rot', 'gelb'].includes(g.stufe) && g.wort && g.handgriff && typeof g.trifft === 'function'));
});

test('Rangfolge und Sortierung: rot vor gelb vor ruhig, je Stufe die aelteste zuerst', () => {
  assert.equal(dringendsterGrund([{ stufe: 'gelb', grund: 'bestellen' }, { stufe: 'rot', grund: 'liegt' }, { stufe: 'rot', grund: 'storno' }]).grund, 'storno');
  assert.equal(dringendsterGrund([{ stufe: 'gelb', grund: 'unbekannt' }, { stufe: 'gelb', grund: 'kontrolle' }]).grund, 'kontrolle');
  assert.equal(dringendsterGrund([]), null);
  const z = (orderId, stufe, datum) => ({ orderId, datum, bestellAmpel: { stufe } });
  const sortiert = sortiereNachAmpel([z('r2', null, '2026-11-01'), z('g1', 'gelb', '2026-11-20'), z('r1', 'rot', '2026-11-25'), z('g0', 'gelb', '2026-11-02'), z('r0', 'rot', '2026-11-03')]);
  assert.deepEqual(sortiert.map(x => x.orderId), ['r0', 'r1', 'g0', 'g1', 'r2']);
});

test('Zusatzgrund ab_passt: Plakette nennt die Belege, bei mehreren Moeglichkeiten Gegengrund und die anderen Bestellungen; Knoepfe gehen den vorhandenen Weg', async () => {
  const { zusatzGrund } = await import('../lib/bestell-zusatzgruende.mjs');
  const zeile = (v, mehr = {}) => ({ orderId: 'O1', orderName: '#9001', abVorschlag: v, ...mehr });
  const eindeutig = { belegId: 'm4', datum: '2026-11-12T08:00:00Z', art: 'eindeutig', passt: ['Artikelnummer', 'Farbe', 'Menge'], dagegen: [], auch: [], link: 'https://mail.example/m4' };
  const g = zusatzGruende(zeile(eindeutig)).find(x => x.grund === 'ab_passt');
  assert.deepEqual([g.stufe, g.wort, g.handgriff], ['gelb', 'AB 12.11. passt: Artikelnummer, Farbe, Menge', 'Auftragsbestätigung ansehen und zuordnen']);
  assert.match(g.titel, /ohne unsere Bestellnummer.*Dafür: Artikelnummer, Farbe, Menge\..*zugeordnet wird erst mit „Ja, gehört dazu“/);
  assert.deepEqual(zusatzGrund('ab_passt').knopf(zeile(eindeutig)).map(k => [k.text, k.aktion, !!k.leise]), [['AB ansehen', 'ansehen', true], ['Ja, gehört dazu', 'zuordnen', false], ['passt nicht', 'ablehnen', true]]);
  const mehrdeutig = { ...eindeutig, art: 'mehrdeutig', passt: ['Bezeichnung'], dagegen: ['Menge weicht ab (AB 4 Stk., bestellt 5)'], auch: ['#9003'], link: null };
  const m = zusatzGruende(zeile(mehrdeutig)).find(x => x.grund === 'ab_passt');
  assert.equal(m.wort, 'AB 12.11. passt vielleicht: Bezeichnung · Menge weicht ab (AB 4 Stk., bestellt 5) · auch möglich: #9003');
  assert.match(m.titel, /könnte zu dieser Bestellung gehören.*Dagegen: Menge weicht ab.*Auch möglich: #9003\./);
  assert.deepEqual(zusatzGrund('ab_passt').knopf(zeile(mehrdeutig)).map(k => k.aktion), ['zuordnen', 'ablehnen'], 'ohne Link kein "AB ansehen"');
  // Fehlt das Feld oder hat es nicht die erwartete Form, passiert nichts (anderer Stand des Servers).
  for (const z of [{}, { orderId: 'O1' }, zeile({ art: 'eindeutig' }), zeile({ ...eindeutig, art: 'sicher' }), zeile(eindeutig, { storniert: true })]) {
    assert.equal(zusatzGruende(z).some(x => x.grund === 'ab_passt'), false);
  }
  // Klick: derselbe Weg wie jede Beleg-Zuordnung von Hand (/api/einkauf/belege), nichts sonst.
  const rufe = []; const meldungen = []; let geladen = 0;
  const fetchVorher = globalThis.fetch; const openVorher = globalThis.open;
  globalThis.fetch = async (url, opt) => { rufe.push([url, opt.method, JSON.parse(opt.body)]); return { ok: rufe.length < 3, status: 400, json: async () => ({ error: 'Beleg nicht gefunden' }) }; };
  const offen = []; globalThis.open = (...a) => { offen.push(a); };
  try {
    const hilfen = { neuLaden: () => { geladen += 1; }, toast: (...a) => meldungen.push(a) };
    await zusatzGrund('ab_passt').klick(zeile(eindeutig), { ...hilfen, aktion: 'zuordnen' });
    await zusatzGrund('ab_passt').klick(zeile(eindeutig), { ...hilfen, aktion: 'ablehnen' });
    await zusatzGrund('ab_passt').klick(zeile(eindeutig), { ...hilfen, aktion: 'zuordnen' });
    await zusatzGrund('ab_passt').klick(zeile(eindeutig), { ...hilfen, aktion: 'ansehen' });
    await zusatzGrund('ab_passt').klick(zeile(eindeutig), { ...hilfen, aktion: 'irgendwas' });
  } finally { globalThis.fetch = fetchVorher; globalThis.open = openVorher; }
  assert.deepEqual(rufe.map(r => [r[0], r[1], r[2]]), [
    ['/api/einkauf/belege', 'POST', { aktion: 'zuordnen', mailId: 'm4', orderIds: ['O1'] }],
    ['/api/einkauf/belege', 'POST', { aktion: 'ablehnen', mailId: 'm4', orderIds: ['O1'] }],
    ['/api/einkauf/belege', 'POST', { aktion: 'zuordnen', mailId: 'm4', orderIds: ['O1'] }]]);
  assert.deepEqual(meldungen, [['Auftragsbestätigung zugeordnet'], ['Vorschlag verworfen'], ['Nicht gespeichert: Beleg nicht gefunden', 'crit']]);
  assert.equal(geladen, 2, 'nach einem Fehler wird nicht neu geladen');
  assert.deepEqual(offen, [['https://mail.example/m4', '_blank', 'noopener']]);
});
