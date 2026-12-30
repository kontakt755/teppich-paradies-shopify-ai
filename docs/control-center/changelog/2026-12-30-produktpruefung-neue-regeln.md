## 2026-12-30 · Produktprüfung meldet weitere kritische Lücken

- **Geaendert:** Die stündliche Produktprüfung meldet auf „Heute“ jetzt auch: Produkt aktiv, aber im Shop nicht sichtbar; Paketware ohne m² je Paket oder ohne Stärke bzw. Nutzungsklasse; eine Farbe ohne Bild, obwohl andere Farben eins haben; Teppichboden oder Teppich nach Maß ohne Musterprodukt. Keine zweite Prüfung, kein neuer Dienst.

- **Getestet:** Neue Tests je Regel; Rückprüfung an den Sicherungsständen seit 30.11. (Zahlen im Pull Request), `npm run -s pruefen`.

- **Risiken/Annahmen:** Bekannte Lücken erscheinen nach dem Einschalten einmalig sieben Tage als neu. In sich stimmige, aber falsche Herstellerangaben erkennt die Prüfung nicht.

- **Nächste Stufe:** Fehlende Einkaufspreise melden, sobald der Lexikon-Export sie enthält.
