## 2026-12-11 · Rechnungs-Archiv: Portal-Belege und Scans ablegen (belege:hand)

- **Geaendert:** Rechnungen, die nicht per Mail kommen (Google Ads, SumUp, eBay, Amazon …), und Scans
  von Papierbelegen lassen sich mit `npm run -s belege:hand` in den Monatsordner des Archivs legen.
  Fehler behoben: Handbelege ohne Mail (z. B. das Foto der Steuerbüro-Rechnung vom 24.11.) wurden beim
  nächsten `belege:monat`-Lauf als „nicht mehr gefunden“ markiert und fielen aus Druck-PDF und Bankabgleich.
- **Getestet:** `operations/tests/belege-hand.test.mjs` (4 Tests), neuer Fall in
  `operations/tests/belege.test.mjs` (am alten Stand rot), `npm run -s pruefen` grün; Probelauf mit den
  Google-Ads- und SumUp-Downloads November.
- **Risiken:** Nummer und Betrag kommen aus dem PDF-Text; wo sie fehlen, steht „Prüfen“ wie bei Mail-Belegen.
- **Nachtrag:** `belege:hand` nimmt auch E-Rechnungen als XML (ZUGFeRD/XRechnung), z. B. den Download aus Lexware.
- **Naechste Stufe:** Druck-PDF in der Reihenfolge der Kontobuchungen, nach Rückmeldung des Steuerbüros.
