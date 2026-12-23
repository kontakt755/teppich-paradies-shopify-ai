// Alle Daten erfunden (Beispielkunde, Beispieladresse, erfundene Tarife). Nichts geht ins Netz, es wird nichts gesendet:
// Entwuerfe laufen ueber eine Attrappe fuer das Ablegen, Buchungen ueber eine Attrappe fuer den Dashboard-Schritt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DIENST_ALIAS, GLS_MAX, LADEN, glsGrund, glsStandAusShopify, lesePortale, bereiteVor, befehlQuittung, befehlRueckmeldung, befehlePfad, bewerteAuftrag, empfehleWeg, erkenneVersandBefehl, erkenneVersandBefehle,
  formatiereVersandBericht, kopierBlock, laengeAusPosition, legeSpeditionsEntwurfAn, leseZustand, markiereVorbereitet, merkeVersandBefehl,
  naechsterWerktag, packstuecke, speditionsText, verarbeiteBefehle, versandFuerBericht, versandKandidaten, versandZeile, vorbereitungPfad,
} from '../lib/versand-vorbereitung.mjs';
import { VERSANDDIENSTE } from '../lib/versand.mjs';
import { basis } from './kettelversand-tarif-fixture.mjs';

const ORDER = 'gid://shopify/Order/1';
const LI = n => `gid://shopify/LineItem/${n}`;
const JETZT = new Date('2026-12-04T10:00:00Z'); // Freitag
const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'versand-vorb-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

const position = (n, extra = {}) => ({
  lineItemId: LI(n), titel: 'Test-Teppichboden', farbe: `Grau ${n}`, menge: 400, istMuster: false, eigenleistung: false, route: 'SUPPLIER_TO_TP',
  kundenmenge: '400 × 0,01 m² = 4 m² · 200 × 300 cm', ausfuehrung: ['Fertigmaß: 200 × 300 cm'], bestellmenge: { einheit: 'stueck', menge: 1 }, preis: { betrag: 20 }, nettoGesamt: 80, ...extra,
});
const auftrag = (extra = {}) => ({
  id: ORDER, name: '#1271', datum: '2026-12-01T10:00:00Z', testbestellung: false, storniert: false,
  details: {
    kunde: { name: 'Erika Beispielkunde', email: 'erika@beispiel.test', bestellEmail: 'erika@beispiel.test', telefon: '–' },
    lieferadresse: { name: 'Erika Beispielkunde', strasse: 'Beispielweg 1', plz: '10115', ort: 'Berlin', land: 'Germany', telefon: '030 1234567' },
    versandart: 'Paketversand',
  },
  positionen: [position(11)], ...extra,
});
const status = (ids, st = 'geliefert', extra = {}) => Object.fromEntries(ids.map(n => [`${ORDER}::${LI(n)}`, { orderId: ORDER, lineItemId: LI(n), status: st, geliefertAm: '2026-12-03T09:00:00Z', ...extra }]));
const kandidaten = (privat, a = auftrag(), s = status([11]), extra = {}) => versandKandidaten({ privat, jetzt: JETZT, auftraege: [a], statusAlle: s, ...extra });

test('Kandidat: bereit, stabile Kurznummer V1, Datei mit Rechten 600, zweiter Lauf schreibt nichts neu', (t) => {
  const privat = tmp(t);
  const [k] = kandidaten(privat);
  assert.equal(k.nr, 'V1');
  assert.equal(k.bestellung, '#1271');
  assert.equal(k.bereit, true);
  assert.deepEqual(k.lineItemIds, [LI(11)]);
  assert.equal(fs.statSync(vorbereitungPfad(privat)).mode & 0o777, 0o600);
  const vorher = fs.readFileSync(vorbereitungPfad(privat), 'utf8');
  const [k2] = kandidaten(privat);
  assert.equal(k2.nr, 'V1');
  assert.equal(fs.readFileSync(vorbereitungPfad(privat), 'utf8'), vorher);
  // Eine zweite Bestellung bekommt V2, die erste behaelt V1.
  const b = auftrag({ id: 'gid://shopify/Order/2', name: '#1272', positionen: [position(21)] });
  const s = { ...status([11]), [`gid://shopify/Order/2::${LI(21)}`]: { status: 'geliefert', geliefertAm: '2026-12-04T08:00:00Z' } };
  const liste = versandKandidaten({ privat, jetzt: JETZT, auftraege: [b, auftrag()], statusAlle: s });
  assert.deepEqual(liste.map(k => k.nr).sort(), ['V1', 'V2']);
  assert.equal(liste.find(k => k.bestellung === '#1271').nr, 'V1');
});

test('Ausgeschlossen: Abholung, Test, storniert, nur Muster, Direktlieferung des Herstellers, Kettler, schon raus, Ware noch nicht da', (t) => {
  const privat = tmp(t);
  const ok = s => kandidaten(privat, ...s);
  assert.equal(ok([auftrag({ details: { ...auftrag().details, versandart: 'Abholung im Laden' } })]).length, 0);
  assert.equal(ok([auftrag({ testbestellung: true })]).length, 0);
  assert.equal(ok([auftrag({ storniert: true })]).length, 0);
  assert.equal(ok([auftrag({ positionen: [position(11, { istMuster: true })] })]).length, 0);
  assert.equal(ok([auftrag({ positionen: [position(11, { route: 'SUPPLIER_DIRECT' })] }), status([11], 'geliefert', { ueber: 'kunde' })]).length, 0);
  assert.equal(ok([auftrag({ positionen: [position(11, { route: 'SUPPLIER_TO_SITE' })] })]).length, 0);
  assert.equal(ok([auftrag(), status([11], 'geliefert', { ueber: 'kettler' })]).length, 0);
  assert.equal(ok([auftrag(), status([11], 'raus')]).length, 0);
  assert.equal(ok([auftrag(), status([11], 'erledigt')]).length, 0);
  assert.equal(ok([auftrag(), status([11], 'bestellt')]).length, 0);
  assert.equal(ok([auftrag(), {}]).length, 0);
  assert.equal(ok([auftrag()]).length, 1);
});

test('Direktlieferung zaehlt nicht mit: gemischte Bestellung nennt nur unsere Position', (t) => {
  const privat = tmp(t);
  const a = auftrag({ positionen: [position(11), position(12, { route: 'SUPPLIER_DIRECT' })] });
  const s = { ...status([11]), ...status([12], 'bestellt', { ueber: 'kunde' }) };
  const [k] = kandidaten(privat, a, s);
  assert.deepEqual(k.lineItemIds, [LI(11)]);
  assert.equal(k.vollstaendig, true);
});

test('Teilversand: nur die bereite Position, Rest wartet; Eigenleistung geht erst mit der letzten Ware', (t) => {
  const privat = tmp(t);
  const a = auftrag({ positionen: [position(11), position(12, { titel: 'Zweiter Boden' }), position(13, { eigenleistung: true, menge: 0, titel: 'Kettelservice' })] });
  const [teil] = kandidaten(privat, a, { ...status([11]), ...status([12], 'bestellt'), ...status([13], 'bestellt') });
  assert.deepEqual(teil.lineItemIds, [LI(11)]);
  assert.equal(teil.vollstaendig, false);
  assert.deepEqual(teil.wartetAufWare, ['Zweiter Boden']);
  const [voll] = kandidaten(privat, a, { ...status([11, 12]), ...status([13], 'bestellt') });
  assert.deepEqual(voll.lineItemIds.sort(), [LI(11), LI(12), LI(13)]);
  assert.equal(voll.vollstaendig, true);
});

