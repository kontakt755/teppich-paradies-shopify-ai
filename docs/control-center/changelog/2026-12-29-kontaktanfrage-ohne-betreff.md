## 2026-12-29 · Nachrichten von der Kontaktseite heißen nicht mehr „Musteranfrage“

- **Geändert:** Eine Nachricht von der Kontaktseite ohne Betreff wurde beim Einfügen mit „Das ist eine Musteranfrage, keine Service-Anfrage.“ abgelehnt und vom Postfach-Lauf übersprungen. Sie lässt sich jetzt einfügen (Herkunft „Kontaktseite“). Nennt ihr Text Verlegen, Treppe, Aufmaß oder Malerarbeiten, legt der Postfach-Lauf sie von selbst als Service-Anfrage an. Alles andere bleibt im Postfach, mit dem Grund „Allgemeine Nachricht von der Kontaktseite ohne Service-Thema – im Postfach beantworten“. Derselbe Weg gilt für den Betreff „Allgemeine Anfrage“ (Knopf „Anfrage“ am Handy).
- **Getestet:** `npm run dashboard:test` und `npm run -s pruefen`; Gegenprobe nur lesend an den 43 Formular-Mails der letzten 100 Tage: 16 trugen die falsche Meldung, 4 davon werden jetzt als Service-Anfrage erkannt, die übrigen Mails bleiben unverändert eingeordnet.
- **Risiken/Annahmen:** Die Leistung kommt aus dem freien Text; ein Kunde, der selbst verlegen will, kann als Service-Anfrage erscheinen. Schon geprüfte Mails werden nicht erneut gelesen.
- **Nächste Stufe:** keine.
