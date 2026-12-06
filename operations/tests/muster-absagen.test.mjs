import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import {
  LABEL, VON, FEHLER_GRUND, suchenAbsagen, neuerTeil, istAbsage, artikelAus, zuordnen, bekannteMusterSkus,
  offeneMusterJeSku, werteAus, zusammenfassung, leseAbsagen, absagenPfad, htmlZuText,
} from '../lib/muster-absagen.mjs';
import { utf7Imap, labelSetzen } from '../lib/imap-label.mjs';
import { imapText } from '../lib/imap-lesen.mjs';
import { leseSperren, stand, mustersperrePfad, GRUND, MustersperreFehler } from '../lib/mustersperre.mjs';
import { musterAbsagenLauf, imShopSperren, abgebrocheneNachholen } from '../scripts/muster-absagen.mjs';

const JETZT = new Date('2026-12-03T10:00:00Z');

/** Rohe Mail wie von IMAP (Lieferant A, Pseudonym). */
const mail = ({ von = 'innendienst@lieferant-a.example', betreff = 'AW: Musterbestellung', text }) => Buffer.from([
  `From: Innendienst <${von}>`, 'To: kontakt@teppich-paradies.net', `Subject: ${betreff}`,
  'Date: Wed, 03 Dec 2026 09:12:00 +0100', 'Message-ID: <x@lieferant-a.example>',
  'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', text,
].join('\r\n'));

const ZITAT = [
  'Von: Teppich Paradies <kontakt@teppich-paradies.net>',
  'Gesendet: Dienstag, 2. Dezember 2026 10:00',
  'Betreff: Musterbestellung',
  '1× Art.-Nr. TEPRIGO4_030 · Farb-Nr. 30',
  '1× Art.-Nr. TEPFEELIN4_033 · Farb-Nr. 33',
  '1× Art.-Nr. TEPKORDA4_038 · Farb-Nr. 38',
].join('\n');

const LEXIKON = {
  produkte: [
    { handle: 'muster-feeling-teppichboden', titel: 'Muster Feeling Teppichboden', varianten: [
      { sku: 'M-TEPFEELIN4_033', farbe: 'Grau (033)' }, { sku: 'M-TEPFEELIN4_032', farbe: 'Anthrazit (032)' }] },
    { handle: 'muster-feel-alt', titel: 'Muster Feel', varianten: [{ sku: 'M-TEPFEEL04_033', farbe: 'Grau (033)' }] },
    { handle: 'muster-korda', titel: 'Muster Korda Teppichboden', varianten: [
      { sku: 'M-TEPKORDA4_032', farbe: 'Blau (032)' }, { sku: 'M-TEPKORDA4_038', farbe: 'Rot (038)' }] },
    { handle: 'muster-korcl', titel: 'Muster Korcl', varianten: [{ sku: 'M-TEPKORCL04_032', farbe: 'Blau (032)' }] },
    { handle: 'muster-kordanel', titel: 'Muster Kordanello', varianten: [{ sku: 'M-TEPKORDANE4_033', farbe: 'Grau (033)' }] },
    { handle: 'muster-rigo', titel: 'Muster Rigo', varianten: [{ sku: 'M-TEPRIGO4_030', farbe: 'Sand (030)' }] },
    { handle: 'muster-connet', titel: 'Muster Connet', varianten: [{ sku: 'M-TEPCONNET1_4022', farbe: '4022' }] },
    { handle: 'feeling-teppichboden', titel: 'Feeling Teppichboden', varianten: [{ sku: 'TEPFEELIN4_033', farbe: 'Grau (033)' }] },
  ],
};

const MODELL = {
  auftraege: [
    { id: 'gid://shopify/Order/1', name: '#1251', positionen: [
      { istMuster: true, sku: 'M-TEPFEELIN4_033', lineItemId: 'L1', titel: 'Muster Sentira Teppichboden', farbe: 'Grau (033)', handle: 'muster-sentira' },
      { istMuster: true, sku: 'M-TEPRIGO4_030', lineItemId: 'L2', titel: 'Muster Rigo', farbe: 'Sand (030)' },
      { istMuster: false, sku: 'TEPFEELIN4_033', lineItemId: 'L3', titel: 'Ware' }] },
    { id: 'gid://shopify/Order/2', name: '#1192', positionen: [{ istMuster: true, sku: 'M-TEPFEELIN4_033', lineItemId: 'L4', titel: 'Muster Sentira', farbe: 'Grau (033)' }] },
    { id: 'gid://shopify/Order/3', name: '#1100', storniert: true, positionen: [{ istMuster: true, sku: 'M-TEPFEELIN4_033', lineItemId: 'L5' }] },
    { id: 'gid://shopify/Order/4', name: '#1101', testbestellung: true, positionen: [{ istMuster: true, sku: 'M-TEPFEELIN4_033', lineItemId: 'L6' }] },
  ],
};

// --- Erkennung --------------------------------------------------------------

