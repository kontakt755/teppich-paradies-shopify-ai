import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sammle, sammleAbschnitte, bewerte, bewerteBestellungen, entscheide, formatiere, baueBericht, teile, posteingangZeile, notizbuchZeile,
  leseTelegram, sendeTelegram, ohneToken, leseZuletzt, leseDienstZustand, schreibeZuletzt,
  telegramPfad, zuletztPfad, dienstZustandPfad, berichtPfad, TELEGRAM_MAX_ZEICHEN, bestellZeile, bestellZeilen, meldeGezeigt,
} from '../lib/sekretaer.mjs';
import { main } from '../scripts/sekretaer.mjs';
import { STATUS_DATEIEN, liesStatus } from '../lib/routinen.mjs';

// Nur synthetische Daten. Mittwoch, 02.12.2026, 08:20 Uhr Berlin (UTC+1).
const JETZT = new Date('2026-12-02T07:20:00Z');
const SPAET = new Date('2026-12-02T10:20:00Z');
const NACHMITTAG = new Date('2026-12-02T13:30:00Z'); // 14:30 Berlin
const SONNTAG = new Date('2026-12-06T09:00:00Z');
const NACHTS = new Date('2026-12-02T20:30:00Z');
const TOKEN = '123456789:AAFgeheimerTokenWert_1234567890abc';
const LINK = 'https://control.example/';
const GEHEIM = ['Erika Mustermann', 'Geheimweg 7', 'erika@example.net', 'Geheim-Teppich'];

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-sekretaer-'));
const vorMin = min => new Date(JETZT.getTime() - min * 60_000).toISOString();

