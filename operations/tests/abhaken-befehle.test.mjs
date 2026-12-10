import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  AKTIONEN, abhakenEingangPfad, abhakenJournalPfad, abhakenQuittung, abhakenRueckmeldung, erkenneAbhaken, markiereGemeldet, merkeAbhaken,
  offeneRueckmeldungen, verarbeiteAbhaken,
} from '../lib/abhaken-befehle.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { frageEinreihen } from '../lib/sekretaer-fragen.mjs';
import { main as antwortMain } from '../scripts/sekretaer-antwort.mjs';
import { ERGEBNIS_SCHRITTE } from '../lib/auftragsverlauf.mjs';

const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'abhaken-'));
const JETZT = new Date('2026-12-08T10:00:00.000Z');
/** Eingang lesen wie der Dienst: eine Datei je Befehl. */
const eingangListe = (privat) => {
  let namen = [];
  try { namen = fs.readdirSync(abhakenEingangPfad(privat)); } catch { return []; }
  return namen.filter(n => n.endsWith('.json')).sort().map(n => JSON.parse(fs.readFileSync(path.join(abhakenEingangPfad(privat), n), 'utf8')));
};

test('Abhaken erkennen: feste Saetze mit Bestellnummer', () => {
  const f = t => erkenneAbhaken(t).map(b => `${b.nummer}:${b.aktion}`).join(' ');
  assert.equal(f('#1285 bestellt'), '1285:bestellt');
  assert.equal(f('1285 ist da'), '1285:geliefert');
  assert.equal(f('#1285: geliefert.'), '1285:geliefert');
  assert.equal(f('# 1285 angekommen'), '1285:geliefert');
  assert.equal(f('#1285 Ware ist da'), '1285:geliefert');
  assert.equal(f('#1285 Kunde informiert'), '1285:kunde_informiert');
  assert.equal(f('#1290 nachgefasst'), '1290:nachgefasst');
  assert.equal(f('#1285 abhaken'), '1285:haken');
  assert.equal(f('#1285 erledigt!'), '1285:haken');
  assert.equal(f('#1285 Haken weg'), '1285:haken_weg');
  assert.equal(f('#1285 wieder offen'), '1285:haken_weg');
  // mehrere in einer Nachricht
  assert.equal(f('#1285 ist da, #1286 bestellt'), '1285:geliefert 1286:bestellt');
  assert.equal(f('#1285 ist da und #1286 abhaken'), '1285:geliefert 1286:haken');
  assert.equal(f('#1285 bestellt\n#1286 bestellt; #1287 bestellt'), '1285:bestellt 1286:bestellt 1287:bestellt');
});

test('Abhaken erkennen: alles andere bleibt beim normalen Weg (Frage, Versand, freier Satz)', () => {
  for (const t of [
    '#1285?', 'Ist #1285 schon da?', '#1285', '1285', '#1285 GLS 12345678901', '#1285 abgeholt', '#1285 raus', '#1285 verschickt',
    'die Ware von Müller ist da', 'B3 ja', 'V3 GLS 123', '3 erledigt', 'Notiz 3 erledigt', '#1285 bestellt und noch etwas', '#1285 ist da, und dann Müller anrufen',
    '#12 bestellt', '#1290 kein Interesse', '#1290 Kunde hat bestellt', `#1285 bestellt ${'x'.repeat(300)}`, '',
  ]) assert.deepEqual(erkenneAbhaken(t), [], t);
});

