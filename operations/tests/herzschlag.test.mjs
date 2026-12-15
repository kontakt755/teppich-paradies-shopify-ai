import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker, { bewerte, lauf, STILL_MS, ERINNERUNG_MS, PING_SCHREIB_MS, behandlePing, gleichZeitkonstant } from '../herzschlag-worker/worker.mjs';
import { pruefeAbholer, pruefeDashboard, leseZugang, main } from '../scripts/herzschlag.mjs';
import { findeKvId, toml } from '../scripts/herzschlag-worker-einrichten.mjs';
import { liesStatus } from '../lib/routinen.mjs';

const MIN = 60_000;
const T0 = Date.parse('2026-12-08T10:00:00Z'); // 11:00 Berlin
const OK = { abholer: 'ok', dashboard: 'ok' };
const ping = (zeit, teile = OK) => ({ zeit, teile });
const leer = { alarm: null, teilSeit: {} };

// --- Worker-Logik ---

test('frischer Ping, alles ok: keine Nachricht, kein neuer Zustand', () => {
  const r = bewerte({ letzter: ping(T0), zustand: leer, jetzt: T0 + 2 * MIN });
  assert.equal(r.nachricht, null);
  assert.deepEqual(r.neuerZustand, leer);
});

test('noch nie ein Ping: keine Nachricht', () => {
  assert.equal(bewerte({ letzter: null, zustand: null, jetzt: T0 }).nachricht, null);
});

test('genau 15 Minuten still: noch kein Alarm; 16 Minuten: einmal Alarm mit Uhrzeit', () => {
  assert.equal(bewerte({ letzter: ping(T0), zustand: leer, jetzt: T0 + STILL_MS }).nachricht, null);
  const r = bewerte({ letzter: ping(T0), zustand: leer, jetzt: T0 + 16 * MIN });
  assert.match(r.nachricht, /^Mac antwortet seit 11:00 nicht \(Strom, Internet oder Mac aus\)\. Bestellungen, Meldungen und Antworten im Bot ruhen, bis er wieder da ist\.$/);
  assert.equal(r.neuerZustand.alarm.art, 'mac');
  // Naechster Lauf 5 Minuten spaeter: nichts doppelt, Zustand unveraendert.
  const r2 = bewerte({ letzter: ping(T0), zustand: r.neuerZustand, jetzt: T0 + 21 * MIN });
  assert.equal(r2.nachricht, null);
  assert.deepEqual(r2.neuerZustand, r.neuerZustand);
});

test('Wiederholung erst nach 6 Stunden', () => {
  const erst = bewerte({ letzter: ping(T0), zustand: leer, jetzt: T0 + 16 * MIN });
  const jetztAlarm = T0 + 16 * MIN;
  const frueh = bewerte({ letzter: ping(T0), zustand: erst.neuerZustand, jetzt: jetztAlarm + ERINNERUNG_MS - MIN });
  assert.equal(frueh.nachricht, null);
  const spaet = bewerte({ letzter: ping(T0), zustand: erst.neuerZustand, jetzt: jetztAlarm + ERINNERUNG_MS });
  assert.match(spaet.nachricht, /^Erinnerung: Mac antwortet weiterhin nicht \(seit 11:00\)/);
  assert.equal(spaet.neuerZustand.alarm.letzterAlarm, jetztAlarm + ERINNERUNG_MS);
  // Danach wieder 6 Stunden Ruhe.
  const danach = bewerte({ letzter: ping(T0), zustand: spaet.neuerZustand, jetzt: jetztAlarm + ERINNERUNG_MS + 5 * MIN });
  assert.equal(danach.nachricht, null);
});

