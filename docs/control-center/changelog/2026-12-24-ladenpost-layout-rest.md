## 2026-12-24 · Ladenpost: Sprung zur Mail am Handy feiner, Rückgängig und Zustellmeldungen

- **Geaendert:**
  - Handy (bis 860 px): Wer rollt oder in ein Feld tippt, während die Mail lädt, wird nicht mehr an den Mailanfang
    zurückgeholt. Sonst liegt der Fokus nach dem Sprung auf der Mailüberschrift (Tastatur, Bildschirmleser) und bleibt
    dort, wenn der Kunde nachlädt (auch wenn ein Entwurf zur Mail offen ist); ein Fokusring erscheint nur bei
    Tastaturbedienung.
  - „Zurück zur Liste“ rollt nur an die gemerkte Stelle, wenn es dieselbe Liste ist; nach Suche oder Ordnerwechsel
    bleibt die Seite, wo sie ist.
  - „Nicht im Laden“ → „Entfernen“ verdrängt ein noch offenes „Rückgängig“ nach „Erledigt“ nicht mehr.
  - Meldungen des Mailservers heißen „Zustellung verzögert“ statt „Mail kam nicht an“, wenn alle offenen Meldungen zu
    der Adresse am Betreffanfang eine Verzögerung nennen („Delivery Status Notification (Delay)“, „Delivery delayed:“,
    „Zustellung verzögert:“ …) und keine ein Wort für Fehlschlag enthält. Ist auch nur eine Meldung endgültig, oder
    steht „verzögert“ nur im angehängten Originalbetreff, bleibt es bei „Mail kam nicht an“.
- **Getestet:** Ansichtstests (Rollen oder Feld beim Laden, Fokus und Neuzeichnen, alte Stelle nur bei gleicher
  Liste, Rückgängig bleibt, Betreffe und mehrere Meldungen für Verzögerung und Fehlschlag, Scroll Anchoring nur am Handy); Browser im
  Vorführsystem bei 390 bis 1920 px (Mailanfang sichtbar, Fokus auf der Überschrift bei 390/768). Rückbauten rot.
- **Risiken/Annahmen:** Verzögerung wird nur am Betreffanfang erkannt; ein Server mit anderem Wortlaut bleibt bei „Mail
  kam nicht an“ (die vorsichtigere Angabe). Wird bei offenem „Rückgängig“ nach „Erledigt“ eine Abwesenheit entfernt, hat
  sie keinen eigenen Rückweg (neu eintragen).
- **Naechste Stufe:** keine.
