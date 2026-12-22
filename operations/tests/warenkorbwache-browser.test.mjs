/**
 * Browser-Teil der Warenkorb-Wache gegen einen gefaelschten Shop (lokaler Server, keine Netzzugriffe).
 * Laeuft nur, wenn ein Chromium/Chrome gefunden wird (qa/browser-resolver.mjs); sonst uebersprungen.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../../qa/browser-resolver.mjs';
import { erzeugeFahrer, setzeElementZeit } from '../lib/warenkorbwache-browser.mjs';
import { WEGE, pruefeWarenkorb } from '../lib/warenkorbwache.mjs';

const browserPfad = resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath;
setzeElementZeit(2500);
const optionen = { skip: browserPfad ? false : 'kein Browser gefunden' };

/** Gefaelschter Shop. `modus` laesst sich je Test aendern. */
function startShop() {
  const zustand = { modus: 'ok', korb: [], adds: 0, seiten: [], intern: [] };
  const korbAntwort = () => ({ items: zustand.korb, item_count: zustand.korb.reduce((s, z) => s + z.quantity, 0) });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const html = (body) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><title>Shop</title><main>${body}</main>`); };
    const json = (obj, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (!url.pathname.startsWith('/cart')) zustand.seiten.push(url.pathname);
    if (url.searchParams.get('tp_intern')) zustand.intern.push(url.pathname);
    if (zustand.modus === 'sperre' && !url.pathname.startsWith('/cart')) {
      res.writeHead(403, { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }); return res.end('<title>Just a moment...</title>');
    }
    if (url.pathname === '/cart.js') return json(korbAntwort());
    if (url.pathname === '/cart/clear.js') { zustand.korb = []; return json({}); }
    if (url.pathname === '/cart/add.js') {
      let roh = '';
      req.on('data', c => { roh += c; });
      return req.on('end', () => {
        zustand.adds++;
        const d = JSON.parse(roh);
        const items = d.items || [d];
        for (const i of items) {
          let preis = i.preis ?? zustand.preis ?? 0;
          let quantity = i.quantity;
          if (zustand.modus === 'falsche-menge') quantity += 1;
          if (zustand.modus === 'anderer-preis') preis += 100;
          zustand.korb.push({ quantity, price: preis, final_line_price: preis * quantity, properties: i.properties || {} });
        }
        json({});
      });
    }
    const m = url.pathname.match(/^\/products\/([a-z-]+)(\.js)?$/);
    if (m && m[2]) return json({ variants: [{ title: '400 cm', price: 2290 }] });
    if (m && m[1] === 'weg') return html('nichts');
    if (m && m[1] === 'ausverkauft') { res.writeHead(404); return res.end('nicht da'); }
    if (m && m[1].startsWith('rolle')) {
      if (zustand.modus === 'ohne-rechner') return html('<p>kein Rechner</p>');
      return html(`<div data-width-seg><label><input type="radio" name="b" value="400 cm"> 400</label></div>
        <input name="laenge"><span data-total>–</span><button data-cta>In den Warenkorb</button>
        <script>
          const l=document.querySelector('[name=laenge]'),t=document.querySelector('[data-total]');
          const qty=()=>Math.ceil(4*(Number(l.value)||0)/100);
          l.addEventListener('input',()=>{t.textContent=(qty()*22.9).toFixed(2).replace('.',',')+' €'});
          document.querySelector('[data-cta]').addEventListener('click',()=>fetch('/cart/add.js',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:1,quantity:qty(),preis:2290,properties:{Rollenbreite:'400 cm','Gewünschte Länge':l.value+' cm'}})}));
        </script>`);
    }
    if (m && m[1].endsWith('teppich-nach-mass')) {
      return html(`<div data-shape="rechteck"><input type="number" data-input="width"><input type="number" data-input="length">
        <span data-area-display>–</span><span data-price-display>–</span><button data-add-to-cart disabled>Bitte Maße eingeben</button></div>
        <script>
          const b=document.querySelector('[data-input=width]'),l=document.querySelector('[data-input=length]'),p=document.querySelector('[data-price-display]'),k=document.querySelector('[data-add-to-cart]');
          const f=()=>{const a=(b.value*l.value)/10000; if(a>0){document.querySelector('[data-area-display]').textContent=a.toFixed(2).replace('.',',')+' m²';p.textContent=(Math.ceil(a*100)*0.9).toFixed(2).replace('.',',')+' €';k.disabled=false}};
          b.addEventListener('input',f);l.addEventListener('input',f);
          k.addEventListener('click',async()=>{await fetch('/cart/add.js',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:2,quantity:Math.ceil(b.value*l.value/100),preis:90,properties:{Form:'Rechteck',Breite:b.value+' cm','Länge':l.value+' cm','Fläche (berechnet)':(b.value*l.value/10000).toFixed(2).replace('.',',')+' m²'}})});location.href='/cart'});
        </script>`);
    }
    if (m && m[1].startsWith('klick')) {
      return html(`<div class="tp-paket-auswahl" data-sqm-per-package="2.5" data-package-price-cents="9000">
        <input data-sqm-input><label><input type="checkbox" data-waste-checkbox> Verschnitt</label>
        <span data-package-display>–</span> <span data-package-word></span><span data-total-display>–</span></div>
        <button>In den Warenkorb</button>
        <script>
          const i=document.querySelector('[data-sqm-input]');
          const n=()=>Math.max(1,Math.ceil(Number(i.value.replace(',','.'))/2.5-1e-9));
          const z=()=>{document.querySelector('[data-package-display]').textContent=n();document.querySelector('[data-total-display]').textContent=(n()*90).toFixed(2).replace('.',',')+' €'};
          i.addEventListener('input',z);i.addEventListener('change',z);
          document.querySelector('button').addEventListener('click',()=>fetch('/cart/add.js',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:3,quantity:n(),preis:9000})}));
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

