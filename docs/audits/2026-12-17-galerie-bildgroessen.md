# Produktgalerie: Bildgrößen auf dem Handy (2026-12-17)

Nur lesend. Öffentlicher Shop, Playwright (Chromium, iPhone-UA), Viewport 390 × 844, DPR 2 und 3.
Je Seite: Laden bis `load` + 3 s, danach Folgebilder 2–4 per `scrollIntoView` in den Slider geschoben (wie Wischen).
Bytes = Antwortkörper aus dem Netzwerkprotokoll. „Nötig" = angezeigte Inhaltsbreite × DPR, „Kandidat" = kleinste
srcset-Breite ≥ nötig (`240, 352, 480, 600, 720, 832, 1080, 1200, …`), deren Bytes per Nachabruf (gleicher `Accept`) gemessen.
Skripte: Scratchpad `galerie2.py`, Rohdaten `out3.json` (nicht im Repo).

## Befund Box

Auf dem Handy ist die Galeriebox **390 × 312 px (5:4, volle Breite)** – gesetzt von `snippets/tp-galerie-handy-ratio.liquid`
(`aspect_ratio_mobile: "5 / 4"`, seit 06.12.). Die `sizes`-Korrektur aus #662 / Perf 2026-10-05
(`snippets/product-media-gallery-content.liquid`, Zeilen ~431–442) rechnet aber noch mit der alten **quadratischen** Box
mit Rand: `calc((100vw - 32px) * Seitenverhältnis)`, und nur für Hochformate (`ratio < 1`).

Angezeigte Breite bei `object-fit: contain` in 5:4: `100vw × min(1, 0,8 × ratio)`.

| Bildform | `sizes` heute (Handy) | tatsächlich | Folge |
|---|---|---|---|
| Hochformat 0,71, contain | (100vw−32px)×0,71 = 254 px | 221 px | eine Stufe zu groß |
| Fast quadratisch 1,0–1,25, contain | 100vw = 390 px | 312–341 px | eine Stufe zu groß |
| Quer ≥ 1,25 | 100vw | 390 px | passt |
| Hochformat, **cover** (`product.rolle`) | (100vw−32px)×0,71 | 390 px (beschnitten) | **zu klein** (DPR 2: 600 statt 832, DPR 3: 832 statt 1200) |

## Tabelle je Produkt (Hauptbild = 0, Folgebilder 1–3), alles AVIF

DPR 2 / DPR 3: geladene Breite und KB → nötige Breite (Kandidat, KB).

| Produkt (Template-Fit) | Bild | Ratio | Anzeige | DPR 2 geladen → Kandidat | DPR 3 geladen → Kandidat |
|---|---|---|---|---|---|
| Teppichboden `ophelia-teppichboden-400cm-500cm` (cover) | 0 | 0,71 | 390 | 600 · 205 KB → 832 · 205 KB ¹ | 832 · 205 KB → 1200 · 205 KB ¹ |
| | 1 | 1,33 | 390 | 832 · 101 KB = ok | 1200 · 195 KB = ok |
| | 2 | 1,33 | 390 | 832 · 82 KB = ok | 1200 · 162 KB = ok |
| | 3 | 1,33 | 390 | 832 · 221 KB = ok | 1200 · 436 KB = ok |
| Vinyl `falvereso-eiche-natur-klebevinyl-2mm` (contain) | 0 | 0,71 | 221 | **600 · 58 KB → 480 · 36 KB** | **832 · 103 KB → 720 · 81 KB** |
| | 1 | 1,42 | 390 | 832 · 61 KB = ok | 1200 · 108 KB = ok |
| | 2 | 1,39 | 390 | 832 · 42 KB = ok | 1200 · 73 KB = ok |
| | 3 | 1,09 | 341 | **832 · 60 KB → 720 · 47 KB** | **1200 · 109 KB → 1080 · 90 KB** |
| Wohnteppich `schoener-wohnen-kollektion-teppich-milena` (contain) | 0 | 0,73 | 226 | **600 · 66 KB → 480 · 39 KB** | **832 · 137 KB → 720 · 100 KB** |
| | 1 | 1,61 | 390 | 832 · 28 KB = ok | 1200 · 59 KB = ok |
| | 2 | 1,50 | 390 | 832 · 68 KB = ok | 1200 · 131 KB = ok |
| | 3 | 1,50 | 390 | 832 · 77 KB = ok | 1200 · 143 KB = ok |
| Maßteppich `allora-teppich-nach-mass` (contain) | 0 | 0,67 | 208 | 480 · 67 KB = ok | 720 · 146 KB = ok |
| | 1–3 | 1,50 | 390 | 832 · 44/86/102 KB = ok | 1200 · 76/156/186 KB = ok |
| Zubehör `silikon-dichtstoff-dauerelastisch-310-ml` (contain, nur 2 Bilder) | 0 | 1,00 | 312 | 832 → 720 ² (6 KB) | 1200 → 1080 ² (6 KB) |
| | 1 | 0,41 | 128 | 352 · 14 KB = ok | 480 · 21 KB = ok |

