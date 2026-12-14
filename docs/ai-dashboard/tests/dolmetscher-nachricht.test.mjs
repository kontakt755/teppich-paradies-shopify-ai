import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR und kein echter Zugang
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { verlaufAus } from '../lib/dolmetscher.mjs';

// Nachrichten der Kollegen an den Abholer: nur erfundene Namen und Texte, nie echtes Netz, nichts wird versendet.
const JETZT = new Date('2026-12-14T09:00:00Z');
const zeit = min => new Date(JETZT.getTime() - min * 60_000).toISOString();
const absender = {
  verkaeufer: [{ name: 'Paul', whatsapp: '0151 00000001' }, { name: 'Lena', whatsapp: '0151 00000002' }],
  abholer: { name: 'Kadir', whatsapp: '0157 00000003' },
};
function privatMit({ protokoll = [], ausgang = [], absenderDaten = absender } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-dolmetscher-nachricht-'));
  fs.mkdirSync(path.join(dir, 'lieferanten')); fs.mkdirSync(path.join(dir, 'whatsapp'));
  fs.writeFileSync(path.join(dir, 'lieferanten', 'stammdaten.json'), JSON.stringify({ absender: absenderDaten }));
  if (protokoll.length) fs.writeFileSync(path.join(dir, 'whatsapp', 'dolmetscher-protokoll.jsonl'), protokoll.map(z => JSON.stringify(z)).join('\n') + '\n');
  if (ausgang.length) fs.writeFileSync(path.join(dir, 'whatsapp', 'dolmetscher-postausgang.jsonl'), ausgang.map(z => JSON.stringify(z)).join('\n') + '\n');
  return dir;
}
const laeuft = () => ({ pid: 1, exit: 0 });
const api = (dir, dienst = laeuft) => createApi({ privatDirPath: dir, now: () => JETZT, dolmetscherDienst: dienst });
const ausgangsdatei = dir => path.join(dir, 'whatsapp', 'dolmetscher-postausgang.jsonl');
const eintraege = dir => fs.existsSync(ausgangsdatei(dir)) ? fs.readFileSync(ausgangsdatei(dir), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const senden = (a, extra = {}, benutzer = null) => a.dolmetscherSenden({ id: 'id-test-0001', von: 'Paul', text: 'Bitte morgen früh abholen', ...extra }, { benutzer });

// --- Verlauf -----------------------------------------------------------------------

test('Verlauf: Nachricht, Zustellung und uebersetzte Antwort gehoeren ueber die ID zusammen, neueste zuerst', () => {
  const ausgang = [{ id: 'id-a0000001', zeit: zeit(60), von: 'Paul', text: 'Erste' }, { id: 'id-b0000002', zeit: zeit(5), von: 'Lena', text: 'Zweite' }, { id: 'id-c0000003', zeit: zeit(1), von: 'Paul', text: 'Dritte' }];
  const protokoll = [
    { zeit: zeit(59), art: 'auftrag', ok: true, von: 'Paul', de: 'Bitte: Erste', postId: 'id-a0000001' },
    { zeit: zeit(40), art: 'antwort', ok: true, an: 'Paul', sprache: 'tr', de: 'Ich komme um 9.', original: 'saat 9', postId: 'id-a0000001' },
    { zeit: zeit(4), art: 'auftrag', ok: false, von: 'Lena', fehler: ['(#131047) Re-engagement message'], postId: 'id-b0000002' },
    { zeit: zeit(30), art: 'auftrag', ok: true, von: 'Anna', de: 'ohne postId, gehoert nicht in den Verlauf' },
  ].map(e => JSON.stringify(e)).join('\n');
  const v = verlaufAus(ausgang, protokoll, { jetzt: JETZT.getTime(), inhaber: true, rufname: 'Kadir' });
  assert.deepEqual(v.eintraege.map(e => [e.id, e.status]), [['id-c0000003', 'wartet'], ['id-b0000002', 'fehler'], ['id-a0000001', 'zugestellt']]);
  assert.equal(v.wartend, 1);
  assert.equal(v.eintraege[2].antworten[0].text, 'Ich komme um 9.');
  assert.equal(v.eintraege[2].antworten[0].sprache, 'Türkisch');
  assert.match(v.eintraege[1].grund, /24-Stunden-Fenster/, 'Inhaber liest den Grund im Klartext');
  const m = verlaufAus(ausgang, protokoll, { jetzt: JETZT.getTime(), inhaber: false, rufname: 'Kadir' });
  assert.equal(m.eintraege[1].grund, 'Die Nachricht ist nicht angekommen. Bitte Kadir direkt anrufen.');
  assert.doesNotMatch(JSON.stringify(m), /131047|Re-engagement|24-Stunden/);
});

test('Verlauf: nicht abgeholte Nachricht wartet 15 Minuten und gilt dann als nicht zugestellt; Medien und gestoerte Antworten sind verstaendlich', () => {
  const ausgang = [{ id: 'id-d0000004', zeit: zeit(14), von: 'Paul', text: 'Neu' }, { id: 'id-e0000005', zeit: zeit(16), von: 'Paul', text: 'Alt' }];
  const protokoll = [
    { zeit: zeit(10), art: 'antwort', ok: true, an: 'Paul', typ: 'audio', postId: 'id-d0000004' },
    { zeit: zeit(9), art: 'antwort', ok: false, an: 'Paul', original: 'bilmiyorum', fehler: ['x'], postId: 'id-d0000004' },
  ].map(e => JSON.stringify(e)).join('\n');
  const v = verlaufAus(ausgang, protokoll, { jetzt: JETZT.getTime(), inhaber: false, rufname: 'Kadir' });
  assert.equal(v.eintraege[0].status, 'wartet');
  assert.equal(v.eintraege[1].status, 'fehler');
  assert.match(v.eintraege[0].antworten[0].text, /Sprachnachricht oder ein Foto/);
  assert.match(v.eintraege[0].antworten[1].text, /nicht übersetzt werden.*bilmiyorum/);
});

// --- API ---------------------------------------------------------------------------

test('Senden: legt die Nachricht nur in den Postausgang, ohne Netz; dieselbe ID zweimal ergibt genau eine Zeile', () => {
  const dir = privatMit();
  const a = api(dir);
  const r = senden(a);
  assert.deepEqual(r, { ok: true, id: 'id-test-0001' });
  assert.equal(eintraege(dir).length, 1);
  assert.equal(eintraege(dir)[0].von, 'Paul');
  assert.equal(eintraege(dir)[0].zeit, JETZT.toISOString());
  const nochmal = senden(a);
  assert.equal(nochmal.doppelt, true);
  assert.equal(eintraege(dir).length, 1, 'Doppelklick sendet nicht doppelt');
  senden(a, { id: 'id-test-0002', von: 'lena', text: 'Zweite' });
  assert.equal(eintraege(dir).at(-1).von, 'Lena', 'Absender wird auf die Schreibweise der Stammdaten gesetzt');
});

test('Senden: leer, ohne Absender, fremder Absender, zu lang und kaputte ID werden mit Klartext abgewiesen, nichts wird gespeichert', () => {
  const dir = privatMit(); const a = api(dir);
  const abgelehnt = (extra, status, muster) => assert.throws(() => senden(a, extra), e => e.status === status && muster.test(e.message));
  abgelehnt({ text: '  ' }, 400, /Nachricht schreiben/);
  abgelehnt({ von: '' }, 400, /von wem/);
  abgelehnt({ von: 'Unbekannt' }, 400, /kenne ich nicht/);
  abgelehnt({ text: 'x'.repeat(501) }, 400, /zu lang/);
  abgelehnt({ id: 'a' }, 400, /veraltet/);
  assert.equal(eintraege(dir).length, 0);
});

test('Senden: laeuft der Dienst nicht, wird nichts gespeichert und es steht im Klartext da; "unbekannt" ist kein Alarm', () => {
  const dir = privatMit();
  assert.throws(() => senden(api(dir, () => null)), e => e.status === 503 && /läuft gerade nicht.*NICHT gesendet.*Kadir direkt anrufen/.test(e.message));
  assert.throws(() => senden(api(dir, () => ({ pid: null, exit: 78 }))), e => e.status === 503);
  assert.equal(eintraege(dir).length, 0);
  const unbekannt = createApi({ privatDirPath: dir, now: () => JETZT, dolmetscherDienst: () => { throw new Error('launchctl fehlt'); } });
  assert.equal(senden(unbekannt).ok, true);
});

test('Senden: drei unabgeholte Nachrichten sind ein Stau, die vierte wird abgelehnt; abgeholte zaehlen nicht', () => {
  const warten = i => ({ id: `id-warte-000${i}`, zeit: zeit(i), von: 'Paul', text: `Nachricht ${i}` });
  const dir = privatMit({ ausgang: [warten(1), warten(2), warten(3)] });
  assert.throws(() => senden(api(dir)), e => e.status === 429 && /noch nicht beim Dolmetscher/.test(e.message));
  const dir2 = privatMit({ ausgang: [warten(1), warten(2), warten(3)], protokoll: [1, 2, 3].map(i => ({ zeit: zeit(0), art: 'auftrag', ok: true, von: 'Paul', postId: `id-warte-000${i}` })) });
  assert.equal(senden(api(dir2)).ok, true);
});

test('Senden: fehlende oder kaputte Stammdaten und ein kaputter Postausgang brechen mit einem Satz ab, ohne etwas zu ueberschreiben', () => {
  const dir = privatMit();
  fs.rmSync(path.join(dir, 'lieferanten', 'stammdaten.json'));
  assert.throws(() => senden(api(dir)), e => e.status === 503 && /Stammdaten/.test(e.message));
  const dir2 = privatMit();
  fs.mkdirSync(ausgangsdatei(dir2)); // Ordner statt Datei: nicht lesbar
  assert.throws(() => senden(api(dir2)), e => e.status === 500 && /nicht lesbar/.test(e.message));
  const dir3 = privatMit();
  fs.writeFileSync(ausgangsdatei(dir3), '{kaputt\n');
  senden(api(dir3));
  assert.equal(fs.readFileSync(ausgangsdatei(dir3), 'utf8').startsWith('{kaputt\n'), true, 'kaputte Zeile bleibt erhalten');
  assert.equal(api(dir3).dolmetscherVerlauf({}).unlesbar, 1);
});

test('Verlauf-API: Absenderliste und Rufname kommen aus den Stammdaten; Mitarbeiter sehen weder Fehlercodes noch Dienstdetails', () => {
  const dir = privatMit({ ausgang: [{ id: 'id-fehl-0001', zeit: zeit(3), von: 'Paul', text: 'Test' }], protokoll: [{ zeit: zeit(2), art: 'auftrag', ok: false, von: 'Paul', fehler: ['Abholer ohne WhatsApp-Nummer in den Stammdaten'], postId: 'id-fehl-0001' }] });
  const a = api(dir, () => ({ pid: null, exit: 78 }));
  const m = a.dolmetscherVerlauf({ benutzer: { name: 'Ben', rolle: 'mitarbeiter' } });
  assert.deepEqual(m.absender, ['Paul', 'Lena']); assert.equal(m.rufname, 'Kadir'); assert.equal(m.test, false);
  assert.equal(m.dienst.zustand, 'gestoppt'); assert.equal(m.dienst.text, null);
  assert.match(m.eintraege[0].grund, /Kadir direkt anrufen/);
  assert.doesNotMatch(JSON.stringify(m), /Stammdaten|78/);
  const i = a.dolmetscherVerlauf({ benutzer: { name: 'Chef', rolle: 'inhaber' } });
  assert.match(i.eintraege[0].grund, /WhatsApp-Nummer/); assert.match(i.dienst.text, /78/);
  const test = api(privatMit({ absenderDaten: { ...absender, dolmetscherTest: { abholer: { name: 'Test', whatsapp: '0151 00000099' } } } })).dolmetscherVerlauf({});
  assert.equal(test.test, true);
});

// --- Server und Rollen -------------------------------------------------------------

test('Server: lesen bekommt beim Senden 403, Mitarbeiter und Inhaber 200; Verlauf sehen alle, die Dienstkarte nur der Inhaber', async () => {
  fs.mkdirSync(path.join(PRIVAT_DIR, 'lieferanten'), { recursive: true });
  fs.writeFileSync(path.join(PRIVAT_DIR, 'lieferanten', 'stammdaten.json'), JSON.stringify({ absender }));
  const { handleApi } = await import('../../../scripts/serve-dashboard.mjs');
  const ruf = async (methode, pfad, benutzer, body = null) => {
    const res = { code: null, body: null, writeHead(c) { this.code = c; return this; }, end(b) { this.body = b; }, setHeader() {}, getHeader() { return null; } };
    const req = { method: methode, url: pfad, headers: { host: 'localhost:8001', 'content-type': 'application/json' }, on(ev, fn) { if (ev === 'data' && body) fn(Buffer.from(JSON.stringify(body))); if (ev === 'end') fn(); return this; }, [Symbol.asyncIterator]: async function* () { if (body) yield Buffer.from(JSON.stringify(body)); } };
    await handleApi(req, res, pfad, benutzer);
    return { code: res.code, text: String(res.body || '') };
  };
  const nutzer = rolle => ({ name: 'Ben', kuerzel: 'ben', rolle });
  const eintrag = i => ({ id: `id-server-000${i}`, von: 'Paul', text: 'Servertest ohne Dienst' });
  const gesperrt = await ruf('POST', '/api/dolmetscher/senden', nutzer('lesen'), eintrag(1));
  assert.equal(gesperrt.code, 403);
  assert.deepEqual(eintraege(PRIVAT_DIR), [], 'bei 403 wird nichts gespeichert');
  // Mitarbeiter und Inhaber: ohne laufenden Dienst (Test hat keinen) kommt die ehrliche 503-Antwort - nicht 403.
  for (const rolle of ['mitarbeiter', 'inhaber']) {
    const r = await ruf('POST', '/api/dolmetscher/senden', nutzer(rolle), eintrag(2));
    assert.notEqual(r.code, 403, rolle);
    assert.ok([200, 503].includes(r.code), `${rolle}: ${r.code} ${r.text}`);
  }
  for (const rolle of ['lesen', 'mitarbeiter', 'inhaber']) assert.equal((await ruf('GET', '/api/dolmetscher/verlauf', nutzer(rolle))).code, 200, `Verlauf ${rolle}`);
  assert.equal((await ruf('GET', '/api/dolmetscher/senden', nutzer('inhaber'))).code, 405);
  assert.equal((await ruf('GET', '/api/dolmetscher/stand', nutzer('mitarbeiter'))).code, 403);
  assert.equal((await ruf('GET', '/api/dolmetscher/stand', nutzer('inhaber'))).code, 200);
});

// --- Darstellung und Bedienung -----------------------------------------------------

const quelle = fs.readFileSync(new URL('../ansichten/dolmetscher.mjs', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function oberflaeche({ rolle = 'mitarbeiter', schreiben } = {}) {
  const feld = { value: '', maxLength: 500, focus() {}, innerHTML: '', disabled: false, textContent: '' };
  const dom = { '#dmText': feld, '#dmZaehler': { textContent: '' }, '#dmMeldung': { innerHTML: '' }, '#dmSenden': { disabled: false, textContent: 'An Kadir senden' }, '#dmVon': { focus() {} } };
  const toasts = []; const gespeichert = {};
  const api = vm.runInNewContext(`${quelle}\n({ dm, statusHtml, verlaufHtml, formularHtml, eintragHtml, dolmetscherKlick, dolmetscherEingabe, dolmetscherAenderung })`, {
    state: { route: { view: 'dolmetscher' }, session: { benutzer: { rolle } }, capabilities: { mode: 'local' } },
    $: sel => dom[sel] || null, esc, fmtDateTime: v => v, toast: (t, k) => toasts.push([k, t]),
    istNurLesend: () => rolle === 'lesen',
    fetchEinkauf: async () => ({ verfuegbar: true, rufname: 'Kadir', absender: ['Paul', 'Lena'], eintraege: [], wartend: 0, dienst: { zustand: 'laeuft' }, maxZeichen: 500 }),
    orgSchreiben: schreiben || (async () => ({ ok: true })), render() {}, emptyState: (a, b) => `<div class="empty">${a} ${b}</div>`, stoerungState: () => 'STOERUNG',
    dolmetscherKarte: () => 'DIENSTKARTE', ensureDolmetscher() {}, setTimeout() { return 1; }, document: { hidden: false },
    localStorage: { getItem: k => gespeichert[k] ?? null, setItem: (k, v) => { gespeichert[k] = v; } },
    crypto: { randomUUID: (() => { let n = 0; return () => `uuid-${++n}-test-id`; })() }, Date, Math, Number, Array, String, JSON, Promise,
  });
  api.dm.daten = { verfuegbar: true, rufname: 'Kadir', absender: ['Paul', 'Lena'], eintraege: [], wartend: 0, dienst: { zustand: 'laeuft', text: null }, maxZeichen: 500, test: false, unlesbar: 0 };
  const tick = () => new Promise(r => setImmediate(r));
  return { ...api, dom, toasts, gespeichert, tick };
}

test('Formular: Von-Auswahl und Knopf mit dem Namen des Abholers; ohne Pflichtangaben wird nichts gesendet; Text wird maskiert', async () => {
  const geschrieben = [];
  const o = oberflaeche({ schreiben: async (p, b) => { geschrieben.push([p, b]); return { ok: true }; } });
  const html = o.formularHtml(o.dm.daten);
  assert.match(html, /<option value="Paul">Paul<\/option>/);
  assert.match(html, /An Kadir senden/);
  assert.match(html, /maxlength="500"/);
  const klick = () => o.dolmetscherKlick({ target: { closest: s => (s === '[data-dm-senden]' ? {} : null) } });
  assert.equal(klick(), true);
  await o.tick();
  assert.equal(geschrieben.length, 0, 'ohne Absender und Text kein Aufruf');
  assert.match(o.dm.meldung.text, /von wem/);
  o.dm.von = 'Paul'; await klick(); await o.tick();
  assert.match(o.dm.meldung.text, /Nachricht schreiben/);
  assert.equal(geschrieben.length, 0);
  o.dm.text = '<b>Bitte</b> abholen';
  assert.match(o.formularHtml(o.dm.daten), /&lt;b&gt;Bitte&lt;\/b&gt; abholen/);
});

test('Senden per Klick: Doppelklick schickt genau einmal, der Text wird danach geleert, ein Fehler laesst ihn stehen und behaelt dieselbe ID', async () => {
  const aufrufe = []; let freigeben;
  const warten = new Promise(r => { freigeben = r; });
  const o = oberflaeche({ schreiben: async (p, b) => { aufrufe.push([p, JSON.parse(JSON.stringify(b))]); await warten; return { ok: true }; } });
  o.dm.von = 'Paul'; o.dm.text = 'Bitte morgen früh abholen';
  const klick = () => o.dolmetscherKlick({ target: { closest: s => (s === '[data-dm-senden]' ? {} : null) } });
  klick(); klick(); klick();
  await o.tick();
  assert.equal(aufrufe.length, 1, 'Sperre gegen Doppelklick');
  assert.equal(o.dom['#dmSenden'].disabled, true);
  assert.equal(aufrufe[0][0], '/api/dolmetscher/senden');
  assert.deepEqual(aufrufe[0][1], { id: 'uuid-1-test-id', von: 'Paul', text: 'Bitte morgen früh abholen' });
  freigeben(); await o.tick(); await o.tick();
  assert.equal(o.dm.text, ''); assert.equal(o.dom['#dmText'].value, ''); assert.equal(o.dm.id, null);
  assert.equal(o.dom['#dmSenden'].disabled, false);
  assert.deepEqual(o.toasts.at(-1), ['ok', 'Gespeichert – die Nachricht geht gleich an Kadir.']);
  // Fehlerfall: Text und ID bleiben.
  const fehl = oberflaeche({ schreiben: async () => { throw new Error('Der Dolmetscher läuft gerade nicht.'); } });
  fehl.dm.von = 'Lena'; fehl.dm.text = 'Hol das';
  fehl.dolmetscherKlick({ target: { closest: s => (s === '[data-dm-senden]' ? {} : null) } });
  await fehl.tick(); await fehl.tick();
  assert.equal(fehl.dm.text, 'Hol das'); assert.equal(fehl.dm.id, 'uuid-1-test-id');
  assert.match(fehl.dm.meldung.text, /läuft gerade nicht/);
  // Aendert man danach den Text, bekommt er eine neue ID (sonst ginge er als "doppelt" verloren).
  fehl.dolmetscherEingabe({ target: { closest: s => (s === '[data-dm-text]' ? { value: 'Hol das bitte', maxLength: 500 } : null) } });
  assert.equal(fehl.dm.id, null); assert.equal(fehl.dm.text, 'Hol das bitte');
});

test('Auswahl "Von" wird im Browser gemerkt und beim naechsten Mal vorgewaehlt', () => {
  const o = oberflaeche();
  o.dolmetscherAenderung({ target: { closest: s => (s === '[data-dm-von]' ? { value: 'Lena' } : null) } });
  assert.equal(o.gespeichert['tp-dolmetscher-von'], 'Lena');
  o.dm.von = '';
  assert.match(o.formularHtml(o.dm.daten), /<option value="Lena" selected>/);
});

test('Rollen in der Ansicht: "lesen" kann nur ansehen, ohne Dienst ist der Knopf gesperrt, Testbetrieb und Stoerung stehen im Klartext', () => {
  const lesen = oberflaeche({ rolle: 'lesen' });
  assert.match(lesen.statusHtml(lesen.dm.daten), /nur ansehen, nicht schreiben/);
  assert.match(lesen.formularHtml(lesen.dm.daten), /data-dm-senden disabled/);
  const aus = oberflaeche();
  aus.dm.daten = { ...aus.dm.daten, dienst: { zustand: 'gestoppt', text: null } };
  assert.match(aus.statusHtml(aus.dm.daten), /notice crit[^>]*><b>Der Dolmetscher läuft gerade nicht.*Kadir direkt an/);
  assert.match(aus.formularHtml(aus.dm.daten), /data-dm-senden disabled/);
  aus.dm.daten = { ...aus.dm.daten, dienst: { zustand: 'laeuft' }, test: true };
  assert.match(aus.statusHtml(aus.dm.daten), /Testbetrieb.*nicht an Kadir/);
});

test('Verlauf in der Ansicht: Zeit, Von, Text, Status und Antwort; Texte werden maskiert, Leerzustand sagt was zu tun ist', () => {
  const o = oberflaeche();
  const d = { ...o.dm.daten, eintraege: [
    { id: 'a', zeit: '2026-12-14T08:00:00Z', von: 'Paul', text: 'Bitte <b>holen</b>', status: 'zugestellt', grund: null, antworten: [{ zeit: '2026-12-14T08:10:00Z', text: 'Ich komme um 9.', sprache: 'Türkisch', zustellfehler: null }] },
    { id: 'b', zeit: '2026-12-14T08:20:00Z', von: 'Lena', text: 'Zweite', status: 'fehler', grund: 'Die Nachricht ist nicht angekommen. Bitte Kadir direkt anrufen.', antworten: [] },
    { id: 'c', zeit: '2026-12-14T08:30:00Z', von: 'Paul', text: 'Dritte', status: 'wartet', grund: null, antworten: [] },
  ] };
  const html = o.verlaufHtml(d);
  assert.match(html, /Von Paul/); assert.match(html, /&lt;b&gt;holen&lt;\/b&gt;/); assert.doesNotMatch(html, /<b>holen/);
  assert.match(html, /Antwort von Kadir.*aus dem Türkisch übersetzt/s); assert.match(html, /Ich komme um 9\./);
  assert.match(html, /nicht zugestellt/); assert.match(html, /Kadir direkt anrufen/);
  assert.match(html, /wird gesendet/);
  assert.match(o.verlaufHtml({ ...d, eintraege: [] }), /Noch keine Nachrichten/);
});

test('Navigation: Seite fuer Mitarbeiter sichtbar (kein data-nur-inhaber, keine Inhaber-Rolle im Router), Dienstkarte nur fuer den Inhaber', () => {
  const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(index, /<a href="#\/dolmetscher" data-nav="dolmetscher">/);
  const router = fs.readFileSync(new URL('../kern/router.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(router, /dolmetscher: 'inhaber'/);
  assert.match(quelle, /\$\{inhaber \? dolmetscherKarte\(\) : ''\}/);
  assert.match(quelle, /if \(inhaber\) ensureDolmetscher\(\)/);
});
