/**
 * Takt-Reihe des Control Centers: die regelmaessigen Laeufe des Dienstes einzeln, mit Luft fuer Anfragen dazwischen.
 *
 * Der Dienst rechnet seine Takte (Belegvermerke, Versand, Abhaken, Auskunft ...) im selben Thread, der auch die
 * Seiten ausliefert. Neun davon haengen am selben Minutentakt; Node arbeitet faellige Zeitgeber gleicher Dauer
 * hintereinander ab, ohne dazwischen eine einzige Anfrage anzunehmen. Am 22.12.2026 (Rechner ueberlastet, jeder
 * Lauf zehnmal so langsam) antwortete der Dienst deshalb minutenlang gar nicht, obwohl er lauschte.
 *
 * Die Reihe startet je Durchgang der Ereignisschleife genau EINEN Lauf (setImmediate): dazwischen kommen alle
 * wartenden Anfragen dran. Ein Lauf, der schon wartet, wird nicht ein zweites Mal eingereiht - unter Last staut
 * sich so nichts auf. Auf das Ende eines asynchronen Laufs wird NICHT gewartet (ein haengender Postfach-Abruf
 * hielte sonst alle anderen Takte an); gegen Doppelstart sichern sich die Laeufe wie bisher selbst.
 */

/**
 * @param {{ melde?: (fehler: unknown) => void, weiter?: (fn: () => void) => void }} [opt]
 *   melde: bekommt, was ein Lauf synchron wirft (die Reihe laeuft weiter). weiter: Planer, in Tests ersetzbar.
 * @returns {{ einreihen: (lauf: () => unknown) => (() => void), wartend: () => number }}
 */
export function createTaktReihe({ melde = () => {}, weiter = fn => setImmediate(fn) } = {}) {
  const schlange = [];
  const wartet = new Set();
  let geplant = false;

  function naechster() {
    geplant = false;
    const lauf = schlange.shift();
    if (!lauf) return;
    wartet.delete(lauf);
    if (schlange.length) plane();
    try {
      const ergebnis = lauf();
      // Abgelehnte Zusage eines Laufs ohne eigenes catch: melden statt "unbehandelte Ablehnung".
      if (ergebnis && typeof ergebnis.catch === 'function') ergebnis.catch(melde);
    } catch (e) { melde(e); }
  }

  function plane() {
    if (geplant) return;
    geplant = true;
    weiter(naechster);
  }

  return {
    /** Macht aus einem Lauf einen Ausloeser fuer setInterval/setTimeout/watchFile: reiht ein statt sofort zu rechnen. */
    einreihen(lauf) {
      return () => {
        if (wartet.has(lauf)) return;
        wartet.add(lauf);
        schlange.push(lauf);
        plane();
      };
    },
    wartend: () => schlange.length,
  };
}
