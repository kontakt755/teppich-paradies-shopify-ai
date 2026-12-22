# Reste & Sonderposten als eigener Shopbereich

Stand 2026-12-22. Konzept plus Entwurf, nichts davon ist live. Baut auf `sonderposten.md`
Abschnitt 12 (Ausbaukonzept 10.11.) auf: Dort stehen Produktstruktur, Pflege und die sechs
Entscheidungen des Inhabers. Sie gelten weiter und werden hier nicht neu gefragt.

**Kurzfassung:** Das Lager ist gefüllt (18 Rollen, 1.434 m²), Besucher kommen inzwischen, aber
fast niemand legt etwas in den Warenkorb. Die Seite beantwortet die erste Frage nicht: „Reicht
das Stück für meinen Raum, und was kostet es dann?“ Der Entwurf beantwortet genau diese Frage
oben auf der Seite, für Bodenbelag und für den gekettelten Teppich.

## 1. Bestandsaufnahme

Alle Zahlen nur gelesen am 2026-12-22 (Admin API, ShopifyQL, GA4, Google Ads).

### Was da ist

| Art | Anzahl | Stand |
|---|---|---|
| Restrollen, aktiv | 18 | 1.434 m², Warenwert zum Onlinepreis rund 46.400 €; 13 Rollen 4 m breit, 5 Rollen 5 m; Restlänge 4 bis 30 m; 24,95 bis 41,95 €/m², 27 bis 52 % unter UVP |
| Kettelteppich nach Maß aus der Rolle | 18 | je Rolle ein eigenes Produkt, auf der Reste-Seite ohne eigene Karte |
| Restrollen im Entwurf | 4 | 317 m², warten auf richtige Fotos (Werkbank w-337) |
| Einzelstücke mit festem Maß | 0 | Technik fertig, Erfassung offen (w-014) |
| Auslaufware (Tag `auslauf`), aktiv | 56 | 28 Teppichboden, 23 Teppich nach Maß, 5 Klickvinyl |

Am 10.11. waren es 10 Rollen und 718 m². Alle 18 Rollen haben eine UVP und ein Fasermaterial.
5 Rollen haben keinen Farb-Tag (der Farbfilter zeigt sie nicht), 1 Rolle hat nur ein Bild.

### Wie Kunden hinkommen

| Weg | Stand |
|---|---|
| Hauptmenü | letzter Punkt „Angebote & Reste“, führt auf `restposten`; darunter Restrollen und vier Auslauf-Gruppen |
| Startseite | Band `start_restrollen`, führt auf `reste-sonderposten` |
| Kategorien | Rollen vorn in Teppichboden und Florarten, Plakette „Restrolle“ |
| Produktseite | Verweis „auch als Restposten“ nur bei gleichem Hersteller, höchstens zwei Rollen; bei der Hausmarke, also den meisten Teppichböden, nichts |
| Suche | „restrolle“, „reststück“ und „restposten“ führen hin, „sonderposten“ fehlt in der Wortliste (`snippets/tp-suche-thema.liquid`); in GA4 kaum benutzt (je 3 Ereignisse für „Sonderposten“ und „Auslegware restbestand“) |

### Aufrufe und Käufe, 60 Tage

| Was | Wert | Quelle |
|---|---|---|
| Aufrufe `reste-sonderposten` | 173 (Handy 132) | GA4, 24.10. bis 21.12. |
| Aufrufe `restposten` | 117 | GA4 |
| zum Vergleich: `teppichboden` | 3.233 | GA4 |
| Aufrufe der Rollen- und Kettelseiten aus Resten | 746 | GA4 |
| Besuche, die auf einer Reste-Seite oder Rolle beginnen | 258, davon **1** mit Warenkorb (0,4 %) | ShopifyQL, nur Menschen |
| Shop gesamt | 10.150 Besuche, 409 mit Warenkorb (4,0 %) | ShopifyQL, nur Menschen |
| Verkäufe | **2**: 12 m² Meterware (335,40 €), ein gekettelter Teppich (153,22 € ohne Kettelservice) | ShopifyQL |
| Shopping-Kampagne Restrollen, 12.11. bis 09.12. | 628 Klicks, 247 €, 0,2 zugeordnete Käufe; beendet (w-250) | Google Ads |

