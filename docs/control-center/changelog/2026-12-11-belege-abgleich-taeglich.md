## 2026-12-11 · Belege-Eingang gleicht nach jedem neuen Bank-Export ab

- **Geaendert:** Der halbstündliche Dienst `belege-eingang` gleicht jetzt auch ohne neue Belege einmal neu
  ab, sobald ein Bank-Export (FinTS-Abruf morgens, Telegram) jünger ist als die letzte Liste von
  `belege:bank`. So zeigt die Liste der Buchungen ohne Beleg jeden Tag den aktuellen Stand, nicht erst nach
  dem nächsten Beleg.
- **Getestet:** neuer Fall in `operations/tests/belege-eingang.test.mjs` (einmal abgleichen, danach nicht
  mehr, Probe nie), `npm run -s pruefen`.
- **Risiken:** Ein Abgleich mehr pro Export; schreibt nur die privaten Listen unter `belege-archiv/bank/`.
- **Nächste Stufe:** Die Liste der fehlenden Belege im Control Center oder per Telegram zeigen.
