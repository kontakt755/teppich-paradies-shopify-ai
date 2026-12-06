## 2026-12-06 · Sekretär: Bestellungen, Versand und Zuschnitt im Bündel, Antworten per Telegram

- **Geaendert:** Das Bündel zeigt die echten Daten der drei Module. „Zu entscheiden“: je Bestellvorschlag eine
  Zeile (B-Nummer, Bestellung, Lieferant, Vorschlag, Alternativen) plus Antwortzeile („B3 ja“, „B3 2“,
  „B3 selbst“, „B3 später“). „Heute versenden“: V-Nummern plus Antwortzeile („V3 GLS …“, „V3 Spedition …“,
  „V3 abgeholt“); unklare Buchungen stehen dort als Eskalation. „Zuschnitt“: Mails ohne bestätigten Versand,
  dazu die Zahl der heute gesendeten. Antwortzeilen lösen nie allein eine Nachricht aus. Nach dem Senden meldet
  der Sekretär dem Bestell-Assistenten genau die gezeigten Vorschläge (mit Fingerabdruck); nur auf diese Fassung
  nimmt er ein „Ja“ an. Der Telegram-Abholer versteht nach dem Notizbuch Versandnummern und Bestellantworten,
  schreibt nur die Entscheidungsdateien und meldet Ergebnisse des Bestell-Assistenten einmal nach.
- **Getestet:** `operations/tests/sekretaer.test.mjs` (echte Rückgabeformen, Hilfezeilen, Gezeigt-Meldung),
  `operations/tests/auszug-telegram.test.mjs` (V-Befehl einmalig, B-Antworten, Nachmeldung genau einmal),
  `npm test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Gebucht und bestellt wird weiter ausschließlich im Dashboard-Dienst. Solange der
  Bestell-Assistent nicht in `main` ist, bleiben „B…“-Antworten wie bisher unbeantwortet. Der erste Lauf meldet
  keine alten Bestellergebnisse nach.
- **Nächste Stufe:** Bestell-Assistent mergen und Schalter setzen; Etiketten automatisch, sobald GLS- und
  DHL-Zugänge da sind.
