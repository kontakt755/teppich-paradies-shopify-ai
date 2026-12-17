// Ordnet die Fahrten eines Tages (aus fahrten.mjs `auswerten`) Auftraegen zu. Reine Rechnung ohne Netz und ohne Dateien.
// Zuordnung nach Zielort der Fahrt, nie geraten: zwei gleich nahe Einsaetze ergeben "unklar".
// Bewusst ohne "Vor-Ort-Zeit je Auftrag": bei kleinen Teams ist sie Leistungskontrolle (Plan, Abschnitt 5, Punkt 5).
import { abstandM } from './fahrten.mjs';

/** Ein Ziel gilt als am Einsatzort, wenn es hoechstens so weit von der Einsatzadresse liegt. */
export const EINSATZ_RADIUS_M = 250;
/** Zeitpuffer um das Terminfenster eines Einsatzes. */
export const FENSTER_PUFFER_SEK = 2 * 3600;
/** Zwei Einsaetze, deren Abstaende zum Ziel weniger als so viel auseinander liegen, sind nicht zu unterscheiden. */
export const GLEICHSTAND_M = 25;

const sek = iso => Date.parse(iso) / 1000;
const rund = x => Number(x.toFixed(2));
const leer = () => ({ km: 0, fahrzeitMin: 0, fahrten: 0 });
const addiere = (z, f) => { z.km = rund(z.km + f.km); z.fahrzeitMin = rund(z.fahrzeitMin + f.fahrzeitMin); z.fahrten += 1; };

/**
 * @param {object[]} fahrten  `auswerten(...).fahrten` (von, bis, km, fahrzeitMin, ziel {lat,lng})
 * @param {{id:string,lat:number,lng:number,von:string,bis:string}[]} einsaetze  Termin als ISO-Zeit
 * @param {{name:string,art:'laden'|'lager'|'lieferant'|'tankstelle'|'privat',lat:number,lng:number,radiusM?:number}[]} festeOrte
 * Rueckfahrt zu Laden/Lager nach dem letzten Einsatz des Tages gehoert dem letzten Auftrag; Fahrten zu
 * Lieferant/Tankstelle zaehlen als Betrieb, nicht als Leerfahrt. Alles andere ohne Bezug ist Leerfahrt.
 */
export function zuordnen(fahrten, einsaetze, festeOrte = []) {
  const ergebnis = { proAuftrag: {}, betrieb: leer(), leer: { ...leer(), liste: [] }, privat: leer(), unklar: [] };
  const sortiert = [...fahrten].sort((a, b) => sek(a.von) - sek(b.von));
  let letzterAuftrag = null;

  for (const f of sortiert) {
    const ende = sek(f.bis);
    const kandidaten = einsaetze
      .filter(e => ende >= sek(e.von) - FENSTER_PUFFER_SEK && ende <= sek(e.bis) + FENSTER_PUFFER_SEK)
      .map(e => ({ e, m: abstandM(f.ziel, e) }))
      .filter(k => k.m <= EINSATZ_RADIUS_M)
      .sort((a, b) => a.m - b.m);

    if (kandidaten.length > 1 && kandidaten[1].m - kandidaten[0].m < GLEICHSTAND_M) {
      ergebnis.unklar.push({ von: f.von, bis: f.bis, km: f.km, kandidaten: kandidaten.map(k => k.e.id) });
      continue;
    }
    if (kandidaten.length) {
      const id = kandidaten[0].e.id;
      addiere(ergebnis.proAuftrag[id] ??= leer(), f);
      letzterAuftrag = id;
      continue;
    }
    const ort = festeOrte.find(o => abstandM(f.ziel, o) <= (o.radiusM ?? EINSATZ_RADIUS_M));
    if (ort?.art === 'privat') addiere(ergebnis.privat, f);
    else if (ort && (ort.art === 'laden' || ort.art === 'lager') && letzterAuftrag) addiere(ergebnis.proAuftrag[letzterAuftrag], f);
    else if (ort) addiere(ergebnis.betrieb, f);
    else { addiere(ergebnis.leer, f); ergebnis.leer.liste.push({ von: f.von, bis: f.bis, km: f.km }); }
  }
  return ergebnis;
}
