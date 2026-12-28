## 2026-12-23 · Ladenpost: Vorführsystem mit erfundenen Beispielkunden

- **Geändert:**
  - Neu: `npm run -s ladenpost:vorfuehrung` startet auf Port 8095 ein eigenes kleines Control Center nur mit der
    Ladenpost. Rund 30 erfundene Vorgänge zeigen jede Lage (neue Anfrage, übernommen, übergeben, Vertretung,
    Telefonvermerk, Rückruf, heute fällig, Kunde wartet, wir warten, erledigt und wieder offen, PDF und Foto im Anhang,
    Rückfrage vor Doppelantwort, unklarer Versand, kontakt@ hat geantwortet). Oben steht immer „Vorführung – keine echten
    Mails“ mit „Auf Anfang zurücksetzen“.
  - Kein Weg zu einem echten Postfach: Postfach, Versand, kontakt@, Kundenakte und Entwurf sind Attrappen, dazu sperrt
    der Prozess jede ausgehende Verbindung (TCP, UDP, Namensauflösung) sowie Prozess- und Thread-Starts. Ports des echten
    Betriebs (8001, 8020) lehnt die Vorführung ab; ein belegter Port bricht mit einer Meldung ab. Andere Schnittstellen des Control Centers gibt es dort nicht.
- **Getestet:** `ladenpost-vorfuehrung-sperre.test.mjs` (Netzsperre auch gegen den echten Versand, jede Postfachfunktion
  ersetzt, alle Lagen vorhanden, Rückfrage vor Doppelantwort) und `ladenpost-vorfuehrung.test.mjs` (Startbefehl als
  eigener Prozess: Banner, nur Ladenpost-Pfade, PDF inline, Senden nur in der Attrappe, Zurücksetzen). Klickstrecke mit
  sechs Schulungsübungen bei 1440 und 390 px: keine JS-Fehler, kein seitliches Scrollen.
- **Risiken/Annahmen:** Nur am Mac (127.0.0.1), nicht im Firmennetz. Die Vorführung zeigt den Stand dieses Branches;
  ändert sich die Ladenpost, bleibt die Attrappe gültig, solange `ladenpost-api.mjs` dieselben Postfachfunktionen ruft
  (der Test prüft das).
- **Nächste Stufe:** bei Bedarf Netzmodus mit Passwort für eine Schulung am Laden-PC.
