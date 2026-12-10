import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auszugAbholen, pruefeAuszug, leseOffset, BANK_EXPORT, MAX_BYTES, abholerHerzschlagPfad, LANG_WARTEN_SEK } from '../lib/auszug-telegram.mjs';
import { sammelLauf } from '../scripts/zahlung-sammeldatei.mjs';

// Alle Daten erfunden.
function erfundeneIban(konto) {
  const bban = `00000000${String(konto).padStart(10, '0')}`;
  let rest = 0;
  for (const z of `${bban}131400`) rest = (rest * 10 + Number(z)) % 97;
  return `DE${String(98 - rest).padStart(2, '0')}${bban}`;
}
const EIGEN = erfundeneIban(1);
const FREMD = erfundeneIban(3);
const TOKEN = '123456:FAKE-token-nur-test';
const CHAT = '4711';

const csv = (inhaber = EIGEN, zeilen = [['03.12.2026', '-12,50'], ['04.12.2026', '100,00']]) => Buffer.from(`﻿Buchungstag;Wertstellung;Umsatzart;Buchungstext;Betrag;Währung;IBAN Kontoinhaber;Kategorie;Sender;Empfänger;Verwendungszweck\n${zeilen.map(([d, b]) => `${d};${d};Überweisung;Testbuchung;${b};EUR;${inhaber};;Firma Test;;Zweck ${d}`).join('\n')}\n`);

function privatOrdner() {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'auszug-tg-'));
  return privat;
}

/** Telegram-Fake: getUpdates liefert `updates` ab Offset, getFile/Download aus `dateien`. */
function fakeTelegram(updates, dateien) {
  const aufrufe = [];
  const json = (result, ok = true) => ({ ok: true, status: 200, json: async () => ({ ok, result }) });
  const holen = async (url, opt = {}) => {
    aufrufe.push(url.replace(TOKEN, '***'));
    if (url.endsWith('/getUpdates')) { const { offset } = JSON.parse(opt.body); return json(updates.filter(u => u.update_id >= offset)); }
    if (url.endsWith('/getFile')) { const { file_id: id } = JSON.parse(opt.body); return json({ file_id: id, file_path: `documents/${id}.csv`, file_size: dateien[id].length }); }
    const id = url.match(/documents\/(\w+)\.csv$/)?.[1];
    if (id) return { ok: true, status: 200, arrayBuffer: async () => dateien[id].buffer.slice(dateien[id].byteOffset, dateien[id].byteOffset + dateien[id].length) };
    throw new Error(`unerwartet: ${url}`);
  };
  const gesendet = [];
  const senden = async m => { gesendet.push(m); };
  return { holen, senden, aufrufe, gesendet, telegram: { ok: true, token: TOKEN, chatId: CHAT }, jetzt: () => new Date('2026-12-09T10:00:00Z') };
}

const dokument = (update_id, file_id, file_name, chat = CHAT) => ({ update_id, message: { message_id: update_id * 10, chat: { id: Number(chat) }, document: { file_id, file_name, file_size: 100 } } });

test('Auszug per Telegram: gueltige CSV wird abgelegt, Antwort nur mit Zahlen, Offset gemerkt', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([dokument(5, 'a', 'Umsaetze.csv')], { a: csv() });
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f });
  assert.equal(r.angenommen, 1);
  assert.equal(leseOffset(privat), 6);
  const ordner = path.join(privat, ...BANK_EXPORT);
  const dateien = fs.readdirSync(ordner);
  assert.equal(dateien.length, 1);
  assert.ok(dateien[0].startsWith(`${EIGEN}_`), 'IBAN-Praefix wie beim Downloads-Weg');
  assert.equal((fs.statSync(path.join(ordner, dateien[0])).mode & 0o777).toString(8), '600');
  assert.equal(f.gesendet.length, 1);
  assert.equal(f.gesendet[0].chatId, CHAT);
  assert.match(f.gesendet[0].text, /^Kontoauszug angenommen: 2 Buchungen vom 03\.12\.2026 bis 04\.12\.2026/);
  assert.ok(!f.gesendet[0].text.includes(EIGEN) && !/Firma/.test(f.gesendet[0].text), 'keine IBAN, keine Namen');
  assert.ok(f.aufrufe.every(u => !u.includes(TOKEN)));

  // Zweiter Lauf: nichts Neues, nichts doppelt.
  const r2 = await auszugAbholen({ privat, iban: EIGEN, ...f });
  assert.equal(r2.angenommen + r2.abgelehnt + r2.uebergangen, 0);
  assert.equal(f.gesendet.length, 1);
});

