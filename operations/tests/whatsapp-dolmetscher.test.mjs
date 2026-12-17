import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  signaturGueltig, nachrichtenAus, rollenAus, auftragstext, einordnen, pruefeAuftrag, pruefeAntwort, jsonAus,
  uebersetze, textAnAbholer, vorlageAuftragParams, textAnVerkaeufer, leererZustand, aufraeumen, fensterOffen, VORLAGEN,
} from '../lib/whatsapp-dolmetscher.mjs';
import { verarbeite, abrufen, zustandPfad, protokollPfad } from '../scripts/whatsapp-dolmetscher.mjs';
import worker, { signaturOk, absender } from '../whatsapp-eingang/worker.mjs';

const SECRET = 'testgeheimnis';
const sig = roh => `sha256=${crypto.createHmac('sha256', SECRET).update(roh).digest('hex')}`;
const PAUL = '4915100000001', LENA = '4915100000002', KADIR = '4915700000003', KUNDE = '4917600000009';
const absenderDaten = {
  verkaeufer: [{ name: 'Paul', whatsapp: '0151 00000001' }, { name: 'Lena', whatsapp: '+49 151 00000002' }],
  abholer: { name: 'Kadir', whatsapp: '0157 00000003' },
};
const rollen = rollenAus(absenderDaten);
const webhook = (von, text, mehr = {}) => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'P1' }, contacts: [{ wa_id: von, profile: { name: 'X' } }],
    messages: [{ id: `wamid.${von}.${text}`, from: von, timestamp: '1765180800', type: 'text', text: { body: text }, ...mehr }] } }] }],
});

test('Signatur: nur der unveraenderte Rohtext mit dem App-Secret gilt', async () => {
  const roh = JSON.stringify(webhook(PAUL, 'Kadir, hallo'));
  assert.equal(signaturGueltig(roh, sig(roh), SECRET), true);
  assert.equal(signaturGueltig(`${roh} `, sig(roh), SECRET), false);
  assert.equal(signaturGueltig(roh, sig(roh), 'anderes'), false);
  assert.equal(signaturGueltig(roh, 'sha256=kaputt', SECRET), false);
  assert.equal(signaturGueltig(roh, null, SECRET), false);
  // Der Worker rechnet mit WebCrypto dasselbe.
  assert.equal(await signaturOk(roh, sig(roh), SECRET), true);
  assert.equal(await signaturOk(roh, sig('x'), SECRET), false);
});

test('Erkennen: nur Nachrichten, die mit dem Rufnamen beginnen', () => {
  assert.equal(auftragstext('Kadir, hol morgen 2 Rollen', 'Kadir'), 'hol morgen 2 Rollen');
  assert.equal(auftragstext('kadir: bitte zu Lager', 'Kadir'), 'bitte zu Lager');
  assert.equal(auftragstext('Kadır hol das', 'Kadir'), 'hol das');
  assert.equal(auftragstext('Kadirs Auto ist kaputt', 'Kadir'), null);
  assert.equal(auftragstext('Hallo Kadir', 'Kadir'), null);
  assert.equal(auftragstext('Kadir', 'Kadir'), null);
  assert.equal(auftragstext('Kadir, hol', null), null);
});

test('Einordnen: Verkaeufer mit Rufnamen = Auftrag, Abholer nur mit offenem Auftrag, Fremde nie', () => {
  const jetzt = 1765180800000;
  assert.equal(einordnen({ von: PAUL, typ: 'text', text: 'Kadir, hol 2 Rollen' }, { rollen, jetzt }).art, 'auftrag');
  assert.equal(einordnen({ von: PAUL, typ: 'text', text: 'Wann kommt die Ware?' }, { rollen, jetzt }).art, 'ignorieren');
  assert.equal(einordnen({ von: KUNDE, typ: 'text', text: 'Kadir, hallo' }, { rollen, jetzt }).art, 'ignorieren');
  assert.equal(einordnen({ von: KADIR, typ: 'text', text: 'tamam' }, { rollen, auftraege: [], jetzt }).art, 'ignorieren');
  const alt = { abholer: KADIR, verkaeufer: 'Lena', gesendetId: 'w1', zeit: jetzt - 3 * 864e5 };
  const neu = { abholer: KADIR, verkaeufer: 'Paul', gesendetId: 'w2', zeit: jetzt - 3600e3 };
  assert.equal(einordnen({ von: KADIR, typ: 'text', text: 'tamam' }, { rollen, auftraege: [alt], jetzt }).art, 'ignorieren');
  assert.equal(einordnen({ von: KADIR, typ: 'text', text: 'tamam' }, { rollen, auftraege: [alt, neu], jetzt }).auftrag.verkaeufer, 'Paul');
  // Zitiert Kadir eine Nachricht, gilt genau dieser Auftrag - auch wenn er aelter ist.
  assert.equal(einordnen({ von: KADIR, typ: 'text', text: 'tamam', zitiert: 'w1' }, { rollen, auftraege: [alt, neu], jetzt }).auftrag.verkaeufer, 'Lena');
});

