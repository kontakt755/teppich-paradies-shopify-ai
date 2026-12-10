import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { laufWoche, auszugZuAlt, drucklisteHtml, liesEntwurf, auswahlSchluessel } from '../lib/zahlung-freigabe.mjs';
import { offeneFreigaben, hakeAb, ART_ZAHLUNG } from '../lib/freigabe-liste.mjs';
import { autoLauf } from '../scripts/zahlung-sammeldatei.mjs';

const ZEILEN = [
  { status: 'zahlen', schluessel: 'lieferant-a.example', lieferant: 'Muster & Söhne <GmbH>', nummer: '700001', datum: '2026-11-27', brutto: 333.27, zahlbetrag: 326.89, skonto: { bis: '2026-12-11' } },
  { status: 'zahlen', schluessel: 'lieferant-d.example', lieferant: 'Paketdienst Beispiel', nummer: '9001', datum: '2026-12-01', brutto: 36.4, zahlbetrag: 36.4, skonto: null },
  { status: 'unklar', schluessel: 'fremd.example', lieferant: 'Fremd KG', nummer: 'X1', datum: '2026-11-30', brutto: 40, grund: 'Lieferant nicht eingetragen' },
];

function fakeLauf({ auszugBis = '2026-12-03', zeilen = ZEILEN } = {}) {
  const aufrufe = [];
  const lauf = (opt) => {
    aufrufe.push(opt);
    const abweichung = Boolean(opt.nurWenn) && auswahlSchluessel(zeilen).join('\n') !== [...opt.nurWenn].sort().join('\n');
    const zahlen = zeilen.filter(z => z.status === 'zahlen');
    const e = { lauf: '2026-12-04', zahlungen: zahlen.length, summe: zahlen.reduce((a, z) => a + z.zahlbetrag, 0), status: { zahlen: zahlen.length, unklar: 1 }, auszugBis, datei: opt.schreiben && !abweichung ? 'sammeldatei-2026-12-04-100000.xml' : null, ...(abweichung ? { abweichung } : {}) };
    Object.defineProperty(e, 'zeilen', { value: zeilen, enumerable: false });
    return e;
  };
  return { lauf, aufrufe };
}

const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'zahlung-freigabe-'));
const FREITAG_10 = new Date('2026-12-04T09:00:00Z'); // Freitag 10:00 Berlin
const ohneTelegram = async () => { throw new Error('darf nicht senden'); };

test('Lauf-Woche beginnt Freitag 10 Uhr Berlin', () => {
  assert.equal(laufWoche(new Date('2026-12-04T08:59:00Z')), '2026-11-27');
  assert.equal(laufWoche(FREITAG_10), '2026-12-04');
  assert.equal(laufWoche(new Date('2026-12-08T12:00:00Z')), '2026-12-04');
});

test('Kontoauszug: älter als 3 Tage fragt nach', () => {
  assert.equal(auszugZuAlt('2026-12-01', '2026-12-04'), false);
  assert.equal(auszugZuAlt('2026-11-30', '2026-12-04'), true);
  assert.equal(auszugZuAlt(null, '2026-12-04'), true);
});

test('Druckliste: beide Teile, Summe, Skonto-Frist, kein rohes HTML', () => {
  const h = drucklisteHtml({ zeilen: ZEILEN, lauf: '2026-12-04', datei: 'x.xml', summe: 363.29 });
  assert.match(h, /In der Sammeldatei \(2\)/);
  assert.match(h, /von Hand prüfen \(1\)/);
  assert.match(h, /363,29 €/);
  assert.match(h, /bis 11\.12\.2026/);
  assert.match(h, /Muster &amp; Söhne &lt;GmbH&gt;/);
  assert.match(h, /size: A4/);
});

test('vor Freitag 10 Uhr: kein Entwurf', async () => {
  const privat = privatOrdner();
  const { lauf, aufrufe } = fakeLauf();
  const r = await autoLauf({ privat, jetzt: new Date('2026-12-04T08:00:00Z'), lauf, telegramSenden: ohneTelegram });
  assert.equal(r.schritt, 'nichts');
  assert.equal(aufrufe.length, 0);
});