test('Absage: die Wendungen des Lieferanten werden erkannt, Zusagen und Sendungsinfos nicht', () => {
  for (const text of [
    'leider sind folgende Muster nicht mehr verfügbar:',
    'folgende Muster sind leider nicht lieferbar:',
    'leider gibt es folgende Artikel nicht mehr als Muster:',
    'leider gibt es folgenden Artikel ebenfalls nicht als Muster:',
    'leider gibt es zu folgendem Artikel kein Muster:',
    'leider ist folgendes Muster nicht mehr vorrätig:',
    'leider sind die Muster nicht mehr verfuegbar',
  ]) assert.ok(istAbsage({ text: `Guten Tag,\n${text}\n1× Art.-Nr. TEPRIGO4_030` }), text);
  assert.ok(istAbsage({ betreff: 'Musterbestellung nicht möglich', text: 'Dies als Info.' }));
  for (const text of ['Muster ist notiert und geht schnellstens für Sie raus.', 'die Muster sollten laut Sendungsverlauf am 04.11. zugestellt worden sein.', 'Ware ist nicht lieferbar bis KW 3.']) {
    assert.equal(istAbsage({ betreff: 'AW: Musterbestellung', text }), false, text);
  }
});

test('Neuer Teil: unsere zitierte Musterbestellung zaehlt nie mit', () => {
  const text = `Guten Tag,\nleider sind folgende Muster nicht lieferbar:\n1× Art.-Nr. TEPAMBR4_097\n\n${ZITAT}`;
  assert.doesNotMatch(neuerTeil(text), /TEPRIGO4/);
  assert.deepEqual(artikelAus(text).artNr, ['TEPAMBR4_097']);
  // Auch "> "-Zitate und "Am … schrieb …:".
  assert.equal(neuerTeil('oben\n> TEPRIGO4_030'), 'oben');
  assert.equal(neuerTeil('oben\nAm 02.12.2026 um 10:00 schrieb Teppich Paradies:\nTEPRIGO4_030'), 'oben');
  // Ein Zitat allein ist keine Absage.
  assert.equal(istAbsage({ text: `Danke!\n\n${ZITAT.replace('Betreff: Musterbestellung', 'Muster nicht lieferbar')}` }), false);
});

test('Artikel: Art.-Nr. in allen Formen und Linie + Farbe', () => {
  const a = artikelAus('1× Art.-Nr. TEPFEELIN4_033 · Farb-Nr. 33\n1× Art.-Nr. TEPCONNET1_4022\n1× LVTDESF7_702H\n- 1 × Kordana - Farbe 32\n- 1 × Kordana – Farbe Nr. 38\nMuster Farbe 12');
  assert.deepEqual(a.artNr, ['TEPFEELIN4_033', 'TEPCONNET1_4022', 'LVTDESF7_702H']);
  assert.deepEqual(a.linieFarbe, [{ linie: 'Kordana', farbe: '32' }, { linie: 'Kordana', farbe: '38' }]);
});

test('Zuordnung: nur bekannte Muster-SKUs, laengster Stamm gewinnt, sonst von Hand', () => {
  const bekannt = bekannteMusterSkus(LEXIKON);
  assert.ok(!bekannt.has('TEPFEELIN4_033'), 'Warenvarianten zaehlen nie');
  assert.deepEqual(zuordnen({ artNr: ['TEPFEELIN4_033', 'FEELIN4_032'] }, bekannt).skus, ['M-TEPFEELIN4_033', 'M-TEPFEELIN4_032']);
  // Kordana -> KORDA (nicht KORCL), Kordanello -> KORDANE (laenger als KORDA).
  const r = zuordnen({ linieFarbe: [{ linie: 'Kordana', farbe: '32' }, { linie: 'Kordanello', farbe: '33' }] }, bekannt);
  assert.deepEqual(r.skus, ['M-TEPKORDA4_032', 'M-TEPKORDANE4_033']);
  const offen = zuordnen({ artNr: ['LVTDESF7_702H'], linieFarbe: [{ linie: 'Kordana', farbe: '99' }, { linie: 'Unbekannt', farbe: '1' }] }, bekannt);
  assert.deepEqual(offen.skus, []);
  assert.deepEqual(offen.offen, ['LVTDESF7_702H', 'Kordana Farbe 99', 'Unbekannt Farbe 1']);
  // Zwei gleich lange Staemme: mehrdeutig.
  const zwei = new Set(['M-TEPKORDA4_032', 'M-TEPKORDA04_032']);
  assert.deepEqual(zuordnen({ linieFarbe: [{ linie: 'Kordana', farbe: '32' }] }, zwei).skus, []);
});

test('Offene Musterbestellungen je SKU: ohne Stornos, Tests und Ware', () => {
  const m = offeneMusterJeSku(MODELL);
  assert.deepEqual(m.get('M-TEPFEELIN4_033').map(o => o.orderName), ['#1251', '#1192']);
  assert.equal(m.get('M-TEPFEELIN4_033')[0].titel, 'Sentira Teppichboden');
});

// --- Auswertung -------------------------------------------------------------

