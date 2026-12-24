# Verfeinerung: Shop, Theme, Control Center (Stand 17.12.2026)

> Fassung für das öffentliche Repository: Besuchs-, Verkaufs- und Suchzahlen sowie interne Bezugswege sind entfernt.
> Abschnitt 4 (Auftrags-App) ist nicht enthalten.

Nur lesendes Audit. Keine Code-Änderung, kein Deploy, keine Anmeldung, nichts abgesendet. Lieferanten stehen nur als Pseudonym.

## Quellen und Grenzen

- **Vorhandene Belege zuerst:** `docs/audits/kaufverhalten-2026-12-11.md` (Trichter, Nachtrag Sichtprüfung), `docs/audits/theme-audit-2026-12-07.md` (inkl. Abschnitt 9 „Abarbeitung“), `docs/audits/shop-next-level-2026-12-05.md`, `docs/audits/w-375-handy-kategorien/README.md`, Issues `#2996`, `#2999`, `#3117`, `#2071`, `#3219` (`npm run task -- list`, `gh issue view`).
- **Lighthouse:** nicht neu gemessen. Es lag ein Lauf vom 15.12.2026 (14:27, je 3 Runden) unter `~/teppich-paradies-analyse/lighthouse/2026-12-15-14-27/laeufe.json` vor; daraus die Medianwerte. Was „mit“ und „ohne“ im Dateinamen bedeutet, wurde nicht geprüft.
- **Live-Shop heute (17.12.):** Playwright, je Seite ein Abruf bei 390 px (Handy-Emulation) und 1440 px: Startseite, `/collections/teppichboden`, `/products/alvento-teppichboden-400cm-500cm`, `/cart`. Der Warenkorb war **leer** (nichts hineingelegt, da das den Shop-Zustand ändert); der Warenkorb mit Zeilen ist daher nur aus dem Bericht vom 11.12. bekannt. Größen sind roh, Anfragezahlen und Bytes je Ressource ungefähr (`content-length` fehlt bei manchen Antworten).
- **Control Center:** nur Quelltext und Übergaben gelesen, nicht im Browser bedient (Anmeldung nötig). Befunde dort sind überwiegend Vermutungen und so gekennzeichnet.
- **Nicht geprüft:** Guards (`npm run -s pruefen`) neu laufen lassen, echte Felddaten (GA4 im Connector nicht gewählt, Issue `#3009`), Checkout, Judge.me-Last heute (letzter Beleg 07.12.).

## Messwerte heute (Live, Playwright)

| Seite | HTML roh 390 px | HTML roh 1440 px | Bilder 390 / 1440 | Anfragen 390 / 1440 | Konsolenfehler | Querscrollen |
|---|---:|---:|---:|---:|---|---|
| Startseite | 667 KB | 581 KB | 151 / 96 | 200 / 214 | 0 | nein |
| Kategorie Teppichboden | 1,35 MB | 1,26 MB | 340 / 285 | 299 / 337 | 0 | nein |
| Produkt Alvento | 949 KB | 864 KB | 172 / 117 | 328 / 338 | 0 | nein |
| Warenkorb (leer) | 530 KB | 445 KB | 120 / 65 | 353 / 357 | 0 | nein |

Außerdem: überall genau ein `<h1>`, kein Bild ohne `alt`, Drittanbieter-Hosts nur Shopify-Dienste (kein Chat-/Popup-Skript). Größtes einzelnes Skript auf der Kategorie: Shopify Web-Pixel-Manager (`wpm`, 91 KB). Die Cookie-Schaltflächen „Akzeptieren“/„Ablehnen“ sind 36 px hoch, „Einstellungen verwalten“ 43 px, „Datenschutzerklärung“ 15 px (Shopify-Banner, Steuerbarkeit im Theme nicht geprüft).

Lighthouse Handy, Medianwerte 15.12. (Lab, 3 Runden): Startseite Score 81–85, LCP 3,7–3,8 s, TBT 177–192 ms; Produktseite Score 68–72, LCP 5,2–5,4 s, TBT 299–394 ms. LCP-Element Startseite: Kategoriekarte (`img.tp-kat__img`), Produktseite: erstes Produktbild (`img.product-media__image`).

## Befunde und Verbesserungen

Spalte „Kritisch“: laut `AGENTS.md` nur Ja bei Preisen, SKUs/Varianten, Checkout, Zahlung, Deploy-Kette, Hooks.

### (1) Shop (Handy 390 px und Desktop)