const mf = (namespace, key, value) => ({ namespace, key, value });
function zeile({ id, sku, title, menge = 1, lieferant = [], einkauf = [], custom = [] }) {
  return {
    id: `gid://shopify/LineItem/${id}`, sku, title, variantTitle: 'Grau', quantity: menge, currentQuantity: menge, unfulfilledQuantity: menge,
    customAttributes: [],
    variant: {
      id: `gid://shopify/ProductVariant/${id}`, sku, title: 'Grau',
      metafields: { nodes: einkauf.map(([k, v]) => mf('einkauf', k, v)) },
      lieferant: { nodes: lieferant.map(([k, v]) => mf('lieferant', k, v)) },
      product: { id: `gid://shopify/Product/${id}`, handle: 'testprodukt', title, metafields: { nodes: custom.map(([k, v]) => mf('custom', k, v)) }, grosshandel: { nodes: [] } },
    },
  };
}
const klar = id => zeile({ id, sku: `KLAR-${id}`, title: 'Geheim-Teppich', menge: 3, einkauf: [['lieferant', 'B'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], lieferant: [['lieferant_b_artikelnummer', 'B-4711']], custom: [['qm_pro_paket', '2,2']] });
const unklar = id => zeile({ id, sku: `LEER-${id}`, title: 'Geheim-Teppich' });
const bestellung = (nr, zeilen, extra = {}) => ({
  id: `gid://shopify/Order/9000${nr}`, name: `#${nr}`, createdAt: vorMin(60), cancelledAt: null, closedAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  shippingAddress: { name: 'Erika Mustermann', address1: 'Geheimweg 7' }, email: 'erika@example.net',
  lineItems: { nodes: zeilen }, ...extra,
});
const exportMit = orders => ({ orders });

const ruhigeQuellen = () => ({
  zugaenge: () => ({ zugaenge: { github: { id: 'github', name: 'GitHub', zustand: 'ok', handgriff: 'gh auth login' } } }),
  dienste: () => [{ id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok: true, art: null, stumm: false }],
  muster: () => ({ konfig: { aktiv: true }, journal: { sendungen: [], letzterLauf: { am: vorMin(5), hinweis: null } } }),
  codex: () => ({ zeit: vorMin(10), woche: 40, fuenfStunden: 10, resetWoche: '2026-12-07T12:00:00Z', plan: 'plus', erreicht: null }),
  bestellungen: () => exportMit([bestellung(1066, [klar(1)], { createdAt: vorMin(120) })]),
});
const mitStoerungen = () => ({
  ...ruhigeQuellen(),
  zugaenge: () => ({ zugaenge: { github: { id: 'github', name: 'GitHub', zustand: 'rot', handgriff: 'Im Terminal `gh auth login` ausführen.' } } }),
  dienste: () => [
    { id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok: false, art: 'netz', meldung: 'Erika Mustermann Geheimweg 7' },
    { id: 'lieferbelege', titel: 'Lieferbelege aus dem Postfach', ok: true, stumm: true, stummSeit: vorMin(6 * 60), stummText: 'erika@example.net' },
    { id: 'codex-stand', titel: 'Codex-Kontingent', ok: false, art: 'limit' },
  ],
  bestellungen: () => exportMit([
    bestellung(1066, [klar(1)], { createdAt: vorMin(120) }),
    bestellung(1067, [unklar(2)], { createdAt: vorMin(90) }),
    bestellung(1068, [klar(3)], { createdAt: vorMin(30), displayFinancialStatus: 'PENDING' }),
    bestellung(1069, [klar(4)], { createdAt: vorMin(20), tags: ['TESTBESTELLUNG'] }),
  ]),
});

// Der Dienst "gel-diesel" ist schon einmal fehlgeschlagen: der naechste Fehllauf ist der zweite hintereinander.
const ZWEITER_FEHLLAUF = { 'gel-diesel': { seit: vorMin(60), laeufe: 1, zeit: null } };
const NUR_ENTSCHEIDEN = { bestellAssistent: { vorschlaegeFuerBericht: () => ({ neu: [{ zeile: 'B1066: 3 Pakete bei Lieferant B bestellen?' }], offen: [], erledigt: 0 }) }, versand: null, zuschnitt: null };

function sammeln(quellen, zuletzt = null, jetzt = JETZT, dienstZustand = {}) {
  return bewerte(sammle({ privat: '/nicht/benutzt', jetzt, codexDir: '/nicht/benutzt' }, quellen), { jetzt, zuletzt, dienstZustand });
}

// --- Bewerten und Formatieren ---------------------------------------------------

test('alles ruhig: kein Befund, Kopfzeile "Alles ruhig", Link am Ende', () => {
  const { befunde, neueBestellungen } = sammeln(ruhigeQuellen(), { am: vorMin(24 * 60) });
  assert.deepEqual(befunde, []);
  assert.deepEqual(neueBestellungen, ['#1066']);
  const text = formatiere({ befunde, neueBestellungen, link: LINK, jetzt: JETZT });
  assert.match(text.split('\n')[0], /^Sekretär 02\.12\.: Alles ruhig$/);
  assert.equal(text.split('\n').at(-1), LINK);
  assert.match(text, /Neu bezahlt: 1 Bestellung\(en\), #1066/);
});

test('Befunde: Zugang rot, Dienst gestoert und stumm, Muster, Codex, Einkauf; Test- und unbezahlte Bestellungen nicht', () => {
  const { befunde, neueBestellungen } = sammeln({ ...mitStoerungen(), muster: () => ({ konfig: { aktiv: false }, journal: { sendungen: [] } }) }, { am: vorMin(24 * 60) }, JETZT, ZWEITER_FEHLLAUF);
  const keys = befunde.map(b => b.key);
  assert.ok(keys.includes('zugang:github'));
  assert.ok(keys.includes('dienst:gel-diesel'), 'Schlüssel ohne Zustandsart');
  assert.ok(keys.includes('stumm:lieferbelege'));
  assert.ok(keys.includes('muster:aus'));
  assert.ok(keys.includes('einkauf:offen'));
  assert.ok(!keys.some(k => k.includes('codex-stand')), 'Codex und Musterautomatik werden direkt bewertet, nicht doppelt als Dienst');
  assert.deepEqual(neueBestellungen, ['#1066', '#1067'], 'nur bezahlte, echte Bestellungen; Testbestellung und unbezahlte nicht');
  const stumm = befunde.find(b => b.key === 'stumm:lieferbelege');
  assert.match(stumm.text, /seit 6 Std\./);
});

test('Text ohne Namen, Adressen, Mailtexte und freie Statusmeldungen', () => {
  const { befunde, neueBestellungen } = sammeln(mitStoerungen(), { am: vorMin(24 * 60) }, JETZT, ZWEITER_FEHLLAUF);
  const text = formatiere({ befunde, neueBestellungen, link: LINK, jetzt: JETZT });
  for (const g of GEHEIM) assert.ok(!text.includes(g), `"${g}" darf nicht im Bericht stehen`);
  assert.match(text, /#1066/);
});

test('Entprellung: ein Fehllauf allein meldet nichts, zwei hintereinander schon, über 3 Std. mit Dauer, nie sofort; Flattern bleibt still', () => {
  const dienste = ok => () => [{ id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok, art: ok ? null : 'netz', stumm: false }];
  const dienstBefunde = r => r.befunde.filter(b => b.key.startsWith('dienst:'));
  const stunde = n => new Date(JETZT.getTime() + n * 3_600_000);
  const eins = sammeln({ ...ruhigeQuellen(), dienste: dienste(false) });
  assert.deepEqual(dienstBefunde(eins), [], 'ein einzelner Fehllauf');
  assert.equal(eins.dienstZustand['gel-diesel'].laeufe, 1);
  const zwei = sammeln({ ...ruhigeQuellen(), dienste: dienste(false) }, null, stunde(1), eins.dienstZustand);
  assert.deepEqual(dienstBefunde(zwei).map(b => [b.key, b.sofort]), [['dienst:gel-diesel', false]], 'zwei Fehlläufe hintereinander: gestört, aber nicht sofort');
  const lang = sammeln({ ...ruhigeQuellen(), dienste: dienste(false) }, null, stunde(3), eins.dienstZustand);
  assert.deepEqual(dienstBefunde(lang).map(b => [b.key, b.sofort]), [['dienst:gel-diesel:sofort', false]], 'über 3 Std.: mit Dauer, aber nie SOFORT');
  assert.match(dienstBefunde(lang)[0].text, /seit 3 Std\. gestört/);
  // Flattern ok <-> abgelehnt: der Zähler beginnt nach jedem Erfolg von vorn.
  const gut = sammeln({ ...ruhigeQuellen(), dienste: dienste(true) }, null, stunde(1), eins.dienstZustand);
  assert.deepEqual(gut.dienstZustand, {});
  const wieder = sammeln({ ...ruhigeQuellen(), dienste: dienste(false) }, null, stunde(2), gut.dienstZustand);
  assert.deepEqual(dienstBefunde(wieder), []);
  // Mit Zeitstempel des Laufs zählt nur ein neuer Lauf: derselbe Fehllauf zweimal gesehen ist noch kein zweiter.
  const mitZeit = () => [{ id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok: false, art: 'netz', zeit: '2026-12-02T06:00:00Z' }];
  const a = sammeln({ ...ruhigeQuellen(), dienste: mitZeit }, null, JETZT);
  const b = sammeln({ ...ruhigeQuellen(), dienste: mitZeit }, null, stunde(1), a.dienstZustand);
  assert.equal(b.dienstZustand['gel-diesel'].laeufe, 1);
  assert.deepEqual(dienstBefunde(b), []);
});

test('Schlüssel stabil: Einkauf und Freigaben hängen nicht an der Nummernmenge', () => {
  const einkauf = orders => sammeln({ ...ruhigeQuellen(), bestellungen: () => exportMit(orders) }, { am: vorMin(24 * 60) }).befunde.find(b => b.key.startsWith('einkauf'));
  const e1 = einkauf([bestellung(1071, [unklar(1)])]);
  const e2 = einkauf([bestellung(1071, [unklar(1)]), bestellung(1072, [unklar(2)])]);
  assert.equal(e1.key, 'einkauf:offen');
  assert.equal(e1.key, e2.key, 'eine zweite Bestellung macht den Befund nicht neu');
  assert.notEqual(e1.text, e2.text);
});

test('Einkauf offen: nur bezahlte (Inhaber 2026-12-03); alter Export ohne Zahlstatus meldet alle mit Hinweis', () => {
  const r = bewerteBestellungen(exportMit([
    bestellung(1071, [unklar(1)]), bestellung(1072, [unklar(2)], { displayFinancialStatus: 'PENDING' }), bestellung(1073, [unklar(3)], { displayFinancialStatus: 'REFUNDED' }),
  ]), { jetzt: JETZT, seit: vorMin(600) });
  assert.deepEqual(r.einkaufOffen, ['#1071'], 'ausstehend und erstattet sind noch kein Einkauf');
  assert.equal('einkaufHinweis' in r, false);
  const alt = bewerteBestellungen(exportMit([bestellung(1074, [unklar(4)], { displayFinancialStatus: undefined })]), { jetzt: JETZT, seit: vorMin(600) });
  assert.deepEqual(alt.einkaufOffen, ['#1074'], 'ohne Feld wie bisher');
  assert.match(alt.einkaufHinweis, /Zahlstatus fehlt im Export/);
  const { befunde } = sammeln({ ...ruhigeQuellen(), bestellungen: () => exportMit([bestellung(1074, [unklar(4)], { displayFinancialStatus: undefined })]) }, { am: vorMin(24 * 60) });
  assert.ok(befunde.some(b => b.key === 'einkauf:zahlstatus'), 'der Hinweis steht als eigener Befund da');
});

test('nur ungueltige Bestellnummern (etwa ein Name) werden nie gemeldet', () => {
  const r = bewerteBestellungen(exportMit([bestellung(1070, [unklar(5)], { name: 'Erika Mustermann' })]), { jetzt: JETZT, seit: vorMin(600) });
  assert.deepEqual(r, { neu: [], einkaufOffen: [] });
});

test('ausgefallene Quellen werden als Befund gemeldet, die uebrigen laufen weiter', () => {
  const kaputt = () => { throw new Error('kaputt Erika Mustermann'); };
  const { befunde } = sammeln({ ...ruhigeQuellen(), dienste: kaputt, bestellungen: () => null });
  const keys = befunde.map(b => b.key);
  assert.ok(keys.includes('quelle:Dienste'));
  assert.ok(keys.includes('quelle:bestellungen'));
  assert.ok(!befunde.some(b => b.text.includes('Erika')));
});

test('Freigaben: offene Vorschläge als ein Befund mit Anzahl, ohne Nummern und Inhalte; Schlüssel stabil', () => {
  const vorschlag = nummer => ({ nummer, quelle: 'entwurf', art: 'Antwort-Entwurf prüfen', zusatz: 'Klasse F1 Erika Mustermann', link: 'https://mail.google.com/mail/u/0/#all/ab12' });
  const mit = offen => sammeln({ ...ruhigeQuellen(), freigaben: () => ({ offen: offen.map(vorschlag), erledigtHeute: 0, fehler: [] }) }, { am: vorMin(24 * 60) });
  const { befunde } = mit(['F-bbbbbb', 'F-aaaaaa']);
  assert.deepEqual(befunde.map(b => b.key), ['freigaben:offen']);
  assert.equal(befunde[0].text, 'Freigaben offen: 2');
  assert.equal(mit(['F-aaaaaa', 'F-bbbbbb', 'F-cccccc']).befunde[0].key, befunde[0].key, 'eine weitere Nummer ändert den Schlüssel nicht');
  const text = formatiere({ befunde, link: LINK, jetzt: JETZT });
  for (const g of [...GEHEIM, 'Klasse', 'mail.google.com']) assert.ok(!text.includes(g), `"${g}" darf nicht im Bericht stehen`);
  // Unveränderter und gewachsener Stand wird nicht erneut gemeldet.
  const zuletzt = { tagesbericht: '2026-12-02', gesehen: { 'freigaben:offen': '2026-12-02' } };
  const mehr = mit(['F-aaaaaa', 'F-bbbbbb', 'F-cccccc']).befunde;
  assert.equal(entscheide({ jetzt: NACHMITTAG, zuletzt, befunde: mehr }).senden, false, 'nichts Neues: auch um 14 Uhr nichts');
  assert.deepEqual(mit([]).befunde, [], 'nichts offen: kein Befund');
});

test('Freigaben: Ausfall oder unvollständige Quelle wird gemeldet, ein ungültiger Wert nie als Nummer', () => {
  const kaputt = sammeln({ ...ruhigeQuellen(), freigaben: () => { throw new Error('kaputt Erika Mustermann'); } }, { am: vorMin(24 * 60) }).befunde;
  assert.deepEqual(kaputt.map(b => b.key), ['quelle:freigaben']);
  assert.ok(!kaputt[0].text.includes('Erika'));
  const teil = sammeln({ ...ruhigeQuellen(), freigaben: () => ({ offen: [{ nummer: 'Erika Mustermann' }, { nummer: 'F-aaaaaa' }], erledigtHeute: 0, fehler: ['Ausschreibungen: kaputt'] }) }, { am: vorMin(24 * 60) }).befunde;
  assert.deepEqual(teil.map(b => b.key), ['quelle:freigaben', 'freigaben:offen']);
  assert.equal(teil[1].text, 'Freigaben offen: 1');
  assert.ok(!teil.some(b => b.text.includes('Erika')));
});

test('Freigaben: ohne Dateien (fehlt alles) kein Befund, kaputter Abhak-Stand ein Befund', () => {
  const privat = tmp();
  const lauf = () => bewerte(sammle({ privat, jetzt: JETZT, codexDir: '/nicht/benutzt' }, ruhigeQuellen()), { jetzt: JETZT, zuletzt: { am: vorMin(24 * 60) } }).befunde.map(b => b.key);
  assert.deepEqual(lauf(), []);
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'freigaben.json'), '{"F-');
  assert.deepEqual(lauf(), ['quelle:freigaben']);
});

// --- Entscheiden ------------------------------------------------------------------

const MI = (h, min = 20) => new Date(Date.UTC(2026, 11, 2, h - 1, min)); // Mittwoch 02.12.2026, Berliner Zeit
const neuB = (key, sofort = false) => ({ key, text: key, sofort });
const zeileX = (zeile, sofort = false) => ({ zeile, sofort });
const mitZeilen = (...z) => ({ entscheiden: { zeilen: z }, versand: null, zuschnitt: null });

test('Zeitfenster: Tagesbericht um 8 immer, 14 Uhr nur Neues, 11 und 17 Uhr nichts; So, Nacht, 12-13 Uhr still', () => {
  // 8 Uhr: immer, auch ruhig.
  assert.deepEqual(entscheide({ jetzt: MI(8), zuletzt: null, befunde: [] }), { senden: true, art: 'tag', slot: 8 });
  const tag = { slots: { datum: '2026-12-02', stunden: [8] }, gesehen: { alt: '2026-12-02' }, tagesbericht: '2026-12-02' };
  // 7 Uhr und 19 Uhr: nichts, auch nicht mit Neuem.
  assert.equal(entscheide({ jetzt: MI(7, 10), zuletzt: null, befunde: [neuB('x')] }).senden, false, '7 Uhr: kein Bericht mehr');
  assert.equal(entscheide({ jetzt: MI(19, 10), zuletzt: tag, befunde: [neuB('x')], abschnitte: mitZeilen(zeileX('B1 neu')) }).senden, false);
  assert.equal(entscheide({ jetzt: NACHTS, zuletzt: null, befunde: [neuB('x')] }).senden, false);
  // 11 Uhr: nichts, auch keine neue Entscheidung (seit 16.12.2026).
  assert.equal(entscheide({ jetzt: MI(11), zuletzt: tag, befunde: [neuB('x')] }).senden, false, 'ein neuer Befund wartet auf 14 Uhr');
  assert.equal(entscheide({ jetzt: MI(11), zuletzt: tag, befunde: [], abschnitte: mitZeilen(zeileX('B1066 neu')) }).senden, false);
  assert.equal(entscheide({ jetzt: MI(14, 30), zuletzt: tag, befunde: [], abschnitte: mitZeilen(zeileX('B1066 neu')) }).art, 'buendel');
  // Technik ist nie ein Anlass.
  assert.equal(entscheide({ jetzt: MI(14, 30), zuletzt: tag, befunde: [{ ...neuB('dienst:x'), technik: true }] }).senden, false);
  // Eine schon gemeldete Zeile löst nichts aus.
  assert.equal(entscheide({ jetzt: MI(11), zuletzt: { ...tag, zeilen: ['B1066 neu'] }, befunde: [], abschnitte: mitZeilen(zeileX('B1066 neu')) }).senden, false);
  // Mittag 12-13 Uhr: nie.
  for (const [h, m] of [[12, 30], [13, 10]]) {
    assert.equal(entscheide({ jetzt: MI(h, m), zuletzt: tag, befunde: [neuB('x')], abschnitte: mitZeilen(zeileX('B1 neu')) }).senden, false, `${h} Uhr Ruhezeit`);
  }
  // 14 Uhr: nur mit Neuem.
  assert.deepEqual(entscheide({ jetzt: MI(14, 30), zuletzt: tag, befunde: [neuB('x')] }), { senden: true, art: 'buendel', slot: 14 });
  assert.deepEqual(entscheide({ jetzt: MI(14, 30), zuletzt: tag, befunde: [neuB('alt')] }), { senden: false, grund: 'kein neuer Befund' });
  // 14-Uhr-Slot schon bedient: kein zweites Bündel.
  const vierzehn = { ...tag, slots: { datum: '2026-12-02', stunden: [8, 11, 14] } };
  assert.equal(entscheide({ jetzt: MI(15, 10), zuletzt: vierzehn, befunde: [neuB('x')] }).senden, false);
  // 17 Uhr: nichts mehr.
  assert.equal(entscheide({ jetzt: MI(17, 10), zuletzt: vierzehn, befunde: [neuB('x')] }).senden, false);
  assert.equal(entscheide({ jetzt: MI(17, 10), zuletzt: vierzehn, befunde: [], abschnitte: mitZeilen(zeileX('V1 heute')) }).senden, false);
  // Slots von gestern zählen nicht.
  assert.equal(entscheide({ jetzt: MI(8), zuletzt: { ...tag, slots: { datum: '2026-12-01', stunden: [8, 11, 14, 17] } }, befunde: [] }).art, 'tag');
  // Verschlafener Lauf: 11:20 ohne Tagesbericht holt ihn nach.
  assert.deepEqual(entscheide({ jetzt: MI(11), zuletzt: null, befunde: [] }), { senden: true, art: 'tag', slot: 11 });
  // Sonntag: nichts.
  assert.equal(entscheide({ jetzt: SONNTAG, zuletzt: null, befunde: [neuB('x')], abschnitte: mitZeilen(zeileX('B1 neu')) }).senden, false);
  // --erzwingen ignoriert alles.
  assert.equal(entscheide({ jetzt: SONNTAG, zuletzt: null, befunde: [], erzwingen: true }).senden, true);
});

test('SOFORT nur bei echter Eskalation und nur 8-20 Uhr; alles andere wartet auf den Slot', () => {
  const tag = { slots: { datum: '2026-12-02', stunden: [8] }, gesehen: {} };
  assert.equal(entscheide({ jetzt: NACHTS, zuletzt: tag, befunde: [neuB('frist:x:sofort', true)] }).senden, false, 'nachts wartet es auf den Morgen');
  assert.equal(entscheide({ jetzt: MI(20, 5), zuletzt: tag, befunde: [neuB('frist:x:sofort', true)] }).senden, false);
  for (const jetzt of [MI(12, 30), MI(13, 10), SONNTAG]) {
    assert.deepEqual(entscheide({ jetzt, zuletzt: tag, befunde: [neuB('dienst:x:sofort', true)] }), { senden: true, art: 'sofort' });
    assert.equal(entscheide({ jetzt, zuletzt: tag, befunde: [neuB('einkauf:offen')] }).senden, false);
  }
  // Fällt die Eskalation mit dem Tagesbericht oder dem 14-Uhr-Bündel zusammen, ist es dieses eine Bündel, nicht zwei Nachrichten.
  assert.deepEqual(entscheide({ jetzt: MI(8), zuletzt: null, befunde: [neuB('dienst:x:sofort', true)] }), { senden: true, art: 'tag', slot: 8 });
  assert.deepEqual(entscheide({ jetzt: MI(14, 30), zuletzt: tag, befunde: [neuB('dienst:x:sofort', true)] }), { senden: true, art: 'buendel', slot: 14 });
  assert.equal(entscheide({ jetzt: MI(11), zuletzt: tag, befunde: [neuB('dienst:x:sofort', true)] }).art, 'sofort', 'ein Zusatz-Slot zeigt keine Befunde, also allein');
  // Schon gemeldete Eskalation wiederholt sich nicht.
  assert.equal(entscheide({ jetzt: MI(15, 10), zuletzt: { ...tag, gesehen: { 'dienst:x:sofort': '2026-12-02' }, slots: { datum: '2026-12-02', stunden: [8, 11, 14] } }, befunde: [neuB('dienst:x:sofort', true)] }).senden, false);
  // Eine Abschnittszeile mit Eskalation (Kunde wartet ausdrücklich, Zahlungsausfall) geht ebenfalls sofort.
  assert.equal(entscheide({ jetzt: MI(12, 30), zuletzt: tag, befunde: [], abschnitte: mitZeilen(zeileX('B1066 Kunde wartet', true)) }).art, 'sofort');
  assert.equal(entscheide({ jetzt: MI(12, 30), zuletzt: tag, befunde: [], abschnitte: mitZeilen(zeileX('B1066 neu')) }).senden, false);
});

test('Sofort: nur Frist unter 24 Std.; Dienste, Zugang, Muster, Einkauf, Freigaben, Codex nie', () => {
  const { befunde } = sammeln({
    ...mitStoerungen(),
    freigaben: () => ({ offen: [{ nummer: 'F-aaaaaa' }], erledigtHeute: 0, fehler: [] }),
    ausschreibungen: () => [{ nummer: 'F-bbbbbb', tage: 2 }, { nummer: 'F-cccccc', tage: 0 }],
  }, { am: vorMin(24 * 60) }, JETZT, { 'gel-diesel': { seit: vorMin(4 * 60), laeufe: 5, zeit: null } });
  const sofort = Object.fromEntries(befunde.map(b => [b.key, b.sofort]));
  assert.equal(sofort['dienst:gel-diesel:sofort'], false, 'Dienststörung: nie sofort');
  assert.equal(sofort['stumm:lieferbelege'], false);
  assert.deepEqual(befunde.filter(b => b.technik).map(b => b.key).filter(k => /^(zugang|frist|einkauf|freigaben)/.test(k)), [], 'was der Inhaber tun muss, ist keine Technik');
  assert.equal(sofort['frist:F-cccccc:sofort'], true, 'Frist heute');
  assert.equal(sofort['frist:F-bbbbbb'], false, 'Frist in 2 Tagen wartet');
  assert.equal(sofort['zugang:github'], false);
  assert.equal(sofort['einkauf:offen'], false);
  assert.equal(sofort['freigaben:offen'], false);
  assert.ok(befunde.every(b => typeof b.sofort === 'boolean' && typeof b.neu === 'boolean'), 'jeder Befund trägt die Felder');
  // "Neu bezahlt" ist kein Befund, sondern Info im Buendel: nie Anlass zum sofortigen Senden.
  const { neueBestellungen, befunde: ruhig } = sammeln(ruhigeQuellen(), { am: vorMin(24 * 60) });
  assert.deepEqual(neueBestellungen, ['#1066']);
  assert.equal(entscheide({ jetzt: MI(11), zuletzt: { slots: { datum: '2026-12-02', stunden: [8] } }, befunde: ruhig }).senden, false);
});

test('Fristen: Befund nur mit Nummer und Tagen (nie der Titel), Schlüssel unabhängig von den Tagen', () => {
  const mit = tage => sammeln({ ...ruhigeQuellen(), ausschreibungen: () => [{ nummer: 'F-bbbbbb', tage, titel: 'Geheim-Teppich Rathaus' }, { nummer: 'kein Wert', tage: 1 }, { nummer: 'F-cccccc', tage: 'x' }] }, { am: vorMin(24 * 60) }).befunde;
  const [b] = mit(2);
  assert.equal(mit(2).length, 1, 'ungültige Nummer und Tage fallen weg');
  assert.equal(b.text, 'Ausschreibung: Frist in 2 Tagen (F-bbbbbb)');
  assert.equal(mit(1)[0].text, 'Ausschreibung: Frist in 1 Tag (F-bbbbbb)');
  assert.equal(mit(0)[0].text, 'Ausschreibung: Frist heute (F-bbbbbb)');
  assert.equal(mit(1)[0].key, b.key, 'dieselbe Frist wird nicht täglich neu gemeldet');
  assert.equal(mit(0)[0].key, 'frist:F-bbbbbb:sofort', 'die Eskalation hat einen eigenen Schlüssel');
  assert.ok(!JSON.stringify(b).includes('Geheim'));
  const kaputt = sammeln({ ...ruhigeQuellen(), ausschreibungen: () => { throw new Error('kaputt Erika'); } }, { am: vorMin(24 * 60) }).befunde;
  assert.deepEqual(kaputt.map(x => [x.key, x.sofort]), [['quelle:Ausschreibungen', false]]);
});

// --- Bündel: Abschnitte, Stehendes, Teilung ------------------------------------------

const FAKE = {
  bestellAssistent: { vorschlaegeFuerBericht: () => ({ neu: [{ zeile: 'B1066: 3 Pakete bei Lieferant B bestellen?' }], offen: [{ zeile: 'B1050: Bestätigung fehlt' }], erledigt: 2 }) },
  versand: { versandFuerBericht: () => ({ heuteVersenden: [{ zeile: 'V1060: Paket gepackt, GLS buchen' }], wartetAufNummer: [{ zeile: 'V1058: wartet auf Sendungsnummer' }], gebucht: [{ zeile: 'x' }] }) },
  zuschnitt: { zuschnittFuerBericht: () => ({ gesendetHeute: 1, offen: [{ zeile: 'Z1062: 2 Bahnen zuschneiden' }] }) },
};
const OHNE_MODULE = { module: { bestellAssistent: null, versand: null, zuschnitt: null, kunden: null }, posteingang: () => null };

test('Bündel enthält die Abschnitte aus den Modulen in fester Reihenfolge, Stehendes nur um 8 Uhr mit Alter', async () => {
  const abschnitte = await sammleAbschnitte({ privat: '/nicht/benutzt', jetzt: JETZT }, { module: FAKE, posteingang: () => 'Posteingang: 2 Antwort(en) von dir werden erledigt', notizen: () => 'Notizbuch: 5 offen' });
  assert.equal(abschnitte.entscheiden.erledigt, 2);
  assert.equal(abschnitte.versand.gebucht, 1);
  assert.equal(abschnitte.zuschnitt.gesendet, 1);
  const zuletzt = { am: vorMin(24 * 60), gesehen: { 'zugang:github': '2026-11-29', 'einkauf:offen': '2026-12-02' }, slots: { datum: '2026-12-02', stunden: [] } };
  const { befunde, neueBestellungen } = sammeln({ ...mitStoerungen(), dienste: () => [{ id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok: false, art: 'netz' }] }, zuletzt, JETZT, ZWEITER_FEHLLAUF);
  const tag = baueBericht({ befunde, neueBestellungen, abschnitte, zuletzt, art: 'tag', link: LINK, jetzt: JETZT }).text;
  const reihe = ['Zu entscheiden:', 'Heute versenden:', 'Zuschnitt:', 'Posteingang:', 'Stehendes:', 'Notizbuch:', 'Technik:'].map(t => tag.indexOf(t));
  assert.ok(reihe.every(i => i >= 0), `alle Abschnitte da: ${reihe}`);
  assert.deepEqual([...reihe].sort((x, y) => x - y), reihe, 'Reihenfolge: Entscheiden, Versand, Zuschnitt, Posteingang, Stehendes, Notizbuch, Technik');
  assert.match(tag, /B1066: 3 Pakete/);
  assert.match(tag, /B1050: Bestätigung fehlt/);
  assert.match(tag, /V1060/);
  assert.match(tag, /Z1062/);
  assert.match(tag, /- 2 erledigt/);
  assert.match(tag, /Anmeldung nötig: GitHub.*\(seit 3 Tagen\)/);
  assert.match(tag, /Einkauf offen\/ungeklärt.*\(seit heute\)/);
  assert.match(tag, /\nTechnik: .*Dienst gestört: GEL-Dieselzuschlag/);
  assert.ok(!/^- Dienst gestört/m.test(tag), 'Technik ist eine Zeile, kein Punkt');
  for (const g of GEHEIM) assert.ok(!tag.includes(g));
  // 14 Uhr: nur Neues, nie Stehendes. Gemeldete Zeilen fehlen, neue stehen da.
  const nachmittag = baueBericht({ befunde, neueBestellungen, abschnitte, zuletzt: { ...zuletzt, zeilen: ['B1050: Bestätigung fehlt', 'V1058: wartet auf Sendungsnummer'] }, art: 'buendel', link: LINK, jetzt: NACHMITTAG }).text;
  assert.ok(!nachmittag.includes('Stehendes'));
  assert.ok(!nachmittag.includes('Anmeldung nötig'), 'stehender Befund fehlt um 14 Uhr');
  assert.ok(!nachmittag.includes('B1050') && !nachmittag.includes('V1058'));
  assert.match(nachmittag, /B1066/);
  assert.ok(!nachmittag.includes('Dienst gestört') && !nachmittag.includes('Technik') && !nachmittag.includes('Notizbuch'), 'Technik und Notizbuch nur um 8 Uhr');
  // Sofort: nur Eskalierendes.
  const sofort = baueBericht({ befunde: [...befunde, { key: 'frist:x:sofort', text: 'Ausschreibung: Frist heute (F-x)', sofort: true, neu: true }], abschnitte, zuletzt, art: 'sofort', jetzt: SPAET }).text;
  assert.match(sofort.split('\n')[0], /SOFORT/);
  assert.match(sofort, /Frist heute/);
  assert.ok(!sofort.includes('Anmeldung') && !sofort.includes('B1066'));
});

test('fehlende oder kaputte Module: Abschnitt fällt still weg, der Rest läuft', async () => {
  const leer = await sammleAbschnitte({ privat: '/nicht/benutzt', jetzt: JETZT }, OHNE_MODULE);
  assert.deepEqual(leer, { whatsapp: null, entscheiden: null, versand: null, zuschnitt: null, nachhaken: null, montage: null, posteingang: null, notizen: null });
  const wirft = await sammleAbschnitte({ privat: '/nicht/benutzt', jetzt: JETZT }, { module: { bestellAssistent: { vorschlaegeFuerBericht: () => { throw new Error('kaputt Erika'); } }, versand: {}, zuschnitt: FAKE.zuschnitt, kunden: null }, posteingang: () => { throw new Error('x'); } });
  assert.equal(wirft.entscheiden, null);
  assert.equal(wirft.versand, null, 'Modul ohne die erwartete Funktion');
  assert.equal(wirft.zuschnitt.zeilen.length, 1);
  assert.equal(wirft.posteingang, null);
  const bericht = baueBericht({ befunde: [], abschnitte: leer, zuletzt: null, art: 'tag', jetzt: JETZT }).text;
  assert.match(bericht, /Alles ruhig/);
  assert.ok(!/Zu entscheiden|Zuschnitt|Heute versenden/.test(bericht));
  // Ohne die Moduldateien in main (dynamischer Import schlägt fehl) ebenso: kein Fehler.
  const echt = await sammleAbschnitte({ privat: tmp(), jetzt: JETZT }, { posteingang: () => null });
  for (const k of ['entscheiden', 'versand', 'zuschnitt']) assert.ok(echt[k] === null || Array.isArray(echt[k].zeilen));
});

test('Posteingang-Zeile: nur wenn Antworten noch in Arbeit sind; Notizbuch-Zeile nur mit Offenem', () => {
  const privat = tmp();
  assert.equal(posteingangZeile(privat), null);
  assert.equal(notizbuchZeile(privat), null);
  const ordner = path.join(privat, 'sekretaer', 'posteingang');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'liste.json'), JSON.stringify({ gesendet: JETZT.toISOString(), punkte: [{}, {}, {}] }));
  fs.writeFileSync(path.join(ordner, 'antworten.json'), JSON.stringify([{ thread: 'a' }, { thread: 'b', erledigt: 'x' }, { thread: 'c', aufgegeben: 'x' }]));
  assert.equal(posteingangZeile(privat), 'Posteingang: 1 Antwort(en) von dir werden erledigt', 'Erledigtes und Aufgegebenes zählt nicht');
  fs.mkdirSync(path.join(privat, 'sekretaer', 'notizen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'notizen', 'notizbuch.json'), JSON.stringify({ eintraege: [{ art: 'aufgabe' }, { art: 'notiz', erledigtAm: 'x' }, { art: 'erinnerung' }] }));
  assert.equal(notizbuchZeile(privat), 'Notizbuch: 1 offen („Notizen“ zeigt sie)');
});

test('Teilung: ein Bündel über 4000 Zeichen wird an Zeilengrenzen geteilt, nichts geht verloren, Link am Ende', () => {
  const zeilen = Array.from({ length: 80 }, (_, i) => `B${1000 + i}: ${'Text '.repeat(18)}`.trim());
  const abschnitte = { entscheiden: { zeilen: zeilen.map(z => ({ zeile: z.slice(0, 200), sofort: false })), erledigt: 0 }, versand: null, zuschnitt: null, posteingang: null };
  const { text } = baueBericht({ befunde: [], abschnitte, zuletzt: null, art: 'tag', link: LINK, jetzt: JETZT });
  assert.ok(text.length > TELEGRAM_MAX_ZEICHEN);
  const teilen = teile(text);
  assert.ok(teilen.length >= 2);
  for (const t of teilen) assert.ok(t.length <= TELEGRAM_MAX_ZEICHEN, 'jeder Teil passt');
  teilen.forEach((t, i) => assert.ok(t.startsWith(`(Teil ${i + 1}/${teilen.length})\n`)));
  const ohneRand = teilen.map(t => t.replace(/^\(Teil \d+\/\d+\)\n/, '')).join('\n');
  for (let i = 0; i < 80; i++) assert.ok(ohneRand.includes(`B${1000 + i}:`), `Zeile ${i} vorhanden`);
  assert.ok(teilen.at(-1).endsWith(LINK));
  assert.deepEqual(teile('kurz'), ['kurz'], 'kurze Texte bleiben eine Nachricht');
  // Eine einzelne überlange Zeile wird hart gekürzt statt zu platzen.
  for (const t of teile(`Kopf\n\n${'y'.repeat(9000)}`)) assert.ok(t.length <= TELEGRAM_MAX_ZEICHEN);
});

test('schreibeZuletzt: gesehene Befunde mit Datum, Slots bis zur Stunde, Zeilen nur wenn gezeigt', () => {
  const privat = tmp();
  const befunde = [{ key: 'a', text: 'a', sofort: false, neu: true }, { key: 'b', text: 'b', sofort: false, neu: true }];
  schreibeZuletzt(privat, { jetzt: SPAET, befunde, art: 'tag', vorher: {}, slot: 11, keys: ['a'], zeilen: ['B1 neu'], abschnitte: mitZeilen(zeileX('B1 neu'), zeileX('B2 neu')) });
  const z = leseZuletzt(privat);
  assert.deepEqual(z.gesehen, { a: '2026-12-02' }, '"b" wurde nicht gezeigt und bleibt neu');
  assert.deepEqual(z.zeilen, ['B1 neu']);
  assert.deepEqual(z.slots, { datum: '2026-12-02', stunden: [8] });
  assert.equal(z.tagesbericht, '2026-12-02');
  assert.equal(z.bestellungenSeit, SPAET.toISOString());
  // Sofort bedient keinen Slot und verschiebt "Neu bezahlt" nicht.
  schreibeZuletzt(privat, { jetzt: NACHMITTAG, befunde: [befunde[0]], art: 'sofort', vorher: z, slot: null, keys: [], zeilen: [] });
  const s = leseZuletzt(privat);
  assert.deepEqual(s.slots.stunden, [8]);
  assert.equal(s.bestellungenSeit, SPAET.toISOString());
  assert.deepEqual(s.gesehen, { a: '2026-12-02' }, 'bekanntes bleibt, Datum des ersten Berichts');
});

test('Neu bezahlt: jede Bestellung genau einmal, auch wenn sie vor dem letzten Bericht angelegt und erst danach bezahlt oder synchronisiert wurde', () => {
  const privat = tmp();
  const quellen = orders => ({ ...ruhigeQuellen(), bestellungen: () => exportMit(orders) });
  const speichern = (r, jetzt, art, vorher) => schreibeZuletzt(privat, { jetzt, befunde: r.befunde, art, vorher, slot: null, keys: [], zeilen: [], bezahlt: r.bezahlteBestellungen });
  // 08:20, alter Stand ohne Merkliste: #1300 ist Vorkasse (noch PENDING), #1301 steht noch nicht im Export.
  const morgen = sammeln(quellen([bestellung(1066, [klar(1)], { createdAt: vorMin(120) }), bestellung(1300, [klar(2)], { createdAt: vorMin(60), displayFinancialStatus: 'PENDING' })]), { am: vorMin(24 * 60) });
  assert.deepEqual(morgen.neueBestellungen, ['#1066']);
  speichern(morgen, JETZT, 'tag', { am: vorMin(24 * 60) });
  const z1 = leseZuletzt(privat);
  assert.deepEqual(z1.bestellungenGemeldet, ['#1066'], 'beim ersten Lauf zählen alle bezahlten als gemeldet');
  // 14:30: #1300 ist inzwischen bezahlt, #1301 (vor 08:20 angelegt) kam mit Verzug aus dem Sync; dazu eine alte, nie gemeldete.
  const spaeter = [
    bestellung(1066, [klar(1)], { createdAt: vorMin(120) }),
    bestellung(1300, [klar(2)], { createdAt: vorMin(60) }),
    bestellung(1301, [klar(3)], { createdAt: vorMin(6) }),
    bestellung(1200, [klar(4)], { createdAt: vorMin(40 * 24 * 60) }),
  ];
  const mittag = sammeln(quellen(spaeter), z1, NACHMITTAG);
  assert.deepEqual(mittag.neueBestellungen, ['#1300', '#1301'], 'nach dem Bericht bezahlt oder synchronisiert, vorher angelegt');
  // Unlesbare Bestelldaten schreiben nichts fort.
  const kaputt = sammeln({ ...ruhigeQuellen(), bestellungen: () => { throw new Error('kaputt'); } }, z1, NACHMITTAG);
  assert.equal(kaputt.bezahlteBestellungen, null);
  speichern(kaputt, NACHMITTAG, 'buendel', z1);
  const z2 = leseZuletzt(privat);
  assert.deepEqual(z2.bestellungenGemeldet, ['#1066']);
  assert.equal(z2.bestellungenSeit, z1.bestellungenSeit);
  assert.deepEqual(sammeln(quellen(spaeter), z2, NACHMITTAG).neueBestellungen, ['#1300', '#1301'], 'kommen im nächsten lesbaren Bericht');
  // Gemeldet: danach nie wieder.
  speichern(mittag, NACHMITTAG, 'buendel', z2);
  const z3 = leseZuletzt(privat);
  assert.deepEqual(sammeln(quellen(spaeter), z3, new Date(NACHMITTAG.getTime() + 18 * 3_600_000)).neueBestellungen, []);
  // Eine Sofort-Nachricht zeigt "Neu bezahlt" nicht und ändert die Merkliste nicht.
  speichern(sammeln(quellen([...spaeter, bestellung(1302, [klar(5)], { createdAt: vorMin(-400) })]), z3, NACHMITTAG), NACHMITTAG, 'sofort', z3);
  assert.deepEqual(leseZuletzt(privat).bestellungenGemeldet, z3.bestellungenGemeldet);
});

test('WhatsApp offen steht ganz oben und ist um 14 Uhr ein Anlass; leise setzt nur den Telegram-Schalter', async () => {
  const module = { bestellAssistent: FAKE.bestellAssistent, versand: null, zuschnitt: null, kunden: null, montage: null, whatsapp: { offeneFuerBericht: () => ({ zeilen: [{ zeile: 'WhatsApp von 10:42 Uhr: noch offen' }] }) } };
  const abschnitte = await sammleAbschnitte({ privat: '/nicht/benutzt', jetzt: JETZT }, { module, posteingang: () => null });
  const text = baueBericht({ befunde: [], abschnitte, zuletzt: null, art: 'tag', jetzt: JETZT }).text;
  assert.ok(text.indexOf('WhatsApp offen:') > 0 && text.indexOf('WhatsApp offen:') < text.indexOf('Zu entscheiden:'));
  const tag = { slots: { datum: '2026-12-02', stunden: [8] }, gesehen: {} };
  assert.equal(entscheide({ jetzt: MI(14, 30), zuletzt: tag, befunde: [], abschnitte: { whatsapp: abschnitte.whatsapp } }).art, 'buendel');
  const bodies = [];
  const holen = async (_u, o) => { bodies.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  await sendeTelegram({ token: 't', chatId: '1', text: 'a' }, { holen });
  await sendeTelegram({ token: 't', chatId: '1', text: 'b', leise: true }, { holen });
  assert.deepEqual(bodies.map(b => b.disable_notification), [undefined, true]);
});

// --- Telegram-Datei ---------------------------------------------------------------

function telegramAnlegen(privat, inhalt, mode = 0o600) {
  const datei = telegramPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(datei, typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt));
  fs.chmodSync(datei, mode);
  return datei;
}
const GUELTIG = { token: TOKEN, chatId: '4711', link: LINK };

test('Telegram-Datei: fehlt, zu offen, unvollstaendig, gueltig', () => {
  const privat = tmp();
  const fehlt = leseTelegram(privat);
  assert.equal(fehlt.ok, false);
  assert.match(fehlt.grund, /nicht eingerichtet/);
  telegramAnlegen(privat, GUELTIG, 0o644);
  const offen = leseTelegram(privat);
  assert.equal(offen.ok, false);
  assert.match(offen.grund, /zu offen/);
  assert.ok(!offen.grund.includes(TOKEN));
  telegramAnlegen(privat, { token: TOKEN }, 0o600);
  assert.equal(leseTelegram(privat).ok, false);
  telegramAnlegen(privat, '{kaputt', 0o600);
  assert.equal(leseTelegram(privat).ok, false);
  telegramAnlegen(privat, GUELTIG, 0o600);
  assert.deepEqual(leseTelegram(privat), { ok: true, token: TOKEN, chatId: '4711', link: LINK });
});

test('Telegram: sendMessage ohne HTML-Modus, Text hoechstens 4000 Zeichen; Fehler ohne Token', async () => {
  const aufrufe = [];
  const holen = async (url, opt) => { aufrufe.push({ url, body: JSON.parse(opt.body) }); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  await sendeTelegram({ token: TOKEN, chatId: '4711', text: 'x'.repeat(5000) }, { holen });
  assert.equal(aufrufe[0].url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
  assert.equal(aufrufe[0].body.text.length, 4000);
  assert.equal(aufrufe[0].body.parse_mode, undefined);

  const netz = async () => { throw new Error(`getaddrinfo ENOTFOUND https://api.telegram.org/bot${TOKEN}/sendMessage`); };
  await assert.rejects(() => sendeTelegram({ token: TOKEN, chatId: '4711', text: 'x' }, { holen: netz }), e => !e.message.includes(TOKEN) && /nicht erreichbar/.test(e.message));
  const ablehnung = async () => ({ ok: false, status: 401, json: async () => ({ ok: false, description: `Unauthorized ${TOKEN}` }) });
  await assert.rejects(() => sendeTelegram({ token: TOKEN, chatId: '4711', text: 'x' }, { holen: ablehnung }), e => !e.message.includes(TOKEN) && /HTTP 401/.test(e.message));
  assert.ok(!ohneToken(`/bot${TOKEN}/x ${TOKEN}`, TOKEN).includes('AAFgeheim'));
});

// --- Lauf -------------------------------------------------------------------------

function lauf(privat, argv, { jetzt = JETZT, quellen = mitStoerungen(), holen, melde, abschnitte = OHNE_MODULE } = {}) {
  const aus = []; const fehler = []; const meldungen = [];
  const deps = { env: { TP_PRIVAT_DIR: privat, HOME: privat }, jetzt, quellen, abschnitte, aus: t => aus.push(t), fehler: t => fehler.push(t),
    melde: melde || ((...m) => meldungen.push(m)), holen };
  return main(argv, deps).then(code => ({ code, aus, fehler, meldungen }));
}
const modus = datei => fs.statSync(datei).mode & 0o777;

test('Lauf --trocken: gibt aus, schreibt nichts, sendet nichts', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const holen = async () => { throw new Error('darf nicht senden'); };
  const r = await lauf(privat, ['--trocken'], { holen });
  assert.equal(r.code, 0);
  assert.match(r.aus.join('\n'), /Würde senden \(tag\)/);
  assert.match(r.aus.join('\n'), /Sekretär 02\.12\./);
  assert.equal(fs.existsSync(zuletztPfad(privat)), false);
  assert.equal(r.meldungen.length, 0);
  assert.equal(fs.existsSync(path.join(privat, 'routinen')), false, 'kein Status in der Probe');
});

test('Lauf mit Telegram: Tagesbericht gesendet, Zustand 600, danach nichts Neues; neuer Befund wartet auf 14 Uhr', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const gesendet = [];
  const holen = async (url, opt) => { gesendet.push(JSON.parse(opt.body).text); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  let r = await lauf(privat, [], { holen });
  assert.equal(r.code, 0);
  assert.equal(gesendet.length, 1);
  assert.match(gesendet[0], /Punkte/);
  assert.ok(gesendet[0].endsWith(LINK));
  for (const g of GEHEIM) assert.ok(!gesendet[0].includes(g));
  assert.equal(modus(zuletztPfad(privat)), 0o600);
  assert.equal(modus(dienstZustandPfad(privat)), 0o600);
  const z = leseZuletzt(privat);
  assert.equal(z.tagesbericht, '2026-12-02');
  assert.deepEqual(z.slots, { datum: '2026-12-02', stunden: [8] });
  assert.equal(z.gesehen['zugang:github'], '2026-12-02');
  assert.equal(leseDienstZustand(privat)['gel-diesel'].laeufe, 1, 'Entprellung: der Fehllauf ist erst einmal vermerkt, nicht gemeldet');
  assert.ok(!gesendet[0].includes('GEL-Dieselzuschlag'), 'ein einzelner Fehllauf steht nicht im Bericht');
  assert.equal(liesStatus(privat, 'sekretaer').ok, true);

  // 11 Uhr: Musterlauf und Codex sind wieder frisch (sonst waere "steht" ein neuer Befund); der Dienst ist wieder gut.
  const spaeter = jetzt => ({
    ...mitStoerungen(),
    dienste: () => [{ id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok: true, art: null, stumm: false }, { id: 'lieferbelege', titel: 'Lieferbelege aus dem Postfach', ok: true, stumm: true, stummSeit: vorMin(6 * 60) }],
    muster: () => ({ konfig: { aktiv: true }, journal: { sendungen: [], letzterLauf: { am: new Date(jetzt.getTime() - 300_000).toISOString(), hinweis: null } } }),
    codex: () => ({ zeit: new Date(jetzt.getTime() - 600_000).toISOString(), woche: 40, fuenfStunden: 10, resetWoche: '2026-12-07T12:00:00Z', plan: 'plus', erreicht: null }),
  });
  r = await lauf(privat, [], { holen, jetzt: SPAET, quellen: spaeter(SPAET) });
  assert.equal(gesendet.length, 1, 'nichts Neues: nichts gesendet');
  assert.match(r.aus.join('\n'), /nichts gesendet/);
  assert.deepEqual(leseDienstZustand(privat), {}, 'der Zustand läuft auch ohne Senden weiter (Dienst wieder gut)');

  // Neuer Befund (nicht sofort): wartet auf das Bündel um 14 Uhr.
  const neu = jetzt => ({ ...spaeter(jetzt), zugaenge: () => ({ zugaenge: { shopify: { id: 'shopify', name: 'Shopify CLI', zustand: 'rot', handgriff: 'shopify store auth' }, github: { id: 'github', name: 'GitHub', zustand: 'rot', handgriff: 'gh auth login' } } }) });
  await lauf(privat, [], { holen, jetzt: SPAET, quellen: neu(SPAET) });
  assert.equal(gesendet.length, 1, '11 Uhr: Befunde warten');
  await lauf(privat, [], { holen, jetzt: NACHMITTAG, quellen: neu(NACHMITTAG) });
  assert.equal(gesendet.length, 2);
  assert.match(gesendet[1], /Neu:[^]*Anmeldung nötig: Shopify CLI/);
  assert.ok(!gesendet[1].includes('GitHub'), 'der stehende Befund steht nicht im 14-Uhr-Bündel');
  assert.equal(leseZuletzt(privat).tagesbericht, '2026-12-02', 'Tagesbericht-Datum bleibt');
  assert.equal(fs.existsSync(berichtPfad(privat, '2026-12-02')), false, 'ohne Fehler keine Ersatzdatei');
});

test('Lauf: Rhythmus über den Tag - 8 Tagesbericht, 11 still, 14 nur Neues, danach Ruhe, Sofort tagsüber', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const gesendet = [];
  const holen = async (url, opt) => { gesendet.push(JSON.parse(opt.body).text); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  // Zu jedem Zeitpunkt ein frischer Musterlauf, sonst wäre "Musterautomatik steht" ein neuer Befund.
  const stand = (jetzt, extra = {}) => ({ ...ruhigeQuellen(), muster: () => ({ konfig: { aktiv: true }, journal: { sendungen: [], letzterLauf: { am: new Date(jetzt.getTime() - 300_000).toISOString(), hinweis: null } } }), codex: () => ({ zeit: new Date(jetzt.getTime() - 600_000).toISOString(), woche: 40, fuenfStunden: 10, resetWoche: '2026-12-07T12:00:00Z', plan: 'plus', erreicht: null }), ...extra });
  const mit = (jetzt, quellen, abschnitte) => lauf(privat, [], { holen, jetzt, quellen, abschnitte });

  await mit(MI(8), stand(MI(8)));
  assert.equal(gesendet.length, 1, '8 Uhr: Tagesbericht, auch ruhig');
  assert.match(gesendet[0], /Alles ruhig|Punkt/);

  // 11 Uhr: eine neue Entscheidung wartet auf 14 Uhr.
  const frisch = { module: { ...NUR_ENTSCHEIDEN }, posteingang: () => null };
  await mit(MI(11), stand(MI(11)), frisch);
  assert.equal(gesendet.length, 1);

  // Mittag: Freigaben neu, aber Ruhezeit.
  const freigaben = () => ({ offen: [{ nummer: 'F-aaaaaa' }], erledigtHeute: 0, fehler: [] });
  let r = await mit(MI(12, 30), stand(MI(12, 30), { freigaben }), frisch);
  assert.equal(gesendet.length, 1);
  assert.match(r.aus.join('\n'), /Ruhezeit/);
  assert.equal(fs.existsSync(path.join(privat, 'routinen', 'sekretaer', 'status.json')), true, 'Lebenszeichen auch ohne Senden');

  // 14 Uhr: genau ein Bündel mit dem Neuen (Freigaben und die wartende Entscheidung).
  await mit(MI(14, 30), stand(MI(14, 30), { freigaben }), frisch);
  assert.equal(gesendet.length, 2);
  assert.match(gesendet[1], /Freigaben offen: 1/);
  assert.match(gesendet[1], /Zu entscheiden:\n- B1066: 3 Pakete/);
  assert.deepEqual(leseZuletzt(privat).slots.stunden, [8, 14]);

  // Danach: mehr Freigaben ändern den Schlüssel nicht, nichts geht raus.
  const mehr = () => ({ offen: [{ nummer: 'F-aaaaaa' }, { nummer: 'F-bbbbbb' }], erledigtHeute: 0, fehler: [] });
  await mit(MI(15, 30), stand(MI(15, 30), { freigaben: mehr }), frisch);
  assert.equal(gesendet.length, 2, 'höchstens ein Bündel je Slot');

  // Sofort: Frist heute.
  const frist = (jetzt) => stand(jetzt, { freigaben: mehr, ausschreibungen: () => [{ nummer: 'F-cccccc', tage: 0 }] });
  await mit(MI(15, 40), frist(MI(15, 40)), frisch);
  assert.equal(gesendet.length, 3);
  assert.match(gesendet[2], /^Sekretär 02\.12\.: SOFORT/);
  assert.match(gesendet[2], /Ausschreibung: Frist heute \(F-cccccc\)/);
  assert.deepEqual(leseZuletzt(privat).slots.stunden, [8, 14], 'ein Sofort bedient keinen Slot');
  await mit(MI(15, 50), frist(MI(15, 50)), frisch);
  assert.equal(gesendet.length, 3, 'Sofort nur einmal je Anlass');
});

test('Lauf am Sonntag und nachts: nichts ausser Eskalation', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const gesendet = [];
  const holen = async (url, opt) => { gesendet.push(JSON.parse(opt.body).text); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  const so = await lauf(privat, [], { holen, jetzt: SONNTAG, quellen: ruhigeQuellen() });
  assert.equal(so.code, 0);
  assert.equal(gesendet.length, 0);
  assert.match(so.aus.join('\n'), /Sonntag/);
  await lauf(privat, [], { holen, jetzt: NACHTS, quellen: ruhigeQuellen() });
  assert.equal(gesendet.length, 0);
  await lauf(privat, [], { holen, jetzt: SONNTAG, quellen: { ...ruhigeQuellen(), ausschreibungen: () => [{ nummer: 'F-cccccc', tage: 0 }] } });
  assert.equal(gesendet.length, 1, 'Frist heute geht auch sonntags');
});

test('Lauf: ein langes Bündel geht als mehrere Teile raus, Zustand wird einmal gespeichert', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const gesendet = [];
  const holen = async (url, opt) => { gesendet.push(JSON.parse(opt.body).text); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  const viele = { module: { bestellAssistent: { vorschlaegeFuerBericht: () => ({ neu: Array.from({ length: 70 }, (_, i) => ({ zeile: `B${2000 + i}: ${'Pakete bestellen '.repeat(5)}` })), offen: [], erledigt: 0 }) }, versand: null, zuschnitt: null }, posteingang: () => null };
  await lauf(privat, [], { holen, abschnitte: viele, quellen: ruhigeQuellen() });
  assert.ok(gesendet.length >= 2);
  for (const t of gesendet) assert.ok(t.length <= TELEGRAM_MAX_ZEICHEN);
  assert.ok(gesendet.at(-1).endsWith(LINK), 'der Link steht am Ende des letzten Teils');
  assert.equal(leseZuletzt(privat).zeilen.length, 70);
});

test('Lauf ohne Telegram-Datei: Mitteilung und Datei 600, Exit 0, Hinweis im Status', async () => {
  const privat = tmp();
  const r = await lauf(privat, []);
  assert.equal(r.code, 0);
  const datei = berichtPfad(privat, '2026-12-02');
  assert.equal(modus(datei), 0o600);
  assert.match(fs.readFileSync(datei, 'utf8'), /Sekretär 02\.12\./);
  assert.equal(r.meldungen.length, 1);
  assert.match(r.meldungen[0][1], /Sekretär 02\.12\./);
  assert.ok(!r.meldungen[0][1].includes('#'), 'Mitteilung nur mit Kopfzeile, keine Nummern');
  assert.match(liesStatus(privat, 'sekretaer').hinweis, /nicht eingerichtet/);
  assert.equal(leseZuletzt(privat).tagesbericht, '2026-12-02', 'abgelegt gilt als zugestellt');
});

test('Lauf mit zu offener Telegram-Datei: nicht senden, Ersatzweg', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG, 0o644);
  const holen = async () => { throw new Error('darf nicht senden'); };
  const r = await lauf(privat, [], { holen });
  assert.equal(r.code, 0);
  assert.equal(fs.existsSync(berichtPfad(privat, '2026-12-02')), true);
  assert.match(r.aus.join('\n'), /zu offen/);
  assert.ok(!r.aus.join('\n').includes(TOKEN));
});

