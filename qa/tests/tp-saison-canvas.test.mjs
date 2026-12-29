import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// Die Leiste liefert nur das leere .tp-tb__saison. Grundlage (tp-saison.js) und
// Szene muessen die Zeichenflaeche selbst anlegen und malen (Befund 21.12.:
// Weihnachten blieb leer). Hier laeuft jede Szene wirklich, auf einem Schein-Canvas.
const wurzel = path.resolve(import.meta.dirname, '../..');
const lies = (p) => fs.readFileSync(path.join(wurzel, p), 'utf8');
const szenen = fs.readdirSync(path.join(wurzel, 'assets')).map((f) => /^tp-saison-(?!hauch)(.*)\.js$/.exec(f)?.[1]).filter(Boolean);

// lage: gescrollt = Leiste liegt so viele px ueber dem Bildrand,
// ohneTextknoten = kein Textknoten ist messbar (dann zaehlt der Kasten der Aussage)
function malen(name, breite, hoehe, bilder = 60, dt = 0.2, nur = null, lage = {}) {
  const oben = -(lage.gescrollt || 0);
  let rufe = 0;
  const kontext = () => new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : (...a) => {
      if (!nur || k === nur) rufe += 1;
      if (k === 'fillText') lage.texte?.push(String(a[0]));
      for (const w of a) if (typeof w === 'number') assert.ok(Number.isFinite(w), `${name} ${breite}px: ${String(k)}(${a.join(', ')})`);
      if (/arc|ellipse|createRadialGradient/.test(String(k))) for (const r of k === 'arc' ? [a[2]] : k === 'ellipse' ? [a[2], a[3]] : [a[2], a[5]]) assert.ok(r >= 0, `${name}: negativer Radius in ${String(k)}`);
      return { addColorStop: (p) => assert.ok(p >= 0 && p <= 1, `${name}: Farbstufe ${p}`) };
    }),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  const canvas = () => { const g = kontext(); return { getContext: () => g, style: {} }; };
  const kinder = [];
  const kasten = (l, o, w, h) => ({ left: l, top: o + oben, width: w, height: h, right: l + w, bottom: o + oben + h });
  const texte = breite < 768 ? [kasten(breite * 0.1, 16, breite * 0.8, 18)] : [kasten(124, 20, 300, 20), kasten(460, 20, 300, 20), kasten(breite - 260, 20, 150, 20)];
  const leiste = {
    clientWidth: breite, clientHeight: hoehe,
    getBoundingClientRect: () => kasten(0, 0, breite, hoehe),
    querySelector: (q) => (q === '.tp-tb__list' ? null : { appendChild: (c) => kinder.push(c) }),
    querySelectorAll: () => texte.map((r) => ({ getBoundingClientRect: () => r, r })),
  };
  class Beobachter { observe() {} }
  const fenster = {
    matchMedia: () => ({ matches: false, addEventListener() {} }), devicePixelRatio: 2, performance,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, addEventListener() {}, ResizeObserver: Beobachter, IntersectionObserver: Beobachter,
    document: {
      createTreeWalker: (n) => { let i = 0; return { nextNode: () => i++ === 0, currentNode: n }; },
      createRange: () => { let r; return { selectNodeContents: (n) => { r = lage.ohneTextknoten ? kasten(0, 0, 0, 0) : n.r; }, getBoundingClientRect: () => r }; },
      createElement: canvas, addEventListener() {}, querySelectorAll: (q) => (q === `.tp-tb--${name}` ? [leiste] : []),
    },
  };
  if (lage.heute) fenster.Date = class extends Date { constructor() { super(lage.heute); } };
  fenster.window = fenster;
  vm.createContext(fenster);
  vm.runInContext(lies('assets/tp-saison.js'), fenster);
  vm.runInContext(lies(`assets/tp-saison-${name}.js`), fenster);
  assert.equal(kinder.length, 1, `${name}: genau eine Zeichenflaeche`);
  const { ty0, ty1 } = leiste.tpSaison.e;
  assert.ok(ty0 >= 0 && ty1 <= hoehe && ty0 < ty1, `${name} ${breite}px: Textlage ${ty0} bis ${ty1} liegt nicht in der Leiste (0 bis ${hoehe})`);
  rufe = 0;
  for (let i = 0; i < bilder; i++) leiste.tpSaison.bild(dt);
  return rufe / bilder;
}

test('jede Saison legt ihre Zeichenflaeche an und malt auf Handy, Tablet und Desktop', () => {
  assert.equal(szenen.length, 9);
  for (const name of szenen) for (const [b, h] of [[320, 50], [390, 50], [1024, 60], [1440, 60], [1920, 60]]) {
    const rufe = malen(name, b, h);
    assert.ok(rufe > 5, `${name} ${b}px malt nichts`);
    assert.ok(rufe < 4000, `${name} ${b}px: ${Math.round(rufe)} Zeichenbefehle je Bild sind zu viel`);
  }
});

