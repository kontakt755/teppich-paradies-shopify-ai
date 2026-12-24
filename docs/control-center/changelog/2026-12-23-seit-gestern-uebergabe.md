## 2026-12-23 · Seit gestern und Feierabend-Übergabe, Zeile Kundenanliegen

- **Geaendert:**
  - Laden (`#/laden`) und Heute: oben die Karte „Seit gestern“. Zuerst die Übergabe vom Vorabend, dann bezahlte
    Warenbestellungen, was seitdem rot geworden ist, neue Rückrufe und Anfragen, was heute fällig ist. Höchstens fünf
    Zeilen, jede führt per Klick zum Vorgang, der Rest als „N weitere – alle ansehen“.
  - Knopf „Feierabend-Übergabe“: zeigt, was heute erledigt wurde, was offen ist und bei wem, was rot geblieben ist,
    dazu das Feld „Für morgen“ und große Namensknöpfe. Gespeichert wird ein Eintrag in der bestehenden Laden-Ablage
    (wer, wann); wer am selben Tag noch einmal übergibt, ändert seinen Teil, eine zweite Person ergänzt ihren.
    Am Morgen mit einem Klick „Gelesen“.
  - Der zweite Platz sieht eine neue Übergabe nach spätestens einer Minute. Der Text „Für morgen“ übersteht Neuladen.
  - Heute (Shop-Sicht): Zeile „Kundenanliegen“ mit Rückrufen, Storno vom Lieferanten, Muster nicht lieferbar und neuen
    Verlegeanfragen; jede Zahl führt in ihre Liste.
  - `dashboard:pruefen` kopiert die Laden-Ablagen mit (Aufgaben, Zuständigkeit, telefonisch).
- **Getestet:**
  - Neue Tests `tests/uebergabe.test.mjs` (Ablage, ersetzen statt doppeln, zwei gleichzeitige Übergaben über den
    Server, Rolle „lesen“, Reihenfolge, leerer Tag) und `tests/uebergabe-karte.test.mjs` (Karte, Formular,
    Neuladen beim Tippen, Formular verschiebt sich nicht, Kundenanliegen). `npm run dashboard:test`, `npm run -s pruefen`.
  - `dashboard:pruefen` mit erfundenen Daten für `heute`, `laden`, `heute?sicht=laden` bei 390 und 1440 px: OK, kein
    Überlauf. Klickstrecke mit zwei Plätzen: Neuladen mitten im Tippen, Speichern, zweiter Platz sieht die Übergabe
    nach 59 s, „Gelesen“ leert die Karte, keine JS-Fehler.
- **Risiken/Annahmen:** Jeder offene Tab auf Heute oder Laden fragt einmal pro Minute die Übergaben ab (kleine
  Antwort). „Heute erledigt“ liest das Audit-Protokoll des Tages; was außerhalb des Control Centers erledigt wurde,
  fehlt dort.
- **Nächste Stufe:** Übergabe auf Wunsch zusätzlich per Telegram an den Inhaber.
