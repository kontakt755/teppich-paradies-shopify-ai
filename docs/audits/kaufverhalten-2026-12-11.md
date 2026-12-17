# Kaufverhalten: wo Kunden hängen bleiben (Stand 11.12.2026)

Nur lesende Auswertung, keine Änderung an Theme, Preisen, Werbung oder Shop-Daten.

## Quellen und Grenzen

- **Shopify Admin API (ShopifyQL `FROM sessions`, `FROM sales`, `FROM searches`)**, immer mit
  `human_or_bot_session = 'human'`. Zeiträume: 30 Tage = 11.11.–11.12.2026, 90 Tage = 12.09.–11.12.2026.
- **Abgebrochene Checkouts** (`abandonedCheckouts`, 12.09.–11.12.2026): 30 Einträge. Shopify führt
  hier nur Checkouts, bei denen schon Kontaktdaten eingegeben waren; früher abgebrochene fehlen.
- **Bestellungen** (`orders`, `FROM sales`), 90 Tage: 298 Bestellungen von 246 Kunden, davon 221
  reine Musterbestellungen.
- **Nicht verfügbar:** GA4, Search Console und Merchant Center (im Connector ist keine Property
  ausgewählt). Damit fehlen: Produktansichten je Produkt ohne Einstieg, Scrolltiefe, Klicks auf
  einzelne Knöpfe. Ersatz: Einstiegsseiten je Sitzung aus Shopify.
- **Nicht prüfbar:** Trefferzahl der Shop-Suche je Suchbegriff (Storefront antwortete auf
  Skriptabrufe mit 429). Ersatz: Zahl aktiver Produkte je Begriff über die Admin API.
- „Kauf“ im Trichter zählt jeden abgeschlossenen Checkout, also auch kostenlose Musterbestellungen.
- Kleine Fallzahlen: Der Shop hat in 90 Tagen rund 77 bezahlte Bestellungen. Einzelne Zeilen unter
  etwa 30 Sitzungen sind Hinweise, keine Beweise.

## Trichter je Gerät

| Zeitraum | Gerät | Sitzungen | Warenkorb | Kasse erreicht | Abschluss |
|---|---|---:|---:|---:|---:|
| 30 Tage | Handy | 4.676 | 164 (3,5 %) | 74 (45 % der Warenkörbe) | 49 (66 % der Kassen) |
| 30 Tage | Desktop | 791 | 57 (7,2 %) | 39 (68 %) | 28 (72 %) |
| 90 Tage | Handy | 11.132 | 304 (2,7 %) | 138 (45 %) | 99 (72 %) |
| 90 Tage | Desktop | 2.207 | 177 (8,0 %) | 109 (62 %) | 58 (53 %) |

83 % der Sitzungen kommen vom Handy, aber nur 63 % der Abschlüsse.

## Trichter je Einstieg (90 Tage)

| Einstieg | Gerät | Sitzungen | Warenkorb | Kasse | Abschluss |
|---|---|---:|---:|---:|---:|
| Produktseite | Handy | 4.268 | 189 (4,4 %) | 76 | 61 |
| Produktseite | Desktop | 813 | 69 (8,5 %) | 39 | 26 |
| Kategorie | Handy | 3.006 | 66 (2,2 %) | 30 | 19 |
| Kategorie | Desktop | 563 | 40 (7,1 %) | 14 | 10 |
| Inhaltsseite | Handy | 2.662 | 22 (0,8 %) | 12 | 9 |
| Inhaltsseite | Desktop | 288 | 13 (4,5 %) | 8 | 6 |
| Startseite | Handy | 959 | 22 (2,3 %) | 9 | 4 |
| Startseite | Desktop | 445 | 44 (9,9 %) | 36 | 11 |
| Ratgeber-Artikel | beide | 207 | 0 | 0 | 0 |

## Warengruppen (90 Tage, `FROM sales`)

