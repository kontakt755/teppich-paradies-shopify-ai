import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aufbereiten } from '../lib/bestelluebersicht.mjs';
import { pruefeStammdaten, bestellmail } from '../lib/lieferanten.mjs';
import { markiereLagerware } from '../lib/lagerware.mjs';
import { leseAlle, positionKey, auftragsstatusPfad, setzeStatusPositionen } from '../lib/auftragsstatus.mjs';
import { offeneFreigaben } from '../lib/freigabe-liste.mjs';
import {
  vorschlaege, telegramText, erkenneBefehl, merkeEntscheidung, bestellLauf, rueckmeldungen, vorschlaegeFuerBericht, markiereGemeldet,
  bestellPfade, leseVorschlagsDatei, postfachAbgleich, mailVorschau, schwaerzeMailText, selbstBestelltAbhaken,
} from '../lib/bestell-assistent.mjs';
import { postfachTrefferPfad, kopfAuswerten, ordneMailZu, domainKarte, postfachBefund, MAX_TREFFER_JE_SUCHE } from '../lib/bestell-postfachabgleich.mjs';

// Nur erfundene Daten: Pseudonyme (Lieferant A/B, *.example), erfundene Kunden.
const JETZT = new Date('2026-12-06T10:00:00Z');
const mf = (namespace, key, value) => ({ namespace, key, value });

