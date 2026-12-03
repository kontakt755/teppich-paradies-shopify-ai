# AB und Lieferschein gegen Bestellung pruefen, Liefertermin vorschlagen – Machbarkeit (w-505)

Stand 03.12.2026, nur lesend geprueft. Umsetzung erst nach dem Probebetrieb des
Rechnungspruefers (w-414, Auswertung 22.12.2026), weil beide denselben AB-Leser brauchen.

## Was es schon gibt

- **Belege:** `$TP_PRIVAT_DIR/lieferbelege/belege.json` (Mac-Dienst, `operations/scripts/lieferbelege.mjs`).
  Seit 01.10.: 205 AB, 50 Lieferscheine, 120 Avis; 189 der AB mit PDF.
- **Zuordnung zur Shop-Bestellung:** `ordneZu` / `abgleich` in `docs/ai-dashboard/lib/lieferbelege.mjs`
  (sicher nur mit `#Bestellnummer` im Betreff, sonst Vorschlag mit einem Klick).
  Bei den AB seit 01.10.: 25 mit Nummer im Betreff, 80 nur Kommission (Kundenname),
  79 nur Lieferanten-Belegnummer, 21 ohne Anhaltspunkt. Bisher 2 AB von Hand bestaetigt.
- **AB-Pruefung an der Position:** `beschaffung.ab` mit Pruefpunkten Menge/Masse/Lieferweg/Zuschlaege
  (`AB_PRUEFPUNKTE`), Hinweis `ab_pruefen` im Control Center. Liefertermin von Hand ueber
  `bestaetigeBeschaffung` (`operations/lib/beschaffung.mjs`). Stand: 70 bestellte Positionen ohne AB-Vermerk
  und ohne Termin, 2 mit Termin, 0 mit AB-Vermerk – die Handpruefung wird praktisch nicht genutzt.
- **Positionen aus PDF:** `preiseAusText` (nur Layout Lieferant C, 7 AB gelesen, 61 „anderes Format“) und die
  strengen Leser des Rechnungspruefers (`operations/lib/rechnung-layouts.mjs`, `positionenAusText`).

## Was fehlt

1. **Positionen der AB fuer alle grossen Lieferanten.** 19 Absender-Domains, die fuenf groessten haben
   147 von 205 AB. Die Rechnungs-Layouts decken dieselben Lieferanten teilweise ab; AB-Layouts sind oft
   anders (kein Rechnungsbetrag, dafuer Liefertermin/KW-Spalte).
2. **Liefertermin aus der AB.** Steht nur bei 4 von 203 AB im Mailtext, sonst im PDF
   („Liefertermin“, „KW 51“, „voraussichtlich“). Braucht einen Leser je Layout; KW → Montag der Woche.
3. **Abgleich Position ↔ Bestellposition.** Bestellpositionen tragen `einkauf.*` (Artikel-/Farbnummer) –
   Vergleich ueber Artikelnummer, sonst ueber Menge in Verkaufseinheit (m², lfm, Stueck).
4. **Zuordnung ohne Bestellnummer.** 100 AB nur ueber Kommission/Belegnummer: bleibt Vorschlag mit
   einem Klick, nie automatisch.

## Vorschlag Umsetzung (nach 22.12.)

1. `operations/lib/ab-lesen.mjs`: je Layout `{ positionen, liefertermin, belegnummer }`, strenge Leser wie
   beim Rechnungspruefer – was nicht sicher passt, ist „nicht lesbar“. Start mit den fuenf groessten Absendern.
2. Mac-Dienst (Lauf der Lieferbelege) legt das Ergebnis am Beleg ab (`b.abLesung`), PDF-Text wird nicht gespeichert.
3. Reine Funktion `abVorschlag(beleg, positionen)` in `docs/ai-dashboard/lib/lieferbelege.mjs`: je Position
   „passt“ / „Menge weicht ab“ / „fehlt in AB“ / „nicht in Bestellung“ und vorgeschlagener Liefertermin.
4. Control Center (Skill `control-center`): beim Hinweis `ab_pruefen` die Vorschlaege anzeigen; ein Klick
   uebernimmt Pruefpunkte und Termin ueber die vorhandenen Wege. Nie automatisch buchen, nie Mails.
5. Messlatte nach vier Wochen: Anteil lesbarer AB, falsche Vorschlaege = 0.

Aufwand: M (Leser je Layout der groesste Teil). Lieferantennamen nur privat.
