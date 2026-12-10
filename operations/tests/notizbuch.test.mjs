import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { erkenne, leseZeit, fuehreAus, notizbuchTakt, liesNotizbuch, liesLaden, notizbuchPfad, ladenPfad, notizenDir } from '../lib/notizbuch.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';

// Alle Texte erfunden. Zeiten in Ortszeit, damit der Test in jeder Zeitzone gleich laeuft.
const MO_1015 = new Date(2026, 11, 7, 10, 15); // Montag
const privatOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'notizbuch-'));
const hm = d => [d.getDate(), d.getHours(), d.getMinutes()];

test('Zeit lesen: Tag, Uhrzeit, relativ, Tageszeit, Vergangenheit', () => {
  assert.deepEqual(hm(leseZeit('morgen um 9 Uhr: x', MO_1015).faellig), [8, 9, 0]);
  assert.deepEqual(hm(leseZeit('um 15:30 x', MO_1015).faellig), [7, 15, 30]);
  assert.deepEqual(hm(leseZeit('um 9 x', MO_1015).faellig), [8, 9, 0], 'nur Uhrzeit, schon vorbei -> morgen');
  assert.deepEqual(hm(leseZeit('in 2 Stunden: x', MO_1015).faellig), [7, 12, 15]);
  assert.deepEqual(hm(leseZeit('in einer halben Stunde x', MO_1015).faellig), [7, 10, 45]);
  assert.deepEqual(hm(leseZeit('heute Abend: x', MO_1015).faellig), [7, 18, 0]);
  assert.deepEqual(hm(leseZeit('morgen früh x', MO_1015).faellig), [8, 8, 0]);
  assert.deepEqual(hm(leseZeit('Freitag: x', MO_1015).faellig), [11, 8, 0]);
  assert.deepEqual(hm(leseZeit('Montag 7 Uhr x', MO_1015).faellig), [14, 7, 0], 'Montag am Montag = naechste Woche');
  assert.deepEqual(hm(leseZeit('am 12.12. 10 Uhr: x', MO_1015).faellig), [12, 10, 0]);
  assert.deepEqual(hm(leseZeit('um neun Uhr x', MO_1015).faellig), [8, 9, 0]);
  assert.deepEqual(hm(leseZeit('um 4 Uhr nachmittags x', MO_1015).faellig), [7, 16, 0]);
  assert.equal(leseZeit('irgendwann x', MO_1015), null);
  assert.equal(leseZeit('heute um 8 Uhr x', MO_1015), null, 'genannter Tag in der Vergangenheit ist ungueltig');
  assert.equal(leseZeit('am 31.02. x', MO_1015), null);
  assert.equal(leseZeit('um 25 Uhr x', MO_1015), null);
});

test('Erkennen: Notiz, Aufgabe, Erinnerung, Laden, Liste, Abhaken', () => {
  const e = t => erkenne(t, { jetzt: MO_1015, posteingangOffen: true });
  assert.deepEqual(e('Notiz: Folie für Treppe bestellen'), { befehl: 'neu', art: 'notiz', text: 'Folie für Treppe bestellen' });
  assert.deepEqual(e('Notiz. Herr K. anrufen.'), { befehl: 'neu', art: 'notiz', text: 'Herr K. anrufen.' }, 'Whisper setzt einen Punkt');
  assert.deepEqual(e('Aufgabe Lager aufräumen'), { befehl: 'neu', art: 'aufgabe', text: 'Lager aufräumen' });
  const er = e('Erinnere mich morgen um 9 Uhr an den Anruf bei Frau K.');
  assert.equal(er.art, 'erinnerung'); assert.equal(er.text, 'Anruf bei Frau K.'); assert.deepEqual(hm(er.faellig), [8, 9, 0]);
  assert.deepEqual(e('Erinnere mich irgendwann: x'), { befehl: 'zeit-unklar' });
  assert.deepEqual(e('Notiz:'), { befehl: 'leer', art: 'notiz' });
  assert.deepEqual(e('Laden: Teppich zurücklegen'), { befehl: 'laden', text: 'Teppich zurücklegen' });
  assert.deepEqual(e('Notiz: Herr B. holt Samstag ab, gib das an den Laden'), { befehl: 'laden', text: 'Herr B. holt Samstag ab' });
  assert.deepEqual(e('Notizen'), { befehl: 'liste' });
  assert.deepEqual(e('Notiz 3 erledigt'), { befehl: 'erledigt', nrn: [3] });
  assert.deepEqual(e('Aufgabe 2 und 4 erledigt.'), { befehl: 'erledigt', nrn: [2, 4] });
  assert.deepEqual(e('erledigt Notiz 5'), { befehl: 'erledigt', nrn: [5] });
  assert.equal(e('3 erledigt'), null, 'mit offener Posteingang-Liste gehoert „3 erledigt“ dem Posteingang');
  assert.deepEqual(erkenne('3 erledigt', { jetzt: MO_1015 }), { befehl: 'erledigt', nrn: [3] });
  assert.equal(e('1 ja 2 nein'), null);
  assert.equal(e('Hallo'), null);
});