function zeile({ id, sku, title, variantTitle = null, quantity = 1, einkauf = [], custom = [] }) {
  return {
    id: `gid://shopify/LineItem/${id}`, sku, title, variantTitle, quantity, currentQuantity: quantity, unfulfilledQuantity: quantity,
    customAttributes: [],
    originalUnitPriceSet: { shopMoney: { amount: '19.90', currencyCode: 'EUR' } },
    variant: {
      id: `gid://shopify/ProductVariant/${id}`, sku, title: variantTitle ?? 'Default Title',
      metafields: { nodes: einkauf.map(([k, v]) => mf('einkauf', k, v)) },
      lieferant: { nodes: [] },
      product: { id: `gid://shopify/Product/${id}`, handle: `testprodukt-${id}`, title, productType: null, metafields: { nodes: custom.map(([k, v]) => mf('custom', k, v)) }, grosshandel: { nodes: [] } },
    },
  };
}
function bestellung(nr, zeilen, extra = {}) {
  return {
    id: `gid://shopify/Order/9000${nr}`, name: `#100${nr}`, createdAt: '2026-12-04T10:00:00Z', cancelledAt: null,
    displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
    customer: { id: `gid://shopify/Customer/500${nr}`, displayName: 'Erika Testkundin', email: 'erika.testkundin@example.invalid' },
    shippingAddress: { name: 'Erika Testkundin', address1: 'Teststraße 7', zip: '12345', city: 'Teststadt', country: 'Deutschland', phone: '+49 170 5550123' },
    lineItems: { nodes: zeilen }, ...extra,
  };
}
const paket = zeile({ id: 1, sku: 'TEST-A-1', title: 'Testdiele Eiche', variantTitle: 'Natur', quantity: 3,
  einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-4711'], ['farbnummer', '012'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], custom: [['qm_pro_paket', '2,2']] });
const portalWare = zeile({ id: 2, sku: 'TEST-B-1', title: 'Testmatte', variantTitle: 'Anthrazit', quantity: 2,
  einkauf: [['lieferant', 'B'], ['artikelnummer', 'B-77'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_TO_TP']] });
const lagerWare = zeile({ id: 3, sku: 'LAGER-1', title: 'Testunterlage', variantTitle: 'Grau', quantity: 1,
  einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-5000'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_TO_TP']] });
const muster = zeile({ id: 4, sku: 'M-TEST-1', title: 'Muster Testteppich', variantTitle: 'Grau' });
const zweiter = zeile({ id: 5, sku: 'TEST-A-2', title: 'Testfliese', variantTitle: 'Weiß', quantity: 1,
  einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-9000'], ['farbnummer', '020'], ['bestelleinheit', 'stueck'], ['route', 'SUPPLIER_TO_TP']] });

function stammdaten(aendere = x => x) {
  return pruefeStammdaten(aendere({
    absender: { firma: 'Testfirma GmbH', kontaktName: 'Erika Beispiel', lieferanschrift: { name: 'Testfirma GmbH', strasse: 'Musterweg 1', plz: '00000', ort: 'Musterstadt', land: 'Deutschland' },
      kettelservice: { name: 'Test-Kettelei', strasse: 'Kettelweg 5', plz: '00001', ort: 'Musterstadt', telefon: '+49 30 2222222' } },
    lieferanten: {
      A: { anzeigename: 'Lieferant A', kundennummer: 'K-000001', ware: { weg: 'mail', mail: 'bestellung@lieferant-a.example', lieferung: 'kunde' }, muster: { weg: 'mail', mail: 'muster@lieferant-a.example', lieferung: 'laden' } },
      B: { anzeigename: 'Lieferant B', kundennummer: 'K-000002', ware: { weg: 'portal', portalUrl: 'https://lieferant-b.example/haendler' }, muster: { weg: 'mail', mail: 'muster@lieferant-b.example', lieferung: 'laden' } },
    },
  }));
}

function umgebung(t, { orders = null, stamm = stammdaten() } = {}) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-bestell-assistent-'));
  t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  const exportDatei = path.join(privat, 'bestelluebersicht', 'orders.json');
  fs.mkdirSync(path.dirname(exportDatei), { recursive: true });
  fs.writeFileSync(exportDatei, '{}');
  fs.utimesSync(exportDatei, JETZT, JETZT);
  const u = { privat, stamm, exportDatei, statusFile: auftragsstatusPfad(privat), pfade: bestellPfade(privat), mails: [], jetzt: JETZT };
  u.modell = aufbereiten({ orders: orders || [bestellung(1, [paket]), bestellung(2, [portalWare]), bestellung(3, [muster]), bestellung(4, [paket], { displayFinancialStatus: 'PENDING' })] }, { jetzt: JETZT });
  markiereLagerware(u.modell, [{ skuPraefix: 'LAGER', hinweis: null }]);
  u.kontext = () => ({ modell: u.modell, stammdaten: u.stamm, exportGueltig: true, statusAlle: leseAlle(u.statusFile) });
  u.postfach = () => ({ zugang: { host: 'mail.example.invalid', port: 465, benutzer: 'buero@example.invalid', passwort: 'synthetisch', absender: 'buero@example.invalid', absenderName: 'Testfirma', kopie: 'buero@example.invalid' } });
  u.senden = async (_zugang, mail) => { u.mails.push(mail); return { messageId: mail.messageId }; };
  u.json = (datei, wert) => { fs.mkdirSync(path.dirname(datei), { recursive: true }); fs.writeFileSync(datei, JSON.stringify(wert), { mode: 0o600 }); };
  u.schalter = (wert = { aktiv: true, bccBis: '2026-12-20' }) => u.json(u.pfade.konfig, wert);
  /** Ergebnis des Postfach-Abgleichs ablegen: alle Bestellungen des Modells geprueft, `treffer` je Nummer. */
  u.postfachCache = ({ treffer = {}, am = JETZT, geprueft = null } = {}) =>
    u.json(postfachTrefferPfad(privat), { version: 2, geprueftAm: am.toISOString(), geprueft: geprueft ?? u.modell.auftraege.map(a => a.name), abgedeckt: ['A', 'B'], treffer });
  u.postfachCache();
  u.vorschlaege = (jetzt = JETZT) => vorschlaege({ privat, jetzt, kontext: u.kontext });
  u.lauf = (extra = {}) => bestellLauf({ privat, kontext: u.kontext, jetzt: JETZT, senden: u.senden, postfach: u.postfach, ...extra });
  u.finde = (liste, bestellnummer, lieferant = 'A') => liste.find(v => v.bestellnummer === bestellnummer && v.lieferant === lieferant);
  /** "ja" des Inhabers zu B<n> (mit Schalter an). */
  /** Der Sekretaer hat die aktuellen Vorschlaege gezeigt (nur gezeigte Fassungen sind bestellbar). */
  u.zeigen = () => markiereGemeldet(privat, leseVorschlagsDatei(privat)?.vorschlaege || [], JETZT);
  u.ja = (nr, extra = {}) => { u.zeigen(); return merkeEntscheidung(privat, { nr, aktion: 'ja', ...extra }, { jetzt: JETZT }); };
  return u;
}

// ---------------------------------------------------------------- Vorschlaege

test('Vorschlaege: nur bezahlte Ware, Muster und Lagerware nie, Portal-Lieferant nur als Hinweis', t => {
  const u = umgebung(t, { orders: [bestellung(1, [paket, lagerWare]), bestellung(2, [portalWare]), bestellung(3, [muster]), bestellung(4, [paket], { displayFinancialStatus: 'PENDING' }), bestellung(5, [paket], { displayFinancialStatus: 'PARTIALLY_REFUNDED' })] });
  const liste = u.vorschlaege();
  assert.deepEqual(liste.map(v => [v.kennung, v.bestellnummer, v.lieferant, v.nurHinweis]), [['B1', '#1001', 'A', false], ['B2', '#1002', 'B', true], ['B3', '#1005', 'A', true]]);
  const a = liste[0];
  assert.equal(a.positionen.length, 1, 'Lagerware ist nicht dabei');
  assert.equal(a.lagerAusgenommen, 1);
  assert.equal(a.positionen[0].artikelnummer, 'A-4711');
  assert.equal(a.optionen[0].weg, 'kunde');
  assert.match(a.optionen[0].grund, /Standardweg|liefert direkt/);
  assert.ok(a.optionen.length >= 2 && a.optionen.length <= 3, 'Empfehlung plus bis zu 2 Alternativen');
  assert.deepEqual(a.optionen.map(o => o.nr), a.optionen.map((_, i) => i + 1));
  assert.ok(a.optionen.some(o => o.weg === 'laden'));
  assert.match(a.optionen[0].mails[0].text, /Kommission #1001/);
  assert.deepEqual(a.optionen[0].mails[0].an, 'bestellung@lieferant-a.example');
  assert.match(liste[1].grundHinweis, /Portal/);
  assert.match(liste[2].grundHinweis, /teilweise erstattet/);
  assert.equal(u.finde(liste, '#1003'), undefined, 'reine Musterbestellung');
  assert.equal(u.finde(liste, '#1004'), undefined, 'unbezahlt');
  assert.equal(fs.statSync(u.pfade.vorschlaege).mode & 0o777, 0o600);
});

test('Kurznummern sind stabil: gleiche Bestellung behaelt B<n>, neue bekommt die naechste, Nummern kehren nie zurueck', t => {
  const u = umgebung(t);
  const erste = u.vorschlaege();
  assert.equal(u.finde(erste, '#1001').kennung, 'B1');
  u.modell = aufbereiten({ orders: [bestellung(0, [zweiter]), bestellung(1, [paket]), bestellung(2, [portalWare])] }, { jetzt: JETZT });
  const zweite = u.vorschlaege(new Date(JETZT.getTime() + 5 * 60_000));
  assert.equal(u.finde(zweite, '#1001').kennung, 'B1');
  assert.equal(u.finde(zweite, '#1000').kennung, 'B3', 'B2 gehoert #1002/B');
  u.modell = aufbereiten({ orders: [bestellung(1, [paket])] }, { jetzt: JETZT });
  u.vorschlaege(new Date(JETZT.getTime() + 10 * 60_000));
  u.modell = aufbereiten({ orders: [bestellung(1, [paket]), bestellung(6, [paket])] }, { jetzt: JETZT });
  const dritte = u.vorschlaege(new Date(JETZT.getTime() + 15 * 60_000));
  assert.equal(u.finde(dritte, '#1006').kennung, 'B4');
});

test('Vorschlaege ohne kontext lesen nur die Datei; ohne Datei leer; kaputte Datei ist ein Fehler', t => {
  const u = umgebung(t);
  assert.deepEqual(vorschlaege({ privat: u.privat }), []);
  u.vorschlaege();
  assert.equal(vorschlaege({ privat: u.privat }).length, 2);
  fs.writeFileSync(u.pfade.vorschlaege, '{kaputt');
  assert.throws(() => vorschlaege({ privat: u.privat }), /beschädigt/);
  assert.throws(() => u.vorschlaege(), /beschädigt/, 'nie still leer lesen und die Nummern ueberschreiben');
});

test('Ungeklaerter Einkauf (Lieferant fehlt in den Stammdaten, ohne Weg) ist nur ein Hinweis, nie geraten', t => {
  const u = umgebung(t, { stamm: stammdaten(x => { delete x.lieferanten.A.ware.mail; return x; }) });
  const v = u.finde(u.vorschlaege(), '#1001');
  assert.equal(v.nurHinweis, true);
  assert.deepEqual(v.optionen, []);
  assert.match(v.grundHinweis, /Stammdaten fehlen|Mailadresse/);
});

test('Veraltete, aeltere Bestellungen und Test/Storno kommen nicht vor', t => {
  const alt = bestellung(1, [paket], { createdAt: '2026-10-01T10:00:00Z' });
  const storno = bestellung(2, [paket], { cancelledAt: '2026-12-05T10:00:00Z' });
  const test_ = bestellung(3, [paket], { tags: ['TESTBESTELLUNG'] });
  const u = umgebung(t, { orders: [alt, storno, test_, bestellung(5, [paket])] });
  assert.deepEqual(u.vorschlaege().map(v => v.bestellnummer), ['#1005']);
});

// ---------------------------------------------------------------- Telegram-Text

test('Telegram-Text: kompakt, mit Vorschlag und Alternativen, ohne Namen, Anschriften, Telefon, Preise', t => {
  const u = umgebung(t);
  const text = telegramText(u.vorschlaege());
  assert.match(text, /B1 · #1001 · 1 Pos\.: 3 paket Testdiele Eiche Natur/);
  assert.match(text, /→ Vorschlag: Lieferant A direkt an den Kunden \(/);
  assert.match(text, /Alternativen: 2\) an den Laden/);
  assert.match(text, /B2 · #1002 .*\n→ Bitte selbst bestellen \(Lieferant B\)/);
  assert.match(text, /„B3 ja“/);
  for (const verboten of ['Erika', 'Testkundin', 'Teststraße', '12345', 'Teststadt', '5550123', 'Tel', '€', 'EUR', 'erika.testkundin', 'Musterweg', 'K-000001', 'lieferant-a.example']) {
    assert.equal(text.includes(verboten), false, `"${verboten}" darf nicht in Telegram stehen`);
  }
  assert.equal(telegramText([]), '');
  assert.match(telegramText(u.vorschlaege(), { aktiv: false }), /noch ausgeschaltet/);
});

// ---------------------------------------------------------------- Befehle

test('erkenneBefehl: Antworten, mehrere in einer Nachricht, gesprochen', () => {
  const f = (text, opt) => { const r = erkenneBefehl(text, opt); return [r.befehle.map(({ nr, aktion, option, weg }) => [nr, aktion, option ?? weg ?? null]), r.unklar.length]; };
  assert.deepEqual(f('B3 ja'), [[[3, 'ja', null]], 0]);
  assert.deepEqual(f('b3 JA!'), [[[3, 'ja', null]], 0]);
  assert.deepEqual(f('B 3: ja bitte'), [[[3, 'ja', null]], 0]);
  assert.deepEqual(f('B3 1'), [[[3, 'ja', null]], 0], '1 ist der Vorschlag');
  assert.deepEqual(f('B3 2'), [[[3, 'option', 2]], 0]);
  assert.deepEqual(f('B3 laden'), [[[3, 'weg', 'laden']], 0]);
  assert.deepEqual(f('B3 abholen'), [[[3, 'weg', 'abholung']], 0]);
  assert.deepEqual(f('B3 kunde'), [[[3, 'weg', 'kunde']], 0]);
  assert.deepEqual(f('B3 Kettler'), [[[3, 'weg', 'kettler']], 0]);
  assert.deepEqual(f('B3 nein'), [[[3, 'selbst', null]], 0]);
  assert.deepEqual(f('B3 selbst'), [[[3, 'selbst', null]], 0]);
  assert.deepEqual(f('B3 mach ich selbst'), [[[3, 'selbst', null]], 0], '"mach" darf hier nicht Ja heissen');
  assert.deepEqual(f('B3 später'), [[[3, 'spaeter', null]], 0]);
  assert.deepEqual(f('B3 ja B4 laden'), [[[3, 'ja', null], [4, 'weg', 'laden']], 0]);
  assert.deepEqual(f('b3 ja, b4 nein und b12 später'), [[[3, 'ja', null], [4, 'selbst', null], [12, 'spaeter', null]], 0]);
  assert.deepEqual(f('B drei ja'), [[[3, 'ja', null]], 0]);
  assert.deepEqual(f('Bee vier zwei'), [[[4, 'option', 2]], 0]);
  assert.deepEqual(f('be zwölf abholung'), [[[12, 'weg', 'abholung']], 0]);
});

test('erkenneBefehl: unklar statt raten - widerspruechlich, ohne Antwort, unbekannte Nummer, kein Befehl', () => {
  assert.equal(erkenneBefehl('B3 ja nein').befehle.length, 0);
  assert.match(erkenneBefehl('B3 ja nein').unklar[0].grund, /widersprechen/);
  assert.equal(erkenneBefehl('B3 ja laden').befehle.length, 0);
  assert.equal(erkenneBefehl('B3').befehle.length, 0);
  assert.equal(erkenneBefehl('B3').unklar.length, 1);
  assert.equal(erkenneBefehl('B3 vielleicht').unklar.length, 1);
  const r = erkenneBefehl('B3 ja B9 ja', { bekannt: [3, 4] });
  assert.deepEqual(r.befehle.map(b => b.nr), [3]);
  assert.match(r.unklar[0].grund, /B9 kenne ich nicht/);
  assert.equal(erkenneBefehl('B9 Kisten', { bekannt: [3] }).unklar.length, 0, 'unbekannte Nummer ohne Antwort war kein Befehl');
  for (const kein of ['Hallo Welt', 'Bestellung wegen Lieferung', 'ab3 ja', '', null, undefined]) {
    const r2 = erkenneBefehl(kein);
    assert.deepEqual([r2.erkannt, r2.befehle.length, r2.unklar.length], [false, 0, 0], String(kein));
  }
});

// ---------------------------------------------------------------- Entscheidung merken

test('merkeEntscheidung schreibt NUR die Entscheidung, nie auftragsstatus.json; Ja nur mit Schalter und zu bestellbarem Vorschlag', t => {
  const u = umgebung(t);
  u.vorschlaege();
  // Schalter aus: kein Ja annehmen.
  const aus = u.ja(1);
  assert.equal(aus.ok, false);
  assert.match(aus.text, /ausgeschaltet/);
  assert.equal(fs.existsSync(u.pfade.entscheidungen), false);
  u.schalter();
  const ok = u.ja(1);
  assert.equal(ok.ok, true);
  assert.match(ok.text, /B1 · #1001: Lieferant A direkt an den Kunden – ich bestelle jetzt/);
  const d = JSON.parse(fs.readFileSync(u.pfade.entscheidungen, 'utf8')).entscheidungen;
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].kennung, d[0].aktion, d[0].option, d[0].bestellnummer], ['B1', 'ja', 1, '#1001']);
  assert.ok(d[0].optionStand);
  assert.equal(fs.existsSync(u.statusFile), false, 'der Telegram-Prozess schreibt nie den Auftragsstatus');
  assert.equal(fs.existsSync(u.pfade.journal), false);
  // Portal-Lieferant (B2) laesst sich nicht bestellen, aber ruhen lassen.
  const hinweis = u.ja(2);
  assert.equal(hinweis.ok, false);
  assert.match(hinweis.text, /nicht automatisch bestellen/);
  assert.equal(merkeEntscheidung(u.privat, { nr: 2, aktion: 'selbst' }, { jetzt: JETZT }).ok, true);
  // Unbekannte Nummer, nicht vorhandene Alternative und unbekannter Weg.
  assert.match(u.ja(99).text, /B99 kenne ich nicht \(offen: B1/);
  assert.match(merkeEntscheidung(u.privat, { nr: 1, aktion: 'option', option: 9 }, { jetzt: JETZT }).text, /Alternative 9 gibt es nicht/);
  assert.match(merkeEntscheidung(u.privat, { nr: 1, aktion: 'weg', weg: 'abholung' }, { jetzt: JETZT }).text, /Weg „abholung“ gibt es hier nicht/);
  // Zu alter Vorschlagsstand.
  assert.match(merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: new Date(JETZT.getTime() + 31 * 60_000) }).text, /zu alt/);
  // Neue Entscheidung zur selben Bestellung ersetzt die alte, noch nicht verarbeitete.
  merkeEntscheidung(u.privat, { nr: 1, aktion: 'weg', weg: 'laden' }, { jetzt: JETZT });
  const neu = JSON.parse(fs.readFileSync(u.pfade.entscheidungen, 'utf8')).entscheidungen.filter(e => e.schluessel === '#1001|A');
  assert.equal(neu.length, 1);
  assert.equal(neu[0].option, 2);
});

// ---------------------------------------------------------------- Lauf: Senden

test('ohne Schalter, mit aktiv:false oder defekter Datei wird nie gesendet', async t => {
  const u = umgebung(t);
  u.vorschlaege(); u.schalter(); u.ja(1);
  for (const [name, wert] of [['fehlt', null], ['aus', { aktiv: false }], ['defekt', 'kaputt{']]) {
    if (wert === null) fs.rmSync(u.pfade.konfig); else if (typeof wert === 'string') fs.writeFileSync(u.pfade.konfig, wert); else u.schalter(wert);
    const r = await u.lauf();
    assert.ok(['inaktiv', 'konfig-defekt'].includes(r.status), name);
    assert.equal(u.mails.length, 0, name);
  }
  assert.equal(fs.existsSync(u.statusFile), false);
});

test('ohne Ja des Inhabers wird nie gesendet, auch nicht mit Schalter', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege();
  assert.deepEqual(await u.lauf(), { status: 'ok', verschickt: 0 });
  assert.equal(u.mails.length, 0);
  assert.equal(fs.existsSync(u.statusFile), false);
});

test('Ja: sendet genau einmal, vermerkt Bestellt mit Weg, BCC in den ersten 14 Tagen, Rueckmeldung ohne Namen', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  const r = await u.lauf();
  assert.deepEqual([r.status, r.verschickt], ['ok', 1]);
  assert.equal(u.mails.length, 1);
  const mail = u.mails[0];
  assert.deepEqual(mail.an, ['bestellung@lieferant-a.example']);
  assert.deepEqual(mail.bcc, ['buero@example.invalid']);
  assert.match(mail.text, /A-4711/);
  assert.match(mail.text, /Teststraße 7/, 'Direktlieferung: Anschrift des Kunden gehoert in die Mail an den Lieferanten');
  assert.match(mail.betreff, /^Bestellung – Kd\.-Nr\. K-000001 – #1001/);
  const key = positionKey(u.modell.auftraege.find(a => a.name === '#1001').id, u.modell.auftraege.find(a => a.name === '#1001').positionen[0].lineItemId);
  const e = leseAlle(u.statusFile)[key];
  assert.equal(e.status, 'bestellt');
  assert.equal(e.ueber, 'kunde');
  assert.equal(e.ueberQuelle, 'dialog');
  assert.equal(e.uebernahme, null);
  const m = rueckmeldungen(u.privat);
  assert.equal(m.length, 1);
  assert.equal(m[0].art, 'bestellt');
  assert.equal(m[0].text, 'B1 · #1001: bestellt bei Lieferant A (direkt an den Kunden), Auftragsbestätigung angefragt.');
  assert.equal(/Erika|Teststraße|12345/.test(JSON.stringify(m)), false);
  // Zweiter Lauf und nachgezogene Vorschlaege: nichts mehr zu tun, kein Doppelversand.
  assert.deepEqual(await u.lauf(), { status: 'ok', verschickt: 0 });
  assert.equal(u.mails.length, 1);
  assert.equal(u.finde(u.vorschlaege(), '#1001'), undefined, 'bestellt: kein Vorschlag mehr');
});

test('BCC nur bis zum Stichtag', async t => {
  const u = umgebung(t);
  u.schalter({ aktiv: true, bccBis: '2026-12-05' }); u.vorschlaege(); u.ja(1);
  await u.lauf();
  assert.equal(u.mails.length, 1);
  assert.equal(u.mails[0].bcc, undefined);
});

test('Alternative "laden" wird als Laden-Bestellung gesendet und vermerkt', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.zeigen();
  assert.equal(merkeEntscheidung(u.privat, { nr: 1, aktion: 'weg', weg: 'laden' }, { jetzt: JETZT }).ok, true);
  await u.lauf();
  assert.equal(u.mails.length, 1);
  assert.match(u.mails[0].text, /Lieferanschrift:\nTestfirma GmbH\nMusterweg 1/);
  assert.equal(u.mails[0].text.includes('Teststraße 7'), false);
  const a = u.modell.auftraege.find(x => x.name === '#1001');
  assert.equal(leseAlle(u.statusFile)[positionKey(a.id, a.positionen[0].lineItemId)].ueber, 'laden');
});

test('Journal verhindert Doppelversand: eine zweite Entscheidung zur selben Position sendet nichts', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  await u.lauf();
  // Dieselbe Position wird (etwa durch Zuruecksetzen) wieder offen - das Journal kennt den Versuch trotzdem.
  fs.rmSync(u.statusFile);
  const stand = u.vorschlaege();
  const v = u.finde(stand, '#1001');
  assert.equal(v, undefined, 'laut Journal schon gesendet/vermerkt: nicht erneut vorschlagen');
  assert.equal(merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: JETZT }).ok, false);
  assert.equal(u.mails.length, 1);
});

