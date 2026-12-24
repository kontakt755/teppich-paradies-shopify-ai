## 2026-12-24 · Ladenpost: „Antwort vorschlagen“, Lieferantenschutz strenger (Baustein bleibt ausgeschaltet)

- **Geaendert:**
  - Meldet das Lesen der Lieferanten-Stammdaten einen Fehler (ungültige Kennung, falsche Form) oder steht dort ein Name unter
    drei Zeichen, den `lieferanten/weitere-namen.json` nicht nennt, gibt es keinen Vorschlag und keinen Aufruf der KI. Vorher
    fiel der Eintrag still weg.
  - Lieferantennamen werden in jeder üblichen Schreibweise markiert: ä/ae, ß/ss, Leerzeichen, Bindestrich oder zusammen,
    „Firma-Name“, „Nameware“, Name ohne Firmenform. Angehängt zählen nur Warenwörter, damit Wörter, die zufällig so anfangen,
    frei bleiben; „4 m plus“ gilt nicht als Name mit einzelnem Buchstaben vorn.
  - Eine wirkungslose Zeile beim Verwerfen entfernt (`post-ki.mjs`): der eingeblendete Haken wird schon beim Holen gelöscht.
- **Getestet:** `operations/tests/ladenpost-ki-gegenbeispiele.test.mjs` mit erfundenen Namen und Gegenbeispielen; zehn Teile
  einzeln zurückgebaut, jedes Mal wird ein Test rot.
- **Risiken/Annahmen:** Namen bis drei Zeichen aus der weiteren Liste gelten nur genau so geschrieben. Bekannte Grenzen: Von
  Hand in ein anderes Schreibfenster kopierter Vorschlagstext geht ohne Haken raus; derselbe Allerweltssatz wie im
  verworfenen Vorschlag kann den Haken unnötig verlangen (ein Klick).
- **Nächste Stufe:** Namensliste und Probelauf vor dem Einschalten; das entscheidet der Inhaber (q-chat-12).
