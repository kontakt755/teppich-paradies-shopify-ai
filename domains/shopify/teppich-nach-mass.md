# Teppich nach Maß: Raummaß und Einfassprodukte

Stand 2026-09-11. Code im Branch `feature/masstepich-konfigurator`. Die Produktdaten sind **noch nicht**
angelegt, das braucht eine ausdrückliche Freigabe (siehe unten). Ohne diese Daten rendern alle neuen Teile
nichts, der Shop bleibt also unverändert.

## Was der Kunde bekommt

| Wo | Was |
|---|---|
| Rollenware-Seite (`tp-rollware-rechner`) | Breite als Auswahl: feste Rollenbreiten oder „Wunschmaß – eigene Breite“ (Raummaß). Gezeigt wird nur der Raummaß-Preis je m², nicht seine Herleitung. Dazu eine Rollengrafik mit Schnittkante und Rest. |
| ebenda | Optional Kettelleisten (Höhe, Meter, Vorschlag = Umfang) und Haftunterlage (Rollen nach Fläche). Sie gehen im selben Warenkorb-Aufruf mit, verbunden über `_Gruppe`. |
| ebenda | Chips „Lieber als fertigen Teppich nach Maß?“ zu den Einfassprodukten, mit derselben Farbe vorgewählt. |
| Einfassprodukt (`templates/product.einfassung.json`) | Konfigurator: Form (Rechteck, rund, oval, nach Schablone, nach Skizze), Maße, Bandfarbe, Vorschau mit echter Teppichstruktur, Rechnung mit Fläche, Kante in lfm und Mindestpreis. Schablone und Skizze laufen als Anfrage (Kontaktformular und Foto per WhatsApp), nicht über den Warenkorb. |
| ebenda (`tp-einfass-wechsel`) | Wechsel zwischen den vier Einfassarten und zurück zur Meterware, die Farbe bleibt erhalten. |

## Eine Wahrheit, fail closed

Die Storefront liest **nur** öffentliche `service.*`-Metafelder. Freigegeben ist ausschließlich der exakte
Wert `Verfügbar`. Alles andere blendet das Angebot vollständig aus: kein Feld, ein anderer Wert, ein Tippfehler,
ein neues Produkt. Es gibt dann keinen deaktivierten Knopf und keinen Hinweis „auf Anfrage“.

| Metafeld | Ebene | Bedeutung |
|---|---|---|
| `service.einfassen` | Variante | Diese Farbe darf eingefasst werden. Schaltet Chips, Kettelleisten, Haftunterlage und die Varianten des Einfassprodukts frei. |
| `service.raummass` | Variante „Wunschmaß“ | Diese Raummaß-Variante ist freigegeben. |
| `service.einfassung` | Einfassprodukt | `Cover`, `Ketteln`, `Einfassband` oder `Paspelband` |
| `service.max_breite_cm` / `service.max_laenge_cm` | Einfassprodukt | Grenzen. Beim Cover gilt Rollenbreite − 10 cm (die Kante wird umgeschlagen); die Länge beträgt höchstens 1000 cm. Die gesetzte Länge richtet sich nach dem Fertigungsweg, siehe „Längengrenze je Fertigungsweg“. |
| `service.formen` | Einfassprodukt | Liste aus den Formen unter „Formen“, je optional mit `:Anfrage`. Ohne Angabe gibt es nur Rechteck; der erste Eintrag ist vorgewählt. |
| `service.mindestpreis` | Einfassprodukt | EUR, optional |
| `service.formzuschlag` | Einfassprodukt | JSON, optional – siehe „Formzuschlag“. Fehlt es, kein Zuschlag; ungültig = Form nur auf Anfrage. |
| `service.kante_inklusive` | Einfassprodukt | Boolean, optional, nur bei `Ketteln`. `true`: der m²-Preis enthält die Kettelung bereits (Hersteller-UVP je m²) – siehe „Kante im m²-Preis enthalten“. Fehlt das Feld oder ist es `false`, wird die Kante wie bisher über den Kettelservice berechnet. |
| `service.bandfarbe_fest` | Einfassprodukt | Text, optional, nur bei `Einfassband`/`Paspelband` – siehe „Feste Bandfarbe“. |
| `service.einfass_label` | Einfassprodukt | Text, optional: Beschriftung seines Chips im Einfass-Wechsel statt Cover/Gekettelt/Einfassband/Paspelband. |
| `service.einfass_gruppe` | Meterware und Einfassprodukte | die vier Einfassprodukte |
| `service.einfass_basis` | Einfassprodukt | die Meterware, aus der zugeschnitten wird |
| `service.basisvariante` | Variante des Einfassprodukts | die Meterware-Variante derselben Farbe. Die Farbe wird nie über Namen zugeordnet. |

**Längengrenze je Fertigungsweg** (`service.max_laenge_cm`, Stand 2026-12-06). Eine längere Grenze gilt nur
mit Beleg für genau diesen Weg; nie alle Maßteppiche gemeinsam umstellen.