test('unklarer Mailversand wird nie wiederholt und braucht einen Menschen', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  const r = await u.lauf({ senden: async () => { throw new Error('Zeitlimit'); } });
  assert.deepEqual([r.status, r.verschickt], ['ok', 0]);
  const journal = JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8'));
  assert.deepEqual(journal.sendungen.map(s => s.status), ['unklar']);
  assert.equal(rueckmeldungen(u.privat)[0].art, 'unklar');
  assert.match(rueckmeldungen(u.privat)[0].text, /ich sende nicht erneut/);
  const a = u.modell.auftraege.find(x => x.name === '#1001');
  const e = leseAlle(u.statusFile)[positionKey(a.id, a.positionen[0].lineItemId)];
  assert.equal(e.status, undefined, 'nicht als bestellt vermerkt');
  assert.equal(e.uebernahme.id, 'bestellassistent', 'Position bleibt reserviert');
  // Weder der naechste Lauf noch ein neues Ja senden etwas.
  const v = u.finde(u.vorschlaege(), '#1001');
  assert.equal(v.nurHinweis, true);
  assert.match(v.grundHinweis, /Ausgang unklar/);
  assert.equal(merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: JETZT }).ok, false);
  await u.lauf();
  assert.equal(u.mails.length, 0);
  assert.equal(JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8')).sendungen.length, 1);
});

test('veraltete Bestelldaten: kein Senden; nach 30 Minuten abgelehnt, Inhaber bestaetigt neu', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  const alt = new Date(JETZT.getTime() - 25 * 60_000);
  fs.utimesSync(u.exportDatei, alt, alt);
  assert.deepEqual(await u.lauf(), { status: 'daten-fehlen', verschickt: 0 });
  assert.equal(u.mails.length, 0);
  assert.equal(rueckmeldungen(u.privat).length, 0, 'noch Geduld: der Abgleich kommt gleich');
  const spaet = new Date(JETZT.getTime() + 31 * 60_000);
  fs.utimesSync(u.exportDatei, JETZT, JETZT);
  assert.equal((await u.lauf({ jetzt: spaet })).status, 'daten-fehlen');
  assert.equal(u.mails.length, 0);
  assert.equal(rueckmeldungen(u.privat)[0].art, 'abgelehnt');
  assert.match(rueckmeldungen(u.privat)[0].text, /nicht aktuell/);
});

test('hat sich der Vorschlag seit dem Ja geaendert, wird nichts gesendet', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  u.stamm = stammdaten(x => { x.lieferanten.A.ware.mail = 'andere@lieferant-a.example'; return x; });
  await u.lauf();
  assert.equal(u.mails.length, 0);
  assert.equal(rueckmeldungen(u.privat)[0].art, 'abgelehnt');
  assert.match(rueckmeldungen(u.privat)[0].text, /geändert/);
});

test('Ja ist nach 48 Stunden verfallen', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  const spaet = new Date(JETZT.getTime() + 49 * 3_600_000);
  fs.utimesSync(u.exportDatei, spaet, spaet);
  await u.lauf({ jetzt: spaet });
  assert.equal(u.mails.length, 0);
  assert.match(rueckmeldungen(u.privat)[0].text, /48 Stunden/);
});

test('ohne Postfach-Zugang wird nichts gesendet und nichts verbraucht', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  const r = await u.lauf({ postfach: () => ({ hinweis: 'postfach.json fehlt' }) });
  assert.equal(r.status, 'postfach-fehlt');
  assert.equal(u.mails.length, 0);
  assert.equal(fs.existsSync(u.pfade.journal), false);
  assert.equal((await u.lauf()).verschickt, 1, 'sobald das Postfach da ist, geht die Bestellung raus');
});

test('"selbst" laesst den Vorschlag ruhen, "spaeter" blendet ihn einen Tag aus - beides ohne Senden', async t => {
  const u = umgebung(t, { orders: [bestellung(1, [paket]), bestellung(2, [zweiter])] });
  u.schalter(); u.vorschlaege();
  assert.equal(merkeEntscheidung(u.privat, { nr: 1, aktion: 'selbst' }, { jetzt: JETZT }).ok, true);
  assert.equal(merkeEntscheidung(u.privat, { nr: 2, aktion: 'spaeter' }, { jetzt: JETZT }).ok, true);
  await u.lauf();
  assert.equal(u.mails.length, 0);
  const liste = u.vorschlaege();
  assert.equal(u.finde(liste, '#1001').ruht.art, 'selbst');
  assert.equal(u.finde(liste, '#1002').ruht.art, 'spaeter');
  assert.equal(telegramText(liste), '');
  assert.deepEqual(rueckmeldungen(u.privat).map(m => m.art).sort(), ['selbst', 'spaeter']);
  // Am Folgetag meldet sich "spaeter" wieder, "selbst" bleibt ruhig, bis sich die Positionen aendern.
  const morgen = new Date(JETZT.getTime() + 25 * 3_600_000);
  fs.utimesSync(u.exportDatei, morgen, morgen);
  const spaeter = u.vorschlaege(morgen);
  assert.equal(u.finde(spaeter, '#1001').ruht.art, 'selbst');
  assert.equal(u.finde(spaeter, '#1002').ruht, null);
});

// ---------------------------------------------------------------- Bericht und Freigabe-Liste

test('vorschlaegeFuerBericht: neu, offen, erledigt; markiereGemeldet verschiebt neu nach offen; veraltet wird gemeldet', async t => {
  const u = umgebung(t);
  assert.deepEqual(vorschlaegeFuerBericht(u.privat, JETZT), { neu: [], offen: [], erledigt: [], veraltet: true });
  u.schalter(); u.vorschlaege();
  let b = vorschlaegeFuerBericht(u.privat, JETZT);
  assert.deepEqual([b.neu.length, b.offen.length, b.erledigt.length, b.veraltet], [2, 0, 0, false]);
  markiereGemeldet(u.privat, b.neu, JETZT);
  b = vorschlaegeFuerBericht(u.privat, JETZT);
  assert.deepEqual([b.neu.length, b.offen.length], [0, 2]);
  u.ja(1);
  await u.lauf();
  b = vorschlaegeFuerBericht(u.privat, JETZT);
  assert.equal(b.erledigt[0].art, 'bestellt');
  assert.equal(vorschlaegeFuerBericht(u.privat, new Date(JETZT.getTime() + 31 * 60_000)).veraltet, true);
  assert.equal(rueckmeldungen(u.privat, { nach: new Date(JETZT.getTime() + 1) }).length, 0);
});

