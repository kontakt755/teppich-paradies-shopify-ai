## 2026-12-23 · Technik-Freigaben am Laden-PC nur lesen (Entwurf)

- **Geaendert:** Am gemeinsamen Zugang des Laden-PCs sind Technik-Aufgaben (GitHub) nur noch lesbar. Der Server lehnt Änderungen daran ab, die Oberfläche zeigt dort „Ansehen“ und keine Knöpfe dafür. Regel an einer Stelle: `darfTechnikFreigeben()` in `kern/sitzung.mjs`.
- **Getestet:** `tests/rollen-laden-pc.test.mjs` (Server), `tests/technik-freigabe-ansicht.test.mjs` (Detail, Entscheidungen, Dialog, Board), `todos` und `shop-start`. Jeder Test gegen den Stand davor rot.
- **Risiken/Annahmen:** Vor dem Merge braucht der Inhaber einen eigenen Zugang. Die Änderung schützt vor Fehlklicks am gemeinsamen Rechner. `npm run task` und GitHub selbst sind nicht betroffen.
- **Naechste Stufe:** keine geplant.
