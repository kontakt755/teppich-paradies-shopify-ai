## 2026-12-24 · Ladenpost: Rückfrage bei ungeöffneten neuen Mails, Suchfrist ohne Anmeldung kurz vor Schluss

- **Geaendert:**
  - Hat ein Kunde seit unserem letzten Schritt mehrere Mails geschickt und ist eine davon noch nicht geöffnet, fragt die
    Ansicht vor „Erledigt“, „Wieder melden“, „Rückruf“, „Warten auf …“ und „Kunde meldet sich“: „… noch nicht geöffnet.
    Bitte erst alle ansehen. Trotzdem eintragen?“. „Abbrechen“ schickt nichts. Als geöffnet gilt eine Mail, die im
    Laden-Postfach gelesen ist (auch aus Outlook) oder an diesem Platz geöffnet wurde. Dafür trägt der Verlauf je
    Kundenmail des Laden-Postfachs, ob sie gelesen ist; aus kontakt@ kommt weiter nur der Zeitpunkt.
  - Suche mit Frist: Mit weniger als 50 ms Restfrist meldet sich keine Abfrage mehr am Postfach an. Zwei Suchen mit fast
    gleicher Frist meldeten sich sonst kurz vor Schluss noch an (in der CI einmal 9 statt 7 Anmeldungen).
  - Monatslauf: Eine zweite Mail aus dem Laden ohne Rückfrage zählt nach Ursache. Nicht durchsuchbare Adressen und
    Outlook-Mails bis drei Minuten neben einem Ladenpost-Versand sind bekannt und getrennt gezählt. Jeder andere Fall
    (`ohne-rueckfrage:laden`) lässt jeden Startwert durchfallen.
  - Berichtigt (Text zu PR 3534): Startwert 7 ist im vollen Monat die „gleiche Sekunde“, nicht Weg 16; Weg 16 betrifft
    die kurze Woche.
- **Getestet:** Ansicht „Weg 16“ (vorher rot), `ungeoeffneteMails`, Verlauf mit „gelesen“, „Suche mit Frist“ (zählt erst
  nach der Frist und verlangt genau 7 Anmeldungen; 20 Läufe unter Last vorher 1 rot, nachher 0), Monatslauf „daneben“ mit
  den Startwerten 1, 2, 3, 5, 7, 11.
- **Risiken/Annahmen:** Die Rückfrage gibt es nur rechts in der Kundenspalte, nicht beim Abhaken in der Liste. Ist eine
  Mail im Postfach gelesen, aber nie wirklich angesehen (Vorschau in Outlook), fragt die Ladenpost nicht. Der Monatslauf
  klickt am Server vorbei: Weg 16 bleibt dort rot (Startwert 7, kurze Woche), ebenso die „gleiche Sekunde“.
- **Naechste Stufe:** keine.
