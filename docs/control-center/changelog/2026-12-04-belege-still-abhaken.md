## 2026-12-04 · Belege haken still ab (Stufe 3)

- **Geändert:** Auf Wunsch des Benutzers (04.12.2026: „still abhaken“, Auslöser Rechnung und Versandmeldung, mit
  Versandbuchung in Shopify) bucht der Dashboard-Dienst bestellte Ware selbst als „raus“, wenn eine Versandmeldung
  (Lieferschein/Avis) oder eine Rechnung am Versandtag sicher zugeordnet ist und das Lieferziel Kunde beim Bestellen
  vermerkt wurde. Weg wie im Versand-Dialog: lokaler Schritt, Shopify-Versand, Versandmail an den Kunden. Neuer
  Belegvermerk „Versandmeldung da“. Eigener Schalter `still` (ohne Eintrag trocken), Probelauf
  `npm run -s belege -- still`, höchstens fünf Buchungen je Lauf. Sekretär-Zeile nennt „x still abgehakt“.
- **Getestet:** Regel (`stillBuchung`: Lieferziel, Auslöser, „stimmt nicht“, gesperrt, Muster), Dienstlauf gegen eine
  Testablage (trocken bucht nichts, scharf einmal, zweiter Lauf nichts), Schalter, Messung; `npm run -s pruefen`.
- **Risiken/Annahmen:** Eine Rechnung ist kein Versandbeleg – „am Versandtag“ ist die Erfahrung des Teams für drei
  Hersteller. Eine verschickte Versandmail lässt sich nicht zurückholen. Ohne Sendungsnummer im Beleg geht die Mail
  ohne Sendungsverfolgung raus. Ware zu uns, zum Kettler oder ohne vermerktes Lieferziel wird nie still gebucht.
- **Nächste Stufe:** Messung ab 18.12.2026 auswerten (Werkbank), dann Auslöser je Lieferant nachschärfen.
