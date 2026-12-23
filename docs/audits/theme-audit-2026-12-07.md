# Theme-Audit 2026-12-07

Fünfter Lauf des Skills `theme-audit`, nur lesend (keine Code-Änderung am Theme).
Vergleichsbasis ist [2026-11-18](theme-audit-2026-11-18.md) (dessen Befunde wurden
am 07.12. gegen den Live-Shop und den Quelltext neu geprüft, nicht abgeschrieben).
Preise und Rechtstexte sind nicht Teil des Audits.

- **Stand:** `main` bei `7c8ebd77`, Live-Shop am 2026-12-07 (rohes HTML per curl, ohne Preview-Parameter, höchstens ein Abruf je URL)
- **Seiten:** Startseite, `/collections/teppichboden`, Produkt `/products/alvento-teppichboden-400cm-500cm` (36 Varianten), `/collections/teppich-nach-mass`, Produkt `/products/allora-teppich-nach-mass`, Ratgeber `/blogs/ratgeber-teppichboden/wolle-oder-kunstfaser`, Reste-Kollektion, Suche (Treffer, leer), 404, elf Service-/Rechtsseiten (nur Status, `<h1>`, Canonical, Textmenge)
- **Zusätzlich:** `robots.txt`, `sitemap.xml` samt Unter-Sitemaps, `llms.txt`, http-zu-https- und Domain-Weiterleitung, sechs Crawler-User-Agents auf eine Produktseite
- **Größen** sind "roh" (unkomprimiert). Gzip-Größen wurden nicht gemessen: Eine Anfrage mit `Accept-Encoding: gzip` bekam vom CDN eine Bot-Prüfung (403, `cf-mitigated: challenge`); sie wurde nicht wiederholt und nicht umgangen.
- **Nicht geprüft:** `lighthouse:messen` (keine Performance-Zahlen aus Lauf, nur Quelltext und Größen), echte Core Web Vitals, Bing Webmaster Tools (Inhaber-Aufgabe), `seo:check` lief

## 1. Guards

| Guard | Ergebnis |
|---|---|
| `liquid:guard` | 606 Dateien, 0 Fehler, 0 Warnungen |
| `schema:guard` | 291 Schemata, 0 Fehler, 0 Warnungen |
| `template:guard` | 37 Templates, 0 Fehler, 5 Warnungen (`BLOCK_DRIFT` bei `tp-card-aktion`/`tp-card-groessen`, `header-group.json` bei 50 von 50 Blöcken) |
| `schrift:guard` | 625 Dateien, 0 Fehler |
| `themecheck:guard` | 0 Fehler, 0 neue Warnungen (Baseline 52, aktuell 52) |
| `seo:check` | 0 Fehler, 14 Warnungen (Abschnitt 6), 42 Seiten-/Viewport-Prüfungen, 140 interne Links geprüft, Lauf 07.12. 13:39 |

## 2. Was seit dem 18.11. behoben ist (neu belegt)

