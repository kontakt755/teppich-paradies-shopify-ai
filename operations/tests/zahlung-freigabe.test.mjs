import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { laufWoche, auszugZuAlt, drucklisteHtml, liesEntwurf, auswahlSchluessel, erkenneZahlungFreigabe, zahlungFreigeben, schreibeEntwurf } from '../lib/zahlung-freigabe.mjs';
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

test('Feiertage 2026: statt 25.12. und 01.01. ein Lauf am 30.12.', () => {
  assert.equal(laufWoche(new Date('2026-12-25T12:00:00Z')), '2026-12-18');
  assert.equal(laufWoche(new Date('2026-12-30T08:59:00Z')), '2026-12-18');
  assert.equal(laufWoche(new Date('2026-12-30T09:00:00Z')), '2026-12-30');
  assert.equal(laufWoche(new Date('2027-01-01T12:00:00Z')), '2026-12-30');
  assert.equal(laufWoche(new Date('2027-01-08T08:59:00Z')), '2026-12-30');
  assert.equal(laufWoche(new Date('2027-01-08T09:00:00Z')), '2027-01-08');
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
  const mailen = async ({ ergebnis }) => { ergebnis.pruefFrei = true; mails.push(ergebnis); return 'gesendet'; };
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
  await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, mailen: async ({ ergebnis }) => { ergebnis.pruefFrei = true; return 'keine Mail: x'; }, druck: () => 'd.pdf', telegramSenden: async () => {} });
  const neu = offeneFreigaben(privat, FREITAG_10).offen.filter(k => k.quelle === 'zahlung');
  assert.equal(neu.length, 1);
  assert.equal(neu[0].art, ART_ZAHLUNG.mailFehlt);
  assert.match(neu[0].zusatz, /sammeldatei-2026-12-04-100000\.xml/);
});

test('S03#0: Entwurf ohne Zahlungen sperrt nicht – neue Rechnung am selben Tag → Freigabe-Entwurf mit Telegram', async () => {
  const privat = privatOrdner();
  const leer = fakeLauf({ zeilen: ZEILEN.slice(2) });
  assert.equal((await autoLauf({ privat, jetzt: FREITAG_10, lauf: leer.lauf, telegramSenden: ohneTelegram })).schritt, 'nichts-zu-zahlen');
  assert.equal(liesEntwurf(privat).zahlungen, 0);
  // Gleiche Lage: neu gerechnet, aber unveraendert und still
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf: leer.lauf, telegramSenden: ohneTelegram })).schritt, 'unveraendert');
  assert.equal(leer.aufrufe.length, 2, 'jede Stunde ein neuer Probelauf');
  // Nachmittags kommt eine Rechnung dazu (oder eine Entscheidung, ein neuer Auszug): neuer Entwurf, Karte, Telegram
  mitTelegram(privat);
  const texte = [];
  const r = await autoLauf({ privat, jetzt: new Date('2026-12-04T13:00:00Z'), lauf: fakeLauf().lauf, telegramSenden: async m => { texte.push(m.text); } });
  assert.equal(r.schritt, 'wartet-freigabe');
  assert.equal(r.zahlungen, 2);
  assert.match(texte[0], /^Sammelüberweisung wartet auf Freigabe: 2 Zahlungen/);
  assert.equal(offeneFreigaben(privat, FREITAG_10).offen.filter(k => k.quelle === 'zahlung' && k.art === ART_ZAHLUNG.freigabe).length, 1);
});

const mitFeldern = (lauf, felder) => opt => Object.assign(lauf(opt), felder);

