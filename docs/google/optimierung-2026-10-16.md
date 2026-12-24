# Google Ads: Optimierungszyklus 16.10.2026 (Issue #57)

Google-Ads-Konto (Kontonummer privat). Zeitraum **01.–15.10.2026** (die Oberfläche zeigt „Letzte 30 Tage“,
16.09.–15.10.; vor dem 01.10. fiel keine Ausgabe an). Quellen: Google-Ads-Oberfläche im
angemeldeten Chrome, GA4 (Property 395238136, 18.09.–15.10.), Shopify-Bestellungen mit
Herkunft. Die Werkzeuge HYPD (Free-Plan, Konto deaktiviert) und Ryze (kein aktives Abo)
lieferten keine Daten; deshalb Oberfläche statt GAQL.
**Nur lesend, bis auf ein Negativ-Keyword. Keine Budget-, Gebots-, Status- oder Zieländerung.**
Kosten, Budgets und Bestellungen stehen nur in der privaten Ablage; hier steht die Aussage.

## 1. Kurzfassung

- **0 Conversions im Zeitraum.** Google Ads hat trotz laufender Ausgaben keinen Kauf und
  keinen Lead gezählt.
- **Die Suchbegriffe sind nicht das Problem.** Nur 31 von mehreren tausend Begriffen kosten ≥ 1 €,
  und fast alle passen zum Sortiment. Die vorhandenen Ausschlusslisten
  decken die unpassenden Themen schon ab. Neu gesetzt: **1 Negativ-Keyword** („parchet“,
  rumänisch für Parkett).
- **Hebel liegen woanders:** (a) Shopping Vinyl verbraucht den größten Anteil ohne Kauf,
  (b) der weit überwiegende Teil der Kosten läuft auf dem Smartphone, (c) die Messung zeigt nur
  einen Teil der Käufe, sodass die Entscheidung am 31.10. auf unvollständigen Zahlen beruhen würde.

## 2. Kampagnen

| Kampagne (nach Kosten sortiert) | Conv. | Entgangene Impressionen vor allem durch |
|---|---:|---|
| Shopping Vinyl | 0 | Budget |
| Shopping Teppichboden | 0 | Budget |
| Search Teppichboden Produkte | 0 | Rang, dann Budget |
| Search Vinyl Produkte (pausiert) | 0 | Rang |
| Shopping Laminat & Parkett | 0 | Budget |
| Shopping Teppich nach Maß | 0 | – |

Auf Shopping entfällt der größere Teil der Ausgaben. Die Shopping-Kampagnen sind laut
Oberfläche „durch das Budget eingeschränkt“; bei Suche Teppichboden geht über die Hälfte der
Impressionen am Rang verloren, nicht am Geld.

Einstellungen Search Teppichboden: Gebotsstrategie **Klicks maximieren**, Ziele
„Kontakte, Käufe“, Standort **Deutschland (ganzes Land)**, **AI Max aus** (der
Hinweis „Suchkampagnen auf AI Max umgestellt“ ist nur ein Angebot von Google, die
Kampagne selbst hat Textanpassung und URL-Erweiterung deaktiviert).

## 3. Suchbegriffe

- Mehrere tausend Begriffe (Such- und Shopping-Suchbegriffe), 0 Conversions.
- Teuerster Begriff: „vorwerk teppich“, aber auch er nur mit kleinem Betrag. Die Ausgaben sind ein
  langer Schwanz aus Einzelklicks, kein einzelnes Leck.
- Anzeigengruppen Search Teppichboden: „Teppichboden allgemein“ verursacht die meisten Kosten,
  dann „Vorwerk“ (hohe Klickrate, bleibt laut Inhaberentscheidung) und „Teppich Oranienburg
  Berlin“; Velours, Wollteppichboden, Teppichfliesen, Hochflor und Schlingenteppichboden sind klein.
- Themen der Begriffe ≥ 1 €: Teppichboden/Meterware, Vinylboden und Varianten, Laminat,
  Parkett, Fischgrät, Vorwerk. Ausreißer: „teppich für boote“, „ttm teppich meterware“,
  „fußboden trends 2026“, „parchet premium“. Die ersten drei stehen bereits in der Liste
  „TP Ausschluss“ (Phrase „boote“, „ttm“, „trends“), vermutlich stammen die Klicks aus der
  Zeit vor dem Eintrag.
- Verlegeservice-Suchen: kein Treffer im Zeitraum (gehören zu 11880).

Details und Entscheidung je Begriff: `negatives-2026-10-16.md`.

## 4. Shopping-Produkte

Oberfläche, die 100 klickstärksten Produkt-Zeilen, absteigend nach Kosten:

| Gruppe | Bemerkung |
|---|---|
| Vinyl von der Rolle | alle „nicht berechtigt“, seit Ausschluss 15.10. |
| Klickvinyl | wenige Produkte mit vielen Klicks |
| Teppichboden | viele Produkte mit wenigen Klicks |
| Parkett/Laminat | – |
| Klebevinyl | – |