test('Ausfuehren: Nummern, Abhaken, Liste, Dateirechte, Laden getrennt', () => {
  const privat = privatOrdner();
  const aus = t => fuehreAus(privat, erkenne(t, { jetzt: MO_1015 }), { jetzt: MO_1015 });
  assert.equal(aus('Notiz: A'), 'Notiz 1 gespeichert.');
  assert.equal(aus('Aufgabe: B'), 'Aufgabe 2 gespeichert.');
  assert.equal(aus('Erinnere mich morgen um 9: C'), 'Erinnerung 3 für morgen 09:00: C');
  assert.equal(aus('Notiz 1 erledigt'), 'Abgehakt: 1. Noch 2 offen.');
  assert.equal(aus('Notiz: D'), 'Notiz 1 gespeichert.', 'freie Nummer wird wiederverwendet');
  assert.equal(aus('Notiz 9 erledigt'), 'Nicht offen: 9. Noch 3 offen.');
  const liste = aus('Notizen');
  assert.match(liste, /Aufgaben\n2 B/);
  assert.match(liste, /Notizen\n1 D/);
  assert.match(liste, /Erinnerungen\n3 morgen 09:00: C/);
  assert.equal((fs.statSync(notizbuchPfad(privat)).mode & 0o777).toString(8), '600');
  assert.equal((fs.statSync(notizenDir(privat)).mode & 0o777).toString(8), '700');
  assert.equal(aus('Laden: E'), 'An den Laden gegeben: steht jetzt als Karte in der Freigabe-Liste.');
  assert.equal(liesLaden(privat).karten[0].text, 'E');
  assert.ok(!fs.readFileSync(notizbuchPfad(privat), 'utf8').includes('"E"'), 'Laden-Text nie im Notizbuch');
  assert.ok(!fs.readFileSync(ladenPfad(privat), 'utf8').includes('"D"'), 'Notizen nie in der Laden-Datei');
  fs.writeFileSync(notizbuchPfad(privat), '{kaputt');
  assert.throws(() => aus('Notiz: F'));
  assert.equal(fs.readFileSync(notizbuchPfad(privat), 'utf8'), '{kaputt', 'kaputte Datei wird nie ueberschrieben');
});

test('Takt: faellige Erinnerung genau einmal, Morgenliste einmal je Werktag ab 7, Fehler wird wiederholt', async () => {
  const privat = privatOrdner();
  fuehreAus(privat, erkenne('Erinnere mich in 10 Minuten: Ofen aus', { jetzt: MO_1015 }), { jetzt: MO_1015 });
  fuehreAus(privat, erkenne('Aufgabe: Rolle messen', { jetzt: MO_1015 }), { jetzt: MO_1015 });
  const gesendet = [];
  const senden = async t => { gesendet.push(t); };
  let r = await notizbuchTakt({ privat, jetzt: MO_1015, senden });
  assert.deepEqual([r.erinnert, r.morgen], [0, true]);
  assert.match(gesendet[0], /^Guten Morgen – dein Notizbuch:/);
  r = await notizbuchTakt({ privat, jetzt: new Date(2026, 11, 7, 10, 20), senden });
  assert.deepEqual([r.erinnert, r.morgen], [0, false], 'noch nicht faellig, Morgenliste schon gesendet');
  const kaputt = async () => { throw new Error('Netz weg'); };
  r = await notizbuchTakt({ privat, jetzt: new Date(2026, 11, 7, 10, 26), senden: kaputt });
  assert.equal(r.erinnert, 0); assert.match(r.fehler, /Netz weg/);
  r = await notizbuchTakt({ privat, jetzt: new Date(2026, 11, 7, 10, 31), senden });
  assert.equal(r.erinnert, 1);
  assert.match(gesendet.at(-1), /^Erinnerung 1: Ofen aus/);
  r = await notizbuchTakt({ privat, jetzt: new Date(2026, 11, 7, 10, 36), senden });
  assert.equal(r.erinnert, 0, 'nie doppelt');
  // Sonntag: keine Morgenliste; Montag frueh vor 7: keine.
  r = await notizbuchTakt({ privat, jetzt: new Date(2026, 11, 13, 9, 0), senden });
  assert.equal(r.morgen, false);
  r = await notizbuchTakt({ privat, jetzt: new Date(2026, 11, 14, 6, 59), senden });
  assert.equal(r.morgen, false);
  r = await notizbuchTakt({ privat, jetzt: new Date(2026, 11, 14, 7, 0), senden });
  assert.equal(r.morgen, true);
  // Leeres Notizbuch: nichts senden, aber als erledigt merken.
  const leer = privatOrdner();
  r = await notizbuchTakt({ privat: leer, jetzt: MO_1015, senden });
  assert.equal(r.morgen, false);
  assert.equal(liesNotizbuch(leer).morgenGesendet, '2026-12-07');
});

