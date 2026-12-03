import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sammle, bewerte, bewerteBestellungen, entscheide, formatiere, leseTelegram, sendeTelegram, ohneToken,
  leseZuletzt, telegramPfad, zuletztPfad, berichtPfad, MAX_ZEILEN,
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

function sammeln(quellen, zuletzt = null, jetzt = JETZT) {
  return bewerte(sammle({ privat: '/nicht/benutzt', jetzt, codexDir: '/nicht/benutzt' }, quellen), { jetzt, zuletzt });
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
  const { befunde, neueBestellungen } = sammeln({ ...mitStoerungen(), muster: () => ({ konfig: { aktiv: false }, journal: { sendungen: [] } }) }, { am: vorMin(24 * 60) });
  const keys = befunde.map(b => b.key);
  assert.ok(keys.includes('zugang:github'));
  assert.ok(keys.includes('dienst:gel-diesel:netz'));
  assert.ok(keys.includes('stumm:lieferbelege'));
  assert.ok(keys.includes('muster:aus'));
  assert.ok(keys.some(k => k.startsWith('einkauf:#1067')));
  assert.ok(!keys.some(k => k.includes('codex-stand')), 'Codex und Musterautomatik werden direkt bewertet, nicht doppelt als Dienst');
  assert.deepEqual(neueBestellungen, ['#1066', '#1067'], 'nur bezahlte, echte Bestellungen; Testbestellung und unbezahlte nicht');
  const stumm = befunde.find(b => b.key === 'stumm:lieferbelege');
  assert.match(stumm.text, /seit 6 Std\./);
});

test('Text ohne Namen, Adressen, Mailtexte und freie Statusmeldungen', () => {
  const { befunde, neueBestellungen } = sammeln(mitStoerungen(), { am: vorMin(24 * 60) });
  const text = formatiere({ befunde, neueBestellungen, link: LINK, jetzt: JETZT });
  for (const g of GEHEIM) assert.ok(!text.includes(g), `"${g}" darf nicht im Bericht stehen`);
  assert.match(text, /#1066/);
  assert.ok(text.split('\n').length <= MAX_ZEILEN);
});

test('Zeilengrenze: viele Befunde werden gekuerzt, Link bleibt am Ende', () => {
  const befunde = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, text: `Befund ${i}` }));
  const text = formatiere({ befunde, neueBestellungen: ['#1066'], link: LINK, jetzt: JETZT });
  const zeilen = text.split('\n');
  assert.ok(zeilen.length <= MAX_ZEILEN);
  assert.equal(zeilen.at(-1), LINK);
  assert.match(text, /… und \d+ weitere/);
  assert.match(zeilen[0], /30 Punkte/);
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

test('Freigaben: offene Vorschläge als ein Befund mit Nummern, ohne Inhalte; Schlüssel hängt nur an der Menge', () => {
  const vorschlag = nummer => ({ nummer, quelle: 'entwurf', art: 'Antwort-Entwurf prüfen', zusatz: 'Klasse F1 Erika Mustermann', link: 'https://mail.google.com/mail/u/0/#all/ab12' });
  const mit = offen => sammeln({ ...ruhigeQuellen(), freigaben: () => ({ offen: offen.map(vorschlag), erledigtHeute: 0, fehler: [] }) }, { am: vorMin(24 * 60) });
  const { befunde } = mit(['F-bbbbbb', 'F-aaaaaa']);
  assert.deepEqual(befunde.map(b => b.key), ['freigaben:F-aaaaaa,F-bbbbbb']);
  assert.equal(befunde[0].text, 'Freigaben offen: 2, F-aaaaaa, F-bbbbbb');
  assert.equal(mit(['F-aaaaaa', 'F-bbbbbb']).befunde[0].key, befunde[0].key, 'Reihenfolge ändert den Schlüssel nicht');
  const text = formatiere({ befunde, link: LINK, jetzt: JETZT });
  for (const g of [...GEHEIM, 'Klasse', 'mail.google.com']) assert.ok(!text.includes(g), `"${g}" darf nicht im Bericht stehen`);
  // Unveränderter Stand wird nicht erneut gemeldet; ein neuer Vorschlag ist nicht dringend und wartet auf das zweite Bündel.
  const zuletzt = { tagesbericht: '2026-12-02', schluessel: befunde.map(b => b.key) };
  assert.equal(entscheide({ jetzt: NACHMITTAG, zuletzt, befunde }).senden, false);
  const mehr = mit(['F-aaaaaa', 'F-bbbbbb', 'F-cccccc']).befunde;
  assert.equal(entscheide({ jetzt: SPAET, zuletzt, befunde: mehr }).senden, false, 'vor 14 Uhr: nicht dringend, wartet');
  assert.deepEqual(entscheide({ jetzt: NACHMITTAG, zuletzt, befunde: mehr }), { senden: true, art: 'buendel' });
  assert.deepEqual(mit([]).befunde, [], 'nichts offen: kein Befund');
});

