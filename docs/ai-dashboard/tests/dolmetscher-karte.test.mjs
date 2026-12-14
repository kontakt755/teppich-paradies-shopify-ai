import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR und kein echter Zugang
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { vorgaengeAus, vorlageKlartext, fehlerKlartext, dienstZustand } from '../lib/dolmetscher.mjs';

// Karte "WhatsApp-Dolmetscher": nur erfundene Namen und Texte.
const JETZT = new Date('2026-12-09T10:00:00Z');

function privatMit(zeilen) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-dolmetscher-karte-'));
  if (zeilen !== undefined) {
    fs.mkdirSync(path.join(dir, 'whatsapp'));
    fs.writeFileSync(path.join(dir, 'whatsapp', 'dolmetscher-protokoll.jsonl'), Array.isArray(zeilen) ? zeilen.map(z => (typeof z === 'string' ? z : JSON.stringify(z))).join('\n') + '\n' : zeilen);
  }
  return dir;
}
const zeit = min => new Date(JETZT.getTime() - min * 60_000).toISOString();
const laeuft = () => ({ pid: 123, exit: 0 });

test('Aufbereitung: neueste zuerst, nur 10, Auftrag und Antwort mit Person und Sprache', () => {
  const zeilen = [];
  for (let i = 0; i < 12; i++) zeilen.push(JSON.stringify({ zeit: zeit(100 - i), art: 'auftrag', ok: true, von: 'Paul', de: `Auftrag ${i}`, tr: 'x', original: 'roh' }));
  zeilen.push(JSON.stringify({ zeit: zeit(1), art: 'antwort', ok: true, an: 'Paul', sprache: 'tr', de: 'Ich hole es morgen ab.', original: 'Yarın alırım' }));
  const r = vorgaengeAus(zeilen.join('\n'));
  assert.equal(r.gesamt, 13);
  assert.equal(r.vorgaenge.length, 10);
  assert.equal(r.vorgaenge[0].art, 'antwort');
  assert.equal(r.vorgaenge[0].person, 'Paul');
  assert.equal(r.vorgaenge[0].sprache, 'Türkisch');
  assert.equal(r.vorgaenge[0].text, 'Ich hole es morgen ab.');
  assert.equal(r.vorgaenge[1].text, 'Auftrag 11'); // 12 Auftraege, der juengste (i = 11) zuerst nach der Antwort
  assert.equal(r.vorgaenge[0].grund, null);
});

test('Aufbereitung: Fehler im Klartext, kaputte Zeilen werden gezaehlt statt verschluckt', () => {
  const text = [
    '{kaputt',
    JSON.stringify({ zeit: zeit(5), art: 'auftrag', ok: false, von: 'Kadir', original: 'Hol Rollen', fehler: ['Abholer ohne WhatsApp-Nummer in den Stammdaten'] }),
    JSON.stringify({ zeit: zeit(3), art: 'antwort', ok: false, an: 'Kadir', fehler: ['(#131047) Re-engagement message'] }),
    JSON.stringify({ art: 'auftrag', ok: true }),
  ].join('\n');
  const r = vorgaengeAus(text);
  assert.equal(r.unlesbar, 2);
  assert.equal(r.vorgaenge.length, 2);
  assert.equal(r.vorgaenge[0].ok, false);
  assert.match(r.vorgaenge[0].grund, /24-Stunden-Fenster/);
  assert.match(r.vorgaenge[1].grund, /WhatsApp-Nummer/);
  assert.equal(r.vorgaenge[1].text, 'Hol Rollen', 'ohne deutsche Fassung steht der Originaltext');
  assert.equal(fehlerKlartext([]), 'Nicht zugestellt.');
  assert.equal(fehlerKlartext(['x'.repeat(300)]).length, 158);
});

test('Vorlagenstatus und Dienstzustand in Klartext', () => {
  assert.deepEqual(vorlageKlartext('APPROVED'), { text: 'freigegeben', ton: 'ok' });
  assert.deepEqual(vorlageKlartext('PENDING'), { text: 'wird geprüft', ton: 'neutral' });
  assert.deepEqual(vorlageKlartext('REJECTED'), { text: 'abgelehnt', ton: 'crit' });
  assert.equal(vorlageKlartext(undefined).text, 'nicht eingereicht');
  assert.equal(vorlageKlartext('SONDERFALL').text, 'Stand unklar');
  assert.equal(dienstZustand({ pid: 5, exit: 0 }).zustand, 'laeuft');
  assert.equal(dienstZustand({ pid: null, exit: 78 }).zustand, 'gestoppt');
  assert.match(dienstZustand({ pid: null, exit: 78 }).text, /78/);
  assert.equal(dienstZustand(null).zustand, 'nicht-geladen');
  assert.equal(dienstZustand(null, false).zustand, 'unbekannt');
});

