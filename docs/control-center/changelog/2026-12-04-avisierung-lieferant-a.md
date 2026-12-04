## 2026-12-04 · Avisierung von Lieferant A an den Kunden hakt automatisch ab

- **Geändert:** Auf Wunsch des Benutzers („Ja einbauen“, Auswahl „Avisierung von Lieferant A“). Nennt die Avisierung
  („… wird Ihnen angeliefert! Adresse: …“) genau eine Bestellung und stehen Postleitzahl und Straße der Lieferadresse dieser
  Bestellung in der Adresse der Mail, bucht der Dienst die Bestellung als versendet – wie bei der Hersteller-Rechnung
  auch ohne Schritt „Bestellt“ und ohne Vermerk des Lieferziels. Schalter je Lieferant: `avisIstVersand` in den
  Stammdaten. Avisierung neben Lieferschein gilt nicht mehr als Widerspruch.
- **Getestet:** Erkennung (Kunde, Kettler, wir, Abholung), Vermerklauf und Direktbuchung mit allen Ausschlüssen
  (erfundene Daten); lesende Probe an den echten Belegen: von 12 zugeordneten Avisierungen gehen 2 an den Kunden,
  1 Bestellung davon ist noch offen und würde gebucht. `npm run -s pruefen`.
- **Risiken/Annahmen:** Die Avisierung kommt am Tag der Tour oder am Vortag; der Kunde bekommt die Versandmail also
  bis zu einen Tag vor der Zustellung. Die Adresse wird aus dem Mailtext gelesen (erste 400 Zeichen); ändert der
  Lieferant den Wortlaut, greift die Regel nicht mehr (kein falsches Abhaken, nur keins).
- **Nächste Stufe:** Mengen aus dem PDF der Avisierung lesen, damit auch Bestellungen mit mehreren Positionen gehen.
- Claude-Prüfung (`/code-review` Stufe high, Codex war am Limit): 3 wichtige Befunde und 4 Kleinigkeiten behoben –
  Abgleich mit PLZ und Straße (Kettler im selben Ort), kein bestellweiter Stopp durch die Kunden-Avisierung, zweiter
  Vorgang zählt auch im Vermerklauf als Teillieferung, Anliefertag höchstens vier Tage voraus, erfundene Testdaten.
