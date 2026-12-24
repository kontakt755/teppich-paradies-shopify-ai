## 2026-12-24 · Ladenpost: Wieder melden, Papierkorb und Weiterleiten aus dem Probemonat

- **Geaendert:**
  - „Wieder melden am …“ wirkt auch nach einer Kundenantwort ohne „Ich übernehme“. Ist vom Kunden inzwischen eine Mail da,
    die der Klickende nicht gesehen hat, wird der Tag abgelehnt („Bitte erst ansehen, dann den Tag setzen“).
  - Papierkorb: Eine Kundenmail, die während einer Antwort kam und nie geöffnet wurde, bleibt offen, auch wenn eine
    spätere Mail weggeworfen wird. Ohne „Ich bin“ geht eine wartende Kundenmail auch kurz nach dem Öffnen nicht in den
    Papierkorb (geprüft direkt vor dem Verschieben).
  - Weiterleiten: Hat ein Kollege seit dem gezeigten Stand schon eine Mail dieses Kunden weitergeleitet, fragt die
    Ladenpost mit Name und Uhrzeit.
  - Nach einer Rückfrage beim Senden holt die Ansicht die rechte Spalte sofort neu; der nächste Klick auf „Erledigt“ zählt.
- **Getestet:** Monatslauf Weg 10, 11, 15, 15b (umgedreht), Ausnahmeliste des Monatslaufs gekürzt und begrenzt,
  `ladenpost-luecken.test.mjs` (Weiterleiten), Ansichtstests (Rückfrage); jeder neue Test war vorher rot.
- **Risiken/Annahmen:** Wer nach einer Weiterleitung an den Kunden „Warten auf Kunde“ sieht, sieht das wie nach einer
  Antwort (bewusst so gelassen). Die übrigen „(offen)“-Wege 12, 13 (Blindkopie), 13b, 14 bleiben offen.
- **Naechste Stufe:** keine.