test('S03#0: frischer, aber gesperrter Auszug (Lücke) meldet sich per Telegram und Karte wie ein fehlender', async () => {
  const privat = mitTelegram(privatOrdner());
  const texte = [];
  // Mit Luecke stellt die Auswahl jede offene Rechnung auf unklar: 0 Zahlungen
  const lauf = mitFeldern(fakeLauf({ auszugBis: '2026-12-03', zeilen: ZEILEN.slice(2) }).lauf, { bankLuecke: '2026-11-20 bis 2026-11-25', bankDateienNichtLesbar: 0, bankZeilenNichtLesbar: 0 });
  const r = await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: async m => { texte.push(m.text); } });
  assert.equal(r.schritt, 'auszug-fehlt');
  assert.equal(texte.length, 1);
  assert.match(texte[0], /^Sammelüberweisung: Kontoauszug gesperrt – Kontoauszug lückenhaft \(2026-11-20 bis 2026-11-25\): bitte Commerzbank-Umsätze ab 2026-11-20 bis heute als CSV/);
  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  assert.equal(karte.art, ART_ZAHLUNG.auszug);
  assert.match(karte.zusatz, /lückenhaft \(2026-11-20 bis 2026-11-25\)/);
  // Erinnerung am naechsten Tag nennt weiter die Luecke
  assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-05T08:00:00Z'), lauf, telegramSenden: async m => { texte.push(m.text); } })).schritt, 'erinnert');
  assert.match(texte[1], /^Erinnerung Sammelüberweisung: Kontoauszug gesperrt – Kontoauszug lückenhaft/);
  // Neuer 30-Tage-Export schliesst die Luecke: Freigabe-Entwurf
  const r2 = await autoLauf({ privat, jetzt: new Date('2026-12-05T09:00:00Z'), lauf: fakeLauf({ auszugBis: '2026-12-04' }).lauf, telegramSenden: async m => { texte.push(m.text); } });
  assert.equal(r2.schritt, 'wartet-freigabe');
  assert.ok(!/DE\d{2}/.test(texte.join(' ')), 'keine IBAN');
});

test('S03#0: unlesbare Datei im Ordner bank-export: Telegram verlangt Entfernen oder Ersetzen, ohne Dateinamen', async () => {
  const privat = mitTelegram(privatOrdner());
  const texte = [];
  const lauf = mitFeldern(fakeLauf({ auszugBis: '2026-12-03', zeilen: ZEILEN.slice(2) }).lauf, { bankLuecke: null, bankDateienNichtLesbar: 1, bankZeilenNichtLesbar: 2 });
  const r = await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: async m => { texte.push(m.text); } });
  assert.equal(r.schritt, 'auszug-fehlt');
  assert.match(texte[0], /Kontoauszug gesperrt – 1 Datei und 2 Buchungszeilen nicht lesbar: bitte die Datei im Ordner bank-export und in Downloads löschen \(sonst kommt sie von dort zurück\), dann einen neuen Commerzbank-CSV-Export speichern \(letzte Buchung 2026-12-03\)/);
  assert.ok(!/\.csv|DE\d{2}/i.test(texte[0]), texte[0]);
  const frei = zahlungFreigeben(privat, { von: 'test', anstossen: () => {} });
  assert.equal(frei.ok, false, 'nicht freigebbar');
  assert.match(frei.text, /nicht lesbar: bitte die Datei/, 'nennt denselben Grund wie Telegram und Karte');
  assert.doesNotMatch(frei.text, /Kontoauszug fehlt/);
});

for (const [name, mailen, erwartet] of [
  ['Mail gesendet', async ({ ergebnis }) => { ergebnis.pruefFrei = false; return 'gesendet an x'; }, /^Sammelüberweisung gemailt, aber der Zwischenprüfer hat Fehler gefunden – Datei sammeldatei-2026-12-04-100000\.xml \(2 Zahlungen, 363,29 €\) NICHT hochladen\. .*vorgemerkt\.json/],
  ['Sendefehler', async ({ ergebnis }) => { ergebnis.pruefFrei = false; throw new Error('SMTP weg'); }, /^Sammelüberweisung NICHT gemailt .*Zwischenprüfer hat Fehler gefunden .*NICHT hochladen/],
]) {
  test(`S03#2: Zwischenprüfer „NICHT HOCHLADEN“ (${name}): nie versendet, Karte bleibt, Telegram warnt`, async () => {
    const privat = privatOrdner();
    const { lauf } = fakeLauf();
    await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
    const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
    hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', von: 'test', jetzt: FREITAG_10 });
    mitTelegram(privat);
    const texte = [];
    const r = await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, mailen, druck: () => 'd.pdf', telegramSenden: async m => { texte.push(m.text); } });
    assert.equal(r.schritt, 'mail-fehlt');
    const e = liesEntwurf(privat);
    assert.equal(e.stand, 'mail-fehlt');
    assert.equal(e.pruefer, 'fehler');
    assert.equal(texte.length, 1);
    assert.match(texte[0], erwartet);
    assert.ok(!/an verkauf@ gegangen|ins Banking laden/.test(texte[0]), texte[0]);
    const offen = offeneFreigaben(privat, FREITAG_10).offen.filter(k => k.quelle === 'zahlung');
    assert.equal(offen.length, 1);
    assert.equal(offen[0].art, ART_ZAHLUNG.prueferFehler);
    assert.match(offen[0].zusatz, /sammeldatei-2026-12-04-100000\.xml, 2 Zahlungen: .*vorgemerkt\.json/);
    assert.equal((await autoLauf({ privat, jetzt: new Date('2026-12-04T12:00:00Z'), lauf, mailen, druck: () => 'd.pdf', telegramSenden: ohneTelegram })).schritt, 'nichts', 'kein zweiter Schreiblauf');
  });
}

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

