## 2026-12-24 · Ladenpost: „Antwort vorschlagen“, drei Reste aus der Prüfung (Baustein bleibt ausgeschaltet)

- **Geaendert:**
  - **Haken immer sichtbar, wo er verlangt wird.** Er steht jetzt über „Senden“, sobald Text aus einem Vorschlag in der Mail
    ist: auch nach „Als neue Mail weiterschreiben“ und auch, wenn der Schalter inzwischen aus ist und die angefangene Mail
    noch im Browser liegt. Erkennt erst der Server den Text (Vorschlag verworfen, Satz selbst wieder geschrieben), meldet er
    `kiHaken`, und die Ansicht blendet den Haken ein. Anrede und reine Höflichkeitssätze zählen nicht mehr als Erkennung.
  - **Lieferantennamen vollständig oder kein Vorschlag.** Zusätzlich zu den Stammdaten liest der Schutz
    `$TP_PRIVAT_DIR/lieferanten/weitere-namen.json` (`{"namen": ["Name", "Zweiter Name"]}`) für Lieferanten ohne eigenen
    Eintrag. Fehlt eine der beiden Listen, ist sie kaputt oder leer oder hat ein Lieferant keinen Namen, gibt es keinen
    Vorschlag, sondern eine klare Meldung; die Mail geht dann nicht an die KI. Auch „Name-Ware“ und „Namens Ware“ werden
    markiert, Namen bis drei Zeichen nur in genau dieser Schreibweise.
  - **Schalter im Sendeweg mit Test gehalten:** mit Schalter aus sperrt weder das Feld `ki` noch ein gemerkter Vorschlag.
- **Getestet:** `docs/ai-dashboard/tests/ladenpost-ki.test.mjs`, `operations/tests/ladenpost-ki-gegenbeispiele.test.mjs`
  (nachgebaute KI-Antworten, erfundene Namen); jede Korrektur einzeln zurückgebaut, der zugehörige Test wird rot.
- **Risiken/Annahmen:** Ein Lieferant, der in keiner der beiden Listen steht, bleibt unmarkiert; ob die Liste vollständig ist,
  kann das Programm nicht wissen. Frei formulierte Zusagen ohne Signalwort erkennt der Schutz weiter nicht, dafür sind Lesen
  und Haken da.
- **Nächste Stufe:** Vor dem Einschalten die Liste der weiteren Namen im Privatordner anlegen; einschalten entscheidet der
  Inhaber (q-chat-12).
