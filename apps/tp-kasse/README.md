# tp-kasse: Teppich nach Mass als eine Zeile in der Kasse

Auftrag (Benutzer 2026-12-11): In der Kasse stehen fuer einen Kettelteppich drei
Positionen (Flaeche "599", Kettelservice "1000", Zuschnitt von der Rolle 0,36 EUR).
Der Kunde soll eine Zeile sehen: Kettelteppich, Mass, Preis.

Das Theme kann die Kasse nicht aendern. Diese App enthaelt eine Shopify Function
(Cart Transform, `linesMerge`), die die Zeilen einer `_Gruppe` zusammenfuehrt.
Preise rechnet sie nicht; Shopify summiert die Bestandteile.

## Stand: Logik fertig, noch nirgends installiert

- `extensions/kasse-zeile/src/zusammenfuehren.mjs` - Regeln (fail safe: im Zweifel unveraendert)
- `tests/zusammenfuehren.test.mjs` - laeuft in `npm test`

## Probe im Testshop (2026-12-11)

Test-App `tp-kasse-test`, Testshops `tp-kasse-test` (Basic) und `tp-kasse-test-plus` (Plus),
beide in der eigenen Organisation, ohne Bestellung.

| Frage | Ergebnis |
|---|---|
| Laeuft die Funktion aus einer eigenen (Custom-)App im Basic-Tarif? | Nein: `cartTransformCreate` meldet "Shop must be on a Shopify Plus plan to activate functions from a custom app". |
| Teppich + Kettelservice zusammenfuehren (Plus-Testshop) | Ja: eine Zeile, Menge 1, Titel mit Mass, Summe stimmt (600 x 0,36 + 1000 x 0,19 = 406,00). |
| Anzeige in der Kasse | Unter der Zeile steht aufgeklappt "1.600 Elemente ausblenden" mit "600 x Teppich" und "1000 x Kettelservice" samt deren Angaben. Die App kann das nicht einklappen oder ausblenden. |
| Bundle-Zeile "Zuschnitt von der Rolle" als Bestandteil | Nein: Ist sie in `cartLines`, verwirft Shopify die ganze Zusammenfuehrung stillschweigend (Kasse unveraendert, Funktion meldet Erfolg). |
| Shop-Warenkorb (`/cart.js`) | Bleibt bei den einzelnen Zeilen; die Zusammenfuehrung wirkt erst in der Kasse. Das Theme muesste nicht angepasst werden. |
| Aktionsrabatt, Bestellung (`lineItemGroup`), Flow | nicht geprobt |

Folge: `linesMerge` erreicht "eine Zeile, ein Preis", aber die Mengen 600/1000 bleiben
als Unterpunkte sichtbar, und der Zuschnitt bleibt eine zweite Zeile. Eine wirklich
einzelne Zeile ohne Unterpunkte braucht `lineUpdate` (nur Plus) oder eine eigens
angelegte Variante mit dem fertigen Preis (Server noetig). Entscheidung offen.

## Grenzen

- Shopify erlaubt hoechstens 2000 Einheiten je Zeile: Teppiche ueber 20 m2 oder
  20 m Kante bleiben wie bisher drei Zeilen.
- Basic-Tarif: Functions laufen nur aus einer bei Shopify geprueften
  (oeffentlichen, nicht gelisteten) App. Eine Custom App genuegt nur im Testshop.
