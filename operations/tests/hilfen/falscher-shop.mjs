/**
 * Gefaelschter Shop fuer die Tests der Warenkorb-Wache (lokaler Server, keine Netzzugriffe).
 *
 * Teppich nach Mass und Meterware sind NICHT von Hand nachgebaut, sondern aus den echten Bloecken
 * abgeleitet: Das Markup stammt aus einer aufgezeichneten Live-Seite (fixtures/*.html, bereinigt:
 * keine Namen, Bilder, Telefonnummern), das Verhalten aus dem echten Skript des Themes
 * (assets/tp-einfass-konfigurator.js, assets/tp-rollware-rechner.js und ihren Helfern). Der Server
 * liefert nur, was Shopify liefert: /cart/add.js, /cart.js, /products/<handle>.js, den Festpreis-Dienst.
 *
 * Paketware und Muster haben keine aufgezeichnete Seite (der Block rechnet im Liquid-Quelltext und
 * laesst sich ohne Shopify nicht ausgeben); ihr Aufbau ist von Hand nachgestellt. Dafuer prueft
 * `warenkorbwache-selektoren.test.mjs`, dass jeder Selektor der Wache im echten Block-Quelltext steht.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HIER, '..', '..', '..');
const FIXTURES = path.join(HIER, '..', 'fixtures');
const ASSETS = path.join(REPO, 'assets');

const lies = name => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

/** Zeile, die der Festpreis-Dienst fuer 200 x 300 cm liefert (Artikelnummer frei gewaehlt). */
export const FESTPREIS_VARIANTE = 777000111;

function jsonAus(html, muster) {
  const m = html.match(muster);
  return m ? JSON.parse(m[2]) : null;
}

/** Markup der Teppich-nach-Mass-Seite: aufgezeichneter Block plus die echten Skripte des Themes. */
export function einfassSeite(basis, { ausverkauft = false, kaufweg = '' } = {}) {
  let html = lies('warenkorbwache-einfass.html').replace('https://festpreis.test/festpreis', `${basis}/festpreis`);
  if (ausverkauft) html = html.replaceAll('"available": true', '"available": false');
  const skripte = ['tp-masstepich-rechnung.js', 'tp-zuschnitt-abgleich.js', 'tp-warenkorb-abschnitte.js', 'tp-einfass-konfigurator.js']
    .map(n => `<script src="/assets/${n}" defer></script>`).join('\n');
  const daten = jsonAus(html, /(<script type="application\/json" data-tp-ek-daten>)([\s\S]*?)<\/script>/);
  if (!kaufweg) return { html: `${html}\n${skripte}`, daten };
  // Kaufweg mit Schritten (Shop vor PR #3346), auf das Noetige nachgebaut: Massfelder zu, bis "Maße eingeben" angetippt ist.
  if (kaufweg === 'schritte') return { html: `${html}\n${skripte}
    <script>{
      const ek = document.querySelector('[data-tp-ek]'), feld = ek.querySelector('[data-breite]').closest('.tp-ek__schritt') || ek.querySelector('[data-breite]').parentElement;
      const zeile = Object.assign(document.createElement('button'), { type: 'button', className: 'tp-wahl__zeile', textContent: 'Maße eingeben' });
      zeile.dataset.ziel = 'mass'; ek.dataset.phase = 'farbe'; feld.style.display = 'none'; ek.prepend(zeile);
      zeile.addEventListener('click', () => { ek.dataset.phase = 'mass'; feld.style.display = ''; });
    }</script>`, daten };
  // Heutiger Kaufweg: das echte tp-mass-auswahl.js. Der Farbwaehler davor ist auf das Noetige gekuerzt
  // (blocks/color-swatch-picker.liquid).
  const farben = daten.varianten.filter(Boolean).map((v, i) => `<label data-farb-item><input type="radio" name="farbe" value="${v.optionen[0]}"${i ? '' : ' checked'}>${v.optionen[0]}</label>`).join('');
  return {
    html: `<link rel="stylesheet" href="/assets/tp-mass-auswahl.css"><div data-tp-farbwahl data-product-id="1">${farben}</div>\n${html}\n${skripte}
      <script data-tp-auswahl-id="1" src="/assets/tp-mass-auswahl.js" defer></script>`,
    daten,
  };
}

