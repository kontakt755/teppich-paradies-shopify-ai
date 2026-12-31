/**
 * Dubletten im Aufgabeneingang (Schnell erfassen, Liste einfuegen): Doppelklick, parallele Erfassung,
 * Wiederholung nach abgerissener Antwort. Der echte Dialog-Code spricht hier direkt mit der echten API auf
 * einer Wegwerf-Ablage - kein Netz, nur erfundene Aufgaben. Gegenprobe in jedem Block: verschiedene
 * Aufgaben mit gleichem Namen bleiben getrennt, zusammengelegt oder geloescht wird nie.
 */
import { PRIVAT_DIR } from './_testumgebung.mjs';   // zuerst: TP_PRIVAT_DIR auf einen Wegwerf-Ordner
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import vm from 'node:vm';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { handleApi } from '../../../scripts/serve-dashboard.mjs';
import { neueKennung } from '../lib/druckliste.mjs';

const chef = { kuerzel: 'chef', rolle: 'inhaber' };
const anna = { kuerzel: 'anna', rolle: 'mitarbeiter' };
const ben = { kuerzel: 'ben', rolle: 'mitarbeiter' };

function ablage() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-dubletten-'));
  const api = createApi({ gh: async () => '', root: dir, privatDirPath: dir });
  const datei = path.join(dir, 'organisation', 'eintraege.json');
  return { api, alle: () => (fs.existsSync(datei) ? JSON.parse(fs.readFileSync(datei, 'utf8')).eintraege : []) };
}
const titelVon = liste => liste.map(e => e.titel).sort();
const tick = async () => { for (let i = 0; i < 5; i += 1) await new Promise(r => setImmediate(r)); };

/** POST /api/org/neu durch die echte Server-Route, ohne Port. */
async function sende(rumpf, benutzer) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(rumpf))]), {
    method: 'POST', url: '/api/org/neu', headers: { host: '127.0.0.1', 'content-type': 'application/json' }, socket: {} });
  const r = { status: null, daten: null };
  const res = { setHeader() {}, writeHead(status) { r.status = status; return this; }, end(b) { r.daten = JSON.parse(String(b)); } };
  await handleApi(req, res, '/api/org/neu', benutzer);
  return r;
}
const imServer = titel => JSON.parse(fs.readFileSync(path.join(PRIVAT_DIR, 'organisation', 'eintraege.json'), 'utf8'))
  .eintraege.filter(e => e.titel === titel).length;

