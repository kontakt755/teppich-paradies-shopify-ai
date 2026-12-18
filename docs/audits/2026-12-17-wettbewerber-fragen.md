# Wettbewerber-Lücken: Fragen an den Inhaber (2026-12-17)

Zu `docs/audits/wettbewerber-luecken-2026-12.md`. Stand: nur Entwurf, nichts live, keine Fakten erfunden.
Je Lücke eine Frage mit Empfehlung und der fertigen Umsetzung nach der Antwort.

## Fragen

| # | Frage an den Inhaber | Empfehlung | Umsetzung nach Antwort (PR-fertig) |
|---|---|---|---|
| 1 | Soll eine unabhängige Bewertungsquelle mit Siegel (Trusted Shops o. ä.) gebucht werden? Welcher Anbieter, welche Kosten pro Monat sind recht? | Erst Punkt 2 starten (kostenlos, Judge.me läuft); Siegel danach, wenn Bewertungen fließen | Anbieter-Snippet `tp-`-Block im Kopf/Footer/Produkt, Zahl aus der App, `aggregateRating` nur mit echten Werten; `bewertung:guard`, 390/768/1440 px |
| 2 | Darf Judge.me nach Lieferung automatisch eine Bewertungsanfrage-Mail an Kunden senden? Wie viele Tage nach Zustellung, welcher Absendername? | Ja, 7 Tage nach Zustellung, Absender „Teppich Paradies“ | Einstellung in Judge.me (Admin, kein Theme-PR), Mailtext-Entwurf zur Sicht; danach Sterne-Anzeige per vorhandenem Block prüfen |
| 3 | Gibt es ein Zubehör-Bundle (Dämmung/Leisten) bei Hartboden, und zu welchem Preis/Rabatt? Welche Artikel gehören dazu? | Erst zeigen, ob Hartboden überhaupt Zubehör-Käufe hat (0 Bestellungen in 90 Tagen); sonst zurückstellen | Bundle-Produkt oder Rabattlogik nach Skill `preislogik`; Block auf `product.planken.json` |
| 4 | Soll Rechnung/Ratenzahlung als Zahlart angeboten werden? Welcher Anbieter, bis welchem Betrag? | Bei Paketware 2.000–8.000 € zuerst Klarna-Limit klären (#3117) | Zahlart im Shopify-Checkout (Admin), Hinweis „Zahlung auf Rechnung“ am Produkt/Footer als Theme-Text |
| 5 | Welche Rückgabe-Aussage darf am Produkt stehen („30 Tage Rückgaberecht“ o. Ä.)? Gilt sie auch für Zuschnitt/Maßware? | Wortlaut nur aus den eigenen AGB übernehmen; bei Maßware ausdrücklich ausnehmen | Zeile unter dem Kaufknopf als `tp-`-Block, Link auf Widerrufsseite; Rechtstext selbst bleibt unverändert |
| 8 | Soll es Rückruf-/Terminbuchung oder Live-Chat geben? Wer nimmt Anfragen an, in welchen Zeiten? | Rückrufformular (ohne Fremd-App) mit Zeiten aus den Öffnungszeiten | Formular-Block mit vorhandenem Kontaktformular; Zeiten aus dem Impressum |
| 9 | Seit wann gibt es Teppich Paradies (Gründungsjahr) und welche Erfahrung darf genannt werden? | Nur belegtes Jahr, Zeile „seit JJJJ“ auf der Startseite | Zeile in `tp-`-Vertrauensleiste der Startseite |
| 10 | Gibt es aktuell verlängerte Lieferzeiten bei Maßware, und wie lang genau? Bis wann gilt der Hinweis? | Hinweis nur mit Datum und Zeitraum; Großhändler pausiert ab 23.12.2026 (siehe Gedächtnis) | Hinweisband auf Maßprodukten, abschaltbar per Einstellung mit Enddatum |

## Lücke 6: Ratgeber Vinyl, Laminat, Parkett

Je Artikel (Beispiel: „Vinylboden verlegen“, „Laminat oder Vinyl?“, „Parkett pflegen“) werden belegte Angaben gebraucht, sonst wird nichts geschrieben:
- Lagenaufbau und Nutzungsklasse (Hersteller-Datenblatt, Lieferant-A-Daten)
- Eignung für Fußbodenheizung und Feuchträume (Herstellerangabe)
- Verlegeart (klicken, kleben, schwimmend) und nötiger Untergrund laut Hersteller
- Pflegehinweis des Herstellers
- Welche Produkte im Shop verlinkt werden sollen

Ohne diese Belege bleibt es bei der Liste; Texte entstehen erst, wenn die Quellen je Artikel genannt sind.

## Erledigt / nicht umsetzbar

- **7 FAQ am Produkt:** erledigt, FAQ-Abschnitte existieren (`sections/tp-teppichboden-faq.liquid`, `blocks/tp-mass-faq.liquid`). Weitere Antworttexte nur auf Fakten des Inhabers.
- **11 Verlegeanleitung/Datenblatt:** Herstellerdateien (PDF) je Hartbodenprodukt fehlen.
- **12 Raumplaner/AR:** nicht empfohlen (Aufwand zu groß, laut Audit).