| Alter Befund | Beleg heute |
|---|---|
| 11.11. Nr. 7: doppelte ID `cart-drawer-heading-empty` | Live: auf allen sechs ausgewerteten Seiten keine doppelte ID |
| 11.11. Nr. 5: `tp-startseite.css` 14-mal eingebunden | Live: 3 Tags je Seite (vorher 14); Quelltext trägt die Zeile noch in 4 Dateien |
| 11.11. Nr. 3: Produkt-JSON-LD wiederholt die Beschreibung je Variante | Live: Variantenknoten ohne `description` (Alvento: 87 KB statt 135 KB, 36 Varianten) |
| 18.11. Nr. 1: Menübilder ohne `width`/`height` | `snippets/tp-menu-bild.liquid:53` setzt `width="800" height="450"`; Live auf allen Seiten 0 Bilder ohne Maße (alle `<img>`, nicht nur Menü) |
| 18.11. Nr. 3: Rollwarerechner als 94 KB Inline-Skript | `assets/tp-rollware-rechner.js` (98 KB, cachebar), eingebunden mit `defer` in `blocks/tp-rollware-rechner.liquid:1450`; im Live-HTML der Produktseite kein Rechner-Skript mehr unter den größten Inline-Skripten (Commit `5288b1d6`) |
| 18.11. Nr. 4: Reste-Seite ohne gepflegten SEO-Titel/-Beschreibung | Live: Titel "Teppichboden Reste & Restposten kaufen", vollständige Beschreibung ohne Abbruch |
| 11.11. Nr. 6: Reste ohne `ItemList` | Live: `ItemList` vorhanden (`sections/main-collection.liquid:246-253`) |
| 11.11. Nr. 8: Offer-URL mit Maßparametern, Canonical ohne | Kein Fehler, sondern gewollt: `snippets/tp-product-structured-data.liquid:55-64` (Angebot genau dieser Größe, gleicher Preis im Zusatzfeed). Als erledigt geschlossen. |

## 3. Weiter offen (erneut geprüft)

**A. (Mittel, H4) HTML-Gewicht vor `<main>`, vor allem Mega-Menü im Kopf.**
Rohgröße der Seite / Byte vor `<main>`: Startseite 605 KB / 384 KB (18.11.: 747 KB gesamt), Kollektion 1,30 MB / 534 KB (1,23 MB), Produkt 871 KB / 444 KB (827 KB), Teppich nach Maß 1,04 MB / 410 KB, Ratgeber 466 KB / 371 KB. Das `<header>` allein ist auf jeder Seite 143 KB (`mega-menu` 256-mal im HTML). Die Kollektion ist gegenüber 18.11. gewachsen (+60 KB vor `<main>`), das Menü selbst nicht.
Vorschlag: Menüinhalt mobil erst beim Öffnen nachladen, vorher/nachher mit `lighthouse:messen`. Aufwand M (Regressionsrisiko im Menü, Hauptmenü nur mit `scripts/menue-umbau.mjs`).

**B. (Niedrig, SD) Kollektionen ohne Produktliste im JSON-LD** außer Reste. Live: Teppichboden und Teppich nach Maß tragen nur `Organization`, `BreadcrumbList`, `FAQPage`. Bewusst ausgesetzt (Seitengröße, 255 Produktlinks bei 33 verschiedenen Produkten in `<main>` der Kollektion). Unverändert.

**C. (Niedrig, R) `llms.txt`** nennt weiterhin nur Datenschutz und AGB (von Shopify erzeugt, keine Theme-Datei). Die Seiten `/policies/refund-policy`, `/policies/shipping-policy`, `/policies/legal-notice` antworten 200 mit 3 000 bis 7 600 Zeichen Text.

**D. (Niedrig) Leerer, versteckter Link `data-bf-alle`** aus dem Lauf vom 18.11.: nicht erneut untersucht, war kein Befund für Screenreader.

## 4. Neu

**N1. (Hoch, APP-C4/APP-H1) Judge.me-App-Einbettung lädt auf jeder Seite, 52,6 KB Inline-Block im `<head>`.**
Beleg: Live-HTML aller Seiten enthält `<!-- Start of Judge.me Core -->` bis `End` (52 595 Byte ab Position ~141 000; davon `window.jdgmSettings` 40 KB inline), dazu `loader.js` (mit `defer`) und `shopify_v2.css` aus `cdn.shopify.com/extensions/...`, drei `dns-prefetch`-Ziele (`cdn.judge.me`, `cdn1.judge.me`, `api.judge.me`). In den Audits vom 11. und 18.11. wurde die App nicht erwähnt ("kein App-Embed im HTML"), sie ist also seitdem aktiv oder war dort übersehen. Im Theme-Quelltext steht kein Judge.me-Code außer der Anbindung in `sections/tp-bewertungen.liquid` (Zeilen 15-46, wartet auf den App-Loader).
Wirkung: 52 KB mehr HTML vor `<main>` auf Startseite, Kategorien, Ratgeber und Maß-Seiten, die keine Bewertungen zeigen; Fremd-Stylesheet blockiert das Rendern. Das Produkt-JSON-LD gibt korrekt kein `aggregateRating` aus, solange kein Bewertungs-Metafeld gefüllt ist (`snippets/tp-product-structured-data.liquid:621-634`); nicht geprüft, ob Produkte Bewertungen haben.
Vorschlag: Im Theme-Editor die App-Einbettung (App-Embeds) nur dort laden lassen, wo Bewertungen erscheinen, oder die Einstellung "Skript erst bei Sichtbarkeit laden" der App prüfen. `tp-bewertungen` und die Judge.me-QR-Links (`judgeme_*` in der Adresse) vorher gegenprüfen. Aufwand S bis M, Messung nötig.