test('Entwurf → Karte → Freigabe → Datei mit Druckliste, nur nach dem Haken', async () => {
  const privat = privatOrdner();
  const { lauf, aufrufe } = fakeLauf();
  const mails = [];
  const mailen = async ({ ergebnis }) => { mails.push(ergebnis); return 'gesendet'; };
  const druck = () => 'druckliste-2026-12-04-100000.pdf';

  const r1 = await autoLauf({ privat, jetzt: FREITAG_10, lauf, mailen, druck, telegramSenden: ohneTelegram });
  assert.equal(r1.schritt, 'wartet-freigabe');
  assert.equal(aufrufe[0].schreiben, false, 'Entwurf schreibt keine Datei');
  assert.equal(mails.length, 0);

  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  assert.equal(karte.art, ART_ZAHLUNG.freigabe);
  assert.equal(karte.abhakbar, true);
  assert.match(karte.zusatz, /^2 Zahlungen, 363,29 €: Muster & Söhne <GmbH> 700001 326,89 €/);

  const r2 = await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf, mailen, druck, telegramSenden: ohneTelegram });
  assert.equal(r2.schritt, 'wartet');
  assert.equal(mails.length, 0, 'ohne Haken keine Mail');

  hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', von: 'test', jetzt: FREITAG_10 });
  const r3 = await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, mailen, druck, telegramSenden: ohneTelegram });
  assert.equal(r3.schritt, 'versendet');
  assert.equal(aufrufe.at(-1).schreiben, true);
  assert.deepEqual(aufrufe.at(-1).nurWenn, liesEntwurf(privat).schluessel);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].druckliste, 'druckliste-2026-12-04-100000.pdf');
  assert.equal(liesEntwurf(privat).stand, 'versendet');
  assert.equal(offeneFreigaben(privat, FREITAG_10).offen.filter(k => k.quelle === 'zahlung').length, 0);

  const r4 = await autoLauf({ privat, jetzt: new Date('2026-12-05T11:00:00Z'), lauf, mailen, druck, telegramSenden: ohneTelegram });
  assert.equal(r4.schritt, 'nichts', 'pro Woche nur eine Datei');
});

test('Auszug zu alt: Karte „Kontoauszug fehlt“, nicht abhakbar; frischer Auszug → Freigabe', async () => {
  const privat = privatOrdner();
  const alt = fakeLauf({ auszugBis: '2026-11-19' });
  const r1 = await autoLauf({ privat, jetzt: FREITAG_10, lauf: alt.lauf, telegramSenden: ohneTelegram });
  assert.equal(r1.schritt, 'auszug-fehlt');
  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  assert.equal(karte.art, ART_ZAHLUNG.auszug);
  assert.equal(karte.abhakbar, false);
  assert.throws(() => hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', jetzt: FREITAG_10 }), /nicht von Hand abgehakt/);

  const frisch = fakeLauf({ auszugBis: '2026-12-03' });
  const r2 = await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf: frisch.lauf, telegramSenden: ohneTelegram });
  assert.equal(r2.schritt, 'wartet-freigabe');
});

test('Freigabe, aber Auswahl geändert: keine Datei, neuer Entwurf', async () => {
  const privat = privatOrdner();
  const vorher = fakeLauf();
  await autoLauf({ privat, jetzt: FREITAG_10, lauf: vorher.lauf, telegramSenden: ohneTelegram });
  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', jetzt: FREITAG_10 });
  const nachher = fakeLauf({ zeilen: ZEILEN.slice(1) });
  let gemailt = false;
  const r = await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf: nachher.lauf, mailen: async () => { gemailt = true; }, druck: () => null, telegramSenden: ohneTelegram });
  assert.equal(r.schritt, 'wartet-freigabe');
  assert.equal(gemailt, false);
  const neu = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  assert.notEqual(neu.nummer, karte.nummer, 'neue Karte, neue Freigabe');
});

test('„nicht nötig“: diese Woche keine Datei', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf();
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  hakeAb(privat, { nummer: karte.nummer, status: 'nicht-noetig', jetzt: FREITAG_10 });
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf, telegramSenden: ohneTelegram })).schritt, 'verworfen');
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, telegramSenden: ohneTelegram })).schritt, 'nichts');
});

test('nichts zu zahlen: keine Karte, keine Nachricht', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf({ zeilen: ZEILEN.slice(2) });
  const r = await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
  assert.equal(r.schritt, 'nichts-zu-zahlen');
  assert.equal(offeneFreigaben(privat, FREITAG_10).offen.filter(k => k.quelle === 'zahlung').length, 0);
});

