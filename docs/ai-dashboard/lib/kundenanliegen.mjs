/**
 * Zeile "Kundenanliegen" auf "Heute" (23.12.2026): was ein Kunde von uns erwartet, als Zahlen mit Sprung in die
 * Liste. Seit der Block "Probleme" weg ist (Inhaber 08.12.), standen Rueckrufe, Stornos und gesperrte Muster nur
 * hinter "Weitere Bereiche" - Mitarbeiter landen auf der Shop-Uebersicht und sahen sie nicht.
 *
 * Keine eigene Regel: Rueckrufe zaehlt rueckrufFaellig (wie Laden und Heute-Liste), Stornos die
 * Bestellungen mit offener Storno-Abweichung und die Storno-Mails ohne Bestellung (lib/lieferbelege.mjs), gesperrte Muster die To-dos "muster_gesperrt" (lib/todos.mjs),
 * Verlegeanfragen die offenen Service-Anfragen mit Status "neu" (serviceOffen) - nur als eine Zahl.
 * Eine Quelle, die noch laedt oder fehlt, ist `null`: dann steht dort nichts statt einer erfundenen 0.
 */
import { rueckrufFaellig, alsTag } from './todos.mjs';
import { serviceOffen } from './serviceanfragen.mjs';
import { stornosOhneBestellung } from './lieferbelege.mjs';

/**
 * Stornos zeigt nur die Bestellliste (rote Ampel "Storno vom Lieferanten"); der Reiter "Belege" ist seit 08.12.2026 weg. Bei einer
 * Bestellung direkt zu ihr (bfilter=alle: auch abgehakt oder versandt), sonst in die Liste - Dringendes steht dort oben,
 * darueber der Abschnitt "Storno ohne Bestellung".
 */
function stornoLink(belege) {
  const namen = [...new Set((belege?.abweichungen || []).filter(a => a.art === 'storno').map(a => a.orderName))];
  return `#/kunden?tab=bestellungen${namen.length === 1 && namen[0] && !stornosOhneBestellung(belege).length ? `&bfilter=alle&bq=${encodeURIComponent(namen[0])}` : ''}`;
}

const mehrzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

/**
 * @param {object} q
 * @param {object|null} q.rueckrufe        /api/kunden/rueckrufe (verfuegbar, zeilen)
 * @param {object|null} q.belege           /api/einkauf/belege (verfuegbar, abweichungen); undefined = Rolle sieht sie nicht
 * @param {object[]|null} q.todos          abgeleitete To-dos der Sicht Laden (null = Bestellungen fehlen)
 * @param {object|null} q.serviceanfragen  /api/kunden/serviceanfragen (eintraege)
 */
export function kundenanliegen({ rueckrufe, belege, todos, serviceanfragen } = {}, { jetzt = new Date() } = {}) {
  const heute = alsTag(jetzt);
  const zahl = (geladen, f) => (geladen ? f() : null);
  return [
    { id: 'rueckrufe', ton: 'warn', href: '#/kunden?tab=rueckrufe', wort: n => mehrzahl(n, 'Rückruf', 'Rückrufe'),
      n: zahl(rueckrufe?.verfuegbar && !rueckrufe.fehler, () => (rueckrufe.zeilen || []).filter(r => rueckrufFaellig(r, heute)).length) },
    ...(belege === undefined ? [] : [{ id: 'storno', ton: 'crit', href: stornoLink(belege), wort: n => mehrzahl(n, 'Storno vom Lieferanten', 'Stornos vom Lieferanten'),
      n: zahl(belege?.verfuegbar && !belege.fehler, () => new Set((belege.abweichungen || []).filter(a => a.art === 'storno').map(a => a.orderId)).size + stornosOhneBestellung(belege).length) }]),
    { id: 'muster', ton: 'crit', href: '#/kunden?tab=muster&mpbereich=klaeren', wort: n => `${mehrzahl(n, 'Muster', 'Muster')} nicht lieferbar`,
      n: zahl(Array.isArray(todos), () => todos.filter(t => t.art === 'muster_gesperrt').length) },
    { id: 'anfragen', ton: 'warn', href: '#/kunden?tab=service', wort: n => mehrzahl(n, 'neue Verlegeanfrage', 'neue Verlegeanfragen'),
      n: zahl(Array.isArray(serviceanfragen?.eintraege) && !serviceanfragen.fehler, () => serviceanfragen.eintraege.filter(e => serviceOffen(e) && e.status === 'neu').length) },
  ];
}
