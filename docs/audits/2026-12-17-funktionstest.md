# Funktionstest öffentlicher Shop – 17.12.2026

Nur lesend, per Playwright (Chromium, headless) gegen https://www.teppich-paradies.net, Breiten 390 px (Handy-Emulation mit Touch) und 1440 px.
Warenkorb-Aufrufe (`/cart/add|change|update|clear`) waren im Testbrowser technisch gesperrt; es wurde nichts in den Warenkorb gelegt, nichts abgeschickt, nichts geändert.
Cookie-Banner jeweils mit „Ablehnen“ geschlossen.

## Fehler und Auffälligkeiten (nach Gewicht)

### 1. Sortierung „Preis aufsteigend/absteigend“ bei Bodenleisten passt nicht zum angezeigten Preis (mittel)
- **Nachstellen:** https://www.teppich-paradies.net/collections/bodenleisten?sort_by=price-ascending (390 und 1440 px gleich).
- **Erwartet:** Karten in steigender Reihenfolge des angezeigten Preises.
- **Tatsächlich:** Die Karten zeigen €/m, Shopify sortiert aber nach dem Variantenpreis je Stange. Beleg (Reihenfolge, Kartenpreis): Belmora Abdeckleiste 12x12 3,29 €/m → **Dravona Fußleiste 18x45 7,69 €/m** → Pinara Viertelstab 3,96 €/m → Belmora Abdeckleiste 17x17 4,38 €/m … Variantenpreise laut `products.json`: Dravona 9,50 €, Pinara 9,50 €, Belmora 12x12 7,90 € je Stange. Absteigend dasselbe Bild (z. B. Skarven 5,24 €/m vor Feldwin 80mm 10,80 €/m).
- **Folge:** Für Kunden wirkt die Preissortierung kaputt. Sortieroption ausblenden (wie bei Vinyl) oder Hinweis „nach Stangenpreis“.

### 2. Preissortierung Teppichboden: Restposten fallen aus der Reihe (niedrig)
- **Nachstellen:** https://www.teppich-paradies.net/collections/teppichboden?sort_by=price-ascending
- **Erwartet:** steigende Kartenpreise.
- **Tatsächlich:** 16,49 · 19,90 · 20,90 · 22,90 · 22,90 · **Heritage 320 blau – Restposten 15 €** · 24,95 · … Weitere Fälle: Vorwerk Ravel 500 Terra Restposten (22 €) vor Vorwerk Luco 7E58 Restposten (12 €), Eiger Elite 91 Restposten (20 €) nach Kompakta 29,90 €. Heritage hat laut `products.json` den Variantenpreis 24,95 €; die Karte zeigt zusätzlich einen niedrigeren Preis (vermutlich Aktions-/Restpostenpreis). Sortiert wird nach dem Variantenpreis.
- Nicht geprüft: ob der Kartenpreis €/m² oder Stückpreis ist (Abgleich mit Skill `preislogik` offen).

### 3. Paketrechner nimmt 0 und negative Werte stumm weg (niedrig)
- **Nachstellen:** https://www.teppich-paradies.net/products/xanverano-eiche-honig-klickvinyl-8-5mm → Feld „Wie viel Fläche benötigen Sie?“ → `0` oder `-3` eingeben, Feld verlassen.
- **Erwartet:** Hinweis wie bei „abc“ („Fläche konnte nicht gelesen werden …“).
- **Tatsächlich:** Das Feld wird kommentarlos geleert; im Ergebnisblock steht weiter „Sie bestellen 1 Originalpaket“, der Knopf „In den Warenkorb“ bleibt aktiv. Gleiches bei leerer Eingabe und bei „abc“ (dort mit Fehlermeldung, aber ebenfalls 1 Paket vorgewählt). Beleg: `aria-invalid` bleibt leer, Wert danach `""`. 390 und 1440 px gleich.

### 4. Paketrechner ohne Obergrenze (niedrig)
- **Nachstellen:** wie oben, `10000` eingeben.
- **Tatsächlich:** „Benötigte Fläche inkl. 5 % Verschnitt 10.500,000 m² · Sie bestellen 5282 Originalpakete · 36.974 Planken“. Der Rollware-Rechner begrenzt dagegen auf 50 m mit Hinweis „beraten wir Sie lieber persönlich“. Ein ähnlicher Hinweis ab z. B. 300 m² wäre stimmig.

### 5. Suche: Klickvinyl taucht bei „Vinyl Eiche“ oben nicht auf (niedrig, Relevanz)
- `/search?q=Vinyl%20Eiche` und die Sofortsuche zeigen in den ersten 8 Treffern nur „Vinylboden von der Rolle“, obwohl es viele Klickvinyl-Eichen gibt (z. B. Xanverano Eiche Honig). 
- „Fußleiste weiß“: erster Treffer ist „Quevereso Eiche Weiß – Vinylboden von der Rolle“, erst danach Sockelleisten.
- „Kettelband“: keine genauen Treffer, nur Kettelteppiche als Ersatz – ein Kettelband-Artikel existiert offenbar nicht (kein Fehler, nur Hinweis).

## Ohne Befund