test('Sendefehler: Exit 1, Ersatzweg, Zustand nicht gespeichert, Token nirgends zu sehen', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const holen = async () => { throw new Error(`fetch failed https://api.telegram.org/bot${TOKEN}/sendMessage`); };
  const r = await lauf(privat, [], { holen });
  assert.equal(r.code, 1);
  assert.equal(fs.existsSync(berichtPfad(privat, '2026-12-02')), true);
  assert.equal(r.meldungen.length, 1);
  assert.equal(fs.existsSync(zuletztPfad(privat)), false, 'nicht zugestellt: naechster Takt versucht es erneut');
  const status = liesStatus(privat, 'sekretaer');
  assert.equal(status.ok, false);
  assert.equal(status.art, 'senden');
  const alles = JSON.stringify([r.aus, r.fehler, r.meldungen, status, fs.readFileSync(berichtPfad(privat, '2026-12-02'), 'utf8')]);
  assert.ok(!alles.includes(TOKEN) && !alles.includes('AAFgeheim'));
});

test('unbekannte Argumente: Exit 2', async () => {
  const r = await lauf(tmp(), ['--senden']);
  assert.equal(r.code, 2);
});

// --- Einbindung ---------------------------------------------------------------------

test('Status-Eintrag: sekretaer in STATUS_DATEIEN, eigener Dienst, Fenster Mo-Sa', () => {
  const e = STATUS_DATEIEN.find(s => s.id === 'sekretaer');
  assert.equal(e.datei, 'sekretaer/status.json');
  assert.equal(e.label, 'net.teppich-paradies.sekretaer');
  assert.equal(e.titel, 'Sekretär-Bericht');
  assert.ok(e.fenster && e.stummNachMin >= 120);
});