**N2. (Mittel, SD/H4) Produkt-JSON-LD wiederholt Versand und Rückgabe je Variante.**
Beleg: Alvento, 36 Varianten, 87 499 Byte; je Variante 1 592 Byte, davon 464 Byte `shippingDetails` + `hasMerchantReturnPolicy` (zusammen rund 17 KB, identisch in jedem Offer). `snippets/tp-product-structured-data.liquid:541-544`.
Wirkung: Gewicht ohne Zusatznutzen für Crawler; Google liest die Angaben je Offer, ein Verweis per `@id` ist dort nicht belegt. Deshalb nur nach Prüfung im Rich-Results-Test ändern.
Vorschlag: prüfen, ob eine gemeinsame Definition per `@id`-Verweis akzeptiert wird; sonst so lassen. Aufwand M, Wirkung klein.

**N3. (Niedrig, SD-39..42) Teppich nach Maß (Hersteller-Produkt) ohne `shippingDetails`.**
Beleg: Allora-Produkt live: Offer mit `hasMerchantReturnPolicy`, aber ohne `shippingDetails`; Meta-Beschreibung nennt "Lieferzeit ca. 14 Tage". Der Quelltext gibt `shippingDetails` bewusst nur bei einer Werktage-Spanne aus (`snippets/tp-product-structured-data.liquid:218-224`, "fail closed"; Kalendertage werden nicht umgerechnet).
Wirkung: Versandangabe fehlt im Markup solcher Produkte (Merchant-Center-Einstellung geht bei Google vor).
Vorschlag: Kein Theme-Code. Nur wenn der Inhaber die Lieferzeit der Hersteller-Teppiche als Werktage-Spanne belegen kann, trägt der Shop sie ein. Aufwand S (Shopdaten, Inhaber).

**N4. (Niedrig, S-M5) Suchseite ohne `noindex`, nur per `robots.txt` gesperrt.**
Beleg: `/search?q=velours` live: 200, selbstreferenzierender Canonical, kein Robots-Meta; `robots.txt` hat `Disallow: /search` (`templates/robots.txt.liquid`, Kopfkommentar). Eine per robots gesperrte Seite kann Google nicht auf `noindex` prüfen; eine verlinkte URL kann ohne Inhalt im Index landen.
Vorschlag: Beobachten (Search Console, "Indexiert, obwohl durch robots.txt blockiert"); nur bei Treffern `noindex` in `snippets/meta-tags.liquid` ergänzen und dann `Disallow` weglassen. Aufwand S.

**N5. (Niedrig, a11y) Überschriftensprung h2 auf h4 im Suchfenster auf jeder Seite.**
Beleg: `snippets/search-modal.liquid:27` (`<h2>` "Suche", unsichtbar) und Horizon-Ausgabe der Vorschläge `<h4 class="predictive-search-results__title">Teppichboden</h4>` (Live-HTML, 1 Sprung je Seite, sonst keiner in `<main>`).
Wirkung: Überschriftenliste für Screenreader springt; geringe Wirkung.
Vorschlag: Überschriftenstufe der Vorschlagstitel auf `h3` setzen, falls im Theme (nicht Horizon-Kern) steuerbar. Aufwand S.

