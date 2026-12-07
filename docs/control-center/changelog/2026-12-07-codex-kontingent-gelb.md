## 2026-12-07 · Codex-Kontingent ist kein „Mac-Dienst gestört“ mehr

- **Geaendert:** Das rote To-do „Mac-Dienst gestört“ kam seit Wochen fast täglich nur vom Codex-Kontingent. Codex am Limit, über 80 % oder ohne lesbaren Stand erscheint jetzt als gelber Hinweis („Codex am Limit“, „Codex-Kontingent fast verbraucht“, „Codex-Kontingent nicht lesbar“) mit Stand und Reset-Tag; rot bleibt nur ein echter Ausfall. Die Kontingent-Prüfung liest außerdem alle Codex-Protokolle der letzten drei Tage statt nur der acht neuesten, sodass Schübe von Automationssitzungen ohne Kontingentangabe den lesbaren Stand nicht mehr verdrängen.
- **Getestet:** neue Tests zuerst rot, dann grün (`operations/tests/ki-stand.test.mjs`, `docs/ai-dashboard/tests/ki-stand-todo.test.mjs`); `npm run -s pruefen` grün; Suche gegen die echten Protokolle nur lesend: 46 ms, Stand gefunden.
- **Risiken/Annahmen:** Der Dienst `ki-stand` endet bei Kontingentstand weiter mit Exit 1 und schickt beim ersten Mal die Mac-Mitteilung; die Automationen-Übersicht liest den Exit-Code. Ein hängender Dienst `ki-stand` fällt weiter über die Musterautomatik (gleicher Dienst) als „stumm“ auf.
- **Nächste Stufe:** keine.