// Befund 22.12. (Rundgang w-125): Wurde die Leiste neu gezeichnet, waehrend der Kunde schon gescrollt hatte
// (Handy gedreht, Fenster verkleinert, Schrift spaet geladen), lag die Textunterkante rechnerisch um die
// Scrollstrecke zu tief. Weihnachten bekam eine negative Haushoehe, die Dorf-Schleife lief endlos, der Tab fror ein.
test('gescrollt neu gezeichnet: Textlage bleibt in der Leiste, jede Szene wird fertig', () => {
  for (const name of szenen) for (const [b, h] of [[390, 50], [1024, 60], [1440, 60]]) {
    assert.ok(malen(name, b, h, 5, 0.2, null, { gescrollt: 4927 }) > 5, `${name} ${b}px malt gescrollt nichts`);
  }
});

test('kein Textknoten messbar: der Kasten der Aussage zaehlt, auch gescrollt', () => {
  for (const name of szenen) for (const [b, h] of [[390, 50], [1024, 60]]) {
    assert.ok(malen(name, b, h, 5, 0.2, null, { ohneTextknoten: true, gescrollt: 300 }) > 5, `${name} ${b}px malt ohne messbaren Textknoten nichts`);
  }
});

// Einzeln gemalte Funken kosteten am Handy 130 bis 160 Striche je Bild (22.12.), gebuendelt sind es rund 40.
test('Silvester: Funken werden gebuendelt gemalt, nicht jeder mit eigenem Strich', () => {
  for (const [b, h] of [[390, 50], [1440, 60]]) {
    const striche = malen('silvester', b, h, 900, 1 / 60, 'stroke');
    assert.ok(striche > 5 && striche < 90, `silvester ${b}px: ${Math.round(striche)} Striche je Bild`);
  }
});

// Befund 28.12.: Die Leiste zeigte schon drei Tage vor Silvester die neue Jahreszahl.
test('Silvester: Jahreszahl erst ab 1. Januar, vorher nur Feuerwerk', () => {
  const zahl = (heute, b = 1440) => { const texte = []; assert.ok(malen('silvester', b, 60, 5, 0.2, null, { heute, texte }) > 5); return [...new Set(texte)]; };
  for (const b of [1024, 1440, 1920]) {
    assert.deepEqual(zahl('2026-12-28T12:00:00', b), []);
    assert.deepEqual(zahl('2026-12-31T23:59:00', b), []);
  }
  assert.deepEqual(zahl('2027-01-01T00:01:00'), ['2027']);
  assert.deepEqual(zahl('2027-01-02T12:00:00'), ['2027']);
});

test('Leiste: jede waehlbare Saison hat Szene und Farben, Grundlage laedt vor der Szene', () => {
  const leiste = lies('sections/tp-topbar.liquid');
  const farben = lies('snippets/tp-gestaltung.liquid');
  const schema = JSON.parse(/\{% schema %\}([\s\S]*?)\{% endschema %\}/.exec(leiste)[1]);
  const wahl = schema.settings.find((s) => s.id === 'saison').options.map((o) => o.value).filter((v) => !['auto', 'aus'].includes(v));
  assert.deepEqual([...wahl].sort(), [...szenen].sort());
  for (const s of szenen) {
    assert.match(farben, new RegExp(`--tp-saison-${s}: #`));
    assert.match(farben, new RegExp(`--tp-saison-${s}-2: #`));
    assert.match(leiste, new RegExp(`\\.tp-tb--${s} \\{ --s1: var\\(--tp-saison-${s}\\)`));
  }
  assert.ok(leiste.indexOf("'tp-saison.js'") > 0 && leiste.indexOf("'tp-saison.js'") < leiste.indexOf("'tp-saison-' | append"));
  assert.match(leiste, /s\.async = false/);
});