test('Abholer: Notiz per Text und Sprache, Posteingang bleibt unberuehrt', async () => {
  const privat = privatOrdner();
  const CHAT = '4711';
  fs.mkdirSync(path.join(privat, 'sekretaer', 'posteingang'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'sekretaer', 'posteingang', 'liste.json'), JSON.stringify({ punkte: [{ nr: 1, thread: 't1', kurz: 'Frau X', thema: 'Test' }] }));
  const updates = [
    { update_id: 1, message: { message_id: 10, chat: { id: 4711 }, text: 'Notiz: Leiste 2,4 m' } },
    { update_id: 2, message: { message_id: 20, chat: { id: 4711 }, voice: { file_id: 'v', file_size: 10 } } },
    { update_id: 3, message: { message_id: 30, chat: { id: 4711 }, text: '1 ja' } },
  ];
  const json = result => ({ ok: true, status: 200, json: async () => ({ ok: true, result }) });
  const holen = async (url, opt = {}) => {
    if (url.endsWith('/getUpdates')) { const { offset } = JSON.parse(opt.body); return json(updates.filter(u => u.update_id >= offset)); }
    if (url.endsWith('/getFile')) return json({ file_path: 'voice/v.oga', file_size: 10 });
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(10) };
  };
  const gesendet = [];
  const r = await auszugAbholen({
    privat, iban: 'DE00', holen, senden: async m => { gesendet.push(m.text); }, telegram: { ok: true, token: 't', chatId: CHAT },
    abschreiben: () => ({ ok: true, text: 'Aufgabe. Musterkoffer packen.' }), jetzt: () => MO_1015,
  });
  assert.equal(r.notizbuch, 2);
  assert.equal(r.posteingang, 1);
  assert.equal(gesendet[0], 'Notiz 1 gespeichert.');
  assert.equal(gesendet[1], 'Gehört: „Aufgabe. Musterkoffer packen.“\nAufgabe 2 gespeichert.');
  assert.match(gesendet[2], /^Verstanden: 1/);
  assert.match(gesendet[3], /^Guten Morgen – dein Notizbuch:/, 'Takt laeuft im selben Lauf');
  assert.deepEqual(liesNotizbuch(privat).eintraege.map(e => [e.nr, e.art, e.text]), [[1, 'notiz', 'Leiste 2,4 m'], [2, 'aufgabe', 'Musterkoffer packen.']]);
});

test('Freigabe-Liste: Laden-Karte fuer Mitarbeiter sichtbar, abhakbar, ohne Quellenstand-Zeile', async () => {
  const { offeneFreigaben, hakeAb, QUELLEN_MITARBEITER } = await import('../lib/freigabe-liste.mjs');
  const privat = privatOrdner();
  fuehreAus(privat, erkenne('Laden: Rolle 4 m für Herrn B. zurücklegen', { jetzt: MO_1015 }), { jetzt: MO_1015 });
  fuehreAus(privat, erkenne('Notiz: privat', { jetzt: MO_1015 }), { jetzt: MO_1015 });
  const ma = offeneFreigaben(privat, MO_1015, { quellen: QUELLEN_MITARBEITER });
  const karten = ma.offen.filter(k => k.quelle === 'laden');
  assert.equal(karten.length, 1);
  assert.equal(karten[0].zusatz, 'Rolle 4 m für Herrn B. zurücklegen');
  assert.equal(karten[0].abhakbar, true);
  assert.ok(!JSON.stringify(ma).includes('privat"'), 'private Notiz erscheint nie');
  assert.ok(!ma.quellen.some(q => q.name === 'Notizen an den Laden'));
  hakeAb(privat, { nummer: karten[0].nummer, status: 'erledigt', jetzt: MO_1015, quellen: QUELLEN_MITARBEITER, von: 'test' });
  assert.equal(offeneFreigaben(privat, MO_1015, { quellen: QUELLEN_MITARBEITER }).offen.filter(k => k.quelle === 'laden').length, 0);
});
