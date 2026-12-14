/**
 * Buchhaltungsmappe eines Monats (Benutzer 12.12.2026): alle Rechnungen mit Rechnungsdatum im Monat,
 * zuerst die mit Abbuchung in der Reihenfolge des Kontoauszugs, danach die ohne Abbuchung, zum Schluss
 * Berichte (Auszahlungen, Abrechnungen). Fehlt das Rechnungsdatum, zaehlt der Mail-Eingang im eigenen
 * Archivmonat. Reine Planung ohne Dateien; das Skript baut daraus das PDF.
 */

/** Rechnungsdatum im Monat? Ohne Rechnungsdatum: Eingangstag, aber nur im eigenen Archivmonat. */
export function imMonat(b, monat, archivMonat) {
  if (b.rechnungsdatum) return String(b.rechnungsdatum).startsWith(monat);
  return archivMonat === monat && String(b.tag || '').startsWith(monat);
}

/**
 * @param jeMonat [{ monat: 'JJJJ-MM', belege }] Archivmonate (Vormonat, Monat, Folgemonat)
 * @param buchungen zugeordnet (beleg/sammel) und markiert (ohnePflicht)
 */
export function mappePlanen({ jeMonat, buchungen, monat }) {
  const gesehen = new Set();
  const rechnungen = [];
  const berichte = [];
  for (const { monat: am, belege } of jeMonat) {
    for (const b of belege || []) {
      if (b.nichtMehrGefunden || b.dublette || gesehen.has(b.sha256 || b.datei)) continue;
      if (b.rolle === 'rechnung' && imMonat(b, monat, am)) { gesehen.add(b.sha256 || b.datei); rechnungen.push({ ...b, datumAusMail: !b.rechnungsdatum }); }
      else if (b.rolle === 'beilage' && am === monat) { gesehen.add(b.sha256 || b.datei); berichte.push(b); }
    }
  }
  // Nur plausible Abbuchungen (der Bankabgleich ordnet auch schwach zu): nicht mehr als 7 Tage vor dem
  // Rechnungsdatum (45 Tage vor dem Maildatum, wenn es fehlt), und bei Einzelzuordnung der Rechnungsbetrag oder hoechstens 5 % Skonto darunter.
  const datumVon = new Map(rechnungen.map(b => [b.datei, b]));
  const plausibel = (x, b, sammel) => {
    if (!b) return true;
    const d = String(b.rechnungsdatum || b.tag || '');
    // Ohne Rechnungsdatum ist das Maildatum nur ein Naeherungswert (Rechnung kommt oft spaeter per Mail): 45 Tage.
    const vorlauf = b.rechnungsdatum ? 7 : 45;
    if (d && x.datum < new Date(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) - vorlauf * 86_400_000).toISOString().slice(0, 10)) return false;
    if (sammel || b.brutto === null || b.brutto === undefined) return true;
    const ab = Math.round(-x.betrag * 100);
    const br = Math.round(b.brutto * 100);
    return br > 0 && ab <= br && ab >= Math.floor(br * 0.95);
  };
  const abbuchung = new Map();
  for (const x of buchungen) {
    if (!(x.betrag < 0)) continue;
    const dateien = x.beleg ? [x.beleg.datei] : (x.sammel || []).map(s => s.datei);
    for (const d of dateien) {
      if (!plausibel(x, datumVon.get(d), !x.beleg)) continue;
      if (!abbuchung.has(d) || abbuchung.get(d).datum > x.datum) abbuchung.set(d, { datum: x.datum, betrag: x.betrag, name: x.name, sammel: !x.beleg });
    }
  }
  // Abbuchung im Monat, deren Zuordnung nicht plausibel war: gilt als ohne Beleg.
  const gedeckt = x => (x.beleg ? abbuchung.get(x.beleg.datei)?.datum === x.datum || !datumVon.has(x.beleg.datei) : Boolean(x.sammel));
  const nach = (a, b) => String(a.anbieter).localeCompare(String(b.anbieter), 'de') || String(a.rechnungsdatum || a.tag).localeCompare(String(b.rechnungsdatum || b.tag)) || String(a.datei).localeCompare(String(b.datei));
  const mit = rechnungen.filter(b => abbuchung.has(b.datei)).map(b => ({ ...b, abbuchung: abbuchung.get(b.datei) }))
    .sort((a, b) => a.abbuchung.datum.localeCompare(b.abbuchung.datum) || a.abbuchung.betrag - b.abbuchung.betrag || nach(a, b));
  const ohne = rechnungen.filter(b => !abbuchung.has(b.datei)).sort(nach);
  const imMonatAus = buchungen.filter(x => x.betrag < 0 && String(x.datum).startsWith(monat));
  return {
    monat, mitAbbuchung: mit, ohneAbbuchung: ohne, berichte: berichte.sort(nach),
    fehlend: imMonatAus.filter(x => !gedeckt(x) && !x.ohnePflicht),
    ohnePflicht: imMonatAus.filter(x => !gedeckt(x) && x.ohnePflicht),
    zahlen: { rechnungen: rechnungen.length, mitAbbuchung: mit.length, ohneAbbuchung: ohne.length, berichte: berichte.length, datumAusMail: rechnungen.filter(b => b.datumAusMail).length },
  };
}
