## 2026-12-23 · Angebote nachfassen: eigene Antworten ohne Angebotsnummer werden erkannt

- **Geaendert:**
  - „Kunde wartet auf uns“ übersah Antworten ohne Angebotsnummer, wenn Lexware keine E-Mail-Adresse geliefert hatte. Der
    Abgleich lernt die Adresse jetzt aus einer Mail mit der Nummer im Betreff – nur, wenn sie eindeutig ist.
  - Eigene Antworten zählen auch, wenn sie in einem Themenordner von verkauf@ abgelegt sind; `googlemail.com` gilt als
    `gmail.com`; Belegversand (Rechnung, Mahnung, Lieferschein …) gilt nicht als Antwort,
    ebenso wenig eine Mail mit Nummer an jemanden, der nicht als Kunde bekannt ist (Verleger, Lieferant).
  - Zeile zeigt „Zuletzt von uns geschrieben am …“; über der Liste steht, bei wie vielen Kunden die Lexware-Adresse fehlt.
  - Vertraulichkeit unverändert: Was erst aus kontakt@ gelernt wurde, geht nur in den Inhaber-Stand.
- **Getestet:** `docs/ai-dashboard/tests/angebote-abgleich-fix.test.mjs` (erfundene Daten, vorher rot), Trockenlauf nur lesend.
- **Risiken/Annahmen:** Der Abgleich bleibt ausgeschaltet. Telefon, WhatsApp und Gespräche im Laden erkennt er nie; dafür
  gibt es den Knopf „Gesprochen“. Ein Lauf dauert rund doppelt so lange (zweite Suche), bleibt aber unter einer Minute.
- **Naechste Stufe:** Kontaktablage über die Lexware-Routine füllen, danach den Schalter `angeboteAbgleich` einschalten.