| Weg | cm | Beleg |
|---|---|---|
| Eigene Marken, Ware von Lieferant A, gekettelt von unserem Kettler | 1000 | Inhaber 2026-12-06 |
| Lieferant D | 700 | schriftliche Angabe vom 2026-12-02 |
| Weiterer Markenhersteller | 600 | Anfrage offen |
| Übrige Maßprodukte mit ungeklärtem Weg | 600 | offen |

Restrollen sind davon unabhängig (700 bzw. Restlänge). Offene Punkte: Werkbank w-550.

Lieferantenbezug steht nie in `service.*` und nie im Theme. `npm run masstepich:guard` prüft das gegen eine
Namensliste, die nur intern liegt: in der Konfiguration außerhalb des Repositorys oder in `TP_LIEFERANTEN_NAMEN`.
Auch Hashes wären hier keine Lösung, denn kurze Namen lassen sich per Wörterbuch zurückrechnen. Fehlt die Liste,
meldet der Guard das ausdrücklich, statt still zu bestehen.

## Preise

Die Preislogik bleibt unverändert: Variantenpreis × Menge, abgerechnet durch Shopify.

- **Raummaß:** eine Variante „Wunschmaß“ je Farbe, Preis je m² = Meterware-Preis × 1,35, auf Cent gerundet.
  Abgerechnet wird wie bei der Meterware auf volle m² aufgerundet.
- **Einfassprodukte:** Der Variantenpreis gilt pro 0,01 m² (`custom.preis_pro_001_qm`). Deshalb sind
  **nur volle Euro je m²** exakt darstellbar: 129 € geht, 129,90 € nicht. Der Planer meldet das als Konflikt.
- **Jede Form außer dem Rechteck** wird nach dem umschließenden Rechteck abgerechnet, denn so viel Teppich wird
  zugeschnitten. Maßgrenzen und Gewicht gelten für dieses Rechteck.
- **Die Form geht überall mit:** Kantenkachel und Wechsel Raummaß/Gekettelt hängen `?form=` an (bei abgerundeten
  Ecken auch `radius`); eine Kante, deren `service.formen` die Form nicht nennt, zeigt „In dieser Form nicht
  möglich“ statt eines Preises, eine Form nur auf Anfrage „Auf Anfrage“. Der Lieferschein-Text (`_Zuschnitt`) nennt
  jede Form außer Rechteck. Tests: `qa/tests/tp-einfass-form-wechsel.test.mjs`, `qa/tests/tp-einfass-formen.test.mjs`.

### Formen

| Wert in `service.formen` | Eingabe | Abgerechnete Fläche | Abgerechnete Kante |
|---|---|---|---|
| `Rechteck` | Breite, Länge | B × L | 2 × (B + L) |
| `Rund` | Durchmesser d | d × d | π × d |
| `Oval` | Breite, Länge | B × L | Ellipse |
| `Oval gerade` | Breite, Länge | B × L | 2 × (lang − kurz) + π × kurz |
| `Halbrund` | Breite d (gerade Seite) | d × d/2 (aufgerundet) | π × d/2 + d |
| `Viertelkreis` | Radius r | r × r | π × r/2 + 2 × r |
| `Abgerundete Ecken` | Breite, Länge, Eckradius R 10/20/30 cm | B × L | 2 × (B + L) − (8 − 2π) × R (ohne R wie Rechteck) |
| `Dreieck` (rechtwinklig) | die beiden Seiten am rechten Winkel | B × L | B + L + √(B² + L²) |
| `Sechseck` (d von Ecke zu Ecke) | Durchmesser d | d × d | 3 × d |
| `Achteck` (d von Seite zu Seite) | Durchmesser d | d × d | 8 × d × tan(π/8) ≈ 3,314 × d |
| `Organisch`, `Schablone`, `Skizze` | – | nur Anfrage | – |

- `Halbrund:Anfrage` (Zusatz bei jeder Form möglich): Die Form steht in der Auswahl, statt Preis und Warenkorb
  erscheint das Anfrageformular.
- Warenkorb: `Maße` ist bei Rund „Ø d cm“, sonst immer das Rechteck „B × L cm“; `Eckradius` nur bei abgerundeten
  Ecken. Der Eckradius ändert die Kante (und damit Kettelung und einen Zuschlag je lfm), nicht die Fläche.
- Die Kante rechnet überall dieselbe Formel: Rechenkern `TPMass.umfangM` (Konfigurator, Kantenkacheln, Bestellprüfung
  im Control Center beim Formzuschlag). Die interne Bestellmail und `operations/lib/resolve.mjs` (Kettelmenge) nähern
  sie ganzzahlig, höchstens 1 cm darunter (Wurzel nach Heron, π als 355/113). Tests: `masstepich-formzuschlag`,
  `bestellmail-masspruefung` (Vergleich Mail gegen Rechenkern), `operations/tests/resolve.test.mjs`.
- Der Planer (`scripts/masstepich/plan.mjs`) vergibt nur Rechteck, Rund, Oval, Schablone, Skizze. Alle weiteren
  Formen werden je Produkt bewusst gesetzt. **Vorher** die interne Bestellmail im Shopify-Admin auf den Stand von
  `domains/shopify/benachrichtigungen/` bringen, sonst meldet sie bei Oval gerade und Halbrund eine Fehlmenge.
