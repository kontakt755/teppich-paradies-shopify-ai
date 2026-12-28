## 2026-12-24 · Ladenpost: fünf kleine Nachbesserungen aus der zweiten Prüfrunde

- **Geaendert:**
  - Eine Weiterleitung zählt nicht mehr als Antwort an den Empfänger: Hat kontakt@ ihm inzwischen geschrieben, fragt die
    nächste Mail an ihn weiter nach (nur „dass und wann“). Der Vermerk dient nur dem Abgleich mit dem Ordner „Gesendet“
    und ist kein Beleg für kontakt@.
  - Die Minute Vorlauf bei Outlook-Mails gilt nur für Mails, die rechts beim Kunden noch nicht zu sehen waren.
  - Unzustellbar-Meldungen: „Erledigt“ in der Zeile schließt auch nach „Ich übernehme“ und bei zwei Meldungen in derselben
    Sekunde nur die gezeigte.
  - Eine Adresse mit ungewöhnlichen Zeichen (etwa in Kopie) schaltet die Prüfung auf Outlook-Antworten nur für sich ab;
    die anderen Empfänger werden weiter geprüft, der Hinweis nennt die eine Adresse.
- **Getestet:** `ladenpost-luecken.test.mjs` (fünf neue Tests, gegen main rot), alle Ladenpost-Tests, Monatslauf, `dashboard:test`, `pruefen`.
- **Risiken/Annahmen:** Wer eine Unzustellbar-Meldung öffnet, deren Schwester in derselben Sekunde kam, schließt beim
  Abhaken weiter beide (die Mailansicht kennt nur Sekunden). Die gezeigten Mails rechts merkt sich der Dienst nur im
  Arbeitsspeicher; nach einem Neustart fragt die Minute Vorlauf einmal mehr.
- **Naechste Stufe:** keine.
