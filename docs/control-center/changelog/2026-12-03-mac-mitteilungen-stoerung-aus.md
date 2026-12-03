## 2026-12-03 · Keine Mac-Mitteilung mehr bei gestörten Routinen

- **Geändert:** Gestörte Routinen (Postfach, Entwürfe, Fehlermeldungen, Claude-Anmeldung, Datenstand,
  Codex-/Claude-Stand, Musterkunden-Liste, Mail-Entwürfe, GEL-Diesel) melden sich nicht mehr zusätzlich als
  Mac-Mitteilung; sie stehen als rotes To-do auf „Heute“ (Inhaber 03.12.2026, w-506). Neuer, stiller
  Standard-Meldeweg `stoerungMitteilung()` in `operations/lib/mac-mitteilung.mjs`. Hinweise ohne Gegenstück
  auf „Heute“ (Zugänge, Monteur-App-Spiegel, Speicher, Google-Bewertungen, neue Liste, Lexikon) bleiben.
- **Getestet:** `npm run -s operations:test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Wer das Control Center nicht öffnet, bemerkt eine gestörte Routine erst dort; die
  Shop-Kontrolle und „Heute“ zeigen sie weiter rot.
- **Nächste Stufe:** keine.
