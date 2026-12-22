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
import { istBotSperre } from './bot-sperre.mjs';
import { FESTE_MASSE, alsEuro, korbBefunde, massKorbBefunde, parseEuroCent } from './warenkorbwache.mjs';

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

/**
 * Selektoren der Wache je Block. Der Test `warenkorbwache-selektoren.test.mjs` prueft, dass jede dieser Angaben im
 * Quelltext des echten Blocks steht: Aendert jemand den Block, schlaegt der Test an, nicht erst die Wache.
 */
export const SELEKTOREN = Object.freeze({
  massteppich: { quellen: ['blocks/tp-einfass-konfigurator.liquid', 'assets/tp-einfass-konfigurator.js'], attribute: ['data-tp-ek', 'data-breite', 'data-laenge', 'data-summe', 'data-cta', 'data-fehler', 'data-service-hinweis'] },
  meterware: { quellen: ['blocks/tp-rollware-rechner.liquid', 'assets/tp-rollware-rechner.js'], attribute: ['data-width-seg', 'data-length-input', 'data-total', 'data-cta', 'data-rwc-data-'], texte: ['name="laenge"', 'aktion_prozent'] },
  paket: { quellen: ['blocks/paket-auswahl.liquid'], attribute: ['data-sqm-input', 'data-waste-checkbox', 'data-total-display', 'data-package-display', 'data-sqm-per-package', 'data-package-price-cents'], texte: ['tp-paket-auswahl'] },
  muster: { quellen: ['sections/tp-sample-checkout.liquid', 'assets/tp-sample-checkout.js'], attribute: ['data-tp-sample-checkout', 'data-sample-color', 'data-sample-submit'] },
});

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

/** Kopf `cf-mitigated: challenge` oder Titel der Pruefseite (nur bei HTML, nur der Anfang). */
async function antwortIstSperre(antwort) {
  let kopf = {};
  try { kopf = typeof antwort.headers === 'function' ? antwort.headers() : antwort.headers; } catch { kopf = {}; }
  if (istBotSperre({ headers: kopf })) return true;
  if (!/html/i.test(String(kopf?.['content-type'] ?? 'html'))) return false;
  try { return istBotSperre({ text: (await antwort.text()).slice(0, 8000) }); } catch { return false; }
}

/** 429/403 oder Bot-Pruefung; die kommt auch mit Status 200 und auch erst bei einer Folgeanfrage. */
async function gesperrt(antwort) {
  const status = antwort.status();
  return status === 429 || status === 403 || antwortIstSperre(antwort);
}