| # | Bereich | Befund (Beleg) | Verbesserung | Wirkung | Aufwand | Risiko | Kritisch? |
|---|---|---|---|---|---|---|---|
| S1 | Produktseite Handy | Lab-LCP 5,2–5,4 s, Score 68–72 (`laeufe.json` 15.12.); LCP ist das erste Produktbild. Seite 949 KB HTML roh, 172 Bilder im DOM (Playwright heute). | Erstes Produktbild mit richtiger `srcset`/`sizes` und `fetchpriority=high` prüfen, Menge der Bilder im DOM gegen den ersten Bildschirm abgleichen; danach `lighthouse:messen` vorher/nachher. Ursache vorab per Netzwerkprotokoll klären (Vermutung: zu große Bilddatei oder spätes Laden). | hoch | M | niedrig | Nein |
| S2 | Kategorie Handy | Warenkorbquote am Handy deutlich niedriger als am Desktop (`#2999`, `kaufverhalten` Befund 4). Seit 13.11. und 06.12. gibt es die Kompaktansicht (`snippets/tp-mobil-kompakt.liquid`), aber die 90-Tage-Zahl mischt Zeit vor und nach dem Umbau. | Erst messen: Quote der Kategorie-Einstiege nur ab 06.12. gegen Zeit davor (ShopifyQL `FROM sessions`, `human`). Erst danach weitere Kategorien in die Handle-Liste aufnehmen (Kommentar im Snippet: „erst nach der Auswertung“). | hoch | S | niedrig | Nein |
| S3 | Kategorie Handy | Heute 4 Preiselemente im ersten Bildschirm (Selektor `[class*=price]`, kann auch die Preisklassen-Chips treffen: Vermutung); am 11.12. stand im ersten Bildschirm kein Preis. Seitenhöhe heute 13.674 px (11.12.: 22.623 px, anderes Messverfahren, nicht vergleichbar). | Sichtprüfung 390 px: erste Karte mit Preis und Muster-Knopf im ersten Bildschirm? Falls ja, `#2999` mit Beleg ergänzen. | mittel | S | niedrig | Nein |
| S4 | Warenkorb Handy | Vom Warenkorb zur Kasse kommen am Handy deutlich weniger als am Desktop (`#2996`). Sichtprüfung 11.12.: feste Leiste „Zur Kasse“ unten, nichts verdeckt, kein Grund erkennbar. | Quote nicht per Optik, sondern per Messung eingrenzen: Zeitpunkt der Versandkosten, Ladezeit des Warenkorbs, Verhalten Drawer gegen `/cart`; Muster-Warenkorb getrennt auswerten, weil Muster ohne Kaufabsicht die Quote drücken könnten (Vermutung). | hoch | M | niedrig | Nein (nur Auswertung) |
| S5 | Warenkorb/Kasse | Kettelteppich im Checkout mit Mengen in Tausendern („× 599“, „Kettelservice × 1000“, „Formzuschlag × 2955“); ein Teil der abgebrochenen Checkouts betrifft Teppich nach Maß; Menge 1 mit Centbeträgen (0,72 €, 0,89 €, 5,59 €) (`kaufverhalten` Befund 2 und 3). | Bestellabwicklung „Festpreis-Zeile“ abschließen; Mindestfläche/Maß vor Warenkorb und Kasse erzwingen. | hoch | M–L | mittel | **Ja** (Preislogik, Checkout) |
| S6 | Checkout Paketware | Bei hohen Beträgen zeigen Desktop vier Zahlarten, Handy „Kreditkarte +2“; keine Überweisung; Produktseite wirbt mit Klarna/PayPal (`#3117`). | Inhaber klärt Limits und Überweisung als Zahlart; Werbetext danach angleichen. | mittel | S | niedrig | **Ja** (Zahlung) |
| S7 | Startseite Handy | Einstieg Startseite: Warenkorbquote am Handy deutlich niedriger als am Desktop. Die Desktop-Zahl ist durch eigene Testsitzungen verzerrt (`kaufverhalten` Befund 10). | Eigene Sitzungen und Testbestellungen einheitlich kennzeichnen (`#3009`), dann Quote neu lesen, bevor die Startseite umgebaut wird. | mittel | S | niedrig | Nein |
| S8 | Inhaltsseiten/Verlegung | Verlege-Seiten haben viele Besuche und kaum Warenkörbe; „Verlegung anfragen“ und „Anrufen“ stehen im ersten Handy-Bildschirm (Sichtprüfung 11.12.). Anfragen sind nicht messbar. | Ereignis beim Formular-Absenden und beim Klick auf die Telefonnummer ergänzen (Messung, kein Umbau). | mittel | S | niedrig | Nein |
| S9 | Suche | „Läufer“ findet nur 4 Produkte; „teppichreinigung“ ohne Treffer; häufige Farbsuche „grauer teppichboden“ (`kaufverhalten` Befund 9). Treffer der Shop-Suche nicht geprüft. | Zehn häufigste Begriffe am Handy prüfen; Weiterleitungen/Synonyme in der Shopify-Suche anlegen. | mittel | S | niedrig | Nein |
| S10 | Fertige Teppiche | 374 aktive Produkte, kaum nachgefragt; gesucht wird nach Größe und Form („rund“, „160x230“) (`kaufverhalten` Befund 8). | Größen- und Formfilter in der Kategorie prüfen; ob die Warengruppe im Menü bleibt, ist eine Sortimentsentscheidung des Inhabers. | mittel | M | niedrig | Nein |
| S11 | Cookie-Banner | Schaltflächen 36 px hoch, Link „Datenschutzerklärung“ 15 px (Playwright heute, 390 px). | Prüfen, ob Höhe über Shopify-Einstellung oder Theme-CSS steuerbar ist; sonst so lassen. | niedrig | S | niedrig | Nein |

