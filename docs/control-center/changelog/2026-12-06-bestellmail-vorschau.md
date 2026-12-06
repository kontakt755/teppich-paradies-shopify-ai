## 2026-12-06 · Bestell-Assistent: Mail vorher ansehen („B2 mail“)

- **Geändert:** Im Telegram-Bestell-Assistenten zeigt „B2 mail“ (auch „B2 mail 2“, „B2 mail zeigen“, „B2 zeig mail“, „email“,
  „vorschau“, „anzeigen“) die vorbereitete Bestellmail an: An, Betreff und Text der gewählten Option (Standard 1). Kundendaten
  werden vorher geschwärzt (Name hinter der Kommission, Anschriftsblock, Telefon), der Text ist auf rund 3500 Zeichen gekürzt.
  „mail“ ist nie eine Freigabe; „B2 mail ja“ und jede andere Antwort in derselben Zeile gilt als unklar. Die Vorschau liest nur die
  gespeicherte Vorschlagsdatei, sendet nichts und schreibt weder Entscheidung noch Journal. Unbekannte Nummer, ruhender Vorschlag,
  reiner Hinweis oder fehlende Option bekommen eine kurze Absage. Die Hilfezeile im Sekretär-Bericht nennt „B3 mail“.
- **Nachgebessert (Codex-Review):** Die Schwärzung erfasst jetzt auch die unaufgerückten Anschriftsblöcke der echten Vorlagen
  („Bitte liefern Sie / liefere direkt an unseren Kunden bzw. die Baustelle:“, „Lieferanschrift …“) bis zur nächsten Leerzeile.
  Die Schlusszeile nennt die angesehene Option („B2 ja“ nur bei Option 1, sonst „B2 2“).
- **Lange Antworten:** Antworten im Telegram-Chat gehen jetzt über `teile` (Absatzgrenzen, höchstens 4000 Zeichen je Nachricht,
  „Teil x/y“), sodass „B2 mail B3 mail“ nichts mehr abschneidet.
- **Getestet:** `operations/tests/bestell-assistent.test.mjs` (Befehlserkennung, Schwärzung von Name, Anschrift und Telefon,
  keine Schreibzugriffe, ruhend/unbekannt/nur Hinweis, Kürzung), `auszug-telegram.test.mjs` (Weg über Telegram ohne Entscheidung),
  `sekretaer.test.mjs` (Hilfezeile), `npm run -s pruefen`.
- **Risiken/Annahmen:** Die Schwärzung erkennt Anschriftsblöcke an „Lieferanschrift“ plus eingerückten Folgezeilen und Telefon an
  „Tel.“; weicht eine künftige Mailvorlage davon ab, müsste `schwaerzeMailText` mitziehen. Die Vorschau zeigt den Stand der
  letzten Vorschlagsdatei, nicht neu berechnet. Der Telegram-Dienst muss nach dem Merge neu gestartet werden.
- **Nächste Stufe:** Nach den ersten echten Vorschauen prüfen, ob die Schwärzung bei allen Lieferantenvorlagen greift.