test('Freigabe-Liste: Quelle "bestellung" zeigt Vorschlaege nur mit Nummern, ohne Namen; ruhende und bestellte verschwinden', async t => {
  const u = umgebung(t);
  assert.equal(offeneFreigaben(u.privat, JETZT).offen.filter(v => v.quelle === 'bestellung').length, 0);
  assert.equal(offeneFreigaben(u.privat, JETZT).quellen.some(q => q.name === 'Bestell-Assistent'), false, 'ohne Assistent bleibt die Quelle still');
  u.schalter(); u.vorschlaege();
  const karten = () => offeneFreigaben(u.privat, JETZT, { quellen: ['bestellung'] }).offen;
  assert.deepEqual(karten().map(k => [k.art, k.zusatz, k.abhakbar, k.link]).sort(), [
    ['Bestellung entscheiden', 'B1 · #1001', false, '#/einkauf?abq=%231001'],
    ['Bestellung selbst erledigen', 'B2 · #1002', false, '#/einkauf?abq=%231002'],
  ]);
  assert.equal(/Erika|Teststraße/.test(JSON.stringify(karten())), false);
  assert.equal(offeneFreigaben(u.privat, JETZT).quellen.find(q => q.name === 'Bestell-Assistent').ok, true);
  assert.equal(offeneFreigaben(u.privat, new Date(JETZT.getTime() + 2 * 3_600_000)).quellen.find(q => q.name === 'Bestell-Assistent').ok, false, 'zwei Stunden ohne neuen Stand');
  merkeEntscheidung(u.privat, { nr: 2, aktion: 'selbst' }, { jetzt: JETZT });
  u.ja(1);
  await u.lauf();
  u.vorschlaege();
  assert.deepEqual(karten(), []);
  assert.ok(leseVorschlagsDatei(u.privat));
});

// ---------------------------------------------------------------- Codex-Review #2690

test('erkenneBefehl: Fragen, Bedingungen und Unsicherheit sind nie eine Freigabe', () => {
  for (const text of ['B3 kann ich bestellen?', 'B3 vielleicht laden', 'B3 ja?', 'B3 ja falls lieferbar', 'B3 laden oder kunde', 'B3 soll ich?', 'B3 auf keinen Fall bestellen', 'B3 unter Vorbehalt bestellen', 'B3 ja danke Erika', 'Nicht B3 bestellen', 'Falls lieferbar B3 bestellen']) {
    const r = erkenneBefehl(text, { bekannt: [3] });
    assert.equal(r.befehle.length, 0, text);
    assert.equal(r.unklar.length, 1, text);
  }
  assert.equal(erkenneBefehl('B3 ja', { bekannt: [3] }).befehle[0].aktion, 'ja');
});

test('Ja gilt nur fuer die gezeigte Fassung: ungezeigt oder geaendert wird abgelehnt, geaendert neu gemeldet', t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege();
  // Nie gezeigt: kein Ja.
  const r0 = merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: JETZT });
  assert.equal(r0.ok, false);
  assert.match(r0.text, /geändert|nicht gezeigt/);
  u.zeigen();
  // Gezeigte Fassung manipulieren (anderer Stand): Ja wird abgelehnt und der Vorschlag ist wieder „neu“.
  const g = JSON.parse(fs.readFileSync(u.pfade.gemeldet, 'utf8'));
  const sch = Object.keys(g.gemeldet).find(k => k.startsWith('#1001'));
  g.gemeldet[sch].staende = ['anders'];
  fs.writeFileSync(u.pfade.gemeldet, JSON.stringify(g));
  assert.equal(merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: JETZT }).ok, false);
  assert.ok(vorschlaegeFuerBericht(u.privat, JETZT).neu.some(v => v.schluessel === sch));
  // Nur per Schluessel markiert (ohne gezeigte Fassung): kein Ja.
  markiereGemeldet(u.privat, [sch], JETZT);
  assert.equal(merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: JETZT }).ok, false);
  // Alte Eintraege (nur Zeitstempel) gelten als nicht gezeigt.
  g.gemeldet[sch] = JETZT.toISOString();
  fs.writeFileSync(u.pfade.gemeldet, JSON.stringify(g));
  assert.equal(merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: JETZT }).ok, false);
});

test('vor jeder Mail: zurueckgenommene Entscheidung, Abschaltung oder andere Bestellung verhindern den Versand', async t => {
  // Zuruecknahme: nach dem Ja kommt „selbst“ zur selben Bestellung (ersetzt das Ja) - simuliert waehrend des Laufs.
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  const senden = async (z, mail) => { u.mails.push(mail); };
  const kontext = () => { const k = u.kontext(); return k; };
  // Entscheidungsdatei waehrend des Laufs aendern: Postfach-Abruf ist der letzte Schritt vor der Schleife.
  const r = await bestellLauf({ privat: u.privat, kontext, jetzt: JETZT, senden, postfach: () => { merkeEntscheidung(u.privat, { nr: 1, aktion: 'selbst' }, { jetzt: new Date(JETZT.getTime() + 1000) }); return u.postfach(); } });
  assert.equal(r.verschickt, 0);
  assert.equal(u.mails.length, 0);

  // Abschaltung zwischen Postfach und Versand.
  const v = umgebung(t);
  v.schalter(); v.vorschlaege(); v.ja(1);
  const r2 = await bestellLauf({ privat: v.privat, kontext: v.kontext, jetzt: JETZT, senden: v.senden, postfach: () => { v.schalter({ aktiv: false }); return v.postfach(); } });
  assert.equal(r2.verschickt, 0);
  assert.equal(v.mails.length, 0);

  // Position inzwischen von Hand bestellt.
  const w = umgebung(t);
  w.schalter(); w.vorschlaege(); w.ja(1);
  const a = w.modell.auftraege.find(x => x.name === '#1001');
  const r3 = await bestellLauf({ privat: w.privat, kontext: w.kontext, jetzt: JETZT, senden: w.senden, postfach: () => {
    setzeStatusPositionen(w.statusFile, [{ orderId: a.id, lineItemId: a.positionen[0].lineItemId, status: "bestellt", actor: "Test", jetzt: JETZT }]);
    return w.postfach();
  } });
  assert.equal(r3.verschickt, 0);
  assert.equal(w.mails.length, 0);
});

test('ausgeschaltet: „selbst“ und „später“ werden trotzdem verarbeitet, alte Jas verworfen, nie gesendet', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  merkeEntscheidung(u.privat, { nr: 2, aktion: 'selbst' }, { jetzt: JETZT });
  u.schalter({ aktiv: false });
  const r = await u.lauf();
  assert.equal(r.status, 'inaktiv');
  assert.equal(u.mails.length, 0);
  const arten = rueckmeldungen(u.privat).map(m => m.art).sort();
  assert.deepEqual(arten, ['abgelehnt', 'selbst']);
  assert.equal(u.finde(u.vorschlaege(), '#1002', 'B')?.ruht?.art ?? u.vorschlaege().find(v => v.bestellnummer === '#1002')?.ruht?.art, 'selbst');
});

test('Reservierung des Bestell-Assistenten sperrt manuelles „Bestellt“ im zentralen Statusschutz', t => {
  const u = umgebung(t);
  const a = u.modell.auftraege.find(x => x.name === '#1001');
  const key = positionKey(a.id, a.positionen[0].lineItemId);
  u.json(u.statusFile, { version: 1, positionen: { [key]: { orderId: a.id, lineItemId: a.positionen[0].lineItemId, uebernahme: { id: 'bestellassistent', person: 'Bestell-Assistent', seit: JETZT.toISOString() } } } });
  assert.throws(() => setzeStatusPositionen(u.statusFile, [{ orderId: a.id, lineItemId: a.positionen[0].lineItemId, status: 'bestellt', actor: 'mensch', jetzt: JETZT }]), /Mailversand läuft/);
});

test('Mail wird unmittelbar vor dem Versand frisch berechnet: Mengenaenderung im letzten Moment sendet nichts', async t => {
  // Wie oft fragt ein normaler Lauf die Bestelldaten ab? Der letzte Abruf ist die Pruefung direkt vor SMTP.
  const z = umgebung(t);
  z.schalter(); z.vorschlaege(); z.ja(1);
  let n = 0;
  await bestellLauf({ privat: z.privat, kontext: () => { n += 1; return z.kontext(); }, jetzt: JETZT, senden: z.senden, postfach: z.postfach });
  assert.equal(z.mails.length, 1);

  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  let i = 0;
  const kontext = () => {
    i += 1;
    const k = u.kontext();
    if (i < n) return k;
    // Neu eingelesener Export: Kunde hat die Menge geaendert (3 -> 8 Pakete).
    const mehr = { ...paket, quantity: 8, currentQuantity: 8, unfulfilledQuantity: 8 };
    const modell = aufbereiten({ orders: [bestellung(1, [mehr]), bestellung(2, [portalWare])] }, { jetzt: JETZT });
    markiereLagerware(modell, [{ skuPraefix: 'LAGER', hinweis: null }]);
    return { ...k, modell };
  };
  const r = await bestellLauf({ privat: u.privat, kontext, jetzt: JETZT, senden: u.senden, postfach: u.postfach });
  assert.equal(r.verschickt, 0);
  assert.equal(u.mails.length, 0);
  assert.match(rueckmeldungen(u.privat).at(-1).text, /geändert/);
});

// ---------------------------------------------------------------- Postfach-Abgleich (schon per Mail bestellt?)

test('Postfach: gesendete Bestellmail an den Lieferanten zu #1001 macht den Vorschlag zum Hinweis, ohne Betreff im Text', t => {
  const u = umgebung(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:30:00Z', lieferant: 'A' }] } });
  const v = u.finde(u.vorschlaege(), '#1001');
  assert.equal(v.nurHinweis, true);
  assert.deepEqual(v.optionen, []);
  assert.match(v.grundHinweis, /Schon per Mail bestellt \(Bestellmail am 05\.12\.2026 gesendet\).*als bestellt markieren/);
  assert.doesNotMatch(telegramText(u.vorschlaege()), /Testkundin|Betreff/);
});

test('Postfach: Auftragsbestaetigung des Lieferanten (AB) zaehlt ebenso; Treffer eines anderen Lieferanten nicht', t => {
  const u = umgebung(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'ab', am: '2026-12-05T14:00:00Z', lieferant: 'A' }], '#1002': [{ art: 'ab', am: '2026-12-05T14:00:00Z', lieferant: 'B' }] } });
  const liste = u.vorschlaege();
  assert.match(u.finde(liste, '#1001').grundHinweis, /Auftragsbestätigung am 05\.12\.2026 erhalten/);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T14:00:00Z', lieferant: 'B' }] } });
  assert.equal(u.finde(u.vorschlaege(), '#1001').nurHinweis, false, 'Mail an Lieferant B betrifft Lieferant A nicht');
});

