## 2026-12-25 · Laden-Bestellungen: Angebotsnummer und Kundenname als Kommission sind Pflicht

- **Geändert:** „Bestellen → Aus Angebot“ gibt einen Bestelltext nur noch heraus, wenn Angebotsnummer und Kundenname
  feststehen; beides steht als Kommission („AG123 Mustermann“) in jeder Position und im Betreff. Sonst steht dort, was
  fehlt. Die Hilfe „Beim Lieferanten bestellen“ nennt die Regel für Bestellungen per Mail, Telefon und Portal
  (Entscheidung des Inhabers). Shop-Bestellungen und das Kettelmaß in der Referenz bleiben unverändert.
- **Getestet:** fehlender Name, falsche Nummer, Kettler-Weg, Wiedererkennung in der Lieferantenpost, Shop-Bestellmail
  unverändert; `npm run -s pruefen` grün.
- **Risiken/Annahmen:** Der Reiter „Aus Angebot“ ist noch ausgeschaltet. Was der Laden frei bestellt, sieht das Programm
  nicht; dort wirkt die Regel nur als Anweisung.
- **Nächste Stufe:** Anteil der Auftragsbestätigungen mit Angebotsnummer nach vier Wochen nachzählen.
