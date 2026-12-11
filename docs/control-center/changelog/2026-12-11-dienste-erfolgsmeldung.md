## 2026-12-11 · Erfolgsmeldung für 13 getaktete Dienste, Nachfassen wiederholt Postfach-Zeitlimit

- **Geaendert:** 24 der 40 Mac-Dienste schrieben keine Erfolgsmeldung; fiel einer still aus (nie
  gestartet, hängt, scheitert dauernd), sah das niemand. Neue Hülle `operations/scripts/dienst-status.mjs`
  startet den eigentlichen Befehl, reicht Ausgabe und Exit-Code durch und schreibt danach
  `routinen/dienste/<name>.json`. 13 getaktete Dienste starten jetzt darüber (Liste `DIENST_HUELLEN` in
  `operations/lib/routinen.mjs`: angebote, auslauf, ausschreibungen, bestand-lieferant-i, google-antworten,
  google-bewertung, kettel-whatsapp, nachfassen, nachziehen, preisfilter, sicherung, sicherung-ausser-haus,
  zugaenge). Sie erscheinen damit in Control Center, Stand-Datei, Sekretär und `automationen:uebersicht`
  mit letztem Erfolg und werden nach gut zwei Takten ohne Erfolg als stumm gemeldet. Einrichten:
  `bash operations/scripts/dienste-einrichten.sh --erfolgsmeldung`.
  Muster-Nachfassen: Scheitert die Postfach-Suche an Zeitlimit oder Verbindungsabbruch, folgt genau ein
  zweiter Versuch (am 11.12. ging deshalb nichts raus); andere Fehler brechen wie bisher sofort ab.
- **Getestet:** `operations/tests/dienst-status.test.mjs` (Aufruf, Exit-Weitergabe, Status, Vorlagen je
  Hülle, stumm ohne Lauf), zwei neue Fälle in `docs/ai-dashboard/tests/nachfassen-versand-api.test.mjs`
  (am alten Stand rot), `npm run -s pruefen` grün.
- **Risiken:** Sicherung und Sicherung außer Haus laufen beim Neuladen einmal (RunAtLoad). Dauerdienste
  (KeepAlive) und Dienste ohne Vorlage (aufgaben, shopwache, social, fluffy) bleiben ohne Hülle.
- **Naechste Stufe:** Vorlagen für aufgaben, shopwache und social anlegen und ebenfalls einhüllen.
