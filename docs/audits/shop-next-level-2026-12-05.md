# Shop Next Level – Abschlussbericht (05.12.2026)

Zweig `claude/shop-next-level`, 123 Dateien (assets 22, blocks 23, sections 12, snippets 32, Tests 23, Templates 5 mit kleinen Änderungen). **Nichts ist live.** Alle Änderungen liegen im Arbeitstheme und auf dem Zweig.

Belege (Aufnahmen, Messdateien, Skripte) liegen lokal unter `~/teppich-paradies-analyse/shop-next-level/` (`vorher/`, `nachher*/`, `kritik/`, `kritik2/`, `kritik3/`, `kritik4/`, Übersichtsbilder `vorher-nachher-desktop.jpg` und `vorher-nachher-handy.jpg`). Sie stehen nicht im Repository.

## Vorgehen

1. Bestandsaufnahme aller Seitentypen im Browser (Desktop und Handy), Wettbewerbsvergleich, Designrichtung „Ruhiger Fachhandel nach Maß“ mit Gestaltungs-Tokens.
2. Neun Umsetzungspakete (Grundlage, Kopf, Suche/404, Kategorie, Karten, Maß-Konfigurator, Kaufbereich, Warenkorb, Fuß).
3. Sichtprüfung, danach drei unabhängige Kritiker (Neukunde, Design, Technik): Noten 3−, 3−, 3+.
4. Zweite Korrekturrunde, unabhängige Nachprüfung: 3+.
5. Dritte Korrekturrunde, unabhängige Nachprüfung: 4, weil Runde 2 einen schweren Fehler eingebaut hatte (Produktbild fehlte zwischen 750 und 1199 px). Der Fehler ist behoben und auf acht Breiten nachgemessen; laut Prüfer läge der Stand ohne ihn bei 2−. Diese letzte Korrektur hat kein unabhängiger Prüfer mehr gesehen.

## Gefundene Schwachstellen (Auswahl)

- Zwei Raster: Kopf, Fuß und Startseite bei 124 px, Kategorie, Produktseite und Warenkorb bei 40 px.
- 13 Knopfhöhen, Kaufknopf je Seite anders (48 gegen 58 px, teils grün), mehrere „gewählt“-Darstellungen.
- Handy: erste Produktkarte bei Teppichboden erst bei 806 von 844 px.
- Tastatur: fehlende Fokusringe (Suchfeld, Kontaktfelder), Eingaberahmen mit Kontrast 1,3:1.
- Bewegung: 280 bis 940 animierte Elemente trotz „Bewegung reduzieren“.
- Schwebende Kaufleiste verdeckte am Desktop Inhalte.
- Barrierefreiheitsprüfung (axe): Verstöße in der Bildergalerie und im Warenkorb.

## Nachgewiesene Verbesserungen (gemessen, Arbeitstheme gegen Live)

| Was | vorher | nachher |
|---|---|---|
| Linke Inhaltskante 1440 px | 40 und 124 gemischt | 124 auf Start, Kategorie, Suche, 404, Produktseite, Warenkorb, Fuß |
| Kaufknopf | 48/58/74 px, mehrere Farben | überall 48 px, ein Rot, Gewicht 600 |
| Knopfhöhen im Kern | 13 Stufen | 44 und 48 px (Ausnahmen siehe offen) |
| Erste Karte Teppichboden, Handy 390 | 806 px | 607 px |
| Erste Karte Standardgrößen, Handy | 1.214 px | 925 px |
| Erste Karte Teppich nach Maß, Handy | 1.442 px | 1.320 px |
| Eingaberahmen-Kontrast | 1,3–1,6:1 | rund 4:1 |
| Fokusring Suchfeld, Kontakt, Newsletter, Maßfelder | fehlte | 2 px |
| axe Maßteppich, Meterware, Warenkorb | 5, 3 und mehrere Verstöße | 0 (ein neuer Kontrast-Befund beim Läufer wurde danach korrigiert, nicht neu gemessen) |
| „Bewegung reduzieren“ | 280–940 Animationen | 0 |
| Querscrollen 320 bis 1440 px | 321 bei 320 px | keines |
| Warenkorbleiste Handy | rund 190 px | 103 px |
| Größenkacheln Standardteppich | 134 px | 64 px |
| Musterknopf | 65/83 px | 48 px, Hinweis darunter |
| Maß-Ergebnisliste Handy | zweispaltig | eine Karte je Zeile |
| „gewählt“-Zustand | 3–4 Arten | Tinte auf Sand bei Kante, Maßvorschlag, Variantenknöpfen, Meterware |
| Konsolenfehler | 0 | 0 |

**Preise:** Fünf Kauffälle (Maßteppich, Meterware, Läufer, Standardteppich, Klickvinyl), der Gesamtwarenkorb, drei Variantenwechsel und der Musterweg sind in Runde 2 und Runde 3 zeilen- und eigenschaftsgleich mit Live. Preislogik, Varianten, Warenkorbzeilen und Kasse wurden nicht geändert.