test('Testbetrieb: dolmetscherTest lenkt den Auftrag an den Testempfaenger', () => {
  const r = rollenAus({ ...absenderDaten, dolmetscherTest: { abholer: { name: 'Test', whatsapp: '0151 00000001' } } });
  assert.equal(r.abholer.nummer, PAUL);
  assert.equal(r.rufname, 'Kadir');
  // Derselbe Mensch als Verkaeufer und Testempfaenger: mit Rufnamen Auftrag, ohne Rufnamen Antwort.
  const auftraege = [{ abholer: PAUL, verkaeufer: 'Paul', verkaeuferNummer: PAUL, gesendetId: 'w9', zeit: 1 }];
  assert.equal(einordnen({ von: PAUL, typ: 'text', text: 'Kadir, hol' }, { rollen: r, auftraege, jetzt: 2 }).art, 'auftrag');
  assert.equal(einordnen({ von: PAUL, typ: 'text', text: 'tamam' }, { rollen: r, auftraege, jetzt: 2 }).art, 'antwort');
});

test('Webhook lesen: Texte, Zitat, fremde Nummer der Firma faellt weg', () => {
  const n = nachrichtenAus(webhook(KADIR, 'tamam', { context: { id: 'w1' } }), 'P1');
  assert.deepEqual(n.map(x => [x.von, x.text, x.zitiert, x.zeit]), [[KADIR, 'tamam', 'w1', 1765180800000]]);
  assert.equal(nachrichtenAus(webhook(KADIR, 'x'), 'ANDERE').length, 0);
  assert.equal(nachrichtenAus({ entry: [{ changes: [{ field: 'statuses', value: {} }] }] }).length, 0);
  assert.deepEqual(absender(webhook(KADIR, 'x')), [KADIR]);
});

test('Pruefung der KI: Zahlen und Auftragsnummern muessen erhalten bleiben', () => {
  const o = 'hol morgen 2 Rollen Sprint für #1290';
  assert.equal(pruefeAuftrag(o, { de: 'Bitte 2 Rollen Sprint holen, für #1290.', tr: 'Lütfen 2 rulo Sprint al, #1290 için.' }).ok, true);
  assert.match(pruefeAuftrag(o, { de: 'Bitte Rollen holen.', tr: 'Lütfen al, #1290.' }).fehler.join(), /Zahl fehlt: 2/);
  assert.equal(pruefeAuftrag(o, { de: 'x 2 #1290', tr: 'x 2 #1290' }).ok, false);
  assert.equal(pruefeAuftrag(o, null).ok, false);
  assert.equal(pruefeAntwort('9da alirim', { de: 'Ich hole es um 9 ab.', sprache: 'tr' }).ok, true);
  assert.equal(pruefeAntwort('9da', { de: 'ok', sprache: 'xx' }).sprache, 'andere');
  assert.deepEqual(jsonAus('```json\n{"de":"a"}\n```'), { de: 'a' });
  assert.equal(jsonAus('kein json'), null);
});