¹ Quelldatei hat nur 595 × 842 px (CDN liefert ab `width=600` dieselbe Datei) – Bytes gleich, aber das LCP-Bild
der Teppichboden-Seite ist auf DPR 2/3 unscharf (Datenfrage, kein Theme-Thema).
² Quelle klein, CDN liefert ab 600 identisch – kein messbarer Überschuss.

Teppichboden/Vinyl/Zubehör zeigen je Farbe nur 2–7 Bilder (Galerie filtert nach Variante); Auswahl daher bewusst
auf Seiten mit ≥ 4 Galeriebildern (außer Zubehör: max. 2).

## Überschuss je Seitenaufruf (nur zu große Bilder)

| Produkt | DPR 2 | DPR 3 |
|---|---|---|
| Teppichboden | 0 KB (aber Hauptbild zu klein angefordert, s. o.) | 0 KB |
| Vinyl | **34 KB** (davon 22 KB LCP-Bild) | **41 KB** |
| Wohnteppich | **27 KB** (alles LCP-Bild) | **37 KB** |
| Maßteppich | 0 KB | 0 KB |
| Zubehör | 0 KB | 0 KB |

Zusätzlich lädt jedes Nachbarbild erst 240 px (1px-Trick bis `load`) und danach die volle Größe:
8–20 KB doppelt je Seite. Das ist gewollt (schützt das LCP-Bild) und bleibt.

## Kleinste belegte Änderung (Vorschlag, nicht umgesetzt)

Nur der Carousel-Pfad (Handy) in `snippets/product-media-gallery-content.liquid`: Box-Verhältnis der Handy-Einstellung
einrechnen, volle Breite statt `100vw - 32px`, auch Bilder bis Ratio 1,25 erfassen, und bei `cover` nicht verkleinern.

```diff
               assign tp_ratio = block_settings.aspect_ratio | append: ''
-              if tp_ratio == '1' and media.preview_image.aspect_ratio < 1
-                # Perf 2026-10-05: Die Box ist nicht 100vw breit, sondern um den
-                # Seitenrand schmaler (gemessen 354 von 412 px). Mit "67vw" lag
-                # der Bedarf bei 483 px knapp ueber dem 480er-Kandidaten, geladen
-                # wurden 600 px (174 statt 121 KB) - das LCP-Bild der Produktseite.
-                assign tp_mobil_faktor = media.preview_image.aspect_ratio | round: 2
-                assign tp_mobil_vw = 'calc((100vw - 32px) * ' | append: tp_mobil_faktor | append: ')'
-                assign media_sizes = media_sizes | replace_last: '100vw', tp_mobil_vw
-              endif
+              # Perf 2026-12-17: Handy-Box ist 100vw breit und hat das Verhaeltnis
+              # aus aspect_ratio_mobile (5 / 4 => Hoehe 0,8 x Breite). Bei contain
+              # ist das Bild min(1; Hoehenfaktor x ratio) x 100vw breit. Bei cover
+              # fuellt es die Box immer - dann nicht verkleinern.
+              if tp_ratio == '1' and block_settings.media_fit != 'cover'
+                assign tp_box_hoehe = 1.0
+                if block_settings.aspect_ratio_mobile contains '/'
+                  assign tp_teile = block_settings.aspect_ratio_mobile | split: '/'
+                  assign tp_box_b = tp_teile[0] | strip | times: 1.0
+                  assign tp_box_hoehe = tp_teile[1] | strip | times: 1.0 | divided_by: tp_box_b
+                endif
+                assign tp_mobil_faktor = media.preview_image.aspect_ratio | times: tp_box_hoehe
+                if tp_mobil_faktor < 1
+                  assign tp_mobil_faktor = tp_mobil_faktor | round: 2
+                  assign tp_mobil_vw = 'calc(100vw * ' | append: tp_mobil_faktor | append: ')'
+                  assign media_sizes = media_sizes | replace_last: '100vw', tp_mobil_vw
+                endif
+              endif
```

Erwartete Wirkung (aus den Messwerten oben): Vinyl-Hauptbild 600→480 (DPR 2) bzw. 832→720 (DPR 3),
Wohnteppich-Hauptbild ebenso, Vinyl-Folgebild 3 eine Stufe kleiner; −27 bis −41 KB je Seite, LCP-Bild 22–37 KB kleiner.
Teppichboden (`cover`): Hauptbild wieder als 832/1200 angefordert (heute zu klein; bei Ophelia ohne Wirkung, weil die
Quelle nur 595 px hat). Keine Änderung für Querformate ≥ 1,25 und Maßteppich-Hauptbild (480/720 bleiben).

Offen / nicht geprüft:
- `product.teppich.json` und `product.rolle-anfrage.json` haben kein `aspect_ratio_mobile` → Faktor 1,0 (quadratische Box,
  volle Breite angenommen; dort nicht gemessen). Vor dem Umsetzen eine Seite je Template nachmessen.
- `product.laeufer-nach-mass.json` (`adapt`, 4 / 3) ist vom Zweig `tp_ratio == '1'` nicht betroffen.
- Der zweite Renderpfad (Zeilen ~572–592, `ratio × 100vw`) wurde nicht gemessen.
- Desktop (≥ 750 px) unverändert; Prüfung nach Umsetzung: Guards, Preview, 390/768/1024/1440, LCP-Messung.
