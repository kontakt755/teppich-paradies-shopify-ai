## 2026-12-24 · Ladenpost: „Antwort vorschlagen“, Kurzformen der Lieferantennamen (Baustein bleibt ausgeschaltet)

- **Geaendert:** (`alleLieferantenNamen` in `operations/lib/ladenpost-ki-fakten.mjs`)
  - Ein Name in den Stammdaten ohne mindestens zwei Buchstaben oder Ziffern („-“, „Q“, „?“, unsichtbare Zeichen, nur
    „GmbH“, auch in der Klammer) sperrt jeden Vorschlag. Unsichtbare Zeichen in Namen werden sonst entfernt.
  - Steht in den Stammdaten dieselbe Kennung oder derselbe `anzeigename` doppelt, sperrt das; bisher fiel der erste still weg.
    Dasselbe gilt für ein doppeltes Feld `namen` in `lieferanten/weitere-namen.json`.
  - Kann der Schutz die Kurzform nicht selbst bilden („qx gmbh“, „QX-Werk“, „QXY-Werk“, „QX+Partner“, „Teppichhaus GmbH“, „AG
    Belag“), gibt es keinen Vorschlag, bis die Kurzform in `weitere-namen.json` steht. „Q&X GmbH“ wird von selbst als „Q&X“
    und „Q & X“ markiert. Allgemeine Warenwörter („Belag“, „Partner“) gelten nie mehr allein als Name aus den Stammdaten.
- **Getestet:** `operations/tests/ladenpost-ki-gegenbeispiele.test.mjs` mit erfundenen Namen, dazu die Lücken Firmenform und
  ö/oe; jeder Teil einzeln zurückgebaut, jedes Mal wird ein Test rot.
- **Risiken/Annahmen:** Ein neuer Lieferant mit solchem Namen schaltet den Vorschlag ab, bis jemand die Kurzform einträgt; die
  Meldung nennt den Grund. Kennungen mit „_“ vorn gelten weiter als Kommentar.
- **Nächste Stufe:** unverändert Namensliste, Probelauf und Entscheidung des Inhabers (q-chat-12).
