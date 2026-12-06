import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { baueListe, bereinige, formatiereListe, leseAntwort, sollSenden, merkeAntworten, offeneAntworten, trageErledigtEin, listePfad, schreib } from '../lib/posteingang-fragen.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { main } from '../scripts/posteingang-fragen.mjs';

const liste = baueListe([1, 2, 3, 4, 5].map(i => ({ thread: `thread${i}`, kurz: `Kunde ${i}`, thema: 'Angebot', art: 'antwort', vorschlag: 'Entwurf' })));
const kurz = text => leseAntwort(text, liste).antworten.map(a => `${a.nr}${a.aktion}`).join(' ');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'posteingang-'));

test('bereinige entfernt Adresse, Telefon, Link', () => {
  assert.equal(bereinige('Max m@x.de 0171 1234567 https://a.b/c', 80), 'Max [Adresse] [Nr.] [Link]');
  assert.equal(bereinige('Bestellung 1102', 80), 'Bestellung 1102');
});

test('Diktat: Ziffern, Zahlwoerter, Sammelantwort, Freitext mit Zahlen', () => {
  assert.equal(kurz('1 ja 2 nein 3 später 4 Spam 5 antworte: kommt Montag'), '1ja 2nein 3spaeter 4spam 5text');
  assert.equal(kurz('Eins ja, zwei nein, drei ja.'), '1ja 2nein 3ja');
  assert.equal(kurz('1. ja 2. ja rest nein'), '1ja 2ja 3nein 4nein 5nein');
  assert.equal(kurz('Eins ja, zwei nein, drei später, Rest ablegen.'), '1ja 2nein 3spaeter 4nein 5nein');
  assert.equal(kurz('Nummer zwei ja, alle anderen später'), '1spaeter 2ja 3spaeter 4spaeter 5spaeter');
  const t = leseAntwort('3 schreib ihr, dass wir am 12. 3 Muster schicken', liste);
  assert.equal(t.antworten.length, 1);
  assert.match(t.antworten[0].text, /12\. 3 Muster/);
  const gross = baueListe(Array.from({ length: 30 }, (_, i) => ({ thread: `thread${i + 1}`, kurz: 'k', thema: 't' })));
  const sprache = leseAntwort('1. Frage an GLS. 2. Google Ads ablegen. 9. Weg sortieren. 19. Ablegen. 20. Da hatten wir am 12. 3 Muster. Und alles bis 30 auch ablegen.', gross).antworten;
  assert.deepEqual(sprache.slice(0, 5).map(a => `${a.nr}${a.aktion}`), ['1text', '2text', '9nein', '19nein', '20text']);
  assert.equal(sprache.length, 15, '21 bis 30 aus dem Bereich');
  assert.match(sprache[4].text, /am 12\. 3 Muster/);
  assert.equal(kurz('1 kann weg. Drittens kann weg sortiert werden. 4. Da hatten wir noch eine Frage an GLS'), '1nein 3nein 4text');
  assert.equal(kurz('Ablegen ist erstens AG komplett erledigt. Viertens kannst du ablegen. 2.0 und 3.0, kann auch weg.'), '1text 2nein 3nein 4text');
  assert.deepEqual(leseAntwort('7 ja', liste).unklar, ['7 gibt es nicht']);
  assert.deepEqual(leseAntwort('Danke!', liste).unklar, ['keine Nummer erkannt']);
});

test('Buendel: einmal ab 7 und einmal ab 13 Uhr', () => {
  const um = h => new Date(2026, 11, 4, h, 5);
  assert.equal(sollSenden({ vorher: null, jetzt: um(6) }), false);
  assert.equal(sollSenden({ vorher: null, jetzt: um(7) }), true);
  assert.equal(sollSenden({ vorher: { gesendet: um(7).toISOString() }, jetzt: um(9) }), false);
  assert.equal(sollSenden({ vorher: { gesendet: um(7).toISOString() }, jetzt: um(13) }), true);
});

test('Liste kuerzt auf Telegram-Laenge', () => {
  const viele = baueListe(Array.from({ length: 80 }, (_, i) => ({ thread: `thread${i}`, kurz: 'K'.repeat(40), thema: 'T'.repeat(70), vorschlag: 'V'.repeat(90) })));
  const text = formatiereListe(viele);
  assert.ok(text.length <= 4000);
  assert.match(text, /weitere im nächsten Bündel/);
});

test('Antworten merken, ersetzen, erledigt eintragen', () => {
  const privat = temp();
  merkeAntworten(privat, [{ nr: 1, thread: 'thread1', aktion: 'ja' }]);
  merkeAntworten(privat, [{ nr: 1, thread: 'thread1', aktion: 'nein' }]);
  assert.deepEqual(offeneAntworten(privat).map(a => a.aktion), ['nein']);
  const text = trageErledigtEin(privat, [{ thread: 'thread1', ok: true, ergebnis: 'abgelegt' }]);
  assert.equal(text, 'Posteingang erledigt:\n1 ✓ abgelegt');
  assert.equal(offeneAntworten(privat).length, 0);
});

