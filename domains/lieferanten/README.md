# Lieferantenabgleich Lieferant A (mit Hausmarke) vs. Lieferant B

> **Buchstaben:** In diesem Dokument (Stand September 2026) gilt die damalige Belegung der Buchstaben B und D;
> die gültige Belegung steht nur im privaten Schlüssel.

> Namen sind pseudonymisiert (Lieferant A/B, Hausmarke von A), weil das Repository oeffentlich ist.
> Ergebnisdateien, Rohdaten und Skripte liegen seit 2026-09-11 nur lokal, siehe `AUSGELAGERT.md`.
> Feldnamen in den lokalen Dateien tragen noch die echten Namen; der Schluessel steht dort in `INHALT.md`.

Stand 2026-09-09: Phase 1 (Datenquellen), Phase 2 (Testlauf, 10 Qualitaeten) und Phase 4 (Vollabgleich Teppichboden, Abschnitt 6).
Keine Shopify-Aenderung. Alles hier ist Analyse und Datenbasis.

Ordner `teppichboden-abgleich/` (lokal) — Vollabgleich `abgleich-teppichboden.json` (+ zwei CSV), Testlauf `abgleich-testlauf.json`, Rohdaten unter `rohdaten/`,
Skripte unter `scripts/` (Python 3, nur Standardbibliothek plus `pypdf` fuer die PDF-Auswertung).

