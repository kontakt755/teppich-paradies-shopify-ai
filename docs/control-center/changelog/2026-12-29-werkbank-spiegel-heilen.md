## 2026-12-29 · Wünsche aus ChatGPT und vom Handy kommen wieder in der Werkbank an

- **Geaendert:** Schreibt jemand direkt in den Ordner `eingang/` des zweiten Werkbank-Repositorys, übernimmt der stündliche Stand-Dienst die Datei jetzt selbst. Vorher blieb der Spiegel ab dem ersten solchen Eintrag stehen: Der Betriebsstand dort war 18 Tage alt, 11 Dateien kamen nie an.

- **Getestet:** Zwei neue Tests mit echten Git-Repositorys (Übernahme; Abweichung ausserhalb von `eingang/` wird nie übernommen), `npm run -s pruefen`.

- **Risiken/Annahmen:** Übernommen wird nur, wenn dort ausschliesslich `eingang/` abweicht; sonst bleibt der Hinweis „nicht aktualisiert“ und ein Mensch schaut nach. Nie force.

- **Nächste Stufe:** keine.
