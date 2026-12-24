# Control Center: Pruefung der Vermutungen (17.12.2026)
Nur lesend. Dienst laeuft auf Port 8001, leitet aber auf /login um: keine Bedienung per Playwright, daher nur Quelltext.
## Vermutungen aus verfeinerung.md
- C1 Heute: BESTAETIGT (Quelltext). heute.mjs 592 Z., 14 Teilansichten; Standardsicht ist viewShop mit 11 Bloecken, dazu 12+ ensure*-Abrufe. Handy-Rundgang 390/1440 nicht pruefbar (Login).
- C1 "doppelt zu Einkauf/Arbeit": TEILWEISE bestaetigt. Warenbestellungen, Bestellarbeit, Aufraeumen stehen auf Heute UND unter Kunden/Einkauf; Aufgaben stehen unter Heute-Chip "Aufgaben", #/organisation, #/arbeit und Gesamtuebersicht (4 Wege).
- C2 Einkauf nach Rolle gefiltert: TEILWEISE. Navigation hat data-nur-inhaber / data-nicht-mitarbeiter und darfAnsicht(); Reiter innerhalb Einkauf (17 Unteransichten) nicht geprueft.
- C3 Dateigroessen: BESTAETIGT (ansichten/*.mjs zusammen ca. 460 KB, app.js 6183 Z., app.css 89 KB). Teilen nur bei naechster Aenderung.
- C4 Freigaben: BESTAETIGT 186 Z.; Seite heisst "Entscheidungen" (Route #/freigaben). Logik nicht angefasst, nur Darstellung pruefbar.
- C5 Testsitzungen: nicht pruefbar (gehoert zum Shop-Messen, nicht zum Dashboard).
## 5 neue Verbesserungen
1. Ladezeit: index.html laedt 24 Stylesheets einzeln plus app.css (89 KB, Versionsstempel "20260925"); buendeln oder stile/ nach Ansicht nachladen, Cache-Stempel je Release.
2. Ladezeit: viewShop loest beim Oeffnen ~12 Abrufe (Bestellungen, Auftragsstatus, Lieferanten, Muster, Anrufe, Service ...) gleichzeitig aus; erst die sichtbaren Bloecke laden, Rest hinter den einklappbaren Bereichen.
3. Doppelte Wege: Aufgaben erreichbar ueber Heute-Chip, #/organisation, #/arbeit, Gesamtuebersicht; einen Haupteingang waehlen, Rest als Link.
4. Beschriftung: Nav-Punkt/Route "Freigaben", Seitenueberschrift "Entscheidungen", Chip "Shop & Technik" fuer #/arbeit; "Bisherige Gesamtuebersicht" ist unklar. Eine Benennung je Ziel.
5. Handy: Tippziele nur 32-40 px (.btn 38, .btn-sm 32, .chip 32, Menue 36); unter 760 px auf 44 px anheben. Untere Leiste (.tabbar) existiert, ihre Punkte per Rundgang pruefen.
