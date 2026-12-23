import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  werktageSeit, istWerktag, feiertage, standAusShopify, sammleSendungen, bewerte, plane, telegramText, dienstleisterMail,
  kundenMail, leseKonfig, leseJournal, rueckblick, konfigPfad, journalPfad, SCHWELLEN, gelStandAusSeite, zugestelltJeBestellung,
} from '../lib/sendungswaechter.mjs';
import { main, gelStaendeSetzen } from '../scripts/sendungswaechter.mjs';
import { zeitleiste } from '../lib/auftragsverlauf.mjs';
import { offeneFreigaben, hakeAb, quellenFuerBenutzer } from '../lib/freigabe-liste.mjs';
import { versandTextFehler } from '../lib/routine-wache.mjs';
import { liesStatus } from '../lib/routinen.mjs';
import { vorschlaegeDir } from '../lib/sekretaer-mail.mjs';

const ORDER = 'gid://shopify/Order/1';
const pos = (n, extra = {}) => ({ orderId: ORDER, lineItemId: `gid://shopify/LineItem/${n}`, status: 'raus', rausAm: '2026-12-07T10:00:00Z', sendungsnummer: '4011 9367', versanddienst: 'GLS', ...extra });
const bestellung = (extra = {}) => ({ id: ORDER, name: '#1300', email: 'kundin@example.org', shippingAddress: { zip: '16515', countryCodeV2: 'DE' }, fulfillments: [], ...extra });
const sendung = (extra = {}) => ({ schluessel: 'GLS:40119367:1', dienst: 'GLS', nummer: '40119367', orderId: ORDER, bestellNr: '#1300', uebergabeAm: '2026-12-07T10:00:00Z', plz: '16515', kundeMail: 'kundin@example.org', url: null, abgeschlossen: false, stand: standAusShopify(null), ...extra });
const am = tag => new Date(`${tag}T14:00:00Z`);

test('Werktage: Wochenende und bundesweite Feiertage zaehlen nicht, Landesfeiertage schon', () => {
  assert.equal(werktageSeit('2026-12-07T10:00:00Z', am('2026-12-07')), 0, 'Tag der Uebergabe');
  assert.equal(werktageSeit('2026-12-07T10:00:00Z', am('2026-12-09')), 2, 'Montag -> Mittwoch');
  assert.equal(werktageSeit('2026-12-04T10:00:00Z', am('2026-12-07')), 1, 'Freitag -> Montag');
  assert.equal(werktageSeit('2026-12-23T10:00:00Z', am('2026-12-28')), 2, '24.12. und 28.12.; 25./26. sind Feiertage, 27. Sonntag');
  assert.equal(istWerktag('2026-10-31'), false, 'Samstag');
  assert.equal(istWerktag('2025-10-31'), true, 'Reformationstag ist nur ein Landesfeiertag');
  assert.ok(feiertage(2026).has('2026-04-03') && feiertage(2026).has('2026-04-06') && feiertage(2026).has('2026-05-14') && feiertage(2026).has('2026-05-25'), 'Karfreitag, Ostermontag, Himmelfahrt, Pfingstmontag');
  assert.equal(werktageSeit('kein Datum', am('2026-12-09')), 0);
});

test('Status aus Shopify: von Hand gebucht = keine Quelle, sonst zugestellt, unterwegs, Problem', () => {
  assert.equal(standAusShopify({ displayStatus: 'FULFILLED', updatedAt: '2026-12-07T10:00:00Z' }).quelle, 'keine');
  assert.equal(standAusShopify(undefined).quelle, 'keine');
  assert.deepEqual(standAusShopify({ displayStatus: 'DELIVERED', deliveredAt: '2026-12-08T09:00:00Z', updatedAt: '2026-12-08T10:00:00Z' }),
    { quelle: 'shopify', zustand: 'zugestellt', ersterScanAm: null, letztesEreignisAm: '2026-12-08T10:00:00Z', zugestelltAm: '2026-12-08T09:00:00Z' });
  assert.equal(standAusShopify({ displayStatus: 'IN_TRANSIT', inTransitAt: '2026-12-07T18:00:00Z', updatedAt: '2026-12-08T02:00:00Z' }).zustand, 'unterwegs');
  assert.equal(standAusShopify({ displayStatus: 'ATTEMPTED_DELIVERY', updatedAt: '2026-12-08T02:00:00Z' }).zustand, 'problem');
  assert.deepEqual([standAusShopify({ displayStatus: 'CONFIRMED' }).zustand, standAusShopify({ displayStatus: 'CONFIRMED' }).ersterScanAm], ['angenommen', null]);
});

