## 2026-12-24 · Ladenpost: Papierkorb nach einem Neustart, Einsortieren ohne Kundenakte, keine zweite Antwort ohne Kennzeichen

- **Anlass:** offene P3 aus der Prüfung von PR 3565, Runde 2, dazu eine Lücke beim Senden. Fallen nach dem Versand die
  Ablage unter „Gesendet“ und das Kennzeichen „Beantwortet“ beide aus, konnte derselbe Name aus einem zweiten Reiter ohne
  Rückfrage noch einmal antworten.
- **Geaendert:**
  - `scripts/ladenpost-api.mjs`, `verschieben`:
    - Den Vorgang, der geprüft wird, bestimmt die Ladenpost nur noch, wenn das Ziel der Papierkorb sein kann. Bei Shop-Mails
      liest sie ihn auch nach einem Neustart des Dienstes nach, ohne dass die Mail neu geöffnet werden muss. Vorher zählte
      dann wieder der Absender.
    - Ist die Kundenakte gerade nicht lesbar, geht „In Ordner legen“ trotzdem. Der Papierkorb meldet dann klar „noch nicht
      verschoben“.
    - Die Ausnahme für unsere eigene gesendete Mail steht nur noch an einer Stelle.
  - `operations/lib/ladenpost-vorgaenge.mjs`, `scripts/ladenpost-api.mjs`, `senden`:
    - Der Versandvermerk merkt sich die Kennung der beantworteten Mail, ohne Inhalt.
    - Fehlt im Postfach das Kennzeichen „Beantwortet“, fragt eine weitere Antwort auf dieselbe Mail einmal nach. Das gilt auch
      unter demselben Namen und Platz und nach einem Neustart.
- **Getestet:** `docs/ai-dashboard/tests/ladenpost-luecken.test.mjs`, fünf neue Tests, ohne Netz und ohne feste Wartezeit. Mit
  dem alten Stand sind alle fünf rot. Der Rückbau jeder einzelnen Änderung macht jeweils den zugehörigen Test rot.
- **Risiken/Annahmen:**
  - Nach einem Neustart liest der Papierkorb eine Shop-Mail einmal nach. Das ist ein Abruf mehr.
  - Verschobene Mails bekommen eine neue Kennung; für sie greift die Rückfrage nach fehlendem Kennzeichen nicht.
- **Nächste Stufe:** keine.
