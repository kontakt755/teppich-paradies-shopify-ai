---
name: produktimport
description: Neue Produkte aus einer Lieferantenquelle in Shopify anlegen (Teppichboden, Vinyl, Linoleum, Fliesen, Zubehoer) - Namensregeln klaeren, Rohdaten per curl erheben, productSet, Medien, Veroeffentlichung, Gegenprobe. Verwenden bei "Produkte importieren", "neue Linie anlegen", Lieferantenlinks vom Inhaber und bevor das erste productSet laeuft.
---

# Produktimport

Verbindlich ist `domains/shopify/produktimport-arbeitsweise.md` - **vor dem ersten
Produkt ganz lesen**. Dieser Skill ist die Reihenfolge und die Checkliste dazu, keine
zweite Regelquelle. Vorfaelle: `docs/lessons/produktimport.md`. Schreibzugriff und
Produktdatenregeln: `shopify-daten.md` in diesem Ordner.

Lieferantennamen gehoeren nicht ins Repository, in Commit-/PR-Texte oder in
`npm run task`-Notizen: nur Pseudonyme (**Lieferant A, B, C …**), Linien **A-1** bis **A-3**,
URLs als `lieferant-a.example`. Rohdaten nur unter `~/teppich-paradies-analyse/lieferantendaten/`.

## Ablauf

1. **Referenzprodukt abfragen.** Das naechstliegende fertige Produkt derselben Art
   (Titel, Vendor, Variantentitel, Optionen, Metafelder, Kategorie, Tags,
   Veroeffentlichungen) per Shopify-MCP lesen. Es ist die Spezifikation.
2. **Namensregeln festhalten, bevor etwas geschrieben wird:** Eigenname statt
   Lieferantenlinie (Titel und Vendor), Lieferantenlinie nur in `grosshandel.sku`,
   deutsche Farbnamen `Grundton + Stufe` ohne Nummer, Farbnummer nur in SKU und
   `custom.farbcode`. Offene Fragen an den Inhaber **vorher** stellen.
3. **Rohdaten mit `curl` erheben, nicht mit dem Browser.** Lieferant A liefert
   SSR-HTML; Crawl-Delay 120 s beachten (`npm run lieferantenseiten:holen`,
   Artikelsuche siehe Skill `lieferant-a-recherche`). Alles sofort in eine Datei unter
   `~/teppich-paradies-analyse/lieferantendaten/` schreiben. Der Browser ist nur fuer
   Seiten, die ohne JavaScript leer bleiben - dann einmal pruefen und begruenden.
4. **Farbcodes abschreiben, nie fortzaehlen.** Luecken in der Lieferantenliste sind
   echt. Farbnamen per Bildmessung (Abschnitt 7 der Arbeitsweise), nicht aus den
   Lieferantenattributen.
   **Pruefen, bevor geschrieben wird:** die neuen Codes je Produkt aus der Rohdatendatei als
   `[{ "titel": "…", "status": "DRAFT", "codes": ["Farbe 4153", …] }]` an
   `node scripts/farbcode-guard.mjs --stdin < <datei>` geben. `npm run farbcode:guard`
   ohne Eingabe liest nur `data/farbcode-guard-input.json` (Altbestand) und prueft den
   neuen Import nicht. Der Guard meldet nur einen Verdacht - Beleg ist der Abgleich
   **jedes einzelnen Codes** mit der Lieferantenliste; Ergebnis in der Rohdatendatei
   festhalten (Quelle, Datum, fehlende Codes). Gleiche Anzahl ist kein Abgleich.
5. **Paketinhalt je Artikel pruefen** - m² wird zwischen Formaten kopiert.
   Fliesen/Planken: `mindestmenge` = Paketinhalt. Paketprodukte tragen `custom.qm_pro_paket`.
   **Teppichboden-Rollenware mit Flor traegt `custom.florklasse`** (Kurzflor/Mittelflor/Hochflor),
   sonst fehlt sie in den Hoehenkategorien: aus der Polhoehe im Datenblatt gerechnet
   (`custom.florhoehe_mm`: bis 5,0 mm Kurzflor, unter 10 mm Mittelflor, ab 10 mm Hochflor),
   ohne mm aus der Herstellerangabe „flacher/mittlerer/hoher Flor“. Polhoehe ist nicht
   Gesamthoehe; ohne Flor (Nadelvlies, Flachgewebe) oder ohne Beleg bleiben beide Felder leer.
6. **Anlegen mit `productSet` - nur fuer neue Produkte**, Varianten im selben Aufruf.
   Mehrere Produkte: aliasierte `productSet` in einem Request. Syntax nie raten,
   `graphql_schema` fragen. Bestehende Produkte nur mit den schmalen Mutationen
   (Tabelle in Abschnitt 5).
   **Lieferzeit:** Meter- und Paketware mit Direktversand vom Hersteller (Vorlagen
   `rolle`, `planken`, `fliese`, `fixpreis`, `zubehoer`; alle Varianten
   `einkauf.route = SUPPLIER_DIRECT`) bekommt am Produkt `service.lieferzeit` =
   `5–7 Werktage` (`single_line_text_field`, Inhaber 13.10.). Ohne das Feld zeigt die
   Vorlage die Grosshandelszeit 2–5 Werktage samt Datum - das Theme liest keine
   Einkaufsfelder. Nie bei Massanfertigung (`einfassung`, `wunschmass-fertig`):
   die tragen ihre eigene Lieferzeit (z. B. "ca. 2–3 Wochen", "ca. 14 Tage").
