## 2026-12-07 · Telegram-Sekretär versteht freien Text (Stufe P2, KI-Stufe)

- **Geändert:** Was der Telegram-Abholer nicht als festen Befehl erkennt („Kundennummer Lieferant A?“, „Was ist mit #1268?“, „Mach die Mail
  kürzer“), wird nicht mehr abgewiesen („Nicht zugeordnet“, „Nicht verstanden: keine Nummer erkannt“), sondern als Frage in eine
  private Warteschlange gelegt und mit „Ich schaue nach …“ quittiert. Der neue Lauf `sekretaer-frage` (Sonnet, jederzeit, höchstens eine
  Instanz) sucht selbst in Lexikon, Lieferanten-Stammdaten, Bestellübersicht, Auftragsstand und Postfach und antwortet kurz per
  Telegram – ohne Anschrift, Telefon, Preise. Wünsche, die Regeln ändern, landen als Aufgabe im Notizbuch. Feste Befehle haben
  Vorrang; „B2 ja“ und andere Bestellfreigaben laufen nie über die KI. Die KI kann nicht senden, nicht bestellen und nichts im Shop
  ändern (Wache), nur Entwürfe und feste Labels in Gmail. Neu: Hilfsskript `sekretaer-antwort.mjs`, Auftragstext-Vorlage unter
  `operations/routinen/vorlagen/`, Ersatzdienst `net.teppich-paradies.sekretaer-frage` (alle 10 Minuten), `AbandonProcessGroup` für den Abholer.
- **Getestet:** `operations/tests/sekretaer-frage.test.mjs` (24 Fälle: Einreihen statt Abweisen, feste Befehle unverändert, „B2 ja“ nie in der
  Warteschlange, Bezug auf die Mailvorschau, Laufdefinition mit engen Werkzeugen und Sperren, Wache für Lesen/Bash/Entwurf/Labels,
  Antwortskript schwärzt und teilt, Lauf mit Sperre, Versuchen und Absage, `--trocken`), `npm run -s pruefen`.
- **Risiken/Annahmen:** Nichts ist auf dem Mac eingerichtet. Danach nötig: `dienste-einrichten.sh --sekretaer-frage` (Ersatzdienst, Auftragstext,
  Werkzeugprobe) und `--sammeldatei` (Plist des Abholers mit `AbandonProcessGroup`). Der Abholer läuft alle 5 Minuten, die Quittung kommt also
  mit bis zu 5 Minuten Verzug. Entwürfe aus dem Frage-Lauf prüft die Wache ohne Vorprüfung des Empfängers (es gibt keine); ein Mensch sendet jeden Entwurf.
  Der Werkbank-Spiegel ist noch keine lesbare Quelle (Dateiname offen).
- **Nächste Stufe:** Einrichten und mit echten Fragen erproben; Abholer-Takt auf 1 Minute senken; Werkbank-Spiegel als Lesequelle ergänzen.
