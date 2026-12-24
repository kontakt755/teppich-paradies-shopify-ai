## 2026-12-24 · Fragen an den Inhaber werden nicht mehr still abgeschnitten

- **Geaendert:** Zu lange Texte schnitt die Entscheidungsliste ohne Hinweis ab, der letzte Punkt einer Frage konnte fehlen.
  `entscheidungen -- fragen` und `berichtigen` brechen jetzt ab und nennen Feld, Länge und Grenze. Fragen aus dem
  Werkbank-Lauf werden an einer Satzgrenze mit „ […]“ gekürzt; die Karte sagt „Text gekürzt, vollständig in der Werkbank“.
  `entscheidungen -- offen` markiert ältere Fragen, die möglicherweise abgeschnitten sind.
- **Getestet:** `operations/tests/fragen-laenge.test.mjs`, die vorhandenen Tests der Liste und der Ansicht, `npm run -s pruefen`.
  Nicht im Browser angesehen.
- **Risiken/Annahmen:** Der vollständige Text steht nur dann in der Werkbank, wenn der Lauf ihn dort einträgt; der Befehl
  fordert ihn dazu auf. Alte Fragen werden nicht verändert.
- **Nächste Stufe:** keine geplant.