**Kleinmengen und Dropshipping:** `kleinmengen-dropshipping-2026-09-10.md` beantwortet aus denselben Rohdaten,
ob Paketware unterhalb eines Gebindes bestellbar ist. Kurz: nein — bei beiden Haendlern ist das Paket die
Handelseinheit, Mindestabnahmen gehen nach oben („mind. 5 VE"), und wer ein Paket oeffnet, macht kein
Dropshipping mehr. Rollenware dagegen ist bei beiden nach laufendem Meter bestellbar.

## 1. Datenquellen (Phase 1)

| Quelle | Zugang | Was sie liefert | Grenzen |
|---|---|---|---|
| **Lieferant A Quicksearch** `GET /de-DE/quicksearch?query=…&page=n` | offen, JSON | je Farbartikel: Name, `material_number` (Artikelnummer, z. B. `TEPRIVAO4_098`), Farbe, Produkt-URL, Bild | 4 Treffer je Seite, `per_page` wird ignoriert; Suche findet Qualitaeten nur, wenn der Suchbegriff wie der Artikelname lautet (nur Qualitaet und Nummer, ohne „Teppichboden" davor) |
| **Lieferant A Produktseite** `GET /de-DE/product/<id>` | offen, SSR-HTML per `curl` | komplette Attributtabelle (Polmaterial, Poleinsatz, Gesamtgewicht, Staerke, Polhoehe, Ruecken, NK, Brandklasse, EAN, Art.-Nr., Kollektion, Marke), `<select>` mit allen Farbvarianten derselben Breite (ID + „Farbe NN"), Dokument-Links | Bestand und Preis nur nach Login („Bitte fragen Sie uns nach der Lieferzeit"); `/api/availability` verlangt CSRF + Session |
| **Lieferant A PDFs** (TTD = Technisches Datenblatt, DOP/TDOP = Leistungserklaerung, ZGUT = GUT-Zertifikat) | offen | TTD: vollstaendige Technik inkl. Noppenzahl, „Abmessung 400 + 500 + Maßteppich", GUT/PRODIS-Nummer | **Leistungserklaerung nennt als Hersteller immer Lieferant A** (Hausmarke von A) — der echte Produzent steht nirgends |
| **Lieferant A Sitemap** | offen | ~490.000 URLs, aber nur `/product/<id>` ohne Namen | fuer Sortimentserfassung unbrauchbar; Kategorie-Sitemap hat 2 Eintraege |
| **Lieferant B Kategorie** `/de/Bodenbeläge/Textile-Bodenbeläge/c/20.1?q=:relevance:CMSME000670:<Kollektion>&page=5` | offen, SSR | Produktlinks je Farbartikel; Facette `CMSME000670` = Kollektion (sieben Textilkollektionen) | Seite `page=n` liefert kumuliert max. 100 Links; deshalb je Kollektion abfragen. robots.txt bittet um 10 s Abstand — Skripte warten 2,5–3 s |
| **Lieferant B Produktseite** `/de/…/<Qualitaet>/p/<Art-Nr>` | offen, SSR | Art-Nr, Farbtonliste der ganzen Qualitaet (Code + Name), Breiten, Produkteigenschaften, Spezifikationen (Poleinsatz, Gesamtstaerke, Florhoehe, Faserart, Konstruktion, Ruecken, NK, Brandklasse), Downloads | kein Preis, kein Bestand ohne Haendlerlogin; keine EAN |
| **Lieferant B Leistungserklaerungen** `LE_*.pdf` / `Leistungserklaerung_*.pdf` | offen | **nennen den echten Hersteller** | nicht jede Qualitaet hat eine LE verlinkt |
| **Shopify** (MCP) | vorhanden | 50 Teppichboden-Produkte, alle von Lieferant A; `grosshandel.sku` = Lieferant-A-Kollektion + Qualitaet, Varianten-SKU = Lieferant-A-Artikelnummer, `custom.farbcode` = Lieferant-A-Farbnummer | ein Lieferant-B-Produkt (AW Ganges, Entwurf) ohne Artikelnummern |
| **Bestehende Dateien** | – | `data/grosshandel-catalog.json` (7 Sockelleisten); Linoleum-Farbdaten (Lieferant-A-Produkt-IDs Linoleum) und Zubehoer-Rohdaten, beide seit 2026-09-11 lokal | keine Lieferant-B-Daten, keine Mapping-Datei — hier neu aufgebaut |

**Bestand / ausverkauft:** Beide Shops zeigen Lagerbestand und Preise nur eingeloggt. Die Datei fuehrt deshalb
je Farbe nur `listed` (im Shop gefuehrt) und `stock: unbekannt (Login)`. Fuer echte Bestandsdaten braucht es
entweder den Kundenlogin im Browser (dann per Chrome-Erweiterung auslesbar) oder einen Preis-/Bestandsexport
der Grosshaendler.

**GUT-PRODIS:** Lieferant-A-Datenblaetter tragen eine GUT/PRODIS-Nummer (z. B. `57D5F48E`). Die Abfrage
auf gut-prodis.eu laeuft ueber ein JavaScript-Bundle, eine URL mit Parameter gibt es nicht — offen, koennte
den Lizenznehmer (= Hersteller) fuer Lieferant-A-Qualitaeten liefern.

## 2. Matching-Methode (Phase 2)

Namen sind kein Kriterium. `scripts/match.py` vergleicht jede Lieferant-A-Qualitaet mit allen 97 Lieferant-B-Textilqualitaeten:

1. Belagsart muss passen (Nadelvlies vs. Tuft) — sonst raus.
2. Punkte fuer Poleinsatzgewicht (±5 %), Gesamtstaerke (±0,6 mm), Polhoehe (±0,6 mm), Ruecken-Typ
   (Textil vs. Vlies/Comfort), Nutzungsklasse, Brandklasse, Rollenbreite.
3. **Farbnummern**: beide Grosshaendler uebernehmen die Herstellerfarbnummern (Lieferant A `Farbe 98` = SKU-Suffix `_098`,
   Lieferant B `733-0021` → 21). Ab drei identischen Nummern zaehlt das stark; untypische Nummern (z. B. 178) wiegen mehr
   als 14/22/70.
4. **Herstellerbeleg** ausschliesslich aus der Lieferant-B-Leistungserklaerung. Lieferant A belegt keinen Hersteller.

Status: CONFIRMED nur, wenn Hersteller belegt **und** Technik **und** Farbnummern passen. PROBABLE, wenn Technik
und Farbnummern passen, der Herstellerbeleg aber nur auf einer Seite liegt. Bei Widerspruch in NK, Brandklasse
oder Polhoehe: kein Match, auch wenn einzelne Farbnummern gleich sind.

## 3. Ergebnis Testlauf (10 Lieferant-A-Qualitaeten, alle im Shop)

| Shop-Produkt | Status | Farben gemeinsam / nur Lieferant A / nur Lieferant B |
|---|---|---|
| Fortiva Nadelvlies 200cm | **MATCH_CONFIRMED** | 10 / 3 / 0 |
| Quadra Nadelvlies Fliese | **MATCH_CONFIRMED** | 8 / 2 / 0 |
| Vantana | **MATCH_PROBABLE** | 7 / 11 / 0 |
| Amara | NO_MATCH | – |
| Novaris | NO_MATCH | – |
| Altessa | NO_MATCH | – |
| Vallora | NO_MATCH | – |
| Reganza | NO_MATCH | – |
| Kontura | NO_MATCH | – |
| Callista | NO_MATCH | – |

Qualitaets-, Kollektions- und Herstellernamen stehen nur in der privaten Ablage.
Begruendungen und offene Fragen je Produkt stehen in `abgleich-testlauf.json` (`match_reasoning`, `open_questions`);
die Kandidatenliste mit Punkten in `rohdaten/match-kandidaten.txt`.

Auffaellig: In allen drei Treffern fuehrt **Lieferant A mehr Farben** als Lieferant B, Lieferant B hat keine zusaetzliche Farbe.
Die Lieferant-B-Textilkollektionen sind stark mit Fliesen (28 Qualitaeten) und Objektware belegt.

## 4. Servicefaehigkeit

- **Lieferant A**: Kettelservice als Serviceartikel „Teppicheinfassung Ketteln" (`TEPKETT_001` bis 4 × 4 m,
  `TEPKETT_002` bis 6 × 4 m). Abgepasste Maßteppiche (rund/eckig) gibt es als eigene Artikel nur in einer
  eigenen Kollektion. Ein Datenblatt nennt
  „400 + 500 + Maßteppich". Ob Ketteln fuer jede Rollenware-Qualitaet bestellbar ist, muss der Lieferant-A-Vertrieb
  bestaetigen — in der Datei steht das als Hinweis, nicht als Ja.
- **Lieferant B**: Die Seiten nennen keinen Zuschnitt- oder Kettelservice. In der Datei: `unbekannt`, niemals `true`.
  Einzige Ausnahme sind die zwei Outdoor-Qualitaeten (Farbnummernkreise 401 und 402): Laut
  Produktbeschreibung werden sie als Wunschmaß-Teppich bis max. 4 m Breite „inkl. Kettelung" gefertigt. Das ist ein
  Fertigprodukt mit eingerechneter Kante, **kein Service**, der sich auf andere Qualitaeten anwenden laesst — es
  gehoert als Produkteigenschaft ins Datenmodell, nicht nach `edging_available`. Beide Qualitaeten sind nicht im
  Shop. Fuer „wer kettelt Rollenware ab" bleibt Lieferant A der einzige Weg.
- Je Farbe gilt in der Datei: `custom_size_available` und `edging_available` = `lieferant_a_available`.
  `kettelleiste_available` und `dropshipping_available` bleiben `null`, bis die Konditionen vorliegen.

## 5. Shopify-Datenmodell (Phase 5, umgesetzt 2026-09-12)

Die Servicelogik haengt an der **gewaehlten Farbvariante**. Variant-Metafields sind dafuer die richtige Ebene:
Liquid liest sie ueber `variant.metafields`, der Variantenwechsel ist im Theme bereits verdrahtet
(`tp-rollware-rechner` rechnet je `?variant=` nach), und die Werte bleiben beim Export/Import an der Variante.
Tags sind ungeeignet (Produktebene, keine Typen). Ein Metaobject lohnt sich nur fuer die Lieferanten-Stammdaten,
nicht fuer die Faehigkeiten je Farbe.

**Variant-Metafields, Namespace `lieferant`** (Typen in Klammern):

| Key | Typ | Bedeutung |
|---|---|---|
| `lieferant_a_verfuegbar` | boolean | Farbe bei Lieferant A gelistet |
| `lieferant_a_artikelnummer` | single_line_text | z. B. `TEPM733L_021` |
| `lieferant_a_farbnummer` | single_line_text | `21` |
| `lieferant_b_verfuegbar` | boolean | Farbe bei Lieferant B gelistet |
| `lieferant_b_artikelnummer` | single_line_text | z. B. `2965-000093` |
| `lieferant_b_farbnummer` | single_line_text | `733-0021` |
| `bevorzugt` | single_line_text (a/b) | bevorzugter Lieferant |
| `alternativ` | single_line_text | Zweitlieferant oder leer |
| `wunschmass` | boolean | Zuschnitt/Wunschmass anzeigen |
| `kettelung` | boolean | Kettelservice anzeigen |
| ~~`kettelleiste`~~ | boolean | Kettelleisten anzeigen — **nicht angelegt**, Konditionen fehlen |
| ~~`dropshipping`~~ | boolean | Direktversand moeglich — **nicht angelegt**, Konditionen fehlen |

**Produkt-Metafields, Namespace `lieferant`**: `hersteller`, `lieferant_a_produktname`,
`lieferant_b_produktname`, `match_status`, `abgleich_datum`. Der bestehende `grosshandel.sku` bleibt als
Lieferant-A-Linienname erhalten.

**Metaobject `lieferant`** (lieferant_a, lieferant_b): Name, Shop-URL, Login-Hinweis, Servicekatalog, Lieferzeit — einmal
gepflegt, von Produkt-/Variantenfeldern referenziert (`metaobject_reference`). Das skaliert auf weitere Lieferanten
ohne neue Keys. **Noch nicht angelegt**, siehe Stand unten.

**Stand 2026-09-12** — 15 Definitionen angelegt, Werte auf **52 Produkte und 943 Varianten** geschrieben
und durch Rueckabfrage gegengeprueft (Zaehlerstaende der Definitionen: 943 `bevorzugt`, 936 `lieferant_a_artikelnummer`,
123 `lieferant_b_artikelnummer`, 52 `match_status`). Bewusst **nicht** angelegt:

- `kettelleiste` und `dropshipping` — die Konditionen liegen nicht vor, ein Feld mit geratenem Inhalt ist schlechter
  als kein Feld. Kommt mit den Antworten aus `kleinmengen-dropshipping-2026-09-10.md`.
- `hersteller_qualitaet` — deckungsgleich mit `hersteller`, solange je Qualitaet nur ein Hersteller belegt ist.
- Das Metaobject `lieferant` — lohnt erst, wenn Stammdaten (Lieferzeit, Konditionen) tatsaechlich gepflegt werden.
- `mindestabnahme_ve` — Datenlage offen, siehe Abschnitt 7.

**`access.storefront` gehoert zu jedem Feld dieses Namespace dazu (2026-09-24):** Genau **zwei** Felder
duerfen `PUBLIC_READ` tragen — `wunschmass` und `kettelung`, weil `blocks/tp-rollware-rechner.liquid` sie je
Variante in seinen Datenblock schreibt. **Alles andere im Namespace `lieferant` steht auf `NONE`.** Bis
2026-09-24 standen `hersteller`, `match_status`, `abgleich_datum`, `bevorzugt` und `alternativ` auf
`PUBLIC_READ` und waren damit ueber die Storefront API mit jedem Token lesbar, auch dem oeffentlichen aus dem
Theme-HTML.

Zwei Dinge, die man dabei wissen muss, beide belegt in `docs/analyse/metafeld-zugriff-2026-09-24.md`:

- **`NONE` nimmt Liquid nichts weg.** `access.storefront` regelt allein die Storefront API; Liquid und
  Benachrichtigungsvorlagen lesen Metafelder unabhaengig davon. Ein Feld darf also `NONE` sein, *obwohl* das
  Theme es rendert. Neue Felder deshalb grundsaetzlich auf `NONE` anlegen.
- **Beim Umstellen nur `storefront` senden.** `MetafieldAccessUpdateInput.admin` kennt als Eingabe nur
  `MERCHANT_READ`/`MERCHANT_READ_WRITE`, der Ist-Wert hier ist `PUBLIC_READ_WRITE`. Wer `admin` „sicherheitshalber"
  mitsendet, sperrt alle Apps aus und bricht Sync und `operations/*`. Weggelassene Unterfelder bleiben unveraendert.

**Warum die Schluessel `lieferant_a_*` / `lieferant_b_*` heissen und nicht die Lieferantennamen tragen:** Am
2026-09-12 waren sie zuerst mit den Klarnamen angelegt. Das verstoesst gegen Regel 8 in `CLAUDE.md` — das
Repository ist oeffentlich, und die Theme-Logik wuerde die Schluessel in Liquid nennen, also im ausgelieferten
Theme. Definitionen wurden neu angelegt, alle 7.131 Werte umgeschrieben, die alten Definitionen samt Werten
geloescht. Auch die **Feldwerte** sind neutral: `bevorzugt`/`alternativ` fuehren `a` bzw. `b`, `match_status`
nennt „Lieferant B" statt des Haendlernamens. Die Artikelnummern selbst bleiben unveraendert — sie sind
Kennungen, keine Namen.

**Theme-Logik (umgesetzt 2026-09-12)**: `blocks/tp-rollware-rechner.liquid` fuehrt `wunschmass` und `kettelung`
je Variante im vorhandenen JSON-Datenblock mit und blendet Breitenwahl, Laengenfeld, Skizze, Rechenbox und Button
aus, sobald `wunschmass` ausdruecklich `false` ist. An ihrer Stelle steht ein Hinweis, der die Kettelung mitnennt,
wenn auch sie fehlt. Der Farbwechsel laeuft ohne Neuladen, weil die Werte schon im Datenblock stehen.

Zwei Entwurfsentscheidungen, die nicht offensichtlich sind:

- **Fehlendes Metafeld heisst „sichtbar".** Nur ein ausdrueckliches `false` sperrt. Ein Produkt, das noch nicht
  erfasst ist, verhaelt sich damit genau wie vorher — ein unbekannter Zustand darf nichts wegnehmen.
- **Ausgeblendet wird ueber eine Klasse am Wurzelelement**, nicht ueber `hidden` an den einzelnen Teilen. Sonst
  muesste die Funktion beim Zurueckschalten entscheiden, welches Teil wieder sichtbar sein darf, und zeigt dabei
  den Warenkorb-Button, bevor eine Laenge eingegeben ist. So bleibt die normale Sichtbarkeit allein Sache von
  `calculate()`.

**Wirkung heute: keine.** Alle 926 Varianten auf dem Rollenware-Template haben `wunschmass: true`; die beiden
Produkte mit `false` (Nadelvlies-Fliese, AW Ganges) nutzen ein anderes Template und haben gar keinen Rechner.
Die Logik ist die Absicherung fuer den Fall, dass eine Farbe nur noch ueber Lieferant B laeuft.

**Kettelung wird gelesen, aber nur im Hinweistext genutzt**, weil es im Theme noch keine Kettel-Option gibt, die
man ausblenden koennte. Sobald der Kettelservice gebaut ist, liegt der Wert im selben Datenblock bereit.

## 6. Vollabgleich Teppichboden (Phase 4, 2026-09-09)

Ergebnis in `teppichboden-abgleich/abgleich-teppichboden.json` (Schema 2), dazu zwei CSV fuer die Tabellenkalkulation:
`abgleich-teppichboden-qualitaeten.csv` (eine Zeile je Qualitaet, inkl. „nur Lieferant B") und
`abgleich-teppichboden-farben.csv` (eine Zeile je Farbe mit Artikelnummern beider Seiten und Servicefaehigkeit).

**Erfassung Lieferant A:** 20 Quicksearch-Abfragen (Kollektionen, Belagsarten, Breiten) plus automatische Nachsuche
fuer jede auf Produktseiten gefundene Kollektion — die Suche deckelt bei 1.000 Treffern, deshalb je Kollektion.
Ergebnis: 2.795 Farbartikel, 276 Produktseiten (Qualitaet + Breite), **191 Qualitaeten** in 14 Kollektionen
(davon eine Kollektion Maßteppiche mit 28; 15 Qualitaeten ohne Kollektionsangabe).
**Lieferant B:** 97 Textilqualitaeten mit 873 Farben, Herstellerbeleg fuer 63 davon.

| Status | Lieferant-A-Qualitaeten | Bedeutung |
|---|---|---|
| MATCH_CONFIRMED | 2 | zwei Nadelvlies-Qualitaeten, Name + Nummer + Technik + alle Farbnummern |
| MATCH_PROBABLE | 10 | Technik und ≥ 70 % der Farbnummern gleich, Hersteller nur ueber Lieferant-B-LE belegt |
| MATCH_POSSIBLE | 7 | Technik ohne Widerspruch, Farbnummern nur teilweise oder Hersteller unbelegt |
| REVIEW_REQUIRED | 4 | ein technisches Merkmal widerspricht (Poleinsatz, Staerke, Ruecken) trotz gleicher Farbnummern |
| NO_MATCH | 168 | kein Gegenstueck bei Lieferant B |
| nur Lieferant B | 78 Qualitaeten | vor allem Teppichfliesen und Objektware |

Die Treffer im Detail (Qualitaeten beider Seiten, Hersteller, Status) stehen nur in der privaten
`abgleich-teppichboden.json`.

**Befund Lieferant-A-intern:** Lieferant A fuehrt dieselbe Ware unter mehreren Kollektionsnamen
(vier belegte Paare; identische Farbnummern und Technik). Die Datei markiert das als
`lieferant_a_alias_of`. Fuer den Shop heisst das: ein Teppich-Paradies-Produkt, mehrere Lieferant-A-Bezugsquellen.

**Nicht belegt bleibt der Hersteller** bei 34 Lieferant-B-Qualitaeten (23 ohne Leistungserklaerung, 12 aus einer Kollektion,
deren gescannte LE Lieferant B selbst als Hersteller nennt, 1 unlesbarer Scan) und bei allen Lieferant-A-Qualitaeten
(Lieferant-A-LE nennt Lieferant A). Bestand/Preis beider Seiten weiterhin nur mit Login.

## 7. Naechste Schritte

1. Die 4 REVIEW- und 7 POSSIBLE-Faelle mit den Datenblaettern (TTD bzw. TD) von Hand pruefen; Datenblatt-Links
   stehen je Produkt in der JSON.
2. Bestand: Kundenlogins beider Shops im Browser, dann Verfuegbarkeit je Farbartikel auslesen
   (Lieferant A `/api/availability`, Lieferant B Produktseite eingeloggt).
3. Lieferant-A-Vertrieb: Kettelservice je Rollenware-Qualitaet bestaetigen; Hersteller fuer die PROBABLE-Faelle erfragen.
   Dazu jetzt zwei Fragen aus `kleinmengen-dropshipping-2026-09-10.md`: Mindestabnahme je Artikel (Lieferant A pflegt sie
   nur als Freitext im Feld `Qualitaet`, 1 von 276 Seiten) und die Dropshipping-Konditionen beider Haendler.
4. `lieferant.mindestabnahme_ve` nachziehen, sobald die Zahlen vorliegen: Ohne dieses Feld kann der Shop ein
   Paket verkaufen, das der Lieferant nicht einzeln liefert. Ebenso `kettelleiste` und `dropshipping`.

Die Struktur ist kategorieneutral (`category`, `technical_data` als Schluessel-Wert-Paare je Quelle) und laesst
sich auf PVC, Vinyl, Klickvinyl, Laminat, Parkett, Sockelleisten und Zubehoer uebertragen; nur die Vergleichs-
merkmale in `match_full.py` sind je Kategorie anzupassen.
