/**
 * Arbeit an der Packstation fuer Menuezahl "Packstation", Reiterzahl und Kachel "Muster packen" auf "Heute" -
 * eine Regel an einer Stelle. Gezaehlt wird jeder Umschlag einmal (lib/muster-packen.mjs, zahlen):
 *   packen     packbereit
 *   schneiden  Restposten-Muster, die wir selbst von der Rolle schneiden (Inhaber 2026-12-01: Restposten liegen
 *              im Laden, ihr Muster wird nie beim Hersteller bestellt; vorhandener Restposten heisst nicht gepackt)
 *   lager      weder noch, aber Muster liegen im eigenen Musterlager, z. B. beim Lieferanten bestellt und doch da
 *              (Inhaber 2026-12-15: "sowas muss immer oben stehen")
 * Nicht gezaehlt: "zu klaeren" und "wartet auf Ware" ohne Lagermuster. Bis 23.12.2026 zaehlte das Menue alle offenen
 * (3 bei 0 packbereit).
 * @param {object|undefined} d  kunden.musterPacken (/api/kunden/muster-packen)
 * @returns {{packen:number, schneiden:number, lager:number, gesamt:number, bereich:string, text:string}|null} null = nicht geladen
 */
export function packArbeit(d) {
  if (!d?.verfuegbar) return null;
  const { packen = 0, schneiden = 0, lager = 0 } = d.zahlen || {};
  const arten = [
    [packen, 'packen', 'zu packen', 'Umschläge packbereit'],
    [schneiden, 'schneiden', 'noch zu schneiden', 'Umschläge, Muster noch von der Rolle schneiden'],
    [lager, 'offen', 'mit Mustern im Lager', 'Umschläge, Muster schon im Lager'],   // eigener Reiter fehlt: in "Alle offenen" stehen sie oben
  ].filter(([n]) => n);
  const [, bereich, , allein] = arten[0] || [0, 'packen', '', 'Umschläge packbereit'];
  return { packen, schneiden, lager, gesamt: packen + schneiden + lager,
    bereich: arten.length > 1 ? 'offen' : bereich,
    text: arten.length > 1 ? arten.map(([n, , kurz]) => `${n} ${kurz}`).join(', ') : allein };
}