| Warengruppe | Bestellungen | Nettoumsatz |
|---|---:|---:|
| Teppich nach Maß (mit und ohne Kettelung) | 35 | 9.574 € |
| Teppichboden (Meterware, Raummass) | 17 | 9.189 € |
| Service (Kettelservice, Zuschläge) | 27 | 3.766 € |
| Unterlagen | 15 | 899 € |
| Klebevinyl | 2 | 673 € |
| Läufer nach Maß | 3 | 600 € |
| Vinyl von der Rolle | 4 | 191 € |
| Fertige Teppiche (374 aktive Produkte) | 1 | 97 € |
| Klickvinyl, Laminat, Parkett | 0 | 0 € |
| Muster (kostenlos) | 221 | 0 € |

Einen Trichter je Warengruppe ab Produktansicht gibt Shopify nicht her (kein Produktbezug in
`sessions`); er braucht GA4 (siehe Befund 10).

## Befunde, nach geschätzter Wirkung

### 1. Handy: mehr als die Hälfte der Warenkörbe erreicht die Kasse nicht

- **Beleg:** Handy 45 % Warenkorb → Kasse (30 und 90 Tage gleich), Desktop 62–68 %. Bei gleicher
  Quote wie am Desktop wären es in 30 Tagen rund 110 statt 74 Kassenbesuche vom Handy.
- **Vermutung:** Offen. Die Sichtprüfung des Warenkorbs kam nicht zustande (Storefront antwortete mit 429). Denkbar: Kasse-Knopf auf dem Handy unter langen Zeilenlisten (siehe Befund 3) oder Versandkosten erst im Warenkorb sichtbar.
- **Empfehlung:** Warenkorb auf 390 px einmal von Hand durchgehen (Unterlage, Muster, Kettelteppich): Ist „Zur Kasse“ ohne Scrollen sichtbar, verdeckt eine Leiste den Knopf, wie viele Zeilen zeigt ein Kettelteppich? Erst danach ändern.

### 2. Teppich nach Maß kommt mit Menge 1 für Centbeträge in die Kasse

- **Beleg:** 5 abgebrochene Checkouts von 3 Kunden (14.09., 21.10., 13.11.2026) mit genau einer
  Zeile „… Teppich nach Maß“, Menge 1, Summe 0,72 €, 0,89 € und 5,59 €; zwei davon zweimal
  innerhalb von zwei Minuten versucht. Menge 1 ist die Recheneinheit, kein Teppich.
- **Vermutung:** Teilweise belegt (Sichtprüfung 390 und 1440 px, ein Maßteppich): Kein Express- oder „Jetzt kaufen“-Knopf vorhanden. Die Maßfelder sind mit 80 × 150 cm vorbelegt und „In den Warenkorb“ ist ohne Eingabe aktiv; das ergibt aber Menge 120, nicht 1. Menge 1 entsteht also auf einem Weg am Konfigurator vorbei (z. B. Mengenänderung im Warenkorb, Direktaufruf, Produktkarte) – welcher, ist nicht belegt. Nebenbefund: Der Hauptkaufknopf liegt auf dem Handy rund 2,2 Bildschirmhöhen tief (Y ≈ 1.820 px), die Sticky-Kaufleiste ist leer.
  **Nachprüfung 17.12.2026 (Playwright, 390 px, live):** Die Leiste ist nicht mehr leer. Meterware (Breite 500 cm · Sand (074), „Muster“, „Länge eingeben“), Maßteppich („Farbe 234“, „Maße eingeben“) und Fertigteppich (Variante, 83,99 €, „In den Warenkorb legen“) zeigen Auswahl und Knopf; sie erscheint, sobald der Kaufknopf oben aus dem Bild ist. Bei Meterware und Maß fehlt im Ruhezustand bewusst der Preis (Variantenpreis passt nicht zur Bestellung, siehe `assets/sticky-add-to-cart.js`, `#syncTargetState`). Kein Theme-Eingriff nötig.
- **Empfehlung:** Jeden Weg in Warenkorb und Kasse an die Maßeingabe binden (Kaufknopf erst mit
  gültigem Maß, keine Schnellkauf-Wege für diese Produktart, im Warenkorb Menge unter einer
  Mindestfläche abweisen). Diese Kunden wollten kaufen und sahen einen offensichtlich falschen Preis.

### 3. Kettelteppich: bis zu drei Zeilen mit Mengen in Tausendern im Checkout