test('Auswertung: je SKU und Bestellung ein Ereignis "vom Lieferanten gemeldet", im Shop nichts geschrieben', () => {
  const nachrichten = [
    { id: 'a1', roh: mail({ text: `Guten Tag,\nleider gibt es folgende Artikel nicht mehr als Muster:\n1× Art.-Nr. TEPFEELIN4_033 · Farb-Nr. 33\n\n${ZITAT}` }) },
    { id: 'a2', roh: mail({ betreff: 'Muster nicht verfügbar.', text: 'leider sind folgende Muster nicht mehr verfügbar:\n- 1 × Kordana - Farbe 32' }) },
    { id: 'a3', roh: mail({ text: 'Muster ist notiert und geht raus.' }) },
    { id: 'a4', roh: mail({ betreff: 'Muster Designboden', text: 'leider gibt es zu folgendem Artikel kein Muster:\n1× Art.-Nr. LVTDESF7_702H' }) },
    { id: 'a5', roh: mail({ von: 'kontakt@teppich-paradies.net', text: 'Muster nicht lieferbar TEPRIGO4_030' }) },
    { id: 'alt', roh: mail({ text: 'Muster nicht lieferbar TEPRIGO4_030' }) },
  ];
  const { ergebnisse, ereignisse } = werteAus({ nachrichten, schonVerarbeitet: { alt: {} }, lexikon: LEXIKON, modell: MODELL, sperren: [], jetzt: JETZT });
  assert.deepEqual(ergebnisse.map(e => [e.id, e.absage]), [['a1', true], ['a2', true], ['a3', false], ['a4', true]]);
  assert.deepEqual(ereignisse.map(e => [e.sku, e.orderName]), [['M-TEPFEELIN4_033', '#1251'], ['M-TEPFEELIN4_033', '#1192'], ['M-TEPKORDA4_032', null]]);
  for (const e of ereignisse) {
    assert.equal(e.grund, GRUND.GESPERRT);
    assert.equal(e.von, VON);
    assert.equal(e.shopify.geschrieben, false);
    assert.equal(e.shopify.aenderungMoeglich, false);
    assert.equal(e.shopify.fehlerGrund, FEHLER_GRUND);
    assert.match(e.shopify.fehler, /Lieferant meldet „nicht verfügbar“ \(Mail vom 03\.12\.2026/);
  }
  // Ohne Bestellung kommen Name und Farbe aus dem Lexikon.
  assert.equal(ereignisse[2].produkt, 'Korda Teppichboden');
  // So steht es in Packstation und Musterlager: nicht im Shop, "Wieder verfuegbar" braucht keinen Shop.
  const s = stand(ereignisse).get('M-TEPFEELIN4_033');
  assert.equal(s.imShop, false);
  assert.equal(s.shopPruefen, false);
  assert.deepEqual(s.auftraege.map(a => a.orderName), ['#1251', '#1192']);
  const z = zusammenfassung(ergebnisse);
  assert.match(z.text, /3 Muster-Absage\(n\) · 2 Farbe\(n\)/);
  assert.match(z.text, /betrifft #1251, #1192/);
  assert.deepEqual(z.vonHand, ['„Muster Designboden“: LVTDESF7_702H']);
});

test('Auswertung: bestehende Sperre und zweite Mail zur selben Farbe tragen nichts doppelt ein', () => {
  const vorher = werteAus({ nachrichten: [{ id: 'x', roh: mail({ text: 'Muster nicht lieferbar:\n1× Art.-Nr. TEPFEELIN4_033' }) }], lexikon: LEXIKON, modell: MODELL, jetzt: JETZT }).ereignisse;
  const nochmal = [
    { id: 'y', roh: mail({ text: 'Muster nicht lieferbar:\n1× Art.-Nr. TEPFEELIN4_033' }) },
    { id: 'z', roh: mail({ text: 'Muster nicht lieferbar:\n1× Art.-Nr. TEPFEELIN4_033' }) },
  ];
  assert.deepEqual(werteAus({ nachrichten: nochmal, lexikon: LEXIKON, modell: MODELL, sperren: vorher, jetzt: JETZT }).ereignisse, []);
  assert.equal(werteAus({ nachrichten: nochmal, lexikon: LEXIKON, modell: MODELL, sperren: [], jetzt: JETZT }).ereignisse.length, 2);
});

test('Auswertung: im Shop schon gesperrte Farbe (von Hand, ohne Bestellung) bleibt ganz aussen vor', () => {
  const vonHand = [{ sku: 'M-TEPFEELIN4_033', grund: GRUND.GESPERRT, am: '2026-12-03T13:11:20Z', von: 'Inhaber', orderId: null, shopify: { geschrieben: true, varianten: [{ variantId: 'v1', vorher: { tracked: false } }] } }];
  const r = werteAus({ nachrichten: [{ id: 'm', roh: mail({ text: 'Muster nicht lieferbar:\n1× Art.-Nr. TEPFEELIN4_033\n1× Art.-Nr. TEPRIGO4_030' }) }], lexikon: LEXIKON, modell: MODELL, sperren: vonHand, jetzt: JETZT });
  assert.deepEqual(r.ereignisse.map(e => e.sku), ['M-TEPRIGO4_030']);
  assert.deepEqual(r.ergebnisse[0].skus, ['M-TEPFEELIN4_033', 'M-TEPRIGO4_030']);
});

// --- Suche und Label --------------------------------------------------------

test('Suche: nur Lieferanten-Domains, nur ASCII, eigene Mails ausgeschlossen', () => {
  const domains = Array.from({ length: 23 }, (_, i) => `d${i}.example`);
  const s = suchenAbsagen({ domains, tage: 7 });
  assert.equal(s.length, 2);
  assert.match(s[0], /^from:\(d0\.example OR .* OR d19\.example\) Muster newer_than:7d -in:sent -from:teppich-paradies\.net$/);
  assert.doesNotThrow(() => s.forEach(q => imapText(q)));
  assert.deepEqual(suchenAbsagen({ domains: [] }), []);
});

test('Label: modifiziertes UTF-7 wie Gmail-Ordnernamen', () => {
  assert.equal(utf7Imap(LABEL), '05 Muster/Nicht verf&APw-gbar');
  assert.equal(utf7Imap('A&B'), 'A&-B');
  assert.equal(utf7Imap('Größe'), 'Gr&APYA3w-e');
  assert.doesNotThrow(() => imapText(utf7Imap(LABEL)));
});

/** Kleinster IMAP-Server fuer labelSetzen: SELECT, Suche nach X-GM-MSGID, STORE. */
function labelServer({ treffer = {}, storeOk = true } = {}) {
  const befehle = [];
  const verbinden = () => {
    const sock = new EventEmitter();
    const senden = text => setImmediate(() => sock.emit('data', Buffer.from(text)));
    sock.write = zeile => {
      const [marke, ...rest] = zeile.trim().split(' ');
      const cmd = rest.join(' ');
      befehle.push(cmd);
      if (cmd.startsWith('LOGIN')) senden(`${marke} OK\r\n`);
      else if (cmd.startsWith('LIST')) senden(`* LIST (\\All \\HasNoChildren) "/" "[Gmail]/All Mail"\r\n${marke} OK\r\n`);
      else if (cmd.startsWith('SELECT')) senden(`* 120 EXISTS\r\n${marke} OK [READ-WRITE]\r\n`);
      else if (cmd.startsWith('UID SEARCH X-GM-MSGID')) { const u = treffer[cmd.split(' ').at(-1)]; senden(`* SEARCH${u ? ` ${u}` : ''}\r\n${marke} OK\r\n`); }
      else if (cmd.startsWith('UID STORE')) senden(storeOk ? `${marke} OK\r\n` : `${marke} NO kein Label\r\n`);
      else if (cmd.startsWith('LOGOUT')) senden(`* BYE\r\n${marke} OK\r\n`);
      else senden(`${marke} BAD unbekannt\r\n`);
      return true;
    };
    sock.destroy = () => {};
    sock.end = () => {};
    senden('* OK Gimap ready\r\n');
    return sock;
  };
  return { befehle, verbinden };
}

test('Label setzen: nur +X-GM-LABELS an die gefundene Nachricht, sonst nichts Schreibendes', async () => {
  const s = labelServer({ treffer: { [String(0x1a2357a5df58a062n)]: 42 } });
  const r = await labelSetzen({ benutzer: 'a', passwort: 'test-passwort' }, ['1a2357a5df58a062', 'ff', 'kein-hex'], LABEL, { verbinden: s.verbinden });
  assert.deepEqual(r, { gesetzt: ['1a2357a5df58a062'], fehlt: ['ff'] });
  assert.ok(s.befehle.includes('SELECT "[Gmail]/All Mail"'));
  assert.ok(s.befehle.includes('UID STORE 42 +X-GM-LABELS ("05 Muster/Nicht verf&APw-gbar")'));
  assert.ok(!s.befehle.some(b => /-X-GM-LABELS|FLAGS|COPY|MOVE|EXPUNGE|APPEND/.test(b)), 'nichts anderes Schreibendes');
  assert.equal(s.befehle.at(-1), 'LOGOUT');
  const nein = labelServer({ treffer: { 255: 7 }, storeOk: false });
  await assert.rejects(labelSetzen({ benutzer: 'a', passwort: 'p' }, ['ff'], LABEL, { verbinden: nein.verbinden }), /STORE/);
  assert.deepEqual(await labelSetzen({ benutzer: 'a', passwort: 'p' }, [], LABEL, { verbinden: () => assert.fail('ohne IDs keine Verbindung') }), { gesetzt: [], fehlt: [] });
});

/** Shopify-Attrappe: Rechte da, zwei Mustervarianten ohne Bestandsverfolgung, Sperre klappt mit Gegenprobe. */
const VARIANTEN = sku => [1, 2].map(n => ({ variantId: `gid://shopify/ProductVariant/${sku}-${n}`, productId: `gid://shopify/Product/${n}`, handle: `muster-${n}`, tracked: false, policy: 'DENY', menge: 0, verfuegbar: true, levelDa: true }));
const SHOP_OK = {
  shopify: async () => ({ proxy: { attrappe: true }, art: 'app' }),
  pruefeRechte: async () => ({ fehlend: [] }),
  leseVarianten: async (_p, sku) => VARIANTEN(sku),
  sperreImShop: async (_p, { sku }) => ({ status: 'gesperrt', variantId: null, productId: null, vorher: null, nachher: null, verfuegbar: false,
    varianten: VARIANTEN(sku).map(v => ({ variantId: v.variantId, productId: v.productId, vorher: { tracked: false, policy: 'DENY', menge: 0 }, nachher: { tracked: true, policy: 'DENY', menge: 0 }, verfuegbar: false, aenderungMoeglich: true })) }),
};

const gemeldet = () => werteAus({
  nachrichten: [{ id: 'a1', roh: mail({ text: 'Muster nicht lieferbar:\n1× Art.-Nr. TEPFEELIN4_033\n1× Art.-Nr. TEPRIGO4_030' }) }],
  lexikon: LEXIKON, modell: MODELL, jetzt: JETZT,
}).ereignisse;

/** imShopSperren mit Attrappen; `ablage` sammelt, was angehaengt wurde. */
async function sperrLauf(ereignisse, o = {}) {
  const ablage = [];
  const vormerkungen = {};
  const r = await imShopSperren(ereignisse, { shopify: SHOP_OK.shopify, rechte: SHOP_OK.pruefeRechte, lesen: SHOP_OK.leseVarianten, sperren: SHOP_OK.sperreImShop,
    anhaengen: evs => { ablage.push(...evs); }, vormerken: (sku, e) => { vormerkungen[sku] = e; }, erledigt: sku => { delete vormerkungen[sku]; }, jetzt: JETZT, ...o });
  return { ...r, ablage, vormerkungen };
}

test('Shop-Sperre: je SKU einmal sperren, Vorstand zuerst abgelegt, Packstation sieht "im Shop gesperrt"', async () => {
  const aufrufe = [];
  const r = await sperrLauf(gemeldet(), { sperren: async (p, a) => { aufrufe.push(a.sku); return SHOP_OK.sperreImShop(p, a); } });
  assert.deepEqual(aufrufe, ['M-TEPFEELIN4_033', 'M-TEPRIGO4_030']);
  assert.deepEqual(r.ablage.map(e => [e.sku, e.orderName, e.shopify.geschrieben, e.shopify.bereits ? 'bereits' : 'ok']), [
    ['M-TEPFEELIN4_033', '#1251', true, 'ok'], ['M-TEPFEELIN4_033', '#1192', true, 'bereits'], ['M-TEPRIGO4_030', '#1251', true, 'ok']]);
  assert.deepEqual(r.vormerkungen, {}, 'nach dem Ergebnis keine Vormerkung mehr');
  const s = stand(r.ablage).get('M-TEPFEELIN4_033');
  assert.equal(s.imShop, true);
  assert.equal(s.fehler, null);
  // Rueckweg fuer "Wieder verfuegbar": beide Varianten mit ihrem Vorstand.
  assert.deepEqual(s.varianten.map(v => [v.betroffen, v.vorher?.tracked]), [[true, false], [true, false]]);
  assert.deepEqual(s.auftraege.map(a => a.orderName), ['#1251', '#1192']);
  assert.match(r.text, /^im Shop gesperrt: M-TEPFEELIN4_033, M-TEPRIGO4_030$/);
});

test('Shop-Sperre: Abbruch nach der Sperre verliert den Vorstand nicht, der naechste Lauf traegt ihn ein (Codex 03.12.)', async () => {
  const ablage = { mails: {} };
  // Die Sperre laeuft, dann bricht der Lauf ab, bevor das Ergebnis in der Ablage steht.
  await assert.rejects(imShopSperren(gemeldet().filter(e => e.sku === 'M-TEPRIGO4_030'), { shopify: SHOP_OK.shopify, rechte: SHOP_OK.pruefeRechte, lesen: SHOP_OK.leseVarianten, sperren: SHOP_OK.sperreImShop,
    anhaengen: () => { throw new Error('Abbruch'); }, vormerken: (sku, e) => { ablage.laufend = { ...ablage.laufend, [sku]: e }; }, erledigt: () => assert.fail('nie erreicht'), jetzt: JETZT }), /Abbruch/);
  assert.deepEqual(Object.keys(ablage.laufend), ['M-TEPRIGO4_030']);
  const eingetragen = [];
  assert.equal(abgebrocheneNachholen(ablage, evs => eingetragen.push(...evs), JETZT), true);
  assert.deepEqual(ablage.laufend, {});
  const s = stand(eingetragen).get('M-TEPRIGO4_030');
  assert.equal(s.imShop, false);
  assert.equal(s.shopPruefen, true, '"Wieder verfuegbar" prueft den Shop und stellt den Vorstand her');
  assert.deepEqual(s.varianten.map(v => [v.betroffen, v.vorher]), [[true, { tracked: false, policy: 'DENY', menge: 0 }], [true, { tracked: false, policy: 'DENY', menge: 0 }]]);
  assert.match(s.fehler, /Sperre im Shop begonnen, der Lauf brach ab/);
  assert.equal(abgebrocheneNachholen({ mails: {} }, () => assert.fail('nichts')), false);
  // Abbruch erst nach abgelegtem Ergebnis (Codex Runde 3): Vormerkung verfaellt, nichts wird eingetragen.
  const spaet = { mails: {}, laufend: { 'M-TEPRIGO4_030': { am: '2026-12-03T10:00:00.000Z', varianten: [{ variantId: 'v1', vorher: { tracked: true, policy: 'DENY', menge: 2 } }], ereignisse: gemeldet() } } };
  const ergebnis = [{ sku: 'M-TEPRIGO4_030', von: VON, am: '2026-12-03T10:00:00.001Z', grund: GRUND.GESPERRT, shopify: { geschrieben: false, aenderungMoeglich: false } }];
  assert.equal(abgebrocheneNachholen(spaet, () => assert.fail('nichts eintragen'), JETZT, ergebnis), true);
  assert.deepEqual(spaet.laufend, {});
});

test('Shop-Sperre: scheitert sicher ohne Aenderung - nichts bleibt als "angefasst" stehen (Codex 03.12.)', async () => {
  const r = await sperrLauf(gemeldet().filter(e => e.sku === 'M-TEPRIGO4_030'), {
    sperren: async () => { throw new MustersperreFehler(409, 'kein Bestand am Standort', { grund: 'kein-standort', aenderungMoeglich: false }); } });
  const s = stand(r.ablage).get('M-TEPRIGO4_030');
  assert.equal(s.shopPruefen, false);
  assert.ok(s.varianten.every(v => !v.betroffen));
  assert.deepEqual(r.vormerkungen, {});
});

test('Shop-Sperre: ohne Recht oder Zugang nichts gelesen, nichts geschrieben - Farbe steht unter "Im Shop sperren"', async () => {
  const nie = async () => assert.fail('ohne Recht keine Sperre');
  const ohneRecht = await sperrLauf(gemeldet(), { rechte: async () => ({ fehlend: ['write_inventory'] }), sperren: nie, lesen: nie });
  const s = stand(ohneRecht.ablage).get('M-TEPRIGO4_030');
  assert.equal(s.imShop, false);
  assert.equal(s.shopPruefen, false);
  assert.equal(s.fehlerGrund, 'recht-fehlt');
  assert.match(s.fehler, /^Lieferant meldet .*write_inventory/);
  assert.match(ohneRecht.text, /^im Shop noch zu sperren: M-TEPFEELIN4_033/);
  const sammeln = await sperrLauf(gemeldet(), { shopify: async () => ({ proxy: {}, art: 'sammeln' }), rechte: nie, sperren: nie, lesen: nie });
  assert.ok(sammeln.ablage.every(e => e.shopify.fehlerGrund === 'kein-zugang' && !e.shopify.geschrieben));
  const kaputt = await sperrLauf(gemeldet(), { shopify: async () => { throw new Error('Netz weg'); }, rechte: nie, sperren: nie, lesen: nie });
  assert.ok(kaputt.ablage.every(e => e.shopify.fehlerGrund === 'nicht-erreichbar'));
  // Varianten nicht lesbar (mehrdeutig): nichts gesperrt, nichts als angefasst markiert.
  const mehrdeutig = await sperrLauf(gemeldet(), { lesen: async () => { throw new MustersperreFehler(409, 'mehrfach', { grund: 'mehrdeutig' }); }, sperren: nie });
  const m = stand(mehrdeutig.ablage).get('M-TEPRIGO4_030');
  assert.equal(m.fehlerGrund, 'mehrdeutig');
  assert.equal(m.shopPruefen, false);
});

test('Shop-Sperre: Gegenprobe scheitert bei einer Farbe - die andere ist trotzdem gesperrt', async () => {
  const sperren = async (p, a) => {
    if (a.sku === 'M-TEPRIGO4_030') throw new MustersperreFehler(502, 'Gegenprobe: Shopify zeigt das Muster weiter als bestellbar', { grund: 'gegenprobe', aenderungMoeglich: true });
    return SHOP_OK.sperreImShop(p, a);
  };
  const r = await sperrLauf(gemeldet(), { sperren });
  const st = stand(r.ablage);
  assert.equal(st.get('M-TEPFEELIN4_033').imShop, true);
  assert.equal(st.get('M-TEPRIGO4_030').imShop, false);
  assert.equal(st.get('M-TEPRIGO4_030').shopPruefen, true, 'womoeglich angefasst: Freigabe prueft den Shop');
  assert.equal(st.get('M-TEPRIGO4_030').fehlerGrund, 'gegenprobe');
  assert.deepEqual(await imShopSperren([], { shopify: async () => assert.fail('nichts zu tun') }), { text: '', offen: 0 });
});

// --- Codex-Review 03.12.: eng lesen -------------------------------------------

test('Gemischte Antwort, Zusage, nur Betreff: nichts sperren, von Hand', () => {
  const fall = (betreff, text) => werteAus({ nachrichten: [{ id: 'g', roh: mail({ betreff, text }) }], lexikon: LEXIKON, modell: MODELL, jetzt: JETZT });
  const gemischt = fall('AW: Musterbestellung', 'TEPRIGO4_030 ist leider als Muster nicht lieferbar; TEPFEELIN4_033 schicken wir heute.');
  assert.deepEqual(gemischt.ereignisse, []);
  assert.equal(gemischt.ergebnisse[0].grund, 'Mail enthält auch eine Zusage');
  assert.deepEqual(gemischt.ergebnisse[0].offen, ['TEPRIGO4_030', 'TEPFEELIN4_033']);
  const ausserhalb = fall('AW: Musterbestellung', 'Guten Tag,\nfolgende Muster sind leider nicht lieferbar:\n1× Art.-Nr. TEPRIGO4_030\n\nDas Muster TEPFEELIN4_033 kommt mit der nächsten Tour.');
  assert.deepEqual(ausserhalb.ereignisse, []);
  assert.equal(ausserhalb.ergebnisse[0].grund, 'Mail enthält auch eine Zusage');
  const nebenbei = fall('AW: Musterbestellung', 'Guten Tag,\nfolgende Muster sind leider nicht lieferbar:\n1× Art.-Nr. TEPRIGO4_030\n\nZu TEPFEELIN4_033 melden wir uns noch.');
  assert.equal(nebenbei.ergebnisse[0].grund, 'Mail nennt auch Artikel außerhalb der Absage');
  const wieder = fall('AW: Muster nicht verfügbar', 'Gute Nachricht: TEPRIGO4_030 ist wieder verfügbar.');
  assert.deepEqual(wieder.ereignisse, []);
  assert.equal(wieder.ergebnisse[0].absage, true, 'Label und Mitteilung ja');
  assert.equal(wieder.ergebnisse[0].grund, 'nur der Betreff sagt ab');
  assert.match(zusammenfassung(wieder.ergebnisse).text, /von Hand: „AW: Muster nicht verfügbar“ \(nur der Betreff sagt ab\): TEPRIGO4_030/);
  const lieferbar = fall('AW: Musterbestellung', 'TEPRIGO4_030 ist als Muster nicht lieferbar; TEPFEELIN4_033 ist lieferbar.');
  assert.deepEqual(lieferbar.ereignisse, []);
  const einSatz = fall('AW: Musterbestellung', 'Muster TEPRIGO4_030 nicht lieferbar, TEPFEELIN4_033 kommt.');
  assert.deepEqual(einSatz.ereignisse, []);
  // Freie Form (Codex Runde 4): Bedingung, Frage, Artikel im Satz - Absage ja (Label, Mitteilung), Sperre nein.
  for (const text of ['Falls das Muster TEPRIGO4_030 nicht lieferbar ist, melden wir uns.', 'Ist das Muster TEPRIGO4_030 nicht mehr lieferbar?',
    'Das Muster Art.-Nr. TEPRIGO4_030 ist nicht mehr lieferbar.', 'Falls folgende Muster nicht lieferbar sind:\n1× Art.-Nr. TEPRIGO4_030', 'Leider sind folgende Muster nicht lieferbar:',
    // Bedingter Satz ueber zwei Zeilen (Restbefund w-561)
    'Falls es\nfolgende Muster nicht lieferbar sind:\n1× Art.-Nr. TEPRIGO4_030', 'Sollte\n\ndas Muster nicht mehr lieferbar sein:\n1× Art.-Nr. TEPRIGO4_030']) {
    const r = fall('AW: Musterbestellung', text);
    assert.deepEqual(r.ereignisse, [], text);
    assert.equal(r.ergebnisse[0].absage, true, text);
  }
  assert.match(fall('Muster', 'Falls das Muster TEPRIGO4_030 nicht lieferbar ist, melden wir uns.').ergebnisse[0].grund, /festen Form/);
  // Liste mit weiterem Text (Codex Runde 3): nicht sicher.
  const liste = fall('AW: Musterbestellung', 'TEPRIGO4_030 ist als Muster nicht lieferbar.\n- TEPFEELIN4_033 kommt morgen.');
  assert.deepEqual(liste.ereignisse, []);
  const liste2 = fall('AW: Musterbestellung', 'Folgende Muster sind leider nicht lieferbar:\n- TEPRIGO4_030\n- TEPFEELIN4_033 haben wir noch, folgt separat');
  assert.deepEqual(liste2.ereignisse, []);
  assert.equal(liste2.ergebnisse[0].grund, 'Listenzeile mit weiterem Text');
  // Leerzeilen zwischen Absage und Liste wie in echten Mails: sicher.
  const sauber = fall('AW: Musterbestellung', 'Guten Tag,\n\nleider sind folgende Muster nicht mehr verfügbar:\n\n- 1 × TEPRIGO4_030\n\nDies zur Info.\n\nMit freundlichen Grüßen');
  assert.deepEqual(sauber.ereignisse.map(e => e.sku), ['M-TEPRIGO4_030']);
});

test('HTML-Mail ohne Textteil: das Zitat unserer Bestellung zaehlt nie (Codex 03.12.)', () => {
  const html = '<html><body><div>Guten Tag,</div><div>leider ist folgendes Muster nicht mehr vorr&auml;tig:</div><div>1&times; Art.-Nr. TEPRIGO4_030</div><div>Dies zur Info.</div>'
    + '<div id="divRplyFwdMsg"><b>Von:</b> Teppich Paradies<br><b>Betreff:</b> Musterbestellung</div><div>1× Art.-Nr. TEPFEELIN4_033<br>1× Art.-Nr. TEPKORDA4_038</div></body></html>';
  const roh = Buffer.from(['From: Innendienst <innendienst@lieferant-a.example>', 'Subject: AW: Musterbestellung', 'Date: Wed, 03 Dec 2026 09:12:00 +0100',
    'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', html].join('\r\n'));
  const r = werteAus({ nachrichten: [{ id: 'h', roh }], lexikon: LEXIKON, modell: MODELL, jetzt: JETZT });
  assert.deepEqual(r.ergebnisse[0].skus, ['M-TEPRIGO4_030']);
  assert.match(htmlZuText(html), /^Guten Tag,\nleider ist folgendes Muster nicht mehr vorrätig:\n1× Art\.-Nr\. TEPRIGO4_030\nDies zur Info\.$/);
  // Gmail-Zitat und blockquote ebenso.
  assert.doesNotMatch(htmlZuText('<div>oben</div><div class="gmail_quote">Am … schrieb:<blockquote>TEPFEELIN4_033</blockquote></div>'), /TEPFEELIN4/);
});

test('Linie zuerst eindeutig, dann die Farbe: fehlt sie, bleibt es offen (Codex 03.12.)', () => {
  const bekannt = new Set(['M-TEPKORDA4_032', 'M-TEPKORDANE4_033']);
  const r = zuordnen({ linieFarbe: [{ linie: 'Kordanello', farbe: '32' }] }, bekannt);
  assert.deepEqual(r.skus, []);
  assert.deepEqual(r.offen, ['Kordanello Farbe 32']);
});

// --- Lauf -------------------------------------------------------------------

function privatDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muster-absagen-'));
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify(LEXIKON));
  return dir;
}