### (2) Theme-Quelltext

| # | Bereich | Befund (Beleg) | Verbesserung | Wirkung | Aufwand | Risiko | Kritisch? |
|---|---|---|---|---|---|---|---|
| T1 | App-Last | Judge.me-Block 52,6 KB im `<head>` jeder Seite (`theme-audit-2026-12-07.md` N1; heute nicht neu geprüft). Offen laut Abschnitt 9 („Nr. 1 … offen“). | App-Embed nur dort laden, wo Bewertungen stehen, oder App-Einstellung „bei Sichtbarkeit laden“; danach `lighthouse:messen`. | hoch | S–M | niedrig | Nein |
| T2 | HTML-Gewicht | Kategorie 1,35 MB roh und 340 Bilder im DOM am Handy (285 am Desktop); Startseite Handy 151 Bilder gegen 96 am Desktop (Playwright heute). Der Mehranteil am Handy ist nicht erklärt (Vermutung: Handy-Schublade/Menübilder). | Ursache der zusätzlichen Handy-Bilder klären (DOM-Zählung je Container), Seitengröße der Kategorie und Anzahl Karten je Seite prüfen. | mittel | M | mittel (Menü nur mit `scripts/menue-umbau.mjs`) | Nein |
| T3 | Bilddateien im Theme | Größte Dateien in `assets/`: drei Kategoriebilder `.jpg` mit 250–296 KB (`tp-vinyl-*-kategorie-2026.jpg`), `tp-eu-gewaehrleistung-de-1400.webp` 261 KB, `tp-verlegegebiet-desktop-2x.webp` 179 KB (`ls -S assets`). | Jpg in WebP wandeln und Größe je Anzeigebreite prüfen; vorher klären, ob die Dateien auf Handy-Seiten geladen werden. | mittel | S | niedrig | Nein |
| T4 | Skript-/CSS-Gewicht | `assets/tp-einfass-konfigurator.js` 115 KB, `base.css` 107 KB, `tp-rollware-rechner.js` 98 KB (laut 07.12.). 627 Dateien in `sections/`, `blocks/`, `snippets/`, 231 in `assets/`. | Prüfen, ob der Einfass-Konfigurator nur auf Seiten mit Einfassung lädt (Quelltextprüfung der Einbindung). | mittel | S–M | mittel | Nein |
| T5 | Tippziele | Paket-Plus/Minus 36 px (Paketrechner), „mehr“ 36 × 32 px (07.12. N7; Abschnitt 9 lässt nur diese offen). | Nur Trefferfläche vergrößern, keine Logik. | mittel | S | niedrig | Nein (Paketrechner ist fertige Funktion, nur Fläche) |
| T6 | Suche/Index | Suchseite ohne `noindex`, nur `Disallow: /search` (N4, 07.12.). | In Search Console beobachten, nur bei „Indexiert, obwohl blockiert“ handeln. | niedrig | S | niedrig | Nein |
| T7 | Strukturierte Daten | Versand/Rückgabe je Variante im Produkt-JSON-LD, Wirkung −259 Byte gzip (07.12.); Hersteller-Teppiche ohne `shippingDetails` (N3). | So lassen (JSON-LD); Lieferzeit der Hersteller-Teppiche als Werktage-Spanne ist Inhaberdaten. | niedrig | S | mittel | Nein |
| T8 | Kopf | `sections/header.liquid` 1.874 Zeilen; Mega-Menü 143 KB roh, gzip 15 KB (07.12.: Handy lädt die Bilder nicht). | Nicht angehen, solange Messung keinen Gewinn zeigt (07.12. abgewogen). | niedrig | M | mittel | Nein |