test('Auszug per Telegram: der Sammellauf nutzt den abgelegten Auszug', async () => {
  const privat = privatOrdner();
  fs.mkdirSync(path.join(privat, 'zahlungen'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'zahlungen', 'konfiguration.json'), JSON.stringify({ auftraggeber: { name: 'Test GmbH', iban: EIGEN, bic: 'COBADEFFXXX' }, lieferanten: {} }));
  const f = fakeTelegram([dokument(1, 'a', 'export.csv')], { a: csv() });
  await auszugAbholen({ privat, iban: EIGEN, ...f });
  const e = sammelLauf({ privat, jetzt: new Date('2026-12-04T11:00:00Z'), liste: false });
  assert.equal(e.bezahltAbgleich, true);
  assert.equal(e.auszugBis, '2026-12-04');
  assert.equal(e.auszugAktuell, true);
});

test('Auszug per Telegram: fremder Chat und Foto werden uebergangen; eigener Freitext wird als Frage eingereiht (Stufe P2)', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([
    dokument(1, 'a', 'Umsaetze.csv', '999'),
    { update_id: 2, message: { message_id: 20, chat: { id: Number(CHAT) }, text: 'hallo' } },
    // Fotos aus dem eigenen Chat nimmt seit 07.12.2026 sekretaer-dateien.mjs an (eigener Test); aus fremden Chats nie.
    { update_id: 3, message: { message_id: 30, chat: { id: 999 }, photo: [{ file_id: 'p' }] } },
    { update_id: 4, edited_message: {} },
  ], { a: csv() });
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f });
  assert.deepEqual([r.angenommen, r.abgelehnt, r.uebergangen], [0, 0, 3]);
  // Stufe P2 (07.12.2026): eigener, nicht zuordenbarer Text wird als Frage eingereiht und quittiert; fremde Chats nie.
  assert.equal(f.gesendet.length, 1);
  assert.equal(f.gesendet[0].chatId, CHAT);
  assert.equal(f.gesendet[0].text, 'Ich schaue nach …');
  assert.equal(r.fragen, 1);
  assert.ok(!f.aufrufe.some(u => /getFile|documents/.test(u)), 'fremde Datei nie geladen');
  assert.equal(fs.existsSync(path.join(privat, ...BANK_EXPORT)), false);
  assert.equal(leseOffset(privat), 5);
});

test('Auszug per Telegram: Ablehnungen mit Grund, ohne IBAN', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([
    // PDFs und Fotos gehen seit 07.12.2026 an den Sekretaer (sekretaer-dateien.mjs), nicht mehr in die Ablehnung.
    dokument(2, 'b', 'anderes-konto.csv'),
    dokument(3, 'c', 'kaputt.csv'),
  ], { b: csv(FREMD), c: Buffer.from('irgendwas;ohne;kopf\n1;2;3\n') });
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f });
  assert.equal(r.abgelehnt, 2);
  assert.deepEqual(f.gesendet.map(m => m.text.split(':')[1].split('.')[0].trim()), ['nicht das Geschäftskonto', 'nicht als Commerzbank-Export lesbar']);
  assert.ok(f.gesendet.every(m => !m.text.includes(FREMD) && !m.text.includes(EIGEN)));
  assert.equal(fs.existsSync(path.join(privat, ...BANK_EXPORT)), false);
});

test('Auszug pruefen: Groessengrenze, unlesbare Buchung, Dateiname ohne Inhaber-Spalte', () => {
  assert.equal(pruefeAuszug(Buffer.alloc(MAX_BYTES + 1, 65), { iban: EIGEN, dateiname: 'a.csv' }).ok, false);
  assert.match(pruefeAuszug(csv(EIGEN, [['03.12.2026', '-1,00'], ['xx', 'yy']]), { iban: EIGEN, dateiname: 'a.csv' }).grund, /nicht lesbar/);
  const ohneSpalte = Buffer.from('Buchungstag;Betrag;Verwendungszweck\n03.12.2026;-1,00;Test\n');
  assert.equal(pruefeAuszug(ohneSpalte, { iban: EIGEN, dateiname: 'a.csv' }).ok, false);
  assert.equal(pruefeAuszug(ohneSpalte, { iban: EIGEN, dateiname: `${EIGEN}_EUR_04-12-2026_1200.csv` }).ok, true);
});