test('Freigaben: Ausfall oder unvollständige Quelle wird gemeldet, ein ungültiger Wert nie als Nummer', () => {
  const kaputt = sammeln({ ...ruhigeQuellen(), freigaben: () => { throw new Error('kaputt Erika Mustermann'); } }, { am: vorMin(24 * 60) }).befunde;
  assert.deepEqual(kaputt.map(b => b.key), ['quelle:freigaben']);
  assert.ok(!kaputt[0].text.includes('Erika'));
  const teil = sammeln({ ...ruhigeQuellen(), freigaben: () => ({ offen: [{ nummer: 'Erika Mustermann' }, { nummer: 'F-aaaaaa' }], erledigtHeute: 0, fehler: ['Ausschreibungen: kaputt'] }) }, { am: vorMin(24 * 60) }).befunde;
  assert.deepEqual(teil.map(b => b.key), ['quelle:freigaben', 'freigaben:F-aaaaaa']);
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

test('Tagesbericht: erster Lauf ab 8 Uhr sendet immer, auch ruhig; danach nur neue Befunde', () => {
  assert.deepEqual(entscheide({ jetzt: JETZT, zuletzt: null, befunde: [] }), { senden: true, art: 'tag' });
  const zuletzt = { am: JETZT.toISOString(), schluessel: ['zugang:github'], tagesbericht: '2026-12-02' };
  const alt = [{ key: 'zugang:github' }];
  assert.equal(entscheide({ jetzt: SPAET, zuletzt, befunde: alt }).senden, false);
  assert.deepEqual(entscheide({ jetzt: SPAET, zuletzt, befunde: [...alt, { key: 'dienst:x:', dringend: true }] }), { senden: true, art: 'neu' });
  assert.equal(entscheide({ jetzt: SPAET, zuletzt: { ...zuletzt, tagesbericht: '2026-12-01' }, befunde: alt }).art, 'tag', 'neuer Tag, neuer Tagesbericht');
});

test('Bündel: höchstens zwei am Tag, dazwischen sofort nur Dringendes', () => {
  const tag = { am: JETZT.toISOString(), schluessel: ['einkauf:alt'], tagesbericht: '2026-12-02' };
  const nichtDringend = { key: 'einkauf:neu', text: 'Einkauf offen', dringend: false };
  const dringend = { key: 'dienst:x:', text: 'Dienst gestört', dringend: true };
  const alt = { key: 'einkauf:alt', dringend: false };
  // Vormittag: nicht Dringendes wartet, Dringendes geht sofort.
  assert.deepEqual(entscheide({ jetzt: SPAET, zuletzt: tag, befunde: [alt, nichtDringend] }), { senden: false, grund: 'neue Befunde warten auf das nächste Bündel' });
  assert.equal(entscheide({ jetzt: SPAET, zuletzt: tag, befunde: [alt, nichtDringend, dringend] }).art, 'neu');
  // Ab 14 Uhr: zweites Bündel nur mit Neuem seit dem Tagesbericht.
  assert.deepEqual(entscheide({ jetzt: NACHMITTAG, zuletzt: tag, befunde: [alt, nichtDringend] }), { senden: true, art: 'buendel' });
  assert.deepEqual(entscheide({ jetzt: NACHMITTAG, zuletzt: tag, befunde: [alt] }), { senden: false, grund: 'kein neuer Befund' });
  // Zweites Bündel schon gesendet: nichts Nicht-Dringendes mehr, Dringendes weiterhin sofort.
  const zwei = { ...tag, zweitesBuendel: '2026-12-02' };
  assert.equal(entscheide({ jetzt: NACHMITTAG, zuletzt: zwei, befunde: [alt, nichtDringend] }).senden, false);
  assert.equal(entscheide({ jetzt: NACHMITTAG, zuletzt: zwei, befunde: [alt, nichtDringend, dringend] }).art, 'neu');
  // Ein zweites Bündel von gestern zählt nicht.
  assert.equal(entscheide({ jetzt: NACHMITTAG, zuletzt: { ...tag, zweitesBuendel: '2026-12-01' }, befunde: [alt, nichtDringend] }).art, 'buendel');
  // Ohne Tagesbericht des Tages gibt es kein zweites Bündel, sondern den Tagesbericht.
  assert.equal(entscheide({ jetzt: NACHMITTAG, zuletzt: { ...tag, tagesbericht: '2026-12-01' }, befunde: [alt, nichtDringend] }).art, 'tag');
  // Vor 8 Uhr (7 Uhr im Fenster): nur Dringendes.
  const sieben = new Date('2026-12-02T06:10:00Z');
  assert.equal(entscheide({ jetzt: sieben, zuletzt: { ...tag, tagesbericht: '2026-12-01' }, befunde: [nichtDringend] }).senden, false);
  assert.equal(entscheide({ jetzt: sieben, zuletzt: { ...tag, tagesbericht: '2026-12-01' }, befunde: [dringend] }).art, 'neu');
  // Ein Befund ohne Feld gilt nie als dringend (nur ausdrücklich dringend geht sofort).
  assert.equal(entscheide({ jetzt: SPAET, zuletzt: tag, befunde: [{ key: 'x' }] }).senden, false);
});

test('Dringend: Störungen, Anmeldung und Fristen sofort; Einkauf, Freigaben und neu bezahlt nur im Bündel', () => {
  const { befunde } = sammeln({
    ...mitStoerungen(),
    freigaben: () => ({ offen: [{ nummer: 'F-aaaaaa' }], erledigtHeute: 0, fehler: [] }),
    ausschreibungen: () => [{ nummer: 'F-bbbbbb', tage: 2 }],
  }, { am: vorMin(24 * 60) });
  const dringend = Object.fromEntries(befunde.map(b => [b.key.split(':')[0], b.dringend]));
  assert.equal(dringend.zugang, true);
  assert.equal(dringend.dienst, true);
  assert.equal(dringend.stumm, true);
  assert.equal(dringend.frist, true);
  assert.equal(dringend.einkauf, false);
  assert.equal(dringend.freigaben, false);
  assert.ok(befunde.every(b => typeof b.dringend === 'boolean'), 'jeder Befund trägt das Feld');
  // "Neu bezahlt" ist kein Befund, sondern Info im Buendel: nie Anlass zum sofortigen Senden.
  const { neueBestellungen } = sammeln(ruhigeQuellen(), { am: vorMin(24 * 60) });
  assert.deepEqual(neueBestellungen, ['#1066']);
  const { befunde: ruhig } = sammeln(ruhigeQuellen(), { am: vorMin(24 * 60) });
  assert.equal(entscheide({ jetzt: SPAET, zuletzt: { tagesbericht: '2026-12-02', schluessel: [] }, befunde: ruhig }).senden, false);
});

test('Fristen: Befund nur mit Nummer und Tagen (nie der Titel), Schlüssel unabhängig von den Tagen', () => {
  const mit = tage => sammeln({ ...ruhigeQuellen(), ausschreibungen: () => [{ nummer: 'F-bbbbbb', tage, titel: 'Geheim-Teppich Rathaus' }, { nummer: 'kein Wert', tage: 1 }, { nummer: 'F-cccccc', tage: 'x' }] }, { am: vorMin(24 * 60) }).befunde;
  const [b] = mit(2);
  assert.equal(mit(2).length, 1, 'ungültige Nummer und Tage fallen weg');
  assert.equal(b.text, 'Ausschreibung: Frist in 2 Tagen (F-bbbbbb)');
  assert.equal(mit(1)[0].text, 'Ausschreibung: Frist in 1 Tag (F-bbbbbb)');
  assert.equal(mit(0)[0].text, 'Ausschreibung: Frist heute (F-bbbbbb)');
  assert.equal(mit(1)[0].key, b.key, 'dieselbe Frist wird nicht täglich neu gemeldet');
  assert.ok(!JSON.stringify(b).includes('Geheim'));
  const kaputt = sammeln({ ...ruhigeQuellen(), ausschreibungen: () => { throw new Error('kaputt Erika'); } }, { am: vorMin(24 * 60) }).befunde;
  assert.deepEqual(kaputt.map(x => [x.key, x.dringend]), [['quelle:Ausschreibungen', false]]);
});

test('Fenster: Sonntag und Nacht senden nichts, --erzwingen ignoriert es', () => {
  assert.equal(entscheide({ jetzt: SONNTAG, zuletzt: null, befunde: [{ key: 'a' }] }).senden, false);
  assert.equal(entscheide({ jetzt: NACHTS, zuletzt: null, befunde: [{ key: 'a' }] }).senden, false);
  assert.equal(entscheide({ jetzt: SONNTAG, zuletzt: null, befunde: [], erzwingen: true }).senden, true);
  assert.equal(entscheide({ jetzt: new Date('2026-12-02T06:10:00Z'), zuletzt: null, befunde: [] }).senden, false, '7 Uhr: noch kein Tagesbericht, nichts Neues');
});

test('neu-Bericht markiert nur die neuen Befunde', () => {
  const zuletzt = { schluessel: ['a'], tagesbericht: '2026-12-02' };
  const text = formatiere({ befunde: [{ key: 'a', text: 'alt' }, { key: 'b', text: 'frisch' }], zuletzt, art: 'neu', jetzt: SPAET });
  assert.match(text, /- alt/);
  assert.match(text, /NEU frisch/);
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

function lauf(privat, argv, { jetzt = JETZT, quellen = mitStoerungen(), holen, melde } = {}) {
  const aus = []; const fehler = []; const meldungen = [];
  const deps = { env: { TP_PRIVAT_DIR: privat, HOME: privat }, jetzt, quellen, aus: t => aus.push(t), fehler: t => fehler.push(t),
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

test('Lauf mit Telegram: Tagesbericht gesendet, Zustand 600, danach nichts Neues, neuer Befund wird gesendet', async () => {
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
  assert.equal(leseZuletzt(privat).tagesbericht, '2026-12-02');
  assert.equal(liesStatus(privat, 'sekretaer').ok, true);

  // Spaeter am Tag: der Musterlauf ist wieder frisch, sonst waere "Musterautomatik steht" ein neuer Befund.
  const spaeter = () => ({ ...mitStoerungen(), muster: () => ({ konfig: { aktiv: true }, journal: { sendungen: [], letzterLauf: { am: new Date(SPAET.getTime() - 300_000).toISOString(), hinweis: null } } }) });
  r = await lauf(privat, [], { holen, jetzt: SPAET, quellen: spaeter() });
  assert.equal(gesendet.length, 1, 'nichts Neues: nichts gesendet');
  assert.match(r.aus.join('\n'), /nichts gesendet/);

  const neu = spaeter();
  neu.zugaenge = () => ({ zugaenge: { shopify: { id: 'shopify', name: 'Shopify CLI', zustand: 'rot', handgriff: 'shopify store auth' }, github: { id: 'github', name: 'GitHub', zustand: 'rot', handgriff: 'gh auth login' } } });
  await lauf(privat, [], { holen, jetzt: SPAET, quellen: neu });
  assert.equal(gesendet.length, 2);
  assert.match(gesendet[1], /NEU Anmeldung nötig: Shopify CLI/);
  assert.equal(leseZuletzt(privat).tagesbericht, '2026-12-02', 'Tagesbericht-Datum bleibt');
  assert.equal(fs.existsSync(berichtPfad(privat, '2026-12-02')), false, 'ohne Fehler keine Ersatzdatei');
});

test('Lauf: Tagesbericht, dann Nicht-Dringendes erst im zweiten Bündel ab 14 Uhr (einmal), Dringendes sofort', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const gesendet = [];
  const holen = async (url, opt) => { gesendet.push(JSON.parse(opt.body).text); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  // Zu jedem Zeitpunkt ein frischer Musterlauf, sonst wäre "Musterautomatik steht" ein neuer Befund.
  const stand = (jetzt, extra = {}) => ({ ...mitStoerungen(), muster: () => ({ konfig: { aktiv: true }, journal: { sendungen: [], letzterLauf: { am: new Date(jetzt.getTime() - 300_000).toISOString(), hinweis: null } } }), ...extra });
  await lauf(privat, [], { holen, jetzt: JETZT, quellen: stand(JETZT) });
  assert.equal(gesendet.length, 1, 'Tagesbericht');
  assert.equal(leseZuletzt(privat).zweitesBuendel, null);

  // Neu, aber nicht dringend: Freigaben offen. Vormittags wartet es.
  const freigaben = () => ({ offen: [{ nummer: 'F-aaaaaa' }], erledigtHeute: 0, fehler: [] });
  let r = await lauf(privat, [], { holen, jetzt: SPAET, quellen: stand(SPAET, { freigaben }) });
  assert.equal(gesendet.length, 1);
  assert.match(r.aus.join('\n'), /warten auf das nächste Bündel/);
  assert.equal(fs.existsSync(path.join(privat, 'routinen', 'sekretaer', 'status.json')), true, 'Lebenszeichen auch ohne Senden');

  // Ab 14 Uhr: zweites Bündel, genau einmal.
  await lauf(privat, [], { holen, jetzt: NACHMITTAG, quellen: stand(NACHMITTAG, { freigaben }) });
  assert.equal(gesendet.length, 2);
  assert.match(gesendet[1], /NEU Freigaben offen: 1, F-aaaaaa/);
  assert.equal(leseZuletzt(privat).zweitesBuendel, '2026-12-02');
  assert.equal(leseZuletzt(privat).tagesbericht, '2026-12-02', 'Tagesbericht-Datum bleibt');
  const mehr = () => ({ offen: [{ nummer: 'F-aaaaaa' }, { nummer: 'F-bbbbbb' }], erledigtHeute: 0, fehler: [] });
  const spaeter = new Date(NACHMITTAG.getTime() + 3_600_000);
  await lauf(privat, [], { holen, jetzt: spaeter, quellen: stand(spaeter, { freigaben: mehr }) });
  assert.equal(gesendet.length, 2, 'höchstens zwei Bündel am Tag');

  // Dringendes geht trotzdem sofort.
  const dringend = stand(spaeter, { freigaben: mehr, ausschreibungen: () => [{ nummer: 'F-cccccc', tage: 1 }] });
  await lauf(privat, [], { holen, jetzt: spaeter, quellen: dringend });
  assert.equal(gesendet.length, 3);
  assert.match(gesendet[2], /NEU Ausschreibung: Frist in 1 Tag \(F-cccccc\)/);
  assert.equal(leseZuletzt(privat).zweitesBuendel, '2026-12-02', 'ein dringender Hinweis ersetzt das Bündel nicht');
});

test('Lauf ausserhalb des Fensters sendet nichts, schreibt aber Lebenszeichen', async () => {
  const privat = tmp();
  telegramAnlegen(privat, GUELTIG);
  const holen = async () => { throw new Error('darf nicht senden'); };
  const r = await lauf(privat, [], { holen, jetzt: SONNTAG });
  assert.equal(r.code, 0);
  assert.equal(liesStatus(privat, 'sekretaer').ok, true);
  assert.equal(fs.existsSync(zuletztPfad(privat)), false);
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