test('Freigabe per Wort (Telegram, KI): erkennt nur eindeutige Sätze', () => {
  for (const t of ['freigeben', 'Freigeben!', 'ja freigeben', 'Sammelüberweisung freigeben', 'Sammelueberweisung freigeben bitte', 'gib die Sammelüberweisung frei', 'Zahlungen freigeben', 'Überweisungen freigegeben']) assert.ok(erkenneZahlungFreigabe(t), t);
  assert.equal(erkenneZahlungFreigabe('freigeben').ausdruecklich, false);
  assert.equal(erkenneZahlungFreigabe('Sammelüberweisung freigeben').ausdruecklich, true);
  for (const t of ['nicht freigeben', 'freigeben?', 'soll ich freigeben', 'M3 freigeben', '#1285 freigeben', 'Freigaben', 'was ist freizugeben', 'Fluffy freigeben']) assert.equal(erkenneZahlungFreigabe(t), null, t);
});

test('Freigabe per Wort: gleicher Weg wie der Haken, nur für den wartenden Entwurf', async () => {
  const privat = privatOrdner();
  const { lauf, aufrufe } = fakeLauf();
  const mails = [];
  const mailen = async ({ ergebnis }) => { ergebnis.pruefFrei = true; mails.push(ergebnis); return 'gesendet'; };
  const druck = () => 'druckliste.pdf';
  const angestossen = [];
  const anstossen = () => angestossen.push(1);
  // Kein Entwurf: nichts freizugeben
  assert.equal(zahlungFreigeben(privat, { von: 'test', anstossen }).ok, false);
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, mailen, druck, telegramSenden: ohneTelegram });
  const e = liesEntwurf(privat);
  // Falsche Kennung (anderer Entwurf als gezeigt): abgelehnt
  assert.equal(zahlungFreigeben(privat, { von: 'test', id: 'alt-123', anstossen }).ok, false);
  const r = zahlungFreigeben(privat, { von: 'telegram', herkunft: 'tg42', jetzt: FREITAG_10, anstossen });
  assert.equal(r.ok, true);
  assert.equal(r.id, e.id);
  assert.match(r.text, /2 Zahlungen, 363,29 €/);
  assert.doesNotMatch(r.text, /Muster/, 'Telegram nennt nur Zahlen');
  assert.equal(angestossen.length, 1, 'Dienst sofort angestossen');
  // zweites Mal: schon freigegeben, kein Fehler
  const r2 = zahlungFreigeben(privat, { von: 'claude', jetzt: FREITAG_10, anstossen });
  assert.equal(r2.ok, true);
  assert.match(r2.text, /schon freigegeben/);
  const r3 = await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf, mailen, druck, telegramSenden: ohneTelegram });
  assert.equal(r3.schritt, 'versendet');
  assert.equal(aufrufe.at(-1).schreiben, true);
  assert.equal(mails.length, 1);
  // Nach dem Versand gibt es nichts mehr freizugeben
  assert.equal(zahlungFreigeben(privat, { von: 'test', anstossen }).ok, false);
});

test('Freigabe per Wort gilt nicht bei fehlendem Kontoauszug', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf({ auszugBis: '2026-11-20' });
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: async () => 'ok' });
  const r = zahlungFreigeben(privat, { von: 'test', anstossen: () => {} });
  assert.equal(r.ok, false);
  assert.match(r.text, /Kontoauszug/);
});

test('Freigabe gehört zu genau einem Entwurf: neuer Entwurf braucht neue Freigabe', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf();
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
  const e = liesEntwurf(privat);
  zahlungFreigeben(privat, { von: 'test', anstossen: () => {} });
  schreibeEntwurf(privat, { ...e, id: `${e.woche}-anders00` });
  const r = await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf, telegramSenden: ohneTelegram });
  assert.equal(r.schritt, 'wartet');
});

