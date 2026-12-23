/**
 * Arbeit an der Packstation fuer Menuezahl "Packstation", Reiterzahl und Kachel "Muster packen" auf "Heute" -
 * eine Regel an einer Stelle. Gezaehlt werden Umschlaege je Reiter (lib/muster-packen.mjs, reiterVon):
 *   packen     packbereit
 *   schneiden  Restposten-Muster, die wir selbst von der Rolle schneiden (Inhaber 2026-12-01: Restposten liegen
 *              im Laden, ihr Muster wird nie beim Hersteller bestellt; vorhandener Restposten heisst nicht gepackt)
 * Nicht gezaehlt: "zu klaeren" und "wartet auf Ware" - dort kann der Packplatz nichts tun. Bis 23.12.2026 zaehlte das
 * Menue alle offenen (3 bei 0 packbereit), im ersten Entwurf nur "packbereit" und verschwieg damit das Schneiden.
 * @param {object|undefined} d  kunden.musterPacken (/api/kunden/muster-packen)
 * @returns {{packen:number, schneiden:number, gesamt:number, bereich:string, text:string}|null} null = nicht geladen
 */
export function packArbeit(d) {
  if (!d?.verfuegbar) return null;
  const packen = d.zahlen?.packen ?? 0;
  const schneiden = d.zahlen?.schneiden ?? 0;
  const bereich = packen && schneiden ? 'offen' : schneiden ? 'schneiden' : 'packen';
  const text = packen && schneiden ? `${packen} zu packen, ${schneiden} noch zu schneiden`
    : schneiden ? 'Umschläge, Muster noch von der Rolle schneiden' : 'Umschläge packbereit';
  return { packen, schneiden, gesamt: packen + schneiden, bereich, text };
}
