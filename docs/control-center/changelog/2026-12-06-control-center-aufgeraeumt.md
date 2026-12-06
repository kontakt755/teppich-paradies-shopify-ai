## 2026-12-06 · Control Center aufgeräumt: Bestellungen, Musterlager, Lexikon, Packstation (#2717)

- **Geändert:** Auftrag des Inhabers „zu unübersichtlich – alles durchgehen, was wir oft benutzen“. Grundlage: Screenshots
  aller Ansichten mit Datenkopie, Zweitmeinung Codex (Code), Drittmeinung Gemini (Plan).
  - **Überall:** Knöpfe, die eine Seite öffnen (`<a class="btn">`), tragen die Knopffarbe statt Link-Blau (vorher an acht
    Stellen einzeln nachgezogen). Musterlager steht für Mitarbeiter wieder direkt im Menü. „Muster bestellen“ bleibt beim
    Filterwechsel markiert.
  - **Heute:** „bezahlt“ steht nicht mehr in jeder Warenzeile, nur eine Abweichung in Bernstein. Der eingeklappte Bereich
    heißt „Automatik und Datenstand“ (vorher „Weiteres: …“, leicht mit „Weitere Bereiche“ zu verwechseln).
  - **Bestellungen:** Aufgeklappte Details stehen im Rahmen ihrer Karte. Ein nächster Schritt: die Statusknöpfe (Bestellt,
    Geliefert an uns, An Kunden raus…, Kunde fertig…) liegen eingeklappt unter „Stand von Hand setzen …“. Die Zahl
    „Kontrolle nötig“ steht nur noch am Filter (gelber Kasten weg). Waren/Muster als Segmentschalter, getrennt von den
    Status-Chips. „Musteraufkleber ansehen“ nur in den Details. „Wartet auf Lieferant“ zeigt 8 Zeilen, Rest eingeklappt.
    Am Handy zwei Zeilen Artikeltext.
  - **Musterlager:** Suche „Wo liegt …?“ ganz oben, dann „Muster einlagern…“, „Aufkleber drucken…“ und „Weitere Aktionen“
    (Sperren, Rest prüfen, Eigene Aufkleber). Filter-Chips mit Zahl (Alle · Wird gebraucht · Leer · Knapp · Ohne Fach),
    eine Suche geht immer durch alles. Je Farbe eine Zeile (Farbe | Fach | Bestand | Aktionen), Produkt nur als
    Zwischenüberschrift. „Knapp“ leise grau, rot nur für leer. Gesperrte Muster und Einlager-Vorschläge eingeklappt mit
    Zahl. Lexikon-Block „Im Musterlager“ zuerst nur lesend, Felder hinter „Bestand ändern…“ / „Einlagern…“.
  - **Lexikon:** Druckknöpfe nicht mehr oben auf jeder Seite (Listenseite: leise Zeile unter der Suche; Produktseite: im
    Kopf der Karte „Musteraufkleber“). Produktseite: Produktkarte (mit den Angaben fürs Kundengespräch) → **Zum Bestellen**
    → Musteraufkleber → Im Musterlager. Bestelltabelle am Rechner: was in allen Zeilen gleich ist, steht einmal in „Für
    alle Farben“ (z. B. 10 → 4 Spalten), „Unsere SKU“ entfällt, wenn sie der Artikelnummer gleicht, Link je Zeile klein.
  - **Packstation:** Reiter statt drei Knöpfen, „Wichtig beim Packen“ als leise Zeile, Statuskacheln in einer Reihe (Handy:
    wischbar), Umschlag-Filter eingeklappt, Werkzeuge in einer Zeile, Bestellnummer und Plaketten ruhiger.
- **Getestet:** `npm run -s dashboard:test` 1824/1824 auf dem Sammelstand (neu: `musterlager-filter.test.mjs`,
  `lexikon-bestelltabelle.test.mjs`, Warteliste, Packstation-Reiter/Umschlagfilter; angepasst: Mitarbeitermenü,
  Kontrollfilter, Packstation-Klassen), `npm test`, `npm run -s pruefen`, `npm run dashboard:pruefen` (alle Ansichten,
  1440 und 390 px). Klickstrecken gegen die Datenkopie: Bestellung aufklappen und „Stand von Hand setzen“ öffnen (1440/390),
  Lexikon „Bestand ändern…“ / „Einlagern…“ / Speichern. Seitenmaße: Musterlager am Rechner ca. 12 450 → 6 680 px;
  Packstation erste Karte bei 390 px 737 → 557 px, bei 1440 px 562 → 489 px.
- **Risiken/Annahmen:** Reine Darstellung, keine Abläufe, Schwellen oder Datenwege geändert; alle data-Attribute der
  Knöpfe unverändert. Statusknöpfe der Bestellungen sind einen Klick weiter weg. „Knapp“-Schwelle bleibt (nur leiser).
  Lexikon bündelt Spalten nur, wenn alle Zeilen gleich sind; bei einer Variante bleibt die volle Tabelle.
- **Nächste Stufe:** Herkunftsnotizen im Musterlager („Bestand laut …“) kürzen, falls die Liste noch zu lang ist;
  Druckknöpfe der Packstation am Handy bündeln; Eindruck des Teams nach einer Woche abfragen.
