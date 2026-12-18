# Kleine Hauptbilder nach Verkäufen priorisiert (17.12.2026, nur lesend)

Quelle: Bulk-Export der Admin-API (nur Lesen) über alle aktiven Produkte (Hauptbild lange Kante < 1000 px) und alle Bestellungen seit 18.09.2026 (90 Tage; ohne Test und Storno). Maß: Zahl der Bestellpositionen mit dem Produkt. **Sitzungen sind nicht enthalten** (keine Abfrage per API; GA4 nötig).

- Produkte mit Hauptbild < 1000 px: **199** (Audit: 199)
- davon mit mindestens einer Bestellposition in 90 Tagen: **3**

## Top 30

| # | Handle | Typ | Hauptbild (px) | Positionen | Menge |
|--:|---|---|--:|--:|--:|
| 1 | `silikon-dichtstoff-dauerelastisch-310-ml` | Bauchemie | 500 | 5 | 15 |
| 2 | `vorwerk-pyrit-teppich-nach-mass` | Teppich nach Maß | 750 | 1 | 360 |
| 3 | `cocora-kokoslaeufer-fischgrat-nach-mass` | Läufer nach Maß | 800 | 1 | 295 |

Nächster Schritt: Quelle in höherer Auflösung holen (Skill `raumbilder-recherche`/Hersteller); gemusterte Ware nie per KI neu erzeugen. Nichts hochgeladen.

## Einschränkung

Nur 3 der 199 Produkte haben eine Bestellposition in 90 Tagen. Viele Positionen laufen über Musterprodukte (`muster-…`), die nicht dem Handle des Hauptprodukts entsprechen; die Zuordnung Muster → Hauptprodukt ist hier nicht gerechnet. Für eine belastbare Rangfolge fehlen Sitzungen (GA4) und diese Zuordnung. Bis dahin: Reihenfolge nach Kategorie-Umsatz statt nach Einzelprodukt.
