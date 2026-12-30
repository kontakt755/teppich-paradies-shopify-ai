import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

// Auf Rechner-Seiten (Rollenware, Teppich nach Mass) gibt es genau eine
// klebende Kaufleiste: die des Themes (Inhaberentscheidung 2026-09-19). Der
// Konflikt-Merge von PR #371 hatte zwei Entwuerfe nebeneinander hinterlassen -
// die Theme-Leiste war per Liquid abgeschaltet, die eingebaute des Rechners
// verloren; live gab es dadurch gar keine. Liquid laesst sich hier nicht
// ausfuehren, geprueft wird die Verdrahtung.

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lies = (...p) => readFileSync(join(root, ...p), 'utf8');
const rechner = (lies('blocks', 'tp-rollware-rechner.liquid') + '\n' + lies('assets', 'tp-rollware-rechner.js'));
const section = lies('sections', 'product-information.liquid');
const sticky = lies('assets', 'sticky-add-to-cart.js');

test('der Rollenrechner ist als Kaufweg mit Zielknopf markiert', () => {
  assert.match(rechner, /class="tp-rwc-\{\{ tp_rc_id \}\} tp-kaufweg"/);
  assert.match(rechner, /<button[^>]*\bdata-cta\b[^>]*\bdata-add-to-cart\b/);
  assert.match(rechner, /data-total/);
});

test('der Rollenrechner bringt keine eigene Kaufleiste mehr mit', () => {
  assert.doesNotMatch(rechner, /data-kaufleiste|tp-rwc-kaufleiste|aktualisiereKaufleiste/);
});

test('die Theme-Leiste wird auf Rechner-Seiten nicht mehr abgeschaltet', () => {
  assert.doesNotMatch(section, /tp_sticky_konfigurator/);
  // Nur interne Musterprodukte haben keinen direkten Kaufweg auf ihrer PDP.
  assert.match(section, /\{% if section\.settings\.enable_sticky_add_to_cart and product\.type != 'Musterservice' %\}/);
});

test('die Theme-Leiste findet den Kaufweg und bleibt ohne Ziel aus', () => {
  assert.match(sticky, /querySelector\('\.tp-kaufweg'\)/);
  assert.match(sticky, /querySelector\('\[data-add-to-cart\]'\)/);
  assert.match(sticky, /if \(!buyButtonsBlock\) return;/);
});

// Der Kaufknopf bleibt sichtbar und meldet beim Klick, was fehlt (#301) -
// gesperrt ist er nur waehrend des laufenden Warenkorb-Aufrufs. Seit Rundgang
// R2 #76 ohne echtes disabled: ein disabled-Knopf verliert den Tastaturfokus,
// und nach dem Schliessen des Warenkorbs stand der Fokus am Seitenanfang.
test('der Kaufknopf bleibt sichtbar; gesperrt nur waehrend /cart/add.js, ohne disabled', () => {
  // Nur echte Zuweisungen zaehlen - der Liquid-Kommentar nennt das alte Verhalten.
  assert.doesNotMatch(rechner, /^\s*cta\.hidden\s*=/m);
  assert.doesNotMatch(rechner, /^\s*cta\.disabled\s*=/m);
  assert.match(rechner, /if \(inFlight \|\| cta\.tpGesperrt\) return;/);
  assert.match(rechner, /inFlight = true;\s*\n\s*sperren\(true\);/);
  // Sperre = aria-disabled (Vorleseprogramm, Kaufleiste) plus Optik von :disabled.
  assert.match(rechner, /cta\.classList\.toggle\('is-busy', an\);\s*\n\s*if \(an\) cta\.setAttribute\('aria-disabled', 'true'\);/);
  assert.match(rechner, /\.tp-rwc-cta\.is-busy \{[^}]*cursor: not-allowed/);
  assert.match(sticky, /target\.getAttribute\('aria-disabled'\) === 'true'/);
});

