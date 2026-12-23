// Social-Dienst: Publisher, Freigabe und Eingang (Pruefung U11/U23). Jeder Test haelt ein Verhalten
// fest, das zuvor falsch war. Alles im Speicher und in Wegwerf-Ordnern, kein Netz.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { veroeffentlicheFaellige } from '../../social/lib/ablauf.mjs';
import { bereinigeOrt } from '../../social/lib/eingang.mjs';
import { bearbeiten, freigeben, FreigabeFehler, verwerfen, zurueckholen } from '../../social/lib/freigabe.mjs';
import { erstelleClient } from '../../social/lib/meta.mjs';
import { StatusFehler } from '../../social/lib/status.mjs';
import { liesStand, uebernimmWhatsApp } from '../../social/lib/whatsapp.mjs';
import { erstelleZentrale } from '../../social/scripts/server.mjs';
import { scheinRendern, testDb, tmpDir } from '../../social/tests/_hilfe.mjs';

const JETZT = new Date('2026-10-01T08:00:00Z');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
const TEXT = 'Hier haben wir einen neuen Boden verlegt. Wir beraten, messen auf und verlegen.';

/** Meta-Ersatz; `beiPost` laeuft bei jedem POST, bevor geantwortet wird (Klick in der Zentrale waehrenddessen). */
function scheinMeta({ beiPost = () => {} } = {}) {
  const posts = []; let n = 0;
  const holen = async (url, init) => {
    const pfad = new URL(url).pathname.replace(/^\/v[\d.]+/, '');
    const ok = d => ({ ok: true, status: 200, json: async () => d });
    if (init.method === 'GET') return ok({ images: [{ source: 'https://cdn.fb/a.jpg', width: 1080 }], status_code: 'FINISHED', permalink: 'p', permalink_url: 'p' });
    posts.push(pfad);
    beiPost(pfad);
    n += 1; return ok({ id: `id${n}`, post_id: `post${n}` });
  };
  return { holen, posts };
}
const client = meta => erstelleClient({ token: 't', pageId: 'PAGE', igUserId: 'IG', holen: meta.holen, pause: async () => {} });

function geplanterBeitrag(db, dir, { format = 'feed', geplant = '2026-10-01T07:00:00.000Z' } = {}) {
  const { id } = db.inhaltAnlegen({ quelle: 'shopify', typ: 'raumidee', titel: 'T', einwilligung: true, daten: { ortBekannt: true } });
  const m = db.mediumAnlegen(id, { art: 'bild', pfad: `medien/${id}/original/01.jpg`, pruefung: 'ok', datenschutz: 'ok' });
  db.inhaltAendern(id, { status: 'IN_PRUEFUNG' }); db.inhaltAendern(id, { status: 'CONTENT_ERSTELLT' });
  const rel = path.join('medien', String(id), 'beitrag-1', '01.jpg');
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), 'jpg');
  const b = db.beitragAnlegen({ inhalt_id: id, format, plattformen: ['facebook', 'instagram'], text: TEXT, hashtags: '#a', medien: [{ pfad: rel, art: 'bild', quellen: [m] }], geplant_am: geplant });
  freigeben(db, b, { von: 'Test' });
  return { id, b };
}

/** Uhr, die bei jedem Aufruf weiterlaeuft: jede Aenderung bekommt ein eigenes `aktualisiert`. */
const laufendeUhr = () => { let ms = JETZT.getTime(); return () => new Date(ms += 1); };

test('Publisher: in der Zentrale seit dem Lesen geaendert -> bleibt liegen, der frische Stand gilt', async (t) => {
  const db = testDb(t, laufendeUhr()); const dir = tmpDir(t);
  const story = geplanterBeitrag(db, dir, { format: 'story', geplant: '2026-10-01T06:00:00.000Z' });
  const { b } = geplanterBeitrag(db, dir);
  const NEU = 'Hier haben wir einen neuen Boden im Flur verlegt. Wir beraten, messen auf und verlegen.';
  let geklickt = false;
  // Waehrend die Story davor rausgeht: zurueckholen, Text aendern, Facebook weg, neuer Termin, wieder freigeben.
  const meta = scheinMeta({ beiPost: () => {
    if (geklickt) return; geklickt = true;
    zurueckholen(db, b, { von: 'Inhaber' });
    bearbeiten(db, b, { text: NEU, plattformen: ['instagram'], geplantAm: '2026-10-08T16:00:00.000Z' }, { von: 'Inhaber' });
    freigeben(db, b, { von: 'Inhaber' });
  } });
  const r = await veroeffentlicheFaellige(db, { client: client(meta), jetzt: JETZT, dir });
  assert.deepEqual(r.veroeffentlicht.map(v => v.id), [story.b]);
  assert.ok(r.uebersprungen.includes(b));
  assert.equal(meta.posts.filter(p => p === '/PAGE/feed').length, 0, 'weder alter Text noch abgewaehltes Facebook');
  const frisch = db.beitrag(b);
  assert.equal(frisch.status, 'GEPLANT'); assert.equal(frisch.text, NEU);
  assert.deepEqual(frisch.plattformen, ['instagram']); assert.equal(frisch.geplant_am, '2026-10-08T16:00:00.000Z');
});

