## 2026-12-24 · Prüfschritt gegen Vertrauliches vor dem Push

- **Geaendert:** Neuer Befehl `npm run -s vertraulich:guard`, auch als Schritt in `npm run -s pruefen`. Er findet
  Lieferantennamen und Einkaufspreise mit Betrag im eigenen Zweig, auch in Commits, deren Zeilen später wieder entfernt
  wurden, in Commit-Texten, Datei- und Zweignamen. Mit `-- --text <datei>` prüft er einen PR-Text vor dem Absenden. Die
  Namen liegen nur privat. In den Tests der Lieferbelege stehen jetzt erfundene Angebots- und Belegnummern, in den
  Ladenpost-Anleitungen ein erfundener Vorname. Die tägliche Sicherung nimmt die privaten Namenslisten mit.
- **Getestet:** `qa/tests/vertraulich-guard.test.mjs` (erfundene Namen und Beträge in frischen Test-Repositories),
  Probelauf über die Commits auf `main` seit dem 20.12.
- **Risiken/Annahmen:** Ohne private Namensliste gelten nur die festen Muster; in der CI fehlt zusätzlich der
  Vergleichsstand, dort meldet der Schritt nur, dass er nicht geprüft hat. Kundennamen und frei formulierte Angaben findet
  er nicht. Er ersetzt das Lesen vor dem Push nicht.
- **Naechste Stufe:** private Namensliste und Ausnahmen für öffentliche Marken ablegen.