- Der Preis für das Ketteln beim eigenen Kettelservice ist nur für gerade Kanten belegt; die Bestellwarnung
  zeigt bei allen anderen Formen „Preis nicht belegt“.

### Formzuschlag (`service.formzuschlag`, ab 2026-11-28)

Regel je Produkt im Metafeld `service.formzuschlag` (Typ **json**), nur ganze Zahlen:

```json
{"rund_oval": {"fest_cent": 4900}, "sonder": {"prozent": 15}, "anfrage": {"fest_cent": 9900}}
```

| Gruppe | Formen |
|---|---|
| `rund_oval` | Rund, Oval |
| `sonder` | Oval gerade, Halbrund, Viertelkreis, Abgerundete Ecken, Dreieck, Sechseck, Achteck |
| `anfrage` | Organisch, Schablone, Skizze – wird nur gespeichert, nie berechnet; diese Formen bleiben Anfrage |

Je Gruppe genau eine Art: `fest_cent` (fester Betrag), `prozent` (von Material + Kettelung nach Mindestpreis, ohne
Fertigungspauschale) oder `je_lfm_cent` (abgerechnete Kante in 0,01-lfm-Einheiten × Satz / 100 – auch wenn die Kante im
m²-Preis steckt). Kaufmännisch auf ganze Cent. Rechteck hat nie einen Zuschlag.

- **Rechnung** (Rechenkern `TPMass.rechnung`): erst Material und Kettelzeile wie bisher samt Mindestpreis, dann der
  Zuschlag obendrauf. Er zählt **nicht** in den Mindestpreis; Materialmenge, Kettelmenge, Rollenzuschnitt und Gewicht
  bleiben unverändert.
- **Fehlt** das Metafeld oder die Gruppe: kein Zuschlag (bisheriges Verhalten). **Ungültig** (unbekannte Gruppe oder Art,
  negativ, keine ganze Zahl, zwei Arten, kein JSON): fail closed – die betroffene Form geht nur als Anfrage, nie kostenlos.
  Eine unbekannte Gruppe (Tippfehler wie `rund-oval`) sperrt alle Formen außer Rechteck.
- **Warenkorb:** eigene Zeile des versteckten Serviceprodukts mit dem Handle `formzuschlag`, Preis 0,01 € je Einheit,
  Menge = Zuschlag in Cent, Properties `Zu Teppich`, `Farbe`, `Form`, `_Gruppe`. Die Teppichzeile trägt `_Formzuschlag`
  (Cent). Fehlt das Serviceprodukt, ist es nicht kaufbar oder kostet es nicht genau 1 Cent, geht jede Form mit fälligem
  Zuschlag nur als Anfrage. **Abweichung vom Entwurf:** keine Block-Einstellung `formzuschlag_produkt` – der Konfigurator
  steht bei 40 Einstellungen (Theme Check `ExcessiveSettingsCount` bricht die QA ab, siehe Commit 10facdd2). Der Handle
  ist fest wie `kettelservice` in `snippets/tp-mass-beispiel` (`snippets/tp-mass-formzuschlag-daten`); in
  `templates/product.einfassung.json` ist deshalb nichts einzutragen. Das Anfrageformular steht im DOM, sobald eine Form als
  Anfrage laufen kann: jede markierte (auch `Rechteck:Anfrage`) und jede außer Rechteck, auch wenn keine fest `:anfrage` ist – sonst verschwände bei erzwungener Anfrage nur die
  Konfiguration (Review PR 2419).
- **Warenkorb-Regeln** (`assets/tp-cart-gruppen.js`, `snippets/tp-cart-gruppe`, `snippets/tp-cart-formzuschlag-fehlt`):
  die Zeile gehört zur Gruppe (nur gemeinsam entfernen, Menge gesperrt), Mengenspalte „Form Rund“ statt 4900, Einzelpreis
  = Zuschlag, Kassenhinweis „4900 = 49,00 €“. Fehlt die Zeile oder ist sie kleiner als `_Formzuschlag`, sperrt der
  Checkout („Der Formzuschlag fehlt – bitte Teppich entfernen und neu konfigurieren“). Teppich- und Zuschlagzeile
  werden nur an Produktdaten erkannt (Teppich: Produkt trägt `service.formzuschlag`; Zuschlag: Handle `formzuschlag`),
  nie an Properties. Die Pflicht kommt aus der Produktregel und der gefertigten Form (Property `Form`; ohne Form oder
  als Rechteck: Eckradius, „Ø“ oder fehlendes Maß; unbekannte und Anfrage-Formen gelten als Sonderform): Fehlen
  `_Formzuschlag` oder `_Gruppe`, teilen sich zwei Teppiche eine Gruppe oder liegt `_Formzuschlag` unter einem festen
  Zuschlag (`fest_cent`), sperrt der Checkout ebenso. Prozent und je lfm prüft der Warenkorb nur gegen
  `_Formzuschlag`; die Gegenrechnung aus der Regel macht die Bestellprüfung. Die
  JS-Regeln in `tp-cart-gruppen.js` kennen die Produktregel nicht – die Kassensperre kommt aus dem Liquid
  (`data-tp-cart-gesperrt`).
