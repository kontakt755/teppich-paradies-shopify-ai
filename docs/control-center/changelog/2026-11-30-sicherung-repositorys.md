## 2026-11-30 · Tagessicherung nimmt Auftrags-App und Gedächtnis mit, Warnung bei liegendem Gedächtnis

- **Geaendert:** Die tägliche Sicherung enthält je ein geprüftes `git bundle --all` der Auftrags-App und des Gedächtnis-Vaults. Fehlt eines, läuft die übrige Sicherung weiter und „Heute“ zeigt gelb „Sicherung ohne …“. Der Systemzustand warnt, wenn Stände des Gedächtnisses seit mehr als 24 Stunden nicht hochgeladen sind.
- **Getestet:** `operations/tests/sicherung-repositorys.test.mjs`, `docs/ai-dashboard/tests/api.test.mjs`, `npm run -s pruefen`; Wiederherstellungsprobe in einem Temp-Ordner (`operations/README.md`, „Wiederherstellungsprobe“).
- **Risiken/Annahmen:** Uncommittete Änderungen sind nicht im Bundle; ihre Anzahl steht im Protokoll der Sicherung. Das Tagesarchiv wächst um rund 7 MB. Wirksam erst, wenn der Dienst-Checkout den Stand übernommen hat.
- **Naechste Stufe:** keine.
