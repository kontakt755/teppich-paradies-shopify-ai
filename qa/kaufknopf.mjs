/**
 * Hauptknopf "In den Warenkorb" im Kaufbereich der Produktseite.
 *
 * Seit #3118 heisst der Knopf der klebenden Kaufleiste genauso. Steht der
 * Hauptknopf gerade ausserhalb des Bildes (am Handy nach der Flaecheneingabe),
 * ist die Leiste sichtbar und eine Suche ueber die ganze Seite findet zwei
 * Knoepfe. Der Deploy vom 22.12.2026 brach deshalb ab, obwohl der Kaufweg in
 * Ordnung war. Gesucht wird darum nur im Kaufbereich
 * (blocks/_product-details.liquid); gibt es dort mehrere oder keinen, scheitert
 * der Lauf weiterhin.
 */
export function hauptKaufknopf(page) {
  return page.getByTestId('product-information-details').getByRole('button', { name: 'In den Warenkorb', exact: true });
}
