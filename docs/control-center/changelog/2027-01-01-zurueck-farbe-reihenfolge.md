## 2027-01-01 · Teppich nach Maß: Nach „Zurück“ rechnet auch Chrome sicher mit der sichtbaren Farbe

- **Geändert:** Nachbesserung zu #3725 (`blocks/color-swatch-picker.liquid`). Chrome ruft die Hörer auf „Zurück“ in der Reihenfolge ihrer Anmeldung auf. Meldete sich die Farbwahl nach dem Rechner an (neu geladener Abschnitt), blieb der Preis der alten Farbe stehen. Jetzt meldet sie die sichtbare Farbe danach noch einmal an alle Rechner.
- **Getestet:** `qa/tests/tp-einfass-verlauf-browser.test.mjs` schlägt ohne die Korrektur in Chromium jedes Mal fehl (vorher nur zufällig) und ist mit ihr grün, auch 64-mal mit gebremstem Prozessor. `qa/tests/einlegen-ohne-doppelkauf.test.mjs` kürzt nur noch die Wartezeit beim Einlegen, nicht die beim Nachsehen im Warenkorb: Das brach am 01.01.2027 zwei Vorschau-Läufe ab.
- **Risiken/Annahmen:** In der üblichen Reihenfolge der Produktseite (Farbwahl zuerst) trat der Fehler auch gebremst nicht auf. Nicht am echten Android-Gerät geprüft.
- **Nächste Stufe:** geht mit dem zweiten Neujahrs-Paket (#3744) live.
