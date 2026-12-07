# Barrierefreiheit (WCAG 2.2 AA) – Audit 07.12.2026

Nur lesend. Nichts am Theme, in Shopify oder an Produktdaten geändert; der
Testwarenkorb (zwei kostenlose Muster) wurde am Ende geleert (`/cart.js`
meldet `item_count: 0`).

- **Stand:** `main` 31d46225
- **Umfang Quelltext:** alle eigenen Dateien mit `tp-`-Präfix – 71 Blöcke,
  74 Sections, 208 Snippets, 49 geladene `assets/tp-*.js` und 56
  `assets/tp-*.css`. Kaufweg-Dateien zeilenweise, der Rest per Mustersuche
  (Bilder, ARIA, Fokus, Formulare, Farben, Zielgrößen, Live-Regionen,
  Bewegung). Vier Teilprüfungen; die Befunde unten mit Schwere M wurden im
  Code nachgelesen.
- **Live:** Shop ohne Vorschau-Parameter, vorher `Shopify.theme.role === "main"`
  geprüft. Startseite, Kategorie Teppichboden, Produkt Rollenware (Rechner),
  Produkt Teppich nach Maß (Einfass-Konfigurator), Muster-Bestellung
  (`/pages/muster?produkt=…`), Warenkorb mit zwei Mustern. Eingebauter Browser
  bei 1024 px und 375 px: DOM-Prüfung (Namen, Beschriftungen, IDs,
  ARIA-Verweise, Überschriften, Zielgrößen) und Tastatur mit echten Tasten
  (Tab, Enter, Leertaste, Esc). Dazu ein Playwright-Lauf mit axe-core 4.13
  (Regeln WCAG 2.0–2.2 A/AA), Desktop 1440 px und Handy 390 px, Umbruch
  bei 320 px und „Bewegung reduzieren“ (Abschnitt 3).
- **curl:** Der Shop beantwortet curl seit heute mit einer Bot-Prüfung
  (HTTP 403, „Verifying your connection“). Rohes HTML wurde deshalb nicht
  ausgewertet, alles Live-Gemessene stammt aus echten Browsern.
- Schwere: **H** = blockiert Kauf, Maßeingabe oder Muster für Tastatur oder
  Screenreader; **M** = erschwert deutlich oder betrifft viele Seiten;
  **N** = selten oder kosmetisch. Aufwand: **S** unter 1 h, **M** halber Tag.

## 1. Ergebnis in Kürze

- **Kein Befund der Schwere H.** Der Kaufweg ist per Tastatur vollständig
  bedienbar: Rollenware-Rechner, Farbauswahl-Fenster, Einfass-Konfigurator,
  Muster-Auswahl und Warenkorb live durchgespielt. axe meldet auf sechs
  Seiten, Desktop und Handy, 0 Verstöße; bei 320 px scrollt keine Seite
  waagerecht.
- Live neu gefunden: Das Cookie-Banner von Shopify verdeckt am Handy beim
  Erstbesuch per Tab erreichte Ziele am unteren Rand ganz (B14).