test('API: ohne Protokoll Leerzustand ohne Demo-Zahlen, Dienstzustand trotzdem da', async () => {
  const api = createApi({ privatDirPath: privatMit(), now: () => JETZT, dolmetscherDienst: () => null, vorlagenStatusLesen: async () => ({}) });
  const d = await api.dolmetscherStand();
  assert.equal(d.verfuegbar, false);
  assert.deepEqual(d.vorgaenge, []);
  assert.equal(d.dienst.zustand, 'nicht-geladen');
  assert.equal(d.fehler, null);
});

test('API: Vorgaenge, laufender Dienst und Vorlagen; Token und Rohstatus gelangen nicht in die Antwort', async () => {
  const dir = privatMit([{ zeit: zeit(10), art: 'auftrag', ok: true, von: 'Paul', de: 'Bitte 2 Rollen abholen.', tr: 'tr', original: 'o', ki: 'x', weg: 'text' }]);
  fs.writeFileSync(path.join(dir, 'whatsapp', 'zugang.json'), JSON.stringify({ token: 'test-token-nicht-ausgeben', phoneNumberId: '1', wabaId: '2' }));
  const api = createApi({ privatDirPath: dir, now: () => JETZT, dolmetscherDienst: laeuft, vorlagenStatusLesen: async () => ({ laden_auftrag_tr: 'APPROVED', laden_antwort: 'REJECTED' }) });
  const d = await api.dolmetscherStand();
  assert.equal(d.verfuegbar, true);
  assert.equal(d.dienst.zustand, 'laeuft');
  assert.equal(d.vorgaenge.length, 1);
  assert.equal(d.vorgaenge[0].person, 'Paul');
  assert.deepEqual(d.vorlagen.map(v => [v.name, v.text, v.ton]), [['laden_auftrag_tr', 'freigegeben', 'ok'], ['laden_antwort', 'abgelehnt', 'crit']]);
  assert.doesNotMatch(JSON.stringify(d), /test-token|APPROVED|REJECTED|"tr"/);
});

test('API: Vorlagenstatus wird 10 Minuten gemerkt, ein Fehler laesst ihn einfach weg', async () => {
  let abrufe = 0; let jetzt = JETZT.getTime();
  const api = createApi({ privatDirPath: privatMit(), now: () => new Date(jetzt), dolmetscherDienst: laeuft, vorlagenStatusLesen: async () => { abrufe++; return { laden_auftrag_tr: 'PENDING' }; } });
  const a = await api.dolmetscherStand();
  assert.equal(a.vorlagen[0].text, 'wird geprüft');
  assert.equal(a.vorlagen[1].text, 'nicht eingereicht');
  jetzt += 9 * 60_000; await api.dolmetscherStand();
  assert.equal(abrufe, 1);
  jetzt += 2 * 60_000; await api.dolmetscherStand();
  assert.equal(abrufe, 2);

  const kaputt = createApi({ privatDirPath: privatMit(), now: () => JETZT, dolmetscherDienst: laeuft, vorlagenStatusLesen: async () => { throw new Error('Meta nicht erreichbar'); } });
  const d = await kaputt.dolmetscherStand();
  assert.equal(d.vorlagen, null);
  assert.equal(d.dienst.zustand, 'laeuft');
});

test('API: nur das Dateiende wird gelesen, lange Protokolle liefern trotzdem die neuesten', async () => {
  const zeilen = [];
  for (let i = 0; i < 4000; i++) zeilen.push(JSON.stringify({ zeit: zeit(10000 - i), art: 'auftrag', ok: true, von: 'Paul', de: `Auftrag ${i} ${'x'.repeat(40)}` }));
  const api = createApi({ privatDirPath: privatMit(zeilen), now: () => JETZT, dolmetscherDienst: laeuft, vorlagenStatusLesen: async () => null });
  const d = await api.dolmetscherStand();
  assert.match(d.vorgaenge[0].text, /^Auftrag 3999 /);
  assert.equal(d.unlesbar, 0, 'die angeschnittene erste Zeile faellt weg, ohne als Fehler zu zaehlen');
});