test('Publisher: Ruecksetzung (nach der Freigabe gesperrt) ueberschreibt kein inzwischen verworfenes', async (t) => {
  const db = testDb(t, laufendeUhr()); const dir = tmpDir(t);
  geplanterBeitrag(db, dir, { format: 'story', geplant: '2026-10-01T06:00:00.000Z' });
  const { id, b } = geplanterBeitrag(db, dir);
  db.mediumAendern(db.medien(id)[0].id, { datenschutz: 'bedenken', datenschutz_notiz: 'Person im Bild' });   // sperrt im Lauf
  let geklickt = false;
  const meta = scheinMeta({ beiPost: () => { if (!geklickt) { geklickt = true; verwerfen(db, b, { von: 'Inhaber', grund: 'passt nicht' }); } } });
  const r = await veroeffentlicheFaellige(db, { client: client(meta), jetzt: JETZT, dir });
  assert.equal(db.beitrag(b).status, 'VERWORFEN', 'taucht nicht wieder in der Freigabe auf');
  assert.equal(r.zurueck.includes(b), false);
});

test('Zurueckholen waehrend des Veroeffentlichens wird abgelehnt, der Lauf schliesst sauber ab', async (t) => {
  const db = testDb(t); const dir = tmpDir(t);
  const { b } = geplanterBeitrag(db, dir);
  let antwort = null;
  const meta = scheinMeta({ beiPost: () => {
    if (antwort) return;
    try { zurueckholen(db, b, { von: 'Inhaber' }); antwort = 'zurueckgeholt'; } catch (e) { antwort = e; }
  } });
  const r = await veroeffentlicheFaellige(db, { client: client(meta), jetzt: JETZT, dir });
  assert.ok(antwort instanceof FreigabeFehler); assert.match(antwort.message, /gerade veröffentlicht/);
  assert.deepEqual(r.veroeffentlicht.map(v => v.id), [b]);
  assert.equal(db.beitrag(b).status, 'VEROEFFENTLICHT'); assert.ok(db.beitrag(b).veroeffentlicht_am);
  // Auch an der Funktion vorbei gibt es keinen Weg aus IN_ARBEIT zurueck in die Freigabe.
  const c = geplanterBeitrag(db, dir);
  assert.equal(db.beanspruche(c.b), true);
  assert.throws(() => db.beitragAendern(c.b, { status: 'FREIGABE' }), StatusFehler);
});

test('Freigabe durch einen Menschen: abgelaufener Termin wird abgelehnt, neuer Termin geht', (t) => {
  const db = testDb(t); const dir = tmpDir(t);
  const { b } = geplanterBeitrag(db, dir);
  zurueckholen(db, b, { von: 'Inhaber' });
  const jetzt = new Date('2026-10-04T10:00:00Z');   // Termin war 01.10. 07:00
  assert.throws(() => freigeben(db, b, { von: 'Inhaber', nurZukunft: true, jetzt }), /Vergangenheit/);
  assert.equal(db.beitrag(b).status, 'FREIGABE');
  const frei = freigeben(db, b, { von: 'Inhaber', nurZukunft: true, jetzt, geplantAm: '2026-10-05T16:00:00.000Z' });
  assert.equal(frei.status, 'GEPLANT'); assert.equal(frei.geplant_am, '2026-10-05T16:00:00.000Z');
});

const COOKIE_NAME = 'tp_social_sid';