// Befund 23.12. (Lighthouse, Handy): die Leiste malte ab Seitenstart bis zu 60 Bilder je Sekunde und kostete
// 2,3 bis 3,0 s Hauptthread auf jeder Seite. Jetzt: erst nach "load" im Leerlauf, hoechstens 30 Bilder je Sekunde,
// gleiche Geschwindigkeit (dt bleibt die echte Zeit), still im Hintergrund-Tab und bei "Bewegung reduzieren".
function takten({ hz = 60, sekunden = 2, verdeckt = false, ruhig = false, datei = 'assets/tp-saison.js', szene = 'winter' } = {}) {
  const kontext = () => new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  const canvas = () => { const g = kontext(); return { getContext: () => g, style: {}, width: 0, height: 0 }; };
  const kasten = { left: 0, top: 0, width: 390, height: 50, right: 390, bottom: 50 };
  const knoten = { clientWidth: 390, clientHeight: 50, offsetHeight: 50, getBoundingClientRect: () => kasten, querySelector: () => ({ appendChild() {} }), querySelectorAll: () => [], appendChild() {}, insertBefore() {}, classList: { add() {}, contains: () => false } };
  let rafs = [], rufNr = 0, zeit = 0, idle = [], ladenHoerer = [];
  const sichtHoerer = [];
  class Beobachter { constructor(f) { this.f = f; } observe() { sichtHoerer.push(this.f); } }
  const fenster = {
    matchMedia: (q) => ({ matches: ruhig && /reduced-motion/.test(q), addEventListener() {} }), devicePixelRatio: 2, performance,
    requestAnimationFrame: (f) => { rafs.push({ nr: ++rufNr, f }); return rufNr; }, cancelAnimationFrame: (nr) => { rafs = rafs.filter((r) => r.nr !== nr); },
    requestIdleCallback: (f) => { idle.push(f); return 1; },
    addEventListener: (t, f) => { if (t === 'load') ladenHoerer.push(f); },
    ResizeObserver: Beobachter, IntersectionObserver: Beobachter, setTimeout,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    document: {
      readyState: 'interactive', hidden: verdeckt,
      createTreeWalker: () => ({ nextNode: () => false }), createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => kasten }),
      createElement: canvas, addEventListener() {}, querySelector: () => knoten, getElementById: () => knoten,
      querySelectorAll: (q) => (q === `.tp-tb--${szene}` ? [knoten] : []),
    },
  };
  fenster.window = fenster;
  vm.createContext(fenster);
  vm.runInContext(lies(datei), fenster);
  if (datei === 'assets/tp-saison.js') vm.runInContext(lies(`assets/tp-saison-${szene}.js`), fenster);
  for (const f of sichtHoerer) f([{ isIntersecting: true }]);
  const vorLaden = rafs.length;
  ladenHoerer.forEach((f) => f());
  const nachLadenVorLeerlauf = rafs.length;
  idle.splice(0).forEach((f) => f());
  const e = knoten.tpSaison?.e;
  const t0 = e ? e.T : 0;
  let bilder = 0;
  const schritt = 1000 / hz;
  for (zeit = schritt; zeit <= sekunden * 1000; zeit += schritt) {
    const jetzt = rafs.splice(0);
    const vorher = e ? e.T : 0;
    jetzt.forEach((r) => r.f(zeit));
    if (e && e.T !== vorher) bilder += 1;
  }
  return { vorLaden, nachLadenVorLeerlauf, bilder: bilder / sekunden, vergangen: e ? e.T - t0 : 0, offen: rafs.length };
}

test('Saison-Leiste: Bewegung erst nach dem Laden im Leerlauf, hoechstens 30 Bilder je Sekunde, gleiche Geschwindigkeit', () => {
  const r = takten({ hz: 60, sekunden: 2 });
  assert.equal(r.vorLaden, 0, 'vor "load" darf kein Bild angefordert werden');
  assert.equal(r.nachLadenVorLeerlauf, 0, 'erst im Leerlauf nach "load" starten');
  assert.ok(r.bilder >= 28 && r.bilder <= 31, `60 Hz: ${r.bilder} Bilder je Sekunde`);
  assert.ok(Math.abs(r.vergangen - 2) < 0.1, `Szenenzeit ${r.vergangen.toFixed(2)} s statt 2 s: Bewegung waere langsamer`);
  const s = takten({ hz: 120, sekunden: 2 });
  assert.ok(s.bilder >= 28 && s.bilder <= 31, `120 Hz: ${s.bilder} Bilder je Sekunde`);
});

test('Saison-Leiste: kein Zeichnen im verdeckten Tab und bei "Bewegung reduzieren"', () => {
  for (const lage of [{ verdeckt: true }, { ruhig: true }]) {
    const r = takten(lage);
    assert.equal(r.bilder, 0, `${JSON.stringify(lage)}: ${r.bilder} Bilder je Sekunde`);
    assert.equal(r.offen, 0, `${JSON.stringify(lage)}: Bildanforderung offen`);
  }
});

// Inhaber 29.12.2026: Bewegung, die laenger als 5 Sekunden laeuft, braucht einen Stopp (WCAG 2.2.2).
test('Saison-Leiste: nach 5 Sekunden steht das Bild, in jeder Saison', () => {
  for (const szene of szenen) {
    const r = takten({ sekunden: 12, szene });
    assert.ok(r.vergangen > 4.8 && r.vergangen < 5.1, `${szene}: ${r.vergangen.toFixed(2)} s bewegt`);
    assert.equal(r.offen, 0, `${szene}: es wird weiter gezeichnet`);
  }
});

test('Saison-Hauch (Startseite): haelt nach derselben Zeit an und startet nicht neu', () => {
  const dauer = (d) => Number(/DAUER_MS = (\d+)/.exec(lies(d))?.[1]);
  assert.equal(dauer('assets/tp-saison.js'), 5000);
  assert.equal(dauer('assets/tp-saison-hauch.js'), 5000);
  const q = lies('assets/tp-saison-hauch.js');
  assert.match(q, /if \(bewegt >= DAUER_MS\) takt\(\)/);
  assert.match(q, /var an = los && [^;]*bewegt < DAUER_MS;/);
});

test('Saison-Hauch (Startseite): gleiche Bremse wie die Leiste', () => {
  const quelle = lies('assets/tp-saison-hauch.js');
  assert.match(quelle, /n - letzt < 30\)/, 'hoechstens 30 Bilder je Sekunde');
  assert.match(quelle, /var an = los && sicht/, 'erst nach dem Laden');
  assert.match(quelle, /addEventListener\('load', freigeben/);
  assert.match(quelle, /requestIdleCallback/);
});
