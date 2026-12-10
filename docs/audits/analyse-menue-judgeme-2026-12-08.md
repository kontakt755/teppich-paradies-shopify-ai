# Analyse Mega-Menü und Judge.me (nur lesend, 08.12.2026)

Messung per curl gegen die Live-Seiten, ohne Preview-Parameter, mit `Accept-Encoding: gzip`. Rohdaten lagen in `/private/tmp/claude-502/s/867846537171/scratchpad/h/`. Nicht gemessen: Lighthouse, echte Ladezeit am Handy, Render-/DOM-Kosten. Das sind alles Schätzungen und als solche gekennzeichnet.

## Teil A: Mega-Menü

### A1. Gemessene Größen

| Teil | roh | gzip |
|---|---|---|
| Startseite gesamt | 606 923 B | 120 175 B (Antwort-Header) |
| Kategorie `/collections/teppichboden` | 1 318 009 B | 169 652 B |
| `<header>` (Startseite) | 143 584 B | 15 470 B |
| `<header>` (Kategorie) | 143 231 B | 15 417 B |
| davon Desktop-Menü `<header-menu>` | 116 491 B | 9 249 B |
| davon Handy-Schublade `<header-drawer>` | 7 495 B | 2 342 B |
| Rest (Logo, Suche, Aktionen, Styles) | ca. 19 600 B | n. gemessen |
| Byte vor `<main>` (Startseite) | 383 853 B | |

Das Menü ist also ca. 19 % des Startseiten-HTML roh, aber nur ca. 8 % gzip (9,2 von 120 KB). Das Menü ist auf Startseite und Kategorie bytegleich (116 491 vs. 116 562 B).

Aufschlüsselung `<header-menu>` (116 491 B roh, 949 Elemente im ganzen Header):
- `<img>`-Markup: 55 Bilder, 46 822 B (40 %). Davon `srcset` 27 770 B, `sizes` 6 834 B, `src` 5 958 B. Jedes Bild hat 3 Stufen (200/300/400) plus `sizes`, `width=800 height=450`, `loading=lazy`, `fetchpriority=low` (`snippets/tp-menu-bild.liquid:53`).
- Wrapper `div`/`span`/`li`/`ul`: ca. 34 000 B, 328 `span`, 115 `div`, 108 `li`.
- `class`-Attribute 22 547 B, `style`-Attribute 9 303 B, 7 `<style>`-Blöcke 3 647 B (im ganzen Header).
- Einrückung und Leerraum: 15 455 B roh (nur ca. 0,6 KB gzip).
- Nur 38 Links (alle verschieden) und 5,4 KB sichtbarer Text.
- Links: 38 Menülinks stehen im Desktop-Menü. Die Schublade trägt im Erst-HTML nur 9 Hauptlinks.

### A2. Wie es gerendert wird (Beleg)