test('Postfach: Cache fehlt, ist aelter als 30 Minuten oder kennt die Nummer nicht -> nichts bestellbar', t => {
  const u = umgebung(t);
  fs.rmSync(postfachTrefferPfad(u.privat));
  assert.match(u.finde(u.vorschlaege(), '#1001').grundHinweis, /Postfach noch nicht/);
  u.postfachCache({ am: new Date(JETZT.getTime() - 31 * 60_000) });
  const alt = u.finde(u.vorschlaege(), '#1001');
  assert.equal(alt.nurHinweis, true);
  assert.match(alt.grundHinweis, /Postfach noch nicht/);
  u.postfachCache({ geprueft: ['#9999'] });
  assert.equal(u.finde(u.vorschlaege(), '#1001').nurHinweis, true, 'neue Bestellung, noch nicht gesucht');
  u.postfachCache({ am: new Date(JETZT.getTime() - 29 * 60_000) });
  assert.equal(u.finde(u.vorschlaege(), '#1001').nurHinweis, false);
});

test('Postfach: Lauf sendet bei Treffer nach dem Ja nicht und meldet die Ablehnung', async t => {
  const u = umgebung(t);
  u.schalter();
  const v = u.finde(u.vorschlaege(), '#1001');
  const r = u.ja(v.nr);
  assert.equal(r.ok, true);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-06T08:00:00Z', lieferant: 'A' }] } });
  await u.lauf();
  assert.equal(u.mails.length, 0);
  const m = rueckmeldungen(u.privat).find(x => x.bestellnummer === '#1001');
  assert.equal(m.art, 'abgelehnt');
  assert.match(m.text, /Schon per Mail bestellt/);
});

test('Postfach: Lauf sendet ohne frischen Cache nicht', async t => {
  const u = umgebung(t);
  u.schalter();
  const v = u.finde(u.vorschlaege(), '#1001');
  u.ja(v.nr);
  u.postfachCache({ am: new Date(JETZT.getTime() - 40 * 60_000) });
  await u.lauf();
  assert.equal(u.mails.length, 0);
});

test('Postfach: Lauf sendet normal, wenn der frische Cache keinen Treffer kennt', async t => {
  const u = umgebung(t);
  u.schalter();
  const v = u.finde(u.vorschlaege(), '#1001');
  u.ja(v.nr);
  await u.lauf();
  assert.equal(u.mails.length, 1);
});

function attrappe(mails) {
  /** Attrappe fuer mitNurLesen: `mails` = [{ kopf }]; suche liefert alle UIDs, kopf den Mailkopf. */
  const gesucht = [];
  const sitzung = async (_zugang, arbeit) => arbeit({
    suche: async q => { gesucht.push(q); return mails.map((_, i) => i + 1); },
    kopf: async uid => Buffer.from(mails[uid - 1].kopf),
  });
  return { sitzung, gesucht };
}
const kopf = ({ betreff, von, an, datum = 'Fri, 05 Dec 2026 10:30:00 +0100', id = '<x@example.invalid>' }) =>
  `From: ${von}\r\nTo: ${an}\r\nSubject: ${betreff}\r\nDate: ${datum}\r\nMessage-ID: ${id}\r\n\r\n`;
const zugangOk = () => ({ zugang: { benutzer: 'buero@example.invalid', passwort: 'synthetisch' } });