Die beiden klickstärksten Einzelprodukte sind „Bergen Beton Hellgrau – Klickvinyl 6 mm“ und
„Solenta Beton Hell“, beide ohne Conversion.
GA4 (18.09.–15.10.): Der Kanal **Paid Shopping** hat eine sehr kurze Verweildauer (Sekunden) und
**keine Schlüsselereignisse**; Paid Search liegt darüber und hat einige Schlüsselereignisse
(vermutlich Mikroziele), aber keinen Umsatz. Zum Vergleich: Organic Search bleibt viele Minuten.
Das Shopping-Publikum springt also nahezu sofort ab.

## 5. Gerät, Wochentag, Ort, Tageszeit

- **Smartphone verursacht den weit überwiegenden Teil der Kosten**, Computer und Tablet wenig.
  Der Klickpreis ist auf allen Geräten ähnlich, also kein Preisunterschied, nur Menge.
- Wochentag: gleichmäßig (Donnerstag höher, weil drei Donnerstage im
  Zeitraum liegen). Keine Wochentagsanpassung begründbar.
- Ort: alle Kampagnen **Deutschland**, keine Standortausschlüsse. Eine Auswertung nach
  Bundesland oder Stadt wäre ohne Conversions nicht aussagekräftig und wurde nicht erhoben.
- Tageszeit: nicht ausgewertet (die Oberfläche lieferte nur Kampagne × Stunde; ohne
  Conversions ohne Entscheidungswert).

## 6. Käufe laut Shopify, Messlücke

In Shopify gab es seit 01.10. mehrere bezahlte Bestellungen. **Keine mit Herkunft Google Ads**; ein
Teil ist „direkt“, der Rest ohne Besucherspur. GA4 weist im Zeitraum nur einen Bruchteil dieses
Umsatzes aus (alles Kanal AI Assistant), in den letzten 7 Tagen keine Käufe. Heißt: Entweder haben
die Anzeigen wirklich nichts verkauft oder die Kaufmessung verliert Käufe (Aufgabe A05 läuft).
Beides ist vor dem 31.10. zu klären.
Auffällig außerdem: GA4 zählt für „Paid Search“ rund dreimal so viele Sitzungen wie Google Ads
Such-Klicks im selben Zeitraum, das passt nicht zusammen (Quelle/Medium prüfen, ob dort fremde
bezahlte Quellen laufen).

## 7. Gesetzt

| Kampagne | Keyword | Match | Grund |
|---|---|---|---|
| TP \| Shopping \| Laminat & Parkett | parchet | Phrase | „parchet premium“, fremdsprachig |

Gegenprobe: Seite Auszuschließende Keywords, Neuladen, 71 statt 70 Einträge; Zeile
„parchet“, Ebene Kampagne, Passende Wortgruppe, Kampagne Shopping Laminat & Parkett.
Es wurden bewusst **keine** Marken oder lokalen Begriffe ausgeschlossen („vorwerk“,
„tarkett“, „teppichscheune“, „knutzen“ bleiben drin).

## 8. Empfehlungen für den 31.10. (nichts davon heute umgesetzt)

1. **Zuerst die Messung klären, dann entscheiden.** Bis dahin sind 0 Conversions kein Beweis.
   Prüfen: Kauf-Conversion „Kauf Ware (GA4, ohne Muster)“ gegen die Shopify-Bestellungen, GA4
   „Paid Search“ gegen die Such-Klicks, welche der Schlüsselereignisse
   in Google Ads als Conversion ankommen. Ohne belegte Käufe ist „Klicks maximieren“ ohnehin
   die einzig mögliche Strategie.
2. **Shopping Vinyl am 31.10. abschalten, wenn bis dahin kein Vinyl-Kauf aus
   Anzeigen belegt ist.** Begründung: größter Kostenanteil, 0 Conv.,
   Paid Shopping springt fast sofort ab, und die Käufe kommen laut Shopify aus
   Teppich nach Maß und Teppichboden. Das frei werdende Budget danach auf **Teppich nach Maß** geben:
   Die Kampagne hat nur wenige Klicks und Impressionen. Dort ist das
   Gebot der Engpass, nicht das Budget.
3. **Search Teppichboden behalten, nicht erhöhen.** Beste Kennzahlen im Konto,
   aber hoher Rangverlust und fast nur Klicks vom Smartphone. Vor einer Budgeterhöhung die mobile Zielseite
   (Angebotsanfrage, Telefon, WhatsApp) mit dem Telefon durchspielen; die Anzeigengruppe
   „Teppichboden allgemein“ ist die erste Kandidatin für engere
   Keywords.
4. **Shopping Teppichboden und Laminat & Parkett unverändert lassen.** Beide laufen im
   Budget-Limit bei sehr geringer Klickrate; Erhöhung ohne Beleg wäre
   Geldverbrennung. Auswertung gemeinsam am 31.10.
5. **Search Vinyl bleibt pausiert** (0 Conv. im Zeitraum).

Schätzung zum Stand: Strukturell schon gestoppt sind seit dem 15.10. die Rollenware im
Shopping und Search Vinyl, zusammen rund ein Drittel der Ausgaben.
Die Negatives sparen dagegen nur Cent-Beträge; das ist das eigentliche Ergebnis dieser
Durchsicht.
