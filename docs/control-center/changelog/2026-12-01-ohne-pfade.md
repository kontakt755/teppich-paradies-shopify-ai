## 2026-12-01 · Keine Dateipfade und Befehle mehr in den normalen Ansichten

- **Geändert:** Der Hinweis am Knopf „Jetzt aktualisieren“, die Stammdaten-Hinweise beim Lieferanten, die Fußnoten
  unter „Bereiche“, „Systemzustand“, „Ratgeber“ und im Aufgaben-Brett sowie neue Sammel-To-dos zu Verlegefotos sagen
  in Alltagssprache, wer was tut – ohne Dateipfad und Terminal-Befehl. Die Befehle zu den Verlegefotos stehen jetzt
  als Kommentar im Code.
- **Getestet:** `npm run -s pruefen`, `npm run -s dashboard:pruefen` auf den betroffenen Ansichten und eine Textsuche
  nach Pfaden und Befehlen über alle Ansichten an der Datenkopie.
- **Risiken/Annahmen:** Unverändert bleiben die laut Regel erlaubten Fälle: Hinweise bei fehlendem Export,
  Fehlermeldungen eines gescheiterten Laufs und die Ansicht ohne laufenden Betrieb. Ein bereits angelegtes
  Verlegefoto-To-do behält seinen alten Text, bis es erledigt ist.
- **Nächste Stufe:** keine.