test('Telegram: „freigeben“ gibt den wartenden Entwurf frei; ohne Entwurf geht ein blosses „freigeben“ den normalen Weg', async () => {
  const { auszugAbholen } = await import('../lib/auszug-telegram.mjs');
  const CHAT = '4242';
  const nachricht = (update_id, text) => ({ update_id, message: { message_id: update_id * 10, chat: { id: Number(CHAT) }, text } });
  const fake = updates => {
    const gesendet = [];
    const holen = async (url, opt = {}) => {
      if (url.endsWith('/getUpdates')) { const { offset } = JSON.parse(opt.body); return { ok: true, status: 200, json: async () => ({ ok: true, result: updates.filter(u => u.update_id >= offset) }) }; }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: true }) };
    };
    return { holen, senden: async m => { gesendet.push(m); }, gesendet, telegram: { ok: true, token: '1:t', chatId: CHAT }, jetzt: () => FREITAG_10 };
  };
  const aufrufe = [];
  const freigeben = (privat, opt) => { aufrufe.push(opt); return zahlungFreigeben(privat, { ...opt, anstossen: () => {} }); };

  // ohne Entwurf: blosses „freigeben“ ist kein Freigabebefehl, „Sammelüberweisung freigeben“ bekommt eine klare Antwort
  const leer = privatOrdner();
  const f1 = fake([nachricht(1, 'freigeben'), nachricht(2, 'Sammelüberweisung freigeben')]);
  const r1 = await auszugAbholen({ privat: leer, iban: 'DE00', ...f1, bestell: null, auskunft: () => null, nebentakte: false, freigeben });
  assert.equal(r1.zahlungFreigabe, 1);
  assert.match(f1.gesendet.at(-1).text, /Keine Sammelüberweisung wartet/);

  const privat = privatOrdner();
  const { lauf } = fakeLauf();
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
  const f2 = fake([nachricht(3, 'Freigeben')]);
  const r2 = await auszugAbholen({ privat, iban: 'DE00', ...f2, bestell: null, auskunft: () => null, nebentakte: false, freigeben });
  assert.equal(r2.zahlungFreigabe, 1);
  assert.equal(aufrufe.at(-1).von, 'telegram');
  assert.match(f2.gesendet.at(-1).text, /Sammelüberweisung freigegeben: 2 Zahlungen, 363,29 €/);
  assert.ok(fs.existsSync(path.join(privat, 'zahlungen', `freigabe-${liesEntwurf(privat).id}.json`)));
});