**N6. (Niedrig, AEO-H4) Ratgeber-Artikel: Autor ist die Organisation.**
Beleg: Live `Article` mit `author` = `Organization` (`@id` auf `#organization`), `publisher` ebenso, `datePublished`/`dateModified` vorhanden, kein `wordCount`. Technisch korrekt und konsistent (`snippets/tp-ratgeber-structured-data.liquid`).
Vorschlag: Eine benannte Fachperson als Autor wäre ein Inhaltsentscheid (Inhaber), kein Theme-Fehler. Aufwand S, nur mit Freigabe.

## 5. Gut umgesetzt (nicht zurückbauen)

- **Abrufbarkeit:** `robots.txt` ohne `Disallow: /` und ohne Sperre für Such-Crawler; GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot, Claude-SearchBot, Google-Extended erhielten alle 200 auf eine Produktseite (`templates/robots.txt.liquid` reicht `robots.default_groups` durch). `sitemap.xml` mit Produkt-, Seiten-, Kollektions-, Blog- und Artikel-Unter-Sitemaps (37 Artikel), http und Domain ohne `www` leiten per 301 um.
- **R-C2 Antwortseiten als Text:** Versand und Lieferung, Muster, Widerruf, Kontakt, Liefer- und Verlegeservice, Ratgeber, Unsere Arbeit: alle 200, ein `<h1>`, Canonical, 3 000 bis 11 600 Zeichen Text im rohen HTML.
- **Grundlagen auf allen sechs Hauptseiten:** genau ein `<title>`, eine Meta-Description (Startseite, Kollektionen, Produkte, Ratgeber mit eigenem Text), absoluter Canonical ohne Parameter, ein `<h1>`, Open Graph vollständig (`og:image` mit Breite/Höhe, bei Produkten `og:price`), Twitter Card, kein Bild ohne `alt` (0 von 96 bis 279 Bildern), kein Bild ohne `width`/`height`, Skip-Link als erstes Element, keine blockierenden Skripte (`<script src>` ohne `defer`: 0), kein `noindex` auf Inhaltsseiten, keine doppelten IDs.
- **LCP-Vorbereitung:** Startseite und Produkt setzen `fetchpriority="high"` gezielt (1-2 Bilder), alle übrigen Bilder lazy (93 von 96 Startseite, 278 von 279 Kollektion).
- **Strukturierte Daten:** Produkt `ProductGroup` mit 36 `hasVariant`, `variesBy`, `additionalProperty`, `shippingDetails`, `hasMerchantReturnPolicy`, `priceSpecification` (m²-Preis, bewusst); `Organization` mit `@id` und `sameAs`, `WebSite`, `BreadcrumbList`, `FAQPage` auf Startseite, Kollektionen und Maß-Produkt, `Article` mit `author`/`publisher`/`dateModified`; kein Microdata (`itemscope` 0), kein zweites Schema aus einer App.
- **Fehlerseiten:** 404 liefert Status 404 mit Menü-Weg zurück und Telefonnummer; leere Suche zeigt Vorschläge statt leerer Seite.
- **Fremd-Origins:** außer Shopify nur Judge.me (siehe N1); kein Chat-, Popup- oder Barrierefreiheits-Overlay-Skript.

## 6. seo:check

Lauf am 07.12.2026, 99,8 s, Exit 0: 0 Fehler, 14 Warnungen. Elf davon sind `TOUCH_TARGET` (Stichprobe kleiner Tippziele, Desktop und Handy), eine `NOINDEX_UNCLEAR` (Warenkorb: kein explizites `noindex`, robots.txt sperrt `/cart/`, kein Befund), eine `ROLL_WIDTH_FILTER_ADMIN` (nativer Filter für Rollenbreite im Admin nicht aktiviert; Shop-Einstellung, kein Theme-Fehler). Defekte interne Links: keine. Die Touch-Ziele sind Befund N7.

