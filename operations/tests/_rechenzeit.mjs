/**
 * Rechenzeit statt Wanduhr fuer Tests, die quadratisches Verhalten ausschliessen.
 *
 * Anlass (24.12.2026): Ein Lauf mit rund 0,1 s Rechenzeit brauchte auf dem ausgelasteten Rechner 3135 ms Wanduhr. Der Test
 * wurde rot, und der Nachzieh-Dienst sperrte einen gesunden Stand. Die CPU-Zeit zaehlt das Warten auf einen freien Kern
 * nicht mit, ein quadratischer Rueckfall verbraucht sie aber voll: Die Grenzen bleiben deshalb unveraendert.
 *
 * Nur fuer reine Berechnungen. Wer auf Zeitgeber, Netz oder Kindprozesse wartet, verbraucht dabei keine Rechenzeit.
 */
export function rechenzeitMs(berechnung) {
  const vorher = process.cpuUsage();
  const ergebnis = berechnung();
  if (typeof ergebnis?.then === 'function') throw new TypeError('rechenzeitMs misst nur synchrone Berechnungen');
  const { user, system } = process.cpuUsage(vorher);
  return (user + system) / 1000;
}