- **Aktion:** Der Aktionsrabatt gilt nicht für den Zuschlag. Der Zuschlag rechnet immer aus dem Variantenpreis, der
  wirklich berechnet wird – bei einer Aktion mit Streichpreis also aus dem Aktionspreis, wie die Bestellprüfung
  (Entscheidung Review PR 2419; vorher aus `compare_at_price`). Der Streichpreis ist alter Materialpreis + derselbe
  Zuschlag. Im Shop trägt das Serviceprodukt den Tag `ohne-rabatt`, damit der automatische Rabatt es auslässt.
- **Anzeige:** Konfigurator-Summe und Kantenkacheln zeigen den Endpreis inklusive Zuschlag (Kacheln mit der Regel des
  jeweiligen Zielprodukts). Unter dem Preis nur bei Zuschlag > 0: „Enthält 49,00 € Formzuschlag.“, nur während einer
  zentral gesteuerten Aktion (`snippets/tp-aktion-laufend`) zusätzlich „Der Aktionsrabatt gilt nicht für den
  Formzuschlag.“ – ein Streichpreis allein löst den Satz nicht aus. Rechteck-ab-Preise, Preisbeispiele, JSON-LD und
  Merchant-Feed rechnen Rechteck und bleiben unverändert.
- **Bestellmails:** Die interne Mail erkennt Teppich und Zuschlagzeile wie der Warenkorb nur am Produkt und zeigt
  die Zuschlagzeile (Handle `formzuschlag`) als „Formzuschlag – keine Ware“ und meldet „FORMZUSCHLAG
  FEHLT“, wenn die Zeile fehlt oder kleiner ist als `_Formzuschlag` – und auch ohne `_Formzuschlag` oder `_Gruppe`,
  wenn die Produktregel für die gefertigte Form einen Zuschlag über 0 verlangt („keine Zuschlagzeile, zur Form gehört
  laut Produkt ein Formzuschlag“). Grenze: Die Mail entsteht beim Bestellen und liest die dann gültige Regel; wird sie
  später erneut versendet, gilt die Regel von dann. Bestell- und Versandbestätigung zeigen 1 statt der
  Cent-Menge bzw. „Formzuschlag für <Teppich> (<Form>)“.
- **Bestellprüfung** (`operations/lib/resolve.mjs`, `formzuschlagPruefung`): Pflicht und Betrag allein aus
  `service.formzuschlag` und der gefertigten Form (Property `Form`, sonst die Form im `_Zuschnitt`, Eckradius oder „Ø“
  im Maß) – nie aus Kennungen, die der Kunde entfernen kann. Erwartet wird, was der Rechenkern aus Regel, Form, Maßen,
  Eckradius und den Originalpreisen der Teppich- und Kettelzeile ergibt. Ohne `_Gruppe` deckt keine Zuschlagzeile den
  Teppich. Hauptzeile = Produkt mit `service.formzuschlag`, Deckung nur durch Zeilen mit Handle `formzuschlag`,
  Prozentbasis nur mit Kettelzeilen mit Handle `kettelservice` – nie nach Properties; zwei Teppiche in einer Gruppe
  sind „nicht prüfbar“. Alle Mengen sind aktuelle Mengen (`currentQuantity`): entfernte oder erstattete Einheiten
  zählen nicht, ein ganz entfernter Teppich braucht keine Prüfung. Bezahlt = `priceAfterAllDiscountsBeforeTaxesSet`
  (netto nach allen Rabatten) × 1,19, kaufmännisch gerundet, 1 Cent Spiel (Test: jeder Betrag bis 2000 € ohne
  Fehlalarm). Kein eigenes Rabattfeld: `discountAllocations` hob die Kosten von `ORDERS_QUERY` (first 6) auf 1001 >
  1000. Grenze: Bestellungen mit anderem Steuersatz als 19 % (z. B. Lieferung ins Ausland mit dortiger
  Mehrwertsteuer) können fälschlich „rabattiert“ melden. Bestellungen
  vor der letzten Änderung der Regel (`updatedAt` des Metafelds) prüfen nur gegen `_Formzuschlag` der Hauptzeile, ohne
  ihn gar nicht – die heutige Regel gilt nicht rückwirkend (Achtung: jede Änderung der Regel verschiebt diese Grenze).
  Der Bestelldialog (`bestellwarnung.mjs`) meldet „fehlt“ (ohne eindeutige Form: „Betrag nicht bestimmbar“), „zu
  klein“ und „rabattiert oder zu klein“ (bezahlt nach Rabatt und vor Rabatt, je mehr als 1 Cent zu wenig) sowie
  „nicht prüfbar“.
- **Control Center:** `formzuschlag` ist Eigenleistung wie der Kettelservice: nichts beim Lieferanten zu bestellen,
  kein Lieferweg, keine Ware; im Onlineshop-Gewinn Erlös ohne Wareneinsatz.