**N7. (Niedrig, a11y/Handy) Kleine Tippziele auf Produktseiten.**
Beleg (`seo:check`, Stichprobe, gleiche Ziele am Handy): Teppichboden-Produktseite "Mehr dazu"-Knöpfe 24 x 24 px (zwei, am Handy gleich), Paket-Plus/Minus bei Klickvinyl und Klebevinyl 36 x 36 px, Kategorie "mehr" 36 x 32 px, "Oder: Vorschläge von uns anfordern" 33 px hoch. 24 x 24 px ist die Mindestgröße nach WCAG 2.2 (2.5.8, Stufe AA); die Empfehlung für Handys liegt höher (Schwelle dieses Audits: 44 px).
Vorschlag: Tippfläche per Innenabstand oder `min-height` auf mindestens 44 px, Optik unverändert; die Paket-Knöpfe gehören zum Paketrechner (fertige Funktion, nur Fläche, keine Logik). Aufwand S bis M.

## 7. Top 10 zuerst

Wirkung = erwarteter Nutzen für Ladezeit, Auffindbarkeit oder Zugänglichkeit; Aufwand klein/mittel/groß.

| # | Befund | Ort | Aufwand | Erwartete Wirkung |
|---|---|---|---|---|
| 1 | N1 Judge.me nur dort laden, wo Bewertungen stehen (52,6 KB im Kopf jeder Seite) | App-Embed im Theme-Editor, `sections/tp-bewertungen.liquid` | klein bis mittel | hoch: weniger HTML vor `<main>` auf allen Seiten ohne Bewertungen |
| 2 | A Mega-Menü mobil erst beim Öffnen laden (143 KB je Seite) | `sections/header.liquid`, `snippets/tp-menu-bild.liquid`, Menü per `scripts/menue-umbau.mjs` | mittel | hoch für mobile Ladezeit, mit `lighthouse:messen` belegen |
| 3 | `tp-startseite.css` nur einmal einbinden (3 Tags live, 4 Dateien tragen die Zeile) | `sections/tp-start-faq.liquid` u. a. | klein | gering bis mittel |
| 4 | N5 Überschriftenstufe im Suchfenster (h2 auf h4) | `snippets/search-modal.liquid`, Horizon-Vorschläge | klein | gering (Barrierefreiheit) |
| 5 | N4 Suchseite: Indexierung beobachten, nur bei Treffern `noindex` ergänzen | `snippets/meta-tags.liquid`, `templates/robots.txt.liquid` | klein | gering bis mittel (Index sauber) |
| 6 | N2 Versand/Rückgabe im Produkt-JSON-LD nicht je Variante wiederholen (rund 17 KB je Produkt mit 36 Varianten) | `snippets/tp-product-structured-data.liquid:541-544` | mittel | gering, nur mit Rich-Results-Test |
| 7 | N3 Lieferzeit der Hersteller-Teppiche als Werktage belegen, damit `shippingDetails` entsteht | Shopdaten (Inhaber) | klein | gering bis mittel (Versandangabe im Rich Result) |
| 8 | C `llms.txt` um Widerruf/Versand ergänzen | Shopify-Plattform, nicht im Theme | klein (nur wenn Shopify es zulässt) | gering |
| 9 | B `ItemList` auf Kategorie-Seiten (nur kurze Listen) | `sections/main-collection.liquid:246-253` | mittel | gering |
| 10 | N7 Tippziele auf Produktseiten auf 44 px vergrößern (Mehr dazu 24 px, Paket-Knöpfe 36 px) | `blocks/` der Kaufleiste, Paketrechner nur Fläche | klein bis mittel | mittel für Handy-Bedienung |

Außerhalb der Top 10: N6 (benannte Fachperson als Ratgeber-Autor, Inhaltsentscheid).