test('Lauf: Sperre eintragen, Label setzen, Mail merken - zweiter Lauf tut nichts', async () => {
  const privat = privatDir();
  const label = [];
  const deps = {
    zugangLesen: () => ({ zugang: { benutzer: 'x', passwort: 'y' } }),
    domains: () => ['lieferant-a.example'],
    holen: async (_z, suchen) => { assert.match(suchen[0], /^from:\(lieferant-a\.example\) Muster/); return { nachrichten: [{ id: 'a1', roh: mail({ text: 'leider sind folgende Muster nicht lieferbar:\n1× Art.-Nr. TEPRIGO4_030' }) }, { id: 'b1', roh: mail({ text: 'Muster geht raus.' }) }] }; },
    label: async (_z, ids, name) => { label.push([ids, name]); return { gesetzt: ids, fehlt: [] }; },
    ...SHOP_OK,
  };
  const r = await musterAbsagenLauf({ privat, jetzt: JETZT, env: { TP_MUSTER_ABSAGEN_SPERREN: 'an' }, deps });
  assert.equal(r.ok, true);
  assert.equal(r.neu, 1);
  assert.match(r.meldung, /1 Muster-Absage\(n\) · 1 Farbe\(n\) als nicht lieferbar erkannt \(M-TEPRIGO4_030\) · im Shop gesperrt: M-TEPRIGO4_030/);
  assert.deepEqual(label, [[['a1'], LABEL]]);
  const sperren = leseSperren(mustersperrePfad(privat));
  assert.deepEqual(sperren.map(e => [e.sku, e.shopify.geschrieben]), [['M-TEPRIGO4_030', true]]);
  assert.deepEqual(leseAbsagen(absagenPfad(privat)).laufend, {}, 'keine Vormerkung uebrig');
  assert.equal(stand(sperren).get('M-TEPRIGO4_030').imShop, true);
  assert.deepEqual(Object.keys(leseAbsagen(absagenPfad(privat)).mails).sort(), ['a1', 'b1']);
  const zweiter = await musterAbsagenLauf({ privat, jetzt: JETZT, env: { TP_MUSTER_ABSAGEN_SPERREN: 'an' }, deps });
  assert.equal(zweiter.neu, 0);
  assert.match(zweiter.meldung, /keine neue Muster-Mail/);
  assert.equal(label.length, 1);
  assert.equal(leseSperren(mustersperrePfad(privat)).length, 1);
});