test('Bald: Lagerware, die noch zugeschnitten wird, ist Kandidat ohne Wegvorschlag', (t) => {
  const privat = tmp(t);
  const [k] = kandidaten(privat, auftrag({ positionen: [position(11, { lagerware: true })] }), {});
  assert.equal(k.bereit, false);
  assert.equal(k.bald, true);
  assert.equal(k.weg.weg, null);
  assert.deepEqual(k.packstuecke, []);
});

test('Packstuecke: Laenge aus dem Fertigmass (kurze Seite + 2 cm), Rest "bitte messen"; Packhilfe liefert Maße', () => {
  const p = position(11);
  assert.equal(laengeAusPosition(p), 202);
  assert.equal(laengeAusPosition(position(11, { ausfuehrung: [], kundenmenge: '5 Stk.' })), null);
  const ohne = packstuecke(auftrag(), [p]);
  assert.deepEqual(ohne[0].fehlt, ['Breite', 'Höhe', 'Gewicht']);
  assert.equal(ohne[0].laengeCm, 202);
  assert.equal(ohne[0].gemessen, false);
  const mit = packstuecke(auftrag(), [p], { packFuer: () => ({ laengeCm: 205, breiteCm: 14, hoeheCm: 14, gewichtKg: 11.5, quelle: 'Test' }) });
  assert.deepEqual(mit[0].fehlt, []);
  assert.equal(mit[0].laengeCm, 205);
  // Eine kaputte Packhilfe darf nichts abbrechen.
  const kaputt = packstuecke(auftrag(), [p], { packFuer: () => { throw new Error('boom'); } });
  assert.equal(kaputt[0].laengeCm, 202);
});

const pack = (laengeCm, gewichtKg = 12, extra = {}) => ({ laengeCm, breiteCm: 20, hoeheCm: 20, gewichtKg, fehlt: [], art: 'Rolle', ...extra });

test('Wegwahl ohne Tarif: Laenge und Gewicht entscheiden, Packstation geht an DHL, ohne Laenge kein Vorschlag', () => {
  const adr = { plz: '10115', strasse: 'Beispielweg 1' };
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(190)] }).weg, 'GLS');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(400)] }).weg, 'GEL');
  assert.match(empfehleWeg({ adresse: adr, packs: [pack(400)] }).grund, /205 cm/);
  // Regel des Inhabers 10.12.2026: kurze Seite ab 205 cm GEL, darunter GLS (Packstueck = kurze Seite + 2 cm).
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(206)] }).weg, 'GLS');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(207)] }).weg, 'GEL');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(260)], kurzeSeiteCm: 204 }).weg, 'GEL', 'GLS-Hoechstlaenge greift trotzdem');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(150)], kurzeSeiteCm: 205 }).weg, 'GEL');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(206, 12, { breiteCm: 15, hoeheCm: 15 })] }).weg, 'GLS');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(150, 45)] }).weg, 'GEL');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(700)] }).weg, 'Spedition');
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(150, 120)] }).weg, 'Spedition');
  assert.equal(empfehleWeg({ adresse: { ...adr, strasse: 'Packstation 123, 1234567' }, packs: [pack(100)] }).weg, 'DHL');
  const unbekannt = empfehleWeg({ adresse: adr, packs: [] });
  assert.equal(unbekannt.weg, null);
  assert.match(unbekannt.grund, /messen/);
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(400)] }).kurz, 'Länge 400 cm');
});

test('Wegwahl mit Tarif: Vergleich GLS gegen GEL aus dem vorhandenen Rechner, Betraege nur intern, Diesel fortgeschrieben', () => {
  const { b, t } = basis();
  for (const f of t.felder) f.wert = b[f.zeile];
  const adr = { plz: '16515', strasse: 'Beispielweg 1' };
  const klein = empfehleWeg({ adresse: adr, packs: [pack(180, 12)], tarif: t, jetzt: JETZT, warenwert: 250 });
  assert.equal(klein.weg, 'GLS');
  assert.ok(Number.isFinite(klein.kosten.GLS));
  assert.match(klein.grund, /€/);
  assert.doesNotMatch(klein.grundOhneKosten, /€/);
  const gross = empfehleWeg({ adresse: adr, packs: [pack(250, 12)], tarif: t, jetzt: JETZT, warenwert: 250 });
  assert.equal(gross.weg, 'GEL');
  assert.equal(gross.kosten.GLS, null);
  // Abgelaufener Dieselzeitraum: es wird mit dem letzten Wert weitergerechnet, nicht "nicht berechenbar".
  const alt = { ...t, saetze: { ...t.saetze, 'GLS gültig bis': '2020-01-02', 'GEL gültig bis': '2020-01-02' } };
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(180, 12)], tarif: alt, jetzt: JETZT, warenwert: 250 }).weg, 'GLS');
  // Nichts zulaessig (zu lang und zu schwer): Spedition mit Grund.
  // Tarif schliesst GEL aus (Breite): die Regel waehlt nur unter Zulaessigem, also Spedition statt GEL.
  assert.equal(empfehleWeg({ adresse: adr, packs: [pack(250, 12, { breiteCm: 130, hoeheCm: 130 })], tarif: t, jetzt: JETZT, warenwert: 250 }).weg, 'Spedition');
  const nichts = empfehleWeg({ adresse: adr, packs: [pack(700, 300)], tarif: t, jetzt: JETZT, warenwert: 250 });
  assert.equal(nichts.weg, 'Spedition');
  // Unvollstaendige Maße: keine Tarifrechnung, Heuristik und "geschaetzt".
  const teil = empfehleWeg({ adresse: adr, packs: [pack(180, 12, { fehlt: ['Gewicht'] })], tarif: t, jetzt: JETZT });
  assert.equal(teil.geschaetzt, true);
  assert.equal(teil.kosten, null);
});

