import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leseAusgang, haengeAn, pruefeEingabe, leseAbsender, postausgangPfad, PostausgangFehler, MAX_ZEICHEN } from '../lib/dolmetscher-postausgang.mjs';
import { dauerschleife, postAbarbeiten, verarbeite, zustandPfad, protokollPfad, verarbeitePost } from '../scripts/whatsapp-dolmetscher.mjs';
import { rollenAus, leererZustand } from '../lib/whatsapp-dolmetscher.mjs';

// Nachrichten aus dem Control Center an den Abholer: nur erfundene Namen und Nummern, nie echtes Netz.
const PAUL = '4915100000001', LENA = '4915100000002', KADIR = '4915700000003', TEST = '4915100000099';
const absenderDaten = {
  verkaeufer: [{ name: 'Paul', whatsapp: '0151 00000001' }, { name: 'Lena', whatsapp: '+49 151 00000002' }, { name: 'Ohne Nummer' }],
  abholer: { name: 'Kadir', whatsapp: '0157 00000003' },
};
const JETZT = Date.parse('2026-12-14T09:00:00Z');
const zeit = min => new Date(JETZT - min * 60_000).toISOString();
const zugang = { token: 'GEHEIMTOKEN', phoneNumberId: 'P1' };

function privatMit(absender = absenderDaten) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'dolmetscher-post-'));
  fs.mkdirSync(path.join(privat, 'lieferanten'));
  fs.writeFileSync(path.join(privat, 'lieferanten', 'stammdaten.json'), JSON.stringify({ absender }));
  return privat;
}
function metaAttrappe() {
  const gesendet = []; let n = 0;
  const fetchFn = async (url, init) => {
    const b = JSON.parse(init.body);
    gesendet.push({ an: b.to, typ: b.type, text: b.text?.body, vorlage: b.template?.name });
    return { ok: true, status: 200, json: async () => ({ messages: [{ id: `wamid.out${++n}` }] }) };
  };
  return { fetchFn, gesendet };
}
const uebersetzenAttrappe = async (art, text) => (art === 'auftrag'
  ? { ok: true, de: `Bitte: ${text}`, tr: `Lütfen: ${text}`, ki: 'claude', fehler: [] }
  : { ok: true, de: `DE: ${text}`, sprache: 'tr', ki: 'claude', fehler: [] });
const post = (id, text = 'hol morgen 2 Rollen', von = 'Paul', min = 1) => ({ id, zeit: zeit(min), von, text, benutzer: 'Test' });
const protokoll = privat => fs.readFileSync(protokollPfad(privat), 'utf8').trim().split('\n').map(JSON.parse);

test('Eingabe: ohne Absender, ohne Text, zu lang, fremder Absender und kaputte ID werden abgewiesen', () => {
  const namen = ['Paul', 'Lena'];
  const gut = { id: 'abcd-1234-efgh', von: ' paul ', text: '  Bitte  morgen\n\n\n\nholen  ' };
  assert.deepEqual(pruefeEingabe(gut, namen), { id: 'abcd-1234-efgh', von: 'Paul', text: 'Bitte morgen\n\nholen' });
  const fehler = eingabe => { try { pruefeEingabe(eingabe, namen); } catch (e) { assert.ok(e instanceof PostausgangFehler); return e; } assert.fail('kein Fehler'); };
  assert.match(fehler({ ...gut, von: '' }).message, /von wem/);
  assert.match(fehler({ ...gut, von: 'Fremder' }).message, /kenne ich nicht/);
  assert.match(fehler({ ...gut, text: '   ' }).message, /Nachricht schreiben/);
  assert.match(fehler({ ...gut, text: 'x'.repeat(MAX_ZEICHEN + 1) }).message, /zu lang/);
  assert.equal(pruefeEingabe({ ...gut, text: 'x'.repeat(MAX_ZEICHEN) }, namen).text.length, MAX_ZEICHEN);
  assert.match(fehler({ ...gut, id: 'kurz' }).message, /veraltet/);
  assert.equal(fehler({ ...gut, id: 'kurz' }).status, 400);
});