- Alle acht Befunde des Audits vom 11.11. sind behoben und ohne Rückfall
  (PR #2139, #2180, #2186).
- Offen sind vor allem drei wiederkehrende Muster: **Fokus fällt nach einer
  Aktion auf `body`** (8 Stellen), **Fehler ohne Bezug zum Feld** (9 Stellen)
  und **Eingaberahmen unter 3:1** (7 Stellen). Für alle drei gibt es im Theme
  schon eine fertige Vorlage, die übernommen werden kann.
- Ein Quick-Win mit Wirkung auf allen Maß- und Rollenware-Seiten: Die
  Schritt-Überschriften des Konfigurators sind keine Überschriften
  (eine Datei).

## 2. Live gemessen (eingebauter Browser)

| Seite | Prüfung (Namen, Labels, IDs, ARIA-Verweise, Überschriften, `alt`) | Tastatur |
|---|---|---|
| Startseite | 1 × `<h1>`, keine Sprünge, 0 Bilder ohne `alt`, 0 Bedienelemente ohne Namen, 0 Felder ohne Label, 0 doppelte IDs, 0 kaputte Verweise; Eingaberahmen 4,05:1 | 70 Tab-Schritte, jeder mit sichtbarem Fokusrahmen; verborgene Karussell-Folien nicht im Tab-Ablauf (`tabindex="-1"`, `assets/slideshow.js:942`) |
| Kategorie Teppichboden | wie Startseite, 0 Befunde; Filter-Checkboxen 16 px, aber mit Label als Ziel | – |
| Produkt Rollenware | 0 Befunde; Live-Regionen an Rechner, Raummaß, Fehler | 45 Tab-Schritte mit Fokusrahmen, Sprunglink „Zu Produktinformationen springen“; Farbfenster: Enter öffnet, Fokus auf aktueller Farbe, Esc schließt, Fokus zurück auf den Auslöser |
| Produkt Teppich nach Maß | 0 Befunde | 40 Tab-Schritte; Breite „5“: `aria-invalid="true"`, zwei Beschreibungen („Möglich: …“, „Breite mindestens 50 cm.“), Kaufknopf verborgen |
| Muster-Bestellung | 0 Befunde; `fieldset`/`legend`, Zähler `aria-live` | Leertaste wählt, nach 2 Farben sind die übrigen 18 gesperrt, Zähler „2 von 2 Mustern ausgewählt …“ |
| Warenkorb | 1 doppelte ID (`cart-bubble-text`, Horizon-Kern, Abschnitt 5); „Entferne Muster …“-Knöpfe 44 × 44 px mit Produktnamen | – |

## 3. Playwright-Lauf (axe, Umbruch, Bewegung, verdeckter Fokus)

Frischer Browser-Kontext je Gerät (Erstbesuch, Cookie-Banner offen), Chromium headless, Live-Theme.

| Prüfung | Ergebnis |
|---|---|
| axe-core 4.13, Regeln WCAG 2.0–2.2 A/AA; Startseite, Kategorie, Rollenware, Teppich nach Maß, Muster mit Produkt, Warenkorb mit zwei Mustern; Desktop 1440 px und Handy 390 px | **0 Verstöße auf allen 12 Ansichten.** axe erkennt nur einen Teil der Probleme (Namen, Textkontrast, ARIA-Regeln). Fokusführung, Fehlerbezug und Ansagen prüft es nicht – dafür Abschnitt 4. |
| Umbruch bei 320 px (1.4.10): Startseite, Kategorie, Rollenware, Teppich nach Maß, Muster | Keine Seite scrollt waagerecht (`scrollWidth` = 320). Breitere Elemente liegen nur in gewollt quer scrollenden Leisten (Kategorie-Kacheln, Unterkategorien, Formen im Konfigurator). |
| „Bewegung reduzieren“ (2.3.3): Startseite, Rollenware | Nach Laden und Scrollen keine laufenden langen oder endlosen Animationen, mit und ohne Einstellung. Geringe Aussagekraft: Kurze Einblendungen sind zum Messzeitpunkt schon vorbei. |
| Verdeckter Fokus (2.4.11): Warenkorb am Handy, 45 Tab-Schritte | **4 Ziele ganz verdeckt, alle vom Shopify-Cookie-Banner** („Ratgeber“, „Ihre gesetzlichen Gewährleistungsrechte“, „Datenschutzerklärung“, „Datenschutz“) → B14. Die klebende Kassenleiste (`.tp-cart-kasse`) verdeckte kein Ziel ganz; solange das Banner offen ist, liegt es über ihr, die Aussage zur Kassenleiste gilt deshalb nur eingeschränkt. |

## 4. Befunde, sortiert nach Aufwand und Nutzen

Reihenfolge: zuerst kleine Änderungen mit spürbarer Wirkung im Kaufweg oder
auf vielen Seiten, dann die drei Muster mit mehreren Stellen, dann der Rest.
Fundstellen beziehen sich auf `main` 31d46225.

### 4.1 Klein und wirksam

| Nr | Fundstelle | WCAG | Schwere | Aufwand | Problem | Vorschlag |
|---|---|---|---|---|---|---|
| B1 | `snippets/tp-step-heading.liquid:10-13` | 1.3.1 | M | S | Schritt-Überschriften des Konfigurators („Farbe“, „Breite“, „Länge“, „Kante“) sind `<div><span>`. Wer mit Screenreader per Überschrift springt, findet die Kaufschritte nicht. Betrifft alle Maß- und Rollenware-Produktseiten. | Als Überschrift ausgeben (`<h2>` oder `role="heading" aria-level="2"`, Ebene als Parameter); Optik bleibt. |
| B2 | `sections/tp-sticky-kontakt.liquid:51-52, 57` | 2.4.7, 2.4.11 | M | S | Die Kontaktleiste am Handy ist im Ruhezustand nur per `transform: translateY(110%)` aus dem Bild geschoben. Ihre drei Links bleiben im Tab-Ablauf, der Fokus verschwindet unsichtbar unter den Bildschirmrand. Sichtbar deckt die feste Leiste (56 px) fokussierte Elemente am Seitenende ab, es gibt nur `body { padding-bottom }`. Alle Seiten außer Warenkorb, Produkt, Suche, Muster, Kontakt, unter 768 px. | Im Ruhezustand `visibility: hidden` (oder `inert`), erst mit `.tp-sticky--show` sichtbar; `scroll-padding-bottom: 64px`, solange die Leiste steht. |
| B3 | `assets/tp-teppiche.css:20, 94` (1,6:1) · `assets/tp-boden-finder.css:153, 229-233` (1,56:1) · `assets/tp-bodenwissen-suche.css:6` (1,31:1) · `var(--color-input-border)` in `blocks/tp-anfrage-formular.liquid:138`, `blocks/tp-perfect-mix.liquid:149`, `snippets/tp-cart-beratung.liquid:314`, `snippets/tp-muster-beratungsanfrage.liquid:152` | 1.4.11 | M | S | Rahmen von Eingabefeldern unter 3:1. Die letzten vier hängen am Farbschema: `config/settings_data.json:118` setzt `input_border_color` in Schema 1 auf `#dfdfdf` (rund 1,3:1). Betrifft Teppich-Rechner, Boden-Finder, Ratgeber-Suche, Anfrageformulare und die Beratungsfelder im Warenkorb. | Das vorhandene Token `--tp-linie-eingabe` (`#857d74`, live 4,05:1) verwenden, wie es Startseite, Rollenware-Rechner und Konfigurator schon tun. Ob Schema 1 an den vier Stellen live greift, ist nicht gemessen (Felder erscheinen erst mit Warenkorbinhalt bzw. geöffnetem Formular). |
| B4 | `snippets/tp-einfass-kanten.liquid:52, 156` | 4.1.2 | M | S | Die Kantenwahl auf der Maß-Produktseite ist `<a href … role="listitem">` in `<div role="list">`: Die Rolle überschreibt „Link“, dazu `aria-current` auf einem Listeneintrag. | `role`-Attribute entfernen, Links in `<ul><li>` setzen. |
| B5 | `blocks/tp-produktinfo-tabelle.liquid:337, 385, 397` · `blocks/tp-teppich-produktdetails.liquid:155, 197-213` | 1.3.1 | M | S | Produktdaten-Tabellen haben keine Zeilenköpfe: Die Bezeichnung steht als `<td class="…__key">`. Fast alle Produktvorlagen. | Bezeichnungszelle als `<th scope="row">` ausgeben, Klasse behalten. |
| B6 | `snippets/tp-unterkategorien-leiste.liquid:318-321, 347-352` | 2.4.7 | M | S | Bis 1024 px ist die Pillenliste quer scrollbar mit nur 2 px Innenabstand und Ausblendmaske. Der Fokusring (2 px, Abstand 2 px) wird oben, unten und am Rand abgeschnitten. Jede Kategorieseite mit Unterkategorien, Tablet und Handy. Nur aus dem Quelltext, live nicht nachgemessen. | Innenabstand der Liste ≥ 5 px oder Ring nach innen (`outline-offset: -2px`). |
| B7 | `snippets/tp-leisten-farbkachel.liquid:104-117` · `snippets/tp-produktgruppe-liste.liquid:91` | 1.4.1, 4.1.2 | M | S | „Zurzeit nicht verfügbar“ steht bei Leisten-Farben nur in `title` und als Durchstreichen; auf Produktkarten ist eine ausverkaufte Größe nur durchgestrichen und blass. Screenreader und Touch erfahren den Zustand nicht. | Zustand als `visually-hidden`-Text in den Namen aufnehmen. |
| B8 | `assets/tp-raummass.js:58-66, 838-848` · `snippets/tp-raummass.liquid:86` | 3.3.1, 4.1.3 | M | S | Raummaß-Helfer: Beim Tippen von „350“ meldet schon „35“ einen Fehler per `role="alert"`. Die ganze Ergebnisliste steht in `aria-live` und wird bei jeder Ziffer neu geschrieben, Screenreader lesen sie jedes Mal ganz vor. | Fehler erst bei `blur` zeigen; Live-Region auf eine kurze Zusammenfassung („Raumfläche 17,5 m²“) beschränken oder entprellen. |
| B9 | `sections/tp-start-tabs.liquid:18-20` | 4.1.2 | M | S | Tabs auf der Startseite mit Pfeiltasten, aber ohne Panels: kein `aria-controls`, die Ziel-Sections tragen kein `role="tabpanel"`. | `id` je Tab, `aria-controls`, Ziel mit `role="tabpanel"` und `aria-labelledby`. |
| B10 | `sections/tp-header-suche.liquid:67-91` · `snippets/tp-suche-ergebnisse.liquid:231, 251, 283, 309` | 4.1.2 | M | S–M | Suchvorschläge: `role="listbox"` enthält `<h3>` und Listen; erlaubt sind nur Optionen und Gruppen. Live landet Tab nach „Suchen“ auf dem Vorschlagsfeld selbst (`div`, „Beliebte Bereiche …“). | Gruppen mit `role="group"` und `aria-labelledby`; Listbox nicht als eigenen Tab-Stopp. |

### 4.2 Drei wiederkehrende Muster (je Stelle klein, zusammen ein halber Tag)

| Nr | Fundstellen | WCAG | Schwere | Aufwand | Problem | Vorschlag |
|---|---|---|---|---|---|---|
| B11 | `assets/tp-unterlage-vorschlag.js:175, 199` · `assets/tp-zuschnitt-abgleich.js:124, 128` · `assets/tp-raummass.js:549, 1023` · `assets/tp-merkliste-seite.js:161-167` · `sections/tp-boden-auswahl.liquid:175` · `assets/tp-leisten-filter.js:95` · `assets/tp-sample-checkout.js:292` · `assets/tp-boden-finder.js:1191-1206` | 2.4.3 | M | M | **Fokus fällt auf `body`.** Ein fokussierter Knopf wird `disabled`, aus dem DOM entfernt oder per `replaceWith` ersetzt (Unterlage „Mit in den Warenkorb“, Zuschnitt-Abgleich im Warenkorb, „Fläche/Maß übernehmen“, Merkliste „Entfernen“, Filter bei Laminat, Kork, Parkett, Linoleum und Bodenleisten, Muster absenden, „Weitere Vorschläge“). Tastaturnutzer starten danach wieder oben. | Vorlage `fokusNachWarenkorb` in `assets/tp-einfass-konfigurator.js:106-128` und `aria-disabled` statt `disabled` wie `assets/tp-rollware-rechner.js:1575-1590`; nach `replaceWith` das Element mit gleicher `href` fokussieren. |
| B12 | `blocks/tp-teppich-wunschmass.liquid:93-116, 146` · `assets/tp-teppich-rechner.js:666-668` (`sections/tp-teppiche-hero.liquid:158`) · `assets/tp-boden-rechner.js:229-237` · `blocks/tp-laengen-zuschnitt.liquid:166, 174` · `snippets/tp-muster-beratungsanfrage.liquid:60-68` · `blocks/tp-anfrage-formular.liquid:64-72` · `blocks/tp-perfect-mix.liquid:71-79` · `blocks/tp-einfass-konfigurator.liquid:621-631` · `sections/tp-start-kontakt.liquid:25` | 3.3.1, 3.3.2 | M | M | **Fehler ohne Bezug zum Feld.** Fehltext steht nur als Absatz oder pauschal („Bitte Name und E-Mail prüfen“), das Feld bekommt kein `aria-invalid` und kein `aria-describedby`. Beim Teppich-Wunschmaß ist der Kaufknopf zusätzlich `disabled` und nennt nie den Grund. Pflichtfelder in den Anfrageformularen nur per `required`; Anfragefelder im Konfigurator nur mit `placeholder` als sichtbarer Beschriftung. | Vorlage: Maßfelder des Einfass-Konfigurators (live geprüft, `blocks/tp-einfass-konfigurator.liquid:312-347`, `assets/tp-einfass-konfigurator.js:1340-1357`) – `aria-invalid`, Fehlerzeile per `aria-describedby`, Fokus auf das erste fehlerhafte Feld, Kaufknopf mit `aria-disabled` und Hinweis. |
| B13 | `blocks/tp-teppich-wunschmass.liquid:123-150` · `assets/tp-farbauswahl.js:187-199` (`snippets/tp-farbauswahl.liquid:205`) · `assets/tp-boden-finder.js:752-757` · `snippets/tp-cart-versandhinweis.liquid:37-53` · `assets/tp-arbeiten.js:56-70` · `sections/tp-bodenprobleme.liquid:155-165` · `sections/tp-bodenwissen-suche.liquid:51` | 4.1.3 | M | M | **Statusmeldungen ohne Live-Region.** „In den Warenkorb gelegt“, Preis und Fehler beim Teppich-Wunschmaß, „Keine passende Farbe“ im Farbfilter, Ladefehler im Boden-Finder, „noch X € bis versandkostenfrei“, Trefferzahlen nach Filtern ändern sich, ohne dass ein Screenreader es erfährt. | Je eine dauerhaft vorhandene Zeile mit `role="status"` (Fehler `role="alert"`), Text hineinschreiben statt Elemente ein- und auszublenden. |

### 4.3 Weitere Befunde

| Nr | Fundstelle | WCAG | Schwere | Aufwand | Problem | Vorschlag |
|---|---|---|---|---|---|---|
| B14 | Shopify-Cookie-Banner (live, Handy 390 px, Abschnitt 3) · `assets/tp-sample-checkout.css:318-323` · `assets/tp-boden-finder.css:135-140` | 2.4.11 | M | S | **Live gemessen:** Beim Erstbesuch verdeckt das Cookie-Banner von Shopify (`.shopify-pc__banner__dialog`, keine Theme-Datei) per Tab erreichte Links und Aufklapper am unteren Rand ganz – 4 von 45 Zielen im Warenkorb. Aus dem Quelltext: Der klebende Knopf „Auswahl in den Warenkorb“ (Muster, Handy) und die Fußleiste im Boden-Finder können Karten verdecken; kein `scroll-padding-bottom`. | Darstellung des Banners in den Shopify-Einstellungen zum Kundendatenschutz prüfen (Position, Größe); im Theme `scroll-padding-bottom` am Scrollbereich bzw. `scroll-margin-bottom` an den Karten. |
| B15 | `assets/tp-einfass-konfigurator.css:112` (2,78:1) · `blocks/tp-newsletter.liquid:123-126` (3,7:1) · `blocks/tp-teppich-groessenvorschau.liquid:125` (3,9:1) · `blocks/tp-groessen-form.liquid:386-388` (3,9:1) | 1.4.3 | N | S | Platzhalter und Hinweistexte per `opacity` aufgehellt, unter 4,5:1. | `opacity` weg, feste Farbe ≥ `#767676`. |
| B16 | `blocks/tp-leisten-farbwahl.liquid:131-134` · `assets/tp-leisten-farbwahl.js:84-86` | 2.5.3 | N | S | Farbwahl-Knopf zeigt den Farbnamen, `aria-label="… wählen"` ersetzt ihn; die gewählte Farbe wird nicht vorgelesen. | Name aus Beschriftung plus aktuellem Farbnamen (`aria-labelledby`). |
| B17 | `blocks/tp-merken.liquid:11-13` · `assets/tp-merkliste.js:111-114` | 4.1.2 | N | S | Merken-Knopf: `aria-pressed` und zusätzlich Textwechsel „Merken“/„Gemerkt“ – Zustand doppelt. | Text fest lassen, nur `aria-pressed`. |
| B18 | `blocks/tp-rollware-rechner.liquid:401, 428` („Mehr dazu“) · `snippets/tp-raummass.liquid:52` („Raum entfernen“) · `snippets/tp-cart-gruppe.liquid:308` („Zum Produkt“) · `blocks/tp-aktion-hinweis.liquid:103` („Mehr erfahren“) · `blocks/tp-mobil-kompakt.liquid:11, 77-79` („mehr“) | 2.4.4, 2.4.6 | N | S | Gleichlautende Knöpfe und Links ohne Ziel im Namen. | Gegenstand in den Namen („Mehr zur Fußleiste“, „Raum 2 entfernen“, „Zum Produkt <Titel>“). |
| B19 | `snippets/tp-cart-gruppe.liquid:433-436` | 4.1.2 | N | S | Gesperrter Kassenknopf nur per `pointer-events: none; opacity: .4`, per Tastatur weiter auslösbar, ohne `aria-disabled`; das Pflichtfeld fängt das Absenden ab. | `aria-disabled` setzen und Grund per `aria-describedby`. |
| B20 | `blocks/tp-rollware-rechner.liquid:483, 546` · `sections/tp-boden-finder.liquid:109, 275` | 4.1.3 | N | S | Live-Regionen tragen `hidden` und werden erst beim Melden eingeblendet; je nach Screenreader geht die erste Meldung verloren (unsicher). | Region leer im DOM lassen, nur Text tauschen. |
| B21 | WhatsApp- und Google-Links mit `target="_blank"`: `sections/tp-start-hero.liquid:70`, `sections/tp-start-kontakt.liquid:77, 116`, `sections/tp-sticky-kontakt.liquid:25`, `sections/tp-boden-finder.liquid:248, 256, 321`, `snippets/tp-service-hauptaktion.liquid:49`, `snippets/tp-kontakt-nav.liquid:35`, `snippets/tp-kontakt-knoepfe.liquid:24`, `snippets/tp-suche-leer.liquid:23`, `blocks/tp-bewertungsbeleg.liquid:56`, `blocks/tp-footer-links.liquid:126, 130` | 3.2.5 (AAA) | N | S | Kein Hinweis „öffnet in neuem Tab“; an anderen Stellen vorbildlich (`blocks/tp-einfass-konfigurator.liquid:546`). | `visually-hidden`-Zusatz einheitlich. |
| B22 | `sections/tp-start-hero.liquid:73` · `sections/tp-start-trust.liquid:22` | 2.4.4 | N | S | Bewertungslink fällt ohne Einstellung auf `href="#"` zurück (toter Link, neuer Tab). | Link nur ausgeben, wenn ein Ziel gesetzt ist. |
| B23 | `blocks/tp-kategorie-text.liquid:40-50` | 4.1.2 | N | S | „Mehr/Weniger“ ist eine versteckte Checkbox und wird als Kontrollkästchen angesagt. | `<button aria-expanded>` oder `<details>`. |
| B24 | `sections/tp-mass-ueberblick.liquid:138-144` · `blocks/tp-mass-preisbeispiele.liquid:25` | 1.3.1 | N | S | Tabelle am Handy per `display: block` ohne Rollen (Safari verliert die Tabelle); Preisbeispiel-Tabelle ohne `<caption>`. | Rollen wie `sections/tp-verlegeservice.liquid:240`; Titel als `<caption>`. |
| B25 | `sections/tp-verlegeservice.liquid:382` · `sections/tp-farbuebersicht.liquid:43` · `sections/tp-teppichboden-faq.liquid:3` · `snippets/tp-aktion-bedingung.liquid:19` | 1.3.1, 4.1.2 | N | S | `<h2>` in `<summary>`; `aria-labelledby` bzw. `aria-label` auf `div`/`span` ohne Rolle (wird meist ignoriert). | Überschrift aus dem `summary` nehmen; `<section>` bzw. `<button>` statt `div`/`span`. |
| B26 | `sections/tp-treppen-ausfuehrung.liquid:160, 169, 178, 187` · `blocks/tp-farbanzeige.liquid:78-82` | 1.3.1 | N | S | „nein“ nur als Gedankenstrich; Farbnummer nur über `title`. | `visually-hidden`-Text („nein“, „Farbnummer“). |
| B27 | `snippets/tp-farbseite-inhalt.liquid:108, 113` | 1.1.1 | N | S | Bilder der Farbseiten ohne Rückfall-`alt`, wenn das Medium keinen hat (unsicher, hängt von gepflegten Alt-Texten ab). | `alt: … \| default: <Überschrift>`. |
| B28 | `assets/tp-treppen-ausfuehrung.css:253-260` | 2.4.7 | N | S | Knopf-Fokus nur über Hintergrund (wie Hover) und goldenen Rand 2,77:1, `outline: none`. | `:focus-visible`-Ring wie im übrigen Theme. |
| B29 | `assets/tp-bodenwissen-suche.js:149-151` · `assets/tp-leisten-farbwahl.js:225-229` | 2.4.3 | N | S | Vorschlagsliste bzw. Farb-Dropdown schließt nicht beim Wegtabben. | `focusout` auswerten. |
| B30 | `assets/tp-arbeiten.js:67` · `assets/tp-cart-beratung.js:218` · `sections/tp-widerruf.liquid:119` | 2.3.3 (AAA) | N | S | `scrollIntoView({behavior: 'smooth'})` ohne Abfrage von „Bewegung reduzieren“ (anders als `assets/tp-raummass.js:551`). | `behavior` aus `matchMedia('(prefers-reduced-motion: reduce)')`. |
| B31 | `sections/tp-ratgeber-beitrag.liquid:256` | 1.2.2 | N | M | `<video controls>` ohne Untertitelspur, nur optionales Transkript. | VTT-Spur bei Artikeln mit Video. |
| B32 | `sections/tp-boden-rechner.liquid:109-127` · `sections/tp-verlegegebiet.liquid:295-301` (ebenso `tp-zwei-wege.liquid:107`, `tp-start-so-gehts.liquid:68`) | 3.3.2, 1.3.5 | N | S | Einheit „cm“ nur in `aria-hidden`, Hilfetext nicht verknüpft; Feld „PLZ oder Ort“ mit `autocomplete="postal-code"`. | Label „Raumbreite in cm“, `aria-describedby`; Label „Postleitzahl“ oder `autocomplete="off"`. |
| B33 | `sections/tp-arbeiten-galerie.liquid:105-130` · `sections/tp-sample-checkout.liquid:85` · `sections/tp-start-kategorien.liquid:106-110` · `blocks/tp-category-image.liquid:33` | 1.1.1, 2.4.4 | N | S | Bild-`alt` wiederholt den Linktext oder beschreibt nur das Bild statt des Ziels. | `alt=""`, wenn der Text daneben steht; sonst Ziel nennen. |

## 5. Horizon-Kern (live gesehen, keine `tp-`-Datei)

Nur zur Kenntnis; gehört in die Horizon-Migration ab 04.01.2027 (`docs/weiterentwicklung/horizon-migration.md`), nicht in eigene Änderungen am Kern.

- Zoom-Fenster der Produktgalerie ohne Namen: `snippets/product-media-gallery-content.liquid:605`.
- Doppelte ID `cart-bubble-text` (Kopf, zwei Instanzen): `snippets/cart-bubble.liquid:25`.
- Karussell-Bereich heißt „Slider“: `locales/de.json:46`.
- Filterleiste der Kategorie: `div` mit `aria-label` ohne Rolle (Horizon `facets`).

## 6. Gut umgesetzt (nicht zurückbauen)

- Rollenware-Rechner: `radiogroup` mit Namen, `aria-describedby` für Echo und Grenzen, `aria-disabled`-Kaufknopf mit Hinweis, Fokus nach dem Warenkorb-Dialog zurück (`blocks/tp-rollware-rechner.liquid:245-322, 540`, `assets/tp-rollware-rechner.js:253-268, 1575-1590, 1853-1870`).
- Einfass-Konfigurator: Maßfehler mit `aria-invalid` und zwei Beschreibungen, `aria-pressed` an Maßvorschlägen, `fokusNachWarenkorb` (`assets/tp-einfass-konfigurator.js:106-128, 1340-1357`); live bestätigt.
- Farbauswahl-Fenster: natives `<dialog>` mit Namen, Listbox mit Pfeil-, Pos1- und Ende-Tasten, Fokus auf die aktive Farbe und zurück (`snippets/tp-farbauswahl.liquid:63-106`, `assets/tp-farbauswahl.js:36-47, 144-156`); live bestätigt.
- Kopfsuche als vollständige Combobox (`aria-activedescendant`, Pfeiltasten, Esc) (`assets/tp-suche.js:267-305`).
- Boden-Finder und Referenz-Galerie als `showModal()`-Dialog mit Fokusrückgabe (`assets/tp-boden-finder.js:678`, `assets/tp-arbeiten.js:193-212`).
- Muster-Auswahl: `fieldset`/`legend`, Zähler `aria-live`, Grenze 2 per Sperre statt stiller Ablehnung (`sections/tp-sample-checkout.liquid:143-145`); live bestätigt.
- Eingaberahmen-Token `--tp-linie-eingabe` (4,05:1) und einheitliche `:focus-visible`-Ringe (`snippets/tp-gestaltung.liquid:205-207`); Kartenraster mit einem Tab-Stopp je Karte und innen gezeichnetem Ring (`snippets/tp-kartenraster.liquid:282-289`).
- Bewegung: `snippets/tp-bewegung.liquid:80-130` und `snippets/tp-gestaltung.liquid:117` schalten Einblenden und Übergänge bei „Bewegung reduzieren“ ab.

## 7. Nicht geprüft

- **Echte Screenreader** (VoiceOver, TalkBack) und Sprachsteuerung – alle Aussagen zu Ansagen beruhen auf Rollen und Attributen, nicht auf gehörter Ausgabe.
- **Warenkorb-Schublade** (Horizon `cart-drawer`): nicht geöffnet, der Muster-Weg führt zur Seite `/cart`.
- **Cookie-Banner** nur per axe (0 Verstöße) und Verdeckung (B14) geprüft, seine eigene Tastaturbedienung nicht.
- **Shopify-Kasse** (nicht im Theme), Kundenkonto, Kontaktseite, Ratgeber, Verlegeseiten: nicht live geöffnet, nur Quelltext.
- **Text über Bildern** (Hero, Kacheln) nur im Quelltext (Verlauf vorhanden, `sections/tp-start-kategorien.liquid:76-120`), nicht gemessen.
- **Zoom 200 %** nur über den Umbruch bei 320 px angenähert (Abschnitt 3).
- Dateien, die laut Mustersuche nicht geladen werden und deshalb nicht bewertet sind: `assets/tp-laufband.js`, `assets/tp-carpet-navigation.js`, `assets/tp-compare.js`, `assets/tp-newsletter-kachel.css`, `blocks/tp-boden-raumansicht.liquid`, `blocks/tp-compare-toggle.liquid`, `blocks/tp-rollware-anzeige.liquid` (Kandidaten zum Aufräumen, nicht geprüft, ob sie anders eingebunden sind).

## 8. Empfohlene Reihenfolge

1. **B1 + B4 + B5** in einem PR: Konfigurator-Überschriften, Kantenwahl-Links, Tabellen-Zeilenköpfe – drei kleine Markup-Änderungen auf allen Produktseiten.
2. **B2 + B14**: Kontaktleiste aus dem Tab-Ablauf und `scroll-padding` – betrifft jede Seite am Handy; dazu die Banner-Darstellung in den Shopify-Einstellungen prüfen.
3. **B3**: Eingaberahmen auf `--tp-linie-eingabe` umstellen (CSS, sieben Stellen).
4. **B11**: Fokusverlust an acht Stellen nach der vorhandenen Vorlage.
5. **B12 + B13**: Fehler am Feld und Statusmeldungen, zuerst Teppich-Wunschmaß, Teppich-Rechner und Muster-Rückruf (Kaufweg).
