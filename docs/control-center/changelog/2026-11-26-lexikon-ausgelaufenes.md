## 2026-11-26 · Lexikon: gelöschte Farben bleiben auffindbar

- **Geaendert:** Jeder Lexikon-Export merkt sich gelöschte Farben und Produkte (`lexikon/entfallen.json` im
  Privatordner). Suche, Produktseite und Befehlspalette zeigen sie als ausgelaufen, ohne Preis und Bestellknopf.
  Neuer Knopf „Ausgelaufene Kollektionen und Farben“. Das Lexikon wird alle 30 statt 60 Minuten erneuert.
  Einmaliger Nachtrag: `node operations/scripts/lexikon-verlauf-nachtragen.mjs --schreiben`.
- **Getestet:** `operations/tests/lexikon-verlauf.test.mjs`, `npm run -s pruefen`, Browserprüfung mit Datenkopie.
- **Risiken/Annahmen:** Farben, die vor dem 14.10.2026 gelöscht wurden, stehen in keinem gespeicherten Stand und fehlen.
- **Nächste Stufe:** Offen.
