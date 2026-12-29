## 2026-12-29 · Ladenpost: klar getrennte Spalten wie in Outlook, ruhigere Knöpfe

- **Geaendert:**
  - Ordner, Mailliste, Mail und Kunde haben eigene Flächen, kräftige Trennstriche und feste Kopfzeilen auf einer Höhe.
    Die Mail liegt als helles Blatt auf getöntem Grund, der Kunde ist in Blöcke geteilt (Stand, Anruf oder Besuch,
    Datum, Bestellungen, Verlauf).
  - Die Liste bleibt beim Öffnen einer Mail an ihrem Platz. Vorher sprang die Übersicht von voller Breite auf vier Spalten.
  - Über der Mail stehen nur noch „Antworten“, „Allen antworten“, „Weiterleiten“ und „Papierkorb“; Ordner, „Als ungelesen
    markieren“ und „Drucken“ liegen unter „Mehr“.
  - Liste: Kreis mit Anfangsbuchstaben, wichtige Angaben als Marke, runder Haken statt Knopf „Erledigt“. Ordner sind nach
    Heute, Gestern, Letzte 7 Tage und Älter unterteilt.
  - Pfeiltasten ↑ ↓ öffnen die nächste Mail. Das Notizfeld steht vor den Knöpfen, zu denen die Notiz gehört.
  - Warnungen („unklar, ob sie rausging“) stehen über allen Spalten statt in der Ordnerspalte, am Handy auch bei offener Mail.
- **Getestet:** `npm run dashboard:test` grün (zwei neue Tests: Anfangsbuchstaben und Tagesgruppen, Pfeiltasten); Vorführsystem bei 1440,
  1024, 800, 390 und 360 px ohne JS-Fehler und ohne seitliches Rollen, hell und dunkel; Klickstrecke Pfeiltasten, „Mehr“
  (Esc, Klick daneben), „Erledigt“ 2 → 3 und „Rückgängig“ 3 → 2.
- **Risiken/Annahmen:** Der Text „Erledigt“ steht in der Zeile nur noch als Hinweis am Haken (und für Bildschirmleser).
  Server und Postfach sind unverändert.
- **Naechste Stufe:** keine.
