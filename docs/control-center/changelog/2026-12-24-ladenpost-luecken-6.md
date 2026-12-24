## 2026-12-24 · Ladenpost: Papierkorb prüft die Zuständigkeit wie „Erledigt“

- **Geaendert:**
  - Legt jemand eine Kundenmail in den Papierkorb, prüft die Ladenpost vorher dasselbe wie beim Knopf „Erledigt“:
    Kümmert sich ein Kollege und kennt der Bildschirm keinen aktuellen Stand, oder hat seit dem gezeigten Stand jemand
    etwas eingetragen („Ich übernehme“, „Angerufen“, Rückruf …), kommt die Rückfrage (409, gleicher Text) und die Mail
    bleibt liegen. Das gilt auch, wenn der Kunde gerade nicht auf uns wartet. Die Ansicht schickt dafür den gezeigten
    Klick-Stand mit. „Ich bin“ ist wie bisher nur Pflicht, wenn der Kunde wartet (dann gilt Wegwerfen als „Erledigt“).
    Vorher warf ein Kollege die Kundenmail ohne Rückfrage weg; der Vorgang des anderen stand unter „Erledigt“ oder
    blieb offen, ohne dass der Verlauf sagte, wer die Mail weggeworfen hatte.
  - „In Ordner legen“ und Spam schließen nichts ab und fragen weiter nicht.
  - Monatslauf: der Papierkorb schickt wie die Ansicht Platz und Klick-Stand mit.
  - Senden nach der Rückfrage zu ungeöffneten Mails (Nachlese PR 3553): Wechselt jemand währenddessen die Seite,
    schließt sich die Frage wie „Abbrechen“; nichts geht raus, der Entwurf bleibt, auf der neuen Seite kommt keine
    Meldung. (Der vorbereitete Grund „Du hattest die Seite gewechselt“ ist nur eine Absicherung und erscheint im Browser
    nicht.) Ist die Mail nicht mehr offen, nennt der Text den Weg über
    „Als neue Mail weiterschreiben“. Wurde der Entwurf zugleich in einem zweiten Reiter verworfen, heißt es nicht mehr
    „Entwurf ist gespeichert“.
- **Getestet:** Prüfstand (Kollege ohne gezeigten Stand: 409 wie „Erledigt“, nichts verschoben; ebenso nach „Ich
  übernehme“, „Angerufen“ und Rückruf des Kollegen; mit aktuellem Stand erlaubt, mit Namen; eigener Vorgang; niemand
  zuständig; ohne „Ich bin“ 400, außer der Kunde wartet nicht; Klick genau dazwischen: Mail weg, Vorgang bleibt offen;
  Ordner fragt nicht), Ansicht (Klick-Stand
  im Aufruf; Senden nach Seiten-/Mailwechsel und verworfenem Entwurf), `ladenpost:monat`. Rückbauten rot.
- **Risiken/Annahmen:** Wer einen aktuellen Stand sieht, darf wie bei „Erledigt“ auch den Vorgang eines Kollegen
  wegwerfen (bewusste Entscheidung mit Namen im Verlauf). „Ist angekommen“ bei einem unklaren Versand prüft die
  Zuständigkeit nicht (eigener Fall, nicht geändert).
- **Naechste Stufe:** keine.
