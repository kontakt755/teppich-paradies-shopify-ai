## 2026-12-24 · Prüfschritt gegen Vertrauliches vor dem Push

- **Geaendert:** Neuer Befehl `npm run -s vertraulich:guard`, in `npm run -s pruefen` als Hinweis, der nicht blockiert. Er findet
  Lieferantennamen und Einkaufspreise mit Betrag im eigenen Zweig, auch in Commits, deren Zeilen später wieder entfernt
  wurden, in Commit-Texten, Datei- und Zweignamen. Mit `-- --text <datei>` prüft er einen PR-Text vor dem Absenden. Die
  Namen liegen nur privat; die tägliche Sicherung nimmt die Listen mit. Beispiele in Tests und Anleitungen sind
  einheitlicher geschrieben.
- **Getestet:** `qa/tests/vertraulich-guard.test.mjs` (erfundene Namen und Beträge in frischen Test-Repositories),
  Probelauf über die Commits auf `main` seit dem 20.12.
- **Risiken/Annahmen:** Ohne private Namensliste gelten nur die festen Muster; in der CI fehlt zusätzlich der
  Vergleichsstand, dort meldet der Schritt nur, dass er nicht geprüft hat. Kundennamen und frei formulierte Angaben findet
  er nicht, und Fehlalarme kommen vor. Er ersetzt das Lesen vor dem Push nicht.
- **Naechste Stufe:** private Namensliste ablegen; der Inhaber entscheidet, ob der Schritt später blockiert.