test('Vorlage, Einrichtungsskript und package.json kennen den Dienst', () => {
  const wurzel = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const vorlage = fs.readFileSync(path.join(wurzel, 'operations/launchagents/net.teppich-paradies.sekretaer.plist.vorlage'), 'utf8');
  assert.match(vorlage, /<string>net\.teppich-paradies\.sekretaer<\/string>/);
  assert.match(vorlage, /operations\/scripts\/sekretaer\.mjs/);
  const skript = fs.readFileSync(path.join(wurzel, 'operations/scripts/dienste-einrichten.sh'), 'utf8');
  assert.match(skript, /"\$1" != "--sekretaer"/);
  assert.match(skript, /sekretaer_einrichten\(\)/);
  const routinenBlock = skript.match(/ROUTINEN_LABELS=\(([^)]*)\)/)[1];
  assert.ok(!routinenBlock.includes('sekretaer'), 'nicht Teil von --routinen');
  assert.equal(JSON.parse(fs.readFileSync(path.join(wurzel, 'package.json'), 'utf8')).scripts.sekretaer, 'node operations/scripts/sekretaer.mjs');
});

// ---------------------------------------------------------------- Echte Modulformen (Integration 06.12.2026)

const VORSCHLAG = {
  nr: 3, kennung: 'B3', schluessel: '#1066|A', bestellnummer: '#1066', lieferantName: 'Lieferant A', positionen: [{}, {}],
  optionen: [{ nr: 1, label: 'direkt an den Kunden', stand: 's1' }, { nr: 2, label: 'in den Laden', stand: 's2' }],
};
const ECHT = {
  bestellAssistent: {
    vorschlaegeFuerBericht: () => ({ neu: [VORSCHLAG], offen: [], erledigt: [{ art: 'bestellt' }], veraltet: false }),
    leseKonfig: () => ({ aktiv: true }),
    markiereGemeldet: (privat, gezeigt) => { ECHT.gemeldet = gezeigt; },
  },
  versand: { versandFuerBericht: () => ({ heute: [{ nr: 'V1', zeile: 'V1 · #1060 · 1 Rolle · Vorschlag GEL' }], wartet: [], gebucht: [], probleme: [{ zeile: 'V2 · #1058 · Buchung unklar' }], veraltet: false }) },
  zuschnitt: { zuschnittFuerBericht: () => ({ aktiv: true, gesendetHeute: ['#1062'], offenUnklar: [{ bestellung: '#1061', status: 'unklar', grund: 'Versand nicht bestätigt' }], vorbereitet: 0, hinweis: null }) },
};

