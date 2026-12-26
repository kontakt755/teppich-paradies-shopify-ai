## 2026-12-23 · Heute: Befund eines Dienstes gelb statt „Mac-Dienst gestört“

- **Geändert:** Ein Mac-Dienst, der sauber läuft, aber etwas gefunden hat (Zustellung kontakt@ → verkauf@: Weiterleitung
  fehlt; Preisverlauf: Bezugspreis zu hoch), steht als gelbes To-do „<Dienst>: Befund“ statt als rotes „Mac-Dienst
  gestört“. Grundlage: die Hülle `operations/scripts/dienst-status.mjs --befund <exit>` schreibt `befund: true` und den
  Hinweis in den Status. Dazu überwacht der Status jetzt auch Preisverlauf, Betriebskennzahlen, Shop-Wache,
  Social-Takt/-Tageslauf und die KI-Brücke.
- **Eigener Exit-Code (25.12.2026):** Befunde melden die Skripte mit Exit 10, nicht mit 1. Ein Absturz (Exit 1) bleibt damit rot.
  Ein Befund behält seine eigene Zeile, auch wenn weitere Technik-Meldungen zu „Technik: N Störungen“ gebündelt werden.
- **Getestet:** `docs/ai-dashboard/tests/ki-stand-todo.test.mjs` (neuer Fall), `operations/tests/dienst-status.test.mjs`,
  `npm run -s pruefen`. Nicht im Browser angesehen (nur eine Zeile in der vorhandenen To-do-Liste).
- **Risiken/Annahmen:** Wirkt erst, wenn die Plists neu eingespielt sind (`bash operations/scripts/dienste-einrichten.sh
  --erfolgsmeldung`, `--postfach-zustellung`, `bash social/scripts/dienste-einrichten.sh`); bis dahin bleibt alles wie bisher.
- **Nächste Stufe:** fluffy, fluffy-auftraege und postfach-relais liegen in eigenen Repositorys und brauchen dort dieselbe Hülle.
