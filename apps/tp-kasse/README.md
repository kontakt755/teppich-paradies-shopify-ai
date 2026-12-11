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

## Vor dem Einsatz zu belegen (nur in einem Testshop moeglich)

1. Laesst Shopify die Bundle-Zeile "Zuschnitt von der Rolle" (festes Bundle,
   bucht den Rollenbestand ab) als Bestandteil einer Zusammenfuehrung zu, und
   bleibt die Abbuchung erhalten? Wenn nein: Zuschnitt aus `cartLines` nehmen
   oder auf `lineExpand` umbauen (Ziel aus `docs/weiterentwicklung/rollenbestand.md`).
2. Welche Menge zeigt die zusammengefuehrte Zeile bei ungleichen Mengen (599/1000/1)?
3. Der Shop-Warenkorb sieht danach ebenfalls nur die zusammengefuehrte Zeile.
   `snippets/tp-cart-gruppe.liquid`, `tp-cart-mass-kompakt` und die Kassensperre
   ("Zuschnitt fehlt") muessen damit umgehen, bevor die Funktion im Live-Shop laeuft.
4. Aktionsrabatt (automatischer Rabatt) auf der zusammengefuehrten Zeile.
5. Bestellung: `lineItemGroup` in interner Bestellmail, Control Center und im
   Flow "Zuschnitt-Bestellungen automatisch stornieren".

## Grenzen

- Shopify erlaubt hoechstens 2000 Einheiten je Zeile: Teppiche ueber 20 m2 oder
  20 m Kante bleiben wie bisher drei Zeilen.
- Basic-Tarif: Functions laufen nur aus einer bei Shopify geprueften
  (oeffentlichen, nicht gelisteten) App. Eine Custom App genuegt nur im Testshop.
