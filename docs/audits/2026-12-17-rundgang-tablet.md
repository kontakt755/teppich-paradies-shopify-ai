# Rundgang Tablet 768 und 1024 px (17.12.2026, nur lesend, öffentlicher Shop, nichts im Warenkorb)

Playwright, Chromium, Cookie-Banner mit „Ablehnen“ geschlossen. Screenshots (Dateien `768-*.png`, `1024-*.png`) nicht im Repository.

| Bereich | 768 | 1024 | Beleg |
|---|---|---|---|
| Startseite | ok, kein Seitwärtsscroll | ok | `*-start.png` |
| Kategorie Teppichboden | ok, kein Seitwärtsscroll | ok | `*-kategorie.png` |
| Produktseite (Vorwerk Modena) | ok, kein Seitwärtsscroll | ok | `*-produkt.png` |
| Hauptmenü | Schublade „Menü“ öffnet, 106 sichtbare Links | gleich (auch bei 1024 die Schublade, kein Mega-Menü) | `*-menue.png` |
| Filter | Filterleiste links, Haken „Büro“: 321 → 203 Artikel, kein Seitwärtsscroll | gleich | `*-filter-offen.png`, `*-filter-gesetzt.png` |
| Boden-Finder | Dialog, Frage 1 Farbe → 2 Optik/Raum → 3 Preis, Weiter erst nach Auswahl aktiv | gleich | `*-finder1.png`, `*-finder-ende.png`, `*-finder-s3.png` |

## Befunde

1. **Beobachtung (kein Fehler, klären):** Der Cookie-Banner (oben, volle Breite, 197–214 px hoch) liegt bei 768 und 1024 px über dem Menü-Knopf der Kopfzeile. Bis zur Entscheidung ist das Menü per Klick nicht erreichbar (Playwright-Klick wird vom Banner abgefangen). Banner ist ein Shopify-Consent-Element (`#shopify-pc__banner`, `aria-modal="false"`), kein Theme-Code.
2. **1024 px nutzt noch die Handy-Schublade** statt Desktop-Menü. Möglich gewollt (Breakpoint), bei einem Querformat-Tablet aber mehr Klicks.
3. **`/pages/boden-finder` liefert 404** (Konsolenfehler 404). Der Finder läuft nur als Dialog auf Kategorieseiten (Knopf „Boden-Finder starten“), und die Vorlagen sind `collection.boden-finder*`. Prüfen, ob irgendwo auf `/pages/boden-finder` verlinkt wird.
4. Keine Seitwärtsscroll-Fehler, keine Konsolenfehler außer Punkt 3.

Nicht geprüft: Boden-Finder bis zur Trefferliste (Schritt 3 erreicht, nicht abgeschlossen), andere Kategorien, Produktseite-Kaufleiste bedient (nichts im Warenkorb).