test('Auszug per Telegram: nichts wird ueberschrieben, gleicher Inhalt gilt als schon da', async () => {
  const privat = privatOrdner();
  const ordner = path.join(privat, ...BANK_EXPORT);
  const name = `${EIGEN}_EUR_04-12-2026_1200.csv`;
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, name), 'alter Inhalt');
  const neu = csv(EIGEN, [['04.12.2026', '-5,00']]);
  const f = fakeTelegram([dokument(1, 'a', name), dokument(2, 'b', 'nochmal.csv')], { a: neu, b: neu });
  await auszugAbholen({ privat, iban: EIGEN, ...f });
  assert.equal(fs.readFileSync(path.join(ordner, name), 'utf8'), 'alter Inhalt');
  assert.equal(fs.readdirSync(ordner).length, 2);
  assert.match(f.gesendet[1].text, /war schon da/);
});

test('Auszug per Telegram: ohne Zugang kein Abruf; Netzfehler zeigt keinen Token und laesst den Offset stehen', async () => {
  const privat = privatOrdner();
  assert.equal((await auszugAbholen({ privat, iban: EIGEN, telegram: { ok: false, grund: 'fehlt' } })).schritt, 'kein-telegram');
  const holen = async (url) => { throw new Error(`fetch failed ${url}`); };
  await assert.rejects(auszugAbholen({ privat, iban: EIGEN, holen, telegram: { ok: true, token: TOKEN, chatId: CHAT } }), e => !e.message.includes(TOKEN));
  assert.equal(leseOffset(privat), 0);
});

// ---------------------------------------------------------------- Versand- und Bestellbefehle (Sekretaer 2.0)

const textNachricht = (update_id, text) => ({ update_id, message: { message_id: update_id * 10, chat: { id: Number(CHAT) }, text } });

/** Bestell-Assistent-Attrappe: merkt Aufrufe, liefert Rueckmeldungen aus einer Liste. */
function fakeBestell({ nummern = [3], meldungen = [] } = {}) {
  const gemerkt = [], vorschauen = [];
  return {
    gemerkt, vorschauen, meldungen,
    leseVorschlagsDatei: () => ({ vorschlaege: nummern.map(nr => ({ nr })) }),
    erkenneBefehl: (text, { bekannt }) => {
      const m = /\bB(\d+)\s+(\w+)/i.exec(text);
      if (!m) return { erkannt: false, befehle: [], unklar: [] };
      const nr = Number(m[1]);
      if (!bekannt.includes(nr)) return { erkannt: true, befehle: [], unklar: [{ nr, kennung: `B${nr}`, grund: `Die Nummer B${nr} kenne ich nicht.` }] };
      if (m[2].toLowerCase() === 'mail') return { erkannt: true, befehle: [{ nr, kennung: `B${nr}`, aktion: 'mail', option: 2 }], unklar: [] };
      return { erkannt: true, befehle: [{ nr, kennung: `B${nr}`, aktion: m[2].toLowerCase() === 'ja' ? 'ja' : 'selbst' }], unklar: [] };
    },
    mailVorschau: (_privat, { nr, option }) => { vorschauen.push([nr, option]); return { ok: true, text: `B${nr}: Vorschau Option ${option}` }; },
    merkeEntscheidung: (_privat, b) => { gemerkt.push(b); return { ok: true, text: `${b.kennung}: verstanden (${b.aktion}).` }; },
    rueckmeldungen: (_privat, { nach } = {}) => meldungen.filter(e => !nach || e.am > nach),
  };
}

test('Telegram: „V3 GLS …“ wird als Versandbefehl abgelegt und quittiert, doppelt nicht noch einmal', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([textNachricht(1, 'V3 GLS 12345678901'), textNachricht(2, 'V3 GLS 12345678901')], {});
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f, bestell: null });
  assert.equal(r.versand, 2);
  assert.match(f.gesendet[0].text, /^V3: GLS 12345678901 angenommen/);
  assert.match(f.gesendet[1].text, /war schon angenommen/);
  const befehle = JSON.parse(fs.readFileSync(path.join(privat, 'sekretaer', 'versand-befehle.json'), 'utf8'));
  assert.equal(befehle.length, 1);
});

