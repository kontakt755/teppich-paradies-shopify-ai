/**
 * Technische Stoerungen auf "Heute" (w-506, Masterplan 2027: eine Tagesuebersicht ohne Doppelmeldungen).
 *
 * Faellt am Mac mini etwas aus, werden meist mehrere Meldungen gleichzeitig rot: Mac-Dienst gestoert,
 * Sicherung verpasst, Daten nicht aktuell - eine Ursache, drei rote Zeilen, die die Warenkunden nach
 * unten schieben. Ab zwei Stoerungen steht deshalb eine Zeile "Technik: N Stoerungen" da, die alle
 * nennt; Einzelheiten zeigt die Shop-Kontrolle. Eine einzelne Stoerung bleibt, wie sie ist.
 *
 * Dazu die Betriebsmeldungen, die bis 03.12. nur unter Insights standen und auf "Heute" als
 * "Datenquelle veraltet" mitgezaehlt wurden: Dashboard-Update haengt, Claude-Gedaechtnis nicht
 * hochgeladen. Sie sind gelb - es geht nichts verloren -, rot wird die Zeile nur mit einer roten Stoerung.
 *
 * Reine Funktionen ohne DOM (Tests: tests/stoerungen.test.mjs).
 */
// lib/ bleibt ohne kern/-Import (laeuft auch im Server).
const plural = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

/** Arten der To-dos, die eine technische Stoerung am Mac oder im Betrieb melden (lib/todos.mjs, lib/datenstand.mjs). */
export const STOERUNG_ARTEN = Object.freeze(['routinen', 'shopwache', 'tailscale', 'speicher', 'sicherung', 'datenstand', 'betrieb']);

/** Klartext je Art eines haengenden Dashboard-Updates (operations/scripts/betrieb-nachziehen.mjs). */
export const NACHZIEHEN_ART = Object.freeze({
  konflikt: 'die neue Version passt nicht zum laufenden Stand',
  probe: 'die Prüfung der neuen Version ist fehlgeschlagen',
  neustart: 'nach dem Update startete ein Dienst nicht, der bisherige Stand läuft wieder',
  ausfall: 'nach dem Update startete ein Dienst nicht, auch der bisherige Stand antwortet nicht',
  arbeitskopie: 'im Dienst-Ordner liegen eigene Änderungen',
  zweig: 'der Dienst-Ordner steht auf dem falschen Stand',
  fehler: 'unerwarteter Fehler',
});

/**
 * To-dos aus dem Betriebszustand (/api/einkauf/aktualisierung -> betrieb). "wartet" ist der
 * Normalfall beim Buendeln und meldet nichts; "unbekannt" heisst nie eingerichtet (anderer Rechner).
 * @param {object|null|undefined} betrieb  { nachziehen?: {status, art}, gedaechtnis?: {status, ungepusht} }
 */
export function betriebTodos(betrieb) {
  const todos = [];
  const n = betrieb?.nachziehen;
  if (n && (n.status === 'fehler' || n.status === 'alt')) {
    todos.push({
      id: 'betrieb:nachziehen', art: 'betrieb', bereich: 'website', ton: 'warn', alterTage: null,
      titel: n.status === 'fehler' ? `Dashboard-Update hängt: ${NACHZIEHEN_ART[n.art] || NACHZIEHEN_ART.fehler}` : 'Automatische Dashboard-Updates laufen nicht',
      kontext: 'Das Dashboard läuft auf dem bisherigen Stand weiter. Claude im Chat Bescheid geben: „Dashboard-Update hängt“.',
      knopf: { text: 'Ansehen', href: '#/insights' },
    });
  }
  const g = betrieb?.gedaechtnis;
  if (g && g.status && g.status !== 'ok') {
    todos.push({
      id: 'betrieb:gedaechtnis', art: 'betrieb', bereich: 'website', ton: 'warn', alterTage: null,
      titel: g.status === 'fehler' ? 'Claude-Gedächtnis: Stand nicht lesbar'
        : g.status === 'gesperrt' ? 'Claude-Gedächtnis: Abgleich blockiert' : 'Claude-Gedächtnis nicht hochgeladen',
      kontext: `${g.ungepusht ? `${plural(g.ungepusht, 'Stand liegt', 'Stände liegen')} nur auf diesem Mac. ` : ''}Claude im Chat Bescheid geben: „Gedächtnis hochladen“.`,
      knopf: { text: 'Ansehen', href: '#/insights' },
    });
  }
  return todos;
}

const istStoerung = t => t && STOERUNG_ARTEN.includes(t.art);

/**
 * Fasst ab zwei Stoerungen alle zu einer Zeile zusammen; sie steht an der Stelle der ersten.
 * `teilIds` behaelt die IDs der Einzelmeldungen - daran haengt "neu seit gestern" (heute/rotstand.mjs).
 * @param {object[]} todos  sortierte To-dos (rot zuerst)
 * @returns {object[]}
 */
export function buendleStoerungen(todos) {
  const liste = todos || [];
  const teile = liste.filter(istStoerung);
  if (teile.length < 2) return liste;
  const rot = teile.filter(t => t.ton === 'crit');
  const fuehrend = rot[0] || teile[0];
  const alter = teile.map(t => t.alterTage).filter(Number.isFinite);
  const buendel = {
    id: 'stoerungen', art: 'stoerungen', bereich: 'website', ton: rot.length ? 'crit' : 'warn',
    alterTage: alter.length ? Math.max(...alter) : null,
    titel: `Technik: ${teile.length} Störungen${rot.length && rot.length < teile.length ? `, davon ${rot.length} rot` : ''}`,
    // Rote zuerst: sie bestimmen, ob die Zeile unter "Probleme" steht.
    kontext: [...rot, ...teile.filter(t => t.ton !== 'crit')].map(t => t.titel).join(' · '),
    knopf: fuehrend.knopf,
    teilIds: teile.map(t => t.id),
  };
  const erste = liste.indexOf(teile[0]);
  return liste.flatMap((t, i) => (i === erste ? [buendel] : istStoerung(t) ? [] : [t]));
}
