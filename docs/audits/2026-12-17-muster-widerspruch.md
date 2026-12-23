# Muster-Weg: „sofort lieferbar“ neben „Versand 3–8 Werktage“ (Rundgang-Befund 10, 17.12.2026)

Nur Quelltext, nichts geändert. Wortlaut entscheidet der Inhaber.

## Quellen der Texte

| Text | Datei | Bedingung |
|---|---|---|
| „Muster dieser Farbe auf Lager – sofort lieferbar“ | `snippets/tp-muster-lager.liquid:99` | Farbe steht in Shop-Metafeld `custom.muster_sofort` (Liste jünger als 2 h) |
| „… · ca. A5 · Versand meist nach 3–8 Werktagen“ | `snippets/tp-muster-satz.liquid:43` | Fall `lieferant` = jedes Produkt, das nicht von den beiden Herstellermarken kommt, nicht `muster-direktversand` und nicht `sonderposten` ist; **unabhängig vom Lagerstatus** |
| „Muster auf Lager – wir packen es direkt.“ / „Wir besorgen Ihr Muster – Versand meist nach 3–8 Werktagen.“ | `snippets/tp-muster-lieferzeit.liquid:74–77` | Warenkorb, je Zeile nach Lagerstatus (richtig getrennt) |
| FAQ „Auf Lager … sofort lieferbar … übrigen meist nach 3 bis 8 Werktagen“ | `templates/page.muster.json:37` | Musterseite, nach Lager unterschieden (richtig) |

## Widerspruch (belegt)

`blocks/tp-muster-cta.liquid:127–129` rendert beide Snippets direkt untereinander unter dem Musterknopf:
erst `tp-muster-lager` (Farbe auf Lager: „sofort lieferbar“), dann `tp-muster-satz` mit dem festen
„Versand meist nach 3–8 Werktagen“. Bei einer Lagerfarbe stehen so zwei Zusagen übereinander
(`blocks/tp-rollware-rechner.liquid:1195` gleich). Warenkorb und Musterseite unterscheiden beides
sauber; nur die Produktseite nicht. Nicht im Browser geprüft (Quelltext).

## Vorschlag (Wortlaut Inhaber)

A. Satz bei Lagerfarbe ohne Zeitangabe („… versandkostenfrei · ca. A5“); die 3–8 Werktage nur, wenn die
   gewählte Farbe nicht auf Lager ist. `assets/tp-muster-lager.js` schaltet beim Farbwechsel ohnehin um, dort mitschalten.
B. Beide Zeilen behalten: Lagerzeile „Auf Lager – wir packen es direkt“, Satzzeile für die übrigen Farben
   „Andere Farben: Versand meist nach 3–8 Werktagen“.
Empfehlung: A (eine Zusage je Zustand). Umsetzung klein; `qa/tests/muster-texte.test.mjs` anpassen.