| Bereich | Geprüft | Ergebnis |
|---|---|---|
| Suche, Ergebnisseite | 13 Begriffe (Teppichboden grau, Vinyl Eiche, Sockelleiste, Teppich rund, Laminat, Kettelband, Trittschalldämmung, Tippfehler „Teppichbodn“, „Vinil eiche“, „Sockelleisste“, Fußleiste weiß, Hochflor, Unsinn „xyzqwerty“) | Alle sinnvoll; Tippfehler werden aufgefangen („Keine genauen Treffer – ähnliche Produkte“ bzw. direkte Treffer); Leertreffer mit Hilfetext und Kategorie-Knöpfen. Kein waagerechtes Scrollen. |
| Sofortsuche | „Vinyl Eiche“, „Sockelleisste“ bei 390 und 1440 px | Vorschläge mit Bild und Preis erscheinen; Enter führt auf `/search?q=…`. |
| Kategorie-Filter | Teppichboden (Preis je m², Farbe, Einsatzbereich, Rollenbreite, Florhöhe, Material), Klickvinyl (Optik, Farbe, Stärke …), Bodenleisten (Farbe, Höhe, Preis) | Filter per Klick setzen URL und Trefferzahl korrekt (z. B. Teppichboden Beige → „224 Artikel anzeigen“, Bodenleisten Beige 72 → 14, Klickvinyl Beige 524 → 150). Handy: Schublade „Filtern“ mit Knopf „N Artikel anzeigen“ funktioniert. |
| Sortierung | Name A–Z, Preis absteigend Teppichboden, Bestseller | Name A–Z korrekt; Klickvinyl bietet bewusst keine Preissortierung (Regel „Preisfilter Vinyl ausgeblendet“). |
| Rollware-Rechner (Vorwerk Modena Teppichboden) | Meterware: leer, 0, 50, 100, 350, „3,5“, abc, -5, 1000, 99999; Breite 400/500; Raummaß 250×300, 50×300, 401×300, 600×300, 250×0, 250,5×300,5, abc×300 | Alle Randwerte mit klarer Meldung („Länge zwischen 100 cm und 50 m …“, „Bitte nur eine Zahl in cm …“, „Über 50 m … persönlich“, „Breiter als 495 cm … andersherum: Breite 300, Länge 600“). Gültige Werte rechnen plausibel (100 cm → 4 m² = 219,80 €; 350 cm → 14 m² = 769,30 €; 500er Breite 350 cm → 18 m² = 989,10 €). Knopf bekommt bei ungültiger Eingabe `is-incomplete`. 390 und 1440 px identisch. |
| Paketrechner (Klickvinyl) | 0,5 · 1 · 10 · 10,5 · 25.5 (Punkt) · Plus-Knopf | Rundet korrekt auf ganze Pakete auf (10 m² + 5 % → 6 Pakete), Komma und Punkt werden verstanden, Hinweis „ausschließlich in vollständigen Originalpaketen“ bei Kleinstmengen. |
| Muster-Knopf | Teppichboden, Laminat, Klebevinyl, Sockelleiste, Klickvinyl, Vinyl Rolle, Teppich | Teppichboden: „Kostenloses Muster in Rot (1B28)“ → `/pages/muster?produkt=…&farbe=…`; Laminat: „Muster anfragen“ → Kontaktseite (gewollt); Klickvinyl Xanverano und Vinyl Eichwald: „Für diesen Boden gibt es leider kein Muster“ (gewollt). Alle Muster-Ziele HTTP 200. Nicht angeklickt (würde Muster in den Warenkorb legen). |
| Zubehör-Hinweise | Vinyl Rolle, Klickvinyl, Sockelleiste | Sockelleisten-Empfehlung mit Preis „ab 17,50 € je Leiste“ im Rechner; Sockelleiste zeigt „Passendes Montagezubehör“ (Klebebänder); „Empfohlene Artikel“ laden nach dem Scrollen korrekt nach. |
| Konsole | alle getesteten Seiten, beide Breiten | 0 Fehler, 0 Warnungen, keine JavaScript-Ausnahmen. |
| HTTP-Fehler | alle Antworten der Seiten | Keine 4xx/5xx – außer selbst verursachten 429 (Rate-Limit) bei zu schnellen Testaufrufen; nach Drosselung nicht mehr aufgetreten. |
| Tote Links | 518 eindeutige Links (514 intern) von Startseite, Teppichboden, Bodenleisten, 2 Produktseiten, Kontakt, Suche, je 390 + 1440 px | Alle HTTP 200 (Weiterleitungen gefolgt). Ohne Warenkorb/Konto/Checkout, mailto/tel/WhatsApp. |
| Layout | scrollWidth auf allen Seiten | = Fensterbreite, kein seitliches Überlaufen. |

## Hinweise zum Test
- Alte Adressen leiten weiter: `/collections/vinylboden` → `vinylboden-1`, `/collections/klickvinyl` → `vinylboden-klickvinyl`, `/collections/sockelleisten` → `bodenleisten` (301, in Ordnung).
- Nicht getestet: Warenkorb, Checkout, Musterbestellung bis zum Abschicken, Kettelteppich nach Maß (`tp-teppich-wunschmass`), Safari/Firefox.
- Skripte und Rohdaten: Arbeitsordner der Sitzung (nicht im Repository).