test('Rueckkehr: einmal "Mac ist wieder da" mit Ausfallzeit, danach Ruhe', () => {
  const erst = bewerte({ letzter: ping(T0), zustand: leer, jetzt: T0 + 16 * MIN });
  const neuerPing = T0 + 3 * 3_600_000; // 14:00 Berlin
  const r = bewerte({ letzter: ping(neuerPing), zustand: erst.neuerZustand, jetzt: neuerPing + MIN });
  assert.equal(r.nachricht, 'Mac ist wieder da (Ausfall 11:00 bis 14:01).');
  assert.equal(r.neuerZustand.alarm, null);
  assert.equal(bewerte({ letzter: ping(neuerPing), zustand: r.neuerZustand, jetzt: neuerPing + 6 * MIN }).nachricht, null);
});

test('Teil-Ausfall: erst nach 15 Minuten Alarm, benennt den Teil, meldet Rueckkehr', () => {
  const schlecht = { abholer: 'alt', dashboard: 'ok' };
  // Erster Blick: wird nur vorgemerkt.
  const a = bewerte({ letzter: ping(T0, schlecht), zustand: leer, jetzt: T0 + MIN });
  assert.equal(a.nachricht, null);
  assert.ok(a.neuerZustand.teilSeit.abholer);
  // 10 Minuten spaeter: noch nichts.
  const b = bewerte({ letzter: ping(T0 + 10 * MIN, schlecht), zustand: a.neuerZustand, jetzt: T0 + 11 * MIN });
  assert.equal(b.nachricht, null);
  // 17 Minuten nach dem ersten Blick: Alarm.
  const c = bewerte({ letzter: ping(T0 + 17 * MIN, schlecht), zustand: b.neuerZustand, jetzt: T0 + 18 * MIN });
  assert.match(c.nachricht, /Telegram-Abholer steht/);
  assert.doesNotMatch(c.nachricht, /Control Center/);
  // Nochmal: nicht doppelt.
  const d = bewerte({ letzter: ping(T0 + 22 * MIN, schlecht), zustand: c.neuerZustand, jetzt: T0 + 23 * MIN });
  assert.equal(d.nachricht, null);
  // Zweiter Teil kommt dazu (Control Center): neue Nachricht mit beiden.
  const beide = { abholer: 'fehlt', dashboard: 'aus' };
  const e1 = bewerte({ letzter: ping(T0 + 25 * MIN, beide), zustand: d.neuerZustand, jetzt: T0 + 26 * MIN });
  assert.equal(e1.nachricht, null); // Dashboard erst vorgemerkt, Teilmenge unveraendert
  const e2 = bewerte({ letzter: ping(T0 + 42 * MIN, beide), zustand: e1.neuerZustand, jetzt: T0 + 43 * MIN });
  assert.match(e2.nachricht, /Control Center antwortet nicht/);
  assert.match(e2.nachricht, /Telegram-Abholer steht/);
  // Rueckkehr.
  const f = bewerte({ letzter: ping(T0 + 50 * MIN), zustand: e2.neuerZustand, jetzt: T0 + 51 * MIN });
  assert.match(f.nachricht, /^Wieder in Ordnung/);
  assert.equal(f.neuerZustand.alarm, null);
});

test('Teil-Ausfall erinnert erst nach 6 Stunden', () => {
  const schlecht = { abholer: 'alt', dashboard: 'ok' };
  const zustand = { alarm: { art: 'teile', teile: ['abholer'], seit: T0, letzterAlarm: T0 + 20 * MIN }, teilSeit: { abholer: T0 } };
  const jetzt = T0 + 20 * MIN + ERINNERUNG_MS;
  assert.equal(bewerte({ letzter: ping(jetzt - MIN, schlecht), zustand, jetzt: jetzt - 5 * MIN }).nachricht, null);
  assert.match(bewerte({ letzter: ping(jetzt - MIN, schlecht), zustand, jetzt }).nachricht, /^Erinnerung: Telegram-Abholer steht/);
});

test('Mac still: Teile werden nicht beurteilt', () => {
  const r = bewerte({ letzter: ping(T0, { abholer: 'fehlt', dashboard: 'aus' }), zustand: leer, jetzt: T0 + 20 * MIN });
  assert.match(r.nachricht, /^Mac antwortet seit/);
});

