## 2026-12-24 · Ladenpost: Platz-Kennung, Antworten aus Outlook, Spam-Hinweis, kontakt@ nur mit Beleg

- **Geaendert:**
  - Jeder Browser hat eine Platz-Kennung (Zufallswert, kein Personenbezug). Derselbe Name an einem anderen Platz zählt in
    Rückfragen, Übernahme, „schreibt gerade“ und Versandvermerk wie ein Kollege; die Ansicht sagt „… an einem anderen Platz“.
    Alte Einträge ohne Kennung zählen wie bisher nach dem Namen.
  - Vor dem Senden: eine Mail im eigenen Ordner „Gesendet“ an denselben Kunden seit seiner letzten Mail, die nicht über die
    Ladenpost ging (Outlook, Webmail), löst eine Rückfrage mit Uhrzeit und Betreff aus. Geprüft wird live im Postfach.
  - Zwei Fenster derselben Person, dieselbe Mail: ging während des Lesens eine Antwort raus, fragt das zweite nach.
  - Startansicht: Hinweis mit Zahl ungelesener Mails im Spam-Ordner. Das Fenster der Übersicht reicht nach längerer Pause bis
    vor den letzten Blick (höchstens 120 Tage), Unzustellbar-Meldungen lassen sich einzeln abhaken.
  - kontakt@: ein Beleg „Laden hat selbst geschrieben“ (`ladenSchriebAn`) für Ladenpost und die ältere Laden-Ansicht; „Ist
    angekommen“ nach unklarem Versand zählt nicht als Beleg. Rückfragetexte stehen nicht mehr im Browser-Speicher.
  - Hinweis rechts bei mehreren Antwortadressen; Abmelden fragt bei ungespeicherter Notiz; keine Zeile ohne Mail nach dem
    Öffnen eines alten Kunden.
- **Getestet:** `ladenpost-luecken.test.mjs` (neu), Ladenpost-Ansicht, Monat (Weg 8, Weg 9), `laden-mails.test.mjs`; jeder
  neue Test war vor der Änderung rot, Schutztests werden beim Rückbau rot.
- **Risiken/Annahmen:** Ältere Laden-Ansicht zeigt „Schon aus dem Hauptpostfach beantwortet“ nur noch für Kunden, an die der
  Laden über die Ladenpost schrieb. Der Abgleich vor dem Senden wartet höchstens fünf Sekunden auf das Postfach.
- **Naechste Stufe:** Serviceanfragen (Status „kontaktiert“) und mehr Belege für kontakt@ hängen an der Frage q-chat-11.
