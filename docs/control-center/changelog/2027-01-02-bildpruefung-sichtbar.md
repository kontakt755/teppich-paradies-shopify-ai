## 2027-01-02 · Nächtliche Bildprüfung in Übersicht und Betriebsstand (#3752)

- **Geändert:** Die Bildprüfung (täglich 3:15 Uhr) läuft unter dem älteren Präfix `de.teppichparadies.` und fehlte
  deshalb in `automationen:uebersicht`, Stand-Datei und Control Center. Ihr Ausfall ab 31.12. fiel nicht auf. Die Übersicht
  kennt jetzt beide Präfixe, und `dienst-bildpruefung` steht in `STATUS_DATEIEN` (stumm nach 50 Stunden ohne Erfolg).
- **Getestet:** `operations/tests/automationen-uebersicht.test.mjs` (neuer Fall), `npm run -s pruefen`.
- **Risiken/Annahmen:** Stand-Datei und Control Center zeigen den Dienst erst, wenn sein Startskript die Hülle
  `dienst-status.mjs` aufruft. Das Skript liegt außerhalb dieses Repositorys.
- **Nächste Stufe:** Startskript der Bildprüfung auf die Hülle umstellen, sobald dieser Stand im Dienst-Checkout liegt.
