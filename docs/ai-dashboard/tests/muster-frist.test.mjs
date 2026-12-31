// Direktmuster: 5 Werktage nach unserer Bestellmail "vermutlich beim Kunden" (Inhaber 25.12.2026).
// Gestellte Uhr, nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIREKTMUSTER_WERKTAGE, werktagNach, istWerktag, freieTage, bestellmailAm, fristNachBestellmail, vermutlichBeimKundenAb, fristErreicht, istMusterVermisst } from '../lib/muster-frist.mjs';
import { direktFrist, musterwegText, musterwegVon } from '../lib/musterweg.mjs';
import { warteAmpel, packMusterAmpel, packUmschlagAmpel } from '../lib/ampel.mjs';
import { musterNachfassen } from '../lib/muster-nachfassen.mjs';

const um = (tag, zeit = '10:00') => new Date(`${tag}T${zeit}:00Z`);
const MUSTER = { lineItemId: 'p1', istMuster: true, produktart: 'muster', menge: 1 };
const eintrag = (tag, extra = {}) => ({ status: 'bestellt', bestelltAm: `${tag}T10:00:00.000Z`, bestelltVon: 'Musterautomatik', ueber: 'kunde', ueberQuelle: 'musterautomatik', ...extra });

test('Werktage: Wochenende zaehlt nicht, der Bestelltag selbst auch nicht', () => {
  assert.equal(DIREKTMUSTER_WERKTAGE, 5);
  assert.equal(werktagNach('2026-11-02T10:00:00Z', 5), '2026-11-09', 'Montag bis Montag');
  assert.equal(werktagNach('2026-11-06T10:00:00Z', 5), '2026-11-13', 'Freitag bis Freitag');
  assert.equal(werktagNach('2026-11-07T10:00:00Z', 5), '2026-11-13', 'am Samstag bestellt: Montag ist der erste Werktag');
  assert.equal(werktagNach('2026-11-02T23:30:00Z', 5), '2026-11-10', 'Berliner Kalendertag: 0:30 Uhr ist schon Dienstag');
  assert.equal(werktagNach(null, 5), '');
});

