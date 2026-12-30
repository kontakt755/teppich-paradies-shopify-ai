import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';
import { collectSmallTouchTargets } from '../seo-dom-evidence.mjs';

// Echte Messung in Chromium mit kleinen HTML-Fixtures (390 x 844). Ohne Browser
// (z. B. Remote-Sitzung) werden die Tests uebersprungen; die Mock-Tests in
// shoptechnik-rest.test.mjs laufen immer.
const { executablePath } = resolveBrowserExecutable({ playwrightChromium: chromium });
const skip = executablePath ? false : 'kein Chromium vorhanden';

// Endet der Browser waehrend newPage(), antwortet Playwright nie (gemessen 25.12.2026, Issue #3637). Ohne
// Obergrenze haengt dann der ganze Lauf statt rot zu werden. Normal unter 1 s, unter Volllast wenige Sekunden.
const LAUF_MS = 90_000;
const mitFrist = (vorgang, ms) => {
  let uhr;
  return Promise.race([vorgang, new Promise((_, fehler) => { uhr = setTimeout(() => fehler(new Error(`Test nach ${ms / 1000} s nicht fertig`)), ms); })]).finally(() => clearTimeout(uhr));
};

async function mitSeite(optionen, pruefung, { laufMs = LAUF_MS } = {}) {
  const browser = await chromium.launch({ executablePath });
  try {
    return await mitFrist((async () => pruefung(await browser.newPage(optionen)))(), laufMs);
  } finally { await browser.close(); }
}

test('Gegenprobe: antwortet der Browser nie, endet der Test nach der Obergrenze rot', { skip, timeout: 180_000 }, async () => {
  await assert.rejects(mitSeite({}, () => new Promise(() => {}), { laufMs: 50 }), /nicht fertig/);
});

