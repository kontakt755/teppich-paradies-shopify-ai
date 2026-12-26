## 2026-12-26 · eBay-Verkäufe werden zur Aufgabe

- **Geändert:** Der Bestell-Takt liest in kontakt@ (nur lesend, samt Papierkorb) die eBay-Mails „Artikel verkauft“ und legt je Bestellung eine dringende Aufgabe mit der Versandfrist an (`operations/lib/ebay-verkauf.mjs`). Anlass: Ein bezahlter Verkauf blieb unverschickt, weil ihn nur die Mail kannte.

- **Getestet:** Unit-Tests; echter Lesezugriff auf das Postfach in eine Testdatei (1 Verkauf, zweiter Lauf legt nichts an).

- **Risiken/Annahmen:** Ändert eBay Betreff oder Absender, entsteht keine Aufgabe. Abgehakt wird von Hand; der Versandstatus wird nicht von eBay gelesen. Verkäufe vor dem 09.12.2026 zählen nicht.

- **Nächste Stufe:** Versand über die eBay-Bestell-API erkennen (braucht eine neue eBay-Zustimmung des Inhabers).
