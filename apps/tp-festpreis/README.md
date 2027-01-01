# tp-festpreis: Festpreis-Zeile fuer Teppich nach Mass

Konzept und Freigaben: `docs/weiterentwicklung/kasse-festpreis-zeile.md`.

- `src/festpreis.mjs` - rechnet mit dem Rechenkern des Shops (`assets/tp-masstepich-rechnung.js`)
  aus Shopify-Daten nach und legt die Variante mit dem fertigen Preis an oder findet sie wieder
  (SKU `FP-<Quellvariante>-<Formkuerzel>[<Eckradius>]-<B>x<L>-K`, z. B. `-R-200x300-`, `-AE20-200x300-`, Produkt `fp-<handle>`, Tags `tp-festpreis`, `ohne-rabatt`).
- `src/worker.mjs` - Cloudflare Worker, `POST /festpreis`.
- `tests/` - laeuft in `npm test`.

## Stufe 1

Damals nur Art "ketteln", Form Rechteck, ohne gemeinsamen Rollenbestand, ohne Formzuschlag.
Alles andere: `{ ok: false, grund }`, der Rechner im Theme legt die bisherigen Zeilen an.

## Stufe 2: Rund und Oval mit Formzuschlag (Issue 2998)

Rund (`RU`, Durchmesser, B = L) und Oval (`OV`) laufen als Festpreis-Zeile, der Formzuschlag steckt im Preis.
Der Server rechnet mit `TPMass.rechnung` und der echten Form: Material und Kante nach Mindestpreis, dann der
Zuschlag aus `service.formzuschlag` (Gruppe `rund_oval`; `fest_cent`, `prozent`, `je_lfm_cent`). Der Aktionsrabatt
trifft den Zuschlag nie; der Vergleichspreis nennt ihn mit. Wie im Rechner gilt:

- Die Form muss in `service.formen` stehen, ohne `:Anfrage` (Rechteck wie bisher auch ohne Eintrag).
- Zuschlag ueber 0 nur mit kaufbarem Serviceprodukt `formzuschlag` (verfuegbar, genau 1 Cent), sonst `form-gesperrt`.
- Ungueltige Regel: `form-gesperrt` (nie kostenlos); Rechteck bleibt kaufbar.
- Masse wie im Rechner (`pruefeMasse`, Grenzen der Farbe); Rund nimmt die Laenge der Anfrage nicht.
- Die Festpreis-Zeile traegt kein `_Formzuschlag` und hat keine Zuschlagzeile; die Warenkorb-Sperre
  (`tp-cart-formzuschlag-fehlt`) und die Bestellpruefung (`formzuschlagPruefung`) kennen sie nicht als Teppich.
- Jede Abweichung zwischen Rechner und Server faellt auf den Rueckfall: der Rechner nimmt den Festpreis nur
  bei centgenauer Uebereinstimmung.

## Stufe 3: Sonderformen (Issue 2998, Folge)

Alle Formen mit Preis laufen als Festpreis-Zeile: Rechteck `R`, Rund `RU`, Oval `OV`, Oval gerade `OG`, Halbrund `HR`,
Viertelkreis `VK`, Abgerundete Ecken `AE<Radius>`, Dreieck `DR`, Sechseck `SE`, Achteck `AC`. Nur die Anfrageformen
(Organisch, Schablone, Skizze) gibt es nie. B x L in der Nummer ist das umschliessende Rechteck wie im Rechner; bei Formen
mit einem Mass rechnet der Server die Tiefe selbst (Halbrund: halbe Breite aufgerundet), die Anfrage nennt nur die Breite.
Eckradius nur 10, 20 oder 30 cm (Liste des Rechners) und hoechstens die halbe kurze Seite. Der Zuschlag der Gruppe
`sonder` (im Shop 3,00 EUR je laufendem Meter Kante) steckt im Preis, der Aktionsrabatt trifft ihn nie.

Neue Form: Zeile in `FORMEN` (`src/festpreis.mjs`), Zeile in `FORMEN` von `operations/lib/festpreis-zeile.mjs`,
Eintrag in `FESTPREIS_FORMEN` des Rechners, Tests je Zuschlagsart.

## Stufe 4: Teppiche aus Restrollen (w-672, abgeschaltet)