test('Uebersetzen: Rueckfall auf die zweite KI bei Fehler oder ungueltigem Ergebnis', async () => {
  const kaputt = async () => { throw new Error('Zeitlimit'); };
  const ohneZahl = async () => '{"de":"Bitte holen.","tr":"Lütfen al."}';
  const gut = async () => '{"de":"Bitte 2 Rollen holen.","tr":"Lütfen 2 rulo al."}';
  const r = await uebersetze('auftrag', 'hol 2 Rollen', { ki: [['claude', kaputt], ['gemini', gut]] });
  assert.equal(r.ok, true); assert.equal(r.ki, 'gemini'); assert.match(r.fehler[0], /Zeitlimit/);
  const r2 = await uebersetze('auftrag', 'hol 2 Rollen', { ki: [['claude', ohneZahl], ['gemini', ohneZahl]] });
  assert.equal(r2.ok, false); assert.equal(r2.fehler.length, 2);
});

test('Pruefung: Auftragsnummer mit oder ohne # gilt als erhalten, fehlende Zahl nicht', () => {
  assert.deepEqual(pruefeAuftrag('hol 2 Rollen fuer Auftrag 1290', { de: 'Bitte 2 Rollen fuer #1290 holen.', tr: 'Luetfen #1290 icin 2 rulo al.' }).fehler, []);
  assert.deepEqual(pruefeAuftrag('hol 2 Rollen fuer #1290', { de: 'Bitte 2 Rollen fuer 1290 holen.', tr: 'Luetfen 1290 icin 2 rulo al.' }).fehler, []);
  assert.match(pruefeAuftrag('hol 2 Rollen fuer #1290', { de: 'Bitte 2 Rollen holen.', tr: 'Luetfen 2 rulo al.' }).fehler.join(), /1290/);
});

