## 2026-12-07 · Neue Dashboard-Pfade sind nie mehr still für Mitarbeiter offen (Entwurf)

- **Geaendert:** Neuer Test `docs/ai-dashboard/tests/rollen-freigabe.test.mjs`. Jede API-Route des Servers muss ausdrücklich einer Rolle zugeordnet sein (nur Inhaber, eigene Regel, alle Angemeldeten). Eine neue Route ohne Entscheidung lässt den Test rot werden. Für die Nutzer ändert sich nichts: am Server und an den Rechten wurde nichts verändert.
- **Getestet:** Test grün (3 Fälle, 114 Routen: 16 nur Inhaber, 1 eigene Regel, 97 alle Angemeldeten); Probe mit einer zusätzlichen Route in der Regex wird rot, danach zurückgenommen.
- **Risiken/Annahmen:** Der Test liest die Routen-Regex und `NUR_INHABER` aus dem Quelltext; ändert sich deren Form, meldet er es mit klarer Fehlermeldung. Eine Laufzeit-Freigabeliste wurde bewusst nicht gebaut: unbekannte Pfade antworten schon 404, ein Umstellen bestehender Pfade könnte Ladenarbeit sperren.
- **Nächste Stufe:** keine.