Produkte mit `custom.zuschnitt_von_rolle` bekommen je Konfiguration ein eigenes verstecktes Produkt
(`fp-rolle-<sku>`, Tags `tp-rollen-festpreis`, `sonderposten`, `teppich-nach-mass`, `ohne-rabatt`): ein Bundle mit der
Rollenware als einzigem Bestandteil. Menge = Rollenverbrauch wie beim Artikel "Zuschnitt von der Rolle"
(1 Einheit = 1 m2 volle Rollenbreite, also 25 cm bei 4 m und 20 cm bei 5 m). Shopify bucht die Rolle in der Kasse ab.

- Das Mass steht im Produkttitel, nicht in einer Variante: Eine Bestellung kennt vom Bundle nur Titel, SKU und Angaben
  der Gruppe (`lineItemGroup`), die Positionen sind die Rollenware.
- Der Server rechnet den Verbrauch selbst nach. Angelegt wird als Entwurf; kaufbar wird der Artikel erst, wenn Preis,
  Bestandteil und Menge zurueckgelesen stimmen. Ein nach Abbruch liegen gebliebener Entwurf wird beim naechsten Aufruf
  fertiggestellt. Jeder Zweifel: `rollenbestand-nicht-gesichert`, das Theme legt die bisherigen Zeilen an.
- Control Center: `rollenFestpreis` (`operations/lib/festpreis-zeile.mjs`) macht aus der Rollenware wieder einen Teppich
  mit Stueckzahl und Mass; passt etwas nicht, steht die Position auf `unlesbar` (nicht zuschneiden).
- Interne Bestellmail: eigene Anzeige statt des Alarms "Zuschnitt ohne Teppich".
- Kundenmails: Versandbestaetigung nennt "1 x <Teppich mit Mass>" statt der m2 Rollenware, Bestellbestaetigung nimmt
  Lieferzeit und Ratgeber des Teppichs. Erkannt am Titel der Gruppe (`line.groups`). Ob Shopify dort auch die Angaben
  (`_Lieferzeit`) liefert, ist unbelegt; fehlen sie, steht keine Lieferzeit in der Mail, nie die der Rollenware.
- Kasse: Der Unterpunkt "4 x ... Restposten" bleibt sichtbar (Shopify blendet Bestandteile nicht aus); der Satz vor
  "Zur Kasse" erklaert ihn wie bisher.

**Zwei Schalter, beide aus:** Worker-Variable `ROLLEN_BUNDLE = "1"` und Shop-Metafeld `tp_kasse.rollen_bundle`
(Wahrheitswert). Ohne beide bleibt alles wie bisher. Notschalter: Metafeld auf false.

Bekannte Folgen: Jedes angefragte Mass wird ein eigenes verstecktes Produkt, auch durch die Vorab-Anlage ohne Kauf;
Aufraeumen ist nicht gebaut und braucht eine eigene Freigabe. Nach einer Preisaenderung lehnt der Dienst schon
angelegte Masse ab (bisherige Zeilen, Preis stimmt), bis `festpreis:neusetzen` gelaufen ist (0:10 und 6:10).

Vor dem Einschalten, in dieser Reihenfolge (jeweils mit Freigabe):

1. PR gemergt, Theme live, Dashboard-Dienst aktuell, interne Bestellmail, Bestell- und
   Versandbestaetigung im Admin neu eingesetzt.
2. Flow "Zuschnitt-Bestellungen automatisch stornieren" im Editor pruefen: Er storniert bezahlte Bestellungen
   (`docs/lessons/flow-entwurf-nie-angewendet.md`). Er darf bei einer Bestellung mit `fp-rolle-...` nicht greifen.
3. Dienst ausrollen, `ROLLEN_BUNDLE` setzen, mit einem Aufruf an den Dienst einen Artikel anlegen lassen und
   Preis, Bestandteil, Menge und Bestand lesen. Offen bis dahin: ob Shopify den festen Preis beim Verknuepfen behaelt
   (sonst lehnt der Dienst ab) und ob die Anlage in 4 s fertig ist.
4. Metafeld setzen, eine Testbestellung mit Storno: Rollenbestand vorher/nachher, Mail, Control Center, Kundenmail.

## Theme

`assets/tp-einfass-konfigurator.js` (`festpreisZeile`) fragt den Server nur, wenn das
Shop-Metafeld `tp_kasse.festpreis_url` gesetzt ist. Leer = alles wie bisher. Das Feld ist
zugleich der Notschalter: leeren, und der Shop legt sofort wieder die alten Zeilen an.
Der Festpreis wird nur genommen, wenn er auf den Cent dem angezeigten Preis entspricht.

