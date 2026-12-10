// Fehlersuche Control Center 2026-12-07: je Befund ein Test, der vor der Korrektur fehlschlug.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { normalizeTask } from '../lib/model.mjs';
import * as akquiseRegeln from '../lib/akquise.mjs';

// Modulquelltext ohne import/export, damit er in einer vm mit Platzhaltern laeuft (Muster wie in
// packstation-wareneingang-sicherheit.test.mjs).
const quelltext = datei => fs.readFileSync(new URL(`../ansichten/${datei}.mjs`, import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');
const tick = () => new Promise(r => setImmediate(r));
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

test('Arbeit: Faelligkeit zaehlt den Kalendertag in Berlin, nicht in UTC', () => {
  const aufgabe = { number: 1, title: 'Beispiel', state: 'open', html_url: 'https://github.com/x/y/issues/1',
    labels: ['status:geplant', 'priority:p2', 'area:google'], assignee: null,
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', closed_at: null };
  // 08.12. 00:30 Uhr in Berlin = 07.12. 23:30 UTC: eine Aufgabe mit Frist 08.12. ist heute faellig.
  const nachMitternacht = new Date('2026-12-07T23:30:00Z');
  assert.equal(normalizeTask({ ...aufgabe, body: 'Frist: 2026-12-08' }, { now: nachMitternacht }).daysToDue, 0);
  // ... und eine mit Frist 07.12. ist seit gestern ueberfaellig.
  const gestern = normalizeTask({ ...aufgabe, body: 'Frist: 2026-12-07' }, { now: nachMitternacht });
  assert.equal(gestern.daysToDue, -1);
  assert.equal(gestern.overdue, true);
  // Tagsueber bleibt alles wie bisher.
  assert.equal(normalizeTask({ ...aufgabe, body: 'Frist: 2026-12-08' }, { now: new Date('2026-12-07T12:00:00Z') }).daysToDue, 1);
});

function auftragsfluss({ ok = true } = {}) {
  const aufrufe = [];
  let freigeben;
  const ctx = {
    state: { route: { view: 'einkauf', params: new URLSearchParams() } }, $: () => null, esc, fmtDateTime: String, plural: String,
    toast() {}, fetchEinkauf: async () => ({}), istNurLesend: () => false, render() {}, kunden: {},
    musterEigen: () => false, stufeVon: () => 0, wartetage: () => 0, kettelwegNoetig: () => false, musterSchritt: () => null,
    musterwegVon: () => null, versandRueckmeldung: text => ({ text, ton: null }), kundenmailKandidaten: () => [],
    kundenmailFeld: () => '', kundenmailGewaehlt: () => null, LIEFERWEG_WORT: {}, istLagerware: () => false,
    lieferwegVon: () => null, selbstStand: () => null, kettlerAbholort: () => null, URLSearchParams,
    fetch: (pfad, init) => { aufrufe.push(JSON.parse(init.body)); return new Promise(r => { freigeben = r; }); },
  };
  const api = vm.runInNewContext(quelltext('einkauf/auftragsfluss') + '\n({ einkaufKlickStatus })', ctx);
  const knopf = { dataset: { afOrder: 'o1', afItem: 'i1', afStatus: 'geliefert' }, disabled: false };
  const klick = () => api.einkaufKlickStatus({ target: { closest: s => s === '[data-af-set]' ? knopf : null }, preventDefault() {} });
  const antworten = () => freigeben({ ok, status: ok ? 200 : 500, json: async () => (ok ? { eintrag: { status: 'geliefert' } } : { error: 'Testfehler' }) });
  return { aufrufe, knopf, klick, antworten };
}

test('Einkauf: Statusknopf (z. B. „Ist eingetroffen“) bucht bei Doppelklick nur einmal', async () => {
  const u = auftragsfluss();
  assert.equal(u.klick(), true);
  assert.equal(u.klick(), true);
  await tick();
  assert.equal(u.aufrufe.length, 1, 'zweiter Klick waehrend der Anfrage darf nichts senden');
  assert.equal(u.knopf.disabled, true);
  u.antworten();
  await tick();
  assert.equal(u.aufrufe.length, 1);
});

test('Einkauf: nach einem Fehler ist der Statusknopf wieder klickbar', async () => {
  const u = auftragsfluss({ ok: false });
  u.klick();
  await tick();
  u.antworten();
  await tick(); await tick();
  assert.equal(u.knopf.disabled, false, 'erneuter Versuch muss moeglich sein');
  u.klick();
  await tick();
  assert.equal(u.aufrufe.length, 2);
});

test('Laden: „Aufgabe speichern“ doppelt abgeschickt legt die Aufgabe nur einmal an', async () => {
  const geschrieben = [], offen = [];
  const ctx = {
    state: { route: { view: 'laden' } }, esc, toast() {}, since: String, render() {}, istNurLesend: () => false,
    stoerungState: () => '', liegtZuLange: () => false, teileSpalte: () => [], wochenZeile: () => '',
    fetchEinkauf: async () => ({ verfuegbar: true }), document: { body: { classList: { toggle() {} } }, querySelectorAll: () => [] },
    setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {},
    orgSchreiben: (pfad, rumpf) => { geschrieben.push({ pfad, rumpf }); return new Promise(r => { offen.push(r); }); },
  };
  const api = vm.runInNewContext(quelltext('laden') + '\n({ ladenAbsenden, ladenKlick })', ctx);
  const form = { elements: { art: { value: 'Sonstiges' }, text: { value: 'Rolle 4 m zuschneiden' } } };
  const absenden = () => api.ladenAbsenden({ target: { closest: s => s === '[data-laden-form]' ? form : null }, preventDefault() {} });
  absenden();
  absenden();
  await tick();
  assert.equal(geschrieben.length, 1, 'Enter und Klick kurz hintereinander duerfen keine zweite Aufgabe anlegen');
  // Ein Klick auf eine andere Zeile ("Gesehen") waehrenddessen geht trotzdem durch.
  const gesehen = { dataset: { ladenGesehen: 'beleg:1' } };
  api.ladenKlick({ target: { closest: s => s === '[data-laden-gesehen]' ? gesehen : null } });
  await tick();
  assert.equal(geschrieben.length, 2, 'andere Zeilen bleiben klickbar');
  for (const r of offen) r({ ok: true });
  await tick(); await tick();
  absenden();
  await tick();
  assert.equal(geschrieben.length, 3, 'nach dem Speichern geht die naechste Aufgabe wieder');
});

test('Neue Aufträge: Website-Link aus der Firmenliste wird nur als http(s) verlinkt', () => {
  const api = vm.runInNewContext(quelltext('akquise') + '\n({ akquise, viewAkquise })', {
    ...akquiseRegeln, state: { route: { view: 'akquise' } }, esc, fmtDate: v => v, fmtDateTime: v => v,
    istNurLesend: () => false, render() {}, toast() {}, setTimeout() {},
  });
  api.akquise.daten = { verfuegbar: true, vorlage: '', firmen: [
    { id: 'eins', name: 'Muster Wohnbau', kontakt: 'kontakt@muster.example', status: 'neu', website: 'javascript:alert(1)' },
  ] };
  api.akquise.gewaehlt = 'eins';
  assert.doesNotMatch(api.viewAkquise(), /href="javascript:/i);
  // Ohne Kontakt ("Kontakt fehlt – Website ansehen") ebenso.
  api.akquise.daten.firmen[0].kontakt = '';
  assert.doesNotMatch(api.viewAkquise(), /href="javascript:/i);
  // Echte Adressen bleiben verlinkt.
  api.akquise.daten.firmen[0].website = 'https://www.muster.example/';
  assert.match(api.viewAkquise(), /href="https:\/\/www\.muster\.example\/"/);
});
