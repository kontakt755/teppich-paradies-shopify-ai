/**
 * Browser-Teil der Warenkorb-Wache gegen einen gefaelschten Shop (lokaler Server, keine Netzzugriffe).
 * Teppich nach Mass und Meterware laufen mit dem echten Markup und den echten Skripten des Themes
 * (operations/tests/hilfen/falscher-shop.mjs). Laeuft nur, wenn ein Chromium/Chrome gefunden wird
 * (qa/browser-resolver.mjs); sonst uebersprungen.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../../qa/browser-resolver.mjs';
import { erzeugeFahrer, leereKorb, setzeElementZeit } from '../lib/warenkorbwache-browser.mjs';
import { WEGE, pruefeWarenkorb } from '../lib/warenkorbwache.mjs';
import { startShop } from './hilfen/falscher-shop.mjs';

const browserPfad = resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath;
setzeElementZeit(4000);
const optionen = { skip: browserPfad ? false : 'kein Browser gefunden' };

// Obergrenzen, damit ein haengendes Chromium den Test rot macht, statt die Datei endlos offen zu halten
// (24.12.2026: Chromium antwortete 180 s nicht, der Testserver blieb offen, der Lauf stand rund 20 Minuten).
// Normal sind unter 1 s fuer den Start und hoechstens 18 s je Test.
const START_MS = 90_000;
const LAUF_MS = 180_000;
const ENDE_MS = 45_000;
const mitFrist = (vorgang, ms, text) => {
  let uhr;
  return Promise.race([vorgang, new Promise((_, fehler) => { uhr = setTimeout(() => fehler(new Error(text)), ms); })]).finally(() => clearTimeout(uhr));
};

// Startet Chromium einmal nicht, scheitern die uebrigen Tests sofort statt jeder nach eigener Wartezeit.
let startFehler = null;
async function chromiumStarten() {
  if (startFehler) throw startFehler;
  try { return await chromium.launch({ headless: true, executablePath: browserPfad, timeout: START_MS }); }
  catch (e) { startFehler = e; throw e; }
}

async function browserAntwortet(browser) {
  try { await (await browser.newContext()).close(); }
  catch (e) { throw new Error('Browser endete mitten im Test', { cause: e }); }
}

async function mitShop(testFn, { starte = chromiumStarten, shopStarten = startShop, startMs = START_MS + 10_000, laufMs = LAUF_MS } = {}) {
  const shop = await shopStarten();
  let browser = null;
  let fehler = null;
  try {
    const start = starte();
    // Kommt der Browser erst nach der Frist, wird er trotzdem geschlossen.
    browser = await mitFrist(start, startMs, 'Chromium antwortet nach dem Start nicht').catch((e) => { start.then(b => b.close()).catch(() => {}); throw e; });
    await mitFrist(testFn({ shop, fahre: erzeugeFahrer({ browser, basis: shop.basis }) }), laufMs, `Test nach ${laufMs / 1000} s nicht fertig`);
    // Die Wache meldet "Rechner fehlt" auch, wenn der Browser beim Warten endet. Ein Test, der genau das
    // erwartet, bliebe dann gruen (Issue #3637): Der Browser muss am Ende noch antworten.
    await mitFrist(browserAntwortet(browser), ENDE_MS, 'Browser antwortet am Ende des Tests nicht');
  } catch (e) { fehler = e; }
  try { if (browser) await mitFrist(browser.close(), ENDE_MS, 'Chromium schliesst nicht'); } catch (e) { fehler ??= e; }
  const zu = new Promise(r => shop.server.close(r));
  shop.server.closeAllConnections();
  await zu;
  if (fehler) throw fehler;
}
const weg = id => WEGE.find(w => w.id === id);
const MASS = { handle: 'beispiel-teppich-nach-mass' };

test('Haengt Chromium beim Start oder mitten im Test, wird der Test rot; Server und Browser sind danach zu', { timeout: 20_000 }, async (t) => {
  let shop;
  const shopStarten = async () => {
    shop = await startShop();
    const { server } = shop;
    t.after(() => { server.close(); server.closeAllConnections(); }); // auch wenn mitShop selbst haengt
    return shop;
  };
  const nie = () => new Promise(() => {});
  await assert.rejects(mitShop(async () => {}, { starte: nie, shopStarten, startMs: 50 }), /Chromium antwortet nach dem Start nicht/);
  assert.equal(shop.server.listening, false, 'Server zu, obwohl der Start nie endet');

  let geschlossen = 0;
  const browser = { close: async () => { geschlossen += 1; } };
  let spaet;
  await assert.rejects(mitShop(async () => {}, { starte: () => new Promise((r) => { spaet = r; }), shopStarten, startMs: 50 }), /antwortet nach dem Start nicht/);
  spaet(browser);
  await new Promise(r => setImmediate(r));
  assert.equal(geschlossen, 1, 'ein verspaeteter Browser bleibt nicht liegen');

  await assert.rejects(mitShop(nie, { starte: async () => browser, shopStarten, laufMs: 50 }), /nicht fertig/);
  assert.equal(geschlossen, 2);
  assert.equal(shop.server.listening, false);
});

test('Endet der Browser mitten im Test, wird der Test rot, auch wenn alle seine Pruefungen gruen sind', optionen, async () => {
  let browser;
  const starte = async () => { browser = await chromiumStarten(); return browser; };
  await assert.rejects(mitShop(() => browser.close(), { starte }), /Browser endete mitten im Test/);
});

test('vier Wege gegen den gefaelschten Shop sind in Ordnung, Korb wird geleert, Besuche sind intern', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    for (const [id, handle] of [['meterware', 'rolle-a'], ['massteppich', MASS.handle], ['paket', 'klick-a'], ['muster', 'boden-a']]) {
      const r = await fahre(weg(id), { handle });
      assert.equal(r.ergebnis, 'ok', `${id}: ${JSON.stringify(r)}`);
      assert.equal(r.messwerte.korbGeleert, true, id);
    }
    assert.ok(shop.zustand.intern.length >= 4, 'tp_intern=1 an der ersten Seite jedes Wegs');
    assert.equal(shop.zustand.korb.length, 0);
  });
});

test('Teppich nach Mass (echter Konfigurator): Festpreis-Zeile mit Menge 1, Preis gleich Anzeige', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    const r = await fahre(weg('massteppich'), MASS);
    assert.equal(r.ergebnis, 'ok', JSON.stringify(r));
    assert.equal(r.messwerte.festpreisZeile, true, 'eine Zeile, Angaben versteckt');
    assert.equal(r.messwerte.menge, 1);
    assert.equal(r.messwerte.zeilen, 1);
    assert.equal(r.messwerte.angezeigtCent, r.messwerte.imKorbCent);
    assert.equal(r.messwerte.angezeigtCent, 29400, '200 x 300 cm = 6 m² zu 49 €');
    assert.deepEqual(shop.zustand.anfragenFestpreis.map(a => [a.w, a.l]), [[200, 300]], 'immer dasselbe Mass (Issue #3078)');
  });
});

test('Teppich nach Mass: Rueckfall ohne Festpreis-Zeile (Dienst aus oder Zeile abgelehnt) ist ebenfalls in Ordnung', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    for (const festpreis of ['aus', 'abgelehnt']) {
      shop.zustand.festpreis = festpreis;
      const r = await fahre(weg('massteppich'), MASS);
      assert.equal(r.ergebnis, 'ok', `${festpreis}: ${JSON.stringify(r)}`);
      assert.equal(r.messwerte.festpreisZeile, false, festpreis);
      assert.ok(r.messwerte.menge >= 599, `Menge in 0,01 m²: ${r.messwerte.menge}`);
      assert.equal(r.messwerte.angezeigtCent, r.messwerte.imKorbCent, festpreis);
    }
  });
});

test('Teppich nach Mass: falscher Preis oder falsche Menge im Korb ist kaputt, fehlender Rechner geht zum naechsten Produkt', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.modus = 'anderer-preis';
    const a = await fahre(weg('massteppich'), MASS);
    assert.equal(a.ergebnis, 'kaputt');
    assert.match(a.befunde.join(' '), /Preis im Warenkorb/);
    shop.zustand.modus = 'falsche-menge';
    shop.zustand.festpreis = 'aus';
    const b = await fahre(weg('massteppich'), MASS);
    assert.equal(b.ergebnis, 'kaputt', JSON.stringify(b));
    shop.zustand.modus = 'ohne-rechner';
    const c = await fahre(weg('massteppich'), MASS);
    assert.equal(c.art, 'unpassend');
    assert.equal(c.rechnerFehlt, true);
  });
});

test('falsche Menge und anderer Preis im Korb sind kaputt', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.modus = 'falsche-menge';
    const a = await fahre(weg('paket'), { handle: 'klick-a' });
    assert.equal(a.ergebnis, 'kaputt');
    assert.match(a.befunde.join(' '), /Menge im Warenkorb/);
    shop.zustand.modus = 'anderer-preis';
    const b = await fahre(weg('meterware'), { handle: 'rolle-a' });
    assert.equal(b.ergebnis, 'kaputt');
    assert.match(b.befunde.join(' '), /Preis im Warenkorb|Einzelpreis/);
    assert.equal((await fahre(weg('muster'), { handle: 'boden-a' })).ergebnis, 'kaputt', 'Muster mit Preis ungleich 0');
  });
});

test('Rabattaktion: Anzeige und Korb stimmen, kein Fehlalarm bei Meterware und Paketware', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.aktion = 15;
    const m = await fahre(weg('meterware'), { handle: 'rolle-a' });
    assert.equal(m.ergebnis, 'ok', JSON.stringify(m));
    assert.equal(m.messwerte.aktion, true);
    // 10 m² zu 39,90 €, je m² 15 % abgezogen und auf den Cent abgerundet
    assert.equal(m.messwerte.imKorbCent, 10 * (3990 - Math.floor(3990 * 0.15)));
    const p = await fahre(weg('paket'), { handle: 'klick-a' });
    assert.equal(p.ergebnis, 'ok', JSON.stringify(p));
    // Der Preis darf trotzdem nicht zu hoch im Korb liegen: anderer Preis bleibt kaputt, auch in der Aktion.
    shop.zustand.modus = 'anderer-preis';
    assert.equal((await fahre(weg('meterware'), { handle: 'rolle-a' })).ergebnis, 'kaputt');
    assert.equal((await fahre(weg('paket'), { handle: 'klick-a' })).ergebnis, 'kaputt');
  });
});

test('Meterware: ausverkaufte Rollenbreite geht zum naechsten Produkt statt nach 30 s kaputt zu melden', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.ausverkauft = true;
    const t0 = Date.now();
    const r = await fahre(weg('meterware'), { handle: 'rolle-a' });
    assert.equal(r.art, 'unpassend', JSON.stringify(r));
    assert.match(r.grund, /ausverkauft/);
    assert.ok(Date.now() - t0 < 20_000, 'kein 30-s-Warten auf eine Antwort, die nie kommt');
    assert.equal(shop.zustand.adds, 0, 'es wurde nichts in den Korb gelegt');
  });
});

for (const [kaufweg, schritt, titel] of [
  ['offen', null, 'mit echtem tp-mass-auswahl.js: alle Felder stehen offen'],
  ['schritte', 'farbe', 'mit Schritten (Shop vor PR #3346): Die Wache tippt "Maße eingeben" an wie ein Kunde'],
]) test(`Teppich nach Mass ${titel}`, optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.kaufweg = kaufweg;
    const r = await fahre(weg('massteppich'), MASS);
    assert.equal(r.ergebnis, 'ok', JSON.stringify(r));
    assert.equal(r.messwerte.schritt, schritt);
    assert.equal(r.messwerte.angezeigtCent, 29400);
  });
});

test('Teppich nach Mass: Waehrend der Festpreis-Dienst rechnet, fragt die Wache den Warenkorb nicht ab (429 am 22.12.)', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    // Gezaehlt wird genau das, was die 429 ausloeste: Abrufe von /cart.js, solange die Festpreis-Anfrage offen ist.
    // Die Gesamtzahl taugt dafuer nicht: nach der Zugabe ruft das Theme selbst noch ein- bis zweimal ab, und ob der
    // letzte Abruf vor dem Schliessen der Seite ankommt, haengt vom Tempo des Rechners ab (CI 22.12.: "4 Abrufe statt 3").
    shop.zustand.festpreisMs = 3000;
    const t0 = Date.now();
    assert.equal((await fahre(weg('massteppich'), MASS)).ergebnis, 'ok');
    assert.ok(shop.zustand.anfragenFestpreis.length >= 1 && Date.now() - t0 >= 3000, 'der Festpreis-Dienst hat wirklich gerechnet');
    assert.equal(shop.zustand.korbAbrufeBeimFestpreis, 0, `${shop.zustand.korbAbrufeBeimFestpreis} Abruf(e) von /cart.js, waehrend der Festpreis-Dienst rechnete`);
    assert.ok(shop.zustand.korbAbrufe >= 1, 'nach der Zugabe liest die Wache den Warenkorb');
  });
});

test('Teppich nach Mass: Farbe nicht lieferbar geht zum naechsten Produkt statt kaputt zu melden', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.ausverkauft = true;
    const r = await fahre(weg('massteppich'), MASS);
    assert.equal(r.art, 'unpassend', JSON.stringify(r));
    assert.match(r.grund, /nicht lieferbar/);
    assert.equal(shop.zustand.adds, 0);
  });
});

test('Bot-Sperre erst bei der Folgeanfrage (Produktdaten oder Zugabe) ist nicht pruefbar, nicht kaputt', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    for (const [sperre, id, handle] of [
      ['produkt-js-429', 'meterware', 'rolle-a'], ['produkt-js-200', 'meterware', 'rolle-a'],
      ['add-200', 'meterware', 'rolle-a'], ['add-200', 'paket', 'klick-a'], ['add-200', 'massteppich', MASS.handle], ['add-429', 'massteppich', MASS.handle],
    ]) {
      shop.zustand.spaeteSperre = sperre;
      const r = await fahre(weg(id), { handle });
      assert.equal(r.ergebnis, 'nicht_pruefbar', `${sperre} ${id}: ${JSON.stringify(r)}`);
      assert.equal(r.sperre, true, `${sperre} ${id}: stoppt weitere Abrufe`);
    }
  });
});

test('Bot-Sperre ist nicht pruefbar und stoppt weitere Wege; 404 und leeres Muster gehen zum naechsten Produkt', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    const aus = await fahre(weg('paket'), { handle: 'ausverkauft' });
    assert.equal(aus.art, 'unpassend');
    assert.equal(aus.ergebnis, 'nicht_pruefbar');
    const leer = await fahre(weg('muster'), { handle: 'boden-leer' });
    assert.equal(leer.art, 'unpassend');
    shop.zustand.modus = 'ohne-rechner';
    const kein = await fahre(weg('meterware'), { handle: 'rolle-a' });
    assert.equal(kein.art, 'unpassend');
    assert.match(kein.grund, /Rechner fehlt/);
    shop.zustand.modus = 'sperre';
    const s = await fahre(weg('paket'), { handle: 'klick-a' });
    assert.equal(s.ergebnis, 'nicht_pruefbar');
    assert.equal(s.sperre, true);
  });
});

test('Bot-Sperre mit Status 200 (cf-mitigated: challenge) ist nicht pruefbar und stoppt weitere Abrufe', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.modus = 'sperre-200';
    const einzeln = await fahre(weg('massteppich'), MASS);
    assert.equal(einzeln.ergebnis, 'nicht_pruefbar', JSON.stringify(einzeln));
    assert.equal(einzeln.sperre, true);
    assert.equal(shop.zustand.seiten.length, 1);
    shop.zustand.seiten.length = 0;
    const lexikon = { produkte: [
      { handle: 'rolle-a', status: 'ACTIVE', produktgruppe: 'Vinyl von der Rolle', varianten: [{ verfuegbar: true, rollenbreiteM: 4 }] },
      { handle: 'rolle-b', status: 'ACTIVE', produktgruppe: 'Vinyl von der Rolle', varianten: [{ verfuegbar: true, rollenbreiteM: 4 }] },
      { handle: MASS.handle, status: 'ACTIVE', produktgruppe: 'Teppich nach Maß', varianten: [{ verfuegbar: true }] },
    ] };
    const r = await pruefeWarenkorb({ fahre, lexikon, abstandMs: 0, schlaf: async () => {} });
    assert.deepEqual(r.wege.map(w => w.ergebnis), ['nicht_pruefbar', 'nicht_pruefbar', 'nicht_pruefbar', 'nicht_pruefbar']);
    assert.equal(shop.zustand.seiten.length, 1, 'genau ein Seitenabruf, danach keiner mehr');
    assert.equal(r.versuche, 1, 'nicht pruefbar bekommt keinen zweiten Versuch');
  });
});

test('kompletter Lauf: Sperre bei Weg 1 = alle nicht pruefbar, keine weiteren Seitenabrufe', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.modus = 'sperre';
    const lexikon = { produkte: [{ handle: 'rolle-a', status: 'ACTIVE', produktgruppe: 'Vinyl von der Rolle', varianten: [{ verfuegbar: true, rollenbreiteM: 4 }] }] };
    const r = await pruefeWarenkorb({ fahre, lexikon, abstandMs: 0, schlaf: async () => {} });
    assert.deepEqual(r.wege.map(w => w.ergebnis), ['nicht_pruefbar', 'nicht_pruefbar', 'nicht_pruefbar', 'nicht_pruefbar']);
    assert.equal(shop.zustand.seiten.length, 1);
  });
});

test('Skript: Probelauf (--trocken) fuehrt den Weg aus und schreibt keinen Stand; ohne --trocken liegt der Stand danach da', optionen, async () => {
  const { spawn } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-trocken-'));
  const shop = await startShop();
  try {
    fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ produkte: [{ handle: MASS.handle, status: 'ACTIVE', produktgruppe: 'Teppich nach Maß', varianten: [{ verfuegbar: true }] }] }));
    const skript = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'scripts', 'warenkorbwache.mjs');
    const fahre = trocken => new Promise(resolve => {
      const kind = spawn(process.execPath, [skript, '--nur', 'massteppich', '--basis', shop.basis, '--wartezeit', '0', '--abstand', '0', ...(trocken ? ['--trocken'] : [])], { env: { ...process.env, TP_PRIVAT_DIR: dir } });
      let aus = '';
      kind.stdout.on('data', d => { aus += d; }); kind.stderr.on('data', d => { aus += d; });
      kind.on('close', code => resolve({ code, aus }));
    });
    const probe = await fahre(true);
    assert.equal(probe.code, 0, probe.aus);
    assert.match(probe.aus, /PROBELAUF/);
    assert.match(probe.aus, /\[ok\] Teppich nach Maß/);
    assert.match(probe.aus, /Messwerte massteppich: .*"angezeigtCent":29400/);
    assert.equal(fs.existsSync(path.join(dir, 'shopwache')), false, 'Probelauf schreibt weder Stand noch Verlauf');
    const echt = await fahre(false);
    assert.equal(echt.code, 0, echt.aus);
    const stand = JSON.parse(fs.readFileSync(path.join(dir, 'shopwache', 'warenkorb.json'), 'utf8'));
    assert.equal(stand.ergebnis, 'ok');
    assert.deepEqual(stand.wege.map(w => w.id), ['massteppich']);
  } finally {
    await new Promise(r => shop.server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Korb leeren: Ein Seitenwechsel waehrend des Abrufs (Musterseite geht zum Warenkorb) wird einmal wiederholt, eine Sperre nicht', async () => {
  const seite = antworten => ({
    abrufe: 0,
    async evaluate() { const a = antworten[this.abrufe++]; if (a instanceof Error) throw a; return a; },
    async waitForLoadState() {},
  });
  const leer = { status: 200, kopf: {}, text: '{"item_count":0}' };
  const wechsel = new Error('Execution context was destroyed, most likely because of a navigation');
  const a = seite([wechsel, leer]);
  assert.equal(await leereKorb(a), true);
  assert.equal(a.abrufe, 2);
  const b = seite([{ status: 429, kopf: {}, text: 'Too many requests' }, leer]);
  assert.equal(await leereKorb(b), false);
  assert.equal(b.abrufe, 1, 'nach einer Sperre kein zweiter Abruf');
  const c = seite([wechsel, wechsel, leer]);
  assert.equal(await leereKorb(c), false);
  assert.equal(c.abrufe, 2);
});