test('Lauf: Label klappt nicht - Sperre steht trotzdem, Lauf meldet Fehler', async () => {
  const privat = privatDir();
  const r = await musterAbsagenLauf({ privat, jetzt: JETZT, env: { TP_MUSTER_ABSAGEN_SPERREN: 'an' }, deps: {
    zugangLesen: () => ({ zugang: {} }), domains: () => ['lieferant-a.example'],
    holen: async () => ({ nachrichten: [{ id: 'a1', roh: mail({ text: 'Muster nicht verfügbar:\n1× Art.-Nr. TEPRIGO4_030' }) }] }),
    label: async () => { throw new Error('IMAP STORE: NO'); }, ...SHOP_OK,
  } });
  assert.equal(r.ok, false);
  assert.match(r.meldung, /Label „05 Muster\/Nicht verfügbar“ nicht gesetzt/);
  assert.equal(stand(leseSperren(mustersperrePfad(privat))).get('M-TEPRIGO4_030').imShop, true);
});

test('Lauf: trocken schreibt nichts; abgeschaltet und ohne Zugang wird nichts geholt', async () => {
  const privat = privatDir();
  const holen = async () => ({ nachrichten: [{ id: 'a1', roh: mail({ text: 'Muster nicht lieferbar:\n1× Art.-Nr. TEPRIGO4_030' }) }] });
  const label = async () => assert.fail('trocken setzt kein Label');
  const t = await musterAbsagenLauf({ privat, trocken: true, jetzt: JETZT, env: {}, deps: { zugangLesen: () => ({ zugang: {} }), domains: () => ['lieferant-a.example'], holen, label, shopify: async () => assert.fail('trocken fragt Shopify nicht') } });
  assert.match(t.meldung, /^TROCKEN · 1 Muster-Absage/);
  assert.equal(fs.existsSync(mustersperrePfad(privat)), false);
  assert.equal(fs.existsSync(absagenPfad(privat)), false);
  const nie = async () => assert.fail('nicht holen');
  assert.match((await musterAbsagenLauf({ privat, env: { TP_MUSTER_ABSAGEN: 'aus' }, deps: { holen: nie } })).meldung, /abgeschaltet/);
  assert.match((await musterAbsagenLauf({ privat, env: {}, deps: { zugangLesen: () => ({ hinweis: 'fehlt' }), holen: nie } })).meldung, /kein Postfach-Zugang/);
});

