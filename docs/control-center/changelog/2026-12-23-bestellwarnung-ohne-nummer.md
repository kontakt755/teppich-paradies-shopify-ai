## 2026-12-23 · Bestellwarnung erkennt Mails ohne Bestellnummer

- **Geändert:** „Bestellt, aber keine Bestellmail gefunden“ schlug auch an, wenn die Bestellmail vorlag, aber keine Bestellnummer im Betreff trug (zwei Fehlalarme). Jetzt zählt auch eine aus kontakt@ oder verkauf@ gesendete Mail an den Lieferanten, die im Betreff Qualität und Farbnummer nennt, sofern nach dem Kauf gesendet und nur eine offene Bestellung diesen Artikel hat. Statt der roten Warnung bleibt dann „AB fehlt“.
- **Getestet:** `bestellt-ohne-mail` ergänzt; nur lesender Lauf an den echten Postfächern; `npm run -s pruefen`.
- **Risiken/Annahmen:** Eine reine Anfrage mit Qualität und Farbnummer im Betreff gilt ebenfalls als vermutlich bestellt; das Nachfassen über „AB fehlt“ fängt das auf. Steht der Artikel nur im Mailtext oder fehlt die Farbnummer, bleibt die Warnung.
- **Nächste Stufe:** keine geplant.
