## 2026-12-24 · Ladenpost: Platz-Kennung, Antworten aus Outlook, Spam-Hinweis, kontakt@ nur mit Beleg

- **Geaendert:**
  - Jeder Browser hat eine Platz-Kennung (Zufallswert, kein Personenbezug). Derselbe Name an einem anderen Platz zählt in
    Rückfragen, Übernahme, „schreibt gerade“ und Versandvermerk wie ein Kollege; die Ansicht sagt „… an einem anderen Platz“.
    Alte Einträge ohne Kennung zählen wie bisher nach dem Namen.
  - Vor dem Senden: eine Mail im eigenen Ordner „Gesendet“ an denselben Kunden seit seiner letzten Mail, die nicht über die
    Ladenpost ging (Outlook, Webmail), löst eine Rückfrage mit Uhrzeit und Betreff aus. Geprüft wird live im Postfach,
    höchstens fünf Sekunden; danach sind die Verbindungen dieser Prüfung getrennt, und eine hängende Prüfung bekommt keine
    zweite daneben. Zeitstempel bis eine Minute vor dem gezeigten Stand zählen mit. Weiterleitungen aus der Ladenpost
    bekommen einen Versandvermerk und gelten danach nicht als Outlook-Mail. Adressen mit ungewöhnlichen Zeichen werden
    nicht durchsucht; das steht dann im Hinweis.
  - Zwei Fenster derselben Person, dieselbe Mail: ging während des Lesens eine Antwort raus, fragt das zweite nach.
  - Startansicht: Hinweis mit Zahl ungelesener Mails im Spam-Ordner. Das Fenster der Übersicht reicht nach längerer Pause bis
    vor den letzten Blick (höchstens 120 Tage), Unzustellbar-Meldungen lassen sich einzeln abhaken (nach dem Öffnen und mit „Erledigt“ in der Zeile; „Alle erledigt“
    nimmt alle).
  - kontakt@: der Beleg „Laden hat selbst geschrieben“ steht in `ladenSchriebAn`; „Ist angekommen“ nach unklarem Versand
    zählt nicht als Beleg. Rückfragetexte stehen nicht mehr im Browser-Speicher.
  - Hinweis rechts bei mehreren Antwortadressen; Abmelden fragt bei ungespeicherter Notiz; keine Zeile ohne Mail nach dem
    Öffnen eines alten Kunden.
- **Getestet:** `ladenpost-luecken.test.mjs` (neu), Ladenpost-Ansicht, Monat (Weg 8, 8b, 9), Ladenpost-Bibliothek (Frist der Suche); jeder
  neue Test war vor der Änderung rot, Schutztests werden beim Rückbau rot.
- **Risiken/Annahmen:** Der Abgleich vor dem Senden wartet höchstens fünf Sekunden auf das Postfach. Eine automatische
  Antwort des Kunden nach einer Outlook-Mail hebt die Rückfrage auf (wie auf main; offen). Die ältere
  Laden-Ansicht (`#/laden`) ist unverändert (Befund A der Vertraulichkeitsprüfung bleibt bei der Frage q-chat-11).
- **Naechste Stufe:** Ältere Laden-Ansicht, Serviceanfragen (Status „kontaktiert“) und mehr Belege für kontakt@ hängen an der Frage q-chat-11.