test('Telegram: „B3 ja“ geht an den Bestell-Assistenten, unbekannte Nummer bekommt Grund, sonst nichts bestellt', async () => {
  const privat = privatOrdner();
  const ba = fakeBestell();
  const f = fakeTelegram([textNachricht(1, 'B3 ja'), textNachricht(2, 'B9 ja'), textNachricht(3, 'Notiz: B3 Regal aufräumen')], {});
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f, bestell: ba });
  assert.equal(r.bestellung, 2);
  assert.deepEqual(ba.gemerkt.map(b => [b.nr, b.aktion]), [[3, 'ja']]);
  assert.match(f.gesendet[0].text, /B3: verstanden \(ja\)/);
  assert.match(f.gesendet[1].text, /B9 kenne ich nicht\. Nichts bestellt\./);
  assert.equal(r.notizbuch, 1, 'Notizen gehen vor');
});

test('Telegram: Ergebnisse des Bestell-Assistenten werden genau einmal nachgemeldet, alte beim ersten Lauf nicht', async () => {
  const privat = privatOrdner();
  const ba = fakeBestell({ meldungen: [{ am: '2026-12-06T08:00:00.000Z', art: 'bestellt', text: 'B1 · #1001: alt' }] });
  const leer = () => fakeTelegram([], {});
  let f = leer();
  await auszugAbholen({ privat, iban: EIGEN, ...f, bestell: ba });
  assert.equal(f.gesendet.length, 0, 'erster Lauf flutet nicht');
  ba.meldungen.push({ am: '2026-12-06T09:00:00.000Z', art: 'bestellt', text: 'B2 · #1002: bestellt bei Lieferant A' }, { am: '2026-12-06T09:01:00.000Z', art: 'unklar', text: 'B3 · #1003: Mailversand nicht sicher bestätigt' });
  f = leer();
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f, bestell: ba });
  assert.equal(r.bestellErgebnisse, 2);
  assert.equal(f.gesendet.length, 1);
  assert.match(f.gesendet[0].text, /^Bestellungen:\n✓ B2 · #1002: bestellt bei Lieferant A\n✗ B3/);
  f = leer();
  await auszugAbholen({ privat, iban: EIGEN, ...f, bestell: ba });
  assert.equal(f.gesendet.length, 0, 'nichts doppelt');
});

test('Telegram: „B3 mail“ zeigt die Vorschau und merkt nie eine Entscheidung', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([textNachricht(1, 'B3 mail')], {});
  const bestell = fakeBestell({ nummern: [3] });
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f, bestell });
  assert.equal(r.bestellung, 1);
  assert.deepEqual(bestell.vorschauen, [[3, 2]]);
  assert.deepEqual(bestell.gemerkt, [], 'Vorschau schreibt keine Entscheidung');
  assert.match(f.gesendet[0].text, /B3: Vorschau Option 2/);
});

test('Telegram: zwei lange Vorschauen werden an Absatzgrenzen geteilt, nichts geht verloren', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([textNachricht(1, 'B3 mail B4 mail')], {});
  const bestell = fakeBestell({ nummern: [3, 4] });
  const lang = nr => `B${nr} · Option 1 – so würde die Mail aussehen\n\n${Array.from({ length: 40 }, (_, i) => `Absatz ${i} zu B${nr} ${'x'.repeat(70)}`).join('\n\n')}\n\nZum Bestellen: „B${nr} ja“.`;
  bestell.mailVorschau = (_privat, { nr }) => ({ ok: true, text: lang(nr) });
  bestell.erkenneBefehl = () => ({ erkannt: true, befehle: [3, 4].map(nr => ({ nr, kennung: `B${nr}`, aktion: 'mail', option: 1 })), unklar: [] });
  await auszugAbholen({ privat, iban: EIGEN, ...f, bestell });
  assert.ok(f.gesendet.length >= 2, 'in mehrere Nachrichten geteilt');
  for (const g of f.gesendet) assert.ok(g.text.length <= 4000, `Teil zu lang: ${g.text.length}`);
  const alles = f.gesendet.map(g => g.text).join('\n');
  for (const nr of [3, 4]) {
    assert.match(alles, new RegExp(`Zum Bestellen: „B${nr} ja“\\.`), `Hinweis zu B${nr} fehlt`);
    assert.match(alles, new RegExp(`Absatz 39 zu B${nr} `), `Ende von B${nr} fehlt`);
  }
});