async function mitShop(testFn) {
  const shop = await startShop();
  const browser = await chromium.launch({ headless: true, executablePath: browserPfad });
  try { await testFn({ shop, fahre: erzeugeFahrer({ browser, basis: shop.basis }) }); }
  finally { await browser.close(); await new Promise(r => shop.server.close(r)); }
}
const weg = id => WEGE.find(w => w.id === id);

test('vier Wege gegen den gefaelschten Shop sind in Ordnung, Korb wird geleert, Besuche sind intern', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    for (const [id, handle] of [['meterware', 'rolle-a'], ['massteppich', 'foo-teppich-nach-mass'], ['paket', 'klick-a'], ['muster', 'boden-a']]) {
      const r = await fahre(weg(id), { handle });
      assert.equal(r.ergebnis, 'ok', `${id}: ${JSON.stringify(r)}`);
      assert.equal(r.messwerte.korbGeleert, true, id);
    }
    assert.ok(shop.zustand.intern.length >= 4, 'tp_intern=1 an der ersten Seite jedes Wegs');
    assert.equal(shop.zustand.korb.length, 0);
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

test('kompletter Lauf: Sperre bei Weg 1 = alle nicht pruefbar, keine weiteren Seitenabrufe', optionen, async () => {
  await mitShop(async ({ shop, fahre }) => {
    shop.zustand.modus = 'sperre';
    const lexikon = { produkte: [{ handle: 'rolle-a', status: 'ACTIVE', produktgruppe: 'Vinyl von der Rolle', varianten: [{ verfuegbar: true, rollenbreiteM: 4 }] }] };
    const r = await pruefeWarenkorb({ fahre, lexikon, abstandMs: 0, schlaf: async () => {} });
    assert.deepEqual(r.wege.map(w => w.ergebnis), ['nicht_pruefbar', 'nicht_pruefbar', 'nicht_pruefbar', 'nicht_pruefbar']);
    assert.equal(shop.zustand.seiten.length, 1);
  });
});
