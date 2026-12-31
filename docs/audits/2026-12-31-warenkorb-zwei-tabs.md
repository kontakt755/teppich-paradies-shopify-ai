# Warenkorb in zwei Tabs (#3566): Befund (31.12.2026)

Ergebnis: **Der Fehler ist da, am Handy (390 px) und am Desktop (1440 px) gleich.** Ein Tab, der im Hintergrund lag, zeigt nach der Rückkehr den alten Warenkorb und schickt ihn mit „Zur Kasse“ ab. Am Shop-Code wurde dafür nichts geändert.

> **Nachtrag 31.12.2026:** Behoben mit der kleinen Fassung aus #3729: „Zur Kasse“ schickt unveränderte Mengen nicht mehr mit. Die Tabelle unten zeigt den Stand davor. Im echten Shop kam 422 nur, wenn der Warenkorb leer war oder zugleich eine andere Menge abwich; fehlte nur eine Zeile, ging es normal zur Kasse.

## Geprüft

Echte Theme-Skripte und echtes CSS in Chromium, Warenkorb und Kasse simuliert: `qa/tests/warenkorb-zwei-tabs.test.mjs`. Kein echter Kassenstart. Tab 1 ist offen, Tab 2 ändert den Warenkorb, danach „Zur Kasse“ in Tab 1.

| Änderung in Tab 2 | Was Tab 1 zeigt | „Zur Kasse“ in Tab 1 |
|---|---|---|
| Menge 1 → 2 | Menge 1 | Kasse mit Menge 1, die Änderung aus Tab 2 ist überschrieben |
| Stückware entfernt | Artikel noch da | Fehler 422 statt Kasse, der Warenkorb bleibt richtig |
| Teppich nach Maß entfernt | Teppich noch da | Kasse ohne den Teppich |
| Artikel dazugelegt | Artikel fehlt | Kasse mit dem neuen Artikel, keine Menge verrutscht |

Ändert der Kunde in Tab 1 selbst etwas, bringt die Antwort den ganzen aktuellen Stand mit; danach stimmt alles.

## Ursache

`assets/component-cart-items.js` holt den frischen Stand nur nach Browser-Zurück (`pageshow`) oder nach einem ungewissen Ausgang. Beim Tabwechsel kommt nur `visibilitychange`, und `#wiederSichtbar` tut dann nichts, solange der Stand nicht schon als veraltet gilt. Teppiche nach Maß haben ein gesperrtes Mengenfeld und gehen deshalb nicht im Formular mit: Ihre Menge kann nicht überschrieben werden.

## Vorschlag (nicht umgesetzt)

War der Tab verborgen, beim Wiederkommen den Stand über den vorhandenen Weg `#standVerwerfen` holen. Er sperrt bis zur Antwort und lässt „Zur Kasse“ warten. Abzuwägen: ein zusätzlicher Abruf je Rückkehr und eine kurze Sperre. Zwei nebeneinander offene Fenster löst das nicht, dort wird nichts verborgen.

## Nicht geprüft

- Safari (WebKit): startet in der Umgebung dieser Prüfung nicht, der Test enthält die Fälle.
- Der echte Shop. Die Antwort 422 auf eine entfernte Zeile stammt aus der Messung vom 17.12.2026 (`snippets/quantity-selector.liquid`) und ist hier nur nachgestellt. Der Tabwechsel ist über das Ereignis `visibilitychange` nachgestellt.
- Der Text von #3566 selbst (kein Netzzugang); geprüft ist der Fall, wie ihn der Auftrag beschreibt.