test('Texte: nur Tuerkisch an den Abholer, Absender genannt; Vorlagenparameter einzeilig und passend zur Vorlage', () => {
  const d = { abholerName: 'Kadir', verkaeufer: 'Paul', de: 'Bitte 2 Rollen holen.', tr: 'Lütfen 2 rulo al.' };
  const t = textAnAbholer(d);
  assert.doesNotMatch(t, /Danke|Nachricht von|Bitte 2 Rollen/); assert.match(t, /Paul'dan mesaj/); assert.match(t, /Teşekkürler!/);
  const p = vorlageAuftragParams({ ...d, de: 'a\nb' });
  assert.equal(p.length, 3); assert.ok(p.every(x => !/\n/.test(x)));
  assert.equal(VORLAGEN.laden_auftrag_tr.beispiel.length, 3);
  assert.equal(Math.max(...VORLAGEN.laden_auftrag_tr.text.match(/\{\{(\d)\}\}/g).map(x => Number(x[2]))), 3);
  const ph = VORLAGEN.laden_auftrag_tr.text.match(/\{\{\d\}\}/g); assert.equal(new Set(ph).size, ph.length);
  assert.match(textAnVerkaeufer({ abholerName: 'Kadir', de: 'Ok, um 9.', sprache: 'tr', original: 'tamam 9da' }), /aus dem Türkisch übersetzt[\s\S]*Original: tamam 9da/);
  assert.doesNotMatch(textAnVerkaeufer({ abholerName: 'Kadir', de: 'Ok', sprache: 'de', original: 'ok' }), /Original/);
});

test('Zustand: Fenster 24 h, Aufraeumen nach 7 Tagen', () => {
  const jetzt = 10 * 864e5;
  const z = { ...leererZustand(), fenster: { a: jetzt - 3600e3, b: jetzt - 25 * 3600e3 }, verarbeitet: { x: jetzt - 8 * 864e5, y: jetzt }, auftraege: [{ zeit: jetzt - 8 * 864e5 }, { zeit: jetzt }] };
  assert.equal(fensterOffen(z, 'a', jetzt), true); assert.equal(fensterOffen(z, 'b', jetzt), false); assert.equal(fensterOffen(z, 'c', jetzt), false);
  aufraeumen(z, jetzt);
  assert.deepEqual(Object.keys(z.verarbeitet), ['y']); assert.equal(z.auftraege.length, 1);
});

/** Meta-Attrappe: merkt sich alle Sendungen; freie Texte an Nummern in `zu` scheitern mit 131047. */
function metaAttrappe({ zu = [] } = {}) {
  const gesendet = []; let n = 0;
  const fetchFn = async (url, init) => {
    const b = JSON.parse(init.body);
    if (b.type === 'text' && zu.includes(b.to)) return { ok: false, status: 400, json: async () => ({ error: { code: 131047, message: 'Re-engagement message' } }) };
    gesendet.push({ an: b.to, typ: b.type, text: b.text?.body, vorlage: b.template?.name, params: b.template?.components?.[0]?.parameters?.map(p => p.text) });
    return { ok: true, status: 200, json: async () => ({ messages: [{ id: `wamid.out${++n}` }] }) };
  };
  return { fetchFn, gesendet };
}
const zugang = { token: 'GEHEIMTOKEN', phoneNumberId: 'P1' };
const uebersetzenAttrappe = async (art, text) => (art === 'auftrag'
  ? { ok: true, de: `Bitte: ${text}`, tr: `Lütfen: ${text}`, ki: 'claude', fehler: [] }
  : { ok: true, de: `DE: ${text}`, sprache: 'tr', ki: 'claude', fehler: [] });

test('Ablauf: Auftrag an Kadir (Vorlage ohne Fenster), Bestaetigung an den Verkaeufer, Antwort zurueck als freier Text', async () => {
  const jetzt = 1765180800000;
  const zustand = leererZustand();
  const meta = metaAttrappe();
  const auftrag = nachrichtenAus(webhook(PAUL, 'Kadir, hol 2 Rollen für #1290'))[0];
  const e1 = await verarbeite(auftrag, { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt });
  assert.equal(e1.ok, true); assert.equal(e1.weg, 'vorlage');
  assert.deepEqual(meta.gesendet.map(g => [g.an, g.typ, g.vorlage]), [[KADIR, 'template', 'laden_auftrag_tr'], [PAUL, 'text', undefined]]);
  assert.equal(meta.gesendet[0].params[1], 'Paul');
  assert.match(meta.gesendet[1].text, /An Kadir gesendet/); assert.match(meta.gesendet[1].text, /Merhaba Kadir[\s\S]*Teşekkürler![\s\S]*Auf Deutsch/);
  // Kadir antwortet: Fenster zu Paul ist offen (er hat gerade geschrieben) -> freier Text.
  const antwort = nachrichtenAus(webhook(KADIR, 'tamam yarin'))[0];
  const e2 = await verarbeite(antwort, { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: jetzt + 60e3 });
  assert.equal(e2.ok, true); assert.equal(e2.an, 'Paul'); assert.equal(e2.weg, 'text');
  assert.equal(meta.gesendet[2].an, PAUL); assert.match(meta.gesendet[2].text, /DE: tamam yarin/);
  // Zweiter Auftrag: jetzt ist Kadirs Fenster offen -> freier Text statt Vorlage.
  const e3 = await verarbeite(nachrichtenAus(webhook(LENA, 'Kadir, ruf an'))[0], { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: jetzt + 120e3 });
  assert.equal(e3.weg, 'text'); assert.equal(meta.gesendet[3].an, KADIR); assert.match(meta.gesendet[3].text, /Lena'dan mesaj/);
});

test('Ablauf: Meta-Fehler 131047 faellt auf die Vorlage zurueck; Kunden bleiben unberuehrt', async () => {
  const zustand = leererZustand();
  zustand.fenster[KADIR] = 1765180800000; // Fenster scheinbar offen, Meta sieht es anders
  const meta = metaAttrappe({ zu: [KADIR] });
  const e = await verarbeite(nachrichtenAus(webhook(PAUL, 'Kadir, hol 2'))[0], { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: 1765180800000 + 60e3 });
  assert.equal(e.ok, true); assert.equal(e.weg, 'vorlage'); assert.equal(meta.gesendet[0].vorlage, 'laden_auftrag_tr');
  const vorher = meta.gesendet.length;
  const k = await verarbeite(nachrichtenAus(webhook(KUNDE, 'Kadir, haben Sie offen?'))[0], { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn });
  assert.equal(k.art, 'ignoriert'); assert.equal(meta.gesendet.length, vorher);
});

test('Ablauf: KI gestoert -> nichts an Kadir, Hinweis an den Verkaeufer; Sprachnachricht -> Hinweis', async () => {
  const zustand = leererZustand();
  const meta = metaAttrappe();
  const e = await verarbeite(nachrichtenAus(webhook(PAUL, 'Kadir, hol 2'))[0], { zugang, zustand, rollen, uebersetzen: async () => ({ ok: false, fehler: ['claude: x', 'gemini: y'] }), fetchFn: meta.fetchFn, jetzt: 1765180800000 });
  assert.equal(e.ok, false); assert.deepEqual(meta.gesendet.map(g => g.an), [PAUL]); assert.match(meta.gesendet[0].text, /NICHT an Kadir/);
  zustand.auftraege.push({ abholer: KADIR, verkaeufer: 'Paul', verkaeuferNummer: PAUL, gesendetId: 'w1', zeit: 1765180800000 });
  const sprach = { id: 'm2', von: KADIR, zeit: 1765180800000, typ: 'audio', text: null, zitiert: null };
  const s = await verarbeite(sprach, { zugang, zustand, rollen, uebersetzen: uebersetzenAttrappe, fetchFn: meta.fetchFn, jetzt: 1765180800000 + 1000 });
  assert.equal(s.ok, true); assert.match(meta.gesendet.at(-1).text, /Sprachnachricht/);
});

test('Reaktion des Abholers: geht an den Verkaeufer des Bezugsauftrags, ohne Fenster nichts; entfernt, System, unsupported loesen nichts aus', async () => {
  const jetzt = 1765180800000;
  const zustand = leererZustand();
  // Lena beauftragt um 10:00, Paul um 10:05; beide haben ein offenes Fenster.
  zustand.auftraege.push({ abholer: KADIR, verkaeufer: 'Lena', verkaeuferNummer: LENA, gesendetId: 'wL', zeit: jetzt - 10 * 60e3 });
  zustand.auftraege.push({ abholer: KADIR, verkaeufer: 'Paul', verkaeuferNummer: PAUL, gesendetId: 'wP', zeit: jetzt - 5 * 60e3 });
  zustand.fenster[LENA] = jetzt - 10 * 60e3;
  const meta = metaAttrappe();
  const opt = { zugang, zustand, rollen, uebersetzen: async () => { throw new Error('keine KI fuer Reaktionen'); }, fetchFn: meta.fetchFn, jetzt };
  const reaktion = (id, message_id, emoji) => nachrichtenAus(webhook(KADIR, id, { id, type: 'reaction', reaction: { message_id, emoji } }))[0];

  const r = reaktion('r1', 'wL', '👍');
  assert.deepEqual([r.typ, r.text, r.zitiert], ['reaction', '👍', 'wL']);
  const e = await verarbeite(r, opt);
  assert.equal(e.ok, true); assert.equal(e.an, 'Lena');
  assert.deepEqual(meta.gesendet, [{ an: LENA, typ: 'text', text: 'Kadir hat mit 👍 reagiert.', vorlage: undefined, params: undefined }]);

  // Pauls Fenster ist zu: keine Vorlage fuer einen Daumen, nur im Protokoll.
  const p = await verarbeite(reaktion('r2', 'wP', '👍'), opt);
  assert.equal(p.an, 'Paul'); assert.equal(p.weg, null); assert.equal(meta.gesendet.length, 1);

  // Entfernte Reaktion, unbekannte Bezugsnachricht, System- und unsupported-Ereignisse: nichts.
  assert.equal((await verarbeite(reaktion('r3', 'wL', ''), opt)).art, 'ignoriert');
  assert.equal((await verarbeite(reaktion('r4', 'unbekannt', '👍'), opt)).art, 'ignoriert');
  for (const typ of ['system', 'unsupported']) {
    assert.equal((await verarbeite({ id: `s-${typ}`, von: KADIR, zeit: jetzt, typ, text: null, zitiert: null }, opt)).art, 'ignoriert');
  }
  assert.equal(meta.gesendet.length, 1);
  assert.doesNotMatch(meta.gesendet.map(g => g.text).join(), /Sprachnachricht/);
});

test('Abruf: Signatur ungueltig wird verworfen, jede Nachricht nur einmal, quittiert bis zur hoechsten ID', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'dolmetscher-'));
  fs.mkdirSync(path.join(privat, 'lieferanten'));
  fs.writeFileSync(path.join(privat, 'lieferanten', 'stammdaten.json'), JSON.stringify({ absender: absenderDaten }));
  const gut = JSON.stringify(webhook(PAUL, 'Kadir, hol 2 Rollen'));
  const falsch = JSON.stringify(webhook(PAUL, 'Kadir, hol 9 Rollen'));
  const ereignisse = [{ id: 1, roh: gut, signatur: sig(gut) }, { id: 2, roh: gut, signatur: sig(gut) }, { id: 3, roh: falsch, signatur: sig(gut) }];
  const meta = metaAttrappe();
  const quittiert = [];
  const fetchFn = async (url, init = {}) => {
    if (url.endsWith('/abholen')) return { ok: true, json: async () => ({ ereignisse }) };
    if (url.endsWith('/quittieren')) { quittiert.push(JSON.parse(init.body).bis); return { ok: true, json: async () => ({}) }; }
    return meta.fetchFn(url, init);
  };
  const log = [];
  const z = await abrufen({ privat, zugang: { ...zugang, appSecret: SECRET, eingang: { url: 'https://e.example/', schluessel: 'k' } }, fetchFn, uebersetzen: uebersetzenAttrappe, log: x => log.push(x), jetzt: () => 1765180800000 });
  assert.equal(z, 1);
  assert.deepEqual(quittiert, [3]);
  assert.match(log.join('\n'), /Ereignis 3: Signatur ungültig/);
  assert.equal(meta.gesendet.filter(g => g.an === KADIR).length, 1);
  const prot = fs.readFileSync(protokollPfad(privat), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(prot.length, 1); assert.equal(prot[0].art, 'auftrag');
  assert.equal(JSON.parse(fs.readFileSync(zustandPfad(privat), 'utf8')).auftraege.length, 1);
  assert.doesNotMatch(fs.readFileSync(protokollPfad(privat), 'utf8'), /GEHEIMTOKEN/);
  // Rueckstau: 20 Minuten spaeter abgeholt, geht nichts mehr raus.
  const alt = JSON.stringify(webhook(LENA, 'Kadir, hol 3 Rollen'));
  ereignisse.splice(0, ereignisse.length, { id: 4, roh: alt, signatur: sig(alt) });
  const vorher = meta.gesendet.length;
  assert.equal(await abrufen({ privat, zugang: { ...zugang, appSecret: SECRET, eingang: { url: 'https://e.example/', schluessel: 'k' } }, fetchFn, uebersetzen: uebersetzenAttrappe, log: x => log.push(x), jetzt: () => 1765180800000 + 20 * 60_000 }), 0);
  assert.equal(meta.gesendet.length, vorher);
  assert.match(log.join('\n'), /älter als 15 min/);
});