const dialogCode = fs.readFileSync(new URL('../ansichten/organisation/dialoge.mjs', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');

/**
 * Der Erfassungsdialog ohne Browser. `netz(pfad, rumpf, senden)` spielt die Leitung: `senden()` fuehrt die
 * Anfrage auf dem Server aus; wirft `netz` danach, ist gespeichert, aber die Antwort kam nie an.
 */
function browser(api, benutzer, { jetzt = () => Date.now() } = {}) {
  const u = { netz: async (_p, _r, senden) => senden(), toasts: [], timer: [], felder: {}, wahl: {} };
  const root = {
    hoerer: [], kind: null,
    get firstElementChild() { return this.kind; },
    set innerHTML(html) {
      if (this.kind) this.kind.isConnected = false;
      this.kind = html ? { isConnected: true } : null;
      u.felder = {};
      if (!html) return;
      for (const [, id] of html.matchAll(/<(?:textarea|button|input|div|select)[^>]*\bid="(\w+)"/g)) {
        u.felder[id] = { id, value: '', disabled: false, hoerer: {}, focus() {}, setSelectionRange() {},
          addEventListener(typ, fn) { this.hoerer[typ] = fn; } };
      }
      if (u.felder.orgListeMir) u.felder.orgListeMir.checked = true;
    },
    addEventListener(_typ, fn) { this.hoerer.push(fn); },
    querySelector(sel) { const i = /data-org-liste-an="(\d+)"/.exec(sel)?.[1]; return i === undefined ? null : { checked: u.wahl[i] !== false }; },
  };
  const wege = { '/api/org/neu': 'orgNeu', '/api/org/liste-einfuegen': 'orgListeEinfuegen' };
  const modul = vm.runInNewContext(`${dialogCode}\n({ openOrgSchnell, openOrgListe })`, {
    $: sel => (sel === '#dialogRoot' ? root : u.felder[sel.slice(1)] || null),
    esc: v => String(v ?? ''), fmtDate: String, toast: t => u.toasts.push(t), neueKennung,
    setTimeout: fn => u.timer.push(fn), clearTimeout: n => { if (n) u.timer[n - 1] = null; },
    Date: class extends Date { static now() { return jetzt(); } },
    org: { liste: { team: [], bereiche: [], ich: benutzer.kuerzel }, entwurf: null },
    kunden: {}, navigate() {}, render() {}, orgFrisch() {}, ORG_STATUS_LABEL: {}, ORG_PRIO_WAHL: { NORMAL: 'normal' },
    orgSchreiben: async (pfad, roh) => {
      const rumpf = JSON.parse(JSON.stringify(roh));
      if (pfad === '/api/org/analyse') return api.orgAnalyse({ ...rumpf, benutzer });
      return u.netz(pfad, rumpf, () => api[wege[pfad]](rumpf, { benutzer }));
    },
  });
  // Wie im Browser: ein gesperrter Knopf loest keinen Klick aus.
  u.klick = id => {
    if (u.felder[id]?.disabled) return;
    for (const fn of [...root.hoerer]) fn({ target: { closest: s => (s === `#${id}` ? u.felder[id] || {} : null) } });
  };
  u.strgEnter = () => u.felder.orgText.hoerer.keydown({ ctrlKey: true, key: 'Enter', preventDefault() {} });
  u.tippe = text => { u.felder.orgText.value = text; u.felder.orgText.hoerer.input(); };
  u.vorschlagLaden = async () => { const f = u.timer.splice(0); f.forEach(fn => fn?.()); await tick(); };
  u.schliessen = () => { root.innerHTML = ''; };
  u.offen = () => Boolean(root.kind);
  return Object.assign(u, modul);
}
const antwortVerloren = async (_p, _r, senden) => { senden(); throw new TypeError('Failed to fetch'); };
const nieAngekommen = async () => { throw new TypeError('Failed to fetch'); };
const normal = async (_p, _r, senden) => senden();

// ---------------------------------------------------------------- Doppelklick

test('Doppelklick und doppeltes Strg+Enter auf Speichern legen eine Aufgabe an', async () => {
  for (const ausloesen of [u => u.klick('orgSpeichern'), u => u.strgEnter()]) {
    const { api, alle } = ablage(), u = browser(api, anna);
    u.openOrgSchnell(); u.tippe('Musterregal auffüllen');
    ausloesen(u); ausloesen(u); await tick();
    assert.deepEqual(titelVon(alle()), ['Musterregal auffüllen']);
  }
});

test('Doppelklick auf "Als einzelne Aufgaben anlegen" legt jede Teilaufgabe einmal an', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Musterregal sortieren und Schaufenster putzen'); await u.vorschlagLaden();
  u.klick('orgTeilen'); u.klick('orgTeilen'); await tick();
  assert.deepEqual(titelVon(alle()), ['Musterregal sortieren', 'Schaufenster putzen']);
});

// ---------------------------------------------------------------- Wiederholung nach Abbruch

test('Antwort verloren, nochmal Speichern: dieselbe Aufgabe, kein zweiter Eintrag', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Musterregal auffüllen');
  u.netz = antwortVerloren; u.klick('orgSpeichern'); await tick();
  assert.ok(u.offen(), 'nach dem Fehler bleibt der Text stehen');
  u.netz = normal; u.klick('orgSpeichern'); await tick();
  assert.equal(alle().length, 1);
  assert.match(u.toasts.at(-1), /schon gespeichert/);
});

test('ein verspaeteter Vorschlag zwischen Fehler und Wiederholung macht daraus keine zweite Aufgabe', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Kunde Mustermann morgen dringend zurückrufen');
  u.netz = antwortVerloren; u.klick('orgSpeichern'); await tick();
  await u.vorschlagLaden();
  u.netz = normal; u.klick('orgSpeichern'); await tick();
  assert.equal(alle().length, 1);
});

