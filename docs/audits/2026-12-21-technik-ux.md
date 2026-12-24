# Technik und Kundenfreundlichkeit, Live-Shop, 21.12.2026

Nur lesend. Nichts geaendert, nichts abgeschickt, Cookies nicht akzeptiert.

## Befunde nach Wirkung

### 1. Vinylboden: Kategoriebilder fehlen ("No image")
- Beleg: Handy-Screenshot `/collections/vinylboden-1`; HTML liefert in den Kacheln `no-image-2048...gif`.
- Ursache: `blocks/tp-category-image.liquid` nutzt `asset_img_url`; seit Commit 3dee1cb23 (17.12., WebP) kommt damit nur der Platzhalter.
- Betroffen laut Templates: 4 Vinyl-Kategorien, 9 Kacheln (`collection.vinylboden*.json`). Live geprueft: Hauptkategorie.
- Aufwand: klein (`asset_url` statt `asset_img_url` oder zurueck auf JPG), etwa 1 h mit Deploy.

### 2. Weihnachtsschmuck kostet Rechenzeit am Handy
- Beleg (Lighthouse): `tp-saison-weihnachten.js` 1,3 bis 2,2 s Hauptthread, 0,6 bis 1,0 s Skriptausfuehrung; Startseite zusaetzlich `tp-saison-hauch.js` 1,3 s.
- Ursache laut Code: Canvas-Animation laeuft dauerhaft per requestAnimationFrame.
- Vorschlag: am Handy Standbild oder gedrosselte Bildrate. Aufwand: klein. Wirkung auf den Score nicht einzeln gemessen.

### 3. Ladezeit mobil (externer Lighthouse 13.4, je ein Lauf)
| Seite | Score | LCP | TBT | CLS |
|---|---|---|---|---|
| Startseite | 69 | 5,5 s | 280 ms | 0 |
| Teppichboden | 51 | 6,3 s | 770 ms | 0 |
| Produktseite Meterware | 64 | 4,9 s | 430 ms | 0,001 |

- Barrierefreiheit je 100.
- Render-blockierendes CSS (ca. 0,3 s), `styles.css` zu 90 % ungenutzt (Kategorie, Produkt). Aufwand: mittel.

### 4. Suche "Vinyl Eiche": oben nur Rollenware
- Beleg: die ersten 12 Treffer sind alle Vinyl von der Rolle, kein Klickvinyl. Offen seit 17.12.
- Aufwand: mittel (Such-App gewichten).

### 5. Cookie-Banner deckt am Handy den Kopf und den Produktnamen-Bereich ab
- Beleg: Screenshots Vinylboden, Produkt, Muster, Kontakt (ca. 16 % der Hoehe oben). Offen seit 17.12.
- Aufwand: klein (Einstellung).

### 6. Muster-Seite: wenig direkte Auswahl
- Beleg: 4 Teppichboeden und 2 Klebevinyl als Kacheln, Klickvinyl nur Text. Teilweise verbessert seit 17.12.
- Aufwand: mittel.

## Seit 17.12. erledigt
- Suche "velours": Teppichboden steht jetzt oben.
- Kontakt: Karte/Route, Feiertagszeiten, nur noch eine Ueberschrift.
- Produktseite Meterware: Hinweis "Bitte Laenge eingeben" nicht mehr rot.

## Links und Bilder
481 interne Links und Bild-Adressen aus 7 Seiten: kein 404; 2 Zeitueberschreitungen (`/collections/auslauf-teppichfliesen`, eine Such-URL), nicht nachgeprueft. Der Fehler aus Befund 1 faellt dabei nicht auf, weil der Platzhalter mit 200 laedt.

## Nicht geprueft
- Eigener Playwright-Lauf: Shop antwortete mit Bot-Pruefung (429); nicht umgangen. Daher keine Konsolenfehler-, Ueberlauf- und 390/1440-Vergleiche ausser zwei Seiten im ersten Lauf (Start, Vinylboden 390 px: kein Ueberlauf).
- `npm run lighthouse:messen` nicht gelaufen (gleiches Profil wie oben, Werte nicht mit frueheren Messungen vergleichbar).
- Desktop nur Startseite und Verlegeservice; Such-Screenshot (Dienstfehler 503).
- Warenkorb nur leer; Filter, Rechner, Menue, Kasse nicht; Preissortierung Bodenleisten und Paketrechner (Befunde 17.12.) nicht nachgetestet.
