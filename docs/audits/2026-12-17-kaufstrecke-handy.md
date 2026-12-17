# Handy-Kaufstrecke bis zum Warenkorb (Klicktest, 375 px) – 2026-12-17

Öffentlicher Shop, eingebauter Browser, Viewport 375 × 812 (Handy-Vorgabe 375, nicht 390), ohne Anmeldung.
Nichts gekauft, nichts in den Warenkorb gelegt (Warenkorb blieb leer). Messung per DOM (`getBoundingClientRect`),
ein Screenshot der Produktseite. Test-Produkt: `vorwerk-bingo-teppichboden-400cm-500cm` (Meterware).

## Weg und Klicks

| Schritt | Beobachtung |
|---|---|
| Start | Kategorielinks (`teppichboden`, `-hochflor`, `-velours`, `-schlinge` …) sind ohne Scrollen sichtbar: **Klick 1** |
| Kategorie `teppichboden-velours` | Preisklassen-Kacheln vorhanden; erstes Produkt beginnt bei **649 px** (Bildschirm 812 px): **Klick 2** |
| Produkt (Meterware) | Warenkorb-Knopf liegt bei **1132 px**, also ca. 1,4 Bildschirmhöhen tiefer; davor: 1. Farbe wählen, dann Länge (Feld bei 1068 px) bzw. Breite/Länge (1107 px) |
| In den Warenkorb | **Klick 3 + Eingabe**: Länge eintippen, dann Knopf; der Knopf ist nicht deaktiviert, meldet aber „Bitte Länge eingeben" (Rundgang Befund 10) |

Ergebnis: bis zum Produkt **2 Klicks** (gut), bis zum Warenkorb **3 Klicks plus eine Zahleneingabe** und
ca. 1130 px Scrollweg auf der Produktseite. Es gibt eine feste Leiste (`sticky` im DOM), die den Knopf am
unteren Rand halten kann; ob sie auf Meterware den Kauf-Knopf zeigt, ist hier nicht belegt.

## Befunde

1. Das Hauptbild nimmt 280 px, darunter Vorschaubilder und „1. Farbe wählen": die Kaufentscheidung beginnt erst
   unter der Falz (Rundgang Befund 11 deckt das Bild ab). Wirkung mittel.
2. Auf der Kategorie liegt das erste Produkt bei 649 px (Rundgang Befund 9: Kopf zu lang). Bestätigt: ca. 0,8
   Bildschirmhöhen Kopf.
3. Im Screenshot steht unten eine schwarze Leiste „preview-main-2026-09-15 · Draft" (Shopify-Vorschau-Hinweis). Sie
   erscheint im eingebauten Browser, weil dessen Sitzung vermutlich ein Vorschau-Cookie trägt; im normalen Besucher-
   Browser nachprüfen, sonst verdeckt sie Handy-Inhalt. Nicht als Shopfehler gewertet.

## Nicht geprüft
Echter Warenkorbstand (nichts hineingelegt, wie vorgegeben), Kassen-Seite, Startseite→Kategorie per Tipp statt DOM,
iOS-Safari, sticky-Leiste auf Meterware, andere Produktarten (Maßteppich, Vinyl).
