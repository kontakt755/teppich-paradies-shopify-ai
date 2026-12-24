## 2026-12-24 · Kettler & Versand: Rollengewicht geschätzt statt gewogen (#3469)

- **Geaendert:** Der Dialog „Kettler & Versand“ verlangt kein Wiegen der Rolle mehr, nur noch das Nachmessen. Bleibt das
  Verpackungsgewicht leer, rechnet die Packhilfe Pappkern und Folie nach der Rollenlänge dazu (0,6 kg je Meter), wie
  schon in „Versand vorbereiten“. Eine eigene Eingabe hat Vorrang, auch 0. Das gespeicherte Packstück zeigt „geschätzt“
  am Gewicht, wenn der berechnete Wert übernommen wurde; alte Packstücke bleiben unverändert.
- **Getestet:** `docs/ai-dashboard/tests/packhilfe-dialog.test.mjs`, `operations/tests/kettelversand.test.mjs`,
  `operations/tests/kettelversand-dialog.test.mjs` (Dialog im Test-Browser), `operations/tests/gel-sendung.test.mjs`.
- **Risiken/Annahmen:** 0,6 kg je Meter ist ein Schätzwert; der Versanddienst wiegt nach. Der Tarifvergleich im Dialog
  rechnet mit diesem Gewicht.
- **Naechste Stufe:** keine.
