## 2026-12-24 · Angebote nachfassen: „nicht prüfbar“ statt falscher Aussage, kontakt@ mit eigenem Schalter

- **Geaendert:**
  - Die Kontaktablage der Lexware-Routine merkt sich, wann eine Adresse geholt wurde und ob der Abruf scheiterte. Bekannte
    Kontakte werden nicht jeden Lauf neu geholt.
  - Fehlt die Adresse, steht in der Zeile „Nicht prüfbar, ob der Kunde geantwortet hat“ mit Grund. Solange der Abgleich nie
    lief, steht nur „Seit … Tagen offen“ statt „keine Rückmeldung“.
  - Dasselbe gilt, wenn die Adresse jünger ist als der Postfachstand, das Postfach gestört war oder der Stand über einen Tag alt ist.
  - Eine Mail mit der Angebotsnummer zählt auch von einer Adresse, die Lexware nicht kennt, als Kundenmail.
  - Eine beschädigte Kontaktablage wird beiseitegelegt, einmal gemeldet und neu gefüllt.
  - Der Abgleich liest kontakt@ nur mit dem Schalter `angeboteKontaktPostfach` (Standard aus).
- **Getestet:** `docs/ai-dashboard/tests/angebote-kontaktadressen.test.mjs`, nur erfundene Daten.
- **Risiken/Annahmen:** Ohne kontakt@ bleiben Kunden unter „wartet“, denen von dort geantwortet wurde; der Satz sagt das.
- **Naechste Stufe:** Schritte aus dem Kopf von `lexware-angebote-ablegen.mjs` in die Routine übernehmen, dann einschalten.
