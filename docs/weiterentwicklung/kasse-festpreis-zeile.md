# Kasse: Teppich nach Mass als eine Festpreis-Zeile (Konzept)

Stand 2026-12-11. Auftrag des Benutzers: In der Kasse soll ein Kettelteppich als
eine Zeile stehen (Name, Mass, Preis) - ohne "599", ohne "Kettelservice 1000",
ohne "Zuschnitt 0,36 EUR". Noch nichts davon ist gebaut oder freigegeben.

## Warum nicht die Zusammenfuehr-App

Geprobt in `apps/tp-kasse` (README dort): `linesMerge` macht eine Zeile mit einem
Preis, zeigt aber "600 x / 1000 x" aufgeklappt als Unterpunkte, verweigert die
Bundle-Zeile der Restrolle und laeuft im Basic-Tarif nur nach App-Store-Pruefung.

## Idee

Der Preis wird nicht mehr als Menge x 0,01 abgebildet. Fuer jede Konfiguration
gibt es einen eigenen Artikel mit dem fertigen Preis, Menge 1.

1. Kunde konfiguriert wie heute (Rechner im Theme bleibt).
2. "In den Warenkorb" schickt Quellprodukt, Farbe, Form, Masse, Einfassung an
   einen kleinen Server.
3. Der Server liest Preise und Grenzen aus Shopify, rechnet selbst, legt (oder
   findet) am versteckten Festpreis-Produkt die Variante "200 x 300 cm, gekettelt"
   mit Preis und Vergleichspreis an und antwortet mit der Varianten-ID.
4. Das Theme legt genau diese Variante mit Menge 1 in den Warenkorb.

Kasse danach (im Testshop belegt, 2026-12-11):

- normale Ware: `Name` / `160 x 230 cm, gekettelt` / Menge 1 / Preis - sonst nichts.
- Restrolle: dieselbe Zeile, darunter ein Unterpunkt "15 x <Rolle> Restposten"
  (Festpreis-Artikel als Bundle, bucht den Rollenbestand wie heute ab). Shopify
  blendet Bundle-Bestandteile nicht aus.

Gemessen im Testshop: Variante anlegen rund 1 s, Bundle anlegen fertig beim ersten
Nachfragen; beide sofort im Warenkorb und in der Kasse kaufbar.

## Bausteine

| Baustein | Inhalt |
|---|---|
| Server | Cloudflare Worker (dort laeuft schon der Spiegel der Monteur-App). Eigene Custom App nur mit Admin-Rechten fuer Produkte - keine Function, deshalb im Basic-Tarif ohne App-Store-Pruefung. Aufruf ueber App-Proxy unter der Shop-Domain. |
| Preisrechnung | Eine gemeinsame Rechenbibliothek fuer Theme und Server (heute `TPMass` in `assets/`), damit Anzeige und Festpreis nie auseinanderlaufen. Der Server vertraut nur Shopify-Daten (m2-Preis, Kettelpreis, Mindestpreis, Hoechstmasse, Formzuschlag), nie Zahlen aus dem Browser. Das ist sicherer als heute: heute setzt der Browser die Mengen. |
| Festpreis-Produkt | Je Quellprodukt ein verstecktes Produkt (Status UNLISTED, nicht in Google, nicht in Kollektionen/Suche), gleiche Bilder und Titel. Gleiche Konfiguration = gleiche Variante (wiederverwenden, Preis bei Abweichung neu setzen). |
| Restrolle | Festpreis-Artikel als Bundle mit der Rollenware als Bestandteil (Menge = Rollenverbrauch). Ersetzt die Zeile "Zuschnitt von der Rolle". |
| Rueckfall | Antwortet der Server nicht in 4 s, legt das Theme die heutigen Zeilen an. Dasselbe gilt, wenn Shopify die Festpreis-Zeile beim Hinzufuegen ablehnt (422 "Kann Variante nicht finden": ein eben angelegter Artikel ist an der Storefront rund 10 s lang noch nicht kaufbar, Issue 3078). Der Kauf bleibt immer moeglich. |
| Vorab-Anlage | Nach einer eigenen Masseingabe und 2 s Tipp-Pause fragt der Rechner den Server schon vor dem Kauf (jedes Mass einmal, hoechstens 3 je Seitenaufruf, nicht fuer das nur vorbelegte Mass). So ist der Artikel beim Tipp auf "In den Warenkorb" meist schon kaufbar (Issue 3078). Folge: Es entstehen auch Artikel fuer Masse, die nie gekauft werden - das Aufraeumen alter Varianten bleibt offen. |
| Warenkorb im Theme | Wird einfacher: eine echte Zeile statt Gruppe. Die alte Gruppenlogik bleibt fuer den Rueckfall. |

