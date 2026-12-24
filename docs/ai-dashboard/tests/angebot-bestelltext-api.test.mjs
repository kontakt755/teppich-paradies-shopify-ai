import { PRIVAT_DIR } from './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempOrdner } from '../../../operations/tests/_tempordner.mjs';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { state } from '../kern/zustand.mjs';
import { angebotKarte, ohneBestellungListe, viewAngebotBestelltexte, ensureBestelltexte, bestelltexteAktiv } from '../ansichten/einkauf/angebot-bestelltext.mjs';

// Erfundene Daten.
function umgebung(t) {
  const dir = tempOrdner(t, 'cc-bestelltext');
  const schreibe = (rel, d) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), JSON.stringify(d)); };
  schreibe('lexikon/produkte.json', { produkte: [{ titel: 'Zorana Teppichboden', handle: 'z', produktgruppe: 'Teppichboden', varianten: [{ farbe: 'Grau (012)', rollenbreiteM: 4, einkauf: { lieferant: 'A', artikelnummer: 'XTEP4_012', farbnummer: '012', produktname: 'Teppichboden Testflor 400 cm', bestelleinheit: 'lfm' } }] }] });
  const l = (name, description) => ({ type: 'custom', name, description, quantity: 20, unitName: 'm²' });
  schreibe('lexware-angebote/angenommen.json', { version: 1, stand: '2026-12-02T08:00:00Z', angebote: [
    { id: '1', voucherNumber: 'AG900', voucherStatus: 'accepted', voucherDate: '2026-12-01', address: { name: 'Erika <b>Beispiel' }, lineItems: [l('TB Testflor #12', '4,00x5,00'), l('TB Fremdling #1', '4,00x5,00')] },
    { id: '2', voucherNumber: 'AG901', voucherStatus: 'accepted', voucherDate: '2026-12-01', address: { name: 'Nur Arbeit' }, lineItems: [l('Teppichboden verlegen', '')] },
  ] });
  const api = createApi({ root: dir, privatDirPath: dir, env: {}, gh: async () => '', now: () => new Date('2026-12-03T10:00:00Z'), shopifyZugang: async () => { throw new Error('kein Netz im Test'); } });
  return { dir, api, schreibe };
}

test('Schalter aus (Vorgabe): keine Namen, keine Texte', (t) => {
  const u = umgebung(t);
  assert.deepEqual(u.api.einkaufAngebotBestelltexte(), { aktiv: false, angebote: [] });
});

test('Schalter an: Text zum Kopieren, Angebote ohne Ware eingeklappt, nichts wird geschrieben', (t) => {
  const u = umgebung(t);
  u.schreibe('lexware-angebote/einstellungen.json', { bestelltexte: true });
  const vorher = fs.readdirSync(u.dir, { recursive: true }).sort();
  const r = u.api.einkaufAngebotBestelltexte();
  assert.deepEqual(r.angebote.map(a => [a.nummer, a.ergebnis]), [['AG900', 'teilweise']]);
  assert.match(r.angebote[0].bestellungen[0].text, /XTEP4_012/);
  assert.deepEqual(fs.readdirSync(u.dir, { recursive: true }).sort(), vorher);
  assert.deepEqual(r.ohneBestellung.map(a => a.nummer), ['AG901'], 'ausgeblendet heisst eingeklappt, nicht weg');
  assert.match(ohneBestellungListe(r.ohneBestellung), /<details[^>]*><summary>Nichts zu bestellen: 1 Angebot, ansehen<[\s\S]*AG901[\s\S]*Teppichboden verlegen/);
  const html = angebotKarte(r.angebote[0]);
  assert.ok(html.indexOf('Unklar – von Hand klären') < html.indexOf('data-kopieren'), 'Unklares steht vor dem Kopierknopf');
  assert.match(html, /<li>Achtung: 1 Position fehlt in diesem Text/);
  assert.match(html, /data-kopieren="abt-0-0"/);
  assert.match(html, /Erst prüfen, ob schon bestellt/);
  assert.doesNotMatch(html, /mailto:|<b>Beispiel|Bestellt</);
});