- **Beleg:** 3 der 30 abgebrochenen Checkouts (7.–11.12.2026) sind Kettelteppiche mit Zeilen wie
  „Kettelteppich nach Maß × 599“, „Kettelservice × 1000“, „Formzuschlag × 2955“ oder
  „Formzuschlag × 6900“; Summen 336–941 €. Zusammen mit Befund 2 betreffen 8 von 30 abgebrochenen
  Checkouts Teppich nach Maß, bei 35 Bestellungen der Warengruppe.
- **Vermutung:** Der Kunde erkennt im Checkout sein Produkt nicht wieder und misstraut der Summe.
- **Empfehlung:** Wird im Auftrag „Bestellabwicklung Festpreis-Zeile“ behoben. Danach prüfen, dass
  auch „Formzuschlag“ in der Festpreis-Zeile aufgeht – er taucht erst seit Dezember auf und ist in
  zwei der drei Abbrüche die größte Menge.

### 4. Handy-Besucher legen von Kategorieseiten dreimal seltener etwas in den Warenkorb

- **Beleg:** Einstieg Kategorie, 90 Tage: Handy 2,2 % Warenkorb, Desktop 7,1 %. 30 Tage: Handy
  1.544 Sitzungen → 26 Warenkörbe → 4 Abschlüsse. Einstieg Produktseite: Handy 4,4 %, Desktop 8,5 %.
- **Vermutung:** Offen, nicht am Live-Shop geprüft (429). Der Abstand ist bei Kategorien deutlich größer als bei Produktseiten, der Grund liegt also eher in Liste, Filter oder Karte als im Kaufformular.
- **Empfehlung:** Kategorieseiten auf 390 px gegen 1440 px vergleichen (Filter erreichbar, Preis und Muster-Knopf auf der Karte, Ladezeit); Ergebnis des parallelen Rundgangs „Kategorieseiten“ hier zuordnen.

### 5. Verlege-Seiten: ein Fünftel aller Besuche, fast keine messbare Handlung

- **Beleg:** `/pages/teppichboden-verlegen-lassen` 1.212 Sitzungen (Absprung 53 %),
  `/pages/vinylboden-verlegen` 895 (63 %), `/pages/treppenverlegung` 488 (74 %) – zusammen 2.595 von
  13.426 Sitzungen in 90 Tagen, 10 Warenkörbe, 2 Abschlüsse. Anfragen über Formular oder Telefon
  sind in Shopify nicht messbar.
- **Vermutung:** Offen. Belegt ist nur: alle drei Seiten antworten mit 200 und enthalten Telefonlink und Formular; wo sie auf dem Handy stehen, wurde nicht gemessen. Die Seiten zielen auf Anfragen, nicht auf den Warenkorb – ohne Messung der Anfragen ist ihr Erfolg unbekannt.
- **Empfehlung:** Auf den drei Seiten prüfen, ob im ersten Handy-Bildschirm ein Anfrage- oder Anruf-Knopf steht, und Anfragen messbar machen (Ereignis beim Absenden und beim Klick auf die Telefonnummer).

### 6. Hartboden wird angesehen und bis zur Kasse gebracht, aber nicht gekauft

- **Beleg:** Klickvinyl, Laminat, Parkett: 0 Bestellungen in 90 Tagen; Vinyl von der Rolle 4
  Bestellungen mit 191 €. Dagegen 5 abgebrochene Checkouts mit Hartboden, darunter der größte des
  Zeitraums (4.435 €, 27 Pakete Designboden, 28.11.) sowie 969 €, 431 € und 161 €. Einstiege ohne
  einen Warenkorb: ein Klickvinyl-Produkt mit 31 Sitzungen und 94 % Absprung, Mosaikparkett 24
  Sitzungen und 88 %, Kategorie Klebevinyl 54 Sitzungen.
- **Vermutung:** Offen, nicht am Live-Shop geprüft. Bei hohen Summen liegt der Abbruch nahe an Versandkosten (Palette), Lieferzeit oder Zahlart; das Produkt mit 94 % Absprung antwortet mit 200 und zeigt einen Preis.
- **Empfehlung:** Paketware-Checkout mit einer großen Menge bis zur Versandauswahl durchspielen (ohne zu bestellen) und Versandkosten, Lieferzeit und Zahlarten notieren; den Kunden mit 4.435 € gibt es als abgebrochenen Checkout im Admin.