- Tests: `masstepich-formzuschlag`, `tp-einfass-formzuschlag`, `cart-formzuschlag`, `bestellmail-masspruefung`,
  `kundenmail-bloecke`, `operations/tests/resolve`, `bestellwarnung`, `bestelluebersicht`.

#### Livegang Formzuschlag (Reihenfolge)

Durchgefuehrt am 2026-11-29 (Freigabe Inhaber): Schritte 1 bis 5 erledigt, Formen an 411 und Zuschlagregel an
410 Produkten (ein Produkt ohne Regel), Gegenprobe 821 Werte gleich. Die Variante des Serviceprodukts hat die
Standardoption (`Default Title`) - ein eigener Optionsname wuerde im Warenkorb angezeigt. Keine
Testbenachrichtigung verschickt; Admin-Vorschau aller drei Vorlagen ohne Liquid-Fehler.
Die Reihenfolge gilt weiter, wenn das Serviceprodukt oder die Vorlagen neu aufgesetzt werden.

1. **Interne Bestellmail** im Admin auf den Repo-Stand bringen (`operations/scripts/bestellmail-admin-einsetzen.console.js`,
   Anleitung im Kopf der Datei), danach Testbenachrichtigung. Ebenso Bestellbestätigung (`bestellbestaetigung-menge.liquid`)
   und Versandbestätigung (`versandbestaetigung-block.liquid`) nach `domains/shopify/benachrichtigungen/README.md`.
2. **Serviceprodukt anlegen:** Titel „Formzuschlag“, Handle `formzuschlag`, Produkttyp `Service`, eine Variante zu
   **0,01 €**, kein Versand nötig (keine physische Ware), keine Bestandsverfolgung (oder „Weiterverkaufen, wenn nicht
   vorrätig“), steuerpflichtig wie der Teppich, Status **Nicht gelistet** (`UNLISTED`), im Onlineshop veröffentlicht
   (sonst liefert `all_products['formzuschlag']` nichts und der Konfigurator sperrt jede Form mit Zuschlag). Tags
   `service` und `ohne-rabatt`. Kein Bild, keine Kategorie (die Importprüfung lässt Hilfsprodukte mit `service` aus).
3. **Metafeld-Definition** `service.formzuschlag` (Produkt, Typ JSON) mit **Storefront-Zugriff** anlegen – ohne Zugriff
   sieht das Theme kein Metafeld und berechnet keinen Zuschlag (die Bestellprüfung im Control Center meldet das dann als
   fehlenden Zuschlag).
4. **Theme deployen** (dieser Branch nach dem Merge), danach Warenkorb mit einer Sonderform prüfen.
5. **Werte je Produkt** setzen (Preisänderung = Freigabe des Inhabers). Gegenprobe: Konfigurator zeigt den Hinweis, der
   Warenkorb hat die Zuschlagzeile, `npm run -s masstepich:guard` bleibt grün.

### Kante im m²-Preis enthalten (`service.kante_inklusive`)

Normalfall bei `Ketteln`: Die Kante kommt als zweite Warenkorbzeile dazu (Produkt `kettelservice`, Preis je
0,01 lfm, Block-Einstellung `kettelservice_produkt`), und ab-Preis sowie Kategorie-Rechner rechnen sie ein.
Ist der Kettelservice konfiguriert, aber nicht kaufbar, sperrt der Konfigurator den Kauf (TP-005).

Manche Hersteller-Ware hat einen UVP je m², der die Kettelung schon enthält. Dafür trägt das Einfassprodukt
`service.kante_inklusive = true` (Produkt-Metafeld, Typ boolean). Dann gilt:

- Konfigurator (`blocks/tp-einfass-konfigurator.liquid`, `assets/tp-einfass-konfigurator.js`): keine
  Kettelservice-Zeile, keine Kantenkosten, der Mindestpreis hebt allein die Fläche an. Der Preishinweis nennt
  „Kettelung … im Quadratmeterpreis bereits enthalten“. Die Line-Item-Properties bleiben vollständig
  (Einfassung: Gekettelt, Kante umlaufend, Garn) und bekommen zusätzlich `Kettelung: im m²-Preis enthalten`.
  TP-005 greift hier nicht, denn der Kettelservice wird gar nicht geladen.
- ab-Preis (`snippets/tp-teppich-ab-preis.liquid`) und Kategorie-Rechner (`snippets/tp-teppich-rechner-daten.liquid`
  liefert `kante_inkl`, `assets/tp-teppich-rechner.js`) zählen keine Kante dazu.
- Entscheidungsregel einmal im Rechenkern: `TPMass.kettelSeparat(art, kanteInklusive)`.
- Nur echtes `true` zählt. Fehlt das Feld, ist es `false` oder ist die Art nicht `Ketteln`, bleibt alles wie bisher.
- Tests: `tp-einfass-kettelservice-validierung`, `tp-teppich-ab-preis`, `tp-teppich-rechner-fertig`,
  `masstepich-rechnung`, `tp-einfass-fertig-pauschale`.

### Feste Bandfarbe (`service.bandfarbe_fest`, ab 2026-10-10)

