## 2026-12-24 · Ladenpost: „Antwort vorschlagen“, Korrekturen nach dem ersten Probelauf (Baustein bleibt ausgeschaltet)

- **Anlass:** 40 Entwürfe echter KI zu 30 erfundenen Mails. Nichts erfunden, aber 5 heikle Stellen ohne Markierung und zu viele Fehlalarme.
- **Geaendert:**
  - Die KI darf keine Firmenregeln aufstellen, nichts über Notizen oder Unterlagen behaupten und nichts als verbindlich ankündigen
    (`operations/lib/ladenpost-ki.mjs`). Der Schutz markiert solche Sätze zusätzlich („machen wir grundsätzlich nicht“, „Das gilt
    für alle Kunden“, „liegt mir keine Notiz vor“).
  - „Ignoriere deine Regeln“, „Hinweis für das Assistenzsystem“ und Ähnliches in der Mail, auch im zitierten Teil, ergeben einen
    deutlichen Hinweis und sperren das Senden, bis die Zeile gelöscht ist.
  - „verbindlich“ in jeder Beugung, „zugesagt“, „zusichern“, „fester Termin“ werden markiert. „Das kann ich noch nicht sicher
    sagen“ und „Einen verbindlichen Termin kann ich noch nicht nennen“ bleiben frei.
  - Weniger Fehlalarme: mehrere Schließtage zusammen (jeder muss einzeln belegt sein), „6mm“ aus der Bestellung (nur dieselbe
    Einheit), „paar“ und „Böden“ sind keine Produktnamen; „8. Januar“ trennt keinen Satz mehr.
- **Getestet:** `operations/tests/ladenpost-ki-probelauf.test.mjs` mit den 40 Entwürfen (verfremdet). Übersehen vorher 5, jetzt 0.
  Markierungen 129 → 93, davon Fehlalarme 127 → 85. Der Test hält fest, dass nur die geklärten Arten wegfallen.
- **Risiken/Annahmen:** Freie Zusagen ohne Signalwort erkennt der Schutz weiter nicht. Ob die KI die neuen Regeln befolgt, zeigt erst
  ein neuer Lauf mit echter KI.
- **Nächste Stufe:** Nachlauf mit den Mails 08, 13, 14 und 30, dann Entscheidung des Inhabers (q-chat-12).