// --- Worker-Huelle ---

function fakeKv() {
  const m = new Map();
  let schreibt = 0;
  return { m, get schreibt() { return schreibt; }, get: async k => m.get(k) ?? null, put: async (k, v) => { schreibt++; m.set(k, v); } };
}
const req = (pfad, { methode = 'POST', auth, body } = {}) => new Request(`https://x.example${pfad}`, {
  method: methode,
  headers: { ...(auth ? { authorization: auth } : {}), 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
});

test('POST /ping: falsches Secret 401, richtiges 204 und gespeichert, andere Pfade 404', async () => {
  const env = { HERZ: fakeKv(), PING_SECRET: 'geheim-geheim' };
  assert.equal((await worker.fetch(req('/ping', { auth: 'Bearer falsch', body: { teile: OK } }), env)).status, 401);
  assert.equal((await worker.fetch(req('/ping', { body: { teile: OK } }), env)).status, 401);
  assert.equal(env.HERZ.m.size, 0);
  const r = await worker.fetch(req('/ping', { auth: 'Bearer geheim-geheim', body: { teile: { abholer: 'alt', dashboard: 'ok' } } }), env);
  assert.equal(r.status, 204);
  const gespeichert = JSON.parse(env.HERZ.m.get('ping'));
  assert.equal(gespeichert.teile.abholer, 'alt');
  assert.ok(Number.isFinite(gespeichert.zeit));
  assert.equal((await worker.fetch(req('/anderes', { auth: 'Bearer geheim-geheim' }), env)).status, 404);
});

test('POST /ping: gleiche Teile und junger Ping werden nicht erneut gespeichert (KV-Schreibgrenze, w-664)', async () => {
  const kv = fakeKv();
  const env = { HERZ: kv, PING_SECRET: 's' };
  const sende = (jetzt, teile = OK) => behandlePing(req('/ping', { auth: 'Bearer s', body: { teile } }), env, jetzt);
  assert.equal((await sende(T0)).status, 204);
  assert.equal(kv.schreibt, 1);
  // 5 Minuten spaeter, nichts geaendert: 204, aber kein Schreibvorgang, Zeit bleibt die alte.
  assert.equal((await sende(T0 + 5 * MIN)).status, 204);
  assert.equal(kv.schreibt, 1);
  assert.equal(JSON.parse(kv.m.get('ping')).zeit, T0);
  // Ein Teil aendert sich: sofort schreiben.
  await sende(T0 + 6 * MIN, { abholer: 'alt', dashboard: 'ok' });
  assert.equal(kv.schreibt, 2);
  assert.equal(JSON.parse(kv.m.get('ping')).teile.abholer, 'alt');
  // Ab PING_SCHREIB_MS Alter wieder schreiben, auch bei gleichen Teilen.
  await sende(T0 + 6 * MIN + PING_SCHREIB_MS - 1, { abholer: 'alt', dashboard: 'ok' });
  assert.equal(kv.schreibt, 2);
  await sende(T0 + 6 * MIN + PING_SCHREIB_MS, { abholer: 'alt', dashboard: 'ok' });
  assert.equal(kv.schreibt, 3);
  // Falsches Secret schreibt und liest nichts.
  const vorher = kv.schreibt;
  await behandlePing(req('/ping', { auth: 'Bearer falsch', body: { teile: OK } }), env, T0 + 60 * MIN);
  assert.equal(kv.schreibt, vorher);
});

test('POST /ping: Uhr springt zurueck oder gespeicherter Ping kaputt: es wird geschrieben', async () => {
  const kv = fakeKv();
  const env = { HERZ: kv, PING_SECRET: 's' };
  kv.m.set('ping', JSON.stringify({ zeit: T0 + 30 * MIN, teile: OK }));
  await behandlePing(req('/ping', { auth: 'Bearer s', body: { teile: OK } }), env, T0);
  assert.equal(kv.schreibt, 1);
  kv.m.set('ping', 'kein json');
  await behandlePing(req('/ping', { auth: 'Bearer s', body: { teile: OK } }), env, T0 + MIN);
  assert.equal(kv.schreibt, 2);
  assert.equal(JSON.parse(kv.m.get('ping')).zeit, T0 + MIN);
});

test('Tagesbilanz: 288 Pings im 5-Minuten-Takt schreiben hoechstens 144 Mal, der Alarm bleibt aus', async () => {
  const kv = fakeKv();
  const env = { HERZ: kv, PING_SECRET: 's' };
  const gesendet = [];
  const holen = async (_u, o) => { gesendet.push(JSON.parse(o.body).text); return { ok: true, status: 200 }; };
  env.TELEGRAM_TOKEN = 't'; env.TELEGRAM_CHAT_ID = '1';
  for (let i = 0; i < 288; i++) {
    const jetzt = T0 + i * 5 * MIN + (i % 3) * 20_000; // etwas Streuung wie bei launchd
    await behandlePing(req('/ping', { auth: 'Bearer s', body: { teile: OK } }), env, jetzt);
    await lauf(env, jetzt + 30_000, holen);
  }
  assert.ok(kv.schreibt <= 144, `Schreibvorgaenge: ${kv.schreibt}`);
  assert.deepEqual(gesendet, []);
});

test('POST /ping: unbekannte Werte zaehlen als nicht ok', async () => {
  const env = { HERZ: fakeKv(), PING_SECRET: 's' };
  await behandlePing(req('/ping', { auth: 'Bearer s', body: { teile: { abholer: 'bunt', dashboard: 1 } } }), env, T0);
  assert.deepEqual(JSON.parse(env.HERZ.m.get('ping')).teile, { abholer: 'fehlt', dashboard: 'aus' });
});

test('gleichZeitkonstant', async () => {
  assert.equal(await gleichZeitkonstant('abc', 'abc'), true);
  assert.equal(await gleichZeitkonstant('abc', 'abd'), false);
  assert.equal(await gleichZeitkonstant('abc', 'abcd'), false);
});

test('Cron: sendet einmal, schreibt nur bei Zustandswechsel, Token nie in Fehlern', async () => {
  const kv = fakeKv();
  const env = { HERZ: kv, TELEGRAM_TOKEN: 'GEHEIMER-TOKEN', TELEGRAM_CHAT_ID: '4711' };
  kv.m.set('ping', JSON.stringify(ping(T0)));
  const gesendet = [];
  const holen = async (url, opt) => { gesendet.push({ url, body: JSON.parse(opt.body) }); return { ok: true, status: 200 }; };
  // Frisch: nichts gesendet, nichts geschrieben.
  let r = await lauf(env, T0 + 2 * MIN, holen);
  assert.deepEqual(r, { gesendet: false, geschrieben: false });
  assert.equal(kv.schreibt, 0);
  // 16 Minuten still: Alarm + ein Schreibvorgang.
  r = await lauf(env, T0 + 16 * MIN, holen);
  assert.deepEqual(r, { gesendet: true, geschrieben: true });
  assert.equal(gesendet.length, 1);
  assert.match(gesendet[0].url, /bot[^/]+\/sendMessage$/);
  assert.equal(gesendet[0].body.chat_id, '4711');
  // Weitere Laeufe: nichts mehr.
  r = await lauf(env, T0 + 21 * MIN, holen);
  assert.deepEqual(r, { gesendet: false, geschrieben: false });
  assert.equal(gesendet.length, 1);
  assert.equal(kv.schreibt, 1);
  // Telegram scheitert: Fehler ohne Token, Zustand bleibt (naechster Lauf versucht erneut).
  const kv2 = fakeKv();
  kv2.m.set('ping', JSON.stringify(ping(T0)));
  const kaputt = async () => { throw new Error('fetch failed https://api.telegram.org/botGEHEIMER-TOKEN/sendMessage'); };
  await assert.rejects(lauf({ ...env, HERZ: kv2 }, T0 + 16 * MIN, kaputt), e => !/GEHEIMER-TOKEN/.test(e.message));
  assert.equal(kv2.schreibt, 0);
});

// --- Mac-Seite ---

function privatOrdner() {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'herzschlag-'));
  fs.mkdirSync(path.join(privat, 'sekretaer'), { recursive: true });
  return privat;
}
const schreibeAbholer = (privat, zeit) => fs.writeFileSync(path.join(privat, 'sekretaer', 'abholer-herzschlag.json'), JSON.stringify({ zeit }));

