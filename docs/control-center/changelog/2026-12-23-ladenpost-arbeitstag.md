## 2026-12-23 · Ladenpost: Abmelden löscht „Ich bin“, Einweisung und Umstiegsplan

- **Geändert:**
  - Beim Abmelden am gemeinsamen Rechner wird „Ich bin“ gelöscht. Vorher handelte, wer sich danach anmeldete, den
    Rest des Tages unter dem Namen des Vorgängers (gefunden in der Ladentag-Simulation mit 2–4 Plätzen).
  - Neu: `docs/control-center/ladenpost-einweisung.md` (eine Seite zum Ausdrucken und lange Fassung, mit den echten
    Beschriftungen) und `docs/control-center/ladenpost-umstieg.md` (Stufen Parallelbetrieb, Probetag, Umstieg, Rückweg).
- **Getestet:** Regressionstest in `ladenpost-ansicht.test.mjs` (vorher rot, jetzt grün); Ladentag gegen eine
  Postfach-Attrappe mit 2, 3 und 4 Plätzen (15 Lagen, keine JS-Fehler); `npm run -s pruefen`.
- **Risiken/Annahmen:** Angefangene Mails bleiben nach dem Abmelden weiter stehen (Entscheidung des Inhabers offen).
- **Nächste Stufe:** offene Befunde aus der Simulation (Absturz mitten im Senden, Rückfrage ohne Namen) in PR 3482/3494.
