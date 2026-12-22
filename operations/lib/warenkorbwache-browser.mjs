/**
 * Browser-Teil der Warenkorb-Wache (Werkbank w-746): die vier Kaufwege am Handy (390 px), je bis in den
 * Warenkorb und nie weiter. Die Selektoren stammen aus qa/run-sales-readiness.mjs und den Theme-Bloecken
 * (tp-rollware-rechner, tp-teppich-wunschmass, paket-auswahl, tp-sample-checkout).
 *
 * Jeder Weg laeuft in einem eigenen Browser-Kontext (eigener Warenkorb) und leert ihn am Ende.
 * Die Besuche sind intern gekennzeichnet (?tp_intern=1 und localStorage tpIntern, Issue #3009), die
 * Einwilligung wird abgelehnt und die Messanfragen werden beantwortet statt gesendet (qa/tracking-sperre).
 *
 * Rueckgabe je Weg: `{ ergebnis, befunde, grund, art, sperre, messwerte }`:
 *   ergebnis 'ok' | 'kaputt' | 'nicht_pruefbar'
 *   art 'unpassend': dieses Testprodukt taugt nicht (ausverkauft, Rechner fehlt) - naechstes nehmen
 *   sperre true: Bot-Sperre oder 429/403 - keine weiteren Abrufe
 */

import { sperreTracking } from '../../qa/tracking-sperre.mjs';
import { antwortIstBotSperre } from './bot-sperre.mjs';
import { FESTE_MASSE, alsEuro, korbBefunde, parseEuroCent } from './warenkorbwache.mjs';

export const VIEWPORT_HANDY = Object.freeze({ width: 390, height: 844 });
const ZEIT_SEITE = 30_000;
let ZEIT_ELEMENT = 12_000;

/** Nur fuer Tests: so lange auf Bedienelemente warten (ms). */
export function setzeElementZeit(ms) { ZEIT_ELEMENT = ms; }

/** Bot-Sperre, 429/403 oder Netzfehler: sagt nichts ueber den Shop. */
export class NichtPruefbar extends Error {
  constructor(text, { sperre = false } = {}) { super(text); this.name = 'NichtPruefbar'; this.sperre = sperre; }
}
/** Dieses Testprodukt taugt nicht: `rechnerFehlt` (Block nicht auf der Seite) oder ausverkauft/nicht gefunden. */
export class Unpassend extends Error {
  constructor(text, { rechnerFehlt = false } = {}) { super(text); this.name = 'Unpassend'; this.rechnerFehlt = rechnerFehlt; }
}

const kurz = e => String(e?.message || e).split('\n')[0].slice(0, 200);

/** Cookie-Banner nie anzeigen, Einwilligung ablehnen, Vorschauleiste verstecken; Besuch als intern markieren. */
const SICHT_FREI = () => {
  try { window.localStorage.setItem('tpIntern', '1'); } catch { /* gesperrter Speicher */ }
  const stil = () => {
    if (!document.documentElement || document.getElementById('tp-wache-stil')) return;
    const css = document.createElement('style');
    css.id = 'tp-wache-stil';
    css.textContent = '#shopify-pc__banner, #PBarNextFrameWrapper, #PBarNextFrame { display: none !important; pointer-events: none !important; }';
    document.documentElement.appendChild(css);
  };
  const weg = () => {
    stil();
    document.querySelector('#shopify-pc__banner__btn-decline')?.click();
    document.querySelector('#shopify-pc__banner')?.remove();
  };
  const starten = () => {
    if (!document.documentElement) return false;
    stil();
    new MutationObserver(weg).observe(document.documentElement, { childList: true, subtree: true });
    return true;
  };
  if (!starten()) { const t = setInterval(() => { if (starten()) clearInterval(t); }, 10); }
  document.addEventListener('DOMContentLoaded', weg);
};

function mitIntern(url) {
  return `${url}${url.includes('?') ? '&' : '?'}tp_intern=1`;
}

async function oeffne(page, url) {
  let antwort;
  try {
    antwort = await page.goto(mitIntern(url), { waitUntil: 'domcontentloaded', timeout: ZEIT_SEITE });
  } catch (e) {
    throw new NichtPruefbar(`Seite nicht erreichbar: ${kurz(e)}`);
  }
  await pruefeAntwort(antwort, url);
  return antwort;
}

async function pruefeAntwort(antwort, url = '') {
  if (!antwort) return;
  const status = antwort.status();
  if (status === 429 || status === 403 || await antwortIstBotSperre(antwort)) {
    throw new NichtPruefbar(`Shopify antwortet mit Sperre (HTTP ${status}) bei ${url}`, { sperre: true });
  }
  if (status === 404) throw new Unpassend('Produkt nicht gefunden (404)');
  if (status >= 500) throw new Error(`Seite antwortet mit HTTP ${status}: ${url}`);
}