test('Rolle "lesen": Server antwortet 403 ohne Kundennamen, Oberflaeche ruft nicht ab', async (t) => {
  const u = umgebung(t);
  for (const von of ['lexikon/produkte.json', 'lexware-angebote/angenommen.json']) {
    fs.mkdirSync(path.dirname(path.join(PRIVAT_DIR, von)), { recursive: true });
    fs.copyFileSync(path.join(u.dir, von), path.join(PRIVAT_DIR, von));
  }
  fs.writeFileSync(path.join(PRIVAT_DIR, 'lexware-angebote', 'einstellungen.json'), JSON.stringify({ bestelltexte: true }));
  const { handleApi } = await import('../../../scripts/serve-dashboard.mjs');
  const pfad = '/api/einkauf/angebot-bestelltexte';
  const ruf = async (rolle) => {
    const res = { code: null, body: '', writeHead(c) { this.code = c; return this; }, end(b) { this.body = String(b || ''); }, setHeader() {}, getHeader() { return null; } };
    await handleApi({ method: 'GET', url: pfad, headers: { host: 'localhost:8001' } }, res, pfad, { name: 'T', kuerzel: 't', rolle });
    return res;
  };
  const lesen = await ruf('lesen');
  assert.equal(lesen.code, 403);
  assert.doesNotMatch(lesen.body, /Beispiel|AG900/);
  const mitarbeiter = await ruf('mitarbeiter');
  assert.equal(mitarbeiter.code, 200);
  assert.match(mitarbeiter.body, /AG900/);
  const vorher = state.session;
  const echtesFetch = globalThis.fetch;
  t.after(() => { state.session = vorher; globalThis.fetch = echtesFetch; });
  let abrufe = 0;
  globalThis.fetch = async () => { abrufe += 1; throw new Error('kein Netz im Test'); };
  state.session = { benutzer: { rolle: 'lesen' } };
  assert.match(viewAngebotBestelltexte(), /fehlt dir die Berechtigung/);
  assert.equal(abrufe, 0);
});

test('Nach dem Ausschalten leert der naechste Abruf die geladenen Texte', async (t) => {
  const echtesFetch = globalThis.fetch;
  const vorher = { session: state.session, route: state.route };
  t.after(() => { globalThis.fetch = echtesFetch; Object.assign(state, vorher); });
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T09:00:00Z') });
  state.session = { benutzer: { rolle: 'mitarbeiter' } };
  state.route = { view: 'heute', params: new URLSearchParams() };
  let antwort = { aktiv: true, stand: '2026-12-24T08:00:00Z', hinweis: null, angebote: [{ nummer: 'AG900', datum: '2026-12-01', kunde: 'Erika Beispiel', ergebnis: 'unklar', hinweise: [], bestellungen: [], unklar: [], bestand: [], leistungMitMaterial: [], arbeit: [] }] };
  let abrufe = 0;
  globalThis.fetch = async () => { abrufe += 1; return new Response(JSON.stringify(antwort), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const warte = async () => { for (let i = 0; i < 20; i += 1) await new Promise(r => setImmediate(r)); };
  ensureBestelltexte(); await warte();
  assert.equal(bestelltexteAktiv(), true);
  assert.match(viewAngebotBestelltexte(), /Erika Beispiel/);
  assert.equal(abrufe, 1, 'innerhalb einer Minute kein zweiter Abruf');
  // Offener Tab im Einkauf: Die neue Antwort muss die Ansicht neu zeichnen, eine unveraenderte nicht.
  state.route = { view: 'einkauf', params: new URLSearchParams() };
  let gezeichnet = 0;
  const zeichnen = () => { gezeichnet += 1; };
  t.mock.timers.tick(61_000);
  ensureBestelltexte({ zeichnen }); await warte();
  assert.deepEqual([abrufe, gezeichnet], [2, 0]);
  antwort = { aktiv: false, angebote: [] };
  t.mock.timers.tick(61_000);
  ensureBestelltexte({ zeichnen }); await warte();
  assert.deepEqual([abrufe, gezeichnet], [3, 1]);
  assert.equal(bestelltexteAktiv(), false);
  assert.doesNotMatch(viewAngebotBestelltexte(), /Erika Beispiel/);
});
