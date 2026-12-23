import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { baueListe, bereinige, formatiereListe, leseAntwort, bestaetigung, sollSenden, buendelBeginn, merkeAntworten, offeneAntworten, trageErledigtEin, listePfad, schreib, wiedervorlageDatum, naechsterWerktag, zurueckgestellt, BUENDEL_STUNDEN } from '../lib/posteingang-fragen.mjs';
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

test('Buendel: einmal ab 8 und einmal ab 14 Uhr, nur Mo-Sa', () => {
  const um = (h, tag = 4) => new Date(Date.UTC(2026, 11, tag, h - 1, 5)); // Freitag 04.12.2026, Berliner Zeit
  assert.deepEqual(BUENDEL_STUNDEN, [8, 14]);
  assert.equal(sollSenden({ vorher: null, jetzt: um(7) }), false);
  assert.equal(sollSenden({ vorher: null, jetzt: um(8) }), true);
  assert.equal(sollSenden({ vorher: { gesendet: um(8).toISOString() }, jetzt: um(11) }), false);
  assert.equal(sollSenden({ vorher: { gesendet: um(8).toISOString() }, jetzt: um(14) }), true);
  assert.equal(sollSenden({ vorher: { gesendet: um(14).toISOString() }, jetzt: um(17) }), false);
  assert.equal(sollSenden({ vorher: null, jetzt: um(10, 6) }), false, 'Sonntag 06.12.: keine Liste');
  assert.equal(sollSenden({ vorher: null, jetzt: um(10, 6), erzwingen: true }), true);
  assert.equal(sollSenden({ vorher: null, jetzt: um(9, 5) }), true, 'Samstag zählt');
  assert.equal(buendelBeginn(um(10, 6)), null);
  assert.equal(buendelBeginn(um(15)).toISOString(), new Date(Date.UTC(2026, 11, 4, 13, 0)).toISOString(), '14:00 Berlin');
});

test('Liste kuerzt auf Telegram-Laenge', () => {
  const viele = baueListe(Array.from({ length: 80 }, (_, i) => ({ thread: `thread${i}`, kurz: 'K'.repeat(40), thema: 'T'.repeat(70), vorschlag: 'V'.repeat(90) })));
  const text = formatiereListe(viele);
  assert.ok(text.length <= 4000);
  assert.match(text, /weitere im nächsten Bündel/);
});

