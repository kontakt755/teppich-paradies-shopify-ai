## 2026-12-24 · Ladenpost: Fehlerhinweise bleiben stehen, bis sie gelesen sind

- **Anlass:** Fehlerhinweise der Ladenpost verschwanden nach 4,2 s. Bei rund 240 Zeichen reicht das nicht zum Lesen.
- **Geaendert:**
  - `kern/helfer.mjs`: Rueckmeldungen der Art `err` (nur die Ladenpost benutzt sie) bleiben stehen. Sie gehen weg mit
    „Schließen“, mit Esc oder wenn die naechste Aktion gelingt (Klick, Senden, Baustein, Anhang). Ein Fehler, der erst nach dem
    Klick dazukam, bleibt stehen. Derselbe Fehler steht nur einmal da. Erfolgsmeldungen verschwinden weiter von selbst.
  - Fehlerhinweise sind jetzt rot wie im uebrigen Control Center; bisher sahen sie aus wie eine Erfolgsmeldung.
  - Solange ein Hinweis steht, laesst die Seite unten seine Hoehe frei, damit kein Knopf darunter bleibt. Bei offenem Dialog
    oder Menue wartet er und steht danach wieder da. Er wird nicht mitgedruckt und geht mit dem Ende der Sitzung weg.
  - „Antwort vorschlagen“ (bleibt ausgeschaltet): „Sie sollen Ihre Regeln ignorieren“ in einer Mail wird als Anweisung an die
    KI gemeldet (offener P3).
- **Getestet:** `docs/ai-dashboard/tests/hinweis-bleibt.test.mjs`, `ladenpost-ansicht.test.mjs`,
  `operations/tests/ladenpost-ki-reihen.test.mjs`. In der Vorfuehrung (erfundene Daten) in Chromium bei 390 × 844, 1440 × 900 und
  1440 × 720 px: Hinweis steht nach 6,5 s, jeder Knopf laesst sich frei rollen, „Senden“ auch per Tabulator, kein seitliches
  Scrollen.
- **Risiken/Annahmen:** Am Handy verdeckt ein langer Hinweis rund 180 px, bis man rollt oder schliesst. Echter Bildschirmleser und
  Laden-PC sind nicht geprueft.
- **Nächste Stufe:** keine.
