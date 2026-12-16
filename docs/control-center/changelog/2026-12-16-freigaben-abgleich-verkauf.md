## 2026-12-16 · Antwort-Entwürfe schließen auch nach Antwort aus verkauf@

- **Geaendert:** Der Freigaben-Abgleich prüft zusätzlich „Gesendete Objekte“ von verkauf@ und schließt eine Karte nur bei eindeutiger Antwort (Bezug auf die Kundenmail oder neue Mail mit gleichem Betreff an dieselbe Adresse).
- **Getestet:** neue Unit-Tests, Probelauf nur lesend gegen die echten Postfächer.
- **Risiken/Annahmen:** Eine neue Mail mit anderem Betreff wird bewusst nicht erkannt; diese Karte bleibt offen.
- **Nächste Stufe:** keine.
