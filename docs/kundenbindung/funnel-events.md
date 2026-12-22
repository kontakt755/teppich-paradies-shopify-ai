# Funnel-Ereignisse messen

Stand 2026-09-21. Ergaenzt `../analyse/service-funnel-events.md` (Lead-Ereignisse
`tp_lead_*`) um den Rest des Kauftrichters: Farbwahl, Konfiguration, Muster,
Warenkorb, Rabattcode, Newsletter, Ratgeber. Implementiert in
`snippets/tp-funnel-events.liquid`, eingebunden in `layout/theme.liquid` direkt
nach `tp-lead-events`. Gleiches Muster: `publish(name, payload)` an
`window.Shopify.analytics.publish` (Kundenereignisse) und zusaetzlich
`window.dataLayer.push`, falls ein Tag Manager laeuft. Keine personenbezogenen
Daten, keine Formularinhalte, kein Rabattcode-Wert.

## Der Trichter

```
Besuch -> Produkt angesehen -> Farbe gewaehlt -> Masse eingegeben
       -> Muster / Beratung  ODER  Warenkorb -> Checkout -> Kauf
```

| Schritt | Ereignis | Quelle |
|---|---|---|
| Besuch | `page_viewed` | Shopify Standard |
| Produkt angesehen | `product_viewed` | Shopify Standard |
| Farbe gewaehlt | `tp_farbe_gewaehlt` | dieses Snippet |
| Masse eingegeben | `tp_masse_eingegeben` | dieses Snippet |
| Maß gültig, Preis gesehen | `tp_mass_gueltig`, `tp_endpreis_sichtbar` | dieses Snippet, nur Kettelteppich und Rollenware |
| Muster | `tp_muster_cta_klick`, `tp_muster_seite_geoeffnet`, `tp_muster_farbkarte_gewaehlt`, `tp_muster_absenden_klick`, `tp_muster_absenden_scheitert`, `tp_muster_im_warenkorb` | dieses Snippet (Musterweg, siehe unten) |
| Boden-Finder (Einstieg vor dem Produkt) | `tp_finder_start`, `tp_finder_ergebnis`, `tp_finder_anfrage` | `assets/tp-boden-finder.js` |
| Beratung | `tp_lead_call`, `tp_lead_whatsapp`, `tp_lead_mail`, `tp_lead_contact_click`, `tp_lead_form_submit` | `tp-lead-events.liquid` |
| Warenkorb | `product_added_to_cart` (Shopify Standard) + `tp_in_den_warenkorb_konfiguriert` | Shopify Standard + dieses Snippet |
| Warenkorb-Pflege | `tp_warenkorb_ansicht` | Aufruf von `/cart` oder Oeffnen des Warenkorb-Drawers (`dialog:open`, Capture-Phase), nur bei nicht leerem Warenkorb | `page`, `korb` (`muster`\|`mass`\|`boden`\|`teppich`\|`zubehoer`\|`misch`, aus dem Produkttyp; `Service` zaehlt nicht), `zeilen`, `ort` (`seite`\|`drawer`) | Warenkorb (#2996) |
| `tp_kasse_klick` | Klick auf „Zur Kasse“ (`button[name=checkout]`) in Seite oder Drawer | `page`, `korb`, `zeilen` (Stand der letzten Ansicht, sonst leer), `ort` | Warenkorb -> Checkout (#2996); Vergleich mit `begin_checkout` zeigt Klicks, die die Kasse nicht erreichen |
| `tp_rabattcode_eingegeben` | dieses Snippet |
| Checkout | `checkout_started` | Shopify Standard |
| Kauf | `checkout_completed` | Shopify Standard |
| Newsletter (parallel, kein Kaufschritt) | `tp_newsletter_anmeldung_abgeschickt`, `tp_newsletter_anmeldung_erfolg` | dieses Snippet |
| Ratgeber (Einstieg vor dem Produkt) | `tp_ratgeber_cta_klick` | dieses Snippet |
| Bodenwissen (Einstieg vor dem Produkt) | `tp_bodenwissen_problem_gewaehlt`, `tp_bodenwissen_lexikon`, `tp_bodenwissen_rechner` | dieses Snippet |
| Bodenwissen-Suche | `tp_bodenwissen_suche`, `tp_bodenwissen_suche_leer` | `assets/tp-bodenwissen-suche.js` |
| Ratgeber-Heft (Lesen im Heft der Uebersicht) | `tp_ratgeber_heft_seite` | `assets/tp-magazin-heft.js` |

## Ereignisse

| Ereignis | Ausloeser | Payload | Trichter-Schritt |
|---|---|---|---|
| `tp_farbe_gewaehlt` | `tp:farbe-wechsel` (color-swatch-picker.liquid), nativer Variantenwaehler bei Optionsname Farbe/Dekor/Color (deckt auch die Leisten-Farbwahl ab) | `page`, `product_handle`, `variant_id` | Farbe gewaehlt |
| `tp_masse_eingegeben` | erste gueltige Eingabe (`change`) je Rechner und Seitenaufruf | `page`, `product_handle`, `rechner` (rollware\|paket\|wunschmass\|einfassung\|zubehoer) | Masse eingegeben |
| `tp_mass_gueltig` | Eigene Eingabe am Maß (Felder, Größenvorschlag, Raummaß-Helfer), danach zeigt der Rechner einen Preis; Vorbelegung und Maß aus der Adresse allein zählen nicht. Einmal je Rechner und Seitenaufruf | `page`, `product_handle`, `rechner` (einfassung\|rollware) | Maß gültig (#2996) |
| `tp_endpreis_sichtbar` | Wie oben, und die Mitte des Preises im Rechner liegt unverdeckt im Fenster (geprüft nach 800 ms Ruhe). Der Preis in der Kaufleiste zählt nicht. Einmal je Rechner und Seitenaufruf | wie oben, keine Maße oder Beträge | Preis gesehen (#2996) |
| `tp_muster_cta_klick` | Klick auf einen Link zu `/pages/muster`, den Muster-Knopf (`tp-muster-cta.liquid`) oder den Muster-Link im Rollenware-Rechner (`data-muster-link`) | `page`, `product_handle`, `ort` (`leiste` = Knopf „Muster“ in der Kaufleiste unten, sonst `seite`), `lager_hinweis` (true = Zeile „Muster dieser Farbe auf Lager“ war beim Klick sichtbar) | Muster |
| `tp_muster_lager_ansicht` | Die Zeile „Muster dieser Farbe auf Lager“ wird zu mind. 60 % sichtbar, einmal je Seitenaufruf (Issue 3219, Messung in 2071) | `product_handle` | Muster |
| `tp_muster_im_warenkorb` | erfolgreiches `/cart/add.js` im Musterkonfigurator (`tp:muster-warenkorb`), Uebergabe per sessionStorage an `/cart`, nur mit Analyse-Einwilligung (siehe Risiken) | `page`, `anzahl` (hinzugefuegte Farben) | Muster |
| `tp_muster_seite_geoeffnet` | Aufruf der Musterseite (`[data-tp-sample-checkout]`), einmal je Seitenaufruf, nur mit Analyse-Einwilligung | `page`, `herkunft` (`direkt`\|`extern`\|`startseite`\|`produktseite`\|`kategorie`\|`warenkorb`\|`muster`\|`sonstige`, nur ein Wort aus dem Referrer-Pfad), `product_handle` (aus `?produkt=`, fehlt ohne gueltigen Wert) | Muster (Musterweg, Dez. 2026) |
| `tp_muster_farbkarte_gewaehlt` | Farbkarte auf der Musterseite angetippt und dadurch gewaehlt (`tp:muster-farbkarte`); Abwahl und Vorauswahl aus `?farbe=` zaehlen nicht | `page`, `product_handle`, `position` (Nummer der Karte, ab 1), `anzahl_ausgewaehlt` (nach der Wahl) | Muster |
| `tp_muster_absenden_klick` | Absenden-Knopf mit mindestens einer Farbe (`tp:muster-absenden`), vor dem Pruefen des Warenkorbs | `page`, `product_handle`, `anzahl_muster` | Muster |
| `tp_muster_absenden_scheitert` | Absenden scheitert oder die Grenze greift (`tp:muster-scheitert`) | `page`, `product_handle`, `grund` (`grenze`\|`fehler`\|`sonstiges`), `stelle` (`absenden`\|`karte`), `anzahl_muster` | Muster |
| `tp_finder_start` | Boden-Finder gestartet (`melden()` in `assets/tp-boden-finder.js`) | `page`, `art` | Finder (seit 17.12.2026 im Pixel, vorher in GA4 nie angekommen) |
| `tp_finder_ergebnis` | Ergebnisliste des Finders gezeigt | `page`, `art`, `farbe`, `optik`, `budget_modus`, `raum_angabe`, `treffer`, `gezeigt` (Filterwahlen, kein Freitext) | Finder |
| `tp_finder_anfrage` | Beratungsanfrage des Finders abgeschickt (nur Wahlen, keine Formularinhalte) | `page`, `art`, `weg`, `herkunft` | Finder |
| `tp_in_den_warenkorb_konfiguriert` | erfolgreicher Warenkorbzugang eines Rechners auf einer Produktseite (`tp:rechner-warenkorb` aus laengen inkl. Laeufer, einfassung, rollware, paket, wunschmass; zubehoer: `cart:update` des Theme-Formulars mit eingetragener Variante und Menge) | `page`, `product_handle`, `rechner` (laengen\|einfassung\|rollware\|paket\|wunschmass\|zubehoer) | Warenkorb (Zusatzkontext) |
| `tp_rabattcode_eingegeben` | `submit` auf dem Rabattcode-Formular im Warenkorb | `page`, `erfolg` (true\|false\|unknown) | Warenkorb-Pflege |
| `tp_newsletter_anmeldung_abgeschickt` | `submit` auf `form[data-tp-newsletter-form]` | `page`, `quelle` (`data-tp-newsletter-quelle`) | Newsletter |
| `tp_newsletter_anmeldung_erfolg` | Seitenaufruf mit `[data-tp-newsletter-erfolg]` oder `?customer_posted=true` | `page` | Newsletter |
| `tp_ratgeber_cta_klick` | Klick auf einen Link innerhalb `[data-tp-rg-cta]` | `page`, `ziel` (Pfad ohne Query), `cta_typ` (Wert von `data-tp-rg-cta`), `ort` (`oben` = Kaufbox nach der Kurzantwort, `unten` = „Passend dazu“, `heft` = im Heft der Ratgeber-Uebersicht; dort auch `cta_typ` `beitrag` = Link zur ganzen Artikelseite) | Ratgeber |
| `tp_ratgeber_heft_seite` | Heftseite aufgeschlagen (Klick im Verzeichnis, Blaettern, Zurueck/Vorwaerts) in `assets/tp-magazin-heft.js`; ersetzt den Seitenaufruf, den das Heft nicht ausloest. `dataLayer` nur mit Analyse-Einwilligung | `page`, `ziel` (Pfad des Artikels), `seite` (Seitenzahl im Heft) | Ratgeber |
| `tp_bodenwissen_problem_gewaehlt` | Klick auf `.tp-bp__link` im Problem-Finder | `page`, `belag`, `symptom`, `ziel` | Ratgeber |
| `tp_bodenwissen_lexikon` | Aufklappen eines Fachbegriffs (`summary` ueber `[data-tp-bw-lexikon]`) oder Sprung in der Lexikon-Navigation | `page`, `begriff`, `von` (`produkt`\|`ratgeber`\|`lexikon`) | Ratgeber |
| `tp_bodenwissen_rechner` | erster Klick auf `[data-berechnen]` im Bedarfsrechner, einmal je Seitenaufruf | `page`, `rechner` | Ratgeber |

`tp_haupt_in_warenkorb` (Custom Pixel, aus `product_added_to_cart`): zaehlt nur die Hauptposition, ohne Muster und ohne Produkttyp `Service` (Kettelservice, Formzuschlag, Wunschmass-Pauschale, Laeufer-Einfassung), ohne Menge; fuer Quoten statt dem `add_to_cart` der Google-App (zaehlt je Zeile, Menge in cm).

Alle `tp_`-Ereignisse tragen `intern: '1'`, wenn das Geraet einmal `?tp_intern=1` aufgerufen hat
(eigene Testsitzungen, #3009; `?tp_intern=0` hebt es auf). In GA4 danach filtern.
Die Seite meldet dazu `tp_intern_sitzung` (`wert` 1/0); das Custom Pixel merkt es sich und setzt `intern` auf
`tp_bestellung_typ` und `sample_order`. add_to_cart, begin_checkout und purchase kommen von der
Google-&-YouTube-App und tragen es nicht: Testkauf = `tp_bestellung_typ` mit `intern` 1, gleiche `transaction_id`.

## Musterweg: vier Ereignisse (Dezember 2026)

Zwischen dem Klick auf „Muster“ und `tp_muster_im_warenkorb` gab es nur `page_view`;
ohne Zwischenschritte war nicht zu erklaeren, wo Handy-Kunden im Musterweg abspringen
(52 % gegen 89 % haengt am falschen Nenner). Neu, in dieser Reihenfolge:

1. `tp_muster_seite_geoeffnet` - Musterseite offen, mit `herkunft` und `product_handle`.
2. `tp_muster_farbkarte_gewaehlt` - eine Farbe gewaehlt (`position`, `anzahl_ausgewaehlt`).
3. `tp_muster_absenden_klick` - Absenden gedrueckt (`anzahl_muster`).
4. `tp_muster_absenden_scheitert` - Absenden gescheitert oder Grenze erreicht (`grund`: `grenze` = Grenze der Musterzahl, `fehler` = Warenkorb-Zugang abgelehnt oder Netzwerkfehler, `sonstiges` = z. B. Farbe liegt inzwischen schon im Warenkorb; `stelle`: `karte` = Tipp auf eine wegen der Grenze gesperrte Karte, einmal je Seitenaufruf; `absenden` = beim Absenden).

Aufbau: `assets/tp-sample-checkout.js` meldet nur per `document.dispatchEvent` (`tp:muster-farbkarte`,
`tp:muster-absenden`, `tp:muster-scheitert`), jeder Aufruf in `try/catch`; das Absenden
wird nie verzoegert oder blockiert. `snippets/tp-funnel-events.liquid` hoert zu, uebernimmt
nur Felder einer festen Liste in festen Formen (Handle `[a-z0-9-]`, ganze Zahl bis 999,
Aufzaehlung) und sendet mit der bestehenden `publish`-Funktion. **Strenger als die uebrigen
Ereignisse:** gesendet wird nur, wenn `Shopify.customerPrivacy.analyticsProcessingAllowed()`
im Moment des Ereignisses „ja“ sagt; ohne Einwilligung geht weder an
`Shopify.analytics.publish` noch an `dataLayer` etwas. Keine neuen Cookies oder
Speicherwerte. Kein Personenbezug: kein Referrer-Volltext (nur das Wort `herkunft`), kein
Farbname, keine E-Mail, Adresse oder Name. Test: `qa/tests/tp-funnel-musterweg.test.mjs`.

**Zahlen vor dem 17.12.2026 sind nicht vergleichbar:** Die vier Ereignisse gibt es erst ab
dem Livegang; fuer die Zeit davor existiert nur `page_view`. Der Nenner „Musterseite
geoeffnet“ gilt nur fuer Kunden mit Analyse-Einwilligung, `page_view` in GA4 zaehlt
dagegen auch ohne (Consent Mode). Beide Zahlen deshalb nie unmittelbar teilen; Vergleiche
innerhalb der neuen Ereignisse (Seite geoeffnet -> Farbkarte -> Absenden -> im Warenkorb)
sind sauber. Ein erneutes Laden der Seite (auch das automatische Neuladen beim Zurueck
aus dem Browser-Cache) zaehlt als neuer Aufruf.

**GA4 (Hinweis, Einrichtung macht jemand anders):** Das Pixel reicht `customData`
komplett weiter. Damit die Werte in Berichten und Trichtern erscheinen, muessen sie in GA4
als benutzerdefinierte Dimensionen (Bereich Ereignis) angelegt werden: `herkunft`,
`product_handle`, `grund`, `stelle`; dazu aus bestehenden Ereignissen `quelle` (Newsletter),
`rechner`, `ort`. Zahlen (`position`, `anzahl_ausgewaehlt`, `anzahl_muster`, Finder:
`treffer`, `gezeigt`) als benutzerdefinierte Messwerte. Das Custom Pixel im Admin muss
mit dem Inhalt von `domains/marketing/tp-funnel-pixel.js` neu gespeichert werden, sonst
kommen die Ereignisse nicht in GA4 an.

## Boden-Finder: drei Ereignisse im Pixel (Dezember 2026)

`assets/tp-boden-finder.js` (`melden()`) sendet `tp_finder_start`, `tp_finder_ergebnis` und
`tp_finder_anfrage` schon laenger, sie standen aber nicht in der Liste `themeEvents` des
Pixels - in GA4 gab es 0 Zeilen (Oktober bis Dezember). Seit der Aufnahme in
`domains/marketing/tp-funnel-pixel.js` kommen sie an; **Zahlen davor existieren nicht.**
Parameter sind ausschliesslich Filterwahlen: `art`, `farbe`, `optik`, `budget_modus`
(`qm`\|`ohne`), `raum_angabe` (`masse`\|`flaeche`\|`keine`), `treffer`, `gezeigt`, `weg`,
`herkunft`; kein Freitext, kein Personenbezug (nicht die Formularfelder der Anfrage). Der
Finder sendet unveraendert ohne eigene Einwilligungspruefung; die Datenschutz-Einstellung
des Pixels entscheidet.

## Custom Pixel (fertig zum Einfuegen)

> **Stand 28.10.:** Dieses Pixel ist nicht angelegt. Live laeuft „TP Funnel und
> Musterbestellung“ aus `domains/marketing/tracking-pixel-vorlage.md`; es reicht
> `customData` komplett weiter. Dort fehlte `tp_ratgeber_cta_klick` (Nachtrag
> 28.10. in jener Datei) - massgeblich fuer Aenderungen ist jene Vorlage.

Einstellungen -> Kundenereignisse -> Custom Pixel hinzufuegen, Name
„TP Funnel-Ereignisse", Datenschutz: Analytics (plus Marketing, falls die
Farb-/Rechner-Ereignisse auch fuer Werbezielgruppen genutzt werden sollen).
Der Versand haengt allein an der Datenschutz-Einstellung dieses Pixels - kein
zusaetzlicher Consent-Code noetig.

```js
// GA4-Mess-ID aus GA4 -> Datenstreams
const GA4_ID = 'G-XXXXXXXXXX';

const script = document.createElement('script');
script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA4_ID;
script.async = true;
document.head.appendChild(script);
window.dataLayer = window.dataLayer || [];
function gtag() { window.dataLayer.push(arguments); }
gtag('js', new Date());
gtag('config', GA4_ID, { send_page_view: false });

// tp_* Ereignisse dieses Pakets, 1:1 an GA4 weitergereicht.
const events = [
  'tp_farbe_gewaehlt', 'tp_masse_eingegeben', 'tp_muster_cta_klick',
  'tp_muster_im_warenkorb', 'tp_in_den_warenkorb_konfiguriert',
  'tp_rabattcode_eingegeben', 'tp_newsletter_anmeldung_abgeschickt',
  'tp_newsletter_anmeldung_erfolg', 'tp_ratgeber_cta_klick',
];
events.forEach((name) => {
  analytics.subscribe(name, (event) => {
    const d = event.customData || {};
    gtag('event', name, {
      page_path: d.page, product_handle: d.product_handle, variant_id: d.variant_id,
      rechner: d.rechner, erfolg: d.erfolg, quelle: d.quelle, ziel: d.ziel,
      cta_typ: d.cta_typ, anzahl: d.anzahl, ort: d.ort,
    });
  });
});

// Shopify-Standardereignisse fuer denselben Trichter, unveraendert weitergereicht.
['product_viewed', 'product_added_to_cart', 'checkout_started', 'checkout_completed'].forEach((name) => {
  analytics.subscribe(name, (event) => {
    gtag('event', name, { page_path: event.context.document.location.pathname });
  });
});
```

Danach in GA4 testen: Farbe waehlen, Rechner ausfuellen, ein Muster in den
Warenkorb legen - GA4 Echtzeit muss die passenden Ereignisse zeigen, bevor
Berichte/Zielgruppen darauf aufgebaut werden.

## Welche Frage beantwortet welches Ereignis

| Frage des Inhabers | Ereignis/Bericht |
|---|---|
| Wo brechen Kunden ab? | Trichter `product_viewed` -> `tp_farbe_gewaehlt` -> `tp_masse_eingegeben` -> `product_added_to_cart` -> `checkout_started` -> `checkout_completed` als Explorationsbericht in GA4 |
| Welche Farben fuehren zu Musterbestellungen? | `tp_farbe_gewaehlt` (Segment) verglichen mit `tp_muster_cta_klick`/`tp_muster_im_warenkorb` auf denselben `product_handle` |
| Welcher Rechner wird begonnen, aber nicht gekauft? | `tp_masse_eingegeben` nach `rechner` ohne folgendes `tp_in_den_warenkorb_konfiguriert` |
| Verhindert ein Rabattcode-Fehler den Kauf? | `tp_rabattcode_eingegeben` mit `erfolg:false`, zeitlich vor Warenkorb-Abbruch |
| Bringt der Ratgeber Kaeufe? | `tp_ratgeber_cta_klick` als Startpunkt einer Sitzung, GA4-Attribution auf `checkout_completed` |
| Welche Kampagne erzeugt Umsatz? | GA4-Kampagnenzuordnung (UTM) auf `checkout_completed`, kein eigenes Ereignis noetig |
| Wirkt der Newsletter? | `tp_newsletter_anmeldung_erfolg` als Segmentstart, GA4-Kohorte gegen spaetere `checkout_completed` |

## Risiken

- **`wunschmass` (und `paket` ohne Drawer) wechselt direkt nach dem Ereignis die
  Seite.** Das Ereignis wird vorher gesendet; ob der Pixel es dann noch
  abschickt, ist im Browser nicht belegt.
- **`tp_muster_im_warenkorb` hat kein natives Bestaetigungs-Ereignis.**
  `assets/tp-sample-checkout.js` fuegt per eigenem `fetch` hinzu und navigiert
  bei Erfolg sofort per `window.location.href` weg, ohne `cart:update` zu
  feuern. Deshalb meldet es erst nach erfolgreicher Antwort, unmittelbar vor dem
  Seitenwechsel, synchron `tp:muster-warenkorb` mit der Zahl der hinzugefuegten
  Farben. Das Snippet schreibt daraufhin den Merker in `sessionStorage`
  (Schluessel `tpFunnelMusterPending`, Altersgrenze 20 s ab Erfolg) und liest ihn
  auf der naechsten Seite. Ablehnung oder Netzwerkfehler erzeugen keinen Merker.
  Faellt aus, wenn der Kunde den Tab schliesst, bevor der Warenkorb geladen ist.
  **Seit 2026-12-14** (vorher wurde schon beim Klick gemerkt, ein abgelehnter
  Zugang konnte beim naechsten Warenkorbbesuch zaehlen): Gezaehlt wird nur ein
  Merker mit `ok: 1`, alte Klick-Merker werden verworfen. Test:
  `qa/tests/tp-funnel-muster.test.mjs`. Zahlen davor und danach nicht direkt
  vergleichen.
  **Zwei Sicherungen seit 2026-09-21:** (1) Der Merker wird nur mit
  Analyse-Einwilligung geschrieben und gelesen
  (`Shopify.customerPrivacy.analyticsProcessingAllowed()`) - Speichern auf dem
  Geraet zu Messzwecken braucht sie. Die API ist auf den Seiten nicht von selbst
  vorhanden (gemessen), das Snippet laedt sie wie `sections/google.liquid` ueber
  `Shopify.loadFeatures` nach; ohne API gilt "nein". Wer nicht einwilligt,
  erzeugt dieses eine Ereignis nicht - alle anderen Ereignisse speichern nichts
  und sind davon unberuehrt. (2) Das Ereignis zaehlt nur auf `/cart`, wohin
  `tp-sample-checkout.js` nach Erfolg leitet. Ein Merker, der auf einer anderen
  Seite gefunden wird, wird verworfen, ohne zu melden.
  Beleg: Puppeteer mit injiziertem Skript, drei Faelle (ohne Einwilligung, mit
  Einwilligung, Merker ausserhalb des Warenkorbs).
- **`origin/feature/pdp-kompakt` (Rollenware-Neugestaltung, #420) laeuft
  parallel.** Gewaehlte Selektoren gegen diesen Branch geprueft:
  `data-length-input`, `data-wunsch-input`, `.tp-kaufweg`, `data-add-to-cart`
  und `tp:farbe-wechsel` bleiben dort unveraendert (nur cm/m-Umschalter und
  Farb-Dropdown-Optik kamen hinzu). Benennt ein spaeterer Merge diese
  Attribute um, fallen `tp_masse_eingegeben`/`tp_farbe_gewaehlt` fuer
  Rollenware still aus - `npm run liquid:guard` faengt das nicht ab.
- **`tp_farbe_gewaehlt` beim nativen Variantenwaehler ist eine Naeherung.**
  Ein `change` auf einem Farbe/Dekor/Color-Feld merkt ein 2-s-Fenster; das
  naechste `variant:update` darin liefert die Varianten-ID. Wechselt der
  Kunde in diesen 2 s blitzschnell noch eine zweite Option (z. B. Groesse),
  kann das faelschlich als Farbwechsel zaehlen - seltener Randfall.
- **`tp_newsletter_anmeldung_*` und `tp_ratgeber_cta_klick` haengen an
  Attributen aus zwei parallel laufenden Sitzungen**
  (`data-tp-newsletter-form/-quelle/-erfolg`, `data-tp-rg-cta`). Fehlen sie im
  Markup, bleiben die Ereignisse aus - keine Daten, bis sie gesetzt sind.
- **`tp_rabattcode_eingegeben` mit `erfolg:'unknown'`** entsteht, wenn nach
  1,5 s weder `discount:update` noch eine sichtbare Fehlermeldung vorliegt
  (z. B. sehr langsames Netz). Haeuft sich das, Timeout pruefen statt das
  Ereignis zu verwerfen.