### 7. Muster: 221 Bestellungen, aber kaum Folgekäufe – und der Muster-Checkout selbst bricht ab

- **Beleg:** 90 Tage: 221 Musterbestellungen gegen rund 77 bezahlte. Nur 13 Kunden haben mehr als
  eine Bestellung und Umsatz. Von den 58 Musterkunden aus September und Oktober haben bis 11.12.
  mindestens 4 gekauft (rund 7 %, von Hand abgeglichen; Summen 519–1.602 €). 7 der 30 abgebrochenen
  Checkouts sind reine Musterbestellungen für 0 €.
- **Vermutung:** Nach dem Muster kommt kein Anstoß zum Kauf; der Kunde muss das Produkt selbst
  wiederfinden. Beim kostenlosen Muster ist der volle Checkout mit Adresse die Hürde.
- **Empfehlung:** Nachfass-Mail etwa 7 Tage nach Musterversand mit Direktlink zum bestellten
  Produkt samt Farbe (Wortlaut und Versand brauchen die Freigabe des Inhabers). Folgekauf-Quote je
  Monatskohorte als feste Kennzahl in den Lernlauf aufnehmen.

### 8. Fertige Teppiche: 374 Produkte, eine Bestellung

- **Beleg:** Warengruppe fertige Teppiche: 1 Bestellung (97 €) in 90 Tagen. Einstieg
  `/collections/teppiche`: 113 Sitzungen, 9 Warenkörbe, 1 Abschluss. Gesucht wird nach Größen und
  Formen: „teppich 160x230“ (8), „rund“, „teppich rund 200cm“, „rund 250“ (zusammen 10),
  „300x 450 teppich“ (2).
- **Vermutung:** Kunden suchen über Größe und Form, das Sortiment ist darüber nicht auffindbar
  (kein aktives Produkt mit „rund“ im Titel). Wer von dort einen Warenkorb füllt, kauft nicht – Grund offen.
- **Empfehlung:** Größen- und Formfilter in der Kategorie Teppiche prüfen; Suchbegriffe mit
  Maßangabe auf die passende Größenauswahl leiten. Ob die Warengruppe den Platz im Menü trägt,
  ist eine Sortimentsentscheidung des Inhabers.

### 9. Interne Suche: Läufer, Stufenmatten, Teppichreinigung, Farben

- **Beleg:** `FROM searches`, 90 Tage. Läufer („läufer“, „flurläufer“, „teppichläufer“,
  „läufer mit seitlicher kettelung“): 18 Suchen, 4 aktive Produkte mit „Läufer“ im Titel.
  „teppichreinigung“ 7 Suchen, kein Produkt und keine Seite als Treffer belegt. „stufenmatte(n)“ 7
  Suchen, 1 Produkt. Farbsuchen: „grauer teppichboden“ 19, „teppichboden beige“ 8,
  „teppichboden grün“ 2. Ob die Shop-Suche dafür Treffer zeigt, war nicht prüfbar (siehe Grenzen).
- **Vermutung:** Läufer und Farben sind als Wunsch da, aber weder als Menüpunkt noch als
  Suchtreffer klar bedient.
- **Empfehlung:** Die zehn häufigsten Begriffe einmal von Hand in der Shop-Suche prüfen (Handy);
  für Läufer eine Weiterleitung auf Läufer nach Maß, für Farbsuchen auf die Kategorie mit
  gesetztem Farbfilter, für „teppichreinigung“ auf die passende Ratgeber- oder Serviceseite.

### 10. Messlücken, die diese Auswertung begrenzen

- **Beleg:** GA4 ist im Connector nicht ausgewählt; Produktansicht → Warenkorb je Warengruppe und
  Gerät ist damit nicht auswertbar. Desktop-Einstiege über die Startseite ohne Verweis („direct“):
  36 Kassenbesuche, 11 Abschlüsse – in einer Woche (ab 02.11.) 8 Kassenbesuche bei 20 Sitzungen.
  Das sieht nach eigenen Tests aus und drückt die Desktop-Abschlussquote über 90 Tage (53 %).
  Dazu 4 Bestellungen im September, die binnen Minuten storniert wurden.
