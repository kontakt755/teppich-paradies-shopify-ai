## 2026-12-24 · Ladenpost-Monatslauf: Outlook, kontakt@ und der echte Postweg laufen mit

- **Geaendert:** nur Tests, das Programm ist unverändert.
  - `npm run -s ladenpost:monat` hat einen weiteren Monat: 600 Vorgänge gegen den nachgebauten Mailserver (echter Lese- und
    Schreibweg statt Attrappe). Daneben antwortet, verschiebt und löscht Outlook, kontakt@ antwortet dazwischen, es gibt
    Weiterleitungen, Kopien, große Anhänge, liegen gebliebene Entwürfe, falsche Namen, Suche, Neustarts, Monatswechsel,
    Zeitumstellung und Ostern. Jeder Vorgang bekommt ein Urteil (ohne Befund oder welcher).
  - Acht kleinste Nachstell-Tests „Weg 10“ bis „Weg 15“ halten fest, was heute noch offen ist (Papierkorb ohne „Ich bin“,
    übersehener Nachtrag, „Als neue Mail weiterschreiben“, Blindkopie, kontakt@ mit verkauf@ in Kopie, Umlaut-Adresse,
    „Wieder melden“ ohne „Ich übernehme“).
  - Im normalen Testlauf läuft eine kurze Woche davon mit.
- **Getestet:** `npm run -s ladenpost:monat` mit 2, 3 und 4 Mitarbeitern und mit Outlook daneben, `npm run -s pruefen`.
- **Risiken/Annahmen:** Outlook funkt im Simulator absichtlich viel öfter dazwischen als im Alltag; die Zahlen sagen, was passieren kann, nicht wie oft.
- **Nächste Stufe:** die Korrekturen zu Weg 10 bis 15; dann werden die Tests mit „(offen)“ umgeschrieben.
