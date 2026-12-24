## 2026-12-24 · Ladenpost: Test der Sendesperre ohne feste Wartezeit

- **Anlass:** Der Test „Senden: schon beantwortet fragt nach, auch bei zwei gleichzeitigen Antworten“ wurde in der CI an PR 3489
  rot, lokal war er grün. Er wartete fest 20 ms und nahm an, dass die erste Antwort bis dahin die Sendesperre hat. Auf dem
  langsamen CI-Rechner war die zweite zuerst an der Sperre. Sie ging raus, die erste bekam 409, und der Test erwartete es
  umgekehrt. Am Shop selbst lag kein Fehler: Prüfung und Sperre laufen ohne Unterbrechung, es geht immer genau eine Antwort raus.
- **Geaendert:** nur Tests, in `docs/ai-dashboard/tests/ladenpost.test.mjs`
  - Die zweite Antwort startet erst, wenn die erste nachweislich beim Mailserver-Ersatz ist.
  - Neu ist der umgekehrte Fall: Die zweite ist zuerst an der Sperre, die erste bekommt 409, genau eine Mail geht raus.
  - Neu ist auch der Fall „beide im selben Augenblick“: Er schlägt an, sobald zwischen Prüfung und Sperre eine Lücke entsteht.
  - Die drei Tests haben eine Zeitgrenze von 10 s, damit eine kaputte Sperre rot wird statt die CI aufzuhalten.
- **Getestet:**
  - Alte Fassung mit 60 ms langsamerer erster Sendung: derselbe Fehler wie in der CI. Neue Fassung damit: grün.
  - Sperre entfernt: drei Tests rot. Lücke zwischen Prüfung und Sperre eingebaut: der Augenblick-Test rot.
  - 200 Läufe ruhig und 200 Läufe unter Last.
- **Risiken/Annahmen:** keine; der Betriebscode ist unverändert.
- **Nächste Stufe:** Der Test „Hauptpostfach: nur eine echte Antwort …“ wartet ebenfalls fest 20 ms (Z. 319). Er ist nicht
  umgebaut, sondern nur gemeldet.