test('Codex #2979: alte Nachricht, Antwort auf alte Ankündigung, Weiterleitung und blosse Zuständigkeit', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf();
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden: ohneTelegram });
  const e = liesEntwurf(privat);
  const nix = () => {};
  // Nachricht vor dem Entwurf geschrieben
  assert.equal(zahlungFreigeben(privat, { von: 't', nachrichtAm: new Date(Date.parse(e.erstelltAm) - 60_000), anstossen: nix }).ok, false);
  // Antwort auf eine Ankuendigung ohne Kennung (alt) oder mit Kennung einer anderen Woche
  assert.equal(zahlungFreigeben(privat, { von: 't', bezug: 'Sammelüberweisung wartet auf Freigabe: 2 Zahlungen, 363,29 €, 1 von Hand.', anstossen: nix }).ok, false);
  assert.equal(zahlungFreigeben(privat, { von: 't', bezug: `Sammelüberweisung wartet auf Freigabe: 2 Zahlungen, 363,29 €. [Z-2026-11-27-${e.id.slice(-8)}]`, anstossen: nix }).ok, false);
  assert.equal(liesEntwurf(privat).stand, 'wartet-freigabe');
  // Gleiche Zahl und Summe, aber andere Kennung (andere Rechnungen): gilt nicht
  assert.equal(zahlungFreigeben(privat, { von: 't', bezug: 'Sammelüberweisung wartet auf Freigabe: 2 Zahlungen, 363,29 €, 1 von Hand. Antworte „freigeben“. [Z-2026-12-04-00000000]', anstossen: nix }).ok, false);
  // Weitergeleitetes „freigeben“ geht nicht den Freigabeweg
  const { auszugAbholen } = await import('../lib/auszug-telegram.mjs');
  const aufrufe = [];
  const holen = async (url, opt = {}) => {
    if (url.endsWith('/getUpdates')) { const { offset } = JSON.parse(opt.body); return { ok: true, status: 200, json: async () => ({ ok: true, result: [{ update_id: 9, message: { message_id: 90, chat: { id: 4242 }, text: 'freigeben', forward_date: 1765450000 } }].filter(u => u.update_id >= offset) }) }; }
    return { ok: true, status: 200, json: async () => ({ ok: true, result: true }) };
  };
  const r = await auszugAbholen({ privat, iban: 'DE00', holen, senden: async () => {}, telegram: { ok: true, token: '1:t', chatId: '4242' }, jetzt: () => FREITAG_10, bestell: null, auskunft: () => null, nebentakte: false, freigeben: (...a) => { aufrufe.push(a); return { ok: true, text: '' }; } });
  assert.equal(r.zahlungFreigabe, undefined);
  assert.equal(aufrufe.length, 0);
  // Passende Antwort gilt; ein Dashboard-Eintrag nur mit Zustaendigkeit verdraengt sie nicht
  assert.equal(zahlungFreigeben(privat, { von: 't', bezug: `Sammelüberweisung wartet auf Freigabe: 2 Zahlungen, 363,29 €, 1 von Hand. [Z-${e.id}]`, nachrichtAm: new Date(Date.parse(e.erstelltAm) + 1000), anstossen: nix }).ok, true);
  const { freigabeNummer } = await import('../lib/freigabe-liste.mjs');
  fs.writeFileSync(path.join(privat, 'sekretaer', 'freigaben.json'), JSON.stringify({ [freigabeNummer('zahlung', e.id)]: { zustaendig: { wer: 'tobias', seit: FREITAG_10.toISOString() } } }));
  const r2 = await autoLauf({ privat, jetzt: new Date('2026-12-04T10:00:00Z'), lauf, mailen: async ({ ergebnis }) => { ergebnis.pruefFrei = true; return 'gesendet'; }, druck: () => 'd.pdf', telegramSenden: ohneTelegram });
  assert.equal(r2.schritt, 'versendet');
});

test('Prueferwarnung bleibt ueber den Wochenwechsel offen, bis sie abgehakt ist (Codex #3217)', async () => {
  const privat = privatOrdner();
  const { lauf } = fakeLauf();
  const telegramSenden = async () => {};
  await autoLauf({ privat, jetzt: FREITAG_10, lauf, telegramSenden });
  const karte = offeneFreigaben(privat, FREITAG_10).offen.find(k => k.quelle === 'zahlung');
  hakeAb(privat, { nummer: karte.nummer, status: 'erledigt', von: 'test', jetzt: FREITAG_10 });
  await autoLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), lauf, mailen: async ({ ergebnis }) => { ergebnis.pruefFrei = false; return 'keine Mail: x'; }, druck: () => 'd.pdf', telegramSenden });
  const warnungen = wann => offeneFreigaben(privat, wann).offen.filter(k => k.art === ART_ZAHLUNG.prueferFehler);
  const [w] = warnungen(FREITAG_10);
  assert.match(w.zusatz, /keine Mail mit Bericht/);
  // Zwei neue Wochen: die Warnung steht weiter neben dem neuen Entwurf.
  for (const [tag, bis] of [['2026-12-11', '2026-12-10'], ['2026-12-18', '2026-12-17']]) {
    const jetzt = new Date(`${tag}T09:30:00Z`);
    await autoLauf({ privat, jetzt, lauf: fakeLauf({ auszugBis: bis }).lauf, telegramSenden });
    assert.equal(liesEntwurf(privat).stand, 'wartet-freigabe', tag);
    assert.deepEqual(warnungen(jetzt).map(k => k.nummer), [w.nummer], tag);
  }
  const danach = new Date('2026-12-30T09:30:00Z');
  hakeAb(privat, { nummer: w.nummer, status: 'erledigt', von: 'test', jetzt: danach });
  await autoLauf({ privat, jetzt: danach, lauf: fakeLauf({ auszugBis: '2026-12-29' }).lauf, telegramSenden });
  assert.equal(warnungen(danach).length, 0);
  assert.equal(liesEntwurf(privat).offeneWarnungen, undefined);
});
