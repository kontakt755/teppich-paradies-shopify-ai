## 2026-12-24 · Ladenpost: Papierkorb prüft die Zuständigkeit wie „Erledigt“

- **Geaendert:**
  - Legt jemand eine Kundenmail in den Papierkorb, auf die der Kunde wartet (gilt dann als „Erledigt“), prüft die
    Ladenpost vorher dasselbe wie beim Knopf „Erledigt“: Kümmert sich ein Kollege und kennt der Bildschirm keinen
    aktuellen Stand, oder hat seit dem gezeigten Stand jemand etwas eingetragen, kommt die Rückfrage (409, gleicher Text)
    und die Mail bleibt liegen. Die Ansicht schickt dafür den gezeigten Klick-Stand mit; Name und Platz wie bisher.
    Vorher warf ein Kollege die Kundenantwort ohne Rückfrage weg, und der Vorgang des anderen stand unter „Erledigt“.
  - „In Ordner legen“ und Spam schließen nichts ab und fragen weiter nicht.
  - Monatslauf: der Papierkorb schickt wie die Ansicht Platz und Klick-Stand mit.
- **Getestet:** Prüfstand (Kollege ohne gezeigten Stand: 409 wie „Erledigt“, nichts verschoben; mit aktuellem Stand
  erlaubt, mit Namen; eigener Vorgang; niemand zuständig; ohne „Ich bin“ 400; Ordner fragt nicht), Ansicht (Klick-Stand
  im Aufruf), `ladenpost:monat`. Rückbauten rot.
- **Risiken/Annahmen:** Wer einen aktuellen Stand sieht, darf wie bei „Erledigt“ auch den Vorgang eines Kollegen
  wegwerfen (bewusste Entscheidung mit Namen im Verlauf). „Ist angekommen“ bei einem unklaren Versand prüft die
  Zuständigkeit nicht (eigener Fall, nicht geändert).
- **Naechste Stufe:** keine.