async function starte(t, handler) {
  const server = createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

test('Zentrale: Freigeben mit abgelaufenem Termin und Zurueckholen waehrend des Veroeffentlichens sind 409', async (t) => {
  const db = testDb(t); const dir = tmpDir(t);
  const anmeldung = { noetig: () => true, benutzer: sid => (sid === 'ok' ? { name: 'Test', rolle: 'inhaber' } : null), gesperrt: () => false, fehlversuch() {}, erfolg() {}, pruefe: () => null, neueSitzung: () => 'ok', beenden() {} };
  const basis = await starte(t, erstelleZentrale({ db, env: {}, dir, anmeldung, renderer: scheinRendern }));
  const post = (pfad, body) => fetch(`${basis}${pfad}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: `${COOKIE_NAME}=ok` }, body: JSON.stringify(body) });

  const { b } = geplanterBeitrag(db, dir, { geplant: new Date(Date.now() - 2 * 864e5).toISOString() });
  zurueckholen(db, b, { von: 'Inhaber' });
  const alt = await post(`/api/beitrag/${b}/freigeben`, {});
  assert.equal(alt.status, 409); assert.match((await alt.json()).error, /Vergangenheit/);
  assert.equal(db.beitrag(b).status, 'FREIGABE');
  const neu = new Date(Date.now() + 7 * 864e5).toISOString();
  const ok = await post(`/api/beitrag/${b}/freigeben`, { geplantAm: neu });
  assert.equal(ok.status, 200); assert.equal(db.beitrag(b).status, 'GEPLANT'); assert.equal(db.beitrag(b).geplant_am, neu);

  assert.equal(db.beanspruche(b), true);
  const zurueck = await post(`/api/beitrag/${b}/zurueck`, {});
  assert.equal(zurueck.status, 409); assert.equal(db.beitrag(b).status, 'IN_ARBEIT');
});

test('Ortserkennung: Postleitzahl vor dem Ort verwirft den Ort nicht', () => {
  assert.deepEqual(bereinigeOrt('16515 Oranienburg'), { ort: 'Oranienburg', bekannt: true, verworfen: false });
  assert.deepEqual(bereinigeOrt('Berliner Str. 12, 16515 Oranienburg'), { ort: 'Oranienburg', bekannt: true, verworfen: false });
  // Strasse und Hausnummer bleiben draussen, ohne Ort bleibt es verworfen.
  assert.deepEqual(bereinigeOrt('Berliner Str. 12, 16515'), { ort: null, bekannt: false, verworfen: true });
  assert.deepEqual(bereinigeOrt('Oranienburger Str. 10'), { ort: null, bekannt: false, verworfen: true });
});

test('WhatsApp-Uebernahme: Abbruch beim Kopieren hinterlaesst keine halbe Baustelle, der naechste Lauf holt alle Fotos', (t) => {
  const db = testDb(t); const dir = tmpDir(t); const quelle = tmpDir(t);
  const a = path.join(quelle, 'a.jpg'); const b = path.join(quelle, 'b.jpg');
  fs.writeFileSync(a, JPEG);   // b.jpg fehlt beim ersten Lauf: zwischen Lesen und Kopieren entfernt
  const gelesen = [
    { pk: 1, datum: new Date('2026-09-30T08:00:00Z'), art: 'bild', absender: 'Mehmet', datei: a },
    { pk: 2, datum: new Date('2026-09-30T08:01:00Z'), art: 'bild', absender: 'Mehmet', datei: b },
  ];
  const lauf = () => uebernimmWhatsApp(db, { env: { SOCIAL_WHATSAPP_GRUPPE: 'Baustellen-Team', SOCIAL_WHATSAPP_DIR: quelle }, dir, jetzt: new Date('2026-09-30T12:00:00Z'), lese: () => gelesen, pruefe: () => [] });
  assert.throws(lauf, /ENOENT/);
  assert.equal(db.inhalte({ quelle: 'baustelle' }).length, 0, 'kein halber Inhalt');
  assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM medium').get().n, 0);
  assert.deepEqual(fs.existsSync(path.join(dir, 'medien')) ? fs.readdirSync(path.join(dir, 'medien')) : [], [], 'kein halber Ordner');
  assert.equal(liesStand(dir).letzterPk ?? 0, 0, 'nichts als erledigt markiert');

  fs.writeFileSync(b, JPEG);
  const r = lauf();
  assert.deepEqual(r.neu.map(x => x.dateien), [2]);
  assert.equal(r.schonDa ?? 0, 0);
  assert.deepEqual(db.medien(r.neu[0].id).map(m => path.basename(m.pfad)), ['01.jpg', '02.jpg']);
  assert.equal(liesStand(dir).letzterPk, 2);
});