test('Abholer-Datei: fehlt, alt (> 3 Minuten), ok', () => {
  const privat = privatOrdner();
  const jetzt = new Date(T0);
  assert.equal(pruefeAbholer(privat, jetzt), 'fehlt');
  schreibeAbholer(privat, new Date(T0 - 4 * MIN).toISOString());
  assert.equal(pruefeAbholer(privat, jetzt), 'alt');
  schreibeAbholer(privat, new Date(T0 - 2 * MIN).toISOString());
  assert.equal(pruefeAbholer(privat, jetzt), 'ok');
  fs.writeFileSync(path.join(privat, 'sekretaer', 'abholer-herzschlag.json'), 'kein json');
  assert.equal(pruefeAbholer(privat, jetzt), 'fehlt');
});

test('Dashboard: 200 ist ok, alles andere und Fehler sind aus', async () => {
  assert.equal(await pruefeDashboard(async () => ({ status: 200 })), 'ok');
  assert.equal(await pruefeDashboard(async () => ({ status: 500 })), 'aus');
  assert.equal(await pruefeDashboard(async () => { throw new Error('ECONNREFUSED'); }), 'aus');
});

test('fehlende Konfiguration: Exit 0 mit Hinweis, nichts gesendet', async () => {
  const privat = privatOrdner();
  const ausgabe = [];
  let angerufen = false;
  const code = await main([], { env: { TP_PRIVAT_DIR: privat }, aus: z => ausgabe.push(z), holen: async () => { angerufen = true; } });
  assert.equal(code, 0);
  assert.match(ausgabe.join('\n'), /nicht eingerichtet/);
  assert.equal(angerufen, false);
});