test('Postfach-Abgleich: erkennt gesendete Bestellmail und AB, schreibt Cache (600), ignoriert fremde Nummer und eigene Assistenten-Mail', async t => {
  const u = umgebung(t);
  const { sitzung, gesucht } = attrappe([
    { kopf: kopf({ betreff: 'Bestellung KD050 – #1001 Testname – Testdiele', von: 'Testfirma <buero@teppich-paradies.example>', an: 'bestellung@lieferant-a.example' }) },
    { kopf: kopf({ betreff: 'Ihre Auftr.-Best. 555 KOM:#1001 Kunde', von: 'Vertrieb <auftrag@lieferant-a.example>', an: 'buero@teppich-paradies.example', datum: 'Sat, 06 Dec 2026 08:00:00 +0100' }) },
    { kopf: kopf({ betreff: 'Bestellung – #10011', von: 'buero@teppich-paradies.example', an: 'bestellung@lieferant-a.example' }) },
    { kopf: kopf({ betreff: 'Bestellung #1001', von: 'buero@teppich-paradies.example', an: 'bestellung@lieferant-a.example', id: '<eigene-1@example.invalid>' }) },
    { kopf: kopf({ betreff: 'Bestellung #1001', von: 'buero@teppich-paradies.example', an: 'jemand@anderswo.example' }) },
  ]);
  const r = await postfachAbgleich({ privat: u.privat, kontext: u.kontext, jetzt: JETZT, sitzung, zugangLesen: zugangOk, eigeneIds: ['<eigene-1@example.invalid>'] });
  assert.ok(r.geprueft >= 2);
  const d = JSON.parse(fs.readFileSync(postfachTrefferPfad(u.privat), 'utf8'));
  assert.equal(fs.statSync(postfachTrefferPfad(u.privat)).mode & 0o777, 0o600);
  assert.deepEqual(d.treffer['#1001'].map(x => [x.art, x.lieferant]), [['gesendet', 'A'], ['ab', 'A']]);
  assert.ok(gesucht.some(q => /^subject:1001 \(to:\(.*lieferant-a\.example.*\) OR cc:\(.*\) OR from:\(/.test(q) && / -in:drafts /.test(q) && /newer_than:60d/.test(q)), gesucht.join('\n'));
  assert.doesNotMatch(JSON.stringify(d), /Testname|Testdiele|Kunde/, 'keine Betreffe im Cache');
  // Ende zu Ende: der Vorschlag ist jetzt ein Hinweis.
  assert.equal(u.finde(u.vorschlaege(), '#1001').nurHinweis, true);
});

test('Postfach-Abgleich: eigene Assistenten-Mail allein ist kein Treffer; Fehler ueberschreibt den Cache nicht', async t => {
  const u = umgebung(t);
  const { sitzung } = attrappe([{ kopf: kopf({ betreff: 'Bestellung #1001', von: 'buero@teppich-paradies.example', an: 'bestellung@lieferant-a.example', id: '<eigene-2@example.invalid>' }) }]);
  await postfachAbgleich({ privat: u.privat, kontext: u.kontext, jetzt: JETZT, sitzung, zugangLesen: zugangOk, eigeneIds: ['<eigene-2@example.invalid>'] });
  assert.deepEqual(JSON.parse(fs.readFileSync(postfachTrefferPfad(u.privat), 'utf8')).treffer, {});
  const vorher = fs.readFileSync(postfachTrefferPfad(u.privat), 'utf8');
  await assert.rejects(postfachAbgleich({ privat: u.privat, kontext: u.kontext, jetzt: JETZT, sitzung: async () => { throw new Error('IMAP weg'); }, zugangLesen: zugangOk }), /IMAP weg/);
  await assert.rejects(postfachAbgleich({ privat: u.privat, kontext: u.kontext, jetzt: JETZT, sitzung, zugangLesen: () => ({ hinweis: 'fehlt' }) }), /Kein Postfach-Zugang/);
  assert.equal(fs.readFileSync(postfachTrefferPfad(u.privat), 'utf8'), vorher);
});

test('Mailkopf: codierter Betreff und Anzeigename mit fremder Adresse', () => {
  const k = kopfAuswerten(Buffer.from('From: "auftrag@lieferant-a.example" <evil@anderswo.example>\r\nTo: x@teppich-paradies.example\r\nSubject: =?utf-8?B?QXVmdHIuLUJlc3QuIEtPTTojMTAwMQ==?=\r\n\r\n'));
  assert.equal(k.subject, 'Auftr.-Best. KOM:#1001');
  const karte = domainKarte(stammdaten());
  assert.equal(ordneMailZu(k, { nummer: '#1001', karte }), null, 'der Anzeigename zaehlt nie');
});

test('Postfach-Abgleich: mehr Treffer als die Grenze -> Nummer bleibt ungeprueft, kein Vorschlag', async t => {
  const u = umgebung(t);
  const mails = Array.from({ length: MAX_TREFFER_JE_SUCHE + 1 }, (_, i) => ({ kopf: kopf({ betreff: `Rundschreiben ${i}`, von: 'info@lieferant-a.example', an: 'buero@teppich-paradies.example' }) }));
  const { sitzung } = attrappe(mails);
  const r = await postfachAbgleich({ privat: u.privat, kontext: u.kontext, jetzt: JETZT, sitzung, zugangLesen: zugangOk });
  assert.ok(r.unvollstaendig >= 1);
  const d = JSON.parse(fs.readFileSync(postfachTrefferPfad(u.privat), 'utf8'));
  assert.equal(d.geprueft.includes('#1001'), false);
  assert.equal(u.finde(u.vorschlaege(), '#1001').nurHinweis, true);
});

test('Postfach-Abgleich: Freemail-Bestelladresse wird genau gesucht und erkannt; Lieferant ohne Adresse gilt als ungeprueft', async t => {
  const stamm = stammdaten(x => { x.lieferanten.A.ware.mail = 'lieferant.a@gmail.com'; x.lieferanten.A.muster.mail = 'lieferant.a@gmail.com'; return x; });
  const karte = domainKarte(stamm);
  assert.equal(karte.domains.has('gmail.com'), false, 'Freemail-Domain nie als Ganzes');
  assert.deepEqual([...karte.adressen.get('lieferant.a@gmail.com')], ['A']);
  assert.deepEqual([...karte.abgedeckt].sort(), ['A', 'B']);
  const k = kopfAuswerten(Buffer.from('From: buero@teppich-paradies.example\r\nTo: Lieferant <lieferant.a@gmail.com>\r\nSubject: Bestellung #1001\r\n\r\n'));
  assert.deepEqual(ordneMailZu(k, { nummer: '#1001', karte }), [{ art: 'gesendet', lieferant: 'A' }]);
  const fremd = kopfAuswerten(Buffer.from('From: buero@teppich-paradies.example\r\nTo: jemand.anders@gmail.com\r\nSubject: Bestellung #1001\r\n\r\n'));
  assert.equal(ordneMailZu(fremd, { nummer: '#1001', karte }), null, 'andere Freemail-Adresse zaehlt nicht');
  // Ergebnis ohne A in "abgedeckt": A gilt als ungeprueft, B nicht betroffen.
  const daten = { geprueftAm: JETZT.toISOString(), geprueft: ['#1001'], abgedeckt: ['B'], treffer: {} };
  assert.equal(postfachBefund(daten, '#1001', 'A', JETZT).geprueft, false);
  assert.equal(postfachBefund(daten, '#1001', 'B', JETZT).geprueft, true);
  assert.equal(postfachBefund({ ...daten, abgedeckt: null }, '#1001', 'B', JETZT).geprueft, false, 'altes Ergebnis ohne Abdeckung gilt nicht');
});

test('Postfach-Abgleich: eine Mail an zwei Lieferanten zaehlt fuer beide', () => {
  const karte = domainKarte(stammdaten());
  const k = kopfAuswerten(Buffer.from('From: buero@teppich-paradies.example\r\nTo: bestellung@lieferant-a.example\r\nCc: muster@lieferant-b.example\r\nSubject: Bestellung #1001\r\n\r\n'));
  assert.deepEqual(ordneMailZu(k, { nummer: '#1001', karte }).map(x => [x.art, x.lieferant]).sort(), [['gesendet', 'A'], ['gesendet', 'B']]);
  const ab = kopfAuswerten(Buffer.from('From: auftrag@lieferant-a.example\r\nTo: buero@teppich-paradies.example, muster@lieferant-b.example\r\nSubject: AB KOM:#1001\r\n\r\n'));
  assert.deepEqual(ordneMailZu(ab, { nummer: '#1001', karte }).map(x => [x.art, x.lieferant]).sort(), [['ab', 'A']], 'Mail von A mit B im Cc ist keine Bestellung bei B');
  // Codex Runde 4: eingehende Kundenmail mit der Nummer und dem Lieferanten im To/Cc ist nie "gesendet".
  const kunde = kopfAuswerten(Buffer.from('From: kunde@kundenmail.example\r\nTo: buero@teppich-paradies.example\r\nCc: bestellung@lieferant-a.example\r\nSubject: Frage zu #1001\r\n\r\n'));
  assert.equal(ordneMailZu(kunde, { nummer: '#1001', karte }), null);
});

// ---------------------------------------------------------------- Mail-Vorschau

test('erkenneBefehl: „B2 mail“ zeigt nur die Mail und ist nie eine Freigabe', () => {
  const f = text => { const r = erkenneBefehl(text, { bekannt: [2, 3] }); return [r.befehle.map(({ nr, aktion, option }) => [nr, aktion, option ?? null]), r.unklar.length]; };
  assert.deepEqual(f('B2 mail'), [[[2, 'mail', 1]], 0]);
  assert.deepEqual(f('B2 mail 2'), [[[2, 'mail', 2]], 0]);
  assert.deepEqual(f('B2 mail zeigen'), [[[2, 'mail', 1]], 0]);
  assert.deepEqual(f('B2 zeig mail'), [[[2, 'mail', 1]], 0]);
  assert.deepEqual(f('B2 email vorschau'), [[[2, 'mail', 1]], 0]);
  assert.deepEqual(f('b zwei anzeigen'), [[[2, 'mail', 1]], 0]);
  for (const unklar of ['B2 mail ja', 'B2 ja mail', 'B2 mail laden', 'B2 mail selbst', 'B2 mail später', 'B2 mail 1 2', 'B2 mail?', 'Falls B2 mail', 'B2 mail vielleicht', 'B2 mail bitte schicken']) {
    const r = erkenneBefehl(unklar, { bekannt: [2] });
    assert.equal(r.befehle.length, 0, unklar);
    assert.equal(r.unklar.length, 1, unklar);
  }
  assert.match(erkenneBefehl('B9 mail', { bekannt: [2] }).unklar[0].grund, /B9 kenne ich nicht/);
  assert.deepEqual(f('B2 mail B3 ja'), [[[2, 'mail', 1], [3, 'ja', null]], 0]);
});

function vorschlagDatei(u, vorschlaege) {
  u.json(u.pfade.vorschlaege, { version: 1, erzeugtAm: JETZT.toISOString(), naechsteNr: 9, nummern: {}, zuAlt: [], vorschlaege });
}
const MAILTEXT = [
  'Sehr geehrte Damen und Herren,', '', 'bitte direkt an unsere Kunden liefern (Anschrift je Kommission unten). Kd.-Nr. K-1.', '',
  'Kommission #1268 – Lieferanschrift:', '   Erika Testkundin', '   Teststraße 12', '   12345 Teststadt', '   Tel. 0123 5550123', '',
  '1. A-1, Farbe 2 – Testdiele Eiche Natur', '   3 Paket(e) = 6,60 m²', '   Kommission #1268 · Erika Testkundin', '',
  'Lieferung direkt an unseren Kunden:', '   Erika Testkundin', '   Teststraße 12', '   12345 Teststadt', '',
  'Lieferung direkt an die Baustelle:', '   Baufirma Test', '   Baustraße 3', '',
  'Lieferanschrift:', '   Testfirma', '   Musterweg 1', '', 'Bitte mit Liefertermin und unserer Kommission bestätigen.',
].join('\n');
const mail = (text = MAILTEXT) => ({ an: 'bestellung@lieferant-a.example', betreff: 'Bestellung #1268 Testfirma', text, abholort: null, weg: 'kunde' });

test('mailVorschau: Name, Anschrift und Telefon sind geschwaerzt, Rest bleibt; schreibt nichts', t => {
  const u = umgebung(t);
  vorschlagDatei(u, [{ nr: 2, kennung: 'B2', nurHinweis: false, ruht: null, optionen: [{ nr: 1, weg: 'kunde', mails: [mail()] }, { nr: 2, weg: 'laden', mails: [{ ...mail('Zweite Mail ohne Kunde'), an: 'zweite@lieferant-a.example' }] }] }]);
  const stand = () => ['vorschlaege', 'entscheidungen', 'journal'].map(k => fs.existsSync(u.pfade[k]) ? fs.readFileSync(u.pfade[k], 'utf8') : null);
  const vorher = stand();
  const r = mailVorschau(u.privat, { nr: 2 });
  assert.equal(r.ok, true);
  assert.match(r.text, /An: bestellung@lieferant-a\.example/);
  assert.match(r.text, /Betreff: Bestellung #1268 Testfirma/);
  assert.match(r.text, /Kommission #1268\n/);
  assert.match(r.text, /\[Kundenanschrift – steht in der echten Mail\]/);
  assert.match(r.text, /1\. A-1, Farbe 2 – Testdiele Eiche Natur/);
  for (const verboten of ['Erika', 'Testkundin', 'Teststraße', '12345', 'Teststadt', '5550123', 'Tel.', 'Musterweg', 'Baufirma', 'Baustraße']) {
    assert.equal(r.text.includes(verboten), false, `"${verboten}" darf nicht in der Vorschau stehen`);
  }
  assert.match(r.text, /„B2 ja“/);
  assert.match(mailVorschau(u.privat, { nr: 2, option: 2 }).text, /An: zweite@lieferant-a\.example/);
  assert.deepEqual(stand(), vorher, 'nur lesen: keine Datei veraendert');
  assert.equal(fs.existsSync(u.pfade.entscheidungen), false);
  assert.equal(u.mails.length, 0);
});

test('mailVorschau: unbekannt, ruhend, nur Hinweis, fehlende Option; lange Mails werden gekuerzt', t => {
  const u = umgebung(t);
  vorschlagDatei(u, [
    { nr: 2, nurHinweis: false, ruht: null, optionen: [{ nr: 1, mails: [mail('x'.repeat(6000))] }] },
    { nr: 3, nurHinweis: false, ruht: { art: 'selbst', seit: JETZT.toISOString() }, optionen: [{ nr: 1, mails: [mail()] }] },
    { nr: 4, nurHinweis: true, grundHinweis: 'Portal-Lieferant', optionen: [], ruht: null },
  ]);
  assert.deepEqual([mailVorschau(u.privat, { nr: 9 }).ok, mailVorschau(u.privat, { nr: 3 }).ok, mailVorschau(u.privat, { nr: 4 }).ok, mailVorschau(u.privat, { nr: 2, option: 5 }).ok], [false, false, false, false]);
  assert.match(mailVorschau(u.privat, { nr: 4 }).text, /Portal-Lieferant/);
  assert.match(mailVorschau(u.privat, { nr: 3 }).text, /ruht/);
  const lang = mailVorschau(u.privat, { nr: 2 });
  assert.equal(lang.ok, true);
  assert.ok(lang.text.length <= 3600);
  assert.match(lang.text, /gekürzt/);
  assert.equal(mailVorschau(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-leer-')), { nr: 1 }).ok, false, 'keine Vorschlagsdatei');
});

// ---------------------------------------------------------------- Mail-Vorschau mit echten Vorlagen (Codex-Review #2711)

const KUNDENWERTE = ['Erika Testkundin', 'Testkundin', 'Teststraße', '12345', 'Teststadt', '5550123', '170', 'Tel.'];
const ohneKunde = (text, wo) => { for (const w of KUNDENWERTE) assert.equal(text.includes(w), false, `"${w}" steht in ${wo}`); };

test('mailVorschau: echte Vorlagen (Kunde, Baustelle, Sie und Du) enthalten keinen Kundenwert', () => {
  const modell = aufbereiten({ orders: [bestellung(1, [paket])] }, { jetzt: JETZT });
  for (const duzen of [false, true]) {
    const st = stammdaten(x => { x.lieferanten.A.mail = { anrede: 'Hallo Testperson,', duzen }; return x; });
    const roh = bestellmail({ modell, lieferant: 'A', art: 'ware', ziel: 'kunde', stammdaten: st, jetzt: JETZT }).mails[0].text;
    assert.match(roh, /Erika Testkundin/, 'Testannahme: die Vorlage enthaelt den Kunden');
    const v = schwaerzeMailText(roh);
    ohneKunde(v, `Kunde duzen=${duzen}`);
    assert.match(v, /\[Kundenanschrift/);
  }
  const baustelle = zeile({ id: 7, sku: 'TEST-A-7', title: 'Testdiele', variantTitle: 'Natur', quantity: 1,
    einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-4711'], ['farbnummer', '012'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_SITE']], custom: [['qm_pro_paket', '2,2']] });
  const m2 = aufbereiten({ orders: [bestellung(1, [baustelle])] }, { jetzt: JETZT });
  for (const duzen of [false, true]) {
    const st = stammdaten(x => { x.lieferanten.A.mail = { anrede: 'Hallo Testperson,', duzen }; return x; });
    const roh = bestellmail({ modell: m2, lieferant: 'A', art: 'ware', stammdaten: st, jetzt: JETZT }).mails[0].text;
    assert.match(roh, /Baustelle:/);
    assert.match(roh, /Erika Testkundin/);
    ohneKunde(schwaerzeMailText(roh), `Baustelle duzen=${duzen}`);
  }
});

test('mailVorschau: Vorschlaege aus dem echten Ablauf zeigen keinen Kundenwert', t => {
  const u = umgebung(t);
  const a = u.finde(u.vorschlaege(), '#1001');
  assert.ok(a.optionen.length >= 2);
  for (const o of a.optionen) {
    const r = mailVorschau(u.privat, { nr: a.nr, option: o.nr });
    assert.equal(r.ok, true);
    ohneKunde(r.text, `Option ${o.nr}`);
  }
});

test('mailVorschau: Schlusszeile nennt die angesehene Option („B2 2“ waehlt genau Option 2)', t => {
  const u = umgebung(t);
  vorschlagDatei(u, [{ nr: 2, nurHinweis: false, ruht: null, optionen: [{ nr: 1, mails: [mail('eins')] }, { nr: 2, mails: [mail('zwei')] }, { nr: 3, mails: [mail('y'.repeat(6000))] }] }]);
  assert.match(mailVorschau(u.privat, { nr: 2, option: 1 }).text, /Zum Bestellen: „B2 ja“\.$/);
  assert.match(mailVorschau(u.privat, { nr: 2, option: 2 }).text, /Zum Bestellen: „B2 2“\.$/);
  const lang = mailVorschau(u.privat, { nr: 2, option: 3 }).text;
  assert.match(lang, /gekürzt/);
  assert.match(lang, /Zum Bestellen: „B2 3“\.$/);
  assert.deepEqual(erkenneBefehl('B2 2', { bekannt: [2] }).befehle.map(b => [b.nr, b.aktion, b.option]), [[2, 'option', 2]]);
});

// ---------------------------------------------------------------- Ketteln nur ueber uns (Inhaber 06.12.2026)

const massTeppich = (() => {
  const z = zeile({ id: 6, sku: null, title: 'Testteppich nach Maß', variantTitle: 'Sand (036)', quantity: 775,
    einkauf: [['lieferant', 'A'], ['artikelnummer', 'A-TNM'], ['farbnummer', '036'], ['bestelleinheit', 'lfm'], ['route', 'SUPPLIER_TO_TP']],
    custom: [['preis_pro_001_qm', 'true']] });
  z.customAttributes = [{ key: 'Einfassung', value: 'Gekettelt' }, { key: 'Form', value: 'Rechteck' }, { key: 'Maße', value: '250 × 310 cm' }, { key: '_Zuschnitt aus Rolle', value: '400 cm' }];
  return z;
})();

test('Kettelt der Lieferant nicht selbst, gibt es keine Alternative, in der er gekettelt liefert', t => {
  const wege = kettelt => {
    const u = umgebung(t, { orders: [bestellung(6, [massTeppich])], stamm: stammdaten(x => { x.lieferanten.A.ware.kettelnMoeglich = kettelt; return x; }) });
    const v = u.vorschlaege()[0];
    return v.optionen.map(o => [o.weg, o.mails.some(m => /Einfassung: Gekettelt/.test(m.text))]);
  };
  const nein = wege(false);
  assert.ok(nein.length >= 1);
  assert.deepEqual(nein.filter(([, gekettelt]) => gekettelt), [], 'kein Weg, auf dem der Lieferant kettelt');
  assert.ok(nein.every(([weg]) => /kettler|abhol/i.test(weg)), JSON.stringify(nein));
  assert.ok(wege(true).some(([, gekettelt]) => gekettelt), 'kettelt er selbst, bleibt die Alternative');
});

// ---------------------------------------------------------------- „selbst“ + Mail im Postfach = abgehakt (07.12.)

async function selbstRuhend(t) {
  const u = umgebung(t, { orders: [bestellung(1, [paket]), bestellung(2, [portalWare]), bestellung(5, [zweiter])] });
  u.schalter(); u.vorschlaege();
  const v = u.finde(u.vorschlaege(), '#1001');
  assert.equal(merkeEntscheidung(u.privat, { nr: v.nr, aktion: 'selbst' }, { jetzt: JETZT }).ok, true);
  await u.lauf();
  u.vorschlaege(); // Vorschlagsdatei mit ruht
  u.etiketten = [];
  u.etikett = async (_z, ids, label) => { u.etiketten.push([label, ...ids]); return { gesetzt: ids, fehlt: [] }; };
  u.abhaken = () => selbstBestelltAbhaken({ privat: u.privat, jetzt: JETZT, etikett: u.etikett, zugangLesen: u.postfach });
  u.status = () => leseAlle(u.statusFile)[positionKey(v.orderId, v.positionen[0].lineItemId)];
  return { u, v };
}

test('selbst + Bestellmail im Postfach: Position wird genau einmal als bestellt abgehakt, Label gesetzt, Telegram-Zeile ohne Kunde', async t => {
  const { u, v } = await selbstRuhend(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:00:00Z', lieferant: 'A', id: 'abc123' }] } });
  assert.deepEqual(await u.abhaken(), { abgehakt: 1 });
  const e = u.status();
  assert.equal(e.status, 'bestellt');
  assert.match(e.bestelltNotiz, /Selbst bestellt, im Postfach gefunden \(Mail vom 05\.12\.2026\) – B\d+/);
  assert.deepEqual(u.etiketten, [['04 Bestellungen', 'abc123']]);
  const m = rueckmeldungen(u.privat).find(x => x.art === 'selbst-abgehakt');
  assert.equal(m.text, `${v.kennung} #1001 selbst bestellt – im Postfach gefunden, abgehakt`);
  assert.doesNotMatch(m.text, /Testkundin|€/);
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  assert.equal(rueckmeldungen(u.privat).filter(x => x.art === 'selbst-abgehakt').length, 1);
  assert.equal(u.etiketten.length, 1);
});

test('selbst + eingehende AB (auch eine echte) hakt nie ab und wird nie gelabelt; nur ein Hinweis, einmal', async t => {
  const { u } = await selbstRuhend(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'ab', am: '2026-12-06T09:00:00Z', lieferant: 'A', id: 'def456' }] } });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  assert.equal(u.status()?.status, undefined);
  assert.equal(u.etiketten.length, 0);
  const h = rueckmeldungen(u.privat).filter(x => x.art === 'selbst-hinweis');
  assert.equal(h.length, 1);
  assert.match(h[0].text, /selbst: Mail vom Lieferanten gefunden – bitte prüfen und im Control Center abhaken/);
});

test('fehlgeschlagenes Label der gesendeten Bestellmail wird spaeter nachgeholt', async t => {
  const { u } = await selbstRuhend(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-06T09:00:00Z', lieferant: 'A', id: 'def456' }] } });
  let fehler = true;
  const echt = u.etikett;
  u.etikett = async (...a) => { if (fehler) throw new Error('IMAP weg'); return echt(...a); };
  assert.deepEqual(await u.abhaken(), { abgehakt: 1 });
  assert.equal(u.etiketten.length, 0);
  fehler = false;
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  assert.deepEqual(u.etiketten, [['04 Bestellungen', 'def456']]);
});

test('selbst ohne Treffer, mit Treffer eines anderen Lieferanten oder mit altem Cache: nichts abgehakt', async t => {
  const { u } = await selbstRuhend(t);
  u.postfachCache({ treffer: {} });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:00:00Z', lieferant: 'B', id: 'x1' }] } });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:00:00Z', lieferant: 'A', id: 'x1' }] }, am: new Date(JETZT.getTime() - 3_600_000) });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  assert.equal(u.status()?.status, undefined);
  assert.equal(u.etiketten.length, 0);
});