## Testbetrieb (seit 2026-12-11)

Worker `tp-festpreis-test` (`wrangler.toml`) gegen den Testshop `tp-kasse-test-plus`,
Zugang ueber die Test-App (Geheimnisse nur bei Cloudflare). Gemessen: 0,4 s (Variante
vorhanden) bis 0,8 s (neue Variante).

## Vor dem echten Shop offen

- Eigene App im echten Shop (nur Produktrechte) und eigener Worker-Abschnitt `[env.live]`.
- Aufrufgrenze je Besucher, Aufraeumen alter Varianten (eigene Freigabe).
- Shop-Warenkorb mit der neuen Zeile im Arbeitstheme pruefen (Mengenanzeige, Sperre).
- Bestellmail, Lieferschein, Control Center, Flow auf die neue Zeile umstellen.
- Festpreis-Produkte aus Suche, Kollektionen, Sitemap und Feeds halten.

## Test am echten Shop (seit 2026-12-11)

- App `tp-festpreis` (Produkte, Publikationen, Metaobjekte lesen) im echten Shop installiert.
- Worker `tp-festpreis` (`[env.live]`), Shop-Metafeld `tp_kasse.festpreis_url` ist gesetzt.
- Anbindung liegt nur im Arbeitstheme (`--only`, fremder Zwischenstand der Block-Datei dort erhalten).
- **Vor Merge und Deploy dieses PR das Metafeld leeren**, sonst ist die Festpreis-Zeile sofort live.
- Belegt im Arbeitstheme: Piumera Sand Hell 200 x 300 cm -> eine Zeile, Menge 1, 700,00 EUR
  (wie angezeigt, Kettelservice-Aktion eingerechnet), Kasse zeigt eine Position.
- Befund: Die Kasse listet weiter alle sichtbaren Angaben (Einfassung, Form, Masse, Flaeche,
  Kante, Farbnummer, Garn) unter der Zeile; der Streichpreis erscheint weder im Warenkorb
  noch in der Kasse. Erster Lauf fiel korrekt auf die alten Zeilen zurueck, weil der Server
  die Service-Aktion nicht kannte (730 statt 700) - behoben, Test dazu.

### Angaben versteckt (Benutzer 2026-12-11)

Die Festpreis-Zeile traegt alle Angaben nur noch versteckt (`_Maße`, `_Einfassung`, `_Form`,
`_Fläche (abgerechnet)`, `_Kante umlaufend`, `_Farbnummer`, `_Garn`, dazu `_Gruppe`, `_Zuschnitt`,
`_Quellprodukt`, `_Quellvariante`, `_Flaeche`, `_Kante`). Im Arbeitstheme belegt (1280 und 375 px):
Warenkorb und Kasse zeigen nur Name, "Sand Hell · 200 × 300 cm, gekettelt", Menge 1, 700,00 EUR;
das Zuschnitt-Attribut fuer den Lieferschein wird weiter gesetzt, die Kasse ist nicht gesperrt.

Noch offen aus diesem Lauf: "Zum Produkt" im Warenkorb zeigt auf das Festpreis-Produkt statt auf
das Quellprodukt; die Lieferzeit kommt nicht mehr aus `service.lieferzeit` des Quellprodukts;
kein Streichpreis in Warenkorb und Kasse; Bestellmail/Control Center/Flow lesen die sichtbaren Namen.

### Bestellabwicklung (2026-12-11)

- Control Center, Einkauf, Bestellmail an den Lieferanten, Versand: `operations/lib/festpreis-zeile.mjs` stellt die
  Zeile am Eingang des Bestell-Syncs (`ergaenzeFestpreisQuellen` in `operations/sync/orders.mjs`) als Zeile des
  Quellprodukts dar - Quellvariante nachgeladen, Angaben unter den sichtbaren Namen. Mass, Form und Einfassung kommen
  aus der Artikelnummer (`FP-<Quellvariante>-R-<B>x<L>-K`), nie aus den Angaben der Zeile; die echte Zeile steht unter
  `festpreis`. Masspruefung: `ok` (Menge = Stueck), `unlesbar`, wenn die Quellvariante fehlt.