test('Worker: Pruefaufruf, Signatur, erlaubte und fremde Absender landen in getrennten Tabellen, Abholen nur mit Schluessel', async () => {
  const zeilen = [];
  const DB = { prepare: sql => ({ bind: (...a) => ({ run: async () => { zeilen.push({ sql, a }); }, all: async () => ({ results: [] }) }), all: async () => ({ results: zeilen }) }) };
  const env = { APP_SECRET: SECRET, VERIFY_TOKEN: 'vt', ABHOL_SCHLUESSEL: 'ak', ERLAUBT: `${PAUL},${KADIR}`, DB };
  const r1 = await worker.fetch(new Request('https://w/webhook?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=42'), env);
  assert.equal(r1.status, 200); assert.equal(await r1.text(), '42');
  assert.equal((await worker.fetch(new Request('https://w/webhook?hub.mode=subscribe&hub.verify_token=falsch&hub.challenge=42'), env)).status, 403);
  const post = (body, s = sig(body)) => worker.fetch(new Request('https://w/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': s } }), env);
  const erlaubt = JSON.stringify(webhook(PAUL, 'Kadir, x'));
  const kunde = JSON.stringify(webhook(KUNDE, 'Hallo'));
  assert.equal((await post(erlaubt, sig('anders'))).status, 401);
  assert.equal((await post(erlaubt)).status, 200);
  assert.equal((await post(kunde)).status, 200);
  assert.equal(zeilen.length, 2);
  assert.match(zeilen[0].sql, /INTO ereignisse/);
  assert.match(zeilen[1].sql, /INTO kunden/);
  assert.equal((await worker.fetch(new Request('https://w/kunden'), env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://w/link', { method: 'POST', body: '{}' }), env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://w/abholen'), env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://w/abholen', { headers: { authorization: 'Bearer ak' } }), env)).status, 200);
});