/** Markup der Rollenware-Seite (Meterware): aufgezeichneter Block plus die echten Skripte des Themes. */
export function rollwareSeite({ aktion = 0 } = {}) {
  let html = lies('warenkorbwache-rollware.html');
  if (aktion) html = html.replace('"aktion_prozent": 0', `"aktion_prozent": ${aktion}`);
  const id = html.match(/id="tp-rwc-([a-z0-9]+)"/)[1];
  const pid = Number(html.match(/data-product-id="(\d+)"/)[1]);
  const daten = jsonAus(html, /(<script type="application\/json" data-rwc-data-[^>]*>)([\s\S]*?)<\/script>/);
  // Dieselbe Start-Zeile wie am Ende von blocks/tp-rollware-rechner.liquid.
  const start = `(function (cfg) {
    function go() { window.tpRwcInit(cfg); }
    if (window.tpRwcInit && window.TPRollwareArt) { go(); }
    else { document.addEventListener('DOMContentLoaded', go); }
  })({ id: '${id}', pid: ${pid}, maxLaengeCm: 5000, minLaengeCm: 0, bestandGefuehrt: false });`;
  const skripte = ['tp-warenkorb-abschnitte.js', 'tp-zuschnitt-abgleich.js', 'tp-rollware-art.js', 'tp-rollware-rechner.js']
    .map(n => `<script src="/assets/${n}" defer></script>`).join('\n');
  return { html: `${html}\n${skripte}\n<script>${start}</script>`, daten };
}

/**
 * Startet den Shop. `zustand` laesst sich je Test aendern:
 *   modus     'ok' | 'falsche-menge' | 'anderer-preis' | 'ohne-rechner' | 'sperre' | 'sperre-200'
 *   aktion    Prozent einer laufenden Rabattaktion (0 = keine); wirkt auf Meterware und Paketware
 *   ausverkauft  true: nach dem letzten Export ausverkauft (Rollenrechner sperrt den Knopf nicht, der
 *             Konfigurator meldet "nicht lieferbar")
 *   kaufweg   '' (nur Konfigurator) | 'offen' (mit echtem tp-mass-auswahl.js) | 'schritte' (Shop vor PR #3346)
 *   festpreisMs  so lange braucht der Festpreis-Dienst (ms)
 *   korbAbrufeBeimFestpreis  /cart.js-Abrufe, die ankamen, waehrend eine Festpreis-Anfrage noch offen war
 *   spaeteSperre  '' | 'produkt-js-429' | 'produkt-js-200' | 'add-200' | 'add-429': die Seite kommt noch durch, erst die
 *             Folgeanfrage trifft auf die Bot-Pruefung
 *   festpreis 'ok' (Dienst antwortet, Festpreis-Zeile) | 'aus' (Dienst nicht erreichbar) | 'abgelehnt' (Shopify lehnt die Zeile ab)
 */