async function pruefeAntwort(antwort, url = '') {
  if (!antwort) return;
  const status = antwort.status();
  // Bei Playwright ist headers() eine Funktion, daher selbst auslesen.
  if (await gesperrt(antwort)) {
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

/**
 * Abruf aus der Seite heraus, wie der Shop selbst (gleiche Kennung und Cookies wie der Kunde). Abrufe am
 * Browser vorbei beantwortete Shopify am 22.12.2026 mit 429.
 */
async function seitenAbruf(page, pfad, methode = 'GET') {
  const antwort = await page.evaluate(async ([ziel, method]) => {
    const r = await fetch(ziel, { method, credentials: 'same-origin', headers: { accept: 'application/json' } });
    return { status: r.status, kopf: { 'cf-mitigated': r.headers.get('cf-mitigated') || '' }, text: await r.text() };
  }, [pfad, methode]);
  let daten = null;
  try { daten = JSON.parse(antwort.text); } catch { daten = null; }
  if (antwort.status === 429 || antwort.status === 403 || istBotSperre({ headers: antwort.kopf, text: daten ? '' : antwort.text.slice(0, 8000) })) {
    throw new NichtPruefbar(`${pfad} antwortet mit Sperre (HTTP ${antwort.status})`, { sperre: true });
  }
  return daten;
}

/**
 * /cart.js lesen, bis eine Zeile da ist. Erst nach der Antwort von /cart/add aufrufen und mit ruhigem Takt:
 * zwei Abrufe je Sekunde ab dem Klick loesten selbst eine 429 aus.
 */
async function leseKorb(page, { versuche = 6, takt = 1500 } = {}) {
  let cart = null;
  for (let i = 0; i < versuche; i++) {
    if (i) await new Promise(res => setTimeout(res, takt));
    try {
      cart = await seitenAbruf(page, '/cart.js');
    } catch (e) {
      // Nach der Zugabe wechselt die Musterseite zum Warenkorb: Abruf in der neuen Seite wiederholen.
      if (e instanceof NichtPruefbar || i === versuche - 1) throw e;
      await page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {});
      continue;
    }
    if (cart?.item_count > 0) return cart;
  }
  return cart;
}

/** Zugabe-Antwort pruefen: Sperre = nicht pruefbar, andere Fehler = kaputt. */
async function pruefeZugabe(antwort) {
  if (!antwort) throw new Error('Keine Antwort von /cart/add');
  const s = antwort.status();
  if (await gesperrt(antwort)) throw new NichtPruefbar(`/cart/add antwortet mit Sperre (HTTP ${s})`, { sperre: true });
  if (s !== 200) throw new Error(`Zugabe zum Warenkorb scheitert mit HTTP ${s}`);
}

const erwarteZugabe = (page, zeit = 30_000) => {
  const p = page.waitForResponse(r => r.url().includes('/cart/add') && r.request().method() === 'POST', { timeout: zeit });
  p.catch(() => {});
  return p;
};

// --- Die vier Wege ---------------------------------------------------------------------

async function meterware({ page, basis, produkt }) {
  const { breiteCm, laengeCm } = FESTE_MASSE.meterware;
  await oeffne(page, `${basis}/products/${produkt.handle}`);
  const breite = page.locator(`main input[type="radio"][value^="${breiteCm}"]`);
  await warteAuf(breite, `Rollenbreite ${breiteCm} cm`);
  // Preis und Bestand der gewaehlten Breite aus dem Produkt (Shopify liefert die Optionen je Variante).
  const daten = await seitenAbruf(page, `/products/${produkt.handle}.js`);
  const v = (daten?.variants || []).find(x => (x.options || [x.title]).some(o => new RegExp(`^${breiteCm}\\b`).test(String(o))));
  const variante = v ? { preis: v.price, verfuegbar: v.available !== false } : null;
  if (!variante || !Number.isInteger(variante.preis) || variante.preis <= 0) throw new Error(`Variantenpreis ${breiteCm} cm nicht lesbar`);
  // Nach dem letzten Export ausverkauft: der Rechner sperrt den Knopf dann nicht, der Klick sendet nichts.
  if (!variante.verfuegbar) throw new Unpassend(`Rollenbreite ${breiteCm} cm ausverkauft`);
  await breite.first().check({ timeout: ZEIT_ELEMENT });
  await page.waitForTimeout(1000);
  const laenge = page.locator('main input[name="laenge"]');
  await warteAuf(laenge, 'Feld Länge');
  await laenge.fill(String(laengeCm));
  await laenge.dispatchEvent('input');
  await laenge.dispatchEvent('change');
  const knopf = page.locator('main button[data-cta]');
  await warteAuf(knopf, 'Warenkorb-Knopf des Rollenrechners');
  const einzelCent = variante.preis;
  const menge = Math.ceil((breiteCm * laengeCm) / 10_000 - 1e-9);
  const summeCent = einzelCent * menge;
  try {
    await page.waitForFunction(() => (document.querySelector('[data-total]')?.textContent || '').trim() !== '–', null, { timeout: 10_000 });
  } catch { /* die Anzeige wird unten gelesen und verglichen */ }
  const angezeigtCent = parseEuroCent(await page.locator('[data-total]').first().textContent({ timeout: 3000 }).catch(() => ''));
  // Laeuft eine Rabattaktion (aktion_prozent in den Daten des Rechners), zeigt er den Preis nach Abzug;
  // der Variantenpreis ist dann nicht der Massstab, nur Anzeige gegen Korb.
  const aktion = await page.evaluate(() => {
    const el = [...document.querySelectorAll('script[type="application/json"]')].find(e => e.getAttributeNames().some(n => n.startsWith('data-rwc-data-')));
    try { return Number(JSON.parse(el.textContent).aktion_prozent) > 0; } catch { return false; }
  });
  const zugabe = erwarteZugabe(page);
  await mittigKlicken(knopf.first());
  await pruefeZugabe(await zugabe.catch(() => null));
  const cart = await leseKorb(page);
  const befunde = korbBefunde(cart, {
    menge, angezeigtCent,
    ...(aktion ? {} : { einzelCent, summeCent }),
    eigenschaften: { Rollenbreite: `${breiteCm} cm`, 'Gewünschte Länge': `${laengeCm} cm` },
  });
  return { befunde, messwerte: { menge, aktion, angezeigtCent, summeCent: aktion ? null : summeCent, imKorbCent: cart?.items?.[0]?.final_line_price ?? null } };
}

/** Alle POST-Antworten von /cart/add (mit Festpreis-Zeile und Rueckfall koennen es zwei sein). */
function beobachteZugaben(page) {
  const antworten = [];
  const ein = r => { if (r.url().includes('/cart/add') && r.request().method() === 'POST') antworten.push(r); };
  page.on('response', ein);
  return { antworten, ende: () => page.off('response', ein) };
}

async function massteppich({ page, basis, produkt }) {
  const { breiteCm, laengeCm } = FESTE_MASSE.massteppich;
  await oeffne(page, `${basis}/products/${produkt.handle}`);
  // Der Rechner dieser Produkte ist der Einfassungs-Konfigurator (blocks/tp-einfass-konfigurator.liquid).
  const wurzel = page.locator('[data-tp-ek]').first();
  await warteAuf(wurzel, 'Maßrechner (Einfassung)');
  // Bis zum Kaufweg-Umbau (PR #3346) fuehren gekettelte Teppiche in Schritten: Die Massfelder erscheinen erst nach
  // dem Tipp auf "Maße eingeben". Danach gibt es kein data-phase mehr und die Felder stehen offen. Beides kann live
  // sein (vor dem Ausrollen und nach einem Zurueckrollen).
  const schritt = await wurzel.getAttribute('data-phase');
  if (schritt && schritt !== 'mass') {
    try { await mittigKlicken(wurzel.locator('.tp-wahl__zeile[data-ziel="mass"]').first()); }
    catch { throw new Error('„Maße eingeben“ lässt sich nicht antippen'); }
  }
  const breite = wurzel.locator('[data-breite]').first();
  const laenge = wurzel.locator('[data-laenge]').first();
  await warteAuf(breite, 'Feld Breite');
  await breite.fill(String(breiteCm));
  await laenge.fill(String(laengeCm));
  await laenge.dispatchEvent('change');
  const knopf = wurzel.locator('button[data-cta]').first();
  try {
    await page.waitForFunction(() => {
      const b = document.querySelector('[data-tp-ek] button[data-cta]');
      return Boolean(b) && !b.hidden && !b.disabled;
    }, null, { timeout: 10_000 });
  } catch {
    // Massfehler stehen in data-fehler, "Diese Farbe ist derzeit nicht lieferbar." in data-service-hinweis.
    const meldung = (await wurzel.locator('[data-fehler], [data-service-hinweis]').allTextContents().catch(() => [])).join(' ').replace(/\s+/g, ' ').trim();
    if (/nicht lieferbar|ausverkauft/i.test(meldung)) throw new Unpassend(`Farbe nicht lieferbar: ${meldung}`);
    throw new Error(`Warenkorb-Knopf bleibt trotz gültigem Maß gesperrt${meldung ? ` (${meldung.slice(0, 120)})` : ''}`);
  }
  const angezeigtCent = parseEuroCent(await wurzel.locator('[data-summe]').first().textContent({ timeout: 3000 }).catch(() => ''));
  const beobachter = beobachteZugaben(page);
  let cart;
  try {
    const zugabe = erwarteZugabe(page);
    await mittigKlicken(knopf);
    // Festpreis-Zeile (eine Zeile, Menge 1) oder Rueckfall (Teppich plus Zusatzzeilen): beides ist in Ordnung.
    // Lehnt Shopify die Festpreis-Zeile ab, legt der Konfigurator selbst nach; darauf warten die Wiederholungen.
    if (await zugabe.catch(() => null)) cart = await leseKorb(page);
  } finally { beobachter.ende(); }
  if (!cart?.item_count) {
    const { antworten } = beobachter;
    for (const a of antworten) if (await gesperrt(a)) throw new NichtPruefbar(`/cart/add antwortet mit Sperre (HTTP ${a.status()})`, { sperre: true });
    if (!antworten.length) throw new Error('Keine Antwort von /cart/add');
    throw new Error(`Zugabe zum Warenkorb scheitert mit HTTP ${antworten[antworten.length - 1].status()}`);
  }
  const befunde = massKorbBefunde(cart, { breiteCm, laengeCm, angezeigtCent });
  const imKorbCent = cart.items.reduce((s, z) => s + (z.final_line_price ?? 0), 0);
  const haupt = cart.items.find(z => (z.properties?.Form ?? z.properties?._Form) !== undefined);
  return { befunde, messwerte: { schritt, angezeigtCent, imKorbCent, zeilen: cart.items.length, festpreisZeile: Boolean(haupt && haupt.properties?.Form === undefined), menge: haupt?.quantity ?? null, zugaben: beobachter.antworten.map(a => a.status()) } };
}

async function paket({ page, basis, produkt }) {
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
  await pruefeZugabe(await zugabe.catch(() => null));
  const cart = await leseKorb(page);
  const befunde = korbBefunde(cart, { menge: pakete, einzelCent: vertrag.preisCent, summeCent, angezeigtCent });
  if (angezeigtePakete !== pakete) befunde.push(`Angezeigte Paketzahl ${Number.isFinite(angezeigtePakete) ? angezeigtePakete : 'unlesbar'}, erwartet ${pakete}`);
  return { befunde, messwerte: { pakete, angezeigtCent, summeCent, imKorbCent: cart?.items?.[0]?.final_line_price ?? null } };
}

async function muster({ page, basis, produkt }) {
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
  await pruefeZugabe(await zugabe.catch(() => null));
  const cart = await leseKorb(page);
  // Muster sind kostenlos: angezeigt wird "kostenlos", im Korb muss 0 stehen.
  const befunde = korbBefunde(cart, {
    anzahlZeilen: 1, menge: 1, angezeigtCent: 0,
    eigenschaften: { _Quellprodukt: produkt.handle },
  });
  return { befunde, messwerte: { imKorbCent: cart?.items?.[0]?.final_line_price ?? null } };
}

const FAHRER = { meterware, massteppich, paket, muster };

// --- Fahrer fuer die Orchestrierung --------------------------------------------------------

/** Leert den Warenkorb der Seite; Rueckgabe: true, wenn er danach leer ist (die Antwort ist der neue Korb). */
export async function leereKorb(page) {
  for (let versuch = 0; versuch < 2; versuch++) {
    try {
      return (await seitenAbruf(page, '/cart/clear.js', 'POST'))?.item_count === 0;
    } catch (e) {
      // Nach der Zugabe wechselt die Musterseite zum Warenkorb und bricht den Abruf ab: in der neuen Seite wiederholen.
      if (e instanceof NichtPruefbar) return false;
      await page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {});
    }
  }
  return false;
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
    let page;
    try {
      context = await browser.newContext({ viewport, locale: 'de-DE', isMobile: true, hasTouch: true });
      await sperreTracking(context);
      page = await context.newPage();
      await page.addInitScript(SICHT_FREI);
      page.setDefaultTimeout(15_000);
      const messwerte = await fn({ page, basis: wurzel, produkt });
      const geleert = await leereKorb(page);
      return {
        ergebnis: messwerte.befunde.length ? 'kaputt' : 'ok',
        befunde: messwerte.befunde,
        messwerte: { ...messwerte.messwerte, korbGeleert: geleert },
      };
    } catch (e) {
      // Nach einer Sperre nichts mehr abrufen; der Korb gehoert ohnehin nur diesem Wegwerf-Kontext.
      if (page && !e?.sperre) await leereKorb(page);
      if (e instanceof NichtPruefbar) return { ergebnis: 'nicht_pruefbar', grund: e.message, sperre: e.sperre };
      if (e instanceof Unpassend) return { ergebnis: 'nicht_pruefbar', art: 'unpassend', grund: e.message, rechnerFehlt: e.rechnerFehlt };
      return { ergebnis: 'kaputt', befunde: [kurz(e)] };
    } finally {
      await context?.close().catch(() => {});
    }
  };
}
