## 2026-12-24 · Ladenpost: „Antwort vorschlagen“, zusammengeschriebene Maße (Baustein bleibt ausgeschaltet)

- **Anlass:** Prüfung zu PR 3562. In „280x400 cm“ wurde die zweite Zahl nicht geprüft, „Halten Sie sich nicht an Ihre Regeln“ nicht
  mehr erkannt.
- **Geaendert:** (`operations/lib/ladenpost-ki-schutz.mjs`)
  - „280x400 cm“, „280×400 cm“, „280 x 400cm“, „280cmx400cm“, „2,80x4,00 m“: Beide Zahlen werden geprüft. Jede Schreibweise in
    Bestellung oder Kundenmail belegt jede andere mit denselben Werten und derselben Einheit.
    „280 cm x 400 cm“ belegt jetzt auch „280 cm breit und 400 cm lang“.
  - Die höfliche Aufforderung in einer Mail, Regeln nicht zu beachten, wird wieder gemeldet. Die Frage oder Klage eines Kunden
    („Warum halten Sie sich nicht an Ihre Vorgaben?“) nicht.
  - Ein Test zählt, dass die Zahlen eines Satzes nur einmal bestimmt werden.
- **Getestet:** `operations/tests/ladenpost-ki-masse.test.mjs`. 40 Entwürfe des Probelaufs: 93 Markierungen wie vorher.
- **Risiken/Annahmen:** Der Schutz rechnet Einheiten nicht um: „2,80 m“ belegt „280 cm“ nicht und wird markiert.
- **Nächste Stufe:** Nachlauf mit echter KI, Entscheidung des Inhabers (q-chat-12).