export function startShop() {
  const zustand = { modus: 'ok', aktion: 0, ausverkauft: false, kaufweg: '', spaeteSperre: '', korbAbrufe: 0, korbAbrufeBeimFestpreis: 0, festpreisOffen: 0, festpreisMs: 0, festpreis: 'ok', korb: [], adds: 0, seiten: [], intern: [], attribute: {}, preise: {}, anfragenFestpreis: [] };
  const korbAntwort = () => ({
    items: zustand.korb, item_count: zustand.korb.reduce((s, z) => s + z.quantity, 0),
    total_price: zustand.korb.reduce((s, z) => s + z.final_line_price, 0), attributes: zustand.attribute,
  });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const basis = `http://${req.headers.host}`;
    const html = (body, status = 200) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><meta charset="utf-8"><title>Shop</title><main>${body}</main>`); };
    const json = (obj, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    // Das Seitensymbol holt der Browser von selbst nach, je nach Tempo vor oder nach dem Ende des Wegs: kein Seitenabruf.
    if (url.pathname === '/favicon.ico') { res.writeHead(404); return res.end(); }
    if (!url.pathname.startsWith('/cart') && !url.pathname.startsWith('/assets/') && url.pathname !== '/festpreis') zustand.seiten.push(url.pathname);
    if (url.searchParams.get('tp_intern')) zustand.intern.push(url.pathname);
    if (zustand.modus === 'sperre' && !url.pathname.startsWith('/cart')) {
      res.writeHead(403, { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }); return res.end('<title>Just a moment...</title>');
    }
    if (zustand.modus === 'sperre-200' && !url.pathname.startsWith('/cart') && !url.pathname.startsWith('/assets/')) {
      // Wie am 07.12.: die Bot-Pruefung kommt auch mit Status 200.
      res.writeHead(200, { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }); return res.end('<title>Just a moment...</title>');
    }
    const teil = m => zustand.spaeteSperre.startsWith(m);
    if ((teil('produkt-js') && /^\/products\/.*\.js$/.test(url.pathname)) || (teil('add') && url.pathname === '/cart/add.js')) {
      if (zustand.spaeteSperre.endsWith('429')) { res.writeHead(429, { 'content-type': 'text/plain' }); return res.end('Too many requests'); }
      res.writeHead(200, { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }); return res.end('<title>Just a moment...</title>');
    }
    if (url.pathname.startsWith('/assets/')) {
      const datei = path.join(ASSETS, path.basename(url.pathname));
      if (!fs.existsSync(datei)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': `${datei.endsWith('.css') ? 'text/css' : 'text/javascript'}; charset=utf-8` }); return res.end(fs.readFileSync(datei));
    }
    if (url.searchParams.get('sections')) return json({});
    if (url.pathname === '/cart.js') { zustand.korbAbrufe++; if (zustand.festpreisOffen > 0) zustand.korbAbrufeBeimFestpreis++; return json(korbAntwort()); }
    if (url.pathname === '/cart/clear.js') { zustand.korb = []; zustand.attribute = {}; return json(korbAntwort()); }
    if (url.pathname === '/cart/update.js') {
      let roh = '';
      req.on('data', c => { roh += c; });
      return req.on('end', () => { Object.assign(zustand.attribute, JSON.parse(roh || '{}').attributes || {}); json(korbAntwort()); });
    }
    if (url.pathname === '/festpreis') {
      let roh = '';
      req.on('data', c => { roh += c; });
      return req.on('end', async () => {
        // Solange der Dienst rechnet, zaehlt der Shop mit, wer waehrenddessen den Warenkorb abruft.
        zustand.festpreisOffen++;
        try { if (zustand.festpreisMs) await new Promise(r => setTimeout(r, zustand.festpreisMs)); } finally { zustand.festpreisOffen--; }
        const a = JSON.parse(roh || '{}');
        zustand.anfragenFestpreis.push(a);
        if (zustand.festpreis === 'aus') return json({ ok: false }, 503);
        const preisCent = Math.max(17900, Math.round((a.w * a.l) / 100) * 49);
        zustand.preise[FESTPREIS_VARIANTE] = preisCent;
        return json({ ok: true, variante: FESTPREIS_VARIANTE, preisCent, zuschnittCm: null, properties: { _Festpreis: '1' } });
      });
    }
    if (url.pathname === '/cart/add.js') {
      let roh = '';
      req.on('data', c => { roh += c; });
      return req.on('end', () => {
        zustand.adds++;
        const d = JSON.parse(roh);
        const items = d.items || [d];
        if (zustand.festpreis === 'abgelehnt' && items.some(i => i.id === FESTPREIS_VARIANTE)) {
          return json({ status: 422, message: 'Kann Variante nicht finden', description: 'Kann Variante nicht finden' }, 422);
        }
        for (const i of items) {
          const preis0 = zustand.preise[i.id] ?? i.preis ?? 0;
          let quantity = i.quantity;
          let preis = preis0 + (zustand.modus === 'anderer-preis' ? 100 : 0);
          if (zustand.modus === 'falsche-menge') quantity += 1;
          // Automatischer Rabatt: Shopify laesst `price` stehen, `final_price` ist der Preis nach Abzug (je Einheit abgerundet).
          const abzug = zustand.aktion > 0 ? Math.floor(preis * zustand.aktion / 100) : 0;
          zustand.korb.push({ id: i.id, quantity, price: preis, final_price: preis - abzug, final_line_price: (preis - abzug) * quantity, properties: i.properties || {} });
        }
        json({});
      });
    }
    const m = url.pathname.match(/^\/products\/([a-z-]+)(\.js)?$/);
    if (m && m[2]) {
      const { daten } = rollwareSeite();
      const varianten = (daten?.variants || []).map(v => ({ id: v.id, title: v.options.join(' / '), options: v.options, price: v.price, available: v.available !== false && !zustand.ausverkauft }));
      return json({ variants: varianten });
    }
    if (m && m[1] === 'weg') return html('nichts');
    if (m && m[1] === 'ausverkauft') { res.writeHead(404); return res.end('nicht da'); }
    if (m && m[1].startsWith('rolle')) {
      if (zustand.modus === 'ohne-rechner') return html('<p>kein Rechner</p>');
      const { html: seite, daten } = rollwareSeite({ aktion: zustand.aktion });
      for (const v of daten.variants) zustand.preise[v.id] = v.price;
      return html(seite);
    }
    if (m && m[1].endsWith('teppich-nach-mass')) {
      if (zustand.modus === 'ohne-rechner') return html('<p>kein Rechner</p>');
      const { html: seite, daten } = einfassSeite(basis, { ausverkauft: zustand.ausverkauft, kaufweg: zustand.kaufweg });
      for (const v of daten.varianten) zustand.preise[v.id] = v.price;
      return html(seite);
    }
    if (m && m[1].startsWith('klick')) {
      const aktion = zustand.aktion;
      const roh = 9000;
      const preis = roh - (aktion > 0 ? Math.floor(roh * aktion / 100) : 0);
      zustand.preise[3] = roh;
      return html(`<div class="tp-paket-auswahl" data-sqm-per-package="2.5" data-package-price-cents="${preis}" data-aktion-prozent="${aktion}">
        <input data-sqm-input><label><input type="checkbox" data-waste-checkbox> Verschnitt</label>
        <span data-package-display>–</span> <span data-package-word></span><span data-total-display>–</span></div>
        <button>In den Warenkorb</button>
        <script>
          const i=document.querySelector('[data-sqm-input]');
          const n=()=>Math.max(1,Math.ceil(Number(i.value.replace(',','.'))/2.5-1e-9));
          const z=()=>{document.querySelector('[data-package-display]').textContent=n();document.querySelector('[data-total-display]').textContent=(n()*${preis}/100).toFixed(2).replace('.',',')+' €'};
          i.addEventListener('input',z);i.addEventListener('change',z);
          document.querySelector('button').addEventListener('click',()=>fetch('/cart/add.js',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:3,quantity:n()})}));
        </script>`);
    }
    if (url.pathname === '/pages/muster') {
      const handle = url.searchParams.get('produkt');
      if (handle === 'boden-leer') return html('<div data-tp-sample-checkout><div data-sample-color="x"><input type="checkbox" disabled></div><button data-sample-submit disabled>Muster</button></div>');
      return html(`<div data-tp-sample-checkout><div data-sample-color="Sand"><input type="checkbox"></div>
        <button data-sample-submit disabled>Muster in den Warenkorb</button></div>
        <script>
          const c=document.querySelector('[data-sample-color] input'),k=document.querySelector('[data-sample-submit]');
          c.addEventListener('change',()=>{k.disabled=!c.checked});
          k.addEventListener('click',async()=>{await fetch('/cart/add.js',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({items:[{id:4,quantity:1,preis:0,properties:{_Quellprodukt:'${handle}'}}]})});location.href='/cart'});
        </script>`);
    }
    if (url.pathname === '/cart') return html('Warenkorb');
    res.writeHead(404); res.end('?');
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, zustand, basis: `http://127.0.0.1:${server.address().port}` })));
}