async function warteAuf(locator, text, { zustand = 'visible', zeit = ZEIT_ELEMENT } = {}) {
  try { await locator.first().waitFor({ state: zustand, timeout: zeit }); } catch { throw new Unpassend(`Rechner fehlt: ${text}`, { rechnerFehlt: true }); }
}

async function mittigKlicken(locator) {
  await locator.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' })).catch(() => {});
  await locator.click({ timeout: 15_000 });
}

/** /cart.js lesen, bis eine Zeile da ist (Shopify braucht einen Moment). */
async function leseKorb(context, basis, { versuche = 12, takt = 500 } = {}) {
  let cart = null;
  for (let i = 0; i < versuche; i++) {
    const r = await context.request.get(`${basis}/cart.js`, { headers: { accept: 'application/json' }, timeout: 10_000 });
    if (r.status() === 429 || r.status() === 403) throw new NichtPruefbar(`/cart.js antwortet mit HTTP ${r.status()}`, { sperre: true });
    cart = await r.json().catch(() => null);
    if (cart?.item_count > 0) return cart;
    await new Promise(res => setTimeout(res, takt));
  }
  return cart;
}

/** Zugabe-Antwort pruefen: 429/403 = nicht pruefbar, andere Fehler = kaputt. */
function pruefeZugabe(antwort) {
  if (!antwort) throw new Error('Keine Antwort von /cart/add');
  const s = antwort.status();
  if (s === 429 || s === 403) throw new NichtPruefbar(`/cart/add antwortet mit HTTP ${s}`, { sperre: true });
  if (s !== 200) throw new Error(`Zugabe zum Warenkorb scheitert mit HTTP ${s}`);
}

const erwarteZugabe = (page, zeit = 30_000) => {
  const p = page.waitForResponse(r => r.url().includes('/cart/add') && r.request().method() === 'POST', { timeout: zeit });
  p.catch(() => {});
  return p;
};

// --- Die vier Wege ---------------------------------------------------------------------

async function meterware({ page, context, basis, produkt }) {
  const { breiteCm, laengeCm } = FESTE_MASSE.meterware;
  await oeffne(page, `${basis}/products/${produkt.handle}`);
  const breite = page.locator(`main input[type="radio"][value^="${breiteCm}"]`);
  await warteAuf(breite, `Rollenbreite ${breiteCm} cm`);
  await breite.first().check({ timeout: ZEIT_ELEMENT });
  await page.waitForTimeout(1000);
  const laenge = page.locator('main input[name="laenge"]');
  await warteAuf(laenge, 'Feld Länge');
  await laenge.fill(String(laengeCm));
  await laenge.dispatchEvent('input');
  await laenge.dispatchEvent('change');
  const knopf = page.locator('main button[data-cta]');
  await warteAuf(knopf, 'Warenkorb-Knopf des Rollenrechners');
  // Erwartung aus dem aktuellen Variantenpreis der gewaehlten Breite, nicht aus festen Betraegen.
  const einzelCent = await page.evaluate(async (cm) => {
    const r = await fetch(`${location.pathname.replace(/\/$/, '')}.js`, { credentials: 'same-origin' });
    const p = await r.json();
    const v = p.variants.find(x => new RegExp(`^${cm}`).test(x.title)) || null;
    return v ? v.price : null;
  }, breiteCm);
  if (!Number.isInteger(einzelCent) || einzelCent <= 0) throw new Error(`Variantenpreis ${breiteCm} cm nicht lesbar`);
  const menge = Math.ceil((breiteCm * laengeCm) / 10_000 - 1e-9);
  const summeCent = einzelCent * menge;
  try {
    await page.waitForFunction(t => (document.querySelector('[data-total]')?.textContent || '').includes(t), alsEuro(summeCent), { timeout: 10_000 });
  } catch { /* die Anzeige wird unten gelesen und verglichen */ }
  const angezeigtCent = parseEuroCent(await page.locator('[data-total]').first().textContent({ timeout: 3000 }).catch(() => ''));
  const zugabe = erwarteZugabe(page);
  await mittigKlicken(knopf.first());
  pruefeZugabe(await zugabe.catch(() => null));
  const cart = await leseKorb(context, basis);
  const befunde = korbBefunde(cart, {
    menge, einzelCent, summeCent, angezeigtCent,
    eigenschaften: { Rollenbreite: `${breiteCm} cm`, 'Gewünschte Länge': `${laengeCm} cm` },
  });
  return { befunde, messwerte: { menge, angezeigtCent, summeCent, imKorbCent: cart?.items?.[0]?.final_line_price ?? null } };
}

