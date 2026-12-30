## 2026-12-25 · „Heute“ warnt vor gestörter Messung und Werbung ohne Käufe

- **Geändert:** Meldet die tägliche Prüfung der Google-Anzeigen eine gestörte Messung oder kostet eine Kampagne in 14 Tagen über 150 € ohne einen Kauf, steht das jetzt rot auf „Heute“ unter „Website“ und „Alles“ (w-515, Entscheidung 25.12.: „Nur Werbung jetzt“). Meldet sich die Prüfung 3 Tage nicht, kommt ein gelber Hinweis. Die Rohzahlen legt der neue Befehl `npm run -s ads:status` ab; die Grenze steht im Code, nicht im Ermessen der KI. Budgets und Gebote ändert er nicht.
- **Getestet:** neue Tests für Grenze, unvollständige Angaben, Ablage, Schnittstelle und To-dos; `npm run -s pruefen`; Sichtprobe mit Testbefund in einer Datenkopie (Desktop und Handy).
- **Risiken/Annahmen:** Ohne ersten Lauf der ergänzten Tagesprüfung erscheint nichts. Setzt sie wegen des Wochenlimits aus, wird nach 3 Tagen der gelbe Hinweis sichtbar.
- **Nächste Stufe:** doppelte Termine und fehlende Baustellenfotos, sobald die Monteure mit der App arbeiten.