test('Server: nur Inhaber sehen den Dolmetscher, Mitarbeiter und lesen bekommen 403', async () => {
  fs.mkdirSync(path.join(PRIVAT_DIR, 'whatsapp'), { recursive: true });
  fs.writeFileSync(path.join(PRIVAT_DIR, 'whatsapp', 'dolmetscher-protokoll.jsonl'), JSON.stringify({ zeit: zeit(2), art: 'auftrag', ok: true, von: 'Paul', de: 'Geheimer Testauftrag' }) + '\n');
  const { handleApi } = await import('../../../scripts/serve-dashboard.mjs');
  const ruf = async (benutzer) => {
    const res = { code: null, body: null, writeHead(c) { this.code = c; return this; }, end(b) { this.body = b; }, setHeader() {}, getHeader() { return null; } };
    await handleApi({ method: 'GET', url: '/api/dolmetscher/stand', headers: { host: 'localhost:8001' } }, res, '/api/dolmetscher/stand', benutzer);
    return { code: res.code, text: String(res.body || '') };
  };
  for (const rolle of ['mitarbeiter', 'lesen']) {
    const r = await ruf({ name: 'Ben', kuerzel: 'ben', rolle });
    assert.equal(r.code, 403, rolle);
    assert.doesNotMatch(r.text, /Geheimer/);
  }
  const r = await ruf({ name: 'Chef', kuerzel: 'chef', rolle: 'inhaber' });
  assert.equal(r.code, 200);
  assert.equal(JSON.parse(r.text).vorgaenge[0].text, 'Geheimer Testauftrag');
});

// --- Darstellung -----------------------------------------------------------------
const { dolmetscher, dolmetscherKarte } = await import('../ansichten/insights/dolmetscher.mjs');
const stand = (zusatz = {}) => ({
  verfuegbar: true, dienst: { zustand: 'laeuft', text: 'läuft' }, unlesbar: 0, gesamt: 1, fehler: null,
  vorlagen: [{ name: 'laden_auftrag_tr', titel: 'Auftrag an den Abholer', text: 'freigegeben', ton: 'ok' }, { name: 'laden_antwort', titel: 'Antwort an den Verkäufer', text: 'abgelehnt', ton: 'crit' }],
  vorgaenge: [{ zeit: '2026-12-09T09:00:00Z', art: 'antwort', person: 'Paul', text: 'Ich komme <b>später</b>.', sprache: 'Türkisch', ok: false, grund: 'WhatsApp oder die Übersetzung war nicht erreichbar.' }],
  ...zusatz,
});

test('Karte: laufender Dienst ist ruhig, Fehler und abgelehnte Vorlage fallen auf, Text wird maskiert', () => {
  dolmetscher.daten = stand();
  const html = dolmetscherKarte();
  assert.doesNotMatch(html, /notice crit/);
  assert.match(html, /Antwort \(Türkisch\)/);
  assert.match(html, /class="warnc">WhatsApp oder die Übersetzung/);
  assert.match(html, /badge p0">abgelehnt/);
  assert.match(html, /badge plain">freigegeben/);
  assert.match(html, /&lt;b&gt;später&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>später/);
});

test('Karte: steht der Dienst still, steht es rot oben; ohne Protokoll der Leerzustand', () => {
  dolmetscher.daten = stand({ dienst: { zustand: 'gestoppt', text: 'Dienst steht still (Fehlercode 78)' }, vorgaenge: [], vorlagen: null });
  const html = dolmetscherKarte();
  assert.match(html, /notice crit[^>]*><b>Der Dolmetscher läuft nicht/);
  assert.match(html, /Noch keine Vorgänge/);
  assert.doesNotMatch(html, /WhatsApp-Vorlagen bei Meta/);
  dolmetscher.daten = stand({ dienst: { zustand: 'unbekannt', text: '' }, vorgaenge: [] });
  assert.match(dolmetscherKarte(), /notice warn/);
});

test('Karte: Ladefehler zeigt die Stoerung, nicht "nichts los"', () => {
  dolmetscher.daten = { verfuegbar: false, fehler: true, hinweis: 'Das Dashboard am Mac antwortet gerade nicht.' };
  assert.match(dolmetscherKarte(), /konnten nicht geladen werden/);
});
