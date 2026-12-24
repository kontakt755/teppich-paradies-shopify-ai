## 2026-12-24 · Stornos überall gleich gezählt, Sicherung und Service-Anfragen abgesichert

- **Geaendert:** Eine versendete Warenbestellung mit offenem Storno vom Lieferanten zählt jetzt auch in der Menüzahl, in der Kachel
  „Bestellungen bearbeiten“ und unter „Warenbestellungen“ auf „Heute“, wie schon in der Liste. „Storno erledigt“ steht namentlich in
  der Feierabend-Übergabe. Die Tagessicherung enthält zwei weitere Ladenpost-Dateien; der Test dazu erkennt mehr Schreibweisen.
  Service-Anfragen werden unter einer Sperre geschrieben, damit bei zwei gleichzeitigen Schreibern nichts verloren geht; hat jemand
  eine Anfrage während des Postfach-Abrufs weitergesetzt, bleibt sein Stand. AB-Abgleich (Schalter bleibt aus): Ein offener Punkt
  an einer anderen Position hält eine geklärte Abweichung nicht mehr fest.
- **Getestet:** `npm test`, jeder Punkt mit Rückbau-Nachweis; drei Prozesse schreiben gleichzeitig 120 Anfragen. Browser mit
  erfundenen Daten bei 390 und 1440 px: vorher Menü 2 und Liste 3, jetzt überall 3, nach „Storno erledigt“ überall 2.
- **Risiken/Annahmen:** Die Zahl im Menü kann steigen, sobald die Belege geladen sind. Dateiformate sind unverändert. Klicks in der
  Ladenpost stehen noch nicht in der Feierabend-Übergabe.
- **Nächste Stufe:** Ladenpost-Klicks ins Protokoll aufnehmen.