test('Dialog nach verlorener Antwort geschlossen und derselbe Text neu erfasst: ein Eintrag', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Musterregal auffüllen');
  u.netz = antwortVerloren; u.klick('orgSpeichern'); await tick();
  u.schliessen();
  u.netz = normal; u.openOrgSchnell(); u.tippe('Musterregal auffüllen'); u.klick('orgSpeichern'); await tick();
  assert.equal(alle().length, 1);
});

test('nie angekommene Anfrage: die Wiederholung legt die Aufgabe an', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Musterregal auffüllen');
  u.netz = nieAngekommen; u.klick('orgSpeichern'); await tick();
  assert.equal(alle().length, 0);
  u.netz = normal; u.klick('orgSpeichern'); await tick();
  assert.equal(alle().length, 1);
});

test('Teilaufgaben: bricht die zweite ab, ergaenzt die Wiederholung nur das Fehlende', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Musterregal sortieren und Schaufenster putzen'); await u.vorschlagLaden();
  let n = 0;
  u.netz = async (_p, _r, senden) => { n += 1; if (n === 2) throw new TypeError('Failed to fetch'); return senden(); };
  u.klick('orgTeilen'); await tick();
  assert.deepEqual(titelVon(alle()), ['Musterregal sortieren']);
  u.klick('orgTeilen'); await tick();
  assert.deepEqual(titelVon(alle()), ['Musterregal sortieren', 'Schaufenster putzen']);
});

test('Liste einfuegen: Wiederholung nach verlorener Antwort verdoppelt nichts, gleichnamige Zeilen bleiben beide', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgListe();
  u.felder.orgListeText.value = '- [Kunden] Rückruf erledigen\n- [Kunden] Rückruf erledigen\n- [Laden] Regal putzen';
  u.klick('orgListeVorschau'); await tick();
  u.netz = antwortVerloren; u.klick('orgListeSpeichern'); await tick();
  assert.equal(alle().length, 3);
  u.netz = normal; u.klick('orgListeSpeichern'); await tick();
  assert.deepEqual(titelVon(alle()), ['Regal putzen', 'Rückruf erledigen', 'Rückruf erledigen']);
});

test('spaete Antwort schliesst keinen inzwischen neu geoeffneten Dialog (Schnell erfassen und Liste)', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  let weiter;
  u.netz = async (_p, _r, senden) => { await new Promise(r => { weiter = r; }); return senden(); };
  u.openOrgSchnell(); u.tippe('Musterregal auffüllen'); u.klick('orgSpeichern'); await tick();
  u.schliessen(); u.openOrgSchnell(); u.tippe('Schaufenster putzen'); await u.vorschlagLaden();
  weiter(); await tick();
  assert.ok(u.offen(), 'der zweite Dialog bleibt offen');
  assert.equal(u.felder.orgText.value, 'Schaufenster putzen');
  u.netz = normal; u.klick('orgSpeichern'); await tick();
  assert.deepEqual(titelVon(alle()), ['Musterregal auffüllen', 'Schaufenster putzen']);

  u.openOrgListe(); u.felder.orgListeText.value = '- [Laden] Regal putzen'; u.klick('orgListeVorschau'); await tick();
  u.netz = async (_p, _r, senden) => { await new Promise(r => { weiter = r; }); return senden(); };
  u.klick('orgListeSpeichern'); await tick();
  u.schliessen(); u.openOrgSchnell(); u.tippe('Kasse zählen');
  weiter(); await tick();
  assert.ok(u.offen());
  assert.equal(u.felder.orgText.value, 'Kasse zählen');
  assert.equal(alle().length, 3);
});

test('Neustart des Dienstes zwischen Speichern und Wiederholung: weiterhin ein Eintrag', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-dubletten-'));
  const dienst = () => createApi({ gh: async () => '', root: dir, privatDirPath: dir });
  const roh = { titel: 'Musterregal auffüllen', vorgangId: neueKennung() };
  const erst = dienst().orgNeu(roh, { benutzer: anna });
  const zweit = dienst().orgNeu(roh, { benutzer: anna });
  assert.equal(zweit.wiederholt, true);
  assert.equal(zweit.eintrag.id, erst.eintrag.id);
});

