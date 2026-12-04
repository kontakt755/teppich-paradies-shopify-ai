/**
 * Einkauf-Produktdaten-Status: Feld-Klartext, Naechster-Schritt-Texte und Aufbau der
 * Arbeitsliste (aus scripts/dashboard-api.mjs ausgelagert, Audit Nr. 22, Tranche 1 -
 * reine Verschiebung, keine Aenderung am Verhalten). Alles hier ist rein rechnend.
 */

/**
 * Produktdaten-Status: Klartext, Blockier-Status und Naechster-Schritt-Text
 * je Einkaufsfeld. Drei ehrliche Gruppen, nicht zwei:
 *
 * - "blockierend": ohne dieses Feld kann die Ware beim Lieferanten nicht
 *   bestellt werden - Lieferant oder Artikelnummer fehlt. Das ist die einzige
 *   Gruppe, die die grosse Zahl oben treibt.
 * - "nachtragen": wuenschenswerte Zusatzinformation (Farbnummer, Kollektion,
 *   Hersteller, Lieferanten-Produktname/-URL) - fehlt sie, blockiert das
 *   keine Bestellung, ist aber eine echte Luecke.
 * - strukturell offen (kein Meta-Eintrag mit blockierend/nachtragen noetig,
 *   siehe istStrukturellOffenerFall()): umrechnung (Format nie definiert),
 *   procurement_id ausserhalb der Rollenware (dort nie vorgesehen) und jede
 *   Wunschmass-Variante (SKU/Artikelnummer entstehen erst beim Zuschnitt) -
 *   zaehlt nirgends als Aufgabe.
 *
 * Quelle der Feldnamen: einkauf-klaerung/offen.json (Feld `field`).
 */
const EINKAUF_FELD_META = {
  lieferant: { klartext: 'Lieferant', blockierend: true },
  artikelnummer: { klartext: 'Artikelnummer', blockierend: true },
  'lieferant/artikelnummer': { klartext: 'Lieferant/Artikelnummer', blockierend: true },
  bestelleinheit: { klartext: 'Bestellmenge unklar', blockierend: true },
  farbnummer: { klartext: 'Farbnummer', blockierend: false },
  lieferant_kollektion: { klartext: 'Kollektion', blockierend: false },
  hersteller: { klartext: 'Hersteller', blockierend: false },
  farbname: { klartext: 'Farbname', blockierend: false },
  lieferant_produktname: { klartext: 'Lieferanten-Produktname', blockierend: false },
  lieferant_url: { klartext: 'Lieferanten-Produktseite', blockierend: false },
  procurement_id: { klartext: 'Einkaufs-ID', blockierend: false },
  umrechnung: { klartext: 'Umrechnung', blockierend: false },
};

export function einkaufFeldKlartext(feld) {
  return EINKAUF_FELD_META[feld]?.klartext || feld;
}

export function einkaufFeldBlockierend(feld) {
  return Boolean(EINKAUF_FELD_META[feld]?.blockierend);
}

/**
 * Strukturell offene Faelle zaehlen nie als Aufgabe (weder blockierend noch
 * nachtragen) - siehe Kommentar an EINKAUF_FELD_META. `gruppe` und
 * `variantTitle` kommen aus dem Dry-Run-Plan (plan.json) der Variante.
 */
export function istStrukturellOffenerFall(feld, gruppe, variantTitle) {
  if (/wunschma/i.test(variantTitle || '')) return true;
  if (feld === 'umrechnung') return true;
  if (feld === 'procurement_id' && gruppe !== 'Rollenware') return true;
  return false;
}

/**
 * Naechster Schritt in verstaendlichem Deutsch, je Feld und - wo noetig -
 * je nach Grund unterschiedlich (z. B. Kaskade ueber einen offenen
 * Lieferanten, oder das Nummernsystem-Problem aus
 * docs/lessons/zwei-nummernsysteme-doellken.md). Faellt kein Grund-Muster,
 * bleibt der generische Satz fuer das Feld.
 */
