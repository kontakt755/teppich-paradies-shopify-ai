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

## Pruefung Tarif und Testshop (2026-12-18, `date -u`: 19:41Z)

- **Tarif:** Der echte Shop ist **Basic** (`store_info`). Shopify-Doku (https://shopify.dev/docs/apps/build/functions):
  "Only stores on a Shopify Plus plan can use custom apps that contain Shopify Function APIs. Stores on any plan
  can use public apps that are distributed through the Shopify App Store." Die Pruefung (`cart.validations`) laeuft
  im Basic-Tarif also nur aus einer **oeffentlichen, von Shopify gepruefte App** (auch nicht gelistet moeglich),
  nicht aus einer eigenen Custom App. Das deckt sich mit der Probe vom 11.12. in `apps/tp-kasse/README.md`.
  Gueltigkeit der Kasse-Regel selbst: https://shopify.dev/docs/api/functions/2026-10/cart-and-checkout-validation.
- **Testshop:** In dieser Sitzung nicht erreichbar. Laut `apps/tp-kasse/README.md` gibt es seit 11.12. die
  Entwicklershops `tp-kasse-test` (Basic) und `tp-kasse-test-plus` in der eigenen Partner-Organisation, aber
  partners.shopify.com ist hier nicht angemeldet (Chrome zeigt nur die Werbeseite) und auf dem Mac liegt keine
  App-Konfiguration dafuer. Kein Konto angelegt, nichts installiert, echter Shop unveraendert (nur Lesen).
- **Tag-Abdeckung (lesend, `productsCount`):** 520 Produkte mit `teppich-nach-mass`; 66 mit `sonderposten`, davon 44
  auch mit `teppich-nach-mass` (die 22 ohne Tag laufen immer durch).
- **Lokal belegt:** `node --test apps/tp-pruefung/tests/*.test.mjs` -> 11 Tests, 11 gruen. Abgedeckt: Maßteppich
  ohne Maß abgelehnt; mit Maße/_Maße/Zu Teppich/_Gruppe durch; Meterware, Muster, Paketware, Zubehoer, Restrolle
  ohne Tag durch; deutsche Meldung (Wortlaut `MELDUNG`).
- **Nicht belegt (braucht Testshop mit installierter App):** echte Kasse zeigt die Meldung im Checkout (auch bei
  Express-Zahlarten), Festpreis-Warenkorb (`_Maße`) im Checkout, ob die Meldung in der deutschen Kasse unveraendert
  erscheint (die Funktion liefert den Text fest auf Deutsch).

### Was Ahmet anlegen muss

1. Anmeldung in partners.shopify.com einmal im Chrome (1Password speichert den Zugang). Dann sind
   `tp-kasse-test` und `tp-kasse-test-plus` wieder erreichbar; fehlen sie, zwei Entwicklershops anlegen.
2. Fuer den **echten Basic-Shop** ist eine oeffentliche, nicht gelistete App noetig, die Shopify prueft
   (Antragsverfahren, Dauer offen). Alternative: Plus (Kosten) oder das Auffangnetz aus Issue #357 (Pruefung in der
   internen Bestellmail).