- **Vermutung:** Eigene Testläufe und Mitarbeiter-Sitzungen zählen als Kunden.
- **Empfehlung:** GA4-Property im Connector auswählen (ein Klick des Inhabers); eigene Sitzungen
  kennzeichnen oder Testbestellungen einheitlich taggen, damit der Trichter sie ausschließen kann.

## Einzelbeobachtungen ohne eigenen Befund

- Eine Restrolle ist mit 71 Einstiegen (86 % Absprung, 0 Warenkörbe) die viertstärkste
  Produkt-Einstiegsseite; die Kategorie Reste hat 24 Einstiege, 67 % Absprung, 0 Warenkörbe. Die Seite antwortet mit 200 und nennt einen Preis; mehr wurde nicht geprüft.
- Eine Sockelleiste (55 €) wurde am 14.10. von einem Kunden viermal in 40 Minuten bis in die Kasse
  gebracht und nie bezahlt. Ursache aus den Daten nicht erkennbar; Versandkosten für Langgut im
  Checkout prüfen.
- Antirutsch-Unterlage: 14 Warenkörbe, 3 Kassenbesuche, 2 Käufe bei 41 Einstiegen. Nicht am Live-Shop geprüft.
- Kategorien Teppichfliesen (63 Einstiege), Klebevinyl (54) und Nadelvlies (41): je 0 Warenkörbe.
- Ratgeber-Artikel: 207 Einstiege, 0 Warenkörbe; „Teppichboden wirft Wellen“ 91 % Absprung.

## Sichtprüfung am Live-Shop

Geplant waren 390 und 1440 px für jede Auffälligkeit. Durchgeführt wurde nur die Produktseite eines Maßteppichs (Ergebnis in Befund 2). Danach sperrte die Storefront die Abrufe mit HTTP 429 (Bot-Schutz; zeitgleich liefen mehrere Rundgänge). Warenkorb, Kategorien, Verlege-Seiten, Hartboden-Produkte und Konsolenfehler der Startseite sind **nicht** geprüft; für drei Produkte, vier Kategorien und drei Verlege-Seiten ist nur der Status 200 belegt. Die Vermutungen in den Befunden 1, 4, 5 und 6 sind deshalb als offen gekennzeichnet.

## Nachtrag: Sichtprüfung nachgeholt (11.12.2026, abends)

Playwright, 390 × 844 und 1440 × 900, je Seite ein Abruf. Einzelheiten stehen als Kommentar in den Aufgaben.

- **Befund 1 (Warenkorb):** kein sichtbarer Grund. „Zur Kasse“ steht auf dem Handy in einer festen
  Leiste am unteren Rand (Drawer und `/cart`), nichts verdeckt den Knopf; der Kettelteppich erscheint
  als eine Zeile mit Maß. Nicht geprüft: Muster-Warenkorb, Versandkosten, Checkout. Die Lücke lässt
  sich nur noch per Messung eingrenzen.
- **Befund 2 (Menge 1):** Im Warenkorb gibt es für den Kettelteppich kein sichtbares Mengenfeld.
  Der Weg zu Menge 1 bleibt offen.
- **Befund 4 (Kategorie Handy):** sichtbarer Unterschied belegt. Die erste Produktkarte beginnt bei
  Y 611 von 844, im ersten Bildschirm steht kein Preis; die Karten sind einspaltig und 580 px hoch,
  58 Karten ergeben 22.623 px (rund 27 Bildschirme). Desktop: 11.774 px mit Filterleiste.
- **Befund 5 (Verlege-Seiten):** Vermutung widerlegt. „Verlegung anfragen“ und „Anrufen“ stehen auf
  allen drei Seiten im ersten Handy-Bildschirm. Offen bleibt allein die Messung der Anfragen.
- **Befund 6 (Hartboden):** Eine Klickvinyl-Seite zeigt Preis je m² und Paketpreis im ersten
  Bildschirm, nichts Kaputtes. Der Checkout bis zur Versandauswahl ist weiter ungeprüft.
- Keine JavaScript-Fehler auf den geprüften Seiten.
