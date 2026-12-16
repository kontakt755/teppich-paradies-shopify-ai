## 2026-12-16 · WhatsApp-Anfragen: Erinnerung, wenn der Vorschlag ungeöffnet bleibt

- **Geändert:** Wird ein vorbereiteter WhatsApp-Text nicht geöffnet, erinnert der Bot nach 2 Stunden einmal (8–20 Uhr);
  im Sekretär-Bericht steht er ganz oben. Nachts kommt der Hinweis ohne Ton.
- **Getestet:** `operations/tests/whatsapp-antworten.test.mjs`, `npm run -s pruefen`.
- **Risiken/Annahmen:** „Geöffnet“ gilt als gesehen; ob wirklich geantwortet wurde, sieht das System nicht.
- **Nächste Stufe:** keine.
