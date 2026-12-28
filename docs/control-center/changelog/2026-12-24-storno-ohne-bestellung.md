## 2026-12-24 · Stornos ohne Bestellung sind wieder sichtbar

- **Geaendert:** Storno-Mails, die keiner Bestellung zugeordnet sind, stehen unter Bestellungen oben im Abschnitt „Storno ohne
  Bestellung“ (Datum, Lieferant, Betreff, Mail öffnen, „Storno erledigt“) und zählen auf „Heute“ mit. Seit der Reiter „Belege“
  am 08.12. weg ist, sah sie niemand. Die Rückfrage an der Bestellung sagt jetzt, dass der Dienst nach dem Abhaken wieder
  automatisch vermerken darf.
- **Getestet:** `lieferbelege`, `bestellungen-arbeitsfilter` und `uebergabe-karte` (Tests des Control Centers), nur erfundene
  Daten. Bei 1440 und 390 px angesehen und abgehakt.
- **Risiken/Annahmen:** Zurücknehmen geht im Control Center nicht, deshalb die Rückfrage. Es gibt keine Altersgrenze: Auch
  alte offene Stornos erscheinen, bis jemand sie abhakt.
- **Nächste Stufe:** keine geplant.
