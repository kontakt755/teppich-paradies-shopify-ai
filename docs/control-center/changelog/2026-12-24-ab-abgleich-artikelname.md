## 2026-12-24 · AB-Abgleich: Artikelname, EAN und Warnfarbe (Schalter bleibt aus)

- **Geaendert:** Nennt die Auftragsbestätigung keine Artikelnummer, steht „Artikelname“ statt „Artikel“ als verglichen da.
  Stehen in beiden Namen verschiedene Größen („60 mm“, „80 mm“), ist der Artikel „nicht prüfbar“. Druckt ein Lieferant
  die EAN, ist das kein offener Punkt mehr, sondern der Zusatz „Artikelnummer nicht verglichen“. Nur Abweichungen stehen
  in Warnfarbe. Fehlt gegenüber der Bestellung ein Viertel der Fläche oder mehr, gilt das nicht mehr als aufgerundet.
- **Getestet:** Ergänzungen in `operations/tests/ab-abgleich.test.mjs` und `docs/ai-dashboard/tests/lieferbelege.test.mjs`,
  nur erfundene Daten; jede Korrektur einzeln zurückgebaut, jedes Mal rot. Darstellung bei 390 und 1440 px angesehen.
- **Risiken/Annahmen:** Ohne Schalter ist die Antwort des Servers unverändert. Der Reiter „Belege“ ist seit 08.12.2026 aus
  dem Menü; mit Schalter wäre das Ergebnis dort derzeit nicht zu sehen.
- **Nächste Stufe:** Entscheidung des Inhabers, wo das Ergebnis stehen soll, danach der Schalter.