test('selbst + Treffer, aber Position hat schon einen Status: nichts doppelt', async t => {
  const { u, v } = await selbstRuhend(t);
  setzeStatusPositionen(u.statusFile, [{ orderId: v.orderId, lineItemId: v.positionen[0].lineItemId, status: 'bestellt', actor: 'Mensch', jetzt: JETZT, notiz: 'von Hand' }]);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:00:00Z', lieferant: 'A', id: 'x2' }] } });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  assert.equal(u.status().bestelltNotiz, 'von Hand');
  assert.equal(rueckmeldungen(u.privat).filter(x => x.art === 'selbst-abgehakt').length, 0);
});

test('nur „selbst“ wird abgehakt: ein Vorschlag, der nicht ruht, bleibt unberuehrt', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege();
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:00:00Z', lieferant: 'A', id: 'x3' }] } });
  assert.deepEqual(await selbstBestelltAbhaken({ privat: u.privat, jetzt: JETZT, etikett: async () => assert.fail('kein Label'), zugangLesen: u.postfach }), { abgehakt: 0 });
});

test('selbst + Absage oder Rueckfrage des Lieferanten: nichts abgehakt; spaeter gesendete Bestellmail hakt ab, nur sie wird gelabelt', async t => {
  const { u } = await selbstRuhend(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'ab', am: '2026-12-06T09:00:00Z', lieferant: 'A', id: 's1' }] } });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  u.postfachCache({ treffer: { '#1001': [{ art: 'ab', am: '2026-12-06T09:00:00Z', lieferant: 'A', id: 's2' }] } });
  assert.deepEqual(await u.abhaken(), { abgehakt: 0 });
  assert.equal(u.status()?.status, undefined);
  assert.equal(u.etiketten.length, 0);
  const h = rueckmeldungen(u.privat).filter(x => x.art === 'selbst-hinweis');
  assert.equal(h.length, 1);
  assert.match(h[0].text, /selbst: Mail vom Lieferanten gefunden – bitte prüfen und im Control Center abhaken/);
  // Spaeter kommt die gesendete Bestellmail: dann wird abgehakt.
  u.postfachCache({ treffer: { '#1001': [{ art: 'ab', am: '2026-12-06T09:00:00Z', lieferant: 'A', id: 's1' }, { art: 'gesendet', am: '2026-12-06T10:00:00Z', lieferant: 'A', id: 's3' }] } });
  assert.deepEqual(await u.abhaken(), { abgehakt: 1 });
  assert.deepEqual(u.etiketten, [['04 Bestellungen', 's3']]);
});