Der gekettelte Teppich zählt einmal: Die erste Bestellung hatte ein alter Flow storniert, sie
wurde am 20.11. ersetzt. GA4 misst nur mit Einwilligung, die echten Aufrufe liegen höher.

**Lesart:** Im November hieß der Befund „es fehlen Besucher“. Seitdem brachte die Kampagne
Besucher, und sie kauften nicht. Der Anteil mit Warenkorb liegt bei einem Zehntel des Shops.
Mehr Reichweite allein hilft also nicht. Dass die fehlende Maß-Antwort der Grund ist, ist eine
begründete Annahme, kein Beleg; Abschnitt 6 sagt, woran wir es messen.

### Was die heutige Seite nicht leistet

- Die Karte zeigt Rollenbreite, Restmenge und Restlänge. Ob das für 3,50 × 4,20 m reicht und was
  das Stück kostet, muss der Kunde je Rolle auf der Produktseite ausrechnen.
- Zwei Seiten (`restposten`, `reste-sonderposten`) zeigen Ähnliches; die Gruppen stecken in einem
  zugeklappten Menü „Unterkategorien“.
- Nach Restlänge oder Abstand zur UVP lässt sich nicht sortieren; Shopify kennt diese Werte nicht.
- Dass aus jeder Rolle ein gekettelter Teppich wird, steht klein auf der Karte.

## 2. Maßstab: was andere gut machen

Angesehen am 2026-12-22, nur als Vergleich, nichts übernommen.

| Shop | Gut | Für uns |
|---|---|---|
| Designer Carpet (UK), Resteseite | Länge und Breite stehen als Erstes in der Filterspalte, danach passt sich die Auswahl an; Karte nennt Maß, Stückpreis, UVP und Ersparnis; Teppich mit Einfassung aus dem Rest | Maß zuerst, Preis für das ganze Stück, Weg zum gekettelten Teppich |
| Online Carpets (UK), Remnants | eigener Hauptbereich mit Filtern für Farbe, Material, Länge und Breite, exaktes Maß im Produktnamen | Material und Länge als Auswahl |
| Bricoflor (DE), Restposten | Gruppen als Kacheln über der Liste, Filter Rollenbreite, Sortierung nach m²-Preis, Muster-Hinweis neben der Überschrift | Gruppen sichtbar statt im Klappmenü |

Unsere Stärken, die auf der Seite sichtbarer werden sollen: ein Laden, in dem die Rolle liegt, ein
Muster genau von dieser Rolle und die Kettelung mit sofortigem Endpreis.

## 3. Konzept

### Einstieg

1. **Gruppen als sichtbare Leiste** unter der Überschrift: Restrollen, Auslauf Teppichboden,
   Auslauf Teppich nach Maß, Teppichfliesen, Vinylboden, Reste-Regal im Laden, jeweils mit
   Anzahl. Leere Gruppen fehlen von selbst. Das setzt die Entscheidung „getrennte Gruppen“ vom
   10.11. um. Einzelstücke werden eine weitere Gruppe, sobald es welche gibt.
2. **Reste-Finder:** „Passt ein Rest in Ihren Raum?“ Zwei Maße, ein Knopf. Umschalter „Boden für
   den Raum“ oder „Gekettelter Teppich“.
3. **Treffer:** nur Rollen, die in einem Stück reichen, mit Stückmaß, Endpreis und Ersparnis
   gegenüber der UVP. Klick führt auf die Produktseite, das Raummaß steht dort schon im Rechner.
4. Darunter unverändert das Produktraster mit Filtern, die Beschreibung und der Laden.

### Sortierung