test('Sendungen sammeln: je Bestellung und Nummer eine, nur GLS/GEL, ohne Tests, Altbestand und „ab“', () => {
  const statusAlle = {
    a: pos(1), b: pos(2, { rausAm: '2026-12-07T09:00:00Z' }),
    c: pos(3, { versanddienst: 'DHL', sendungsnummer: '99' }),
    d: pos(4, { sendungsnummer: null }),
    e: pos(5, { orderId: 'gid://shopify/Order/2', versanddienst: 'GEL', sendungsnummer: '1775546335', rausAm: '2026-11-01T09:00:00Z' }),
    f: pos(6, { orderId: 'gid://shopify/Order/3', sendungsnummer: '777', status: 'geliefert' }),
    g: pos(7, { orderId: 'gid://shopify/Order/4', sendungsnummer: '888' }),
  };
  const orders = [
    bestellung({ fulfillments: [{ displayStatus: 'FULFILLED', trackingInfo: [{ number: '40119367', company: 'GLS', url: 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=40119367' }] }] }),
    { id: 'gid://shopify/Order/4', name: '#1304', test: true },
  ];
  const liste = sammleSendungen({ statusAlle, orders, jetzt: am('2026-12-09') });
  assert.deepEqual(liste.map(s => [s.schluessel, s.uebergabeAm, s.bestellNr, s.plz, s.stand.quelle]), [['GLS:40119367:1', '2026-12-07T09:00:00Z', '#1300', '16515', 'keine']]);
  assert.equal(liste[0].url, 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=40119367');
  assert.equal(sammleSendungen({ statusAlle, orders, jetzt: am('2026-12-09'), ab: '2026-12-08' }).length, 0, '„ab“ laesst Aelteres draussen');
  assert.equal(sammleSendungen({ statusAlle, orders, jetzt: am('2026-12-09'), maxAlterTage: 60 }).length, 2, 'mit laengerer Frist auch die GEL-Sendung vom 01.11.');
  const zu = sammleSendungen({ statusAlle: { a: pos(1, { status: 'erledigt' }) }, orders, jetzt: am('2026-12-09') });
  assert.equal(zu[0].abgeschlossen, true, 'alle Positionen erledigt = abgeschlossen');
});

test('Bewerten ohne Status vom Dienst: nur Laufzeit, Nachfrage erst nach der Nachfrist', () => {
  const s = sendung();
  assert.equal(bewerte(s, { jetzt: am('2026-12-09') }).zustand, 'ok', 'GLS: 2 Werktage sind noch Laufzeit');
  const drei = bewerte(s, { jetzt: am('2026-12-10') });
  assert.deepEqual([drei.zustand, drei.zeitbasiert, drei.befunde.map(b => [b.stufe, b.nachfragen])], ['befund', true, [['laufzeit', false]]]);
  assert.match(drei.befunde[0].text, /kein Status vom Dienst/);
  assert.deepEqual(bewerte(s, { jetzt: am('2026-12-14') }).befunde.map(b => b.stufe), ['laufzeit', 'nachfrage'], '5 Werktage > 2 + 2');
  // GEL ohne Status: die Abholung ist nicht belegt, die Laufzeit zaehlt ab der spaetesten Abholung (3 + 3 Werktage).
  const gel = sendung({ dienst: 'GEL' });
  assert.equal(bewerte(gel, { jetzt: am('2026-12-15') }).zustand, 'ok', 'GEL: bis zu 3 Werktage bis zur Abholung plus 48 Stunden und Avis');
  assert.deepEqual(bewerte(gel, { jetzt: am('2026-12-16') }).befunde.map(b => [b.stufe, b.nachfragen]), [['laufzeit', false]]);
  const eigene = { ...SCHWELLEN, GLS: { ...SCHWELLEN.GLS, laufzeitWerktage: 1 } };
  assert.equal(bewerte(s, { jetzt: am('2026-12-09'), schwellen: eigene }).zustand, 'befund', 'Schwelle aus der Konfiguration');
  assert.equal(bewerte(sendung({ abgeschlossen: true }), { jetzt: am('2026-12-14') }).zustand, 'abgeschlossen');
});

test('Bewerten mit Status vom Dienst: kein Scan, kein Fortschritt, Problem, Avis, zugestellt', () => {
  const mit = stand => sendung({ stand: { quelle: 'shopify', ersterScanAm: null, letztesEreignisAm: null, zugestelltAm: null, ...stand } });
  assert.deepEqual(bewerte(mit({ zustand: 'angenommen' }), { jetzt: am('2026-12-08') }).befunde.map(b => b.stufe), ['kein-scan']);
  assert.equal(bewerte(mit({ zustand: 'angenommen' }), { jetzt: am('2026-12-07') }).zustand, 'ok', 'am Tag der Uebergabe noch kein Alarm');
  assert.deepEqual(bewerte(mit({ zustand: 'unterwegs', ersterScanAm: '2026-12-07T18:00:00Z', letztesEreignisAm: '2026-12-07T18:00:00Z' }), { jetzt: am('2026-12-09') }).befunde.map(b => b.stufe), ['stillstand']);
  assert.equal(bewerte(mit({ zustand: 'unterwegs', ersterScanAm: '2026-12-07T18:00:00Z', letztesEreignisAm: '2026-12-08T18:00:00Z' }), { jetzt: am('2026-12-09') }).zustand, 'ok');
  const problem = bewerte(mit({ zustand: 'problem', letztesEreignisAm: '2026-12-08T10:00:00Z' }), { jetzt: am('2026-12-08') });
  assert.deepEqual(problem.befunde.map(b => [b.stufe, b.nachfragen]), [['problem', true]]);
  const spaet = bewerte(mit({ zustand: 'unterwegs', ersterScanAm: '2026-12-07T18:00:00Z', letztesEreignisAm: '2026-12-10T08:00:00Z' }), { jetzt: am('2026-12-10') });
  assert.deepEqual(spaet.befunde.map(b => [b.stufe, b.nachfragen]), [['laufzeit', true]], 'mit Status wird bei ueberschrittener Laufzeit sofort nachgefragt');
  const avis = sendung({ dienst: 'GEL', stand: { quelle: 'shopify', zustand: 'abholbereit', letztesEreignisAm: '2026-12-08T10:00:00Z' } });
  assert.equal(bewerte(avis, { jetzt: am('2026-12-09') }).zustand, 'ok', 'ein Werktag in der Avisierung ist normal');
  assert.deepEqual(bewerte(avis, { jetzt: am('2026-12-10') }).befunde.map(b => b.stufe), ['avis']);
  assert.deepEqual(bewerte({ ...avis, stand: { ...avis.stand, quelle: 'gel', zustand: 'avis' } }, { jetzt: am('2026-12-10') }).befunde.map(b => b.stufe), ['avis']);
  assert.equal(bewerte(mit({ zustand: 'zugestellt', zugestelltAm: '2026-12-08T09:00:00Z' }), { jetzt: am('2026-12-20') }).zustand, 'zugestellt');
});

test('GEL: ohne ersten Scan eigene Frist „noch nicht abgeholt“, die Laufzeit zaehlt erst ab der Abholung', () => {
  // Abholauftrag Donnerstag 16:00; die GEL-Seite zeigt bis zur Abholung „Sendung wird abgeholt“.
  const gel = sendung({ schluessel: 'GEL:1:1', dienst: 'GEL', nummer: '1', uebergabeAm: '2026-12-10T15:00:00Z', stand: gelStandAusSeite(gelSeite('Sendung wird abgeholt', '10.12.2026 um 16:00 Uhr')) });
  assert.equal(bewerte(gel, { jetzt: am('2026-12-11') }).zustand, 'ok');
  assert.equal(bewerte(gel, { jetzt: am('2026-12-14') }).zustand, 'ok', 'Montag: 2 Werktage ohne Abholung kommen vor (Abholung erst Montag)');
  assert.deepEqual(bewerte(gel, { jetzt: am('2026-12-15') }).befunde.map(b => [b.stufe, b.nachfragen]), [['nicht-abgeholt', true]], 'Dienstag: 3 Werktage ohne Abholung');
  assert.ok(!bewerte(gel, { jetzt: am('2026-12-18') }).befunde.some(b => ['kein-scan', 'laufzeit'].includes(b.stufe)), 'nicht abgeholt ist keine Laufzeit');
  const eigene = { ...SCHWELLEN, GEL: { ...SCHWELLEN.GEL, abholungWerktage: 1 } };
  assert.deepEqual(bewerte(gel, { jetzt: am('2026-12-11'), schwellen: eigene }).befunde.map(b => b.stufe), ['nicht-abgeholt'], 'Frist bleibt einstellbar');
  assert.equal(SCHWELLEN.GLS.ersterScanWerktage, 1, 'GLS: Uebergabe ist die Abholung');
  assert.deepEqual(bewerte(sendung({ stand: { quelle: 'shopify', zustand: 'angenommen', ersterScanAm: null } }), { jetzt: am('2026-12-08') }).befunde.map(b => b.stufe), ['kein-scan'], 'GLS bleibt wie bisher');
});

test('GEL: erfundene Verlaeufe wie im Dezember - Abholung 1 bis 4 Tage nach dem Abholauftrag, Meldung nur bei echter Verspaetung', () => {
  const unterwegs = vom => gelStandAusSeite(gelSeite('Sendung im Nachtumschlag', vom));
  // A: Abholauftrag Do 10.12., abgeholt Mo 14.12., zugestellt Mi 16.12. - frueher am 16.12. „Laufzeit“, jetzt still.
  const a = sendung({ schluessel: 'GEL:A:1', dienst: 'GEL', nummer: 'A', uebergabeAm: '2026-12-10T15:00:00Z', stand: unterwegs('14.12.2026 um 17:00 Uhr') });
  assert.equal(bewerte({ ...a, stand: { ...a.stand, letztesEreignisAm: '2026-12-15T22:00:00Z' } }, { jetzt: new Date('2026-12-16T07:15:00Z') }).zustand, 'ok', '2 Werktage nach der Abholung');
  // B: Abholauftrag Mo 14.12., abgeholt Di 15.12., Fr 18.12. morgens noch unterwegs - frueher „Laufzeit“, jetzt 3 Werktage = in der Frist.
  const b = sendung({ schluessel: 'GEL:B:1', dienst: 'GEL', nummer: 'B', uebergabeAm: '2026-12-14T06:00:00Z', stand: unterwegs('15.12.2026 um 15:00 Uhr') });
  assert.equal(bewerte({ ...b, stand: { ...b.stand, letztesEreignisAm: '2026-12-17T20:00:00Z' } }, { jetzt: new Date('2026-12-18T07:15:00Z') }).zustand, 'ok');
  // C: Abholauftrag Do 10.12., abgeholt Fr 11.12., Do 17.12. noch unterwegs - echt zu lang, wird gemeldet.
  const c = sendung({ schluessel: 'GEL:C:1', dienst: 'GEL', nummer: 'C', uebergabeAm: '2026-12-10T15:00:00Z', stand: { ...unterwegs('11.12.2026 um 15:00 Uhr'), letztesEreignisAm: '2026-12-16T20:00:00Z' } });
  assert.deepEqual(bewerte(c, { jetzt: am('2026-12-16') }).zustand, 'ok', '3 Werktage nach der Abholung');
  assert.deepEqual(bewerte(c, { jetzt: am('2026-12-17') }).befunde.map(x => [x.stufe, x.nachfragen]), [['laufzeit', true]]);
  // Die GEL-Seite zeigt nur den juengsten Status: der Waechter merkt sich die erste gesehene Abholung im Journal.
  const p1 = plane({ sendungen: [a], jetzt: new Date('2026-12-14T17:15:00Z') });
  assert.equal(p1.journal.sendungen['GEL:A:1'].abholungAm, '2026-12-14T16:00:00.000Z');
  const spaeter = { ...a, stand: unterwegs('17.12.2026 um 07:00 Uhr') };
  const p2 = plane({ sendungen: [spaeter], journal: p1.journal, jetzt: am('2026-12-18') });
  assert.equal(p2.journal.sendungen['GEL:A:1'].abholungAm, '2026-12-14T16:00:00.000Z', 'erste Abholung bleibt');
  assert.deepEqual(p2.neu.map(n => n.befund.stufe), ['laufzeit'], 'gezaehlt ab der ersten Abholung (Mo 14.12. -> Fr 18.12. = 4 Werktage), nicht ab dem juengsten Status');
});

test('Planen: je Sendung und Stufe nur einmal, zugestellt und abgehakt nehmen aus der Ueberwachung', () => {
  const s = sendung();
  const eins = plane({ sendungen: [s], journal: null, jetzt: am('2026-12-10') });
  assert.deepEqual(eins.neu.map(n => n.befund.stufe), ['laufzeit']);
  assert.equal(eins.journal.sendungen[s.schluessel].offen.stufe, 'laufzeit');
  const zwei = plane({ sendungen: [s], journal: eins.journal, jetzt: am('2026-12-11') });
  assert.deepEqual([zwei.neu.length, zwei.offen.length], [0, 1], 'schon gemeldet, Karte bleibt');
  assert.equal(zwei.journal.sendungen[s.schluessel].offen.seit, eins.journal.sendungen[s.schluessel].offen.seit, '„seit“ bleibt der erste Befund');
  const drei = plane({ sendungen: [s], journal: zwei.journal, jetzt: am('2026-12-14') });
  assert.deepEqual(drei.neu.map(n => n.befund.stufe), ['nachfrage'], 'naechste Stufe einmal');
  assert.equal(drei.journal.sendungen[s.schluessel].offen.stufe, 'nachfrage');
  const geklaert = plane({ sendungen: [s], journal: drei.journal, geklaert: new Set([s.schluessel]), jetzt: am('2026-12-15') });
  assert.ok(geklaert.journal.sendungen[s.schluessel].geklaertAm);
  assert.deepEqual([geklaert.neu.length, geklaert.offen.length], [0, 0]);
  assert.equal(plane({ sendungen: [s], journal: geklaert.journal, jetzt: am('2026-12-18') }).offen.length, 0, 'bleibt geklaert, auch ohne Haken im naechsten Lauf');
  const zu = sendung({ stand: { quelle: 'shopify', zustand: 'zugestellt', zugestelltAm: '2026-12-09T09:00:00Z' } });
  const z = plane({ sendungen: [zu], journal: eins.journal, jetzt: am('2026-12-11') });
  assert.deepEqual([z.zugestellt.length, z.offen.length, z.journal.sendungen[s.schluessel].zugestelltAm], [1, 0, '2026-12-09T09:00:00Z']);
  assert.equal(plane({ sendungen: [zu], journal: z.journal, jetzt: am('2026-12-12') }).zugestellt.length, 0, 'Zustellung wird nur einmal gemeldet');
});

test('Texte: Telegram ohne Anschrift und Kundendaten, Mail an den Dienst besteht die Textregeln', () => {
  const s = sendung({ url: 'https://www.gls-pakete.de/sendungsverfolgung?trackingNumber=40119367' });
  const [n] = plane({ sendungen: [s], jetzt: am('2026-12-10') }).neu;
  const tg = telegramText([n]);
  assert.match(tg, /GLS 40119367 \(#1300\): Laufzeit überschritten/);
  assert.ok(!tg.includes('16515') && !tg.includes('example.org'), 'keine PLZ, keine Mail-Adresse in Telegram');
  assert.equal(telegramText([]), '');
  assert.equal(telegramText([], { zugestellt: [{ sendung: s }] }), '', 'nur zugestellt: keine Nachricht');
  assert.match(dienstleisterMail(n, { mail: {} }).fehlt, /mail\.GLS/, 'Adresse wird nie geraten');
  const mail = dienstleisterMail(n, { mail: { GLS: 'service@dienst.example' } });
  assert.equal(mail.an, 'service@dienst.example');
  for (const teil of ['Sendungsnummer: 40119367', 'Übergeben am: 07.12.2026', 'Empfänger-PLZ: 16515', 'Status und den voraussichtlichen Zustelltermin']) assert.ok(mail.text.includes(teil), teil);
  assert.equal(versandTextFehler(mail), null);
  assert.match(dienstleisterMail({ ...n, sendung: { ...s, plz: null } }, { mail: { GLS: 'service@dienst.example' } }).fehlt, /PLZ/);
  const kunde = kundenMail(n);
  assert.equal(kunde.an, 'kundin@example.org');
  assert.equal(versandTextFehler(kunde), null);
  assert.match(kundenMail({ ...n, sendung: { ...s, kundeMail: null } }).fehlt, /E-Mail/);
});

test('Rueckblick zaehlt, was gemeldet worden waere', () => {
  const r = rueckblick({ jetzt: am('2026-12-14'), sendungen: [
    sendung(), sendung({ schluessel: 'x', uebergabeAm: '2026-12-11T10:00:00Z' }),
    sendung({ schluessel: 'y', stand: { quelle: 'shopify', zustand: 'zugestellt', zugestelltAm: '2026-12-08T09:00:00Z' } }),
  ] });
  assert.deepEqual([r.sendungen, r.gemeldet, r.nochInLaufzeit, r.zugestelltBelegt, r.ohneStatus, r.stufen.laufzeit, r.stufen.nachfrage], [3, 1, 1, 1, 2, 1, 1]);
});

// ----- GEL-Seite -----------------------------------------------------------------------------------------------------

/** Nachbau des Statusblocks der oeffentlichen GEL-Seite (Aufbau vom 09.12.2026, ohne echte Daten). */
const gelSeite = (status, vom = '08.12.2026 um 14:42 Uhr') => `<div class="rightBox"><table class="svf"> <tr> <td> <h4>Aktueller Status</h4> </td> <td> <h4 class="red">${status}</h4> </td> </tr> <tr> <td class="table-titel">Status vom</td> <td>${vom}</td> </tr> </table></div>`;

test('GEL-Seite lesen: Status und Zeit; ohne Statusblock keine Quelle', () => {
  assert.deepEqual(gelStandAusSeite(gelSeite('Sendung zugestellt')), { quelle: 'gel', zustand: 'zugestellt', text: 'Sendung zugestellt', ersterScanAm: '2026-12-08T13:42:00.000Z', letztesEreignisAm: '2026-12-08T13:42:00.000Z', zugestelltAm: '2026-12-08T13:42:00.000Z' });
  assert.equal(gelStandAusSeite(gelSeite('Sendung im Zustelldepot', '15.07.2026 um 08:05 Uhr')).letztesEreignisAm, '2026-07-15T06:05:00.000Z', 'Sommerzeit');
  assert.deepEqual(['Sendung im Nachtumschlag', 'Sendung in Zustellung', 'Im Avisierungsprozess', 'Sendung wird abgeholt', 'Empfänger nicht angetroffen', 'Annahme verweigert', 'Sendung nicht zugestellt', 'Etwas Neues'].map(t => gelStandAusSeite(gelSeite(t)).zustand),
    ['unterwegs', 'unterwegs', 'avis', 'angenommen', 'problem', 'problem', 'problem', 'unterwegs']);
  assert.equal(gelStandAusSeite(gelSeite('Sendung wird abgeholt')).ersterScanAm, null);
  assert.equal(gelStandAusSeite('<html><form id="svv"></form></html>').quelle, 'keine', 'unbekannte Nummer oder umgebaute Seite: kein Alarm');
  assert.equal(gelStandAusSeite(null).quelle, 'keine');
});

test('GEL-Abruf: nur offene GEL-Sendungen, hoechstens zweimal am Tag, Fehler behaelt den alten Stand', async () => {
  const gel = () => sendung({ schluessel: 'GEL:1:1', dienst: 'GEL', nummer: '1' });
  const aufrufe = [];
  const holen = async (nr) => { aufrufe.push(nr); return gelSeite('Sendung im Zustelldepot'); };
  const eins = [gel(), sendung()];
  const r1 = await gelStaendeSetzen({ sendungen: eins, journal: null, abrufen: true, jetzt: am('2026-12-09'), holen });
  assert.deepEqual([r1.abrufe, aufrufe, eins[0].stand.zustand, eins[0].abruf.anzahl, eins[1].stand.quelle], [1, ['1'], 'unterwegs', 1, 'keine'], 'GLS wird nie abgerufen');
  const journal = plane({ sendungen: eins, jetzt: am('2026-12-09') }).journal;
  assert.deepEqual([journal.sendungen['GEL:1:1'].abruf.anzahl, journal.sendungen['GEL:1:1'].gelStand.zustand], [1, 'unterwegs']);
  const zwei = [gel()];
  await gelStaendeSetzen({ sendungen: zwei, journal, abrufen: true, jetzt: am('2026-12-09'), holen });
  const j2 = plane({ sendungen: zwei, journal, jetzt: am('2026-12-09') }).journal;
  const drei = [gel()];
  const r3 = await gelStaendeSetzen({ sendungen: drei, journal: j2, abrufen: true, jetzt: am('2026-12-09'), holen });
  assert.deepEqual([r3.abrufe, aufrufe.length, drei[0].stand.zustand], [0, 2, 'unterwegs'], 'dritter Lauf am selben Tag: kein Abruf, gemerkter Stand');
  const ohne = [gel()];
  const r4 = await gelStaendeSetzen({ sendungen: ohne, journal: j2, abrufen: false, jetzt: am('2026-12-10'), holen });
  assert.deepEqual([r4.abrufe, aufrufe.length, ohne[0].stand.zustand], [0, 2, 'unterwegs'], 'Schalter aus oder Probelauf: nie abrufen');
  const kaputt = [gel()];
  const r5 = await gelStaendeSetzen({ sendungen: kaputt, journal: j2, abrufen: true, jetzt: am('2026-12-10'), holen: async () => { throw new Error('HTTP 503'); } });
  assert.deepEqual([r5.fehler.length, kaputt[0].stand.zustand, kaputt[0].abruf.anzahl], [1, 'unterwegs', 1], 'Fehler zaehlt als Abruf, alter Stand bleibt');
  const fertig = [gel()];
  const zu = plane({ sendungen: [{ ...gel(), stand: gelStandAusSeite(gelSeite('Sendung zugestellt')) }], journal: j2, jetzt: am('2026-12-10') }).journal;
  const r6 = await gelStaendeSetzen({ sendungen: fertig, journal: zu, abrufen: true, jetzt: am('2026-12-11'), holen });
  assert.equal(r6.abrufe, 0, 'zugestellte Sendungen werden nicht mehr abgerufen');
});

test('Zustellung laut Waechter erscheint in der Zeitleiste des Auftrags', () => {
  const journal = { sendungen: {
    a: { orderId: ORDER, zugestelltAm: '2026-12-08T13:42:00.000Z' }, b: { orderId: ORDER, zugestelltAm: '2026-12-09T10:00:00.000Z' },
    c: { orderId: 'gid://shopify/Order/2', zugestelltAm: '2026-12-08T13:42:00.000Z' }, d: { orderId: 'gid://shopify/Order/2', zugestelltAm: null },
  } };
  assert.deepEqual(zugestelltJeBestellung(journal), { [ORDER]: { am: '2026-12-09T10:00:00.000Z' } }, 'nur wenn alle Sendungen der Bestellung da sind');
  assert.deepEqual(zugestelltJeBestellung(null), {});
  const auftrag = { id: ORDER, name: '#1300', erfuellt: 'FULFILLED', sendungen: [{ status: 'FULFILLED', am: '2026-12-03T10:00:00Z' }], positionen: [{ lineItemId: 'gid://shopify/LineItem/1', titel: 'Teppichboden', menge: 1 }] };
  const statusAlle = { [`${ORDER}::gid://shopify/LineItem/1`]: { status: 'raus', rausAm: '2026-12-03T10:00:00Z' } };
  const ohne = zeitleiste(auftrag, { statusAlle, jetzt: am('2026-12-09') });
  const mit = zeitleiste(auftrag, { statusAlle, zugestelltLaut: { am: '2026-12-08T13:42:00.000Z' }, jetzt: am('2026-12-09') });
  assert.doesNotMatch(JSON.stringify(ohne.naechsterSchritt), /Laut Sendungsverfolgung zugestellt/);
  assert.match(JSON.stringify(mit.naechsterSchritt), /Laut Sendungsverfolgung zugestellt/);
});

// ----- Dienstlauf --------------------------------------------------------------------------------------------------

function privatOrdner({ konfig = null, positionen = { a: pos(1) }, orders = [bestellung()] } = {}) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-sendungswaechter-'));
  fs.mkdirSync(path.join(privat, 'bestelluebersicht'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'bestelluebersicht', 'orders.json'), JSON.stringify({ exportiertAm: '2026-12-10T13:30:00Z', orders }));
  fs.writeFileSync(path.join(privat, 'auftragsstatus.json'), JSON.stringify({ version: 1, positionen: Object.fromEntries(Object.values(positionen).map(p => [`${p.orderId}::${p.lineItemId}`, p])) }));
  if (konfig) { fs.mkdirSync(path.dirname(konfigPfad(privat)), { recursive: true }); fs.writeFileSync(konfigPfad(privat), JSON.stringify(konfig)); }
  return privat;
}
const lauf = async (privat, tag, argv = []) => {
  const zeilen = [], gesendet = [];
  const code = await main(argv, {
    env: { TP_PRIVAT_DIR: privat }, jetzt: am(tag), aus: z => zeilen.push(z), fehler: z => zeilen.push(z), melde: () => {},
    leseTelegram: () => ({ ok: true, token: 'test-token', chatId: '1' }), senden: async n => { gesendet.push(n); },
  });
  return { code, zeilen, gesendet };
};

test('Konfiguration: ohne Datei alles aus; Entwuerfe nur zusammen mit „melden“; Schwellen und Adressen geprueft', () => {
  const leer = leseKonfig(privatOrdner());
  assert.deepEqual([leer.vorhanden, leer.melden, leer.dienstleisterEntwuerfe, leer.schwellen.GLS.laufzeitWerktage], [false, false, false, 2]);
  const k = leseKonfig(privatOrdner({ konfig: { melden: false, dienstleisterEntwuerfe: true, mail: { GEL: 'Depot@Dienst.example', GLS: 'kaputt' }, schwellen: { GLS: { laufzeitWerktage: 3, unbekannt: 9, stillstandWerktage: -1 } }, ab: '2026-12-09' } }));
  assert.deepEqual([k.melden, k.dienstleisterEntwuerfe, k.mail, k.schwellen.GLS.laufzeitWerktage, k.schwellen.GLS.stillstandWerktage, k.ab], [false, false, { GEL: 'depot@dienst.example' }, 3, 2, '2026-12-09']);
  const kaputt = privatOrdner({ konfig: { melden: true } });
  fs.writeFileSync(konfigPfad(kaputt), '{');
  assert.throws(() => leseKonfig(kaputt), /nicht lesbar/, 'kaputte Schalterdatei ist ein Fehler, kein „aus“');
});

test('Lauf ohne Schalter ist ein Trockenlauf: nichts geschrieben, nichts gesendet', async () => {
  const privat = privatOrdner();
  const r = await lauf(privat, '2026-12-10');
  assert.equal(r.code, 0);
  assert.match(r.zeilen[0], /TROCKENLAUF \(Schalter „melden“ ist aus\): 1 Sendungen überwacht, 1 auffällig, 1 neu/);
  assert.equal(r.gesendet.length, 0);
  assert.equal(fs.existsSync(journalPfad(privat)), false);
  assert.deepEqual(liesStatus(privat, 'sendungswaechter'), {});
});

test('Lauf „nur melden“: eine Telegram-Zeile, Karte in der Freigabe-Liste, kein Mail-Vorschlag; Haken nimmt die Sendung heraus', async () => {
  const privat = privatOrdner({ konfig: { melden: true } });
  const eins = await lauf(privat, '2026-12-10');
  assert.equal(eins.code, 0);
  assert.equal(eins.gesendet.length, 1);
  assert.match(eins.gesendet[0].text, /Sendungswächter: 1 Sendung auffällig\n• GLS 40119367 \(#1300\)/);
  assert.equal(fs.existsSync(vorschlaegeDir(privat)), false, 'ohne Schalter kein Mail-Vorschlag');
  assert.equal(liesStatus(privat, 'sendungswaechter').ok, true);
  const offen = offeneFreigaben(privat, am('2026-12-10')).offen.filter(v => v.quelle === 'sendung');
  assert.deepEqual(offen.map(v => [v.art, v.link, v.abhakbar]), [['Sendung prüfen', '#/einkauf?abq=%231300', true]]);
  assert.match(offen[0].zusatz, /^GLS 40119367 · #1300: seit 3 Werktagen unterwegs/);
  assert.match(offen[0].klartext, /abhaken/);
  assert.ok(quellenFuerBenutzer({ rolle: 'mitarbeiter' }).includes('sendung'));
  const zwei = await lauf(privat, '2026-12-11');
  assert.equal(zwei.gesendet.length, 0, 'dieselbe Stufe wird nicht noch einmal gemeldet');
  hakeAb(privat, { nummer: offen[0].nummer, status: 'erledigt', von: 'Test', jetzt: am('2026-12-11') });
  await lauf(privat, '2026-12-14');
  assert.ok(leseJournal(privat).sendungen['GLS:40119367:1'].geklaertAm, 'abgehakt = geklaert');
  assert.equal(offeneFreigaben(privat, am('2026-12-14')).offen.filter(v => v.quelle === 'sendung').length, 0);
});

test('Lauf mit Entwurfs-Schaltern: Vorschlag an den Dienst und an den Kunden je einmal, mit Knoepfen, nie gesendet', async () => {
  const konfig = { melden: true, dienstleisterEntwuerfe: true, kundenEntwuerfe: true, mail: { GLS: 'service@dienst.example' } };
  const privat = privatOrdner({ konfig });
  const eins = await lauf(privat, '2026-12-10');
  assert.equal(eins.gesendet.length, 1, 'Laufzeit ohne Status: erst nur die Meldung');
  const zwei = await lauf(privat, '2026-12-14');
  assert.equal(zwei.code, 0);
  const dateien = fs.readdirSync(vorschlaegeDir(privat)).sort();
  assert.deepEqual(dateien, ['M1.json', 'M2.json']);
  const [m1, m2] = dateien.map(d => JSON.parse(fs.readFileSync(path.join(vorschlaegeDir(privat), d), 'utf8')));
  assert.deepEqual([m1.an, m1.ziel, m2.an, m2.ziel], ['service@dienst.example', 'sendung:GLS:40119367:1:dienst', 'kundin@example.org', 'sendung:GLS:40119367:1:kunde']);
  assert.equal(zwei.gesendet.filter(n => n.knoepfe).length, 2, 'beide Vorschlaege mit Senden/Verwerfen');
  assert.ok(zwei.gesendet.every(n => !n.text.includes('kundin@example.org')), 'Telegram zeigt die Kundenadresse nicht');
  assert.deepEqual(leseJournal(privat).sendungen['GLS:40119367:1'].vorschlaege, { dienst: 'M1', kunde: 'M2' });
  await lauf(privat, '2026-12-15');
  assert.equal(fs.readdirSync(vorschlaegeDir(privat)).length, 2, 'kein zweiter Vorschlag');
  const ohne = privatOrdner({ konfig: { melden: true, dienstleisterEntwuerfe: true } });
  await lauf(ohne, '2026-12-10');
  const r = await lauf(ohne, '2026-12-14');
  assert.match(r.zeilen[0], /Mail-Adresse für GLS fehlt/);
  assert.equal(fs.existsSync(vorschlaegeDir(ohne)), false, 'ohne hinterlegte Adresse kein Vorschlag');
});

test('Telegram-Ausfall: Meldung bleibt im Journal und geht beim naechsten Lauf raus; Fehler schreiben den Status', async () => {
  const privat = privatOrdner({ konfig: { melden: true } });
  const zeilen = [];
  const basis = { env: { TP_PRIVAT_DIR: privat }, aus: z => zeilen.push(z), fehler: z => zeilen.push(z), melde: () => {}, leseTelegram: () => ({ ok: true, token: 'test-token', chatId: '1' }) };
  assert.equal(await main([], { ...basis, jetzt: am('2026-12-10'), senden: async () => { throw new Error('Telegram nicht erreichbar'); } }), 0);
  assert.equal(leseJournal(privat).ungesendet.length, 1);
  const gesendet = [];
  await main([], { ...basis, jetzt: am('2026-12-11'), senden: async n => { gesendet.push(n); } });
  assert.deepEqual([gesendet.length, leseJournal(privat).ungesendet.length], [1, 0]);
  fs.rmSync(path.join(privat, 'bestelluebersicht', 'orders.json'));
  assert.equal(await main([], { ...basis, jetzt: am('2026-12-11'), senden: async () => {} }), 1);
  assert.deepEqual([liesStatus(privat, 'sendungswaechter').ok, liesStatus(privat, 'sendungswaechter').art], [false, 'lauf']);
  assert.equal(await main(['--unsinn'], basis), 2);
});

test('Rueckblick-Aufruf schreibt nichts', async () => {
  const privat = privatOrdner({ konfig: { melden: true } });
  const r = await lauf(privat, '2026-12-10', ['--rueckblick']);
  assert.equal(r.code, 0);
  assert.match(r.zeilen[0], /Rückblick 30 Tage: 1 Sendungen \(GLS 1, GEL 0\)/);
  assert.equal(fs.existsSync(journalPfad(privat)), false);
});

test('Lauf mit GEL-Abruf: zugestellt laut GEL wird vermerkt, keine Nachricht, keine Karte, kein weiterer Abruf', async () => {
  const gelPos = pos(1, { versanddienst: 'GEL', sendungsnummer: '1775000001', rausAm: '2026-12-03T10:00:00Z' });
  const privat = privatOrdner({ konfig: { melden: true, gelAbruf: true }, positionen: { a: gelPos } });
  const abrufe = [];
  const basis = { env: { TP_PRIVAT_DIR: privat }, aus: () => {}, fehler: () => {}, melde: () => {}, leseTelegram: () => ({ ok: true, token: 'test-token', chatId: '1' }) };
  const gesendet = [];
  const lade = status => async (nr) => { abrufe.push(nr); return gelSeite(status); };
  assert.equal(await main([], { ...basis, jetzt: am('2026-12-07'), senden: async n => { gesendet.push(n); }, ladeGelSeite: lade('Sendung im Zustelldepot', '07.12.2026 um 06:00 Uhr') }), 0);
  assert.deepEqual([abrufe, gesendet.length], [['1775000001'], 0], 'unterwegs und in der Laufzeit: still');
  assert.equal(await main(['--trocken'], { ...basis, jetzt: am('2026-12-08'), senden: async () => {}, ladeGelSeite: lade('Sendung zugestellt') }), 0);
  assert.equal(abrufe.length, 1, 'Probelauf ruft nicht ab');
  assert.equal(await main([], { ...basis, jetzt: am('2026-12-09'), senden: async n => { gesendet.push(n); }, ladeGelSeite: lade('Sendung zugestellt') }), 0);
  assert.deepEqual(gesendet.map(n => n.text), [], 'zugestellt allein ist keine Nachricht');
  assert.equal(leseJournal(privat).sendungen['GEL:1775000001:1'].zugestelltAm, '2026-12-08T13:42:00.000Z');
  assert.equal(offeneFreigaben(privat, am('2026-12-09')).offen.filter(v => v.quelle === 'sendung').length, 0);
  await main([], { ...basis, jetzt: am('2026-12-10'), senden: async n => { gesendet.push(n); }, ladeGelSeite: lade('Sendung zugestellt') });
  assert.deepEqual([abrufe.length, gesendet.length], [2, 0], 'danach weder Abruf noch Meldung');
});
