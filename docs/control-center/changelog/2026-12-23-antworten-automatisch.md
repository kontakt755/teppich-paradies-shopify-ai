## 2026-12-23 · Angeklickte Antworten stehen von selbst in der Entscheidungsliste

- **Geändert:** Beantwortet der Benutzer in Claude Code eine anklickbare Frage, speichert ein Hook Frage und Antwort in der Entscheidungsliste aller Chats. „Entscheidungen“ zeigt je die 10 letzten bewussten und automatischen Einträge.
- **Getestet:** neue Tests `antworten-merken` über den echten Hook-Befehl; `npm run -s pruefen`.
- **Risiken/Annahmen:** Rückfragen (Freitext mit „?“ am Ende) und erkennbare Zugangsdaten werden nicht gespeichert. Getippte Antworten im Chat trägt weiter der Chat ein. Codex und Gemini haben den Hook nicht. Ein gespeicherter Klick ist Auskunft, keine Freigabe.
- **Nächste Stufe:** keine.
