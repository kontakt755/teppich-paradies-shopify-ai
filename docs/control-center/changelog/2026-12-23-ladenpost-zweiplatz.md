## 2026-12-23 · Ladenpost: sichere Bedienung an mehreren Plätzen

- **Geaendert:**
  - Jeder Klick gilt nur für das, was auf dem Bildschirm stand. Lädt die Liste beim Tippen still nach, hakt „Erledigt“
    und „Alle n erledigt“ trotzdem nur die gezeigten Zeilen und deren Stand ab.
  - „Mail nicht mehr da: Erledigt“ schickt den Stand der Zeile mit; eine Mail, die danach kam, bleibt offen.
  - Steht über einer Mail „Es gibt eine neuere Mail“, gilt beim Antworten und Abhaken nur die offene Mail als gelesen.
  - Hat ein Kollege den Vorgang inzwischen übernommen, erledigt oder eine Mail geschickt, lehnt ein Klick auf altem
    Stand ab und nennt den Namen („Person A kümmert sich seit 10:01 Uhr darum …“); die Ansicht lädt dann neu.
    Notizen sperren niemanden.
  - Notiz und Nachfassdatum vom anderen Platz erscheinen beim nächsten Abruf (spätestens nach einer Minute).
  - Ein gescheiterter Entwurf von Claude steht im Schreibfenster, nicht mehr als „Senden nicht abgeschlossen“.
- **Getestet:**
  - Zwei-Platz-Prüfstand (eine Serverinstanz, Person A und B, Uhr stellbar, Versand als Zähler) mit den Abnahmefällen
    Z1 bis Z13; Klicktests der Ansicht ohne Browser. Noch offene Fälle stehen dort als „bleibt rot bis …“.
- **Risiken/Annahmen:**
  - „Angerufen“ durch einen Kollegen mit aktuellem Stand macht ihn weiter zuständig (Entscheidung des Inhabers offen).
  - Beim Senden prüft der Server noch nicht je Kunde (doppelte Antworten, Z1 und Z5 bis Z9), `#/laden` und Ladenpost
    kennen ihre Übernahmen noch nicht gegenseitig (Z12).
- **Nächste Stufe:**
  - Prüfung je Kunde beim Senden (L2), Abgleich mit `#/laden` (L5).
