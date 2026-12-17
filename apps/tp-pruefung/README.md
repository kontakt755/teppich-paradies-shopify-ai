# tp-pruefung: Teppich nach Mass nur mit Mass in die Kasse (Entwurf zu Issue #357)

Auftrag (Inhaber, 2026-12-17): serverseitige Pruefung als Entwurf. **Nichts installiert, nichts live.**

Anlass: Audit `docs/audits/kaufverhalten-2026-12-11.md`, Befund 2. Fuenf abgebrochene Checkouts
hatten genau eine Zeile "Teppich nach Maß" mit Menge 1 (0,72 bis 5,59 EUR). Die Sperren im Theme
(`snippets/tp-cart-gruppe.liquid`, Waisen) wirken nur in der Oberflaeche; `/cart/add`,
`/cart/change` und `/checkout` umgehen sie.

Regel (Shopify Function `cart.validations.generate.run`): Zeile mit Tag `teppich-nach-mass`
ohne Eigenschaft `Maße`, `_Maße`, `Zu Teppich` oder `_Gruppe` => Kasse zeigt eine Meldung.
Fail open; die Menge wird nicht gegen das Mass nachgerechnet.

## Vor Installation klaeren

- Plan: Functions aus einer eigenen App laufen nur auf Shopify Plus; im Basic-Tarif nur aus einer
  geprueften App (siehe `apps/tp-kasse/README.md`).
- Der Tag `teppich-nach-mass` muss auf allen Maßprodukten stehen (Abgleich per `productsCount`),
  sonst greift die Regel nicht. Festpreis-Varianten tragen `_Maße`: vorher an einem Festpreis-Warenkorb
  im Testshop belegen.
- Ein Fehler im Checkout trifft jede Bestellung: erst Testshop, `block_on_failure` bewusst waehlen.
- Test: `node --test apps/tp-pruefung/tests/*.test.mjs` (in `npm test` ergaenzen: Skript `test` in package.json).

## Beleg: abgebrochene Checkouts (nur lesend, 17.12.2026, `abandonedCheckouts`)

Sieben Checkouts mit genau einer Zeile "… Teppich nach Maß", Menge 1, **ohne jede Zeileneigenschaft**
(kein `Maße`, kein `_Maße`, keine `_Gruppe`): 21.10. (5,59), 13.11. zweimal (0,72), 14.12. zweimal (4,28),
16.12. (26,49). Jeder Konfigurator-Warenkorb traegt Eigenschaften (auch der Festpreis-Weg: `_Maße`).
Also kam die Zeile am Konfigurator vorbei in den Warenkorb (direkter `/cart/add` mit Variante,
Menge 1). Woher der Aufruf kam (Link, Feed, App), liefert die API nicht; ein Referrer steht nicht
in `AbandonedCheckout`. Die Regel dieser Funktion haette alle sieben abgewiesen.
Die Sperre im Theme (seit 14.09.) hat sie nicht gestoppt; die Faelle laufen bis 16.12. weiter.
