## 2026-12-07 · Muster nachfassen: kein zweiter Versand, wenn der Mailserver nicht mehr antwortet

- **Geändert:** Bleibt beim Nachfassen („Jetzt senden“ und automatischer Lauf) die Antwort des Mailservers aus, nachdem er die Nachricht schon angenommen hat, bleibt der Protokolleintrag „sendet“ (mit Vermerk `unklar`) statt „fehler“. Damit geht dieselbe Nachfrage weder per Klick noch im nächsten Lauf ein zweites Mal raus. Die Meldung sagt „Unklar, ob die E-Mail rausging … bitte im Postfach (Gesendet) nachsehen“. Der nächste Lauf trägt die Zeitleiste nach, mit dem Zusatz „Zustellung unklar, bitte im Postfach nachsehen“. Eine eindeutige Ablehnung (Code vom Mailserver) bleibt „fehler“ und darf erneut gesendet werden. Gleiches Muster wie die Terminmail (#2650). Closes #2651.
- **Getestet:** `node --test docs/ai-dashboard/tests/nachfassen-versand-api.test.mjs` (16 grün, davon 2 neu mit der SMTP-Attrappe `stummNachDaten`; beide scheitern ohne die Änderung), `npm run -s pruefen`.
- **Risiken/Annahmen:** „Unklar“ heißt meist zugestellt; deshalb trägt der nächste Lauf die Zeitleiste nach, statt die Bestellung offen zu lassen.
- **Nächste Stufe:** keine.
