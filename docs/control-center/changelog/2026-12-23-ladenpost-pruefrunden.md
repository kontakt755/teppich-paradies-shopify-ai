## 2026-12-23 · Ladenpost: Fehler aus unabhängigen Prüfrunden behoben

- **Geaendert:**
  - Antworten gehen an den, der geschrieben hat: interne Mails nicht mehr an den Kunden in Kopie, Bestellmails des Shops an den
    Kunden statt an den Automaten.
  - „Erledigt“ und „Senden“ verdecken keine Mail mehr, die währenddessen ankam; offene Antworten fallen nach 30 Tagen nicht mehr weg.
  - Hat inzwischen jemand geantwortet, fragt das Senden nach. Mehrere angefangene Mails gleichzeitig, sie überstehen das Schließen.
  - HTML-Mails: Linkziele, Sonderzeichen und Mails mit leerem Textteil sind lesbar. Antworten zwischen Zitatzeilen bleiben sichtbar.
  - Höchstens fünf Postfach-Verbindungen zugleich, verständliche Fehlertexte, „Ältere Mails zeigen“ ohne Lücken.
  - Neu: Textbausteine, Bilder ansehen, anklickbare Links und Nummern, Drucken, „Nur ungelesene“, Zahl im Reitertitel,
    Adressvorschläge, „Von … übernehmen“, Kalendereinladungen lesbar.
- **Getestet:**
  - Bibliotheks- und Ansichtstests, Klickstrecke am nachgebauten Postfach (Desktop und 390 px). Am echten Postfach nur lesend gemessen.
- **Risiken/Annahmen:**
  - Echter Versand und der Windows-Rechner sind nicht getestet. Die Grenze von fünf Verbindungen ist eine Annahme.
- **Nächste Stufe:**
  - Zwei Wochen Betrieb neben Outlook.