test('"spaeter" = Wiedervorlage: Datum genannt oder naechster Werktag, Punkt bleibt bis dahin aus der Liste', () => {
  const fr = new Date('2026-12-04T10:00:00Z'); // Freitag
  const sa = new Date('2026-12-05T10:00:00Z');
  assert.equal(naechsterWerktag(fr), '2026-12-05', 'Samstag ist Listentag');
  assert.equal(naechsterWerktag(sa), '2026-12-07', 'Sonntag fällt weg');
  assert.equal(wiedervorlageDatum('am 12.12.', fr), '2026-12-12');
  assert.equal(wiedervorlageDatum('13.12.', fr), '2026-12-14', 'Sonntag rutscht auf Montag');
  assert.equal(wiedervorlageDatum('bis Montag', fr), '2026-12-07');
  assert.equal(wiedervorlageDatum('in 3 Tagen', fr), '2026-12-07');
  assert.equal(wiedervorlageDatum('3.12.', fr), '2027-12-03', 'vergangenes Datum ohne Jahr: nächstes Jahr');
  assert.equal(wiedervorlageDatum('Quatsch', fr), null);
  const l = (t, jetzt = fr) => leseAntwort(t, liste, { jetzt }).antworten.map(a => `${a.nr}${a.aktion}${a.wiedervorlage ? `@${a.wiedervorlage}` : ''}`).join(' ');
  assert.equal(l('1 später 2 später am 12.12. 3 ja'), '1spaeter@2026-12-05 2spaeter@2026-12-12 3ja');
  assert.equal(l('1 morgen'), '1spaeter@2026-12-05');
  assert.equal(l('1 ja rest später'), '1ja 2spaeter@2026-12-05 3spaeter@2026-12-05 4spaeter@2026-12-05 5spaeter@2026-12-05');
  assert.equal(l('2 behalten', sa), '2spaeter@2026-12-07');
  assert.equal(l('3 später antworte ich selbst'), '3text', 'später mit Freitext ohne Datum bleibt ein Text');
  // Bestätigung nennt das Datum.
  assert.match(bestaetigung(leseAntwort('1 später bis 12.12.', liste, { jetzt: fr })), /Verstanden: 1 später bis 12\.12\./);
  // Zurückgestellt: in der Liste fehlt der Punkt bis zum Tag, danach ist er wieder da.
  const privat = temp();
  merkeAntworten(privat, leseAntwort('1 später 2 später am 12.12. 3 ja', liste, { jetzt: fr }).antworten);
  assert.deepEqual([...zurueckgestellt(privat, fr).keys()].sort(), ['thread1', 'thread2']);
  assert.deepEqual([...zurueckgestellt(privat, sa).keys()].sort(), ['thread2'], 'thread1 darf ab Samstag wieder');
  assert.equal(zurueckgestellt(privat, new Date('2026-12-12T10:00:00Z')).size, 0);
  const eintraege = [1, 2, 3].map(i => ({ thread: `thread${i}`, kurz: `K${i}`, thema: 'x', vorschlag: 'Entwurf: y' }));
  const l2 = baueListe(eintraege, { jetzt: fr, zurueck: zurueckgestellt(privat, fr) });
  assert.deepEqual(l2.punkte.map(p => p.thread), ['thread3']);
  assert.equal(l2.zurueckgestellt, 2);
  assert.match(formatiereListe(l2), /2 zurückgestellt/);
  // Eine spätere Antwort zum selben Thread hebt die Zurückstellung auf.
  merkeAntworten(privat, leseAntwort('2 ja', liste, { jetzt: fr }).antworten);
  assert.deepEqual([...zurueckgestellt(privat, fr).keys()], ['thread1']);
});

test('Bestaetigung: eine Zeile; bis 5 Punkte einzeln, darüber gezählt; Erledigt als Zusammenfassung', () => {
  const g = bestaetigung(leseAntwort('1 ja 2 nein 3 später 4 spam 5 ja', liste));
  assert.ok(!g.includes('\n'));
  assert.match(g, /^Verstanden: 1 ja, 2 ablegen, 3 später bis \d\d\.\d\d\., 4 Spam, 5 ja\./);
  const viele = baueListe(Array.from({ length: 30 }, (_, i) => ({ thread: `thread${i + 1}`, kurz: 'k', thema: 't' })));
  const z = bestaetigung(leseAntwort('1 ja 2 ja 3 ja 4 nein 5 nein 6 nein 7 später 8 später rest nein', viele));
  assert.match(z, /^Verstanden: 30 Punkte \(ja 3, ablegen 25, später 2\)\./);
  assert.ok(!z.includes('\n'));
  const privat = temp();
  merkeAntworten(privat, [1, 2, 3].map(i => ({ nr: i, thread: `thread${i}`, aktion: 'ja' })));
  assert.equal(trageErledigtEin(privat, [1, 2].map(i => ({ thread: `thread${i}`, ok: true, ergebnis: i === 1 ? 'Entwurf liegt in Gmail' : 'abgelegt' })).concat([{ thread: 'thread3', ok: false, ergebnis: 'braucht Chat: Angebot' }])),
    'Posteingang: 2 erledigt (1 Entwürfe liegen bereit), 1 Problem:\n3 ✗ braucht Chat: Angebot');
  const privat2 = temp();
  merkeAntworten(privat2, [{ nr: 1, thread: 'thread1', aktion: 'ja' }, { nr: 2, thread: 'thread2', aktion: 'nein' }]);
  assert.equal(trageErledigtEin(privat2, [{ thread: 'thread1', ok: true, ergebnis: 'x' }, { thread: 'thread2', ok: true, ergebnis: 'y' }]), 'Posteingang: 2 erledigt, 0 Probleme');
  assert.equal(trageErledigtEin(privat2, [{ thread: 'unbekannt', ok: true, ergebnis: 'x' }]), '', 'nichts Eintragbares: keine Nachricht');
});