test('Dauerbetrieb: Long Polling mit Wartezeit, Lebenszeichen nach jedem Abruf, Nebentakte nur auf Wunsch', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([], {});
  const koerper = [];
  const holen = async (url, opt = {}) => { if (url.endsWith('/getUpdates')) koerper.push(JSON.parse(opt.body)); return f.holen(url, opt); };
  let lern = 0;
  let neu = 0;
  const takte = { lernTakt: async () => { lern += 1; return {}; }, neuTakt: async () => { neu += 1; return {}; } };
  const jetzt = () => new Date('2026-12-08T10:00:00Z');
  await auszugAbholen({ privat, iban: EIGEN, ...f, holen, jetzt, warten: LANG_WARTEN_SEK, nebentakte: false, bestell: null, ...takte });
  assert.equal(koerper[0].timeout, LANG_WARTEN_SEK, 'Telegram haelt die Anfrage offen');
  assert.equal(JSON.parse(fs.readFileSync(abholerHerzschlagPfad(privat), 'utf8')).zeit, '2026-12-08T10:00:00.000Z');
  assert.equal((fs.statSync(abholerHerzschlagPfad(privat)).mode & 0o777).toString(8), '600');
  assert.equal(lern + neu, 0, 'ohne Nebentakt keine Filter/Neuerungen');
  await auszugAbholen({ privat, iban: EIGEN, ...f, holen, jetzt, warten: LANG_WARTEN_SEK, nebentakte: true, bestell: null, ...takte });
  assert.equal(lern, 1);
  assert.equal(neu, 1);
  // Einzelaufruf wie bisher: kein Warten.
  await auszugAbholen({ privat, iban: EIGEN, ...f, holen, bestell: null, ...takte });
  assert.equal(koerper.at(-1).timeout, 0);
});

test('Dauerbetrieb: Bestell-Ergebnisse kommen auch ohne Nebentakt sofort', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([], {});
  let n = 0;
  const ba = { rueckmeldungen: () => { n += 1; return [{ am: '2026-12-08T10:00:00Z', art: 'bestellt', text: 'B3 bestellt' }]; } };
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'bestell-rueckmeldung-cursor.json'), JSON.stringify({ bis: '2026-12-08T09:00:00Z' }));
  const r = await auszugAbholen({ privat, iban: EIGEN, ...f, bestell: ba, warten: LANG_WARTEN_SEK, nebentakte: false });
  assert.equal(n, 1);
  assert.equal(r.bestellErgebnisse, 1);
  assert.match(f.gesendet[0].text, /B3 bestellt/);
});

test('Telegram-Fehler 409 (zweiter Abholer) traegt den Status fuer den Dauerbetrieb', async () => {
  const privat = privatOrdner();
  const holen = async () => ({ ok: false, status: 409, json: async () => ({ ok: false, description: 'Conflict: terminated by other getUpdates request' }) });
  await assert.rejects(auszugAbholen({ privat, iban: EIGEN, holen, telegram: { ok: true, token: TOKEN, chatId: CHAT }, bestell: null }), e => e.status === 409 && !String(e.message).includes(TOKEN));
});

test('Lebenszeichen nur nach erfolgreicher Verarbeitung: haengt eine Nachricht (getFile-Fehler), bleibt es aus (Codex-Review #2817)', async () => {
  const privat = privatOrdner();
  const updates = [{ update_id: 7, message: { message_id: 70, chat: { id: Number(CHAT) }, voice: { file_id: 'v', file_size: 10 } } }];
  const holen = async (url, opt = {}) => {
    if (url.endsWith('/getUpdates')) return { ok: true, status: 200, json: async () => ({ ok: true, result: updates }) };
    if (url.endsWith('/getFile')) return { ok: false, status: 500, json: async () => ({ ok: false, description: 'kaputt' }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, result: true }) };
  };
  await assert.rejects(auszugAbholen({ privat, iban: EIGEN, holen, senden: async () => {}, telegram: { ok: true, token: TOKEN, chatId: CHAT }, bestell: null, warten: LANG_WARTEN_SEK, nebentakte: false }));
  assert.equal(fs.existsSync(abholerHerzschlagPfad(privat)), false);
  assert.equal(leseOffset(privat), 0, 'Offset bleibt stehen, die Nachricht wird erneut versucht');
});