test('Bündel: echte Rückgabeformen von Bestell-Assistent, Versand und Zuschnitt werden zu Zeilen mit Antworthilfe', async () => {
  const a = await sammleAbschnitte({ privat: '/nicht/benutzt', jetzt: JETZT }, { module: ECHT, posteingang: () => null });
  assert.deepEqual(a.entscheiden.zeilen.map(z => z.zeile), [...bestellZeilen(VORSCHLAG), 'Antwort: „B3 ja“ (Vorschlag), „B3 2“ (Alternative), „B3 selbst“, „B3 später“, Mail vorher ansehen: „B3 mail“']);
  assert.equal(a.entscheiden.zeilen.filter(z => z.unter).length, 4, 'Details sind Unterzeilen');
  assert.equal(a.entscheiden.erledigt, 1);
  assert.equal(a.versand.zeilen[0].sofort, true, 'unklare Buchung ist eine Eskalation');
  assert.match(a.versand.zeilen.at(-1).zeile, /^Nummer zurück: „V3 GLS/);
  assert.deepEqual(a.zuschnitt.zeilen.map(z => z.zeile), ['#1061: Zuschnitt-Mail Versand nicht bestätigt']);
  assert.equal(a.zuschnitt.gesendet, 1);
  // Veraltete Vorschlaege erscheinen nicht.
  const alt = await sammleAbschnitte({ privat: '/x', jetzt: JETZT }, { module: { ...ECHT, bestellAssistent: { vorschlaegeFuerBericht: () => ({ neu: [VORSCHLAG], offen: [], erledigt: [], veraltet: true }) } }, posteingang: () => null });
  assert.equal(alt.entscheiden, null);
});