**Kleine, risikoarme Theme-Änderungen ohne Preis- oder Checkout-Bezug:** Nr. 3 (CSS-Einbindung), Nr. 4 (Überschriftenstufe), Nr. 10 (Tippflächen, Paketknöpfe nur Fläche) und, bei Beobachtungsergebnis, Nr. 5. Nr. 1 ist eine App-Einstellung im Editor, keine Code-Änderung. Nr. 2 und Nr. 6 sind Theme-Änderungen mit eigenem Prüfumfang (Menü, JSON-LD). Nr. 7 und 8 sind Shop- oder Inhaberentscheidungen; Nr. 9 ist eine Theme-Änderung mit Seitengrößen-Abwägung.

## 8. Nächster Schritt

Befunde, die umgesetzt werden sollen, als Aufgabe per `npm run task` anlegen; dieses Audit ändert nichts.

## 9. Abarbeitung 07.12.2026 (Nachprüfung im Quelltext von `main`)

- [x] Nr. 3 `tp-startseite.css`: kein Fehler. Eingebunden nur in `layout/theme.liquid:61`; die zwei weiteren Treffer im Live-HTML sind CSS-Kommentare aus `snippets/tp-gestaltung.liquid` (Zeilen 18 und 76), keine Tags.
- [x] Nr. 4 Überschrift im Suchfenster: die Vorschlagstitel tragen schon `aria-level="3"` (`snippets/predictive-search-products-list.liquid:26,85`), Screenreader lesen Stufe 3; das Tag `h4` bleibt wegen der Horizon-Typografie.
- [x] Nr. 10 Tippziele „Mehr dazu“ und „Oder: Vorschläge von uns anfordern“: Trefferfläche bereits 44 px über `::after` (`blocks/tp-rollware-rechner.liquid:727-729`, `assets/tp-boden-finder-abschnitt.css:70-73`); `seo:check` misst nur die sichtbare Box. Paket-Plus/Minus (36 px) bleibt: Paketrechner mit Warenkorbbezug, nicht in diesem Lauf.
- [x] Nr. 2 Mega-Menü (Messung 07.12., Live-Startseite): Die Handy-Schublade (`<header-drawer>`) ist nur 7,5 KB; die 143 KB sind das Desktop-Mega-Menü, am Handy ausgeblendet. Gzip sind es 15 KB von 120 KB Seite, 55 von 56 Bildern im Kopf sind `loading="lazy"` (am Handy kein Abruf). Nachladen ginge nur für alle Geräte (dasselbe HTML), also mit Hover-Verzögerung am Desktop und ohne Menülinks im ersten HTML. Nicht umgesetzt; neu prüfen, falls `lighthouse:messen` am Handy DOM-Größe als Bremse zeigt.
- [x] Nr. 6 Versand/Rückgabe je Variante: Alvento (Teppich nach Maß) 41,0 KB → 31,8 KB roh, gzip 2 992 → 2 733 Byte (−259 Byte). Wirkung vernachlässigbar, Rich-Result-Risiko bleibt: so lassen.
- [x] Nr. 9 `ItemList` auf Kategorieseiten: erledigt, `snippets/tp-itemlist-kategorie.liquid` (Commit 3b8df4e45), eingebunden in `sections/main-collection.liquid:246`.
- [x] Nr. 1 Judge.me: kein Theme-Fix (App-Einbettung im Theme-Editor).
- [x] Nr. 5 Suchseite `noindex`: kein Theme-Fix, erst bei Treffern in der Search Console beobachten.
- [x] Nr. 7 und 8: kein Theme-Fix (Shopdaten bzw. Shopify-Plattform).
- [x] N6 `wordCount` im Ratgeber-JSON-LD: Nutzen minimal, nicht umsetzen.
- [x] Befund D `data-bf-alle`: kein Fehler, bewusst `hidden`, wird von `assets/tp-boden-finder.js` befüllt.