| Wunsch | Lösung |
|---|---|
| Größe | erst das Maß (blendet Unpassendes aus), dann „Größte Restlänge“ |
| Preisvorteil | „Größter Abstand zur UVP“; Vorgabe ist „Günstigstes Stück“, weil der Endpreis zählt |
| Material | Auswahl im Finder, nur Materialien, die in den Treffern vorkommen; ohne Finder der vorhandene Filter |

### „Solange der Vorrat reicht“

- Einmal im Finder als ruhiger Fakt, je Treffer die echte Restlänge („noch 20 m auf der Rolle“).
- Kein Countdown, kein „nur noch wenige“. Die Menge kommt immer aus dem Shopify-Bestand; fehlt
  er, erscheint die Rolle nicht im Finder.
- Verkauft wird nur, was da ist: Das regelt der Bestand schon heute. Offen bleibt der Ladenverkauf,
  der von Hand abgetragen wird (w-269). Je stärker der Bereich läuft, desto wichtiger wird das.

### Verbindung zu Teppich nach Maß und Ketteln

- Umschalter „Gekettelter Teppich“ nennt den fertigen Preis inklusive Kettelung und Mindestpreis
  und öffnet den Konfigurator mit dem Maß.
- Gegenrichtung (später): Auf „Teppich nach Maß“ steht heute eine eigene Reihe mit Restrollen.
  Derselbe Finder kann dort mit vorgewähltem „Gekettelter Teppich“ stehen.

### Einzelstücke

Die Entscheidungen vom 08.12. gelten: Preis je Qualität, ganzes Stück, Zuschnitt pauschal 49 €,
Kettelung nur aus dem ganzen Rest oder nach dem Zuschnitt. Der Finder ist darauf vorbereitet: Ein
Einzelstück ist eine „Rolle“ mit fester Länge und Stückpreis. Es kommt eine Zeile in den Daten
dazu, keine zweite Suche.

### Sichtbarkeit im Shop

Reihenfolge nach erwartetem Nutzen. Nichts davon ist im Entwurf enthalten.

1. **Produktseite:** „Ähnlich als Restrolle“ auch bei der Hausmarke, nach Florart und Farbe. Trifft
   Kunden mit Kaufabsicht. Braucht Farb-Tags an 5 Rollen.
2. **Kategorie Teppichboden** (3.233 Aufrufe): eine Zeile über dem Raster, „18 Restrollen ab
   24,95 €/m² – passt eine in Ihren Raum?“. Erst nach der laufenden Arbeit an den
   Kategorieseiten (Issue 2999).
3. **Startseite:** das vorhandene Band bekommt den Finder als Einstieg statt nur Karten.
4. **Ein Einstieg:** Menü und Startseite führen auf dieselbe Seite. Vorschlag: `reste-sonderposten`,
   weil dort nur eigene Lagerware liegt und die Seite mehr Aufrufe hat. Auslauf bleibt über die
   Gruppenleiste einen Klick entfernt. `restposten` bleibt erreichbar.
5. **Suche:** „sonderposten“ in die Wortliste aufnehmen.
6. **Werbung** erst wieder, wenn der Anteil mit Warenkorb gestiegen ist.

## 4. Der Entwurf

| Datei | Inhalt |
|---|---|
| `sections/tp-reste-finder.liquid` | Gruppenleiste, Finder, Daten der Rollen; Texte und Gruppen im Theme-Editor änderbar |
| `assets/tp-reste-finder.js`, `.css` | Treffer, Sortierung, Material; keine eigene Preisregel |
| `templates/collection.sonderposten.json` | Finder zwischen Kopf und Raster, Klappmenü „Unterkategorien“ ersetzt, Kopf flacher |
| `qa/tests/tp-reste-finder.test.mjs` | Passform, Preise, Sortierung |

- **Preise** kommen aus den vorhandenen Rechnern: Boden über `TPRaummass`, volle m² wie im
  Rollenrechner, Teppich über `TPMass`. Kein Preis und kein Produkt wurde geändert.