export function einkaufNaechsterSchritt(feld, grund) {
  const g = String(grund || '');
  const lieferantUnklar = /Lieferant unklar/i.test(g);
  switch (feld) {
    case 'lieferant':
    case 'lieferant/artikelnummer':
      return 'Lieferant von Hand klären (Preisliste/Lieferantenliste abgleichen)';
    case 'artikelnummer':
      if (lieferantUnklar) return 'Kommt automatisch, sobald der Lieferant geklärt ist';
      return 'Artikelnummer bei Lieferant nicht gefunden - von Hand in Preisliste/Katalog prüfen';
    case 'farbnummer':
      if (lieferantUnklar) return 'Kommt automatisch, sobald der Lieferant geklärt ist';
      if (/zwei Nummernsysteme/i.test(g)) return 'Farbcode und Artikelnummer-Suffix weichen ab - von Hand gegen die Lieferantenliste prüfen (zwei Nummernsysteme)';
      return 'Farbnummer von der Lieferantenliste abschreiben, nie fortlaufend zählen';
    case 'bestelleinheit':
      if (/VE oder Stueck/i.test(g)) return 'Verpackungseinheit oder Einzelstück? Von Hand in der Preisliste prüfen';
      if (/Massteppich/i.test(g)) return 'Bestelleinheit als Zuschnitt+Einfassung von Hand festlegen (Inhaberentscheidung nötig)';
      return 'Bestelleinheit von Hand aus der Preisliste übernehmen';
    case 'lieferant_url':
      return 'Produktseite beim Lieferanten suchen und als Link hinterlegen - bis dahin hilft der Suchlink im Lexikon';
    case 'lieferant_produktname':
      return 'Bezeichnung aus der Preisliste/Bestellbestaetigung des Lieferanten übernehmen';
    case 'lieferant_kollektion':
      return 'Kollektion kommt automatisch, sobald die Lieferantenseite geholt ist';
    case 'hersteller':
      return 'Hersteller kommt automatisch, sobald Lieferant und Kollektion bekannt sind';
    default:
      return 'Füllt sich automatisch aus den übrigen Feldern, keine Aktion nötig';
  }
}

/** Ist der Schritt fuer dieses Feld+Grund menschliche Handarbeit oder automatisch? */
export function einkaufBrauchtHandarbeit(feld, grund) {
  if (!einkaufFeldBlockierend(feld)) return false;
  return !/^Kommt automatisch/.test(einkaufNaechsterSchritt(feld, grund));
}

export function produktSucheTreffer(eintrag, q) {
  if (!q) return true;
  const n = q.trim().toLowerCase();
  if (!n) return true;
  const skus = (eintrag.varianten || []).map(v => v.sku).filter(Boolean).join(' ');
  return [eintrag.titel, eintrag.handle, skus].some(v => String(v ?? '').toLowerCase().includes(n));
}

/**
 * Baut je Produkt (Handle) eine Arbeitslisten-Zeile aus dem Einkauf-Dry-Run
 * (plan.json, Dimension: Titel/Gruppe/Varianten je gid) und dem frischeren
 * Klaerungslauf (offen.json, Feld+Grund je gid - das ist die tatsaechlich
 * noch offene Menge, plan.json selbst ist ein aelterer Zwischenstand).
 */
/**
 * Dieselben Zeilen wie Einkauf-Dry-Run (plan.json) und Klaerungslauf
 * (offen.json), aber aus dem Lexikon-Export, den der Sync-Dienst laufend
 * erneuert. Die beiden Septemberdateien wurden nie wieder erzeugt: der
 * Reiter meldete am 2026-10-12 "0 von 509 vollstaendig" und Luecken, die
 * laengst geschlossen waren, und kannte die 2.700 spaeter angelegten
 * Produkte nicht.
 *
 * Blockierend bleibt, was eine Bestellung verhindert (Lieferant,
 * Artikelnummer, Bestelleinheit). Eine Bestellbezeichnung des Lieferanten
 * ersetzt die Artikelnummer (Teppich nach Mass direkt vom Hersteller).
 * Nachtragen: Lieferanten-Produktseite, Farbnummer (nur bei Farbvarianten)
 * und Lieferanten-Produktname. Kollektion und Hersteller halten keine
 * Bestellung auf und werden hier nicht gezaehlt. Muster, Dienstleistungen,
 * Testprodukte und Sonderposten aus eigenem Bestand gehoeren nicht dazu.
 */