test('Bündel: Hilfezeile allein löst nie eine Nachricht aus und erscheint nur mit Inhalt; gezeigte Vorschläge werden gemeldet', async () => {
  const a = await sammleAbschnitte({ privat: '/x', jetzt: JETZT }, { module: ECHT, posteingang: () => null });
  const text = baueBericht({ befunde: [], neueBestellungen: [], abschnitte: a, zuletzt: null, art: 'tag', link: null, jetzt: JETZT }).text;
  assert.match(text, /B3 · #1066/);
  assert.match(text, /Antwort: „B3 ja“/);
  // Spaeter: Vorschlag schon gezeigt -> „nur Neues“ zeigt auch die Hilfezeile nicht.
  const zuletzt = { zeilen: a.entscheiden.zeilen.map(z => z.zeile).concat(a.versand.zeilen.map(z => z.zeile), a.zuschnitt.zeilen.map(z => z.zeile)) };
  const spaet = baueBericht({ befunde: [], neueBestellungen: [], abschnitte: a, zuletzt, art: 'buendel', link: null, jetzt: JETZT }).text;
  assert.doesNotMatch(spaet, /Antwort: „B3 ja“/);
  ECHT.gemeldet = null;
  assert.equal(await meldeGezeigt({ privat: '/x', jetzt: JETZT, abschnitte: a, text }, { module: ECHT }), 1);
  assert.equal(ECHT.gemeldet[0], VORSCHLAG, 'genau das gezeigte Objekt (mit Fingerabdruck)');
  assert.equal(await meldeGezeigt({ privat: '/x', jetzt: JETZT, abschnitte: a, text: 'anderer Text' }, { module: ECHT }), 0);
});

test('Bestellblock: Artikel, Farbe, Maß, Einfassung, Weg mit Abholort und Grund, Abgleich – ohne Kundendaten', () => {
  const v = {
    nr: 2, kennung: 'B2', schluessel: '#1268|A', bestellnummer: '#1268', lieferantName: 'Lieferant A', datum: '2026-12-05T14:34:28.000Z',
    positionen: [{ titel: 'Solera Kettelteppich nach Maß', farbe: 'Greige (011)', menge: 1, einheit: 'stueck', mass: '306 × 419 cm (Rechteck)', einfassung: 'Gekettelt', artikelnummer: 'TEPSOLI04_011', hersteller: null }],
    optionen: [
      { nr: 1, weg: 'abholung', label: 'Abholung beim Lieferanten (für den Kettler)', grund: 'Maßteppich mit Einfassung: Regel „zum Kettler“', mails: [{ abholort: 'Niederlassung Nord' }] },
      { nr: 2, weg: 'laden', label: 'an den Laden', mails: [{}] }, { nr: 3, weg: 'kunde', label: 'direkt an den Kunden', mails: [{}] }],
    abgleich: ['Abgleich mit Lieferant A: dort keine Ware mit gleichen Werten'],
  };
  assert.deepEqual(bestellZeilen(v), [
    'B2 · #1268 · Lieferant A · vom 05.12. · 1 Position',
    'B2 · 1 Stück Solera Kettelteppich nach Maß · Greige (011) · 306 × 419 cm (Rechteck) · Gekettelt · Art. TEPSOLI04_011',
    'B2 · Vorschlag 1) Abholung Niederlassung Nord (für den Kettler) – Maßteppich mit Einfassung: Regel „zum Kettler“',
    'B2 · sonst 2) an den Laden · 3) direkt an den Kunden',
    'B2 · Abgleich mit Lieferant A: dort keine Ware mit gleichen Werten',
  ]);
  const h = bestellZeilen({ ...v, kennung: 'B4', nurHinweis: true, grundHinweis: 'Stammdaten fehlen (kundennummer)', optionen: [] });
  assert.match(h[0], /^B4 · #1268 · Lieferant A · vom 05\.12\. · 1 Position – selbst bestellen: Stammdaten fehlen \(kundennummer\) \(„B4 selbst“\)$/);
  // Bericht: Unterzeilen eingerueckt, zaehlen nicht als Punkt; ein Block erscheint ganz, wenn eine Zeile neu ist.
  const zeilen = bestellZeilen(v).map((zeile, i) => ({ zeile, unter: i > 0, gruppe: 'B2' }));
  const r = baueBericht({ abschnitte: { entscheiden: { zeilen } }, art: 'tag', jetzt: new Date('2026-12-07T08:00:00Z') });
  assert.match(r.text, /: 1 Punkt\n/);
  assert.match(r.text, /\n- B2 · #1268[^\n]*\n   B2 · 1 Stück/);
  const zuletzt = { zeilen: zeilen.slice(0, 4).map(z => z.zeile) };
  const b = baueBericht({ abschnitte: { entscheiden: { zeilen } }, art: 'buendel', zuletzt, jetzt: new Date('2026-12-07T08:00:00Z') });
  assert.equal(b.zeilen.length, 5, 'ganzer Block, obwohl nur die Abgleichzeile neu ist');
});
