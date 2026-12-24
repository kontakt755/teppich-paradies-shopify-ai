## 2026-12-24 · Ladenpost-Tests ohne Namensauflösung

- **Anlass:** Nach PR 3568 griffen noch vier Tests in `docs/ai-dashboard/tests/ladenpost.test.mjs` über den echten
  Postfach-Abruf auf `imap.example.invalid` zu, zusammen 8 Versuche. Sie bestanden nur, weil die Auflösung sofort scheiterte.
  Hängt sie, sind sie so anfällig wie der Sperrtest vorher.
- **Geaendert:** nur Tests.
  - „Fehler: nie 502 …“ braucht den Fehlerweg bewusst. `mailLesen` bleibt der echte Abruf; nur die Verbindung ist durch
    `nichtErreichbar` ersetzt. Die meldet sofort denselben Fehler wie ein unbekannter Server (ENOTFOUND).
  - „Senden: prüft vor dem Versand …“: Übersicht und Verlauf (`juengsteMails`, `mailsMit`) sind leer ersetzt.
  - „Arbeitsliste: Einsortieren, Alter …“ und „Neue Mail an einen Kunden, dessen Frage längst beantwortet ist“: `mailsMit` ist
    leer ersetzt.
- **Getestet:**
  - Die ganze Datei lief mit gesperrter Namensauflösung: 31/31 grün, 0 Versuche außerhalb des eigenen Rechners. Vorher waren es 8.
  - Rückbau-Probe je Test, jedes Mal rot:
    - `mail()` ohne Fehlerumsetzung;
    - Sendekennung umgangen;
    - „neue Mail beantwortet die offene Frage“;
    - „Frage gilt immer als offen“.
- **Risiken/Annahmen:** keine; der Betriebscode ist unverändert.
- **Nächste Stufe:** keine.