- Interne Bestellmail: eigene Anzeige "Festpreis-Zeile" (kein Mengenalarm, ID am Quellprodukt).
- Bestellbestaetigung: Lieferzeit aus `_Lieferzeit` (der Server gibt `service.lieferzeit` des Quellprodukts mit).
  Versandbestaetigung und Mengenspalte brauchen nichts: Menge 1, Mass steht im Variantentitel.
- Flow "Zuschnitt-Bestellungen automatisch stornieren": greift nur bei der Gruppe "Zuschnitt von der Rolle". Stufe 1
  lehnt Produkte mit `custom.zuschnitt_von_rolle` ab (Rueckfall auf die alten Zeilen), eine Festpreis-Zeile traegt die
  Gruppe also nie. Vor Stufe 4 (Restrolle als Bundle) muss das Festpreis-Produkt die Tags `teppich-nach-mass` und
  `sonderposten` tragen und der Flow im Editor mit einer echten Bestellung geprueft werden.
- Mail-Vorlagen im Admin eingesetzt am 14.12.2026 (Bestellbestaetigung, Neue Bestellung): vorher per SHA-256 gleich
  `main`, nach Speichern und Neuladen gleich dieser Fassung.
- Offen: Ratgeber-Link der Bestellbestaetigung (liest die Produktart, das Festpreis-Produkt hat keine) und die
  Rohertrag-Auswertung `onlineshop-gewinn.mjs` (rechnet die Festpreis-Zeile je Stueck, nicht je m2).

### Aktionsende und Aufrufgrenze (2026-12-11)

- `npm run -s festpreis:neusetzen` (`-- --schreiben`): rechnet jede vorhandene Festpreis-Variante mit derselben
  Rechnung neu und setzt abweichende Preise (Aktionsbeginn, Aktionsende, neuer m2-Preis). Sonst behielte ein Teppich,
  der schon im Warenkorb liegt, den alten Preis. Loescht nichts; nicht mehr rechenbare Varianten werden nur gemeldet.
  Taeglicher Lauf 0:10 und 6:10 als Mac-Dienst (`operations/launchagents/net.teppich-paradies.festpreis.plist.vorlage`) und nach jedem
  Preislauf an Kettelteppichen von Hand. Belegt am echten Shop (nur lesend): 1 Produkt, 1 Variante, 0 abweichend.
- **Farbbild je Variante (Benutzer 2027-01-01):** Eine Festpreis-Variante ohne eigenes Bild zeigt im Warenkorb, in der
  Kasse und in der Bestellung das Produktbild, also die zuerst angefragte Farbe (676 von 1.139 Varianten am 01.01.2027).
  Der Dienst haengt deshalb beim Anlegen das Bild der Farbe an die Variante (`mediaId` der Quellvariante: dieselbe Datei,
  keine Kopie, nur `write_products`). Ein Bildfehler haelt den Kauf nie auf: Die Variante entsteht dann ohne Bild, und
  `festpreis:neusetzen` traegt es im naechsten Lauf nach. `-- --nur-bilder` laesst die Preise aus. **Nie einen Bildtext
  (`alt`) mitschicken:** Festpreis- und Quellprodukt teilen sich die Datei, der Hinweis "Beispielbild" am Original ginge
  verloren.
- Aufrufgrenze: 20 Anfragen je Minute und Besucher (IP), gezaehlt im Speicher der Worker-Instanz (`erlaubt` in
  `src/worker.mjs`). Darueber 429 `zu-viele-anfragen`, das Theme legt die bisherigen Zeilen an. **Nur eine schwache
  Bremse:** Cloudflare verteilt die Anfragen auf viele Instanzen (gemessen 11.12.2026: acht Anfragen in Folge, Zaehler
  1/2/1/1/1/3/1/1), jede zaehlt fuer sich. Aus demselben Grund liess die Rate-Limiting-Bindung (`[[ratelimits]]`,
  20 je 60 s) ueber 200 Anfragen einer IP durch und ist nicht eingebaut. Seit 14.12.2026 zusaetzlich die harte
  Grenze im Durable Object `Zaehler` (je IP 20/Minute und 200/Tag, ganzer Shop 3000/Tag; faellt er aus, wird abgelehnt).
  Belegt am Testdienst: 20 Anfragen in Folge 200, ab der 21. 429.
- Aufraeumen ungenutzter Varianten ist nicht gebaut: Loeschen braucht die eigene Freigabe des Inhabers.