- **Regel Boden:** ein Stück in voller Rollenbreite, 10 cm Zugabe in der Länge, gedreht, wenn es
  günstiger ist. Reicht keine Rolle, erscheint kein Vorschlag mit Naht, sondern der Weg zur
  Meterware und in den Laden.
- Raster, Karten, Rechner und Warenkorb sind unverändert. Das Template gilt nur für
  `reste-sonderposten` und `restposten`.
- **Grenze:** Liquid liest 50 Produkte ohne Blättern, also 25 Rollen mit Kettelteppich. Heute sind
  es 18.

## 5. Weg bis live

| Schritt | Inhalt | Wer | Hängt an |
|---|---|---|---|
| 1 | Entwurf ansehen, Wortlaut entscheiden: erledigt 22.12. | Benutzer | dieser PR |
| 2 | Messpunkte ergänzen: Finder benutzt, Trefferzahl, Klick auf Treffer (`snippets/tp-funnel-events.liquid`, nur mit Einwilligung) | Technik | Schritt 1 |
| 3 | Merge und Deploy, danach Menüpunkt umstellen (Abschnitt 7, nach Bestätigung), Vorlage `sonderposten` auch an die vier Auslauf-Kollektionen, damit die Gruppenleiste dort bleibt | Technik | Schritt 2 |
| 4 | Farb-Tags an 5 Rollen, 4 Entwurfsrollen fotografieren (w-337), Rückseiten für die Bauart (w-249) | Laden, Technik | Fotos |
| 5 | Verweis auf Produktseiten und Zeile in der Kategorie | Technik | Schritt 3, Issue 2999 |
| 6 | Einzelstücke: 10 Stücke erfassen (w-014), Gruppe und Finder erweitern | Laden, Technik | Schritt 3 |
| 7 | Fertigmaße aus Restrollen (Entscheidung 10.11., Nr. 6) | Inhaber | Verkäufe aus 1 bis 6 |

## 6. Woran wir Erfolg messen

Vier Wochen nach dem Livegang gegen die 60 Tage oben:

- Besuche mit Einstieg im Bereich, die etwas in den Warenkorb legen: heute 0,4 %, Ziel mindestens
  2 % (halber Shopschnitt).
- Verbrauchte m² von den Rollen je Monat: heute rund 13 (26 m² in 60 Tagen, zwei Bestellungen).
- Bleibt der Warenkorb-Anteil unter 1 %, obwohl der Finder benutzt wird, liegt es nicht am Maß.
  Dann zuerst Fotos und Preise prüfen, nicht weiter an der Seite bauen.

Bei rund 130 Einstiegen im Monat sind das wenige Fälle: Die Richtung ist ablesbar, ein Beweis ist
es nicht.

## 7. Entscheidungen

Benutzer am 22.12.2026, alle drei wie vorgeschlagen:

1. **Wortlaut:** „Passt ein Rest in Ihren Raum?“ mit Knopf „Passende Reste zeigen“.
2. **Ein Einstieg:** Menü und Startseite auf `reste-sonderposten`. Die Startseite führt schon
   dorthin (Restrollen-Band und Laden-Band). Im Menü wechselt nur der Hauptpunkt „Angebote &
   Reste“; der Plan liegt in `domains/shopify/menue-reste-einstieg-2026-12.json` und ist nicht
   angewendet.
3. **Bild:** Finder ohne Bild.

**Vor dem Umstellen des Menüs zu bestätigen:** Punkt 2 weicht von der Inhaber-Entscheidung vom
10.11. ab (Nr. 3: Einstiegsseite bleibt `restposten`, `sonderposten.md` 12.3). Das war beim
Fragen nicht genannt. Der Finder und die Gruppenleiste stehen auf beiden Seiten, der Livegang des
Finders hängt also nicht daran.

Preisfragen wirft der Entwurf nicht auf.