// Live-Gegenprobe w-061: Die Leiste las das Stueck aus [data-stueck-mass],
// das der Rechner seit PR #691 nicht mehr rendert. Ohne Farbwaehler blieb die
// Zeile auf der Startvariante ("200 cm"), obwohl 400 cm gewaehlt waren.
// Jeder [data-...]-Selektor der Leiste braucht deshalb ein Gegenstueck im Theme.
test('jeder Rechner-Selektor der Leiste existiert im Theme-Markup', () => {
  const markup = ['blocks', 'snippets', 'sections']
    .flatMap((ordner) => readdirSync(join(root, ordner))
      .filter((datei) => datei.endsWith('.liquid'))
      .map((datei) => lies(ordner, datei)))
    .join('\n');
  const selektoren = [...new Set([...sticky.matchAll(/\[(data-[a-z-]+)/g)].map((m) => m[1]))];
  assert.ok(selektoren.length > 0);
  for (const attr of selektoren) {
    assert.ok(new RegExp(`\\b${attr}\\b`).test(markup), `${attr} fehlt im Markup`);
  }
  assert.doesNotMatch(sticky, /data-stueck/);
});

test('der Rollenrechner meldet Breite und Laenge am Kaufweg', () => {
  assert.match(rechner, /class="tp-rwc-\{\{ tp_rc_id \}\} tp-kaufweg"[^>]*data-tp-breite=""[^>]*data-tp-laenge=""/);
  assert.match(rechner, /root\.setAttribute\('data-tp-breite', w > 0 && !wErr \? String\(w\) : ''\);/);
  assert.match(rechner, /root\.setAttribute\('data-tp-laenge', valid && w > 0 \? String\(len\) : ''\);/);
  assert.match(sticky, /attributeFilter: \['data-tp-breite', 'data-tp-laenge', 'data-tp-ek-vorbelegt'\]/);
});

// Fuehrt die echte Methode #syncRechnerVariantLine in einem VM-DOM-Adapter aus.
function variantenzeile({ attrs, farbe = '', start = '200 cm' }) {
  const anfang = sticky.indexOf('  #syncRechnerVariantLine(target) {');
  const ende = sticky.indexOf('\n  #syncGalleryImage()', anfang);
  assert.ok(anfang >= 0 && ende > anfang, 'Methodengrenzen nicht gefunden');
  const methode = sticky.slice(anfang, ende).trim().replace(/^#syncRechnerVariantLine/, 'function syncRechnerVariantLine');
  const context = vm.createContext({ attrs, farbe, start });
  return JSON.parse(vm.runInContext(`
    class HTMLElement {
      constructor(a = {}) {
        this.a = a; this.style = {}; this.title = ''; this.textContent = '';
        this.dataset = {};
        for (const [k, v] of Object.entries(a)) {
          this.dataset[k.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
        }
      }
      hasAttribute(n) { return n in this.a; }
    }
    class HTMLInputElement extends HTMLElement {}
    ${methode}
    const kaufweg = new HTMLElement(attrs);
    const zeile = new HTMLElement();
    zeile.textContent = start;
    const input = Object.assign(new HTMLInputElement(), { value: farbe });
    const section = { querySelector: () => (farbe ? input : null) };
    const leiste = {
      querySelector: (s) => (s === '.sticky-add-to-cart__variant' ? zeile : null),
      closest: () => section,
    };
    syncRechnerVariantLine.call(leiste, { closest: () => kaufweg });
    JSON.stringify({ text: zeile.textContent, title: zeile.title });
  `, context, { timeout: 1000 }));
}

test('Leiste zeigt das Stueck aus dem Rechner, nie die Startbreite', () => {
  const stueck = { 'data-tp-breite': '400', 'data-tp-laenge': '205' };
  assert.deepEqual(variantenzeile({ attrs: stueck }),
    { text: '400 × 205 cm', title: 'Breite 400 cm · Länge 205 cm' });
  assert.equal(variantenzeile({ attrs: stueck, farbe: 'Sand Hell' }).text, '400 × 205 cm · Sand Hell');
  assert.equal(variantenzeile({ attrs: { 'data-tp-breite': '1250', 'data-tp-laenge': '1500' } }).text, '1.250 × 1.500 cm');
  // Ohne gueltige Laenge: die gewaehlte Breite statt der Startvariante.
  assert.equal(variantenzeile({ attrs: { 'data-tp-breite': '400', 'data-tp-laenge': '' } }).text, 'Breite 400 cm');
  // Raummass ohne Breite: lieber leer als falsch.
  assert.equal(variantenzeile({ attrs: { 'data-tp-breite': '', 'data-tp-laenge': '' } }).text, '');
});

test('Einfass-Konfigurator meldet kein Stueck: Zeile nur mit Farbe, sonst unveraendert', () => {
  assert.equal(variantenzeile({ attrs: { 'data-tp-ek': '' }, start: 'Grau' }).text, 'Grau');
  assert.equal(variantenzeile({ attrs: { 'data-tp-ek': '' }, farbe: 'Anthrazit' }).text, 'Anthrazit');
});

// Eine Regel auf allen Breiten (Shop Next Level, Runde 2): Leiste zeigen, sobald
// der Hauptkaufknopf nicht im Bild ist - oberhalb wie unterhalb -, verbergen,
// solange er sichtbar ist. Unterhalb erst nach dem ersten Scrollen, damit sie
// bei Position 0 (auch mit vorbelegtem Mass) nicht ueber "1. Farbe" liegt.
test('Leiste: eine Regel - Knopf nicht im Bild, unterhalb erst nach dem Scrollen', () => {
  const regel = sticky.match(/#leisteZeigen\(rect\) \{([\s\S]*?)\n  \}/)?.[1] ?? '';
  // Messpunkt ist der Kaufknopf; steht beim Teppich nach Mass noch der Hinweisknopf
  // zum Massfeld an seiner Stelle, zaehlt dieser (2026-12-22).
  assert.match(regel, /const ziel = this\.#targetAddToCartButton;/);
  assert.match(regel, /ziel\?\.hidden \? ziel\.closest\('\[data-tp-ek\]\[data-tp-klappweg\]'\)\?\.querySelector\('\[data-cta-hinweis\]'\) : null/);
  assert.match(regel, /\(hinweis \?\? ziel\)\?\.getBoundingClientRect\(\)/);
  assert.match(regel, /if \(ref\.bottom < 0\) return true;/);
  // "im Bild" endet an der unteren Kante des freien Bildes (#bildUnten), nicht
  // mehr blind an der Fensterhoehe (2026-12-22, Cookie-Hinweis unten fest).
  assert.match(regel, /const unten = this\.#bildUnten\(\);/);
  assert.match(regel, /if \(ref\.top < unten\) return false;/);
  assert.match(regel, /return window\.scrollY > 120;/);
  // keine Handy-Sonderregel mehr
  assert.doesNotMatch(regel, /matchMedia/);
  // Scroll und Observer fuehren dieselbe Entscheidung nach
  assert.match(sticky, /#leisteNachfuehren\(\) \{/);
  assert.match(sticky, /window\.addEventListener\('scroll', this\.#handleScroll/);
  assert.equal((sticky.match(/this\.#leisteZeigen\(/g) || []).length, 3);
});

// Seit PR 3350 (22.12.2026) steht der Cookie-Hinweis am Handy fest am unteren
// Rand, bis der Kunde entschieden hat. Der Kaufknopf konnte darunter liegen und
// galt trotzdem als "im Bild": weder Knopf noch Leiste waren zu sehen. Jetzt
// endet das Bild an der Oberkante des Hinweises. Ausgefuehrt werden die echten
// Ruempfe von #bildUnten und #leisteZeigen.
test('Leiste: Knopf unter dem Cookie-Hinweis zaehlt nicht als im Bild', () => {
  const rumpf = (name, param) => sticky.match(new RegExp(`#${name}\\(${param}\\) \\{([\\s\\S]*?)\\n  \\}`))?.[1] ?? '';
  const bildUntenRumpf = rumpf('bildUnten', '');
  const zeigenRumpf = rumpf('leisteZeigen', 'rect');
  assert.ok(bildUntenRumpf && zeigenRumpf, 'Ruempfe nicht gefunden');
  assert.doesNotMatch(bildUntenRumpf, /matchMedia/);
  const VH = 800;
  const pruefe = ({ knopfTop, scrollY = 500, banner = null }) => {
    const umgebung = {
      window: { innerHeight: VH, scrollY },
      document: { getElementById: (id) => (id === 'shopify-pc__banner' && banner ? { getBoundingClientRect: () => banner } : null) },
    };
    const mache = (kopf, text) => vm.runInNewContext(`(function (${kopf}) {${text.replaceAll('this.#', 'this._')}})`, umgebung);
    const self = {
      _targetAddToCartButton: { hidden: false, getBoundingClientRect: () => ({ top: knopfTop, bottom: knopfTop + 50, height: 50 }) },
    };
    self._bildUnten = mache('', bildUntenRumpf).bind(self);
    return mache('rect', zeigenRumpf).call(self, { top: knopfTop, bottom: knopfTop + 50, height: 50 });
  };
  const unten = { top: VH - 135, bottom: VH, height: 135 }; // Hinweis fest unten, Leiste aus
  const ueberLeiste = { top: VH - 135 - 74, bottom: VH - 74, height: 135 }; // Leiste an: Hinweis steht 74 px hoeher

  // ohne Hinweis wie bisher: Knopf im Fenster = Leiste aus, darunter erst nach dem Scrollen
  assert.equal(pruefe({ knopfTop: 700 }), false);
  assert.equal(pruefe({ knopfTop: 900 }), true);
  assert.equal(pruefe({ knopfTop: 900, scrollY: 0 }), false);
  assert.equal(pruefe({ knopfTop: -200 }), true);
  // der Fehler: Knopf liegt im Fenster, aber unter dem Hinweis -> Leiste zeigen
  assert.equal(pruefe({ knopfTop: 700, banner: unten }), true);
  // Knopf ueber dem Hinweis: sichtbar, Leiste aus
  assert.equal(pruefe({ knopfTop: 600, banner: unten }), false);
  // kein Flackern: mit eingeblendeter Leiste rueckt der Hinweis 74 px hoch, der Knopf bleibt verdeckt
  assert.equal(pruefe({ knopfTop: 700, banner: ueberLeiste }), true);
  assert.equal(pruefe({ knopfTop: 600, banner: ueberLeiste }), true);
  // erst wenn der Knopf ueber dem hochgerueckten Hinweis steht, geht die Leiste weg - und bleibt weg
  assert.equal(pruefe({ knopfTop: 580, banner: ueberLeiste }), false);
  assert.equal(pruefe({ knopfTop: 580, banner: unten }), false);
  // bei Position 0 bleibt die Regel "erst nach dem ersten Scrollen"
  assert.equal(pruefe({ knopfTop: 700, banner: unten, scrollY: 0 }), false);
  // Desktop: der Hinweis steht oben und nimmt unten nichts weg
  assert.equal(pruefe({ knopfTop: 700, banner: { top: 0, bottom: 90, height: 90 } }), false);
  // ausgeblendeter Hinweis (Menue offen, entschieden) zaehlt nicht
  assert.equal(pruefe({ knopfTop: 700, banner: { top: 0, bottom: 0, height: 0 } }), false);
});

// w-376: Der Einfass-Konfigurator verbirgt seinen Knopf ohne gueltige Masse.
// Die Leiste fuehrt dann selbst zum ersten fehlenden Feld - nie bei
// Anfrage-Formen oder wenn der Knopf aus anderem Grund fehlt.
test('Konfigurator: Leiste kennt das fehlende Massfeld', () => {
  const rumpf = sticky.match(/#ekMassFeld\(target\) \{([\s\S]*?)\n  \}/)?.[1] ?? '';
  const ekMassFeld = vm.runInNewContext(`(target) => {${rumpf}}`);
  const feld = (value, { invalid = false, versteckt = false } = {}) => ({
    value, getAttribute: (a) => (a === 'aria-invalid' ? String(invalid) : null),
    closest: (s) => (s === '[hidden]' && versteckt ? {} : null),
  });
  const knopf = (felder, { hidden = true, konfigHidden = false, vorbelegt = false } = {}) => {
    const ek = { querySelector: () => ({ hidden: konfigHidden }), querySelectorAll: () => felder, hasAttribute: (n) => n === 'data-tp-ek-vorbelegt' && vorbelegt };
    return { hidden, closest: (s) => (s === '[data-tp-ek]' ? ek : null) };
  };
  const b = feld(''), l = feld('');
  assert.equal(ekMassFeld(knopf([b, l])), b);
  const l2 = feld('400', { invalid: true });
  assert.equal(ekMassFeld(knopf([feld('200'), l2])), l2);
  // Rund: verstecktes Laengenfeld zaehlt nicht
  assert.equal(ekMassFeld(knopf([feld('200'), feld('', { versteckt: true })])), null);
  assert.equal(ekMassFeld(knopf([b, l], { hidden: false })), null);
  assert.equal(ekMassFeld(knopf([b, l], { konfigHidden: true })), null);
  // Vorbelegtes Einstiegsmass (Kaufweg 2026-12-04): Knopf sichtbar, Felder gefuellt -
  // die Leiste fuehrt trotzdem zum ersten Massfeld; nie bei verborgenem Konfigurator.
  const v = feld('80');
  assert.equal(ekMassFeld(knopf([v, feld('150')], { hidden: false, vorbelegt: true })), v);
  assert.equal(ekMassFeld(knopf([v, feld('150')], { hidden: false, vorbelegt: true, konfigHidden: true })), null);
  assert.equal(ekMassFeld({ hidden: true, closest: () => null }), null);
  assert.equal(ekMassFeld(null), null);
  // Klick geht nie an den verborgenen Knopf
  assert.match(sticky, /const ekFeld = this\.#ekMassFeld\(target\);\s*\n\s*if \(ekFeld\) \{[\s\S]*?return;/);
});

// w-690: Nur vorbelegtes Einstiegsmass - "Maße prüfen" rueckt den Hauptknopf gut
// sichtbar unter den klebenden Kopf, fokussiert ihn (keine Tastatur) und kauft nichts.
test('Konfigurator: vorbelegtes Mass fuehrt zum Hauptknopf unter den Kopf', () => {
  const rumpf1 = sticky.match(/#ekVorbelegtKnopf\(target\) \{([\s\S]*?)\n  \}/)?.[1] ?? '';
  const rumpf2 = sticky.match(/#zumKnopfFuehren\(knopf\) \{([\s\S]*?)\n  \}/)?.[1] ?? '';
  assert.ok(rumpf1 && rumpf2);
  const ek = (vorbelegt, konfigHidden = false) => ({
    hasAttribute: (n) => n === 'data-tp-ek-vorbelegt' && vorbelegt,
    querySelector: () => ({ hidden: konfigHidden }),
  });
  const knopf = (o = {}) => {
    const umschlag = { fokus: 0, attrs: {}, hasAttribute(n) { return n in this.attrs; }, setAttribute(n, v) { this.attrs[n] = v; }, focus(opt) { this.fokus++; this.opt = opt; } };
    const k = { hidden: false, disabled: false, fokus: 0, top: 700, height: 50, parentElement: umschlag,
      getBoundingClientRect() { return { top: this.top, height: this.height }; },
      focus(opt) { this.fokus++; this.opt = opt; },
      closest: () => o.ek };
    return Object.assign(k, o.knopf);
  };
  const findeMit = (handy) => vm.runInNewContext(`(target) => {${rumpf1}}`, { globalThis: { matchMedia: (q) => ({ matches: handy && q === '(max-width: 749px)' }) } });
  const finde = findeMit(true);
  assert.equal(finde(null), null);
  assert.equal(findeMit(false)(knopf({ ek: ek(true) })), null, 'Desktop: alter Weg ins Massfeld');
  assert.equal(finde(knopf({ ek: ek(false) })), null, 'nicht vorbelegt: alter Weg');
  assert.equal(finde(knopf({ ek: ek(true, true) })), null, 'Konfigurator verborgen');
  assert.equal(finde(knopf({ ek: ek(true), knopf: { hidden: true } })), null);
  assert.equal(finde(knopf({ ek: ek(true), knopf: { height: 0 } })), null);
  const k = knopf({ ek: ek(true) });
  assert.equal(finde(k), k);

  const lauf = (ruhig, k2) => {
    const scrolls = [];
    const ctx = {
      document: { querySelectorAll: () => [{}, {}] },
      getComputedStyle: (el) => ({ position: el.fix ? 'sticky' : 'static' }),
      window: { innerHeight: 800, scrollBy: (o) => scrolls.push(o) },
      globalThis: { matchMedia: () => ({ matches: ruhig }) },
    };
    ctx.document.querySelectorAll = () => [{ fix: true, getBoundingClientRect: () => ({ bottom: 100 }) }, { getBoundingClientRect: () => ({ bottom: 900 }) }];
    vm.runInNewContext(`(function (knopf) {${rumpf2}})`, ctx)(k2);
    return scrolls;
  };
  // Knopfmitte 725, freier Bereich 100..800 (Mitte 450) -> 275 nach unten, weich
  const a = knopf({ ek: ek(true) });
  assert.deepEqual(JSON.parse(JSON.stringify(lauf(false, a))), [{ top: 275, behavior: 'smooth' }]);
  assert.equal(a.fokus, 0, 'Fokus nie auf dem Kaufknopf (gehaltenes Enter wuerde kaufen)');
  assert.equal(a.parentElement.fokus, 1, 'Fokus auf den Umschlag');
  assert.deepEqual(JSON.parse(JSON.stringify(a.parentElement.opt)), { preventScroll: true }, 'Fokus ohne Sprung');
  assert.equal(lauf(true, knopf({ ek: ek(true) }))[0].behavior, 'auto', 'reduzierte Bewegung');
  // Der Klick ruft das vor dem Massfeld auf und kauft nichts
  assert.match(sticky, /const ekKnopf = this\.#ekVorbelegtKnopf\(target\);\s*\n\s*if \(ekKnopf\) \{\s*\n\s*this\.#zumKnopfFuehren\(ekKnopf\);\s*\n\s*return;/);
  assert.ok(sticky.indexOf('this.#ekVorbelegtKnopf(target)') < sticky.indexOf('const ekFeld = this.#ekMassFeld(target);'));
});

// Codex-Review #2182: Wechsel zu einer Anfrage-Form aendert nur [data-konfig],
// nicht den Knopf - die Leiste muss das trotzdem mitbekommen.
test('Konfigurator: Leiste beobachtet hidden am Konfigurator', () => {
  assert.match(sticky, /kaufweg\.querySelector\('\[data-konfig\]'\);\s*\n\s*if \(konfig\) this\.#targetStateObserver\.observe\(konfig, \{ attributes: true, attributeFilter: \['hidden'\] \}\);/);
});