## Was sich dahinter aendern muss

- Aktionen: Der automatische Rabatt rechnet Teppich und Kettelservice mit
  verschiedenen Saetzen. Eine Zeile kann das nicht abbilden. Der Server rechnet die
  Aktion deshalb in den Festpreis ein (Vergleichspreis = Summe ohne Aktion), und
  Festpreis-Produkte sind vom automatischen Rabatt ausgenommen (sonst doppelt).
  Marketingcodes: Verhalten wie am Quellprodukt nachbauen und pruefen.
- Bestellung: interne Bestellmail, Lieferschein/Zuschnitt-Attribute, Control Center
  (`orders.mjs`, Masspruefung, Bestandsabgang), Flow "Zuschnitt-Bestellungen
  automatisch stornieren" lesen heute drei Zeilen. Alle bekommen die neue Zeile mit
  versteckten Angaben (`_Flaeche`, `_Kante`, `_Rollenzuschnitt`, `_Quellprodukt`).
  Bis alle umgestellt sind, kein Livegang (Lehre #1187).
- Aufraeumen: Shopify erlaubt 2048 Varianten je Produkt. Ein Dienst entfernt
  ungenutzte Festpreis-Varianten nach z. B. 30 Tagen. Varianten loeschen steht auf
  der NIEMALS-Liste - braucht eine eigene, eng gefasste Freigabe nur fuer diese
  technischen Varianten.
- Missbrauch: Begrenzung je Besucher und Tag, Wiederverwendung gleicher Masse.
- Auswertungen/Feeds: Umsatz laeuft auf den Festpreis-Produkten; Berichte und
  Lexikon ueber `_Quellprodukt` zuordnen. Google-Feed bleibt beim Quellprodukt.

## Stufen

1. Server + ein normales Kettelteppich-Produkt im Testshop, Rechenvergleich
   Theme/Server ueber viele Masse, Rueckfall.
2. Bestellabwicklung (Mail, Control Center, Flow) im Testshop mit Testbestellung.
3. Live fuer ein Produkt, eine Woche beobachten, dann alle Kettelteppiche.
4. Restrollen (Bundle): gebaut, abgeschaltet, Bedingungen zum Einschalten in `apps/tp-festpreis/README.md`, Stufe 4. Danach Raummass. Rund und Oval samt Formzuschlag laufen seit Issue 2998 mit
   (`apps/tp-festpreis/README.md`, Stufe 2); alle Sonderformen mit Preis folgen in Stufe 3 (`apps/tp-festpreis/README.md`); nur Anfrageformen bleiben aussen vor.

## Freigaben, die der Inhaber geben muss

- Eingriff in Preisbildung und Kasse (kritisch, mit Codex-Review je PR).
- Cloudflare Worker als Teil des Kaufwegs (Kosten: im Gratis-Tarif zu erwarten,
  vor Stufe 3 messen).
- Automatisches Loeschen ungenutzter Festpreis-Varianten.
- Aktionspreis im Festpreis statt als Rabattzeile "WINTERDEALS (-x EUR)" in der Kasse.

## Offen

- Zeigt Shopify bei Festpreis mit Vergleichspreis den Streichpreis in der Kasse?
  (im Testshop nicht sichtbar gewesen)
- Verhalten von Marketingcodes auf Festpreis-Produkten.
- Storno/Retoure eines Bundles: bucht die Rolle zurueck (soll bei Zuschnitt nicht).
