import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { angebotKarte } from '../ansichten/einkauf/angebot-bestelltext.mjs';

// Erfundene Daten.
function umgebung(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-bestelltext-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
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

test('Schalter an: Text zum Kopieren, Angebote ohne Ware fehlen, nichts wird geschrieben', (t) => {
  const u = umgebung(t);
  u.schreibe('lexware-angebote/einstellungen.json', { bestelltexte: true });
  const vorher = fs.readdirSync(u.dir, { recursive: true }).sort();
  const r = u.api.einkaufAngebotBestelltexte();
  assert.deepEqual(r.angebote.map(a => [a.nummer, a.ergebnis]), [['AG900', 'teilweise']]);
  assert.match(r.angebote[0].bestellungen[0].text, /XTEP4_012/);
  assert.deepEqual(fs.readdirSync(u.dir, { recursive: true }).sort(), vorher);
  const html = angebotKarte(r.angebote[0]);
  assert.match(html, /data-kopieren="abt-0-0"/);
  assert.match(html, /Erst prüfen, ob schon bestellt/);
  assert.doesNotMatch(html, /mailto:|<b>Beispiel|Bestellt</);
});