test('Abholer legt Textantwort ab und bestaetigt', async () => {
  const privat = temp();
  schreib(listePfad(privat), liste);
  const gesendet = [];
  const holen = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: [{ update_id: 9, message: { message_id: 3, chat: { id: 42 }, text: '1 ja 2 nein' } }] }) });
  const r = await auszugAbholen({ privat, iban: 'DE00', holen, senden: async x => gesendet.push(x.text), telegram: { ok: true, token: 't', chatId: '42' } });
  assert.equal(r.posteingang, 2);
  assert.match(gesendet[0], /Verstanden: 1 ja, 2 ablegen/);
  assert.equal(offeneAntworten(privat).length, 2);
});

test('Skript liste: sendet im Buendel, haelt Nummern sonst fest', async () => {
  const privat = temp();
  const env = { TP_PRIVAT_DIR: privat };
  const gesendet = [];
  const deps = { env, senden: async x => gesendet.push(x.text), telegram: () => ({ ok: true, token: 't', chatId: '1' }) };
  const eintraege = JSON.stringify([{ thread: 'abcdef1', kurz: 'Frau K.', thema: 'Vinyl', art: 'antwort', vorschlag: 'Entwurf' }]);
  assert.equal(await main(['liste'], { ...deps, stdin: eintraege, jetzt: new Date(2026, 11, 4, 7, 2) }), 0);
  assert.equal(gesendet.length, 1);
  const andere = JSON.stringify([{ thread: 'zzzzzz9', kurz: 'X', thema: 'Y' }]);
  assert.equal(await main(['liste'], { ...deps, stdin: andere, jetzt: new Date(2026, 11, 4, 9, 0) }), 0);
  assert.equal(gesendet.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(listePfad(privat), 'utf8')).punkte[0].thread, 'abcdef1');
  assert.equal(await main(['falsch'], deps), 2);
});

test('Vorpruefung: offene Antwort startet, neue Mail ausserhalb des Buendels wartet', async () => {
  const { main: vorpruefung } = await import('../scripts/gmail-aufraeumen-vorpruefung.mjs');
  const privat = temp();
  const env = { TP_PRIVAT_DIR: privat };
  const aus = [];
  const lauf = (gefunden, jetzt) => vorpruefung([], { env, jetzt, aus: t => aus.push(t), abfrage: async () => ({ gefunden }) });
  await lauf(['a'], new Date(2026, 11, 4, 7, 1));
  await vorpruefung(['--erledigt'], { env, jetzt: new Date(2026, 11, 4, 7, 20), aus: () => {} });
  schreib(listePfad(privat), { ...liste, gesendet: new Date(2026, 11, 4, 7, 5).toISOString() });
  await lauf(['a', 'b'], new Date(2026, 11, 4, 9, 0));
  assert.match(aus.at(-1), /^NICHTS:.*nächsten Bündel/);
  merkeAntworten(privat, [{ nr: 1, thread: 'thread1', aktion: 'ja' }]);
  await lauf(['a', 'b'], new Date(2026, 11, 4, 9, 30));
  assert.match(aus.at(-1), /^START:.*Antwort/);
});

test('Abholer schreibt Sprachnachricht ab und bestaetigt mit dem Gehoerten', async () => {
  const privat = temp();
  schreib(listePfad(privat), liste);
  const gesendet = [];
  const holen = async url => {
    if (url.includes('/file/')) return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
    if (url.endsWith('getFile')) return { ok: true, status: 200, json: async () => ({ ok: true, result: { file_path: 'v.oga', file_size: 4 } }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, result: [{ update_id: 5, message: { message_id: 7, chat: { id: 42 }, voice: { file_id: 'f', file_size: 4 } } }] }) };
  };
  const r = await auszugAbholen({ privat, iban: 'DE00', holen, senden: async x => gesendet.push(x.text), telegram: { ok: true, token: 't', chatId: '42' }, abschreiben: () => ({ ok: true, text: 'Eins ja, zwei nein.' }) });
  assert.equal(r.posteingang, 2);
  assert.match(gesendet[0], /^Gehört: „Eins ja, zwei nein\.“\nVerstanden: 1 ja, 2 ablegen/);
});

test('Gruppen: erst Bearbeiten, dann Ablegen; "Ablegen passt" und Nummernlisten', () => {
  const l = baueListe([
    { thread: 'thread01', kurz: 'A', thema: 'x', vorschlag: 'ablegen (14 Werbung)' },
    { thread: 'thread02', kurz: 'B', thema: 'y', art: 'antwort', vorschlag: 'Entwurf: kommt Montag' },
    { thread: 'thread03', kurz: 'C', thema: 'z', vorschlag: 'ablegen' },
    { thread: 'thread04', kurz: 'D', thema: 'w', art: 'aufgabe', vorschlag: 'bleibt – braucht Chat' },
  ]);
  assert.deepEqual(l.punkte.map(p => `${p.nr}${p.kurz}`), ['1B', '2D', '3A', '4C']);
  const text = formatiereListe(l);
  assert.ok(text.indexOf('ZUM BEARBEITEN') < text.indexOf('ZUM ABLEGEN'));
  const k = t => leseAntwort(t, l).antworten.map(a => `${a.nr}${a.aktion}`).join(' ');
  assert.equal(k('Ablegen passt. 1 ja, 4 behalten'), '1ja 3ja 4spaeter');
  assert.equal(k('Ablegen passt, aber 3 behalten. Bei 1., 2. würde ich es auch ablegen.'), '1nein 2nein 3spaeter 4ja');
});
