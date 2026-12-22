/**
 * Warenkorb-Wache (Werkbank w-746): Ein taeglicher Test am Handy legt vier Kaufwege bis in den
 * Warenkorb und prueft, ob das Ergebnis stimmt. Nie weiter als bis zum Warenkorb, nie die Kasse.
 *
 * Dieses Modul ist die reine Logik ohne Browser (Testprodukte waehlen, Zeilen vergleichen,
 * Ergebnisse zusammenfassen, Stand fortschreiben). Der Browser steht in
 * `warenkorbwache-browser.mjs`, der Aufruf in `operations/scripts/warenkorbwache.mjs`.
 *
 * Drei Ergebnisse je Weg:
 *   ok             Zeile liegt im Korb, Mass bzw. Menge stimmt, Preis im Korb gleich dem angezeigten
 *   kaputt         der Weg ist erreichbar, das Ergebnis stimmt aber nicht
 *   nicht_pruefbar Bot-Sperre, 429/403, Netz, keine brauchbaren Testprodukte - sagt nichts ueber den Shop
 *
 * Alarm erst, wenn ein zweiter Versuch einige Minuten spaeter ebenfalls kaputt ist. "Nicht pruefbar"
 * ist nie ein Alarm; erst ab drei Tagen in Folge (je Weg) gibt es einen Hinweis.
 */

export const ERGEBNISSE = Object.freeze(['ok', 'kaputt', 'nicht_pruefbar']);

/** Pause zwischen erstem und zweitem Versuch (Minuten). */
export const WARTEZEIT_MIN = 5;
/** So viele Tage in Folge "nicht pruefbar" (je Weg), bis ein Hinweis erscheint. */
export const HINWEIS_AB_TAGEN = 3;
/** Hoechstens so viele Testprodukte je Weg (ausverkauft -> naechstes). */
export const KANDIDATEN_JE_WEG = 4;

/**
 * Feste Masse: immer dieselben, denn jedes neue Mass legt beim Massteppich eine Festpreis-Variante an
 * (Issue #3078). Meterware 4 m Rolle x 2,50 m = 10 m2; Massteppich 200 x 300 cm; Paketware 10 m2.
 */
export const FESTE_MASSE = Object.freeze({
  meterware: Object.freeze({ breiteCm: 400, laengeCm: 250 }),
  massteppich: Object.freeze({ breiteCm: 200, laengeCm: 300 }),
  paket: Object.freeze({ flaecheQm: 10 }),
});

/**
 * Die vier Wege. `gruppen`: Produktgruppen im Lexikon-Export, aus denen die Testprodukte kommen.
 * `drehen`: Testprodukt von Tag zu Tag wechseln (nicht beim Massteppich - dort bleibt es dasselbe Produkt).
 */
export const WEGE = Object.freeze([
  { id: 'meterware', name: 'Meterware mit Länge', gruppen: ['Vinyl von der Rolle'], drehen: true },
  { id: 'massteppich', name: 'Teppich nach Maß (rechteckig)', gruppen: ['Teppich nach Maß'], drehen: false },
  { id: 'paket', name: 'Paketware mit Fläche', gruppen: ['Klickvinyl', 'Klebevinyl'], drehen: true },
  { id: 'muster', name: 'Muster', gruppen: ['Teppichboden'], drehen: true },
]);

/** Wegname fuer die Anzeige. */
export function wegName(id) {
  return WEGE.find(w => w.id === id)?.name || id;
}

// --- Testprodukte ----------------------------------------------------------------

function tagImJahr(jetzt) {
  const start = Date.UTC(jetzt.getUTCFullYear(), 0, 0);
  return Math.floor((jetzt.getTime() - start) / 86_400_000);
}

function passt(wegId, p) {
  const v = (p.varianten || []).filter(x => x.verfuegbar !== false);
  if (!v.length) return false;
  if (wegId === 'meterware') return v.some(x => x.rollenbreiteM === FESTE_MASSE.meterware.breiteCm / 100);
  if (wegId === 'massteppich') return /teppich-nach-mass$/.test(p.handle);
  if (wegId === 'paket') return v.some(x => x.preisJeEinheit?.einheit === 'm2');
  if (wegId === 'muster') return Boolean(p.muster?.vorhanden);
  return true;
}

/**
 * Geordnete Testprodukte je Weg aus dem Lexikon-Export (nur aktive Produkte, keine Musterprodukte).
 * Mehrere Gruppen werden abwechselnd gemischt. Ohne Export ist die Liste leer - dann gilt der Weg als
 * "nicht pruefbar", nicht als kaputt.
 * @returns {Array<{handle: string, titel: string}>}
 */
