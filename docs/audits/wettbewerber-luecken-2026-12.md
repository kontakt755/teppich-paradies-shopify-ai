# Wettbewerber-Lücken Dezember 2026

Stand 17.12.2026. Nur lesend erhoben (curl, Web, Trusted-Shops-Profile). Auftrag des Benutzers vom 09.12.: was bei uns fehlt und bei etablierten, hoch bewerteten Shops gut ankommt. Lieferanten nur als Pseudonym.

## Verglichen

| Shop | Bereich | Trusted Shops | Bewertungen seit |
|---|---|---|---|
| bodenverkauf.de | Vinyl/Parkett | 4,90 (2.772) | 2010 |
| laminatdepot.de | Laminat/Vinyl | 4,75 | 2021 (27 Filialen) |
| kibek.de | Teppichboden/Teppiche | 4,74 (Zahl schwankt je Seitenteil, 70–75 Tsd.) | 2015 |
| teppichscheune.de | Maßteppiche/Teppichboden | 4,79 (~17.900) | 2011 |
| tapeso.de | nur Markup-Vergleich | 4,56 (~36.000) | – |

Ausgeschieden wegen Bewertung: benuta (3,64), floordirekt (4,1), Parkettkaiser (2,9). Hinweis: „Was Kunden loben“ stammt aus den (teils KI-erzeugten) Zusammenfassungen der Trusted-Shops-Seiten, nicht aus gelesenen Einzeltexten; Zahlen sind Momentaufnahmen.

## Was Kunden dort belegt gut finden

Schnelle, verlässliche Lieferung; kompetente Telefon-/Ladenberatung; kostenlose Muster; einfache Retoure; Qualität; Preis-Leistung; bei Maßware passgenaues Ergebnis. Kritik überall: Speditionen/GLS, schlecht kommunizierte Lieferverzögerungen, Farbabweichung Foto/Ware.

## Wo wir schon vorn liegen (nicht zurückbauen)

- Strukturierte Daten vollständiger als alle fünf: ProductGroup mit Varianten, Offer, UnitPriceSpecification, MerchantReturnPolicy, OfferShippingDetails, FAQPage, ItemList, BreadcrumbList, Organization/LocalBusiness. Teppichscheune und laminatdepot haben gar kein JSON-LD.
- `aggregateRating` am Produkt steht schon im Code, wird aber bewusst nur aus Produktbewertungen der Bewertungs-App ausgegeben (Judge.me hat 0). Die 247 Google-Bewertungen gehören nicht ans Produkt (Google-Richtlinie, `docs/weiterentwicklung/bewertungen.md`).
- `SearchAction` fehlt bewusst (Google wertet sie seit 2024 nicht mehr aus); `priceValidUntil` bewusst nicht gesetzt (ein rollendes Datum wäre eine nicht gegebene Zusage).
- Kostenlose Muster, Maßrechner mit Live-Preis, Ratgeber (~27 Artikel), Telefon/WhatsApp, Laden vor Ort, Verlegeservice, 247 Google-Bewertungen: vorhanden.
- Seitengröße ähnlich oder kleiner als kibek/teppichscheune (Kategorie 0,8–1,25 MB vs. 1,4–2,4 MB).

## Lücken, priorisiert

Wirkung: H/M/N für Umsatz bzw. SEO/Ads. Aufwand: K/M/G. „Freigabe“ = darf nicht ohne Inhaber.

| # | Lücke | Beleg | Wirkung | Aufwand | Status |
|---|---|---|---|---|---|
| 1 | **Unabhängige Bewertungsquelle mit Siegel** (Trusted-Shops-Note samt Zahl in Kopf/Produkt/Footer); alle fünf Wettbewerber nennen sie früh. Uns bleibt nur die Google-Zahl; Judge.me 0 | alle Shops | H | M | **Freigabe** (kostenpflichtig) |
| 2 | **Produktbewertungen sammeln** (Judge.me läuft, 0 Bewertungen): Anfrage-Mail nach Lieferung, damit `aggregateRating` und Sterne in Google erscheinen. laminatdepot 27, teppichscheune 134, kibek je Produkt | laminatdepot, teppichscheune | H | K | Einstellung in Judge.me, Kundenmail → **Freigabe** |
| 3 | **Zubehör-Paket bei Hartboden** (Dämmung/Leisten gratis oder als Bundle) | laminatdepot | M | M | Preis/Rabatt → **Freigabe** |
| 4 | **Rechnung/Ratenzahlung** als Zahlart (nur Klarna, PayPal im Fuß) | bodenverkauf (Rechnung bis 2.500 €), laminatdepot (24 Monate) | M | M | Checkout → **Freigabe** |
| 5 | **Rückgabe/Widerruf sichtbar** am Produkt und im Kopf („30 Tage Rückgaberecht“ o. Ä.); bei uns nur Footer-Link | teppichscheune, kibek | M | K | Rechtstext → **Freigabe** |
| 6 | **Ratgeber für Vinyl, Laminat, Parkett** (Seite verspricht „Bodenbeläge“, ~27 Artikel fast nur Teppichboden/Ketteln). Hartboden hat in 90 Tagen 0 Bestellungen | Ist-Aufnahme, kaufverhalten-2026-12-11 | M | G | umsetzbar, braucht belegte Fachangaben je Artikel (Lieferant-A-Daten); als eigener Auftrag |
| 7 | **FAQ am Produkt** (Teppichboden, Vinyl, Parkett; nur Teppich nach Maß hat sie) | bodenverkauf (13 Fragen am Produkt) | M | M | umsetzbar über vorhandenen Block; Antworttexte sind Geschmacks-/Rechtsfrage → mit Frage bündeln |
| 8 | **Beratung ohne Hürde**: Termin-/Rückrufbuchung (teppichscheune), Live-Chat (laminatdepot). Wir: Telefon, WhatsApp, Formular | teppichscheune, laminatdepot | M | M | externe App/Dienst → **Freigabe** |
| 9 | **Gründungsjahr/„seit“ und Erfahrung** auf Startseite („50 Jahre“, „über 20 Jahre“ bei Wettbewerbern) | teppichscheune, bodenverkauf | M | K | Jahr fehlt im Repo, Inhaber muss es nennen |
| 10 | **Lieferverzug offen kommunizieren** (Hinweis „aktuell verlängerte Lieferzeit“ bei Maßware) | teppichscheune; Kritik an fehlender Info bei allen | M | K | Aussage zur Lieferzeit → mit Inhaber |
| 11 | Verlegeanleitung/Datenblatt als PDF am Hartbodenprodukt | laminatdepot | N | M | braucht Herstellerdateien |
| 12 | Virtueller Raumplaner/AR | laminatdepot | N | G | nicht empfohlen (Aufwand) |

Bereits in anderen Audits, hier nicht doppelt: Judge.me-Ladelast, Mega-Menü mobil, Handy-Warenkorbquote (#2996), Kategorie Handy (#2999), Muster-Checkout-Abbruch, Suche ODER-Verknüpfung, Preisfilter Vinyl bleibt aus, Produktvergleich bleibt entfernt, Mustergebühr verworfen (alle `kaufverhalten-2026-12-11`, `theme-audit-2026-12-07`).

## Umsetzung dieser Runde

Kein Theme-PR: Das freigabefreie Markup (Punkte oben unter „vorn“) ist schon vollständig, und die Hebel mit größter Wirkung (1–5, 8, 9) brauchen Freigabe oder Angaben des Inhabers. Punkt 6/7 sind Inhaltsarbeit mit Fachangaben und bekommen einen eigenen Auftrag.
