## 2026-12-06 · Sekretär: weniger Nachrichten, ein Rhythmus, schärferer Posteingang

- **Geändert:** Ein Rhythmus für alles, Mo–Sa. 8 Uhr = Tagesbericht (immer; der einzige Ort für Stehendes, mit
  „seit n Tagen“), 14 Uhr = nur Neues, 11 und 17 Uhr = nur wenn bei Bestellungen, Versand oder Zuschnitt etwas
  zu entscheiden ist. Sonntag, nachts und 12–13 Uhr kommt nichts. SOFORT geht nur bei echter Eskalation: Frist in
  weniger als 24 Stunden, Dienst länger als 3 Stunden gestört (zwei Fehlläufe hintereinander = gestört, Flattern
  bleibt still), Kunde wartet ausdrücklich oder Zahlungsausfall (Zeile mit `sofort`/`kundeWartet` aus den Modulen).
  Fällt eine Eskalation auf 8 oder 14 Uhr, ist es dieses eine Bündel. Schlüssel sind stabil: ohne Zustandsart,
  Freigaben und Einkauf als Anzahl statt Nummernmenge. Das Bündel hat feste Abschnitte: Zu entscheiden,
  Heute versenden, Zuschnitt, Posteingang, Störungen, Stehendes; die ersten drei kommen aus
  `bestell-assistent.mjs`, `versand-vorbereitung.mjs`, `zuschnitt-bitte.mjs` (dynamisch geladen, fehlt ein Modul,
  fällt der Abschnitt still weg). Ein Bündel ist eine Nachricht; über 4000 Zeichen wird sauber geteilt.
  Posteingang-Liste: nur Mo–Sa, um 8 und 14 Uhr (gleich mit dem Bericht; der Bericht nennt „Liste folgt“).
  Beim Diktat bleibt die Sofort-Bestätigung eine Zeile, beim Erledigen kommt eine Zusammenfassung („12 erledigt,
  0 Probleme“). „später“ ist jetzt eine Wiedervorlage (genanntes Datum, sonst nächster Werktag Mo–Sa); der Punkt
  fehlt bis dahin in der Liste. Die geplante Aufgabe `gmail-aufraeumen` legt eindeutige Typen nach Regeln ab (eine
  Sammelzeile statt Einzelpunkte), kennt kein „bleibt – braucht Chat“ mehr und schlägt Absenderregeln nach
  dreimal gleicher Antwort vor.
- **Getestet:** `operations/tests/sekretaer.test.mjs` und `posteingang-fragen.test.mjs` (Zeitfenster So, Nacht,
  Mittag, Entprellung, stabile Schlüssel, Stehendes nur 8 Uhr, Abschnitte aus Fake-Modulen, fehlende Module,
  Teilung über 4000 Zeichen, Wiedervorlage), `npm test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Erwartet etwa 2 bis 4 Nachrichten je Werktag statt 4 bis 6. Die Modulnamen und
  Rückgabeformen (`vorschlaegeFuerBericht`, `versandFuerBericht`, `zuschnittFuerBericht`) kommen mit parallelen
  PRs; bis dahin fehlen die Abschnitte. Zahlungsausfall wird nur gemeldet, wenn ein Modul die Zeile mit `sofort`
  liefert. Der Dienst-Zustand liegt in `sekretaer/dienst-zustand.json` (Rechte 600). Der Dienst läuft stündlich;
  ein verschlafener Lauf holt den 8-Uhr-Bericht bis 12 Uhr nach.
- **Nächste Stufe:** Nachrichten je Tag nach einer Woche zählen; Befehle im Telegram-Abholer (eigener PR).
