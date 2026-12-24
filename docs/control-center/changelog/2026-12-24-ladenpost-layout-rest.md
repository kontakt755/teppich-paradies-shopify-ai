## 2026-12-24 · Ladenpost: Sprung zur Mail am Handy feiner, Rückgängig und Zustellmeldungen

- **Geaendert:**
  - Handy (bis 860 px): Wer rollt oder in ein Feld tippt, während die Mail lädt, wird nicht mehr an den Mailanfang
    zurückgeholt. Sonst liegt der Fokus nach dem Sprung auf der Mailüberschrift (Tastatur, Bildschirmleser) und bleibt
    dort, wenn der Kunde nachlädt; ein Fokusring erscheint nur bei Tastaturbedienung.
  - „Zurück zur Liste“ rollt nur an die gemerkte Stelle, wenn es dieselbe Liste ist; nach Suche oder Ordnerwechsel
    bleibt die Seite, wo sie ist.
  - „Nicht im Laden“ → „Entfernen“ verdrängt ein noch offenes „Rückgängig“ nach „Erledigt“ nicht mehr.
  - Meldungen des Mailservers, die nur eine Verzögerung melden (Betreff wie „Delivery Status Notification (Delay)“,
    „Zustellung verzögert“), heißen „Zustellung verzögert“ statt „Mail kam nicht an“.
- **Getestet:** Ansichtstests (Rollen oder Feld beim Laden, Fokus und Neuzeichnen, alte Stelle nur bei gleicher
  Liste, Rückgängig bleibt, Betreffe für Verzögerung und Fehlschlag, Scroll Anchoring nur am Handy); Browser im
  Vorführsystem bei 390 bis 1920 px (Mailanfang sichtbar, Fokus auf der Überschrift bei 390/768). Rückbauten rot.
- **Risiken/Annahmen:** Verzögerung wird nur am Betreff erkannt; ein Server mit anderem Wortlaut bleibt bei „Mail kam
  nicht an“ (die vorsichtigere Angabe).
- **Naechste Stufe:** keine.