test('zu offene Zugangsdatei wird nicht benutzt', () => {
  const privat = privatOrdner();
  const datei = path.join(privat, 'sekretaer', 'herzschlag-zugang.json');
  fs.writeFileSync(datei, JSON.stringify({ url: 'https://w.example', secret: 'x' }), { mode: 0o644 });
  fs.chmodSync(datei, 0o644);
  assert.equal(leseZugang(privat).ok, false);
  fs.chmodSync(datei, 0o600);
  assert.equal(leseZugang(privat).ok, true);
});

test('Ping: Adresse, Bearer, Teile; Status ok; Secret nie in Ausgaben', async () => {
  const privat = privatOrdner();
  const datei = path.join(privat, 'sekretaer', 'herzschlag-zugang.json');
  fs.writeFileSync(datei, JSON.stringify({ url: 'https://w.example/', secret: 'TOP-SECRET' }), { mode: 0o600 });
  schreibeAbholer(privat, new Date(T0 - MIN).toISOString());
  const aufrufe = [];
  const ausgabe = [];
  const holen = async (url, opt) => {
    if (url.startsWith('http://127.0.0.1')) return { status: 200 };
    aufrufe.push({ url, opt });
    return { status: 204 };
  };
  const code = await main([], { env: { TP_PRIVAT_DIR: privat }, jetzt: new Date(T0), holen, aus: z => ausgabe.push(z), fehler: z => ausgabe.push(z) });
  assert.equal(code, 0);
  assert.equal(aufrufe.length, 1);
  assert.equal(aufrufe[0].url, 'https://w.example/ping');
  assert.equal(aufrufe[0].opt.headers.authorization, 'Bearer TOP-SECRET');
  assert.deepEqual(JSON.parse(aufrufe[0].opt.body), { teile: OK });
  assert.doesNotMatch(ausgabe.join('\n'), /TOP-SECRET/);
  assert.equal(liesStatus(privat, 'herzschlag').ok, true);
});