export function testprodukte(lexikon, wegId, { jetzt = new Date(), anzahl = KANDIDATEN_JE_WEG } = {}) {
  const weg = WEGE.find(w => w.id === wegId);
  if (!weg) return [];
  const alle = (lexikon?.produkte ?? []).filter(p => p.status === 'ACTIVE' && p.handle && !p.handle.startsWith('muster-'));
  const proGruppe = weg.gruppen.map(g => alle.filter(p => p.produktgruppe === g && passt(wegId, p)).sort((a, b) => a.handle.localeCompare(b.handle)));
  const versatz = weg.drehen ? tagImJahr(jetzt) : 0;
  const gedreht = proGruppe.map(liste => (liste.length ? [...liste.slice(versatz % liste.length), ...liste.slice(0, versatz % liste.length)] : []));
  const raus = [];
  for (let i = 0; raus.length < anzahl && gedreht.some(l => i < l.length); i++) {
    for (const l of gedreht) {
      if (i < l.length && raus.length < anzahl) raus.push({ handle: l[i].handle, titel: l[i].titel || l[i].handle });
    }
  }
  return raus;
}

// --- Zahlen und Zeilen -------------------------------------------------------------

/** "1.234,56 €" -> 123456 (Cent); ohne Betrag null. Nimmt den ersten Betrag im Text. */
export function parseEuroCent(text) {
  const m = String(text ?? '').match(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/);
  if (!m) return null;
  const euro = Number(m[1].replace(/\./g, ''));
  const cent = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  return euro * 100 + cent;
}