### (3) Control Center (`docs/ai-dashboard/`)

Nur Quelltext und Dokumentation gelesen, nicht bedient. Alle Zeilen sind Vermutungen über Nutzwert, belegt ist die Größe.

| # | Bereich | Befund (Beleg) | Verbesserung | Wirkung | Aufwand | Risiko | Kritisch? |
|---|---|---|---|---|---|---|---|
| C1 | Heute | `ansichten/heute.mjs` 592 Zeilen plus 14 Teilansichten unter `ansichten/heute/` (zusammen 1.396 Zeilen, darunter `muster-nachfassen.mjs` 323). Viele Blöcke auf einer Seite (Vermutung: Reihenfolge nach Dringlichkeit sichtbar prüfen). | Einen Rundgang 390 und 1440 px nach Skill `control-center` machen: Was steht im ersten Bildschirm, was ist doppelt zu Einkauf/Arbeit? | mittel | S | niedrig | Nein |
| C2 | Einkauf | 17 Unteransichten (`ansichten/einkauf/`); größte `lieferanten.mjs` 1.034 Zeilen. | Prüfen, ob die Reiter je Rolle gefiltert sind (Mitarbeiter sehen nur, was sie brauchen); Befund erst nach Bedienung belegen. | mittel | M | niedrig | Nein |
| C3 | Packen/Muster | `ansichten/kunden/muster-packen.mjs` 1.808 Zeilen, `lib/muster-packen.mjs` 824 Zeilen, `lib/todos.mjs` 1.404 Zeilen (größte Dateien, `git ls-files … wc -l`). Hohe Änderungskosten bei jedem Muster-Wunsch. | In kleinere Module teilen, wenn die nächste Änderung dort ansteht (nicht auf Vorrat). 200 Testdateien in `tests/` sichern den Umbau. | niedrig | L | mittel | Nein |
| C4 | Freigaben | `ansichten/freigaben.mjs` 186 Zeilen; Sammelüberweisung nur auf Wort des Inhabers (`AGENTS.md`). | Nur Darstellung (Gegenstand, Summe, Empfänger sichtbar vor dem Haken) prüfen; Freigabelogik nie ändern ohne Inhaber. | mittel | S | mittel | **Ja** (Zahlungsfreigabe) |
| C5 | Messung | Dashboard liest `human`-Sitzungen, aber eigene Test-Sitzungen verzerren die Quoten (`kaufverhalten` Befund 10, `#3009`). | Test-Sitzungen und Testbestellungen einheitlich taggen; Auswertung `#2071` (Musterlager-Hinweis) mit festen Kennzahlen speisen. | mittel | S | niedrig | Nein |

## Top 8 nach Wirkung zu Aufwand

1. **S2 Kategorie Handy erst messen** (Quote ab 06.12. gegen davor), S-Aufwand, hohe Wirkung; verhindert Umbau auf falscher Zahl (`#2999`).
2. **T1 Judge.me nur dort laden, wo Bewertungen stehen** (52,6 KB im Kopf jeder Seite), S–M, hohe Wirkung, Einstellung statt Code.
3. **S1 Produktseite Handy: erstes Bild und Bildmenge** (LCP 5,2–5,4 s, Score 68–72), M, hohe Wirkung; Ursache vorher per Netzwerkprotokoll klären.
4. **S4 Warenkorb-Quote Handy per Messung eingrenzen** (Muster getrennt auswerten), M, hohe Wirkung (`#2996`).
5. **S7/C5 Testsitzungen kennzeichnen und GA4 wählen** (`#3009`), S, mittlere Wirkung auf jede spätere Entscheidung.
6. **T3 Kategoriebilder von jpg auf WebP** (3 Dateien mit 250–296 KB), S, mittlere Wirkung auf Handy-Ladezeit.
7. **S8 Anfragen auf Verlege-Seiten messbar machen** (bisher ohne Messung), S, mittlere Wirkung.
8. **S5 Festpreis-Zeile beim Kettelteppich abschließen** (betrifft Teppich nach Maß), M–L, hohe Wirkung, aber kritisch (Preise/Checkout, nur mit Freigabe und Review).

Nicht in der Top 8, aber mit Inhaberentscheid: **S6** (Zahlarten bei Paketware, `#3117`, kritisch) und **S10** (Sortiment fertige Teppiche).
