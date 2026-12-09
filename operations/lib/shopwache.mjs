/**
 * Shop-Wache: prueft den oeffentlichen Shop von aussen, so wie ein Kunde ihn
 * sieht. Das Control Center kannte bisher nur die Daten aus dem Admin - ob
 * die Seite ueberhaupt laeuft, ob Rechtstexte erreichbar sind und ob der
 * Preis auf der Produktseite zu unseren Daten passt, sah niemand.
 *
 * Reine Auswertung: `pruefe()` bekommt eine `holen`-Funktion hereingereicht
 * (in den Tests ein Ersatz, im Betrieb `fetch`) und faellt nie mit einer
 * Ausnahme aus - ein nicht erreichbarer Shop ist ein Befund, kein Absturz.
 *
 * Schweregrade: 'kritisch' (Kunde kann nicht kaufen), 'warnung' (faellt auf,
 * kostet aber keinen Umsatz), 'ok'.
 *
 * Sonderfall Bot-Pruefung (Werkbank w-614): Antwortet Shopify mit der Cloudflare-Seite
 * "Verifying your connection" statt der Storefront, ist das weder kaputt noch gesund,
 * sondern 'gesperrt' - spaeter nochmal. Es zaehlt nicht als kritisch/Warnung, startet
 * keine Stoerung, und weitere Abrufe unterbleiben (mehr Anfragen verlaengern die Sperre).
 */

import { istBotSperre, BOT_SPERRE_TEXT } from './bot-sperre.mjs';

/** Seiten, die immer erreichbar sein muessen. Rechtstexte sind Pflicht (§5 TMG, Widerruf). */
export const PFLICHTSEITEN = Object.freeze([
  { pfad: '/', name: 'Startseite', art: 'kritisch' },
  { pfad: '/cart', name: 'Warenkorb', art: 'kritisch' },
  { pfad: '/search?q=teppich', name: 'Suche', art: 'warnung' },
  { pfad: '/policies/legal-notice', name: 'Impressum', art: 'kritisch' },
  { pfad: '/policies/terms-of-service', name: 'AGB', art: 'kritisch' },
  { pfad: '/policies/refund-policy', name: 'Widerrufsbelehrung', art: 'kritisch' },
  { pfad: '/policies/privacy-policy', name: 'Datenschutz', art: 'kritisch' },
]);

/** Ueber dieser Ladezeit (ms) faellt eine Seite negativ auf - Kunden springen ab. */
export const LANGSAM_MS = 3000;

function befund(art, titel, text, extra = {}) {
  return { art, titel, text, ...extra };
}

/** Eine Seite holen und Dauer messen. Fehler werden zu einem Befund, nie zu einer Ausnahme. */
export async function holeSeite(holen, url, { zeitgrenzeMs = 15000 } = {}) {
  const start = Date.now();
  try {
    const antwort = await holen(url, { redirect: 'follow', zeitgrenzeMs });
    const text = typeof antwort?.text === 'function' ? await antwort.text() : '';
    const botSperre = istBotSperre({ headers: antwort?.headers, text });
    return { url, status: antwort?.status ?? 0, dauerMs: Date.now() - start, text, fehler: null, botSperre };
  } catch (e) {
    return { url, status: 0, dauerMs: Date.now() - start, text: '', fehler: e?.message || String(e) };
  }
}

/**
 * Preis auf der Produktseite gegen den erwarteten Wert. Shopify liefert unter
 * <handle>.js die Varianten als JSON - genauer als im HTML zu suchen.
 * Abweichung ab einem Cent ist ein Befund: dann stimmt entweder unsere
 * Datenbasis nicht oder im Shop steht ein falscher Preis.
 */
export function preisBefunde(produktJson, erwartet) {
  const varianten = produktJson?.variants;
  if (!Array.isArray(varianten) || !varianten.length) {
    return [befund('warnung', 'Produktseite ohne Varianten', `${erwartet?.handle ?? 'Produkt'}: die Seite liefert keine Varianten - Produkt entfernt oder umbenannt?`)];
  }
  if (erwartet?.preis === null || erwartet?.preis === undefined) return [];
  const ist = Number(varianten[0].price) / 100;
  if (!Number.isFinite(ist)) return [];
  if (Math.abs(ist - erwartet.preis) < 0.01) return [];
  return [befund('kritisch', 'Preis weicht ab',
    `${erwartet.handle}: im Shop ${ist.toFixed(2)} €, in unseren Daten ${Number(erwartet.preis).toFixed(2)} €`,
    { handle: erwartet.handle, imShop: ist, beiUns: erwartet.preis })];
}