export function produktstatusAusLexikon(produkte = []) {
  const planRows = [];
  const offenRows = [];
  for (const p of produkte) {
    const handle = String(p?.handle ?? '');
    if (!handle || handle.startsWith('muster-') || handle.startsWith('test-') || /-sonderposten$/.test(handle)) continue;
    if (p.produktgruppe === 'Musterservice' || p.produktgruppe === 'Service') continue;
    for (const v of p.varianten || []) {
      if (v.original || !v.id) continue;
      const titel = String(v.titel ?? '');
      planRows.push({
        gid: v.id, handle, product_title: p.titel || handle, sku: v.sku || null, gruppe: p.produktgruppe || 'Unbekannt',
        // istStrukturellOffenerFall erkennt Wunschmass am Titel.
        variant_title: v.wunschmass && !/wunschma/i.test(titel) ? `${titel} (Wunschmaß)` : titel,
      });
      const e = v.einkauf || {};
      const offen = (field, reason) => offenRows.push({ gid: v.id, field, reason });
      if (!e.lieferant) offen('lieferant', 'Lieferant nicht hinterlegt');
      if (!e.artikelnummer && !e.produktname) offen('artikelnummer', e.lieferant ? 'Artikelnummer nicht hinterlegt' : 'Lieferant unklar');
      if (!e.bestelleinheit) offen('bestelleinheit', 'Bestelleinheit nicht hinterlegt');
      if (v.farbe && !e.farbnummer) offen('farbnummer', e.lieferant ? 'Farbnummer nicht hinterlegt' : 'Lieferant unklar');
      if (!e.url) offen('lieferant_url', 'Lieferanten-Produktseite nicht hinterlegt');
      if (!e.produktname) offen('lieferant_produktname', 'Lieferanten-Produktname nicht hinterlegt');
    }
  }
  return { planRows, offenRows };
}

export function produktstatusAufbauen(planRows, offenRows) {
  const dim = new Map(planRows.map(r => [r.gid, r]));
  const produkte = new Map();
  for (const r of planRows) {
    if (produkte.has(r.handle)) {
      produkte.get(r.handle).varianten.push({ gid: r.gid, sku: r.sku, variante: r.variant_title });
      continue;
    }
    produkte.set(r.handle, {
      handle: r.handle,
      titel: r.product_title,
      gruppe: r.gruppe || 'Unbekannt',
      varianten: [{ gid: r.gid, sku: r.sku, variante: r.variant_title }],
      offeneFelderRoh: new Map(), // feld -> {grund, varianten:Set}
    });
  }

  for (const o of offenRows) {
    const dr = dim.get(o.gid);
    if (!dr) continue; // Variante nicht (mehr) im Dry-Run-Plan - kann verwaist sein, wird nicht erfunden
    if (istStrukturellOffenerFall(o.field, dr.gruppe, dr.variant_title)) continue; // keine Aufgabe, siehe Kommentar oben
    const p = produkte.get(dr.handle);
    if (!p) continue;
    const bestehend = p.offeneFelderRoh.get(o.field);
    if (bestehend) bestehend.varianten.add(o.gid);
    else p.offeneFelderRoh.set(o.field, { grund: o.reason, varianten: new Set([o.gid]) });
  }

  const eintraege = [];
  for (const p of produkte.values()) {
    let offeneFelder = [...p.offeneFelderRoh.entries()].map(([feld, info]) => ({
      feld,
      klartext: einkaufFeldKlartext(feld),
      blockierend: einkaufFeldBlockierend(feld),
      grund: info.grund || 'kein Grund hinterlegt',
      naechsterSchritt: einkaufNaechsterSchritt(feld, info.grund),
      handarbeit: einkaufBrauchtHandarbeit(feld, info.grund),
      variantenBetroffen: info.varianten.size,
    }));
    // Kaskade: ist der Lieferant selbst offen, sind Artikel-/Farbnummer nur
    // eine Folge davon - nicht als eigene Handlungspunkte doppeln.
    if (offeneFelder.some(f => f.feld === 'lieferant' || f.feld === 'lieferant/artikelnummer')) {
      offeneFelder = offeneFelder.filter(f => !/Lieferant unklar/i.test(f.grund) || f.feld === 'lieferant' || f.feld === 'lieferant/artikelnummer');
    }
    offeneFelder.sort((a, b) => (b.blockierend - a.blockierend) || (b.handarbeit - a.handarbeit));

    const blockierendeFelder = offeneFelder.filter(f => f.blockierend);
    const handarbeitFelder = offeneFelder.filter(f => f.handarbeit);
    const vollstaendig = offeneFelder.length === 0;
    const status = vollstaendig ? 'vollstaendig' : handarbeitFelder.length ? 'handarbeit' : 'automatisch';

    eintraege.push({
      handle: p.handle,
      titel: p.titel,
      gruppe: p.gruppe,
      variantenAnzahl: p.varianten.length,
      varianten: p.varianten,
      vollstaendig,
      status,
      blockiertBestellung: blockierendeFelder.length > 0,
      offeneFelder,
      dringlichkeit: (blockierendeFelder.length * 1000) + (handarbeitFelder.length * 10) + offeneFelder.length,
    });
  }
  return eintraege;
}