async function messen(body, css = '') {
  return await mitSeite({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async page => {
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0}main{display:block;padding:100px 0}a,button{display:block;padding:0;border:0;font:14px/1 sans-serif}${css}</style><main>${body}</main>`);
    return await page.evaluate(collectSmallTouchTargets);
  });
}

const knopf = '.k{height:36px;width:200px;background:#eee}';
const verlaengert = '.v{position:relative}.v::after{content:"";position:absolute;inset:-4px 0}';

test('36-px-Knopf ohne ::after wird gemeldet', { skip }, async () => {
  const r = await messen('<button class="k">Klein</button>', knopf);
  assert.equal(r.length, 1);
  assert.equal(r[0].height, 36);
});

test('36-px-Knopf mit ::after auf 44 px (inset) wird nicht gemeldet', { skip }, async () => {
  assert.deepEqual(await messen('<button class="k v">Gross</button>', knopf + verlaengert), []);
});

test('24-px-Knopf unterhalb des Folds wird weiter gemeldet, einer mit ::after nicht', { skip }, async () => {
  const css = '.u{margin-top:2000px;height:24px;width:24px}.u2{position:relative;height:24px;width:24px;margin:40px 0 0 20px}.u2::after{content:"";position:absolute;inset:-10px}';
  const r = await messen('<button class="u">x</button><button class="u2">y</button>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [24, 24]);
});

test('36-px-Knopf mit ::after unterhalb des Folds wird nicht gemeldet', { skip }, async () => {
  assert.deepEqual(await messen('<div style="height:2000px"></div><button class="k v">Unten</button>', knopf + verlaengert), []);
});

test('Verlaengerung, die ein spaeterer positionierter Nachbar ueberdeckt, zaehlt nicht', { skip }, async () => {
  // 30 px + 4 px nach oben = 34 px; die untere Verlaengerung liegt unter dem Nachbarn.
  const css = '.k{height:30px;width:200px}' + verlaengert + '.n{position:relative;height:50px}';
  const r = await messen('<button class="k v">Knopf</button><div class="n"></div>', css);
  assert.equal(r.length, 1);
  // Chromium trifft am Pseudorand auf Teilpixeln unscharf: 33 bis 34 px, jedenfalls weit unter 38.
  assert.ok(r[0].height >= 33 && r[0].height <= 34, `Hoehe ${r[0].height}`);
});

test('Pseudoflaeche mit pointer-events:none zaehlt nicht', { skip }, async () => {
  const keinKlick = '.k{height:36px;width:200px;position:relative}.k::after{content:"";position:absolute;inset:-4px 0;pointer-events:none}';
  assert.equal((await messen('<button class="k">A</button>', keinKlick)).length, 1);
});

test('versteckte summary-Aufklapper werden uebersprungen, ein kleines offenes summary nicht', { skip }, async () => {
  const css = 'summary{height:30px;display:block}.inh{overflow:clip;height:0}';
  const geschlossen = '<details><summary>Aussen</summary><div class="inh"><details><summary>Innen versteckt</summary>x</details></div></details>';
  const r = await messen(geschlossen + '<details style="display:none"><summary>weg</summary></details>', css);
  assert.deepEqual(r.map(t => t.name), ['Aussen'], 'nur das sichtbare summary, nie mit Hoehe 0');
  assert.equal(r[0].height, 30);
});

test('Checkbox: Label mit ::after auf 44 px zaehlt, kleines Label ohne ::after nicht', { skip }, async () => {
  const css = 'input{width:16px;height:16px;margin:0}label{display:inline-flex;height:20px;position:relative}.gross::after{content:"";position:absolute;inset:-12px 0}';
  const gut = await messen('<input type="checkbox" id="a"><label for="a" class="gross">Mit Flaeche</label>', css);
  assert.deepEqual(gut, []);
  const schlecht = await messen('<input type="checkbox" id="b"><label for="b">Ohne</label>', css);
  assert.equal(schlecht.length, 1);
});

test('Durch overflow:hidden abgeschnittenes Ziel: 44x44-Knopf in 44x30-Container meldet 44x30', { skip }, async () => {
  const css = '.c{width:44px;height:30px;overflow:hidden;margin-left:20px}.b{width:44px;height:44px}';
  const r = await messen('<div class="c"><button class="b">x</button></div>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [44, 30]);
});

test('Fest stehendes Overlay (Cookie-Banner) verkleinert ein Ziel nicht', { skip }, async () => {
  const css = '.k{height:44px;width:200px;margin-left:20px}.o{position:fixed;left:0;right:0;bottom:0;height:414px}';
  assert.deepEqual(await messen('<div style="height:2000px"></div><button class="k">x</button><div style="height:2000px"></div><div class="o"></div>', css), []);
});

test('Auf 44x20 abgeschnittener 44x44-Knopf (Mitte ausserhalb) meldet 44x20', { skip }, async () => {
  const css = '.c{width:44px;height:20px;overflow:hidden;margin-left:20px}.b{width:44px;height:44px;margin-top:-12px}';
  const r = await messen('<div class="c"><button class="b">x</button></div>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [44, 20]);
});

test('Kreuzflaeche: 100x20-Knopf mit schmalem 10x100-Pseudoelement hat keine 40x40-Flaeche', { skip }, async () => {
  const css = '.k{position:relative;width:100px;height:20px;margin-left:20px}.k::after{content:"";position:absolute;width:10px;height:100px;left:45px;top:-40px}';
  const r = await messen('<button class="k">x</button>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [100, 20], 'groesste zusammenhaengende Flaeche');
});

test('Schmale Pseudoflaeche (10 px breit) macht einen 100x20-Knopf nicht gross genug', { skip }, async () => {
  const css = '.k{position:relative;width:100px;height:20px;margin-left:20px}.k::after{content:"";position:absolute;width:10px;height:100px;left:0;top:-40px}';
  assert.equal((await messen('<button class="k">x</button>', css)).length, 1);
});

test('Zusammenhaengende 44x44-Flaeche aus Element plus breiter Pseudoflaeche zaehlt', { skip }, async () => {
  const css = '.k{position:relative;width:100px;height:20px;margin-left:20px}.k::after{content:"";position:absolute;inset:-12px 0}';
  assert.deepEqual(await messen('<button class="k">x</button>', css), []);
});

test('Runder 44-px-Knopf (Ecken nicht treffbar) besteht, ein runder 30-px-Knopf nicht', { skip }, async () => {
  const css = '.r{width:44px;height:44px;border-radius:50%;margin-left:20px;background:#ccc}.s{width:30px;height:30px;border-radius:50%;margin:20px 0 0 20px;background:#ccc}';
  const r = await messen('<button class="r">x</button><button class="s">y</button>', css);
  assert.equal(r.length, 1);
  assert.ok(r[0].width <= 30 && r[0].height <= 30, `${r[0].width}x${r[0].height}`);
});

test('Auf 44x34 abgeschnittener Knopf (Hoehe < 40) meldet 44x34 trotz 85-%-Toleranz', { skip }, async () => {
  const css = '.c{width:44px;height:34px;overflow:hidden;margin-left:20px}.b{width:44px;height:44px}';
  const r = await messen('<div class="c"><button class="b">x</button></div>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [44, 34]);
});

test('Auf 44x20 abgeschnittener Knopf ueber einem fixen Banner meldet weiter 44x20', { skip }, async () => {
  const css = '.c{width:44px;height:20px;overflow:hidden;margin-left:20px}.b{width:44px;height:44px}.o{position:fixed;left:0;right:0;bottom:0;height:424px}';
  const r = await messen('<div style="height:2000px"></div><div class="c"><button class="b">x</button></div><div style="height:2000px"></div><div class="o"></div>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [44, 20]);
});

test('Per transform zentriertes 44x44-::after auf 16x16-Knopf zaehlt (Browser rechnet die Lage)', { skip }, async () => {
  const css = '.t{position:relative;width:16px;height:16px;margin:40px 0 0 40px}.t::after{content:"";position:absolute;width:44px;height:44px;left:50%;top:50%;transform:translate(-50%,-50%)}';
  assert.deepEqual(await messen('<button class="t">x</button>', css), []);
});

test('Eigenes overflow:hidden schneidet die Pseudoflaeche ab: 36x36 bleibt 36x36, auch mit fixem Overlay', { skip }, async () => {
  const css = '.k{position:relative;overflow:hidden;width:36px;height:36px;margin-left:40px}.k::after{content:"";position:absolute;inset:-4px}.o{position:fixed;inset:0}';
  const r = await messen('<button class="k">x</button><div class="o"></div>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [36, 36]);
});

test('clip-path schneidet die treffbare Flaeche: 44x44 mit abgeschnittenen 14 px unten meldet 44x30', { skip }, async () => {
  const r = await messen('<button class="p">x</button>', '.p{width:44px;height:44px;margin-left:40px;clip-path:inset(0 0 14px 0)}');
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [44, 30]);
});

test('Ziel unter sticky/fixer Leiste wird frei gemessen, die Leiste ist danach unveraendert', { skip }, async () => {
  await mitSeite({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async page => {
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0}main{display:block;padding:100px 0}button{display:block;padding:0;border:0}.k{width:44px;height:44px;margin-left:20px}.bar{position:fixed;left:0;right:0;top:0;height:2000px;background:#eee}.bar button{pointer-events:auto;width:50px;height:50px}</style><main><div style="height:300px"></div><button class="k">x</button><div style="height:2000px"></div></main><div class="bar" id="bar" style="color:red"><button id="inner">i</button></div>');
    const before = await page.evaluate(() => [document.getElementById('bar').getAttribute('style'), document.getElementById('inner').getAttribute('style'), getComputedStyle(document.getElementById('bar')).pointerEvents, getComputedStyle(document.getElementById('inner')).pointerEvents]);
    assert.deepEqual(await page.evaluate(collectSmallTouchTargets), []);
    const after = await page.evaluate(() => [document.getElementById('bar').getAttribute('style'), document.getElementById('inner').getAttribute('style'), getComputedStyle(document.getElementById('bar')).pointerEvents, getComputedStyle(document.getElementById('inner')).pointerEvents]);
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-tp-durchlaessig]').length), 0, 'kein Marker uebrig');
    assert.equal(await page.evaluate(() => document.head.querySelectorAll('style').length), 1, 'temporaeres Stylesheet entfernt');
    assert.deepEqual(after, before, 'pointer-events und style-Attribut exakt wie vorher');
  });
});

test('44x44-X-Flaeche (clip-path) wird gemeldet, obwohl Mitte und Ecken treffen', { skip }, async () => {
  const css = '.x{width:44px;height:44px;margin-left:40px;clip-path:polygon(0 0,20% 0,50% 40%,80% 0,100% 0,100% 20%,60% 50%,100% 80%,100% 100%,80% 100%,50% 60%,20% 100%,0 100%,0 80%,40% 50%,0 20%)}';
  const r = await messen('<button class="x">x</button>', css);
  assert.equal(r.length, 1);
});

test('scroll-behavior:smooth der Seite: Scrollposition ist nach der Messung sofort wieder exakt', { skip }, async () => {
  await mitSeite({ viewport: { width: 390, height: 844 } }, async page => {
    await page.setContent('<!doctype html><style>html{scroll-behavior:smooth}body{margin:0}button{display:block;width:30px;height:30px;margin-left:20px}</style><main><div style="height:300px"></div><button>a</button><div style="height:3000px"></div></main>');
    const [scrollY] = await page.evaluate(`(() => { scrollTo({ top: 150, behavior: 'instant' }); const result = (${collectSmallTouchTargets.toString()})(); return [window.scrollY, result.length]; })()`);
    assert.equal(scrollY, 150);
  });
});

test('44x44-Ziel mit clip-path inset(5px 0) (44x34 treffbar) wird gemeldet', { skip }, async () => {
  const r = await messen('<button class="p">x</button>', '.p{width:44px;height:44px;margin-left:40px;clip-path:inset(5px 0)}');
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [44, 34]);
});

test('Overlay mit eigenem Button in main: verdeckter 24x24-Knopf wird gemeldet, Overlay-Button gemessen, Overlays danach klickbar', { skip }, async () => {
  await mitSeite({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async page => {
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0}button{display:block;padding:0;border:0}.u{width:24px;height:24px;margin:300px 0 0 20px}.ov{position:fixed;left:0;right:0;top:0;height:2000px;background:rgba(0,0,0,.1)}.ov button{width:44px;height:44px;margin:200px 0 0 150px}.klein{width:30px!important;height:30px!important;margin-top:100px!important}</style><main><button class="u">u</button><div class="ov" id="ov"><button id="im">ok</button><button id="ik" class="klein">k</button></div></main>');
    const r = await page.evaluate(collectSmallTouchTargets);
    const sizes = r.map(t => `${t.width}x${t.height}`).sort();
    assert.deepEqual(sizes, ['24x24', '30x30'], 'verdeckter Knopf und kleiner Overlay-Knopf werden beide gemeldet, der 44-px-Overlay-Button besteht');
    const state = await page.evaluate(() => [document.querySelectorAll('[data-tp-durchlaessig]').length, document.head.querySelectorAll('style').length, getComputedStyle(document.getElementById('ov')).pointerEvents, (() => { const b = document.getElementById('im').getBoundingClientRect(); return document.elementFromPoint(b.left + 5, b.top + 5) === document.getElementById('im'); })()]);
    assert.deepEqual(state, [0, 1, 'auto', true], 'Marker und temporaeres Stylesheet entfernt, Overlay-Button wieder klickbar');
  });
});

test('Vollstaendig verdecktes Ziel faellt nicht still weg: als 0x0 gemeldet', { skip }, async () => {
  const css = '.k{width:30px;height:30px;margin-left:40px}.d{position:absolute;left:0;top:100px;width:390px;height:400px;background:#eee}';
  const r = await messen('<button class="k">x</button><div class="d"></div>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [0, 0]);
});

test('Dokumentierte Unsichtbarkeit: Skip-Link ausserhalb des Dokuments und vom Eltern-Ueberlauf abgeschnittenes Ziel werden nicht gemeldet', { skip }, async () => {
  const css = '.s{position:absolute;left:-9999px;width:30px;height:30px}.c{width:100px;height:60px;overflow:hidden;margin-left:20px}.i{margin-left:200px;width:30px;height:30px}';
  assert.deepEqual(await messen('<button class="s">Zum Inhalt springen</button><div class="c"><button class="i">x</button></div>', css), []);
});

test('Ziel in content-visibility:auto weit unter dem Fold wird gemessen (30x30), nicht als 0x0 verloren', { skip }, async () => {
  const css = '.card{content-visibility:auto;contain-intrinsic-size:auto 300px;height:300px}.k{width:30px;height:30px;margin-left:40px}';
  const r = await messen('<div style="height:4000px"></div><div class="card"><button class="k">x</button></div><div style="height:2000px"></div>', css);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [30, 30]);
});

async function imContainer(knopf) {
  return await mitSeite({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async page => {
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0}main{display:block;padding:600px 0 2000px}#c{height:300px;overflow:auto;margin-left:20px;width:200px}.in{height:2000px;position:relative}button{display:block;padding:0;border:0;position:absolute;bottom:0;left:20px;${knopf}}</style><main><div id="c"><div class="in"><button>x</button></div></div></main>`);
    await page.evaluate(() => { document.getElementById('c').scrollTop = 120; window.scrollTo({ top: 200, behavior: 'instant' }); });
    const r = await page.evaluate(collectSmallTouchTargets);
    const after = await page.evaluate(() => [document.getElementById('c').scrollTop, window.scrollY]);
    return { r, after };
  });
}

test('44x44-Knopf unten in 2000 px hohem Inhalt eines 300-px-Ueberlaufcontainers besteht; Scrollpositionen danach exakt wie vorher', { skip }, async () => {
  const { r, after } = await imContainer('width:44px;height:44px');
  assert.deepEqual(r, []);
  assert.deepEqual(after, [120, 200]);
});

test('Derselbe Aufbau mit 24x24-Knopf meldet 24x24', { skip }, async () => {
  const { r, after } = await imContainer('width:24px;height:24px');
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].width, r[0].height], [24, 24]);
  assert.deepEqual(after, [120, 200]);
});