test('Label-Teilfehler: nur gesetzte IDs verlassen die Warteschlange, fehlende werden erneut versucht', async t => {
  const { u } = await selbstRuhend(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:00:00Z', lieferant: 'A', id: 'abc123' }] } });
  let weg = true;
  u.etikett = async (_z, ids, label) => { if (weg) return { gesetzt: [], fehlt: ids }; u.etiketten.push([label, ...ids]); return { gesetzt: ids, fehlt: [] }; };
  assert.deepEqual(await u.abhaken(), { abgehakt: 1 });
  assert.equal(u.etiketten.length, 0);
  weg = false;
  await u.abhaken();
  assert.deepEqual(u.etiketten, [['04 Bestellungen', 'abc123']]);
  await u.abhaken();
  assert.equal(u.etiketten.length, 1);
});

function attrappeMitText(mails) {
  return async (_z, arbeit) => arbeit({
    suche: async () => mails.map((_, i) => i + 1),
    kopf: async uid => Buffer.from(mails[uid - 1].kopf),
    nachricht: async uid => Buffer.from(`${mails[uid - 1].kopf}${mails[uid - 1].text}`),
    daten: async uids => [{ id: mails[uids[0] - 1].gmail ?? null }].filter(x => x.id),
  });
}

test('Abgleich: eingehende Lieferanten-Mails (Re:, Absage, auch echte AB) haken nie ab; die gesendete Bestellmail schon', async t => {
  const { u } = await selbstRuhend(t);
  const abgleich = sitzung => postfachAbgleich({ privat: u.privat, kontext: u.kontext, jetzt: JETZT, sitzung, zugangLesen: zugangOk, etikett: u.etikett });
  const mail = (betreff, id, text, gmail) => ({ kopf: kopf({ betreff, von: 'Vertrieb <auftrag@lieferant-a.example>', an: 'buero@teppich-paradies.example', id }), text, gmail });
  await abgleich(attrappeMitText([mail('Re: Auftragsbestätigung #1001', '<r1@x>', 'Leider nicht lieferbar.', 'g1')]));
  assert.equal(u.status()?.status, undefined);
  assert.equal(rueckmeldungen(u.privat).filter(x => x.art === 'selbst-hinweis').length, 1);
  await abgleich(attrappeMitText([mail('Auftragsbestätigung #1001', '<r2@x>', 'Leider ist der Artikel nicht lieferbar.', 'g2')]));
  assert.equal(u.status()?.status, undefined);
  await abgleich(attrappeMitText([mail('Auftragsbestätigung #1001', '<r3@x>', 'Wir bestätigen Ihren Auftrag. Liefertermin KW 51.', 'g3')]));
  assert.equal(u.status()?.status, undefined);
  assert.equal(u.etiketten.length, 0);
  const gesendet = { kopf: kopf({ betreff: 'Bestellung #1001', von: 'buero@teppich-paradies.example', an: 'bestellung@lieferant-a.example', id: '<g4@x>' }), text: 'Bitte liefern.', gmail: 'g4' };
  const r = await abgleich(attrappeMitText([mail('Auftragsbestätigung #1001', '<r3@x>', 'Wir bestätigen Ihren Auftrag.', 'g3'), gesendet]));
  assert.equal(r.selbstAbgehakt, 1);
  assert.equal(u.status().status, 'bestellt');
  assert.deepEqual(u.etiketten, [['04 Bestellungen', 'g4']]);
});

test('Wiederanlauf: scheitert der Gmail-ID-Abruf, wird abgehakt und spaeter ueber die Message-ID gelabelt', async t => {
  const { u } = await selbstRuhend(t);
  u.postfachCache({ treffer: { '#1001': [{ art: 'gesendet', am: '2026-12-05T09:00:00Z', lieferant: 'A', mid: '<m1@x>' }] } });
  let findet = false;
  const idSuchen = async (_z, mids) => (findet ? Object.fromEntries(mids.map(m => [m, 'gid9'])) : {});
  const lauf = () => selbstBestelltAbhaken({ privat: u.privat, jetzt: JETZT, etikett: u.etikett, idSuchen, zugangLesen: u.postfach });
  assert.deepEqual(await lauf(), { abgehakt: 1 });
  assert.equal(u.etiketten.length, 0);
  assert.equal(u.status().status, 'bestellt');
  findet = true;
  await lauf();
  assert.deepEqual(u.etiketten, [['04 Bestellungen', 'gid9']]);
  await lauf();
  assert.equal(u.etiketten.length, 1);
});

test('„B1 mail“ zaehlt als gezeigt: danach gilt „B1 ja“; ja in derselben Nachricht wie mail gilt nie (07.12.)', async t => {
  const ba = await import('../lib/bestell-assistent.mjs');
  const { bestellAntwort } = await import('../lib/auszug-telegram.mjs');
  const u = umgebung(t);
  u.vorschlaege();
  u.schalter();
  // Ohne Meldung: abgelehnt.
  assert.match(ba.merkeEntscheidung(u.privat, { nr: 1, aktion: 'ja' }, { jetzt: JETZT }).text, /noch nicht gezeigt/);
  // mail und ja in einer Nachricht: die Vorschau zaehlt erst danach.
  const beides = bestellAntwort(ba, u.privat, 'B1 mail B1 ja', JETZT);
  assert.match(beides, /Nichts bestellt/);
  assert.doesNotMatch(beides, /ich bestelle jetzt/);
  assert.equal(fs.existsSync(u.pfade.entscheidungen), false);
  // Jetzt hat er die Vorschau gesehen: das Ja gilt.
  const ja = bestellAntwort(ba, u.privat, 'B1 ja', JETZT);
  assert.match(ja, /ich bestelle jetzt/);
  assert.equal(JSON.parse(fs.readFileSync(u.pfade.entscheidungen, 'utf8')).entscheidungen.length, 1);
});

test('„B1 ja“ auf eine ungezeigte Fassung: keine Sackgasse – die Fassung kommt mit, das naechste Ja bestellt (07.12.)', async t => {
  const ba = await import('../lib/bestell-assistent.mjs');
  const { bestellAntwort } = await import('../lib/auszug-telegram.mjs');
  const u = umgebung(t);
  u.vorschlaege();
  u.schalter();
  const erst = bestellAntwort(ba, u.privat, 'B1 ja', JETZT);
  assert.match(erst, /Nichts bestellt/);
  assert.match(erst, /so würde die Mail aussehen/);
  assert.match(erst, /noch einmal „B1 ja“/);
  assert.equal(fs.existsSync(u.pfade.entscheidungen), false, 'das erste Ja bestellt nie');
  assert.match(bestellAntwort(ba, u.privat, 'B1 ja', JETZT), /ich bestelle jetzt/);
});

test('gesendete Bestellmail: Verlauf kommt beim naechsten Abgleich nach „04 Bestellungen“, genau einmal (07.12.)', async t => {
  const u = umgebung(t);
  u.vorschlaege(); u.schalter(); u.ja(1);
  await u.lauf();
  assert.equal(u.mails.length, 1);
  const s = JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8')).sendungen[0];
  assert.equal(s.ablageOffen, true);
  const abgelegt = [];
  const etikett = async (_z, ids, label) => { abgelegt.push([label, ...ids]); return { gesetzt: ids, fehlt: [] }; };
  const idSuchen = async (_z, mids) => Object.fromEntries(mids.map(m => [m, 'gid42']));
  const lauf = () => selbstBestelltAbhaken({ privat: u.privat, jetzt: JETZT, etikett, idSuchen, zugangLesen: u.postfach });
  await lauf();
  assert.deepEqual(abgelegt, [['04 Bestellungen', 'gid42']]);
  assert.equal(JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8')).sendungen[0].ablageOffen, undefined);
  await lauf();
  assert.equal(abgelegt.length, 1, 'nur einmal');
});

test('„B3 raus“ schliesst einen unklaren Versand: nur vermerken, nie senden; ohne unklaren Versand abgelehnt', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  await u.lauf({ senden: async () => { throw new Error('Zeitlimit'); } });
  assert.match(rueckmeldungen(u.privat)[0].text, /„B1 raus“, dann vermerke ich sie als bestellt/);
  u.vorschlaege();
  const r = merkeEntscheidung(u.privat, { nr: 1, aktion: 'raus' }, { jetzt: JETZT });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /nichts wird neu gesendet/);
  await u.lauf();
  assert.equal(u.mails.length, 0, 'raus sendet nie');
  const journal = JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8'));
  assert.deepEqual(journal.sendungen.map(s => s.status), ['vermerkt']);
  assert.equal(journal.sendungen[0].bestaetigt.von, 'inhaber');
  const a = u.modell.auftraege.find(x => x.name === '#1001');
  const e = leseAlle(u.statusFile)[positionKey(a.id, a.positionen[0].lineItemId)];
  assert.equal(e.status, 'bestellt');
  assert.equal(e.uebernahme, null, 'Reservierung aufgehoben');
  assert.equal(rueckmeldungen(u.privat).at(-1).art, 'bestellt');
});

test('Abbruch waehrend des Versands: offenes „sendet“ wird beim naechsten Lauf unklar, „B1 raus“ vermerkt es', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  await u.lauf({ senden: async () => { throw new Error('Zeitlimit'); } });
  // Zustand nach einem Neustart mitten in senden(): Journal steht auf „sendet“, das Ja ist noch nicht verarbeitet.
  const j = JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8'));
  j.sendungen[0].status = 'sendet';
  j.verarbeitet = {};
  fs.writeFileSync(u.pfade.journal, JSON.stringify(j));
  fs.rmSync(u.pfade.rueckmeldungen);
  await u.lauf();
  assert.equal(u.mails.length, 0, 'nie erneut senden');
  const journal = JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8'));
  assert.deepEqual(journal.sendungen.map(s => [s.status, s.abgebrochen]), [['unklar', true]]);
  const m = rueckmeldungen(u.privat);
  assert.deepEqual(m.map(x => x.art), ['unklar'], 'genau eine Meldung, kein „Nichts gesendet“ hinterher');
  assert.match(m[0].text, /B1 · #1001: Mailversand nicht sicher bestätigt.*„B1 raus“.*„B1 selbst“/);
  u.vorschlaege();
  const r = merkeEntscheidung(u.privat, { nr: 1, aktion: 'raus' }, { jetzt: JETZT });
  assert.equal(r.ok, true, r.text);
  await u.lauf();
  assert.equal(u.mails.length, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(u.pfade.journal, 'utf8')).sendungen.map(s => s.status), ['vermerkt']);
  const a = u.modell.auftraege.find(x => x.name === '#1001');
  assert.equal(leseAlle(u.statusFile)[positionKey(a.id, a.positionen[0].lineItemId)].status, 'bestellt');
});

test('Rueckmeldungen eines Laufs haben streng steigende Zeitstempel: keine geht am Telegram-Cursor verloren', async t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.ja(1);
  assert.equal(merkeEntscheidung(u.privat, { nr: 2, aktion: 'selbst' }, { jetzt: JETZT }).ok, true);
  await u.lauf();
  const m = rueckmeldungen(u.privat);
  assert.deepEqual(m.map(x => x.art).sort(), ['bestellt', 'selbst']);
  assert.ok(Date.parse(m[1].am) > Date.parse(m[0].am), 'zweite Meldung spaeter als die erste');
  // Telegram hat die erste schon gemeldet und den Cursor auf ihren Zeitstempel gesetzt.
  assert.deepEqual(rueckmeldungen(u.privat, { nach: m[0].am }).map(x => x.id), [m[1].id]);
});

test('erkenneBefehl: Kurznummern ab B1000 werden erkannt', () => {
  const r = erkenneBefehl('B1000 ja', { bekannt: [1000] });
  assert.deepEqual(r.befehle.map(b => [b.nr, b.aktion]), [[1000, 'ja']]);
  assert.deepEqual(erkenneBefehl('b2000 selbst und B1066 2').befehle.map(b => [b.nr, b.aktion, b.option ?? null]), [[2000, 'selbst', null], [1066, 'option', 2]]);
});

test('„raus“ ohne unklaren Versand wird abgelehnt, und „B3 ja raus“ ist widerspruechlich', t => {
  const u = umgebung(t);
  u.schalter(); u.vorschlaege(); u.zeigen();
  const r = merkeEntscheidung(u.privat, { nr: 1, aktion: 'raus' }, { jetzt: JETZT });
  assert.equal(r.ok, false);
  assert.match(r.text, /kein unklarer Mailversand offen/);
  assert.deepEqual(erkenneBefehl('B3 raus').befehle.map(b => b.aktion), ['raus']);
  assert.match(erkenneBefehl('B3 ja raus').unklar[0].grund, /widersprechen/);
  assert.equal(erkenneBefehl('B3 raus?').befehle.length, 0, 'Frage ist keine Bestaetigung');
});
