# Werbemessung Ende zu Ende – Befund 06.12.2026

Masterplan P0 „Werbung messen“, Werkbank w-111, w-502, w-503. Nur gelesen:
Google Ads per GAQL (Konto 334-557-2870), GA4 per Data API (Property
395238136), Shopify Admin API (Bestellungen, ShopifyQL), Live-Shop mit und
ohne Einwilligung. In Google Ads, GA4 und Shopify-Admin wurde nichts geändert.

## Ergebnis in einem Satz

Die Kette Anzeigenklick → Shop → GA4/Pixel → Google Ads funktioniert für
Besucher mit Einwilligung (Anfrage mit Klick-ID am 03.12. gezählt, Kauf mit
Wert am 30.11. gezählt); die drei Ausgangsbefunde waren veraltet oder
falsch gedeutet. Die eine echte Lücke ist die fehlende Einwilligung: ohne sie
sendet der Shop gar nichts an Google.

## Die drei Ausgangsbefunde

| Befund | Ursache (belegt) | Stand |
|---|---|---|
| 1. Nur die Markenkampagne hat Conversion-Wert | Die übrigen Käufe mit eigenem Anzeigenklick 26.11.–02.12. waren Musterbestellungen (0 €). Einziger Warenkauf mit eigenem Anzeigenklick: #1245, 654,81 €, Marke – in GA4 `purchase`, „Kauf Ware“ und „Google Shopping App Purchase“ mit demselben Wert. Davor am 22.11.: Teppich nach Maß 102 € (GA4) bzw. 526,93 € (App) mit Wert. | Messung richtig, kein Fehler |
| 2. `tp_lead_form_submit` (7898614231) zählt nie | Bis 02.12. gab es keine Anfrage über eine **eigene** Anzeige. Die Anfragen mit `google / cpc` kamen über die Kampagnen „Treppenverlegung“ (20.11., 2×) und „Teppich-Paradies Oranienburg GmbH“ (29.11., 4×) – beide nicht in unserem Konto (Liste `SELECT campaign.name FROM campaign`), also aus einem fremden Anzeigenkonto (Dienstleister). Solche Klicks kann unser Konto nie zählen. Die erste Anfrage über eine eigene Anzeige (03.12., „TP \| Search \| Teppichboden Produkte“) hat Ads gezählt: Import-Aktion 1 Conversion, „Kontaktformular“ (sekundär) ebenfalls 1. | Funktioniert seit Beginn; Sandbox-Vermutung widerlegt |
| 3. Herkunft bezahlter Klicks in Shopify kaputt | Konto-Suffix war 26.11.–03.12. auf `utm_term={keyword}` gekürzt (w-502). Seit 03.12. abends steht wieder das volle Suffix mit `utm_campaign={campaignid}`. Sitzungen mit `gad_campaignid`: 02.12. 0 mit `cpc`, 04.12. 45, 05.12. 78, 06.12. 56. Bestellung #1270 (05.12.) trägt `utm_campaign=24305735405`. | Behoben in Google Ads (03.12.) |

GA4 bestätigt die Klick-ID indirekt: Die Sitzungskampagne der Anfrage vom
03.12. heißt „TP | Search | Teppichboden Produkte“. Diesen Namen kennt GA4 nur
über die `gclid` und die Ads-Verknüpfung. Die Ereignisse aus dem Custom Pixel
landen also in derselben Sitzung wie der Anzeigenklick.

## Live-Shop (06.12., Hauptdesign `role: main`)

- **Ohne Einwilligung** (frischer Browser, Banner offen, Region DEBE): keine
  einzige Anfrage an Google oder Meta, kein gtag, keine Custom-Pixel-Rahmen;
  nur ein App-Pixel-Rahmen und `/api/collect` von Shopify. Das Feld Herkunft
  der Anfrage zeigt trotzdem „Google-Anzeige“ (Snippet `tp-herkunft`).
- **Mit Einwilligung** (Analyse und Marketing erlaubt): `gtag/js` für
  `G-3KKWHJHS0D` (Funnel-Pixel), `AW-10991759596` (Kauf Ware) und
  `GT-NBPR47T2` (Google-&-YouTube-App) laden; die Custom Pixel 332661070,
  333873486 und das Funnel-Pixel bekommen die Seitenadresse samt `gclid`.
- Nicht belegt: die einzelnen `collect`-Treffer (Chrome-Werkzeug blendet
  Abfrageteile aus; die Pixel senden aus Web-Workern). Beleg stattdessen über
  die gezählten Conversions oben. Kein Testkauf, keine Testanfrage.

## Die echte Lücke: Käufe ohne Einwilligung

Web-Warenkäufe 26.11.–06.12.: 16. Davon ohne jedes GA4-`purchase` und ohne
Besucherreise in Shopify (`customerJourneySummary.firstVisit = null`): 7
(#1236, #1243 924,15 €, #1257, #1258, #1262, #1268, #1269). Ob diese
Käufer abgelehnt haben, ist nicht beweisbar (siehe Gedächtnis
`ga4_luecke_consent_unbekannt`), das Muster passt aber: Ohne Einwilligung lädt
der Shop keine Google-Tags, auch keine einwilligungslosen Pings. Ob einer
dieser Käufe über eine Anzeige kam, kann niemand mehr feststellen.

Folge für Entscheidungen: Ads-Kaufwerte sind eine **Untergrenze**. Für die
Frage „lohnt sich Werbung“ zusätzlich Shopify-Sitzungen je `gad_campaignid`
(Regel `operations/lib/werbeherkunft.mjs`) und die Bestellungen mit
`utm_campaign=<Kampagnen-ID>` zählen.

Keine Korrektur auf Verdacht: Klick-IDs ohne Einwilligung zu speichern oder
an Bestellungen zu hängen, ist nicht erlaubt (Snippet `tp-herkunft` speichert
deshalb nur den Kanal).

## Kleinere Auffälligkeiten

- „Kauf Ware (GA4, ohne Muster)“ zählt Muster mit Wert 0 (GA4-`purchase` kommt
  auch für Muster). Sekundär, beeinflusst nichts.
- „Kauf Ware“ (7918338665) ist inzwischen primär, „Google Shopping App
  Purchase“ sekundär (GAQL 06.12., Umstellung zwischen 01.12. und 05.12.).
  Das entspricht Option B aus w-503.
- `tp_lead_form_submit` hat in Ads Standardwert 1 €; Anfragen haben keinen
  Geldwert. Für die Auswertung Anzahl lesen, nicht Wert.

## Nachprüfung

10.12.2026 (lesend): Anfragen und Käufe mit eigener Kampagne in GA4 gegen
Ads; Anteil Sitzungen mit `gad_campaignid` und `utm_medium=cpc` (Ziel: über
85 %); zweiter Warenkauf mit Wert in „Kauf Ware“.