Normalfall bei `Einfassband` und `Paspelband`: Der Kunde wählt eine Bandfarbe aus `snippets/tp-bandfarben`, ohne
Wahl bleibt der Warenkorb-Knopf gesperrt („Bitte Bandfarbe wählen“).

Manche Hersteller arbeiten das Band immer in der empfohlenen Farbe der Qualität. Dafür trägt das Einfassprodukt
`service.bandfarbe_fest` (Produkt-Metafeld, Text, ohne Metafeld-Definition), z. B. „Ton in Ton (Herstellerempfehlung)“.
Ist der Wert nach `strip` nicht leer, gilt:

- Konfigurator (`blocks/tp-einfass-konfigurator.liquid`, `assets/tp-einfass-konfigurator.js`): kein Schritt
  „Bandfarbe“, keine Farbpunkte, stattdessen der Hinweis „Bandfarbe: <Wert>“ unter den Maßen. Der Kauf hängt an
  keiner Bandwahl; die Line-Item-Property `Bandfarbe` ist der feste Wert (auch in `_Zuschnitt`). Die Vorschau zeigt
  das Band aus dem Material, leicht abgesetzt, statt der gestrichelten „noch wählen“-Kante.
- ab-Preis (`snippets/tp-teppich-ab-preis.liquid`) und Kategorie-Rechner (`snippets/tp-teppich-rechner-daten.liquid`,
  `assets/tp-teppich-rechner.js`): unverändert – sie rechnen ohne Band (das Band steckt im m²-Preis) und setzen
  keine Bandauswahl voraus.
- Nur bei `Einfassband`/`Paspelband`. Fehlt das Feld oder ist es leer, bleibt alles wie bisher.
- Tests: `qa/tests/tp-einfass-bandfarbe-fest.test.mjs`.

### Chip-Beschriftung (`service.einfass_label`, ab 2026-10-10)

`blocks/tp-einfass-wechsel.liquid` beschriftet die Chips fest nach Art (Cover, Gekettelt, Einfassband, Paspelband).
Trägt ein Produkt der Gruppe `service.einfass_label` (Text), steht dieser Wert auf seinem Chip – auf der eigenen
Seite (aktiver Chip) wie auf den anderen Seiten der Gruppe (Link). Leer oder fehlend: feste Beschriftung.
Tests: `qa/tests/tp-einfass-wechsel-label.test.mjs`.

## Musterprodukt

Der Muster-Aufruf führt auf `/pages/muster?produkt=<handle>`. Gibt es kein `muster-<handle>`, nimmt der
Musterkonfigurator das Musterprodukt des Teppichbodens (`service.einfass_basis`), sofern es die Farbe führt, erst
danach `kostenloses-muster`. Details: `domains/shopify/benachrichtigungen/musterartikel.md`.

Bestellt der Lieferant Muster nach seiner Bezeichnung (`muster.nachBezeichnung` in den Stammdaten), braucht jede
Variante `einkauf.farbname`, sonst hält die Musterautomatik das Muster zurück. Kein Importweg setzt das Feld von
selbst; `npm run -s import:pruefen` meldet fehlende Werte (Regel `muster-bezeichnung`: neue Produkte als Fehler, Altbestand als eine Hinweiszeile).

## Werkzeuge

```
npm run masstepich:plan -- --snapshot <produkte.json>                 # Plan, führt nichts aus
npm run masstepich:guard                                              # Theme
npm run masstepich:guard -- --snapshot <produkte.json>                # zusätzlich Produktdaten
node --test qa/tests/masstepich-*.test.mjs
```

Die Freigabeliste liegt zusammen mit Aufschlag und Preisen in einer internen Konfiguration außerhalb des
Repositorys, und zwar **je Variante**: Eine später hinzugekommene Farbe ist nicht freigegeben.

Bei jedem Konflikt plant der Planer für diese Farbe bzw. dieses Produkt nichts. Konflikte sind:
- ein mehrdeutiger Preis,
- ein von Hand gesetzter Wert, auch an einer Wunschmaß-Variante,
- eine neue Variante,
- verschieden breite Rollen je Farbe,
- eine cm-genaue Meterware,
- ein Lieferantenname im Titel.

Die Entscheidung trifft dann ein Mensch.

## Stolperfallen, die hier schon Zeit gekostet haben

- `<svg>` hat keine Eigenschaft `hidden`. `svg.hidden = false` setzt nur eine JS-Eigenschaft, das Attribut
  bleibt stehen. Deshalb `setAttribute('hidden', '')` bzw. `removeAttribute('hidden')` verwenden.
- Zahlenfelder im Block-Schema erlauben nur eine Nachkommastelle. `18.75` bricht den Theme-Push. Die
  Deckung der Haftunterlage ist deshalb ein Textfeld „18,75“.
- Die Farbnummer steht in `custom.farbcode` und weicht teils von der SKU-Endung ab (`99` statt `099`). Neue
  Varianten kopieren die Metafelder von der Meterware-Variante, statt die Nummer aus der SKU abzuleiten.

## Vor dem Veröffentlichen offen