test('Kopierblock: alle Portalfelder in fester Reihenfolge, Fehlendes als FEHLT, Telefon-Rueckfall, Packstation-Hinweis', (t) => {
  const privat = tmp(t);
  const a = auftrag();
  const [k] = kandidaten(privat, a, status([11]), { packFuer: () => ({ laengeCm: 202, breiteCm: 14, hoeheCm: 14, gewichtKg: 11.5 }) });
  const b = kopierBlock({ auftrag: a, kandidat: k });
  assert.deepEqual(b.felder.map(f => f.label), ['Empfänger', 'Straße und Hausnummer', 'PLZ', 'Ort', 'Land', 'Telefon (für Avis und Zusteller)', 'E-Mail (Sendungsverfolgung)', 'Gewicht in kg', 'Länge × Breite × Höhe in cm', 'Anzahl Pakete', 'Referenz', 'Inhalt']);
  assert.deepEqual(b.fehlt, []);
  assert.match(b.text, /^Empfänger: Erika Beispielkunde$/m);
  assert.match(b.text, /^Telefon \(für Avis und Zusteller\): 030 1234567$/m);
  assert.match(b.text, /^Gewicht in kg: 11,5$/m);
  assert.match(b.text, /^Länge × Breite × Höhe in cm: 202 × 14 × 14$/m);
  assert.match(b.text, /^Referenz: #1271$/m);
  // Ohne Telefon an der Lieferadresse zaehlt das Kundentelefon; ohne beides FEHLT.
  const ohneTel = auftrag({ details: { ...a.details, lieferadresse: { ...a.details.lieferadresse, telefon: '–' }, kunde: { ...a.details.kunde, telefon: '0151 1234567' } } });
  assert.match(kopierBlock({ auftrag: ohneTel, kandidat: k }).text, /Telefon \(für Avis und Zusteller\): 0151 1234567/);
  const keinTel = auftrag({ details: { ...a.details, lieferadresse: { ...a.details.lieferadresse, telefon: '–' } } });
  const kein = kopierBlock({ auftrag: keinTel, kandidat: k });
  assert.deepEqual(kein.fehlt, ['Telefon (für Avis und Zusteller)']);
  assert.match(kein.text, /Avis und Zusteller\): FEHLT/);
  // Ohne Packhilfe: "bitte messen".
  const [roh] = kandidaten(privat);
  assert.deepEqual(kopierBlock({ auftrag: a, kandidat: roh }).fehlt, ['Gewicht in kg', 'Länge × Breite × Höhe in cm']);
  assert.ok(kopierBlock({ auftrag: a, kandidat: roh }).hinweise.some(h => /messen/.test(h)));
  const station = auftrag({ details: { ...a.details, lieferadresse: { ...a.details.lieferadresse, strasse: '1234567, Packstation 123' } } });
  assert.ok(kopierBlock({ auftrag: station, kandidat: k }).hinweise.some(h => /Postnummer/.test(h)));
});

