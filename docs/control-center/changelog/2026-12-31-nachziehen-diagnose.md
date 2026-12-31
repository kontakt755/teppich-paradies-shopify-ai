## 2026-12-31 · Dashboard-Update: Statusbefehl nennt Sperrgrund und nächsten Schritt (#3621)

- **Geändert:** `npm run -s betrieb:nachziehen -- --status` zeigt zusätzlich, ob der letzte Stand von main gesperrt ist, warum, und was als Nächstes zulässig ist (nächster Lauf von selbst, einmalige Nachprüfung mit Uhrzeit oder erst ein neuer Commit). Prüfung, Wiederholung, Übernahme und Meldungen im Dashboard sind unverändert.
- **Getestet:** Fünf neue Tests in `operations/tests/betrieb-nachziehen.test.mjs`, vier davon mit echtem git und gestellter Uhr: Zeitlimit, Last, rote Prüfung und Sperre ohne Folgecommit.
- **Risiken/Annahmen:** Der Befehl liest nur den gespeicherten Stand und holt nichts von GitHub. Ob die einmalige Nachprüfung im Dienst eingeschaltet ist, kann er nicht sehen.
- **Nächste Stufe:** keine. Der Schalter für die einmalige Nachprüfung (`TP_NACHZIEHEN_NEU_PRUEFEN=1`) ist seit dem 25.12.2026 im eingerichteten Dienst gesetzt.