test('Auszug zu alt: Telegram-Bitte nennt Downloads und den Chat-Weg, nur Zahlen', async () => {
  const privat = privatOrdner();
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'telegram.json'), JSON.stringify({ token: '1:test', chatId: '1' }), { mode: 0o600 });
  const gesendet = [];
  const r = await autoLauf({ privat, jetzt: FREITAG_10, lauf: fakeLauf({ auszugBis: '2026-11-19' }).lauf, telegramSenden: async m => { gesendet.push(m.text); } });
  assert.equal(r.schritt, 'auszug-fehlt');
  assert.match(gesendet[0], /Kontoauszug fehlt – bitte Commerzbank-Umsätze als CSV hier im Chat senden oder in Downloads speichern \(letzte Buchung 2026-11-19\)/);

  // Gleicher Tag: keine zweite Nachricht. Naechster Tag vor 9 Uhr: noch nicht. Ab 9 Uhr: genau eine Erinnerung.
  const lauf = fakeLauf({ auszugBis: '2026-11-19' }).lauf;
  const senden = async m => { gesendet.push(m.text); };
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-04T15:00:00Z'), lauf, telegramSenden: senden })).schritt, 'unveraendert');
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-05T06:00:00Z'), lauf, telegramSenden: senden })).schritt, 'unveraendert');
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-05T08:00:00Z'), lauf, telegramSenden: senden })).schritt, 'erinnert');
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-05T09:00:00Z'), lauf, telegramSenden: senden })).schritt, 'unveraendert');
  assert.equal(gesendet.length, 2);
  assert.match(gesendet[1], /^Erinnerung Sammelüberweisung: Kontoauszug fehlt noch – bitte Commerzbank-Umsätze als CSV hier im Chat senden/);
  assert.ok(!/DE\d{2}/.test(gesendet.join(' ')), 'keine IBAN');
});

const mitTelegram = (privat) => {
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'telegram.json'), JSON.stringify({ token: '1:test', chatId: '1' }), { mode: 0o600 });
  return privat;
};

for (const [name, mailen, druck] of [
  ['keine Mail (Postfach fehlt)', async () => 'keine Mail: kein Postfach-Zugang', () => 'd.pdf'],
  ['Sendefehler', async () => { throw new Error('SMTP weg'); }, () => 'd.pdf'],
  ['Druckliste wirft', async () => 'gesendet an x', () => { throw new Error('Platte voll'); }],
]) {
  test(`Freigabe mit ${name}: nie als versendet melden, Fehler per Telegram (#2773)`, async () => {
    const privat = privatOrdner();
    const { lauf } = fakeLauf();
    await autoLauf({ privat, jetzt: FREITAG_10, lauf, mailen, druck, telegramSenden: ohneTelegram });
    const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
    hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', von: 'test', jetzt: FREITAG_10 });
    const texte = [];
    mitTelegram(privat);
    const r = await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, mailen, druck, telegramSenden: async m => { texte.push(m.text); } });
    assert.equal(r.schritt, 'mail-fehlt');
    assert.equal(liesEntwurf(privat).stand, 'mail-fehlt');
    assert.equal(r.telegram, 'Telegram gesendet');
    assert.equal(texte.length, 1);
    assert.match(texte[0], /NICHT gemailt/);
    assert.ok(!texte.some(t => /an verkauf@ gegangen/.test(t)));
    const r2 = await autoLauf({ privat, jetzt: new Date('2026-12-04T12:00:00Z'), lauf, mailen, druck, telegramSenden: ohneTelegram });
    assert.equal(r2.schritt, 'nichts', 'kein zweiter Schreiblauf, Datei liegt schon');
  });
}

test('mail-fehlt: Karte im Control Center, abhakbar (#2773, Review)', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf();
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', von: 'test', jetzt: FREITAG_10 });
  await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, mailen: async () => 'keine Mail: x', druck: () => 'd.pdf', telegramSenden: async () => {} });
  const neu = offeneFreigaben(privat, FREITAG_10).offen.filter(k => k.quelle === 'zahlung');
  assert.equal(neu.length, 1);
  assert.equal(neu[0].art, ART_ZAHLUNG.mailFehlt);
  assert.match(neu[0].zusatz, /sammeldatei-2026-12-04-100000\.xml/);
});

test('Telegram bei Mailfehler nennt keine rohe Fehlermeldung (Review)', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf();
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', von: 'test', jetzt: FREITAG_10 });
  const texte = [];
  mitTelegram(privat);
  await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, mailen: async () => { throw new Error('550 geheim@example.com rejected'); }, druck: () => 'd.pdf', telegramSenden: async m => { texte.push(m.text); } });
  assert.equal(texte.length, 1);
  assert.ok(!texte[0].includes('geheim@'), texte[0]);
});