export function alsEuro(cent) {
  return (cent / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Preis der Zeile im Korb (Cent): Shopify liefert `final_line_price`, sonst Einzelpreis mal Menge. */
export function zeilenSumme(zeile) {
  if (Number.isFinite(zeile?.final_line_price)) return zeile.final_line_price;
  if (Number.isFinite(zeile?.price) && Number.isFinite(zeile?.quantity)) return zeile.price * zeile.quantity;
  return null;
}

/**
 * Vergleicht die Hauptzeile des Warenkorbs mit der Erwartung. Gibt Befundtexte zurueck, leer = in Ordnung.
 * @param {object} cart  Antwort von /cart.js
 * @param {{menge?: number, mengeMin?: number, eigenschaften?: Record<string,string>, angezeigtCent?: number|null,
 *          einzelCent?: number, anzahlZeilen?: number, summeCent?: number}} erwartung
 */
export function korbBefunde(cart, erwartung) {
  const zeile = cart?.items?.[0];
  if (!zeile) return ['Die Zeile liegt nicht im Warenkorb (Warenkorb leer)'];
  const raus = [];
  if (erwartung.anzahlZeilen !== undefined && cart.items.length !== erwartung.anzahlZeilen) {
    raus.push(`${cart.items.length} Zeilen im Warenkorb statt ${erwartung.anzahlZeilen}`);
  }
  if (erwartung.menge !== undefined && zeile.quantity !== erwartung.menge) {
    raus.push(`Menge im Warenkorb ${zeile.quantity} statt ${erwartung.menge}`);
  }
  if (erwartung.mengeMin !== undefined && !(zeile.quantity >= erwartung.mengeMin)) {
    raus.push(`Menge im Warenkorb ${zeile.quantity}, erwartet mindestens ${erwartung.mengeMin}`);
  }
  for (const [name, soll] of Object.entries(erwartung.eigenschaften || {})) {
    const ist = zeile.properties?.[name];
    if (ist !== soll) raus.push(`${name}: im Warenkorb „${ist ?? 'fehlt'}“ statt „${soll}“`);
  }
  const summe = zeilenSumme(zeile);
  // Einzelpreis nach Abzug einer laufenden Aktion: `final_price` (price bleibt der Preis davor).
  const einzel = Number.isFinite(zeile.final_price) ? zeile.final_price : zeile.price;
  if (erwartung.einzelCent !== undefined && einzel !== erwartung.einzelCent) {
    raus.push(`Einzelpreis im Warenkorb ${alsEuro(einzel ?? 0)} € statt ${alsEuro(erwartung.einzelCent)} €`);
  }
  if (erwartung.summeCent !== undefined && summe !== erwartung.summeCent) {
    raus.push(`Preis im Warenkorb ${summe === null ? 'unlesbar' : `${alsEuro(summe)} €`}, erwartet ${alsEuro(erwartung.summeCent)} €`);
  }
  if (erwartung.angezeigtCent !== undefined) {
    if (erwartung.angezeigtCent === null) raus.push('Angezeigter Preis auf der Seite nicht lesbar');
    else if (summe !== erwartung.angezeigtCent) {
      raus.push(`Preis im Warenkorb ${summe === null ? 'unlesbar' : `${alsEuro(summe)} €`}, angezeigt waren ${alsEuro(erwartung.angezeigtCent)} €`);
    }
  }
  return raus;
}

/** Eigenschaft einer Zeile, sichtbar oder versteckt (mit Unterstrich, so legt die Festpreis-Zeile sie an). */
function eigenschaft(zeile, name) {
  return zeile?.properties?.[name] ?? zeile?.properties?.[`_${name}`];
}

/**
 * Korb des Massteppichs (Block tp-einfass-konfigurator). Zwei Faelle sind erlaubt:
 *   Festpreis-Zeile: eine Zeile, Menge 1, Angaben versteckt (_Form, _Maße)
 *   Rueckfall:       Teppich mit Menge in 0,01 m² (hier mindestens 599) und sichtbaren Angaben,
 *                    dazu ggf. Kettelservice und Pauschale als weitere Zeilen
 * In beiden gilt: Die Summe aller Zeilen ist der angezeigte Preis; Form und Mass stimmen.
 * @returns {string[]} Befunde, leer = in Ordnung
 */
export function massKorbBefunde(cart, { breiteCm, laengeCm, angezeigtCent }) {
  const zeilen = cart?.items || [];
  if (!zeilen.length) return ['Die Zeile liegt nicht im Warenkorb (Warenkorb leer)'];
  const raus = [];
  const haupt = zeilen.find(z => eigenschaft(z, 'Form') !== undefined);
  if (!haupt) {
    raus.push('Keine Zeile mit der Angabe „Form“ im Warenkorb');
  } else {
    const festpreis = haupt.properties?.Form === undefined;
    if (eigenschaft(haupt, 'Form') !== 'Rechteck') raus.push(`Form: im Warenkorb „${eigenschaft(haupt, 'Form')}“ statt „Rechteck“`);
    const masse = `${breiteCm} × ${laengeCm} cm`;
    if (eigenschaft(haupt, 'Maße') !== masse) raus.push(`Maße: im Warenkorb „${eigenschaft(haupt, 'Maße') ?? 'fehlt'}“ statt „${masse}“`);
    const mengeMin = Math.round((breiteCm * laengeCm) / 100) - 1;
    if (festpreis && haupt.quantity !== 1) raus.push(`Festpreis-Zeile mit Menge ${haupt.quantity} statt 1`);
    if (!festpreis && !(haupt.quantity >= mengeMin)) raus.push(`Menge im Warenkorb ${haupt.quantity}, erwartet mindestens ${mengeMin}`);
  }
  const summe = zeilen.reduce((s, z) => (s === null || zeilenSumme(z) === null ? null : s + zeilenSumme(z)), 0);
  if (angezeigtCent === null || angezeigtCent === undefined) raus.push('Angezeigter Preis auf der Seite nicht lesbar');
  else if (summe !== angezeigtCent) raus.push(`Preis im Warenkorb ${summe === null ? 'unlesbar' : `${alsEuro(summe)} €`}, angezeigt waren ${alsEuro(angezeigtCent)} €`);
  return raus;
}

// --- Ablauf: Testprodukte durchgehen, zweiter Versuch ------------------------------------

/**
 * Ein Weg ueber seine Testprodukte. `fahre(weg, produkt)` liefert
 * `{ ergebnis, befunde?, grund?, art?, rechnerFehlt? }`; `art: 'unpassend'` heisst "dieses Produkt taugt nicht"
 * (ausverkauft, nicht gefunden, Rechner fehlt) und geht zum naechsten. `sperre: true` stoppt alle weiteren Abrufe.
 *
 * Fehlt der Rechner auf mindestens zwei Testprodukten und gelang keins, ist der Weg kaputt - auch wenn ein
 * anderes Produkt nur ausverkauft oder nicht gefunden war. Gelang ein Produkt, steht der Weg auf ok, die
 * uebersprungenen mit fehlendem Rechner stehen als Hinweis dabei (`hinweise`). Sonst (ausverkauft,
 * nicht gefunden, keine Produkte) ist der Weg nicht pruefbar.
 */
export async function fuehreWegAus(weg, kandidaten, fahre) {
  const versuche = [];
  if (!kandidaten.length) {
    return { id: weg.id, name: weg.name, ergebnis: 'nicht_pruefbar', produkt: null, befunde: [], grund: 'Kein Testprodukt im Lexikon-Export gefunden', versuche };
  }
  const fehlt = () => versuche.filter(v => v.rechnerFehlt);
  const hinweisFehlt = () => (fehlt().length ? [`Rechner fehlt auf ${fehlt().length} von ${kandidaten.length} Testprodukten: ${fehlt().map(v => v.handle).join(', ')}`] : []);
  for (const produkt of kandidaten) {
    let r;
    try { r = await fahre(weg, produkt); } catch (e) { r = { ergebnis: 'kaputt', befunde: [`Unerwarteter Fehler: ${e?.message || e}`] }; }
    versuche.push({ handle: produkt.handle, ergebnis: r.ergebnis, art: r.art ?? null, grund: r.grund ?? null, rechnerFehlt: Boolean(r.rechnerFehlt || r.grund?.startsWith('Rechner fehlt')) });
    if (r.art === 'unpassend') continue;
    // Netzfehler beim letzten Produkt darf den mehrfach fehlenden Rechner nicht verdecken (eine Bot-Sperre schon).
    if (r.ergebnis === 'nicht_pruefbar' && !r.sperre && fehlt().length >= 2) break;
    const hinweise = hinweisFehlt();
    return { id: weg.id, name: weg.name, ergebnis: r.ergebnis, produkt: produkt.handle, befunde: r.befunde || [], grund: r.grund ?? null, messwerte: r.messwerte, sperre: Boolean(r.sperre), ...(hinweise.length ? { hinweise } : {}), versuche };
  }
  const kaputt = fehlt().length >= 2 || fehlt().length === versuche.length;
  return {
    id: weg.id, name: weg.name,
    ergebnis: kaputt ? 'kaputt' : 'nicht_pruefbar',
    produkt: kandidaten[0].handle,
    befunde: kaputt ? [`Rechner fehlt auf ${fehlt().length} von ${versuche.length} Testprodukten: ${fehlt().map(v => v.handle).join(', ')}`] : [],
    grund: kaputt ? null : `Alle ${versuche.length} Testprodukte unbrauchbar (${versuche.map(v => v.grund || '?').join('; ')})`,
    versuche,
  };
}

/**
 * Kompletter Lauf mit zweitem Versuch. Nach einer Bot-Sperre werden die uebrigen Wege nicht mehr
 * abgerufen (mehr Anfragen verlaengern die Sperre). Kaputte Wege werden nach `wartezeitMin` Minuten
 * noch einmal gefahren; erst wenn auch der zweite Versuch kaputt ist, bleibt "kaputt" stehen.
 * @param {{ fahre: Function, lexikon: object, jetzt?: Date, wartezeitMin?: number, schlaf?: (ms:number)=>Promise<void>,
 *           abstandMs?: number, nur?: string[], melde?: (text:string)=>void }} opt
 */
export async function pruefeWarenkorb({ fahre, lexikon, jetzt = new Date(), wartezeitMin = WARTEZEIT_MIN, schlaf = ms => new Promise(r => setTimeout(r, ms)), abstandMs = 10_000, nur = null, melde = () => {} }) {
  const wege = WEGE.filter(w => !nur || nur.includes(w.id));
  async function runde(liste) {
    const raus = {};
    let gesperrt = false;
    let erster = true;
    for (const weg of liste) {
      if (gesperrt) {
        raus[weg.id] = { id: weg.id, name: weg.name, ergebnis: 'nicht_pruefbar', produkt: null, befunde: [], grund: 'Nicht abgerufen: Bot-Sperre bei einem früheren Weg', versuche: [] };
        continue;
      }
      if (!erster && abstandMs) await schlaf(abstandMs);
      erster = false;
      const kandidaten = testprodukte(lexikon, weg.id, { jetzt });
      const r = await fuehreWegAus(weg, kandidaten, fahre);
      melde(`${weg.name}: ${r.ergebnis}${r.produkt ? ` (${r.produkt})` : ''}${r.befunde?.length ? ` – ${r.befunde.join('; ')}` : ''}${r.grund ? ` – ${r.grund}` : ''}`);
      raus[weg.id] = r;
      if (r.sperre) gesperrt = true;
    }
    return raus;
  }

  const erste = await runde(wege);
  const kaputt = wege.filter(w => erste[w.id].ergebnis === 'kaputt');
  let zweite = {};
  let versuche = 1;
  if (kaputt.length) {
    melde(`${kaputt.length} Weg(e) kaputt, zweiter Versuch in ${wartezeitMin} Minuten`);
    await schlaf(wartezeitMin * 60_000);
    zweite = await runde(kaputt);
    versuche = 2;
  }
  const ergebnisse = wege.map(w => {
    const r = zweite[w.id] || erste[w.id];
    const { sperre, ...rest } = r;
    return { ...rest, ...(zweite[w.id] ? { ersterVersuch: { ergebnis: 'kaputt', befunde: erste[w.id].befunde, produkt: erste[w.id].produkt } } : {}) };
  });
  return { geprueftAm: jetzt.toISOString(), versuche, wege: ergebnisse };
}

// --- Stand fortschreiben ------------------------------------------------------------

/** Kalendertag in Berlin (JJJJ-MM-TT): "drei Tage in Folge" zaehlt Kalendertage, nicht Laeufe. */
export function berlinTag(iso) {
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
}

/**
 * Neuer Stand aus dem Lauf und dem vorigen Stand (warenkorb.json).
 *   ergebnis gesamt: kaputt vor nicht_pruefbar vor ok
 *   alarm: ein Weg ist nach dem zweiten Versuch kaputt, oder war es beim letzten pruefbaren Lauf und ist
 *          jetzt nicht pruefbar (bleibt stehen, mit `unbestaetigt`, bis ein Lauf wieder gruen ist)
 *   hinweis: ein Weg ist seit HINWEIS_AB_TAGEN Kalendertagen in Folge nicht pruefbar
 */
export function neuerStand(vorher, lauf) {
  const tag = berlinTag(lauf.geprueftAm);
  const alt = Object.fromEntries((vorher?.wege || []).map(w => [w.id, w]));
  const wege = lauf.wege.map(w => {
    // Bei einem Lauf mit --nur: nicht gefahrene Wege bleiben, wie sie waren (zaehlen nicht als weiterer Tag).
    if (w.nichtGefahren) { const { nichtGefahren, ...unveraendert } = w; return unveraendert; }
    const v = alt[w.id];
    let tage = 0;
    let weg = { ...w };
    if (w.ergebnis === 'nicht_pruefbar') {
      // Ein zweiter Lauf am selben Kalendertag zaehlt nicht doppelt.
      tage = v && v.tag === tag ? Math.max(1, v.nichtPruefbarTage || 0) : (v?.nichtPruefbarTage || 0) + 1;
      // Ein Weg, der zuletzt bestaetigt kaputt war, bleibt kaputt, bis ein Lauf ihn wieder prueft.
      if (v?.ergebnis === 'kaputt') {
        weg = { ...w, ergebnis: 'kaputt', unbestaetigt: true, befunde: v.befunde || [], kaputtSeit: v.kaputtSeit || vorher.geprueftAm, bestaetigtAm: v.bestaetigtAm || vorher.geprueftAm, jetztNichtPruefbar: w.grund };
      }
    } else if (w.ergebnis === 'kaputt') {
      weg.kaputtSeit = v?.ergebnis === 'kaputt' && v.kaputtSeit ? v.kaputtSeit : lauf.geprueftAm;
    }
    return { ...weg, tag, nichtPruefbarTage: tage };
  });
  const kaputt = wege.filter(w => w.ergebnis === 'kaputt');
  const nicht = wege.filter(w => w.ergebnis === 'nicht_pruefbar');
  return {
    geprueftAm: lauf.geprueftAm,
    tag,
    versuche: lauf.versuche,
    ergebnis: kaputt.length ? 'kaputt' : nicht.length ? 'nicht_pruefbar' : 'ok',
    alarm: kaputt.length > 0,
    hinweis: wege.some(w => w.ergebnis === 'nicht_pruefbar' && w.nichtPruefbarTage >= HINWEIS_AB_TAGEN),
    letzterOk: wege.every(w => w.ergebnis === 'ok') ? lauf.geprueftAm : (vorher?.letzterOk || null),
    wege,
  };
}

/** Eine Zeile je Lauf fuer warenkorb-verlauf.jsonl (ohne Messwerte). */
export function verlaufZeile(stand) {
  return {
    zeit: stand.geprueftAm,
    ergebnis: stand.ergebnis,
    wege: Object.fromEntries(stand.wege.map(w => [w.id, w.ergebnis])),
    ...(stand.alarm ? { befunde: stand.wege.filter(w => w.ergebnis === 'kaputt').flatMap(w => (w.befunde || []).map(b => `${w.name}: ${b}`)) } : {}),
  };
}
