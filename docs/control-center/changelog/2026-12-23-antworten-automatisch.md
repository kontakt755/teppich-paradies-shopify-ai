## 2026-12-23 · Angeklickte Antworten stehen von selbst in der Entscheidungsliste

- **Geändert:** Beantwortet der Benutzer in Claude Code eine anklickbare Frage, speichert ein Hook Frage und Antwort in der Entscheidungsliste aller Chats. „Entscheidungen“ zeigt je die 10 letzten bewussten und automatischen Einträge.
- **Getestet:** neue Tests `antworten-merken` über den echten Hook-Befehl; `npm run -s pruefen`.
- **Risiken/Annahmen:** Gespeichert werden nur Klicks auf angebotene Optionen. Getippte Antworten, Klicks mit Notiz, Aufschub („später“) und Fragen mit erkennbaren Kunden- oder Zugangsdaten lässt der Hook aus und weist den Chat darauf hin; die Erkennung ist grob. Ein Klick beantwortet nie eine offene Frage der Liste, das macht nur `antwort <id>`. Einträge aus Chats sieht im Control Center nur der Inhaber. Codex und Gemini haben den Hook nicht. Ein gespeicherter Klick ist Auskunft, keine Freigabe.
- **Nächste Stufe:** keine.
