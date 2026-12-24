/**
 * Buchhaltungsmappe eines Monats (Benutzer 12.12.2026): alle Rechnungen mit Rechnungsdatum im Monat,
 * zuerst die mit Abbuchung in der Reihenfolge des Kontoauszugs, danach die ohne Abbuchung, zum Schluss
 * Berichte (Auszahlungen, Abrechnungen). Fehlt das Rechnungsdatum, zaehlt der Mail-Eingang im eigenen
 * Archivmonat. Reine Planung ohne Dateien; das Skript baut daraus das PDF.
 */

/** AGB, Preislisten, Merkblaetter: kommen als Anhang einer Rechnungsmail, sind aber keine (14.12.2026). */
const KEINE_RECHNUNG = /(^|_)(AGB|Allgemeine_Gesch|Preisliste|Ergaenzungspreisliste|Preisaufschlag|Temporarer_Preisaufschlag|Merkblatt|Datenblatt|Widerruf)/i;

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
      if (b.rolle === 'rechnung' && KEINE_RECHNUNG.test(String(b.datei))) continue;
      if (b.rolle === 'rechnung' && imMonat(b, monat, am)) { gesehen.add(b.sha256 || b.datei); rechnungen.push({ ...b, datumAusMail: !b.rechnungsdatum }); }
      else if (b.rolle === 'beilage' && am === monat && !KEINE_RECHNUNG.test(String(b.datei))) { gesehen.add(b.sha256 || b.datei); berichte.push(b); }
    }
  }
  // Nur plausible Abbuchungen (der Bankabgleich ordnet auch schwach zu): nicht mehr als 7 Tage vor dem
  // Rechnungsdatum (45 Tage vor dem Maildatum, wenn es fehlt), und bei Einzelzuordnung der Rechnungsbetrag oder hoechstens 5 % Skonto darunter.
  const datumVon = new Map(rechnungen.map(b => [b.datei, b]));
  const plausibel = (x, b, sammel) => {
    // Feste Zuordnung von Hand (Teilzahlung, Fremdwaehrung) gilt ohne Betragspruefung.
    if (!b || x.beleg?.guete === 'fest') return true;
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

/**
 * Kontoauszug-Blaetter (Benutzer 14.12.2026): wie im Laden einsortiert – ein Blatt mit den Buchungen des
 * Monats in Auszugsreihenfolge (aelteste zuerst), darunter die Rechnungen zu seinen Abbuchungen. Jede
 * Abbuchung mit Rechnung bekommt eine laufende Nummer; dieselbe Nummer steht auf ihren Rechnungen.
 * Rechnungen, deren Abbuchung ausserhalb des Monats liegt, folgen danach (`nachgang`) mit weiteren Nummern.
 * @param buchungen alle Buchungen (zugeordnet, markiert), Reihenfolge wie im Export (neueste zuerst)
 * @param mitAbbuchung aus mappePlanen
 * @returns {{ blaetter: [{ blatt, zeilen: [{ x, status, nummer?, belege?, fremd? }] }], nachgang: [{ nummer, abbuchung, belege }] }}
 *   status: eingang | beleg | andererMonat | ohnePflicht | fehlt
 */
export function auszugBlaetter({ buchungen, mitAbbuchung, monat, proBlatt = 45, blattVon = null, vorrat = null }) {
  // vorrat (Map datei -> Beleg aus allen gelesenen Archivmonaten): eine Rechnung dieses Monats, die die
  // Zuordnung nur ueber die Buchung kennt, kommt mit hinter das Blatt; eine aus einem anderen Monat liegt
  // in dessen Mappe und wird nur vermerkt (`anderswo`, status andererMonat + erledigt). Dieselbe Plausibilitaet wie in mappePlanen: nicht mehr als 7 Tage vor
  // dem Rechnungsdatum bezahlt, Einzelzahlung hoechstens Rechnungsbetrag und hoechstens 5 % darunter.
  const passt = (x, b) => {
    if (!b) return false;
    if (x.beleg?.guete === 'fest') return true;
    const d = String(b.rechnungsdatum || b.tag || '').slice(0, 10);
    if (d && x.datum < new Date(Date.parse(`${d}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10)) return false;
    if (!x.beleg || b.brutto === null || b.brutto === undefined) return true;
    const ab = Math.round(-x.betrag * 100);
    const br = Math.round(b.brutto * 100);
    return br > 0 && ab <= br && ab >= Math.floor(br * 0.95);
  };
  const schluessel = (datum, betrag, name) => `${datum}|${Math.round(betrag * 100)}|${name}`;
  const jeAbbuchung = new Map();
  for (const r of mitAbbuchung) {
    const k = schluessel(r.abbuchung.datum, r.abbuchung.betrag, r.abbuchung.name);
    if (!jeAbbuchung.has(k)) jeAbbuchung.set(k, []);
    jeAbbuchung.get(k).push(r);
  }
  // Mit echtem Kontoauszug (blattVon liefert Datei und Seite): dessen Reihenfolge und Seiten; was
  // nicht auf einem Auszug steht, folgt als nachgebautes Blatt aus dem Export.
  const aufAuszug = blattVon ? buchungen.filter(x => blattVon(x)) : [];
  const rest = buchungen.map((x, i) => ({ x, i })).filter(({ x }) => !aufAuszug.includes(x) && String(x.datum).startsWith(monat))
    .sort((a, b) => String(a.x.datum).localeCompare(String(b.x.datum)) || b.i - a.i).map(e => e.x);
  const imMonat = [...aufAuszug, ...rest];
  const benutzt = new Set();
  let nummer = 0;
  const zeilen = imMonat.map((x) => {
    if (!(x.betrag < 0)) return { x, status: 'eingang' };
    const k = schluessel(x.datum, x.betrag, x.name);
    const belege = benutzt.has(k) ? [] : jeAbbuchung.get(k) || [];
    const verweis = x.beleg ? [x.beleg] : x.sammel || [];
    const offen = verweis.filter(s => !belege.some(b => b.datei === s.datei));
    const dazu = vorrat ? offen.map(s => vorrat.get(s.datei)).filter(b => passt(x, b)) : [];
    // Rechnung aus einem anderen Monat (Benutzer 14.12.2026): liegt in jener Mappe, hier nur vermerkt.
    const monatVon = b => String(b.rechnungsdatum || b.tag || '').slice(0, 7);
    const dazuMonat = dazu.filter(b => monatVon(b) === monat);
    const anderswo = dazu.filter(b => monatVon(b) !== monat);
    const fremd = offen.filter(s => !dazu.some(b => b.datei === s.datei));
    if (belege.length || dazuMonat.length) {
      benutzt.add(k);
      nummer += 1;
      return { x, status: 'beleg', nummer, belege: [...belege, ...dazuMonat], anderswo, fremd };
    }
    // Erledigt nur, wenn die Rechnungen dort den Betrag decken (hoechstens 5 % darunter) oder fest zugeordnet sind.
    const summe = anderswo.reduce((n, b) => n + (Number(b.brutto) || 0), 0);
    const deckt = x.beleg?.guete === 'fest' || anderswo.some(b => b.brutto == null) || summe >= -x.betrag * 0.95;
    if (anderswo.length && !fremd.length && deckt) return { x, status: 'andererMonat', erledigt: true, anderswo };
    if (anderswo.length && !fremd.length) { nummer += 1; return { x, status: 'andererMonat', nummer, anderswo, fremd: anderswo, teilsumme: summe }; }
    if (verweis.length) { nummer += 1; return { x, status: 'andererMonat', nummer, fremd: verweis }; }
    if (x.ohnePflicht) return { x, status: 'ohnePflicht' };
    nummer += 1;
    return { x, status: 'fehlt', nummer };
  });
  const blaetter = [];
  const ohne = [];
  for (const z of zeilen) {
    const k = blattVon ? blattVon(z.x) : null;
    if (!k) { ohne.push(z); continue; }
    const letztes = blaetter.at(-1);
    if (letztes && letztes.auszug === k) letztes.zeilen.push(z);
    else blaetter.push({ blatt: blaetter.length + 1, auszug: k, zeilen: [z] });
  }
  for (let i = 0; i < ohne.length; i += proBlatt) blaetter.push({ blatt: blaetter.length + 1, auszug: null, zeilen: ohne.slice(i, i + proBlatt) });
  const nachgang = [];
  for (const [k, belege] of jeAbbuchung) {
    if (benutzt.has(k)) continue;
    nummer += 1;
    nachgang.push({ nummer, abbuchung: belege[0].abbuchung, belege });
  }
  nachgang.sort((a, b) => a.abbuchung.datum.localeCompare(b.abbuchung.datum));
  return { blaetter, nachgang };
}

/**
 * Was auf den Blaettern noch fehlt - dieselbe Liste wie das Fehlblatt vorn in der Mappe:
 * kein Beleg, Rechnung passt nicht, nur ein Zahlungsavis dahinter, oder die Rechnungen decken deutlich weniger
 * als abgebucht (mehr als 5 % darunter). `zeile` ist die Originalzeile des Blatts, `auszug` ihre Auszugsseite.
 */
export function fehlendeZeilen(blaetter) {
  const nurAvis = z => z.status === 'beleg' && z.belege.every(b => /avis/i.test(String(b.datei)));
  const gedecktSumme = z => [...(z.belege || []), ...(z.anderswo || [])].reduce((n, b) => n + (Number(b.brutto) || 0), 0);
  const teil = z => z.status === 'beleg' && z.x.beleg?.guete !== 'fest' && (z.belege || []).every(b => b.brutto != null) && gedecktSumme(z) < -z.x.betrag * 0.95;
  return blaetter.flatMap(bl => bl.zeilen.map(zeile => ({ zeile, auszug: bl.auszug || null })))
    .filter(({ zeile: z }) => z.status === 'fehlt' || (z.status === 'andererMonat' && !z.erledigt) || nurAvis(z) || teil(z))
    .map(({ zeile: z, auszug }) => ({ ...z, zeile: z, auszug, avis: nurAvis(z), teil: teil(z) ? gedecktSumme(z) : null }));
}