test('Ping scheitert: Exit 1, Status rot, kein Secret in Ausgaben', async () => {
  const privat = privatOrdner();
  fs.writeFileSync(path.join(privat, 'sekretaer', 'herzschlag-zugang.json'), JSON.stringify({ url: 'https://w.example', secret: 'TOP-SECRET' }), { mode: 0o600 });
  const ausgabe = [];
  const holen = async (url) => { if (url.startsWith('http://127.0.0.1')) return { status: 200 }; throw new Error('fetch failed https://w.example Bearer TOP-SECRET'); };
  const code = await main([], { env: { TP_PRIVAT_DIR: privat }, jetzt: new Date(T0), holen, aus: z => ausgabe.push(z), fehler: z => ausgabe.push(z) });
  assert.equal(code, 1);
  assert.doesNotMatch(ausgabe.join('\n'), /TOP-SECRET/);
  assert.equal(liesStatus(privat, 'herzschlag').ok, false);
});

// --- Einrichtungsskript (nur reine Hilfen) ---

test('Einrichtung: KV-ID finden und wrangler.toml fuellen', () => {
  assert.equal(findeKvId(JSON.stringify([{ id: 'abc123', title: 'anderes' }, { id: 'def456', title: 'tp-herzschlag' }])), 'def456');
  assert.equal(findeKvId('kein json'), null);
  const vorlage = fs.readFileSync(new URL('../herzschlag-worker/wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml(vorlage, 'def456'), /id = "def456"/);
  assert.doesNotMatch(toml(vorlage, 'def456'), /HIER_DIE_KV_ID_EINTRAGEN/);
  assert.match(vorlage, /crons = \["\*\/5 \* \* \* \*"\]/);
});

test('Langer Ausfall (Codex-Review #2817): Ping ohne Ablaufzeit gespeichert, Erinnerung auch nach 8 Tagen', async () => {
  const optionen = [];
  const kv = { m: new Map(), get: async k => kv.m.get(k) ?? null, put: async (k, v, o) => { optionen.push(o); kv.m.set(k, v); } };
  const env = { HERZ: kv, PING_SECRET: 'p', TELEGRAM_TOKEN: 't', TELEGRAM_CHAT_ID: '4711' };
  await behandlePing(req('/ping', { auth: 'Bearer p', body: { teile: { abholer: 'ok', dashboard: 'ok' } } }), env, T0);
  assert.equal(optionen[0], undefined, 'keine expirationTtl');
  const gesendet = [];
  const holen = async (_url, opt) => { gesendet.push(JSON.parse(opt.body).text); return { ok: true, status: 200 }; };
  await lauf(env, T0 + 16 * MIN, holen);
  for (let t = T0 + 16 * MIN; t <= T0 + 8 * 24 * 60 * MIN; t += ERINNERUNG_MS) await lauf(env, t + 1, holen);
  assert.ok(gesendet.length >= 30, `Erinnerungen ueber 8 Tage: ${gesendet.length}`);
  assert.match(gesendet.at(-1), /^Erinnerung: Mac antwortet weiterhin nicht/);
});

test('Zugangsdatei des Herzschlags ist fuer den KI-Lauf gesperrt (Codex-Review #2817)', async () => {
  const { frageLesbar } = await import('../lib/routine-wache.mjs');
  const privat = '/tmp/privat-test';
  assert.equal(frageLesbar(`${privat}/sekretaer/herzschlag-zugang.json`, privat), false);
  assert.equal(frageLesbar(`${privat}/sekretaer/auskunft.json`, privat), true, 'die Auskunft bleibt lesbar');
});