// ---------------------------------------------------------------- Gleicher Name, andere Aufgabe

test('dieselbe Aufgabe bewusst zweimal erfasst (nach Erfolg): zwei Eintraege', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  for (let i = 0; i < 2; i += 1) { u.openOrgSchnell(); u.tippe('Musterregal auffüllen'); u.klick('orgSpeichern'); await tick(); }
  assert.equal(alle().length, 2);
  assert.equal(new Set(alle().map(e => e.id)).size, 2);
});

test('gleicher Text bei zwei Kunden: auch nach verlorener Antwort zwei Aufgaben', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell('', { art: 'kunde', id: 'eins@example.invalid', titel: 'Kunde Eins' }); u.tippe('Muster nachschicken');
  u.netz = antwortVerloren; u.klick('orgSpeichern'); await tick();
  u.netz = normal;
  u.openOrgSchnell('', { art: 'kunde', id: 'zwei@example.invalid', titel: 'Kunde Zwei' }); u.tippe('Muster nachschicken');
  u.klick('orgSpeichern'); await tick();
  assert.deepEqual(alle().map(e => e.verknuepft.id).sort(), ['eins@example.invalid', 'zwei@example.invalid']);
});

test('nach dem Fehler geaenderter Text ist eine neue Aufgabe - keine Eingabe geht verloren', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Musterregal auffüllen');
  u.netz = antwortVerloren; u.klick('orgSpeichern'); await tick();
  u.netz = normal; u.tippe('Musterregal im Flur auffüllen'); u.klick('orgSpeichern'); await tick();
  assert.deepEqual(titelVon(alle()), ['Musterregal auffüllen', 'Musterregal im Flur auffüllen']);
});

test('ein alter Fehlversuch verschluckt keine spaetere gleichnamige Aufgabe', async () => {
  let uhr = 1_000_000;
  const { api, alle } = ablage(), u = browser(api, anna, { jetzt: () => uhr });
  u.openOrgSchnell(); u.tippe('Müll rausbringen');
  u.netz = antwortVerloren; u.klick('orgSpeichern'); await tick(); u.schliessen();
  uhr += 11 * 60_000;
  u.netz = normal; u.openOrgSchnell(); u.tippe('Müll rausbringen'); u.klick('orgSpeichern'); await tick();
  assert.equal(alle().length, 2);
});

test('abgebrochene Eingabe vererbt ihren Titel nicht an die naechste Aufgabe', async () => {
  const { api, alle } = ablage(), u = browser(api, anna);
  u.openOrgSchnell(); u.tippe('Musterregal auffüllen'); await u.vorschlagLaden(); u.schliessen();
  u.openOrgSchnell(); u.tippe('Schaufenster putzen'); u.klick('orgSpeichern'); await tick();
  assert.deepEqual(titelVon(alle()), ['Schaufenster putzen']);
});

// ---------------------------------------------------------------- Server: parallel, Rollen, Grenzen

test('Server: gleiche Kennung = ein Eintrag; Bearbeitung und Erledigung dazwischen bleiben erhalten', () => {
  const { api, alle } = ablage();
  const roh = { titel: 'Musterregal auffüllen', bereich: 'Laden', vorgangId: neueKennung() };
  const erst = api.orgNeu(roh, { benutzer: anna });
  assert.equal(erst.wiederholt, undefined);
  api.orgAendern({ id: erst.eintrag.id, felder: { titel: 'Musterregal hinten auffüllen', status: 'DONE' } }, { benutzer: chef });
  const vorher = alle();
  const zweit = api.orgNeu(roh, { benutzer: anna });
  assert.equal(zweit.wiederholt, true);
  assert.equal(zweit.eintrag.id, erst.eintrag.id);
  assert.deepEqual(alle(), vorher, 'die Wiederholung aendert nichts am Bestand');
});