/** Bewertet eine geholte Seite. */
export function seitenBefunde(seite, vorgabe) {
  if (seite.botSperre) {
    return [befund('gesperrt', `${vorgabe.name}: ${BOT_SPERRE_TEXT}`, `${seite.url}: Cloudflare-Prüfung statt Storefront (HTTP ${seite.status}) - kein Shopfehler, Kunden sind nicht betroffen`)];
  }
  if (seite.fehler) {
    return [befund(vorgabe.art, `${vorgabe.name} nicht erreichbar`, `${seite.url}: ${seite.fehler}`)];
  }
  if (seite.status >= 400 || seite.status === 0) {
    return [befund(vorgabe.art, `${vorgabe.name} antwortet mit ${seite.status}`, seite.url)];
  }
  const raus = [];
  if (seite.dauerMs > LANGSAM_MS) {
    raus.push(befund('warnung', `${vorgabe.name} laedt langsam`, `${(seite.dauerMs / 1000).toFixed(1)} s - ueber ${(LANGSAM_MS / 1000).toFixed(0)} s springen Kunden ab`));
  }
  return raus;
}

/**
 * Kompletter Lauf.
 * @param {(url: string, opt?: object) => Promise<{status:number, text:() => Promise<string>}>} holen
 * @param {{basis: string, stichproben?: Array<{handle: string, preis: number|null}>, jetzt?: Date}} opt
 */
export async function pruefe(holen, { basis, stichproben = [], jetzt = new Date() } = {}) {
  if (!basis) throw new Error('basis (Shop-URL) fehlt');
  const wurzel = String(basis).replace(/\/$/, '');
  const seiten = [];
  const befunde = [];
  let gesperrt = false;

  for (const vorgabe of PFLICHTSEITEN) {
    let seite = await holeSeite(holen, `${wurzel}${vorgabe.pfad}`);
    // Bot-Antwort sofort werten: weder Nachmessung noch ein weiterer Abruf (mehr Anfragen verlaengern die Sperre).
    // Ein langsamer Abruf ist oft nur ein kalter Shopify-Cache (Messung 09.11.:
    // warm < 0,3 s, kalt bis 3,3 s). Erst ein zweiter langsamer Abruf zaehlt.
    // shortcut: zweite Messung statt Median ueber mehrere Laeufe, bei weiter haeufigen Gelb-Laeufen auf 3 Messungen erhoehen
    if (!seite.botSperre && !seite.fehler && seite.dauerMs > LANGSAM_MS) {
      const nochmal = await holeSeite(holen, `${wurzel}${vorgabe.pfad}`);
      if (nochmal.botSperre) seite = nochmal;
      else if (!nochmal.fehler && nochmal.dauerMs < seite.dauerMs) seite = nochmal;
    }
    seiten.push({ name: vorgabe.name, pfad: vorgabe.pfad, status: seite.status, dauerMs: seite.dauerMs, fehler: seite.fehler, ...(seite.botSperre ? { botSperre: true } : {}) });
    befunde.push(...seitenBefunde(seite, vorgabe));
    if (seite.botSperre) { gesperrt = true; break; }
  }

  const geprueftePreise = [];
  for (const probe of stichproben) {
    if (gesperrt) break;
    const seite = await holeSeite(holen, `${wurzel}/products/${probe.handle}.js`);
    if (seite.botSperre) {
      gesperrt = true;
      befunde.push(befund('gesperrt', `Preisstichprobe: ${BOT_SPERRE_TEXT}`, `${probe.handle}: Cloudflare-Prüfung statt Produktdaten`, { handle: probe.handle }));
      break;
    }
    if (seite.fehler || seite.status >= 400) {
      befunde.push(befund('kritisch', 'Produktseite nicht erreichbar', `${probe.handle}: ${seite.fehler || `HTTP ${seite.status}`}`, { handle: probe.handle }));
      continue;
    }
    let daten = null;
    try { daten = JSON.parse(seite.text); } catch { daten = null; }
    if (!daten) {
      befunde.push(befund('warnung', 'Produktdaten unlesbar', `${probe.handle}: Antwort ist kein JSON`, { handle: probe.handle }));
      continue;
    }
    const neue = preisBefunde(daten, probe);
    befunde.push(...neue);
    geprueftePreise.push({ handle: probe.handle, beiUns: probe.preis ?? null, imShop: Number(daten.variants?.[0]?.price) / 100 || null, inOrdnung: neue.length === 0 });
  }

  const kritisch = befunde.filter(b => b.art === 'kritisch').length;
  const warnungen = befunde.filter(b => b.art === 'warnung').length;
  const gesperrtZahl = befunde.filter(b => b.art === 'gesperrt').length;
  return {
    geprueftAm: jetzt.toISOString(),
    basis: wurzel,
    ampel: kritisch ? 'rot' : warnungen ? 'gelb' : gesperrtZahl ? 'gesperrt' : 'gruen',
    kritisch,
    warnungen,
    gesperrt: gesperrtZahl,
    seiten,
    preise: geprueftePreise,
    befunde,
  };
}