test('Absender: nur Verkaeufer mit WhatsApp-Nummer, Rufname des Abholers, Testbetrieb erkennbar; fehlende Stammdaten sind ein Satz', () => {
  const privat = privatMit();
  const a = leseAbsender(path.join(privat, 'lieferanten', 'stammdaten.json'));
  assert.deepEqual(a.namen, ['Paul', 'Lena']);
  assert.equal(a.rufname, 'Kadir'); assert.equal(a.test, false);
  const t = privatMit({ ...absenderDaten, dolmetscherTest: { abholer: { name: 'Test', whatsapp: '0151 00000099' } } });
  assert.equal(leseAbsender(path.join(t, 'lieferanten', 'stammdaten.json')).test, true);
  assert.throws(() => leseAbsender(path.join(privat, 'gibtsnicht.json')), /Stammdaten mit den Absendern fehlen/);
  fs.writeFileSync(path.join(privat, 'kaputt.json'), '{kaputt');
  assert.throws(() => leseAbsender(path.join(privat, 'kaputt.json')), /beschädigt/);
  const ohneAbholer = privatMit({ verkaeufer: absenderDaten.verkaeufer });
  assert.throws(() => leseAbsender(path.join(ohneAbholer, 'lieferanten', 'stammdaten.json')), /kein Name hinterlegt/);
});

test('Postausgang: fehlende Datei ist leer, nicht lesbare Datei bricht ab, kaputte Zeile wird gezaehlt und nie weggeraeumt', () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'dolmetscher-post-'));
  const datei = postausgangPfad(privat);
  assert.deepEqual(leseAusgang(datei), { eintraege: [], unlesbar: 0 });
  haengeAn(datei, post('id-0000001'), JETZT);
  fs.appendFileSync(datei, '{kaputt\n');
  haengeAn(datei, post('id-0000002'), JETZT);
  const r = leseAusgang(datei);
  assert.equal(r.eintraege.length, 2); assert.equal(r.unlesbar, 1);
  // "Lesefehler ist nicht leer": hier ist der Pfad ein Ordner.
  const ordner = path.join(privat, 'ordner'); fs.mkdirSync(ordner);
  assert.throws(() => leseAusgang(ordner), PostausgangFehler);
  // Aufraeumen: bei einer kaputten Zeile bleibt die Datei, wie sie ist, auch wenn sie gross ist.
  const gross = path.join(privat, 'gross.jsonl');
  fs.writeFileSync(gross, `{kaputt\n${JSON.stringify({ ...post('id-alt00001', 'x'.repeat(400)), zeit: zeit(60 * 24 * 30) })}\n`.repeat(300));
  const vorher = fs.readFileSync(gross, 'utf8');
  haengeAn(gross, post('id-neu00001'), JETZT);
  assert.ok(fs.readFileSync(gross, 'utf8').startsWith(vorher));
  // Ganz lesbar und gross: Alte Zeilen fallen weg, neue bleiben.
  const sauber = path.join(privat, 'sauber.jsonl');
  fs.writeFileSync(sauber, `${JSON.stringify({ ...post('id-alt00001', 'x'.repeat(400)), zeit: zeit(60 * 24 * 30) })}\n`.repeat(600));
  haengeAn(sauber, post('id-neu00002'), JETZT);
  assert.deepEqual(leseAusgang(sauber).eintraege.map(e => e.id), ['id-neu00002']);
});

