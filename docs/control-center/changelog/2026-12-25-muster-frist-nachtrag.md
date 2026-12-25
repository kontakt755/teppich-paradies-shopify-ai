## 2026-12-25 · Muster vermutlich beim Kunden: eigener Abschnitt, Nachfrage-Schalter strenger

- **Geändert:** In „Bestellungen“ stehen Musteraufträge nach der 5-Werktage-Frist im eigenen Abschnitt „Muster vermutlich
  beim Kunden“ statt unter „Wartet auf Lieferant“. Wird der Schalter für die Nachfrage-Mail ausgeschaltet, kommt auch keine
  Erinnerung mehr nach. Ein später gelesener Herstellertermin macht einen Altfall nie mailfähig. Doku: „Bestellnachricht“
  ist nur der Klick „als bestellt markieren“, kein Versandbeleg.
- **Getestet:** mehrere Fristen in einem Auftrag, Altfall mit späterem Termin, Ausschalten nach der ersten Nachfrage,
  Restposten nur an Quellprodukt oder Artikelnummer erkannt; `npm run -s pruefen` grün.
- **Risiken/Annahmen:** Trägt jemand nach einer solchen ersten Nachfrage den Versand nach, entfällt die Erinnerung. Wer eine
  Mail selbst verschickt und nur „nachgefasst“ einträgt, bekommt die Erinnerung wie bisher.
- **Nächste Stufe:** Der Inhaber entscheidet über den Schalter.