test('Problem nur einmal melden, nach MAX_VERSUCHE aufgeben', () => {
  const privat = temp();
  merkeAntworten(privat, [{ nr: 3, thread: 't3', aktion: 'ja' }]);
  const fehl = { thread: 't3', ok: false, ergebnis: 'Konnektor sperrt Thread' };
  assert.equal(trageErledigtEin(privat, [fehl]), 'Posteingang: 0 erledigt, 1 Problem:\n3 ✗ Konnektor sperrt Thread');
  assert.equal(trageErledigtEin(privat, [fehl]), '', 'zweiter Fehlversuch: still');
  assert.equal(offeneAntworten(privat).length, 1);
  assert.equal(trageErledigtEin(privat, [fehl]), '');
  assert.equal(offeneAntworten(privat).length, 0, 'nach drei Versuchen nicht mehr offen');
});

test('Antworten merken, ersetzen, erledigt eintragen', () => {
  const privat = temp();
  merkeAntworten(privat, [{ nr: 1, thread: 'thread1', aktion: 'ja' }]);
  merkeAntworten(privat, [{ nr: 1, thread: 'thread1', aktion: 'nein' }]);
  assert.deepEqual(offeneAntworten(privat).map(a => a.aktion), ['nein']);
  const text = trageErledigtEin(privat, [{ thread: 'thread1', ok: true, ergebnis: 'abgelegt' }]);
  assert.equal(text, 'Posteingang: 1 erledigt, 0 Probleme');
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
  assert.equal(await main(['liste'], { ...deps, stdin: eintraege, jetzt: new Date(Date.UTC(2026, 11, 4, 7, 2)) }), 0);
  assert.equal(gesendet.length, 1);
  const andere = JSON.stringify([{ thread: 'zzzzzz9', kurz: 'X', thema: 'Y' }]);
  assert.equal(await main(['liste'], { ...deps, stdin: andere, jetzt: new Date(Date.UTC(2026, 11, 4, 9, 0)) }), 0);
  assert.equal(gesendet.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(listePfad(privat), 'utf8')).punkte[0].thread, 'abcdef1');
  assert.equal(await main(['falsch'], deps), 2);
});

