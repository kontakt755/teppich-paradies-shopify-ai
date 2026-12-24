// Dialog "Kettler & Versand" im Test-Browser gegen die echte Ablage (Temp-Ordner, erfundene Daten):
// Formular -> Schaetzung -> Speichern -> Karte. Ein Rueckbau an einer dieser Stellen wird hier rot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { aendereKettelversand, leseKettelversand } from '../lib/kettelversand.mjs';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/ai-dashboard');
const ID = 'auftrag-test';
const IDS = ['a', 'b', 'c'];
const auftrag = { id: ID, details: { lieferadresse: { plz: '16515' } }, positionen: IDS.map(lineItemId => ({ lineItemId, ausfuehrung: ['Einfassung: Gekettelt'] })) };
const kontext = { auftrag, statusAlle: {}, actor: 'Testperson' };

function server(dir) {
  const stand = () => {
    const a = leseKettelversand(dir).auftraege[ID];
    return {
      verfuegbar: true, name: '#TEST', revision: a.revision, portale: {},
      pakete: a.pakete.map(p => ({ ...p, vergleich: {} })),
      positionen: IDS.map(id => ({ id, titel: 'Testteppich', farbe: `Farbe ${id}`, ausfuehrung: ['Gekettelt'], stand: a.positionen[id],
        packhilfe: { breiteCm: 200, laengeCm: 300, form: 'rechteck', menge: 1, gewichtGm2: 2500, dickeMm: 10 } })),
    };
  };
  return http.createServer((req, res) => {
    const pfad = new URL(req.url, 'http://test').pathname;
    const json = (code, wert) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(wert)); };
    if (pfad === '/test') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><div id="dialogRoot"></div>'); }
    if (pfad.startsWith('/api/')) {
      if (req.method !== 'POST') return json(200, stand());
      let text = '';
      req.on('data', c => { text += c; });
      req.on('end', () => {
        const payload = JSON.parse(text);
        try { aendereKettelversand(dir, { ...payload, aktion: payload.kettelAktion }, kontext); json(200, { ok: true }); } catch (e) { json(409, { error: e.message }); }
      });
      return undefined;
    }
    const datei = path.join(WURZEL, pfad);
    if (!datei.startsWith(WURZEL + path.sep) || !fs.existsSync(datei)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/javascript' });
    return res.end(fs.readFileSync(datei));
  });
}

test('Leeres Verpackungsgewicht wird geschaetzt, so gespeichert und auf der Karte so gezeigt', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettel-dialog-'));
  let browser, srv;
  t.after(async () => {
    await browser?.close();
    srv?.closeAllConnections(); srv?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let revision = 0;
  for (const lineItemId of IDS) for (const aktion of ['angekommen', 'fertig']) aendereKettelversand(dir, { revision: revision++, aktion, lineItemId, beleg: 'Test' }, kontext);
  srv = server(dir);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${srv.address().port}/test`);
  await page.evaluate(async id => { await (await import('/ansichten/einkauf/kettelversand.mjs')).oeffneKettelversand(id); }, ID);

  const pakete = () => leseKettelversand(dir).auftraege[ID].pakete;
  const nur = id => page.evaluate(x => { for (const e of document.querySelectorAll('[name=positionen]')) if (e.checked !== (e.value === x)) e.click(); }, id);
  const setze = (sel, wert) => page.$eval(sel, (e, w) => { e.value = w; e.dispatchEvent(new Event('input', { bubbles: true })); }, wert);
  const lies = () => page.evaluate(() => ({ gewicht: document.querySelector('[name=gewicht]').value, text: document.querySelector('[data-kh-ergebnis]').textContent }));
  const speichern = async anzahl => {
    await setze('[name=warenwert]', '100');
    await page.$eval('[name=gemessen]', e => { e.checked = true; });
    await page.$eval('#ksPack [type=submit]', e => e.click());
    await page.waitForFunction(n => [...document.querySelectorAll('h3')].filter(h => h.textContent.startsWith('Packstück ·')).length === n, { timeout: 10000 }, anzahl);
  };
  const karten = () => page.$$eval('section.card', s => s.filter(x => x.querySelector('h3').textContent.startsWith('Packstück ·')).map(x => x.textContent));

  await nur('a');
  let f = await lies();
  assert.equal(f.gewicht, '16.2', '15 kg Ware + 2 m Rolle × 0,6 kg');
  assert.match(f.text, /16,2 kg inkl\. Verpackung \(1,2 kg geschätzt\)/);
  await setze('#khVerpackung', '3');
  f = await lies();
  assert.equal(f.gewicht, '18');
  assert.doesNotMatch(f.text, /geschätzt/, 'eigene Verpackungseingabe ist keine Schaetzung der Verpackung');
  await setze('#khVerpackung', '');
  await speichern(1);
  assert.deepEqual([pakete()[0].gewicht, pakete()[0].gewichtGeschaetzt, pakete()[0].gemessen], [16.2, true, true]);
  assert.match((await karten())[0], /16\.2 kg brutto \(geschätzt\)/);

  await nur('b');
  await setze('[name=gewicht]', '17');
  await speichern(2);
  assert.deepEqual([pakete()[1].gewicht, pakete()[1].gewichtGeschaetzt], [17, false]);
  assert.match((await karten())[1], /17 kg brutto/);
  assert.doesNotMatch((await karten())[1], /geschätzt/);

  // Alter Datensatz ohne das Feld: Anzeige wie bisher.
  const { gewichtGeschaetzt, ...alt } = pakete()[0];
  const datei = path.join(dir, 'kettelversand.json');
  const d = JSON.parse(fs.readFileSync(datei, 'utf8'));
  d.auftraege[ID].pakete[0] = alt;
  fs.writeFileSync(datei, JSON.stringify(d));
  await page.evaluate(async id => { await (await import('/ansichten/einkauf/kettelversand.mjs')).oeffneKettelversand(id); }, ID);
  assert.doesNotMatch((await karten())[0], /geschätzt/);
});
