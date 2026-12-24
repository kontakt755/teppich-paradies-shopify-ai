# Negative Keywords, Optimierungszyklus 16.10.2026

Google-Ads-Konto (Kontonummer privat), Zeitraum 01.–15.10.2026 (Oberfläche, Standardzeitraum
„Letzte 30 Tage“ = 16.09.–15.10.; vor dem 01.10. lief keine Ausgabe).
Regel aus dem Auftrag: nur klar unpassende Suchbegriffe mit Kosten ≥ 1 € und 0 Conversions,
Phrase Match auf Kampagnenebene. Vorher gelesen: `google_ads_ausschluss_entscheidungen`
(Marken „tarkett“, „teppichscheune“, „knutzen“, „vorwerk“ bleiben drin).

## Ausgangslage

- Mehrere tausend Suchbegriffe (Such- und Shopping-Kampagnen), 0 Conversions.
- Nur **31 Suchbegriffe** kosten ≥ 1 €. Der Rest sind Einzelklicks unter 1 €; Beträge stehen
  nur in der privaten Ablage.
- Bereits vorhanden: Liste „TP Ausschluss: Fachfremd/Jobs/Baumarkt/Wettbewerb“ (74 Begriffe,
  an 6 Kampagnen), „TP Negative Produkte“ (24, 2 Kampagnen), „Temporaer: Laminat/Parkett“
  (13, 4 Kampagnen).

## Prüfung der 31 Begriffe ≥ 1 €

| Thema | Begriffe | Entscheidung |
|---|---|---|
| Passend, im Sortiment | vorwerk teppich, vorwerk teppichboden, vinylboden, linoleum boden, laminat, teppichboden meterware, teppichboden, fischgräten vinyl, teppichboden kaufen, auslegware kaufen, bodenbelag, pvc bodenbelag, vinylboden buche, fußboden fliesen holzoptik, kinderzimmer teppich meterware, teppich wohnzimmer, dicker pvc bodenbelag, eichenparkett fischgrät, teppichboden beige, kräuselvelours teppich meterware, parkett, fischgrät eiche, vinyl selbstklebend | **nicht ausschließen** (Produkt ist da, es fehlt der Kauf, nicht der Begriff) |
| Bereits durch Liste „TP Ausschluss“ abgedeckt | teppich für boote (Phrase „boot“, „boote“), ttm teppich meterware (Phrase „ttm“), fußboden trends 2026 (Phrase „trends“), fischgrätparkett (Status „Ausgeschlossen“) | nichts anlegen; die Klicks stammen sehr wahrscheinlich aus der Zeit vor dem jeweiligen Eintrag. Beim nächsten Zyklus prüfen, ob sie wieder auftauchen |
| Fremdsprachig / unpassend | **parchet premium** (Shopping Laminat & Parkett; rumänisch für Parkett) | **anlegen** |

## Zu setzen

| Kampagne | Keyword | Match |
|---|---|---|
| TP \| Shopping \| Laminat & Parkett | parchet | Phrase |

Die Liste ist bewusst kurz: Es gibt kein Muster aus Jobs, DIY, Reparatur oder Fremdmarken,
das sich mit den vorhandenen Listen nicht schon abdeckt. Das Geld geht nicht an falsche
Suchbegriffe verloren; Ursachen und Empfehlungen: `optimierung-2026-10-16.md`.

## Grenzfälle (nicht angelegt, nur Vorschlag)

- **„fußboden fliesen holzoptik“** (Shopping Vinyl): Absicht kann Fliese statt Vinyl sein.
  Erst beobachten.
- **Verlegeservice-Suchen** (Teppichboden/Vinyl verlegen lassen): gehören zu 11880, es gab
  im Zeitraum keinen Treffer, nichts zu tun.
- **„vorwerk …“**: bleibt drin (Inhaberentscheidung, lokale Anfragen).

## Gegenprobe nach dem Schreiben

Gesetzt am 16.10.2026 in der Oberfläche (Auszuschließende Keywords, Ebene Kampagne).
Nach Neuladen: 71 statt 70 Einträge, Zeile `"parchet"`, Kampagne
TP | Shopping | Laminat & Parkett, Ebene Kampagne, Passende Wortgruppe. Gegenprobe per
Oberfläche, weil die API-Werkzeuge (HYPD, Ryze) ohne Plan nicht lesen.