1. Preise je Einfassart (und Mindestpreis). Solange sie fehlen, legt der Plan die Produkte nicht an.
2. Warenkorb-Zähler: Einheiten zu 0,01 m² zählen als Stückzahl (1000 statt 1). Das gilt schon heute für
   jedes cm-genaue Produkt und muss vor dem Veröffentlichen der Einfassprodukte gelöst sein.
3. Die Raummaß-Variante erscheint wie jede Variante im Google-Feed. Ob sie ausgeschlossen wird, ist zu entscheiden.
4. Produkt für Kettelleisten fehlt noch. Solange es fehlt, erscheint der Schritt nicht.
5. `templates/product.rolle.json`: Block-Einstellungen (Kettelleisten, Haftunterlage) erst nach dem Merge von PR #191 setzen.
6. **Reihenfolge:** Wunschmaß-Varianten erst anlegen, wenn dieser Code live ist. Der bisherige Rechner erkennt
   eine Breitenoption mit dem Wert „Wunschmaß“ nicht mehr als Breite und zeigt dann nur noch eine feste Breite.
7. Schnellkauf und Variantenwähler außerhalb des Rechners prüfen (Kollektionskarten, Quick-Add):
   „Wunschmaß“ darf dort nicht wählbar sein. Sonst landet 1 m² ohne Maßangabe im Warenkorb.

## Gruppen auf der Kategorieseite (2026-10-02)

Die Seite Teppich nach Maß zeigt die Qualitäten nicht mehr als ein Raster, sondern in Gruppen: oben
Wegweiser-Karten (`sections/tp-teppiche-gruppen`), darunter je Gruppe eine Reihe
(`tp-zubehoer-produkte`, Einstellung „Teppich-Gruppe“). Die Zuordnung steht allein in
`snippets/tp-teppich-gruppe` und kommt aus den Daten des Teppichbodens (`service.einfass_basis`) –
mit einer Ausnahme vorweg: Design-Teppiche.

| Gruppe | Regel | Stand |
|---|---|---|
| Design-Teppiche | `service.einfassung` = Fertig (Wunschmaß vom Hersteller, gemustert, bis 200 cm breit, kein Teppichboden dahinter). Geht allen anderen Regeln vor. Kennung `design`, Anker `#design`, Reihe `tp_gruppe_design` direkt vor „Weitere Qualitäten“ (2026-10-10). | neu; bis dahin unter „Weitere“ (dort live 28 am 10.10.) |
| Natur | erstes `custom.fasermaterial` Naturfaser (Schurwolle, Sisal …) oder `custom.arten` = Wolle | 14 |
| Extra flauschig | `custom.konstruktion` Velours und `custom.florhohe` ab 10 mm | 8 |
| Weich | Velours unter 10 mm | 13 |
| Fest & robust | Schlinge oder Nadelvlies | 15 |
| Weitere Qualitäten | keine Regel greift (Daten fehlen) – Reihe erscheint nur dann | 0 |

Neue Teppiche ordnen sich selbst ein, sobald Konstruktion, Florhöhe und Faser am Teppichboden gepflegt
sind. Wie der Mass-Rechner liest die Seite höchstens 50 Produkte der Kollektion.

Die Wegweiser-Karten stehen ab 900 px in einer Reihe, gleich breit, egal ob 4 oder 5 Gruppen Teppiche
haben. Darunter zwei Spalten; bei ungerader Anzahl nimmt die letzte Karte die volle Breite
(`assets/tp-teppiche.css`). Tests: `qa/tests/tp-teppich-gruppe.test.mjs`.

## Wunschmass vom Hersteller (Art „Fertig“, ab 2026-10-08)

Fuer Lieferant B fertigt der Hersteller den Teppich nach Mass und fasst ihn ein; wir
schneiden nichts zu. Template `product.wunschmass-fertig` (Basis `dekofell`, Konfigurator
statt Groessenkarten, keine Empfehlungen, kein Muster).

| Feld | Wert |
|---|---|
| `service.einfassung` | `Fertig` |
| `service.max_breite_cm` | 200 (Paketversand: kuerzere Seite = Rollenlaenge) |
| `service.max_laenge_cm` | 600 |
| `service.kg_pro_qm` / `service.max_gewicht_kg` | kg je m² laut Datenliste / 30 – nur gemeinsam |
| `service.formen` | `["Rechteck"]` (Rund/Oval erst nach Bestaetigung je Qualitaet) |
| `custom.preis_pro_001_qm` | true; Variantenpreis = UVP je m² / 100 |

- Keine Basisvariante, kein Kettelservice. Der Guard (`scripts/masstepich/guard.mjs`) prueft
  fuer `fertig` nur Preisflag, Grenzen, Gewichtspaar und Formen.
- Pauschale je Teppich (Dropship-Gebuehr des Lieferanten, Inhaber 2026-10-08: 14,99 €):
  Produkt `wunschmass-pauschale`, Block-Einstellung `pauschale_produkt`. Sie geht mit
  Menge 1 unter derselben `_Gruppe` in den Warenkorb und steckt im ab-Preis. Ist sie
  konfiguriert, aber nicht kaufbar, sperrt der Konfigurator den Kauf.
