## 2026-12-03 · Knöpfe und Kleinigkeiten ruhiger (wie der Shop)

- **Geändert:** Nur `stile/optik.css`, nur Aussehen. Zwei Rundungen für alles: Knöpfe und Felder 6 px
  (`--r-knopf`), Flächen 10 px (`--r-flaeche`, zugleich `--radius`) – vorher 8 bis 16 px gemischt. Knöpfe flach:
  kein Schatten, kein farbiges Glühen am Hauptknopf, kein Eindrücken beim Klick; die Foto-Hochladefläche hebt
  sich nicht mehr an. Kleinüberschriften und Tabellenköpfe in normaler, halbfetter Schrift statt Versalien mit
  Sperrung. Gleiche Form auch für `.heute-hg-knopf`, `.ml-treffer-knopf`, `.toast-knopf`, „Nach oben“, Suche,
  Reiter und Eingabefelder. Vorbild: Shop V10 vom 03.12.2026.
- **Getestet:** `npm run dashboard:pruefen` (Heute, Bestellen; 1440 und 390 px) vor und nach der Änderung:
  kein Überlauf, keine JS-Fehler; die Meldung „lädt nach 6 s noch“ stand schon vorher. `npm run -s pruefen`.
- **Risiken/Annahmen:** Abschalten wie bisher mit einer Zeile (`<link>` auf `optik.css` in `index.html`).
- **Nächste Stufe:** keine geplant.