## Nur vermutet, nicht belegt

- Bessere Kaufquote durch frühere Produktkarten, einheitlichen Kaufknopf und ruhigere Seiten. Dafür gibt es keine Messung; das zeigt erst der Betrieb.
- Ladezeit: Die Vorschau zeigte bessere Laborwerte (LCP 2,1–2,9 s gegen 4,5–5,7 s live). Das ist ein Effekt der Vorschau. Die Dateigrößen sind praktisch gleich (CSS +2–3 %), nach einem Livegang ist mit Werten wie heute zu rechnen. Felddaten wurden nicht erhoben.

## Verworfen oder bewusst nicht gemacht

- Beispielpreis vor der Maßeingabe, Desktop-Produktseite zweispaltig neu, Nachladen per Knopf: größere Umbauten, erst nach Entscheidung.
- Kollektions- und Produkt-Templates, Menübaum, Cookie-Banner, Kasse, Rechtstexte: außerhalb der Grenzen dieses Auftrags.
- Produktbilder: eigene Sitzung.
- Schwere Animationen, Scroll-Effekte, neue Bibliotheken: kein Mehrwert, Ladezeit.
- Formen-Kacheln (84 px) angleichen: es sind Auswahlkarten, keine Knöpfe.

## Offene Probleme (ehrlich)

1. **Zwei Preisanzeigen passen nicht zum Warenkorb, bestehen live genauso:** Läufer nach Maß zeigt 167,17 €, der Warenkorb berechnet 164,31 € (Aktion zieht erst dort von der Fertigungspauschale ab). „Preise für mein Maß“ zeigt den Preis ohne Aktion (270,11 € statt 224,17 €). Preisanzeige, Entscheidung des Inhabers.
2. Die letzte Korrektur (Galerie, Raster ab 1280 px, Suchfeld markiert den Begriff, Meterware-Zustand, kein schwarzes Aufblitzen) ist nur von mir gemessen, nicht unabhängig geprüft. Suchfeld am Handy und Aufblitzen sind nicht nachgemessen.
3. Läufer, Desktop: vier Breiten-Kacheln brechen 3 + 1 um (live eine Zeile).
4. Handy: erste Karte bei Standardgrößen (925 px) und Teppich nach Maß (1.320 px) weiter unter dem ersten Bildschirm; mehr geht nur über Templates oder Texte.
5. Reines Schwarz als Textfarbe an 9 bis 24 Stellen je Produktseite, vier Rottöne, zwei Grüntöne.
6. Knopfhöhen außerhalb 44/48: „Kostenlose Muster bestellen“ 50 px, „Alle … Qualitäten zeigen“ 52 px, Farbknopf 66 px.
7. Startseite: axe meldet zu kleine Tippziele an 6 Stellen; doppelte Kennzahlen (Template).
8. Jede Bildergalerie ist jetzt ein Tab-Stopp mit dem Namen „Slider“; besserer Name wäre Kundentext. Nur auf Produktseiten mit axe geprüft.
9. Paketrechner: Fokus nach Kauf und Escape auf BODY (live genauso).
10. Nicht geprüft: Firefox (startet auf dem Prüfrechner nicht), echte Geräte, Kasse in Runde 2 und 3, Zubehör- und Fliesen-Vorlagen im Kauf, Wunschmaß-Block (wird von keinem Produkt gerendert), Einfass-Wechsel-Chip.
11. WCAG 2.2 AA: einzelne Kriterien verbessert und automatisch geprüft, keine Konformitätsaussage.
12. Datenthemen: gleiches Raumbild bei Nachbarprodukten, Farbwert `#f61f1f` aus den Shopify-Daten.

## Härteste eigene Kritik

„Zu den besten Teppich-Shops im deutschsprachigen Raum“ ist nicht erreicht. Erreicht ist ein aufgeräumter, einheitlicherer Shop mit weniger Reibung am Handy und an der Tastatur. Die großen Hebel (Produktbilder, Desktop-Produktseite, Einstieg „Teppich nach Maß“ am Handy, Preis vor der Maßeingabe) sind nicht angefasst oder brauchen Entscheidungen. Runde 2 hat einen schweren Fehler erzeugt, den erst die dritte Prüfung fand, weil nur auf Querscrollen und nicht auf Inhalt geprüft wurde – vor einem Livegang gehört deshalb eine volle Prüfung des Endstands dazu.

## Weitere Möglichkeiten

Beispielpreis vor Maßeingabe · Desktop-Produktseite mit breiterer Kaufspalte · Kategorie-Einstieg am Handy über die Templates kürzen · Farben auf je einen Ton · Nachladen per Knopf · Feldmessung der Ladezeit nach Livegang · Prüfung auf echten Geräten und in Firefox.