// --- Stoerungsverlauf ------------------------------------------------------------
// status.json wird stuendlich ueberschrieben; bis 2026-10-26 liess sich deshalb nicht sagen,
// wann und wie lange der Shop gestoert war. Die Wache haelt jetzt den Beginn einer Stoerung
// in status.json fest (`stoerungSeit`) und schreibt bei jedem Ampelwechsel eine Zeile in
// shopwache/verlauf.jsonl. Genauigkeit: ein Lauf je Stunde.

/** Seiten, die im Lauf nicht antworteten (Fehler oder HTTP >= 400). */
function gestoerteSeiten(ergebnis) {
  return (ergebnis?.seiten || []).filter(s => !s.botSperre && (s.fehler || !s.status || s.status >= 400)).map(s => s.name);
}

/**
 * Bei 'gesperrt' bleibt der letzte bestaetigte Stoerungsbefund (kritisch/warnung) samt Schweregrad
 * in `befunde` stehen, markiert als unbestaetigt; die blockierte Nachpruefung steht separat im
 * Befund 'gesperrt' und in `nachpruefungBlockiert`. Aendert `ergebnis` und gibt es zurueck.
 */
export function stoerungErhalten(vorher, ergebnis) {
  if (ergebnis?.ampel !== 'gesperrt') return ergebnis;
  const alt = (vorher?.befunde || []).filter(b => b.art === 'kritisch' || b.art === 'warnung');
  if (!alt.length) return ergebnis;
  const stand = vorher.stoerungStand || vorher.geprueftAm || null;
  ergebnis.nachpruefungBlockiert = true;
  ergebnis.stoerungStand = stand;
  ergebnis.befunde = [
    ...alt.map(b => ({ ...b, unbestaetigt: true, bestaetigtAm: b.bestaetigtAm || stand })),
    ...ergebnis.befunde,
  ];
  return ergebnis;
}

/** Beginn der laufenden Stoerung: vom Vorlauf uebernommen oder jetzt; bei gruen null. */
export function stoerungSeit(vorher, nachher) {
  if (nachher.ampel === 'gruen') return null;
  // 'gesperrt' ist unbekannt, nicht gestoert: eine laufende Stoerung bleibt stehen, eine neue beginnt nicht.
  if (nachher.ampel === 'gesperrt') return vorher?.stoerungSeit || null;
  if (vorher?.ampel === 'gesperrt') return vorher.stoerungSeit || nachher.geprueftAm;
  if (vorher && vorher.ampel && vorher.ampel !== 'gruen') return vorher.stoerungSeit || vorher.geprueftAm || nachher.geprueftAm;
  return nachher.geprueftAm;
}

/**
 * Eine Verlaufszeile bei einem Ampelwechsel, sonst null.
 *   art 'beginn'  gruen (oder erster Lauf) -> gelb/rot
 *   art 'wechsel' gelb <-> rot
 *   art 'ende'    gelb/rot -> gruen, mit Beginn und Dauer in Minuten
 * Erwartet `nachher.stoerungSeit` bereits gesetzt (stoerungSeit()).
 */
export function verlaufEintrag(vorher, nachher) {
  const von = vorher?.ampel || null;
  if (von === nachher.ampel) return null;
  if (nachher.ampel === 'gesperrt') return null;
  if (von === 'gesperrt' && nachher.ampel === 'gruen' && !vorher.stoerungSeit) return null;
  if (!von && nachher.ampel === 'gruen') return null;
  const basis = { zeit: nachher.geprueftAm, von, nach: nachher.ampel };
  if (nachher.ampel === 'gruen') {
    const beginn = vorher.stoerungSeit || vorher.geprueftAm || null;
    const dauer = beginn ? Math.round((Date.parse(nachher.geprueftAm) - Date.parse(beginn)) / 60000) : null;
    return { ...basis, art: 'ende', beginn, dauerMinuten: Number.isFinite(dauer) ? dauer : null, zuletzt: (vorher.befunde || []).map(b => b.titel) };
  }
  return {
    ...basis,
    art: !von || von === 'gruen' || (von === 'gesperrt' && !vorher.stoerungSeit) ? 'beginn' : 'wechsel',
    beginn: nachher.stoerungSeit || nachher.geprueftAm,
    seiten: gestoerteSeiten(nachher),
    befunde: (nachher.befunde || []).map(b => `${b.art}: ${b.titel}`),
  };
}