test('Lauf ohne Schalter: nichts im Shop, Farbe steht "gemeldet, im Shop noch zu sperren" (Benutzer 03.12.)', async () => {
  const privat = privatDir();
  const nie = async () => assert.fail('ohne Schalter kein Shopify');
  const r = await musterAbsagenLauf({ privat, jetzt: JETZT, env: {}, deps: {
    zugangLesen: () => ({ zugang: {} }), domains: () => ['lieferant-a.example'],
    holen: async () => ({ nachrichten: [{ id: 'a1', roh: mail({ text: 'leider sind folgende Muster nicht lieferbar:\n1× Art.-Nr. TEPRIGO4_030' }) }] }),
    label: async (_z, ids) => ({ gesetzt: ids, fehlt: [] }), shopify: nie, pruefeRechte: nie, leseVarianten: nie, sperreImShop: nie,
  } });
  assert.equal(r.ok, true);
  assert.match(r.meldung, /im Shop noch zu sperren \(per Klick\): M-TEPRIGO4_030/);
  const s = stand(leseSperren(mustersperrePfad(privat))).get('M-TEPRIGO4_030');
  assert.equal(s.imShop, false);
  assert.equal(s.shopPruefen, false);
  assert.equal(s.fehlerGrund, FEHLER_GRUND);
});
