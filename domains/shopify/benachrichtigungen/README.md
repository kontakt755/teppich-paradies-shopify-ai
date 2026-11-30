# Großhändler-ID und interne Bestell-E-Mail

Stand: 2026-09-15. Geprüft gegen den Live-Shop.

## Wo die Großhändler-ID gepflegt wird

Sie existierte bereits — es musste nichts neu angelegt werden.

| Ebene | Feld | Typ | Storefront-Zugriff |
|---|---|---|---|
| Produkt | `grosshandel.sku` („Großhändler-ID") | Einzeltext | **NONE** |
| Variante | `lieferant.lieferant_a_artikelnummer` | Einzeltext | **NONE** |
| Variante | `lieferant.lieferant_b_artikelnummer` | Einzeltext | **NONE** |

Gepflegt wird im Shopify-Admin auf der Produktseite unter „Metafelder".
Das Produktfeld ist die Regel; die beiden Variantenfelder sind für den Fall
gedacht, dass eine einzelne Farbe eine abweichende Artikelnummer hat. Die
E-Mail bevorzugt deshalb die Variante und fällt auf das Produkt zurück.

**Abdeckung (2026-09-15):** 405 von 406 aktiven Produkten haben eine
Großhändler-ID. Es fehlt genau eines: **Piumera Teppich nach Maß**
(`gid://shopify/Product/…`, Typ „Teppich nach Maß"). Das ist ein Maßprodukt;
ob es überhaupt eine eigene Großhändler-ID bekommt, ist eine Einkaufsfrage.

## Dass Kunden sie nicht sehen — geprüft, nicht angenommen

1. Alle drei Felder stehen auf Storefront-Zugriff `NONE`. Damit sind sie über
   die Storefront-API nicht abrufbar.
2. Im Theme wird keines der drei Felder ausgegeben (`grep` über `blocks`,
   `sections`, `snippets`, `templates`, `layout`). Das Theme liest aus dem
   Namensraum `lieferant` nur `wunschmass` und `kettelung` — zwei Ja/Nein-Werte
   ohne Bezug zur Bezugsquelle.
3. Gegenprobe an der Live-Storefront: zwei Produktseiten abgerufen, 0 Treffer
   für den Klartext der Großhändler-ID und 0 Treffer für die Feldnamen. Das
   öffentliche `/products/<handle>.js` enthält überhaupt keine Metafelder.

### Entschieden: die Varianten-SKU bleibt, wie sie ist

Die Großhändler-ID setzt sich bei den Rollenware-Produkten aus den
Artikelnummern zusammen, die zugleich als **Varianten-SKU** im Shop stehen
(Beispiel: SKU `CVEXPGR02_130`, und derselbe Code steht in der Großhändler-ID).
Shopify gibt Varianten-SKUs immer öffentlich aus — sie stehen im Produkt-HTML
und in `/products/<handle>.js`. Belegt am 2026-09-15 an zwei Produktseiten.

Der *beschreibende* Teil der Großhändler-ID (Produktlinie, Qualität, Farbnummer
des Lieferanten) tritt **nicht** aus. Der Artikelcode selbst schon.

**Entscheidung des Inhabers am 2026-09-15: bleibt unverändert.** Ein solcher
Code ist ohne den passenden Lieferantenkatalog bedeutungslos, und die SKUs
hängen am Lieferantenabgleich, am Google-Feed und an den eigenen
Bestellprozessen. Der Punkt ist damit geschlossen und nicht erneut
aufzuwerfen — wer ihn wieder findet, findet einen bekannten und bewusst
akzeptierten Zustand, keinen neuen Befund.

## Wie die interne Bestell-E-Mail funktioniert

Umgesetzt über die **eingebaute Mitarbeiterbenachrichtigung „Neue Bestellung"**
— ohne App, ohne externen Dienst, ohne laufende Kosten.

Warum nicht Shopify Flow: Flow ist in diesem Shop nicht installiert (Stand
2026-09-15 sind nur Search & Discovery sowie Google & YouTube installiert).
Eine App zu installieren wäre eine storeweite Änderung für etwas, das Shopify
bereits mitbringt.

Warum das die Kunden-E-Mails nicht berührt: Die Mitarbeiterbenachrichtigungen
sind eigene Vorlagen. Bestellbestätigung, Versandbestätigung und Rechnung an
den Kunden sind davon getrennt und werden nicht angefasst.

Die E-Mail enthält Bestellnummer, Bestelldatum, Name und Kontaktdaten des
Kunden, Lieferadresse sowie je Artikel Menge, Variante, SKU und Großhändler-ID.
Fehlt die ID, steht dort in Rot **„Großhändler-ID fehlt"**.

### Musterbestellungen — der Fall, der die Vorlage sonst unbrauchbar macht

Die häufigste Bestellart im Shop ist die kostenlose Musterbestellung. Ihre
Bestellzeile ist das Sammelprodukt „Kostenloses Muster" (SKU `TP-MUSTER-000`),
das selbst keine Großhändler-ID trägt — das tatsächlich bestellte Produkt steht
in den Line-Item-Properties (`Produkt`, `Farbe`, `_Quellprodukt`).

Ohne Sonderbehandlung stünde bei fast jeder Bestellung „Großhändler-ID fehlt",
obwohl die ID am Quellprodukt existiert. Die Vorlage erkennt diesen Fall und
weist stattdessen den Handle des Quellprodukts aus. Nachladen kann sie das
Quellprodukt nicht: `all_products` gibt es in Benachrichtigungsvorlagen nicht.

### Einsetzen (noch offen, 2 Minuten im Admin)

1. Shopify Admin → **Einstellungen → Benachrichtigungen**
2. Abschnitt **Mitarbeiterbenachrichtigungen** → **Neue Bestellung** → *Code bearbeiten*
3. Den Inhalt von `interne-bestellmail-block.liquid` **unmittelbar vor `</body>`**
   einfügen. Sonst nichts ändern.
4. Speichern, dann **Testbenachrichtigung senden** und die Tabelle prüfen.
5. Unter *Empfänger* sicherstellen, dass die gewünschte interne Adresse eingetragen ist.

Das konnte in dieser Sitzung nicht selbst erledigt werden: der Hauptbereich des
Shopify-Admin rendert im automatisierten Browser nicht, und für
Benachrichtigungsvorlagen gibt es keine Admin-API-Mutation.

### Was an der Vorlage geprüft ist

Gerendert mit LiquidJS gegen vier Fälle, Aufbau der Fixture nach echten
Bestelldaten aus `#1003`/`#1004`:

| Fall | Erwartung | Ergebnis |
|---|---|---|
| ID am Produkt | ID erscheint | ok |
| ID an der Variante *und* am Produkt | Variante gewinnt | ok |
| Musterbestellung | Quellprodukt statt Fehlmeldung | ok |
| Produkt ganz ohne ID | „Großhändler-ID fehlt" | ok |

Der vierte Fall schlug beim ersten Lauf fehl: `{% assign x = blank %}` erzeugt
in Liquid keinen Wert, der sich gegen `blank` vergleichen lässt — die Zeile
rutschte in den Muster-Zweig. Seither wird mit einem leeren String gearbeitet.

Nicht geprüft ist der tatsächliche Versand: dafür braucht es die
Testbenachrichtigung aus Schritt 4.

## Maßprüfung: Menge gegen Maß (#357)

Bei Zuschnittware, Teppich nach Maß und Kettelservice steckt das Maß **in der
Menge** der Bestellzeile. Die Mengensperre im Warenkorb wirkt nur in der
Oberfläche; ein direkter Aufruf von `/cart/change.js` senkt die Menge und damit
den Preis (belegt am 2026-09-16: 724,00 € → 90,89 €). Inhaberentscheidung
2026-09-19: keine Validation Function im Checkout, sondern diese Prüfung als
Auffangnetz **vor dem Zuschnitt**.

Die interne Mail rechnet je Zeile nach und zeigt es in der Spalte „Maßprüfung".
Passt eine Zeile nicht, steht über der Tabelle rot **„MENGE PASST NICHT ZUM
MASS – NICHT ZUSCHNEIDEN"**. Die Bestellung wird nicht blockiert.

| Zeile | Soll-Menge | Quelle des Maßes |
|---|---|---|
| Meterware / Raummaß | Breite × Länge: ganze m² aufgerundet, 0,01 m² **kaufmännisch gerundet** (so rechnet der Rollenrechner: 365 × 302 cm = 1102) | `Rollenbreite` oder `Ihre Breite`, `Gewünschte Länge` |
| Teppich nach Maß | umschließendes Rechteck in 0,01 m², **aufgerundet** (201 × 301 cm = 606) | `Maße` |
| Teppich Wunschmaß (Teppich-Vorlage) | **echte** Fläche in 0,01 m² – Rechteck/Quadrat exakt, rund und oval über π/4 (355/452); Formzuschlag darf die Menge erhöhen | `Breite`+`Länge`, `Durchmesser` oder `Seitenlänge`, dazu `Form` |
| Kettelservice | Umfang in 0,01 m (Rechteck exakt, rund über 355/113, oval nach Ramanujan mit ganzzahliger Wurzel, 3 cm Spiel; „Oval mit geraden Seiten“ 2 × (lang − kurz) + Kreis der kurzen Seite, „Halbrund“ Bogen + gerade Seite; alle weiteren Formen wie Rechteck) | `Maße` der **Hauptzeile** derselben `_Gruppe` |
| Fußleiste | Länge in m | `Länge` |
| Profile nach Maß (`custom.preis_pro_001_lfm`) | **genau** Länge je Stück × Anzahl in 0,01 m (cm); zu viel ist ebenfalls ein Alarm, weil dann offen ist, was zugeschnitten wird. Ohne `Länge je Stück`: „Maßangabe fehlt“. Die Zeile zeigt „Zuschnitt: N × L cm“ und „Bohrung“ | `Länge je Stück`, `Anzahl` – den Zweig wählt das Metafeld, nicht die Properties |
| Haftunterlage, Stückware, Muster | keine Prüfung – die Menge *ist* die Bestellung | – |

Drei Regeln, die nicht aufgeweicht werden dürfen:

1. **Gerechnet wird aus den Maßen, nie aus der Property „Fläche".** Zugeschnitten
   wird nach den Maßen, und die Flächenangabe ließe sich über dieselbe API
   mitfälschen.
2. **Ob die Menge ganze m² oder 0,01 m² zählt, entscheidet das Produkt-Metafeld
   `custom.preis_pro_001_qm`** – nicht der Property-Name, den der Besteller
   kontrolliert.
3. **Gemeldet wird nur „zu wenig".** Eine höhere Menge ist der Mindestpreis und
   in Ordnung.

Nicht lesbare Maße, ein Kettelservice ohne seinen Teppich und ein Produkt mit
`preis_pro_001_qm` oder `preis_pro_001_lfm` **ganz ohne Maßangabe** lösen ebenfalls den Alarm aus –
wer alle Properties entfernt, entkommt der Prüfung so nicht.

**Grenzen:** Das hilft nur, solange jemand die Mail liest, bevor Ware bestellt
oder zugeschnitten wird. Wer Menge *und* Maße zusammen fälscht, bestellt einen
kleineren Teppich zum richtigen Preis – kein Schaden. Geht die Bestellung
irgendwann automatisch an den Lieferanten, braucht es die Validation Function.

Geprüft: `qa/tests/bestellmail-masspruefung.test.mjs` rendert die Vorlage mit
LiquidJS gegen 12 ehrliche und 16 manipulierte bzw. defekte Bestellungen
(beide Rechner, alle vier Formen).
LiquidJS ist nicht Shopifys Liquid (Beispiel: int/int rundet nur Shopify von
selbst ab, deshalb steht überall `floor`) – nach dem Einsetzen im Admin immer
die Testbenachrichtigung senden.

**Beim Einsetzen:** Der Block ersetzt den bisherigen internen Block vollständig
(von `<div style="margin-top:32px;…` bis zum zugehörigen `</div>` vor
`</body>`). Nicht zusätzlich einfügen, sonst steht die Übersicht doppelt da.

## Der Feldname steht an drei Stellen und muss überall gleich sein

Der Anzeigename der Definition heißt seit 2026-09-16 **„Großhändler-ID"**.
Vorher hieß er „Großhandels-ID", während die E-Mail-Vorlage schon
„Großhändler-ID" sagte — zwei Namen für dasselbe Feld, einer davon auf dem
Lagerausdruck.

Wer den Namen erneut ändert, muss an drei Stellen denken:

1. **Die Metafeld-Definition** (Admin → Einstellungen → Metafelder und
   Metaobjekte). Ändert die Beschriftung auf der Produktseite.
2. **Die E-Mail-Vorlage** in `interne-bestellmail-block.liquid` — dort steht
   der Name als Überschrift und als Spaltentitel fest im Text.
3. **Die Kommissionierliste.** Und hier die Falle: Shopify speichert den
   Spaltennamen zum Zeitpunkt des Hinzufügens. Eine spätere Umbenennung der
   Definition wirkt dort **nicht** rückwirkend — die Spalte muss entfernt und
   neu hinzugefügt werden, sonst steht der alte Name weiter auf dem Ausdruck.
   Genau so ist es am 2026-09-16 aufgefallen.

## Kundenseitige Bausteine (Shop 2.0, 2026-09-22)

| Datei | Vorlage im Admin | Einsetzen |
|---|---|---|
| `bestellbestaetigung-block.liquid` | Kundenbenachrichtigungen → Bestellbestätigung | nach dem Header, Standard-Einleitung entfernen; Betreff und Sie-Fußzeile siehe Kopfkommentar |
| `bestellbestaetigung-menge.liquid` | Kundenbenachrichtigungen → Bestellbestätigung | in der Standard-Artikelliste direkt nach jeder Stelle, die `line_display` setzt (Kopfkommentar) |
| `versandbestaetigung-block.liquid` | Kundenbenachrichtigungen → Versandbestätigung | nach dem Header; Standard-Trackingblock darf bleiben |
| `interne-bestellmail-block.liquid` | Mitarbeiterbenachrichtigung → Neue Bestellung | vor `</body>` (jetzt mit Bestelltyp und Beratungsblock) |

Beide Kundenbausteine erkennen Muster/Ware/Mischbestellung selbst (SKU `M-…`,
`TP-MUSTER-000`, Property `_Muster_ID`) und lesen die Warenkorb-Angaben
(`Beratung`, `Telefon`, `Rückruf`, `Maßprüfung`, `Verlegung`) aus den
Bestellattributen.

Stand 2026-10-26 (Rundgang, #25/#26): Die Bestellbestätigung verspricht keine
Sendungsverfolgung mehr, hat einen eigenen Abholtext (`delivery_method ==
'pick-up'`, Saarlandstraße 73–81, Öffnungszeiten), kennzeichnet Herstellermuster
(SKU `M-VW-`, `M-JAB-`) als „direkt vom Hersteller“ und nennt je Warenposition die
Lieferzeit aus `service.lieferzeit`, wenn sie gepflegt ist. Maßzeilen (Teppich nach
Maß, Meterware, Kettelservice, Längenware) erscheinen in der Versandbestätigung
mit Maß und Fläche statt als „775 ×“; für die Standardliste der Bestellbestätigung
setzt `bestellbestaetigung-menge.liquid` die Stückzahl.

Stand 2026-10-28: Die Bestellbestätigung verlinkt je Warenposition den passenden
Kurz-Ratgeber als PDF („Ihr Ratgeber zur Bestellung“, Zuordnung über den
Produkttyp). Inhalte, Druck und Zuordnung: `../ratgeber-pdf/README.md`.

### Was im Admin wirklich steht (abgeglichen 2026-10-28)

- **Bestellbestätigung:** `bestellbestaetigung-block.liquid` steht 1:1 im Admin
  (vorher lag dort noch der Stand vom 22.09.: Zusage „E-Mail mit
  Sendungsverfolgung“, kein Abholtext, keine Herstellermuster, keine Lieferzeit).
  `bestellbestaetigung-menge.liquid` ist an allen drei `line_display`-Stellen
  eingesetzt, die Fußzeile ist in Sie-Form. Den eigenen Knopf „Bestellstatus
  ansehen“ gibt es nicht, weil die Standardvorlage „Bestellung ansehen“ zeigt.
- **Versandbestätigung:** Im Admin steht eine bewusst gekürzte Fassung des
  Blocks vom 22.09. – ohne Tracking-Teil, ohne „Inhalt dieser Sendung“, ohne
  Bestellstatus-Link, dafür mit „Fragen zur Lieferung? Rufen Sie uns an“. Der
  Repo-Block mit Maßzeilen (#26) ist dort also nicht aktiv. Offen: die
  Standardliste dort zeigt Maßware weiter mit der Menge (z. B. „× 775“).
  Seit 29.10. steht die Fußzeile in Sie-Form („Wenn Sie Fragen haben, antworten
  Sie einfach auf diese E-Mail oder schreiben Sie uns an …“). Auch die
  `email_title`-Varianten oben sind in Sie-Form; sie erscheinen nur im
  HTML-Titel. Betreff im Admin: „Eine Sendung aus der Bestellung {{ name }} ist
  unterwegs“. Die Zeile „Trackingnummer“ erscheint nur, wenn eine Nummer
  eingetragen ist. Musterbriefe aus der Packstation haben keine (#1811).
  **Stand 2026-11-19 (abgeglichen per Prüfsumme):** Der Absatz oben ist
  überholt – im Admin steht `versandbestaetigung-block.liquid` 1:1, also mit
  Tracking-Teil, Speditionshinweis, Maßzeilen und Bestellstatus-Link.
- **Musterkasten in der Versandbestätigung (seit 2026-11-19, Freigabe Inhaber):**
  Zwischen den Markierungen `TP-MUSTER-VERSANDMAIL START/ENDE`, nach dem
  Speditionshinweis und vor „Inhalt dieser Sendung“. Erscheint nur, wenn in
  dieser Sendung ein Muster steckt (SKU `M-…`, `TP-MUSTER-000`, Property
  `_Muster_ID`): je Muster ein Link auf die Farbe und ein Knopf zum Rechner
  (`utm_campaign=muster-versandmail`), Telefonnummer, Satz zum
  Widerspruchsrecht. Kein Rabatt, keine Preise – einzige Ausnahme ist der
  Gutschein für den Musterversand (nächster Punkt). Der Block prüft die Stoppliste
  des Nachfass-Dienstes nicht. Rückbau: Text zwischen den beiden Markierungen
  löschen (Admin und hier).
- **Musterversand gegen Gebühr (Test 01.12.2026 bis 31.01.2027, Plan des
  Inhabers vom 19.11.2026):** Beide Kundenblöcke sagen bei Mustern nicht mehr
  „kostenlos“. Zwischen den Markierungen `TP-MUSTERGEBUEHR START/ENDE` steht
  ein Kasten mit dem Gutschein (4,99 € ab 150 € Warenwert, einmal einlösbar bis
  31.03.2027, nicht mit anderen Gutscheincodes kombinierbar). Er erscheint nur
  bei **reiner Musterbestellung mit bezahltem Versand** (`shipping_price > 0`),
  in der Bestellbestätigung mit dem bezahlten Betrag, in der Versandbestätigung
  im Musterkasten. Verzweigt wird über den Betrag, nie über das Datum: frühere
  Gratisbestellungen und Mischbestellungen (dort fällt keine Mustergebühr an)
  bekommen keinen Kasten. Die Blöcke können deshalb schon vor dem 01.12. im
  Admin stehen. Rückbau: Text zwischen den Markierungen löschen.
- **Der Gutscheincode steht nie im Repository.** Die Blöcke lesen ihn aus dem
  Shop-Metafeld `custom.muster_gutscheincode` (Text, ohne Definition; setzen
  per `metafieldsSet` auf die Shop-ID). Belegt am 2026-11-19 in der
  Admin-Vorschau beider Vorlagen: `shop.metafields.custom.<key>` liefert in
  Benachrichtigungsvorlagen direkt den Wert, `.value` ist dort leer – deshalb
  `feld.value | default: feld`. In der Versandbestätigung sind auch
  `shipping_price` (Cent) und `line_items` der Bestellung vorhanden. Ist das
  Metafeld leer, steht statt des Codes „Ihren Gutscheincode nennen wir Ihnen
  gern“ mit Telefonnummer. Repo-Datei und Admin-Fassung bleiben damit 1:1
  gleich, eine Ausnahme von der Prüfsummenregel ist nicht nötig.
  **Im Admin eingesetzt am 2026-11-19** (Freigabe des Benutzers im Chat): beide
  Blöcke stehen dort 1:1 wie hier, nach dem Speichern und Neuladen per SHA-256
  gegen die Repo-Dateien abgeglichen. Die Vorschau beider Vorlagen rendert
  ohne Liquid-Fehler. Den Kasten selbst zeigt sie nicht, weil die
  Beispielbestellung Ware enthält – echte Daten sieht er beim Testkauf am 01.12.

**Stand 2026-11-29 (Formzuschlag):** Interne Bestellmail, `bestellbestaetigung-menge.liquid` (drei Stellen) und
`versandbestaetigung-block.liquid` stehen im Admin auf dem Repo-Stand. Vor dem Ersetzen stimmte der Admin-Text
zeichengenau mit der vorigen Repo-Fassung ueberein.

Abgleich ohne Abschreiben: im Editor den Block über den Kopfkommentar suchen
und gegen `raw.githubusercontent.com/<repo>/<commit>/…` vergleichen
(Zeilen-Diff im Browser), dann nur ersetzen, wenn der Anker genau einmal trifft.

Prüfsumme (so gemacht am 2026-11-19): Der Editor ist CodeMirror, der ganze
Vorlagentext steht in `document.querySelector('.cm-content').cmView.view.state.doc`.
Den Block ab dem Kopfkommentar in der Länge der Repo-Datei (ohne Zeilenumbruch
am Ende) herausschneiden, SHA-256 bilden und mit dem der Datei vergleichen.
Die neue Fassung kommt ohne Abtippen in die Seite: Datei über ein eigens
angelegtes `<input type="file">` hochladen, dort lesen, Prüfsumme vergleichen
und per `view.dispatch({changes: …})` genau den alten Block ersetzen. Die
Vorschau rendert den ungespeicherten Stand, „Verwerfen“ stellt den alten wieder her.

Tests: `qa/tests/kundenmail-bloecke.test.mjs`,
`qa/tests/bestellmail-beratung.test.mjs`. Nach dem Einsetzen im Admin die
Testbenachrichtigung senden und eine Testbestellung (Tag `TESTBESTELLUNG`)
mit Beratung Ja prüfen.

## EU-Gewährleistungsmitteilung in der Bestellbestätigung (w-405)

Freigabe Inhaber 26.11.2026 (Wortlaut und Platz). Am Ende von
`bestellbestaetigung-block.liquid` steht zwischen
`TP-GEWAEHRLEISTUNG START/ENDE` die harmonisierte Mitteilung zur gesetzlichen
Gewährleistung (Anhang I DVO (EU) 2025/1960, Pflicht seit 27.09.2026) – in jeder
Bestellbestätigung (Ware, Muster, Abholung). Die Grafik der Kommission ist
unverändert (deutsche Fassung, als PNG, weil Outlook kein WebP zeigt), dazu der
Link auf europa.eu/youreurope/garantien, wie es die Leitlinien der Kommission
verlangen. Theme-Seite: PR #2275 (`tp-gewaehrleistung`).

**Im Admin eingesetzt am 2026-11-30** (Ja des Benutzers im Chat, PR #2438),
unabhängig von der verworfenen Mustergebühr. Die Grafik liegt als
`eu-gewaehrleistung-de.png` unter Inhalte → Dateien (pixelgleich mit der Datei
hier). Der Admin-Block stimmte vorher zeichengenau mit der vorigen
Repo-Fassung überein und steht nach Speichern und Neuladen zeichengenau auf
diesem Stand; Vorschau geprüft, Test-E-Mail gesendet. Weil der Block vor
Shopifys Standardteil steht, erscheint die Mitteilung **über** dem Knopf
„Bestellung ansehen“ und der Bestellübersicht, nicht ganz unten in der Mail.
Rückbau: Text zwischen den Markierungen samt der beiden Markierungszeilen löschen.