test('Werktage: 24.12., 31.12. und bundesweite Feiertage zaehlen nicht, Landesfeiertage schon', () => {
  // Nach dem 21.12.2026: 22., 23., 28., 29., 30. - der 24. und 25. fallen aus.
  assert.equal(werktagNach('2026-12-21T10:00:00Z', 5), '2026-12-30');
  // Nach dem 23.12.2026: 28., 29., 30., dann (31.12. und Neujahr frei, Wochenende) 4.1. und 5.1.
  assert.equal(werktagNach('2026-12-23T10:00:00Z', 5), '2027-01-05');
  // Ostern 2027: Karfreitag 26.3., Ostermontag 29.3.
  assert.equal(werktagNach('2027-03-24T10:00:00Z', 5), '2027-04-02');
  assert.ok(['2027-01-01', '2027-03-26', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17', '2027-10-03', '2027-12-24', '2027-12-25', '2027-12-26', '2027-12-31'].every(d => freieTage(2027).has(d)));
  assert.equal(freieTage(2027).size, 11);
  assert.equal(istWerktag('2028-10-31'), true, 'Reformationstag ist nicht bundesweit frei');
});

test('Frist nur mit belegter Bestellmail: Dialog, Sammelaktion und Korrektur starten keine', () => {
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02')), '2026-11-09');
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02', { bestelltVon: 'Mitarbeiter 1', ueberQuelle: 'bestellnachricht' })), '2026-11-09');
  for (const ueberQuelle of ['dialog', 'sammelaktion', 'korrektur']) {
    assert.equal(bestellmailAm(eintrag('2026-11-02', { bestelltVon: 'Mitarbeiter 1', ueberQuelle })), null, ueberQuelle);
  }
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02', { ueber: 'laden' })), null, 'kommt zu uns');
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02', { ueber: undefined })), null, 'Weg ungeklaert - nie aus der Stammroute');
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02', { status: 'raus' })), null);
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02', { bestelltAm: null })), null);
});

test('Nennt der Hersteller einen spaeteren Termin, gilt der Tag danach; ein frueherer verkuerzt nichts', () => {
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02', { beschaffung: { liefertermin: '2026-11-20' } })), '2026-11-21');
  assert.equal(vermutlichBeimKundenAb(eintrag('2026-11-02', { beschaffung: { liefertermin: '2026-11-04' } })), '2026-11-09');
});

test('Restposten, Ware und ungeklaerter Weg haben nie eine Frist', () => {
  const j = um('2026-11-30');
  assert.deepEqual(direktFrist(MUSTER, eintrag('2026-11-02'), j), { ab: '2026-11-09', erreicht: true });
  assert.equal(direktFrist({ ...MUSTER, restpostenMuster: true, restposten: true }, eintrag('2026-11-02'), j), null);
  assert.equal(direktFrist({ lineItemId: 'p1', istMuster: false, produktart: 'teppichboden', menge: 1 }, eintrag('2026-11-02'), j), null);
  assert.equal(direktFrist({ ...MUSTER, route: 'SUPPLIER_DIRECT' }, eintrag('2026-11-02', { ueber: undefined }), j), null);
});

test('Ampel mit gestellter Uhr: Direktmuster nie rot, ohne belegte Mail bleibt alles wie bisher', () => {
  const e = eintrag('2026-11-02');
  for (const tag of ['2026-11-08', '2026-11-09', '2026-12-20']) {
    const a = warteAmpel(e, { jetzt: um(tag).getTime(), position: MUSTER });
    assert.deepEqual([a.stufe, a.grund, a.erreicht], [null, 'direktmuster', tag >= '2026-11-09'], tag);
  }
  assert.equal(warteAmpel({ ...e, bestelltVon: 'Mitarbeiter 1', ueberQuelle: 'dialog' }, { jetzt: um('2026-12-20').getTime(), position: MUSTER }).stufe, 'rot');
  assert.equal(warteAmpel({ ...e, ueber: 'laden' }, { jetzt: um('2026-12-20').getTime(), position: MUSTER }).stufe, 'rot');
  assert.equal(fristErreicht('2026-11-09', um('2026-11-08', '22:59')), false, '23:59 Uhr in Berlin');
  assert.equal(fristErreicht('2026-11-09', um('2026-11-08', '23:00')), true, '0:00 Uhr in Berlin');
});

test('Packstation: nach der Frist nichts mehr zu pruefen, ohne Beleg weiter die Erinnerung', () => {
  const m = { stand: 'bestellt', direkt: true, vermutlichAb: '2026-11-09', bestelltAm: '2026-11-02T10:00:00Z' };
  const ampel = (muster, tag) => packMusterAmpel(muster, { jetzt: um(tag).getTime() });
  assert.deepEqual([ampel(m, '2026-11-08').stufe, ampel(m, '2026-11-20').stufe, ampel(m, '2026-11-20').grund], [null, null, 'vermutlichKunde']);
  assert.equal(ampel({ ...m, vermutlichAb: undefined }, '2026-11-20').stufe, 'gelb');
  const k = tag => ({ direktversand: true, nurDirekt: true, bereich: 'klaeren', muster: [{ ...m, ampel: ampel(m, tag) }] });
  assert.equal(packUmschlagAmpel(k('2026-11-08')).stufe, 'gelb');
  assert.equal(packUmschlagAmpel(k('2026-11-20')).stufe, null);
});

test('Text nennt die Annahme und dass der Versand nicht bestaetigt ist', () => {
  const w = musterwegVon(MUSTER, eintrag('2026-11-02'));
  assert.match(musterwegText(w, undefined, um('2026-11-08')), /bestellt, Versand nicht bestätigt$/);
  assert.match(musterwegText(w, undefined, um('2026-11-09')), /vermutlich beim Kunden, Versand nicht bestätigt$/);
});

test('Nachfrage nur mit nachfassAb vom Server; vermisst der Kunde sein Muster, nie', () => {
  const verlauf = [{ schritt: 'angefragt', zustand: 'erledigt', am: '2026-11-02T10:00:00Z' }, { schritt: 'bestellt', zustand: 'erledigt', am: '2026-11-02T10:00:00Z' },
    ...['geliefert', 'raus', 'kunde_hat_muster', 'nachgefasst', 'ergebnis'].map(schritt => ({ schritt, zustand: 'offen' }))];
  const zeile = extra => ({ orderId: 'o1', orderName: '#T1', auftragsart: 'muster', email: 'testkunde@example.invalid', verlauf, ...extra });
  const offen = (extra, tag) => musterNachfassen([zeile(extra)], { jetzt: um(tag) }).offen;
  const an = { direktmuster: { ab: '2026-11-09', erreicht: true, nachfassAb: '2026-11-09' } };
  const aus = { direktmuster: { ...an.direktmuster, nachfassAb: null } };
  assert.deepEqual(offen(aus, '2026-11-20'), []);
  assert.deepEqual(offen(an, '2026-11-12'), [], 'drei Tage danach noch nicht');
  assert.deepEqual(offen(an, '2026-11-14').map(e => [e.stufe, e.vermutlich]), [['erste', true]]);
  assert.deepEqual(offen({ ...an, musterVermisst: true }, '2026-11-14'), []);
  assert.deepEqual([istMusterVermisst('Muster vermisst: nichts da'), istMusterVermisst('Falsch geliefert: Farbe'), istMusterVermisst(null)], [true, false, false]);
});

test('Reine Frist: ein spaeterer Herstellertermin aendert sie nicht', () => {
  const e = eintrag('2026-11-02', { beschaffung: { liefertermin: '2026-12-30' } });
  assert.deepEqual([fristNachBestellmail(e), vermutlichBeimKundenAb(e)], ['2026-11-09', '2026-12-31']);
  assert.equal(fristNachBestellmail(eintrag('2026-11-02', { bestelltVon: 'Mitarbeiter 1', ueberQuelle: 'dialog' })), null);
});

test('Restposten ohne gesetztes Kennzeichen: Quellprodukt und Artikelnummer genuegen, nie eine Frist', () => {
  const j = um('2026-11-30');
  for (const extra of [{ musterQuelle: { restposten: true } }, { sku: 'M-TEST-1-VOR-ROLLE' }, { sku: 'M-SP-TEST-1' }, { musterQuelle: { sku: 'TEST-1-VOR-KETTEL' } }]) {
    assert.equal(direktFrist({ ...MUSTER, ...extra }, eintrag('2026-11-02'), j), null, JSON.stringify(extra));
  }
  assert.ok(direktFrist({ ...MUSTER, sku: 'M-TEST-1' }, eintrag('2026-11-02'), j));
});

test('Nachgetragener Versand erlaubt eine Erinnerung trotz abgeschalteter Direktmuster', () => {
  const schritte = nach => [{ schritt: 'angefragt', zustand: 'erledigt', am: '2026-11-02T10:00:00Z' }, { schritt: 'raus', zustand: 'offen' },
    { schritt: 'kunde_hat_muster', zustand: 'offen' }, { schritt: 'nachgefasst', zustand: 'erledigt', am: '2026-11-13T10:00:00Z', anzahl: 1, von: 'automatisch', ...nach }, { schritt: 'ergebnis', zustand: 'offen' }];
  const offen = (nach, extra = {}) => musterNachfassen([{ orderId: 'o1', orderName: '#T1', auftragsart: 'muster', email: 'testkunde@example.invalid', verlauf: schritte(nach), ...extra }], { jetzt: um('2026-11-24') }).offen.map(e => e.stufe);
  const direkt = nachfassAb => ({ direktmuster: { ab: '2026-11-09', erreicht: true, nachfassAb } });
  const ja = { vermutlich: true };
  assert.deepEqual(offen(ja, direkt('2026-11-09')), ['erinnerung'], 'Schalter an');
  assert.deepEqual(offen(ja, direkt(null)), [], 'Schalter aus');
  assert.deepEqual(offen(ja), [], 'ohne Beleg weiterhin gesperrt');
  const verlauf = schritte(ja);
  Object.assign(verlauf[1], { zustand: 'erledigt', am: '2026-11-16T10:00:00Z' });
  const pruefe = tag => musterNachfassen([{ orderId: 'o1', orderName: '#T1', auftragsart: 'muster',
    email: 'testkunde@example.invalid', verlauf, ...direkt(null) }], { jetzt: um(tag) }).offen;
  assert.equal(pruefe('2026-11-22').length, 0);
  assert.deepEqual(pruefe('2026-11-23').map(e => [e.stufe, e.postSeit]), [['erinnerung', verlauf[3].am]]);
  for (const am of ['ungueltig', '2026-11-30T10:00:00Z', null]) {
    verlauf[1].am = am;
    assert.equal(pruefe('2026-11-23').length, 0);
  }
  verlauf[1].am = '2026-11-16T10:00:00Z';
  verlauf[3].anzahl = 2;
  assert.equal(pruefe('2026-11-24').length, 0);
  assert.deepEqual(offen({}, direkt(null)), ['erinnerung'], 'bestehende Daten ohne das Feld: nie sperren');
  assert.deepEqual(offen({}), ['erinnerung']);
});
