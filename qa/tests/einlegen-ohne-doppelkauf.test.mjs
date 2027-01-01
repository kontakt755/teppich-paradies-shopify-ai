// Kaufwege mit eigenem /cart/add.js (Laeufer, Matte nach Mass, Rolle, Unterlage zum Mass,
// Pakete, Wunschmass-Teppich, Musterseite): Antwortet der Shop
// beim Einlegen mit 502, bricht das Netz ab oder kommt nichts, kann der Artikel trotzdem im
// Warenkorb liegen. "Erneut versuchen" sendete bis 29.12.2026 blind noch einmal und legte ihn
// doppelt ein (assets/tp-einlegen.js). Echte Bloecke und Skripte in Chromium und WebKit; der
// Shop ist eine Attrappe, die gleiche Zeilen wie Shopify zusammenlegt.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const WURZEL = new URL('../../', import.meta.url);
const lies = (datei) => fs.readFileSync(new URL(datei, WURZEL), 'utf8');
const js = fs.readdirSync(new URL('assets/', WURZEL)).filter((f) => f.endsWith('.js'));
const importmap = JSON.stringify({ imports: Object.fromEntries(js.map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });

// Nur was liquidjs nicht kennt, kommt weg; ein paar Beigaben ohne Kaufwirkung bleiben leer.
const putzen = (text) => ['doc', 'stylesheet', 'schema', 'javascript']
  .reduce((t, tag) => t.replace(new RegExp(`{%-?\\s*${tag}\\s*-?%}[\\s\\S]*?{%-?\\s*end${tag}\\s*-?%}`, 'g'), ''), text)
  .replace(/{%-?\s*style\s*-?%}/g, '<style>').replace(/{%-?\s*endstyle\s*-?%}/g, '</style>')
  .replace(/{%-?\s*(content_for|sections?|layout)\b[\s\S]*?-?%}/g, '')
  .replace(/{%-?\s*form\b[\s\S]*?-?%}/g, '<form>').replace(/{%-?\s*endform\s*-?%}/g, '</form>');
const leer = new Set(['tp-mass-vertrauen', 'tp-angebot-kasten', 'tp-lieferdatum', 'tp-einfass-kanten', 'tp-raummass']);
const engine = new Liquid({ templates: Object.fromEntries(fs.readdirSync(new URL('snippets/', WURZEL)).filter((f) => f.endsWith('.liquid'))
  .map((f) => [f.slice(0, -7), leer.has(f.slice(0, -7)) ? '' : putzen(lies(`snippets/${f}`))])) });
for (const [name, filter] of Object.entries({
  asset_url: (v) => `/assets/${v}`, image_url: () => '', image_tag: () => '', stylesheet_tag: () => '', inline_asset_content: () => '',
  t: String, json: (v) => JSON.stringify(v ?? null), money: (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`,
})) engine.registerFilter(name, filter);

const felder = (gruppen = {}) => ({ service: {}, custom: {}, preis: {}, aktion: {}, lieferant: {}, ...Object.fromEntries(Object.entries(gruppen)
  .map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([n, value]) => [n, { value }]))])) });
const produkt = (type, optionen, werte, gruppen, preis) => {
  const variants = werte.map((options, i) => ({ id: 8001 + i, title: options.join(' / '), options, option1: options[0], option2: options[1] ?? null,
    price: preis, available: true, compare_at_price: null, metafields: felder({ service: { einfassen: 'Verfügbar' } }) }));
  return { id: 8, handle: 'x', title: 'Test', type, url: '/products/x', tags: [], available: true, options: optionen, variants, price: preis,
    has_only_default_variant: false, selected_or_first_available_variant: variants[0], media: [], images: [], collections: [], metafields: felder(gruppen),
    options_with_values: optionen.map((name, i) => ({ name, position: i + 1, values: [...new Set(werte.map((w) => w[i]))], selected_value: werte[0][i] })) };
};
// Gruen gibt es nur 500 cm breit.
const rolle = produkt('Teppichboden', ['Farbe', 'Breite'], [
  ['Natur', '400 cm'], ['Natur', '500 cm'], ['Natur', 'Wunschmaß'], ['Grau', '400 cm'], ['Grau', '500 cm'], ['Grau', 'Wunschmaß'], ['Grün', '500 cm'],
], { service: { einfassen: 'Verfügbar' }, custom: { rollenbreite: 4 } }, 5000);
const paket = produkt('Teppichfliesen', ['Farbe'], [['Blau']], { custom: { qm_pro_paket: 5 } }, 10000);
const wunschmass = produkt('Teppich', ['Farbe'], [['Natur']], { custom: { wunschmass_mindestbreite_cm: 50, wunschmass_maximalbreite_cm: 400, wunschmass_mindestlaenge_cm: 50, wunschmass_maximallaenge_cm: 500 } }, 50);
const block = (name, product, settings) => engine.parseAndRenderSync(putzen(lies(`blocks/${name}.liquid`)), {
  block: { id: 'b', settings, shopify_attributes: '' }, product, closest: { product }, settings: {}, section: { id: 'x', settings: {} },
  routes: { cart_url: '/cart', root_url: '/' }, cart: { items: [], item_count: 0 }, pages: {}, collections: {}, all_products: {},
  request: { design_mode: false, page_type: 'product' }, template: { name: 'product' }, shop: { metafields: felder(), address: {} } });


// Laeufer mit Einfassung
const dienst = (id, price, rest) => ({ selected_or_first_available_variant: { id, price, available: true }, variants: [], metafields: felder(), ...rest });
const laeufer = produkt('Läufer nach Maß', ['Breite'], [['80 cm']], { service: { max_laenge_cm: 1000, min_seite_cm: 50 }, custom: { preis_pro_001_lfm: true } }, 25);
const LAEUFER = { modus: 'laeufer', max_stueck: 20, titel_masse: 'M', label_laenge: 'L', pauschale_produkt: dienst(600, 1499),
  einfass_produkt: dienst(501, 1053, { variants: [{ id: 501, price: 1053, available: true, option1: '80 cm', option2: 'Baumwollband' }],
    metafields: felder({ service: { bandfarben: { Baumwollband: ['Mohn', 'Natur'] } } }) }) };
// Konfigurator: Markup wie im Block, soweit das Skript es braucht. Skripte in der Reihenfolge des Blocks.
const skripte = (name) => [...lies(`blocks/${name}.liquid`).matchAll(/<script src="{{ '([\w-]+\.js)' \| asset_url }}"/g)].map(([, f]) => `<script src="/assets/${f}" defer></script>`).join('');
const EK = { art: 'fertig', rollenrichtung: '', max_breite_cm: 200, max_laenge_cm: 300, min_seite_cm: 30, wort: 'matte', mindestpreis_cent: 0, erster_schritt: 2, kettel: null, kettel_service_failed: false, kante_inklusive: false, pauschale: null, formzuschlag: null, formzuschlag_produkt: null, zuschnitt: null, rollen: [], formen: ['rechteck'], anfrage_formen: [], produkt: 'Test', handle: 'x', produkt_id: 4, produkt_url: '/products/x', selected_id: 4001, baender: [], band_fest: '',
  varianten: [{ id: 4001, price: 85, available: true, max_breite_cm: 200, farbe: 'Natur', farbnummer: 'N1', optionen: ['Natur'] }] };
const UNTERLAGE = { plaetze: [{ key: 'rolle', produkte: [{ key: 'rolle', art: 'rolle', varianten: [{ id: 1, title: '1 mm, 80 cm breit (je lfm)', price: 890, available: true }] }] }] };
const konfigurator = () => `<div data-tp-ek id="ek"><div data-schritt="form"><label><input type="radio" name="tp-ek-form-x" value="rechteck" checked> Rechteck</label></div><div data-konfig><label><span data-label-breite>Breite</span><input type="number" data-breite></label><label data-feld-laenge>Länge<input type="number" data-laenge></label><p data-fehler hidden></p><p data-grenzen></p><details data-vorschau><svg viewBox="0 0 360 250" data-svg></svg><p data-legende></p></details><div data-rechnung hidden><strong data-summe>–</strong></div><button type="button" data-cta disabled>In den Warenkorb</button><a href="/cart" data-warenkorb hidden>Warenkorb</a></div><div data-anfrage hidden></div>
  <div class="tp-ek__tipp"><div data-unterlage-vorschlag="rolle" hidden><span data-uv-text></span><span data-uv-preis></span><button type="button" data-uv-knopf>Mit in den Warenkorb</button></div></div>
  <script type="application/json" data-tp-unterlage-daten>${JSON.stringify(UNTERLAGE)}</script><script type="application/json" data-tp-ek-daten>${JSON.stringify(EK)}</script></div>
  <script>window.TPZuschnitt={abgleichen:()=>Promise.resolve()};</script>${skripte('tp-einfass-konfigurator')}`;

const matteMass = async (page) => {
  await page.locator('[data-breite]').fill('60');
  await page.locator('[data-laenge]').fill('90');
  await page.locator('[data-laenge]').blur();
};
// Meldungen: erneut (Einlegen gescheitert), zu (Warenkorb nicht lesbar), pruefen, abgelehnt (422).
const AM_KNOPF = { erneut: /^Nicht hinzugefügt – .*erneut versuchen$/, zu: /^Bitte erneut versuchen$/, pruefen: /^Bitte Warenkorb prüfen$/, abgelehnt: /^Nicht hinzugefügt$/ };
const DARUNTER = { erneut: /^Produkt konnte nicht hinzugefügt werden\.$/, zu: /^Der Shop antwortet gerade nicht/, pruefen: /^Dieser Artikel liegt im Warenkorb/, abgelehnt: /^Nur 3 auf Lager\.$/ };
// eindeutig: Der Versuch ist im Warenkorb an _Gruppe oder am vorher gelesenen Stand erkennbar.
const WEGE = {
  Läufer: { html: () => block('tp-laengen-zuschnitt', laeufer, LAEUFER), knopf: '[data-cta]', id: 8001, menge: 300, eindeutig: true, ausfuellen: async (page) => {
    await page.locator('[data-laenge]').fill('300');
    for (const s of ['[data-einfassung]', '[data-bandfarbe]']) await page.locator(s).evaluate((e) => { e.value = e.options[1].value; e.dispatchEvent(new Event('change', { bubbles: true })); });
  } },
  Matte: { html: konfigurator, knopf: '[data-cta]', id: 4001, menge: 54, eindeutig: true, ausfuellen: matteMass },
  Rolle: { html: () => block('tp-rollware-rechner', rolle, { muster_anzeigen: false }), knopf: '.tp-rwc-cta', id: 8001, menge: 17, eindeutig: true, fragtNach: true,
    ausfuellen: (page) => page.locator('[data-length-input]').fill('420') },
  Unterlage: { html: konfigurator, knopf: '[data-uv-knopf]', id: 1, menge: 1, eindeutig: false, ausfuellen: matteMass },
  Paket: { html: () => `${block('paket-auswahl', paket, { raummass_helfer: false })}<cart-drawer-component></cart-drawer-component><script>customElements.define('cart-drawer-component',class extends HTMLElement{open(){}})</script>`, knopf: '[data-add-to-cart]', meldung: '[data-cart-message]', id: 8001, menge: 3, eindeutig: false,
    ausfuellen: (page) => page.locator('[data-sqm-input]').fill('12') },
  // Die naechsten beiden wechseln nach dem Erfolg zum Warenkorb.
  Wunschmaß: { html: () => block('tp-teppich-wunschmass', wunschmass, {}), knopf: '[data-add-to-cart]', meldung: '[data-cart-message]', id: 8001, menge: 600, eindeutig: false, wechselt: true,
    ausfuellen: async (page) => { await page.locator('[data-input="width"]').fill('200'); await page.locator('[data-input="length"]').fill('300'); } },
  Muster: { html: () => engine.parseAndRenderSync(putzen(lies('sections/tp-sample-checkout.liquid')), { section: { id: 'x', settings: {} }, routes: { cart_url: '/cart' }, collections: {}, shop: { metafields: felder() } }),
    knopf: '[data-sample-submit]', meldung: '[data-sample-error]', id: 9001, menge: 1, eindeutig: true, wechselt: true, einmalig: true,
    texte: { ...DARUNTER, erneut: /^Das Hinzufügen hat nicht funktioniert/, abgelehnt: /^Das Hinzufügen hat nicht funktioniert/ },
    ausfuellen: (page) => page.locator('[data-sample-color="Natur"] input').check({ force: true }) },
};
// Wartezeiten der Knoepfe (3 und 8 s) verkuerzt; die Sendefrist nur, wo sie geprueft wird.
const seite = (weg, kurzeFrist) => `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>[hidden],.hidden{display:none!important}</style><script type="importmap">${importmap}</script>
  <script>window.Theme={routes:{},translations:{}};window.Shopify={};window.ereignisse=[];
  const warte=window.setTimeout;window.setTimeout=(f,ms,...a)=>warte(f,ms>=2500?300:ms,...a);
  // Nur das Einlegen (20 s) gibt frueh auf. Das Nachsehen im Warenkorb behaelt seine 8 s: Mit 1 s
  // scheiterte es beim Kaltstart des Browsers im vollen Testlauf (Deploy-Abbruch am 01.01.2027).
  ${kurzeFrist ? 'const frist=AbortSignal.timeout;AbortSignal.timeout=(ms)=>frist.call(AbortSignal,ms>=20000?1000:ms);' : ''}
  // Knopf und Meldung wechseln nach 300 ms zurueck: mitschreiben statt im richtigen Augenblick hinsehen.
  window.texte=[];new MutationObserver(()=>document.querySelectorAll('${WEGE[weg].knopf},${WEGE[weg].meldung ?? WEGE[weg].knopf}').forEach((n)=>window.texte.push(n.textContent))).observe(document,{subtree:true,childList:true,characterData:true});
  for(const e of ['cart:update','cart:error','tp:rechner-warenkorb'])document.addEventListener(e,()=>window.ereignisse.push(e));</script></head>
  <body><main><div class="shopify-section">${WEGE[weg].html()}</div></main></body></html>`;

const pfad = (typ) => { try { const p = typ.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } };
const BROWSER = [['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath], ['WebKit', webkit, pfad(webkit)]];

for (const [name, typ, executablePath] of BROWSER) {
  test(`Einlegen ohne Doppelkauf (${name})`, { skip: executablePath ? false : 'Browser nicht vorhanden', concurrency: 4 }, async (t) => {
    const browser = await typ.launch({ executablePath });
    t.after(() => browser.close());

    // Vier Faelle zugleich: Die Safari-Pruefung auf GitHub endet nach 7 Minuten.
    const faelle = [];
    // antworten je /cart/add.js: { art, gespeichert }. art: 502, netz, haengt, 422, sonst Erfolg.
    const fall = (weg, titel, antworten, ablauf, vorher = []) => faelle.push(t.test(`${weg}: ${titel}`, async () => {
      const W = WEGE[weg];
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(6000);
      const fehler = [];
      const korb = [...vorher];
      const s = { page, gesendet: 0, korbZu: false };
      page.on('pageerror', (e) => fehler.push(e.message));
      const speichern = (zeilen) => zeilen.forEach((z) => {
        const p = JSON.stringify(z.properties ?? {});
        const da = korb.find((k) => k.variant_id === Number(z.id) && JSON.stringify(k.properties ?? {}) === p);
        if (da) da.quantity += z.quantity; else korb.push({ variant_id: Number(z.id), quantity: z.quantity, properties: z.properties ?? null });
      });
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        const { pathname } = url;
        if (pathname === '/products/x' && !url.searchParams.has('section_id')) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite(weg, antworten.some((a) => a.art === 'haengt')) });
        if (pathname.startsWith('/assets/') && fs.existsSync(new URL(pathname.slice(1), WURZEL))) {
          return route.fulfill({ contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: lies(pathname.slice(1)) });
        }
        if (pathname === '/cart') return route.fulfill({ contentType: 'text/html', body: '<h1>Warenkorb</h1>' });
        if (pathname === '/products/x.js') return route.fulfill({ json: { id: 8, handle: 'x', title: 'Test', type: 'Teppichboden', tags: [], options: [{ name: 'Farbe', position: 1 }],
          variants: ['Natur', 'Grau'].map((f, i) => ({ id: 8001 + i, title: f, option1: f, options: [f], available: true, featured_image: null })) } });
        if (pathname === '/products/kostenloses-muster.js') return route.fulfill({ json: { variants: [{ id: 9001, available: true }] } });
        if (pathname === '/cart.js') return s.korbZu ? route.fulfill({ status: 503, body: '' }) : route.fulfill({ json: { items: korb } });
        if (pathname === '/cart/add.js') {
          const k = route.request().postDataJSON();
          const zeilen = k.items ?? [k];
          const { art, gespeichert } = antworten[s.gesendet++] ?? {};
          s.nachholen = () => speichern(zeilen);
          if (gespeichert || !art) speichern(zeilen);
          if (art === 'netz') return route.abort().catch(() => {});
          if (art === 'haengt') return undefined;
          if (art === '502') return route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502</h1>' });
          if (art === '422') return route.fulfill({ status: 422, json: { status: 422, description: 'Nur 3 auf Lager.' } });
          return route.fulfill({ json: { items: zeilen.map((z) => ({ variant_id: z.id })) } });
        }
        return route.fulfill({ status: 404, body: '' });
      });
      const knopf = page.locator(W.knopf);
      s.hinweis = () => page.locator('[data-cta-hint]').textContent();
      // Text am Knopf oder in der Meldung seit dem letzten Klick
      s.zeigt = async (text) => {
        let texte = [];
        for (let i = 0; i < 60; i++) {
          texte = await page.evaluate(() => window.texte);
          if (texte.some((x) => text.test(x))) return;
          await page.waitForTimeout(50);
        }
        assert.fail(`${text} nicht gezeigt, sondern ${JSON.stringify([...new Set(texte)])}`);
      };
      s.erfolg = () => (W.wechselt ? page.waitForURL('**/cart') : s.zeigt(/^Im Warenkorb$|m² hinzugefügt$/));
      // Klick wie im Fenster des Kunden; danach warten, bis der Knopf nicht mehr laedt.
      s.klick = async () => {
        await page.waitForFunction((sel) => { const k = document.querySelector(sel); return k && !k.disabled && !k.tpGesperrt && k.getAttribute('aria-disabled') !== 'true'; }, W.knopf);
        await knopf.evaluate((k) => { window.texte = []; k.click(); });
        await page.waitForFunction(([sel, meldung]) => {
          const k = document.querySelector(sel);
          return !k || (/Wird hinzugefügt/.test(k.textContent) === false && (!meldung || !k.disabled || /Im Warenkorb/.test(k.textContent) || document.querySelector(meldung).textContent !== ''));
        }, [W.knopf, W.meldung]);
      };
      s.auf = async () => { await page.goto('http://tp.test/products/x?produkt=x'); await W.ausfuellen(page); };
      s.menge = () => korb.filter((z) => z.variant_id === W.id).reduce((n, z) => n + z.quantity, 0) / W.menge;
      s.ereignisse = (e) => page.evaluate((x) => window.ereignisse.filter((y) => y === x).length, e);
      try {
        await s.auf();
        await ablauf(s, W);
        assert.deepEqual(fehler, []);
      } finally { await page.close(); }
    }));

    for (const [weg, W] of Object.entries(WEGE)) {
      const texte = W.texte ?? (W.meldung ? DARUNTER : AM_KNOPF);
      for (const art of ['502', 'netz', 'haengt']) {
        fall(weg, `${art}, aber gespeichert: liegt einmal im Warenkorb, nichts wird erneut gesendet`, [{ art, gespeichert: true }], async (s) => {
          await s.klick();
          assert.equal(s.gesendet, 1);
          assert.equal(s.menge(), 1);
          if (W.eindeutig) {
            await s.erfolg();
            if (!W.wechselt) assert.equal(await s.ereignisse('cart:update'), 1);
          } else {
            await s.zeigt(texte.pruefen);
            assert.equal(await s.ereignisse('cart:error'), 1);
          }
        });
      }

      fall(weg, '502 und erst danach gespeichert: der zweite Klick sendet nicht', [{ art: '502' }], async (s) => {
        await s.klick();
        await s.zeigt(texte.erneut);
        s.nachholen();
        await s.klick();
        assert.equal(s.menge(), 1);
        assert.equal(s.gesendet, 1);
        if (!W.wechselt) assert.equal(await s.ereignisse('cart:error'), 1);
      });

      // Pruefung PR 3684: Der bewusste Zweitkauf galt als der alte Versuch, "hinzugefuegt" ohne zu senden.
      if (!W.einmalig) fall(weg, '502, spaeter gespeichert und geklaert: der bewusste Zweitkauf wird gesendet', [{ art: '502' }], async (s) => {
        await s.klick();
        s.nachholen();
        await s.klick();
        if (W.wechselt) await s.auf();
        await s.klick();
        if (W.fragtNach) { assert.match(await s.hinweis(), /liegt schon im Warenkorb/); assert.equal(s.gesendet, 1); await s.klick(); }
        assert.equal(s.gesendet, 2);
        assert.equal(s.menge(), 2);
        await s.erfolg();
      });

      // Zurueck-Geste aus dem Warenkorb oder Warenkorb-Fenster geoeffnet: Der Kunde weiss, was darin liegt.
      if (!W.einmalig) for (const [wie, ansehen] of [['Zurueck aus dem Warenkorb', () => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))],
        ['Warenkorb-Fenster geoeffnet', () => { const d = document.createElement('div'); d.innerHTML = '<cart-items-component></cart-items-component>'; document.body.append(d); d.dispatchEvent(new CustomEvent('dialog:open')); }]]) {
        fall(weg, `502, spaeter gespeichert, ${wie}: fragen statt bestaetigen, dann senden`, [{ art: '502' }], async (s) => {
          await s.klick();
          s.nachholen();
          await s.page.evaluate(ansehen);
          await s.klick();
          assert.equal(s.gesendet, 1);
          await s.zeigt(texte.pruefen);
          await s.klick();
          if (W.fragtNach) await s.klick();
          assert.equal(s.gesendet, 2);
          assert.equal(s.menge(), 2);
        });
      }

      if (W.einmalig) fall(weg, '502 und erst danach gespeichert: die Karte ist danach gesperrt', [{ art: '502' }], async (s) => {
        await s.klick();
        s.nachholen();
        await s.klick();
        await s.zeigt(/liegt inzwischen schon im Warenkorb/);
        assert.equal(await s.page.locator('[data-sample-color="Natur"] input').isDisabled(), true);
        assert.equal(s.gesendet, 1);
      });

      fall(weg, '502 und nicht gespeichert: der zweite Klick legt ein', [{ art: '502' }], async (s) => {
        await s.klick();
        await s.zeigt(texte.erneut);
        await s.klick();
        assert.equal(s.gesendet, 2);
        assert.equal(s.menge(), 1);
        await s.erfolg();
      });

      fall(weg, 'Warenkorb nicht lesbar: nichts senden, bis er es wieder ist', [{ art: '502', gespeichert: true }], async (s) => {
        s.korbZu = true;
        await s.klick();
        await s.klick();
        assert.equal(s.menge(), 1);
        assert.equal(s.gesendet, 1);
        await s.zeigt(texte.zu);
        s.korbZu = false;
        await s.klick();
        assert.equal(s.gesendet, 1);
        assert.equal(s.menge(), 1);
      });

      fall(weg, '422: Grund zeigen, der naechste Klick sendet wieder', [{ art: '422' }], async (s) => {
        await s.klick();
        await s.zeigt(texte.abgelehnt);
        await s.klick();
        assert.equal(s.gesendet, 2);
        assert.equal(s.menge(), 1);
      });

      if (W.einmalig) continue; // jedes Muster nur einmal, die Seite sperrt es selbst

      fall(weg, 'nach einem Erfolg geht dieselbe Bestellung bewusst noch einmal', [], async (s) => {
        await s.klick();
        if (W.wechselt) await s.auf();
        await s.klick();
        if (W.fragtNach) await s.klick(); // "liegt schon im Warenkorb", der naechste Klick bestellt
        assert.equal(s.gesendet, 2);
        assert.equal(s.menge(), 2);
      });

      fall(weg, 'nach geklaertem 502 geht dieselbe Bestellung bewusst noch einmal', [{ art: '502', gespeichert: true }], async (s) => {
        await s.klick();
        await s.klick();
        if (W.fragtNach) await s.klick();
        assert.equal(s.gesendet, 2);
        assert.equal(s.menge(), 2);
      });
    }

    fall('Unterlage', 'lag schon eine im Warenkorb, 502 und nicht gespeichert: keine Erfolgsmeldung', [{ art: '502' }], async (s) => {
      await s.klick();
      await s.zeigt(AM_KNOPF.pruefen);
      await s.klick();
      assert.equal(s.gesendet, 2);
      assert.equal(s.menge(), 2);
    }, [{ variant_id: 1, quantity: 1, properties: null }]);
    await Promise.all(faelle);
  });
}
