# Raumbild-Priorität: Top 30 Produkte ohne Raumbild (17.12.2026)

Nur lesend, nichts hochgeladen. Vorbereitung für Skill `raumbilder-recherche`.

## Vorgehen und Grenzen

- **Ohne Raumbild:** Bildverzeichnis `bildrechte.csv` (lokal, Stand **09.12.2026**), Produkte ohne ein Bild mit Bildtyp `raum`,
  abgelöste Bilder ausgenommen (gleiche Regel wie `raumbildJeProdukt` in `operations/lib/bildrechte.mjs`).
  Ergebnis: **278 Produkte der Warengruppen Teppichboden, Teppich nach Maß, Klickvinyl, Klebevinyl, Läufer, Wohnteppich,
  Laminat, Vinyl von der Rolle, Sauberlauf, Dekofell** (525 mit Zubehör). Die genannte Zahl 446 ließ sich so nicht
  nachbilden (anderer Stand oder andere Definition) – bitte Quelle der 446 gegenprüfen.
- **Sitzungen:** ShopifyQL `FROM sessions … GROUP BY landing_page_path SINCE -90d`, nur Einstiege auf `/products/<handle>`
  (die 1.000 häufigsten Einstiegsseiten, 5.433 Sitzungen); Besuche, die über Kategorien kommen, fehlen. 55 der 278 haben Sitzungen.
- **Verkäufe\*:** ShopifyQL `FROM sales … GROUP BY product_title`, 90 Tage. Zuordnung nur über den **Kollektionsnamen im Titel**
  (nicht je Produkt): hat eine Kollektion mehrere Produkte ohne Raumbild (z. B. Sisano), steht bei allen derselbe Wert – nicht addieren.
  Musterbestellungen sind nicht eingerechnet.
- **Rang** = Sitzungen plus stark gewichtete Bestellungen. Bestellzahlen und Umsätze stehen nur in der privaten Ablage.
- Bildverzeichnis ist 8 Tage alt: vor dem Recherche-Lauf neu abrufen.

## Top 30

| # | Handle | Typ | Sitzungen 90 T. | Verkauf 90 T.* |
|--:|---|---|--:|---|
| 1 | `gerbera-teppich-nach-mass` | Teppich nach Maß | 20 | ja |
| 2 | `velluna-teppich-nach-mass` | Teppich nach Maß | 43 | ja |
| 3 | `sisano-sisallaeufer-boucle-classic-nach-mass` | Läufer nach Maß | 9 | ja |
| 4 | `sisano-sisallaeufer-fischgrat-nach-mass` | Läufer nach Maß | 8 | ja |
| 5 | `sisano-sisallaeufer-boucle-nach-mass` | Läufer nach Maß | 6 | ja |
| 6 | `sisano-fischgrat-teppichboden-400cm` | Teppichboden | 2 | ja |
| 7 | `sisano-boucle-teppichboden-400cm` | Teppichboden | 0 | ja |
| 8 | `sisano-panama-teppichboden-400cm` | Teppichboden | 0 | ja |
| 9 | `cocora-kokoslaeufer-fischgrat-nach-mass` | Läufer nach Maß | 15 | ja |
| 10 | `mimosa-teppich-nach-mass` | Teppich nach Maß | 6 | ja |
| 11 | `glycinia-teppich-nach-mass` | Teppich nach Maß | 6 | ja |
| 12 | `cocora-kokosteppich-nach-mass` | Teppich nach Maß | 5 | ja |
| 13 | `fortiva-teppich-nach-mass` | Teppich nach Maß | 5 | ja |
| 14 | `practiva-teppich-nach-mass` | Teppich nach Maß | 35 | nein |
| 15 | `ophira-teppich-nach-mass` | Teppich nach Maß | 4 | ja |
| 16 | `cocora-kokoslaeufer-gemustert-nach-mass` | Läufer nach Maß | 3 | ja |
| 17 | `cocora-fischgrat-teppichboden-400cm` | Teppichboden | 2 | ja |
| 18 | `cocora-kokoslaeufer-panama-nach-mass` | Läufer nach Maß | 2 | ja |
| 19 | `clematis-teppich-nach-mass` | Teppich nach Maß | 1 | ja |
| 20 | `cocora-panama-teppichboden-400cm` | Teppichboden | 1 | ja |
| 21 | `muster-jab-anstoetz-plaza-sd-teppich-nach-mass` | Teppichboden | 0 | ja |
| 22 | `muster-jab-anstoetz-plaza-sd-teppichboden-400cm` | Teppichboden | 0 | ja |
| 23 | `muster-jab-anstoetz-moonlight-teppich-nach-mass` | Teppichboden | 0 | ja |
| 24 | `muster-jab-anstoetz-moonlight-teppichboden-400cm` | Teppichboden | 0 | ja |
| 25 | `muster-jab-anstoetz-earth-teppich-nach-mass` | Teppichboden | 0 | ja |
| 26 | `muster-jab-anstoetz-earth-teppichboden-400cm` | Teppichboden | 0 | ja |
| 27 | `muster-jab-anstoetz-nebula-teppich-nach-mass` | Teppichboden | 0 | ja |
| 28 | `muster-jab-anstoetz-nebula-teppichboden-500cm` | Teppichboden | 0 | ja |
| 29 | `freesia-teppich-nach-mass` | Teppich nach Maß | 0 | ja |
| 30 | `muster-jab-anstoetz-relax-teppich-nach-mass` | Teppichboden | 0 | ja |

Nächster Schritt: Skill `raumbilder-recherche` je Produkt in dieser Reihenfolge; Rechte nach `docs/weiterentwicklung/bilder.md`.
