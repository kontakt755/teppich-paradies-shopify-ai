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
- Codex-Review Runde 1 (3 P1, 2 P2, 1 P3) behoben: ein Avis zählt nur mit Sendungsnummer; ein Stopp gleich welcher
  Belegart (Teillieferung, Storno, Sammelbeleg) und ein ungelesenes oder unlesbares PDF halten die stille Buchung an;
  auch Lieferschein-PDFs werden gelesen; Shopify-Fehler zählen als „Shopify offen“; nach der Obergrenze läuft der
  Dienst weiter; still Abgehaktes zählt auch ohne Rechnungsvermerk.
- Codex-Review Runde 2 (5 P1) behoben: Versandmeldungen, die erst ankündigen, buchen nicht; ein Avis mit Teillieferung
  sperrt auch ohne Sendungsnummer; ein ungelesenes PDF irgendeines Belegs der Position sperrt; still gebucht wird nur
  mit geprüfter Menge (Belegzeile zur Position mit mindestens der bestellten Menge); Lesbarkeit je PDF-Anhang.
  Folge: Mit dem Stand vom 04.12. würde nichts still gebucht (keine Belegzeile mit geprüfter Menge) – die drei
  Hinweise „vermutlich versendet“ bleiben beim Klick.
- Entscheidung des Benutzers (04.12.2026, „Locker mergen“): Merge trotz vier offener P1 der dritten Codex-Runde, scharf,
  ohne Mengen- und PDF-Prüfung. Die strenge Fassung bleibt als Schalter `stillStreng`. Offene P1: Zukunftsavis mit
  Sendungsnummer, Avis ohne Nummer überspringt PDF-/Mengenprüfung, Teilmenge auf der Rechnung neben vollem
  Lieferschein, Mengenvergleich ohne Einheiten.