test('Server: gleiche Kennung mit anderem Inhalt wird abgelehnt, ungueltige Kennung ebenso', () => {
  const { api, alle } = ablage(), vorgangId = neueKennung();
  api.orgNeu({ titel: 'Musterregal auffüllen', vorgangId }, { benutzer: anna });
  assert.throws(() => api.orgNeu({ titel: 'Schaufenster putzen', vorgangId }, { benutzer: anna }), e => e.status === 409);
  assert.throws(() => api.orgNeu({ titel: 'Schaufenster putzen', vorgangId: 'x' }, { benutzer: anna }), e => e.status === 400);
  // Eine Liste ist ganz oder gar nicht: der Konflikt in Zeile 2 legt auch Zeile 1 nicht an.
  assert.throws(() => api.orgListeEinfuegen({ speichern: true, zeilen: [{ titel: 'Neu' }, { titel: 'Anders', vorgangId }] }, { benutzer: anna }), e => e.status === 409);
  assert.equal(alle().length, 1);
});

test('Server-Route: zehn gleichzeitige Anfragen mit einer Kennung = ein Eintrag, mit eigenen Kennungen = zehn', async () => {
  const zehn = rumpf => Promise.all(Array.from({ length: 10 }, () => sende(rumpf(), anna)));
  const vorgangId = neueKennung();
  const antworten = await zehn(() => ({ titel: 'Parallel gleich', vorgangId }));
  assert.deepEqual(antworten.map(r => r.status), Array(10).fill(200));
  assert.equal(new Set(antworten.map(r => r.daten.eintrag.id)).size, 1);
  assert.equal(imServer('Parallel gleich'), 1);
  await zehn(() => ({ titel: 'Parallel verschieden', vorgangId: neueKennung() }));
  assert.equal(imServer('Parallel verschieden'), 10, 'keine gleichnamige Aufgabe geht verloren');
});

test('Server-Route: Rolle "lesen" legt auch mit bekannter Kennung nichts an und bekommt keinen Eintrag zurueck', async () => {
  const roh = { titel: 'Nur fuer Schreibende', vorgangId: neueKennung() };
  await sende(roh, anna);
  const r = await sende(roh, { kuerzel: 'lena', rolle: 'lesen' });
  assert.equal(r.status, 403);
  assert.equal(r.daten.eintrag, undefined);
  assert.equal(imServer('Nur fuer Schreibende'), 1);
});

test('Server: zwei Personen erfassen gleichzeitig dasselbe - beide Eintraege bleiben, jeder mit seinem Besitzer', () => {
  const { api, alle } = ablage();
  api.orgNeu({ titel: 'Kunde Mustermann zurückrufen', vorgangId: neueKennung() }, { benutzer: anna });
  api.orgNeu({ titel: 'Kunde Mustermann zurückrufen', vorgangId: neueKennung() }, { benutzer: ben });
  api.orgNeu({ titel: 'Kunde Mustermann zurückrufen' }, { benutzer: ben });   // alter Reiter ohne Kennung: wie bisher
  assert.deepEqual(alle().map(e => e.besitzer), ['anna', 'ben', 'ben']);
});

test('Server: eine fremde Kennung gibt niemandem einen privaten Eintrag heraus, auch nicht dem Inhaber', () => {
  const { api, alle } = ablage(), vorgangId = neueKennung();
  const roh = { typ: 'NOTE', titel: 'Private Idee', sichtbarkeit: 'PRIVAT', vorgangId };
  const privat = api.orgNeu(roh, { benutzer: anna }).eintrag;
  for (const benutzer of [ben, chef]) {
    const r = api.orgNeu(roh, { benutzer });
    assert.notEqual(r.eintrag.id, privat.id);
    assert.equal(r.eintrag.besitzer, benutzer.kuerzel);
  }
  assert.equal(alle().length, 3);
});

test('Hinweis "Gibt es das schon?" sieht nur Freigegebenes: Privates anderer bleibt unerwaehnt, Team-Aufgaben nicht', () => {
  const { api } = ablage();
  api.orgNeu({ titel: 'Musterregal auffüllen', sichtbarkeit: 'PRIVAT' }, { benutzer: anna });
  assert.equal(api.orgAnalyse({ text: 'Musterregal auffüllen', benutzer: ben }).doppelgaenger.length, 0);
  api.orgNeu({ titel: 'Musterregal auffüllen' }, { benutzer: anna });
  assert.equal(api.orgAnalyse({ text: 'Musterregal auffüllen', benutzer: ben }).doppelgaenger.length, 1);
});
