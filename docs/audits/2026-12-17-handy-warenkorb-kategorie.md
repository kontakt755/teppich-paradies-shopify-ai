# Handy-Warenkorb (#2996) und Kategorie Handy (#2999): Befund (17.12.2026)

Ergebnis: **Am Theme ist bei 390 px kein belegbarer Fehler zu finden, deshalb keine Theme-Änderung.** Die auffälligen Quoten sind zu einem großen Teil Messartefakte. Ein Umbau auf dieser Zahlenbasis wäre geraten.

## Was geprüft wurde

- Live-Shop, Playwright-WebKit 390 px (Safari-Engine), Warenkorb mit 1 Zeile (Alvento, 400 cm), Kategorie `/collections/teppichboden`. `scrollWidth == innerWidth` (kein Querscrollen), Testwarenkorb danach geleert.
- GA4 (Property 395238136, 17.11.–16.12.2026, Nutzer je Ereignis), Handy gegen Desktop.
- Bilder: `docs/audits/2026-12-17-handy-warenkorb/` (Warenkorb, Kategorie, Produktseite).

## Warenkorb 390 px (#2996)

- Feste Leiste „Gesamtbetrag / Zur Kasse“ unten, nichts verdeckt, Knopf rot, ca. 48 px hoch, Seite ohne Überlauf. Versandhinweis und Weihnachtspause stehen vor der Zeile, nicht dahinter.
- Sichtbar stört nur das Shopify-Cookie-Banner (oben, rund 135 px, vor Zustimmung); es ist nicht aus dem Theme steuerbar (Cookie-Zustimmung bleibt unberührt).
- GA4-Trichter, Nutzer: Handy 128 legen in den Warenkorb, 48 öffnen `view_cart`, 51 beginnen den Checkout, 42 kaufen (33 %). Desktop 50 / 19 / 39 / 37 (74 %). Das heißt: Die Lücke liegt nicht im Warenkorb selbst, sondern davor (Handy-Nutzer legen ein, ohne weiterzumachen; viele gehen ohne `view_cart` direkt in die Kasse). Die 45 % der Aufgabe (Warenkorb → Kasse) hängen davon ab, welche Ereignisse man zählt.
- Messartefakt: Bei Kettel- und Maßteppichen löst ein Klick mehrere `add_to_cart` aus (Teppich, Kettelservice, Formzuschlag) und die Menge steht in cm (Kettelservice über 24.000 „Stück“ am Handy). Das bläht Warenkorb-Ereignisse und drückt jede Quote „Kasse je Warenkorb“. Dazu Testsitzungen (#3009).

## Kategorie 390 px (#2999)

- Erster Bildschirm: Kopf, Suche, Titel, gekürzte Einleitung, zwei Auswahlfelder, „Boden-Finder“, „Filtern“; die erste Produktkarte beginnt bei ca. 612 von 844 px, also sichtbar. Karte mit Bild, Name, Preis ab, Farbfelder; kein Überlauf, Seitenhöhe 13.673 px.
- Karten haben keinen Warenkorb-Knopf; „Warenkorbquote der Kategorie-Einstiege“ misst also Sitzungen, die danach über die Produktseite einlegen. Die Produktseite am Handy führt über Farbe, Zuschnitt, Maße (Knopf erst bei ca. 1.330 px, anfangs gesperrt); das ist Absicht (Konfigurator), aber der längste Weg zum Warenkorb.
- Messung 25.11.–05.12. gegen 06.–16.12. (Bericht `2026-12-17-kategorie-handy-messung.md`): 4,4 % auf 1,4 %, aber 28 und 7 Warenkörbe, Saison (Black Friday gegen Vorweihnachten, Lieferpause ab 24.12.) und Testsitzungen nicht herausgerechnet.

## Empfehlung (nicht umgesetzt)

1. Erst die Messung säubern: `add_to_cart` nur für die Hauptposition zählen bzw. Nutzer statt Ereignisse; Testsitzungen kennzeichnen (#3009); ShopifyQL mit `human`-Filter gegen dieselben Fenster. Danach erst über Theme-Änderungen entscheiden.
2. Weg zum Warenkorb am Handy verkürzen (Produktseite, nicht Warenkorb): fester „In den Warenkorb“-Knopf unten, sobald Farbe und Zuschnitt gewählt sind (Geschmacks- und Layoutfrage, Paketrechner ist fertige Funktion: nur Darstellung).
3. Kompaktansicht auf weitere Kategorien erst nach sauberer Messung ausweiten (steht schon im Snippet-Kommentar).

Nichts an Preisen, SKUs, Checkout oder Theme geändert.
