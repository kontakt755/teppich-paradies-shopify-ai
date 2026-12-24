## 2026-12-24 · Ladenpost: Dauer der Prüfung vor dem Senden steht im Protokoll

- **Geaendert:** Vor jedem Senden sucht die Ladenpost höchstens fünf Sekunden im Ordner „Gesendet“, ob schon aus Outlook
  geantwortet wurde. Ob die Zeit am echten Postfach reicht, war nirgends zu sehen. Jetzt steht je Prüfung eine Zeile im
  Dienstprotokoll, z. B. `[ladenpost-suche] fertig 840 ms, 1 Empfänger`. Ausgänge: fertig, Frist erreicht, übersprungen,
  fehlgeschlagen. Nie Adresse, Betreff oder Name. Ein Fehler beim Protokollieren hält keine Mail auf.
- **Getestet:** `ladenpost-luecken.test.mjs` („Suchdauer vor dem Senden“), `ladenpost-suchdauer-dienst.test.mjs` (der Dienst selbst über HTTP, nachgebauter Mailserver, auch bei nicht beschreibbarem Protokoll), `npm run -s ladenpost:monat`, `npm run -s pruefen`.
- **Risiken/Annahmen:** eine Zeile mehr je gesendeter Mail im Dienstprotokoll, sonst ändert sich nichts.
- **Nächste Stufe:** nach der ersten Woche im Parallelbetrieb die Zeilen auswerten und die Frist bestätigen oder ändern.