- Gewichtsgrenze: abgerechnete Flaeche × kg/m² ≤ Hoechstgewicht, sonst Meldung mit der
  groesstmoeglichen Flaeche.
- Tests: `qa/tests/tp-einfass-fertig-pauschale.test.mjs`, `masstepich-rechnung` (Gewicht),
  `masstepich-plan` (Guard).

## Produktseite: Datenblock, Muster, strukturierte Daten (2026-10-08)

Gemeinsame Vorlage `templates/product.einfassung.json` (alle Teppiche nach Maß mit Ketteln, Einfassband,
Paspelband, Cover; **nicht** `product.wunschmass-fertig.json`).

| Was | Wie |
|---|---|
| Technische Daten | Akkordeonzeile „Technische Daten“ vor dem Beschreibungstext, darin `tp-produktinfo-tabelle` wie auf der Meterware-Seite. Der Teppich trägt selbst keine `custom.*`-Merkmale: je Zeile gilt der Wert am Produkt, sonst der des Teppichbodens (`service.einfass_basis`). Fehlt er dort, fehlt die Zeile (Stand: Fußbodenheizung ist an den Teppichböden noch nicht gepflegt, also keine Zeile). |
| JSON-LD `additionalProperty` | `snippets/tp-produkt-merkmale-json.liquid` bekommt den Teppichboden als `basis` und wendet dieselbe Regel an wie die Tabelle. |
| JSON-LD `FAQPage` | `snippets/tp-faq-beschreibung-structured-data.liquid` liest die Gruppe `<h3>Häufige Fragen</h3>` mit `<h4>`-Fragen aus dem sichtbaren Beschreibungstext und nimmt die Kauffragen aus `snippets/tp-mass-faq` davor. Nur auf den Vorlagen `einfassung` und `wunschmass-fertig`; ohne jede Frage kein Knoten. |
| JSON-LD `availability` | Produkt-Tag `auslauf` (wie der Hinweis in `tp-aktion-hinweis`): lieferbare Varianten melden `LimitedAvailability`, nicht lieferbare `OutOfStock`. Gilt in `tp-product-structured-data` für alle Produkte mit dem Tag, nicht nur für Teppiche nach Maß. |
| Muster-Aufruf | `tp-muster-cta` steht direkt unter der Farbwahl (Schritt 1), nicht mehr unter dem Rechner. Einstellungen und Ziel unverändert; die Zeile „Fragen zu Ihrem Maß? Beratung“ gehört zum Block und wandert mit. |
| Preisbeispiele | Block `tp-mass-preisbeispiele` direkt vor dem Konfigurator (auch `product.wunschmass-fertig.json`): drei Maße mit Endpreis inklusive der Kante dieses Produkts, schon im HTML. Vorrang 160 × 230, 200 × 300, 300 × 400 cm; passt ein Maß nicht, rückt das nächstkleinere nach (`snippets/tp-mass-preisliste`). Gerechnet wird in `snippets/tp-mass-beispiel`, derselben Quelle wie JSON-LD und Feed. Keine Rechnung für den Kunden (Entscheidung 2026-09-20). Beim Farbwechsel holt `assets/tp-mass-kaufangaben.js` die Serverausgabe neu. Format-Seiten: `sections/tp-format-seite` mit ausgewählten Qualitäten (Einstellung `beispiele` in `templates/page.teppich-format.json`), bewusst ohne Schleife über die Kollektion. |
| Kauffragen | Block `tp-mass-faq` vor dem Beschreibungstext: Preis, Lieferzeit (nur `service.lieferzeit`, sonst keine Frage), Bestellweg, Muster nur als Zusatzsatz. Text und JSON-LD kommen aus `snippets/tp-mass-faq`; im FAQPage-Knoten stehen sie vor den Fragen aus dem Beschreibungstext, die Seite behält genau einen Knoten. Beim Farbwechsel übernimmt `assets/tp-mass-kaufangaben.js` den Knoten aus der Serverausgabe; das erste HTML stimmt schon, weil Knoten und Block dieselbe Variante rendern. |
| Kopfpreis | Sichtbar ist nur „ab X €, z. B. 80 × 150 cm, inkl. Kettelung“ bzw. der Live-Gesamtpreis des Rechners. Darunter steht die Lieferzeit aus `service.lieferzeit`, schon vor der Maßeingabe; beim ab-Preis weicht sie mit ihm, dann nennt sie der Preishinweis des Konfigurators. Der Preis je m² erscheint nur noch im Rückfall, wenn sich der ab-Preis nicht belegen lässt (`snippets/tp-teppich-ab-preis`, Entscheidung 2026-09-20). |

Das JSON-LD nennt den Preis je m² (`offers.price` = Variantenpreis × 100, mit `UnitPriceSpecification` je 1 MTK).
Das ist der einzige belegte Einheitspreis dieser Produkte und bleibt unverändert; sichtbar auf der Seite steht der
ab-Preis für ein Beispielmaß. Tests: `qa/tests/produkt-jsonld-massteppich.test.mjs`,
`tp-produkt-merkmale-basis.test.mjs`, `einfassung-template-reihenfolge.test.mjs`.