test('Dienst: Nachricht aus dem Postausgang geht gekuerzt an den Abholer, genau einmal, ohne WhatsApp an den Absender', async () => {
  const privat = privatMit();
  haengeAn(postausgangPfad(privat), post('id-post0001', 'hol morgen 2 Rollen für #1290'), JETZT);
  const meta = metaAttrappe(); const log = [];
  const gemeldet = [];
  const lauf = () => postAbarbeiten({ privat, zugang, fetchFn: meta.fetchFn, uebersetzen: uebersetzenAttrappe, log: x => log.push(x), jetzt: () => JETZT, melde: (...a) => gemeldet.push(a) });
  assert.equal(await lauf(), 1);
  // Kein Fenster offen: Vorlage; nur der Abholer bekommt etwas (keine Bestaetigung an Paul).
  assert.deepEqual(meta.gesendet.map(g => [g.an, g.typ, g.vorlage]), [[KADIR, 'template', 'laden_auftrag_tr']]);
  const p = protokoll(privat);
  assert.equal(p.length, 1); assert.equal(p[0].art, 'auftrag'); assert.equal(p[0].ok, true);
  assert.equal(p[0].postId, 'id-post0001'); assert.equal(p[0].von, 'Paul'); assert.match(p[0].de, /Bitte: hol morgen 2 Rollen/);
  // Zweiter Durchgang (Neustart, naechster Takt): nichts mehr, nichts doppelt.
  assert.equal(await lauf(), 0);
  assert.equal(meta.gesendet.length, 1); assert.equal(protokoll(privat).length, 1);
  assert.doesNotMatch(fs.readFileSync(protokollPfad(privat), 'utf8'), /GEHEIMTOKEN/);
  assert.deepEqual(gemeldet, []);
  // Zustand merkt den Auftrag samt postId, damit die Antwort dem richtigen Absender zugeordnet wird.
  const z = JSON.parse(fs.readFileSync(zustandPfad(privat), 'utf8'));
  assert.equal(z.auftraege[0].postId, 'id-post0001'); assert.equal(z.auftraege[0].verkaeufer, 'Paul');
});

test('Dienst: Antwort des Abholers geht an genau den gewaehlten Absender und traegt die postId ins Protokoll', async () => {
  const rollen = rollenAus(absenderDaten);
  const zustand = leererZustand();
  const meta = metaAttrappe();
  const e1 = await verarbeitePost(post('id-post0002', 'ruf an', 'Lena'), { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: JETZT });
  assert.equal(e1.ok, true); assert.equal(e1.postId, 'id-post0002');
  // Zweiter Auftrag von Paul, danach antwortet Kadir mit Zitat auf den ersten: Lena bekommt die Antwort.
  const e2 = await verarbeitePost(post('id-post0003', 'bring es', 'Paul'), { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: JETZT + 1000 });
  assert.equal(e2.ok, true);
  const zitat = zustand.auftraege.find(a => a.postId === 'id-post0002').gesendetId;
  const antwort = { id: 'm1', von: KADIR, zeit: JETZT + 60_000, typ: 'text', text: 'tamam yarin', zitiert: zitat };
  const e3 = await verarbeite(antwort, { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: JETZT + 60_000 });
  assert.equal(e3.art, 'antwort'); assert.equal(e3.an, 'Lena'); assert.equal(e3.postId, 'id-post0002'); assert.equal(e3.de, 'DE: tamam yarin');
  assert.equal(meta.gesendet.at(-1).an, LENA);
  // Ohne Zitat gilt der juengste Auftrag.
  const e4 = await verarbeite({ ...antwort, id: 'm2', zitiert: null }, { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: JETZT + 120_000 });
  assert.equal(e4.an, 'Paul'); assert.equal(e4.postId, 'id-post0003');
});

test('Dienst: Rueckstau aelter als 15 Minuten wird nie gesendet, steht aber mit Grund im Protokoll', async () => {
  const privat = privatMit();
  haengeAn(postausgangPfad(privat), post('id-alt00001', 'hol das', 'Paul', 20), JETZT);
  const meta = metaAttrappe(); const gemeldet = [];
  assert.equal(await postAbarbeiten({ privat, zugang, fetchFn: meta.fetchFn, uebersetzen: uebersetzenAttrappe, log() {}, jetzt: () => JETZT, melde: (...a) => gemeldet.push(a) }), 1);
  assert.equal(meta.gesendet.length, 0);
  const p = protokoll(privat);
  assert.equal(p[0].ok, false); assert.match(p[0].fehler[0], /zu alt/); assert.equal(p[0].postId, 'id-alt00001');
  assert.equal(gemeldet.length, 1);
});