async function massteppich({ page, context, basis, produkt }) {
  const { breiteCm, laengeCm } = FESTE_MASSE.massteppich;
  await oeffne(page, `${basis}/products/${produkt.handle}`);
  const block = page.locator('[data-shape="rechteck"]');
  await warteAuf(block, 'Maßrechner (rechteckig)');
  const breite = block.locator('[data-input="width"]').first();
  const laenge = block.locator('[data-input="length"]').first();
  await breite.fill(String(breiteCm));
  await laenge.fill(String(laengeCm));
  await laenge.dispatchEvent('change');
  const preis = block.locator('[data-price-display]').first();
  try {
    await page.waitForFunction(() => { const t = document.querySelector('[data-shape="rechteck"] [data-price-display]')?.textContent?.trim(); return t && t !== '–'; }, null, { timeout: 10_000 });
  } catch { throw new Error('Maßrechner zeigt nach der Eingabe keinen Preis'); }
  const angezeigtCent = parseEuroCent(await preis.textContent());
  const flaeche = (await block.locator('[data-area-display]').first().textContent().catch(() => '')).trim();
  const knopf = block.locator('[data-add-to-cart]').first();
  if (await knopf.isDisabled()) throw new Error('Warenkorb-Knopf bleibt trotz gültigem Maß gesperrt');
  const zugabe = erwarteZugabe(page);
  await mittigKlicken(knopf);
  pruefeZugabe(await zugabe.catch(() => null));
  const cart = await leseKorb(context, basis);
  const flaecheErwartet = (breiteCm * laengeCm) / 10_000;
  const befunde = korbBefunde(cart, {
    mengeMin: Math.round(flaecheErwartet * 100), angezeigtCent,
    eigenschaften: { Form: 'Rechteck', Breite: `${breiteCm} cm`, Länge: `${laengeCm} cm`, 'Fläche (berechnet)': `${alsEuro(Math.round(flaecheErwartet * 100))} m²` },
  });
  return { befunde, messwerte: { flaeche, angezeigtCent, imKorbCent: cart?.items?.[0]?.final_line_price ?? null, menge: cart?.items?.[0]?.quantity ?? null } };
}

async function paket({ page, context, basis, produkt }) {
  const { flaecheQm } = FESTE_MASSE.paket;
  await oeffne(page, `${basis}/products/${produkt.handle}`);
  const rechner = page.locator('main .tp-paket-auswahl');
  await warteAuf(rechner, 'Paket-Rechner');
  const eingabe = page.locator('main [data-sqm-input]').first();
  await eingabe.fill(String(flaecheQm));
  for (const ereignis of ['input', 'change', 'blur']) await eingabe.dispatchEvent(ereignis);
  // Paketflaeche und Paketpreis stehen als Vertrag am Rechner, der Verschnitt am Kontrollkaestchen.
  const vertrag = await page.evaluate(() => {
    const r = document.querySelector('.tp-paket-auswahl');
    const v = document.querySelector('[data-waste-checkbox]');
    return r ? { flaeche: parseFloat(r.dataset.sqmPerPackage), preisCent: parseInt(r.dataset.packagePriceCents, 10), verschnitt: v ? v.checked : false } : null;
  });
  if (!vertrag || !(vertrag.flaeche > 0) || !(vertrag.preisCent > 0)) throw new Error('Paket-Rechner ohne lesbare Paketfläche oder Paketpreis');
  const pakete = Math.max(1, Math.ceil((flaecheQm * (vertrag.verschnitt ? 1.05 : 1)) / vertrag.flaeche - 1e-9));
  const summeCent = pakete * vertrag.preisCent;
  try {
    await page.waitForFunction(t => (document.querySelector('[data-total-display]')?.textContent || '').includes(t), alsEuro(summeCent), { timeout: 10_000 });
  } catch { /* wird unten als abweichender Preis gemeldet */ }
  const angezeigtCent = parseEuroCent(await page.locator('[data-total-display]').first().textContent({ timeout: 3000 }).catch(() => ''));
  const angezeigtePakete = parseInt(await page.locator('[data-package-display]').first().textContent({ timeout: 3000 }).catch(() => '0'), 10);
  const knopf = page.getByRole('button', { name: 'In den Warenkorb', exact: true });
  await warteAuf(knopf, 'Warenkorb-Knopf');
  const zugabe = erwarteZugabe(page);
  await mittigKlicken(knopf.first());
  pruefeZugabe(await zugabe.catch(() => null));
  const cart = await leseKorb(context, basis);
  const befunde = korbBefunde(cart, { menge: pakete, einzelCent: vertrag.preisCent, summeCent, angezeigtCent });
  if (angezeigtePakete !== pakete) befunde.push(`Angezeigte Paketzahl ${Number.isFinite(angezeigtePakete) ? angezeigtePakete : 'unlesbar'}, erwartet ${pakete}`);
  return { befunde, messwerte: { pakete, angezeigtCent, summeCent, imKorbCent: cart?.items?.[0]?.final_line_price ?? null } };
}