test('Speditionstext: Abholung im Laden, Empfaenger, Packstuecke, Avis-Telefon, Wunschtermin naechster Werktag, Referenz', (t) => {
  const privat = tmp(t);
  const a = auftrag();
  const [k] = kandidaten(privat, a);
  assert.equal(naechsterWerktag(JETZT), '2026-12-07');
  const s = speditionsText({ auftrag: a, kandidat: k, jetzt: JETZT, ladenTelefon: '03301 123456' });
  assert.equal(s.betreff, 'Speditionsauftrag #1271 – Abholung Oranienburg');
  assert.ok(s.text.includes(`${LADEN.strasse}`) && s.text.includes('16515 Oranienburg'));
  assert.match(s.text, /Wunsch-Abholtermin: 07\.12\.2026/);
  assert.match(s.text, /Telefon für Avis: 030 1234567/);
  assert.match(s.text, /Referenz #1271/);
  assert.match(s.text, /Beispielweg 1/);
  assert.match(s.text, /Telefon: 03301 123456/);
  assert.ok(s.fehlt.includes('Maße/Gewicht'));
});

test('Entwurf: nur Ablegen (nie senden), doppelt nie, ohne Adresse nur Text, Fehler bricht nichts', async (t) => {
  const privat = tmp(t);
  const a = auftrag({ positionen: [position(11, { ausfuehrung: ['Fertigmaß: 300 × 500 cm'] })] });
  const [k] = kandidaten(privat, a);
  assert.equal(k.weg.weg, 'GEL');
  const zugang = { absender: 'kontakt@beispiel.test', absenderName: 'Beispiel' };
  const abgelegt = [];
  const ablegen = async (z, daten) => { abgelegt.push(daten); };
  // Ohne private Adresse: nur Text.
  assert.deepEqual(await legeSpeditionsEntwurfAn({ privat, kandidat: k, auftrag: a, zugang, ablegen, jetzt: JETZT }), { ok: false, grund: 'keine-adresse' });
  assert.equal(abgelegt.length, 0);
  fs.mkdirSync(path.join(privat, 'versandkosten'));
  fs.writeFileSync(path.join(privat, 'versandkosten', 'portale.json'), JSON.stringify({ GEL: 'https://portal.beispiel.test', auftragsmail: { GEL: 'spedition@beispiel.test' }, ladenTelefon: '03301 123456' }));
  const r = await legeSpeditionsEntwurfAn({ privat, kandidat: k, auftrag: a, zugang, ablegen, jetzt: JETZT });
  assert.deepEqual(r, { ok: true });
  assert.equal(abgelegt.length, 1);
  assert.match(abgelegt[0], /^To: spedition@beispiel\.test$/m);
  assert.match(abgelegt[0], /^From: .*kontakt@beispiel\.test/m);
  assert.match(Buffer.from(abgelegt[0].split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8'), /Abholung:/);
  assert.ok(leseZustand(privat).entwuerfe[ORDER]);
  // Gleicher Stand: kein zweiter Entwurf.
  assert.deepEqual(await legeSpeditionsEntwurfAn({ privat, kandidat: k, auftrag: a, zugang, ablegen, jetzt: JETZT }), { ok: true, schon: true });
  assert.equal(abgelegt.length, 1);
  // Ohne Postfach-Zugang nichts.
  assert.equal((await legeSpeditionsEntwurfAn({ privat: tmp(t), kandidat: k, auftrag: a, zugang: null, ablegen, jetzt: JETZT, konfig: { auftragsmail: { GEL: 'x@beispiel.test' }, portale: {} } })).grund, 'kein-zugang');
});

test('bereiteVor: Schnappschuss ohne Namen, Entwurf nur bei GEL/Spedition mit Adresse, hoechstens einmal, Zugangsfehler bricht nichts', async (t) => {
  const privat = tmp(t);
  fs.mkdirSync(path.join(privat, 'versandkosten'));
  fs.writeFileSync(path.join(privat, 'versandkosten', 'portale.json'), JSON.stringify({ auftragsmail: { GEL: 'spedition@beispiel.test' } }));
  const a = auftrag({ positionen: [position(11, { ausfuehrung: ['Fertigmaß: 300 × 500 cm'] })] });
  const liste = kandidaten(privat, a);
  const abgelegt = [];
  const optionen = { privat, kandidaten: liste, auftraege: [a], zugangLesen: () => ({ absender: 'kontakt@beispiel.test', absenderName: 'B' }), ablegen: async (z, d) => abgelegt.push(d), jetzt: JETZT };
  const r1 = await bereiteVor(optionen);
  assert.equal(r1.entwuerfe, 1);
  const r2 = await bereiteVor({ ...optionen, kandidaten: kandidaten(privat, a) });
  assert.equal(r2.entwuerfe, 0);
  assert.equal(abgelegt.length, 1);
  const z = leseZustand(privat);
  assert.equal(JSON.stringify(z.kandidaten).includes('Erika'), false);
  assert.equal(JSON.stringify(z.kandidaten).includes('Beispielweg'), false);
  assert.equal(z.kandidaten[0].entwurf, true);
  const kaputt = await bereiteVor({ ...optionen, zugangLesen: () => { throw new Error('kein Postfach'); }, kandidaten: [{ ...liste[0], entwurf: false }] });
  assert.equal(kaputt.entwuerfe, 0);
  assert.match(kaputt.fehler[0], /kein Postfach/);
});

test('Befehlsparser: Kurznummer, Bestellnummer, Dienste, abgeholt, Gruppen von Ziffern, Muell', () => {
  assert.deepEqual(erkenneVersandBefehl('V3 GLS 12345678901'), { ziel: { typ: 'v', wert: 'V3' }, art: 'sendung', dienst: 'GLS', nummer: '12345678901' });
  assert.deepEqual(erkenneVersandBefehl('v3 gls 1234 5678 901'), { ziel: { typ: 'v', wert: 'V3' }, art: 'sendung', dienst: 'GLS', nummer: '12345678901' });
  assert.deepEqual(erkenneVersandBefehl('#1271 GEL 1234'), { ziel: { typ: 'bestellung', wert: '#1271' }, art: 'sendung', dienst: 'GEL', nummer: '1234' });
  assert.deepEqual(erkenneVersandBefehl('V3 Spedition 777'), { ziel: { typ: 'v', wert: 'V3' }, art: 'sendung', dienst: 'Spedition', nummer: '777' });
  assert.deepEqual(erkenneVersandBefehl('V12: DHL JJD000390000123'), { ziel: { typ: 'v', wert: 'V12' }, art: 'sendung', dienst: 'DHL', nummer: 'JJD000390000123' });
  assert.deepEqual(erkenneVersandBefehl('V3 abgeholt'), { ziel: { typ: 'v', wert: 'V3' }, art: 'abgeholt', dienst: null, nummer: null });
  assert.deepEqual(erkenneVersandBefehl('V3 abgeholt.').art, 'abgeholt');
  for (const schlecht of ['V3 GLS', 'V3 12345', 'hallo', '', 'V3 GLS 12', '1271 GEL 1234', 'V3 Hermesx 123456', 'V3 GLS raus', 'V GLS 123', 'ja', '1 ja 2 nein']) assert.equal(erkenneVersandBefehl(schlecht), null, schlecht);
  assert.equal(erkenneVersandBefehle('V3 GLS 111222333\nV4 GEL 5555; #1280 abgeholt').length, 3);
  assert.equal(erkenneVersandBefehle('V3 GLS 111222333, V4 GEL 5555').length, 2);
  assert.equal(erkenneVersandBefehle('Danke').length, 0);
});

test('Alle Dienste des Parsers kennt auch Shopify (VERSANDDIENSTE), sonst gaebe es keinen Verfolgungslink', () => {
  for (const name of Object.values(DIENST_ALIAS)) assert.ok(VERSANDDIENSTE.includes(name), name);
});

test('merkeVersandBefehl: nur versand-befehle.json, Rechte 600, derselbe Befehl nie zweimal, kaputte Datei wird nicht ueberschrieben', (t) => {
  const privat = tmp(t);
  const b = erkenneVersandBefehl('V3 GLS 12345678901');
  const r = merkeVersandBefehl(privat, b, { jetzt: JETZT });
  assert.equal(r.neu, true);
  assert.equal(merkeVersandBefehl(privat, b, { jetzt: JETZT }).neu, false);
  assert.equal(merkeVersandBefehl(privat, erkenneVersandBefehl('v3 gls 1234 5678 901'), { jetzt: JETZT }).neu, false);
  assert.equal(merkeVersandBefehl(privat, erkenneVersandBefehl('V3 GLS 99999999999'), { jetzt: JETZT }).neu, true);
  assert.equal(fs.statSync(befehlePfad(privat)).mode & 0o777, 0o600);
  assert.equal(JSON.parse(fs.readFileSync(befehlePfad(privat), 'utf8')).length, 2);
  assert.deepEqual(fs.readdirSync(path.join(privat, 'sekretaer')), ['versand-befehle.json']);
  fs.writeFileSync(befehlePfad(privat), 'kaputt');
  assert.throws(() => merkeVersandBefehl(privat, b), /nicht lesbar/);
  assert.equal(fs.readFileSync(befehlePfad(privat), 'utf8'), 'kaputt');
  assert.throws(() => merkeVersandBefehl(privat, { ziel: { typ: 'v', wert: 'V1' }, art: 'x' }));
});

function bucher(antwort = () => ({ shopify: { status: 'gebucht' } })) {
  const aufrufe = [];
  return { aufrufe, buche: async (b) => { aufrufe.push(b); const r = antwort(b); if (r instanceof Error) throw r; return r; } };
}
function vorbereitet(privat, a = auftrag(), s = status([11])) {
  versandKandidaten({ privat, jetzt: JETZT, auftraege: [a], statusAlle: s });
  return { privat, jetzt: JETZT, auftraege: [a], statusAlle: s };
}

test('Befehl bucht genau einmal: richtige Positionen, Dienst und Nummer; zweiter Lauf und doppelter Befehl buchen nichts', async (t) => {
  const privat = tmp(t);
  const basisOpt = vorbereitet(privat);
  merkeVersandBefehl(privat, erkenneVersandBefehl('V1 GLS 12345678901'), { jetzt: JETZT });
  const { aufrufe, buche } = bucher();
  const { ergebnisse } = await verarbeiteBefehle({ ...basisOpt, buche });
  assert.equal(aufrufe.length, 1);
  assert.deepEqual(aufrufe[0], { orderId: ORDER, lineItemIds: [LI(11)], dienst: 'GLS', nummer: '12345678901', abgeholt: false, notiz: 'Versand per Telegram gemeldet: GLS …8901' });
  assert.equal(ergebnisse[0].status, 'gebucht');
  assert.match(ergebnisse[0].text, /V1 · #1271: GLS …8901 in Shopify gebucht, Shopify schickt dem Kunden die Versandmail/);
  assert.doesNotMatch(ergebnisse[0].text, /Erika|Beispielweg/);
  // Zweiter Lauf, selber Eingang: nichts mehr.
  assert.equal((await verarbeiteBefehle({ ...basisOpt, buche })).ergebnisse.length, 0);
  // Derselbe Befehl noch einmal von Telegram: wird gar nicht erst abgelegt.
  assert.equal(merkeVersandBefehl(privat, erkenneVersandBefehl('V1 GLS 12345678901'), { jetzt: JETZT }).neu, false);
  assert.equal(aufrufe.length, 1);
  const bericht = versandFuerBericht(privat, JETZT);
  assert.equal(bericht.gebucht.length, 1);
  assert.equal(bericht.gebucht[0].zeile, 'V1 · #1271 · GLS …8901 · in Shopify gebucht');
  assert.match(befehlRueckmeldung(ergebnisse), /^Versand:\n✓ V1 · #1271/);
});

test('Gleiche Nummer an der Bestellung (auch aus anderem Befehl): nicht noch einmal; Bestellnummer als Ziel geht auch', async (t) => {
  const privat = tmp(t);
  const s = status([11, 12], 'geliefert');
  s[`${ORDER}::${LI(11)}`].sendungsnummer = '12345678901';
  const a = auftrag({ positionen: [position(11), position(12)] });
  const basisOpt = vorbereitet(privat, a, { ...s, ...status([11], 'raus', { sendungsnummer: '12345678901' }) });
  merkeVersandBefehl(privat, erkenneVersandBefehl('#1271 GLS 1234 5678 901'), { jetzt: JETZT });
  const { aufrufe, buche } = bucher();
  const { ergebnisse } = await verarbeiteBefehle({ ...basisOpt, buche });
  assert.equal(aufrufe.length, 0);
  assert.equal(ergebnisse[0].status, 'doppelt');
  assert.equal(befehlRueckmeldung(ergebnisse).startsWith('Versand:\n✓'), true);
});

test('Teilversand per Befehl: nur die bereite Position, Meldung sagt "Teilversand"; Eigenleistung erst mit der letzten Ware', async (t) => {
  const privat = tmp(t);
  const a = auftrag({ positionen: [position(11), position(12)] });
  const basisOpt = vorbereitet(privat, a, { ...status([11]), ...status([12], 'bestellt') });
  merkeVersandBefehl(privat, erkenneVersandBefehl('V1 GEL 4711'), { jetzt: JETZT });
  const { aufrufe, buche } = bucher();
  const { ergebnisse } = await verarbeiteBefehle({ ...basisOpt, buche });
  assert.deepEqual(aufrufe[0].lineItemIds, [LI(11)]);
  assert.match(ergebnisse[0].text, /Teilversand, Rest folgt/);
  assert.equal(leseZustand(privat).gebucht[0].teilweise, true);
});

test('Abgeholt: bucht ohne Sendungsnummer und ohne Kundenmail-Zusage', async (t) => {
  const privat = tmp(t);
  const basisOpt = vorbereitet(privat);
  merkeVersandBefehl(privat, erkenneVersandBefehl('V1 abgeholt'), { jetzt: JETZT });
  const { aufrufe, buche } = bucher();
  const { ergebnisse } = await verarbeiteBefehle({ ...basisOpt, buche });
  assert.equal(aufrufe[0].abgeholt, true);
  assert.equal(aufrufe[0].nummer, null);
  assert.match(ergebnisse[0].text, /abgeholt in Shopify gebucht \(ohne Kundenmail\)/);
});

test('Abgeholt bei Teilversand: zweite Abholung wird angenommen und gebucht, Doppel vor dem Abarbeiten nicht, spaete Wiederholung bucht nichts', async (t) => {
  const privat = tmp(t);
  const a = auftrag({ positionen: [position(11), position(12)] });
  const basisOpt = vorbereitet(privat, a, { ...status([11]), ...status([12], 'bestellt') });
  assert.equal(merkeVersandBefehl(privat, erkenneVersandBefehl('V1 abgeholt'), { jetzt: JETZT }).neu, true);
  // Dieselbe Nachricht doppelt, noch nicht abgearbeitet: kein zweiter Eintrag.
  assert.equal(merkeVersandBefehl(privat, erkenneVersandBefehl('v1 abgeholt'), { jetzt: JETZT }).neu, false);
  const { aufrufe, buche } = bucher();
  const r1 = await verarbeiteBefehle({ ...basisOpt, buche });
  assert.deepEqual(aufrufe.map(x => x.lineItemIds), [[LI(11)]]);
  assert.match(r1.ergebnisse[0].text, /Teilversand, Rest folgt/);
  // Tage spaeter ist Position 12 da und wird ebenfalls abgeholt.
  const spaeter = new Date(JETZT.getTime() + 3 * 86400_000);
  const s2 = { ...status([11], 'raus'), ...status([12]) };
  const zweite = merkeVersandBefehl(privat, erkenneVersandBefehl('V1 abgeholt'), { jetzt: spaeter });
  assert.equal(zweite.neu, true);
  assert.equal(befehlQuittung(erkenneVersandBefehl('V1 abgeholt'), zweite.neu).includes('angenommen – wird'), true);
  const r2 = await verarbeiteBefehle({ ...basisOpt, jetzt: spaeter, statusAlle: s2, buche });
  assert.deepEqual(aufrufe.map(x => x.lineItemIds), [[LI(11)], [LI(12)]]);
  assert.equal(r2.ergebnisse[0].status, 'gebucht');
  // Wiederholung nach dem Buchen: abgelegt, aber nichts mehr bereit - nichts doppelt gebucht.
  const nochmal = new Date(spaeter.getTime() + 3600_000);
  assert.equal(merkeVersandBefehl(privat, erkenneVersandBefehl('V1 abgeholt'), { jetzt: nochmal }).neu, true);
  const r3 = await verarbeiteBefehle({ ...basisOpt, jetzt: nochmal, statusAlle: status([11, 12], 'raus'), buche });
  assert.equal(aufrufe.length, 2);
  assert.match(r3.ergebnisse[0].text, /keine Position ist versandbereit/);
});

test('Zwei Befehle derselben Bestellung in einem Takt: der zweite bucht nicht ins Leere und meldet "nichts bereit" statt "nachbuchen"', async (t) => {
  const privat = tmp(t);
  const basisOpt = vorbereitet(privat);
  for (const b of erkenneVersandBefehle('V1 GLS 11111111111\nV1 GLS 22222222222')) merkeVersandBefehl(privat, b, { jetzt: JETZT });
  // Attrappe wie auftragsSchrittSetzen: ohne betroffene Positionen keine Shopify-Antwort.
  const { aufrufe, buche } = bucher(() => ({ shopify: { status: 'gebucht' } }));
  const { ergebnisse } = await verarbeiteBefehle({ ...basisOpt, buche });
  assert.equal(aufrufe.length, 1);
  assert.deepEqual(ergebnisse.map(e => e.status), ['gebucht', 'fehler']);
  assert.match(ergebnisse[1].text, /keine Position ist versandbereit/);
  assert.equal(leseZustand(privat).befehle[ergebnisse[1].id].grund, 'nichts-bereit');
  assert.equal(versandFuerBericht(privat, JETZT).probleme.length, 0);
});

test('Unklar, nicht gebucht, abgelehnt: nie wiederholt, immer gemeldet; "laeuft" (Absturz) wird nie noch einmal angefasst', async (t) => {
  for (const [antwort, erwartet] of [
    [() => ({ shopify: { status: 'unklar' } }), 'unklar'],
    [() => ({ shopify: { status: 'fehler', grund: 'zurueckgehalten', meldung: 'Zahlung offen' } }), 'nachzuholen'],
    [() => new Error('Die Sendungsnummer 12345 steht schon an #1999.'), 'fehler'],
  ]) {
    const privat = tmp(t);
    const basisOpt = vorbereitet(privat);
    merkeVersandBefehl(privat, erkenneVersandBefehl('V1 GLS 12345678901'), { jetzt: JETZT });
    const b = bucher(antwort);
    const { ergebnisse } = await verarbeiteBefehle({ ...basisOpt, buche: b.buche });
    assert.equal(ergebnisse[0].status, erwartet);
    assert.equal(befehlRueckmeldung(ergebnisse).includes('✗'), true);
    await verarbeiteBefehle({ ...basisOpt, buche: b.buche });
    await verarbeiteBefehle({ ...basisOpt, buche: b.buche });
    assert.equal(b.aufrufe.length, 1, erwartet);
    assert.equal(versandFuerBericht(privat, JETZT).gebucht.length, 0);
  }
  // Abgestuerzt mitten im Buchen: Journal steht auf "laeuft".
  const privat = tmp(t);
  const basisOpt = vorbereitet(privat);
  const befehl = erkenneVersandBefehl('V1 GLS 12345678901');
  const { id } = merkeVersandBefehl(privat, befehl, { jetzt: JETZT });
  const z = leseZustand(privat);
  z.befehle[id] = { status: 'laeuft', am: JETZT.toISOString() };
  fs.writeFileSync(vorbereitungPfad(privat), JSON.stringify(z));
  z.befehle[id] = { status: 'laeuft', am: JETZT.toISOString(), nr: 'V1', bestellung: '#1271' };
  fs.writeFileSync(vorbereitungPfad(privat), JSON.stringify(z));
  const b = bucher();
  // Neustart: einmal als unklar gemeldet (mit Nummer und Bestellung), nie gebucht, danach nicht noch einmal gemeldet.
  const lauf = (await verarbeiteBefehle({ ...basisOpt, buche: b.buche })).ergebnisse;
  assert.deepEqual(lauf.map(e => e.status), ['unklar']);
  assert.match(lauf[0].text, /V1 · #1271.*unklar.*nicht noch einmal senden/);
  assert.equal(befehlRueckmeldung(lauf).includes('✗'), true);
  assert.equal(leseZustand(privat).befehle[id].status, 'unklar');
  assert.equal((await verarbeiteBefehle({ ...basisOpt, buche: b.buche })).ergebnisse.length, 0);
  assert.equal(b.aufrufe.length, 0);
  // Der Bericht zeigt den Fall unter "Prüfen", bis er aus dem Zeitfenster faellt.
  const r = versandFuerBericht(privat, new Date(JETZT.getTime() + 60_000));
  assert.equal(r.probleme.length, 1);
  assert.match(formatiereVersandBericht(r).join('\n'), /Prüfen:\nV1 · #1271 · Buchung unklar/);
});

test('Befehl ohne passende Bestellung oder ohne versandbereite Ware: nichts gebucht, gemeldet', async (t) => {
  const privat = tmp(t);
  const basisOpt = vorbereitet(privat);
  merkeVersandBefehl(privat, erkenneVersandBefehl('V9 GLS 12345678901'), { jetzt: JETZT });
  merkeVersandBefehl(privat, erkenneVersandBefehl('#9999 GEL 4711'), { jetzt: JETZT });
  const { aufrufe, buche } = bucher();
  const { ergebnisse } = await verarbeiteBefehle({ ...basisOpt, buche });
  assert.equal(aufrufe.length, 0);
  assert.deepEqual(ergebnisse.map(e => e.status), ['fehler', 'fehler']);
  // Ware schon raus: nichts bereit.
  const privat2 = tmp(t);
  const opt2 = vorbereitet(privat2);
  merkeVersandBefehl(privat2, erkenneVersandBefehl('V1 GLS 12345678901'), { jetzt: JETZT });
  const r = await verarbeiteBefehle({ ...opt2, statusAlle: status([11], 'raus'), buche });
  assert.match(r.ergebnisse[0].text, /keine Position ist versandbereit/);
  assert.equal(aufrufe.length, 0);
});

test('Bericht: heute versenden, wartet auf Nummer, gebucht; Zeilen ohne Namen und Adressen; veralteter Schnappschuss meldet nichts Geratenes', async (t) => {
  const privat = tmp(t);
  const a = auftrag({ positionen: [position(11, { ausfuehrung: ['Fertigmaß: 400 × 500 cm'] })] });
  const b = auftrag({ id: 'gid://shopify/Order/2', name: '#1272', positionen: [position(21, { ausfuehrung: ['Fertigmaß: 150 × 300 cm'] })] });
  const s = { ...status([11]), [`gid://shopify/Order/2::${LI(21)}`]: { status: 'geliefert', geliefertAm: '2026-12-04T08:00:00Z' } };
  const liste = versandKandidaten({ privat, jetzt: JETZT, auftraege: [a, b], statusAlle: s });
  await bereiteVor({ privat, kandidaten: liste, auftraege: [a, b], jetzt: JETZT });
  markiereVorbereitet(privat, 'gid://shopify/Order/2', 'kopiert', 'GLS', { jetzt: JETZT, kandidat: liste.find(k => k.orderId === 'gid://shopify/Order/2') });
  await bereiteVor({ privat, kandidaten: versandKandidaten({ privat, jetzt: JETZT, auftraege: [a, b], statusAlle: s }), auftraege: [a, b], jetzt: JETZT });
  const r = versandFuerBericht(privat, new Date(JETZT.getTime() + 60_000));
  assert.deepEqual(r.heute.map(e => e.nr), ['V1']);
  assert.deepEqual(r.wartet.map(e => e.nr), ['V2']);
  assert.equal(r.heute[0].zeile, 'V1 · #1271 · 1 Rolle 4 m · Vorschlag GEL (Länge 402 cm)');
  assert.equal(r.wartet[0].zeile, 'V2 · #1272 · 1 Rolle 1,5 m · Vorschlag GLS (Länge 152 cm)');
  const text = formatiereVersandBericht(r).join('\n');
  assert.match(text, /Heute versenden:\nV1 · #1271/);
  assert.match(text, /Wartet auf Sendungsnummer:\nV2/);
  assert.match(text, /V3 GLS 12345678901/);
  assert.doesNotMatch(text, /Erika|Beispielweg|10115|030 1234567|@/);
  // Entwurf liegt bereit
  assert.equal(versandZeile({ nr: 'V3', bestellung: '#1', kurz: '2 Rollen 4 m', weg: 'GEL', wegKurz: 'Länge 400 cm', entwurf: true }), 'V3 · #1 · 2 Rollen 4 m · Vorschlag GEL (Länge 400 cm) · Entwurf liegt bereit');
  assert.equal(versandZeile({ nr: 'V3', bestellung: '#1', kurz: '', weg: null, entwurf: false }), 'V3 · #1 · Maße fehlen');
  // Schnappschuss zu alt (Dienst steht): keine geratene Liste.
  const alt = versandFuerBericht(privat, new Date(JETZT.getTime() + 2 * 3600_000));
  assert.equal(alt.veraltet, true);
  assert.deepEqual([alt.heute, alt.wartet], [[], []]);
  // Nichts zu melden: keine Zeilen.
  assert.deepEqual(formatiereVersandBericht({ heute: [], wartet: [], gebucht: [] }), []);
  // Keine Datei: leer, kein Fehler.
  assert.deepEqual(versandFuerBericht(tmp(t), JETZT).heute, []);
});

test('Zustand: kaputte Datei wirft statt ueberschrieben zu werden; bewerteAuftrag ist rein', (t) => {
  const privat = tmp(t);
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  fs.writeFileSync(vorbereitungPfad(privat), '{kaputt');
  assert.throws(() => kandidaten(privat), /nicht lesbar/);
  assert.equal(fs.readFileSync(vorbereitungPfad(privat), 'utf8'), '{kaputt');
  assert.equal(bewerteAuftrag(null, {}), null);
  assert.equal(bewerteAuftrag(auftrag(), status([11])).bereit, true);
});

test('Folgelieferung: nach Teilversand gilt der alte Entwurf nicht mehr, ein neuer entsteht (anderer Fingerabdruck)', async (t) => {
  const privat = tmp(t);
  fs.mkdirSync(path.join(privat, 'versandkosten'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'versandkosten', 'portale.json'), JSON.stringify({ auftragsmail: { GEL: 'gel@beispiel.test' } }));
  const lang = n => position(n, { ausfuehrung: ['Fertigmaß: 400 × 500 cm'] });
  const a = auftrag({ positionen: [lang(11), lang(12)] });
  const abgelegt = [];
  const ablegen = async (_z, daten) => { abgelegt.push(daten); };
  const zugang = { absender: 'a@beispiel.test', absenderName: 'Laden' };
  // Erst nur Position 11 da: Entwurf 1.
  let liste = kandidaten(privat, a, status([11]));
  assert.equal(liste[0].weg.weg, 'GEL');
  await bereiteVor({ privat, kandidaten: liste, auftraege: [a], zugangLesen: () => zugang, ablegen, jetzt: JETZT });
  assert.equal(abgelegt.length, 1);
  liste = kandidaten(privat, a, status([11]));
  assert.equal(liste[0].entwurf, true);
  assert.equal(liste[0].vorbereitet, true);
  // Teilversand gebucht, jetzt ist Position 12 angekommen: gleiche Bestellung, anderer Stand.
  const s2 = { ...status([11], 'raus'), ...status([12]) };
  liste = kandidaten(privat, a, s2);
  assert.equal(liste[0].entwurf, false, 'alter Entwurf gilt nicht fuer die Folgelieferung');
  assert.equal(liste[0].aelterEntwurf, true);
  assert.equal(liste[0].nurTagGeaendert, false);
  assert.equal(liste[0].vorbereitet, false, 'wieder unter "heute versenden"');
  assert.deepEqual(liste[0].lineItemIds, [LI(12)]);
  await bereiteVor({ privat, kandidaten: liste, auftraege: [a], zugangLesen: () => zugang, ablegen, jetzt: JETZT });
  assert.equal(abgelegt.length, 2, 'neuer Entwurf fuer die Folgelieferung');
  assert.equal(kandidaten(privat, a, s2)[0].entwurf, true);
  // Nur der Abholtag wechselt: die Karte meldet den alten Entwurf, es entsteht aber nicht von selbst ein dritter.
  const morgen = new Date(JETZT.getTime() + 4 * 86400_000); // Dienstag
  liste = versandKandidaten({ privat, jetzt: morgen, auftraege: [a], statusAlle: s2 });
  assert.equal(liste[0].entwurf, false);
  assert.equal(liste[0].nurTagGeaendert, true);
  await bereiteVor({ privat, kandidaten: liste, auftraege: [a], zugangLesen: () => zugang, ablegen, jetzt: morgen });
  assert.equal(abgelegt.length, 2);
  // "Unterlagen kopiert" gilt ebenfalls nur fuer den Stand der Karte.
  const gls = auftrag({ positionen: [position(11), position(12)] });
  const l1 = kandidaten(privat, gls, status([11]));
  markiereVorbereitet(privat, ORDER, 'kopiert', 'GLS', { jetzt: JETZT, kandidat: l1[0] });
  assert.equal(kandidaten(privat, gls, status([11]))[0].vorbereitet, true);
  assert.equal(kandidaten(privat, gls, { ...status([11], 'raus'), ...status([12]) })[0].vorbereitet, false);
});

test('Packstuecke: nie "gemessen", Maße aus Artikeldaten bleiben "geschätzt" und verlangen Nachmessen, gewogen wird nie', (t) => {
  const privat = tmp(t);
  const voll = () => ({ laengeCm: 202, breiteCm: 15, hoeheCm: 15, gewichtKg: 12, quelle: 'Artikeldaten' });
  const [k] = kandidaten(privat, auftrag(), status([11]), { packFuer: voll, tarif: basis().t });
  assert.equal(k.packstuecke.every(p => p.gemessen === false && p.fehlt.length === 0), true);
  assert.equal(k.weg.geschaetzt, true, 'auch bei vollstaendigen, aber abgeleiteten Werten');
  const block = kopierBlock({ auftrag: auftrag(), kandidat: k });
  assert.equal(block.hinweise.some(h => /Maße nachmessen/.test(h) && /Pappkern/.test(h)), true);
  assert.equal(block.hinweise.some(h => /wiegen/.test(h)), false, 'Rollen werden nie gewogen (Entscheidung 09.12.2026)');
  const leer = kandidaten(privat, auftrag(), status([11]), { packFuer: () => ({ laengeCm: null, breiteCm: null, hoeheCm: null, gewichtKg: null, quelle: '' }), tarif: basis().t });
  assert.doesNotMatch(leer[0].weg.grund, /wiegen/);
  assert.equal(kopierBlock({ auftrag: auftrag(), kandidat: leer[0] }).hinweise.some(h => /wiegen/.test(h)), false);
  const sp = speditionsText({ auftrag: auftrag(), kandidat: k, jetzt: JETZT });
  assert.equal(sp.fehlt.includes('Maße/Gewicht nachmessen'), true);
  assert.match(sp.text, /noch nicht gemessen/);
});

test('Mehrmengen: zehn Pakete sind zehn Packstuecke, die Anzahl bleibt zur Bestaetigung offen; Rolle (lfm) bleibt eine', (t) => {
  const privat = tmp(t);
  const pakete = position(11, { menge: 10, bestellmenge: { einheit: 'paket', menge: 10 }, kundenmenge: '10 Pakete', ausfuehrung: [] });
  const a = auftrag({ positionen: [pakete] });
  const voll = () => ({ laengeCm: 130, breiteCm: 20, hoeheCm: 10, gewichtKg: 15, quelle: 'Artikeldaten' });
  const [k] = kandidaten(privat, a, status([11]), { packFuer: voll });
  assert.equal(k.packstuecke.length, 10);
  assert.equal(k.packstuecke.every(p => p.art === 'Paket' && p.anzahlOffen), true);
  assert.equal(kopierBlock({ auftrag: a, kandidat: k }).text.includes('Anzahl Pakete: 10'), true);
  assert.equal(kopierBlock({ auftrag: a, kandidat: k }).hinweise.some(h => /Anzahl bestätigen/.test(h)), true);
  assert.match(speditionsText({ auftrag: a, kandidat: k, jetzt: JETZT }).text, /10 Packstücke/);
  assert.equal(speditionsText({ auftrag: a, kandidat: k, jetzt: JETZT }).fehlt.includes('Anzahl der Pakete bestätigen'), true);
  // Rolle in laufenden Metern: eine Rolle, Anzahl nicht offen.
  const rolle = position(12, { menge: 5, bestellmenge: { einheit: 'lfm', menge: 5 } });
  const [r] = kandidaten(privat, auftrag({ positionen: [rolle] }), status([12]));
  assert.equal(r.packstuecke.length, 1);
  assert.equal(r.packstuecke[0].anzahlOffen, false);
  // Eine einzelne Position mit Menge 1 bleibt unauffaellig.
  assert.equal(kandidaten(privat, auftrag(), status([11]))[0].packstuecke[0].anzahlOffen, false);
});

test('naechsterWerktag ueberspringt Feiertage in Brandenburg (#2775)', () => {
  assert.equal(naechsterWerktag(new Date('2026-12-24T10:00:00Z')), '2026-12-28');
  assert.equal(naechsterWerktag(new Date('2026-12-31T10:00:00Z')), '2027-01-04');
  assert.equal(naechsterWerktag(new Date('2027-03-25T10:00:00Z')), '2027-03-30'); // Karfreitag 26.03., Ostermontag 29.03.
  assert.equal(naechsterWerktag(new Date('2027-05-05T10:00:00Z')), '2027-05-07'); // Himmelfahrt 06.05.
  assert.equal(naechsterWerktag(new Date('2027-10-29T10:00:00Z')), '2027-11-01'); // 31.10. Sonntag
});

test('naechsterWerktag ueberspringt die Ladenschliesstage 24.12. und 31.12.2026', () => {
  assert.equal(naechsterWerktag(new Date('2026-12-23T10:00:00Z')), '2026-12-28');
  assert.equal(naechsterWerktag(new Date('2026-12-30T10:00:00Z')), '2027-01-04');
  assert.equal(naechsterWerktag(new Date('2026-12-22T23:30:00Z')), '2026-12-28'); // 00:30 Berlin = 23.12.
  assert.equal(naechsterWerktag(new Date('2027-01-05T10:00:00Z')), '2027-01-06'); // normaler Dienstag
  assert.equal(naechsterWerktag(new Date('2027-01-08T10:00:00Z')), '2027-01-11'); // Freitag -> Montag
});

test('GLS-Grenzen: Laenge, Gewicht, Seiten und Gurtmass; in portale.json ueberschreibbar; fehlende Masse sind kein Grund', (t) => {
  assert.equal(glsGrund(pack(190)), null);
  assert.equal(glsGrund(pack(206)), null);
  assert.match(glsGrund(pack(207)), /Länge 207 cm/);
  assert.match(glsGrund(pack(100, 41)), /40 kg/);
  assert.match(glsGrund(pack(100, 12, { breiteCm: 85, hoeheCm: 20 })), /206 × 80 × 60/);
  assert.match(glsGrund(pack(180, 12, { breiteCm: 35, hoeheCm: 35 })), /Gurtmaß 320 cm/);
  assert.equal(glsGrund({ laengeCm: 180, breiteCm: null, hoeheCm: null, gewichtKg: null }), null);
  // Eine dicke Rolle sprengt das Gurtmass, obwohl sie kurz genug ist: nicht mehr GLS.
  assert.equal(empfehleWeg({ adresse: { plz: '10115', strasse: 'Beispielweg 1' }, packs: [pack(180, 12, { breiteCm: 35, hoeheCm: 35 })] }).weg, 'GEL');
  const privat = tmp(t);
  assert.deepEqual(lesePortale(privat).glsMax, GLS_MAX);
  assert.equal(lesePortale(privat).easyConnect, false);
  fs.mkdirSync(path.join(privat, 'versandkosten'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'versandkosten', 'portale.json'), JSON.stringify({ glsEasyConnect: 'ja', glsGrenzen: { kg: 31.5, laengeCm: 'lang' } }));
  const k = lesePortale(privat);
  assert.equal(k.easyConnect, false, 'nur ein echtes true schaltet um');
  assert.equal(k.glsMax.kg, 31.5);
  assert.equal(k.glsMax.laengeCm, 206);
});

test('easyConnect: Stand aus Shopify - Label erstellt ist nicht verschickt, schon gebuchte Nummern zaehlen nicht', () => {
  const s = (status, nummer, traeger = 'GLS') => ({ status, tracking: [{ nummer, traeger }] });
  assert.deepEqual(glsStandAusShopify([]), { stand: 'offen', nummern: [] });
  assert.deepEqual(glsStandAusShopify([s('FULFILLED', '123 456')]), { stand: 'label', nummern: ['123456'] });
  assert.equal(glsStandAusShopify([s('LABEL_PRINTED', '1')]).stand, 'label');
  assert.equal(glsStandAusShopify([s('IN_TRANSIT', '1')]).stand, 'unterwegs');
  assert.equal(glsStandAusShopify([s('DELIVERED', '1'), s('FULFILLED', '2')]).stand, 'unterwegs');
  assert.equal(glsStandAusShopify([s('DELIVERED', '1')]).stand, 'zugestellt');
  // Stornierte Sendung, fremder Dienst und die Nummer der ersten Teillieferung zaehlen nicht.
  assert.equal(glsStandAusShopify([s('CANCELLED', '1'), s('FULFILLED', '9', 'DHL')]).stand, 'offen');
  assert.deepEqual(glsStandAusShopify([s('DELIVERED', '1'), s('FULFILLED', '2')], { ohne: ['1'] }), { stand: 'label', nummern: ['2'] });
});

test('easyConnect-Schalter: ohne Schalter bleibt alles wie bisher, mit Schalter traegt nur der GLS-Kandidat den Stand', (t) => {
  const privat = tmp(t);
  const a = auftrag({ positionen: [position(11, { kundenmenge: '150 × 200 cm', ausfuehrung: ['Fertigmaß: 150 × 200 cm'] })], sendungen: [{ status: 'FULFILLED', tracking: [{ nummer: '50012345678', traeger: 'GLS' }] }] });
  assert.equal(kandidaten(privat, a)[0].easyConnect, undefined);
  fs.mkdirSync(path.join(privat, 'versandkosten'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'versandkosten', 'portale.json'), JSON.stringify({ glsEasyConnect: true }));
  const [k] = kandidaten(privat, a);
  assert.equal(k.weg.weg, 'GLS');
  assert.deepEqual(k.easyConnect, { stand: 'label', nummern: ['50012345678'] });
  assert.match(versandZeile({ ...k, weg: 'GLS', wegKurz: '', easyConnect: 'label' }), /Label erstellt, noch nicht übergeben/);
  // Die Nummer ist an dieser Bestellung schon gebucht (erste Teillieferung): fuer das naechste Paket zaehlt sie nicht.
  const st = { ...status([11]), [`${ORDER}::${LI(99)}`]: { orderId: ORDER, lineItemId: LI(99), status: 'raus', sendungsnummer: '50012345678' } };
  assert.deepEqual(kandidaten(privat, a, st)[0].easyConnect, { stand: 'offen', nummern: [] });
  // Lange Rolle geht an GEL: kein easyConnect.
  const lang = auftrag({ positionen: [position(11, { kundenmenge: '400 × 500 cm', ausfuehrung: ['Fertigmaß: 400 × 500 cm'] })] });
  assert.equal(kandidaten(privat, lang)[0].easyConnect, undefined);
});
