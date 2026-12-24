## 2026-12-24 · Fragen und Entscheidungen werden nicht mehr still abgeschnitten

- **Geaendert:** Zu lange Texte schnitt die Entscheidungsliste ohne Hinweis ab, der letzte Punkt einer Frage konnte fehlen.
  `entscheidungen -- fragen`, `berichtigen`, `merken` und `antwort` brechen jetzt ab und nennen Feld, Länge und Grenze;
  auch eine Entscheidung verliert so keine Einschränkung am Ende mehr. Für
  Entscheidungen gelten jetzt 4.000 statt 1.000 Zeichen. Fragen aus dem Werkbank-Lauf werden an einer
  Satzgrenze mit „ […]“ gekürzt (nie die Antwortknöpfe); die Karte sagt „Text gekürzt, vollständig in der Werkbank“.
  `entscheidungen -- offen` markiert ältere Fragen, die möglicherweise abgeschnitten sind.
- **Getestet:** `operations/tests/fragen-laenge.test.mjs`, die vorhandenen Tests der Liste und der Ansicht, `npm run -s pruefen`.
  „Zuletzt entschieden“ mit 4.000 Zeichen und mit einer langen Adresse bei 390 und 1440 px gemessen: kein Querscrollen
  (die Adresse schob die Seite vorher zur Seite). Die Karte einer offenen Frage nicht im Browser angesehen.
- **Risiken/Annahmen:** Der vollständige Text steht nur dann in der Werkbank, wenn der Lauf ihn dort einträgt; der Befehl
  fordert ihn dazu auf. Alte Fragen werden nicht verändert.
- **Nächste Stufe:** keine geplant.