async function muster({ page, context, basis, produkt }) {
  await oeffne(page, `${basis}/pages/muster?produkt=${encodeURIComponent(produkt.handle)}`);
  const wurzel = page.locator('[data-tp-sample-checkout]');
  await warteAuf(wurzel, 'Musterkonfigurator');
  try {
    await page.waitForFunction(() => document.querySelectorAll('[data-sample-color]').length > 0, null, { timeout: ZEIT_ELEMENT });
  } catch { throw new Unpassend('Musterkonfigurator zeigt keine Farben', { rechnerFehlt: false }); }
  const knopf = wurzel.locator('[data-sample-submit]');
  const gewaehlt = await wurzel.locator('[data-sample-color] input[type="checkbox"]:checked').count();
  if (!gewaehlt) {
    const frei = wurzel.locator('[data-sample-color] input[type="checkbox"]:not([disabled])').first();
    if (!await frei.count()) throw new Unpassend('Kein Muster wählbar (ausverkauft oder gesperrt)');
    await frei.check({ timeout: ZEIT_ELEMENT });
  }
  try { await page.waitForFunction(() => !document.querySelector('[data-sample-submit]')?.disabled, null, { timeout: ZEIT_ELEMENT }); }
  catch { throw new Error('Muster-Knopf bleibt trotz gewählter Farbe gesperrt'); }
  const zugabe = erwarteZugabe(page);
  await mittigKlicken(knopf);
  pruefeZugabe(await zugabe.catch(() => null));
  const cart = await leseKorb(context, basis);
  // Muster sind kostenlos: angezeigt wird "kostenlos", im Korb muss 0 stehen.
  const befunde = korbBefunde(cart, {
    anzahlZeilen: 1, menge: 1, angezeigtCent: 0,
    eigenschaften: { _Quellprodukt: produkt.handle },
  });
  return { befunde, messwerte: { imKorbCent: cart?.items?.[0]?.final_line_price ?? null } };
}

const FAHRER = { meterware, massteppich, paket, muster };

// --- Fahrer fuer die Orchestrierung --------------------------------------------------------

/** Leert den Warenkorb des Kontexts; Rueckgabe: true, wenn er danach leer ist. */
export async function leereKorb(context, basis) {
  try {
    await context.request.post(`${basis}/cart/clear.js`, { timeout: 10_000, headers: { accept: 'application/json' } });
    const cart = await (await context.request.get(`${basis}/cart.js`, { headers: { accept: 'application/json' }, timeout: 10_000 })).json();
    return cart.item_count === 0;
  } catch { return false; }
}

/**
 * `fahre(weg, produkt)` fuer pruefeWarenkorb(): ein Browser-Kontext je Aufruf, am Ende Warenkorb leeren.
 * @param {{browser: import('playwright-core').Browser, basis: string, viewport?: object}} opt
 */
export function erzeugeFahrer({ browser, basis, viewport = VIEWPORT_HANDY }) {
  const wurzel = String(basis).replace(/\/$/, '');
  return async function fahre(weg, produkt) {
    const fn = FAHRER[weg.id];
    if (!fn) return { ergebnis: 'nicht_pruefbar', grund: `Unbekannter Weg ${weg.id}` };
    let context;
    try {
      context = await browser.newContext({ viewport, locale: 'de-DE', isMobile: true, hasTouch: true });
      await sperreTracking(context);
      const page = await context.newPage();
      await page.addInitScript(SICHT_FREI);
      page.setDefaultTimeout(15_000);
      const messwerte = await fn({ page, context, basis: wurzel, produkt });
      const geleert = await leereKorb(context, wurzel);
      return {
        ergebnis: messwerte.befunde.length ? 'kaputt' : 'ok',
        befunde: messwerte.befunde,
        messwerte: { ...messwerte.messwerte, korbGeleert: geleert },
      };
    } catch (e) {
      if (context) await leereKorb(context, wurzel).catch(() => {});
      if (e instanceof NichtPruefbar) return { ergebnis: 'nicht_pruefbar', grund: e.message, sperre: e.sperre };
      if (e instanceof Unpassend) return { ergebnis: 'nicht_pruefbar', art: 'unpassend', grund: e.message };
      return { ergebnis: 'kaputt', befunde: [kurz(e)] };
    } finally {
      await context?.close().catch(() => {});
    }
  };
}