test('Abhaken ablegen: gleiche Nachricht zweimal ergibt keinen zweiten Eintrag, Datei nur fuer den Inhaber', () => {
  const privat = privatOrdner();
  const b = erkenneAbhaken('#1285 ist da, #1286 bestellt');
  assert.equal(merkeAbhaken(privat, b, { herkunft: 'tg10', jetzt: JETZT }).neu, 2);
  assert.equal(merkeAbhaken(privat, b, { herkunft: 'tg10', jetzt: JETZT }).neu, 0);
  assert.deepEqual(eingangListe(privat).map(e => [e.id, e.nummer, e.aktion, e.von]), [['a-tg10-0', '1285', 'geliefert', 'telegram'], ['a-tg10-1', '1286', 'bestellt', 'telegram']]);
  assert.equal(fs.statSync(path.join(abhakenEingangPfad(privat), 'a-tg10-0.json')).mode & 0o777, 0o600);
  assert.equal(fs.statSync(abhakenEingangPfad(privat)).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(abhakenEingangPfad(privat)).filter(n => n.endsWith('.tmp')), []);
  assert.throws(() => merkeAbhaken(privat, [{ nummer: '1285', aktion: 'raus' }], { herkunft: 'tg11' }), /Kein gültiger/);
  assert.throws(() => merkeAbhaken(privat, [{ nummer: '1285', aktion: 'constructor' }], { herkunft: 'tg11' }), /Kein gültiger/);
  assert.throws(() => merkeAbhaken(privat, b, {}), /Herkunft/);
  assert.throws(() => merkeAbhaken(privat, b, { herkunft: '../x' }), /Herkunft/);
  assert.match(abhakenQuittung(b), /^#1285 angekommen, #1286 bestellt: angenommen/);
});

test('Abhaken ablegen: Abholer und KI-Skript gleichzeitig - kein Befehl geht verloren (Codex-Review #2830)', async () => {
  const privat = privatOrdner();
  const modul = fileURLToPath(new URL('../lib/abhaken-befehle.mjs', import.meta.url));
  const schreiber = herkunft => new Promise((fertig, fehler) => {
    const code = `import { merkeAbhaken } from ${JSON.stringify(modul)};
      for (let i = 0; i < 40; i += 1) merkeAbhaken(process.argv[1], [{ nummer: String(1000 + i), aktion: 'geliefert' }], { herkunft: '${herkunft}' + i });`;
    const k = spawn(process.execPath, ['--input-type=module', '-e', code, privat], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    k.stderr.on('data', d => { err += d; });
    k.on('exit', c => (c === 0 ? fertig() : fehler(new Error(err))));
  });
  await Promise.all([schreiber('tg'), schreiber('ki'), schreiber('tgb')]);
  assert.equal(eingangListe(privat).length, 120);
});

test('Abhaken abarbeiten: zwoelf Befehle einer Nachricht laufen in ihrer Reihenfolge - Position 10 nach 2 (Codex-Review #2830)', async () => {
  const privat = privatOrdner();
  const befehle = [...Array.from({ length: 11 }, (_, i) => ({ nummer: String(2000 + i), aktion: 'haken' })), { nummer: '2001', aktion: 'haken_weg' }];
  merkeAbhaken(privat, befehle, { herkunft: 'tg40', jetzt: JETZT });
  const haken = [];
  const auftraege = befehle.map(b => ({ id: `g${b.nummer}`, name: `#${b.nummer}` }));
  const r = await verarbeiteAbhaken({ privat, jetzt: JETZT, auftraege, setzeSchritt: async () => ({}), setzeHaken: p => { haken.push(p); } });
  assert.deepEqual(r.ergebnisse.map(e => e.id), befehle.map((_, i) => `a-tg40-${i}`));
  // Der letzte Befehl („Haken weg“ fuer #2001) gilt zuletzt.
  assert.deepEqual(haken.at(-1), { orderId: 'g2001', erledigt: false });
});

test('Abhaken abarbeiten: eine unlesbare Befehlsdatei wird gemeldet und entfernt, die anderen laufen weiter', async () => {
  const privat = privatOrdner();
  merkeAbhaken(privat, erkenneAbhaken('#1285 ist da'), { herkunft: 'tg30', jetzt: JETZT });
  fs.writeFileSync(path.join(abhakenEingangPfad(privat), 'a-tg31-0.json'), '{kaputt');
  const r = await verarbeiteAbhaken({ privat, jetzt: JETZT, auftraege: [{ id: 'g1', name: '#1285' }], setzeSchritt: async () => ({ positionen: 1 }), setzeHaken: () => {} });
  assert.deepEqual(r.ergebnisse.map(e => e.ok).sort(), [false, true]);
  assert.match(r.ergebnisse.find(e => !e.ok).text, /nicht lesbar/);
  assert.deepEqual(fs.readdirSync(abhakenEingangPfad(privat)), []);
});

test('Abhaken abarbeiten: Schritt, Haken, schon so, unbekannt, Ablehnung - jeder Befehl genau einmal', async () => {
  const privat = privatOrdner();
  merkeAbhaken(privat, erkenneAbhaken('#1285 ist da, #1286 bestellt, #9999 bestellt, #1287 abhaken, #1288 Kunde informiert'), { herkunft: 'tg20', jetzt: JETZT });
  const auftraege = [{ id: 'gid://1285', name: '#1285' }, { id: 'gid://1286', name: '#1286' }, { id: 'gid://1287', name: '#1287' }, { id: 'gid://1288', name: '#1288' }];
  const schritte = []; const haken = [];
  const setzeSchritt = async (p) => {
    schritte.push(p);
    if (p.orderId === 'gid://1286') return { positionen: 0 };
    if (p.orderId === 'gid://1288') throw new Error('Erst „geliefert“ setzen.');
    return { positionen: 2 };
  };
  const setzeHaken = (p) => { haken.push(p); };
  const r = await verarbeiteAbhaken({ privat, jetzt: JETZT, auftraege, setzeSchritt, setzeHaken });
  assert.deepEqual(r.ergebnisse.map(e => [e.nummer, e.ok]), [['1285', true], ['1286', true], ['9999', false], ['1287', true], ['1288', false]]);
  assert.match(r.ergebnisse[0].text, /#1285: als bei uns angekommen vermerkt/);
  assert.match(r.ergebnisse[1].text, /war schon so/);
  assert.match(r.ergebnisse[2].text, /nicht gefunden/);
  assert.match(r.ergebnisse[3].text, /abgehakt/);
  assert.match(r.ergebnisse[4].text, /nicht geändert – Erst „geliefert“ setzen/);
  assert.deepEqual(schritte.map(s => [s.orderId, s.schritt, s.notiz]), [['gid://1285', 'geliefert', 'per Telegram'], ['gid://1286', 'bestellt', 'per Telegram'], ['gid://1288', 'kunde_informiert', 'per Telegram']]);
  assert.deepEqual(haken, [{ orderId: 'gid://1287', erledigt: true }]);
  const meldung = abhakenRueckmeldung(r.ergebnisse);
  assert.match(meldung, /^Control Center:\n✓ #1285/);
  assert.match(meldung, /✗ #9999/);
  // Eingang ist leer, die Rueckmeldung bleibt offen, bis sie zugestellt ist.
  assert.deepEqual(eingangListe(privat), []);
  assert.deepEqual(offeneRueckmeldungen(privat).map(e => e.text), r.ergebnisse.map(e => e.text));
  // Zweiter Lauf: nichts mehr zu tun, auch Fehler werden nicht wiederholt.
  const r2 = await verarbeiteAbhaken({ privat, jetzt: JETZT, auftraege, setzeSchritt, setzeHaken });
  assert.equal(r2.ergebnisse.length, 0);
  assert.equal(abhakenRueckmeldung(r2.ergebnisse), '');
  assert.equal(schritte.length, 3);
  assert.equal(fs.statSync(abhakenJournalPfad(privat)).mode & 0o777, 0o600);
  // Dieselbe Telegram-Nachricht noch einmal zugestellt (Abholer-Neustart): das Journal faengt sie ab.
  merkeAbhaken(privat, erkenneAbhaken('#1285 ist da'), { herkunft: 'tg20', jetzt: JETZT });
  assert.equal((await verarbeiteAbhaken({ privat, jetzt: JETZT, auftraege, setzeSchritt, setzeHaken })).ergebnisse.length, 0);
  assert.equal(schritte.length, 3);
  assert.deepEqual(eingangListe(privat), []);
  // Zustellung bestaetigt: nichts mehr offen; ein zweites Markieren aendert nichts.
  assert.equal(markiereGemeldet(privat, r.ergebnisse.map(e => e.id), JETZT), 5);
  assert.deepEqual(offeneRueckmeldungen(privat), []);
  assert.equal(markiereGemeldet(privat, r.ergebnisse.map(e => e.id), JETZT), 0);
});

test('Abhaken abarbeiten: gemeldete Journal-Eintraege nach 30 Tagen aufgeraeumt, offene Rueckmeldungen nie', async () => {
  const privat = privatOrdner();
  fs.mkdirSync(path.dirname(abhakenJournalPfad(privat)), { recursive: true });
  fs.writeFileSync(abhakenJournalPfad(privat), JSON.stringify({ version: 1, befehle: {
    'a-alt-0': { ok: true, am: '2026-10-01T00:00:00.000Z', gemeldet: '2026-10-01T00:00:01.000Z' },
    'a-altoffen-0': { ok: true, am: '2026-10-01T00:00:00.000Z', text: 'x', gemeldet: false },
    'a-neu-0': { ok: true, am: '2026-12-01T00:00:00.000Z', gemeldet: '2026-12-01T00:00:01.000Z' },
  } }));
  await verarbeiteAbhaken({ privat, jetzt: JETZT, auftraege: [], setzeSchritt: async () => ({}), setzeHaken: () => {} });
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(abhakenJournalPfad(privat), 'utf8')).befehle).sort(), ['a-altoffen-0', 'a-neu-0']);
});

test('Abhaken: jede Aktion kennt Schritt oder Haken, keine bucht in Shopify', () => {
  for (const [name, a] of Object.entries(AKTIONEN)) {
    assert.ok(a.schritt || typeof a.haken === 'boolean', name);
    // raus/erledigt buchen in Shopify, kunde_hat_muster setzt ggf. raus, die Muster-Ergebnisse setzen erledigt.
    assert.ok(![...ERGEBNIS_SCHRITTE, 'raus', 'erledigt', 'kunde_hat_muster'].includes(a.schritt), name);
  }
});

const TOKEN = '123456:test-token-abhaken';
const CHAT = '4242';
function fakeTelegram(updates) {
  const gesendet = [];
  const holen = async (url, opt = {}) => {
    if (url.endsWith('/getUpdates')) { const { offset } = JSON.parse(opt.body); return { ok: true, status: 200, json: async () => ({ ok: true, result: updates.filter(u => u.update_id >= offset) }) }; }
    return { ok: true, status: 200, json: async () => ({ ok: true, result: true }) };
  };
  return { holen, senden: async m => { gesendet.push(m); }, gesendet, telegram: { ok: true, token: TOKEN, chatId: CHAT }, jetzt: () => new Date('2026-12-09T10:00:00Z') };
}
const textNachricht = (update_id, text) => ({ update_id, message: { message_id: update_id * 10, chat: { id: Number(CHAT) }, text } });

test('Telegram: „#1285 ist da“ wird abgelegt und quittiert; Frage und Versand gehen ihren Weg', async () => {
  const privat = privatOrdner();
  const f = fakeTelegram([textNachricht(1, '#1285 ist da'), textNachricht(2, '#1285 GLS 12345678901'), textNachricht(1, '#1285 ist da')]);
  const r = await auszugAbholen({ privat, iban: 'DE00', ...f, bestell: null, auskunft: () => null });
  assert.equal(r.abhaken, 2); // dieselbe Nachricht zweimal zugestellt: zweimal quittiert, einmal abgelegt
  assert.equal(r.versand, 1);
  assert.match(f.gesendet[0].text, /^#1285 angekommen: angenommen/);
  assert.deepEqual(eingangListe(privat).map(e => [e.id, e.aktion]), [['a-tg10-0', 'geliefert']]);
});

test('KI-Weg: `abhaken` legt nur ab, prueft Nummer und Aktion, gleicher Aufruf zweimal ergibt einen Eintrag', async () => {
  const privat = privatOrdner();
  const f = frageEinreihen(privat, { text: 'die Ware von Müller ist da', nachricht: 5, jetzt: JETZT });
  const aus = []; const fehler = [];
  const lauf = argv => antwortMain(argv, { privat, aus: s => aus.push(s), fehler: s => fehler.push(s), jetzt: () => JETZT });
  assert.equal(await lauf(['abhaken', '--id', f.id, '--bestellung', '#1285', '--aktion', 'geliefert']), 0);
  assert.equal(await lauf(['abhaken', '--id', f.id, '--bestellung', '1285', '--aktion', 'geliefert']), 0);
  assert.equal(JSON.parse(aus[0]).neu, 1);
  assert.equal(JSON.parse(aus[1]).neu, 0);
  assert.equal(await lauf(['abhaken', '--id', f.id, '--bestellung', '1285', '--aktion', 'raus']), 1);
  assert.match(fehler.at(-1), /--aktion/);
  assert.equal(await lauf(['abhaken', '--id', f.id, '--bestellung', '12', '--aktion', 'geliefert']), 1);
  assert.match(fehler.at(-1), /--bestellung/);
  assert.equal(await lauf(['abhaken', '--id', 'f-gibtsnicht', '--bestellung', '1285', '--aktion', 'geliefert']), 1);
  assert.equal(await lauf(['abhaken', '--id', f.id, '--bestellung', '1285', '--aktion', 'toString']), 1);
  const eingang = eingangListe(privat);
  assert.equal(eingang.length, 1);
  assert.equal(eingang[0].von, 'ki');
  assert.equal(eingang[0].nummer, '1285');
});