test('Vorpruefung: offene Antwort startet, neue Mail kurz nach dem letzten Lauf wartet', async () => {
  const { main: vorpruefung } = await import('../scripts/gmail-aufraeumen-vorpruefung.mjs');
  const privat = temp();
  const env = { TP_PRIVAT_DIR: privat };
  const aus = [];
  const lauf = (gefunden, jetzt) => vorpruefung([], { env, jetzt, aus: t => aus.push(t), abfrage: async () => ({ gefunden }) });
  await lauf(['a'], new Date(Date.UTC(2026, 11, 4, 7, 1)));
  await vorpruefung(['--erledigt'], { env, jetzt: new Date(Date.UTC(2026, 11, 4, 7, 20)), aus: () => {} });
  schreib(listePfad(privat), { ...liste, gesendet: new Date(Date.UTC(2026, 11, 4, 7, 5)).toISOString() });
  await lauf(['a', 'b'], new Date(Date.UTC(2026, 11, 4, 8, 18)));
  assert.match(aus.at(-1), /^NICHTS:.*gerade erst sortiert/);
  merkeAntworten(privat, [{ nr: 1, thread: 'thread1', aktion: 'ja' }]);
  await lauf(['a', 'b'], new Date(Date.UTC(2026, 11, 4, 8, 30)));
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

test('Knoepfe: Liste traegt Knoepfe, Tippen legt Antworten ab und entfernt die Knoepfe', async () => {
  const { listenKnoepfe, leseKnopf } = await import('../lib/posteingang-fragen.mjs');
  const l = baueListe([
    { thread: 'thread01', kurz: 'A', thema: 'x', vorschlag: 'ablegen' },
    { thread: 'thread02', kurz: 'B', thema: 'y', art: 'antwort', vorschlag: 'Entwurf: kommt Montag' },
  ], { jetzt: new Date(2026, 11, 7, 8) });
  const k = listenKnoepfe(l);
  assert.deepEqual(k.flat().map(x => x.text), ['✓ Ablegen passt', '✓ Alle Vorschläge', 'Später']);
  assert.ok(k.flat().every(x => Buffer.byteLength(x.callback_data) <= 64));
  assert.deepEqual(leseKnopf(k[0][0].callback_data, l).antworten.map(a => `${a.nr}${a.aktion}`), ['2ja']);
  assert.deepEqual(leseKnopf(k[0][1].callback_data, l).antworten.map(a => `${a.nr}${a.aktion}`), ['1ja', '2ja']);
  assert.deepEqual(leseKnopf('pe:alt:alle', l), { veraltet: true });

  const privat = temp();
  schreib(listePfad(privat), l);
  const aufrufe = [];
  const gesendet = [];
  const holen = async (url, opt) => {
    const methode = url.split('/').pop();
    aufrufe.push(methode);
    const result = methode === 'getUpdates' ? [{ update_id: 3, callback_query: { id: 'q1', data: k[0][0].callback_data, message: { message_id: 9, chat: { id: 42 } } } }] : true;
    return { ok: true, status: 200, json: async () => ({ ok: true, result }) };
  };
  const r = await auszugAbholen({ privat, iban: 'DE00', holen, senden: async x => gesendet.push(x.text), telegram: { ok: true, token: 't', chatId: '42' }, lernTakt: async () => ({}), bestell: null });
  assert.equal(r.posteingang, 1);
  assert.match(gesendet[0], /Verstanden: 2 ja/);
  assert.ok(aufrufe.includes('answerCallbackQuery') && aufrufe.includes('editMessageReplyMarkup'));
  assert.equal(offeneAntworten(privat).length, 1);
});

// --- Kurzliste (16.12.2026) ---------------------------------------------------------------------

const gemischt = [
  ...[1, 2, 3, 4, 5, 6, 7].map(i => ({ thread: `wichtig${i}`, kurz: `Kunde ${i}`, thema: 'Anfrage', art: i === 1 ? 'frist' : 'antwort', vorschlag: 'Entwurf' })),
  { thread: 'infothread', kurz: 'Lieferant', thema: 'Angebot', art: 'info', vorschlag: 'ansehen' },
  { thread: 'ablage1', kurz: 'Shop', thema: 'Beleg', art: 'info', vorschlag: 'ablegen' },
];
const um1612 = (h, min = 20) => new Date(Date.UTC(2026, 11, 16, h - 1, min));
function telegramAttrappe() {
  const nachrichten = [];
  return { nachrichten, deps: (privat, jetzt, eintraege) => ({ env: { TP_PRIVAT_DIR: privat }, jetzt, stdin: JSON.stringify(eintraege), telegram: () => ({ ok: true, token: 't', chatId: '42' }), senden: async n => { nachrichten.push(n); } }) };
}

test('Kurzliste: höchstens 5 wichtige Punkte, ohne Ton; Sammelantwort gilt nur für Gezeigtes', async () => {
  const privat = temp();
  const { nachrichten, deps } = telegramAttrappe();
  assert.equal(await main(['liste'], deps(privat, um1612(8), gemischt)), 0);
  assert.equal(nachrichten.length, 1);
  assert.equal(nachrichten[0].leise, true);
  assert.match(nachrichten[0].text, /^Posteingang kontakt@ – 5 wichtig/);
  assert.match(nachrichten[0].text, /4 weitere/);
  assert.ok(!nachrichten[0].text.includes('Lieferant'));
  assert.deepEqual(nachrichten[0].knoepfe[0].map(k => k.text), ['Ganze Liste', 'Später']);
  const liste = JSON.parse(fs.readFileSync(listePfad(privat), 'utf8'));
  assert.deepEqual(leseAntwort('alle ja', liste).antworten.map(a => a.nr), [1, 2, 3, 4, 5]);
  assert.deepEqual(leseAntwort('Ablegen passt', liste).antworten, [], 'nicht gezeigte Ablage wird nicht abgenickt');
  assert.deepEqual(leseAntwort('7 ja', liste).antworten.map(a => a.nr), [7], 'ausdrücklich genannt geht immer');
});

test('14 Uhr: zweite Liste nur bei neuem Wichtigem, sonst gelten die alten Nummern weiter', async () => {
  const privat = temp();
  const { nachrichten, deps } = telegramAttrappe();
  await main(['liste'], deps(privat, um1612(8), gemischt));
  const morgens = JSON.parse(fs.readFileSync(listePfad(privat), 'utf8'));
  await main(['liste'], deps(privat, um1612(14), [{ thread: 'neueinfo', kurz: 'X', thema: 'Y', art: 'info', vorschlag: 'ansehen' }, ...gemischt]));
  assert.equal(nachrichten.length, 1);
  const danach = JSON.parse(fs.readFileSync(listePfad(privat), 'utf8'));
  assert.deepEqual(danach.punkte, morgens.punkte);
  assert.equal(sollSenden({ vorher: danach, jetzt: um1612(15) }), false, 'der Lauf startet nicht stündlich neu');
  const privat2 = temp();
  await main(['liste'], deps(privat2, um1612(8), gemischt));
  await main(['liste'], deps(privat2, um1612(14), [{ thread: 'neuefrist', kurz: 'Amt', thema: 'Frist', art: 'frist', vorschlag: 'prüfen' }, ...gemischt]));
  assert.equal(nachrichten.length, 3);
  assert.match(nachrichten[2].text, /1 · Amt/);
});

test('Nichts Dringendes: eine Zeile mit Knopf zur ganzen Liste', async () => {
  const privat = temp();
  const { nachrichten, deps } = telegramAttrappe();
  await main(['liste'], deps(privat, um1612(8), gemischt.slice(7)));
  assert.match(nachrichten[0].text, /nichts Dringendes/);
  assert.deepEqual(nachrichten[0].knoepfe[0].map(k => k.text), ['Ganze Liste']);
});

test('„Ganze Liste“ per Knopf und per Wort: zeigt alles, danach gilt die Sammelantwort für alle', async () => {
  for (const eingang of ['knopf', 'wort']) {
    const privat = temp();
    const { nachrichten, deps } = telegramAttrappe();
    await main(['liste'], deps(privat, um1612(8), gemischt));
    const update = eingang === 'knopf'
      ? { update_id: 5, callback_query: { id: 'q5', data: nachrichten[0].knoepfe[0][0].callback_data, message: { message_id: 9, chat: { id: 42 } } } }
      : { update_id: 5, message: { message_id: 9, date: um1612(9).getTime() / 1000, chat: { id: 42 }, text: 'Liste' } };
    const gesendet = [];
    const holen = async url => ({ ok: true, status: 200, json: async () => ({ ok: true, result: url.endsWith('getUpdates') ? [update] : true }) });
    await auszugAbholen({ privat, iban: 'DE00', holen, senden: async n => { gesendet.push(n); }, telegram: { ok: true, token: 't', chatId: '42' }, jetzt: () => um1612(9), bestell: null, nebentakte: false });
    const ganz = gesendet.find(n => /9 · Shop|ZUM ABLEGEN/.test(n.text));
    assert.ok(ganz, eingang);
    const liste = JSON.parse(fs.readFileSync(listePfad(privat), 'utf8'));
    assert.equal(leseAntwort('alle ja', liste).antworten.length, 9);
    assert.equal(offeneAntworten(privat).length, 0, 'Anzeigen entscheidet nichts');
  }
});
