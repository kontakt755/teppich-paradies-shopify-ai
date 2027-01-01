## 2026-12-30 · Warenkorb: Zusatz einzeln entfernen, Sperre löst sich, Fläche mit „m²“

- **Geändert:** Funde aus dem Kundentest vom 30.12.
  - Wer im Warenkorb die Fußleiste, Haftunterlage, Holzleiste oder die Schrauben entfernt, behält den Boden bzw. die Treppenkante. Vorher war der ganze Kauf weg. Umgekehrt gehen die Zusätze weiter mit dem Hauptartikel weg. Kettelung, Formzuschlag, Zuschnitt und Sperrgut bleiben fest verbunden.
  - Wer gleich nach dem Einlegen eines Maßteppichs auf den Warenkorb wechselte, sah „Bestellung nicht möglich“, bis er selbst „Erneut abgleichen“ wählte. Jetzt löst sich die Sperre von allein.
  - Der Paketrechner nimmt „24 m²“ und „18,5 qm“ an. Vorher stand der richtige Preis da, der Kauf wurde aber abgelehnt.
- **Getestet:** neue Fälle in vier Testdateien, am alten Stand rot; `npm run -s pruefen`; geänderte Skripte im Test-Browser über den echten Shop gelegt (Desktop, Handy, iPhone-WebKit).
- **Risiken/Annahmen:** Am Zusatz steht nur noch „Gehört zu …“ ohne „wird gemeinsam entfernt“. Preise und Mengen ändern sich nicht. Nicht am echten iPhone geprüft.
- **Nächste Stufe:** live erst ab 04.01.2027 und nur mit Ja des Inhabers (Warenkorb).