test('Dienst: unbekannter Absender, Abholer ohne Nummer und gestoerte KI senden nichts', async () => {
  const privat = privatMit();
  haengeAn(postausgangPfad(privat), post('id-fremd001', 'hol das', 'Fremder'), JETZT);
  haengeAn(postausgangPfad(privat), post('id-ki000001', 'hol das', 'Paul'), JETZT);
  const meta = metaAttrappe();
  const ki = async () => ({ ok: false, fehler: ['claude: x', 'gemini: y'] });
  await postAbarbeiten({ privat, zugang, fetchFn: meta.fetchFn, uebersetzen: ki, log() {}, jetzt: () => JETZT, melde() {} });
  assert.equal(meta.gesendet.length, 0, 'auch keine Meldung per WhatsApp an Paul');
  const p = protokoll(privat);
  assert.deepEqual(p.map(x => [x.postId, x.ok]), [['id-fremd001', false], ['id-ki000001', false]]);
  assert.match(p[0].fehler[0], /nicht in den Stammdaten/);
  const ohne = rollenAus({ verkaeufer: absenderDaten.verkaeufer, abholer: { name: 'Kadir' } });
  const e = await verarbeitePost(post('id-ohnenr001'), { zugang, zustand: leererZustand(), rollen: ohne, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: JETZT });
  assert.equal(e.ok, false); assert.match(e.fehler[0], /ohne WhatsApp-Nummer/); assert.equal(meta.gesendet.length, 0);
});

test('Dienst: im Testbetrieb geht die Nachricht nur an den Testempfaenger', async () => {
  const privat = privatMit({ ...absenderDaten, dolmetscherTest: { abholer: { name: 'Test', whatsapp: '0151 00000099' } } });
  haengeAn(postausgangPfad(privat), post('id-test00001'), JETZT);
  const meta = metaAttrappe();
  await postAbarbeiten({ privat, zugang, fetchFn: meta.fetchFn, uebersetzen: uebersetzenAttrappe, log() {}, jetzt: () => JETZT, melde() {} });
  assert.deepEqual(meta.gesendet.map(g => g.an), [TEST]);
});

test('Dienst: kaputter Postausgang bricht ab statt als leer zu gelten', async () => {
  const privat = privatMit();
  fs.mkdirSync(postausgangPfad(privat), { recursive: true });
  await assert.rejects(() => postAbarbeiten({ privat, zugang, fetchFn: metaAttrappe().fetchFn, uebersetzen: uebersetzenAttrappe, log() {}, jetzt: () => JETZT, melde() {} }), PostausgangFehler);
});

test('Stoppen: die laufende Nachricht geht noch raus, die naechste bleibt fuer den neuen Prozess liegen', async () => {
  const privat = privatMit();
  fs.mkdirSync(path.join(privat, 'whatsapp'), { recursive: true });
  fs.writeFileSync(path.join(privat, 'whatsapp', 'zugang.json'), JSON.stringify({ ...zugang, appSecret: 'GEHEIM', eingang: { url: 'https://eingang.example', schluessel: 'S' } }));
  const datei = postausgangPfad(privat);
  haengeAn(datei, post('id-0000001', 'hol morgen 2 Rollen', 'Paul', 3), JETZT);
  haengeAn(datei, post('id-0000002', 'hol morgen 3 Rollen', 'Paul', 2), JETZT);
  const meta = metaAttrappe();
  const stopp = new AbortController();
  const abrufe = [];
  const fetchFn = async (url, init) => {
    if (!String(url).startsWith('https://eingang.example')) return meta.fetchFn(url, init);
    abrufe.push(url);
    return { ok: true, status: 200, json: async () => ({ ereignisse: [] }) };
  };
  // Das Signal kommt mitten in der Uebersetzung der ersten Nachricht.
  const uebersetzen = async (...a) => { stopp.abort(); return uebersetzenAttrappe(...a); };
  const optionen = { privat, uebersetzen, fetchFn, jetzt: () => JETZT, log: () => {}, melde: () => {} };
  await dauerschleife({ ...optionen, signal: stopp.signal });
  assert.equal(meta.gesendet.length, 1);
  assert.deepEqual(abrufe, [], 'nach dem Stoppsignal beginnt kein neuer Abruf');
  assert.deepEqual(protokoll(privat).map(e => [e.postId, e.ok]), [['id-0000001', true]]);
  assert.equal(await postAbarbeiten({ ...optionen, zugang, uebersetzen: uebersetzenAttrappe }), 1);
  assert.deepEqual(protokoll(privat).map(e => e.postId), ['id-0000001', 'id-0000002']);
});