7. **Medien:** `productCreateMedia` mit der Lieferanten-URL, 15-20 je Aufruf; danach
   Variantenbild per `productVariantsBulkUpdate` mit `mediaId`. Bildgroesse vorher
   pruefen (hoechstens 2400 px, JPG ≈ 82): Regel "Bildgröße" in Abschnitt 1 der Arbeitsweise.
8. **Veroeffentlichen:** `status: ACTIVE` reicht nicht - `publishablePublish` auf die
   Verkaufskanaele des Referenzprodukts (IDs aus Schritt 1 lesen, nicht aus dem Gedaechtnis).
9. **Gegenprobe nach jedem Schreibvorgang:** Variantenzahl, SKU, Optionswerte,
   `variant.image`, Metafelder, Veroeffentlichung. `userErrors: []` ist kein Beleg.
10. **Muster - zuerst klaeren, ob die Ware Musterservice hat** (Arbeitsweise, Abschnitt 9):
    Teppichfliesen, Teppichplanken und Sauberlauf-Fliesen bekommen den Tag `ohne-muster` und
    **kein** Musterprodukt. Liefert der Lieferant bei Teppichboden einzelne Farben nicht als
    Muster, wird nur diese Farbe gesperrt, die Linie behaelt ihre Muster (Benutzer 2026-12-03);
    Einzelprodukte ohne Farbvarianten bekommen `ohne-muster`. Uebrige Kollektionen: Arbeitsweise,
    Abschnitt 9.
    Sonst nach `domains/shopify/benachrichtigungen/musterartikel.md` (verbindlich):
    eigenes Produkt `muster-<Handle des Quellprodukts>`, Titel `Muster <Name ohne Breite>`,
    dieselbe Option wie die Quelle, eine Variante je Farbe, SKU `M-<SKU der Quellvariante>`,
    0,00 EUR, Status UNLISTED und im Onlineshop veroeffentlicht. Fehlt das Produkt oder eine
    Farbe, faellt der Konfigurator still auf das Sammelprodukt `kostenloses-muster` zurueck.
    Schickt der Hersteller die Muster direkt an den Kunden und ist er nicht an der Marke zu
    erkennen (Hausmarke), bekommt jedes Warenprodukt den Tag `muster-direktversand` - sonst
    nennen Warenkorb und Musterseite den falschen Lieferweg. Lieferant H bekommt den Tag nicht:
    seine Muster kommen zu uns in den Laden (Hersteller 28.12.2026, Benutzer 30.12.2026).
    **Jede neue Mustervariante gehoert ins Versandprofil "Kostenlose Muster"**, sonst zahlt
    der Kunde Versand. Das Zuordnen ist eine Versandaenderung: nur mit ausdruecklicher
    Freigabe des Inhabers. Gegenprobe ueber `deliveryProfile.profileItems`, nicht
    `productVariantsCount` (deckelt bei 500).
11. **Abschluss:** `npm run -s import:pruefen -- --handles <neue Handles>` (oder `--tage 1`)
    prueft Veroeffentlichung, Bilder, Variantenbilder, Kategorie, SKU, Muster und die
    Metafelder, die die uebrigen Produkte derselben Produktart tragen. Lieferanten, die Muster
    nach ihrer Bezeichnung bestellen (`muster.nachBezeichnung`, auch Teppich nach Mass), brauchen
    `einkauf.farbname` je Variante, sonst bestellt die Musterautomatik nicht. Gemeldet werden
    auch Teppichfliesen ohne `ohne-muster` und Ware ohne Musterservice, deren Musterprodukt
    noch auf ACTIVE oder UNLISTED steht - ohne `--handles` auch im Bestand. Fehler beheben,
    Hinweise belegt nachtragen oder als offenen Fall notieren. Ohne `.env.local` im
    Worktree: `TP_ENV_LOCAL=<Betriebskopie>/.env.local`. Gemeldet wird auch jede
    versandpflichtige Mustervariante ausserhalb von "Kostenlose Muster" und "Herstellermuster
    kostenlos" (`muster-versandprofil`). Dafuer braucht der Zugang `read_shipping`; meldet der
    Lauf "nicht geprueft", den Export nur lesend ueber die Shopify CLI holen (Befehle im Kopf
    von `operations/scripts/import-pruefen.mjs`) und per `--jsonl` uebergeben.
    Danach `npm run -s auslauf:sortieren`: Neue Produkte landen in manuell sortierten
    Kategorien hinten, also hinter den Auslaufartikeln. Meldet es "TUN", mit
    `-- --schreiben` nachziehen.

Mehr als etwa 50 Werte auf bestehenden Produkten (Metafelder, Tags, Einkaufsfelder):
Skill `shopify-massendaten` (Plan, Rollback, Batchdateien).

## Nicht tun

- Keine Produkteigenschaften erfinden oder aus Bildern ableiten (ausser dem Farbnamen
  nach Abschnitt 7). Im Zweifel als offenen Fall dokumentieren.
- Keine Preise, SKUs bestehender Varianten oder Produkte loeschen/aendern ohne
  ausdrueckliche Freigabe (AGENTS.md, „NIEMALS ohne ausdrückliche Freigabe“).
- Nicht ueber den Shopify-Admin im Browser anlegen - der Shopify-MCP ist authentifiziert.