- `sections/header.liquid:51-72` rendert den Block `_header-menu` dreimal (Desktop, `variant: 'mobile'` für die Schublade, `navigation_bar`), jeweils mit denselben Bildkacheln.
- Der Mechanismus "leicht zuerst, voll später" ist schon da (Horizon, `snippets/header-drawer.liquid:30-41`, `snippets/mega-menu-list.liquid:30-41`: `eager_loading` ist nur beim Section-Rendering-Aufruf wahr). `snippets/header-drawer.liquid:98-115`: im Erst-HTML steht nur die schlanke Hauptebene (`tp-dn--vorab`), den vollen Drawer liefert die Hydration (Kommentar nennt "~80 KB mit Bildern", PR #750).
- `sections/header.liquid:1303-1308`: `hydrate()` holt per Section Rendering API den ganzen Header im Leerlauf (`assets/section-hydration.js:31-35`, `requestIdleCallback`) und ersetzt nur Knoten mit `data-hydration-key`.
- Gemessen: Diese Hydrations-Antwort ist 231 784 B roh / 23 040 B gzip und kommt auf jeder Seite zusätzlich, auf Desktop und Handy. Darin: Schublade 95 695 B roh / 9 647 B gzip (59 Links, 55 Bilder), Desktop-Menü 116 491 B (identisch zum Erst-HTML).
- Bilder: Menübilder sind `loading=lazy`, laut `assets/header-menu.js:419-427` bis zum ersten Zeichen von Absicht per CSS `display:none`; am Handy wird das Desktop-Menü nicht angezeigt, die Bilder werden dort nicht abgerufen (aus Code und dem Audit-Befund vom 07.12.; nicht per Netzwerkmitschnitt geprüft).

**Wichtigste Erkenntnis:** Weg 1 und Weg 2 der Aufgabe sind größtenteils schon umgesetzt. Die Handy-Schublade ist bereits im Erst-HTML auf 7,5 KB verschlankt und der volle Teil kommt per Section Rendering API. Doppelt gerendertes Markup gibt es im Erst-HTML nicht: Desktop-Menü 116 KB und Schublade 7,5 KB sind verschieden. Die 143 KB sind fast nur das Desktop-Menü. Der Audit-Befund Nr. 2 ("mobil erst beim Öffnen laden") trifft dadurch nicht den Kern.

### A3. Die Wege im Vergleich

**Weg 1: Handy-Menü erst bei Antippen nachladen (statt im Leerlauf nach jedem Seitenaufruf).**
- Idee: `hydrate()` in `sections/header.liquid:1304-1307` nicht im Leerlauf, sondern beim ersten `pointerdown`/`focusin` auf den Menü-Knopf (oder auf `header-menu`-Hover am Desktop) auslösen, Rückfall nach z. B. 10 s Leerlauf.
- Ersparnis (gemessen, pro Seitenaufruf ohne Menü-Nutzung): 1 Anfrage, 23 KB gzip Transfer, 232 KB zu parsen und zu morphen. Das sind rund 19 % der Seite gzip. Auf Desktop ist die Schublade unsichtbar (`sections/header.liquid:242-248`), dort bringt die Hydration optisch nichts Neues.
- Risiko: Mittel. (a) Erster Tipp auf "Menü" zeigt die Vorab-Liste mit 9 Links ohne Unterebenen, bis die Antwort da ist (nach dem Antippen 100-300 ms, geschätzt): Hier muss der Knopf `touchstart` vorab laden. (b) `request.design_mode` bleibt unverändert. (c) Horizon-Kern: `header.liquid` und `section-hydration` sind Horizon-Dateien, die Änderung ist ein Einzeiler im Inline-Skript, aber bei der geplanten Migration (04.01.2027) neu zu prüfen. (d) SEO: kein Einfluss, die 38 Menülinks stehen schon im Erst-HTML, die Schublade dupliziert sie nur. (e) Barrierefreiheit/No-JS: Die Vorab-Liste bleibt als Rückfall (`snippets/header-drawer.liquid:111-`).
- Dateien: `sections/header.liquid` (Zeile 1303-1308), ggf. `assets/header-drawer.js`.
- Aufwand: S bis M. Test: `npm run -s pruefen`; Preview-Theme; Handy 390 px: Menü öffnen (kalt, direkt nach Laden), Unterebene Vinyl, Zurück, Schließen; Tastatur (Tab, Escape); Desktop-Hover (alle neun Punkte); Netzwerk: 1 Anfrage weniger beim Laden; `lighthouse:messen` vorher/nachher am Handy.

**Weg 2: Doppelt gerendertes Markup zusammenlegen.**
- Im Erst-HTML nicht vorhanden (siehe oben). In der Hydrations-Antwort stehen Desktop-Menü und volle Schublade mit 55 Bildern je, aber das ist nach Weg 1 nur bei Bedarf geladen. Zusammenlegen würde die gemeinsame Darstellung von zwei sehr verschiedenen Oberflächen (Bildkarten vs. Schubladenzeile) erzwingen. Nicht empfohlen. Ersparnis: unbekannt, Risiko hoch (`tp-nav.css`, `tp-mega-menu.css`).

**Weg 3: Schwere Teile kürzen (Menübilder-Markup).**
- Gemessen als Simulation am Live-Menü: ohne `srcset`/`sizes` 116 491 -> 81 887 B roh, gzip 9 249 -> 7 484 B (-1,8 KB). Ohne alle Bilder 69 669 B roh, 5 729 B gzip (-3,5 KB gzip). Leerraum entfernen: -14 KB roh, -0,6 KB gzip.
- Realistisch und ohne Funktionsverlust: `widths` von 3 auf 2 Stufen (`snippets/tp-menu-bild.liquid`, Parameter `widths`, Standard 200,300,400,600,800 laut Doku) und das `sizes` kürzen: ca. -12 KB roh, ca. -0,6 KB gzip (geschätzt). Leerraum per `{%- -%}` in `snippets/tp-menu-spalten.liquid` und `snippets/mega-menu-list.liquid`: -10 bis -14 KB roh, -0,5 KB gzip.
- Risiko: niedrig bei Rand- statt Bildkürzung; Bilder ganz herausnehmen wäre ein Designverlust (Karten mit Bild sind die Optik, Inhaber-Entscheidung) und tut dem Handy nichts, weil dort nichts geladen wird.
- Aufwand: S. Test: `liquid:guard`, `menu:guard`, Desktop-Hover-Vergleich per Screenshot.

**Nicht tun:** Das Desktop-Menü selbst nachladen. Dann fehlen die 38 internen Kategorie-Links im ersten HTML (Crawler ohne Ausführung von JavaScript, Hover-/No-JS-Nutzer, `menu:guard`). Die Ersparnis wäre nur ca. 9 KB gzip. Aufwand und Risiko stehen in keinem Verhältnis.

### A4. Empfehlung Teil A

Der Befund Nr. 2 sollte neu gefasst werden: Das Menü kostet im Erst-HTML 9,2 KB gzip, die eigentliche Last ist die zusätzliche Hydrations-Anfrage (23 KB gzip, 232 KB roh) nach jedem Seitenaufruf. Kleinster sicherer erster Schritt: erst messen (`npm run -s lighthouse:messen` Handy, Startseite und Kategorie, mit und ohne Hydration per Testtheme), dann Weg 1 nur für Desktop (Breite >= 750 px, wo die Schublade nicht sichtbar ist): `hydrate()` dort weglassen oder bis `pointerenter` auf das Menü zurückstellen. Das ändert auf dem Handy nichts, bringt auf dem Desktop 23 KB gzip weniger. Weg 3 (2 statt 3 Bildstufen) danach als Zugabe. Dabei bleibt das Hauptmenü unverändert (`scripts/menue-umbau.mjs` ist nicht berührt, es ändert sich nur Rendering-Code).

Nicht gemessen: ob die Hydration die Lighthouse-Werte (LCP, TBT) tatsächlich verschlechtert, die DOM-Größe (949 von 2 605 Elementen auf der Startseite sind Header, 36 %), und der Netzwerkmitschnitt am Handy.

## Teil B: Judge.me

### B1. Was im Live-HTML steht

- Quelle: App-Embed "Judge.me Core" (`<!-- BEGIN app block: shopify://apps/judge-me-reviews/blocks/judgeme_core/... -->`), steht im `<head>` (Position 141 114 von 229 083 `</head>`), kein Theme-Code. Das Theme enthält keinen `judgeme_core`-Aufruf (grep in `layout/`, `sections/`, `snippets/`, `blocks/`).
- Größe: 52 625 B roh / 14 323 B gzip (8,7 % des Startseiten-HTML roh, 11,9 % gzip, bezogen auf 120 175 B).

| Teil | roh | gzip |
|---|---|---|
| `<script class='jdgm-settings-script'>window.jdgmSettings={...}` | 40 086 B | 9 794 B |
| Style `jdgm-settings-style` (Farben/Variablen) | 4 514 B | n. gemessen |
| Style `jdgm-miracle-styles` (Animationen) | 3 215 B | n. gemessen |
| Loader-Skript `jdgm-script` | 2 516 B | 1 224 B |
| `theme_fix_tags`-Skript (leer, `jdgmThemeFixes = null`) | 1 729 B | 535 B |
| 3 `dns-prefetch` (`cdn`, `cdn1`, `api`.judge.me), `noscript`-CSS, `loader.js` (defer), `shopify_v2.css` | Rest | |

- Inhalt von `jdgmSettings`: 653 Schlüssel. 438 davon sind Textfelder mit rund 27 000 B (Übersetzungen aller Widgets auf Deutsch, z. B. `accessibility_labels` 3 406 B, DSGVO-Texte 517/342/334 B, Gutscheintexte, Fehlermeldungen), 215 sind Schalter/Zahlen. Es sind Einstellungen und Texte, keine Bewertungsdaten. Ein Teil der Texte (Gutschein-, Fotoformular-, Frage-und-Antwort-Texte) ist für Widgets, die das Theme nicht nutzt.
- Bewertungssterne im Shop kommen nicht aus diesem Block: Die Produktkarten und Sterne unter dem Titel lesen die Metafelder `reviews.rating`/`reviews.rating_count` (`sections/tp-bewertungen.liquid`, `snippets/tp-sterne`). Im Settings-Block stehen `preview_badge_collection_page_install_preference: false` und `preview_badge_product_page_install_preference: false`: Judge.me selbst zeigt in Listen keine Sterne.

### B2. Welche Widgets das Theme nutzt

- Nur ein App-Block: `judgeme_widget` (Bewertungsliste mit Formular) in 9 Produkt-Templates (`templates/product.*.json`, z. B. `product.teppich.json:557`), eingebunden über `sections/tp-bewertungen.liquid`.
- Kein Preview-Badge in Listen, kein Star-Badge-Block, keine Bewertungsseite, kein Karussell, kein Frage-und-Antwort-Block im Theme (grep nach `jdgm`/`judgeme` in `sections`, `snippets`, `blocks`, `layout`, `templates`: nur `tp-bewertungen`, `tp-bewertungshinweis` und die Produkt-Templates; `tp-bewertungshinweis.liquid:20-22` stylt nur das Kaufabzeichen).
- Das Widget wird schon erst bei Bedarf geladen (`sections/tp-bewertungen.liquid`, Kommentar 25.11.2026): `<template>` + IntersectionObserver, 800 px Abstand oder Link `#bewertungen`/`judgeme_*`. Dafür wird aber der Loader aus dem Core-Embed gebraucht: Das Skript sucht `script[src*="judgeme"][src*="/loader.js"]` und `window.jdgm` und startet ihn neu. Ohne Core-Embed gäbe es kein Widget (Judge.me: jedes Widget braucht den Embed).

### B3. Was Judge.me dazu sagt (Quellen)

- Judge.me-Hilfe, "Installing the review widget": Der App-Embed lädt Widget-Einstellungen und Styles in das Theme, zeigt allein nichts an, jedes Widget braucht ihn; Schalter im Theme-Editor unter App-Einbettungen. Ein Hinweis, den Embed auf bestimmte Seiten zu beschränken oder die Größe zu verringern, steht dort nicht. https://judge.me/help/en/articles/11424925-installing-the-review-widget
- Judge.me-Hilfe (Canvas-Anleitung): Den Core-Code nie von Hand einfügen, weil er mit neuen Widgets nicht funktioniert. https://judge.me/help/en/articles/17771520-using-judge-me-reviews-with-shopify-canvas
- Eine Einstellung "nur auf Produktseiten laden" oder "Einstellungen verkleinern" habe ich in der Judge.me-Dokumentation nicht gefunden. Die Suche ergab keinen Beleg; Antwort gibt nur der Judge.me-Support (support@judge.me).

### B4. Handgriff für den Inhaber und Bewertung

Belegt (aus der Doku und dem Live-HTML): Der Embed lässt sich nur ganz an- oder abschalten (Theme-Editor, Symbol "App-Einbettungen", Schalter "Judge.me"), nicht pro Seitentyp. Ganz abschalten wäre falsch: Das Produkt-Bewertungs-Widget und die Formular-Links (QR-Karte) liefen nicht mehr. Die Sterne unter dem Titel und in den Karten blieben dagegen (Metafelder), die Widget-Liste verschwände.

Schritte (nur Vorschläge, nicht belegt, mit Judge.me-Support klären):
1. Judge.me-Support (support@judge.me) fragen: "Kann der Core-Embed nur auf Produktseiten laden oder der Settings-Block verkleinert werden (653 Schlüssel, 40 KB, Texte unbenutzter Widgets)?" Für Preview-Badge/Karussell/Q&A im Admin unter Judge.me, Einstellungen, Widgets nachsehen, ob unbenutzte Widgets abschaltbar sind (Preview-Badge steht schon auf aus).
2. Im Theme-Editor App-Einbettungen prüfen, dass keine zweite Judge.me-Einbettung (z. B. Star-Badge-Embed) aktiv ist. Im Live-HTML liegt nur eine (`judgeme_core`).
3. Nichts ändern, bevor Support geantwortet hat. Danach Vorher/Nachher mit `npm run -s lighthouse:messen` auf Startseite und Produktseite.

- Erwartete Ersparnis, falls Judge.me eine Seitenbeschränkung oder Kürzung anbietet: bis 14 KB gzip / 52 KB roh pro Seite auf Nicht-Produktseiten (gemessen als Blockgröße, die Ersparnis bei Kürzung nur geschätzt).
- Risiko: Mittel. Schaltet man den Embed ab oder beschneidet ihn falsch, verschwinden Widget und Formular auf der Produktseite; zudem hängt `sections/tp-bewertungen.liquid` am Loader (`jdgm._loaderExecuted`, `loader.js`-Suche) und bricht bei Änderungen am Judge.me-Embed leise. Rechtlich: Hinweis nach § 5b UWG steht in `snippets/tp-bewertungshinweis.liquid`, bleibt unberührt.
- Eigenbau-Alternative (Theme-Seite, ohne App-Einstellung): Der Embed wird von Shopify automatisch in `<head>` eingefügt. Ihn auf Produktseiten zu beschränken geht im Theme nicht ohne App-Mitwirkung (Ausgabe kommt aus dem App-Block, nicht aus einer Theme-Datei). Nicht empfohlen.

### B5. Empfehlung Teil B

Eine Judge.me-Anfrage per Support-Mail (Handgriff für den Inhaber, bzw. in der Werkbank als Eintrag). Bis zur Antwort nichts umstellen. Der Block kostet 14 KB gzip pro Seite (12 % des HTML), ist aber im `<head>` von der Menü-Hydration (23 KB gzip) und den Produktbildern in der Größenordnung nachrangig. Wenn Judge.me nichts anbietet, bleibt der Zustand: Widget lädt schon erst bei Sichtbarkeit.

Nicht gemessen: tatsächlicher Einfluss des Blocks auf FCP/LCP (Lighthouse), Größe von `loader.js` und `shopify_v2.css` (Fremd-Origins, nicht abgerufen), Verhalten bei Abschalten einzelner Judge.me-Widgets im Admin (Admin ist nicht zugänglich).
