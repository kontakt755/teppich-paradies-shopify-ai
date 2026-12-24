## 2026-12-24 · Ladenpost: Papierkorb fragt auch bei Lieferanten- und Automatenmails

- **Geaendert:**
  - Kümmert sich ein Kollege um eine Mail von einem Lieferanten, einem Automaten (etwa `news@`) oder dem Shop, fragt der
    Papierkorb jetzt wie „Erledigt“ nach (409, gleicher Text); die Mail bleibt liegen. Vorher ging sie ohne Rückfrage
    weg, der Vorgang des Kollegen blieb offen. Ohne Vorgang weiter ein Klick; unsere eigene gesendete Mail weiter ohne
    „Ich bin“. Bei Bestellmails des Shops zählt wie in der Kundenspalte der Vorgang des Bestellkunden, nicht der des
    Absenders: ein abgehakter Shop-Hinweis sperrt keine Bestellmail, eine übernommene Bestellmail fragt nach.
  - Ist die Mailübersicht gerade nicht lesbar (etwa nach einem Neustart des Dienstes) und die Mail nicht geöffnet,
    verschiebt der Papierkorb nicht ungeprüft, sondern meldet „Die Mailübersicht ist gerade nicht lesbar … Bitte die Mail
    neu anklicken und dann noch einmal versuchen.“ In einen Ordner legen geht weiter.
- **Getestet:** Prüfstand (Lieferant, Automat, Shop-Absender mit und ohne Vorgang; Bestellmail: keine Sperre durch
  einen Shop-Vorgang, Rückfrage bei übernommener Bestellmail; eigene gesendete Mail; Vorabprüfung fasst bei Rückfrage
  das Postfach nicht an; Ziel, das erst das Postfach als Papierkorb erkennt; Übersicht nicht lesbar), `ladenpost:monat`.
  Rückbauten rot, auch je eine der beiden Prüfstellen allein.
- **Risiken/Annahmen:** Eine Mail, die älter als das Fenster der Übersicht ist und nicht geöffnet wurde, geht weiter
  ungeprüft in den Papierkorb (dafür müsste die Ladenpost den Absender erst beim Postfach erfragen; nicht gebaut).
- **Naechste Stufe:** keine.
