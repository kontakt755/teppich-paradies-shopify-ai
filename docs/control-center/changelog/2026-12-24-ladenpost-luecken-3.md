## 2026-12-24 · Ladenpost: Wieder melden, Papierkorb und Weiterleiten aus dem Probemonat

- **Geaendert:**
  - „Wieder melden am …“ (wir sind dran) wirkt auch nach einer Kundenantwort ohne „Ich übernehme“, und ein geöffneter
    Nachtrag rutscht dabei nicht unter „Warten auf Kunde“. Ist vom Kunden inzwischen eine Mail da, die der Klickende
    nicht gesehen hat, wird der Tag abgelehnt („Bitte erst ansehen, dann den Tag setzen“).
  - „Nachfassen am …“ (wir warten) ändert nur den Tag, auch wenn gerade eine ältere Mail offen ist: ein beantworteter
    Kunde springt nicht zurück auf „Antwort da“.
  - Papierkorb: Eine Kundenmail, die während einer Antwort kam und nie geöffnet wurde, bleibt offen, auch wenn eine
    spätere Mail weggeworfen wird. Ohne „Ich bin“ geht eine wartende Kundenmail auch kurz nach dem Öffnen nicht in den
    Papierkorb (geprüft direkt vor dem Verschieben).
  - Weiterleiten: Hat ein Kollege seit dem gezeigten Stand schon eine Mail dieses Kunden weitergeleitet, fragt die
    Ladenpost mit Name und Uhrzeit.
  - Nach einer Rückfrage beim Senden holt die Ansicht die rechte Spalte sofort neu; der nächste Klick auf „Erledigt“ zählt.
- **Getestet:** Monatslauf Weg 10, 11, 15, 15b (umgedreht), Weg 15c und 15d (neu), Ausnahmeliste des Monatslaufs
  gekürzt und begrenzt, `ladenpost-luecken.test.mjs` (Weiterleiten, Wieder melden/Nachfassen, Suchdauer nur gesuchte
  Empfänger), Ansichtstests (Rückfrage); jeder neue Test war vorher rot.
- **Risiken/Annahmen:** Wer nach einer Weiterleitung an den Kunden „Warten auf Kunde“ sieht, sieht das wie nach einer
  Antwort (bewusst so gelassen). Bekannt und nicht gebaut: Ist die neueste Mail offen, gilt die ganze rechte Spalte als
  gesehen; „Warten auf Kunde“ auf einer automatischen Antwort schließt damit auch einen nie geöffneten Nachtrag. Antwortet
  kontakt@ in derselben Sekunde, in der ein Nachtrag kommt, gilt unsere Mail (gleiche Zeit zählt für uns). Leiten
  zwei Plätze dieselbe Mail gleichzeitig weiter, gehen zwei Mails raus. Ein alter Entwurf derselben Person geht nach
  einer neueren Antwort ohne Rückfrage raus. Die übrigen „(offen)“-Wege 12, 13 (Blindkopie), 13b, 14 bleiben offen.
- **Naechste Stufe:** keine.
